import type { AcademicSource, Chapter, ManuscriptPage } from '../types/academic';

export interface WeeklyProgressBucket {
  weekIndex: number;
  weekStartIso: string;
  weekEndIso: string;
  shortLabel: string;
  rangeLabel: string;
  isCurrentWeek: boolean;
  pagesCreated: number;
  pagesTouched: number;
  wordsWritten: number;
  cumulativePages: number;
}

export interface GoalDonutSegment {
  key: 'verified' | 'draft_pending' | 'remaining';
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface WritingProgressSummary {
  goalPages: number;
  completedPages: number;
  verifiedPages: number;
  draftPendingPages: number;
  remainingPages: number;
  goalCompletionPct: number;
  totalWords: number;
  avgWordsPerPage: number;
  plannedChapterPages: number;
  pagesThisWeek: number;
  pagesLastWeek: number;
  weeklyDelta: number;
  weeklyAveragePages: number;
  bestWeekPages: number;
  bestWeekLabel: string;
  estimatedWeeksToGoal: number | null;
  weeklyBuckets: WeeklyProgressBucket[];
  goalSegments: GoalDonutSegment[];
  milestones: Array<{ target: number; reached: boolean; pct: number }>;
  totalSourcesCount: number;
  chaptersCompletedCount: number;
}

/**
 * Safely parses Firestore Timestamp, { seconds }, ISO string, numeric epoch, or Date.
 */
export function resolveFirestoreDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === 'number') {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'string') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'object') {
    const obj = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number') {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
}

function countWordsFallback(text: string): number {
  const clean = (text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

/**
 * Computes local start-of-week aligned to Saturday (Arabic academic week start).
 */
function getArabicWeekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // getDay(): 0=Sun..6=Sat -> shift so Saturday = 0
  const daysSinceSaturday = (d.getDay() + 1) % 7;
  d.setDate(d.getDate() - daysSinceSaturday);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatArabicShortDate(date: Date): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
    }).format(date);
  } catch {
    return `${date.getDate()}/${date.getMonth() + 1}`;
  }
}

export function computeWritingProgressMetrics(
  pages: ManuscriptPage[],
  chapters: Chapter[],
  sources: AcademicSource[],
  goalPages = 250,
  weeksWindow = 8,
  referenceNow: Date = new Date()
): WritingProgressSummary {
  const safeGoal = Math.max(1, Math.round(goalPages));
  const safeWindow = Math.max(4, Math.min(24, Math.round(weeksWindow)));

  const completedPages = pages.length;
  const verifiedPages = pages.filter((p) => p.citationAuditStatus === 'verified').length;
  const draftPendingPages = Math.max(0, completedPages - verifiedPages);
  const remainingPages = Math.max(0, safeGoal - completedPages);
  const goalCompletionPct = Math.min(
    100,
    Math.round((completedPages / safeGoal) * 1000) / 10
  );

  const totalWords = pages.reduce(
    (sum, p) => sum + (p.wordCount || countWordsFallback(p.content)),
    0
  );
  const avgWordsPerPage = completedPages > 0 ? Math.round(totalWords / completedPages) : 0;
  const plannedChapterPages = chapters.reduce((sum, ch) => sum + (ch.targetPages || 0), 0);

  // Build week slots [oldest ... currentWeek]
  const currentWeekStart = getArabicWeekStart(referenceNow);
  const weekBuckets: WeeklyProgressBucket[] = [];
  const weekIndexByStartMs = new Map<number, number>();

  for (let i = safeWindow - 1; i >= 0; i--) {
    const start = new Date(currentWeekStart);
    start.setDate(start.getDate() - i * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);

    const isCurrent = i === 0;
    const shortLabel = isCurrent
      ? 'الأسبوع الحالي'
      : i === 1
        ? 'الأسبوع الماضي'
        : formatArabicShortDate(start);

    const bucket: WeeklyProgressBucket = {
      weekIndex: weekBuckets.length,
      weekStartIso: start.toISOString(),
      weekEndIso: end.toISOString(),
      shortLabel,
      rangeLabel: `${formatArabicShortDate(start)} – ${formatArabicShortDate(end)}`,
      isCurrentWeek: isCurrent,
      pagesCreated: 0,
      pagesTouched: 0,
      wordsWritten: 0,
      cumulativePages: 0,
    };
    weekIndexByStartMs.set(start.getTime(), bucket.weekIndex);
    weekBuckets.push(bucket);
  }

  let pagesPriorToWindow = 0;
  const earliestWindowMs = new Date(weekBuckets[0].weekStartIso).getTime();

  for (const page of pages) {
    const createdDate =
      resolveFirestoreDate(page.createdAt) ||
      resolveFirestoreDate(page.updatedAt) ||
      referenceNow;
    const updatedDate = resolveFirestoreDate(page.updatedAt) || createdDate;
    const words = page.wordCount || countWordsFallback(page.content);

    const createdWeekStartMs = getArabicWeekStart(createdDate).getTime();
    const createdIdx = weekIndexByStartMs.get(createdWeekStartMs);

    if (createdIdx !== undefined) {
      weekBuckets[createdIdx].pagesCreated += 1;
      weekBuckets[createdIdx].wordsWritten += words;
    } else if (createdWeekStartMs < earliestWindowMs) {
      pagesPriorToWindow += 1;
    } else {
      // Edge case: date slightly ahead of local clock -> place in current week
      const lastIdx = weekBuckets.length - 1;
      weekBuckets[lastIdx].pagesCreated += 1;
      weekBuckets[lastIdx].wordsWritten += words;
    }

    const updatedWeekStartMs = getArabicWeekStart(updatedDate).getTime();
    const updatedIdx = weekIndexByStartMs.get(updatedWeekStartMs);
    if (updatedIdx !== undefined) {
      weekBuckets[updatedIdx].pagesTouched += 1;
    }
  }

  // Cumulative curve across window
  let runningTotal = pagesPriorToWindow;
  for (const b of weekBuckets) {
    runningTotal += b.pagesCreated;
    b.cumulativePages = runningTotal;
  }

  const pagesThisWeek = weekBuckets[weekBuckets.length - 1]?.pagesCreated ?? 0;
  const pagesLastWeek = weekBuckets[weekBuckets.length - 2]?.pagesCreated ?? 0;
  const weeklyDelta = pagesThisWeek - pagesLastWeek;

  const activeBuckets = weekBuckets.filter((b) => b.pagesCreated > 0);
  const firstActiveIdx = weekBuckets.findIndex((b) => b.pagesCreated > 0);
  const spanWeeks = firstActiveIdx === -1 ? 0 : weekBuckets.length - firstActiveIdx;
  const pagesInSpan = weekBuckets.reduce((sum, b) => sum + b.pagesCreated, 0);
  const weeklyAveragePages =
    spanWeeks > 0 ? Math.round((pagesInSpan / spanWeeks) * 10) / 10 : 0;

  let bestWeek = weekBuckets[weekBuckets.length - 1];
  for (const b of weekBuckets) {
    if (b.pagesCreated >= (bestWeek?.pagesCreated ?? 0)) {
      bestWeek = b;
    }
  }

  const estimatedWeeksToGoal =
    remainingPages === 0
      ? 0
      : weeklyAveragePages > 0
        ? Math.ceil(remainingPages / weeklyAveragePages)
        : null;

  const donutDenom = Math.max(safeGoal, completedPages, 1);
  const goalSegments: GoalDonutSegment[] = [
    {
      key: 'verified',
      label: 'صفحات منجزة وموثّقة',
      count: verifiedPages,
      percentage: Math.round((verifiedPages / donutDenom) * 1000) / 10,
      color: '#1E3A8A',
    },
    {
      key: 'draft_pending',
      label: 'صفحات مسودة / قيد التدقيق',
      count: draftPendingPages,
      percentage: Math.round((draftPendingPages / donutDenom) * 1000) / 10,
      color: '#78350F',
    },
    {
      key: 'remaining',
      label: 'المتبقي نحو الهدف',
      count: remainingPages,
      percentage: Math.round((remainingPages / donutDenom) * 1000) / 10,
      color: '#E7E5E4',
    },
  ];

  const milestoneStep = safeGoal >= 200 ? 50 : Math.max(10, Math.round(safeGoal / 5));
  const milestones: Array<{ target: number; reached: boolean; pct: number }> = [];
  for (let m = milestoneStep; m < safeGoal; m += milestoneStep) {
    if (milestones.length < 4) {
      milestones.push({
        target: m,
        reached: completedPages >= m,
        pct: Math.round((m / safeGoal) * 100),
      });
    }
  }
  milestones.push({
    target: safeGoal,
    reached: completedPages >= safeGoal,
    pct: 100,
  });

  const chaptersCompletedCount = chapters.filter((ch) => {
    const chDrafted = pages.filter((p) => p.chapterId === ch.id).length;
    return chDrafted >= Math.max(1, ch.targetPages);
  }).length;

  return {
    goalPages: safeGoal,
    completedPages,
    verifiedPages,
    draftPendingPages,
    remainingPages,
    goalCompletionPct,
    totalWords,
    avgWordsPerPage,
    plannedChapterPages,
    pagesThisWeek,
    pagesLastWeek,
    weeklyDelta,
    weeklyAveragePages,
    bestWeekPages: activeBuckets.length > 0 ? bestWeek.pagesCreated : 0,
    bestWeekLabel: activeBuckets.length > 0 ? bestWeek.rangeLabel : '—',
    estimatedWeeksToGoal,
    weeklyBuckets: weekBuckets,
    goalSegments,
    milestones,
    totalSourcesCount: sources.length,
    chaptersCompletedCount,
  };
}
