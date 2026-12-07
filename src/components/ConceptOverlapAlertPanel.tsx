import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitCompare,
  Loader2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  Chapter,
  ConceptOverlapItem,
  ConceptOverlapMonitorResult,
  ConceptOverlapResolveResponse,
  ConceptOverlapRewriteOption,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface ConceptOverlapAlertPanelProps {
  projectTitle: string;
  field: string;
  activeChapter?: Chapter;
  allChapters: Chapter[];
  livePages: ManuscriptPage[];
  monitorResult: ConceptOverlapMonitorResult;
  externalTrigger?: { overlapId?: string; runDeepScan?: boolean; seq: number } | null;
  onJumpToPage: (pageId: string, chapterId: string) => void;
  onApplyNonRepetitiveRewrite: (
    targetPageId: string,
    originalExcerpt: string,
    rewrittenText: string
  ) => Promise<void>;
}

const OVERLAP_TYPE_LABELS: Record<ConceptOverlapItem['overlapType'], string> = {
  definitional_repeat: 'إعادة تعريف مفهوم سبق تأصيله',
  idea_overlap: 'تداخل وتكرار فكرة سابقة',
  thematic_redundancy: 'تقارب محوري دون إضافة تطورية',
};

export const ConceptOverlapAlertPanel: React.FC<ConceptOverlapAlertPanelProps> = ({
  projectTitle,
  field,
  activeChapter,
  allChapters,
  livePages,
  monitorResult,
  externalTrigger,
  onJumpToPage,
  onApplyNonRepetitiveRewrite,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const lastTriggerSeqRef = useRef(0);

  const [expanded, setExpanded] = useState(false);
  const [deepScanLoading, setDeepScanLoading] = useState(false);
  const [deepRoadmap, setDeepRoadmap] = useState<string | null>(null);
  const [deepOverlaps, setDeepOverlaps] = useState<ConceptOverlapItem[]>([]);
  const [rewritingId, setRewritingId] = useState<string | null>(null);
  const [rewriteOptionsById, setRewriteOptionsById] = useState<
    Record<string, ConceptOverlapRewriteOption[]>
  >({});
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  // Reset AI deep scan cache cleanly when chapter changes
  useEffect(() => {
    setDeepRoadmap(null);
    setDeepOverlaps([]);
    setRewriteOptionsById({});
    setLocalError(null);
    setLocalNotice(null);
  }, [activeChapter?.id]);

  const combinedOverlaps = useMemo(() => {
    const map = new Map<string, ConceptOverlapItem>();
    for (const item of monitorResult.overlaps) {
      map.set(item.currentExcerpt.slice(0, 70), item);
    }
    for (const item of deepOverlaps) {
      const k = item.currentExcerpt.slice(0, 70);
      if (!map.has(k)) {
        map.set(k, item);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.similarityScore - a.similarityScore);
  }, [monitorResult.overlaps, deepOverlaps]);

  const buildPrecedingChaptersPayload = () => {
    if (!activeChapter) return [];
    const preceding = allChapters
      .filter((c) => c.orderIndex < activeChapter.orderIndex)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    return preceding.map((ch) => {
      const chPages = livePages.filter((p) => p.chapterId === ch.id);
      const excerpt = chPages
        .slice(0, 5)
        .map((p) => `${p.sectionTitle ? `${p.sectionTitle}: ` : ''}${p.content || ''}`)
        .join('\n')
        .slice(0, 1400);
      return {
        orderIndex: ch.orderIndex,
        title: ch.title,
        objective: ch.objective || '',
        excerpt: excerpt || ch.objective || ch.title,
      };
    });
  };

  const handleRunDeepSemanticScan = async () => {
    if (!activeChapter) return;
    const precedingPayload = buildPrecedingChaptersPayload();
    if (precedingPayload.length === 0) return;

    const currentChapterPages = livePages.filter((p) => p.chapterId === activeChapter.id);
    const currentText = currentChapterPages
      .map((p) => `${p.sectionTitle ? `${p.sectionTitle}\n` : ''}${p.content || ''}`)
      .join('\n\n')
      .trim();

    setDeepScanLoading(true);
    setLocalError(null);
    setLocalNotice(null);
    setExpanded(true);

    try {
      const res = await fetchApiJson<ConceptOverlapResolveResponse>(
        '/api/manuscript/concept-overlap-resolve',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'deep_scan',
            projectTitle,
            field,
            activeChapterOrder: activeChapter.orderIndex,
            activeChapterTitle: activeChapter.title,
            activeChapterObjective: activeChapter.objective || '',
            currentChapterText: currentText,
            precedingChapters: precedingPayload,
          }),
        }
      );

      setDeepRoadmap(res.progressionRoadmap || null);
      const mappedDeep: ConceptOverlapItem[] = (res.deepOverlaps || []).map((d, idx) => {
        const matchedPrevCh = allChapters.find((c) => c.orderIndex === d.previousChapterOrder);
        const matchedCurPage =
          currentChapterPages.find((p) =>
            (p.content || '').includes((d.currentExcerpt || '').slice(0, 35))
          ) || currentChapterPages[0];
        const matchedPrevPages = matchedPrevCh
          ? livePages.filter((p) => p.chapterId === matchedPrevCh.id)
          : [];
        const matchedPrevPage =
          matchedPrevPages.find((p) =>
            (p.content || '').includes((d.previousExcerpt || '').slice(0, 35))
          ) || matchedPrevPages[0];

        return {
          id: `ai-deep-${activeChapter.id}-${idx}`,
          overlapType: d.overlapType,
          severity: d.severity,
          similarityScore: Math.round(d.similarityScore || 55),
          sharedConcepts: d.sharedConcepts || [],
          currentExcerpt: d.currentExcerpt,
          currentPageId: matchedCurPage?.id || '',
          currentPageNumber: matchedCurPage?.pageNumber || 1,
          previousChapterId: matchedPrevCh?.id || '',
          previousChapterOrder: d.previousChapterOrder,
          previousChapterTitle: d.previousChapterTitle || matchedPrevCh?.title || '',
          previousPageId: matchedPrevPage?.id || '',
          previousPageNumber: matchedPrevPage?.pageNumber || 1,
          previousExcerpt: d.previousExcerpt,
          logicalFlowSuggestion: d.logicalFlowSuggestion,
          sourceEngine: 'semantic_ai',
        };
      });
      setDeepOverlaps(mappedDeep);
      if (mappedDeep.length === 0) {
        setLocalNotice('الفحص الدلالي العميق يؤكد سلامة التسلسل المنطقي وخلو الفصل من التكرار الضمني.');
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'تعذر إتمام الفحص الدلالي العميق للتداخل المفاهيمي.'
      );
    } finally {
      setDeepScanLoading(false);
    }
  };

  const handleRequestRewriteOptions = async (item: ConceptOverlapItem) => {
    if (!activeChapter) return;
    setRewritingId(item.id);
    setLocalError(null);
    setLocalNotice(null);

    try {
      const res = await fetchApiJson<ConceptOverlapResolveResponse>(
        '/api/manuscript/concept-overlap-resolve',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'rewrite_progression',
            projectTitle,
            field,
            activeChapterOrder: activeChapter.orderIndex,
            activeChapterTitle: activeChapter.title,
            activeChapterObjective: activeChapter.objective || '',
            precedingChapters: buildPrecedingChaptersPayload(),
            targetOverlap: {
              overlapType: item.overlapType,
              sharedConcepts: item.sharedConcepts,
              currentExcerpt: item.currentExcerpt,
              previousChapterOrder: item.previousChapterOrder,
              previousChapterTitle: item.previousChapterTitle,
              previousPageNumber: item.previousPageNumber,
              previousExcerpt: item.previousExcerpt,
            },
          }),
        }
      );

      setRewriteOptionsById((prev) => ({
        ...prev,
        [item.id]: res.rewriteOptions || [],
      }));
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'تعذر توليد صياغة انتقالية بديلة في الوقت الحالي.'
      );
    } finally {
      setRewritingId(null);
    }
  };

  const handleApplyOption = async (
    item: ConceptOverlapItem,
    opt: ConceptOverlapRewriteOption,
    optIdx: number
  ) => {
    if (!item.currentPageId) return;
    const key = `${item.id}-${optIdx}`;
    setApplyingKey(key);
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onApplyNonRepetitiveRewrite(item.currentPageId, item.currentExcerpt, opt.rewrittenText);
      setLocalNotice(
        `تم تطبيق صياغة «${opt.strategyLabel}» وحفظ التسلسل غير المكرر في ص ${toArabicIndic(item.currentPageNumber)}.`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر حفظ الصياغة المعدلة.');
    } finally {
      setApplyingKey(null);
    }
  };

  useEffect(() => {
    if (!externalTrigger || externalTrigger.seq <= lastTriggerSeqRef.current) return;
    lastTriggerSeqRef.current = externalTrigger.seq;
    setExpanded(true);
    window.setTimeout(() => {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    if (externalTrigger.runDeepScan) {
      void handleRunDeepSemanticScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalTrigger]);

  if (!activeChapter || monitorResult.precedingChaptersCount === 0) return null;
  if (combinedOverlaps.length === 0 && !deepRoadmap && !expanded) return null;

  const topOverlap = combinedOverlaps[0];

  return (
    <section
      ref={panelRef}
      id="concept-overlap-monitor-panel"
      aria-label="مراقب التداخل المفاهيمي وتسلسل الفصول"
      className="no-print bg-[#FBF9F5] border border-stone-300 rounded-md overflow-hidden"
    >
      {/* Compact Header Strip */}
      <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <GitCompare className="w-4 h-4 text-[#1E3A8A] shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-bold text-[#1C1917] tabular-nums">
              مراقب تسلسل المفاهيم والأفكار ({activeChapter.title}) · مؤشر عدم التكرار:{' '}
              <span className={monitorResult.logicalContinuityScore >= 85 ? 'text-emerald-800' : 'text-[#78350F]'}>
                {toArabicIndic(monitorResult.logicalContinuityScore)}٪
              </span>
            </div>
            {topOverlap ? (
              <p className="text-[11px] text-stone-700 truncate">
                رُصد {toArabicIndic(combinedOverlaps.length)} تداخل مع الفصول السابقة · أبرزها:{' '}
                <strong className="text-[#1E3A8A]">{topOverlap.sharedConcepts.join(' · ')}</strong>{' '}
                (سبق في الفصل {toArabicIndic(topOverlap.previousChapterOrder)} ص{' '}
                <span className="tabular-nums">{toArabicIndic(topOverlap.previousPageNumber)}</span>)
              </p>
            ) : (
              <p className="text-[11px] text-stone-600">
                التسلسل المنطقي متماسك مقارنة بـ {toArabicIndic(monitorResult.precedingChaptersCount)} فصول سابقة.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleRunDeepSemanticScan()}
            disabled={deepScanLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {deepScanLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{deepScanLoading ? 'جارٍ الفحص الدلالي...' : 'فحص دلالي عميق للتسلسل'}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-stone-700 bg-white border border-stone-200 rounded hover:bg-stone-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>
              {expanded
                ? 'طي التداخلات'
                : `معالجة التداخل (${toArabicIndic(combinedOverlaps.length)})`}
            </span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Workspace */}
      {expanded && (
        <div className="border-t border-stone-200 bg-white p-4 space-y-4">
          {localNotice && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{localNotice}</span>
            </div>
          )}

          {localError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-900">
              {localError}
            </div>
          )}

          {deepRoadmap && (
            <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-1 text-xs">
              <div className="font-bold text-[#1E3A8A]">تقييم التسلسل المنطقي للفصل (فحص دلالي عميق)</div>
              <p className="text-stone-700 leading-relaxed">{deepRoadmap}</p>
            </div>
          )}

          {monitorResult.recurringConcepts.length > 0 && (
            <div className="text-[11px] text-stone-600 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-stone-100 pb-2.5">
              <span className="font-bold text-[#78350F]">مفاهيم مشتركة عبر الفصول:</span>
              {monitorResult.recurringConcepts.map((rc, idx) => (
                <span key={idx} className="tabular-nums">
                  <strong className="text-[#1C1917]">{rc.conceptLabel}</strong> (الحالي:{' '}
                  {toArabicIndic(rc.currentOccurrences)} · السابق: {toArabicIndic(rc.previousOccurrences)})
                  {idx < monitorResult.recurringConcepts.length - 1 ? ' ·' : ''}
                </span>
              ))}
            </div>
          )}

          {combinedOverlaps.length === 0 ? (
            <p className="text-xs text-stone-600">
              لا توجد تداخلات أو أفكار مكررة بين هذا الفصل والفصول السابقة حالياً.
            </p>
          ) : (
            <div className="space-y-3.5">
              {combinedOverlaps.map((item) => {
                const isRewriting = rewritingId === item.id;
                const options = rewriteOptionsById[item.id];

                return (
                  <div
                    key={item.id}
                    className="border border-stone-200 rounded-md p-3.5 bg-[#FBF9F5]/50 space-y-3"
                  >
                    {/* Metadata Row (Zero-Pill Clean Typography) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-stone-200/80 pb-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-bold ${
                            item.severity === 'high' ? 'text-red-800' : 'text-[#78350F]'
                          }`}
                        >
                          {OVERLAP_TYPE_LABELS[item.overlapType]}
                        </span>
                        <span aria-hidden="true" className="text-stone-300">
                          ·
                        </span>
                        <span className="font-semibold text-[#1E3A8A] tabular-nums">
                          نسبة التقاطع {toArabicIndic(item.similarityScore)}٪
                        </span>
                        <span aria-hidden="true" className="text-stone-300">
                          ·
                        </span>
                        <span className="text-stone-600">
                          المفاهيم: {item.sharedConcepts.join('، ')}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleRequestRewriteOptions(item)}
                        disabled={isRewriting}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isRewriting ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Wand2 className="w-3 h-3" />
                        )}
                        <span>{isRewriting ? 'جارٍ الصياغة الانتقالية...' : 'اقتراح صياغة غير مكررة'}</span>
                      </button>
                    </div>

                    {/* Side-by-Side Excerpt Comparison */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="bg-white border border-stone-200 rounded p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-[#1E3A8A]">
                            الفصل الحالي · ص {toArabicIndic(item.currentPageNumber)}
                          </span>
                          {item.currentPageId && (
                            <button
                              type="button"
                              onClick={() => onJumpToPage(item.currentPageId, activeChapter.id)}
                              className="inline-flex items-center gap-0.5 text-[#1E3A8A] hover:underline cursor-pointer"
                            >
                              <span>عرض الصفحة</span>
                              <ArrowUpLeft className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <p className="text-stone-800 font-academic leading-relaxed">
                          «{item.currentExcerpt}»
                        </p>
                      </div>

                      <div className="bg-white border border-stone-200 rounded p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-[#78350F]">
                            سبق في الفصل {toArabicIndic(item.previousChapterOrder)} · ص{' '}
                            {toArabicIndic(item.previousPageNumber)}
                          </span>
                          {item.previousPageId && (
                            <button
                              type="button"
                              onClick={() => onJumpToPage(item.previousPageId, item.previousChapterId)}
                              className="inline-flex items-center gap-0.5 text-[#78350F] hover:underline cursor-pointer"
                            >
                              <span>مراجعة الأصل</span>
                              <ArrowUpLeft className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <p className="text-stone-700 font-academic leading-relaxed">
                          «{item.previousExcerpt}»
                        </p>
                      </div>
                    </div>

                    {/* Logical Flow Guidance */}
                    <p className="text-[11px] text-stone-700 leading-relaxed">
                      <strong className="text-[#1C1917]">توجيه التسلسل المنطقي: </strong>
                      {item.logicalFlowSuggestion}
                    </p>

                    {/* Rewrite Options when Generated */}
                    {options && options.length > 0 && (
                      <div className="pt-2 border-t border-stone-200 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {options.map((opt, optIdx) => {
                          const isApplying = applyingKey === `${item.id}-${optIdx}`;
                          return (
                            <div
                              key={optIdx}
                              className="bg-white border border-stone-200 rounded p-3 flex flex-col justify-between space-y-2"
                            >
                              <div className="space-y-1">
                                <div className="text-[11px] font-bold text-[#1E3A8A]">
                                  {opt.strategyLabel}
                                </div>
                                <div className="text-[10.5px] text-stone-500">{opt.rationale}</div>
                                <p className="text-xs font-academic text-[#1C1917] leading-relaxed pt-1">
                                  {opt.rewrittenText}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={isApplying || !item.currentPageId}
                                onClick={() => void handleApplyOption(item, opt, optIdx)}
                                className="w-full py-1.5 px-2.5 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isApplying
                                  ? 'جارٍ التطبيق والحفظ...'
                                  : `اعتماد هذه الصياغة في ص ${toArabicIndic(item.currentPageNumber)}`}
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
        </div>
      )}
    </section>
  );
};
