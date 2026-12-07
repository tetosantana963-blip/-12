import React, { useEffect, useMemo, useState } from 'react';
import {
  PenTool,
  Repeat,
  Check,
  Copy,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowRightLeft,
  ShieldCheck,
  ShieldAlert,
  HelpCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Wand2,
} from 'lucide-react';
import type {
  AcademicSource,
  EvidenceAuditResponse,
  EvidenceAutoFixResponse,
  EvidencePack,
  WritingAssistantAction,
  WritingAssistantResult,
  WritingAssistantTone,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';
import { buildEvidencePackFromSources } from '../lib/evidencePack';

interface WritingAssistantPanelProps {
  projectTitle: string;
  field: string;
  pageContent: string;
  sources?: AcademicSource[];
  ownerApprovedUnverifiedIds?: string[];
  onToggleOwnerUnverifiedApproval?: (sourceId: string) => void;
  selectedParagraphIndex: number | null;
  onSelectParagraphIndex: (idx: number | null) => void;
  onApplyPageContent: (updatedContent: string, aiModifiedSegment?: string) => Promise<void>;
  externalDraftText?: string | null;
  onClearExternalDraftText?: () => void;
}

const TONE_OPTIONS: Array<{ id: WritingAssistantTone; label: string }> = [
  { id: 'classical_rigorous', label: 'أسلوب رصين متعمق' },
  { id: 'concise_analytical', label: 'تحليلي مكثف' },
  { id: 'humanized_flow', label: 'تدفق بشري طبيعي' },
];

export const WritingAssistantPanel: React.FC<WritingAssistantPanelProps> = ({
  projectTitle,
  field,
  pageContent,
  sources = [],
  ownerApprovedUnverifiedIds = [],
  onToggleOwnerUnverifiedApproval,
  selectedParagraphIndex,
  onSelectParagraphIndex,
  onApplyPageContent,
  externalDraftText,
  onClearExternalDraftText,
}) => {
  const paragraphs = useMemo(
    () =>
      pageContent
        .split('\n')
        .map((p) => p.trim())
        .filter(Boolean),
    [pageContent]
  );

  const localEvidencePack = useMemo<EvidencePack>(
    () =>
      buildEvidencePackFromSources(sources.slice(0, 20), {
        ownerApprovedUnverifiedIds: new Set(ownerApprovedUnverifiedIds),
      }),
    [sources, ownerApprovedUnverifiedIds]
  );

  const [showPackPreview, setShowPackPreview] = useState(false);
  const [draftParagraph, setDraftParagraph] = useState('');
  const [tone, setTone] = useState<WritingAssistantTone>('classical_rigorous');
  const [loadingAction, setLoadingAction] = useState<WritingAssistantAction | null>(null);
  const [auditingGate, setAuditingGate] = useState(false);
  const [autoFixing, setAutoFixing] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WritingAssistantResult | null>(null);
  const [activePack, setActivePack] = useState<EvidencePack | null>(null);
  const [auditResult, setAuditResult] = useState<EvidenceAuditResponse | null>(null);
  const [auditStale, setAuditStale] = useState(false);
  const [editedSuggestion, setEditedSuggestion] = useState('');
  const [applying, setApplying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [appliedSuccess, setAppliedSuccess] = useState(false);

  // Sync draftParagraph when user picks a paragraph from dropdown, clicks it on the A4 sheet, or switches pages
  useEffect(() => {
    if (selectedParagraphIndex !== null) {
      if (paragraphs[selectedParagraphIndex]) {
        setDraftParagraph(paragraphs[selectedParagraphIndex]);
        setResult(null);
        setAuditResult(null);
        setAuditStale(false);
        setError(null);
        setAppliedSuccess(false);
      } else if (paragraphs.length > 0) {
        onSelectParagraphIndex(0);
        setDraftParagraph(paragraphs[0]);
        setResult(null);
        setAuditResult(null);
        setAuditStale(false);
        setError(null);
        setAppliedSuccess(false);
      } else {
        onSelectParagraphIndex(null);
        setDraftParagraph('');
        setResult(null);
        setAuditResult(null);
        setAuditStale(false);
        setError(null);
        setAppliedSuccess(false);
      }
    } else if (!draftParagraph && paragraphs[0]) {
      onSelectParagraphIndex(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedParagraphIndex, pageContent]);

  useEffect(() => {
    if (externalDraftText && externalDraftText.trim()) {
      onSelectParagraphIndex(null);
      setDraftParagraph(externalDraftText.trim());
      setResult(null);
      setAuditResult(null);
      setAuditStale(false);
      setError(null);
      setAppliedSuccess(false);
      setStatusNote('تم استيراد الفقرة الموثقة من وكيل محرك البحث الذكي للمراجعة وإعادة الصياغة.');
      onClearExternalDraftText?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalDraftText]);

  const handleParagraphDropdownChange = (value: string) => {
    setResult(null);
    setAuditResult(null);
    setAuditStale(false);
    setError(null);
    setAppliedSuccess(false);
    if (value === 'custom') {
      onSelectParagraphIndex(null);
      setDraftParagraph('');
      return;
    }
    const idx = Number(value);
    if (!Number.isNaN(idx) && paragraphs[idx]) {
      onSelectParagraphIndex(idx);
      setDraftParagraph(paragraphs[idx]);
    }
  };

  const runPostGenerationAudit = async (
    candidateText: string,
    pack: EvidencePack,
    strictMode: boolean
  ): Promise<EvidenceAuditResponse> => {
    setAuditingGate(true);
    try {
      const audited = await fetchApiJson<EvidenceAuditResponse>('/v1/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: candidateText,
          record_ids: pack.record_ids,
          evidence_pack: pack.records,
          strict_mode: strictMode,
          deepCheck: strictMode,
        }),
      });
      setAuditResult(audited);
      setAuditStale(false);
      return audited;
    } finally {
      setAuditingGate(false);
    }
  };

  const runAssistant = async (action: WritingAssistantAction) => {
    const target = draftParagraph.trim();
    if (target.length < 15) {
      setError('يرجى اختيار فقرة أو لصق نص لا يقل عن ١٥ حرفاً للمعالجة.');
      return;
    }

    setLoadingAction(action);
    setError(null);
    setStatusNote(null);
    setAppliedSuccess(false);
    setAuditResult(null);
    setAuditStale(false);

    const surroundingContext = paragraphs
      .filter((_, idx) => idx !== selectedParagraphIndex)
      .join('\n\n')
      .slice(0, 2200);

    try {
      const data = await fetchApiJson<WritingAssistantResult>(
        '/api/manuscript/writing-assistant',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            paragraphText: target,
            styleTone: tone,
            surroundingContext,
            projectTitle,
            field,
            sources: sources.slice(0, 20),
            ownerApprovedUnverifiedIds,
            evidencePack: localEvidencePack,
          }),
        },
        {
          onRetry: (retry) => setStatusNote(retry.message),
        }
      );

      setStatusNote(null);
      const usedPack = data.evidencePack || localEvidencePack;
      setActivePack(usedPack);
      setResult(data);
      const nextText = data.clarificationQuestion || data.revisedParagraph || target;
      setEditedSuggestion(nextText);

      // Mandatory platform audit gate: POST /v1/audit
      if (data.needsClarification) {
        setAuditResult({
          passed: false,
          status: 'needs_clarification',
          record_ids: usedPack.record_ids,
          referenced_keys: [],
          missing_attribution_claims: [],
          detected_dois_or_urls: [],
          unverified_disclosure_ok: true,
          needs_clarification: true,
          clarification_question: data.clarificationQuestion || nextText,
          violations: [],
          summaryAr: 'توقّف نموذج الكتابة عند الشك وطلب توضيحاً قبل إتمام الصياغة.',
          auditedAt: new Date().toISOString(),
        });
      } else {
        await runPostGenerationAudit(nextText, usedPack, action === 'rephrase_academic');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام معالجة الفقرة.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleManualReAudit = async () => {
    const cleanNext = editedSuggestion.trim();
    if (!cleanNext) {
      setError('النص فارغ ولا يمكن تمريره إلى بوابة التدقيق.');
      return;
    }
    setError(null);
    const pack = activePack || localEvidencePack;
    try {
      await runPostGenerationAudit(
        cleanNext,
        pack,
        result?.action !== 'check_repetition'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ فحص POST /v1/audit.');
    }
  };

  const handleAutoFixAuditErrors = async () => {
    const cleanNext = editedSuggestion.trim();
    const pack = activePack || localEvidencePack;
    setAutoFixing(true);
    setError(null);
    setStatusNote('جارٍ تصحيح كافة أخطاء التدقيق تلقائياً وفق حزمة الأدلة...');
    try {
      const fixed = await fetchApiJson<EvidenceAutoFixResponse>('/v1/audit/auto-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanNext,
          record_ids: pack.record_ids,
          evidence_pack: pack.records,
          violations: auditResult?.violations || [],
          strict_mode: result?.action !== 'check_repetition',
        }),
      });
      setEditedSuggestion(fixed.fixedText);
      setAuditResult(fixed.audit);
      setAuditStale(false);
      setStatusNote(
        fixed.audit.passed
          ? `تم التصحيح التلقائي (${toArabicIndic(fixed.appliedFixesAr.length)} إصلاحاً) واجتياز بوابة POST /v1/audit بنجاح.`
          : null
      );
    } catch (err) {
      setStatusNote(null);
      setError(err instanceof Error ? err.message : 'تعذر التصحيح التلقائي لمخالفات التدقيق.');
    } finally {
      setAutoFixing(false);
    }
  };

  const isPublishBlocked =
    !auditResult ||
    !auditResult.passed ||
    auditResult.needs_clarification ||
    auditStale;

  const handleApplyToPage = async () => {
    const cleanNext = editedSuggestion.trim();
    if (!cleanNext) return;

    const pack = activePack || localEvidencePack;
    setApplying(true);
    setError(null);
    try {
      // Enforce mandatory POST /v1/audit before publishing if stale or missing
      let verifiedAudit = auditResult;
      if (!verifiedAudit || auditStale) {
        verifiedAudit = await runPostGenerationAudit(
          cleanNext,
          pack,
          result?.action !== 'check_repetition'
        );
      }

      if (!verifiedAudit.passed || verifiedAudit.needs_clarification) {
        setError(
          'تم حجب النشر تلقائياً لأن نتيجة فحص POST /v1/audit هي passed = false. يرجى إعادة التوليد أو تصحيح النص ثم إعادة التدقيق.'
        );
        return;
      }

      let updatedContent = '';
      if (selectedParagraphIndex !== null && paragraphs[selectedParagraphIndex]) {
        const updatedParas = [...paragraphs];
        updatedParas[selectedParagraphIndex] = cleanNext;
        updatedContent = updatedParas.join('\n\n');
      } else if (draftParagraph.trim() && pageContent.includes(draftParagraph.trim())) {
        updatedContent = pageContent.replace(draftParagraph.trim(), cleanNext);
      } else {
        updatedContent = pageContent.trim() ? `${pageContent.trim()}\n\n${cleanNext}` : cleanNext;
      }

      await onApplyPageContent(updatedContent, cleanNext);
      setDraftParagraph(cleanNext);
      setAppliedSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الصياغة الجديدة في الصفحة.');
    } finally {
      setApplying(false);
    }
  };

  const handleCopySuggestion = async () => {
    if (!editedSuggestion.trim()) return;
    await navigator.clipboard.writeText(editedSuggestion.trim());
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="bg-white border border-stone-200 rounded-md p-4 space-y-4">
      <div className="flex items-center justify-between border-b border-stone-100 pb-3">
        <div className="flex items-center gap-2">
          <PenTool className="w-4 h-4 text-[#1E3A8A]" />
          <h3 className="text-xs font-bold text-stone-900">مساعد الكتابة المقيّد بحزمة الأدلة</h3>
        </div>
        {paragraphs.length > 0 && (
          <span className="text-[11px] text-stone-500 tabular-nums">
            {toArabicIndic(paragraphs.length)} فقرات
          </span>
        )}
      </div>

      {/* Collapsible Evidence Pack Summary */}
      <div className="bg-[#FBF9F5] border border-stone-200 rounded p-2.5 space-y-2">
        <button
          type="button"
          onClick={() => setShowPackPreview((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-right cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
            <span className="text-[11px] font-bold text-stone-900 truncate">
              حزمة الأدلة النشطة ({toArabicIndic(localEvidencePack.records.length)} سجلاً · R1..R{toArabicIndic(Math.max(1, localEvidencePack.records.length))})
            </span>
          </div>
          {showPackPreview ? (
            <ChevronUp className="w-3.5 h-3.5 text-stone-500 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-stone-500 shrink-0" />
          )}
        </button>

        {localEvidencePack.unverifiedApprovedKeys.length > 0 && (
          <p className="text-[10px] text-[#78350F] leading-relaxed">
            تنبيه السجلات: ({localEvidencePack.unverifiedApprovedKeys.join('، ')}) تحمل{' '}
            <code className="font-mono text-[10px] bg-stone-100 px-1 rounded">
              approved_by_owner_despite_unverified = true
            </code>{' '}
            وسيلزم التصريح بأنها غير موثّقة آلياً عند استخدامها.
          </p>
        )}

        {showPackPreview && (
          <div className="space-y-1.5 max-h-[180px] overflow-y-auto pt-1 border-t border-stone-200">
            {localEvidencePack.records.length === 0 ? (
              <p className="text-[11px] text-stone-500">
                لا توجد مراجع في المشروع بعد؛ أي ادعاء غير مدعوم سيُرد بـ «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء».
              </p>
            ) : (
              localEvidencePack.records.map((rec) => (
                <div
                  key={rec.record_id}
                  className="bg-white border border-stone-200 rounded p-2 text-[10px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#1E3A8A] tabular-nums">
                      [{rec.key}] · {rec.authors} ({rec.year || 'د.ت'})
                    </span>
                    <span
                      className={`font-semibold whitespace-nowrap ${
                        rec.approved_by_owner_despite_unverified
                          ? 'text-[#78350F]'
                          : 'text-emerald-800'
                      }`}
                    >
                      {rec.approved_by_owner_despite_unverified
                        ? 'معتمد غير موثّق آلياً'
                        : 'موثّق آلياً'}
                    </span>
                  </div>
                  <div className="text-stone-700 font-medium line-clamp-1">{rec.title}</div>
                  <div className="flex items-center justify-between gap-2 text-stone-500">
                    <span className="truncate font-mono text-[9px]">
                      {rec.doiOrUrl || 'بلا DOI/رابط'}
                    </span>
                    {onToggleOwnerUnverifiedApproval && (
                      <button
                        type="button"
                        onClick={() => onToggleOwnerUnverifiedApproval(rec.record_id)}
                        className="text-[10px] font-semibold text-[#78350F] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {ownerApprovedUnverifiedIds.includes(rec.record_id)
                          ? 'إلغاء وسم المالك'
                          : 'وسم غير موثّق'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <p className="text-[11px] text-stone-500 leading-relaxed">
        اختر فقرة من الصفحة (أو انقر على ورقة A4). يعمل المساعد حصراً على سجلات حزمة الأدلة{' '}
        <span className="font-mono text-stone-700">(R1، R2…)</span> ويمرّ كل مخرج عبر بوابة التدقيق{' '}
        <span className="font-mono text-stone-700">POST /v1/audit</span> قبل النشر.
      </p>

      {/* Paragraph Selector */}
      <div className="space-y-1.5">
        <label htmlFor="wa-paragraph-select" className="block text-[11px] font-semibold text-stone-700">
          الفقرة المستهدفة
        </label>
        <select
          id="wa-paragraph-select"
          value={selectedParagraphIndex !== null ? String(selectedParagraphIndex) : 'custom'}
          onChange={(e) => handleParagraphDropdownChange(e.target.value)}
          className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
        >
          {paragraphs.map((p, idx) => (
            <option key={idx} value={String(idx)}>
              الفقرة {toArabicIndic(idx + 1)}: {p.slice(0, 44)}
              {p.length > 44 ? '...' : ''}
            </option>
          ))}
          <option value="custom">نص مخصص (لصق أو تحرير يدوي)</option>
        </select>
      </div>

      {/* Paragraph Input Textarea */}
      <textarea
        value={draftParagraph}
        onChange={(e) => {
          setDraftParagraph(e.target.value);
          setAppliedSuccess(false);
        }}
        rows={5}
        placeholder="تظهر هنا الفقرة المحددة من الصفحة أو الصق أي فقرة تريد صقلها..."
        className="w-full p-2.5 text-xs font-academic leading-relaxed bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] text-justify"
      />

      {/* Academic Tone Selector */}
      <div className="space-y-1.5">
        <span className="block text-[11px] font-semibold text-stone-700">نبرة الصياغة الأكاديمية</span>
        <div className="grid grid-cols-3 gap-1.5">
          {TONE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTone(opt.id)}
              className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                tone === opt.id
                  ? 'bg-[#1E3A8A]/10 border-[#1E3A8A] text-[#1E3A8A] font-semibold'
                  : 'bg-[#FBF9F5] border-stone-200 text-stone-600 hover:border-stone-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void runAssistant('rephrase_academic')}
          disabled={loadingAction !== null || auditingGate || !draftParagraph.trim()}
          className="py-2 px-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          {loadingAction === 'rephrase_academic' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ArrowRightLeft className="w-3.5 h-3.5" />
          )}
          <span>إعادة الصياغة</span>
        </button>

        <button
          type="button"
          onClick={() => void runAssistant('check_repetition')}
          disabled={loadingAction !== null || auditingGate || !draftParagraph.trim()}
          className="py-2 px-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded hover:bg-[#78350F]/10 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          {loadingAction === 'check_repetition' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Repeat className="w-3.5 h-3.5" />
          )}
          <span>فحص التكرار</span>
        </button>
      </div>

      {statusNote && (
        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900">
          {statusNote}
        </div>
      )}

      {error && (
        <div className="p-2.5 bg-red-50 border border-red-200 rounded flex items-start gap-2 text-[11px] text-red-800">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Results Output */}
      {result && (
        <div className="pt-3 border-t border-stone-200 space-y-3">
          {/* Mandatory Post-Generation Audit Status Gate (POST /v1/audit) */}
          {auditingGate ? (
            <div className="p-2.5 bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded flex items-center gap-2 text-[11px] text-[#1E3A8A]">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>جارٍ التحقق عبر بوابة التدقيق الإلزامية POST /v1/audit...</span>
            </div>
          ) : auditResult ? (
            <div
              className={`p-3 rounded border space-y-2 ${
                auditResult.needs_clarification
                  ? 'bg-amber-50/70 border-amber-300'
                  : auditResult.passed && !auditStale
                    ? 'bg-emerald-50/60 border-emerald-300'
                    : 'bg-red-50/70 border-red-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {auditResult.needs_clarification ? (
                    <HelpCircle className="w-4 h-4 text-[#78350F] shrink-0" />
                  ) : auditResult.passed && !auditStale ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-800 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-red-800 shrink-0" />
                  )}
                  <span className="text-[11px] font-bold text-stone-900">
                    {auditResult.needs_clarification
                      ? 'توقّف عند الشك — بانتظار توضيح الباحث'
                      : auditStale
                        ? 'تم تعديل النص يدوياً — يلزم إعادة التدقيق قبل النشر'
                        : auditResult.passed
                          ? 'بوابة POST /v1/audit: passed = true (جاهز للنشر)'
                          : 'بوابة POST /v1/audit: passed = false (النشر محجوب)'}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-stone-600 tabular-nums whitespace-nowrap">
                  records: {toArabicIndic(auditResult.record_ids.length)}
                </span>
              </div>

              <p className="text-[11px] text-stone-700 leading-relaxed">
                {auditResult.needs_clarification
                  ? auditResult.clarification_question
                  : auditResult.summaryAr}
              </p>

              {auditResult.violations.length > 0 && (
                <ul className="space-y-1 pt-1 border-t border-red-200/70">
                  {auditResult.violations.map((v, i) => (
                    <li key={i} className="text-[11px] text-red-900 leading-relaxed">
                      • <span className="font-mono text-[10px]">[{v.code}]</span> {v.messageAr}
                    </li>
                  ))}
                </ul>
              )}

              {isPublishBlocked && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleAutoFixAuditErrors()}
                    disabled={autoFixing || auditingGate || loadingAction !== null}
                    className="w-full py-1.5 px-2.5 text-[11px] font-semibold text-white bg-[#14532D] rounded hover:bg-[#0f3f22] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {autoFixing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>التصحيح التلقائي لكافة الأخطاء</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleManualReAudit()}
                    disabled={auditingGate || autoFixing}
                    className="flex-1 py-1.5 px-2.5 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>تدقيق التصحيح عبر POST /v1/audit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void runAssistant(result.action)}
                    disabled={loadingAction !== null || auditingGate || autoFixing}
                    className="py-1.5 px-2.5 text-[11px] font-semibold text-[#78350F] bg-white border border-[#78350F]/40 rounded hover:bg-[#FBF9F5] transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>إعادة التوليد</span>
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {result.cleanlinessScore !== undefined && (
            <div className="flex items-center justify-between bg-[#FBF9F5] border border-stone-200 rounded p-2.5">
              <span className="text-[11px] font-semibold text-stone-700">
                {result.action === 'check_repetition'
                  ? 'مؤشر خلو النص من التكرار'
                  : 'مؤشر الرصانة والتماسك'}
              </span>
              <span className="text-xs font-bold text-[#1E3A8A] tabular-nums">
                {toArabicIndic(Math.round(result.cleanlinessScore))} / ١٠٠
              </span>
            </div>
          )}

          {result.summary && (
            <p className="text-xs text-stone-700 leading-relaxed">{result.summary}</p>
          )}

          {/* Repeated Phrases Diagnostics */}
          {result.repeatedPhrases && result.repeatedPhrases.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#78350F]">مواضع التكرار المرصودة:</div>
              <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
                {result.repeatedPhrases.map((rep, idx) => (
                  <div key={idx} className="p-2 rounded border border-amber-200/80 bg-amber-50/40 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between font-semibold text-stone-900">
                      <span>«{rep.phrase}»</span>
                      <span className="text-[#78350F] tabular-nums">
                        تكررت {toArabicIndic(rep.count)} مرات
                      </span>
                    </div>
                    <p className="text-stone-600">{rep.suggestion}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Improvements list */}
          {result.improvements && result.improvements.length > 0 && (
            <ul className="space-y-1 text-[11px] text-stone-600 list-disc list-inside">
              {result.improvements.map((imp, idx) => (
                <li key={idx}>{imp}</li>
              ))}
            </ul>
          )}

          {/* Editable Revised Paragraph & Apply Button */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-stone-800">الصياغة المقترحة (مع عزو R1..Rn)</span>
              <button
                type="button"
                onClick={() => void handleCopySuggestion()}
                className="inline-flex items-center gap-1 text-[11px] text-[#1E3A8A] hover:underline cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            <textarea
              value={editedSuggestion}
              onChange={(e) => {
                setEditedSuggestion(e.target.value);
                setAuditStale(true);
                setAppliedSuccess(false);
              }}
              rows={5}
              className="w-full p-2.5 text-xs font-academic leading-relaxed bg-white border border-[#1E3A8A]/40 rounded focus:outline-none focus:border-[#1E3A8A] text-justify"
            />

            <button
              type="button"
              onClick={() => void handleApplyToPage()}
              disabled={applying || auditingGate || !editedSuggestion.trim() || isPublishBlocked}
              className="w-full py-2 px-3 text-xs font-semibold text-white bg-emerald-800 rounded hover:bg-emerald-900 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>
                {isPublishBlocked
                  ? 'النشر محجوب حتى اجتياز POST /v1/audit'
                  : selectedParagraphIndex !== null
                    ? `اعتماد واستبدال الفقرة ${toArabicIndic(selectedParagraphIndex + 1)} في الصفحة`
                    : 'اعتماد وإدراج الصياغة في الصفحة'}
              </span>
            </button>

            {appliedSuccess && (
              <p className="text-[11px] text-emerald-800 font-medium text-center">
                تم اجتياز POST /v1/audit وتحديث الفقرة وحفظ الصفحة في السجل السحابي بنجاح.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
