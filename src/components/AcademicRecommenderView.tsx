import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  SearchCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicRecommendationReport,
  AcademicSource,
  AcademicSourceRecommendation,
  Chapter,
  ConclusionsAnalysisReport,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';
import { countArabicWords } from '../lib/versionDiff';

interface AcademicRecommenderViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  activeChapterId?: string | null;
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onJumpToConclusionsAnalyzer: () => void;
  onAddSource: (
    input: Omit<AcademicSource, 'id' | 'ownerId' | 'projectId' | 'createdAt' | 'updatedAt'>
  ) => Promise<string>;
}

const RECOMMENDER_CACHE_PREFIX = 'mishkat_academic_recommender_v1_';
const CONCLUSIONS_REPORT_CACHE_PREFIX = 'mishkat_conclusions_report_v1_';

function buildChapterFingerprint(chapterId: string, chapterPages: ManuscriptPage[], gapsCount: number): string {
  const words = chapterPages.reduce((sum, pg) => sum + countArabicWords(pg.content || ''), 0);
  return `${chapterId}:${chapterPages.length}:${words}:${gapsCount}`;
}

export const AcademicRecommenderView: React.FC<AcademicRecommenderViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  activeChapterId,
  displayPageNumById,
  onJumpToPage,
  onJumpToConclusionsAnalyzer,
  onAddSource,
}) => {
  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    if (activeChapterId && sortedChapters.some((c) => c.id === activeChapterId)) {
      return activeChapterId;
    }
    const drafted = sortedChapters.find((c) => pages.some((p) => p.chapterId === c.id));
    return drafted?.id || sortedChapters[0]?.id || '';
  });

  useEffect(() => {
    if (selectedChapterId && sortedChapters.some((c) => c.id === selectedChapterId)) return;
    const drafted = sortedChapters.find((c) => pages.some((p) => p.chapterId === c.id));
    setSelectedChapterId(activeChapterId || drafted?.id || sortedChapters[0]?.id || '');
  }, [activeChapterId, pages, selectedChapterId, sortedChapters]);

  // Read cached Conclusions Analyzer gaps automatically to feed the recommender
  const importedConclusionsGaps = useMemo(() => {
    try {
      const raw = localStorage.getItem(`${CONCLUSIONS_REPORT_CACHE_PREFIX}${project.id}`);
      if (!raw) return [];
      const report = JSON.parse(raw) as ConclusionsAnalysisReport;
      const items: Array<{
        title: string;
        description: string;
        relatedHypothesis?: string;
        severity: 'high' | 'moderate';
        chapterId?: string;
      }> = [];

      for (const link of report.links || []) {
        if (link.linkStatus === 'aligned') continue;
        items.push({
          title: `ضعف استدلالي: ${link.conclusionTitle}`,
          description: link.logicalFlawOrGap || link.premiseConsistencyAnalysis,
          relatedHypothesis: link.hypothesisLabel,
          severity:
            link.linkStatus === 'contradictory' || link.linkStatus === 'weak_link'
              ? 'high'
              : 'moderate',
          chapterId: link.chapterId,
        });
      }

      for (const unaddressed of report.unaddressedHypotheses || []) {
        items.push({
          title: `فرضية غير محسومة: ${unaddressed.hypothesisLabel}`,
          description: `${unaddressed.statement} — ${unaddressed.recommendation}`,
          relatedHypothesis: unaddressed.hypothesisLabel,
          severity: 'high',
        });
      }

      return items;
    } catch {
      return [];
    }
  }, [project.id]);

  const cacheKey = `${RECOMMENDER_CACHE_PREFIX}${project.id}_${selectedChapterId}`;

  const [report, setReport] = useState<AcademicRecommendationReport | null>(() => {
    if (!selectedChapterId) return null;
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) return JSON.parse(raw) as AcademicRecommendationReport;
    } catch {
      // ignore
    }
    return null;
  });

  useEffect(() => {
    if (!selectedChapterId) {
      setReport(null);
      return;
    }
    try {
      const raw = localStorage.getItem(cacheKey);
      setReport(raw ? (JSON.parse(raw) as AcademicRecommendationReport) : null);
    } catch {
      setReport(null);
    }
    setActiveGapFilter('all');
  }, [cacheKey, selectedChapterId]);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeGapFilter, setActiveGapFilter] = useState<string>('all');
  const [languageFilter, setLanguageFilter] = useState<'all' | 'ar' | 'foreign'>('all');
  const [addingRecIds, setAddingRecIds] = useState<Set<string>>(new Set());
  const [sessionAddedTitles, setSessionAddedTitles] = useState<Set<string>>(new Set());

  const activeChapter = useMemo(
    () => sortedChapters.find((c) => c.id === selectedChapterId) || null,
    [selectedChapterId, sortedChapters]
  );

  const chapterPages = useMemo(
    () =>
      pages
        .filter((pg) => pg.chapterId === selectedChapterId)
        .sort((a, b) => a.pageNumber - b.pageNumber),
    [pages, selectedChapterId]
  );

  const existingTitleSet = useMemo(() => {
    const s = new Set(sources.map((src) => src.title.trim().toLowerCase()));
    sessionAddedTitles.forEach((t) => s.add(t.trim().toLowerCase()));
    return s;
  }, [sources, sessionAddedTitles]);

  const chapterRelevantGaps = useMemo(() => {
    const specific = importedConclusionsGaps.filter(
      (g) => !g.chapterId || g.chapterId === selectedChapterId
    );
    return specific.length > 0 ? specific : importedConclusionsGaps;
  }, [importedConclusionsGaps, selectedChapterId]);

  const currentFingerprint = useMemo(
    () => buildChapterFingerprint(selectedChapterId, chapterPages, chapterRelevantGaps.length),
    [selectedChapterId, chapterPages, chapterRelevantGaps.length]
  );

  const handleRunRecommendationEngine = async () => {
    if (!activeChapter) return;
    if (chapterPages.length === 0) {
      setErrorMsg('هذا الفصل لا يحتوي على صفحات محررة بعد لتحليل فجواته المعرفية.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const data = await fetchApiJson<Omit<AcademicRecommendationReport, 'chapterFingerprint'>>(
        '/api/manuscript/academic-recommender',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            subtitle: project.subtitle || '',
            field: project.field,
            documentType: project.documentType,
            chapter: {
              id: activeChapter.id,
              orderIndex: activeChapter.orderIndex,
              title: activeChapter.title,
              objective: activeChapter.objective,
            },
            chapterPages: chapterPages.map((pg) => ({
              pageNumber: displayPageNumById.get(pg.id) ?? pg.pageNumber,
              sectionTitle: pg.sectionTitle,
              content: pg.content,
              footnotesCount: Array.isArray(pg.footnotes) ? pg.footnotes.length : 0,
            })),
            existingSourcesTitles: sources.map((s) => s.title),
            conclusionsGaps: chapterRelevantGaps.map((g) => ({
              title: g.title,
              description: g.description,
              relatedHypothesis: g.relatedHypothesis,
              severity: g.severity,
            })),
          }),
        }
      );

      const fullReport: AcademicRecommendationReport = {
        ...data,
        chapterFingerprint: currentFingerprint,
      };

      setReport(fullReport);
      setActiveGapFilter('all');
      try {
        localStorage.setItem(cacheKey, JSON.stringify(fullReport));
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر تشغيل محرك التوصية الأكاديمية والبحث في قواعد البيانات.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAddRecommendedSource = async (rec: AcademicSourceRecommendation) => {
    if (existingTitleSet.has(rec.title.trim().toLowerCase())) return;
    setAddingRecIds((prev) => new Set(prev).add(rec.id));
    setErrorMsg(null);

    try {
      await onAddSource({
        originType: 'academic_search',
        databaseProvider: rec.databaseProvider || 'OpenAlex',
        title: rec.title,
        authors: rec.authors || 'مؤلفون متعددون',
        year: rec.year || 'د.ت',
        publicationPlace: rec.publicationPlace || '',
        publisherOrJournal: rec.publisherOrJournal || rec.databaseProvider,
        doiOrUrl: rec.doiOrUrl || rec.googleScholarLookupUrl,
        analyticalSummary: rec.whyRelevantArabic || rec.abstractText || '',
        extractedExcerpt: rec.abstractText ? rec.abstractText.slice(0, 4000) : '',
        keyQuotes: rec.suggestedIntegrationNote
          ? [
              {
                quote: rec.whyRelevantArabic || rec.title,
                contextNote: rec.suggestedIntegrationNote,
              },
            ]
          : [],
        credibilityLevel: rec.credibilityLevel || 'peer_reviewed',
        language: rec.language,
      });

      setSessionAddedTitles((prev) => new Set(prev).add(rec.title));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إضافة المرجع إلى مكتبة المشروع.');
    } finally {
      setAddingRecIds((prev) => {
        const next = new Set(prev);
        next.delete(rec.id);
        return next;
      });
    }
  };

  const filteredRecommendations = useMemo(() => {
    const list = report?.recommendations || [];
    return list.filter((rec) => {
      if (activeGapFilter !== 'all' && rec.gapId !== activeGapFilter) return false;
      if (languageFilter !== 'all' && rec.language !== languageFilter) return false;
      return true;
    });
  }, [report, activeGapFilter, languageFilter]);

  const addedFromReportCount = useMemo(() => {
    if (!report) return 0;
    return report.recommendations.filter((r) =>
      existingTitleSet.has(r.title.trim().toLowerCase())
    ).length;
  }, [report, existingTitleSet]);

  const isStale = Boolean(report && report.chapterFingerprint !== currentFingerprint);

  return (
    <div dir="rtl" className="space-y-6">
      {/* Header Panel */}
      <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A]">
              <BookMarked className="w-4 h-4 shrink-0" />
              <span>محرك اكتشاف المصادر المحكّمة وسد الفجوات</span>
            </div>
            <h2 className="text-xl font-bold text-[#1C1917] font-serif">
              محرك التوصية الأكاديمية — إثراء الفصل بالمصادر الموثوقة
            </h2>
            <p className="text-xs text-stone-600 max-w-3xl leading-relaxed">
              يحلل محتوى الفصل الحالي ويدمج الفجوات المعرفية والاستدلالية المرصودة في «محلل الاستنتاجات»،
              ليرشّح مصادر محكّمة حقيقية من قواعد البيانات (OpenAlex، Crossref DOI، DOAJ، Semantic Scholar،
              وروابط Google Scholar) مع بيان دور كل مرجع في تقوية البرهان.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={selectedChapterId}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              aria-label="اختر الفصل المستهدف"
              className="px-3 py-2 text-xs font-semibold bg-[#FBF9F5] border border-stone-300 rounded-md text-[#1C1917] focus:outline-none focus:border-[#1E3A8A] max-w-xs"
            >
              {sortedChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  الفصل {toArabicIndic(ch.orderIndex)}: {ch.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void handleRunRecommendationEngine()}
              disabled={loading || !activeChapter || chapterPages.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? 'جارٍ البحث في قواعد البيانات...'
                  : report
                    ? 'تحديث التوصيات الأكاديمية'
                    : 'تحليل الفصل واقتراح مصادر'}
              </span>
            </button>
          </div>
        </div>

        {/* Conclusions Analyzer Sync Strip */}
        <div className="pt-3 border-t border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-stone-700">
            <Compass className="w-4 h-4 text-[#78350F] shrink-0" />
            {chapterRelevantGaps.length > 0 ? (
              <span>
                تم ربط{' '}
                <strong className="text-[#78350F] tabular-nums">
                  {toArabicIndic(chapterRelevantGaps.length)} فجوات معرفية واستدلالية
                </strong>{' '}
                مرصودة من «محلل الاستنتاجات» لتوجيه البحث الببليوغرافي.
              </span>
            ) : (
              <span>
                لم يُستورد تقرير من «محلل الاستنتاجات» بعد — سيعتمد المحرك على تشخيص فجوات الفصل الحالي، أو
                يمكنك تشغيل «محلل الاستنتاجات» أولاً لتكامل أدق.
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onJumpToConclusionsAnalyzer}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>الانتقال إلى محلل الاستنتاجات</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        {isStale && (
          <div className="flex items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-[#78350F]">
            <span>
              تغيّر محتوى الفصل أو فجوات الاستنتاجات منذ آخر تشغيل للمحرك — يُنصح بتحديث التوصيات.
            </span>
            <button
              type="button"
              onClick={() => void handleRunRecommendationEngine()}
              disabled={loading}
              className="font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              تحديث الآن
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center justify-between gap-3 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}
      </div>

      {/* Empty / Ready / Loading States */}
      {chapters.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-stone-400 mx-auto" />
          <h3 className="text-base font-bold text-[#1C1917] font-serif">
            لا توجد فصول مخططة بعد في المشروع
          </h3>
          <p className="text-xs text-stone-500">
            أنشئ فصلاً واكتب صفحاته الأولى في المحرر ليبدأ محرك التوصية الأكاديمية بتحليل محتواه وترشيح المراجع.
          </p>
        </div>
      ) : loading ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#1E3A8A] mx-auto" />
          <div className="text-sm font-bold text-[#1C1917] font-serif">
            جارٍ تحليل فجوات الفصل والاستعلام من قواعد البيانات الأكاديمية الموثوقة...
          </div>
          <p className="text-xs text-stone-500">
            يُجري المحرك بحثاً متوازياً في OpenAlex وCrossref DOI وDOAJ وSemantic Scholar لانتقاء دراسات محكّمة تطابق الفجوات المكتشفة.
          </p>
        </div>
      ) : !report ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-3">
          <SearchCheck className="w-9 h-9 text-[#1E3A8A]/75 mx-auto" />
          <h3 className="text-base font-bold text-[#1C1917] font-serif">
            جاهز لاستكشاف المصادر الداعمة للفصل {activeChapter ? toArabicIndic(activeChapter.orderIndex) : ''}
          </h3>
          <p className="text-xs text-stone-600 max-w-lg mx-auto leading-relaxed">
            يحتوي الفصل المختار على {toArabicIndic(chapterPages.length)} صفحة محررة. اضغط لبدء التشخيص
            وجلب مراجع محكّمة حقيقية تسد الفجوات المعرفية في الاستنتاجات والمتن.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => void handleRunRecommendationEngine()}
              disabled={chapterPages.length === 0}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              <Sparkles className="w-4 h-4" />
              <span>تشغيل محرك التوصية الأكاديمية</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 4-Column Flat KPI Strip */}
          <div className="bg-white border border-stone-200 rounded-md grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-stone-200">
            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#78350F]" />
                <span>الفجوات المعرفية المستهدفة</span>
              </div>
              <div className="text-2xl font-bold text-[#78350F] tabular-nums font-serif">
                {toArabicIndic(report.detectedGaps.length)}
              </div>
              <p className="text-[11px] text-stone-500">
                في الفصل {toArabicIndic(report.chapterOrder)} ومحلل الاستنتاجات
              </p>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>المصادر المحكّمة المرشحة</span>
              </div>
              <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums font-serif">
                {toArabicIndic(report.recommendations.length)}
              </div>
              <p className="text-[11px] text-stone-500">
                دراسات موثقة من قواعد البيانات
              </p>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-stone-700" />
                <span>قواعد البيانات المفحوصة</span>
              </div>
              <div className="text-2xl font-bold text-[#1C1917] tabular-nums font-serif">
                {toArabicIndic(report.databasesQueried.length)}
              </div>
              <p className="text-[11px] text-stone-500 truncate">
                {report.databasesQueried.join(' · ')}
              </p>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D]" />
                <span>المضافة لمكتبة المشروع</span>
              </div>
              <div className="text-2xl font-bold text-[#14532D] tabular-nums font-serif">
                {toArabicIndic(addedFromReportCount)} / {toArabicIndic(report.recommendations.length)}
              </div>
              <p className="text-[11px] text-stone-500">
                جاهزة للاقتباس في حواشي المحرر
              </p>
            </div>
          </div>

          {/* Chapter Focus + Detected Knowledge Gaps Strip */}
          <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-sm font-bold text-[#1C1917] font-serif">
                  تشخيص المحرك للفصل {toArabicIndic(report.chapterOrder)}: {report.chapterTitle}
                </h3>
                <p className="text-xs text-stone-600 mt-0.5 leading-relaxed">
                  {report.chapterFocusSummary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onJumpToPage(report.chapterId, chapterPages[0]?.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>فتح الفصل في المحرر</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            {report.detectedGaps.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {report.detectedGaps.map((gap) => (
                  <div
                    key={gap.id}
                    className={`p-3.5 rounded-md border space-y-2 ${
                      activeGapFilter === gap.id
                        ? 'border-[#1E3A8A] bg-[#1E3A8A]/5'
                        : 'border-stone-200 bg-[#FBF9F5]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-semibold text-[#78350F]">
                          {gap.origin === 'conclusions_analyzer'
                            ? 'من محلل الاستنتاجات'
                            : 'من تشخيص الفصل'}
                          {' · '}
                          {gap.severity === 'high' ? 'أولوية قصوى' : 'أولوية متوسطة'}
                        </div>
                        <h4 className="text-xs font-bold text-[#1C1917]">{gap.title}</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveGapFilter((prev) => (prev === gap.id ? 'all' : gap.id))
                        }
                        className="text-[11px] font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {activeGapFilter === gap.id ? 'عرض الكل' : 'تصفية مصادرها'}
                      </button>
                    </div>
                    <p className="text-xs text-stone-700 leading-relaxed">{gap.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-stone-500">
                      <span className="truncate">
                        استعلام: {gap.searchQueryAr} / {gap.searchQueryEn}
                      </span>
                      <a
                        href={gap.googleScholarUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1E3A8A] font-semibold hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Google Scholar</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Filter & Language Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-stone-100 border border-stone-200 rounded-md">
              <button
                type="button"
                onClick={() => setActiveGapFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeGapFilter === 'all'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                جميع المصادر ({toArabicIndic(report.recommendations.length)})
              </button>
              {report.detectedGaps.map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGapFilter(g.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeGapFilter === g.id
                      ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  الفجوة {toArabicIndic(i + 1)}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-stone-100 border border-stone-200 rounded-md">
              {(['all', 'ar', 'foreign'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguageFilter(lang)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    languageFilter === lang
                      ? 'bg-white text-[#1C1917] shadow-xs font-semibold'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {lang === 'all' ? 'كل اللغات' : lang === 'ar' ? 'مراجع عربية' : 'مراجع أجنبية'}
                </button>
              ))}
            </div>
          </div>

          {/* Recommendations List */}
          {filteredRecommendations.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-md p-8 text-center text-xs text-stone-500">
              لم تُطابق أي نتائج التصفية الحالية. جرّب إلغاء تصفية الفجوة أو اللغة، أو استخدم روابط Google Scholar أعلاه.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRecommendations.map((rec) => {
                const isAdded = existingTitleSet.has(rec.title.trim().toLowerCase());
                const isAdding = addingRecIds.has(rec.id);

                return (
                  <div
                    key={rec.id}
                    className="bg-white border border-stone-200 rounded-md p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-600">
                          <span className="font-semibold text-[#1E3A8A]">
                            {rec.databaseProvider}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">ملاءمة {toArabicIndic(rec.relevanceScore)}٪</span>
                          {typeof rec.citationCount === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                الاستشهادات: {toArabicIndic(rec.citationCount)}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="text-[#78350F] font-medium">يسد: {rec.gapTitle}</span>
                        </div>

                        <h4 className="text-base font-bold text-[#1C1917] font-serif leading-snug">
                          {rec.title}
                        </h4>

                        <div className="text-xs text-stone-600">
                          {rec.authors} ({rec.year}) — {rec.publisherOrJournal}
                          {rec.publicationPlace ? ` · ${rec.publicationPlace}` : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {rec.doiOrUrl && (
                          <a
                            href={rec.doiOrUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0"
                          >
                            <span>المصدر / DOI</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}

                        <a
                          href={rec.googleScholarLookupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>Google Scholar</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>

                        <button
                          type="button"
                          disabled={isAdded || isAdding}
                          onClick={() => void handleAddRecommendedSource(rec)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-65 ${
                            isAdded
                              ? 'bg-[#14532D] text-white'
                              : 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                          }`}
                        >
                          {isAdding ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isAdded ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isAdding
                              ? 'جارٍ الحفظ...'
                              : isAdded
                                ? 'مضاف لمكتبة المشروع'
                                : 'إضافة لمصادر المشروع'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-stone-200 text-xs">
                      <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-1">
                        <span className="font-bold text-[#1E3A8A] block">
                          وجه الصلة وسد الفجوة المعرفية:
                        </span>
                        <p className="text-stone-700 leading-relaxed">{rec.whyRelevantArabic}</p>
                      </div>
                      <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-1">
                        <span className="font-bold text-[#14532D] block">
                          مقترح التوظيف داخل الفصل:
                        </span>
                        <p className="text-stone-700 leading-relaxed">
                          {rec.suggestedIntegrationNote}
                        </p>
                      </div>
                    </div>

                    {rec.abstractText && (
                      <details className="text-xs text-stone-600">
                        <summary className="cursor-pointer font-semibold text-stone-700 hover:text-[#1E3A8A]">
                          عرض الملخص المرجعي المسترجع من القاعدة
                        </summary>
                        <p className="mt-2 p-3 bg-[#FBF9F5] border border-stone-200 rounded leading-relaxed">
                          {rec.abstractText}
                        </p>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
