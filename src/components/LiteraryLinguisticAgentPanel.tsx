import React, { useState } from 'react';
import {
  BookCheck,
  CheckCircle2,
  Feather,
  Layers,
  Loader2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  Chapter,
  ChapterTerminologyConsistencyItem,
  LiteraryEditingIntensity,
  LiteraryLinguisticAgentResult,
  ManuscriptPage,
  WeakStyleProposal,
} from '../types/academic';
import { toArabicIndic } from '../lib/citations';

interface LiteraryLinguisticAgentPanelProps {
  project: AcademicProject;
  activeChapter: Chapter | null;
  activePage: ManuscriptPage | null;
  chapterPagesCount: number;
  result: LiteraryLinguisticAgentResult | null;
  loading: boolean;
  applying: boolean;
  intensity: LiteraryEditingIntensity;
  onChangeIntensity: (next: LiteraryEditingIntensity) => void;
  onRunAgent: () => Promise<void>;
  onApplySingleProposal: (proposal: WeakStyleProposal) => Promise<void>;
  onApplyFullPolished: () => Promise<void>;
  onUnifyTermInPage: (item: ChapterTerminologyConsistencyItem) => Promise<void>;
  onUnifyTermInChapter: (item: ChapterTerminologyConsistencyItem) => Promise<void>;
}

const INTENSITY_OPTIONS: Array<{
  id: LiteraryEditingIntensity;
  label: string;
  desc: string;
}> = [
  {
    id: 'conservative_academic',
    label: 'تدقيق أكاديمي محافظ',
    desc: 'إصلاح الركاكة والأخطاء دون المساس بأسلوب الباحث الخاص',
  },
  {
    id: 'rhetorical_polish',
    label: 'تهذيب بلاغي وأدبي رفيع',
    desc: 'رفع الجزالة والسبك والروابط البرهانية مع حفظ المعنى العلمي',
  },
  {
    id: 'strict_terminology',
    label: 'صرامة المصطلح والمنهج',
    desc: 'توحيد المصطلحات العلمية عبر كامل الفصل وضبط الإحكام النحوي',
  },
];

export const LiteraryLinguisticAgentPanel: React.FC<LiteraryLinguisticAgentPanelProps> = ({
  project,
  activeChapter,
  activePage,
  chapterPagesCount,
  result,
  loading,
  applying,
  intensity,
  onChangeIntensity,
  onRunAgent,
  onApplySingleProposal,
  onApplyFullPolished,
  onUnifyTermInPage,
  onUnifyTermInChapter,
}) => {
  const [appliedProposalIds, setAppliedProposalIds] = useState<Record<string, boolean>>({});
  const [unifiedTermIds, setUnifiedTermIds] = useState<Record<string, 'page' | 'chapter'>>({});
  const [showPolishedPreview, setShowPolishedPreview] = useState(false);

  const handleApplyProposal = async (proposal: WeakStyleProposal) => {
    await onApplySingleProposal(proposal);
    setAppliedProposalIds((prev) => ({ ...prev, [proposal.id]: true }));
  };

  const handleUnify = async (
    item: ChapterTerminologyConsistencyItem,
    scope: 'page' | 'chapter'
  ) => {
    if (scope === 'page') {
      await onUnifyTermInPage(item);
    } else {
      await onUnifyTermInChapter(item);
    }
    setUnifiedTermIds((prev) => ({ ...prev, [item.id]: scope }));
  };

  return (
    <div className="space-y-4">
      {/* Control Header Card */}
      <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2 border-b border-stone-100 pb-2.5">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5">
              <Feather className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              <h3 className="text-xs font-bold text-stone-900 truncate">
                وكيل التدقيق اللغوي والأدبي والمصطلحات
              </h3>
            </div>
            <p className="text-[11px] text-stone-500 leading-relaxed">
              يفحص البنية الأسلوبية والنحوية للصفحة ويقارن اتساق المصطلحات عبر صفحات الفصل (
              {toArabicIndic(chapterPagesCount)} صفحات).
            </p>
          </div>
          {activeChapter && (
            <span className="text-[10.5px] font-semibold text-[#78350F] whitespace-nowrap shrink-0">
              {activeChapter.title}
            </span>
          )}
        </div>

        {/* Editing Intensity Selector */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold text-stone-700">
            مستوى التدقيق والتحرير الأسلوبي
          </span>
          <div className="space-y-1.5">
            {INTENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={loading || applying}
                onClick={() => onChangeIntensity(opt.id)}
                className={`w-full text-right p-2 rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                  intensity === opt.id
                    ? 'bg-[#1E3A8A]/8 border-[#1E3A8A] text-[#1E3A8A]'
                    : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:border-stone-300'
                }`}
              >
                <div className="text-[11.5px] font-bold">{opt.label}</div>
                <div className="text-[10.5px] text-stone-500 mt-0.5 leading-snug">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onRunAgent()}
          disabled={!activePage || loading || applying}
          className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          <span>
            {loading
              ? 'جارٍ التدقيق الأدبي وفحص مصطلحات الفصل...'
              : 'تشغيل وكيل التدقيق اللغوي والأدبي للفصل'}
          </span>
        </button>

        {!activePage && (
          <p className="text-[11px] text-stone-500">
            اختر صفحة من المخطوط أولاً لبدء الفحص اللغوي والأدبي ومقارنة مصطلحات الفصل.
          </p>
        )}
      </div>

      {/* Results View */}
      {result && (
        <div className="space-y-4">
          {/* Quality Scores Grid */}
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <span className="text-xs font-bold text-stone-900">تقييم الجودة اللغوية والأدبية</span>
              <span className="text-xs font-bold text-[#1E3A8A] tabular-nums">
                {toArabicIndic(Math.round(result.overallScore))} / ١٠٠
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded">
                <div className="text-[10px] text-stone-500">السبك والبلاغة</div>
                <div className="text-xs font-bold text-[#1E3A8A] tabular-nums mt-0.5">
                  {toArabicIndic(Math.round(result.rhetoricScore))}٪
                </div>
              </div>
              <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded">
                <div className="text-[10px] text-stone-500">النحو والإملاء</div>
                <div className="text-xs font-bold text-emerald-800 tabular-nums mt-0.5">
                  {toArabicIndic(Math.round(result.grammarScore))}٪
                </div>
              </div>
              <div className="p-2 bg-[#FBF9F5] border border-stone-200 rounded">
                <div className="text-[10px] text-stone-500">اتساق المصطلح</div>
                <div className="text-xs font-bold text-[#78350F] tabular-nums mt-0.5">
                  {toArabicIndic(Math.round(result.terminologyConsistencyScore))}٪
                </div>
              </div>
            </div>

            <p className="text-[11.5px] text-stone-700 leading-relaxed bg-[#FBF9F5] border border-stone-200/80 rounded p-2.5">
              {result.executiveCritique}
            </p>

            {/* Full Polished Apply Action */}
            {result.polishedFullContent &&
              activePage &&
              result.polishedFullContent.trim() !== activePage.content.trim() && (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onApplyFullPolished()}
                      disabled={applying || loading}
                      className="flex-1 py-2 px-3 text-xs font-semibold text-white bg-[#78350F] rounded hover:bg-[#5c280b] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      {applying ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" />
                      )}
                      <span>تطبيق التحرير الأدبي الشامل على الصفحة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowPolishedPreview((v) => !v)}
                      className="px-2.5 py-2 text-[11px] font-semibold text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {showPolishedPreview ? 'إخفاء المعاينة' : 'معاينة الصياغة'}
                    </button>
                  </div>

                  {showPolishedPreview && (
                    <div className="p-2.5 bg-[#FBF9F5] border border-stone-300 rounded text-[11px] text-stone-800 leading-relaxed max-h-[180px] overflow-y-auto whitespace-pre-wrap">
                      {result.polishedFullContent}
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* Weak Style & Literary Proposals */}
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <div className="flex items-center gap-1.5">
                <BookCheck className="w-4 h-4 text-[#78350F] shrink-0" />
                <h4 className="text-xs font-bold text-stone-900">
                  مقترحات تحسين الأساليب الركيكة
                </h4>
              </div>
              <span className="text-[11px] font-semibold text-stone-500 tabular-nums">
                {toArabicIndic(result.weakStyleProposals.length)} مقترح
              </span>
            </div>

            {result.weakStyleProposals.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-800 py-1">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>لم تُرصد تراكيب ركيكة في الصفحة الحالية وفق معيار «{project.title}».</span>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto">
                {result.weakStyleProposals.map((prop) => {
                  const isApplied = Boolean(appliedProposalIds[prop.id]);
                  return (
                    <div
                      key={prop.id}
                      className="p-2.5 rounded border border-stone-200 bg-[#FBF9F5]/80 space-y-1.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#78350F]">{prop.issueType}</span>
                        {isApplied ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-800 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>تم التطبيق</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={applying || loading}
                            onClick={() => void handleApplyProposal(prop)}
                            className="px-2 py-0.5 text-[10.5px] font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A] hover:text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
                          >
                            اعتماد البديل
                          </button>
                        )}
                      </div>

                      <div className="space-y-1 leading-relaxed">
                        <div className="text-red-800 line-through">{prop.weakPhrase}</div>
                        <div className="font-bold text-emerald-900">{prop.refinedPhrase}</div>
                      </div>

                      <p className="text-[10.5px] text-stone-600 leading-snug">
                        {prop.rhetoricalRationale}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chapter-Wide Terminology Consistency */}
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <div className="flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#1E3A8A] shrink-0" />
                <h4 className="text-xs font-bold text-stone-900">
                  مراقب اتساق المصطلحات عبر الفصل
                </h4>
              </div>
              <span className="text-[11px] font-semibold text-stone-500 tabular-nums">
                {toArabicIndic(result.terminologyConsistencies.length)} مصطلح
              </span>
            </div>

            {result.terminologyConsistencies.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-800 py-1">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>المصطلحات الأكاديمية متسقة وموحدة عبر جميع صفحات الفصل الحالي.</span>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto">
                {result.terminologyConsistencies.map((term) => {
                  const unifiedScope = unifiedTermIds[term.id];
                  return (
                    <div
                      key={term.id}
                      className="p-2.5 rounded border border-stone-200 bg-[#FBF9F5]/80 space-y-2 text-[11px]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10.5px] text-stone-500">المصطلح المعتمد الموصى به</div>
                          <div className="font-bold text-[#1E3A8A] text-xs">{term.canonicalTerm}</div>
                        </div>
                        <span className="text-[10.5px] font-semibold text-stone-600 tabular-nums whitespace-nowrap">
                          {toArabicIndic(term.occurrencesCount)} موضع
                        </span>
                      </div>

                      {term.variantTermsFound.length > 0 && (
                        <div className="text-[10.5px] text-stone-700 leading-relaxed">
                          <span className="font-semibold text-[#78350F]">الصيغ المتباينة المرصودة: </span>
                          <span>{term.variantTermsFound.join(' · ')}</span>
                        </div>
                      )}

                      {term.affectedPages.length > 0 && (
                        <div className="text-[10.5px] text-stone-500 tabular-nums">
                          الصفحات المتأثرة: {term.affectedPages.map((p) => toArabicIndic(p)).join('، ')}
                        </div>
                      )}

                      <p className="text-[10.5px] text-stone-600 leading-snug">
                        {term.standardizationNote}
                      </p>

                      {unifiedScope ? (
                        <div className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {unifiedScope === 'chapter'
                              ? 'تم توحيد المصطلح عبر كامل الفصل وحفظ نسخة مراجعة'
                              : 'تم توحيد المصطلح في الصفحة الحالية'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={applying || loading}
                            onClick={() => void handleUnify(term, 'page')}
                            className="px-2.5 py-1 text-[10.5px] font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/8 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
                          >
                            توحيد في الصفحة الحالية
                          </button>
                          <button
                            type="button"
                            disabled={applying || loading}
                            onClick={() => void handleUnify(term, 'chapter')}
                            className="px-2.5 py-1 text-[10.5px] font-semibold text-white bg-[#78350F] rounded hover:bg-[#5c280b] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
                          >
                            توحيد عبر كامل الفصل
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
