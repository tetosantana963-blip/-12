import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileUp,
  FolderOpen,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AcademicSource,
  MendeleyAuthStatus,
  MendeleyLibraryResult,
  MendeleyPreviewItem,
  MendeleyProfile,
} from '../types/academic';
import { addSourceToProject } from '../lib/firestoreService';
import { fetchApiJson } from '../lib/apiClient';
import { computeSourceBalance, toArabicIndic } from '../lib/citations';

interface MendeleyImportModalProps {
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

function isTrustedPostMessageOrigin(origin: string): boolean {
  if (!origin) return false;
  if (origin === window.location.origin) return true;
  try {
    const parsed = new URL(origin);
    return (
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

export const MendeleyImportModal: React.FC<MendeleyImportModalProps> = ({
  uid,
  projectId,
  existingSources,
  onClose,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<Window | null>(null);

  const [importMode, setImportMode] = useState<'oauth' | 'file'>('oauth');

  // Server OAuth status & in-memory opaque session token (never persisted to localStorage)
  const [authStatus, setAuthStatus] = useState<MendeleyAuthStatus | null>(null);
  const [sessionToken, setSessionToken] = useState<string>('');
  const [connectedProfile, setConnectedProfile] = useState<MendeleyProfile | undefined>(undefined);
  const [authorizing, setAuthorizing] = useState(false);
  const [fallbackAuthUrl, setFallbackAuthUrl] = useState<string>('');
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  // Library folders & filter
  const [selectedFolderId, setSelectedFolderId] = useState('');

  // Export file fallback
  const [rawExportText, setRawExportText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');

  // Results & UI state
  const [loadingFetch, setLoadingFetch] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [libraryResult, setLibraryResult] = useState<MendeleyLibraryResult | null>(null);

  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});
  const [langFilter, setLangFilter] = useState<'all' | 'ar' | 'foreign'>('all');
  const [previewQuery, setPreviewQuery] = useState('');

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

  const isDuplicateItem = useCallback(
    (item: MendeleyPreviewItem): boolean => {
      const nt = normalizeTextKey(item.title);
      if (nt && existingSignatures.titles.has(nt)) return true;
      const d = (item.doiOrUrl || '').trim().toLowerCase();
      if (d && existingSignatures.dois.has(d)) return true;
      return false;
    },
    [existingSignatures]
  );

  const applyFetchedResult = useCallback(
    (data: MendeleyLibraryResult) => {
      setLibraryResult(data);
      const nextSelected: Record<string, boolean> = {};
      for (const item of data.items) {
        if (!isDuplicateItem(item)) {
          nextSelected[item.mendeleyId] = true;
        }
      }
      setSelectedKeys(nextSelected);
    },
    [isDuplicateItem]
  );

  const fetchMendeleyLibrary = useCallback(
    async (folderId = '', explicitToken?: string) => {
      setLoadingFetch(true);
      setError(null);
      try {
        const activeToken = explicitToken ?? sessionToken;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (activeToken) {
          headers.Authorization = `Bearer ${activeToken}`;
        }
        const data = await fetchApiJson<MendeleyLibraryResult>('/api/sources/mendeley/library', {
          method: 'POST',
          headers,
          body: JSON.stringify({ folderId, limit: 100 }),
        });
        applyFetchedResult(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'تعذر جلب المراجع من مكتبة Mendeley عبر OAuth.'
        );
      } finally {
        setLoadingFetch(false);
      }
    },
    [applyFetchedResult, sessionToken]
  );

  // Initial status probe on open
  useEffect(() => {
    let active = true;
    void fetchApiJson<MendeleyAuthStatus>('/api/sources/mendeley/status', { method: 'GET' })
      .then((status) => {
        if (!active) return;
        setAuthStatus(status);
        if (status.connected) {
          setConnectedProfile(status.profile);
          void fetchMendeleyLibrary('');
        }
      })
      .catch(() => {
        // Non-blocking status check
      });
    return () => {
      active = false;
    };
  }, []);

  // Listen for OAuth popup postMessage completion
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (!isTrustedPostMessageOrigin(event.origin)) return;
      const msg = event.data as
        | { type?: string; exchangeCode?: string; error?: string }
        | undefined;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'MENDELEY_OAUTH_ERROR') {
        setAuthorizing(false);
        setError(msg.error || 'تعذر إتمام مصادقة Mendeley.');
        return;
      }

      if (msg.type === 'MENDELEY_OAUTH_SUCCESS' && msg.exchangeCode) {
        try {
          const sess = await fetchApiJson<{
            connected: boolean;
            sessionToken: string;
            profile?: MendeleyProfile;
          }>('/api/sources/mendeley/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ exchangeCode: msg.exchangeCode }),
          });
          setSessionToken(sess.sessionToken);
          setConnectedProfile(sess.profile);
          setAuthStatus((prev) =>
            prev
              ? { ...prev, connected: true, profile: sess.profile }
              : {
                  configured: true,
                  connected: true,
                  profile: sess.profile,
                  redirectUri: `${window.location.origin}/api/sources/mendeley/callback`,
                }
          );
          setFallbackAuthUrl('');
          await fetchMendeleyLibrary('', sess.sessionToken);
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'تعذر تفعيل جلسة Mendeley بعد المصادقة.'
          );
        } finally {
          setAuthorizing(false);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [fetchMendeleyLibrary]);

  // Monitor closed popup cleanly if user cancels manually
  useEffect(() => {
    if (!authorizing) return;
    const timer = window.setInterval(() => {
      if (popupRef.current && popupRef.current.closed) {
        setAuthorizing(false);
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [authorizing]);

  const handleStartOAuth = async () => {
    setAuthorizing(true);
    setError(null);
    setFallbackAuthUrl('');
    try {
      const { authUrl } = await fetchApiJson<{ authUrl: string; redirectUri: string }>(
        '/api/sources/mendeley/auth-url',
        { method: 'GET' }
      );
      const popup = window.open(
        authUrl,
        'mendeley_oauth_window',
        'width=580,height=720,scrollbars=yes,resizable=yes'
      );
      if (!popup) {
        setFallbackAuthUrl(authUrl);
        setAuthorizing(false);
        setError('حظر المتصفح النافذة المنبثقة. استخدم رابط المصادقة المباشر أدناه ثم أعد المحاولة.');
        return;
      }
      popupRef.current = popup;
      popup.focus();
    } catch (err) {
      setAuthorizing(false);
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر بدء مصادقة Mendeley OAuth.'
      );
    }
  };

  const handleDisconnect = async () => {
    try {
      const headers: Record<string, string> = {};
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      await fetchApiJson<{ ok: boolean }>('/api/sources/mendeley/disconnect', {
        method: 'POST',
        headers,
      });
    } catch {
      // Ignore disconnect errors cleanly
    }
    setSessionToken('');
    setConnectedProfile(undefined);
    setLibraryResult(null);
    setSelectedKeys({});
    setSelectedFolderId('');
    setAuthStatus((prev) => (prev ? { ...prev, connected: false, profile: undefined } : prev));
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
      const data = await fetchApiJson<MendeleyLibraryResult>('/api/sources/mendeley/parse-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawContent: text, fileName: file.name }),
      });
      applyFetchedResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر قراءة ملف التصدير. يرجى تصدير المكتبة بصيغة BibTeX أو RIS أو CSL JSON.'
      );
    } finally {
      setLoadingFetch(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleParsePastedExport = async () => {
    if (!rawExportText.trim()) {
      setError('يرجى اختيار ملف تصدير (.bib / .ris / .json) أو لصق بيانات المراجع أولاً.');
      return;
    }
    setLoadingFetch(true);
    setError(null);
    try {
      const data = await fetchApiJson<MendeleyLibraryResult>('/api/sources/mendeley/parse-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawContent: rawExportText,
          fileName: uploadedFileName || 'mendeley-paste',
        }),
      });
      applyFetchedResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'لم يتم التعرف على قيود صالحة داخل النص الملصق.'
      );
    } finally {
      setLoadingFetch(false);
    }
  };

  const visibleItems = useMemo(() => {
    const items = libraryResult?.items || [];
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
  }, [libraryResult, langFilter, previewQuery]);

  const selectedItems = useMemo(() => {
    if (!libraryResult) return [];
    return libraryResult.items.filter(
      (item) => selectedKeys[item.mendeleyId] && !isDuplicateItem(item)
    );
  }, [libraryResult, selectedKeys, isDuplicateItem]);

  const projectedBalance = useMemo(() => {
    const simulatedSources: AcademicSource[] = [
      ...existingSources,
      ...selectedItems.map((it) => ({
        id: it.mendeleyId,
        ownerId: uid,
        projectId,
        originType: (importMode === 'oauth' ? 'url_import' : 'uploaded_file') as AcademicSource['originType'],
        databaseProvider: 'Mendeley',
        title: it.title,
        authors: it.authors,
        keyQuotes: [],
        credibilityLevel: it.credibilityLevel,
        language: it.language,
      })),
    ];
    return computeSourceBalance(simulatedSources);
  }, [existingSources, selectedItems, uid, projectId, importMode]);

  const handleToggleItem = (id: string) => {
    setSelectedKeys((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSelectAllVisibleNonDuplicate = () => {
    if (!libraryResult) return;
    const next = { ...selectedKeys };
    for (const item of visibleItems) {
      if (!isDuplicateItem(item)) next[item.mendeleyId] = true;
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
        importMode === 'oauth' ? 'url_import' : 'uploaded_file';

      for (const item of selectedItems) {
        await addSourceToProject(uid, projectId, {
          originType,
          databaseProvider: 'Mendeley',
          title: item.title,
          authors: item.authors,
          year: item.year,
          publicationPlace: item.publicationPlace,
          publisherOrJournal: item.publisherOrJournal,
          doiOrUrl: item.doiOrUrl,
          fileName: importMode === 'file' ? uploadedFileName || 'mendeley-export' : '',
          analyticalSummary: item.analyticalSummary,
          keyQuotes: [],
          credibilityLevel: item.credibilityLevel,
          language: item.language,
        });
        importedCount += 1;
      }

      onImported(importedCount, libraryResult?.libraryLabel || 'مكتبة Mendeley');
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

  const handleCopyRedirectUri = () => {
    if (!authStatus?.redirectUri) return;
    void navigator.clipboard.writeText(authStatus.redirectUri);
    setCopiedRedirect(true);
    window.setTimeout(() => setCopiedRedirect(false), 1800);
  };

  const isConnected = Boolean(sessionToken || authStatus?.connected);

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mendeley-modal-title"
        className="bg-white border border-stone-200 rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-[#FBF9F5] flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-[#78350F] text-xs font-bold">
              <BookOpen className="w-4 h-4" />
              <span>الربط المباشر الآمن — Mendeley OAuth 2.0 &amp; Export</span>
            </div>
            <h2 id="mendeley-modal-title" className="font-academic text-xl font-bold text-[#1C1917]">
              الاستيراد المباشر للمراجع من مكتبة Mendeley الشخصية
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

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Mode Switch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-[#EBE6DF]/70 rounded-md">
            <button
              type="button"
              onClick={() => {
                setImportMode('oauth');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded transition-colors cursor-pointer ${
                importMode === 'oauth'
                  ? 'bg-white text-[#1E3A8A] shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>ربط الحساب الشخصي عبر OAuth 2.0</span>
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
              <FileUp className="w-4 h-4" />
              <span>ملف تصدير Mendeley (.bib / .ris / .json)</span>
            </button>
          </div>

          {importMode === 'oauth' ? (
            <div className="p-4 rounded-md border border-stone-200 bg-[#FBF9F5]/80 space-y-4">
              {!isConnected ? (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#1C1917] flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#1E3A8A]" />
                        <span>المصادقة الرسمية لحسابك على Elsevier Mendeley</span>
                      </h3>
                      <p className="text-xs text-stone-600 leading-relaxed">
                        يتم توجيهك عبر نافذة مصادقة رسمية آمنة لقراءة مكتبتك ومجلداتك الشخصية في Mendeley دون تخزين كلمة المرور أو أي رموز وصول داخل المتصفح.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleStartOAuth()}
                      disabled={authorizing || authStatus?.configured === false}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                    >
                      {authorizing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ExternalLink className="w-4 h-4" />
                      )}
                      <span>
                        {authorizing ? 'بانتظار إتمام المصادقة...' : 'ربط حساب Mendeley عبر OAuth'}
                      </span>
                    </button>
                  </div>

                  {authStatus && !authStatus.configured && (
                    <div className="p-3.5 rounded border border-amber-200 bg-amber-50/70 space-y-2 text-xs text-amber-950">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>إعداد مفاتيح OAuth على الخادم مطلوب لتفعيل الربط المباشر</span>
                      </div>
                      <p className="leading-relaxed text-amber-900">
                        أضف متغيري البيئة{' '}
                        <code className="px-1 py-0.5 bg-white border border-amber-200 rounded font-mono text-[11px]">
                          MENDELEY_CLIENT_ID
                        </code>{' '}
                        و{' '}
                        <code className="px-1 py-0.5 bg-white border border-amber-200 rounded font-mono text-[11px]">
                          MENDELEY_CLIENT_SECRET
                        </code>{' '}
                        في لوحة الأسرار (Settings &gt; Secrets)، وسجّل رابط إعادة التوجيه التالي في بوابة مطوري Mendeley:
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded px-2.5 py-1.5">
                        <code dir="ltr" className="text-[11px] font-mono text-stone-800 truncate">
                          {authStatus.redirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyRedirectUri}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-stone-100 rounded cursor-pointer shrink-0"
                        >
                          {copiedRedirect ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedRedirect ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {fallbackAuthUrl && (
                    <div className="p-3 rounded border border-blue-200 bg-blue-50 text-xs text-blue-950 flex items-center justify-between gap-3">
                      <span>افتح صفحة مصادقة Mendeley يدوياً في تبويب جديد:</span>
                      <a
                        href={fallbackAuthUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1E3A8A] text-white rounded font-semibold hover:bg-[#172554]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح بوابة Mendeley</span>
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                        <span>حساب Mendeley متصل: {connectedProfile?.displayName || 'باحث'}</span>
                      </span>
                      {connectedProfile?.email && (
                        <span className="text-stone-500" dir="ltr">
                          {connectedProfile.email}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void fetchMendeleyLibrary(selectedFolderId)}
                        disabled={loadingFetch}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-stone-300 rounded hover:bg-stone-50 cursor-pointer disabled:opacity-50"
                      >
                        {loadingFetch ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>تحديث المكتبة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDisconnect()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>فصل الحساب</span>
                      </button>
                    </div>
                  </div>

                  {libraryResult && libraryResult.folders.length > 0 && (
                    <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center gap-2.5">
                      <label className="text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5">
                        <FolderOpen className="w-3.5 h-3.5 text-[#78350F]" />
                        <span>تصفية بمجلد Mendeley:</span>
                      </label>
                      <select
                        value={selectedFolderId}
                        onChange={(e) => {
                          const nextFolder = e.target.value;
                          setSelectedFolderId(nextFolder);
                          void fetchMendeleyLibrary(nextFolder);
                        }}
                        className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                      >
                        <option value="">كل المراجع في المكتبة</option>
                        {libraryResult.folders.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {folder.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-md border border-stone-200 bg-[#FBF9F5]/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-stone-600 leading-relaxed max-w-2xl">
                  من برنامج أو منصة <span className="font-semibold text-stone-900">Mendeley Reference Manager</span>، حدد المراجع واختر{' '}
                  <span className="font-semibold text-stone-900">Export ← BibTeX (.bib)</span> أو{' '}
                  <span className="font-semibold text-stone-900">RIS (.ris)</span> أو CSL JSON ثم ارفع الملف هنا.
                </p>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".bib,.ris,.json,.txt"
                    onChange={(e) => void handleUploadExportFile(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loadingFetch}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] cursor-pointer disabled:opacity-50"
                  >
                    {loadingFetch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5" />
                    )}
                    <span>اختيار ملف تصدير Mendeley</span>
                  </button>
                </div>
              </div>

              <textarea
                rows={4}
                value={rawExportText}
                onChange={(e) => setRawExportText(e.target.value)}
                dir="ltr"
                placeholder="@article{example2024, title={...}, author={...}, journal={...}, year={2024}, doi={...}}"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-stone-500">
                  {uploadedFileName
                    ? `الملف المحمّل: ${uploadedFileName}`
                    : 'يدعم صيغ .bib و .ris و .json الرسمية'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleParsePastedExport()}
                  disabled={loadingFetch || !rawExportText.trim()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/10 cursor-pointer disabled:opacity-45"
                >
                  تحليل المراجع الملصقة
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-900 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {libraryResult && (
            <div className="space-y-4">
              {/* Projected Balance Bar */}
              <div className="p-3.5 rounded-md border border-stone-200 bg-white space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-stone-900">
                    <Scale className="w-4 h-4 text-[#1E3A8A]" />
                    <span>
                      الأثر المتوقع على توازن المراجع بعد الاستيراد ({toArabicIndic(selectedItems.length)} محدد)
                    </span>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums text-stone-700">
                    <span>
                      عربية:{' '}
                      <strong className="text-[#1E3A8A]">
                        {toArabicIndic(projectedBalance.arabicPct)}٪
                      </strong>
                    </span>
                    <span>
                      أجنبية:{' '}
                      <strong className="text-[#78350F]">
                        {toArabicIndic(projectedBalance.foreignPct)}٪
                      </strong>
                    </span>
                  </div>
                </div>
                <div className="h-2 w-full bg-stone-100 rounded-sm overflow-hidden flex">
                  <div
                    className="h-full bg-[#1E3A8A] transition-all duration-300"
                    style={{ width: `${projectedBalance.arabicPct}%` }}
                  />
                  <div
                    className="h-full bg-[#78350F] transition-all duration-300"
                    style={{ width: `${projectedBalance.foreignPct}%` }}
                  />
                </div>
              </div>

              {/* Filter Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={previewQuery}
                      onChange={(e) => setPreviewQuery(e.target.value)}
                      placeholder="تصفية النتائج بالعنوان أو المؤلف..."
                      className="pr-8 pl-3 py-1.5 text-xs bg-white border border-stone-300 rounded w-56 focus:outline-none focus:border-[#1E3A8A]"
                    />
                  </div>
                  <div className="flex items-center gap-1 text-xs">
                    {(
                      [
                        { id: 'all', label: `الكل (${toArabicIndic(libraryResult.items.length)})` },
                        { id: 'ar', label: 'عربية' },
                        { id: 'foreign', label: 'أجنبية' },
                      ] as const
                    ).map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setLangFilter(chip.id)}
                        className={`px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                          langFilter === chip.id
                            ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                            : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={handleSelectAllVisibleNonDuplicate}
                    className="text-[#1E3A8A] font-semibold hover:underline cursor-pointer"
                  >
                    تحديد جميع المراجع الجديدة
                  </button>
                  <span className="text-stone-300">|</span>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="text-stone-500 hover:text-stone-800 cursor-pointer"
                  >
                    إلغاء التحديد
                  </button>
                </div>
              </div>

              {/* Preview List */}
              {visibleItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-stone-500 border border-stone-200 rounded-md bg-stone-50/50">
                  لا توجد مراجع مطابقة لمعايير التصفية الحالية داخل هذا المجلد.
                </div>
              ) : (
                <div className="border border-stone-200 rounded-md divide-y divide-stone-200 max-h-72 overflow-y-auto bg-white">
                  {visibleItems.map((item) => {
                    const dup = isDuplicateItem(item);
                    const checked = Boolean(selectedKeys[item.mendeleyId]) && !dup;
                    return (
                      <label
                        key={item.mendeleyId}
                        className={`flex items-start gap-3 p-3.5 transition-colors ${
                          dup
                            ? 'bg-stone-50/80 opacity-65 cursor-not-allowed'
                            : 'hover:bg-[#FBF9F5]/70 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={dup}
                          checked={checked}
                          onChange={() => handleToggleItem(item.mendeleyId)}
                          className="mt-1 rounded border-stone-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-stone-100 text-stone-700">
                              {item.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}
                            </span>
                            {item.year && (
                              <span className="text-[11px] font-semibold text-[#78350F] tabular-nums">
                                {item.year}
                              </span>
                            )}
                            {dup && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>موجود مسبقاً في الخزانة</span>
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-bold text-[#1C1917] leading-snug">
                            {item.title}
                          </p>
                          <p className="text-xs text-stone-600">
                            {item.authors}
                            {item.publisherOrJournal ? ` · ${item.publisherOrJournal}` : ''}
                            {item.publicationPlace ? ` · ${item.publicationPlace}` : ''}
                          </p>
                          {item.doiOrUrl && (
                            <div className="text-[11px] text-[#1E3A8A] truncate" dir="ltr">
                              {item.doiOrUrl}
                            </div>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-stone-200 bg-[#FBF9F5] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-stone-600">
            {libraryResult ? (
              <span>
                المصدر: <strong>{libraryResult.libraryLabel}</strong> · جاهز للاستيراد:{' '}
                <strong className="text-[#1E3A8A]">{toArabicIndic(selectedItems.length)}</strong>
              </span>
            ) : (
              <span>اربط حساب Mendeley عبر OAuth 2.0 أو استورد ملف BibTeX/RIS لمعاينة المراجع</span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className="px-4 py-2 text-xs font-semibold text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmImport()}
              disabled={importing || selectedItems.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45"
            >
              {importing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BookOpen className="w-4 h-4" />
              )}
              <span>
                {importing
                  ? 'جارٍ استيراد المراجع...'
                  : `استيراد (${toArabicIndic(selectedItems.length)}) إلى خزانة المشروع`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
