import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  CitationMonitorSummary,
  ConceptOverlapMonitorResult,
  LogicalConsistencyReport,
  ManuscriptPage,
  OverusedCitationAlert,
} from '../types/academic';
import {
  computeArabicDiversityStats,
  computeSourceBalance,
  MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT,
  toArabicIndic,
  type ArabicDiversityStats,
  type SourceBalanceStats,
} from './citations';

export type ScientificIntegrityTier = 'optimal' | 'caution' | 'alert';

export interface ScientificIntegrityMetrics {
  score: number;
  statusTier: ScientificIntegrityTier;
  statusLabel: string;
  overusedCitationsCount: number;
  nearLimitCitationsCount: number;
  overusedAlerts: OverusedCitationAlert[];
  topOverusedAlert: OverusedCitationAlert | null;
  activeChapterOverlapsCount: number;
  crossChapterOverlapsCount: number;
  thesisConflictsCount: number;
  uniqueSourcesUsed: number;
  totalCitationsAnalyzed: number;
  sourceBalance: SourceBalanceStats;
  arabicDiversity: ArabicDiversityStats;
  diversityScore: number;
  needsAttention: boolean;
  primaryAlertType: 'citations' | 'conflict' | 'overlap' | 'diversity' | null;
  immediateAlertTitle: string | null;
  immediateAlertMessage: string | null;
}

export function computeScientificIntegrityMetrics(params: {
  activeProject: AcademicProject | null;
  activeChapter?: Chapter | null;
  chapters: Chapter[];
  livePages: ManuscriptPage[];
  sources: AcademicSource[];
  citationMonitor: CitationMonitorSummary;
  conceptOverlapMonitor: ConceptOverlapMonitorResult;
  logicalConsistencyReport: LogicalConsistencyReport;
}): ScientificIntegrityMetrics {
  const {
    sources,
    citationMonitor,
    conceptOverlapMonitor,
    logicalConsistencyReport,
  } = params;

  const overusedAlerts = citationMonitor.overusedAlerts;
  const overusedCitationsCount = overusedAlerts.length;
  const nearLimitCitationsCount = citationMonitor.nearLimitSources.length;
  const topOverusedAlert = overusedAlerts[0] || null;

  const activeChapterOverlapsCount = conceptOverlapMonitor.overlaps.length;
  const crossChapterRepetitions =
    logicalConsistencyReport.unjustifiedRepetitionsCount +
    logicalConsistencyReport.conceptualDriftsCount;
  const crossChapterOverlapsCount = Math.max(
    activeChapterOverlapsCount,
    crossChapterRepetitions
  );
  const thesisConflictsCount = logicalConsistencyReport.thesisConflictsCount;

  const sourceBalance = computeSourceBalance(sources);
  const arabicDiversity = computeArabicDiversityStats(sources);

  // Compute source diversity score (0-100)
  let diversityScore = 100;
  if (sources.length > 0) {
    if (!sourceBalance.isBalanced && sources.length >= 3) {
      diversityScore -= Math.min(28, Math.round(Math.abs(sourceBalance.arabicPct - 60) * 0.7));
    }
    if (!arabicDiversity.isDiverse && arabicDiversity.arabicTotal >= 3) {
      diversityScore -= 18;
    }
    if (citationMonitor.totalCitationsAnalyzed > 0) {
      const repetitionPenalty = Math.min(40, overusedCitationsCount * 16 + nearLimitCitationsCount * 4);
      diversityScore -= repetitionPenalty;
    }
  }
  diversityScore = Math.max(0, Math.min(100, Math.round(diversityScore)));

  // Composite Scientific Integrity Index (0-100)
  let score = 100;
  score -= Math.min(42, overusedCitationsCount * 14);
  score -= Math.min(12, nearLimitCitationsCount * 4);
  score -= Math.min(30, thesisConflictsCount * 12);
  score -= Math.min(24, crossChapterOverlapsCount * 7);
  if (sources.length >= 4 && !sourceBalance.isBalanced) {
    score -= 9;
  }
  if (arabicDiversity.arabicTotal >= 3 && !arabicDiversity.isDiverse) {
    score -= 6;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  const hasCriticalIssues =
    overusedCitationsCount > 0 || thesisConflictsCount > 0 || activeChapterOverlapsCount > 0;

  let statusTier: ScientificIntegrityTier = 'optimal';
  let statusLabel = 'نزاهة علمية وتنوع رصين';
  if (score < 65 || overusedCitationsCount > 0 || thesisConflictsCount > 0) {
    statusTier = 'alert';
    statusLabel = 'تنبيه فوري: تكرار أو تعارض يتطلب معالجة';
  } else if (
    score < 88 ||
    crossChapterOverlapsCount > 0 ||
    nearLimitCitationsCount > 0 ||
    (sources.length >= 4 && !sourceBalance.isBalanced)
  ) {
    statusTier = 'caution';
    statusLabel = 'مؤشر جيد مع فرص لتعزيز التنوع والاتساق';
  }

  let primaryAlertType: ScientificIntegrityMetrics['primaryAlertType'] = null;
  let immediateAlertTitle: string | null = null;
  let immediateAlertMessage: string | null = null;

  if (overusedCitationsCount > 0 && topOverusedAlert) {
    primaryAlertType = 'citations';
    immediateAlertTitle = `تكرار مرجع أكثر من ${toArabicIndic(MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT)} مرات`;
    immediateAlertMessage = `تم الاقتباس من «${topOverusedAlert.title}» ${toArabicIndic(
      topOverusedAlert.citationCount
    )} مرات في البحث؛ يُنصح بإدراج مصادر بديلة متنوعة لتعزيز الرصانة.`;
  } else if (thesisConflictsCount > 0) {
    primaryAlertType = 'conflict';
    immediateAlertTitle = `رُصد ${toArabicIndic(thesisConflictsCount)} تضارب في الأطروحات`;
    immediateAlertMessage =
      'يوجد تباين في المواقف العلمية لنفس المفهوم بين فصلين؛ راجع مراقب الاتساق المنطقي للتوحيد.';
  } else if (crossChapterOverlapsCount > 0) {
    primaryAlertType = 'overlap';
    immediateAlertTitle = `تداخل مفاهيمي (${toArabicIndic(crossChapterOverlapsCount)} مواضع)`;
    immediateAlertMessage =
      'رُصد تقاطع في المفاهيم أو الأفكار مع فصول سابقة؛ استبدل التكرار بصياغة تحليلية متدرجة.';
  } else if (sources.length >= 4 && !sourceBalance.isBalanced) {
    primaryAlertType = 'diversity';
    immediateAlertTitle = 'توازن المصادر (٦٠٪ عربي / ٤٠٪ أجنبي)';
    immediateAlertMessage =
      sourceBalance.arabicPct < 55
        ? `نسبة المصادر العربية ${toArabicIndic(sourceBalance.arabicPct)}٪؛ أضف ${toArabicIndic(
            sourceBalance.neededArabicToBalance
          )} مراجع عربية متنوعة.`
        : `نسبة المصادر الأجنبية ${toArabicIndic(sourceBalance.foreignPct)}٪؛ أضف ${toArabicIndic(
            sourceBalance.neededForeignToBalance
          )} مراجع أجنبية محكمة.`;
  }

  return {
    score,
    statusTier,
    statusLabel,
    overusedCitationsCount,
    nearLimitCitationsCount,
    overusedAlerts,
    topOverusedAlert,
    activeChapterOverlapsCount,
    crossChapterOverlapsCount,
    thesisConflictsCount,
    uniqueSourcesUsed: citationMonitor.totalUniqueReferencesUsed,
    totalCitationsAnalyzed: citationMonitor.totalCitationsAnalyzed,
    sourceBalance,
    arabicDiversity,
    diversityScore,
    needsAttention: hasCriticalIssues || primaryAlertType !== null,
    primaryAlertType,
    immediateAlertTitle,
    immediateAlertMessage,
  };
}
