import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  Target,
  Calendar,
  BookOpen,
  ArrowUpLeft,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
} from '../types/academic';
import { toArabicIndic } from '../lib/citations';
import { computeWritingProgressMetrics } from '../lib/writingProgress';

interface WritingProgressChartsProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  onStartWriting?: () => void;
}

type WeeklyMetricMode = 'pages' | 'words';
type WeeksWindowOption = 6 | 8 | 12;
type GoalTargetMode = 'standard_250' | 'project_target';

export const WritingProgressCharts: React.FC<WritingProgressChartsProps> = ({
  project,
  chapters,
  pages,
  sources,
  onStartWriting,
}) => {
  const [weeksWindow, setWeeksWindow] = useState<WeeksWindowOption>(8);
  const [metricMode, setMetricMode] = useState<WeeklyMetricMode>('pages');
  const [goalMode, setGoalMode] = useState<GoalTargetMode>('standard_250');
  const [hoveredWeekIdx, setHoveredWeekIdx] = useState<number | null>(null);
  const [hoveredGoalKey, setHoveredGoalKey] = useState<string | null>(null);

  const hasCustomProjectTarget = project.targetPages !== 250;
  const activeGoalPages =
    goalMode === 'project_target' && hasCustomProjectTarget
      ? Math.max(1, project.targetPages)
      : 250;

  const progress = useMemo(
    () =>
      computeWritingProgressMetrics(
        pages,
        chapters,
        sources,
        activeGoalPages,
        weeksWindow
      ),
    [pages, chapters, sources, activeGoalPages, weeksWindow]
  );

  // Weekly Bar Chart Geometry
  const maxBarValue = useMemo(() => {
    if (metricMode === 'words') {
      const peak = Math.max(...progress.weeklyBuckets.map((b) => b.wordsWritten), 0);
      return Math.max(500, Math.ceil(peak / 250) * 250);
    }
    const peak = Math.max(
      ...progress.weeklyBuckets.map((b) => Math.max(b.pagesCreated, b.pagesTouched)),
      0
    );
    return Math.max(5, Math.ceil((peak + 1) / 5) * 5);
  }, [progress.weeklyBuckets, metricMode]);

  const maxCumulative = useMemo(() => {
    const peak = Math.max(...progress.weeklyBuckets.map((b) => b.cumulativePages), 0);
    return Math.max(5, peak);
  }, [progress.weeklyBuckets]);

  const activeHoveredWeek =
    (hoveredWeekIdx !== null ? progress.weeklyBuckets[hoveredWeekIdx] : null) ||
    progress.weeklyBuckets[progress.weeklyBuckets.length - 1];

  // Goal Progress Circular Donut Geometry
  const donutSegments = useMemo(() => {
    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    const total = Math.max(progress.goalPages, progress.completedPages, 1);
    let offset = 0;

    return progress.goalSegments.map((seg) => {
      const fraction = Math.min(1, seg.count / total);
      const length = fraction * circumference;
      const dashOffset = -offset;
      offset += length;
      return {
        ...seg,
        radius,
        circumference,
        strokeLength: length,
        dashOffset,
      };
    });
  }, [progress.goalSegments, progress.goalPages, progress.completedPages]);

  const activeGoalSlice =
    progress.goalSegments.find((s) => s.key === hoveredGoalKey) || null;

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const svgWidth = Math.max(580, weeksWindow * 62 + 80);
  const svgHeight = 250;
  const plotLeft = 52;
  const plotRight = svgWidth - 28;
  const plotTop = 24;
  const plotBottom = 202;
  const plotHeight = plotBottom - plotTop;
  const plotWidth = plotRight - plotLeft;
  const slotWidth = plotWidth / Math.max(1, progress.weeklyBuckets.length);

  // Cumulative trend SVG polyline path (when viewing weekly pages)
  const cumulativePolylinePoints = useMemo(() => {
    if (metricMode !== 'pages' || maxCumulative === 0) return '';
    return progress.weeklyBuckets
      .map((b, idx) => {
        const cx = plotLeft + slotWidth * idx + slotWidth / 2;
        const cy = plotBottom - (b.cumulativePages / maxCumulative) * (plotHeight * 0.92);
        return `${cx.toFixed(1)},${cy.toFixed(1)}`;
      })
      .join(' ');
  }, [metricMode, maxCumulative, progress.weeklyBuckets, plotLeft, slotWidth, plotBottom, plotHeight]);

  return (
    <section
      aria-label="لوحة متابعة تقدم الكتابة الأسبوعي وهدف البحث"
      className="space-y-6"
    >
      {/* Writing Velocity & 250-Page Goal 4-Column Flat Strip */}
      <div className="bg-white border border-stone-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 bg-[#FBF9F5] border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp className="w-4 h-4 text-[#1E3A8A] shrink-0" />
            <h2 className="text-sm font-bold text-[#1C1917] truncate">
              لوحة تقدم الكتابة الأسبوعي ونسبة الإنجاز نحو هدف الـ {toArabicIndic(progress.goalPages)} صفحة
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasCustomProjectTarget && (
              <div className="flex items-center gap-1 bg-[#EBE6DF]/70 p-0.5 rounded text-[11px]">
                <button
                  type="button"
                  onClick={() => setGoalMode('standard_250')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    goalMode === 'standard_250'
                      ? 'bg-white text-[#1E3A8A] font-semibold'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  هدف ٢٥٠ صفحة
                </button>
                <button
                  type="button"
                  onClick={() => setGoalMode('project_target')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    goalMode === 'project_target'
                      ? 'bg-white text-[#1E3A8A] font-semibold'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  هدف المشروع ({toArabicIndic(project.targetPages)} ص)
                </button>
              </div>
            )}

            {onStartWriting && (
              <button
                type="button"
                onClick={onStartWriting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>متابعة التأليف</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200">
          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>تقدم البحث نحو {toArabicIndic(progress.goalPages)} صفحة</span>
              <Target className="w-4 h-4 text-[#1E3A8A]" />
            </div>
            <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
              {toArabicIndic(progress.goalCompletionPct)}٪
            </div>
            <p className="text-xs text-stone-500 tabular-nums">
              {toArabicIndic(progress.completedPages)} من {toArabicIndic(progress.goalPages)} صفحة · متبقٍ {toArabicIndic(progress.remainingPages)} صفحة
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>الصفحات المنجزة هذا الأسبوع</span>
              <Calendar className="w-4 h-4 text-[#78350F]" />
            </div>
            <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
              {toArabicIndic(progress.pagesThisWeek)}{' '}
              <span className="text-sm font-normal text-stone-500">صفحة</span>
            </div>
            <p className="text-xs tabular-nums text-stone-500">
              {progress.weeklyDelta > 0
                ? `+${toArabicIndic(progress.weeklyDelta)} مقارنة بالأسبوع الماضي`
                : progress.weeklyDelta < 0
                  ? `${toArabicIndic(progress.weeklyDelta)} مقارنة بالأسبوع الماضي`
                  : `الأسبوع الماضي: ${toArabicIndic(progress.pagesLastWeek)} صفحة`}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>متوسط الإنجاز الأسبوعي</span>
              <TrendingUp className="w-4 h-4 text-[#14532D]" />
            </div>
            <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
              {toArabicIndic(progress.weeklyAveragePages)}{' '}
              <span className="text-sm font-normal text-stone-500">ص / أسبوع</span>
            </div>
            <p className="text-xs text-stone-500 tabular-nums">
              {progress.bestWeekPages > 0
                ? `الذروة: ${toArabicIndic(progress.bestWeekPages)} ص (${progress.bestWeekLabel})`
                : 'بانتظار بدء السجل الأسبوعي'}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>الحجم المعرفي المنجز</span>
              <BookOpen className="w-4 h-4 text-[#1E3A8A]" />
            </div>
            <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
              {toArabicIndic(progress.totalWords)}
            </div>
            <p className="text-xs text-stone-500 tabular-nums">
              كلمة · بمعدل {toArabicIndic(progress.avgWordsPerPage)} كلمة في الصفحة
            </p>
          </div>
        </div>
      </div>

      {/* Main Visual Charts: Weekly Bar Chart (8 cols) + 250-Page Goal Circular Donut Chart (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Weekly Writing Progress Bar + Cumulative Curve Chart */}
        <section className="lg:col-span-8 bg-white border border-stone-200 rounded-md p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#1C1917]">
                معدل الإنتاج الأسبوعي للكتابة
              </h3>
              <p className="text-xs text-stone-500">
                توزيع الصفحات المنجزة والكلمات المكتوبة عبر الأسابيع البحثية مع خط التراكم الكلي.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-[#EBE6DF]/60 p-0.5 rounded text-[11px]">
                <button
                  type="button"
                  onClick={() => setMetricMode('pages')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    metricMode === 'pages'
                      ? 'bg-white text-[#1C1917] font-semibold'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  الصفحات المنجزة
                </button>
                <button
                  type="button"
                  onClick={() => setMetricMode('words')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    metricMode === 'words'
                      ? 'bg-white text-[#1C1917] font-semibold'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  عدد الكلمات
                </button>
              </div>

              <div className="flex items-center gap-1 bg-[#EBE6DF]/60 p-0.5 rounded text-[11px]">
                {([6, 8, 12] as WeeksWindowOption[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => {
                      setWeeksWindow(w);
                      setHoveredWeekIdx(null);
                    }}
                    className={`px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      weeksWindow === w
                        ? 'bg-white text-[#1E3A8A] font-semibold'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {toArabicIndic(w)} أسابيع
                  </button>
                ))}
              </div>
            </div>
          </div>

          {pages.length === 0 ? (
            <div className="py-12 px-4 text-center bg-[#FBF9F5] border border-stone-200/80 rounded space-y-3">
              <p className="text-sm font-semibold text-stone-800">
                لا توجد صفحات مؤلفة في هذا المشروع بعد
              </p>
              <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
                بمجرد إضافة أو تأليف أولى صفحات البحث، سيُظهر هذا المخطط البياني عدد الصفحات المنجزة أسبوعياً ومسار التقدم التراكمي تلقائياً.
              </p>
              {onStartWriting && (
                <button
                  type="button"
                  onClick={onStartWriting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>الانتقال إلى المحرر والبدء بالكتابة</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[540px]">
                <svg
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  className="w-full h-64 select-none"
                  role="img"
                  aria-label="مخطط بياني لعدد الصفحات المنجزة أسبوعياً ومسار التقدم نحو الهدف"
                >
                  {/* Horizontal Gridlines & Y-Axis Ticks */}
                  {yTicks.map((ratio) => {
                    const y = plotBottom - ratio * plotHeight;
                    const labelVal = Math.round(ratio * maxBarValue);
                    return (
                      <g key={ratio}>
                        <line
                          x1={plotLeft}
                          x2={plotRight}
                          y1={y}
                          y2={y}
                          stroke="#E7E5E4"
                          strokeDasharray={ratio === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={plotLeft - 8}
                          y={y + 4}
                          textAnchor="end"
                          className="fill-stone-400 text-[10px] tabular-nums"
                        >
                          {toArabicIndic(labelVal)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Weekly Columns */}
                  {progress.weeklyBuckets.map((bucket, idx) => {
                    const slotX = plotLeft + idx * slotWidth;
                    const isHovered = activeHoveredWeek?.weekIndex === bucket.weekIndex;
                    const primaryVal =
                      metricMode === 'words' ? bucket.wordsWritten : bucket.pagesCreated;
                    const barHeight =
                      primaryVal > 0
                        ? Math.max(6, (primaryVal / maxBarValue) * plotHeight)
                        : 3;
                    const barWidth = Math.min(34, Math.max(18, slotWidth * 0.48));
                    const barX = slotX + (slotWidth - barWidth) / 2;
                    const barY = plotBottom - barHeight;

                    const barColor =
                      primaryVal === 0
                        ? '#E7E5E4'
                        : bucket.isCurrentWeek
                          ? '#78350F'
                          : '#1E3A8A';

                    return (
                      <g
                        key={bucket.weekStartIso}
                        onMouseEnter={() => setHoveredWeekIdx(idx)}
                        className="cursor-pointer"
                      >
                        {/* Hover column backdrop */}
                        <rect
                          x={slotX + 3}
                          y={plotTop - 4}
                          width={Math.max(20, slotWidth - 6)}
                          height={plotHeight + 10}
                          rx={4}
                          fill={isHovered ? '#FBF9F5' : 'transparent'}
                        />

                        {/* Weekly Bar */}
                        <rect
                          x={barX}
                          y={barY}
                          width={barWidth}
                          height={barHeight}
                          rx={3}
                          fill={barColor}
                          opacity={isHovered || hoveredWeekIdx === null ? 1 : 0.72}
                        />

                        {/* Value above non-zero bar */}
                        {primaryVal > 0 && (
                          <text
                            x={barX + barWidth / 2}
                            y={barY - 6}
                            textAnchor="middle"
                            className="fill-stone-700 text-[10px] font-bold tabular-nums"
                          >
                            {toArabicIndic(primaryVal)}
                          </text>
                        )}

                        {/* X-Axis Label */}
                        <text
                          x={slotX + slotWidth / 2}
                          y={plotBottom + 18}
                          textAnchor="middle"
                          className={`text-[10px] tabular-nums ${
                            bucket.isCurrentWeek || isHovered
                              ? 'fill-[#1E3A8A] font-bold'
                              : 'fill-stone-500'
                          }`}
                        >
                          {bucket.isCurrentWeek
                            ? 'الحالي'
                            : bucket.shortLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* Cumulative Progression Trend Line (pages mode) */}
                  {metricMode === 'pages' && cumulativePolylinePoints && (
                    <>
                      <polyline
                        fill="none"
                        stroke="#14532D"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={cumulativePolylinePoints}
                        className="pointer-events-none"
                      />
                      {progress.weeklyBuckets.map((b, idx) => {
                        const cx = plotLeft + slotWidth * idx + slotWidth / 2;
                        const cy =
                          plotBottom -
                          (b.cumulativePages / maxCumulative) * (plotHeight * 0.92);
                        const isHovered = activeHoveredWeek?.weekIndex === b.weekIndex;
                        return (
                          <circle
                            key={`cum-${b.weekStartIso}`}
                            cx={cx}
                            cy={cy}
                            r={isHovered ? 4.5 : 3}
                            fill="#FFFFFF"
                            stroke="#14532D"
                            strokeWidth="2"
                            className="pointer-events-none"
                          />
                        );
                      })}
                    </>
                  )}
                </svg>
              </div>
            </div>
          )}

          {/* Legend & Interactive Active Week Readout */}
          <div className="pt-3 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#1E3A8A] inline-block" />
                <span>{metricMode === 'pages' ? 'صفحات الأسابيع السابقة' : 'كلمات الأسبوع'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#78350F] inline-block" />
                <span>الأسبوع الحالي</span>
              </span>
              {metricMode === 'pages' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#14532D] inline-block" />
                  <span>التراكمي الكلي</span>
                </span>
              )}
            </div>

            {activeHoveredWeek && (
              <div className="text-xs text-stone-700 bg-[#FBF9F5] border border-stone-200 rounded px-3 py-1.5 flex flex-wrap items-center gap-2 tabular-nums">
                <span className="font-bold text-[#1C1917]">{activeHoveredWeek.rangeLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{toArabicIndic(activeHoveredWeek.pagesCreated)} ص منجزة</span>
                <span aria-hidden="true">·</span>
                <span>{toArabicIndic(activeHoveredWeek.wordsWritten)} كلمة</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#14532D] font-semibold">
                  التراكمي {toArabicIndic(activeHoveredWeek.cumulativePages)} ص
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Circular Progress Donut Chart toward 250-Page Target */}
        <section className="lg:col-span-4 bg-white border border-stone-200 rounded-md p-6 flex flex-col justify-between space-y-5">
          <div className="border-b border-stone-100 pb-4 space-y-1">
            <h3 className="text-base font-bold text-[#1C1917]">
              المخطط الدائري نحو هدف الـ {toArabicIndic(progress.goalPages)} صفحة
            </h3>
            <p className="text-xs text-stone-500">
              نسبة الصفحات الموثّقة والمسودات مقارنة بالمتبقي من الهدف.
            </p>
          </div>

          {/* Interactive SVG Donut Chart */}
          <div className="flex items-center justify-center py-1">
            <div className="relative w-44 h-44">
              <svg
                viewBox="0 0 160 160"
                className="w-full h-full -rotate-90"
                role="img"
                aria-label={`مخطط دائري يوضح إنجاز ${toArabicIndic(progress.completedPages)} من ${toArabicIndic(progress.goalPages)} صفحة`}
              >
                <circle
                  cx="80"
                  cy="80"
                  r="64"
                  fill="none"
                  stroke="#F5F5F4"
                  strokeWidth="18"
                />
                {donutSegments.map((seg) => {
                  const isHovered = activeGoalSlice?.key === seg.key;
                  if (seg.strokeLength <= 0.1) return null;
                  return (
                    <circle
                      key={seg.key}
                      cx="80"
                      cy="80"
                      r={seg.radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isHovered ? 22 : 18}
                      strokeDasharray={`${seg.strokeLength} ${seg.circumference}`}
                      strokeDashoffset={seg.dashOffset}
                      onMouseEnter={() => setHoveredGoalKey(seg.key)}
                      onMouseLeave={() => setHoveredGoalKey(null)}
                      className="transition-all duration-150 cursor-pointer"
                    />
                  );
                })}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
                <span className="text-2xl font-bold text-[#1C1917] tabular-nums">
                  {activeGoalSlice
                    ? `${toArabicIndic(activeGoalSlice.percentage)}٪`
                    : `${toArabicIndic(progress.goalCompletionPct)}٪`}
                </span>
                <span className="text-[11px] text-stone-600 tabular-nums leading-tight mt-0.5">
                  {activeGoalSlice
                    ? `${toArabicIndic(activeGoalSlice.count)} صفحة`
                    : `${toArabicIndic(progress.completedPages)} / ${toArabicIndic(progress.goalPages)} صفحة`}
                </span>
              </div>
            </div>
          </div>

          {/* Segment Legend */}
          <div className="space-y-2 border-t border-stone-100 pt-3">
            {progress.goalSegments.map((seg) => (
              <div
                key={seg.key}
                onMouseEnter={() => setHoveredGoalKey(seg.key)}
                onMouseLeave={() => setHoveredGoalKey(null)}
                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs transition-colors cursor-pointer ${
                  activeGoalSlice?.key === seg.key ? 'bg-[#FBF9F5]' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0 border border-stone-300/60"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="text-stone-800 truncate">{seg.label}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums text-stone-700 font-medium">
                  <span>{toArabicIndic(seg.count)} ص</span>
                  <span className="text-stone-400">·</span>
                  <span>{toArabicIndic(seg.percentage)}٪</span>
                </div>
              </div>
            ))}
          </div>

          {/* 50..250 Page Milestones & Pace Estimate */}
          <div className="pt-3 border-t border-stone-100 space-y-2.5">
            <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
              {progress.milestones.map((m) => (
                <div key={m.target} className="flex flex-col items-center gap-1 flex-1">
                  <div
                    className={`w-full h-1.5 rounded-xs ${
                      m.reached ? 'bg-[#1E3A8A]' : 'bg-stone-200'
                    }`}
                  />
                  <span className={m.reached ? 'text-[#1E3A8A] font-bold' : 'text-stone-500'}>
                    {toArabicIndic(m.target)} ص
                  </span>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-stone-600 leading-relaxed tabular-nums">
              {progress.remainingPages === 0 ? (
                <span className="text-[#14532D] font-semibold">
                  تم بلوغ هدف الـ {toArabicIndic(progress.goalPages)} صفحة بنجاح.
                </span>
              ) : progress.estimatedWeeksToGoal !== null ? (
                <span>
                  الوتيرة الحالية ({toArabicIndic(progress.weeklyAveragePages)} ص/أسبوع) تتيح إتمام الهدف خلال{' '}
                  <strong className="text-[#1E3A8A]">
                    {toArabicIndic(progress.estimatedWeeksToGoal)} أسبوعاً
                  </strong>
                  .
                </span>
              ) : (
                <span>
                  أنجز صفحتك الأولى لحساب وتيرة التقدم الأسبوعي والمدة التقديرية للإتمام.
                </span>
              )}
            </div>
          </div>
        </section>
      </div>
    </section>
  );
};
