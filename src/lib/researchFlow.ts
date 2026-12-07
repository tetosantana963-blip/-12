import type {
  AcademicProject,
  AcademicSource,
  ChapterVersion,
  ManuscriptPage,
} from '../types/academic';
import { resolveFirestoreDate } from './writingProgress';

export type FlowGranularity = 'daily' | 'weekly' | 'monthly';
export type FlowTimeRange = '30d' | '90d' | 'all';

export interface ResearchFlowBucket {
  index: number;
  bucketKey: string;
  date: Date;
  endDate: Date;
  shortLabel: string;
  fullRangeLabel: string;
  wordsAdded: number;
  pagesAdded: number;
  sourcesAdded: number;
  footnotesAdded: number;
  revisionsCount: number;
  cumulativeWords: number;
  cumulativePages: number;
  cumulativeSources: number;
  cumulativeFootnotes: number;
}

export interface ResearchFlowSummary {
  granularity: FlowGranularity;
  timeRange: FlowTimeRange;
  buckets: ResearchFlowBucket[];
  totalWords: number;
  totalPages: number;
  totalSources: number;
  totalFootnotes: number;
  totalRevisions: number;
  wordsPerSource: number;
  activePeriodsCount: number;
  peakContentLabel: string;
  peakContentWords: number;
  peakSourcesLabel: string;
  peakSourcesCount: number;
  recentWordsSharePct: number;
  firstRecordDateLabel: string;
  lastRecordDateLabel: string;
}

function countWordsFallback(text: string): number {
  const clean = (text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function startOfArabicWeek(d: Date): Date {
  const day = startOfLocalDay(d);
  const daysSinceSaturday = (day.getDay() + 1) % 7;
  day.setDate(day.getDate() - daysSinceSaturday);
  return day;
}

function startOfLocalMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

function getBucketStart(d: Date, granularity: FlowGranularity): Date {
  if (granularity === 'daily') return startOfLocalDay(d);
  if (granularity === 'weekly') return startOfArabicWeek(d);
  return startOfLocalMonth(d);
}

function advanceBucketStart(start: Date, granularity: FlowGranularity): Date {
  const next = new Date(start);
  if (granularity === 'daily') {
    next.setDate(next.getDate() + 1);
  } else if (granularity === 'weekly') {
    next.setDate(next.getDate() + 7);
  } else {
    next.setMonth(next.getMonth() + 1);
  }
  return next;
}

function computeBucketEnd(start: Date, granularity: FlowGranularity): Date {
  const next = advanceBucketStart(start, granularity);
  return new Date(next.getTime() - 1);
}

function formatShortLabel(d: Date, granularity: FlowGranularity): string {
  try {
    if (granularity === 'monthly') {
      return new Intl.DateTimeFormat('ar-EG', {
        month: 'short',
        year: '2-digit',
      }).format(d);
    }
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
    }).format(d);
  } catch {
    return `${d.getDate()}/${d.getMonth() + 1}`;
  }
}

function formatFullRangeLabel(start: Date, end: Date, granularity: FlowGranularity): string {
  try {
    if (granularity === 'daily') {
      return new Intl.DateTimeFormat('ar-EG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(start);
    }
    if (granularity === 'monthly') {
      return new Intl.DateTimeFormat('ar-EG', {
        month: 'long',
        year: 'numeric',
      }).format(start);
    }
    const fmt = new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' });
    return `${fmt.format(start)} – ${fmt.format(end)}`;
  } catch {
    return `${start.toLocaleDateString()} – ${end.toLocaleDateString()}`;
  }
}

export function computeResearchFlowTimeline(params: {
  project?: AcademicProject | null;
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  chapterVersions?: ChapterVersion[];
  granularity: FlowGranularity;
  timeRange: FlowTimeRange;
  referenceNow?: Date;
}): ResearchFlowSummary {
  const {
    project,
    pages,
    sources,
    chapterVersions = [],
    granularity,
    timeRange,
    referenceNow = new Date(),
  } = params;

  const projectOrigin = resolveFirestoreDate(project?.createdAt) || referenceNow;

  // Collect timestamped domain events
  interface DatedEvent {
    date: Date;
    kind: 'page' | 'source' | 'revision';
    words: number;
    footnotes: number;
  }

  const events: DatedEvent[] = [];

  for (const p of pages) {
    const dt =
      resolveFirestoreDate(p.createdAt) ||
      resolveFirestoreDate(p.updatedAt) ||
      projectOrigin;
    events.push({
      date: dt,
      kind: 'page',
      words: p.wordCount || countWordsFallback(p.content),
      footnotes: p.footnotes?.length || 0,
    });
  }

  for (const s of sources) {
    const dt =
      resolveFirestoreDate(s.createdAt) ||
      resolveFirestoreDate(s.updatedAt) ||
      projectOrigin;
    events.push({
      date: dt,
      kind: 'source',
      words: 0,
      footnotes: 0,
    });
  }

  for (const v of chapterVersions) {
    const dt = resolveFirestoreDate(v.createdAt) || resolveFirestoreDate(v.updatedAt);
    if (dt) {
      events.push({
        date: dt,
        kind: 'revision',
        words: 0,
        footnotes: 0,
      });
    }
  }

  const totalWords = pages.reduce(
    (sum, p) => sum + (p.wordCount || countWordsFallback(p.content)),
    0
  );
  const totalPages = pages.length;
  const totalSources = sources.length;
  const totalFootnotes = pages.reduce((sum, p) => sum + (p.footnotes?.length || 0), 0);
  const totalRevisions = chapterVersions.length;
  const wordsPerSource = totalSources > 0 ? Math.round(totalWords / totalSources) : totalWords;

  if (events.length === 0) {
    return {
      granularity,
      timeRange,
      buckets: [],
      totalWords: 0,
      totalPages: 0,
      totalSources: 0,
      totalFootnotes: 0,
      totalRevisions: 0,
      wordsPerSource: 0,
      activePeriodsCount: 0,
      peakContentLabel: '—',
      peakContentWords: 0,
      peakSourcesLabel: '—',
      peakSourcesCount: 0,
      recentWordsSharePct: 0,
      firstRecordDateLabel: '—',
      lastRecordDateLabel: '—',
    };
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime());
  const firstEventDate = events[0].date;
  const lastEventDate = events[events.length - 1].date;

  // Determine window boundaries
  const endBoundDate =
    lastEventDate.getTime() > referenceNow.getTime() ? lastEventDate : referenceNow;
  let startBoundDate: Date;

  if (timeRange === '30d') {
    const d = new Date(endBoundDate);
    d.setDate(d.getDate() - 29);
    startBoundDate = d;
  } else if (timeRange === '90d') {
    const d = new Date(endBoundDate);
    d.setDate(d.getDate() - 89);
    startBoundDate = d;
  } else {
    startBoundDate = firstEventDate;
    // Ensure at least a meaningful timeline span when all records share one day
    const minSpanDays = granularity === 'monthly' ? 90 : granularity === 'weekly' ? 28 : 7;
    const spanMs = endBoundDate.getTime() - startBoundDate.getTime();
    if (spanMs < minSpanDays * 86400000) {
      const padded = new Date(endBoundDate);
      padded.setDate(padded.getDate() - (minSpanDays - 1));
      startBoundDate = padded;
    }
  }

  const firstBucketStart = getBucketStart(startBoundDate, granularity);
  const lastBucketStart = getBucketStart(endBoundDate, granularity);

  // Build continuous bucket sequence (cap safety at 365 buckets)
  const buckets: ResearchFlowBucket[] = [];
  const bucketMap = new Map<number, ResearchFlowBucket>();
  let cursor = new Date(firstBucketStart);
  let guard = 0;

  while (cursor.getTime() <= lastBucketStart.getTime() && guard < 365) {
    const end = computeBucketEnd(cursor, granularity);
    const keyMs = cursor.getTime();
    const bucket: ResearchFlowBucket = {
      index: buckets.length,
      bucketKey: String(keyMs),
      date: new Date(cursor),
      endDate: end,
      shortLabel: formatShortLabel(cursor, granularity),
      fullRangeLabel: formatFullRangeLabel(cursor, end, granularity),
      wordsAdded: 0,
      pagesAdded: 0,
      sourcesAdded: 0,
      footnotesAdded: 0,
      revisionsCount: 0,
      cumulativeWords: 0,
      cumulativePages: 0,
      cumulativeSources: 0,
      cumulativeFootnotes: 0,
    };
    buckets.push(bucket);
    bucketMap.set(keyMs, bucket);
    cursor = advanceBucketStart(cursor, granularity);
    guard += 1;
  }

  // Accumulate events prior to window start as baseline, and bucket events inside window
  const windowStartMs = firstBucketStart.getTime();
  let priorWords = 0;
  let priorPages = 0;
  let priorSources = 0;
  let priorFootnotes = 0;

  for (const ev of events) {
    const bStartMs = getBucketStart(ev.date, granularity).getTime();
    if (bStartMs < windowStartMs) {
      if (ev.kind === 'page') {
        priorWords += ev.words;
        priorPages += 1;
        priorFootnotes += ev.footnotes;
      } else if (ev.kind === 'source') {
        priorSources += 1;
      }
      continue;
    }

    const targetBucket = bucketMap.get(bStartMs) || buckets[buckets.length - 1];
    if (!targetBucket) continue;

    if (ev.kind === 'page') {
      targetBucket.wordsAdded += ev.words;
      targetBucket.pagesAdded += 1;
      targetBucket.footnotesAdded += ev.footnotes;
    } else if (ev.kind === 'source') {
      targetBucket.sourcesAdded += 1;
    } else if (ev.kind === 'revision') {
      targetBucket.revisionsCount += 1;
    }
  }

  let runWords = priorWords;
  let runPages = priorPages;
  let runSources = priorSources;
  let runFootnotes = priorFootnotes;

  let activePeriodsCount = 0;
  let peakContentWords = 0;
  let peakContentLabel = '—';
  let peakSourcesCount = 0;
  let peakSourcesLabel = '—';

  for (const b of buckets) {
    runWords += b.wordsAdded;
    runPages += b.pagesAdded;
    runSources += b.sourcesAdded;
    runFootnotes += b.footnotesAdded;

    b.cumulativeWords = runWords;
    b.cumulativePages = runPages;
    b.cumulativeSources = runSources;
    b.cumulativeFootnotes = runFootnotes;

    if (b.wordsAdded > 0 || b.sourcesAdded > 0 || b.revisionsCount > 0) {
      activePeriodsCount += 1;
    }
    if (b.wordsAdded > peakContentWords) {
      peakContentWords = b.wordsAdded;
      peakContentLabel = b.fullRangeLabel;
    }
    if (b.sourcesAdded > peakSourcesCount) {
      peakSourcesCount = b.sourcesAdded;
      peakSourcesLabel = b.fullRangeLabel;
    }
  }

  // Share of total content produced in the second half of the active buckets
  const midIdx = Math.floor(buckets.length / 2);
  const secondHalfWords = buckets
    .slice(midIdx)
    .reduce((acc, b) => acc + b.wordsAdded, 0);
  const windowWordsTotal = buckets.reduce((acc, b) => acc + b.wordsAdded, 0);
  const recentWordsSharePct =
    windowWordsTotal > 0 ? Math.round((secondHalfWords / windowWordsTotal) * 100) : 0;

  return {
    granularity,
    timeRange,
    buckets,
    totalWords,
    totalPages,
    totalSources,
    totalFootnotes,
    totalRevisions,
    wordsPerSource,
    activePeriodsCount,
    peakContentLabel,
    peakContentWords,
    peakSourcesLabel,
    peakSourcesCount,
    recentWordsSharePct,
    firstRecordDateLabel: formatShortLabel(firstEventDate, 'daily'),
    lastRecordDateLabel: formatShortLabel(lastEventDate, 'daily'),
  };
}
