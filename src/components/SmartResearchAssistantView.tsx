import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookCheck,
  BookOpen,
  CheckCircle2,
  Compass,
  Copy,
  Check,
  FileCheck2,
  Layers,
  Lightbulb,
  Loader2,
  RefreshCw,
  SearchCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ChapterKeyFinding,
  ChapterResearchGap,
  ChapterStatus,
  CompletedChapterExecutiveBrief,
  ManuscriptPage,
  ResearchGapSeverity,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';
import { countArabicWords } from '../lib/versionDiff';

interface SmartResearchAssistantViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onUpdateChapterStatus?: (chapterId: string, status: ChapterStatus) => Promise<void>;
}

interface SmartAssistantApiResponse {
  chapterId: string;
  executiveSummary: string;
  objectiveAlignmentPct: number;
  alignmentNotes: string;
  nextStepRecommendation: string;
  keyFindings: ChapterKeyFinding[];
  researchGaps: ChapterResearchGap[];
  generatedAt: string;
}

const BRIEF_CACHE_PREFIX = 'mishkat_smart_research_briefs_v1_';

function getPageTimestampMs(pg: ManuscriptPage): number {
  const ts = pg.updatedAt as unknown as { toMillis?: () => number; seconds?: number } | undefined;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function buildChapterFingerprint(chapter: Chapter, chapterPages: ManuscriptPage[]): string {
  const totalWords = chapterPages.reduce((sum, pg) => sum + countArabicWords(pg.content || ''), 0);
  const totalFootnotes = chapterPages.reduce(
    (sum, pg) => sum + (Array.isArray(pg.footnotes) ? pg.footnotes.length : 0),
    0
  );
  const latestMs = chapterPages.reduce((max, pg) => Math.max(max, getPageTimestampMs(pg)), 0);
  return `${chapter.status}:${chapterPages.length}:${totalWords}:${totalFootnotes}:${latestMs}`;
}

function getGapSeverityStyles(severity: ResearchGapSeverity): {
  label: string;
  badgeClass: string;
  surfaceClass: string;
} {
  if (severity === 'critical') {
    return {
      label: 'أولوية قصوى',
      badgeClass: 'bg-red-50 text-red-900 border-red-200',
      surfaceClass: 'border-red-200 bg-red-50/30',
    };
  }
  if (severity === 'moderate') {
    return {
      label: 'أولوية متوسطة',
      badgeClass: 'bg-amber-50 text-[#78350F] border-amber-200',
      surfaceClass: 'border-amber-200 bg-[#FBF9F5]',
    };
  }
  return {
    label: 'تحسين تكميلي',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
    surfaceClass: 'border-stone-200 bg-white',
  };
}

export const SmartResearchAssistantView: React.FC<SmartResearchAssistantViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  displayPageNumById,
  onJumpToPage,
  onUpdateChapterStatus,
}) => {
  const storageKey = `${BRIEF_CACHE_PREFIX}${project.id}`;

  const [briefsByChapterId, setBriefsByChapterId] = useState<
    Record<string, CompletedChapterExecutiveBrief>
  >(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, CompletedChapterExecutiveBrief>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore invalid cache
    }
    return {};
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, CompletedChapterExecutiveBrief>;
        if (parsed && typeof parsed === 'object') {
          setBriefsByChapterId(parsed);
          return;
        }
      }
    } catch {
      // ignore
    }
    setBriefsByChapterId({});
  }, [storageKey]);

  const [subTab, setSubTab] = useState<'chapters' | 'gaps_map'>('chapters');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('');
  const [generatingChapterId, setGeneratingChapterId] = useState<string | null>(null);
  const [autoQueueIds, setAutoQueueIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedChapterId, setCopiedChapterId] = useState<string | null>(null);
  const [updatingStatusChapterId, setUpdatingStatusChapterId] = useState<string | null>(null);

  const inFlightChapterRef = useRef<string | null>(null);

  const chapterSummaries = useMemo(() => {
    const pagesByChapter = new Map<string, ManuscriptPage[]>();
    for (const pg of pages) {
      const arr = pagesByChapter.get(pg.chapterId) || [];
      arr.push(pg);
      pagesByChapter.set(pg.chapterId, arr);
    }

    return [...chapters]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((ch) => {
        const chPages = (pagesByChapter.get(ch.id) || []).sort(
          (a, b) => a.pageNumber - b.pageNumber
        );
        const totalWords = chPages.reduce((sum, pg) => sum + countArabicWords(pg.content || ''), 0);
        const footnotesCount = chPages.reduce(
          (sum, pg) => sum + (Array.isArray(pg.footnotes) ? pg.footnotes.length : 0),
          0
        );
        const targetPages = Math.max(1, ch.targetPages || 1);
        const reachedTarget = chPages.length >= targetPages;
        const isCompleted = ch.status === 'audited' || reachedTarget;
        const completionReason: CompletedChapterExecutiveBrief['completionReason'] =
          ch.status === 'audited'
            ? 'audited_status'
            : reachedTarget
              ? 'target_pages_reached'
              : 'manual_analysis';
        const fingerprint = buildChapterFingerprint(ch, chPages);
        const cachedBrief = briefsByChapterId[ch.id];
        const isBriefFresh = Boolean(
          cachedBrief && cachedBrief.contentFingerprint === fingerprint
        );

        return {
          chapter: ch,
          pages: chPages,
          totalWords,
          footnotesCount,
          targetPages,
          isCompleted,
          completionReason,
          fingerprint,
          cachedBrief,
          isBriefFresh,
        };
      });
  }, [chapters, pages, briefsByChapterId]);

  const completedSummaries = useMemo(
    () => chapterSummaries.filter((c) => c.isCompleted && c.pages.length > 0),
    [chapterSummaries]
  );

  const inProgressSummaries = useMemo(
    () => chapterSummaries.filter((c) => !c.isCompleted && c.pages.length > 0),
    [chapterSummaries]
  );

  const unstartedSummaries = useMemo(
    () => chapterSummaries.filter((c) => c.pages.length === 0),
    [chapterSummaries]
  );

  // Maintain active chapter selection
  useEffect(() => {
    if (
      selectedChapterId &&
      chapterSummaries.some((c) => c.chapter.id === selectedChapterId)
    ) {
      return;
    }
    const firstCompleted = completedSummaries[0]?.chapter.id;
    const firstDrafted = inProgressSummaries[0]?.chapter.id;
    const firstAny = chapterSummaries[0]?.chapter.id || '';
    setSelectedChapterId(firstCompleted || firstDrafted || firstAny);
  }, [selectedChapterId, chapterSummaries, completedSummaries, inProgressSummaries]);

  const persistBrief = useCallback(
    (chapterId: string, brief: CompletedChapterExecutiveBrief) => {
      setBriefsByChapterId((prev) => {
        const next = { ...prev, [chapterId]: brief };
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    [storageKey]
  );

  const generateChapterBrief = useCallback(
    async (chapterId: string): Promise<boolean> => {
      const target = chapterSummaries.find((c) => c.chapter.id === chapterId);
      if (!target || target.pages.length === 0) return false;
      if (inFlightChapterRef.current === chapterId) return false;

      inFlightChapterRef.current = chapterId;
      setGeneratingChapterId(chapterId);
      setErrorMsg(null);

      try {
        const payload = {
          projectTitle: project.title,
          subtitle: project.subtitle || '',
          field: project.field,
          documentType: project.documentType,
          outlineSummary: project.outlineSummary || '',
          chapter: {
            id: target.chapter.id,
            orderIndex: target.chapter.orderIndex,
            title: target.chapter.title,
            objective: target.chapter.objective,
            targetPages: target.targetPages,
            status: target.chapter.status,
          },
          chapterPages: target.pages.map((pg) => ({
            pageNumber: displayPageNumById.get(pg.id) || pg.pageNumber,
            sectionTitle: pg.sectionTitle,
            content: pg.content,
            footnotesCount: Array.isArray(pg.footnotes) ? pg.footnotes.length : 0,
          })),
          otherChaptersSummary: chapterSummaries
            .filter((c) => c.chapter.id !== chapterId)
            .map((c) => ({
              orderIndex: c.chapter.orderIndex,
              title: c.chapter.title,
              objective: c.chapter.objective,
              draftedPages: c.pages.length,
              targetPages: c.targetPages,
              status: c.chapter.status,
            })),
          sourcesCount: sources.length,
        };

        const data = await fetchApiJson<SmartAssistantApiResponse>(
          '/api/manuscript/smart-research-assistant',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );

        const brief: CompletedChapterExecutiveBrief = {
          chapterId: target.chapter.id,
          chapterOrder: target.chapter.orderIndex,
          chapterTitle: target.chapter.title,
          completionReason: target.completionReason,
          draftedPagesCount: target.pages.length,
          targetPagesCount: target.targetPages,
          totalWords: target.totalWords,
          footnotesCount: target.footnotesCount,
          executiveSummary: data.executiveSummary,
          keyFindings: data.keyFindings || [],
          researchGaps: data.researchGaps || [],
          objectiveAlignmentPct: data.objectiveAlignmentPct,
          alignmentNotes: data.alignmentNotes,
          nextStepRecommendation: data.nextStepRecommendation,
          generatedAt: data.generatedAt || new Date().toISOString(),
          contentFingerprint: target.fingerprint,
        };

        persistBrief(target.chapter.id, brief);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'تعذر توليد الملخص التنفيذي للفصل عبر الخادم.';
        setErrorMsg(msg);
        return false;
      } finally {
        inFlightChapterRef.current = null;
        setGeneratingChapterId(null);
      }
    },
    [chapterSummaries, displayPageNumById, persistBrief, project, sources.length]
  );

  // Automatic sequential generation for completed chapters without a fresh brief
  const staleCompletedIds = useMemo(
    () =>
      completedSummaries
        .filter((c) => !c.isBriefFresh && c.totalWords >= 15)
        .map((c) => c.chapter.id),
    [completedSummaries]
  );

  const staleIdsSignature = staleCompletedIds.join(',');
  const attemptedAutoKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (staleCompletedIds.length === 0) {
      setAutoQueueIds([]);
      return;
    }

    let cancelled = false;
    const pendingToRun = staleCompletedIds.filter((id) => {
      const target = completedSummaries.find((c) => c.chapter.id === id);
      if (!target) return false;
      const attemptKey = `${id}:${target.fingerprint}`;
      return !attemptedAutoKeysRef.current.has(attemptKey);
    });

    if (pendingToRun.length === 0) return;

    setAutoQueueIds(pendingToRun);

    const runQueue = async () => {
      for (const id of pendingToRun) {
        if (cancelled) break;
        const target = completedSummaries.find((c) => c.chapter.id === id);
        if (!target) continue;
        attemptedAutoKeysRef.current.add(`${id}:${target.fingerprint}`);
        const ok = await generateChapterBrief(id);
        if (!cancelled) {
          setAutoQueueIds((prev) => prev.filter((item) => item !== id));
        }
        if (!ok) {
          // Stop automatic cascade on error so user sees error cleanly
          break;
        }
      }
    };

    void runQueue();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staleIdsSignature]);

  const handleRefreshAllCompleted = async () => {
    if (completedSummaries.length === 0) return;
    setErrorMsg(null);
    const ids = completedSummaries.map((c) => c.chapter.id);
    setAutoQueueIds(ids);
    for (const id of ids) {
      const ok = await generateChapterBrief(id);
      setAutoQueueIds((prev) => prev.filter((item) => item !== id));
      if (!ok) break;
    }
  };

  const handleMarkChapterCompleted = async (chapterId: string) => {
    if (!onUpdateChapterStatus) return;
    setUpdatingStatusChapterId(chapterId);
    setErrorMsg(null);
    try {
      await onUpdateChapterStatus(chapterId, 'audited');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث حالة اكتمال الفصل.');
    } finally {
      setUpdatingStatusChapterId(null);
    }
  };

  const handleCopyBrief = async (brief: CompletedChapterExecutiveBrief) => {
    const text = [
      `الملخص التنفيذي — الفصل ${brief.chapterOrder}: ${brief.chapterTitle}`,
      '',
      brief.executiveSummary,
      '',
      'النتائج الرئيسية:',
      ...brief.keyFindings.map((f, idx) => `${idx + 1}. ${f.title}: ${f.detail} (${f.evidenceBasis})`),
      '',
      'الفجوات البحثية المتبقية:',
      ...brief.researchGaps.map(
        (g, idx) => `${idx + 1}. [${g.categoryLabel}] ${g.gapTitle}: ${g.recommendedAction}`
      ),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedChapterId(brief.chapterId);
      setTimeout(() => setCopiedChapterId(null), 2000);
    } catch {
      // clipboard unsupported
    }
  };

  // Aggregated Research Metrics
  const aggregatedMetrics = useMemo(() => {
    const activeBriefs = chapterSummaries
      .map((c) => c.cachedBrief)
      .filter((b): b is CompletedChapterExecutiveBrief => Boolean(b));

    const allFindingsCount = activeBriefs.reduce((sum, b) => sum + b.keyFindings.length, 0);
    const allGaps = activeBriefs.flatMap((b) =>
      b.researchGaps.map((gap) => ({
        ...gap,
        chapterId: b.chapterId,
        chapterOrder: b.chapterOrder,
        chapterTitle: b.chapterTitle,
        firstPageId: chapterSummaries.find((c) => c.chapter.id === b.chapterId)?.pages[0]?.id,
      }))
    );

    const criticalGapsCount = allGaps.filter((g) => g.severity === 'critical').length;
    const avgAlignment =
      activeBriefs.length > 0
        ? Math.round(
            activeBriefs.reduce((sum, b) => sum + b.objectiveAlignmentPct, 0) / activeBriefs.length
          )
        : 0;

    return {
      activeBriefsCount: activeBriefs.length,
      allFindingsCount,
      allGaps,
      criticalGapsCount,
      avgAlignment,
    };
  }, [chapterSummaries]);

  const activeSummary = useMemo(
    () => chapterSummaries.find((c) => c.chapter.id === selectedChapterId) || null,
    [chapterSummaries, selectedChapterId]
  );

  const activeBrief = activeSummary?.cachedBrief || null;
  const isGeneratingActive = Boolean(activeSummary && generatingChapterId === activeSummary.chapter.id);

  return (
    <div dir="rtl" className="space-y-6">
      {/* Top Editorial Header & Controls */}
      <div className="bg-white border border-stone-200 rounded-md p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A]">
              <Compass className="w-4 h-4 shrink-0" />
              <span>وحدة التحليل التنفيذي واستكشاف الفجوات</span>
            </div>
            <h2 className="text-xl font-bold text-[#1C1917] font-serif">
              مساعد البحث الذكي — الملخصات التنفيذية والفجوات البحثية
            </h2>
            <p className="text-xs text-stone-600 max-w-3xl leading-relaxed">
              توليد ملخصات تنفيذية تلقائية للفصول المكتملة (المعتمدة أو التي بلغت نصاب صفحاتها المستهدف)،
              واستخلاص النتائج الرئيسية، وتشخيص الفجوات البحثية المتبقية مع خطوات عملية لسدّها.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center bg-[#FBF9F5] border border-stone-200 rounded-md p-1">
              <button
                type="button"
                onClick={() => setSubTab('chapters')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'chapters'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <BookCheck className="w-3.5 h-3.5" />
                <span>تحليل الفصول</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('gaps_map')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'gaps_map'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <SearchCheck className="w-3.5 h-3.5" />
                <span>
                  خريطة الفجوات ({toArabicIndic(aggregatedMetrics.allGaps.length + unstartedSummaries.length)})
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleRefreshAllCompleted()}
              disabled={completedSummaries.length === 0 || generatingChapterId !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              {generatingChapterId ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {generatingChapterId
                  ? `جارٍ التلخيص (${toArabicIndic(autoQueueIds.length || 1)})...`
                  : 'تحديث ملخصات الفصول المكتملة'}
              </span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-center justify-between gap-3 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold text-red-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="bg-white border border-stone-200 rounded-md grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-stone-200">
        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500 flex items-center gap-1.5">
            <BookCheck className="w-3.5 h-3.5 text-[#14532D]" />
            <span>الفصول المكتملة</span>
          </div>
          <div className="text-2xl font-bold text-[#1C1917] tabular-nums font-serif">
            {toArabicIndic(completedSummaries.length)} / {toArabicIndic(chapters.length)}
          </div>
          <p className="text-[11px] text-stone-500">
            {completedSummaries.length > 0
              ? 'مؤهلة للتلخيص التنفيذي التلقائي'
              : 'أكمل نصاب صفحات أي فصل أو اعتمده'}
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500 flex items-center gap-1.5">
            <Lightbulb className="w-3.5 h-3.5 text-[#1E3A8A]" />
            <span>النتائج الرئيسية المستخلصة</span>
          </div>
          <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums font-serif">
            {toArabicIndic(aggregatedMetrics.allFindingsCount)}
          </div>
          <p className="text-[11px] text-stone-500">
            من {toArabicIndic(aggregatedMetrics.activeBriefsCount)} فصول محللة
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-[#78350F]" />
            <span>الفجوات البحثية المتبقية</span>
          </div>
          <div className="text-2xl font-bold text-[#78350F] tabular-nums font-serif">
            {toArabicIndic(aggregatedMetrics.allGaps.length)}
          </div>
          <p className="text-[11px] text-stone-500">
            منها {toArabicIndic(aggregatedMetrics.criticalGapsCount)} ذات أولوية قصوى
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500 flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-stone-700" />
            <span>متوسط تغطية أهداف الفصول</span>
          </div>
          <div className="text-2xl font-bold text-[#1C1917] tabular-nums font-serif">
            {toArabicIndic(aggregatedMetrics.avgAlignment)}٪
          </div>
          <p className="text-[11px] text-stone-500">
            قياس اتساق المتن مع أهداف المخطط
          </p>
        </div>
      </div>

      {/* Empty State when project has no chapters */}
      {chapters.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-stone-400 mx-auto" />
          <h3 className="text-base font-bold text-[#1C1917] font-serif">
            لا توجد فصول مخططة بعد في هذا المشروع
          </h3>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            أنشئ هيكل فصول البحث من محرر المخطوط واكتب الصفحات الأولى ليبدأ مساعد البحث الذكي في تلخيص
            الفصول المكتملة وتشخيص الفجوات البحثية تلقائياً.
          </p>
        </div>
      ) : subTab === 'gaps_map' ? (
        /* Full Project Remaining Research Gaps Map */
        <div className="space-y-4">
          <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-[#1C1917] font-serif">
                  خريطة الفجوات البحثية المتبقية على مستوى المشروع
                </h3>
                <p className="text-xs text-stone-600">
                  تجميع مرجعي للفجوات المرصودة في الفصول المحللة والفصول المخططة التي لم يُبدأ تحريرها بعد.
                </p>
              </div>
              <span className="text-xs font-semibold text-stone-600 tabular-nums">
                إجمالي البنود: {toArabicIndic(aggregatedMetrics.allGaps.length + unstartedSummaries.length)}
              </span>
            </div>

            {aggregatedMetrics.allGaps.length === 0 && unstartedSummaries.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-500 bg-[#FBF9F5] border border-stone-200 rounded-md">
                لم تُرصد فجوات بعد — تأكد من اكتمال فصل واحد على الأقل أو ابدأ تحليل أي فصل من تبويب «تحليل الفصول».
              </div>
            ) : (
              <div className="space-y-3">
                {aggregatedMetrics.allGaps.map((gap) => {
                  const sev = getGapSeverityStyles(gap.severity);
                  return (
                    <div
                      key={`${gap.chapterId}-${gap.id}`}
                      className={`border rounded-md p-4 space-y-2.5 ${sev.surfaceClass}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${sev.badgeClass}`}>
                            {sev.label}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] font-medium bg-white border border-stone-200 text-stone-700 rounded">
                            {gap.categoryLabel}
                          </span>
                          <span className="text-xs font-semibold text-[#1E3A8A]">
                            الفصل {toArabicIndic(gap.chapterOrder)}: {gap.chapterTitle}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onJumpToPage(gap.chapterId, gap.firstPageId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/30 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>معالجة في المحرر</span>
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <h4 className="text-sm font-bold text-[#1C1917]">{gap.gapTitle}</h4>
                      <p className="text-xs text-stone-700 leading-relaxed">{gap.description}</p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-stone-200/70 text-xs">
                        <div>
                          <span className="font-semibold text-[#14532D] block mb-0.5">
                            الإجراء المقترح لسد الفجوة:
                          </span>
                          <span className="text-stone-700">{gap.recommendedAction}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#78350F] block mb-0.5">
                            القسم / المبحث المقترح إضافته:
                          </span>
                          <span className="text-stone-700">{gap.suggestedNextSection}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {unstartedSummaries.map((item) => (
                  <div
                    key={`unstarted-${item.chapter.id}`}
                    className="border border-stone-200 bg-[#FBF9F5] rounded-md p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-stone-200 text-stone-800 rounded">
                          فجوة هيكلية — غير محرر بعد
                        </span>
                        <span className="text-xs font-bold text-[#1C1917]">
                          الفصل {toArabicIndic(item.chapter.orderIndex)}: {item.chapter.title}
                        </span>
                      </div>
                      <p className="text-xs text-stone-600">
                        {item.chapter.objective || 'فصل مخطط ضمن هيكل البحث ولم تُكتب صفحاته المستهدفة بعد.'}
                        {' '}
                        (المستهدف: {toArabicIndic(item.targetPages)} صفحة)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToPage(item.chapter.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/35 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>بدء التحرير</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Master-Detail View: Chapter Rail + Executive Brief Canvas */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Chapter Selection Rail */}
          <div className="lg:col-span-4 space-y-4">
            {/* Group 1: Completed Chapters */}
            <div className="bg-white border border-stone-200 rounded-md overflow-hidden">
              <div className="px-4 py-3 bg-[#FBF9F5] border-b border-stone-200 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[#14532D]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>الفصول المكتملة ({toArabicIndic(completedSummaries.length)})</span>
                </div>
                <span className="text-[11px] text-stone-500">تلخيص تلقائي</span>
              </div>

              {completedSummaries.length === 0 ? (
                <div className="p-4 text-xs text-stone-500 leading-relaxed">
                  لا يوجد فصل مكتمل بعد. يُعد الفصل مكتملاً تلقائياً عند بلوغ عدد صفحاته المستهدف أو اعتماده
                  يدوياً أدناه.
                </div>
              ) : (
                <div className="divide-y divide-stone-200">
                  {completedSummaries.map((item) => {
                    const isSelected = selectedChapterId === item.chapter.id;
                    const isRunning = generatingChapterId === item.chapter.id;
                    const gapsCount = item.cachedBrief?.researchGaps.length ?? 0;

                    return (
                      <button
                        key={item.chapter.id}
                        type="button"
                        onClick={() => setSelectedChapterId(item.chapter.id)}
                        className={`w-full text-right p-3.5 transition-colors cursor-pointer block ${
                          isSelected ? 'bg-[#1E3A8A]/6' : 'hover:bg-[#FBF9F5]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs font-bold text-[#1C1917] truncate">
                              الفصل {toArabicIndic(item.chapter.orderIndex)}: {item.chapter.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-600 tabular-nums">
                              <span>
                                {toArabicIndic(item.pages.length)}/{toArabicIndic(item.targetPages)} ص
                              </span>
                              <span>•</span>
                              <span>{toArabicIndic(item.totalWords)} كلمة</span>
                              {item.cachedBrief && (
                                <>
                                  <span>•</span>
                                  <span className="text-[#78350F] font-medium">
                                    {toArabicIndic(gapsCount)} فجوات
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0">
                            {isRunning ? (
                              <Loader2 className="w-4 h-4 animate-spin text-[#1E3A8A]" />
                            ) : item.isBriefFresh ? (
                              <FileCheck2 className="w-4 h-4 text-[#14532D]" />
                            ) : (
                              <Sparkles className="w-4 h-4 text-[#78350F]" />
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Group 2: In-Progress Chapters */}
            {inProgressSummaries.length > 0 && (
              <div className="bg-white border border-stone-200 rounded-md overflow-hidden">
                <div className="px-4 py-3 bg-[#FBF9F5] border-b border-stone-200 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#78350F]">
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span>فصول قيد التأليف ({toArabicIndic(inProgressSummaries.length)})</span>
                  </div>
                  <span className="text-[11px] text-stone-500">تحليل عند الطلب</span>
                </div>
                <div className="divide-y divide-stone-200">
                  {inProgressSummaries.map((item) => {
                    const isSelected = selectedChapterId === item.chapter.id;
                    return (
                      <div
                        key={item.chapter.id}
                        className={`p-3.5 transition-colors ${
                          isSelected ? 'bg-[#1E3A8A]/6' : 'hover:bg-[#FBF9F5]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedChapterId(item.chapter.id)}
                          className="w-full text-right cursor-pointer block"
                        >
                          <div className="text-xs font-bold text-[#1C1917] truncate">
                            الفصل {toArabicIndic(item.chapter.orderIndex)}: {item.chapter.title}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-600 tabular-nums">
                            <span>
                              {toArabicIndic(item.pages.length)}/{toArabicIndic(item.targetPages)} ص
                            </span>
                            <span>•</span>
                            <span>{toArabicIndic(item.totalWords)} كلمة</span>
                          </div>
                        </button>
                        {onUpdateChapterStatus && (
                          <div className="mt-2.5 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={updatingStatusChapterId === item.chapter.id}
                              onClick={() => void handleMarkChapterCompleted(item.chapter.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#14532D] bg-[#14532D]/8 border border-[#14532D]/25 rounded hover:bg-[#14532D]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              {updatingStatusChapterId === item.chapter.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              <span>اعتماد كمكتمل</span>
                            </button>
                            <button
                              type="button"
                              disabled={generatingChapterId === item.chapter.id}
                              onClick={() => {
                                setSelectedChapterId(item.chapter.id);
                                void generateChapterBrief(item.chapter.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] bg-white border border-stone-300 rounded hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>تلخيص المسودة</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Group 3: Unstarted Planned Chapters */}
            {unstartedSummaries.length > 0 && (
              <div className="bg-white border border-stone-200 rounded-md overflow-hidden">
                <div className="px-4 py-3 bg-[#FBF9F5] border-b border-stone-200 text-xs font-bold text-stone-700">
                  فصول مخططة لم تبدأ بعد ({toArabicIndic(unstartedSummaries.length)})
                </div>
                <div className="divide-y divide-stone-200">
                  {unstartedSummaries.map((item) => (
                    <button
                      key={item.chapter.id}
                      type="button"
                      onClick={() => setSelectedChapterId(item.chapter.id)}
                      className={`w-full text-right p-3.5 text-xs transition-colors cursor-pointer block ${
                        selectedChapterId === item.chapter.id
                          ? 'bg-[#1E3A8A]/6'
                          : 'hover:bg-[#FBF9F5]'
                      }`}
                    >
                      <div className="font-semibold text-stone-700 truncate">
                        الفصل {toArabicIndic(item.chapter.orderIndex)}: {item.chapter.title}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
                        المستهدف: {toArabicIndic(item.targetPages)} صفحة — بانتظار التحرير
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Detail Executive Brief Canvas */}
          <div className="lg:col-span-8 space-y-5">
            {!activeSummary ? (
              <div className="bg-white border border-stone-200 rounded-md p-10 text-center text-xs text-stone-500">
                اختر فصلاً من القائمة الجانبية لعرض ملخصه التنفيذي وفجواته البحثية.
              </div>
            ) : activeSummary.pages.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-md p-8 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200">
                  <div>
                    <span className="text-xs font-semibold text-stone-500">
                      الفصل {toArabicIndic(activeSummary.chapter.orderIndex)}
                    </span>
                    <h3 className="text-lg font-bold text-[#1C1917] font-serif">
                      {activeSummary.chapter.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToPage(activeSummary.chapter.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>الانتقال لكتابة الفصل</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-stone-600 leading-relaxed">
                  هذا الفصل لم يُحرر بعد (٠ صفحات من أصل {toArabicIndic(activeSummary.targetPages)} صفحة مستهدفة).
                  الهدف المخطط للفصل: «{activeSummary.chapter.objective || 'غير محدد'}».
                </p>
              </div>
            ) : isGeneratingActive && !activeBrief ? (
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
                <Loader2 className="w-7 h-7 animate-spin text-[#1E3A8A] mx-auto" />
                <div className="text-sm font-bold text-[#1C1917] font-serif">
                  جارٍ إعداد الملخص التنفيذي واستخلاص النتائج والفجوات للفصل {toArabicIndic(activeSummary.chapter.orderIndex)}...
                </div>
                <p className="text-xs text-stone-500">
                  يُراجع المساعد الذكي جميع صفحات الفصل ({toArabicIndic(activeSummary.pages.length)} صفحة،{' '}
                  {toArabicIndic(activeSummary.totalWords)} كلمة) مقابل هدف الفصل وبقية فصول البحث.
                </p>
              </div>
            ) : !activeBrief ? (
              <div className="bg-white border border-stone-200 rounded-md p-8 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-stone-200">
                  <div>
                    <div className="text-xs font-semibold text-[#78350F]">
                      {activeSummary.isCompleted ? 'فصل مكتمل — جاهز للتلخيص' : 'مسودة قيد التأليف'}
                    </div>
                    <h3 className="text-lg font-bold text-[#1C1917] font-serif">
                      الفصل {toArabicIndic(activeSummary.chapter.orderIndex)}: {activeSummary.chapter.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void generateChapterBrief(activeSummary.chapter.id)}
                    disabled={generatingChapterId !== null}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>توليد الملخص التنفيذي وتحليل الفجوات</span>
                  </button>
                </div>
                <p className="text-xs text-stone-600 leading-relaxed">
                  يحتوي هذا الفصل على {toArabicIndic(activeSummary.pages.length)} صفحة منجزة بإجمالي{' '}
                  {toArabicIndic(activeSummary.totalWords)} كلمة و{toArabicIndic(activeSummary.footnotesCount)} حاشية.
                  اضغط الزر أعلاه لتوليد الملخص التنفيذي واستخلاص النتائج الرئيسية وتشخيص الفجوات البحثية المتبقية.
                </p>
              </div>
            ) : (
              /* Active Brief Loaded */
              <div className="space-y-5">
                {/* Brief Card Header & Executive Summary */}
                <div className="bg-white border border-stone-200 rounded-md p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-stone-200">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 font-semibold bg-[#FBF9F5] border border-stone-200 text-[#14532D] rounded">
                          {activeSummary.isCompleted ? 'فصل مكتمل' : 'تحليل مسودة'}
                        </span>
                        {!activeSummary.isBriefFresh && (
                          <span className="px-2 py-0.5 font-semibold bg-amber-50 border border-amber-200 text-[#78350F] rounded">
                            طُبّق تعديل على المتن — يُنصح بالتحديث
                          </span>
                        )}
                        <span className="text-stone-500 tabular-nums">
                          {toArabicIndic(activeSummary.pages.length)}/{toArabicIndic(activeSummary.targetPages)} صفحة •{' '}
                          {toArabicIndic(activeSummary.totalWords)} كلمة •{' '}
                          {toArabicIndic(activeSummary.footnotesCount)} حاشية
                        </span>
                      </div>
                      <h3 className="text-xl font-bold text-[#1C1917] font-serif">
                        الفصل {toArabicIndic(activeSummary.chapter.orderIndex)}: {activeSummary.chapter.title}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyBrief(activeBrief)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedChapterId === activeBrief.chapterId ? (
                          <Check className="w-3.5 h-3.5 text-[#14532D]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedChapterId === activeBrief.chapterId ? 'تم النسخ' : 'نسخ الملخص'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void generateChapterBrief(activeSummary.chapter.id)}
                        disabled={generatingChapterId !== null}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/35 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                      >
                        {isGeneratingActive ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>إعادة التلخيص</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onJumpToPage(activeSummary.chapter.id, activeSummary.pages[0]?.id)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>فتح في المحرر</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Executive Summary Paragraph */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-[#1E3A8A] tracking-wide">
                      الملخص التنفيذي التلقائي للفصل
                    </h4>
                    <div className="p-4 bg-[#FBF9F5] border border-stone-200 rounded-md text-sm text-[#1C1917] leading-8 font-serif">
                      {activeBrief.executiveSummary}
                    </div>
                  </div>

                  {/* Objective Alignment Bar */}
                  <div className="p-4 bg-white border border-stone-200 rounded-md space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#1C1917] flex items-center gap-1.5">
                        <Target className="w-4 h-4 text-[#14532D]" />
                        <span>مؤشر تحقق هدف الفصل المخطط</span>
                      </span>
                      <span className="font-bold text-[#14532D] tabular-nums">
                        {toArabicIndic(activeBrief.objectiveAlignmentPct)}٪
                      </span>
                    </div>
                    <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#14532D] transition-all duration-300"
                        style={{ width: `${activeBrief.objectiveAlignmentPct}%` }}
                      />
                    </div>
                    <p className="text-xs text-stone-600 leading-relaxed">
                      {activeBrief.alignmentNotes}
                    </p>
                  </div>
                </div>

                {/* Key Findings Section */}
                <div className="bg-white border border-stone-200 rounded-md p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-stone-200">
                    <h4 className="text-base font-bold text-[#1C1917] font-serif flex items-center gap-2">
                      <Lightbulb className="w-4 h-4 text-[#1E3A8A]" />
                      <span>النتائج الرئيسية المستخلصة ({toArabicIndic(activeBrief.keyFindings.length)})</span>
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {activeBrief.keyFindings.map((finding, idx) => (
                      <div
                        key={finding.id}
                        className="p-4 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-sm font-bold text-[#1C1917]">
                            {toArabicIndic(idx + 1)}. {finding.title}
                          </div>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${
                              finding.strength === 'high'
                                ? 'bg-emerald-50 text-[#14532D] border-emerald-200'
                                : 'bg-stone-100 text-stone-700 border-stone-200'
                            }`}
                          >
                            {finding.strength === 'high' ? 'استدلال موثق' : 'قابل للتعزيز'}
                          </span>
                        </div>
                        <p className="text-xs text-stone-700 leading-relaxed">{finding.detail}</p>
                        <div className="text-[11px] text-[#1E3A8A] font-medium">
                          الأساس النصي: {finding.evidenceBasis}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Remaining Research Gaps Section */}
                <div className="bg-white border border-stone-200 rounded-md p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-stone-200">
                    <h4 className="text-base font-bold text-[#1C1917] font-serif flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#78350F]" />
                      <span>الفجوات البحثية المتبقية ({toArabicIndic(activeBrief.researchGaps.length)})</span>
                    </h4>
                  </div>

                  <div className="space-y-3">
                    {activeBrief.researchGaps.map((gap) => {
                      const sev = getGapSeverityStyles(gap.severity);
                      return (
                        <div
                          key={gap.id}
                          className={`border rounded-md p-4 space-y-2.5 ${sev.surfaceClass}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${sev.badgeClass}`}
                              >
                                {sev.label}
                              </span>
                              <span className="px-2 py-0.5 text-[11px] font-medium bg-white border border-stone-200 text-stone-700 rounded">
                                {gap.categoryLabel}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                onJumpToPage(
                                  activeSummary.chapter.id,
                                  activeSummary.pages[activeSummary.pages.length - 1]?.id
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>الانتقال للمحرر لسد الفجوة</span>
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <h5 className="text-sm font-bold text-[#1C1917]">{gap.gapTitle}</h5>
                          <p className="text-xs text-stone-700 leading-relaxed">{gap.description}</p>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-stone-200/70 text-xs">
                            <div>
                              <span className="font-semibold text-[#14532D] block mb-0.5">
                                الإجراء العملي الموصى به:
                              </span>
                              <span className="text-stone-700">{gap.recommendedAction}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-[#78350F] block mb-0.5">
                                مقترح المبحث / الفقرة التكميلية:
                              </span>
                              <span className="text-stone-700">{gap.suggestedNextSection}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {activeBrief.nextStepRecommendation && (
                    <div className="p-4 bg-[#1E3A8A]/5 border border-[#1E3A8A]/20 rounded-md text-xs space-y-1">
                      <div className="font-bold text-[#1E3A8A]">
                        التوصية البحثية للخطوة القادمة:
                      </div>
                      <p className="text-stone-800 leading-relaxed">
                        {activeBrief.nextStepRecommendation}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
