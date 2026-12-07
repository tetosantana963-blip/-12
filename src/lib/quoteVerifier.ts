import type {
  AcademicSource,
  Chapter,
  FootnoteItem,
  ManuscriptPage,
  QuoteDiscrepancySeverity,
  QuoteDiscrepancyType,
  QuoteVerificationFinding,
  QuoteVerificationReport,
} from '../types/academic';
import { toArabicIndic } from './citations';

function toWesternDigits(input: string): string {
  return (input || '').replace(/[٠-٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
}

function toArabicDigitsStr(val: string | number): string {
  return String(val).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

function normalizeForComparison(text: string): string {
  return toWesternDigits(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeNormalized(text: string): string[] {
  return normalizeForComparison(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function computeQuoteTextSimilarity(quoteA: string, candidateB: string): number {
  const normA = normalizeForComparison(quoteA);
  const normB = normalizeForComparison(candidateB);
  if (!normA || !normB) return 0;

  // Direct containment check (ignoring minor punctuation/diacritics)
  if (normB.includes(normA)) return 100;

  const tokensA = tokenizeNormalized(quoteA);
  const tokensB = tokenizeNormalized(candidateB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  // If candidateB is a longer extractedExcerpt, find best sliding window over tokensB
  if (tokensB.length > tokensA.length * 1.6) {
    const windowSize = Math.max(tokensA.length, Math.min(tokensB.length, tokensA.length + 6));
    const setA = new Set(tokensA);
    let bestOverlap = 0;
    for (let start = 0; start <= tokensB.length - Math.min(windowSize, tokensB.length); start++) {
      const slice = tokensB.slice(start, start + windowSize);
      const setSlice = new Set(slice);
      let inter = 0;
      for (const t of setA) {
        if (setSlice.has(t)) inter += 1;
      }
      const recall = inter / setA.size;
      if (recall > bestOverlap) bestOverlap = recall;
    }
    return Math.round(Math.min(100, bestOverlap * 100));
  }

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? inter / union : 0;

  // Order/bigram bonus
  const bigramsA = new Set<string>();
  for (let i = 0; i < tokensA.length - 1; i++) {
    bigramsA.add(`${tokensA[i]} ${tokensA[i + 1]}`);
  }
  const bigramsB = new Set<string>();
  for (let i = 0; i < tokensB.length - 1; i++) {
    bigramsB.add(`${tokensB[i]} ${tokensB[i + 1]}`);
  }
  let bgInter = 0;
  for (const bg of bigramsA) {
    if (bigramsB.has(bg)) bgInter += 1;
  }
  const bgScore = bigramsA.size > 0 ? bgInter / bigramsA.size : jaccard;

  return Math.round(Math.min(100, (jaccard * 0.55 + bgScore * 0.45) * 100));
}

function extractNumbers(text: string): string[] {
  const western = toWesternDigits(text || '');
  return (western.match(/\b\d+(?:[.,]\d+)?\b/g) || []).filter(
    (n) => !(n.length === 4 && Number(n) >= 1800 && Number(n) <= 2035)
  );
}

function extractYears(text: string): string[] {
  const western = toWesternDigits(text || '');
  return western.match(/\b(18\d{2}|19\d{2}|20[0-3]\d)\b/g) || [];
}

function extractPageNumbers(text: string): string[] {
  const western = toWesternDigits(text || '');
  const matches: string[] = [];
  const rx = /(?:ص|صفحة|p\.|pp\.|page)\s*[:.]?\s*(\d{1,4})/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(western)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

function hasNegationShift(quoteA: string, quoteB: string): boolean {
  const negRx = /(?:^|\s)(لا|ليس|ليست|لم|لن|عدم|غير|دون|not|no|never|neither|without)(?:\s|$)/gi;
  const countA = (normalizeForComparison(quoteA).match(negRx) || []).length;
  const countB = (normalizeForComparison(quoteB).match(negRx) || []).length;
  return countA !== countB;
}

function extractAuthorSurnames(authorsStr: string): string[] {
  const clean = normalizeForComparison(authorsStr);
  if (!clean) return [];
  const parts = clean
    .split(/[\s،,;&]+/)
    .filter((t) => t.length >= 3 && !['بن', 'ابو', 'عبد', 'and', 'et', 'al', 'د', 'أ'].includes(t));
  return Array.from(new Set(parts));
}

function findLinkedFootnote(
  paragraph: string,
  quoteEndIdx: number,
  footnotes: FootnoteItem[]
): FootnoteItem | undefined {
  if (!footnotes || footnotes.length === 0) return undefined;
  const afterQuote = paragraph.slice(quoteEndIdx, quoteEndIdx + 90);

  // Match explicit marker right after quote: (١), [1], ^1
  const markerMatch = afterQuote.match(/(\([٠-٩0-9]+\)|\[[٠-٩0-9]+\])/);
  if (markerMatch) {
    const rawNum = toWesternDigits(markerMatch[1]).replace(/[^\d]/g, '');
    const matched = footnotes.find(
      (fn) => toWesternDigits(fn.marker).replace(/[^\d]/g, '') === rawNum
    );
    if (matched) return matched;
  }

  // Fallback: match any footnote whose marker appears anywhere in the paragraph
  for (const fn of footnotes) {
    const num = toWesternDigits(fn.marker).replace(/[^\d]/g, '');
    if (
      paragraph.includes(fn.marker) ||
      (num && (paragraph.includes(`(${num})`) || paragraph.includes(`[${num}]`)))
    ) {
      return fn;
    }
  }
  return undefined;
}

function matchSourceForFootnote(
  fn: FootnoteItem | undefined,
  inlineAuthorHint: string,
  sources: AcademicSource[]
): AcademicSource | undefined {
  if (fn?.sourceId) {
    const direct = sources.find((s) => s.id === fn.sourceId);
    if (direct) return direct;
  }

  const probe = normalizeForComparison(
    `${fn?.sourceTitle || ''} ${fn?.text || ''} ${inlineAuthorHint || ''}`
  );
  if (!probe || probe.length < 3) return undefined;

  let best: { source: AcademicSource; score: number } | null = null;
  for (const src of sources) {
    const titleNorm = normalizeForComparison(src.title);
    const authorTokens = extractAuthorSurnames(src.authors);
    let score = 0;

    if (titleNorm && probe.includes(titleNorm.slice(0, Math.min(28, titleNorm.length)))) {
      score += 6;
    }
    const titleWords = titleNorm.split(/\s+/).filter((w) => w.length >= 4);
    for (const tw of titleWords) {
      if (probe.includes(tw)) score += 1;
    }
    for (const au of authorTokens) {
      if (probe.includes(au)) score += 2.5;
    }

    if (score >= 2.5 && (!best || score > best.score)) {
      best = { source: src, score };
    }
  }

  return best?.source;
}

export interface DirectQuoteMatch {
  quoteText: string;
  startIndex: number;
  endIndex: number;
  surroundingContext: string;
}

export function extractDirectQuotesFromParagraph(paragraph: string): DirectQuoteMatch[] {
  const results: DirectQuoteMatch[] = [];
  const seenRanges: Array<[number, number]> = [];
  const patterns = [/«([^»]{14,1200})»/g, /“([^”]{14,1200})”/g, /"([^"\n]{16,1200})"/g];

  for (const rx of patterns) {
    let m: RegExpExecArray | null;
    while ((m = rx.exec(paragraph)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      const overlaps = seenRanges.some(([s, e]) => !(end <= s || start >= e));
      if (overlaps) continue;
      const quoteText = m[1].trim();
      if (quoteText.split(/\s+/).length < 3) continue;
      seenRanges.push([start, end]);

      const ctxStart = Math.max(0, start - 95);
      const ctxEnd = Math.min(paragraph.length, end + 95);
      results.push({
        quoteText,
        startIndex: start,
        endIndex: end,
        surroundingContext: paragraph.slice(ctxStart, ctxEnd).trim(),
      });
    }
  }

  return results.sort((a, b) => a.startIndex - b.startIndex);
}

export function analyzeQuoteVerification(
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  chapters: Chapter[] = [],
  displayPageNumById?: Map<string, number>
): QuoteVerificationReport {
  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const findings: QuoteVerificationFinding[] = [];

  for (const page of pages) {
    const ch = chapterMap.get(page.chapterId);
    const displayPageNum = displayPageNumById?.get(page.id) ?? page.pageNumber;
    const paragraphs = (page.content || '').split(/\n+/).filter((p) => p.trim().length > 0);

    paragraphs.forEach((para, pIdx) => {
      const directQuotes = extractDirectQuotesFromParagraph(para);
      directQuotes.forEach((dq, qIdx) => {
        const beforeCtx = para.slice(Math.max(0, dq.startIndex - 90), dq.startIndex);
        const afterCtx = para.slice(dq.endIndex, Math.min(para.length, dq.endIndex + 110));

        // Extract inline citation clues near quote
        const inlineParenMatch = afterCtx.match(/^\s*\(([^)]{3,90})\)/);
        const inlineParen = inlineParenMatch ? inlineParenMatch[1] : '';
        const inlineYears = extractYears(`${beforeCtx} ${inlineParen}`);
        const inlinePages = extractPageNumbers(`${afterCtx} ${inlineParen}`);

        const authorIntroMatch = beforeCtx.match(
          /(?:يرى|يذكر|يؤكد|يشير|أوضح|أكد|ذكر|قال|وفقاً لـ|بحسب)\s+([\u0600-\u06FFa-zA-Z\s]{3,42}?)(?:\s*\(|\s*:|\s*أن)/i
        );
        const inlineAuthorMention = authorIntroMatch?.[1]?.trim() || inlineParen.split(/[،,]/)[0]?.trim();

        const linkedFn = findLinkedFootnote(para, dq.endIndex, page.footnotes || []);
        const matchedSource = matchSourceForFootnote(
          linkedFn,
          inlineAuthorMention || '',
          sources
        );

        // Scan ALL sources in library to see if quote matches any stored keyQuote / excerpt
        let bestLibraryMatch: {
          source: AcademicSource;
          similarity: number;
          matchedText: string;
          matchedPage?: string;
        } | null = null;

        for (const src of sources) {
          for (const kq of src.keyQuotes || []) {
            if (!kq.quote?.trim()) continue;
            const sim = computeQuoteTextSimilarity(dq.quoteText, kq.quote);
            if (!bestLibraryMatch || sim > bestLibraryMatch.similarity) {
              bestLibraryMatch = {
                source: src,
                similarity: sim,
                matchedText: kq.quote,
                matchedPage: kq.locationOrPage,
              };
            }
          }
          if (src.extractedExcerpt?.trim()) {
            const sim = computeQuoteTextSimilarity(dq.quoteText, src.extractedExcerpt);
            if (!bestLibraryMatch || sim > bestLibraryMatch.similarity) {
              bestLibraryMatch = {
                source: src,
                similarity: sim,
                matchedText: src.extractedExcerpt.slice(0, 260),
              };
            }
          }
        }

        // Evaluate cited source's own stored quotes/excerpts
        let citedBestQuote: {
          similarity: number;
          text: string;
          pageRef?: string;
        } | null = null;

        if (matchedSource) {
          for (const kq of matchedSource.keyQuotes || []) {
            if (!kq.quote?.trim()) continue;
            const sim = computeQuoteTextSimilarity(dq.quoteText, kq.quote);
            if (!citedBestQuote || sim > citedBestQuote.similarity) {
              citedBestQuote = {
                similarity: sim,
                text: kq.quote,
                pageRef: kq.locationOrPage,
              };
            }
          }
          if (matchedSource.extractedExcerpt?.trim()) {
            const sim = computeQuoteTextSimilarity(
              dq.quoteText,
              matchedSource.extractedExcerpt
            );
            if (!citedBestQuote || sim > citedBestQuote.similarity) {
              citedBestQuote = {
                similarity: sim,
                text: matchedSource.extractedExcerpt.slice(0, 260),
              };
            }
          }
        }

        const findingId = `qv_${page.id}_p${pIdx}_q${qIdx}`;
        const footnoteYears = linkedFn ? extractYears(linkedFn.text) : [];
        const footnotePages = linkedFn
          ? extractPageNumbers(`${linkedFn.pageRef || ''} ${linkedFn.text}`)
          : [];
        if (linkedFn?.pageRef) {
          const rawFnPg = toWesternDigits(linkedFn.pageRef).match(/\d{1,4}/)?.[0];
          if (rawFnPg && !footnotePages.includes(rawFnPg)) footnotePages.push(rawFnPg);
        }

        let discrepancyType: QuoteDiscrepancyType = 'verified_exact';
        let severity: QuoteDiscrepancySeverity = 'verified';
        let issueTitleAr = 'اقتباس مباشر متطابق مع السجل المرجعي';
        let issueDetailsAr = '';
        let suggestedCorrectedQuote: string | undefined;
        let suggestedCorrectedFootnoteText: string | undefined;
        let suggestedCorrectedPageRef: string | undefined;

        if (!matchedSource) {
          if (bestLibraryMatch && bestLibraryMatch.similarity >= 62) {
            discrepancyType = 'wrong_source_attribution';
            severity = 'critical';
            issueTitleAr = 'اقتباس غير مربوط بحاشية ويطابق مصدراً محفوظاً في المكتبة';
            issueDetailsAr = `النص المقتبس يتطابق بنسبة ${toArabicIndic(
              bestLibraryMatch.similarity
            )}٪ مع المصدر «${bestLibraryMatch.source.title}» (${
              bestLibraryMatch.source.authors
            })، لكنه غير موثق بحاشية مربوطة بذلك المصدر.`;
            suggestedCorrectedFootnoteText = `${bestLibraryMatch.source.authors}، «${bestLibraryMatch.source.title}»${
              bestLibraryMatch.source.year ? ` (${bestLibraryMatch.source.year})` : ''
            }${bestLibraryMatch.matchedPage ? `، ${bestLibraryMatch.matchedPage}` : ''}.`;
          } else {
            discrepancyType = 'unlinked_quote';
            severity = 'warning';
            issueTitleAr = 'اقتباس مباشر في المتن دون مصدر مطابق في المكتبة';
            issueDetailsAr = linkedFn
              ? `الاقتباس مرتبط بالحاشية ${linkedFn.marker} لكن عنوان المصدر أو بياناته لا تطابق مصدراً محفوظاً في مكتبة المشروع.`
              : 'رُصد اقتباس مباشر بين علامتي تنصيص دون حاشية سفلية أو ربط بمصدر محفوظ في المكتبة.';
          }
        } else {
          const srcYearClean = extractYears(matchedSource.year || '')[0];
          const citedYearsAll = [...inlineYears, ...footnoteYears];
          const conflictingYear = citedYearsAll.find(
            (y) => srcYearClean && y !== srcYearClean
          );

          const srcAuthorsClean = extractAuthorSurnames(matchedSource.authors || '');
          const mentionedAuthorNorm = normalizeForComparison(inlineAuthorMention || '');
          const hasAuthorConflict = Boolean(
            mentionedAuthorNorm &&
              mentionedAuthorNorm.length >= 3 &&
              srcAuthorsClean.length > 0 &&
              !srcAuthorsClean.some((au) => mentionedAuthorNorm.includes(au)) &&
              !inlineParen.match(/^\d+$/)
          );

          const libPageClean = citedBestQuote?.pageRef
            ? toWesternDigits(citedBestQuote.pageRef).match(/\d{1,4}/)?.[0]
            : undefined;
          const citedPagesAll = [...inlinePages, ...footnotePages];
          const conflictingPage = citedPagesAll.find(
            (pgNum) => libPageClean && pgNum !== libPageClean
          );

          const betterOther =
            bestLibraryMatch &&
            bestLibraryMatch.source.id !== matchedSource.id &&
            bestLibraryMatch.similarity >= 68 &&
            (!citedBestQuote || bestLibraryMatch.similarity > citedBestQuote.similarity + 20)
              ? bestLibraryMatch
              : null;

          if (betterOther) {
            discrepancyType = 'wrong_source_attribution';
            severity = 'critical';
            issueTitleAr = 'تضارب الإسناد: نص الاقتباس يعود لمصدر آخر في المكتبة';
            issueDetailsAr = `الحاشية تشير إلى «${matchedSource.title}»، بينما يتطابق نص الاقتباس بنسبة ${toArabicIndic(
              betterOther.similarity
            )}٪ مع المصدر «${betterOther.source.title}» (${betterOther.source.authors}).`;
            suggestedCorrectedFootnoteText = `${betterOther.source.authors}، «${betterOther.source.title}»${
              betterOther.source.year ? ` (${betterOther.source.year})` : ''
            }${betterOther.matchedPage ? `، ${betterOther.matchedPage}` : ''}.`;
          } else if (conflictingYear) {
            discrepancyType = 'meaning_or_year_conflict';
            severity = 'critical';
            issueTitleAr = `تضارب سنة النشر بين المتن/الحاشية (${toArabicDigitsStr(
              conflictingYear
            )}) والمكتبة (${toArabicDigitsStr(srcYearClean)})`;
            issueDetailsAr = `ذُكرت السنة ${toArabicDigitsStr(
              conflictingYear
            )} مع الاقتباس، بينما السنة المسجلة للمصدر «${
              matchedSource.title
            }» في المكتبة هي ${toArabicDigitsStr(srcYearClean)}.`;
            if (linkedFn) {
              suggestedCorrectedFootnoteText = linkedFn.text.replace(
                new RegExp(conflictingYear, 'g'),
                srcYearClean
              );
            }
          } else if (hasAuthorConflict) {
            discrepancyType = 'author_mismatch';
            severity = 'critical';
            issueTitleAr = `تضارب اسم المؤلف المنسوب («${inlineAuthorMention}») مع المكتبة`;
            issueDetailsAr = `نُسب الاقتباس في المتن إلى «${inlineAuthorMention}»، بينما المؤلف المسجل في مكتبة المشروع للمصدر «${matchedSource.title}» هو: ${matchedSource.authors}.`;
          } else if (conflictingPage && libPageClean) {
            discrepancyType = 'page_ref_mismatch';
            severity = 'warning';
            issueTitleAr = `تضارب رقم الصفحة (${toArabicDigitsStr(
              conflictingPage
            )} مقابل ${toArabicDigitsStr(libPageClean)} في المكتبة)`;
            issueDetailsAr = `يشير الاستشهاد إلى ص ${toArabicDigitsStr(
              conflictingPage
            )}، بينما الموضع المحفوظ للشاهد في المكتبة هو ص ${toArabicDigitsStr(
              libPageClean
            )}.`;
            suggestedCorrectedPageRef = citedBestQuote?.pageRef || `ص ${libPageClean}`;
          } else if (citedBestQuote) {
            const numMismatch =
              JSON.stringify(extractNumbers(dq.quoteText)) !==
              JSON.stringify(extractNumbers(citedBestQuote.text));
            const negFlip = hasNegationShift(dq.quoteText, citedBestQuote.text);

            if (citedBestQuote.similarity < 72 || negFlip || (numMismatch && citedBestQuote.similarity < 95)) {
              discrepancyType = 'text_mismatch';
              severity = negFlip || citedBestQuote.similarity < 50 ? 'critical' : 'warning';
              issueTitleAr = negFlip
                ? 'تضارب دلالي خطير: اختلاف النفي أو الإثبات عن النص المسجل'
                : numMismatch
                  ? 'تضارب في الأرقام أو القيم داخل الاقتباس المباشر'
                  : `اختلاف حرفي في نص الاقتباس (نسبة التطابق ${toArabicIndic(
                      citedBestQuote.similarity
                    )}٪)`;
              issueDetailsAr = `الاقتباس المباشر يختلف عن النص المحفوظ في «${
                matchedSource.title
              }». ${negFlip ? 'يوجد اختلاف في أدوات النفي/الإثبات يغير المعنى. ' : ''}راجع الصياغة الحرفية قبل التصدير.`;
              suggestedCorrectedQuote = citedBestQuote.text;
            } else {
              discrepancyType = 'verified_exact';
              severity = 'verified';
              issueTitleAr = 'اقتباس مباشر مطابق وموثق';
              issueDetailsAr = `تطابق نص الاقتباس بنسبة ${toArabicIndic(
                citedBestQuote.similarity
              )}٪ مع الشاهد المحفوظ في «${matchedSource.title}» وتوافقت البيانات الببليوجرافية.`;
            }
          } else {
            // Library source linked & metadata clean, but source has no keyQuotes/extractedExcerpt stored yet
            discrepancyType = 'verified_exact';
            severity = 'verified';
            issueTitleAr = 'البيانات المرجعية متطابقة (الشاهد النصي غير محفوظ في المكتبة بعد)';
            issueDetailsAr = `المؤلف وسنة النشر متطابقان مع «${matchedSource.title}». يمكنك حفظ نص هذا الاقتباس ضمن شواهد المصدر في المكتبة لتوثيقه حرفياً.`;
          }
        }

        findings.push({
          id: findingId,
          chapterId: page.chapterId,
          chapterOrder: ch?.orderIndex ?? 1,
          chapterTitle: ch?.title || 'فصل غير معنون',
          pageId: page.id,
          pageNumber: displayPageNum,
          paragraphIndex: pIdx,
          quoteText: dq.quoteText,
          surroundingContext: dq.surroundingContext,
          inlineAuthorMention,
          inlineYearMention: inlineYears[0],
          inlinePageRefMention: inlinePages[0],
          linkedFootnoteMarker: linkedFn?.marker,
          linkedFootnoteText: linkedFn?.text,
          matchedSourceId: matchedSource?.id,
          matchedSourceTitle: matchedSource?.title,
          matchedSourceAuthors: matchedSource?.authors,
          matchedSourceYear: matchedSource?.year,
          libraryRecordedQuote:
            citedBestQuote?.text || bestLibraryMatch?.matchedText || undefined,
          libraryRecordedPageRef:
            citedBestQuote?.pageRef || bestLibraryMatch?.matchedPage || undefined,
          libraryHasTextRecord: Boolean(citedBestQuote),
          betterMatchingSourceId:
            discrepancyType === 'wrong_source_attribution'
              ? bestLibraryMatch?.source.id
              : undefined,
          betterMatchingSourceTitle:
            discrepancyType === 'wrong_source_attribution'
              ? bestLibraryMatch?.source.title
              : undefined,
          textSimilarityPct: citedBestQuote
            ? citedBestQuote.similarity
            : bestLibraryMatch && discrepancyType === 'wrong_source_attribution'
              ? bestLibraryMatch.similarity
              : -1,
          discrepancyType,
          severity,
          issueTitleAr,
          issueDetailsAr,
          suggestedCorrectedQuote,
          suggestedCorrectedFootnoteText,
          suggestedCorrectedPageRef,
        });
      });
    });
  }

  const totalQuotesScanned = findings.length;
  const verifiedCount = findings.filter((f) => f.severity === 'verified').length;
  const conflictsCount = findings.filter((f) => f.severity !== 'verified').length;
  const criticalConflictsCount = findings.filter((f) => f.severity === 'critical').length;
  const unlinkedCount = findings.filter((f) => f.discrepancyType === 'unlinked_quote').length;

  const integrityScorePct =
    totalQuotesScanned === 0
      ? 100
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((verifiedCount / totalQuotesScanned) * 100) -
                criticalConflictsCount * 5
            )
          )
        );

  return {
    findings,
    totalQuotesScanned,
    verifiedCount,
    conflictsCount,
    criticalConflictsCount,
    unlinkedCount,
    integrityScorePct,
  };
}
