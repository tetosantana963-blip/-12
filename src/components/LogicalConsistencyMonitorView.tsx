import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  GitCompare,
  Layers,
  Loader2,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  Chapter,
  ConceptConsistencyStatus,
  ConsistencyAlertType,
  ConsistencyReconcileOption,
  LogicalConsistencyAlert,
  LogicalConsistencyDeepAuditResponse,
  LogicalConsistencyReconcileResponse,
  LogicalConsistencyReport,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface LogicalConsistencyMonitorViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  report: LogicalConsistencyReport;
  displayPageNumById?: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onApplyRewrite: (
    targetPageId: string,
    originalExcerpt: string,
    rewrittenText: string
  ) => Promise<void>;
}

const ALERT_TYPE_LABELS: Record<ConsistencyAlertType, string> = {
  thesis_conflict: 'تضارب في الأطروحات',
  unjustified_repetition: 'تكرار غير مبرر للأفكار',
  conceptual_drift: 'تباين تعريف المفهوم',
};

const CONCEPT_STATUS_META: Record<
  ConceptConsistencyStatus,
  { label: string; textClass: string }
> = {
  coherent: { label: 'متسق عبر الفصول', textClass: 'text-emerald-800' },
  thesis_conflict: { label: 'تضارب أطروحات مرصود', textClass: 'text-red-700' },
  conceptual_drift: { label: 'تباين تعريفي', textClass: 'text-[#78350F]' },
  unjustified_repetition: { label: 'تكرار غير مبرر', textClass: 'text-[#78350F]' },
};

const STANCE_LABELS = {
  affirmative: 'موقف إثباتي',
  critical_negating: 'موقف ناقد / نافٍ',
  analytical_neutral: 'عرض تحليلي',
} as const;

export const LogicalConsistencyMonitorView: React.FC<LogicalConsistencyMonitorViewProps> = ({
  project,
  chapters,
  pages,
  report,
  displayPageNumById,
  onJumpToPage,
  onApplyRewrite,
}) => {
  const [filterType, setFilterType] = useState<'all' | ConsistencyAlertType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [deepAuditLoading, setDeepAuditLoading] = useState(false);
  const [deepAuditData, setDeepAuditData] = useState<LogicalConsistencyDeepAuditResponse | null>(
    null
  );
  const [deepAlerts, setDeepAlerts] = useState<LogicalConsistencyAlert[]>([]);

  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [reconcileOptionsById, setReconcileOptionsById] = useState<
    Record<string, ConsistencyReconcileOption[]>
  >({});
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDeepAuditData(null);
    setDeepAlerts([]);
    setReconcileOptionsById({});
    setError(null);
    setNotice(null);
  }, [project.id]);

  const combinedAlerts = useMemo(() => {
    const merged = new Map<string, LogicalConsistencyAlert>();
    for (const al of report.alerts) {
      const k = `${al.alertType}::${al.partBChapterOrder}::${al.partBExcerpt.slice(0, 60)}`;
      merged.set(k, al);
    }
    for (const al of deepAlerts) {
      const k = `${al.alertType}::${al.partBChapterOrder}::${al.partBExcerpt.slice(0, 60)}`;
      if (!merged.has(k)) {
        merged.set(k, al);
      }
    }
    return Array.from(merged.values()).sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
      if (a.alertType === 'thesis_conflict' && b.alertType !== 'thesis_conflict') return -1;
      if (b.alertType === 'thesis_conflict' && a.alertType !== 'thesis_conflict') return 1;
      return b.similarityScore - a.similarityScore;
    });
  }, [report.alerts, deepAlerts]);

  const filteredAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedAlerts.filter((al) => {
      if (filterType !== 'all' && al.alertType !== filterType) return false;
      if (!q) return true;
      return (
        al.conceptLabel.toLowerCase().includes(q) ||
        al.diagnosisArabic.toLowerCase().includes(q) ||
        al.partAExcerpt.toLowerCase().includes(q) ||
        al.partBExcerpt.toLowerCase().includes(q) ||
        al.partAChapterTitle.toLowerCase().includes(q) ||
        al.partBChapterTitle.toLowerCase().includes(q)
      );
    });
  }, [combinedAlerts, filterType, searchQuery]);

  const displayScore = useMemo(() => {
    if (deepAuditData) {
      return Math.round((report.overallConsistencyScore + deepAuditData.overallConsistencyScore) / 2);
    }
    return report.overallConsistencyScore;
  }, [deepAuditData, report.overallConsistencyScore]);

  const totalConflicts = combinedAlerts.filter((a) => a.alertType === 'thesis_conflict').length;
  const totalRepetitions = combinedAlerts.filter(
    (a) => a.alertType === 'unjustified_repetition'
  ).length;

  const findMatchingPage = (chapter: Chapter | undefined, excerpt: string) => {
    if (!chapter) return undefined;
    const chPages = pages.filter((p) => p.chapterId === chapter.id);
    if (chPages.length === 0) return undefined;
    const probe = (excerpt || '').trim().slice(0, 36);
    if (!probe) return chPages[0];
    return chPages.find((p) => (p.content || '').includes(probe)) || chPages[0];
  };

  const handleRunDeepConsistencyAudit = async () => {
    const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
    const chaptersPayload = sortedChapters
      .map((ch) => {
        const chPages = pages.filter((p) => p.chapterId === ch.id);
        const combinedText = chPages
          .map((p) => `${p.sectionTitle ? `${p.sectionTitle}: ` : ''}${p.content || ''}`)
          .join('\n\n')
          .trim();
        return {
          orderIndex: ch.orderIndex,
          title: ch.title,
          objective: ch.objective || '',
          textExcerpt: (combinedText || ch.objective || '').slice(0, 2600),
        };
      })
      .filter((c) => c.textExcerpt.trim().length >= 30);

    if (chaptersPayload.length < 2) {
      setError('يلزم توفر نصوص أو أهداف في فصلين على الأقل لتشغيل التدقيق الدلالي الشامل.');
      return;
    }

    setDeepAuditLoading(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetchApiJson<LogicalConsistencyDeepAuditResponse>(
        '/api/manuscript/logical-consistency-audit',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            chapters: chaptersPayload,
          }),
        }
      );

      setDeepAuditData(res);
      const mapped: LogicalConsistencyAlert[] = (res.deepAlerts || []).map((item, idx) => {
        const chA = sortedChapters.find((c) => c.orderIndex === item.partAChapterOrder);
        const chB = sortedChapters.find((c) => c.orderIndex === item.partBChapterOrder);
        const pgA = findMatchingPage(chA, item.partAExcerpt);
        const pgB = findMatchingPage(chB, item.partBExcerpt);

        return {
          id: `ai-lc-${project.id}-${idx}`,
          alertType: item.alertType,
          severity: item.severity,
          conceptLabel: item.conceptLabel,
          similarityScore: item.severity === 'critical' ? 86 : 64,
          partAChapterId: chA?.id || '',
          partAChapterOrder: item.partAChapterOrder,
          partAChapterTitle: item.partAChapterTitle || chA?.title || '',
          partAPageId: pgA?.id || '',
          partAPageNumber: pgA
            ? displayPageNumById?.get(pgA.id) ?? pgA.pageNumber
            : 1,
          partAExcerpt: item.partAExcerpt,
          partBChapterId: chB?.id || '',
          partBChapterOrder: item.partBChapterOrder,
          partBChapterTitle: item.partBChapterTitle || chB?.title || '',
          partBPageId: pgB?.id || '',
          partBPageNumber: pgB
            ? displayPageNumById?.get(pgB.id) ?? pgB.pageNumber
            : 1,
          partBExcerpt: item.partBExcerpt,
          diagnosisArabic: item.diagnosisArabic,
          resolutionGuidanceArabic: item.resolutionGuidanceArabic,
          sourceEngine: 'semantic_ai',
        };
      });

      setDeepAlerts(mapped);
      if (mapped.length === 0) {
        setNotice(
          'أكّد الفحص الدلالي العميق خلو فصول البحث من أي تضارب في الأطروحات أو تكرار غير مبرر للأفكار.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر إتمام الفحص الدلالي للاتساق المنطقي.'
      );
    } finally {
      setDeepAuditLoading(false);
    }
  };

  const handleRequestReconciliation = async (alert: LogicalConsistencyAlert) => {
    setReconcilingId(alert.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetchApiJson<LogicalConsistencyReconcileResponse>(
        '/api/manuscript/logical-consistency-reconcile',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            alert: {
              alertType: alert.alertType,
              conceptLabel: alert.conceptLabel,
              partAChapterOrder: alert.partAChapterOrder,
              partAChapterTitle: alert.partAChapterTitle,
              partAExcerpt: alert.partAExcerpt,
              partBChapterOrder: alert.partBChapterOrder,
              partBChapterTitle: alert.partBChapterTitle,
              partBExcerpt: alert.partBExcerpt,
              diagnosisArabic: alert.diagnosisArabic,
            },
          }),
        }
      );

      setReconcileOptionsById((prev) => ({
        ...prev,
        [alert.id]: res.options || [],
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر توليد اقتراحات التوفيق المنطقي في الوقت الحالي.'
      );
    } finally {
      setReconcilingId(null);
    }
  };

  const handleApplyReconcileOption = async (
    alert: LogicalConsistencyAlert,
    opt: ConsistencyReconcileOption,
    optIdx: number
  ) => {
    const targetPageId = opt.targetPart === 'part_a' ? alert.partAPageId : alert.partBPageId;
    const targetExcerpt = opt.targetPart === 'part_a' ? alert.partAExcerpt : alert.partBExcerpt;
    const targetPageNum =
      opt.targetPart === 'part_a' ? alert.partAPageNumber : alert.partBPageNumber;

    if (!targetPageId) {
      setError('تعذر تحديد الصفحة المستهدفة للتعديل التلقائي؛ انتقل إلى الفصل وعدّل النص يدوياً.');
      return;
    }

    const key = `${alert.id}-${optIdx}`;
    setApplyingKey(key);
    setError(null);
    setNotice(null);
    try {
      await onApplyRewrite(targetPageId, targetExcerpt, opt.rewrittenText);
      setNotice(
        `تم تطبيق الصياغة الموحّدة «${opt.strategyLabel}» وحفظها في ص ${toArabicIndic(targetPageNum)}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التعديل في المخطوط.');
    } finally {
      setApplyingKey(null);
    }
  };

  if (report.analyzedChaptersCount < 2) {
    return (
      <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-4">
        <Scale className="w-10 h-10 text-stone-300 mx-auto" />
        <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
          مراقب الاتساق المنطقي عبر فصول البحث
        </h2>
        <p className="text-sm text-stone-600 max-w-xl mx-auto leading-relaxed">
          يحلّل هذا المرصد المفاهيم الرئيسية والأطروحات عبر فصول البحث للكشف الفوري عن أي تضارب فكري أو تكرار غير مبرر بين الأجزاء. يتطلّب التفعيل تأليف محتوى في فصلين على الأقل.
        </p>
        <button
          type="button"
          onClick={() => onJumpToPage(chapters[0]?.id || '', pages[0]?.id)}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer"
        >
          <Layers className="w-4 h-4" />
          <span>العودة إلى محرر المخطوط لتأليف الفصول</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Action Header Bar */}
      <div className="bg-white border border-stone-200 rounded-md px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-[#78350F]">
            <Scale className="w-4 h-4" />
            <span>الرصد المنطقي والبنيوي الشامل للمخطوط</span>
          </div>
          <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
            مراقب الاتساق المنطقي عبر فصول البحث
          </h2>
          <p className="text-xs text-stone-600 tabular-nums">
            فحص فوري لـ {toArabicIndic(report.analyzedChaptersCount)} فصول ·{' '}
            {toArabicIndic(report.analyzedConcepts.length)} مفهوماً رئيسياً متقاطعاً بحثاً عن تضارب الأطروحات أو التكرار غير المبرر.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRunDeepConsistencyAudit()}
          disabled={deepAuditLoading}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {deepAuditLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          <span>
            {deepAuditLoading
              ? 'جارٍ التدقيق الدلالي بين الفصول...'
              : 'تشغيل التدقيق الدلالي الشامل (AI)'}
          </span>
        </button>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-md divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200">
        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>مؤشر الاتساق المنطقي</span>
            <ShieldCheck className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(displayScore)}{' '}
            <span className="text-base font-normal text-stone-400">/ ١٠٠</span>
          </div>
          <p className="text-xs text-stone-500">
            {displayScore >= 85
              ? 'بناء حججي متماسك'
              : displayScore >= 65
                ? 'يتطلب مراجعة انتقائية'
                : 'ملاحظات حرجة في الترابط'}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>تضارب الأطروحات</span>
            <ShieldAlert className="w-4 h-4 text-red-700" />
          </div>
          <div
            className={`text-3xl font-bold tabular-nums ${
              totalConflicts > 0 ? 'text-red-700' : 'text-emerald-800'
            }`}
          >
            {toArabicIndic(totalConflicts)}
          </div>
          <p className="text-xs text-stone-500">
            {totalConflicts > 0 ? 'تعارض مواقف أو نتائج عبر الفصول' : 'لا يوجد تضارب أطروحات'}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>التكرار غير المبرر</span>
            <GitCompare className="w-4 h-4 text-[#78350F]" />
          </div>
          <div
            className={`text-3xl font-bold tabular-nums ${
              totalRepetitions > 0 ? 'text-[#78350F]' : 'text-emerald-800'
            }`}
          >
            {toArabicIndic(totalRepetitions)}
          </div>
          <p className="text-xs text-stone-500">
            {totalRepetitions > 0 ? 'إعادة أفكار دون إحالة تطورية' : 'تسلسل تراكمي منضبط'}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>المفاهيم المتتبعة</span>
            <Layers className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(report.analyzedConcepts.length)}
          </div>
          <p className="text-xs text-stone-500 tabular-nums">
            عبر {toArabicIndic(report.analyzedChaptersCount)} فصول مؤلفة
          </p>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2 text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-xs text-red-900">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {/* Executive Semantic Summary when Deep Audit completes */}
      {deepAuditData && (
        <section className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <h3 className="text-sm font-bold text-[#1E3A8A]">
              خلاصة الفحص الدلالي لترابط الأطروحات
            </h3>
            <span className="text-xs text-stone-500 tabular-nums">
              {toArabicIndic(deepAuditData.keyThesesEvaluated.length)} أطروحات محورية محلّلة
            </span>
          </div>
          <p className="text-sm font-academic text-[#1C1917] leading-relaxed">
            {deepAuditData.executiveSummary}
          </p>
          {deepAuditData.keyThesesEvaluated.length > 0 && (
            <div className="pt-2 border-t border-stone-100 space-y-1.5">
              <div className="text-xs font-bold text-[#78350F]">الأطروحات والمحاور التي شملها الفحص:</div>
              <ul className="space-y-1 text-xs text-stone-700 list-disc pr-5">
                {deepAuditData.keyThesesEvaluated.map((thesis, idx) => (
                  <li key={idx}>{thesis}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Alerts Section */}
      <section className="bg-white border border-stone-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EBE6DF]/70 rounded-md w-fit">
            {(
              [
                { id: 'all', label: `كل التنبيهات (${toArabicIndic(combinedAlerts.length)})` },
                { id: 'thesis_conflict', label: `تضارب الأطروحات (${toArabicIndic(totalConflicts)})` },
                { id: 'unjustified_repetition', label: `تكرار غير مبرر (${toArabicIndic(totalRepetitions)})` },
                { id: 'conceptual_drift', label: 'تباين المفاهيم' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`px-3 py-1.5 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterType === tab.id
                    ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في المفاهيم أو التشخيص..."
              className="pr-8 pl-3 py-1.5 text-xs bg-white border border-stone-300 rounded w-64 focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="p-10 text-center space-y-2 text-xs text-stone-600">
            <CheckCircle2 className="w-8 h-8 text-emerald-700 mx-auto" />
            <div className="font-bold text-[#1C1917] text-sm">
              لا توجد تنبيهات ضمن هذا التصنيف
            </div>
            <p className="max-w-md mx-auto leading-relaxed">
              تبدو الأطروحات والمفاهيم متسقة عبر الأجزاء المفحوصة. يمكنك تشغيل «التدقيق الدلالي الشامل» لاكتشاف أي تناقض ضمني دقيق في المعاني.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-stone-200">
            {filteredAlerts.map((alert) => {
              const isReconciling = reconcilingId === alert.id;
              const options = reconcileOptionsById[alert.id];

              return (
                <div key={alert.id} className="p-5 space-y-3.5 hover:bg-[#FBF9F5]/40 transition-colors">
                  {/* Alert Meta Header (Zero-pill unboxed typography) */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          alert.alertType === 'thesis_conflict'
                            ? 'text-red-700'
                            : 'text-[#78350F]'
                        }`}
                      >
                        {ALERT_TYPE_LABELS[alert.alertType]}
                      </span>
                      <span aria-hidden="true" className="text-stone-300">
                        ·
                      </span>
                      <span className="font-semibold text-[#1E3A8A]">
                        المفهوم: {alert.conceptLabel}
                      </span>
                      <span aria-hidden="true" className="text-stone-300">
                        ·
                      </span>
                      <span className="text-stone-500 tabular-nums">
                        الفصل {toArabicIndic(alert.partAChapterOrder)} ↔ الفصل{' '}
                        {toArabicIndic(alert.partBChapterOrder)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleRequestReconciliation(alert)}
                      disabled={isReconciling}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isReconciling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isReconciling
                          ? 'جارٍ صياغة التوفيق المنطقي...'
                          : 'توليد صياغة موحّدة وإزالة التضارب'}
                      </span>
                    </button>
                  </div>

                  {/* Excerpts Side-by-Side */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-[#1E3A8A] tabular-nums">
                          الفصل {toArabicIndic(alert.partAChapterOrder)}: {alert.partAChapterTitle} · ص{' '}
                          {toArabicIndic(alert.partAPageNumber)}
                        </span>
                        {alert.partAChapterId && (
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToPage(alert.partAChapterId, alert.partAPageId || undefined)
                            }
                            className="inline-flex items-center gap-1 text-[#1E3A8A] font-semibold hover:underline cursor-pointer shrink-0"
                          >
                            <span>فتح</span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      {alert.partAStanceLabel && (
                        <div className="text-[11px] font-semibold text-stone-600">
                          {alert.partAStanceLabel}
                        </div>
                      )}
                      <p className="font-academic text-sm text-[#1C1917] leading-relaxed">
                        «{alert.partAExcerpt}»
                      </p>
                    </div>

                    <div className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-[#78350F] tabular-nums">
                          الفصل {toArabicIndic(alert.partBChapterOrder)}: {alert.partBChapterTitle} · ص{' '}
                          {toArabicIndic(alert.partBPageNumber)}
                        </span>
                        {alert.partBChapterId && (
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToPage(alert.partBChapterId, alert.partBPageId || undefined)
                            }
                            className="inline-flex items-center gap-1 text-[#78350F] font-semibold hover:underline cursor-pointer shrink-0"
                          >
                            <span>فتح</span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      {alert.partBStanceLabel && (
                        <div className="text-[11px] font-semibold text-stone-600">
                          {alert.partBStanceLabel}
                        </div>
                      )}
                      <p className="font-academic text-sm text-[#1C1917] leading-relaxed">
                        «{alert.partBExcerpt}»
                      </p>
                    </div>
                  </div>

                  {/* Diagnosis & Guidance */}
                  <div className="space-y-1 text-xs leading-relaxed">
                    <p className="text-[#1C1917]">
                      <strong>التشخيص المنطقي: </strong>
                      {alert.diagnosisArabic}
                    </p>
                    <p className="text-stone-600">
                      <strong className="text-[#1E3A8A]">التوجيه المنهجي: </strong>
                      {alert.resolutionGuidanceArabic}
                    </p>
                  </div>

                  {/* Reconciliation Suggestions */}
                  {options && options.length > 0 && (
                    <div className="pt-3 border-t border-stone-200 grid grid-cols-1 md:grid-cols-2 gap-3">
                      {options.map((opt, optIdx) => {
                        const isApplying = applyingKey === `${alert.id}-${optIdx}`;
                        const targetChapterLabel =
                          opt.targetPart === 'part_a'
                            ? `الفصل ${toArabicIndic(alert.partAChapterOrder)} (ص ${toArabicIndic(alert.partAPageNumber)})`
                            : `الفصل ${toArabicIndic(alert.partBChapterOrder)} (ص ${toArabicIndic(alert.partBPageNumber)})`;

                        return (
                          <div
                            key={optIdx}
                            className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded flex flex-col justify-between space-y-2.5"
                          >
                            <div className="space-y-1">
                              <div className="text-xs font-bold text-[#1E3A8A]">
                                {opt.strategyLabel} · مستهدف: {targetChapterLabel}
                              </div>
                              <p className="text-[11px] text-stone-500">{opt.rationale}</p>
                              <p className="text-xs font-academic text-[#1C1917] leading-relaxed pt-1">
                                {opt.rewrittenText}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isApplying}
                              onClick={() => void handleApplyReconcileOption(alert, opt, optIdx)}
                              className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isApplying
                                ? 'جارٍ تطبيق الصياغة...'
                                : `اعتماد وتطبيق في ${targetChapterLabel}`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* High-Density Key Concepts Across Chapters Matrix */}
      <section className="bg-white border border-stone-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#1C1917]">
            خريطة المفاهيم الرئيسية عبر فصول البحث
          </h3>
          <span className="text-xs text-stone-500 tabular-nums">
            {toArabicIndic(report.analyzedConcepts.length)} مفاهيم رئيسية
          </span>
        </div>

        {report.analyzedConcepts.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            ستظهر المفاهيم الرئيسية المتكررة تلقائياً بمجرد امتداد نفس المصطلحات والمحاور عبر أكثر من فصل.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-[#FBF9F5] border-b border-stone-200 font-semibold text-stone-600">
                  <th className="py-3 px-4">المفهوم الرئيسي</th>
                  <th className="py-3 px-4">الانتشار (فصول · مواضع)</th>
                  <th className="py-3 px-4">حالة الاتساق</th>
                  <th className="py-3 px-4">مواقف الفصول وتوزيعها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {report.analyzedConcepts.map((row) => {
                  const statusMeta = CONCEPT_STATUS_META[row.consistencyStatus];
                  return (
                    <tr key={row.conceptKey} className="hover:bg-[#FBF9F5]/60 transition-colors">
                      <td className="py-3 px-4 font-bold text-[#1C1917] whitespace-nowrap">
                        {row.conceptLabel}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-stone-700 whitespace-nowrap">
                        {toArabicIndic(row.chaptersCount)} فصول ·{' '}
                        {toArabicIndic(row.totalOccurrences)} ورود
                      </td>
                      <td className={`py-3 px-4 font-semibold whitespace-nowrap ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {row.appearances.map((app, idx) => (
                            <button
                              key={app.chapterId}
                              type="button"
                              onClick={() =>
                                onJumpToPage(app.chapterId, app.pageId || undefined)
                              }
                              className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline cursor-pointer tabular-nums"
                            >
                              <span>
                                ف{toArabicIndic(app.chapterOrder)} ({STANCE_LABELS[app.dominantStance]})
                              </span>
                              {idx < row.appearances.length - 1 && (
                                <span aria-hidden="true" className="text-stone-300 mr-1">
                                  ·
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
