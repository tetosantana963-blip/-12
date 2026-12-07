import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpLeft,
  BookOpen,
  CheckCircle2,
  Compass,
  Grid,
  BarChart2,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
} from '../types/academic';
import {
  computeKnowledgeCoverageMap,
  KNOWLEDGE_COVERAGE_DIMENSIONS,
  type ChapterKnowledgeCoverageRow,
  type CoverageCellStatus,
  type KnowledgeDimensionCell,
} from '../lib/knowledgeCoverage';
import { toArabicIndic } from '../lib/citations';

interface KnowledgeCoverageMapViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById?: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onOpenRecommender?: (chapterId: string) => void;
}

type D3MapMode = 'heatmap' | 'benchmark';

function getStatusColors(status: CoverageCellStatus): {
  fill: string;
  stroke: string;
  text: string;
  labelAr: string;
} {
  switch (status) {
    case 'satisfied':
      return {
        fill: '#DCFCE7',
        stroke: '#86EFAC',
        text: '#14532D',
        labelAr: 'مستوفٍ للمعيار',
      };
    case 'partial':
      return {
        fill: '#FEF3C7',
        stroke: '#FCD34D',
        text: '#78350F',
        labelAr: 'فجوة جزئية',
      };
    case 'gap':
      return {
        fill: '#FEE2E2',
        stroke: '#FCA5A5',
        text: '#991B1B',
        labelAr: 'فجوة بحثية حرجة',
      };
    case 'empty':
    default:
      return {
        fill: '#F5F5F4',
        stroke: '#E7E5E4',
        text: '#78716C',
        labelAr: 'غير محرر بعد',
      };
  }
}

export const KnowledgeCoverageMapView: React.FC<KnowledgeCoverageMapViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  displayPageNumById,
  onJumpToPage,
  onOpenRecommender,
}) => {
  const [mapMode, setMapMode] = useState<D3MapMode>('heatmap');
  const [showGapsOnly, setShowGapsOnly] = useState(false);
  const [selectedChapterId, setSelectedChapterId] = useState<string>('');
  const [hoveredReadout, setHoveredReadout] = useState<{
    chapterTitle: string;
    cellLabel: string;
    scorePct: number;
    status: CoverageCellStatus;
    detailAr: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(840);

  const coverage = useMemo(
    () =>
      computeKnowledgeCoverageMap({
        project,
        chapters,
        pages,
        sources,
        displayPageNumById,
      }),
    [project, chapters, pages, sources, displayPageNumById]
  );

  const visibleRows = useMemo(() => {
    if (!showGapsOnly) return coverage.rows;
    return coverage.rows.filter(
      (r) => r.overallStatus === 'gap' || r.overallStatus === 'partial' || r.gaps.length > 0
    );
  }, [coverage.rows, showGapsOnly]);

  useEffect(() => {
    if (
      !selectedChapterId ||
      !coverage.rows.some((r) => r.chapter.id === selectedChapterId)
    ) {
      const firstGapRow =
        coverage.rows.find((r) => r.overallStatus === 'gap') ||
        coverage.rows.find((r) => r.draftedPagesCount > 0) ||
        coverage.rows[0];
      if (firstGapRow) setSelectedChapterId(firstGapRow.chapter.id);
    }
  }, [coverage.rows, selectedChapterId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      setContainerWidth(Math.max(520, Math.round(el.clientWidth)));
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // D3 Rendering Effect (Heatmap Matrix & Benchmark Bar Comparison)
  useEffect(() => {
    const svgNode = svgRef.current;
    if (!svgNode || visibleRows.length === 0) return;

    const svg = d3.select(svgNode);
    svg.selectAll('*').remove();

    const width = Math.max(620, containerWidth);

    if (mapMode === 'heatmap') {
      const colLabels = [
        ...KNOWLEDGE_COVERAGE_DIMENSIONS.map((d) => ({
          key: d.key as string,
          label: d.shortLabelAr,
        })),
        { key: 'overall', label: 'الشمولية الكلية' },
      ];

      const rowHeight = 46;
      const margin = { top: 54, right: 210, bottom: 20, left: 24 };
      const innerWidth = Math.max(360, width - margin.left - margin.right);
      const innerHeight = visibleRows.length * rowHeight;
      const totalHeight = margin.top + innerHeight + margin.bottom;

      svg
        .attr('viewBox', `0 0 ${width} ${totalHeight}`)
        .attr('width', '100%')
        .attr('height', totalHeight);

      const xScale = d3
        .scaleBand<string>()
        .domain(colLabels.map((c) => c.key))
        .range([0, innerWidth])
        .padding(0.1);

      const yScale = d3
        .scaleBand<string>()
        .domain(visibleRows.map((r) => r.chapter.id))
        .range([0, innerHeight])
        .padding(0.16);

      const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

      // Column headers
      g.append('g')
        .selectAll('text')
        .data(colLabels)
        .join('text')
        .attr('x', (d) => (xScale(d.key) ?? 0) + xScale.bandwidth() / 2)
        .attr('y', -16)
        .attr('text-anchor', 'middle')
        .attr('fill', (d) => (d.key === 'overall' ? '#1E3A8A' : '#44403C'))
        .attr('font-size', '11px')
        .attr('font-weight', (d) => (d.key === 'overall' ? '700' : '600'))
        .text((d) => d.label);

      // Right-hand chapter labels (RTL natural reading column)
      g.append('g')
        .selectAll('g.chapter-label')
        .data(visibleRows)
        .join('g')
        .attr('class', 'chapter-label')
        .attr('transform', (r) => `translate(${innerWidth + 14}, ${(yScale(r.chapter.id) ?? 0) + yScale.bandwidth() / 2})`)
        .style('cursor', 'pointer')
        .on('click', (_e, r) => setSelectedChapterId(r.chapter.id))
        .each(function (r) {
          const grp = d3.select(this);
          const isSelected = r.chapter.id === selectedChapterId;
          const labelStr = `ف${toArabicIndic(r.chapter.orderIndex)}: ${r.chapter.title}`;
          const truncated = labelStr.length > 26 ? `${labelStr.slice(0, 25)}…` : labelStr;

          grp
            .append('text')
            .attr('x', 0)
            .attr('y', -2)
            .attr('text-anchor', 'start')
            .attr('fill', isSelected ? '#1E3A8A' : '#1C1917')
            .attr('font-size', '11.5px')
            .attr('font-weight', isSelected ? '700' : '600')
            .text(truncated);

          grp
            .append('text')
            .attr('x', 0)
            .attr('y', 12)
            .attr('text-anchor', 'start')
            .attr('fill', r.gaps.some((gp) => gp.severity === 'critical') ? '#991B1B' : '#78716C')
            .attr('font-size', '10px')
            .style('font-variant-numeric', 'tabular-nums')
            .text(
              r.draftedPagesCount === 0
                ? 'غير مؤلف بعد'
                : `${toArabicIndic(r.draftedPagesCount)} ص · ${toArabicIndic(r.uniqueSourcesCount)} مراجع${
                    r.gaps.length > 0 ? ` · ${toArabicIndic(r.gaps.length)} تنبيه` : ''
                  }`
            );
        });

      // Row highlight backdrop
      g.append('g')
        .selectAll('rect.row-bg')
        .data(visibleRows)
        .join('rect')
        .attr('class', 'row-bg')
        .attr('x', -6)
        .attr('y', (r) => (yScale(r.chapter.id) ?? 0) - 3)
        .attr('width', innerWidth + margin.right - 8)
        .attr('height', yScale.bandwidth() + 6)
        .attr('rx', 4)
        .attr('fill', (r) => (r.chapter.id === selectedChapterId ? '#EFF6FF' : 'transparent'))
        .attr('stroke', (r) => (r.chapter.id === selectedChapterId ? '#BFDBFE' : 'transparent'));

      // Matrix Cells (6 dimensions + overall summary column)
      interface FlatCellDatum {
        row: ChapterKnowledgeCoverageRow;
        colKey: string;
        label: string;
        scorePct: number;
        status: CoverageCellStatus;
        detailAr: string;
      }

      const cellData: FlatCellDatum[] = visibleRows.flatMap((r) => [
        ...r.cells.map((c: KnowledgeDimensionCell) => ({
          row: r,
          colKey: c.dimension,
          label: c.labelAr,
          scorePct: c.scorePct,
          status: c.status,
          detailAr: c.detailAr,
        })),
        {
          row: r,
          colKey: 'overall',
          label: 'الشمولية الكلية للفصل مقابل المعيار (٧٥٪)',
          scorePct: r.overallCoveragePct,
          status: r.overallStatus,
          detailAr:
            r.draftedPagesCount === 0
              ? 'فصل مخطط لم يبدأ تحريره بعد.'
              : `متوسط تغطية المعايير الستة: ${toArabicIndic(r.overallCoveragePct)}٪ (${r.gaps.length} فجوات/ملاحظات مرصودة).`,
        },
      ]);

      const cellGroups = g
        .append('g')
        .selectAll('g.heat-cell')
        .data(cellData)
        .join('g')
        .attr('class', 'heat-cell')
        .attr(
          'transform',
          (d) => `translate(${xScale(d.colKey) ?? 0}, ${yScale(d.row.chapter.id) ?? 0})`
        )
        .style('cursor', 'pointer')
        .on('mouseenter', (_event, d) => {
          setHoveredReadout({
            chapterTitle: `الفصل ${toArabicIndic(d.row.chapter.orderIndex)}: ${d.row.chapter.title}`,
            cellLabel: d.label,
            scorePct: d.scorePct,
            status: d.status,
            detailAr: d.detailAr,
          });
        })
        .on('mouseleave', () => setHoveredReadout(null))
        .on('click', (_event, d) => {
          setSelectedChapterId(d.row.chapter.id);
        });

      cellGroups
        .append('rect')
        .attr('width', xScale.bandwidth())
        .attr('height', yScale.bandwidth())
        .attr('rx', 4)
        .attr('fill', (d) => getStatusColors(d.status).fill)
        .attr('stroke', (d) =>
          d.colKey === 'overall' ? '#1E3A8A' : getStatusColors(d.status).stroke
        )
        .attr('stroke-width', (d) => (d.colKey === 'overall' ? 1.5 : 1));

      cellGroups
        .append('text')
        .attr('x', xScale.bandwidth() / 2)
        .attr('y', yScale.bandwidth() / 2 + 4)
        .attr('text-anchor', 'middle')
        .attr('fill', (d) => getStatusColors(d.status).text)
        .attr('font-size', '11.5px')
        .attr('font-weight', '700')
        .style('font-variant-numeric', 'tabular-nums')
        .text((d) => (d.status === 'empty' ? '—' : `${toArabicIndic(d.scorePct)}٪`));
    } else {
      // Benchmark Bar Comparison Mode with 75% Academic Standard Threshold Line
      const rowHeight = 42;
      const margin = { top: 34, right: 210, bottom: 36, left: 32 };
      const innerWidth = Math.max(320, width - margin.left - margin.right);
      const innerHeight = visibleRows.length * rowHeight;
      const totalHeight = margin.top + innerHeight + margin.bottom;

      svg
        .attr('viewBox', `0 0 ${width} ${totalHeight}`)
        .attr('width', '100%')
        .attr('height', totalHeight);

      const xScale = d3.scaleLinear().domain([0, 100]).range([0, innerWidth]);
      const yScale = d3
        .scaleBand<string>()
        .domain(visibleRows.map((r) => r.chapter.id))
        .range([0, innerHeight])
        .padding(0.28);

      const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

      // Gridlines & X-Axis
      const xAxis = d3
        .axisBottom<number>(xScale)
        .tickValues([0, 25, 45, 75, 100])
        .tickFormat((n) => `${toArabicIndic(Number(n))}٪`);

      g.append('g')
        .attr('transform', `translate(0,${innerHeight})`)
        .call(xAxis)
        .call((ag) => ag.select('.domain').attr('stroke', '#D6D3D1'))
        .call((ag) =>
          ag
            .selectAll('.tick text')
            .attr('fill', '#57534E')
            .attr('font-size', '10.5px')
            .style('font-variant-numeric', 'tabular-nums')
        );

      // Alert zone background bands
      g.append('rect')
        .attr('x', 0)
        .attr('y', 0)
        .attr('width', xScale(45))
        .attr('height', innerHeight)
        .attr('fill', '#FEF2F2')
        .attr('opacity', 0.45);

      g.append('rect')
        .attr('x', xScale(45))
        .attr('y', 0)
        .attr('width', xScale(75) - xScale(45))
        .attr('height', innerHeight)
        .attr('fill', '#FFFBEB')
        .attr('opacity', 0.55);

      g.append('rect')
        .attr('x', xScale(75))
        .attr('y', 0)
        .attr('width', xScale(100) - xScale(75))
        .attr('height', innerHeight)
        .attr('fill', '#F0FDF4')
        .attr('opacity', 0.45);

      // Bars
      const barColors: Record<CoverageCellStatus, string> = {
        satisfied: '#14532D',
        partial: '#B45309',
        gap: '#B91C1C',
        empty: '#D6D3D1',
      };

      const barGroups = g
        .append('g')
        .selectAll('g.bench-bar')
        .data(visibleRows)
        .join('g')
        .attr('class', 'bench-bar')
        .style('cursor', 'pointer')
        .on('click', (_e, r) => setSelectedChapterId(r.chapter.id))
        .on('mouseenter', (_e, r) =>
          setHoveredReadout({
            chapterTitle: `الفصل ${toArabicIndic(r.chapter.orderIndex)}: ${r.chapter.title}`,
            cellLabel: 'نسبة الشمولية مقارنة بالمعيار المطلوب',
            scorePct: r.overallCoveragePct,
            status: r.overallStatus,
            detailAr:
              r.draftedPagesCount === 0
                ? 'فصل غير محرر بعد.'
                : `الشمولية ${toArabicIndic(r.overallCoveragePct)}٪ · المعيار الأكاديمي ${toArabicIndic(coverage.academicBenchmarkPct)}٪.`,
          })
        )
        .on('mouseleave', () => setHoveredReadout(null));

      barGroups
        .append('rect')
        .attr('x', 0)
        .attr('y', (r) => yScale(r.chapter.id) ?? 0)
        .attr('height', yScale.bandwidth())
        .attr('width', (r) => Math.max(4, xScale(r.overallCoveragePct)))
        .attr('rx', 3)
        .attr('fill', (r) => barColors[r.overallStatus])
        .attr('opacity', (r) => (r.chapter.id === selectedChapterId ? 1 : 0.85))
        .attr('stroke', (r) => (r.chapter.id === selectedChapterId ? '#1E3A8A' : 'none'))
        .attr('stroke-width', 1.5);

      barGroups
        .append('text')
        .attr('x', (r) => Math.min(innerWidth - 36, xScale(r.overallCoveragePct) + 6))
        .attr('y', (r) => (yScale(r.chapter.id) ?? 0) + yScale.bandwidth() / 2 + 4)
        .attr('fill', '#1C1917')
        .attr('font-size', '11px')
        .attr('font-weight', '700')
        .style('font-variant-numeric', 'tabular-nums')
        .text((r) =>
          r.draftedPagesCount === 0 ? 'غير محرر' : `${toArabicIndic(r.overallCoveragePct)}٪`
        );

      // Right-hand chapter titles
      barGroups
        .append('text')
        .attr('x', innerWidth + 12)
        .attr('y', (r) => (yScale(r.chapter.id) ?? 0) + yScale.bandwidth() / 2 + 4)
        .attr('fill', (r) => (r.chapter.id === selectedChapterId ? '#1E3A8A' : '#1C1917'))
        .attr('font-size', '11.5px')
        .attr('font-weight', (r) => (r.chapter.id === selectedChapterId ? '700' : '600'))
        .text((r) => {
          const t = `ف${toArabicIndic(r.chapter.orderIndex)}: ${r.chapter.title}`;
          return t.length > 25 ? `${t.slice(0, 24)}…` : t;
        });

      // Vertical 75% Academic Standard Threshold Line
      const benchX = xScale(coverage.academicBenchmarkPct);
      g.append('line')
        .attr('x1', benchX)
        .attr('x2', benchX)
        .attr('y1', -8)
        .attr('y2', innerHeight)
        .attr('stroke', '#1E3A8A')
        .attr('stroke-width', 2)
        .attr('stroke-dasharray', '5 4');

      g.append('text')
        .attr('x', benchX)
        .attr('y', -14)
        .attr('text-anchor', 'middle')
        .attr('fill', '#1E3A8A')
        .attr('font-size', '11px')
        .attr('font-weight', '700')
        .text(`المعيار الأكاديمي المطلوب (${toArabicIndic(coverage.academicBenchmarkPct)}٪)`);
    }
  }, [visibleRows, containerWidth, mapMode, selectedChapterId, coverage.academicBenchmarkPct]);

  const selectedRow = useMemo(
    () => coverage.rows.find((r) => r.chapter.id === selectedChapterId) || coverage.rows[0] || null,
    [coverage.rows, selectedChapterId]
  );

  return (
    <section className="bg-white border border-stone-200 rounded-md p-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#1E3A8A]">
            <Compass className="w-5 h-5" />
            <h2 className="font-academic text-xl font-bold text-[#1C1917]">
              خريطة التغطية المعرفية للمراجع مقابل المعايير الأكاديمية (D3)
            </h2>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed max-w-3xl">
            تمثيل بصري تفاعلي لمدى استيفاء كل فصل لمعايير الإسناد العلمي الستة مقارنة بالحد الأكاديمي المطلوب ({toArabicIndic(coverage.academicBenchmarkPct)}٪)، مع تمييز الفجوات البحثية والقصور المرجعي بألوان تنبيهية فورية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-[#FBF9F5] border border-stone-200 rounded p-1">
            <button
              type="button"
              onClick={() => setMapMode('heatmap')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                mapMode === 'heatmap'
                  ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>خريطة المعايير الحرارية</span>
            </button>
            <button
              type="button"
              onClick={() => setMapMode('benchmark')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                mapMode === 'benchmark'
                  ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span>مقارنة بالمعيار (٧٥٪)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowGapsOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
              showGapsOnly
                ? 'bg-[#991B1B] text-white border-[#991B1B]'
                : 'bg-[#FBF9F5] text-[#991B1B] border-[#FCA5A5] hover:bg-red-50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>
              الفصول ذات الفجوات فقط (
              {toArabicIndic(coverage.criticalGapChaptersCount + coverage.partialChaptersCount)})
            </span>
          </button>
        </div>
      </div>

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FBF9F5] border border-stone-200 rounded p-3.5">
          <div className="text-[11px] text-stone-500">متوسط الشمولية المعرفية</div>
          <div className="text-xl font-bold text-[#1E3A8A] mt-1 tabular-nums">
            {toArabicIndic(coverage.overallManuscriptCoveragePct)}٪
          </div>
          <div className="text-[11px] text-stone-500 tabular-nums">
            المعيار المطلوب: {toArabicIndic(coverage.academicBenchmarkPct)}٪
          </div>
        </div>

        <div className="bg-emerald-50/40 border border-emerald-200 rounded p-3.5">
          <div className="text-[11px] text-[#14532D]">فصول مستوفية للمعايير</div>
          <div className="text-xl font-bold text-[#14532D] mt-1 tabular-nums">
            {toArabicIndic(coverage.satisfiedChaptersCount)}
          </div>
          <div className="text-[11px] text-emerald-800">تغطية ≥ ٧٥٪</div>
        </div>

        <div className="bg-amber-50/50 border border-amber-200 rounded p-3.5">
          <div className="text-[11px] text-[#78350F]">فصول بتغطية جزئية</div>
          <div className="text-xl font-bold text-[#78350F] mt-1 tabular-nums">
            {toArabicIndic(coverage.partialChaptersCount)}
          </div>
          <div className="text-[11px] text-amber-800 tabular-nums">
            {toArabicIndic(coverage.totalWarningGaps)} تنبيهات متوسطة
          </div>
        </div>

        <div className="bg-red-50/50 border border-red-200 rounded p-3.5">
          <div className="text-[11px] text-[#991B1B]">فصول ذات فجوات حرجة</div>
          <div className="text-xl font-bold text-[#991B1B] mt-1 tabular-nums">
            {toArabicIndic(coverage.criticalGapChaptersCount)}
          </div>
          <div className="text-[11px] text-red-800 tabular-nums">
            {toArabicIndic(coverage.totalCriticalGaps)} فجوات بحثية حرجة
          </div>
        </div>
      </div>

      {/* Color Alert Legend + Live Hover Readout */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-[#FBF9F5] border border-stone-200 rounded px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-4 text-stone-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-[#DCFCE7] border border-[#86EFAC] inline-block" />
            <span>مستوفٍ للمعيار (≥ ٧٥٪)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-[#FEF3C7] border border-[#FCD34D] inline-block" />
            <span>تغطية جزئية / فجوة متوسطة (٤٥٪–٧٤٪)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-[#FEE2E2] border border-[#FCA5A5] inline-block" />
            <span>فجوة بحثية حرجة (&lt; ٤٥٪)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-[#F5F5F4] border border-[#D6D3D1] inline-block" />
            <span>غير مؤلف بعد</span>
          </span>
        </div>

        {hoveredReadout && (
          <div className="text-xs text-[#1C1917] font-medium tabular-nums">
            <strong>{hoveredReadout.chapterTitle}</strong> · {hoveredReadout.cellLabel}:{' '}
            <strong>{toArabicIndic(hoveredReadout.scorePct)}٪</strong> — {hoveredReadout.detailAr}
          </div>
        )}
      </div>

      {/* D3 SVG Canvas */}
      <div ref={containerRef} className="w-full overflow-x-auto border border-stone-200 rounded p-3 bg-white">
        {visibleRows.length === 0 ? (
          <div className="py-10 text-center text-xs text-stone-500">
            لا توجد فصول مطابقة للتصفية الحالية.
          </div>
        ) : (
          <div dir="ltr" className="min-w-[620px]">
            <svg
              ref={svgRef}
              className="w-full select-none"
              role="img"
              aria-label="خريطة التغطية المعرفية للمراجع باستخدام مكتبة D3"
            />
          </div>
        )}
      </div>

      {/* Selected Chapter Gap Alerts & Actionable Remediation Panel */}
      {selectedRow && (
        <div className="bg-[#FBF9F5] border border-stone-200 rounded-md p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-3">
            <div className="space-y-1">
              <div className="text-xs text-stone-500 tabular-nums">
                تفاصيل التغطية المعرفية · الفصل {toArabicIndic(selectedRow.chapter.orderIndex)} ·{' '}
                {toArabicIndic(selectedRow.draftedPagesCount)} صفحة محررة ·{' '}
                {toArabicIndic(selectedRow.uniqueSourcesCount)} مرجع فريد (
                {toArabicIndic(selectedRow.arabicSourcesCount)} عربي /{' '}
                {toArabicIndic(selectedRow.foreignSourcesCount)} أجنبي)
              </div>
              <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                {selectedRow.chapter.title}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedRow.firstPageId && (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToPage(
                      selectedRow.chapter.id,
                      selectedRow.uncitedPageIds[0] || selectedRow.firstPageId
                    )
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>
                    {selectedRow.uncitedPageIds.length > 0
                      ? 'فتح أول صفحة غير موثّقة بالمحرر'
                      : 'فتح الفصل بالمحرر'}
                  </span>
                </button>
              )}

              {onOpenRecommender && selectedRow.draftedPagesCount > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenRecommender(selectedRow.chapter.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] whitespace-nowrap cursor-pointer"
                >
                  <span>سد الفجوات عبر التوصية الأكاديمية</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {selectedRow.gaps.length === 0 ? (
            <div className="flex items-center gap-2 p-3 bg-emerald-50/60 border border-emerald-200 rounded text-xs text-[#14532D]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                هذا الفصل مستوفٍ للمعايير الأكاديمية المطلوبة ولا توجد فجوات مرجعية حرجة أو تحذيرية.
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {selectedRow.gaps.map((gap) => (
                <div
                  key={gap.id}
                  className={`p-3.5 rounded border space-y-1.5 ${
                    gap.severity === 'critical'
                      ? 'bg-red-50/80 border-red-300 text-red-950'
                      : 'bg-amber-50/80 border-amber-300 text-amber-950'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      {gap.severity === 'critical' ? (
                        <AlertCircle className="w-4 h-4 text-[#991B1B] shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[#78350F] shrink-0" />
                      )}
                      <span>{gap.titleAr}</span>
                    </div>
                    <span className="text-[11px] font-semibold whitespace-nowrap">
                      {gap.severity === 'critical' ? 'فجوة حرجة' : 'تنبيه تحذيري'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-700 leading-relaxed">{gap.detailAr}</p>
                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-stone-600">
                    <span>{gap.recommendedActionAr}</span>
                    {gap.firstTargetPageId && (
                      <button
                        type="button"
                        onClick={() => onJumpToPage(selectedRow.chapter.id, gap.firstTargetPageId)}
                        className="font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        معالجة ←
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
