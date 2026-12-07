import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileUp,
  Globe,
  Loader2,
  Scale,
  Search,
  X,
} from 'lucide-react';
import type {
  AcademicSource,
  ZoteroFetchResult,
  ZoteroLibraryType,
  ZoteroPreviewItem,
} from '../types/academic';
import { addSourceToProject } from '../lib/firestoreService';
import { fetchApiJson } from '../lib/apiClient';
import { computeSourceBalance, toArabicIndic } from '../lib/citations';

interface ZoteroImportModalProps {
  uid: string;
  projectId: string;
  existingSources: AcademicSource[];
  onClose: () => void;
  onImported: (importedCount: number, sourceLabel: string) => void;
}

function normalizeTextKey(val: string): string {
  return (val || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[^\u0600-\u06FFa-z0-9]/g, '');
}

export const ZoteroImportModal: React.FC<ZoteroImportModalProps> = ({
  uid,
  projectId,
  existingSources,
  onClose,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'web' | 'file'>('web');

  // Server capability check (never displays or requests API keys in UI)
  const [serverHasKey, setServerHasKey] = useState(false);
  const [defaultServerUserId, setDefaultServerUserId] = useState('');

  // Web fetch state
  const [libraryType, setLibraryType] = useState<ZoteroLibraryType>('user');
  const [libraryInput, setLibraryInput] = useState('');
  const [selectedCollectionKey, setSelectedCollectionKey] = useState('');

  // File / paste export state
  const [rawExportText, setRawExportText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');

  // Fetched preview state
  const [loadingFetch, setLoadingFetch] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchResult, setFetchResult] = useState<ZoteroFetchResult | null>(null);

  // Preview filtering & selection
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});
  const [langFilter, setLangFilter] = useState<'all' | 'ar' | 'foreign'>('all');
  const [previewQuery, setPreviewQuery] = useState('');

  useEffect(() => {
    void fetchApiJson<{ hasServerApiKey: boolean; defaultUserId: string }>(
      '/api/sources/zotero/status',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
    )
      .then((info) => {
        setServerHasKey(Boolean(info.hasServerApiKey));
        if (info.defaultUserId) {
          setDefaultServerUserId(info.defaultUserId);
          setLibraryInput((curr) => curr || info.defaultUserId);
        }
      })
      .catch(() => {
        // Non-blocking status probe
      });
  }, []);

  const existingSignatures = useMemo(() => {
    const titles = new Set<string>();
    const dois = new Set<string>();
    for (const s of existingSources) {
      const nt = normalizeTextKey(s.title);
      if (nt) titles.add(nt);
      const d = (s.doiOrUrl || '').trim().toLowerCase();
      if (d) dois.add(d);
    }
    return { titles, dois };
  }, [existingSources]);

  const isDuplicateItem = (item: ZoteroPreviewItem): boolean => {
    const nt = normalizeTextKey(item.title);
    if (nt && existingSignatures.titles.has(nt)) return true;
    const d = (item.doiOrUrl || '').trim().toLowerCase();
    if (d && existingSignatures.dois.has(d)) return true;
    return false;
  };

  const applyFetchedResult = (data: ZoteroFetchResult) => {
    setFetchResult(data);
    const nextSelected: Record<string, boolean> = {};
    for (const item of data.items) {
      if (!isDuplicateItem(item)) {
        nextSelected[item.zoteroKey] = true;
      }
    }
    setSelectedKeys(nextSelected);
  };

  const handleFetchFromZoteroWeb = async (overrideCollectionKey?: string) => {
    const trimmed = libraryInput.trim();
    if (!trimmed && !defaultServerUserId) {
      setError(
        'يرجى إدخال معرّف مكتبة Zotero الرقمي أو رابط المكتبة/المجموعة العامة، أو الانتقال إلى تبويب «ملف تصدير Zotero» لاستيراد ملف التصدير.'
      );
      return;
    }
    setLoadingFetch(true);
    setError(null);
    try {
      const colKey =
        overrideCollectionKey !== undefined ? overrideCollectionKey : selectedCollectionKey;
      const data = await fetchApiJson<ZoteroFetchResult>('/api/sources/zotero/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          libraryInput: trimmed,
          libraryType,
          collectionKey: colKey,
          limit: 60,
        }),
      });
      if (data.libraryType !== libraryType) {
        setLibraryType(data.libraryType);
      }
      if (data.resolvedCollectionKey !== undefined) {
        setSelectedCollectionKey(data.resolvedCollectionKey);
      }
      applyFetchedResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر جلب المراجع من مكتبة Zotero. تحقق من المعرّف أو استخدم ملف التصدير.'
      );
    } finally {
      setLoadingFetch(false);
    }
  };

  const handleUploadExportFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setLoadingFetch(true);
    setError(null);
    try {
      const text = await file.text();
      setUploadedFileName(file.name);
      setRawExportText(text.slice(0, 600000));
      const data = await fetchApiJson<ZoteroFetchResult>('/api/sources/zotero/parse-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawContent: text, fileName: file.name }),
      });
      applyFetchedResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر قراءة ملف التصدير. يرجى تصدير المكتبة بصيغة CSL JSON أو BibTeX أو RIS.'
      );
    } finally {
      setLoadingFetch(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleParsePastedExport = async () => {
    if (!rawExportText.trim()) {
      setError('يرجى اختيار ملف تصدير (.json / .bib / .ris) أو لصق بيانات المراجع أولاً.');
      return;
    }
    setLoadingFetch(true);
    setError(null);
    try {
      const data = await fetchApiJson<ZoteroFetchResult>('/api/sources/zotero/parse-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawContent: rawExportText,
          fileName: uploadedFileName || 'zotero-paste',
        }),
      });
      applyFetchedResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'لم يتم التعرف على قيود صالحة داخل النص الملصق.'
      );
    } finally {
      setLoadingFetch(false);
    }
  };

  const visibleItems = useMemo(() => {
    const items = fetchResult?.items || [];
    const q = previewQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (langFilter !== 'all' && item.language !== langFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.authors.toLowerCase().includes(q) ||
        item.publisherOrJournal.toLowerCase().includes(q)
      );
    });
  }, [fetchResult, langFilter, previewQuery]);

  const selectedItems = useMemo(() => {
    if (!fetchResult) return [];
    return fetchResult.items.filter(
      (item) => selectedKeys[item.zoteroKey] && !isDuplicateItem(item)
    );
  }, [fetchResult, selectedKeys, existingSignatures]);

  const projectedBalance = useMemo(() => {
    const simulatedSources: AcademicSource[] = [
      ...existingSources,
      ...selectedItems.map((it) => ({
        id: it.zoteroKey,
        ownerId: uid,
        projectId,
        originType: (importMode === 'web' ? 'url_import' : 'uploaded_file') as AcademicSource['originType'],
        databaseProvider: 'Zotero',
        title: it.title,
        authors: it.authors,
        keyQuotes: [],
        credibilityLevel: it.credibilityLevel,
        language: it.language,
      })),
    ];
    return computeSourceBalance(simulatedSources);
  }, [existingSources, selectedItems, uid, projectId, importMode]);

  const handleToggleItem = (key: string) => {
    setSelectedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectAllVisibleNonDuplicate = () => {
    if (!fetchResult) return;
    const next = { ...selectedKeys };
    for (const item of visibleItems) {
      if (!isDuplicateItem(item)) next[item.zoteroKey] = true;
    }
    setSelectedKeys(next);
  };

  const handleClearSelection = () => {
    setSelectedKeys({});
  };

  const handleConfirmImport = async () => {
    if (selectedItems.length === 0) return;
    setImporting(true);
    setError(null);
    let importedCount = 0;

    try {
      const originType: AcademicSource['originType'] =
        importMode === 'web' ? 'url_import' : 'uploaded_file';

      for (const item of selectedItems) {
        await addSourceToProject(uid, projectId, {
          originType,
          databaseProvider: 'Zotero',
          title: item.title,
          authors: item.authors,
          year: item.year,
          publicationPlace: item.publicationPlace,
          publisherOrJournal: item.publisherOrJournal,
          doiOrUrl: item.doiOrUrl,
          fileName: importMode === 'file' ? uploadedFileName || 'zotero-export' : '',
          analyticalSummary: item.analyticalSummary,
          keyQuotes: [],
          credibilityLevel: item.credibilityLevel,
          language: item.language,
        });
        importedCount += 1;
      }

      onImported(importedCount, fetchResult?.libraryLabel || 'مكتبة Zotero');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء حفظ المراجع في قاعدة المشروع.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="zotero-modal-title"
        className="bg-white border border-stone-200 rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-[#FBF9F5] flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-[#78350F] text-xs font-bold">
              <BookOpen className="w-4 h-4" />
              <span>مزامنة ببليوغرافية موثقة — Zotero Web &amp; Export</span>
            </div>
            <h2 id="zotero-modal-title" className="font-academic text-xl font-bold text-[#1C1917]">
              الاستيراد المباشر للمراجع من مكتبة Zotero
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            title="إغلاق"
            className="p-1.5 text-stone-500 hover:text-stone-900 rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Mode Tabs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-[#EBE6DF]/70 rounded-md">
            <button
              type="button"
              onClick={() => {
                setImportMode('web');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded transition-colors cursor-pointer ${
                importMode === 'web'
                  ? 'bg-white text-[#1E3A8A] shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>الربط السحابي المباشر (Zotero Web)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setImportMode('file');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded transition-colors cursor-pointer ${
                importMode === 'file'
                  ? 'bg-white text-[#1E3A8A] shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>استيراد ملف مراجع (.bib / .ris / .json)</span>
            </button>
          </div>

          {/* Mode 1: Zotero Web API Proxy */}
          {importMode === 'web' ? (
            <div className="p-4 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-stone-700">نوع المكتبة:</span>
                  <div className="inline-flex p-0.5 bg-[#EBE6DF] rounded">
                    <button
                      type="button"
                      onClick={() => setLibraryType('user')}
                      className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                        libraryType === 'user' ? 'bg-white text-[#1E3A8A] font-bold' : 'text-stone-600'
                      }`}
                    >
                      مكتبة شخصية (User)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLibraryType('group')}
                      className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                        libraryType === 'group' ? 'bg-white text-[#1E3A8A] font-bold' : 'text-stone-600'
                      }`}
                    >
                      مجموعة بحثية (Group)
                    </button>
                  </div>
                </div>

                {serverHasKey && (
                  <span className="text-[11px] font-semibold text-emerald-800">
                    تم تفعيل الربط المؤسسي للمكتبة الخاصة تلقائياً
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={libraryInput}
                  onChange={(e) => setLibraryInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setSelectedCollectionKey('');
                      void handleFetchFromZoteroWeb('');
                    }
                  }}
                  placeholder={
                    defaultServerUserId
                      ? `معرّف Zotero الرقمي أو رابط المكتبة (الافتراضي: ${defaultServerUserId})`
                      : 'أدخل معرّف Zotero الرقمي أو رابط المكتبة/المجموعة (مثال: https://www.zotero.org/groups/...)'
                  }
                  className="flex-1 px-3 py-2.5 text-xs bg-white border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCollectionKey('');
                    void handleFetchFromZoteroWeb('');
                  }}
                  disabled={loadingFetch}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {loadingFetch ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Globe className="w-4 h-4" />
                  )}
                  <span>{loadingFetch ? 'جارٍ الجلب...' : 'جلب المراجع من Zotero'}</span>
                </button>
              </div>

              <p className="text-[11px] text-stone-600 leading-relaxed">
                يدعم الربط المباشر استيراد أي مكتبة شخصية عامة أو مجموعة بحثية عامة على Zotero عبر رقم المعرّف أو الرابط المباشر (بما في ذلك روابط المجلدات الفرعية)، كما يمكنك استيراد المكتبات الخاصة أو ملفات بنك المعرفة المصري ومراكز الأبحاث عبر تبويب «استيراد ملف مراجع (.bib / .ris / .json)».
              </p>

              {/* Collection Picker if Zotero library returned collections */}
              {fetchResult && fetchResult.collections.length > 0 && (
                <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center gap-3 text-xs">
                  <label className="font-bold text-stone-700">تصفية بمجلد/مجموعة Zotero:</label>
                  <select
                    value={selectedCollectionKey}
                    onChange={(e) => {
                      const nextKey = e.target.value;
                      setSelectedCollectionKey(nextKey);
                      void handleFetchFromZoteroWeb(nextKey);
                    }}
                    className="px-3 py-1.5 bg-white border border-stone-300 rounded text-xs focus:outline-none focus:border-[#1E3A8A]"
                  >
                    <option value="">كافة مراجع المكتبة (Top Items)</option>
                    {fetchResult.collections.map((col) => (
                      <option key={col.key} value={col.key}>
                        {col.name} ({toArabicIndic(col.numItems)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : (
            /* Mode 2: Official BibTeX / RIS / CSL-JSON Export File (Zotero, EKB & Research Centers) */
            <div className="p-4 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-stone-700 leading-relaxed">
                  اختر ملف التصدير المرجعي (<strong>BibTeX .bib</strong> أو <strong>RIS .ris</strong> أو{' '}
                  <strong>CSL JSON</strong>) من Zotero أو <strong>بنك المعرفة المصري (EKB)</strong> أو مراكز الأبحاث
                  الاستراتيجية (ECSSR / ACPSS / IDSC / EPC):
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.bib,.ris,.txt"
                  onChange={(e) => void handleUploadExportFile(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loadingFetch}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] cursor-pointer disabled:opacity-50"
                >
                  {loadingFetch ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileUp className="w-4 h-4" />
                  )}
                  <span>اختيار ملف (.bib / .ris / .json)</span>
                </button>
              </div>

              <textarea
                rows={4}
                value={rawExportText}
                onChange={(e) => setRawExportText(e.target.value)}
                dir="ltr"
                placeholder="أو الصق هنا مباشرةً مقتطف BibTeX (@article{...}) أو RIS (TY  - JOUR ...) أو CSL-JSON المصدّر من بنك المعرفة المصري EKB أو Zotero أو مراكز الدراسات..."
                className="w-full p-3 text-xs font-mono bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
              />

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-stone-500">
                  {uploadedFileName ? `الملف المحدد: ${uploadedFileName}` : 'تحليل حتمي دقيق للحقول دون أي اختلاق'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleParsePastedExport()}
                  disabled={loadingFetch || !rawExportText.trim()}
                  className="px-4 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/10 cursor-pointer disabled:opacity-45"
                >
                  تحليل ومعاينة المراجع
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-xs text-red-900">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
              <span>{error}</span>
            </div>
          )}

          {/* Fetched Items Preview & Selection */}
          {fetchResult && (
            <div className="space-y-4">
              {/* Diversity & Balance Impact Bar */}
              <div className="p-3.5 rounded-md border border-stone-200 bg-[#FBF9F5] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#1C1917]">
                  <Scale className="w-4 h-4 text-[#1E3A8A]" />
                  <span>
                    {fetchResult.libraryLabel} — رُصد {toArabicIndic(fetchResult.items.length)} مرجعاً
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 tabular-nums text-stone-700">
                  <span>
                    المحددة للاستيراد: <strong className="text-[#1E3A8A]">{toArabicIndic(selectedItems.length)}</strong>
                  </span>
                  <span aria-hidden="true" className="text-stone-300">
                    ·
                  </span>
                  <span>
                    التوازن المتوقع بعد الاستيراد:{' '}
                    <strong className="text-[#1E3A8A]">{toArabicIndic(projectedBalance.arabicPct)}٪ عربية</strong> /{' '}
                    <strong className="text-[#78350F]">{toArabicIndic(projectedBalance.foreignPct)}٪ أجنبية</strong>
                  </span>
                </div>
              </div>

              {/* Filter & Bulk Controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-[#EBE6DF]/70 rounded">
                    {[
                      { id: 'all', label: `الكل (${toArabicIndic(fetchResult.items.length)})` },
                      {
                        id: 'ar',
                        label: `عربية (${toArabicIndic(
                          fetchResult.items.filter((i) => i.language === 'ar').length
                        )})`,
                      },
                      {
                        id: 'foreign',
                        label: `أجنبية (${toArabicIndic(
                          fetchResult.items.filter((i) => i.language === 'foreign').length
                        )})`,
                      },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setLangFilter(tab.id as 'all' | 'ar' | 'foreign')}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                          langFilter === tab.id
                            ? 'bg-white text-[#1E3A8A] font-bold shadow-xs'
                            : 'text-stone-600'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleSelectAllVisibleNonDuplicate}
                    className="px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] border border-stone-300 rounded hover:bg-stone-50 cursor-pointer"
                  >
                    تحديد الجديدة
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="px-2.5 py-1 text-[11px] font-medium text-stone-600 border border-stone-200 rounded hover:bg-stone-50 cursor-pointer"
                  >
                    إلغاء الكل
                  </button>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute right-2.5 top-2.5" />
                  <input
                    type="text"
                    value={previewQuery}
                    onChange={(e) => setPreviewQuery(e.target.value)}
                    placeholder="بحث داخل نتائج Zotero..."
                    className="w-full pr-8 pl-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
              </div>

              {/* Items List or Empty State */}
              {fetchResult.items.length === 0 ? (
                <div className="p-6 rounded-md border border-stone-200 bg-[#FBF9F5] text-center space-y-3">
                  <p className="text-xs font-bold text-[#1C1917]">
                    لم تُرصد قيود ببليوغرافية صالحة في هذا المسار داخل مكتبة Zotero.
                  </p>
                  <p className="text-[11px] text-stone-600 leading-relaxed max-w-lg mx-auto">
                    {fetchResult.collections.length > 0
                      ? 'تحتوي هذه المكتبة على مجلدات فرعية؛ جرّب اختيار أحد مجلدات Zotero من القائمة أعلاه لعرض مراجعها، أو استورد ملف التصدير مباشرة.'
                      : 'تأكد من أن المكتبة تحتوي على مراجع علمية منشورة (وليس مرفقات أو ملاحظات فقط)، أو استورد مراجعك عبر تبويب «ملف تصدير Zotero».'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('file');
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-stone-300 rounded hover:bg-stone-50 cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    <span>الانتقال إلى استيراد ملف (.json / .bib / .ris)</span>
                  </button>
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="p-5 rounded-md border border-stone-200 bg-[#FBF9F5] text-center space-y-2 text-xs">
                  <p className="font-semibold text-stone-700">
                    لا توجد مراجع مطابقة لعبارة البحث أو مرشح اللغة المحدد.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLangFilter('all');
                      setPreviewQuery('');
                    }}
                    className="text-[#1E3A8A] font-semibold hover:underline cursor-pointer"
                  >
                    عرض كافة المراجع المرصودة ({toArabicIndic(fetchResult.items.length)})
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pl-1">
                  {visibleItems.map((item) => {
                    const duplicate = isDuplicateItem(item);
                    const checked = !duplicate && Boolean(selectedKeys[item.zoteroKey]);
                    return (
                      <label
                        key={item.zoteroKey}
                        className={`block p-3.5 rounded-md border transition-colors ${
                          duplicate
                            ? 'bg-stone-50 border-stone-200 opacity-70 cursor-not-allowed'
                            : checked
                              ? 'bg-[#1E3A8A]/[0.04] border-[#1E3A8A] cursor-pointer'
                              : 'bg-white border-stone-200 hover:border-stone-300 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            disabled={duplicate}
                            checked={checked}
                            onChange={() => handleToggleItem(item.zoteroKey)}
                            className="mt-1 accent-[#1E3A8A]"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#1E3A8A]">
                                {item.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'} · {item.itemType}
                              </span>
                              {duplicate ? (
                                <span className="font-semibold text-[#78350F]">
                                  موجود مسبقاً في خزانة المصادر
                                </span>
                              ) : (
                                <span className="text-emerald-800 font-semibold">جاهز للاستيراد</span>
                              )}
                            </div>

                            <div className="font-academic text-base font-bold text-[#1C1917] leading-snug">
                              {item.title}
                            </div>

                            <div className="text-xs text-stone-700">
                              {item.authors}
                              {item.year ? ` · ${item.year}` : ''}
                              {item.publisherOrJournal ? ` · ${item.publisherOrJournal}` : ''}
                              {item.publicationPlace ? ` · ${item.publicationPlace}` : ''}
                            </div>

                            {item.doiOrUrl && (
                              <div className="flex items-center gap-1.5 text-[11px] text-stone-500 truncate">
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span dir="ltr" className="truncate">
                                  {item.doiOrUrl}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-stone-200 bg-[#FBF9F5] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="px-4 py-2 text-xs font-semibold text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-100 cursor-pointer"
          >
            إلغاء
          </button>

          <button
            type="button"
            onClick={() => void handleConfirmImport()}
            disabled={importing || selectedItems.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45 tabular-nums"
          >
            {importing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جارٍ استيراد المراجع الموثقة...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  استيراد المراجع المحددة إلى خزانة المصادر ({toArabicIndic(selectedItems.length)})
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
