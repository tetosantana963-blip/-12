import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpLeft,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  DeepStatisticalCritiqueResult,
  ManuscriptPage,
} from '../types/academic';
import {
  analyzeManuscriptStatistics,
  analyzeTextAcademicStatistics,
  exportStatisticalReportCsv,
} from '../lib/academicStatistics';
import { getCitationStyleShortLabel, toArabicIndic } from '../lib/citations';
import { fetchApiJson } from '../lib/apiClient';
import { createOrSavePage } from '../lib/firestoreService';

interface StatisticalAnalyzerViewProps {
  uid: string;
  project: AcademicProject;
  pages: ManuscriptPage[];
  activePage: ManuscriptPage | null;
  displayPageNumById: Map<string, number>;
  onSelectPage: (pageId: string) => void;
  onJumpToEditorPage: (chapterId: string, pageId: string) => void;
}

type AnalysisScope = 'active_page' | 'manuscript' | 'custom_text';

interface RadarAxis {
  key: 'academicTone' | 'lexicalRichness' | 'coherence' | 'structuralBalance' | 'evidenceDensity';
  label: string;
  benchmark: number;
}

const RADAR_AXES: RadarAxis[] = [
  { key: 'academicTone', label: 'الرزانة والموضوعية', benchmark: 88 },
  { key: 'lexicalRichness', label: 'الغنى المعجمي', benchmark: 85 },
  { key: 'coherence', label: 'الترابط المنطقي', benchmark: 86 },
  { key: 'structuralBalance', label: 'إيقاع وتوازن الجمل', benchmark: 85 },
  { key: 'evidenceDensity', label: 'كثافة التوثيق', benchmark: 88 },
];

export const StatisticalAnalyzerView: React.FC<StatisticalAnalyzerViewProps> = ({
  uid,
  project,
  pages,
  activePage,
  displayPageNumById,
  onSelectPage,
  onJumpToEditorPage,
}) => {
  const [scope, setScope] = useState<AnalysisScope>(activePage ? 'active_page' : 'manuscript');
  const [customText, setCustomText] = useState('');
  const [hoveredAxisKey, setHoveredAxisKey] = useState<RadarAxis['key'] | null>(null);
  const [sortByWeakest, setSortByWeakest] = useState(false);

  const [critiqueLoading, setCritiqueLoading] = useState(false);
  const [critiqueError, setCritiqueError] = useState<string | null>(null);
  const [critiqueNotice, setCritiqueNotice] = useState<string | null>(null);
  const [critiqueResult, setCritiqueResult] = useState<DeepStatisticalCritiqueResult | null>(null);
  const [applyingUpgrade, setApplyingUpgrade] = useState(false);

  const activeDisplayNum = activePage
    ? displayPageNumById.get(activePage.id) ?? activePage.pageNumber
    : 1;

  const metrics = useMemo(() => {
    if (scope === 'custom_text') {
      return analyzeTextAcademicStatistics(customText, 0);
    }
    if (scope === 'active_page' && activePage) {
      return analyzeTextAcademicStatistics(
        activePage.content || '',
        activePage.footnotes?.length || 0
      );
    }
    return analyzeManuscriptStatistics(pages, displayPageNumById);
  }, [scope, customText, activePage, pages, displayPageNumById]);

  const scopeLabel = useMemo(() => {
    if (scope === 'custom_text') return 'نص مخصص للتحليل المباشر';
    if (scope === 'active_page' && activePage) {
      return `الصفحة ص ${toArabicIndic(activeDisplayNum)} — ${activePage.sectionTitle || 'متن البحث'}`;
    }
    return `المخطوط الكامل (${toArabicIndic(pages.length)} صفحة)`;
  }, [scope, activePage, activeDisplayNum, pages.length]);

  const targetTextForDeepAudit = useMemo(() => {
    if (scope === 'custom_text') return customText.trim();
    if (scope === 'active_page' && activePage) return (activePage.content || '').trim();
    return pages
      .map((p) => p.content || '')
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 6500);
  }, [scope, customText, activePage, pages]);

  const sortedPageRows = useMemo(() => {
    const list = metrics.pageBreakdown || [];
    if (!sortByWeakest) return list;
    return [...list].sort((a, b) => a.overallScore - b.overallScore);
  }, [metrics.pageBreakdown, sortByWeakest]);

  const handleRunDeepCritique = async () => {
    if (targetTextForDeepAudit.length < 25) {
      setCritiqueError('يرجى إدخال أو تحديد نص لا يقل عن ٢٥ حرفاً لإجراء التحليل النقدي العميق.');
      return;
    }
    setCritiqueLoading(true);
    setCritiqueError(null);
    setCritiqueNotice(null);
    try {
      const res = await fetchApiJson<{
        critique: DeepStatisticalCritiqueResult;
      }>('/api/manuscript/statistical-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: project.title,
          field: project.field,
          citationStyle: project.citationStyle,
          scopeLabel,
          text: targetTextForDeepAudit,
          footnotesCount:
            scope === 'active_page' && activePage
              ? activePage.footnotes?.length || 0
              : metrics.totalFootnotes,
        }),
      });
      setCritiqueResult(res.critique);
    } catch (err) {
      setCritiqueError(
        err instanceof Error ? err.message : 'تعذر إتمام التحليل النقدي العميق للنص.'
      );
    } finally {
      setCritiqueLoading(false);
    }
  };

  const handleApplyUpgradedParagraph = async () => {
    if (
      scope !== 'active_page' ||
      !activePage ||
      !critiqueResult?.upgradedSampleParagraph
    ) {
      return;
    }
    setApplyingUpgrade(true);
    setCritiqueError(null);
    setCritiqueNotice(null);
    try {
      const targetExcerpt = (critiqueResult.targetWeakExcerpt || '').trim();
      let nextContent = activePage.content || '';
      if (targetExcerpt && nextContent.includes(targetExcerpt)) {
        nextContent = nextContent.replace(targetExcerpt, critiqueResult.upgradedSampleParagraph.trim());
      } else {
        // Fallback: match the paragraph with closest word overlap
        const paragraphs = nextContent.split(/\n+/);
        let bestIdx = -1;
        let bestScore = 0;
        const targetTokens = new Set(targetExcerpt.split(/\s+/).filter((w) => w.length > 2));
        paragraphs.forEach((p, idx) => {
          const hits = p.split(/\s+/).filter((w) => targetTokens.has(w)).length;
          if (hits > bestScore) {
            bestScore = hits;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0 && bestScore >= 3) {
          paragraphs[bestIdx] = critiqueResult.upgradedSampleParagraph.trim();
          nextContent = paragraphs.join('\n\n');
        } else {
          nextContent = `${nextContent.trimEnd()}\n\n${critiqueResult.upgradedSampleParagraph.trim()}`;
        }
      }

      const nextStats = analyzeTextAcademicStatistics(
        nextContent,
        activePage.footnotes?.length || 0
      );

      await createOrSavePage(uid, project.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: activePage.sectionTitle,
        content: nextContent,
        footnotes: activePage.footnotes || [],
        humanityScore: Math.max(activePage.humanityScore ?? 85, nextStats.scores.structuralBalance),
        linguisticScore: nextStats.scores.academicTone,
        citationAuditStatus: activePage.citationAuditStatus,
      });

      setCritiqueNotice(
        `تم تطبيق الصياغة الأكاديمية المرقّاة على الصفحة ص ${toArabicIndic(activeDisplayNum)} وحفظها (ارتفع المؤشر الإحصائي إلى ${toArabicIndic(nextStats.scores.overall)} / ١٠٠).`
      );
    } catch (err) {
      setCritiqueError(err instanceof Error ? err.message : 'تعذر حفظ الفقرة المرقّاة.');
    } finally {
      setApplyingUpgrade(false);
    }
  };

  // Radar SVG geometry (280x260)
  const radarGeometry = useMemo(() => {
    const cx = 145;
    const cy = 128;
    const maxR = 86;
    const totalAxes = RADAR_AXES.length;

    const getPoint = (axisIdx: number, valPct: number) => {
      const angle = (Math.PI * 2 * axisIdx) / totalAxes - Math.PI / 2;
      const r = (Math.max(0, Math.min(100, valPct)) / 100) * maxR;
      return {
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle),
      };
    };

    const gridLevels = [25, 50, 75, 100].map((lvl) =>
      RADAR_AXES.map((_, idx) => getPoint(idx, lvl))
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ')
    );

    const benchmarkPolygon = RADAR_AXES.map((ax, idx) => getPoint(idx, ax.benchmark))
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');

    const dataPoints = RADAR_AXES.map((ax, idx) => {
      const score = metrics.scores[ax.key];
      const pt = getPoint(idx, score);
      const labelPt = getPoint(idx, 120);
      return {
        ...ax,
        score,
        pt,
        labelPt,
      };
    });

    const dataPolygon = dataPoints
      .map((d) => `${d.pt.x.toFixed(1)},${d.pt.y.toFixed(1)}`)
      .join(' ');

    return {
      cx,
      cy,
      maxR,
      gridLevels,
      benchmarkPolygon,
      dataPolygon,
      dataPoints,
      spokes: RADAR_AXES.map((_, idx) => getPoint(idx, 100)),
    };
  }, [metrics.scores]);

  const tierColors =
    metrics.maturityTier === 'journal_grade'
      ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
      : metrics.maturityTier === 'thesis_standard'
        ? 'text-[#1E3A8A] bg-[#1E3A8A]/5 border-[#1E3A8A]/30'
        : metrics.maturityTier === 'needs_refinement'
          ? 'text-amber-900 bg-amber-50 border-amber-200'
          : 'text-red-900 bg-red-50 border-red-200';

  return (
    <div className="space-y-6">
      {/* Header & Scope Controls Bar */}
      <div className="bg-white border border-stone-200 rounded-md p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#1E3A8A]" />
            <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
              المحلل الإحصائي للمستوى الأكاديمي للنص المولّد
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
            <span>{project.title}</span>
            <span aria-hidden="true">·</span>
            <span>قالب {getCitationStyleShortLabel(project.citationStyle)}</span>
            <span aria-hidden="true">·</span>
            <span>{scopeLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#EBE6DF]/70 rounded-md">
            <button
              type="button"
              onClick={() => {
                setScope('active_page');
                setCritiqueResult(null);
              }}
              disabled={!activePage}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                scope === 'active_page'
                  ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              الصفحة الحالية
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('manuscript');
                setCritiqueResult(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === 'manuscript'
                  ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              كامل المخطوط ({toArabicIndic(pages.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('custom_text');
                setCritiqueResult(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === 'custom_text'
                  ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              تحليل نص مخصص
            </button>
          </div>

          {scope === 'active_page' && pages.length > 0 && (
            <select
              value={activePage?.id || ''}
              onChange={(e) => {
                onSelectPage(e.target.value);
                setCritiqueResult(null);
              }}
              aria-label="اختر صفحة للتحليل الإحصائي"
              className="px-2.5 py-1.5 text-xs font-medium bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] max-w-[220px]"
            >
              {pages.map((pg) => {
                const num = displayPageNumById.get(pg.id) ?? pg.pageNumber;
                return (
                  <option key={pg.id} value={pg.id}>
                    ص {toArabicIndic(num)} — {pg.sectionTitle || 'مبحث'}
                  </option>
                );
              })}
            </select>
          )}

          <button
            type="button"
            onClick={() => exportStatisticalReportCsv(metrics, scopeLabel)}
            disabled={metrics.totalWords === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRunDeepCritique()}
            disabled={critiqueLoading || metrics.totalWords < 5}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            {critiqueLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{critiqueLoading ? 'جارٍ التحليل النقدي...' : 'تشغيل التحليل النقدي العميق (AI)'}</span>
          </button>
        </div>
      </div>

      {/* Custom Text Input Area */}
      {scope === 'custom_text' && (
        <div className="bg-white border border-stone-200 rounded-md p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="custom-stat-input" className="font-bold text-stone-800">
              ألصق أي فقرة أو نص مولّد لقياس مؤشراته الإحصائية ومستواه الأكاديمي فوراً
            </label>
            <span className="text-stone-500 tabular-nums">
              {toArabicIndic(metrics.totalWords)} كلمة · {toArabicIndic(metrics.totalSentences)} جملة
            </span>
          </div>
          <textarea
            id="custom-stat-input"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            rows={5}
            placeholder="الصق هنا النص المراد تحليل غناه المعجمي، وتباين جملة، وكثافة مصطلحاته الأكاديمية، وخلوه من الكليشيهات النمطية..."
            className="w-full p-3 text-sm leading-relaxed bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
          />
        </div>
      )}

      {critiqueError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{critiqueError}</span>
        </div>
      )}

      {critiqueNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{critiqueNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setCritiqueNotice(null)}
            className="text-[11px] font-semibold hover:underline cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Empty State */}
      {metrics.totalWords === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
          <BarChart3 className="w-8 h-8 text-stone-400 mx-auto" />
          <h3 className="font-academic text-xl font-bold text-[#1C1917]">
            لا توجد بيانات نصية كافية للتحليل الإحصائي
          </h3>
          <p className="text-xs text-stone-600 max-w-md mx-auto leading-relaxed">
            {scope === 'custom_text'
              ? 'الصق نصاً أكاديمياً في الحقل أعلاه لتظهر مؤشرات التنوع المعجمي، وإيقاع الجمل، والرزانة الأسلوبية فوراً.'
              : 'قم بتأليف صفحة في محرر المخطوط أو استعرض صفحة تحتوي على نص أكاديمي لعرض قياساتها الإحصائية.'}
          </p>
        </div>
      ) : (
        <>
          {/* Executive KPI & Tier Classification Strip */}
          <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-stone-100">
              <div className="space-y-1">
                <div className="text-xs text-stone-500">التصنيف الإحصائي للنضج الأكاديمي</div>
                <div className={`inline-flex items-center gap-2 px-3 py-1 rounded border text-xs font-bold ${tierColors}`}>
                  {metrics.scores.overall >= 74 ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{metrics.maturityLabel}</span>
                </div>
                <p className="text-xs text-stone-600 leading-relaxed max-w-3xl pt-1">
                  {metrics.maturityGuidance}
                </p>
              </div>

              <div className="shrink-0 text-left md:text-center bg-[#FBF9F5] border border-stone-200 rounded px-5 py-3">
                <div className="text-[11px] text-stone-500">المؤشر الإحصائي العام</div>
                <div className="text-3xl font-bold text-[#1E3A8A] tabular-nums">
                  {toArabicIndic(metrics.scores.overall)}
                  <span className="text-sm font-normal text-stone-400"> / ١٠٠</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="space-y-1">
                <div className="text-[11px] text-stone-500">الحجم والبنية</div>
                <div className="text-lg font-bold text-[#1C1917] tabular-nums">
                  {toArabicIndic(metrics.totalWords)} كلمة
                </div>
                <div className="text-[11px] text-stone-500 tabular-nums">
                  {toArabicIndic(metrics.totalSentences)} جملة · {toArabicIndic(metrics.totalParagraphs)} فقرة
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-stone-500">الغنى المعجمي (RTTR / TTR)</div>
                <div className="text-lg font-bold text-[#1E3A8A] tabular-nums">
                  {toArabicIndic(metrics.guiraudRichnessIndex)} RTTR
                </div>
                <div className="text-[11px] text-stone-500 tabular-nums">
                  تنوع {toArabicIndic(metrics.typeTokenRatioPct)}٪ · معقدة {toArabicIndic(metrics.complexWordRatioPct)}٪
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-stone-500">إيقاع الجمل (المتوسط ± σ)</div>
                <div className="text-lg font-bold text-[#1C1917] tabular-nums">
                  {toArabicIndic(metrics.avgSentenceLength)} ± {toArabicIndic(metrics.sentenceLengthStdDev)}
                </div>
                <div className="text-[11px] text-stone-500 tabular-nums">
                  معامل التباين CV: {toArabicIndic(metrics.sentenceLengthCVPct)}٪
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-stone-500">السجل الأكاديمي والموضوعية</div>
                <div className="text-lg font-bold text-[#78350F] tabular-nums">
                  {toArabicIndic(metrics.academicTermsPer1k)} / ١٠٠٠
                </div>
                <div className="text-[11px] text-stone-500 tabular-nums">
                  مصادر اسمية {toArabicIndic(metrics.nominalizationRatioPct)}٪ · حياد {toArabicIndic(metrics.objectivityScorePct)}٪
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-stone-500">الاستشهاد وكليشيهات الذكاء</div>
                <div className="text-lg font-bold text-[#1C1917] tabular-nums">
                  {toArabicIndic(metrics.citationsPer100Words)} / ١٠٠ كلمة
                </div>
                <div className="text-[11px] tabular-nums">
                  <span className={metrics.aiClicheCount > 0 ? 'text-amber-800 font-semibold' : 'text-emerald-800'}>
                    كليشيهات مرصودة: {toArabicIndic(metrics.aiClicheCount)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 2-Column Analytical Visuals Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Radar Chart: 5-Axis Academic Benchmark Profile */}
            <div className="lg:col-span-5 bg-white border border-stone-200 rounded-md p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="text-sm font-bold text-stone-900">
                  الخريطة الخماسية للمعايير الأكاديمية
                </h3>
                <span className="text-[11px] text-stone-500">مقارنة بمعيار النشر المحكم</span>
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
                <svg
                  viewBox="0 0 290 256"
                  className="w-full max-w-[275px] shrink-0 overflow-visible"
                  role="img"
                  aria-label="مخطط راداري لخمسة أبعاد أكاديمية"
                >
                  {radarGeometry.gridLevels.map((pts, idx) => (
                    <polygon
                      key={idx}
                      points={pts}
                      fill="none"
                      stroke="#E7E5E4"
                      strokeWidth="1"
                    />
                  ))}
                  {radarGeometry.spokes.map((pt, idx) => (
                    <line
                      key={idx}
                      x1={radarGeometry.cx}
                      y1={radarGeometry.cy}
                      x2={pt.x}
                      y2={pt.y}
                      stroke="#E7E5E4"
                      strokeWidth="1"
                    />
                  ))}
                  {/* Benchmark Polygon */}
                  <polygon
                    points={radarGeometry.benchmarkPolygon}
                    fill="none"
                    stroke="#78350F"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  {/* Actual Text Scores Polygon */}
                  <polygon
                    points={radarGeometry.dataPolygon}
                    fill="#1E3A8A"
                    fillOpacity="0.18"
                    stroke="#1E3A8A"
                    strokeWidth="2"
                  />
                  {radarGeometry.dataPoints.map((d) => {
                    const isHovered = hoveredAxisKey === d.key;
                    return (
                      <g
                        key={d.key}
                        onMouseEnter={() => setHoveredAxisKey(d.key)}
                        onMouseLeave={() => setHoveredAxisKey(null)}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={d.pt.x}
                          cy={d.pt.y}
                          r={isHovered ? 5.5 : 4}
                          fill="#1E3A8A"
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                        />
                        <text
                          x={d.labelPt.x}
                          y={d.labelPt.y}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          className="fill-stone-700 text-[9.5px] font-semibold"
                        >
                          {d.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                <div className="w-full space-y-2.5 flex-1">
                  {RADAR_AXES.map((ax) => {
                    const score = metrics.scores[ax.key];
                    const delta = score - ax.benchmark;
                    const isHovered = hoveredAxisKey === ax.key;
                    return (
                      <div
                        key={ax.key}
                        onMouseEnter={() => setHoveredAxisKey(ax.key)}
                        onMouseLeave={() => setHoveredAxisKey(null)}
                        className={`p-2 rounded border transition-colors ${
                          isHovered
                            ? 'bg-[#FBF9F5] border-[#1E3A8A]/40'
                            : 'bg-white border-stone-100'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold text-stone-800">{ax.label}</span>
                          <span className="tabular-nums font-bold text-[#1E3A8A]">
                            {toArabicIndic(score)}٪{' '}
                            <span
                              className={`text-[10px] font-medium ${
                                delta >= 0 ? 'text-emerald-700' : 'text-amber-800'
                              }`}
                            >
                              ({delta >= 0 ? `+${toArabicIndic(delta)}` : toArabicIndic(delta)})
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#1E3A8A] rounded-full transition-all"
                            style={{ width: `${score}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-stone-500 pt-2 border-t border-stone-100">
                <span>الأزرق المتصل: مستوى النص الحالي</span>
                <span>البني المتقطع: المعيار المحكم المستهدف (٨٥–٨٨٪)</span>
              </div>
            </div>

            {/* Sentence Length Histogram + Rhythmic Cadence Sparkline */}
            <div className="lg:col-span-7 bg-white border border-stone-200 rounded-md p-5 flex flex-col justify-between space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    التوزيع الإحصائي لأطوال الجمل والإيقاع الأسلوبي
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    معامل التباين المثالي للكتابة البشرية الرصينة يقع بين ٢٤٪ و٦٥٪ لتجنب الرتابة الآلية.
                  </p>
                </div>
                <span className="text-xs font-bold text-[#1E3A8A] tabular-nums">
                  انقرائية {toArabicIndic(metrics.readabilityIndex)} / ١٠٠
                </span>
              </div>

              {/* Sentence Buckets Distribution */}
              <div className="space-y-3">
                {metrics.sentenceLengthBuckets.map((bucket) => (
                  <div key={bucket.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-stone-800">{bucket.label}</span>
                        <span className="text-[11px] text-stone-500 tabular-nums">
                          ({bucket.rangeLabel})
                        </span>
                      </div>
                      <span className="tabular-nums text-stone-700 font-semibold">
                        {toArabicIndic(bucket.count)} جملة ({toArabicIndic(bucket.percentage)}٪)
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-stone-100 rounded overflow-hidden">
                      <div
                        className={`h-full rounded transition-all ${
                          bucket.id === 'medium'
                            ? 'bg-[#1E3A8A]'
                            : bucket.id === 'long'
                              ? 'bg-[#78350F]'
                              : bucket.id === 'very_long'
                                ? 'bg-amber-600'
                                : 'bg-stone-500'
                        }`}
                        style={{ width: `${Math.max(bucket.percentage, bucket.count > 0 ? 3 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Per-Sentence Cadence Strip */}
              <div className="space-y-2 pt-3 border-t border-stone-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-stone-800">
                    منحنى تذبذب طول الجمل المتتالية (أول {toArabicIndic(metrics.sentenceLengthsSeries.length)} جملة)
                  </span>
                  <span className="text-[11px] text-stone-500 tabular-nums">
                    متوسط الفقرة: {toArabicIndic(metrics.avgParagraphWords)} كلمة
                  </span>
                </div>

                {metrics.sentenceLengthsSeries.length > 0 && (
                  <div className="h-20 bg-[#FBF9F5] border border-stone-200 rounded p-2 flex items-end gap-1 overflow-hidden">
                    {metrics.sentenceLengthsSeries.map((len, idx) => {
                      const heightPct = Math.min(100, Math.max(12, Math.round((len / 40) * 100)));
                      const barColor =
                        len > 35
                          ? 'bg-amber-600'
                          : len >= 11 && len <= 24
                            ? 'bg-[#1E3A8A]'
                            : 'bg-stone-400';
                      return (
                        <div
                          key={idx}
                          title={`جملة ${toArabicIndic(idx + 1)}: ${toArabicIndic(len)} كلمة`}
                          className={`flex-1 min-w-[4px] max-w-[14px] rounded-t ${barColor} transition-opacity hover:opacity-80`}
                          style={{ height: `${heightPct}%` }}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Stylometric Lexicon & Clichés Diagnostic Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="text-sm font-bold text-stone-900">
                  كثافة المصطلحات الأكاديمية والروابط المنطقية
                </h3>
                <span className="text-xs text-[#1E3A8A] font-semibold tabular-nums">
                  روابط {toArabicIndic(metrics.logicalConnectorsPer1k)} / ١٠٠٠ · تحفظ علمي {toArabicIndic(metrics.hedgingMarkersPer1k)} / ١٠٠٠
                </span>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="text-xs font-semibold text-stone-700 mb-2">
                    أبرز الجذور والمصطلحات المنهجية المتكررة
                  </div>
                  {metrics.topAcademicTerms.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      لم تُرصد كثافة واضحة للمصطلحات المنهجية المتخصصة في هذا المقطع.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-stone-200 text-stone-500 text-right">
                            <th className="py-1.5 font-semibold">المصطلح / الجذر</th>
                            <th className="py-1.5 font-semibold text-left">التكرار</th>
                          </tr>
                        </thead>
                        <tbody>
                          {metrics.topAcademicTerms.slice(0, 6).map((item) => (
                            <tr key={item.phrase} className="border-b border-stone-100">
                              <td className="py-1.5 font-medium text-stone-800">{item.phrase}</td>
                              <td className="py-1.5 text-left tabular-nums font-bold text-[#1E3A8A]">
                                {toArabicIndic(item.count)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-stone-100">
                  <div className="text-xs font-semibold text-stone-700 mb-1.5">
                    الروابط الاستدلالية والسببية المستخدمة
                  </div>
                  {metrics.topConnectors.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      استخدام محدود للروابط السببية والانتقالية؛ يُنصح بإدراج روابط مثل (إذ إن، بناءً على، في المقابل).
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-700">
                      {metrics.topConnectors.slice(0, 6).map((c) => (
                        <span key={c.phrase} className="tabular-nums">
                          {c.phrase} ({toArabicIndic(c.count)})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="text-sm font-bold text-stone-900">
                  فحص القوالب النمطية الآلية والموضوعية اللغوية
                </h3>
                <span className="text-xs font-semibold text-[#78350F] tabular-nums">
                  الموضوعية {toArabicIndic(metrics.objectivityScorePct)}٪
                </span>
              </div>

              {metrics.detectedAiCliches.length === 0 && metrics.detectedInformalMarkers.length === 0 ? (
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded space-y-1.5 text-xs text-emerald-900">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>خلو تام من الكليشيهات الآلية والتعابير الذاتية غير الرسمية</span>
                  </div>
                  <p className="leading-relaxed text-emerald-800">
                    النص خالٍ من العبارات المستهلكة شائعة التوليد الآلي (مثل «مما لا شك فيه»، «تجدر الإشارة إلى أن») ومن ضمائر الذاتية الإنشائية.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {metrics.detectedAiCliches.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-amber-900">
                        عبارات نمطية مكررة يُوصى باستبدالها:
                      </div>
                      <div className="divide-y divide-stone-100 border border-amber-200 rounded bg-amber-50/50">
                        {metrics.detectedAiCliches.map((hit) => (
                          <div
                            key={hit.phrase}
                            className="px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <span className="font-medium text-stone-900">«{hit.phrase}»</span>
                            <span className="tabular-nums font-bold text-amber-900">
                              {toArabicIndic(hit.count)} مرات
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {metrics.detectedInformalMarkers.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-red-900">
                        مؤشرات ذاتية أو غير رسمية:
                      </div>
                      <div className="divide-y divide-stone-100 border border-red-200 rounded bg-red-50/50">
                        {metrics.detectedInformalMarkers.map((hit) => (
                          <div
                            key={hit.phrase}
                            className="px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <span className="font-medium text-stone-900">«{hit.phrase}»</span>
                            <span className="tabular-nums font-bold text-red-900">
                              {toArabicIndic(hit.count)} مرات
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Manuscript Page-by-Page Statistical Comparison Table */}
          {scope === 'manuscript' && metrics.pageBreakdown && metrics.pageBreakdown.length > 0 && (
            <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    مصفوفة المؤشرات الإحصائية على مستوى صفحات المخطوط
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    رصد الفجوات الأسلوبية أو نقص التوثيق في كل صفحة على حدة للانتقال المباشر ومعالجتها.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSortByWeakest((v) => !v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                    sortByWeakest
                      ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                      : 'bg-[#FBF9F5] text-stone-700 border-stone-300 hover:border-[#1E3A8A]'
                  }`}
                >
                  {sortByWeakest ? 'الترتيب حسب الصفحات الأضعف أولاً' : 'ترتيب تصاعدي من الأضعف للأقوى'}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500 text-right">
                      <th className="py-2.5 px-2 font-semibold">الصفحة</th>
                      <th className="py-2.5 px-2 font-semibold">المبحث</th>
                      <th className="py-2.5 px-2 font-semibold">الكلمات</th>
                      <th className="py-2.5 px-2 font-semibold">المؤشر العام</th>
                      <th className="py-2.5 px-2 font-semibold">الرزانة</th>
                      <th className="py-2.5 px-2 font-semibold">الغنى المعجمي</th>
                      <th className="py-2.5 px-2 font-semibold">الترابط</th>
                      <th className="py-2.5 px-2 font-semibold">الحواشي</th>
                      <th className="py-2.5 px-2 font-semibold">الكليشيهات</th>
                      <th className="py-2.5 px-2 font-semibold text-left">إجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPageRows.map((row) => {
                      const matchedPg = pages.find((p) => p.id === row.pageId);
                      return (
                        <tr
                          key={row.pageId}
                          className="border-b border-stone-100 hover:bg-[#FBF9F5] transition-colors h-10"
                        >
                          <td className="py-2 px-2 font-bold text-[#1E3A8A] tabular-nums">
                            ص {toArabicIndic(row.pageNumber)}
                          </td>
                          <td className="py-2 px-2 font-medium text-stone-800 max-w-[220px] truncate">
                            {row.sectionTitle}
                          </td>
                          <td className="py-2 px-2 tabular-nums text-stone-700">
                            {toArabicIndic(row.wordCount)}
                          </td>
                          <td className="py-2 px-2 tabular-nums font-bold">
                            <span
                              className={
                                row.overallScore >= 80
                                  ? 'text-emerald-800'
                                  : row.overallScore >= 65
                                    ? 'text-[#1E3A8A]'
                                    : 'text-amber-800'
                              }
                            >
                              {toArabicIndic(row.overallScore)}٪
                            </span>
                          </td>
                          <td className="py-2 px-2 tabular-nums text-stone-700">
                            {toArabicIndic(row.academicToneScore)}٪
                          </td>
                          <td className="py-2 px-2 tabular-nums text-stone-700">
                            {toArabicIndic(row.lexicalRichnessScore)}٪
                          </td>
                          <td className="py-2 px-2 tabular-nums text-stone-700">
                            {toArabicIndic(row.coherenceScore)}٪
                          </td>
                          <td className="py-2 px-2 tabular-nums text-stone-700">
                            {toArabicIndic(row.footnotesCount)} / ٣
                          </td>
                          <td className="py-2 px-2 tabular-nums">
                            <span className={row.aiClicheCount > 0 ? 'text-amber-800 font-semibold' : 'text-stone-500'}>
                              {toArabicIndic(row.aiClicheCount)}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-left">
                            {matchedPg && (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectPage(matchedPg.id);
                                    setScope('active_page');
                                    setCritiqueResult(null);
                                  }}
                                  className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer whitespace-nowrap"
                                >
                                  فحص إحصائي
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onJumpToEditorPage(matchedPg.chapterId, matchedPg.id)}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-stone-600 hover:text-stone-900 cursor-pointer whitespace-nowrap"
                                >
                                  <span>تحرير</span>
                                  <ArrowUpLeft className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Deep AI Statistical Critique & Paragraph Elevation Panel */}
          <div className="bg-white border border-stone-200 rounded-md p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-[#78350F]" />
                  <h3 className="text-sm font-bold text-stone-900">
                    التقرير النقدي العميق للأسلوبيات الإحصائية والترقية الأكاديمية (AI)
                  </h3>
                </div>
                <p className="text-[11px] text-stone-500">
                  يفحص الخوارزميات الإحصائية أعلاه مع بنية النص الحقيقية لتقديم تشخيص تحكيمي وإعادة صياغة أرفع للفقرة الأضعف.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleRunDeepCritique()}
                disabled={critiqueLoading || metrics.totalWords < 5}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#78350F] rounded hover:bg-[#5c280b] transition-colors cursor-pointer disabled:opacity-45"
              >
                {critiqueLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{critiqueLoading ? 'جارٍ الفحص النقدي العميق...' : 'توليد التقرير النقدي والترقية'}</span>
              </button>
            </div>

            {!critiqueResult && !critiqueLoading && (
              <div className="py-6 text-center space-y-2 text-xs text-stone-500">
                <BookOpen className="w-6 h-6 text-stone-400 mx-auto" />
                <p>
                  اضغط على «تشغيل التحليل النقدي العميق (AI)» لتحليل مواطن القوة والضعف في السجل اللغوي والحصول على نموذج فقرة مرقّاة بمستوى النشر المحكم.
                </p>
              </div>
            )}

            {critiqueLoading && (
              <div className="py-10 text-center space-y-2">
                <Loader2 className="w-6 h-6 text-[#1E3A8A] animate-spin mx-auto" />
                <p className="text-xs text-stone-600">
                  جارٍ ربط القياسات الإحصائية بالتشخيص اللغوي والمنهجي العميق...
                </p>
              </div>
            )}

            {critiqueResult && !critiqueLoading && (
              <div className="space-y-6">
                {/* Verdict Banner */}
                <div className="p-4 bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#1E3A8A]">
                      {critiqueResult.registerClassification}
                    </span>
                    <span className="font-bold text-[#78350F] tabular-nums">
                      تقدير الجاهزية للتحكيم الدولي: {toArabicIndic(critiqueResult.journalReadinessEstimatePct)}٪
                    </span>
                  </div>
                  <p className="text-sm text-[#1C1917] leading-relaxed font-academic">
                    {critiqueResult.executiveVerdict}
                  </p>
                </div>

                {/* Strengths & Statistical Weaknesses */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold text-emerald-900">
                      مرتكزات القوة الأسلوبية والإحصائية
                    </h4>
                    <ul className="space-y-2">
                      {critiqueResult.registerStrengths.map((str, i) => (
                        <li
                          key={i}
                          className="p-3 rounded border border-emerald-200 bg-emerald-50/40 text-xs text-stone-800 leading-relaxed flex items-start gap-2"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                          <span>{str}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold text-amber-900">
                      الملاحظات الإحصائية ومقترحات الارتقاء
                    </h4>
                    <div className="space-y-2.5">
                      {critiqueResult.statisticalWeaknesses.map((w, i) => (
                        <div
                          key={i}
                          className="p-3 rounded border border-stone-200 bg-[#FBF9F5]/70 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-stone-900">{w.metricName}</span>
                            <span
                              className={`text-[11px] font-semibold ${
                                w.severity === 'high'
                                  ? 'text-red-800'
                                  : w.severity === 'medium'
                                    ? 'text-amber-800'
                                    : 'text-stone-600'
                              }`}
                            >
                              {w.severity === 'high' ? 'أولوية قصوى' : w.severity === 'medium' ? 'متوسطة' : 'تحسينية'}
                            </span>
                          </div>
                          {w.observedExcerpt && (
                            <p className="text-[11px] text-stone-600 italic bg-white px-2 py-1 rounded border border-stone-200/80">
                              «{w.observedExcerpt}»
                            </p>
                          )}
                          <p className="text-stone-700 leading-relaxed">{w.diagnosisArabic}</p>
                          <p className="text-[#1E3A8A] font-medium">التوصية: {w.recommendationArabic}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Before / After Upgraded Sample Paragraph */}
                {critiqueResult.upgradedSampleParagraph && (
                  <div className="pt-4 border-t border-stone-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#1E3A8A]" />
                        <h4 className="text-xs font-bold text-stone-900">
                          نموذج ترقية الفقرة الأضعف إلى مستوى النشر المحكم
                        </h4>
                      </div>

                      {scope === 'active_page' && activePage && (
                        <button
                          type="button"
                          onClick={() => void handleApplyUpgradedParagraph()}
                          disabled={applyingUpgrade}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45"
                        >
                          {applyingUpgrade ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {applyingUpgrade
                              ? 'جارٍ اعتماد الترقية...'
                              : 'اعتماد الصياغة المرقّاة وحفظها في الصفحة'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                      <div className="p-4 rounded border border-stone-200 bg-stone-50/70 space-y-1.5">
                        <div className="text-[11px] font-semibold text-stone-500">النص الحالي المستهدف</div>
                        <p className="font-academic text-sm text-stone-700 leading-relaxed">
                          {critiqueResult.targetWeakExcerpt || 'الفقرة المحددة للترقية'}
                        </p>
                      </div>

                      <div className="p-4 rounded border border-[#1E3A8A]/30 bg-[#FBF9F5] space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#1E3A8A]">
                          الصياغة الأكاديمية المرقّاة (تنوع معجمي · رزانة · إيقاع بشري)
                        </div>
                        <p className="font-academic text-sm text-[#1C1917] leading-relaxed">
                          {critiqueResult.upgradedSampleParagraph}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
