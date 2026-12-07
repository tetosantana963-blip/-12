/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './lib/firebase';
import {
  addSourceToProject,
  createOrSavePage,
  ensureUserProfile,
  subscribeChapterVersions,
  subscribeChapters,
  subscribeCodeDiagnostics,
  subscribePages,
  subscribeProjects,
  subscribeSources,
} from './lib/firestoreService';
import {
  canCiteSourceOnPage,
  formatFootnoteCitation,
  MAX_CITATIONS_PER_SOURCE,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
} from './lib/citations';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ChapterVersion,
  CodeDiagnostic,
  FootnoteItem,
  ManuscriptPage,
  SearchEngineHandoffContext,
  SearchResultItem,
  StudioToolHandoffContext,
} from './types/academic';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { AuthLanding } from './components/AuthLanding';
import { ManuscriptStudio } from './components/ManuscriptStudio';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { LazyViewErrorBoundary } from './components/LazyViewErrorBoundary';

const AcademicSearchEngine = lazyWithRetry(() =>
  import('./components/AcademicSearchEngine').then((m) => ({ default: m.AcademicSearchEngine }))
);
const SourceLibrary = lazyWithRetry(() =>
  import('./components/SourceLibrary').then((m) => ({ default: m.SourceLibrary }))
);
const CodeLab = lazyWithRetry(() =>
  import('./components/CodeLab').then((m) => ({ default: m.CodeLab }))
);
const ResearchPortalsHub = lazyWithRetry(() =>
  import('./components/ResearchPortalsHub').then((m) => ({ default: m.ResearchPortalsHub }))
);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [citationNotice, setCitationNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [requestedStudioView, setRequestedStudioView] = useState<'qualitative_linker' | null>(null);
  const [pendingUrlForSearch, setPendingUrlForSearch] = useState<string | undefined>(undefined);
  const [pendingPortalSearch, setPendingPortalSearch] = useState<
    { portalId: string; query: string } | undefined
  >(undefined);
  const [pendingSearchContext, setPendingSearchContext] = useState<
    SearchEngineHandoffContext | undefined
  >(undefined);
  const [requestedToolHandoff, setRequestedToolHandoff] = useState<StudioToolHandoffContext | null>(
    null
  );

  // Firestore Collections State
  const [projects, setProjects] = useState<AcademicProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [pages, setPages] = useState<ManuscriptPage[]>([]);
  const [sources, setSources] = useState<AcademicSource[]>([]);
  const [chapterVersions, setChapterVersions] = useState<ChapterVersion[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [codeHistory, setCodeHistory] = useState<CodeDiagnostic[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureUserProfile(nextUser);
      } else {
        setProjects([]);
        setActiveProjectId(null);
        setChapters([]);
        setPages([]);
        setSources([]);
        setChapterVersions([]);
        setCodeHistory([]);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to Projects & Code Diagnostics when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubProjects = subscribeProjects(user.uid, (rows) => {
      setProjects(rows);
      setActiveProjectId((curr) => {
        if (curr && rows.some((r) => r.id === curr)) return curr;
        return rows[0]?.id || null;
      });
    });
    const unsubCode = subscribeCodeDiagnostics(user.uid, setCodeHistory);
    return () => {
      unsubProjects();
      unsubCode();
    };
  }, [authReady, user]);

  // Subscribe to Active Project's Chapters, Pages, Sources, and Chapter Versions
  useEffect(() => {
    if (!authReady || !user || !activeProjectId) {
      setChapters([]);
      setPages([]);
      setSources([]);
      setChapterVersions([]);
      setActivePageId(null);
      return;
    }
    const unsubCh = subscribeChapters(user.uid, activeProjectId, setChapters);
    const unsubPages = subscribePages(user.uid, activeProjectId, (rows) => {
      setPages(rows);
      setActivePageId((curr) => {
        if (curr && rows.some((p) => p.id === curr)) return curr;
        return rows[0]?.id || null;
      });
    });
    const unsubSources = subscribeSources(user.uid, activeProjectId, setSources);
    const unsubVersions = subscribeChapterVersions(user.uid, activeProjectId, setChapterVersions);
    return () => {
      unsubCh();
      unsubPages();
      unsubSources();
      unsubVersions();
    };
  }, [authReady, user, activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const activePage = pages.find((p) => p.id === activePageId) || pages[0] || null;
  const activeChapter = activePage
    ? chapters.find((c) => c.id === activePage.chapterId) || null
    : chapters[0] || null;

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذر إتمام تسجيل الدخول بحساب Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await signOut(auth);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoToSearchWithContext = (ctx: SearchEngineHandoffContext) => {
    setPendingSearchContext(ctx);
    setActiveTab('search');
  };

  const handleOpenAiToolWithContext = (handoff: StudioToolHandoffContext) => {
    setRequestedToolHandoff(handoff);
    setActiveTab('studio');
  };

  const handleInsertFootnoteIntoActivePage = async (
    source: AcademicSource,
    quoteText?: string,
    locationOrPage?: string
  ) => {
    if (!user || !activeProject) return;
    setCitationNotice(null);

    const targetPage = pages.find((p) => p.id === activePageId) || pages[0];
    if (!targetPage) {
      setActiveTab('studio');
      return;
    }

    const guard = canCiteSourceOnPage(source.id, targetPage.id, pages, sources);
    if (!guard.allowed) {
      setCitationNotice(
        guard.reason ||
          `لا يمكن إدراج المرجع: الحد الأقصى ${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة الواحدة، ويُمنع مشاركة نفس المرجع (${toArabicIndic(MAX_CITATIONS_PER_SOURCE)}) بين الصفحات.`
      );
      return;
    }

    const nextIndex = (targetPage.footnotes?.length || 0) + 1;
    const marker = `(${toArabicIndic(nextIndex)})`;
    const citation = formatFootnoteCitation(source, activeProject.citationStyle, locationOrPage);

    const addition = quoteText ? `\n«${quoteText}» ${marker}` : ` ${marker}`;
    const updatedContent = `${targetPage.content.trimEnd()}${addition}`;

    await createOrSavePage(user.uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle,
      content: updatedContent,
      footnotes: [
        ...(targetPage.footnotes || []),
        {
          marker,
          text: citation,
          sourceId: source.id,
          sourceTitle: source.title,
          doiOrUrl: source.doiOrUrl || '',
          pageRef: locationOrPage || '',
        },
      ],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    setActivePageId(targetPage.id);
    setActiveTab('studio');
  };

  const handleInjectAgentParagraphIntoPage = async (
    paragraph: string,
    citedSources: SearchResultItem[]
  ) => {
    if (!user || !activeProject) return;
    setCitationNotice(null);

    const targetPage = pages.find((p) => p.id === activePageId) || pages[0];
    if (!targetPage) {
      setCitationNotice(
        'لا توجد صفحة نشطة في المشروع بعد. أنشئ أو افتح صفحة في استوديو التأليف لإدراج الفقرة.'
      );
      setActiveTab('studio');
      return;
    }

    const existingFootnotes = targetPage.footnotes || [];
    const remainingSlots = Math.max(0, MAX_REFERENCES_PER_PAGE - existingFootnotes.length);
    if (remainingSlots === 0) {
      setCitationNotice(
        `الصفحة النشطة (ص ${toArabicIndic(targetPage.pageNumber)}) بلغت الحد الأقصى المسموح به (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع). انتقل لصفحة جديدة لإدراج الفقرة.`
      );
      setActiveTab('studio');
      return;
    }

    const addedFootnotes: FootnoteItem[] = [];
    const markerOffset = existingFootnotes.length;

    for (const item of citedSources.slice(0, remainingSlots)) {
      let existing = sources.find(
        (s) => s.title.trim().toLowerCase() === item.title.trim().toLowerCase()
      );
      if (!existing) {
        const createdId = await addSourceToProject(user.uid, activeProject.id, {
          originType: 'academic_search',
          databaseProvider: item.databaseProvider,
          title: item.title,
          authors: item.authors,
          publicationPlace: item.publicationPlace || '',
          year: item.year,
          publisherOrJournal: item.publisherOrJournal,
          doiOrUrl: item.doiOrUrl,
          language: item.language,
          analyticalSummary: item.analyticalSummary,
          keyQuotes: item.keyFindings.map((f) => ({ quote: f, contextNote: 'نتيجة بحثية مستخلصة' })),
          extractedExcerpt: item.abstractText,
          credibilityLevel: item.credibilityLevel,
        });
        existing = {
          id: createdId,
          ownerId: user.uid,
          projectId: activeProject.id,
          originType: 'academic_search',
          databaseProvider: item.databaseProvider,
          title: item.title,
          authors: item.authors,
          publicationPlace: item.publicationPlace || '',
          year: item.year,
          publisherOrJournal: item.publisherOrJournal,
          doiOrUrl: item.doiOrUrl,
          language: item.language,
          analyticalSummary: item.analyticalSummary,
          keyQuotes: [],
          credibilityLevel: item.credibilityLevel,
        };
      }

      const guard = canCiteSourceOnPage(existing.id, targetPage.id, pages, [
        ...sources,
        existing,
      ]);
      if (!guard.allowed) continue;

      const markerIndex = markerOffset + addedFootnotes.length + 1;
      const marker = `(${toArabicIndic(markerIndex)})`;
      const citation = formatFootnoteCitation(existing, activeProject.citationStyle);
      addedFootnotes.push({
        marker,
        text: citation,
        sourceId: existing.id,
        sourceTitle: existing.title,
        doiOrUrl: existing.doiOrUrl || '',
        pageRef: '',
      });
    }

    let formattedParagraph = paragraph.trim();
    if (markerOffset > 0 && addedFootnotes.length > 0) {
      // Shift (١)/(٢)/(٣) markers generated by the agent to follow existing page footnotes cleanly
      for (let idx = addedFootnotes.length; idx >= 1; idx -= 1) {
        const oldM = `(${toArabicIndic(idx)})`;
        const newM = `(${toArabicIndic(markerOffset + idx)})`;
        formattedParagraph = formattedParagraph.split(oldM).join(newM);
      }
    }

    const updatedContent = targetPage.content.trim()
      ? `${targetPage.content.trimEnd()}\n\n${formattedParagraph}`
      : formattedParagraph;

    await createOrSavePage(user.uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle,
      content: updatedContent,
      footnotes: [...existingFootnotes, ...addedFootnotes],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    setCitationNotice(
      `أدرج الوكيل الذكي الفقرة الأكاديمية في الصفحة ${toArabicIndic(targetPage.pageNumber)} مع ${toArabicIndic(addedFootnotes.length)} حاشية/حواشٍ مرقمة وموثقة.`
    );
    setActivePageId(targetPage.id);
    setActiveTab('studio');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FBF9F5] text-[#1C1917]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        authLoading={authLoading}
      />

      {!authReady ? (
        <div className="flex-1 flex items-center justify-center p-12 text-sm text-stone-500">
          جارٍ تهيئة بيئة البحث الأكاديمي...
        </div>
      ) : !user ? (
        <AuthLanding onSignIn={handleSignIn} authLoading={authLoading} authError={authError} />
      ) : (
        <main className="flex-1">
          {citationNotice && (
            <div className="max-w-[1440px] mx-auto px-6 pt-4">
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-md flex items-center justify-between gap-3 text-xs text-amber-950">
                <span>{citationNotice}</span>
                <button
                  type="button"
                  onClick={() => setCitationNotice(null)}
                  className="font-semibold text-amber-900 hover:underline cursor-pointer shrink-0"
                >
                  إغلاق
                </button>
              </div>
            </div>
          )}

          {activeTab === 'studio' && (
            <ManuscriptStudio
              uid={user.uid}
              authorDefaultName={user.displayName || 'الباحث'}
              projects={projects}
              activeProject={activeProject}
              onSelectProject={setActiveProjectId}
              chapters={chapters}
              pages={pages}
              sources={sources}
              chapterVersions={chapterVersions}
              activePageId={activePageId}
              onSelectPage={setActivePageId}
              onGoToSearch={() => setActiveTab('search')}
              onGoToSearchWithContext={handleGoToSearchWithContext}
              onGoToSources={() => setActiveTab('sources')}
              onGoToPortals={() => setActiveTab('portals')}
              requestedStudioView={requestedStudioView}
              onClearRequestedStudioView={() => setRequestedStudioView(null)}
              requestedToolHandoff={requestedToolHandoff}
              onClearRequestedToolHandoff={() => setRequestedToolHandoff(null)}
            />
          )}

          <LazyViewErrorBoundary fallbackLabel="تعذر تحميل الوحدة الأكاديمية المطلوبة">
            <Suspense
              fallback={
                <div className="max-w-[1440px] mx-auto px-6 py-16 text-center text-sm text-stone-500">
                  جارٍ تحميل الوحدة الأكاديمية...
                </div>
              }
            >
              {activeTab === 'search' && (
                <AcademicSearchEngine
                  uid={user.uid}
                  activeProject={activeProject}
                  activeChapter={activeChapter}
                  activePage={activePage}
                  linkedSources={sources}
                  pendingUrl={pendingUrlForSearch}
                  onClearPendingUrl={() => setPendingUrlForSearch(undefined)}
                  pendingSearch={pendingPortalSearch}
                  onClearPendingSearch={() => setPendingPortalSearch(undefined)}
                  pendingContext={pendingSearchContext}
                  onClearPendingContext={() => setPendingSearchContext(undefined)}
                  onInsertCitation={(src) => void handleInsertFootnoteIntoActivePage(src)}
                  onOpenAiToolWithContext={handleOpenAiToolWithContext}
                  onInjectAgentParagraphIntoPage={handleInjectAgentParagraphIntoPage}
                />
              )}

              {activeTab === 'sources' && (
                <SourceLibrary
                  uid={user.uid}
                  activeProject={activeProject}
                  sources={sources}
                  pages={pages}
                  onInsertFootnote={(src, quote, loc) =>
                    void handleInsertFootnoteIntoActivePage(src, quote, loc)
                  }
                  onOpenQualitativeLinker={() => {
                    setRequestedStudioView('qualitative_linker');
                    setActiveTab('studio');
                  }}
                />
              )}

              {activeTab === 'codelab' && <CodeLab uid={user.uid} history={codeHistory} />}

              {activeTab === 'portals' && (
                <ResearchPortalsHub
                  onSendUrlToAnalyzer={(url) => {
                    setPendingUrlForSearch(url);
                    setActiveTab('search');
                  }}
                  onSearchInPortal={(portalId, query) => {
                    setPendingPortalSearch({ portalId, query });
                    setActiveTab('search');
                  }}
                />
              )}
            </Suspense>
          </LazyViewErrorBoundary>
        </main>
      )}

      <footer className="no-print border-t border-stone-200 py-5 px-6 text-xs text-stone-500">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>مشكاة المعرفة — استوديو التأليف والبحث الأكاديمي المحكم</span>
          <span>التوثيق العلمي المعتمد · حواشي الصفحات المرقمة · اللغة العربية الفصحى</span>
        </div>
      </footer>
    </div>
  );
}
