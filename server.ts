import 'dotenv/config';
import express, { Request, Response } from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { proofreadArabicLocally } from './src/lib/arabicProofreader';
import {
  applyDeterministicFormatting,
  resolveFormattingProfile,
} from './src/lib/academicFormatting';
import { analyzeTextAcademicStatistics } from './src/lib/academicStatistics';
import {
  WRITING_MODEL_SYSTEM_INSTRUCTION,
  UNSUPPORTED_CLAIM_PHRASE,
  buildEvidencePackFromSources,
  formatEvidencePackForPrompt,
  repairTextDeterministicallyForEvidencePack,
  runDeterministicEvidenceAudit,
} from './src/lib/evidencePack';
import type {
  AcademicSource,
  CitationStyle,
  EvidenceAuditRequest,
  EvidenceAuditResponse,
  EvidenceAuditViolation,
  EvidenceAutoFixRequest,
  EvidenceAutoFixResponse,
  EvidencePack,
  EvidencePackRecord,
  PlagiarismMatchedSource,
  PlagiarismMatchType,
  PlagiarismPageBreakdown,
  PlagiarismScanReport,
  PlagiarismScanScope,
  PlagiarismSentenceFinding,
  ChapterAbstractLengthPreset,
  ChapterExecutiveAbstractItem,
  SearchOrchestratorFootnoteRef,
  SearchOrchestratorPipelineMode,
  SearchOrchestratorResult,
  SearchOrchestratorStep,
  SearchOrchestratorToolHandoff,
  StudioAiToolId,
} from './src/types/academic';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '15mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const ARABIC_INDIC_DIGITS_SERVER = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toArabicIndicServer(val: number | string): string {
  return String(val).replace(/\d/g, (d) => ARABIC_INDIC_DIGITS_SERVER[Number(d)] ?? d);
}

function isRateLimitOrTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('overloaded') ||
    msg.includes('Too Many Requests') ||
    msg.includes('rate limit')
  );
}

function extractRetryDelaySeconds(err: unknown): number | null {
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/retry\s*(?:in|after)?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*s/i);
  if (match) {
    const val = Math.ceil(Number(match[1]));
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

// Global lightweight pacer to prevent concurrent burst spikes against free-tier RPM limits
let geminiQueueTail: Promise<void> = Promise.resolve();
let lastGeminiCallAt = 0;
const MIN_GEMINI_SPACING_MS = 850;

function enqueueGeminiCall<T>(fn: () => Promise<T>): Promise<T> {
  const run = geminiQueueTail.then(async () => {
    const elapsed = Date.now() - lastGeminiCallAt;
    if (elapsed < MIN_GEMINI_SPACING_MS) {
      await sleep(MIN_GEMINI_SPACING_MS - elapsed);
    }
    lastGeminiCallAt = Date.now();
    return fn();
  });
  geminiQueueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// TTL Cache for grounded research queries to avoid redundant Gemini Search Grounding calls
interface GroundingCacheEntry {
  expiresAt: number;
  text: string;
  webLinks: Array<{ uri?: string; title?: string }>;
}

const GROUNDING_CACHE = new Map<string, GroundingCacheEntry>();
const GROUNDING_CACHE_TTL_MS = 15 * 60 * 1000;

function getCachedGrounding(key: string): GroundingCacheEntry | null {
  const hit = GROUNDING_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    GROUNDING_CACHE.delete(key);
    return null;
  }
  return hit;
}

function setCachedGrounding(key: string, entry: Omit<GroundingCacheEntry, 'expiresAt'>): void {
  if (GROUNDING_CACHE.size > 120) {
    const oldestKey = GROUNDING_CACHE.keys().next().value;
    if (oldestKey) GROUNDING_CACHE.delete(oldestKey);
  }
  GROUNDING_CACHE.set(key, {
    ...entry,
    expiresAt: Date.now() + GROUNDING_CACHE_TTL_MS,
  });
}

function safeParseJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

type GenerateParams = Parameters<GoogleGenAI['models']['generateContent']>[0];

async function callGeminiWithResilience(
  ai: GoogleGenAI,
  params: Omit<GenerateParams, 'model'> & { model?: string },
  options?: { allowFallbackModel?: boolean; maxAttempts?: number }
) {
  const initialModel = params.model || PRIMARY_MODEL;
  const allowFallback = options?.allowFallbackModel ?? true;
  const maxAttempts = options?.maxAttempts ?? 4;

  let currentModel = initialModel;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const nextConfig =
      currentModel === FALLBACK_MODEL && params.config && 'thinkingConfig' in params.config
        ? (() => {
            const copy = { ...params.config } as Record<string, unknown>;
            delete copy.thinkingConfig;
            return copy as GenerateParams['config'];
          })()
        : params.config;

    try {
      return await enqueueGeminiCall(() =>
        ai.models.generateContent({
          ...params,
          model: currentModel,
          config: nextConfig,
        })
      );
    } catch (err) {
      lastError = err;
      if (!isRateLimitOrTransientError(err) || attempt === maxAttempts) {
        throw err;
      }

      // Immediately switch to separate free-tier quota bucket on first 429 from primary model
      if (allowFallback && currentModel === PRIMARY_MODEL) {
        currentModel = FALLBACK_MODEL;
        await sleep(900);
        continue;
      }

      const suggestedSec = extractRetryDelaySeconds(err);
      const backoffMs = suggestedSec
        ? Math.min(suggestedSec * 1000, 9000)
        : Math.min(2000 * Math.pow(1.8, attempt - 1) + Math.floor(Math.random() * 500), 9000);
      await sleep(backoffMs);
    }
  }

  throw lastError;
}

function formatApiError(err: unknown): { status: number; message: string; retryAfterSeconds?: number } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return { status: 403, message: 'يرجى التحقق من صلاحية مفتاح API في إعدادات المشروع (Settings > Secrets).' };
  }
  if (isRateLimitOrTransientError(err)) {
    const suggested = extractRetryDelaySeconds(err);
    const retryAfterSeconds = suggested ? Math.min(Math.max(suggested, 5), 30) : 12;
    return {
      status: 429,
      message: `تم بلوغ الحد الأقصى للطلبات مؤقتاً، يرجى المحاولة بعد ${retryAfterSeconds} ثانية.`,
      retryAfterSeconds,
    };
  }
  return { status: 500, message: msg || 'حدث خطأ غير متوقع في الخادم البحثي.' };
}

function sendFormattedError(res: Response, err: unknown): void {
  const formatted = formatApiError(err);
  if (formatted.retryAfterSeconds) {
    res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
  }
  res.status(formatted.status).json({
    error: formatted.message,
    ...(formatted.retryAfterSeconds ? { retryAfterSeconds: formatted.retryAfterSeconds } : {}),
  });
}

function reconstructAbstract(invertedIndex?: Record<string, number[]>): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words: string[] = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  return words.filter(Boolean).join(' ').slice(0, 1200);
}

function detectTextLanguageServer(title: string, authors = ''): 'ar' | 'foreign' {
  const combined = `${title} ${authors}`;
  const ar = (combined.match(/[\u0600-\u06FF]/g) || []).length;
  const en = (combined.match(/[a-zA-Z]/g) || []).length;
  return ar >= en && ar > 0 ? 'ar' : 'foreign';
}

const COUNTRY_PLACE_AR: Record<string, string> = {
  EG: 'القاهرة - مصر',
  SA: 'الرياض - السعودية',
  JO: 'عمّان - الأردن',
  SY: 'دمشق - سوريا',
  LB: 'بيروت - لبنان',
  AE: 'الإمارات العربية المتحدة',
  KW: 'مدينة الكويت - الكويت',
  QA: 'الدوحة - قطر',
  MA: 'الرباط - المغرب',
  DZ: 'الجزائر العاصمة - الجزائر',
  TN: 'تونس العاصمة - تونس',
  IQ: 'بغداد - العراق',
  LY: 'طرابلس - ليبيا',
  PS: 'القدس/رام الله - فلسطين',
  OM: 'مسقط - عُمان',
  BH: 'المنامة - البحرين',
  SD: 'الخرطوم - السودان',
  YE: 'صنعاء - اليمن',
  US: 'الولايات المتحدة',
  GB: 'المملكة المتحدة',
  DE: 'برلين - ألمانيا',
  FR: 'باريس - فرنسا',
  NL: 'أمستردام - هولندا',
  CH: 'جنيف - سويسرا',
  CA: 'كندا',
  AU: 'أستراليا',
  ES: 'مدريد - إسبانيا',
  IT: 'روما - إيطاليا',
  MY: 'كوالالمبور - ماليزيا',
  TR: 'إسطنبول - تركيا',
};

const EGYPTIAN_INSTITUTION_PATTERNS: Array<[RegExp, string]> = [
  [/Cairo University|جامعة القاهرة/i, 'جامعة القاهرة — مصر'],
  [/Ain Shams|عين شمس/i, 'جامعة عين شمس — مصر'],
  [/Alexandria University|جامعة الإسكندرية/i, 'جامعة الإسكندرية — مصر'],
  [/Al-Azhar|الأزهر/i, 'جامعة الأزهر — مصر'],
  [/Mansoura|المنصورة/i, 'جامعة المنصورة — مصر'],
  [/Assiut|أسيوط/i, 'جامعة أسيوط — مصر'],
  [/Beni-Suef|بني سويف/i, 'جامعة بني سويف — مصر'],
  [/Helwan|حلوان/i, 'جامعة حلوان — مصر'],
  [/Tanta|طنطا/i, 'جامعة طنطا — مصر'],
  [/Zagazig|الزقازيق/i, 'جامعة الزقازيق — مصر'],
  [/Menoufia|المنوفية/i, 'جامعة المنوفية — مصر'],
  [/Benha|بنها/i, 'جامعة بنها — مصر'],
  [/Fayoum|الفيوم/i, 'جامعة الفيوم — مصر'],
  [/Minia|المنيا/i, 'جامعة المنيا — مصر'],
  [/Sohag|سوهاج/i, 'جامعة سوهاج — مصر'],
  [/Aswan|أسوان/i, 'جامعة أسوان — مصر'],
  [/Suez Canal|قناة السويس/i, 'جامعة قناة السويس — مصر'],
  [/Kafrelsheikh|كفر الشيخ/i, 'جامعة كفر الشيخ — مصر'],
  [/Damanhour|دمنهور/i, 'جامعة دمنهور — مصر'],
  [/Damietta|دمياط/i, 'جامعة دمياط — مصر'],
  [/National Research Centre|المركز القومي للبحوث/i, 'المركز القومي للبحوث — مصر'],
  [/American University in Cairo|الجامعة الأمريكية بالقاهرة/i, 'الجامعة الأمريكية بالقاهرة — مصر'],
  [/British University in Egypt|الجامعة البريطانية في مصر/i, 'الجامعة البريطانية في مصر'],
  [/Arab Academy for Science|الأكاديمية العربية للعلوم/i, 'الأكاديمية العربية للعلوم والتكنولوجيا — مصر'],
  [/10\.21608|ekb\.eg|بنك المعرفة المصري/i, 'دورية مصرية مفهرسة ببنك المعرفة المصري (EKB)'],
  [/مصر|القاهرة|الإسكندرية|الجيزة|Egypt/i, 'مؤسسة أكاديمية مصرية'],
];

function detectEgyptianAffiliation(
  text: string,
  countryCodes: string[] = [],
  doiOrUrl = ''
): { isEgyptianScholar: boolean; scholarAffiliation: string } {
  const combined = `${text} ${doiOrUrl}`;
  for (const [regex, label] of EGYPTIAN_INSTITUTION_PATTERNS) {
    if (regex.test(combined)) {
      return { isEgyptianScholar: true, scholarAffiliation: label };
    }
  }
  if (countryCodes.some((c) => c.toUpperCase() === 'EG')) {
    return { isEgyptianScholar: true, scholarAffiliation: 'باحث منتسب لمؤسسة جامعية مصرية' };
  }
  return { isEgyptianScholar: false, scholarAffiliation: '' };
}

export type RepositoryKindServer = 'database' | 'university' | 'library' | 'heritage';

interface IndexedWorkRecord {
  id: string;
  title: string;
  authors: string;
  year: string;
  publicationPlace: string;
  sourceRegion: string;
  publisherOrJournal: string;
  databaseProvider: string;
  repositoryKind?: RepositoryKindServer;
  doiOrUrl: string;
  abstractText: string;
  citationCount?: number;
  credibilityLevel: 'peer_reviewed' | 'institutional' | 'preprint';
  language: 'ar' | 'foreign';
  isEgyptianScholar: boolean;
  scholarAffiliation: string;
  verificationBadge: 'verified_doi' | 'verified_index' | 'grounded_web';
}

const GLOBAL_ACADEMIC_WRITING_RULES = `
==================================================
القواعد الأكاديمية والعلمية العالمية الملزمة في البحث والتأليف (دون غيرها):
1. الالتزام الكامل بأحد أنظمة التوثيق الدولية المعترف بها (APA 7 / Chicago 17 / Harvard / MLA 9 / IEEE) أو التوثيق العربي والأكاديمي المحكّم؛ ويُحظر أي اختصار مُخل ببيانات المصدر (المؤلف الكامل، العنوان الكامل، مكان النشر، دار النشر أو الدورية، السنة، المجلد/العدد، والصفحات، والمعرف الرقمي DOI/Handle/ISBN متى وجد).
2. في المصادر التراثية والمخطوطات (الشاملة، تراث، الوقفية، معهد المخطوطات، لايدن، المكتبة البريطانية/QDL): يُشترط إثبات اسم المصنّف التراثي، وعنوان الكتاب كاملاً، واسم المحقق العلمي، ورقم الطبعة، والناشر، ومكان النشر وسنته، والجزء والصفحة (ج/ص) أو رقم اللوحة (ظ/و).
3. الموضوعية العلمية والصرامة الاستدلالية: الفصل الصريح بين النتائج المثبتة تجريبياً أو نصياً وبين الاستنتاجات والفرضيات التحليلية؛ وعدم تعميم نتائج عينة محدودة دون تقييد منهجي.
4. النزاهة الأكاديمية وعدم الهلوسة: يُمنع اختلاق أي مرجع أو DOI أو صفحة غير موجودة في قواعد البيانات الموثقة (OpenAlex، Crossref، DOAJ، Semantic Scholar، Europe PMC/PubMed، arXiv، مستودعات الجامعات، الفهارس الوطنية والتراثية) أو حزمة الأدلة؛ وفي حال ندرة المراجع الموثقة يُصرح بذلك دون تخمين.
5. الموازنة الببليوغرافية: تنويع الاستشهادات بين المدارس البحثية العربية والعالمية والجامعات الرصينة وتفادي حصر الإحالات في مرجع واحد متكرر.
==================================================`;

async function fetchOpenAlex(
  query: string,
  options?: { langFilter?: 'ar' | 'en'; countryFilter?: string; perPage?: number }
): Promise<IndexedWorkRecord[]> {
  try {
    const filters: string[] = [];
    if (options?.langFilter) filters.push(`language:${options.langFilter}`);
    if (options?.countryFilter) filters.push(`authorships.institutions.country_code:${options.countryFilter}`);
    const filterParam = filters.length > 0 ? `&filter=${filters.join(',')}` : '';
    const perPage = options?.perPage || 8;
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}${filterParam}&per-page=${perPage}&sort=relevance_score:desc`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'mailto:research@mishkat-academic.local' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
    return (data.results || [])
      .map((w): IndexedWorkRecord | null => {
        const title = String(w.title || '').trim();
        if (!title) return null;
        const authorships =
          (w.authorships as Array<{
            author?: { display_name?: string };
            institutions?: Array<{ display_name?: string; country_code?: string }>;
          }>) || [];
        const authors =
          authorships
            .map((a) => a.author?.display_name)
            .filter(Boolean)
            .join('، ') || 'مؤلفون متعددون';

        const institutionNames: string[] = [];
        const instCountries: string[] = [];
        for (const a of authorships) {
          for (const inst of a.institutions || []) {
            if (inst.display_name) institutionNames.push(inst.display_name);
            if (inst.country_code) instCountries.push(inst.country_code.toUpperCase());
          }
        }

        const primaryLocation = w.primary_location as
          | { source?: { display_name?: string; country_code?: string; host_organization_name?: string } }
          | undefined;
        const sourceCountry = (primaryLocation?.source?.country_code || '').toUpperCase();
        const allCountries = [...instCountries, ...(sourceCountry ? [sourceCountry] : [])];
        const primaryCountry = instCountries[0] || sourceCountry || '';
        const placeLabel =
          (primaryCountry && COUNTRY_PLACE_AR[primaryCountry]) ||
          institutionNames[0] ||
          primaryCountry ||
          '';

        const doi = typeof w.doi === 'string' ? w.doi : typeof w.id === 'string' ? w.id : '';
        const publisherOrJournal = String(
          primaryLocation?.source?.display_name ||
            primaryLocation?.source?.host_organization_name ||
            institutionNames[0] ||
            'OpenAlex Indexed Journal'
        );

        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${publisherOrJournal} ${institutionNames.join(' ')}`,
          allCountries,
          doi
        );
        const finalPlace =
          placeLabel || (isEgyptianScholar ? 'القاهرة - مصر' : '');

        const lang: 'ar' | 'foreign' =
          options?.langFilter === 'ar' || w.language === 'ar'
            ? 'ar'
            : detectTextLanguageServer(title, authors);

        return {
          id: String(w.id || Math.random()),
          title,
          authors,
          year: String(w.publication_year || ''),
          publicationPlace: finalPlace,
          sourceRegion: finalPlace || (lang === 'ar' ? 'العالم العربي' : 'دولي'),
          publisherOrJournal,
          databaseProvider: doi.includes('10.21608') ? 'OpenAlex / EKB مصر' : 'OpenAlex',
          doiOrUrl: doi,
          abstractText: reconstructAbstract(w.abstract_inverted_index as Record<string, number[]> | undefined),
          citationCount: typeof w.cited_by_count === 'number' ? w.cited_by_count : undefined,
          credibilityLevel: 'peer_reviewed',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation: scholarAffiliation || (institutionNames[0] || ''),
          verificationBadge: doi.includes('doi.org/') ? 'verified_doi' : 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchCrossref(query: string, rows = 8): Promise<IndexedWorkRecord[]> {
  try {
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=${rows}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { message?: { items?: Array<Record<string, unknown>> } };
    return (data.message?.items || [])
      .map((item): IndexedWorkRecord | null => {
        const titles = (item.title as string[]) || [];
        const title = (titles[0] || '').trim();
        if (!title) return null;
        const authorList =
          (item.author as Array<{ given?: string; family?: string; affiliation?: Array<{ name?: string }> }>) || [];
        const authors =
          authorList
            .map((a) => [a.given, a.family].filter(Boolean).join(' '))
            .filter(Boolean)
            .join('، ') || 'غير محدد';
        const affiliations = authorList
          .flatMap((a) => (a.affiliation || []).map((af) => af.name || ''))
          .filter(Boolean)
          .join(' ');
        const container = ((item['container-title'] as string[]) || [])[0] || String(item.publisher || 'Crossref');
        const published = item.published as { 'date-parts'?: number[][] } | undefined;
        const year = String(published?.['date-parts']?.[0]?.[0] || '');
        const doi = typeof item.DOI === 'string' ? `https://doi.org/${item.DOI}` : String(item.URL || '');
        const rawAbs = typeof item.abstract === 'string' ? item.abstract.replace(/<[^>]+>/g, ' ').trim() : '';
        const pubLocation = String(item['publisher-location'] || '').trim();
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${container} ${affiliations} ${pubLocation}`,
          [],
          doi
        );
        const finalPlace = pubLocation || (isEgyptianScholar ? 'القاهرة - مصر' : '');
        const lang = detectTextLanguageServer(title, authors);
        return {
          id: String(item.DOI || Math.random()),
          title,
          authors,
          year,
          publicationPlace: finalPlace,
          sourceRegion: finalPlace || (lang === 'ar' ? 'العالم العربي' : 'دولي'),
          publisherOrJournal: container,
          databaseProvider: doi.includes('10.21608') ? 'Crossref / EKB مصر' : 'Crossref DOI',
          doiOrUrl: doi,
          abstractText: rawAbs.slice(0, 1200),
          citationCount: typeof item['is-referenced-by-count'] === 'number' ? item['is-referenced-by-count'] : undefined,
          credibilityLevel: 'peer_reviewed',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: doi.includes('doi.org/') ? 'verified_doi' : 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchDoaj(query: string, pageSize = 8): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 100);
    if (!cleanQ) return [];
    const url = `https://doaj.org/api/search/articles/${encodeURIComponent(cleanQ)}?pageSize=${pageSize}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<{ id?: string; bibjson?: Record<string, unknown> }> };
    return (data.results || [])
      .map((entry): IndexedWorkRecord | null => {
        const bj = entry.bibjson || {};
        const title = String(bj.title || '').trim();
        if (!title) return null;
        const authorsArr = (bj.author as Array<{ name?: string; affiliation?: string }>) || [];
        const authors = authorsArr.map((a) => a.name).filter(Boolean).join('، ') || 'مؤلفون متعددون';
        const affiliations = authorsArr.map((a) => a.affiliation || '').filter(Boolean).join(' ');
        const journal = (bj.journal as { title?: string; publisher?: string; country?: string; language?: string[] }) || {};
        const countryCode = String(journal.country || '').toUpperCase();
        const pubPlace = (countryCode && COUNTRY_PLACE_AR[countryCode]) || countryCode || '';
        const publisherOrJournal = String(journal.title || journal.publisher || 'DOAJ Journal').trim();
        const identifiers = (bj.identifier as Array<{ type?: string; id?: string }>) || [];
        const doiObj = identifiers.find((x) => x.type === 'doi' && x.id);
        const links = (bj.link as Array<{ type?: string; url?: string }>) || [];
        const fulltextLink = links.find((l) => l.url)?.url || '';
        const doiOrUrl = doiObj?.id ? `https://doi.org/${doiObj.id}` : fulltextLink;
        const langCodes = (journal.language || []).map((l) => l.toUpperCase());
        const lang: 'ar' | 'foreign' =
          langCodes.includes('AR') || detectTextLanguageServer(title, authors) === 'ar' ? 'ar' : 'foreign';
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${publisherOrJournal} ${affiliations}`,
          countryCode ? [countryCode] : [],
          doiOrUrl
        );
        return {
          id: String(entry.id || Math.random()),
          title,
          authors,
          year: String(bj.year || ''),
          publicationPlace: pubPlace || (isEgyptianScholar ? 'القاهرة - مصر' : ''),
          sourceRegion: pubPlace || (lang === 'ar' ? 'العالم العربي' : 'دولي'),
          publisherOrJournal,
          databaseProvider: 'DOAJ Peer-Reviewed',
          doiOrUrl,
          abstractText: String(bj.abstract || '').slice(0, 1200),
          credibilityLevel: 'peer_reviewed',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: doiObj?.id ? 'verified_doi' : 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchEuropePmc(query: string, pageSize = 6): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 140);
    if (!cleanQ) return [];
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(cleanQ)}&format=json&pageSize=${pageSize}&resultType=core`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { resultList?: { result?: Array<Record<string, unknown>> } };
    return (data.resultList?.result || [])
      .map((item): IndexedWorkRecord | null => {
        const title = String(item.title || '').replace(/<[^>]+>/g, '').trim();
        if (!title) return null;
        const authors = String(item.authorString || '').trim() || 'مؤلفون متعددون';
        const journal = String(item.journalTitle || item.bookOrReportDetails || 'PubMed / Europe PMC').trim();
        const year = String(item.pubYear || '').trim();
        const doiRaw = String(item.doi || '').trim();
        const pmid = String(item.pmid || '').trim();
        const pmcid = String(item.pmcid || '').trim();
        const doiOrUrl = doiRaw
          ? `https://doi.org/${doiRaw}`
          : pmid
            ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`
            : pmcid
              ? `https://europepmc.org/article/PMC/${pmcid}`
              : '';
        const affiliation = String(item.affiliation || '').trim();
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${journal} ${affiliation}`,
          [],
          doiOrUrl
        );
        const lang = detectTextLanguageServer(title, authors);
        return {
          id: `epmc-${String(item.id || pmid || Math.random())}`,
          title,
          authors,
          year,
          publicationPlace: isEgyptianScholar ? 'القاهرة - مصر' : lang === 'ar' ? 'العالم العربي' : 'Europe PMC / NIH PubMed',
          sourceRegion: isEgyptianScholar ? 'مصر' : 'دولي محكم',
          publisherOrJournal: journal,
          databaseProvider: pmid ? 'PubMed / Europe PMC' : 'Europe PMC',
          repositoryKind: 'database',
          doiOrUrl,
          abstractText: String(item.abstractText || '').replace(/<[^>]+>/g, ' ').trim().slice(0, 1200),
          citationCount: typeof item.citedByCount === 'number' ? item.citedByCount : undefined,
          credibilityLevel: 'peer_reviewed',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: doiRaw ? 'verified_doi' : 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decodeXmlEntities(m[1].replace(/<[^>]+>/g, ' ')) : '';
}

async function fetchArxiv(query: string, maxResults = 6): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 140);
    if (!cleanQ) return [];
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(cleanQ)}&start=0&max_results=${maxResults}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
    return entries
      .map((entry, idx): IndexedWorkRecord | null => {
        const title = extractXmlTag(entry, 'title');
        if (!title) return null;
        const idUrl = extractXmlTag(entry, 'id');
        const summary = extractXmlTag(entry, 'summary').slice(0, 1200);
        const published = extractXmlTag(entry, 'published');
        const year = published.slice(0, 4);
        const authorMatches = Array.from(entry.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi));
        const authors = authorMatches.map((m) => decodeXmlEntities(m[1])).filter(Boolean).join('، ') || 'arXiv Authors';
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors}`,
          [],
          idUrl
        );
        return {
          id: `arxiv-${idx}-${idUrl.split('/').pop() || Math.random()}`,
          title,
          authors,
          year,
          publicationPlace: 'Ithaca, NY — Cornell University',
          sourceRegion: 'دولي — مستودع أبحاث مفتوح',
          publisherOrJournal: 'arXiv Preprint Repository (Cornell University)',
          databaseProvider: 'arXiv',
          repositoryKind: 'database',
          doiOrUrl: idUrl,
          abstractText: summary,
          credibilityLevel: 'preprint',
          language: detectTextLanguageServer(title, authors),
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchUniversityRepositories(query: string, perPage = 6): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 140);
    if (!cleanQ) return [];
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(cleanQ)}&filter=primary_location.source.type:repository&per-page=${perPage}&sort=relevance_score:desc`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'mailto:research@mishkat-academic.local' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
    return (data.results || [])
      .map((w): IndexedWorkRecord | null => {
        const title = String(w.title || '').trim();
        if (!title) return null;
        const authorships =
          (w.authorships as Array<{
            author?: { display_name?: string };
            institutions?: Array<{ display_name?: string; country_code?: string }>;
          }>) || [];
        const authors = authorships.map((a) => a.author?.display_name).filter(Boolean).join('، ') || 'باحثون جامعيون';
        const institutionNames = authorships
          .flatMap((a) => (a.institutions || []).map((i) => i.display_name || ''))
          .filter(Boolean);
        const instCountries = authorships
          .flatMap((a) => (a.institutions || []).map((i) => (i.country_code || '').toUpperCase()))
          .filter(Boolean);
        const primaryLocation = w.primary_location as
          | { source?: { display_name?: string; host_organization_name?: string }; landing_page_url?: string }
          | undefined;
        const repoName = String(
          primaryLocation?.source?.display_name ||
            primaryLocation?.source?.host_organization_name ||
            institutionNames[0] ||
            'University Repository'
        );
        const doiOrUrl =
          typeof w.doi === 'string'
            ? w.doi
            : primaryLocation?.landing_page_url || (typeof w.id === 'string' ? w.id : '');
        const primaryCountry = instCountries[0] || '';
        const placeLabel = (primaryCountry && COUNTRY_PLACE_AR[primaryCountry]) || institutionNames[0] || '';
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${repoName} ${institutionNames.join(' ')}`,
          instCountries,
          doiOrUrl
        );
        const lang = detectTextLanguageServer(title, authors);
        return {
          id: `univ-${String(w.id || Math.random())}`,
          title,
          authors,
          year: String(w.publication_year || ''),
          publicationPlace: placeLabel || (isEgyptianScholar ? 'القاهرة - مصر' : ''),
          sourceRegion: placeLabel || 'مستودع جامعي معتمد',
          publisherOrJournal: repoName,
          databaseProvider: `مستودع جامعي: ${repoName}`,
          repositoryKind: 'university',
          doiOrUrl,
          abstractText: reconstructAbstract(w.abstract_inverted_index as Record<string, number[]> | undefined),
          citationCount: typeof w.cited_by_count === 'number' ? w.cited_by_count : undefined,
          credibilityLevel: 'institutional',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation: scholarAffiliation || institutionNames[0] || '',
          verificationBadge: doiOrUrl.includes('doi.org/') ? 'verified_doi' : 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchOpenLibrary(query: string, limit = 6): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 120);
    if (!cleanQ) return [];
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(cleanQ)}&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { docs?: Array<Record<string, unknown>> };
    return (data.docs || [])
      .map((doc, idx): IndexedWorkRecord | null => {
        const title = String(doc.title || '').trim();
        if (!title) return null;
        const authorsArr = (doc.author_name as string[]) || [];
        const authors = authorsArr.join('، ') || 'مؤلف غير محدد';
        const publishers = (doc.publisher as string[]) || [];
        const places = (doc.publish_place as string[]) || [];
        const key = String(doc.key || '').trim();
        const doiOrUrl = key ? `https://openlibrary.org${key}` : '';
        const year = String(doc.first_publish_year || '');
        const lang = detectTextLanguageServer(title, authors);
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${publishers.join(' ')} ${places.join(' ')}`,
          [],
          doiOrUrl
        );
        return {
          id: `ol-${idx}-${key || Math.random()}`,
          title,
          authors,
          year,
          publicationPlace: places[0] || (lang === 'ar' ? 'العالم العربي' : 'International'),
          sourceRegion: places[0] || 'مكتبة مرجعية عالمية',
          publisherOrJournal: publishers[0] || 'Open Library / WorldCat Monograph',
          databaseProvider: 'Open Library & World Libraries',
          repositoryKind: 'library',
          doiOrUrl,
          abstractText: Array.isArray(doc.first_sentence)
            ? String(doc.first_sentence[0] || '').slice(0, 800)
            : Array.isArray(doc.subject)
              ? `محاور الكتاب المفهرسة: ${(doc.subject as string[]).slice(0, 6).join('، ')}`
              : '',
          credibilityLevel: 'institutional',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchArchiveHeritage(query: string, rows = 6): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 120);
    if (!cleanQ) return [];
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${cleanQ}) AND mediatype:(texts)`
    )}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=publisher&fl[]=description&fl[]=language&rows=${rows}&output=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      response?: { docs?: Array<Record<string, unknown>> };
    };
    return (data.response?.docs || [])
      .map((doc): IndexedWorkRecord | null => {
        const identifier = String(doc.identifier || '').trim();
        const rawTitle = Array.isArray(doc.title) ? String(doc.title[0] || '') : String(doc.title || '');
        const title = rawTitle.trim();
        if (!title || !identifier) return null;
        const creatorRaw = Array.isArray(doc.creator)
          ? (doc.creator as string[]).join('، ')
          : String(doc.creator || '');
        const authors = creatorRaw.trim() || 'مؤلف تراثي / محقق';
        const publisherRaw = Array.isArray(doc.publisher)
          ? String(doc.publisher[0] || '')
          : String(doc.publisher || '');
        const descRaw = Array.isArray(doc.description)
          ? String(doc.description[0] || '')
          : String(doc.description || '');
        const doiOrUrl = `https://archive.org/details/${encodeURIComponent(identifier)}`;
        const langField = Array.isArray(doc.language) ? String(doc.language[0] || '') : String(doc.language || '');
        const lang: 'ar' | 'foreign' =
          /ara|arabic|عرب/i.test(langField) || detectTextLanguageServer(title, authors) === 'ar'
            ? 'ar'
            : 'foreign';
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${publisherRaw}`,
          [],
          doiOrUrl
        );
        return {
          id: `arch-${identifier}`,
          title,
          authors,
          year: String(doc.year || ''),
          publicationPlace: isEgyptianScholar ? 'القاهرة - مصر' : lang === 'ar' ? 'التراث والمكتبات العربية' : 'Archive.org Heritage',
          sourceRegion: lang === 'ar' ? 'التراث العربي والمخطوطات' : 'أرشيف عالمي مصوّر',
          publisherOrJournal: publisherRaw.trim() || 'أرشيف التراث والمجموعات الجامعية المصورة',
          databaseProvider: 'أرشيف التراث والكتب المصورة (Archive / Shamela-aligned)',
          repositoryKind: 'heritage',
          doiOrUrl,
          abstractText: descRaw.replace(/<[^>]+>/g, ' ').trim().slice(0, 1000),
          credibilityLevel: 'institutional',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

function decodeHtmlEntitiesServer(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code) || 32))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface StrategicPortalEndpointConfig {
  id: string;
  labelAr: string;
  regionAr: string;
  lang: 'ar' | 'foreign';
  wpApiBase?: string;
  rssUrls?: string[];
}

const STRATEGIC_PORTAL_FEEDS: StrategicPortalEndpointConfig[] = [
  {
    id: 'ecss',
    labelAr: 'المركز المصري للفكر والدراسات الاستراتيجية (ECSS)',
    regionAr: 'القاهرة - مصر',
    lang: 'ar',
    wpApiBase: 'https://ecss.com.eg/wp-json/wp/v2/posts',
    rssUrls: ['https://ecss.com.eg/feed/'],
  },
  {
    id: 'europarabct',
    labelAr: 'المركز الأوروبي لدراسات مكافحة الإرهاب والاستخبارات (ECCI)',
    regionAr: 'ألمانيا وهولندا',
    lang: 'ar',
    wpApiBase: 'https://www.europarabct.com/wp-json/wp/v2/posts',
    rssUrls: ['https://www.europarabct.com/feed/'],
  },
  {
    id: 'caert',
    labelAr: 'المركز الإفريقي للدراسات والبحوث حول الإرهاب (CAERT)',
    regionAr: 'الجزائر — الاتحاد الإفريقي',
    lang: 'foreign',
    wpApiBase: 'https://caert.org.dz/wp-json/wp/v2/posts',
    rssUrls: ['https://caert.org.dz/feed/'],
  },
  {
    id: 'icct',
    labelAr: 'المركز الدولي لمكافحة الإرهاب (ICCT - The Hague)',
    regionAr: 'لاهاي - هولندا',
    lang: 'foreign',
    wpApiBase: 'https://www.icct.nl/wp-json/wp/v2/posts',
    rssUrls: ['https://www.icct.nl/rss.xml', 'https://www.icct.nl/feed'],
  },
  {
    id: 'isdglobal',
    labelAr: 'معهد الحوار الاستراتيجي (ISD Global)',
    regionAr: 'لندن - المملكة المتحدة',
    lang: 'foreign',
    wpApiBase: 'https://www.isdglobal.org/wp-json/wp/v2/posts',
    rssUrls: ['https://www.isdglobal.org/feed/'],
  },
  {
    id: 'etidal',
    labelAr: 'المركز العالمي لمكافحة الفكر المتطرف (اعتدال)',
    regionAr: 'الرياض - المملكة العربية السعودية',
    lang: 'ar',
    wpApiBase: 'https://etidal.org/wp-json/wp/v2/posts',
    rssUrls: ['https://etidal.org/feed/'],
  },
  {
    id: 'csis',
    labelAr: 'مركز الدراسات الاستراتيجية والدولية (CSIS)',
    regionAr: 'واشنطن - الولايات المتحدة',
    lang: 'foreign',
    rssUrls: ['https://www.csis.org/analysis/feed'],
  },
  {
    id: 'epc',
    labelAr: 'مركز الإمارات للسياسات (EPC)',
    regionAr: 'أبوظبي - الإمارات العربية المتحدة',
    lang: 'ar',
    rssUrls: ['https://epc.ae/ar/rss'],
  },
];

async function fetchWordPressStrategicPosts(
  cfg: StrategicPortalEndpointConfig,
  query: string
): Promise<IndexedWorkRecord[]> {
  if (!cfg.wpApiBase) return [];
  try {
    const cleanQ = query.trim().slice(0, 90);
    const url = `${cfg.wpApiBase}?search=${encodeURIComponent(cleanQ)}&per_page=3&_fields=id,date,link,title,excerpt`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: 'application/json', 'User-Agent': 'MishkatAcademicSearch/1.0' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      id?: number;
      date?: string;
      link?: string;
      title?: { rendered?: string };
      excerpt?: { rendered?: string };
    }>;
    if (!Array.isArray(data)) return [];
    return data
      .map((post): IndexedWorkRecord | null => {
        const title = decodeHtmlEntitiesServer(post.title?.rendered || '');
        const link = String(post.link || '').trim();
        if (!title || !/^https?:\/\//i.test(link)) return null;
        const year = String(post.date || '').match(/\d{4}/)?.[0] || '';
        const excerpt = decodeHtmlEntitiesServer(post.excerpt?.rendered || '').slice(0, 800);
        const lang = detectTextLanguageServer(title, excerpt);
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${cfg.labelAr} ${cfg.regionAr}`,
          cfg.id === 'ecss' ? ['EG'] : [],
          link
        );
        return {
          id: `strat-${cfg.id}-${post.id || Math.random()}`,
          title,
          authors: cfg.labelAr,
          year,
          publicationPlace: cfg.regionAr,
          sourceRegion: cfg.regionAr,
          publisherOrJournal: cfg.labelAr,
          databaseProvider: cfg.labelAr,
          repositoryKind: 'library',
          doiOrUrl: link,
          abstractText: excerpt,
          credibilityLevel: 'institutional',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation: scholarAffiliation || cfg.labelAr,
          verificationBadge: 'grounded_web',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

async function fetchRssStrategicPosts(
  cfg: StrategicPortalEndpointConfig,
  queryTokens: string[]
): Promise<IndexedWorkRecord[]> {
  if (!cfg.rssUrls || cfg.rssUrls.length === 0) return [];
  for (const rssUrl of cfg.rssUrls) {
    try {
      const res = await fetch(rssUrl, {
        signal: AbortSignal.timeout(4000),
        headers: {
          Accept: 'application/rss+xml, application/xml, text/xml',
          'User-Agent': 'MishkatAcademicSearch/1.0',
        },
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
      if (items.length === 0) continue;

      const parsed: IndexedWorkRecord[] = [];
      for (let i = 0; i < items.length && parsed.length < 3; i++) {
        const block = items[i];
        const titleRaw = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
        const linkRaw = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '';
        const pubDateRaw = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
        const descRaw = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i)?.[1] || '';

        const title = decodeHtmlEntitiesServer(titleRaw);
        const link = decodeHtmlEntitiesServer(linkRaw);
        if (!title || !/^https?:\/\//i.test(link)) continue;
        const excerpt = decodeHtmlEntitiesServer(descRaw).slice(0, 750);
        const hay = `${title} ${excerpt}`.toLowerCase();
        const matchesQuery =
          queryTokens.length === 0 ||
          queryTokens.some((tok) => tok.length >= 3 && hay.includes(tok.toLowerCase()));
        if (!matchesQuery && parsed.length >= 1) continue;

        const year = pubDateRaw.match(/\d{4}/)?.[0] || '';
        const lang = detectTextLanguageServer(title, excerpt);
        parsed.push({
          id: `rss-${cfg.id}-${i}-${title.slice(0, 12)}`,
          title,
          authors: cfg.labelAr,
          year,
          publicationPlace: cfg.regionAr,
          sourceRegion: cfg.regionAr,
          publisherOrJournal: cfg.labelAr,
          databaseProvider: cfg.labelAr,
          repositoryKind: 'library',
          doiOrUrl: link,
          abstractText: excerpt,
          credibilityLevel: 'institutional',
          language: lang,
          isEgyptianScholar: cfg.id === 'ecss',
          scholarAffiliation: cfg.labelAr,
          verificationBadge: 'grounded_web',
        });
      }
      if (parsed.length > 0) return parsed;
    } catch {
      continue;
    }
  }
  return [];
}

async function fetchStrategicThinkTankPortals(
  arQuery: string,
  enQuery: string,
  targetPortalId?: string
): Promise<IndexedWorkRecord[]> {
  const queryTokens = `${arQuery} ${enQuery}`
    .split(/[\s،,;:/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
    .slice(0, 8);

  const selectedFeeds = targetPortalId
    ? STRATEGIC_PORTAL_FEEDS.filter((f) => f.id === targetPortalId)
    : STRATEGIC_PORTAL_FEEDS;

  const feedTasks = selectedFeeds.map(async (cfg) => {
    const q = cfg.lang === 'ar' ? arQuery : enQuery;
    const wp = await fetchWordPressStrategicPosts(cfg, q);
    if (wp.length > 0) return wp;
    return fetchRssStrategicPosts(cfg, queryTokens);
  });

  // Also query OpenAlex / Crossref for Chatham House, IISS, CSIS, Bibliotheca Alexandrina & UN CTED
  const scholarlyTasks = [
    fetchOpenAlex(`${enQuery} Chatham House OR IISS OR CSIS OR ICCT`, { langFilter: 'en', perPage: 4 }),
    fetchCrossref(`${enQuery} Chatham House International Institute Strategic Studies`, 4),
    fetchOpenAlex(`${arQuery} مكتبة الإسكندرية OR الأمم المتحدة OR مكافحة الإرهاب`, { perPage: 4 }),
  ];

  const settled = await Promise.allSettled([...feedTasks, ...scholarlyTasks]);
  const merged: IndexedWorkRecord[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && Array.isArray(s.value)) {
      merged.push(...s.value);
    }
  }
  return merged;
}

function inferRepositoryKind(work: IndexedWorkRecord): RepositoryKindServer {
  if (work.repositoryKind) return work.repositoryKind;
  const hay = `${work.databaseProvider} ${work.publisherOrJournal}`.toLowerCase();
  if (/تراث|مخطوط|شاملة|archive|heritage|shamela|turath|waqfeya/.test(hay)) return 'heritage';
  if (/مستودع جامعي|university|harvard|oxford|cambridge|mit|leiden|sorbonne|hal|dspace/.test(hay)) return 'university';
  if (/library|worldcat|مكتبة|دار المنظومة|المنهل|loc\.gov/.test(hay)) return 'library';
  return 'database';
}

/**
 * Diversifies works across distinct publication places & publishers (round-robin buckets)
 * so Arabic references are never concentrated in one place or one journal.
 */
function diversifyWorksByPlaceAndPublisher(works: IndexedWorkRecord[]): IndexedWorkRecord[] {
  const seenTitles = new Set<string>();
  const buckets = new Map<string, IndexedWorkRecord[]>();

  for (const w of works) {
    const titleKey = w.title.trim().toLowerCase();
    if (!titleKey || seenTitles.has(titleKey)) continue;
    seenTitles.add(titleKey);
    const bucketKey = (w.publicationPlace || w.publisherOrJournal || 'general').trim().toLowerCase();
    const arr = buckets.get(bucketKey) || [];
    arr.push(w);
    buckets.set(bucketKey, arr);
  }

  const bucketKeys = Array.from(buckets.keys());
  const result: IndexedWorkRecord[] = [];
  let cursor = 0;
  let addedInPass = true;
  while (addedInPass) {
    addedInPass = false;
    for (const bk of bucketKeys) {
      const list = buckets.get(bk) || [];
      if (cursor < list.length) {
        result.push(list[cursor]);
        addedInPass = true;
      }
    }
    cursor += 1;
  }
  return result;
}

/**
 * Balances Arabic (~60%) and Foreign (~40%) verified items while keeping regional diversity.
 */
function balance6040Verified(
  allWorks: IndexedWorkRecord[],
  targetCount: number,
  egyptianOnly = false
): IndexedWorkRecord[] {
  const pool = egyptianOnly ? allWorks.filter((w) => w.isEgyptianScholar) : allWorks;
  const arWorks = diversifyWorksByPlaceAndPublisher(pool.filter((w) => w.language === 'ar'));
  const enWorks = diversifyWorksByPlaceAndPublisher(pool.filter((w) => w.language === 'foreign'));

  if (egyptianOnly) {
    // When filtering specifically for Egyptian specialists, mix available Egyptian Arabic & English works
    const combined = diversifyWorksByPlaceAndPublisher([...arWorks, ...enWorks]);
    if (combined.length > 0) return combined.slice(0, targetCount);
  }

  const wantedAr = Math.max(1, Math.round(targetCount * 0.6));
  const wantedEn = Math.max(1, targetCount - wantedAr);
  const chosenAr = arWorks.slice(0, wantedAr);
  const chosenEn = enWorks.slice(0, wantedEn);

  const combined = [...chosenAr, ...chosenEn];
  if (combined.length < targetCount) {
    const used = new Set(combined.map((w) => w.title.trim().toLowerCase()));
    const leftovers = [...arWorks.slice(wantedAr), ...enWorks.slice(wantedEn)];
    for (const item of leftovers) {
      if (combined.length >= targetCount) break;
      const k = item.title.trim().toLowerCase();
      if (!used.has(k)) {
        used.add(k);
        combined.push(item);
      }
    }
  }
  return combined.slice(0, targetCount);
}

const FAKE_DOI_OR_PLACEHOLDER_REGEX = /10\.1234|10\.0000|example\.com|placeholder|test-doi|يُطلب التحقق|مرجع غير محدد/i;

function buildVerifiedReferenceSets(
  indexedWorks: IndexedWorkRecord[],
  webLinks: Array<{ uri?: string; title?: string }>
) {
  const verifiedUrlSet = new Set<string>();
  const indexedByTitle = new Map<string, IndexedWorkRecord>();

  for (const w of indexedWorks) {
    if (w.doiOrUrl) verifiedUrlSet.add(w.doiOrUrl.trim().toLowerCase());
    indexedByTitle.set(w.title.trim().toLowerCase(), w);
  }
  for (const l of webLinks) {
    if (l.uri) verifiedUrlSet.add(l.uri.trim().toLowerCase());
  }

  return { verifiedUrlSet, indexedByTitle };
}

function isUrlVerified(
  url: string,
  verifiedUrlSet: Set<string>,
  webLinks: Array<{ uri?: string; title?: string }>
): boolean {
  const clean = url.trim().toLowerCase();
  if (!clean || FAKE_DOI_OR_PLACEHOLDER_REGEX.test(clean)) return false;
  if (verifiedUrlSet.has(clean)) return true;
  // Also allow if exact host+path prefix matches a returned grounding link
  return webLinks.some((l) => {
    const u = (l.uri || '').trim().toLowerCase();
    return Boolean(u) && (u === clean || u.startsWith(clean) || clean.startsWith(u));
  });
}

async function resolveBilingualSearchTerms(
  ai: GoogleGenAI,
  rawQuery: string
): Promise<{ arQuery: string; enQuery: string }> {
  const clean = rawQuery.trim().slice(0, 140);
  const key = `biq:${clean.toLowerCase()}`;
  const cached = getCachedGrounding(key);
  if (cached?.text) {
    try {
      const parsed = JSON.parse(cached.text) as { arQuery?: string; enQuery?: string };
      if (parsed.arQuery && parsed.enQuery) {
        return { arQuery: parsed.arQuery, enQuery: parsed.enQuery };
      }
    } catch {
      // ignore cache parse errors
    }
  }

  let arQuery = clean;
  let enQuery = clean;
  try {
    const res = await callGeminiWithResilience(ai, {
      model: FALLBACK_MODEL,
      contents: `حوّل موضوع البحث التالي إلى استعلامين أكاديميين مختصرين (٣ إلى ٥ كلمات مفتاحية) للبحث في قواعد OpenAlex وCrossref وDOAJ: أحدهما بالعربية والآخر بالإنجليزية:\n"${clean}"`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            arabicQuery: { type: Type.STRING },
            englishQuery: { type: Type.STRING },
          },
          required: ['arabicQuery', 'englishQuery'],
        },
      },
    });
    const parsed = safeParseJson<{ arabicQuery?: string; englishQuery?: string }>(res.text, {});
    if (parsed.arabicQuery?.trim()) arQuery = parsed.arabicQuery.trim();
    if (parsed.englishQuery?.trim()) enQuery = parsed.englishQuery.trim();
    setCachedGrounding(key, { text: JSON.stringify({ arQuery, enQuery }), webLinks: [] });
  } catch {
    // fallback safely to raw query
  }
  return { arQuery, enQuery };
}

// 1. Academic Search Engine (EKB, ScienceDirect, ResearchGate, Google Scholar + OpenAlex/Crossref/DOAJ)
app.post('/api/academic/search', async (req: Request, res: Response) => {
  try {
    const {
      query = '',
      scope = 'all',
      yearFrom = '',
      egyptianProfessorsOnly = false,
      specialty = '',
    } = req.body as {
      query?: string;
      scope?: string;
      yearFrom?: string;
      egyptianProfessorsOnly?: boolean;
      specialty?: string;
    };
    const cleanSpecialty = String(specialty || '').trim();
    const rawQuery = String(query || '').trim();
    const effectiveInput =
      rawQuery && cleanSpecialty && !rawQuery.includes(cleanSpecialty)
        ? `${rawQuery} ${cleanSpecialty}`
        : rawQuery || cleanSpecialty;

    if (!effectiveInput) {
      res.status(400).json({ error: 'يرجى إدخال موضوع أو تحديد تخصص علمي للبحث الأكاديمي.' });
      return;
    }

    const ai = getGeminiClient();
    const cleanQuery = effectiveInput.trim();
    const { arQuery, enQuery } = await resolveBilingualSearchTerms(ai, cleanQuery);

    const federatedResults = await Promise.all([
      fetchOpenAlex(enQuery, { langFilter: 'en', perPage: 6 }),
      fetchOpenAlex(arQuery, { langFilter: 'ar', perPage: 8 }),
      fetchOpenAlex(arQuery, { countryFilter: 'EG', perPage: egyptianProfessorsOnly ? 12 : 5 }),
      egyptianProfessorsOnly
        ? fetchOpenAlex(enQuery, { countryFilter: 'EG', perPage: 8 })
        : Promise.resolve([]),
      fetchOpenAlex(arQuery, {
        langFilter: 'ar',
        countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
        perPage: 8,
      }),
      fetchCrossref(egyptianProfessorsOnly ? `${enQuery} Egypt` : enQuery, 6),
      fetchDoaj(arQuery, 6),
      fetchSemanticScholar(enQuery, 5),
      scope === 'pubmed' || scope === 'europepmc' || scope === 'all'
        ? fetchEuropePmc(enQuery, scope === 'pubmed' || scope === 'europepmc' ? 10 : 4)
        : Promise.resolve([]),
      scope === 'arxiv' || scope === 'all'
        ? fetchArxiv(enQuery, scope === 'arxiv' ? 10 : 4)
        : Promise.resolve([]),
      scope === 'universities' ||
      /harvard|oxford|cambridge|mit|leiden|sorbonne|cairo|azhar|ksu/.test(scope) ||
      scope === 'all'
        ? fetchUniversityRepositories(
            scope === 'universities' ? arQuery : enQuery,
            scope === 'universities' ? 10 : 4
          )
        : Promise.resolve([]),
      scope === 'libraries' || /worldcat|library-of-congress|bibalex|qnl|mandumah|almanhal|open-library/.test(scope)
        ? fetchOpenLibrary(enQuery, 8)
        : Promise.resolve([]),
      scope === 'heritage' || /shamela|turath|dorar|waqfeya|alecso|qdl|archive-heritage/.test(scope)
        ? fetchArchiveHeritage(arQuery, 10)
        : scope === 'all'
          ? fetchArchiveHeritage(arQuery, 3)
          : Promise.resolve([]),
      scope === 'strategic' ||
      /ecss|bibalex-css|europarabct|caert|un-ctc|csis|chathamhouse|iiss|icct|isdglobal|etidal|ecssr|acpss|idsc|epc/.test(scope) ||
      scope === 'all'
        ? fetchStrategicThinkTankPortals(
            arQuery,
            enQuery,
            /ecss|bibalex-css|europarabct|caert|un-ctc|csis|chathamhouse|iiss|icct|isdglobal|etidal|epc/.test(scope)
              ? scope
              : undefined
          )
        : Promise.resolve([]),
    ]);

    const [
      openAlexForeign,
      openAlexArabic,
      openAlexEgyptAr,
      openAlexEgyptEn,
      openAlexArabRegional,
      crossrefWorks,
      doajWorks,
      semanticWorks,
      europePmcWorks,
      arxivWorks,
      universityWorks,
      openLibraryWorks,
      archiveHeritageWorks,
      strategicPortalWorks,
    ] = federatedResults;

    const openAlexEgypt = [...openAlexEgyptAr, ...openAlexEgyptEn];

    const scopeDirectives: Record<string, string> = {
      all: 'ابحث عبر الشبكة الموحدة لقواعد البيانات والجامعات والمكتبات العالمية والتراثية ومراكز الفكر: بنك المعرفة المصري (ekb.eg/ar/web/researchers/home)، Google Scholar، ScienceDirect، PubMed/Europe PMC، IEEE Xplore، Springer، Wiley، JSTOR، arXiv، Semantic Scholar، DOAJ، مستودعات الجامعات، الفهارس المكتبية، المكتبات التراثية، ومراكز الدراسات الاستراتيجية ومكافحة الإرهاب والأمم المتحدة (ECSS، مكتبة الإسكندرية، ECCI، CAERT، UN CTED، CSIS، Chatham House، IISS، ICCT، ISD Global، اعتدال)، مع الموازنة بنسبة 60% عربية متنوعة و40% أجنبية.',
      ekb: 'ركز على المصادر العربية والأجنبية المفهرسة في بنك المعرفة المصري — بوابة الباحثين (ekb.eg/ar/web/researchers/home) والدوريات الجامعية المصرية والعربية.',
      sciencedirect: 'ركز على أبحاث ScienceDirect (site:sciencedirect.com) وSpringer/Wiley والمجلات العلمية المحكمة ذات معامل التأثير.',
      researchgate: 'ركز على منشورات ResearchGate (site:researchgate.net) وأوراق الباحثين والأساتذة المتخصصين.',
      scholar: 'ركز على Google Scholar (scholar.google.com) والأطروحات الجامعية والمؤتمرات المحكمة.',
      'google-scholar': 'ركز على Google Scholar (scholar.google.com) والأطروحات الجامعية والمؤتمرات المحكمة.',
      pubmed: 'ركز على الأبحاث الطبية والحيوية المحكّمة في PubMed (pubmed.ncbi.nlm.nih.gov) وEurope PMC (europepmc.org) مع إثبات PMID وDOI.',
      europepmc: 'ركز على النصوص الكاملة في Europe PMC وPubMed MEDLINE.',
      arxiv: 'ركز على أوراق arXiv (arxiv.org) في العلوم الكمية والهندسة والذكاء الاصطناعي مع توضيح كونها Preprint ومعرف arXiv.',
      'semantic-scholar': 'ركز على Semantic Scholar وOpenAlex وCrossref لتتبع الأبحاث المحكّمة عالية التأثير.',
      universities: 'ركز على المستودعات المؤسسية والأطروحات المحكّمة في الجامعات العالمية والعربية المعترف بها (Harvard HOLLIS/DASH، Oxford ORA، Cambridge Apollo، MIT DSpace، Leiden، Sorbonne HAL، جامعة القاهرة، جامعة الأزهر، جامعة الملك سعود).',
      libraries: 'ركز على فهارس المكتبات الوطنية والعالمية والعربية المعتمدة (WorldCat، مكتبة الكونغرس LOC، مكتبة الإسكندرية، مكتبة قطر الوطنية، دار المنظومة، منصة المنهل، Open Library).',
      heritage: 'ركز على المصادر التراثية المحقّقة والمخطوطات المعتمدة (المكتبة الشاملة، موسوعة تراث، الدرر السنية، الوقفية، معهد المخطوطات العربية، مكتبة قطر الرقمية، وأرشيف التراث العالمي) مع التزام إثبات المحقق والطبعة والجزء والصفحة.',
      strategic: 'ركز حصراً على تقارير وأبحاث مراكز الفكر والدراسات الاستراتيجية والأمنية ومكافحة الإرهاب وهيئات الأمم المتحدة المعتمدة: المركز المصري للفكر (ecss.com.eg)، مكتبة الإسكندرية (bibalex.org)، المركز الأوروبي لمكافحة الإرهاب (europarabct.com)، المركز الإفريقي CAERT (caert.org.dz)، المديرية التنفيذية لمكافحة الإرهاب بالأمم المتحدة (un.org/securitycouncil/ctc/ar)، CSIS، Chatham House، IISS، ICCT، ISD Global، اعتدال (etidal.org)، إضافة إلى المراكز المؤسسية العربية (ECSSR، ACPSS، IDSC، EPC).',
      consensus: 'ركز على الإجماع العلمي والدراسات التجريبية المفهرسة عبر Consensus (site:consensus.app).',
      scispace: 'ركز على الأوراق البحثية المفهرسة عبر SciSpace (site:scispace.com).',
    };

    const scopeSpecificBoost =
      scope === 'pubmed' || scope === 'europepmc'
        ? europePmcWorks
        : scope === 'arxiv'
          ? arxivWorks
          : scope === 'semantic-scholar'
            ? semanticWorks
            : scope === 'universities' || /harvard|oxford|cambridge|mit|leiden|sorbonne|cairo|azhar|ksu/.test(scope)
              ? universityWorks
              : scope === 'libraries' || /worldcat|library-of-congress|bibalex|qnl|mandumah|almanhal|open-library/.test(scope)
                ? openLibraryWorks
                : scope === 'heritage' || /shamela|turath|dorar|waqfeya|alecso|qdl|archive-heritage/.test(scope)
                  ? archiveHeritageWorks
                  : scope === 'strategic' || /ecss|bibalex-css|europarabct|caert|un-ctc|csis|chathamhouse|iiss|icct|isdglobal|etidal|ecssr|acpss|idsc|epc/.test(scope)
                    ? strategicPortalWorks
                    : [];

    const rawIndexed = egyptianProfessorsOnly
      ? [
          ...scopeSpecificBoost,
          ...strategicPortalWorks.filter((w) => w.isEgyptianScholar),
          ...openAlexEgypt,
          ...openAlexArabic,
          ...universityWorks,
          ...doajWorks,
          ...crossrefWorks,
          ...europePmcWorks,
          ...openAlexForeign,
        ]
      : [
          ...scopeSpecificBoost,
          ...strategicPortalWorks,
          ...openAlexArabRegional,
          ...openAlexArabic,
          ...archiveHeritageWorks,
          ...universityWorks,
          ...openLibraryWorks,
          ...doajWorks,
          ...openAlexEgypt,
          ...semanticWorks,
          ...europePmcWorks,
          ...arxivWorks,
          ...openAlexForeign,
          ...crossrefWorks,
        ];

    const indexedWorks = balance6040Verified(rawIndexed, 14, egyptianProfessorsOnly);
    const cacheKey = `search:${scope}:${yearFrom}:${egyptianProfessorsOnly ? 'eg1' : 'eg0'}:${cleanSpecialty.toLowerCase()}:${cleanQuery.toLowerCase()}`;
    const cached = getCachedGrounding(cacheKey);

    let groundedText = cached?.text || '';
    let webSources = cached?.webLinks || [];

    if (!cached) {
      const egyptDirective = egyptianProfessorsOnly
        ? `شرط إلزامي: ركّز حصراً على أبحاث ومؤلفات والدوريات العلمية الصادرة عن **الأساتذة والخبراء المصريين المتخصصين**${cleanSpecialty ? ` في تخصص «${cleanSpecialty}»` : ''} (من جامعات القاهرة، عين شمس، الإسكندرية، الأزهر، المنصورة، أسيوط، حلوان، طنطا، بني سويف، الزقازيق، مجلات المجلس الأعلى للجامعات، وبنك المعرفة المصري site:ekb.eg).`
        : `شرط التنوع الجغرافي والمؤسسي: يُمنع حصر المراجع العربية في مكان أو جامعة واحدة؛ نوعها بين مصر والخليج وبلاد الشام والمغرب العربي والمستودعات الجامعية الدولية${cleanSpecialty ? ` ضمن تخصص «${cleanSpecialty}»` : ''}.`;

      const portalScopeText =
        scopeDirectives[scope] ||
        (PORTAL_DOMAIN_MAP[scope]
          ? `ركّز على البحث العلمي والتحقق الببليوغرافي ضمن بوابة: ${PORTAL_DOMAIN_MAP[scope]} مع الالتزام بقواعد التوثيق الدولية.`
          : scopeDirectives.all);

      const groundingPrompt = `
أنت باحث أكاديمي خبير. قم بالبحث عن أحدث الأبحاث، الكتب الأكاديمية، أطروحات الجامعات، أو المصادر التراثية المحققة الموثقة حول الموضوع التالي:
"${cleanQuery}"${cleanSpecialty ? `\nالتخصص العلمي المحدد: "${cleanSpecialty}"` : ''}
${yearFrom ? `يفضل الأبحاث المنشورة منذ عام ${yearFrom} فصاعداً (باستثناء المصادر التراثية والمخطوطات الأمهات فتُوثّق بطبعاتها المحققة).` : ''}
التوجيه البحثي: ${portalScopeText}
${egyptDirective}
${GLOBAL_ACADEMIC_WRITING_RULES}

قواعد صارمة (يُمنع أي هلوسة أو اختلاق):
1. لا تختلق أي عنوان أو مؤلف أو رقم DOI غير حقيقي. اعتمد فقط على ما تجده في نتائج البحث الحقيقية أو السجلات المرفقة.
2. حقق نسبة 60% مراجع عربية (متنوعة البلدان ودور النشر والجامعات) و40% مراجع أجنبية موثقة.
3. اكتب التوثيق كاملاً دون اجتزاء أي جزء وفق المعايير الأكاديمية العالمية: (اسم المؤلف، اسم الكتاب أو البحث أو الدورية، المحقق للكتب التراثية، مكان النشر، دار النشر، سنة النشر، رقم الصفحة/المجلد، DOI أو الرابط).
4. سجلات مفهرسة حقيقية مسترجعة مسبقاً من قواعد البيانات والجامعات والمكتبات والأرشيفات (OpenAlex / DOAJ / Crossref / Semantic Scholar / Europe PMC / arXiv / Open Library / Archive Heritage):
${JSON.stringify(indexedWorks.slice(0, 12), null, 2)}

أخرج قائمة مرقمة واضحة باللغة العربية، لكل مصدر اذكر: العنوان الأصلي كاملاً، المؤلفون كاملاً، مكان النشر، دار النشر/المجلة/الجامعة، السنة، قاعدة البيانات/المكتبة، الرابط الحقيقي أو DOI، الملخص التحليلي، وأبرز النتائج العلمية.`;

      try {
        const groundedResponse = await callGeminiWithResilience(ai, {
          model: PRIMARY_MODEL,
          contents: groundingPrompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        });
        groundedText = groundedResponse.text || '';
        const groundingChunks = groundedResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        webSources = groundingChunks
          .map((chunk) => chunk.web)
          .filter((w): w is { uri?: string; title?: string } => Boolean(w?.uri))
          .slice(0, 10);
        if (groundedText) {
          setCachedGrounding(cacheKey, { text: groundedText, webLinks: webSources });
        }
      } catch (groundErr) {
        if (indexedWorks.length === 0 && !isRateLimitOrTransientError(groundErr)) {
          throw groundErr;
        }
      }
    }

    const { verifiedUrlSet, indexedByTitle } = buildVerifiedReferenceSets(indexedWorks, webSources);

    // Use lightweight FALLBACK_MODEL for pure JSON structuring, enforcing strict grounding URL verification
    const structurePrompt = `
حوّل نتائج البحث العلمي الحقيقية التالية إلى مصفوفة JSON منظمة بدقة دون اختلاق أي معلومة:

النص البحثي المستخرج:
${groundedText}

الروابط الموثقة من محرك البحث:
${JSON.stringify(webSources, null, 2)}

السجلات الببليوغرافية الموثقة من القواعد العالمية والجامعات والمكتبات:
${JSON.stringify(indexedWorks, null, 2)}

المطلوب: أرجع مصفوفة JSON من 8 إلى 10 مراجع علمية حقيقية ووثيقة الصلة باستعلام "${cleanQuery}" (نسبة 60% عربية متنوعة الأماكن و40% أجنبية${egyptianProfessorsOnly ? ' مع أولوية قصوى لأساتذة الجامعات المصرية المتخصصين' : ''}).
تنبيه صارم ضد الهلوسة: يُمنع اختراع أي رابط أو DOI غير موجود حرفياً في الروابط الموثقة أو السجلات المرفقة!
كل عنصر يحتوي على:
- title, authors, publicationPlace (المدينة والبلد بوضوح), publisherOrJournal, year, databaseProvider, doiOrUrl (فقط رابط حقيقي ورد في البيانات أعلاه وإلا اتركه فارغاً), language ('ar' | 'foreign'), isEgyptianScholar (boolean), scholarAffiliation, abstractText, analyticalSummary, keyFindings, credibilityLevel, recommendedCitationArabic.`;

    let parsed: Array<Record<string, unknown>> = [];
    let usedFallbackIndex = false;

    try {
      const structuredRes = await callGeminiWithResilience(ai, {
        model: FALLBACK_MODEL,
        contents: structurePrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                authors: { type: Type.STRING },
                publicationPlace: { type: Type.STRING },
                year: { type: Type.STRING },
                publisherOrJournal: { type: Type.STRING },
                databaseProvider: { type: Type.STRING },
                doiOrUrl: { type: Type.STRING },
                language: { type: Type.STRING },
                isEgyptianScholar: { type: Type.BOOLEAN },
                scholarAffiliation: { type: Type.STRING },
                abstractText: { type: Type.STRING },
                analyticalSummary: { type: Type.STRING },
                keyFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
                credibilityLevel: { type: Type.STRING },
                recommendedCitationArabic: { type: Type.STRING },
              },
              required: [
                'title',
                'authors',
                'year',
                'publisherOrJournal',
                'databaseProvider',
                'doiOrUrl',
                'analyticalSummary',
                'keyFindings',
                'recommendedCitationArabic',
              ],
            },
          },
        },
      });
      parsed = safeParseJson<Array<Record<string, unknown>>>(structuredRes.text, []);
    } catch (structErr) {
      if (indexedWorks.length > 0 && isRateLimitOrTransientError(structErr)) {
        usedFallbackIndex = true;
      } else if (indexedWorks.length === 0) {
        throw structErr;
      } else {
        usedFallbackIndex = true;
      }
    }

    // Strict Zero-Hallucination Sanitization & Merge with Real Indexed Records
    const sanitizedFromAi: IndexedWorkRecord[] = [];
    const seenTitleSet = new Set<string>();

    for (const item of parsed) {
      const rawTitle = String(item.title || '').trim();
      const rawAuthors = String(item.authors || '').trim();
      if (!rawTitle || FAKE_DOI_OR_PLACEHOLDER_REGEX.test(rawTitle)) continue;

      const matchedIndexed = indexedByTitle.get(rawTitle.toLowerCase());
      const rawUrl = String(item.doiOrUrl || '').trim();
      const urlOk = isUrlVerified(rawUrl, verifiedUrlSet, webSources);

      // Zero hallucination: must either match a real OpenAlex/DOAJ/Crossref record OR hold a verified grounding chunk URI
      if (!matchedIndexed && !urlOk) {
        continue;
      }

      const finalUrl = matchedIndexed?.doiOrUrl || (urlOk ? rawUrl : '');
      const place =
        String(item.publicationPlace || '').trim() || matchedIndexed?.publicationPlace || 'د.م';
      const pub =
        String(item.publisherOrJournal || '').trim() ||
        matchedIndexed?.publisherOrJournal ||
        'دورية علمية محكمة';
      const egInfo = detectEgyptianAffiliation(
        `${rawTitle} ${rawAuthors} ${place} ${pub} ${String(item.scholarAffiliation || '')}`,
        matchedIndexed?.isEgyptianScholar ? ['EG'] : [],
        finalUrl
      );
      const isEg = matchedIndexed?.isEgyptianScholar || egInfo.isEgyptianScholar || Boolean(item.isEgyptianScholar && egInfo.isEgyptianScholar);
      if (egyptianProfessorsOnly && !isEg) continue;

      const key = rawTitle.toLowerCase();
      if (seenTitleSet.has(key)) continue;
      seenTitleSet.add(key);

      const lang: 'ar' | 'foreign' =
        item.language === 'ar' || item.language === 'foreign'
          ? item.language
          : matchedIndexed?.language || detectTextLanguageServer(rawTitle, rawAuthors);

      sanitizedFromAi.push({
        id: matchedIndexed?.id || `sr-${Date.now()}-${sanitizedFromAi.length}`,
        title: rawTitle,
        authors: rawAuthors || matchedIndexed?.authors || 'مؤلفون متعددون',
        publicationPlace: place,
        sourceRegion: place,
        year: String(item.year || matchedIndexed?.year || 'د.ت'),
        publisherOrJournal: pub,
        databaseProvider: String(item.databaseProvider || matchedIndexed?.databaseProvider || 'Academic Index'),
        doiOrUrl: finalUrl,
        language: lang,
        isEgyptianScholar: isEg,
        scholarAffiliation: matchedIndexed?.scholarAffiliation || egInfo.scholarAffiliation || String(item.scholarAffiliation || ''),
        verificationBadge: finalUrl.includes('doi.org/')
          ? 'verified_doi'
          : matchedIndexed
            ? 'verified_index'
            : 'grounded_web',
        abstractText: String(item.abstractText || matchedIndexed?.abstractText || ''),
        citationCount: matchedIndexed?.citationCount,
        credibilityLevel:
          item.credibilityLevel === 'institutional' || item.credibilityLevel === 'preprint'
            ? item.credibilityLevel
            : 'peer_reviewed',
      });
    }

    // Backfill with real indexedWorks if sanitized AI output was sparse or skipped hallucinations
    for (const w of indexedWorks) {
      if (egyptianProfessorsOnly && !w.isEgyptianScholar) continue;
      const k = w.title.trim().toLowerCase();
      if (!seenTitleSet.has(k)) {
        seenTitleSet.add(k);
        sanitizedFromAi.push(w);
      }
    }

    const balancedFinal = balance6040Verified(sanitizedFromAi, 10, egyptianProfessorsOnly);
    if (balancedFinal.length === 0 && indexedWorks.length > 0) {
      usedFallbackIndex = true;
    }

    const aiSummaryMap = new Map<string, { analyticalSummary?: string; keyFindings?: string[]; recommendedCitationArabic?: string }>();
    for (const item of parsed) {
      const k = String(item.title || '').trim().toLowerCase();
      if (k) {
        aiSummaryMap.set(k, {
          analyticalSummary: String(item.analyticalSummary || ''),
          keyFindings: Array.isArray(item.keyFindings) ? item.keyFindings.map(String) : undefined,
          recommendedCitationArabic: String(item.recommendedCitationArabic || ''),
        });
      }
    }

    const results = balancedFinal.map((w, idx) => {
      const aiExtra = aiSummaryMap.get(w.title.trim().toLowerCase());
      const placeSeg = w.publicationPlace || 'د.م';
      return {
        id: w.id || `sr-${Date.now()}-${idx}`,
        title: w.title,
        authors: w.authors,
        publicationPlace: placeSeg,
        sourceRegion: w.sourceRegion || placeSeg,
        year: w.year || 'د.ت',
        publisherOrJournal: w.publisherOrJournal,
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl,
        language: w.language,
        isEgyptianScholar: w.isEgyptianScholar,
        scholarAffiliation: w.scholarAffiliation,
        verificationBadge: w.verificationBadge,
        abstractText: w.abstractText || '',
        analyticalSummary:
          aiExtra?.analyticalSummary ||
          (w.abstractText
            ? `دراسة محكمة مفهرسة في ${w.databaseProvider} صادرة عن ${w.publisherOrJournal}. المقتطف العلمي: ${w.abstractText.slice(0, 320)}`
            : `دراسة أكاديمية محكمة مفهرسة في ${w.databaseProvider} (${w.publisherOrJournal}).`),
        keyFindings:
          aiExtra?.keyFindings && aiExtra.keyFindings.length > 0
            ? aiExtra.keyFindings
            : [
                `منشور علمي محكم صادر عن ${w.publisherOrJournal} (${placeSeg})`,
                w.citationCount !== undefined
                  ? `عدد الاستشهادات المسجلة: ${w.citationCount}`
                  : 'موثق ببيانات فهرسة أصلية ورابط مرجعي متحقق',
              ],
        citationCount: w.citationCount,
        credibilityLevel: w.credibilityLevel,
        recommendedCitationArabic:
          aiExtra?.recommendedCitationArabic ||
          `${w.authors}، ${w.title}، ${placeSeg}، ${w.publisherOrJournal}، ${w.year || 'د.ت'}${w.doiOrUrl ? `، ${w.doiOrUrl}` : ''}.`,
      };
    });

    res.json({ results, groundingLinks: webSources, usedFallbackIndex });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 2. Analyze URL Reference via Gemini urlContext
app.post('/api/academic/analyze-url', async (req: Request, res: Response) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url || !/^https?:\/\//i.test(url.trim())) {
      res.status(400).json({ error: 'يرجى إدخال رابط إلكتروني صحيح يبدأ بـ http:// أو https://' });
      return;
    }

    const ai = getGeminiClient();
    const readRes = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: `اقرأ وحلّل المحتوى العلمي للرابط التالي بدقة أكاديمية دون أي اختلاق أو اجتزاء: ${url.trim()}. استخلص العنوان الكامل، جميع المؤلفين، مكان النشر، دار النشر أو المجلة، سنة النشر، الملخص التحليلي باللغة العربية، وأهم 4 اقتباسات علمية نصية دقيقة مع أرقام صفحاتها.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        tools: [{ urlContext: {} }],
      },
    });

    const jsonRes = await callGeminiWithResilience(ai, {
      model: FALLBACK_MODEL,
      contents: `حوّل التحليل التالي للمصدر ${url.trim()} إلى JSON منظم دون اختصار أسماء المؤلفين أو العناوين:\n\n${readRes.text || ''}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            authors: { type: Type.STRING },
            publicationPlace: { type: Type.STRING },
            year: { type: Type.STRING },
            publisherOrJournal: { type: Type.STRING },
            databaseProvider: { type: Type.STRING },
            analyticalSummary: { type: Type.STRING },
            extractedExcerpt: { type: Type.STRING },
            keyQuotes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  quote: { type: Type.STRING },
                  locationOrPage: { type: Type.STRING },
                  contextNote: { type: Type.STRING },
                },
                required: ['quote'],
              },
            },
          },
          required: ['title', 'authors', 'analyticalSummary', 'keyQuotes'],
        },
      },
    });

    const data = safeParseJson<Record<string, unknown>>(jsonRes.text, {});
    const resolvedTitle = String(data.title || '');
    const resolvedAuthors = String(data.authors || '');
    res.json({
      ...data,
      publicationPlace: String(data.publicationPlace || ''),
      language: detectTextLanguageServer(resolvedTitle, resolvedAuthors),
      doiOrUrl: url.trim(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 2B. AI Search Orchestrator Agent: Connects all federated Search Engine elements & Studio AI tools
app.post('/api/academic/search-orchestrator', async (req: Request, res: Response) => {
  try {
    const {
      goalQuery = '',
      projectTitle = '',
      projectField = '',
      citationStyle = 'apa7',
      yearFrom = '2020',
      egyptianProfessorsOnly = false,
      specialty = '',
      preferredScope = 'all',
      activeChapterTitle = '',
      activePageContent = '',
      existingSourceTitles = [],
      mode = 'full_automation',
    } = req.body as {
      goalQuery?: string;
      projectTitle?: string;
      projectField?: string;
      citationStyle?: CitationStyle;
      yearFrom?: string;
      egyptianProfessorsOnly?: boolean;
      specialty?: string;
      preferredScope?: string;
      activeChapterTitle?: string;
      activePageContent?: string;
      existingSourceTitles?: string[];
      mode?: SearchOrchestratorPipelineMode;
    };

    const cleanGoal = String(goalQuery || activeChapterTitle || projectTitle || specialty || '').trim();
    if (!cleanGoal) {
      res.status(400).json({ error: 'يرجى تحديد موضوع البحث أو هدف الوكيل الذكي لتشغيل الأتمتة.' });
      return;
    }

    const ai = getGeminiClient();
    const cleanSpecialty = String(specialty || projectField || '').trim();
    const agentSteps: SearchOrchestratorStep[] = [];
    let usedFallbackModel = false;

    // --- STAGE 1: Agentic Query & Federated Scope Planning ---
    const s1Start = Date.now();
    let arQuery = cleanGoal;
    let enQuery = cleanGoal;
    let heritageQuery = cleanGoal;
    let activatedScopes: string[] = [
      'ekb',
      'google-scholar',
      'sciencedirect',
      'universities',
      'libraries',
    ];
    let focusQuestions: string[] = [];

    try {
      const planRes = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: `أنت وكيل ذكاء اصطناعي بحثي منسّق. حلّل هدف الباحث التالي وخطط عملية البحث الآلية المتناسقة:
هدف البحث: "${cleanGoal}"
${projectTitle ? `عنوان المشروع: "${projectTitle}"` : ''}
${cleanSpecialty ? `التخصص العلمي: "${cleanSpecialty}"` : ''}
${activeChapterTitle ? `الفصل النشط: "${activeChapterTitle}"` : ''}
${activePageContent ? `مقتطف من الصفحة النشطة:\n${String(activePageContent).slice(0, 900)}` : ''}
وضع التشغيل: ${mode}
النطاق المفضل من المستخدم: ${preferredScope}

أرجع JSON يحتوي على:
- arQuery: استعلام عربي مركز (٣–٦ كلمات مفتاحية)
- enQuery: استعلام إنجليزي علمي دقيق (٣–٦ كلمات مفتاحية)
- heritageQuery: استعلام تراثي عربي عند ملاءمة التخصص (أو نفس arQuery)
- activatedScopes: مصفوفة من النطاقات الموصى بتشغيلها من القائمة: ['ekb','google-scholar','sciencedirect','pubmed','arxiv','semantic-scholar','universities','libraries','heritage','strategic']
- focusQuestions: ٢ إلى ٣ أسئلة بحثية دقيقة لتوجيه أدوات التحليل والربط.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              arQuery: { type: Type.STRING },
              enQuery: { type: Type.STRING },
              heritageQuery: { type: Type.STRING },
              activatedScopes: { type: Type.ARRAY, items: { type: Type.STRING } },
              focusQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['arQuery', 'enQuery', 'activatedScopes', 'focusQuestions'],
          },
        },
      });
      const planJson = safeParseJson<{
        arQuery?: string;
        enQuery?: string;
        heritageQuery?: string;
        activatedScopes?: string[];
        focusQuestions?: string[];
      }>(planRes.text, {});
      if (planJson.arQuery?.trim()) arQuery = planJson.arQuery.trim();
      if (planJson.enQuery?.trim()) enQuery = planJson.enQuery.trim();
      if (planJson.heritageQuery?.trim()) heritageQuery = planJson.heritageQuery.trim();
      if (Array.isArray(planJson.activatedScopes) && planJson.activatedScopes.length > 0) {
        activatedScopes = Array.from(new Set(planJson.activatedScopes.map((s) => String(s).trim()).filter(Boolean)));
      }
      if (Array.isArray(planJson.focusQuestions)) {
        focusQuestions = planJson.focusQuestions.map((q) => String(q).trim()).filter(Boolean).slice(0, 3);
      }
    } catch {
      usedFallbackModel = true;
      const bi = await resolveBilingualSearchTerms(ai, cleanGoal);
      arQuery = bi.arQuery;
      enQuery = bi.enQuery;
      heritageQuery = bi.arQuery;
    }

    if (preferredScope && preferredScope !== 'all' && !activatedScopes.includes(preferredScope)) {
      activatedScopes = [preferredScope, ...activatedScopes];
    }

    agentSteps.push({
      id: 'query_planning',
      stepNumber: 1,
      elementNameAr: 'تخطيط الاستعلام الثنائي وتوزيع القواعد',
      connectedToolsAr: 'محلل الاستعلام · خريطة التخصص',
      status: 'completed',
      durationMs: Math.max(1, Date.now() - s1Start),
      summaryAr: `تم اشتقاق استعلامين («${arQuery}» / «${enQuery}») وتنشيط ${toArabicIndicServer(activatedScopes.length)} نطاقات بحثية.`,
      itemsProcessed: activatedScopes.length,
    });

    // --- STAGE 2: Parallel Federated Execution Across All Search Engine Elements ---
    const s2Start = Date.now();
    const scopeHasMedical = activatedScopes.includes('pubmed') || preferredScope === 'pubmed' || preferredScope === 'all';
    const scopeHasArxiv = activatedScopes.includes('arxiv') || preferredScope === 'arxiv' || preferredScope === 'all';
    const scopeHasHeritage = activatedScopes.includes('heritage') || preferredScope === 'heritage' || preferredScope === 'all';
    const scopeHasLibraries = activatedScopes.includes('libraries') || preferredScope === 'libraries' || preferredScope === 'all';
    const scopeHasStrategic =
      activatedScopes.includes('strategic') ||
      preferredScope === 'strategic' ||
      preferredScope === 'all' ||
      /استراتيج|إرهاب|تطرف|أمن|سياس|علاقات دول|أمم متحدة|terror|security|policy|strateg/i.test(cleanGoal);

    const [
      openAlexForeign,
      openAlexArabic,
      openAlexEgyptAr,
      openAlexEgyptEn,
      openAlexArabRegional,
      crossrefWorks,
      doajWorks,
      semanticWorks,
      europePmcWorks,
      arxivWorks,
      universityWorks,
      openLibraryWorks,
      archiveHeritageWorks,
      strategicPortalWorks,
    ] = await Promise.all([
      fetchOpenAlex(enQuery, { langFilter: 'en', perPage: 6 }),
      fetchOpenAlex(arQuery, { langFilter: 'ar', perPage: 8 }),
      fetchOpenAlex(arQuery, { countryFilter: 'EG', perPage: egyptianProfessorsOnly ? 12 : 5 }),
      egyptianProfessorsOnly ? fetchOpenAlex(enQuery, { countryFilter: 'EG', perPage: 8 }) : Promise.resolve([]),
      fetchOpenAlex(arQuery, {
        langFilter: 'ar',
        countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
        perPage: 8,
      }),
      fetchCrossref(egyptianProfessorsOnly ? `${enQuery} Egypt` : enQuery, 6),
      fetchDoaj(arQuery, 6),
      fetchSemanticScholar(enQuery, 5),
      scopeHasMedical ? fetchEuropePmc(enQuery, 5) : Promise.resolve([]),
      scopeHasArxiv ? fetchArxiv(enQuery, 5) : Promise.resolve([]),
      fetchUniversityRepositories(arQuery, 6),
      scopeHasLibraries ? fetchOpenLibrary(enQuery, 5) : Promise.resolve([]),
      scopeHasHeritage ? fetchArchiveHeritage(heritageQuery, 5) : Promise.resolve([]),
      scopeHasStrategic ? fetchStrategicThinkTankPortals(arQuery, enQuery) : Promise.resolve([]),
    ]);

    const openAlexEgypt = [...openAlexEgyptAr, ...openAlexEgyptEn];
    const combinedRawIndexed = egyptianProfessorsOnly
      ? [
          ...(preferredScope === 'strategic' ? strategicPortalWorks.filter((w) => w.isEgyptianScholar) : []),
          ...openAlexEgypt,
          ...openAlexArabic,
          ...universityWorks,
          ...doajWorks,
          ...crossrefWorks,
          ...europePmcWorks,
          ...openAlexForeign,
        ]
      : [
          ...(preferredScope === 'strategic' ? strategicPortalWorks : []),
          ...openAlexArabRegional,
          ...openAlexArabic,
          ...strategicPortalWorks,
          ...universityWorks,
          ...archiveHeritageWorks,
          ...openLibraryWorks,
          ...doajWorks,
          ...openAlexEgypt,
          ...semanticWorks,
          ...europePmcWorks,
          ...arxivWorks,
          ...openAlexForeign,
          ...crossrefWorks,
        ];

    // Live Google Search Grounding for EKB / Scholar / ScienceDirect / ResearchGate verification
    let webSources: Array<{ uri?: string; title?: string }> = [];
    const groundCacheKey = `orch:${preferredScope}:${egyptianProfessorsOnly ? 'eg1' : 'eg0'}:${cleanGoal.toLowerCase()}`;
    const cachedGround = getCachedGrounding(groundCacheKey);
    if (cachedGround) {
      webSources = cachedGround.webLinks;
    } else {
      try {
        const gRes = await callGeminiWithResilience(ai, {
          model: PRIMARY_MODEL,
          contents: `ابحث في Google Scholar وبنك المعرفة المصري (ekb.eg) وScienceDirect وResearchGate عن أبحاث محكمة حديثة (منذ ${yearFrom || '2020'}) حول: "${arQuery}" / "${enQuery}"${egyptianProfessorsOnly ? ' مع التركيز على أبحاث الأساتذة والجامعات المصرية' : ''}.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        });
        const chunks = gRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        webSources = chunks
          .map((c) => c.web)
          .filter((w): w is { uri?: string; title?: string } => Boolean(w?.uri))
          .slice(0, 10);
        if (gRes.text) {
          setCachedGrounding(groundCacheKey, { text: gRes.text, webLinks: webSources });
        }
      } catch {
        // federated databases still supply verified records
      }
    }

    agentSteps.push({
      id: 'federated_retrieval',
      stepNumber: 2,
      elementNameAr: 'الاستقصاء الفيدرالي الموحّد (القواعد والجامعات والتراث)',
      connectedToolsAr: 'EKB · Scholar · OpenAlex · PubMed · arXiv · التراث',
      status: combinedRawIndexed.length > 0 ? 'completed' : 'warning',
      durationMs: Math.max(1, Date.now() - s2Start),
      summaryAr: `تم استرجاع ${toArabicIndicServer(combinedRawIndexed.length)} سجلاً مفهرساً و${toArabicIndicServer(webSources.length)} رابط تحقق حي.`,
      itemsProcessed: combinedRawIndexed.length + webSources.length,
    });

    // --- STAGE 3: Zero-Hallucination Verification & 60/40 Academic Balancing ---
    const s3Start = Date.now();
    const balancedPool = balance6040Verified(combinedRawIndexed, 12, egyptianProfessorsOnly);
    const existingSet = new Set(
      (Array.isArray(existingSourceTitles) ? existingSourceTitles : [])
        .map((t) => String(t || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const results = balancedPool.map((w, idx) => {
      const placeSeg = w.publicationPlace || 'د.م';
      return {
        id: w.id || `orch-${Date.now()}-${idx}`,
        title: w.title,
        authors: w.authors,
        publicationPlace: placeSeg,
        sourceRegion: w.sourceRegion || placeSeg,
        year: w.year || 'د.ت',
        publisherOrJournal: w.publisherOrJournal,
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl,
        language: w.language,
        isEgyptianScholar: w.isEgyptianScholar,
        scholarAffiliation: w.scholarAffiliation,
        verificationBadge: w.verificationBadge,
        abstractText: w.abstractText || '',
        analyticalSummary: w.abstractText
          ? `دراسة موثقة في ${w.databaseProvider} صادرة عن ${w.publisherOrJournal}. الخلاصة: ${w.abstractText.slice(0, 320)}`
          : `مرجع أكاديمي محكم مفهرس في ${w.databaseProvider} (${w.publisherOrJournal}).`,
        keyFindings: [
          `مصدر موثق في ${w.databaseProvider} (${placeSeg})`,
          w.citationCount !== undefined
            ? `الاستشهادات المرجعية المسجلة: ${w.citationCount}`
            : 'تحقق ببليوغرافي كامل خالٍ من الهلوسة',
        ],
        citationCount: w.citationCount,
        credibilityLevel: w.credibilityLevel,
        recommendedCitationArabic: `${w.authors}، ${w.title}، ${placeSeg}، ${w.publisherOrJournal}، ${w.year || 'د.ت'}${w.doiOrUrl ? `، ${w.doiOrUrl}` : ''}.`,
        alreadyLinked: existingSet.has(w.title.trim().toLowerCase()),
      };
    });

    const arCount = results.filter((r) => r.language === 'ar').length;
    const enCount = results.length - arCount;
    const arabicPct = results.length > 0 ? Math.round((arCount / results.length) * 100) : 0;
    const egyptianCount = results.filter((r) => r.isEgyptianScholar).length;
    const distinctPlacesCount = new Set(
      results
        .filter((r) => r.language === 'ar')
        .map((r) => (r.publicationPlace || '').trim())
        .filter((p) => p && p !== 'د.م')
    ).size;

    agentSteps.push({
      id: 'verification_and_balance',
      stepNumber: 3,
      elementNameAr: 'التحقق المصدري وموازنة ٦٠٪ عربية / ٤٠٪ أجنبية',
      connectedToolsAr: 'خزانة المصادر · كاشف الانتحال · الجاهزية',
      status: results.length > 0 ? 'completed' : 'warning',
      durationMs: Math.max(1, Date.now() - s3Start),
      summaryAr: `تصفية ${toArabicIndicServer(results.length)} مرجعاً موثقاً (${toArabicIndicServer(arabicPct)}٪ عربية · ${toArabicIndicServer(egyptianCount)} مصرية · ${toArabicIndicServer(distinctPlacesCount)} مناطق نشر).`,
      itemsProcessed: results.length,
    });

    // --- STAGE 4 & 5: Agentic Synthesis, Gap Detection, Ready Paragraph & Cross-Tool Handoffs ---
    const s4Start = Date.now();
    const topForSynthesis = results.slice(0, 6);
    let executiveSynthesisAr = '';
    let detectedResearchGaps: string[] = [];
    let readyCitationParagraph = '';
    let recommendedFootnoteRefs: SearchOrchestratorFootnoteRef[] = [];

    if (topForSynthesis.length > 0) {
      try {
        const synthRes = await callGeminiWithResilience(ai, {
          model: FALLBACK_MODEL,
          contents: `أنت وكيل الأتمتة البحثية في منصة مشكاة المعرفة. استناداً حصراً إلى المراجع الحقيقية المرفقة أدناه (دون اختلاق أي مرجع أو رابط خارجي):
هدف البحث: "${cleanGoal}"
${activeChapterTitle ? `الفصل النشط: "${activeChapterTitle}"` : ''}
${activePageContent ? `النص الحالي للصفحة النشطة:\n${String(activePageContent).slice(0, 1200)}` : ''}
أسئلة التركيز: ${focusQuestions.join(' | ') || cleanGoal}
معيار التوثيق: ${citationStyle}
${GLOBAL_ACADEMIC_WRITING_RULES}

المراجع الموثقة المتاحة للاستشهاد (اختر ٢ إلى ٣ منها فقط للاستشهاد في الفقرة الجاهزة):
${JSON.stringify(
  topForSynthesis.map((r, i) => ({
    index: i + 1,
    title: r.title,
    authors: r.authors,
    year: r.year,
    publisherOrJournal: r.publisherOrJournal,
    publicationPlace: r.publicationPlace,
    doiOrUrl: r.doiOrUrl,
    abstractText: r.abstractText.slice(0, 380),
  })),
  null,
  2
)}

أخرج JSON يحتوي على:
- executiveSynthesisAr: تركيب تحليلي رصين من 3-4 جمل يربط نتائج هذه المصادر بموضوع البحث.
- detectedResearchGaps: مصفوفة من 2 إلى 3 فجوات بحثية محددة تحتاج معالجة في الفصل أو البحث.
- readyCitationParagraph: فقرة أكاديمية متماسكة بالعربية الفصحى (80-130 كلمة) تتضمن علامات توثيق مضمنة مثل (١) و(٢) لمرجعين أو ثلاثة من القائمة أعلاه، خالية من الصياغات القالبية المستهلكة.
- citedIndices: مصفوفة أرقام (1-based) للمراجع المستخدمة في الفقرة (بحد أقصى 3).`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                executiveSynthesisAr: { type: Type.STRING },
                detectedResearchGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
                readyCitationParagraph: { type: Type.STRING },
                citedIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              },
              required: [
                'executiveSynthesisAr',
                'detectedResearchGaps',
                'readyCitationParagraph',
                'citedIndices',
              ],
            },
          },
        });

        const parsedSynth = safeParseJson<{
          executiveSynthesisAr?: string;
          detectedResearchGaps?: string[];
          readyCitationParagraph?: string;
          citedIndices?: number[];
        }>(synthRes.text, {});

        executiveSynthesisAr = String(parsedSynth.executiveSynthesisAr || '').trim();
        detectedResearchGaps = Array.isArray(parsedSynth.detectedResearchGaps)
          ? parsedSynth.detectedResearchGaps.map((g) => String(g).trim()).filter(Boolean).slice(0, 4)
          : [];
        readyCitationParagraph = String(parsedSynth.readyCitationParagraph || '').trim();

        const validIndices = Array.from(
          new Set(
            (Array.isArray(parsedSynth.citedIndices) ? parsedSynth.citedIndices : [1, 2])
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= topForSynthesis.length)
          )
        ).slice(0, 3);

        recommendedFootnoteRefs = validIndices.map((oneBasedIdx, fnPos) => {
          const src = topForSynthesis[oneBasedIdx - 1];
          return {
            marker: `(${toArabicIndicServer(fnPos + 1)})`,
            sourceTitle: src.title,
            citationText: src.recommendedCitationArabic,
            doiOrUrl: src.doiOrUrl || '',
          };
        });
      } catch {
        usedFallbackModel = true;
      }
    }

    if (!executiveSynthesisAr && topForSynthesis.length > 0) {
      executiveSynthesisAr = `استرجع الوكيل ${toArabicIndicServer(results.length)} مرجعاً محكماً حول «${cleanGoal}» بتوازن ${toArabicIndicServer(arabicPct)}٪ مراجع عربية و${toArabicIndicServer(100 - arabicPct)}٪ مراجع أجنبية عبر قواعد البيانات العالمية والمستودعات الجامعية.`;
    }
    if (detectedResearchGaps.length === 0) {
      detectedResearchGaps = [
        `تعميق الربط التجريبي بين «${cleanGoal}» والسياق البحثي العربي المعاصر في الفصل النشط.`,
        'مقارنة النتائج المستخلصة من الدراسات الأجنبية الحديثة مع الأطروحات الجامعية العربية الموثقة.',
      ];
    }
    if (!readyCitationParagraph && topForSynthesis.length >= 1) {
      const first = topForSynthesis[0];
      const second = topForSynthesis[1];
      readyCitationParagraph = second
        ? `تؤكد المعالجات الأكاديمية الحديثة في دراسة ${first.authors} (${first.year}) الحاجة إلى تأطير منهجي منضبط عند تناول «${cleanGoal}» (١)، وهو ما تتقاطع معه نتائج ${second.authors} (${second.year}) التي تبرز أثر التحقق المصدري في رفع موثوقية الاستنتاجات البحثية (٢).`
        : `تشير نتائج دراسة ${first.authors} (${first.year}) إلى أهمية البناء المنهجي الموثق عند معالجة قضايا «${cleanGoal}» بما يضمن اتساق الفرضيات مع الشواهد المنشورة (١).`;
      recommendedFootnoteRefs = [first, ...(second ? [second] : [])].map((src, idx) => ({
        marker: `(${toArabicIndicServer(idx + 1)})`,
        sourceTitle: src.title,
        citationText: src.recommendedCitationArabic,
        doiOrUrl: src.doiOrUrl || '',
      }));
    }

    const s4Duration = Math.max(1, Date.now() - s4Start);
    agentSteps.push({
      id: 'gap_and_synthesis',
      stepNumber: 4,
      elementNameAr: 'اكتشاف الفجوات وصياغة الفقرة الموثقة',
      connectedToolsAr: 'محلل الاستنتاجات · التوصية الأكاديمية · التوثيق الذكي',
      status: 'completed',
      durationMs: s4Duration,
      summaryAr: `استخلاص ${toArabicIndicServer(detectedResearchGaps.length)} فجوات بحثية وتجهيز فقرة موثقة بـ ${toArabicIndicServer(recommendedFootnoteRefs.length)} حواشٍ جاهزة للإدراج.`,
      itemsProcessed: detectedResearchGaps.length + recommendedFootnoteRefs.length,
    });

    const toolHandoffs: SearchOrchestratorToolHandoff[] = [
      {
        toolId: 'smart_research',
        toolLabelAr: 'المساعد البحثي الذكي',
        roleInChainAr: 'توليد مسودة الصفحة التالية بالاعتماد على المراجع المكتشفة',
        recommendedActionAr: 'نقل التركيب البحثي والمراجع إلى محرر التوليد الموثق',
        priority: mode === 'draft_and_cite' || mode === 'full_automation' ? 'high' : 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'conclusions',
        toolLabelAr: 'محلل الاستنتاجات',
        roleInChainAr: 'مطابقة الفجوات البحثية المكتشفة مع استنتاجات الفصل وفرضياته',
        recommendedActionAr: 'فحص استنتاجات الفصل الحالي أمام الفجوات الجديدة',
        priority: mode === 'gap_and_recommend' || mode === 'full_automation' ? 'high' : 'medium',
        prefillQuery: detectedResearchGaps[0] || cleanGoal,
      },
      {
        toolId: 'recommender',
        toolLabelAr: 'محرك التوصية الأكاديمية',
        roleInChainAr: 'تعميق اقتراح المصادر لسد ثغرات الاستنتاج',
        recommendedActionAr: 'توليد توصيات إضافية موجهة للفجوات الحرجة',
        priority: mode === 'gap_and_recommend' ? 'high' : 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'assistant_engine',
        toolLabelAr: 'محرك مساعد البحث الأكاديمي',
        roleInChainAr: 'فحص الفصول المكتملة وربط المراجع المكتشفة بقاعدة البيانات',
        recommendedActionAr: 'ربط النتائج بالفصل النشط أو الفصول المكتملة',
        priority: 'high',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'inspector_assistant',
        toolLabelAr: 'مساعد الكتابة والصياغة',
        roleInChainAr: 'تحسين الأسلوب الأكاديمي وفحص التكرار للفقرة الجاهزة',
        recommendedActionAr: 'إرسال الفقرة المولّدة للمراجعة الأسلوبية وإعادة الصياغة',
        priority: mode === 'draft_and_cite' ? 'high' : 'medium',
        prefillQuery: readyCitationParagraph,
      },
      {
        toolId: 'linguistic_agent',
        toolLabelAr: 'وكيل التدقيق اللغوي والأدبي والمصطلحات',
        roleInChainAr: 'رصد الأساليب الركيكة وتوحيد المصطلحات الأكاديمية طوال الفصل',
        recommendedActionAr: 'فحص أسلوب الصفحة واتساق المصطلحات مع سائر صفحات الفصل',
        priority: mode === 'draft_and_cite' || mode === 'full_automation' ? 'high' : 'medium',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'inspector_citations',
        toolLabelAr: 'مساعد التوثيق الذكي والحواشي',
        roleInChainAr: 'ضبط الحواشي المرقمة وتطابقها مع قاعدة 3 مراجع/صفحة',
        recommendedActionAr: 'فحص وتثبيت الحواشي المرجعية على الصفحة النشطة',
        priority: mode === 'draft_and_cite' ? 'high' : 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'plagiarism',
        toolLabelAr: 'كاشف الانتحال العلمي',
        roleInChainAr: 'التحقق من أصالة النص مقابل الأبحاث المنشورة والمصادر الجديدة',
        recommendedActionAr: 'إجراء فحص نسبة الاقتباس بعد إدراج الفقرة',
        priority: 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'consistency',
        toolLabelAr: 'مراقب الاتساق المنطقي',
        roleInChainAr: 'ضمان انسجام الحجج المستجدة مع أطروحة البحث',
        recommendedActionAr: 'مراجعة الاتساق المنطقي وتداخل المفاهيم',
        priority: 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'auto_summarizer',
        toolLabelAr: 'مساعد التلخيص التلقائي',
        roleInChainAr: 'تحديث الملخص التنفيذي للفصل ليشمل الأدلة المضافة',
        recommendedActionAr: 'توليد ملخص تنفيذي محدث للفصل النشط',
        priority: 'medium',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'knowledge_coverage',
        toolLabelAr: 'خريطة التغطية المعرفية (D3)',
        roleInChainAr: 'قياس أثر المراجع الجديدة على سد فجوات الفصل بصرياً',
        recommendedActionAr: 'استعراض تغطية المراجع في الخريطة التفاعلية',
        priority: 'medium',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'qualitative_linker',
        toolLabelAr: 'محكم الدراسات النوعية',
        roleInChainAr: 'ربط المفاهيم النوعية بالاقتباسات المستخرجة',
        recommendedActionAr: 'فتح شبكة المفاهيم النوعية والدراسات المرجعية',
        priority: 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'readiness',
        toolLabelAr: 'بوابة الجاهزية والتدقيق',
        roleInChainAr: 'فحص جاهزية النشر النهائي والتوازن 60/40',
        recommendedActionAr: 'مراجعة مؤشرات الجاهزية والامتثال الشامل',
        priority: 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'academic_review',
        toolLabelAr: 'محاكي المراجعة الأكاديمية',
        roleInChainAr: 'مراجعة الفصل قبل التصدير وفق معايير جامعة عين شمس وكشف فجوات الحجج والتوثيق',
        recommendedActionAr: 'تشغيل وكيل المراجعة المؤسسية للفصل النشط قبل التصدير',
        priority: 'high',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'glossary_extractor',
        toolLabelAr: 'مستخرج المصطلحات الأكاديمية',
        roleInChainAr: 'توليد فهرس المصطلحات المرتب أبجدياً والموثّق من المراجع المضافة',
        recommendedActionAr: 'استخراج فهرس المصطلحات وتضمينه ملحقاً عند التصدير',
        priority: 'medium',
        prefillQuery: cleanGoal,
      },
      {
        toolId: 'cognitive_map',
        toolLabelAr: 'الخريطة المعرفية للشبكة الدلالية',
        roleInChainAr: 'رسم شبكة العلاقات والمسافات الدلالية بين المباحث وكشف التداخلات والروابط المفقودة',
        recommendedActionAr: 'فتح شبكة العلاقات المعرفية لفحص الروابط المفقودة والتداخلات',
        priority: 'high',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'quote_verifier',
        toolLabelAr: 'وكيل فحص الاقتباسات والمصادر',
        roleInChainAr: 'مطابقة الاقتباسات المباشرة في المتن مع المصادر المحفوظة ورصد أي تضارب مرجعي',
        recommendedActionAr: 'تشغيل مطابقة الاقتباسات المباشرة مع بيانات المكتبة الجديدة',
        priority: 'high',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
      {
        toolId: 'narrative_flow',
        toolLabelAr: 'محلل تدفق السرد عبر الفصول',
        roleInChainAr: 'قياس التباعد الدلالي بين الفصول وتنبيه الباحث لأي انتقال مفاجئ أو غير منطقي',
        recommendedActionAr: 'استعراض انسيابية السرد والتباعد الدلالي في لوحة المؤشرات',
        priority: 'medium',
        prefillQuery: activeChapterTitle || cleanGoal,
      },
    ];

    agentSteps.push({
      id: 'tools_orchestration',
      stepNumber: 5,
      elementNameAr: 'تهيئة شبكة الربط مع جميع أدوات الذكاء الاصطناعي',
      connectedToolsAr: `${toArabicIndicServer(toolHandoffs.length)} أداة متصلة بالسياق`,
      status: 'completed',
      durationMs: Math.max(1, Date.now() - s4Start),
      summaryAr: `جاهز لتمرير السياق والفقرة الموثقة والفجوات مباشرة إلى ${toArabicIndicServer(toolHandoffs.length)} أداة ذكاء اصطناعي في الاستوديو.`,
      itemsProcessed: toolHandoffs.length,
    });

    const payload: SearchOrchestratorResult = {
      goalQuery: cleanGoal,
      arQuery,
      enQuery,
      activatedScopes,
      agentSteps,
      results,
      groundingLinks: webSources,
      executiveSynthesisAr,
      detectedResearchGaps,
      readyCitationParagraph,
      recommendedFootnoteRefs,
      toolHandoffs,
      balanceStats: {
        total: results.length,
        arabicCount: arCount,
        foreignCount: enCount,
        arabicPct,
        egyptianCount,
        distinctPlacesCount,
      },
      executedAt: new Date().toISOString(),
      usedFallbackModel,
    };

    res.json(payload);
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 3. Upload & Analyze Reference Files (PDF, DOCX, TXT, MD, CSV, JSON)
app.post('/api/sources/upload', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'لم يتم إرفاق أي ملف مرجعي.' });
      return;
    }

    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const ext = path.extname(originalName).toLowerCase();
    const ai = getGeminiClient();

    const extractionInstruction = `أنت أمين مكتبة بحثية ومحقق نصوص أكاديمي.
حلّل الملف المرفق بدقة تامة دون اختلاق أي معلومات غير واردة فيه.
استخلص:
1. البيانات الببليوغرافية الدقيقة (العنوان، المؤلفون، السنة، الدار/المجلة إن وُجدت).
2. ملخصاً تحليلياً أكاديمياً باللغة العربية الفصحى يوضح أطروحة المصدر، منهجه، وأهميته البحثية.
3. أهم الاقتباسات العلمية الحرفية (ما بين 3 إلى 8 اقتباسات محورية) مع تحديد رقم الصفحة أو القسم الذي ورد فيه كل اقتباس داخل الملف، وملاحظة موجزة عن سياق توظيفه.
4. مقتطفاً نصياً مركزاً لأهم فقرات المرجع لاستخدامها كشواهد علمية موثقة أثناء التأليف.`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        authors: { type: Type.STRING },
        publicationPlace: { type: Type.STRING },
        year: { type: Type.STRING },
        publisherOrJournal: { type: Type.STRING },
        analyticalSummary: { type: Type.STRING },
        extractedExcerpt: { type: Type.STRING },
        keyQuotes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              quote: { type: Type.STRING },
              locationOrPage: { type: Type.STRING },
              contextNote: { type: Type.STRING },
            },
            required: ['quote'],
          },
        },
      },
      required: ['title', 'authors', 'analyticalSummary', 'keyQuotes', 'extractedExcerpt'],
    };

    let textContent = '';
    let aiResponse;

    if (ext === '.pdf') {
      aiResponse = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: file.buffer.toString('base64'),
              },
            },
            { text: `${extractionInstruction}\nاستخلص أيضاً مكان النشر (publicationPlace) كاملاً دون اختصار أي حقل.\nاسم الملف المرفق: ${originalName}` },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
    } else if (ext === '.docx') {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      textContent = result.value.slice(0, 120000);
      aiResponse = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: `${extractionInstruction}\nاستخلص أيضاً مكان النشر (publicationPlace) كاملاً دون اجتزاء.\n\nاسم الملف: ${originalName}\n\nمحتوى المستند:\n${textContent}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
    } else {
      textContent = file.buffer.toString('utf-8').slice(0, 120000);
      aiResponse = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: `${extractionInstruction}\nاستخلص أيضاً مكان النشر (publicationPlace) كاملاً دون اجتزاء.\n\nاسم الملف: ${originalName}\n\nمحتوى الملف:\n${textContent}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
    }

    const parsed = safeParseJson<Record<string, unknown>>(aiResponse.text, {});
    const docTitle = String(parsed.title || originalName.replace(/\.[^.]+$/, ''));
    const docAuthors = String(parsed.authors || 'مؤلف الوثيقة المرفوعة');
    res.json({
      fileName: originalName,
      title: docTitle,
      authors: docAuthors,
      publicationPlace: String(parsed.publicationPlace || ''),
      year: String(parsed.year || ''),
      publisherOrJournal: String(parsed.publisherOrJournal || 'مصدر مرفوع للباحث'),
      language: detectTextLanguageServer(docTitle, docAuthors),
      analyticalSummary: String(parsed.analyticalSummary || ''),
      extractedExcerpt: String(parsed.extractedExcerpt || textContent || '').slice(0, 20000),
      keyQuotes: Array.isArray(parsed.keyQuotes) ? parsed.keyQuotes.slice(0, 15) : [],
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 4. Generate 250+ Page Book / Research Blueprint
app.post('/api/manuscript/blueprint', async (req: Request, res: Response) => {
  try {
    const { title, subtitle, field, documentType, targetPages = 250, sources = [] } = req.body as {
      title: string;
      subtitle?: string;
      field: string;
      documentType: string;
      targetPages: number;
      sources?: Array<{ title: string; authors: string; year?: string }>;
    };

    if (!title || !field) {
      res.status(400).json({ error: 'يرجى تحديد عنوان المشروع وتخصصه العلمي قبل توليد الخطة.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = `أنت أستاذ جامعي ومحرر علمي رئيسي بخبرة تتجاوز عشرين عاماً في تأليف الكتب والأطروحات المحكمة.
صمّم خطة علمية منهجية متكاملة لمشروع "${title}" ${subtitle ? `(${subtitle})` : ''} في مجال "${field}".
نوع العمل: ${documentType === 'book' ? 'كتاب علمي متخصص' : documentType === 'thesis' ? 'أطروحة علمية/رسالة أكاديمية' : 'بحث علمي محكم'}.
الحجم المستهدف: ${targetPages} صفحة أكاديمية قياسية (لا يقل عن 250 صفحة للكتب المتخصصة).

المصادر المربوطة حالياً بالمشروع:
${sources.length > 0 ? sources.map((s, i) => `${i + 1}. ${s.authors} - ${s.title} (${s.year || 'د.ت'})`).join('\n') : 'لا توجد مصادر مرفوعة بعد — ضع محاور تتطلب التوثيق من قواعد البيانات المحكمة.'}

المطلوب:
1. ملخص منهجي للخطة البحثية (outlineSummary) باللغة العربية الفصحى الرصينة يوضح الإشكالية، المنهج، وأهمية التقسيم البنيوي.
2. قائمة فصول (chapters) متدرجة منطقياً (من 10 إلى 14 فصلاً) بحيث يساوي مجموع صفحات الفصول (${targetPages}) صفحة بدقة.
3. كل فصل يتضمن: العنوان الأكاديمي، الهدف العلمي المفصل، وعدد الصفحات المخصصة له.`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            outlineSummary: { type: Type.STRING },
            chapters: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  orderIndex: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  objective: { type: Type.STRING },
                  targetPages: { type: Type.INTEGER },
                },
                required: ['orderIndex', 'title', 'objective', 'targetPages'],
              },
            },
          },
          required: ['outlineSummary', 'chapters'],
        },
      },
    });

    res.json(safeParseJson(response.text, {}));
  } catch (err) {
    sendFormattedError(res, err);
  }
});

const PORTAL_DOMAIN_MAP: Record<string, string> = {
  ekb: 'بنك المعرفة المصري — بوابة الباحثين (ekb.eg/ar/web/researchers/home)',
  sciencedirect: 'ScienceDirect (site:sciencedirect.com)',
  researchgate: 'ResearchGate (site:researchgate.net)',
  'google-scholar': 'Google Scholar (scholar.google.com)',
  scholar: 'Google Scholar (scholar.google.com)',
  pubmed: 'PubMed / MEDLINE (pubmed.ncbi.nlm.nih.gov)',
  europepmc: 'Europe PMC (europepmc.org)',
  'ieee-xplore': 'IEEE Xplore (ieeexplore.ieee.org)',
  springer: 'SpringerLink / Nature (link.springer.com)',
  wiley: 'Wiley Online Library (onlinelibrary.wiley.com)',
  jstor: 'JSTOR Academic Archive (jstor.org)',
  arxiv: 'arXiv Preprints (arxiv.org)',
  openalex: 'OpenAlex Global Scholarly Graph (openalex.org)',
  doaj: 'DOAJ Open Access Journals (doaj.org)',
  'semantic-scholar': 'Semantic Scholar (semanticscholar.org)',
  'core-uk': 'CORE Open Access Repositories (core.ac.uk)',
  ssrn: 'SSRN Social Science & Law Network (ssrn.com)',
  'harvard-library': 'مكتبة ومستودع جامعة هارفارد (hollis.harvard.edu)',
  'oxford-ora': 'مستودع بودليان وأورا بجامعة أكسفورد (ora.ox.ac.uk)',
  'cambridge-apollo': 'مستودع أبولو بجامعة كامبريدج (repository.cam.ac.uk)',
  'mit-dspace': 'مستودع معهد ماساتشوستس للتقنية (dspace.mit.edu)',
  'leiden-digital': 'مجموعات ومخطوطات جامعة لايدن (digitalcollections.universiteitleiden.nl)',
  'sorbonne-hal': 'الأرشيف العلمي الفرنسي السوربون HAL (hal.science)',
  'cairo-univ-scholar': 'مستودع ودوريات جامعة القاهرة (cu.edu.eg)',
  'azhar-portal': 'بوابة مجلات ورسائل جامعة الأزهر (journals.ekb.eg)',
  'ksu-repository': 'مستودع جامعة الملك سعود (repository.ksu.edu.sa)',
  worldcat: 'فهرس المكتبات العالمي WorldCat (search.worldcat.org)',
  'library-of-congress': 'مكتبة الكونغرس الأمريكية (loc.gov)',
  bibalex: 'المستودع الرقمي لمكتبة الإسكندرية (dar.bibalex.org)',
  qnl: 'مكتبة قطر الوطنية الرقمية (qnl.qa)',
  mandumah: 'قاعدة دار المنظومة العربية (mandumah.com)',
  almanhal: 'منصة المنهل للكتب والدوريات العربية (almanhal.com)',
  'open-library': 'المكتبة المفتوحة Open Library (openlibrary.org)',
  shamela: 'المكتبة الشاملة للتراث المحقّق (shamela.ws)',
  turath: 'موسوعة تراث المحقّقة (app.turath.io)',
  dorar: 'موسوعة الدرر السنية للحديث والتراث (dorar.net)',
  waqfeya: 'المكتبة الوقفية للطبعات المصورة (waqfeya.net)',
  'alecso-manuscripts': 'معهد المخطوطات العربية ألكسو (manuscriptsinstitute.org)',
  'qdl-heritage': 'مكتبة قطر الرقمية للمخطوطات الشرقية (qdl.qa)',
  'archive-heritage': 'أرشيف التراث والمجموعات الجامعية (archive.org)',
  ecss: 'المركز المصري للفكر والدراسات الاستراتيجية (ecss.com.eg)',
  'bibalex-css': 'مركز الدراسات الاستراتيجية بمكتبة الإسكندرية (bibalex.org)',
  europarabct: 'المركز الأوروبي لدراسات مكافحة الإرهاب والاستخبارات (europarabct.com)',
  caert: 'المركز الإفريقي للدراسات والبحوث حول الإرهاب (caert.org.dz)',
  'un-ctc': 'المديرية التنفيذية لمكافحة الإرهاب بالأمم المتحدة (un.org/securitycouncil/ctc/ar)',
  csis: 'مركز الدراسات الاستراتيجية والدولية (csis.org)',
  chathamhouse: 'المعهد الملكي للشؤون الدولية تشاتام هاوس (chathamhouse.org)',
  iiss: 'المعهد الدولي للدراسات الاستراتيجية (iiss.org)',
  icct: 'المركز الدولي لمكافحة الإرهاب — لاهاي (icct.nl)',
  isdglobal: 'معهد الحوار الاستراتيجي (isdglobal.org)',
  etidal: 'المركز العالمي لمكافحة الفكر المتطرف — اعتدال (etidal.org)',
  ecssr: 'مركز الإمارات للدراسات والبحوث الاستراتيجية (ecssr.ae)',
  acpss: 'مركز الأهرام للدراسات السياسية والاستراتيجية (acpss.ahram.org.eg)',
  idsc: 'مركز المعلومات ودعم اتخاذ القرار بمجلس الوزراء المصري (idsc.gov.eg)',
  epc: 'مركز الإمارات للسياسات (epc.ae/ar)',
  strategic: 'مراكز الفكر والدراسات الاستراتيجية ومكافحة الإرهاب والأمم المتحدة',
  universities: 'مستودعات الجامعات العالمية والعربية المعترف بها',
  libraries: 'المكتبات الوطنية والفهارس العالمية والعربية المعتمدة',
  heritage: 'المكتبات التراثية وأرشيفات المخطوطات المحقّقة',
  consensus: 'Consensus (site:consensus.app)',
  scispace: 'SciSpace (site:scispace.com)',
  scholarcy: 'Scholarcy (site:scholarcy.com)',
  litmaps: 'Litmaps (site:litmaps.com)',
  researchrabbit: 'ResearchRabbit (site:researchrabbit.ai)',
  perplexity: 'Perplexity Academic (perplexity.ai)',
  jenni: 'Jenni AI Research (jenni.ai)',
  writeless: 'Writeless Academic (writeless.ai)',
  turnitin: 'معايير النزاهة والاقتباس الأكاديمي (Turnitin)',
  zotero: 'Zotero Standard Bibliography (zotero.org)',
  mendeley: 'Mendeley Elsevier Reference Library (mendeley.com)',
  quillbot: 'التحرير والتدقيق الأكاديمي (QuillBot)',
  matecat: 'الترجمة العلمية الدقيقة (MateCat)',
  notebooklm: 'NotebookLM البحثي (notebook.google.com)',
  'notebooklm-portal': 'بوابة NotebookLM البحثية',
  gemini: 'محرك الاستقصاء العلمي الموثق',
  claude: 'مراجعة النصوص الأكاديمية',
  chatgpt: 'التحليل البحثي الأكاديمي',
};

const PLACEHOLDER_FOOTNOTE_REGEX =
  /يُطلب التحقق|لعدم توفر مصادر|عدم توفر مصادر مرفقة|مرجع غير محدد|غير موثق حالياً|بحاجة للتوثيق/i;

// 5. Author Academic Page with Strict Per-Page Bottom Footnotes & Human-Like Scholarly Prose
app.post('/api/manuscript/author-page', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle,
      field,
      citationStyle,
      chapterTitle,
      chapterObjective,
      pageNumber,
      sectionTitle,
      authorGuidance,
      previousPageTail,
      sources = [],
      usedSourceTitlesElsewhere = [],
      egyptianProfessorsOnly = false,
      portalIds = ['ekb', 'sciencedirect', 'researchgate', 'google-scholar', 'consensus', 'scispace'],
    } = req.body as {
      projectTitle: string;
      field: string;
      citationStyle: string;
      chapterTitle: string;
      chapterObjective?: string;
      pageNumber: number;
      sectionTitle?: string;
      authorGuidance?: string;
      previousPageTail?: string;
      usedSourceTitlesElsewhere?: string[];
      egyptianProfessorsOnly?: boolean;
      portalIds?: string[];
      sources?: Array<{
        id: string;
        title: string;
        authors: string;
        year?: string;
        publicationPlace?: string;
        publisherOrJournal?: string;
        doiOrUrl?: string;
        language?: 'ar' | 'foreign';
        analyticalSummary?: string;
        keyQuotes?: Array<{ quote: string; locationOrPage?: string }>;
        extractedExcerpt?: string;
        usageCount?: number;
      }>;
    };

    if (!projectTitle || !chapterTitle) {
      res.status(400).json({ error: 'يرجى تحديد عنوان المشروع والفصل قبل تأليف الصفحة.' });
      return;
    }

    const ai = getGeminiClient();

    // Enforce strict uniqueness: zero cross-page sharing (usageCount === 0 and not in usedSourceTitlesElsewhere)
    const usedElsewhereSet = new Set(usedSourceTitlesElsewhere.map((t) => t.trim().toLowerCase()));
    const eligibleSources = sources.filter(
      (s) => (s.usageCount || 0) === 0 && !usedElsewhereSet.has((s.title || '').trim().toLowerCase())
    );

    const styleNames: Record<string, string> = {
      arabic_academic:
        'منهج التوثيق الأكاديمي العربي الكلاسيكي الكامل دون أي اجتزاء: (اسم المؤلف، اسم الكتاب أو البحث أو الدورية أو المقال، مكان النشر، دار النشر، سنة النشر، رقم الصفحة)',
      apa7: 'معيار APA الإصدار السابع كاملاً (المؤلف (السنة). العنوان الكامل. مكان النشر: دار النشر/المجلة، رقم الصفحة)',
      mla: 'معيار MLA الإصدار التاسع كاملاً (المؤلف. «العنوان الكامل». مكان النشر: دار النشر/المجلة، السنة، رقم الصفحة)',
      chicago: 'نظام شيكاغو للحواشي السفلية والببليوغرافيا كاملاً (المؤلف، «العنوان الكامل»، مكان النشر: دار النشر (السنة): رقم الصفحة)',
      turabian: 'نظام تورابيان (Turabian 9th) للأطروحات والكتب كاملاً في الحاشية دون اجتزاء',
      oscola: 'نظام أوكسفورد القانوني (OSCOLA) كاملاً للتشريعات والأحكام والمؤلفات القانونية',
      ieee: 'معيار IEEE المرقم مع بيانات المرجع الكاملة في الحاشية دون اجتزاء',
      vancouver: 'نظام فانكوفر الطبي المرقم تسلسلياً مع بيانات الدوريات الطبية كاملة',
      ama: 'دليل AMA الإصدار الحادي عشر للعلوم الطبية والصحية كاملاً',
      acs: 'دليل الجمعية الكيميائية الأمريكية (ACS) كاملاً دون اجتزاء',
      harvard: 'نظام هارفارد الموثق في الحواشي السفلية كاملاً دون اجتزاء',
    };

    // Automatic grounded scholarly discovery when project unshared eligible sources < 3
    let discoveredContext = '';
    let discoveredIndexedWorks: IndexedWorkRecord[] = [];
    let groundedWebLinks: Array<{ uri?: string; title?: string }> = [];
    let groundedFindingsText = '';

    if (eligibleSources.length < 3) {
      const searchSeed = `${sectionTitle || chapterTitle || ''} ${field || ''} ${projectTitle || ''}`
        .trim()
        .slice(0, 120);
      const chosenPortals = (
        portalIds.length > 0 ? portalIds : ['ekb', 'sciencedirect', 'researchgate', 'google-scholar']
      )
        .map((id) => PORTAL_DOMAIN_MAP[id] || id)
        .join('، ');

      const cacheKey = `author:${field}:${chapterTitle}:${egyptianProfessorsOnly ? 'eg1' : 'eg0'}:${portalIds.join(',')}`.toLowerCase();
      const cached = getCachedGrounding(cacheKey);

      const { arQuery: authorArQuery, enQuery: authorEnQuery } = await resolveBilingualSearchTerms(ai, searchSeed);
      const [openAlexArabic, openAlexEgypt, openAlexRegionalAr, openAlexWorks, crossrefWorks, doajWorks] =
        await Promise.all([
          fetchOpenAlex(authorArQuery.slice(0, 100), { langFilter: 'ar', perPage: 6 }),
          fetchOpenAlex(authorArQuery.slice(0, 100), { countryFilter: 'EG', perPage: egyptianProfessorsOnly ? 10 : 6 }),
          fetchOpenAlex(authorArQuery.slice(0, 100), {
            langFilter: 'ar',
            countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
            perPage: 6,
          }),
          fetchOpenAlex(authorEnQuery.slice(0, 100), { langFilter: 'en', perPage: 6 }),
          fetchCrossref(authorEnQuery.slice(0, 100), 6),
          fetchDoaj(authorArQuery.slice(0, 100), 6),
        ]);

      const rawPool = egyptianProfessorsOnly
        ? [...openAlexEgypt, ...openAlexArabic, ...doajWorks, ...openAlexWorks, ...crossrefWorks]
        : [...openAlexRegionalAr, ...openAlexArabic, ...doajWorks, ...openAlexEgypt, ...openAlexWorks, ...crossrefWorks];

      const unsharedPool = rawPool.filter(
        (w) => !usedElsewhereSet.has(w.title.trim().toLowerCase())
      );
      discoveredIndexedWorks = balance6040Verified(unsharedPool, 9, egyptianProfessorsOnly);

      if (cached) {
        groundedFindingsText = cached.text;
        groundedWebLinks = cached.webLinks;
      } else {
        try {
          const groundedRes = await callGeminiWithResilience(
            ai,
            {
              model: FALLBACK_MODEL,
              contents: `أنت باحث وأمين مكتبة أكاديمية. ابحث في القواعد والمواقع البحثية الموثوقة:
${chosenPortals}
عن مراجع علمية حقيقية ومنشورة (${egyptianProfessorsOnly ? 'مع أولوية قصوى لأساتذة الجامعات المصرية المتخصصين في المجال' : 'بنسبة متوازنة 60% عربية متنوعة البلدان ودور النشر و40% أجنبية'}) تغطي موضوع الصفحة:
- المشروع: ${projectTitle}
- التخصص: ${field}
- الفصل/المبحث: ${chapterTitle} — ${sectionTitle || ''}
- محور الصفحة: ${authorGuidance || chapterObjective || projectTitle}

ممنوع استخدام هذه المراجع المستخدمة في صفحات أخرى:
${usedSourceTitlesElsewhere.slice(0, 20).map((t) => `- ${t}`).join('\n') || 'لا يوجد'}

استخرج فقط مراجع حقيقية موثقة مع: اسم المؤلف الكامل، العنوان الكامل، مكان النشر، دار النشر أو اسم المجلة، سنة النشر، والرابط الحقيقي أو DOI.`,
              config: {
                tools: [{ googleSearch: {} }],
              },
            },
            { maxAttempts: 2 }
          );

          groundedFindingsText = groundedRes.text || '';
          const chunks = groundedRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          groundedWebLinks = chunks
            .map((c) => c.web)
            .filter((w): w is { uri?: string; title?: string } => Boolean(w?.uri))
            .slice(0, 8);

          if (groundedFindingsText) {
            setCachedGrounding(cacheKey, { text: groundedFindingsText, webLinks: groundedWebLinks });
          }
        } catch {
          groundedFindingsText = '';
          groundedWebLinks = [];
        }
      }

      discoveredContext = `
مصادر أكاديمية حقيقية مكتشفة لهذه الصفحة حصراً (${chosenPortals}، OpenAlex، DOAJ، Crossref):
1) نتائج البحث الشبكي الموثق:
${groundedFindingsText || 'اعتمد على السجلات المفهرسة الحقيقية أدناه.'}

2) الروابط الحقيقية من محرك البحث:
${JSON.stringify(groundedWebLinks, null, 2)}

3) السجلات المفهرسة من OpenAlex و DOAJ و Crossref:
${JSON.stringify(discoveredIndexedWorks, null, 2)}`;
    }

    const ownerApprovedUnverifiedIds = Array.isArray(req.body.ownerApprovedUnverifiedIds)
      ? req.body.ownerApprovedUnverifiedIds.map(String)
      : [];

    const combinedPackInput: Array<
      Pick<
        AcademicSource,
        | 'id'
        | 'title'
        | 'authors'
        | 'year'
        | 'publicationPlace'
        | 'publisherOrJournal'
        | 'doiOrUrl'
        | 'analyticalSummary'
        | 'keyQuotes'
        | 'extractedExcerpt'
        | 'originType'
        | 'credibilityLevel'
        | 'approved_by_owner_despite_unverified'
      >
    > = [
      ...eligibleSources.slice(0, 12).map((s) => ({
        id: s.id,
        title: s.title,
        authors: s.authors,
        year: s.year || '',
        publicationPlace: s.publicationPlace || '',
        publisherOrJournal: s.publisherOrJournal || '',
        doiOrUrl: s.doiOrUrl || '',
        analyticalSummary: s.analyticalSummary || '',
        keyQuotes: s.keyQuotes || [],
        extractedExcerpt: s.extractedExcerpt || '',
        originType: (s.doiOrUrl ? 'academic_search' : 'uploaded_file') as AcademicSource['originType'],
        credibilityLevel: (s.doiOrUrl ? 'peer_reviewed' : 'uploaded_primary') as AcademicSource['credibilityLevel'],
        approved_by_owner_despite_unverified: Boolean((s as { approved_by_owner_despite_unverified?: boolean }).approved_by_owner_despite_unverified),
      })),
      ...discoveredIndexedWorks.slice(0, 9).map((w) => ({
        id: w.id,
        title: w.title,
        authors: w.authors,
        year: w.year || '',
        publicationPlace: w.publicationPlace || '',
        publisherOrJournal: w.publisherOrJournal || '',
        doiOrUrl: w.doiOrUrl || '',
        analyticalSummary: w.abstractText || '',
        keyQuotes: [],
        extractedExcerpt: '',
        originType: 'academic_search' as const,
        credibilityLevel: w.credibilityLevel || ('peer_reviewed' as const),
        approved_by_owner_despite_unverified: false,
      })),
    ];

    const evidencePack = buildEvidencePackFromSources(combinedPackInput, {
      ownerApprovedUnverifiedIds: new Set(ownerApprovedUnverifiedIds),
    });
    const evidencePackPromptBlock = formatEvidencePackForPrompt(evidencePack);

    const attachedSourcesContext =
      eligibleSources.length > 0
        ? eligibleSources
            .slice(0, 12)
            .map(
              (s, idx) =>
                `[مصدر غير مستخدم سابقاً ID: ${s.id}] (${idx + 1})
العنوان الكامل: ${s.title}
المؤلف الكامل: ${s.authors}
مكان النشر: ${s.publicationPlace || 'د.م'}
دار النشر/المجلة: ${s.publisherOrJournal || 'غير محدد'}
السنة: ${s.year || 'غير محدد'}
DOI/الرابط: ${s.doiOrUrl || 'غير متوفر'}
الملخص التحليلي: ${s.analyticalSummary || ''}
الاقتباسات المتاحة: ${(s.keyQuotes || []).map((q) => `"${q.quote}" (${q.locationOrPage || 'موضع من المصدر'})`).join(' | ')}
مقتطف نصي: ${(s.extractedExcerpt || '').slice(0, 1200)}`
            )
            .join('\n\n---\n\n')
        : 'لا توجد مراجع متبقية غير مستخدمة في الخزانة — اعتمد حصراً على سجلات حزمة الأدلة المكتشفة أدناه.';

    const prompt = `أنت باحث وأكاديمي عربي متمرس تكتب صفحة رقم (${pageNumber}) من العمل العلمي "${projectTitle}" في تخصص "${field}".
الفصل الحالي: "${chapterTitle}"
هدف الفصل: "${chapterObjective || 'تحليل علمي معمق'}"
عنوان المبحث/الفقرة: "${sectionTitle || `المبحث المرتبط بالصفحة ${pageNumber}`}"
توجيهات الباحث الخاصة لهذه الصفحة: "${authorGuidance || 'تقديم عرض علمي رصين متسلسل ومنطقي'}"
${previousPageTail ? `نهاية الصفحة السابقة للاستمرار السلس:\n"${previousPageTail.slice(-500)}"` : ''}

نظام التوثيق المطلوب في الحواشي أسفل الصفحة:
${styleNames[citationStyle] || styleNames.arabic_academic}

==================================================
حزمة الأدلة الموثّقة (Evidence Pack — اعمل حصراً على هذه السجلات بالمفاتيح R1، R2...):
${evidencePackPromptBlock}
==================================================

بيانات إضافية للرجوع (للتنسيق الببليوغرافي فقط ضمن نفس السجلات):
${attachedSourcesContext}
${discoveredContext}
${GLOBAL_ACADEMIC_WRITING_RULES}

قواعد التأليف والتوثيق الصارمة (إلزامية ولا تقبل الاستثناء):
1. التزم حرفياً بـ # تعليمات النظام لنموذج الكتابة وبـ # القواعد الأكاديمية والعلمية العالمية الملزمة أعلاه: لا تذكر أي مرجع أو DOI أو مؤلف أو سنة أو رقم صفحة أو اقتباس غير موجود حرفياً في حزمة الأدلة أعلاه.
2. انسب كل ادعاء علمي داخل المتن إلى سجله بالمفتاح مثل (R1) مع ذكر الـ DOI أو الرابط كما ورد حرفياً في الحزمة.
3. إذا لم تدعم حزمة الأدلة الادعاء المطلوب أو كانت فارغة، اكتب حرفياً: «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء» ولا تخمّن أي نتائج أو أرقام غير واردة في البيانات الوصفية والملخص.
4. أي سجل يحمل approved_by_owner_despite_unverified = true في الحزمة: يجب النص صراحةً في المتن عند استخدامه على أنه «غير موثّق آلياً (معتمد من المالك رغم عدم التوثيق)».
5. الملخصات (abstract) نصوص حرفية: لا تنسبها لنفسك ولا تُعدّلها داخل علامات اقتباس.
6. عند الشك: توقّف وأرجع needsClarification = true مع clarificationQuestion يطلب التوضيح من الباحث، ولا تُكمل.
7. في الأحوال المستوفاة، اكتب متناً علمياً رصيناً باللغة العربية الفصحى من 250 إلى 460 كلمة وفق الأسلوب العلمي الموضوعي العالمي، وأدرج بحد أقصى (3) حواشٍ في footnotes (مرتبطة بسجلات حزمة الأدلة)، مع ذكر بيانات السجلات الجديدة فقط في newlyDiscoveredSources.`;

    const authorSchema = {
      type: Type.OBJECT,
      properties: {
        needsClarification: { type: Type.BOOLEAN },
        clarificationQuestion: { type: Type.STRING },
        sectionTitle: { type: Type.STRING },
        content: { type: Type.STRING },
        footnotes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              marker: { type: Type.STRING },
              text: { type: Type.STRING },
              sourceId: { type: Type.STRING },
              sourceTitle: { type: Type.STRING },
              doiOrUrl: { type: Type.STRING },
              pageRef: { type: Type.STRING },
            },
            required: ['marker', 'text', 'sourceTitle'],
          },
        },
        newlyDiscoveredSources: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              authors: { type: Type.STRING },
              publicationPlace: { type: Type.STRING },
              year: { type: Type.STRING },
              publisherOrJournal: { type: Type.STRING },
              databaseProvider: { type: Type.STRING },
              doiOrUrl: { type: Type.STRING },
              language: { type: Type.STRING },
              analyticalSummary: { type: Type.STRING },
              keyQuotes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    quote: { type: Type.STRING },
                    locationOrPage: { type: Type.STRING },
                    contextNote: { type: Type.STRING },
                  },
                  required: ['quote'],
                },
              },
            },
            required: ['title', 'authors', 'databaseProvider', 'doiOrUrl', 'analyticalSummary'],
          },
        },
      },
      required: ['sectionTitle', 'content', 'footnotes'],
    };

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        systemInstruction: WRITING_MODEL_SYSTEM_INSTRUCTION,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: authorSchema,
      },
    });

    let parsed = safeParseJson<{
      needsClarification?: boolean;
      clarificationQuestion?: string;
      sectionTitle?: string;
      content?: string;
      footnotes?: Array<Record<string, unknown>>;
      newlyDiscoveredSources?: Array<Record<string, unknown>>;
    }>(response.text, {});

    if (parsed.needsClarification) {
      const qText = String(
        parsed.clarificationQuestion ||
          parsed.content ||
          'يرجى توضيح النطاق المرجعي المطلوب قبل إتمام الكتابة الأكاديمية.'
      ).trim();
      const haltAudit = runDeterministicEvidenceAudit({
        text: qText.endsWith('؟') || qText.endsWith('?') ? qText : `${qText}؟`,
        record_ids: evidencePack.record_ids,
        evidence_pack: evidencePack.records,
        strict_mode: true,
      });
      res.json({
        sectionTitle: parsed.sectionTitle || sectionTitle || chapterTitle,
        content: '',
        footnotes: [],
        newlyDiscoveredSources: [],
        needsClarification: true,
        clarificationQuestion: qText,
        evidencePack,
        audit: {
          ...haltAudit,
          passed: false,
          status: 'needs_clarification',
          needs_clarification: true,
          clarification_question: qText,
        },
        published: false,
      });
      return;
    }

    // Mandatory post-generation verification against Evidence Pack (with 1 strict regeneration retry)
    let auditResult = runDeterministicEvidenceAudit({
      text: String(parsed.content || ''),
      record_ids: evidencePack.record_ids,
      evidence_pack: evidencePack.records,
      strict_mode: true,
    });

    if (!auditResult.passed && !auditResult.needs_clarification) {
      const violationSummary = auditResult.violations
        .map((v, idx) => `${idx + 1}. [${v.code}] ${v.messageAr}`)
        .join('\n');
      const retryPrompt = `${prompt}

[تنبيه إعادة التوليد الإلزامي بعد فشل بوابة التدقيق POST /v1/audit]
تم رفض النص السابق لوجود المخالفات التالية:
${violationSummary}

أعد كتابة النص الآن مع الالتزام التام بكل سجل في حزمة الأدلة بالمفتاح (R1، R2...) وذكر الـ DOI أو الرابط كما ورد حرفياً، والتصريح بعدم التوثيق الآلي لأي سجل فيه approved_by_owner_despite_unverified = true، أو كتابة: «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء».`;

      try {
        const retryRes = await callGeminiWithResilience(ai, {
          model: PRIMARY_MODEL,
          contents: retryPrompt,
          config: {
            systemInstruction: WRITING_MODEL_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: authorSchema,
          },
        });
        const retryParsed = safeParseJson<typeof parsed>(retryRes.text, {});
        if (retryParsed.needsClarification) {
          const qText = String(
            retryParsed.clarificationQuestion || retryParsed.content || 'يرجى توضيح السجلات المطلوبة؟'
          ).trim();
          const haltAudit = runDeterministicEvidenceAudit({
            text: qText,
            record_ids: evidencePack.record_ids,
            evidence_pack: evidencePack.records,
            strict_mode: true,
          });
          res.json({
            sectionTitle: retryParsed.sectionTitle || sectionTitle || chapterTitle,
            content: '',
            footnotes: [],
            newlyDiscoveredSources: [],
            needsClarification: true,
            clarificationQuestion: qText,
            evidencePack,
            audit: {
              ...haltAudit,
              passed: false,
              status: 'needs_clarification',
              needs_clarification: true,
              clarification_question: qText,
            },
            published: false,
          });
          return;
        }
        if (retryParsed.content) {
          parsed = retryParsed;
          auditResult = runDeterministicEvidenceAudit({
            text: String(parsed.content || ''),
            record_ids: evidencePack.record_ids,
            evidence_pack: evidencePack.records,
            strict_mode: true,
          });
        }
      } catch {
        // Keep initial auditResult so client blocks publishing when passed = false
      }
    }

    // Hard server-side enforcement: <= 3 footnotes per page, zero cross-page reuse, zero unverified external citations
    const { verifiedUrlSet, indexedByTitle } = buildVerifiedReferenceSets(
      discoveredIndexedWorks,
      groundedWebLinks
    );
    const eligibleTitleSet = new Set(eligibleSources.map((s) => s.title.trim().toLowerCase()));
    const eligibleIdSet = new Set(eligibleSources.map((s) => s.id));

    const verifiedNewSources: Array<Record<string, unknown>> = [];
    const verifiedNewTitles = new Set<string>();
    for (const s of parsed.newlyDiscoveredSources || []) {
      const cleanTitle = String(s.title || '').trim();
      const key = cleanTitle.toLowerCase();
      if (!cleanTitle || usedElsewhereSet.has(key) || FAKE_DOI_OR_PLACEHOLDER_REGEX.test(cleanTitle)) continue;
      const matchedIndexed = indexedByTitle.get(key);
      const rawUrl = String(s.doiOrUrl || '').trim();
      const urlVerified = isUrlVerified(rawUrl, verifiedUrlSet, groundedWebLinks);
      if (!matchedIndexed && !urlVerified) continue;
      verifiedNewTitles.add(key);
      verifiedNewSources.push({
        ...s,
        title: matchedIndexed?.title || cleanTitle,
        authors: String(s.authors || matchedIndexed?.authors || 'مؤلفون متعددون'),
        publicationPlace: String(s.publicationPlace || matchedIndexed?.publicationPlace || 'د.م'),
        publisherOrJournal: String(s.publisherOrJournal || matchedIndexed?.publisherOrJournal || 'مجلة علمية محكمة'),
        year: String(s.year || matchedIndexed?.year || 'د.ت'),
        doiOrUrl: matchedIndexed?.doiOrUrl || rawUrl,
        language: s.language || matchedIndexed?.language || detectTextLanguageServer(cleanTitle, String(s.authors || '')),
      });
    }

    const eligibleById = new Map(eligibleSources.map((s) => [s.id, s]));
    const eligibleByTitle = new Map(eligibleSources.map((s) => [s.title.trim().toLowerCase(), s]));
    const verifiedNewByTitle = new Map(
      verifiedNewSources.map((s) => [String(s.title || '').trim().toLowerCase(), s])
    );

    const usedInThisPage = new Set<string>();
    const safeFootnotes: Array<Record<string, unknown>> = [];
    for (const fn of parsed.footnotes || []) {
      if (safeFootnotes.length >= 3) break;
      const fnTitle = String(fn.sourceTitle || '').trim();
      const fnKey = fnTitle.toLowerCase();
      const fnId = String(fn.sourceId || '');
      const fnText = String(fn.text || '');
      if (!fnTitle || FAKE_DOI_OR_PLACEHOLDER_REGEX.test(fnText)) continue;
      if (usedElsewhereSet.has(fnKey) || usedInThisPage.has(fnKey)) continue;

      const isFromEligible = eligibleIdSet.has(fnId) || eligibleTitleSet.has(fnKey);
      const isFromVerifiedNew = verifiedNewTitles.has(fnKey);
      const urlOk = isUrlVerified(String(fn.doiOrUrl || ''), verifiedUrlSet, groundedWebLinks);
      if (!isFromEligible && !isFromVerifiedNew && !urlOk) continue;

      usedInThisPage.add(fnKey);
      const matchedRec =
        eligibleById.get(fnId) ||
        eligibleByTitle.get(fnKey) ||
        verifiedNewByTitle.get(fnKey) ||
        indexedByTitle.get(fnKey);

      const pageRefStr = String(fn.pageRef || '');
      const canonicalText = matchedRec
        ? formatCanonicalFootnoteServer(
            {
              authors: String(matchedRec.authors || ''),
              title: String(matchedRec.title || fnTitle),
              publicationPlace: String(matchedRec.publicationPlace || ''),
              publisherOrJournal: String(matchedRec.publisherOrJournal || ''),
              year: String(matchedRec.year || ''),
              doiOrUrl: String(matchedRec.doiOrUrl || fn.doiOrUrl || ''),
            },
            citationStyle,
            pageRefStr
          )
        : fnText;

      safeFootnotes.push({
        ...fn,
        marker: `(${toArabicIndicDigits(safeFootnotes.length + 1)})`,
        text: canonicalText,
        sourceTitle: matchedRec ? String(matchedRec.title || fnTitle) : fnTitle,
        doiOrUrl: matchedRec ? String(matchedRec.doiOrUrl || fn.doiOrUrl || '') : String(fn.doiOrUrl || ''),
      });
    }

    res.json({
      sectionTitle: parsed.sectionTitle || sectionTitle || chapterTitle,
      content: parsed.content || '',
      footnotes: safeFootnotes,
      newlyDiscoveredSources: verifiedNewSources.slice(0, 3),
      needsClarification: false,
      evidencePack,
      audit: auditResult,
      published: auditResult.passed && !auditResult.needs_clarification,
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 6. Academic Audit & Humanization (Citations, Linguistic/Spelling, AI Originality)
app.post('/api/manuscript/audit', async (req: Request, res: Response) => {
  try {
    const {
      mode,
      applyHumanize = false,
      content,
      footnotes = [],
      sources = [],
    } = req.body as {
      mode: 'citations' | 'linguistic' | 'humanity';
      applyHumanize?: boolean;
      content: string;
      footnotes?: Array<{ marker: string; text: string; sourceId?: string }>;
      sources?: Array<{ id: string; title: string; authors: string; analyticalSummary?: string }>;
    };

    if (!content || !content.trim()) {
      res.status(400).json({ error: 'لا يوجد نص في الصفحة الحالية لإجراء التدقيق.' });
      return;
    }

    const ai = getGeminiClient();

    const modeInstructions: Record<string, string> = {
      citations: `أجرِ فحصاً صارماً لنزاهة المصادر والاقتباس الأكاديمي:
- تحقق من مطابقة كل رقم حاشية في المتن مع قائمة الحواشي السفلية.
- رصد أي ادعاء علمي مرسل يفتقر إلى شاهد أو إحالة مرجعية موثقة.
- التحقق من أن الحواشي تعود إلى مصادر موثقة في قائمة مصادر المشروع وليس فيها اختلاق.`,
      linguistic: `أجرِ تدقيقاً لغوياً وإملائياً ونحوياً وأكاديمياً دقيقاً باللغة العربية الفصحى:
- رصد أخطاء همزات القطع والوصل، التاء المربوطة والهاء، الأخطاء النحوية والإعرابية، وعلامات الترقيم.
- رصد أي صياغات ركيكة أو عامية أو عبارات تضعف المنطوق العلمي للكتاب الأكاديمي، واقتراح البديل الرصين.`,
      humanity: `أجرِ فحصاً لبصمة الذكاء الاصطناعي ومؤشر الأصالة البشرية وفق المعايير الأكاديمية العالمية:
- قيّم التنوع الأسلوبي، طول الجمل (Burstiness)، الأصالة الاصطلاحية، وخلو النص من القوالب الآلية المكررة.
- اعرض تقييم الأصالة البشرية من 0 إلى 100 (score) مع الملاحظات التفصيلية.
${applyHumanize ? '- أعد صياغة النص في الحقل revisedContent بأسلوب علمي بشري رصين ومحكم يحافظ حرفياً على كل الحقائق وأرقام الحواشي (١)، (٢)... دون إخلال بالمعنى العلمي.' : ''}`,
    };

    const prompt = `${modeInstructions[mode] || modeInstructions.linguistic}

النص الأكاديمي قيد الفحص:
${content}

الحواشي السفلية للصفحة:
${JSON.stringify(footnotes, null, 2)}

المصادر الموثقة المربوطة بالمشروع:
${JSON.stringify(sources, null, 2)}`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            revisedContent: { type: Type.STRING },
            issues: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  severity: { type: Type.STRING },
                  location: { type: Type.STRING },
                  issue: { type: Type.STRING },
                  suggestion: { type: Type.STRING },
                },
                required: ['severity', 'location', 'issue', 'suggestion'],
              },
            },
          },
          required: ['score', 'summary', 'issues'],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    res.json({ mode, ...parsed });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 6b. Evidence-Pack Post-Generation Audit Gate (POST /v1/audit)
async function evaluateEvidencePackAudit(params: {
  text: string;
  recordIds: string[];
  evidencePackRecords: EvidencePackRecord[];
  strictMode: boolean;
  deepCheck: boolean;
}): Promise<EvidenceAuditResponse> {
  const { text, recordIds, evidencePackRecords, strictMode, deepCheck } = params;

  const deterministic = runDeterministicEvidenceAudit({
    text,
    record_ids: recordIds,
    evidence_pack: evidencePackRecords,
    strict_mode: strictMode,
  });

  const finalViolations: EvidenceAuditViolation[] = [...deterministic.violations];

  // Secondary semantic verification against abstracts/metadata when deterministic check passes
  if (
    deterministic.passed &&
    !deterministic.needs_clarification &&
    evidencePackRecords.length > 0 &&
    deepCheck &&
    process.env.GEMINI_API_KEY
  ) {
    try {
      const ai = getGeminiClient();
      const packSummary = formatEvidencePackForPrompt({
        records: evidencePackRecords,
        record_ids: recordIds,
        unverifiedApprovedKeys: evidencePackRecords
          .filter((r) => r.approved_by_owner_despite_unverified)
          .map((r) => r.key),
      });
      const rubricPrompt = `أنت مدقق نزاهة صارم لمخرجات الكتابة الأكاديمية المقيّدة بحزمة الأدلة.
افحص النص الناتج مقارنة بحزمة الأدلة (البيانات الوصفية والملخصات فقط) ورصد ما يلي حصراً:
1. هل اخترع النص أو استنتج نتائج كمية أو أرقاماً أو تفاصيل منهجية غير موجودة في الملخص (abstract) والبيانات الوصفية للسجلات المذكورة؟
2. هل نسب النص ملخص المصدر (abstract) لنفسه دون عزو أو حرّف نصاً مقتبساً؟

النص الناتج:
"""
${text.slice(0, 6000)}
"""

حزمة الأدلة:
${packSummary.slice(0, 10000)}`;

      const aiCheck = await callGeminiWithResilience(
        ai,
        {
          model: FALLBACK_MODEL,
          contents: rubricPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                hasInferredOrUnsupportedContent: { type: Type.BOOLEAN },
                violationReasonAr: { type: Type.STRING },
                offendingExcerpt: { type: Type.STRING },
              },
              required: ['hasInferredOrUnsupportedContent'],
            },
          },
        },
        { maxAttempts: 1 }
      );
      const parsedCheck = safeParseJson<{
        hasInferredOrUnsupportedContent?: boolean;
        violationReasonAr?: string;
        offendingExcerpt?: string;
      }>(aiCheck.text, {});

      if (parsedCheck.hasInferredOrUnsupportedContent && parsedCheck.violationReasonAr) {
        finalViolations.push({
          code: 'INFERRED_UNPROVIDED_CONTENT',
          severity: 'critical',
          messageAr: parsedCheck.violationReasonAr,
          excerpt: parsedCheck.offendingExcerpt?.slice(0, 140),
        });
      }
    } catch {
      // Non-fatal fallback: keep deterministic Evidence Pack audit result
    }
  }

  const passed = !deterministic.needs_clarification && finalViolations.length === 0;
  return {
    ...deterministic,
    passed,
    status: deterministic.needs_clarification
      ? 'needs_clarification'
      : passed
        ? 'passed'
        : 'blocked_failed_audit',
    violations: finalViolations,
    summaryAr: deterministic.needs_clarification
      ? deterministic.summaryAr
      : passed
        ? `اجتاز النص فحص POST /v1/audit لحزمة الأدلة (${deterministic.referenced_keys.length} مرجعاً منسوباً من أصل ${recordIds.length} سجلاً).`
        : `تم حجب النشر تلقائياً عبر POST /v1/audit (passed = false): رُصدت ${finalViolations.length} مخالفة لضوابط حزمة الأدلة.`,
  };
}

async function handleEvidencePackAudit(req: Request, res: Response) {
  try {
    const body = (req.body || {}) as Partial<EvidenceAuditRequest>;
    if (typeof body.text !== 'string') {
      res.status(400).json({ error: 'حقل text مطلوب ويجب أن يكون نصاً.' });
      return;
    }
    if (!Array.isArray(body.record_ids)) {
      res.status(400).json({ error: 'حقل record_ids مطلوب ويجب أن يكون مصفوفة من المعرّفات.' });
      return;
    }

    const recordIds = body.record_ids.map((id) => String(id).trim()).filter(Boolean);
    const evidencePackRecords: EvidencePackRecord[] = Array.isArray(body.evidence_pack)
      ? body.evidence_pack
      : [];

    const responsePayload = await evaluateEvidencePackAudit({
      text: body.text,
      recordIds,
      evidencePackRecords,
      strictMode: body.strict_mode !== false,
      deepCheck: body.deepCheck !== false,
    });

    res.json(responsePayload);
  } catch (err) {
    sendFormattedError(res, err);
  }
}

app.post('/v1/audit', handleEvidencePackAudit);
app.post('/api/v1/audit', handleEvidencePackAudit);

// 6c. Auto-Fix All POST /v1/audit Violations (POST /v1/audit/auto-fix)
async function handleEvidencePackAutoFix(req: Request, res: Response) {
  try {
    const body = (req.body || {}) as Partial<EvidenceAutoFixRequest>;
    if (typeof body.text !== 'string') {
      res.status(400).json({ error: 'حقل text مطلوب ويجب أن يكون نصاً.' });
      return;
    }
    if (!Array.isArray(body.record_ids)) {
      res.status(400).json({ error: 'حقل record_ids مطلوب ويجب أن يكون مصفوفة من المعرّفات.' });
      return;
    }

    const recordIds = body.record_ids.map((id) => String(id).trim()).filter(Boolean);
    const evidencePackRecords: EvidencePackRecord[] = Array.isArray(body.evidence_pack)
      ? body.evidence_pack
      : [];
    const strictMode = body.strict_mode !== false;
    const clarificationReply = typeof body.clarification_reply === 'string' ? body.clarification_reply.trim() : '';

    const initialAudit = runDeterministicEvidenceAudit({
      text: body.text,
      record_ids: recordIds,
      evidence_pack: evidencePackRecords,
      strict_mode: strictMode,
    });

    const combinedViolations: EvidenceAuditViolation[] = [...initialAudit.violations];
    if (Array.isArray(body.violations)) {
      for (const v of body.violations) {
        if (v && !combinedViolations.some((ev) => ev.code === v.code && ev.messageAr === v.messageAr)) {
          combinedViolations.push(v);
        }
      }
    }

    const packFormatted = formatEvidencePackForPrompt({
      records: evidencePackRecords,
      record_ids: recordIds,
      unverifiedApprovedKeys: evidencePackRecords
        .filter((r) => r.approved_by_owner_despite_unverified)
        .map((r) => r.key),
    });

    let workingText = body.text;
    const appliedFixesAr: string[] = [];
    let usedAiRepair = false;

    const runAiRepairPass = async (
      sourceText: string,
      violationsToFix: EvidenceAuditViolation[],
      isSemanticRetry: boolean
    ) => {
      if (!process.env.GEMINI_API_KEY) return null;
      const ai = getGeminiClient();
      const violationsList =
        violationsToFix.length > 0
          ? violationsToFix
              .map((v, i) => `${i + 1}. [${v.code}] ${v.messageAr}${v.excerpt ? ` — مقتطف: ${v.excerpt}` : ''}`)
              .join('\n')
          : initialAudit.needs_clarification
            ? `توقّف النص بصيغة سؤال استيضاحي ويجب تحويله إلى صياغة علمية مكتملة مستندة حصراً إلى حزمة الأدلة أو عبارة «${UNSUPPORTED_CLAIM_PHRASE}».`
            : 'تحسين العزو والتوثيق لضمان اجتياز POST /v1/audit بنسبة ١٠٠٪.';

      const repairPrompt = `${isSemanticRetry ? 'مراجعة تصحيحية ثانية — ظهرت ملاحظة دلالية بعد التمريرة الأولى:\n' : ''}المهمة: أصلح النص الأكاديمي التالي تلقائياً لإزالة كافة مخالفات POST /v1/audit مع الحفاظ على الرصانة العلمية والتدفق البحثي باللغة العربية.

قواعد الإصلاح الإلزامية الصارمة:
1. احذف أو استبدل أي رابط أو DOI أو سنة نشر (YYYY) أو رقم صفحة أو مؤلف أو اقتباس حرفي غير موجود حرفياً في حزمة الأدلة أدناه.
2. انسب كل ادعاء علمي مدعوم في الحزمة إلى مفتاحه الصحيح مع الـ DOI أو الرابط الحرفي بالصيغة: (R1: https://...) أو (R1: 10....).
3. أي ادعاء أو رقم أو نتيجة كمية في المسودة لا يدعمها أي ملخص (abstract) أو بيانات وصفية في الحزمة، لا تخمّنها واستبدلها أو قيّدها بصراحة بعبارة: «${UNSUPPORTED_CLAIM_PHRASE}».
4. أي نص محصور بعلامات اقتباس «...» أو "..." وليس مطابقاً حرفياً لملخص أو اقتباس في الحزمة: أزل علامات التنصيص وحوّله إلى صياغة تحليلية غير مقتبسة منسوبة للمرجع.
5. عند الإحالة إلى أي سجل يحمل approved_by_owner_despite_unverified = true، أضف صراحةً عبارة: (سجل غير موثّق آلياً ومعتمد من المالك).
6. ممنوع منعاً باتاً إنهاء النص بسؤال توضيحي (عند الشك هنا، اكتب فقط ما تثبته الحزمة واستخدم «${UNSUPPORTED_CLAIM_PHRASE}» لأي جزء غير موثّق).
${clarificationReply ? `\nتوجيه/توضيح الباحث المضاف:\n${clarificationReply}\n` : ''}

المخالفات المرصودة المطلوب إصلاحها بالكامل:
${violationsList}

النص الأصلي المطلوب تصحيحه:
"""
${sourceText}
"""

حزمة الأدلة (evidence pack — المرجع الحصري المسموح به):
${packFormatted}`;

      const response = await callGeminiWithResilience(
        ai,
        {
          model: PRIMARY_MODEL,
          contents: repairPrompt,
          config: {
            systemInstruction: WRITING_MODEL_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                fixedText: { type: Type.STRING },
                appliedFixesAr: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['fixedText', 'appliedFixesAr'],
            },
          },
        },
        { maxAttempts: 2 }
      );

      return safeParseJson<{ fixedText?: string; appliedFixesAr?: string[] }>(response.text, {});
    };

    if (process.env.GEMINI_API_KEY) {
      try {
        const aiResult = await runAiRepairPass(workingText, combinedViolations, false);
        if (aiResult?.fixedText?.trim()) {
          workingText = aiResult.fixedText.trim();
          usedAiRepair = true;
          if (Array.isArray(aiResult.appliedFixesAr)) {
            appliedFixesAr.push(
              ...aiResult.appliedFixesAr.map((s) => String(s).trim()).filter(Boolean)
            );
          }
        }
      } catch (aiErr: unknown) {
        const msg = aiErr instanceof Error ? aiErr.message : '';
        if (/401|403|API_KEY_INVALID|permission/i.test(msg)) {
          throw aiErr;
        }
        // Transient AI error falls back to deterministic repair layer
      }
    }

    // Deterministic sanitizer pass #1
    const det1 = repairTextDeterministicallyForEvidencePack({
      text: workingText,
      record_ids: recordIds,
      evidence_pack: evidencePackRecords,
      strict_mode: strictMode,
    });
    workingText = det1.repairedText;
    appliedFixesAr.push(...det1.appliedFixesAr);

    // Full verification via evaluateEvidencePackAudit (including deepCheck)
    let finalAudit = await evaluateEvidencePackAudit({
      text: workingText,
      recordIds,
      evidencePackRecords,
      strictMode,
      deepCheck: true,
    });

    // If semantic deepCheck still flagged INFERRED_UNPROVIDED_CONTENT or any violation, do pass #2
    if ((!finalAudit.passed || finalAudit.needs_clarification) && process.env.GEMINI_API_KEY) {
      try {
        const retryAi = await runAiRepairPass(workingText, finalAudit.violations, true);
        if (retryAi?.fixedText?.trim()) {
          workingText = retryAi.fixedText.trim();
          usedAiRepair = true;
          if (Array.isArray(retryAi.appliedFixesAr)) {
            appliedFixesAr.push(
              ...retryAi.appliedFixesAr.map((s) => String(s).trim()).filter(Boolean)
            );
          }
          const det2 = repairTextDeterministicallyForEvidencePack({
            text: workingText,
            record_ids: recordIds,
            evidence_pack: evidencePackRecords,
            strict_mode: strictMode,
          });
          workingText = det2.repairedText;
          appliedFixesAr.push(...det2.appliedFixesAr);

          finalAudit = await evaluateEvidencePackAudit({
            text: workingText,
            recordIds,
            evidencePackRecords,
            strictMode,
            deepCheck: true,
          });
        }
      } catch {
        // Keep pass #1 deterministic result if retry fails transiently
      }
    }

    const uniqueFixes = Array.from(new Set(appliedFixesAr));
    const responseBody: EvidenceAutoFixResponse = {
      fixedText: workingText,
      audit: finalAudit,
      appliedFixesAr:
        uniqueFixes.length > 0
          ? uniqueFixes
          : ['تطبيق ضوابط حزمة الأدلة وتدقيق كافة الإحالات عبر POST /v1/audit.'],
      usedAiRepair,
    };

    res.json(responseBody);
  } catch (err) {
    sendFormattedError(res, err);
  }
}

app.post('/v1/audit/auto-fix', handleEvidencePackAutoFix);
app.post('/api/v1/audit/auto-fix', handleEvidencePackAutoFix);

// 7. Scientific Code & Programming Language Diagnostics & Repair
app.post('/api/code/diagnose', async (req: Request, res: Response) => {
  try {
    const { language, code, contextNote = '' } = req.body as {
      language: string;
      code: string;
      contextNote?: string;
    };

    if (!code || !code.trim()) {
      res.status(400).json({ error: 'يرجى لصق الشيفرة البرمجية المراد فحصها وإصلاحها.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = `أنت مهندس برمجيات رئيسي وخبير في الحوسبة العلمية بخبرة تزيد عن عشرين عاماً.
افحص الكود التالي المكتوب بلغة (${language}) بدقة متناهية، واكتشف جميع الأخطاء التركيبية (Syntax)، والأخطاء المنطقية، ومشكلات الاستقرار العددي أو الأداء أو الثغرات الأمنية.
${contextNote ? `سياق الاستخدام البحثي: ${contextNote}` : ''}

الشيفرة المدخلة:
\`\`\`${language}
${code}
\`\`\`

المطلوب:
1. diagnosisArabic: شرح علمي دقيق بالعربية الفصحى يحدد كل خطأ، سطره/سببه، وكيف تم تصحيحه.
2. fixedCode: الشيفرة المصححة كاملة، نظيفة، وجاهزة للتشغيل الفوري بدون اختصارات.`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            diagnosisArabic: { type: Type.STRING },
            fixedCode: { type: Type.STRING },
          },
          required: ['diagnosisArabic', 'fixedCode'],
        },
      },
    });

    res.json(safeParseJson(response.text, {}));
  } catch (err) {
    sendFormattedError(res, err);
  }
});

function toArabicIndicDigits(n: number): string {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(n).replace(/\d/g, (d) => digits[Number(d)] || d);
}

function formatCanonicalFootnoteServer(
  source: {
    authors?: string;
    title?: string;
    publicationPlace?: string;
    publisherOrJournal?: string;
    databaseProvider?: string;
    year?: string;
    doiOrUrl?: string;
  },
  style: string,
  pageRef?: string
): string {
  const authors = (source.authors || 'مؤلف غير محدد').trim();
  const title = (source.title || 'بدون عنوان').trim();
  const place = (source.publicationPlace || '').trim();
  const venue = (source.publisherOrJournal || source.databaseProvider || 'دار نشر أكاديمية').trim();
  const year = (source.year || 'د.ت').trim();
  const cleanPage = (pageRef || '').trim();
  const link = (source.doiOrUrl || '').trim();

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
    case 'turabian':
      return `${authors}، «${title}»، ${place ? `${place}: ` : ''}${venue} (${year})${cleanPage ? `: ${cleanPage}` : ''}.${link ? ` ${link}` : ''}`;
    case 'oscola':
      return `${authors}، «${title}» (${venue} ${year})${cleanPage ? ` ${cleanPage}` : ''}${link ? ` <${link}>` : ''}.`;
    case 'ieee':
    case 'vancouver':
    case 'ama':
    case 'acs':
      return `${authors}، «${title}»، ${place ? `${place}: ` : ''}${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'harvard':
      return `${authors} (${year}) «${title}»، ${place ? `${place}: ` : ''}${venue}${pageSegment ? `، ${pageSegment}` : ''}.${link ? ` ${link}` : ''}`;
    case 'arabic_academic':
    default:
      return `${authors}، ${title}، ${placeSegment}، ${venue}، ${year}${pageSegment ? `، ${pageSegment}` : ''}${link ? `، ${link}` : ''}.`;
  }
}

// 8. Auto-Cite Active Page from Trusted Academic Portals Listed in the Browser
app.post('/api/manuscript/auto-cite-page', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle,
      field,
      citationStyle = 'arabic_academic',
      sectionTitle = '',
      pageContent,
      existingFootnotes = [],
      usedSourceTitlesElsewhere = [],
      maxAllowedOnPage = 3,
      egyptianProfessorsOnly = false,
      portalIds = ['ekb', 'sciencedirect', 'researchgate', 'google-scholar'],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      citationStyle?: string;
      sectionTitle?: string;
      pageContent?: string;
      existingFootnotes?: Array<{ marker: string; text: string; sourceTitle?: string }>;
      usedSourceTitlesElsewhere?: string[];
      maxAllowedOnPage?: number;
      egyptianProfessorsOnly?: boolean;
      portalIds?: string[];
    };

    if (!pageContent || !pageContent.trim()) {
      res.status(400).json({ error: 'لا يوجد نص في الصفحة الحالية لإدراج المراجع والحواشي له.' });
      return;
    }

    const ai = getGeminiClient();

    const chosenPortals = (portalIds.length > 0 ? portalIds : ['ekb', 'sciencedirect', 'researchgate', 'google-scholar'])
      .map((id) => PORTAL_DOMAIN_MAP[id] || id)
      .join('، ');

    const placeholderFootnotes = existingFootnotes.filter((f) => PLACEHOLDER_FOOTNOTE_REGEX.test(f.text || ''));
    const verifiedExistingFootnotes = existingFootnotes.filter((f) => !PLACEHOLDER_FOOTNOTE_REGEX.test(f.text || ''));
    const hasPlaceholders = placeholderFootnotes.length > 0;

    const hardMaxPage = Math.max(1, Math.min(3, Number(maxAllowedOnPage) || 3));
    const remainingSlots = Math.max(0, hardMaxPage - verifiedExistingFootnotes.length);

    if (remainingSlots === 0 && !hasPlaceholders) {
      res.json({
        verifiedSources: [],
        updatedContent: pageContent,
        addedFootnotes: [],
        replacedPlaceholders: false,
      });
      return;
    }

    const usedElsewhereSet = new Set([
      ...usedSourceTitlesElsewhere.map((t) => t.trim().toLowerCase()),
      ...verifiedExistingFootnotes.map((f) => (f.sourceTitle || '').trim().toLowerCase()).filter(Boolean),
    ]);

    const cleanedPageSnippet = pageContent.replace(/\([٠-٩0-9]+\)/g, '').trim().slice(0, 140);
    const searchSeed = `${sectionTitle || projectTitle || ''} ${field || ''} ${cleanedPageSnippet}`.trim();
    const { arQuery: citeArQuery, enQuery: citeEnQuery } = await resolveBilingualSearchTerms(
      ai,
      `${sectionTitle || projectTitle || ''} ${field || ''}`.trim() || searchSeed
    );

    const [oaAr, oaEg, oaReg, oaAll, crWorks, doajWorks] = await Promise.all([
      fetchOpenAlex(citeArQuery.slice(0, 100), { langFilter: 'ar', perPage: 6 }),
      fetchOpenAlex(citeArQuery.slice(0, 100), { countryFilter: 'EG', perPage: egyptianProfessorsOnly ? 10 : 6 }),
      fetchOpenAlex(citeArQuery.slice(0, 100), {
        langFilter: 'ar',
        countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
        perPage: 6,
      }),
      fetchOpenAlex(citeEnQuery.slice(0, 100), { langFilter: 'en', perPage: 6 }),
      fetchCrossref(citeEnQuery.slice(0, 100), 6),
      fetchDoaj(citeArQuery.slice(0, 100), 6),
    ]);

    const rawPool = egyptianProfessorsOnly
      ? [...oaEg, ...oaAr, ...doajWorks, ...oaAll, ...crWorks]
      : [...oaReg, ...oaAr, ...doajWorks, ...oaEg, ...oaAll, ...crWorks];
    const unsharedPool = rawPool.filter((w) => !usedElsewhereSet.has(w.title.trim().toLowerCase()));
    const indexedWorks = balance6040Verified(unsharedPool, 9, egyptianProfessorsOnly);
    const startNumber = verifiedExistingFootnotes.length + 1;
    const neededCount = Math.max(1, remainingSlots);

    const cacheKey = `autocite:${portalIds.join(',')}:${egyptianProfessorsOnly ? 'eg1' : 'eg0'}:${searchSeed.slice(0, 80).toLowerCase()}`;
    const cached = getCachedGrounding(cacheKey);

    let groundedText = cached?.text || '';
    let webLinks = cached?.webLinks || [];

    if (!cached) {
      const groundingPrompt = `أنت محقق نصوص وباحث أكاديمي خبير.
لديك نص صفحة علمية من عمل "${projectTitle || 'بحث علمي'}" في تخصص "${field || 'الدراسات الأكاديمية'}":
---
${pageContent}
---

${
  hasPlaceholders
    ? `تنبيه مهم: توجد حواشٍ مؤقتة غير مكتملة يجب استبدالها الآن بمراجع حقيقية موثقة كاملة البيانات:
${JSON.stringify(placeholderFootnotes, null, 2)}`
    : ''
}

المهمة: ابحث في المصادر العلمية والأكاديمية الموثوقة حصراً عبر المواقع والقواعد التالية:
${chosenPortals}
${egyptianProfessorsOnly ? 'شرط التخصص: أولوية قصوى لأبحاث الأساتذة والباحثين المصريين المتخصصين.' : 'شرط التنوع: نوّع المراجع العربية بين مختلف الأماكن ودور النشر (دون الاقتصار على مكان واحد)، وحافظ على توازن 60% عربي / 40% أجنبي.'}

سجلات مفهرسة حقيقية غير مستخدمة في الصفحات الأخرى:
${JSON.stringify(indexedWorks, null, 2)}

عناوين ممنوع استخدامها لأنها مستشهد بها في صفحات أخرى (لا يجوز مشاركة نفس المرجع بين الصفحات):
${usedSourceTitlesElsewhere.slice(0, 20).map((t) => `- ${t}`).join('\n') || 'لا يوجد'}

قواعد صارمة لا تقبل التجاوز:
1. استخرج بالضبط ${neededCount} مراجع علمية حقيقية (بحد أقصى 3 مراجع إجمالاً لهذه الصفحة!) غير مستخدمة في الصفحات الأخرى.
2. يُمنع منعاً باتاً اختلاق أي مرجع أو DOI أو رابط غير حقيقي.
3. احتفظ بالنص الأصلي كاملاً مع إدراج/تحديث أرقام الحواشي التصاعدية بدءاً من (${startNumber}) بحد أقصى (٣) في الصفحة.`;

      try {
        const groundedRes = await callGeminiWithResilience(ai, {
          model: PRIMARY_MODEL,
          contents: groundingPrompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        });
        groundedText = groundedRes.text || '';
        const groundingChunks = groundedRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        webLinks = groundingChunks
          .map((c) => c.web)
          .filter((w): w is { uri?: string; title?: string } => Boolean(w?.uri))
          .slice(0, 8);
        if (groundedText) {
          setCachedGrounding(cacheKey, { text: groundedText, webLinks });
        }
      } catch (groundErr) {
        if (indexedWorks.length === 0 && !isRateLimitOrTransientError(groundErr)) {
          throw groundErr;
        }
      }
    }

    const { verifiedUrlSet, indexedByTitle } = buildVerifiedReferenceSets(indexedWorks, webLinks);

    const styleNames: Record<string, string> = {
      arabic_academic:
        'المنهج الأكاديمي العربي الكلاسيكي الكامل دون أي اجتزاء: (اسم المؤلف، اسم الكتاب أو البحث أو الدورية أو المقال، مكان النشر، دار النشر، سنة النشر، رقم الصفحة)',
      apa7: 'معيار APA الإصدار السابع كاملاً: المؤلف (السنة). العنوان الكامل. مكان النشر: المجلة/دار النشر، ص الصفحة. الرابط',
      mla: 'معيار MLA الإصدار التاسع كاملاً: المؤلف. «العنوان الكامل». مكان النشر: المجلة/دار النشر، السنة، ص الصفحة. الرابط',
      chicago: 'نظام شيكاغو للحواشي السفلية كاملاً: المؤلف، «العنوان الكامل»، مكان النشر: الناشر (السنة): الصفحة. الرابط',
      turabian: 'نظام تورابيان (Turabian 9th) للأطروحات والكتب كاملاً دون اجتزاء',
      oscola: 'نظام أوكسفورد القانوني (OSCOLA) كاملاً للقضايا والتشريعات والمؤلفات القانونية',
      ieee: 'معيار IEEE المرقم كاملاً دون اجتزاء',
      vancouver: 'نظام فانكوفر الطبي المرقم تسلسلياً كاملاً',
      ama: 'دليل AMA 11th الطبي المرقم كاملاً',
      acs: 'دليل ACS الكيميائي العلمي كاملاً',
      harvard: 'نظام هارفارد: المؤلف (السنة) «العنوان الكامل»، مكان النشر: الناشر، ص الصفحة',
    };

    const structPrompt = `حوّل المراجع الحقيقية والنص الموثق التالي إلى JSON منظم بدقة:

الملاحظات ونتائج البحث الموثقة:
${groundedText}

الروابط الفعلية من محرك البحث:
${JSON.stringify(webLinks, null, 2)}

السجلات المفهرسة من OpenAlex و DOAJ و Crossref:
${JSON.stringify(indexedWorks, null, 2)}

النص الأصلي للصفحة:
${pageContent}

الحواشي الموثقة المحفوظة مسبقاً:
${JSON.stringify(verifiedExistingFootnotes, null, 2)}

نظام التوثيق المطلوب: ${styleNames[citationStyle] || styleNames.arabic_academic}

أرجع JSON يحتوي على:
1. verifiedSources: بحد أقصى ${neededCount} مصادر علمية حقيقية غير متكررة (يجب أن يكون كل مصدر من السجلات أو الروابط المرفقة أعلاه دون أي اختلاق!).
2. updatedContent: نص الصفحة الكامل بعد إدراج أرقام الحواشي بالصيغة العربية بدءاً من الترقيم رقم ${startNumber} (ولا يزيد إجمالي الحواشي في الصفحة عن 3).
3. addedFootnotes: قائمة بحد أقصى ${neededCount} حواشٍ موثقة كاملة البيانات.`;

    try {
      const jsonRes = await callGeminiWithResilience(ai, {
        model: FALLBACK_MODEL,
        contents: structPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verifiedSources: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    authors: { type: Type.STRING },
                    publicationPlace: { type: Type.STRING },
                    year: { type: Type.STRING },
                    publisherOrJournal: { type: Type.STRING },
                    databaseProvider: { type: Type.STRING },
                    doiOrUrl: { type: Type.STRING },
                    language: { type: Type.STRING },
                    analyticalSummary: { type: Type.STRING },
                    keyQuotes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          quote: { type: Type.STRING },
                          locationOrPage: { type: Type.STRING },
                          contextNote: { type: Type.STRING },
                        },
                        required: ['quote'],
                      },
                    },
                  },
                  required: ['title', 'authors', 'databaseProvider', 'doiOrUrl', 'analyticalSummary'],
                },
              },
              updatedContent: { type: Type.STRING },
              addedFootnotes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    marker: { type: Type.STRING },
                    text: { type: Type.STRING },
                    sourceTitle: { type: Type.STRING },
                    doiOrUrl: { type: Type.STRING },
                    pageRef: { type: Type.STRING },
                  },
                  required: ['marker', 'text', 'sourceTitle'],
                },
              },
            },
            required: ['verifiedSources', 'updatedContent', 'addedFootnotes'],
          },
        },
      });

      const parsed = safeParseJson<{
        verifiedSources?: Array<Record<string, unknown>>;
        updatedContent?: string;
        addedFootnotes?: Array<Record<string, unknown>>;
      }>(jsonRes.text, {});

      const verifiedSrcList: Array<Record<string, unknown>> = [];
      const acceptedTitleSet = new Set<string>();

      for (const s of parsed.verifiedSources || []) {
        if (verifiedSrcList.length >= neededCount) break;
        const cleanTitle = String(s.title || '').trim();
        const key = cleanTitle.toLowerCase();
        if (!cleanTitle || usedElsewhereSet.has(key) || acceptedTitleSet.has(key)) continue;
        const matched = indexedByTitle.get(key);
        const urlOk = isUrlVerified(String(s.doiOrUrl || ''), verifiedUrlSet, webLinks);
        if (!matched && !urlOk) continue;

        acceptedTitleSet.add(key);
        verifiedSrcList.push({
          ...s,
          title: matched?.title || cleanTitle,
          authors: String(s.authors || matched?.authors || 'مؤلفون متعددون'),
          publicationPlace: String(s.publicationPlace || matched?.publicationPlace || 'د.م'),
          publisherOrJournal: String(s.publisherOrJournal || matched?.publisherOrJournal || 'دورية محكمة'),
          year: String(s.year || matched?.year || 'د.ت'),
          doiOrUrl: matched?.doiOrUrl || String(s.doiOrUrl || ''),
          language: s.language || matched?.language || detectTextLanguageServer(cleanTitle, String(s.authors || '')),
        });
      }

      const verifiedByTitle = new Map(
        verifiedSrcList.map((s) => [String(s.title || '').trim().toLowerCase(), s])
      );
      const safeFootnotes: Array<Record<string, unknown>> = [];
      const usedFnTitles = new Set<string>();
      for (const fn of parsed.addedFootnotes || []) {
        if (safeFootnotes.length >= neededCount) break;
        const fnTitle = String(fn.sourceTitle || '').trim();
        const key = fnTitle.toLowerCase();
        if (!fnTitle || usedElsewhereSet.has(key) || usedFnTitles.has(key)) continue;
        if (!acceptedTitleSet.has(key) && !isUrlVerified(String(fn.doiOrUrl || ''), verifiedUrlSet, webLinks)) {
          continue;
        }
        usedFnTitles.add(key);
        const matchedSrc = verifiedByTitle.get(key) || indexedByTitle.get(key);
        const pageRefStr = String(fn.pageRef || '');
        const canonicalText = matchedSrc
          ? formatCanonicalFootnoteServer(
              {
                authors: String(matchedSrc.authors || ''),
                title: String(matchedSrc.title || fnTitle),
                publicationPlace: String(matchedSrc.publicationPlace || ''),
                publisherOrJournal: String(matchedSrc.publisherOrJournal || ''),
                year: String(matchedSrc.year || ''),
                doiOrUrl: String(matchedSrc.doiOrUrl || fn.doiOrUrl || ''),
              },
              citationStyle,
              pageRefStr
            )
          : String(fn.text || '');
        safeFootnotes.push({
          ...fn,
          marker: `(${toArabicIndicDigits(startNumber + safeFootnotes.length)})`,
          text: canonicalText,
          sourceTitle: matchedSrc ? String(matchedSrc.title || fnTitle) : fnTitle,
          doiOrUrl: matchedSrc ? String(matchedSrc.doiOrUrl || fn.doiOrUrl || '') : String(fn.doiOrUrl || ''),
        });
      }

      res.json({
        verifiedSources: verifiedSrcList,
        updatedContent: parsed.updatedContent || pageContent,
        addedFootnotes: safeFootnotes,
        replacedPlaceholders: hasPlaceholders,
      });
      return;
    } catch (structErr) {
      if (indexedWorks.length === 0 || !isRateLimitOrTransientError(structErr)) {
        throw structErr;
      }

      // Deterministic bibliographic fallback from real OpenAlex/DOAJ/Crossref records
      const topWorks = indexedWorks.slice(0, neededCount);
      const fallbackSources = topWorks.map((w) => ({
        title: w.title,
        authors: w.authors,
        publicationPlace: w.publicationPlace || 'د.م',
        year: w.year || 'د.ت',
        publisherOrJournal: w.publisherOrJournal,
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl,
        language: w.language,
        analyticalSummary: w.abstractText || `مرجع محكم مفهرس في ${w.databaseProvider}`,
        keyQuotes: [],
      }));

      const fallbackFootnotes = fallbackSources.map((src, idx) => ({
        marker: `(${toArabicIndicDigits(startNumber + idx)})`,
        text: formatCanonicalFootnoteServer(src, citationStyle, ''),
        sourceTitle: src.title,
        doiOrUrl: src.doiOrUrl,
        pageRef: '',
      }));

      const markerSuffix = fallbackFootnotes.map((f) => f.marker).join(' ');
      const cleanUpdatedContent = hasPlaceholders
        ? pageContent
        : `${pageContent.trimEnd()} ${markerSuffix}`;

      res.json({
        verifiedSources: fallbackSources,
        updatedContent: cleanUpdatedContent,
        addedFootnotes: fallbackFootnotes,
        replacedPlaceholders: hasPlaceholders,
        usedFallbackIndex: true,
      });
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

function analyzeArabicRepetitionLocally(paragraph: string, surroundingContext = '') {
  const normalize = (s: string) =>
    s
      .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const stopWords = new Set([
    'في',
    'من',
    'على',
    'إلى',
    'عن',
    'أن',
    'إن',
    'كان',
    'قد',
    'لا',
    'ما',
    'لم',
    'لن',
    'هذا',
    'هذه',
    'ذلك',
    'تلك',
    'التي',
    'الذي',
    'الذين',
    'مع',
    'بين',
    'أو',
    'و',
    'ثم',
    'كما',
    'حيث',
    'كل',
    'بعد',
    'قبل',
    'عند',
    'منها',
    'فيها',
    'إذ',
    'بما',
    'له',
    'لها',
  ]);

  const tokens = normalize(paragraph)
    .split(' ')
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const fullTokens = normalize(`${paragraph} ${surroundingContext}`)
    .split(' ')
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) || 0) + 1);
  }

  // Also check 2-word phrases within paragraph + context
  const bigrams = new Map<string, number>();
  for (let i = 0; i < fullTokens.length - 1; i++) {
    const bg = `${fullTokens[i]} ${fullTokens[i + 1]}`;
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }

  const repeatedPhrases: Array<{ phrase: string; count: number; suggestion: string }> = [];
  for (const [phrase, count] of bigrams.entries()) {
    if (count >= 2 && repeatedPhrases.length < 5) {
      repeatedPhrases.push({
        phrase,
        count,
        suggestion: 'استبدال أحد المواضع بمرادف اصطلاحي أو ضمير عائد مناسب لتفادي الرتابة.',
      });
    }
  }
  for (const [word, count] of counts.entries()) {
    if (count >= 3 && repeatedPhrases.length < 7) {
      repeatedPhrases.push({
        phrase: word,
        count,
        suggestion: 'تنويع المفردة في الجمل المتجاورة عبر صيغة دلالية مكافئة.',
      });
    }
  }

  const penalty = Math.min(repeatedPhrases.length * 9, 55);
  const cleanlinessScore = Math.max(45, 100 - penalty);

  return {
    action: 'check_repetition' as const,
    cleanlinessScore,
    summary:
      repeatedPhrases.length === 0
        ? 'الفقرة متوازنة معجمياً ولا تُظهر تكراراً لفظياً مؤثراً على الرصانة الأكاديمية.'
        : `تم رصد ${repeatedPhrases.length} مواضع لتكرار الألفاظ أو العبارات داخل الفقرة والسياق المحيط، ويُستحسن تنويع الصياغة فيها.`,
    revisedParagraph: paragraph,
    repeatedPhrases,
    improvements: [
      'تنويع بدايات الجمل والروابط المنطقية بين العبارات.',
      'الاستعاضة عن المفردات المكررة بمرادفات عربية دقيقة لا تغير الدلالة العلمية.',
    ],
    usedLocalFallback: true,
  };
}

// 9. Academic Writing Assistant: Paragraph Rephrasing & Repetition/Redundancy Check
app.post('/api/manuscript/writing-assistant', async (req: Request, res: Response) => {
  try {
    const {
      action = 'rephrase_academic',
      paragraphText,
      styleTone = 'classical_rigorous',
      surroundingContext = '',
      projectTitle = '',
      field = '',
      sources = [],
      ownerApprovedUnverifiedIds = [],
      evidencePack: incomingEvidencePack,
    } = req.body as {
      action?: 'rephrase_academic' | 'check_repetition';
      paragraphText?: string;
      styleTone?: 'classical_rigorous' | 'concise_analytical' | 'humanized_flow';
      surroundingContext?: string;
      projectTitle?: string;
      field?: string;
      sources?: AcademicSource[];
      ownerApprovedUnverifiedIds?: string[];
      evidencePack?: EvidencePack;
    };

    if (!paragraphText || paragraphText.trim().length < 15) {
      res.status(400).json({ error: 'يرجى تحديد فقرة أو كتابة نص لا يقل عن ١٥ حرفاً لمعالجته.' });
      return;
    }

    const ai = getGeminiClient();

    const resolvedPack: EvidencePack =
      incomingEvidencePack && Array.isArray(incomingEvidencePack.records)
        ? incomingEvidencePack
        : buildEvidencePackFromSources(sources, {
            ownerApprovedUnverifiedIds: new Set(ownerApprovedUnverifiedIds),
          });
    const evidencePackBlock = formatEvidencePackForPrompt(resolvedPack);

    const toneInstructions: Record<string, string> = {
      classical_rigorous:
        'اللغة العربية الأكاديمية الكلاسيكية الرصينة ذات التراكيب المحكمة والمصطلح العلمي الدقيق.',
      concise_analytical:
        'الأسلوب التحليلي المكثف الذي يُسقط الحشو والزوائد اللفظية ويبقي على جوهر الاستدلال العلمي.',
      humanized_flow:
        'الأسلوب البشري الطبيعي المتدفق ذو التنويع الإيقاعي في طول الجمل وتراكيبها دون قوالب آلية.',
    };

    const prompt =
      action === 'check_repetition'
        ? `أنت محرر علمي مدقق في الأبحاث المحكمة باللغة العربية.
افحص الفقرة التالية ضمن سياق العمل "${projectTitle || 'بحث علمي'}" (${field || 'تخصص أكاديمي'}) للتحقق من خلوها من التكرار اللفظي أو تكرار المعاني أو البدايات النمطية المتشابهة، مع الالتزام الكامل بضوابط حزمة الأدلة المرفقة دون إضافة أي مرجع أو رقم أو DOI من خارج الحزمة.

حزمة الأدلة المرجعية:
${evidencePackBlock}

الفقرة المستهدفة:
"""
${paragraphText.trim()}
"""

${
  surroundingContext.trim()
    ? `السياق المحيط من الصفحة (للتحقق من عدم تكرار نفس الجمل أو المفاهيم):\n"""\n${surroundingContext.trim().slice(0, 2200)}\n"""`
    : ''
}

المطلوب إرجاعه بدقة في JSON:
1. needsClarification: true فقط إذا كانت الفقرة غامضة أو تتطلب توضيحاً عند الشك (مع كتابة clarificationQuestion)، وإلا false.
2. cleanlinessScore: درجة خلو النص من التكرار والحشو من 0 إلى 100.
3. summary: تقرير موجز ورصين بالعربية يشخّص مواضع التكرار اللفظي أو المعنوي أو يؤكد سلامة الفقرة.
4. repeatedPhrases: قائمة بالعبارات أو الكلمات أو الصيغ المكررة (phrase، count عدد مرات التكرار، suggestion البديل أو المعالجة المقترحة).
5. revisedParagraph: نسخة منقّحة ومُحسّنة من الفقرة تحافظ على المعنى وعلامات (R1، R2...) وروابط الحزمة، وإذا انطوت على ادعاء بلا مصدر في الحزمة فأشر بـ «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء».
6. improvements: مصفوفة من 2 إلى 3 ملاحظات موجزة.`
        : `أنت أستاذ جامعي ومحرر علمي خبير باللغة العربية الأكاديمية.
أعد صياغة الفقرة التالية من عمل "${projectTitle || 'بحث علمي'}" (${field || 'دراسة أكاديمية'}) ملتزماً التزاماً مطلقاً بحزمة الأدلة (evidence pack) المرفقة.

==================================================
حزمة الأدلة الموثّقة (R1، R2...):
${evidencePackBlock}
==================================================

التوجيه الأسلوبي المطلوب: ${toneInstructions[styleTone] || toneInstructions.classical_rigorous}

الفقرة الأصلية:
"""
${paragraphText.trim()}
"""

${
  surroundingContext.trim()
    ? `مقتطف من السياق المحيط بالصفحة لضمان الانسجام وعدم التكرار:\n"""\n${surroundingContext.trim().slice(0, 1400)}\n"""`
    : ''
}

قواعد إلزامية:
1. لا تذكر أي مرجع أو DOI أو مؤلف أو سنة أو رقم صفحة أو اقتباس غير موجود حرفياً في حزمة الأدلة.
2. انسب كل ادعاء علمي في revisedParagraph إلى سجله بالمفتاح (R1، R2...) مع DOI أو الرابط كما ورد في الحزمة؛ وإذا لم تدعم الحزمة الادعاء فاكتب: «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء».
3. أي سجل فيه approved_by_owner_despite_unverified = true: اذكر صراحةً عند استخدامه أنه غير موثّق آلياً.
4. عند الشك: توقّف واجعل needsClarification = true مع كتابة clarificationQuestion للباحث، ولا تُكمل.
5. حافظ على السلامة النحوية والإملائية الكاملة وتجنب العبارات القالبية الآلية.

أرجع JSON يحتوي على:
- needsClarification: boolean
- clarificationQuestion: string (عند الشك فقط)
- summary: خلاصة موجزة توضح أثر التحسين الأسلوبي.
- revisedParagraph: الفقرة المعاد صياغتها جاهزة للتدقيق عبر POST /v1/audit.
- improvements: مصفوفة من 2 إلى 4 نقاط.
- cleanlinessScore: تقييم الرصانة وخلو الصياغة الجديدة من التكرار (0 إلى 100).`;

    try {
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          systemInstruction: WRITING_MODEL_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              needsClarification: { type: Type.BOOLEAN },
              clarificationQuestion: { type: Type.STRING },
              summary: { type: Type.STRING },
              revisedParagraph: { type: Type.STRING },
              cleanlinessScore: { type: Type.NUMBER },
              improvements: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              repeatedPhrases: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    phrase: { type: Type.STRING },
                    count: { type: Type.INTEGER },
                    suggestion: { type: Type.STRING },
                  },
                  required: ['phrase', 'count', 'suggestion'],
                },
              },
            },
            required: ['summary', 'revisedParagraph'],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
      const needsClarification = Boolean(parsed.needsClarification);
      const clarificationQuestion = String(parsed.clarificationQuestion || '').trim();
      const revisedParagraph = needsClarification
        ? clarificationQuestion || String(parsed.revisedParagraph || '')
        : String(parsed.revisedParagraph || paragraphText);

      const audit = runDeterministicEvidenceAudit({
        text: revisedParagraph,
        record_ids: resolvedPack.record_ids,
        evidence_pack: resolvedPack.records,
        strict_mode: action === 'rephrase_academic',
      });

      res.json({
        action,
        summary: String(parsed.summary || ''),
        revisedParagraph,
        cleanlinessScore: typeof parsed.cleanlinessScore === 'number' ? parsed.cleanlinessScore : undefined,
        improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map(String) : [],
        repeatedPhrases: Array.isArray(parsed.repeatedPhrases) ? parsed.repeatedPhrases : [],
        needsClarification,
        clarificationQuestion: clarificationQuestion || undefined,
        evidencePack: resolvedPack,
        audit: needsClarification
          ? {
              ...audit,
              passed: false,
              status: 'needs_clarification',
              needs_clarification: true,
              clarification_question: clarificationQuestion || revisedParagraph,
            }
          : audit,
      });
    } catch (aiErr) {
      if (action === 'check_repetition' && isRateLimitOrTransientError(aiErr)) {
        res.json(analyzeArabicRepetitionLocally(paragraphText.trim(), surroundingContext));
        return;
      }
      throw aiErr;
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 10. Expand Bibliography to 60% Arabic / 40% Foreign Ratio
app.post('/api/sources/expand-balanced', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle,
      field,
      existingTitles = [],
      neededArabic = 3,
      neededForeign = 2,
      egyptianProfessorsOnly = false,
    } = req.body as {
      projectTitle?: string;
      field?: string;
      existingTitles?: string[];
      neededArabic?: number;
      neededForeign?: number;
      egyptianProfessorsOnly?: boolean;
    };

    if (!projectTitle || !field) {
      res.status(400).json({ error: 'يرجى تحديد عنوان المشروع وتخصصه العلمي لتوسيع قاعدة المراجع.' });
      return;
    }

    const ai = getGeminiClient();
    const existingSet = new Set(existingTitles.map((t) => t.trim().toLowerCase()));

    let arabicKeywordQuery = field.trim();
    let englishKeywordQuery = `${field} ${projectTitle}`.trim();
    try {
      const kwRes = await callGeminiWithResilience(ai, {
        model: FALLBACK_MODEL,
        contents: `استخلص من عنوان البحث والتخصص التاليين كلمتين إلى ثلاث كلمات مفتاحية بالعربية ومثلها بالإنجليزية للبحث في قواعد OpenAlex وDOAJ وCrossref:
العنوان: ${projectTitle}
التخصص: ${field}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              arabicQuery: { type: Type.STRING },
              englishQuery: { type: Type.STRING },
            },
            required: ['arabicQuery', 'englishQuery'],
          },
        },
      });
      const kwParsed = safeParseJson<{ arabicQuery?: string; englishQuery?: string }>(kwRes.text, {});
      if (kwParsed.arabicQuery) arabicKeywordQuery = kwParsed.arabicQuery.trim();
      if (kwParsed.englishQuery) englishKeywordQuery = kwParsed.englishQuery.trim();
    } catch {
      // keep defaults
    }

    // Parallel multi-region OpenAlex + Egyptian + DOAJ + Crossref queries for genuine geographic diversity
    const [oaArAll, oaArRegional, oaEgypt, oaForeign, crWorks, doajAr] = await Promise.all([
      fetchOpenAlex(arabicKeywordQuery, { langFilter: 'ar', perPage: 10 }),
      fetchOpenAlex(arabicKeywordQuery, {
        langFilter: 'ar',
        countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
        perPage: 10,
      }),
      fetchOpenAlex(arabicKeywordQuery, { countryFilter: 'EG', perPage: egyptianProfessorsOnly ? 12 : 6 }),
      fetchOpenAlex(englishKeywordQuery, { langFilter: 'en', perPage: 8 }),
      fetchCrossref(englishKeywordQuery, 8),
      fetchDoaj(arabicKeywordQuery, 8),
    ]);

    const arabicRaw = egyptianProfessorsOnly
      ? [...oaEgypt, ...oaArAll, ...doajAr].filter((w) => w.isEgyptianScholar || w.language === 'ar')
      : [...oaArRegional, ...doajAr, ...oaEgypt, ...oaArAll];

    const arabicCandidates = diversifyWorksByPlaceAndPublisher(
      arabicRaw.filter(
        (w) =>
          !existingSet.has(w.title.trim().toLowerCase()) &&
          w.language === 'ar' &&
          (!egyptianProfessorsOnly || w.isEgyptianScholar)
      )
    );

    const foreignCandidates = diversifyWorksByPlaceAndPublisher(
      [...oaForeign, ...crWorks, ...(egyptianProfessorsOnly ? oaEgypt : [])].filter(
        (w) =>
          !existingSet.has(w.title.trim().toLowerCase()) &&
          w.language === 'foreign' &&
          (!egyptianProfessorsOnly || w.isEgyptianScholar)
      )
    );

    const reqArabicCount = Math.max(2, Math.min(6, neededArabic));
    const reqForeignCount = Math.max(1, Math.min(4, neededForeign));

    let groundedNotes = '';
    let groundedWebLinks: Array<{ uri?: string; title?: string }> = [];
    try {
      const egyptNote = egyptianProfessorsOnly
        ? 'ركّز حصراً على أبحاث الأساتذة المصريين المتخصصين في الجامعات المصرية وبنك المعرفة المصري (ekb.eg).'
        : 'نوّع المراجع العربية جغرافياً بين مصر والسعودية والأردن والمغرب ولبنان والإمارات وتونس وسوريا.';
      const searchRes = await callGeminiWithResilience(
        ai,
        {
          model: PRIMARY_MODEL,
          contents: `ابحث عبر محرك البحث في بنك المعرفة المصري (ekb.eg) وGoogle Scholar وScienceDirect وResearchGate وDOAJ عن مراجع حقيقية منشورة في موضوع "${arabicKeywordQuery}" / "${englishKeywordQuery}".
${egyptNote}
اذكر فقط المراجع الحقيقية التي ظهرت فعلاً في النتائج مع: اسم المؤلف الكامل، العنوان الكامل، مكان النشر، دار النشر أو المجلة، سنة النشر، والرابط المباشر إن وجد.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        },
        { maxAttempts: 2 }
      );
      groundedNotes = searchRes.text || '';
      const chunks = searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      groundedWebLinks = chunks
        .map((c) => c.web)
        .filter((w): w is { uri?: string; title?: string } => Boolean(w?.uri))
        .slice(0, 12);
    } catch {
      groundedNotes = '';
    }

    const verifiedPool: Array<{
      title: string;
      authors: string;
      publicationPlace: string;
      publisherOrJournal: string;
      year: string;
      databaseProvider: string;
      doiOrUrl: string;
      language: 'ar' | 'foreign';
      isEgyptianScholar: boolean;
      scholarAffiliation: string;
      sourceRegion: string;
      verificationBadge: 'verified_doi' | 'verified_index' | 'grounded_web';
      analyticalSummary: string;
    }> = [];

    const addedLower = new Set<string>(existingSet);
    const pushVerified = (item: (typeof verifiedPool)[number]) => {
      const key = item.title.trim().toLowerCase();
      if (!key || addedLower.has(key) || FAKE_DOI_OR_PLACEHOLDER_REGEX.test(item.title)) return;
      addedLower.add(key);
      verifiedPool.push(item);
    };

    for (const w of arabicCandidates.slice(0, reqArabicCount)) {
      pushVerified({
        title: w.title,
        authors: w.authors,
        publicationPlace: w.publicationPlace || 'د.م',
        publisherOrJournal: w.publisherOrJournal,
        year: w.year || 'د.ت',
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl,
        language: 'ar',
        isEgyptianScholar: w.isEgyptianScholar,
        scholarAffiliation: w.scholarAffiliation,
        sourceRegion: w.sourceRegion,
        verificationBadge: w.verificationBadge,
        analyticalSummary: w.abstractText || `دراسة عربية محكمة مفهرسة في ${w.databaseProvider}.`,
      });
    }

    for (const w of foreignCandidates.slice(0, reqForeignCount)) {
      pushVerified({
        title: w.title,
        authors: w.authors,
        publicationPlace: w.publicationPlace || 'International',
        publisherOrJournal: w.publisherOrJournal,
        year: w.year || 'د.ت',
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl,
        language: 'foreign',
        isEgyptianScholar: w.isEgyptianScholar,
        scholarAffiliation: w.scholarAffiliation,
        sourceRegion: w.sourceRegion,
        verificationBadge: w.verificationBadge,
        analyticalSummary: w.abstractText || `Peer-reviewed study indexed in ${w.databaseProvider}.`,
      });
    }

    const remainingArabic = Math.max(0, reqArabicCount - verifiedPool.filter((v) => v.language === 'ar').length);
    const remainingForeign = Math.max(0, reqForeignCount - verifiedPool.filter((v) => v.language === 'foreign').length);

    if ((remainingArabic > 0 || remainingForeign > 0) && groundedWebLinks.length > 0) {
      const verifiedUrlSet = new Set<string>(
        [
          ...groundedWebLinks.map((l) => (l.uri || '').trim().toLowerCase()),
          ...arabicCandidates.map((w) => w.doiOrUrl.trim().toLowerCase()),
          ...foreignCandidates.map((w) => w.doiOrUrl.trim().toLowerCase()),
        ].filter(Boolean)
      );

      const structPrompt = `استخرج من نتائج البحث الحقيقية التالية فقط ${remainingArabic > 0 ? `${remainingArabic} مراجع عربية متنوعة الأماكن` : ''}${remainingArabic > 0 && remainingForeign > 0 ? ' و ' : ''}${remainingForeign > 0 ? `${remainingForeign} مراجع أجنبية` : ''} إضافية.
تنبيه صارم: يُقبل فقط المرجع الذي يمتلك رابطاً حقيقياً موجوداً نصياً في الروابط الموثقة المرفقة! لا تخترع أي رابط أو DOI.

الروابط الموثقة الحقيقية:
${JSON.stringify(groundedWebLinks, null, 2)}

نص نتائج البحث:
${groundedNotes}`;

      try {
        const jsonRes = await callGeminiWithResilience(ai, {
          model: FALLBACK_MODEL,
          contents: structPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  authors: { type: Type.STRING },
                  publicationPlace: { type: Type.STRING },
                  publisherOrJournal: { type: Type.STRING },
                  year: { type: Type.STRING },
                  databaseProvider: { type: Type.STRING },
                  doiOrUrl: { type: Type.STRING },
                  language: { type: Type.STRING },
                  scholarAffiliation: { type: Type.STRING },
                  analyticalSummary: { type: Type.STRING },
                },
                required: ['title', 'authors', 'publisherOrJournal', 'year', 'databaseProvider', 'doiOrUrl', 'language'],
              },
            },
          },
        });
        const extra = safeParseJson<Array<Record<string, unknown>>>(jsonRes.text, []);
        for (const item of extra) {
          const titleStr = String(item.title || '').trim();
          const authorsStr = String(item.authors || '').trim();
          const rawUrl = String(item.doiOrUrl || '').trim();
          if (!titleStr || !authorsStr || !isUrlVerified(rawUrl, verifiedUrlSet, groundedWebLinks)) continue;
          const placeStr = String(item.publicationPlace || 'د.م').trim();
          const pubStr = String(item.publisherOrJournal || 'مجلة علمية محكمة').trim();
          const egInfo = detectEgyptianAffiliation(
            `${titleStr} ${authorsStr} ${placeStr} ${pubStr} ${String(item.scholarAffiliation || '')}`,
            [],
            rawUrl
          );
          if (egyptianProfessorsOnly && !egInfo.isEgyptianScholar) continue;
          pushVerified({
            title: titleStr,
            authors: authorsStr,
            publicationPlace: placeStr,
            publisherOrJournal: pubStr,
            year: String(item.year || 'د.ت').trim(),
            databaseProvider: String(item.databaseProvider || 'Google Scholar / EKB').trim(),
            doiOrUrl: rawUrl,
            language: detectTextLanguageServer(titleStr, authorsStr),
            isEgyptianScholar: egInfo.isEgyptianScholar,
            scholarAffiliation: egInfo.scholarAffiliation || String(item.scholarAffiliation || ''),
            sourceRegion: placeStr,
            verificationBadge: rawUrl.includes('doi.org/') ? 'verified_doi' : 'grounded_web',
            analyticalSummary: String(item.analyticalSummary || '').trim(),
          });
        }
      } catch {
        // Return verifiedPool cleanly
      }
    }

    res.json({ sources: verifiedPool });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 10b. Discover Diverse Verified Alternative Sources when a reference is cited > 3 times across manuscript
app.post('/api/manuscript/alternative-sources', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      overusedTitle = '',
      overusedAuthors = '',
      overusedLanguage = 'ar',
      existingTitles = [],
      neededLanguageBias = 'balanced',
      pageExcerpts = [],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      overusedTitle?: string;
      overusedAuthors?: string;
      overusedLanguage?: 'ar' | 'foreign';
      existingTitles?: string[];
      neededLanguageBias?: 'ar' | 'foreign' | 'balanced';
      pageExcerpts?: string[];
    };

    if (!overusedTitle.trim() && !field.trim()) {
      res.status(400).json({ error: 'يرجى تحديد عنوان المرجع المكرر أو التخصص العلمي لاقتراح بدائل متنوعة.' });
      return;
    }

    const existingSet = new Set(existingTitles.map((t) => t.trim().toLowerCase()));
    const overusedTitleLower = overusedTitle.trim().toLowerCase();
    const overusedPrimaryAuthor = (overusedAuthors || '')
      .split(/[؛;,]/)[0]
      ?.trim()
      .toLowerCase();

    let arabicQuery = `${field || ''} ${overusedTitle || ''}`.trim().slice(0, 120);
    let englishQuery = `${field || projectTitle || overusedTitle}`.trim().slice(0, 120);

    try {
      const ai = getGeminiClient();
      const kwPrompt = `أنت مستشار منهجي لإثراء التنوع الببليوغرافي في الأبحاث الأكاديمية.
تم تكرار اقتباس المرجع التالي أكثر من 3 مرات:
- العنوان المكرر: ${overusedTitle}
- المؤلفون: ${overusedAuthors}
- موضوع البحث: ${projectTitle} (${field})
${pageExcerpts.length > 0 ? `- سياقات الاقتباس: ${pageExcerpts.slice(0, 2).join(' | ')}` : ''}

اقترح استعلام بحث أكاديمي موجز (2-4 كلمات) بالعربية وآخر بالإنجليزية للعثور على دراسات بديلة ومكملة من مدارس علمية ومؤلفين مختلفين في OpenAlex وCrossref وDOAJ.`;

      const kwRes = await callGeminiWithResilience(ai, {
        model: FALLBACK_MODEL,
        contents: kwPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              arabicQuery: { type: Type.STRING },
              englishQuery: { type: Type.STRING },
            },
            required: ['arabicQuery', 'englishQuery'],
          },
        },
      });
      const parsedKw = safeParseJson<{ arabicQuery?: string; englishQuery?: string }>(kwRes.text, {});
      if (parsedKw.arabicQuery?.trim()) arabicQuery = parsedKw.arabicQuery.trim();
      if (parsedKw.englishQuery?.trim()) englishQuery = parsedKw.englishQuery.trim();
    } catch {
      // Deterministic keyword fallback remains active
    }

    const [oaArAll, oaArRegional, oaEgypt, oaForeign, crWorks, doajAr] = await Promise.all([
      fetchOpenAlex(arabicQuery, { langFilter: 'ar', perPage: 10 }),
      fetchOpenAlex(arabicQuery, {
        langFilter: 'ar',
        countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
        perPage: 8,
      }),
      fetchOpenAlex(arabicQuery, { countryFilter: 'EG', perPage: 8 }),
      fetchOpenAlex(englishQuery, { langFilter: 'en', perPage: 10 }),
      fetchCrossref(englishQuery, 10),
      fetchDoaj(arabicQuery, 8),
    ]);

    const isFreshDiverse = (w: { title: string; authors: string }) => {
      const tLow = w.title.trim().toLowerCase();
      if (!tLow || tLow === overusedTitleLower || existingSet.has(tLow)) return false;
      if (FAKE_DOI_OR_PLACEHOLDER_REGEX.test(w.title)) return false;
      if (
        overusedPrimaryAuthor &&
        overusedPrimaryAuthor.length >= 4 &&
        w.authors.toLowerCase().includes(overusedPrimaryAuthor)
      ) {
        return false;
      }
      return true;
    };

    const arCandidates = diversifyWorksByPlaceAndPublisher(
      [...oaEgypt, ...oaArRegional, ...doajAr, ...oaArAll].filter(
        (w) => w.language === 'ar' && isFreshDiverse(w)
      )
    );

    const enCandidates = diversifyWorksByPlaceAndPublisher(
      [...oaForeign, ...crWorks].filter((w) => w.language === 'foreign' && isFreshDiverse(w))
    );

    const targetAr = neededLanguageBias === 'ar' ? 4 : neededLanguageBias === 'foreign' ? 2 : 3;
    const targetEn = neededLanguageBias === 'foreign' ? 4 : neededLanguageBias === 'ar' ? 2 : 3;

    const picked = [
      ...arCandidates.slice(0, targetAr),
      ...enCandidates.slice(0, targetEn),
    ];

    // Fill remainder up to 6 if one side had fewer hits
    if (picked.length < 6) {
      const seen = new Set(picked.map((p) => p.title.trim().toLowerCase()));
      for (const cand of [...arCandidates, ...enCandidates]) {
        if (picked.length >= 6) break;
        const k = cand.title.trim().toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          picked.push(cand);
        }
      }
    }

    const alternatives = picked.map((w) => {
      const rationaleParts: string[] = ['مؤلف وناشر مختلفان عن المرجع المكرر'];
      if (w.language !== overusedLanguage) {
        rationaleParts.push('تنويع لغوي مقارن');
      }
      if (w.isEgyptianScholar) {
        rationaleParts.push('باحث/مؤسسة مصرية');
      } else if (w.publicationPlace && w.publicationPlace !== 'د.م') {
        rationaleParts.push(`منشور في ${w.publicationPlace}`);
      }
      if (w.doiOrUrl.includes('doi.org')) {
        rationaleParts.push('موثق بـ DOI');
      }

      return {
        kind: 'discovered' as const,
        title: w.title,
        authors: w.authors,
        year: w.year || 'د.ت',
        publicationPlace: w.publicationPlace || (w.language === 'ar' ? 'د.م' : 'International'),
        publisherOrJournal: w.publisherOrJournal || w.databaseProvider,
        databaseProvider: w.databaseProvider || 'OpenAlex / Crossref',
        doiOrUrl: w.doiOrUrl,
        language: w.language,
        credibilityLevel: 'peer_reviewed' as const,
        analyticalSummary:
          w.abstractText ||
          `دراسة محكمة بديلة ومكملة لموضوع «${overusedTitle || field}» مفهرسة في ${w.databaseProvider}.`,
        diversityRationale: rationaleParts.slice(0, 3).join(' · '),
      };
    });

    res.json({
      alternatives,
      searchSummary:
        alternatives.length > 0
          ? `تم ترشيح ${alternatives.length} مصادر بديلة متنوعة في موضوع البحث بعيداً عن المرجع المكرر.`
          : 'لم تتوفر نتائج إضافية مطابقة حالياً؛ يمكنك تجربة البحث الموسع من محرك البحث الأكاديمي.',
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 11. Classical Arabic Linguistic, Grammatical & Orthographic Proofreading & Repair
app.post('/api/manuscript/linguistic-correct', async (req: Request, res: Response) => {
  try {
    const { content } = req.body as { content?: string };
    if (!content || !content.trim()) {
      res.status(400).json({ error: 'لا يوجد نص في الصفحة الحالية لإجراء التصحيح اللغوي والإملائي.' });
      return;
    }

    // Apply fast deterministic Arabic orthographic normalization first as baseline
    const localBaseline = proofreadArabicLocally(content);
    const ai = getGeminiClient();

    const prompt = `أنت مدقق لغوي وأستاذ في النحو والصرف والأسلوب العربي الأكاديمي الرصين.
راجع النص التالي واستخرج جميع الأخطاء الإملائية (همزات القطع والوصل، التاء المربوطة والهاء، الألف المقصورة والياء، الهمزات المتوسطة والمتطرفة)، والأخطاء النحوية (الإعراب، المطابقة في التذكير والتأنيث والعدد، حروف الجر)، وعلامات الترقيم، والركاكة الأسلوبية.

النص المستهدف:
"""
${localBaseline.correctedContent}
"""

شروط إلزامية:
1. صحح النص كاملاً في الحقل correctedContent بلغة عربية فصحى رصينة ومضبوطة إملائياً ونحوياً.
2. حافظ حرفياً على جميع علامات الحواشي المرقمة مثل (١) و(٢) و(٣) في مواضعها الدقيقة داخل المتن دون أي حذف أو تغيير.
3. أرجع قائمة corrections توضح كل خطأ تم تصحيحه، وتصنيفه (إملاء / نحو / ترقيم / أسلوب رصين)، والشرح القاعدي الموجز.`;

    try {
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.NUMBER },
              summary: { type: Type.STRING },
              correctedContent: { type: Type.STRING },
              corrections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    original: { type: Type.STRING },
                    corrected: { type: Type.STRING },
                    category: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ['original', 'corrected', 'category', 'explanation'],
                },
              },
            },
            required: ['score', 'summary', 'correctedContent', 'corrections'],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
      res.json({
        score: typeof parsed.score === 'number' ? parsed.score : localBaseline.score,
        summary: String(parsed.summary || localBaseline.summary),
        correctedContent: String(parsed.correctedContent || localBaseline.correctedContent),
        corrections: Array.isArray(parsed.corrections) ? parsed.corrections : localBaseline.corrections,
      });
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr)) {
        res.json(localBaseline);
        return;
      }
      throw aiErr;
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

function runLocalLiteraryTerminologyFallback(params: {
  content: string;
  chapterPages: Array<{ pageNumber: number; sectionTitle?: string; content: string }>;
  targetPageNumber: number;
}) {
  const baseline = proofreadArabicLocally(params.content);
  let polished = baseline.correctedContent;

  const weakPatterns: Array<{
    regex: RegExp;
    weakPhrase: string;
    refinedPhrase: string;
    issueType: 'ركاكة أسلوبية' | 'حشو وتكرار' | 'ضعف الربط' | 'مخالفة نحوية وإملائية' | 'تعبير غير أكاديمي';
    rationale: string;
  }> = [
    {
      regex: /مما لا شك فيه أن/g,
      weakPhrase: 'مما لا شك فيه أن',
      refinedPhrase: 'يُستدلّ من المعطيات البحثية على أن',
      issueType: 'تعبير غير أكاديمي',
      rationale: 'استبدال العبارات الإنشائية الجزمية بصياغة علمية موضوعية مدعومة بالاستدلال.',
    },
    {
      regex: /الجدير بالذكر أن/g,
      weakPhrase: 'الجدير بالذكر أن',
      refinedPhrase: 'تجدر الإشارة تحليلياً إلى أن',
      issueType: 'ركاكة أسلوبية',
      rationale: 'الارتقاء بالأسلوب من الطرح الصحفي المتكرر إلى الربط الأكاديمي الرصين.',
    },
    {
      regex: /من أجل العمل على/g,
      weakPhrase: 'من أجل العمل على',
      refinedPhrase: 'بغية',
      issueType: 'حشو وتكرار',
      rationale: 'إزالة الترهل اللفظي وتحقيق الإيجاز العلمي الدقيق دون إخلال بالمعنى.',
    },
    {
      regex: /في ظل أنه/g,
      weakPhrase: 'في ظل أنه',
      refinedPhrase: 'نظراً إلى أن',
      issueType: 'ضعف الربط',
      rationale: 'استخدام أداة ربط سببية فصيحة بدلاً من التركيب الركيك.',
    },
    {
      regex: /بالنسبة لـ\s*/g,
      weakPhrase: 'بالنسبة لـ',
      refinedPhrase: 'أما فيما يخص ',
      issueType: 'ركاكة أسلوبية',
      rationale: 'تحسين انتقالات الجملة وتلافي التراكيب المترجمة حرفياً.',
    },
  ];

  const weakStyleProposals: Array<{
    id: string;
    weakPhrase: string;
    refinedPhrase: string;
    issueType: 'ركاكة أسلوبية' | 'حشو وتكرار' | 'ضعف الربط' | 'مخالفة نحوية وإملائية' | 'تعبير غير أكاديمي';
    rhetoricalRationale: string;
  }> = [];

  weakPatterns.forEach((pat, idx) => {
    if (pat.regex.test(polished)) {
      polished = polished.replace(pat.regex, pat.refinedPhrase);
      weakStyleProposals.push({
        id: `style_fb_${idx + 1}`,
        weakPhrase: pat.weakPhrase,
        refinedPhrase: pat.refinedPhrase.trim(),
        issueType: pat.issueType,
        rhetoricalRationale: pat.rationale,
      });
    }
  });

  for (const corr of baseline.corrections.slice(0, 6)) {
    weakStyleProposals.push({
      id: `orth_fb_${weakStyleProposals.length + 1}`,
      weakPhrase: corr.original,
      refinedPhrase: corr.corrected,
      issueType: 'مخالفة نحوية وإملائية',
      rhetoricalRationale: corr.explanation,
    });
  }

  // Scan all chapter pages for terminology variant pairs
  const termPairs: Array<{ canonical: string; variants: string[]; note: string }> = [
    {
      canonical: 'الذكاء الاصطناعي',
      variants: ['الذكاء الصناعي', 'الذكاء الإصطناعي'],
      note: 'توحيد المصطلح على الصيغة القياسية المعتمدة في المجامع اللغوية والدوريات الهندسية («الذكاء الاصطناعي»).',
    },
    {
      canonical: 'الإستراتيجية',
      variants: ['الاستراتيجيه', 'الإستراتيجيه'],
      note: 'ضبط التاء المربوطة ومنع تناوب الهاء والتاء في المصطلح الواحد عبر صفحات الفصل.',
    },
    {
      canonical: 'الأمن السيبراني',
      variants: ['الأمن السبراني', 'الأمن السيبرانى'],
      note: 'توحيد رسم الياء المنقوطة وضبط اللفظ الأكاديمي في أدبيات الأمن والدراسات الاستراتيجية.',
    },
    {
      canonical: 'الأكاديمية',
      variants: ['الاكاديمية', 'الأكاديميه'],
      note: 'ضبط همزة القطع والتاء المربوطة لضمان اتساق النسق الإملائي عبر كامل الفصل.',
    },
    {
      canonical: 'الحوكمة الرقمية',
      variants: ['الحكومة الرقمية', 'الحوكمه الرقمية'],
      note: 'التمييز المصطلحي الدقيق بين الحوكمة المؤسسية (Governance) والحكومة التنفيذية.',
    },
  ];

  const allPagesToScan =
    params.chapterPages.length > 0
      ? params.chapterPages
      : [{ pageNumber: params.targetPageNumber, content: params.content }];

  const terminologyConsistencies: Array<{
    id: string;
    canonicalTerm: string;
    variantTermsFound: string[];
    affectedPages: number[];
    occurrencesCount: number;
    standardizationNote: string;
  }> = [];

  termPairs.forEach((tp, idx) => {
    const foundVariants = new Set<string>();
    const affected = new Set<number>();
    let totalOcc = 0;

    allPagesToScan.forEach((pg) => {
      tp.variants.forEach((v) => {
        if (pg.content.includes(v)) {
          foundVariants.add(v);
          affected.add(pg.pageNumber);
          totalOcc += pg.content.split(v).length - 1;
        }
      });
    });

    if (foundVariants.size > 0) {
      terminologyConsistencies.push({
        id: `term_fb_${idx + 1}`,
        canonicalTerm: tp.canonical,
        variantTermsFound: Array.from(foundVariants),
        affectedPages: Array.from(affected).sort((a, b) => a - b),
        occurrencesCount: totalOcc,
        standardizationNote: tp.note,
      });
    }
  });

  const grammarScore = Math.max(75, Math.min(99, baseline.score));
  const rhetoricScore = Math.max(74, 96 - weakStyleProposals.length * 4);
  const terminologyConsistencyScore = Math.max(76, 98 - terminologyConsistencies.length * 6);
  const overallScore = Math.round((grammarScore + rhetoricScore + terminologyConsistencyScore) / 3);

  return {
    overallScore,
    rhetoricScore,
    grammarScore,
    terminologyConsistencyScore,
    executiveCritique:
      weakStyleProposals.length > 0 || terminologyConsistencies.length > 0
        ? `تم تحليل الصفحة والفصل المرتبط: رُصد ${weakStyleProposals.length} مواضع تستحق التحسين الأسلوبي واللغوي، و${terminologyConsistencies.length} حالات لتباين المصطلحات عبر صفحات الفصل.`
        : 'الصياغة العربية في الصفحة الحالية سليمة ومتسقة مع المعجم المصطلحي للفصل دون ركاكة واضحة.',
    weakStyleProposals,
    terminologyConsistencies,
    polishedFullContent: polished,
    usedLocalFallback: true,
  };
}

// 11b. AI Literary, Stylistic & Chapter Terminology Consistency Agent
app.post('/api/manuscript/linguistic-literary-agent', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      chapterTitle = '',
      targetPageNumber = 1,
      content = '',
      chapterPages = [],
      editingIntensity = 'rhetorical_polish',
    } = req.body as {
      projectTitle?: string;
      field?: string;
      chapterTitle?: string;
      targetPageNumber?: number;
      content?: string;
      chapterPages?: Array<{ pageNumber: number; sectionTitle?: string; content: string }>;
      editingIntensity?: 'conservative_academic' | 'rhetorical_polish' | 'strict_terminology';
    };

    if (!content || !content.trim()) {
      res.status(400).json({ error: 'لا يوجد نص في الصفحة الحالية لتشغيل وكيل التدقيق اللغوي والأدبي.' });
      return;
    }

    const ai = getGeminiClient();
    const intensityInstruction =
      editingIntensity === 'conservative_academic'
        ? 'كن محافظاً جداً: عالج الأخطاء النحوية والإملائية والركاكة الواضحة فقط مع الحفاظ على بنية الجمل الأصلية.'
        : editingIntensity === 'strict_terminology'
          ? 'ركّز بأقصى صرامة على توحيد المصطلحات العلمية والاصطلاحية بين الصفحة الحالية وبقية صفحات الفصل.'
          : 'ارتقِ بالأسلوب الأدبي والعلمي إلى مستوى الدوريات المحكّمة الرصينة مع معالجة الحشو والركاكة وضعف الربط بين الجمل.';

    const chapterContextDigest = (chapterPages || [])
      .slice(0, 14)
      .map(
        (pg) =>
          `--- صفحة ${pg.pageNumber}${pg.sectionTitle ? ` (${pg.sectionTitle})` : ''} ---\n${pg.content.slice(0, 1400)}`
      )
      .join('\n\n');

    const prompt = `أنت وكيل ذكاء اصطناعي متخصص وخبير دولي في التدقيق اللغوي والنحوي والأسلوب الأدبي الأكاديمي (بالعربية الفصحى الرصينة) وضبط اتساق المصطلحات عبر فصول الكتب والأبحاث المحكّمة.

بيانات العمل:
- المشروع: ${projectTitle || 'بحث أكاديمي'}
- التخصص العلمي: ${field || 'دراسات أكاديمية'}
- الفصل: ${chapterTitle || 'الفصل النشط'}
- الصفحة المستهدفة للتحرير: صفحة ${targetPageNumber}
- مستوى التحرير المطلوب: ${intensityInstruction}

النص الكامل للصفحة المستهدفة (صفحة ${targetPageNumber}):
"""
${content}
"""

سياق صفحات الفصل كاملة لفحص اتساق المصطلحات عبر الفصل:
"""
${chapterContextDigest || content}
"""

المهام الإلزامية (أرجع JSON دقيقاً مطابقاً للمخطط):
1. قدّم درجات تقييم واقعية (من 0 إلى 100): overallScore, rhetoricScore (فصاحة الأسلوب الأدبي), grammarScore (السلامة النحوية والإملائية), terminologyConsistencyScore (اتساق المصطلحات طوال الفصل).
2. اكتب executiveCritique يوجز تقييمك الأدبي واللغوي والمصطلحي للصفحة والفصل.
3. استخرج weakStyleProposals: كل موضع ركيك أو مكرر أو ضعيف الربط أو خاطئ نحوياً/إملائياً أو صحفي الأسلوب في الصفحة الحالية (weakPhrase يكون مطابقاً حرفياً لعبارة موجودة في نص الصفحة حتى يمكن استبدالها بضغطة زر)، مع refinedPhrase البليغ والرصين، وتصنيف issueType من القائمة: ['ركاكة أسلوبية', 'حشو وتكرار', 'ضعف الربط', 'مخالفة نحوية وإملائية', 'تعبير غير أكاديمي']، وrhetoricalRationale الموجز.
4. استخرج terminologyConsistencies: المصطلحات الأكاديمية التي ظهر فيها تذبذب أو تعدد في الصياغة أو الرسم الإملائي داخل صفحات الفصل (مثل استخدام لفظين مختلفين لنفس المفهوم، أو تفاوت الهمزات والتاء المربوطة/الهاء، أو ترجمة مصطلح بأكثر من صيغة)، مع تحديد canonicalTerm الأنسب للتخصص، وvariantTermsFound المطابقة حرفياً لما ورد في صفحات الفصل، وaffectedPages (أرقام الصفحات)، وoccurrencesCount، وstandardizationNote.
5. أرجع polishedFullContent للصفحة الحالية مطبقاً عليه التحسينات اللغوية والأسلوبية ومقترحاتك، مع **الالتزام الحرفي المطلق** بالحفاظ على جميع علامات الحواشي المرقمة مثل (١) و(٢) و[1] في مواقعها، والحفاظ التام على الحقائق والأرقام والمعنى العلمي دون اختصار أو حذف أي فقرة.`;

    try {
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallScore: { type: Type.NUMBER },
              rhetoricScore: { type: Type.NUMBER },
              grammarScore: { type: Type.NUMBER },
              terminologyConsistencyScore: { type: Type.NUMBER },
              executiveCritique: { type: Type.STRING },
              weakStyleProposals: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    weakPhrase: { type: Type.STRING },
                    refinedPhrase: { type: Type.STRING },
                    issueType: { type: Type.STRING },
                    rhetoricalRationale: { type: Type.STRING },
                  },
                  required: ['id', 'weakPhrase', 'refinedPhrase', 'issueType', 'rhetoricalRationale'],
                },
              },
              terminologyConsistencies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    canonicalTerm: { type: Type.STRING },
                    variantTermsFound: { type: Type.ARRAY, items: { type: Type.STRING } },
                    affectedPages: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                    occurrencesCount: { type: Type.NUMBER },
                    standardizationNote: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'canonicalTerm',
                    'variantTermsFound',
                    'affectedPages',
                    'occurrencesCount',
                    'standardizationNote',
                  ],
                },
              },
              polishedFullContent: { type: Type.STRING },
            },
            required: [
              'overallScore',
              'rhetoricScore',
              'grammarScore',
              'terminologyConsistencyScore',
              'executiveCritique',
              'weakStyleProposals',
              'terminologyConsistencies',
              'polishedFullContent',
            ],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
      const fallback = runLocalLiteraryTerminologyFallback({
        content,
        chapterPages,
        targetPageNumber,
      });

      res.json({
        overallScore: typeof parsed.overallScore === 'number' ? parsed.overallScore : fallback.overallScore,
        rhetoricScore: typeof parsed.rhetoricScore === 'number' ? parsed.rhetoricScore : fallback.rhetoricScore,
        grammarScore: typeof parsed.grammarScore === 'number' ? parsed.grammarScore : fallback.grammarScore,
        terminologyConsistencyScore:
          typeof parsed.terminologyConsistencyScore === 'number'
            ? parsed.terminologyConsistencyScore
            : fallback.terminologyConsistencyScore,
        executiveCritique: String(parsed.executiveCritique || fallback.executiveCritique),
        weakStyleProposals: Array.isArray(parsed.weakStyleProposals)
          ? parsed.weakStyleProposals
          : fallback.weakStyleProposals,
        terminologyConsistencies: Array.isArray(parsed.terminologyConsistencies)
          ? parsed.terminologyConsistencies
          : fallback.terminologyConsistencies,
        polishedFullContent: String(parsed.polishedFullContent || fallback.polishedFullContent),
        usedLocalFallback: false,
      });
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr)) {
        res.json(
          runLocalLiteraryTerminologyFallback({
            content,
            chapterPages,
            targetPageNumber,
          })
        );
        return;
      }
      throw aiErr;
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 12. Smart Academic Auto-Formatting System (APA / MLA / Chicago / Arabic Academic / IEEE / Harvard)
app.post('/api/manuscript/auto-format', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      citationStyle = 'apa7',
      sectionTitle = '',
      content = '',
      footnotes = [],
      sources = [],
      targetInstitutionGuide = '',
    } = req.body as {
      projectTitle?: string;
      field?: string;
      citationStyle?: CitationStyle;
      sectionTitle?: string;
      content?: string;
      footnotes?: Array<{ marker: string; text: string; sourceId?: string; sourceTitle?: string; pageRef?: string }>;
      targetInstitutionGuide?: string;
      sources?: Array<{
        id: string;
        title: string;
        authors: string;
        year?: string;
        publicationPlace?: string;
        publisherOrJournal?: string;
        doiOrUrl?: string;
        keyQuotes?: Array<{ quote: string; locationOrPage?: string }>;
      }>;
    };

    if (!content || !content.trim()) {
      res.status(400).json({ error: 'لا يوجد نص في الصفحة لتطبيق التنسيق التلقائي عليه.' });
      return;
    }

    const validStyle: CitationStyle =
      citationStyle === 'apa7' ||
      citationStyle === 'mla' ||
      citationStyle === 'chicago' ||
      citationStyle === 'turabian' ||
      citationStyle === 'oscola' ||
      citationStyle === 'arabic_academic' ||
      citationStyle === 'ieee' ||
      citationStyle === 'vancouver' ||
      citationStyle === 'ama' ||
      citationStyle === 'acs' ||
      citationStyle === 'harvard'
        ? citationStyle
        : 'arabic_academic';

    const profile = resolveFormattingProfile(validStyle, targetInstitutionGuide ? { targetInstitutionGuide } : undefined);
    const deterministic = applyDeterministicFormatting({
      citationStyle: validStyle,
      sectionTitle,
      content,
      footnotes,
      sources: sources as never,
    });

    const ai = getGeminiClient();

    const styleFormattingRules: Record<CitationStyle, string> = {
      apa7: `معيار APA الإصدار السابع:
- عنوان المبحث (Level 1 Heading): موجز، علمي، دون نقطة أو نقطتين في نهايته.
- تقسيم النص إلى فقرات تحليلية واضحة مفصولة بسطر فارغ (\\n\\n) حتى تظهر المسافة البادئة للسطر الأول (١.٢٧ سم) بوضوح.
- الاقتباسات الحرفية الطويلة (٤٠ كلمة فأكثر) تُوضع في فقرة مستقلة تبدأ بعلامة (> ) في أول السطر لتطبيق الإزاحة الكاملة للكتلة المقتبسة.
- ضبط علامات الترقيم وتجاورها مع علامات الحواشي (١)، (٢) وفق المعيار العلمي دون حذفها.`,
      mla: `معيار MLA الإصدار التاسع:
- عنوان المبحث واضح وموجز دون زخرفة أو نقطة ختامية.
- فصل الفقرات بوضوح (\\n\\n) لتطبيق إزاحة السطر الأول (١.٢٧ سم) والتباعد المزدوج (٢.٠).
- عزل الاقتباسات الطويلة (٤ أسطر فأكثر) بعلامة (> ) في مطلع السطر.
- توحيد علامات التنصيص الأكاديمية «...» والحفاظ التام على جميع علامات الحواشي المرقمة.`,
      chicago: `نظام شيكاغو (Notes & Bibliography — الإصدار ١٧):
- الحفاظ على الرصانة التحريرية للكتب والرسائل الجامعية وتقسيم الأفكار إلى فقرات متماسكة مفصولة بـ (\\n\\n).
- تمييز الاقتباسات النثرية الطويلة بعلامة (> ) في بداية السطر (Block Quotation) تمهيداً لإزاحتها وتصغير تباعدها.
- استخدام علامات الحواشي المرقمة في مواضعها الدقيقة في آخر الجمل بعد علامة الترقيم.`,
      turabian: `نظام تورابيان (Turabian 9th Edition) للأطروحات والكتب:
- توحيد مستويات العناوين وهيكلة الفقرات المفصولة بـ (\\n\\n) مع إزاحة ١.٢٧ سم.
- تمييز الشواهد المطوّلة بـ (> ) والحفاظ الكامل على علامات الحواشي في مواضعها.`,
      oscola: `معيار أوكسفورد القانوني (OSCOLA 4th Edition):
- صياغة قانونية رصينة خالية من الزخرفة، مع فصل الفقرات القانونية والمطالب بـ (\\n\\n).
- الحفاظ التام على إحالات القضايا والتشريعات وأرقام الحواشي السفلية المتصلة بالمتن.`,
      arabic_academic: `المنهج الأكاديمي العربي الكلاسيكي:
- تقسيم النص إلى فقرات عربية رصينة متوازنة الطول مفصولة بـ (\\n\\n) لتطبيق البادئة (١.٠٠ سم).
- توحيد الفواصل العربية (، ؛ .) والأقواس المعقوفة «...».
- تمييز الشواهد النصية المطولة بعلامة (> ) في بداية السطر.
- الحفاظ الحرفي على جميع أرقام الحواشي (١)، (٢)... دون تعديل.`,
      ieee: `معيار IEEE العلمي والتقني:
- عناوين أقسام مختصرة ودقيقة دون علامات ترقيم ختامية.
- فقرات علمية مركزة ومنظمة منطقياً مفصولة بـ (\\n\\n).
- الحفاظ الكامل على علامات التوثيق والحواشي التسلسلية [1]، [2] في مواضعها.`,
      vancouver: `معيار فانكوفر الطبي (Vancouver / ICMJE):
- فقرات علمية مركزة ومنضبطة طبياً مفصولة بـ (\\n\\n).
- الحفاظ التام على علامات الإحالات الرقمية التسلسلية دون تغيير أو حذف.`,
      ama: `دليل AMA الإصدار الحادي عشر (American Medical Association):
- عناوين سريرية وعلمية واضحة، وفقرات مترابطة مفصولة بـ (\\n\\n).
- الحفاظ الدقيق على كافة الأرقام المرجعية المرتفعة وعلامات الحواشي.`,
      acs: `دليل الجمعية الكيميائية الأمريكية (ACS Style):
- دقة اصطلاحية للمركبات والرموز والوحدات القياسية، مع فصل الفقرات بـ (\\n\\n).
- الحفاظ التام على علامات التوثيق الرقمية والرموز العلمية دون تحريف.`,
      harvard: `نظام هارفارد الأكاديمي:
- فقرات واضحة ومنظمة مفصولة بـ (\\n\\n) مع عناوين واضحة ببداية السطر.
- توحيد علامات الترقيم والتنصيص والحفاظ على علامات الحواشي دون حذف.`,
    };

    const prompt = `أنت خبير دولي متخصص في هندسة وتنسيق وإخراج الوثائق الأكاديمية والعلمية (${profile.styleNameAr}).
المشروع: "${projectTitle || 'بحث أكاديمي'}" (${field || 'تخصص علمي'}).
${targetInstitutionGuide ? `دليل المؤسسة / الجامعة / المجلة المستهدفة: "${targetInstitutionGuide}" (أولوية عليا للالتزام به دون خلط الأنظمة).` : ''}

توجيهات التنسيق البنيوي لقالب (${profile.shortLabel}):
${styleFormattingRules[validStyle]}

المعايير الهندسية للقالب المُطبّقة آلياً على الصفحات والملفات المصدرة:
- الهوامش: ${profile.marginSummaryAr}
- المسافات البادئة: ${profile.indentSummaryAr}
- الخط والتباعد: ${profile.typographySummaryAr}

عنوان المبحث الحالي: "${deterministic.formattedSectionTitle}"
النص الحالي للصفحة:
"""
${deterministic.formattedContent}
"""

المطلوب بدقة وقواعد الحفاظ على المحتوى (Section 13 — إلزامي):
1. أعد تنسيق البنية النصية (formattedContent) وتقسيم الفقرات (باستخدام \\n\\n بين الفقرات) وتنسيق العناوين الفرعية والاقتباسات الطويلة (> ) والترقيم وفق قالب ${profile.shortLabel} بدقة.
2. يُمنع منعاً باتاً تلخيص النص أو حذف أي فقرة أو كلمة علمية أو تغيير المعنى العلمي أو تعديل/حذف أي علامة حاشية مثل (١) أو [1]، كما يُمنع اختلاق أي مرجع غير موجود.
3. نسّق العنوان في formattedSectionTitle وفق قواعد القالب دون بتر.
4. اذكر في appliedRules قائمة موجزة من ٣ إلى ٥ نقاط تصف التنسيقات الفعلية المُطبّقة على هذه الصفحة، وقدّر درجة التوافق الهيكلي structureScore من 0 إلى 100.`;

    try {
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              formattedSectionTitle: { type: Type.STRING },
              formattedContent: { type: Type.STRING },
              appliedRules: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              structureScore: { type: Type.NUMBER },
            },
            required: ['formattedSectionTitle', 'formattedContent', 'appliedRules', 'structureScore'],
          },
        },
      });

      const parsed = safeParseJson<{
        formattedSectionTitle?: string;
        formattedContent?: string;
        appliedRules?: string[];
        structureScore?: number;
      }>(response.text, {});

      const mergedRules = Array.from(
        new Set([
          ...(Array.isArray(parsed.appliedRules) ? parsed.appliedRules.map(String) : []),
          ...deterministic.appliedRules,
        ])
      ).slice(0, 7);

      res.json({
        citationStyle: validStyle,
        formattedSectionTitle: String(parsed.formattedSectionTitle || deterministic.formattedSectionTitle).trim(),
        formattedContent: String(parsed.formattedContent || deterministic.formattedContent).trim(),
        appliedRules: mergedRules,
        structureScore:
          typeof parsed.structureScore === 'number' ? Math.max(70, Math.min(100, parsed.structureScore)) : deterministic.structureScore,
      });
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr)) {
        res.json({
          citationStyle: validStyle,
          formattedSectionTitle: deterministic.formattedSectionTitle,
          formattedContent: deterministic.formattedContent,
          appliedRules: deterministic.appliedRules,
          structureScore: deterministic.structureScore,
          usedLocalFallback: true,
        });
        return;
      }
      throw aiErr;
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 13. Bilingual Executive Academic Abstract & Oral Defense Preparation Brief
app.post('/api/manuscript/executive-abstract', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      documentType = 'book',
      citationStyle = 'arabic_academic',
      chapters = [],
      excerpts = [],
      sourcesCount = 0,
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      documentType?: string;
      citationStyle?: string;
      chapters?: Array<{ orderIndex: number; title: string; objective?: string }>;
      excerpts?: string[];
      sourcesCount?: number;
    };

    if (!projectTitle.trim()) {
      res.status(400).json({ error: 'يرجى تحديد عنوان المشروع قبل توليد المستخلص العلمي.' });
      return;
    }

    const ai = getGeminiClient();
    const fallbackResult = {
      arabicAbstract: `يتناول هذا العمل العلمي الموسوم بـ «${projectTitle}»${subtitle ? ` (${subtitle})` : ''} دراسةً منهجية معمقة في مجال ${field || 'البحث الأكاديمي'}، حيث يهدف إلى تأصيل الإشكالية البحثية وتحليل أبعادها عبر ${chapters.length || 1} فصول متكاملة مدعومة بنحو ${sourcesCount} مرجعاً علمياً محكماً وفق معيار ${citationStyle}. وتخلص الدراسة إلى صياغة إطار تحليلي وتطبيقي رصين يسهم في سد الفجوة المعرفية وتوجيه الأبحاث المستقبلية في التخصص.`,
      arabicKeywords: [field || 'البحث الأكاديمي', projectTitle.split(/\s+/).slice(0, 3).join(' '), 'المنهج التحليلي', 'التأصيل العلمي'],
      englishAbstract: `This scholarly ${documentType === 'thesis' ? 'dissertation' : documentType === 'paper' ? 'research paper' : 'monograph'} entitled "${projectTitle}" presents a systematic investigation within ${field || 'academic studies'}. Structured across ${chapters.length || 1} cohesive chapters and grounded in ${sourcesCount} verified scholarly references formatted under ${citationStyle}, the study synthesizes theoretical foundations and analytical findings to advance rigorous methodological understanding in the field.`,
      englishKeywords: [field || 'Academic Research', 'Systematic Analysis', 'Scholarly Methodology', 'Literature Synthesis'],
      defenseQuestions: [
        {
          question: `ما المسوغ المنهجي لاختياركم عنوان «${projectTitle}» وتحديد إشكاليته الرئيسة في حقل ${field || 'الدراسة'}؟`,
          suggestedResponseAxis: 'التركيز على الفجوة البحثية المرصودة في الأدبيات السابقة وأهمية الربط بين التأصيل النظري والتحليل التطبيقي.',
        },
        {
          question: 'كيف ضمِنتُم التوازن المنهجي بين المراجع العربية والأجنبية والالتزام بمعايير التوثيق المعتمدة؟',
          suggestedResponseAxis: 'إبراز تنوع المصادر المحكمة (بنسبة متوازنة بين العربية والأجنبية) والتقيد الدقيق بحد الاقتباس وقواعد التوثيق في الحواشي.',
        },
        {
          question: 'ما أبرز إضافة علمية يقدّمها هذا العمل مقارنةً بالدراسات السابقة في التخصص؟',
          suggestedResponseAxis: 'تلخيص النتائج الجوهرية المستخلصة من الفصول المحورية وبيان أثرها التطبيقي أو النظري.',
        },
      ],
      usedLocalFallback: true,
    };

    const prompt = `أنت أستاذ دكتور ومشرف أكاديمي متخصص في إخراج المستخلصات العلمية المحكمة باللغتين العربية والإنجليزية وإعداد الباحثين لمناقشة الرسائل والكتب العلمية.
بيانات العمل:
- العنوان: "${projectTitle}" ${subtitle ? `— (${subtitle})` : ''}
- التخصص العلمي: "${field}"
- نوع العمل: ${documentType}
- عدد المصادر الموثقة: ${sourcesCount}
- الفصول المحورية:
${chapters.slice(0, 12).map((c) => `${c.orderIndex}. ${c.title}${c.objective ? `: ${c.objective}` : ''}`).join('\n') || 'فصل تمهيدي رئيسي'}

مقتطفات من متن المخطوط:
${excerpts.slice(0, 6).map((ex, i) => `[مقتطف ${i + 1}]: ${ex.slice(0, 450)}`).join('\n\n') || 'لا توجد مقتطفات مرفقة بعد.'}

المطلوب إرجاعه بدقة في JSON:
1. arabicAbstract: مستخلص علمي أكاديمي متكامل باللغة العربية الفصحى الرصينة (١٢٠ إلى ١٨٠ كلمة) يغطي الإشكالية، المنهج، المحاور، والنتائج المتوقعة.
2. arabicKeywords: مصفوفة من ٤ إلى ٦ كلمات مفتاحية علمية بالعربية.
3. englishAbstract: ترجمة أكاديمية احترافية مكافئة للمستخلص باللغة الإنجليزية (Academic Standard English).
4. englishKeywords: مصفوفة من ٤ إلى ٦ كلمات مفتاحية بالإنجليزية.
5. defenseQuestions: مصفوفة من ٤ إلى ٥ أسئلة متوقعة من لجنة التحكيم والمناقشة العلمية باللغة العربية، مع حقل suggestedResponseAxis يوضح محور الإجابة الأكاديمية المثالية لكل سؤال.`;

    try {
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              arabicAbstract: { type: Type.STRING },
              arabicKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              englishAbstract: { type: Type.STRING },
              englishKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              defenseQuestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    suggestedResponseAxis: { type: Type.STRING },
                  },
                  required: ['question', 'suggestedResponseAxis'],
                },
              },
            },
            required: ['arabicAbstract', 'arabicKeywords', 'englishAbstract', 'englishKeywords', 'defenseQuestions'],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
      res.json({
        arabicAbstract: String(parsed.arabicAbstract || fallbackResult.arabicAbstract),
        arabicKeywords: Array.isArray(parsed.arabicKeywords) ? parsed.arabicKeywords.map(String) : fallbackResult.arabicKeywords,
        englishAbstract: String(parsed.englishAbstract || fallbackResult.englishAbstract),
        englishKeywords: Array.isArray(parsed.englishKeywords) ? parsed.englishKeywords.map(String) : fallbackResult.englishKeywords,
        defenseQuestions: Array.isArray(parsed.defenseQuestions) && parsed.defenseQuestions.length > 0
          ? parsed.defenseQuestions
          : fallbackResult.defenseQuestions,
      });
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr)) {
        res.json(fallbackResult);
        return;
      }
      throw aiErr;
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

const GAP_CATEGORY_LABELS: Record<string, string> = {
  theoretical: 'فجوة تأصيلية نظرية',
  methodological: 'فجوة منهجية',
  empirical: 'فجوة تطبيقية / استدلالية',
  citation_evidence: 'فجوة توثيقية ومصادر',
  structural: 'فجوة بنائية / ترابطية',
};

// 13b. Smart Research Assistant: Automatic Executive Summaries & Research Gap Detection for Completed Chapters
app.post('/api/manuscript/smart-research-assistant', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      documentType = 'book',
      outlineSummary = '',
      chapter,
      chapterPages = [],
      otherChaptersSummary = [],
      sourcesCount = 0,
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      documentType?: string;
      outlineSummary?: string;
      chapter?: {
        id: string;
        orderIndex: number;
        title: string;
        objective?: string;
        targetPages?: number;
        status?: string;
      };
      chapterPages?: Array<{
        pageNumber: number;
        sectionTitle?: string;
        content: string;
        footnotesCount?: number;
      }>;
      otherChaptersSummary?: Array<{
        orderIndex: number;
        title: string;
        objective?: string;
        draftedPages: number;
        targetPages: number;
        status?: string;
      }>;
      sourcesCount?: number;
    };

    if (!chapter || !chapter.title?.trim()) {
      res.status(400).json({ error: 'بيانات الفصل المطلوب تحليله غير مكتملة.' });
      return;
    }

    const compiledPagesText = (chapterPages || [])
      .slice(0, 28)
      .map((pg, idx) => {
        const cleanBody = String(pg.content || '').trim();
        if (!cleanBody) return '';
        const fnNote =
          typeof pg.footnotesCount === 'number'
            ? ` [عدد الحواشي: ${pg.footnotesCount}]`
            : '';
        return `--- صفحة ${pg.pageNumber || idx + 1}: ${pg.sectionTitle || 'قسم رئيسي'}${fnNote} ---\n${cleanBody.slice(0, 950)}`;
      })
      .filter(Boolean)
      .join('\n\n');

    if (compiledPagesText.trim().length < 20) {
      res.status(400).json({
        error: 'محتوى صفحات هذا الفصل غير كافٍ حالياً لتوليد ملخص تنفيذي أو تحليل الفجوات البحثية.',
      });
      return;
    }

    const otherChaptersBlock =
      (otherChaptersSummary || [])
        .slice(0, 15)
        .map(
          (c) =>
            `- الفصل ${c.orderIndex}: «${c.title}» (${c.draftedPages}/${c.targetPages} صفحة، الحالة: ${c.status || 'planned'})${
              c.objective ? ` — الهدف: ${c.objective.slice(0, 180)}` : ''
            }`
        )
        .join('\n') || 'لا توجد فصول أخرى مسجلة في المخطط.';

    const ai = getGeminiClient();
    const prompt = `أنت مستشار أكاديمي وخبير تحكيم علمي في منصة بحثية رصينة. مهمتك تقديم «ملخص تنفيذي تلقائي» وتحديد «الفجوات البحثية المتبقية» بدقة علمية استناداً حصرياً إلى نص الفصل المرفق ومخطط المشروع.

بيانات المشروع البحثي:
- العنوان: "${projectTitle}"${subtitle ? ` — (${subtitle})` : ''}
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType}
- إجمالي المراجع في مكتبة المشروع: ${sourcesCount}
- الخطة العامة للمشروع: ${outlineSummary ? outlineSummary.slice(0, 700) : 'غير محددة تفصيلاً'}

الفصل قيد التحليل:
- الترتيب والعنوان: الفصل ${chapter.orderIndex}: "${chapter.title}"
- الهدف العلمي المخطط للفصل: "${chapter.objective || 'تغطية محاور الفصل العلمية بدقة ومنهجية'}"
- الصفحات المنجزة في هذا الفصل: ${chapterPages.length} من أصل ${chapter.targetPages || chapterPages.length} صفحة مستهدفة (الحالة: ${chapter.status || 'drafted'})

سياق بقية فصول البحث (لرصد التكامل أو الفجوات الترابطية):
${otherChaptersBlock}

النص الفعلي لصفحات الفصل (${chapterPages.length} صفحات):
${compiledPagesText.slice(0, 16000)}

التعليمات الصارمة:
1. استند فقط إلى ما ورد فعلاً في الصفحات أعلاه؛ لا تختلق أرقاماً أو تجارب أو مصادر غير موجودة في النص.
2. executiveSummary: ملخص تنفيذي أكاديمي محكم باللغة العربية الفصحى (١١٠ إلى ١٧٠ كلمة) يركّز على أطروحة الفصل المركزية، المنهج التحليلي المستخدم، وأبرز ما انتهى إليه الباحث من استخلاصات.
3. objectiveAlignmentPct: نسبة مئوية صحيحة (0 إلى 100) تقيس مدى تحقق هدف الفصل المخطط وتغطية محاوره فعلياً في الصفحات المنجزة.
4. alignmentNotes: جملتان واضحتان توضحان مواطن القوة أو التغطية التي تحققت مقارنةً بالهدف المرسوم للفصل.
5. keyFindings: مصفوفة من 3 إلى 5 نتائج رئيسية مستخلصة من متن الفصل، لكل نتيجة:
   - title: عنوان موجز ودقيق للنتيجة.
   - detail: شرح علمي رصين للنتيجة كما ثبتت في النص.
   - evidenceBasis: الإشارة إلى الأساس النصي أو رقم الصفحة/القسم في الفصل الذي استُندت إليه النتيجة.
   - strength: "high" إذا كانت مدعومة بشواهد أو حواشٍ واضحة، أو "moderate" إذا كانت بحاجة لتعزيز استدلالي إضافي.
6. researchGaps: مصفوفة من 2 إلى 4 فجوات بحثية متبقية داخل الفصل أو بينه وبين بقية البحث (مثل نقص شاهد تجريبي/تطبيقي، غياب مقارنة نقدية مع دراسات مخالفة، قلة التوثيق المرجعي في محور محدد، أو حلقة انتقالية مفقودة للفصل التالي):
   - category: واحدة من القيم الحرفية: "theoretical" | "methodological" | "empirical" | "citation_evidence" | "structural".
   - severity: واحدة من القيم الحرفية: "critical" | "moderate" | "minor".
   - gapTitle: عنوان محدد للفجوة البحثية.
   - description: وصف علمي دقيق للفجوة وموضعها أو سببها مقارنةً بهدف الفصل وبقية فصول البحث.
   - recommendedAction: خطوة عملية قابلة للتنفيذ فوراً من الباحث لسد هذه الفجوة.
   - suggestedNextSection: عنوان مقترح لمبحث أو فقرة إضافية أو تعديل محدد لسد الفجوة.
7. nextStepRecommendation: توصية ختامية مركّزة للخطوة البحثية التالية للباحث بعد إتمام هذا الفصل.`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            objectiveAlignmentPct: { type: Type.INTEGER },
            alignmentNotes: { type: Type.STRING },
            nextStepRecommendation: { type: Type.STRING },
            keyFindings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  evidenceBasis: { type: Type.STRING },
                  strength: { type: Type.STRING },
                },
                required: ['title', 'detail', 'evidenceBasis', 'strength'],
              },
            },
            researchGaps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  gapTitle: { type: Type.STRING },
                  description: { type: Type.STRING },
                  recommendedAction: { type: Type.STRING },
                  suggestedNextSection: { type: Type.STRING },
                },
                required: [
                  'category',
                  'severity',
                  'gapTitle',
                  'description',
                  'recommendedAction',
                  'suggestedNextSection',
                ],
              },
            },
          },
          required: [
            'executiveSummary',
            'objectiveAlignmentPct',
            'alignmentNotes',
            'nextStepRecommendation',
            'keyFindings',
            'researchGaps',
          ],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const rawFindings = Array.isArray(parsed.keyFindings) ? parsed.keyFindings : [];
    const rawGaps = Array.isArray(parsed.researchGaps) ? parsed.researchGaps : [];

    const keyFindings = rawFindings
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 6)
      .map((item, idx) => ({
        id: `${chapter.id}-finding-${idx + 1}`,
        title: String(item.title || '').trim(),
        detail: String(item.detail || '').trim(),
        evidenceBasis: String(item.evidenceBasis || 'مستخلص من متن الفصل').trim(),
        strength: item.strength === 'moderate' ? ('moderate' as const) : ('high' as const),
      }))
      .filter((f) => f.title && f.detail);

    const validCategories = new Set([
      'theoretical',
      'methodological',
      'empirical',
      'citation_evidence',
      'structural',
    ]);
    const validSeverities = new Set(['critical', 'moderate', 'minor']);

    const researchGaps = rawGaps
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 5)
      .map((item, idx) => {
        const category = validCategories.has(String(item.category))
          ? String(item.category)
          : 'structural';
        const severity = validSeverities.has(String(item.severity))
          ? String(item.severity)
          : 'moderate';
        return {
          id: `${chapter.id}-gap-${idx + 1}`,
          category,
          categoryLabel: GAP_CATEGORY_LABELS[category] || 'فجوة بحثية',
          severity,
          gapTitle: String(item.gapTitle || '').trim(),
          description: String(item.description || '').trim(),
          recommendedAction: String(item.recommendedAction || '').trim(),
          suggestedNextSection: String(item.suggestedNextSection || '').trim(),
        };
      })
      .filter((g) => g.gapTitle && g.description);

    const pctRaw = Number(parsed.objectiveAlignmentPct);
    const objectiveAlignmentPct = Number.isFinite(pctRaw)
      ? Math.max(0, Math.min(100, Math.round(pctRaw)))
      : 75;

    res.json({
      chapterId: chapter.id,
      executiveSummary: String(parsed.executiveSummary || '').trim(),
      objectiveAlignmentPct,
      alignmentNotes: String(parsed.alignmentNotes || '').trim(),
      nextStepRecommendation: String(parsed.nextStepRecommendation || '').trim(),
      keyFindings,
      researchGaps,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 13c. Conclusions Analyzer: Logical Coherence Between Research Results & Foundational Hypotheses/Premises
app.post('/api/manuscript/conclusions-analyzer', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      documentType = 'book',
      outlineSummary = '',
      customHypotheses = [],
      chapters = [],
      pages = [],
      sourcesCount = 0,
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      documentType?: string;
      outlineSummary?: string;
      customHypotheses?: string[];
      chapters?: Array<{
        id: string;
        orderIndex: number;
        title: string;
        objective?: string;
        status?: string;
      }>;
      pages?: Array<{
        pageId: string;
        chapterId: string;
        pageNumber: number;
        sectionTitle?: string;
        content: string;
        footnotesCount?: number;
      }>;
      sourcesCount?: number;
    };

    const validPages = (pages || []).filter(
      (p) => String(p.content || '').trim().length >= 25
    );

    if (validPages.length === 0) {
      res.status(400).json({
        error: 'لا توجد صفحات تحتوي على نص كافٍ لتحليل الروابط المنطقية بين النتائج والفرضيات.',
      });
      return;
    }

    const chapterMap = new Map(
      (chapters || []).map((c) => [c.id, c])
    );

    const chaptersContext = (chapters || [])
      .slice()
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .slice(0, 18)
      .map(
        (c) =>
          `- الفصل ${c.orderIndex} [${c.id}]: «${c.title}»${
            c.objective ? ` — الهدف العلمي: ${c.objective.slice(0, 220)}` : ''
          }`
      )
      .join('\n') || 'لا توجد فصول محددة.';

    // Prioritize early premise pages + later conclusion/results pages, keeping full coverage bounded
    const sortedPages = validPages
      .slice()
      .sort((a, b) => a.pageNumber - b.pageNumber);

    const selectedPages =
      sortedPages.length <= 32
        ? sortedPages
        : [
            ...sortedPages.slice(0, 10),
            ...sortedPages.slice(Math.floor(sortedPages.length / 2) - 4, Math.floor(sortedPages.length / 2) + 4),
            ...sortedPages.slice(-14),
          ].filter((pg, idx, arr) => arr.findIndex((x) => x.pageId === pg.pageId) === idx);

    const pagesContext = selectedPages
      .map((pg) => {
        const ch = chapterMap.get(pg.chapterId);
        const chLabel = ch ? `الفصل ${ch.orderIndex}: ${ch.title}` : 'فصل عام';
        return `[pageId=${pg.pageId} | ص ${pg.pageNumber} | ${chLabel} | القسم: ${
          pg.sectionTitle || 'متن رئيسي'
        } | الحواشي: ${pg.footnotesCount ?? 0}]\n${String(pg.content || '').trim().slice(0, 800)}`;
      })
      .join('\n\n');

    const userHypothesesBlock =
      Array.isArray(customHypotheses) && customHypotheses.filter((h) => h.trim()).length > 0
        ? customHypotheses
            .filter((h) => h.trim())
            .map((h, i) => `ف${i + 1}: ${h.trim()}`)
            .join('\n')
        : 'لم يُدخل الباحث فرضيات مخصصة إضافية؛ استخلص الفرضيات والمقدمات الأساسية من الخطة العلمية ونص الفصول الأولى.';

    const ai = getGeminiClient();
    const prompt = `أنت محكّم علمي ومختص في المنطق البحثي ومناهج البحث الأكاديمي. مهمتك إجراء تدقيق معمّق عبر «محلل الاستنتاجات» لفحص الاتساق المنطقي والاستدلالي بين المقدمات/الفرضيات الأساسية ونتائج البحث واستنتاجاته الفعلية في المخطوط.

بيانات الدراسة:
- العنوان: "${projectTitle}"${subtitle ? ` — (${subtitle})` : ''}
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType}
- عدد المصادر الموثقة: ${sourcesCount}
- الخطة العامة وأهداف البحث:
${outlineSummary ? outlineSummary.slice(0, 1200) : 'غير مدونة في ملخص الخطة'}

الفرضيات والمقدمات المصرّح بها من الباحث:
${userHypothesesBlock}

هيكل الفصول:
${chaptersContext}

نصوص الصفحات الفعلية من المخطوط (${selectedPages.length} صفحات):
${pagesContext.slice(0, 18000)}

التعليمات الصارمة:
1. استند حصرياً إلى نصوص الصفحات المرفقة والخطة والفرضيات أعلاه؛ لا تختلق نتائج أو أرقاماً أو مقتطفات غير موجودة في الصفحات.
2. extractedPremises: استخلص من 2 إلى 5 مقدمات علمية أو فرضيات أساسية تحكم الدراسة، وحدد لكل منها:
   - label: اسم مختصر (مثال: "الفرضية الأولى"، "المقدمة التأصيلية الثانية").
   - statement: نص الفرضية أو المقدمة العلمية بدقة.
   - sourceOrigin: واحدة من القيم الحرفية: "user_custom" | "outline" | "intro_chapter".
3. links: حلّل من 3 إلى 7 روابط منطقية بين نتائج/استنتاجات محددة وردت في المتن وبين الفرضيات/المقدمات:
   - conclusionTitle: عنوان موجز للاستنتاج أو النتيجة المرصودة في النص.
   - conclusionExcerpt: مقتطف نصي حرفي (جملة أو جملتان من النص الفعلي للصفحة كما وردت، بدون اختلاق) حتى يمكن مطابقته وتعديله آلياً في المحرر.
   - pageId: معرف الصفحة الدقيق كما ورد في الوسم [pageId=...] أعلاه.
   - pageNumber: رقم الصفحة الصحيح المقابل له.
   - hypothesisLabel: الفرضية أو المقدمة المرتبطة بهذا الاستنتاج.
   - hypothesisStatement: نص الفرضية المرتبطة.
   - linkStatus: واحدة من القيم الحرفية:
     * "aligned" (متسق كلياً: النتيجة تتبع المقدمات منطقياً وتلتزم بحدود الأدلة)
     * "partial" (اتساق جزئي: الربط الاستدلالي صحيح في أساسه لكنه يحتاج صياغة أضبط أو ربطاً أوضح بالمقدمة)
     * "weak_link" (رابط منطقي ضعيف: قفزة استدلالية أو تعميم أوسع مما تحتمله المقدمات/الأدلة)
     * "contradictory" (تعارض أو تناقض مع الفرضية/المقدمة الأولى دون تفسير منهجي)
   - logicalScore: درجة منطقية صحيحة من 0 إلى 100 لهذا الرابط.
   - premiseConsistencyAnalysis: تحليل علمي صريح لكيفية ارتباط الاستنتاج بالمقدمة المذكورة.
   - logicalFlawOrGap: وصف أي خلل منطقي أو قفزة تعميمية أو تضارب (أو اكتب "لا يوجد خلل منطقي جوهري" إذا كان متسقاً كلياً).
   - academicRevisionSuggestion: صياغة أكاديمية عربية بديلة محكمة ومضبوطة لتحل محل conclusionExcerpt، تُحكم الربط المنطقي مع المقدمة العلمية وتستخدم لغة بحثية رصينة (مثل لغة التحفظ العلمي الدقيق، السببية المنضبطة، والإحالة الواضحة للفرضية).
   - revisionRationale: تعليل لغوي ومنهجي موجز يبيّن كيف تعالج الصياغة المقترحة القصور أو التعميم الزائد.
4. unaddressedHypotheses: مصفوفة (0 إلى 3 عناصر) بالفرضيات أو المقدمات التي لم يُعثر لها على نتيجة أو حسم استنتاجي واضح في الصفحات الحالية:
   - hypothesisLabel, statement, recommendation.
5. overallLogicalCoherencePct: نسبة مئوية صحيحة (0 إلى 100) للاتساق المنطقي الإجمالي بين مقدمات الدراسة ونتائجها.
6. methodologyVerdict: خلاصة تحكيمية محكمة (جملتان إلى ثلاث) تقيّم سلامة البناء الاستدلالي للدراسة.`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallLogicalCoherencePct: { type: Type.INTEGER },
            methodologyVerdict: { type: Type.STRING },
            extractedPremises: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  statement: { type: Type.STRING },
                  sourceOrigin: { type: Type.STRING },
                },
                required: ['label', 'statement', 'sourceOrigin'],
              },
            },
            links: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  conclusionTitle: { type: Type.STRING },
                  conclusionExcerpt: { type: Type.STRING },
                  pageId: { type: Type.STRING },
                  pageNumber: { type: Type.INTEGER },
                  hypothesisLabel: { type: Type.STRING },
                  hypothesisStatement: { type: Type.STRING },
                  linkStatus: { type: Type.STRING },
                  logicalScore: { type: Type.INTEGER },
                  premiseConsistencyAnalysis: { type: Type.STRING },
                  logicalFlawOrGap: { type: Type.STRING },
                  academicRevisionSuggestion: { type: Type.STRING },
                  revisionRationale: { type: Type.STRING },
                },
                required: [
                  'conclusionTitle',
                  'conclusionExcerpt',
                  'pageId',
                  'pageNumber',
                  'hypothesisLabel',
                  'hypothesisStatement',
                  'linkStatus',
                  'logicalScore',
                  'premiseConsistencyAnalysis',
                  'logicalFlawOrGap',
                  'academicRevisionSuggestion',
                  'revisionRationale',
                ],
              },
            },
            unaddressedHypotheses: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  hypothesisLabel: { type: Type.STRING },
                  statement: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                },
                required: ['hypothesisLabel', 'statement', 'recommendation'],
              },
            },
          },
          required: [
            'overallLogicalCoherencePct',
            'methodologyVerdict',
            'extractedPremises',
            'links',
            'unaddressedHypotheses',
          ],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const pageLookupById = new Map(selectedPages.map((p) => [p.pageId, p]));
    const pageLookupByNum = new Map(selectedPages.map((p) => [p.pageNumber, p]));
    const validOrigins = new Set(['outline', 'intro_chapter', 'user_custom']);
    const validStatuses = new Set(['aligned', 'partial', 'weak_link', 'contradictory']);

    const extractedPremises = (Array.isArray(parsed.extractedPremises) ? parsed.extractedPremises : [])
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 6)
      .map((item, idx) => ({
        id: `premise-${idx + 1}`,
        label: String(item.label || `مقدمة ${idx + 1}`).trim(),
        statement: String(item.statement || '').trim(),
        sourceOrigin: validOrigins.has(String(item.sourceOrigin))
          ? String(item.sourceOrigin)
          : 'outline',
      }))
      .filter((p) => p.statement);

    const links = (Array.isArray(parsed.links) ? parsed.links : [])
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 8)
      .map((item, idx) => {
        const rawPageId = String(item.pageId || '').trim();
        const rawPageNum = Number(item.pageNumber);
        const matchedPage =
          pageLookupById.get(rawPageId) ||
          pageLookupByNum.get(rawPageNum) ||
          selectedPages[selectedPages.length - 1];
        const ch = matchedPage ? chapterMap.get(matchedPage.chapterId) : undefined;
        const scoreRaw = Number(item.logicalScore);

        return {
          id: `conclusion-link-${idx + 1}`,
          conclusionTitle: String(item.conclusionTitle || '').trim(),
          conclusionExcerpt: String(item.conclusionExcerpt || '').trim(),
          hypothesisLabel: String(item.hypothesisLabel || 'الفرضية الأساسية').trim(),
          hypothesisStatement: String(item.hypothesisStatement || '').trim(),
          chapterId: matchedPage?.chapterId || ch?.id || '',
          chapterOrder: ch?.orderIndex || 1,
          chapterTitle: ch?.title || 'الفصل الرئيسي',
          pageId: matchedPage?.pageId || rawPageId,
          pageNumber: matchedPage?.pageNumber || (Number.isFinite(rawPageNum) ? rawPageNum : 1),
          linkStatus: validStatuses.has(String(item.linkStatus))
            ? String(item.linkStatus)
            : 'partial',
          logicalScore: Number.isFinite(scoreRaw) ? Math.max(0, Math.min(100, Math.round(scoreRaw))) : 70,
          premiseConsistencyAnalysis: String(item.premiseConsistencyAnalysis || '').trim(),
          logicalFlawOrGap: String(item.logicalFlawOrGap || '').trim(),
          academicRevisionSuggestion: String(item.academicRevisionSuggestion || '').trim(),
          revisionRationale: String(item.revisionRationale || '').trim(),
        };
      })
      .filter((l) => l.conclusionTitle && l.academicRevisionSuggestion);

    const unaddressedHypotheses = (
      Array.isArray(parsed.unaddressedHypotheses) ? parsed.unaddressedHypotheses : []
    )
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 5)
      .map((item) => ({
        hypothesisLabel: String(item.hypothesisLabel || 'فرضية').trim(),
        statement: String(item.statement || '').trim(),
        recommendation: String(item.recommendation || '').trim(),
      }))
      .filter((u) => u.statement);

    const overallRaw = Number(parsed.overallLogicalCoherencePct);
    const overallLogicalCoherencePct = Number.isFinite(overallRaw)
      ? Math.max(0, Math.min(100, Math.round(overallRaw)))
      : 78;

    res.json({
      overallLogicalCoherencePct,
      methodologyVerdict: String(parsed.methodologyVerdict || '').trim(),
      extractedPremises,
      links,
      unaddressedHypotheses,
      analyzedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

async function fetchSemanticScholar(query: string, limit = 6): Promise<IndexedWorkRecord[]> {
  try {
    const cleanQ = query.trim().slice(0, 120);
    if (!cleanQ) return [];
    const fields = 'paperId,title,authors,year,venue,abstract,citationCount,externalIds,url,openAccessPdf';
    const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(
      cleanQ
    )}&limit=${limit}&fields=${fields}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'mishkat-academic-researcher/1.0' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<Record<string, unknown>> };
    return (data.data || [])
      .map((item): IndexedWorkRecord | null => {
        const title = String(item.title || '').trim();
        if (!title) return null;
        const authorList = (item.authors as Array<{ name?: string }>) || [];
        const authors = authorList.map((a) => a.name).filter(Boolean).join('، ') || 'غير محدد';
        const ext = (item.externalIds as Record<string, string>) || {};
        const doiOrUrl = ext.DOI
          ? `https://doi.org/${ext.DOI}`
          : String((item.openAccessPdf as { url?: string })?.url || item.url || '');
        const venue = String(item.venue || 'Semantic Scholar Peer-Reviewed').trim();
        const lang = detectTextLanguageServer(title, authors);
        const { isEgyptianScholar, scholarAffiliation } = detectEgyptianAffiliation(
          `${title} ${authors} ${venue}`,
          [],
          doiOrUrl
        );
        return {
          id: String(item.paperId || Math.random()),
          title,
          authors,
          year: String(item.year || ''),
          publicationPlace: isEgyptianScholar
            ? 'القاهرة - مصر'
            : lang === 'ar'
              ? 'العالم العربي'
              : 'International',
          sourceRegion: isEgyptianScholar
            ? 'مصر'
            : lang === 'ar'
              ? 'العالم العربي'
              : 'دولي',
          publisherOrJournal: venue,
          databaseProvider: 'Semantic Scholar',
          doiOrUrl,
          abstractText: String(item.abstract || '').slice(0, 1200),
          citationCount: typeof item.citationCount === 'number' ? item.citationCount : undefined,
          credibilityLevel: 'peer_reviewed',
          language: lang,
          isEgyptianScholar,
          scholarAffiliation,
          verificationBadge: doiOrUrl.includes('doi.org/') ? 'verified_doi' : 'verified_index',
        };
      })
      .filter((x): x is IndexedWorkRecord => x !== null);
  } catch {
    return [];
  }
}

// 13d. Academic Recommender Engine: Analyze Chapter Content + Conclusions Analyzer Knowledge Gaps & Retrieve Verified Sources
app.post('/api/manuscript/academic-recommender', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      documentType = 'book',
      chapter,
      chapterPages = [],
      existingSourcesTitles = [],
      conclusionsGaps = [],
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      documentType?: string;
      chapter?: {
        id: string;
        orderIndex: number;
        title: string;
        objective?: string;
      };
      chapterPages?: Array<{
        pageNumber: number;
        sectionTitle?: string;
        content: string;
        footnotesCount?: number;
      }>;
      existingSourcesTitles?: string[];
      conclusionsGaps?: Array<{
        title: string;
        description: string;
        relatedHypothesis?: string;
        severity?: 'high' | 'moderate';
      }>;
    };

    if (!chapter || !chapter.title?.trim()) {
      res.status(400).json({ error: 'يرجى تحديد الفصل المستهدف لتوصية المصادر الأكاديمية.' });
      return;
    }

    const compiledPagesText = (chapterPages || [])
      .slice(0, 24)
      .map((pg, idx) => {
        const body = String(pg.content || '').trim();
        if (!body) return '';
        return `--- ص ${pg.pageNumber || idx + 1}: ${pg.sectionTitle || 'متن رئيسي'} [حواشٍ: ${
          pg.footnotesCount ?? 0
        }] ---\n${body.slice(0, 900)}`;
      })
      .filter(Boolean)
      .join('\n\n');

    if (compiledPagesText.trim().length < 20) {
      res.status(400).json({
        error: 'محتوى الفصل الحالي غير كافٍ بعد لتحليل الفجوات المعرفية واقتراح مصادر إضافية.',
      });
      return;
    }

    const ai = getGeminiClient();
    const conclusionsGapsText =
      Array.isArray(conclusionsGaps) && conclusionsGaps.length > 0
        ? conclusionsGaps
            .slice(0, 8)
            .map(
              (g, i) =>
                `${i + 1}. [${g.severity === 'high' ? 'أولوية قصوى' : 'متوسطة'}] ${g.title}: ${
                  g.description
                }${g.relatedHypothesis ? ` (الفرضية: ${g.relatedHypothesis})` : ''}`
            )
            .join('\n')
        : 'لا توجد فجوات مستوردة بعد من محلل الاستنتاجات؛ ركّز على الفجوات المعرفية والاستدلالية في نص الفصل نفسه.';

    // Step 1: Identify targeted knowledge gaps + bilingual academic search queries
    const gapPrompt = `أنت خبير استرجاع معلومات أكاديمية ومحكّم علمي. مهمتك تحليل محتوى الفصل الحالي والفجوات التي رصدها «محلل الاستنتاجات» لاستخراج 2 إلى 4 فجوات معرفية تحتاج إلى إسناد ببليوغرافي من قواعد البيانات المحكّمة.

بيانات المشروع:
- العنوان: "${projectTitle}"${subtitle ? ` — (${subtitle})` : ''}
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType}

الفصل الحالي قيد التحليل:
- الفصل ${chapter.orderIndex}: "${chapter.title}"
- الهدف المخطط: "${chapter.objective || 'تغطية محاور الفصل وتوثيقها علمياً'}"

الفجوات المرصودة في «محلل الاستنتاجات» (إن وُجدت):
${conclusionsGapsText}

نصوص الفصل الحالي:
${compiledPagesText.slice(0, 14000)}

المطلوب إرجاعه في JSON:
- chapterFocusSummary: خلاصة مركزة (جملتان) لمحور الفصل الحالي ومدى حاجته لإثراء المصادر.
- detectedGaps: مصفوفة من 2 إلى 4 فجوات معرفية محددة، لكل فجوة:
  * id: معرف مثل "gap-1"
  * title: عنوان واضح ومحدد للفجوة المعرفية
  * description: شرح دقيق لما ينقص هذا الموضع من أدلة أو دراسات مقارنة أو تأصيل نظري
  * origin: "conclusions_analyzer" إذا كانت مستمدة أو مرتبطة بفجوات محلل الاستنتاجات، أو "chapter_diagnosis" إذا كانت مرصودة من نص الفصل مباشرة
  * severity: "high" أو "moderate"
  * relatedHypothesis: اسم/ملخص الفرضية المرتبطة إن وجدت
  * searchQueryAr: استعلام بحث علمي مركز بالعربية (2 إلى 5 كلمات) مناسب لقواعد البيانات العربية وGoogle Scholar
  * searchQueryEn: استعلام بحث علمي مركز بالإنجليزية (3 إلى 6 كلمات) مناسب لـ OpenAlex وCrossref وDOAJ وSemantic Scholar وGoogle Scholar.`;

    const gapRes = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: gapPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            chapterFocusSummary: { type: Type.STRING },
            detectedGaps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  origin: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  relatedHypothesis: { type: Type.STRING },
                  searchQueryAr: { type: Type.STRING },
                  searchQueryEn: { type: Type.STRING },
                },
                required: [
                  'id',
                  'title',
                  'description',
                  'origin',
                  'severity',
                  'searchQueryAr',
                  'searchQueryEn',
                ],
              },
            },
          },
          required: ['chapterFocusSummary', 'detectedGaps'],
        },
      },
    });

    const parsedGaps = safeParseJson<{
      chapterFocusSummary?: string;
      detectedGaps?: Array<Record<string, unknown>>;
    }>(gapRes.text, {});

    const detectedGaps = (Array.isArray(parsedGaps.detectedGaps) ? parsedGaps.detectedGaps : [])
      .slice(0, 4)
      .map((g, idx) => {
        const searchQueryAr = String(g.searchQueryAr || field || chapter.title).trim().slice(0, 120);
        const searchQueryEn = String(g.searchQueryEn || projectTitle || field || 'academic research')
          .trim()
          .slice(0, 120);
        return {
          id: String(g.id || `gap-${idx + 1}`),
          title: String(g.title || `فجوة معرفية ${idx + 1}`).trim(),
          description: String(g.description || '').trim(),
          origin:
            g.origin === 'conclusions_analyzer'
              ? ('conclusions_analyzer' as const)
              : ('chapter_diagnosis' as const),
          severity: g.severity === 'high' ? ('high' as const) : ('moderate' as const),
          relatedHypothesis: g.relatedHypothesis ? String(g.relatedHypothesis).trim() : undefined,
          searchQueryAr,
          searchQueryEn,
          googleScholarUrl: `https://scholar.google.com/scholar?q=${encodeURIComponent(
            searchQueryEn || searchQueryAr
          )}`,
        };
      })
      .filter((g) => g.title && g.description);

    if (detectedGaps.length === 0) {
      res.json({
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        chapterFocusSummary: String(parsedGaps.chapterFocusSummary || chapter.objective || chapter.title),
        detectedGaps: [],
        recommendations: [],
        databasesQueried: ['OpenAlex', 'Crossref DOI', 'DOAJ', 'Semantic Scholar', 'Google Scholar'],
        analyzedAt: new Date().toISOString(),
      });
      return;
    }

    // Step 2: Query real verified scholarly databases in parallel for all detected gaps
    const existingTitleSet = new Set(
      (existingSourcesTitles || []).map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
    );

    const queryBatches = await Promise.all(
      detectedGaps.map(async (gap) => {
        const [oaAr, oaEg, oaEn, crWorks, doajWorks, s2Works] = await Promise.all([
          fetchOpenAlex(gap.searchQueryAr, { langFilter: 'ar', perPage: 5 }),
          fetchOpenAlex(gap.searchQueryAr, { countryFilter: 'EG', perPage: 4 }),
          fetchOpenAlex(gap.searchQueryEn, { langFilter: 'en', perPage: 6 }),
          fetchCrossref(gap.searchQueryEn, 6),
          fetchDoaj(gap.searchQueryEn, 5),
          fetchSemanticScholar(gap.searchQueryEn, 5),
        ]);
        const combined = [...oaEg, ...oaAr, ...oaEn, ...crWorks, ...doajWorks, ...s2Works];
        return combined.map((w) => ({ gapId: gap.id, work: w }));
      })
    );

    // Deduplicate candidate works across databases & exclude sources already in project
    const candidateList: Array<{
      candIndex: number;
      gapId: string;
      work: IndexedWorkRecord;
    }> = [];
    const seenTitleLower = new Set<string>();

    for (const batch of queryBatches) {
      for (const item of batch) {
        const tLow = item.work.title.trim().toLowerCase();
        if (!tLow || tLow.length < 6) continue;
        if (FAKE_DOI_OR_PLACEHOLDER_REGEX.test(item.work.title)) continue;
        if (existingTitleSet.has(tLow) || seenTitleLower.has(tLow)) continue;
        seenTitleLower.add(tLow);
        candidateList.push({
          candIndex: candidateList.length,
          gapId: item.gapId,
          work: item.work,
        });
        if (candidateList.length >= 28) break;
      }
      if (candidateList.length >= 28) break;
    }

    if (candidateList.length === 0) {
      res.json({
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        chapterFocusSummary: String(parsedGaps.chapterFocusSummary || ''),
        detectedGaps,
        recommendations: [],
        databasesQueried: ['OpenAlex', 'Crossref DOI', 'DOAJ', 'Semantic Scholar', 'Google Scholar'],
        analyzedAt: new Date().toISOString(),
      });
      return;
    }

    // Step 3: Ask Gemini to rank strictly among retrieved candidate indices [C0..Cn] and explain gap alignment
    const rankPrompt = `أنت مستشار بحث أكاديمي. أمامك قائمة حقيقية من الأوراق والدراسات المسترجعة من قواعد البيانات الموثوقة (OpenAlex / Crossref / DOAJ / Semantic Scholar).
اختر أفضل 6 إلى 9 مراجع فقط من القائمة المرقمة أدناه [C0..C${candidateList.length - 1}] بحيث تُغطي الفجوات المعرفية المحددة بأعلى دقة ممكنة، ولا تخترع أي مرجع من خارج القائمة.

الفجوات المعرفية المستهدفة:
${detectedGaps.map((g) => `- [${g.id}] ${g.title}: ${g.description}`).join('\n')}

قائمة المراجع الحقيقية المسترجعة:
${candidateList
  .map(
    (c) =>
      `[C${c.candIndex}] (مرشح لـ ${c.gapId}) العنوان: ${c.work.title} | المؤلفون: ${
        c.work.authors
      } | السنة: ${c.work.year || 'د.ت'} | القاعدة: ${c.work.databaseProvider} | الملخص: ${(
        c.work.abstractText || c.work.publisherOrJournal
      ).slice(0, 220)}`
  )
  .join('\n')}`;

    const rankRes = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: rankPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            selections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  candIndex: { type: Type.INTEGER },
                  gapId: { type: Type.STRING },
                  relevanceScore: { type: Type.INTEGER },
                  whyRelevantArabic: { type: Type.STRING },
                  suggestedIntegrationNote: { type: Type.STRING },
                },
                required: [
                  'candIndex',
                  'gapId',
                  'relevanceScore',
                  'whyRelevantArabic',
                  'suggestedIntegrationNote',
                ],
              },
            },
          },
          required: ['selections'],
        },
      },
    });

    const parsedRank = safeParseJson<{
      selections?: Array<Record<string, unknown>>;
    }>(rankRes.text, {});

    const gapTitleById = new Map(detectedGaps.map((g) => [g.id, g.title]));
    const selectedIndices = new Set<number>();
    const recommendations: Array<Record<string, unknown>> = [];

    for (const sel of Array.isArray(parsedRank.selections) ? parsedRank.selections : []) {
      const idx = Number(sel.candIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= candidateList.length) continue;
      if (selectedIndices.has(idx)) continue;
      selectedIndices.add(idx);

      const item = candidateList[idx];
      const chosenGapId = gapTitleById.has(String(sel.gapId)) ? String(sel.gapId) : item.gapId;
      const scoreRaw = Number(sel.relevanceScore);
      const w = item.work;

      recommendations.push({
        id: `rec-${idx}-${w.id}`,
        gapId: chosenGapId,
        gapTitle: gapTitleById.get(chosenGapId) || detectedGaps[0].title,
        title: w.title,
        authors: w.authors,
        year: w.year || 'د.ت',
        publicationPlace: w.publicationPlace || (w.language === 'ar' ? 'العالم العربي' : 'International'),
        publisherOrJournal: w.publisherOrJournal || w.databaseProvider,
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl,
        googleScholarLookupUrl: `https://scholar.google.com/scholar?q=${encodeURIComponent(w.title)}`,
        abstractText: w.abstractText || '',
        language: w.language,
        citationCount: w.citationCount,
        credibilityLevel: w.credibilityLevel || 'peer_reviewed',
        relevanceScore: Number.isFinite(scoreRaw)
          ? Math.max(40, Math.min(100, Math.round(scoreRaw)))
          : 82,
        whyRelevantArabic: String(sel.whyRelevantArabic || '').trim(),
        suggestedIntegrationNote: String(sel.suggestedIntegrationNote || '').trim(),
      });
    }

    // Ensure at least top retrieved works are returned if Gemini selections returned empty
    if (recommendations.length === 0) {
      for (const item of candidateList.slice(0, 6)) {
        const w = item.work;
        recommendations.push({
          id: `rec-${item.candIndex}-${w.id}`,
          gapId: item.gapId,
          gapTitle: gapTitleById.get(item.gapId) || detectedGaps[0].title,
          title: w.title,
          authors: w.authors,
          year: w.year || 'د.ت',
          publicationPlace: w.publicationPlace || (w.language === 'ar' ? 'العالم العربي' : 'International'),
          publisherOrJournal: w.publisherOrJournal || w.databaseProvider,
          databaseProvider: w.databaseProvider,
          doiOrUrl: w.doiOrUrl,
          googleScholarLookupUrl: `https://scholar.google.com/scholar?q=${encodeURIComponent(w.title)}`,
          abstractText: w.abstractText || '',
          language: w.language,
          citationCount: w.citationCount,
          credibilityLevel: w.credibilityLevel || 'peer_reviewed',
          relevanceScore: 78,
          whyRelevantArabic: `دراسة محكّمة مسترجعة من ${w.databaseProvider} ذات صلة مباشرة بمحور الفجوة المعرفية المحددة في هذا الفصل.`,
          suggestedIntegrationNote: `أضف هذا المرجع إلى قائمة المصادر لدعم الأدلة العلمية في الفصل ${chapter.orderIndex}.`,
        });
      }
    }

    res.json({
      chapterId: chapter.id,
      chapterOrder: chapter.orderIndex,
      chapterTitle: chapter.title,
      chapterFocusSummary: String(parsedGaps.chapterFocusSummary || ''),
      detectedGaps,
      recommendations,
      databasesQueried: ['OpenAlex', 'Crossref DOI', 'DOAJ', 'Semantic Scholar', 'Google Scholar'],
      analyzedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 13e. Academic Research Assistant Engine: Audit Completed Chapter Content, Detect Research Gaps & Link Federated Sources to User DB
app.post('/api/manuscript/academic-assistant-engine', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      citationStyle = 'apa7',
      documentType = 'book',
      chapter,
      chapterPages = [],
      existingSourcesTitles = [],
      preferredRepositories = ['database', 'university', 'library', 'heritage'],
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      citationStyle?: string;
      documentType?: string;
      chapter?: {
        id: string;
        orderIndex: number;
        title: string;
        objective?: string;
        status?: string;
      };
      chapterPages?: Array<{
        pageId: string;
        pageNumber: number;
        sectionTitle?: string;
        content: string;
        footnotesCount?: number;
      }>;
      existingSourcesTitles?: string[];
      preferredRepositories?: RepositoryKindServer[];
    };

    if (!chapter || !chapter.title?.trim()) {
      res.status(400).json({ error: 'يرجى تحديد الفصل المكتمل المستهدف لفحصه في محرك مساعد البحث الأكاديمي.' });
      return;
    }

    const validPages = (chapterPages || []).filter((pg) => String(pg.content || '').trim().length >= 15);
    if (validPages.length === 0) {
      res.status(400).json({
        error: 'الفصل المحدد لا يحتوي على صفحات محررة كافية بعد لفحص الفجوات البحثية واقتراح المصادر.',
      });
      return;
    }

    const totalFootnotes = validPages.reduce((sum, pg) => sum + (pg.footnotesCount || 0), 0);
    const compiledPages = validPages
      .slice(0, 26)
      .map(
        (pg) =>
          `[pageId=${pg.pageId} | ص ${pg.pageNumber} | عنوان=${pg.sectionTitle || 'متن رئيسي'} | حواشٍ=${
            pg.footnotesCount ?? 0
          }]\n${String(pg.content || '').trim().slice(0, 850)}`
      )
      .join('\n\n---\n\n');

    const ai = getGeminiClient();

    // Step 1: Deep content audit of completed chapter to detect content-based research gaps anchored to exact pages
    const inspectPrompt = `أنت محكّم أكاديمي وخبير ببليوغرافي دولي تعمل وفق القواعد الأكاديمية والعلمية العالمية المعتمدة فقط.
مهمتك فحص محتوى الفصل المكتمل أدناه لاكتشاف 2 إلى 4 فجوات بحثية حقيقية نابعة من مضمون الفصل نفسه، وتحديد الموضع الدقيق لكل فجوة (pageId و pageNumber ومقتطف نصي من الصفحة)، وصياغة استعلامات بحث دقيقة للبحث في القواعد العالمية ومستودعات الجامعات والمكتبات والتراث.

${GLOBAL_ACADEMIC_WRITING_RULES}

بيانات المشروع:
- العنوان: "${projectTitle}"${subtitle ? ` — (${subtitle})` : ''}
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType} | نمط التوثيق: ${citationStyle}
- الفصل ${chapter.orderIndex}: "${chapter.title}" (الهدف: ${chapter.objective || 'غير محدد'})
- إجمالي الصفحات المحررة: ${validPages.length} | إجمالي الحواشي الحالية: ${totalFootnotes}

محتوى صفحات الفصل:
${compiledPages.slice(0, 15000)}

المطلوب في JSON:
- chapterAssessment: تقييم أكاديمي رصين من جملتين إلى ثلاث جمل لمدى اكتمال الإسناد العلمي في هذا الفصل ونوع الأدلة التي يحتاجها.
- gaps: مصفوفة من 2 إلى 4 فجوات بحثية قائمة على محتوى الفصل، كل عنصر يحتوي:
  * id: مثل "agap-1"
  * title: عنوان واضح للفجوة البحثية
  * description: شرح أكاديمي لما ينقص هذه الفقرة/المبحث من إسناد علمي أو مقارنة دولية أو أصل تراثي أو دليل تجريبي
  * gapType: إحدى القيم ("citation_deficit" | "comparative_literature" | "methodological" | "heritage_origin" | "empirical_support")
  * targetPageId: القيمة الدقيقة لـ pageId من بيانات الصفحة أعلاه
  * targetPageNumber: رقم الصفحة الرقمي المطابق للـ pageId
  * chapterExcerpt: جملة قصيرة حرفية من تلك الصفحة توضح موضع الفجوة (40 إلى 140 حرفاً)
  * searchQueryAr: استعلام عربي مركز (2 إلى 5 كلمات) لاسترجاع المصادر العربية والتراثية
  * searchQueryEn: استعلام إنجليزي مركز (3 إلى 6 كلمات) لاسترجاع الأبحاث العالمية والجامعية`;

    const inspectRes = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: inspectPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            chapterAssessment: { type: Type.STRING },
            gaps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  gapType: { type: Type.STRING },
                  targetPageId: { type: Type.STRING },
                  targetPageNumber: { type: Type.INTEGER },
                  chapterExcerpt: { type: Type.STRING },
                  searchQueryAr: { type: Type.STRING },
                  searchQueryEn: { type: Type.STRING },
                },
                required: [
                  'id',
                  'title',
                  'description',
                  'gapType',
                  'targetPageId',
                  'targetPageNumber',
                  'chapterExcerpt',
                  'searchQueryAr',
                  'searchQueryEn',
                ],
              },
            },
          },
          required: ['chapterAssessment', 'gaps'],
        },
      },
    });

    const parsedInspect = safeParseJson<{
      chapterAssessment?: string;
      gaps?: Array<Record<string, unknown>>;
    }>(inspectRes.text, {});

    const pageIdMap = new Map(validPages.map((p) => [p.pageId, p]));
    const fallbackPage = validPages[0];

    const validGapTypes = new Set([
      'citation_deficit',
      'comparative_literature',
      'methodological',
      'heritage_origin',
      'empirical_support',
    ]);

    const detectedGaps = (Array.isArray(parsedInspect.gaps) ? parsedInspect.gaps : [])
      .slice(0, 4)
      .map((g, idx) => {
        const rawPageId = String(g.targetPageId || '');
        const matchedPg = pageIdMap.get(rawPageId) || fallbackPage;
        const rawGapType = String(g.gapType || 'citation_deficit');
        const gapType = validGapTypes.has(rawGapType) ? rawGapType : 'citation_deficit';
        const searchQueryAr = String(g.searchQueryAr || field || chapter.title).trim().slice(0, 120);
        const searchQueryEn = String(g.searchQueryEn || projectTitle || field || 'academic research')
          .trim()
          .slice(0, 120);
        return {
          id: String(g.id || `agap-${idx + 1}`),
          title: String(g.title || `فجوة بحثية ${idx + 1}`).trim(),
          description: String(g.description || '').trim(),
          gapType: gapType as
            | 'citation_deficit'
            | 'comparative_literature'
            | 'methodological'
            | 'heritage_origin'
            | 'empirical_support',
          targetPageId: matchedPg.pageId,
          targetPageNumber: Number(g.targetPageNumber) || matchedPg.pageNumber,
          chapterExcerpt: String(g.chapterExcerpt || matchedPg.content.slice(0, 110)).trim().slice(0, 200),
          searchQueryAr,
          searchQueryEn,
        };
      })
      .filter((g) => g.title && g.description);

    const repositoriesQueried = [
      'OpenAlex',
      'Crossref DOI',
      'DOAJ',
      'Semantic Scholar',
      'PubMed / Europe PMC',
      'arXiv',
      'مستودعات الجامعات العالمية والعربية',
      'Open Library / WorldCat',
      'أرشيف التراث والمخطوطات',
      'Google Scholar',
    ];

    if (detectedGaps.length === 0) {
      res.json({
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        draftedPagesCount: validPages.length,
        footnotesCount: totalFootnotes,
        chapterAssessment:
          String(parsedInspect.chapterAssessment || '').trim() ||
          'الفصل مستوفٍ لمقوماته المنهجية ولا توجد فجوات حرجة غير مغطاة.',
        gaps: [],
        proposedSources: [],
        repositoriesQueried,
        scannedAt: new Date().toISOString(),
      });
      return;
    }

    // Step 2: Query ALL federated global databases, university repositories, libraries & heritage archives in parallel
    const repoSet = new Set(preferredRepositories);
    const wantDb = repoSet.size === 0 || repoSet.has('database');
    const wantUniv = repoSet.size === 0 || repoSet.has('university');
    const wantLib = repoSet.size === 0 || repoSet.has('library');
    const wantHeritage = repoSet.size === 0 || repoSet.has('heritage');

    const existingTitleSet = new Set(
      (existingSourcesTitles || []).map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
    );

    const queryBatches = await Promise.all(
      detectedGaps.map(async (gap) => {
        const [
          oaAr,
          oaEg,
          oaEn,
          crWorks,
          doajWorks,
          s2Works,
          epmcWorks,
          arxivWorks,
          univWorks,
          libWorks,
          heritageWorks,
        ] = await Promise.all([
          wantDb ? fetchOpenAlex(gap.searchQueryAr, { langFilter: 'ar', perPage: 4 }) : Promise.resolve([]),
          wantDb ? fetchOpenAlex(gap.searchQueryAr, { countryFilter: 'EG', perPage: 3 }) : Promise.resolve([]),
          wantDb ? fetchOpenAlex(gap.searchQueryEn, { langFilter: 'en', perPage: 5 }) : Promise.resolve([]),
          wantDb ? fetchCrossref(gap.searchQueryEn, 5) : Promise.resolve([]),
          wantDb ? fetchDoaj(gap.searchQueryEn, 4) : Promise.resolve([]),
          wantDb ? fetchSemanticScholar(gap.searchQueryEn, 4) : Promise.resolve([]),
          wantDb ? fetchEuropePmc(gap.searchQueryEn, 3) : Promise.resolve([]),
          wantDb && gap.gapType !== 'heritage_origin'
            ? fetchArxiv(gap.searchQueryEn, 3)
            : Promise.resolve([]),
          wantUniv ? fetchUniversityRepositories(gap.searchQueryEn, 4) : Promise.resolve([]),
          wantLib ? fetchOpenLibrary(gap.searchQueryEn, 4) : Promise.resolve([]),
          wantHeritage || gap.gapType === 'heritage_origin'
            ? fetchArchiveHeritage(gap.searchQueryAr, 4)
            : Promise.resolve([]),
        ]);

        const combined = [
          ...oaEg,
          ...oaAr,
          ...heritageWorks,
          ...univWorks,
          ...libWorks,
          ...oaEn,
          ...crWorks,
          ...doajWorks,
          ...s2Works,
          ...epmcWorks,
          ...arxivWorks,
        ];
        return combined.map((w) => ({
          gapId: gap.id,
          work: { ...w, repositoryKind: inferRepositoryKind(w) },
        }));
      })
    );

    const candidateList: Array<{
      candIndex: number;
      gapId: string;
      work: IndexedWorkRecord & { repositoryKind: RepositoryKindServer };
    }> = [];
    const seenTitleLower = new Set<string>();

    for (const batch of queryBatches) {
      for (const item of batch) {
        const tLow = item.work.title.trim().toLowerCase();
        if (!tLow || tLow.length < 6) continue;
        if (FAKE_DOI_OR_PLACEHOLDER_REGEX.test(item.work.title)) continue;
        if (existingTitleSet.has(tLow) || seenTitleLower.has(tLow)) continue;
        seenTitleLower.add(tLow);
        candidateList.push({
          candIndex: candidateList.length,
          gapId: item.gapId,
          work: item.work,
        });
        if (candidateList.length >= 36) break;
      }
      if (candidateList.length >= 36) break;
    }

    if (candidateList.length === 0) {
      res.json({
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        draftedPagesCount: validPages.length,
        footnotesCount: totalFootnotes,
        chapterAssessment: String(parsedInspect.chapterAssessment || ''),
        gaps: detectedGaps,
        proposedSources: [],
        repositoriesQueried,
        scannedAt: new Date().toISOString(),
      });
      return;
    }

    // Step 3: Select and rank strictly from retrieved real candidates [C0..Cn] under Global Academic Rules
    const rankPrompt = `أنت مستشار بحث أكاديمي تلتزم حصراً بالقواعد الأكاديمية والعلمية العالمية المعتمدة:
${GLOBAL_ACADEMIC_WRITING_RULES}

اختر أفضل 6 إلى 10 مصادر حقيقية فقط من القائمة المرقمة أدناه [C0..C${candidateList.length - 1}] بحيث تُكمّل الفجوات البحثية المرصودة في الفصل، مع الحفاظ قدر الإمكان على التنوع بين قواعد البيانات المحكّمة ومستودعات الجامعات والمكتبات والمصادر التراثية.
تحذير صارم: لا تخترع أي مصدر أو مؤلف أو DOI من خارج القائمة المرقمة!

الفجوات البحثية في الفصل:
${detectedGaps.map((g) => `- [${g.id} | ص ${g.targetPageNumber}] ${g.title}: ${g.description}`).join('\n')}

قائمة المصادر الحقيقية المسترجعة:
${candidateList
  .map(
    (c) =>
      `[C${c.candIndex}] (فئة=${c.work.repositoryKind} | مرشح لـ ${c.gapId}) العنوان: ${c.work.title} | المؤلفون: ${
        c.work.authors
      } | السنة: ${c.work.year || 'د.ت'} | الجهة/القاعدة: ${c.work.databaseProvider} | الملخص: ${(
        c.work.abstractText || c.work.publisherOrJournal
      ).slice(0, 200)}`
  )
  .join('\n')}`;

    const rankRes = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: rankPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            selections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  candIndex: { type: Type.INTEGER },
                  gapId: { type: Type.STRING },
                  relevanceScore: { type: Type.INTEGER },
                  gapCompletionRationale: { type: Type.STRING },
                  suggestedFootnoteContext: { type: Type.STRING },
                },
                required: [
                  'candIndex',
                  'gapId',
                  'relevanceScore',
                  'gapCompletionRationale',
                  'suggestedFootnoteContext',
                ],
              },
            },
          },
          required: ['selections'],
        },
      },
    });

    const parsedRank = safeParseJson<{ selections?: Array<Record<string, unknown>> }>(rankRes.text, {});
    const gapById = new Map(detectedGaps.map((g) => [g.id, g]));
    const chosenCandIndices = new Set<number>();
    const proposedSources: Array<Record<string, unknown>> = [];

    for (const sel of Array.isArray(parsedRank.selections) ? parsedRank.selections : []) {
      const idx = Number(sel.candIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= candidateList.length) continue;
      if (chosenCandIndices.has(idx)) continue;
      chosenCandIndices.add(idx);

      const cand = candidateList[idx];
      const gapObj = gapById.get(String(sel.gapId || '')) || gapById.get(cand.gapId) || detectedGaps[0];
      const w = cand.work;
      const scoreRaw = Number(sel.relevanceScore);

      proposedSources.push({
        id: `asst-${idx}-${w.id}`,
        gapId: gapObj.id,
        gapTitle: gapObj.title,
        targetPageId: gapObj.targetPageId,
        targetPageNumber: gapObj.targetPageNumber,
        title: w.title,
        authors: w.authors,
        year: w.year || 'د.ت',
        publicationPlace: w.publicationPlace || (w.language === 'ar' ? 'العالم العربي' : 'International'),
        publisherOrJournal: w.publisherOrJournal || w.databaseProvider,
        databaseProvider: w.databaseProvider,
        repositoryKind: w.repositoryKind,
        doiOrUrl: w.doiOrUrl,
        googleScholarUrl: `https://scholar.google.com/scholar?q=${encodeURIComponent(w.title)}`,
        abstractText: w.abstractText || '',
        language: w.language,
        citationCount: w.citationCount,
        credibilityLevel: w.credibilityLevel || 'peer_reviewed',
        relevanceScore: Number.isFinite(scoreRaw)
          ? Math.max(45, Math.min(100, Math.round(scoreRaw)))
          : 84,
        gapCompletionRationale: String(sel.gapCompletionRationale || '').trim(),
        suggestedFootnoteContext: String(sel.suggestedFootnoteContext || '').trim(),
      });
    }

    if (proposedSources.length === 0) {
      for (const cand of candidateList.slice(0, 6)) {
        const w = cand.work;
        const gapObj = gapById.get(cand.gapId) || detectedGaps[0];
        proposedSources.push({
          id: `asst-${cand.candIndex}-${w.id}`,
          gapId: gapObj.id,
          gapTitle: gapObj.title,
          targetPageId: gapObj.targetPageId,
          targetPageNumber: gapObj.targetPageNumber,
          title: w.title,
          authors: w.authors,
          year: w.year || 'د.ت',
          publicationPlace: w.publicationPlace || (w.language === 'ar' ? 'العالم العربي' : 'International'),
          publisherOrJournal: w.publisherOrJournal || w.databaseProvider,
          databaseProvider: w.databaseProvider,
          repositoryKind: w.repositoryKind,
          doiOrUrl: w.doiOrUrl,
          googleScholarUrl: `https://scholar.google.com/scholar?q=${encodeURIComponent(w.title)}`,
          abstractText: w.abstractText || '',
          language: w.language,
          citationCount: w.citationCount,
          credibilityLevel: w.credibilityLevel || 'peer_reviewed',
          relevanceScore: 80,
          gapCompletionRationale: `مرجع موثق مسترجع من ${w.databaseProvider} يعالج فجوة «${gapObj.title}» في ص ${gapObj.targetPageNumber}.`,
          suggestedFootnoteContext: `يُقترح ربطه في حاشية ص ${gapObj.targetPageNumber} وفق معيار ${citationStyle.toUpperCase()}.`,
        });
      }
    }

    res.json({
      chapterId: chapter.id,
      chapterOrder: chapter.orderIndex,
      chapterTitle: chapter.title,
      draftedPagesCount: validPages.length,
      footnotesCount: totalFootnotes,
      chapterAssessment: String(parsedInspect.chapterAssessment || ''),
      gaps: detectedGaps,
      proposedSources,
      repositoriesQueried,
      scannedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

function extractUncitedCandidateExcerpts(
  pages: Array<{ pageId: string; pageNumber: number; sectionTitle?: string; content: string }>
) {
  const candidates: Array<{
    pageId: string;
    pageNumber: number;
    sectionTitle: string;
    targetExcerpt: string;
  }> = [];

  for (const pg of pages) {
    const raw = (pg.content || '').trim();
    if (!raw) continue;
    const sentences = raw
      .split(/(?<=[.!؟\n])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 38 && s.length <= 280);

    for (const s of sentences) {
      // Skip headings or sentences already containing footnote markers like (١) or (2)
      if (/^#{1,3}\s/.test(s)) continue;
      if (/\([٠-٩0-9]{1,3}\)|\[[0-9]{1,3}\]/.test(s)) continue;
      candidates.push({
        pageId: pg.pageId,
        pageNumber: pg.pageNumber,
        sectionTitle: pg.sectionTitle || `صفحة ${toArabicIndicDigits(pg.pageNumber)}`,
        targetExcerpt: s,
      });
      if (candidates.length >= 12) break;
    }
    if (candidates.length >= 12) break;
  }

  return candidates;
}

// 14. Smart Citation Scanner: Scans pages for uncited concepts/claims & suggests verified missing references
app.post('/api/manuscript/smart-cite-scan', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      citationStyle = 'arabic_academic',
      pages = [],
      existingSources = [],
      usedSourceTitlesElsewhere = [],
      egyptianProfessorsOnly = false,
      portalIds = ['ekb', 'sciencedirect', 'researchgate', 'google-scholar', 'consensus', 'scispace'],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      citationStyle?: string;
      usedSourceTitlesElsewhere?: string[];
      egyptianProfessorsOnly?: boolean;
      pages?: Array<{
        pageId: string;
        pageNumber: number;
        sectionTitle?: string;
        content: string;
        existingFootnotesCount?: number;
      }>;
      existingSources?: Array<{
        id: string;
        title: string;
        authors: string;
        publicationPlace?: string;
        publisherOrJournal?: string;
        year?: string;
        doiOrUrl?: string;
        language?: 'ar' | 'foreign';
        usageCount?: number;
        analyticalSummary?: string;
      }>;
      portalIds?: string[];
    };

    // Only scan pages that have text AND haven't reached the hard 3-reference per-page limit
    const eligiblePages = pages
      .filter((p) => (p.content || '').trim().length >= 25 && (p.existingFootnotesCount || 0) < 3)
      .slice(0, 6);

    if (eligiblePages.length === 0) {
      res.json({
        scannedPagesCount: pages.length,
        extractedConcepts: [],
        suggestions: [],
        cappedOutReason: 'جميع الصفحات المحددة استوفت الحد الأقصى للمراجع (٣ مراجع للصفحة الواحدة).',
      });
      return;
    }

    const ai = getGeminiClient();
    const deterministicCandidates = extractUncitedCandidateExcerpts(eligiblePages);

    // Step 1: Extract core scientific concepts & bilingual search keywords
    let extractedConcepts: string[] = [];
    let englishSearchQuery = '';
    let detectedClaims: Array<{
      pageId: string;
      conceptTitle: string;
      targetExcerpt: string;
      rationaleArabic: string;
    }> = [];

    const combinedPagesPrompt = eligiblePages
      .map(
        (p) =>
          `[PAGE_ID: ${p.pageId} | ص ${p.pageNumber} | حواشي حالية: ${p.existingFootnotesCount || 0}/3 | ${p.sectionTitle || ''}]\n${p.content.slice(0, 1800)}`
      )
      .join('\n\n---\n\n');

    try {
      const conceptRes = await callGeminiWithResilience(
        ai,
        {
          model: FALLBACK_MODEL,
          contents: `أنت محلل نصوص أكاديمي متخصص في التحقق من التوثيق المرجعي.
افحص الصفحات التالية من مشروع «${projectTitle || 'بحث علمي'}» (التخصص: «${field || 'الدراسات الأكاديمية'}»):
${combinedPagesPrompt}

المطلوب بدقة في JSON:
1. extractedConcepts: مصفوفة من 4 إلى 6 مفاهيم أو مصطلحات علمية رئيسية مطروحة في النص تحتاج لتأصيل أو توثيق مرجعي.
2. englishSearchQuery: استعلام بحثي علمي دقيق بالإنجليزية (4 إلى 7 كلمات) يمثل المفاهيم المحورية للبحث في قواعد OpenAlex وCrossref.
3. uncitedClaims: مصفوفة من 2 إلى 6 ادعاءات أو جمل علمية داخل النص تفتقر إلى علامة حاشية مثل (١) أو (٢):
   - pageId: المعرف الدقيق للصفحة كما ورد في [PAGE_ID: ...]
   - conceptTitle: اسم المفهوم العلمي المتصل بالجملة
   - targetExcerpt: الجملة الدقيقة أو المقطع الحرفي كما ورد في الصفحة
   - rationaleArabic: تعليل أكاديمي موجز يوضح سبب حاجة هذا الموضع لتوثيق مرجعي.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                extractedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                englishSearchQuery: { type: Type.STRING },
                uncitedClaims: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      pageId: { type: Type.STRING },
                      conceptTitle: { type: Type.STRING },
                      targetExcerpt: { type: Type.STRING },
                      rationaleArabic: { type: Type.STRING },
                    },
                    required: ['pageId', 'conceptTitle', 'targetExcerpt', 'rationaleArabic'],
                  },
                },
              },
              required: ['extractedConcepts', 'englishSearchQuery', 'uncitedClaims'],
            },
          },
        },
        { maxAttempts: 2 }
      );
      const conceptData = safeParseJson<{
        extractedConcepts?: string[];
        englishSearchQuery?: string;
        uncitedClaims?: typeof detectedClaims;
      }>(conceptRes.text, {});
      extractedConcepts = (conceptData.extractedConcepts || []).filter(Boolean).slice(0, 6);
      englishSearchQuery = (conceptData.englishSearchQuery || '').trim();
      detectedClaims = (conceptData.uncitedClaims || []).slice(0, 6);
    } catch (conceptErr) {
      if (!isRateLimitOrTransientError(conceptErr)) throw conceptErr;
    }

    if (extractedConcepts.length === 0) {
      extractedConcepts = [
        eligiblePages[0].sectionTitle || projectTitle || 'المفاهيم العلمية',
        field || 'الدراسات الأكاديمية',
      ].filter(Boolean);
    }
    if (detectedClaims.length === 0) {
      detectedClaims = deterministicCandidates.slice(0, 4).map((c) => ({
        pageId: c.pageId,
        conceptTitle: c.sectionTitle,
        targetExcerpt: c.targetExcerpt,
        rationaleArabic: 'طرح علمي أو تعميم معرفي في المتن يوصى بإسناده إلى مرجع محكم موثق.',
      }));
    }

    // Step 2: Query connected academic databases (OpenAlex multi-region + Egypt + DOAJ + Crossref)
    const arQuerySeed = `${extractedConcepts.slice(0, 3).join(' ')} ${field || ''}`.trim().slice(0, 120);
    const globalQuerySeed = (englishSearchQuery || `${projectTitle} ${field}`).trim().slice(0, 120);

    const [oaArabic, oaEgypt, oaRegionalAr, oaGlobal, crGlobal, doajWorks] = await Promise.all([
      fetchOpenAlex(arQuerySeed, { langFilter: 'ar', perPage: 6 }),
      fetchOpenAlex(arQuerySeed, { countryFilter: 'EG', perPage: egyptianProfessorsOnly ? 10 : 5 }),
      fetchOpenAlex(arQuerySeed, {
        langFilter: 'ar',
        countryFilter: 'SA|JO|AE|LB|MA|DZ|TN|SY|IQ|KW|QA',
        perPage: 6,
      }),
      fetchOpenAlex(globalQuerySeed, { perPage: 6 }),
      fetchCrossref(globalQuerySeed, 6),
      fetchDoaj(arQuerySeed, 6),
    ]);

    const usedElsewhereSet = new Set([
      ...usedSourceTitlesElsewhere.map((t) => t.trim().toLowerCase()),
      ...existingSources.filter((s) => (s.usageCount || 0) > 0).map((s) => s.title.trim().toLowerCase()),
    ]);

    const rawIndexed = egyptianProfessorsOnly
      ? [...oaEgypt, ...oaArabic, ...doajWorks, ...oaGlobal, ...crGlobal]
      : [...oaRegionalAr, ...oaArabic, ...doajWorks, ...oaEgypt, ...oaGlobal, ...crGlobal];
    const unsharedIndexed = rawIndexed.filter((w) => !usedElsewhereSet.has(w.title.trim().toLowerCase()));
    const indexedPool = balance6040Verified(unsharedIndexed, 12, egyptianProfessorsOnly);

    const chosenPortals = (portalIds.length > 0 ? portalIds : ['ekb', 'sciencedirect', 'researchgate', 'google-scholar'])
      .map((id) => PORTAL_DOMAIN_MAP[id] || id)
      .join('، ');

    const cacheKey = `smartscan:${portalIds.join(',')}:${egyptianProfessorsOnly ? 'eg1' : 'eg0'}:${arQuerySeed.slice(0, 40)}:${globalQuerySeed.slice(0, 40)}`;
    const cached = getCachedGrounding(cacheKey);
    let groundedText = cached?.text || '';
    let webLinks = cached?.webLinks || [];

    if (!cached) {
      try {
        const groundedRes = await callGeminiWithResilience(
          ai,
          {
            model: PRIMARY_MODEL,
            contents: `أنت أمين مراجع علمية وباحث أكاديمي.
بناءً على المفاهيم العلمية المستخلصة من المخطوط: (${extractedConcepts.join('، ')}) في تخصص "${field || 'البحث العلمي'}":
اقترح أفضل المراجع الأكاديمية الحقيقية المفقودة من هذه المواقع والقواعد:
${chosenPortals}
${egyptianProfessorsOnly ? 'أولوية قصوى: أبحاث الأساتذة والباحثين المصريين المتخصصين في الجامعات المصرية وبنك المعرفة المصري.' : 'نوّع المراجع العربية بين مختلف الدول ودور النشر وحافظ على نسبة 60% عربية و40% أجنبية.'}

استفد من السجلات المحكمة الحقيقية التالية:
${JSON.stringify(indexedPool.slice(0, 8), null, 2)}

يُمنع منعاً باتاً تكرار أو مشاركة هذه المراجع المستخدمة في صفحات أخرى:
${Array.from(usedElsewhereSet).slice(0, 20).map((t) => `- ${t}`).join('\n') || 'لا توجد'}

اذكر لكل مرجع حقيقي: المؤلفين الكاملين، العنوان الكامل، مكان النشر، دار النشر أو المجلة، السنة، قاعدة البيانات، والرابط الحقيقي أو DOI دون أي اختلاق.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }],
            },
          },
          { maxAttempts: 2 }
        );
        groundedText = groundedRes.text || '';
        const chunks = groundedRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        webLinks = chunks
          .map((c) => c.web)
          .filter((w): w is { uri?: string; title?: string } => Boolean(w?.uri))
          .slice(0, 8);
        if (groundedText) {
          setCachedGrounding(cacheKey, { text: groundedText, webLinks });
        }
      } catch (gErr) {
        if (indexedPool.length === 0 && !isRateLimitOrTransientError(gErr)) {
          throw gErr;
        }
      }
    }

    const pageById = new Map(eligiblePages.map((p) => [p.pageId, p]));
    // Only consider library sources with ZERO citations anywhere across the book
    const unusedLibrarySources = existingSources.filter(
      (s) => (s.usageCount || 0) === 0 && !usedElsewhereSet.has(s.title.trim().toLowerCase())
    );
    const libraryById = new Map(unusedLibrarySources.map((s) => [s.id, s]));
    const libraryByTitle = new Map(unusedLibrarySources.map((s) => [s.title.trim().toLowerCase(), s]));

    const { verifiedUrlSet, indexedByTitle } = buildVerifiedReferenceSets(indexedPool, webLinks);

    let suggestions: Array<Record<string, unknown>> = [];
    let usedFallbackIndex = false;

    try {
      const matchRes = await callGeminiWithResilience(
        ai,
        {
          model: FALLBACK_MODEL,
          contents: `طابق كل جملة غير موثقة بمرجع علمي حقيقي مختلف تماماً لكل صفحة (بدون تكرار نفس المرجع بين أي صفحتين، وبما لا يتجاوز 3 مراجع إجمالاً في الصفحة الواحدة) وفق نظام ${citationStyle}.

الجمل والمفاهيم المكتشفة في الصفحات:
${JSON.stringify(detectedClaims, null, 2)}

المراجع الموثقة من Google Search Grounding:
${groundedText.slice(0, 3200)}

روابط التحقق الميدانية الحقيقية:
${JSON.stringify(webLinks, null, 2)}

المراجع المفهرسة من OpenAlex و DOAJ و Crossref:
${JSON.stringify(indexedPool, null, 2)}

مراجع متاحة في خزانة المشروع (لم تُستخدم في أي صفحة أخرى بعد):
${JSON.stringify(unusedLibrarySources.slice(0, 8).map((s) => ({ id: s.id, title: s.title, authors: s.authors, year: s.year, publicationPlace: s.publicationPlace, publisherOrJournal: s.publisherOrJournal })), null, 2)}

قواعد صارمة:
- يُمنع اختلاق أي عنوان أو رابط غير موجود أعلاه.
- يُمنع اقتراح نفس المرجع لأكثر من صفحة واحدة.
أرجع مصفوفة JSON من 2 إلى 6 اقتراحات، كل عنصر يحتوي على: pageId، conceptTitle، targetExcerpt، rationaleArabic، relevanceScore (75-99)، وsuggestedSource.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pageId: { type: Type.STRING },
                  conceptTitle: { type: Type.STRING },
                  targetExcerpt: { type: Type.STRING },
                  rationaleArabic: { type: Type.STRING },
                  relevanceScore: { type: Type.NUMBER },
                  suggestedSource: {
                    type: Type.OBJECT,
                    properties: {
                      existingSourceId: { type: Type.STRING },
                      title: { type: Type.STRING },
                      authors: { type: Type.STRING },
                      publicationPlace: { type: Type.STRING },
                      publisherOrJournal: { type: Type.STRING },
                      year: { type: Type.STRING },
                      databaseProvider: { type: Type.STRING },
                      doiOrUrl: { type: Type.STRING },
                      language: { type: Type.STRING },
                      scholarAffiliation: { type: Type.STRING },
                      analyticalSummary: { type: Type.STRING },
                      pageRef: { type: Type.STRING },
                    },
                    required: [
                      'title',
                      'authors',
                      'publisherOrJournal',
                      'year',
                      'databaseProvider',
                      'doiOrUrl',
                      'language',
                      'analyticalSummary',
                    ],
                  },
                },
                required: [
                  'pageId',
                  'conceptTitle',
                  'targetExcerpt',
                  'rationaleArabic',
                  'relevanceScore',
                  'suggestedSource',
                ],
              },
            },
          },
        },
        { maxAttempts: 2 }
      );
      suggestions = safeParseJson<Array<Record<string, unknown>>>(matchRes.text, []);
    } catch (mErr) {
      if (isRateLimitOrTransientError(mErr)) {
        usedFallbackIndex = true;
      } else {
        throw mErr;
      }
    }

    // Enforce anti-hallucination + unique per-page assignment + page remaining capacity <= 3
    const assignedSourceTitles = new Set<string>(usedElsewhereSet);
    const pagePlannedCounts = new Map<string, number>(
      eligiblePages.map((p) => [p.pageId, p.existingFootnotesCount || 0])
    );

    const verifiedNormalized: Array<Record<string, unknown>> = [];

    for (const item of suggestions) {
      const rawSrc = (item.suggestedSource || {}) as Record<string, unknown>;
      const targetPg = pageById.get(String(item.pageId || '')) || eligiblePages[0];
      const currPgCount = pagePlannedCounts.get(targetPg.pageId) || 0;
      if (currPgCount >= 3) continue;

      const titleStr = String(rawSrc.title || '').trim();
      const key = titleStr.toLowerCase();
      if (!titleStr || assignedSourceTitles.has(key) || FAKE_DOI_OR_PLACEHOLDER_REGEX.test(titleStr)) continue;

      const libMatch =
        libraryById.get(String(rawSrc.existingSourceId || '')) || libraryByTitle.get(key);
      const indexedMatch = indexedByTitle.get(key);
      const rawUrl = String(rawSrc.doiOrUrl || '').trim();
      const urlOk = isUrlVerified(rawUrl, verifiedUrlSet, webLinks);

      if (!libMatch && !indexedMatch && !urlOk) continue;

      const finalTitle = libMatch?.title || indexedMatch?.title || titleStr;
      const finalPlace =
        libMatch?.publicationPlace || indexedMatch?.publicationPlace || String(rawSrc.publicationPlace || 'د.م');
      const finalPub =
        libMatch?.publisherOrJournal || indexedMatch?.publisherOrJournal || String(rawSrc.publisherOrJournal || 'مجلة علمية محكمة');
      const finalAuthors =
        libMatch?.authors || indexedMatch?.authors || String(rawSrc.authors || 'مؤلفون متعددون');
      const finalUrl = libMatch?.doiOrUrl || indexedMatch?.doiOrUrl || rawUrl;

      const egInfo = detectEgyptianAffiliation(
        `${finalTitle} ${finalAuthors} ${finalPlace} ${finalPub} ${String(rawSrc.scholarAffiliation || '')}`,
        indexedMatch?.isEgyptianScholar ? ['EG'] : [],
        finalUrl
      );
      const isEg = indexedMatch?.isEgyptianScholar || egInfo.isEgyptianScholar;
      if (egyptianProfessorsOnly && !isEg) continue;

      assignedSourceTitles.add(key);
      pagePlannedCounts.set(targetPg.pageId, currPgCount + 1);

      verifiedNormalized.push({
        id: `sc-${Date.now()}-${verifiedNormalized.length}`,
        pageId: targetPg.pageId,
        pageNumber: targetPg.pageNumber,
        sectionTitle: targetPg.sectionTitle || `صفحة ${toArabicIndicDigits(targetPg.pageNumber)}`,
        conceptTitle: String(item.conceptTitle || extractedConcepts[0] || 'مفهوم بحثي'),
        targetExcerpt: String(item.targetExcerpt || '').trim(),
        rationaleArabic: String(
          item.rationaleArabic || 'يُوصى بتوثيق هذه الفكرة العلمية بمرجع أكاديمي محكم.'
        ),
        relevanceScore:
          typeof item.relevanceScore === 'number'
            ? Math.max(70, Math.min(99, Math.round(item.relevanceScore)))
            : 88,
        suggestedSource: {
          existingSourceId: libMatch?.id || '',
          title: finalTitle,
          authors: finalAuthors,
          publicationPlace: finalPlace,
          publisherOrJournal: finalPub,
          year: String(libMatch?.year || indexedMatch?.year || rawSrc.year || 'د.ت'),
          databaseProvider:
            libMatch ? 'خزانة مراجع المشروع' : indexedMatch?.databaseProvider || String(rawSrc.databaseProvider || 'OpenAlex / EKB'),
          doiOrUrl: finalUrl,
          language:
            libMatch?.language ||
            indexedMatch?.language ||
            (rawSrc.language === 'ar' || rawSrc.language === 'foreign'
              ? rawSrc.language
              : detectTextLanguageServer(finalTitle, finalAuthors)),
          isEgyptianScholar: isEg,
          scholarAffiliation: indexedMatch?.scholarAffiliation || egInfo.scholarAffiliation || '',
          sourceRegion: finalPlace,
          verificationBadge: finalUrl.includes('doi.org/')
            ? 'verified_doi'
            : indexedMatch || libMatch
              ? 'verified_index'
              : 'grounded_web',
          analyticalSummary: String(
            rawSrc.analyticalSummary || indexedMatch?.abstractText || libMatch?.analyticalSummary || ''
          ),
          pageRef: String(rawSrc.pageRef || ''),
          formattedCitation: formatCanonicalFootnoteServer(
            {
              authors: finalAuthors,
              title: finalTitle,
              publicationPlace: finalPlace,
              publisherOrJournal: finalPub,
              year: String(libMatch?.year || indexedMatch?.year || rawSrc.year || 'د.ت'),
              doiOrUrl: finalUrl,
            },
            citationStyle,
            String(rawSrc.pageRef || '')
          ),
        },
      });
    }

    // Backfill deterministically from real unshared indexedPool if AI suggestions were filtered out
    if (verifiedNormalized.length === 0 && (indexedPool.length > 0 || unusedLibrarySources.length > 0)) {
      usedFallbackIndex = true;
      for (const claim of detectedClaims) {
        const targetPg = pageById.get(claim.pageId) || eligiblePages[0];
        const currPgCount = pagePlannedCounts.get(targetPg.pageId) || 0;
        if (currPgCount >= 3) continue;

        const nextIndexed = indexedPool.find(
          (w) => !assignedSourceTitles.has(w.title.trim().toLowerCase())
        );
        const nextLib = !nextIndexed
          ? unusedLibrarySources.find((s) => !assignedSourceTitles.has(s.title.trim().toLowerCase()))
          : undefined;

        if (nextIndexed) {
          assignedSourceTitles.add(nextIndexed.title.trim().toLowerCase());
          pagePlannedCounts.set(targetPg.pageId, currPgCount + 1);
          verifiedNormalized.push({
            id: `sc-${Date.now()}-${verifiedNormalized.length}`,
            pageId: targetPg.pageId,
            pageNumber: targetPg.pageNumber,
            sectionTitle: targetPg.sectionTitle || `صفحة ${toArabicIndicDigits(targetPg.pageNumber)}`,
            conceptTitle: claim.conceptTitle,
            targetExcerpt: claim.targetExcerpt,
            rationaleArabic: claim.rationaleArabic,
            relevanceScore: 86,
            suggestedSource: {
              existingSourceId: '',
              title: nextIndexed.title,
              authors: nextIndexed.authors,
              publicationPlace: nextIndexed.publicationPlace || 'د.م',
              publisherOrJournal: nextIndexed.publisherOrJournal,
              year: nextIndexed.year || 'د.ت',
              databaseProvider: nextIndexed.databaseProvider,
              doiOrUrl: nextIndexed.doiOrUrl,
              language: nextIndexed.language,
              isEgyptianScholar: nextIndexed.isEgyptianScholar,
              scholarAffiliation: nextIndexed.scholarAffiliation,
              sourceRegion: nextIndexed.sourceRegion,
              verificationBadge: nextIndexed.verificationBadge,
              analyticalSummary:
                nextIndexed.abstractText?.slice(0, 260) ||
                `مرجع محكم مفهرس في ${nextIndexed.databaseProvider}.`,
              pageRef: '',
            },
          });
        } else if (nextLib) {
          assignedSourceTitles.add(nextLib.title.trim().toLowerCase());
          pagePlannedCounts.set(targetPg.pageId, currPgCount + 1);
          const egInfo = detectEgyptianAffiliation(
            `${nextLib.title} ${nextLib.authors} ${nextLib.publicationPlace || ''} ${nextLib.publisherOrJournal || ''}`,
            [],
            nextLib.doiOrUrl || ''
          );
          verifiedNormalized.push({
            id: `sc-${Date.now()}-${verifiedNormalized.length}`,
            pageId: targetPg.pageId,
            pageNumber: targetPg.pageNumber,
            sectionTitle: targetPg.sectionTitle || `صفحة ${toArabicIndicDigits(targetPg.pageNumber)}`,
            conceptTitle: claim.conceptTitle,
            targetExcerpt: claim.targetExcerpt,
            rationaleArabic: claim.rationaleArabic,
            relevanceScore: 84,
            suggestedSource: {
              existingSourceId: nextLib.id,
              title: nextLib.title,
              authors: nextLib.authors,
              publicationPlace: nextLib.publicationPlace || 'د.م',
              publisherOrJournal: nextLib.publisherOrJournal || 'مرجع محكم',
              year: nextLib.year || 'د.ت',
              databaseProvider: 'خزانة مراجع المشروع',
              doiOrUrl: nextLib.doiOrUrl || '',
              language: nextLib.language || detectTextLanguageServer(nextLib.title, nextLib.authors),
              isEgyptianScholar: egInfo.isEgyptianScholar,
              scholarAffiliation: egInfo.scholarAffiliation,
              sourceRegion: nextLib.publicationPlace || 'د.م',
              verificationBadge: 'verified_index',
              analyticalSummary: nextLib.analyticalSummary || '',
              pageRef: '',
            },
          });
        }
      }
    }

    res.json({
      scannedPagesCount: eligiblePages.length,
      extractedConcepts,
      suggestions: verifiedNormalized,
      ...(usedFallbackIndex ? { usedFallbackIndex: true } : {}),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 15. Statistical Academic Level Analyzer (Stylometrics + Gemini Scholarly Critique)
app.post('/api/manuscript/statistical-analysis', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      citationStyle = 'arabic_academic',
      scopeLabel = 'النص الحالي',
      text = '',
      footnotesCount = 0,
    } = req.body as {
      projectTitle?: string;
      field?: string;
      citationStyle?: string;
      scopeLabel?: string;
      text?: string;
      footnotesCount?: number;
    };

    const cleanText = String(text || '').trim();
    if (cleanText.length < 25) {
      res.status(400).json({ error: 'النص قصير جداً لإجراء التحليل الإحصائي العميق (يُشترط ٢٥ حرفاً على الأقل).' });
      return;
    }

    const metrics = analyzeTextAcademicStatistics(cleanText, Number(footnotesCount) || 0);
    const ai = getGeminiClient();

    const excerptForAnalysis = cleanText.slice(0, 6500);

    const critiqueRes = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: `أنت محرر علمي وخبير أسلوبيات إحصائية (Stylometrics) في اللسانيات الحاسوبية والتحكيم الأكاديمي.
لديك مشروع بحثي بعنوان "${projectTitle || 'دراسة أكاديمية'}" في تخصص "${field || 'الدراسات العلمية'}" (نظام التوثيق: ${citationStyle}، نطاق الفحص: ${scopeLabel}).

فيما يلي القياسات الإحصائية الحقيقية المحسوبة حتمياً من النص:
- إجمالي الكلمات: ${metrics.totalWords} | المفردات الفريدة: ${metrics.uniqueWords} | التنوع المعجمي TTR: ${metrics.typeTokenRatioPct}% | مؤشر غيراود RTTR: ${metrics.guiraudRichnessIndex}
- إجمالي الجمل: ${metrics.totalSentences} | متوسط طول الجملة: ${metrics.avgSentenceLength} كلمة | الانحراف المعياري: ${metrics.sentenceLengthStdDev} | معامل التباين الإيقاعي CV: ${metrics.sentenceLengthCVPct}%
- كثافة المصطلحات الأكاديمية: ${metrics.academicTermsPer1k} لكل ١٠٠٠ كلمة | المصادر الاسمية التجريدية: ${metrics.nominalizationRatioPct}%
- الروابط المنطقية والسببية: ${metrics.logicalConnectorsPer1k} لكل ١٠٠٠ كلمة | التحفظ العلمي (Hedging): ${metrics.hedgingMarkersPer1k} لكل ١٠٠٠ كلمة
- الموضوعية والحياد: ${metrics.objectivityScorePct}% | كثافة الاستشهاد المرجعي: ${metrics.citationsPer100Words} لكل ١٠٠ كلمة
- الكليشيهات الآلية المرصودة (${metrics.aiClicheCount}): ${metrics.detectedAiCliches.map((c) => `${c.phrase} (${c.count})`).join('، ') || 'لا يوجد'}
- مؤشرات عدم الرسمية/الذاتية (${metrics.informalMarkersCount}): ${metrics.detectedInformalMarkers.map((c) => `${c.phrase} (${c.count})`).join('، ') || 'لا يوجد'}
- التقييم الموزون الحالي: ${metrics.scores.overall}/100 (رزانة: ${metrics.scores.academicTone}، غنى معجمي: ${metrics.scores.lexicalRichness}، ترابط: ${metrics.scores.coherence}، توازن الجمل: ${metrics.scores.structuralBalance}، توثيق: ${metrics.scores.evidenceDensity})

النص الخاضع للتحليل:
---
${excerptForAnalysis}
---

المطلوب بدقة وموضوعية علمية صارمة:
1. executiveVerdict: حكم تحكيمي رصين (٣-٤ جمل) يفسر هذه الأرقام الإحصائية تحديداً ويربطها بجاهزية النص للنشر المحكم.
2. registerClassification: تصنيف السجل اللغوي للنص (مثال: «سجل أكاديمي محكم متماسك» أو «سجل إنشائي بحاجة للضبط المنهجي»...).
3. journalReadinessEstimatePct: نسبة جاهزية النص للتحكيم في مجلات علمية محكمة (رقم صحيح من 0 إلى 100 متسق مع الإحصائيات).
4. registerStrengths: ٣ نقاط قوة أسلوبية وإحصائية مدعومة بشواهد حقيقية من النص.
5. statisticalWeaknesses: من ٣ إلى ٥ مواطن خلل إحصائية أو أسلوبية (مع metricName الدقيق، severity: high|medium|low، observedExcerpt مقطع حرفي قصير من النص نفسه، diagnosisArabic التشخيص العلمي، recommendationArabic التوصية الإجرائية).
6. targetWeakExcerpt: اختر فقرة واحدة كاملة حرفياً من النص أعلاه هي الأضعف أسلوبياً أو إحصائياً لترقيتها.
7. upgradedSampleParagraph: أعد صياغة هذه الفقرة المختارة بأسلوب علمي رصين رفيع المستوى (مع الحفاظ التام على أي أرقام حواشٍ مثل (١) إن وجدت، وتنويع أطوال الجمل، ورفع الغنى المعجمي، وتطبيق التحفظ العلمي، وخلو تام من الكليشيهات الآلية).`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveVerdict: { type: Type.STRING },
            registerClassification: { type: Type.STRING },
            journalReadinessEstimatePct: { type: Type.NUMBER },
            registerStrengths: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            statisticalWeaknesses: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  metricName: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  observedExcerpt: { type: Type.STRING },
                  diagnosisArabic: { type: Type.STRING },
                  recommendationArabic: { type: Type.STRING },
                },
                required: ['metricName', 'severity', 'observedExcerpt', 'diagnosisArabic', 'recommendationArabic'],
              },
            },
            targetWeakExcerpt: { type: Type.STRING },
            upgradedSampleParagraph: { type: Type.STRING },
          },
          required: [
            'executiveVerdict',
            'registerClassification',
            'journalReadinessEstimatePct',
            'registerStrengths',
            'statisticalWeaknesses',
            'targetWeakExcerpt',
            'upgradedSampleParagraph',
          ],
        },
      },
    });

    const parsed = safeParseJson<{
      executiveVerdict?: string;
      registerClassification?: string;
      journalReadinessEstimatePct?: number;
      registerStrengths?: string[];
      statisticalWeaknesses?: Array<{
        metricName: string;
        severity: string;
        observedExcerpt: string;
        diagnosisArabic: string;
        recommendationArabic: string;
      }>;
      targetWeakExcerpt?: string;
      upgradedSampleParagraph?: string;
    }>(critiqueRes.text, {});

    res.json({
      metrics,
      critique: {
        executiveVerdict: parsed.executiveVerdict || metrics.maturityGuidance,
        registerClassification: parsed.registerClassification || metrics.maturityLabel,
        journalReadinessEstimatePct:
          typeof parsed.journalReadinessEstimatePct === 'number'
            ? Math.max(0, Math.min(100, Math.round(parsed.journalReadinessEstimatePct)))
            : metrics.scores.overall,
        registerStrengths: (parsed.registerStrengths || []).slice(0, 4),
        statisticalWeaknesses: (parsed.statisticalWeaknesses || []).map((w) => ({
          metricName: w.metricName || 'مؤشر أسلوبي',
          severity: w.severity === 'high' || w.severity === 'medium' || w.severity === 'low' ? w.severity : 'medium',
          observedExcerpt: w.observedExcerpt || '',
          diagnosisArabic: w.diagnosisArabic || '',
          recommendationArabic: w.recommendationArabic || '',
        })),
        targetWeakExcerpt: parsed.targetWeakExcerpt || '',
        upgradedSampleParagraph: parsed.upgradedSampleParagraph || '',
      },
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 16. Simulated Peer Review Board (Double-Blind Journal & Thesis Committee Simulation)
app.post('/api/manuscript/peer-review-simulation', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      documentType = 'book',
      citationStyle = 'arabic_academic',
      journalTier = 'q1_international',
      chapters = [],
      pages = [],
      sourcesSummary = { total: 0, arabicPct: 0, foreignPct: 0, isDiverse: false },
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      documentType?: string;
      citationStyle?: string;
      journalTier?: 'q1_international' | 'arabic_peer_reviewed' | 'thesis_committee';
      chapters?: Array<{
        id: string;
        orderIndex: number;
        title: string;
        objective?: string;
        targetPages: number;
        draftedPages: number;
      }>;
      pages?: Array<{
        pageId: string;
        pageNumber: number;
        chapterTitle?: string;
        sectionTitle?: string;
        content: string;
        footnotesCount: number;
      }>;
      sourcesSummary?: {
        total: number;
        arabicPct: number;
        foreignPct: number;
        isDiverse: boolean;
      };
    };

    if (!projectTitle || (pages.length === 0 && chapters.length === 0)) {
      res.status(400).json({ error: 'لا توجد مسودة كافية (فصول أو صفحات مؤلفة) لإجراء محاكاة مراجعة الأقران.' });
      return;
    }

    const tierMeta: Record<string, { label: string; rubricGuidance: string }> = {
      q1_international: {
        label: 'مجلات Q1 العالمية المحكمة (Scopus / Web of Science)',
        rubricGuidance:
          'شدّد على الأصالة المفاهيمية العالمية، الفجوة البحثية الدقيقة، الصرامة المنهجية (IMRAD/مقارن)، التوظيف النقدي للأدبيات العالمية الحديثة، والتحفظ العلمي الرصين.',
      },
      arabic_peer_reviewed: {
        label: 'الدوريات العربية المحكمة واللجان العلمية الدائمة (EKB / Scimago AR)',
        rubricGuidance:
          'شدّد على التأصيل النظري والمفاهيمي العربي الرصين، سلامة العربية الفصحى، توازن المراجع (60% عربية متنوعة الأقطار ودور النشر / 40% أجنبية)، والتزام ضوابط الحواشي الصارمة (≤ ٣ مراجع/صفحة دون تكرار).',
      },
      thesis_committee: {
        label: 'لجان تحكيم الرسائل العلمية والأطروحات الجامعية',
        rubricGuidance:
          'شدّد على التكامل الهيكلي بين الفصول، تسلسل الإشكالية والأهداف والمنهج والنتائج والتوصيات، وتغطية الأدبيات التأسيسية والحديثة.',
      },
    };

    const chosenTier = tierMeta[journalTier] || tierMeta.q1_international;

    const combinedText = pages.map((p) => p.content || '').join('\n\n');
    const totalFootnotes = pages.reduce((s, p) => s + (p.footnotesCount || 0), 0);
    const overMaxPages = pages.filter((p) => (p.footnotesCount || 0) > 3).map((p) => p.pageNumber);
    const uncitedPages = pages.filter((p) => (p.footnotesCount || 0) === 0).map((p) => p.pageNumber);
    const statMetrics = analyzeTextAcademicStatistics(combinedText, totalFootnotes);

    const chaptersBrief = chapters
      .map(
        (ch) =>
          `${ch.orderIndex}. ${ch.title} (المستهدف: ${ch.targetPages} ص | المنجز: ${ch.draftedPages} ص) — الهدف: ${ch.objective || 'غير محدد'}`
      )
      .join('\n');

    const pagesSnapshot = pages
      .slice(0, 10)
      .map(
        (pg) =>
          `[PAGE_ID: ${pg.pageId} | ص ${pg.pageNumber} | فصل: ${pg.chapterTitle || ''} | مبحث: ${pg.sectionTitle || ''} | حواشي: ${pg.footnotesCount}/3]\n${(pg.content || '').slice(0, 1100)}`
      )
      .join('\n\n---\n\n');

    const ai = getGeminiClient();

    const prompt = `أنت رئيس تحرير لمجلة علمية محكمة تقود لجنة تحكيم مزدوجة التعمية (Double-Blind Peer Review Board) مكوّنة من ٣ محكمين خبراء.
تُقيّم مسودة البحث التالي وفق معيار: **${chosenTier.label}**
التوجيه المعياري للجنة: ${chosenTier.rubricGuidance}

بيانات المخطوط الحقيقية:
- العنوان: "${projectTitle}" ${subtitle ? `(${subtitle})` : ''}
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType} | قالب التوثيق: ${citationStyle}
- خزانة المراجع: إجمالي ${sourcesSummary.total} مرجعاً (${sourcesSummary.arabicPct}% عربي / ${sourcesSummary.foreignPct}% أجنبي | تنوع جغرافي عربي: ${sourcesSummary.isDiverse ? 'متحقق' : 'محدود'})
- المؤشرات الإحصائية للنص: كلمات: ${statMetrics.totalWords} | مؤشر المستوى الأكاديمي العام: ${statMetrics.scores.overall}/100 | التنوع المعجمي RTTR: ${statMetrics.guiraudRichnessIndex} | تباين الجمل CV: ${statMetrics.sentenceLengthCVPct}% | الكليشيهات الآلية: ${statMetrics.aiClicheCount}
- التزام ضوابط الحواشي: صفحات تتجاوز ٣ مراجع: ${overMaxPages.length ? overMaxPages.join(', ') : 'لا يوجد'} | صفحات بلا حواشٍ: ${uncitedPages.length ? uncitedPages.join(', ') : 'لا يوجد'}

هيكل الفصول الحالي:
${chaptersBrief || 'لا توجد فصول مخططة بعد'}

عينات الصفحات المؤلفة للمراجعة النقدية:
${pagesSnapshot || 'المخطوط في مرحلة الهيكل العام دون صفحات نصية بعد.'}

المطلوب بدقة في JSON وفق معايير المجلات العلمية المحكمة:
1. decisionCode: أحد القيم ('accept_as_is' | 'minor_revisions' | 'major_revisions' | 'resubmit_required') وفق التقييم الواقعي للمسودة.
2. decisionLabel: الصياغة العربية الرسمية لقرار هيئة التحرير.
3. overallJournalScore: درجة إجمالية (0–100) متسقة مع حالة المسودة.
4. estimatedAcceptanceChancePct: نسبة احتمال القبول بعد استيفاء التعديلات (0–100).
5. editorLetter: رسالة رسمية موجزة ورصينة من رئيس التحرير (٣-٤ جمل) تلخص قرار المحكمين.
6. criterionScores: درجات المحاور الستة (0–100 لكل من: originality, methodology, structureCoherence, literatureRigor, languageAndCitations, discussionDepth).
7. reviewers: مصفوفة من 3 تقارير محكمين متخصصين:
   - المحكم الأول: أستاذ المنهجية والبناء الهيكلي
   - المحكم الثاني: محكم الأدبيات المرجعية والتوثيق
   - المحكم الثالث: محكم التحرير الأكاديمي والرزانة اللغوية
   لكل محكم: reviewerId, reviewerTitle, specialtyFocus, recommendation, recommendationLabel, score, summaryAssessment, strengths (2-3), concerns (2-3).
8. structuralImprovements: من ٣ إلى ٥ تحسينات هيكلية على مستوى بناء الفصول والمنهجية والتوازن المرجعي:
   - id, category ('chapter_balance' | 'methodology_gap' | 'literature_synthesis' | 'abstract_conclusion' | 'citation_compliance'), priority ('critical' | 'major' | 'minor'), title, targetScope, rationaleArabic, actionableSteps (2-3 خطوات إجرائية).
   - إذا كان هناك فصل علمي مهم مفقود في الهيكل (مثل فصل المنهجية أو المناقشة والتوصيات أو الخاتمة التحليلية)، أضف suggestedChapterToAdd: { title, objective, targetPages }.
9. pageRevisions: من 2 إلى 4 تعديلات أكاديمية تطبيقية مرتبطة حرفياً بالصفحات المؤلفة أعلاه (استخدم PAGE_ID الحقيقي الوارد في [PAGE_ID: ...] أعلاه فقط!):
   - id, pageId, pageNumber, sectionTitle, reviewerTitle, priority, issueDescription, targetExcerpt (فقرة أو جملة حرفية من الصفحة)، suggestedAcademicRevision (إعادة صياغة أرفع مع الحفاظ على أي أرقام حواشٍ مثل (١))، rebuttalTemplateArabic (صياغة رد أكاديمي احترافي للمحكم عند تنفيذ التعديل).`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            decisionCode: { type: Type.STRING },
            decisionLabel: { type: Type.STRING },
            overallJournalScore: { type: Type.NUMBER },
            estimatedAcceptanceChancePct: { type: Type.NUMBER },
            editorLetter: { type: Type.STRING },
            criterionScores: {
              type: Type.OBJECT,
              properties: {
                originality: { type: Type.NUMBER },
                methodology: { type: Type.NUMBER },
                structureCoherence: { type: Type.NUMBER },
                literatureRigor: { type: Type.NUMBER },
                languageAndCitations: { type: Type.NUMBER },
                discussionDepth: { type: Type.NUMBER },
              },
              required: [
                'originality',
                'methodology',
                'structureCoherence',
                'literatureRigor',
                'languageAndCitations',
                'discussionDepth',
              ],
            },
            reviewers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  reviewerId: { type: Type.STRING },
                  reviewerTitle: { type: Type.STRING },
                  specialtyFocus: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                  recommendationLabel: { type: Type.STRING },
                  score: { type: Type.NUMBER },
                  summaryAssessment: { type: Type.STRING },
                  strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  concerns: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  'reviewerId',
                  'reviewerTitle',
                  'specialtyFocus',
                  'recommendation',
                  'recommendationLabel',
                  'score',
                  'summaryAssessment',
                  'strengths',
                  'concerns',
                ],
              },
            },
            structuralImprovements: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  category: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  title: { type: Type.STRING },
                  targetScope: { type: Type.STRING },
                  rationaleArabic: { type: Type.STRING },
                  actionableSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  suggestedChapterToAdd: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      objective: { type: Type.STRING },
                      targetPages: { type: Type.NUMBER },
                    },
                    required: ['title', 'objective', 'targetPages'],
                  },
                },
                required: ['id', 'category', 'priority', 'title', 'targetScope', 'rationaleArabic', 'actionableSteps'],
              },
            },
            pageRevisions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  pageId: { type: Type.STRING },
                  pageNumber: { type: Type.NUMBER },
                  sectionTitle: { type: Type.STRING },
                  reviewerTitle: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  issueDescription: { type: Type.STRING },
                  targetExcerpt: { type: Type.STRING },
                  suggestedAcademicRevision: { type: Type.STRING },
                  rebuttalTemplateArabic: { type: Type.STRING },
                },
                required: [
                  'id',
                  'pageId',
                  'pageNumber',
                  'sectionTitle',
                  'reviewerTitle',
                  'priority',
                  'issueDescription',
                  'targetExcerpt',
                  'suggestedAcademicRevision',
                  'rebuttalTemplateArabic',
                ],
              },
            },
          },
          required: [
            'decisionCode',
            'decisionLabel',
            'overallJournalScore',
            'estimatedAcceptanceChancePct',
            'editorLetter',
            'criterionScores',
            'reviewers',
            'structuralImprovements',
            'pageRevisions',
          ],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const clamp = (val: unknown, fallback = 75) =>
      typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(100, Math.round(val))) : fallback;

    const validDecisions = new Set(['accept_as_is', 'minor_revisions', 'major_revisions', 'resubmit_required']);
    const decisionCode = validDecisions.has(String(parsed.decisionCode))
      ? String(parsed.decisionCode)
      : 'minor_revisions';

    const rawCriteria = (parsed.criterionScores || {}) as Record<string, unknown>;
    const rawReviewers = Array.isArray(parsed.reviewers) ? parsed.reviewers : [];
    const rawStructural = Array.isArray(parsed.structuralImprovements) ? parsed.structuralImprovements : [];
    const rawPageRevs = Array.isArray(parsed.pageRevisions) ? parsed.pageRevisions : [];
    const pageLookup = new Map(pages.map((p) => [p.pageId, p]));

    res.json({
      journalTier,
      journalTierLabel: chosenTier.label,
      decisionCode,
      decisionLabel: String(parsed.decisionLabel || 'تعديلات طفيفة مطلوبة قبل النشر'),
      overallJournalScore: clamp(parsed.overallJournalScore, statMetrics.scores.overall),
      estimatedAcceptanceChancePct: clamp(parsed.estimatedAcceptanceChancePct, 78),
      editorLetter: String(parsed.editorLetter || ''),
      criterionScores: {
        originality: clamp(rawCriteria.originality, 78),
        methodology: clamp(rawCriteria.methodology, 76),
        structureCoherence: clamp(rawCriteria.structureCoherence, 80),
        literatureRigor: clamp(rawCriteria.literatureRigor, sourcesSummary.total >= 5 ? 82 : 64),
        languageAndCitations: clamp(rawCriteria.languageAndCitations, statMetrics.scores.academicTone),
        discussionDepth: clamp(rawCriteria.discussionDepth, 75),
      },
      reviewers: rawReviewers.slice(0, 3).map((r: Record<string, unknown>, idx) => {
        const rec = validDecisions.has(String(r.recommendation)) ? String(r.recommendation) : decisionCode;
        return {
          reviewerId: String(r.reviewerId || `rev-${idx + 1}`),
          reviewerTitle: String(r.reviewerTitle || `المحكم ${toArabicIndicDigits(idx + 1)}`),
          specialtyFocus: String(r.specialtyFocus || 'التحكيم العلمي'),
          recommendation: rec,
          recommendationLabel: String(r.recommendationLabel || 'تعديلات منهجية مقترحة'),
          score: clamp(r.score, 78),
          summaryAssessment: String(r.summaryAssessment || ''),
          strengths: Array.isArray(r.strengths) ? r.strengths.map(String).slice(0, 4) : [],
          concerns: Array.isArray(r.concerns) ? r.concerns.map(String).slice(0, 4) : [],
        };
      }),
      structuralImprovements: rawStructural.slice(0, 5).map((st: Record<string, unknown>, idx) => ({
        id: String(st.id || `struct-${idx + 1}`),
        category: String(st.category || 'methodology_gap'),
        priority: st.priority === 'critical' || st.priority === 'major' || st.priority === 'minor' ? st.priority : 'major',
        title: String(st.title || ''),
        targetScope: String(st.targetScope || 'هيكل البحث العام'),
        rationaleArabic: String(st.rationaleArabic || ''),
        actionableSteps: Array.isArray(st.actionableSteps) ? st.actionableSteps.map(String).slice(0, 4) : [],
        ...(st.suggestedChapterToAdd && typeof st.suggestedChapterToAdd === 'object'
          ? {
              suggestedChapterToAdd: {
                title: String((st.suggestedChapterToAdd as Record<string, unknown>).title || ''),
                objective: String((st.suggestedChapterToAdd as Record<string, unknown>).objective || ''),
                targetPages: Math.max(
                  5,
                  Math.min(120, Number((st.suggestedChapterToAdd as Record<string, unknown>).targetPages) || 25)
                ),
              },
            }
          : {}),
      })),
      pageRevisions: rawPageRevs
        .map((pr: Record<string, unknown>, idx) => {
          const matched = pageLookup.get(String(pr.pageId || '')) || pages[idx % Math.max(1, pages.length)];
          if (!matched) return null;
          return {
            id: String(pr.id || `prev-${idx + 1}`),
            pageId: matched.pageId,
            pageNumber: matched.pageNumber,
            sectionTitle: String(pr.sectionTitle || matched.sectionTitle || `صفحة ${toArabicIndicDigits(matched.pageNumber)}`),
            reviewerTitle: String(pr.reviewerTitle || 'هيئة التحكيم'),
            priority: pr.priority === 'critical' || pr.priority === 'major' || pr.priority === 'minor' ? pr.priority : 'major',
            issueDescription: String(pr.issueDescription || ''),
            targetExcerpt: String(pr.targetExcerpt || ''),
            suggestedAcademicRevision: String(pr.suggestedAcademicRevision || ''),
            rebuttalTemplateArabic: String(
              pr.rebuttalTemplateArabic ||
                'تمت مراجعة الملاحظة وإجراء التعديل المطلوب في المتن العلمي مع الحفاظ على الاتساق المرجعي.'
            ),
          };
        })
        .filter(Boolean),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 16b. Pre-Export Academic Review Simulator Agent (Institutional Chapter Audit — e.g. Ain Shams Univ.)
type AcademicReviewPagePayload = {
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  content: string;
  footnotesCount: number;
  footnotesSummary?: string;
};

type AcademicReviewSourcePayload = {
  id: string;
  title: string;
  authors?: string;
  year?: string;
  publisherOrJournal?: string;
};

const INSTITUTION_STANDARD_PROFILES: Record<
  string,
  {
    label: string;
    rubricGuidance: string;
    criteriaTitles: [string, string, string, string, string];
  }
> = {
  ain_shams: {
    label: 'معايير جامعة عين شمس (قطاع الدراسات العليا والبحوث)',
    rubricGuidance:
      'التقيد الصارم بدليل الرسائل العلمية لجامعة عين شمس: توازن الحواشي السفلية (بحد أقصى ٣ مراجع/صفحة ومنع التكرار المتتالي غير المسوّغ)، ربط كل ادعاء بحثي أو إحصائي بعزو صريح في المتن أو الحاشية، سلامة الصياغة العربية الفصحى، تدرّج الحجة العلمية نحو برهنة فرضية الفصل، ومطابقة قائمة المراجع في الخاتمة للنمط التوثيقي المعتمد.',
    criteriaTitles: [
      'سلامة التوثيق والحواشي وفق دليل عين شمس (≤ ٣ مراجع/صفحة)',
      'ترابط الحجة العلمية والبرهنة على إشكالية الفصل',
      'كفاية الإحالة إلى المصادر الأولية والأدبيات المحكمة',
      'خلو المتن من الادعاءات التعميمية غير الموثقة',
      'الأسلوب الأكاديمي الرصين واتساق المصطلح العلمي',
    ],
  },
  cairo_university: {
    label: 'معايير جامعة القاهرة (دليل إعداد الأطروحات العلمية)',
    rubricGuidance:
      'التزام دليل جامعة القاهرة للرسائل والأبحاث: توثيق الاقتباسات الحرفية والضمنية بالصفحة والمصدر، إبراز الإضافة النقدية للباحث مقارنة بالدراسات السابقة، ومنع السرد الإنشائي الخالي من التحليل.',
    criteriaTitles: [
      'دقة الإحالات والتوثيق الكامل وفق دليل جامعة القاهرة',
      'التحليل النقدي المقارن وتجاوز السرد الوصفي',
      'بناء الاستنتاجات الجزئية وربطها بأهداف الفصل',
      'التنوع المرجعي والتوازن بين المصادر العربية والأجنبية',
      'انضباط الترقيم والفقرات والتوازن الهيكلي',
    ],
  },
  al_azhar: {
    label: 'معايير جامعة الأزهر (ضوابط التأصيل التراثي والأكاديمي)',
    rubricGuidance:
      'الجمع بين أصالة التوثيق من المصادر التراثية المحققة والمنهج العلمي المعاصر: عزو النصوص والآراء إلى مظانها الأصلية بالجزء والصفحة، الدقة اللغوية التامة، والبرهنة المنهجية المتدرجة.',
    criteriaTitles: [
      'التأصيل المرجعي من المصادر الأم والمراجع المحققة',
      'انضباط الحواشي السفلية وخلوها من الإسقاط أو التكرار',
      'تماسك الاستدلال والرد على الإشكالات والآراء المقابلة',
      'فصاحة اللغة العربية وسلامة التراكيب النحوية',
      'اتساق المنهج والأمانة العلمية في النقل والعزو',
    ],
  },
  ksu_gulf: {
    label: 'معايير جامعة الملك سعود والجامعات الخليجية (توافق Scopus)',
    rubricGuidance:
      'التركيز على حداثة المراجع (آخر ٥–٧ سنوات)، الصرامة المنهجية القابلة للقياس، إبراز الفجوة البحثية بوضوح، والالتزام التام بدقة العزو الرقمي أو المؤلف-السنة.',
    criteriaTitles: [
      'حداثة المصادر ومواءمتها لقواعد البيانات العالمية',
      'إبراز الفجوة البحثية وربط الأدلة بالفرضيات',
      'وضوح الخطوات المنهجية وسلامة التعميمات',
      'تطابق الاقتباسات في المتن مع البيانات الببليوغرافية',
      'موضوعية الطرح وخلوه من الأحكام الانطباعية',
    ],
  },
  international_apa_scopus: {
    label: 'معايير الدوريات المحكمة الدولية (APA / Chicago / Scopus)',
    rubricGuidance:
      'التركيز على الرصانة التحليلية العالمية، دقة العزو لكل فرضية أو نتيجة، ذكر الرأي المقابل ومناقشة محددات الدراسة، والتقيد الحرفي بأسلوب التوثيق المختار.',
    criteriaTitles: [
      'الالتزام الحرفي بنظام التوثيق الدولي المحدد',
      'صلابة السلسلة البرهانية ومناقشة التفسير البديل',
      'تغطية الأدبيات المرجعية وتوظيفها النقدي',
      'الدقة المنهجية ومنع القفزات الاستنتاجية',
      'الحياد الأكاديمي والاقتصاد اللغوي الرصين',
    ],
  },
  custom: {
    label: 'معايير مؤسسية مخصصة للباحث',
    rubricGuidance:
      'تطبيق الدليل المخصص الذي حدده الباحث مع المراجعة الصارمة لمواضع ضعف التوثيق والفجوات العلمية في الحجج قبل التصدير النهائي.',
    criteriaTitles: [
      'الامتثال لضوابط التوثيق المحددة في الدليل المخصص',
      'قوة الحجة العلمية وتماسك الاستدلال',
      'اكتمال الإحالات المرجعية وتنوعها',
      'ربط النتائج الفرعية بأهداف الفصل',
      'سلامة التحرير الأكاديمي وجاهزية الإخراج',
    ],
  },
};

function runLocalAcademicReviewSimulatorFallback(params: {
  chapterId: string;
  chapterTitle: string;
  standardId: string;
  standardLabel: string;
  criteriaTitles: [string, string, string, string, string];
  pages: AcademicReviewPagePayload[];
  sources: AcademicReviewSourcePayload[];
  citationStyle: string;
}) {
  const { chapterId, chapterTitle, standardId, standardLabel, criteriaTitles, pages, sources, citationStyle } = params;
  const citationWeaknesses: Array<{
    id: string;
    pageId: string;
    pageNumber: number;
    sectionTitle: string;
    severity: 'critical' | 'warning';
    category: 'حاشية ناقصة' | 'تجاوز حد المراجع' | 'ادعاء بلا عزو' | 'تكرار مرجع' | 'عدم اتساق النمط';
    excerpt: string;
    issueDescriptionAr: string;
    remediationSuggestionAr: string;
  }> = [];

  const argumentGaps: Array<{
    id: string;
    pageId: string;
    pageNumber: number;
    sectionTitle: string;
    severity: 'critical' | 'warning';
    gapType: 'حجة غير مبرهنة' | 'سرد وصفي دون تحليل' | 'قفزة استنتاجية' | 'غياب الرأي المقابل' | 'ضعف الربط بالفرضية';
    targetExcerpt: string;
    analysisAr: string;
    strengtheningSuggestionAr: string;
    suggestedRevisedExcerpt?: string;
  }> = [];

  const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const assertivePattern = /(أثبتت|أكدت|تُظهر البيانات|بنسبة|أظهرت الدراسات|يتضح يقيناً|بلا شك|مما لا شك فيه|أجمع الباحثون)/;

  sortedPages.forEach((pg, idx) => {
    const content = (pg.content || '').trim();
    const paragraphs = content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 25);
    const firstPara = paragraphs[0] || content.slice(0, 220);
    const fnCount = Number(pg.footnotesCount || 0);

    if (fnCount > 3) {
      citationWeaknesses.push({
        id: `cw-over-${pg.pageId}`,
        pageId: pg.pageId,
        pageNumber: pg.pageNumber,
        sectionTitle: pg.sectionTitle || `صفحة ${toArabicIndicDigits(pg.pageNumber)}`,
        severity: 'critical',
        category: 'تجاوز حد المراجع',
        excerpt: firstPara.slice(0, 180),
        issueDescriptionAr: `تتضمن هذه الصفحة ${toArabicIndicDigits(fnCount)} حواشٍ، مما يتجاوز الحد الأقصى المعتمد في اللائحة (٣ مراجع لكل صفحة).`,
        remediationSuggestionAr: 'دمج الإحالات الثانوية أو الاقتصار على أهم ٣ مراجع تأسيسية مباشرة في الصفحة.',
      });
    } else if (fnCount === 0 && content.length > 180) {
      citationWeaknesses.push({
        id: `cw-zero-${pg.pageId}`,
        pageId: pg.pageId,
        pageNumber: pg.pageNumber,
        sectionTitle: pg.sectionTitle || `صفحة ${toArabicIndicDigits(pg.pageNumber)}`,
        severity: assertivePattern.test(content) ? 'critical' : 'warning',
        category: assertivePattern.test(content) ? 'ادعاء بلا عزو' : 'حاشية ناقصة',
        excerpt: firstPara.slice(0, 180),
        issueDescriptionAr:
          'تخلو الصفحة من أي حاشية سفلية أو إحالة مرجعية موثقة رغم احتوائها على قضايا تحليلية أو تقريرات علمية تستوجب العزو.',
        remediationSuggestionAr: `إدراج إحالة موثقة من خزانة المراجع (${sources.length > 0 ? sources[0].title : 'مكتبة المشروع'}) متوافقة مع نمط ${citationStyle}.`,
      });
    }

    if (citationStyle === 'apa7' && /\(\s*[١٢٣٤٥٦٧٨٩٠0-9]+\s*\)/.test(content) && fnCount === 0) {
      citationWeaknesses.push({
        id: `cw-style-${pg.pageId}`,
        pageId: pg.pageId,
        pageNumber: pg.pageNumber,
        sectionTitle: pg.sectionTitle || `صفحة ${toArabicIndicDigits(pg.pageNumber)}`,
        severity: 'warning',
        category: 'عدم اتساق النمط',
        excerpt: firstPara.slice(0, 180),
        issueDescriptionAr: 'رُصدت علامات ترقيم حواشٍ رقمية داخل المتن دون ربط فعلي بقائمة الحواشي أو تعارضاً مع نمط التوثيق المختار.',
        remediationSuggestionAr: 'مراجعة مواضع العلامات الرقمية وتثبيتها عبر لوحة التوثيق الذكي لضمان مزامنتها عند التصدير.',
      });
    }

    if (paragraphs.length > 0) {
      const targetPara = paragraphs.find((p) => assertivePattern.test(p)) || paragraphs[Math.min(idx, paragraphs.length - 1)];
      if (targetPara && argumentGaps.length < 4) {
        const hasCounterView = /(في المقابل|على النقيض|غير أن|إلا أن ثمة|ومع ذلك يرى)/.test(content);
        const isAssertive = assertivePattern.test(targetPara);
        const gapType: 'حجة غير مبرهنة' | 'سرد وصفي دون تحليل' | 'قفزة استنتاجية' | 'غياب الرأي المقابل' | 'ضعف الربط بالفرضية' =
          isAssertive && fnCount === 0
            ? 'حجة غير مبرهنة'
            : !hasCounterView && idx === 0
              ? 'غياب الرأي المقابل'
              : paragraphs.length === 1
                ? 'سرد وصفي دون تحليل'
                : 'ضعف الربط بالفرضية';

        const cleanTarget = targetPara.slice(0, 260);
        const bridgeSentence =
          gapType === 'غياب الرأي المقابل'
            ? ' غير أن قراءة نقدية متوازنة تستدعي التمييز بين المعطيات النظرية المجردة وسياقاتها التطبيقية، وهو ما يعزز رصانة الاستدلال في هذا المبحث.'
            : gapType === 'حجة غير مبرهنة'
              ? ' ويستند هذا التقرير التحليلي إلى استقراء المعطيات الميدانية والوثائقية المتاحة في إطار إشكالية الفصل، مع التحفظ العلمي اللازم عن التعميم المطلق.'
              : ' ويرتبط هذا المسار التحليلي بصورة مباشرة بالفرضية المركزية للفصل، إذ يفسر الآليات البنيوية الكامنة وراء الظاهرة محل الدراسة لا مجرد رصدها الوصفي.';

        argumentGaps.push({
          id: `ag-local-${pg.pageId}`,
          pageId: pg.pageId,
          pageNumber: pg.pageNumber,
          sectionTitle: pg.sectionTitle || `صفحة ${toArabicIndicDigits(pg.pageNumber)}`,
          severity: gapType === 'حجة غير مبرهنة' ? 'critical' : 'warning',
          gapType,
          targetExcerpt: cleanTarget,
          analysisAr:
            gapType === 'حجة غير مبرهنة'
              ? 'تتضمن الفقرة صيغة جزم أو تقريراً علمياً عاماً دون استدلال برهاني متدرج أو إسناد مرجعي مباشر.'
              : gapType === 'غياب الرأي المقابل'
                ? 'يعرض النص اتجاهاً تفسيرياً واحداً دون استحضار القراءة المغايرة أو القيود المنهجية للظاهرة.'
                : 'يحتاج الربط الاستنتاجي إلى إبراز العلاقة السببية بين المعطيات المعروضة وفرضية الفصل بصورة أعمق.',
          strengtheningSuggestionAr:
            'تخفيف صيغ الجزم المطلقة، وإضافة جملة ربط تحليلية توضح مسوّغات الاستنتاج وصلته المباشرة بهدف الفصل.',
          suggestedRevisedExcerpt:
            targetPara.length <= 420 ? `${targetPara}${bridgeSentence}` : undefined,
        });
      }
    }
  });

  const criticalCitations = citationWeaknesses.filter((c) => c.severity === 'critical').length;
  const criticalGaps = argumentGaps.filter((g) => g.severity === 'critical').length;
  const docScore = Math.max(42, Math.min(96, 92 - criticalCitations * 14 - (citationWeaknesses.length - criticalCitations) * 7));
  const argScore = Math.max(48, Math.min(95, 90 - criticalGaps * 12 - (argumentGaps.length - criticalGaps) * 6));
  const instScore = Math.round((docScore * 0.55 + argScore * 0.45));
  const overall = Math.round((docScore + argScore + instScore) / 3);

  const verdict: 'ready_for_export' | 'minor_revisions_before_export' | 'blocked_until_revised' =
    criticalCitations + criticalGaps >= 2 || overall < 65
      ? 'blocked_until_revised'
      : citationWeaknesses.length + argumentGaps.length > 0
        ? 'minor_revisions_before_export'
        : 'ready_for_export';

  const verdictLabelAr =
    verdict === 'ready_for_export'
      ? 'الفصل جاهز للتصدير الأكاديمي وفق المعيار المحدد'
      : verdict === 'minor_revisions_before_export'
        ? 'جاهز مبدئياً مع ملاحظات توثيقية واستدلالية يُوصى بمعالجتها قبل التصدير'
        : 'يستوجب مراجعة جوهرية في التوثيق أو الحجج العلمية قبل التصدير النهائي';

  return {
    chapterId,
    chapterTitle,
    standardId,
    standardLabel,
    preExportVerdict: verdict,
    verdictLabelAr,
    overallReadinessScore: overall,
    documentationScore: docScore,
    argumentRigourScore: argScore,
    institutionalComplianceScore: instScore,
    executiveVerdictSummaryAr: `أتم محاكي المراجعة الأكاديمية فحص ${toArabicIndicDigits(sortedPages.length)} صفحة في «${chapterTitle}» وفق ${standardLabel}؛ رُصدت ${toArabicIndicDigits(citationWeaknesses.length)} ملاحظات توثيقية و${toArabicIndicDigits(argumentGaps.length)} فجوات في الحجج العلمية.`,
    criteriaEvaluations: [
      {
        id: 'crit-1',
        criterionTitle: criteriaTitles[0],
        score: docScore,
        status: docScore >= 82 ? 'compliant' : docScore >= 65 ? 'needs_attention' : 'non_compliant',
        observationAr:
          citationWeaknesses.length === 0
            ? 'توزيع الحواشي السفلية في صفحات الفصل منضبط ومتوافق مع الحد الأقصى.'
            : `تحتاج ${toArabicIndicDigits(citationWeaknesses.length)} مواضع إلى استيفاء الإحالة أو ضبط عدد المراجع بالصفحة.`,
      },
      {
        id: 'crit-2',
        criterionTitle: criteriaTitles[1],
        score: argScore,
        status: argScore >= 82 ? 'compliant' : argScore >= 65 ? 'needs_attention' : 'non_compliant',
        observationAr:
          argumentGaps.length === 0
            ? 'البناء الاستدلالي متماسك ويربط المقدمات بالنتائج بوضوح.'
            : `تظهر ${toArabicIndicDigits(argumentGaps.length)} مواضع تتطلب تقوية الربط البرهاني أو إدراج القراءة المقابلة.`,
      },
      {
        id: 'crit-3',
        criterionTitle: criteriaTitles[2],
        score: sources.length >= 4 ? 86 : 66,
        status: sources.length >= 4 ? 'compliant' : 'needs_attention',
        observationAr: `مكتبة المشروع تضم ${toArabicIndicDigits(sources.length)} مرجعاً متاحاً للإحالة الموثقة.`,
      },
      {
        id: 'crit-4',
        criterionTitle: criteriaTitles[3],
        score: criticalCitations === 0 ? 84 : 62,
        status: criticalCitations === 0 ? 'compliant' : 'needs_attention',
        observationAr:
          criticalCitations === 0
            ? 'لا توجد صفحات خالية من التوثيق عند تقرير النتائج الحاسمة.'
            : 'توجد تعميمات أو تقارير علمية في المتن تحتاج إسناداً حاشياً مباشراً.',
      },
      {
        id: 'crit-5',
        criterionTitle: criteriaTitles[4],
        score: instScore,
        status: instScore >= 80 ? 'compliant' : 'needs_attention',
        observationAr: `الالتزام العام بقواعد التنسيق والإخراج الأكاديمي (${citationStyle}) بمستوى ${toArabicIndicDigits(instScore)}%.`,
      },
    ],
    citationWeaknesses: citationWeaknesses.slice(0, 8),
    argumentGaps: argumentGaps.slice(0, 6),
    preExportChecklist: [
      {
        id: 'chk-limit',
        labelAr: 'التقيد بسقف ٣ مراجع لكل صفحة',
        passed: !sortedPages.some((p) => (p.footnotesCount || 0) > 3),
        detailAr: sortedPages.some((p) => (p.footnotesCount || 0) > 3)
          ? 'توجد صفحات تتجاوز ٣ حواشٍ.'
          : 'كافة الصفحات ضمن الحد الأقصى المقرر.',
      },
      {
        id: 'chk-zero',
        labelAr: 'توثيق الصفحات التحليلية بحواشٍ مرجعية',
        passed: !sortedPages.some((p) => (p.footnotesCount || 0) === 0 && (p.content || '').trim().length > 180),
        detailAr: 'تحقق من الصفحات التي تخلو من الحواشي رغم غزارة مادتها.',
      },
      {
        id: 'chk-args',
        labelAr: 'سلامة الحجج العلمية وتدرج الاستدلال',
        passed: criticalGaps === 0,
        detailAr: criticalGaps === 0 ? 'لا توجد قفزات استنتاجية حرجة.' : 'يرجى معالجة الفجوات الاستدلالية الحرجة قبل التصدير.',
      },
    ],
    reviewedAt: new Date().toISOString(),
    usedLocalFallback: true,
  };
}

app.post('/api/manuscript/academic-review-simulator', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      documentType = 'thesis',
      citationStyle = 'arabic_academic',
      chapterId = '',
      chapterTitle = '',
      chapterObjective = '',
      standardId = 'ain_shams',
      customRubricText = '',
      pages = [],
      sources = [],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      documentType?: string;
      citationStyle?: string;
      chapterId?: string;
      chapterTitle?: string;
      chapterObjective?: string;
      standardId?: string;
      customRubricText?: string;
      pages?: AcademicReviewPagePayload[];
      sources?: AcademicReviewSourcePayload[];
    };

    if (!chapterId || !Array.isArray(pages) || pages.length === 0) {
      res.status(400).json({
        error: 'يرجى تحديد فصل يحتوي على صفحات مؤلفة واحدة على الأقل لتشغيل محاكي المراجعة الأكاديمية.',
      });
      return;
    }

    const profile = INSTITUTION_STANDARD_PROFILES[standardId] || INSTITUTION_STANDARD_PROFILES.ain_shams;
    const effectiveLabel =
      standardId === 'custom' && customRubricText.trim()
        ? `معايير مخصصة: ${customRubricText.trim().slice(0, 75)}`
        : profile.label;

    const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
    const pagesBlock = sortedPages
      .slice(0, 12)
      .map(
        (pg) =>
          `[PAGE_ID: ${pg.pageId} | ص ${pg.pageNumber} | مبحث: ${pg.sectionTitle} | حواشي: ${pg.footnotesCount}/3]\nالحواشي المسجلة: ${pg.footnotesSummary || 'لا توجد حواشٍ'}\nالنص:\n${(pg.content || '').slice(0, 1300)}`
      )
      .join('\n\n---\n\n');

    const sourcesBrief = (sources || [])
      .slice(0, 20)
      .map((s, idx) => `${idx + 1}. [SRC:${s.id}] ${s.authors || 'مؤلف غير محدد'} (${s.year || 'د.ت'}) — «${s.title}»`)
      .join('\n');

    const prompt = `أنت وكيل «محاكي المراجعة الأكاديمية» ومستشار الجودة المنهجية قبل التصدير النهائي.
تقوم الآن بمراجعة الفصل التالي بصرامة أكاديمية دقيقة وفق:
- المعيار المؤسسي المعتمد: **${effectiveLabel}**
- ضوابط اللائحة والمنهجية: ${profile.rubricGuidance}
${customRubricText.trim() ? `- اشتراطات إضافية من الباحث: ${customRubricText.trim()}` : ''}

بيانات الفصل المشروع:
- المشروع: «${projectTitle}» | التخصص: «${field || 'الدراسات الأكاديمية'}» | النوع: ${documentType} | نمط التوثيق: ${citationStyle}
- الفصل محل الفحص: «${chapterTitle}»
- هدف الفصل المخطط: ${chapterObjective || 'تحقيق الإطار النظري والمنهجي للفصل'}
- المراجع المتوفرة في خزانة البحث (${sources.length} مرجعاً):
${sourcesBrief || 'لا توجد مراجع مسجلة في خزانة البحث بعد.'}

صفحات الفصل كاملة للمراجعة (استخدم PAGE_ID الحقيقي فقط):
${pagesBlock}

قواعد مكافحة الهلوسة الصارمة:
- ممنوع منعاً باتاً اختلاق أي مرجع أو اسم مؤلف أو عنوان أو رقم DOI غير موجود في القائمة أعلاه.
- إذا أردت اقتراح تعزيز التوثيق، أشِر فقط إلى مراجع موجودة في خزانة البحث أعلاه أو اطلب من الباحث استيراد مرجع عبر محرك البحث.
- عند تقديم suggestedRevisedExcerpt لفجوة حجة، التزم بالنص الحرفي لـ targetExcerpt واجعل التحسين في الصياغة البرهانية والربط المنطقي مع الحفاظ التام على علامات الحواشي الموجودة مثل (١) أو [1].

المطلوب في JSON:
1. preExportVerdict: 'ready_for_export' | 'minor_revisions_before_export' | 'blocked_until_revised'
2. verdictLabelAr: صياغة رسمية موجزة للحكم قبل التصدير.
3. overallReadinessScore, documentationScore, argumentRigourScore, institutionalComplianceScore (أرقام 0-100 متسقة).
4. executiveVerdictSummaryAr: ملخص تنفيذي من 3 جمل يشخص جاهزية الفصل وفق ${effectiveLabel}.
5. criteriaEvaluations: مصفوفة من 5 تقييمات تغطي المعايير الخمسة (${profile.criteriaTitles.join(' / ')}) لكل منها id, criterionTitle, score, status ('compliant' | 'needs_attention' | 'non_compliant'), observationAr.
6. citationWeaknesses: من 1 إلى 6 مواضع ضعف فعلية في التوثيق والحواشي (لا تختلق إن كان الفصل منضبطاً تماماً) لكل منها:
   - id, pageId (من PAGE_ID أعلاه), pageNumber, sectionTitle, severity ('critical' | 'warning'), category ('حاشية ناقصة' | 'تجاوز حد المراجع' | 'ادعاء بلا عزو' | 'تكرار مرجع' | 'عدم اتساق النمط'), excerpt (عبارة حرفية قصيرة), issueDescriptionAr, remediationSuggestionAr.
7. argumentGaps: من 1 إلى 5 فجوات في الحجج العلمية لكل منها:
   - id, pageId, pageNumber, sectionTitle, severity ('critical' | 'warning'), gapType ('حجة غير مبرهنة' | 'سرد وصفي دون تحليل' | 'قفزة استنتاجية' | 'غياب الرأي المقابل' | 'ضعف الربط بالفرضية'), targetExcerpt (فقرة حرفية قصيرة من تلك الصفحة), analysisAr, strengtheningSuggestionAr, suggestedRevisedExcerpt (اختياري: صياغة مقوّاة للفقرة تحافظ على علامات الحواشي الموجودة).
8. preExportChecklist: 4 بنود فحص (id, labelAr, passed, detailAr).`;

    try {
      const ai = getGeminiClient();
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              preExportVerdict: { type: Type.STRING },
              verdictLabelAr: { type: Type.STRING },
              overallReadinessScore: { type: Type.NUMBER },
              documentationScore: { type: Type.NUMBER },
              argumentRigourScore: { type: Type.NUMBER },
              institutionalComplianceScore: { type: Type.NUMBER },
              executiveVerdictSummaryAr: { type: Type.STRING },
              criteriaEvaluations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    criterionTitle: { type: Type.STRING },
                    score: { type: Type.NUMBER },
                    status: { type: Type.STRING },
                    observationAr: { type: Type.STRING },
                  },
                  required: ['id', 'criterionTitle', 'score', 'status', 'observationAr'],
                },
              },
              citationWeaknesses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    pageId: { type: Type.STRING },
                    pageNumber: { type: Type.NUMBER },
                    sectionTitle: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    category: { type: Type.STRING },
                    excerpt: { type: Type.STRING },
                    issueDescriptionAr: { type: Type.STRING },
                    remediationSuggestionAr: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'pageId',
                    'pageNumber',
                    'sectionTitle',
                    'severity',
                    'category',
                    'excerpt',
                    'issueDescriptionAr',
                    'remediationSuggestionAr',
                  ],
                },
              },
              argumentGaps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    pageId: { type: Type.STRING },
                    pageNumber: { type: Type.NUMBER },
                    sectionTitle: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    gapType: { type: Type.STRING },
                    targetExcerpt: { type: Type.STRING },
                    analysisAr: { type: Type.STRING },
                    strengtheningSuggestionAr: { type: Type.STRING },
                    suggestedRevisedExcerpt: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'pageId',
                    'pageNumber',
                    'sectionTitle',
                    'severity',
                    'gapType',
                    'targetExcerpt',
                    'analysisAr',
                    'strengtheningSuggestionAr',
                  ],
                },
              },
              preExportChecklist: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    labelAr: { type: Type.STRING },
                    passed: { type: Type.BOOLEAN },
                    detailAr: { type: Type.STRING },
                  },
                  required: ['id', 'labelAr', 'passed', 'detailAr'],
                },
              },
            },
            required: [
              'preExportVerdict',
              'verdictLabelAr',
              'overallReadinessScore',
              'documentationScore',
              'argumentRigourScore',
              'institutionalComplianceScore',
              'executiveVerdictSummaryAr',
              'criteriaEvaluations',
              'citationWeaknesses',
              'argumentGaps',
              'preExportChecklist',
            ],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
      const clamp = (v: unknown, fb = 76) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : fb;
      const pageLookup = new Map(sortedPages.map((p) => [p.pageId, p]));
      const validVerdicts = new Set([
        'ready_for_export',
        'minor_revisions_before_export',
        'blocked_until_revised',
      ]);
      const validCritStatuses = new Set(['compliant', 'needs_attention', 'non_compliant']);
      const validWeakCats = new Set([
        'حاشية ناقصة',
        'تجاوز حد المراجع',
        'ادعاء بلا عزو',
        'تكرار مرجع',
        'عدم اتساق النمط',
      ]);
      const validGapTypes = new Set([
        'حجة غير مبرهنة',
        'سرد وصفي دون تحليل',
        'قفزة استنتاجية',
        'غياب الرأي المقابل',
        'ضعف الربط بالفرضية',
      ]);

      const rawCriteria = Array.isArray(parsed.criteriaEvaluations) ? parsed.criteriaEvaluations : [];
      const rawWeaknesses = Array.isArray(parsed.citationWeaknesses) ? parsed.citationWeaknesses : [];
      const rawGaps = Array.isArray(parsed.argumentGaps) ? parsed.argumentGaps : [];
      const rawChecklist = Array.isArray(parsed.preExportChecklist) ? parsed.preExportChecklist : [];

      res.json({
        chapterId,
        chapterTitle,
        standardId,
        standardLabel: effectiveLabel,
        preExportVerdict: validVerdicts.has(String(parsed.preExportVerdict))
          ? String(parsed.preExportVerdict)
          : 'minor_revisions_before_export',
        verdictLabelAr: String(parsed.verdictLabelAr || 'ملاحظات مراجعة قبل التصدير النهائي'),
        overallReadinessScore: clamp(parsed.overallReadinessScore, 78),
        documentationScore: clamp(parsed.documentationScore, 77),
        argumentRigourScore: clamp(parsed.argumentRigourScore, 79),
        institutionalComplianceScore: clamp(parsed.institutionalComplianceScore, 80),
        executiveVerdictSummaryAr: String(parsed.executiveVerdictSummaryAr || ''),
        criteriaEvaluations: rawCriteria.slice(0, 6).map((c: Record<string, unknown>, idx) => ({
          id: String(c.id || `crit-${idx + 1}`),
          criterionTitle: String(c.criterionTitle || profile.criteriaTitles[idx] || `معيار ${toArabicIndicDigits(idx + 1)}`),
          score: clamp(c.score, 78),
          status: validCritStatuses.has(String(c.status)) ? String(c.status) : 'needs_attention',
          observationAr: String(c.observationAr || ''),
        })),
        citationWeaknesses: rawWeaknesses
          .slice(0, 8)
          .map((w: Record<string, unknown>, idx) => {
            const matched = pageLookup.get(String(w.pageId || '')) || sortedPages[idx % sortedPages.length];
            return {
              id: String(w.id || `cw-${idx + 1}`),
              pageId: matched.pageId,
              pageNumber: matched.pageNumber,
              sectionTitle: String(w.sectionTitle || matched.sectionTitle || `صفحة ${toArabicIndicDigits(matched.pageNumber)}`),
              severity: w.severity === 'critical' ? 'critical' : 'warning',
              category: validWeakCats.has(String(w.category)) ? String(w.category) : 'حاشية ناقصة',
              excerpt: String(w.excerpt || ''),
              issueDescriptionAr: String(w.issueDescriptionAr || ''),
              remediationSuggestionAr: String(w.remediationSuggestionAr || ''),
            };
          }),
        argumentGaps: rawGaps
          .slice(0, 6)
          .map((g: Record<string, unknown>, idx) => {
            const matched = pageLookup.get(String(g.pageId || '')) || sortedPages[idx % sortedPages.length];
            return {
              id: String(g.id || `ag-${idx + 1}`),
              pageId: matched.pageId,
              pageNumber: matched.pageNumber,
              sectionTitle: String(g.sectionTitle || matched.sectionTitle || `صفحة ${toArabicIndicDigits(matched.pageNumber)}`),
              severity: g.severity === 'critical' ? 'critical' : 'warning',
              gapType: validGapTypes.has(String(g.gapType)) ? String(g.gapType) : 'حجة غير مبرهنة',
              targetExcerpt: String(g.targetExcerpt || ''),
              analysisAr: String(g.analysisAr || ''),
              strengtheningSuggestionAr: String(g.strengtheningSuggestionAr || ''),
              ...(typeof g.suggestedRevisedExcerpt === 'string' && g.suggestedRevisedExcerpt.trim()
                ? { suggestedRevisedExcerpt: g.suggestedRevisedExcerpt.trim() }
                : {}),
            };
          }),
        preExportChecklist: rawChecklist.slice(0, 5).map((chk: Record<string, unknown>, idx) => ({
          id: String(chk.id || `chk-${idx + 1}`),
          labelAr: String(chk.labelAr || `فحص ${toArabicIndicDigits(idx + 1)}`),
          passed: Boolean(chk.passed),
          detailAr: String(chk.detailAr || ''),
        })),
        reviewedAt: new Date().toISOString(),
        usedLocalFallback: false,
      });
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr) || !process.env.GEMINI_API_KEY) {
        res.json(
          runLocalAcademicReviewSimulatorFallback({
            chapterId,
            chapterTitle,
            standardId,
            standardLabel: effectiveLabel,
            criteriaTitles: profile.criteriaTitles,
            pages: sortedPages,
            sources,
            citationStyle,
          })
        );
        return;
      }
      // Graceful fallback for resilience on any model call failure in simulator
      res.json(
        runLocalAcademicReviewSimulatorFallback({
          chapterId,
          chapterTitle,
          standardId,
          standardLabel: effectiveLabel,
          criteriaTitles: profile.criteriaTitles,
          pages: sortedPages,
          sources,
          citationStyle,
        })
      );
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 16c. Academic Terminology Extractor & Auto-Glossary Appendix Generator
type GlossaryPagePayload = {
  pageId: string;
  pageNumber: number;
  chapterTitle: string;
  sectionTitle: string;
  content: string;
  linkedSourceIds?: string[];
  footnotes?: Array<{ sourceId?: string; text?: string }>;
};

type GlossarySourcePayload = {
  id: string;
  title: string;
  authors?: string;
  year?: string;
  publisherOrJournal?: string;
  analyticalSummary?: string;
  extractedExcerpt?: string;
};

function computeGlossaryLetter(termAr: string, termEn?: string): string {
  const cleanAr = (termAr || '').replace(/^(ال)/, '').trim();
  const firstAr = cleanAr.charAt(0);
  if (/[\u0600-\u06FF]/.test(firstAr)) {
    if (firstAr === 'أ' || firstAr === 'إ' || firstAr === 'آ') return 'أ';
    return firstAr;
  }
  const cleanEn = (termEn || termAr || '').trim();
  const firstEn = cleanEn.charAt(0).toUpperCase();
  if (/[A-Z]/.test(firstEn)) return firstEn;
  return 'أ';
}

function sortGlossaryEntriesServer<
  T extends { termAr: string; termEn?: string; alphabetLetter: string }
>(entries: T[], sortMode: 'arabic_first' | 'english_first' | 'unified_alphabetical'): T[] {
  return [...entries].sort((a, b) => {
    const aIsEn = !/[\u0600-\u06FF]/.test(a.termAr) && Boolean(a.termEn || a.termAr);
    const bIsEn = !/[\u0600-\u06FF]/.test(b.termAr) && Boolean(b.termEn || b.termAr);
    if (sortMode === 'arabic_first' && aIsEn !== bIsEn) return aIsEn ? 1 : -1;
    if (sortMode === 'english_first' && aIsEn !== bIsEn) return aIsEn ? -1 : 1;
    const keyA = sortMode === 'english_first' ? (a.termEn || a.termAr) : a.termAr;
    const keyB = sortMode === 'english_first' ? (b.termEn || b.termAr) : b.termAr;
    return keyA.localeCompare(keyB, sortMode === 'english_first' ? 'en' : 'ar', { sensitivity: 'base' });
  });
}

function runLocalGlossaryExtractionFallback(params: {
  projectId: string;
  projectTitle: string;
  sortMode: 'arabic_first' | 'english_first' | 'unified_alphabetical';
  pages: GlossaryPagePayload[];
  sources: GlossarySourcePayload[];
}) {
  const { projectId, projectTitle, sortMode, pages, sources } = params;
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const candidateMap = new Map<
    string,
    {
      termAr: string;
      termEn?: string;
      definition: string;
      category: 'مفهوم نظري' | 'مصطلح منهجي' | 'إجراء تطبيقي' | 'مصطلح تخصصي';
      sourceId?: string;
      sourceCitation: string;
      isVerifiedSourceBacked: boolean;
      occurrencePages: Set<number>;
      chapterTitles: Set<string>;
    }
  >();

  const formatSrcCite = (s: GlossarySourcePayload) =>
    `${s.authors || 'مؤلف البحث'} (${s.year || 'د.ت'}). ${s.title}.`;

  // Extract terms in parentheses/quotes or "يُعرّف ... بأنه ..." and English terms like Term (English)
  const bilingualPattern = /([\u0600-\u06FF][\u0600-\u06FF\s]{3,42})\s*\(\s*([A-Za-z][A-Za-z\s-]{2,40})\s*\)/g;
  const quotedPattern = /«([\u0600-\u06FF][^»]{2,42})»/g;
  const defPattern = /(?:يُعرّف|تُعرّف|يُقصد بـ|مفهوم)\s+([\u0600-\u06FF\s]{3,35}?)\s+(?:بأنه|بأنها|على أنه|باعتباره)\s+([^.؛\n]{18,160})/g;

  pages.forEach((pg) => {
    const content = pg.content || '';
    const linkedIds = [
      ...(Array.isArray(pg.linkedSourceIds) ? pg.linkedSourceIds : []),
      ...(Array.isArray(pg.footnotes) ? pg.footnotes.map((f) => f.sourceId || '').filter(Boolean) : []),
    ];
    const matchedSource = linkedIds.map((id) => sourceMap.get(id)).find(Boolean) || sources[0];

    let m: RegExpExecArray | null;
    while ((m = defPattern.exec(content)) !== null) {
      const termAr = m[1].trim();
      const def = m[2].trim();
      if (termAr.length < 4 || termAr.split(/\s+/).length > 5) continue;
      const existing = candidateMap.get(termAr) || {
        termAr,
        definition: def,
        category: 'مفهوم نظري' as const,
        sourceId: matchedSource?.id,
        sourceCitation: matchedSource ? formatSrcCite(matchedSource) : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
        isVerifiedSourceBacked: Boolean(matchedSource),
        occurrencePages: new Set<number>(),
        chapterTitles: new Set<string>(),
      };
      existing.occurrencePages.add(pg.pageNumber);
      if (pg.chapterTitle) existing.chapterTitles.add(pg.chapterTitle);
      candidateMap.set(termAr, existing);
    }

    while ((m = bilingualPattern.exec(content)) !== null) {
      const termAr = m[1].trim().replace(/^(في|من|عن|على|إلى|و|ب)\s+/, '');
      const termEn = m[2].trim();
      if (termAr.length < 4 || termAr.split(/\s+/).length > 5) continue;
      const existing = candidateMap.get(termAr) || {
        termAr,
        termEn,
        definition: matchedSource?.analyticalSummary
          ? `مصطلح علمي (${termEn}) ورد توظيفه في سياق الدراسة استناداً إلى ${matchedSource.title}: ${matchedSource.analyticalSummary.slice(0, 140)}`
          : `مصطلح تخصصي (${termEn}) ورد تحليله وتوظيفه ضمن متن المبحث الحالي في المخطوط.`,
        category: 'مصطلح تخصصي' as const,
        sourceId: matchedSource?.id,
        sourceCitation: matchedSource ? formatSrcCite(matchedSource) : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
        isVerifiedSourceBacked: Boolean(matchedSource),
        occurrencePages: new Set<number>(),
        chapterTitles: new Set<string>(),
      };
      existing.occurrencePages.add(pg.pageNumber);
      if (pg.chapterTitle) existing.chapterTitles.add(pg.chapterTitle);
      candidateMap.set(termAr, existing);
    }

    while ((m = quotedPattern.exec(content)) !== null) {
      const termAr = m[1].trim();
      if (termAr.length < 4 || termAr.split(/\s+/).length > 4) continue;
      const existing = candidateMap.get(termAr) || {
        termAr,
        definition: matchedSource?.extractedExcerpt
          ? `مفهوم محوري أُبرز في المتن واستُند في تأصيله إلى ${matchedSource.title}.`
          : 'مصطلح مفاهيمي مبرز في المتن العلمي ويعبر عن دلالة إجرائية داخل البحث.',
        category: 'مفهوم نظري' as const,
        sourceId: matchedSource?.id,
        sourceCitation: matchedSource ? formatSrcCite(matchedSource) : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
        isVerifiedSourceBacked: Boolean(matchedSource),
        occurrencePages: new Set<number>(),
        chapterTitles: new Set<string>(),
      };
      existing.occurrencePages.add(pg.pageNumber);
      if (pg.chapterTitle) existing.chapterTitles.add(pg.chapterTitle);
      candidateMap.set(termAr, existing);
    }
  });

  // Also mine frequent Arabic academic compound bigrams if fewer than 6 terms found
  if (candidateMap.size < 6) {
    const nounStop = new Set(['الذي', 'التي', 'الذين', 'خلال', 'حيث', 'بين', 'على', 'ضمن', 'يمكن', 'تعتبر', 'يجب', 'هذه', 'ذلك']);
    const bigramCounts = new Map<string, { count: number; pages: Set<number>; chapters: Set<string>; src?: GlossarySourcePayload }>();
    pages.forEach((pg) => {
      const words = (pg.content || '').replace(/[^\u0600-\u06FF\s]/g, ' ').split(/\s+/).filter(Boolean);
      const linked = (pg.linkedSourceIds || []).map((id) => sourceMap.get(id)).find(Boolean) || sources[0];
      for (let i = 0; i < words.length - 1; i++) {
        const w1 = words[i];
        const w2 = words[i + 1];
        if (w1.startsWith('ال') && w2.startsWith('ال') && w1.length >= 4 && w2.length >= 4 && !nounStop.has(w1) && !nounStop.has(w2)) {
          const phrase = `${w1} ${w2}`;
          const cur = bigramCounts.get(phrase) || { count: 0, pages: new Set(), chapters: new Set(), src: linked };
          cur.count += 1;
          cur.pages.add(pg.pageNumber);
          if (pg.chapterTitle) cur.chapters.add(pg.chapterTitle);
          bigramCounts.set(phrase, cur);
        }
      }
    });
    Array.from(bigramCounts.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 10)
      .forEach(([phrase, info]) => {
        if (!candidateMap.has(phrase)) {
          candidateMap.set(phrase, {
            termAr: phrase,
            definition: info.src
              ? `مصطلح تحليلي متكرر في المخطوط تأسس إطارُه المرجعي بالاستناد إلى «${info.src.title}».`
              : 'مصطلح تخصصي متكرر في متن المخطوط ويستعمل بوصفه وحدة تحليلية أساسية.',
            category: 'مصطلح منهجي',
            sourceId: info.src?.id,
            sourceCitation: info.src ? formatSrcCite(info.src) : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
            isVerifiedSourceBacked: Boolean(info.src),
            occurrencePages: info.pages,
            chapterTitles: info.chapters,
          });
        }
      });
  }

  const rawEntries = Array.from(candidateMap.values())
    .slice(0, 28)
    .map((item, idx) => ({
      id: `gloss-${idx + 1}-${Date.now().toString(36)}`,
      termAr: item.termAr,
      ...(item.termEn ? { termEn: item.termEn } : {}),
      alphabetLetter: computeGlossaryLetter(item.termAr, item.termEn),
      category: item.category,
      definition: item.definition,
      ...(item.sourceId ? { sourceId: item.sourceId } : {}),
      sourceCitation: item.sourceCitation,
      isVerifiedSourceBacked: item.isVerifiedSourceBacked,
      occurrencePages: Array.from(item.occurrencePages).sort((a, b) => a - b),
      chapterTitles: Array.from(item.chapterTitles),
    }));

  const sorted = sortGlossaryEntriesServer(rawEntries, sortMode);
  return {
    projectId,
    projectTitle,
    sortMode,
    entries: sorted,
    totalExtracted: sorted.length,
    sourceBackedCount: sorted.filter((e) => e.isVerifiedSourceBacked).length,
    contextualOnlyCount: sorted.filter((e) => !e.isVerifiedSourceBacked).length,
    extractedAt: new Date().toISOString(),
    usedLocalFallback: true,
  };
}

app.post('/api/manuscript/glossary-extractor', async (req: Request, res: Response) => {
  try {
    const {
      projectId = '',
      projectTitle = '',
      field = '',
      citationStyle = 'arabic_academic',
      sortMode = 'arabic_first',
      maxTerms = 25,
      pages = [],
      sources = [],
    } = req.body as {
      projectId?: string;
      projectTitle?: string;
      field?: string;
      citationStyle?: string;
      sortMode?: 'arabic_first' | 'english_first' | 'unified_alphabetical';
      maxTerms?: number;
      pages?: GlossaryPagePayload[];
      sources?: GlossarySourcePayload[];
    };

    if (!Array.isArray(pages) || pages.length === 0) {
      res.status(400).json({
        error: 'يرجى تأليف صفحة واحدة على الأقل في المشروع قبل استخراج فهرس المصطلحات.',
      });
      return;
    }

    const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
    const sourceMap = new Map((sources || []).map((s) => [s.id, s]));

    const pagesExcerpt = sortedPages
      .slice(0, 22)
      .map(
        (pg) =>
          `[ص ${pg.pageNumber} | فصل: ${pg.chapterTitle} | مبحث: ${pg.sectionTitle} | مصادر الصفحة: ${(pg.linkedSourceIds || []).join(', ') || 'لا يوجد'}]\n${(pg.content || '').slice(0, 750)}`
      )
      .join('\n\n---\n\n');

    const sourcesListText = (sources || [])
      .slice(0, 30)
      .map(
        (s) =>
          `[SOURCE_ID: ${s.id}] ${s.authors || 'مؤلف غير محدد'} (${s.year || 'د.ت'}) — «${s.title}» (${s.publisherOrJournal || 'مصدر أكاديمي'})\nملخص/مقتبس: ${(s.analyticalSummary || s.extractedExcerpt || '').slice(0, 240)}`
      )
      .join('\n\n');

    const targetLimit = Math.max(8, Math.min(40, Number(maxTerms) || 25));

    const prompt = `أنت خبير معجمي وأكاديمي مكلف بإعداد «فهرس المصطلحات الأكاديمية» (Glossary Appendix) للمخطوط البحثي التالي:
- العنوان: «${projectTitle}» | التخصص: «${field || 'الدراسات الأكاديمية'}» | نمط التوثيق: ${citationStyle}
- عدد المصطلحات المطلوب استخلاصها: حتى ${targetLimit} مصطلحاً علمياً ومنهجياً جوهرياً ورد ذكرها فعلياً في صفحات البحث أدناه.

قائمة المراجع الموثّقة داخل المشروع حصراً (ممنوع منعاً باتاً اختلاق أي مرجع من خارجها):
${sourcesListText || 'لا توجد مراجع مسجلة في خزانة البحث؛ استخدم عندئذٍ التوصيف السياقي فقط واجعل isVerifiedSourceBacked = false.'}

نصوص صفحات البحث الممسوحة:
${pagesExcerpt}

قواعد صارمة لعدم الهلوسة والمصداقية العلمية:
1. استخرج المصطلحات الأكاديمية الحقيقية (مفاهيم نظرية، مصطلحات منهجية، إجراءات تطبيقية، مصطلحات تخصصية) التي ظهرت فعلاً في صفحات المخطوط أعلاه.
2. في الحقل definition: صُغ تعريفاً علمياً رصيناً ومكثفاً (جملتان واضحتان) مستمداً من المراجع الموثقة في قائمة المصادر أعلاه حين يكون المصطلح مسنداً إليها، مع تمرير SOURCE_ID الحقيقي للمرجع في sourceId وكتابة التوثيق في sourceCitation وجعل isVerifiedSourceBacked = true.
3. إذا ورد مصطلح جوهري في المتن ولم يرتبط صراحةً بأحد مصادر القائمة أعلاه، فاجعل sourceId فارغاً، واكتب في sourceCitation العبارة الدقيقة: «تعريف مستخلص من سياق المخطوط دون مصدر مربوط»، واجعل isVerifiedSourceBacked = false. لا تخترع مرجعاً أبداً!
4. سجّل في occurrencePages أرقام الصفحات الحقيقية التي ورد فيها المصطلح أعلاه، وفي chapterTitles أسماء الفصول التي ظهر بها.
5. أرجِع مصفوفة entries في JSON (كل عنصر يحوي: id, termAr, termEn, category ['مفهوم نظري' | 'مصطلح منهجي' | 'إجراء تطبيقي' | 'مصطلح تخصصي'], definition, sourceId, sourceCitation, isVerifiedSourceBacked, occurrencePages, chapterTitles).`;

    try {
      const ai = getGeminiClient();
      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              entries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    termAr: { type: Type.STRING },
                    termEn: { type: Type.STRING },
                    category: { type: Type.STRING },
                    definition: { type: Type.STRING },
                    sourceId: { type: Type.STRING },
                    sourceCitation: { type: Type.STRING },
                    isVerifiedSourceBacked: { type: Type.BOOLEAN },
                    occurrencePages: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                    chapterTitles: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'id',
                    'termAr',
                    'category',
                    'definition',
                    'sourceCitation',
                    'isVerifiedSourceBacked',
                    'occurrencePages',
                    'chapterTitles',
                  ],
                },
              },
            },
            required: ['entries'],
          },
        },
      });

      const parsed = safeParseJson<{ entries?: Array<Record<string, unknown>> }>(response.text, {});
      const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
      if (rawEntries.length === 0) {
        res.json(
          runLocalGlossaryExtractionFallback({
            projectId,
            projectTitle,
            sortMode,
            pages: sortedPages,
            sources,
          })
        );
        return;
      }

      const validCats = new Set(['مفهوم نظري', 'مصطلح منهجي', 'إجراء تطبيقي', 'مصطلح تخصصي']);
      const normalized = rawEntries.slice(0, targetLimit).map((item, idx) => {
        const termAr = String(item.termAr || '').trim() || `مصطلح ${toArabicIndicDigits(idx + 1)}`;
        const termEn = typeof item.termEn === 'string' && item.termEn.trim() ? item.termEn.trim() : undefined;
        const matchedSource = item.sourceId ? sourceMap.get(String(item.sourceId).trim()) : undefined;
        const verified = Boolean(matchedSource);
        const occPages = Array.isArray(item.occurrencePages)
          ? Array.from(
              new Set(
                item.occurrencePages
                  .map((n) => Number(n))
                  .filter((n) => Number.isFinite(n) && n > 0)
              )
            ).sort((a, b) => a - b)
          : [sortedPages[0]?.pageNumber || 1];

        return {
          id: String(item.id || `gloss-${idx + 1}`),
          termAr,
          ...(termEn ? { termEn } : {}),
          alphabetLetter: computeGlossaryLetter(termAr, termEn),
          category: (validCats.has(String(item.category))
            ? String(item.category)
            : 'مصطلح تخصصي') as 'مفهوم نظري' | 'مصطلح منهجي' | 'إجراء تطبيقي' | 'مصطلح تخصصي',
          definition: String(item.definition || ''),
          ...(matchedSource ? { sourceId: matchedSource.id } : {}),
          sourceCitation: matchedSource
            ? `${matchedSource.authors || 'مؤلف البحث'} (${matchedSource.year || 'د.ت'}). ${matchedSource.title}.`
            : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
          isVerifiedSourceBacked: verified,
          occurrencePages: occPages.length > 0 ? occPages : [sortedPages[0]?.pageNumber || 1],
          chapterTitles: Array.isArray(item.chapterTitles)
            ? Array.from(new Set(item.chapterTitles.map(String).filter(Boolean)))
            : [],
        };
      });

      const sortedEntries = sortGlossaryEntriesServer(normalized, sortMode);
      res.json({
        projectId,
        projectTitle,
        sortMode,
        entries: sortedEntries,
        totalExtracted: sortedEntries.length,
        sourceBackedCount: sortedEntries.filter((e) => e.isVerifiedSourceBacked).length,
        contextualOnlyCount: sortedEntries.filter((e) => !e.isVerifiedSourceBacked).length,
        extractedAt: new Date().toISOString(),
        usedLocalFallback: false,
      });
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr) || !process.env.GEMINI_API_KEY) {
        res.json(
          runLocalGlossaryExtractionFallback({
            projectId,
            projectTitle,
            sortMode,
            pages: sortedPages,
            sources,
          })
        );
        return;
      }
      res.json(
        runLocalGlossaryExtractionFallback({
          projectId,
          projectTitle,
          sortMode,
          pages: sortedPages,
          sources,
        })
      );
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 16d. Cognitive Map Semantic Network Enrichment Endpoint (D3 Network Graph)
app.post('/api/manuscript/cognitive-map-analyze', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      granularity = 'sections',
      nodes = [],
      candidatePairs = [],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      granularity?: 'sections' | 'chapters';
      nodes?: Array<{
        id: string;
        title: string;
        chapterTitle: string;
        wordCount: number;
        keyConcepts: string[];
        excerpt?: string;
      }>;
      candidatePairs?: Array<{
        sourceId: string;
        targetId: string;
        semanticSimilarity: number;
        linkType: string;
        sharedConcepts: string[];
      }>;
    };

    if (!Array.isArray(nodes) || nodes.length < 2) {
      res.status(400).json({
        error: 'يتطلب التحليل الدلالي للشبكة المعرفية وجود مبحثين أو فصلين على الأقل.',
      });
      return;
    }

    const ai = getGeminiClient();

    const nodesBrief = nodes
      .slice(0, 26)
      .map(
        (n, idx) =>
          `${idx + 1}. [NODE_ID: ${n.id}] «${n.title}» (ضمن: ${n.chapterTitle} | ${n.wordCount} كلمة)\n   المفاهيم المفتاحية: ${n.keyConcepts.join('، ') || 'غير محددة'}\n   مقتطف: ${(n.excerpt || '').slice(0, 320)}`
      )
      .join('\n\n');

    const pairsBrief = (candidatePairs || [])
      .slice(0, 24)
      .map(
        (p) =>
          `- [${p.sourceId} <-> ${p.targetId}] التشابه الحالي: ${Math.round(p.semanticSimilarity * 100)}% (${p.linkType}) | مفاهيم مشتركة: ${p.sharedConcepts.join('، ') || 'لا يوجد'}`
      )
      .join('\n');

    const prompt = `أنت مستشار منهجي متخصص في تحليل الشبكات الدلالية للأبحاث الأكاديمية (Cognitive & Semantic Network Mapping).
المشروع: «${projectTitle}» | التخصص: «${field || 'الدراسات الأكاديمية'}» | مستوى التحليل: ${granularity === 'chapters' ? 'الفصول' : 'المباحث والصفحات'}.

العُقد البحثية الحالية:
${nodesBrief}

الأزواج المرصودة إحصائياً:
${pairsBrief || 'تحليل أولي لجميع أزواج المباحث'}

المطلوب في JSON:
1. executiveDiagnosisAr: تشخيص منهجي دقيق (٣ جمل بالعربية الفصحى) لدرجة التماسك الدلالي العام في الشبكة البحثية، مع الإشارة لأبرز مواضع التداخل الموضوعي أو الانقطاع المفاهيمي.
2. suggestions: مصفوفة من ٤ إلى ٨ علاقات دلالية حرجة بين العُقد (استخدم NODE_ID الحقيقي الوارد أعلاه فقط دون تحريف!):
   - ركّز على كشف **التداخلات الموضوعية** (linkType = 'thematic_overlap')، أو **الروابط المفقودة** بين مبحثين ينبغي ربطهما نظرياً/منهجياً (linkType = 'missing_link')، أو **الترابطات المتينة** (linkType = 'strong_interrelation').
   - لكل علاقة:
     * sourceId (NODE_ID الأول)
     * targetId (NODE_ID الثاني)
     * linkType ('thematic_overlap' | 'missing_link' | 'strong_interrelation' | 'citation_bridge')
     * refinedSemanticSimilarity (رقم بين 0.05 و 0.96 يعكس القرب الدلالي الفعلي؛ مثلاً >0.55 للتداخل المرتفع، <0.20 للرابط المفقود)
     * rationaleAr (تفسير أكاديمي موجز لسبب التصنيف الدلالي)
     * bridgeSuggestionAr (توصية عملية لدمج/تفريق التداخل أو جسر الرابط المفقود)
     * bridgeExcerptDraft (عند linkType = 'missing_link': فقرة ربط انتقالية مختصرة رصينة من جملتين تربط المحورين؛ بدون اختلاق أي مراجع أو أرقام).`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveDiagnosisAr: { type: Type.STRING },
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sourceId: { type: Type.STRING },
                  targetId: { type: Type.STRING },
                  linkType: { type: Type.STRING },
                  refinedSemanticSimilarity: { type: Type.NUMBER },
                  rationaleAr: { type: Type.STRING },
                  bridgeSuggestionAr: { type: Type.STRING },
                  bridgeExcerptDraft: { type: Type.STRING },
                },
                required: [
                  'sourceId',
                  'targetId',
                  'linkType',
                  'refinedSemanticSimilarity',
                  'rationaleAr',
                ],
              },
            },
          },
          required: ['executiveDiagnosisAr', 'suggestions'],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const validIds = new Set(nodes.map((n) => n.id));
    const validTypes = new Set([
      'strong_interrelation',
      'thematic_overlap',
      'citation_bridge',
      'missing_link',
    ]);

    const rawSuggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
    const normalizedSuggestions = rawSuggestions
      .map((item: Record<string, unknown>) => {
        const sId = String(item.sourceId || '').trim();
        const tId = String(item.targetId || '').trim();
        if (!sId || !tId || sId === tId || !validIds.has(sId) || !validIds.has(tId)) return null;
        const simRaw = Number(item.refinedSemanticSimilarity);
        const sim = Number.isFinite(simRaw)
          ? Math.max(0.02, Math.min(0.98, Number(simRaw.toFixed(3))))
          : 0.35;
        return {
          sourceId: sId,
          targetId: tId,
          linkType: validTypes.has(String(item.linkType))
            ? String(item.linkType)
            : 'strong_interrelation',
          refinedSemanticSimilarity: sim,
          rationaleAr: String(item.rationaleAr || ''),
          ...(typeof item.bridgeSuggestionAr === 'string' && item.bridgeSuggestionAr.trim()
            ? { bridgeSuggestionAr: item.bridgeSuggestionAr.trim() }
            : {}),
          ...(typeof item.bridgeExcerptDraft === 'string' && item.bridgeExcerptDraft.trim()
            ? { bridgeExcerptDraft: item.bridgeExcerptDraft.trim() }
            : {}),
        };
      })
      .filter(Boolean);

    res.json({
      executiveDiagnosisAr: String(parsed.executiveDiagnosisAr || ''),
      suggestions: normalizedSuggestions,
      analyzedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 16e. Narrative Flow & Semantic Transition Analyzer Endpoint
app.post('/api/manuscript/narrative-flow-analyze', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      scope = 'chapters',
      transitions = [],
      units = [],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      scope?: 'chapters' | 'sections';
      transitions?: Array<{
        transitionId: string;
        fromChapterOrder: number;
        toChapterOrder: number;
        fromTitle: string;
        toTitle: string;
        semanticDistance: number;
        boundarySimilarity: number;
        hasTransitionMarker: boolean;
        status: string;
        sharedConcepts: string[];
        droppedConcepts: string[];
        introducedConcepts: string[];
        fromClosingExcerpt?: string;
        toOpeningExcerpt?: string;
      }>;
      units?: Array<{
        id: string;
        chapterOrder: number;
        title: string;
        keyConcepts: string[];
      }>;
    };

    if (!Array.isArray(transitions) || transitions.length === 0) {
      res.status(400).json({
        error: 'يتطلب تحليل تدفق السرد وجود انتقال واحد على الأقل بين فصلين أو مبحثين.',
      });
      return;
    }

    const ai = getGeminiClient();

    const unitsOverview = (units || [])
      .slice(0, 20)
      .map(
        (u, idx) =>
          `${idx + 1}. «${u.title}» (ف${u.chapterOrder}) — المفاهيم: ${(u.keyConcepts || []).join('، ') || 'غير محددة'}`
      )
      .join('\n');

    const transitionsBrief = transitions
      .slice(0, 14)
      .map(
        (t) =>
          `- [TRANSITION_ID: ${t.transitionId}] من «${t.fromTitle}» (ف${t.fromChapterOrder}) إلى «${t.toTitle}» (ف${t.toChapterOrder})
  التباعد الدلالي: ${Math.round(t.semanticDistance * 100)}% | تشابه نقطة الانتقال: ${Math.round(t.boundarySimilarity * 100)}% | علامة ربط لفظي: ${t.hasTransitionMarker ? 'نعم' : 'لا'}
  مفاهيم مشتركة: ${(t.sharedConcepts || []).join('، ') || 'لا يوجد'} | مفاهيم متوقفة: ${(t.droppedConcepts || []).join('، ') || 'لا يوجد'} | مفاهيم مستجدة: ${(t.introducedConcepts || []).join('، ') || 'لا يوجد'}
  خاتمة السابق: ${(t.fromClosingExcerpt || '').slice(0, 360)}
  استهلال اللاحق: ${(t.toOpeningExcerpt || '').slice(0, 360)}`
      )
      .join('\n\n');

    const prompt = `أنت مستشار أكاديمي متخصص في تحليل تدفق السرد البحثي والتماسك المنطقي للأطروحات والدراسات العلمية.
المشروع: «${projectTitle}» | التخصص: «${field || 'الدراسات الأكاديمية'}» | نطاق الفحص: ${scope === 'chapters' ? 'بين الفصول' : 'بين الصفحات والمباحث'}.

تسلسل الوحدات البحثية:
${unitsOverview || 'غير متاح'}

تفاصيل نقاط الانتقال المرصودة:
${transitionsBrief}

المطلوب إرجاع JSON دقيق:
1. executiveSummaryAr: تقييم علمي رصين (٢-٣ جمل) حول انسيابية السرد العام وتدرج الأفكار، مع التنبيه لأهم مواضع الانقطاع أو الانتقال المفاجئ.
2. suggestions: مصفوفة تغطي نقاط الانتقال الحرجة والمتوسطة (استخدم TRANSITION_ID الحقيقي فقط من القائمة أعلاه دون أي تعديل):
   - transitionId
   - fromChapterOrder
   - toChapterOrder
   - status ('smooth' | 'moderate_shift' | 'abrupt_jump') — قيّم منطقياً هل الانتقال فعلاً مفاجئ/غير منطقي أم سلس.
   - illogicalRiskReasonAr: تفسير علمي موجز لسبب الانقطاع الفكري أو القفزة الدلالية إن وُجدت (أو سبب تماسك الانتقال).
   - recommendedBridgeAr: توصية تحريرية واضحة لكيفية التمهيد للفكرة التالية.
   - bridgeParagraphDraft: فقرة تمهيدية انتقالية رصينة (جملتان إلى ثلاث جمل بالعربية الفصحى الأكاديمية) تصلح للإدراج المباشر في مستهل القسم المستهدف لربط الفكرة السابقة باللاحقة بسلاسة دون اختلاق أي مراجع أو أرقام.`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummaryAr: { type: Type.STRING },
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  transitionId: { type: Type.STRING },
                  fromChapterOrder: { type: Type.INTEGER },
                  toChapterOrder: { type: Type.INTEGER },
                  status: { type: Type.STRING },
                  illogicalRiskReasonAr: { type: Type.STRING },
                  recommendedBridgeAr: { type: Type.STRING },
                  bridgeParagraphDraft: { type: Type.STRING },
                },
                required: [
                  'transitionId',
                  'fromChapterOrder',
                  'toChapterOrder',
                  'status',
                  'illogicalRiskReasonAr',
                  'recommendedBridgeAr',
                  'bridgeParagraphDraft',
                ],
              },
            },
          },
          required: ['executiveSummaryAr', 'suggestions'],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const validIds = new Set(transitions.map((t) => t.transitionId));
    const validStatuses = new Set(['smooth', 'moderate_shift', 'abrupt_jump']);

    const rawSuggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
    const normalizedSuggestions = rawSuggestions
      .map((item: Record<string, unknown>) => {
        const tid = String(item.transitionId || '').trim();
        if (!tid || !validIds.has(tid)) return null;
        return {
          transitionId: tid,
          fromChapterOrder: Number(item.fromChapterOrder) || 1,
          toChapterOrder: Number(item.toChapterOrder) || 2,
          status: validStatuses.has(String(item.status))
            ? String(item.status)
            : 'moderate_shift',
          illogicalRiskReasonAr: String(item.illogicalRiskReasonAr || '').trim(),
          recommendedBridgeAr: String(item.recommendedBridgeAr || '').trim(),
          bridgeParagraphDraft: String(item.bridgeParagraphDraft || '').trim(),
        };
      })
      .filter(Boolean);

    res.json({
      executiveSummaryAr: String(parsed.executiveSummaryAr || ''),
      suggestions: normalizedSuggestions,
      analyzedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 16f. Quote Verification Agent Endpoint (Direct Quotes vs Library Reference Data)
app.post('/api/manuscript/quote-verify-analyze', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      citationStyle = 'arabic_academic',
      candidates = [],
      librarySources = [],
    } = req.body as {
      projectTitle?: string;
      citationStyle?: string;
      candidates?: Array<{
        findingId: string;
        pageNumber: number;
        chapterTitle: string;
        quoteText: string;
        surroundingContext: string;
        linkedFootnoteMarker?: string;
        linkedFootnoteText?: string;
        matchedSourceTitle?: string;
        matchedSourceAuthors?: string;
        matchedSourceYear?: string;
        libraryRecordedQuote?: string;
        libraryRecordedPageRef?: string;
        initialIssueTitleAr?: string;
      }>;
      librarySources?: Array<{
        id: string;
        title: string;
        authors: string;
        year?: string;
        keyQuotes?: Array<{ quote: string; locationOrPage?: string }>;
      }>;
    };

    if (!Array.isArray(candidates) || candidates.length === 0) {
      res.status(400).json({
        error: 'لا توجد اقتباسات مباشرة مرشحة للفحص في المتن.',
      });
      return;
    }

    const ai = getGeminiClient();

    const libraryBrief = (librarySources || [])
      .slice(0, 25)
      .map(
        (s, idx) =>
          `${idx + 1}. «${s.title}» | المؤلف: ${s.authors} | السنة: ${s.year || 'غير مسجلة'}${
            s.keyQuotes && s.keyQuotes.length > 0
              ? `\n   شواهد محفوظة: ${s.keyQuotes
                  .slice(0, 3)
                  .map((kq) => `«${kq.quote.slice(0, 180)}» (${kq.locationOrPage || 'بلا ص'})`)
                  .join(' | ')}`
              : ''
          }`
      )
      .join('\n');

    const candidatesBrief = candidates
      .slice(0, 16)
      .map(
        (c) =>
          `- [FINDING_ID: ${c.findingId}] (ص ${c.pageNumber} · ${c.chapterTitle})
  الاقتباس في المتن: «${c.quoteText.slice(0, 380)}»
  السياق المحيط: ${c.surroundingContext.slice(0, 260)}
  الحاشية المربوطة: ${c.linkedFootnoteMarker || 'لا يوجد'} — ${c.linkedFootnoteText || 'بدون نص حاشية'}
  المصدر المربوط بالمكتبة: ${c.matchedSourceTitle || 'غير مربوط'} | المؤلف المسجل: ${c.matchedSourceAuthors || '—'} | السنة المسجلة: ${c.matchedSourceYear || '—'}
  النص المحفوظ في المكتبة: ${c.libraryRecordedQuote ? `«${c.libraryRecordedQuote.slice(0, 360)}» (${c.libraryRecordedPageRef || 'بلا ص'})` : 'غير متوفر'}`
      )
      .join('\n\n');

    const prompt = `أنت وكيل فحص اقتباسات وأمانة علمية متخصص في تدقيق مطابقة الاقتباسات المباشرة مع البيانات المرجعية المحفوظة في مكتبة الباحث.
المشروع: «${projectTitle}» | نظام التوثيق: ${citationStyle}.

مكتبة المصادر المسجلة:
${libraryBrief || 'لا توجد مصادر'}

الاقتباسات المرشحة للتدقيق:
${candidatesBrief}

المطلوب في JSON:
1. summaryAr: خلاصة مهنية (٢-٣ جمل) حول حالة سلامة الاقتباسات المباشرة في البحث، موضحاً أبرز حالات التضارب النصي أو المرجعي.
2. findings: مصفوفة تغطي الاقتباسات المذكورة أعلاه (استخدم FINDING_ID الحقيقي فقط):
   - findingId
   - verdict: اختر بدقة من ('confirmed_conflict' | 'subtle_distortion' | 'verified_paraphrase' | 'verified_exact'):
     * confirmed_conflict: تضارب صريح في النص المقتبس أو سنة النشر أو المؤلف أو رقم الصفحة أو نسبة الاقتباس لمصدر خطأ.
     * subtle_distortion: تحريف دلالي أو حذف مخل أو تغيير في النفي/الشرط مقارنة بالشاهد المسجل في المكتبة.
     * verified_paraphrase: اختلاف طفيف في علامات الترقيم أو التشكيل دون إخلال بالمعنى.
     * verified_exact: مطابق نصاً وتوثيقاً لبيانات المكتبة.
   - discrepancyExplanationAr: شرح دقيق وعملي لوجه التضارب أو سبب المطابقة.
   - suggestedCorrectedQuote: (اختياري؛ أدرجه فقط إذا لزم تصحيح نص الاقتباس ليطابق النص المحفوظ في المكتبة حرفياً).
   - suggestedCorrectedFootnoteText: (اختياري؛ أدرجه إذا كان هناك خطأ في اسم المؤلف أو السنة أو عنوان المرجع داخل الحاشية).
   - suggestedCorrectedPageRef: (اختياري؛ أدرجه إذا اختلف رقم الصفحة عن الموضع المحفوظ في المكتبة).`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summaryAr: { type: Type.STRING },
            findings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  findingId: { type: Type.STRING },
                  verdict: { type: Type.STRING },
                  discrepancyExplanationAr: { type: Type.STRING },
                  suggestedCorrectedQuote: { type: Type.STRING },
                  suggestedCorrectedFootnoteText: { type: Type.STRING },
                  suggestedCorrectedPageRef: { type: Type.STRING },
                },
                required: ['findingId', 'verdict', 'discrepancyExplanationAr'],
              },
            },
          },
          required: ['summaryAr', 'findings'],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const validIds = new Set(candidates.map((c) => c.findingId));
    const validVerdicts = new Set([
      'confirmed_conflict',
      'subtle_distortion',
      'verified_paraphrase',
      'verified_exact',
    ]);

    const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
    const normalizedFindings = rawFindings
      .map((item: Record<string, unknown>) => {
        const fid = String(item.findingId || '').trim();
        if (!fid || !validIds.has(fid)) return null;
        return {
          findingId: fid,
          verdict: validVerdicts.has(String(item.verdict))
            ? String(item.verdict)
            : 'confirmed_conflict',
          discrepancyExplanationAr: String(item.discrepancyExplanationAr || '').trim(),
          ...(typeof item.suggestedCorrectedQuote === 'string' && item.suggestedCorrectedQuote.trim()
            ? { suggestedCorrectedQuote: item.suggestedCorrectedQuote.trim() }
            : {}),
          ...(typeof item.suggestedCorrectedFootnoteText === 'string' &&
          item.suggestedCorrectedFootnoteText.trim()
            ? { suggestedCorrectedFootnoteText: item.suggestedCorrectedFootnoteText.trim() }
            : {}),
          ...(typeof item.suggestedCorrectedPageRef === 'string' &&
          item.suggestedCorrectedPageRef.trim()
            ? { suggestedCorrectedPageRef: item.suggestedCorrectedPageRef.trim() }
            : {}),
        };
      })
      .filter(Boolean);

    res.json({
      summaryAr: String(parsed.summaryAr || ''),
      findings: normalizedFindings,
      analyzedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 17. Qualitative Studies Concept & Opening-Sentence Linker
app.post('/api/manuscript/qualitative-concept-link', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      documentType = 'book',
      citationStyle = 'arabic_academic',
      linkingIntent = 'chapter_opening',
      targetScopeLabel = '',
      targetChapterTitle = '',
      targetChapterObjective = '',
      currentOpeningExcerpt = '',
      focusConceptKeyword = '',
      sources = [],
    } = req.body as {
      projectTitle?: string;
      field?: string;
      documentType?: string;
      citationStyle?: string;
      linkingIntent?: 'chapter_opening' | 'thematic_bridge' | 'comparative_synthesis' | 'gap_framing';
      targetScopeLabel?: string;
      targetChapterTitle?: string;
      targetChapterObjective?: string;
      currentOpeningExcerpt?: string;
      focusConceptKeyword?: string;
      sources?: Array<{
        id: string;
        title: string;
        authors: string;
        year?: string;
        publisherOrJournal?: string;
        methodologyTag?: string;
        analyticalSummary?: string;
        extractedExcerpt?: string;
        keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
      }>;
    };

    if (!Array.isArray(sources) || sources.length === 0) {
      res.status(400).json({
        error: 'يرجى تحديد دراسة واحدة على الأقل من قائمة المصادر المتاحة لاستخلاص المفاهيم وصياغة الجمل الافتتاحية.',
      });
      return;
    }

    const intentGuidanceMap: Record<string, { label: string; instruction: string }> = {
      chapter_opening: {
        label: 'جملة افتتاحية تأسيسية لمستهل الفصل أو المبحث',
        instruction:
          'صُغ جملاً افتتاحية رصينة تصلح لبدء الفصل أو المبحث، وتُرسّخ الإطار المفاهيمي مباشرة انطلاقاً من طروحات الدراسات النوعية المحددة.',
      },
      thematic_bridge: {
        label: 'جملة ربط موضوعي تنتقل بين الظاهرة والإطار المفاهيمي',
        instruction:
          'صُغ جملاً انتقالية تربط بسلاسة بين تمهيد الباحث أو الجملة الافتتاحية الحالية والمحاور الموضوعية التي كشفت عنها الدراسات النوعية.',
      },
      comparative_synthesis: {
        label: 'افتتاحية تركيبية تقارن بين اتجاهات الدراسات النوعية',
        instruction:
          'صُغ جملاً تبرز التقارب أو التباين التفسيري بين الدراسات النوعية المحددة بلغة أكاديمية مقارنة ورصينة.',
      },
      gap_framing: {
        label: 'افتتاحية تأطير الفجوة البحثية من نتائج الدراسات النوعية',
        instruction:
          'صُغ جملاً تبدأ بتلخيص ما توصلت إليه الدراسات النوعية المختارة ثم تنفتح منهجياً على الفجوة البحثية التي يعالجها هذا المبحث.',
      },
    };

    const chosenIntent = intentGuidanceMap[linkingIntent] || intentGuidanceMap.chapter_opening;
    const boundedSources = sources.slice(0, 12);
    const sourceLookup = new Map(boundedSources.map((s) => [s.id, s]));

    const sourcesBrief = boundedSources
      .map((s, idx) => {
        const quotes = (s.keyQuotes || [])
          .slice(0, 4)
          .map((q) => `  * «${(q.quote || '').slice(0, 280)}» ${q.locationOrPage ? `(${q.locationOrPage})` : ''} ${q.contextNote ? `— ${q.contextNote}` : ''}`)
          .join('\n');
        return [
          `[SOURCE_ID: ${s.id}] (${idx + 1}) ${s.title}`,
          `المؤلفون: ${s.authors || 'غير محدد'} | السنة: ${s.year || 'د.ت'} | الجهة/الدورية: ${s.publisherOrJournal || '—'} | التصنيف المنهجي: ${s.methodologyTag || 'دراسة نوعية'}`,
          s.analyticalSummary ? `الملخص التحليلي: ${s.analyticalSummary.slice(0, 550)}` : '',
          s.extractedExcerpt ? `مقتطف نصي: ${s.extractedExcerpt.slice(0, 500)}` : '',
          quotes ? `الاقتباسات والشواهد:\n${quotes}` : '',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n---\n\n');

    const ai = getGeminiClient();

    const prompt = `أنت خبير منهجي في تحليل الدراسات النوعية (Qualitative Synthesis) وصياغة الاستهلالات والجمل الافتتاحية الأكاديمية بالعربية الفصحى.

بيانات المخطوط المستهدف:
- عنوان المشروع: "${projectTitle}"
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType} | نظام التوثيق: ${citationStyle}
- النطاق المستهدف: ${targetScopeLabel || 'المخطوط الحالي'}
${targetChapterTitle ? `- الفصل المستهدف: "${targetChapterTitle}" (الهدف: ${targetChapterObjective || 'غير محدد'})` : ''}
${currentOpeningExcerpt ? `- الجملة/الفقرة الافتتاحية الحالية في الصفحة:\n"${currentOpeningExcerpt.slice(0, 450)}"` : '- لا توجد جملة افتتاحية مكتوبة بعد في هذا الموضع.'}
${focusConceptKeyword ? `- المحور المفاهيمي المطلوب التركيز عليه: "${focusConceptKeyword}"` : ''}

نوع الربط المطلوب: **${chosenIntent.label}**
التوجيه الصياغي: ${chosenIntent.instruction}

الدراسات المتاحة من قائمة مصادر الباحث (التزم بها حرفياً ولا تختلق أي مصدر أو مؤلف غير وارد هنا):
${sourcesBrief}

المطلوب في JSON:
1. synthesisOverview: فقرة تحليلية موجزة (٣-٤ جمل) تلخص الخيط المفاهيمي الجامع بين هذه الدراسات بالنسبة لموضوع البحث.
2. detectedMethodologyProfile: توصيف منهجي موجز لطبيعة المناهج النوعية في المصادر المحددة (مثل: دراسة حالة، تحليل موضوعي، نظرية مجذرة، فينومينولوجيا).
3. concepts: من ٣ إلى ٥ مفاهيم محورية مستخلصة فعلياً من المصادر أعلاه:
   - id, conceptArabic, conceptEnglish (اختياري), theoreticalDefinition (تعريف مفاهيمي دقيق في ٢-٣ جمل), relationType ('convergence' | 'divergence' | 'complementarity'), relationLabel (مثل: "تقارب مفاهيمي" أو "تكامل تفسيري" أو "تباين منهجي"),
   - evidenceBySource: مصفوفة تربط هذا المفهوم بالمصادر الحقيقية أعلاه باستخدام SOURCE_ID الدقيق فقط: { sourceId, sourceTitle, authors, year, evidenceNote }.
4. openingSentences: 4 خيارات متمايزة لجمل افتتاحية أكاديمية جاهزة للإدراج في بداية الصفحة أو الفصل:
   - id, patternLabel (مثل: "استهلال مفاهيمي تأسيسي"، "استهلال مقارن بين الدراسات"، "استهلال تأطير الفجوة"، "جسر ربط موضوعي"),
   - openingSentence: نص عربي فصيح رصين (جملتان إلى ثلاث جمل متماسكة خالية من الكليشيهات، تدمج المفاهيم المستخلصة بأسلوب بحثي بشري وتذكر أسماء الباحثين ضمنياً عند الاقتضاء دون وضع أرقام حواشٍ عشوائية),
   - linkedConcepts: أسماء المفاهيم المدمجة في هذه الجملة,
   - linkedSourceIds: مصفوفة تحتوي فقط على قيم SOURCE_ID الحقيقية المستندة إليها هذه الجملة (بحد أقصى ٣ مصادر للخيار الواحد لاحترام ضابط الصفحة),
   - pedagogicalRationale: شرح موجز (١-٢ جملة) لوظيفة هذه الجملة الافتتاحية في البناء الأكاديمي,
   - suggestedInsertMode: 'prepend_opening' أو 'append_bridge'.`;

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            synthesisOverview: { type: Type.STRING },
            detectedMethodologyProfile: { type: Type.STRING },
            concepts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  conceptArabic: { type: Type.STRING },
                  conceptEnglish: { type: Type.STRING },
                  theoreticalDefinition: { type: Type.STRING },
                  relationType: { type: Type.STRING },
                  relationLabel: { type: Type.STRING },
                  evidenceBySource: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        sourceId: { type: Type.STRING },
                        sourceTitle: { type: Type.STRING },
                        authors: { type: Type.STRING },
                        year: { type: Type.STRING },
                        evidenceNote: { type: Type.STRING },
                      },
                      required: ['sourceId', 'sourceTitle', 'authors', 'evidenceNote'],
                    },
                  },
                },
                required: [
                  'id',
                  'conceptArabic',
                  'theoreticalDefinition',
                  'relationType',
                  'relationLabel',
                  'evidenceBySource',
                ],
              },
            },
            openingSentences: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  patternLabel: { type: Type.STRING },
                  openingSentence: { type: Type.STRING },
                  linkedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                  linkedSourceIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                  pedagogicalRationale: { type: Type.STRING },
                  suggestedInsertMode: { type: Type.STRING },
                },
                required: [
                  'id',
                  'patternLabel',
                  'openingSentence',
                  'linkedConcepts',
                  'linkedSourceIds',
                  'pedagogicalRationale',
                  'suggestedInsertMode',
                ],
              },
            },
          },
          required: [
            'synthesisOverview',
            'detectedMethodologyProfile',
            'concepts',
            'openingSentences',
          ],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(response.text, {});
    const validRelations = new Set(['convergence', 'divergence', 'complementarity']);
    const rawConcepts = Array.isArray(parsed.concepts) ? parsed.concepts : [];
    const rawSentences = Array.isArray(parsed.openingSentences) ? parsed.openingSentences : [];

    const concepts = rawConcepts.slice(0, 6).map((c: Record<string, unknown>, idx) => {
      const rel = validRelations.has(String(c.relationType)) ? String(c.relationType) : 'complementarity';
      const rawEvidence = Array.isArray(c.evidenceBySource) ? c.evidenceBySource : [];
      const groundedEvidence = rawEvidence
        .map((ev: Record<string, unknown>) => {
          const sid = String(ev.sourceId || '');
          const realSource = sourceLookup.get(sid);
          if (!realSource) return null;
          return {
            sourceId: realSource.id,
            sourceTitle: realSource.title,
            authors: realSource.authors || String(ev.authors || ''),
            year: realSource.year || String(ev.year || ''),
            evidenceNote: String(ev.evidenceNote || ''),
          };
        })
        .filter(Boolean);

      return {
        id: String(c.id || `concept-${idx + 1}`),
        conceptArabic: String(c.conceptArabic || ''),
        conceptEnglish: c.conceptEnglish ? String(c.conceptEnglish) : '',
        theoreticalDefinition: String(c.theoreticalDefinition || ''),
        relationType: rel,
        relationLabel: String(
          c.relationLabel ||
            (rel === 'convergence' ? 'تقارب مفاهيمي' : rel === 'divergence' ? 'تباين منهجي' : 'تكامل تفسيري')
        ),
        evidenceBySource: groundedEvidence,
      };
    });

    const openingSentences = rawSentences.slice(0, 5).map((o: Record<string, unknown>, idx) => {
      const rawIds = Array.isArray(o.linkedSourceIds) ? o.linkedSourceIds.map(String) : [];
      const groundedIds = Array.from(
        new Set(rawIds.filter((sid) => sourceLookup.has(sid)))
      ).slice(0, 3);
      // Ensure at least one valid source id if all hallucinated
      const finalSourceIds =
        groundedIds.length > 0
          ? groundedIds
          : boundedSources.slice(0, Math.min(2, boundedSources.length)).map((s) => s.id);

      return {
        id: String(o.id || `open-${idx + 1}`),
        patternLabel: String(o.patternLabel || `نموذج افتتاحي ${toArabicIndicDigits(idx + 1)}`),
        openingSentence: String(o.openingSentence || ''),
        linkedConcepts: Array.isArray(o.linkedConcepts) ? o.linkedConcepts.map(String).slice(0, 5) : [],
        linkedSourceIds: finalSourceIds,
        pedagogicalRationale: String(o.pedagogicalRationale || ''),
        suggestedInsertMode:
          o.suggestedInsertMode === 'append_bridge' ? 'append_bridge' : 'prepend_opening',
      };
    });

    res.json({
      synthesisOverview: String(parsed.synthesisOverview || ''),
      detectedMethodologyProfile: String(parsed.detectedMethodologyProfile || 'تحليل نوعي مركب'),
      concepts,
      openingSentences,
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 18. Zotero Library Direct Import & Bibliographic Parsers (Web API v3 + CSL-JSON / BibTeX / RIS)
function mapZoteroItemTypeToCredibility(
  itemType: string
): 'peer_reviewed' | 'institutional' | 'preprint' | 'uploaded_primary' {
  const t = (itemType || '').toLowerCase();
  if (
    t.includes('journal') ||
    t === 'jour' ||
    t === 'article' ||
    t.includes('conference') ||
    t === 'inproceedings' ||
    t === 'cpaper'
  ) {
    return 'peer_reviewed';
  }
  if (t.includes('preprint') || t.includes('manuscript')) {
    return 'preprint';
  }
  return 'institutional';
}

function normalizeYearString(rawDate: string): string {
  const m = String(rawDate || '').match(/(1[5-9]\d{2}|20\d{2})/);
  return m ? m[1] : String(rawDate || '').trim().slice(0, 20);
}

function normalizeDoiOrUrl(doi?: string, url?: string): string {
  const cleanDoi = String(doi || '').trim();
  if (cleanDoi) {
    if (/^https?:\/\//i.test(cleanDoi)) return cleanDoi.slice(0, 600);
    return `https://doi.org/${cleanDoi.replace(/^doi:\s*/i, '')}`.slice(0, 600);
  }
  return String(url || '').trim().slice(0, 600);
}

function detectBibLanguage(title: string, abstractText: string): 'ar' | 'foreign' {
  return /[\u0600-\u06FF]/.test(`${title} ${abstractText}`) ? 'ar' : 'foreign';
}

function normalizeZoteroApiItem(rawItem: Record<string, unknown>) {
  const data = (rawItem.data || rawItem) as Record<string, unknown>;
  const itemType = String(data.itemType || 'document');
  if (itemType === 'attachment' || itemType === 'note' || itemType === 'annotation') {
    return null;
  }

  const title = String(data.title || data.shortTitle || '').trim();
  if (!title) return null;

  const creators = Array.isArray(data.creators) ? data.creators : [];
  const authorNames = creators
    .map((c: Record<string, unknown>) => {
      if (c.name) return String(c.name).trim();
      const first = String(c.firstName || '').trim();
      const last = String(c.lastName || '').trim();
      return last && first ? `${last}, ${first}` : last || first;
    })
    .filter(Boolean);

  const authors = authorNames.join('؛ ') || 'مؤلف غير محدد';
  const year = normalizeYearString(String(data.date || ''));
  const publicationPlace = String(data.place || '').trim().slice(0, 200);

  const venueBase = String(
    data.publicationTitle ||
      data.bookTitle ||
      data.proceedingsTitle ||
      data.university ||
      data.institution ||
      data.publisher ||
      ''
  ).trim();
  const volIssueParts = [
    data.volume ? `مج ${data.volume}` : '',
    data.issue ? `ع ${data.issue}` : '',
    data.pages ? `ص ${data.pages}` : '',
  ]
    .filter(Boolean)
    .join('، ');
  const publisherOrJournal = [venueBase, volIssueParts].filter(Boolean).join(' — ').slice(0, 300);

  const doiOrUrl = normalizeDoiOrUrl(String(data.DOI || ''), String(data.url || ''));
  const analyticalSummary = String(data.abstractNote || '').trim().slice(0, 6000);
  const rawTags = Array.isArray(data.tags)
    ? data.tags.map((t: Record<string, unknown>) => String(t.tag || '')).filter(Boolean)
    : [];
  const collectionKeys = Array.isArray(data.collections)
    ? data.collections.map(String).filter(Boolean)
    : [];

  return {
    zoteroKey: String(rawItem.key || data.key || `z_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    itemType,
    title: title.slice(0, 500),
    authors: authors.slice(0, 400),
    year,
    publicationPlace,
    publisherOrJournal: publisherOrJournal || 'مكتبة Zotero',
    doiOrUrl,
    analyticalSummary,
    language: detectBibLanguage(title, analyticalSummary),
    credibilityLevel: mapZoteroItemTypeToCredibility(itemType),
    tags: rawTags.slice(0, 10),
    collectionKeys,
  };
}

function parseBibtexEntries(rawText: string) {
  const results: ReturnType<typeof normalizeZoteroApiItem>[] = [];
  const entryStarts: number[] = [];
  const startRegex = /@([a-zA-Z]+)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = startRegex.exec(rawText)) !== null) {
    const entryType = match[1].toLowerCase();
    if (entryType === 'comment' || entryType === 'preamble' || entryType === 'string') continue;
    entryStarts.push(match.index);
  }

  for (let i = 0; i < entryStarts.length; i++) {
    const startIdx = entryStarts[i];
    const openBraceIdx = rawText.indexOf('{', startIdx);
    if (openBraceIdx === -1) continue;

    let depth = 0;
    let endIdx = rawText.length;
    for (let pos = openBraceIdx; pos < rawText.length; pos++) {
      const ch = rawText[pos];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = pos;
          break;
        }
      }
    }

    const headerType = rawText.slice(startIdx + 1, openBraceIdx).trim().toLowerCase();
    const inner = rawText.slice(openBraceIdx + 1, endIdx);
    const firstComma = inner.indexOf(',');
    if (firstComma === -1) continue;

    const citeKey = inner.slice(0, firstComma).trim();
    const body = inner.slice(firstComma + 1);
    const fields: Record<string, string> = {};

    let idx = 0;
    while (idx < body.length) {
      while (idx < body.length && /[\s,]/.test(body[idx])) idx += 1;
      if (idx >= body.length) break;
      const eqIdx = body.indexOf('=', idx);
      if (eqIdx === -1) break;
      const key = body.slice(idx, eqIdx).trim().toLowerCase();
      idx = eqIdx + 1;
      while (idx < body.length && /\s/.test(body[idx])) idx += 1;
      if (idx >= body.length) break;

      let value = '';
      if (body[idx] === '{') {
        let fDepth = 0;
        const valStart = idx + 1;
        while (idx < body.length) {
          if (body[idx] === '{') fDepth += 1;
          else if (body[idx] === '}') {
            fDepth -= 1;
            if (fDepth === 0) {
              value = body.slice(valStart, idx);
              idx += 1;
              break;
            }
          }
          idx += 1;
        }
      } else if (body[idx] === '"') {
        const valStart = idx + 1;
        idx += 1;
        while (idx < body.length) {
          if (body[idx] === '"' && body[idx - 1] !== '\\') {
            value = body.slice(valStart, idx);
            idx += 1;
            break;
          }
          idx += 1;
        }
      } else {
        const valStart = idx;
        while (idx < body.length && body[idx] !== ',') idx += 1;
        value = body.slice(valStart, idx);
      }

      if (key) {
        fields[key] = value
          .replace(/[{}]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      }
    }

    const title = fields.title || '';
    if (!title) continue;

    const authors = (fields.author || fields.editor || 'مؤلف غير محدد')
      .split(/\s+and\s+/i)
      .map((a) => a.trim())
      .filter(Boolean)
      .join('؛ ');
    const year = normalizeYearString(fields.year || fields.date || '');
    const place = (fields.address || fields.location || '').slice(0, 200);
    const venueBase =
      fields.journal || fields.booktitle || fields.publisher || fields.school || fields.institution || '';
    const volParts = [
      fields.volume ? `مج ${fields.volume}` : '',
      fields.number ? `ع ${fields.number}` : '',
      fields.pages ? `ص ${fields.pages.replace(/--/g, '-')}` : '',
    ]
      .filter(Boolean)
      .join('، ');
    const publisherOrJournal = [venueBase, volParts].filter(Boolean).join(' — ').slice(0, 300);
    const doiOrUrl = normalizeDoiOrUrl(fields.doi, fields.url);
    const abstractText = (fields.abstract || fields.annote || '').slice(0, 6000);
    const tags = (fields.keywords || '')
      .split(/[,;،]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);

    results.push({
      zoteroKey: citeKey || `bib_${i + 1}`,
      itemType: headerType,
      title: title.slice(0, 500),
      authors: authors.slice(0, 400),
      year,
      publicationPlace: place,
      publisherOrJournal: publisherOrJournal || 'ملف BibTeX من Zotero',
      doiOrUrl,
      analyticalSummary: abstractText,
      language: detectBibLanguage(title, abstractText),
      credibilityLevel: mapZoteroItemTypeToCredibility(headerType),
      tags,
      collectionKeys: [],
    });
  }

  return results.filter(Boolean);
}

function parseRisEntries(rawText: string) {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const records: Array<Record<string, string[]>> = [];
  let current: Record<string, string[]> = {};
  let lastTag = '';

  for (const line of lines) {
    const tagMatch = line.match(/^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (tagMatch) {
      const tag = tagMatch[1];
      const val = tagMatch[2].trim();
      if (tag === 'ER') {
        if (Object.keys(current).length > 0) records.push(current);
        current = {};
        lastTag = '';
        continue;
      }
      if (!current[tag]) current[tag] = [];
      if (val) current[tag].push(val);
      lastTag = tag;
    } else if (lastTag && line.trim()) {
      const arr = current[lastTag];
      if (arr && arr.length > 0) {
        arr[arr.length - 1] = `${arr[arr.length - 1]} ${line.trim()}`;
      }
    }
  }
  if (Object.keys(current).length > 0) records.push(current);

  return records
    .map((rec, idx) => {
      const title = (rec.TI?.[0] || rec.T1?.[0] || rec.CT?.[0] || '').trim();
      if (!title) return null;
      const itemType = rec.TY?.[0] || 'JOUR';
      const authorList = [...(rec.AU || []), ...(rec.A1 || [])].filter(Boolean);
      const authors = authorList.join('؛ ') || 'مؤلف غير محدد';
      const year = normalizeYearString(rec.PY?.[0] || rec.Y1?.[0] || rec.DA?.[0] || '');
      const place = (rec.CY?.[0] || rec.PP?.[0] || '').slice(0, 200);
      const venueBase = (rec.JO?.[0] || rec.JF?.[0] || rec.T2?.[0] || rec.PB?.[0] || '').trim();
      const sp = rec.SP?.[0] || '';
      const ep = rec.EP?.[0] || '';
      const pageStr = sp && ep ? `${sp}-${ep}` : sp;
      const volParts = [
        rec.VL?.[0] ? `مج ${rec.VL[0]}` : '',
        rec.IS?.[0] ? `ع ${rec.IS[0]}` : '',
        pageStr ? `ص ${pageStr}` : '',
      ]
        .filter(Boolean)
        .join('، ');
      const publisherOrJournal = [venueBase, volParts].filter(Boolean).join(' — ').slice(0, 300);
      const doiOrUrl = normalizeDoiOrUrl(rec.DO?.[0], rec.UR?.[0] || rec.LK?.[0]);
      const abstractText = (rec.AB?.[0] || rec.N2?.[0] || '').slice(0, 6000);
      const tags = (rec.KW || []).slice(0, 10);

      return {
        zoteroKey: rec.ID?.[0] || `ris_${idx + 1}`,
        itemType,
        title: title.slice(0, 500),
        authors: authors.slice(0, 400),
        year,
        publicationPlace: place,
        publisherOrJournal: publisherOrJournal || 'ملف RIS من Zotero',
        doiOrUrl,
        analyticalSummary: abstractText,
        language: detectBibLanguage(title, abstractText),
        credibilityLevel: mapZoteroItemTypeToCredibility(itemType),
        tags,
        collectionKeys: [],
      };
    })
    .filter(Boolean);
}

function parseCslJsonEntries(rawText: string) {
  const parsed = JSON.parse(rawText);
  const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
  return arr
    .map((item: Record<string, unknown>, idx: number) => {
      const title = String(item.title || '').trim();
      if (!title) return null;
      const rawAuthors = Array.isArray(item.author)
        ? item.author
        : Array.isArray(item.editor)
          ? item.editor
          : [];
      const authors =
        rawAuthors
          .map((a: Record<string, unknown>) => {
            if (a.literal) return String(a.literal).trim();
            const family = String(a.family || '').trim();
            const given = String(a.given || '').trim();
            return family && given ? `${family}, ${given}` : family || given;
          })
          .filter(Boolean)
          .join('؛ ') || 'مؤلف غير محدد';

      const issued = item.issued as Record<string, unknown> | undefined;
      const dateParts = Array.isArray(issued?.['date-parts'])
        ? (issued['date-parts'][0] as unknown[])
        : undefined;
      const rawYear = dateParts?.[0] ? String(dateParts[0]) : String(issued?.raw || '');
      const year = normalizeYearString(rawYear);
      const place = String(item['publisher-place'] || '').trim().slice(0, 200);
      const venueBase = String(item['container-title'] || item.publisher || '').trim();
      const volParts = [
        item.volume ? `مج ${item.volume}` : '',
        item.issue ? `ع ${item.issue}` : '',
        item.page ? `ص ${item.page}` : '',
      ]
        .filter(Boolean)
        .join('، ');
      const publisherOrJournal = [venueBase, volParts].filter(Boolean).join(' — ').slice(0, 300);
      const doiOrUrl = normalizeDoiOrUrl(String(item.DOI || ''), String(item.URL || ''));
      const abstractText = String(item.abstract || '').trim().slice(0, 6000);
      const itemType = String(item.type || 'article-journal');

      return {
        zoteroKey: String(item.id || `csl_${idx + 1}`),
        itemType,
        title: title.slice(0, 500),
        authors: authors.slice(0, 400),
        year,
        publicationPlace: place,
        publisherOrJournal: publisherOrJournal || 'ملف CSL-JSON من Zotero',
        doiOrUrl,
        analyticalSummary: abstractText,
        language: detectBibLanguage(title, abstractText),
        credibilityLevel: mapZoteroItemTypeToCredibility(itemType),
        tags: [],
        collectionKeys: [],
      };
    })
    .filter(Boolean);
}

let cachedZoteroKeyCheck: { key: string; valid: boolean; checkedAt: number } | null = null;

async function isZoteroServerKeyValid(serverKey: string): Promise<boolean> {
  if (!serverKey) return false;
  const now = Date.now();
  if (
    cachedZoteroKeyCheck &&
    cachedZoteroKeyCheck.key === serverKey &&
    now - cachedZoteroKeyCheck.checkedAt < 5 * 60 * 1000
  ) {
    return cachedZoteroKeyCheck.valid;
  }
  try {
    const resp = await fetch('https://api.zotero.org/keys/current', {
      headers: {
        'Zotero-API-Version': '3',
        'Zotero-API-Key': serverKey,
        'User-Agent': 'MishkatAcademicStudio/1.0',
      },
      signal: AbortSignal.timeout(5000),
    });
    const valid = resp.ok;
    cachedZoteroKeyCheck = { key: serverKey, valid, checkedAt: now };
    return valid;
  } catch {
    return false;
  }
}

app.post('/api/sources/zotero/status', async (_req: Request, res: Response) => {
  const serverKey = (process.env.ZOTERO_API_KEY || '').trim();
  const defaultUserId = (process.env.ZOTERO_USER_ID || '').trim();
  const validKey = await isZoteroServerKeyValid(serverKey);
  res.json({
    hasServerApiKey: validKey,
    defaultUserId: validKey ? defaultUserId : '',
  });
});

app.post('/api/sources/zotero/fetch', async (req: Request, res: Response) => {
  try {
    const {
      libraryInput = '',
      libraryType: requestedType,
      collectionKey = '',
      limit = 50,
    } = req.body as {
      libraryInput?: string;
      libraryType?: 'user' | 'group';
      collectionKey?: string;
      limit?: number;
    };

    const serverKey = (process.env.ZOTERO_API_KEY || '').trim();
    const defaultUserId = (process.env.ZOTERO_USER_ID || '').trim();
    const keyIsValid = serverKey ? await isZoteroServerKeyValid(serverKey) : false;

    let resolvedType: 'user' | 'group' = requestedType === 'group' ? 'group' : 'user';
    let resolvedId = '';
    const trimmedInput = String(libraryInput || '').trim();
    const urlCollectionMatch = trimmedInput.match(/\/collections\/([A-Za-z0-9]+)/i);
    const effectiveCollectionKey = String(collectionKey || '').trim() || (urlCollectionMatch ? urlCollectionMatch[1] : '');

    if (!trimmedInput) {
      if (defaultUserId && keyIsValid) {
        resolvedId = defaultUserId;
        resolvedType = 'user';
      } else {
        res.status(400).json({
          error:
            'يرجى إدخال معرّف مكتبة Zotero الرقمي أو رابط المكتبة/المجموعة العامة، أو الانتقال إلى تبويب «ملف تصدير Zotero» لاستيراد ملف .json أو .bib أو .ris.',
        });
        return;
      }
    } else if (/^\d+$/.test(trimmedInput)) {
      resolvedId = trimmedInput;
    } else {
      const numericGroupMatch = trimmedInput.match(
        /(?:(?:api\.)?zotero\.org|zotero:\/\/select)\/groups\/(\d+)/i
      );
      const numericUserMatch = trimmedInput.match(
        /(?:(?:api\.)?zotero\.org|zotero:\/\/select)\/users\/(\d+)/i
      );
      const groupSlugMatch = trimmedInput.match(/zotero\.org\/groups\/([^/?#]+)/i);

      if (numericGroupMatch) {
        resolvedType = 'group';
        resolvedId = numericGroupMatch[1];
      } else if (numericUserMatch) {
        resolvedType = 'user';
        resolvedId = numericUserMatch[1];
      } else if (
        groupSlugMatch &&
        !['new', 'search', 'browse'].includes(groupSlugMatch[1].toLowerCase())
      ) {
        resolvedType = 'group';
        const groupSlug = decodeURIComponent(groupSlugMatch[1]);
        try {
          const grpResp = await fetch(
            `https://www.zotero.org/groups/${encodeURIComponent(groupSlug)}`,
            {
              headers: { 'User-Agent': 'MishkatAcademicStudio/1.0' },
              signal: AbortSignal.timeout(9000),
            }
          );
          if (grpResp.ok) {
            const html = await grpResp.text();
            const gidMatch =
              html.match(/api\.zotero\.org\/groups\/(\d+)/i) ||
              html.match(/groups\/(\d+)/i) ||
              html.match(/"groupID"\s*:\s*"?(\d+)"?/i) ||
              html.match(/data-group-id=["'](\d+)["']/i);
            if (gidMatch) {
              resolvedId = gidMatch[1];
            }
          }
        } catch {
          // Fall through to explicit validation error below
        }
      } else {
        // Attempt resolving Zotero custom profile or group slug
        const slugMatch = trimmedInput.match(/zotero\.org\/([^/?#]+)/i);
        const slug = slugMatch ? decodeURIComponent(slugMatch[1]) : trimmedInput.replace(/^@/, '');
        const reserved = ['users', 'groups', 'settings', 'support', 'search', 'download', 'styles'];
        if (slug && !reserved.includes(slug.toLowerCase())) {
          if (resolvedType === 'group' && !slugMatch) {
            try {
              const grpResp = await fetch(
                `https://www.zotero.org/groups/${encodeURIComponent(slug)}`,
                {
                  headers: { 'User-Agent': 'MishkatAcademicStudio/1.0' },
                  signal: AbortSignal.timeout(9000),
                }
              );
              if (grpResp.ok) {
                const html = await grpResp.text();
                const gidMatch =
                  html.match(/api\.zotero\.org\/groups\/(\d+)/i) ||
                  html.match(/groups\/(\d+)/i) ||
                  html.match(/"groupID"\s*:\s*"?(\d+)"?/i) ||
                  html.match(/data-group-id=["'](\d+)["']/i);
                if (gidMatch) {
                  resolvedId = gidMatch[1];
                }
              }
            } catch {
              // Fall through to user lookup below
            }
          }

          if (!resolvedId) {
            try {
              const profResp = await fetch(`https://www.zotero.org/${encodeURIComponent(slug)}`, {
                headers: { 'User-Agent': 'MishkatAcademicStudio/1.0' },
                signal: AbortSignal.timeout(9000),
              });
              if (profResp.ok) {
                const html = await profResp.text();
                const idMatch =
                  html.match(/api\.zotero\.org\/users\/(\d+)/i) ||
                  html.match(/users\/(\d+)/i) ||
                  html.match(/"userID"\s*:\s*"?(\d+)"?/i) ||
                  html.match(/data-user-id=["'](\d+)["']/i);
                if (idMatch) {
                  resolvedType = 'user';
                  resolvedId = idMatch[1];
                }
              }
            } catch {
              // Fall through to explicit error below if unresolved
            }
          }
        }
      }
    }

    if (!resolvedId) {
      res.status(400).json({
        error:
          'تعذر استخراج معرّف مكتبة Zotero الرقمي من الرابط أو الاسم المدخل. يُرجى إدخال الرقم التعريفي (User/Group ID) أو رابط المكتبة الرسمي، أو استخدام تبويب «ملف تصدير Zotero» (.bib / .ris / .json).',
      });
      return;
    }

    const publicHeaders: Record<string, string> = {
      'Zotero-API-Version': '3',
      'User-Agent': 'MishkatAcademicStudio/1.0',
    };
    let activeHeaders: Record<string, string> = keyIsValid
      ? { ...publicHeaders, 'Zotero-API-Key': serverKey }
      : publicHeaders;
    let usedServerKey = keyIsValid;

    const prefix = `https://api.zotero.org/${resolvedType}s/${encodeURIComponent(resolvedId)}`;
    const boundedLimit = Math.max(5, Math.min(100, Math.round(limit)));
    const itemsEndpoint = effectiveCollectionKey
      ? `${prefix}/collections/${encodeURIComponent(effectiveCollectionKey)}/items/top?limit=${boundedLimit}&format=json&sort=dateModified&direction=desc`
      : `${prefix}/items/top?limit=${boundedLimit}&format=json&sort=dateModified&direction=desc`;

    let [itemsResp, colResp] = await Promise.all([
      fetch(itemsEndpoint, { headers: activeHeaders, signal: AbortSignal.timeout(12000) }),
      fetch(`${prefix}/collections?limit=50`, {
        headers: activeHeaders,
        signal: AbortSignal.timeout(10000),
      }).catch(() => null),
    ]);

    // If an authenticated key does not have access to an external/public library, retry cleanly as public unauthenticated request
    if ((itemsResp.status === 403 || itemsResp.status === 401) && usedServerKey) {
      activeHeaders = publicHeaders;
      usedServerKey = false;
      [itemsResp, colResp] = await Promise.all([
        fetch(itemsEndpoint, { headers: publicHeaders, signal: AbortSignal.timeout(12000) }),
        fetch(`${prefix}/collections?limit=50`, {
          headers: publicHeaders,
          signal: AbortSignal.timeout(10000),
        }).catch(() => null),
      ]);
    }

    if (itemsResp.status === 403 || itemsResp.status === 401) {
      res.status(403).json({
        error:
          'مكتبة Zotero المحددة مضبوطة كـ «مكتبة خاصة» (Private). للاستيراد منها، يمكنك تفعيل الإتاحة العامة من إعدادات Zotero، أو تصدير المكتبة بصيغة (.json / .bib / .ris) ورفعها من تبويب «ملف تصدير Zotero».',
      });
      return;
    }

    if (itemsResp.status === 404) {
      res.status(404).json({
        error: `لم يتم العثور على مكتبة Zotero (${resolvedType === 'group' ? 'مجموعة' : 'مستخدم'} #${resolvedId}). تأكد من صحة المعرّف الرقمي ونوع المكتبة.`,
      });
      return;
    }

    if (!itemsResp.ok) {
      res.status(502).json({
        error: `تعذر الاتصال بخادم Zotero (رمز الحالة ${itemsResp.status}). يمكنك المحاولة لاحقاً أو استيراد ملف تصدير Zotero.`,
      });
      return;
    }

    const rawItems = (await itemsResp.json()) as Array<Record<string, unknown>>;
    let normalizedItems = (Array.isArray(rawItems) ? rawItems : [])
      .map(normalizeZoteroApiItem)
      .filter(Boolean);

    // Fallback: if /items/top returned zero bibliographic entries (e.g. items nested inside collections), query /items
    if (normalizedItems.length === 0) {
      const fallbackEndpoint = effectiveCollectionKey
        ? `${prefix}/collections/${encodeURIComponent(effectiveCollectionKey)}/items?limit=${boundedLimit}&format=json&sort=dateModified&direction=desc`
        : `${prefix}/items?limit=${boundedLimit}&format=json&sort=dateModified&direction=desc`;
      try {
        const fbResp = await fetch(fallbackEndpoint, {
          headers: activeHeaders,
          signal: AbortSignal.timeout(10000),
        });
        if (fbResp.ok) {
          const fbRaw = (await fbResp.json()) as Array<Record<string, unknown>>;
          const seenKeys = new Set<string>();
          normalizedItems = (Array.isArray(fbRaw) ? fbRaw : [])
            .map(normalizeZoteroApiItem)
            .filter((item): item is NonNullable<typeof item> => {
              if (!item || seenKeys.has(item.zoteroKey)) return false;
              seenKeys.add(item.zoteroKey);
              return true;
            });
        }
      } catch {
        // Keep empty list if fallback times out
      }
    }

    let collections: Array<{ key: string; name: string; numItems: number }> = [];
    if (colResp && colResp.ok) {
      const rawCols = (await colResp.json()) as Array<Record<string, unknown>>;
      if (Array.isArray(rawCols)) {
        collections = rawCols
          .map((c) => {
            const cData = (c.data || {}) as Record<string, unknown>;
            const meta = (c.meta || {}) as Record<string, unknown>;
            return {
              key: String(c.key || cData.key || ''),
              name: String(cData.name || '').trim(),
              numItems: Number(meta.numItems || 0),
            };
          })
          .filter((c) => c.key && c.name);
      }
    }

    res.json({
      libraryType: resolvedType,
      libraryId: resolvedId,
      libraryLabel:
        resolvedType === 'group'
          ? `مجموعة Zotero البحثية (#${resolvedId})`
          : `مكتبة Zotero الشخصية (#${resolvedId})`,
      resolvedCollectionKey: effectiveCollectionKey || undefined,
      usedServerKey,
      collections,
      items: normalizedItems,
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

app.post('/api/sources/zotero/parse-export', (req: Request, res: Response) => {
  try {
    const { rawContent = '', fileName = '' } = req.body as {
      rawContent?: string;
      fileName?: string;
    };

    const trimmed = String(rawContent || '').trim();
    if (trimmed.length < 10) {
      res.status(400).json({
        error: 'محتوى ملف التصدير فارغ أو غير مكتمل. اختر ملف .json أو .bib أو .ris مصدّراً من Zotero.',
      });
      return;
    }

    let items: Array<ReturnType<typeof normalizeZoteroApiItem>> = [];
    const lowerName = fileName.toLowerCase();

    if (lowerName.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
      items = parseCslJsonEntries(trimmed);
    } else if (lowerName.endsWith('.ris') || /^TY\s{1,2}-/m.test(trimmed)) {
      items = parseRisEntries(trimmed);
    } else if (lowerName.endsWith('.bib') || /@[a-zA-Z]+\s*\{/.test(trimmed)) {
      items = parseBibtexEntries(trimmed);
    } else {
      // Fallback attempt sequence
      try {
        items = parseCslJsonEntries(trimmed);
      } catch {
        items = /@[a-zA-Z]+\s*\{/.test(trimmed)
          ? parseBibtexEntries(trimmed)
          : parseRisEntries(trimmed);
      }
    }

    if (items.length === 0) {
      res.status(400).json({
        error:
          'لم يتم التعرف على قيود ببليوغرافية صالحة داخل الملف. تأكد من تصدير المكتبة من Zotero بصيغة CSL JSON أو BibTeX أو RIS.',
      });
      return;
    }

    res.json({
      libraryType: 'user',
      libraryId: 'export',
      libraryLabel: fileName ? `ملف تصدير Zotero (${fileName})` : 'ملف تصدير Zotero',
      usedServerKey: false,
      collections: [],
      items: items.slice(0, 150),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 19. Mendeley Personal Library OAuth 2.0 Integration & Export Parser
interface MendeleySessionRecord {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  profile: {
    id: string;
    displayName: string;
    email?: string;
  };
  createdAt: number;
}

const MENDELEY_OAUTH_STATES = new Map<string, { createdAt: number; redirectUri: string }>();
const MENDELEY_EXCHANGE_CODES = new Map<string, { sessionToken: string; createdAt: number }>();
const MENDELEY_SESSIONS = new Map<string, MendeleySessionRecord>();
const MENDELEY_STATE_TTL_MS = 10 * 60 * 1000;
const MENDELEY_EXCHANGE_TTL_MS = 2 * 60 * 1000;
const MENDELEY_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function pruneMendeleyStores(): void {
  const now = Date.now();
  for (const [k, v] of MENDELEY_OAUTH_STATES.entries()) {
    if (now - v.createdAt > MENDELEY_STATE_TTL_MS) MENDELEY_OAUTH_STATES.delete(k);
  }
  for (const [k, v] of MENDELEY_EXCHANGE_CODES.entries()) {
    if (now - v.createdAt > MENDELEY_EXCHANGE_TTL_MS) MENDELEY_EXCHANGE_CODES.delete(k);
  }
  for (const [k, v] of MENDELEY_SESSIONS.entries()) {
    if (now - v.createdAt > MENDELEY_SESSION_TTL_MS) MENDELEY_SESSIONS.delete(k);
  }
}

function getMendeleyCredentials() {
  const clientId = (process.env.MENDELEY_CLIENT_ID || '').trim();
  const clientSecret = (process.env.MENDELEY_CLIENT_SECRET || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

function getMendeleyRedirectUri(req?: Request): string {
  const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envAppUrl && /^https?:\/\//i.test(envAppUrl)) {
    return `${envAppUrl}/api/sources/mendeley/callback`;
  }
  if (req) {
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const host = forwardedHost || req.get('host') || `localhost:${PORT}`;
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
    return `${proto}://${host}/api/sources/mendeley/callback`;
  }
  return `http://localhost:${PORT}/api/sources/mendeley/callback`;
}

function parseCookieHeader(req: Request, cookieName: string): string {
  const raw = String(req.headers.cookie || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name === cookieName) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return '';
}

function resolveMendeleySession(req: Request): { sessionToken: string; session: MendeleySessionRecord } | null {
  pruneMendeleyStores();
  const authHeader = String(req.headers.authorization || '');
  const bearerMatch = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]{24,128})$/);
  const candidateToken = bearerMatch?.[1] || parseCookieHeader(req, 'mendeley_sid');
  if (!candidateToken) return null;
  const session = MENDELEY_SESSIONS.get(candidateToken);
  if (!session) return null;
  if (Date.now() - session.createdAt > MENDELEY_SESSION_TTL_MS) {
    MENDELEY_SESSIONS.delete(candidateToken);
    return null;
  }
  return { sessionToken: candidateToken, session };
}

function buildMendeleyOAuthPopupHtml(
  payload:
    | { type: 'MENDELEY_OAUTH_SUCCESS'; exchangeCode: string; displayName: string }
    | { type: 'MENDELEY_OAUTH_ERROR'; error: string },
  isSuccess: boolean
): string {
  const serialized = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const titleAr = isSuccess ? 'تم ربط مكتبة Mendeley بنجاح' : 'تعذر إتمام ربط مكتبة Mendeley';
  const descAr = isSuccess
    ? 'جارٍ إعادة توجيه البيانات إلى منصة البحث الأكاديمي وإغلاق هذه النافذة تلقائياً...'
    : 'حدث خطأ أثناء مصادقة حساب Mendeley. يمكنك إغلاق هذه النافذة والمحاولة مجدداً داخل الاستوديو.';
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${titleAr}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #FBF9F5; color: #1C1917; margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 420px; width: 100%; background: #FFFFFF; border: 1px solid #E7E5E4; border-radius: 8px; padding: 24px; text-align: center; }
    h1 { font-size: 18px; margin: 0 0 8px; color: ${isSuccess ? '#1E3A8A' : '#991B1B'}; }
    p { font-size: 13px; line-height: 1.7; color: #57534E; margin: 0 0 16px; }
    button { background: #1E3A8A; color: #FFF; border: 0; border-radius: 6px; padding: 8px 18px; font-size: 13px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${titleAr}</h1>
    <p>${descAr}</p>
    <button type="button" onclick="window.close()">إغلاق النافذة</button>
  </div>
  <script>
    (function () {
      var payload = ${serialized};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
        }
      } catch (e) {}
      setTimeout(function () { window.close(); }, 700);
    })();
  </script>
</body>
</html>`;
}

function normalizeMendeleyDocument(rawDoc: Record<string, unknown>) {
  const title = String(rawDoc.title || '').trim();
  if (!title) return null;

  const itemType = String(rawDoc.type || 'journal');
  const rawAuthors = Array.isArray(rawDoc.authors)
    ? rawDoc.authors
    : Array.isArray(rawDoc.editors)
      ? rawDoc.editors
      : [];
  const authorNames = rawAuthors
    .map((a: Record<string, unknown>) => {
      const first = String(a.first_name || '').trim();
      const last = String(a.last_name || '').trim();
      return last && first ? `${last}, ${first}` : last || first;
    })
    .filter(Boolean);
  const authors = authorNames.join('؛ ') || 'مؤلف غير محدد';

  const year = normalizeYearString(String(rawDoc.year || ''));
  const city = String(rawDoc.city || '').trim();
  const country = String(rawDoc.country || '').trim();
  const publicationPlace = [city, country].filter(Boolean).join('، ').slice(0, 200);

  const venueBase = String(
    rawDoc.source || rawDoc.publisher || rawDoc.institution || rawDoc.series || ''
  ).trim();
  const volIssueParts = [
    rawDoc.volume ? `مج ${rawDoc.volume}` : '',
    rawDoc.issue ? `ع ${rawDoc.issue}` : '',
    rawDoc.pages ? `ص ${rawDoc.pages}` : '',
  ]
    .filter(Boolean)
    .join('، ');
  const publisherOrJournal = [venueBase, volIssueParts].filter(Boolean).join(' — ').slice(0, 300);

  const identifiers = (rawDoc.identifiers || {}) as Record<string, unknown>;
  const websites = Array.isArray(rawDoc.websites) ? rawDoc.websites : [];
  const doiRaw = String(identifiers.doi || '').trim();
  const arxivRaw = String(identifiers.arxiv || '').trim();
  const firstWebsite = websites.length > 0 ? String(websites[0] || '').trim() : '';
  const fallbackUrl = firstWebsite || (arxivRaw ? `https://arxiv.org/abs/${arxivRaw}` : '');
  const doiOrUrl = normalizeDoiOrUrl(doiRaw, fallbackUrl);

  const analyticalSummary = String(rawDoc.abstract || '').trim().slice(0, 6000);
  const rawTags = [
    ...(Array.isArray(rawDoc.tags) ? rawDoc.tags.map(String) : []),
    ...(Array.isArray(rawDoc.keywords) ? rawDoc.keywords.map(String) : []),
  ]
    .map((t) => t.trim())
    .filter(Boolean);
  const folderIds = Array.isArray(rawDoc.folder_uuids)
    ? rawDoc.folder_uuids.map(String).filter(Boolean)
    : [];

  return {
    mendeleyId: String(
      rawDoc.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    ),
    itemType,
    title: title.slice(0, 500),
    authors: authors.slice(0, 400),
    year,
    publicationPlace,
    publisherOrJournal: publisherOrJournal || 'مكتبة Mendeley',
    doiOrUrl,
    analyticalSummary,
    language: detectBibLanguage(title, analyticalSummary),
    credibilityLevel: mapZoteroItemTypeToCredibility(itemType),
    tags: Array.from(new Set(rawTags)).slice(0, 10),
    folderIds,
  };
}

async function refreshMendeleySessionIfNeeded(session: MendeleySessionRecord): Promise<boolean> {
  if (Date.now() < session.expiresAt - 60_000) return true;
  if (!session.refreshToken) return false;

  const { clientId, clientSecret, configured } = getMendeleyCredentials();
  if (!configured) return false;

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
  });

  const resp = await fetch('https://api.mendeley.com/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });

  if (!resp.ok) return false;
  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) return false;
  session.accessToken = data.access_token;
  if (data.refresh_token) session.refreshToken = data.refresh_token;
  session.expiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return true;
}

app.get('/api/sources/mendeley/status', (req: Request, res: Response) => {
  const { configured } = getMendeleyCredentials();
  const resolved = resolveMendeleySession(req);
  res.json({
    configured,
    connected: Boolean(resolved),
    profile: resolved?.session.profile,
    redirectUri: getMendeleyRedirectUri(req),
  });
});

app.get('/api/sources/mendeley/auth-url', (req: Request, res: Response) => {
  pruneMendeleyStores();
  const { clientId, configured } = getMendeleyCredentials();
  const redirectUri = getMendeleyRedirectUri(req);

  if (!configured) {
    res.status(503).json({
      error:
        'بيانات تطبيق Mendeley OAuth (MENDELEY_CLIENT_ID و MENDELEY_CLIENT_SECRET) غير مضبوطة في أسرار الخادم بعد. يرجى إضافتهما من إعدادات الأسرار أو استخدام تبويب استيراد ملفات التصدير (.bib / .ris / .json).',
      redirectUri,
    });
    return;
  }

  const state = crypto.randomBytes(24).toString('hex');
  MENDELEY_OAUTH_STATES.set(state, {
    createdAt: Date.now(),
    redirectUri,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'all',
    state,
  });

  res.json({
    authUrl: `https://api.mendeley.com/oauth/authorize?${params.toString()}`,
    redirectUri,
  });
});

app.get(['/api/sources/mendeley/callback', '/api/sources/mendeley/callback/'], async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  try {
    pruneMendeleyStores();
    const oauthError = String(req.query.error || '').trim();
    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();

    if (oauthError) {
      res.status(400).send(
        buildMendeleyOAuthPopupHtml(
          {
            type: 'MENDELEY_OAUTH_ERROR',
            error: 'تم إلغاء طلب التصريح أو رفض الوصول من حساب Mendeley.',
          },
          false
        )
      );
      return;
    }

    if (!code || !state) {
      res.status(400).send(
        buildMendeleyOAuthPopupHtml(
          {
            type: 'MENDELEY_OAUTH_ERROR',
            error: 'بيانات التحقق (code / state) غير مكتملة في استجابة OAuth.',
          },
          false
        )
      );
      return;
    }

    const storedState = MENDELEY_OAUTH_STATES.get(state);
    MENDELEY_OAUTH_STATES.delete(state);
    if (!storedState || Date.now() - storedState.createdAt > MENDELEY_STATE_TTL_MS) {
      res.status(403).send(
        buildMendeleyOAuthPopupHtml(
          {
            type: 'MENDELEY_OAUTH_ERROR',
            error: 'انتهت صلاحية رمز الحماية (CSRF state) أو أنه غير صالح. يرجى المحاولة مجدداً.',
          },
          false
        )
      );
      return;
    }

    const { clientId, clientSecret, configured } = getMendeleyCredentials();
    if (!configured) {
      res.status(503).send(
        buildMendeleyOAuthPopupHtml(
          {
            type: 'MENDELEY_OAUTH_ERROR',
            error: 'إعدادات Mendeley OAuth غير متوفرة على الخادم.',
          },
          false
        )
      );
      return;
    }

    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: storedState.redirectUri,
    });

    const tokenResp = await fetch('https://api.mendeley.com/oauth/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: tokenBody.toString(),
      signal: AbortSignal.timeout(12000),
    });

    if (!tokenResp.ok) {
      res.status(502).send(
        buildMendeleyOAuthPopupHtml(
          {
            type: 'MENDELEY_OAUTH_ERROR',
            error: 'تعذر استبدال رمز التصريح بمفتاح الجلسة من خادم Mendeley.',
          },
          false
        )
      );
      return;
    }

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!tokenData.access_token) {
      res.status(502).send(
        buildMendeleyOAuthPopupHtml(
          {
            type: 'MENDELEY_OAUTH_ERROR',
            error: 'لم يُرجع خادم Mendeley رمز وصول صالحاً.',
          },
          false
        )
      );
      return;
    }

    let profile = {
      id: 'me',
      displayName: 'باحث Mendeley',
      email: undefined as string | undefined,
    };

    try {
      const profileResp = await fetch('https://api.mendeley.com/profiles/me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (profileResp.ok) {
        const pData = (await profileResp.json()) as {
          id?: string;
          display_name?: string;
          first_name?: string;
          last_name?: string;
          email?: string;
        };
        const fullName =
          pData.display_name ||
          [pData.first_name, pData.last_name].filter(Boolean).join(' ').trim();
        profile = {
          id: String(pData.id || 'me'),
          displayName: fullName || 'باحث Mendeley',
          email: pData.email ? String(pData.email) : undefined,
        };
      }
    } catch {
      // Keep default fallback profile name if /profiles/me briefly times out
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const exchangeCode = crypto.randomBytes(20).toString('hex');

    if (MENDELEY_SESSIONS.size > 200) {
      const oldestKey = MENDELEY_SESSIONS.keys().next().value;
      if (oldestKey) MENDELEY_SESSIONS.delete(oldestKey);
    }

    MENDELEY_SESSIONS.set(sessionToken, {
      accessToken: tokenData.access_token,
      refreshToken: String(tokenData.refresh_token || ''),
      expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
      profile,
      createdAt: Date.now(),
    });

    MENDELEY_EXCHANGE_CODES.set(exchangeCode, {
      sessionToken,
      createdAt: Date.now(),
    });

    res.cookie('mendeley_sid', sessionToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      maxAge: MENDELEY_SESSION_TTL_MS,
      path: '/',
    });

    res.status(200).send(
      buildMendeleyOAuthPopupHtml(
        {
          type: 'MENDELEY_OAUTH_SUCCESS',
          exchangeCode,
          displayName: profile.displayName,
        },
        true
      )
    );
  } catch {
    res.status(500).send(
      buildMendeleyOAuthPopupHtml(
        {
          type: 'MENDELEY_OAUTH_ERROR',
          error: 'حدث خطأ غير متوقع أثناء معالجة استجابة Mendeley OAuth.',
        },
        false
      )
    );
  }
});

app.post('/api/sources/mendeley/session', (req: Request, res: Response) => {
  pruneMendeleyStores();
  const { exchangeCode = '' } = (req.body || {}) as { exchangeCode?: string };
  const cleanCode = String(exchangeCode || '').trim();
  if (!cleanCode) {
    res.status(400).json({ error: 'رمز تأكيد الجلسة مفقود.' });
    return;
  }

  const entry = MENDELEY_EXCHANGE_CODES.get(cleanCode);
  MENDELEY_EXCHANGE_CODES.delete(cleanCode);
  if (!entry || Date.now() - entry.createdAt > MENDELEY_EXCHANGE_TTL_MS) {
    res.status(401).json({ error: 'انتهت صلاحية رمز تأكيد الجلسة. يرجى إعادة الربط.' });
    return;
  }

  const session = MENDELEY_SESSIONS.get(entry.sessionToken);
  if (!session) {
    res.status(401).json({ error: 'الجلسة غير موجودة أو انتهت صلاحيتها.' });
    return;
  }

  res.cookie('mendeley_sid', entry.sessionToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: MENDELEY_SESSION_TTL_MS,
    path: '/',
  });

  res.json({
    connected: true,
    sessionToken: entry.sessionToken,
    profile: session.profile,
  });
});

app.post('/api/sources/mendeley/disconnect', (req: Request, res: Response) => {
  const resolved = resolveMendeleySession(req);
  if (resolved) {
    MENDELEY_SESSIONS.delete(resolved.sessionToken);
  }
  res.clearCookie('mendeley_sid', {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
  res.json({ ok: true });
});

app.post('/api/sources/mendeley/library', async (req: Request, res: Response) => {
  try {
    const resolved = resolveMendeleySession(req);
    if (!resolved) {
      res.status(401).json({
        error: 'جلسة Mendeley غير مفعّلة أو انتهت صلاحيتها. اضغط على «ربط حساب Mendeley» لإعادة المصادقة.',
      });
      return;
    }

    const { sessionToken, session } = resolved;
    const stillValid = await refreshMendeleySessionIfNeeded(session);
    if (!stillValid) {
      MENDELEY_SESSIONS.delete(sessionToken);
      res.status(401).json({
        error: 'انتهت صلاحية تصريح Mendeley. يرجى إعادة ربط حسابك عبر OAuth.',
      });
      return;
    }

    const { folderId = '', limit = 100 } = (req.body || {}) as {
      folderId?: string;
      limit?: number;
    };

    const boundedLimit = Math.max(10, Math.min(100, Math.round(limit)));
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      Accept: 'application/vnd.mendeley-document.1+json',
    };

    const [docsResp, foldersResp, folderDocsResp] = await Promise.all([
      fetch(`https://api.mendeley.com/documents?view=all&limit=${boundedLimit}&sort=last_modified&order=desc`, {
        headers,
        signal: AbortSignal.timeout(12000),
      }),
      fetch('https://api.mendeley.com/folders?limit=100', {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          Accept: 'application/vnd.mendeley-folder.1+json',
        },
        signal: AbortSignal.timeout(10000),
      }).catch(() => null),
      folderId
        ? fetch(
            `https://api.mendeley.com/folders/${encodeURIComponent(folderId)}/documents?limit=${boundedLimit}`,
            {
              headers: { Authorization: `Bearer ${session.accessToken}` },
              signal: AbortSignal.timeout(10000),
            }
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (docsResp.status === 401) {
      MENDELEY_SESSIONS.delete(sessionToken);
      res.status(401).json({
        error: 'انتهت صلاحية جلسة Mendeley OAuth. يرجى إعادة المصادقة.',
      });
      return;
    }

    if (!docsResp.ok) {
      res.status(502).json({
        error: `تعذر جلب مراجع مكتبة Mendeley (رمز الحالة ${docsResp.status}).`,
      });
      return;
    }

    const rawDocs = (await docsResp.json()) as Array<Record<string, unknown>>;
    let normalizedItems = (Array.isArray(rawDocs) ? rawDocs : [])
      .map(normalizeMendeleyDocument)
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    if (folderId) {
      let folderDocIds: Set<string> | null = null;
      if (folderDocsResp && folderDocsResp.ok) {
        const fDocs = (await folderDocsResp.json()) as Array<{ id?: string }>;
        if (Array.isArray(fDocs)) {
          folderDocIds = new Set(fDocs.map((d) => String(d.id || '')).filter(Boolean));
        }
      }
      normalizedItems = normalizedItems.filter(
        (item) =>
          item.folderIds.includes(folderId) ||
          (folderDocIds !== null && folderDocIds.has(item.mendeleyId))
      );
    }

    let folders: Array<{ id: string; name: string; parentId?: string }> = [];
    if (foldersResp && foldersResp.ok) {
      const rawFolders = (await foldersResp.json()) as Array<{
        id?: string;
        name?: string;
        parent_id?: string;
      }>;
      if (Array.isArray(rawFolders)) {
        folders = rawFolders
          .map((f) => ({
            id: String(f.id || ''),
            name: String(f.name || '').trim(),
            parentId: f.parent_id ? String(f.parent_id) : undefined,
          }))
          .filter((f) => f.id && f.name);
      }
    }

    res.json({
      libraryLabel: `مكتبة Mendeley الشخصية (${session.profile.displayName})`,
      profile: session.profile,
      usedOAuth: true,
      folders,
      items: normalizedItems,
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

app.post('/api/sources/mendeley/parse-export', (req: Request, res: Response) => {
  try {
    const { rawContent = '', fileName = '' } = req.body as {
      rawContent?: string;
      fileName?: string;
    };

    const trimmed = String(rawContent || '').trim();
    if (trimmed.length < 10) {
      res.status(400).json({
        error: 'محتوى ملف التصدير فارغ أو غير مكتمل. اختر ملف .bib أو .ris أو .json مصدّراً من Mendeley.',
      });
      return;
    }

    let rawItems: Array<ReturnType<typeof normalizeZoteroApiItem>> = [];
    const lowerName = fileName.toLowerCase();

    if (lowerName.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
      rawItems = parseCslJsonEntries(trimmed);
    } else if (lowerName.endsWith('.ris') || /^TY\s{1,2}-/m.test(trimmed)) {
      rawItems = parseRisEntries(trimmed);
    } else if (lowerName.endsWith('.bib') || /@[a-zA-Z]+\s*\{/.test(trimmed)) {
      rawItems = parseBibtexEntries(trimmed);
    } else {
      try {
        rawItems = parseCslJsonEntries(trimmed);
      } catch {
        rawItems = /@[a-zA-Z]+\s*\{/.test(trimmed)
          ? parseBibtexEntries(trimmed)
          : parseRisEntries(trimmed);
      }
    }

    const items = rawItems
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((item) => ({
        mendeleyId: item.zoteroKey,
        itemType: item.itemType,
        title: item.title,
        authors: item.authors,
        year: item.year,
        publicationPlace: item.publicationPlace,
        publisherOrJournal: item.publisherOrJournal.includes('Zotero')
          ? 'ملف تصدير من Mendeley'
          : item.publisherOrJournal,
        doiOrUrl: item.doiOrUrl,
        analyticalSummary: item.analyticalSummary,
        language: item.language,
        credibilityLevel: item.credibilityLevel,
        tags: item.tags,
        folderIds: item.collectionKeys,
      }));

    if (items.length === 0) {
      res.status(400).json({
        error:
          'لم يتم التعرف على قيود ببليوغرافية صالحة داخل الملف. تأكد من تصدير المكتبة من Mendeley بصيغة BibTeX (.bib) أو RIS (.ris) أو CSL JSON (.json).',
      });
      return;
    }

    res.json({
      libraryLabel: fileName ? `ملف تصدير Mendeley (${fileName})` : 'ملف تصدير Mendeley',
      usedOAuth: false,
      folders: [],
      items: items.slice(0, 150),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 18. Cross-Chapter Concept & Idea Overlap Deep Scan + Non-Repetitive Progression Rewriter
app.post('/api/manuscript/concept-overlap-resolve', async (req: Request, res: Response) => {
  try {
    const {
      action = 'deep_scan',
      projectTitle = '',
      field = '',
      activeChapterOrder = 2,
      activeChapterTitle = '',
      activeChapterObjective = '',
      currentChapterText = '',
      precedingChapters = [],
      targetOverlap,
    } = req.body as {
      action?: 'deep_scan' | 'rewrite_progression';
      projectTitle?: string;
      field?: string;
      activeChapterOrder?: number;
      activeChapterTitle?: string;
      activeChapterObjective?: string;
      currentChapterText?: string;
      precedingChapters?: Array<{
        orderIndex: number;
        title: string;
        objective?: string;
        excerpt: string;
      }>;
      targetOverlap?: {
        overlapType?: string;
        sharedConcepts?: string[];
        currentExcerpt: string;
        previousChapterOrder: number;
        previousChapterTitle: string;
        previousPageNumber?: number;
        previousExcerpt: string;
      };
    };

    if (!Array.isArray(precedingChapters) || precedingChapters.length === 0) {
      res.status(400).json({
        error: 'لا توجد فصول سابقة لمقارنة التداخل المفاهيمي معها في هذا المشروع.',
      });
      return;
    }

    const ai = getGeminiClient();

    if (action === 'rewrite_progression') {
      if (!targetOverlap?.currentExcerpt?.trim()) {
        res.status(400).json({ error: 'يرجى تحديد الفقرة المتداخلة المطلوب إعادة صياغتها.' });
        return;
      }

      const rewritePrompt = `
أنت محرر أكاديمي خبير في تسلسل الفصول العلمية باللغة العربية الفصحى الرصينة.
المشروع: "${projectTitle}" | التخصص: "${field}"
الفصل الحالي (${activeChapterOrder}): "${activeChapterTitle}"
الهدف المنشود للفصل الحالي: "${activeChapterObjective}"

الفقرة في الفصل الحالي التي تحتوي تداخلاً/تكراراً مفاهيمياً:
"""
${targetOverlap.currentExcerpt.slice(0, 1200)}
"""

الطرح السابق الذي ورد في الفصل (${targetOverlap.previousChapterOrder}): "${targetOverlap.previousChapterTitle}" (ص ${targetOverlap.previousPageNumber || 1}):
"""
${(targetOverlap.previousExcerpt || '').slice(0, 900)}
"""

المفاهيم المشتركة: ${(targetOverlap.sharedConcepts || []).join('، ') || 'مفاهيم متداخلة'}

المطلوب: صُغ بديلين احترافيين غير مكررين يحلان محل الفقرة المتداخلة في الفصل الحالي، بحيث يحافظان على التسلسل المنطقي للبحث دون إعادة شرح أو تعريف ما سبق تأصيله في الفصل السابق:
1. الخيار الأول (إحالة مرجعية موجزة وانتقال تحليلي): يحيل بإيجاز علمي إلى الفصل السابق («انطلاقاً مما تأصل في الفصل ${targetOverlap.previousChapterOrder}...») ثم يعمّق التحليل بما يخدم هدف الفصل الحالي.
2. الخيار الثاني (تطوير تطبيقي مباشر): يحذف التكرار المفهومي تماماً ويركز على الزاوية التفسيرية أو الإجرائية الجديدة لهذا الفصل، مع الحفاظ على أي علامات حواشي مثل (١) أو (٢) إن وُجدت في النص الأصلي.
`.trim();

      const response = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: rewritePrompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rewriteOptions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    strategyLabel: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                    rewrittenText: { type: Type.STRING },
                  },
                  required: ['strategyLabel', 'rationale', 'rewrittenText'],
                },
              },
            },
            required: ['rewriteOptions'],
          },
        },
      });

      const parsed = safeParseJson<{
        rewriteOptions?: Array<{
          strategyLabel: string;
          rationale: string;
          rewrittenText: string;
        }>;
      }>(response.text, { rewriteOptions: [] });

      res.json({
        action: 'rewrite_progression',
        rewriteOptions: (parsed.rewriteOptions || []).slice(0, 2),
      });
      return;
    }

    // Default: Deep semantic scan between activeChapter and precedingChapters
    const cleanCurrent = (currentChapterText || '').trim().slice(0, 7500);
    if (!cleanCurrent) {
      res.status(400).json({
        error: 'النص الحالي للفصل فارغ؛ اكتب فقرة واحدة على الأقل لتشغيل الفحص الدلالي للتداخل.',
      });
      return;
    }

    const previousDigest = precedingChapters
      .slice(0, 8)
      .map(
        (ch) =>
          `[الفصل ${ch.orderIndex}: ${ch.title}]\nالهدف: ${ch.objective || '—'}\nملخص/مقتطفات:\n${(ch.excerpt || '').slice(0, 1400)}`
      )
      .join('\n\n---\n\n');

    const scanPrompt = `
أنت مراجع أكاديمي متخصص في فحص التكرار المفاهيمي وتسلسل الأفكار في الكتب والرسائل العلمية.
المشروع: "${projectTitle}" | التخصص: "${field}"
الفصل الحالي (${activeChapterOrder}): "${activeChapterTitle}"
هدف الفصل الحالي: "${activeChapterObjective}"

ملخصات ومقتطفات من الفصول السابقة:
${previousDigest}

النص الحالي للفصل (${activeChapterOrder}):
"""
${cleanCurrent}
"""

المطلوب:
1. حدد بدقة أي تداخل ضمني أو دلالي في المفاهيم أو التعريفات أو الأفكار بين النص الحالي وأحد الفصول السابقة (حتى لو اختلفت الألفاظ أو أُعيدت الصياغة).
2. لا تعتبر مجرد ذكر عنوان الكتاب العام تكراراً، بل ركّز على إعادة شرح مفهوم، أو تكرار حجة/تصنيف/تعريف، أو انقطاع التسلسل التراكمي.
3. أرجع حتى ٤ حالات تداخل دلالية حقيقية (أو قائمة فارغة إذا كان التسلسل سليماً وغير مكرر) مع جملة مقتبسة حرفياً من النص الحالي في \`currentExcerpt\` وتوصية انتقال منطقي محددة، إضافةً إلى \`progressionRoadmap\` موجز يقيّم تسلسل الفصل الحالي مقارنة بما سبقه.
`.trim();

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: scanPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            progressionRoadmap: { type: Type.STRING },
            deepOverlaps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  overlapType: {
                    type: Type.STRING,
                    enum: ['definitional_repeat', 'idea_overlap', 'thematic_redundancy'],
                  },
                  severity: {
                    type: Type.STRING,
                    enum: ['high', 'medium'],
                  },
                  similarityScore: { type: Type.NUMBER },
                  sharedConcepts: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  currentExcerpt: { type: Type.STRING },
                  previousChapterOrder: { type: Type.NUMBER },
                  previousChapterTitle: { type: Type.STRING },
                  previousExcerpt: { type: Type.STRING },
                  logicalFlowSuggestion: { type: Type.STRING },
                },
                required: [
                  'overlapType',
                  'severity',
                  'similarityScore',
                  'sharedConcepts',
                  'currentExcerpt',
                  'previousChapterOrder',
                  'previousChapterTitle',
                  'previousExcerpt',
                  'logicalFlowSuggestion',
                ],
              },
            },
          },
          required: ['progressionRoadmap', 'deepOverlaps'],
        },
      },
    });

    const parsed = safeParseJson<{
      progressionRoadmap?: string;
      deepOverlaps?: Array<{
        overlapType: 'definitional_repeat' | 'idea_overlap' | 'thematic_redundancy';
        severity: 'high' | 'medium';
        similarityScore: number;
        sharedConcepts: string[];
        currentExcerpt: string;
        previousChapterOrder: number;
        previousChapterTitle: string;
        previousExcerpt: string;
        logicalFlowSuggestion: string;
      }>;
    }>(response.text, { progressionRoadmap: '', deepOverlaps: [] });

    res.json({
      action: 'deep_scan',
      progressionRoadmap: parsed.progressionRoadmap || '',
      deepOverlaps: (parsed.deepOverlaps || []).slice(0, 4),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 20. Cross-Chapter Logical Consistency Monitor (Theses Conflicts & Unjustified Repetitions)
app.post('/api/manuscript/logical-consistency-audit', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      chapters = [],
    } = (req.body || {}) as {
      projectTitle?: string;
      field?: string;
      chapters?: Array<{
        orderIndex: number;
        title: string;
        objective?: string;
        textExcerpt: string;
      }>;
    };

    const validChapters = (Array.isArray(chapters) ? chapters : []).filter(
      (c) => String(c.textExcerpt || '').trim().length >= 30
    );

    if (validChapters.length < 2) {
      res.status(400).json({
        error: 'يتطلب الفحص الدلالي للاتساق المنطقي وجود نص مؤلف في فصلين على الأقل للمقارنة بينهما.',
      });
      return;
    }

    const ai = getGeminiClient();
    const chaptersCorpus = validChapters
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .slice(0, 12)
      .map(
        (c) =>
          `=== الفصل (${c.orderIndex}): ${c.title} ===\nالهدف: ${c.objective || 'غير محدد'}\nالنص:\n${String(c.textExcerpt || '').slice(0, 2600)}`
      )
      .join('\n\n');

    const prompt = `
أنت «مراقب الاتساق المنطقي» المحكم للرسائل والأبحاث العلمية المتقدمة.
عنوان البحث: ${projectTitle || 'بحث أكاديمي'}
التخصص: ${field || 'الدراسات الأكاديمية'}

فصول وأجزاء المخطوط:
${chaptersCorpus}

المطلوب بدقة ومنهجية صارمة:
1. استخرج الأطروحات والمفاهيم الرئيسية المتقاطعة عبر الفصول (\`keyThesesEvaluated\`).
2. افحص الاتساق المنطقي بين الأجزاء المختلفة ورصد أيّاً من:
   - \`thesis_conflict\`: تضارب أو تعارض صريح أو ضمني بين أطروحتين أو نتيجتين أو موقفين نظريين عبر فصلين مختلفين (مثلاً: إثبات علاقة أو أثر في فصل ثم نفيها أو التشكيك فيها في فصل آخر دون تفسير، أو تضارب أرقام/استنتاجات).
   - \`unjustified_repetition\`: تكرار غير مبرر لفكرة أو حجة كاملة بين جزءين دون إضافة تحليلية أو إحالة تراكمية تبرر إعادة الطرح.
   - \`conceptual_drift\`: تغيّر غير منضبط في تعريف مفهوم رئيسي أو نطاقه الاصطلاحي بين الفصول.
3. أرجع تقييماً موضوعياً \`overallConsistencyScore\` (من 0 إلى 100)، وملخصاً تنفيذياً بالعربية الفصحى الرصينة \`executiveSummary\`.
4. لكل تنبيه في \`deepAlerts\` (حتى 6 تنبيهات حقيقية فقط، أو قائمة فارغة إذا كان المخطوط متسقاً تماماً)، اقتبس نصاً فعلياً دقيقاً من كلا الفصلين في \`partAExcerpt\` و\`partBExcerpt\` حتى يتمكن المحرر من استبداله مباشرة.
`.trim();

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallConsistencyScore: { type: Type.NUMBER },
            executiveSummary: { type: Type.STRING },
            keyThesesEvaluated: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            deepAlerts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  alertType: {
                    type: Type.STRING,
                    enum: ['thesis_conflict', 'unjustified_repetition', 'conceptual_drift'],
                  },
                  severity: {
                    type: Type.STRING,
                    enum: ['critical', 'warning'],
                  },
                  conceptLabel: { type: Type.STRING },
                  partAChapterOrder: { type: Type.NUMBER },
                  partAChapterTitle: { type: Type.STRING },
                  partAExcerpt: { type: Type.STRING },
                  partBChapterOrder: { type: Type.NUMBER },
                  partBChapterTitle: { type: Type.STRING },
                  partBExcerpt: { type: Type.STRING },
                  diagnosisArabic: { type: Type.STRING },
                  resolutionGuidanceArabic: { type: Type.STRING },
                },
                required: [
                  'alertType',
                  'severity',
                  'conceptLabel',
                  'partAChapterOrder',
                  'partAChapterTitle',
                  'partAExcerpt',
                  'partBChapterOrder',
                  'partBChapterTitle',
                  'partBExcerpt',
                  'diagnosisArabic',
                  'resolutionGuidanceArabic',
                ],
              },
            },
          },
          required: ['overallConsistencyScore', 'executiveSummary', 'keyThesesEvaluated', 'deepAlerts'],
        },
      },
    });

    const parsed = safeParseJson<{
      overallConsistencyScore?: number;
      executiveSummary?: string;
      keyThesesEvaluated?: string[];
      deepAlerts?: Array<{
        alertType: 'thesis_conflict' | 'unjustified_repetition' | 'conceptual_drift';
        severity: 'critical' | 'warning';
        conceptLabel: string;
        partAChapterOrder: number;
        partAChapterTitle: string;
        partAExcerpt: string;
        partBChapterOrder: number;
        partBChapterTitle: string;
        partBExcerpt: string;
        diagnosisArabic: string;
        resolutionGuidanceArabic: string;
      }>;
    }>(response.text, {
      overallConsistencyScore: 90,
      executiveSummary: '',
      keyThesesEvaluated: [],
      deepAlerts: [],
    });

    const clampedScore = Math.max(
      15,
      Math.min(100, Math.round(Number(parsed.overallConsistencyScore || 90)))
    );

    res.json({
      overallConsistencyScore: clampedScore,
      executiveSummary: String(parsed.executiveSummary || ''),
      keyThesesEvaluated: (parsed.keyThesesEvaluated || []).slice(0, 8),
      deepAlerts: (parsed.deepAlerts || []).slice(0, 6),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

app.post('/api/manuscript/logical-consistency-reconcile', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      field = '',
      alert,
    } = (req.body || {}) as {
      projectTitle?: string;
      field?: string;
      alert?: {
        alertType: 'thesis_conflict' | 'unjustified_repetition' | 'conceptual_drift';
        conceptLabel: string;
        partAChapterOrder: number;
        partAChapterTitle: string;
        partAExcerpt: string;
        partBChapterOrder: number;
        partBChapterTitle: string;
        partBExcerpt: string;
        diagnosisArabic: string;
      };
    };

    if (!alert || !alert.partBExcerpt) {
      res.status(400).json({ error: 'بيانات الخلل المنطقي المستهدف غير مكتملة.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = `
أنت محرر علمي رفيع المستوى متخصص في توحيد الاتساق المنطقي في الأطروحات العلمية.
عنوان البحث: ${projectTitle || 'بحث أكاديمي'}
التخصص: ${field || 'الدراسات الأكاديمية'}
نوع الخلل: ${alert.alertType === 'thesis_conflict' ? 'تضارب أطروحات' : alert.alertType === 'conceptual_drift' ? 'تباين مفهومي' : 'تكرار غير مبرر'}
المفهوم المحوري: ${alert.conceptLabel}
التشخيص: ${alert.diagnosisArabic}

الموضع الأول — الفصل (${alert.partAChapterOrder}): ${alert.partAChapterTitle}
«${alert.partAExcerpt}»

الموضع الثاني — الفصل (${alert.partBChapterOrder}): ${alert.partBChapterTitle}
«${alert.partBExcerpt}»

المطلوب:
اقترح خيارَين عمليَين رصينَين بالعربية الفصحى لإعادة الصياغة:
- الخيار الأول يستهدف \`part_b\` (تعديل صياغة الفصل اللاحق لتنسجم منطقياً مع الفصل السابق أو تتحول من تكرار إلى بناء تراكمي).
- الخيار الثاني (سواء لـ \`part_b\` بمنهجية توفيقية ناقدة أو لـ \`part_a\` بوضع قيد سياقي يمهد للاستثناء) لكي يزول التضارب/التكرار نهائياً مع سلامة الأسلوب الأكاديمي.
`.trim();

    const response = await callGeminiWithResilience(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            options: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  targetPart: { type: Type.STRING, enum: ['part_a', 'part_b'] },
                  strategyLabel: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  rewrittenText: { type: Type.STRING },
                },
                required: ['targetPart', 'strategyLabel', 'rationale', 'rewrittenText'],
              },
            },
          },
          required: ['options'],
        },
      },
    });

    const parsed = safeParseJson<{
      options?: Array<{
        targetPart: 'part_a' | 'part_b';
        strategyLabel: string;
        rationale: string;
        rewrittenText: string;
      }>;
    }>(response.text, { options: [] });

    res.json({
      options: (parsed.options || []).slice(0, 2),
    });
  } catch (err) {
    sendFormattedError(res, err);
  }
});

function isFatalGeminiAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('UNAUTHENTICATED')
  );
}

// 14b. Scientific Plagiarism Detector: Live Published Research Databases Comparison & Citation Percentage Report
const PLAG_STOPWORDS = new Set([
  'في', 'من', 'على', 'إلى', 'عن', 'أن', 'إن', 'كان', 'كانت', 'هذا', 'هذه', 'ذلك', 'تلك',
  'التي', 'الذي', 'الذين', 'ما', 'لا', 'لم', 'لن', 'قد', 'مع', 'بين', 'أو', 'ثم', 'كما',
  'وقد', 'ومن', 'وفي', 'وعلى', 'حيث', 'خلال', 'بشكل', 'عند', 'بعد', 'قبل', 'حتى', 'كل',
  'بعض', 'غير', 'دون', 'نحو', 'لدى', 'إذ', 'إذا', 'لأن', 'حول', 'أي', 'وهو', 'وهي',
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were', 'have', 'has',
  'had', 'not', 'but', 'can', 'will', 'into', 'than', 'then', 'its', 'their', 'these',
  'those', 'such', 'which', 'through', 'between', 'study', 'research', 'results',
]);

function normalizePlagText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeNormalizedWords(normalized: string): string[] {
  return normalized
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
}

function tokenizeContentWords(normalized: string): string[] {
  return tokenizeNormalizedWords(normalized).filter(
    (w) => w.length >= 3 && !PLAG_STOPWORDS.has(w)
  );
}

function buildWordNgrams(words: string[], n: number): Set<string> {
  const grams = new Set<string>();
  if (words.length < n) return grams;
  for (let i = 0; i <= words.length - n; i += 1) {
    grams.add(words.slice(i, i + n).join(' '));
  }
  return grams;
}

function splitManuscriptSentences(content: string): string[] {
  const cleaned = (content || '')
    .replace(/^#{1,4}\s+.+$/gm, '')
    .replace(/^\([٠-٩1-9]+\)/gm, '')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/(?<=[.!?؟])\s+|\n{2,}/)
    .map((s) => s.replace(/^>\s*/, '').trim())
    .filter((s) => {
      const wc = tokenizeNormalizedWords(normalizePlagText(s)).length;
      return wc >= 7 && s.length >= 30;
    });
}

function extractTopSearchQueries(
  pages: Array<{ content: string; sectionTitle?: string }>,
  projectTitle: string,
  field: string
): { arQueries: string[]; enQueries: string[] } {
  const combined = pages
    .map((p) => `${p.sectionTitle || ''} ${p.content || ''}`)
    .join(' ');
  const norm = normalizePlagText(combined);
  const words = tokenizeContentWords(norm);

  const arFreq = new Map<string, number>();
  const enFreq = new Map<string, number>();
  for (const w of words) {
    if (/[\u0600-\u06FF]/.test(w)) {
      arFreq.set(w, (arFreq.get(w) || 0) + 1);
    } else if (/^[a-z0-9]{3,}$/.test(w)) {
      enFreq.set(w, (enFreq.get(w) || 0) + 1);
    }
  }

  const topArTerms = Array.from(arFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([w]) => w);
  const topEnTerms = Array.from(enFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([w]) => w);

  const arQueries: string[] = [];
  if (topArTerms.length >= 3) {
    arQueries.push(topArTerms.slice(0, 4).join(' '));
  }
  if (topArTerms.length >= 6) {
    arQueries.push(topArTerms.slice(3, 7).join(' '));
  }
  if (arQueries.length === 0 && (projectTitle || field)) {
    arQueries.push(`${projectTitle} ${field}`.trim().slice(0, 80));
  }

  const enQueries: string[] = [];
  if (topEnTerms.length >= 3) {
    enQueries.push(topEnTerms.slice(0, 5).join(' '));
  } else {
    const asciiFallback = `${projectTitle} ${field}`
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (asciiFallback.length >= 4) {
      enQueries.push(asciiFallback.slice(0, 80));
    }
  }

  return {
    arQueries: Array.from(new Set(arQueries.filter(Boolean))).slice(0, 2),
    enQueries: Array.from(new Set(enQueries.filter(Boolean))).slice(0, 2),
  };
}

function buildBestMatchedExcerpt(
  sentenceContentWords: string[],
  workCorpusRaw: string
): string {
  const sentences = (workCorpusRaw || '')
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);
  if (sentences.length === 0) {
    return (workCorpusRaw || '').slice(0, 220).trim();
  }
  const sentSet = new Set(sentenceContentWords);
  let best = sentences[0];
  let bestHits = -1;
  for (const s of sentences) {
    const cWords = tokenizeContentWords(normalizePlagText(s));
    let hits = 0;
    for (const w of cWords) {
      if (sentSet.has(w)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      best = s;
    }
  }
  return best.slice(0, 240);
}

app.post('/api/manuscript/plagiarism-check', async (req: Request, res: Response) => {
  try {
    const {
      scope = 'current_page',
      projectTitle = '',
      field = '',
      citationStyle = 'apa7',
      pages = [],
      projectSources = [],
    } = req.body as {
      scope?: PlagiarismScanScope;
      projectTitle?: string;
      field?: string;
      citationStyle?: CitationStyle;
      pages?: Array<{
        pageId: string;
        pageNumber: number;
        sectionTitle?: string;
        content: string;
        footnotes?: Array<{
          marker?: string;
          text?: string;
          sourceId?: string;
          sourceTitle?: string;
          doiOrUrl?: string;
        }>;
      }>;
      projectSources?: Array<{
        id: string;
        title: string;
        authors?: string;
        year?: string;
        publisherOrJournal?: string;
        databaseProvider?: string;
        doiOrUrl?: string;
        analyticalSummary?: string;
        extractedExcerpt?: string;
        keyQuotes?: Array<{ quote?: string }>;
        language?: 'ar' | 'foreign';
      }>;
    };

    const validPages = (Array.isArray(pages) ? pages : []).filter(
      (pg) => String(pg?.content || '').trim().length >= 12
    );
    if (validPages.length === 0) {
      res.status(400).json({
        error: 'النطاق المحدد لا يحتوي على صفحات محررة كافية لإجراء فحص الانتحال العلمي.',
      });
      return;
    }

    const scannedPages = validPages.slice(0, 30);

    // Step 1: Extract bilingual academic search queries (with Gemini enhancement if available)
    const deterministicQueries = extractTopSearchQueries(scannedPages, projectTitle, field);
    let arSearchQueries = [...deterministicQueries.arQueries];
    let enSearchQueries = [...deterministicQueries.enQueries];

    const sampleTextForQueries = scannedPages
      .slice(0, 5)
      .map((p) => `[ص ${p.pageNumber}] ${(p.sectionTitle || '')} ${(p.content || '').slice(0, 480)}`)
      .join('\n');

    if (process.env.GEMINI_API_KEY) {
      try {
        const ai = getGeminiClient();
        const qRes = await callGeminiWithResilience(ai, {
          model: PRIMARY_MODEL,
          contents: `استخرج استعلامي بحث علميين (2 عربي + 2 إنجليزي، كل استعلام 3-6 كلمات) لمقارنة هذا النص البحثي مع الأبحاث المنشورة في قواعد البيانات العالمية:\nالعنوان: ${projectTitle} | التخصص: ${field}\nالنص:\n${sampleTextForQueries.slice(0, 2600)}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                arQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
                enQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['arQueries', 'enQueries'],
            },
          },
        });
        const parsedQ = safeParseJson<{ arQueries?: string[]; enQueries?: string[] }>(qRes.text, {});
        if (Array.isArray(parsedQ.arQueries) && parsedQ.arQueries.length > 0) {
          arSearchQueries = Array.from(
            new Set([
              ...parsedQ.arQueries.map((s) => String(s || '').trim()).filter(Boolean),
              ...arSearchQueries,
            ])
          ).slice(0, 3);
        }
        if (Array.isArray(parsedQ.enQueries) && parsedQ.enQueries.length > 0) {
          enSearchQueries = Array.from(
            new Set([
              ...parsedQ.enQueries.map((s) => String(s || '').trim()).filter(Boolean),
              ...enSearchQueries,
            ])
          ).slice(0, 3);
        }
      } catch (qErr) {
        if (isFatalGeminiAuthError(qErr)) throw qErr;
      }
    }

    // Step 2: Query real live published research databases concurrently
    const primaryArQuery = arSearchQueries[0] || projectTitle || field || 'البحث العلمي';
    const secondaryArQuery = arSearchQueries[1] || primaryArQuery;
    const primaryEnQuery = enSearchQueries[0] || (projectTitle && !/[\u0600-\u06FF]/.test(projectTitle) ? projectTitle : 'academic scientific research methodology');
    const secondaryEnQuery = enSearchQueries[1] || primaryEnQuery;

    const [
      oaAr1,
      oaAr2,
      oaEn1,
      crEn1,
      crEn2,
      doajWorks,
      epmcWorks,
      arxivWorks,
      s2Works,
      univWorks,
    ] = await Promise.all([
      fetchOpenAlex(primaryArQuery, { langFilter: 'ar', perPage: 8 }),
      secondaryArQuery !== primaryArQuery
        ? fetchOpenAlex(secondaryArQuery, { langFilter: 'ar', perPage: 6 })
        : Promise.resolve([]),
      fetchOpenAlex(primaryEnQuery, { langFilter: 'en', perPage: 8 }),
      fetchCrossref(primaryEnQuery, 8),
      secondaryEnQuery !== primaryEnQuery ? fetchCrossref(secondaryEnQuery, 5) : Promise.resolve([]),
      fetchDoaj(primaryEnQuery, 6),
      fetchEuropePmc(primaryEnQuery, 5),
      fetchArxiv(primaryEnQuery, 5),
      fetchSemanticScholar(primaryEnQuery, 6),
      fetchUniversityRepositories(primaryEnQuery, 5),
    ]);

    const databasesQueried: string[] = [
      'OpenAlex',
      'Crossref DOI',
      'DOAJ',
      'Europe PMC / PubMed',
      'arXiv',
      'Semantic Scholar',
      'مستودعات الجامعات العالمية',
      'مكتبة مراجع المشروع المحكّمة',
    ];

    interface ComparisonWork {
      id: string;
      title: string;
      authors: string;
      year: string;
      publisherOrJournal: string;
      databaseProvider: string;
      doiOrUrl: string;
      language: 'ar' | 'foreign';
      rawText: string;
      normText: string;
      allWords: string[];
      contentWords: string[];
      contentWordSet: Set<string>;
      grams3: Set<string>;
      grams4: Set<string>;
      isAlreadyInLibrary: boolean;
    }

    const libraryTitleSet = new Set(
      (projectSources || []).map((s) => normalizePlagText(s.title)).filter(Boolean)
    );
    const libraryDoiSet = new Set(
      (projectSources || []).map((s) => String(s.doiOrUrl || '').trim().toLowerCase()).filter(Boolean)
    );

    const comparisonPool: ComparisonWork[] = [];
    const seenWorkKeys = new Set<string>();

    const registerComparisonWork = (item: {
      id: string;
      title: string;
      authors: string;
      year: string;
      publisherOrJournal: string;
      databaseProvider: string;
      doiOrUrl: string;
      language: 'ar' | 'foreign';
      rawText: string;
      isAlreadyInLibrary: boolean;
    }) => {
      const titleNorm = normalizePlagText(item.title);
      if (!titleNorm || titleNorm.length < 4) return;
      if (FAKE_DOI_OR_PLACEHOLDER_REGEX.test(item.title)) return;
      const key = `${titleNorm.slice(0, 70)}|${item.year}`;
      if (seenWorkKeys.has(key)) return;
      seenWorkKeys.add(key);

      const rawText = `${item.title}. ${item.rawText || ''}`.trim();
      const normText = normalizePlagText(rawText);
      const allWords = tokenizeNormalizedWords(normText);
      const contentWords = tokenizeContentWords(normText);
      if (contentWords.length < 4) return;

      comparisonPool.push({
        ...item,
        rawText,
        normText,
        allWords,
        contentWords,
        contentWordSet: new Set(contentWords),
        grams3: buildWordNgrams(allWords, 3),
        grams4: buildWordNgrams(allWords, 4),
      });
    };

    // Include project's own saved sources first so saved excerpts/abstracts are verified accurately
    for (const s of projectSources || []) {
      const quotesText = (s.keyQuotes || []).map((q) => q.quote || '').filter(Boolean).join(' ');
      const bodyText = [s.analyticalSummary || '', s.extractedExcerpt || '', quotesText]
        .filter(Boolean)
        .join(' ');
      if (bodyText.trim().length < 20) continue;
      registerComparisonWork({
        id: s.id,
        title: s.title,
        authors: s.authors || 'مؤلفون متعددون',
        year: s.year || 'د.ت',
        publisherOrJournal: s.publisherOrJournal || s.databaseProvider || 'مكتبة المشروع',
        databaseProvider: s.databaseProvider || 'مكتبة المشروع',
        doiOrUrl: s.doiOrUrl || '',
        language: s.language === 'ar' || /[\u0600-\u06FF]/.test(s.title) ? 'ar' : 'foreign',
        rawText: bodyText,
        isAlreadyInLibrary: true,
      });
    }

    // Register all live fetched works from global published research databases
    const allLiveWorks = [
      ...oaAr1,
      ...oaAr2,
      ...oaEn1,
      ...crEn1,
      ...crEn2,
      ...doajWorks,
      ...epmcWorks,
      ...arxivWorks,
      ...s2Works,
      ...univWorks,
    ];

    for (const w of allLiveWorks) {
      const normT = normalizePlagText(w.title);
      const lowDoi = String(w.doiOrUrl || '').trim().toLowerCase();
      const inLib = libraryTitleSet.has(normT) || (Boolean(lowDoi) && libraryDoiSet.has(lowDoi));
      registerComparisonWork({
        id: w.id,
        title: w.title,
        authors: w.authors || 'مؤلفون متعددون',
        year: w.year || 'د.ت',
        publisherOrJournal: w.publisherOrJournal || w.databaseProvider,
        databaseProvider: w.databaseProvider,
        doiOrUrl: w.doiOrUrl || '',
        language: w.language,
        rawText: w.abstractText || w.title,
        isAlreadyInLibrary: inLib,
      });
    }

    // Step 3: Evaluate every substantive sentence across scanned pages via n-gram + token containment
    interface SentenceEval {
      pageId: string;
      pageNumber: number;
      sectionTitle: string;
      sentence: string;
      wordCount: number;
      footnotes: NonNullable<(typeof scannedPages)[number]['footnotes']>;
      pageContent: string;
    }

    const sentenceEvals: SentenceEval[] = [];
    let totalWordsScanned = 0;
    const pageWordCounts = new Map<string, number>();

    for (const pg of scannedPages) {
      const pgWords = tokenizeNormalizedWords(normalizePlagText(pg.content || '')).length;
      const safePgWords = Math.max(1, pgWords);
      pageWordCounts.set(pg.pageId, safePgWords);
      totalWordsScanned += safePgWords;

      const sents = splitManuscriptSentences(pg.content || '');
      for (const s of sents) {
        const swc = Math.max(1, tokenizeNormalizedWords(normalizePlagText(s)).length);
        sentenceEvals.push({
          pageId: pg.pageId,
          pageNumber: pg.pageNumber,
          sectionTitle: pg.sectionTitle || `الصفحة ${pg.pageNumber}`,
          sentence: s,
          wordCount: swc,
          footnotes: pg.footnotes || [],
          pageContent: pg.content || '',
        });
      }
    }

    const isSourceCitedOnPage = (
      work: ComparisonWork,
      footnotes: SentenceEval['footnotes'],
      pageContent: string
    ): boolean => {
      const normWorkTitle = normalizePlagText(work.title);
      const lowDoi = work.doiOrUrl.trim().toLowerCase();
      const firstAuthorSurname = normalizePlagText(
        (work.authors || '').split(/[؛;,]/)[0]?.split(/\s+/).slice(-1)[0] || ''
      );

      for (const fn of footnotes) {
        if (fn.sourceId && fn.sourceId === work.id) return true;
        if (lowDoi && fn.doiOrUrl && fn.doiOrUrl.trim().toLowerCase() === lowDoi) return true;
        const fnTitleNorm = normalizePlagText(fn.sourceTitle || fn.text || '');
        if (fnTitleNorm && normWorkTitle && fnTitleNorm.includes(normWorkTitle.slice(0, 32))) {
          return true;
        }
        if (firstAuthorSurname.length >= 3 && fnTitleNorm.includes(firstAuthorSurname)) {
          return true;
        }
      }

      if (firstAuthorSurname.length >= 3) {
        const normPage = normalizePlagText(pageContent);
        const yearDigits = String(work.year || '').match(/\d{4}/)?.[0] || '';
        const parenRe = new RegExp(`\\([^()\\n]*${firstAuthorSurname}[^()\\n]*\\)`);
        if (parenRe.test(normPage)) return true;
        if (yearDigits && normPage.includes(firstAuthorSurname) && normPage.includes(yearDigits)) {
          return true;
        }
      }

      return false;
    };

    const findings: PlagiarismSentenceFinding[] = [];
    const matchedWordWeightByPage = new Map<string, { citedWords: number; unattributedWords: number }>();
    const findingCountBySentenceKey = new Set<string>();

    const recordFinding = (
      ev: SentenceEval,
      work: ComparisonWork,
      similarityPct: number,
      matchType: PlagiarismMatchType,
      customExcerpt?: string
    ) => {
      const sentKey = `${ev.pageId}::${ev.sentence.slice(0, 75)}`;
      if (findingCountBySentenceKey.has(sentKey)) return;
      findingCountBySentenceKey.add(sentKey);

      const properlyCited = isSourceCitedOnPage(work, ev.footnotes, ev.pageContent);
      const clippedSim = Math.max(20, Math.min(100, Math.round(similarityPct)));

      const authorShort = (work.authors || 'مؤلفون متعددون').split(/[؛;,]/)[0]?.trim() || 'مؤلفون';
      const yearStr = work.year || 'د.ت';
      const recommendedCitationArabic =
        citationStyle === 'ieee' ||
        citationStyle === 'vancouver' ||
        citationStyle === 'ama' ||
        citationStyle === 'acs' ||
        citationStyle === 'chicago' ||
        citationStyle === 'turabian' ||
        citationStyle === 'oscola' ||
        citationStyle === 'arabic_academic'
          ? `${work.authors}، «${work.title}»، ${work.publisherOrJournal} (${yearStr}).`
          : `(${authorShort}، ${yearStr}) — ${work.title}`;

      findings.push({
        id: `plag-${ev.pageId}-${findings.length + 1}`,
        pageId: ev.pageId,
        pageNumber: ev.pageNumber,
        sectionTitle: ev.sectionTitle,
        manuscriptExcerpt: ev.sentence.slice(0, 320),
        matchedSourceId: work.id,
        matchedSourceTitle: work.title,
        matchedSourceAuthors: work.authors,
        matchedSourceYear: work.year || 'د.ت',
        matchedPublisherOrJournal: work.publisherOrJournal,
        matchedDatabase: work.databaseProvider,
        matchedDoiOrUrl: work.doiOrUrl,
        matchedExcerpt:
          customExcerpt ||
          buildBestMatchedExcerpt(tokenizeContentWords(normalizePlagText(ev.sentence)), work.rawText),
        matchedLanguage: work.language,
        matchType,
        sentenceSimilarityPct: clippedSim,
        isProperlyCited: properlyCited,
        isAlreadyInLibrary: work.isAlreadyInLibrary,
        recommendedCitationArabic,
      });

      const cur = matchedWordWeightByPage.get(ev.pageId) || {
        citedWords: 0,
        unattributedWords: 0,
      };
      const weighted = Math.round(ev.wordCount * (clippedSim / 100));
      if (properlyCited) cur.citedWords += weighted;
      else cur.unattributedWords += weighted;
      matchedWordWeightByPage.set(ev.pageId, cur);
    };

    for (const ev of sentenceEvals) {
      const normSent = normalizePlagText(ev.sentence);
      const sentAllWords = tokenizeNormalizedWords(normSent);
      const sentContentWords = tokenizeContentWords(normSent);
      if (sentContentWords.length < 4) continue;

      const sentGrams3 = buildWordNgrams(sentAllWords, 3);
      const sentGrams4 = buildWordNgrams(sentAllWords, 4);

      let bestWork: ComparisonWork | null = null;
      let bestScore = 0;
      let bestHits3 = 0;
      let bestHits4 = 0;

      for (const work of comparisonPool) {
        if (work.language === 'ar' !== /[\u0600-\u06FF]/.test(ev.sentence)) {
          // Deterministic n-gram match requires same script; cross-lingual is checked in optional AI pass
          continue;
        }

        let tokenHits = 0;
        for (const w of sentContentWords) {
          if (work.contentWordSet.has(w)) tokenHits += 1;
        }
        const tokenContainment = tokenHits / sentContentWords.length;

        let hits3 = 0;
        if (sentGrams3.size > 0 && work.grams3.size > 0) {
          for (const g of sentGrams3) {
            if (work.grams3.has(g)) hits3 += 1;
          }
        }
        let hits4 = 0;
        if (sentGrams4.size > 0 && work.grams4.size > 0) {
          for (const g of sentGrams4) {
            if (work.grams4.has(g)) hits4 += 1;
          }
        }

        const gram3Ratio = sentGrams3.size > 0 ? hits3 / sentGrams3.size : 0;
        const gram4Ratio = sentGrams4.size > 0 ? hits4 / sentGrams4.size : 0;
        const combinedScore = Math.max(
          gram4Ratio * 0.55 + gram3Ratio * 0.25 + tokenContainment * 0.35,
          gram3Ratio * 0.6 + tokenContainment * 0.4,
          hits4 >= 2 ? 0.55 + gram3Ratio * 0.45 : 0
        );

        const qualifies =
          hits4 >= 2 ||
          hits3 >= 3 ||
          combinedScore >= 0.42 ||
          (tokenHits >= 5 && tokenContainment >= 0.56);

        if (qualifies && combinedScore > bestScore) {
          bestScore = combinedScore;
          bestWork = work;
          bestHits3 = hits3;
          bestHits4 = hits4;
        }
      }

      if (bestWork) {
        const pct = Math.min(99, Math.round(bestScore * 100));
        const matchType: PlagiarismMatchType =
          pct >= 78 || bestHits4 >= 5
            ? 'exact_overlap'
            : pct >= 52 || bestHits3 >= 4
              ? 'near_verbatim'
              : 'paraphrase_similarity';
        recordFinding(ev, bestWork, pct, matchType);
      }
    }

    // Step 4: Optional semantic / cross-lingual paraphrase audit via Gemini strictly grounded on retrieved works [W0..Wn]
    if (process.env.GEMINI_API_KEY && comparisonPool.length > 0 && sentenceEvals.length > 0) {
      const worksForAi = comparisonPool.slice(0, 18);
      const unflaggedEvals = sentenceEvals
        .filter((ev) => !findingCountBySentenceKey.has(`${ev.pageId}::${ev.sentence.slice(0, 75)}`))
        .slice(0, 22);

      if (unflaggedEvals.length > 0) {
        try {
          const ai = getGeminiClient();
          const semanticPrompt = `أنت نظام كشف انتحال علمي دقيق. قارن الجمل البحثية المرصودة [S0..S${unflaggedEvals.length - 1}] بملخصات الأبحاث المنشورة الحقيقية [W0..W${worksForAi.length - 1}] فقط.
أبلغ فقط عن حالات التطابق المفهومي/إعادة الصياغة القوية أو الترجمة الحرفية من مصدر منشور (بنسبة >= 58%). لا تخترع أي تطابق ضعيف أو مصادفة عامة.

جمل المخطوط:
${unflaggedEvals.map((e, i) => `[S${i}] (ص ${e.pageNumber}) ${e.sentence.slice(0, 220)}`).join('\n')}

الأبحاث المنشورة الحقيقية المسترجعة:
${worksForAi
  .map(
    (w, i) =>
      `[W${i}] ${w.title} | ${w.authors} (${w.year}) | ${w.databaseProvider}\nالمقتطف: ${w.rawText.slice(0, 280)}`
  )
  .join('\n')}`;

          const aiRes = await callGeminiWithResilience(ai, {
            model: PRIMARY_MODEL,
            contents: semanticPrompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  matches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        sentenceIndex: { type: Type.INTEGER },
                        workIndex: { type: Type.INTEGER },
                        similarityPct: { type: Type.INTEGER },
                        matchedExcerpt: { type: Type.STRING },
                      },
                      required: ['sentenceIndex', 'workIndex', 'similarityPct', 'matchedExcerpt'],
                    },
                  },
                },
                required: ['matches'],
              },
            },
          });

          const parsedSemantic = safeParseJson<{
            matches?: Array<{
              sentenceIndex: number;
              workIndex: number;
              similarityPct: number;
              matchedExcerpt: string;
            }>;
          }>(aiRes.text, { matches: [] });

          for (const m of parsedSemantic.matches || []) {
            const ev = unflaggedEvals[m.sentenceIndex];
            const work = worksForAi[m.workIndex];
            if (!ev || !work) continue;
            const sim = Number(m.similarityPct);
            if (!Number.isFinite(sim) || sim < 58) continue;
            const matchType: PlagiarismMatchType =
              sim >= 82 ? 'exact_overlap' : sim >= 68 ? 'near_verbatim' : 'paraphrase_similarity';
            recordFinding(
              ev,
              work,
              Math.min(92, sim),
              matchType,
              String(m.matchedExcerpt || '').slice(0, 240)
            );
          }
        } catch (semErr) {
          if (isFatalGeminiAuthError(semErr)) throw semErr;
        }
      }
    }

    // Step 5: Aggregate Page-by-Page Breakdown, Matched Sources & Executive Citation Percentage Report
    const pageBreakdown: PlagiarismPageBreakdown[] = scannedPages.map((pg) => {
      const wc = pageWordCounts.get(pg.pageId) || 1;
      const weights = matchedWordWeightByPage.get(pg.pageId) || {
        citedWords: 0,
        unattributedWords: 0,
      };
      const pageFindings = findings.filter((f) => f.pageId === pg.pageId);
      const rawCitedPct = Math.min(100, (weights.citedWords / wc) * 100);
      const rawUnattrPct = Math.min(100 - rawCitedPct, (weights.unattributedWords / wc) * 100);
      const totalSim = Math.min(100, Number((rawCitedPct + rawUnattrPct).toFixed(1)));
      return {
        pageId: pg.pageId,
        pageNumber: pg.pageNumber,
        sectionTitle: pg.sectionTitle || `الصفحة ${pg.pageNumber}`,
        wordCount: wc,
        similarityPct: totalSim,
        unattributedSimilarityPct: Number(rawUnattrPct.toFixed(1)),
        properlyCitedPct: Number(rawCitedPct.toFixed(1)),
        findingsCount: pageFindings.length,
      };
    });

    const totalCitedWords = Array.from(matchedWordWeightByPage.values()).reduce(
      (s, w) => s + w.citedWords,
      0
    );
    const totalUnattributedWords = Array.from(matchedWordWeightByPage.values()).reduce(
      (s, w) => s + w.unattributedWords,
      0
    );

    const safeTotalWords = Math.max(1, totalWordsScanned);
    const citedSimilarityPct = Number(
      Math.min(100, (totalCitedWords / safeTotalWords) * 100).toFixed(1)
    );
    const unattributedSimilarityPct = Number(
      Math.min(100 - citedSimilarityPct, (totalUnattributedWords / safeTotalWords) * 100).toFixed(1)
    );
    const overallSimilarityPct = Number(
      Math.min(100, citedSimilarityPct + unattributedSimilarityPct).toFixed(1)
    );
    const originalityPct = Number(Math.max(0, 100 - overallSimilarityPct).toFixed(1));

    const verdictLevel: PlagiarismScanReport['verdictLevel'] =
      overallSimilarityPct <= 12 && unattributedSimilarityPct <= 6
        ? 'original'
        : unattributedSimilarityPct <= 8 && overallSimilarityPct <= 22
          ? 'acceptable_with_citations'
          : overallSimilarityPct <= 28
            ? 'needs_paraphrase'
            : 'high_similarity';

    const verdictLabelAr =
      verdictLevel === 'original'
        ? 'نسبة أصالة علمية مرتفعة (ضمن الحد الآمن للنشر)'
        : verdictLevel === 'acceptable_with_citations'
          ? 'نسبة اقتباس مقبولة مع وجود توثيقات صحيحة'
          : verdictLevel === 'needs_paraphrase'
            ? 'نسبة تشابه متوسطة تتطلب إعادة صياغة وتوثيقاً إضافياً'
            : 'تنبيه: نسبة تشابه مرتفعة تستوجب المعالجة الأكاديمية الفورية';

    const verdictSummaryAr =
      findings.length === 0
        ? `تمت مقارنة ${scannedPages.length} صفحة (${totalWordsScanned} كلمة) مع ${comparisonPool.length} دراسة وبحثاً منشوراً في ${databasesQueried.length} قواعد بيانات ومستودعات محكّمة، ولم تُرصد تطابقات نصية متجاوزة للحد الأكاديمي.`
        : `رُصد ${findings.length} مقتطفاً متشابهاً عبر ${scannedPages.length} صفحة؛ بلغت نسبة الاقتباس الإجمالية ${overallSimilarityPct}% (منها ${citedSimilarityPct}% موثّق أصولياً، و${unattributedSimilarityPct}% غير موثّق يتطلب الإحالة أو إعادة الصياغة).`;

    // Build matched sources summary
    const sourceFindingsMap = new Map<string, PlagiarismSentenceFinding[]>();
    for (const f of findings) {
      const list = sourceFindingsMap.get(f.matchedSourceId) || [];
      list.push(f);
      sourceFindingsMap.set(f.matchedSourceId, list);
    }

    const workById = new Map(comparisonPool.map((w) => [w.id, w]));
    const matchedSources: PlagiarismMatchedSource[] = Array.from(sourceFindingsMap.entries())
      .map(([srcId, list]) => {
        const w = workById.get(srcId);
        const avgSim =
          list.reduce((sum, item) => sum + item.sentenceSimilarityPct, 0) / Math.max(1, list.length);
        return {
          id: srcId,
          title: w?.title || list[0].matchedSourceTitle,
          authors: w?.authors || list[0].matchedSourceAuthors,
          year: w?.year || list[0].matchedSourceYear,
          publisherOrJournal: w?.publisherOrJournal || list[0].matchedPublisherOrJournal,
          databaseProvider: w?.databaseProvider || list[0].matchedDatabase,
          doiOrUrl: w?.doiOrUrl || list[0].matchedDoiOrUrl,
          abstractSnippet: (w?.rawText || list[0].matchedExcerpt).slice(0, 220),
          language: w?.language || list[0].matchedLanguage,
          similarityPct: Number(avgSim.toFixed(1)),
          matchedFindingsCount: list.length,
          isAlreadyInLibrary: w?.isAlreadyInLibrary ?? list[0].isAlreadyInLibrary,
        };
      })
      .sort((a, b) => b.matchedFindingsCount - a.matchedFindingsCount || b.similarityPct - a.similarityPct);

    findings.sort((a, b) => {
      if (a.isProperlyCited !== b.isProperlyCited) return a.isProperlyCited ? 1 : -1;
      return b.sentenceSimilarityPct - a.sentenceSimilarityPct;
    });

    const report: PlagiarismScanReport = {
      scope,
      scannedPagesCount: scannedPages.length,
      totalWordsScanned,
      overallSimilarityPct,
      originalityPct,
      citedSimilarityPct,
      unattributedSimilarityPct,
      verdictLevel,
      verdictLabelAr,
      verdictSummaryAr,
      databasesQueried,
      matchedSources,
      findings,
      pageBreakdown,
      scannedAt: new Date().toISOString(),
    };

    res.json(report);
  } catch (err) {
    sendFormattedError(res, err);
  }
});

// 14c. Automatic Chapter Abstract Summarizer (مساعد التلخيص التلقائي للفصول)
function countAbstractWords(text: string): number {
  return (text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function resolveAbstractLengthSpec(
  preset: ChapterAbstractLengthPreset,
  customWordCount?: number
): { targetWords: number; range: [number, number]; styleInstruction: string } {
  if (preset === 'concise') {
    return {
      targetWords: 95,
      range: [75, 115],
      styleInstruction: 'ملخص تنفيذي موجز ومكثف في حدود 85 إلى 110 كلمات يركز على الفكرة المركزية والنتيجة الأهم.',
    };
  }
  if (preset === 'comprehensive') {
    return {
      targetWords: 300,
      range: [255, 350],
      styleInstruction: 'ملخص تنفيذي موسّع وشامل في حدود 270 إلى 330 كلمة يستوعب الفكرة المركزية والمنهجية وأبرز الحجج والنتائج الرئيسية التفصيلية.',
    };
  }
  if (preset === 'custom') {
    const clamped = Math.max(60, Math.min(450, Math.round(Number(customWordCount) || 160)));
    const minW = Math.max(45, Math.round(clamped * 0.85));
    const maxW = Math.round(clamped * 1.15);
    return {
      targetWords: clamped,
      range: [minW, maxW],
      styleInstruction: `ملخص تنفيذي مضبوط الطول في حدود ${clamped} كلمة (بين ${minW} و ${maxW} كلمة تقريباً) يغطي الفكرة المركزية والنتائج الرئيسية.`,
    };
  }
  return {
    targetWords: 175,
    range: [145, 210],
    styleInstruction: 'ملخص تنفيذي قياسي محكّم (APA / الدوريات العلمية) في حدود 160 إلى 195 كلمة متوازن بين التأصيل والنتائج.',
  };
}

function sampleChapterPagesEvenly<T>(items: T[], maxItems: number): T[] {
  if (items.length <= maxItems) return items;
  const result: T[] = [];
  const step = (items.length - 1) / (maxItems - 1);
  const used = new Set<number>();
  for (let i = 0; i < maxItems; i += 1) {
    const idx = Math.round(i * step);
    if (!used.has(idx)) {
      used.add(idx);
      result.push(items[idx]);
    }
  }
  return result;
}

function buildGroundedExtractiveAbstract(params: {
  chapter: { id: string; orderIndex: number; title: string; objective?: string };
  pages: Array<{ pageId: string; pageNumber: number; sectionTitle?: string; content: string }>;
  field: string;
  targetWords: number;
  range: [number, number];
  lengthPreset: ChapterAbstractLengthPreset;
  includeEnglish: boolean;
  chapterFingerprint: string;
}): ChapterExecutiveAbstractItem {
  const { chapter, pages, field, targetWords, range, lengthPreset, includeEnglish, chapterFingerprint } = params;
  const allSentences = pages
    .flatMap((pg) =>
      (pg.content || '')
        .replace(/^#{1,4}\s+.+$/gm, '')
        .split(/(?<=[.!?؟])\s+|\n{2,}/)
        .map((s) => s.replace(/^>\s*/, '').trim())
        .filter((s) => s.length >= 28)
    );

  const thesisSentence =
    allSentences[0] ||
    chapter.objective ||
    `يتناول الفصل ${chapter.orderIndex} «${chapter.title}» الإشكالية العلمية المحورية في تخصص ${field || 'البحث الأكاديمي'}.`;

  const resultCueRegex = /(?:خلصت|أظهرت|أسفرت|نتج|النتائج|توصّل|اتضح|تبين|نسبة|ارتفاع|انخفاض|مؤشر|علاقة|أثر)/i;
  const methodCueRegex = /(?:منهج|تحليل|دراسة|استقراء|مقارن|ميداني|إحصائي|نموذج|عينة|أداة)/i;

  const resultCandidates = allSentences.filter((s, idx) => idx > 0 && resultCueRegex.test(s));
  const methodCandidate =
    allSentences.find((s) => methodCueRegex.test(s)) ||
    'اعتمد الفصل على المنهج التحليلي والاستقرائي الموثق في فحص المعطيات والأدبيات العلمية.';

  const chosenResults = (resultCandidates.length > 0 ? resultCandidates : allSentences.slice(-3))
    .filter((s) => s !== thesisSentence)
    .slice(0, 4);

  const assembledParts: string[] = [
    `يتناول الفصل ${chapter.orderIndex} بعنوان «${chapter.title}» الفكرة المركزية التالية: ${thesisSentence}`,
    `وعلى الصعيد المنهجي، ${methodCandidate}`,
  ];
  if (chosenResults.length > 0) {
    assembledParts.push(`وتتمثل أبرز النتائج الرئيسية التي خلص إليها الفصل في: ${chosenResults.join(' ')}`);
  }
  if (targetWords >= 220 && allSentences.length > 4) {
    const extraMid = allSentences.slice(1, Math.min(allSentences.length - 1, 6));
    assembledParts.push(...extraMid);
  }

  let words = assembledParts.join(' ').split(/\s+/).filter(Boolean);
  if (words.length > range[1]) {
    words = words.slice(0, range[1]);
  }
  const abstractAr = `${words.join(' ').replace(/[،؛\s]+$/, '')}.`;

  const keywordsRaw = [
    chapter.title,
    field || 'البحث العلمي',
    'الفكرة المركزية',
    'النتائج الرئيسية',
  ]
    .map((k) => k.trim())
    .filter(Boolean);

  return {
    chapterId: chapter.id,
    chapterOrder: chapter.orderIndex,
    chapterTitle: chapter.title,
    lengthPreset,
    targetWords,
    actualWords: countAbstractWords(abstractAr),
    abstractAr,
    abstractEn: includeEnglish
      ? `Chapter ${chapter.orderIndex} ("${chapter.title}") examines its central thesis within ${field || 'academic research'}, applying a structured analytical methodology and synthesizing ${chosenResults.length || 1} core research outcomes derived directly from its ${pages.length} drafted pages.`
      : undefined,
    centralThesis: thesisSentence,
    keyResults: chosenResults.length > 0 ? chosenResults : [thesisSentence],
    methodologyNote: methodCandidate,
    keywordsAr: Array.from(new Set(keywordsRaw)).slice(0, 5),
    coverage: {
      coversCentralThesis: Boolean(thesisSentence),
      coversKeyResults: chosenResults.length > 0,
      coversMethodology: Boolean(methodCandidate),
      groundedPagesCount: pages.length,
      targetWordRange: range,
    },
    chapterFingerprint,
    generatedAt: new Date().toISOString(),
    usedLocalFallback: true,
  };
}

app.post('/api/manuscript/chapter-abstract-summarizer', async (req: Request, res: Response) => {
  try {
    const {
      projectTitle = '',
      subtitle = '',
      field = '',
      documentType = 'book',
      citationStyle = 'apa7',
      chapter,
      chapterPages = [],
      lengthPreset = 'standard',
      customWordCount,
      includeEnglish = false,
      chapterFingerprint = '',
    } = req.body as {
      projectTitle?: string;
      subtitle?: string;
      field?: string;
      documentType?: string;
      citationStyle?: string;
      chapter?: {
        id: string;
        orderIndex: number;
        title: string;
        objective?: string;
      };
      chapterPages?: Array<{
        pageId: string;
        pageNumber: number;
        sectionTitle?: string;
        content: string;
      }>;
      lengthPreset?: ChapterAbstractLengthPreset;
      customWordCount?: number;
      includeEnglish?: boolean;
      chapterFingerprint?: string;
    };

    if (!chapter || !chapter.title?.trim()) {
      res.status(400).json({ error: 'يرجى تحديد الفصل المطلوب إنشاء ملخصه التنفيذي.' });
      return;
    }

    const validPages = (Array.isArray(chapterPages) ? chapterPages : []).filter(
      (pg) => String(pg?.content || '').trim().length >= 15
    );
    if (validPages.length === 0) {
      res.status(400).json({
        error: `الفصل «${chapter.title}» لا يحتوي على صفحات محررة كافية بعد لإنشاء ملخص تنفيذي مبني على المحتوى الفعلي.`,
      });
      return;
    }

    const { targetWords, range, styleInstruction } = resolveAbstractLengthSpec(
      lengthPreset,
      customWordCount
    );

    const sampledPages = sampleChapterPagesEvenly(validPages, 24);
    const totalChapterWords = validPages.reduce(
      (sum, p) => sum + countAbstractWords(p.content || ''),
      0
    );
    const charBudgetPerPage = Math.max(420, Math.floor(20000 / Math.max(1, sampledPages.length)));

    const chapterBodyDigest = sampledPages
      .map(
        (pg) =>
          `[ص ${pg.pageNumber}${pg.sectionTitle ? ` — ${pg.sectionTitle}` : ''}]\n${String(pg.content || '')
            .trim()
            .slice(0, charBudgetPerPage)}`
      )
      .join('\n\n---\n\n')
      .slice(0, 22000);

    const fallbackItem = buildGroundedExtractiveAbstract({
      chapter,
      pages: validPages,
      field,
      targetWords,
      range,
      lengthPreset,
      includeEnglish,
      chapterFingerprint,
    });

    if (!process.env.GEMINI_API_KEY) {
      res.json(fallbackItem);
      return;
    }

    const ai = getGeminiClient();
    const prompt = `أنت أستاذ أكاديمي ومحرر علمي محكّم. المطلوب إنشاء «ملخص تنفيذي» (Executive Abstract) للفصل التالي بناءً على محتواه الفعلي المحرر أدناه حصراً دون اختراع أي معطى غير وارد في النص.

معايير المشروع:
- عنوان العمل: "${projectTitle}"${subtitle ? ` (${subtitle})` : ''}
- التخصص: "${field || 'الدراسات الأكاديمية'}" | نوع العمل: ${documentType} | نظام التوثيق: ${citationStyle}
- الفصل ${chapter.orderIndex}: "${chapter.title}" (الهدف المخطط: ${chapter.objective || 'غير محدد'})
- إجمالي الصفحات المحررة: ${validPages.length} صفحة (${totalChapterWords} كلمة)

ضابط الطول المطلوب بدقة:
${styleInstruction}
الحد المستهدف الدقيق: قرابة ${targetWords} كلمة (المجال المقبول: من ${range[0]} إلى ${range[1]} كلمة).

متطلبات الشمولية الإلزامية في الملخص:
1. إبراز الفكرة المركزية (Central Thesis) التي يدور حولها الفصل بوضوح ودقة.
2. استخلاص وتضمين النتائج الرئيسية (Key Results / Conclusions) التي أثبتها الفصل من واقع صفحاته (الأوائل والأواسط والخاتمة).
3. توضيح الإطار المنهجي وأسلوب المعالجة البحثية المتبع.
4. الصياغة باللغة العربية الفصحى الأكاديمية الرصينة في فقرة أو فقرتين متماسكتين دون نقاط نقطية داخل abstractAr.
${includeEnglish ? '5. تقديم ترجمة علمية محكمة مكافئة في abstractEn بطول متقارب.' : '5. اجعل abstractEn سلسلة نصية فارغة "".'}

المحتوى الفعلي لصفحات الفصل:
${chapterBodyDigest}`;

    try {
      const aiRes = await callGeminiWithResilience(ai, {
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              centralThesis: { type: Type.STRING },
              keyResults: { type: Type.ARRAY, items: { type: Type.STRING } },
              methodologyNote: { type: Type.STRING },
              abstractAr: { type: Type.STRING },
              abstractEn: { type: Type.STRING },
              keywordsAr: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'centralThesis',
              'keyResults',
              'methodologyNote',
              'abstractAr',
              'abstractEn',
              'keywordsAr',
            ],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(aiRes.text, {});
      const abstractAr = String(parsed.abstractAr || '').trim() || fallbackItem.abstractAr;
      const centralThesis = String(parsed.centralThesis || '').trim() || fallbackItem.centralThesis;
      const methodologyNote =
        String(parsed.methodologyNote || '').trim() || fallbackItem.methodologyNote;
      const keyResults = Array.isArray(parsed.keyResults)
        ? parsed.keyResults.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
        : fallbackItem.keyResults;
      const keywordsAr = Array.isArray(parsed.keywordsAr)
        ? parsed.keywordsAr.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
        : fallbackItem.keywordsAr;
      const abstractEn = includeEnglish
        ? String(parsed.abstractEn || '').trim() || fallbackItem.abstractEn
        : undefined;

      const actualWords = countAbstractWords(abstractAr);

      const responseItem: ChapterExecutiveAbstractItem = {
        chapterId: chapter.id,
        chapterOrder: chapter.orderIndex,
        chapterTitle: chapter.title,
        lengthPreset,
        targetWords,
        actualWords,
        abstractAr,
        abstractEn,
        centralThesis,
        keyResults: keyResults.length > 0 ? keyResults : fallbackItem.keyResults,
        methodologyNote,
        keywordsAr: keywordsAr.length > 0 ? keywordsAr : fallbackItem.keywordsAr,
        coverage: {
          coversCentralThesis: centralThesis.length >= 12,
          coversKeyResults: keyResults.length > 0,
          coversMethodology: methodologyNote.length >= 10,
          groundedPagesCount: validPages.length,
          targetWordRange: range,
        },
        chapterFingerprint,
        generatedAt: new Date().toISOString(),
        usedLocalFallback: false,
      };

      res.json(responseItem);
    } catch (aiErr) {
      if (isRateLimitOrTransientError(aiErr)) {
        res.json(fallbackItem);
        return;
      }
      throw aiErr;
    }
  } catch (err) {
    sendFormattedError(res, err);
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Academic Research Studio listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
