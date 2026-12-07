import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignRight,
  CheckCircle2,
  FileDown,
  Loader2,
  Presentation,
  RotateCcw,
  Ruler,
  Save,
  ShieldCheck,
  Sparkles,
  Type as TypeIcon,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  AutoFormatResult,
  Chapter,
  CitationStyle,
  ManuscriptPage,
  ProjectFormattingConfig,
} from '../types/academic';
import {
  ACADEMIC_FONT_CHOICES,
  buildReferenceVerificationReport,
  CANONICAL_FORMATTING_PROFILES,
  extractProfileConfig,
  resolveFormattingProfile,
  UNVERIFIED_REFERENCE_TAG,
} from '../lib/academicFormatting';
import { CITATION_STYLE_OPTIONS, toArabicIndic } from '../lib/citations';

interface AutoFormatPanelProps {
  project: AcademicProject;
  pagesCount: number;
  hasActivePage: boolean;
  chapters?: Chapter[];
  pages?: ManuscriptPage[];
  sources?: AcademicSource[];
  onChangeStyleAndPreset: (style: CitationStyle) => Promise<void>;
  onSaveCustomConfig: (config: ProjectFormattingConfig) => Promise<void>;
  onAutoFormatCurrentPage: () => Promise<void>;
  onAutoFormatAllPages: () => Promise<void>;
  formattingLoading: boolean;
  batchFormatProgress: string | null;
  lastFormatResult: AutoFormatResult | null;
  onOpenDocxExporter?: () => void;
  onOpenLatexExporter?: () => void;
  onOpenPptxExporter?: () => void;
}

export const AutoFormatPanel: React.FC<AutoFormatPanelProps> = ({
  project,
  pagesCount,
  hasActivePage,
  chapters = [],
  pages = [],
  sources = [],
  onChangeStyleAndPreset,
  onSaveCustomConfig,
  onAutoFormatCurrentPage,
  onAutoFormatAllPages,
  formattingLoading,
  batchFormatProgress,
  lastFormatResult,
  onOpenDocxExporter,
  onOpenLatexExporter,
  onOpenPptxExporter,
}) => {
  const activeProfile = resolveFormattingProfile(project.citationStyle, project.formattingConfig);

  const [draftConfig, setDraftConfig] = useState<ProjectFormattingConfig>(() =>
    extractProfileConfig(activeProfile)
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  useEffect(() => {
    setDraftConfig(extractProfileConfig(resolveFormattingProfile(project.citationStyle, project.formattingConfig)));
  }, [project.id, project.citationStyle, project.formattingConfig]);

  const verificationReport = useMemo(
    () => buildReferenceVerificationReport(project, chapters, pages, sources),
    [project, chapters, pages, sources]
  );

  const handleResetToCanonical = async () => {
    const canonical = {
      ...extractProfileConfig(CANONICAL_FORMATTING_PROFILES[project.citationStyle]),
      targetInstitutionGuide: draftConfig.targetInstitutionGuide || '',
    };
    setDraftConfig(canonical);
    setSavingConfig(true);
    setSavedToast(null);
    try {
      await onSaveCustomConfig(canonical);
      setSavedToast(`تمت استعادة المعايير الأكاديمية القياسية لقالب ${activeProfile.shortLabel}.`);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveDraft = async () => {
    setSavingConfig(true);
    setSavedToast(null);
    try {
      await onSaveCustomConfig({
        ...draftConfig,
        targetInstitutionGuide: (draftConfig.targetInstitutionGuide || '').trim(),
        presetStyle: project.citationStyle,
        lastAutoFormattedAt: new Date().toISOString(),
      });
      setSavedToast('تم حفظ ضبط الهوامش والخطوط ودليل الجهة المستهدفة للمشروع.');
    } finally {
      setSavingConfig(false);
    }
  };

  const flaggedReferences = verificationReport.items.filter((item) => item.status !== 'verified');

  return (
    <div className="space-y-4">
      {/* 1. Smart Academic Auto-Format Command Card */}
      <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3.5">
        <div className="flex items-center justify-between border-b border-stone-100 pb-2.5">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-[#1E3A8A]" />
            <h3 className="text-xs font-bold text-stone-900">نظام التنسيق التلقائي الذكي</h3>
          </div>
          <span className="text-[11px] font-semibold text-[#78350F]">{activeProfile.shortLabel}</span>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="autoformat-style-select" className="block text-[11px] font-semibold text-stone-700">
            القالب الأكاديمي المعتمد للمشروع
          </label>
          <select
            id="autoformat-style-select"
            value={project.citationStyle}
            disabled={formattingLoading || savingConfig}
            onChange={(e) => void onChangeStyleAndPreset(e.target.value as CitationStyle)}
            className="w-full px-2.5 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] cursor-pointer disabled:opacity-50"
          >
            {CITATION_STYLE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Target Institution / Publisher Guide Input */}
        <div className="space-y-1.5">
          <label htmlFor="target-institution-guide" className="block text-[11px] font-semibold text-stone-700">
            دليل الجامعة / المجلة / دار النشر المستهدفة (اختياري)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="target-institution-guide"
              type="text"
              value={draftConfig.targetInstitutionGuide || ''}
              disabled={formattingLoading || savingConfig}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, targetInstitutionGuide: e.target.value }))
              }
              placeholder="مثال: دليل رسائل جامعة القاهرة / مجلة عالم الفكر"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] text-stone-800 bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => void handleSaveDraft()}
              disabled={savingConfig || formattingLoading}
              className="px-2.5 py-1.5 text-[11px] font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              اعتماد
            </button>
          </div>
          <p className="text-[10px] text-stone-500 leading-relaxed">
            الأولوية التنسيقية: دليل الجهة المستهدفة ثم نظام التوثيق المحدد دون خلط الأنظمة.
          </p>
        </div>

        {/* Canonical Standards Summary Matrix */}
        <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-2 text-[11px]">
          <div className="font-bold text-stone-900">{activeProfile.styleNameAr}</div>
          <dl className="grid grid-cols-1 gap-1.5 text-stone-700">
            <div className="flex items-baseline justify-between gap-2 border-b border-stone-200/70 pb-1">
              <dt className="text-stone-500 shrink-0">الهوامش</dt>
              <dd className="font-semibold text-left tabular-nums">
                أعلى {toArabicIndic(draftConfig.marginTopCm)} · أسفل {toArabicIndic(draftConfig.marginBottomCm)} · يمين{' '}
                {toArabicIndic(draftConfig.marginRightCm)} · يسار {toArabicIndic(draftConfig.marginLeftCm)} سم
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 border-b border-stone-200/70 pb-1">
              <dt className="text-stone-500 shrink-0">المسافات البادئة</dt>
              <dd className="font-semibold text-left tabular-nums">
                بادئة {toArabicIndic(draftConfig.firstLineIndentCm)} سم · معلّقة {toArabicIndic(draftConfig.hangingIndentCm)} سم
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <dt className="text-stone-500 shrink-0">الخط والتباعد</dt>
              <dd className="font-semibold text-left tabular-nums">
                {draftConfig.fontFamily} ({toArabicIndic(draftConfig.fontSizePt)} pt) · تباعد{' '}
                {toArabicIndic(draftConfig.lineSpacing)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => void onAutoFormatAllPages()}
            disabled={formattingLoading || pagesCount === 0}
            className="w-full py-2.5 px-3 bg-[#1E3A8A] text-white text-xs font-semibold rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
          >
            {formattingLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>
              {batchFormatProgress ||
                (formattingLoading
                  ? 'جارٍ تطبيق التنسيق التلقائي...'
                  : `تطبيق التنسيق التلقائي على كامل البحث (${toArabicIndic(pagesCount)} ص)`)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void onAutoFormatCurrentPage()}
            disabled={formattingLoading || !hasActivePage}
            className="w-full py-2 px-3 bg-[#FBF9F5] text-[#78350F] border border-[#78350F]/40 text-xs font-semibold rounded hover:bg-[#78350F]/10 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>تنسيق الصفحة الحالية ذكياً</span>
          </button>

          {onOpenDocxExporter && (
            <button
              type="button"
              onClick={onOpenDocxExporter}
              disabled={pagesCount === 0}
              className="w-full py-2 px-3 bg-white text-[#1E3A8A] border border-[#1E3A8A]/40 text-xs font-semibold rounded hover:bg-[#1E3A8A]/5 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>تصدير Word / PDF بالفهارس والهوامش التلقائية</span>
            </button>
          )}

          {onOpenLatexExporter && (
            <button
              type="button"
              onClick={onOpenLatexExporter}
              disabled={pagesCount === 0}
              className="w-full py-2 px-3 bg-white text-emerald-900 border border-emerald-800/40 text-xs font-semibold rounded hover:bg-emerald-900/5 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>تصدير LaTeX الأكاديمي (.tex / .bib)</span>
            </button>
          )}

          {onOpenPptxExporter && (
            <button
              type="button"
              onClick={onOpenPptxExporter}
              disabled={pagesCount === 0}
              className="w-full py-2 px-3 bg-white text-[#78350F] border border-[#78350F]/35 text-xs font-semibold rounded hover:bg-[#78350F]/5 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <Presentation className="w-3.5 h-3.5" />
              <span>تصدير عرض مناقشة أكاديمي (PPTX)</span>
            </button>
          )}
        </div>

        {lastFormatResult && (
          <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded space-y-2 text-[11px]">
            <div className="flex items-center justify-between text-emerald-900 font-bold">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                <span>تقرير التوافق الأكاديمي</span>
              </span>
              <span className="tabular-nums">{toArabicIndic(Math.round(lastFormatResult.structureScore))} / ١٠٠</span>
            </div>
            <ul className="space-y-1 text-emerald-900/90 list-disc pr-4">
              {lastFormatResult.appliedRules.map((rule, idx) => (
                <li key={idx} className="leading-relaxed">
                  {rule}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 2. Fine-Tuning Margins, Indents & Typography Inspector */}
      <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3.5">
        <div className="flex items-center justify-between border-b border-stone-100 pb-2">
          <div className="flex items-center gap-2">
            <Ruler className="w-4 h-4 text-[#78350F]" />
            <h4 className="text-xs font-bold text-stone-900">ضبط الهوامش والخطوط والمسافات البادئة</h4>
          </div>
          <button
            type="button"
            onClick={() => void handleResetToCanonical()}
            disabled={savingConfig || formattingLoading}
            title="استعادة المعايير القياسية للقالب"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A8A] hover:underline cursor-pointer disabled:opacity-45"
          >
            <RotateCcw className="w-3 h-3" />
            <span>افتراضي القالب</span>
          </button>
        </div>

        {/* Margins in cm */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-stone-700">الهوامش بالسنتيمتر (سم)</div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <label className="space-y-1">
              <span className="text-stone-500">الأعلى</span>
              <input
                type="number"
                step={0.1}
                min={1.0}
                max={5.0}
                value={draftConfig.marginTopCm}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, marginTopCm: Number(e.target.value) || 2.54 }))
                }
                className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">الأسفل</span>
              <input
                type="number"
                step={0.1}
                min={1.0}
                max={5.0}
                value={draftConfig.marginBottomCm}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, marginBottomCm: Number(e.target.value) || 2.54 }))
                }
                className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">اليمين (التجليد)</span>
              <input
                type="number"
                step={0.1}
                min={1.0}
                max={5.5}
                value={draftConfig.marginRightCm}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, marginRightCm: Number(e.target.value) || 2.54 }))
                }
                className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">اليسار</span>
              <input
                type="number"
                step={0.1}
                min={1.0}
                max={5.0}
                value={draftConfig.marginLeftCm}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, marginLeftCm: Number(e.target.value) || 2.54 }))
                }
                className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
              />
            </label>
          </div>
        </div>

        {/* Indents */}
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <label className="space-y-1">
            <span className="text-stone-600 font-medium">بادئة أول سطر (سم)</span>
            <input
              type="number"
              step={0.1}
              min={0}
              max={3.5}
              value={draftConfig.firstLineIndentCm}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, firstLineIndentCm: Math.max(0, Number(e.target.value) || 0) }))
              }
              className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
            />
          </label>
          <label className="space-y-1">
            <span className="text-stone-600 font-medium">بادئة معلّقة للمراجع (سم)</span>
            <input
              type="number"
              step={0.1}
              min={0}
              max={3.5}
              value={draftConfig.hangingIndentCm}
              onChange={(e) =>
                setDraftConfig((prev) => ({ ...prev, hangingIndentCm: Math.max(0, Number(e.target.value) || 0) }))
              }
              className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
            />
          </label>
        </div>

        {/* Font Family & Size & Line Spacing */}
        <div className="space-y-2 text-[11px]">
          <label className="block space-y-1">
            <span className="text-stone-600 font-medium flex items-center gap-1">
              <TypeIcon className="w-3 h-3 text-[#1E3A8A]" />
              <span>عائلة الخط الأكاديمي</span>
            </span>
            <select
              value={draftConfig.fontFamily}
              onChange={(e) => setDraftConfig((prev) => ({ ...prev, fontFamily: e.target.value }))}
              className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
            >
              {ACADEMIC_FONT_CHOICES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-stone-600 font-medium">حجم خط المتن (pt)</span>
              <input
                type="number"
                step={0.5}
                min={10}
                max={18}
                value={draftConfig.fontSizePt}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, fontSizePt: Number(e.target.value) || 12 }))
                }
                className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-stone-600 font-medium">تباعد الأسطر</span>
              <select
                value={String(draftConfig.lineSpacing)}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, lineSpacing: Number(e.target.value) || 1.75 }))
                }
                className="w-full px-2 py-1.5 bg-[#FBF9F5] border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
              >
                <option value="1.15">١.١٥ (مضغوط)</option>
                <option value="1.5">١.٥٠ (متوسط)</option>
                <option value="1.75">١.٧٥ (عربي أكاديمي)</option>
                <option value="2">٢.٠٠ (مزدوج APA/MLA)</option>
              </select>
            </label>
          </div>
        </div>

        {/* Body & Heading Alignment */}
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="space-y-1">
            <span className="text-stone-600 font-medium block">محاذاة الفقرات</span>
            <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#EBE6DF]/70 rounded">
              <button
                type="button"
                onClick={() => setDraftConfig((prev) => ({ ...prev, alignment: 'justify' }))}
                className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 cursor-pointer ${
                  draftConfig.alignment === 'justify' ? 'bg-white text-[#1E3A8A] font-semibold' : 'text-stone-600'
                }`}
              >
                <AlignJustify className="w-3 h-3" />
                <span>ضبط كلي</span>
              </button>
              <button
                type="button"
                onClick={() => setDraftConfig((prev) => ({ ...prev, alignment: 'start' }))}
                className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 cursor-pointer ${
                  draftConfig.alignment === 'start' ? 'bg-white text-[#1E3A8A] font-semibold' : 'text-stone-600'
                }`}
              >
                <AlignRight className="w-3 h-3" />
                <span>بداية</span>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-stone-600 font-medium block">محاذاة العناوين</span>
            <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#EBE6DF]/70 rounded">
              <button
                type="button"
                onClick={() => setDraftConfig((prev) => ({ ...prev, headingAlignment: 'center' }))}
                className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 cursor-pointer ${
                  draftConfig.headingAlignment === 'center' ? 'bg-white text-[#1E3A8A] font-semibold' : 'text-stone-600'
                }`}
              >
                <AlignCenter className="w-3 h-3" />
                <span>توسيط</span>
              </button>
              <button
                type="button"
                onClick={() => setDraftConfig((prev) => ({ ...prev, headingAlignment: 'start' }))}
                className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 cursor-pointer ${
                  draftConfig.headingAlignment === 'start' ? 'bg-white text-[#1E3A8A] font-semibold' : 'text-stone-600'
                }`}
              >
                <AlignRight className="w-3 h-3" />
                <span>بداية</span>
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveDraft()}
          disabled={savingConfig || formattingLoading}
          className="w-full py-2 px-3 bg-stone-900 text-white text-xs font-semibold rounded hover:bg-stone-800 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>اعتماد وتطبيق الإعدادات على الصفحات والتصدير</span>
        </button>

        {savedToast && (
          <div className="p-2 bg-emerald-50 border border-emerald-200 rounded text-[11px] text-emerald-800">
            {savedToast}
          </div>
        )}

        {/* Standard Academic Checklist */}
        <div className="pt-2 border-t border-stone-100 space-y-1.5">
          <div className="text-[11px] font-bold text-stone-700">معايير قالب {activeProfile.shortLabel} المعتمدة:</div>
          <ul className="space-y-1 text-[11px] text-stone-600 list-disc pr-4 leading-relaxed">
            {activeProfile.standardRulesAr.map((rule, idx) => (
              <li key={idx}>{rule}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* 3. Mandatory 6-Phase Workflow & Anti-Hallucination Reference Verification Report */}
      <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3.5">
        <div className="flex items-center justify-between border-b border-stone-100 pb-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#1E3A8A]" />
            <h4 className="text-xs font-bold text-stone-900">تقرير التحقق من المراجع وجودة التنسيق (الـ ٦ مراحل)</h4>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded flex items-center justify-between">
            <span className="text-stone-600">موثقة ومكتملة</span>
            <span className="font-bold text-emerald-800 tabular-nums">
              {toArabicIndic(verificationReport.verifiedCount)} / {toArabicIndic(verificationReport.totalLibrarySourcesCount)}
            </span>
          </div>
          <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded flex items-center justify-between">
            <span className="text-stone-600">تحتاج للتحقق / استكمال</span>
            <span
              className={`font-bold tabular-nums ${
                verificationReport.needsCompletionCount + verificationReport.unverifiedCount > 0
                  ? 'text-[#B91C1C]'
                  : 'text-emerald-800'
              }`}
            >
              {toArabicIndic(verificationReport.needsCompletionCount + verificationReport.unverifiedCount)}
            </span>
          </div>
          <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded flex items-center justify-between">
            <span className="text-stone-600">إحالات غير مطابقة</span>
            <span
              className={`font-bold tabular-nums ${
                verificationReport.unmatchedCitationsCount > 0 ? 'text-[#B91C1C]' : 'text-emerald-800'
              }`}
            >
              {toArabicIndic(verificationReport.unmatchedCitationsCount)}
            </span>
          </div>
          <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded flex items-center justify-between">
            <span className="text-stone-600">مراجع مكررة</span>
            <span
              className={`font-bold tabular-nums ${
                verificationReport.duplicateCount > 0 ? 'text-[#78350F]' : 'text-emerald-800'
              }`}
            >
              {toArabicIndic(verificationReport.duplicateCount)}
            </span>
          </div>
        </div>

        {/* Flagged Unverified / Incomplete References */}
        {flaggedReferences.length > 0 && (
          <div className="p-2.5 bg-red-50/70 border border-red-200 rounded space-y-2 text-[11px]">
            <div className="flex items-center gap-1.5 font-bold text-[#B91C1C]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>مراجع موسومة بعدم الاكتمال أو بحاجة إلى التحقق اليدوي</span>
            </div>
            <ul className="space-y-1.5">
              {flaggedReferences.slice(0, 8).map((item) => (
                <li key={item.sourceId} className="border-b border-red-200/70 last:border-b-0 pb-1.5 last:pb-0 space-y-0.5">
                  <div className="font-semibold text-stone-900">{item.title}</div>
                  <div className="text-[10.5px] font-bold text-[#B91C1C]">{item.tagText || UNVERIFIED_REFERENCE_TAG}</div>
                  {item.missingFields.length > 0 && (
                    <div className="text-[10.5px] text-stone-700">
                      حقول ناقصة: {item.missingFields.join('، ')}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Unmatched Footnotes Alert */}
        {verificationReport.unmatchedCitationLocations.length > 0 && (
          <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded space-y-1.5 text-[11px]">
            <div className="font-bold text-[#78350F]">إحالات وحواشٍ سفلية غير مطابقة لمصادر الخزانة:</div>
            <ul className="space-y-1 text-stone-800">
              {verificationReport.unmatchedCitationLocations.slice(0, 6).map((loc, idx) => (
                <li key={`${loc.pageNumber}-${idx}`} className="text-[10.5px]">
                  <span className="font-semibold tabular-nums">ص {toArabicIndic(loc.pageNumber)} [{loc.marker}]:</span>{' '}
                  {loc.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Duplicate Sources Alert */}
        {verificationReport.duplicateTitles.length > 0 && (
          <div className="p-2.5 bg-amber-50/60 border border-amber-200 rounded space-y-1 text-[11px]">
            <div className="font-bold text-[#78350F]">تنبيه مراجع مكررة في الخزانة:</div>
            <ul className="list-disc pr-4 text-[10.5px] text-stone-700 space-y-0.5">
              {verificationReport.duplicateTitles.slice(0, 5).map((title, idx) => (
                <li key={idx}>{title}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 6-Phase Workflow */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-stone-800">مراحل التنسيق الأكاديمي المطبّقة:</div>
          <div className="space-y-1.5">
            {verificationReport.workflowPhases.map((phase) => (
              <div
                key={phase.phaseNumber}
                className="p-2 bg-[#FBF9F5] border border-stone-200 rounded text-[11px] space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-stone-900">{phase.titleAr}</span>
                  <span
                    className={`text-[10px] font-bold whitespace-nowrap ${
                      phase.status === 'completed' ? 'text-emerald-800' : 'text-[#78350F]'
                    }`}
                  >
                    {phase.status === 'completed' ? 'مكتمل' : 'تحت المراجعة'}
                  </span>
                </div>
                <p className="text-[10.5px] text-stone-600 leading-relaxed">{phase.summaryAr}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Final Technical QA Checklist */}
        <div className="space-y-1.5 pt-1 border-t border-stone-100">
          <div className="text-[11px] font-bold text-stone-800">قائمة الفحص الفني النهائي:</div>
          <ul className="space-y-1.5 text-[11px]">
            {verificationReport.qaChecklist.map((check) => (
              <li key={check.id} className="flex items-start gap-2 text-stone-700">
                {check.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-[#78350F] shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="font-semibold text-stone-900">{check.labelAr}</div>
                  <div className="text-[10.5px] text-stone-600">{check.detailAr}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Section 13 Content Preservation Confirmation */}
        <div className="p-2.5 bg-emerald-50/70 border border-emerald-200 rounded text-[10.5px] text-emerald-900 leading-relaxed">
          <span className="font-bold">ضمان الأمانة العلمية (البند ١٣): </span>
          يقتصر التنسيق الآلي والتصدير على إخراج الوثيقة، ضبط الهوامش، الفهارس، والتحقق الصارم من المراجع؛ دون حذف أي فقرة أو تغيير المعنى العلمي أو اختلاق بيانات مرجعية.
        </div>
      </div>
    </div>
  );
};
