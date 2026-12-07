import React, { useMemo, useRef, useState } from 'react';
import {
  FileUp,
  Trash2,
  Copy,
  Check,
  Quote,
  BookOpen,
  ExternalLink,
  AlertCircle,
  Loader2,
  Search,
  FileText,
  Scale,
  Sparkles,
  GraduationCap,
  MapPin,
  Link2,
  Library,
} from 'lucide-react';
import { ZoteroImportModal } from './ZoteroImportModal';
import { MendeleyImportModal } from './MendeleyImportModal';
import type { AcademicProject, AcademicSource, ManuscriptPage, SourceLanguage } from '../types/academic';
import { addSourceToProject, deleteSource } from '../lib/firestoreService';
import {
  computeArabicDiversityStats,
  computeSourceBalance,
  detectSourceLanguage,
  formatSourceCitation,
  getCitationStyleShortLabel,
  getSourcePageLocations,
  isEgyptianScholarSource,
  MAX_CITATIONS_PER_SOURCE,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
} from '../lib/citations';
import { fetchApiJson } from '../lib/apiClient';

interface SourceLibraryProps {
  uid: string;
  activeProject: AcademicProject | null;
  sources: AcademicSource[];
  pages: ManuscriptPage[];
  onInsertFootnote: (source: AcademicSource, quoteText?: string, locationOrPage?: string) => void;
  onOpenQualitativeLinker?: () => void;
}

export const SourceLibrary: React.FC<SourceLibraryProps> = ({
  uid,
  activeProject,
  sources,
  pages,
  onInsertFootnote,
  onOpenQualitativeLinker,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [expandNotice, setExpandNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filterOrigin, setFilterOrigin] = useState<'all' | AcademicSource['originType']>('all');
  const [filterLang, setFilterLang] = useState<'all' | SourceLanguage>('all');
  const [egyptianOnlyFilter, setEgyptianOnlyFilter] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [showZoteroModal, setShowZoteroModal] = useState(false);
  const [showMendeleyModal, setShowMendeleyModal] = useState(false);

  const balance = useMemo(() => computeSourceBalance(sources), [sources]);
  const diversity = useMemo(() => computeArabicDiversityStats(sources), [sources]);
  const sourcePageLocations = useMemo(() => getSourcePageLocations(pages, sources), [pages, sources]);

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (!activeProject) {
      setError('يرجى تحديد أو إنشاء مشروع في استوديو التأليف قبل رفع المراجع.');
      return;
    }

    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);
        const data = await fetchApiJson<{
          fileName?: string;
          title?: string;
          authors?: string;
          publicationPlace?: string;
          year?: string;
          publisherOrJournal?: string;
          language?: SourceLanguage;
          analyticalSummary?: string;
          extractedExcerpt?: string;
          keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
        }>('/api/sources/upload', {
          method: 'POST',
          body: formData,
        });
        const id = await addSourceToProject(uid, activeProject.id, {
          originType: 'uploaded_file',
          databaseProvider: 'ملف مرجعي مرفوع',
          fileName: data.fileName || file.name,
          title: data.title || file.name,
          authors: data.authors || 'مؤلف الوثيقة',
          publicationPlace: data.publicationPlace || '',
          year: data.year || '',
          publisherOrJournal: data.publisherOrJournal || 'مصدر أولي مرفوع',
          language: data.language,
          analyticalSummary: data.analyticalSummary || '',
          keyQuotes: data.keyQuotes || [],
          extractedExcerpt: data.extractedExcerpt || '',
          credibilityLevel: 'uploaded_primary',
        });
        setSelectedSourceId(id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل رفع وتحليل الملف.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExpandBalancedSources = async () => {
    if (!activeProject) {
      setError('يرجى تحديد أو إنشاء مشروع في استوديو التأليف قبل توسيع قاعدة المراجع.');
      return;
    }

    setExpanding(true);
    setError(null);
    setExpandNotice(null);
    try {
      const neededArabic = Math.max(2, balance.neededArabicToBalance || 3);
      const neededForeign = Math.max(1, balance.neededForeignToBalance || 2);

      const data = await fetchApiJson<{
        sources?: Array<{
          title: string;
          authors: string;
          publicationPlace?: string;
          publisherOrJournal?: string;
          year?: string;
          databaseProvider?: string;
          doiOrUrl?: string;
          language?: SourceLanguage;
          analyticalSummary?: string;
        }>;
      }>('/api/sources/expand-balanced', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: activeProject.title,
          field: activeProject.field,
          existingTitles: sources.map((s) => s.title),
          neededArabic,
          neededForeign,
          egyptianProfessorsOnly: egyptianOnlyFilter,
        }),
      });

      const existingSet = new Set(sources.map((s) => s.title.trim().toLowerCase()));
      let addedAr = 0;
      let addedForeign = 0;

      for (const item of data.sources || []) {
        const cleanTitle = (item.title || '').trim();
        if (!cleanTitle || existingSet.has(cleanTitle.toLowerCase())) continue;
        existingSet.add(cleanTitle.toLowerCase());

        const lang: SourceLanguage = item.language === 'ar' ? 'ar' : 'foreign';
        await addSourceToProject(uid, activeProject.id, {
          originType: 'academic_search',
          databaseProvider: item.databaseProvider || 'OpenAlex / EKB',
          title: cleanTitle,
          authors: item.authors || 'مؤلفون متعددون',
          publicationPlace: item.publicationPlace || 'د.م',
          publisherOrJournal: item.publisherOrJournal || 'مجلة علمية محكمة',
          year: item.year || 'د.ت',
          doiOrUrl: item.doiOrUrl || '',
          language: lang,
          analyticalSummary: item.analyticalSummary || '',
          keyQuotes: [],
          credibilityLevel: 'peer_reviewed',
        });

        if (lang === 'ar') addedAr += 1;
        else addedForeign += 1;
      }

      if (addedAr + addedForeign === 0) {
        setExpandNotice('لم تتوفر مراجع جديدة إضافية غير مدرجة حالياً، يمكنك إعادة المحاولة أو البحث بموضوع فرعي.');
      } else {
        setExpandNotice(
          `تم توسيع قاعدة المراجع بإضافة ${toArabicIndic(addedAr)} مراجع عربية و ${toArabicIndic(addedForeign)} مراجع أجنبية موثقة وموزعة جغرافياً.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر توسيع قاعدة المراجع حالياً.');
    } finally {
      setExpanding(false);
    }
  };

  const filteredSources = sources.filter((s) => {
    const matchesOrigin = filterOrigin === 'all' ? true : s.originType === filterOrigin;
    const lang = detectSourceLanguage(s);
    const matchesLang = filterLang === 'all' ? true : lang === filterLang;
    const matchesEgypt = !egyptianOnlyFilter || isEgyptianScholarSource(s);
    const q = searchFilter.trim().toLowerCase();
    const matchesQuery =
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.authors.toLowerCase().includes(q) ||
      (s.publicationPlace || '').toLowerCase().includes(q) ||
      (s.publisherOrJournal || '').toLowerCase().includes(q) ||
      s.databaseProvider.toLowerCase().includes(q);
    return matchesOrigin && matchesLang && matchesEgypt && matchesQuery;
  });

  const activeSource =
    filteredSources.find((s) => s.id === selectedSourceId) || filteredSources[0] || null;

  const activeLocations = activeSource ? sourcePageLocations.get(activeSource.id) || [] : [];
  const activeUsageCount = activeLocations.length;
  const activeSourceExhausted = activeUsageCount >= MAX_CITATIONS_PER_SOURCE;

  const handleCopyCitation = async (source: AcademicSource) => {
    const style = activeProject?.citationStyle || 'arabic_academic';
    await navigator.clipboard.writeText(formatSourceCitation(source, style));
    setCopiedId(source.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-6">
      <div className="border-b border-stone-200 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-academic text-3xl font-bold text-[#1C1917]">
            خزانة المصادر وإدارة المراجع والاقتباسات
          </h1>
          <p className="text-sm text-stone-600 max-w-3xl">
            ارفع ملفاتك البحثية (PDF, DOCX, TXT, MD) أو استجلب مراجع متنوعة جغرافياً وموثقة دون أي هلوسة بنسبة ٦٠٪ عربية / ٤٠٪ أجنبية، وبضبط صارم: بحد أقصى {toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة الواحدة ودون مشاركة نفس المرجع في الصفحات الأخرى.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenQualitativeLinker && activeProject && sources.length > 0 && (
            <button
              type="button"
              onClick={onOpenQualitativeLinker}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
              <span>ربط الجمل الافتتاحية بالدراسات النوعية</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowZoteroModal(true)}
            disabled={!activeProject}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Library className="w-4 h-4" />
            <span>استيراد من Zotero</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMendeleyModal(true)}
            disabled={!activeProject}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Library className="w-4 h-4" />
            <span>استيراد من Mendeley (OAuth)</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExpandBalancedSources()}
            disabled={expanding || !activeProject}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded-md hover:bg-[#78350F]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {expanding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>
              {expanding ? 'جارٍ استجلاب مراجع عربية وأجنبية...' : 'توسيع قاعدة المراجع (٦٠٪ عربية / ٤٠٪ أجنبية)'}
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md,.csv,.json"
            onChange={(e) => void handleFileUpload(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || !activeProject}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
            <span>{uploading ? 'جارٍ استخلاص المرجع والاقتباسات...' : 'رفع ملفات مراجع (PDF / DOCX)'}</span>
          </button>
        </div>
      </div>

      {/* 60% Arabic / 40% Foreign Balance Indicator */}
      <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-stone-900">
            <Scale className="w-4 h-4 text-[#1E3A8A]" />
            <span>مؤشر توازن قاعدة المراجع (المعيار المستهدف: ٦٠٪ عربية · ٤٠٪ أجنبية)</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 tabular-nums text-stone-700">
            <span>
              العربية: <strong className="text-[#1E3A8A]">{toArabicIndic(balance.arabicCount)}</strong> ({toArabicIndic(balance.arabicPct)}٪)
            </span>
            <span>
              الأجنبية: <strong className="text-[#78350F]">{toArabicIndic(balance.foreignCount)}</strong> ({toArabicIndic(balance.foreignPct)}٪)
            </span>
            <span className={balance.isBalanced ? 'text-emerald-800 font-semibold' : 'text-stone-500'}>
              {balance.total === 0
                ? 'بانتظار إضافة مراجع'
                : balance.isBalanced
                  ? 'نسبة متوازنة (٦٠٪ / ٤٠٪)'
                  : `يُوصى بإضافة ${toArabicIndic(balance.neededArabicToBalance)} عربية و ${toArabicIndic(balance.neededForeignToBalance)} أجنبية`}
            </span>
          </div>
        </div>
        <div className="h-2.5 w-full bg-stone-100 rounded-sm overflow-hidden flex">
          <div
            className="h-full bg-[#1E3A8A] transition-all duration-300"
            style={{ width: `${balance.arabicPct}%` }}
            title={`المراجع العربية: ${balance.arabicPct}%`}
          />
          <div
            className="h-full bg-[#78350F] transition-all duration-300"
            style={{ width: `${balance.foreignPct}%` }}
            title={`المراجع الأجنبية: ${balance.foreignPct}%`}
          />
        </div>
        <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3 text-[11px] text-stone-600">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1 font-semibold text-stone-800">
              <MapPin className="w-3.5 h-3.5 text-[#1E3A8A]" />
              <span>
                التنوع الجغرافي والمؤسسي العربي: {toArabicIndic(diversity.distinctPlacesCount)} أماكن نشر ·{' '}
                {toArabicIndic(diversity.distinctPublishersCount)} دور نشر/دوريات
              </span>
            </span>
            {diversity.places.length > 0 && (
              <span className="text-stone-500">({diversity.places.slice(0, 5).join('، ')})</span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 tabular-nums">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>أساتذة ومؤسسات مصرية: {toArabicIndic(diversity.egyptianScholarsCount)}</span>
          </span>
        </div>
      </div>

      {expandNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-2 text-xs text-emerald-900">
          <span>{expandNotice}</span>
          <button
            type="button"
            onClick={() => setExpandNotice(null)}
            className="font-semibold text-emerald-800 hover:underline cursor-pointer shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-[#EBE6DF]/60 p-1 rounded-md w-fit">
            {[
              { id: 'all', label: `الكل (${toArabicIndic(sources.length)})` },
              { id: 'uploaded_file', label: 'ملفات مرفوعة' },
              { id: 'academic_search', label: 'محرك البحث' },
              { id: 'url_import', label: 'روابط موثقة' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterOrigin(tab.id as 'all' | AcademicSource['originType'])}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filterOrigin === tab.id ? 'bg-white text-[#1C1917] shadow-xs' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-[#EBE6DF]/60 p-1 rounded-md w-fit">
            {[
              { id: 'all', label: 'جميع اللغات' },
              { id: 'ar', label: `عربية (${toArabicIndic(balance.arabicCount)})` },
              { id: 'foreign', label: `أجنبية (${toArabicIndic(balance.foreignCount)})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterLang(tab.id as 'all' | SourceLanguage)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filterLang === tab.id ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setEgyptianOnlyFilter((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              egyptianOnlyFilter
                ? 'bg-[#78350F] text-white border-[#78350F]'
                : 'bg-white text-[#78350F] border-[#78350F]/40 hover:bg-[#78350F]/10'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>أساتذة مصريون متخصصون ({toArabicIndic(diversity.egyptianScholarsCount)})</span>
          </button>
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="تصفية بالعنوان أو المؤلف أو دار النشر..."
            className="w-full pr-9 pl-3 py-2 text-sm bg-white border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
          />
        </div>
      </div>

      {filteredSources.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
          <BookOpen className="w-9 h-9 text-stone-300 mx-auto" />
          <h2 className="text-base font-bold text-stone-800">لا توجد مراجع مطابقة للتصفية الحالية</h2>
          <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
            ارفع ملف PDF أو DOCX أو اضغط «توسيع قاعدة المراجع (٦٠٪ عربية / ٤٠٪ أجنبية)» لبناء مكتبة مراجع متوازنة ومكتملة البيانات.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Source List - zero text truncation */}
          <div className="lg:col-span-5 space-y-3 max-h-[720px] overflow-y-auto">
            {filteredSources.map((src) => {
              const selected = activeSource?.id === src.id;
              const lang = detectSourceLanguage(src);
              const locs = sourcePageLocations.get(src.id) || [];
              const used = locs.length;
              const maxed = used >= MAX_CITATIONS_PER_SOURCE;
              const isEg = isEgyptianScholarSource(src);
              return (
                <div
                  key={src.id}
                  onClick={() => setSelectedSourceId(src.id)}
                  className={`p-4 rounded-md border transition-colors cursor-pointer space-y-2 ${
                    selected
                      ? 'bg-white border-[#1E3A8A]'
                      : 'bg-white border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <div className="text-xs text-stone-500 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#1E3A8A]">
                      {src.databaseProvider} · {lang === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}
                      {isEg ? ' · أستاذ/مؤسسة مصرية' : ''}
                    </span>
                    <span className={`tabular-nums font-semibold ${maxed ? 'text-[#78350F]' : 'text-emerald-700'}`}>
                      {used > 0
                        ? `مستخدم في ص ${toArabicIndic(locs[0].pageNumber)}`
                        : 'متاح (غير مشارك)'}
                    </span>
                  </div>
                  <h3 className="font-academic text-base font-bold text-[#1C1917] leading-snug">
                    {src.title}
                  </h3>
                  <p className="text-xs text-stone-700 leading-relaxed">{src.authors}</p>
                  <div className="text-[11px] text-stone-500 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-100">
                    <span>
                      {[src.publicationPlace || 'د.م', src.publisherOrJournal, src.year]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span className="tabular-nums shrink-0 text-stone-500">
                      {toArabicIndic(src.keyQuotes?.length || 0)} اقتباس
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Source Analytical Detail & Quotes */}
          {activeSource && (
            <div className="lg:col-span-7 bg-white border border-stone-200 rounded-md p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-stone-100 pb-4">
                <div className="space-y-1.5">
                  <div className="text-xs text-stone-500 flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#1E3A8A]">{activeSource.databaseProvider}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#78350F]">
                      {detectSourceLanguage(activeSource) === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}
                    </span>
                    {activeSource.publicationPlace && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeSource.publicationPlace}</span>
                      </>
                    )}
                    {activeSource.publisherOrJournal && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeSource.publisherOrJournal}</span>
                      </>
                    )}
                    {activeSource.fileName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-code text-[11px]">{activeSource.fileName}</span>
                      </>
                    )}
                    {activeSource.year && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{activeSource.year}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-academic text-2xl font-bold text-[#1C1917]">{activeSource.title}</h2>
                  <p className="text-sm text-stone-700">{activeSource.authors}</p>
                </div>

                {activeProject && (
                  <button
                    type="button"
                    onClick={() => void deleteSource(activeProject.id, activeSource.id)}
                    title="حذف المرجع من المشروع"
                    className="p-2 text-stone-400 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Bibliographic Citation Box */}
              <div className="bg-[#FBF9F5] border border-stone-200 rounded p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-stone-700">البطاقة الببليوغرافية الكاملة (دون اجتزاء)</span>
                    <span className="text-[11px] font-semibold text-[#1E3A8A]">
                      ({getCitationStyleShortLabel(activeProject?.citationStyle || 'arabic_academic')})
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        activeSourceExhausted ? 'text-[#78350F]' : 'text-emerald-700'
                      }`}
                    >
                      {activeSourceExhausted
                        ? `حصري لصفحة ص ${toArabicIndic(activeLocations[0]?.pageNumber || 1)} (مقفل عن الصفحات الأخرى)`
                        : 'متاح للاستشهاد في صفحة واحدة'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCitation(activeSource)}
                      className="inline-flex items-center gap-1 text-xs text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      {copiedId === activeSource.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === activeSource.id ? 'تم النسخ' : 'نسخ التوثيق'}</span>
                    </button>
                  </div>
                </div>
                <p className="text-sm text-stone-800 leading-relaxed font-academic">
                  {formatSourceCitation(activeSource, activeProject?.citationStyle || 'arabic_academic')}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={activeSourceExhausted}
                    onClick={() => onInsertFootnote(activeSource)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>
                      {activeSourceExhausted
                        ? `مستخدم في ص ${toArabicIndic(activeLocations[0]?.pageNumber || 1)} (لا يُشارك)`
                        : 'إدراج في حاشية الصفحة النشطة'}
                    </span>
                  </button>
                  {activeSource.doiOrUrl && (
                    <a
                      href={activeSource.doiOrUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-stone-600 hover:text-[#1E3A8A]"
                    >
                      <span>عرض الأصل</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              {/* Analytical Summary */}
              {activeSource.analyticalSummary && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-stone-900">الملخص التحليلي</h3>
                  <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-line">
                    {activeSource.analyticalSummary}
                  </p>
                </div>
              )}

              {/* Extracted Verbatim Quotes with Page Tracking */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-stone-900">
                  الاقتباسات المستخلصة وتتبع مواضعها ({toArabicIndic(activeSource.keyQuotes?.length || 0)})
                </h3>
                {!activeSource.keyQuotes || activeSource.keyQuotes.length === 0 ? (
                  <p className="text-xs text-stone-500">لم تُسجّل اقتباسات حرفية مفصلة لهذا المرجع.</p>
                ) : (
                  <div className="space-y-3">
                    {activeSource.keyQuotes.map((q, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded border border-stone-200 bg-[#FBF9F5]/60 space-y-2"
                      >
                        <div className="flex items-start gap-2">
                          <Quote className="w-4 h-4 text-[#78350F] shrink-0 mt-1" />
                          <p className="font-academic text-base text-[#1C1917] leading-relaxed">
                            «{q.quote}»
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 pt-1 border-t border-stone-200/70">
                          <span>
                            {q.locationOrPage ? `الموضع: ${q.locationOrPage}` : 'موضع غير محدد'}
                            {q.contextNote ? ` · ${q.contextNote}` : ''}
                          </span>
                          <button
                            type="button"
                            disabled={activeSourceExhausted}
                            onClick={() => onInsertFootnote(activeSource, q.quote, q.locationOrPage)}
                            className="text-[#1E3A8A] font-semibold hover:underline cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {activeSourceExhausted
                              ? `مستخدم في ص ${toArabicIndic(activeLocations[0]?.pageNumber || 1)} (مقفل)`
                              : 'إدراج الاقتباس + الحاشية في المخطوط'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {showZoteroModal && activeProject && (
        <ZoteroImportModal
          uid={uid}
          projectId={activeProject.id}
          existingSources={sources}
          onClose={() => setShowZoteroModal(false)}
          onImported={(count, label) => {
            setExpandNotice(
              `تم استيراد ${toArabicIndic(count)} مرجعاً موثقاً بدقة ببليوغرافية كاملة من ${label} إلى خزانة المشروع.`
            );
          }}
        />
      )}

      {showMendeleyModal && activeProject && (
        <MendeleyImportModal
          uid={uid}
          projectId={activeProject.id}
          existingSources={sources}
          onClose={() => setShowMendeleyModal(false)}
          onImported={(count, label) => {
            setExpandNotice(
              `تم استيراد ${toArabicIndic(count)} مرجعاً موثقاً بدقة ببليوغرافية كاملة من ${label} إلى خزانة المشروع.`
            );
          }}
        />
      )}
    </div>
  );
};
