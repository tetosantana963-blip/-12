import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AcademicProject,
  Chapter,
  ChapterAbstractLengthPreset,
  ChapterExecutiveAbstractItem,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';
import { countArabicWords } from '../lib/versionDiff';

interface AutoSummarizerViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  activeChapterId?: string | null;
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onInsertAbstractIntoChapter: (
    chapterId: string,
    abstractItem: ChapterExecutiveAbstractItem
  ) => Promise<void>;
}

const SUMMARIZER_CACHE_PREFIX = 'mishkat_chapter_abstracts_v1_';

function getPageUpdatedMs(pg: ManuscriptPage): number {
  const ts = pg.updatedAt as unknown as { toMillis?: () => number; seconds?: number } | undefined;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function buildChapterContentFingerprint(ch: Chapter, chPages: ManuscriptPage[]): string {
  const wc = chPages.reduce((s, p) => s + countArabicWords(p.content || ''), 0);
  const maxMs = chPages.reduce((m, p) => Math.max(m, getPageUpdatedMs(p)), 0);
  return `${ch.title}:${chPages.length}:${wc}:${maxMs}`;
}

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LENGTH_PRESETS: Array<{
  id: ChapterAbstractLengthPreset;
  label: string;
  hint: string;
  targetWords: number;
}> = [
  { id: 'concise', label: 'موجز مكثف', hint: '٨٥–١١٠ كلمة', targetWords: 95 },
  { id: 'standard', label: 'قياسي محكّم', hint: '١٥٠–٢٠٠ كلمة', targetWords: 175 },
  { id: 'comprehensive', label: 'تنفيذي موسّع', hint: '٢٦٠–٣٤٠ كلمة', targetWords: 300 },
  { id: 'custom', label: 'طول مخصص', hint: '٦٠–٤٥٠ كلمة', targetWords: 160 },
];

export const AutoSummarizerView: React.FC<AutoSummarizerViewProps> = ({
  project,
  chapters,
  pages,
  activeChapterId,
  displayPageNumById,
  onJumpToPage,
  onInsertAbstractIntoChapter,
}) => {
  const storageKey = `${SUMMARIZER_CACHE_PREFIX}${project.id}`;

  const [abstractsByChapterId, setAbstractsByChapterId] = useState<
    Record<string, ChapterExecutiveAbstractItem>
  >(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, ChapterExecutiveAbstractItem>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return {};
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, ChapterExecutiveAbstractItem>;
        setAbstractsByChapterId(parsed && typeof parsed === 'object' ? parsed : {});
      } else {
        setAbstractsByChapterId({});
      }
    } catch {
      setAbstractsByChapterId({});
    }
  }, [storageKey]);

  const persistAbstracts = (next: Record<string, ChapterExecutiveAbstractItem>) => {
    setAbstractsByChapterId(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const chapterDataList = useMemo(() => {
    return sortedChapters.map((ch) => {
      const chPages = pages
        .filter((p) => p.chapterId === ch.id && (p.content || '').trim().length >= 15)
        .sort((a, b) => a.pageNumber - b.pageNumber);
      const wordCount = chPages.reduce((sum, p) => sum + countArabicWords(p.content || ''), 0);
      const fingerprint = buildChapterContentFingerprint(ch, chPages);
      const existingAbstract = abstractsByChapterId[ch.id] || null;
      const isStale = Boolean(
        existingAbstract && existingAbstract.chapterFingerprint !== fingerprint
      );
      return {
        chapter: ch,
        pages: chPages,
        wordCount,
        fingerprint,
        abstract: existingAbstract,
        isStale,
      };
    });
  }, [sortedChapters, pages, abstractsByChapterId]);

  const draftedChapters = useMemo(
    () => chapterDataList.filter((item) => item.pages.length > 0),
    [chapterDataList]
  );

  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    if (activeChapterId && chapters.some((c) => c.id === activeChapterId)) {
      return activeChapterId;
    }
    return sortedChapters[0]?.id || '';
  });

  useEffect(() => {
    if (
      activeChapterId &&
      !selectedChapterId &&
      chapters.some((c) => c.id === activeChapterId)
    ) {
      setSelectedChapterId(activeChapterId);
    } else if (!selectedChapterId && sortedChapters[0]) {
      setSelectedChapterId(sortedChapters[0].id);
    }
  }, [activeChapterId, chapters, sortedChapters, selectedChapterId]);

  const [lengthPreset, setLengthPreset] = useState<ChapterAbstractLengthPreset>('standard');
  const [customWordCount, setCustomWordCount] = useState<number>(160);
  const [includeEnglish, setIncludeEnglish] = useState<boolean>(true);
  const [loadingChapterId, setLoadingChapterId] = useState<string | null>(null);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
  const [insertingChapterId, setInsertingChapterId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedData = useMemo(
    () => chapterDataList.find((item) => item.chapter.id === selectedChapterId) || chapterDataList[0] || null,
    [chapterDataList, selectedChapterId]
  );

  const summarizeSingleChapter = async (
    item: (typeof chapterDataList)[number],
    currentCache: Record<string, ChapterExecutiveAbstractItem>
  ): Promise<Record<string, ChapterExecutiveAbstractItem>> => {
    const res = await fetchApiJson<ChapterExecutiveAbstractItem>(
      '/api/manuscript/chapter-abstract-summarizer',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: project.title,
          subtitle: project.subtitle || '',
          field: project.field,
          documentType: project.documentType,
          citationStyle: project.citationStyle,
          chapter: {
            id: item.chapter.id,
            orderIndex: item.chapter.orderIndex,
            title: item.chapter.title,
            objective: item.chapter.objective || '',
          },
          chapterPages: item.pages.map((pg) => ({
            pageId: pg.id,
            pageNumber: displayPageNumById.get(pg.id) ?? pg.pageNumber,
            sectionTitle: pg.sectionTitle || '',
            content: pg.content,
          })),
          lengthPreset,
          customWordCount: lengthPreset === 'custom' ? customWordCount : undefined,
          includeEnglish,
          chapterFingerprint: item.fingerprint,
        }),
      }
    );

    const updated = {
      ...currentCache,
      [item.chapter.id]: res,
    };
    persistAbstracts(updated);
    return updated;
  };

  const handleSummarizeSelected = async () => {
    if (!selectedData) return;
    if (selectedData.pages.length === 0) {
      setError(`الفصل «${selectedData.chapter.title}» لا يحتوي على صفحات محررة بعد.`);
      return;
    }
    setError(null);
    setNotice(null);
    setLoadingChapterId(selectedData.chapter.id);
    try {
      await summarizeSingleChapter(selectedData, abstractsByChapterId);
      setNotice(
        `تم إنشاء الملخص التنفيذي للفصل ${toArabicIndic(selectedData.chapter.orderIndex)} استناداً إلى ${toArabicIndic(selectedData.pages.length)} صفحة محررة.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر توليد الملخص التنفيذي للفصل المحدد.'
      );
    } finally {
      setLoadingChapterId(null);
    }
  };

  const handleSummarizeAllDraftedChapters = async () => {
    if (draftedChapters.length === 0) {
      setError('لا توجد فصول تحتوي على صفحات محررة بعد.');
      return;
    }
    setError(null);
    setNotice(null);
    let workingCache = { ...abstractsByChapterId };
    let completed = 0;

    try {
      for (const item of draftedChapters) {
        setLoadingChapterId(item.chapter.id);
        setBatchStatus(
          `جارٍ تلخيص الفصل ${toArabicIndic(item.chapter.orderIndex)} من أصل ${toArabicIndic(draftedChapters.length)} فصول محررة...`
        );
        workingCache = await summarizeSingleChapter(item, workingCache);
        completed += 1;
      }
      setNotice(
        `اكتمل إنشاء الملخص التنفيذي الشامل لجميع الفصول المحررة (${toArabicIndic(completed)} فصول).`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `توقف التلخيص التلقائي بعد إكمال ${toArabicIndic(completed)} فصول.`
      );
    } finally {
      setLoadingChapterId(null);
      setBatchStatus(null);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      setError('تعذر نسخ النص إلى الحافظة.');
    }
  };

  const handleInsertToChapter = async (
    chapterId: string,
    abstractItem: ChapterExecutiveAbstractItem
  ) => {
    setError(null);
    setNotice(null);
    setInsertingChapterId(chapterId);
    try {
      await onInsertAbstractIntoChapter(chapterId, abstractItem);
      setNotice(
        `تم إدراج الملخص التنفيذي في مفتتح الصفحة الأولى من الفصل ${toArabicIndic(abstractItem.chapterOrder)} وحفظه في السجل.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إدراج الملخص التنفيذي في الصفحة الأولى من الفصل.'
      );
    } finally {
      setInsertingChapterId(null);
    }
  };

  const handleExportAllAbstractsHtml = () => {
    const items = chapterDataList
      .map((d) => d.abstract)
      .filter((x): x is ChapterExecutiveAbstractItem => Boolean(x));
    if (items.length === 0) return;

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>الملخصات التنفيذية للفصول - ${escapeHtml(project.title)}</title>
<style>
  body { font-family: "Amiri", "Traditional Arabic", serif; background: #FBF9F5; color: #1C1917; margin: 36px; line-height: 1.85; }
  .header { border-bottom: 2px solid #1E3A8A; padding-bottom: 14px; margin-bottom: 24px; }
  h1, h2, h3 { color: #1E3A8A; margin: 0 0 8px 0; }
  .chapter-box { background: #fff; border: 1px solid #d6d3d1; border-radius: 6px; padding: 22px; margin-bottom: 20px; }
  .meta { font-size: 13px; color: #57534e; margin-bottom: 10px; }
  .en-box { direction: ltr; text-align: left; background: #FBF9F5; border: 1px solid #e7e5e4; padding: 14px; margin-top: 12px; font-family: Georgia, serif; font-size: 15px; }
  ul { margin: 6px 0 0 0; padding-right: 20px; }
</style>
</head>
<body>
  <div class="header">
    <h1>الملخصات التنفيذية لفصول البحث (Executive Abstracts)</h1>
    <div class="meta"><strong>المشروع:</strong> ${escapeHtml(project.title)} · <strong>الباحث:</strong> ${escapeHtml(project.authorName)} · <strong>التخصص:</strong> ${escapeHtml(project.field)}</div>
  </div>
  ${items
    .map(
      (it) => `<section class="chapter-box">
      <h2>الفصل ${it.chapterOrder}: ${escapeHtml(it.chapterTitle)}</h2>
      <div class="meta">عدد الكلمات: ${it.actualWords} كلمة · الفكرة المركزية والنتائج الرئيسية موثّقة من ${it.coverage.groundedPagesCount} صفحة</div>
      <p>${escapeHtml(it.abstractAr)}</p>
      <p><strong>الفكرة المركزية:</strong> ${escapeHtml(it.centralThesis)}</p>
      <p><strong>النتائج الرئيسية:</strong></p>
      <ul>${it.keyResults.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
      <p><strong>الكلمات المفتاحية:</strong> ${escapeHtml(it.keywordsAr.join(' · '))}</p>
      ${it.abstractEn ? `<div class="en-box"><strong>Abstract:</strong> ${escapeHtml(it.abstractEn)}</div>` : ''}
    </section>`
    )
    .join('')}
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chapter-abstracts-${Date.now()}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const generatedCount = useMemo(
    () => chapterDataList.filter((d) => Boolean(d.abstract)).length,
    [chapterDataList]
  );

  const currentAbstract = selectedData?.abstract || null;
  const activeLengthInfo = LENGTH_PRESETS.find((p) => p.id === lengthPreset) || LENGTH_PRESETS[1];

  return (
    <div className="space-y-6">
      {/* Header & Length Calibration Controls */}
      <section className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#1E3A8A]">
              <FileText className="w-5 h-5" />
              <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
                مساعد التلخيص التلقائي للفصول (Executive Abstract Generator)
              </h2>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed max-w-3xl">
              إنشاء ملخص تنفيذي محكّم لكل فصل بناءً على محتواه الفعلي المحرر في الصفحات، مع ضمان إبراز الفكرة المركزية والنتائج الرئيسية والمنهجية والتحكم الدقيق في طول الملخص.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {generatedCount > 0 && (
              <button
                type="button"
                onClick={handleExportAllAbstractsHtml}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير جميع الملخصات ({toArabicIndic(generatedCount)})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSummarizeAllDraftedChapters()}
              disabled={loadingChapterId !== null || draftedChapters.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {loadingChapterId !== null && batchStatus ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Layers className="w-4 h-4" />
              )}
              <span>
                {batchStatus ||
                  `تلخيص جميع الفصول المحررة (${toArabicIndic(draftedChapters.length)})`}
              </span>
            </button>
          </div>
        </div>

        {/* Length Control Strip */}
        <div className="bg-[#FBF9F5] border border-stone-200 rounded p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1C1917] ml-1">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>ضبط طول الملخص التنفيذي:</span>
              </span>

              <div className="flex flex-wrap items-center gap-1 bg-white border border-stone-200 rounded p-1">
                {LENGTH_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setLengthPreset(preset.id)}
                    className={`px-3 py-1.5 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                      lengthPreset === preset.id
                        ? 'bg-[#1E3A8A] text-white font-semibold'
                        : 'text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    <span>{preset.label}</span>
                    <span className="mx-1 opacity-80">·</span>
                    <span className="tabular-nums text-[11px] opacity-90">{preset.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeEnglish}
                onChange={(e) => setIncludeEnglish(e.target.checked)}
                className="rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
              />
              <span>إرفاق ترجمة أكاديمية بالإنجليزية (English Abstract)</span>
            </label>
          </div>

          {lengthPreset === 'custom' && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-stone-200/80">
              <label className="text-xs font-semibold text-stone-700 whitespace-nowrap">
                الحد المستهدف للكلمات:
              </label>
              <input
                type="range"
                min={60}
                max={450}
                step={10}
                value={customWordCount}
                onChange={(e) => setCustomWordCount(Number(e.target.value))}
                className="flex-1 accent-[#1E3A8A] cursor-pointer"
              />
              <span className="text-xs font-bold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                {toArabicIndic(customWordCount)} كلمة تقريباً
              </span>
            </div>
          )}

          <div className="text-xs text-stone-600 tabular-nums">
            المستهدف الحالي: <strong className="text-[#1C1917]">{activeLengthInfo.label}</strong> (
            {lengthPreset === 'custom'
              ? `${toArabicIndic(customWordCount)} كلمة`
              : activeLengthInfo.hint}
            ) · الفصول الملخّصة: <strong className="text-[#14532D]">{toArabicIndic(generatedCount)} / {toArabicIndic(chapterDataList.length)}</strong>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded text-xs text-red-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-start gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Main Split Workspace: Chapters List + Active Chapter Abstract */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Right Rail: Chapters Index */}
        <aside className="lg:col-span-4 bg-white border border-stone-200 rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-stone-200 pb-2.5">
            <h3 className="font-academic text-base font-bold text-[#1C1917]">
              فصول المخطوط ({toArabicIndic(chapterDataList.length)})
            </h3>
            <span className="text-[11px] text-stone-500 tabular-nums">
              محررة: {toArabicIndic(draftedChapters.length)}
            </span>
          </div>

          {chapterDataList.length === 0 ? (
            <p className="text-xs text-stone-500 py-6 text-center">
              لم تُنشأ فصول بعد لهذا المشروع.
            </p>
          ) : (
            <div className="space-y-2 max-h-[600px] overflow-y-auto pl-1">
              {chapterDataList.map((item) => {
                const isSelected = selectedData?.chapter.id === item.chapter.id;
                const isLoadingThis = loadingChapterId === item.chapter.id;

                return (
                  <button
                    key={item.chapter.id}
                    type="button"
                    onClick={() => setSelectedChapterId(item.chapter.id)}
                    className={`w-full text-right p-3 rounded border transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-[#1E3A8A]/[0.05] border-[#1E3A8A]'
                        : 'bg-[#FBF9F5] border-stone-200 hover:border-[#1E3A8A]/45'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#1C1917] leading-snug">
                        الفصل {toArabicIndic(item.chapter.orderIndex)}: {item.chapter.title}
                      </span>
                      {isLoadingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1E3A8A] shrink-0" />
                      ) : item.abstract ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] shrink-0" />
                      ) : null}
                    </div>

                    <div className="text-[11px] text-stone-600 tabular-nums">
                      <span>{toArabicIndic(item.pages.length)} صفحة</span>
                      <span className="mx-1.5 text-stone-400">·</span>
                      <span>{toArabicIndic(item.wordCount)} كلمة</span>
                      <span className="mx-1.5 text-stone-400">·</span>
                      <span
                        className={
                          item.pages.length === 0
                            ? 'text-stone-400'
                            : item.abstract
                              ? item.isStale
                                ? 'text-[#78350F] font-semibold'
                                : 'text-[#14532D] font-semibold'
                              : 'text-[#1E3A8A]'
                        }
                      >
                        {item.pages.length === 0
                          ? 'غير محرر بعد'
                          : item.abstract
                            ? item.isStale
                              ? 'تغيّر النص — يحتاج تحديث'
                              : `ملخّص (${toArabicIndic(item.abstract.actualWords)} كلمة)`
                            : 'بانتظار التلخيص'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Left Workspace: Active Chapter Executive Abstract Output */}
        <section className="lg:col-span-8 bg-white border border-stone-200 rounded-md p-6 space-y-5">
          {!selectedData ? (
            <div className="py-12 text-center text-sm text-stone-500">
              اختر فصلاً من القائمة لعرض أو إنشاء ملخصه التنفيذي.
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-4">
                <div className="space-y-1">
                  <div className="text-xs text-stone-500 tabular-nums">
                    الفصل {toArabicIndic(selectedData.chapter.orderIndex)} ·{' '}
                    {toArabicIndic(selectedData.pages.length)} صفحة محررة ·{' '}
                    {toArabicIndic(selectedData.wordCount)} كلمة في المتن
                  </div>
                  <h3 className="font-academic text-xl font-bold text-[#1C1917]">
                    {selectedData.chapter.title}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {selectedData.pages[0] && (
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToPage(selectedData.chapter.id, selectedData.pages[0].id)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>فتح الفصل بالمحرر</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleSummarizeSelected()}
                    disabled={loadingChapterId !== null || selectedData.pages.length === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {loadingChapterId === selectedData.chapter.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {currentAbstract
                        ? 'إعادة التلخيص بالطول المحدد'
                        : 'إنشاء الملخص التنفيذي للفصل'}
                    </span>
                  </button>
                </div>
              </div>

              {selectedData.pages.length === 0 ? (
                <div className="p-8 bg-[#FBF9F5] border border-stone-200 rounded text-center space-y-2">
                  <AlertCircle className="w-6 h-6 text-stone-400 mx-auto" />
                  <p className="text-sm font-semibold text-[#1C1917]">
                    لم يتم تحرير صفحات هذا الفصل بعد
                  </p>
                  <p className="text-xs text-stone-600">
                    يعتمد مساعد التلخيص التلقائي على قراءة المحتوى الفعلي لصفحات الفصل لضمان دقة الفكرة المركزية والنتائج. حرّر صفحة واحدة على الأقل ثم ابدأ التلخيص.
                  </p>
                </div>
              ) : !currentAbstract ? (
                <div className="p-8 bg-[#FBF9F5] border border-stone-200 rounded text-center space-y-3">
                  <FileText className="w-7 h-7 text-[#1E3A8A] mx-auto" />
                  <p className="text-sm font-semibold text-[#1C1917]">
                    الفصل جاهز للتلخيص ({toArabicIndic(selectedData.pages.length)} صفحة ·{' '}
                    {toArabicIndic(selectedData.wordCount)} كلمة)
                  </p>
                  <p className="text-xs text-stone-600 max-w-lg mx-auto leading-relaxed">
                    اختر ضابط الطول المناسب من الأعلى واضغط «إنشاء الملخص التنفيذي للفصل» لاستخراج الفكرة المركزية والنتائج الرئيسية وصياغة مستخلص محكّم.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Coverage & Word-Count Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FBF9F5] border border-stone-200 rounded px-4 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-[#14532D] font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {currentAbstract.coverage.coversCentralThesis
                          ? 'الفكرة المركزية مشمولة ✓'
                          : 'الفكرة المركزية'}
                      </span>
                      <span className="text-stone-400">·</span>
                      <span>
                        {currentAbstract.coverage.coversKeyResults
                          ? `النتائج الرئيسية (${toArabicIndic(currentAbstract.keyResults.length)}) مشمولة ✓`
                          : 'النتائج الرئيسية'}
                      </span>
                      <span className="text-stone-400">·</span>
                      <span>
                        {currentAbstract.coverage.coversMethodology
                          ? 'المنهجية موضحة ✓'
                          : 'المنهجية'}
                      </span>
                    </div>

                    <div className="text-stone-700 tabular-nums whitespace-nowrap">
                      الطول الفعلي:{' '}
                      <strong className="text-[#1E3A8A]">
                        {toArabicIndic(currentAbstract.actualWords)} كلمة
                      </strong>{' '}
                      <span className="text-stone-500">
                        (النطاق المستهدف: {toArabicIndic(currentAbstract.coverage.targetWordRange[0])}–
                        {toArabicIndic(currentAbstract.coverage.targetWordRange[1])})
                      </span>
                    </div>
                  </div>

                  {/* Arabic Executive Abstract Prose */}
                  <div className="bg-[#FBF9F5]/60 border border-stone-200 rounded p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#1E3A8A]">
                        الملخص التنفيذي (Executive Abstract)
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText('ar', currentAbstract.abstractAr)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] whitespace-nowrap cursor-pointer"
                        >
                          {copiedKey === 'ar' ? (
                            <Check className="w-3 h-3 text-[#14532D]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedKey === 'ar' ? 'تم النسخ' : 'نسخ الملخص'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void handleInsertToChapter(
                              selectedData.chapter.id,
                              currentAbstract
                            )
                          }
                          disabled={insertingChapterId === selectedData.chapter.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] rounded hover:bg-[#0f3f21] whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {insertingChapterId === selectedData.chapter.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <FilePlus2 className="w-3 h-3" />
                          )}
                          <span>إدراج في مفتتح الفصل</span>
                        </button>
                      </div>
                    </div>

                    <p className="font-academic text-[16px] leading-[1.9] text-[#1C1917] text-justify">
                      {currentAbstract.abstractAr}
                    </p>

                    <div className="text-xs text-stone-600 pt-2 border-t border-stone-200/80">
                      <strong className="text-[#1C1917]">الكلمات المفتاحية: </strong>
                      <span>{currentAbstract.keywordsAr.join(' · ')}</span>
                    </div>
                  </div>

                  {/* Analytical Breakdown Verification Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white border border-stone-200 rounded p-4 space-y-1.5">
                      <div className="text-xs font-bold text-[#1E3A8A]">
                        الفكرة المركزية المستخلصة
                      </div>
                      <p className="text-xs text-stone-700 leading-relaxed">
                        {currentAbstract.centralThesis}
                      </p>
                      <div className="pt-2 border-t border-stone-100">
                        <div className="text-[11px] font-bold text-[#78350F] mb-0.5">
                          الإطار المنهجي
                        </div>
                        <p className="text-xs text-stone-600 leading-relaxed">
                          {currentAbstract.methodologyNote}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-stone-200 rounded p-4 space-y-2">
                      <div className="text-xs font-bold text-[#14532D]">
                        النتائج الرئيسية المضمّنة في الملخص ({toArabicIndic(currentAbstract.keyResults.length)})
                      </div>
                      <ul className="space-y-1.5 text-xs text-stone-700 list-disc pr-4 leading-relaxed">
                        {currentAbstract.keyResults.map((kr, idx) => (
                          <li key={idx}>{kr}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Optional English Academic Abstract */}
                  {currentAbstract.abstractEn && (
                    <div className="bg-[#FBF9F5] border border-stone-200 rounded p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1E3A8A]">
                          English Academic Abstract
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText('en', currentAbstract.abstractEn || '')
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] whitespace-nowrap cursor-pointer"
                        >
                          {copiedKey === 'en' ? (
                            <Check className="w-3 h-3 text-[#14532D]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedKey === 'en' ? 'Copied' : 'Copy EN'}</span>
                        </button>
                      </div>
                      <p
                        dir="ltr"
                        className="text-sm text-stone-800 leading-relaxed font-serif text-left"
                      >
                        {currentAbstract.abstractEn}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
