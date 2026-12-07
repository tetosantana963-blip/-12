import type {
  Chapter,
  ConceptOverlapItem,
  ConceptOverlapMonitorResult,
  ConceptOverlapType,
  ManuscriptPage,
  RecurringConceptCluster,
} from '../types/academic';
import { toArabicIndic } from './citations';

const AR_EN_STOPWORDS = new Set([
  'في', 'من', 'على', 'الى', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'حول', 'خلال', 'عبر',
  'ان', 'أن', 'إن', 'كان', 'كانت', 'يكون', 'تكون', 'قد', 'لقد', 'فقد', 'وقد', 'حيث',
  'التي', 'الذي', 'الذين', 'اللاتي', 'هذا', 'هذه', 'ذلك', 'تلك', 'هؤلاء', 'كما', 'كذلك',
  'ايضا', 'أيضاً', 'اي', 'أي', 'او', 'أو', 'ثم', 'بل', 'لكن', 'غير', 'دون', 'بعد', 'قبل',
  'عند', 'لدى', 'منذ', 'كل', 'بعض', 'جميع', 'اكثر', 'أكثر', 'اقل', 'أقل', 'اول', 'ثاني',
  'فصل', 'الفصل', 'مبحث', 'المبحث', 'دراسة', 'الدراسة', 'بحث', 'البحث', 'باحث', 'الباحث',
  'نتائج', 'النتائج', 'اهداف', 'أهداف', 'اهمية', 'أهمية', 'مقدمة', 'خاتمة', 'سابق', 'سابقة',
  'الحالي', 'الحالية', 'السابق', 'السابقة', 'المشار', 'تعد', 'يعد', 'تعتبر', 'يعتبر', 'تم', 'يتم',
  'تتم', 'يمكن', 'ينبغي', 'يجب', 'وفق', 'بناء', 'نظرا', 'نظراً', 'ضوء', 'اطار', 'إطار',
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'these', 'those', 'which',
  'what', 'when', 'where', 'while', 'such', 'more', 'most', 'study', 'research', 'chapter',
  'section', 'results', 'findings', 'analysis', 'approach', 'between', 'through', 'during',
]);

const DEFINITIONAL_PATTERNS = [
  /[يت]عرف\s+(?:[^\n.]{1,50}\s+)?(?:ب?[أا]ن|عل[ىي]\s+[أا]ن)/,
  /المقصود\s+ب/,
  /يقصد\s+ب/,
  /يشير\s+مصطلح/,
  /مفهوم\s+ال/,
  /تعريف\s+ال/,
  /عبارة\s+عن/,
  /يتمثل\s+(?:مفهوم|جوهر|معنى)/,
  /\bis\s+defined\s+as\b/i,
  /\brefers\s+to\b/i,
  /\bconcept\s+of\b/i,
];

function stripArabicDiacriticsAndMarkers(text: string): string {
  return (text || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\(\s*[٠-٩0-9]+\s*\)/g, ' ');
}

function normalizeTokenRaw(token: string): string {
  return token
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9]/g, '');
}

function stemAcademicToken(rawToken: string): string {
  let w = normalizeTokenRaw(rawToken);
  if (!w) return '';

  // Arabic light stemmer for consistent conceptual matching across inflections
  if (/^[\u0600-\u06FF]+$/.test(w)) {
    if (w.startsWith('لل') && w.length >= 5) {
      w = w.slice(2);
    } else if (/^[وفبكل]ال/.test(w) && w.length >= 6) {
      w = w.slice(3);
    } else if (w.startsWith('ال') && w.length >= 5) {
      w = w.slice(2);
    } else if (/^[وبفل]/.test(w) && w.length >= 5 && !w.startsWith('بي') && !w.startsWith('في')) {
      // Only strip single-letter proclitics when clearly attached before a substantive root
      if (w.startsWith('وال') || w.startsWith('بال') || w.startsWith('كال') || w.startsWith('فال')) {
        w = w.slice(3);
      }
    }

    if (w.endsWith('يات') && w.length >= 6) {
      w = w.slice(0, -3);
    } else if ((w.endsWith('ات') || w.endsWith('ون') || w.endsWith('ين') || w.endsWith('يه')) && w.length >= 5) {
      w = w.slice(0, -2);
    } else if ((w.endsWith('ه') || w.endsWith('ي')) && w.length >= 5) {
      w = w.slice(0, -1);
    }
  } else if (/^[a-z]+$/.test(w)) {
    if (w.endsWith('ies') && w.length >= 6) w = `${w.slice(0, -3)}y`;
    else if (w.endsWith('ing') && w.length >= 6) w = w.slice(0, -3);
    else if (w.endsWith('ed') && w.length >= 5) w = w.slice(0, -2);
    else if (w.endsWith('s') && w.length >= 5 && !w.endsWith('ss')) w = w.slice(0, -1);
  }

  return w;
}

interface AnalyzedSentenceUnit {
  rawText: string;
  pageId: string;
  pageNumber: number;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  stems: Set<string>;
  bigrams: Map<string, string>; // stemmed bigram -> natural display phrase
  isDefinitional: boolean;
}

function tokenizeUnit(text: string): {
  stems: Set<string>;
  bigrams: Map<string, string>;
} {
  const cleaned = stripArabicDiacriticsAndMarkers(text);
  const rawWords = cleaned
    .split(/[\s،,؛;:.!?«»""''()\[\]{}\/\\\-–—_]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const orderedEntries: Array<{ stem: string; display: string }> = [];
  for (const rw of rawWords) {
    const norm = normalizeTokenRaw(rw);
    if (!norm || norm.length < 3 || AR_EN_STOPWORDS.has(norm)) continue;
    const stem = stemAcademicToken(rw);
    if (!stem || stem.length < 3 || AR_EN_STOPWORDS.has(stem)) continue;
    orderedEntries.push({ stem, display: rw });
  }

  const stems = new Set<string>();
  const bigrams = new Map<string, string>();
  for (let i = 0; i < orderedEntries.length; i++) {
    stems.add(orderedEntries[i].stem);
    if (i < orderedEntries.length - 1) {
      const a = orderedEntries[i];
      const b = orderedEntries[i + 1];
      if (a.stem !== b.stem) {
        const bgKey = `${a.stem}::${b.stem}`;
        if (!bigrams.has(bgKey)) {
          bigrams.set(bgKey, `${a.display} ${b.display}`);
        }
      }
    }
  }

  return { stems, bigrams };
}

function splitAcademicSentences(content: string): string[] {
  const cleaned = stripArabicDiacriticsAndMarkers(content);
  return cleaned
    .split(/(?<=[.؟!\n؛])\s+|\n+/)
    .map((s) => s.replace(/^#+\s*/, '').trim())
    .filter((s) => s.length >= 28);
}

function extractChapterUnits(
  chapter: Chapter,
  chapterPages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>
): AnalyzedSentenceUnit[] {
  const units: AnalyzedSentenceUnit[] = [];

  for (const page of chapterPages) {
    const pageNum = displayPageNumById?.get(page.id) ?? page.pageNumber;
    const combinedParts: string[] = [];
    if (page.sectionTitle?.trim()) combinedParts.push(page.sectionTitle.trim());
    if (page.content?.trim()) combinedParts.push(page.content);

    for (const sentence of splitAcademicSentences(combinedParts.join('\n'))) {
      const { stems, bigrams } = tokenizeUnit(sentence);
      if (stems.size < 4) continue;
      const isDefinitional = DEFINITIONAL_PATTERNS.some((rx) => rx.test(sentence));
      units.push({
        rawText: sentence,
        pageId: page.id,
        pageNumber: pageNum,
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        stems,
        bigrams,
        isDefinitional,
      });
    }
  }

  // Fallback to chapter objective if no drafted pages exist yet in a preceding chapter
  if (units.length === 0 && chapter.objective?.trim()) {
    const { stems, bigrams } = tokenizeUnit(`${chapter.title} ${chapter.objective}`);
    if (stems.size >= 4) {
      units.push({
        rawText: `${chapter.title}: ${chapter.objective}`,
        pageId: '',
        pageNumber: 1,
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        stems,
        bigrams,
        isDefinitional: false,
      });
    }
  }

  return units;
}

function buildFlowSuggestion(
  overlapType: ConceptOverlapType,
  sharedConcepts: string[],
  prevOrder: number,
  prevTitle: string,
  prevPageNum: number
): string {
  const prevRef = `الفصل (${toArabicIndic(prevOrder)}): «${prevTitle}»${prevPageNum > 0 ? ` ص ${toArabicIndic(prevPageNum)}` : ''}`;
  const conceptHint = sharedConcepts.slice(0, 2).join(' و');

  if (overlapType === 'definitional_repeat') {
    return `سبق تأصيل وتعريف «${conceptHint}» في ${prevRef}. تجنّب إعادة التعريف، واستبدله بإحالة موجزة («انطلاقاً من التأصيل النظري لمفهوم ${conceptHint} في الفصل السابق...») مع الانتقال مباشرة للتحليل الميداني أو التطبيقي في هذا الفصل.`;
  }
  if (overlapType === 'idea_overlap') {
    return `الفكرة المطروحة تتقاطع بدرجة عالية مع طرح سابق في ${prevRef}. حافظ على التسلسل المنطقي غير المكرر عبر البناء التراكمي على النتيجة السابقة دون إعادة سردها.`;
  }
  return `تكرر محور «${conceptHint}» بصياغة متقاربة مع ${prevRef}. يُنصح بربط هذا المبحث تطوّرياً بما سبقه لإبراز الإضافة الجديدة في الفصل الحالي.`;
}

/**
 * Real-time cross-chapter concept & idea overlap monitor:
 * Compares live content in `activeChapter` against all preceding chapters (`orderIndex < activeChapter.orderIndex`)
 * in the same project to detect repeated concepts, duplicated definitions, or redundant ideas
 * and guide the researcher toward a clean, progressive logical sequence.
 */
export function detectCrossChapterConceptOverlaps(
  activeChapter: Chapter | undefined,
  allChapters: Chapter[],
  orderedPages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>,
  projectTitle = ''
): ConceptOverlapMonitorResult {
  if (!activeChapter) {
    return {
      activeChapterId: '',
      activeChapterOrder: 1,
      activeChapterTitle: '',
      precedingChaptersCount: 0,
      overlaps: [],
      recurringConcepts: [],
      logicalContinuityScore: 100,
    };
  }

  const precedingChapters = allChapters
    .filter((c) => c.orderIndex < activeChapter.orderIndex)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  if (precedingChapters.length === 0) {
    return {
      activeChapterId: activeChapter.id,
      activeChapterOrder: activeChapter.orderIndex,
      activeChapterTitle: activeChapter.title,
      precedingChaptersCount: 0,
      overlaps: [],
      recurringConcepts: [],
      logicalContinuityScore: 100,
    };
  }

  const pagesByChapter = new Map<string, ManuscriptPage[]>();
  for (const pg of orderedPages) {
    if (!pagesByChapter.has(pg.chapterId)) {
      pagesByChapter.set(pg.chapterId, []);
    }
    pagesByChapter.get(pg.chapterId)!.push(pg);
  }

  const currentUnits = extractChapterUnits(
    activeChapter,
    pagesByChapter.get(activeChapter.id) || [],
    displayPageNumById
  );

  const previousUnits: AnalyzedSentenceUnit[] = [];
  for (const prevCh of precedingChapters) {
    previousUnits.push(
      ...extractChapterUnits(prevCh, pagesByChapter.get(prevCh.id) || [], displayPageNumById)
    );
  }

  if (currentUnits.length === 0 || previousUnits.length === 0) {
    return {
      activeChapterId: activeChapter.id,
      activeChapterOrder: activeChapter.orderIndex,
      activeChapterTitle: activeChapter.title,
      precedingChaptersCount: precedingChapters.length,
      overlaps: [],
      recurringConcepts: [],
      logicalContinuityScore: 100,
    };
  }

  const projectTitleStems = tokenizeUnit(projectTitle).stems;

  // Compare every current chapter sentence unit against preceding chapters' sentence units
  const candidateOverlaps: ConceptOverlapItem[] = [];

  for (let cIdx = 0; cIdx < currentUnits.length; cIdx++) {
    const cur = currentUnits[cIdx];
    let bestMatch: {
      prev: AnalyzedSentenceUnit;
      score: number;
      overlapType: ConceptOverlapType;
      sharedConceptLabels: string[];
    } | null = null;

    for (const prev of previousUnits) {
      let weightedShared = 0;
      let sharedCount = 0;
      for (const stem of cur.stems) {
        if (prev.stems.has(stem)) {
          sharedCount += 1;
          weightedShared += projectTitleStems.has(stem) ? 0.45 : 1.0;
        }
      }

      const sharedConceptLabels: string[] = [];
      let nonTitleBigramHits = 0;
      for (const [bgKey, displayLabel] of cur.bigrams.entries()) {
        if (prev.bigrams.has(bgKey)) {
          sharedConceptLabels.push(displayLabel);
          const parts = bgKey.split('::');
          if (!parts.every((p) => projectTitleStems.has(p))) {
            nonTitleBigramHits += 1;
          }
        }
      }

      const unionSize = Math.max(1, cur.stems.size + prev.stems.size - sharedCount);
      const jaccardPct = (weightedShared / unionSize) * 100;
      const coveragePct = (weightedShared / Math.max(1, Math.min(cur.stems.size, prev.stems.size))) * 100;
      const bigramBoost = Math.min(28, nonTitleBigramHits * 11 + sharedConceptLabels.length * 4);
      const bothDefinitional = cur.isDefinitional && prev.isDefinitional && sharedConceptLabels.length >= 1;
      const combinedScore = Math.min(
        98,
        Math.round(jaccardPct * 0.65 + coveragePct * 0.35 + bigramBoost + (bothDefinitional ? 14 : 0))
      );

      const qualifiesAsOverlap =
        (combinedScore >= 44 && (sharedCount >= 4 || nonTitleBigramHits >= 2)) ||
        (bothDefinitional && nonTitleBigramHits >= 1 && combinedScore >= 38);

      if (!qualifiesAsOverlap) continue;

      const overlapType: ConceptOverlapType = bothDefinitional
        ? 'definitional_repeat'
        : coveragePct >= 45 || combinedScore >= 62
          ? 'idea_overlap'
          : 'thematic_redundancy';

      if (!bestMatch || combinedScore > bestMatch.score) {
        bestMatch = {
          prev,
          score: combinedScore,
          overlapType,
          sharedConceptLabels,
        };
      }
    }

    if (bestMatch) {
      const displayConcepts =
        bestMatch.sharedConceptLabels.length > 0
          ? bestMatch.sharedConceptLabels.slice(0, 3)
          : Array.from(cur.stems)
              .filter((s) => bestMatch!.prev.stems.has(s) && !projectTitleStems.has(s))
              .slice(0, 3);

      if (displayConcepts.length === 0) continue;

      const severity: 'high' | 'medium' =
        bestMatch.score >= 64 || bestMatch.overlapType === 'definitional_repeat' ? 'high' : 'medium';

      candidateOverlaps.push({
        id: `${cur.pageId || 'ch'}-${cIdx}-${bestMatch.prev.chapterId}-${bestMatch.prev.pageNumber}`,
        overlapType: bestMatch.overlapType,
        severity,
        similarityScore: bestMatch.score,
        sharedConcepts: displayConcepts,
        currentExcerpt: cur.rawText.slice(0, 260),
        currentPageId: cur.pageId,
        currentPageNumber: cur.pageNumber,
        previousChapterId: bestMatch.prev.chapterId,
        previousChapterOrder: bestMatch.prev.chapterOrder,
        previousChapterTitle: bestMatch.prev.chapterTitle,
        previousPageId: bestMatch.prev.pageId,
        previousPageNumber: bestMatch.prev.pageNumber,
        previousExcerpt: bestMatch.prev.rawText.slice(0, 260),
        logicalFlowSuggestion: buildFlowSuggestion(
          bestMatch.overlapType,
          displayConcepts,
          bestMatch.prev.chapterOrder,
          bestMatch.prev.chapterTitle,
          bestMatch.prev.pageNumber
        ),
        sourceEngine: 'realtime',
      });
    }
  }

  // Deduplicate by normalized excerpt / shared-concept tuple so the list stays crisp and non-repetitive
  const seenExcerpts = new Set<string>();
  const finalOverlaps = candidateOverlaps
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .filter((item) => {
      const key = `${item.currentPageId}::${item.currentExcerpt.slice(0, 80)}`;
      if (seenExcerpts.has(key)) return false;
      seenExcerpts.add(key);
      return true;
    })
    .slice(0, 8);

  // Aggregate recurring concept bigrams across current vs preceding chapters
  const curBigramCounts = new Map<string, { label: string; count: number }>();
  for (const cur of currentUnits) {
    for (const [bgKey, label] of cur.bigrams.entries()) {
      const parts = bgKey.split('::');
      if (parts.every((p) => projectTitleStems.has(p))) continue;
      const existing = curBigramCounts.get(bgKey) || { label, count: 0 };
      existing.count += 1;
      curBigramCounts.set(bgKey, existing);
    }
  }

  const prevBigramOccurrences = new Map<
    string,
    { count: number; refs: Array<{ chapterOrder: number; chapterTitle: string; pageNumber: number }> }
  >();
  for (const prev of previousUnits) {
    for (const bgKey of prev.bigrams.keys()) {
      if (!curBigramCounts.has(bgKey)) continue;
      const rec = prevBigramOccurrences.get(bgKey) || { count: 0, refs: [] };
      rec.count += 1;
      if (
        !rec.refs.some(
          (r) => r.chapterOrder === prev.chapterOrder && r.pageNumber === prev.pageNumber
        )
      ) {
        rec.refs.push({
          chapterOrder: prev.chapterOrder,
          chapterTitle: prev.chapterTitle,
          pageNumber: prev.pageNumber,
        });
      }
      prevBigramOccurrences.set(bgKey, rec);
    }
  }

  const recurringConcepts: RecurringConceptCluster[] = [];
  for (const [bgKey, curInfo] of curBigramCounts.entries()) {
    const prevInfo = prevBigramOccurrences.get(bgKey);
    if (!prevInfo) continue;
    if (curInfo.count + prevInfo.count < 3 && finalOverlaps.length === 0) continue;
    recurringConcepts.push({
      conceptLabel: curInfo.label,
      currentOccurrences: curInfo.count,
      previousOccurrences: prevInfo.count,
      previousChapters: prevInfo.refs.slice(0, 3),
    });
  }
  recurringConcepts.sort(
    (a, b) => b.currentOccurrences + b.previousOccurrences - (a.currentOccurrences + a.previousOccurrences)
  );

  const penalty = finalOverlaps.reduce(
    (sum, item) => sum + (item.severity === 'high' ? 14 : 8),
    0
  );
  const logicalContinuityScore = Math.max(25, 100 - penalty);

  return {
    activeChapterId: activeChapter.id,
    activeChapterOrder: activeChapter.orderIndex,
    activeChapterTitle: activeChapter.title,
    precedingChaptersCount: precedingChapters.length,
    overlaps: finalOverlaps,
    recurringConcepts: recurringConcepts.slice(0, 6),
    logicalContinuityScore,
  };
}

export function summarizeManuscriptLogicalContinuity(
  chapters: Chapter[],
  orderedPages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>,
  projectTitle = ''
): {
  overallContinuityScore: number;
  totalOverlaps: number;
  chaptersWithOverlap: Array<{
    chapterId: string;
    chapterOrder: number;
    chapterTitle: string;
    overlapCount: number;
    topConcept: string;
    firstTargetPageId: string;
  }>;
} {
  const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const chaptersWithOverlap: Array<{
    chapterId: string;
    chapterOrder: number;
    chapterTitle: string;
    overlapCount: number;
    topConcept: string;
    firstTargetPageId: string;
  }> = [];

  let totalOverlaps = 0;
  let scoreSum = 0;
  let evaluatedChapters = 0;

  for (const ch of sorted) {
    if (ch.orderIndex <= 1) continue;
    const chPages = orderedPages.filter((p) => p.chapterId === ch.id);
    if (chPages.length === 0) continue;
    const res = detectCrossChapterConceptOverlaps(ch, sorted, orderedPages, displayPageNumById, projectTitle);
    evaluatedChapters += 1;
    scoreSum += res.logicalContinuityScore;
    if (res.overlaps.length > 0) {
      totalOverlaps += res.overlaps.length;
      chaptersWithOverlap.push({
        chapterId: ch.id,
        chapterOrder: ch.orderIndex,
        chapterTitle: ch.title,
        overlapCount: res.overlaps.length,
        topConcept: res.overlaps[0].sharedConcepts[0] || 'تداخل فكري',
        firstTargetPageId: res.overlaps[0].currentPageId || chPages[0].id,
      });
    }
  }

  return {
    overallContinuityScore:
      evaluatedChapters > 0 ? Math.round(scoreSum / evaluatedChapters) : 100,
    totalOverlaps,
    chaptersWithOverlap,
  };
}
