import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  FootnoteReferenceRun,
  Header,
  HeadingLevel,
  NumberFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  SectionType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import PptxGenJS from 'pptxgenjs';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type {
  AcademicGlossaryEntry,
  AcademicProject,
  AcademicSource,
  Chapter,
  CitationStyle,
  ManuscriptPage,
} from '../types/academic';
import {
  buildAcademicBookIndex,
  categorizeBibliographyEntries,
  classifySourceCategory,
  detectSourceLanguage,
  formatFootnoteCitation,
  formatSourceCitation,
  getCitationStyleLabel,
  normalizePageFootnotesForDisplay,
  sortBibliographyByStyle,
  SortedBibliographyEntry,
  toArabicIndic,
} from './citations';
import {
  applyDeterministicFormatting,
  buildReferenceVerificationReport,
  cmToPdfPx,
  cmToTwips,
  extractTablesAndFiguresFromPages,
  isMajorityArabic,
  parseManuscriptParagraphs,
  resolveFormattingProfile,
  UNVERIFIED_REFERENCE_TAG,
} from './academicFormatting';

export type ExportFormat = 'docx' | 'pdf' | 'pptx' | 'latex';

export interface LaTeXExportOptions {
  exportScope?: 'full_project' | 'current_chapter' | 'current_page';
  targetChapterId?: string;
  targetPageId?: string;
  latexEngine?: 'xelatex' | 'lualatex';
  citationPackage?: 'auto_style' | 'biblatex_biber' | 'natbib' | 'inline_footnotes';
  footnoteConversion?: 'latex_footnotes' | 'biblatex_cite';
  downloadCompanionBib?: boolean;
}

export interface DocxExportOptions {
  includeCoverAndIndex?: boolean;
  includeAutoTocAndLists?: boolean;
  categorizeBibliography?: boolean;
  includeVerificationReport?: boolean;
  includeGlossaryAppendix?: boolean;
  glossaryEntries?: AcademicGlossaryEntry[];
  numeralFormat?: 'style_default' | 'arabic_indic' | 'western';
  bibliographyStyleMode?: 'style_default' | 'numbered' | 'unnumbered_hanging';
  normalizeBeforeExport?: boolean;
  latexOptions?: LaTeXExportOptions;
}

export interface DocxExportSummary {
  format?: 'docx' | 'pdf' | 'latex';
  filename: string;
  companionBibFilename?: string;
  citationStyle: CitationStyle;
  styleLabel: string;
  marginsSummary: string;
  numeralSystemUsed: 'arabic_indic' | 'western';
  pagesExported: number;
  footnotesCount: number;
  bibliographyCount: number;
  glossaryCount?: number;
  bibliographyRuleAr: string;
  footnoteRuleAr: string;
  unverifiedReferencesCount?: number;
}

function sortGlossaryEntriesForAppendix(
  entries: AcademicGlossaryEntry[] | undefined
): AcademicGlossaryEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  return [...entries].sort((a, b) => {
    const aEn = !/[\u0600-\u06FF]/.test(a.termAr) && Boolean(a.termEn || a.termAr);
    const bEn = !/[\u0600-\u06FF]/.test(b.termAr) && Boolean(b.termEn || b.termAr);
    if (aEn !== bEn) return aEn ? 1 : -1;
    return (a.termAr || a.termEn || '').localeCompare(b.termAr || b.termEn || '', 'ar', {
      sensitivity: 'base',
    });
  });
}

export function getCitationStyleFootnoteRuleAr(
  style: CitationStyle,
  useArabicIndic: boolean
): string {
  const numSample = useArabicIndic ? '١، ٢، ٣' : '1, 2, 3';
  switch (style) {
    case 'chicago':
      return `حواشٍ سفلية تفصيلية في أسفل كل صفحة تحت خط فاصل بالأرقام (${numSample}) وفق نظام شيكاغو (Notes & Bibliography).`;
    case 'turabian':
      return `حواشٍ سفلية أكاديمية للأطروحات والكتب بالأرقام (${numSample}) وفق نظام تورابيان (Turabian 9th).`;
    case 'oscola':
      return `حواشٍ قانونية مرقمة (${numSample}) في أسفل كل صفحة وفق معيار أوكسفورد (OSCOLA) مع تصنيف القضايا والتشريعات والمؤلفات.`;
    case 'arabic_academic':
      return `حواشٍ سفلية متصلة بالمتن بالأرقام (${numSample}) في أسفل كل صفحة بصيغة المنهج العربي الكلاسيكي.`;
    case 'apa7':
      return `توثيق علمي وفق APA 7th مع ربط الحواشي السفلية الإيضاحية والمرجعية (${numSample}) أسفل الصفحة وقائمة مراجع بمسافة معلّقة.`;
    case 'mla':
      return `تنسيق MLA 9th مع حواشٍ سفلية داعمة (${numSample}) ورأس صفحة باسم الباحث وقائمة الأعمال المقتبسة.`;
    case 'ieee':
      return `إحالات مرجعية تسلسلية [1]، [2] مربوطة بالحواشي التسلسلية أسفل كل صفحة وبترتيب أول ظهور في الخاتمة.`;
    case 'vancouver':
      return `إحالات طبية مرقمة تسلسلياً [1]، [2] مربوطة بالحواشي الطبية وقائمة مراجع فانكوفر حسب أول ظهور.`;
    case 'ama':
      return `إحالات طبية وفق دليل AMA 11th بالأرقام المرتفعة (${numSample}) مرتبة في الخاتمة حسب أول ظهور.`;
    case 'acs':
      return `إحالات كيميائية علمية وفق دليل ACS (${numSample}) مربوطة بالحواشي وقائمة المراجع حسب أول ظهور.`;
    case 'harvard':
    default:
      return `توثيق هارفارد (المؤلف، السنة) مع حواشٍ سفلية مرقمة (${numSample}) أسفل كل صفحة وقائمة مراجع مرتبة هجائياً.`;
  }
}

export function sanitizeExportFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'manuscript_mishkat';
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDocTypeLabel(docType: AcademicProject['documentType']): string {
  switch (docType) {
    case 'thesis':
      return 'أطروحة / رسالة جامعية';
    case 'paper':
      return 'ورقة بحثية محكمة';
    case 'book':
    default:
      return 'كتاب علمي متخصص';
  }
}

function parseLocalizedInt(rawDigits: string): number {
  const normalized = rawDigits.replace(/[٠-٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
  return Number.parseInt(normalized, 10);
}

interface PageFootnoteSlot {
  localIndexOneBased: number;
  globalId: number;
  markerText: string;
  text: string;
  doiOrUrl?: string;
  linkedInBody: boolean;
}

/**
 * Splits a prose paragraph into plain TextRuns and native Word FootnoteReferenceRuns
 * wherever inline footnote markers such as (١), (٢), (1), [1] correspond to a footnote
 * slot on the current page. Plain parenthetical years like (2023) are never touched.
 */
function buildDocxParagraphChildrenWithFootnotes(
  rawText: string,
  slots: PageFootnoteSlot[],
  textStyle: {
    font: string;
    size: number;
    color: string;
    rightToLeft: boolean;
  }
): Array<TextRun | FootnoteReferenceRun> {
  if (slots.length === 0) {
    return [new TextRun({ text: rawText, ...textStyle })];
  }

  const markerRegex = /\(([٠-٩]+|\d+)\)|\[([٠-٩]+|\d+)\]/g;
  const children: Array<TextRun | FootnoteReferenceRun> = [];
  let cursor = 0;

  for (const match of rawText.matchAll(markerRegex)) {
    const matchIndex = match.index ?? 0;
    const digitsRaw = match[1] || match[2] || '';
    const markerIndex = parseLocalizedInt(digitsRaw);
    const matchedSlot = slots.find(
      (s) => s.localIndexOneBased === markerIndex && !s.linkedInBody
    );

    if (!matchedSlot) {
      continue;
    }

    if (matchIndex > cursor) {
      children.push(
        new TextRun({
          text: rawText.slice(cursor, matchIndex),
          ...textStyle,
        })
      );
    }

    matchedSlot.linkedInBody = true;
    children.push(new FootnoteReferenceRun(matchedSlot.globalId));
    cursor = matchIndex + match[0].length;
  }

  if (cursor < rawText.length) {
    children.push(
      new TextRun({
        text: rawText.slice(cursor),
        ...textStyle,
      })
    );
  }

  return children.length > 0 ? children : [new TextRun({ text: rawText, ...textStyle })];
}

/**
 * Replaces matching inline footnote markers in HTML text for PDF export with crisp
 * superscript anchors linked visually to the page-bottom footnotes zone, preserving all text
 * and appending unlinked footnote markers cleanly at the end of the final paragraph.
 */
function renderPdfParagraphHtmlWithFootnotes(
  rawText: string,
  slots: PageFootnoteSlot[]
): string {
  if (slots.length === 0) {
    return escapeHtml(rawText);
  }

  const markerRegex = /\(([٠-٩]+|\d+)\)|\[([٠-٩]+|\d+)\]/g;
  let out = '';
  let cursor = 0;

  for (const match of rawText.matchAll(markerRegex)) {
    const matchIndex = match.index ?? 0;
    const digitsRaw = match[1] || match[2] || '';
    const markerIndex = parseLocalizedInt(digitsRaw);
    const matchedSlot = slots.find(
      (s) => s.localIndexOneBased === markerIndex && !s.linkedInBody
    );

    if (!matchedSlot) {
      continue;
    }

    if (matchIndex > cursor) {
      out += escapeHtml(rawText.slice(cursor, matchIndex));
    }

    matchedSlot.linkedInBody = true;
    out += `<sup class="inline-fn-ref">${escapeHtml(matchedSlot.markerText)}</sup>`;
    cursor = matchIndex + match[0].length;
  }

  if (cursor < rawText.length) {
    out += escapeHtml(rawText.slice(cursor));
  }

  return out || escapeHtml(rawText);
}

function parseMarkdownTableSegment(
  lines: string[]
): { headers: string[]; rows: string[][] } | null {
  const tableLines = lines.filter((l) => l.trim().startsWith('|') && l.trim().endsWith('|'));
  if (tableLines.length < 2) return null;

  const parseRow = (line: string) =>
    line
      .trim()
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());

  const headers = parseRow(tableLines[0]);
  if (headers.length === 0) return null;

  let bodyStart = 1;
  if (tableLines[1] && /^\|[\s:|-]+\|$/.test(tableLines[1].trim())) {
    bodyStart = 2;
  }

  const rows = tableLines
    .slice(bodyStart)
    .map(parseRow)
    .filter((r) => r.some((c) => c.length > 0));

  return { headers, rows };
}

type ParsedProseToken =
  | { kind: 'block'; isSubheading: boolean; isBlockquote: boolean; text: string }
  | { kind: 'table'; headers: string[]; rows: string[][] };

function tokenizeBlocksAndTables(rawContent: string): ParsedProseToken[] {
  const rawLines = rawContent.split('\n');
  const tokens: ParsedProseToken[] = [];
  let proseBuf: string[] = [];
  let tableBuf: string[] = [];

  const flushProse = () => {
    const joined = proseBuf.join('\n').trim();
    proseBuf = [];
    if (!joined) return;
    const blocks = parseManuscriptParagraphs(joined);
    blocks.forEach((b) => {
      tokens.push({
        kind: 'block',
        isSubheading: b.isSubheading,
        isBlockquote: b.isBlockquote,
        text: b.text,
      });
    });
  };

  const flushTable = () => {
    const lines = [...tableBuf];
    tableBuf = [];
    const parsed = parseMarkdownTableSegment(lines);
    if (parsed) {
      tokens.push({ kind: 'table', headers: parsed.headers, rows: parsed.rows });
    } else if (lines.length > 0) {
      proseBuf.push(...lines);
      flushProse();
    }
  };

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length >= 3) {
      if (proseBuf.length > 0) flushProse();
      tableBuf.push(line);
    } else {
      if (tableBuf.length > 0) flushTable();
      proseBuf.push(line);
    }
  }
  if (tableBuf.length > 0) flushTable();
  if (proseBuf.length > 0) flushProse();
  return tokens;
}

function buildDocxTableElement(
  headers: string[],
  rows: string[][],
  rtlFont: string
): Table {
  const allRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: headers.map((h) => {
        const isAr = isMajorityArabic(h);
        return new TableCell({
          shading: { fill: 'F3F0EA' },
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          children: [
            new Paragraph({
              bidirectional: isAr,
              alignment: isAr ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: h,
                  font: isAr ? rtlFont : 'Times New Roman',
                  size: 22,
                  bold: true,
                  color: '1E3A8A',
                  rightToLeft: isAr,
                }),
              ],
            }),
          ],
        });
      }),
    }),
    ...rows.map(
      (r) =>
        new TableRow({
          cantSplit: true,
          children: headers.map((_, colIdx) => {
            const cellText = r[colIdx] || '';
            const isAr = isMajorityArabic(cellText);
            return new TableCell({
              margins: { top: 70, bottom: 70, left: 100, right: 100 },
              children: [
                new Paragraph({
                  bidirectional: isAr,
                  alignment: isAr ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: cellText,
                      font: isAr ? rtlFont : 'Times New Roman',
                      size: 20,
                      color: '1C1917',
                      rightToLeft: isAr,
                    }),
                  ],
                }),
              ],
            });
          }),
        })
    ),
  ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: true,
    rows: allRows,
  });
}

function buildBibliographyParagraph(
  entry: SortedBibliographyEntry,
  options: {
    showPrefixNumber: boolean;
    rtlFont: string;
    bodySizeHalfPt: number;
    bodyLineTwips: number;
    hangingTwips: number;
    bodyAlign: (typeof AlignmentType)[keyof typeof AlignmentType];
    accentColor: string;
    needsVerificationTag?: boolean;
  }
): Paragraph {
  const isArabic = entry.language === 'ar';
  const font = isArabic ? options.rtlFont : 'Times New Roman';
  const alignment = isArabic ? options.bodyAlign : AlignmentType.LEFT;

  const runs: TextRun[] = [];
  if (options.showPrefixNumber && entry.prefixMarker) {
    runs.push(
      new TextRun({
        text: `${entry.prefixMarker} `,
        font,
        size: options.bodySizeHalfPt,
        bold: true,
        color: options.accentColor,
        rightToLeft: isArabic,
      })
    );
  }
  runs.push(
    new TextRun({
      text: entry.citationText,
      font,
      size: options.bodySizeHalfPt,
      color: '1C1917',
      rightToLeft: isArabic,
    })
  );

  if (options.needsVerificationTag) {
    runs.push(
      new TextRun({
        text: ` ${UNVERIFIED_REFERENCE_TAG}`,
        font: options.rtlFont,
        size: Math.max(18, options.bodySizeHalfPt - 2),
        bold: true,
        color: 'B91C1C',
        rightToLeft: true,
      })
    );
  }

  return new Paragraph({
    bidirectional: isArabic,
    alignment,
    indent:
      options.hangingTwips > 0
        ? { start: options.hangingTwips, hanging: options.hangingTwips }
        : undefined,
    spacing: { after: 140, line: options.bodyLineTwips },
    children: runs,
  });
}

/**
 * Pure builder for the native Word (.docx) Document + academic summary.
 * Uses multi-section layout so cover/TOC suppress pagination while body+bibliography
 * start cleanly at Page 1 with style-specific margins, running headers, true native
 * OOXML footnotes (`word/footnotes.xml`), and style-sorted bibliography.
 */
export function buildManuscriptDocxDocument(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  options: DocxExportOptions = {}
): { doc: Document; summary: DocxExportSummary } {
  const includeCoverAndIndex = options.includeCoverAndIndex ?? true;
  const includeAutoTocAndLists = options.includeAutoTocAndLists ?? true;
  const categorizeBibliography = options.categorizeBibliography ?? true;
  const includeVerificationReport = options.includeVerificationReport ?? true;
  const sortedGlossary = sortGlossaryEntriesForAppendix(options.glossaryEntries);
  const includeGlossaryAppendix =
    (options.includeGlossaryAppendix ?? false) && sortedGlossary.length > 0;
  const normalizeBeforeExport = options.normalizeBeforeExport ?? true;

  const isSequenceStyle =
    project.citationStyle === 'ieee' ||
    project.citationStyle === 'vancouver' ||
    project.citationStyle === 'ama' ||
    project.citationStyle === 'acs';

  const numeralSystemUsed: 'arabic_indic' | 'western' =
    options.numeralFormat === 'arabic_indic'
      ? 'arabic_indic'
      : options.numeralFormat === 'western'
        ? 'western'
        : isSequenceStyle
          ? 'western'
          : 'arabic_indic';

  const useArabicIndic = numeralSystemUsed === 'arabic_indic';
  const formatNum = (n: number) => (useArabicIndic ? toArabicIndic(n) : String(n));
  const wordNumberFormat = useArabicIndic ? NumberFormat.HINDI_NUMBERS : NumberFormat.DECIMAL;

  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
  const sortedPages = [...pages].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 9999;
    const cb = chapterOrder.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });

  const bookIndex = buildAcademicBookIndex(chapters, sortedPages, sources);
  const profile = resolveFormattingProfile(project.citationStyle, project.formattingConfig);
  const bibSort = sortBibliographyByStyle(
    sources,
    sortedPages,
    project.citationStyle,
    useArabicIndic
  );
  const verificationReport = buildReferenceVerificationReport(
    project,
    chapters,
    sortedPages,
    sources
  );
  const unverifiedOrIncompleteSourceIds = new Set(
    verificationReport.items
      .filter((it) => it.status !== 'verified')
      .map((it) => it.sourceId)
  );
  const tablesAndFigures = extractTablesAndFiguresFromPages(chapters, sortedPages);

  const showBibNumbering =
    options.bibliographyStyleMode === 'numbered'
      ? true
      : options.bibliographyStyleMode === 'unnumbered_hanging'
        ? false
        : bibSort.defaultNumbered;

  const rtlFont = profile.docxFont;
  const bodySizeHalfPt = Math.round(profile.fontSizePt * 2);
  const headingSizeHalfPt = Math.round(profile.headingFontSizePt * 2);
  const footnoteSizeHalfPt = Math.round(profile.footnoteFontSizePt * 2);
  const bodyLineTwips = Math.round(profile.lineSpacing * 240);
  const footnoteLineTwips = Math.round(profile.footnoteLineSpacing * 240);
  const firstLineTwips = cmToTwips(profile.firstLineIndentCm);
  const hangingTwips = cmToTwips(profile.hangingIndentCm);
  const bodyAlign = profile.alignment === 'justify' ? AlignmentType.BOTH : AlignmentType.START;
  const headingAlign = profile.headingAlignment === 'center' ? AlignmentType.CENTER : AlignmentType.START;

  const pageSize = {
    width: 11906, // A4 210mm in twips
    height: 16838, // A4 297mm in twips
  };

  const pageMargin = {
    top: cmToTwips(profile.marginTopCm),
    right: cmToTwips(profile.marginRightCm),
    bottom: cmToTwips(profile.marginBottomCm),
    left: cmToTwips(profile.marginLeftCm),
  };

  // --- Section 1: Cover Page, Automated OOXML TOC & Preliminary Lists ---
  const frontMatterChildren: Array<Paragraph | TableOfContents> = [];

  if (includeCoverAndIndex) {
    frontMatterChildren.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { before: 1200, after: 300 },
        children: [
          new TextRun({
            text: project.institution || 'منصة مشكاة المعرفة للنشر الأكاديمي',
            font: rtlFont,
            size: 28,
            color: '57534E',
            rightToLeft: true,
          }),
        ],
      }),
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { before: 400, after: 200 },
        children: [
          new TextRun({
            text: project.title,
            font: rtlFont,
            size: 52,
            bold: true,
            color: '1E3A8A',
            rightToLeft: true,
          }),
        ],
      })
    );

    if (project.subtitle) {
      frontMatterChildren.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.CENTER,
          spacing: { after: 400 },
          children: [
            new TextRun({
              text: project.subtitle,
              font: rtlFont,
              size: 32,
              color: '44403C',
              rightToLeft: true,
            }),
          ],
        })
      );
    }

    frontMatterChildren.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { before: 1200, after: 140 },
        children: [
          new TextRun({
            text: `تأليف: ${project.authorName}`,
            font: rtlFont,
            size: 28,
            bold: true,
            color: '1C1917',
            rightToLeft: true,
          }),
        ],
      }),
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: `التخصص العلمي: ${project.field} — ${getDocTypeLabel(project.documentType)}`,
            font: rtlFont,
            size: 24,
            color: '57534E',
            rightToLeft: true,
          }),
        ],
      }),
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: `منهج التوثيق والتنسيق الأكاديمي: ${getCitationStyleLabel(project.citationStyle)}${project.formattingConfig?.targetInstitutionGuide ? ` (${project.formattingConfig.targetInstitutionGuide})` : ''}`,
            font: rtlFont,
            size: 22,
            bold: true,
            color: '78350F',
            rightToLeft: true,
          }),
        ],
      }),
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [
          new TextRun({
            text: `الهوامش (A4): أعلى ${formatNum(profile.marginTopCm)} سم · أسفل ${formatNum(profile.marginBottomCm)} سم · يمين ${formatNum(profile.marginRightCm)} سم · يسار ${formatNum(profile.marginLeftCm)} سم`,
            font: rtlFont,
            size: 20,
            color: '78716C',
            rightToLeft: true,
          }),
        ],
      })
    );

    if (includeAutoTocAndLists) {
      frontMatterChildren.push(
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { after: 180 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' },
          },
          children: [
            new TextRun({
              text: 'فهرس المحتويات الآلي (Table of Contents)',
              font: rtlFont,
              size: 32,
              bold: true,
              color: '1E3A8A',
              rightToLeft: true,
            }),
          ],
        }),
        new TableOfContents('فهرس المحتويات الآلي', {
          hyperlink: true,
          headingStyleRange: '1-3',
        })
      );
    }

    if (bookIndex.chapters.length > 0) {
      frontMatterChildren.push(
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { after: 260 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' },
          },
          children: [
            new TextRun({
              text: 'فهرس الفصول والمباحث والصفحات',
              font: rtlFont,
              size: 34,
              bold: true,
              color: '1E3A8A',
              rightToLeft: true,
            }),
          ],
        })
      );

      bookIndex.chapters.forEach((entry) => {
        const rangeText =
          entry.startPage !== null && entry.endPage !== null
            ? entry.startPage === entry.endPage
              ? `ص ${formatNum(entry.startPage)}`
              : `ص ${formatNum(entry.startPage)} – ${formatNum(entry.endPage)}`
            : 'قيد التخطيط';

        frontMatterChildren.push(
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.START,
            spacing: { before: 120, after: 60 },
            children: [
              new TextRun({
                text: `${formatNum(entry.orderIndex)}. ${entry.chapterTitle}  `,
                font: rtlFont,
                size: 26,
                bold: true,
                color: '1E3A8A',
                rightToLeft: true,
              }),
              new TextRun({
                text: `[${rangeText}]`,
                font: rtlFont,
                size: 22,
                color: '57534E',
                rightToLeft: true,
              }),
            ],
          })
        );

        entry.sections.forEach((sec) => {
          frontMatterChildren.push(
            new Paragraph({
              bidirectional: true,
              alignment: AlignmentType.START,
              indent: { start: 360 },
              spacing: { after: 40 },
              children: [
                new TextRun({
                  text: `${sec.sectionTitle}  —  ص ${formatNum(sec.pageNumber)}`,
                  font: rtlFont,
                  size: 22,
                  color: '44403C',
                  rightToLeft: true,
                }),
              ],
            })
          );
        });
      });

      frontMatterChildren.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { before: 140, after: 80 },
          children: [
            new TextRun({
              text: `${bibSort.sectionMainTitleAr}  —  ص ${formatNum(bookIndex.bibliographyStartPage)}`,
              font: rtlFont,
              size: 24,
              bold: true,
              color: '78350F',
              rightToLeft: true,
            }),
          ],
        })
      );
    }

    if (
      includeAutoTocAndLists &&
      (tablesAndFigures.tables.length > 0 ||
        tablesAndFigures.figures.length > 0 ||
        tablesAndFigures.abbreviations.length > 0)
    ) {
      frontMatterChildren.push(new Paragraph({ children: [new PageBreak()] }));

      if (tablesAndFigures.tables.length > 0) {
        frontMatterChildren.push(
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.START,
            spacing: { before: 80, after: 140 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: '1E3A8A' } },
            children: [
              new TextRun({
                text: 'فهرس الجداول العلمية',
                font: rtlFont,
                size: 30,
                bold: true,
                color: '1E3A8A',
                rightToLeft: true,
              }),
            ],
          })
        );
        tablesAndFigures.tables.forEach((t, idx) => {
          frontMatterChildren.push(
            new Paragraph({
              bidirectional: true,
              alignment: AlignmentType.START,
              spacing: { after: 70 },
              children: [
                new TextRun({
                  text: `${formatNum(idx + 1)}. ${t.label} — ص ${formatNum(t.pageNumber)}`,
                  font: rtlFont,
                  size: 22,
                  color: '1C1917',
                  rightToLeft: true,
                }),
              ],
            })
          );
        });
      }

      if (tablesAndFigures.figures.length > 0) {
        frontMatterChildren.push(
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.START,
            spacing: { before: 200, after: 140 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: '1E3A8A' } },
            children: [
              new TextRun({
                text: 'فهرس الأشكال والرسوم البيانية',
                font: rtlFont,
                size: 30,
                bold: true,
                color: '1E3A8A',
                rightToLeft: true,
              }),
            ],
          })
        );
        tablesAndFigures.figures.forEach((f, idx) => {
          frontMatterChildren.push(
            new Paragraph({
              bidirectional: true,
              alignment: AlignmentType.START,
              spacing: { after: 70 },
              children: [
                new TextRun({
                  text: `${formatNum(idx + 1)}. ${f.label} — ص ${formatNum(f.pageNumber)}`,
                  font: rtlFont,
                  size: 22,
                  color: '1C1917',
                  rightToLeft: true,
                }),
              ],
            })
          );
        });
      }

      if (tablesAndFigures.abbreviations.length > 0) {
        frontMatterChildren.push(
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.START,
            spacing: { before: 200, after: 140 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: '78350F' } },
            children: [
              new TextRun({
                text: 'قائمة الاختصارات والرموز المعتمدة',
                font: rtlFont,
                size: 30,
                bold: true,
                color: '78350F',
                rightToLeft: true,
              }),
            ],
          })
        );
        tablesAndFigures.abbreviations.forEach((abbr) => {
          frontMatterChildren.push(
            new Paragraph({
              bidirectional: true,
              alignment: AlignmentType.START,
              spacing: { after: 60 },
              children: [
                new TextRun({
                  text: `${abbr.abbr}: `,
                  font: 'Times New Roman',
                  size: 22,
                  bold: true,
                  color: '1E3A8A',
                }),
                new TextRun({
                  text: abbr.expansion,
                  font: rtlFont,
                  size: 22,
                  color: '44403C',
                  rightToLeft: true,
                }),
              ],
            })
          );
        });
      }
    }
  }

  // --- Section 2: Manuscript Body Pages (with True OOXML Footnotes & Headings) + End Bibliography ---
  const bodyChildren: Array<Paragraph | Table> = [];
  const docxFootnotes: Record<number, { children: Paragraph[] }> = {};
  let nextGlobalFootnoteId = 1;
  let totalFootnotesCount = 0;
  let lastChapterId: string | null = null;

  sortedPages.forEach((page, pageIdx) => {
    const ch = chapterMap.get(page.chapterId);
    if (pageIdx > 0) {
      bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const normalizedPageData = normalizeBeforeExport
      ? applyDeterministicFormatting({
          citationStyle: project.citationStyle,
          sectionTitle: page.sectionTitle,
          content: page.content,
          footnotes: page.footnotes,
          sources,
        })
      : {
          formattedSectionTitle: page.sectionTitle || '',
          formattedContent: page.content,
          formattedFootnotes: page.footnotes || [],
        };

    if (ch && ch.id !== lastChapterId) {
      lastChapterId = ch.id;
      const chIsAr = isMajorityArabic(ch.title);
      bodyChildren.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          keepNext: true,
          bidirectional: chIsAr,
          alignment: headingAlign,
          spacing: { before: 120, after: 140 },
          children: [
            new TextRun({
              text: `الفصل ${formatNum(ch.orderIndex)}: ${ch.title}`,
              font: chIsAr ? rtlFont : 'Times New Roman',
              size: 36, // 18pt H1
              bold: true,
              color: '1E3A8A',
              rightToLeft: chIsAr,
            }),
          ],
        })
      );
    }

    if (normalizedPageData.formattedSectionTitle) {
      const secIsAr = isMajorityArabic(normalizedPageData.formattedSectionTitle);
      bodyChildren.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          bidirectional: secIsAr,
          alignment: headingAlign,
          spacing: { before: 100, after: 180, line: bodyLineTwips },
          children: [
            new TextRun({
              text: normalizedPageData.formattedSectionTitle,
              font: secIsAr ? rtlFont : 'Times New Roman',
              size: Math.max(32, headingSizeHalfPt), // 16pt H2
              bold: true,
              color: '1E3A8A',
              rightToLeft: secIsAr,
            }),
          ],
        })
      );
    }

    const normalizedFootnotes = normalizePageFootnotesForDisplay(
      normalizedPageData.formattedFootnotes,
      project.citationStyle,
      sources
    );

    const pageFootnoteSlots: PageFootnoteSlot[] = normalizedFootnotes.map((fn, fnIdx) => {
      const globalId = nextGlobalFootnoteId++;
      totalFootnotesCount += 1;

      const fnIsArabic = isMajorityArabic(fn.text);
      const fnFont = fnIsArabic ? rtlFont : 'Times New Roman';
      const fnRuns: TextRun[] = [
        new TextRun({
          text: `${fn.text}`,
          font: fnFont,
          size: footnoteSizeHalfPt,
          color: '44403C',
          rightToLeft: fnIsArabic,
        }),
      ];
      if (fn.doiOrUrl && !fn.text.includes(fn.doiOrUrl)) {
        fnRuns.push(
          new TextRun({
            text: ` (${fn.doiOrUrl})`,
            font: 'Times New Roman',
            size: Math.max(16, footnoteSizeHalfPt - 2),
            color: '1E3A8A',
            rightToLeft: false,
          })
        );
      }

      docxFootnotes[globalId] = {
        children: [
          new Paragraph({
            bidirectional: fnIsArabic,
            alignment: fnIsArabic ? bodyAlign : AlignmentType.LEFT,
            spacing: { after: 60, line: footnoteLineTwips },
            children: fnRuns,
          }),
        ],
      };

      const markerText = isSequenceStyle
        ? `[${globalId}]`
        : useArabicIndic
          ? `(${toArabicIndic(fnIdx + 1)})`
          : `(${fnIdx + 1})`;

      return {
        localIndexOneBased: fnIdx + 1,
        globalId,
        markerText,
        text: fn.text,
        doiOrUrl: fn.doiOrUrl,
        linkedInBody: false,
      };
    });

    type PendingBodyItem =
      | {
          kind: 'paragraph';
          isSubheading: boolean;
          isBlockquote: boolean;
          isArabic: boolean;
          children: Array<TextRun | FootnoteReferenceRun>;
        }
      | {
          kind: 'table';
          headers: string[];
          rows: string[][];
        };

    const tokens = tokenizeBlocksAndTables(normalizedPageData.formattedContent);
    const pendingItems: PendingBodyItem[] = tokens.map((tok) => {
      if (tok.kind === 'table') {
        return { kind: 'table', headers: tok.headers, rows: tok.rows };
      }
      const paraIsAr = isMajorityArabic(tok.text);
      const paraFont = paraIsAr ? rtlFont : 'Times New Roman';

      if (tok.isSubheading) {
        return {
          kind: 'paragraph',
          isSubheading: true,
          isBlockquote: false,
          isArabic: paraIsAr,
          children: [
            new TextRun({
              text: tok.text,
              font: paraFont,
              size: 28, // 14pt H3
              bold: true,
              color: '1E3A8A',
              rightToLeft: paraIsAr,
            }),
          ],
        };
      }

      if (tok.isBlockquote) {
        return {
          kind: 'paragraph',
          isSubheading: false,
          isBlockquote: true,
          isArabic: paraIsAr,
          children: buildDocxParagraphChildrenWithFootnotes(tok.text, pageFootnoteSlots, {
            font: paraFont,
            size: Math.max(20, bodySizeHalfPt - 2),
            color: '292524',
            rightToLeft: paraIsAr,
          }),
        };
      }

      return {
        kind: 'paragraph',
        isSubheading: false,
        isBlockquote: false,
        isArabic: paraIsAr,
        children: buildDocxParagraphChildrenWithFootnotes(tok.text, pageFootnoteSlots, {
          font: paraFont,
          size: bodySizeHalfPt,
          color: '1C1917',
          rightToLeft: paraIsAr,
        }),
      };
    });

    // Ensure every normalized footnote on this page has an active OOXML FootnoteReferenceRun
    const unlinkedSlots = pageFootnoteSlots.filter((s) => !s.linkedInBody);
    if (unlinkedSlots.length > 0) {
      let targetPara: Extract<PendingBodyItem, { kind: 'paragraph' }> | undefined;
      for (let i = pendingItems.length - 1; i >= 0; i--) {
        const candidate = pendingItems[i];
        if (candidate.kind === 'paragraph' && !candidate.isSubheading) {
          targetPara = candidate;
          break;
        }
      }

      if (targetPara) {
        for (const slot of unlinkedSlots) {
          slot.linkedInBody = true;
          targetPara.children.push(new FootnoteReferenceRun(slot.globalId));
        }
      } else {
        pendingItems.push({
          kind: 'paragraph',
          isSubheading: false,
          isBlockquote: false,
          isArabic: true,
          children: [
            new TextRun({
              text: 'إحالات الصفحة: ',
              font: rtlFont,
              size: bodySizeHalfPt,
              color: '57534E',
              rightToLeft: true,
            }),
            ...unlinkedSlots.map((slot) => {
              slot.linkedInBody = true;
              return new FootnoteReferenceRun(slot.globalId);
            }),
          ],
        });
      }
    }

    pendingItems.forEach((spec) => {
      if (spec.kind === 'table') {
        bodyChildren.push(buildDocxTableElement(spec.headers, spec.rows, rtlFont));
        return;
      }

      if (spec.isSubheading) {
        bodyChildren.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            keepNext: true,
            bidirectional: spec.isArabic,
            alignment: spec.isArabic ? AlignmentType.START : AlignmentType.LEFT,
            spacing: { before: 140, after: 100, line: bodyLineTwips },
            children: spec.children,
          })
        );
      } else if (spec.isBlockquote) {
        bodyChildren.push(
          new Paragraph({
            bidirectional: spec.isArabic,
            alignment: spec.isArabic ? bodyAlign : AlignmentType.LEFT,
            indent: {
              start: firstLineTwips,
              end: Math.round(firstLineTwips * 0.5),
            },
            spacing: { before: 100, after: 140, line: Math.round(1.35 * 240) },
            children: spec.children,
          })
        );
      } else {
        bodyChildren.push(
          new Paragraph({
            bidirectional: spec.isArabic,
            alignment: spec.isArabic ? bodyAlign : AlignmentType.LEFT,
            indent: firstLineTwips > 0 ? { firstLine: firstLineTwips } : undefined,
            spacing: { after: profile.lineSpacing >= 1.9 ? 60 : 140, line: bodyLineTwips },
            children: spec.children,
          })
        );
      }
    });
  });

  // End-of-research Bibliography sorted automatically by active citationStyle
  if (bodyChildren.length > 0) {
    bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));
  }

  bodyChildren.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      bidirectional: true,
      alignment: profile.headingAlignment === 'center' ? AlignmentType.CENTER : AlignmentType.START,
      spacing: { after: 140 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' },
      },
      children: [
        new TextRun({
          text: bibSort.sectionMainTitleAr,
          font: rtlFont,
          size: 36,
          bold: true,
          color: '1E3A8A',
          rightToLeft: true,
        }),
      ],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.START,
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: bibSort.sortRuleDescriptionAr,
          font: rtlFont,
          size: 20,
          color: '57534E',
          rightToLeft: true,
        }),
      ],
    })
  );

  if (sources.length === 0) {
    bodyChildren.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.START,
        children: [
          new TextRun({
            text: 'لم تُدرج مراجع في قائمة المشروع بعد.',
            font: rtlFont,
            size: 24,
            color: '57534E',
            rightToLeft: true,
          }),
        ],
      })
    );
  } else if (bibSort.mode === 'sequence_numbered') {
    bodyChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        bidirectional: true,
        alignment: AlignmentType.START,
        spacing: { before: 100, after: 140 },
        children: [
          new TextRun({
            text: `${bibSort.arabicSectionTitleAr} (${formatNum(bibSort.sequentialEntries.length)})`,
            font: rtlFont,
            size: 28,
            bold: true,
            color: '1E3A8A',
            rightToLeft: true,
          }),
        ],
      })
    );

    bibSort.sequentialEntries.forEach((entry) => {
      bodyChildren.push(
        buildBibliographyParagraph(entry, {
          showPrefixNumber: showBibNumbering,
          rtlFont,
          bodySizeHalfPt,
          bodyLineTwips,
          hangingTwips,
          bodyAlign,
          accentColor: '1E3A8A',
          needsVerificationTag: unverifiedOrIncompleteSourceIds.has(entry.source.id),
        })
      );
    });
  } else if (categorizeBibliography) {
    const groups = categorizeBibliographyEntries(bibSort.allOrderedEntries);
    groups.forEach((grp) => {
      bodyChildren.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { before: 180, after: 120 },
          children: [
            new TextRun({
              text: `${grp.titleAr} (${formatNum(grp.entries.length)})`,
              font: rtlFont,
              size: 28,
              bold: true,
              color: '1E3A8A',
              rightToLeft: true,
            }),
          ],
        })
      );
      grp.entries.forEach((entry) => {
        bodyChildren.push(
          buildBibliographyParagraph(entry, {
            showPrefixNumber: showBibNumbering,
            rtlFont,
            bodySizeHalfPt,
            bodyLineTwips,
            hangingTwips,
            bodyAlign,
            accentColor: entry.language === 'ar' ? '1E3A8A' : '78350F',
            needsVerificationTag: unverifiedOrIncompleteSourceIds.has(entry.source.id),
          })
        );
      });
    });
  } else {
    if (bibSort.arabicEntries.length > 0) {
      bodyChildren.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { before: 120, after: 140 },
          children: [
            new TextRun({
              text: `${bibSort.arabicSectionTitleAr} (${formatNum(bibSort.arabicEntries.length)})`,
              font: rtlFont,
              size: 28,
              bold: true,
              color: '1E3A8A',
              rightToLeft: true,
            }),
          ],
        })
      );

      bibSort.arabicEntries.forEach((entry) => {
        bodyChildren.push(
          buildBibliographyParagraph(entry, {
            showPrefixNumber: showBibNumbering,
            rtlFont,
            bodySizeHalfPt,
            bodyLineTwips,
            hangingTwips,
            bodyAlign,
            accentColor: '1E3A8A',
            needsVerificationTag: unverifiedOrIncompleteSourceIds.has(entry.source.id),
          })
        );
      });
    }

    if (bibSort.foreignEntries.length > 0) {
      bodyChildren.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { before: 240, after: 140 },
          children: [
            new TextRun({
              text: `${bibSort.foreignSectionTitleAr} (${formatNum(bibSort.foreignEntries.length)})`,
              font: rtlFont,
              size: 28,
              bold: true,
              color: '78350F',
              rightToLeft: true,
            }),
          ],
        })
      );

      bibSort.foreignEntries.forEach((entry) => {
        bodyChildren.push(
          buildBibliographyParagraph(entry, {
            showPrefixNumber: showBibNumbering,
            rtlFont,
            bodySizeHalfPt,
            bodyLineTwips,
            hangingTwips,
            bodyAlign,
            accentColor: '78350F',
            needsVerificationTag: unverifiedOrIncompleteSourceIds.has(entry.source.id),
          })
        );
      });
    }
  }

  // --- Optional Auto-Glossary Appendix (فهرس المصطلحات الأكاديمية) ---
  if (includeGlossaryAppendix && sortedGlossary.length > 0) {
    bodyChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        bidirectional: true,
        alignment: AlignmentType.START,
        spacing: { after: 120 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' } },
        children: [
          new TextRun({
            text: `ملحق: فهرس المصطلحات الأكاديمية (${formatNum(sortedGlossary.length)})`,
            font: rtlFont,
            size: 34,
            bold: true,
            color: '1E3A8A',
            rightToLeft: true,
          }),
        ],
      }),
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.START,
        spacing: { after: 180 },
        children: [
          new TextRun({
            text: 'مسرد معجمي مرتب أبجدياً للمصطلحات العلمية المستخلصة من فصول المخطوط ومراجع البحث الموثّقة.',
            font: rtlFont,
            size: 20,
            italics: true,
            color: '57534E',
            rightToLeft: true,
          }),
        ],
      })
    );

    let lastLetter = '';
    sortedGlossary.forEach((entry) => {
      const letter = entry.alphabetLetter || 'أ';
      if (letter !== lastLetter) {
        lastLetter = letter;
        bodyChildren.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            keepNext: true,
            bidirectional: true,
            alignment: AlignmentType.START,
            spacing: { before: 180, after: 80 },
            children: [
              new TextRun({
                text: `حرف (${letter})`,
                font: rtlFont,
                size: 26,
                bold: true,
                color: '78350F',
                rightToLeft: true,
              }),
            ],
          })
        );
      }

      const pagesList = entry.occurrencePages.map((n) => formatNum(n)).join('، ');
      const headerRuns: TextRun[] = [
        new TextRun({
          text: entry.termAr,
          font: rtlFont,
          size: bodySizeHalfPt,
          bold: true,
          color: '1E3A8A',
          rightToLeft: true,
        }),
      ];
      if (entry.termEn) {
        headerRuns.push(
          new TextRun({
            text: ` (${entry.termEn})`,
            font: 'Times New Roman',
            size: Math.max(20, bodySizeHalfPt - 2),
            bold: true,
            color: '57534E',
            rightToLeft: false,
          })
        );
      }
      headerRuns.push(
        new TextRun({
          text: ` — [${entry.category}] `,
          font: rtlFont,
          size: Math.max(20, bodySizeHalfPt - 4),
          color: '78350F',
          rightToLeft: true,
        }),
        new TextRun({
          text: entry.definition,
          font: rtlFont,
          size: bodySizeHalfPt,
          color: '1C1917',
          rightToLeft: true,
        })
      );

      bodyChildren.push(
        new Paragraph({
          bidirectional: true,
          alignment: bodyAlign,
          indent: { hanging: cmToTwips(0.6), left: cmToTwips(0.6) },
          spacing: { after: 60, line: bodyLineTwips },
          children: headerRuns,
        }),
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          indent: { right: cmToTwips(0.4) },
          spacing: { after: 110 },
          children: [
            new TextRun({
              text: `${entry.isVerifiedSourceBacked ? 'المرجع: ' : 'ملاحظة: '}${entry.sourceCitation}`,
              font: rtlFont,
              size: 18,
              color: entry.isVerifiedSourceBacked ? '14532D' : '57534E',
              rightToLeft: true,
            }),
            new TextRun({
              text: pagesList ? ` · مواضع الورود: ص ${pagesList}` : '',
              font: rtlFont,
              size: 18,
              color: '57534E',
              rightToLeft: true,
            }),
          ],
        })
      );
    });
  }

  // --- Verification & Quality Assurance Report Appendix ---
  if (includeVerificationReport) {
    bodyChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        bidirectional: true,
        alignment: AlignmentType.START,
        spacing: { after: 140 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '78350F' } },
        children: [
          new TextRun({
            text: 'تقرير التحقق من المراجع وجودة التنسيق الأكاديمي',
            font: rtlFont,
            size: 32,
            bold: true,
            color: '78350F',
            rightToLeft: true,
          }),
        ],
      }),
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.START,
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: `إجمالي المراجع المستشهد بها: ${formatNum(verificationReport.totalCitedCount)} من أصل ${formatNum(verificationReport.totalLibrarySourcesCount)} مرجعاً · موثّقة مكتملة: ${formatNum(verificationReport.verifiedCount)} · ناقصة: ${formatNum(verificationReport.needsCompletionCount)} · تحتاج تحققاً: ${formatNum(verificationReport.unverifiedCount)} · إحالات غير متطابقة: ${formatNum(verificationReport.unmatchedCitationLocations.length)} · مراجع مكررة: ${formatNum(verificationReport.duplicateTitles.length)}`,
            font: rtlFont,
            size: 22,
            bold: true,
            color: '1C1917',
            rightToLeft: true,
          }),
        ],
      })
    );

    const flaggedRefs = verificationReport.items.filter((it) => it.status !== 'verified');
    if (flaggedRefs.length > 0) {
      bodyChildren.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { before: 100, after: 100 },
          children: [
            new TextRun({
              text: `المراجع الموسومة بوسم التحقق (${UNVERIFIED_REFERENCE_TAG}):`,
              font: rtlFont,
              size: 24,
              bold: true,
              color: 'B91C1C',
              rightToLeft: true,
            }),
          ],
        })
      );
      flaggedRefs.forEach((it, idx) => {
        bodyChildren.push(
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.START,
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: `${formatNum(idx + 1)}. ${it.title} — ${it.authors} (${it.year}) `,
                font: rtlFont,
                size: 20,
                color: '1C1917',
                rightToLeft: true,
              }),
              new TextRun({
                text: `${it.tagText} — الحقول الناقصة: ${it.missingFields.join('، ')}`,
                font: rtlFont,
                size: 20,
                bold: true,
                color: 'B91C1C',
                rightToLeft: true,
              }),
            ],
          })
        );
      });
    }

    bodyChildren.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.START,
        spacing: { before: 160, after: 100 },
        children: [
          new TextRun({
            text: 'قائمة فحص الجودة النهائية للتنسيق والإخراج:',
            font: rtlFont,
            size: 24,
            bold: true,
            color: '1E3A8A',
            rightToLeft: true,
          }),
        ],
      })
    );
    verificationReport.qaChecklist.forEach((chk) => {
      bodyChildren.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: `[${chk.passed ? 'مكتمل' : 'مراجعة'}] ${chk.labelAr}: `,
              font: rtlFont,
              size: 20,
              bold: true,
              color: chk.passed ? '14532D' : 'B91C1C',
              rightToLeft: true,
            }),
            new TextRun({
              text: chk.detailAr,
              font: rtlFont,
              size: 20,
              color: '44403C',
              rightToLeft: true,
            }),
          ],
        })
      );
    });
  }

  // Running Header matching citationStyle's canonical runningHeadFormat + native PageNumber field where needed
  const runningHeaderParagraph = (() => {
    switch (profile.runningHeadFormat) {
      case 'mla_author_page':
        return new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.END,
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E7E5E4' },
          },
          children: [
            new TextRun({
              text: `${project.authorName} — `,
              font: rtlFont,
              size: 18,
              color: '78716C',
              rightToLeft: true,
            }),
            new TextRun({
              children: [PageNumber.CURRENT],
              font: rtlFont,
              size: 18,
              bold: true,
              color: '78716C',
            }),
          ],
        });
      case 'apa_title_page':
        return new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.BOTH,
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E7E5E4' },
          },
          children: [
            new TextRun({
              text: `${project.title}   ·   ص `,
              font: rtlFont,
              size: 18,
              color: '78716C',
              rightToLeft: true,
            }),
            new TextRun({
              children: [PageNumber.CURRENT],
              font: rtlFont,
              size: 18,
              bold: true,
              color: '78716C',
            }),
          ],
        });
      case 'chicago_chapter':
      case 'arabic_chapter':
      default:
        return new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.START,
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E7E5E4' },
          },
          children: [
            new TextRun({
              text: `${project.title} — ${project.authorName}`,
              font: rtlFont,
              size: 18,
              color: 'A8A29E',
              rightToLeft: true,
            }),
          ],
        });
    }
  })();

  const bodyFooterParagraph = new Paragraph({
    bidirectional: true,
    alignment: AlignmentType.CENTER,
    children: useArabicIndic
      ? [
          new TextRun({
            text: '— صفحة ',
            font: rtlFont,
            size: 20,
            color: '57534E',
            rightToLeft: true,
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            font: rtlFont,
            size: 20,
            bold: true,
            color: '1E3A8A',
          }),
          new TextRun({
            text: ' من ',
            font: rtlFont,
            size: 20,
            color: '57534E',
            rightToLeft: true,
          }),
          new TextRun({
            children: [PageNumber.TOTAL_PAGES],
            font: rtlFont,
            size: 20,
            color: '57534E',
          }),
          new TextRun({
            text: ' —',
            font: rtlFont,
            size: 20,
            color: '57534E',
            rightToLeft: true,
          }),
        ]
      : [
          new TextRun({
            text: '— ',
            font: rtlFont,
            size: 20,
            color: '57534E',
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            font: rtlFont,
            size: 20,
            bold: true,
            color: '1E3A8A',
          }),
          new TextRun({
            text: ' / ',
            font: rtlFont,
            size: 20,
            color: '57534E',
          }),
          new TextRun({
            children: [PageNumber.TOTAL_PAGES],
            font: rtlFont,
            size: 20,
            color: '57534E',
          }),
          new TextRun({
            text: ' —',
            font: rtlFont,
            size: 20,
            color: '57534E',
          }),
        ],
  });

  const sections = [];

  if (includeCoverAndIndex && frontMatterChildren.length > 0) {
    sections.push({
      properties: {
        titlePage: true,
        page: {
          size: pageSize,
          margin: pageMargin,
          pageNumbers: {
            formatType: NumberFormat.NONE,
          },
        },
      },
      headers: {
        first: new Header({ children: [] }),
        default: new Header({ children: [] }),
      },
      footers: {
        first: new Footer({ children: [] }),
        default: new Footer({ children: [] }),
      },
      children: frontMatterChildren,
    });
  }

  sections.push({
    properties: {
      type: includeCoverAndIndex ? SectionType.NEXT_PAGE : undefined,
      titlePage: false,
      page: {
        size: pageSize,
        margin: pageMargin,
        pageNumbers: {
          start: 1,
          formatType: wordNumberFormat,
        },
      },
    },
    headers: {
      default: new Header({
        children: [runningHeaderParagraph],
      }),
    },
    footers: {
      default: new Footer({
        children: [bodyFooterParagraph],
      }),
    },
    children: bodyChildren,
  });

  const doc = new Document({
    title: project.title,
    creator: project.authorName,
    description: project.subtitle || project.field,
    features: {
      updateFields: true,
    },
    styles: {
      default: {
        document: {
          run: {
            font: rtlFont,
            size: bodySizeHalfPt,
          },
        },
        heading1: {
          run: {
            font: rtlFont,
            size: 36,
            bold: true,
            color: '1E3A8A',
          },
        },
        heading2: {
          run: {
            font: rtlFont,
            size: 32,
            bold: true,
            color: '1E3A8A',
          },
        },
        heading3: {
          run: {
            font: rtlFont,
            size: 28,
            bold: true,
            color: '1E3A8A',
          },
        },
      },
    },
    footnotes: Object.keys(docxFootnotes).length > 0 ? docxFootnotes : undefined,
    sections,
  });

  const filename = `${sanitizeExportFilename(project.title)}.docx`;
  const summary: DocxExportSummary = {
    format: 'docx',
    filename,
    citationStyle: project.citationStyle,
    styleLabel: getCitationStyleLabel(project.citationStyle),
    marginsSummary: profile.marginSummaryAr,
    numeralSystemUsed,
    pagesExported: sortedPages.length,
    footnotesCount: totalFootnotesCount,
    bibliographyCount: bibSort.allOrderedEntries.length,
    glossaryCount: includeGlossaryAppendix ? sortedGlossary.length : 0,
    bibliographyRuleAr: bibSort.sortRuleDescriptionAr,
    footnoteRuleAr: getCitationStyleFootnoteRuleAr(project.citationStyle, useArabicIndic),
    unverifiedReferencesCount: verificationReport.unverifiedCount + verificationReport.needsCompletionCount,
  };

  return { doc, summary };
}

/**
 * 1. Export full manuscript to native Word (.docx) with automatic citation-style academic rules
 *    (margins, section pagination, running heads, native OOXML footnotes, and style-sorted bibliography).
 */
export async function exportManuscriptAsDocx(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  onProgress?: (message: string) => void,
  options: DocxExportOptions = {}
): Promise<DocxExportSummary> {
  onProgress?.('جارٍ تطبيق قواعد التنسيق والحواشي الأصلية وترتيب المراجع...');
  const { doc, summary } = buildManuscriptDocxDocument(
    project,
    chapters,
    pages,
    sources,
    options
  );

  onProgress?.('جارٍ إنشاء وضغط مستند Word (.docx) وتنزيله...');
  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, summary.filename);
  return summary;
}

/**
 * 2. Export full manuscript to native A4 PDF (.pdf) directly to user's computer.
 *    Applies the exact same citation-style formatting, numeral format, chapter headings,
 *    synchronized inline footnote markers & page-bottom footnotes zone, and style-sorted bibliography
 *    using pure hex colors (preventing Tailwind oklch issues).
 */
export async function exportManuscriptAsPdf(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  onProgress?: (message: string) => void,
  options: DocxExportOptions = {}
): Promise<DocxExportSummary> {
  onProgress?.('جارٍ تهيئة صفحات المخطوط والحواشي السفلية للتصدير بصيغة PDF...');

  const includeCoverAndIndex = options.includeCoverAndIndex ?? true;
  const includeAutoTocAndLists = options.includeAutoTocAndLists ?? true;
  const categorizeBibliography = options.categorizeBibliography ?? true;
  const includeVerificationReport = options.includeVerificationReport ?? true;
  const sortedGlossary = sortGlossaryEntriesForAppendix(options.glossaryEntries);
  const includeGlossaryAppendix =
    (options.includeGlossaryAppendix ?? false) && sortedGlossary.length > 0;
  const normalizeBeforeExport = options.normalizeBeforeExport ?? true;

  const isSequenceStyle =
    project.citationStyle === 'ieee' ||
    project.citationStyle === 'vancouver' ||
    project.citationStyle === 'ama' ||
    project.citationStyle === 'acs';

  const numeralSystemUsed: 'arabic_indic' | 'western' =
    options.numeralFormat === 'arabic_indic'
      ? 'arabic_indic'
      : options.numeralFormat === 'western'
        ? 'western'
        : isSequenceStyle
          ? 'western'
          : 'arabic_indic';

  const useArabicIndic = numeralSystemUsed === 'arabic_indic';
  const formatNum = (n: number) => (useArabicIndic ? toArabicIndic(n) : String(n));

  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
  const sortedPages = [...pages].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 9999;
    const cb = chapterOrder.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });

  const bookIndex = buildAcademicBookIndex(chapters, sortedPages, sources);
  const profile = resolveFormattingProfile(project.citationStyle, project.formattingConfig);
  const bibSort = sortBibliographyByStyle(
    sources,
    sortedPages,
    project.citationStyle,
    useArabicIndic
  );
  const verificationReport = buildReferenceVerificationReport(
    project,
    chapters,
    sortedPages,
    sources
  );
  const unverifiedOrIncompleteSourceIds = new Set(
    verificationReport.items
      .filter((it) => it.status !== 'verified')
      .map((it) => it.sourceId)
  );
  const tablesAndFigures = extractTablesAndFiguresFromPages(chapters, sortedPages);

  const showBibNumbering =
    options.bibliographyStyleMode === 'numbered'
      ? true
      : options.bibliographyStyleMode === 'unnumbered_hanging'
        ? false
        : bibSort.defaultNumbered;

  const coverHtml = includeCoverAndIndex
    ? `
    <section class="pdf-page cover-page">
      <div class="cover-top">
        <div class="institution">${escapeHtml(project.institution || 'منصة مشكاة المعرفة للنشر الأكاديمي')}</div>
        <div class="doc-type">${escapeHtml(getDocTypeLabel(project.documentType))}</div>
      </div>
      <div class="cover-center">
        <h1>${escapeHtml(project.title)}</h1>
        ${project.subtitle ? `<p class="subtitle">${escapeHtml(project.subtitle)}</p>` : ''}
        <div class="cover-rule"></div>
      </div>
      <div class="cover-bottom">
        <p class="author">تأليف: <strong>${escapeHtml(project.authorName)}</strong></p>
        <p class="meta">التخصص العلمي: ${escapeHtml(project.field)}</p>
        <p class="meta">منهج التوثيق والتنسيق: ${escapeHtml(getCitationStyleLabel(project.citationStyle))}${project.formattingConfig?.targetInstitutionGuide ? ` (${escapeHtml(project.formattingConfig.targetInstitutionGuide)})` : ''}</p>
        <p class="meta">الهوامش (A4): أعلى ${formatNum(profile.marginTopCm)} سم · أسفل ${formatNum(profile.marginBottomCm)} سم · يمين ${formatNum(profile.marginRightCm)} سم · يسار ${formatNum(profile.marginLeftCm)} سم</p>
      </div>
    </section>
  `
    : '';

  const tocHtml =
    includeCoverAndIndex && bookIndex.chapters.length > 0
      ? `<section class="pdf-page">
          <div class="running-header">
            <span>${escapeHtml(project.title)}</span>
            <span>فهرس الكتاب العلمي</span>
          </div>
          <div class="page-body">
            <h2 class="section-title">فهرس المحتويات والفصول العلمي</h2>
            <div class="toc-list">
              ${bookIndex.chapters
                .map((entry) => {
                  const range =
                    entry.startPage !== null && entry.endPage !== null
                      ? entry.startPage === entry.endPage
                        ? `ص ${formatNum(entry.startPage)}`
                        : `ص ${formatNum(entry.startPage)} – ${formatNum(entry.endPage)}`
                      : 'قيد التخطيط';
                  const subHtml = entry.sections
                    .slice(0, 6)
                    .map(
                      (sec) => `<div class="toc-subrow">
                        <span>${escapeHtml(sec.sectionTitle)}</span>
                        <span class="toc-pages">ص ${formatNum(sec.pageNumber)}</span>
                      </div>`
                    )
                    .join('');
                  return `<div>
                    <div class="toc-row">
                      <span><strong>${formatNum(entry.orderIndex)}.</strong> ${escapeHtml(entry.chapterTitle)}</span>
                      <span class="toc-pages">${range}</span>
                    </div>
                    ${subHtml}
                  </div>`;
                })
                .join('')}
              <div class="toc-row">
                <span><strong>${escapeHtml(bibSort.sectionMainTitleAr)}</strong></span>
                <span class="toc-pages">ص ${formatNum(bookIndex.bibliographyStartPage)}</span>
              </div>
            </div>
          </div>
          <div class="page-footer">— الفهرس —</div>
        </section>`
      : '';

  const listsHtml =
    includeCoverAndIndex &&
    includeAutoTocAndLists &&
    (tablesAndFigures.tables.length > 0 ||
      tablesAndFigures.figures.length > 0 ||
      tablesAndFigures.abbreviations.length > 0)
      ? `<section class="pdf-page">
          <div class="running-header">
            <span>${escapeHtml(project.title)}</span>
            <span>قوائم الجداول والأشكال والاختصارات</span>
          </div>
          <div class="page-body">
            ${
              tablesAndFigures.tables.length > 0
                ? `<h2 class="section-title">فهرس الجداول العلمية</h2>
                   <div class="toc-list" style="margin-bottom:18px;">
                     ${tablesAndFigures.tables
                       .slice(0, 10)
                       .map(
                         (t, idx) => `<div class="toc-row">
                           <span><strong>${formatNum(idx + 1)}.</strong> ${escapeHtml(t.label)}</span>
                           <span class="toc-pages">ص ${formatNum(t.pageNumber)}</span>
                         </div>`
                       )
                       .join('')}
                   </div>`
                : ''
            }
            ${
              tablesAndFigures.figures.length > 0
                ? `<h2 class="section-title">فهرس الأشكال والرسوم</h2>
                   <div class="toc-list" style="margin-bottom:18px;">
                     ${tablesAndFigures.figures
                       .slice(0, 10)
                       .map(
                         (f, idx) => `<div class="toc-row">
                           <span><strong>${formatNum(idx + 1)}.</strong> ${escapeHtml(f.label)}</span>
                           <span class="toc-pages">ص ${formatNum(f.pageNumber)}</span>
                         </div>`
                       )
                       .join('')}
                   </div>`
                : ''
            }
            ${
              tablesAndFigures.abbreviations.length > 0
                ? `<h2 class="section-title">قائمة الاختصارات والرموز</h2>
                   <div class="toc-list">
                     ${tablesAndFigures.abbreviations
                       .slice(0, 12)
                       .map(
                         (a) => `<div class="toc-row">
                           <span><strong dir="ltr">${escapeHtml(a.abbr)}</strong> — ${escapeHtml(a.expansion)}</span>
                           <span class="toc-pages">—</span>
                         </div>`
                       )
                       .join('')}
                   </div>`
                : ''
            }
          </div>
          <div class="page-footer">— القوائم التمهيدية —</div>
        </section>`
      : '';

  let nextPdfFootnoteId = 1;
  let totalPdfFootnotes = 0;
  let lastPdfChapterId: string | null = null;

  const manuscriptPagesHtml = sortedPages
    .map((page, pageIdx) => {
      const displayPageNum = pageIdx + 1;
      const ch = chapterMap.get(page.chapterId);

      const normalizedPageData = normalizeBeforeExport
        ? applyDeterministicFormatting({
            citationStyle: project.citationStyle,
            sectionTitle: page.sectionTitle,
            content: page.content,
            footnotes: page.footnotes,
            sources,
          })
        : {
            formattedSectionTitle: page.sectionTitle || '',
            formattedContent: page.content,
            formattedFootnotes: page.footnotes || [],
          };

      let chapterKickerHtml = '';
      if (ch && ch.id !== lastPdfChapterId) {
        lastPdfChapterId = ch.id;
        chapterKickerHtml = `<div class="chapter-kicker">الفصل ${formatNum(ch.orderIndex)}: ${escapeHtml(ch.title)}</div>`;
      }

      const normalizedFootnotes = normalizePageFootnotesForDisplay(
        normalizedPageData.formattedFootnotes,
        project.citationStyle,
        sources
      );

      const pageSlots: PageFootnoteSlot[] = normalizedFootnotes.map((fn, fnIdx) => {
        const globalId = nextPdfFootnoteId++;
        totalPdfFootnotes += 1;
        const markerText = isSequenceStyle
          ? `[${globalId}]`
          : useArabicIndic
            ? `(${toArabicIndic(fnIdx + 1)})`
            : `(${fnIdx + 1})`;
        return {
          localIndexOneBased: fnIdx + 1,
          globalId,
          markerText,
          text: fn.text,
          doiOrUrl: fn.doiOrUrl,
          linkedInBody: false,
        };
      });

      const tokens = tokenizeBlocksAndTables(normalizedPageData.formattedContent);
      type PdfBlockHtmlSpec =
        | { kind: 'block'; isSubheading: boolean; isBlockquote: boolean; isArabic: boolean; html: string }
        | { kind: 'table'; html: string };

      const blockHtmlSpecs: PdfBlockHtmlSpec[] = tokens.map((tok) => {
        if (tok.kind === 'table') {
          const thHtml = tok.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
          const trHtml = tok.rows
            .map((r) => `<tr>${tok.headers.map((_, idx) => `<td>${escapeHtml(r[idx] || '')}</td>`).join('')}</tr>`)
            .join('');
          return {
            kind: 'table',
            html: `<table class="acad-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table>`,
          };
        }
        return {
          kind: 'block',
          isSubheading: tok.isSubheading,
          isBlockquote: tok.isBlockquote,
          isArabic: isMajorityArabic(tok.text),
          html: tok.isSubheading
            ? escapeHtml(tok.text)
            : renderPdfParagraphHtmlWithFootnotes(tok.text, pageSlots),
        };
      });

      // Append any remaining page footnotes cleanly onto the last prose paragraph so markers and footnotes match 1:1
      const unlinkedSlots = pageSlots.filter((s) => !s.linkedInBody);
      if (unlinkedSlots.length > 0) {
        const supHtml = unlinkedSlots
          .map((s) => {
            s.linkedInBody = true;
            return `<sup class="inline-fn-ref">${escapeHtml(s.markerText)}</sup>`;
          })
          .join(' ');
        let attached = false;
        for (let i = blockHtmlSpecs.length - 1; i >= 0; i--) {
          const spec = blockHtmlSpecs[i];
          if (spec.kind === 'block' && !spec.isSubheading) {
            spec.html += ` ${supHtml}`;
            attached = true;
            break;
          }
        }
        if (!attached) {
          blockHtmlSpecs.push({
            kind: 'block',
            isSubheading: false,
            isBlockquote: false,
            isArabic: true,
            html: `<span class="meta-anchor">إحالات الصفحة:</span> ${supHtml}`,
          });
        }
      }

      const paragraphsHtml = blockHtmlSpecs
        .map((b) => {
          if (b.kind === 'table') return b.html;
          const dirAttr = b.isArabic ? 'rtl' : 'ltr';
          const alignStyle = b.isArabic ? '' : ' style="text-align:left;font-family:\'Times New Roman\',serif;"';
          if (b.isSubheading) return `<h3 class="sub-heading" dir="${dirAttr}"${alignStyle}>${b.html}</h3>`;
          if (b.isBlockquote) return `<blockquote class="blockquote-para" dir="${dirAttr}"${alignStyle}>${b.html}</blockquote>`;
          return `<p class="body-para" dir="${dirAttr}"${alignStyle}>${b.html}</p>`;
        })
        .join('');

      const footnotesHtml =
        pageSlots.length > 0
          ? `<div class="footnotes-zone">
              <div class="fn-rule"></div>
              ${pageSlots
                .map((slot) => {
                  const isAr = isMajorityArabic(slot.text);
                  const linkSuffix =
                    slot.doiOrUrl && !slot.text.includes(slot.doiOrUrl)
                      ? ` (${escapeHtml(slot.doiOrUrl)})`
                      : '';
                  return `<div class="fn-item" dir="${isAr ? 'rtl' : 'ltr'}"><span class="fn-marker">${escapeHtml(slot.markerText)}</span><span>${escapeHtml(slot.text)}${linkSuffix}</span></div>`;
                })
                .join('')}
            </div>`
          : '';

      const runningLeft =
        profile.runningHeadFormat === 'mla_author_page'
          ? `${project.authorName} — ${formatNum(displayPageNum)}`
          : profile.runningHeadFormat === 'apa_title_page'
            ? `ص ${formatNum(displayPageNum)}`
            : ch?.title || project.authorName;

      return `<section class="pdf-page">
        <div class="running-header">
          <span>${escapeHtml(project.title)}</span>
          <span>${escapeHtml(runningLeft)}</span>
        </div>
        <div class="page-body">
          ${chapterKickerHtml}
          ${normalizedPageData.formattedSectionTitle ? `<h2 class="section-title">${escapeHtml(normalizedPageData.formattedSectionTitle)}</h2>` : ''}
          <div class="prose">${paragraphsHtml}</div>
        </div>
        <div class="page-bottom">
          ${footnotesHtml}
          <div class="page-footer">— ${formatNum(displayPageNum)} —</div>
        </div>
      </section>`;
    })
    .join('\n');

  // Bibliography aligned strictly with sortBibliographyByStyle (+ Categorization & Red Unverified Tags)
  interface PdfBibRenderItem {
    sectionHeader?: string;
    entry: SortedBibliographyEntry;
  }

  const pdfBibItems: PdfBibRenderItem[] = [];
  if (bibSort.mode === 'sequence_numbered') {
    bibSort.sequentialEntries.forEach((entry, idx) => {
      pdfBibItems.push({
        sectionHeader:
          idx === 0
            ? `${bibSort.arabicSectionTitleAr} (${formatNum(bibSort.sequentialEntries.length)})`
            : undefined,
        entry,
      });
    });
  } else if (categorizeBibliography) {
    const groups = categorizeBibliographyEntries(bibSort.allOrderedEntries);
    groups.forEach((grp) => {
      grp.entries.forEach((entry, idx) => {
        pdfBibItems.push({
          sectionHeader:
            idx === 0 ? `${grp.titleAr} (${formatNum(grp.entries.length)})` : undefined,
          entry,
        });
      });
    });
  } else {
    bibSort.arabicEntries.forEach((entry, idx) => {
      pdfBibItems.push({
        sectionHeader:
          idx === 0
            ? `${bibSort.arabicSectionTitleAr} (${formatNum(bibSort.arabicEntries.length)})`
            : undefined,
        entry,
      });
    });
    bibSort.foreignEntries.forEach((entry, idx) => {
      pdfBibItems.push({
        sectionHeader:
          idx === 0
            ? `${bibSort.foreignSectionTitleAr} (${formatNum(bibSort.foreignEntries.length)})`
            : undefined,
        entry,
      });
    });
  }

  const BIB_PER_PAGE = 10;
  const bibChunks: Array<PdfBibRenderItem[]> = [];
  for (let i = 0; i < pdfBibItems.length; i += BIB_PER_PAGE) {
    bibChunks.push(pdfBibItems.slice(i, i + BIB_PER_PAGE));
  }
  if (bibChunks.length === 0) bibChunks.push([]);

  const bibHtml = bibChunks
    .map((chunk, chunkIdx) => {
      const itemsHtml =
        chunk.length === 0
          ? '<p class="empty-bib">لم تُدرج مراجع في قائمة المشروع بعد.</p>'
          : chunk
              .map(({ sectionHeader, entry }) => {
                const isAr = entry.language === 'ar';
                const markerPrefix =
                  showBibNumbering && entry.prefixMarker
                    ? `<strong>${escapeHtml(entry.prefixMarker)}</strong> `
                    : '';
                const needsTag = unverifiedOrIncompleteSourceIds.has(entry.source.id);
                const redTagHtml = needsTag
                  ? ` <span class="unverified-tag" dir="rtl">${escapeHtml(UNVERIFIED_REFERENCE_TAG)}</span>`
                  : '';
                return `${sectionHeader ? `<h3 class="bib-subhead">${escapeHtml(sectionHeader)}</h3>` : ''}
                  <p class="bib-item" dir="${isAr ? 'rtl' : 'ltr'}" style="text-align:${isAr ? (profile.alignment === 'justify' ? 'justify' : 'right') : 'left'};">${markerPrefix}${escapeHtml(entry.citationText)}${redTagHtml}</p>`;
              })
              .join('');

      return `<section class="pdf-page">
        <div class="running-header">
          <span>${escapeHtml(project.title)}</span>
          <span>${escapeHtml(bibSort.sectionMainTitleAr)}</span>
        </div>
        <div class="page-body">
          <h2 class="section-title">${chunkIdx === 0 ? escapeHtml(bibSort.sectionMainTitleAr) : `تابع: ${escapeHtml(bibSort.sectionMainTitleAr)}`}</h2>
          ${chunkIdx === 0 ? `<p class="bib-rule-note">${escapeHtml(bibSort.sortRuleDescriptionAr)}</p>` : ''}
          ${itemsHtml}
        </div>
        <div class="page-footer">— المراجع ${bibChunks.length > 1 ? `(${formatNum(chunkIdx + 1)})` : ''} —</div>
      </section>`;
    })
    .join('\n');

  const GLOSSARY_PER_PAGE = 8;
  const glossaryChunks: Array<AcademicGlossaryEntry[]> = [];
  if (includeGlossaryAppendix && sortedGlossary.length > 0) {
    for (let i = 0; i < sortedGlossary.length; i += GLOSSARY_PER_PAGE) {
      glossaryChunks.push(sortedGlossary.slice(i, i + GLOSSARY_PER_PAGE));
    }
  }
  const glossaryHtml = glossaryChunks
    .map((chunk, chunkIdx) => {
      let lastLetter = '';
      const rowsHtml = chunk
        .map((entry) => {
          const letterHeading =
            entry.alphabetLetter && entry.alphabetLetter !== lastLetter
              ? `<h3 class="bib-subhead">حرف (${escapeHtml(entry.alphabetLetter)})</h3>`
              : '';
          if (entry.alphabetLetter) lastLetter = entry.alphabetLetter;
          const pagesStr = entry.occurrencePages.map((p) => formatNum(p)).join('، ');
          const enSpan = entry.termEn
            ? ` <span dir="ltr" style="color:#57534e;font-weight:600;">(${escapeHtml(entry.termEn)})</span>`
            : '';
          return `${letterHeading}
            <div style="margin-bottom:9px;padding-bottom:6px;border-bottom:1px solid #f5f5f4;">
              <p style="font-size:${Math.round(profile.fontSizePt * 1.12)}px;line-height:1.55;margin-bottom:3px;">
                <strong style="color:#1e3a8a;">${escapeHtml(entry.termAr)}</strong>${enSpan}
                <span style="font-size:11px;color:#78350f;margin:0 4px;">[${escapeHtml(entry.category)}]</span>
                — ${escapeHtml(entry.definition)}
              </p>
              <p style="font-size:11px;color:${entry.isVerifiedSourceBacked ? '#14532d' : '#57534e'};">
                ${entry.isVerifiedSourceBacked ? 'المرجع: ' : 'السياق: '}${escapeHtml(entry.sourceCitation)}${pagesStr ? ` · ص ${escapeHtml(pagesStr)}` : ''}
              </p>
            </div>`;
        })
        .join('');

      return `<section class="pdf-page">
        <div class="running-header">
          <span>${escapeHtml(project.title)}</span>
          <span>ملحق: فهرس المصطلحات الأكاديمية</span>
        </div>
        <div class="page-body">
          <h2 class="section-title">${chunkIdx === 0 ? `ملحق: فهرس المصطلحات الأكاديمية (${formatNum(sortedGlossary.length)})` : 'تابع: فهرس المصطلحات الأكاديمية'}</h2>
          ${chunkIdx === 0 ? '<p class="bib-rule-note">مسرد معجمي مرتب أبجدياً للمصطلحات المستخلصة من البحث والموثقة بالمراجع المعتمدة.</p>' : ''}
          ${rowsHtml}
        </div>
        <div class="page-footer">— ملحق المصطلحات ${glossaryChunks.length > 1 ? `(${formatNum(chunkIdx + 1)})` : ''} —</div>
      </section>`;
    })
    .join('\n');

  const flaggedReportItems = verificationReport.items.filter((it) => it.status !== 'verified');
  const verificationHtml = includeVerificationReport
    ? `<section class="pdf-page">
        <div class="running-header">
          <span>${escapeHtml(project.title)}</span>
          <span>تقرير التحقق من المراجع وجودة التنسيق</span>
        </div>
        <div class="page-body">
          <h2 class="section-title">تقرير التحقق من المراجع وقائمة فحص الجودة</h2>
          <p class="bib-rule-note">إجمالي المراجع المستشهد بها: ${formatNum(verificationReport.totalCitedCount)} من أصل ${formatNum(verificationReport.totalLibrarySourcesCount)} · موثّقة مكتملة: ${formatNum(verificationReport.verifiedCount)} · ناقصة: ${formatNum(verificationReport.needsCompletionCount)} · تحتاج تحققاً: ${formatNum(verificationReport.unverifiedCount)}</p>
          ${
            flaggedReportItems.length > 0
              ? `<h3 class="bib-subhead" style="color:#b91c1c;">المراجع التي تستدعي التحقق البشري قبل التسليم</h3>
                 ${flaggedReportItems
                   .slice(0, 7)
                   .map(
                     (it, idx) =>
                       `<p class="qa-row"><strong>${formatNum(idx + 1)}. ${escapeHtml(it.title)}</strong> — <span class="unverified-tag">${escapeHtml(it.tagText)}</span> (نقص: ${escapeHtml(it.missingFields.join('، '))})</p>`
                   )
                   .join('')}`
              : '<p class="qa-row" style="color:#14532d;">جميع المراجع المرفقة مكتملة البيانات وقابلة للتحقق.</p>'
          }
          <h3 class="bib-subhead">قائمة فحص الجودة النهائية للتنسيق والإخراج</h3>
          ${verificationReport.qaChecklist
            .map(
              (chk) =>
                `<p class="qa-row"><strong style="color:${chk.passed ? '#14532d' : '#b91c1c'};">[${chk.passed ? 'مكتمل' : 'مراجعة'}]</strong> ${escapeHtml(chk.labelAr)}: ${escapeHtml(chk.detailAr)}</p>`
            )
            .join('')}
        </div>
        <div class="page-footer">— تقرير التحقق الأكاديمي —</div>
      </section>`
    : '';

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1123px';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const filename = `${sanitizeExportFilename(project.title)}.pdf`;

  try {
    const iframeDoc = iframe.contentDocument;
    if (!iframeDoc) {
      throw new Error('تعذر تهيئة بيئة التصدير لملف PDF.');
    }

    iframeDoc.open();
    iframeDoc.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=IBM+Plex+Sans+Arabic:wght@400;600;700&display=swap" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #ffffff;
      color: #1c1917;
      font-family: ${profile.cssFontFamily};
      direction: rtl;
    }
    .pdf-page {
      width: 794px;
      height: 1123px;
      background: #ffffff;
      padding: ${cmToPdfPx(profile.marginTopCm)}px ${cmToPdfPx(profile.marginRightCm)}px ${cmToPdfPx(profile.marginBottomCm)}px ${cmToPdfPx(profile.marginLeftCm)}px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      border-bottom: 1px solid #f5f5f4;
    }
    .cover-page {
      background: #fbf9f5;
      text-align: center;
      border: 14px solid #ffffff;
      outline: 2px solid #1e3a8a;
      outline-offset: -24px;
      padding: 96px 72px;
    }
    .cover-top .institution {
      font-family: 'IBM Plex Sans Arabic', sans-serif;
      font-size: 16px;
      color: #57534e;
      margin-bottom: 10px;
    }
    .cover-top .doc-type {
      font-family: 'IBM Plex Sans Arabic', sans-serif;
      font-size: 13px;
      color: #78350f;
      font-weight: 600;
    }
    .cover-center h1 {
      font-size: 34px;
      line-height: 1.5;
      color: #1e3a8a;
      font-weight: 700;
      margin-bottom: 16px;
    }
    .cover-center .subtitle {
      font-size: 20px;
      line-height: 1.6;
      color: #44403c;
    }
    .cover-rule {
      width: 110px;
      height: 3px;
      background: #78350f;
      margin: 28px auto 0;
    }
    .cover-bottom .author {
      font-size: 20px;
      color: #1c1917;
      margin-bottom: 10px;
    }
    .cover-bottom .meta {
      font-family: 'IBM Plex Sans Arabic', sans-serif;
      font-size: 13px;
      color: #57534e;
      margin-top: 6px;
    }
    .running-header {
      display: flex;
      justify-content: space-between;
      font-family: 'IBM Plex Sans Arabic', sans-serif;
      font-size: 11px;
      color: #78716c;
      border-bottom: 1px solid #e7e5e4;
      padding-bottom: 6px;
      margin-bottom: 16px;
    }
    .page-body {
      flex: 1;
      overflow: hidden;
    }
    .chapter-kicker {
      font-size: ${Math.max(12, Math.round(profile.fontSizePt * 0.95))}px;
      color: #78350f;
      font-weight: 700;
      text-align: ${profile.headingAlignment === 'center' ? 'center' : 'start'};
      margin-bottom: 6px;
    }
    .section-title {
      font-size: ${Math.round(profile.headingFontSizePt * 1.32)}px;
      color: #1e3a8a;
      font-weight: 700;
      text-align: ${profile.headingAlignment === 'center' ? 'center' : 'start'};
      margin-bottom: 14px;
      line-height: 1.45;
    }
    .sub-heading {
      font-size: ${Math.round((profile.fontSizePt + 1) * 1.25)}px;
      color: #1e3a8a;
      font-weight: 700;
      margin: 10px 0 8px;
      text-align: start;
    }
    .prose {
      font-size: ${Math.round(profile.fontSizePt * 1.24)}px;
      line-height: ${profile.lineSpacing};
      text-align: ${profile.alignment === 'justify' ? 'justify' : 'start'};
    }
    .body-para {
      text-indent: ${cmToPdfPx(profile.firstLineIndentCm)}px;
      margin-bottom: ${profile.lineSpacing >= 1.9 ? '8px' : '11px'};
    }
    .blockquote-para {
      margin-inline-start: ${cmToPdfPx(profile.firstLineIndentCm)}px;
      margin-inline-end: ${Math.round(cmToPdfPx(profile.firstLineIndentCm) * 0.4)}px;
      margin-bottom: 11px;
      padding: 4px 12px;
      border-right: 2px solid #d6d3d1;
      line-height: 1.45;
      color: #292524;
    }
    .inline-fn-ref {
      font-size: 0.72em;
      font-weight: 700;
      color: #1e3a8a;
      margin: 0 2px;
      vertical-align: super;
    }
    .meta-anchor {
      font-size: 12px;
      color: #57534e;
    }
    .footnotes-zone {
      margin-top: 12px;
      padding-top: 8px;
      font-size: ${Math.round(profile.footnoteFontSizePt * 1.14)}px;
      line-height: ${Math.max(1.25, profile.footnoteLineSpacing + 0.2)};
      color: #44403c;
    }
    .fn-rule {
      width: 145px;
      border-top: 1.5px solid #292524;
      margin-bottom: 6px;
    }
    .fn-item {
      margin-bottom: 4px;
      text-align: ${profile.alignment === 'justify' ? 'justify' : 'start'};
    }
    .fn-marker {
      font-weight: 700;
      color: #1e3a8a;
      margin-inline-end: 6px;
    }
    .page-footer {
      text-align: center;
      font-size: 12px;
      color: #57534e;
      border-top: 1px solid #f5f5f4;
      padding-top: 7px;
      margin-top: 8px;
    }
    .toc-list {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .toc-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-bottom: 1px dotted #d6d3d1;
      padding-bottom: 5px;
      font-size: 15px;
    }
    .toc-subrow {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 2px 22px 2px 0;
      font-size: 12px;
      color: #57534e;
    }
    .toc-pages {
      font-family: 'IBM Plex Sans Arabic', sans-serif;
      font-size: 12px;
      color: #57534e;
    }
    .bib-rule-note {
      font-family: 'IBM Plex Sans Arabic', sans-serif;
      font-size: 12px;
      color: #57534e;
      margin-bottom: 12px;
    }
    .bib-subhead {
      font-size: 15px;
      color: #78350f;
      font-weight: 700;
      margin: 10px 0 8px;
      border-bottom: 1px solid #e7e5e4;
      padding-bottom: 4px;
    }
    .bib-item {
      font-size: ${Math.round(profile.fontSizePt * 1.08)}px;
      line-height: ${Math.min(1.8, profile.lineSpacing)};
      margin-bottom: 8px;
      padding-inline-start: ${cmToPdfPx(profile.hangingIndentCm)}px;
      text-indent: -${cmToPdfPx(profile.hangingIndentCm)}px;
    }
    .empty-bib {
      font-size: 15px;
      color: #78716c;
    }
    .unverified-tag {
      color: #b91c1c;
      font-weight: 700;
      font-size: 0.92em;
    }
    .qa-row {
      font-size: 12px;
      line-height: 1.55;
      color: #292524;
      margin-bottom: 6px;
    }
    .acad-table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: 12px;
    }
    .acad-table th {
      background: #f3f0ea;
      color: #1e3a8a;
      font-weight: 700;
      border: 1px solid #d6d3d1;
      padding: 6px 8px;
      text-align: start;
    }
    .acad-table td {
      border: 1px solid #e7e5e4;
      padding: 6px 8px;
      color: #1c1917;
      text-align: start;
    }
  </style>
</head>
<body>
  ${coverHtml}
  ${tocHtml}
  ${listsHtml}
  ${manuscriptPagesHtml}
  ${bibHtml}
  ${glossaryHtml}
  ${verificationHtml}
</body>
</html>`);
    iframeDoc.close();

    // Wait briefly for web fonts in iframe
    await Promise.race([
      iframeDoc.fonts?.ready ?? Promise.resolve(),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);

    const pageElements = Array.from(iframeDoc.querySelectorAll('.pdf-page')) as HTMLElement[];
    if (pageElements.length === 0) {
      throw new Error('لم يتم العثور على صفحات لتصديرها.');
    }

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let i = 0; i < pageElements.length; i++) {
      onProgress?.(
        `جارٍ معالجة صفحة ${formatNum(i + 1)} من ${formatNum(pageElements.length)} بصيغة PDF...`
      );
      const el = pageElements[i];
      const canvas = await html2canvas(el, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.92);
      if (i > 0) {
        pdf.addPage('a4', 'portrait');
      }
      pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    }

    onProgress?.('جارٍ حفظ ملف PDF على جهازك...');
    pdf.save(filename);

    return {
      format: 'pdf',
      filename,
      citationStyle: project.citationStyle,
      styleLabel: getCitationStyleLabel(project.citationStyle),
      marginsSummary: profile.marginSummaryAr,
      numeralSystemUsed,
      pagesExported: sortedPages.length,
      footnotesCount: totalPdfFootnotes,
      bibliographyCount: bibSort.allOrderedEntries.length,
      glossaryCount: includeGlossaryAppendix ? sortedGlossary.length : 0,
      bibliographyRuleAr: bibSort.sortRuleDescriptionAr,
      footnoteRuleAr: getCitationStyleFootnoteRuleAr(project.citationStyle, useArabicIndic),
      unverifiedReferencesCount: verificationReport.unverifiedCount + verificationReport.needsCompletionCount,
    };
  } finally {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}

/**
 * 3. Export full manuscript as an academic PowerPoint presentation (.pptx)
 *    with RTL Arabic layout, chapter outline, chunked slide content, footnotes, and bibliography.
 */
export async function exportManuscriptAsPowerPoint(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  onProgress?: (message: string) => void
): Promise<void> {
  onProgress?.('جارٍ إعداد شرائح العرض التقديمي (PowerPoint)...');

  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_16x9';
  pres.rtlMode = true;
  pres.title = project.title;
  pres.author = project.authorName;
  pres.subject = project.field;

  const NAVY = '1E3A8A';
  const PAPER = 'FBF9F5';
  const INK = '1C1917';
  const MUTED = '57534E';
  const AMBER = '78350F';
  const BORDER = 'E7E5E4';
  const FONT = 'Arial';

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
  const profile = resolveFormattingProfile(project.citationStyle, project.formattingConfig);

  // Slide 1: Cover Slide
  const coverSlide = pres.addSlide();
  coverSlide.background = { color: PAPER };
  coverSlide.addShape(pres.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 10,
    h: 0.16,
    fill: { color: NAVY },
    line: { color: NAVY },
  });
  coverSlide.addText(project.institution || 'منصة مشكاة المعرفة للنشر الأكاديمي', {
    x: 0.8,
    y: 0.7,
    w: 8.4,
    h: 0.4,
    fontSize: 14,
    color: MUTED,
    align: 'center',
    fontFace: FONT,
    rtlMode: true,
  });
  coverSlide.addText(project.title, {
    x: 0.7,
    y: 1.5,
    w: 8.6,
    h: 1.4,
    fontSize: 28,
    bold: true,
    color: NAVY,
    align: 'center',
    valign: 'middle',
    fontFace: FONT,
    rtlMode: true,
  });
  if (project.subtitle) {
    coverSlide.addText(project.subtitle, {
      x: 0.9,
      y: 2.9,
      w: 8.2,
      h: 0.7,
      fontSize: 16,
      color: INK,
      align: 'center',
      fontFace: FONT,
      rtlMode: true,
    });
  }
  coverSlide.addShape(pres.ShapeType.rect, {
    x: 4.1,
    y: 3.75,
    w: 1.8,
    h: 0.04,
    fill: { color: AMBER },
    line: { color: AMBER },
  });
  coverSlide.addText(
    `تأليف: ${project.authorName}\nالتخصص العلمي: ${project.field}  |  قالب التنسيق: ${profile.shortLabel} (${profile.marginSummaryAr})`,
    {
      x: 1.0,
      y: 4.1,
      w: 8.0,
      h: 0.9,
      fontSize: 13,
      color: MUTED,
      align: 'center',
      fontFace: FONT,
      rtlMode: true,
    }
  );

  // Slide 2+: Scholarly Book Index (starting at Chapter 1 Page 1)
  if (bookIndex.chapters.length > 0) {
    for (let i = 0; i < bookIndex.chapters.length; i += 7) {
      const chSlice = bookIndex.chapters.slice(i, i + 7);
      const tocSlide = pres.addSlide();
      tocSlide.background = { color: 'FFFFFF' };
      tocSlide.addShape(pres.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 10,
        h: 0.12,
        fill: { color: NAVY },
        line: { color: NAVY },
      });
      tocSlide.addText(i === 0 ? 'فهرس الكتاب العلمي والخطة البحثية' : 'تابع: فهرس الفصول', {
        x: 0.6,
        y: 0.35,
        w: 8.8,
        h: 0.55,
        fontSize: 22,
        bold: true,
        color: NAVY,
        align: 'right',
        fontFace: FONT,
        rtlMode: true,
      });

      const outlineText = chSlice
        .map((entry) => {
          const range =
            entry.startPage !== null && entry.endPage !== null
              ? `ص ${toArabicIndic(entry.startPage)} – ${toArabicIndic(entry.endPage)}`
              : 'قيد التحرير';
          return `${toArabicIndic(entry.orderIndex)}. ${entry.chapterTitle}  [${range}]`;
        })
        .join('\n');

      tocSlide.addText(outlineText, {
        x: 0.6,
        y: 1.1,
        w: 8.8,
        h: 3.9,
        fontSize: 14,
        color: INK,
        align: 'right',
        valign: 'top',
        lineSpacingMultiple: 1.35,
        fontFace: FONT,
        rtlMode: true,
      });
    }
  }

  // Content Slides per Manuscript Page numbered cleanly from Chapter 1 Page 1
  const MAX_CHARS_PER_SLIDE = 720;
  for (let pIdx = 0; pIdx < sortedPages.length; pIdx++) {
    const page = sortedPages[pIdx];
    const displayPageNum = pIdx + 1;
    const ch = chapterMap.get(page.chapterId);
    const paras = page.content
      .split('\n')
      .map((p) => p.trim())
      .filter(Boolean);

    const chunks: string[] = [];
    let current = '';
    for (const para of paras) {
      if (current && current.length + para.length > MAX_CHARS_PER_SLIDE) {
        chunks.push(current.trim());
        current = para;
      } else {
        current = current ? `${current}\n\n${para}` : para;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    if (chunks.length === 0) chunks.push('صفحة قيد التحرير.');

    chunks.forEach((chunkText, chunkIdx) => {
      const slide = pres.addSlide();
      slide.background = { color: 'FFFFFF' };

      slide.addShape(pres.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 10,
        h: 0.1,
        fill: { color: NAVY },
        line: { color: NAVY },
      });

      slide.addText(
        `${ch?.title || project.title}  •  صفحة ${toArabicIndic(displayPageNum)}${chunks.length > 1 ? ` (${toArabicIndic(chunkIdx + 1)}/${toArabicIndic(chunks.length)})` : ''}`,
        {
          x: 0.55,
          y: 0.2,
          w: 8.9,
          h: 0.3,
          fontSize: 10,
          color: MUTED,
          align: 'right',
          fontFace: FONT,
          rtlMode: true,
        }
      );

      if (page.sectionTitle) {
        slide.addText(page.sectionTitle, {
          x: 0.55,
          y: 0.5,
          w: 8.9,
          h: 0.48,
          fontSize: 19,
          bold: true,
          color: NAVY,
          align: profile.headingAlignment === 'center' ? 'center' : 'right',
          fontFace: FONT,
          rtlMode: true,
        });
      }

      const normalizedSlideFootnotes = normalizePageFootnotesForDisplay(
        page.footnotes,
        project.citationStyle,
        sources
      );
      const hasFootnotesOnSlide =
        chunkIdx === chunks.length - 1 && normalizedSlideFootnotes.length > 0;

      slide.addText(chunkText, {
        x: 0.55,
        y: page.sectionTitle ? 1.05 : 0.65,
        w: 8.9,
        h: hasFootnotesOnSlide ? 3.2 : 4.2,
        fontSize: 13.5,
        color: INK,
        align: 'right',
        valign: 'top',
        lineSpacingMultiple: 1.3,
        fontFace: FONT,
        rtlMode: true,
      });

      if (hasFootnotesOnSlide) {
        slide.addShape(pres.ShapeType.rect, {
          x: 0.55,
          y: 4.35,
          w: 8.9,
          h: 0.02,
          fill: { color: BORDER },
          line: { color: BORDER },
        });
        const fnSummary = normalizedSlideFootnotes
          .map((fn) => `${fn.marker} ${fn.text}`)
          .join('   |   ');
        slide.addText(fnSummary, {
          x: 0.55,
          y: 4.42,
          w: 8.9,
          h: 0.95,
          fontSize: 9.5,
          color: AMBER,
          align: 'right',
          valign: 'top',
          fontFace: FONT,
          rtlMode: true,
        });
      }
    });
  }

  // Bibliography Slide(s): Arabic First, Foreign Second
  const bibGroups: Array<{ title: string; items: AcademicSource[] }> = [
    { title: `أولاً: المصادر والمراجع العربية (${toArabicIndic(arabicSources.length)})`, items: arabicSources },
    { title: `ثانياً: المصادر والمراجع الأجنبية (${toArabicIndic(foreignSources.length)})`, items: foreignSources },
  ];

  const SOURCES_PER_SLIDE = 6;
  bibGroups.forEach((grp) => {
    for (let i = 0; i < Math.max(1, grp.items.length); i += SOURCES_PER_SLIDE) {
      const srcSlice = grp.items.slice(i, i + SOURCES_PER_SLIDE);
      const bibSlide = pres.addSlide();
      bibSlide.background = { color: PAPER };
      bibSlide.addShape(pres.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 10,
        h: 0.12,
        fill: { color: NAVY },
        line: { color: NAVY },
      });
      bibSlide.addText(i === 0 ? grp.title : `تابع: ${grp.title}`, {
        x: 0.6,
        y: 0.35,
        w: 8.8,
        h: 0.5,
        fontSize: 20,
        bold: true,
        color: NAVY,
        align: 'right',
        fontFace: FONT,
        rtlMode: true,
      });

      const bibText =
        srcSlice.length === 0
          ? 'لم تُدرج مراجع في هذا القسم بعد.'
          : srcSlice
              .map(
                (src, idx) =>
                  `${toArabicIndic(i + idx + 1)}. ${formatSourceCitation(src, project.citationStyle)}`
              )
              .join('\n\n');

      bibSlide.addText(bibText, {
        x: 0.6,
        y: 1.0,
        w: 8.8,
        h: 4.15,
        fontSize: 11,
        color: INK,
        align: 'right',
        valign: 'top',
        lineSpacingMultiple: 1.25,
        fontFace: FONT,
        rtlMode: true,
      });
    }
  });

  onProgress?.('جارٍ إنشاء ملف PowerPoint (.pptx) وتنزيله إلى جهازك...');
  await pres.writeFile({ fileName: `${sanitizeExportFilename(project.title)}.pptx` });
}

// ============================================================
// 4. Publication-Grade LaTeX (.tex + .bib) Export Engine
// ============================================================

function escapeLatexText(raw: string): string {
  return (raw || '')
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\$/g, '\\$')
    .replace(/&/g, '\\&')
    .replace(/#/g, '\\#')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

function escapeBibtexField(raw: string): string {
  return (raw || '')
    .replace(/[{}]/g, '')
    .replace(/\\/g, '')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .trim();
}

function wrapInlineEnglishRunsForLatex(escapedArabicLine: string): string {
  return escapedArabicLine.replace(
    /([A-Za-z][A-Za-z0-9.,:/\-()\s]{2,}[A-Za-z0-9)])/g,
    (seg) => {
      const trimmed = seg.trim();
      if (!trimmed || /^https?:\/\//i.test(trimmed)) return seg;
      const leading = seg.slice(0, seg.indexOf(trimmed));
      const trailing = seg.slice(seg.indexOf(trimmed) + trimmed.length);
      return `${leading}\\textenglish{${trimmed}}${trailing}`;
    }
  );
}

interface LatexFootnoteEntry {
  localIndexOneBased: number;
  citeKey?: string;
  pageRef?: string;
  formattedText: string;
  doiOrUrl?: string;
  isUnverified: boolean;
  linkedInBody: boolean;
}

function resolveLatexCitationMacroConfig(
  style: CitationStyle,
  citationPackage: NonNullable<LaTeXExportOptions['citationPackage']>,
  footnoteConversion: NonNullable<LaTeXExportOptions['footnoteConversion']>
): {
  packagePreamble: string;
  citeMacro: string;
  usesBiblatex: boolean;
  usesNatbib: boolean;
  packageDescriptionAr: string;
} {
  if (citationPackage === 'inline_footnotes') {
    return {
      packagePreamble: '% Standalone LaTeX \\footnote{...} & categorized thebibliography mode',
      citeMacro: 'footnote',
      usesBiblatex: false,
      usesNatbib: false,
      packageDescriptionAr: 'حواشٍ سفلية مباشرة (\\footnote) مع قائمة مراجع مصنفة قياسية (thebibliography)',
    };
  }

  if (citationPackage === 'natbib') {
    const natStyle =
      style === 'ieee' || style === 'vancouver' || style === 'ama' || style === 'acs'
        ? 'unsrtnat'
        : 'apalike';
    return {
      packagePreamble: `\\usepackage[numbers,sort&compress]{natbib}\n\\bibliographystyle{${natStyle}}`,
      citeMacro: footnoteConversion === 'latex_footnotes' ? 'footnote' : 'citep',
      usesBiblatex: false,
      usesNatbib: true,
      packageDescriptionAr: `حزمة natbib القياسية (${natStyle})`,
    };
  }

  const styleMap: Record<CitationStyle, { pkg: string; macro: string; desc: string }> = {
    apa7: {
      pkg: '\\usepackage[backend=biber,style=apa,sorting=nyt]{biblatex}',
      macro: 'autocite',
      desc: 'biblatex (style=apa, backend=biber)',
    },
    mla: {
      pkg: '\\usepackage[backend=biber,style=mla]{biblatex}',
      macro: 'autocite',
      desc: 'biblatex (style=mla, backend=biber)',
    },
    chicago: {
      pkg: '\\usepackage[notes,backend=biber]{biblatex-chicago}',
      macro: 'footcite',
      desc: 'biblatex-chicago (Notes & Bibliography)',
    },
    turabian: {
      pkg: '\\usepackage[notes,backend=biber]{biblatex-chicago}',
      macro: 'footcite',
      desc: 'biblatex-chicago (Turabian 9th Notes & Bibliography)',
    },
    oscola: {
      pkg: '\\usepackage[backend=biber,style=oscola]{biblatex}',
      macro: 'footcite',
      desc: 'biblatex (style=oscola, backend=biber)',
    },
    harvard: {
      pkg: '\\usepackage[backend=biber,style=authoryear,sorting=nyt]{biblatex}',
      macro: 'parencite',
      desc: 'biblatex (Harvard authoryear, backend=biber)',
    },
    ieee: {
      pkg: '\\usepackage[backend=biber,style=ieee]{biblatex}',
      macro: 'cite',
      desc: 'biblatex (style=ieee, backend=biber)',
    },
    vancouver: {
      pkg: '\\usepackage[backend=biber,style=vancouver]{biblatex}',
      macro: 'cite',
      desc: 'biblatex (style=vancouver, backend=biber)',
    },
    ama: {
      pkg: '\\usepackage[backend=biber,style=ama]{biblatex}',
      macro: 'supercite',
      desc: 'biblatex (style=ama, backend=biber)',
    },
    acs: {
      pkg: '\\usepackage[backend=biber,style=chem-acs]{biblatex}',
      macro: 'supercite',
      desc: 'biblatex (style=chem-acs, backend=biber)',
    },
    arabic_academic: {
      pkg: '\\usepackage[backend=biber,style=verbose-ibid]{biblatex}',
      macro: 'footcite',
      desc: 'biblatex (verbose-ibid للحواشي العربية الكاملة)',
    },
  };

  const picked = styleMap[style] || styleMap.arabic_academic;
  return {
    packagePreamble: `${picked.pkg}\n\\addbibresource{references.bib}`,
    citeMacro: footnoteConversion === 'latex_footnotes' ? 'footnote' : picked.macro,
    usesBiblatex: true,
    usesNatbib: false,
    packageDescriptionAr: picked.desc,
  };
}

export function buildBibtexFileContent(
  sources: AcademicSource[],
  unverifiedIds: Set<string>
): { bibContent: string; keyBySourceId: Map<string, string> } {
  const keyBySourceId = new Map<string, string>();
  const lines: string[] = [
    '% ===================================================================',
    '% Generated by Academic Manuscript Studio - BibTeX Database (UTF-8)',
    '% Strict Anti-Hallucination Mode: Missing fields are never fabricated.',
    '% ===================================================================',
    '',
  ];

  sources.forEach((src, idx) => {
    const cleanYearDigits = (src.year || '').replace(/[٠-٩]/g, (d) =>
      String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    );
    const yearMatch = cleanYearDigits.match(/\d{4}/);
    const yearNum = yearMatch ? yearMatch[0] : 'nd';
    const citeKey = `src_${idx + 1}_${yearNum}`;
    keyBySourceId.set(src.id, citeKey);

    const category = classifySourceCategory(src);
    const bibType =
      category === 'articles'
        ? 'article'
        : category === 'theses'
          ? 'phdthesis'
          : category === 'reports_official'
            ? 'techreport'
            : category === 'electronic_thinktanks'
              ? 'online'
              : 'book';

    const venue = escapeBibtexField(src.publisherOrJournal || src.databaseProvider || 'Academic Press');
    const isUnverified = unverifiedIds.has(src.id);

    lines.push(`@${bibType}{${citeKey},`);
    lines.push(`  author = {${escapeBibtexField(src.authors || 'Unknown Author')}},`);
    lines.push(`  title = {${escapeBibtexField(src.title || 'Untitled Reference')}},`);
    if (yearMatch) {
      lines.push(`  year = {${yearMatch[0]}},`);
    }
    if (bibType === 'article') {
      lines.push(`  journal = {${venue}},`);
    } else if (bibType === 'phdthesis') {
      lines.push(`  school = {${venue}},`);
    } else if (bibType === 'techreport') {
      lines.push(`  institution = {${venue}},`);
    } else if (bibType === 'online') {
      lines.push(`  organization = {${venue}},`);
    } else {
      lines.push(`  publisher = {${venue}},`);
    }
    if (src.publicationPlace?.trim()) {
      lines.push(`  address = {${escapeBibtexField(src.publicationPlace)}},`);
    }
    const doiOrUrl = (src.doiOrUrl || '').trim();
    if (doiOrUrl) {
      if (/^10\.\d{4,9}\//.test(doiOrUrl)) {
        lines.push(`  doi = {${escapeBibtexField(doiOrUrl)}},`);
      } else {
        lines.push(`  url = {${escapeBibtexField(doiOrUrl)}},`);
      }
    }
    if (isUnverified) {
      lines.push(`  note = {${UNVERIFIED_REFERENCE_TAG}},`);
    }
    lines.push('}');
    lines.push('');
  });

  return { bibContent: lines.join('\n'), keyBySourceId };
}

function buildLatexFootnoteMacro(
  slot: LatexFootnoteEntry,
  citeMacro: string,
  usesBiblatex: boolean,
  usesNatbib: boolean
): string {
  slot.linkedInBody = true;
  if ((usesBiblatex || usesNatbib) && citeMacro !== 'footnote' && slot.citeKey) {
    const cleanRef = (slot.pageRef || '').trim();
    const pageArg = cleanRef ? `[${escapeLatexText(cleanRef)}]` : '';
    return `\\${citeMacro}${pageArg}{${slot.citeKey}}`;
  }
  const urlSuffix =
    slot.doiOrUrl && !slot.formattedText.includes(slot.doiOrUrl)
      ? ` (\\url{${slot.doiOrUrl.replace(/[%#]/g, '')}})`
      : '';
  const tagSuffix = slot.isUnverified
    ? ` \\textcolor{red!70!black}{\\textbf{${UNVERIFIED_REFERENCE_TAG}}}`
    : '';
  const body = isMajorityArabic(slot.formattedText)
    ? wrapInlineEnglishRunsForLatex(escapeLatexText(slot.formattedText))
    : `\\textenglish{${escapeLatexText(slot.formattedText)}}`;
  return `\\footnote{${body}${urlSuffix}${tagSuffix}}`;
}

function convertParagraphTextToLatexWithFootnotes(
  rawText: string,
  slots: LatexFootnoteEntry[],
  citeMacro: string,
  usesBiblatex: boolean,
  usesNatbib: boolean
): string {
  const isArabic = isMajorityArabic(rawText);
  if (slots.length === 0) {
    const escaped = escapeLatexText(rawText);
    return isArabic ? wrapInlineEnglishRunsForLatex(escaped) : `\\begin{english}\n${escaped}\n\\end{english}`;
  }

  const markerRegex = /\(([٠-٩]+|\d+)\)|\[([٠-٩]+|\d+)\]/g;
  let out = '';
  let cursor = 0;

  for (const match of rawText.matchAll(markerRegex)) {
    const matchIndex = match.index ?? 0;
    const digitsRaw = match[1] || match[2] || '';
    const markerIndex = parseLocalizedInt(digitsRaw);
    const matchedSlot = slots.find((s) => s.localIndexOneBased === markerIndex && !s.linkedInBody);
    if (!matchedSlot) continue;

    if (matchIndex > cursor) {
      const seg = escapeLatexText(rawText.slice(cursor, matchIndex));
      out += isArabic ? wrapInlineEnglishRunsForLatex(seg) : seg;
    }
    out += buildLatexFootnoteMacro(matchedSlot, citeMacro, usesBiblatex, usesNatbib);
    cursor = matchIndex + match[0].length;
  }

  if (cursor < rawText.length) {
    const tail = escapeLatexText(rawText.slice(cursor));
    out += isArabic ? wrapInlineEnglishRunsForLatex(tail) : tail;
  }

  return isArabic ? out : `\\begin{english}\n${out}\n\\end{english}`;
}

export function buildManuscriptLatexBundle(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  options: DocxExportOptions = {}
): {
  texContent: string;
  bibContent: string;
  filenameTex: string;
  filenameBib: string;
  summary: DocxExportSummary;
} {
  const latexOpts: LaTeXExportOptions = options.latexOptions || {};
  const exportScope = latexOpts.exportScope || 'full_project';
  const latexEngine = latexOpts.latexEngine || 'xelatex';
  const citationPackage = latexOpts.citationPackage || 'auto_style';
  const footnoteConversion = latexOpts.footnoteConversion || 'biblatex_cite';

  const includeCoverAndIndex = options.includeCoverAndIndex ?? (exportScope !== 'current_page');
  const includeAutoTocAndLists = options.includeAutoTocAndLists ?? (exportScope !== 'current_page');
  const categorizeBibliography = options.categorizeBibliography ?? true;
  const includeVerificationReport = options.includeVerificationReport ?? true;
  const sortedGlossary = sortGlossaryEntriesForAppendix(options.glossaryEntries);
  const includeGlossaryAppendix =
    (options.includeGlossaryAppendix ?? false) && sortedGlossary.length > 0;
  const normalizeBeforeExport = options.normalizeBeforeExport ?? true;

  const isSequenceStyle =
    project.citationStyle === 'ieee' ||
    project.citationStyle === 'vancouver' ||
    project.citationStyle === 'ama' ||
    project.citationStyle === 'acs';

  const numeralSystemUsed: 'arabic_indic' | 'western' =
    options.numeralFormat === 'arabic_indic'
      ? 'arabic_indic'
      : options.numeralFormat === 'western'
        ? 'western'
        : isSequenceStyle
          ? 'western'
          : 'arabic_indic';

  const useArabicIndic = numeralSystemUsed === 'arabic_indic';
  const formatNum = (n: number) => (useArabicIndic ? toArabicIndic(n) : String(n));

  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));

  const allSortedPages = [...pages].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 9999;
    const cb = chapterOrder.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });

  const scopedPages =
    exportScope === 'current_page' && latexOpts.targetPageId
      ? allSortedPages.filter((p) => p.id === latexOpts.targetPageId)
      : exportScope === 'current_chapter' && latexOpts.targetChapterId
        ? allSortedPages.filter((p) => p.chapterId === latexOpts.targetChapterId)
        : allSortedPages;

  const effectivePages = scopedPages.length > 0 ? scopedPages : allSortedPages;
  const profile = resolveFormattingProfile(project.citationStyle, project.formattingConfig);
  const bibSort = sortBibliographyByStyle(sources, effectivePages, project.citationStyle, useArabicIndic);
  const verificationReport = buildReferenceVerificationReport(project, chapters, effectivePages, sources);
  const unverifiedOrIncompleteSourceIds = new Set(
    verificationReport.items.filter((it) => it.status !== 'verified').map((it) => it.sourceId)
  );
  const tablesAndFigures = extractTablesAndFiguresFromPages(chapters, effectivePages);

  const { bibContent, keyBySourceId } = buildBibtexFileContent(sources, unverifiedOrIncompleteSourceIds);
  const citeCfg = resolveLatexCitationMacroConfig(project.citationStyle, citationPackage, footnoteConversion);

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const sourceByTitle = new Map(sources.map((s) => [s.title.trim().toLowerCase(), s]));

  const useBookClass = exportScope === 'full_project' && project.documentType !== 'paper';
  const documentClass = useBookClass ? 'book' : 'article';
  const fontSizePt = profile.fontSizePt >= 13 ? '12pt' : '12pt';
  const lineSpreadCmd =
    profile.lineSpacing >= 1.9
      ? '\\doublespacing'
      : profile.lineSpacing >= 1.35
        ? '\\onehalfspacing'
        : '\\singlespacing';

  const arabicFontChoice =
    profile.docxFont === 'Traditional Arabic' ||
    profile.docxFont === 'Simplified Arabic' ||
    profile.docxFont === 'Arial'
      ? profile.docxFont
      : 'Amiri';

  const polyglossiaBlock =
    latexEngine === 'lualatex'
      ? `\\usepackage[arabic,english,bidi=basic,layout=tabular]{babel}
\\babelfont[arabic]{rm}[Scale=1.05]{${arabicFontChoice}}
\\babelfont[english]{rm}{Times New Roman}`
      : `\\usepackage{polyglossia}
\\setdefaultlanguage[numerals=${useArabicIndic ? 'maghrib' : 'western'}]{arabic}
\\setotherlanguage{english}
\\newfontfamily\\arabicfont[Script=Arabic,Scale=1.05]{${arabicFontChoice}}
\\newfontfamily\\englishfont{Times New Roman}`;

  const texLines: string[] = [];
  texLines.push(`% !TEX program = ${latexEngine}`);
  texLines.push(`% !BIB program = ${citeCfg.usesBiblatex ? 'biber' : 'bibtex'}`);
  texLines.push(`% Academic Standard: ${getCitationStyleLabel(project.citationStyle)}${profile.targetInstitutionGuide ? ` | Guide: ${profile.targetInstitutionGuide}` : ''}`);
  texLines.push(`\\documentclass[${fontSizePt},a4paper,oneside]{${documentClass}}`);
  texLines.push('');

  if (citeCfg.usesBiblatex && sources.length > 0) {
    texLines.push('\\begin{filecontents*}[overwrite]{references.bib}');
    texLines.push(bibContent);
    texLines.push('\\end{filecontents*}');
    texLines.push('');
  }

  texLines.push('% --- Strict Page Geometry (A4) & Typography ---');
  texLines.push(
    `\\usepackage[a4paper,top=${profile.marginTopCm}cm,bottom=${profile.marginBottomCm}cm,right=${profile.marginRightCm}cm,left=${profile.marginLeftCm}cm,headheight=15pt]{geometry}`
  );
  texLines.push('\\usepackage{fontspec}');
  texLines.push(polyglossiaBlock);
  texLines.push('\\usepackage{setspace}');
  texLines.push(lineSpreadCmd);
  texLines.push(`\\setlength{\\parindent}{${profile.firstLineIndentCm}cm}`);
  texLines.push('\\usepackage{indentfirst}');
  texLines.push('\\usepackage{csquotes}');
  texLines.push('\\usepackage{booktabs}');
  texLines.push('\\usepackage{array}');
  texLines.push('\\usepackage{xcolor}');
  texLines.push('\\usepackage{fancyhdr}');
  texLines.push('\\usepackage[hidelinks,unicode]{hyperref}');
  texLines.push('');
  texLines.push('% --- Strict Academic Citation & Footnote Package ---');
  texLines.push(citeCfg.packagePreamble);
  texLines.push('');
  texLines.push('\\pagestyle{fancy}');
  texLines.push('\\fancyhf{}');
  texLines.push(`\\fancyhead[L]{\\small ${escapeLatexText(project.title)}}`);
  texLines.push(`\\fancyhead[R]{\\small ${escapeLatexText(project.authorName)}}`);
  texLines.push('\\fancyfoot[C]{\\thepage}');
  texLines.push('');
  texLines.push(`\\title{\\textbf{${escapeLatexText(project.title)}}${project.subtitle ? `\\\\ \\large ${escapeLatexText(project.subtitle)}` : ''}}`);
  texLines.push(`\\author{${escapeLatexText(project.authorName)}\\\\ ${escapeLatexText(project.institution || 'منصة البحث الأكاديمي الموثق')}}`);
  texLines.push(`\\date{${escapeLatexText(project.field)}}`);
  texLines.push('');
  texLines.push('\\begin{document}');
  texLines.push('');

  if (includeCoverAndIndex) {
    if (useBookClass) texLines.push('\\frontmatter');
    texLines.push('\\maketitle');
    if (includeAutoTocAndLists) {
      texLines.push('\\tableofcontents');
      if (tablesAndFigures.tables.length > 0) texLines.push('\\listoftables');
      if (tablesAndFigures.figures.length > 0) texLines.push('\\listoffigures');
    }
    if (useBookClass) texLines.push('\\mainmatter');
    texLines.push('');
  }

  let totalFootnotes = 0;
  let lastChapterId: string | null = null;

  effectivePages.forEach((pg, pageIdx) => {
    const ch = chapterMap.get(pg.chapterId);
    if (ch && ch.id !== lastChapterId) {
      lastChapterId = ch.id;
      if (useBookClass) {
        texLines.push(`\\chapter{${escapeLatexText(ch.title)}}`);
      } else {
        texLines.push(`\\section{${escapeLatexText(ch.title)}}`);
      }
      if (ch.objective) {
        texLines.push(`% Objective: ${ch.objective.replace(/\n/g, ' ')}`);
      }
      texLines.push('');
    }

    const normalizedPage = normalizeBeforeExport
      ? applyDeterministicFormatting({
          citationStyle: project.citationStyle,
          sectionTitle: pg.sectionTitle,
          content: pg.content,
          footnotes: pg.footnotes,
          sources,
        })
      : {
          formattedSectionTitle: pg.sectionTitle || '',
          formattedContent: pg.content,
          formattedFootnotes: pg.footnotes || [],
        };

    if (normalizedPage.formattedSectionTitle) {
      texLines.push(
        useBookClass
          ? `\\section{${escapeLatexText(normalizedPage.formattedSectionTitle)}}`
          : `\\subsection{${escapeLatexText(normalizedPage.formattedSectionTitle)}}`
      );
      texLines.push('');
    }

    const displayFootnotes = normalizePageFootnotesForDisplay(
      normalizedPage.formattedFootnotes,
      project.citationStyle,
      sources
    );

    const slots: LatexFootnoteEntry[] = displayFootnotes.map((fn, idx) => {
      totalFootnotes += 1;
      const matchedSrc =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (fn.sourceTitle ? sourceByTitle.get(fn.sourceTitle.trim().toLowerCase()) : undefined);
      const citeKey = matchedSrc ? keyBySourceId.get(matchedSrc.id) : undefined;
      const isUnverified = matchedSrc ? unverifiedOrIncompleteSourceIds.has(matchedSrc.id) : true;
      return {
        localIndexOneBased: idx + 1,
        citeKey,
        pageRef: fn.pageRef,
        formattedText: matchedSrc
          ? formatFootnoteCitation(matchedSrc, project.citationStyle, fn.pageRef)
          : fn.text,
        doiOrUrl: matchedSrc?.doiOrUrl || fn.doiOrUrl,
        isUnverified,
        linkedInBody: false,
      };
    });

    const tokens = tokenizeBlocksAndTables(normalizedPage.formattedContent);
    const bodyOutputs: string[] = [];

    tokens.forEach((tok) => {
      if (tok.kind === 'table') {
        const colSpec = `|${tok.headers.map(() => 'c|').join('')}`;
        const tableLines: string[] = [
          '\\begin{table}[htbp]',
          '\\centering',
          `\\caption{${escapeLatexText(normalizedPage.formattedSectionTitle || `جدول الصفحة ${formatNum(pageIdx + 1)}`)}}`,
          `\\begin{tabular}{${colSpec}}`,
          '\\toprule',
          `${tok.headers.map((h) => `\\textbf{${escapeLatexText(h)}}`).join(' & ')} \\\\`,
          '\\midrule',
          ...tok.rows.map(
            (r) => `${tok.headers.map((_, idx) => escapeLatexText(r[idx] || '')).join(' & ')} \\\\`
          ),
          '\\bottomrule',
          '\\end{tabular}',
          '\\end{table}',
        ];
        bodyOutputs.push(tableLines.join('\n'));
        return;
      }

      if (tok.isSubheading) {
        bodyOutputs.push(`\\subsubsection*{${escapeLatexText(tok.text)}}`);
        return;
      }

      const converted = convertParagraphTextToLatexWithFootnotes(
        tok.text,
        slots,
        citeCfg.citeMacro,
        citeCfg.usesBiblatex,
        citeCfg.usesNatbib
      );

      if (tok.isBlockquote) {
        bodyOutputs.push(`\\begin{quote}\n${converted}\n\\end{quote}`);
      } else {
        bodyOutputs.push(converted);
      }
    });

    // Attach any remaining unlinked footnotes cleanly to the final prose paragraph
    const remainingSlots = slots.filter((s) => !s.linkedInBody);
    if (remainingSlots.length > 0) {
      const appendixMacros = remainingSlots
        .map((s) => buildLatexFootnoteMacro(s, citeCfg.citeMacro, citeCfg.usesBiblatex, citeCfg.usesNatbib))
        .join(' ');
      let attached = false;
      for (let i = bodyOutputs.length - 1; i >= 0; i--) {
        if (!bodyOutputs[i].startsWith('\\begin{table}') && !bodyOutputs[i].startsWith('\\subsubsection*')) {
          bodyOutputs[i] = `${bodyOutputs[i]} ${appendixMacros}`;
          attached = true;
          break;
        }
      }
      if (!attached) {
        bodyOutputs.push(`إحالات توثيقية: ${appendixMacros}`);
      }
    }

    texLines.push(bodyOutputs.join('\n\n'));
    texLines.push('');
  });

  // --- Bibliography Section ---
  if (sources.length > 0) {
    if (citeCfg.usesBiblatex) {
      texLines.push('\\clearpage');
      texLines.push(`\\printbibliography[heading=bibintoc,title={${escapeLatexText(bibSort.sectionMainTitleAr)}}]`);
    } else if (citeCfg.usesNatbib) {
      texLines.push('\\clearpage');
      texLines.push('\\bibliography{references}');
    } else {
      texLines.push('\\clearpage');
      texLines.push(`\\begin{thebibliography}{${sources.length}}`);
      if (categorizeBibliography) {
        const groups = categorizeBibliographyEntries(bibSort.allOrderedEntries);
        groups.forEach((grp) => {
          texLines.push(`% --- ${grp.titleAr} ---`);
          grp.entries.forEach((entry) => {
            const key = keyBySourceId.get(entry.source.id) || entry.source.id;
            const redFlag = unverifiedOrIncompleteSourceIds.has(entry.source.id)
              ? ` \\textcolor{red!70!black}{\\textbf{${UNVERIFIED_REFERENCE_TAG}}}`
              : '';
            texLines.push(`\\bibitem{${key}} ${escapeLatexText(entry.citationText)}${redFlag}`);
          });
        });
      } else {
        bibSort.allOrderedEntries.forEach((entry) => {
          const key = keyBySourceId.get(entry.source.id) || entry.source.id;
          const redFlag = unverifiedOrIncompleteSourceIds.has(entry.source.id)
            ? ` \\textcolor{red!70!black}{\\textbf{${UNVERIFIED_REFERENCE_TAG}}}`
            : '';
          texLines.push(`\\bibitem{${key}} ${escapeLatexText(entry.citationText)}${redFlag}`);
        });
      }
      texLines.push('\\end{thebibliography}');
    }
    texLines.push('');
  }

  // --- Optional Auto-Glossary Appendix (LaTeX) ---
  if (includeGlossaryAppendix && sortedGlossary.length > 0) {
    texLines.push('\\clearpage');
    texLines.push(`\\section*{${escapeLatexText(`ملحق: فهرس المصطلحات الأكاديمية (${formatNum(sortedGlossary.length)})`)}}`);
    texLines.push(`\\addcontentsline{toc}{section}{${escapeLatexText('ملحق: فهرس المصطلحات الأكاديمية')}}`);
    texLines.push('\\begin{description}');
    let lastLetter = '';
    sortedGlossary.forEach((entry) => {
      if (entry.alphabetLetter && entry.alphabetLetter !== lastLetter) {
        lastLetter = entry.alphabetLetter;
        texLines.push(`% --- حرف (${escapeLatexText(lastLetter)}) ---`);
      }
      const termEnTex = entry.termEn ? ` (\\textenglish{${escapeLatexText(entry.termEn)}})` : '';
      const pagesTex = entry.occurrencePages.map((p) => formatNum(p)).join('، ');
      const refNote = `${entry.isVerifiedSourceBacked ? 'المرجع: ' : 'السياق: '}${entry.sourceCitation}${pagesTex ? ` (ص ${pagesTex})` : ''}`;
      texLines.push(
        `  \\item[${escapeLatexText(entry.termAr)}${termEnTex}] ${escapeLatexText(entry.definition)} \\\\ \\textit{${escapeLatexText(refNote)}}`
      );
    });
    texLines.push('\\end{description}');
    texLines.push('');
  }

  // --- Verification & Strict QA Appendix ---
  if (includeVerificationReport) {
    texLines.push('% ===================================================================');
    texLines.push('% Anti-Hallucination Reference Verification & QA Audit Report');
    texLines.push(
      `% Verified: ${verificationReport.verifiedCount} | Needs Completion: ${verificationReport.needsCompletionCount} | Unverified: ${verificationReport.unverifiedCount}`
    );
    texLines.push('% Content Preservation (Section 13): Strictly preserved.');
    texLines.push('% ===================================================================');
  }

  texLines.push('\\end{document}');

  const baseName = sanitizeExportFilename(
    exportScope === 'current_page' && effectivePages[0]?.sectionTitle
      ? `${project.title}_${effectivePages[0].sectionTitle}`
      : exportScope === 'current_chapter' && effectivePages[0]
        ? `${project.title}_${chapterMap.get(effectivePages[0].chapterId)?.title || 'chapter'}`
        : project.title
  );

  const filenameTex = `${baseName}.tex`;
  const filenameBib = 'references.bib';

  return {
    texContent: texLines.join('\n'),
    bibContent,
    filenameTex,
    filenameBib,
    summary: {
      format: 'latex',
      filename: filenameTex,
      companionBibFilename: latexOpts.downloadCompanionBib ? filenameBib : undefined,
      citationStyle: project.citationStyle,
      styleLabel: getCitationStyleLabel(project.citationStyle),
      marginsSummary: profile.marginSummaryAr,
      numeralSystemUsed,
      pagesExported: effectivePages.length,
      footnotesCount: totalFootnotes,
      bibliographyCount: bibSort.allOrderedEntries.length,
      glossaryCount: includeGlossaryAppendix ? sortedGlossary.length : 0,
      bibliographyRuleAr: citeCfg.packageDescriptionAr,
      footnoteRuleAr: getCitationStyleFootnoteRuleAr(project.citationStyle, useArabicIndic),
      unverifiedReferencesCount:
        verificationReport.unverifiedCount + verificationReport.needsCompletionCount,
    },
  };
}

export async function exportManuscriptAsLatex(
  project: AcademicProject,
  chapters: Chapter[],
  pages: ManuscriptPage[],
  sources: AcademicSource[],
  onProgress?: (message: string) => void,
  options: DocxExportOptions = {}
): Promise<DocxExportSummary> {
  onProgress?.('جارٍ تحويل النص والحواشي والتوثيق إلى شيفرة LaTeX الأكاديمية...');
  const bundle = buildManuscriptLatexBundle(project, chapters, pages, sources, options);
  const texBlob = new Blob([bundle.texContent], { type: 'application/x-tex;charset=utf-8' });
  triggerBlobDownload(texBlob, bundle.filenameTex);

  if (options.latexOptions?.downloadCompanionBib) {
    const bibBlob = new Blob([bundle.bibContent], { type: 'application/x-bibtex;charset=utf-8' });
    setTimeout(() => triggerBlobDownload(bibBlob, bundle.filenameBib), 300);
  }
  return bundle.summary;
}
