import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  Layers,
  Loader2,
  PlusCircle,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
  PlagiarismScanReport,
  PlagiarismScanScope,
  PlagiarismSentenceFinding,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { getCitationStyleShortLabel, toArabicIndic } from '../lib/citations';

interface PlagiarismDetectorViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  activePage: ManuscriptPage | null;
  activeChapter: Chapter | null;
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId: string) => void;
  onAddAndCiteSource: (finding: PlagiarismSentenceFinding) => Promise<void>;
}

const MATCH_TYPE_LABEL: Record<PlagiarismSentenceFinding['matchType'], string> = {
  exact_overlap: 'تطابق نصي مباشر',
  near_verbatim: 'تشابه شبه حرفي',
  paraphrase_similarity: 'تشابه إعادة صياغة ومضمون',
};

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const PlagiarismDetectorView: React.FC<PlagiarismDetectorViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  activePage,
  activeChapter,
  displayPageNumById,
  onJumpToPage,
  onAddAndCiteSource,
}) => {
  const [scope, setScope] = useState<PlagiarismScanScope>(
    activePage ? 'current_page' : 'all_pages'
  );
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    activeChapter?.id || chapters[0]?.id || ''
  );
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PlagiarismScanReport | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'unattributed' | 'cited'>('all');
  const [citingFindingId, setCitingFindingId] = useState<string | null>(null);
  const [citedSuccessIds, setCitedSuccessIds] = useState<Record<string, boolean>>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const targetPages = useMemo(() => {
    if (scope === 'current_page') {
      return activePage ? [activePage] : [];
    }
    if (scope === 'selected_chapter') {
      return pages.filter((p) => p.chapterId === selectedChapterId);
    }
    return pages;
  }, [scope, activePage, pages, selectedChapterId]);

  const handleRunScan = async () => {
    setError(null);
    setActionNotice(null);

    const payloadPages = targetPages
      .filter((pg) => (pg.content || '').trim().length >= 12)
      .map((pg) => ({
        pageId: pg.id,
        pageNumber: displayPageNumById.get(pg.id) ?? pg.pageNumber,
        sectionTitle: pg.sectionTitle || '',
        content: pg.content,
        footnotes: (pg.footnotes || []).map((fn) => ({
          marker: fn.marker,
          text: fn.text,
          sourceId: fn.sourceId || '',
          sourceTitle: fn.sourceTitle || '',
          doiOrUrl: fn.doiOrUrl || '',
        })),
      }));

    if (payloadPages.length === 0) {
      setError('النطاق المحدد لا يحتوي على صفحات محررة كافية للفحص والمقارنة.');
      return;
    }

    setScanning(true);
    try {
      const data = await fetchApiJson<PlagiarismScanReport>('/api/manuscript/plagiarism-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope,
          projectTitle: project.title,
          field: project.field,
          citationStyle: project.citationStyle,
          pages: payloadPages,
          projectSources: sources.slice(0, 60).map((s) => ({
            id: s.id,
            title: s.title,
            authors: s.authors,
            year: s.year,
            publisherOrJournal: s.publisherOrJournal,
            databaseProvider: s.databaseProvider,
            doiOrUrl: s.doiOrUrl,
            analyticalSummary: s.analyticalSummary,
            extractedExcerpt: s.extractedExcerpt,
            keyQuotes: (s.keyQuotes || []).slice(0, 4).map((q) => ({ quote: q.quote })),
            language: s.language,
          })),
        }),
      });
      setReport(data);
      setCitedSuccessIds({});
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إكمال فحص الانتحال العلمي ومقارنة قواعد البيانات.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleCiteFinding = async (finding: PlagiarismSentenceFinding) => {
    setError(null);
    setActionNotice(null);
    setCitingFindingId(finding.id);
    try {
      await onAddAndCiteSource(finding);
      setCitedSuccessIds((prev) => ({ ...prev, [finding.id]: true }));
      setActionNotice(
        `تم حفظ «${finding.matchedSourceTitle}» وإدراجه في حواشي الصفحة ${toArabicIndic(finding.pageNumber)} وتحديث التوثيق.`
      );
      setReport((prev) => {
        if (!prev) return prev;
        const nextFindings = prev.findings.map((f) =>
          f.id === finding.id
            ? { ...f, isProperlyCited: true, isAlreadyInLibrary: true }
            : f
        );
        return { ...prev, findings: nextFindings };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إدراج التوثيق في الصفحة.');
    } finally {
      setCitingFindingId(null);
    }
  };

  const handleExportHtmlReport = () => {
    if (!report) return;
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>تقرير كاشف الانتحال العلمي ونسبة الاقتباس - ${escapeHtml(project.title)}</title>
<style>
  body { font-family: "Amiri", "Traditional Arabic", serif; background: #FBF9F5; color: #1C1917; margin: 32px; line-height: 1.75; }
  .card { background: #fff; border: 1px solid #d6d3d1; border-radius: 6px; padding: 20px; margin-bottom: 18px; }
  h1, h2 { color: #1E3A8A; margin: 0 0 10px 0; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 12px; }
  .kpi { border: 1px solid #e7e5e4; padding: 12px; border-radius: 4px; background: #FBF9F5; }
  .num { font-size: 24px; font-weight: bold; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 14px; }
  th, td { border: 1px solid #d6d3d1; padding: 8px 10px; text-align: right; vertical-align: top; }
  th { background: #f5f5f4; color: #1E3A8A; }
</style>
</head>
<body>
  <div class="card">
    <h1>تقرير كاشف الانتحال العلمي ونسبة الاقتباس</h1>
    <div><strong>المشروع:</strong> ${escapeHtml(project.title)} · <strong>الباحث:</strong> ${escapeHtml(project.authorName)} · <strong>نظام التوثيق:</strong> ${escapeHtml(getCitationStyleShortLabel(project.citationStyle))}</div>
    <div><strong>تاريخ الفحص:</strong> ${escapeHtml(new Date(report.scannedAt).toLocaleString('ar-EG'))} · <strong>قواعد البيانات المفحوصة:</strong> ${escapeHtml(report.databasesQueried.join(' · '))}</div>
    <p>${escapeHtml(report.verdictSummaryAr)}</p>
    <div class="kpis">
      <div class="kpi"><div>نسبة الاقتباس / التشابه</div><div class="num">${report.overallSimilarityPct}%</div></div>
      <div class="kpi"><div>نسبة الأصالة العلمية</div><div class="num">${report.originalityPct}%</div></div>
      <div class="kpi"><div>تشابه غير موثّق</div><div class="num">${report.unattributedSimilarityPct}%</div></div>
      <div class="kpi"><div>تشابه موثّق أصولياً</div><div class="num">${report.citedSimilarityPct}%</div></div>
    </div>
  </div>
  <div class="card">
    <h2>توزيع نسبة الاقتباس حسب الصفحات</h2>
    <table>
      <thead><tr><th>الصفحة</th><th>المبحث</th><th>الكلمات</th><th>التشابه الكلي</th><th>غير الموثّق</th><th>المطابقات</th></tr></thead>
      <tbody>
        ${report.pageBreakdown
          .map(
            (p) =>
              `<tr><td>ص ${p.pageNumber}</td><td>${escapeHtml(p.sectionTitle)}</td><td>${p.wordCount}</td><td>${p.similarityPct}%</td><td>${p.unattributedSimilarityPct}%</td><td>${p.findingsCount}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>
  </div>
  <div class="card">
    <h2>تفاصيل المقتطفات المتشابهة ومقارنتها بالأبحاث المنشورة (${report.findings.length})</h2>
    <table>
      <thead><tr><th>الصفحة</th><th>مقتطف المخطوط</th><th>المقتطف المنشور والمرجع</th><th>النسبة</th><th>حالة التوثيق</th></tr></thead>
      <tbody>
        ${report.findings
          .map(
            (f) =>
              `<tr><td>ص ${f.pageNumber}</td><td>${escapeHtml(f.manuscriptExcerpt)}</td><td><strong>${escapeHtml(f.matchedSourceTitle)}</strong> (${escapeHtml(f.matchedDatabase)}, ${escapeHtml(f.matchedSourceYear)})<br/>${escapeHtml(f.matchedExcerpt)}</td><td>${f.sentenceSimilarityPct}%</td><td>${f.isProperlyCited ? 'موثّق أصولياً' : 'غير موثّق'}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plagiarism-report-${Date.now()}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const filteredFindings = useMemo(() => {
    if (!report) return [];
    if (filterMode === 'unattributed') {
      return report.findings.filter((f) => !f.isProperlyCited);
    }
    if (filterMode === 'cited') {
      return report.findings.filter((f) => f.isProperlyCited);
    }
    return report.findings;
  }, [report, filterMode]);

  const verdictSurfaceClass = useMemo(() => {
    if (!report) return 'border-stone-200 bg-white';
    switch (report.verdictLevel) {
      case 'original':
        return 'border-emerald-300 bg-emerald-50/40';
      case 'acceptable_with_citations':
        return 'border-[#1E3A8A]/30 bg-[#1E3A8A]/[0.03]';
      case 'needs_paraphrase':
        return 'border-amber-300 bg-amber-50/50';
      case 'high_similarity':
        return 'border-red-300 bg-red-50/50';
    }
  }, [report]);

  // SVG Ring geometry (circumference = 2 * PI * 42 = 263.89)
  const ringRadius = 42;
  const ringCirc = 2 * Math.PI * ringRadius;
  const simRatio = report ? Math.min(1, Math.max(0, report.overallSimilarityPct / 100)) : 0;
  const simDash = simRatio * ringCirc;

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <section className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#1E3A8A]">
              <FileSearch className="w-5 h-5" />
              <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
                كاشف الانتحال العلمي ومقياس نسبة الاقتباس
              </h2>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed max-w-3xl">
              مقارنة حية لمحتوى صفحات البحث الحالية مع قواعد بيانات الأبحاث المنشورة والمستودعات الجامعية العالمية (OpenAlex · Crossref DOI · DOAJ · Europe PMC · arXiv · Semantic Scholar) ومكتبة مراجع المشروع لإصدار تقرير نسبة الاقتباس والأصالة العلمية.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {report && (
              <button
                type="button"
                onClick={handleExportHtmlReport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير تقرير نسبة الاقتباس (.html)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRunScan()}
              disabled={scanning || targetPages.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {scanning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Scale className="w-4 h-4" />
              )}
              <span>
                {scanning
                  ? 'جارٍ الفحص والمقارنة مع قواعد الأبحاث المنشورة...'
                  : 'بدء فحص الانتحال وإصدار تقرير الاقتباس'}
              </span>
            </button>
          </div>
        </div>

        {/* Scope Selection Strip */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#FBF9F5] border border-stone-200 rounded p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-stone-700 ml-1">نطاق الفحص:</span>
            <button
              type="button"
              onClick={() => setScope('current_page')}
              disabled={!activePage}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                scope === 'current_page'
                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-[#1E3A8A]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                الصفحة الحالية{' '}
                {activePage
                  ? `(ص ${toArabicIndic(displayPageNumById.get(activePage.id) ?? activePage.pageNumber)})`
                  : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScope('selected_chapter')}
              disabled={sortedChapters.length === 0}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                scope === 'selected_chapter'
                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-[#1E3A8A]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>فصل محدد</span>
            </button>

            <button
              type="button"
              onClick={() => setScope('all_pages')}
              disabled={pages.length === 0}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                scope === 'all_pages'
                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-[#1E3A8A]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>كامل صفحات المخطوط ({toArabicIndic(Math.min(30, pages.length))})</span>
            </button>
          </div>

          {scope === 'selected_chapter' && sortedChapters.length > 0 && (
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-stone-700 whitespace-nowrap">
                الفصل المستهدف:
              </label>
              <select
                value={selectedChapterId}
                onChange={(e) => setSelectedChapterId(e.target.value)}
                className="text-xs bg-white border border-stone-300 rounded px-2.5 py-1.5 text-[#1C1917] focus:outline-none focus:border-[#1E3A8A]"
              >
                {sortedChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    الفصل {toArabicIndic(ch.orderIndex)}: {ch.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="text-xs text-stone-600 tabular-nums whitespace-nowrap">
            الصفحات ضمن النطاق: <strong className="text-[#1C1917]">{toArabicIndic(targetPages.length)}</strong>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded text-xs text-red-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
            <span>{error}</span>
          </div>
        )}

        {actionNotice && (
          <div className="flex items-start gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            <span>{actionNotice}</span>
          </div>
        )}
      </section>

      {/* Initial Empty State before First Scan */}
      {!report && !scanning && (
        <section className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-md border border-stone-200 bg-[#FBF9F5] mx-auto flex items-center justify-center text-[#1E3A8A]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h3 className="font-academic text-xl font-bold text-[#1C1917]">
            جاهز لإصدار تقرير نسبة الاقتباس وفحص الأصالة العلمية
          </h3>
          <p className="text-sm text-stone-600 max-w-xl mx-auto leading-relaxed">
            سيقوم الكاشف بتحليل الجمل العلمية في النطاق المختار واستعلام قواعد بيانات الأبحاث المنشورة الحية عبر خوارزميات التطابق اللفظي والمفاهيمي، مع تمييز الاقتباسات الموثّقة أصولياً عن المقاطع التي تتطلب إحالة أو إعادة صياغة.
          </p>
        </section>
      )}

      {/* Executive Report Overview */}
      {report && (
        <>
          <section className={`border rounded-md p-6 space-y-6 ${verdictSurfaceClass}`}>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Similarity Donut Ring */}
              <div className="lg:col-span-3 flex flex-col items-center justify-center bg-white border border-stone-200 rounded-md p-5">
                <div dir="ltr" className="relative w-32 h-32 flex items-center justify-center">
                  <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
                    <circle
                      cx="55"
                      cy="55"
                      r={ringRadius}
                      fill="none"
                      stroke="#E7E5E4"
                      strokeWidth="10"
                    />
                    <circle
                      cx="55"
                      cy="55"
                      r={ringRadius}
                      fill="none"
                      stroke={
                        report.verdictLevel === 'original'
                          ? '#14532D'
                          : report.verdictLevel === 'acceptable_with_citations'
                            ? '#1E3A8A'
                            : report.verdictLevel === 'needs_paraphrase'
                              ? '#B45309'
                              : '#991B1B'
                      }
                      strokeWidth="10"
                      strokeDasharray={`${simDash} ${ringCirc}`}
                      strokeLinecap="butt"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-2xl font-bold text-[#1C1917] tabular-nums">
                      {toArabicIndic(report.overallSimilarityPct)}٪
                    </span>
                    <span className="text-[11px] text-stone-500">نسبة الاقتباس</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-stone-600 tabular-nums">
                  الأصالة الصافية: <strong className="text-[#14532D]">{toArabicIndic(report.originalityPct)}٪</strong>
                </div>
              </div>

              {/* Executive Verdict & 4 KPI Metrics */}
              <div className="lg:col-span-9 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {report.verdictLevel === 'original' ||
                      report.verdictLevel === 'acceptable_with_citations' ? (
                        <ShieldCheck className="w-5 h-5 text-[#14532D]" />
                      ) : (
                        <ShieldAlert className="w-5 h-5 text-[#78350F]" />
                      )}
                      <h3 className="font-academic text-xl font-bold text-[#1C1917]">
                        {report.verdictLabelAr}
                      </h3>
                    </div>
                    <p className="text-sm text-stone-700 leading-relaxed">
                      {report.verdictSummaryAr}
                    </p>
                  </div>
                  <span className="text-xs text-stone-500 tabular-nums whitespace-nowrap">
                    {new Date(report.scannedAt).toLocaleTimeString('ar-EG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {/* 4-column KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-white border border-stone-200 rounded p-3.5">
                    <div className="text-[11px] text-stone-500">نسبة الاقتباس الإجمالية</div>
                    <div className="text-xl font-bold text-[#1C1917] mt-1 tabular-nums">
                      {toArabicIndic(report.overallSimilarityPct)}٪
                    </div>
                  </div>
                  <div className="bg-white border border-stone-200 rounded p-3.5">
                    <div className="text-[11px] text-stone-500">نسبة الأصالة العلمية</div>
                    <div className="text-xl font-bold text-[#14532D] mt-1 tabular-nums">
                      {toArabicIndic(report.originalityPct)}٪
                    </div>
                  </div>
                  <div className="bg-white border border-stone-200 rounded p-3.5">
                    <div className="text-[11px] text-stone-500">تشابه غير موثّق</div>
                    <div className="text-xl font-bold text-[#78350F] mt-1 tabular-nums">
                      {toArabicIndic(report.unattributedSimilarityPct)}٪
                    </div>
                  </div>
                  <div className="bg-white border border-stone-200 rounded p-3.5">
                    <div className="text-[11px] text-stone-500">اقتباس موثّق أصولياً</div>
                    <div className="text-xl font-bold text-[#1E3A8A] mt-1 tabular-nums">
                      {toArabicIndic(report.citedSimilarityPct)}٪
                    </div>
                  </div>
                </div>

                {/* Clean unboxed Databases Queried Footer */}
                <div className="text-xs text-stone-600 pt-1">
                  <span className="font-semibold text-[#1C1917]">قواعد الأبحاث المنشورة التي شملتها المقارنة: </span>
                  <span>{report.databasesQueried.join(' · ')}</span>
                  <span className="mx-2 text-stone-400">|</span>
                  <span className="tabular-nums">
                    الكلمات المفحوصة: <strong>{toArabicIndic(report.totalWordsScanned)}</strong> كلمة عبر{' '}
                    <strong>{toArabicIndic(report.scannedPagesCount)}</strong> صفحة
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Side-by-Side Detailed Matched Findings */}
          <section className="bg-white border border-stone-200 rounded-md p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                  تقرير التطابقات والمقتطفات المقارنة بالأبحاث المنشورة ({toArabicIndic(filteredFindings.length)})
                </h3>
                <p className="text-xs text-stone-500">
                  مقارنة المقطع المحرر في مخطوطك بالنص المنشور مع تمييز حالة الإحالة المرجعية وخيار التوثيق المباشر.
                </p>
              </div>

              <div className="flex items-center gap-1.5 bg-[#FBF9F5] border border-stone-200 rounded p-1">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  الكل ({toArabicIndic(report.findings.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('unattributed')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                    filterMode === 'unattributed'
                      ? 'bg-white text-[#78350F] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  غير موثّق ({toArabicIndic(report.findings.filter((f) => !f.isProperlyCited).length)})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('cited')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                    filterMode === 'cited'
                      ? 'bg-white text-[#14532D] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  موثّق أصولياً ({toArabicIndic(report.findings.filter((f) => f.isProperlyCited).length)})
                </button>
              </div>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="p-8 text-center bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                <CheckCircle2 className="w-7 h-7 text-[#14532D] mx-auto" />
                <p className="text-sm font-semibold text-[#1C1917]">
                  لا توجد تطابقات نصية ضمن هذا التصنيف.
                </p>
                <p className="text-xs text-stone-600">
                  النصوص المفحوصة ضمن هذا النطاق سليمة من الاقتباس غير الموثّق أو التطابق الحرفي المتجاوز للمعايير.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredFindings.map((finding) => {
                  const targetPageObj = pages.find((p) => p.id === finding.pageId);
                  const isCitedNow = finding.isProperlyCited || citedSuccessIds[finding.id];
                  const isCiting = citingFindingId === finding.id;

                  return (
                    <div
                      key={finding.id}
                      className={`border rounded-md p-4 space-y-3 ${
                        isCitedNow
                          ? 'border-emerald-200 bg-emerald-50/20'
                          : 'border-amber-300 bg-amber-50/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2 text-stone-700">
                          <span className="font-bold text-[#1E3A8A] tabular-nums">
                            ص {toArabicIndic(finding.pageNumber)}
                          </span>
                          <span className="text-stone-400">·</span>
                          <span className="font-semibold text-[#1C1917]">
                            {finding.sectionTitle}
                          </span>
                          <span className="text-stone-400">·</span>
                          <span className="text-stone-600">{MATCH_TYPE_LABEL[finding.matchType]}</span>
                          <span className="text-stone-400">·</span>
                          <span className="font-bold tabular-nums text-[#78350F]">
                            تطابق {toArabicIndic(finding.sentenceSimilarityPct)}٪
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              isCitedNow ? 'text-[#14532D]' : 'text-[#78350F]'
                            }`}
                          >
                            {isCitedNow ? 'موثّق أصولياً في الصفحة ✓' : 'تطابق غير موثّق — يلزم الإحالة أو إعادة الصياغة'}
                          </span>
                        </div>
                      </div>

                      {/* Side-by-side Excerpt Comparison */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-stone-200 rounded p-3 space-y-1">
                          <div className="text-[11px] font-bold text-[#1E3A8A]">
                            النص في مخطوطك
                          </div>
                          <p className="font-academic text-sm text-[#1C1917] leading-relaxed">
                            «{finding.manuscriptExcerpt}»
                          </p>
                        </div>

                        <div className="bg-[#FBF9F5] border border-stone-200 rounded p-3 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                            <span className="font-bold text-[#78350F]">
                              المصدر المنشور ({finding.matchedDatabase})
                            </span>
                            <span className="text-stone-500 tabular-nums">
                              {finding.matchedSourceYear}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-[#1C1917]">
                            {finding.matchedSourceTitle}
                          </div>
                          <div className="text-[11px] text-stone-600">
                            {finding.matchedSourceAuthors} · {finding.matchedPublisherOrJournal}
                          </div>
                          <p
                            dir={finding.matchedLanguage === 'ar' ? 'rtl' : 'ltr'}
                            className="text-xs text-stone-700 leading-relaxed pt-1 border-t border-stone-200/70"
                          >
                            {finding.matchedExcerpt}
                          </p>
                        </div>
                      </div>

                      {/* Footer Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {targetPageObj && (
                            <button
                              type="button"
                              onClick={() => onJumpToPage(targetPageObj.chapterId, targetPageObj.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>فتح الصفحة للتحرير وإعادة الصياغة</span>
                            </button>
                          )}

                          {!isCitedNow && (
                            <button
                              type="button"
                              onClick={() => void handleCiteFinding(finding)}
                              disabled={isCiting}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {isCiting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <PlusCircle className="w-3.5 h-3.5" />
                              )}
                              <span>إدراج وتوثيق المرجع في الصفحة تلقائياً</span>
                            </button>
                          )}
                        </div>

                        {finding.matchedDoiOrUrl && (
                          <a
                            href={finding.matchedDoiOrUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] hover:underline whitespace-nowrap"
                          >
                            <span>فتح البحث المنشور (DOI / الرابط)</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Per-Page Breakdown & Matched Published Sources */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
              <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                توزيع نسبة الاقتباس حسب الصفحات
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 pl-2 font-semibold">الصفحة</th>
                      <th className="py-2 pl-2 font-semibold">المبحث</th>
                      <th className="py-2 pl-2 font-semibold">الاقتباس الكلي</th>
                      <th className="py-2 pl-2 font-semibold">غير الموثّق</th>
                      <th className="py-2 font-semibold">المطابقات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {report.pageBreakdown.map((row) => {
                      const pgObj = pages.find((p) => p.id === row.pageId);
                      return (
                        <tr key={row.pageId} className="hover:bg-[#FBF9F5]">
                          <td className="py-2 pl-2 font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                            {pgObj ? (
                              <button
                                type="button"
                                onClick={() => onJumpToPage(pgObj.chapterId, pgObj.id)}
                                className="hover:underline cursor-pointer"
                              >
                                ص {toArabicIndic(row.pageNumber)}
                              </button>
                            ) : (
                              `ص ${toArabicIndic(row.pageNumber)}`
                            )}
                          </td>
                          <td className="py-2 pl-2 text-stone-700 max-w-[180px] truncate">
                            {row.sectionTitle}
                          </td>
                          <td className="py-2 pl-2 font-bold tabular-nums text-[#1C1917]">
                            {toArabicIndic(row.similarityPct)}٪
                          </td>
                          <td
                            className={`py-2 pl-2 font-semibold tabular-nums ${
                              row.unattributedSimilarityPct > 8 ? 'text-[#78350F]' : 'text-[#14532D]'
                            }`}
                          >
                            {toArabicIndic(row.unattributedSimilarityPct)}٪
                          </td>
                          <td className="py-2 tabular-nums text-stone-600">
                            {toArabicIndic(row.findingsCount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
              <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                الأبحاث المنشورة المتقاطعة ({toArabicIndic(report.matchedSources.length)})
              </h3>
              {report.matchedSources.length === 0 ? (
                <p className="text-xs text-stone-500 py-4">
                  لم يُرصد تقاطع مع أبحاث منشورة ضمن النطاق المفحوص.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[340px] overflow-y-auto pl-1">
                  {report.matchedSources.map((ms) => (
                    <div
                      key={ms.id}
                      className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-bold text-[#1C1917]">{ms.title}</div>
                        <span className="text-xs font-bold text-[#78350F] tabular-nums whitespace-nowrap">
                          {toArabicIndic(ms.similarityPct)}٪
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-600">
                        {ms.authors} · {ms.publisherOrJournal} · {ms.year} · {ms.databaseProvider}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                        <span className="text-stone-500 tabular-nums">
                          مقتطفات متقاطعة: {toArabicIndic(ms.matchedFindingsCount)} ·{' '}
                          {ms.isAlreadyInLibrary ? 'محفوظ بمكتبة المشروع' : 'مصدر خارجي منشور'}
                        </span>
                        {ms.doiOrUrl && (
                          <a
                            href={ms.doiOrUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline whitespace-nowrap"
                          >
                            <span>DOI / الرابط</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
