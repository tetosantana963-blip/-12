import type {
  AcademicProject,
  AcademicSource,
  AlternativeSourceSuggestion,
  Chapter,
  CitationMonitorSummary,
  CitationStyle,
  ManuscriptPage,
  NearLimitCitationWarning,
  OverusedCitationAlert,
  OverusedCitationOccurrence,
} from '../types/academic';

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicIndic(num: number): string {
  return String(num)
    .split('')
    .map((ch) => {
      const idx = Number(ch);
      return Number.isNaN(idx) ? ch : ARABIC_DIGITS[idx];
    })
    .join('');
}

export interface CitationStyleMeta {
  id: CitationStyle;
  shortLabel: string;
  label: string;
  description: string;
  sampleFootnote: string;
  sampleReference: string;
}

export const CITATION_STYLE_OPTIONS: CitationStyleMeta[] = [
  {
    id: 'apa7',
    shortLabel: 'APA 7',
    label: 'APA — الإصدار السابع (APA 7th)',
    description: 'يركز على المؤلف وسنة النشر؛ معتمد في العلوم التربوية والاجتماعية والنفسية.',
    sampleFootnote: 'العنزي، خالد (٢٠٢٣). التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية، ص ٤٥.',
    sampleReference: 'العنزي، خالد (٢٠٢٣). التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية.',
  },
  {
    id: 'mla',
    shortLabel: 'MLA 9',
    label: 'MLA — الإصدار التاسع (MLA 9th)',
    description: 'يركز على المؤلف وعنوان العمل والصفحات؛ معتمد في الآداب واللغات والعلوم الإنسانية.',
    sampleFootnote: 'العنزي، خالد. «التحول المعرفي في الجامعات العربية». مجلة العلوم الإنسانية، ٢٠٢٣، ص ٤٥.',
    sampleReference: 'العنزي، خالد. «التحول المعرفي في الجامعات العربية». مجلة العلوم الإنسانية، ٢٠٢٣.',
  },
  {
    id: 'chicago',
    shortLabel: 'Chicago',
    label: 'Chicago — نظام شيكاغو (Notes & Bibliography)',
    description: 'مختص بالحواشي السفلية التفصيلية وقائمة المراجع؛ معتمد في التاريخ والفلسفة والأطروحات.',
    sampleFootnote: 'خالد العنزي، «التحول المعرفي في الجامعات العربية»، مجلة العلوم الإنسانية (٢٠٢٣): ٤٥.',
    sampleReference: 'العنزي، خالد. «التحول المعرفي في الجامعات العربية». مجلة العلوم الإنسانية (٢٠٢٣).',
  },
  {
    id: 'arabic_academic',
    shortLabel: 'المنهج العربي',
    label: 'المنهج الأكاديمي العربي (الحواشي المرقمة)',
    description: 'النسق الكلاسيكي العربي: (المؤلف، العنوان، دار النشر أو المجلة، السنة، رقم الصفحة).',
    sampleFootnote: 'خالد العنزي، التحول المعرفي في الجامعات العربية، مجلة العلوم الإنسانية، ٢٠٢٣، ص ٤٥.',
    sampleReference: 'خالد العنزي، التحول المعرفي في الجامعات العربية، مجلة العلوم الإنسانية، ٢٠٢٣.',
  },
  {
    id: 'ieee',
    shortLabel: 'IEEE',
    label: 'IEEE الهندسي المرقم',
    description: 'معتمد في علوم الحاسب والهندسة والذكاء الاصطناعي بأرقام مرجعية متسلسلة.',
    sampleFootnote: 'خ. العنزي، «التحول المعرفي في الجامعات العربية»، مجلة العلوم الإنسانية، ٢٠٢٣، ص ٤٥.',
    sampleReference: 'خ. العنزي، «التحول المعرفي في الجامعات العربية»، مجلة العلوم الإنسانية، ٢٠٢٣.',
  },
  {
    id: 'harvard',
    shortLabel: 'Harvard',
    label: 'نظام هارفارد (Harvard)',
    description: 'نظام المؤلف والتاريخ المرن المستخدم في الأبحاث الإدارية والاقتصادية.',
    sampleFootnote: 'العنزي، خالد (٢٠٢٣) «التحول المعرفي في الجامعات العربية»، مجلة العلوم الإنسانية، ص ٤٥.',
    sampleReference: 'العنزي، خالد (٢٠٢٣) «التحول المعرفي في الجامعات العربية»، مجلة العلوم الإنسانية.',
  },
  {
    id: 'vancouver',
    shortLabel: 'Vancouver',
    label: 'نظام فانكوفر الطبي المرقم (Vancouver / ICMJE)',
    description: 'معتمد في العلوم الطبية والصحية والصيدلانية بترقيم متسلسل حسب الظهور الأول.',
    sampleFootnote: 'العنزي خ. التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية؛ ٢٠٢٣، ص ٤٥.',
    sampleReference: 'العنزي خ. التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية. ٢٠٢٣.',
  },
  {
    id: 'ama',
    shortLabel: 'AMA 11th',
    label: 'نظام الجمعية الطبية الأمريكية (AMA 11th)',
    description: 'معيار الدوريات السريرية والطبية الأمريكية بالترقيم التسلسلي العلوي وقائمة مرقمة.',
    sampleFootnote: 'العنزي خ. التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية. ٢٠٢٣: ٤٥.',
    sampleReference: 'العنزي خ. التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية. ٢٠٢٣.',
  },
  {
    id: 'acs',
    shortLabel: 'ACS',
    label: 'نظام الجمعية الكيميائية الأمريكية (ACS)',
    description: 'معتمد في الكيمياء وعلوم المواد والعلوم التطبيقية بالأرقام التسلسلية.',
    sampleFootnote: 'العنزي، خالد. التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية، ٢٠٢٣، ص ٤٥.',
    sampleReference: 'العنزي، خالد. التحول المعرفي في الجامعات العربية. مجلة العلوم الإنسانية ٢٠٢٣.',
  },
  {
    id: 'oscola',
    shortLabel: 'OSCOLA',
    label: 'نظام أكسفورد للاستشهاد القانوني (OSCOLA 4th)',
    description: 'المعيار الدولي للدراسات القانونية والتشريعية والأحكام القضائية في الحواشي.',
    sampleFootnote: 'خالد العنزي، «التحول المعرفي في الجامعات العربية» (٢٠٢٣) مجلة العلوم الإنسانية ٤٥.',
    sampleReference: 'العنزي خالد، «التحول المعرفي في الجامعات العربية» (مجلة العلوم الإنسانية ٢٠٢٣).',
  },
  {
    id: 'turabian',
    shortLabel: 'Turabian 9',
    label: 'نظام تورابيان للأطروحات (Turabian 9th)',
    description: 'النسخة الأكاديمية المعتمدة لرسائل الماجستير والدكتوراه المشتقة من شيكاغو.',
    sampleFootnote: 'خالد العنزي، «التحول المعرفي في الجامعات العربية»، مجلة العلوم الإنسانية (٢٠٢٣): ٤٥.',
    sampleReference: 'العنزي، خالد. «التحول المعرفي في الجامعات العربية». مجلة العلوم الإنسانية، ٢٠٢٣.',
  },
];

export function getCitationStyleLabel(style: CitationStyle): string {
  return CITATION_STYLE_OPTIONS.find((item) => item.id === style)?.label || CITATION_STYLE_OPTIONS[3].label;
}

export function getCitationStyleShortLabel(style: CitationStyle): string {
  return CITATION_STYLE_OPTIONS.find((item) => item.id === style)?.shortLabel || 'المنهج العربي';
}

export const MAX_REFERENCES_PER_PAGE = 3;
export const MAX_CITATIONS_PER_SOURCE = 1;

const EGYPTIAN_INSTITUTION_REGEX =
  /مصر|القاهرة|الإسكندرية|الجيزة|المنصورة|أسيوط|بني سويف|عين شمس|الأزهر|حلوان|طنطا|الزقازيق|المنوفية|بنها|كفر الشيخ|سوهاج|أسوان|قناة السويس|الفيوم|المنيا|الأكاديمية العربية|المركز القومي|بنك المعرفة المصري|10\.21608|ekb\.eg|egypt|cairo|alexandria|ain shams|al-azhar|mansoura|assiut|helwan|tanta|zagazig|beni-suef|benha|fayoum|minia|sohag|menoufia|aswan|suez canal|kafrelsheikh|damanhour|damietta|port said|british university in egypt|american university in cairo|zewail|nile university|sadat academy|\bEG\b/i;

export function isEgyptianScholarSource(
  source: Pick<
    AcademicSource,
    'title' | 'authors' | 'publicationPlace' | 'publisherOrJournal' | 'databaseProvider' | 'doiOrUrl' | 'analyticalSummary'
  > & { isEgyptianScholar?: boolean; scholarAffiliation?: string }
): boolean {
  if (typeof source.isEgyptianScholar === 'boolean') return source.isEgyptianScholar;
  const text = `${source.publicationPlace || ''} ${source.publisherOrJournal || ''} ${source.databaseProvider || ''} ${source.doiOrUrl || ''} ${source.authors || ''} ${source.scholarAffiliation || ''} ${source.analyticalSummary || ''}`;
  return EGYPTIAN_INSTITUTION_REGEX.test(text);
}

export function detectSourceLanguage(
  source: Pick<AcademicSource, 'language' | 'title' | 'authors'>
): 'ar' | 'foreign' {
  if (source.language === 'ar' || source.language === 'foreign') {
    return source.language;
  }
  const text = `${source.title || ''} ${source.authors || ''}`;
  const arabicChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (text.match(/[a-zA-Z]/g) || []).length;
  return arabicChars >= latinChars && arabicChars > 0 ? 'ar' : 'foreign';
}

export interface SourceBalanceStats {
  total: number;
  arabicCount: number;
  foreignCount: number;
  arabicPct: number;
  foreignPct: number;
  neededArabicToBalance: number;
  neededForeignToBalance: number;
  isBalanced: boolean;
}

export function computeSourceBalance(sources: AcademicSource[]): SourceBalanceStats {
  const total = sources.length;
  if (total === 0) {
    return {
      total: 0,
      arabicCount: 0,
      foreignCount: 0,
      arabicPct: 0,
      foreignPct: 0,
      neededArabicToBalance: 3,
      neededForeignToBalance: 2,
      isBalanced: false,
    };
  }
  let arabicCount = 0;
  let foreignCount = 0;
  for (const s of sources) {
    if (detectSourceLanguage(s) === 'ar') arabicCount += 1;
    else foreignCount += 1;
  }
  const arabicPct = Math.round((arabicCount / total) * 100);
  const foreignPct = 100 - arabicPct;

  // Target 60% Arabic / 40% Foreign (ratio 3:2)
  const targetTotal = Math.max(total, Math.ceil(arabicCount / 0.6), Math.ceil(foreignCount / 0.4));
  const neededArabicToBalance = Math.max(0, Math.round(targetTotal * 0.6) - arabicCount);
  const neededForeignToBalance = Math.max(0, Math.round(targetTotal * 0.4) - foreignCount);
  const isBalanced = total >= 5 && Math.abs(arabicPct - 60) <= 7;

  return {
    total,
    arabicCount,
    foreignCount,
    arabicPct,
    foreignPct,
    neededArabicToBalance,
    neededForeignToBalance,
    isBalanced,
  };
}

export interface ArabicDiversityStats {
  arabicTotal: number;
  distinctPlacesCount: number;
  distinctPublishersCount: number;
  egyptianScholarsCount: number;
  places: string[];
  isDiverse: boolean;
}

export function computeArabicDiversityStats(sources: AcademicSource[]): ArabicDiversityStats {
  const arabicSources = sources.filter((s) => detectSourceLanguage(s) === 'ar');
  const placeSet = new Set<string>();
  const publisherSet = new Set<string>();
  let egyptianScholarsCount = 0;

  for (const s of arabicSources) {
    const rawPlace = (s.publicationPlace || '').trim();
    if (rawPlace && rawPlace !== 'د.م' && rawPlace !== 'غير محدد') {
      placeSet.add(rawPlace);
    }
    const rawPub = (s.publisherOrJournal || '').trim();
    if (rawPub && rawPub !== 'دار نشر أكاديمية' && rawPub !== 'مجلة علمية محكمة') {
      publisherSet.add(rawPub);
    }
    if (isEgyptianScholarSource(s)) {
      egyptianScholarsCount += 1;
    }
  }

  // Diverse if fewer than 3 Arabic sources or spans at least 2 geographic places / publishers
  const isDiverse =
    arabicSources.length < 3 ||
    (placeSet.size >= 2 && publisherSet.size >= 2) ||
    publisherSet.size >= Math.min(3, arabicSources.length);

  return {
    arabicTotal: arabicSources.length,
    distinctPlacesCount: placeSet.size,
    distinctPublishersCount: publisherSet.size,
    egyptianScholarsCount,
    places: Array.from(placeSet),
    isDiverse,
  };
}

export function countSourceCitationUsages(
  pages: ManuscriptPage[],
  sources: AcademicSource[]
): Map<string, number> {
  const counts = new Map<string, number>();
  const titleMap = new Map<string, string>();
  for (const s of sources) {
    counts.set(s.id, 0);
    titleMap.set(s.title.trim().toLowerCase(), s.id);
  }

  for (const page of pages) {
    for (const fn of page.footnotes || []) {
      const matchedId =
        (fn.sourceId && counts.has(fn.sourceId) ? fn.sourceId : undefined) ||
        (fn.sourceTitle ? titleMap.get(fn.sourceTitle.trim().toLowerCase()) : undefined);
      if (matchedId) {
        counts.set(matchedId, (counts.get(matchedId) || 0) + 1);
      }
    }
  }
  return counts;
}

export interface SourcePageLocation {
  pageId: string;
  pageNumber: number;
}

export function getSourcePageLocations(
  pages: ManuscriptPage[],
  sources: AcademicSource[]
): Map<string, SourcePageLocation[]> {
  const locations = new Map<string, SourcePageLocation[]>();
  const titleMap = new Map<string, string>();
  for (const s of sources) {
    locations.set(s.id, []);
    titleMap.set(s.title.trim().toLowerCase(), s.id);
  }

  for (const page of pages) {
    for (const fn of page.footnotes || []) {
      const matchedId =
        (fn.sourceId && locations.has(fn.sourceId) ? fn.sourceId : undefined) ||
        (fn.sourceTitle ? titleMap.get(fn.sourceTitle.trim().toLowerCase()) : undefined);
      if (matchedId) {
        const list = locations.get(matchedId) || [];
        list.push({ pageId: page.id, pageNumber: page.pageNumber });
        locations.set(matchedId, list);
      }
    }
  }
  return locations;
}

export function canCiteSourceOnPage(
  sourceId: string,
  targetPageId: string,
  pages: ManuscriptPage[],
  sources: AcademicSource[]
): { allowed: boolean; reason?: string } {
  const targetPage = pages.find((p) => p.id === targetPageId);
  if (targetPage && (targetPage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE) {
    return {
      allowed: false,
      reason: `بلغت الصفحة ص ${toArabicIndic(targetPage.pageNumber)} الحد الأقصى المسموح به (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة الواحدة).`,
    };
  }

  const locations = getSourcePageLocations(pages, sources);
  const usedList = locations.get(sourceId) || [];
  if (usedList.length > 0) {
    const firstPg = usedList[0];
    if (firstPg.pageId === targetPageId) {
      return {
        allowed: false,
        reason: `المرجع مستخدم بالفعل في هذه الصفحة (ص ${toArabicIndic(firstPg.pageNumber)})؛ يُمنع تكراره.`,
      };
    }
    return {
      allowed: false,
      reason: `المرجع مستخدم في الصفحة ص ${toArabicIndic(firstPg.pageNumber)}؛ يُمنع مشاركة المرجع الواحد بين صفحات البحث الأخرى.`,
    };
  }

  return { allowed: true };
}

export interface ManuscriptCitationValidation {
  overThreePages: ManuscriptPage[];
  sharedSources: Array<{ source: AcademicSource; pageNumbers: number[] }>;
  isCompliant: boolean;
}

export function validateManuscriptCitationRules(
  pages: ManuscriptPage[],
  sources: AcademicSource[]
): ManuscriptCitationValidation {
  const overThreePages = pages.filter((p) => (p.footnotes?.length || 0) > MAX_REFERENCES_PER_PAGE);
  const locations = getSourcePageLocations(pages, sources);
  const sharedSources: Array<{ source: AcademicSource; pageNumbers: number[] }> = [];

  for (const s of sources) {
    const locs = locations.get(s.id) || [];
    if (locs.length > MAX_CITATIONS_PER_SOURCE) {
      sharedSources.push({
        source: s,
        pageNumbers: Array.from(new Set(locs.map((l) => l.pageNumber))).sort((a, b) => a - b),
      });
    }
  }

  return {
    overThreePages,
    sharedSources,
    isCompliant: overThreePages.length === 0 && sharedSources.length === 0,
  };
}

export const MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT = 3;

function normalizeCitationComparisonKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[«»""''()\[\]{}.,،؛:!?/\\\-–—_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFootnoteMarkerAndPageSuffix(rawText: string): string {
  return (rawText || '')
    .replace(/^\s*\([٠-٩0-9]+\)\s*/, '')
    .replace(/(?:[،,.\s]+|^)(?:ص+|p\.?|pp\.?)\s*[٠-٩0-9]+(?:\s*[-–]\s*[٠-٩0-9]+)?\.?\s*$/i, '')
    .replace(/:\s*[٠-٩0-9]+(?:\s*[-–]\s*[٠-٩0-9]+)?\.?\s*$/, '')
    .trim();
}

function extractCitationKeywords(text: string): Set<string> {
  const stopWords = new Set([
    'في', 'من', 'على', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'دراسة', 'تحليل', 'حول', 'دور', 'أثر',
    'the', 'and', 'for', 'with', 'from', 'into', 'study', 'analysis', 'towards', 'approach',
  ]);
  const tokens = normalizeCitationComparisonKey(text).split(' ');
  const out = new Set<string>();
  for (const tok of tokens) {
    if (tok.length >= 3 && !stopWords.has(tok)) {
      out.add(tok);
    }
  }
  return out;
}

function toAuthorsString(authors: unknown): string {
  if (Array.isArray(authors)) {
    return authors.filter(Boolean).map(String).join('؛ ');
  }
  return typeof authors === 'string' ? authors : '';
}

function extractInlineMentionsForSource(content: string, source: AcademicSource): string[] {
  if (!content) return [];

  // Preserve parentheses while removing diacritics so inline regex matches and returns exact substring
  const cleanRaw = content.replace(/[\u064B-\u065F\u0670]/g, '');
  const matchedSpans: Array<{ start: number; end: number; text: string }> = [];

  const addSpanIfUnique = (start: number, text: string) => {
    const end = start + text.length;
    const overlaps = matchedSpans.some(
      (s) => Math.max(s.start, start) < Math.min(s.end, end)
    );
    if (!overlaps) {
      matchedSpans.push({ start, end, text });
    }
  };

  // Match parenthetical or narrative author + year pattern e.g. (العنزي، ٢٠٢٣) or (Creswell, 2023)
  const rawYear = String(source.year || '').replace(/[^\d٠-٩]/g, '');
  if (rawYear.length >= 4) {
    const westernYear = rawYear.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const arabicYear = westernYear.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

    const honorifics = new Set(['دكتور', 'أستاذ', 'الدكتور', 'الأستاذ', 'استاذ', 'الاستاذ', 'باحث', 'prof', 'dr']);
    const firstAuthor = toAuthorsString(source.authors).split(/[؛;,]/)[0]?.trim() || '';
    const authorTokens = normalizeCitationComparisonKey(firstAuthor)
      .split(' ')
      .filter((t) => t.length >= 3 && !honorifics.has(t));
    const candidateTokens = Array.from(
      new Set([authorTokens[authorTokens.length - 1], authorTokens[0]].filter(Boolean) as string[])
    );

    if (candidateTokens.length > 0) {
      const yearPattern = `(?:${westernYear}|${arabicYear})`;
      for (const token of candidateTokens) {
        const escapedAuthor = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const parenRegex = new RegExp(
          `\\([^\\)\\n]{0,65}${escapedAuthor}[^\\)\\n]{0,40}${yearPattern}[^\\)\\n]{0,30}\\)`,
          'gi'
        );
        for (const m of cleanRaw.matchAll(parenRegex)) {
          if (typeof m.index === 'number') addSpanIfUnique(m.index, m[0]);
        }

        const narrativeRegex = new RegExp(
          `${escapedAuthor}[^\\.\\n]{0,28}\\(\\s*${yearPattern}[^\\)\\n]{0,20}\\)`,
          'gi'
        );
        for (const m2 of cleanRaw.matchAll(narrativeRegex)) {
          if (typeof m2.index === 'number') addSpanIfUnique(m2.index, m2[0]);
        }
      }
    }
  }

  // Fallback: explicit full title mention in prose if no author+year matches were found on this page
  if (matchedSpans.length === 0) {
    const normalizedContent = normalizeCitationComparisonKey(content);
    const titleKey = normalizeCitationComparisonKey(source.title);
    if (titleKey.length >= 16 && normalizedContent.includes(titleKey)) {
      return [source.title.trim()];
    }
  }

  return matchedSpans
    .sort((a, b) => a.start - b.start)
    .map((s) => s.text);
}

/**
 * Real-time manuscript citation watchdog:
 * Scans all pages' footnotes and inline parenthetical/narrative citations to report:
 * - `overusedAlerts`: references exceeding `threshold` (default > 3) with ranked diverse alternatives
 * - `nearLimitSources`: references currently sitting right at `threshold` (= 3) as early warnings
 */
export function analyzeManuscriptCitationMonitor(
  orderedPages: ManuscriptPage[],
  sources: AcademicSource[],
  displayPageNumById?: Map<string, number>,
  threshold = MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT
): CitationMonitorSummary {
  if (orderedPages.length === 0) {
    return {
      overusedAlerts: [],
      nearLimitSources: [],
      totalUniqueReferencesUsed: 0,
      totalCitationsAnalyzed: 0,
    };
  }

  const sourceById = new Map<string, AcademicSource>();
  const sourceByTitleKey = new Map<string, AcademicSource>();
  const sourceByDoi = new Map<string, AcademicSource>();
  for (const s of sources) {
    sourceById.set(s.id, s);
    const tk = normalizeCitationComparisonKey(s.title);
    if (tk) sourceByTitleKey.set(tk, s);
    const dk = (s.doiOrUrl || '').trim().toLowerCase();
    if (dk) sourceByDoi.set(dk, s);
  }

  interface GroupAccumulator {
    canonicalKey: string;
    source?: AcademicSource;
    title: string;
    authors: string;
    year?: string;
    language: 'ar' | 'foreign';
    publisherOrJournal?: string;
    publicationPlace?: string;
    occurrences: OverusedCitationOccurrence[];
  }

  const groups = new Map<string, GroupAccumulator>();
  const sourceUsageCounts = new Map<string, number>(sources.map((s) => [s.id, 0]));
  const pagesWithSourceViaFootnote = new Map<string, Set<string>>();

  for (const page of orderedPages) {
    const displayPageNum = displayPageNumById?.get(page.id) ?? page.pageNumber;
    const fns = page.footnotes || [];

    fns.forEach((fn, fnIdx) => {
      const titleKey = normalizeCitationComparisonKey(fn.sourceTitle || '');
      const doiKey = (fn.doiOrUrl || '').trim().toLowerCase();
      const cleanedCoreText = stripFootnoteMarkerAndPageSuffix(fn.text || '');
      const fallbackCoreKey = normalizeCitationComparisonKey(cleanedCoreText);

      let matchedSource =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (titleKey ? sourceByTitleKey.get(titleKey) : undefined) ||
        (doiKey ? sourceByDoi.get(doiKey) : undefined);

      if (!matchedSource && fallbackCoreKey) {
        for (const [libTitleKey, libSource] of sourceByTitleKey.entries()) {
          if (libTitleKey.length >= 12 && fallbackCoreKey.includes(libTitleKey)) {
            matchedSource = libSource;
            break;
          }
        }
      }

      const canonicalKey = matchedSource
        ? `src:${matchedSource.id}`
        : titleKey
          ? `title:${titleKey}`
          : fallbackCoreKey
            ? `raw:${fallbackCoreKey.slice(0, 140)}`
            : '';

      if (!canonicalKey) return;

      if (matchedSource) {
        sourceUsageCounts.set(matchedSource.id, (sourceUsageCounts.get(matchedSource.id) || 0) + 1);
        if (!pagesWithSourceViaFootnote.has(matchedSource.id)) {
          pagesWithSourceViaFootnote.set(matchedSource.id, new Set());
        }
        pagesWithSourceViaFootnote.get(matchedSource.id)!.add(page.id);
      }

      if (!groups.has(canonicalKey)) {
        const inferredLang = matchedSource
          ? detectSourceLanguage(matchedSource)
          : /[\u0600-\u06FF]/.test(`${fn.sourceTitle || ''} ${fn.text || ''}`)
            ? 'ar'
            : 'foreign';
        groups.set(canonicalKey, {
          canonicalKey,
          source: matchedSource,
          title: matchedSource?.title || fn.sourceTitle?.trim() || cleanedCoreText || fn.text,
          authors: toAuthorsString(matchedSource?.authors) || 'مرجع موثق بالحواشي',
          year: matchedSource?.year,
          language: inferredLang,
          publisherOrJournal: matchedSource?.publisherOrJournal,
          publicationPlace: matchedSource?.publicationPlace,
          occurrences: [],
        });
      }

      groups.get(canonicalKey)!.occurrences.push({
        pageId: page.id,
        chapterId: page.chapterId,
        pageNumber: displayPageNum,
        footnoteIndex: fnIdx,
        sourceLocation: 'footnote',
        excerpt: fn.text || fn.sourceTitle || '',
      });
    });

    // Also scan prose content for repeated inline citations of library sources not already footnoted on this page
    for (const src of sources) {
      if (pagesWithSourceViaFootnote.get(src.id)?.has(page.id)) continue;
      const inlineExcerpts = extractInlineMentionsForSource(page.content, src);
      if (inlineExcerpts.length === 0) continue;

      const canonicalKey = `src:${src.id}`;
      sourceUsageCounts.set(src.id, (sourceUsageCounts.get(src.id) || 0) + inlineExcerpts.length);
      if (!groups.has(canonicalKey)) {
        groups.set(canonicalKey, {
          canonicalKey,
          source: src,
          title: src.title,
          authors: toAuthorsString(src.authors),
          year: src.year,
          language: detectSourceLanguage(src),
          publisherOrJournal: src.publisherOrJournal,
          publicationPlace: src.publicationPlace,
          occurrences: [],
        });
      }
      for (const excerpt of inlineExcerpts) {
        groups.get(canonicalKey)!.occurrences.push({
          pageId: page.id,
          chapterId: page.chapterId,
          pageNumber: displayPageNum,
          footnoteIndex: -1,
          sourceLocation: 'inline',
          excerpt,
        });
      }
    }
  }

  const balance = computeSourceBalance(sources);
  const alerts: OverusedCitationAlert[] = [];
  const nearLimitSources: NearLimitCitationWarning[] = [];
  let totalCitationsAnalyzed = 0;

  for (const group of groups.values()) {
    totalCitationsAnalyzed += group.occurrences.length;
    if (group.occurrences.length === threshold) {
      nearLimitSources.push({
        canonicalKey: group.canonicalKey,
        sourceId: group.source?.id,
        title: group.title,
        authors: group.authors,
        citationCount: group.occurrences.length,
        pageNumbers: Array.from(new Set(group.occurrences.map((o) => o.pageNumber))).sort((a, b) => a - b),
      });
      continue;
    }
    if (group.occurrences.length <= threshold) continue;

    const overusedKeywords = extractCitationKeywords(
      `${group.title} ${group.source?.analyticalSummary || ''}`
    );
    const overusedAuthorKey = normalizeCitationComparisonKey(
      toAuthorsString(group.authors).split(/[؛;,]/)[0] || ''
    );
    const overusedVenueKey = normalizeCitationComparisonKey(group.publisherOrJournal || '');
    const overusedPlaceKey = normalizeCitationComparisonKey(group.publicationPlace || '');

    // Rank diverse unused or minimally-used project library sources as immediate replacements
    const scoredAlternatives = sources
      .filter((cand) => {
        if (group.source && cand.id === group.source.id) return false;
        if (normalizeCitationComparisonKey(cand.title) === normalizeCitationComparisonKey(group.title)) {
          return false;
        }
        return (sourceUsageCounts.get(cand.id) || 0) <= 1;
      })
      .map((cand) => {
        const usage = sourceUsageCounts.get(cand.id) || 0;
        const candLang = detectSourceLanguage(cand);
        const candAuthors = toAuthorsString(cand.authors);
        const candAuthorKey = normalizeCitationComparisonKey(
          candAuthors.split(/[؛;,]/)[0] || ''
        );
        const candVenueKey = normalizeCitationComparisonKey(cand.publisherOrJournal || '');
        const candPlaceKey = normalizeCitationComparisonKey(cand.publicationPlace || '');
        const candKeywords = extractCitationKeywords(`${cand.title} ${cand.analyticalSummary || ''}`);

        let score = usage === 0 ? 45 : 15;
        const reasons: string[] = [];

        if (usage === 0) {
          reasons.push('غير مستخدم في أي صفحة بعد');
        } else {
          reasons.push('مستخدم مرة واحدة فقط');
        }

        // Balance / cross-lingual diversity bonus
        if (balance.arabicPct < 55 && candLang === 'ar') {
          score += 22;
          reasons.push('يدعم توازن المراجع العربية (٦٠٪)');
        } else if (balance.foreignPct < 35 && candLang === 'foreign') {
          score += 22;
          reasons.push('يدعم تنوع المراجع الأجنبية (٤٠٪)');
        } else if (candLang !== group.language) {
          score += 14;
          reasons.push('تنويع لغوي مقارن');
        }

        // Different author & venue diversity
        if (candAuthorKey && candAuthorKey !== overusedAuthorKey) {
          score += 18;
          reasons.push('مؤلف مختلف');
        }
        if (candVenueKey && candVenueKey !== overusedVenueKey) {
          score += 12;
        }
        if (candPlaceKey && candPlaceKey !== overusedPlaceKey && candPlaceKey !== 'د م') {
          score += 10;
          reasons.push(`نشر في ${cand.publicationPlace}`);
        }
        if (isEgyptianScholarSource(cand)) {
          score += 6;
        }

        let topicOverlap = 0;
        for (const kw of candKeywords) {
          if (overusedKeywords.has(kw)) topicOverlap += 1;
        }
        score += Math.min(24, topicOverlap * 6);
        if (topicOverlap > 0) {
          reasons.push('ارتباط موضوعي مباشر');
        }

        const suggestion: AlternativeSourceSuggestion = {
          kind: 'library',
          existingSourceId: cand.id,
          title: cand.title,
          authors: candAuthors,
          year: cand.year,
          publicationPlace: cand.publicationPlace,
          publisherOrJournal: cand.publisherOrJournal || cand.databaseProvider || 'مرجع أكاديمي',
          databaseProvider: cand.databaseProvider || 'خزانة المشروع',
          doiOrUrl: cand.doiOrUrl || '',
          language: candLang,
          credibilityLevel: cand.credibilityLevel,
          analyticalSummary: cand.analyticalSummary || '',
          diversityRationale: reasons.slice(0, 3).join(' · '),
        };

        return { score, suggestion };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((item) => item.suggestion);

    alerts.push({
      canonicalKey: group.canonicalKey,
      sourceId: group.source?.id,
      title: group.title,
      authors: group.authors,
      year: group.year,
      language: group.language,
      publisherOrJournal: group.publisherOrJournal,
      publicationPlace: group.publicationPlace,
      citationCount: group.occurrences.length,
      occurrences: group.occurrences.sort((a, b) => a.pageNumber - b.pageNumber),
      libraryAlternatives: scoredAlternatives,
    });
  }

  return {
    overusedAlerts: alerts.sort((a, b) => b.citationCount - a.citationCount),
    nearLimitSources,
    totalUniqueReferencesUsed: groups.size,
    totalCitationsAnalyzed,
  };
}

export function detectOverusedReferencesInManuscript(
  orderedPages: ManuscriptPage[],
  sources: AcademicSource[],
  displayPageNumById?: Map<string, number>,
  threshold = MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT
): OverusedCitationAlert[] {
  return analyzeManuscriptCitationMonitor(
    orderedPages,
    sources,
    displayPageNumById,
    threshold
  ).overusedAlerts;
}

export function normalizeFootnoteItem(
  fn: NonNullable<ManuscriptPage['footnotes']>[number],
  idx: number,
  style: CitationStyle,
  sources: AcademicSource[]
): NonNullable<ManuscriptPage['footnotes']>[number] {
  const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
  const matchedSource =
    (fn.sourceId ? sources.find((s) => s.id === fn.sourceId) : undefined) ||
    (titleKey ? sources.find((s) => s.title.trim().toLowerCase() === titleKey) : undefined);

  const canonicalText = matchedSource
    ? formatFootnoteCitation(matchedSource, style, fn.pageRef)
    : fn.text;

  return {
    ...fn,
    marker: `(${toArabicIndic(idx + 1)})`,
    text: canonicalText,
    sourceId: matchedSource?.id || fn.sourceId || '',
    sourceTitle: matchedSource?.title || fn.sourceTitle || '',
    doiOrUrl: matchedSource?.doiOrUrl || fn.doiOrUrl || '',
    pageRef: fn.pageRef || '',
  };
}

export function normalizePageFootnotesForDisplay(
  footnotes: ManuscriptPage['footnotes'] | undefined,
  style: CitationStyle,
  sources: AcademicSource[]
): NonNullable<ManuscriptPage['footnotes']> {
  if (!footnotes || footnotes.length === 0) return [];
  const seenKeys = new Set<string>();
  const normalized: NonNullable<ManuscriptPage['footnotes']> = [];

  for (const fn of footnotes) {
    if (normalized.length >= MAX_REFERENCES_PER_PAGE) break;
    const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
    const matched =
      (fn.sourceId ? sources.find((s) => s.id === fn.sourceId) : undefined) ||
      (titleKey ? sources.find((s) => s.title.trim().toLowerCase() === titleKey) : undefined);
    const dedupeKey = matched?.id || fn.sourceId || titleKey || (fn.text || '').trim().toLowerCase();
    if (dedupeKey && seenKeys.has(dedupeKey)) continue;
    if (dedupeKey) seenKeys.add(dedupeKey);
    normalized.push(normalizeFootnoteItem(fn, normalized.length, style, sources));
  }

  return normalized;
}

export interface PageSharedFootnoteConflict {
  fnIndex: number;
  sourceId: string;
  sourceTitle: string;
  otherPageNumbers: number[];
}

export interface PageCitationCompliance {
  footnoteCount: number;
  exceedsMax: boolean;
  duplicateWithinPage: boolean;
  sharedWithOtherPages: PageSharedFootnoteConflict[];
  needsCanonicalFormat: boolean;
  isCompliant: boolean;
}

export function evaluatePageCitationCompliance(
  page: ManuscriptPage,
  allPages: ManuscriptPage[],
  sources: AcademicSource[],
  style: CitationStyle,
  displayPageNumById?: Map<string, number>
): PageCitationCompliance {
  const fns = page.footnotes || [];
  const footnoteCount = fns.length;
  const exceedsMax = footnoteCount > MAX_REFERENCES_PER_PAGE;

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const sourceByTitle = new Map(sources.map((s) => [s.title.trim().toLowerCase(), s]));

  // Map every canonical key (sourceId or normalized title) to page numbers where it appears
  const keyToPages = new Map<string, Map<string, number>>();
  for (const pg of allPages) {
    const pgDisplayNum = displayPageNumById?.get(pg.id) ?? pg.pageNumber;
    for (const fn of pg.footnotes || []) {
      const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
      const matched =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (titleKey ? sourceByTitle.get(titleKey) : undefined);
      const canonicalKey = matched?.id || (titleKey ? `title:${titleKey}` : '');
      if (!canonicalKey) continue;
      if (!keyToPages.has(canonicalKey)) {
        keyToPages.set(canonicalKey, new Map());
      }
      keyToPages.get(canonicalKey)!.set(pg.id, pgDisplayNum);
    }
  }

  const seenOnThisPage = new Set<string>();
  let duplicateWithinPage = false;
  let needsCanonicalFormat = false;
  const sharedWithOtherPages: PageSharedFootnoteConflict[] = [];

  fns.forEach((fn, idx) => {
    const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
    const matched =
      (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
      (titleKey ? sourceByTitle.get(titleKey) : undefined);
    const canonicalKey = matched?.id || (titleKey ? `title:${titleKey}` : '');

    if (canonicalKey) {
      if (seenOnThisPage.has(canonicalKey)) {
        duplicateWithinPage = true;
      } else {
        seenOnThisPage.add(canonicalKey);
      }

      const usageMap = keyToPages.get(canonicalKey);
      if (usageMap) {
        const otherPageNumbers = Array.from(usageMap.entries())
          .filter(([pgId]) => pgId !== page.id)
          .map(([, num]) => num)
          .sort((a, b) => a - b);
        if (otherPageNumbers.length > 0) {
          sharedWithOtherPages.push({
            fnIndex: idx,
            sourceId: matched?.id || fn.sourceId || '',
            sourceTitle: matched?.title || fn.sourceTitle || 'مرجع مشترك',
            otherPageNumbers,
          });
        }
      }
    }

    const expectedMarker = `(${toArabicIndic(idx + 1)})`;
    if ((fn.marker || '').trim() !== expectedMarker) {
      needsCanonicalFormat = true;
    }
    if (matched) {
      const expectedText = formatFootnoteCitation(matched, style, fn.pageRef);
      if ((fn.text || '').trim() !== expectedText.trim()) {
        needsCanonicalFormat = true;
      }
    }
  });

  const isCompliant =
    !exceedsMax &&
    !duplicateWithinPage &&
    sharedWithOtherPages.length === 0 &&
    !needsCanonicalFormat;

  return {
    footnoteCount,
    exceedsMax,
    duplicateWithinPage,
    sharedWithOtherPages,
    needsCanonicalFormat,
    isCompliant,
  };
}

export interface BookIndexEntry {
  orderIndex: number;
  chapterId: string;
  chapterTitle: string;
  objective?: string;
  startPage: number | null;
  endPage: number | null;
  pageCount: number;
  targetPages: number;
  footnotesCount: number;
  sections: Array<{
    pageId: string;
    pageNumber: number;
    sectionTitle: string;
    wordCount: number;
  }>;
}

export interface AcademicBookIndex {
  orderedPagesCount: number;
  firstChapterStartPage: number;
  lastPageNumber: number;
  chapters: BookIndexEntry[];
  arabicSourcesCount: number;
  foreignSourcesCount: number;
  bibliographyStartPage: number;
}

export function buildAcademicBookIndex(
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[]
): AcademicBookIndex {
  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const chapterOrder = new Map(sortedChapters.map((c) => [c.id, c.orderIndex]));

  const sortedPages = [...pages].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 9999;
    const cb = chapterOrder.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });

  // Assign continuous numbering starting cleanly from Page 1 in Chapter 1
  const pageDisplayNum = new Map<string, number>();
  sortedPages.forEach((p, idx) => {
    pageDisplayNum.set(p.id, idx + 1);
  });

  const chapterEntries: BookIndexEntry[] = sortedChapters.map((ch) => {
    const chPages = sortedPages.filter((p) => p.chapterId === ch.id);
    const nums = chPages.map((p) => pageDisplayNum.get(p.id) || p.pageNumber);
    const footnotesCount = chPages.reduce((sum, p) => sum + (p.footnotes?.length || 0), 0);

    return {
      orderIndex: ch.orderIndex,
      chapterId: ch.id,
      chapterTitle: ch.title,
      objective: ch.objective,
      startPage: nums.length > 0 ? Math.min(...nums) : null,
      endPage: nums.length > 0 ? Math.max(...nums) : null,
      pageCount: chPages.length,
      targetPages: ch.targetPages,
      footnotesCount,
      sections: chPages.map((p) => ({
        pageId: p.id,
        pageNumber: pageDisplayNum.get(p.id) || p.pageNumber,
        sectionTitle: p.sectionTitle?.trim() || `مبحث الصفحة ${toArabicIndic(pageDisplayNum.get(p.id) || p.pageNumber)}`,
        wordCount: p.wordCount || 0,
      })),
    };
  });

  const balance = computeSourceBalance(sources);
  const lastPageNumber = sortedPages.length;

  return {
    orderedPagesCount: sortedPages.length,
    firstChapterStartPage: sortedPages.length > 0 ? 1 : 0,
    lastPageNumber,
    chapters: chapterEntries,
    arabicSourcesCount: balance.arabicCount,
    foreignSourcesCount: balance.foreignCount,
    bibliographyStartPage: lastPageNumber + 1,
  };
}

export type BibliographySortMode =
  | 'sequence_numbered'
  | 'alphabetical_divided'
  | 'alphabetical_hanging';

export interface SortedBibliographyEntry {
  source: AcademicSource;
  language: 'ar' | 'foreign';
  citationText: string;
  orderIndex: number;
  prefixMarker: string;
  firstCitedPageNumber: number | null;
  citedCount: number;
}

export interface BibliographySortResult {
  style: CitationStyle;
  mode: BibliographySortMode;
  sectionMainTitleAr: string;
  arabicSectionTitleAr: string;
  foreignSectionTitleAr: string;
  sortRuleDescriptionAr: string;
  defaultNumbered: boolean;
  isSequenceBased: boolean;
  arabicEntries: SortedBibliographyEntry[];
  foreignEntries: SortedBibliographyEntry[];
  sequentialEntries: SortedBibliographyEntry[];
  allOrderedEntries: SortedBibliographyEntry[];
}

function normalizeArabicAuthorSortKey(raw: string): string {
  return (raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim()
    .replace(/^ال(?![ل][هـ])(?=[\u0621-\u064A]{2,})/u, '');
}

function normalizeForeignAuthorSortKey(raw: string): string {
  return (raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^(the|a|an)\s+/i, '')
    .trim()
    .toLowerCase();
}

function parseSortableYear(yearStr?: string): number {
  const normalizedDigits = (yearStr || '').replace(/[٠-٩]/g, (d) =>
    String(ARABIC_DIGITS.indexOf(d))
  );
  const match = normalizedDigits.match(/\d{4}/);
  return match ? Number(match[0]) : 9999;
}

const arabicCollator = new Intl.Collator('ar', { sensitivity: 'base', numeric: true });
const englishCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

function compareSourcesAlphabetically(a: AcademicSource, b: AcademicSource, lang: 'ar' | 'foreign'): number {
  const keyA =
    lang === 'ar'
      ? normalizeArabicAuthorSortKey(a.authors || a.title)
      : normalizeForeignAuthorSortKey(a.authors || a.title);
  const keyB =
    lang === 'ar'
      ? normalizeArabicAuthorSortKey(b.authors || b.title)
      : normalizeForeignAuthorSortKey(b.authors || b.title);

  const collator = lang === 'ar' ? arabicCollator : englishCollator;
  const authorCmp = collator.compare(keyA, keyB);
  if (authorCmp !== 0) return authorCmp;

  const yearCmp = parseSortableYear(a.year) - parseSortableYear(b.year);
  if (yearCmp !== 0) return yearCmp;

  const titleA = lang === 'ar' ? normalizeArabicAuthorSortKey(a.title) : normalizeForeignAuthorSortKey(a.title);
  const titleB = lang === 'ar' ? normalizeArabicAuthorSortKey(b.title) : normalizeForeignAuthorSortKey(b.title);
  return collator.compare(titleA, titleB);
}

/**
 * Formats full bibliographic reference without abridging or truncating any component.
 * Follows requested Arabic order for Arabic sources and standard Latin punctuation for foreign sources.
 */
export function formatSourceCitation(source: AcademicSource, style: CitationStyle, pageRef?: string): string {
  const isForeign = detectSourceLanguage(source) === 'foreign';
  const authors = (source.authors || (isForeign ? 'Unknown Author' : 'مؤلف غير محدد')).trim();
  const title = (source.title || (isForeign ? 'Untitled' : 'بدون عنوان')).trim();
  const place = (source.publicationPlace || '').trim();
  const venue = (
    source.publisherOrJournal ||
    source.databaseProvider ||
    (isForeign ? 'Academic Press' : 'دار نشر أكاديمية')
  ).trim();
  const year = (source.year || (isForeign ? 'n.d.' : 'د.ت')).trim();
  const cleanPage = (pageRef || source.keyQuotes?.[0]?.locationOrPage || '').trim();
  const link = (source.doiOrUrl || '').trim();

  const placeAndVenue = place ? `${place}: ${venue}` : venue;

  if (isForeign) {
    const cleanNum = cleanPage.replace(/^pp?\.\s*/i, '').replace(/^ص\s*/i, '').trim();
    const pageSegment = cleanNum
      ? cleanNum.includes('-') || cleanNum.includes('–')
        ? `pp. ${cleanNum}`
        : `p. ${cleanNum}`
      : '';

    switch (style) {
      case 'apa7':
        return `${authors} (${year}). ${title}. ${placeAndVenue}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'mla':
        return `${authors}. "${title}." ${placeAndVenue}, ${year}${pageSegment ? `, ${pageSegment}` : ''}${link ? `, ${link}` : ''}.`;
      case 'chicago':
        return `${authors}. "${title}." ${place ? `${place}: ` : ''}${venue}, ${year}${cleanNum ? `: ${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'ieee':
        return `${authors}, "${title}," ${placeAndVenue}, ${year}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'harvard':
        return `${authors} (${year}) '${title}', ${placeAndVenue}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'vancouver':
        return `${authors}. ${title}. ${venue}. ${year}${cleanNum ? `;:${cleanNum}` : ''}.${link ? ` Available from: ${link}` : ''}`;
      case 'ama':
        return `${authors}. ${title}. ${venue}. ${year}${cleanNum ? `:${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'acs':
        return `${authors}. ${title}. ${venue} ${year}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'oscola':
        return `${authors}, '${title}' (${year}) ${venue}${cleanNum ? ` ${cleanNum}` : ''}${link ? ` <${link}>` : ''}.`;
      case 'turabian':
        return `${authors}. "${title}." ${place ? `${place}: ` : ''}${venue}, ${year}${cleanNum ? `, ${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'arabic_academic':
      default:
        return `${authors}, ${title}, ${place || 'n.p.'}, ${venue}, ${year}${pageSegment ? `, ${pageSegment}` : ''}${link ? `, ${link}` : ''}.`;
    }
  }

  const pageSegment = cleanPage
    ? cleanPage.includes('ص')
      ? cleanPage
      : `ص ${cleanPage}`
    : '';

  switch (style) {
    case 'apa7':
      return `${authors} (${year}). ${title}. ${placeAndVenue}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'mla':
      return `${authors}. «${title}». ${placeAndVenue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}${link ? `، ${link}` : ''}.`;
    case 'chicago':
      return `${authors}. «${title}». ${place ? `${place}: ` : ''}${venue} (${year})${cleanPage ? `: ${cleanPage}` : ''}.${link ? ` ${link}` : ''}`;
    case 'turabian':
      return `${authors}. «${title}». ${place ? `${place}: ` : ''}${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'oscola':
      return `${authors}، «${title}» (${year}) ${venue}${cleanPage ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'vancouver':
      return `${authors}. ${title}. ${venue}؛ ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'ama':
      return `${authors}. ${title}. ${venue}. ${year}${cleanPage ? `:${cleanPage}` : ''}.${link ? ` ${link}` : ''}`;
    case 'acs':
      return `${authors}. ${title}. ${venue} ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'ieee':
      return `${authors}، «${title}»، ${placeAndVenue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'harvard':
      return `${authors} (${year}) «${title}»، ${placeAndVenue}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'arabic_academic':
    default: {
      const placeSegment = place || 'د.م';
      return `${authors}، ${title}، ${placeSegment}، ${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}${link ? `، ${link}` : ''}.`;
    }
  }
}

/**
 * Sorts and groups the end-of-manuscript bibliography automatically according to the project's citation style:
 * - IEEE: strictly by first-appearance citation sequence across ordered manuscript pages ([1], [2], ...), uncited appended alphabetically.
 * - APA 7 / MLA 9 / Harvard / Chicago: alphabetical by author surname/name (Arabic collation for Arabic sources, Latin collation for foreign sources), tie-broken by publication year ascending & title, with hanging indent defaults.
 * - Arabic Academic: Arabic sources first (numbered ١، ٢، ... alphabetically), followed by Foreign sources (numbered 1, 2, ... alphabetically).
 */
export function sortBibliographyByStyle(
  sources: AcademicSource[],
  orderedPages: ManuscriptPage[],
  style: CitationStyle,
  useArabicIndicNumerals = style !== 'ieee'
): BibliographySortResult {
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const sourceByTitle = new Map(sources.map((s) => [s.title.trim().toLowerCase(), s]));

  const firstAppearanceRank = new Map<string, number>();
  const firstCitedPageNum = new Map<string, number>();
  const citedCountMap = new Map<string, number>();
  let sequenceCounter = 0;

  orderedPages.forEach((pg, pageIdx) => {
    const displayNum = pageIdx + 1;
    for (const fn of pg.footnotes || []) {
      const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
      const matched =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (titleKey ? sourceByTitle.get(titleKey) : undefined);
      if (!matched) continue;

      citedCountMap.set(matched.id, (citedCountMap.get(matched.id) || 0) + 1);
      if (!firstAppearanceRank.has(matched.id)) {
        sequenceCounter += 1;
        firstAppearanceRank.set(matched.id, sequenceCounter);
        firstCitedPageNum.set(matched.id, displayNum);
      }
    }
  });

  const formatNum = (n: number) => (useArabicIndicNumerals ? toArabicIndic(n) : String(n));

  if (style === 'ieee' || style === 'vancouver' || style === 'ama' || style === 'acs') {
    const citedSources = sources
      .filter((s) => firstAppearanceRank.has(s.id))
      .sort((a, b) => (firstAppearanceRank.get(a.id) ?? 99999) - (firstAppearanceRank.get(b.id) ?? 99999));

    const uncitedArabic = sources
      .filter((s) => !firstAppearanceRank.has(s.id) && detectSourceLanguage(s) === 'ar')
      .sort((a, b) => compareSourcesAlphabetically(a, b, 'ar'));
    const uncitedForeign = sources
      .filter((s) => !firstAppearanceRank.has(s.id) && detectSourceLanguage(s) === 'foreign')
      .sort((a, b) => compareSourcesAlphabetically(a, b, 'foreign'));

    const orderedAll = [...citedSources, ...uncitedArabic, ...uncitedForeign];
    const seqMetaMap: Record<'ieee' | 'vancouver' | 'ama' | 'acs', { main: string; ar: string; en: string; rule: string; bracketed: boolean }> = {
      ieee: {
        main: 'قائمة المراجع العلمية المرقمة (IEEE References)',
        ar: 'المراجع المرتبة حسب تسلسل الاستشهاد في المتن',
        en: 'المراجع الأجنبية المتسلسلة',
        rule: 'تُرتّب المراجع تسلسلياً حسب أول ظهور للاستشهاد في متن البحث [1]، [2]، [3] وفق معيار IEEE، مع إلحاق المراجع غير المقتبسة هجائياً في الخاتمة.',
        bracketed: true,
      },
      vancouver: {
        main: 'قائمة المراجع الطبية المرقمة (Vancouver / ICMJE)',
        ar: 'المراجع الطبية والصحية مرتبة حسب الظهور الأول',
        en: 'References (Vancouver Sequence)',
        rule: 'تُرتّب المراجع رقمياً وفق أول ظهور لها في المتن (1، 2، 3...) بحسب قواعد لجنة محرري المجلات الطبية الدولية (ICMJE).',
        bracketed: false,
      },
      ama: {
        main: 'قائمة المراجع (AMA 11th Edition)',
        ar: 'المراجع السريرية والعلمية مرتبة تسلسلياً',
        en: 'References (AMA 11th)',
        rule: 'تُرقّم المراجع تسلسلياً 1.، 2.، 3. حسب ترتيب ورودها في النص وفق دليل الجمعية الطبية الأمريكية (AMA 11th).',
        bracketed: false,
      },
      acs: {
        main: 'قائمة المراجع (ACS Style)',
        ar: 'المراجع الكيميائية والعلمية مرتبة تسلسلياً',
        en: 'References (ACS Style)',
        rule: 'تُرتّب المراجع وفق تسلسل الاستشهاد في المتن (1)، (2)، (3) حسب دليل الجمعية الكيميائية الأمريكية (ACS).',
        bracketed: false,
      },
    };
    const seqMeta = seqMetaMap[style];
    const sequentialEntries: SortedBibliographyEntry[] = orderedAll.map((src, idx) => ({
      source: src,
      language: detectSourceLanguage(src),
      citationText: formatSourceCitation(src, style),
      orderIndex: idx + 1,
      prefixMarker: seqMeta.bracketed ? `[${idx + 1}]` : `${idx + 1}.`,
      firstCitedPageNumber: firstCitedPageNum.get(src.id) ?? null,
      citedCount: citedCountMap.get(src.id) || 0,
    }));

    return {
      style,
      mode: 'sequence_numbered',
      sectionMainTitleAr: seqMeta.main,
      arabicSectionTitleAr: seqMeta.ar,
      foreignSectionTitleAr: seqMeta.en,
      sortRuleDescriptionAr: seqMeta.rule,
      defaultNumbered: true,
      isSequenceBased: true,
      arabicEntries: sequentialEntries.filter((e) => e.language === 'ar'),
      foreignEntries: sequentialEntries.filter((e) => e.language === 'foreign'),
      sequentialEntries,
      allOrderedEntries: sequentialEntries,
    };
  }

  const arabicSorted = sources
    .filter((s) => detectSourceLanguage(s) === 'ar')
    .sort((a, b) => compareSourcesAlphabetically(a, b, 'ar'));

  const foreignSorted = sources
    .filter((s) => detectSourceLanguage(s) === 'foreign')
    .sort((a, b) => compareSourcesAlphabetically(a, b, 'foreign'));

  const defaultNumbered = style === 'arabic_academic';
  const mode: BibliographySortMode =
    style === 'arabic_academic' || style === 'chicago' || style === 'turabian' || style === 'oscola'
      ? 'alphabetical_divided'
      : 'alphabetical_hanging';

  const arabicEntries: SortedBibliographyEntry[] = arabicSorted.map((src, idx) => ({
    source: src,
    language: 'ar',
    citationText: formatSourceCitation(src, style),
    orderIndex: idx + 1,
    prefixMarker: `${formatNum(idx + 1)}.`,
    firstCitedPageNumber: firstCitedPageNum.get(src.id) ?? null,
    citedCount: citedCountMap.get(src.id) || 0,
  }));

  const foreignEntries: SortedBibliographyEntry[] = foreignSorted.map((src, idx) => ({
    source: src,
    language: 'foreign',
    citationText: formatSourceCitation(src, style),
    orderIndex: idx + 1,
    prefixMarker: `${idx + 1}.`,
    firstCitedPageNumber: firstCitedPageNum.get(src.id) ?? null,
    citedCount: citedCountMap.get(src.id) || 0,
  }));

  const styleTitles: Record<Exclude<CitationStyle, 'ieee' | 'vancouver' | 'ama' | 'acs'>, {
    main: string;
    arTitle: string;
    enTitle: string;
    rule: string;
  }> = {
    apa7: {
      main: 'قائمة المراجع (References — APA 7)',
      arTitle: 'أولاً: المراجع العربية (ترتيب هجائي — مسافة معلّقة)',
      enTitle: 'ثانياً: المراجع الأجنبية (Alphabetical — APA 7)',
      rule: 'ترتيب هجائي حسب لقب المؤلف الأول (ثم سنة النشر تصاعدياً فالعنوان) بمسافة بادئة معلّقة ١.٢٧ سم دون ترقيم إلزامي، مع فصل العربية عن الأجنبية.',
    },
    mla: {
      main: 'الأعمال المقتبسة (Works Cited — MLA 9)',
      arTitle: 'أولاً: الأعمال العربية المقتبسة (ترتيب هجائي)',
      enTitle: 'ثانياً: الأعمال الأجنبية المقتبسة (Works Cited — Alphabetical)',
      rule: 'ترتيب هجائي بأسماء المؤلفين مع إزالة أداة التعريف «الـ» ومحاذاة معلّقة ١.٢٧ سم وفق الإصدار التاسع من MLA.',
    },
    chicago: {
      main: 'الببليوغرافيا وقائمة المصادر (Bibliography — Chicago 17th)',
      arTitle: 'أولاً: المصادر والمراجع العربية (مرتبة هجائياً)',
      enTitle: 'ثانياً: المصادر والمراجع الأجنبية (Alphabetical Bibliography)',
      rule: 'تقسيم الببليوغرافيا إلى المصادر العربية أولاً ثم الأجنبية، مرتبة هجائياً بمسافة معلّقة ١.٢٧ سم وفق نظام شيكاغو (Notes & Bibliography).',
    },
    turabian: {
      main: 'قائمة المصادر والمراجع (Bibliography — Turabian 9th)',
      arTitle: 'أولاً: المصادر والمراجع العربية (مرتبة هجائياً)',
      enTitle: 'ثانياً: المصادر والمراجع الأجنبية (Alphabetical — Turabian 9th)',
      rule: 'تقسيم قائمة المراجع إلى المصادر العربية أولاً ثم الأجنبية بمسافة معلّقة ١.٢٧ سم وفق دليل تورابيان للرسائل والأطروحات.',
    },
    oscola: {
      main: 'قائمة المصادر والتشريعات القانونية (Table of Authorities & Bibliography — OSCOLA)',
      arTitle: 'أولاً: المراجع والتشريعات القانونية العربية (ترتيب هجائي)',
      enTitle: 'ثانياً: المصادر القانونية الأجنبية (OSCOLA Alphabetical Bibliography)',
      rule: 'ترتيب المراجع والسوابق والتشريعات هجائياً بأسماء المؤلفين دون علامات ترقيم زائدة، مع فصل المصادر العربية عن الأجنبية وفق OSCOLA.',
    },
    harvard: {
      main: 'قائمة المراجع (Reference List — Harvard)',
      arTitle: 'أولاً: المراجع العربية (ترتيب هجائي)',
      enTitle: 'ثانياً: المراجع الأجنبية (Alphabetical — Harvard)',
      rule: 'ترتيب هجائي موثّق بنظام هارفارد (المؤلف والسنة) مع مسافة معلّقة ١.٢٧ سم.',
    },
    arabic_academic: {
      main: 'قائمة المصادر والمراجع العلمية',
      arTitle: 'أولاً: المصادر والمراجع العربية (مرتبة هجائياً ومرقمة)',
      enTitle: 'ثانياً: المصادر والمراجع الأجنبية (مرتبة هجائياً ومرقمة)',
      rule: 'ترتيب هجائي كلاسيكي: المصادر العربية أولاً (مع تجاهل «الـ» التعريف عند الفرز) متبوعة بالمراجع الأجنبية مرتبة أبجدياً ومرقمة.',
    },
  };

  const meta =
    styleTitles[style as Exclude<CitationStyle, 'ieee' | 'vancouver' | 'ama' | 'acs'>] ||
    styleTitles.arabic_academic;
  const allOrderedEntries = [...arabicEntries, ...foreignEntries];

  return {
    style,
    mode,
    sectionMainTitleAr: meta.main,
    arabicSectionTitleAr: meta.arTitle,
    foreignSectionTitleAr: meta.enTitle,
    sortRuleDescriptionAr: meta.rule,
    defaultNumbered,
    isSequenceBased: false,
    arabicEntries,
    foreignEntries,
    sequentialEntries: allOrderedEntries,
    allOrderedEntries,
  };
}

export function formatFootnoteCitation(source: AcademicSource, style: CitationStyle, pageRef?: string): string {
  const isForeign = detectSourceLanguage(source) === 'foreign';
  const authors = (source.authors || (isForeign ? 'Unknown Author' : 'مؤلف غير محدد')).trim();
  const title = (source.title || (isForeign ? 'Untitled' : 'بدون عنوان')).trim();
  const place = (source.publicationPlace || '').trim();
  const venue = (
    source.publisherOrJournal ||
    source.databaseProvider ||
    (isForeign ? 'Academic Press' : 'دار نشر أكاديمية')
  ).trim();
  const year = (source.year || (isForeign ? 'n.d.' : 'د.ت')).trim();
  const cleanPage = (pageRef || source.keyQuotes?.[0]?.locationOrPage || '').trim();
  const link = (source.doiOrUrl || '').trim();

  if (isForeign) {
    const cleanNum = cleanPage.replace(/^pp?\.\s*/i, '').replace(/^ص\s*/i, '').trim();
    const pageSegment = cleanNum ? `p. ${cleanNum}` : '';
    switch (style) {
      case 'apa7':
        return `${authors} (${year}). ${title}. ${place ? `${place}: ` : ''}${venue}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'mla':
        return `${authors}. "${title}." ${place ? `${place}: ` : ''}${venue}, ${year}${pageSegment ? `, ${pageSegment}` : ''}${link ? `, ${link}` : ''}.`;
      case 'chicago':
        return `${authors}, "${title}," ${place ? `${place}: ` : ''}${venue} (${year})${cleanNum ? `: ${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'ieee':
        return `${authors}, "${title}," ${place ? `${place}: ` : ''}${venue}, ${year}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'harvard':
        return `${authors} (${year}) '${title}', ${place ? `${place}: ` : ''}${venue}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'vancouver':
        return `${authors}. ${title}. ${venue}. ${year}${cleanNum ? `;:${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'ama':
        return `${authors}. ${title}. ${venue}. ${year}${cleanNum ? `:${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'acs':
        return `${authors}. ${title}. ${venue} ${year}${pageSegment ? `, ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
      case 'oscola':
        return `${authors}, '${title}' (${year}) ${venue}${cleanNum ? ` ${cleanNum}` : ''}${link ? ` <${link}>` : ''}.`;
      case 'turabian':
        return `${authors}, "${title}," ${place ? `${place}: ` : ''}${venue} (${year})${cleanNum ? `: ${cleanNum}` : ''}.${link ? ` ${link}` : ''}`;
      case 'arabic_academic':
      default:
        return `${authors}, ${title}, ${place || 'n.p.'}, ${venue}, ${year}${pageSegment ? `, ${pageSegment}` : ''}${link ? `, ${link}` : ''}.`;
    }
  }

  const placeSegment = place || 'د.م';
  const pageSegment = cleanPage
    ? cleanPage.includes('ص')
      ? cleanPage
      : `ص ${cleanPage}`
    : '';

  switch (style) {
    case 'apa7':
      return `${authors} (${year}). ${title}. ${place ? `${place}: ` : ''}${venue}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'mla':
      return `${authors}. «${title}». ${place ? `${place}: ` : ''}${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}${link ? `، ${link}` : ''}.`;
    case 'chicago':
      return `${authors}، «${title}»، ${place ? `${place}: ` : ''}${venue} (${year})${cleanPage ? `: ${cleanPage}` : ''}.${link ? ` ${link}` : ''}`;
    case 'turabian':
      return `${authors}، «${title}»، ${place ? `${place}: ` : ''}${venue} (${year})${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'oscola':
      return `${authors}، «${title}» (${year}) ${venue}${cleanPage ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'vancouver':
      return `${authors}. ${title}. ${venue}؛ ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'ama':
      return `${authors}. ${title}. ${venue}. ${year}${cleanPage ? `:${cleanPage}` : ''}.${link ? ` ${link}` : ''}`;
    case 'acs':
      return `${authors}. ${title}. ${venue} ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'ieee':
      return `${authors}، «${title}»، ${place ? `${place}: ` : ''}${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'harvard':
      return `${authors} (${year}) «${title}»، ${place ? `${place}: ` : ''}${venue}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'arabic_academic':
    default:
      return `${authors}، ${title}، ${placeSegment}، ${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}${link ? `، ${link}` : ''}.`;
  }
}

export type BibliographyCategoryId =
  | 'books'
  | 'articles'
  | 'theses'
  | 'reports_official'
  | 'electronic_thinktanks';

export interface CategorizedBibliographyGroup {
  categoryId: BibliographyCategoryId;
  titleAr: string;
  entries: SortedBibliographyEntry[];
}

export function classifySourceCategory(source: AcademicSource): BibliographyCategoryId {
  const hay = `${source.title || ''} ${source.publisherOrJournal || ''} ${source.databaseProvider || ''} ${source.doiOrUrl || ''} ${source.analyticalSummary || ''}`.toLowerCase();
  if (/رسالة ماجستير|رسالة دكتوراه|أطروحة|thesis|dissertation|master|doctoral|dspace|ora\.ox|apollo/.test(hay)) {
    return 'theses';
  }
  if (/قانون|تشريع|دستور|قرار|لائحة|وثيقة|الأمم المتحدة|مجلس الأمن|un\.org|idsc\.gov|official gazette|الجريدة الرسمية|تقرير/.test(hay)) {
    return 'reports_official';
  }
  if (/ecss\.com|europarabct|caert|csis\.org|chathamhouse|iiss\.org|icct\.nl|isdglobal|etidal|ecssr|acpss|epc\.ae|http/.test(hay) && !/10\.\d{4,9}\/|مجلة|journal|proceedings/.test(hay)) {
    return 'electronic_thinktanks';
  }
  if (/مجلة|دورية|journal|proceedings|conference|مؤتمر|10\.\d{4,9}\/|pubmed|doaj|sciencedirect|springer|wiley|ieee/.test(hay)) {
    return 'articles';
  }
  return 'books';
}

export function categorizeBibliographyEntries(
  entries: SortedBibliographyEntry[]
): CategorizedBibliographyGroup[] {
  const defs: Array<{ categoryId: BibliographyCategoryId; titleAr: string }> = [
    { categoryId: 'books', titleAr: 'الكتب والدراسات العلمية' },
    { categoryId: 'articles', titleAr: 'المقالات والأبحاث المحكّمة' },
    { categoryId: 'theses', titleAr: 'الرسائل والأطروحات الجامعية' },
    { categoryId: 'reports_official', titleAr: 'التقارير الرسمية والتشريعات والوثائق الأممية' },
    { categoryId: 'electronic_thinktanks', titleAr: 'دراسات مراكز الفكر والمصادر الإلكترونية الموثقة' },
  ];

  const grouped = new Map<BibliographyCategoryId, SortedBibliographyEntry[]>();
  for (const d of defs) grouped.set(d.categoryId, []);

  for (const entry of entries) {
    const cat = classifySourceCategory(entry.source);
    grouped.get(cat)!.push(entry);
  }

  return defs
    .map((d) => ({
      categoryId: d.categoryId,
      titleAr: d.titleAr,
      entries: grouped.get(d.categoryId) || [],
    }))
    .filter((g) => g.entries.length > 0);
}

export function exportManuscriptAsWordHtml(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[]
) {
  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
  const sortedPages = [...pages].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 9999;
    const cb = chapterOrder.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });
  const bookIndex = buildAcademicBookIndex(chapters, pages, sources);
  const arabicSources = sources.filter((s) => detectSourceLanguage(s) === 'ar');
  const foreignSources = sources.filter((s) => detectSourceLanguage(s) === 'foreign');

  const tocHtml =
    bookIndex.chapters.length > 0
      ? `<section class="a4-page">
          <h2 class="section-title">فهرس المحتويات والفصول العلمي</h2>
          ${bookIndex.chapters
            .map((entry) => {
              const range =
                entry.startPage !== null && entry.endPage !== null
                  ? `ص ${toArabicIndic(entry.startPage)} – ${toArabicIndic(entry.endPage)}`
                  : 'قيد التحرير';
              const subRows = entry.sections
                .map(
                  (sec) =>
                    `<p style="margin:2px 24px 2px 0; font-size:12pt;">${escapeHtml(sec.sectionTitle)} ......... ص ${toArabicIndic(sec.pageNumber)}</p>`
                )
                .join('');
              return `<div style="margin-bottom:10px;">
                <p style="font-weight:bold; color:#1E3A8A;">${toArabicIndic(entry.orderIndex)}. ${escapeHtml(entry.chapterTitle)} (${range})</p>
                ${subRows}
              </div>`;
            })
            .join('')}
        </section>`
      : '';

  const pagesHtml = sortedPages
    .map((page, idx) => {
      const displayNum = idx + 1;
      const ch = chapterMap.get(page.chapterId);
      const displayFootnotes = normalizePageFootnotesForDisplay(
        page.footnotes,
        project.citationStyle,
        sources
      );
      const footnotesHtml =
        displayFootnotes.length > 0
          ? `<div class="footnotes">
              <div class="footnote-rule"></div>
              ${displayFootnotes
                .map((f) => `<p class="footnote-item"><span class="fn-marker">${escapeHtml(f.marker)}</span> ${escapeHtml(f.text)}</p>`)
                .join('')}
            </div>`
          : '';

      return `<section class="a4-page">
        <div class="running-header">${escapeHtml(project.title)} — ${escapeHtml(ch?.title || '')}</div>
        ${page.sectionTitle ? `<h2 class="section-title">${escapeHtml(page.sectionTitle)}</h2>` : ''}
        <div class="body-prose">${page.content
          .split('\n')
          .filter(Boolean)
          .map((p) => `<p>${escapeHtml(p)}</p>`)
          .join('')}</div>
        ${footnotesHtml}
        <div class="page-number">— ${toArabicIndic(displayNum)} —</div>
      </section>`;
    })
    .join('\n');

  const arabicBibHtml = arabicSources
    .map((s, idx) => `<p class="bib-item">${toArabicIndic(idx + 1)}. ${escapeHtml(formatSourceCitation(s, project.citationStyle))}</p>`)
    .join('\n');
  const foreignBibHtml = foreignSources
    .map((s, idx) => `<p class="bib-item">${toArabicIndic(idx + 1)}. ${escapeHtml(formatSourceCitation(s, project.citationStyle))}</p>`)
    .join('\n');

  const docHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(project.title)}</title>
<style>
  body { font-family: "Amiri", "Traditional Arabic", serif; direction: rtl; color: #111; line-height: 1.85; font-size: 14pt; }
  .cover { page-break-after: always; text-align: center; padding-top: 120px; }
  .cover h1 { font-size: 26pt; margin-bottom: 12px; }
  .cover h3 { font-size: 15pt; color: #444; font-weight: normal; }
  .a4-page { page-break-after: always; min-height: 240mm; display: flex; flex-direction: column; justify-content: space-between; padding: 12mm 0; }
  .running-header { font-size: 10pt; color: #666; border-bottom: 1px solid #ddd; padding-bottom: 4px; margin-bottom: 16px; }
  .section-title { font-size: 16pt; margin-bottom: 10px; color: #1E3A8A; }
  .body-prose p { text-align: justify; margin: 0 0 10px 0; text-indent: 18px; }
  .footnotes { margin-top: 24px; font-size: 10.5pt; line-height: 1.6; }
  .footnote-rule { width: 140px; border-top: 1px solid #333; margin-bottom: 6px; }
  .footnote-item { margin: 2px 0; }
  .fn-marker { font-weight: bold; margin-left: 6px; }
  .page-number { text-align: center; font-size: 11pt; color: #555; margin-top: 16px; }
  .bib-item { margin-bottom: 8px; text-align: justify; }
</style>
</head>
<body>
  <div class="cover">
    <h3>${escapeHtml(project.institution || 'منصة مشكاة المعرفة للنشر الأكاديمي')}</h3>
    <h1>${escapeHtml(project.title)}</h1>
    ${project.subtitle ? `<h3>${escapeHtml(project.subtitle)}</h3>` : ''}
    <p style="margin-top: 48px;">تأليف: <strong>${escapeHtml(project.authorName)}</strong></p>
    <p>التخصص العلمي: ${escapeHtml(project.field)}</p>
  </div>
  ${tocHtml}
  ${pagesHtml}
  <section class="a4-page">
    <h2 class="section-title">قائمة المصادر والمراجع العلمية</h2>
    <h3 style="color:#1E3A8A;">أولاً: المصادر والمراجع العربية</h3>
    ${arabicBibHtml || '<p>لم تُدرج مراجع عربية بعد.</p>'}
    <h3 style="color:#78350F; margin-top:18px;">ثانياً: المصادر والمراجع الأجنبية</h3>
    ${foreignBibHtml || '<p>لم تُدرج مراجع أجنبية بعد.</p>'}
  </section>
</body>
</html>`;

  const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${project.title.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]/g, '_')}.doc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
