import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  AlternativeSourceSuggestion,
  AlternativeSourcesResponse,
  CitationStyle,
  NearLimitCitationWarning,
  OverusedCitationAlert,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface RepeatedCitationAlertPanelProps {
  projectTitle: string;
  field: string;
  citationStyle: CitationStyle;
  existingTitles: string[];
  neededLanguageBias: 'ar' | 'foreign' | 'balanced';
  alerts: OverusedCitationAlert[];
  nearLimitSources?: NearLimitCitationWarning[];
  externalTrigger?: { alertKey: string; autoDiscover: boolean; seq: number } | null;
  activePageId?: string | null;
  onJumpToPage: (pageId: string, chapterId: string) => void;
  onReplaceOccurrenceWithLibrarySource: (
    alert: OverusedCitationAlert,
    occurrenceIndex: number,
    existingSourceId: string
  ) => Promise<void>;
  onAddDiscoveredSource: (
    alt: AlternativeSourceSuggestion,
    replaceTarget?: { alert: OverusedCitationAlert; occurrenceIndex: number }
  ) => Promise<void>;
  onOpenAcademicSearch: () => void;
}

export const RepeatedCitationAlertPanel: React.FC<RepeatedCitationAlertPanelProps> = ({
  projectTitle,
  field,
  existingTitles,
  neededLanguageBias,
  alerts,
  nearLimitSources = [],
  externalTrigger,
  activePageId,
  onJumpToPage,
  onReplaceOccurrenceWithLibrarySource,
  onAddDiscoveredSource,
  onOpenAcademicSearch,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const lastHandledTriggerSeqRef = useRef<number>(0);
  const [expanded, setExpanded] = useState(false);
  const [selectedOccurrenceByAlert, setSelectedOccurrenceByAlert] = useState<Record<string, number>>({});
  const [discoveredByAlert, setDiscoveredByAlert] = useState<
    Record<string, { items: AlternativeSourceSuggestion[]; summary: string }>
  >({});
  const [loadingAlertKey, setLoadingAlertKey] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const totalExcessCitations = useMemo(
    () => alerts.reduce((sum, a) => sum + a.citationCount, 0),
    [alerts]
  );

  useEffect(() => {
    if (!externalTrigger || externalTrigger.seq <= lastHandledTriggerSeqRef.current) return;
    lastHandledTriggerSeqRef.current = externalTrigger.seq;
    setExpanded(true);
    window.setTimeout(() => {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    if (externalTrigger.autoDiscover) {
      const targetAlert = alerts.find((a) => a.canonicalKey === externalTrigger.alertKey) || alerts[0];
      if (targetAlert) {
        void handleDiscoverDiverseAlternatives(targetAlert);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalTrigger, alerts]);

  if (alerts.length === 0) return null;

  const getChosenOccurrenceIndex = (alert: OverusedCitationAlert): number => {
    const saved = selectedOccurrenceByAlert[alert.canonicalKey];
    if (typeof saved === 'number' && saved >= 0 && saved < alert.occurrences.length) {
      return saved;
    }
    // Prefer an occurrence on the currently active page, otherwise default to the 4th+ occurrence
    if (activePageId) {
      const onActiveIdx = alert.occurrences.findIndex((o) => o.pageId === activePageId);
      if (onActiveIdx !== -1) return onActiveIdx;
    }
    return Math.max(0, alert.occurrences.length - 1);
  };

  const handleDiscoverDiverseAlternatives = async (alert: OverusedCitationAlert) => {
    setLoadingAlertKey(alert.canonicalKey);
    setLocalError(null);
    setLocalNotice(null);
    setExpanded(true);
    try {
      const res = await fetchApiJson<AlternativeSourcesResponse>(
        '/api/manuscript/alternative-sources',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle,
            field,
            overusedTitle: alert.title,
            overusedAuthors: alert.authors,
            overusedLanguage: alert.language,
            existingTitles,
            neededLanguageBias,
            pageExcerpts: alert.occurrences.slice(0, 3).map((o) => o.excerpt),
          }),
        }
      );
      setDiscoveredByAlert((prev) => ({
        ...prev,
        [alert.canonicalKey]: {
          items: res.alternatives || [],
          summary: res.searchSummary || '',
        },
      }));
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'تعذر جلب مصادر بديلة حالياً؛ يمكنك اختيار مرجع غير مستخدم من خزانة المشروع أو استخدام محرك البحث.'
      );
    } finally {
      setLoadingAlertKey(null);
    }
  };

  const handleReplaceFromLibrary = async (
    alert: OverusedCitationAlert,
    occurrenceIndex: number,
    existingSourceId: string,
    altTitle: string
  ) => {
    const key = `lib:${alert.canonicalKey}:${existingSourceId}`;
    setBusyActionKey(key);
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onReplaceOccurrenceWithLibrarySource(alert, occurrenceIndex, existingSourceId);
      const pgNum = alert.occurrences[occurrenceIndex]?.pageNumber;
      setLocalNotice(
        `تم تنويع التوثيق واستبدال التكرار في ص ${toArabicIndic(pgNum || 1)} بالمرجع البديل «${altTitle}».`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر استبدال المرجع في الصفحة المحددة.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleAddOrReplaceDiscovered = async (
    alert: OverusedCitationAlert,
    occurrenceIndex: number,
    alt: AlternativeSourceSuggestion,
    shouldReplace: boolean
  ) => {
    const key = `disc:${alert.canonicalKey}:${alt.title}:${shouldReplace ? 'rep' : 'add'}`;
    setBusyActionKey(key);
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onAddDiscoveredSource(
        alt,
        shouldReplace ? { alert, occurrenceIndex } : undefined
      );
      const pgNum = alert.occurrences[occurrenceIndex]?.pageNumber;
      setLocalNotice(
        shouldReplace
          ? `تمت إضافة «${alt.title}» إلى خزانة المصادر واستبداله تلقائياً في الصفحة ص ${toArabicIndic(pgNum || 1)}.`
          : `تمت إضافة المرجع البديل «${alt.title}» إلى خزانة مصادر المشروع.`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر حفظ المصدر البديل في المشروع.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const leadAlert = alerts[0];

  return (
    <section
      ref={panelRef}
      id="repeated-citation-alert-panel"
      aria-label="تنبيه تكرار اقتباس المراجع واقتراح البدائل"
      className="no-print bg-[#FBF9F5] border border-amber-300 rounded-md overflow-hidden"
    >
      {/* Top Alert Strip */}
      <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 text-[#78350F] shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-bold text-[#1C1917] tabular-nums">
              تنبيه جودة التنوع المرجعي: رُصد{' '}
              {alerts.length === 1
                ? 'مرجع واحد تكرر اقتباسه'
                : `${toArabicIndic(alerts.length)} مراجع تكرر اقتباسها`}{' '}
              أكثر من ٣ مرات في البحث ({toArabicIndic(totalExcessCitations)} استشهادات إجمالاً)
            </div>
            <p className="text-[11px] text-stone-700 truncate">
              أكثرها تكراراً: <strong className="text-[#78350F]">{leadAlert.title}</strong> · مقتبس{' '}
              <span className="tabular-nums font-semibold">
                {toArabicIndic(leadAlert.citationCount)}
              </span>{' '}
              مرات (صفحات:{' '}
              <span className="tabular-nums">
                {Array.from(new Set(leadAlert.occurrences.map((o) => o.pageNumber)))
                  .map((n) => `ص ${toArabicIndic(n)}`)
                  .join('، ')}
              </span>
              ) — يُوصى بتنويع المصادر لضمان رصانة البحث العلمي.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDiscoverDiverseAlternatives(leadAlert)}
            disabled={loadingAlertKey !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {loadingAlertKey === leadAlert.canonicalKey ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>اقتراح مصادر بديلة متنوعة</span>
          </button>

          <button
            type="button"
            onClick={onOpenAcademicSearch}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#78350F] bg-white border border-stone-300 rounded hover:border-[#78350F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>محرك البحث</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-stone-700 bg-white border border-stone-200 rounded hover:bg-stone-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{expanded ? 'طي التفاصيل' : `عرض التفاصيل (${toArabicIndic(alerts.length)})`}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Interactive Workspace */}
      {expanded && (
        <div className="border-t border-amber-200 bg-white p-4 space-y-4">
          {localNotice && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{localNotice}</span>
            </div>
          )}

          {localError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-900">
              {localError}
            </div>
          )}

          <div className="space-y-4">
            {alerts.map((alert) => {
              const chosenIdx = getChosenOccurrenceIndex(alert);
              const chosenOcc = alert.occurrences[chosenIdx] || alert.occurrences[0];
              const discovered = discoveredByAlert[alert.canonicalKey];
              const isDiscovering = loadingAlertKey === alert.canonicalKey;

              return (
                <div
                  key={alert.canonicalKey}
                  className="border border-stone-200 rounded-md p-4 bg-[#FBF9F5]/60 space-y-3.5"
                >
                  {/* Repeated Reference Header */}
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-stone-200 pb-3">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[#78350F] tabular-nums">
                        مكرر {toArabicIndic(alert.citationCount)} مرات في البحث ·{' '}
                        {alert.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}
                        {alert.year ? ` · ${alert.year}` : ''}
                      </div>
                      <h3 className="font-academic text-base font-bold text-[#1C1917] leading-snug">
                        {alert.title}
                      </h3>
                      <p className="text-xs text-stone-600">
                        {alert.authors}
                        {alert.publisherOrJournal ? ` · ${alert.publisherOrJournal}` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDiscoverDiverseAlternatives(alert)}
                      disabled={isDiscovering}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isDiscovering ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isDiscovering
                          ? 'جارٍ ترشيح مصادر متنوعة...'
                          : discovered
                            ? 'تحديث المصادر البديلة'
                            : 'جلب بدائل متنوعة من القواعد'}
                      </span>
                    </button>
                  </div>

                  {/* Clickable Occurrences Strip + Target Page Picker */}
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-stone-700 ml-1">مواضع التكرار:</span>
                      {alert.occurrences.map((occ, idx) => {
                        const isTarget = idx === chosenIdx;
                        return (
                          <div key={`${occ.pageId}-${idx}`} className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedOccurrenceByAlert((prev) => ({
                                  ...prev,
                                  [alert.canonicalKey]: idx,
                                }))
                              }
                              className={`px-2 py-1 text-[11px] rounded border tabular-nums transition-colors cursor-pointer ${
                                isTarget
                                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A] font-semibold'
                                  : 'bg-white text-stone-700 border-stone-300 hover:border-[#1E3A8A]'
                              }`}
                            >
                              ص {toArabicIndic(occ.pageNumber)}{' '}
                              {occ.sourceLocation === 'inline' ? '(متن)' : '(حاشية)'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onJumpToPage(occ.pageId, occ.chapterId)}
                              title={`الانتقال إلى الصفحة ص ${toArabicIndic(occ.pageNumber)}`}
                              className="p-1 text-stone-400 hover:text-[#1E3A8A] cursor-pointer"
                            >
                              <ArrowUpLeft className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {chosenOcc && (
                      <span className="text-[11px] text-stone-600 tabular-nums">
                        الصفحة المستهدفة للاستبدال: <strong>ص {toArabicIndic(chosenOcc.pageNumber)}</strong>
                      </span>
                    )}
                  </div>

                  {/* Tier A: Ready Library Alternatives */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#1C1917]">
                      ١. بدائل متنوعة متاحة فوراً في خزانة المشروع ({toArabicIndic(alert.libraryAlternatives.length)})
                    </div>

                    {alert.libraryAlternatives.length === 0 ? (
                      <p className="text-[11px] text-stone-600 bg-white border border-stone-200 rounded p-2.5">
                        لا توجد مراجع غير مستخدمة في خزانة المشروع حالياً؛ اضغط على «جلب بدائل متنوعة من القواعد» لترشيح مراجع محكمة جديدة ومختلفة المؤلفين.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {alert.libraryAlternatives.map((alt) => {
                          const repKey = `lib:${alert.canonicalKey}:${alt.existingSourceId}`;
                          const isBusy = busyActionKey === repKey;
                          return (
                            <div
                              key={alt.existingSourceId}
                              className="bg-white border border-stone-200 rounded p-3 flex flex-col justify-between space-y-2.5"
                            >
                              <div className="space-y-1">
                                <div className="text-[10.5px] font-semibold text-emerald-800">
                                  {alt.diversityRationale}
                                </div>
                                <div className="text-xs font-bold text-[#1C1917] line-clamp-2 leading-snug">
                                  {alt.title}
                                </div>
                                <div className="text-[11px] text-stone-600 truncate">
                                  {alt.authors} {alt.year ? `· ${alt.year}` : ''}
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={isBusy || !alt.existingSourceId || !chosenOcc}
                                onClick={() =>
                                  alt.existingSourceId &&
                                  void handleReplaceFromLibrary(
                                    alert,
                                    chosenIdx,
                                    alt.existingSourceId,
                                    alt.title
                                  )
                                }
                                className="w-full py-1.5 px-2.5 text-[11px] font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isBusy
                                  ? 'جارٍ الاستبدال...'
                                  : `استبدال التكرار في ص ${toArabicIndic(chosenOcc?.pageNumber || 1)}`}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Tier B: Discovered External Diverse Alternatives */}
                  {discovered && (
                    <div className="space-y-2 pt-2 border-t border-stone-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#1E3A8A]">
                          ٢. مصادر بديلة متنوعة مقترحة من القواعد العلمية
                        </span>
                        <span className="text-[11px] text-stone-500">{discovered.summary}</span>
                      </div>

                      {discovered.items.length === 0 ? (
                        <p className="text-[11px] text-stone-600 bg-white border border-stone-200 rounded p-2.5">
                          لم تتوفر بدائل إضافية من الاستعلام الآلي؛ يمكنك استخدام محرك البحث الأكاديمي لاختيار مراجع متخصصة.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {discovered.items.map((alt) => {
                            const addKey = `disc:${alert.canonicalKey}:${alt.title}:add`;
                            const repKey = `disc:${alert.canonicalKey}:${alt.title}:rep`;
                            const isAdding = busyActionKey === addKey;
                            const isReplacing = busyActionKey === repKey;
                            return (
                              <div
                                key={`${alt.title}-${alt.doiOrUrl}`}
                                className="bg-white border border-stone-200 rounded p-3 flex flex-col justify-between space-y-2.5"
                              >
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-stone-500">
                                    <span className="font-semibold text-[#78350F]">
                                      {alt.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'} · {alt.diversityRationale}
                                    </span>
                                    {alt.year && <span className="tabular-nums">{alt.year}</span>}
                                  </div>
                                  <div className="font-academic text-sm font-bold text-[#1C1917] leading-snug">
                                    {alt.title}
                                  </div>
                                  <div className="text-[11px] text-stone-600">
                                    {alt.authors}
                                    {alt.publisherOrJournal ? ` · ${alt.publisherOrJournal}` : ''}
                                  </div>
                                  {alt.doiOrUrl && (
                                    <a
                                      href={alt.doiOrUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[10.5px] text-[#1E3A8A] hover:underline truncate max-w-full"
                                    >
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                      <span dir="ltr" className="truncate">
                                        {alt.doiOrUrl}
                                      </span>
                                    </a>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={isAdding || isReplacing || !chosenOcc}
                                    onClick={() =>
                                      void handleAddOrReplaceDiscovered(alert, chosenIdx, alt, true)
                                    }
                                    className="flex-1 py-1.5 px-2.5 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    {isReplacing
                                      ? 'جارٍ الاستبدال...'
                                      : `إضافة واستبدال في ص ${toArabicIndic(chosenOcc?.pageNumber || 1)}`}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isAdding || isReplacing}
                                    onClick={() =>
                                      void handleAddOrReplaceDiscovered(alert, chosenIdx, alt, false)
                                    }
                                    className="inline-flex items-center gap-1 py-1.5 px-2.5 text-[11px] font-semibold text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:border-[#1E3A8A] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>{isAdding ? 'جارٍ الحفظ...' : 'إضافة للخزانة'}</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {nearLimitSources.length > 0 && (
            <div className="pt-2 border-t border-stone-200 text-[11px] text-stone-600 flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#78350F]">
                مراجع عند الحد الأقصى (٣ مرات — أي اقتباس إضافي سيُفعّل التنبيه):
              </span>
              <span className="text-stone-700">
                {nearLimitSources
                  .slice(0, 4)
                  .map(
                    (s) =>
                      `${s.title} (${s.pageNumbers.map((n) => `ص ${toArabicIndic(n)}`).join('، ')})`
                  )
                  .join(' · ')}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
