import type {
  AcademicMaturityTier,
  AcademicStatisticalMetrics,
  DetectedLexicalHit,
  ManuscriptPage,
  PageStatisticalSummary,
  SentenceLengthBucket,
} from '../types/academic';
import { toArabicIndic } from './citations';

const ACADEMIC_LEXICON_STEMS = [
  'منهج',
  'منهجية',
  'تحليل',
  'مقاربة',
  'استقراء',
  'استنباط',
  'فرضية',
  'إشكالية',
  'متغير',
  'دلالة',
  'إحصائ',
  'ارتباط',
  'سياق',
  'أطروحة',
  'تأصيل',
  'تفسير',
  'معيار',
  'معايير',
  'تباين',
  'مؤشر',
  'ظاهرة',
  'بنية',
  'مقارنة',
  'موضوعية',
  'تقييم',
  'مراجعة',
  'دراسة',
  'بحث',
  'نتائج',
  'استنتاج',
  'توصيات',
  'نموذج',
  'إطار',
  'نظري',
  'تطبيق',
  'تجريب',
  'عينة',
  'ثبات',
  'صدق',
  'كفاءة',
  'حوكمة',
  'مفاهيم',
  'تصور',
  'جدلية',
  'استدلال',
  'برهان',
  'قياس',
  'تحقق',
  'مرجعية',
  'methodology',
  'empirical',
  'framework',
  'hypothesis',
  'correlation',
  'validity',
  'reliability',
  'analysis',
  'synthesis',
  'discourse',
];

const LOGICAL_CONNECTORS = [
  'إذ إن',
  'حيث إن',
  'بناء على',
  'من ثم',
  'ونتيجة لذلك',
  'نتيجة لـ',
  'في المقابل',
  'على الرغم من',
  'رغم أن',
  'مقارنة بـ',
  'فضلا عن',
  'لا سيما',
  'بيد أن',
  'غير أن',
  'وبالتالي',
  'تبعا لذلك',
  'انطلاقا من',
  'استنادا إلى',
  'تأسيسا على',
  'إضافة إلى ذلك',
  'في ضوء',
  'مما يستدعي',
  'وعليه',
  'لذلك',
  'غير أنه',
  'بينما',
];

const ACADEMIC_HEDGING_MARKERS = [
  'يحتمل',
  'تشير النتائج',
  'تشير المعطيات',
  'يرجح',
  'تظهر الدراسات',
  'تظهر المعطيات',
  'نسبيا',
  'غالبا',
  'يميل إلى',
  'قد يعزى',
  'وفقا لـ',
  'في حدود',
  'يمكن القول',
  'يبدو أن',
  'إلى حد كبير',
  'من المرجح',
  'تدل القرائن',
  'في الغالب',
  'قد يسهم',
  'ربما',
];

const AI_TEMPLATE_CLICHES = [
  'مما لا شك فيه',
  'تجدر الإشارة إلى أن',
  'لا يخفى على أحد',
  'في عصرنا الحالي',
  'في ظل التطورات المتسارعة',
  'يلعب دورا محوريا',
  'على صعيد متصل',
  'من هذا المنطلق',
  'وفي الختام يمكن القول',
  'تعتبر هذه الظاهرة من أهم',
  'في نهاية المطاف',
  'يعد حجر الزاوية',
  'لا غنى عنه',
  'شريان الحياة',
  'نقلة نوعية كبرى',
  'بشكل ملحوظ للغاية',
];

const INFORMAL_OR_SUBJECTIVE_MARKERS = [
  'برأيي',
  'في رأيي الشخصي',
  'أعتقد أن',
  'أظن أن',
  'بصراحة',
  'طبعا',
  'جدا جدا',
  'بكل تأكيد',
  'عشان',
  'بس',
  'كده',
  'يعني',
  'إلخ',
  'هكذا دواليك',
  'يا ترى',
  'للأسف الشديد',
];

function normalizeArabicForMatch(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

function stripFootnoteMarkers(text: string): string {
  return text.replace(/\([٠-٩0-9]+\)/g, ' ');
}

function tokenizeWords(text: string): string[] {
  const cleaned = stripFootnoteMarkers(text)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s-]/g, ' ');
  return cleaned
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !/^[0-9٠-٩-]+$/.test(w));
}

function splitSentences(text: string): string[] {
  const clean = stripFootnoteMarkers(text)
    .replace(/(\d)\.(\d)/g, '$1DECIMAL$2')
    .replace(/([٠-٩])\.([٠-٩])/g, '$1DECIMAL$2');

  return clean
    .split(/(?:[.!؟؛\n]+)+/)
    .map((s) => s.replace(/DECIMAL/g, '.').trim())
    .filter((s) => tokenizeWords(s).length >= 3);
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => tokenizeWords(p).length >= 4);
}

function stripCommonArabicPrefixes(word: string): string {
  let w = word;
  if (/^[وفبكل]/.test(w) && w.length > 4) {
    w = w.slice(1);
  }
  if (w.startsWith('ال') && w.length > 4) {
    w = w.slice(2);
  }
  return w;
}

function isComplexAcademicWord(word: string): boolean {
  const stem = stripCommonArabicPrefixes(word);
  return stem.length >= 6;
}

function isNominalizationCandidate(rawWord: string): boolean {
  const w = stripCommonArabicPrefixes(normalizeArabicForMatch(rawWord));
  if (w.length < 5) return false;
  // Masdar / abstract nominal patterns in Arabic prose
  if (w.endsWith('يه') && w.length >= 6) return true; // -iyya (منهجية، موضوعية، إشكالية)
  if (w.endsWith('ات') && w.length >= 6) return true; // (تطبيقات، منهجيات، معطيات)
  if (/^ت.{3,}$/.test(w) && (w.includes('ي') || w.endsWith('ه'))) return true; // تفعيل، تحليل، توصيف
  if (/^است.{3,}$/.test(w)) return true; // استقراء، استنباط، استدامة
  if (/^م.{3,}ه$/.test(w) && w.length >= 6) return true; // مقاربة، مقارنة، معالجة
  if (w.endsWith('tion') || w.endsWith('ment') || w.endsWith('ity') || w.endsWith('ance')) return true;
  return false;
}

function countPhraseOccurrences(normalizedHaystack: string, phrases: string[]): DetectedLexicalHit[] {
  const results: DetectedLexicalHit[] = [];
  for (const rawPhrase of phrases) {
    const normPhrase = normalizeArabicForMatch(rawPhrase);
    if (!normPhrase) continue;
    let idx = 0;
    let count = 0;
    while (true) {
      const found = normalizedHaystack.indexOf(normPhrase, idx);
      if (found === -1) break;
      count += 1;
      idx = found + normPhrase.length;
    }
    if (count > 0) {
      results.push({
        phrase: rawPhrase,
        count,
        category: 'academic_term',
      });
    }
  }
  return results.sort((a, b) => b.count - a.count);
}

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function resolveMaturityTier(overall: number): {
  tier: AcademicMaturityTier;
  label: string;
  guidance: string;
} {
  if (overall >= 88) {
    return {
      tier: 'journal_grade',
      label: 'مستوى نشر محكم رفيع (Journal Grade)',
      guidance:
        'يُظهر النص توازناً عالياً بين الرزانة المعجمية، وتنوع تراكيب الجمل، والربط المنطقي، والاتساق المرجعي المؤهل للتحكيم الدولي.',
    };
  }
  if (overall >= 74) {
    return {
      tier: 'thesis_standard',
      label: 'مستوى أطروحة علمية متقدم (Graduate Thesis)',
      guidance:
        'البناء الأكاديمي متين ومناسب للرسائل الجامعية، ويمكن رفعه لمستوى الدوريات المحكمة عبر تقليل التكرار وزيادة الروابط السببية والتحفظ العلمي.',
    };
  }
  if (overall >= 58) {
    return {
      tier: 'needs_refinement',
      label: 'مستوى بحثي متوسط يحتاج لتعميق أسلوبي',
      guidance:
        'يحتوي النص على أفكار صالحة لكنه يفتقر إلى التنوع الإيقاعي أو المصطلحات المنهجية أو الكثافة المرجعية الكافية.',
    };
  }
  return {
    tier: 'draft_informal',
    label: 'مسودة أولية ضعيفة السجل الأكاديمي',
    guidance:
      'يحتاج النص إلى إعادة صياغة أكاديمية شاملة، وإزالة الصيغ الإنشائية والذاتية، وتدعيم الادعاءات بمصادر محكمة.',
  };
}

export function analyzeTextAcademicStatistics(
  rawText: string,
  footnotesCount = 0
): AcademicStatisticalMetrics {
  const trimmed = (rawText || '').trim();
  const words = tokenizeWords(trimmed);
  const totalWords = words.length;
  const normalizedWords = words.map((w) => stripCommonArabicPrefixes(normalizeArabicForMatch(w)));
  const uniqueWords = new Set(normalizedWords).size;

  const sentences = splitSentences(trimmed);
  const totalSentences = sentences.length;
  const paragraphs = splitParagraphs(trimmed);
  const totalParagraphs = paragraphs.length || (totalWords > 0 ? 1 : 0);

  if (totalWords === 0) {
    return {
      totalWords: 0,
      uniqueWords: 0,
      totalSentences: 0,
      totalParagraphs: 0,
      totalFootnotes: footnotesCount,
      typeTokenRatioPct: 0,
      guiraudRichnessIndex: 0,
      complexWordRatioPct: 0,
      avgSentenceLength: 0,
      sentenceLengthStdDev: 0,
      sentenceLengthCVPct: 0,
      avgParagraphWords: 0,
      academicTermsPer1k: 0,
      nominalizationRatioPct: 0,
      logicalConnectorsPer1k: 0,
      hedgingMarkersPer1k: 0,
      objectivityScorePct: 0,
      citationsPer100Words: 0,
      readabilityIndex: 0,
      aiClicheCount: 0,
      informalMarkersCount: 0,
      sentenceLengthBuckets: [
        { id: 'short', label: 'جمل قصيرة', rangeLabel: '≤ ١٠ كلمات', count: 0, percentage: 0 },
        { id: 'medium', label: 'جمل متوسطة مثالية', rangeLabel: '١١ – ٢٢ كلمة', count: 0, percentage: 0 },
        { id: 'long', label: 'جمل مركبة طويلة', rangeLabel: '٢٣ – ٣٥ كلمة', count: 0, percentage: 0 },
        { id: 'very_long', label: 'جمل مطولة جداً', rangeLabel: '> ٣٥ كلمة', count: 0, percentage: 0 },
      ],
      sentenceLengthsSeries: [],
      topAcademicTerms: [],
      topConnectors: [],
      detectedAiCliches: [],
      detectedInformalMarkers: [],
      scores: {
        overall: 0,
        academicTone: 0,
        lexicalRichness: 0,
        coherence: 0,
        structuralBalance: 0,
        evidenceDensity: 0,
      },
      maturityTier: 'draft_informal',
      maturityLabel: 'لا يوجد نص كافٍ للتحليل الإحصائي',
      maturityGuidance: 'أضف متناً أكاديمياً أو اختر صفحة مؤلفة لعرض المؤشرات الإحصائية التفصيلية.',
    };
  }

  // 1. Lexical diversity & complexity
  const typeTokenRatioPct = Number(((uniqueWords / totalWords) * 100).toFixed(1));
  // Guiraud's RTTR (V / sqrt(N)) is robust across both 350-word pages and 10,000-word books!
  const guiraudRichnessIndex = Number((uniqueWords / Math.sqrt(totalWords)).toFixed(2));
  const complexWordsCount = words.filter(isComplexAcademicWord).length;
  const complexWordRatioPct = Number(((complexWordsCount / totalWords) * 100).toFixed(1));

  // 2. Sentence length distribution & rhythm variance
  const sentenceLengthsSeries = sentences.map((s) => tokenizeWords(s).length);
  const effectiveSentCount = sentenceLengthsSeries.length || 1;
  const avgSentenceLength = Number(
    (
      sentenceLengthsSeries.reduce((a, b) => a + b, 0) / effectiveSentCount
    ).toFixed(1)
  );
  const variance =
    sentenceLengthsSeries.reduce((sum, len) => sum + Math.pow(len - avgSentenceLength, 2), 0) /
    effectiveSentCount;
  const sentenceLengthStdDev = Number(Math.sqrt(variance).toFixed(1));
  const sentenceLengthCVPct =
    avgSentenceLength > 0 ? Number(((sentenceLengthStdDev / avgSentenceLength) * 100).toFixed(1)) : 0;

  let shortCount = 0;
  let mediumCount = 0;
  let longCount = 0;
  let veryLongCount = 0;
  for (const len of sentenceLengthsSeries) {
    if (len <= 10) shortCount += 1;
    else if (len <= 22) mediumCount += 1;
    else if (len <= 35) longCount += 1;
    else veryLongCount += 1;
  }

  const sentenceLengthBuckets: SentenceLengthBucket[] = [
    {
      id: 'short',
      label: 'جمل قصيرة',
      rangeLabel: '≤ ١٠ كلمات',
      count: shortCount,
      percentage: Math.round((shortCount / effectiveSentCount) * 100),
    },
    {
      id: 'medium',
      label: 'جمل متوسطة متوازنة',
      rangeLabel: '١١ – ٢٢ كلمة',
      count: mediumCount,
      percentage: Math.round((mediumCount / effectiveSentCount) * 100),
    },
    {
      id: 'long',
      label: 'جمل مركبة تحليلية',
      rangeLabel: '٢٣ – ٣٥ كلمة',
      count: longCount,
      percentage: Math.round((longCount / effectiveSentCount) * 100),
    },
    {
      id: 'very_long',
      label: 'جمل مطولة تحتاج تقسيماً',
      rangeLabel: '> ٣٥ كلمة',
      count: veryLongCount,
      percentage: Math.round((veryLongCount / effectiveSentCount) * 100),
    },
  ];

  const avgParagraphWords = Math.round(totalWords / totalParagraphs);

  // 3. Stylometric lexicon & register detection
  const normText = normalizeArabicForMatch(stripFootnoteMarkers(trimmed));

  const academicTermHits = countPhraseOccurrences(normText, ACADEMIC_LEXICON_STEMS).map((h) => ({
    ...h,
    category: 'academic_term' as const,
  }));
  const academicTotalCount = academicTermHits.reduce((s, h) => s + h.count, 0);
  const academicTermsPer1k = Number(((academicTotalCount / totalWords) * 1000).toFixed(1));

  const nominalCount = words.filter(isNominalizationCandidate).length;
  const nominalizationRatioPct = Number(((nominalCount / totalWords) * 100).toFixed(1));

  const connectorHits = countPhraseOccurrences(normText, LOGICAL_CONNECTORS).map((h) => ({
    ...h,
    category: 'connector' as const,
  }));
  const connectorsTotal = connectorHits.reduce((s, h) => s + h.count, 0);
  const logicalConnectorsPer1k = Number(((connectorsTotal / totalWords) * 1000).toFixed(1));

  const hedgingHits = countPhraseOccurrences(normText, ACADEMIC_HEDGING_MARKERS).map((h) => ({
    ...h,
    category: 'hedging' as const,
  }));
  const hedgingTotal = hedgingHits.reduce((s, h) => s + h.count, 0);
  const hedgingMarkersPer1k = Number(((hedgingTotal / totalWords) * 1000).toFixed(1));

  const clicheHits = countPhraseOccurrences(normText, AI_TEMPLATE_CLICHES).map((h) => ({
    ...h,
    category: 'ai_cliche' as const,
  }));
  const aiClicheCount = clicheHits.reduce((s, h) => s + h.count, 0);

  const informalHits = countPhraseOccurrences(normText, INFORMAL_OR_SUBJECTIVE_MARKERS).map((h) => ({
    ...h,
    category: 'informal' as const,
  }));
  const exclamationsCount = (trimmed.match(/!/g) || []).length;
  const informalMarkersCount =
    informalHits.reduce((s, h) => s + h.count, 0) + exclamationsCount;

  // Objectivity score: penalizes subjective/informal cues and ungrounded hyperbole
  const informalPenaltyPer1k = (informalMarkersCount / totalWords) * 1000;
  const clichePenaltyPer1k = (aiClicheCount / totalWords) * 1000;
  const objectivityScorePct = clampScore(
    96 - informalPenaltyPer1k * 4.5 - clichePenaltyPer1k * 2.5 + Math.min(4, hedgingMarkersPer1k * 0.4)
  );

  // Evidence / Citation density
  const inlineMarkersCount = (trimmed.match(/\([٠-٩0-9]+\)/g) || []).length;
  const effectiveCitations = Math.max(footnotesCount, inlineMarkersCount);
  const citationsPer100Words = Number(((effectiveCitations / totalWords) * 100).toFixed(2));

  // Arabic Academic Readability Calibration (0-100):
  // Rewards 14-24 avg sentence length and 22-45% complex academic words
  const sentPenalty =
    avgSentenceLength < 11
      ? (11 - avgSentenceLength) * 2.5
      : avgSentenceLength > 28
        ? (avgSentenceLength - 28) * 1.8
        : 0;
  const readabilityIndex = clampScore(
    86 - sentPenalty - Math.max(0, veryLongCount / effectiveSentCount - 0.15) * 40
  );

  // 4. Five Calibrated Radar Dimensions (0–100)
  // A) Academic Tone (vocabulary density + nominalization + hedging + objectivity - clichés)
  const academicTone = clampScore(
    45 +
      Math.min(24, academicTermsPer1k * 0.72) +
      Math.min(16, nominalizationRatioPct * 0.75) +
      Math.min(10, hedgingMarkersPer1k * 1.1) +
      (objectivityScorePct - 70) * 0.25 -
      aiClicheCount * 3.5 -
      informalMarkersCount * 4
  );

  // B) Lexical Richness (Guiraud's RTTR target ~ 7.5–13.5, plus complex stem ratio)
  const guiraudNormalized = clampScore((guiraudRichnessIndex / 11.5) * 78);
  const complexityBonus = Math.min(22, complexWordRatioPct * 0.65);
  const lexicalRichness = clampScore(guiraudNormalized + complexityBonus);

  // C) Logical Coherence (connectors density + balanced paragraph length 55-140 words)
  const paraScore =
    avgParagraphWords >= 50 && avgParagraphWords <= 145
      ? 24
      : avgParagraphWords < 50
        ? Math.max(8, (avgParagraphWords / 50) * 24)
        : Math.max(10, 24 - (avgParagraphWords - 145) * 0.12);
  const coherence = clampScore(
    42 + Math.min(34, logicalConnectorsPer1k * 2.2) + paraScore
  );

  // D) Structural Balance / Natural Human Cadence (CV% between 24% and 62% is natural!)
  const cvBonus =
    sentenceLengthCVPct >= 24 && sentenceLengthCVPct <= 65
      ? 35
      : sentenceLengthCVPct < 24
        ? Math.max(8, (sentenceLengthCVPct / 24) * 35)
        : Math.max(14, 35 - (sentenceLengthCVPct - 65) * 0.45);
  const meanLenBonus =
    avgSentenceLength >= 13 && avgSentenceLength <= 24
      ? 35
      : avgSentenceLength < 13
        ? Math.max(10, (avgSentenceLength / 13) * 35)
        : Math.max(12, 35 - (avgSentenceLength - 24) * 1.6);
  const mediumShareBonus = Math.min(30, (mediumCount / effectiveSentCount) * 52);
  const structuralBalance = clampScore(cvBonus + meanLenBonus + mediumShareBonus);

  // E) Evidence Density (ideal academic page has ~0.5 to 1.2 citations per 100 words, i.e., 2-3 per 350 words)
  const evidenceDensity =
    effectiveCitations === 0
      ? 24
      : citationsPer100Words >= 0.45 && citationsPer100Words <= 1.6
        ? clampScore(78 + Math.min(22, effectiveCitations * 7))
        : citationsPer100Words < 0.45
          ? clampScore(42 + (citationsPer100Words / 0.45) * 40)
          : clampScore(88);

  const overall = clampScore(
    academicTone * 0.28 +
      lexicalRichness * 0.2 +
      coherence * 0.18 +
      structuralBalance * 0.16 +
      evidenceDensity * 0.18
  );

  const maturity = resolveMaturityTier(overall);

  return {
    totalWords,
    uniqueWords,
    totalSentences,
    totalParagraphs,
    totalFootnotes: footnotesCount,
    typeTokenRatioPct,
    guiraudRichnessIndex,
    complexWordRatioPct,
    avgSentenceLength,
    sentenceLengthStdDev,
    sentenceLengthCVPct,
    avgParagraphWords,
    academicTermsPer1k,
    nominalizationRatioPct,
    logicalConnectorsPer1k,
    hedgingMarkersPer1k,
    objectivityScorePct,
    citationsPer100Words,
    readabilityIndex,
    aiClicheCount,
    informalMarkersCount,
    sentenceLengthBuckets,
    sentenceLengthsSeries: sentenceLengthsSeries.slice(0, 60),
    topAcademicTerms: academicTermHits.slice(0, 8),
    topConnectors: connectorHits.slice(0, 8),
    detectedAiCliches: clicheHits,
    detectedInformalMarkers: informalHits,
    scores: {
      overall,
      academicTone,
      lexicalRichness,
      coherence,
      structuralBalance,
      evidenceDensity,
    },
    maturityTier: maturity.tier,
    maturityLabel: maturity.label,
    maturityGuidance: maturity.guidance,
  };
}

export function analyzeManuscriptStatistics(
  pages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>
): AcademicStatisticalMetrics {
  const combinedText = pages.map((p) => p.content || '').join('\n\n');
  const totalFootnotes = pages.reduce((sum, p) => sum + (p.footnotes?.length || 0), 0);
  const aggregate = analyzeTextAcademicStatistics(combinedText, totalFootnotes);

  const pageBreakdown: PageStatisticalSummary[] = pages.map((pg, idx) => {
    const pgStats = analyzeTextAcademicStatistics(pg.content || '', pg.footnotes?.length || 0);
    return {
      pageId: pg.id,
      pageNumber: displayPageNumById?.get(pg.id) ?? pg.pageNumber ?? idx + 1,
      sectionTitle: pg.sectionTitle?.trim() || `صفحة ${toArabicIndic(idx + 1)}`,
      wordCount: pgStats.totalWords,
      overallScore: pgStats.scores.overall,
      lexicalRichnessScore: pgStats.scores.lexicalRichness,
      academicToneScore: pgStats.scores.academicTone,
      coherenceScore: pgStats.scores.coherence,
      structuralBalanceScore: pgStats.scores.structuralBalance,
      evidenceDensityScore: pgStats.scores.evidenceDensity,
      sentenceCount: pgStats.totalSentences,
      avgSentenceLength: pgStats.avgSentenceLength,
      footnotesCount: pg.footnotes?.length || 0,
      aiClicheCount: pgStats.aiClicheCount,
    };
  });

  return {
    ...aggregate,
    pageBreakdown,
  };
}

export function exportStatisticalReportCsv(
  metrics: AcademicStatisticalMetrics,
  scopeTitle: string
): void {
  const rows: Array<[string, string]> = [
    ['نطاق التحليل', scopeTitle],
    ['المستوى العام للنص الأكاديمي (من ١٠٠)', String(metrics.scores.overall)],
    ['تصنيف النضج الأكاديمي', metrics.maturityLabel],
    ['درجة الرزانة الأسلوبية والموضوعية', String(metrics.scores.academicTone)],
    ['درجة التنوع والغنى المعجمي', String(metrics.scores.lexicalRichness)],
    ['درجة الترابط المنطقي والسببي', String(metrics.scores.coherence)],
    ['درجة التوازن البنيوي والإيقاع البشري', String(metrics.scores.structuralBalance)],
    ['درجة كثافة التوثيق المرجعي', String(metrics.scores.evidenceDensity)],
    ['إجمالي الكلمات', String(metrics.totalWords)],
    ['المفردات الفريدة (جذور)', String(metrics.uniqueWords)],
    ['نسبة التنوع المعجمي TTR (%)', String(metrics.typeTokenRatioPct)],
    ['مؤشر غيراود للغنى المعجمي (RTTR)', String(metrics.guiraudRichnessIndex)],
    ['نسبة الألفاظ المعقدة (%)', String(metrics.complexWordRatioPct)],
    ['إجمالي الجمل', String(metrics.totalSentences)],
    ['متوسط طول الجملة (كلمة)', String(metrics.avgSentenceLength)],
    ['الانحراف المعياري لطول الجمل', String(metrics.sentenceLengthStdDev)],
    ['معامل التباين الإيقاعي للجمل CV (%)', String(metrics.sentenceLengthCVPct)],
    ['إجمالي الفقرات', String(metrics.totalParagraphs)],
    ['متوسط طول الفقرة (كلمة)', String(metrics.avgParagraphWords)],
    ['المصطلحات الأكاديمية (لكل ١٠٠٠ كلمة)', String(metrics.academicTermsPer1k)],
    ['كثافة المصادر الاسمية التجريدية (%)', String(metrics.nominalizationRatioPct)],
    ['الروابط المنطقية (لكل ١٠٠٠ كلمة)', String(metrics.logicalConnectorsPer1k)],
    ['مؤشرات التحفظ العلمي (لكل ١٠٠٠ كلمة)', String(metrics.hedgingMarkersPer1k)],
    ['مؤشر الموضوعية والحياد (%)', String(metrics.objectivityScorePct)],
    ['كثافة الاستشهاد المرجعي (لكل ١٠٠ كلمة)', String(metrics.citationsPer100Words)],
    ['الكليشيهات النمطية المرصودة', String(metrics.aiClicheCount)],
    ['العبارات الذاتية أو غير الرسمية', String(metrics.informalMarkersCount)],
  ];

  const csvLines = ['"المؤشر الإحصائي","القيمة"'];
  for (const [k, v] of rows) {
    csvLines.push(`"${k.replace(/"/g, '""')}","${v.replace(/"/g, '""')}"`);
  }

  if (metrics.pageBreakdown && metrics.pageBreakdown.length > 0) {
    csvLines.push('');
    csvLines.push('"رقم الصفحة","المبحث","الكلمات","المؤشر العام","الرزانة","الغنى المعجمي","الترابط","الإيقاع","التوثيق","الحواشي","الكليشيهات"');
    for (const pg of metrics.pageBreakdown) {
      csvLines.push(
        [
          pg.pageNumber,
          `"${pg.sectionTitle.replace(/"/g, '""')}"`,
          pg.wordCount,
          pg.overallScore,
          pg.academicToneScore,
          pg.lexicalRichnessScore,
          pg.coherenceScore,
          pg.structuralBalanceScore,
          pg.evidenceDensityScore,
          pg.footnotesCount,
          pg.aiClicheCount,
        ].join(',')
      );
    }
  }

  const blob = new Blob(['\ufeff' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `academic_statistical_analysis_${Date.now()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
