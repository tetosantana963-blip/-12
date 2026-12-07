import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  FileCheck2,
  GitBranch,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  Workflow,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ConclusionHypothesisLink,
  ConclusionsAnalysisReport,
  LogicalLinkStatus,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';
import { countArabicWords } from '../lib/versionDiff';

interface ConclusionsAnalyzerViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onApplyRevision: (
    targetPageId: string,
    originalExcerpt: string,
    rewrittenText: string
  ) => Promise<void>;
  onOpenRecommender?: (chapterId?: string) => void;
}

const REPORT_CACHE_PREFIX = 'mishkat_conclusions_report_v1_';
const CUSTOM_HYPOTHESES_PREFIX = 'mishkat_custom_hypotheses_v1_';

function getPageTimestampMs(pg: ManuscriptPage): number {
  const ts = pg.updatedAt as unknown as { toMillis?: () => number; seconds?: number } | undefined;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function buildManuscriptFingerprint(pages: ManuscriptPage[], hypotheses: string[]): string {
  const totalWords = pages.reduce((sum, pg) => sum + countArabicWords(pg.content || ''), 0);
  const latestMs = pages.reduce((max, pg) => Math.max(max, getPageTimestampMs(pg)), 0);
  return `${pages.length}:${totalWords}:${latestMs}:${hypotheses.join('|').length}`;
}

function getStatusPresentation(status: LogicalLinkStatus): {
  label: string;
  badgeClass: string;
  surfaceClass: string;
} {
  if (status === 'aligned') {
    return {
      label: 'اتساق منطقي تام',
      badgeClass: 'bg-emerald-50 text-[#14532D] border-emerald-200',
      surfaceClass: 'border-stone-200 bg-white',
    };
  }
  if (status === 'partial') {
    return {
      label: 'اتساق جزئي — يحتاج ضبطاً',
      badgeClass: 'bg-amber-50 text-[#78350F] border-amber-200',
      surfaceClass: 'border-amber-200 bg-[#FBF9F5]',
    };
  }
  if (status === 'weak_link') {
    return {
      label: 'رابط استدلالي ضعيف',
      badgeClass: 'bg-orange-50 text-orange-900 border-orange-200',
      surfaceClass: 'border-orange-200 bg-[#FBF9F5]',
    };
  }
  return {
    label: 'تعارض مع المقدمة العلمية',
    badgeClass: 'bg-red-50 text-red-900 border-red-200',
    surfaceClass: 'border-red-200 bg-red-50/30',
  };
}

export const ConclusionsAnalyzerView: React.FC<ConclusionsAnalyzerViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  displayPageNumById,
  onJumpToPage,
  onApplyRevision,
  onOpenRecommender,
}) => {
  const reportCacheKey = `${REPORT_CACHE_PREFIX}${project.id}`;
  const hypothesesStorageKey = `${CUSTOM_HYPOTHESES_PREFIX}${project.id}`;

  const [customHypotheses, setCustomHypotheses] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(hypothesesStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(String);
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [report, setReport] = useState<ConclusionsAnalysisReport | null>(() => {
    try {
      const raw = localStorage.getItem(reportCacheKey);
      if (raw) return JSON.parse(raw) as ConclusionsAnalysisReport;
    } catch {
      // ignore
    }
    return null;
  });

  useEffect(() => {
    try {
      const rawH = localStorage.getItem(hypothesesStorageKey);
      setCustomHypotheses(rawH ? (JSON.parse(rawH) as string[]).map(String) : []);
    } catch {
      setCustomHypotheses([]);
    }
    try {
      const rawR = localStorage.getItem(reportCacheKey);
      setReport(rawR ? (JSON.parse(rawR) as ConclusionsAnalysisReport) : null);
    } catch {
      setReport(null);
    }
  }, [hypothesesStorageKey, reportCacheKey]);

  const [newHypothesisInput, setNewHypothesisInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'needs_revision' | 'aligned' | 'unaddressed'>(
    'all'
  );
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [editedSuggestionMap, setEditedSuggestionMap] = useState<Record<string, string>>({});
  const [applyingLinkId, setApplyingLinkId] = useState<string | null>(null);
  const [appliedLinkIds, setAppliedLinkIds] = useState<Set<string>>(new Set());
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  const currentFingerprint = useMemo(
    () => buildManuscriptFingerprint(pages, customHypotheses),
    [pages, customHypotheses]
  );

  const saveHypotheses = useCallback(
    (next: string[]) => {
      setCustomHypotheses(next);
      try {
        localStorage.setItem(hypothesesStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
    },
    [hypothesesStorageKey]
  );

  const handleAddHypothesis = () => {
    const clean = newHypothesisInput.trim();
    if (!clean) return;
    if (customHypotheses.includes(clean)) {
      setNewHypothesisInput('');
      return;
    }
    saveHypotheses([...customHypotheses, clean]);
    setNewHypothesisInput('');
  };

  const handleRemoveHypothesis = (idx: number) => {
    saveHypotheses(customHypotheses.filter((_, i) => i !== idx));
  };

  const handleRunAnalysis = async () => {
    if (pages.length === 0) {
      setErrorMsg('لا توجد صفحات محررة بعد لتحليل الروابط المنطقية بين النتائج والفرضيات.');
      return;
    }

    setAnalyzing(true);
    setErrorMsg(null);
    setAppliedLinkIds(new Set());

    try {
      const data = await fetchApiJson<Omit<ConclusionsAnalysisReport, 'manuscriptFingerprint'>>(
        '/api/manuscript/conclusions-analyzer',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            subtitle: project.subtitle || '',
            field: project.field,
            documentType: project.documentType,
            outlineSummary: project.outlineSummary || '',
            customHypotheses,
            chapters: chapters.map((c) => ({
              id: c.id,
              orderIndex: c.orderIndex,
              title: c.title,
              objective: c.objective,
              status: c.status,
            })),
            pages: pages.map((pg) => ({
              pageId: pg.id,
              chapterId: pg.chapterId,
              pageNumber: displayPageNumById.get(pg.id) ?? pg.pageNumber,
              sectionTitle: pg.sectionTitle,
              content: pg.content,
              footnotesCount: Array.isArray(pg.footnotes) ? pg.footnotes.length : 0,
            })),
            sourcesCount: sources.length,
          }),
        }
      );

      const fullReport: ConclusionsAnalysisReport = {
        ...data,
        manuscriptFingerprint: currentFingerprint,
      };
      setReport(fullReport);
      try {
        localStorage.setItem(reportCacheKey, JSON.stringify(fullReport));
      } catch {
        // ignore quota issues
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام تحليل الروابط المنطقية والاستنتاجات.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleApplySuggestion = async (link: ConclusionHypothesisLink) => {
    const chosenText = (editedSuggestionMap[link.id] ?? link.academicRevisionSuggestion).trim();
    if (!chosenText) return;
    setApplyingLinkId(link.id);
    setErrorMsg(null);
    try {
      await onApplyRevision(link.pageId, link.conclusionExcerpt, chosenText);
      setAppliedLinkIds((prev) => new Set(prev).add(link.id));
      setEditingLinkId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر تطبيق تعديل الصياغة الأكاديمية على الصفحة.'
      );
    } finally {
      setApplyingLinkId(null);
    }
  };

  const handleCopySuggestion = async (link: ConclusionHypothesisLink) => {
    const text = (editedSuggestionMap[link.id] ?? link.academicRevisionSuggestion).trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLinkId(link.id);
      setTimeout(() => setCopiedLinkId(null), 2000);
    } catch {
      // clipboard blocked
    }
  };

  const stats = useMemo(() => {
    const links = report?.links || [];
    const needsRevision = links.filter((l) => l.linkStatus !== 'aligned').length;
    const criticalOrWeak = links.filter(
      (l) => l.linkStatus === 'contradictory' || l.linkStatus === 'weak_link'
    ).length;
    const alignedCount = links.filter((l) => l.linkStatus === 'aligned').length;
    const unaddressedCount = report?.unaddressedHypotheses.length ?? 0;

    return {
      totalLinks: links.length,
      needsRevision,
      criticalOrWeak,
      alignedCount,
      unaddressedCount,
    };
  }, [report]);

  const filteredLinks = useMemo(() => {
    const links = report?.links || [];
    if (filterMode === 'needs_revision') {
      return links.filter((l) => l.linkStatus !== 'aligned');
    }
    if (filterMode === 'aligned') {
      return links.filter((l) => l.linkStatus === 'aligned');
    }
    return links;
  }, [report, filterMode]);

  const isStale = Boolean(report && report.manuscriptFingerprint !== currentFingerprint);

  return (
    <div dir="rtl" className="space-y-6">
      {/* Header Panel */}
      <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A]">
              <Workflow className="w-4 h-4 shrink-0" />
              <span>مختبر الفحص الاستدلالي واتساق المقدمات</span>
            </div>
            <h2 className="text-xl font-bold text-[#1C1917] font-serif">
              محلل الاستنتاجات — تدقيق الروابط المنطقية مع الفرضيات الأساسية
            </h2>
            <p className="text-xs text-stone-600 max-w-3xl leading-relaxed">
              يفحص الملاءمة الاستدلالية بين نتائج البحث المستخلصة والفرضيات والمقدمات العلمية الأولى،
              ويكشف القفزات التعميمية أو التناقضات المنهجية مع اقتراح صياغة أكاديمية منضبطة قابلة للتطبيق الفوري.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {report && onOpenRecommender && (
              <button
                type="button"
                onClick={() => onOpenRecommender(report.links[0]?.chapterId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookMarked className="w-4 h-4" />
                <span>توصية مصادر لسد الفجوات</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRunAnalysis()}
              disabled={analyzing || pages.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>
                {analyzing
                  ? 'جارٍ تحليل الروابط المنطقية...'
                  : report
                    ? 'إعادة تحليل الاستنتاجات'
                    : 'تحليل الاستنتاجات والفرضيات'}
              </span>
            </button>
          </div>
        </div>

        {/* Custom Hypotheses / Premises Editor */}
        <div className="pt-4 border-t border-stone-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-[#1C1917]">
                الفرضيات الأساسية والمقدمات العلمية المستهدفة بالفحص
              </h3>
              <p className="text-[11px] text-stone-500">
                يستخلص المحلل تلقائياً مقدمات البحث من الخطة العامة والفصول الأولى، ويمكنك إضافة فرضياتك الدقيقة هنا لإلزامه بفحصها نصاً.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newHypothesisInput}
              onChange={(e) => setNewHypothesisInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddHypothesis();
                }
              }}
              placeholder="مثال: يؤدي توحيد معايير التوثيق الرقمي إلى خفض نسبة الأخطاء المنهجية في الرسائل العلمية..."
              className="flex-1 px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
            <button
              type="button"
              onClick={handleAddHypothesis}
              disabled={!newHypothesisInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة فرضية</span>
            </button>
          </div>

          {customHypotheses.length > 0 && (
            <div className="divide-y divide-stone-200 border border-stone-200 rounded-md bg-[#FBF9F5]">
              {customHypotheses.map((hyp, idx) => (
                <div
                  key={`${idx}-${hyp.slice(0, 20)}`}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="text-[#1C1917] leading-relaxed">
                    <span className="font-bold text-[#1E3A8A] ml-1.5 tabular-nums">
                      ف{toArabicIndic(idx + 1)}:
                    </span>
                    {hyp}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveHypothesis(idx)}
                    title="حذف الفرضية"
                    className="p-1 text-stone-400 hover:text-red-700 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {isStale && (
          <div className="flex items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-[#78350F]">
            <span>
              طُبّقت تعديلات جديدة على متن المخطوط أو الفرضيات منذ آخر تحليل — يُنصح بإعادة تشغيل الفحص لتحديث التقرير.
            </span>
            <button
              type="button"
              onClick={() => void handleRunAnalysis()}
              disabled={analyzing}
              className="font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              تحديث الآن
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center justify-between gap-3 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}
      </div>

      {/* Empty State Before First Run */}
      {!report && !analyzing ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-3">
          <Scale className="w-9 h-9 text-[#1E3A8A]/70 mx-auto" />
          <h3 className="text-base font-bold text-[#1C1917] font-serif">
            جاهز لفحص الاتساق المنطقي بين المقدمات والنتائج
          </h3>
          <p className="text-xs text-stone-600 max-w-lg mx-auto leading-relaxed">
            سيقوم «محلل الاستنتاجات» بقراءة {toArabicIndic(pages.length)} صفحة من مخطوطك الحالي، ومقارنة
            النتائج والاستنتاجات الواردة بالفرضيات الأساسية وأهداف الفصول، مع اقتراح تعديلات صياغية أكاديمية دقيقة.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => void handleRunAnalysis()}
              disabled={pages.length === 0}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              <Sparkles className="w-4 h-4" />
              <span>بدء تحليل الاستنتاجات الآن</span>
            </button>
          </div>
        </div>
      ) : analyzing ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#1E3A8A] mx-auto" />
          <div className="text-sm font-bold text-[#1C1917] font-serif">
            جارٍ فحص البنية الاستدلالية ومطابقة النتائج مع المقدمات العلمية...
          </div>
          <p className="text-xs text-stone-500">
            يُراجع المحلل الصفحات المنجزة ({toArabicIndic(pages.length)} صفحة) لاستخلاص المقدمات، تقييم الروابط المنطقية، وصياغة التعديلات الأكاديمية البديلة.
          </p>
        </div>
      ) : report ? (
        <>
          {/* 4-Column Flat KPI Strip */}
          <div className="bg-white border border-stone-200 rounded-md grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-stone-200">
            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>نسبة الاتساق المنطقي الكلية</span>
              </div>
              <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums font-serif">
                {toArabicIndic(report.overallLogicalCoherencePct)}٪
              </div>
              <p className="text-[11px] text-stone-500">
                ترابط النتائج مع الفرضيات والمقدمات
              </p>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5 text-[#14532D]" />
                <span>الروابط المنطقية المحللة</span>
              </div>
              <div className="text-2xl font-bold text-[#1C1917] tabular-nums font-serif">
                {toArabicIndic(stats.totalLinks)}
              </div>
              <p className="text-[11px] text-stone-500">
                منها {toArabicIndic(stats.alignedCount)} متسقة كلياً
              </p>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <Edit3 className="w-3.5 h-3.5 text-[#78350F]" />
                <span>استنتاجات تتطلب ضبط الصياغة</span>
              </div>
              <div className="text-2xl font-bold text-[#78350F] tabular-nums font-serif">
                {toArabicIndic(stats.needsRevision)}
              </div>
              <p className="text-[11px] text-stone-500">
                منها {toArabicIndic(stats.criticalOrWeak)} رابط ضعيف أو متعارض
              </p>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-stone-700" />
                <span>فرضيات غير محسومة بعد</span>
              </div>
              <div className="text-2xl font-bold text-[#1C1917] tabular-nums font-serif">
                {toArabicIndic(stats.unaddressedCount)}
              </div>
              <p className="text-[11px] text-stone-500">
                مقدمات بانتظار استنتاج أو نتيجة صريحة
              </p>
            </div>
          </div>

          {/* Methodology Verdict & Extracted Premises Strip */}
          <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-[#1E3A8A]">
                الحكم المنهجي على البناء الاستدلالي للبحث
              </h3>
              <p className="text-sm text-[#1C1917] leading-relaxed font-serif">
                {report.methodologyVerdict}
              </p>
            </div>

            {report.extractedPremises.length > 0 && (
              <div className="pt-3 border-t border-stone-200 space-y-2">
                <div className="text-xs font-bold text-stone-700">
                  المقدمات والفرضيات المعتمدة في المطابقة ({toArabicIndic(report.extractedPremises.length)}):
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {report.extractedPremises.map((prem) => (
                    <div
                      key={prem.id}
                      className="p-3 bg-[#FBF9F5] border border-stone-200 rounded-md text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#1E3A8A]">{prem.label}</span>
                        <span className="text-[11px] text-stone-500">
                          {prem.sourceOrigin === 'user_custom'
                            ? 'مدخلة من الباحث'
                            : prem.sourceOrigin === 'intro_chapter'
                              ? 'من التمهيد والفصول الأولى'
                              : 'من الخطة العلمية'}
                        </span>
                      </div>
                      <p className="text-stone-700 leading-relaxed">{prem.statement}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-stone-100 border border-stone-200 rounded-md">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                جميع الروابط ({toArabicIndic(stats.totalLinks)})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('needs_revision')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'needs_revision'
                    ? 'bg-white text-[#78350F] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                بحاجة لتعديل الصياغة ({toArabicIndic(stats.needsRevision)})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('aligned')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'aligned'
                    ? 'bg-white text-[#14532D] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                متسقة كلياً ({toArabicIndic(stats.alignedCount)})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('unaddressed')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'unaddressed'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                فرضيات غير محسومة ({toArabicIndic(stats.unaddressedCount)})
              </button>
            </div>
          </div>

          {/* Unaddressed Hypotheses View */}
          {filterMode === 'unaddressed' ? (
            <div className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
              <h3 className="text-base font-bold text-[#1C1917] font-serif">
                الفرضيات والمقدمات غير المغطاة في النتائج الحالية
              </h3>
              {report.unaddressedHypotheses.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#14532D] bg-emerald-50/50 border border-emerald-200 rounded-md">
                  جميع الفرضيات المستخلصة نوقشت أو قوبلت بنتائج في الصفحات الحالية من البحث.
                </div>
              ) : (
                <div className="space-y-3">
                  {report.unaddressedHypotheses.map((item, idx) => (
                    <div
                      key={`${idx}-${item.hypothesisLabel}`}
                      className="p-4 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-2"
                    >
                      <div className="text-xs font-bold text-[#78350F]">{item.hypothesisLabel}</div>
                      <p className="text-sm font-semibold text-[#1C1917]">{item.statement}</p>
                      <p className="text-xs text-stone-700 leading-relaxed">
                        <span className="font-semibold text-[#1E3A8A]">التوصية لسد النقص الاستدلالي: </span>
                        {item.recommendation}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Conclusion <-> Hypothesis Logical Link Cards */
            <div className="space-y-4">
              {filteredLinks.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-md p-8 text-center text-xs text-stone-500">
                  لا توجد روابط مطابقة لهذا الفلتر.
                </div>
              ) : (
                filteredLinks.map((link) => {
                  const statusStyle = getStatusPresentation(link.linkStatus);
                  const isEditing = editingLinkId === link.id;
                  const draftRevision =
                    editedSuggestionMap[link.id] ?? link.academicRevisionSuggestion;
                  const isApplied = appliedLinkIds.has(link.id);
                  const isApplying = applyingLinkId === link.id;

                  return (
                    <div
                      key={link.id}
                      className={`border rounded-md p-5 space-y-4 ${statusStyle.surfaceClass}`}
                    >
                      {/* Top Meta Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${statusStyle.badgeClass}`}
                          >
                            {statusStyle.label}
                          </span>
                          <span className="font-bold text-[#1E3A8A] tabular-nums">
                            درجة الترابط: {toArabicIndic(link.logicalScore)}٪
                          </span>
                          <span className="text-stone-400">·</span>
                          <span className="text-stone-700 font-medium">
                            الفصل {toArabicIndic(link.chapterOrder)}: {link.chapterTitle} (ص{' '}
                            {toArabicIndic(link.pageNumber)})
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {link.linkStatus !== 'aligned' && onOpenRecommender && (
                            <button
                              type="button"
                              onClick={() => onOpenRecommender(link.chapterId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#78350F] bg-white border border-amber-300 rounded hover:bg-amber-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <BookMarked className="w-3.5 h-3.5" />
                              <span>مصادر داعمة</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onJumpToPage(link.chapterId, link.pageId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/30 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span>فتح الصفحة في المحرر</span>
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Premise <-> Conclusion Pairing */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="p-3.5 bg-white border border-stone-200 rounded-md space-y-1.5">
                          <div className="text-[11px] font-bold text-[#1E3A8A]">
                            المقدمة العلمية / الفرضية المرجعية — {link.hypothesisLabel}
                          </div>
                          <p className="text-xs text-[#1C1917] leading-relaxed font-medium">
                            {link.hypothesisStatement}
                          </p>
                        </div>

                        <div className="p-3.5 bg-white border border-stone-200 rounded-md space-y-1.5">
                          <div className="text-[11px] font-bold text-[#78350F]">
                            النتيجة / الاستنتاج المرصود — {link.conclusionTitle}
                          </div>
                          <p className="text-xs text-stone-800 leading-relaxed font-serif">
                            «{link.conclusionExcerpt}»
                          </p>
                        </div>
                      </div>

                      {/* Logical Analysis & Gap */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 bg-white/80 border border-stone-200 rounded-md space-y-1">
                          <span className="font-bold text-[#1C1917] block">
                            تحليل الاتساق المنطقي:
                          </span>
                          <p className="text-stone-700 leading-relaxed">
                            {link.premiseConsistencyAnalysis}
                          </p>
                        </div>
                        <div className="p-3 bg-white/80 border border-stone-200 rounded-md space-y-1">
                          <span className="font-bold text-[#78350F] block">
                            مكمن القصور أو الفجوة الاستدلالية:
                          </span>
                          <p className="text-stone-700 leading-relaxed">
                            {link.logicalFlawOrGap || 'لا يوجد خلل منطقي جوهري.'}
                          </p>
                        </div>
                      </div>

                      {/* Suggested Academic Wording Revision */}
                      <div className="p-4 bg-white border border-[#1E3A8A]/25 rounded-md space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold text-[#14532D] flex items-center gap-1.5">
                            <FileCheck2 className="w-4 h-4 shrink-0" />
                            <span>التعديل المقترح للصياغة الأكاديمية المنضبطة</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setEditingLinkId(isEditing ? null : link.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>{isEditing ? 'إلغاء التعديل اليدوي' : 'تحرير المقترح قبل التطبيق'}</span>
                          </button>
                        </div>

                        {isEditing ? (
                          <textarea
                            rows={3}
                            value={draftRevision}
                            onChange={(e) =>
                              setEditedSuggestionMap((prev) => ({
                                ...prev,
                                [link.id]: e.target.value,
                              }))
                            }
                            className="w-full p-3 text-sm font-serif text-[#1C1917] bg-[#FBF9F5] border border-stone-300 rounded-md leading-7 focus:outline-none focus:border-[#1E3A8A]"
                          />
                        ) : (
                          <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded text-sm text-[#1C1917] font-serif leading-7">
                            {draftRevision}
                          </div>
                        )}

                        <p className="text-[11px] text-stone-600 leading-relaxed">
                          <span className="font-semibold text-stone-800">سبب التعديل الأسلوبي: </span>
                          {link.revisionRationale}
                        </p>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleCopySuggestion(link)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedLinkId === link.id ? (
                              <Check className="w-3.5 h-3.5 text-[#14532D]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedLinkId === link.id ? 'تم النسخ' : 'نسخ الصياغة'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isApplying || isApplied || !draftRevision.trim()}
                            onClick={() => void handleApplySuggestion(link)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 ${
                              isApplied
                                ? 'bg-[#14532D] text-white'
                                : 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                            }`}
                          >
                            {isApplying ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isApplied ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isApplying
                                ? 'جارٍ الحفظ في المخطوط...'
                                : isApplied
                                  ? 'تم تطبيق الصياغة وحفظها'
                                  : 'تطبيق الصياغة في المخطوط'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
