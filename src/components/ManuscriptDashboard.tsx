import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  FileCheck2,
  Languages,
  Fingerprint,
  ArrowUpLeft,
  Layers,
  GraduationCap,
  GitBranch,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ChapterVersion,
  CitationStyle,
  ManuscriptPage,
  NarrativeFlowAiReport,
} from '../types/academic';
import {
  analyzeManuscriptCitationMonitor,
  computeArabicDiversityStats,
  computeSourceBalance,
  getSourcePageLocations,
  MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
  validateManuscriptCitationRules,
} from '../lib/citations';
import { summarizeManuscriptLogicalContinuity } from '../lib/conceptOverlapMonitor';
import { analyzeLogicalConsistency } from '../lib/logicalConsistencyMonitor';
import { EgyptianCitationGuide } from './EgyptianCitationGuide';
import { WritingProgressCharts } from './WritingProgressCharts';
import { ResearchFlowIndexChart } from './ResearchFlowIndexChart';
import { KnowledgeCoverageMapView } from './KnowledgeCoverageMapView';
import { NarrativeFlowAnalyzer } from './NarrativeFlowAnalyzer';
import { analyzeNarrativeFlow } from '../lib/narrativeFlow';

interface ManuscriptDashboardProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  chapterVersions?: ChapterVersion[];
  onJumpToChapter: (chapterId: string, pageId?: string) => void;
  onGenerateBlueprint: () => void;
  blueprintLoading: boolean;
  onUpdateCitationStyle?: (style: CitationStyle) => void;
  updatingStyle?: boolean;
  onOpenConsistencyMonitor?: () => void;
  onOpenRecommender?: (chapterId: string) => void;
  onReturnToEditor?: () => void;
  narrativeFlowAiReport?: NarrativeFlowAiReport | null;
  onSaveNarrativeFlowAiReport?: (report: NarrativeFlowAiReport) => void;
  onInsertNarrativeBridgeParagraph?: (
    chapterId: string,
    pageId: string,
    bridgeParagraph: string
  ) => Promise<boolean>;
}

interface ChapterStat {
  chapter: Chapter;
  draftedPages: number;
  footnotesCount: number;
  citationPercentage: number;
  linguisticQuality: number;
  humanityIndex: number;
  auditedPagesCount: number;
  firstPageId?: string;
}

type ChartMetricFilter = 'all' | 'citation' | 'linguistic' | 'humanity';
type SourceGroupMode = 'origin' | 'provider';

const CHART_PALETTE = ['#1E3A8A', '#78350F', '#14532D', '#475569', '#9A3412', '#334155'];

/**
 * Computes a deterministic structural academic prose quality indicator when
 * an AI linguistic audit score has not yet been persisted on the page.
 */
function estimateStructuralLinguisticScore(page: ManuscriptPage): number {
  if (typeof page.linguisticScore === 'number') {
    return Math.round(page.linguisticScore);
  }
  const text = (page.content || '').trim();
  if (!text) return 0;

  let score = 78;
  // Reward academic punctuation density (commas, periods, Arabic semicolon)
  const punctuationMatches = text.match(/[،.؛:«»()]/g) || [];
  const ratio = punctuationMatches.length / Math.max(1, page.wordCount || 1);
  if (ratio >= 0.04 && ratio <= 0.18) score += 8;

  // Reward presence of grounded footnotes
  if ((page.footnotes?.length || 0) > 0) score += 6;

  // Reward adequate academic page length
  if ((page.wordCount || 0) >= 280) score += 5;
  else if ((page.wordCount || 0) < 80) score -= 12;

  // Penalize repetitive robotic filler phrases
  const clichés = ['في الختام', 'تجدر الإشارة إلى أن', 'علاوة على ذلك', 'مما لا شك فيه'];
  for (const phrase of clichés) {
    if (text.includes(phrase)) score -= 3;
  }

  return Math.max(40, Math.min(99, score));
}

export const ManuscriptDashboard: React.FC<ManuscriptDashboardProps> = ({
  project,
  chapters,
  pages,
  sources,
  chapterVersions = [],
  onJumpToChapter,
  onGenerateBlueprint,
  blueprintLoading,
  onUpdateCitationStyle,
  updatingStyle = false,
  onOpenConsistencyMonitor,
  onOpenRecommender,
  onReturnToEditor,
  narrativeFlowAiReport = null,
  onSaveNarrativeFlowAiReport,
  onInsertNarrativeBridgeParagraph,
}) => {
  const [metricFilter, setMetricFilter] = useState<ChartMetricFilter>('all');
  const [hoveredChapterId, setHoveredChapterId] = useState<string | null>(null);
  const [sourceGroupMode, setSourceGroupMode] = useState<SourceGroupMode>('provider');
  const [hoveredSliceKey, setHoveredSliceKey] = useState<string | null>(null);

  // Per-chapter derived statistics from live Firestore records
  const chapterStats = useMemo<ChapterStat[]>(() => {
    return chapters.map((ch) => {
      const chPages = pages.filter((p) => p.chapterId === ch.id);
      const draftedPages = chPages.length;
      const footnotesCount = chPages.reduce((sum, p) => sum + (p.footnotes?.length || 0), 0);
      const citedPages = chPages.filter((p) => (p.footnotes?.length || 0) > 0).length;

      const citationPercentage =
        draftedPages > 0 ? Math.round((citedPages / draftedPages) * 100) : 0;

      const linguisticQuality =
        draftedPages > 0
          ? Math.round(
              chPages.reduce((sum, p) => sum + estimateStructuralLinguisticScore(p), 0) /
                draftedPages
            )
          : 0;

      const humanityIndex =
        draftedPages > 0
          ? Math.round(
              chPages.reduce((sum, p) => sum + (p.humanityScore ?? 92), 0) / draftedPages
            )
          : 0;

      const auditedPagesCount = chPages.filter(
        (p) => typeof p.linguisticScore === 'number' || p.citationAuditStatus === 'verified'
      ).length;

      return {
        chapter: ch,
        draftedPages,
        footnotesCount,
        citationPercentage,
        linguisticQuality,
        humanityIndex,
        auditedPagesCount,
        firstPageId: chPages[0]?.id,
      };
    });
  }, [chapters, pages]);

  // Overall KPI metrics
  const kpis = useMemo(() => {
    const totalPages = pages.length;
    const totalFootnotes = pages.reduce((acc, p) => acc + (p.footnotes?.length || 0), 0);
    const citedPages = pages.filter((p) => (p.footnotes?.length || 0) > 0).length;
    const overallCitationPct = totalPages > 0 ? Math.round((citedPages / totalPages) * 100) : 0;

    const avgLinguistic =
      totalPages > 0
        ? Math.round(
            pages.reduce((acc, p) => acc + estimateStructuralLinguisticScore(p), 0) / totalPages
          )
        : 0;

    const avgHumanity =
      totalPages > 0
        ? Math.round(pages.reduce((acc, p) => acc + (p.humanityScore ?? 92), 0) / totalPages)
        : 0;

    const uniqueProviders = new Set(sources.map((s) => s.databaseProvider)).size;
    const totalWordsWritten = pages.reduce(
      (acc, p) =>
        acc +
        (typeof p.wordCount === 'number' && p.wordCount > 0
          ? p.wordCount
          : (p.content || '').trim().split(/\s+/).filter(Boolean).length),
      0
    );

    return {
      totalPages,
      totalWordsWritten,
      totalFootnotes,
      overallCitationPct,
      avgLinguistic,
      avgHumanity,
      uniqueProviders,
    };
  }, [pages, sources]);

  // Source Distribution Breakdown + Usage Count in Footnotes
  const sourceDistribution = useMemo(() => {
    const usageCountBySourceId = new Map<string, number>();
    for (const p of pages) {
      for (const fn of p.footnotes || []) {
        if (fn.sourceId) {
          usageCountBySourceId.set(fn.sourceId, (usageCountBySourceId.get(fn.sourceId) || 0) + 1);
        }
      }
    }

    const originLabels: Record<string, string> = {
      uploaded_file: 'ملفات مرفوعة (PDF / DOCX)',
      academic_search: 'محرك البحث الأكاديمي',
      url_import: 'روابط موثقة مباشرة',
    };

    const groups = new Map<string, { label: string; count: number; citationsUsed: number }>();
    for (const src of sources) {
      const key =
        sourceGroupMode === 'origin'
          ? src.originType
          : src.databaseProvider || 'مصدر أكاديمي';
      const label =
        sourceGroupMode === 'origin'
          ? originLabels[src.originType] || src.originType
          : src.databaseProvider || 'مصدر أكاديمي';

      const prev = groups.get(key) || { label, count: 0, citationsUsed: 0 };
      prev.count += 1;
      prev.citationsUsed += usageCountBySourceId.get(src.id) || 0;
      groups.set(key, prev);
    }

    const total = sources.length || 1;
    return Array.from(groups.entries())
      .map(([key, val], idx) => ({
        key,
        label: val.label,
        count: val.count,
        citationsUsed: val.citationsUsed,
        percentage: Math.round((val.count / total) * 100),
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      }))
      .sort((a, b) => b.count - a.count);
  }, [sources, pages, sourceGroupMode]);

  // Donut Chart Arc Geometry
  const donutSegments = useMemo(() => {
    const total = sources.length;
    if (total === 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let accumulated = 0;

    return sourceDistribution.map((item) => {
      const fraction = item.count / total;
      const strokeLength = fraction * circumference;
      const dashOffset = -accumulated;
      accumulated += strokeLength;
      return {
        ...item,
        radius,
        circumference,
        strokeLength,
        dashOffset,
      };
    });
  }, [sourceDistribution, sources.length]);

  const activeHoveredChapter =
    chapterStats.find((c) => c.chapter.id === hoveredChapterId) ||
    chapterStats.find((c) => c.draftedPages > 0) ||
    chapterStats[0] ||
    null;

  const activeHoveredSlice =
    sourceDistribution.find((s) => s.key === hoveredSliceKey) || sourceDistribution[0] || null;

  const sourceBalance = useMemo(() => computeSourceBalance(sources), [sources]);
  const arabicDiversity = useMemo(() => computeArabicDiversityStats(sources), [sources]);
  const sourcePageLocations = useMemo(
    () => getSourcePageLocations(pages, sources),
    [pages, sources]
  );
  const citationRules = useMemo(
    () => validateManuscriptCitationRules(pages, sources),
    [pages, sources]
  );
  const citationMonitor = useMemo(
    () => analyzeManuscriptCitationMonitor(pages, sources, undefined, MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT),
    [pages, sources]
  );
  const continuitySummary = useMemo(
    () => summarizeManuscriptLogicalContinuity(chapters, pages, undefined, project.title),
    [chapters, pages, project.title]
  );
  const consistencyReport = useMemo(
    () => analyzeLogicalConsistency(chapters, pages, undefined, project.title),
    [chapters, pages, project.title]
  );
  const usedInPagesCount = useMemo(
    () => Array.from(sourcePageLocations.values()).filter((locs) => locs.length > 0).length,
    [sourcePageLocations]
  );
  const narrativeFlowSummary = useMemo(
    () =>
      analyzeNarrativeFlow({
        project,
        chapters,
        pages,
        scope: 'chapters',
        aiReport: narrativeFlowAiReport,
      }),
    [project, chapters, pages, narrativeFlowAiReport]
  );

  if (chapters.length === 0) {
    return (
      <div className="space-y-6">
        <WritingProgressCharts
          project={project}
          chapters={chapters}
          pages={pages}
          sources={sources}
          onStartWriting={onReturnToEditor}
        />

        <ResearchFlowIndexChart
          project={project}
          pages={pages}
          sources={sources}
          chapterVersions={chapterVersions}
          onStartWriting={onReturnToEditor}
        />

        <div id="narrative-flow-analyzer">
          <NarrativeFlowAnalyzer
            project={project}
            chapters={chapters}
            pages={pages}
            aiReport={narrativeFlowAiReport}
            onSaveAiReport={onSaveNarrativeFlowAiReport}
            onJumpToPage={onJumpToChapter}
            onInsertTransitionBridge={onInsertNarrativeBridgeParagraph}
          />
        </div>

        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-4">
          <BarChart3 className="w-10 h-10 text-stone-300 mx-auto" />
          <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
            لوحة التحليلات والمؤشرات الأكاديمية
          </h2>
          <p className="text-sm text-stone-600 max-w-lg mx-auto leading-relaxed">
            لعرض نسبة الاقتباس ومؤشر جودة اللغة الأكاديمية لكل فصل دراسي، ابدأ بتوليد هيكل الفصول للكتاب ({toArabicIndic(project.targetPages)} صفحة) أو أضف الفصل الأول.
          </p>
          <button
            type="button"
            onClick={onGenerateBlueprint}
            disabled={blueprintLoading}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Layers className="w-4 h-4" />
            <span>{blueprintLoading ? 'جارٍ تخطيط الفصول...' : `توليد خطة ${toArabicIndic(project.targetPages)} صفحة`}</span>
          </button>
        </div>

        <EgyptianCitationGuide
          project={project}
          sources={sources}
          onUpdateCitationStyle={onUpdateCitationStyle}
          updatingStyle={updatingStyle}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Dashboard Quick Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-stone-200 rounded-md px-5 py-3">
        <div className="flex items-center gap-2 text-xs text-stone-600">
          <BarChart3 className="w-4 h-4 text-[#1E3A8A]" />
          <span className="font-bold text-[#1C1917]">لوحة المؤشرات التحليلية ودليل التوثيق الجامعي</span>
          <span aria-hidden="true" className="text-stone-300">
            ·
          </span>
          <span className="tabular-nums">
            {toArabicIndic(chapters.length)} فصول · {toArabicIndic(pages.length)} صفحة
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              document
                .getElementById('narrative-flow-analyzer')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap border ${
              narrativeFlowSummary.abruptJumpsCount > 0
                ? 'text-[#9A3412] bg-red-50/70 border-red-200 hover:bg-red-100/70'
                : 'text-[#1E3A8A] bg-[#FBF9F5] border-[#1E3A8A]/30 hover:bg-[#1E3A8A]/10'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>
              {narrativeFlowSummary.abruptJumpsCount > 0
                ? `تنبيه تدفق السرد (${toArabicIndic(narrativeFlowSummary.abruptJumpsCount)} انتقال مفاجئ)`
                : `تدفق السرد (${toArabicIndic(narrativeFlowSummary.coherenceScore)}٪)`}
            </span>
          </button>
          {onOpenConsistencyMonitor && (
            <button
              type="button"
              onClick={onOpenConsistencyMonitor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/30 rounded hover:bg-[#78350F]/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>
                مراقب الاتساق المنطقي ({toArabicIndic(consistencyReport.overallConsistencyScore)}٪)
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              document
                .getElementById('egyptian-citation-guide')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded hover:bg-[#1E3A8A]/10 transition-colors cursor-pointer whitespace-nowrap"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>دليل توثيق المراجع (معايير الجامعات المصرية)</span>
          </button>
        </div>
      </div>

      {/* Visual Writing Progress Dashboard (Weekly Velocity + 250-Page Circular Progress) */}
      <WritingProgressCharts
        project={project}
        chapters={chapters}
        pages={pages}
        sources={sources}
        onStartWriting={onReturnToEditor}
      />

      {/* Research Flow Index (D3 Historical Evolution of Content Volume & Added References) */}
      <ResearchFlowIndexChart
        project={project}
        pages={pages}
        sources={sources}
        chapterVersions={chapterVersions}
        onStartWriting={onReturnToEditor}
      />

      {/* Narrative Flow & Semantic Transition Analyzer (D3 Across-Chapter Semantic Distance) */}
      <div id="narrative-flow-analyzer">
        <NarrativeFlowAnalyzer
          project={project}
          chapters={chapters}
          pages={pages}
          aiReport={narrativeFlowAiReport}
          onSaveAiReport={onSaveNarrativeFlowAiReport}
          onJumpToPage={onJumpToChapter}
          onInsertTransitionBridge={onInsertNarrativeBridgeParagraph}
        />
      </div>

      {/* Knowledge Coverage Map (D3 Per-Chapter Academic Standards & Gap Alerts) */}
      <KnowledgeCoverageMapView
        project={project}
        chapters={chapters}
        pages={pages}
        sources={sources}
        onJumpToPage={onJumpToChapter}
        onOpenRecommender={onOpenRecommender}
      />

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-md divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200">
        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>إجمالي الكلمات المنجزة والتوثيق</span>
            <FileCheck2 className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(kpis.totalWordsWritten)}{' '}
            <span className="text-sm font-medium text-stone-500">كلمة</span>
          </div>
          <p className="text-xs text-stone-500 tabular-nums">
            {toArabicIndic(kpis.totalPages)} صفحة · {toArabicIndic(kpis.totalFootnotes)} حاشية · تغطية {toArabicIndic(kpis.overallCitationPct)}٪
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>توزيع المصادر والمراجع</span>
            <BookOpen className="w-4 h-4 text-[#78350F]" />
          </div>
          <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(sources.length)}
          </div>
          <p className="text-xs text-stone-500 tabular-nums">
            موزعة على {toArabicIndic(kpis.uniqueProviders)} قواعد ومصادر علمية
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>مؤشر جودة اللغة الأكاديمية</span>
            <Languages className="w-4 h-4 text-[#14532D]" />
          </div>
          <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(kpis.avgLinguistic)} <span className="text-base font-normal text-stone-400">/ ١٠٠</span>
          </div>
          <p className="text-xs text-stone-500">
            {kpis.avgLinguistic >= 85
              ? 'مستوى لغوي رصين'
              : kpis.avgLinguistic > 0
                ? 'قابل للتحسين الأسلوبي'
                : 'بانتظار تأليف الصفحات'}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>مؤشر الأصالة البشرية</span>
            <Fingerprint className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-3xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(kpis.avgHumanity)} <span className="text-base font-normal text-stone-400">/ ١٠٠</span>
          </div>
          <p className="text-xs text-stone-500">
            قياس التنوع الأسلوبي وخلو القوالب الآلية
          </p>
        </div>
      </div>

      {/* Reference Balance (60% Arabic / 40% Foreign + Diversity) & Per-Page / Zero-Sharing Compliance Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#1C1917]">
              توازن قاعدة المراجع (٦٠٪ عربية متنوعة / ٤٠٪ أجنبية)
            </span>
            <span
              className={
                sourceBalance.isBalanced && arabicDiversity.isDiverse
                  ? 'text-emerald-800 font-semibold'
                  : 'text-[#78350F] font-semibold'
              }
            >
              {sourceBalance.total === 0
                ? 'لا توجد مراجع'
                : sourceBalance.isBalanced && arabicDiversity.isDiverse
                  ? 'نسبة وتنوع مطابق للمعيار'
                  : `توصية: +${toArabicIndic(sourceBalance.neededArabicToBalance)} عربية / +${toArabicIndic(sourceBalance.neededForeignToBalance)} أجنبية`}
            </span>
          </div>
          <div className="h-2.5 w-full bg-stone-100 rounded-sm overflow-hidden flex">
            <div className="h-full bg-[#1E3A8A]" style={{ width: `${sourceBalance.arabicPct}%` }} />
            <div className="h-full bg-[#78350F]" style={{ width: `${sourceBalance.foreignPct}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 tabular-nums">
            <span>
              المراجع العربية: <strong className="text-[#1E3A8A]">{toArabicIndic(sourceBalance.arabicCount)}</strong> ({toArabicIndic(sourceBalance.arabicPct)}٪) ·{' '}
              <strong className="text-[#1E3A8A]">{toArabicIndic(arabicDiversity.distinctPlacesCount)}</strong> أماكن نشر ·{' '}
              <strong className="text-[#78350F]">{toArabicIndic(arabicDiversity.egyptianScholarsCount)}</strong> مصريون
            </span>
            <span>
              المراجع الأجنبية: <strong className="text-[#78350F]">{toArabicIndic(sourceBalance.foreignCount)}</strong> ({toArabicIndic(sourceBalance.foreignPct)}٪)
            </span>
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-md p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#1C1917]">
              انضباط التوثيق (≤ {toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع/صفحة · مراقب التكرار &gt; {toArabicIndic(MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT)})
            </span>
            <span
              className={
                citationRules.isCompliant && citationMonitor.overusedAlerts.length === 0
                  ? 'text-emerald-800 font-semibold'
                  : 'text-red-700 font-semibold'
              }
            >
              {citationMonitor.overusedAlerts.length > 0
                ? `${toArabicIndic(citationMonitor.overusedAlerts.length)} مرجع مكرر (> ٣ مرات)`
                : citationRules.isCompliant
                  ? 'ملتزم بنسبة ١٠٠٪'
                  : `${toArabicIndic(citationRules.overThreePages.length + citationRules.sharedSources.length)} مخالفات مرصودة`}
            </span>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed tabular-nums">
            استُخدم <strong className="text-stone-900">{toArabicIndic(usedInPagesCount)}</strong> مرجعاً حصرياً في صفحات مفردة، وبقي{' '}
            <strong className="text-[#1E3A8A]">{toArabicIndic(Math.max(0, sources.length - usedInPagesCount))}</strong> مرجعاً متاحاً لباقي صفحات البحث دون تكرار.
          </p>
          {citationMonitor.overusedAlerts.length > 0 && (
            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78350F] border-t border-stone-100">
              <span className="truncate">
                تنبيه التنوع: «{citationMonitor.overusedAlerts[0].title}» مقتبس{' '}
                <strong className="tabular-nums">
                  {toArabicIndic(citationMonitor.overusedAlerts[0].citationCount)}
                </strong>{' '}
                مرات.
              </span>
              {citationMonitor.overusedAlerts[0].occurrences[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const occ = citationMonitor.overusedAlerts[0].occurrences[0];
                    onJumpToChapter(occ.chapterId, occ.pageId);
                  }}
                  className="font-semibold text-[#1E3A8A] hover:underline cursor-pointer shrink-0"
                >
                  معالجة واقتراح البدائل ←
                </button>
              )}
            </div>
          )}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-stone-100">
            <span className="text-stone-600 tabular-nums">
              مراقب الاتساق المنطقي:{' '}
              <strong
                className={
                  consistencyReport.thesisConflictsCount > 0
                    ? 'text-red-700'
                    : consistencyReport.alerts.length > 0 || continuitySummary.totalOverlaps > 0
                      ? 'text-[#78350F]'
                      : 'text-emerald-800'
                }
              >
                {consistencyReport.thesisConflictsCount > 0
                  ? `${toArabicIndic(consistencyReport.thesisConflictsCount)} تضارب أطروحات · ${toArabicIndic(consistencyReport.unjustifiedRepetitionsCount)} تكرار (${toArabicIndic(consistencyReport.overallConsistencyScore)}٪)`
                  : consistencyReport.alerts.length > 0
                    ? `${toArabicIndic(consistencyReport.alerts.length)} ملاحظات اتساق (${toArabicIndic(consistencyReport.overallConsistencyScore)}٪)`
                    : continuitySummary.totalOverlaps > 0
                      ? `${toArabicIndic(continuitySummary.totalOverlaps)} تداخل مفاهيمي (${toArabicIndic(continuitySummary.overallContinuityScore)}٪)`
                      : `أطروحات متسقة دون تضارب (${toArabicIndic(consistencyReport.overallConsistencyScore)}٪)`}
              </strong>
            </span>
            {onOpenConsistencyMonitor ? (
              <button
                type="button"
                onClick={onOpenConsistencyMonitor}
                className="font-semibold text-[#1E3A8A] hover:underline cursor-pointer shrink-0"
              >
                فتح مراقب الاتساق المنطقي ←
              </button>
            ) : (
              continuitySummary.chaptersWithOverlap[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const chOverlap = continuitySummary.chaptersWithOverlap[0];
                    onJumpToChapter(chOverlap.chapterId, chOverlap.firstTargetPageId);
                  }}
                  className="font-semibold text-[#1E3A8A] hover:underline cursor-pointer shrink-0"
                >
                  مراجعة {continuitySummary.chaptersWithOverlap[0].chapterTitle} ←
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Main Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Interactive Grouped Column Chart: Per-Chapter Citation % & Academic Language Index */}
        <section className="lg:col-span-8 bg-white border border-stone-200 rounded-md p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#1C1917]">
                تحليل الفصول: نسبة الاقتباس وجودة اللغة الأكاديمية
              </h2>
              <p className="text-xs text-stone-500">
                مرّر المؤشر فوق أي عمود لعرض تفاصيل الفصل، أو انقر للانتقال الفوري لتحرير صفحاته.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 bg-[#EBE6DF]/60 p-1 rounded-md w-fit">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'citation', label: 'نسبة الاقتباس' },
                { id: 'linguistic', label: 'جودة اللغة' },
                { id: 'humanity', label: 'الأصالة البشرية' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMetricFilter(tab.id as ChartMetricFilter)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    metricFilter === tab.id
                      ? 'bg-white text-[#1C1917] shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive SVG Chart */}
          <div className="overflow-x-auto">
            <div className="min-w-[540px]">
              <svg
                viewBox={`0 0 ${Math.max(560, chapterStats.length * 64 + 60)} 250`}
                className="w-full h-60 select-none"
                role="img"
                aria-label="رسم بياني تفاعلي لنسبة الاقتباس ومؤشر جودة اللغة الأكاديمية لكل فصل"
              >
                {/* Horizontal Gridlines & Y-Axis Labels */}
                {[0, 25, 50, 75, 100].map((tick) => {
                  const y = 205 - (tick / 100) * 175;
                  return (
                    <g key={tick}>
                      <line
                        x1="44"
                        x2={Math.max(550, chapterStats.length * 64 + 50)}
                        y1={y}
                        y2={y}
                        stroke="#E7E5E4"
                        strokeDasharray={tick === 0 ? undefined : '3 3'}
                      />
                      <text
                        x="36"
                        y={y + 4}
                        textAnchor="end"
                        className="fill-stone-400 text-[10px] tabular-nums"
                      >
                        {toArabicIndic(tick)}
                      </text>
                    </g>
                  );
                })}

                {/* Chapter Bar Groups */}
                {chapterStats.map((stat, idx) => {
                  const groupX = 56 + idx * 64;
                  const isHovered = hoveredChapterId === stat.chapter.id;

                  const bars: Array<{ key: string; value: number; color: string; label: string }> = [];
                  if (metricFilter === 'all' || metricFilter === 'citation') {
                    bars.push({
                      key: 'citation',
                      value: stat.citationPercentage,
                      color: '#1E3A8A',
                      label: 'الاقتباس',
                    });
                  }
                  if (metricFilter === 'all' || metricFilter === 'linguistic') {
                    bars.push({
                      key: 'linguistic',
                      value: stat.linguisticQuality,
                      color: '#78350F',
                      label: 'جودة اللغة',
                    });
                  }
                  if (metricFilter === 'humanity') {
                    bars.push({
                      key: 'humanity',
                      value: stat.humanityIndex,
                      color: '#14532D',
                      label: 'الأصالة البشرية',
                    });
                  }

                  const barWidth = bars.length === 1 ? 26 : 16;
                  const gap = 4;
                  const totalGroupWidth = bars.length * barWidth + (bars.length - 1) * gap;
                  const startX = groupX + (44 - totalGroupWidth) / 2;

                  return (
                    <g
                      key={stat.chapter.id}
                      onMouseEnter={() => setHoveredChapterId(stat.chapter.id)}
                      onClick={() => onJumpToChapter(stat.chapter.id, stat.firstPageId)}
                      className="cursor-pointer"
                    >
                      {/* Hover Column Backdrop */}
                      <rect
                        x={groupX - 4}
                        y={22}
                        width={52}
                        height={186}
                        rx={4}
                        fill={isHovered ? '#F5F2EB' : 'transparent'}
                      />

                      {bars.map((bar, bIdx) => {
                        const barHeight = Math.max(bar.value > 0 ? 4 : 2, (bar.value / 100) * 175);
                        const x = startX + bIdx * (barWidth + gap);
                        const y = 205 - barHeight;
                        return (
                          <rect
                            key={bar.key}
                            x={x}
                            y={y}
                            width={barWidth}
                            height={barHeight}
                            rx={2}
                            fill={bar.value > 0 ? bar.color : '#E7E5E4'}
                            opacity={isHovered || !hoveredChapterId ? 1 : 0.72}
                          />
                        );
                      })}

                      {/* X-Axis Chapter Label */}
                      <text
                        x={groupX + 22}
                        y={226}
                        textAnchor="middle"
                        className={`text-[11px] tabular-nums ${
                          isHovered ? 'fill-[#1E3A8A] font-bold' : 'fill-stone-600'
                        }`}
                      >
                        ف{toArabicIndic(stat.chapter.orderIndex)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Interactive Legend + Active Hovered Chapter Readout */}
          <div className="pt-3 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-stone-600">
              {(metricFilter === 'all' || metricFilter === 'citation') && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#1E3A8A] inline-block" />
                  <span>نسبة الاقتباس (٪)</span>
                </span>
              )}
              {(metricFilter === 'all' || metricFilter === 'linguistic') && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#78350F] inline-block" />
                  <span>جودة اللغة الأكاديمية</span>
                </span>
              )}
              {metricFilter === 'humanity' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#14532D] inline-block" />
                  <span>الأصالة البشرية</span>
                </span>
              )}
            </div>

            {activeHoveredChapter && (
              <div className="text-xs text-stone-700 bg-[#FBF9F5] border border-stone-200 rounded px-3 py-1.5 flex flex-wrap items-center gap-2">
                <span className="font-bold text-[#1C1917] truncate max-w-[200px]">
                  {activeHoveredChapter.chapter.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  اقتباس {toArabicIndic(activeHoveredChapter.citationPercentage)}٪
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  لغة {toArabicIndic(activeHoveredChapter.linguisticQuality)}/١٠٠
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {toArabicIndic(activeHoveredChapter.draftedPages)} /{' '}
                  {toArabicIndic(activeHoveredChapter.chapter.targetPages)} ص
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Interactive Source Distribution Donut Chart */}
        <section className="lg:col-span-4 bg-white border border-stone-200 rounded-md p-6 flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-4">
            <h2 className="text-base font-bold text-[#1C1917]">توزيع المصادر العلمية</h2>
            <div className="flex items-center gap-1 bg-[#EBE6DF]/60 p-0.5 rounded text-[11px]">
              <button
                type="button"
                onClick={() => setSourceGroupMode('provider')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  sourceGroupMode === 'provider'
                    ? 'bg-white text-[#1C1917] font-semibold'
                    : 'text-stone-600'
                }`}
              >
                القواعد
              </button>
              <button
                type="button"
                onClick={() => setSourceGroupMode('origin')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  sourceGroupMode === 'origin'
                    ? 'bg-white text-[#1C1917] font-semibold'
                    : 'text-stone-600'
                }`}
              >
                المنشأ
              </button>
            </div>
          </div>

          {sources.length === 0 ? (
            <div className="py-12 text-center text-xs text-stone-500 leading-relaxed">
              لا توجد مصادر مربوطة بالمشروع بعد. أضف مراجع من محرك البحث الأكاديمي أو ارفع ملفات PDF/DOCX لعرض توزيع المصادر.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center py-2">
                <div className="relative w-40 h-40">
                  <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                    <circle
                      cx="70"
                      cy="70"
                      r="56"
                      fill="none"
                      stroke="#F5F5F4"
                      strokeWidth="18"
                    />
                    {donutSegments.map((seg) => {
                      const isActive = activeHoveredSlice?.key === seg.key;
                      return (
                        <circle
                          key={seg.key}
                          cx="70"
                          cy="70"
                          r={seg.radius}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={isActive ? 22 : 18}
                          strokeDasharray={`${seg.strokeLength} ${seg.circumference}`}
                          strokeDashoffset={seg.dashOffset}
                          onMouseEnter={() => setHoveredSliceKey(seg.key)}
                          className="transition-all duration-150 cursor-pointer"
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
                    <span className="text-xl font-bold text-[#1C1917] tabular-nums">
                      {activeHoveredSlice
                        ? `${toArabicIndic(activeHoveredSlice.percentage)}٪`
                        : toArabicIndic(sources.length)}
                    </span>
                    <span className="text-[11px] text-stone-500 truncate max-w-[90px]">
                      {activeHoveredSlice ? activeHoveredSlice.label : 'إجمالي المصادر'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-stone-100 pt-3 max-h-52 overflow-y-auto">
                {sourceDistribution.map((item) => (
                  <div
                    key={item.key}
                    onMouseEnter={() => setHoveredSliceKey(item.key)}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs transition-colors cursor-pointer ${
                      activeHoveredSlice?.key === item.key ? 'bg-[#FBF9F5]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-stone-800 truncate">{item.label}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums text-stone-600">
                      <span>{toArabicIndic(item.count)} مرجع</span>
                      <span className="text-stone-400">·</span>
                      <span>{toArabicIndic(item.citationsUsed)} حاشية</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {/* High-Density Chapter Analytics Breakdown Table */}
      <section className="bg-white border border-stone-200 rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#1C1917]">
            مصفوفة مؤشرات الجودة والتوثيق لكل فصل
          </h2>
          <span className="text-xs text-stone-500 tabular-nums">
            {toArabicIndic(chapters.length)} فصول مسجلة
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-sm">
            <thead>
              <tr className="bg-[#FBF9F5] border-b border-stone-200 text-xs font-semibold text-stone-600">
                <th className="py-3 px-4">الفصل</th>
                <th className="py-3 px-4">الإنجاز (صفحة)</th>
                <th className="py-3 px-4">الحواشي</th>
                <th className="py-3 px-4">نسبة الاقتباس</th>
                <th className="py-3 px-4">مؤشر جودة اللغة</th>
                <th className="py-3 px-4">التصنيف الأكاديمي</th>
                <th className="py-3 px-4 text-left">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {chapterStats.map((stat) => {
                const progressPct = Math.min(
                  100,
                  Math.round((stat.draftedPages / Math.max(1, stat.chapter.targetPages)) * 100)
                );
                const qualityLabel =
                  stat.draftedPages === 0
                    ? 'غير مؤلف بعد'
                    : stat.linguisticQuality >= 88
                      ? 'رصانة عالية'
                      : stat.linguisticQuality >= 75
                        ? 'مقبول أكاديمياً'
                        : 'يحتاج مراجعة لغوية';
                const qualityTextClass =
                  stat.draftedPages === 0
                    ? 'text-stone-400'
                    : stat.linguisticQuality >= 88
                      ? 'text-emerald-800'
                      : stat.linguisticQuality >= 75
                        ? 'text-amber-800'
                        : 'text-red-700';

                return (
                  <tr key={stat.chapter.id} className="hover:bg-[#FBF9F5]/70 transition-colors">
                    <td className="py-3 px-4 font-medium text-[#1C1917] max-w-[280px] truncate">
                      <span className="text-[#1E3A8A] font-bold ml-1.5 tabular-nums">
                        {toArabicIndic(stat.chapter.orderIndex)}.
                      </span>
                      {stat.chapter.title}
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-stone-700 w-16">
                          {toArabicIndic(stat.draftedPages)} / {toArabicIndic(stat.chapter.targetPages)}
                        </span>
                        <div className="w-20 h-1.5 bg-stone-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#1E3A8A]"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-stone-700">
                      {toArabicIndic(stat.footnotesCount)}
                    </td>
                    <td className="py-3 px-4 tabular-nums font-semibold text-[#1E3A8A]">
                      {toArabicIndic(stat.citationPercentage)}٪
                    </td>
                    <td className="py-3 px-4 tabular-nums font-semibold text-[#78350F]">
                      {stat.draftedPages > 0 ? `${toArabicIndic(stat.linguisticQuality)} / ١٠٠` : '—'}
                    </td>
                    <td className={`py-3 px-4 text-xs font-semibold ${qualityTextClass}`}>
                      {qualityLabel}
                    </td>
                    <td className="py-3 px-4 text-left">
                      <button
                        type="button"
                        onClick={() => onJumpToChapter(stat.chapter.id, stat.firstPageId)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <span>فتح الفصل</span>
                        <ArrowUpLeft className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Egyptian Universities Citation Alignment Guide */}
      <EgyptianCitationGuide
        project={project}
        sources={sources}
        onUpdateCitationStyle={onUpdateCitationStyle}
        updatingStyle={updatingStyle}
      />
    </div>
  );
};
