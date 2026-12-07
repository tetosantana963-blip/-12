import type {
  AcademicSource,
  CitationStyle,
  ComplianceQuickFixOption,
  FootnoteItem,
  ManuscriptPage,
  PageComplianceReviewSummary,
  ParagraphComplianceAlert,
} from '../types/academic';
import {
  evaluatePageCitationCompliance,
  formatFootnoteCitation,
  getCitationStyleShortLabel,
  MAX_REFERENCES_PER_PAGE,
  normalizePageFootnotesForDisplay,
  toArabicIndic,
} from './citations';
import { parseManuscriptParagraphs } from './academicFormatting';

const WESTERN_TO_ARABIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function toWesternDigits(str: string): string {
  return (str || '').replace(/[٠-٩]/g, (ch) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
}

function toArabicDigitsStr(str: string): string {
  return (str || '').replace(/\d/g, (d) => WESTERN_TO_ARABIC[Number(d)] ?? d);
}

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text || '');
}

function extractFirstAuthorSurname(authors: string, isArabic: boolean): string {
  const firstAuthor = (authors || '')
    .split(/[؛;,]/)[0]
    ?.replace(/^(?:د\.|أ\.د\.|الأستاذ|الدكتور|Dr\.|Prof\.)\s+/i, '')
    .trim();
  if (!firstAuthor) return isArabic ? 'مرجع' : 'Author';
  const parts = firstAuthor.split(/\s+/).filter(Boolean);
  if (isArabic) {
    return parts.length >= 2 ? parts[parts.length - 1] : parts[0];
  }
  return parts[parts.length - 1];
}

function formatInlineCitationForStyle(
  source: AcademicSource,
  style: CitationStyle,
  footnoteNumberOneBased: number,
  pageRef?: string
): string {
  const isArabic = containsArabic(`${source.title} ${source.authors}`);
  const surname = extractFirstAuthorSurname(source.authors || '', isArabic);
  const rawYear = toWesternDigits(source.year || '').match(/\d{4}/)?.[0] || (isArabic ? 'د.ت' : 'n.d.');
  const cleanPage = toWesternDigits((pageRef || source.keyQuotes?.[0]?.locationOrPage || '').replace(/[^\d٠-٩-]/g, ''));

  switch (style) {
    case 'ieee':
      return `[${isArabic ? toArabicIndic(footnoteNumberOneBased) : footnoteNumberOneBased}]`;
    case 'chicago':
    case 'arabic_academic':
      return `(${toArabicIndic(footnoteNumberOneBased)})`;
    case 'mla': {
      if (isArabic) {
        return cleanPage
          ? `(${surname}، ص ${toArabicDigitsStr(cleanPage)})`
          : `(${surname})`;
      }
      return cleanPage ? `(${surname} ${cleanPage})` : `(${surname})`;
    }
    case 'harvard': {
      const yearStr = isArabic ? toArabicDigitsStr(rawYear) : rawYear;
      if (isArabic) {
        return cleanPage
          ? `(${surname}، ${yearStr}: ص ${toArabicDigitsStr(cleanPage)})`
          : `(${surname}، ${yearStr})`;
      }
      return cleanPage ? `(${surname}, ${yearStr}, p. ${cleanPage})` : `(${surname}, ${yearStr})`;
    }
    case 'apa7':
    default: {
      const yearStr = isArabic ? toArabicDigitsStr(rawYear) : rawYear;
      if (isArabic) {
        return cleanPage
          ? `(${surname}، ${yearStr}، ص ${toArabicDigitsStr(cleanPage)})`
          : `(${surname}، ${yearStr})`;
      }
      return cleanPage ? `(${surname}, ${yearStr}, p. ${cleanPage})` : `(${surname}, ${yearStr})`;
    }
  }
}

function matchBestSourceForParagraph(
  paragraphText: string,
  pageFootnotes: FootnoteItem[],
  sources: AcademicSource[]
): { source?: AcademicSource; footnoteIndex?: number } {
  const lower = paragraphText.toLowerCase();

  // 1. Prefer a source already linked in page footnotes whose keywords appear in the paragraph
  for (let i = 0; i < pageFootnotes.length; i++) {
    const fn = pageFootnotes[i];
    const src =
      (fn.sourceId ? sources.find((s) => s.id === fn.sourceId) : undefined) ||
      (fn.sourceTitle
        ? sources.find((s) => s.title.trim().toLowerCase() === fn.sourceTitle!.trim().toLowerCase())
        : undefined);
    if (!src) continue;
    const surname = extractFirstAuthorSurname(src.authors || '', containsArabic(src.title)).toLowerCase();
    if (surname.length >= 3 && lower.includes(surname)) {
      return { source: src, footnoteIndex: i };
    }
  }

  // 2. Score all library sources by token overlap
  const tokens = lower
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4);
  let bestScore = 0;
  let bestSource: AcademicSource | undefined;

  for (const s of sources) {
    const hay = `${s.title} ${s.authors} ${s.analyticalSummary || ''}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSource = s;
    }
  }

  if (bestSource) {
    const fnIdx = pageFootnotes.findIndex(
      (f) => f.sourceId === bestSource!.id || f.sourceTitle === bestSource!.title
    );
    return {
      source: bestSource,
      footnoteIndex: fnIdx >= 0 ? fnIdx : undefined,
    };
  }

  if (pageFootnotes.length > 0) {
    const firstFn = pageFootnotes[0];
    const src =
      (firstFn.sourceId ? sources.find((s) => s.id === firstFn.sourceId) : undefined) ||
      sources[0];
    return { source: src, footnoteIndex: 0 };
  }

  return { source: sources[0] };
}

function hasAnyCitationMarker(text: string): boolean {
  // Author-year parens: (العنزي، 2023) / (Smith, 2023) / (R1...)
  if (/\([^()\n]{2,60}(?:1[89]\d{2}|20\d{2}|[١٢][٠-٩]{3}|د\.ت|n\.d\.)[^()\n]{0,30}\)/i.test(text)) {
    return true;
  }
  // MLA author + page: (Smith 45) / (العنزي، ص ٤٥)
  if (/\([^\d()\n]{3,40}[،,]?\s*(?:ص|p\.?)?\s*[\d٠-٩]{1,4}\)/i.test(text)) {
    return true;
  }
  // Numbered footnote marker (١) or IEEE [1] / [١]
  if (/\([٠-٩1-9]{1,2}\)|\[[٠-٩0-9]{1,3}(?:\s*[-–,،]\s*[٠-٩0-9]{1,3})*\]/.test(text)) {
    return true;
  }
  // Rk Evidence key
  if (/\bR\d+\b/i.test(text)) {
    return true;
  }
  return false;
}

const CLAIM_TRIGGER_REGEX =
  /(?:\d+\s*[%٪]|أظهرت\s+الدراس|أثبتت\s+النتائج|تشير\s+الدراس|وفق[اً]?\s+ل(?:ـ|دراسة|تقرير|إحصاء)|أكد\s+الباحث|يرى\s+العلماء|في\s+دراسة\s+|بالمئة|نسبة\s+تصل\s+إلى|أوضحت\s+الأبحاث|خلصت\s+النتائج)/i;

const AUTHOR_YEAR_PAREN_REGEX =
  /\(([^()\n]{2,55}?)\s*([,،]?)\s*((?:1[89]\d{2}|20\d{2}|[١٢][٠-٩]{3}))(?:\s*[,،:]?\s*(?:ص|pp?\.?)?\s*([\d٠-٩]+))?\)/g;

const IEEE_BRACKET_REGEX = /\[([٠-٩0-9]{1,2})\]/g;
const FOOTNOTE_MARKER_PAREN_REGEX = /\(([٠-٩1-9]{1,2})\)/g;
const MLA_AUTHOR_PAGE_REGEX = /\(([\u0600-\u06FFa-zA-Z][^\d()\n,،]{2,35})\s+([\d٠-٩]{1,4})\)/g;

export function evaluatePageComplianceReview(params: {
  page: ManuscriptPage;
  allPages: ManuscriptPage[];
  sources: AcademicSource[];
  citationStyle: CitationStyle;
  displayPageNumById?: Map<string, number>;
}): PageComplianceReviewSummary {
  const { page, allPages, sources, citationStyle, displayPageNumById } = params;
  const blocks = parseManuscriptParagraphs(page.content || '');
  const fns = page.footnotes || [];
  const styleLabel = getCitationStyleShortLabel(citationStyle);
  const pageCompliance = evaluatePageCitationCompliance(
    page,
    allPages,
    sources,
    citationStyle,
    displayPageNumById
  );

  const alertsByParagraphIndex: Record<number, ParagraphComplianceAlert[]> = {};
  let totalParagraphsEvaluated = 0;
  let compliantParagraphsCount = 0;
  let criticalCount = 0;
  let warningCount = 0;

  const pushAlert = (idx: number, alert: ParagraphComplianceAlert) => {
    if (!alertsByParagraphIndex[idx]) alertsByParagraphIndex[idx] = [];
    alertsByParagraphIndex[idx].push(alert);
    if (alert.severity === 'critical') criticalCount += 1;
    else warningCount += 1;
  };

  let firstNonHeadingIdx: number | null = null;
  let lastNonHeadingIdx: number | null = null;

  blocks.forEach((block, idx) => {
    if (block.isSubheading) return;
    totalParagraphsEvaluated += 1;
    if (firstNonHeadingIdx === null) firstNonHeadingIdx = idx;
    lastNonHeadingIdx = idx;

    const text = block.text.trim();
    const { source: bestSource, footnoteIndex: matchedFnIdx } = matchBestSourceForParagraph(
      text,
      fns,
      sources
    );

    const hasCitation = hasAnyCitationMarker(text);
    const authorYearMatches = Array.from(text.matchAll(AUTHOR_YEAR_PAREN_REGEX));
    const ieeeMatches = Array.from(text.matchAll(IEEE_BRACKET_REGEX));
    const footnoteParenMatches = Array.from(text.matchAll(FOOTNOTE_MARKER_PAREN_REGEX));
    const mlaMatches = Array.from(text.matchAll(MLA_AUTHOR_PAGE_REGEX));

    // 1. Direct Quote without page number or citation
    const quoteMatch = text.match(/«([^»]{20,350})»|"([^"\n]{20,350})"/);
    if (quoteMatch) {
      const hasPageRef = /(?:ص|صفحة|pp?\.?)\s*[:.]?\s*[\d٠-٩]{1,4}|:\s*[\d٠-٩]{1,4}\)|\([A-Za-z\u0600-\u06FF]+\s+[\d٠-٩]{1,4}\)/i.test(
        text
      );
      if (!hasPageRef || !hasCitation) {
        const fixes: ComplianceQuickFixOption[] = [];
        if (bestSource || fns.length > 0) {
          fixes.push({
            id: `quote-page-${idx}`,
            label: `إضافة توثيق ورقم صفحة للاقتباس وفق ${styleLabel}`,
            actionKind: 'append_quote_page_ref',
            targetSourceId: bestSource?.id,
            targetFootnoteIndex: matchedFnIdx,
          });
        }
        pushAlert(idx, {
          id: `alert-quote-${idx}`,
          paragraphIndex: idx,
          category: 'quote_missing_page',
          severity: 'critical',
          titleAr: 'اقتباس مباشر يفتقر لرقم الصفحة أو الإحالة',
          descriptionAr: `تتضمّن الفقرة نصاً مقتبساً داخل علامات تنصيص دون استيفاء رقم الصفحة أو الإحالة وفق معايير ${styleLabel}.`,
          offendingExcerpt: (quoteMatch[0] || '').slice(0, 90),
          quickFixes: fixes,
        });
      }
    }

    // 2. Unsupported statistical/empirical/authoritative claim
    if (!hasCitation && (CLAIM_TRIGGER_REGEX.test(text) || (text.length > 220 && fns.length === 0 && sources.length > 0))) {
      const fixes: ComplianceQuickFixOption[] = [];
      if (fns.length > 0 && (citationStyle === 'arabic_academic' || citationStyle === 'chicago' || citationStyle === 'ieee')) {
        fixes.push({
          id: `attach-fn-${idx}`,
          label: `ربط الفقرة بحاشية الصفحة (${toArabicIndic(1)})`,
          actionKind: 'attach_existing_footnote_marker',
          targetFootnoteIndex: 0,
        });
      }
      if (bestSource) {
        fixes.push({
          id: `attach-src-${idx}`,
          label: `إدراج استشهاد «${bestSource.title.slice(0, 28)}...» (${styleLabel})`,
          actionKind: 'attach_library_citation',
          targetSourceId: bestSource.id,
        });
      }
      pushAlert(idx, {
        id: `alert-claim-${idx}`,
        paragraphIndex: idx,
        category: 'unsupported_claim',
        severity: CLAIM_TRIGGER_REGEX.test(text) ? 'critical' : 'warning',
        titleAr: 'ادعاء علمي أو معطى رقمي بدون توثيق داخل الفقرة',
        descriptionAr: `تشتمل الفقرة على طرح علمي أو إحصائي يستلزم إسناداً صريحاً وفق نمط ${styleLabel}.`,
        offendingExcerpt: text.slice(0, 95),
        quickFixes: fixes,
      });
    }

    // 3. Style syntax mismatches inside inline citations
    if (citationStyle === 'ieee' && (authorYearMatches.length > 0 || footnoteParenMatches.length > 0)) {
      const sample = authorYearMatches[0]?.[0] || footnoteParenMatches[0]?.[0] || '';
      pushAlert(idx, {
        id: `alert-ieee-${idx}`,
        paragraphIndex: idx,
        category: 'style_syntax_mismatch',
        severity: 'critical',
        titleAr: 'تنسيق استشهاد لا يطابق معيار IEEE المرقم',
        descriptionAr: `النمط المعتمد للمشروع هو IEEE بأقواس مربعة [١]، بينما تحتوي الفقرة على إحالة بصيغة ${sample}.`,
        offendingExcerpt: sample,
        quickFixes: [
          {
            id: `fix-ieee-${idx}`,
            label: 'تحويل الإحالة إلى ترقيم IEEE [١] تلقائياً',
            actionKind: 'convert_inline_to_style',
            rawMatch: sample,
            targetSourceId: bestSource?.id,
          },
        ],
      });
    } else if (
      (citationStyle === 'apa7' || citationStyle === 'harvard') &&
      (ieeeMatches.length > 0 || mlaMatches.length > 0)
    ) {
      const sample = ieeeMatches[0]?.[0] || mlaMatches[0]?.[0] || '';
      pushAlert(idx, {
        id: `alert-apa-${idx}`,
        paragraphIndex: idx,
        category: 'style_syntax_mismatch',
        severity: 'warning',
        titleAr: `صيغة إحالة غير متوافقة مع نظام ${styleLabel}`,
        descriptionAr: `تظهر في الفقرة إحالة بصيغة (${sample}) بينما يعتمد المشروع نظام المؤلف والسنة (${styleLabel}).`,
        offendingExcerpt: sample,
        quickFixes: [
          {
            id: `fix-apa-${idx}`,
            label: `ضبط الإحالة إلى صيغة ${styleLabel} تلقائياً`,
            actionKind: 'convert_inline_to_style',
            rawMatch: sample,
            targetSourceId: bestSource?.id,
          },
        ],
      });
    } else if (citationStyle === 'mla' && (authorYearMatches.length > 0 || ieeeMatches.length > 0)) {
      const sample = authorYearMatches[0]?.[0] || ieeeMatches[0]?.[0] || '';
      pushAlert(idx, {
        id: `alert-mla-${idx}`,
        paragraphIndex: idx,
        category: 'style_syntax_mismatch',
        severity: 'warning',
        titleAr: 'صيغة إحالة تخالف قواعد MLA 9',
        descriptionAr: `يعتمد MLA 9 صيغة (المؤلف الصفحة) دون سنة النشر داخل القوس، بخلاف الصيغة الواردة (${sample}).`,
        offendingExcerpt: sample,
        quickFixes: [
          {
            id: `fix-mla-${idx}`,
            label: 'تحويل الإحالة إلى صيغة MLA 9 تلقائياً',
            actionKind: 'convert_inline_to_style',
            rawMatch: sample,
            targetSourceId: bestSource?.id,
          },
        ],
      });
    } else if (
      (citationStyle === 'arabic_academic' || citationStyle === 'chicago') &&
      (authorYearMatches.length > 0 || ieeeMatches.length > 0)
    ) {
      const sample = authorYearMatches[0]?.[0] || ieeeMatches[0]?.[0] || '';
      pushAlert(idx, {
        id: `alert-footnote-style-${idx}`,
        paragraphIndex: idx,
        category: 'style_syntax_mismatch',
        severity: 'warning',
        titleAr: `إحالة متنية تخالف نظام الحواشي المرقمة (${styleLabel})`,
        descriptionAr: `يعتمد المشروع نظام ${styleLabel} القائم على أرقام الحواشي (١)، بينما وردت إحالة متنية بصيغة ${sample}.`,
        offendingExcerpt: sample,
        quickFixes: [
          {
            id: `fix-fnstyle-${idx}`,
            label: `تحويل الإحالة إلى علامة حاشية (${styleLabel})`,
            actionKind: 'convert_inline_to_style',
            rawMatch: sample,
            targetSourceId: bestSource?.id,
          },
        ],
      });
    }

    // 4. Arabic inline punctuation check inside parenthetical citations (e.g. English comma `,` inside Arabic citation or missing comma before year)
    for (const m of authorYearMatches) {
      const fullMatch = m[0];
      const authorPart = m[1] || '';
      const sepPart = m[2] || '';
      if (containsArabic(authorPart) && (sepPart === ',' || sepPart === '')) {
        pushAlert(idx, {
          id: `alert-punct-${idx}-${m.index}`,
          paragraphIndex: idx,
          category: 'style_syntax_mismatch',
          severity: 'warning',
          titleAr: 'علامة ترقيم غير قياسية داخل الاستشهاد العربي',
          descriptionAr: `الاستشهاد «${fullMatch}» يستخدم فاصلة إنجليزية أو يفتقر إلى الفاصلة العربية «،» قبل سنة النشر.`,
          offendingExcerpt: fullMatch,
          quickFixes: [
            {
              id: `fix-punct-${idx}`,
              label: 'تصحيح الفاصلة والأرقام العربية تلقائياً',
              actionKind: 'normalize_arabic_citation_punctuation',
              rawMatch: fullMatch,
            },
          ],
        });
        break;
      }
    }

    // 5. Unverified owner-approved source notice
    const referencedUnverified = sources.find((s) => {
      if (!s.approved_by_owner_despite_unverified) return false;
      const surname = extractFirstAuthorSurname(s.authors || '', containsArabic(s.title));
      return surname.length >= 3 && text.includes(surname);
    });
    if (
      referencedUnverified &&
      !/غير موث[ّ]?ق[ة]?\s*آلي[اً]?|معتمد(?:ة)?\s*من\s*المالك/i.test(text)
    ) {
      pushAlert(idx, {
        id: `alert-unverified-${idx}`,
        paragraphIndex: idx,
        category: 'unverified_source_notice',
        severity: 'warning',
        titleAr: 'مرجع غير موثّق آلياً دون إفصاح صريح',
        descriptionAr: `أشارت الفقرة إلى «${referencedUnverified.title}» وهو معتمد من المالك رغم عدم التوثيق الآلي؛ يلزم التنصيص على ذلك.`,
        quickFixes: [
          {
            id: `fix-unverified-${idx}`,
            label: 'إضافة التنويه المنهجي (غير موثّق آلياً)',
            actionKind: 'append_unverified_disclosure',
            targetSourceId: referencedUnverified.id,
          },
        ],
      });
    }
  });

  // 6. Attach page-level footnote formatting / limit violations to relevant paragraph(s)
  if (!pageCompliance.isCompliant && fns.length > 0 && lastNonHeadingIdx !== null) {
    const targetIdx =
      blocks.findIndex(
        (b, i) => !b.isSubheading && i >= 0 && (/\([٠-٩1-9]{1,2}\)|\[[٠-٩0-9]{1,2}\]/.test(b.text))
      );
    const anchorIdx = targetIdx >= 0 ? targetIdx : lastNonHeadingIdx;
    const issuesList: string[] = [];
    if (pageCompliance.needsCanonicalFormat) {
      issuesList.push(`صياغة الحاشية لا تطابق تنسيق ${styleLabel}`);
    }
    if (pageCompliance.exceedsMax) {
      issuesList.push(`تجاوز الحد الأقصى (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة)`);
    }
    if (pageCompliance.sharedWithOtherPages.length > 0) {
      issuesList.push(`تكرار مرجع مستخدم في صفحات أخرى`);
    }
    if (pageCompliance.duplicateWithinPage) {
      issuesList.push(`مرجع مكرر داخل نفس الصفحة`);
    }

    pushAlert(anchorIdx, {
      id: `alert-fn-page-${anchorIdx}`,
      paragraphIndex: anchorIdx,
      category: pageCompliance.needsCanonicalFormat ? 'footnote_format_mismatch' : 'footnote_limit_or_duplicate',
      severity: pageCompliance.exceedsMax || pageCompliance.sharedWithOtherPages.length > 0 ? 'critical' : 'warning',
      titleAr: 'تعارض تنسيق الحواشي السفلية مع معيار الصفحة',
      descriptionAr: issuesList.join(' · ') + '.',
      quickFixes: [
        {
          id: `fix-fns-${anchorIdx}`,
          label: `ضبط وتوحيد الحواشي وفق ${styleLabel}`,
          actionKind: 'normalize_page_footnotes',
        },
      ],
    });
  }

  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].isSubheading) continue;
    if (!alertsByParagraphIndex[i] || alertsByParagraphIndex[i].length === 0) {
      compliantParagraphsCount += 1;
    }
  }

  const flaggedParagraphsCount = Object.keys(alertsByParagraphIndex).length;

  return {
    pageId: page.id,
    citationStyle,
    totalParagraphsEvaluated,
    compliantParagraphsCount,
    flaggedParagraphsCount,
    criticalCount,
    warningCount,
    alertsByParagraphIndex,
    isFullyCompliant: flaggedParagraphsCount === 0 && pageCompliance.isCompliant,
  };
}

export function applyParagraphComplianceQuickFix(params: {
  page: ManuscriptPage;
  paragraphIndex: number;
  fix: ComplianceQuickFixOption;
  sources: AcademicSource[];
  citationStyle: CitationStyle;
}): {
  updatedContent: string;
  updatedFootnotes: FootnoteItem[];
  appliedMessageAr: string;
} {
  const { page, paragraphIndex, fix, sources, citationStyle } = params;
  const blocks = parseManuscriptParagraphs(page.content || '');
  const styleLabel = getCitationStyleShortLabel(citationStyle);
  let footnotes = [...(page.footnotes || [])];

  if (!blocks[paragraphIndex] || blocks[paragraphIndex].isSubheading) {
    const normalizedFns = normalizePageFootnotesForDisplay(footnotes, citationStyle, sources);
    return {
      updatedContent: page.content,
      updatedFootnotes: normalizedFns,
      appliedMessageAr: `تم ضبط الحواشي وفق ${styleLabel}.`,
    };
  }

  let paraText = blocks[paragraphIndex].text;

  const ensureFootnoteForSource = (src: AcademicSource, pageRef?: string): number => {
    const existingIdx = footnotes.findIndex(
      (f) => f.sourceId === src.id || f.sourceTitle?.trim().toLowerCase() === src.title.trim().toLowerCase()
    );
    if (existingIdx >= 0) {
      return existingIdx + 1;
    }
    if (footnotes.length < MAX_REFERENCES_PER_PAGE) {
      const nextNum = footnotes.length + 1;
      footnotes.push({
        marker: citationStyle === 'ieee' ? `[${toArabicIndic(nextNum)}]` : `(${toArabicIndic(nextNum)})`,
        text: formatFootnoteCitation(src, citationStyle, pageRef),
        sourceId: src.id,
        sourceTitle: src.title,
        doiOrUrl: src.doiOrUrl || '',
        pageRef: pageRef || src.keyQuotes?.[0]?.locationOrPage || '',
      });
      return nextNum;
    }
    return Math.max(1, footnotes.length);
  };

  switch (fix.actionKind) {
    case 'normalize_arabic_citation_punctuation': {
      paraText = paraText.replace(AUTHOR_YEAR_PAREN_REGEX, (full, author, _sep, yr, pg) => {
        if (!containsArabic(author)) return full;
        const cleanAuthor = author.trim();
        const arYear = toArabicDigitsStr(toWesternDigits(yr));
        const arPg = pg ? `، ص ${toArabicDigitsStr(toWesternDigits(pg))}` : '';
        return `(${cleanAuthor}، ${arYear}${arPg})`;
      });
      break;
    }

    case 'convert_inline_to_style': {
      const src =
        (fix.targetSourceId ? sources.find((s) => s.id === fix.targetSourceId) : undefined) ||
        sources[0];

      if (src) {
        const fnNum = ensureFootnoteForSource(src);
        const replacement = formatInlineCitationForStyle(src, citationStyle, fnNum);
        if (fix.rawMatch && paraText.includes(fix.rawMatch)) {
          paraText = paraText.replace(fix.rawMatch, replacement);
        } else {
          paraText = paraText.replace(AUTHOR_YEAR_PAREN_REGEX, replacement);
        }
      } else {
        const fnNum = Math.max(1, footnotes.length || 1);
        const marker =
          citationStyle === 'ieee' ? `[${toArabicIndic(fnNum)}]` : `(${toArabicIndic(fnNum)})`;
        if (fix.rawMatch && paraText.includes(fix.rawMatch)) {
          paraText = paraText.replace(fix.rawMatch, marker);
        }
      }
      break;
    }

    case 'attach_existing_footnote_marker': {
      const fnIdx = Math.min(Math.max(0, fix.targetFootnoteIndex ?? 0), Math.max(0, footnotes.length - 1));
      const fnNum = fnIdx + 1;
      const fn = footnotes[fnIdx];
      const linkedSrc = fn?.sourceId ? sources.find((s) => s.id === fn.sourceId) : undefined;
      const tag = linkedSrc
        ? formatInlineCitationForStyle(linkedSrc, citationStyle, fnNum, fn?.pageRef)
        : citationStyle === 'ieee'
          ? `[${toArabicIndic(fnNum)}]`
          : `(${toArabicIndic(fnNum)})`;
      paraText = paraText.replace(/([.؟!])\s*$/, ` ${tag}$1`);
      if (!paraText.includes(tag)) {
        paraText = `${paraText} ${tag}`;
      }
      break;
    }

    case 'attach_library_citation': {
      const src =
        (fix.targetSourceId ? sources.find((s) => s.id === fix.targetSourceId) : undefined) ||
        sources[0];
      if (src) {
        const fnNum = ensureFootnoteForSource(src);
        const inlineTag = formatInlineCitationForStyle(src, citationStyle, fnNum);
        if (/[.؟!]\s*$/.test(paraText)) {
          paraText = paraText.replace(/([.؟!])\s*$/, ` ${inlineTag}$1`);
        } else {
          paraText = `${paraText} ${inlineTag}.`;
        }
      }
      break;
    }

    case 'append_quote_page_ref': {
      const src =
        (fix.targetSourceId ? sources.find((s) => s.id === fix.targetSourceId) : undefined) ||
        sources[0];
      const pageRef = src?.keyQuotes?.[0]?.locationOrPage || '١';
      if (src) {
        const fnNum = ensureFootnoteForSource(src, pageRef);
        const inlineTag = formatInlineCitationForStyle(src, citationStyle, fnNum, pageRef);
        if (/[.؟!]\s*$/.test(paraText)) {
          paraText = paraText.replace(/([.؟!])\s*$/, ` ${inlineTag}$1`);
        } else {
          paraText = `${paraText} ${inlineTag}.`;
        }
      } else {
        const refTag = `(${toArabicIndic(1)}، ص ${toArabicDigitsStr(toWesternDigits(pageRef))})`;
        paraText = `${paraText.replace(/[.؟!]\s*$/, '')} ${refTag}.`;
      }
      break;
    }

    case 'append_unverified_disclosure': {
      if (!/غير موث[ّ]?ق[ة]?\s*آلي[اً]?/i.test(paraText)) {
        paraText = `${paraText} (تنويه منهجي: هذا السجل غير موثّق آلياً ومعتمد من المالك).`;
      }
      break;
    }

    case 'normalize_page_footnotes':
    default:
      break;
  }

  blocks[paragraphIndex] = { ...blocks[paragraphIndex], text: paraText };
  const updatedContent = blocks
    .map((b) => (b.isBlockquote ? `> ${b.text}` : b.text))
    .join('\n\n');

  const normalizedFootnotes = normalizePageFootnotesForDisplay(footnotes, citationStyle, sources).map(
    (fn, i) => ({
      ...fn,
      marker: citationStyle === 'ieee' ? `[${toArabicIndic(i + 1)}]` : `(${toArabicIndic(i + 1)})`,
    })
  );

  return {
    updatedContent,
    updatedFootnotes: normalizedFootnotes,
    appliedMessageAr: `تم تطبيق الإصلاح السريع على الفقرة ${toArabicIndic(paragraphIndex + 1)} وضبط التوثيق وفق ${styleLabel}.`,
  };
}

export function autoFixAllPageComplianceIssues(params: {
  page: ManuscriptPage;
  allPages: ManuscriptPage[];
  sources: AcademicSource[];
  citationStyle: CitationStyle;
  displayPageNumById?: Map<string, number>;
}): {
  updatedContent: string;
  updatedFootnotes: FootnoteItem[];
  fixesAppliedCount: number;
} {
  let workingPage: ManuscriptPage = {
    ...params.page,
    footnotes: [...(params.page.footnotes || [])],
  };
  let fixesAppliedCount = 0;

  // Iterate paragraph-by-paragraph up to 2 passes to resolve all auto-fixable alerts cleanly
  for (let pass = 0; pass < 2; pass++) {
    const review = evaluatePageComplianceReview({
      page: workingPage,
      allPages: params.allPages,
      sources: params.sources,
      citationStyle: params.citationStyle,
      displayPageNumById: params.displayPageNumById,
    });

    const indices = Object.keys(review.alertsByParagraphIndex)
      .map(Number)
      .sort((a, b) => a - b);

    if (indices.length === 0) break;

    let changedThisPass = false;
    for (const pIdx of indices) {
      const alerts = review.alertsByParagraphIndex[pIdx] || [];
      for (const alert of alerts) {
        const primaryFix = alert.quickFixes[0];
        if (!primaryFix) continue;
        const applied = applyParagraphComplianceQuickFix({
          page: workingPage,
          paragraphIndex: pIdx,
          fix: primaryFix,
          sources: params.sources,
          citationStyle: params.citationStyle,
        });
        if (
          applied.updatedContent !== workingPage.content ||
          JSON.stringify(applied.updatedFootnotes) !== JSON.stringify(workingPage.footnotes)
        ) {
          workingPage = {
            ...workingPage,
            content: applied.updatedContent,
            footnotes: applied.updatedFootnotes,
          };
          fixesAppliedCount += 1;
          changedThisPass = true;
        }
      }
    }

    if (!changedThisPass) break;
  }

  // Always finalize canonical footnote normalization for the page
  const finalFootnotes = normalizePageFootnotesForDisplay(
    workingPage.footnotes,
    params.citationStyle,
    params.sources
  ).map((fn, i) => ({
    ...fn,
    marker:
      params.citationStyle === 'ieee'
        ? `[${toArabicIndic(i + 1)}]`
        : `(${toArabicIndic(i + 1)})`,
  }));

  if (JSON.stringify(finalFootnotes) !== JSON.stringify(workingPage.footnotes)) {
    fixesAppliedCount += 1;
  }

  return {
    updatedContent: workingPage.content,
    updatedFootnotes: finalFootnotes,
    fixesAppliedCount,
  };
}
