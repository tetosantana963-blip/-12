import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Edit3,
  FileDown,
  FileText,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AcademicGlossaryEntry,
  AcademicGlossaryExtractionResult,
  AcademicProject,
  AcademicSource,
  Chapter,
  GlossarySortMode,
  ManuscriptPage,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface GlossaryExtractorViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  entries: AcademicGlossaryEntry[];
  onUpdateEntries: (nextEntries: AcademicGlossaryEntry[]) => void;
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onExportWithGlossary: () => void;
}

function computeAlphabetLetter(termAr: string, termEn?: string): string {
  const cleanAr = (termAr || '').replace(/^(ال)/, '').trim();
  const firstAr = cleanAr.charAt(0);
  if (/[\u0600-\u06FF]/.test(firstAr)) {
    if (firstAr === 'أ' || firstAr === 'إ' || firstAr === 'آ') return 'أ';
    return firstAr;
  }
  const cleanEn = (termEn || termAr || '').trim();
  const firstEn = cleanEn.charAt(0).toUpperCase();
  if (/[A-Z]/.test(firstEn)) return firstEn;
  return 'أ';
}

function sortEntriesByMode(
  entries: AcademicGlossaryEntry[],
  sortMode: GlossarySortMode
): AcademicGlossaryEntry[] {
  return [...entries].sort((a, b) => {
    const aIsEn = !/[\u0600-\u06FF]/.test(a.termAr) && Boolean(a.termEn || a.termAr);
    const bIsEn = !/[\u0600-\u06FF]/.test(b.termAr) && Boolean(b.termEn || b.termAr);
    if (sortMode === 'arabic_first' && aIsEn !== bIsEn) return aIsEn ? 1 : -1;
    if (sortMode === 'english_first' && aIsEn !== bIsEn) return aIsEn ? -1 : 1;
    const keyA = sortMode === 'english_first' ? a.termEn || a.termAr : a.termAr;
    const keyB = sortMode === 'english_first' ? b.termEn || b.termAr : b.termAr;
    return keyA.localeCompare(keyB, sortMode === 'english_first' ? 'en' : 'ar', {
      sensitivity: 'base',
    });
  });
}

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const GlossaryExtractorView: React.FC<GlossaryExtractorViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  entries,
  onUpdateEntries,
  displayPageNumById,
  onJumpToPage,
  onExportWithGlossary,
}) => {
  const [sortMode, setSortMode] = useState<GlossarySortMode>('arabic_first');
  const [selectedLetter, setSelectedLetter] = useState<string>('ALL');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'contextual'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraftDef, setEditDraftDef] = useState('');
  const [editDraftSourceId, setEditDraftSourceId] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTermAr, setNewTermAr] = useState('');
  const [newTermEn, setNewTermEn] = useState('');
  const [newCategory, setNewCategory] = useState<AcademicGlossaryEntry['category']>('مفهوم نظري');
  const [newDef, setNewDef] = useState('');
  const [newSourceId, setNewSourceId] = useState('');

  const chapterMap = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);
  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  const sortedEntries = useMemo(() => sortEntriesByMode(entries, sortMode), [entries, sortMode]);

  const availableLetters = useMemo(() => {
    const set = new Set<string>();
    sortedEntries.forEach((e) => {
      if (e.alphabetLetter) set.add(e.alphabetLetter);
    });
    return Array.from(set);
  }, [sortedEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedEntries.filter((entry) => {
      if (selectedLetter !== 'ALL' && entry.alphabetLetter !== selectedLetter) return false;
      if (verificationFilter === 'verified' && !entry.isVerifiedSourceBacked) return false;
      if (verificationFilter === 'contextual' && entry.isVerifiedSourceBacked) return false;
      if (!q) return true;
      return (
        entry.termAr.toLowerCase().includes(q) ||
        (entry.termEn || '').toLowerCase().includes(q) ||
        entry.definition.toLowerCase().includes(q) ||
        entry.sourceCitation.toLowerCase().includes(q)
      );
    });
  }, [sortedEntries, selectedLetter, verificationFilter, searchQuery]);

  const pageByDisplayNumber = useMemo(() => {
    const map = new Map<number, ManuscriptPage>();
    pages.forEach((p) => {
      const d = displayPageNumById.get(p.id) ?? p.pageNumber;
      map.set(d, p);
      if (!map.has(p.pageNumber)) map.set(p.pageNumber, p);
    });
    return map;
  }, [pages, displayPageNumById]);

  const sourceBackedCount = useMemo(
    () => entries.filter((e) => e.isVerifiedSourceBacked).length,
    [entries]
  );

  const handleExtractGlossary = async () => {
    if (pages.length === 0) {
      setError('لا توجد صفحات مؤلفة في المخطوط لاستخلاص المصطلحات منها بعد.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<AcademicGlossaryExtractionResult>(
        '/api/manuscript/glossary-extractor',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: project.id,
            projectTitle: project.title,
            field: project.field,
            citationStyle: project.citationStyle,
            sortMode,
            maxTerms: 28,
            pages: pages.map((p) => ({
              pageId: p.id,
              pageNumber: displayPageNumById.get(p.id) ?? p.pageNumber,
              chapterTitle: chapterMap.get(p.chapterId)?.title || '',
              sectionTitle: p.sectionTitle,
              content: p.content,
              linkedSourceIds: Array.from(
                new Set(
                  (p.footnotes || [])
                    .map((f) => f.sourceId)
                    .filter((id): id is string => Boolean(id))
                )
              ),
              footnotes: (p.footnotes || []).map((f) => ({
                sourceId: f.sourceId,
                text: f.text,
              })),
            })),
            sources: sources.map((s) => ({
              id: s.id,
              title: s.title,
              authors: s.authors,
              year: s.year,
              publisherOrJournal: s.publisherOrJournal,
              analyticalSummary: s.analyticalSummary,
              extractedExcerpt: s.extractedExcerpt,
            })),
          }),
        }
      );
      onUpdateEntries(sortEntriesByMode(data.entries || [], sortMode));
      setSelectedLetter('ALL');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر مسح المخطوط واستخراج فهرس المصطلحات.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSaveEdit = (id: string) => {
    const matchedSource = editDraftSourceId ? sourceMap.get(editDraftSourceId) : undefined;
    const next = entries.map((item) => {
      if (item.id !== id) return item;
      return {
        ...item,
        definition: editDraftDef.trim() || item.definition,
        sourceId: matchedSource ? matchedSource.id : undefined,
        sourceCitation: matchedSource
          ? `${matchedSource.authors || 'مؤلف البحث'} (${matchedSource.year || 'د.ت'}). ${matchedSource.title}.`
          : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
        isVerifiedSourceBacked: Boolean(matchedSource),
      };
    });
    onUpdateEntries(sortEntriesByMode(next, sortMode));
    setEditingId(null);
  };

  const handleAddManualTerm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTermAr.trim() || !newDef.trim()) return;
    const matchedSource = newSourceId ? sourceMap.get(newSourceId) : undefined;
    const newEntry: AcademicGlossaryEntry = {
      id: `gloss-manual-${Date.now().toString(36)}`,
      termAr: newTermAr.trim(),
      ...(newTermEn.trim() ? { termEn: newTermEn.trim() } : {}),
      alphabetLetter: computeAlphabetLetter(newTermAr.trim(), newTermEn.trim()),
      category: newCategory,
      definition: newDef.trim(),
      ...(matchedSource ? { sourceId: matchedSource.id } : {}),
      sourceCitation: matchedSource
        ? `${matchedSource.authors || 'مؤلف البحث'} (${matchedSource.year || 'د.ت'}). ${matchedSource.title}.`
        : 'تعريف مستخلص من سياق المخطوط دون مصدر مربوط',
      isVerifiedSourceBacked: Boolean(matchedSource),
      occurrencePages: [1],
      chapterTitles: [],
    };
    onUpdateEntries(sortEntriesByMode([...entries, newEntry], sortMode));
    setNewTermAr('');
    setNewTermEn('');
    setNewDef('');
    setNewSourceId('');
    setShowAddForm(false);
  };

  const handleDeleteEntry = (id: string) => {
    onUpdateEntries(entries.filter((e) => e.id !== id));
  };

  const handleDownloadStandaloneDoc = () => {
    if (sortedEntries.length === 0) return;
    let currentLetter = '';
    const body = sortedEntries
      .map((entry) => {
        const letterHeader =
          entry.alphabetLetter && entry.alphabetLetter !== currentLetter
            ? `<h2>حرف (${escapeHtml(entry.alphabetLetter)})</h2>`
            : '';
        if (entry.alphabetLetter) currentLetter = entry.alphabetLetter;
        const pagesList = entry.occurrencePages.map((p) => toArabicIndic(p)).join('، ');
        return `${letterHeader}
          <div class="term-row">
            <p class="term-head"><strong>${escapeHtml(entry.termAr)}</strong>${entry.termEn ? ` <span dir="ltr">(${escapeHtml(entry.termEn)})</span>` : ''} — [${escapeHtml(entry.category)}]</p>
            <p>${escapeHtml(entry.definition)}</p>
            <p class="term-src">${entry.isVerifiedSourceBacked ? 'المرجع: ' : 'السياق: '}${escapeHtml(entry.sourceCitation)}${pagesList ? ` · مواضع الورود: ص ${escapeHtml(pagesList)}` : ''}</p>
          </div>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>فهرس المصطلحات الأكاديمية - ${escapeHtml(project.title)}</title>
<style>
  body { font-family: 'Traditional Arabic', Arial, sans-serif; direction: rtl; line-height: 1.7; color: #1c1917; margin: 28px 36px; }
  h1 { color: #1e3a8a; border-bottom: 2px solid #78350f; padding-bottom: 8px; }
  h2 { color: #78350f; margin-top: 18px; border-bottom: 1px solid #e7e5e4; padding-bottom: 4px; }
  .term-row { margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #f5f5f4; }
  .term-head { color: #1e3a8a; margin-bottom: 4px; }
  .term-src { font-size: 11pt; color: #57534e; }
</style>
</head>
<body>
  <h1>ملحق: فهرس المصطلحات الأكاديمية (${toArabicIndic(sortedEntries.length)})</h1>
  <p><strong>البحث:</strong> ${escapeHtml(project.title)} — ${escapeHtml(project.authorName)}</p>
  ${body}
</body>
</html>`;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `فهرس_المصطلحات_${project.title.replace(/[^\u0600-\u06FF\w-]+/g, '_')}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Scanner Controls */}
      <div className="bg-white border border-stone-200 rounded-md p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#78350F]">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>التحليل المعجمي الموثّق وملحق التصدير التلقائي</span>
            </div>
            <h2 className="text-xl font-bold text-[#1C1917] font-serif">
              مستخرج المصطلحات الأكاديمية وفهرس المفاهيم (Auto-Glossary)
            </h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              يمسح كامل صفحات الفصول ويولّد فهرس مصطلحات مرتباً أبجدياً بتعريفات مستمدة حصراً من
              المراجع الموثقة في مكتبة المشروع دون اختلاق، مع إمكانية إدراجه تلقائياً كملحق علمي
              عند التصدير إلى Word وPDF وLaTeX.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExtractGlossary}
              disabled={loading || pages.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? 'جارٍ مسح المخطوط والمراجع...'
                  : entries.length > 0
                    ? 'إعادة مسح وتحديث الفهرس'
                    : 'مسح المخطوط وتوليد الفهرس'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#1C1917] bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مصطلح</span>
            </button>

            {sortedEntries.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadStandaloneDoc}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-4 h-4" />
                  <span>تنزيل الفهرس (.doc)</span>
                </button>
                <button
                  type="button"
                  onClick={onExportWithGlossary}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-4 h-4" />
                  <span>تصدير البحث مع ملحق المصطلحات</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary Stats & Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs">
          <div className="md:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في المصطلح العربي أو الإنجليزي أو التعريف..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          <div className="md:col-span-4 flex items-center gap-2">
            <span className="text-[11px] font-semibold text-stone-600 whitespace-nowrap">
              الترتيب الأبجدي:
            </span>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as GlossarySortMode)}
              className="flex-1 px-2.5 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            >
              <option value="arabic_first">العربية أولاً (أ - ي) ثم اللاتينية</option>
              <option value="english_first">المصطلحات الإنجليزية أولاً (A - Z)</option>
              <option value="unified_alphabetical">ترتيب معجمي موحّد</option>
            </select>
          </div>

          <div className="md:col-span-4 flex items-center justify-between md:justify-end gap-3 text-[11px] text-stone-600 tabular-nums">
            <span>
              إجمالي المصطلحات: <strong className="text-[#1E3A8A]">{toArabicIndic(entries.length)}</strong>
            </span>
            <span>·</span>
            <span>
              مسندة لمرجع: <strong className="text-emerald-800">{toArabicIndic(sourceBackedCount)}</strong>
            </span>
            <select
              value={verificationFilter}
              onChange={(e) =>
                setVerificationFilter(e.target.value as 'all' | 'verified' | 'contextual')
              }
              className="px-2 py-1.5 text-[11px] bg-[#FBF9F5] border border-stone-300 rounded"
            >
              <option value="all">جميع المصطلحات</option>
              <option value="verified">المسنَدة لمصدر موثق فقط</option>
              <option value="contextual">السياقية فقط</option>
            </select>
          </div>
        </div>

        {/* Alphabet Quick Jump Bar */}
        {availableLetters.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-100">
            <button
              type="button"
              onClick={() => setSelectedLetter('ALL')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                selectedLetter === 'ALL'
                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                  : 'bg-[#FBF9F5] text-stone-700 border-stone-200 hover:border-stone-400'
              }`}
            >
              الكل ({toArabicIndic(sortedEntries.length)})
            </button>
            {availableLetters.map((letter) => (
              <button
                key={letter}
                type="button"
                onClick={() => setSelectedLetter(letter)}
                className={`px-2.5 py-1 text-[11px] font-bold rounded border transition-colors cursor-pointer ${
                  selectedLetter === letter
                    ? 'bg-[#78350F] text-white border-[#78350F]'
                    : 'bg-[#FBF9F5] text-stone-800 border-stone-200 hover:border-stone-400'
                }`}
              >
                {letter}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Add Term Inline Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualTerm}
          className="bg-white border border-stone-300 rounded-md p-5 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h3 className="text-xs font-bold text-[#1E3A8A]">إضافة مصطلح علمي يدوياً للفهرس</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-stone-500 hover:text-stone-900 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newTermAr}
              onChange={(e) => setNewTermAr(e.target.value)}
              placeholder="المصطلح بالعربية (إلزامي)"
              className="px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded"
            />
            <input
              type="text"
              dir="ltr"
              value={newTermEn}
              onChange={(e) => setNewTermEn(e.target.value)}
              placeholder="English Term (optional)"
              className="px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded text-left"
            />
            <select
              value={newCategory}
              onChange={(e) =>
                setNewCategory(e.target.value as AcademicGlossaryEntry['category'])
              }
              className="px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded"
            >
              <option value="مفهوم نظري">مفهوم نظري</option>
              <option value="مصطلح منهجي">مصطلح منهجي</option>
              <option value="إجراء تطبيقي">إجراء تطبيقي</option>
              <option value="مصطلح تخصصي">مصطلح تخصصي</option>
            </select>
          </div>
          <textarea
            required
            value={newDef}
            onChange={(e) => setNewDef(e.target.value)}
            rows={2}
            placeholder="التعريف الأكاديمي الإجرائي للمصطلح..."
            className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={newSourceId}
              onChange={(e) => setNewSourceId(e.target.value)}
              className="flex-1 min-w-[240px] px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded"
            >
              <option value="">— ربط بمرجع موثق من خزانة المشروع (اختياري) —</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.authors} ({s.year}) — {s.title}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>حفظ في الفهرس</span>
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-md p-3.5 flex items-center gap-2 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {entries.length === 0 && !loading ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-[#1E3A8A] mx-auto" />
          <h3 className="text-sm font-bold text-[#1C1917]">فهرس المصطلحات فارغ حالياً</h3>
          <p className="text-xs text-stone-600 max-w-lg mx-auto leading-relaxed">
            اضغط «مسح المخطوط وتوليد الفهرس» لمسح جميع الفصول والصفحات ({toArabicIndic(pages.length)}{' '}
            صفحة) واستخراج المصطلحات العلمية مرتبةً أبجدياً مع توثيقها من مراجع البحث.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredEntries.map((entry) => {
            const isEditing = editingId === entry.id;
            return (
              <div
                key={entry.id}
                className="bg-white border border-stone-200 rounded-md p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-xs font-bold text-[#78350F] tabular-nums">
                        [{entry.alphabetLetter}]
                      </span>
                      <h3 className="text-sm font-bold text-[#1E3A8A]">{entry.termAr}</h3>
                      {entry.termEn && (
                        <span
                          dir="ltr"
                          className="text-xs font-semibold text-stone-500 font-serif"
                        >
                          ({entry.termEn})
                        </span>
                      )}
                      <span className="text-[11px] font-medium text-stone-500">
                        · {entry.category}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {entry.isVerifiedSourceBacked ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>موثّق من مرجع المشروع</span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-[#78350F]">
                        تعريف سياقي من المتن
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) {
                          setEditingId(null);
                        } else {
                          setEditingId(entry.id);
                          setEditDraftDef(entry.definition);
                          setEditDraftSourceId(entry.sourceId || '');
                        }
                      }}
                      title="تحرير التعريف أو ربط المرجع"
                      className="p-1 text-stone-500 hover:text-[#1E3A8A] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEntry(entry.id)}
                      title="حذف المصطلح"
                      className="p-1 text-stone-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2 bg-[#FBF9F5] border border-stone-200 rounded p-3">
                    <textarea
                      value={editDraftDef}
                      onChange={(e) => setEditDraftDef(e.target.value)}
                      rows={2}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={editDraftSourceId}
                        onChange={(e) => setEditDraftSourceId(e.target.value)}
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded"
                      >
                        <option value="">تعريف سياقي دون مصدر مربوط</option>
                        {sources.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.authors} ({s.year}) — {s.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(entry.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] cursor-pointer"
                      >
                        حفظ التعديل
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#1C1917] leading-relaxed">{entry.definition}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 text-[11px] text-stone-600">
                  <div>
                    <strong className="text-stone-800">
                      {entry.isVerifiedSourceBacked ? 'المرجع الموثّق: ' : 'الاستخلاص: '}
                    </strong>
                    <span>{entry.sourceCitation}</span>
                  </div>

                  {entry.occurrencePages.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span className="text-stone-500">مواضع الورود:</span>
                      {entry.occurrencePages.slice(0, 6).map((pNo) => {
                        const pgObj = pageByDisplayNumber.get(pNo);
                        return (
                          <button
                            key={pNo}
                            type="button"
                            onClick={() => {
                              if (pgObj) onJumpToPage(pgObj.chapterId, pgObj.id);
                            }}
                            disabled={!pgObj}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 bg-[#FBF9F5] border border-stone-200 rounded text-[10.5px] font-semibold text-[#1E3A8A] hover:border-[#1E3A8A] cursor-pointer disabled:opacity-50"
                          >
                            <span>ص {toArabicIndic(pNo)}</span>
                            {pgObj && <ArrowUpLeft className="w-2.5 h-2.5" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
