import type { Chapter, ManuscriptPage } from '../types/academic';
import { toArabicIndic } from './citations';

export type DiffSegmentKind = 'unchanged' | 'added_ai' | 'added_manual' | 'removed';

export interface AcademicDiffSegment {
  kind: DiffSegmentKind;
  text: string;
}

export interface AcademicDiffStats {
  baseWordCount: number;
  targetWordCount: number;
  wordDelta: number;
  unchangedWords: number;
  aiAddedWords: number;
  manualAddedWords: number;
  removedWords: number;
  totalChangedWords: number;
  aiContributionPct: number;
}

export interface AcademicDiffResult {
  segments: AcademicDiffSegment[];
  stats: AcademicDiffStats;
}

const ARABIC_TO_WESTERN: Record<string, string> = {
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

function parseAnyDigits(raw: string): number {
  const normalized = raw.replace(/[٠-٩]/g, (d) => ARABIC_TO_WESTERN[d] ?? d);
  const parsed = parseInt(normalized, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function countArabicWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Builds a clean, canonical snapshot text representing an entire chapter's pages in order.
 */
export function buildChapterSnapshotText(
  chapter: Pick<Chapter, 'id' | 'title' | 'orderIndex'>,
  chapterPages: ManuscriptPage[],
  displayPageNumById?: Map<string, number>
): string {
  const sorted = [...chapterPages]
    .filter((p) => p.chapterId === chapter.id)
    .sort((a, b) => a.pageNumber - b.pageNumber);

  if (sorted.length === 0) return '';

  return sorted
    .map((pg) => {
      const displayNum = displayPageNumById?.get(pg.id) ?? pg.pageNumber;
      const cleanTitle = (pg.sectionTitle || '').trim();
      const header = cleanTitle
        ? `[صفحة ${toArabicIndic(displayNum)} — ${cleanTitle}]`
        : `[صفحة ${toArabicIndic(displayNum)}]`;
      return `${header}\n${(pg.content || '').trim()}`;
    })
    .join('\n\n')
    .slice(0, 54000);
}

export interface ParsedSnapshotSection {
  pageNumber: number;
  sectionTitle: string;
  content: string;
}

/**
 * Parses a chapter snapshot back into per-page sections for reliable version restoration.
 */
export function parseChapterSnapshotSections(snapshotText: string): ParsedSnapshotSection[] {
  const lines = (snapshotText || '').split('\n');
  const sections: ParsedSnapshotSection[] = [];
  const headerRegex = /^\[صفحة\s+([0-9٠-٩]+)(?:\s*[—\-|]\s*(.+?))?\]\s*$/;

  let current: ParsedSnapshotSection | null = null;
  let buffer: string[] = [];

  for (const line of lines) {
    const match = line.trim().match(headerRegex);
    if (match) {
      if (current) {
        current.content = buffer.join('\n').trim();
        sections.push(current);
      }
      current = {
        pageNumber: parseAnyDigits(match[1]) || sections.length + 1,
        sectionTitle: (match[2] || '').trim(),
        content: '',
      };
      buffer = [];
    } else {
      buffer.push(line);
    }
  }

  if (current) {
    current.content = buffer.join('\n').trim();
    sections.push(current);
  } else if (snapshotText.trim()) {
    sections.push({
      pageNumber: 1,
      sectionTitle: '',
      content: snapshotText.trim(),
    });
  }

  return sections;
}

function normalizeForMatch(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics for resilient matching
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function tokenizePreservingWhitespace(text: string): string[] {
  if (!text) return [];
  // Matches non-whitespace tokens or exact whitespace sequences (including newlines)
  return text.match(/\S+|\s+/g) || [];
}

function isWordToken(token: string): boolean {
  return /\S/.test(token) && !/^\[صفحة/.test(token);
}

interface RawDiffOp {
  type: 'equal' | 'add' | 'remove';
  tokens: string[];
}

function lcsTokens(a: string[], b: string[]): RawDiffOp[] {
  const n = a.length;
  const m = b.length;

  // Guard quadratic DP memory for oversized single chunks
  if (n * m > 180000) {
    const ops: RawDiffOp[] = [];
    let prefix = 0;
    while (prefix < n && prefix < m && a[prefix] === b[prefix]) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      n - 1 - suffix >= prefix &&
      m - 1 - suffix >= prefix &&
      a[n - 1 - suffix] === b[m - 1 - suffix]
    ) {
      suffix += 1;
    }
    if (prefix > 0) ops.push({ type: 'equal', tokens: a.slice(0, prefix) });
    if (n - suffix > prefix) ops.push({ type: 'remove', tokens: a.slice(prefix, n - suffix) });
    if (m - suffix > prefix) ops.push({ type: 'add', tokens: b.slice(prefix, m - suffix) });
    if (suffix > 0) ops.push({ type: 'equal', tokens: a.slice(n - suffix) });
    return ops;
  }

  const dp = new Int32Array((n + 1) * (m + 1));
  const cols = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * cols + j];
        const right = dp[i * cols + (j + 1)];
        dp[i * cols + j] = down >= right ? down : right;
      }
    }
  }

  const ops: RawDiffOp[] = [];
  const pushOp = (type: RawDiffOp['type'], token: string) => {
    const last = ops[ops.length - 1];
    if (last && last.type === type) {
      last.tokens.push(token);
    } else {
      ops.push({ type, tokens: [token] });
    }
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pushOp('equal', a[i]);
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      pushOp('remove', a[i]);
      i += 1;
    } else {
      pushOp('add', b[j]);
      j += 1;
    }
  }
  while (i < n) {
    pushOp('remove', a[i]);
    i += 1;
  }
  while (j < m) {
    pushOp('add', b[j]);
    j += 1;
  }

  return ops;
}

function paragraphAwareDiff(baseText: string, targetText: string): RawDiffOp[] {
  const baseParas = baseText.split(/(\n\s*\n)/);
  const targetParas = targetText.split(/(\n\s*\n)/);

  // Pair paragraphs via paragraph-level LCS first so multi-thousand-word chapters run instantaneously
  const pOps = lcsTokens(baseParas, targetParas);
  const finalOps: RawDiffOp[] = [];

  for (let idx = 0; idx < pOps.length; idx++) {
    const cur = pOps[idx];
    const next = pOps[idx + 1];

    if (cur.type === 'equal') {
      finalOps.push({ type: 'equal', tokens: [cur.tokens.join('')] });
    } else if (cur.type === 'remove' && next && next.type === 'add') {
      // Paired replacement paragraphs -> run fine-grained word/whitespace LCS
      const aTokens = tokenizePreservingWhitespace(cur.tokens.join(''));
      const bTokens = tokenizePreservingWhitespace(next.tokens.join(''));
      const fine = lcsTokens(aTokens, bTokens);
      finalOps.push(...fine);
      idx += 1; // consumed next
    } else if (cur.type === 'add' && next && next.type === 'remove') {
      const aTokens = tokenizePreservingWhitespace(next.tokens.join(''));
      const bTokens = tokenizePreservingWhitespace(cur.tokens.join(''));
      const fine = lcsTokens(aTokens, bTokens);
      finalOps.push(...fine);
      idx += 1;
    } else if (cur.type === 'add') {
      finalOps.push({ type: 'add', tokens: [cur.tokens.join('')] });
    } else {
      finalOps.push({ type: 'remove', tokens: [cur.tokens.join('')] });
    }
  }

  return finalOps;
}

function matchesAiModifiedSegments(
  addedChunkText: string,
  normalizedAiSegments: string[],
  aiTokenSets: Array<Set<string>>,
  targetIsAi: boolean
): boolean {
  if (targetIsAi && normalizedAiSegments.length === 0) {
    return true;
  }
  const cleanChunk = normalizeForMatch(addedChunkText);
  if (!cleanChunk) return false;

  // Ignore single pure whitespace/punctuation changes unless whole version was AI-edited
  const chunkWords = cleanChunk.split(/\s+/).filter((w) => w.length >= 2);
  if (chunkWords.length === 0) {
    return targetIsAi;
  }

  for (let i = 0; i < normalizedAiSegments.length; i++) {
    const seg = normalizedAiSegments[i];
    if (!seg) continue;
    if (seg.includes(cleanChunk) || cleanChunk.includes(seg)) {
      return true;
    }
    if (chunkWords.length >= 2) {
      const segSet = aiTokenSets[i];
      let hits = 0;
      for (const w of chunkWords) {
        if (segSet.has(w)) hits += 1;
      }
      if (hits / chunkWords.length >= 0.55) {
        return true;
      }
    } else if (targetIsAi && aiTokenSets[i].has(chunkWords[0])) {
      return true;
    }
  }

  return false;
}

/**
 * Computes a word-and-paragraph academic diff between Version A (baseText) and Version B (targetText),
 * classifying AI-modified prose distinctly from manual researcher prose.
 */
export function computeAcademicTextDiff(
  baseText: string,
  targetText: string,
  targetAiSegments: string[] = [],
  targetIsAi = false
): AcademicDiffResult {
  const normalizedAiSegments = (targetAiSegments || [])
    .map((s) => normalizeForMatch(s))
    .filter((s) => s.length > 0);

  const aiTokenSets = normalizedAiSegments.map(
    (seg) => new Set(seg.split(/\s+/).filter((w) => w.length >= 2))
  );

  const rawOps = paragraphAwareDiff(baseText || '', targetText || '');
  const segments: AcademicDiffSegment[] = [];

  const pushMergedSegment = (kind: DiffSegmentKind, text: string) => {
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.kind === kind) {
      prev.text += text;
    } else {
      segments.push({ kind, text });
    }
  };

  for (const op of rawOps) {
    const joined = op.tokens.join('');
    if (!joined) continue;

    if (op.type === 'equal') {
      pushMergedSegment('unchanged', joined);
    } else if (op.type === 'remove') {
      pushMergedSegment('removed', joined);
    } else {
      const isAi = matchesAiModifiedSegments(
        joined,
        normalizedAiSegments,
        aiTokenSets,
        targetIsAi
      );
      pushMergedSegment(isAi ? 'added_ai' : 'added_manual', joined);
    }
  }

  let unchangedWords = 0;
  let aiAddedWords = 0;
  let manualAddedWords = 0;
  let removedWords = 0;

  for (const seg of segments) {
    const wc = seg.text
      .trim()
      .split(/\s+/)
      .filter((t) => isWordToken(t)).length;
    if (seg.kind === 'unchanged') unchangedWords += wc;
    else if (seg.kind === 'added_ai') aiAddedWords += wc;
    else if (seg.kind === 'added_manual') manualAddedWords += wc;
    else if (seg.kind === 'removed') removedWords += wc;
  }

  const baseWordCount = countArabicWords(baseText);
  const targetWordCount = countArabicWords(targetText);
  const totalChangedWords = aiAddedWords + manualAddedWords + removedWords;
  const totalAddedWords = aiAddedWords + manualAddedWords;
  const aiContributionPct =
    totalAddedWords > 0
      ? Math.round((aiAddedWords / totalAddedWords) * 100)
      : targetIsAi && totalChangedWords > 0
        ? 100
        : 0;

  return {
    segments,
    stats: {
      baseWordCount,
      targetWordCount,
      wordDelta: targetWordCount - baseWordCount,
      unchangedWords,
      aiAddedWords,
      manualAddedWords,
      removedWords,
      totalChangedWords,
      aiContributionPct,
    },
  };
}
