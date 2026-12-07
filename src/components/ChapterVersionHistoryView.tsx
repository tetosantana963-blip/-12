import React, { useEffect, useMemo, useState } from 'react';
import {
  History,
  GitCompare,
  Sparkles,
  UserCheck,
  RotateCcw,
  BookmarkPlus,
  Trash2,
  Eye,
  Columns2,
  AlignJustify,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import type {
  AcademicProject,
  Chapter,
  ChapterVersion,
  ManuscriptPage,
  VersionEditOrigin,
} from '../types/academic';
import {
  buildChapterSnapshotText,
  computeAcademicTextDiff,
  countArabicWords,
} from '../lib/versionDiff';
import { toArabicIndic } from '../lib/citations';

interface ChapterVersionHistoryViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  versions: ChapterVersion[];
  displayPageNumById: Map<string, number>;
  initialChapterId?: string | null;
  onSaveManualCheckpoint: (chapter: Chapter, label?: string) => Promise<void>;
  onRestoreVersion: (chapter: Chapter, version: ChapterVersion) => Promise<void>;
  onDeleteVersion: (versionId: string) => Promise<void>;
  onJumpToChapterEditor: (chapterId: string) => void;
}

const ORIGIN_LABELS: Record<VersionEditOrigin, string> = {
  manual: 'تحرير يدوي / نقطة حفظ',
  ai_authoring: 'تأليف بالذكاء الاصطناعي',
  ai_rephrase: 'إعادة صياغة بالذكاء الاصطناعي',
  ai_correction: 'تصحيح لغوي بالذكاء الاصطناعي',
  ai_autoformat: 'تنسيق أكاديمي بالذكاء الاصطناعي',
  ai_rewrite: 'معالجة التداخل بالذكاء الاصطناعي',
  restore: 'استعادة نسخة سابقة',
};

function formatArabicDateTime(ts: unknown): string {
  try {
    let date: Date | null = null;
    if (ts instanceof Date) {
      date = ts;
    } else if (
      ts &&
      typeof ts === 'object' &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      date = (ts as { toDate: () => Date }).toDate();
    } else if (
      ts &&
      typeof ts === 'object' &&
      'seconds' in ts &&
      typeof (ts as { seconds: number }).seconds === 'number'
    ) {
      date = new Date((ts as { seconds: number }).seconds * 1000);
    } else if (typeof ts === 'string' || typeof ts === 'number') {
      date = new Date(ts);
    }
    if (!date || Number.isNaN(date.getTime())) return 'الآن';
    return new Intl.DateTimeFormat('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return 'الآن';
  }
}

export const ChapterVersionHistoryView: React.FC<ChapterVersionHistoryViewProps> = ({
  chapters,
  pages,
  versions,
  displayPageNumById,
  initialChapterId,
  onSaveManualCheckpoint,
  onRestoreVersion,
  onDeleteVersion,
  onJumpToChapterEditor,
}) => {
  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    if (initialChapterId && chapters.some((c) => c.id === initialChapterId)) {
      return initialChapterId;
    }
    return chapters[0]?.id || '';
  });

  useEffect(() => {
    if (chapters.length === 0) {
      setSelectedChapterId('');
      return;
    }
    if (!selectedChapterId || !chapters.some((c) => c.id === selectedChapterId)) {
      setSelectedChapterId(
        initialChapterId && chapters.some((c) => c.id === initialChapterId)
          ? initialChapterId
          : chapters[0].id
      );
    }
  }, [chapters, initialChapterId, selectedChapterId]);

  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === selectedChapterId) || chapters[0] || null,
    [chapters, selectedChapterId]
  );

  const chapterPages = useMemo(() => {
    if (!activeChapter) return [];
    return pages
      .filter((p) => p.chapterId === activeChapter.id)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }, [pages, activeChapter]);

  const liveSnapshotText = useMemo(() => {
    if (!activeChapter) return '';
    return buildChapterSnapshotText(activeChapter, chapterPages, displayPageNumById);
  }, [activeChapter, chapterPages, displayPageNumById]);

  const liveWordCount = useMemo(() => countArabicWords(liveSnapshotText), [liveSnapshotText]);

  const liveAvgScores = useMemo(() => {
    const ling = chapterPages
      .map((p) => p.linguisticScore)
      .filter((n): n is number => typeof n === 'number');
    const hum = chapterPages
      .map((p) => p.humanityScore)
      .filter((n): n is number => typeof n === 'number');
    return {
      linguistic:
        ling.length > 0 ? Math.round(ling.reduce((a, b) => a + b, 0) / ling.length) : undefined,
      humanity:
        hum.length > 0 ? Math.round(hum.reduce((a, b) => a + b, 0) / hum.length) : undefined,
    };
  }, [chapterPages]);

  const chapterVersions = useMemo(() => {
    if (!activeChapter) return [];
    return versions
      .filter((v) => v.chapterId === activeChapter.id)
      .sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
  }, [versions, activeChapter]);

  const [baseVersionId, setBaseVersionId] = useState<string>('');
  const [targetVersionId, setTargetVersionId] = useState<string>('__LIVE__');
  const [compareLayout, setCompareLayout] = useState<'unified' | 'split'>('unified');
  const [highlightAiOnly, setHighlightAiOnly] = useState(false);
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Sync default Base vs Target versions when chapterVersions change
  useEffect(() => {
    if (chapterVersions.length === 0) {
      setBaseVersionId('__LIVE__');
      setTargetVersionId('__LIVE__');
      return;
    }
    const validIds = new Set(chapterVersions.map((v) => v.id));
    if (!baseVersionId || (!validIds.has(baseVersionId) && baseVersionId !== '__LIVE__')) {
      // Choose second newest if comparing against newest, or oldest/newest depending on count
      const defaultBase =
        chapterVersions.length >= 2 ? chapterVersions[1].id : chapterVersions[0].id;
      setBaseVersionId(defaultBase);
    }
    if (targetVersionId !== '__LIVE__' && !validIds.has(targetVersionId)) {
      setTargetVersionId('__LIVE__');
    }
  }, [chapterVersions, baseVersionId, targetVersionId]);

  const resolvedBase = useMemo(() => {
    if (baseVersionId === '__LIVE__') {
      return {
        label: 'المسودة الحالية المباشرة',
        text: liveSnapshotText,
        wordCount: liveWordCount,
        isAiEdit: false,
        aiModifiedSegments: [] as string[],
        linguisticScore: liveAvgScores.linguistic,
        humanityScore: liveAvgScores.humanity,
      };
    }
    const found = chapterVersions.find((v) => v.id === baseVersionId) || chapterVersions[0];
    if (!found) {
      return {
        label: 'لا توجد نسخة',
        text: '',
        wordCount: 0,
        isAiEdit: false,
        aiModifiedSegments: [] as string[],
        linguisticScore: undefined,
        humanityScore: undefined,
      };
    }
    return {
      label: `النسخة ${toArabicIndic(found.versionNumber)} · ${found.label}`,
      text: found.snapshotText,
      wordCount: found.wordCount,
      isAiEdit: found.isAiEdit,
      aiModifiedSegments: found.aiModifiedSegments || [],
      linguisticScore: found.avgLinguisticScore,
      humanityScore: found.avgHumanityScore,
      version: found,
    };
  }, [baseVersionId, chapterVersions, liveSnapshotText, liveWordCount, liveAvgScores]);

  const resolvedTarget = useMemo(() => {
    if (targetVersionId === '__LIVE__') {
      // When comparing against live draft, borrow the most recent AI segment hints if latest saved version is AI-edited and close to live
      const newest = chapterVersions[0];
      const liveMatchesNewest = newest && newest.snapshotText.trim() === liveSnapshotText.trim();
      return {
        label: 'المسودة الحالية المباشرة',
        text: liveSnapshotText,
        wordCount: liveWordCount,
        isAiEdit: liveMatchesNewest ? newest.isAiEdit : false,
        aiModifiedSegments: liveMatchesNewest ? newest.aiModifiedSegments || [] : [],
        linguisticScore: liveAvgScores.linguistic,
        humanityScore: liveAvgScores.humanity,
      };
    }
    const found = chapterVersions.find((v) => v.id === targetVersionId) || chapterVersions[0];
    if (!found) {
      return {
        label: 'المسودة الحالية المباشرة',
        text: liveSnapshotText,
        wordCount: liveWordCount,
        isAiEdit: false,
        aiModifiedSegments: [] as string[],
        linguisticScore: liveAvgScores.linguistic,
        humanityScore: liveAvgScores.humanity,
      };
    }
    return {
      label: `النسخة ${toArabicIndic(found.versionNumber)} · ${found.label}`,
      text: found.snapshotText,
      wordCount: found.wordCount,
      isAiEdit: found.isAiEdit,
      aiModifiedSegments: found.aiModifiedSegments || [],
      linguisticScore: found.avgLinguisticScore,
      humanityScore: found.avgHumanityScore,
      version: found,
    };
  }, [targetVersionId, chapterVersions, liveSnapshotText, liveWordCount, liveAvgScores]);

  const diffResult = useMemo(
    () =>
      computeAcademicTextDiff(
        resolvedBase.text,
        resolvedTarget.text,
        resolvedTarget.aiModifiedSegments,
        resolvedTarget.isAiEdit
      ),
    [
      resolvedBase.text,
      resolvedTarget.text,
      resolvedTarget.aiModifiedSegments,
      resolvedTarget.isAiEdit,
    ]
  );

  const handleSaveCheckpoint = async () => {
    if (!activeChapter) return;
    setSavingCheckpoint(true);
    setStatusMessage(null);
    try {
      await onSaveManualCheckpoint(activeChapter, checkpointLabel.trim() || undefined);
      setCheckpointLabel('');
      setStatusMessage(
        `تم حفظ نسخة مرجعية جديدة للفصل «${activeChapter.title}» في سجل التغييرات.`
      );
    } finally {
      setSavingCheckpoint(false);
    }
  };

  const handleRestore = async (version: ChapterVersion) => {
    if (!activeChapter) return;
    setRestoringId(version.id);
    setStatusMessage(null);
    try {
      await onRestoreVersion(activeChapter, version);
      setStatusMessage(
        `تمت استعادة النسخة رقم ${toArabicIndic(version.versionNumber)} («${version.label}») إلى الفصل بنجاح مع حفظ نسخة احتياطية للحالة السابقة.`
      );
      setTargetVersionId('__LIVE__');
    } finally {
      setRestoringId(null);
    }
  };

  if (chapters.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-3">
        <History className="w-8 h-8 text-[#1E3A8A] mx-auto" />
        <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
          سجل التغييرات ومقارنة نسخ الفصول
        </h2>
        <p className="text-xs text-stone-600 max-w-md mx-auto leading-relaxed">
          أنشئ هيكل الفصول أولاً من محرر المخطوط لتبدأ بتتبع النسخ اليدوية وتعديلات الذكاء الاصطناعي لكل فصل.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Manual Snapshot Controls */}
      <div className="bg-white border border-stone-200 rounded-md p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-[#1E3A8A]" />
            <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
              سجل التغييرات وتطور الأسلوب الأكاديمي
            </h2>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">
            قارن النسخ المختلفة للفصل الواحد مع تمييز النصوص المعدّلة بالذكاء الاصطناعي بالألوان لمتابعة جودة الأسلوب والتحرير.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeChapter?.id || ''}
            onChange={(e) => setSelectedChapterId(e.target.value)}
            aria-label="اختيار الفصل لاستعراض سجل التغييرات"
            className="px-3 py-2 text-xs font-semibold text-[#1C1917] bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] max-w-[260px]"
          >
            {chapters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                الفصل {toArabicIndic(ch.orderIndex)}: {ch.title}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={checkpointLabel}
            onChange={(e) => setCheckpointLabel(e.target.value)}
            placeholder="تسمية النسخة (اختياري)..."
            className="px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] w-44"
          />

          <button
            type="button"
            onClick={() => void handleSaveCheckpoint()}
            disabled={savingCheckpoint || !activeChapter || chapterPages.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {savingCheckpoint ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <BookmarkPlus className="w-3.5 h-3.5" />
            )}
            <span>حفظ نسخة مرجعية الآن</span>
          </button>

          {activeChapter && (
            <button
              type="button"
              onClick={() => onJumpToChapterEditor(activeChapter.id)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>فتح في المحرر</span>
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] font-semibold hover:underline cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Timeline Column */}
        <aside className="lg:col-span-4 bg-white border border-stone-200 rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2.5">
            <h3 className="text-xs font-bold text-stone-900">الخط الزمني لنسخ الفصل</h3>
            <span className="text-[11px] text-stone-500 tabular-nums">
              {toArabicIndic(chapterVersions.length)} نسخة محفوظة
            </span>
          </div>

          {/* Live Current Draft Quick Item */}
          <div
            className={`p-3 rounded border space-y-1.5 ${
              targetVersionId === '__LIVE__'
                ? 'bg-[#FBF9F5] border-[#1E3A8A]'
                : 'bg-white border-stone-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1E3A8A]">المسودة الحالية المباشرة</span>
              <span className="text-[10.5px] font-semibold text-stone-600 tabular-nums">
                {toArabicIndic(liveWordCount)} كلمة
              </span>
            </div>
            <p className="text-[11px] text-stone-500">
              الحالة الحية للفصل ({toArabicIndic(chapterPages.length)} صفحة)
            </p>
            <div className="flex items-center gap-2 pt-0.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => setTargetVersionId('__LIVE__')}
                className={`font-semibold cursor-pointer ${
                  targetVersionId === '__LIVE__'
                    ? 'text-[#1E3A8A] underline'
                    : 'text-stone-600 hover:text-[#1E3A8A]'
                }`}
              >
                عرض كنسخة مقارنة (ب)
              </button>
            </div>
          </div>

          {chapterVersions.length === 0 ? (
            <div className="p-4 bg-[#FBF9F5] border border-stone-200 rounded text-xs text-stone-600 space-y-2 leading-relaxed">
              <p>
                لا توجد نسخ مسجلة لهذا الفصل بعد. تُحفظ النسخ تلقائياً عند استخدام مساعد الكتابة، التصحيح اللغوي، التنسيق التلقائي، أو التأليف الآلي.
              </p>
              <p>اضغط على «حفظ نسخة مرجعية الآن» أعلاه لتسجيل نقطة الأساس الحالية.</p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[620px] overflow-y-auto pl-0.5">
              {chapterVersions.map((ver) => {
                const isBase = baseVersionId === ver.id;
                const isTarget = targetVersionId === ver.id;
                return (
                  <div
                    key={ver.id}
                    className={`p-3 rounded border space-y-2 transition-colors ${
                      isBase || isTarget
                        ? 'bg-[#FBF9F5] border-[#1E3A8A]/70'
                        : 'bg-white border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-[#1C1917] tabular-nums">
                            النسخة {toArabicIndic(ver.versionNumber)}
                          </span>
                          <span className="text-stone-300" aria-hidden="true">·</span>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              ver.isAiEdit
                                ? 'bg-indigo-100 text-indigo-950 border border-indigo-200'
                                : 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                            }`}
                          >
                            {ver.isAiEdit ? (
                              <Sparkles className="w-2.5 h-2.5 shrink-0" />
                            ) : (
                              <UserCheck className="w-2.5 h-2.5 shrink-0" />
                            )}
                            <span>
                              {ver.isAiEdit ? 'ذكاء اصطناعي' : 'تحرير الباحث'}
                            </span>
                          </span>
                        </div>
                        <div className="text-[11.5px] font-semibold text-stone-800 truncate">
                          {ver.label}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void onDeleteVersion(ver.id)}
                        title="حذف هذه النسخة من السجل"
                        className="text-stone-300 hover:text-red-700 cursor-pointer shrink-0 p-0.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-[10.5px] text-stone-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                      <span>{ORIGIN_LABELS[ver.editOrigin]}</span>
                      <span>·</span>
                      <span>{formatArabicDateTime(ver.createdAt)}</span>
                      <span>·</span>
                      <span>{toArabicIndic(ver.wordCount)} كلمة</span>
                      {typeof ver.avgLinguisticScore === 'number' && (
                        <>
                          <span>·</span>
                          <span className="text-[#1E3A8A] font-semibold">
                            سلامة {toArabicIndic(Math.round(ver.avgLinguisticScore))}٪
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-100 text-[10.5px]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setBaseVersionId(ver.id)}
                          className={`font-semibold cursor-pointer ${
                            isBase
                              ? 'text-[#78350F] underline'
                              : 'text-stone-600 hover:text-[#78350F]'
                          }`}
                        >
                          {isBase ? 'الأصل (أ) ✓' : 'تعيين كأصل (أ)'}
                        </button>
                        <span className="text-stone-300" aria-hidden="true">|</span>
                        <button
                          type="button"
                          onClick={() => setTargetVersionId(ver.id)}
                          className={`font-semibold cursor-pointer ${
                            isTarget
                              ? 'text-[#1E3A8A] underline'
                              : 'text-stone-600 hover:text-[#1E3A8A]'
                          }`}
                        >
                          {isTarget ? 'الهدف (ب) ✓' : 'تعيين كهدف (ب)'}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleRestore(ver)}
                        disabled={restoringId === ver.id}
                        className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {restoringId === ver.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        <span>استعادة</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Diff Comparator & Style Evolution Metrics Column */}
        <section className="lg:col-span-8 bg-white border border-stone-200 rounded-md p-5 space-y-4">
          {/* Comparator Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[#78350F]">المرجع (أ):</span>
                <select
                  value={baseVersionId}
                  onChange={(e) => setBaseVersionId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] max-w-[210px]"
                >
                  {chapterVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      ن{toArabicIndic(v.versionNumber)}: {v.label}
                    </option>
                  ))}
                  <option value="__LIVE__">المسودة الحالية المباشرة</option>
                </select>
              </div>

              <GitCompare className="w-4 h-4 text-stone-400 shrink-0" />

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[#1E3A8A]">المقارنة (ب):</span>
                <select
                  value={targetVersionId}
                  onChange={(e) => setTargetVersionId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] max-w-[210px]"
                >
                  <option value="__LIVE__">المسودة الحالية المباشرة</option>
                  {chapterVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      ن{toArabicIndic(v.versionNumber)}: {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-950 bg-indigo-50 border border-indigo-200 rounded px-2.5 py-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={highlightAiOnly}
                  onChange={(e) => setHighlightAiOnly(e.target.checked)}
                  className="accent-indigo-700"
                />
                <span>تمييز تعديلات الذكاء الاصطناعي فقط</span>
              </label>

              <div className="inline-flex p-0.5 bg-[#EBE6DF]/70 rounded border border-stone-200">
                <button
                  type="button"
                  onClick={() => setCompareLayout('unified')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                    compareLayout === 'unified'
                      ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                      : 'text-stone-600'
                  }`}
                >
                  <AlignJustify className="w-3 h-3" />
                  <span>موحد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompareLayout('split')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                    compareLayout === 'split'
                      ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                      : 'text-stone-600'
                  }`}
                >
                  <Columns2 className="w-3 h-3" />
                  <span>جنباً إلى جنب</span>
                </button>
              </div>
            </div>
          </div>

          {/* Color Key Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] bg-[#FBF9F5] border border-stone-200 rounded px-3.5 py-2">
            <span className="font-bold text-stone-700">دليل الألوان:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-xs bg-indigo-100 border-b-2 border-indigo-500 inline-block" />
              <span className="font-semibold text-indigo-950">
                نص معدّل أو مولّد بالذكاء الاصطناعي
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-xs bg-emerald-100 border-b-2 border-emerald-600 inline-block" />
              <span className="font-semibold text-emerald-950">إضافة يدوية للباحث</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded-xs bg-red-100 border border-red-300 inline-block" />
              <span className="font-semibold text-red-900">نص محذوف أو مستبدل</span>
            </span>
          </div>

          {/* Style Evolution & Quantitative Delta Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-0.5">
              <div className="text-[10.5px] text-stone-500">تغيّر حجم الفصل</div>
              <div className="font-bold text-[#1C1917] tabular-nums">
                {diffResult.stats.wordDelta > 0
                  ? `+${toArabicIndic(diffResult.stats.wordDelta)}`
                  : diffResult.stats.wordDelta < 0
                    ? `-${toArabicIndic(Math.abs(diffResult.stats.wordDelta))}`
                    : '٠'}{' '}
                كلمة
              </div>
            </div>

            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded space-y-0.5">
              <div className="text-[10.5px] text-indigo-900">تعديل الذكاء الاصطناعي</div>
              <div className="font-bold text-indigo-950 tabular-nums">
                {toArabicIndic(diffResult.stats.aiAddedWords)} كلمة ({toArabicIndic(diffResult.stats.aiContributionPct)}٪)
              </div>
            </div>

            <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded space-y-0.5">
              <div className="text-[10.5px] text-emerald-900">تحرير الباحث اليدوي</div>
              <div className="font-bold text-emerald-950 tabular-nums">
                {toArabicIndic(diffResult.stats.manualAddedWords)} كلمة
              </div>
            </div>

            <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-0.5">
              <div className="text-[10.5px] text-stone-500">تطور السلامة اللغوية</div>
              <div className="font-bold text-[#1E3A8A] tabular-nums">
                {typeof resolvedBase.linguisticScore === 'number' &&
                typeof resolvedTarget.linguisticScore === 'number'
                  ? `${toArabicIndic(resolvedBase.linguisticScore)}٪ ← ${toArabicIndic(
                      resolvedTarget.linguisticScore
                    )}٪`
                  : typeof resolvedTarget.linguisticScore === 'number'
                    ? `${toArabicIndic(resolvedTarget.linguisticScore)}٪`
                    : `${toArabicIndic(diffResult.stats.removedWords)} محذوف`}
              </div>
            </div>
          </div>

          {/* Diff Rendering Surface */}
          {!resolvedBase.text && !resolvedTarget.text ? (
            <div className="py-12 text-center text-xs text-stone-500 border border-dashed border-stone-200 rounded">
              لا يوجد نص في هذا الفصل للمقارنة بعد.
            </div>
          ) : compareLayout === 'unified' ? (
            <div className="p-5 bg-[#FBF9F5]/70 border border-stone-200 rounded min-h-[380px] max-h-[640px] overflow-y-auto">
              <div
                dir="rtl"
                className="font-academic text-[16.5px] leading-[1.95] text-[#1C1917] text-justify whitespace-pre-wrap"
              >
                {diffResult.segments.map((seg, idx) => {
                  if (seg.kind === 'unchanged') {
                    return <span key={idx}>{seg.text}</span>;
                  }
                  if (seg.kind === 'added_ai') {
                    return (
                      <mark
                        key={idx}
                        title="نص تم تعديله أو توليده بواسطة الذكاء الاصطناعي"
                        className="bg-indigo-100/95 text-indigo-950 border-b-2 border-indigo-500 px-0.5 rounded-xs"
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  if (seg.kind === 'added_manual') {
                    return (
                      <span
                        key={idx}
                        title="إضافة أو تحرير يدوي للباحث"
                        className={
                          highlightAiOnly
                            ? 'text-stone-700'
                            : 'bg-emerald-100/85 text-emerald-950 border-b-2 border-emerald-600 px-0.5 rounded-xs'
                        }
                      >
                        {seg.text}
                      </span>
                    );
                  }
                  // removed
                  return (
                    <span
                      key={idx}
                      title="نص محذوف أو مستبدل من النسخة السابقة"
                      className={
                        highlightAiOnly
                          ? 'hidden'
                          : 'bg-red-50 text-red-900 line-through decoration-red-600/80 px-0.5 rounded-xs mx-0.5'
                      }
                    >
                      {seg.text}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Baseline Version A Column */}
              <div className="border border-stone-200 rounded bg-[#FBF9F5]/60 flex flex-col">
                <div className="px-3.5 py-2 border-b border-stone-200 bg-white flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#78350F] truncate">
                    أ: {resolvedBase.label}
                  </span>
                  <span className="text-stone-500 tabular-nums shrink-0">
                    {toArabicIndic(resolvedBase.wordCount)} كلمة
                  </span>
                </div>
                <div
                  dir="rtl"
                  className="p-4 font-academic text-[15.5px] leading-[1.9] text-[#1C1917] text-justify whitespace-pre-wrap max-h-[580px] overflow-y-auto"
                >
                  {diffResult.segments.map((seg, idx) => {
                    if (seg.kind === 'added_ai' || seg.kind === 'added_manual') return null;
                    if (seg.kind === 'removed') {
                      return (
                        <span
                          key={idx}
                          className="bg-red-100/90 text-red-950 line-through px-0.5 rounded-xs"
                        >
                          {seg.text}
                        </span>
                      );
                    }
                    return <span key={idx}>{seg.text}</span>;
                  })}
                </div>
              </div>

              {/* Target Version B Column */}
              <div className="border border-[#1E3A8A]/40 rounded bg-white flex flex-col">
                <div className="px-3.5 py-2 border-b border-stone-200 bg-[#FBF9F5] flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#1E3A8A] truncate">
                    ب: {resolvedTarget.label}
                  </span>
                  <span className="text-stone-500 tabular-nums shrink-0">
                    {toArabicIndic(resolvedTarget.wordCount)} كلمة
                  </span>
                </div>
                <div
                  dir="rtl"
                  className="p-4 font-academic text-[15.5px] leading-[1.9] text-[#1C1917] text-justify whitespace-pre-wrap max-h-[580px] overflow-y-auto"
                >
                  {diffResult.segments.map((seg, idx) => {
                    if (seg.kind === 'removed') return null;
                    if (seg.kind === 'added_ai') {
                      return (
                        <mark
                          key={idx}
                          title="تعديل بالذكاء الاصطناعي"
                          className="bg-indigo-100/95 text-indigo-950 border-b-2 border-indigo-500 px-0.5 rounded-xs"
                        >
                          {seg.text}
                        </mark>
                      );
                    }
                    if (seg.kind === 'added_manual') {
                      return (
                        <span
                          key={idx}
                          title="إضافة يدوية"
                          className={
                            highlightAiOnly
                              ? ''
                              : 'bg-emerald-100/85 text-emerald-950 border-b-2 border-emerald-600 px-0.5 rounded-xs'
                          }
                        >
                          {seg.text}
                        </span>
                      );
                    }
                    return <span key={idx}>{seg.text}</span>;
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Footer Quick Restore when inspecting a historical target */}
          {'version' in resolvedTarget && resolvedTarget.version && (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-stone-100 text-xs">
              <span className="text-stone-600">
                تستعرض حالياً نسخة محفوظة ({resolvedTarget.label})
              </span>
              <button
                type="button"
                onClick={() =>
                  resolvedTarget.version && void handleRestore(resolvedTarget.version)
                }
                disabled={restoringId === resolvedTarget.version.id}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
              >
                {restoringId === resolvedTarget.version.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>استعادة هذه النسخة إلى الفصل</span>
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
