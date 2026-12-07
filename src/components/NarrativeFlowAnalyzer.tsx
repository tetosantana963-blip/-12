import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  GitBranch,
  Loader2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  Chapter,
  ManuscriptPage,
  NarrativeFlowAiReport,
  NarrativeFlowScope,
  NarrativeTransitionStatus,
  NarrativeTransitionStep,
} from '../types/academic';
import {
  ABRUPT_JUMP_DISTANCE_THRESHOLD,
  analyzeNarrativeFlow,
  MODERATE_SHIFT_DISTANCE_THRESHOLD,
} from '../lib/narrativeFlow';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface NarrativeFlowAnalyzerProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  displayPageNumById?: Map<string, number>;
  aiReport?: NarrativeFlowAiReport | null;
  onSaveAiReport?: (report: NarrativeFlowAiReport) => void;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onInsertTransitionBridge?: (
    chapterId: string,
    pageId: string,
    bridgeParagraph: string
  ) => Promise<boolean>;
}

function getStatusMeta(status: NarrativeTransitionStatus): {
  labelAr: string;
  stroke: string;
  textClass: string;
  bgClass: string;
} {
  switch (status) {
    case 'abrupt_jump':
      return {
        labelAr: 'انتقال مفاجئ / غير منطقي',
        stroke: '#9A3412',
        textClass: 'text-[#9A3412]',
        bgClass: 'bg-red-50/70 border-red-200',
      };
    case 'moderate_shift':
      return {
        labelAr: 'تحول موضوعي متوسط',
        stroke: '#78350F',
        textClass: 'text-[#78350F]',
        bgClass: 'bg-amber-50/60 border-amber-200',
      };
    default:
      return {
        labelAr: 'انتقال سردي سلس ومترابط',
        stroke: '#1E3A8A',
        textClass: 'text-[#1E3A8A]',
        bgClass: 'bg-[#FBF9F5] border-stone-200',
      };
  }
}

export const NarrativeFlowAnalyzer: React.FC<NarrativeFlowAnalyzerProps> = ({
  project,
  chapters,
  pages,
  displayPageNumById,
  aiReport = null,
  onSaveAiReport,
  onJumpToPage,
  onInsertTransitionBridge,
}) => {
  const [scope, setScope] = useState<NarrativeFlowScope>('chapters');
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [hoveredTransitionId, setHoveredTransitionId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [insertingBridgeId, setInsertingBridgeId] = useState<string | null>(null);

  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(820);

  const flowAnalysis = useMemo(
    () =>
      analyzeNarrativeFlow({
        project,
        chapters,
        pages,
        scope,
        displayPageNumById,
        aiReport,
      }),
    [project, chapters, pages, scope, displayPageNumById, aiReport]
  );

  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const updateWidth = () => {
      setContainerWidth(Math.max(380, Math.round(el.clientWidth)));
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateWidth());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Auto-select the weakest or first abrupt transition whenever data updates
  useEffect(() => {
    if (flowAnalysis.transitions.length === 0) {
      setSelectedTransitionId(null);
      return;
    }
    const stillValid = flowAnalysis.transitions.some((t) => t.id === selectedTransitionId);
    if (!stillValid) {
      const firstAbrupt = flowAnalysis.transitions.find((t) => t.status === 'abrupt_jump');
      setSelectedTransitionId(
        firstAbrupt?.id || flowAnalysis.weakestTransitionId || flowAnalysis.transitions[0].id
      );
    }
  }, [flowAnalysis.transitions, flowAnalysis.weakestTransitionId, selectedTransitionId]);

  const activeTransition: NarrativeTransitionStep | null = useMemo(() => {
    if (flowAnalysis.transitions.length === 0) return null;
    const targetId = hoveredTransitionId || selectedTransitionId;
    return (
      flowAnalysis.transitions.find((t) => t.id === targetId) ||
      flowAnalysis.transitions[0]
    );
  }, [flowAnalysis.transitions, hoveredTransitionId, selectedTransitionId]);

  // Draw D3 Semantic Distance & Narrative Flow Trajectory
  useEffect(() => {
    const svgNode = svgRef.current;
    if (!svgNode || flowAnalysis.transitions.length === 0) return;

    const width = Math.max(500, containerWidth);
    const height = 250;
    const margin = { top: 24, right: 32, bottom: 44, left: 56 };
    const innerWidth = Math.max(220, width - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgNode);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const transitions = flowAnalysis.transitions;
    const xScale = d3
      .scalePoint<string>()
      .domain(transitions.map((t) => t.id))
      .range([24, Math.max(40, innerWidth - 24)])
      .padding(0.2);

    const yScale = d3.scaleLinear().domain([0, 100]).range([innerHeight, 0]);

    // Alert Band above Abrupt Jump Threshold (74%..100%)
    const thresholdPct = Math.round(ABRUPT_JUMP_DISTANCE_THRESHOLD * 100);
    const moderatePct = Math.round(MODERATE_SHIFT_DISTANCE_THRESHOLD * 100);

    g.append('rect')
      .attr('x', 0)
      .attr('y', yScale(100))
      .attr('width', innerWidth)
      .attr('height', Math.max(0, yScale(thresholdPct) - yScale(100)))
      .attr('fill', '#9A3412')
      .attr('opacity', 0.06);

    // Subtle Gridlines
    [0, 25, 50, 74, 100].forEach((tick) => {
      const y = yScale(tick);
      const isThreshold = tick === 74;
      g.append('line')
        .attr('x1', 0)
        .attr('x2', innerWidth)
        .attr('y1', y)
        .attr('y2', y)
        .attr('stroke', isThreshold ? '#9A3412' : '#E7E5E4')
        .attr('stroke-width', isThreshold ? 1.25 : 1)
        .attr('stroke-dasharray', tick === 0 ? 'none' : isThreshold ? '5 3' : '3 3')
        .attr('opacity', isThreshold ? 0.75 : 1);

      g.append('text')
        .attr('x', -10)
        .attr('y', y + 4)
        .attr('text-anchor', 'end')
        .attr('fill', isThreshold ? '#9A3412' : '#78716C')
        .attr('font-size', '10px')
        .attr('font-weight', isThreshold ? '700' : '500')
        .style('font-variant-numeric', 'tabular-nums')
        .text(`${toArabicIndic(tick)}٪`);
    });

    // Threshold caption
    g.append('text')
      .attr('x', innerWidth - 4)
      .attr('y', yScale(thresholdPct) - 6)
      .attr('text-anchor', 'end')
      .attr('fill', '#9A3412')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .text('عتبة الانتقال المفاجئ');

    // Moderate threshold line
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', yScale(moderatePct))
      .attr('y2', yScale(moderatePct))
      .attr('stroke', '#78350F')
      .attr('stroke-dasharray', '2 4')
      .attr('opacity', 0.4);

    // Trajectory Area under curve
    const areaGen = d3
      .area<NarrativeTransitionStep>()
      .x((d) => xScale(d.id) ?? 0)
      .y0(innerHeight)
      .y1((d) => yScale(Math.round(d.semanticDistance * 100)))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(transitions)
      .attr('fill', '#1E3A8A')
      .attr('opacity', 0.08)
      .attr('d', areaGen);

    // Trajectory Curve
    const lineGen = d3
      .line<NarrativeTransitionStep>()
      .x((d) => xScale(d.id) ?? 0)
      .y((d) => yScale(Math.round(d.semanticDistance * 100)))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(transitions)
      .attr('fill', 'none')
      .attr('stroke', '#1E3A8A')
      .attr('stroke-width', 2.2)
      .attr('stroke-linecap', 'round')
      .attr('d', lineGen);

    // Transition Points & Interactive Columns
    transitions.forEach((t) => {
      const cx = xScale(t.id) ?? 0;
      const distPct = Math.round(t.semanticDistance * 100);
      const cy = yScale(distPct);
      const meta = getStatusMeta(t.status);
      const isSelected = selectedTransitionId === t.id;
      const isHovered = hoveredTransitionId === t.id;

      const nodeGroup = g
        .append('g')
        .style('cursor', 'pointer')
        .on('mouseenter', () => setHoveredTransitionId(t.id))
        .on('mouseleave', () => setHoveredTransitionId(null))
        .on('click', () => setSelectedTransitionId(t.id));

      // Vertical stem to baseline
      nodeGroup
        .append('line')
        .attr('x1', cx)
        .attr('x2', cx)
        .attr('y1', cy)
        .attr('y2', innerHeight)
        .attr('stroke', meta.stroke)
        .attr('stroke-width', isSelected || isHovered ? 1.8 : 1)
        .attr('stroke-dasharray', '2 2')
        .attr('opacity', isSelected || isHovered ? 0.85 : 0.35);

      // Node shape (Diamond for abrupt_jump, Circle otherwise)
      if (t.status === 'abrupt_jump') {
        nodeGroup
          .append('path')
          .attr(
            'd',
            d3
              .symbol()
              .type(d3.symbolDiamond)
              .size(isSelected || isHovered ? 180 : 120)
          )
          .attr('transform', `translate(${cx},${cy})`)
          .attr('fill', '#9A3412')
          .attr('stroke', '#FFFFFF')
          .attr('stroke-width', 2);
      } else {
        nodeGroup
          .append('circle')
          .attr('cx', cx)
          .attr('cy', cy)
          .attr('r', isSelected || isHovered ? 7.5 : 5.5)
          .attr('fill', meta.stroke)
          .attr('stroke', '#FFFFFF')
          .attr('stroke-width', 2);
      }

      // Distance value label above point
      nodeGroup
        .append('text')
        .attr('x', cx)
        .attr('y', cy - 11)
        .attr('text-anchor', 'middle')
        .attr('fill', meta.stroke)
        .attr('font-size', '10px')
        .attr('font-weight', '700')
        .style('font-variant-numeric', 'tabular-nums')
        .text(`${toArabicIndic(distPct)}٪`);

      // X-axis step label
      const stepLabel =
        scope === 'chapters'
          ? `ف${toArabicIndic(t.fromChapterOrder)} → ف${toArabicIndic(t.toChapterOrder)}`
          : `${toArabicIndic(t.fromPageNumber || t.index)} → ${toArabicIndic(
              t.toPageNumber || t.index + 1
            )}`;

      nodeGroup
        .append('text')
        .attr('x', cx)
        .attr('y', innerHeight + 20)
        .attr('text-anchor', 'middle')
        .attr('fill', isSelected ? '#1E3A8A' : '#57534E')
        .attr('font-size', '10.5px')
        .attr('font-weight', isSelected ? '700' : '500')
        .style('font-variant-numeric', 'tabular-nums')
        .text(stepLabel);

      // Wide transparent click hit target
      nodeGroup
        .append('rect')
        .attr('x', cx - 22)
        .attr('y', 0)
        .attr('width', 44)
        .attr('height', innerHeight + 26)
        .attr('fill', 'transparent');
    });

    // Left Axis Header
    g.append('text')
      .attr('x', -6)
      .attr('y', -10)
      .attr('text-anchor', 'end')
      .attr('fill', '#1C1917')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .text('التباعد الدلالي');
  }, [
    flowAnalysis.transitions,
    containerWidth,
    selectedTransitionId,
    hoveredTransitionId,
    scope,
  ]);

  const handleRunAiNarrativeAudit = async () => {
    if (flowAnalysis.transitions.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    setAiNotice(null);

    try {
      const sortedCh = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
      const chapterPageExcerpts = new Map<string, { opening: string; closing: string }>();
      for (const ch of sortedCh) {
        const chPages = pages
          .filter((p) => p.chapterId === ch.id)
          .sort((a, b) => a.pageNumber - b.pageNumber);
        const opening = chPages
          .slice(0, 2)
          .map((p) => `${p.sectionTitle ? `${p.sectionTitle}: ` : ''}${p.content || ''}`)
          .join('\n')
          .slice(0, 420);
        const closing = chPages
          .slice(-2)
          .map((p) => `${p.sectionTitle ? `${p.sectionTitle}: ` : ''}${p.content || ''}`)
          .join('\n')
          .slice(-420);
        chapterPageExcerpts.set(ch.id, { opening, closing });
      }

      const payload = {
        projectTitle: project.title,
        field: project.field,
        scope,
        units: flowAnalysis.nodes.slice(0, 20).map((n) => ({
          id: n.id,
          chapterOrder: n.chapterOrder,
          title: n.title,
          keyConcepts: n.keyConcepts,
        })),
        transitions: flowAnalysis.transitions.slice(0, 14).map((t) => {
          const fromEx = chapterPageExcerpts.get(t.fromChapterId);
          const toEx = chapterPageExcerpts.get(t.toChapterId);
          return {
            transitionId: t.id,
            fromChapterOrder: t.fromChapterOrder,
            toChapterOrder: t.toChapterOrder,
            fromTitle: t.fromTitle,
            toTitle: t.toTitle,
            semanticDistance: t.semanticDistance,
            boundarySimilarity: t.boundarySimilarity,
            hasTransitionMarker: t.hasTransitionMarker,
            status: t.status,
            sharedConcepts: t.sharedConcepts,
            droppedConcepts: t.droppedConcepts,
            introducedConcepts: t.introducedConcepts,
            fromClosingExcerpt: fromEx?.closing || '',
            toOpeningExcerpt: toEx?.opening || '',
          };
        }),
      };

      const data = await fetchApiJson<NarrativeFlowAiReport>(
        '/api/manuscript/narrative-flow-analyze',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      onSaveAiReport?.(data);
      setAiNotice(
        `اكتمل تدقيق تدفق السرد بالذكاء الاصطناعي وتوليد ${toArabicIndic(
          data.suggestions?.length || 0
        )} توصيات وفقرات ربط تمهيدية.`
      );
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'تعذر إجراء تحليل تدفق السرد بالذكاء الاصطناعي.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleInsertBridge = async (t: NarrativeTransitionStep) => {
    if (!onInsertTransitionBridge || !t.bridgeParagraphDraft || !t.toPageId) return;
    setInsertingBridgeId(t.id);
    setAiError(null);
    setAiNotice(null);
    try {
      const ok = await onInsertTransitionBridge(t.toChapterId, t.toPageId, t.bridgeParagraphDraft);
      if (ok) {
        setAiNotice(
          `تم إدراج الفقرة التمهيدية الرابطة في مستهل «${t.toTitle}» وحفظ نسخة في سجل الفصل.`
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'تعذر إدراج فقرة الربط التمهيدية.');
    } finally {
      setInsertingBridgeId(null);
    }
  };

  return (
    <section
      aria-label="محلل تدفق السرد عبر الفصول"
      className="bg-white border border-stone-200 rounded-md overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-6 py-4 bg-[#FBF9F5] border-b border-stone-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#1E3A8A] shrink-0" />
            <h2 className="text-base font-bold text-[#1C1917]">
              تحليل تدفق السرد عبر الفصول — التباعد الدلالي والانتقال المنطقي
            </h2>
          </div>
          <p className="text-xs text-stone-500">
            يقيس التباعد الدلالي وترابط المفاهيم عند نقاط الانتقال بين الفصول، وينبّه تلقائياً لأي قفزة مفاجئة أو غير منطقية بين الأفكار البحثية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-[#EBE6DF]/70 p-0.5 rounded text-[11px]">
            <button
              type="button"
              onClick={() => setScope('chapters')}
              className={`px-3 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                scope === 'chapters'
                  ? 'bg-white text-[#1E3A8A] font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              بين الفصول
            </button>
            <button
              type="button"
              onClick={() => setScope('sections')}
              className={`px-3 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                scope === 'sections'
                  ? 'bg-white text-[#1E3A8A] font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              بين الصفحات والمباحث
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleRunAiNarrativeAudit()}
            disabled={aiLoading || flowAnalysis.transitions.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {aiLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {aiLoading
                ? 'جارٍ تحليل تدفق الأفكار...'
                : 'تدقيق السرد واقتراح فقرات الربط'}
            </span>
          </button>
        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-stone-200 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200">
        <div className="px-5 py-3.5 space-y-1">
          <div className="text-xs text-stone-500">مؤشر انسيابية السرد المنطقي</div>
          <div
            className={`text-2xl font-bold tabular-nums ${
              flowAnalysis.abruptJumpsCount > 0
                ? 'text-[#9A3412]'
                : flowAnalysis.coherenceScore >= 80
                  ? 'text-[#14532D]'
                  : 'text-[#78350F]'
            }`}
          >
            {toArabicIndic(flowAnalysis.coherenceScore)}٪
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {toArabicIndic(flowAnalysis.nodes.length)} وحدات ·{' '}
            {toArabicIndic(flowAnalysis.transitions.length)} نقاط انتقال
          </p>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <div className="text-xs text-stone-500">تنبيهات الانتقال المفاجئ</div>
          <div
            className={`text-2xl font-bold tabular-nums ${
              flowAnalysis.abruptJumpsCount > 0 ? 'text-[#9A3412]' : 'text-[#14532D]'
            }`}
          >
            {toArabicIndic(flowAnalysis.abruptJumpsCount)}
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {flowAnalysis.abruptJumpsCount > 0
              ? `${toArabicIndic(flowAnalysis.moderateShiftsCount)} تحولات متوسطة إضافية`
              : 'لا توجد قفزات فكرية مفاجئة'}
          </p>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <div className="text-xs text-stone-500">متوسط التباعد الدلالي</div>
          <div className="text-2xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(Math.round(flowAnalysis.averageSemanticDistance * 100))}٪
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            عتبة التنبيه الفوري ≥ {toArabicIndic(Math.round(ABRUPT_JUMP_DISTANCE_THRESHOLD * 100))}٪
          </p>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <div className="text-xs text-stone-500">أكبر تباعد مرصود</div>
          {flowAnalysis.weakestTransitionId ? (
            (() => {
              const weakest = flowAnalysis.transitions.find(
                (t) => t.id === flowAnalysis.weakestTransitionId
              );
              return weakest ? (
                <>
                  <div className="text-sm font-bold text-[#1C1917] truncate">
                    ف{toArabicIndic(weakest.fromChapterOrder)} ← ف
                    {toArabicIndic(weakest.toChapterOrder)} (
                    {toArabicIndic(Math.round(weakest.semanticDistance * 100))}٪)
                  </div>
                  <p className="text-[11px] text-stone-500 truncate">{weakest.toTitle}</p>
                </>
              ) : null;
            })()
          ) : (
            <div className="text-sm font-semibold text-stone-400">غير متاح</div>
          )}
        </div>
      </div>

      {/* Diagnostic Banner */}
      <div
        className={`px-6 py-3 border-b text-xs leading-relaxed flex flex-wrap items-center justify-between gap-3 ${
          flowAnalysis.abruptJumpsCount > 0
            ? 'bg-red-50/50 border-red-200 text-stone-800'
            : 'bg-[#FBF9F5] border-stone-200 text-stone-700'
        }`}
      >
        <div className="flex items-start gap-2 min-w-0">
          {flowAnalysis.abruptJumpsCount > 0 ? (
            <AlertTriangle className="w-4 h-4 text-[#9A3412] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" />
          )}
          <span>{flowAnalysis.summaryDiagnosisAr}</span>
        </div>
      </div>

      {aiError && (
        <div className="px-6 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-800">
          {aiError}
        </div>
      )}
      {aiNotice && (
        <div className="px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-900">
          {aiNotice}
        </div>
      )}

      {/* Main Content */}
      {flowAnalysis.transitions.length === 0 ? (
        <div className="p-10 text-center text-xs text-stone-500 space-y-2">
          <p className="font-semibold text-stone-700">
            يلزم تأليف فصلين أو صفحتين على الأقل لحساب التباعد الدلالي وتدفق السرد عبر الفصول.
          </p>
          <p>
            بمجرد كتابة محتوى فصلين، سيعرض المخطط منحنى الانتقالات الفكرية وينبّهك فوراً عند أي انقطاع منطقي.
          </p>
        </div>
      ) : (
        <div className="p-6 space-y-6">
          {/* D3 Trajectory Canvas */}
          <div ref={chartWrapRef} className="w-full space-y-3">
            <div className="w-full overflow-x-auto">
              <div dir="ltr" className="min-w-[500px]">
                <svg
                  ref={svgRef}
                  className="w-full select-none block"
                  role="img"
                  aria-label="مخطط D3 للتباعد الدلالي وتدفق السرد عبر فصول البحث"
                />
              </div>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-100 text-[11px] text-stone-600">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1E3A8A] inline-block" />
                  <span>انتقال سلس ومترابط (&lt; ٥٦٪ تباعد)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#78350F] inline-block" />
                  <span>تحول موضوعي متوسط (٥٦٪–٧٣٪)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rotate-45 bg-[#9A3412] inline-block" />
                  <span>تنبيه: انتقال مفاجئ / غير منطقي (≥ ٧٤٪)</span>
                </span>
              </div>
              <span className="text-stone-400">انقر على أي نقطة انتقال لعرض تفاصيل التباعد الدلالي</span>
            </div>
          </div>

          {/* 2-Column Sequence List + Active Transition Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Transitions Sequence Rail */}
            <div className="lg:col-span-5 border border-stone-200 rounded-md divide-y divide-stone-200 max-h-[380px] overflow-y-auto">
              {flowAnalysis.transitions.map((t) => {
                const meta = getStatusMeta(t.status);
                const isSelected = activeTransition?.id === t.id;
                const distPct = Math.round(t.semanticDistance * 100);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTransitionId(t.id)}
                    className={`w-full text-right p-3.5 transition-colors cursor-pointer space-y-1.5 ${
                      isSelected ? 'bg-[#FBF9F5]' : 'bg-white hover:bg-stone-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-bold ${meta.textClass}`}>{meta.labelAr}</span>
                      <span className="font-bold tabular-nums text-stone-700">
                        تباعد {toArabicIndic(distPct)}٪
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#1C1917] leading-snug">
                      {t.fromTitle} <span className="text-stone-400">←</span> {t.toTitle}
                    </div>
                    <div className="text-[11px] text-stone-500 tabular-nums flex flex-wrap items-center gap-2">
                      <span>تشابه العتبة: {toArabicIndic(Math.round(t.boundarySimilarity * 100))}٪</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t.hasTransitionMarker ? 'يوجد رابط تمهيدي لفظي' : 'يفتقر لعبارة ربط تمهيدية'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Transition Diagnostic Inspector */}
            {activeTransition && (
              <div
                className={`lg:col-span-7 border rounded-md p-5 space-y-4 ${
                  getStatusMeta(activeTransition.status).bgClass
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200/80 pb-3">
                  <div className="space-y-1">
                    <div
                      className={`text-xs font-bold ${
                        getStatusMeta(activeTransition.status).textClass
                      }`}
                    >
                      {getStatusMeta(activeTransition.status).labelAr}
                    </div>
                    <h3 className="text-sm font-bold text-[#1C1917]">
                      {activeTransition.alertTitleAr}
                    </h3>
                  </div>
                  <div className="text-left shrink-0 tabular-nums">
                    <div className="text-lg font-bold text-[#1C1917]">
                      {toArabicIndic(Math.round(activeTransition.semanticDistance * 100))}٪
                    </div>
                    <div className="text-[10.5px] text-stone-500">التباعد الدلالي</div>
                  </div>
                </div>

                <p className="text-xs text-stone-700 leading-relaxed">
                  {activeTransition.diagnosisAr}
                </p>

                {/* Concepts Shift Breakdown */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white border border-stone-200 rounded p-3 text-xs">
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#1E3A8A]">مفاهيم ممتدة مشتركة</div>
                    <div className="text-stone-700 leading-relaxed">
                      {activeTransition.sharedConcepts.length > 0
                        ? activeTransition.sharedConcepts.join(' · ')
                        : 'لا توجد مفاهيم مشتركة'}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#78350F]">محاور متروكة دون ربط</div>
                    <div className="text-stone-700 leading-relaxed">
                      {activeTransition.droppedConcepts.length > 0
                        ? activeTransition.droppedConcepts.join(' · ')
                        : '—'}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#9A3412]">أفكار مستجدة فجأة</div>
                    <div className="text-stone-700 leading-relaxed">
                      {activeTransition.introducedConcepts.length > 0
                        ? activeTransition.introducedConcepts.join(' · ')
                        : '—'}
                    </div>
                  </div>
                </div>

                {activeTransition.suggestedBridgeAr && (
                  <div className="bg-white border border-stone-200 rounded p-3 space-y-1.5">
                    <div className="text-[11px] font-bold text-[#1C1917]">التوصية المنهجية للربط</div>
                    <p className="text-xs text-stone-700 leading-relaxed">
                      {activeTransition.suggestedBridgeAr}
                    </p>
                  </div>
                )}

                {activeTransition.bridgeParagraphDraft && (
                  <div className="bg-white border border-[#1E3A8A]/30 rounded p-3.5 space-y-2.5">
                    <div className="text-[11px] font-bold text-[#1E3A8A]">
                      فقرة تمهيدية مقترحة لتعزيز تسلسل السرد
                    </div>
                    <p className="text-xs text-stone-800 leading-relaxed font-academic">
                      {activeTransition.bridgeParagraphDraft}
                    </p>
                    {onInsertTransitionBridge && activeTransition.toPageId && (
                      <button
                        type="button"
                        onClick={() => void handleInsertBridge(activeTransition)}
                        disabled={insertingBridgeId === activeTransition.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {insertingBridgeId === activeTransition.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        <span>إدراج الفقرة التمهيدية في مستهل القسم التالي</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToPage(activeTransition.fromChapterId, activeTransition.fromPageId)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>معاينة نهاية {activeTransition.fromTitle}</span>
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToPage(activeTransition.toChapterId, activeTransition.toPageId)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>تحرير استهلال {activeTransition.toTitle}</span>
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
