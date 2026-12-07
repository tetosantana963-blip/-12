import type {
  Chapter,
  ConceptConsistencyStatus,
  ConsistencyAlertType,
  KeyConceptChapterAppearance,
  KeyConceptCrossChapterRow,
  LogicalConsistencyAlert,
  LogicalConsistencyReport,
  ManuscriptPage,
} from '../types/academic';
import { toArabicIndic } from './citations';

const STOPWORDS = new Set([
  'في', 'من', 'على', 'الى', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'حول', 'خلال', 'عبر',
  'ان', 'أن', 'إن', 'كان', 'كانت', 'يكون', 'تكون', 'قد', 'لقد', 'فقد', 'وقد', 'حيث',
  'التي', 'الذي', 'الذين', 'اللاتي', 'هذا', 'هذه', 'ذلك', 'تلك', 'هؤلاء', 'كما', 'كذلك',
  'ايضا', 'أيضاً', 'اي', 'أي', 'او', 'أو', 'ثم', 'بل', 'لكن', 'غير', 'دون', 'بعد', 'قبل',
  'عند', 'لدى', 'منذ', 'كل', 'بعض', 'جميع', 'اكثر', 'أكثر', 'اقل', 'أقل', 'اول', 'ثاني',
  'فصل', 'الفصل', 'مبحث', 'المبحث', 'دراسة', 'الدراسة', 'بحث', 'البحث', 'باحث', 'الباحث',
  'نتائج', 'النتائج', 'اهداف', 'أهداف', 'اهمية', 'أهمية', 'مقدمة', 'خاتمة', 'تعد', 'يعد',
  'تعتبر', 'يعتبر', 'تم', 'يتم', 'تتم', 'يمكن', 'ينبغي', 'يجب', 'وفق', 'بناء', 'نظرا', 'ضوء',
  'اطار', 'إطار', 'بشكل', 'بصورة', 'نتيجة', 'بسبب', 'خلال', 'علاوة', 'اضافة', 'إضافة',
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'these', 'those', 'which',
  'what', 'when', 'where', 'while', 'such', 'more', 'most', 'study', 'research', 'chapter',
  'section', 'results', 'findings', 'analysis', 'approach', 'between', 'through', 'during',
]);

const AFFIRMATIVE_PATTERNS = [
  /يؤكد|تؤكد|يثبت|تثبت|يعزز|تعزز|يدعم|تدعم|يسهم|تسهم|يعمل\s+على\s+تحسين|يرفع\s+من/,
  /علاقة\s+(?:إيجابية|طردية|موجبة|مباشرة|دالة\s+إحصائياً)/,
  /أثر\s+(?:إيجابي|جوهري|فاعل|حاسم|أساسي|ملموس)/,
  /(?:ضرور[ةي]|حتمي[ة]?|أساس[ي]?|محور[ي]?|لا\s+غنى\s+عن|يمثل\s+ركيزة|مرتفع)/,
  /\b(?:confirms?|proves?|enhances?|supports?|positively|significant\s+positive|essential|increases?)\b/i,
];

const CRITICAL_NEGATING_PATTERNS = [
  /ينفي|تنفي|يدحض|تدحض|يفشل|تفشل|يعيق|تعيق|يضعف|تضعف|يتراجع|تتراجع|ينخفض|تنخفض/,
  /(?:لا\s+يؤثر|لا\s+تؤثر|لا\s+يوجد\s+(?:أثر|تأثير|علاقة)|عدم\s+وجود\s+(?:تأثير|علاقة|دلالة))/,
  /(?:غير\s+ذي\s+دلالة|غير\s+دال\s+إحصائياً|لا\s+يرتبط|لا\s+يسهم|غير\s+كاف|محدود\s+الأثر|عامل\s+ثانوي|هامش[ي]?)/,
  /علاقة\s+(?:سلبية|عكسية|سالبة)|أثر\s+(?:سلبي|معدوم|هامشي|محدود)/,
  /(?:على\s+العكس|بخلاف|يتعارض\s+مع|يناقض|ليس\s+(?:بالضرورة|صحيحاً)|لا\s+يمكن\s+الجزم|لن\s+يؤدي)/,
  /\b(?:negates?|contradicts?|fails?|no\s+significant\s+(?:effect|impact)|insignificant|negatively|reduces?|hinders?|marginal)\b/i,
];

const DEFINITIONAL_PATTERNS = [
  /[يت]عرف\s+(?:[^\n.]{1,50}\s+)?(?:ب?[أا]ن|عل[ىي]\s+[أا]ن)/,
  /المقصود\s+ب|يقصد\s+ب|يشير\s+مصطلح|مفهوم\s+ال|تعريف\s+ال|عبارة\s+عن/,
  /\b(?:is\s+defined\s+as|refers\s+to|concept\s+of)\b/i,
];

const PROGRESSION_LINK_MARKERS = [
  /كما\s+(?:سبق|أسلفنا|تم\s+توضيحه)|سبق\s+في\s+الفصل|تأسيساً\s+على|انطلاقاً\s+مما/,
  /استكمالاً\s+ل|بالإشارة\s+إلى\s+الفصل|مقارنة\s+بما\s+ورد|بناءً\s+على\s+نتائج/,
  /\b(?:as\s+established\s+earlier|building\s+on\s+(?:the\s+)?previous|contrasting\s+with\s+chapter)\b/i,
];

function stripNoise(text: string): string {
  return (text || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\(\s*[٠-٩0-9]+\s*\)/g, ' ');
}

function normalizeRaw(token: string): string {
  return token
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9]/g, '');
}

function stemToken(rawToken: string): string {
  let w = normalizeRaw(rawToken);
  if (!w) return '';
  if (/^[\u0600-\u06FF]+$/.test(w)) {
    if (w.startsWith('لل') && w.length >= 5) w = w.slice(2);
    else if (/^[وفبكل]ال/.test(w) && w.length >= 6) w = w.slice(3);
    else if (w.startsWith('ال') && w.length >= 5) w = w.slice(2);

    if (w.endsWith('يات') && w.length >= 6) w = w.slice(0, -3);
    else if (
      (w.endsWith('ات') || w.endsWith('ون') || w.endsWith('ين') || w.endsWith('يه')) &&
      w.length >= 5
    ) {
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

function parseArabicOrWesternNumber(str: string): number {
  const western = str.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const num = Number(western);
  return Number.isFinite(num) ? num : NaN;
}

function extractPercentages(text: string): number[] {
  const matches = text.match(/([٠-٩0-9]+(?:\.[0-9]+)?)\s*[%٪]/g) || [];
  return matches
    .map((m) => parseArabicOrWesternNumber(m.replace(/[%٪\s]/g, '')))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
}

type EpistemicStance = 'affirmative' | 'critical_negating' | 'analytical_neutral';

function classifySentenceStance(sentence: string): EpistemicStance {
  const cleaned = stripNoise(sentence);
  let posHits = 0;
  let negHits = 0;

  for (const rx of AFFIRMATIVE_PATTERNS) {
    if (rx.test(cleaned)) posHits += 1;
  }
  for (const rx of CRITICAL_NEGATING_PATTERNS) {
    if (rx.test(cleaned)) negHits += 1;
  }

  if (negHits > posHits && negHits >= 1) return 'critical_negating';
  if (posHits > negHits && posHits >= 1) return 'affirmative';
  return 'analytical_neutral';
}

function stanceToArabicLabel(stance: EpistemicStance): string {
  if (stance === 'affirmative') return 'أطروحة إثباتية / داعمة';
  if (stance === 'critical_negating') return 'أطروحة نافية / نقدية';
  return 'عرض تحليلي محايد';
}

interface SentenceRecord {
  rawText: string;
  pageId: string;
  pageNumber: number;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  stems: Set<string>;
  bigrams: Map<string, string>;
  stance: EpistemicStance;
  isDefinitional: boolean;
  hasProgressionMarker: boolean;
  percentages: number[];
}

function tokenizeSentence(sentence: string): {
  stems: Set<string>;
  bigrams: Map<string, string>;
} {
  const cleaned = stripNoise(sentence);
  const words = cleaned
    .split(/[\s،,؛;:.!?«»""''()\[\]{}\/\\\-–—_]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const ordered: Array<{ stem: string; display: string }> = [];
  for (const w of words) {
    const norm = normalizeRaw(w);
    if (!norm || norm.length < 3 || STOPWORDS.has(norm)) continue;
    const stem = stemToken(w);
    if (!stem || stem.length < 3 || STOPWORDS.has(stem)) continue;
    ordered.push({ stem, display: w });
  }

  const stems = new Set<string>();
  const bigrams = new Map<string, string>();
  for (let i = 0; i < ordered.length; i++) {
    stems.add(ordered[i].stem);
    if (i < ordered.length - 1) {
      const a = ordered[i];
      const b = ordered[i + 1];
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

function splitIntoSentences(content: string): string[] {
  const cleaned = stripNoise(content);
  return cleaned
    .split(/(?<=[.؟!\n؛])\s+|\n+/)
    .map((s) => s.replace(/^#+\s*/, '').trim())
    .filter((s) => s.length >= 24);
}

function extractChapterSentenceRecords(
  chapter: Chapter,
  chapterPages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>
): SentenceRecord[] {
  const records: SentenceRecord[] = [];

  for (const page of chapterPages) {
    const pageNum = displayPageNumById?.get(page.id) ?? page.pageNumber;
    const combined = [page.sectionTitle?.trim() || '', page.content || ''].filter(Boolean).join('\n');

    for (const sentence of splitIntoSentences(combined)) {
      const { stems, bigrams } = tokenizeSentence(sentence);
      if (stems.size < 4) continue;
      records.push({
        rawText: sentence,
        pageId: page.id,
        pageNumber: pageNum,
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        stems,
        bigrams,
        stance: classifySentenceStance(sentence),
        isDefinitional: DEFINITIONAL_PATTERNS.some((rx) => rx.test(sentence)),
        hasProgressionMarker: PROGRESSION_LINK_MARKERS.some((rx) => rx.test(sentence)),
        percentages: extractPercentages(sentence),
      });
    }
  }

  // Include chapter objective as baseline thesis when chapter has no drafted pages yet
  if (records.length === 0 && chapter.objective?.trim()) {
    const objText = `${chapter.title}: ${chapter.objective}`;
    const { stems, bigrams } = tokenizeSentence(objText);
    if (stems.size >= 4) {
      records.push({
        rawText: objText,
        pageId: '',
        pageNumber: 1,
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        stems,
        bigrams,
        stance: classifySentenceStance(objText),
        isDefinitional: false,
        hasProgressionMarker: false,
        percentages: extractPercentages(objText),
      });
    }
  }

  return records;
}

/**
 * Analyzes key concepts across all chapters of a manuscript to detect:
 * 1) Thesis/claim contradictions (`thesis_conflict`)
 * 2) Unjustified idea repetition without progressive framing (`unjustified_repetition`)
 * 3) Conceptual/definitional drift across chapters (`conceptual_drift`)
 */
export function analyzeLogicalConsistency(
  chapters: Chapter[],
  orderedPages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>,
  projectTitle = ''
): LogicalConsistencyReport {
  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const projectTitleStems = tokenizeSentence(projectTitle).stems;

  const pagesByChapter = new Map<string, ManuscriptPage[]>();
  for (const page of orderedPages) {
    if (!pagesByChapter.has(page.chapterId)) {
      pagesByChapter.set(page.chapterId, []);
    }
    pagesByChapter.get(page.chapterId)!.push(page);
  }

  const chapterRecordsMap = new Map<string, SentenceRecord[]>();
  const analyzedChapterIds: string[] = [];

  for (const ch of sortedChapters) {
    const recs = extractChapterSentenceRecords(
      ch,
      pagesByChapter.get(ch.id) || [],
      displayPageNumById
    );
    if (recs.length > 0) {
      chapterRecordsMap.set(ch.id, recs);
      analyzedChapterIds.push(ch.id);
    }
  }

  if (analyzedChapterIds.length < 2) {
    return {
      overallConsistencyScore: 100,
      thesisConflictsCount: 0,
      unjustifiedRepetitionsCount: 0,
      conceptualDriftsCount: 0,
      analyzedChaptersCount: analyzedChapterIds.length,
      analyzedConcepts: [],
      alerts: [],
    };
  }

  const candidateAlerts: LogicalConsistencyAlert[] = [];

  for (let i = 0; i < sortedChapters.length; i++) {
    const chA = sortedChapters[i];
    const recsA = chapterRecordsMap.get(chA.id);
    if (!recsA || recsA.length === 0) continue;

    for (let j = i + 1; j < sortedChapters.length; j++) {
      const chB = sortedChapters[j];
      const recsB = chapterRecordsMap.get(chB.id);
      if (!recsB || recsB.length === 0) continue;

      for (let idxA = 0; idxA < recsA.length; idxA++) {
        const a = recsA[idxA];
        for (let idxB = 0; idxB < recsB.length; idxB++) {
          const b = recsB[idxB];

          let sharedNonTitleCount = 0;
          let sharedTotalCount = 0;
          const sharedNonTitleStems: string[] = [];

          for (const s of a.stems) {
            if (b.stems.has(s)) {
              sharedTotalCount += 1;
              if (!projectTitleStems.has(s)) {
                sharedNonTitleCount += 1;
                sharedNonTitleStems.push(s);
              }
            }
          }

          const sharedBigrams: string[] = [];
          let nonTitleBigramHits = 0;
          for (const [bgKey, bgLabel] of a.bigrams.entries()) {
            if (b.bigrams.has(bgKey)) {
              sharedBigrams.push(bgLabel);
              const parts = bgKey.split('::');
              if (!parts.every((p) => projectTitleStems.has(p))) {
                nonTitleBigramHits += 1;
              }
            }
          }

          // Require substantive shared topical overlap
          if (sharedNonTitleCount < 3 && nonTitleBigramHits === 0) continue;

          const unionSize = Math.max(1, a.stems.size + b.stems.size - sharedTotalCount);
          const jaccardPct = (sharedTotalCount / unionSize) * 100;
          const coveragePct =
            (sharedTotalCount / Math.max(1, Math.min(a.stems.size, b.stems.size))) * 100;
          const similarityScore = Math.min(
            98,
            Math.round(jaccardPct * 0.6 + coveragePct * 0.4 + Math.min(24, nonTitleBigramHits * 10))
          );

          const hasOpposingStance =
            (a.stance === 'affirmative' && b.stance === 'critical_negating') ||
            (a.stance === 'critical_negating' && b.stance === 'affirmative');

          const hasNumericConflict =
            a.percentages.length > 0 &&
            b.percentages.length > 0 &&
            a.percentages.some((pa) => b.percentages.some((pb) => Math.abs(pa - pb) >= 25));

          const bothDefinitional = a.isDefinitional && b.isDefinitional && nonTitleBigramHits >= 1;

          const conceptLabel =
            sharedBigrams[0] || sharedNonTitleStems.slice(0, 2).join(' ') || 'محور مشترك';

          // Priority 1: Thesis / Claim Conflict
          if (
            (hasOpposingStance && (nonTitleBigramHits >= 1 || sharedNonTitleCount >= 3)) ||
            (hasNumericConflict && (nonTitleBigramHits >= 1 || sharedNonTitleCount >= 3))
          ) {
            const diagnosisArabic = hasNumericConflict && !hasOpposingStance
              ? `تباين كمي حول «${conceptLabel}»: يورد الفصل ${toArabicIndic(chA.orderIndex)} نسبة (${toArabicIndic(a.percentages[0])}٪) مقابل (${toArabicIndic(b.percentages[0])}٪) في الفصل ${toArabicIndic(chB.orderIndex)} دون تعليل منهجي.`
              : `تضارب في الأطروحات حول «${conceptLabel}»: يتبنى الفصل ${toArabicIndic(chA.orderIndex)} (${stanceToArabicLabel(a.stance)}) بينما يذهب الفصل ${toArabicIndic(chB.orderIndex)} إلى (${stanceToArabicLabel(b.stance)}) دون جسر توفيقي أو تفسير سبب الاختلاف.`;

            candidateAlerts.push({
              id: `lc-conflict-${chA.id}-${idxA}-${chB.id}-${idxB}`,
              alertType: 'thesis_conflict',
              severity: 'critical',
              conceptLabel,
              similarityScore: Math.max(similarityScore, 68),
              partAChapterId: chA.id,
              partAChapterOrder: chA.orderIndex,
              partAChapterTitle: chA.title,
              partAPageId: a.pageId,
              partAPageNumber: a.pageNumber,
              partAExcerpt: a.rawText.slice(0, 260),
              partAStanceLabel: stanceToArabicLabel(a.stance),
              partBChapterId: chB.id,
              partBChapterOrder: chB.orderIndex,
              partBChapterTitle: chB.title,
              partBPageId: b.pageId,
              partBPageNumber: b.pageNumber,
              partBExcerpt: b.rawText.slice(0, 260),
              partBStanceLabel: stanceToArabicLabel(b.stance),
              diagnosisArabic,
              resolutionGuidanceArabic: `يجب حسم الموقف النظري تجاه «${conceptLabel}» عبر توحيد الفرضية أو تبيان السياق المنهجي الذي يفسر تغير النتيجة بين الفصل ${toArabicIndic(chA.orderIndex)} والفصل ${toArabicIndic(chB.orderIndex)}.`,
              sourceEngine: 'realtime',
            });
            continue;
          }

          // Priority 2: Conceptual / Definitional Drift
          if (bothDefinitional && similarityScore >= 36) {
            candidateAlerts.push({
              id: `lc-drift-${chA.id}-${idxA}-${chB.id}-${idxB}`,
              alertType: 'conceptual_drift',
              severity: 'warning',
              conceptLabel,
              similarityScore,
              partAChapterId: chA.id,
              partAChapterOrder: chA.orderIndex,
              partAChapterTitle: chA.title,
              partAPageId: a.pageId,
              partAPageNumber: a.pageNumber,
              partAExcerpt: a.rawText.slice(0, 260),
              partBChapterId: chB.id,
              partBChapterOrder: chB.orderIndex,
              partBChapterTitle: chB.title,
              partBPageId: b.pageId,
              partBPageNumber: b.pageNumber,
              partBExcerpt: b.rawText.slice(0, 260),
              diagnosisArabic: `تعدد التأصيل التعريفي لمفهوم «${conceptLabel}» بين الفصل ${toArabicIndic(chA.orderIndex)} والفصل ${toArabicIndic(chB.orderIndex)} قد يربك القارئ أو يوحي بتبدّل الحدود الاصطلاحية للمفهوم.`,
              resolutionGuidanceArabic: `اعتمد تعريفاً مركزياً موحّداً في الفصل الأول، واستبدل التعريف المكرر في الفصل اللاحق بإحالة موجزة تبني على المفهوم تطبيقياً.`,
              sourceEngine: 'realtime',
            });
            continue;
          }

          // Priority 3: Unjustified Idea Repetition (same stance, high overlap, no progression marker)
          if (
            !b.hasProgressionMarker &&
            similarityScore >= 46 &&
            (nonTitleBigramHits >= 2 || sharedNonTitleCount >= 4)
          ) {
            candidateAlerts.push({
              id: `lc-repeat-${chA.id}-${idxA}-${chB.id}-${idxB}`,
              alertType: 'unjustified_repetition',
              severity: similarityScore >= 66 ? 'critical' : 'warning',
              conceptLabel,
              similarityScore,
              partAChapterId: chA.id,
              partAChapterOrder: chA.orderIndex,
              partAChapterTitle: chA.title,
              partAPageId: a.pageId,
              partAPageNumber: a.pageNumber,
              partAExcerpt: a.rawText.slice(0, 260),
              partBChapterId: chB.id,
              partBChapterOrder: chB.orderIndex,
              partBChapterTitle: chB.title,
              partBPageId: b.pageId,
              partBPageNumber: b.pageNumber,
              partBExcerpt: b.rawText.slice(0, 260),
              diagnosisArabic: `تكرار غير مبرر لفكرة «${conceptLabel}» في الفصل ${toArabicIndic(chB.orderIndex)} بنسبة تشابه ${toArabicIndic(similarityScore)}٪ مع ما طُرح في الفصل ${toArabicIndic(chA.orderIndex)} دون رابط إحالي أو إضافة تحليلية جديدة.`,
              resolutionGuidanceArabic: `احذف السرد المكرر أو أعد صياغته بصيغة انتقالية ("انطلاقاً مما ثُبّت في الفصل ${toArabicIndic(chA.orderIndex)}...") مع الانتقال فوراً إلى الدليل الميداني أو الاستنتاج الجديد.`,
              sourceEngine: 'realtime',
            });
          }
        }
      }
    }
  }

  // Deduplicate alerts keeping the strongest diagnosis per Part B excerpt
  const priorityWeight: Record<ConsistencyAlertType, number> = {
    thesis_conflict: 3,
    conceptual_drift: 2,
    unjustified_repetition: 1,
  };

  const dedupMap = new Map<string, LogicalConsistencyAlert>();
  for (const al of candidateAlerts) {
    const dedupKey = `${al.partBChapterId}::${al.partBExcerpt.slice(0, 65)}`;
    const prev = dedupMap.get(dedupKey);
    if (
      !prev ||
      priorityWeight[al.alertType] > priorityWeight[prev.alertType] ||
      (priorityWeight[al.alertType] === priorityWeight[prev.alertType] &&
        al.similarityScore > prev.similarityScore)
    ) {
      dedupMap.set(dedupKey, al);
    }
  }

  const alerts = Array.from(dedupMap.values())
    .sort((a, b) => {
      const pDiff = priorityWeight[b.alertType] - priorityWeight[a.alertType];
      if (pDiff !== 0) return pDiff;
      return b.similarityScore - a.similarityScore;
    })
    .slice(0, 16);

  // Build Cross-Chapter Key Concepts Matrix
  interface ConceptTracker {
    label: string;
    totalOccurrences: number;
    byChapter: Map<
      string,
      {
        chapter: Chapter;
        occurrences: number;
        posCount: number;
        negCount: number;
        pageId: string;
        pageNumber: number;
        sampleExcerpt: string;
      }
    >;
  }

  const conceptTrackers = new Map<string, ConceptTracker>();
  for (const ch of sortedChapters) {
    const recs = chapterRecordsMap.get(ch.id) || [];
    for (const r of recs) {
      for (const [bgKey, bgLabel] of r.bigrams.entries()) {
        const parts = bgKey.split('::');
        if (parts.every((p) => projectTitleStems.has(p))) continue;

        let tracker = conceptTrackers.get(bgKey);
        if (!tracker) {
          tracker = { label: bgLabel, totalOccurrences: 0, byChapter: new Map() };
          conceptTrackers.set(bgKey, tracker);
        }
        tracker.totalOccurrences += 1;

        let chEntry = tracker.byChapter.get(ch.id);
        if (!chEntry) {
          chEntry = {
            chapter: ch,
            occurrences: 0,
            posCount: 0,
            negCount: 0,
            pageId: r.pageId,
            pageNumber: r.pageNumber,
            sampleExcerpt: r.rawText.slice(0, 180),
          };
          tracker.byChapter.set(ch.id, chEntry);
        }
        chEntry.occurrences += 1;
        if (r.stance === 'affirmative') chEntry.posCount += 1;
        else if (r.stance === 'critical_negating') chEntry.negCount += 1;
      }
    }
  }

  const analyzedConcepts: KeyConceptCrossChapterRow[] = [];
  for (const [conceptKey, tracker] of conceptTrackers.entries()) {
    if (tracker.byChapter.size < 2 && tracker.totalOccurrences < 3) continue;
    const appearances: KeyConceptChapterAppearance[] = Array.from(tracker.byChapter.values())
      .sort((a, b) => a.chapter.orderIndex - b.chapter.orderIndex)
      .map((entry) => {
        const dominantStance: KeyConceptChapterAppearance['dominantStance'] =
          entry.negCount > entry.posCount
            ? 'critical_negating'
            : entry.posCount > entry.negCount
              ? 'affirmative'
              : 'analytical_neutral';
        return {
          chapterId: entry.chapter.id,
          chapterOrder: entry.chapter.orderIndex,
          chapterTitle: entry.chapter.title,
          pageNumber: entry.pageNumber,
          pageId: entry.pageId,
          occurrences: entry.occurrences,
          dominantStance,
          sampleExcerpt: entry.sampleExcerpt,
        };
      });

    const hasAffirmative = appearances.some((a) => a.dominantStance === 'affirmative');
    const hasCritical = appearances.some((a) => a.dominantStance === 'critical_negating');
    const normLabel = tracker.label.toLowerCase();

    const matchingAlert = alerts.find(
      (al) =>
        al.conceptLabel.toLowerCase().includes(normLabel) ||
        normLabel.includes(al.conceptLabel.toLowerCase())
    );

    let consistencyStatus: ConceptConsistencyStatus = 'coherent';
    if (hasAffirmative && hasCritical) {
      consistencyStatus = 'thesis_conflict';
    } else if (matchingAlert) {
      consistencyStatus = matchingAlert.alertType;
    }

    analyzedConcepts.push({
      conceptKey,
      conceptLabel: tracker.label,
      totalOccurrences: tracker.totalOccurrences,
      chaptersCount: appearances.length,
      consistencyStatus,
      appearances,
    });
  }

  analyzedConcepts.sort((a, b) => {
    const scoreStatus = (s: ConceptConsistencyStatus) =>
      s === 'thesis_conflict' ? 3 : s === 'conceptual_drift' ? 2 : s === 'unjustified_repetition' ? 1 : 0;
    const sDiff = scoreStatus(b.consistencyStatus) - scoreStatus(a.consistencyStatus);
    if (sDiff !== 0) return sDiff;
    return b.chaptersCount * 3 + b.totalOccurrences - (a.chaptersCount * 3 + a.totalOccurrences);
  });

  const thesisConflictsCount = alerts.filter((a) => a.alertType === 'thesis_conflict').length;
  const unjustifiedRepetitionsCount = alerts.filter(
    (a) => a.alertType === 'unjustified_repetition'
  ).length;
  const conceptualDriftsCount = alerts.filter((a) => a.alertType === 'conceptual_drift').length;

  const penalty =
    thesisConflictsCount * 18 + conceptualDriftsCount * 10 + unjustifiedRepetitionsCount * 8;
  const overallConsistencyScore = Math.max(15, 100 - penalty);

  return {
    overallConsistencyScore,
    thesisConflictsCount,
    unjustifiedRepetitionsCount,
    conceptualDriftsCount,
    analyzedChaptersCount: analyzedChapterIds.length,
    analyzedConcepts: analyzedConcepts.slice(0, 12),
    alerts,
  };
}
