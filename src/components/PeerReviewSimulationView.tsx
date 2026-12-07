import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpLeft,
  Award,
  BookOpen,
  BookPlus,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileDown,
  FileText,
  Layers,
  Loader2,
  Scale,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  EditorialDecisionCode,
  JournalTierId,
  ManuscriptPage,
  PeerReviewCriterionScores,
  PeerReviewPageRevision,
  PeerReviewSimulationResult,
  StructuralImprovementItem,
} from '../types/academic';
import {
  computeArabicDiversityStats,
  computeSourceBalance,
  getCitationStyleShortLabel,
  toArabicIndic,
} from '../lib/citations';
import { fetchApiJson } from '../lib/apiClient';
import { createOrSavePage, createSingleChapter } from '../lib/firestoreService';

interface PeerReviewSimulationViewProps {
  uid: string;
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
}

const JOURNAL_TIER_OPTIONS: Array<{
  id: JournalTierId;
  title: string;
  subtitle: string;
  standardCode: string;
}> = [
  {
    id: 'q1_international',
    title: 'مجلات Q1 العالمية المحكمة',
    subtitle: 'معايير Scopus و Web of Science: الفجوة البحثية، الصرامة المنهجية، والأصالة المفاهيمية.',
    standardCode: 'SCOPUS Q1 / WOS',
  },
  {
    id: 'arabic_peer_reviewed',
    title: 'الدوريات العربية المحكمة واللجان الدائمة',
    subtitle: 'معايير EKB والمجلات العلمية المحكمة: التأصيل العربي الرصين وتوازن المراجع (٦٠٪/٤٠٪).',
    standardCode: 'EKB / SCIMAGO AR',
  },
  {
    id: 'thesis_committee',
    title: 'لجان تحكيم الأطروحات والرسائل العلمية',
    subtitle: 'معايير مناقشة الدكتوراه والماجستير: التسلسل الهيكلي للفصول وتغطية الأدبيات.',
    standardCode: 'THESIS BOARD',
  },
];

const RUBRIC_CRITERIA_META: Array<{
  key: keyof PeerReviewCriterionScores;
  label: string;
  description: string;
}> = [
  {
    key: 'originality',
    label: 'الأصالة والإضافة العلمية',
    description: 'وضوح الفجوة البحثية وقيمة الطرح النظري أو التطبيقي.',
  },
  {
    key: 'methodology',
    label: 'الصرامة المنهجية',
    description: 'انضباط المنهج المتبع وتناسق أدوات التحليل مع أهداف الدراسة.',
  },
  {
    key: 'structureCoherence',
    label: 'الترابط الهيكلي والبنائي',
    description: 'التدرج المنطقي بين الفصول والمباحث وتوازن الحجم.',
  },
  {
    key: 'literatureRigor',
    label: 'رصانة الأدبيات والمراجع',
    description: 'تنوع المصادر العربية والأجنبية وحداثتها وتوظيفها النقدي.',
  },
  {
    key: 'languageAndCitations',
    label: 'الرزانة اللغوية وضبط الحواشي',
    description: 'فصاحة الأسلوب العلمي والتقيد بضوابط التوثيق (≤ ٣/صفحة).',
  },
  {
    key: 'discussionDepth',
    label: 'عمق التحليل والمناقشة',
    description: 'القدرة على التفسير المقارن وتجاوز السرد الوصفي المباشر.',
  },
];

const CATEGORY_LABELS: Record<StructuralImprovementItem['category'], string> = {
  chapter_balance: 'توازن الهيكل والفصول',
  methodology_gap: 'الإطار المنهجي',
  literature_synthesis: 'التركيب المرجعي والأدبيات',
  abstract_conclusion: 'الافتتاحية والخاتمة التحليلية',
  citation_compliance: 'انضباط التوثيق والحواشي',
};

const PRIORITY_LABELS: Record<'critical' | 'major' | 'minor', string> = {
  critical: 'حرج — أولوية قصوى',
  major: 'تعديل جوهري',
  minor: 'تحسين تكميلي',
};

function getDecisionStyle(code: EditorialDecisionCode): {
  borderClass: string;
  bgClass: string;
  textClass: string;
  codeTag: string;
} {
  switch (code) {
    case 'accept_as_is':
      return {
        borderClass: 'border-emerald-300',
        bgClass: 'bg-emerald-50/70',
        textClass: 'text-emerald-900',
        codeTag: 'ACCEPTANCE RECOMMENDED',
      };
    case 'minor_revisions':
      return {
        borderClass: 'border-[#1E3A8A]/35',
        bgClass: 'bg-[#1E3A8A]/[0.04]',
        textClass: 'text-[#1E3A8A]',
        codeTag: 'MINOR REVISIONS',
      };
    case 'major_revisions':
      return {
        borderClass: 'border-[#78350F]/40',
        bgClass: 'bg-[#78350F]/[0.05]',
        textClass: 'text-[#78350F]',
        codeTag: 'MAJOR REVISIONS',
      };
    case 'resubmit_required':
    default:
      return {
        borderClass: 'border-red-300',
        bgClass: 'bg-red-50/70',
        textClass: 'text-red-900',
        codeTag: 'RESUBMIT AFTER RESTRUCTURE',
      };
  }
}

function getPriorityStyle(priority: 'critical' | 'major' | 'minor'): string {
  if (priority === 'critical') return 'bg-red-50 text-red-900 border-red-200';
  if (priority === 'major') return 'bg-amber-50 text-[#78350F] border-amber-200';
  return 'bg-stone-100 text-stone-700 border-stone-200';
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function replaceExcerptInContent(
  originalContent: string,
  targetExcerpt: string,
  replacement: string
): { updated: string; matched: boolean } {
  const cleanTarget = targetExcerpt.trim();
  const cleanReplacement = replacement.trim();
  if (!cleanTarget || !cleanReplacement) {
    return { updated: originalContent, matched: false };
  }
  if (originalContent.includes(cleanTarget)) {
    return {
      updated: originalContent.replace(cleanTarget, cleanReplacement),
      matched: true,
    };
  }
  // Fallback: normalize internal whitespace in matching pattern
  const escapedWords = cleanTarget
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escapedWords.length >= 3) {
    const flexibleRegex = new RegExp(escapedWords.join('\\s+'));
    if (flexibleRegex.test(originalContent)) {
      return {
        updated: originalContent.replace(flexibleRegex, cleanReplacement),
        matched: true,
      };
    }
  }
  return { updated: originalContent, matched: false };
}

export const PeerReviewSimulationView: React.FC<PeerReviewSimulationViewProps> = ({
  uid,
  project,
  chapters,
  pages,
  sources,
  displayPageNumById,
  onJumpToPage,
}) => {
  const [selectedTier, setSelectedTier] = useState<JournalTierId>('q1_international');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<PeerReviewSimulationResult | null>(null);
  const [activeReviewerIdx, setActiveReviewerIdx] = useState<number>(0);

  const [addingChapterId, setAddingChapterId] = useState<string | null>(null);
  const [addedChapterTitles, setAddedChapterTitles] = useState<Record<string, boolean>>({});
  const [applyingRevisionId, setApplyingRevisionId] = useState<string | null>(null);
  const [appliedRevisionIds, setAppliedRevisionIds] = useState<Record<string, boolean>>({});
  const [copiedRebuttalId, setCopiedRebuttalId] = useState<string | null>(null);
  const [customRebuttals, setCustomRebuttals] = useState<Record<string, string>>({});

  const orderedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const chapterMap = useMemo(
    () => new Map(orderedChapters.map((c) => [c.id, c])),
    [orderedChapters]
  );

  const sourceBalance = useMemo(() => computeSourceBalance(sources), [sources]);
  const arabicDiversity = useMemo(() => computeArabicDiversityStats(sources), [sources]);

  const pageSnapshotStats = useMemo(() => {
    const totalWords = pages.reduce(
      (sum, p) => sum + (p.content.trim() ? p.content.trim().split(/\s+/).length : 0),
      0
    );
    const totalFootnotes = pages.reduce((sum, p) => sum + (p.footnotes?.length || 0), 0);
    return { totalWords, totalFootnotes };
  }, [pages]);

  const handleRunSimulation = async () => {
    if (orderedChapters.length === 0 && pages.length === 0) {
      setError('يرجى إعداد هيكل الفصول أو تأليف صفحة واحدة على الأقل قبل تشغيل محاكاة التحكيم.');
      return;
    }

    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const chaptersPayload = orderedChapters.map((ch) => ({
        id: ch.id,
        orderIndex: ch.orderIndex,
        title: ch.title,
        objective: ch.objective || '',
        targetPages: ch.targetPages,
        draftedPages: pages.filter((p) => p.chapterId === ch.id).length,
      }));

      // Spread sampled pages across the manuscript (up to 10 representative pages)
      const sampledPages =
        pages.length <= 10
          ? pages
          : pages.filter((_, idx) => idx % Math.ceil(pages.length / 10) === 0).slice(0, 10);

      const pagesPayload = sampledPages.map((pg) => {
        const ch = chapterMap.get(pg.chapterId);
        const displayNum = displayPageNumById.get(pg.id) ?? pg.pageNumber;
        return {
          pageId: pg.id,
          pageNumber: displayNum,
          chapterTitle: ch?.title || '',
          sectionTitle: pg.sectionTitle || `صفحة ${toArabicIndic(displayNum)}`,
          content: pg.content || '',
          footnotesCount: pg.footnotes?.length || 0,
        };
      });

      const data = await fetchApiJson<PeerReviewSimulationResult>(
        '/api/manuscript/peer-review-simulation',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            subtitle: project.subtitle || '',
            field: project.field,
            documentType: project.documentType,
            citationStyle: project.citationStyle,
            journalTier: selectedTier,
            chapters: chaptersPayload,
            pages: pagesPayload,
            sourcesSummary: {
              total: sourceBalance.total,
              arabicPct: sourceBalance.arabicPct,
              foreignPct: sourceBalance.foreignPct,
              isDiverse: arabicDiversity.isDiverse,
            },
          }),
        }
      );

      setResult(data);
      setActiveReviewerIdx(0);
      setAppliedRevisionIds({});
      const initialRebuttals: Record<string, string> = {};
      for (const rev of data.pageRevisions || []) {
        initialRebuttals[rev.id] = rev.rebuttalTemplateArabic;
      }
      setCustomRebuttals(initialRebuttals);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام محاكاة مراجعة الأقران في الوقت الحالي.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAddSuggestedChapter = async (item: StructuralImprovementItem) => {
    const suggestion = item.suggestedChapterToAdd;
    if (!suggestion || !suggestion.title.trim()) return;

    setAddingChapterId(item.id);
    setError(null);
    setNotice(null);
    try {
      const nextOrder =
        orderedChapters.reduce((max, ch) => Math.max(max, ch.orderIndex), 0) + 1;
      await createSingleChapter(uid, project.id, {
        orderIndex: nextOrder,
        title: suggestion.title.trim(),
        objective: suggestion.objective.trim(),
        targetPages: suggestion.targetPages || 25,
      });
      setAddedChapterTitles((prev) => ({
        ...prev,
        [suggestion.title.trim().toLowerCase()]: true,
      }));
      setNotice(`تمت إضافة الفصل المقترح «${suggestion.title}» إلى هيكل البحث بنجاح.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر إضافة الفصل المقترح إلى هيكل البحث.'
      );
    } finally {
      setAddingChapterId(null);
    }
  };

  const handleApplyPageRevision = async (rev: PeerReviewPageRevision) => {
    const targetPage = pages.find((p) => p.id === rev.pageId);
    if (!targetPage) {
      setError('الصفحة المرتبطة بهذا التعديل غير موجودة في المخطوط الحالي.');
      return;
    }

    const { updated, matched } = replaceExcerptInContent(
      targetPage.content || '',
      rev.targetExcerpt,
      rev.suggestedAcademicRevision
    );

    if (!matched) {
      setError(
        'تم تعديل المقطع المستهدف يدوياً سابقاً ولم يعد مطابقاً حرفياً. يمكنك فتح الصفحة ومقارنة النص ثم نسخه.'
      );
      return;
    }

    setApplyingRevisionId(rev.id);
    setError(null);
    setNotice(null);
    try {
      await createOrSavePage(uid, project.id, {
        id: targetPage.id,
        chapterId: targetPage.chapterId,
        pageNumber: targetPage.pageNumber,
        sectionTitle: targetPage.sectionTitle,
        content: updated,
        footnotes: targetPage.footnotes || [],
        humanityScore: targetPage.humanityScore,
        linguisticScore: targetPage.linguisticScore,
        citationAuditStatus: targetPage.citationAuditStatus || 'pending',
      });
      setAppliedRevisionIds((prev) => ({ ...prev, [rev.id]: true }));
      const displayNum = displayPageNumById.get(targetPage.id) ?? targetPage.pageNumber;
      setNotice(
        `تم اعتماد التعديل الأكاديمي في الصفحة ص ${toArabicIndic(displayNum)} وتحديث المخطوط مع الحفاظ على الحواشي.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر حفظ التعديل الأكاديمي في الصفحة.'
      );
    } finally {
      setApplyingRevisionId(null);
    }
  };

  const handleCopyRebuttal = async (revId: string) => {
    const text = customRebuttals[revId] || '';
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRebuttalId(revId);
      setTimeout(() => {
        setCopiedRebuttalId((curr) => (curr === revId ? null : curr));
      }, 2200);
    } catch {
      setError('تعذر النسخ إلى الحافظة تلقائياً؛ يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleExportDossier = () => {
    if (!result) return;
    const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>ملف محاكاة مراجعة الأقران - ${escapeHtml(project.title)}</title>
<style>
  body { font-family: 'Amiri', 'Traditional Arabic', Georgia, serif; line-height: 1.8; color: #1C1917; max-width: 900px; margin: 36px auto; padding: 0 24px; }
  h1, h2, h3 { color: #1E3A8A; }
  .box { border: 1px solid #D6D3D1; padding: 16px 20px; margin-bottom: 18px; background: #FBF9F5; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #D6D3D1; padding: 10px 12px; text-align: right; vertical-align: top; }
  th { background: #F3EFE8; color: #1C1917; }
</style>
</head>
<body>
  <h1>ملف محاكاة مراجعة الأقران ومصفوفة الردود (Response to Reviewers)</h1>
  <div class="box">
    <p><strong>المخطوط:</strong> ${escapeHtml(project.title)}</p>
    <p><strong>الباحث:</strong> ${escapeHtml(project.authorName)} | <strong>التخصص:</strong> ${escapeHtml(project.field)}</p>
    <p><strong>المعيار المحاكي:</strong> ${escapeHtml(result.journalTierLabel)}</p>
    <p><strong>قرار هيئة التحرير:</strong> ${escapeHtml(result.decisionLabel)} (${toArabicIndic(result.overallJournalScore)}/١٠٠ — احتمال القبول: ${toArabicIndic(result.estimatedAcceptanceChancePct)}٪)</p>
    <p><strong>خطاب رئيس التحرير:</strong> ${escapeHtml(result.editorLetter)}</p>
  </div>

  <h2>تقارير المحكمين المتخصصين</h2>
  ${result.reviewers
    .map(
      (r) => `
    <div class="box">
      <h3>${escapeHtml(r.reviewerTitle)} — ${escapeHtml(r.specialtyFocus)} (${toArabicIndic(r.score)}/١٠٠)</h3>
      <p><strong>التوصية:</strong> ${escapeHtml(r.recommendationLabel)}</p>
      <p>${escapeHtml(r.summaryAssessment)}</p>
      <p><strong>نقاط القوة:</strong> ${r.strengths.map(escapeHtml).join(' | ')}</p>
      <p><strong>التحفظات والمآخذ:</strong> ${r.concerns.map(escapeHtml).join(' | ')}</p>
    </div>`
    )
    .join('')}

  <h2>خطة التحسينات الهيكلية</h2>
  <ul>
    ${result.structuralImprovements
      .map(
        (st) => `
      <li>
        <strong>[${escapeHtml(PRIORITY_LABELS[st.priority])}] ${escapeHtml(st.title)}</strong> (${escapeHtml(st.targetScope)})<br/>
        ${escapeHtml(st.rationaleArabic)}<br/>
        الخطوات: ${st.actionableSteps.map(escapeHtml).join(' ؛ ')}
      </li>`
      )
      .join('')}
  </ul>

  <h2>مصفوفة التعديلات التطبيقية والرد على المحكمين</h2>
  <table>
    <thead>
      <tr>
        <th>الموقع</th>
        <th>ملاحظة المحكم</th>
        <th>الصياغة المحسنة المقترحة</th>
        <th>رد الباحث الرسمي (Rebuttal)</th>
      </tr>
    </thead>
    <tbody>
      ${result.pageRevisions
        .map((pr) => {
          const rebuttal = customRebuttals[pr.id] ?? pr.rebuttalTemplateArabic;
          return `
        <tr>
          <td>ص ${toArabicIndic(pr.pageNumber)} — ${escapeHtml(pr.sectionTitle)}<br/><small>${escapeHtml(pr.reviewerTitle)}</small></td>
          <td>${escapeHtml(pr.issueDescription)}</td>
          <td>${escapeHtml(pr.suggestedAcademicRevision)}</td>
          <td>${escapeHtml(rebuttal)}</td>
        </tr>`;
        })
        .join('')}
    </tbody>
  </table>
</body>
</html>`;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `peer_review_dossier_${project.id}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice('تم تنزيل ملف التحكيم ومصفوفة الردود الأكاديمية (.doc) على جهازك.');
  };

  const activeReviewer = result?.reviewers?.[activeReviewerIdx] || result?.reviewers?.[0];

  return (
    <div className="space-y-6">
      {/* Control & Journal Rubric Header Card */}
      <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#1E3A8A]">
              <Scale className="w-5 h-5" />
              <span className="text-xs font-bold tracking-wide">
                نظام محاكاة لجنة التحكيم العلمية مزدوجة التعمية
              </span>
            </div>
            <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
              محاكاة مراجعة الأقران (Peer Review Simulation)
            </h2>
            <p className="text-sm text-stone-600 max-w-3xl leading-relaxed">
              تقييم مسودة المخطوط عبر هيئة تحرير افتراضية من ٣ محكمين متخصصين وفق معايير المجلات العلمية المحكمة أو لجان الأطروحات، مع خارطة تحسينات هيكلية وتعديلات تطبيقية ومصفوفة رد أكاديمي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {result && (
              <button
                type="button"
                onClick={handleExportDossier}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded-md hover:bg-[#78350F]/10 transition-colors cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>تصدير مصفوفة الردود (.doc)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRunSimulation()}
              disabled={loading || (orderedChapters.length === 0 && pages.length === 0)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1E3A8A] text-white text-xs font-bold rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ تحكيم المخطوط عبر ٣ محكمين...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{result ? 'إعادة محاكاة التحكيم' : 'بدء محاكاة مراجعة الأقران'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Journal Tier Selector */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-stone-700">
            اختر الإطار المعياري للتحكيم الأكاديمي:
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {JOURNAL_TIER_OPTIONS.map((tier) => {
              const selected = selectedTier === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setSelectedTier(tier.id)}
                  className={`text-right p-4 rounded-md border transition-colors cursor-pointer space-y-1.5 ${
                    selected
                      ? 'bg-[#1E3A8A]/[0.04] border-[#1E3A8A] text-[#1C1917]'
                      : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:border-stone-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#1C1917]">{tier.title}</span>
                    <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-white border border-stone-200 text-stone-600">
                      {tier.standardCode}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600 leading-relaxed">{tier.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Manuscript Snapshot Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-stone-200 text-xs">
          <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded">
            <div className="text-stone-500">الفصول المخططة</div>
            <div className="font-bold text-base text-[#1C1917] tabular-nums mt-0.5">
              {toArabicIndic(orderedChapters.length)} فصل
            </div>
          </div>
          <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded">
            <div className="text-stone-500">الصفحات المؤلفة</div>
            <div className="font-bold text-base text-[#1C1917] tabular-nums mt-0.5">
              {toArabicIndic(pages.length)} صفحة
            </div>
          </div>
          <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded">
            <div className="text-stone-500">حجم المتن والكلمات</div>
            <div className="font-bold text-base text-[#1C1917] tabular-nums mt-0.5">
              {toArabicIndic(pageSnapshotStats.totalWords)} كلمة
            </div>
          </div>
          <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded">
            <div className="text-stone-500">توازن المراجع (٦٠٪/٤٠٪)</div>
            <div className="font-bold text-base text-[#1C1917] tabular-nums mt-0.5">
              {toArabicIndic(sourceBalance.arabicPct)}٪ / {toArabicIndic(sourceBalance.foreignPct)}٪
            </div>
          </div>
          <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded">
            <div className="text-stone-500">قالب التوثيق النشط</div>
            <div className="font-bold text-sm text-[#1E3A8A] mt-0.5 truncate">
              {getCitationStyleShortLabel(project.citationStyle)}
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-semibold underline cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-md flex items-center gap-2.5 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {/* Pre-Run Empty / Ready State */}
      {!result && !loading && (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-md bg-[#FBF9F5] border border-stone-200 flex items-center justify-center text-[#1E3A8A]">
            <Award className="w-6 h-6" />
          </div>
          <h3 className="font-academic text-xl font-bold text-[#1C1917]">
            اللجنة العلمية جاهزة لتقييم مسودة «{project.title}»
          </h3>
          <p className="text-sm text-stone-600 max-w-2xl mx-auto leading-relaxed">
            سيقوم المحكمون الثلاثة بفحص البناء الهيكلي للفصول، ومراجعة العينات النصية وحواشيها السفلية، ومطابقة التنوع المرجعي والرزانة اللغوية مع معيار التحكيم المختار أعلاه، ثم إصدار قرار تحريري مفصّل وقابل للتطبيق المباشر.
          </p>
        </div>
      )}

      {loading && (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#1E3A8A] mx-auto" />
          <div className="font-academic text-lg font-bold text-[#1C1917]">
            تعقد لجنة التحكيم مداولاتها مزدوجة التعمية...
          </div>
          <p className="text-xs text-stone-600">
            يجري الآن فحص الهيكل العام، وتقويم الأدبيات المرجعية، ومراجعة الأسلوب الأكاديمي وفق معايير النشر المحكم.
          </p>
        </div>
      )}

      {/* Full Simulation Results */}
      {result && !loading && (
        <div className="space-y-6">
          {/* 1. Editorial Board Decision + 6-Pillar Rubric */}
          {(() => {
            const decStyle = getDecisionStyle(result.decisionCode);
            return (
              <div className="bg-white border border-stone-200 rounded-md p-6 space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  <div
                    className={`lg:col-span-5 p-5 rounded-md border ${decStyle.borderClass} ${decStyle.bgClass} flex flex-col justify-between space-y-4`}
                  >
                    <div className="space-y-2">
                      <div className="text-[11px] font-mono font-bold tracking-wider text-stone-600">
                        EDITORIAL DECISION — {decStyle.codeTag}
                      </div>
                      <h3 className={`font-academic text-2xl font-bold ${decStyle.textClass}`}>
                        {result.decisionLabel}
                      </h3>
                      <p className="text-xs text-stone-600">{result.journalTierLabel}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-stone-200/80">
                      <div>
                        <div className="text-[11px] text-stone-600">الدرجة التحكيمية العامة</div>
                        <div className="text-2xl font-bold text-[#1C1917] tabular-nums">
                          {toArabicIndic(result.overallJournalScore)}
                          <span className="text-xs font-normal text-stone-500"> / ١٠٠</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-stone-600">احتمال القبول بعد التعديل</div>
                        <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums">
                          {toArabicIndic(result.estimatedAcceptanceChancePct)}٪
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 p-5 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-academic text-base font-bold text-[#1C1917]">
                        خطاب رئيس التحرير والملخص التنفيذي للجنة
                      </h4>
                      <span className="text-[11px] font-medium text-stone-500">
                        {toArabicIndic(result.reviewers.length)} محكمين متخصصين
                      </span>
                    </div>
                    <p className="font-academic text-base text-[#1C1917] leading-relaxed">
                      {result.editorLetter}
                    </p>
                  </div>
                </div>

                {/* 6-Pillar Rubric Grid */}
                <div className="space-y-3 pt-2 border-t border-stone-200">
                  <h4 className="text-sm font-bold text-[#1C1917]">
                    بطاقة درجات التحكيم وفق المحاور العلمية الستة
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {RUBRIC_CRITERIA_META.map((criterion) => {
                      const score = result.criterionScores[criterion.key] ?? 0;
                      const barColor =
                        score >= 82
                          ? 'bg-emerald-700'
                          : score >= 68
                          ? 'bg-[#1E3A8A]'
                          : 'bg-[#78350F]';
                      return (
                        <div
                          key={criterion.key}
                          className="p-3.5 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#1C1917]">
                              {criterion.label}
                            </span>
                            <span className="text-sm font-bold text-[#1E3A8A] tabular-nums">
                              {toArabicIndic(score)}٪
                            </span>
                          </div>
                          <div className="w-full h-2 bg-stone-200 rounded-sm overflow-hidden">
                            <div
                              className={`h-full ${barColor} transition-all`}
                              style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-stone-600 leading-relaxed">
                            {criterion.description}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 2. Three Specialist Peer Reviewers */}
          <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-4">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#1E3A8A]" />
                <h3 className="font-academic text-xl font-bold text-[#1C1917]">
                  تقارير المحكمين المتخصصين ({toArabicIndic(result.reviewers.length)})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {result.reviewers.map((rev, idx) => {
                  const active = idx === activeReviewerIdx;
                  return (
                    <button
                      key={rev.reviewerId || idx}
                      type="button"
                      onClick={() => setActiveReviewerIdx(idx)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer tabular-nums ${
                        active
                          ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                          : 'bg-[#FBF9F5] text-stone-700 border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      {rev.reviewerTitle} ({toArabicIndic(rev.score)}٪)
                    </button>
                  );
                })}
              </div>
            </div>

            {activeReviewer && (
              <div className="space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-md bg-[#FBF9F5] border border-stone-200">
                  <div className="space-y-1">
                    <div className="text-base font-bold text-[#1C1917]">
                      {activeReviewer.reviewerTitle}
                    </div>
                    <div className="text-xs text-stone-600">
                      نطاق التخصص: {activeReviewer.specialtyFocus}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-left">
                      <div className="text-[11px] text-stone-500">التوصية</div>
                      <div className="text-xs font-bold text-[#1E3A8A]">
                        {activeReviewer.recommendationLabel}
                      </div>
                    </div>
                    <div className="px-3 py-1.5 bg-white border border-stone-200 rounded text-sm font-bold text-[#1C1917] tabular-nums">
                      {toArabicIndic(activeReviewer.score)} / ١٠٠
                    </div>
                  </div>
                </div>

                <p className="font-academic text-base text-[#1C1917] leading-relaxed px-1">
                  {activeReviewer.summaryAssessment}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-md border border-emerald-200 bg-emerald-50/40 space-y-2">
                    <div className="text-xs font-bold text-emerald-900">
                      نقاط القوة التي رصدها المحكم
                    </div>
                    <ul className="space-y-1.5 text-xs text-stone-800 list-disc pr-4">
                      {activeReviewer.strengths.map((s, i) => (
                        <li key={i} className="leading-relaxed">
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-md border border-amber-200 bg-amber-50/40 space-y-2">
                    <div className="text-xs font-bold text-[#78350F]">
                      المآخذ والتحفظات العلمية المطلوب معالجتها
                    </div>
                    <ul className="space-y-1.5 text-xs text-stone-800 list-disc pr-4">
                      {activeReviewer.concerns.map((c, i) => (
                        <li key={i} className="leading-relaxed">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Structural Improvements Roadmap */}
          <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-4">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-[#1E3A8A]" />
                <h3 className="font-academic text-xl font-bold text-[#1C1917]">
                  التحسينات الهيكلية والمنهجية المقترحة ({toArabicIndic(result.structuralImprovements.length)})
                </h3>
              </div>
              <span className="text-xs text-stone-500">
                توصيات على مستوى بناء الفصول والمنهج والمصادر
              </span>
            </div>

            <div className="space-y-4">
              {result.structuralImprovements.map((item) => {
                const suggested = item.suggestedChapterToAdd;
                const normalizedSuggestedTitle = (suggested?.title || '').trim().toLowerCase();
                const alreadyExistsInChapters =
                  Boolean(normalizedSuggestedTitle) &&
                  (addedChapterTitles[normalizedSuggestedTitle] ||
                    orderedChapters.some(
                      (c) => c.title.trim().toLowerCase() === normalizedSuggestedTitle
                    ));

                return (
                  <div
                    key={item.id}
                    className="p-5 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-bold border rounded ${getPriorityStyle(
                            item.priority
                          )}`}
                        >
                          {PRIORITY_LABELS[item.priority]}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-white border border-stone-200 text-stone-700 rounded">
                          {CATEGORY_LABELS[item.category] || item.category}
                        </span>
                        <span className="text-[11px] text-stone-500">
                          النطاق: {item.targetScope}
                        </span>
                      </div>
                    </div>

                    <h4 className="font-academic text-lg font-bold text-[#1C1917]">
                      {item.title}
                    </h4>

                    <p className="text-xs text-stone-700 leading-relaxed">
                      {item.rationaleArabic}
                    </p>

                    {item.actionableSteps.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-bold text-stone-600">
                          الخطوات الإجرائية الموصى بها:
                        </div>
                        <ol className="space-y-1 text-xs text-stone-800 list-decimal pr-5">
                          {item.actionableSteps.map((step, sIdx) => (
                            <li key={sIdx} className="leading-relaxed">
                              {step}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {suggested && suggested.title.trim() && (
                      <div className="mt-3 p-3.5 rounded border border-[#1E3A8A]/25 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-xs font-bold text-[#1E3A8A]">
                            فصل مقترح لإغلاق الفجوة الهيكلية: «{suggested.title}» (
                            {toArabicIndic(suggested.targetPages)} صفحة)
                          </div>
                          <p className="text-[11px] text-stone-600">{suggested.objective}</p>
                        </div>

                        {alreadyExistsInChapters ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>تمت إضافته لهيكل الكتاب</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleAddSuggestedChapter(item)}
                            disabled={addingChapterId === item.id}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {addingChapterId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <BookPlus className="w-3.5 h-3.5" />
                            )}
                            <span>إضافة الفصل المقترح لهيكل الكتاب</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Page-Level Academic Revisions & Response-to-Reviewers Matrix */}
          <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-200 pb-4">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#1E3A8A]" />
                <h3 className="font-academic text-xl font-bold text-[#1C1917]">
                  تعديلات الصفحات التطبيقية ومصفوفة الرد على المحكمين (
                  {toArabicIndic(result.pageRevisions.length)})
                </h3>
              </div>
              <span className="text-xs text-stone-500">
                تطبيق مباشر في المخطوط مع الحفاظ على أرقام الحواشي السفلية
              </span>
            </div>

            {result.pageRevisions.length === 0 ? (
              <div className="p-6 text-center text-xs text-stone-600 bg-[#FBF9F5] border border-stone-200 rounded">
                لا توجد مقاطع نصية كافية في المسودة لتوليد تعديلات تطبيقية على مستوى الصفحات. أضف نصاً علمياً ثم أعد المحاكاة.
              </div>
            ) : (
              <div className="space-y-5">
                {result.pageRevisions.map((rev) => {
                  const targetPage = pages.find((p) => p.id === rev.pageId);
                  const displayNum = targetPage
                    ? displayPageNumById.get(targetPage.id) ?? targetPage.pageNumber
                    : rev.pageNumber;
                  const isApplied = Boolean(appliedRevisionIds[rev.id]);
                  const rebuttalValue =
                    customRebuttals[rev.id] ?? rev.rebuttalTemplateArabic;

                  return (
                    <div
                      key={rev.id}
                      className="p-5 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 text-xs font-bold bg-[#1E3A8A] text-white rounded tabular-nums">
                            ص {toArabicIndic(displayNum)}
                          </span>
                          <span className="font-bold text-sm text-[#1C1917]">
                            {rev.sectionTitle}
                          </span>
                          <span className="text-xs text-stone-500">
                            — {rev.reviewerTitle}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-bold border rounded ${getPriorityStyle(
                              rev.priority
                            )}`}
                          >
                            {PRIORITY_LABELS[rev.priority]}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {targetPage && (
                            <button
                              type="button"
                              onClick={() => onJumpToPage(targetPage.chapterId, targetPage.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded hover:bg-stone-100 transition-colors cursor-pointer"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>تحرير الصفحة</span>
                              <ArrowUpLeft className="w-3 h-3" />
                            </button>
                          )}

                          {isApplied ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>تم اعتماد التعديل</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleApplyPageRevision(rev)}
                              disabled={!targetPage || applyingRevisionId === rev.id}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45"
                            >
                              {applyingRevisionId === rev.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>اعتماد التعديل الأكاديمي في الصفحة</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="text-xs text-stone-800 bg-white p-3 rounded border border-stone-200">
                        <strong className="text-[#78350F]">ملاحظة المحكم: </strong>
                        {rev.issueDescription}
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                        <div className="p-3.5 rounded border border-red-200 bg-red-50/40 space-y-1.5">
                          <div className="text-[11px] font-bold text-red-900">
                            المقطع المستهدف في المسودة الحالية
                          </div>
                          <p className="font-academic text-sm text-stone-800 leading-relaxed">
                            {rev.targetExcerpt}
                          </p>
                        </div>

                        <div className="p-3.5 rounded border border-emerald-200 bg-emerald-50/40 space-y-1.5">
                          <div className="text-[11px] font-bold text-emerald-900">
                            الصياغة الأكاديمية المحسّنة المقترحة
                          </div>
                          <p className="font-academic text-sm text-[#1C1917] leading-relaxed">
                            {rev.suggestedAcademicRevision}
                          </p>
                        </div>
                      </div>

                      {/* Editable Response-to-Reviewer Rebuttal Box */}
                      <div className="p-3.5 rounded border border-stone-200 bg-white space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`rebuttal-${rev.id}`}
                            className="text-[11px] font-bold text-[#1E3A8A]"
                          >
                            مسودة خطاب الرد على المحكم (قابل للتخصيص والتصدير):
                          </label>
                          <button
                            type="button"
                            onClick={() => void handleCopyRebuttal(rev.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:bg-stone-100 transition-colors cursor-pointer"
                          >
                            {copiedRebuttalId === rev.id ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                <span>تم النسخ</span>
                              </>
                            ) : (
                              <>
                                <ClipboardCopy className="w-3 h-3" />
                                <span>نسخ رد الباحث</span>
                              </>
                            )}
                          </button>
                        </div>
                        <textarea
                          id={`rebuttal-${rev.id}`}
                          rows={2}
                          value={rebuttalValue}
                          onChange={(e) =>
                            setCustomRebuttals((prev) => ({
                              ...prev,
                              [rev.id]: e.target.value,
                            }))
                          }
                          className="w-full text-xs text-stone-800 bg-[#FBF9F5] border border-stone-200 rounded p-2.5 leading-relaxed focus:outline-none focus:border-[#1E3A8A]"
                        />
                      </div>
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
