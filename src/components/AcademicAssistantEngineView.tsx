import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookCheck,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  Globe2,
  Landmark,
  Layers,
  Library,
  Loader2,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AcademicAssistantChapterScan,
  AcademicAssistantGap,
  AcademicAssistantSourceProposal,
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
  RepositoryKind,
} from '../types/academic';
import { fetchApiJson } from '../lib/apiClient';
import { formatSourceCitation, getCitationStyleShortLabel, toArabicIndic } from '../lib/citations';
import { countArabicWords } from '../lib/versionDiff';

interface AcademicAssistantEngineViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  activeChapterId?: string | null;
  displayPageNumById: Map<string, number>;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onAddSource: (
    input: Omit<AcademicSource, 'id' | 'ownerId' | 'projectId' | 'createdAt' | 'updatedAt'>
  ) => Promise<string>;
  onLinkAndCiteInChapter: (
    proposal: AcademicAssistantSourceProposal,
    existingSourceId?: string
  ) => Promise<void>;
  onOpenPortalsHub?: () => void;
}

const ASSISTANT_CACHE_PREFIX = 'mishkat_assistant_engine_v1_';

const REPOSITORY_KIND_LABELS: Record<RepositoryKind, string> = {
  database: 'قواعد البيانات المحكّمة',
  university: 'مستودعات الجامعات',
  library: 'المكتبات والفهارس العالمية',
  heritage: 'المكتبات التراثية والمخطوطات',
};

const GAP_TYPE_LABELS: Record<AcademicAssistantGap['gapType'], string> = {
  citation_deficit: 'نقص الإسناد التوثيقي',
  comparative_literature: 'نقص الدراسات المقارنة الدولية',
  methodological: 'فجوة منهجية أو نظرية',
  heritage_origin: 'تأصيل تراثي أو مخطوطاتي مطلوب',
  empirical_support: 'تعزيز الأدلة والنتائج التجريبية',
};

function computeChapterFingerprint(chapterId: string, chapterPages: ManuscriptPage[]): string {
  const words = chapterPages.reduce((sum, pg) => sum + countArabicWords(pg.content || ''), 0);
  const fns = chapterPages.reduce((sum, pg) => sum + (pg.footnotes?.length || 0), 0);
  return `${chapterId}:${chapterPages.length}:${words}:${fns}`;
}

function loadCachedChapterScan(projectId: string, chapterId: string): AcademicAssistantChapterScan | null {
  if (!projectId || !chapterId) return null;
  try {
    const raw = localStorage.getItem(`${ASSISTANT_CACHE_PREFIX}${projectId}_${chapterId}`);
    return raw ? (JSON.parse(raw) as AcademicAssistantChapterScan) : null;
  } catch {
    return null;
  }
}

function saveCachedChapterScan(projectId: string, chapterId: string, scan: AcademicAssistantChapterScan): void {
  try {
    localStorage.setItem(`${ASSISTANT_CACHE_PREFIX}${projectId}_${chapterId}`, JSON.stringify(scan));
  } catch {
    // ignore storage quota errors
  }
}

export const AcademicAssistantEngineView: React.FC<AcademicAssistantEngineViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  activeChapterId,
  displayPageNumById,
  onJumpToPage,
  onAddSource,
  onLinkAndCiteInChapter,
  onOpenPortalsHub,
}) => {
  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const chapterStats = useMemo(() => {
    return sortedChapters.map((ch) => {
      const chPages = pages
        .filter((pg) => pg.chapterId === ch.id)
        .sort((a, b) => a.pageNumber - b.pageNumber);
      const words = chPages.reduce((s, pg) => s + countArabicWords(pg.content || ''), 0);
      const footnotesCount = chPages.reduce((s, pg) => s + (pg.footnotes?.length || 0), 0);
      const isCompleted =
        ch.status === 'audited' ||
        (chPages.length > 0 && chPages.length >= Math.max(1, ch.targetPages || 1));
      return {
        chapter: ch,
        pages: chPages,
        words,
        footnotesCount,
        isCompleted,
        hasDraftedContent: chPages.some((p) => (p.content || '').trim().length >= 20),
        fingerprint: computeChapterFingerprint(ch.id, chPages),
      };
    });
  }, [sortedChapters, pages]);

  const completedChapters = useMemo(
    () => chapterStats.filter((item) => item.isCompleted && item.hasDraftedContent),
    [chapterStats]
  );

  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    if (activeChapterId && chapterStats.some((s) => s.chapter.id === activeChapterId && s.hasDraftedContent)) {
      return activeChapterId;
    }
    return (
      completedChapters[0]?.chapter.id ||
      chapterStats.find((s) => s.hasDraftedContent)?.chapter.id ||
      sortedChapters[0]?.id ||
      ''
    );
  });

  useEffect(() => {
    if (selectedChapterId && sortedChapters.some((c) => c.id === selectedChapterId)) return;
    setSelectedChapterId(
      completedChapters[0]?.chapter.id ||
        chapterStats.find((s) => s.hasDraftedContent)?.chapter.id ||
        sortedChapters[0]?.id ||
        ''
    );
  }, [selectedChapterId, sortedChapters, completedChapters, chapterStats]);

  const [scansByChapter, setScansByChapter] = useState<Record<string, AcademicAssistantChapterScan>>(() => {
    const map: Record<string, AcademicAssistantChapterScan> = {};
    for (const ch of sortedChapters) {
      const cached = loadCachedChapterScan(project.id, ch.id);
      if (cached) map[ch.id] = cached;
    }
    return map;
  });

  useEffect(() => {
    const map: Record<string, AcademicAssistantChapterScan> = {};
    for (const ch of sortedChapters) {
      const cached = loadCachedChapterScan(project.id, ch.id);
      if (cached) map[ch.id] = cached;
    }
    setScansByChapter(map);
  }, [project.id, sortedChapters]);

  const [preferredRepos, setPreferredRepos] = useState<RepositoryKind[]>([
    'database',
    'university',
    'library',
    'heritage',
  ]);
  const [repoFilter, setRepoFilter] = useState<'all' | RepositoryKind>('all');
  const [gapFilter, setGapFilter] = useState<string>('all');
  const [loadingChapterId, setLoadingChapterId] = useState<string | null>(null);
  const [batchScanning, setBatchScanning] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [linkingIds, setLinkingIds] = useState<Set<string>>(new Set());
  const [citingIds, setCitingIds] = useState<Set<string>>(new Set());
  const [bulkLinking, setBulkLinking] = useState(false);

  const selectedStat = useMemo(
    () => chapterStats.find((s) => s.chapter.id === selectedChapterId) || null,
    [chapterStats, selectedChapterId]
  );

  const currentScan = selectedChapterId ? scansByChapter[selectedChapterId] || null : null;

  const sourceByTitleMap = useMemo(() => {
    const map = new Map<string, AcademicSource>();
    for (const s of sources) {
      map.set(s.title.trim().toLowerCase(), s);
    }
    return map;
  }, [sources]);

  const togglePreferredRepo = (kind: RepositoryKind) => {
    setPreferredRepos((prev) => {
      if (prev.includes(kind)) {
        return prev.length > 1 ? prev.filter((k) => k !== kind) : prev;
      }
      return [...prev, kind];
    });
  };

  const scanChapterByStat = async (stat: (typeof chapterStats)[number]) => {
    if (!stat.hasDraftedContent) {
      throw new Error(`الفصل «${stat.chapter.title}» لا يحتوي على محتوى نصي كافٍ بعد.`);
    }

    const res = await fetchApiJson<Omit<AcademicAssistantChapterScan, 'chapterFingerprint'>>(
      '/api/manuscript/academic-assistant-engine',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: project.title,
          subtitle: project.subtitle || '',
          field: project.field,
          citationStyle: project.citationStyle,
          documentType: project.documentType,
          chapter: {
            id: stat.chapter.id,
            orderIndex: stat.chapter.orderIndex,
            title: stat.chapter.title,
            objective: stat.chapter.objective,
            status: stat.chapter.status,
          },
          chapterPages: stat.pages.map((pg) => ({
            pageId: pg.id,
            pageNumber: displayPageNumById.get(pg.id) ?? pg.pageNumber,
            sectionTitle: pg.sectionTitle || '',
            content: pg.content || '',
            footnotesCount: Array.isArray(pg.footnotes) ? pg.footnotes.length : 0,
          })),
          existingSourcesTitles: sources.map((s) => s.title),
          preferredRepositories: preferredRepos,
        }),
      }
    );

    const fullScan: AcademicAssistantChapterScan = {
      ...res,
      chapterFingerprint: stat.fingerprint,
    };

    saveCachedChapterScan(project.id, stat.chapter.id, fullScan);
    setScansByChapter((prev) => ({ ...prev, [stat.chapter.id]: fullScan }));
    return fullScan;
  };

  const handleScanSelectedChapter = async () => {
    if (!selectedStat) return;
    setLoadingChapterId(selectedStat.chapter.id);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      await scanChapterByStat(selectedStat);
      setGapFilter('all');
      setRepoFilter('all');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر فحص الفصل في محرك مساعد البحث الأكاديمي.');
    } finally {
      setLoadingChapterId(null);
    }
  };

  const handleBatchScanCompletedChapters = async () => {
    const targets = completedChapters.length > 0 ? completedChapters : chapterStats.filter((s) => s.hasDraftedContent);
    if (targets.length === 0) {
      setErrorMsg('لا توجد فصول مكتملة أو محررة بعد للفحص.');
      return;
    }
    setBatchScanning(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      for (let i = 0; i < targets.length; i++) {
        const st = targets[i];
        setLoadingChapterId(st.chapter.id);
        setBatchProgressText(
          `جارٍ فحص الفصل ${toArabicIndic(i + 1)} من ${toArabicIndic(targets.length)}: ${st.chapter.title}...`
        );
        await scanChapterByStat(st);
        if (i < targets.length - 1) {
          await new Promise((r) => setTimeout(r, 900));
        }
      }
      setActionNotice(
        `اكتمل فحص ${toArabicIndic(targets.length)} فصول واقتراح مصادرها عبر القواعد العالمية والجامعات والمكتبات.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'توقف الفحص الجماعي للفصول بسبب خطأ.');
    } finally {
      setLoadingChapterId(null);
      setBatchScanning(false);
      setBatchProgressText(null);
    }
  };

  const buildSourcePayload = (
    prop: AcademicAssistantSourceProposal
  ): Omit<AcademicSource, 'id' | 'ownerId' | 'projectId' | 'createdAt' | 'updatedAt'> => ({
    originType: 'academic_search',
    databaseProvider: prop.databaseProvider || REPOSITORY_KIND_LABELS[prop.repositoryKind],
    title: prop.title,
    authors: prop.authors || 'مؤلفون متعددون',
    year: prop.year || 'د.ت',
    publicationPlace: prop.publicationPlace || '',
    publisherOrJournal: prop.publisherOrJournal || prop.databaseProvider,
    doiOrUrl: prop.doiOrUrl || prop.googleScholarUrl,
    analyticalSummary: prop.gapCompletionRationale || prop.abstractText || '',
    extractedExcerpt: prop.abstractText ? prop.abstractText.slice(0, 4000) : '',
    keyQuotes: prop.suggestedFootnoteContext
      ? [
          {
            quote: prop.gapCompletionRationale || prop.title,
            locationOrPage: `ص ${toArabicIndic(prop.targetPageNumber)}`,
            contextNote: prop.suggestedFootnoteContext,
          },
        ]
      : [],
    credibilityLevel: prop.credibilityLevel || 'peer_reviewed',
    language: prop.language,
  });

  const handleLinkSingleSource = async (prop: AcademicAssistantSourceProposal) => {
    if (sourceByTitleMap.has(prop.title.trim().toLowerCase())) return;
    setLinkingIds((prev) => new Set(prev).add(prop.id));
    setErrorMsg(null);
    setActionNotice(null);
    try {
      await onAddSource(buildSourcePayload(prop));
      setActionNotice(`تم ربط «${prop.title}» بقاعدة بيانات المراجع للمشروع بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر ربط المرجع بقاعدة البيانات.');
    } finally {
      setLinkingIds((prev) => {
        const n = new Set(prev);
        n.delete(prop.id);
        return n;
      });
    }
  };

  const handleLinkAndCiteSource = async (prop: AcademicAssistantSourceProposal) => {
    const existing = sourceByTitleMap.get(prop.title.trim().toLowerCase());
    setCitingIds((prev) => new Set(prev).add(prop.id));
    setErrorMsg(null);
    setActionNotice(null);
    try {
      await onLinkAndCiteInChapter(prop, existing?.id);
      setActionNotice(
        `تم ربط «${prop.title}» بقاعدة البيانات وإدراج حاشيته في الصفحة ص ${toArabicIndic(
          prop.targetPageNumber
        )} بنمط ${getCitationStyleShortLabel(project.citationStyle)}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر ربط المرجع وإدراجه في حاشية الصفحة.');
    } finally {
      setCitingIds((prev) => {
        const n = new Set(prev);
        n.delete(prop.id);
        return n;
      });
    }
  };

  const handleBulkLinkUnlinked = async () => {
    if (!currentScan) return;
    const unlinked = currentScan.proposedSources.filter(
      (p) => !sourceByTitleMap.has(p.title.trim().toLowerCase())
    );
    if (unlinked.length === 0) return;

    setBulkLinking(true);
    setErrorMsg(null);
    setActionNotice(null);
    let linkedNow = 0;
    try {
      for (const prop of unlinked) {
        await onAddSource(buildSourcePayload(prop));
        linkedNow += 1;
      }
      setActionNotice(
        `تم ربط ${toArabicIndic(linkedNow)} مصادر جديدة مباشرة بقاعدة بيانات المراجع للمشروع.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `تم ربط ${toArabicIndic(linkedNow)} ثم حدث خطأ أثناء استكمال الباقي.`
      );
    } finally {
      setBulkLinking(false);
    }
  };

  const aggregateStats = useMemo(() => {
    const scannedList = Object.values(scansByChapter);
    const totalGaps = scannedList.reduce((sum, s) => sum + s.gaps.length, 0);
    const totalProposals = scannedList.reduce((sum, s) => sum + s.proposedSources.length, 0);
    const linkedProposals = scannedList.reduce(
      (sum, s) =>
        sum + s.proposedSources.filter((p) => sourceByTitleMap.has(p.title.trim().toLowerCase())).length,
      0
    );
    return {
      scannedCount: scannedList.length,
      completedCount: completedChapters.length,
      totalGaps,
      totalProposals,
      linkedProposals,
    };
  }, [scansByChapter, completedChapters.length, sourceByTitleMap]);

  const filteredProposals = useMemo(() => {
    if (!currentScan) return [];
    return currentScan.proposedSources.filter((prop) => {
      if (repoFilter !== 'all' && prop.repositoryKind !== repoFilter) return false;
      if (gapFilter !== 'all' && prop.gapId !== gapFilter) return false;
      return true;
    });
  }, [currentScan, repoFilter, gapFilter]);

  const unlinkedCountInScan = useMemo(() => {
    if (!currentScan) return 0;
    return currentScan.proposedSources.filter(
      (p) => !sourceByTitleMap.has(p.title.trim().toLowerCase())
    ).length;
  }, [currentScan, sourceByTitleMap]);

  const isStale = Boolean(
    currentScan && selectedStat && currentScan.chapterFingerprint !== selectedStat.fingerprint
  );

  const formatPreviewLine = (prop: AcademicAssistantSourceProposal) => {
    const tempSource: AcademicSource = {
      id: prop.id,
      ownerId: project.ownerId,
      projectId: project.id,
      originType: 'academic_search',
      databaseProvider: prop.databaseProvider,
      title: prop.title,
      authors: prop.authors,
      publicationPlace: prop.publicationPlace,
      year: prop.year,
      publisherOrJournal: prop.publisherOrJournal,
      doiOrUrl: prop.doiOrUrl,
      language: prop.language,
      analyticalSummary: prop.gapCompletionRationale,
      keyQuotes: [],
      credibilityLevel: prop.credibilityLevel,
    };
    return formatSourceCitation(tempSource, project.citationStyle);
  };

  return (
    <div dir="rtl" className="space-y-6">
      {/* Header & Federated Rules Banner */}
      <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A]">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>فحص الفصول المكتملة · الربط المباشر بقاعدة بيانات المراجع</span>
            </div>
            <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
              محرك مساعد البحث الأكاديمي (Global Academic Assistant)
            </h2>
            <p className="text-xs text-stone-600 max-w-3xl leading-relaxed">
              يفحص محتوى الفصول المكتملة صفحة بصفحة لاستكشاف الفجوات البحثية المضمونية، ويستجلب مصادر محكّمة وموثقة من
              الشبكة العالمية (قواعد البيانات المحكّمة، مستودعات الجامعات، المكتبات الوطنية، والمكتبات التراثية) وفق معيار{' '}
              <strong className="text-[#1C1917]">{getCitationStyleShortLabel(project.citationStyle)}</strong>، مع الربط
              المباشر بقاعدة بيانات مراجع المشروع.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenPortalsHub && (
              <button
                type="button"
                onClick={onOpenPortalsHub}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/30 rounded-md hover:bg-[#78350F]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>بوابة القواعد والجامعات والتراث</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleBatchScanCompletedChapters()}
              disabled={batchScanning || loadingChapterId !== null || chapterStats.every((s) => !s.hasDraftedContent)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              {batchScanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
              <span>
                {completedChapters.length > 0
                  ? `فحص جميع الفصول المكتملة (${toArabicIndic(completedChapters.length)})`
                  : 'فحص جميع الفصول المحررة'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleScanSelectedChapter()}
              disabled={batchScanning || loadingChapterId !== null || !selectedStat?.hasDraftedContent}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              {loadingChapterId === selectedChapterId && !batchScanning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>{currentScan ? 'إعادة فحص الفصل' : 'فحص الفصل واقتراح المصادر'}</span>
            </button>
          </div>
        </div>

        {/* Repository Scope Selection for Gap Filling */}
        <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-stone-700 whitespace-nowrap">مصادر الاستقصاء المعتمدة للفحص:</span>
            {(
              [
                { id: 'database', label: 'قواعد البيانات المحكّمة', icon: Database },
                { id: 'university', label: 'الجامعات العالمية والعربية', icon: Building2 },
                { id: 'library', label: 'المكتبات العالمية والوطنية', icon: Library },
                { id: 'heritage', label: 'التراث والمخطوطات المحققة', icon: ScrollText },
              ] as const
            ).map((repo) => {
              const Icon = repo.icon;
              const active = preferredRepos.includes(repo.id);
              return (
                <button
                  key={repo.id}
                  type="button"
                  onClick={() => togglePreferredRepo(repo.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#1E3A8A]/10 text-[#1E3A8A] border-[#1E3A8A]/40 font-semibold'
                      : 'bg-[#FBF9F5] text-stone-500 border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{repo.label}</span>
                </button>
              );
            })}
          </div>

          <div className="text-[11px] text-stone-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#14532D]" />
            <span>ملتزم بقواعد التوثيق الأكاديمي العالمية (APA 7 / Chicago / MLA / IEEE / التوثيق التراثي)</span>
          </div>
        </div>

        {batchProgressText && (
          <div className="p-3 bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded-md flex items-center gap-2 text-xs text-[#1E3A8A] font-medium">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{batchProgressText}</span>
          </div>
        )}

        {actionNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-3 text-xs text-emerald-950">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#14532D] shrink-0" />
              <span>{actionNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="font-semibold hover:underline shrink-0 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-3 text-xs text-red-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-semibold hover:underline shrink-0 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-md p-4 space-y-1">
          <div className="text-[11px] font-medium text-stone-500">الفصول المكتملة والمفحوصة</div>
          <div className="text-2xl font-bold text-[#1C1917] tabular-nums">
            {toArabicIndic(aggregateStats.scannedCount)}{' '}
            <span className="text-xs font-normal text-stone-500">
              (مكتملة رسمياً: {toArabicIndic(aggregateStats.completedCount)})
            </span>
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-md p-4 space-y-1">
          <div className="text-[11px] font-medium text-stone-500">الفجوات البحثية المكتشفة</div>
          <div className="text-2xl font-bold text-[#78350F] tabular-nums">
            {toArabicIndic(aggregateStats.totalGaps)}
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-md p-4 space-y-1">
          <div className="text-[11px] font-medium text-stone-500">مصادر مقترحة عبر القواعد والجامعات</div>
          <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums">
            {toArabicIndic(aggregateStats.totalProposals)}
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-md p-4 space-y-1">
          <div className="text-[11px] font-medium text-stone-500">مرتبطة بقاعدة بيانات المراجع</div>
          <div className="text-2xl font-bold text-[#14532D] tabular-nums">
            {toArabicIndic(aggregateStats.linkedProposals)}{' '}
            <span className="text-xs font-normal text-stone-500">
              من أصل {toArabicIndic(sources.length)} بالخزانة
            </span>
          </div>
        </div>
      </div>

      {chapters.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-stone-400 mx-auto" />
          <h3 className="text-base font-bold text-[#1C1917] font-academic">لا توجد فصول مخططة بعد</h3>
          <p className="text-xs text-stone-500">
            أنشئ فصول المشروع وحرّر صفحاتها في الاستوديو لتفعيل فحص الفصول المكتملة وربط المصادر.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left/Right Rail: Chapters Classification (Completed vs Drafted) */}
          <aside className="lg:col-span-4 bg-white border border-stone-200 rounded-md p-4 space-y-4">
            <div className="border-b border-stone-100 pb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#1C1917]">فصول البحث وحالة الاكتمال</h3>
              <span className="text-[11px] text-stone-500 tabular-nums">
                {toArabicIndic(chapterStats.filter((c) => c.hasDraftedContent).length)} محرر
              </span>
            </div>

            <div className="space-y-2 max-h-[560px] overflow-y-auto pl-1">
              {chapterStats.map((st) => {
                const isSelected = st.chapter.id === selectedChapterId;
                const cached = scansByChapter[st.chapter.id];
                const isScanningThis = loadingChapterId === st.chapter.id;
                return (
                  <button
                    key={st.chapter.id}
                    type="button"
                    onClick={() => {
                      setSelectedChapterId(st.chapter.id);
                      setGapFilter('all');
                      setRepoFilter('all');
                    }}
                    className={`w-full text-right p-3 rounded border transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-[#FBF9F5] border-[#1E3A8A]'
                        : 'bg-white border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#1E3A8A]">
                        الفصل {toArabicIndic(st.chapter.orderIndex)}
                      </span>
                      <span
                        className={`font-semibold ${
                          st.isCompleted ? 'text-[#14532D]' : st.hasDraftedContent ? 'text-[#78350F]' : 'text-stone-400'
                        }`}
                      >
                        {st.isCompleted ? 'فصل مكتمل' : st.hasDraftedContent ? 'قيد التحرير' : 'غير محرر'}
                      </span>
                    </div>

                    <div className="text-xs font-bold text-[#1C1917] leading-snug">{st.chapter.title}</div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 tabular-nums pt-0.5">
                      <span>
                        {toArabicIndic(st.pages.length)} / {toArabicIndic(st.chapter.targetPages)} ص ·{' '}
                        {toArabicIndic(st.footnotesCount)} حاشية
                      </span>
                      {isScanningThis ? (
                        <span className="inline-flex items-center gap-1 text-[#1E3A8A] font-semibold">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>جارٍ الفحص...</span>
                        </span>
                      ) : cached ? (
                        <span className="text-[#14532D] font-semibold">
                          {toArabicIndic(cached.gaps.length)} فجوة · {toArabicIndic(cached.proposedSources.length)} مصدر
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Inspection & Proposal Linking Workbench */}
          <div className="lg:col-span-8 space-y-5">
            {isStale && selectedStat && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md flex items-center justify-between gap-3 text-xs text-[#78350F]">
                <span>تغير نص الفصل أو حواشيه منذ آخر فحص — يُنصح بتحديث فحص الفجوات البحثية.</span>
                <button
                  type="button"
                  onClick={() => void handleScanSelectedChapter()}
                  disabled={loadingChapterId !== null}
                  className="font-bold underline shrink-0 cursor-pointer"
                >
                  تحديث الفحص الآن
                </button>
              </div>
            )}

            {loadingChapterId === selectedChapterId ? (
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-[#1E3A8A] mx-auto" />
                <div className="text-sm font-bold text-[#1C1917] font-academic">
                  جارٍ فحص محتوى الفصل واستقصاء القواعد والجامعات والمكتبات العالمية...
                </div>
                <p className="text-xs text-stone-500 max-w-md mx-auto">
                  يُحلل المحرك صفحات الفصل صفحة بصفحة، ويستخرج الفجوات البحثية، ثم يبحث في OpenAlex وCrossref وDOAJ
                  وPubMed وarXiv والمستودعات الجامعية وأرشيفات التراث دون اختلاق أي مرجع.
                </p>
              </div>
            ) : !currentScan ? (
              <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-3">
                <Landmark className="w-8 h-8 text-stone-400 mx-auto" />
                <h3 className="text-base font-bold text-[#1C1917] font-academic">
                  {selectedStat?.hasDraftedContent
                    ? `الفصل «${selectedStat.chapter.title}» جاهز للفحص الأكاديمي`
                    : 'اختر فصلاً محرراً أو مكتملاً لبدء الفحص'}
                </h3>
                <p className="text-xs text-stone-600 max-w-lg mx-auto leading-relaxed">
                  انقر على زر «فحص الفصل واقتراح المصادر» لتشخيص الفجوات البحثية الدقيقة في مضمون الفصل واقتراح مصادر
                  محكّمة قابلة للربط الفوري بقاعدة بيانات المراجع وحواشي الفصل.
                </p>
                {selectedStat?.hasDraftedContent && (
                  <button
                    type="button"
                    onClick={() => void handleScanSelectedChapter()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1E3A8A] text-white text-xs font-semibold rounded-md hover:bg-[#172554] transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>بدء فحص محتوى الفصل الآن</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Chapter Assessment & Detected Content Gaps */}
                <section className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[#1E3A8A]">
                        نتائج فحص الفصل {toArabicIndic(currentScan.chapterOrder)} ·{' '}
                        {toArabicIndic(currentScan.draftedPagesCount)} صفحة مفحوصة
                      </div>
                      <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                        {currentScan.chapterTitle}
                      </h3>
                    </div>
                    <span className="text-[11px] text-stone-500 tabular-nums">
                      آخر فحص: {new Date(currentScan.scannedAt).toLocaleTimeString('ar-EG')}
                    </span>
                  </div>

                  <p className="text-xs text-stone-700 leading-relaxed bg-[#FBF9F5] border border-stone-200 rounded p-3">
                    {currentScan.chapterAssessment}
                  </p>

                  {currentScan.gaps.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-[#1C1917]">
                        الفجوات البحثية المرصودة في محتوى الفصل ({toArabicIndic(currentScan.gaps.length)})
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {currentScan.gaps.map((gap) => {
                          const selectedGap = gapFilter === gap.id;
                          return (
                            <div
                              key={gap.id}
                              className={`border rounded-md p-3.5 space-y-2 transition-colors ${
                                selectedGap
                                  ? 'border-[#1E3A8A] bg-[#FBF9F5]'
                                  : 'border-stone-200 bg-white'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-bold text-[#78350F]">
                                  {GAP_TYPE_LABELS[gap.gapType] || 'فجوة بحثية'}
                                </span>
                                <span className="font-semibold text-[#1E3A8A] tabular-nums">
                                  ص {toArabicIndic(gap.targetPageNumber)}
                                </span>
                              </div>
                              <div className="text-xs font-bold text-[#1C1917]">{gap.title}</div>
                              <p className="text-[11px] text-stone-600 leading-relaxed">{gap.description}</p>
                              {gap.chapterExcerpt && (
                                <blockquote className="text-[11px] text-stone-500 bg-[#FBF9F5] border border-stone-200/70 rounded p-2 italic line-clamp-2">
                                  «{gap.chapterExcerpt}»
                                </blockquote>
                              )}
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setGapFilter((curr) => (curr === gap.id ? 'all' : gap.id))}
                                  className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                                >
                                  {selectedGap ? 'عرض جميع المصادر' : 'تصفية مصادر هذه الفجوة'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onJumpToPage(currentScan.chapterId, gap.targetPageId)}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-600 hover:text-[#1C1917] cursor-pointer"
                                >
                                  <span>موضع النص</span>
                                  <ArrowLeft className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>

                {/* Proposed Sources + Direct Firestore References DB Linking */}
                <section className="space-y-4">
                  <div className="bg-white border border-stone-200 rounded-md p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: `الكل (${toArabicIndic(currentScan.proposedSources.length)})` },
                          { id: 'database', label: 'قواعد البيانات' },
                          { id: 'university', label: 'الجامعات' },
                          { id: 'library', label: 'المكتبات' },
                          { id: 'heritage', label: 'التراث والمخطوطات' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setRepoFilter(tab.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            repoFilter === tab.id
                              ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                              : 'bg-[#FBF9F5] text-stone-700 border-stone-200 hover:border-stone-300'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {unlinkedCountInScan > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleBulkLinkUnlinked()}
                        disabled={bulkLinking}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#14532D]/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {bulkLinking ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Database className="w-3.5 h-3.5" />
                        )}
                        <span>
                          ربط جميع المصادر غير المضافة بقاعدة البيانات ({toArabicIndic(unlinkedCountInScan)})
                        </span>
                      </button>
                    )}
                  </div>

                  {filteredProposals.length === 0 ? (
                    <div className="bg-white border border-stone-200 rounded-md p-8 text-center text-xs text-stone-500">
                      لا توجد مصادر مقترحة مطابقة للمرشح المحدد حالياً — جرّب اختيار «الكل».
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredProposals.map((prop) => {
                        const existingSource = sourceByTitleMap.get(prop.title.trim().toLowerCase());
                        const isLinked = Boolean(existingSource);
                        const isLinking = linkingIds.has(prop.id);
                        const isCiting = citingIds.has(prop.id);

                        return (
                          <article
                            key={prop.id}
                            className="bg-white border border-stone-200 rounded-md p-5 space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-[#1E3A8A]">{prop.databaseProvider}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#78350F]">
                                  {REPOSITORY_KIND_LABELS[prop.repositoryKind]}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{prop.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}</span>
                                {prop.year && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">{prop.year}</span>
                                  </>
                                )}
                                {prop.citationCount !== undefined && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      {toArabicIndic(prop.citationCount)} استشهاد
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center gap-3 tabular-nums">
                                <span className="font-semibold text-[#14532D]">
                                  ملاءمة: {toArabicIndic(prop.relevanceScore)}٪
                                </span>
                                <span className="font-semibold text-stone-700">
                                  للفجوة: ص {toArabicIndic(prop.targetPageNumber)}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <h4 className="font-academic text-lg font-bold text-[#1C1917] leading-snug">
                                {prop.title}
                              </h4>
                              <p className="text-xs font-medium text-stone-600">
                                {prop.authors} — {prop.publisherOrJournal}
                                {prop.publicationPlace ? ` (${prop.publicationPlace})` : ''}
                              </p>
                            </div>

                            <div className="bg-[#FBF9F5] border border-stone-200 rounded p-3 space-y-1.5 text-xs">
                              <div className="font-semibold text-[#1C1917]">
                                سبب الترشيح وسد الفجوة ({prop.gapTitle}):
                              </div>
                              <p className="text-stone-700 leading-relaxed">{prop.gapCompletionRationale}</p>
                              <div className="text-[11px] text-stone-500 pt-1 border-t border-stone-200/70">
                                <strong className="text-stone-700">
                                  الصيغة وفق معيار {getCitationStyleShortLabel(project.citationStyle)}:{' '}
                                </strong>
                                <span>{formatPreviewLine(prop)}</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleLinkSingleSource(prop)}
                                  disabled={isLinked || isLinking}
                                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                                    isLinked
                                      ? 'bg-emerald-50 text-[#14532D] border border-emerald-200'
                                      : 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                                  }`}
                                >
                                  {isLinking ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : isLinked ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {isLinked ? 'مرتبط بقاعدة بيانات المراجع' : 'ربط بقاعدة بيانات المراجع'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleLinkAndCiteSource(prop)}
                                  disabled={isCiting}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/5 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {isCiting ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <FileText className="w-3.5 h-3.5" />
                                  )}
                                  <span>ربط وإدراج في حاشية ص {toArabicIndic(prop.targetPageNumber)}</span>
                                </button>
                              </div>

                              <div className="flex items-center gap-3 text-xs">
                                {prop.doiOrUrl && (
                                  <a
                                    href={prop.doiOrUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-medium text-[#1E3A8A] hover:underline"
                                  >
                                    <span>المصدر الأصلي / DOI</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <a
                                  href={prop.googleScholarUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-stone-600 hover:text-[#1C1917]"
                                >
                                  <span>Google Scholar</span>
                                  <BookOpen className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
