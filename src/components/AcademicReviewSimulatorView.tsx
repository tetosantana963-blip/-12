import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpLeft,
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  FileDown,
  FileText,
  Landmark,
  Loader2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicReviewArgumentGap,
  AcademicReviewSimulationResult,
  AcademicSource,
  Chapter,
  InstitutionReviewStandardId,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { normalizePageFootnotesForDisplay, toArabicIndic } from '../lib/citations';

interface AcademicReviewSimulatorViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  initialChapterId?: string | null;
  displayPageNumById: Map<string, number>;
  reportsByChapterId: Record<string, AcademicReviewSimulationResult>;
  onSaveChapterReport: (chapterId: string, report: AcademicReviewSimulationResult) => void;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onApplyArgumentRevision: (gap: AcademicReviewArgumentGap) => Promise<boolean>;
  onOpenExportModal: () => void;
}

const INSTITUTION_STANDARDS: Array<{
  id: InstitutionReviewStandardId;
  title: string;
  institutionTag: string;
  summary: string;
}> = [
  {
    id: 'ain_shams',
    title: 'معايير جامعة عين شمس',
    institutionTag: 'قطاع الدراسات العليا والبحوث',
    summary:
      'ضبط الحواشي السفلية (≤ ٣ مراجع/صفحة)، إسناد كل تقرير إحصائي أو علمي لعزو صريح، رصانة الفصحى، وتدرّج البرهنة نحو فرضية الفصل.',
  },
  {
    id: 'cairo_university',
    title: 'معايير جامعة القاهرة',
    institutionTag: 'دليل إعداد الرسائل العلمية',
    summary:
      'دقة التوثيق بالصفحة والمصدر، إبراز التحليل النقدي المقارن، ومنع السرد الوصفي المجرد دون استدلال.',
  },
  {
    id: 'al_azhar',
    title: 'معايير جامعة الأزهر',
    institutionTag: 'ضوابط التأصيل التراثي والأكاديمي',
    summary:
      'العزو إلى المظان الأم والمصادر المحققة بالجزء والصفحة، مع اتساق المنهج والرد على الإشكالات والآراء المقابلة.',
  },
  {
    id: 'ksu_gulf',
    title: 'معايير جامعة الملك سعود / الخليج',
    institutionTag: 'مواءمة Scopus والدراسات الحديثة',
    summary:
      'حداثة المصادر (٥–٧ سنوات)، وضوح الفجوة البحثية، والالتزام الصارم بالربط المنهجي بين الأدلة والفرضيات.',
  },
  {
    id: 'international_apa_scopus',
    title: 'المعايير الدولية المحكمة',
    institutionTag: 'APA / Chicago / Scopus',
    summary:
      'صلابة السلسلة البرهانية، مناقشة الرأي المقابل ومحددات الدراسة، ومنع القفزات الاستنتاجية قبل النشر الدولي.',
  },
  {
    id: 'custom',
    title: 'لائحة مؤسسية مخصصة',
    institutionTag: 'تخصيص معايير القسم أو المجلة',
    summary:
      'إدخال ضوابط اللائحة الخاصة بجامعتك أو المجلة المستهدفة لمراجعة الفصل وفقها مباشرة قبل التصدير.',
  },
];

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const AcademicReviewSimulatorView: React.FC<AcademicReviewSimulatorViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  initialChapterId,
  displayPageNumById,
  reportsByChapterId,
  onSaveChapterReport,
  onJumpToPage,
  onApplyArgumentRevision,
  onOpenExportModal,
}) => {
  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    if (initialChapterId && sortedChapters.some((c) => c.id === initialChapterId)) {
      return initialChapterId;
    }
    return sortedChapters[0]?.id || '';
  });

  const effectiveChapterId = useMemo(() => {
    if (selectedChapterId && sortedChapters.some((c) => c.id === selectedChapterId)) {
      return selectedChapterId;
    }
    return sortedChapters[0]?.id || '';
  }, [selectedChapterId, sortedChapters]);

  const selectedChapter = useMemo(
    () => sortedChapters.find((c) => c.id === effectiveChapterId) || null,
    [sortedChapters, effectiveChapterId]
  );

  const chapterPages = useMemo(
    () =>
      pages
        .filter((p) => p.chapterId === effectiveChapterId)
        .sort((a, b) => a.pageNumber - b.pageNumber),
    [pages, effectiveChapterId]
  );

  const [standardId, setStandardId] = useState<InstitutionReviewStandardId>('ain_shams');
  const [customRubricText, setCustomRubricText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applyingGapIds, setApplyingGapIds] = useState<Record<string, boolean>>({});
  const [appliedGapIds, setAppliedGapIds] = useState<Record<string, boolean>>({});

  const activeReport = effectiveChapterId ? reportsByChapterId[effectiveChapterId] || null : null;

  const getDisplayPageNo = (pageId: string, fallbackNum: number) =>
    displayPageNumById.get(pageId) ?? fallbackNum;

  const handleRunSimulator = async () => {
    if (!selectedChapter || chapterPages.length === 0) {
      setError('يرجى اختيار فصل يحتوي على صفحة مؤلفة واحدة على الأقل قبل بدء المراجعة.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<AcademicReviewSimulationResult>(
        '/api/manuscript/academic-review-simulator',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            documentType: project.documentType,
            citationStyle: project.citationStyle,
            chapterId: selectedChapter.id,
            chapterTitle: selectedChapter.title,
            chapterObjective: selectedChapter.objective,
            standardId,
            customRubricText: standardId === 'custom' ? customRubricText : '',
            pages: chapterPages.map((pg) => {
              const fns = normalizePageFootnotesForDisplay(
                pg.footnotes,
                project.citationStyle,
                sources
              );
              return {
                pageId: pg.id,
                pageNumber: getDisplayPageNo(pg.id, pg.pageNumber),
                sectionTitle: pg.sectionTitle,
                content: pg.content,
                footnotesCount: fns.length,
                footnotesSummary: fns.map((f, i) => `(${i + 1}) ${f.text}`).join(' | '),
              };
            }),
            sources: sources.map((s) => ({
              id: s.id,
              title: s.title,
              authors: s.authors,
              year: s.year,
              publisherOrJournal: s.publisherOrJournal,
            })),
          }),
        }
      );
      onSaveChapterReport(selectedChapter.id, data);
      setAppliedGapIds({});
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام محاكاة المراجعة الأكاديمية لهذا الفصل.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleApplyGap = async (gap: AcademicReviewArgumentGap) => {
    if (!gap.suggestedRevisedExcerpt || applyingGapIds[gap.id]) return;
    setApplyingGapIds((prev) => ({ ...prev, [gap.id]: true }));
    setError(null);
    try {
      const ok = await onApplyArgumentRevision(gap);
      if (ok) {
        setAppliedGapIds((prev) => ({ ...prev, [gap.id]: true }));
      } else {
        setError('تعذر مطابقة الفقرة المستهدفة تلقائياً؛ يمكنك فتح الصفحة وتعديلها يدوياً.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تطبيق تقوية الحجة في الصفحة.');
    } finally {
      setApplyingGapIds((prev) => ({ ...prev, [gap.id]: false }));
    }
  };

  const handleDownloadWordReport = () => {
    if (!activeReport) return;
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>تقرير محاكي المراجعة الأكاديمية - ${escapeHtml(activeReport.chapterTitle)}</title>
<style>
  body { font-family: 'Traditional Arabic', Arial, sans-serif; direction: rtl; line-height: 1.75; color: #1c1917; margin: 28px 36px; }
  h1 { color: #1e3a8a; border-bottom: 2px solid #78350f; padding-bottom: 8px; font-size: 22pt; }
  h2 { color: #78350f; margin-top: 20px; font-size: 16pt; }
  .box { border: 1px solid #d6d3d1; padding: 12px 16px; margin-bottom: 12px; background: #fbf9f5; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 12pt; }
  th, td { border: 1px solid #d6d3d1; padding: 8px; text-align: right; }
  th { background: #f3f0ea; color: #1e3a8a; }
</style>
</head>
<body>
  <h1>تقرير محاكي المراجعة الأكاديمية قبل التصدير</h1>
  <div class="box">
    <p><strong>المشروع:</strong> ${escapeHtml(project.title)}</p>
    <p><strong>الفصل المراجَع:</strong> ${escapeHtml(activeReport.chapterTitle)}</p>
    <p><strong>المعيار المؤسسي:</strong> ${escapeHtml(activeReport.standardLabel)}</p>
    <p><strong>الحكم قبل التصدير:</strong> ${escapeHtml(activeReport.verdictLabelAr)} (${toArabicIndic(activeReport.overallReadinessScore)}%)</p>
    <p>${escapeHtml(activeReport.executiveVerdictSummaryAr)}</p>
  </div>
  <h2>١. تقييم محاور المعيار المؤسسي</h2>
  <table>
    <tr><th>المحور</th><th>الدرجة</th><th>الملاحظة</th></tr>
    ${activeReport.criteriaEvaluations
      .map(
        (c) =>
          `<tr><td>${escapeHtml(c.criterionTitle)}</td><td>${toArabicIndic(c.score)}%</td><td>${escapeHtml(c.observationAr)}</td></tr>`
      )
      .join('')}
  </table>
  <h2>٢. مواضع الضعف في التوثيق والحواشي (${toArabicIndic(activeReport.citationWeaknesses.length)})</h2>
  ${
    activeReport.citationWeaknesses.length === 0
      ? '<p>لم تُرصد مواضع ضعف توثيقية جوهرية في هذا الفصل.</p>'
      : activeReport.citationWeaknesses
          .map(
            (w, idx) =>
              `<div class="box"><p><strong>${toArabicIndic(idx + 1)}. [${escapeHtml(w.category)}] — صفحة ${toArabicIndic(getDisplayPageNo(w.pageId, w.pageNumber))} (${escapeHtml(w.sectionTitle)})</strong></p><p>${escapeHtml(w.issueDescriptionAr)}</p><p><em>المعالجة المقترحة:</em> ${escapeHtml(w.remediationSuggestionAr)}</p></div>`
          )
          .join('')
  }
  <h2>٣. الفجوات في الحجج العلمية والاستدلال (${toArabicIndic(activeReport.argumentGaps.length)})</h2>
  ${
    activeReport.argumentGaps.length === 0
      ? '<p>لم تُرصد فجوات استدلالية مؤثرة في بناء حجج الفصل.</p>'
      : activeReport.argumentGaps
          .map(
            (g, idx) =>
              `<div class="box"><p><strong>${toArabicIndic(idx + 1)}. [${escapeHtml(g.gapType)}] — صفحة ${toArabicIndic(getDisplayPageNo(g.pageId, g.pageNumber))} (${escapeHtml(g.sectionTitle)})</strong></p><p>${escapeHtml(g.analysisAr)}</p><p><em>توصية التقوية:</em> ${escapeHtml(g.strengtheningSuggestionAr)}</p></div>`
          )
          .join('')
  }
</body>
</html>`;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `مراجعة_اكاديمية_${(activeReport.chapterTitle || 'الفصل').replace(/[^\u0600-\u06FF\w-]+/g, '_')}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Executive Control Strip */}
      <div className="bg-white border border-stone-200 rounded-md p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#78350F]">
              <Landmark className="w-4 h-4 shrink-0" />
              <span>وكيل الجودة المؤسسية قبل التصدير النهائي</span>
            </div>
            <h2 className="text-xl font-bold text-[#1C1917] font-serif">
              محاكي المراجعة الأكاديمية (Institutional Pre-Export Review Agent)
            </h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              يفحص الوكيل الفصل المحدد صفحةً بصفحة وفق لوائح الجامعات المستهدفة (مثل جامعة عين شمس)
              لرصد مواضع الضعف في التوثيق والحواشي، وتحديد الفجوات في الحجج العلمية والاستدلال مع
              إمكانية تقويتها وتطبيقها قبل التصدير إلى Word أو PDF أو LaTeX.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRunSimulator}
              disabled={loading || chapterPages.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? 'جارٍ فحص الفصل وفق المعايير...'
                  : activeReport
                    ? 'إعادة محاكاة المراجعة'
                    : 'تشغيل وكيل المراجعة الأكاديمية'}
              </span>
            </button>

            {activeReport && (
              <button
                type="button"
                onClick={handleDownloadWordReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" />
                <span>تصدير التقرير (.doc)</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenExportModal}
              disabled={pages.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded-md hover:bg-[#1E3A8A]/10 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              <FileText className="w-4 h-4" />
              <span>الانتقال إلى التصدير</span>
            </button>
          </div>
        </div>

        {/* Chapter & Institutional Standard Configuration */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-5">
          {/* Chapter Picker */}
          <div className="lg:col-span-4 space-y-2">
            <label className="block text-xs font-bold text-stone-800">
              ١. الفصل الخاضع للمراجعة
            </label>
            <select
              value={effectiveChapterId}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              disabled={loading}
              className="w-full px-3 py-2.5 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md text-[#1C1917] focus:outline-none focus:border-[#1E3A8A]"
            >
              {sortedChapters.map((ch) => {
                const count = pages.filter((p) => p.chapterId === ch.id).length;
                const prevScore = reportsByChapterId[ch.id]?.overallReadinessScore;
                return (
                  <option key={ch.id} value={ch.id}>
                    {toArabicIndic(ch.orderIndex)}. {ch.title} ({toArabicIndic(count)} صفحة
                    {typeof prevScore === 'number'
                      ? ` — تقييم: ${toArabicIndic(prevScore)}٪`
                      : ''}
                    )
                  </option>
                );
              })}
            </select>
            {selectedChapter && (
              <p className="text-[11px] text-stone-500 leading-relaxed">
                عدد الصفحات المؤلفة في الفصل:{' '}
                <strong className="text-stone-800 tabular-nums">
                  {toArabicIndic(chapterPages.length)}
                </strong>{' '}
                · المراجع المتاحة في المشروع:{' '}
                <strong className="text-stone-800 tabular-nums">
                  {toArabicIndic(sources.length)}
                </strong>
              </p>
            )}
          </div>

          {/* Institutional Standards Selector */}
          <div className="lg:col-span-8 space-y-2">
            <label className="block text-xs font-bold text-stone-800">
              ٢. اختيار المعيار الجامعي أو الأكاديمي
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {INSTITUTION_STANDARDS.map((std) => {
                const isSelected = standardId === std.id;
                return (
                  <button
                    key={std.id}
                    type="button"
                    onClick={() => setStandardId(std.id)}
                    disabled={loading}
                    className={`text-right p-3 rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FBF9F5] border-[#1E3A8A] ring-1 ring-[#1E3A8A]/25'
                        : 'bg-white border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-xs font-bold ${
                          isSelected ? 'text-[#1E3A8A]' : 'text-[#1C1917]'
                        }`}
                      >
                        {std.title}
                      </span>
                      <Building2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isSelected ? 'text-[#1E3A8A]' : 'text-stone-400'
                        }`}
                      />
                    </div>
                    <div className="text-[10.5px] font-semibold text-[#78350F] mb-1">
                      {std.institutionTag}
                    </div>
                    <p className="text-[11px] text-stone-600 leading-relaxed line-clamp-2">
                      {std.summary}
                    </p>
                  </button>
                );
              })}
            </div>

            {standardId === 'custom' && (
              <div className="pt-2">
                <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                  ضوابط اللائحة المخصصة للتحكيم قبل التصدير
                </label>
                <textarea
                  value={customRubricText}
                  onChange={(e) => setCustomRubricText(e.target.value)}
                  rows={2}
                  placeholder="أدخل شروط الكلية أو المجلة الخاصة (مثال: اشتراط ٣ مصادر أجنبية حديثة على الأقل لكل مبحث وتجنب ضمير المتكلم المفرد)..."
                  className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-md p-3.5 flex items-center gap-2 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {!activeReport && !loading && (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-2">
          <Scale className="w-8 h-8 text-[#78350F] mx-auto" />
          <h3 className="text-sm font-bold text-[#1C1917]">
            لم تُنفّذ محاكاة مراجعة على هذا الفصل بعد
          </h3>
          <p className="text-xs text-stone-600 max-w-lg mx-auto leading-relaxed">
            اختر المعيار الجامعي المناسب (مثل معايير جامعة عين شمس) ثم اضغط «تشغيل وكيل المراجعة
            الأكاديمية» للحصول على تقرير دقيق بمواضع ضعف التوثيق والفجوات البرهانية قبل التصدير.
          </p>
        </div>
      )}

      {activeReport && (
        <div className="space-y-6">
          {/* Executive Verdict & Metrics Strip */}
          <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-4">
              <div className="space-y-1.5 max-w-3xl">
                <div className="flex items-center gap-2 text-xs font-bold">
                  {activeReport.preExportVerdict === 'ready_for_export' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : activeReport.preExportVerdict === 'blocked_until_revised' ? (
                    <ShieldAlert className="w-4 h-4 text-[#B91C1C] shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-[#78350F] shrink-0" />
                  )}
                  <span
                    className={
                      activeReport.preExportVerdict === 'ready_for_export'
                        ? 'text-emerald-800'
                        : activeReport.preExportVerdict === 'blocked_until_revised'
                          ? 'text-[#B91C1C]'
                          : 'text-[#78350F]'
                    }
                  >
                    {activeReport.verdictLabelAr}
                  </span>
                </div>
                <p className="text-xs text-stone-700 leading-relaxed">
                  {activeReport.executiveVerdictSummaryAr}
                </p>
                <p className="text-[11px] text-stone-500">
                  المعيار المطبّق: <strong>{activeReport.standardLabel}</strong> · الفصل:{' '}
                  <strong>{activeReport.chapterTitle}</strong>
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
                <div className="bg-[#FBF9F5] border border-stone-200 rounded p-2.5 text-center min-w-[96px]">
                  <div className="text-[10.5px] text-stone-500">الجاهزية العامة</div>
                  <div className="text-lg font-bold text-[#1E3A8A] tabular-nums">
                    {toArabicIndic(activeReport.overallReadinessScore)}٪
                  </div>
                </div>
                <div className="bg-[#FBF9F5] border border-stone-200 rounded p-2.5 text-center min-w-[96px]">
                  <div className="text-[10.5px] text-stone-500">جودة التوثيق</div>
                  <div className="text-lg font-bold text-[#78350F] tabular-nums">
                    {toArabicIndic(activeReport.documentationScore)}٪
                  </div>
                </div>
                <div className="bg-[#FBF9F5] border border-stone-200 rounded p-2.5 text-center min-w-[96px]">
                  <div className="text-[10.5px] text-stone-500">صلابة الحجج</div>
                  <div className="text-lg font-bold text-[#1C1917] tabular-nums">
                    {toArabicIndic(activeReport.argumentRigourScore)}٪
                  </div>
                </div>
                <div className="bg-[#FBF9F5] border border-stone-200 rounded p-2.5 text-center min-w-[96px]">
                  <div className="text-[10.5px] text-stone-500">امتثال اللائحة</div>
                  <div className="text-lg font-bold text-emerald-800 tabular-nums">
                    {toArabicIndic(activeReport.institutionalComplianceScore)}٪
                  </div>
                </div>
              </div>
            </div>

            {/* Institutional Rubric Criteria Evaluation */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-[#1E3A8A]" />
                <span>تقييم ضوابط المعيار المؤسسي</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {activeReport.criteriaEvaluations.map((crit) => (
                  <div
                    key={crit.id}
                    className="p-3 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#1C1917]">
                        {crit.criterionTitle}
                      </span>
                      <span
                        className={`text-xs font-bold tabular-nums shrink-0 ${
                          crit.status === 'compliant'
                            ? 'text-emerald-800'
                            : crit.status === 'non_compliant'
                              ? 'text-[#B91C1C]'
                              : 'text-[#78350F]'
                        }`}
                      >
                        {toArabicIndic(crit.score)}٪
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-600 leading-relaxed">
                      {crit.observationAr}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Citation Weaknesses & Argument Gaps Side-by-Side */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Citation Weaknesses */}
            <section className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#78350F]" />
                  <h3 className="text-sm font-bold text-[#1C1917]">
                    مواضع الضعف في التوثيق والحواشي
                  </h3>
                </div>
                <span className="text-xs font-semibold text-[#78350F] tabular-nums">
                  {toArabicIndic(activeReport.citationWeaknesses.length)} مواضع
                </span>
              </div>

              {activeReport.citationWeaknesses.length === 0 ? (
                <p className="text-xs text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded p-3">
                  التوثيق والحواشي في هذا الفصل منضبطة ولا توجد ثغرات توثيقية مرصودة.
                </p>
              ) : (
                <div className="space-y-3">
                  {activeReport.citationWeaknesses.map((item) => {
                    const pNum = getDisplayPageNo(item.pageId, item.pageNumber);
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-bold ${
                              item.severity === 'critical' ? 'text-[#B91C1C]' : 'text-[#78350F]'
                            }`}
                          >
                            {item.severity === 'critical' ? 'حرج · ' : 'تنبيه · '}
                            {item.category}
                          </span>
                          <button
                            type="button"
                            onClick={() => onJumpToPage(activeReport.chapterId, item.pageId)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            <span>
                              ص {toArabicIndic(pNum)} — {item.sectionTitle}
                            </span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        </div>

                        {item.excerpt && (
                          <blockquote className="text-[11px] text-stone-600 bg-white border border-stone-200/80 rounded px-2.5 py-1.5 leading-relaxed">
                            «{item.excerpt}»
                          </blockquote>
                        )}

                        <p className="text-xs text-stone-800 leading-relaxed">
                          {item.issueDescriptionAr}
                        </p>
                        <p className="text-[11px] text-[#1E3A8A] leading-relaxed">
                          <strong>المعالجة المقترحة:</strong> {item.remediationSuggestionAr}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Argument Gaps */}
            <section className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#1E3A8A]" />
                  <h3 className="text-sm font-bold text-[#1C1917]">
                    الفجوات في الحجج العلمية والاستدلال
                  </h3>
                </div>
                <span className="text-xs font-semibold text-[#1E3A8A] tabular-nums">
                  {toArabicIndic(activeReport.argumentGaps.length)} فجوات
                </span>
              </div>

              {activeReport.argumentGaps.length === 0 ? (
                <p className="text-xs text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded p-3">
                  البناء الحجاجي والاستدلالي في صفحات الفصل متماسك ومرتبط بإشكالية البحث.
                </p>
              ) : (
                <div className="space-y-3">
                  {activeReport.argumentGaps.map((gap) => {
                    const pNum = getDisplayPageNo(gap.pageId, gap.pageNumber);
                    const isApplied = Boolean(appliedGapIds[gap.id]);
                    const isApplying = Boolean(applyingGapIds[gap.id]);
                    return (
                      <div
                        key={gap.id}
                        className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-bold ${
                              gap.severity === 'critical' ? 'text-[#B91C1C]' : 'text-[#1E3A8A]'
                            }`}
                          >
                            {gap.severity === 'critical' ? 'فجوة حرجة · ' : 'تحسين حجاجي · '}
                            {gap.gapType}
                          </span>
                          <button
                            type="button"
                            onClick={() => onJumpToPage(activeReport.chapterId, gap.pageId)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            <span>
                              ص {toArabicIndic(pNum)} — {gap.sectionTitle}
                            </span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        </div>

                        {gap.targetExcerpt && (
                          <blockquote className="text-[11px] text-stone-600 bg-white border border-stone-200/80 rounded px-2.5 py-1.5 leading-relaxed">
                            «{gap.targetExcerpt}»
                          </blockquote>
                        )}

                        <p className="text-xs text-stone-800 leading-relaxed">{gap.analysisAr}</p>
                        <p className="text-[11px] text-[#78350F] leading-relaxed">
                          <strong>توصية التقوية البرهانية:</strong> {gap.strengtheningSuggestionAr}
                        </p>

                        {gap.suggestedRevisedExcerpt && (
                          <div className="bg-white border border-stone-200 rounded p-2.5 space-y-2">
                            <div className="text-[10.5px] font-bold text-emerald-900">
                              صياغة مقترحة لتقوية الحجة (مع حفظ علامات التوثيق):
                            </div>
                            <p className="text-[11px] text-stone-700 leading-relaxed">
                              {gap.suggestedRevisedExcerpt}
                            </p>
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => void handleApplyGap(gap)}
                                disabled={isApplying || isApplied}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                                  isApplied
                                    ? 'bg-emerald-800 text-white'
                                    : 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                                } disabled:opacity-65`}
                              >
                                {isApplying ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isApplied
                                    ? 'تم تطبيق تقوية الحجة وحفظ نسخة للمقارنة'
                                    : isApplying
                                      ? 'جارٍ التحديث...'
                                      : 'تطبيق تقوية الحجة في الصفحة'}
                                </span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Pre-export checklist */}
          {activeReport.preExportChecklist.length > 0 && (
            <div className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
                  <ShieldCheck className="w-4 h-4 text-[#1E3A8A]" />
                  <span>قائمة التحقق النهائية قبل التصدير</span>
                </div>
                <span className="text-[11px] text-stone-500 tabular-nums">
                  {toArabicIndic(
                    activeReport.preExportChecklist.filter((c) => c.passed).length
                  )}{' '}
                  / {toArabicIndic(activeReport.preExportChecklist.length)} بنود مستوفاة
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeReport.preExportChecklist.map((chk) => (
                  <div
                    key={chk.id}
                    className="flex items-start gap-2.5 p-3 bg-[#FBF9F5] border border-stone-200 rounded-md text-xs"
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-bold text-[#1C1917]">{chk.labelAr}</div>
                      <p className="text-[11px] text-stone-600">{chk.detailAr}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
