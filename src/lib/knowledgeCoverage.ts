import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
} from '../types/academic';
import {
  detectSourceLanguage,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
} from './citations';

export type CoverageDimensionKey =
  | 'citation_density'
  | 'source_diversity'
  | 'peer_reviewed'
  | 'bilingual_balance'
  | 'recency'
  | 'page_coverage';

export type CoverageCellStatus = 'satisfied' | 'partial' | 'gap' | 'empty';

export interface KnowledgeCoverageDimensionMeta {
  key: CoverageDimensionKey;
  labelAr: string;
  shortLabelAr: string;
  academicBenchmarkPct: number;
  standardDescriptionAr: string;
}

export const KNOWLEDGE_COVERAGE_DIMENSIONS: KnowledgeCoverageDimensionMeta[] = [
  {
    key: 'citation_density',
    labelAr: 'كثافة الاستشهاد المرجعي',
    shortLabelAr: 'كثافة التوثيق',
    academicBenchmarkPct: 75,
    standardDescriptionAr: 'بمتوسط ٢٫٠ حاشية مرجعية لكل صفحة محررة دون تجاوز حد ٣ مراجع.',
  },
  {
    key: 'source_diversity',
    labelAr: 'تنوع المصادر الفريدة',
    shortLabelAr: 'تنوع المصادر',
    academicBenchmarkPct: 75,
    standardDescriptionAr: 'عدم حصر الاستشهادات في مراجع مكررة مع استقلالية مراجع الفصل.',
  },
  {
    key: 'peer_reviewed',
    labelAr: 'التحكيم العلمي والموثوقية',
    shortLabelAr: 'التحكيم العلمي',
    academicBenchmarkPct: 75,
    standardDescriptionAr: 'أن تكون ٧٥٪ فأكثر من المراجع محكّمة أو مؤسسية موثّقة بمعرّف DOI/URL.',
  },
  {
    key: 'bilingual_balance',
    labelAr: 'التوازن العربي والأجنبي',
    shortLabelAr: 'التوازن اللغوي',
    academicBenchmarkPct: 75,
    standardDescriptionAr: 'الجمع المتوازن بين المراجع العربية (٥٠–٧٠٪) والأجنبية (٣٠–٥٠٪).',
  },
  {
    key: 'recency',
    labelAr: 'الحداثة المرجعية المعاصرة',
    shortLabelAr: 'الحداثة الزمنية',
    academicBenchmarkPct: 75,
    standardDescriptionAr: 'تحديث ما لا يقل عن ٥٥٪ من المراجع بأبحاث منشورة خلال آخر ١٢ عاماً.',
  },
  {
    key: 'page_coverage',
    labelAr: 'شمولية الإسناد للصفحات',
    shortLabelAr: 'تغطية الصفحات',
    academicBenchmarkPct: 75,
    standardDescriptionAr: 'وجود مرجع موثّق واحد على الأقل في كل صفحة محررة من الفصل.',
  },
];

export interface KnowledgeDimensionCell {
  dimension: CoverageDimensionKey;
  labelAr: string;
  shortLabelAr: string;
  scorePct: number; // 0..100
  benchmarkPct: number; // 75
  deltaFromStandard: number; // scorePct - benchmarkPct
  status: CoverageCellStatus;
  detailAr: string;
}

export interface ChapterKnowledgeGapAlert {
  id: string;
  severity: 'critical' | 'warning';
  dimension: CoverageDimensionKey;
  titleAr: string;
  detailAr: string;
  recommendedActionAr: string;
  firstTargetPageId?: string;
}

export interface ChapterKnowledgeCoverageRow {
  chapter: Chapter;
  draftedPagesCount: number;
  footnotesCount: number;
  uniqueSourcesCount: number;
  arabicSourcesCount: number;
  foreignSourcesCount: number;
  peerReviewedCount: number;
  recentSourcesCount: number;
  uncitedPageIds: string[];
  uncitedPageNumbers: number[];
  firstPageId?: string;
  overallCoveragePct: number;
  overallStatus: CoverageCellStatus;
  cells: KnowledgeDimensionCell[];
  gaps: ChapterKnowledgeGapAlert[];
}

export interface KnowledgeCoverageMapResult {
  projectId: string;
  academicBenchmarkPct: number;
  overallManuscriptCoveragePct: number;
  satisfiedChaptersCount: number;
  partialChaptersCount: number;
  criticalGapChaptersCount: number;
  emptyChaptersCount: number;
  totalCriticalGaps: number;
  totalWarningGaps: number;
  rows: ChapterKnowledgeCoverageRow[];
}

function classifyCellStatus(scorePct: number, hasContent: boolean): CoverageCellStatus {
  if (!hasContent) return 'empty';
  if (scorePct >= 75) return 'satisfied';
  if (scorePct >= 45) return 'partial';
  return 'gap';
}

function extractPublicationYear(rawYear?: string): number | null {
  if (!rawYear) return null;
  const western = rawYear.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const match = western.match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

export function computeKnowledgeCoverageMap(params: {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById?: Map<string, number>;
  currentYear?: number;
}): KnowledgeCoverageMapResult {
  const {
    project,
    chapters,
    pages,
    sources,
    displayPageNumById,
    currentYear = new Date().getFullYear(),
  } = params;

  const academicBenchmarkPct = 75;
  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const sourceByTitle = new Map(
    sources.map((s) => [s.title.trim().toLowerCase(), s])
  );

  // Track source IDs used in OTHER chapters to detect cross-chapter over-recycling
  const chaptersUsingSource = new Map<string, Set<string>>();
  for (const pg of pages) {
    for (const fn of pg.footnotes || []) {
      const matched =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (fn.sourceTitle
          ? sourceByTitle.get(fn.sourceTitle.trim().toLowerCase())
          : undefined);
      const key = matched?.id || fn.sourceTitle?.trim().toLowerCase();
      if (!key) continue;
      if (!chaptersUsingSource.has(key)) chaptersUsingSource.set(key, new Set());
      chaptersUsingSource.get(key)!.add(pg.chapterId);
    }
  }

  const rows: ChapterKnowledgeCoverageRow[] = sortedChapters.map((ch) => {
    const chPages = pages
      .filter((p) => p.chapterId === ch.id)
      .sort((a, b) => a.pageNumber - b.pageNumber);
    const draftedPagesCount = chPages.length;
    const firstPageId = chPages[0]?.id;

    if (draftedPagesCount === 0) {
      const emptyCells: KnowledgeDimensionCell[] = KNOWLEDGE_COVERAGE_DIMENSIONS.map((d) => ({
        dimension: d.key,
        labelAr: d.labelAr,
        shortLabelAr: d.shortLabelAr,
        scorePct: 0,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: -academicBenchmarkPct,
        status: 'empty',
        detailAr: 'لم تُؤلّف صفحات هذا الفصل بعد.',
      }));

      return {
        chapter: ch,
        draftedPagesCount: 0,
        footnotesCount: 0,
        uniqueSourcesCount: 0,
        arabicSourcesCount: 0,
        foreignSourcesCount: 0,
        peerReviewedCount: 0,
        recentSourcesCount: 0,
        uncitedPageIds: [],
        uncitedPageNumbers: [],
        firstPageId: undefined,
        overallCoveragePct: 0,
        overallStatus: 'empty',
        cells: emptyCells,
        gaps: [
          {
            id: `gap-empty-${ch.id}`,
            severity: 'warning',
            dimension: 'page_coverage',
            titleAr: 'فصل مخطّط بدون صفحات محررة',
            detailAr: `الفصل ${toArabicIndic(ch.orderIndex)} («${ch.title}») لم يبدأ تحريره بعد.`,
            recommendedActionAr: 'ابدأ بتأليف الصفحة الأولى وإسنادها بمراجع موثقة.',
          },
        ],
      };
    }

    let footnotesCount = 0;
    const uniqueSourceKeys = new Set<string>();
    const resolvedSourcesList: AcademicSource[] = [];
    const uncitedPageIds: string[] = [];
    const uncitedPageNumbers: number[] = [];
    let pagesExceedingCap = 0;
    let sharedSourcesCount = 0;

    for (const pg of chPages) {
      const fns = pg.footnotes || [];
      footnotesCount += fns.length;
      if (fns.length === 0) {
        uncitedPageIds.push(pg.id);
        uncitedPageNumbers.push(displayPageNumById?.get(pg.id) ?? pg.pageNumber);
      }
      if (fns.length > MAX_REFERENCES_PER_PAGE) {
        pagesExceedingCap += 1;
      }

      for (const fn of fns) {
        const matched =
          (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
          (fn.sourceTitle
            ? sourceByTitle.get(fn.sourceTitle.trim().toLowerCase())
            : undefined);
        const key = matched?.id || fn.sourceTitle?.trim().toLowerCase() || fn.text.slice(0, 40);
        if (!uniqueSourceKeys.has(key)) {
          uniqueSourceKeys.add(key);
          if (matched) resolvedSourcesList.push(matched);
          const chapSet = chaptersUsingSource.get(key);
          if (chapSet && chapSet.size > 1) {
            sharedSourcesCount += 1;
          }
        }
      }
    }

    const uniqueSourcesCount = uniqueSourceKeys.size;
    let arabicSourcesCount = 0;
    let foreignSourcesCount = 0;
    let peerReviewedCount = 0;
    let recentSourcesCount = 0;
    let verifiedLinkCount = 0;

    for (const src of resolvedSourcesList) {
      const lang = detectSourceLanguage(src);
      if (lang === 'ar') arabicSourcesCount += 1;
      else foreignSourcesCount += 1;

      if (src.credibilityLevel === 'peer_reviewed' || src.credibilityLevel === 'institutional') {
        peerReviewedCount += 1;
      }
      if ((src.doiOrUrl || '').trim().length > 6) {
        verifiedLinkCount += 1;
      }
      const yr = extractPublicationYear(src.year);
      if (yr !== null && currentYear - yr <= 12) {
        recentSourcesCount += 1;
      }
    }

    // 1. Citation Density Score (target >= 2.0 footnotes/page, penalized if exceeding MAX_REFERENCES_PER_PAGE)
    const avgFnPerPage = footnotesCount / draftedPagesCount;
    const rawDensityScore = Math.min(100, Math.round((avgFnPerPage / 2.0) * 100));
    const citationDensityScore = Math.max(0, rawDensityScore - pagesExceedingCap * 10);

    // 2. Unique Source Diversity Score (target uniqueSources >= min(draftedPages * 1.8, footnotesCount), penalize cross-chapter recycling)
    const targetUnique = Math.max(2, Math.round(draftedPagesCount * 1.6));
    const rawDiversity = Math.min(100, Math.round((uniqueSourcesCount / targetUnique) * 100));
    const sharedPenalty =
      uniqueSourcesCount > 0
        ? Math.round((sharedSourcesCount / uniqueSourcesCount) * 35)
        : 0;
    const sourceDiversityScore = Math.max(0, rawDiversity - sharedPenalty);

    // 3. Peer-Reviewed & Verified DOI Ratio (target >= 75% peer-reviewed/institutional)
    const baseEvalCount = Math.max(1, resolvedSourcesList.length);
    const peerReviewedScore =
      footnotesCount === 0
        ? 0
        : resolvedSourcesList.length === 0
          ? 35
          : Math.min(
              100,
              Math.round(
                ((peerReviewedCount / baseEvalCount) * 0.75 +
                  (verifiedLinkCount / baseEvalCount) * 0.25) *
                  125
              )
            );

    // 4. Bilingual Balance Score (Target 60% Arabic / 40% Foreign; 0% if completely missing one language while >1 ref)
    let bilingualBalanceScore = 0;
    if (resolvedSourcesList.length > 0) {
      const arPct = (arabicSourcesCount / resolvedSourcesList.length) * 100;
      const deviation = Math.abs(arPct - 60);
      bilingualBalanceScore =
        arabicSourcesCount > 0 && foreignSourcesCount > 0
          ? Math.max(35, Math.round(100 - deviation * 1.4))
          : Math.max(20, Math.round(55 - deviation * 0.5));
    } else if (footnotesCount > 0) {
      bilingualBalanceScore = 30;
    }

    // 5. Recency Score (target >= 55% within last 12 years)
    const recencyScore =
      footnotesCount === 0
        ? 0
        : resolvedSourcesList.length === 0
          ? 30
          : Math.min(
              100,
              Math.round(((recentSourcesCount / baseEvalCount) / 0.55) * 85)
            );

    // 6. Page Coverage Score (% of drafted pages having >= 1 footnote)
    const citedPagesCount = draftedPagesCount - uncitedPageIds.length;
    const pageCoverageScore = Math.round((citedPagesCount / draftedPagesCount) * 100);

    const cells: KnowledgeDimensionCell[] = [
      {
        dimension: 'citation_density',
        labelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[0].labelAr,
        shortLabelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[0].shortLabelAr,
        scorePct: citationDensityScore,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: citationDensityScore - academicBenchmarkPct,
        status: classifyCellStatus(citationDensityScore, true),
        detailAr: `متوسط ${toArabicIndic(Number(avgFnPerPage.toFixed(1)))} حاشية/صفحة (${toArabicIndic(footnotesCount)} حاشية عبر ${toArabicIndic(draftedPagesCount)} ص).`,
      },
      {
        dimension: 'source_diversity',
        labelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[1].labelAr,
        shortLabelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[1].shortLabelAr,
        scorePct: sourceDiversityScore,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: sourceDiversityScore - academicBenchmarkPct,
        status: classifyCellStatus(sourceDiversityScore, true),
        detailAr: `${toArabicIndic(uniqueSourcesCount)} مرجعاً فريداً (${toArabicIndic(sharedSourcesCount)} مشتركة مع فصول أخرى).`,
      },
      {
        dimension: 'peer_reviewed',
        labelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[2].labelAr,
        shortLabelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[2].shortLabelAr,
        scorePct: peerReviewedScore,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: peerReviewedScore - academicBenchmarkPct,
        status: classifyCellStatus(peerReviewedScore, true),
        detailAr: `${toArabicIndic(peerReviewedCount)} محكّمة ومؤسسية و${toArabicIndic(verifiedLinkCount)} بمعرف DOI/رابط من أصل ${toArabicIndic(resolvedSourcesList.length)}.`,
      },
      {
        dimension: 'bilingual_balance',
        labelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[3].labelAr,
        shortLabelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[3].shortLabelAr,
        scorePct: bilingualBalanceScore,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: bilingualBalanceScore - academicBenchmarkPct,
        status: classifyCellStatus(bilingualBalanceScore, true),
        detailAr: `${toArabicIndic(arabicSourcesCount)} عربية مقابل ${toArabicIndic(foreignSourcesCount)} أجنبية (المعيار ٦٠٪ / ٤٠٪).`,
      },
      {
        dimension: 'recency',
        labelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[4].labelAr,
        shortLabelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[4].shortLabelAr,
        scorePct: recencyScore,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: recencyScore - academicBenchmarkPct,
        status: classifyCellStatus(recencyScore, true),
        detailAr: `${toArabicIndic(recentSourcesCount)} من أصل ${toArabicIndic(resolvedSourcesList.length)} مصادر منشورة خلال آخر ١٢ عاماً.`,
      },
      {
        dimension: 'page_coverage',
        labelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[5].labelAr,
        shortLabelAr: KNOWLEDGE_COVERAGE_DIMENSIONS[5].shortLabelAr,
        scorePct: pageCoverageScore,
        benchmarkPct: academicBenchmarkPct,
        deltaFromStandard: pageCoverageScore - academicBenchmarkPct,
        status: classifyCellStatus(pageCoverageScore, true),
        detailAr: `${toArabicIndic(citedPagesCount)} من أصل ${toArabicIndic(draftedPagesCount)} صفحة محررة موثّقة بمراجع.`,
      },
    ];

    const overallCoveragePct = Math.round(
      cells.reduce((sum, c) => sum + c.scorePct, 0) / cells.length
    );
    const overallStatus = classifyCellStatus(overallCoveragePct, true);

    const gaps: ChapterKnowledgeGapAlert[] = [];
    if (uncitedPageIds.length > 0) {
      gaps.push({
        id: `gap-uncited-${ch.id}`,
        severity: uncitedPageIds.length >= Math.ceil(draftedPagesCount / 2) ? 'critical' : 'warning',
        dimension: 'page_coverage',
        titleAr: `${toArabicIndic(uncitedPageIds.length)} صفحة غير مسندة بمراجع`,
        detailAr: `الصفحات (${uncitedPageNumbers.slice(0, 5).map((n) => toArabicIndic(n)).join('، ')}${uncitedPageNumbers.length > 5 ? '...' : ''}) تفتقر إلى أي حاشية موثقة.`,
        recommendedActionAr: 'افتح الصفحة وأدرج مراجع حصرية عبر التوثيق الذكي أو محرك التوصية.',
        firstTargetPageId: uncitedPageIds[0],
      });
    }

    if (bilingualBalanceScore < 70 && footnotesCount > 0) {
      const missingSide =
        foreignSourcesCount === 0
          ? 'المراجع الأجنبية المحكّمة'
          : arabicSourcesCount === 0
            ? 'المصادر العربية الرصينة'
            : 'التوازن بين المدارس العربية والأجنبية';
      gaps.push({
        id: `gap-bilingual-${ch.id}`,
        severity: foreignSourcesCount === 0 || arabicSourcesCount === 0 ? 'critical' : 'warning',
        dimension: 'bilingual_balance',
        titleAr: `قصور في ${missingSide}`,
        detailAr: `يعتمد الفصل على ${toArabicIndic(arabicSourcesCount)} مراجع عربية و${toArabicIndic(foreignSourcesCount)} أجنبية دون استيفاء التوازن الدولي.`,
        recommendedActionAr: 'استخدم محرك التوصية الأكاديمية لجلب دراسات مكملة من القواعد الدولية.',
        firstTargetPageId: firstPageId,
      });
    }

    if (peerReviewedScore < 65 && footnotesCount > 0) {
      gaps.push({
        id: `gap-peer-${ch.id}`,
        severity: peerReviewedScore < 45 ? 'critical' : 'warning',
        dimension: 'peer_reviewed',
        titleAr: 'انخفاض نسبة الدوريات المحكّمة وروابط DOI',
        detailAr: `يحتوي الفصل على ${toArabicIndic(peerReviewedCount)} مصادر محكّمة فقط من أصل ${toArabicIndic(resolvedSourcesList.length)}.`,
        recommendedActionAr: 'استبدل المصادر العامة بدراسات محكّمة من Crossref وOpenAlex.',
        firstTargetPageId: firstPageId,
      });
    }

    if (recencyScore < 60 && footnotesCount > 0) {
      gaps.push({
        id: `gap-recency-${ch.id}`,
        severity: recencyScore < 40 ? 'critical' : 'warning',
        dimension: 'recency',
        titleAr: 'فجوة حداثة المراجع الزمنية',
        detailAr: `عدد الأبحاث الحديثة (آخر ١٢ عاماً) في الفصل هو ${toArabicIndic(recentSourcesCount)} فقط.`,
        recommendedActionAr: 'أضف أبحاثاً حديثة لدعم حداثة الإطار المعرفي.',
        firstTargetPageId: firstPageId,
      });
    }

    if (citationDensityScore < 65) {
      gaps.push({
        id: `gap-density-${ch.id}`,
        severity: citationDensityScore < 40 ? 'critical' : 'warning',
        dimension: 'citation_density',
        titleAr: 'انخفاض كثافة التوثيق في الفصل',
        detailAr: `المتوسط الحالي ${toArabicIndic(Number(avgFnPerPage.toFixed(1)))} حاشية/صفحة مقارنة بالمعيار المطلوب (٢٫٠ حاشية/صفحة).`,
        recommendedActionAr: 'أضف إحالات دقيقة للفقرات الاستدلالية والنتائج.',
        firstTargetPageId: uncitedPageIds[0] || firstPageId,
      });
    }

    return {
      chapter: ch,
      draftedPagesCount,
      footnotesCount,
      uniqueSourcesCount,
      arabicSourcesCount,
      foreignSourcesCount,
      peerReviewedCount,
      recentSourcesCount,
      uncitedPageIds,
      uncitedPageNumbers,
      firstPageId,
      overallCoveragePct,
      overallStatus,
      cells,
      gaps,
    };
  });

  const draftedRows = rows.filter((r) => r.draftedPagesCount > 0);
  const overallManuscriptCoveragePct =
    draftedRows.length > 0
      ? Math.round(
          draftedRows.reduce((s, r) => s + r.overallCoveragePct, 0) / draftedRows.length
        )
      : 0;

  return {
    projectId: project.id,
    academicBenchmarkPct,
    overallManuscriptCoveragePct,
    satisfiedChaptersCount: draftedRows.filter((r) => r.overallStatus === 'satisfied').length,
    partialChaptersCount: draftedRows.filter((r) => r.overallStatus === 'partial').length,
    criticalGapChaptersCount: draftedRows.filter((r) => r.overallStatus === 'gap').length,
    emptyChaptersCount: rows.filter((r) => r.overallStatus === 'empty').length,
    totalCriticalGaps: rows.reduce(
      (s, r) => s + r.gaps.filter((g) => g.severity === 'critical').length,
      0
    ),
    totalWarningGaps: rows.reduce(
      (s, r) => s + r.gaps.filter((g) => g.severity === 'warning').length,
      0
    ),
    rows,
  };
}
