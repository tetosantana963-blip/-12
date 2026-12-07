import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  BookOpenCheck,
  CheckCircle2,
  Loader2,
  Quote,
  Search,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
  QuoteDiscrepancyType,
  QuoteVerificationAiFinding,
  QuoteVerificationAiResult,
  QuoteVerificationFinding,
} from '../types/academic';
import { analyzeQuoteVerification } from '../lib/quoteVerifier';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

function formatDigitsArabic(val: string | number): string {
  return String(val).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

interface QuoteVerificationAgentViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById?: Map<string, number>;
  aiResult?: QuoteVerificationAiResult | null;
  onSaveAiResult?: (res: QuoteVerificationAiResult) => void;
  onJumpToPage: (chapterId: string, pageId: string) => void;
  onApplyQuoteCorrection?: (params: {
    pageId: string;
    originalQuote: string;
    correctedQuote?: string;
    footnoteMarker?: string;
    correctedFootnoteText?: string;
    correctedPageRef?: string;
  }) => Promise<boolean>;
  onSaveQuoteToSourceLibrary?: (params: {
    sourceId: string;
    quoteText: string;
    pageRef?: string;
  }) => Promise<boolean>;
}

type QuoteFilterMode =
  | 'all'
  | 'conflicts'
  | 'text_mismatch'
  | 'metadata_conflict'
  | 'unlinked'
  | 'verified';

function getDiscrepancyLabel(type: QuoteDiscrepancyType): string {
  switch (type) {
    case 'text_mismatch':
      return 'تضارب نص الاقتباس';
    case 'meaning_or_year_conflict':
      return 'تضارب سنة النشر';
    case 'author_mismatch':
      return 'تضارب اسم المؤلف';
    case 'page_ref_mismatch':
      return 'تضارب رقم الصفحة';
    case 'wrong_source_attribution':
      return 'إسناد لمصدر غير مطابق';
    case 'unlinked_quote':
      return 'اقتباس غير مربوط بمصدر';
    default:
      return 'مطابق وموثق';
  }
}

export const QuoteVerificationAgentView: React.FC<QuoteVerificationAgentViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  displayPageNumById,
  aiResult = null,
  onSaveAiResult,
  onJumpToPage,
  onApplyQuoteCorrection,
  onSaveQuoteToSourceLibrary,
}) => {
  const [filterMode, setFilterMode] = useState<QuoteFilterMode>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [savingLibId, setSavingLibId] = useState<string | null>(null);

  const report = useMemo(
    () => analyzeQuoteVerification(pages, sources, chapters, displayPageNumById),
    [pages, sources, chapters, displayPageNumById]
  );

  const aiByFindingId = useMemo(
    () =>
      new Map<string, QuoteVerificationAiFinding>(
        (aiResult?.findings || []).map((f) => [f.findingId, f])
      ),
    [aiResult]
  );

  const mergedFindings = useMemo(() => {
    return report.findings.map((f) => {
      const ai = aiByFindingId.get(f.id);
      if (!ai) return f;
      const isAiConflict =
        ai.verdict === 'confirmed_conflict' || ai.verdict === 'subtle_distortion';
      return {
        ...f,
        severity: isAiConflict
          ? ai.verdict === 'confirmed_conflict'
            ? 'critical'
            : 'warning'
          : f.severity,
        issueDetailsAr: ai.discrepancyExplanationAr || f.issueDetailsAr,
        suggestedCorrectedQuote: ai.suggestedCorrectedQuote || f.suggestedCorrectedQuote,
        suggestedCorrectedFootnoteText:
          ai.suggestedCorrectedFootnoteText || f.suggestedCorrectedFootnoteText,
        suggestedCorrectedPageRef:
          ai.suggestedCorrectedPageRef || f.suggestedCorrectedPageRef,
      };
    });
  }, [report.findings, aiByFindingId]);

  const filteredFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedFindings.filter((item) => {
      if (chapterFilter !== 'all' && item.chapterId !== chapterFilter) return false;

      if (filterMode === 'conflicts' && item.severity === 'verified') return false;
      if (filterMode === 'text_mismatch' && item.discrepancyType !== 'text_mismatch') {
        return false;
      }
      if (
        filterMode === 'metadata_conflict' &&
        item.discrepancyType !== 'meaning_or_year_conflict' &&
        item.discrepancyType !== 'author_mismatch' &&
        item.discrepancyType !== 'page_ref_mismatch' &&
        item.discrepancyType !== 'wrong_source_attribution'
      ) {
        return false;
      }
      if (filterMode === 'unlinked' && item.discrepancyType !== 'unlinked_quote') {
        return false;
      }
      if (filterMode === 'verified' && item.severity !== 'verified') return false;

      if (q) {
        const hay = `${item.quoteText} ${item.matchedSourceTitle || ''} ${
          item.matchedSourceAuthors || ''
        } ${item.issueTitleAr} ${item.chapterTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedFindings, filterMode, chapterFilter, searchQuery]);

  const handleRunDeepAiCheck = async () => {
    if (report.findings.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    setNotice(null);

    try {
      // Prioritize conflicts & unverified items first, up to 16 candidates
      const sortedForAi = [...report.findings].sort((a, b) => {
        const rank = { critical: 0, warning: 1, verified: 2 };
        return rank[a.severity] - rank[b.severity];
      });

      const data = await fetchApiJson<QuoteVerificationAiResult>(
        '/api/manuscript/quote-verify-analyze',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            citationStyle: project.citationStyle,
            candidates: sortedForAi.slice(0, 16).map((f) => ({
              findingId: f.id,
              pageNumber: f.pageNumber,
              chapterTitle: f.chapterTitle,
              quoteText: f.quoteText,
              surroundingContext: f.surroundingContext,
              linkedFootnoteMarker: f.linkedFootnoteMarker,
              linkedFootnoteText: f.linkedFootnoteText,
              matchedSourceTitle: f.matchedSourceTitle,
              matchedSourceAuthors: f.matchedSourceAuthors,
              matchedSourceYear: f.matchedSourceYear,
              libraryRecordedQuote: f.libraryRecordedQuote,
              libraryRecordedPageRef: f.libraryRecordedPageRef,
              initialIssueTitleAr: f.issueTitleAr,
            })),
            librarySources: sources.slice(0, 25).map((s) => ({
              id: s.id,
              title: s.title,
              authors: s.authors,
              year: s.year,
              keyQuotes: (s.keyQuotes || []).slice(0, 4),
            })),
          }),
        }
      );

      onSaveAiResult?.(data);
      setNotice(
        `أنهى وكيل فحص الاقتباسات التحقق العميق من ${toArabicIndic(
          data.findings?.length || 0
        )} اقتباس مباشر.`
      );
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'تعذر تشغيل التحقق العميق بالذكاء الاصطناعي.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyFix = async (item: QuoteVerificationFinding) => {
    if (!onApplyQuoteCorrection) return;
    if (
      !item.suggestedCorrectedQuote &&
      !item.suggestedCorrectedFootnoteText &&
      !item.suggestedCorrectedPageRef
    ) {
      return;
    }

    setApplyingId(item.id);
    setAiError(null);
    setNotice(null);
    try {
      const ok = await onApplyQuoteCorrection({
        pageId: item.pageId,
        originalQuote: item.quoteText,
        correctedQuote: item.suggestedCorrectedQuote,
        footnoteMarker: item.linkedFootnoteMarker,
        correctedFootnoteText: item.suggestedCorrectedFootnoteText,
        correctedPageRef: item.suggestedCorrectedPageRef,
      });
      if (ok) {
        setNotice(
          `تم تطبيق التصحيح في ص ${toArabicIndic(
            item.pageNumber
          )} وحفظ نسخة موثقة في سجل تغييرات الفصل.`
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'تعذر تطبيق التصحيح في المخطوط.');
    } finally {
      setApplyingId(null);
    }
  };

  const handleSaveToLibrary = async (item: QuoteVerificationFinding) => {
    if (!onSaveQuoteToSourceLibrary || !item.matchedSourceId) return;
    setSavingLibId(item.id);
    setAiError(null);
    setNotice(null);
    try {
      const ok = await onSaveQuoteToSourceLibrary({
        sourceId: item.matchedSourceId,
        quoteText: item.quoteText,
        pageRef: item.inlinePageRefMention ? `ص ${item.inlinePageRefMention}` : undefined,
      });
      if (ok) {
        setNotice(
          `تم حفظ الشاهد النصي داخل السجل المرجعي للمصدر «${item.matchedSourceTitle}» في المكتبة.`
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'تعذر حفظ الشاهد في مكتبة المصادر.');
    } finally {
      setSavingLibId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Panel */}
      <section className="bg-white border border-stone-200 rounded-md overflow-hidden">
        <div className="px-6 py-5 bg-[#FBF9F5] border-b border-stone-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              <h2 className="text-lg font-bold text-[#1C1917] font-academic">
                وكيل فحص الاقتباسات ومطابقة البيانات المرجعية
              </h2>
            </div>
            <p className="text-xs text-stone-600 leading-relaxed max-w-3xl">
              يمسح تلقائياً كافة الاقتباسات المباشرة في متن الصفحات («...» و&quot;...&quot;) ويطابقها مع المصادر والشواهد المحفوظة في مكتبة المشروع لرصد أي تضارب في النص أو المؤلف أو سنة النشر أو رقم الصفحة.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRunDeepAiCheck()}
            disabled={aiLoading || report.totalQuotesScanned === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {aiLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {aiLoading
                ? 'جارٍ مطابقة الاقتباسات بالذكاء الاصطناعي...'
                : 'تشغيل التحقق العميق بالذكاء الاصطناعي'}
            </span>
          </button>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200">
          <div className="p-5 space-y-1">
            <div className="text-xs text-stone-500">الاقتباسات المباشرة المرصودة</div>
            <div className="text-2xl font-bold text-[#1C1917] tabular-nums">
              {toArabicIndic(report.totalQuotesScanned)}
            </div>
            <p className="text-[11px] text-stone-500 tabular-nums">
              عبر {toArabicIndic(pages.length)} صفحة · {toArabicIndic(sources.length)} مصدر بالمكتبة
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="text-xs text-stone-500">تضارب نصي أو مرجعي</div>
            <div
              className={`text-2xl font-bold tabular-nums ${
                report.conflictsCount > 0 ? 'text-[#9A3412]' : 'text-[#14532D]'
              }`}
            >
              {toArabicIndic(report.conflictsCount)}
            </div>
            <p className="text-[11px] text-stone-500 tabular-nums">
              {report.criticalConflictsCount > 0
                ? `${toArabicIndic(report.criticalConflictsCount)} تضارب حرج يستوجب المراجعة`
                : 'لا توجد حالات تضارب حرجة'}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="text-xs text-stone-500">اقتباسات مطابقة وموثقة</div>
            <div className="text-2xl font-bold text-[#14532D] tabular-nums">
              {toArabicIndic(report.verifiedCount)}
            </div>
            <p className="text-[11px] text-stone-500 tabular-nums">
              {report.unlinkedCount > 0
                ? `${toArabicIndic(report.unlinkedCount)} اقتباس غير مربوط بمصدر`
                : 'جميع الاقتباسات موثقة بالمكتبة'}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="text-xs text-stone-500">مؤشر سلامة الاقتباسات</div>
            <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums">
              {toArabicIndic(report.integrityScorePct)}٪
            </div>
            <p className="text-[11px] text-stone-500">
              {report.integrityScorePct >= 90
                ? 'أمانة علمية ومطابقة رصينة'
                : 'ينصح بمعالجة التضاربات قبل التصدير'}
            </p>
          </div>
        </div>
      </section>

      {aiResult?.summaryAr && (
        <div className="bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded-md px-5 py-3.5 text-xs text-stone-800 leading-relaxed flex items-start gap-2.5">
          <Sparkles className="w-4 h-4 text-[#1E3A8A] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#1E3A8A] ml-1.5">خلاصة الوكيل الذكي:</span>
            {aiResult.summaryAr}
          </div>
        </div>
      )}

      {aiError && (
        <div className="bg-red-50 border border-red-200 rounded-md px-4 py-3 text-xs text-red-800">
          {aiError}
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md px-4 py-3 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      {/* Filter & Search Bar */}
      <section className="bg-white border border-stone-200 rounded-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-[#EBE6DF]/70 p-1 rounded-md">
          {[
            { id: 'all', label: `الكل (${toArabicIndic(mergedFindings.length)})` },
            {
              id: 'conflicts',
              label: `التضاربات (${toArabicIndic(
                mergedFindings.filter((f) => f.severity !== 'verified').length
              )})`,
            },
            { id: 'text_mismatch', label: 'تضارب النص' },
            { id: 'metadata_conflict', label: 'تضارب البيانات المرجعية' },
            { id: 'unlinked', label: 'غير منسوب' },
            { id: 'verified', label: 'مطابق وموثق' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id as QuoteFilterMode)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filterMode === tab.id
                  ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={chapterFilter}
            onChange={(e) => setChapterFilter(e.target.value)}
            aria-label="تصفية حسب الفصل"
            className="px-3 py-1.5 text-xs bg-[#FBF9F5] border border-stone-200 rounded focus:outline-none focus:border-[#1E3A8A]"
          >
            <option value="all">كل الفصول</option>
            {chapters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {toArabicIndic(ch.orderIndex)}. {ch.title}
              </option>
            ))}
          </select>

          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في الاقتباس أو المصدر..."
              className="w-full pr-8 pl-3 py-1.5 text-xs bg-[#FBF9F5] border border-stone-200 rounded focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>
        </div>
      </section>

      {/* Findings List */}
      {report.totalQuotesScanned === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
          <Quote className="w-10 h-10 text-stone-300 mx-auto" />
          <h3 className="text-base font-bold text-[#1C1917]">
            لم تُرصد اقتباسات نصية مباشرة بين علامات التنصيص بعد
          </h3>
          <p className="text-xs text-stone-500 max-w-lg mx-auto leading-relaxed">
            ضع الاقتباسات المباشرة في متن الصفحات بين علامتي تنصيص مثل «...» أو &quot;...&quot;، وسيقوم الوكيل آلياً بمطابقتها مع الشواهد والبيانات الببليوجرافية المسجلة في مكتبة المصادر.
          </p>
        </div>
      ) : filteredFindings.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center text-xs text-stone-500">
          لا توجد نتائج تطابق عوامل التصفية المحددة.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredFindings.map((item) => {
            const isCritical = item.severity === 'critical';
            const isWarning = item.severity === 'warning';
            const statusColor = isCritical
              ? 'text-[#9A3412]'
              : isWarning
                ? 'text-[#78350F]'
                : 'text-[#14532D]';
            const cardBorder = isCritical
              ? 'border-red-200 bg-red-50/20'
              : isWarning
                ? 'border-amber-200 bg-amber-50/20'
                : 'border-stone-200 bg-white';

            const aiFinding = aiByFindingId.get(item.id);
            const hasFix = Boolean(
              item.suggestedCorrectedQuote ||
                item.suggestedCorrectedFootnoteText ||
                item.suggestedCorrectedPageRef
            );

            return (
              <article
                key={item.id}
                className={`border rounded-md p-5 space-y-4 ${cardBorder}`}
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200/80 pb-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`inline-flex items-center gap-1.5 font-bold ${statusColor}`}>
                        {isCritical ? (
                          <ShieldAlert className="w-4 h-4 shrink-0" />
                        ) : isWarning ? (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        )}
                        <span>{getDiscrepancyLabel(item.discrepancyType)}</span>
                      </span>
                      <span aria-hidden="true" className="text-stone-300">
                        ·
                      </span>
                      <span className="text-stone-600 tabular-nums">
                        ف{toArabicIndic(item.chapterOrder)}: {item.chapterTitle} · ص{' '}
                        {toArabicIndic(item.pageNumber)}
                      </span>
                      {item.linkedFootnoteMarker && (
                        <>
                          <span aria-hidden="true" className="text-stone-300">
                            ·
                          </span>
                          <span className="text-[#1E3A8A] font-semibold tabular-nums">
                            حاشية {item.linkedFootnoteMarker}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#1C1917]">{item.issueTitleAr}</h3>
                  </div>

                  {item.textSimilarityPct >= 0 && (
                    <div className="text-left shrink-0 tabular-nums">
                      <div className={`text-base font-bold ${statusColor}`}>
                        {toArabicIndic(item.textSimilarityPct)}٪
                      </div>
                      <div className="text-[10.5px] text-stone-500">تطابق النص</div>
                    </div>
                  )}
                </div>

                {/* Forensic Side-by-Side Comparison */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left: Quote in Manuscript */}
                  <div className="bg-white border border-stone-200 rounded p-4 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-stone-500">
                      <span className="font-bold text-[#1C1917]">النص المقتبس في المتن</span>
                      <span className="tabular-nums">
                        {item.inlineAuthorMention ? `المنسوب: ${item.inlineAuthorMention}` : ''}
                        {item.inlineYearMention ? ` (${formatDigitsArabic(item.inlineYearMention)})` : ''}
                      </span>
                    </div>
                    <blockquote className="text-xs text-stone-800 leading-relaxed font-academic bg-[#FBF9F5] p-3 rounded border border-stone-100">
                      «{item.quoteText}»
                    </blockquote>
                    {item.linkedFootnoteText && (
                      <div className="text-[11px] text-stone-600 pt-1 border-t border-stone-100">
                        <span className="font-semibold text-stone-800">نص الحاشية: </span>
                        {item.linkedFootnoteText}
                      </div>
                    )}
                  </div>

                  {/* Right: Library Source Record */}
                  <div className="bg-white border border-stone-200 rounded p-4 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-stone-500">
                      <span className="font-bold text-[#1E3A8A]">البيانات المحفوظة في المكتبة</span>
                      {item.matchedSourceYear && (
                        <span className="tabular-nums font-semibold text-stone-700">
                          السنة: {formatDigitsArabic(item.matchedSourceYear)}
                        </span>
                      )}
                    </div>

                    {item.matchedSourceTitle ? (
                      <div className="space-y-2 text-xs">
                        <div>
                          <div className="font-semibold text-[#1C1917]">
                            {item.matchedSourceTitle}
                          </div>
                          <div className="text-[11px] text-stone-600">
                            المؤلف: {item.matchedSourceAuthors || 'غير محدد'}
                            {item.libraryRecordedPageRef
                              ? ` · موضع الشاهد: ${item.libraryRecordedPageRef}`
                              : ''}
                          </div>
                        </div>

                        {item.libraryRecordedQuote ? (
                          <blockquote className="text-xs text-stone-800 leading-relaxed font-academic bg-[#FBF9F5] p-3 rounded border border-stone-100">
                            «{item.libraryRecordedQuote}»
                          </blockquote>
                        ) : (
                          <div className="text-[11px] text-stone-500 bg-[#FBF9F5] p-2.5 rounded border border-stone-100">
                            لا يوجد شاهد نصي مسجل داخل بطاقة هذا المصدر بعد.
                          </div>
                        )}
                      </div>
                    ) : item.betterMatchingSourceTitle ? (
                      <div className="space-y-1.5 text-xs">
                        <div className="text-[#9A3412] font-semibold">
                          تطابق نصي مع مصدر آخر في المكتبة:
                        </div>
                        <div className="font-bold text-[#1C1917]">
                          {item.betterMatchingSourceTitle}
                        </div>
                        {item.libraryRecordedQuote && (
                          <blockquote className="text-xs text-stone-800 leading-relaxed font-academic bg-[#FBF9F5] p-2.5 rounded border border-stone-100">
                            «{item.libraryRecordedQuote}»
                          </blockquote>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-stone-500 bg-[#FBF9F5] p-3 rounded border border-stone-100">
                        لم يتم العثور على مصدر مطابق في مكتبة المشروع لهذا الاقتباس.
                      </div>
                    )}
                  </div>
                </div>

                {/* Explanation & Suggested Resolution */}
                <div className="bg-white border border-stone-200 rounded p-3.5 space-y-2 text-xs">
                  <div className="text-stone-700 leading-relaxed">
                    <span className="font-bold text-[#1C1917] ml-1">التشخيص:</span>
                    {item.issueDetailsAr}
                    {aiFinding && (
                      <span className="text-[#1E3A8A] font-medium mr-1">
                        (تم التحقق بالذكاء الاصطناعي)
                      </span>
                    )}
                  </div>

                  {hasFix && (
                    <div className="pt-2 border-t border-stone-100 space-y-1 text-[11px] text-[#14532D]">
                      {item.suggestedCorrectedQuote && (
                        <div>
                          <span className="font-bold">الصياغة الحرفية المقترحة: </span>«
                          {item.suggestedCorrectedQuote}»
                        </div>
                      )}
                      {item.suggestedCorrectedFootnoteText && (
                        <div>
                          <span className="font-bold">الحاشية المصححة: </span>
                          {item.suggestedCorrectedFootnoteText}
                        </div>
                      )}
                      {item.suggestedCorrectedPageRef && (
                        <div>
                          <span className="font-bold">رقم الصفحة الصحيح: </span>
                          {item.suggestedCorrectedPageRef}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Action Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onJumpToPage(item.chapterId, item.pageId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>فتح ص {toArabicIndic(item.pageNumber)} في المحرر</span>
                      <ArrowUpLeft className="w-3.5 h-3.5" />
                    </button>

                    {hasFix && onApplyQuoteCorrection && (
                      <button
                        type="button"
                        onClick={() => void handleApplyFix(item)}
                        disabled={applyingId === item.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {applyingId === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        <span>تطبيق التصحيح التلقائي في المتن والحاشية</span>
                      </button>
                    )}

                    {item.matchedSourceId &&
                      !item.libraryHasTextRecord &&
                      onSaveQuoteToSourceLibrary && (
                        <button
                          type="button"
                          onClick={() => void handleSaveToLibrary(item)}
                          disabled={savingLibId === item.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/35 rounded hover:bg-[#78350F]/10 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {savingLibId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <BookOpenCheck className="w-3.5 h-3.5" />
                          )}
                          <span>حفظ الشاهد النصي في مكتبة المصدر</span>
                        </button>
                      )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
