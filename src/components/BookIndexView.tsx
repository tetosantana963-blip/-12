import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ListOrdered,
  CheckCircle2,
  Loader2,
  ArrowUpLeft,
  Scale,
  AlertCircle,
} from 'lucide-react';
import type { AcademicProject, AcademicSource, Chapter, ManuscriptPage } from '../types/academic';
import {
  buildAcademicBookIndex,
  computeArabicDiversityStats,
  computeSourceBalance,
  detectSourceLanguage,
  formatSourceCitation,
  getCitationStyleLabel,
  getSourcePageLocations,
  toArabicIndic,
} from '../lib/citations';
import { resequenceProjectPagesFromChapterOne } from '../lib/firestoreService';

interface BookIndexViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  onJumpToPage: (chapterId: string, pageId: string) => void;
}

export const BookIndexView: React.FC<BookIndexViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  onJumpToPage,
}) => {
  const [resequencing, setResequencing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bookIndex = useMemo(
    () => buildAcademicBookIndex(chapters, pages, sources),
    [chapters, pages, sources]
  );

  const balance = useMemo(() => computeSourceBalance(sources), [sources]);
  const diversity = useMemo(() => computeArabicDiversityStats(sources), [sources]);
  const sourcePageLocations = useMemo(
    () => getSourcePageLocations(pages, sources),
    [pages, sources]
  );

  const arabicSources = useMemo(
    () => sources.filter((s) => detectSourceLanguage(s) === 'ar'),
    [sources]
  );
  const foreignSources = useMemo(
    () => sources.filter((s) => detectSourceLanguage(s) === 'foreign'),
    [sources]
  );

  const needsResequence = useMemo(() => {
    const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
    const ordered = [...pages].sort((a, b) => {
      const ca = chapterOrder.get(a.chapterId) ?? 9999;
      const cb = chapterOrder.get(b.chapterId) ?? 9999;
      if (ca !== cb) return ca - cb;
      return a.pageNumber - b.pageNumber;
    });
    return ordered.some((p, idx) => p.pageNumber !== idx + 1);
  }, [chapters, pages]);

  const handleResequence = async () => {
    setResequencing(true);
    setNotice(null);
    setError(null);
    try {
      const changed = await resequenceProjectPagesFromChapterOne(project.id, chapters, pages);
      if (changed === 0) {
        setNotice('ترقيم الصفحات متسلسل بالفعل بدءاً من الصفحة رقم (١) في الفصل الأول.');
      } else {
        setNotice(
          `تمت إعادة ترقيم ${toArabicIndic(changed)} صفحة بتسلسل متصل يبدأ من الصفحة رقم (١) في الفصل الأول.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة ترقيم الصفحات.');
    } finally {
      setResequencing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="bg-white border border-stone-200 rounded-md p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#1E3A8A]">
            <ListOrdered className="w-5 h-5" />
            <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
              فهرس الكتاب العلمي والمصادر الموثقة
            </h2>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">
            فهرسة أكاديمية وفق المعايير البحثية العالمية: يبدأ الترقيم الفعلي للمتن من{' '}
            <strong className="text-[#1E3A8A]">الفصل الأول — صفحة ١</strong>، مع حصر كامل للمباحث، وتصنيف الببليوغرافيا (عربية ٦٠٪ / أجنبية ٤٠٪) بالصيغة الكاملة دون اجتزاء.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleResequence()}
            disabled={resequencing || pages.length === 0}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
              needsResequence
                ? 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                : 'bg-[#FBF9F5] text-[#1E3A8A] border border-[#1E3A8A]/40 hover:bg-[#1E3A8A]/10'
            }`}
          >
            {resequencing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListOrdered className="w-4 h-4" />}
            <span>إعادة ترقيم الصفحات بدءاً من الفصل الأول (ص ١)</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2 text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Book Front Matter + Academic Table of Contents Sheet */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-stone-200 rounded-md p-8 space-y-6">
          <div className="border-b-2 border-[#1E3A8A] pb-4 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="font-academic text-2xl font-bold text-[#1C1917]">فهرس المحتويات والفصول</h3>
              <p className="text-xs text-stone-500 mt-1">
                {project.title} — {project.authorName}
              </p>
            </div>
            <span className="text-xs font-semibold text-[#78350F] tabular-nums">
              {bookIndex.orderedPagesCount > 0
                ? `نطاق المتن: ص ١ — ص ${toArabicIndic(bookIndex.lastPageNumber)}`
                : 'لم تُؤلّف صفحات بعد'}
            </span>
          </div>

          {/* Front matter academic entries */}
          <div className="space-y-2 border-b border-stone-100 pb-4 text-sm font-academic">
            <div className="flex items-baseline justify-between gap-2 text-stone-600">
              <span>صفحة الغلاف والبيانات الببليوغرافية</span>
              <span className="flex-1 border-b border-dotted border-stone-300 mx-2" />
              <span className="text-xs tabular-nums">تمهيد (أ)</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-stone-600">
              <span>فهرس المحتويات والمباحث</span>
              <span className="flex-1 border-b border-dotted border-stone-300 mx-2" />
              <span className="text-xs tabular-nums">تمهيد (ب)</span>
            </div>
          </div>

          {bookIndex.chapters.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-stone-500 text-xs">
              <BookOpen className="w-8 h-8 text-stone-300 mx-auto" />
              <p>لم يُولّد هيكل الفصول بعد. ولّد خطة الفصول من محرر المخطوط لإظهار الفهرس العلمي التفصيلي.</p>
            </div>
          ) : (
            <div className="space-y-5">
              {bookIndex.chapters.map((entry) => {
                const pageRangeLabel =
                  entry.startPage !== null && entry.endPage !== null
                    ? entry.startPage === entry.endPage
                      ? `ص ${toArabicIndic(entry.startPage)}`
                      : `ص ${toArabicIndic(entry.startPage)} – ${toArabicIndic(entry.endPage)}`
                    : 'قيد التخطيط';

                return (
                  <div key={entry.chapterId} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2 font-academic">
                      <div className="font-bold text-base text-[#1E3A8A]">
                        <span>{toArabicIndic(entry.orderIndex)}. </span>
                        <span>{entry.chapterTitle}</span>
                      </div>
                      <span className="flex-1 border-b border-dotted border-stone-300 mx-2" />
                      <span className="text-xs font-bold text-[#1C1917] tabular-nums shrink-0">
                        {pageRangeLabel}
                      </span>
                    </div>

                    {entry.sections.length > 0 ? (
                      <div className="pr-6 space-y-1.5">
                        {entry.sections.map((sec) => (
                          <button
                            key={sec.pageId}
                            type="button"
                            onClick={() => onJumpToPage(entry.chapterId, sec.pageId)}
                            className="w-full flex items-baseline justify-between gap-2 text-right text-xs text-stone-700 hover:text-[#1E3A8A] transition-colors cursor-pointer group"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <ArrowUpLeft className="w-3 h-3 text-stone-300 group-hover:text-[#1E3A8A] shrink-0" />
                              <span>{sec.sectionTitle}</span>
                            </span>
                            <span className="flex-1 border-b border-dotted border-stone-200 mx-2" />
                            <span className="tabular-nums font-semibold text-stone-800 shrink-0">
                              ص {toArabicIndic(sec.pageNumber)}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="pr-6 text-[11px] text-stone-400">
                        لم تُحرر صفحات هذا الفصل بعد ({toArabicIndic(entry.targetPages)} صفحة مستهدفة).
                      </p>
                    )}
                  </div>
                );
              })}

              {/* Bibliography Index Entry */}
              <div className="pt-4 border-t border-stone-200 space-y-2 font-academic">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold text-base text-[#78350F]">
                    ثبت المصادر والمراجع العلمية (العربية والأجنبية)
                  </span>
                  <span className="flex-1 border-b border-dotted border-stone-300 mx-2" />
                  <span className="text-xs font-bold text-[#1C1917] tabular-nums shrink-0">
                    ص {toArabicIndic(bookIndex.bibliographyStartPage)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Divided Bibliography Preview & Balance Audit */}
        <section className="lg:col-span-5 bg-white border border-stone-200 rounded-md p-6 space-y-5">
          <div className="border-b border-stone-100 pb-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-academic text-xl font-bold text-[#1C1917]">فهرس المراجع المصنف</h3>
              <span className="text-[11px] font-semibold text-[#1E3A8A]">
                {getCitationStyleLabel(project.citationStyle)}
              </span>
            </div>
            <p className="text-[11px] text-stone-500">
              صيغة التوثيق الكاملة: اسم المؤلف، اسم الكتاب أو البحث أو الدورية أو المقال، مكان النشر، دار النشر، سنة النشر، رقم الصفحة.
            </p>
          </div>

          {/* 60% / 40% Ratio Summary */}
          <div className="bg-[#FBF9F5] border border-stone-200 rounded p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-800">
              <span className="inline-flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>توازن المصادر (المستهدف ٦٠٪ عربية / ٤٠٪ أجنبية)</span>
              </span>
              <span className="tabular-nums">
                {toArabicIndic(balance.arabicPct)}٪ / {toArabicIndic(balance.foreignPct)}٪
              </span>
            </div>
            <div className="h-2 w-full bg-stone-200 rounded-sm overflow-hidden flex">
              <div className="h-full bg-[#1E3A8A]" style={{ width: `${balance.arabicPct}%` }} />
              <div className="h-full bg-[#78350F]" style={{ width: `${balance.foreignPct}%` }} />
            </div>
            <div className="text-[11px] text-stone-600 flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span>
                أماكن النشر العربية: <strong className="text-[#1E3A8A]">{toArabicIndic(diversity.distinctPlacesCount)}</strong> · دور/دوريات:{' '}
                <strong className="text-[#1E3A8A]">{toArabicIndic(diversity.distinctPublishersCount)}</strong>
              </span>
              <span>
                أساتذة مصريون: <strong className="text-[#78350F]">{toArabicIndic(diversity.egyptianScholarsCount)}</strong>
              </span>
            </div>
          </div>

          {/* Arabic Sources */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-[#1E3A8A] border-b border-stone-100 pb-1.5">
              أولاً: المصادر والمراجع العربية ({toArabicIndic(arabicSources.length)})
            </h4>
            {arabicSources.length === 0 ? (
              <p className="text-xs text-stone-400">لا توجد مراجع عربية مضافة بعد.</p>
            ) : (
              <ol className="space-y-2.5 max-h-[260px] overflow-y-auto pl-1">
                {arabicSources.map((src, idx) => {
                  const locs = sourcePageLocations.get(src.id) || [];
                  const pageLabel =
                    locs.length > 0
                      ? `مستخدم حصرياً في ص ${locs.map((l) => toArabicIndic(l.pageNumber)).join('، ')}`
                      : 'غير مُستشهد به في المتن بعد';
                  return (
                    <li key={src.id} className="text-xs text-stone-800 leading-relaxed font-academic space-y-0.5">
                      <div>
                        <span className="font-bold text-[#1E3A8A] ml-1.5 tabular-nums">
                          {toArabicIndic(idx + 1)}.
                        </span>
                        <span>{formatSourceCitation(src, project.citationStyle)}</span>
                      </div>
                      <div className="text-[10px] font-sans text-stone-500 tabular-nums">
                        توزيع الصفحات: {pageLabel}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          {/* Foreign Sources */}
          <div className="space-y-2.5 pt-2 border-t border-stone-200">
            <h4 className="text-xs font-bold text-[#78350F] border-b border-stone-100 pb-1.5">
              ثانياً: المصادر والمراجع الأجنبية ({toArabicIndic(foreignSources.length)})
            </h4>
            {foreignSources.length === 0 ? (
              <p className="text-xs text-stone-400">لا توجد مراجع أجنبية مضافة بعد.</p>
            ) : (
              <ol className="space-y-2.5 max-h-[260px] overflow-y-auto pl-1">
                {foreignSources.map((src, idx) => {
                  const locs = sourcePageLocations.get(src.id) || [];
                  const pageLabel =
                    locs.length > 0
                      ? `مستخدم حصرياً في ص ${locs.map((l) => toArabicIndic(l.pageNumber)).join('، ')}`
                      : 'غير مُستشهد به في المتن بعد';
                  return (
                    <li key={src.id} className="text-xs text-stone-800 leading-relaxed font-academic space-y-0.5">
                      <div>
                        <span className="font-bold text-[#78350F] ml-1.5 tabular-nums">
                          {toArabicIndic(idx + 1)}.
                        </span>
                        <span>{formatSourceCitation(src, project.citationStyle)}</span>
                      </div>
                      <div className="text-[10px] font-sans text-stone-500 tabular-nums">
                        توزيع الصفحات: {pageLabel}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
