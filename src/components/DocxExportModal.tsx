import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileCode2,
  FileDown,
  FileText,
  Hash,
  ListOrdered,
  Loader2,
  Quote,
  Ruler,
  X,
} from 'lucide-react';
import type {
  AcademicGlossaryEntry,
  AcademicProject,
  AcademicReviewSimulationResult,
  AcademicSource,
  Chapter,
  CitationStyle,
  ManuscriptPage,
} from '../types/academic';
import {
  buildReferenceVerificationReport,
  resolveFormattingProfile,
  UNVERIFIED_REFERENCE_TAG,
} from '../lib/academicFormatting';
import {
  CITATION_STYLE_OPTIONS,
  getCitationStyleLabel,
  normalizePageFootnotesForDisplay,
  sortBibliographyByStyle,
  toArabicIndic,
} from '../lib/citations';
import {
  buildManuscriptLatexBundle,
  getCitationStyleFootnoteRuleAr,
  type DocxExportOptions,
  type DocxExportSummary,
  type ExportFormat,
  type LaTeXExportOptions,
} from '../lib/exportManuscript';

interface DocxExportModalProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  initialFormat?: 'docx' | 'pdf' | 'latex';
  activeChapterId?: string;
  activePageId?: string;
  activeChapterTitle?: string;
  activePageTitle?: string;
  onClose: () => void;
  onChangeStyle: (style: CitationStyle) => Promise<void>;
  onExportDocx: (options: DocxExportOptions) => Promise<DocxExportSummary | undefined>;
  onExportPdf?: (options: DocxExportOptions) => Promise<DocxExportSummary | undefined>;
  onExportLatex?: (options: DocxExportOptions) => Promise<DocxExportSummary | undefined>;
  updatingStyle?: boolean;
  exporting?: boolean;
  exportingFormat?: ExportFormat | null;
  exportProgress?: string | null;
  glossaryEntries?: AcademicGlossaryEntry[];
  defaultIncludeGlossary?: boolean;
  activeChapterReviewReport?: AcademicReviewSimulationResult | null;
  onOpenAcademicReviewSimulator?: () => void;
  onOpenGlossaryExtractor?: () => void;
}

export const DocxExportModal: React.FC<DocxExportModalProps> = ({
  project,
  chapters,
  pages,
  sources,
  initialFormat = 'docx',
  activeChapterId,
  activePageId,
  activeChapterTitle,
  activePageTitle,
  onClose,
  onChangeStyle,
  onExportDocx,
  onExportPdf,
  onExportLatex,
  updatingStyle = false,
  exporting = false,
  exportingFormat = null,
  exportProgress = null,
  glossaryEntries = [],
  defaultIncludeGlossary,
  activeChapterReviewReport = null,
  onOpenAcademicReviewSimulator,
  onOpenGlossaryExtractor,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<'docx' | 'pdf' | 'latex'>(initialFormat);
  const [includeCoverAndIndex, setIncludeCoverAndIndex] = useState(true);
  const [includeAutoTocAndLists, setIncludeAutoTocAndLists] = useState(true);
  const [categorizeBibliography, setCategorizeBibliography] = useState(true);
  const [includeVerificationReport, setIncludeVerificationReport] = useState(true);
  const [includeGlossaryAppendix, setIncludeGlossaryAppendix] = useState<boolean>(
    () => defaultIncludeGlossary ?? glossaryEntries.length > 0
  );
  const [normalizeBeforeExport, setNormalizeBeforeExport] = useState(true);
  const [numeralFormat, setNumeralFormat] = useState<DocxExportOptions['numeralFormat']>('style_default');
  const [bibliographyStyleMode, setBibliographyStyleMode] =
    useState<DocxExportOptions['bibliographyStyleMode']>('style_default');
  const [exportScope, setExportScope] = useState<NonNullable<LaTeXExportOptions['exportScope']>>('full_project');
  const [latexEngine, setLatexEngine] = useState<NonNullable<LaTeXExportOptions['latexEngine']>>('xelatex');
  const [citationPackage, setCitationPackage] =
    useState<NonNullable<LaTeXExportOptions['citationPackage']>>('auto_style');
  const [footnoteConversion, setFootnoteConversion] =
    useState<NonNullable<LaTeXExportOptions['footnoteConversion']>>('biblatex_cite');
  const [downloadCompanionBib, setDownloadCompanionBib] = useState(true);
  const [showLatexPreview, setShowLatexPreview] = useState(false);
  const [copiedLatex, setCopiedLatex] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<DocxExportSummary | null>(null);

  const profile = useMemo(
    () => resolveFormattingProfile(project.citationStyle, project.formattingConfig),
    [project.citationStyle, project.formattingConfig]
  );

  const orderedPages = useMemo(() => {
    const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
    return [...pages].sort((a, b) => {
      const ca = chapterOrder.get(a.chapterId) ?? 9999;
      const cb = chapterOrder.get(b.chapterId) ?? 9999;
      if (ca !== cb) return ca - cb;
      return a.pageNumber - b.pageNumber;
    });
  }, [chapters, pages]);

  const isSequenceStyle =
    project.citationStyle === 'ieee' ||
    project.citationStyle === 'vancouver' ||
    project.citationStyle === 'ama' ||
    project.citationStyle === 'acs';

  const effectiveArabicNumerals =
    numeralFormat === 'arabic_indic'
      ? true
      : numeralFormat === 'western'
        ? false
        : !isSequenceStyle;

  const formatNum = (n: number) => (effectiveArabicNumerals ? toArabicIndic(n) : String(n));

  const bibSort = useMemo(
    () =>
      sortBibliographyByStyle(
        sources,
        orderedPages,
        project.citationStyle,
        effectiveArabicNumerals
      ),
    [sources, orderedPages, project.citationStyle, effectiveArabicNumerals]
  );

  const verificationReport = useMemo(
    () =>
      buildReferenceVerificationReport(
        project,
        chapters,
        orderedPages,
        sources
      ),
    [project, chapters, orderedPages, sources]
  );

  const totalFootnotesCount = useMemo(
    () =>
      orderedPages.reduce(
        (sum, pg) =>
          sum +
          normalizePageFootnotesForDisplay(pg.footnotes, project.citationStyle, sources).length,
        0
      ),
    [orderedPages, project.citationStyle, sources]
  );

  const sampleFootnotes = useMemo(() => {
    const collected: Array<{ pageNum: number; marker: string; text: string; isArabic: boolean }> = [];
    for (let pIdx = 0; pIdx < orderedPages.length; pIdx++) {
      const pg = orderedPages[pIdx];
      const fns = normalizePageFootnotesForDisplay(pg.footnotes, project.citationStyle, sources);
      for (let fIdx = 0; fIdx < fns.length; fIdx++) {
        const fn = fns[fIdx];
        const marker =
          project.citationStyle === 'ieee'
            ? `[${collected.length + 1}]`
            : effectiveArabicNumerals
              ? `(${toArabicIndic(fIdx + 1)})`
              : `(${fIdx + 1})`;
        collected.push({
          pageNum: pIdx + 1,
          marker,
          text: fn.text,
          isArabic: /[\u0600-\u06FF]/.test(fn.text),
        });
        if (collected.length >= 3) return collected;
      }
    }
    return collected;
  }, [orderedPages, project.citationStyle, sources, effectiveArabicNumerals]);

  const showPrefixNumbers =
    bibliographyStyleMode === 'numbered'
      ? true
      : bibliographyStyleMode === 'unnumbered_hanging'
        ? false
        : bibSort.defaultNumbered;

  const footnoteRuleSummary = useMemo(
    () => getCitationStyleFootnoteRuleAr(project.citationStyle, effectiveArabicNumerals),
    [project.citationStyle, effectiveArabicNumerals]
  );

  const runningHeadRuleLabel = useMemo(() => {
    switch (profile.runningHeadFormat) {
      case 'apa_title_page':
        return 'عنوان البحث + رقم الصفحة التلقائي في الرأس العلوي (APA 7)';
      case 'mla_author_page':
        return 'اسم الباحث + رقم الصفحة في الزاوية العليا (MLA 9)';
      case 'chicago_chapter':
        return 'رأس توثيقي هادئ مع حواشٍ سفلية تفصيلية (Chicago 17th)';
      case 'arabic_chapter':
      default:
        return 'عنوان البحث والباحث في الرأس + ترقيم الصفحات المتسلسل في التذييل';
    }
  }, [profile.runningHeadFormat]);

  const previewEntries = useMemo(() => bibSort.allOrderedEntries.slice(0, 6), [bibSort]);

  const buildCurrentOptions = (): DocxExportOptions => ({
    includeCoverAndIndex,
    includeAutoTocAndLists,
    categorizeBibliography,
    includeVerificationReport,
    includeGlossaryAppendix: includeGlossaryAppendix && glossaryEntries.length > 0,
    glossaryEntries,
    numeralFormat,
    bibliographyStyleMode,
    normalizeBeforeExport,
    latexOptions: {
      exportScope,
      targetChapterId: activeChapterId,
      targetPageId: activePageId,
      latexEngine,
      citationPackage,
      footnoteConversion,
      downloadCompanionBib,
    },
  });

  const latexPreviewBundle = useMemo(() => {
    if (selectedFormat !== 'latex' || !showLatexPreview || orderedPages.length === 0) return null;
    return buildManuscriptLatexBundle(project, chapters, orderedPages, sources, {
      includeCoverAndIndex,
      includeAutoTocAndLists,
      categorizeBibliography,
      includeVerificationReport,
      includeGlossaryAppendix: includeGlossaryAppendix && glossaryEntries.length > 0,
      glossaryEntries,
      numeralFormat,
      bibliographyStyleMode,
      normalizeBeforeExport,
      latexOptions: {
        exportScope,
        targetChapterId: activeChapterId,
        targetPageId: activePageId,
        latexEngine,
        citationPackage,
        footnoteConversion,
        downloadCompanionBib,
      },
    });
  }, [
    selectedFormat,
    showLatexPreview,
    orderedPages,
    project,
    chapters,
    sources,
    includeCoverAndIndex,
    includeAutoTocAndLists,
    categorizeBibliography,
    includeVerificationReport,
    includeGlossaryAppendix,
    glossaryEntries,
    numeralFormat,
    bibliographyStyleMode,
    normalizeBeforeExport,
    exportScope,
    activeChapterId,
    activePageId,
    latexEngine,
    citationPackage,
    footnoteConversion,
    downloadCompanionBib,
  ]);

  const handleCopyLatex = async () => {
    if (!latexPreviewBundle?.texContent) return;
    try {
      await navigator.clipboard.writeText(latexPreviewBundle.texContent);
      setCopiedLatex(true);
      setTimeout(() => setCopiedLatex(false), 1800);
    } catch {
      // Clipboard fallback skipped silently
    }
  };

  const handleExportFormat = async (targetFormat: 'docx' | 'pdf' | 'latex') => {
    setSelectedFormat(targetFormat);
    setCompletedSummary(null);
    const opts = buildCurrentOptions();
    const summary =
      targetFormat === 'latex' && onExportLatex
        ? await onExportLatex(opts)
        : targetFormat === 'pdf' && onExportPdf
          ? await onExportPdf(opts)
          : await onExportDocx(opts);
    if (summary) {
      setCompletedSummary(summary);
    }
  };

  const isBusy =
    exporting ||
    exportingFormat === 'docx' ||
    exportingFormat === 'pdf' ||
    exportingFormat === 'latex';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="docx-export-modal-title"
      dir="rtl"
    >
      <div className="bg-[#FBF9F5] border border-stone-300 rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-white border-b border-stone-200 px-6 py-4 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              <h2 id="docx-export-modal-title" className="text-base font-bold text-stone-900 truncate">
                مركز التصدير الأكاديمي الجاهز للنشر (Word / PDF / LaTeX)
              </h2>
            </div>
            <p className="text-xs text-stone-500 truncate tabular-nums">
              {project.title} · {formatNum(orderedPages.length)} صفحة · {formatNum(totalFootnotesCount)} حاشية موثّقة · {formatNum(sources.length)} مرجعاً
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="إغلاق نافذة التصدير"
            className="p-2 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-md transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Format Switcher + Active Citation Style Selector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bg-white border border-stone-200 rounded-md p-4 space-y-2.5">
              <span className="text-xs font-bold text-stone-900 block">
                صيغة الملف المصدّر
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSelectedFormat('docx')}
                  className={`p-2.5 rounded border text-right transition-colors cursor-pointer disabled:opacity-50 ${
                    selectedFormat === 'docx'
                      ? 'bg-[#1E3A8A]/8 border-[#1E3A8A] text-[#1E3A8A]'
                      : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>Word (.docx)</span>
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                    حواشٍ سفلية أصلية (OOXML) قابلة للتحرير
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isBusy || !onExportPdf}
                  onClick={() => setSelectedFormat('pdf')}
                  className={`p-2.5 rounded border text-right transition-colors cursor-pointer disabled:opacity-50 ${
                    selectedFormat === 'pdf'
                      ? 'bg-red-900/8 border-red-900 text-red-900'
                      : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <FileDown className="w-3.5 h-3.5 shrink-0" />
                    <span>PDF (.pdf)</span>
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                    نسخة A4 ثابتة التنسيق جاهزة للتقديم
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isBusy || !onExportLatex}
                  onClick={() => setSelectedFormat('latex')}
                  className={`p-2.5 rounded border text-right transition-colors cursor-pointer disabled:opacity-50 ${
                    selectedFormat === 'latex'
                      ? 'bg-emerald-900/8 border-emerald-800 text-emerald-900'
                      : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span>LaTeX (.tex)</span>
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                    تحويل صارم للحواشي وBibLaTeX للمجلات وOverleaf
                  </div>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-stone-200 rounded-md p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <label htmlFor="docx-modal-style" className="text-xs font-bold text-stone-900 block">
                  معيار التوثيق الأكاديمي المعتمد
                </label>
                <p className="text-[11px] text-stone-500">
                  يضبط أسلوب الحواشي السفلية والهوامش وترتيب المراجع في Word وPDF وLaTeX تلقائياً.
                </p>
              </div>
              <select
                id="docx-modal-style"
                value={project.citationStyle}
                disabled={updatingStyle || isBusy}
                onChange={(e) => void onChangeStyle(e.target.value as CitationStyle)}
                className="w-full px-3 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] cursor-pointer disabled:opacity-50"
              >
                {CITATION_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Dedicated Academic LaTeX Strict Configuration Panel */}
          {selectedFormat === 'latex' && (
            <div className="bg-white border border-emerald-800/30 rounded-md p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                  <FileCode2 className="w-4 h-4 shrink-0" />
                  <span>إعدادات النشر الأكاديمي الصارم بصيغة LaTeX (.tex + .bib)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLatexPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/8 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>{showLatexPreview ? 'إخفاء معاينة شيفرة LaTeX' : 'معاينة شيفرة .tex قبل التنزيل'}</span>
                </button>
              </div>

              {/* Scope Selector: Full Project / Current Chapter / Current Page */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-stone-700 block">
                  نطاق التصدير بصيغة LaTeX
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setExportScope('full_project')}
                    className={`p-2 rounded border text-right cursor-pointer transition-colors ${
                      exportScope === 'full_project'
                        ? 'bg-emerald-900/8 border-emerald-800 text-emerald-950 font-bold'
                        : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div>كامل المشروع ({formatNum(orderedPages.length)} صفحة)</div>
                    <div className="text-[10px] text-stone-500 font-normal mt-0.5">
                      مستند book/article كامل مع الغلاف والفهارس والمراجع
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || !activeChapterId}
                    onClick={() => setExportScope('current_chapter')}
                    className={`p-2 rounded border text-right cursor-pointer transition-colors disabled:opacity-45 ${
                      exportScope === 'current_chapter'
                        ? 'bg-emerald-900/8 border-emerald-800 text-emerald-950 font-bold'
                        : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="truncate">
                      الفصل الحالي{activeChapterTitle ? `: ${activeChapterTitle}` : ''}
                    </div>
                    <div className="text-[10px] text-stone-500 font-normal mt-0.5">
                      تصدير صفحات الفصل النشط مع مراجعها الخاصة
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || !activePageId}
                    onClick={() => setExportScope('current_page')}
                    className={`p-2 rounded border text-right cursor-pointer transition-colors disabled:opacity-45 ${
                      exportScope === 'current_page'
                        ? 'bg-emerald-900/8 border-emerald-800 text-emerald-950 font-bold'
                        : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="truncate">
                      الصفحة الحالية فقط{activePageTitle ? `: ${activePageTitle}` : ''}
                    </div>
                    <div className="text-[10px] text-stone-500 font-normal mt-0.5">
                      ورقة بحثية مستقلة للصفحة النشطة وحواشيها
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-stone-700 block">محرك التصفيف (TeX Engine)</span>
                  <select
                    value={latexEngine}
                    disabled={isBusy}
                    onChange={(e) =>
                      setLatexEngine(e.target.value as NonNullable<LaTeXExportOptions['latexEngine']>)
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-emerald-800"
                  >
                    <option value="xelatex">XeLaTeX + Polyglossia (مستحسن للعربية ثنائية اللغة)</option>
                    <option value="lualatex">LuaLaTeX + Babel (bidi &amp; HarfBuzz)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-stone-700 block">حزمة التوثيق الأكاديمي</span>
                  <select
                    value={citationPackage}
                    disabled={isBusy}
                    onChange={(e) =>
                      setCitationPackage(e.target.value as NonNullable<LaTeXExportOptions['citationPackage']>)
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-emerald-800"
                  >
                    <option value="auto_style">تلقائي صارم حسب معيار المشروع ({getCitationStyleLabel(project.citationStyle)})</option>
                    <option value="biblatex_biber">BibLaTeX + Biber (\autocite / \footcite)</option>
                    <option value="natbib">Natbib القياسي (\citep / \citet للمجلات)</option>
                    <option value="inline_footnotes">حواشٍ سفلية مضمّنة + thebibliography</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-stone-700 block">تحويل الحواشي السفلية</span>
                  <select
                    value={footnoteConversion}
                    disabled={isBusy}
                    onChange={(e) =>
                      setFootnoteConversion(e.target.value as NonNullable<LaTeXExportOptions['footnoteConversion']>)
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-emerald-800"
                  >
                    <option value="biblatex_cite">تحويل تلقائي إلى أوامر استشهاد (\autocite / \footcite)</option>
                    <option value="latex_footnotes">تحويل إلى حاشية نصية كاملة (\footnote{'{...}'})</option>
                  </select>
                </label>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadCompanionBib}
                  onChange={(e) => setDownloadCompanionBib(e.target.checked)}
                  disabled={isBusy}
                  className="rounded border-stone-300 text-emerald-800 focus:ring-emerald-800"
                />
                <span>
                  تنزيل ملف المراجع المرافق <code className="font-mono text-[11px] bg-stone-100 px-1 rounded">references.bib</code> بشكل منفصل مع تضمين <code className="font-mono text-[11px] bg-stone-100 px-1 rounded">filecontents*</code> داخل <code className="font-mono text-[11px] bg-stone-100 px-1 rounded">.tex</code>
                </span>
              </label>

              {showLatexPreview && latexPreviewBundle && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-stone-600">
                    <span className="font-mono">
                      {latexPreviewBundle.filenameTex} · {formatNum(latexPreviewBundle.summary.pagesExported)} ص ·{' '}
                      {formatNum(latexPreviewBundle.summary.footnotesCount)} حاشية
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyLatex()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:bg-stone-100 cursor-pointer"
                    >
                      {copiedLatex ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLatex ? 'تم النسخ' : 'نسخ الشيفرة'}</span>
                    </button>
                  </div>
                  <pre
                    dir="ltr"
                    className="p-3 bg-stone-950 text-stone-100 rounded text-[11px] font-mono leading-relaxed max-h-[240px] overflow-auto text-left"
                  >
                    {latexPreviewBundle.texContent.slice(0, 8000)}
                    {latexPreviewBundle.texContent.length > 8000 ? '\n% ... (truncated in preview — full code included in downloaded .tex file)' : ''}
                  </pre>
                </div>
              )}
            </div>
          )}

          {/* 3-Column Auto-Applied Formatting Rules Matrix */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. Margins & Typography */}
            <div className="bg-white border border-stone-200 rounded-md p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1E3A8A] border-b border-stone-100 pb-2">
                <Ruler className="w-4 h-4 shrink-0" />
                <span>١. الهوامش والأبعاد (A4)</span>
              </div>
              <dl className="space-y-1.5 text-[11px] text-stone-700">
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-500">أعلى / أسفل</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNum(profile.marginTopCm)} / {formatNum(profile.marginBottomCm)} سم
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-500">يمين (تجليد) / يسار</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNum(profile.marginRightCm)} / {formatNum(profile.marginLeftCm)} سم
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-500">الخط والتباعد</dt>
                  <dd className="font-semibold tabular-nums">
                    {profile.docxFont} ({formatNum(profile.fontSizePt)} pt) · {formatNum(profile.lineSpacing)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-500">الحواشي / المعلّقة</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatNum(profile.footnoteFontSizePt)} pt · {formatNum(profile.hangingIndentCm)} سم
                  </dd>
                </div>
              </dl>
            </div>

            {/* 2. Automatic Footnotes & Running Head */}
            <div className="bg-white border border-stone-200 rounded-md p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#78350F] border-b border-stone-100 pb-2">
                <Hash className="w-4 h-4 shrink-0" />
                <span>٢. الحواشي التلقائية والترقيم</span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-stone-700 leading-relaxed">
                <li>{footnoteRuleSummary}</li>
                <li>ربط العلامات داخل المتن بحواشي أسفل الصفحة تلقائياً دون فقدان أي مرجع.</li>
                <li>{runningHeadRuleLabel}.</li>
              </ul>
            </div>

            {/* 3. End Bibliography Ordering */}
            <div className="bg-white border border-stone-200 rounded-md p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1E3A8A] border-b border-stone-100 pb-2">
                <ListOrdered className="w-4 h-4 shrink-0" />
                <span>٣. ترتيب المراجع في الخاتمة</span>
              </div>
              <p className="text-[11px] text-stone-700 leading-relaxed">
                {bibSort.sortRuleDescriptionAr}
              </p>
              <div className="pt-1 border-t border-stone-100 flex items-center justify-between text-[11px] text-stone-600 tabular-nums">
                <span>عربية: {formatNum(bibSort.arabicEntries.length)}</span>
                <span aria-hidden="true">·</span>
                <span>أجنبية: {formatNum(bibSort.foreignEntries.length)}</span>
                <span aria-hidden="true">·</span>
                <span>حواشٍ: {formatNum(totalFootnotesCount)}</span>
              </div>
            </div>
          </div>

          {/* Export Configuration Controls */}
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-4">
            <h3 className="text-xs font-bold text-stone-900 border-b border-stone-100 pb-2">
              إعدادات الإخراج والترقيم المشتركة لـ Word وPDF
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="text-[11px] font-semibold text-stone-700 block">نظام الأرقام في الصفحات والحواشي</span>
                <select
                  value={numeralFormat}
                  onChange={(e) => setNumeralFormat(e.target.value as DocxExportOptions['numeralFormat'])}
                  disabled={isBusy}
                  className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                >
                  <option value="style_default">
                    تلقائي حسب النمط ({project.citationStyle === 'ieee' ? 'أرقام 1, 2, 3' : 'أرقام عربية ١، ٢، ٣'})
                  </option>
                  <option value="arabic_indic">أرقام عربية هندية (١، ٢، ٣...)</option>
                  <option value="western">أرقام لاتينية قياسية (1, 2, 3...)</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[11px] font-semibold text-stone-700 block">ترقيم قائمة المراجع النهائية</span>
                <select
                  value={bibliographyStyleMode}
                  onChange={(e) =>
                    setBibliographyStyleMode(e.target.value as DocxExportOptions['bibliographyStyleMode'])
                  }
                  disabled={isBusy}
                  className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                >
                  <option value="style_default">
                    افتراضي {getCitationStyleLabel(project.citationStyle)} (
                    {bibSort.defaultNumbered ? 'مرقم' : 'مسافة معلّقة دون أرقام'})
                  </option>
                  <option value="numbered">ترقيم متسلسل أمام كل مرجع</option>
                  <option value="unnumbered_hanging">مسافة بادئة معلّقة فقط (دون أرقام)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs text-stone-800">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCoverAndIndex}
                  onChange={(e) => setIncludeCoverAndIndex(e.target.checked)}
                  disabled={isBusy}
                  className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                <span>تضمين صفحة الغلاف الأكاديمية وفهرس الكتاب العلمي</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAutoTocAndLists}
                  onChange={(e) => setIncludeAutoTocAndLists(e.target.checked)}
                  disabled={isBusy}
                  className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                <span>تضمين فهرس المحتويات الآلي وقوائم الجداول والأشكال والاختصارات</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={categorizeBibliography}
                  onChange={(e) => setCategorizeBibliography(e.target.checked)}
                  disabled={isBusy}
                  className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                <span>تصنيف قائمة المراجع في الخاتمة (كتب، دوريات، رسائل، تقارير رسمية، مراكز فكر)</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeVerificationReport}
                  onChange={(e) => setIncludeVerificationReport(e.target.checked)}
                  disabled={isBusy}
                  className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                <span>إرفاق تقرير التحقق المرجعي وقائمة فحص الجودة في نهاية الملف</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer md:col-span-2">
                <input
                  type="checkbox"
                  checked={normalizeBeforeExport}
                  onChange={(e) => setNormalizeBeforeExport(e.target.checked)}
                  disabled={isBusy}
                  className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                <span>توحيد النصوص والحواشي وعلامات التنصيص «...» واتجاه النص الثنائي اللغة دون حذف المحتوى</span>
              </label>

              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeGlossaryAppendix && glossaryEntries.length > 0}
                    onChange={(e) => setIncludeGlossaryAppendix(e.target.checked)}
                    disabled={isBusy || glossaryEntries.length === 0}
                    className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                  />
                  <span>
                    إضافة <strong>ملحق فهرس المصطلحات الأكاديمية</strong> مرتباً أبجدياً (
                    {glossaryEntries.length > 0
                      ? `${formatNum(glossaryEntries.length)} مصطلح مستخلص`
                      : 'لم يُستخلص الفهرس بعد'}
                    )
                  </span>
                </label>
                {onOpenGlossaryExtractor && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGlossaryExtractor();
                    }}
                    className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                  >
                    {glossaryEntries.length > 0 ? 'مراجعة الفهرس وتعديله' : 'توليد الفهرس الآن'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Pre-Export Active Chapter Academic Review Simulator Status */}
          <div className="bg-[#FBF9F5] border border-stone-200 rounded-md p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-bold text-[#1C1917]">
                محاكي المراجعة الأكاديمية للفصل النشط{activeChapterTitle ? ` (${activeChapterTitle})` : ''}
              </div>
              {activeChapterReviewReport ? (
                <p className="text-[11px] text-stone-700">
                  {activeChapterReviewReport.standardLabel} · الجاهزية:{' '}
                  <strong className="text-[#1E3A8A] tabular-nums">
                    {formatNum(activeChapterReviewReport.overallReadinessScore)}٪
                  </strong>{' '}
                  · ثغرات توثيق: {formatNum(activeChapterReviewReport.citationWeaknesses.length)} · فجوات حجج:{' '}
                  {formatNum(activeChapterReviewReport.argumentGaps.length)}
                </p>
              ) : (
                <p className="text-[11px] text-stone-600">
                  لم تُجرَ محاكاة مراجعة مؤسسية (مثل معايير جامعة عين شمس) لهذا الفصل قبل التصدير بعد.
                </p>
              )}
            </div>
            {onOpenAcademicReviewSimulator && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAcademicReviewSimulator();
                }}
                className="px-3 py-1.5 text-[11px] font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                {activeChapterReviewReport ? 'عرض تقرير المراجعة' : 'تشغيل مراجعة الفصل قبل التصدير'}
              </button>
            )}
          </div>

          {/* Pre-Export Reference Verification & QA Readiness Strip */}
          <div
            className={`border rounded-md p-3.5 text-xs space-y-1.5 ${
              verificationReport.unverifiedCount + verificationReport.needsCompletionCount > 0
                ? 'bg-red-50/70 border-red-200 text-stone-900'
                : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span className="inline-flex items-center gap-1.5">
                {verificationReport.unverifiedCount + verificationReport.needsCompletionCount > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-[#B91C1C]" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                )}
                <span>حالة التحقق الببليوغرافي وجاهزية التصدير العلمي</span>
              </span>
              <span className="tabular-nums text-[11px]">
                موثّق مكتمل: {formatNum(verificationReport.verifiedCount)} · ناقص: {formatNum(verificationReport.needsCompletionCount)} · يحتاج تحققاً:{' '}
                <strong className="text-[#B91C1C]">{formatNum(verificationReport.unverifiedCount)}</strong>
              </span>
            </div>
            {verificationReport.unverifiedCount + verificationReport.needsCompletionCount > 0 ? (
              <p className="text-[11px] text-[#B91C1C] leading-relaxed">
                تنبيه مكافحة الهلوسة: توجد {formatNum(verificationReport.unverifiedCount + verificationReport.needsCompletionCount)} مراجع ناقصة البيانات؛ سيُدرج بجوارها الوسم الأحمر{' '}
                <strong>{UNVERIFIED_REFERENCE_TAG}</strong> في الملف المصدّر دون اختلاق أي بيانات.
              </p>
            ) : (
              <p className="text-[11px] text-emerald-800">
                كافة المراجع مكتملة الحقول الببليوغرافية ومهيأة للتصدير الأكاديمي دون ملاحظات تحقق.
              </p>
            )}
          </div>

          {/* Live Preview of Synchronized Footnotes */}
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
                <Quote className="w-4 h-4 text-[#1E3A8A]" />
                <span>معاينة تنسيق الحواشي السفلية المتصلة بصفحات البحث</span>
              </div>
              <span className="text-[11px] text-stone-500 tabular-nums">
                إجمالي الحواشي: {formatNum(totalFootnotesCount)}
              </span>
            </div>

            {sampleFootnotes.length === 0 ? (
              <p className="text-xs text-stone-500 py-2">
                لا توجد حواشٍ سفلية مدونة بعد في صفحات المسودة؛ سيهيئ المستند مواضع الحواشي تلقائياً عند إضافتها.
              </p>
            ) : (
              <div className="space-y-1.5">
                {sampleFootnotes.map((fn, idx) => (
                  <div
                    key={`${fn.pageNum}-${idx}`}
                    dir={fn.isArabic ? 'rtl' : 'ltr'}
                    className={`px-3 py-2 bg-[#FBF9F5] border border-stone-200/80 rounded text-[11px] text-stone-800 leading-relaxed flex items-baseline gap-2 ${
                      fn.isArabic ? 'text-right' : 'text-left'
                    }`}
                  >
                    <span className="font-bold text-[#1E3A8A] shrink-0 tabular-nums">
                      {fn.marker}
                    </span>
                    <span className="flex-1">{fn.text}</span>
                    <span className="text-[10px] text-stone-400 shrink-0 tabular-nums" dir="rtl">
                      ص {formatNum(fn.pageNum)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Preview of Style-Sorted Bibliography */}
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
                <BookOpen className="w-4 h-4 text-[#78350F]" />
                <span>معاينة ترتيب قائمة المراجع في نهاية الملف ({bibSort.sectionMainTitleAr})</span>
              </div>
              <span className="text-[11px] text-stone-500 tabular-nums">
                عرض {formatNum(previewEntries.length)} من أصل {formatNum(bibSort.allOrderedEntries.length)}
              </span>
            </div>

            {previewEntries.length === 0 ? (
              <p className="text-xs text-stone-500 py-3">
                لا توجد مراجع مضافة إلى مكتبة المشروع بعد؛ سيُصدّر المتن والحواشي مع صفحة مراجع جاهزة للإدراج.
              </p>
            ) : (
              <ol className="space-y-2 text-xs text-stone-800">
                {previewEntries.map((entry, idx) => (
                  <li
                    key={entry.source.id}
                    dir={entry.language === 'ar' ? 'rtl' : 'ltr'}
                    className={`p-2.5 bg-[#FBF9F5] border border-stone-200/80 rounded leading-relaxed ${
                      entry.language === 'foreign' ? 'text-left' : 'text-right'
                    }`}
                  >
                    <div className="flex items-baseline gap-2">
                      {showPrefixNumbers && entry.prefixMarker && (
                        <span className="font-bold text-[#1E3A8A] shrink-0 tabular-nums">
                          {entry.prefixMarker}
                        </span>
                      )}
                      {!showPrefixNumbers && (
                        <span className="text-[10px] text-stone-400 shrink-0 tabular-nums">
                          #{idx + 1}
                        </span>
                      )}
                      <span className="flex-1">{entry.citationText}</span>
                    </div>
                    {bibSort.isSequenceBased && entry.firstCitedPageNumber !== null && (
                      <div className="mt-1 text-[10px] text-stone-500 tabular-nums" dir="rtl">
                        أول استشهاد: صفحة {formatNum(entry.firstCitedPageNumber)}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {completedSummary && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  تم تصدير ملف{' '}
                  {completedSummary.format === 'latex'
                    ? 'LaTeX (.tex)'
                    : completedSummary.format === 'pdf'
                      ? 'PDF (.pdf)'
                      : 'Word (.docx)'}{' '}
                  بنجاح وتنزيله باسم: {completedSummary.filename}
                  {completedSummary.companionBibFilename
                    ? ` + ${completedSummary.companionBibFilename}`
                    : ''}
                </div>
                <div className="text-[11px] text-emerald-800 tabular-nums">
                  الهوامش: {completedSummary.marginsSummary} · الصفحات: {formatNum(completedSummary.pagesExported)} · الحواشي المنسقة: {formatNum(completedSummary.footnotesCount)} · المراجع: {formatNum(completedSummary.bibliographyCount)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="bg-white border-t border-stone-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-stone-500">
            {exportProgress || 'ملفات قياسية متوافقة مع Microsoft Word وOverleaf/TeXLive ومعايير الطباعة A4.'}
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="px-4 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              إغلاق
            </button>

            {onExportLatex && (
              <button
                type="button"
                onClick={() => void handleExportFormat('latex')}
                disabled={isBusy || orderedPages.length === 0}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
                  selectedFormat === 'latex'
                    ? 'bg-emerald-900 text-white hover:bg-emerald-950'
                    : 'bg-white text-emerald-900 border border-emerald-800/40 hover:bg-emerald-900/8'
                }`}
              >
                {exportingFormat === 'latex' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileCode2 className="w-4 h-4" />
                )}
                <span>{exportingFormat === 'latex' ? 'جارٍ تصدير LaTeX...' : 'تصدير LaTeX (.tex)'}</span>
              </button>
            )}

            {onExportPdf && (
              <button
                type="button"
                onClick={() => void handleExportFormat('pdf')}
                disabled={isBusy || orderedPages.length === 0}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
                  selectedFormat === 'pdf'
                    ? 'bg-red-900 text-white hover:bg-red-950'
                    : 'bg-white text-red-900 border border-red-900/40 hover:bg-red-900/8'
                }`}
              >
                {exportingFormat === 'pdf' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileDown className="w-4 h-4" />
                )}
                <span>{exportingFormat === 'pdf' ? 'جارٍ تصدير PDF...' : 'تصدير PDF (.pdf)'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleExportFormat('docx')}
              disabled={isBusy || orderedPages.length === 0}
              className={`inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
                selectedFormat === 'docx'
                  ? 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                  : 'bg-white text-[#1E3A8A] border border-[#1E3A8A]/40 hover:bg-[#1E3A8A]/8'
              }`}
            >
              {exportingFormat === 'docx' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>{exportingFormat === 'docx' ? 'جارٍ تصدير Word...' : 'تصدير Word (.docx)'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
