import React from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  GitCompare,
  BookOpenCheck,
  ArrowUpLeft,
} from 'lucide-react';
import type { ScientificIntegrityMetrics } from '../lib/scientificIntegrity';
import { MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT, toArabicIndic } from '../lib/citations';

interface SidebarScientificIntegrityWidgetProps {
  metrics: ScientificIntegrityMetrics;
  onSuggestAlternatives: (canonicalKey?: string) => void;
  onInspectOverlapsAndConsistency: () => void;
  onOpenAcademicSearch: () => void;
}

export const SidebarScientificIntegrityWidget: React.FC<
  SidebarScientificIntegrityWidgetProps
> = ({
  metrics,
  onSuggestAlternatives,
  onInspectOverlapsAndConsistency,
  onOpenAcademicSearch,
}) => {
  const scoreColorClass =
    metrics.statusTier === 'optimal'
      ? 'text-emerald-800'
      : metrics.statusTier === 'caution'
        ? 'text-[#78350F]'
        : 'text-red-800';

  const barFillClass =
    metrics.statusTier === 'optimal'
      ? 'bg-emerald-700'
      : metrics.statusTier === 'caution'
        ? 'bg-amber-600'
        : 'bg-red-700';

  return (
    <section
      aria-label="مؤشر النزاهة العلمية الفوري"
      className="bg-[#FBF9F5] border border-stone-200 rounded-md p-3.5 space-y-3"
    >
      {/* Header & Score */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck
            className={`w-4 h-4 shrink-0 ${
              metrics.statusTier === 'optimal'
                ? 'text-emerald-700'
                : metrics.statusTier === 'caution'
                  ? 'text-[#78350F]'
                  : 'text-red-700'
            }`}
          />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-[#1C1917] leading-tight">
              مؤشر النزاهة العلمية
            </h2>
            <p className="text-[10.5px] text-stone-500 leading-tight mt-0.5">
              تحليل فوري لكامل المخطوط
            </p>
          </div>
        </div>
        <div className="text-left shrink-0">
          <div className={`text-base font-bold tabular-nums leading-none ${scoreColorClass}`}>
            {toArabicIndic(metrics.score)}
            <span className="text-[10px] font-medium text-stone-500 mr-0.5">/ ١٠٠</span>
          </div>
        </div>
      </div>

      {/* Progress Hairline Bar */}
      <div className="space-y-1">
        <div className="h-1.5 w-full bg-stone-200 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${barFillClass}`}
            style={{ width: `${metrics.score}%` }}
          />
        </div>
        <div className={`text-[11px] font-semibold leading-snug ${scoreColorClass}`}>
          {metrics.statusLabel}
        </div>
      </div>

      {/* Live Breakdown List */}
      <div className="divide-y divide-stone-200/80 border-t border-stone-200/80 pt-1 text-[11px]">
        {/* Row 1: Repeated Citations (> 3 times) */}
        <div className="py-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-stone-700 font-medium">اقتباسات مكررة (&gt; {toArabicIndic(MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT)})</span>
            <span
              className={`font-bold tabular-nums ${
                metrics.overusedCitationsCount > 0
                  ? 'text-red-800'
                  : metrics.nearLimitCitationsCount > 0
                    ? 'text-[#78350F]'
                    : 'text-emerald-800'
              }`}
            >
              {metrics.overusedCitationsCount > 0
                ? `${toArabicIndic(metrics.overusedCitationsCount)} متجاوز`
                : metrics.nearLimitCitationsCount > 0
                  ? `${toArabicIndic(metrics.nearLimitCitationsCount)} عند الحد (٣)`
                  : '٠ سليم'}
            </span>
          </div>

          {metrics.topOverusedAlert && (
            <div className="text-[10.5px] text-red-900 bg-white border border-red-200 rounded px-2 py-1.5 space-y-1">
              <div className="line-clamp-1 font-semibold">
                «{metrics.topOverusedAlert.title}» ({toArabicIndic(metrics.topOverusedAlert.citationCount)} مرات)
              </div>
              <button
                type="button"
                onClick={() => onSuggestAlternatives(metrics.topOverusedAlert?.canonicalKey)}
                className="inline-flex items-center gap-1 font-bold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>اقتراح مصادر بديلة متنوعة</span>
              </button>
            </div>
          )}
        </div>

        {/* Row 2: Concept Overlaps & Thesis Consistency */}
        <div className="py-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-stone-700 font-medium">تداخل المفاهيم والاتساق</span>
            <span
              className={`font-bold tabular-nums ${
                metrics.thesisConflictsCount > 0
                  ? 'text-red-800'
                  : metrics.crossChapterOverlapsCount > 0
                    ? 'text-[#78350F]'
                    : 'text-emerald-800'
              }`}
            >
              {metrics.thesisConflictsCount > 0 || metrics.crossChapterOverlapsCount > 0
                ? `${toArabicIndic(metrics.crossChapterOverlapsCount)} تداخل · ${toArabicIndic(
                    metrics.thesisConflictsCount
                  )} تضارب`
                : 'تسلسل سليم'}
            </span>
          </div>

          {(metrics.crossChapterOverlapsCount > 0 || metrics.thesisConflictsCount > 0) && (
            <button
              type="button"
              onClick={onInspectOverlapsAndConsistency}
              className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
            >
              <GitCompare className="w-3 h-3 shrink-0" />
              <span>فحص ومعالجة التداخل المفاهيمي</span>
            </button>
          )}
        </div>

        {/* Row 3: Source Diversity & Balance */}
        <div className="py-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-stone-700 font-medium">تنوع المصادر</span>
            <span className="font-semibold text-stone-800 tabular-nums">
              {metrics.sourceBalance.total === 0
                ? 'بلا مراجع'
                : `${toArabicIndic(metrics.sourceBalance.arabicPct)}٪ ع · ${toArabicIndic(
                    metrics.sourceBalance.foreignPct
                  )}٪ أ · ${toArabicIndic(metrics.uniqueSourcesUsed)} فريد`}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10.5px] text-stone-500">
            <span className="tabular-nums">
              إجمالي الاستشهادات: {toArabicIndic(metrics.totalCitationsAnalyzed)}
            </span>
            <button
              type="button"
              onClick={onOpenAcademicSearch}
              className="inline-flex items-center gap-0.5 font-semibold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpenCheck className="w-3 h-3 shrink-0" />
              <span>إثراء المصادر</span>
            </button>
          </div>
        </div>
      </div>

      {/* Immediate Alert Banner inside Sidebar */}
      {metrics.needsAttention && metrics.immediateAlertMessage && (
        <div
          role="status"
          className={`rounded border p-2.5 space-y-2 text-[11px] ${
            metrics.overusedCitationsCount > 0 || metrics.thesisConflictsCount > 0
              ? 'bg-red-50/90 border-red-200 text-red-950'
              : 'bg-amber-50/90 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#78350F]" />
            <div className="space-y-0.5 min-w-0">
              {metrics.immediateAlertTitle && (
                <div className="font-bold leading-snug">{metrics.immediateAlertTitle}</div>
              )}
              <p className="text-[10.5px] leading-relaxed text-stone-800">
                {metrics.immediateAlertMessage}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (metrics.primaryAlertType === 'citations') {
                onSuggestAlternatives(metrics.topOverusedAlert?.canonicalKey);
              } else if (
                metrics.primaryAlertType === 'conflict' ||
                metrics.primaryAlertType === 'overlap'
              ) {
                onInspectOverlapsAndConsistency();
              } else {
                onOpenAcademicSearch();
              }
            }}
            className="w-full py-1.5 px-2.5 bg-[#1E3A8A] text-white text-[11px] font-semibold rounded hover:bg-[#172554] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowUpLeft className="w-3.5 h-3.5 shrink-0" />
            <span>
              {metrics.primaryAlertType === 'citations'
                ? 'اقتراح مصادر بديلة الآن'
                : metrics.primaryAlertType === 'conflict' || metrics.primaryAlertType === 'overlap'
                  ? 'معالجة التداخل في الفصول'
                  : 'استكشاف مصادر متنوعة'}
            </span>
          </button>
        </div>
      )}
    </section>
  );
};
