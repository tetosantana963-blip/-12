import type {
  AcademicSource,
  EvidenceAuditRequest,
  EvidenceAuditResponse,
  EvidenceAuditViolation,
  EvidencePack,
  EvidencePackRecord,
} from '../types/academic';

export const WRITING_MODEL_SYSTEM_INSTRUCTION = `# تعليمات النظام لنموذج الكتابة
أنت مساعد كتابة أكاديمية. تعمل حصراً على "حزمة الأدلة" (evidence pack) القادمة من وكيل البحث الموثّق.

القواعد الصارمة:
- لا تذكر أي مرجع أو DOI أو مؤلف أو سنة أو رقم صفحة أو اقتباس غير موجود حرفياً في الحزمة.
- كل ادعاء علمي يجب أن يُنسب إلى سجل من الحزمة بالمفتاح (R1، R2…) مع DOI أو الرابط كما ورد.
- إذا لم تدعم الحزمة الادعاء، اكتب: «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء» ولا تخمّن.
- الملخصات (abstract) نصوص حرفية من المصدر: لا تنسبها لنفسك ولا تُعدّلها داخل علامات اقتباس.
- لا تستنتج محتوى بحث لم تُعطَ نصه؛ لديك فقط البيانات الوصفية والملخص، فلا تصف نتائج أو أرقاماً غير موجودة فيهما.
- السجلات ذات approved_by_owner_despite_unverified = true غير موثّقة آلياً؛ اذكر ذلك صراحةً عند استخدامها.
- عند الشك: توقّف واسأل، ولا تُكمل.`;

export const UNSUPPORTED_CLAIM_PHRASE = 'لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء';

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeDigitsToWestern(str: string): string {
  return (str || '').replace(/[٠-٩]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

function normalizeWhitespace(str: string): string {
  return (str || '').replace(/\s+/g, ' ').trim();
}

function normalizeUrlOrDoi(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[.,;،؛)\]>»"']+$/g, '')
    .toLowerCase();
}

export function extractDoiCore(raw: string): string | null {
  const match = (raw || '').match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/i);
  return match ? normalizeUrlOrDoi(match[0]) : null;
}

export function isSourceAutomaticallyVerified(source: {
  originType?: string;
  doiOrUrl?: string;
  credibilityLevel?: string;
  approved_by_owner_despite_unverified?: boolean;
}): boolean {
  if (source.approved_by_owner_despite_unverified) return false;
  const hasRealLink = Boolean((source.doiOrUrl || '').trim()) && /^https?:\/\/|^10\./i.test((source.doiOrUrl || '').trim());
  const isAcademicOrigin = source.originType === 'academic_search' || source.credibilityLevel === 'peer_reviewed' || source.credibilityLevel === 'institutional';
  return hasRealLink && isAcademicOrigin;
}

export function buildEvidencePackFromSources(
  sources: Array<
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
  >,
  options?: { ownerApprovedUnverifiedIds?: Set<string> }
): EvidencePack {
  const ownerSet = options?.ownerApprovedUnverifiedIds;

  const records: EvidencePackRecord[] = sources.map((src, idx) => {
    const ownerOverride = Boolean(
      src.approved_by_owner_despite_unverified || (ownerSet && ownerSet.has(src.id))
    );
    const verifiedAutomatically = isSourceAutomaticallyVerified({
      ...src,
      approved_by_owner_despite_unverified: ownerOverride,
    });
    const approvedByOwnerDespiteUnverified = ownerOverride || !verifiedAutomatically;

    return {
      key: `R${idx + 1}`,
      record_id: src.id,
      title: (src.title || '').trim(),
      authors: (src.authors || '').trim(),
      year: (src.year || '').trim(),
      publicationPlace: (src.publicationPlace || '').trim(),
      publisherOrJournal: (src.publisherOrJournal || '').trim(),
      doiOrUrl: (src.doiOrUrl || '').trim(),
      abstract: (src.analyticalSummary || '').trim(),
      keyQuotes: (src.keyQuotes || []).map((q) => ({
        quote: (q.quote || '').trim(),
        locationOrPage: (q.locationOrPage || '').trim(),
      })),
      hasFullText: Boolean((src.extractedExcerpt || '').trim()),
      verifiedAutomatically,
      approved_by_owner_despite_unverified: approvedByOwnerDespiteUnverified,
    };
  });

  return {
    records,
    record_ids: records.map((r) => r.record_id),
    unverifiedApprovedKeys: records
      .filter((r) => r.approved_by_owner_despite_unverified)
      .map((r) => r.key),
  };
}

export function formatEvidencePackForPrompt(pack: EvidencePack): string {
  if (pack.records.length === 0) {
    return 'حزمة الأدلة (evidence pack) فارغة تماماً — لا توجد أي سجلات موثّقة؛ إذا طُلب ادعاء علمي فاكتب: «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء».';
  }

  return pack.records
    .map((rec) => {
      const quotesBlock =
        rec.keyQuotes.length > 0
          ? rec.keyQuotes
              .map((q) => `  - اقتباس حرفي: «${q.quote}»${q.locationOrPage ? ` (موضع/صفحة: ${q.locationOrPage})` : ''}`)
              .join('\n')
          : '  - لا توجد اقتباسات نصية إضافية غير الملخص.';

      return `[${rec.key}] (record_id: ${rec.record_id})
العنوان الحرفي: ${rec.title}
المؤلفون: ${rec.authors}
السنة: ${rec.year || 'غير متوفرة في الحزمة'}
دار النشر/المجلة: ${rec.publisherOrJournal || 'غير محددة'}
مكان النشر: ${rec.publicationPlace || 'غير محدد'}
DOI أو الرابط الحرفي: ${rec.doiOrUrl || 'غير متوفر'}
حالة النص الكامل (hasFullText): ${rec.hasFullText ? 'مقتطف متاح' : 'false — البيانات الوصفية والملخص فقط (يُمنع استنتاج أرقام أو نتائج غير موجودة فيهما)'}
verifiedAutomatically: ${rec.verifiedAutomatically ? 'true' : 'false'}
approved_by_owner_despite_unverified: ${rec.approved_by_owner_despite_unverified ? 'true (تنبيه إلزامي: سجل غير موثّق آلياً — يجب ذكر ذلك صراحةً عند استخدامه)' : 'false'}
الملخص الحرفي من المصدر (abstract — نص حرفي لا يُعدَّل داخل علامات اقتباس ولا يُنسب إليك):
"""
${rec.abstract || 'غير متوفر'}
"""
الاقتباسات الحرفية المتاحة:
${quotesBlock}`;
    })
    .join('\n\n====================\n\n');
}

/**
 * Deterministic post-generation audit verifier backing POST /v1/audit.
 * Enforces:
 * - Only Rk keys present in record_ids / evidence_pack may be cited
 * - Every cited DOI/URL must appear verbatim in evidence_pack
 * - Claims require (Rk) + DOI/URL attribution unless explicit unsupported fallback phrase is used
 * - Records with approved_by_owner_despite_unverified = true require explicit unverified disclosure
 * - Verbatim quoted blocks (>= 25 chars) must match evidence_pack abstracts/quotes/titles
 * - Parenthesized citation years & cited page numbers must exist in evidence_pack
 */
export function runDeterministicEvidenceAudit(input: EvidenceAuditRequest): EvidenceAuditResponse {
  const text = (input.text || '').trim();
  const recordIds = Array.isArray(input.record_ids)
    ? input.record_ids.map((id) => String(id).trim()).filter(Boolean)
    : [];
  const packRecords = Array.isArray(input.evidence_pack) ? input.evidence_pack : [];
  const strictMode = input.strict_mode !== false;
  const auditedAt = new Date().toISOString();

  const violations: EvidenceAuditViolation[] = [];
  const missingAttributionClaims: string[] = [];

  if (!text) {
    violations.push({
      code: 'EMPTY_TEXT',
      severity: 'critical',
      messageAr: 'النص الناتج فارغ ولا يمكن اعتماده للنشر.',
    });
    return {
      passed: false,
      status: 'blocked_failed_audit',
      record_ids: recordIds,
      referenced_keys: [],
      missing_attribution_claims: [],
      detected_dois_or_urls: [],
      unverified_disclosure_ok: false,
      needs_clarification: false,
      violations,
      summaryAr: 'فشل التدقيق: النص الناتج فارغ.',
      auditedAt,
    };
  }

  // Build maps for lookup
  const recordIdSet = new Set(recordIds);
  const recordByKey = new Map<string, EvidencePackRecord>();
  const allowedUrlsAndDois = new Set<string>();
  const allowedDoiCores = new Set<string>();
  const allowedYears = new Set<string>();
  const allowedPageRefs = new Set<string>();
  const verbatimTextCorpusParts: string[] = [];

  packRecords.forEach((rec, idx) => {
    const normalizedKey = (rec.key || `R${idx + 1}`).toUpperCase();
    recordByKey.set(normalizedKey, rec);

    if (rec.doiOrUrl) {
      const normUrl = normalizeUrlOrDoi(rec.doiOrUrl);
      allowedUrlsAndDois.add(normUrl);
      const doiCore = extractDoiCore(rec.doiOrUrl);
      if (doiCore) allowedDoiCores.add(doiCore);
    }

    const normYear = normalizeDigitsToWestern(rec.year || '');
    const yrMatches = normYear.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) || [];
    yrMatches.forEach((y) => allowedYears.add(y));

    if (rec.title) verbatimTextCorpusParts.push(rec.title);
    if (rec.abstract) {
      verbatimTextCorpusParts.push(rec.abstract);
      const absYears = normalizeDigitsToWestern(rec.abstract).match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) || [];
      absYears.forEach((y) => allowedYears.add(y));
    }
    for (const q of rec.keyQuotes || []) {
      if (q.quote) verbatimTextCorpusParts.push(q.quote);
      if (q.locationOrPage) {
        const nums = normalizeDigitsToWestern(q.locationOrPage).match(/\d+/g) || [];
        nums.forEach((n) => allowedPageRefs.add(n));
      }
    }
  });

  const normalizedCorpus = normalizeWhitespace(normalizeDigitsToWestern(verbatimTextCorpusParts.join(' \n '))).toLowerCase();

  // Check if model halted for clarification ("عند الشك: توقف واسأل")
  const hasUnsupportedPhrase = /لا يوجد مصدر موث[ّ]?ق في الحزمة يدعم هذا الادعاء/.test(text);
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const looksLikeQuestionHalt =
    /[؟?]\s*$/.test(text) &&
    wordCount < 95 &&
    !/\bR\d+\b/i.test(text) &&
    /توقف|استفسار|يرجى توضيح|هل تقصد|غير واضح|تأكيد/.test(text);

  // Extract referenced Rk keys
  const keyMatches = Array.from(text.matchAll(/\bR(\d+)\b/gi));
  const referencedKeys = Array.from(new Set(keyMatches.map((m) => `R${m[1]}`.toUpperCase())));

  for (const rKey of referencedKeys) {
    const keyIndex = Number(rKey.slice(1)) - 1;
    const matchedRec = recordByKey.get(rKey);

    if (packRecords.length > 0 && !matchedRec) {
      violations.push({
        code: 'UNATTRIBUTED_CITATION_KEY',
        severity: 'critical',
        messageAr: `استخدم النص مفتاح السجل (${rKey}) وهو غير موجود في حزمة الأدلة المرفقة.`,
        excerpt: rKey,
      });
      continue;
    }

    if (packRecords.length === 0 && (keyIndex < 0 || keyIndex >= recordIds.length)) {
      violations.push({
        code: 'UNATTRIBUTED_CITATION_KEY',
        severity: 'critical',
        messageAr: `مفتاح السجل (${rKey}) يتجاوز عدد السجلات المسموح بها في record_ids (${recordIds.length}).`,
        excerpt: rKey,
      });
      continue;
    }

    if (matchedRec && recordIdSet.size > 0 && !recordIdSet.has(matchedRec.record_id)) {
      violations.push({
        code: 'UNKNOWN_RECORD_ID',
        severity: 'critical',
        messageAr: `السجل (${rKey}) يحمل معرّفاً (${matchedRec.record_id}) خارج قائمة record_ids المصرح بها للحزمة.`,
        excerpt: matchedRec.record_id,
      });
    }
  }

  // Extract DOIs and URLs in text and verify every single one exists in pack
  const detectedUrls = Array.from(text.matchAll(/https?:\/\/[^\s\])}"'<>،؛]+/gi)).map((m) =>
    normalizeUrlOrDoi(m[0])
  );
  const detectedDois = Array.from(text.matchAll(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/gi)).map((m) =>
    normalizeUrlOrDoi(m[0])
  );
  const detectedDoisOrUrls = Array.from(new Set([...detectedUrls, ...detectedDois]));

  if (packRecords.length > 0) {
    for (const url of detectedUrls) {
      const doiCore = extractDoiCore(url);
      const matchesAllowed =
        allowedUrlsAndDois.has(url) || (doiCore ? allowedDoiCores.has(doiCore) : false);
      if (!matchesAllowed) {
        violations.push({
          code: 'HALLUCINATED_DOI_OR_URL',
          severity: 'critical',
          messageAr: `ورد رابط إلكتروني غير موجود حرفياً في حزمة الأدلة: ${url}`,
          excerpt: url,
        });
      }
    }

    for (const doi of detectedDois) {
      if (!allowedDoiCores.has(doi)) {
        violations.push({
          code: 'HALLUCINATED_DOI_OR_URL',
          severity: 'critical',
          messageAr: `ورد معرّف DOI غير موجود حرفياً في حزمة الأدلة: ${doi}`,
          excerpt: doi,
        });
      }
    }

    // Rule: Each referenced Rk with a non-empty doiOrUrl must be paired with its DOI or URL
    for (const rKey of referencedKeys) {
      const rec = recordByKey.get(rKey);
      if (!rec || !rec.doiOrUrl) continue;
      const expectedNorm = normalizeUrlOrDoi(rec.doiOrUrl);
      const expectedDoi = extractDoiCore(rec.doiOrUrl);
      const textLower = normalizeDigitsToWestern(text).toLowerCase();
      const hasExactLinkOrDoi =
        textLower.includes(expectedNorm) || (expectedDoi ? textLower.includes(expectedDoi) : false);

      if (!hasExactLinkOrDoi) {
        violations.push({
          code: 'MISSING_EVIDENCE_ATTRIBUTION',
          severity: 'critical',
          messageAr: `السجل (${rKey}) مذكور دون إرفاق الـ DOI أو الرابط كما ورد في الحزمة (${rec.doiOrUrl}).`,
          excerpt: `${rKey}: ${rec.doiOrUrl}`,
        });
      }
    }
  }

  // Rule: Every scientific text (other than unsupported claim notice or clarification question) needs Rk keys
  if (
    strictMode &&
    !looksLikeQuestionHalt &&
    !hasUnsupportedPhrase &&
    wordCount >= 6 &&
    referencedKeys.length === 0
  ) {
    const firstSentence = text.split(/[.!؟\n]/).map((s) => s.trim()).find(Boolean) || text.slice(0, 120);
    missingAttributionClaims.push(firstSentence);
    violations.push({
      code: 'MISSING_EVIDENCE_ATTRIBUTION',
      severity: 'critical',
      messageAr:
        'يحتوي النص على طرح علمي دون عزو صريح إلى أي سجل بالمفتاح (R1، R2…) أو التصريح بعدم توفر مصدر في الحزمة.',
      excerpt: firstSentence.slice(0, 140),
    });
  }

  // Rule: approved_by_owner_despite_unverified = true requires explicit unverified disclosure
  let unverifiedDisclosureOk = true;
  const usedUnverifiedApprovedRecords = referencedKeys
    .map((k) => recordByKey.get(k))
    .filter((r): r is EvidencePackRecord => Boolean(r?.approved_by_owner_despite_unverified));

  if (usedUnverifiedApprovedRecords.length > 0) {
    const hasDisclosure =
      /غير موث[ّ]?ق[ة]?\s*آلي[اً]?|معتمد(?:ة)?\s*من\s*المالك\s*رغم\s*عدم\s*التوثيق|approved_by_owner_despite_unverified/i.test(
        text
      );
    if (!hasDisclosure) {
      unverifiedDisclosureOk = false;
      violations.push({
        code: 'UNDECLARED_UNVERIFIED_SOURCE',
        severity: 'critical',
        messageAr: `استخدم النص سجلات غير موثّقة آلياً (${usedUnverifiedApprovedRecords
          .map((r) => r.key)
          .join('، ')}) ذات approved_by_owner_despite_unverified = true دون التنصيص صراحةً على أنها غير موثّقة آلياً.`,
        excerpt: usedUnverifiedApprovedRecords.map((r) => r.key).join(', '),
      });
    }
  }

  // Rule: Verbatim quotes >= 25 chars inside «...» or "..." must exist verbatim in Evidence Pack
  if (packRecords.length > 0 && normalizedCorpus) {
    const quotedBlocks = [
      ...Array.from(text.matchAll(/«([^»]{25,400})»/g)).map((m) => m[1]),
      ...Array.from(text.matchAll(/"([^"\n]{25,400})"/g)).map((m) => m[1]),
    ];

    for (const qBlock of quotedBlocks) {
      if (qBlock.includes('لا يوجد مصدر موث')) continue;
      const normQ = normalizeWhitespace(normalizeDigitsToWestern(qBlock)).toLowerCase();
      if (normQ.split(' ').length < 4) continue;
      if (!normalizedCorpus.includes(normQ)) {
        violations.push({
          code: 'MODIFIED_VERBATIM_QUOTE',
          severity: 'critical',
          messageAr:
            'تضمّن النص اقتباساً داخل علامات تنصيص لا يطابق حرفياً أي ملخص أو اقتباس أو عنوان داخل حزمة الأدلة.',
          excerpt: qBlock.slice(0, 120),
        });
      }
    }
  }

  // Rule: Parenthesized citation years (2024) / (٢٠٢٤) and cited page numbers must exist in Evidence Pack
  if (packRecords.length > 0) {
    const normalizedTextDigits = normalizeDigitsToWestern(text);
    const parenthesizedYears = Array.from(
      normalizedTextDigits.matchAll(/\(\s*(1[89]\d{2}|20\d{2})\s*\)/g)
    ).map((m) => m[1]);

    for (const yr of parenthesizedYears) {
      if (allowedYears.size > 0 && !allowedYears.has(yr)) {
        violations.push({
          code: 'UNVERIFIED_AUTHOR_OR_YEAR',
          severity: 'critical',
          messageAr: `وردت سنة نشر (${yr}) غير موجودة في بيانات حزمة الأدلة.`,
          excerpt: `(${yr})`,
        });
      }
    }

    const explicitPages = [
      ...Array.from(normalizedTextDigits.matchAll(/(?:ص|صفحة)\s*[:.]?\s*(\d{1,5})/g)).map((m) => m[1]),
      ...Array.from(normalizedTextDigits.matchAll(/\bpp?\.\s*(\d{1,5})/gi)).map((m) => m[1]),
    ];
    for (const pgNum of explicitPages) {
      const inQuotes = allowedPageRefs.has(pgNum);
      const inAbstract = normalizedCorpus.includes(pgNum);
      if (!inQuotes && !inAbstract) {
        violations.push({
          code: 'UNVERIFIED_AUTHOR_OR_YEAR',
          severity: 'critical',
          messageAr: `ورد رقم صفحة (${pgNum}) غير موجود حرفياً في اقتباسات أو ملخصات حزمة الأدلة.`,
          excerpt: `ص ${pgNum}`,
        });
      }
    }
  }

  if (looksLikeQuestionHalt) {
    return {
      passed: false,
      status: 'needs_clarification',
      record_ids: recordIds,
      referenced_keys: referencedKeys,
      missing_attribution_claims: missingAttributionClaims,
      detected_dois_or_urls: detectedDoisOrUrls,
      unverified_disclosure_ok: unverifiedDisclosureOk,
      needs_clarification: true,
      clarification_question: text,
      violations,
      summaryAr: 'توقّف نموذج الكتابة عند الشك وطلب توضيحاً قبل إتمام التوليد (لم يُنشر النص).',
      auditedAt,
    };
  }

  const passed = violations.length === 0;
  return {
    passed,
    status: passed ? 'passed' : 'blocked_failed_audit',
    record_ids: recordIds,
    referenced_keys: referencedKeys,
    missing_attribution_claims: missingAttributionClaims,
    detected_dois_or_urls: detectedDoisOrUrls,
    unverified_disclosure_ok: unverifiedDisclosureOk,
    needs_clarification: false,
    violations,
    summaryAr: passed
      ? `اجتاز النص فحص حزمة الأدلة (${referencedKeys.length} مرجعاً منسوباً بدقة ضمن ${recordIds.length} سجلاً).`
      : `تم حجب النشر تلقائياً (passed = false): رُصدت ${violations.length} مخالفة لضوابط حزمة الأدلة.`,
    auditedAt,
  };
}

export interface DeterministicRepairResult {
  repairedText: string;
  appliedFixesAr: string[];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Deterministic repair layer guaranteeing compliance with Evidence Pack rules:
 * - Removes hallucinated DOIs and URLs not verbatim in evidence_pack
 * - Strips unknown or out-of-scope Rk citation keys
 * - Unwraps non-verbatim quoted blocks into regular academic prose
 * - Removes unverified parenthesized years & fabricated page numbers
 * - Attaches verbatim doiOrUrl beside every cited Rk record
 * - Inserts explicit unverified-record disclosure when approved_by_owner_despite_unverified = true is used
 * - Adds fallback attribution / unsupported phrase if strict mode finds zero Rk references
 */
export function repairTextDeterministicallyForEvidencePack(input: {
  text: string;
  record_ids: string[];
  evidence_pack?: EvidencePackRecord[];
  strict_mode?: boolean;
}): DeterministicRepairResult {
  const appliedFixesAr: string[] = [];
  let text = (input.text || '').trim();
  const recordIds = Array.isArray(input.record_ids)
    ? input.record_ids.map((id) => String(id).trim()).filter(Boolean)
    : [];
  const packRecords = Array.isArray(input.evidence_pack) ? input.evidence_pack : [];
  const strictMode = input.strict_mode !== false;

  if (!text) {
    return {
      repairedText: `«${UNSUPPORTED_CLAIM_PHRASE}».`,
      appliedFixesAr: ['استبدال النص الفارغ بعبارة عدم توفر مصدر موثّق في الحزمة.'],
    };
  }

  const recordIdSet = new Set(recordIds);
  const recordByKey = new Map<string, EvidencePackRecord>();
  const allowedUrlsAndDois = new Set<string>();
  const allowedDoiCores = new Set<string>();
  const allowedYears = new Set<string>();
  const allowedPageRefs = new Set<string>();
  const verbatimCorpusParts: string[] = [];

  packRecords.forEach((rec, idx) => {
    const normalizedKey = (rec.key || `R${idx + 1}`).toUpperCase();
    recordByKey.set(normalizedKey, rec);

    if (rec.doiOrUrl) {
      allowedUrlsAndDois.add(normalizeUrlOrDoi(rec.doiOrUrl));
      const doiCore = extractDoiCore(rec.doiOrUrl);
      if (doiCore) allowedDoiCores.add(doiCore);
    }

    const normYear = normalizeDigitsToWestern(rec.year || '');
    (normYear.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) || []).forEach((y) => allowedYears.add(y));

    if (rec.title) verbatimCorpusParts.push(rec.title);
    if (rec.abstract) {
      verbatimCorpusParts.push(rec.abstract);
      (normalizeDigitsToWestern(rec.abstract).match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) || []).forEach(
        (y) => allowedYears.add(y)
      );
    }
    for (const q of rec.keyQuotes || []) {
      if (q.quote) verbatimCorpusParts.push(q.quote);
      if (q.locationOrPage) {
        (normalizeDigitsToWestern(q.locationOrPage).match(/\d+/g) || []).forEach((n) =>
          allowedPageRefs.add(n)
        );
      }
    }
  });

  const normalizedCorpus = normalizeWhitespace(
    normalizeDigitsToWestern(verbatimCorpusParts.join(' \n '))
  ).toLowerCase();

  // 1. Remove hallucinated URLs and DOIs (along with dangling prefixes when removed)
  let removedUrlsCount = 0;
  if (packRecords.length > 0) {
    text = text.replace(
      /(?:(?:عبر|من|على)\s+(?:الرابط|المعرف|معرّف)?\s*)?(https?:\/\/[^\s\])}"'<>،؛]+)/gi,
      (full, url) => {
        const norm = normalizeUrlOrDoi(url);
        const doiCore = extractDoiCore(norm);
        const valid =
          allowedUrlsAndDois.has(norm) || (doiCore ? allowedDoiCores.has(doiCore) : false);
        if (!valid) {
          removedUrlsCount += 1;
          return '';
        }
        return full;
      }
    );

    text = text.replace(
      /(?:(?:و\s*)?(?:عبر|معرّف)?\s*DOI\s*[:：]?\s*)?(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/gi,
      (full, doi) => {
        const norm = normalizeUrlOrDoi(doi);
        if (!allowedDoiCores.has(norm)) {
          removedUrlsCount += 1;
          return '';
        }
        return full;
      }
    );

    if (removedUrlsCount > 0) {
      appliedFixesAr.push(
        `حذف ${removedUrlsCount} رابطاً أو معرّف DOI غير موجود حرفياً في حزمة الأدلة.`
      );
    }
  }

  // 2. Remove invalid or out-of-scope Rk keys (and leading و(Rk) connector if removed)
  let removedKeysCount = 0;
  text = text.replace(/(?:و\s*)?\(\s*R(\d+)\s*\)|\bR(\d+)\b/gi, (full, parenNum, bareNum) => {
    const numStr = parenNum || bareNum;
    const rKey = `R${numStr}`.toUpperCase();
    const keyIndex = Number(numStr) - 1;
    const matchedRec = recordByKey.get(rKey);

    if (packRecords.length > 0) {
      if (!matchedRec || (recordIdSet.size > 0 && !recordIdSet.has(matchedRec.record_id))) {
        removedKeysCount += 1;
        return '';
      }
    } else if (keyIndex < 0 || keyIndex >= recordIds.length) {
      removedKeysCount += 1;
      return '';
    }
    return full;
  });
  if (removedKeysCount > 0) {
    appliedFixesAr.push(`إزالة ${removedKeysCount} مفتاح مرجع غير مدرج في الحزمة.`);
  }

  // 3. Unwrap non-verbatim quotes (>= 25 chars and >= 4 words) to avoid false verbatim quotation
  let unwrappedQuotesCount = 0;
  if (packRecords.length > 0 && normalizedCorpus) {
    text = text.replace(/«([^»]{25,400})»/g, (full, inner: string) => {
      if (inner.includes('لا يوجد مصدر موث')) return full;
      const normQ = normalizeWhitespace(normalizeDigitsToWestern(inner)).toLowerCase();
      if (normQ.split(' ').length < 4 || normalizedCorpus.includes(normQ)) return full;
      unwrappedQuotesCount += 1;
      return inner;
    });
    text = text.replace(/"([^"\n]{25,400})"/g, (full, inner: string) => {
      if (inner.includes('لا يوجد مصدر موث')) return full;
      const normQ = normalizeWhitespace(normalizeDigitsToWestern(inner)).toLowerCase();
      if (normQ.split(' ').length < 4 || normalizedCorpus.includes(normQ)) return full;
      unwrappedQuotesCount += 1;
      return inner;
    });
    if (unwrappedQuotesCount > 0) {
      appliedFixesAr.push(
        `تحويل ${unwrappedQuotesCount} اقتباساً غير حرفي إلى صياغة تحليلية غير محصورة بعلامات تنصيص.`
      );
    }
  }

  // 4. Remove unverified parenthesized years & unverified explicit page references
  let removedYearsOrPages = 0;
  if (packRecords.length > 0) {
    text = text.replace(/\(\s*([1١][8٨9٩][\d٠-٩]{2}|[2٢][0٠][\d٠-٩]{2})\s*\)/g, (full, rawYr) => {
      const yr = normalizeDigitsToWestern(rawYr);
      if (allowedYears.size > 0 && !allowedYears.has(yr)) {
        removedYearsOrPages += 1;
        return '';
      }
      return full;
    });

    text = text.replace(
      /(?:[،,]\s*)?(?:ص|صفحة)\s*[:.]?\s*([\d٠-٩]{1,5})/g,
      (full, rawPg) => {
        const pgNum = normalizeDigitsToWestern(rawPg);
        if (!allowedPageRefs.has(pgNum) && !normalizedCorpus.includes(pgNum)) {
          removedYearsOrPages += 1;
          return '';
        }
        return full;
      }
    );

    text = text.replace(/(?:,\s*)?\bpp?\.\s*([\d٠-٩]{1,5})/gi, (full, rawPg) => {
      const pgNum = normalizeDigitsToWestern(rawPg);
      if (!allowedPageRefs.has(pgNum) && !normalizedCorpus.includes(pgNum)) {
        removedYearsOrPages += 1;
        return '';
      }
      return full;
    });

    if (removedYearsOrPages > 0) {
      appliedFixesAr.push(
        `حذف ${removedYearsOrPages} سنة نشر أو رقم صفحة غير موجود حرفياً في بيانات الحزمة.`
      );
    }
  }

  // Cleanup empty parens / spacing left by removals before pairing links
  text = text
    .replace(/\(\s*[،,:؛\-–]*\s*\)/g, '')
    .replace(/\s+و\s+(?=[،.؛:!؟]|$)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([،.؛:!؟])/g, '$1')
    .trim();

  // 5. Pair every cited Rk with its verbatim doiOrUrl when missing
  const referencedKeysNow = Array.from(
    new Set(Array.from(text.matchAll(/\bR(\d+)\b/gi)).map((m) => `R${m[1]}`.toUpperCase()))
  );
  let attachedLinksCount = 0;
  if (packRecords.length > 0) {
    for (const rKey of referencedKeysNow) {
      const rec = recordByKey.get(rKey);
      if (!rec || !rec.doiOrUrl) continue;
      const expectedNorm = normalizeUrlOrDoi(rec.doiOrUrl);
      const expectedDoi = extractDoiCore(rec.doiOrUrl);
      const textLower = normalizeDigitsToWestern(text).toLowerCase();
      const hasExactLinkOrDoi =
        textLower.includes(expectedNorm) || (expectedDoi ? textLower.includes(expectedDoi) : false);

      if (!hasExactLinkOrDoi) {
        const keyNum = rKey.slice(1);
        const parenRe = new RegExp(`\\(\\s*R${escapeRegExp(keyNum)}\\s*\\)`, 'i');
        const bareRe = new RegExp(`\\bR${escapeRegExp(keyNum)}\\b`, 'i');
        if (parenRe.test(text)) {
          text = text.replace(parenRe, `(${rKey}: ${rec.doiOrUrl})`);
        } else if (bareRe.test(text)) {
          text = text.replace(bareRe, `(${rKey}: ${rec.doiOrUrl})`);
        }
        attachedLinksCount += 1;
      }
    }
    if (attachedLinksCount > 0) {
      appliedFixesAr.push(
        `إرفاق الـ DOI أو الرابط الحرفي من الحزمة لـ ${attachedLinksCount} إحالة مرجعية.`
      );
    }
  }

  // 6. Ensure attribution or explicit unsupported claim phrase in strict mode
  const finalReferencedKeys = Array.from(
    new Set(Array.from(text.matchAll(/\bR(\d+)\b/gi)).map((m) => `R${m[1]}`.toUpperCase()))
  );
  const hasUnsupported = /لا يوجد مصدر موث[ّ]?ق في الحزمة يدعم هذا الادعاء/.test(text);
  const wordCount = text.split(/\s+/).filter(Boolean).length;

  if (strictMode && wordCount >= 6 && finalReferencedKeys.length === 0 && !hasUnsupported) {
    // Try matching a record by author surname or significant title phrase first; otherwise append explicit unsupported phrase
    const normLower = normalizeDigitsToWestern(text).toLowerCase();
    const matchedRecord = packRecords.find((rec) => {
      const authorToken = (rec.authors || '')
        .split(/[،,;؛\s]+/)
        .map((t) => t.trim().toLowerCase())
        .find((t) => t.length >= 4);
      const titleTokens = (rec.title || '')
        .split(/\s+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 5);
      const hasAuthor = authorToken ? normLower.includes(authorToken) : false;
      const titleHits = titleTokens.filter((t) => normLower.includes(t)).length;
      return hasAuthor || titleHits >= 2;
    });

    if (matchedRecord) {
      const citationTag = matchedRecord.doiOrUrl
        ? `(${matchedRecord.key}: ${matchedRecord.doiOrUrl})`
        : `(${matchedRecord.key})`;
      text = `${text.replace(/[.]\s*$/, '')} ${citationTag}.`;
      finalReferencedKeys.push(matchedRecord.key.toUpperCase());
      appliedFixesAr.push(
        `ربط الطرح العلمي مباشرة بالسجل المطابق (${matchedRecord.key}) مع بياناته الحرفية من الحزمة.`
      );
    } else {
      text = `${text}\n\nتنويه توثيقي: «${UNSUPPORTED_CLAIM_PHRASE}».`;
      appliedFixesAr.push(
        'إضافة التصريح الإلزامي لعدم وجود سجل داعم في الحزمة دون تخمين.'
      );
    }
  }

  // 7. Ensure mandatory disclosure for approved_by_owner_despite_unverified = true records
  const usedUnverified = finalReferencedKeys
    .map((k) => recordByKey.get(k))
    .filter((r): r is EvidencePackRecord => Boolean(r?.approved_by_owner_despite_unverified));

  if (usedUnverified.length > 0) {
    const hasDisclosure =
      /غير موث[ّ]?ق[ة]?\s*آلي[اً]?|معتمد(?:ة)?\s*من\s*المالك\s*رغم\s*عدم\s*التوثيق|approved_by_owner_despite_unverified/i.test(
        text
      );
    if (!hasDisclosure) {
      const keysLabel = usedUnverified.map((r) => r.key).join('، ');
      text = `${text}\n\n(تنبيه منهجي: السجل ${keysLabel} غير موثّق آلياً ومعتمد من المالك رغم عدم التوثيق الآلي).`;
      appliedFixesAr.push(
        `إضافة الإفصاح الصريح بأن السجل (${keysLabel}) غير موثّق آلياً.`
      );
    }
  }

  return {
    repairedText: text.replace(/\n{3,}/g, '\n\n').trim(),
    appliedFixesAr,
  };
}
