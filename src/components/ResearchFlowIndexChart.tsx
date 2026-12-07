import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  BookMarked,
  FileText,
  History,
  RotateCcw,
  ArrowUpLeft,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  ChapterVersion,
  ManuscriptPage,
} from '../types/academic';
import { toArabicIndic } from '../lib/citations';
import {
  computeResearchFlowTimeline,
  type FlowGranularity,
  type FlowTimeRange,
  type ResearchFlowBucket,
} from '../lib/researchFlow';

interface ResearchFlowIndexChartProps {
  project: AcademicProject;
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  chapterVersions?: ChapterVersion[];
  onStartWriting?: () => void;
}

type FlowChartMode = 'cumulative' | 'delta';
type ContentUnit = 'words' | 'pages';

export const ResearchFlowIndexChart: React.FC<ResearchFlowIndexChartProps> = ({
  project,
  pages,
  sources,
  chapterVersions = [],
  onStartWriting,
}) => {
  const [granularity, setGranularity] = useState<FlowGranularity>('weekly');
  const [timeRange, setTimeRange] = useState<FlowTimeRange>('all');
  const [chartMode, setChartMode] = useState<FlowChartMode>('cumulative');
  const [contentUnit, setContentUnit] = useState<ContentUnit>('words');
  const [zoomDomain, setZoomDomain] = useState<[Date, Date] | null>(null);
  const [hoveredBucket, setHoveredBucket] = useState<ResearchFlowBucket | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mainSvgRef = useRef<SVGSVGElement | null>(null);
  const brushSvgRef = useRef<SVGSVGElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(820);

  // Compute historical dataset from live Firestore records
  const flow = useMemo(
    () =>
      computeResearchFlowTimeline({
        project,
        pages,
        sources,
        chapterVersions,
        granularity,
        timeRange,
      }),
    [project, pages, sources, chapterVersions, granularity, timeRange]
  );

  // Reset brush zoom when switching granularity or range
  useEffect(() => {
    setZoomDomain(null);
    setHoveredBucket(null);
  }, [granularity, timeRange]);

  // Responsive width observer for crisp D3 layout scaling
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const nextW = Math.max(360, Math.round(el.clientWidth));
      setContainerWidth(nextW);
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

  // Filtered buckets when D3 Brush is active
  const visibleBuckets = useMemo(() => {
    if (!zoomDomain || flow.buckets.length === 0) return flow.buckets;
    const [d0, d1] = zoomDomain;
    const filtered = flow.buckets.filter(
      (b) => b.date.getTime() >= d0.getTime() - 86400000 && b.date.getTime() <= d1.getTime() + 86400000
    );
    return filtered.length >= 2 ? filtered : flow.buckets;
  }, [flow.buckets, zoomDomain]);

  // Primary D3 Dual-Axis Visualization
  useEffect(() => {
    const svgNode = mainSvgRef.current;
    if (!svgNode || visibleBuckets.length === 0) return;

    const width = Math.max(480, containerWidth);
    const height = 296;
    const margin = { top: 20, right: 62, bottom: 34, left: 66 };
    const innerWidth = Math.max(200, width - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgNode);
    svg.selectAll('*').remove();
    svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', height);

    const defs = svg.append('defs');

    // Sapphire gradient for Content Volume area
    const contentGrad = defs
      .append('linearGradient')
      .attr('id', 'research-flow-content-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    contentGrad.append('stop').attr('offset', '0%').attr('stop-color', '#1E3A8A').attr('stop-opacity', 0.24);
    contentGrad.append('stop').attr('offset', '100%').attr('stop-color', '#1E3A8A').attr('stop-opacity', 0.02);

    // Amber gradient for References line area
    const refGrad = defs
      .append('linearGradient')
      .attr('id', 'research-flow-ref-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    refGrad.append('stop').attr('offset', '0%').attr('stop-color', '#78350F').attr('stop-opacity', 0.14);
    refGrad.append('stop').attr('offset', '100%').attr('stop-color', '#78350F').attr('stop-opacity', 0.01);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const getContentVal = (b: ResearchFlowBucket): number => {
      if (chartMode === 'cumulative') {
        return contentUnit === 'words' ? b.cumulativeWords : b.cumulativePages;
      }
      return contentUnit === 'words' ? b.wordsAdded : b.pagesAdded;
    };

    const getRefVal = (b: ResearchFlowBucket): number =>
      chartMode === 'cumulative' ? b.cumulativeSources : b.sourcesAdded;

    const xExtent = d3.extent(visibleBuckets, (d) => d.date) as [Date, Date];
    const padMs =
      visibleBuckets.length === 1
        ? 86400000 * 3
        : Math.max(43200000, (xExtent[1].getTime() - xExtent[0].getTime()) * 0.04);

    const xScale = d3
      .scaleTime()
      .domain([
        new Date(xExtent[0].getTime() - padMs),
        new Date(xExtent[1].getTime() + padMs),
      ])
      .range([0, innerWidth]);

    const maxContent = d3.max(visibleBuckets, getContentVal) || 0;
    const contentCeiling =
      contentUnit === 'words'
        ? Math.max(250, Math.ceil((maxContent * 1.15) / 100) * 100)
        : Math.max(5, Math.ceil((maxContent * 1.15) / 5) * 5);

    const maxRefs = d3.max(visibleBuckets, getRefVal) || 0;
    const refsCeiling = Math.max(4, Math.ceil((maxRefs * 1.2) / 2) * 2);

    const yLeft = d3.scaleLinear().domain([0, contentCeiling]).nice().range([innerHeight, 0]);
    const yRight = d3.scaleLinear().domain([0, refsCeiling]).nice().range([innerHeight, 0]);

    // Horizontal gridlines
    const yTicks = yLeft.ticks(5);
    g.append('g')
      .attr('class', 'flow-grid')
      .selectAll('line')
      .data(yTicks)
      .join('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', (d) => yLeft(d))
      .attr('y2', (d) => yLeft(d))
      .attr('stroke', '#E7E5E4')
      .attr('stroke-dasharray', (d) => (d === 0 ? 'none' : '3 3'));

    // X-Axis with Arabic short labels
    const tickCount = Math.min(visibleBuckets.length, Math.max(4, Math.floor(innerWidth / 95)));
    const xAxis = d3
      .axisBottom<Date>(xScale)
      .ticks(tickCount)
      .tickSizeOuter(0)
      .tickFormat((dt) => {
        const d = dt instanceof Date ? dt : new Date(Number(dt));
        try {
          if (granularity === 'monthly') {
            return new Intl.DateTimeFormat('ar-EG', { month: 'short', year: '2-digit' }).format(d);
          }
          return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' }).format(d);
        } catch {
          return `${d.getDate()}/${d.getMonth() + 1}`;
        }
      });

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis)
      .call((axisG) => axisG.select('.domain').attr('stroke', '#D6D3D1'))
      .call((axisG) => axisG.selectAll('.tick line').attr('stroke', '#D6D3D1'))
      .call((axisG) =>
        axisG
          .selectAll('.tick text')
          .attr('fill', '#57534E')
          .attr('font-size', '10.5px')
          .style('font-variant-numeric', 'tabular-nums')
      );

    // Left Y-Axis (Content Volume - Sapphire)
    const yLeftAxis = d3
      .axisLeft<number>(yLeft)
      .ticks(5)
      .tickSizeOuter(0)
      .tickFormat((n) => toArabicIndic(Math.round(Number(n))));

    g.append('g')
      .call(yLeftAxis)
      .call((axisG) => axisG.select('.domain').attr('stroke', '#CBD5E1'))
      .call((axisG) => axisG.selectAll('.tick line').attr('stroke', '#CBD5E1'))
      .call((axisG) =>
        axisG
          .selectAll('.tick text')
          .attr('fill', '#1E3A8A')
          .attr('font-size', '10.5px')
          .attr('font-weight', '600')
          .style('font-variant-numeric', 'tabular-nums')
      );

    // Right Y-Axis (Added References - Amber Gold)
    const yRightAxis = d3
      .axisRight<number>(yRight)
      .ticks(4)
      .tickSizeOuter(0)
      .tickFormat((n) => toArabicIndic(Math.round(Number(n))));

    g.append('g')
      .attr('transform', `translate(${innerWidth},0)`)
      .call(yRightAxis)
      .call((axisG) => axisG.select('.domain').attr('stroke', '#D6D3D1'))
      .call((axisG) => axisG.selectAll('.tick line').attr('stroke', '#D6D3D1'))
      .call((axisG) =>
        axisG
          .selectAll('.tick text')
          .attr('fill', '#78350F')
          .attr('font-size', '10.5px')
          .attr('font-weight', '600')
          .style('font-variant-numeric', 'tabular-nums')
      );

    // Axis titles
    g.append('text')
      .attr('x', -8)
      .attr('y', -8)
      .attr('text-anchor', 'end')
      .attr('fill', '#1E3A8A')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .text(contentUnit === 'words' ? 'الكلمات' : 'الصفحات');

    g.append('text')
      .attr('x', innerWidth + 8)
      .attr('y', -8)
      .attr('text-anchor', 'start')
      .attr('fill', '#78350F')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .text('المراجع');

    if (chartMode === 'cumulative') {
      // Cumulative Content Volume Area + Curve
      const contentArea = d3
        .area<ResearchFlowBucket>()
        .x((d) => xScale(d.date))
        .y0(innerHeight)
        .y1((d) => yLeft(getContentVal(d)))
        .curve(d3.curveMonotoneX);

      const contentLine = d3
        .line<ResearchFlowBucket>()
        .x((d) => xScale(d.date))
        .y((d) => yLeft(getContentVal(d)))
        .curve(d3.curveMonotoneX);

      // Cumulative References Area + Curve
      const refArea = d3
        .area<ResearchFlowBucket>()
        .x((d) => xScale(d.date))
        .y0(innerHeight)
        .y1((d) => yRight(getRefVal(d)))
        .curve(d3.curveMonotoneX);

      const refLine = d3
        .line<ResearchFlowBucket>()
        .x((d) => xScale(d.date))
        .y((d) => yRight(getRefVal(d)))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(visibleBuckets)
        .attr('fill', 'url(#research-flow-content-grad)')
        .attr('d', contentArea);

      g.append('path')
        .datum(visibleBuckets)
        .attr('fill', 'url(#research-flow-ref-grad)')
        .attr('d', refArea);

      g.append('path')
        .datum(visibleBuckets)
        .attr('fill', 'none')
        .attr('stroke', '#1E3A8A')
        .attr('stroke-width', 2.5)
        .attr('stroke-linecap', 'round')
        .attr('d', contentLine);

      g.append('path')
        .datum(visibleBuckets)
        .attr('fill', 'none')
        .attr('stroke', '#78350F')
        .attr('stroke-width', 2.2)
        .attr('stroke-dasharray', '5 3')
        .attr('stroke-linecap', 'round')
        .attr('d', refLine);

      // Subtle milestone nodes where ChapterVersion snapshots exist
      const revisionBuckets = visibleBuckets.filter((b) => b.revisionsCount > 0);
      g.selectAll('path.revision-diamond')
        .data(revisionBuckets)
        .join('path')
        .attr('class', 'revision-diamond')
        .attr('d', d3.symbol().type(d3.symbolDiamond).size(42))
        .attr('transform', (d) => `translate(${xScale(d.date)},${innerHeight - 6})`)
        .attr('fill', '#14532D')
        .attr('stroke', '#FFFFFF')
        .attr('stroke-width', 1.2);
    } else {
      // Delta Mode: Grouped Period Bars for Content Added + References Added
      const barSlot = Math.max(10, Math.min(34, (innerWidth / Math.max(1, visibleBuckets.length)) * 0.72));
      const subBarW = Math.max(4, Math.floor((barSlot - 3) / 2));

      const barGroup = g.append('g');
      visibleBuckets.forEach((b) => {
        const cx = xScale(b.date);
        const cVal = getContentVal(b);
        const rVal = getRefVal(b);

        const cY = yLeft(cVal);
        const cH = Math.max(cVal > 0 ? 4 : 0, innerHeight - cY);
        if (cH > 0) {
          barGroup
            .append('rect')
            .attr('x', cx - subBarW - 1.5)
            .attr('y', cY)
            .attr('width', subBarW)
            .attr('height', cH)
            .attr('rx', 2)
            .attr('fill', '#1E3A8A')
            .attr('opacity', 0.88);
        }

        const rY = yRight(rVal);
        const rH = Math.max(rVal > 0 ? 4 : 0, innerHeight - rY);
        if (rH > 0) {
          barGroup
            .append('rect')
            .attr('x', cx + 1.5)
            .attr('y', rY)
            .attr('width', subBarW)
            .attr('height', rH)
            .attr('rx', 2)
            .attr('fill', '#78350F')
            .attr('opacity', 0.88);
        }
      });
    }

    // Interactive Crosshair & Hover Focal Points
    const focusGroup = g.append('g').style('display', 'none').style('pointer-events', 'none');

    const crosshairLine = focusGroup
      .append('line')
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', '#1C1917')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3 3')
      .attr('opacity', 0.45);

    const contentDot = focusGroup
      .append('circle')
      .attr('r', 5)
      .attr('fill', '#1E3A8A')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 2);

    const refDot = focusGroup
      .append('circle')
      .attr('r', 5)
      .attr('fill', '#78350F')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 2);

    const bisectDate = d3.bisector<ResearchFlowBucket, Date>((d) => d.date).left;

    g.append('rect')
      .attr('width', innerWidth)
      .attr('height', innerHeight)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('pointerenter', () => {
        focusGroup.style('display', null);
      })
      .on('pointerleave', () => {
        focusGroup.style('display', 'none');
        setHoveredBucket(null);
      })
      .on('pointermove', (event) => {
        const [mx] = d3.pointer(event);
        const x0 = xScale.invert(mx);
        const idx = bisectDate(visibleBuckets, x0, 1);
        const b0 = visibleBuckets[idx - 1];
        const b1 = visibleBuckets[idx];
        let nearest = b0;
        if (b0 && b1) {
          nearest =
            x0.getTime() - b0.date.getTime() > b1.date.getTime() - x0.getTime() ? b1 : b0;
        } else {
          nearest = b0 || b1;
        }
        if (!nearest) return;

        const fx = xScale(nearest.date);
        crosshairLine.attr('x1', fx).attr('x2', fx);
        contentDot.attr('cx', fx).attr('cy', yLeft(getContentVal(nearest)));
        refDot.attr('cx', fx).attr('cy', yRight(getRefVal(nearest)));
        setHoveredBucket(nearest);
      });
  }, [visibleBuckets, containerWidth, chartMode, contentUnit, granularity]);

  // Context D3 Brush Timeline Strip (Drag-to-zoom historical periods)
  useEffect(() => {
    const brushNode = brushSvgRef.current;
    if (!brushNode || flow.buckets.length < 3) return;

    const width = Math.max(480, containerWidth);
    const height = 56;
    const margin = { top: 6, right: 62, bottom: 18, left: 66 };
    const innerWidth = Math.max(200, width - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(brushNode);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const xExtent = d3.extent(flow.buckets, (d) => d.date) as [Date, Date];
    const xScale = d3.scaleTime().domain(xExtent).range([0, innerWidth]);

    const maxC = Math.max(1, d3.max(flow.buckets, (d) => d.cumulativeWords) || 1);
    const yScale = d3.scaleLinear().domain([0, maxC]).range([innerHeight, 0]);

    const miniArea = d3
      .area<ResearchFlowBucket>()
      .x((d) => xScale(d.date))
      .y0(innerHeight)
      .y1((d) => yScale(d.cumulativeWords))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(flow.buckets)
      .attr('fill', '#E2E8F0')
      .attr('stroke', '#1E3A8A')
      .attr('stroke-width', 1)
      .attr('d', miniArea);

    const xAxis = d3
      .axisBottom<Date>(xScale)
      .ticks(4)
      .tickSizeOuter(0)
      .tickFormat((dt) => {
        const d = dt instanceof Date ? dt : new Date(Number(dt));
        try {
          return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' }).format(d);
        } catch {
          return `${d.getDate()}/${d.getMonth() + 1}`;
        }
      });

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis)
      .call((ag) => ag.select('.domain').attr('stroke', '#D6D3D1'))
      .call((ag) => ag.selectAll('.tick line').remove())
      .call((ag) => ag.selectAll('.tick text').attr('fill', '#78716C').attr('font-size', '9.5px'));

    const brush = d3
      .brushX()
      .extent([
        [0, 0],
        [innerWidth, innerHeight],
      ])
      .on('end', (event) => {
        if (!event.sourceEvent) return;
        const selection = event.selection as [number, number] | null;
        if (!selection) {
          setZoomDomain(null);
          return;
        }
        const [x0, x1] = selection;
        if (Math.abs(x1 - x0) < 10) {
          setZoomDomain(null);
          return;
        }
        setZoomDomain([xScale.invert(x0), xScale.invert(x1)]);
      });

    const brushG = g.append('g').attr('class', 'flow-brush').call(brush);
    brushG.selectAll('.selection').attr('fill', '#1E3A8A').attr('fill-opacity', 0.14).attr('stroke', '#1E3A8A');
  }, [flow.buckets, containerWidth]);

  const activeInspection =
    hoveredBucket ||
    visibleBuckets[visibleBuckets.length - 1] ||
    flow.buckets[flow.buckets.length - 1] ||
    null;

  return (
    <section
      aria-label="مؤشر تدفق البحث التاريخي باستخدام D3"
      className="bg-white border border-stone-200 rounded-md overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-6 py-4 bg-[#FBF9F5] border-b border-stone-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#1E3A8A] shrink-0" />
            <h2 className="text-base font-bold text-[#1C1917] truncate">
              مؤشر تدفق البحث — التطور التاريخي للمسودة والمراجع
            </h2>
          </div>
          <p className="text-xs text-stone-500 tabular-nums">
            رصد زمني تفاعلي لحجم المحتوى العلمي ({toArabicIndic(flow.totalWords)} كلمة ·{' '}
            {toArabicIndic(flow.totalPages)} صفحة) وتراكم المراجع ({toArabicIndic(flow.totalSources)}{' '}
            مرجعاً) عبر السجل التاريخي للمشروع.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Chart Perspective Toggle */}
          <div className="flex items-center gap-1 bg-[#EBE6DF]/70 p-0.5 rounded text-[11px]">
            <button
              type="button"
              onClick={() => setChartMode('cumulative')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartMode === 'cumulative'
                  ? 'bg-white text-[#1C1917] font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              التدفق التراكمي
            </button>
            <button
              type="button"
              onClick={() => setChartMode('delta')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartMode === 'delta'
                  ? 'bg-white text-[#1C1917] font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              الإضافات الدورية
            </button>
          </div>

          {/* Content Unit Toggle */}
          <div className="flex items-center gap-1 bg-[#EBE6DF]/70 p-0.5 rounded text-[11px]">
            <button
              type="button"
              onClick={() => setContentUnit('words')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                contentUnit === 'words'
                  ? 'bg-white text-[#1E3A8A] font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              الكلمات
            </button>
            <button
              type="button"
              onClick={() => setContentUnit('pages')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                contentUnit === 'pages'
                  ? 'bg-white text-[#1E3A8A] font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              الصفحات
            </button>
          </div>

          {/* Granularity Toggle */}
          <div className="flex items-center gap-1 bg-[#EBE6DF]/70 p-0.5 rounded text-[11px]">
            {(
              [
                { id: 'daily', label: 'يومي' },
                { id: 'weekly', label: 'أسبوعي' },
                { id: 'monthly', label: 'شهري' },
              ] as Array<{ id: FlowGranularity; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGranularity(opt.id)}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  granularity === opt.id
                    ? 'bg-white text-[#1C1917] font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Time Window Toggle */}
          <div className="flex items-center gap-1 bg-[#EBE6DF]/70 p-0.5 rounded text-[11px]">
            {(
              [
                { id: '30d', label: '٣٠ يوماً' },
                { id: '90d', label: '٩٠ يوماً' },
                { id: 'all', label: 'كامل السجل' },
              ] as Array<{ id: FlowTimeRange; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimeRange(opt.id)}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  timeRange === opt.id
                    ? 'bg-white text-[#1E3A8A] font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {zoomDomain && (
            <button
              type="button"
              onClick={() => setZoomDomain(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#78350F] bg-white border border-[#78350F]/30 rounded hover:bg-[#FBF9F5] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>إعادة ضبط النطاق</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Metric Flow Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-stone-200 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200">
        <div className="px-5 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>حجم المحتوى المتراكم</span>
            <FileText className="w-3.5 h-3.5 text-[#1E3A8A]" />
          </div>
          <div className="text-xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(flow.totalWords)}{' '}
            <span className="text-xs font-normal text-stone-500">كلمة</span>
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {toArabicIndic(flow.totalPages)} صفحة · ذروة الإضافة: {toArabicIndic(flow.peakContentWords)} كلمة
          </p>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>المراجع والحواشي المضافة</span>
            <BookMarked className="w-3.5 h-3.5 text-[#78350F]" />
          </div>
          <div className="text-xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(flow.totalSources)}{' '}
            <span className="text-xs font-normal text-stone-500">مرجعاً</span>
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {toArabicIndic(flow.totalFootnotes)} حاشية نصية · ذروة الإضافة: {toArabicIndic(flow.peakSourcesCount)}
          </p>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>معدل الكلمات لكل مرجع</span>
            <Activity className="w-3.5 h-3.5 text-[#14532D]" />
          </div>
          <div className="text-xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(flow.wordsPerSource)}{' '}
            <span className="text-xs font-normal text-stone-500">كلمة / مرجع</span>
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            توازن التوسع النصي مقابل التوسع الببليوجرافي
          </p>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>نقاط السجل التاريخي</span>
            <History className="w-3.5 h-3.5 text-[#1E3A8A]" />
          </div>
          <div className="text-xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(flow.activePeriodsCount)}{' '}
            <span className="text-xs font-normal text-stone-500">فترة نشطة</span>
          </div>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {flow.totalRevisions > 0
              ? `${toArabicIndic(flow.totalRevisions)} نسخة مراجعة مسجلة`
              : `من ${flow.firstRecordDateLabel} إلى ${flow.lastRecordDateLabel}`}
          </p>
        </div>
      </div>

      {/* Main D3 Visualization Canvas */}
      <div className="p-6 space-y-4">
        {flow.buckets.length === 0 ? (
          <div className="py-12 px-4 text-center bg-[#FBF9F5] border border-stone-200/80 rounded space-y-3">
            <p className="text-sm font-semibold text-stone-800">
              لا توجد بيانات تاريخية كافية لرسم تدفق البحث بعد
            </p>
            <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
              عند كتابة أولى صفحات المخطوط أو إضافة مصادر إلى مكتبة المراجع، سيرسم مؤشر D3 منحنى نمو المحتوى وتراكم المراجع عبر الزمن تلقائياً.
            </p>
            {onStartWriting && (
              <button
                type="button"
                onClick={onStartWriting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>ابدأ بتأليف الصفحة الأولى</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div ref={containerRef} className="w-full space-y-2">
            {/* Primary D3 SVG Canvas */}
            <div className="w-full overflow-x-auto">
              <div dir="ltr" className="min-w-[480px]">
                <svg
                  ref={mainSvgRef}
                  className="w-full select-none block"
                  role="img"
                  aria-label="مخطط D3 التاريخي لتطور حجم المحتوى وعدد المراجع المضافة بمرور الوقت"
                />
              </div>
            </div>

            {/* Interactive D3 Brush Context Strip (when >= 3 buckets) */}
            {flow.buckets.length >= 3 && (
              <div className="pt-1 border-t border-stone-100">
                <div className="flex items-center justify-between text-[11px] text-stone-500 mb-1">
                  <span>شريط تحديد النطاق التاريخي (اسحب المؤشر لتكبير فترة زمنية محددة)</span>
                  <span className="tabular-nums">
                    {flow.firstRecordDateLabel} — {flow.lastRecordDateLabel}
                  </span>
                </div>
                <div className="w-full overflow-x-auto">
                  <div dir="ltr" className="min-w-[480px]">
                    <svg
                      ref={brushSvgRef}
                      className="w-full select-none block"
                      aria-label="شريط تحديد الفترة الزمنية في مؤشر تدفق البحث"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Legend & Live Crosshair Inspection Readout */}
        {flow.buckets.length > 0 && (
          <div className="pt-3 border-t border-stone-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#1E3A8A] inline-block" />
                <span>
                  {chartMode === 'cumulative'
                    ? contentUnit === 'words'
                      ? 'إجمالي حجم المحتوى (كلمة)'
                      : 'إجمالي الصفحات المؤلفة'
                    : contentUnit === 'words'
                      ? 'الكلمات المضافة في الفترة'
                      : 'الصفحات المضافة في الفترة'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#78350F] inline-block border-b border-dashed border-[#78350F]" />
                <span>
                  {chartMode === 'cumulative'
                    ? 'إجمالي المراجع المضافة'
                    : 'المراجع المضافة في الفترة'}
                </span>
              </span>
              {flow.totalRevisions > 0 && chartMode === 'cumulative' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rotate-45 bg-[#14532D] inline-block" />
                  <span>نقاط حفظ نسخ التعديل</span>
                </span>
              )}
            </div>

            {activeInspection && (
              <div className="text-xs text-stone-800 bg-[#FBF9F5] border border-stone-200 rounded px-3 py-1.5 flex flex-wrap items-center gap-2 tabular-nums">
                <span className="font-bold text-[#1C1917]">{activeInspection.fullRangeLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#1E3A8A] font-semibold">
                  المحتوى: {toArabicIndic(activeInspection.cumulativeWords)} كلمة (+
                  {toArabicIndic(activeInspection.wordsAdded)})
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#78350F] font-semibold">
                  المراجع: {toArabicIndic(activeInspection.cumulativeSources)} (+
                  {toArabicIndic(activeInspection.sourcesAdded)})
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#14532D]">
                  {toArabicIndic(activeInspection.cumulativeFootnotes)} حاشية
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
