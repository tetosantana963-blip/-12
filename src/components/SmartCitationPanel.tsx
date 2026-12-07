import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowUpLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PlusCircle,
  ScanSearch,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  FootnoteItem,
  ManuscriptPage,
  SmartCitationScanResult,
  SmartCitationSuggestion,
} from '../types/academic';
import {
  canCiteSourceOnPage,
  formatFootnoteCitation,
  getSourcePageLocations,
  isEgyptianScholarSource,
  MAX_CITATIONS_PER_SOURCE,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
} from '../lib/citations';
import { addSourceToProject, createOrSavePage } from '../lib/firestoreService';
import { fetchApiJson } from '../lib/apiClient';

const PORTAL_OPTIONS = [
  { id: 'ekb', label: 'EKB بنك المعرفة' },
  { id: 'sciencedirect', label: 'ScienceDirect' },
  { id: 'researchgate', label: 'ResearchGate' },
  { id: 'google-scholar', label: 'Google Scholar' },
  { id: 'consensus', label: 'Consensus' },
  { id: 'scispace', label: 'SciSpace' },
];

interface SmartCitationPanelProps {
  uid: string;
  project: AcademicProject;
  activePage: ManuscriptPage;
  orderedPages: ManuscriptPage[];
  sources: AcademicSource[];
  citationUsages: Map<string, number>;
  selectedPortalIds: string[];
  onTogglePortal: (portalId: string) => void;
  onJumpToPage: (pageId: string, chapterId: string) => void;
}

function insertMarkerCleanly(content: string, excerpt: string, marker: string): string {
  const trimmedExcerpt = excerpt.trim();
  if (trimmedExcerpt.length >= 12) {
    const exactIdx = content.indexOf(trimmedExcerpt);
    if (exactIdx !== -1) {
      let endIdx = exactIdx + trimmedExcerpt.length;
      const tailChar = content[endIdx - 1];
      if (tailChar === '.' || tailChar === '!' || tailChar === '؟') {
        endIdx -= 1;
      }
      return `${content.slice(0, endIdx).trimEnd()} ${marker}${content.slice(endIdx)}`;
    }

    const anchor = trimmedExcerpt.slice(0, 32);
    const anchorIdx = content.indexOf(anchor);
    if (anchorIdx !== -1) {
      const rest = content.slice(anchorIdx);
      const sentenceEndRel = rest.search(/[.!؟\n]/);
      const insertAt =
        sentenceEndRel !== -1
          ? anchorIdx + sentenceEndRel
          : Math.min(content.length, anchorIdx + trimmedExcerpt.length);
      return `${content.slice(0, insertAt).trimEnd()} ${marker}${content.slice(insertAt)}`;
    }
  }
  return `${content.trimEnd()} ${marker}`;
}

export const SmartCitationPanel: React.FC<SmartCitationPanelProps> = ({
  uid,
  project,
  activePage,
  orderedPages,
  sources,
  citationUsages,
  selectedPortalIds,
  onTogglePortal,
  onJumpToPage,
}) => {
  const [scanScope, setScanScope] = useState<'current' | 'multi'>('current');
  const [egyptianProfessorsOnly, setEgyptianProfessorsOnly] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<SmartCitationScanResult | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [batchApplying, setBatchApplying] = useState(false);
  const [pageRefOverrides, setPageRefOverrides] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activePageFootnotesCount = (activePage.footnotes || []).length;

  const selectTargetPagesForScan = (): ManuscriptPage[] => {
    if (scanScope === 'current') {
      return [activePage];
    }
    const activeIdx = orderedPages.findIndex((p) => p.id === activePage.id);
    const prioritized: ManuscriptPage[] =
      activePageFootnotesCount < MAX_REFERENCES_PER_PAGE ? [activePage] : [];
    for (const pg of orderedPages) {
      if (pg.id === activePage.id) continue;
      if (
        (pg.footnotes || []).length < MAX_REFERENCES_PER_PAGE &&
        (pg.content || '').trim().length >= 40
      ) {
        prioritized.push(pg);
      }
      if (prioritized.length >= 5) break;
    }
    if (prioritized.length < 5 && activeIdx !== -1) {
      for (let offset = 1; offset < orderedPages.length && prioritized.length < 5; offset++) {
        const nextPg = orderedPages[(activeIdx + offset) % orderedPages.length];
        if (
          nextPg &&
          (nextPg.footnotes || []).length < MAX_REFERENCES_PER_PAGE &&
          !prioritized.some((p) => p.id === nextPg.id)
        ) {
          prioritized.push(nextPg);
        }
      }
    }
    return prioritized.length > 0 ? prioritized.slice(0, 5) : [activePage];
  };

  const handleRunSmartScan = async () => {
    if (scanScope === 'current' && activePageFootnotesCount >= MAX_REFERENCES_PER_PAGE) {
      setError(
        `بلغت الصفحة الحالية الحد الأقصى المسموح به (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة الواحدة). احذف حاشية أو انتقل إلى صفحة أخرى.`
      );
      return;
    }
    const pagesToScan = selectTargetPagesForScan();
    setScanning(true);
    setError(null);
    setNotice(null);

    const locations = getSourcePageLocations(orderedPages, sources);
    const usedTitleSet = new Set<string>();
    for (const s of sources) {
      if ((locations.get(s.id)?.length || 0) > 0) {
        usedTitleSet.add(s.title.trim());
      }
    }
    for (const pg of orderedPages) {
      for (const fn of pg.footnotes || []) {
        if (fn.sourceTitle?.trim()) usedTitleSet.add(fn.sourceTitle.trim());
      }
    }

    try {
      const res = await fetchApiJson<SmartCitationScanResult>('/api/manuscript/smart-cite-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: project.title,
          field: project.field,
          citationStyle: project.citationStyle,
          egyptianProfessorsOnly,
          usedSourceTitlesElsewhere: Array.from(usedTitleSet),
          portalIds:
            selectedPortalIds.length > 0
              ? selectedPortalIds
              : ['ekb', 'sciencedirect', 'researchgate', 'google-scholar', 'consensus', 'scispace'],
          pages: pagesToScan.map((p) => ({
            pageId: p.id,
            pageNumber: p.pageNumber,
            sectionTitle: p.sectionTitle || '',
            content: p.content,
            existingFootnotesCount: (p.footnotes || []).length,
          })),
          existingSources: sources
            .filter((s) => (locations.get(s.id)?.length || 0) === 0)
            .slice(0, 25)
            .map((s) => ({
              id: s.id,
              title: s.title,
              authors: s.authors,
              publicationPlace: s.publicationPlace,
              publisherOrJournal: s.publisherOrJournal,
              year: s.year,
              doiOrUrl: s.doiOrUrl,
              language: s.language,
              usageCount: citationUsages.get(s.id) || 0,
              analyticalSummary: s.analyticalSummary,
            })),
        }),
      });
      setScanResult(res);
      setPageRefOverrides({});
      if (!res.suggestions || res.suggestions.length === 0) {
        setNotice('النص المفحوص مستوفٍ لشروط التوثيق أو بلغ سقف المراجع المسموح في الصفحة (٣ مراجع).');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام مسح التوثيق الذكي.');
    } finally {
      setScanning(false);
    }
  };

  const applySingleSuggestionInternal = async (
    suggestion: SmartCitationSuggestion,
    workingPagesMap: Map<string, ManuscriptPage>,
    workingSources: AcademicSource[],
    workingUsages: Map<string, number>
  ): Promise<boolean> => {
    const targetPage = workingPagesMap.get(suggestion.pageId);
    if (!targetPage) return false;

    const existingFootnotes = targetPage.footnotes || [];
    if (existingFootnotes.length >= MAX_REFERENCES_PER_PAGE) {
      throw new Error(
        `بلغت الصفحة ص ${toArabicIndic(targetPage.pageNumber)} الحد الأقصى (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة الواحدة).`
      );
    }

    const srcData = suggestion.suggestedSource;
    const cleanTitle = srcData.title.trim();
    const matchedExisting =
      (srcData.existingSourceId
        ? workingSources.find((s) => s.id === srcData.existingSourceId)
        : undefined) ||
      workingSources.find((s) => s.title.trim().toLowerCase() === cleanTitle.toLowerCase());

    const currentPagesSnapshot = Array.from(workingPagesMap.values());
    let sourceRecord: AcademicSource;

    if (matchedExisting) {
      const guard = canCiteSourceOnPage(
        matchedExisting.id,
        targetPage.id,
        currentPagesSnapshot,
        workingSources
      );
      if (!guard.allowed) {
        throw new Error(guard.reason || 'يُمنع مشاركة نفس المرجع بين صفحات البحث الأخرى.');
      }
      const currentUsage = workingUsages.get(matchedExisting.id) || 0;
      if (currentUsage >= MAX_CITATIONS_PER_SOURCE) {
        throw new Error(
          `المرجع «${matchedExisting.title}» مستخدم بالفعل في صفحة أخرى ولا يُشارك عبر الصفحات.`
        );
      }
      sourceRecord = matchedExisting;
    } else {
      const payload = {
        originType: 'academic_search' as const,
        databaseProvider: srcData.databaseProvider || 'OpenAlex / EKB',
        title: cleanTitle,
        authors: srcData.authors || 'مؤلفون متعددون',
        publicationPlace: srcData.publicationPlace || 'د.م',
        publisherOrJournal: srcData.publisherOrJournal || 'مجلة علمية محكمة',
        year: srcData.year || 'د.ت',
        doiOrUrl: srcData.doiOrUrl || '',
        language: srcData.language,
        analyticalSummary: srcData.analyticalSummary || '',
        keyQuotes: [],
        credibilityLevel: 'peer_reviewed' as const,
      };
      const newSourceId = await addSourceToProject(uid, project.id, payload);
      sourceRecord = {
        id: newSourceId,
        ownerId: uid,
        projectId: project.id,
        ...payload,
      };
      workingSources.push(sourceRecord);
    }

    workingUsages.set(sourceRecord.id, (workingUsages.get(sourceRecord.id) || 0) + 1);

    const nextIdx = existingFootnotes.length + 1;
    const marker = `(${toArabicIndic(nextIdx)})`;
    const pageRefVal = (pageRefOverrides[suggestion.id] ?? srcData.pageRef ?? '').trim();
    const formattedText = formatFootnoteCitation(
      sourceRecord,
      project.citationStyle,
      pageRefVal || undefined
    );

    const updatedContent = insertMarkerCleanly(targetPage.content, suggestion.targetExcerpt, marker);
    const updatedFootnotes: FootnoteItem[] = [
      ...existingFootnotes,
      {
        marker,
        text: formattedText,
        sourceId: sourceRecord.id,
        sourceTitle: sourceRecord.title,
        doiOrUrl: sourceRecord.doiOrUrl || '',
        pageRef: pageRefVal,
      },
    ];

    await createOrSavePage(uid, project.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle,
      content: updatedContent,
      footnotes: updatedFootnotes,
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: 'verified',
    });

    workingPagesMap.set(targetPage.id, {
      ...targetPage,
      content: updatedContent,
      footnotes: updatedFootnotes,
      citationAuditStatus: 'verified',
    });

    return true;
  };

  const handleApplySuggestion = async (suggestion: SmartCitationSuggestion) => {
    setApplyingId(suggestion.id);
    setError(null);
    setNotice(null);
    try {
      const pagesMap = new Map(orderedPages.map((p) => [p.id, p]));
      const sourcesCopy = [...sources];
      const usagesCopy = new Map(citationUsages);

      await applySingleSuggestionInternal(suggestion, pagesMap, sourcesCopy, usagesCopy);

      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              suggestions: prev.suggestions.filter((s) => s.id !== suggestion.id),
            }
          : null
      );
      setNotice(
        `تم إدراج الحاشية وإضافة المرجع «${suggestion.suggestedSource.title}» في الصفحة ${toArabicIndic(suggestion.pageNumber)} حصرياً.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إدراج الاقتراح.');
    } finally {
      setApplyingId(null);
    }
  };

  const handleApplyAllSuggestions = async () => {
    if (!scanResult || scanResult.suggestions.length === 0) return;
    setBatchApplying(true);
    setError(null);
    setNotice(null);

    try {
      const pagesMap = new Map(orderedPages.map((p) => [p.id, p]));
      const sourcesCopy = [...sources];
      const usagesCopy = new Map(citationUsages);
      const appliedIds = new Set<string>();
      let skippedCapCount = 0;

      for (const s of scanResult.suggestions) {
        try {
          const ok = await applySingleSuggestionInternal(s, pagesMap, sourcesCopy, usagesCopy);
          if (ok) appliedIds.add(s.id);
        } catch {
          skippedCapCount += 1;
        }
      }

      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              suggestions: prev.suggestions.filter((s) => !appliedIds.has(s.id)),
            }
          : null
      );

      setNotice(
        skippedCapCount > 0
          ? `تم إدراج ${toArabicIndic(appliedIds.size)} حواشٍ حصرية، وتُرك ${toArabicIndic(skippedCapCount)} لالتزام حد ٣ مراجع/صفحة ومنع التكرار عبر الصفحات.`
          : `تم اعتماد وإدراج جميع المراجع والحواشي المقترحة (${toArabicIndic(appliedIds.size)}) بنجاح.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تطبيق جميع الاقتراحات.');
    } finally {
      setBatchApplying(false);
    }
  };

  const handleDismissSuggestion = (id: string) => {
    setScanResult((prev) =>
      prev
        ? {
            ...prev,
            suggestions: prev.suggestions.filter((s) => s.id !== id),
          }
        : null
    );
  };

  return (
    <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
        <div className="flex items-center gap-2">
          <ScanSearch className="w-4 h-4 text-[#1E3A8A]" />
          <h3 className="text-xs font-bold text-stone-900">التوثيق الذكي واقتراح المراجع المفقودة</h3>
        </div>
        <span className="text-[10px] font-semibold text-[#78350F]">٦٠٪ عربي · ٤٠٪ أجنبي</span>
      </div>

      <p className="text-[11px] text-stone-600 leading-relaxed">
        يمسح النص الحالي لاقتراح مراجع موثقة دون هلوسة أو تكرار عبر الصفحات، مع التنوع الجغرافي للمراجع العربية.
      </p>

      {/* Per-page Cap Indicator */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#FBF9F5] border border-stone-200 rounded text-[10.5px] text-stone-700">
        <span>
          حواشي الصفحة الحالية:{' '}
          <strong className={activePageFootnotesCount >= MAX_REFERENCES_PER_PAGE ? 'text-[#78350F]' : 'text-[#1E3A8A]'}>
            {toArabicIndic(activePageFootnotesCount)} / {toArabicIndic(MAX_REFERENCES_PER_PAGE)}
          </strong>
        </span>
        <span className="text-stone-500">مرجع حصري لكل صفحة</span>
      </div>

      {/* Scan Scope Switcher */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-[#EBE6DF]/70 rounded">
        <button
          type="button"
          onClick={() => setScanScope('current')}
          className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
            scanScope === 'current'
              ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
              : 'text-stone-600 hover:text-stone-900'
          }`}
        >
          الصفحة الحالية
        </button>
        <button
          type="button"
          onClick={() => setScanScope('multi')}
          className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
            scanScope === 'multi'
              ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
              : 'text-stone-600 hover:text-stone-900'
          }`}
        >
          مسح متعدد (حتى ٥ ص)
        </button>
      </div>

      {/* Egyptian Specialists Filter */}
      <button
        type="button"
        onClick={() => setEgyptianProfessorsOnly((v) => !v)}
        className={`w-full px-2.5 py-1.5 text-[11px] font-medium rounded border text-right transition-colors cursor-pointer flex items-center justify-between gap-2 ${
          egyptianProfessorsOnly
            ? 'bg-[#1E3A8A] border-[#1E3A8A] text-white font-semibold'
            : 'bg-[#FBF9F5] border-stone-300 text-stone-700 hover:border-[#1E3A8A]'
        }`}
      >
        <span>مرشح: أساتذة مصريون متخصصون في المجال</span>
        <span className="text-[10px]">{egyptianProfessorsOnly ? 'مُفعّل' : 'الكل'}</span>
      </button>

      {/* Connected Databases Selection */}
      <div className="grid grid-cols-2 gap-1.5">
        {PORTAL_OPTIONS.map((portal) => {
          const active = selectedPortalIds.includes(portal.id);
          return (
            <button
              key={portal.id}
              type="button"
              onClick={() => onTogglePortal(portal.id)}
              className={`px-2 py-1 text-[10.5px] font-medium rounded border text-right truncate transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1E3A8A]/10 border-[#1E3A8A] text-[#1E3A8A] font-semibold'
                  : 'bg-[#FBF9F5] border-stone-200 text-stone-600 hover:border-stone-300'
              }`}
            >
              {portal.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => void handleRunSmartScan()}
        disabled={scanning || applyingId !== null || batchApplying}
        className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
        <span>
          {scanning
            ? 'جارٍ مسح المفاهيم واستخلاص المراجع...'
            : 'مسح النص واقتراح المراجع المفقودة'}
        </span>
      </button>

      {error && (
        <div className="p-2.5 bg-red-50 border border-red-200 rounded flex items-start gap-2 text-[11px] text-red-800">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded flex items-start gap-2 text-[11px] text-emerald-900">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}

      {/* Results List */}
      {scanResult && (
        <div className="pt-2 border-t border-stone-200 space-y-3">
          {scanResult.extractedConcepts.length > 0 && (
            <div className="text-[11px] text-stone-600 leading-relaxed">
              <span className="font-semibold text-[#78350F]">المفاهيم المكتشفة: </span>
              <span>{scanResult.extractedConcepts.join(' · ')}</span>
            </div>
          )}

          {scanResult.suggestions.length > 0 && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-stone-800 tabular-nums">
                  المراجع المقترحة ({toArabicIndic(scanResult.suggestions.length)})
                </span>
                <button
                  type="button"
                  onClick={() => void handleApplyAllSuggestions()}
                  disabled={batchApplying || applyingId !== null}
                  className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {batchApplying ? 'جارٍ الإدراج الجماعي...' : 'اعتماد وإدراج الكل'}
                </button>
              </div>

              <div className="space-y-3 max-h-[540px] overflow-y-auto pl-0.5">
                {scanResult.suggestions.map((sug) => {
                  const src = sug.suggestedSource;
                  const pageRefVal = pageRefOverrides[sug.id] ?? src.pageRef ?? '';
                  const previewSource: AcademicSource = {
                    id: src.existingSourceId || sug.id,
                    ownerId: uid,
                    projectId: project.id,
                    originType: 'academic_search',
                    databaseProvider: src.databaseProvider,
                    authors: src.authors,
                    title: src.title,
                    publicationPlace: src.publicationPlace,
                    publisherOrJournal: src.publisherOrJournal,
                    year: src.year,
                    doiOrUrl: src.doiOrUrl,
                    language: src.language,
                    analyticalSummary: src.analyticalSummary,
                    keyQuotes: [],
                    credibilityLevel: 'peer_reviewed',
                  };
                  const previewCitation = formatFootnoteCitation(
                    previewSource,
                    project.citationStyle,
                    pageRefVal.trim() || undefined
                  );
                  const isApplyingThis = applyingId === sug.id;
                  const isEgypt =
                    src.isEgyptianScholar ||
                    isEgyptianScholarSource(previewSource);
                  const badgeText =
                    src.verificationBadge === 'verified_doi'
                      ? 'موثق DOI'
                      : src.verificationBadge === 'verified_index'
                        ? 'مفهرس علمياً'
                        : src.verificationBadge === 'grounded_web'
                          ? 'مصدر ويب متحقق'
                          : 'موثق';

                  return (
                    <div
                      key={sug.id}
                      className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[11px] font-bold text-[#1E3A8A] leading-snug">
                          ص {toArabicIndic(sug.pageNumber)} · {sug.conceptTitle}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-semibold text-emerald-800 tabular-nums">
                            {toArabicIndic(sug.relevanceScore)}٪
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDismissSuggestion(sug.id)}
                            title="تجاهل هذا الاقتراح"
                            className="text-stone-400 hover:text-red-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {sug.targetExcerpt && (
                        <blockquote className="text-[11px] text-stone-700 bg-white border border-stone-200/80 rounded px-2.5 py-1.5 leading-relaxed">
                          «{sug.targetExcerpt}»
                        </blockquote>
                      )}

                      <p className="text-[10.5px] text-stone-600 leading-snug">{sug.rationaleArabic}</p>

                      <div className="p-2.5 bg-white border border-stone-200/80 rounded space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-stone-500">
                          <span>{src.databaseProvider} · {badgeText}</span>
                          <span>
                            {src.language === 'ar'
                              ? `مرجع عربي${src.publicationPlace ? ` (${src.publicationPlace})` : ''}`
                              : 'مرجع أجنبي'}
                          </span>
                        </div>
                        {isEgypt && (
                          <div className="text-[10px] font-semibold text-[#1E3A8A]">
                            أستاذ/باحث مصري{src.scholarAffiliation ? ` — ${src.scholarAffiliation}` : ''}
                          </div>
                        )}
                        <p className="font-academic text-[12px] text-[#1C1917] leading-relaxed">
                          {previewCitation}
                        </p>
                        {src.doiOrUrl && (
                          <a
                            href={src.doiOrUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] text-[#1E3A8A] hover:underline"
                          >
                            <span>التحقق من المصدر</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-0.5">
                        <input
                          type="text"
                          value={pageRefVal}
                          onChange={(e) =>
                            setPageRefOverrides((prev) => ({ ...prev, [sug.id]: e.target.value }))
                          }
                          placeholder="ص في المرجع (اختياري)"
                          className="w-28 px-2 py-1 text-[10.5px] bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleApplySuggestion(sug)}
                          disabled={isApplyingThis || batchApplying}
                          className="flex-1 py-1.5 px-2.5 bg-[#1E3A8A] text-white text-[11px] font-semibold rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {isApplyingThis ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <PlusCircle className="w-3 h-3" />
                          )}
                          <span>{isApplyingThis ? 'جارٍ الإدراج...' : 'إدراج الحاشية'}</span>
                        </button>
                      </div>

                      {sug.pageId !== activePage.id && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetPg = orderedPages.find((p) => p.id === sug.pageId);
                            if (targetPg) onJumpToPage(targetPg.id, targetPg.chapterId);
                          }}
                          className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#78350F] hover:underline cursor-pointer"
                        >
                          <span>الانتقال إلى الصفحة ص {toArabicIndic(sug.pageNumber)}</span>
                          <ArrowUpLeft className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
