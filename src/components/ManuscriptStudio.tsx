import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookPlus,
  Sparkles,
  FileDown,
  Printer,
  ChevronRight,
  ChevronLeft,
  Plus,
  Trash2,
  BookCheck,
  SpellCheck2,
  Fingerprint,
  Edit3,
  Eye,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Layers,
  BarChart3,
  BookOpen,
  Globe,
  PenTool,
  FileText,
  Presentation,
  ListOrdered,
  Wand2,
  ShieldCheck,
  Search,
  X,
  Save,
  ScanSearch,
  Maximize2,
  Minimize2,
  Activity,
  AlertTriangle,
  GitCompare,
  Scale,
  Link2,
  History,
  ShieldAlert,
  HelpCircle,
  RefreshCw,
  Compass,
  Workflow,
  BookMarked,
  FileSearch,
  ListChecks,
  Bot,
  FileCode2,
  Feather,
  Network,
  BookOpenCheck,
} from 'lucide-react';
import type {
  AcademicAssistantSourceProposal,
  AcademicGlossaryEntry,
  AcademicProject,
  AcademicReviewArgumentGap,
  AcademicReviewSimulationResult,
  AcademicSource,
  AlternativeSourceSuggestion,
  AuditReport,
  AutoFormatResult,
  Chapter,
  ChapterExecutiveAbstractItem,
  ChapterTerminologyConsistencyItem,
  ChapterVersion,
  CitationStyle,
  CognitiveMapAiEnrichment,
  ComplianceQuickFixOption,
  ConceptOverlapItem,
  DocumentType,
  EvidenceAuditResponse,
  EvidenceAutoFixResponse,
  EvidencePack,
  FootnoteItem,
  LinguisticCorrectionResult,
  LiteraryEditingIntensity,
  LiteraryLinguisticAgentResult,
  LogicalConsistencyAlert,
  ManuscriptPage,
  NarrativeFlowAiReport,
  OverusedCitationAlert,
  PlagiarismSentenceFinding,
  ProjectFormattingConfig,
  QuoteVerificationAiResult,
  SearchEngineHandoffContext,
  StudioAiToolId,
  StudioToolHandoffContext,
  VersionEditOrigin,
  WeakStyleProposal,
} from '../types/academic';
import {
  addSourceToProject,
  createOrSavePage,
  createProject,
  createSingleChapter,
  deleteChapterVersion,
  deletePage,
  saveChapterVersion,
  saveChaptersBlueprint,
  updateChapterStatus,
  updateProjectFields,
  updateSourceKeyQuotes,
} from '../lib/firestoreService';
import {
  analyzeManuscriptCitationMonitor,
  canCiteSourceOnPage,
  CITATION_STYLE_OPTIONS,
  computeSourceBalance,
  countSourceCitationUsages,
  evaluatePageCitationCompliance,
  formatFootnoteCitation,
  getCitationStyleShortLabel,
  getSourcePageLocations,
  MAX_CITATIONS_PER_SOURCE,
  MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT,
  MAX_REFERENCES_PER_PAGE,
  normalizeFootnoteItem,
  toArabicIndic,
} from '../lib/citations';
import {
  CANONICAL_FORMATTING_PROFILES,
  extractProfileConfig,
  getCanvasFormattingClasses,
  parseManuscriptParagraphs,
  resolveFormattingProfile,
} from '../lib/academicFormatting';
import type { DocxExportOptions, DocxExportSummary, ExportFormat } from '../lib/exportManuscript';
import { fetchApiJson } from '../lib/apiClient';
import { WritingAssistantPanel } from './WritingAssistantPanel';
import { AutoFormatPanel } from './AutoFormatPanel';
import { DocxExportModal } from './DocxExportModal';
import { LiteraryLinguisticAgentPanel } from './LiteraryLinguisticAgentPanel';
import { RepeatedCitationAlertPanel } from './RepeatedCitationAlertPanel';
import { ConceptOverlapAlertPanel } from './ConceptOverlapAlertPanel';
import { detectCrossChapterConceptOverlaps } from '../lib/conceptOverlapMonitor';
import { analyzeLogicalConsistency } from '../lib/logicalConsistencyMonitor';
import { computeScientificIntegrityMetrics } from '../lib/scientificIntegrity';
import { analyzeQuoteVerification } from '../lib/quoteVerifier';
import {
  applyParagraphComplianceQuickFix,
  autoFixAllPageComplianceIssues,
  evaluatePageComplianceReview,
} from '../lib/complianceReview';
import {
  buildChapterSnapshotText,
  countArabicWords,
  parseChapterSnapshotSections,
} from '../lib/versionDiff';
import { SidebarScientificIntegrityWidget } from './SidebarScientificIntegrityWidget';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { LazyViewErrorBoundary } from './LazyViewErrorBoundary';

const ManuscriptDashboard = lazyWithRetry(() =>
  import('./ManuscriptDashboard').then((m) => ({ default: m.ManuscriptDashboard }))
);
const BookIndexView = lazyWithRetry(() =>
  import('./BookIndexView').then((m) => ({ default: m.BookIndexView }))
);
const ReadinessGatekeeperView = lazyWithRetry(() =>
  import('./ReadinessGatekeeperView').then((m) => ({ default: m.ReadinessGatekeeperView }))
);
const SmartCitationPanel = lazyWithRetry(() =>
  import('./SmartCitationPanel').then((m) => ({ default: m.SmartCitationPanel }))
);
const StatisticalAnalyzerView = lazyWithRetry(() =>
  import('./StatisticalAnalyzerView').then((m) => ({ default: m.StatisticalAnalyzerView }))
);
const PeerReviewSimulationView = lazyWithRetry(() =>
  import('./PeerReviewSimulationView').then((m) => ({ default: m.PeerReviewSimulationView }))
);
const QualitativeConceptLinkerView = lazyWithRetry(() =>
  import('./QualitativeConceptLinkerView').then((m) => ({
    default: m.QualitativeConceptLinkerView,
  }))
);
const LogicalConsistencyMonitorView = lazyWithRetry(() =>
  import('./LogicalConsistencyMonitorView').then((m) => ({
    default: m.LogicalConsistencyMonitorView,
  }))
);
const ChapterVersionHistoryView = lazyWithRetry(() =>
  import('./ChapterVersionHistoryView').then((m) => ({
    default: m.ChapterVersionHistoryView,
  }))
);
const SmartResearchAssistantView = lazyWithRetry(() =>
  import('./SmartResearchAssistantView').then((m) => ({
    default: m.SmartResearchAssistantView,
  }))
);
const ConclusionsAnalyzerView = lazyWithRetry(() =>
  import('./ConclusionsAnalyzerView').then((m) => ({
    default: m.ConclusionsAnalyzerView,
  }))
);
const AcademicRecommenderView = lazyWithRetry(() =>
  import('./AcademicRecommenderView').then((m) => ({
    default: m.AcademicRecommenderView,
  }))
);

const AcademicAssistantEngineView = lazyWithRetry(() =>
  import('./AcademicAssistantEngineView').then((m) => ({
    default: m.AcademicAssistantEngineView,
  }))
);
const PlagiarismDetectorView = lazyWithRetry(() =>
  import('./PlagiarismDetectorView').then((m) => ({
    default: m.PlagiarismDetectorView,
  }))
);
const AutoSummarizerView = lazyWithRetry(() =>
  import('./AutoSummarizerView').then((m) => ({
    default: m.AutoSummarizerView,
  }))
);
const KnowledgeCoverageMapView = lazyWithRetry(() =>
  import('./KnowledgeCoverageMapView').then((m) => ({
    default: m.KnowledgeCoverageMapView,
  }))
);
const AcademicReviewSimulatorView = lazyWithRetry(() =>
  import('./AcademicReviewSimulatorView').then((m) => ({
    default: m.AcademicReviewSimulatorView,
  }))
);
const GlossaryExtractorView = lazyWithRetry(() =>
  import('./GlossaryExtractorView').then((m) => ({
    default: m.GlossaryExtractorView,
  }))
);
const CognitiveMapView = lazyWithRetry(() =>
  import('./CognitiveMapView').then((m) => ({
    default: m.CognitiveMapView,
  }))
);
const QuoteVerificationAgentView = lazyWithRetry(() =>
  import('./QuoteVerificationAgentView').then((m) => ({
    default: m.QuoteVerificationAgentView,
  }))
);

const TRUSTED_PORTALS_FOR_CITE = [
  { id: 'ekb', label: 'EKB بنك المعرفة' },
  { id: 'sciencedirect', label: 'ScienceDirect' },
  { id: 'researchgate', label: 'ResearchGate' },
  { id: 'google-scholar', label: 'Google Scholar' },
  { id: 'pubmed', label: 'PubMed / Europe PMC' },
  { id: 'universities', label: 'مستودعات الجامعات العالمية والعربية' },
  { id: 'libraries', label: 'المكتبات العالمية والوطنية' },
  { id: 'heritage', label: 'التراث والمخطوطات المحققة' },
  { id: 'consensus', label: 'Consensus' },
  { id: 'scispace', label: 'SciSpace' },
];

interface ManuscriptStudioProps {
  uid: string;
  authorDefaultName: string;
  projects: AcademicProject[];
  activeProject: AcademicProject | null;
  onSelectProject: (projectId: string) => void;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  chapterVersions?: ChapterVersion[];
  activePageId: string | null;
  onSelectPage: (pageId: string | null) => void;
  onGoToSearch: () => void;
  onGoToSearchWithContext?: (ctx: SearchEngineHandoffContext) => void;
  onGoToSources: () => void;
  onGoToPortals?: () => void;
  requestedStudioView?:
    | 'editor'
    | 'index'
    | 'dashboard'
    | 'analytics'
    | 'peer_review'
    | 'qualitative_linker'
    | 'consistency'
    | 'history'
    | 'smart_research'
    | 'conclusions'
    | 'recommender'
    | 'assistant_engine'
    | 'plagiarism'
    | 'auto_summarizer'
    | 'knowledge_coverage'
    | 'cognitive_map'
    | 'academic_review'
    | 'glossary_extractor'
    | 'quote_verifier'
    | 'readiness'
    | null;
  onClearRequestedStudioView?: () => void;
  requestedToolHandoff?: StudioToolHandoffContext | null;
  onClearRequestedToolHandoff?: () => void;
}


export const ManuscriptStudio: React.FC<ManuscriptStudioProps> = ({
  uid,
  authorDefaultName,
  projects,
  activeProject,
  onSelectProject,
  chapters,
  pages,
  sources,
  chapterVersions = [],
  activePageId,
  onSelectPage,
  onGoToSearch,
  onGoToSearchWithContext,
  onGoToSources,
  onGoToPortals,
  requestedStudioView,
  onClearRequestedStudioView,
  requestedToolHandoff,
  onClearRequestedToolHandoff,
}) => {
  // New Project Modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newAuthor, setNewAuthor] = useState(authorDefaultName || '');
  const [newInstitution, setNewInstitution] = useState('');
  const [newField, setNewField] = useState('');
  const [newDocType, setNewDocType] = useState<DocumentType>('book');
  const [newCitationStyle, setNewCitationStyle] = useState<CitationStyle>('apa7');
  const [newTargetPages, setNewTargetPages] = useState(250);
  const [creatingProject, setCreatingProject] = useState(false);
  const [updatingStyle, setUpdatingStyle] = useState(false);

  // Authoring & Editing States
  const [studioView, setStudioView] = useState<
    | 'editor'
    | 'index'
    | 'dashboard'
    | 'analytics'
    | 'peer_review'
    | 'qualitative_linker'
    | 'consistency'
    | 'history'
    | 'smart_research'
    | 'conclusions'
    | 'recommender'
    | 'assistant_engine'
    | 'plagiarism'
    | 'auto_summarizer'
    | 'knowledge_coverage'
    | 'cognitive_map'
    | 'academic_review'
    | 'glossary_extractor'
    | 'quote_verifier'
    | 'readiness'
  >('editor');

  const [activeSearchBridgeContext, setActiveSearchBridgeContext] =
    useState<StudioToolHandoffContext | null>(null);
  const [externalDraftForAssistant, setExternalDraftForAssistant] = useState<string | null>(null);

  useEffect(() => {
    if (requestedStudioView) {
      setStudioView(requestedStudioView);
      onClearRequestedStudioView?.();
    }
  }, [requestedStudioView, onClearRequestedStudioView]);

  useEffect(() => {
    if (!requestedToolHandoff) return;
    setActiveSearchBridgeContext(requestedToolHandoff);

    const target = requestedToolHandoff.targetToolId;
    if (target === 'inspector_assistant') {
      setStudioView('editor');
      setInspectorTab('assistant');
      if (requestedToolHandoff.readyParagraph) {
        setExternalDraftForAssistant(requestedToolHandoff.readyParagraph);
      }
    } else if (target === 'inspector_citations') {
      setStudioView('editor');
      setInspectorTab('citations');
    } else if (target === 'inspector_audit') {
      setStudioView('editor');
      setInspectorTab('audit');
    } else if (target === 'linguistic_agent') {
      setStudioView('editor');
      setInspectorTab('audit');
      setAuditSubTab('literary_agent');
    } else if (
      target === 'smart_research' ||
      target === 'conclusions' ||
      target === 'recommender' ||
      target === 'assistant_engine' ||
      target === 'plagiarism' ||
      target === 'auto_summarizer' ||
      target === 'knowledge_coverage' ||
      target === 'cognitive_map' ||
      target === 'academic_review' ||
      target === 'glossary_extractor' ||
      target === 'quote_verifier' ||
      target === 'consistency' ||
      target === 'qualitative_linker' ||
      target === 'readiness' ||
      target === 'peer_review' ||
      target === 'analytics' ||
      target === 'editor'
    ) {
      setStudioView(target);
    } else if (target === 'narrative_flow') {
      setStudioView('dashboard');
    }

    if (requestedToolHandoff.synthesisSummary || requestedToolHandoff.fromSearchQuery) {
      setAuthorGuidance((curr) =>
        curr.trim()
          ? curr
          : requestedToolHandoff.synthesisSummary ||
            `التركيز البحثي المحوّل من محرك البحث: ${requestedToolHandoff.fromSearchQuery}`
      );
    }

    onClearRequestedToolHandoff?.();
  }, [requestedToolHandoff, onClearRequestedToolHandoff]);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<'preview' | 'edit'>('preview');
  const [manuscriptQuery, setManuscriptQuery] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftDirty, setDraftDirty] = useState(false);
  const [editSaveStatus, setEditSaveStatus] = useState<'idle' | 'pending' | 'saving' | 'saved'>('idle');
  const [authorGuidance, setAuthorGuidance] = useState('');
  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [authoringLoading, setAuthoringLoading] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Analysis & Audit Inspector + Linguistic Corrector
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const [auditSubTab, setAuditSubTab] = useState<'literary_agent' | 'orthography_integrity'>('literary_agent');
  const [linguisticLoading, setLinguisticLoading] = useState(false);
  const [linguisticResult, setLinguisticResult] = useState<LinguisticCorrectionResult | null>(null);
  const [applyingCorrections, setApplyingCorrections] = useState(false);
  const [literaryAgentLoading, setLiteraryAgentLoading] = useState(false);
  const [literaryAgentResult, setLiteraryAgentResult] = useState<LiteraryLinguisticAgentResult | null>(null);
  const [applyingLiteraryEdit, setApplyingLiteraryEdit] = useState(false);
  const [literaryEditingIntensity, setLiteraryEditingIntensity] =
    useState<LiteraryEditingIntensity>('rhetorical_polish');
  const [selectedSourceToCite, setSelectedSourceToCite] = useState('');
  const [customFootnotePageRef, setCustomFootnotePageRef] = useState('');
  const [selectedPortalsForCite, setSelectedPortalsForCite] = useState<string[]>([
    'ekb',
    'sciencedirect',
    'researchgate',
    'google-scholar',
  ]);
  const [autoCiteLoading, setAutoCiteLoading] = useState(false);
  const [autoCiteNotice, setAutoCiteNotice] = useState<string | null>(null);
  const [egyptianProfessorsOnly, setEgyptianProfessorsOnly] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'assistant' | 'citations' | 'formatting' | 'audit'>('assistant');
  const [selectedParagraphIndex, setSelectedParagraphIndex] = useState<number | null>(0);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [showDocxExportModal, setShowDocxExportModal] = useState(false);
  const [defaultIncludeGlossaryOnExport, setDefaultIncludeGlossaryOnExport] = useState<boolean | undefined>(undefined);
  const [glossaryEntries, setGlossaryEntries] = useState<AcademicGlossaryEntry[]>([]);
  const [academicReviewReportsByChapter, setAcademicReviewReportsByChapter] = useState<
    Record<string, AcademicReviewSimulationResult>
  >({});
  const [cognitiveMapAiEnrichment, setCognitiveMapAiEnrichment] =
    useState<CognitiveMapAiEnrichment | null>(null);
  const [narrativeFlowAiReport, setNarrativeFlowAiReport] =
    useState<NarrativeFlowAiReport | null>(null);
  const [quoteVerificationAiResult, setQuoteVerificationAiResult] =
    useState<QuoteVerificationAiResult | null>(null);
  const [dismissedQuoteAlertCount, setDismissedQuoteAlertCount] = useState<number | null>(null);

  useEffect(() => {
    setDismissedQuoteAlertCount(null);
    if (!activeProject?.id) {
      setGlossaryEntries([]);
      setAcademicReviewReportsByChapter({});
      setCognitiveMapAiEnrichment(null);
      setNarrativeFlowAiReport(null);
      setQuoteVerificationAiResult(null);
      return;
    }
    try {
      const rawGloss = localStorage.getItem(`academic_glossary_${activeProject.id}`);
      setGlossaryEntries(rawGloss ? (JSON.parse(rawGloss) as AcademicGlossaryEntry[]) : []);
    } catch {
      setGlossaryEntries([]);
    }
    try {
      const rawRev = localStorage.getItem(`academic_review_sim_${activeProject.id}`);
      setAcademicReviewReportsByChapter(
        rawRev ? (JSON.parse(rawRev) as Record<string, AcademicReviewSimulationResult>) : {}
      );
    } catch {
      setAcademicReviewReportsByChapter({});
    }
    try {
      const rawCog = localStorage.getItem(`academic_cognitive_map_${activeProject.id}`);
      setCognitiveMapAiEnrichment(
        rawCog ? (JSON.parse(rawCog) as CognitiveMapAiEnrichment) : null
      );
    } catch {
      setCognitiveMapAiEnrichment(null);
    }
    try {
      const rawFlow = localStorage.getItem(`academic_narrative_flow_${activeProject.id}`);
      setNarrativeFlowAiReport(
        rawFlow ? (JSON.parse(rawFlow) as NarrativeFlowAiReport) : null
      );
    } catch {
      setNarrativeFlowAiReport(null);
    }
    try {
      const rawQv = localStorage.getItem(`academic_quote_verify_${activeProject.id}`);
      setQuoteVerificationAiResult(
        rawQv ? (JSON.parse(rawQv) as QuoteVerificationAiResult) : null
      );
    } catch {
      setQuoteVerificationAiResult(null);
    }
  }, [activeProject?.id]);

  const handleUpdateGlossaryEntries = useCallback(
    (nextEntries: AcademicGlossaryEntry[]) => {
      setGlossaryEntries(nextEntries);
      if (activeProject?.id) {
        try {
          localStorage.setItem(`academic_glossary_${activeProject.id}`, JSON.stringify(nextEntries));
        } catch {
          // ignore localStorage quota errors
        }
      }
    },
    [activeProject?.id]
  );

  const handleSaveAcademicReviewReport = useCallback(
    (chapterId: string, report: AcademicReviewSimulationResult) => {
      setAcademicReviewReportsByChapter((prev) => {
        const next = { ...prev, [chapterId]: report };
        if (activeProject?.id) {
          try {
            localStorage.setItem(`academic_review_sim_${activeProject.id}`, JSON.stringify(next));
          } catch {
            // ignore localStorage quota errors
          }
        }
        return next;
      });
    },
    [activeProject?.id]
  );

  const handleSaveCognitiveMapAiEnrichment = useCallback(
    (enrichment: CognitiveMapAiEnrichment) => {
      setCognitiveMapAiEnrichment(enrichment);
      if (activeProject?.id) {
        try {
          localStorage.setItem(
            `academic_cognitive_map_${activeProject.id}`,
            JSON.stringify(enrichment)
          );
        } catch {
          // ignore localStorage quota errors
        }
      }
    },
    [activeProject?.id]
  );

  const handleSaveNarrativeFlowAiReport = useCallback(
    (report: NarrativeFlowAiReport) => {
      setNarrativeFlowAiReport(report);
      if (activeProject?.id) {
        try {
          localStorage.setItem(
            `academic_narrative_flow_${activeProject.id}`,
            JSON.stringify(report)
          );
        } catch {
          // ignore localStorage quota errors
        }
      }
    },
    [activeProject?.id]
  );

  const handleSaveQuoteVerificationAiResult = useCallback(
    (res: QuoteVerificationAiResult) => {
      setQuoteVerificationAiResult(res);
      if (activeProject?.id) {
        try {
          localStorage.setItem(
            `academic_quote_verify_${activeProject.id}`,
            JSON.stringify(res)
          );
        } catch {
          // ignore localStorage quota errors
        }
      }
    },
    [activeProject?.id]
  );
  const [exportModalInitialFormat, setExportModalInitialFormat] = useState<'docx' | 'pdf' | 'latex'>('docx');
  const [autoFormatLoading, setAutoFormatLoading] = useState(false);
  const [batchFormatProgress, setBatchFormatProgress] = useState<string | null>(null);
  const [lastFormatResult, setLastFormatResult] = useState<AutoFormatResult | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [complianceReviewMode, setComplianceReviewMode] = useState(false);
  const [applyingComplianceFixId, setApplyingComplianceFixId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const focusContainerRef = useRef<HTMLDivElement | null>(null);
  const [instantWatchdogAlert, setInstantWatchdogAlert] = useState<{
    alert: OverusedCitationAlert;
    detectedInLiveDraft: boolean;
  } | null>(null);
  const [watchdogTrigger, setWatchdogTrigger] = useState<{
    alertKey: string;
    autoDiscover: boolean;
    seq: number;
  } | null>(null);
  const watchdogBootedProjectRef = useRef<string | null>(null);
  const prevOverusedCountsRef = useRef<Record<string, number>>({});
  const [instantConceptOverlapAlert, setInstantConceptOverlapAlert] = useState<ConceptOverlapItem | null>(
    null
  );
  const [conceptOverlapTrigger, setConceptOverlapTrigger] = useState<{
    overlapId?: string;
    runDeepScan?: boolean;
    seq: number;
  } | null>(null);
  const conceptMonitorBootRef = useRef<string | null>(null);
  const prevConceptOverlapKeysRef = useRef<Set<string>>(new Set());
  const [instantThesisConflictAlert, setInstantThesisConflictAlert] =
    useState<LogicalConsistencyAlert | null>(null);
  const consistencyBootRef = useRef<string | null>(null);
  const prevThesisConflictKeysRef = useRef<Set<string>>(new Set());

  // Evidence Pack & Mandatory POST /v1/audit Gate State
  const [ownerApprovedUnverifiedIds, setOwnerApprovedUnverifiedIds] = useState<string[]>([]);
  const handleToggleOwnerUnverifiedApproval = useCallback((sourceId: string) => {
    setOwnerApprovedUnverifiedIds((prev) =>
      prev.includes(sourceId) ? prev.filter((id) => id !== sourceId) : [...prev, sourceId]
    );
  }, []);

  interface DiscoveredSourceDraft {
    title: string;
    authors: string;
    publicationPlace?: string;
    year?: string;
    publisherOrJournal?: string;
    databaseProvider: string;
    doiOrUrl: string;
    language?: 'ar' | 'foreign';
    analyticalSummary?: string;
    keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
  }

  interface BlockedAuditDraftState {
    chapter: Chapter;
    pageNumber: number;
    sectionTitle: string;
    content: string;
    footnotes: FootnoteItem[];
    newlyDiscoveredSources: DiscoveredSourceDraft[];
    evidencePack: EvidencePack;
    audit: EvidenceAuditResponse;
    prevTail: string;
    guidanceSnapshot: string;
  }

  const [blockedAuditDraft, setBlockedAuditDraft] = useState<BlockedAuditDraftState | null>(null);
  const [stashedBlockedDraft, setStashedBlockedDraft] = useState<BlockedAuditDraftState | null>(null);
  const [blockedDraftText, setBlockedDraftText] = useState('');
  const [clarificationReply, setClarificationReply] = useState('');
  const [blockedDraftReauditing, setBlockedDraftReauditing] = useState(false);
  const [blockedDraftAutoFixing, setBlockedDraftAutoFixing] = useState(false);
  const [blockedDraftRegenerating, setBlockedDraftRegenerating] = useState(false);
  const [blockedDraftError, setBlockedDraftError] = useState<string | null>(null);
  const [blockedDraftAutoFixNotes, setBlockedDraftAutoFixNotes] = useState<string[]>([]);

  // Order pages by Chapter 1..N then pageNumber so numbering starts cleanly from Chapter 1 Page 1
  const orderedPages = useMemo(() => {
    const chOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
    return [...pages].sort((a, b) => {
      const ca = chOrder.get(a.chapterId) ?? 9999;
      const cb = chOrder.get(b.chapterId) ?? 9999;
      if (ca !== cb) return ca - cb;
      return a.pageNumber - b.pageNumber;
    });
  }, [chapters, pages]);

  const displayPageNumberById = useMemo(() => {
    const map = new Map<string, number>();
    orderedPages.forEach((p, idx) => map.set(p.id, idx + 1));
    return map;
  }, [orderedPages]);

  const citationUsages = useMemo(() => countSourceCitationUsages(pages, sources), [pages, sources]);
  const sourcePageLocations = useMemo(
    () => getSourcePageLocations(orderedPages, sources),
    [orderedPages, sources]
  );

  const getUsedElsewhereTitles = useCallback(
    (excludePageId?: string): string[] => {
      const usedSet = new Set<string>();
      for (const s of sources) {
        const locs = sourcePageLocations.get(s.id) || [];
        if (locs.some((l) => l.pageId !== excludePageId)) {
          usedSet.add(s.title.trim());
        }
      }
      for (const pg of orderedPages) {
        if (pg.id === excludePageId) continue;
        for (const fn of pg.footnotes || []) {
          if (fn.sourceTitle?.trim()) usedSet.add(fn.sourceTitle.trim());
        }
      }
      return Array.from(usedSet);
    },
    [orderedPages, sourcePageLocations, sources]
  );

  // Resolve Active Chapter & Active Page
  const activePage = useMemo(() => {
    if (orderedPages.length === 0) return null;
    return orderedPages.find((p) => p.id === activePageId) || orderedPages[0];
  }, [orderedPages, activePageId]);

  const activeChapter = useMemo(() => {
    if (chapters.length === 0) return null;
    if (selectedChapterId) {
      const found = chapters.find((c) => c.id === selectedChapterId);
      if (found) return found;
    }
    if (activePage) {
      const found = chapters.find((c) => c.id === activePage.chapterId);
      if (found) return found;
    }
    return chapters[0];
  }, [chapters, selectedChapterId, activePage]);

  const STUDIO_TOOL_LABELS: Record<string, string> = {
    editor: 'محرر المخطوط',
    smart_research: 'المساعد البحثي الذكي',
    conclusions: 'محلل الاستنتاجات',
    recommender: 'محرك التوصية الأكاديمية',
    assistant_engine: 'محرك مساعد البحث الأكاديمي',
    plagiarism: 'كاشف الانتحال العلمي',
    auto_summarizer: 'مساعد التلخيص التلقائي',
    knowledge_coverage: 'خريطة التغطية المعرفية (D3)',
    cognitive_map: 'الخريطة المعرفية للشبكة الدلالية (D3)',
    consistency: 'مراقب الاتساق المنطقي',
    qualitative_linker: 'محكم الدراسات النوعية',
    readiness: 'بوابة الجاهزية والتحكيم',
    peer_review: 'محاكاة مراجعة الأقران',
    academic_review: 'محاكي المراجعة الأكاديمية',
    glossary_extractor: 'مستخرج المصطلحات الأكاديمية',
    quote_verifier: 'وكيل فحص الاقتباسات والمصادر',
    narrative_flow: 'محلل تدفق السرد عبر الفصول',
    analytics: 'المحلل الإحصائي',
    inspector_assistant: 'مساعد الكتابة والصياغة',
    inspector_citations: 'مساعد التوثيق الذكي والحواشي',
    linguistic_agent: 'وكيل التدقيق اللغوي والأدبي والمصطلحات',
  };

  const triggerSearchOrchestratorBridge = useCallback(
    (sourceToolId: StudioAiToolId = 'editor', autoRunOrchestrator = true, customQuery?: string) => {
      if (!onGoToSearchWithContext) {
        onGoToSearch();
        return;
      }
      const queryText = (
        customQuery ||
        activeChapter?.title ||
        activePage?.sectionTitle ||
        activeProject?.title ||
        ''
      ).trim();

      onGoToSearchWithContext({
        query: queryText,
        sourceToolId,
        sourceToolLabelAr: STUDIO_TOOL_LABELS[sourceToolId] || 'استوديو التأليف',
        chapterId: activeChapter?.id,
        chapterTitle: activeChapter?.title,
        specialty: activeProject?.field || undefined,
        egyptianProfessorsOnly,
        autoRunOrchestrator,
      });
    },
    [
      onGoToSearchWithContext,
      onGoToSearch,
      activeChapter,
      activePage?.sectionTitle,
      activeProject?.title,
      activeProject?.field,
      egyptianProfessorsOnly,
    ]
  );

  const totalDraftedWords = useMemo(
    () => pages.reduce((acc, p) => acc + (p.wordCount || 0), 0),
    [pages]
  );

  const liveActiveWordCount = useMemo(() => {
    if (editMode === 'edit') {
      const trimmed = draftContent.trim();
      return trimmed ? trimmed.split(/\s+/).length : 0;
    }
    return activePage?.wordCount || 0;
  }, [editMode, draftContent, activePage?.wordCount]);

  const activeFormattingProfile = useMemo(
    () =>
      activeProject
        ? resolveFormattingProfile(activeProject.citationStyle, activeProject.formattingConfig)
        : CANONICAL_FORMATTING_PROFILES.arabic_academic,
    [activeProject]
  );

  const canvasClasses = useMemo(
    () => getCanvasFormattingClasses(activeFormattingProfile),
    [activeFormattingProfile]
  );

  const activePageCompliance = useMemo(() => {
    if (!activePage || !activeProject) return null;
    return evaluatePageCitationCompliance(
      activePage,
      orderedPages,
      sources,
      activeProject.citationStyle,
      displayPageNumberById
    );
  }, [activePage, activeProject, orderedPages, sources, displayPageNumberById]);

  // Real-time live-draft pages array so typing/pasting inline citations triggers watchdog immediately before Firestore debounce
  const liveMonitoredPages = useMemo(() => {
    if (!activePage || editMode !== 'edit') return orderedPages;
    return orderedPages.map((pg) =>
      pg.id === activePage.id
        ? {
            ...pg,
            sectionTitle: draftTitle,
            content: draftContent,
          }
        : pg
    );
  }, [orderedPages, activePage, editMode, draftTitle, draftContent]);

  const activeComplianceTargetPage = useMemo(() => {
    if (!activePage) return null;
    if (editMode === 'edit') {
      return {
        ...activePage,
        sectionTitle: draftTitle,
        content: draftContent,
      };
    }
    return activePage;
  }, [activePage, editMode, draftTitle, draftContent]);

  const activePageComplianceReview = useMemo(() => {
    if (!activeComplianceTargetPage || !activeProject) return null;
    return evaluatePageComplianceReview({
      page: activeComplianceTargetPage,
      allPages: liveMonitoredPages,
      sources,
      citationStyle: activeProject.citationStyle,
      displayPageNumById: displayPageNumberById,
    });
  }, [activeComplianceTargetPage, activeProject, liveMonitoredPages, sources, displayPageNumberById]);

  const citationMonitor = useMemo(
    () =>
      analyzeManuscriptCitationMonitor(
        liveMonitoredPages,
        sources,
        displayPageNumberById,
        MAX_MANUSCRIPT_CITATIONS_BEFORE_ALERT
      ),
    [liveMonitoredPages, sources, displayPageNumberById]
  );

  const overusedCitations = citationMonitor.overusedAlerts;

  // Instant Real-Time Watchdog Notification whenever any reference crosses > 3 citations or increments while working
  useEffect(() => {
    const projectId = activeProject?.id || null;
    if (!projectId) {
      watchdogBootedProjectRef.current = null;
      prevOverusedCountsRef.current = {};
      setInstantWatchdogAlert(null);
      return;
    }

    const nextCounts: Record<string, number> = {};
    for (const a of overusedCitations) {
      nextCounts[a.canonicalKey] = a.citationCount;
    }

    if (watchdogBootedProjectRef.current !== projectId) {
      watchdogBootedProjectRef.current = projectId;
      prevOverusedCountsRef.current = nextCounts;
      setInstantWatchdogAlert(null);
      return;
    }

    const newlyCrossed = overusedCitations.find((a) => {
      const prevCount = prevOverusedCountsRef.current[a.canonicalKey] ?? 0;
      return a.citationCount > prevCount;
    });

    prevOverusedCountsRef.current = nextCounts;

    if (newlyCrossed) {
      setInstantWatchdogAlert({
        alert: newlyCrossed,
        detectedInLiveDraft: Boolean(
          activePage &&
            editMode === 'edit' &&
            newlyCrossed.occurrences.some((o) => o.pageId === activePage.id && o.sourceLocation === 'inline')
        ),
      });
    } else {
      setInstantWatchdogAlert((curr) => {
        if (!curr) return null;
        const stillExists = overusedCitations.find((a) => a.canonicalKey === curr.alert.canonicalKey);
        return stillExists ? { ...curr, alert: stillExists } : null;
      });
    }
  }, [activeProject?.id, overusedCitations, activePage, editMode]);

  // Real-time Cross-Chapter Concept & Idea Overlap Watchdog
  const conceptOverlapMonitor = useMemo(
    () =>
      detectCrossChapterConceptOverlaps(
        activeChapter ?? undefined,
        chapters,
        liveMonitoredPages,
        displayPageNumberById,
        activeProject?.title || ''
      ),
    [activeChapter, chapters, liveMonitoredPages, displayPageNumberById, activeProject?.title]
  );

  useEffect(() => {
    const scopeKey =
      activeProject?.id && activeChapter?.id ? `${activeProject.id}::${activeChapter.id}` : null;
    if (!scopeKey) {
      conceptMonitorBootRef.current = null;
      prevConceptOverlapKeysRef.current = new Set();
      setInstantConceptOverlapAlert(null);
      return;
    }

    const getOverlapSignature = (o: ConceptOverlapItem) =>
      `${o.previousChapterId}::${o.sharedConcepts.slice(0, 2).join('|')}::${o.currentExcerpt.slice(0, 45)}`;

    const currentKeys = new Set(conceptOverlapMonitor.overlaps.map(getOverlapSignature));

    if (conceptMonitorBootRef.current !== scopeKey) {
      conceptMonitorBootRef.current = scopeKey;
      prevConceptOverlapKeysRef.current = currentKeys;
      setInstantConceptOverlapAlert(null);
      return;
    }

    const newlyIntroduced = conceptOverlapMonitor.overlaps.find(
      (o) => !prevConceptOverlapKeysRef.current.has(getOverlapSignature(o))
    );
    prevConceptOverlapKeysRef.current = currentKeys;

    if (newlyIntroduced) {
      setInstantConceptOverlapAlert(newlyIntroduced);
    } else if (conceptOverlapMonitor.overlaps.length === 0) {
      setInstantConceptOverlapAlert(null);
    }
  }, [activeProject?.id, activeChapter?.id, conceptOverlapMonitor.overlaps]);

  // Cross-Chapter Project-Wide Logical Consistency Monitor (Theses Conflicts + Unjustified Repetitions)
  const logicalConsistencyReport = useMemo(
    () =>
      analyzeLogicalConsistency(
        chapters,
        liveMonitoredPages,
        displayPageNumberById,
        activeProject?.title || ''
      ),
    [chapters, liveMonitoredPages, displayPageNumberById, activeProject?.title]
  );

  // Automatic Real-Time Direct Quote Verification & Source Cross-Check Report
  const quoteVerificationReport = useMemo(
    () =>
      analyzeQuoteVerification(
        liveMonitoredPages,
        sources,
        chapters,
        displayPageNumberById
      ),
    [liveMonitoredPages, sources, chapters, displayPageNumberById]
  );

  useEffect(() => {
    const projectKey = activeProject?.id || null;
    if (!projectKey) {
      consistencyBootRef.current = null;
      prevThesisConflictKeysRef.current = new Set();
      setInstantThesisConflictAlert(null);
      return;
    }

    const conflicts = logicalConsistencyReport.alerts.filter(
      (a) => a.alertType === 'thesis_conflict'
    );
    const sig = (a: LogicalConsistencyAlert) =>
      `${a.partAChapterOrder}::${a.partBChapterOrder}::${a.conceptLabel}::${a.partBExcerpt.slice(0, 40)}`;
    const curKeys = new Set(conflicts.map(sig));

    if (consistencyBootRef.current !== projectKey) {
      consistencyBootRef.current = projectKey;
      prevThesisConflictKeysRef.current = curKeys;
      setInstantThesisConflictAlert(null);
      return;
    }

    const newConflict = conflicts.find((c) => !prevThesisConflictKeysRef.current.has(sig(c)));
    prevThesisConflictKeysRef.current = curKeys;

    if (newConflict) {
      setInstantThesisConflictAlert(newConflict);
    } else if (conflicts.length === 0) {
      setInstantThesisConflictAlert(null);
    }
  }, [activeProject?.id, logicalConsistencyReport.alerts]);

  const sourceBalanceBias = useMemo<'ar' | 'foreign' | 'balanced'>(() => {
    const balance = computeSourceBalance(sources);
    if (balance.arabicPct < 55) return 'ar';
    if (balance.foreignPct < 35) return 'foreign';
    return 'balanced';
  }, [sources]);

  // Real-time Full-Manuscript Scientific Integrity Index (Sidebar Toolbar Watchdog)
  const scientificIntegrityMetrics = useMemo(
    () =>
      computeScientificIntegrityMetrics({
        activeProject,
        activeChapter,
        chapters,
        livePages: liveMonitoredPages,
        sources,
        citationMonitor,
        conceptOverlapMonitor,
        logicalConsistencyReport,
      }),
    [
      activeProject,
      activeChapter,
      chapters,
      liveMonitoredPages,
      sources,
      citationMonitor,
      conceptOverlapMonitor,
      logicalConsistencyReport,
    ]
  );

  // Monotonic per-chapter version counter ref so consecutive baseline + AI saves get ordered version numbers
  const chapterVersionCounterRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    const nextMap = new Map<string, number>();
    for (const v of chapterVersions) {
      const curr = nextMap.get(v.chapterId) || 0;
      if ((v.versionNumber || 0) > curr) nextMap.set(v.chapterId, v.versionNumber);
    }
    chapterVersionCounterRef.current = nextMap;
  }, [chapterVersions, activeProject?.id]);

  const recordChapterVersionSnapshot = useCallback(
    async (params: {
      chapterId: string;
      label: string;
      editOrigin: VersionEditOrigin;
      isAiEdit: boolean;
      aiFeatureName?: string;
      targetPageId?: string;
      targetPageNumber?: number;
      aiModifiedSegments?: string[];
      overridePageState?: {
        pageId: string;
        content: string;
        sectionTitle?: string;
        linguisticScore?: number;
        humanityScore?: number;
      };
      newlyCreatedPage?: ManuscriptPage;
    }) => {
      if (!activeProject) return;
      const targetChapter = chapters.find((c) => c.id === params.chapterId);
      if (!targetChapter) return;

      let effectivePages = orderedPages.filter((p) => p.chapterId === targetChapter.id);
      if (params.overridePageState) {
        const ov = params.overridePageState;
        effectivePages = effectivePages.map((p) =>
          p.id === ov.pageId
            ? {
                ...p,
                content: ov.content,
                sectionTitle: ov.sectionTitle ?? p.sectionTitle,
                linguisticScore: ov.linguisticScore ?? p.linguisticScore,
                humanityScore: ov.humanityScore ?? p.humanityScore,
              }
            : p
        );
      }
      if (
        params.newlyCreatedPage &&
        !effectivePages.some((p) => p.id === params.newlyCreatedPage!.id)
      ) {
        effectivePages = [...effectivePages, params.newlyCreatedPage];
      }

      const snapshotText = buildChapterSnapshotText(
        targetChapter,
        effectivePages,
        displayPageNumberById
      );
      if (!snapshotText.trim()) return;

      const nextVerNum =
        Math.max(
          chapterVersionCounterRef.current.get(targetChapter.id) || 0,
          ...chapterVersions
            .filter((v) => v.chapterId === targetChapter.id)
            .map((v) => v.versionNumber || 0)
        ) + 1;
      chapterVersionCounterRef.current.set(targetChapter.id, nextVerNum);

      const lingScores = effectivePages
        .map((p) => p.linguisticScore)
        .filter((n): n is number => typeof n === 'number');
      const humScores = effectivePages
        .map((p) => p.humanityScore)
        .filter((n): n is number => typeof n === 'number');

      try {
        await saveChapterVersion(uid, activeProject.id, {
          chapterId: targetChapter.id,
          chapterOrder: targetChapter.orderIndex,
          chapterTitle: targetChapter.title,
          versionNumber: nextVerNum,
          label: params.label,
          editOrigin: params.editOrigin,
          isAiEdit: params.isAiEdit,
          aiFeatureName: params.aiFeatureName,
          targetPageId: params.targetPageId,
          targetPageNumber: params.targetPageNumber,
          snapshotText,
          aiModifiedSegments: (params.aiModifiedSegments || [])
            .map((s) => s.trim())
            .filter((s) => s.length >= 4)
            .slice(0, 40),
          wordCount: countArabicWords(snapshotText),
          avgLinguisticScore:
            lingScores.length > 0
              ? Math.round(lingScores.reduce((a, b) => a + b, 0) / lingScores.length)
              : undefined,
          avgHumanityScore:
            humScores.length > 0
              ? Math.round(humScores.reduce((a, b) => a + b, 0) / humScores.length)
              : undefined,
        });
      } catch {
        // Non-blocking background history save so primary writing action never fails
      }
    },
    [activeProject, chapters, orderedPages, displayPageNumberById, chapterVersions, uid]
  );

  const ensurePreAiBaselineSnapshot = useCallback(
    async (chapterId: string, reasonLabel = 'حالة الفصل قبل تعديل الذكاء الاصطناعي') => {
      if (!activeProject) return;
      const targetChapter = chapters.find((c) => c.id === chapterId);
      if (!targetChapter) return;
      const currentChapterPages = orderedPages.filter((p) => p.chapterId === chapterId);
      if (currentChapterPages.length === 0) return;

      const currentSnapshot = buildChapterSnapshotText(
        targetChapter,
        currentChapterPages,
        displayPageNumberById
      );
      if (!currentSnapshot.trim()) return;

      const latestExisting = chapterVersions
        .filter((v) => v.chapterId === chapterId)
        .sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0))[0];

      const needsBaseline =
        !latestExisting ||
        Math.abs(countArabicWords(currentSnapshot) - (latestExisting.wordCount || 0)) >= 8 ||
        latestExisting.snapshotText.trim() !== currentSnapshot.trim();

      if (needsBaseline) {
        await recordChapterVersionSnapshot({
          chapterId,
          label: reasonLabel,
          editOrigin: 'manual',
          isAiEdit: false,
        });
      }
    },
    [activeProject, chapters, orderedPages, displayPageNumberById, chapterVersions, recordChapterVersionSnapshot]
  );

  const chapterById = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);

  const manuscriptSearchResults = useMemo(() => {
    const q = manuscriptQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: Array<{
      page: ManuscriptPage;
      displayPageNum: number;
      chapterTitle: string;
      snippet: string;
    }> = [];

    for (const pg of orderedPages) {
      const titleText = pg.sectionTitle || '';
      const bodyText = pg.content || '';
      const footnoteText = (pg.footnotes || []).map((f) => f.text).join(' ');
      const haystacks = [
        { label: '', text: titleText },
        { label: '', text: bodyText },
        { label: 'حاشية: ', text: footnoteText },
      ];
      let hitSnippet = '';
      for (const h of haystacks) {
        const idx = h.text.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 32);
          const end = Math.min(h.text.length, idx + q.length + 58);
          const prefix = start > 0 ? '...' : '';
          const suffix = end < h.text.length ? '...' : '';
          hitSnippet = `${h.label}${prefix}${h.text.slice(start, end).replace(/\s+/g, ' ')}${suffix}`;
          break;
        }
      }
      if (hitSnippet) {
        const ch = chapterById.get(pg.chapterId);
        matches.push({
          page: pg,
          displayPageNum: displayPageNumberById.get(pg.id) ?? pg.pageNumber,
          chapterTitle: ch?.title || 'فصل غير معنون',
          snippet: hitSnippet,
        });
        if (matches.length >= 25) break;
      }
    }
    return matches;
  }, [manuscriptQuery, orderedPages, chapterById, displayPageNumberById]);

  const activePageRef = useRef<ManuscriptPage | null>(activePage);
  const draftTitleRef = useRef(draftTitle);
  const draftContentRef = useRef(draftContent);
  const draftDirtyRef = useRef(draftDirty);
  const lastSyncedPageIdRef = useRef<string | null>(null);

  activePageRef.current = activePage;
  draftTitleRef.current = draftTitle;
  draftContentRef.current = draftContent;
  draftDirtyRef.current = draftDirty;

  useEffect(() => {
    if (!activePage) {
      lastSyncedPageIdRef.current = null;
      setDraftTitle('');
      setDraftContent('');
      setDraftDirty(false);
      setEditSaveStatus('idle');
      return;
    }

    if (activePage.id !== lastSyncedPageIdRef.current) {
      lastSyncedPageIdRef.current = activePage.id;
      setDraftTitle(activePage.sectionTitle || '');
      setDraftContent(activePage.content || '');
      setDraftDirty(false);
      setEditSaveStatus('idle');
      return;
    }

    if (!draftDirtyRef.current) {
      setDraftTitle(activePage.sectionTitle || '');
      setDraftContent(activePage.content || '');
    }
  }, [activePage]);

  const flushPendingEdit = useCallback(async () => {
    const targetPage = activePageRef.current;
    if (!activeProject || !targetPage || !draftDirtyRef.current) return;
    const nextTitle = draftTitleRef.current;
    const nextContent = draftContentRef.current;
    draftDirtyRef.current = false;
    setDraftDirty(false);
    setEditSaveStatus('saving');
    try {
      await createOrSavePage(uid, activeProject.id, {
        id: targetPage.id,
        chapterId: targetPage.chapterId,
        pageNumber: targetPage.pageNumber,
        sectionTitle: nextTitle,
        content: nextContent,
        footnotes: targetPage.footnotes,
        humanityScore: targetPage.humanityScore,
        linguisticScore: targetPage.linguisticScore,
        citationAuditStatus: targetPage.citationAuditStatus,
      });
      setEditSaveStatus('saved');

      const chVersions = chapterVersions
        .filter((v) => v.chapterId === targetPage.chapterId)
        .sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
      const prevWords = chVersions[0]?.wordCount ?? 0;
      const newWords = countArabicWords(nextContent);
      if (chVersions.length === 0 ? newWords >= 10 : Math.abs(newWords - prevWords) >= 25) {
        void recordChapterVersionSnapshot({
          chapterId: targetPage.chapterId,
          label: `تحرير يدوي · ص ${toArabicIndic(
            displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
          )}`,
          editOrigin: 'manual',
          isAiEdit: false,
          targetPageId: targetPage.id,
          targetPageNumber: targetPage.pageNumber,
          overridePageState: {
            pageId: targetPage.id,
            content: nextContent,
            sectionTitle: nextTitle,
          },
        });
      }
    } catch (err) {
      draftDirtyRef.current = true;
      setDraftDirty(true);
      setEditSaveStatus('pending');
      setError(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    }
  }, [activeProject, uid, chapterVersions, displayPageNumberById, recordChapterVersionSnapshot]);

  useEffect(() => {
    if (!draftDirty || editMode !== 'edit') return;
    const timer = window.setTimeout(() => {
      void flushPendingEdit();
    }, 750);
    return () => window.clearTimeout(timer);
  }, [draftDirty, draftTitle, draftContent, editMode, flushPendingEdit]);

  const handleNavigateToPage = async (pageId: string | null, chapterId?: string) => {
    if (draftDirtyRef.current) {
      await flushPendingEdit();
    }
    if (chapterId) setSelectedChapterId(chapterId);
    onSelectPage(pageId);
  };

  const handleToggleEditMode = async () => {
    if (editMode === 'edit' && draftDirtyRef.current) {
      await flushPendingEdit();
    }
    setEditMode((m) => (m === 'preview' ? 'edit' : 'preview'));
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!focusMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        void flushPendingEdit();
        setFocusMode(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusMode, flushPendingEdit]);

  const toggleBrowserFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        const targetEl = focusContainerRef.current || document.documentElement;
        if (targetEl && typeof targetEl.requestFullscreen === 'function') {
          await targetEl.requestFullscreen();
        }
      }
    } catch {
      // Embedded preview iframes may restrict native Fullscreen API; keep Focus Mode overlay active cleanly.
    }
  };

  const handleEnterFocusMode = async (withFullscreen = false) => {
    setStudioView('editor');
    setFocusMode(true);
    if (activePage && editMode === 'preview') {
      setEditMode('edit');
    }
    if (withFullscreen) {
      try {
        const targetEl = focusContainerRef.current || document.documentElement;
        if (!document.fullscreenElement && targetEl && typeof targetEl.requestFullscreen === 'function') {
          await targetEl.requestFullscreen();
        }
      } catch {
        // Fallback gracefully to distraction-free Focus Mode overlay when iframe restricts Fullscreen API.
      }
    }
  };

  const handleExitFocusMode = async () => {
    if (draftDirtyRef.current) {
      await flushPendingEdit();
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
    setFocusMode(false);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newField.trim()) return;
    setCreatingProject(true);
    setError(null);
    try {
      const id = await createProject(uid, {
        title: newTitle.trim(),
        subtitle: newSubtitle.trim(),
        authorName: newAuthor.trim() || authorDefaultName || 'الباحث',
        institution: newInstitution.trim(),
        field: newField.trim(),
        documentType: newDocType,
        citationStyle: newCitationStyle,
        targetPages: newTargetPages,
      });
      onSelectProject(id);
      setShowNewModal(false);
      setNewTitle('');
      setNewSubtitle('');
      setNewField('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المشروع.');
    } finally {
      setCreatingProject(false);
    }
  };

  const handleGenerateBlueprint = async () => {
    if (!activeProject) return;
    setBlueprintLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<{
        outlineSummary?: string;
        chapters?: Array<{ orderIndex: number; title: string; objective: string; targetPages: number }>;
      }>('/api/manuscript/blueprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeProject.title,
          subtitle: activeProject.subtitle,
          field: activeProject.field,
          documentType: activeProject.documentType,
          targetPages: activeProject.targetPages,
          sources: sources.map((s) => ({ title: s.title, authors: s.authors, year: s.year })),
        }),
      });
      if (!data.chapters || data.chapters.length === 0) {
        throw new Error('لم يتم إرجاع فصول صالحة من الخادم.');
      }
      const ids = await saveChaptersBlueprint(uid, activeProject.id, data.outlineSummary || '', data.chapters);
      if (ids[0]) setSelectedChapterId(ids[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء توليد الخطة.');
    } finally {
      setBlueprintLoading(false);
    }
  };

  const ensureChapterExists = async (): Promise<Chapter> => {
    if (activeChapter) return activeChapter;
    if (!activeProject) throw new Error('لا يوجد مشروع نشط.');
    const chId = await createSingleChapter(uid, activeProject.id, {
      orderIndex: 1,
      title: 'الفصل الأول: الإطار النظري والمنهجي',
      objective: 'تأسيس الإطار العلمي للدراسة ومراجعة الأدبيات المحكمة.',
      targetPages: Math.min(30, activeProject.targetPages),
    });
    setSelectedChapterId(chId);
    return {
      id: chId,
      ownerId: uid,
      projectId: activeProject.id,
      orderIndex: 1,
      title: 'الفصل الأول: الإطار النظري والمنهجي',
      objective: 'تأسيس الإطار العلمي للدراسة ومراجعة الأدبيات المحكمة.',
      targetPages: Math.min(30, activeProject.targetPages),
      status: 'planned',
    };
  };

  interface BatchAuthorContext {
    sources: AcademicSource[];
    usedTitlesLower: Set<string>;
    usedSourceIds: Set<string>;
  }

  const finalizeAndPublishAuthoredDraft = async (params: {
    targetChapter: Chapter;
    nextNum: number;
    sectionTitle: string;
    content: string;
    rawFootnotes: FootnoteItem[];
    newlyDiscoveredSources: DiscoveredSourceDraft[];
    batchCtx?: BatchAuthorContext;
  }) => {
    if (!activeProject) return null;
    const {
      targetChapter,
      nextNum,
      sectionTitle,
      content,
      rawFootnotes,
      newlyDiscoveredSources,
      batchCtx,
    } = params;
    const effectiveSources = batchCtx ? batchCtx.sources : sources;
    const baseUsedTitles = getUsedElsewhereTitles();
    const usedElsewhereSet = new Set<string>(baseUsedTitles.map((t) => t.trim().toLowerCase()));
    const usedIdsSet = new Set<string>();

    for (const s of effectiveSources) {
      if ((sourcePageLocations.get(s.id)?.length || 0) > 0) {
        usedIdsSet.add(s.id);
        usedElsewhereSet.add(s.title.trim().toLowerCase());
      }
    }
    if (batchCtx) {
      batchCtx.usedTitlesLower.forEach((t) => usedElsewhereSet.add(t));
      batchCtx.usedSourceIds.forEach((id) => usedIdsSet.add(id));
    }

    const idToSource = new Map<string, AcademicSource>();
    const titleToSource = new Map<string, AcademicSource>();
    for (const s of effectiveSources) {
      idToSource.set(s.id, s);
      titleToSource.set(s.title.trim().toLowerCase(), s);
    }

    for (const src of newlyDiscoveredSources || []) {
      const cleanTitle = (src.title || '').trim();
      const key = cleanTitle.toLowerCase();
      if (!cleanTitle || titleToSource.has(key)) continue;
      const payload = {
        originType: 'academic_search' as const,
        databaseProvider: src.databaseProvider || 'بوابة أكاديمية موثقة',
        title: cleanTitle,
        authors: src.authors || 'مؤلفون متعددون',
        publicationPlace: src.publicationPlace || 'د.م',
        year: src.year || 'د.ت',
        publisherOrJournal: src.publisherOrJournal || 'مجلة علمية محكمة',
        doiOrUrl: src.doiOrUrl || '',
        language: src.language,
        analyticalSummary: src.analyticalSummary || '',
        keyQuotes: src.keyQuotes || [],
        credibilityLevel: 'peer_reviewed' as const,
      };
      const createdId = await addSourceToProject(uid, activeProject.id, payload);
      const createdRecord: AcademicSource = {
        id: createdId,
        ownerId: uid,
        projectId: activeProject.id,
        ...payload,
      };
      idToSource.set(createdId, createdRecord);
      titleToSource.set(key, createdRecord);
      if (batchCtx) {
        batchCtx.sources.push(createdRecord);
      }
    }

    const pageUsedKeys = new Set<string>();
    const enrichedFootnotes: FootnoteItem[] = [];

    for (const fn of rawFootnotes || []) {
      if (enrichedFootnotes.length >= MAX_REFERENCES_PER_PAGE) break;
      const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
      const matchedSource =
        (fn.sourceId ? idToSource.get(fn.sourceId) : undefined) ||
        (titleKey ? titleToSource.get(titleKey) : undefined);
      const sid = matchedSource?.id || fn.sourceId || '';
      const resolvedTitle = matchedSource?.title || fn.sourceTitle || '';
      const resolvedTitleKey = resolvedTitle.trim().toLowerCase();

      if (
        (resolvedTitleKey && usedElsewhereSet.has(resolvedTitleKey)) ||
        (sid && usedIdsSet.has(sid))
      ) {
        continue;
      }

      const dedupeKey = sid || resolvedTitleKey;
      if (dedupeKey && pageUsedKeys.has(dedupeKey)) continue;
      if (dedupeKey) pageUsedKeys.add(dedupeKey);

      const canonicalText = matchedSource
        ? formatFootnoteCitation(matchedSource, activeProject.citationStyle, fn.pageRef)
        : fn.text;

      if (batchCtx) {
        if (resolvedTitleKey) batchCtx.usedTitlesLower.add(resolvedTitleKey);
        if (sid) batchCtx.usedSourceIds.add(sid);
      }

      enrichedFootnotes.push({
        marker: `(${toArabicIndic(enrichedFootnotes.length + 1)})`,
        text: canonicalText,
        sourceId: sid,
        sourceTitle: resolvedTitle,
        doiOrUrl: matchedSource?.doiOrUrl || fn.doiOrUrl || '',
        pageRef: fn.pageRef || '',
      });
    }

    const savedId = await createOrSavePage(uid, activeProject.id, {
      chapterId: targetChapter.id,
      pageNumber: nextNum,
      sectionTitle: sectionTitle || targetChapter.title,
      content,
      footnotes: enrichedFootnotes,
      citationAuditStatus: enrichedFootnotes.length > 0 ? 'verified' : 'pending',
    });

    const aiParas = content
      .split(/\n\s*\n/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 10)
      .slice(0, 35);
    void recordChapterVersionSnapshot({
      chapterId: targetChapter.id,
      label: `تأليف آلي موثق · ص ${toArabicIndic(nextNum)}`,
      editOrigin: 'ai_authoring',
      isAiEdit: true,
      aiFeatureName: 'التأليف الموثق بالذكاء الاصطناعي',
      targetPageId: savedId,
      targetPageNumber: nextNum,
      aiModifiedSegments: aiParas,
      newlyCreatedPage: {
        id: savedId,
        ownerId: uid,
        projectId: activeProject.id,
        chapterId: targetChapter.id,
        pageNumber: nextNum,
        sectionTitle: sectionTitle || targetChapter.title,
        content,
        footnotes: enrichedFootnotes,
        wordCount: countArabicWords(content),
        citationAuditStatus: enrichedFootnotes.length > 0 ? 'verified' : 'pending',
      },
    });

    onSelectPage(savedId);
    return { id: savedId, content };
  };

  const authorSingleNextPage = async (
    targetChapter: Chapter,
    nextNum: number,
    prevTail: string,
    batchCtx?: BatchAuthorContext,
    guidanceOverride?: string
  ) => {
    if (!activeProject) return null;
    const effectiveSources = batchCtx ? batchCtx.sources : sources;
    const baseUsedTitles = getUsedElsewhereTitles();
    const usedElsewhereSet = new Set<string>(baseUsedTitles.map((t) => t.trim().toLowerCase()));
    const usedIdsSet = new Set<string>();

    for (const s of effectiveSources) {
      if ((sourcePageLocations.get(s.id)?.length || 0) > 0) {
        usedIdsSet.add(s.id);
        usedElsewhereSet.add(s.title.trim().toLowerCase());
      }
    }
    if (batchCtx) {
      batchCtx.usedTitlesLower.forEach((t) => usedElsewhereSet.add(t));
      batchCtx.usedSourceIds.forEach((id) => usedIdsSet.add(id));
    }

    const usedElsewhere = Array.from(usedElsewhereSet);
    const unsharedSources = effectiveSources.filter(
      (s) => !usedIdsSet.has(s.id) && !usedElsewhereSet.has(s.title.trim().toLowerCase())
    );
    const effectiveGuidance = guidanceOverride !== undefined ? guidanceOverride : authorGuidance;

    const data = await fetchApiJson<{
      sectionTitle?: string;
      content?: string;
      footnotes?: FootnoteItem[];
      needsClarification?: boolean;
      clarificationQuestion?: string;
      evidencePack?: EvidencePack;
      audit?: EvidenceAuditResponse;
      published?: boolean;
      newlyDiscoveredSources?: DiscoveredSourceDraft[];
    }>(
      '/api/manuscript/author-page',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: activeProject.title,
          field: activeProject.field,
          citationStyle: activeProject.citationStyle,
          chapterTitle: targetChapter.title,
          chapterObjective: targetChapter.objective,
          pageNumber: nextNum,
          sectionTitle: `${targetChapter.title}`,
          authorGuidance: effectiveGuidance,
          previousPageTail: prevTail,
          usedSourceTitlesElsewhere: usedElsewhere,
          egyptianProfessorsOnly,
          ownerApprovedUnverifiedIds,
          portalIds:
            selectedPortalsForCite.length > 0
              ? selectedPortalsForCite
              : ['ekb', 'sciencedirect', 'researchgate', 'google-scholar', 'consensus', 'scispace'],
          sources: unsharedSources.slice(0, 30).map((s) => ({
            id: s.id,
            title: s.title,
            authors: s.authors,
            publicationPlace: s.publicationPlace,
            year: s.year,
            publisherOrJournal: s.publisherOrJournal,
            doiOrUrl: s.doiOrUrl,
            language: s.language,
            usageCount: usedIdsSet.has(s.id) ? 1 : citationUsages.get(s.id) || 0,
            analyticalSummary: s.analyticalSummary,
            keyQuotes: s.keyQuotes,
            extractedExcerpt: s.extractedExcerpt,
            approved_by_owner_despite_unverified:
              Boolean(s.approved_by_owner_despite_unverified) ||
              ownerApprovedUnverifiedIds.includes(s.id),
          })),
        }),
      },
      {
        onRetry: (status) => {
          setBatchProgress(status.message);
        },
      }
    );

    const resolvedPack: EvidencePack = data.evidencePack || {
      records: [],
      record_ids: [],
      unverifiedApprovedKeys: [],
    };

    // Mandatory post-generation platform gate via POST /v1/audit before publishing
    let verifiedAudit: EvidenceAuditResponse;
    if (data.needsClarification) {
      verifiedAudit = data.audit || {
        passed: false,
        status: 'needs_clarification',
        record_ids: resolvedPack.record_ids,
        referenced_keys: [],
        missing_attribution_claims: [],
        detected_dois_or_urls: [],
        unverified_disclosure_ok: true,
        needs_clarification: true,
        clarification_question:
          data.clarificationQuestion || 'يرجى توضيح النطاق المرجعي المطلوب؟',
        violations: [],
        summaryAr: 'توقّف نموذج الكتابة عند الشك وطلب توضيحاً قبل إتمام الصياغة.',
        auditedAt: new Date().toISOString(),
      };
    } else {
      verifiedAudit = await fetchApiJson<EvidenceAuditResponse>('/v1/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: data.content || '',
          record_ids: resolvedPack.record_ids,
          evidence_pack: resolvedPack.records,
          strict_mode: true,
          deepCheck: true,
        }),
      });
    }

    if (!verifiedAudit.passed || verifiedAudit.needs_clarification) {
      // Do NOT publish when passed = false; open resolution modal for manual correction, auto-fix, or regeneration
      const draftPayload: BlockedAuditDraftState = {
        chapter: targetChapter,
        pageNumber: nextNum,
        sectionTitle: data.sectionTitle || targetChapter.title,
        content: data.content || '',
        footnotes: data.footnotes || [],
        newlyDiscoveredSources: data.newlyDiscoveredSources || [],
        evidencePack: resolvedPack,
        audit: verifiedAudit,
        prevTail,
        guidanceSnapshot: effectiveGuidance,
      };
      setBlockedDraftError(null);
      setBlockedDraftAutoFixNotes([]);
      setBlockedDraftText(data.content || '');
      setClarificationReply('');
      setBlockedAuditDraft(draftPayload);
      setStashedBlockedDraft(draftPayload);
      return null;
    }

    return await finalizeAndPublishAuthoredDraft({
      targetChapter,
      nextNum,
      sectionTitle: data.sectionTitle || targetChapter.title,
      content: data.content || '',
      rawFootnotes: data.footnotes || [],
      newlyDiscoveredSources: data.newlyDiscoveredSources || [],
      batchCtx,
    });
  };

  const handleAuthorNextPage = async () => {
    if (!activeProject) return;
    setAuthoringLoading(true);
    setError(null);
    try {
      const ch = await ensureChapterExists();
      const maxPageNum = pages.reduce((m, p) => Math.max(m, p.pageNumber), 0);
      const nextNum = maxPageNum + 1;
      const lastPage = pages.find((p) => p.pageNumber === maxPageNum);
      const created = await authorSingleNextPage(ch, nextNum, lastPage?.content || '');
      if (created) {
        setAuthorGuidance('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء التأليف.');
    } finally {
      setAuthoringLoading(false);
    }
  };

  const handleBatchAuthorPages = async (count: number) => {
    if (!activeProject) return;
    setAuthoringLoading(true);
    setError(null);
    try {
      const ch = await ensureChapterExists();
      let maxPageNum = pages.reduce((m, p) => Math.max(m, p.pageNumber), 0);
      let tail = pages.find((p) => p.pageNumber === maxPageNum)?.content || '';

      const batchCtx: BatchAuthorContext = {
        sources: [...sources],
        usedTitlesLower: new Set(getUsedElsewhereTitles().map((t) => t.trim().toLowerCase())),
        usedSourceIds: new Set(
          sources.filter((s) => (sourcePageLocations.get(s.id)?.length || 0) > 0).map((s) => s.id)
        ),
      };

      for (let i = 1; i <= count; i++) {
        maxPageNum += 1;
        setBatchProgress(`جارٍ تأليف وتوثيق الصفحة ${toArabicIndic(maxPageNum)} (${toArabicIndic(i)} من ${toArabicIndic(count)})...`);
        const created = await authorSingleNextPage(ch, maxPageNum, tail, batchCtx);
        if (!created) {
          setError(
            `توقّف النشر عند الصفحة ${toArabicIndic(maxPageNum)} بعد فحص POST /v1/audit (passed = false). يرجى تصحيح المسودة أو إعادة التوليد من نافذة التدقيق.`
          );
          break;
        }
        tail = created.content;
        if (i < count) {
          await new Promise((resolve) => setTimeout(resolve, 2200));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'توقف التأليف المتتابع بسبب خطأ.');
    } finally {
      setBatchProgress(null);
      setAuthoringLoading(false);
    }
  };

  const handleReauditAndPublishBlockedDraft = async () => {
    if (!blockedAuditDraft || !activeProject) return;
    const cleanText = blockedDraftText.trim();
    if (!cleanText) {
      setBlockedDraftError('النص فارغ ولا يمكن تمريره إلى بوابة POST /v1/audit.');
      return;
    }
    setBlockedDraftReauditing(true);
    setBlockedDraftError(null);
    try {
      const reaudit = await fetchApiJson<EvidenceAuditResponse>('/v1/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanText,
          record_ids: blockedAuditDraft.evidencePack.record_ids,
          evidence_pack: blockedAuditDraft.evidencePack.records,
          strict_mode: true,
          deepCheck: true,
        }),
      });

      if (!reaudit.passed || reaudit.needs_clarification) {
        setBlockedAuditDraft({
          ...blockedAuditDraft,
          content: cleanText,
          audit: reaudit,
        });
        return;
      }

      const published = await finalizeAndPublishAuthoredDraft({
        targetChapter: blockedAuditDraft.chapter,
        nextNum: blockedAuditDraft.pageNumber,
        sectionTitle: blockedAuditDraft.sectionTitle,
        content: cleanText,
        rawFootnotes: blockedAuditDraft.footnotes,
        newlyDiscoveredSources: blockedAuditDraft.newlyDiscoveredSources,
      });

      if (published) {
        setBlockedAuditDraft(null);
        setStashedBlockedDraft(null);
        setBlockedDraftText('');
        setClarificationReply('');
        setBlockedDraftAutoFixNotes([]);
        setAuthorGuidance('');
        setError(null);
        setExportNotice('اجتاز النص التصحيح اليدوي وبوابة POST /v1/audit (passed = true) وتم نشره بنجاح.');
      }
    } catch (err) {
      setBlockedDraftError(err instanceof Error ? err.message : 'تعذر إعادة الفحص عبر POST /v1/audit.');
    } finally {
      setBlockedDraftReauditing(false);
    }
  };

  const handleAutoFixBlockedDraft = async (
    publishImmediately = true,
    overrideDraft?: BlockedAuditDraftState
  ) => {
    const targetDraft = overrideDraft || blockedAuditDraft || stashedBlockedDraft;
    if (!targetDraft || !activeProject) return;

    const currentText =
      blockedAuditDraft && (!overrideDraft || overrideDraft.pageNumber === blockedAuditDraft.pageNumber)
        ? blockedDraftText
        : targetDraft.content;

    setBlockedDraftAutoFixing(true);
    setBlockedDraftError(null);
    setBlockedAuditDraft(targetDraft);
    setBlockedDraftText(currentText);

    try {
      const fixed = await fetchApiJson<EvidenceAutoFixResponse>('/v1/audit/auto-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: currentText,
          record_ids: targetDraft.evidencePack.record_ids,
          evidence_pack: targetDraft.evidencePack.records,
          violations: targetDraft.audit.violations,
          clarification_reply: clarificationReply.trim() || undefined,
          strict_mode: true,
        }),
      });

      const updatedDraft: BlockedAuditDraftState = {
        ...targetDraft,
        content: fixed.fixedText,
        audit: fixed.audit,
      };
      setBlockedDraftText(fixed.fixedText);
      setBlockedDraftAutoFixNotes(fixed.appliedFixesAr || []);
      setStashedBlockedDraft(updatedDraft);

      if (!fixed.audit.passed || fixed.audit.needs_clarification) {
        setBlockedAuditDraft(updatedDraft);
        setBlockedDraftError(
          'تم تطبيق التصحيح الأولي، وما تزال هناك ملاحظة تتطلب مراجعة سريعة قبل النشر.'
        );
        return;
      }

      if (!publishImmediately) {
        setBlockedAuditDraft(updatedDraft);
        return;
      }

      const published = await finalizeAndPublishAuthoredDraft({
        targetChapter: targetDraft.chapter,
        nextNum: targetDraft.pageNumber,
        sectionTitle: targetDraft.sectionTitle,
        content: fixed.fixedText,
        rawFootnotes: targetDraft.footnotes,
        newlyDiscoveredSources: targetDraft.newlyDiscoveredSources,
      });

      if (published) {
        setBlockedAuditDraft(null);
        setStashedBlockedDraft(null);
        setBlockedDraftText('');
        setClarificationReply('');
        setBlockedDraftAutoFixNotes([]);
        setAuthorGuidance('');
        setError(null);
        setExportNotice(
          `تم التصحيح التلقائي لكافة الأخطاء واجتياز بوابة POST /v1/audit (passed = true) ونشر الصفحة ${toArabicIndic(targetDraft.pageNumber)} بنجاح.`
        );
      }
    } catch (err) {
      setBlockedDraftError(
        err instanceof Error ? err.message : 'تعذر تنفيذ التصحيح التلقائي لمخالفات التدقيق.'
      );
    } finally {
      setBlockedDraftAutoFixing(false);
    }
  };

  const handleRegenerateBlockedDraft = async () => {
    if (!blockedAuditDraft || !activeProject) return;
    setBlockedDraftRegenerating(true);
    setBlockedDraftError(null);
    const savedDraft = blockedAuditDraft;
    const enrichedGuidance = [
      savedDraft.guidanceSnapshot,
      clarificationReply.trim() ? `توضيح الباحث: ${clarificationReply.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      setBlockedAuditDraft(null);
      const created = await authorSingleNextPage(
        savedDraft.chapter,
        savedDraft.pageNumber,
        savedDraft.prevTail,
        undefined,
        enrichedGuidance
      );
      if (created) {
        setStashedBlockedDraft(null);
        setBlockedDraftAutoFixNotes([]);
        setAuthorGuidance('');
        setError(null);
        setExportNotice('تمت إعادة التوليد واجتياز بوابة التدقيق POST /v1/audit (passed = true) ونُشرت الصفحة.');
      }
    } catch (err) {
      setBlockedAuditDraft(savedDraft);
      setBlockedDraftError(err instanceof Error ? err.message : 'تعذر إعادة التوليد المقيّد.');
    } finally {
      setBlockedDraftRegenerating(false);
    }
  };

  const handleAddBlankPage = async () => {
    if (!activeProject) return;
    setError(null);
    try {
      const ch = await ensureChapterExists();
      const nextNum = pages.reduce((m, p) => Math.max(m, p.pageNumber), 0) + 1;
      const id = await createOrSavePage(uid, activeProject.id, {
        chapterId: ch.id,
        pageNumber: nextNum,
        sectionTitle: ch.title,
        content: 'اكتب النص الأكاديمي الرصين هنا...',
        footnotes: [],
        citationAuditStatus: 'pending',
      });
      onSelectPage(id);
      setEditMode('edit');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة صفحة جديدة.');
    }
  };

  const handleSaveManualEdit = async (newContent: string, newSectionTitle: string, newFootnotes: FootnoteItem[]) => {
    if (!activeProject || !activePage) return;
    const cappedFootnotes = newFootnotes
      .slice(0, MAX_REFERENCES_PER_PAGE)
      .map((fn, idx) => normalizeFootnoteItem(fn, idx, activeProject.citationStyle, sources));
    try {
      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: newSectionTitle,
        content: newContent,
        footnotes: cappedFootnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: activePage.linguisticScore,
        citationAuditStatus: activePage.citationAuditStatus,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    }
  };

  const handleNormalizeActivePageCompliance = async () => {
    if (!activeProject || !activePage) return;
    setError(null);
    const usedElsewhereLower = new Set(
      getUsedElsewhereTitles(activePage.id).map((t) => t.trim().toLowerCase())
    );
    const usedIdsElsewhere = new Set<string>();
    const sourceById = new Map(sources.map((s) => [s.id, s]));
    const sourceByTitle = new Map(sources.map((s) => [s.title.trim().toLowerCase(), s]));

    for (const pg of orderedPages) {
      if (pg.id === activePage.id) continue;
      for (const fn of pg.footnotes || []) {
        if (fn.sourceId) usedIdsElsewhere.add(fn.sourceId);
        if (fn.sourceTitle?.trim()) usedElsewhereLower.add(fn.sourceTitle.trim().toLowerCase());
      }
    }

    const availablePool = sources.filter(
      (s) => !usedIdsElsewhere.has(s.id) && !usedElsewhereLower.has(s.title.trim().toLowerCase())
    );
    const seenOnPage = new Set<string>();
    const compliantFootnotes: FootnoteItem[] = [];

    for (const fn of activePage.footnotes || []) {
      if (compliantFootnotes.length >= MAX_REFERENCES_PER_PAGE) break;
      const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
      const matched =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (titleKey ? sourceByTitle.get(titleKey) : undefined);
      const resolvedId = matched?.id || fn.sourceId || '';
      const resolvedTitleKey = (matched?.title || fn.sourceTitle || '').trim().toLowerCase();

      const isShared =
        (resolvedId && usedIdsElsewhere.has(resolvedId)) ||
        (resolvedTitleKey && usedElsewhereLower.has(resolvedTitleKey));
      const dedupeKey = resolvedId || resolvedTitleKey;
      const isDuplicate = Boolean(dedupeKey && seenOnPage.has(dedupeKey));

      if (!isShared && !isDuplicate) {
        if (dedupeKey) seenOnPage.add(dedupeKey);
        compliantFootnotes.push(
          normalizeFootnoteItem(fn, compliantFootnotes.length, activeProject.citationStyle, sources)
        );
      } else {
        const replacement = availablePool.find(
          (cand) =>
            !seenOnPage.has(cand.id) &&
            !usedIdsElsewhere.has(cand.id) &&
            !usedElsewhereLower.has(cand.title.trim().toLowerCase())
        );
        if (replacement) {
          seenOnPage.add(replacement.id);
          usedIdsElsewhere.add(replacement.id);
          usedElsewhereLower.add(replacement.title.trim().toLowerCase());
          compliantFootnotes.push({
            marker: `(${toArabicIndic(compliantFootnotes.length + 1)})`,
            text: formatFootnoteCitation(replacement, activeProject.citationStyle, fn.pageRef),
            sourceId: replacement.id,
            sourceTitle: replacement.title,
            doiOrUrl: replacement.doiOrUrl || '',
            pageRef: fn.pageRef || '',
          });
        }
      }
    }

    try {
      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: activePage.sectionTitle,
        content: activePage.content,
        footnotes: compliantFootnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: activePage.linguisticScore,
        citationAuditStatus: 'verified',
      });
      setExportNotice(
        `تم ضبط الصفحة (${toArabicIndic(compliantFootnotes.length)} / ٣ مراجع حصرية) وتوحيد تنسيق الحواشي وفق قالب ${getCitationStyleShortLabel(activeProject.citationStyle)}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر ضبط توافق مراجع الصفحة.');
    }
  };

  const handleRunAudit = async (mode: 'citations' | 'linguistic' | 'humanity', applyHumanize = false) => {
    if (!activeProject || !activePage) return;
    setInspectorTab('audit');
    setAuditLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<AuditReport>('/api/manuscript/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          applyHumanize,
          content: activePage.content,
          footnotes: activePage.footnotes,
          sources: sources.map((s) => ({
            id: s.id,
            title: s.title,
            authors: s.authors,
            analyticalSummary: s.analyticalSummary,
          })),
        }),
      });
      setAuditReport(data);

      // Persist score/revised content to Firestore
      if (applyHumanize && data.revisedContent) {
        await ensurePreAiBaselineSnapshot(
          activePage.chapterId,
          `قبل إعادة الصياغة البشرية · ص ${toArabicIndic(activeDisplayPageNum)}`
        );
        await createOrSavePage(uid, activeProject.id, {
          id: activePage.id,
          chapterId: activePage.chapterId,
          pageNumber: activePage.pageNumber,
          sectionTitle: activePage.sectionTitle,
          content: data.revisedContent,
          footnotes: activePage.footnotes,
          humanityScore: data.score,
          linguisticScore: activePage.linguisticScore,
          citationAuditStatus: activePage.citationAuditStatus,
        });
        await recordChapterVersionSnapshot({
          chapterId: activePage.chapterId,
          label: `صياغة بأسلوب بشري رصين · ص ${toArabicIndic(activeDisplayPageNum)}`,
          editOrigin: 'ai_rephrase',
          isAiEdit: true,
          aiFeatureName: 'محسن الأصالة البشرية',
          targetPageId: activePage.id,
          targetPageNumber: activePage.pageNumber,
          aiModifiedSegments: data.revisedContent
            .split(/\n\s*\n/)
            .map((p) => p.trim())
            .filter(Boolean)
            .slice(0, 35),
          overridePageState: {
            pageId: activePage.id,
            content: data.revisedContent,
            humanityScore: data.score,
          },
        });
      } else if (mode === 'humanity') {
        await createOrSavePage(uid, activeProject.id, {
          id: activePage.id,
          chapterId: activePage.chapterId,
          pageNumber: activePage.pageNumber,
          sectionTitle: activePage.sectionTitle,
          content: activePage.content,
          footnotes: activePage.footnotes,
          humanityScore: data.score,
          linguisticScore: activePage.linguisticScore,
          citationAuditStatus: activePage.citationAuditStatus,
        });
      } else if (mode === 'linguistic') {
        await createOrSavePage(uid, activeProject.id, {
          id: activePage.id,
          chapterId: activePage.chapterId,
          pageNumber: activePage.pageNumber,
          sectionTitle: activePage.sectionTitle,
          content: activePage.content,
          footnotes: activePage.footnotes,
          humanityScore: activePage.humanityScore,
          linguisticScore: data.score,
          citationAuditStatus: activePage.citationAuditStatus,
        });
      } else if (mode === 'citations') {
        await createOrSavePage(uid, activeProject.id, {
          id: activePage.id,
          chapterId: activePage.chapterId,
          pageNumber: activePage.pageNumber,
          sectionTitle: activePage.sectionTitle,
          content: activePage.content,
          footnotes: activePage.footnotes,
          humanityScore: activePage.humanityScore,
          linguisticScore: activePage.linguisticScore,
          citationAuditStatus: data.score >= 80 ? 'verified' : 'needs_review',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل التحليل.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleRunLinguisticCorrect = async () => {
    if (!activeProject || !activePage) return;
    setInspectorTab('audit');
    setLinguisticLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<LinguisticCorrectionResult>('/api/manuscript/linguistic-correct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: activePage.content }),
      });
      setLinguisticResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إجراء التصحيح اللغوي والإملائي.');
    } finally {
      setLinguisticLoading(false);
    }
  };

  const handleApplyLinguisticCorrections = async () => {
    if (!activeProject || !activePage || !linguisticResult?.correctedContent) return;
    setApplyingCorrections(true);
    setError(null);
    try {
      await ensurePreAiBaselineSnapshot(
        activePage.chapterId,
        `قبل التصحيح اللغوي والإملائي · ص ${toArabicIndic(activeDisplayPageNum)}`
      );
      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: activePage.sectionTitle,
        content: linguisticResult.correctedContent,
        footnotes: activePage.footnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: linguisticResult.score,
        citationAuditStatus: activePage.citationAuditStatus,
      });
      await recordChapterVersionSnapshot({
        chapterId: activePage.chapterId,
        label: `تصحيح لغوي وإملائي آلي · ص ${toArabicIndic(activeDisplayPageNum)}`,
        editOrigin: 'ai_correction',
        isAiEdit: true,
        aiFeatureName: 'المدقق اللغوي والإملائي الذكي',
        targetPageId: activePage.id,
        targetPageNumber: activePage.pageNumber,
        aiModifiedSegments:
          linguisticResult.corrections.length > 0
            ? linguisticResult.corrections.map((c) => c.corrected).slice(0, 35)
            : linguisticResult.correctedContent
                .split(/\n\s*\n/)
                .map((p) => p.trim())
                .filter(Boolean)
                .slice(0, 35),
        overridePageState: {
          pageId: activePage.id,
          content: linguisticResult.correctedContent,
          linguisticScore: linguisticResult.score,
        },
      });
      setExportNotice(
        `تم تطبيق التصحيحات اللغوية والإملائية الرصينة وحفظ الصفحة بدرجة سلامة (${toArabicIndic(Math.round(linguisticResult.score))}/١٠٠).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ النص المصحح.');
    } finally {
      setApplyingCorrections(false);
    }
  };

  const handleRunLiteraryLinguisticAgent = async () => {
    if (!activeProject || !activePage) return;
    await flushPendingEdit();
    setInspectorTab('audit');
    setAuditSubTab('literary_agent');
    setLiteraryAgentLoading(true);
    setError(null);
    try {
      const currentContent = draftDirty ? draftContent : activePage.content;
      const chapterPages = orderedPages
        .filter((p) => p.chapterId === activePage.chapterId)
        .map((p) => ({
          pageNumber: displayPageNumberById.get(p.id) ?? p.pageNumber,
          sectionTitle: p.sectionTitle,
          content: p.id === activePage.id && draftDirty ? draftContent : p.content,
        }));

      const data = await fetchApiJson<LiteraryLinguisticAgentResult>(
        '/api/manuscript/linguistic-literary-agent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: currentContent,
            chapterTitle: activeChapter?.title || '',
            projectTitle: activeProject.title,
            field: activeProject.field || '',
            editingIntensity: literaryEditingIntensity,
            chapterPages,
          }),
        }
      );
      setLiteraryAgentResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر تشغيل وكيل التدقيق اللغوي والأدبي للفصل.'
      );
    } finally {
      setLiteraryAgentLoading(false);
    }
  };

  const handleApplyWeakStyleProposal = async (proposal: WeakStyleProposal) => {
    if (!activeProject || !activePage) return;
    await flushPendingEdit();
    const baseContent = draftDirty ? draftContent : activePage.content;
    if (!baseContent.includes(proposal.weakPhrase)) {
      setError('لم يعد النص الأصلي لهذه العبارة مطابقاً تماماً في الصفحة؛ يمكنك تطبيق التحرير الشامل أو إعادة الفحص.');
      return;
    }

    setApplyingLiteraryEdit(true);
    setError(null);
    try {
      const updatedContent = baseContent.replace(proposal.weakPhrase, proposal.refinedPhrase);
      await ensurePreAiBaselineSnapshot(
        activePage.chapterId,
        `قبل التحسين الأدبي (${proposal.issueType}) · ص ${toArabicIndic(activeDisplayPageNum)}`
      );
      const nextScore = literaryAgentResult?.overallScore ?? activePage.linguisticScore;
      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: activePage.sectionTitle,
        content: updatedContent,
        footnotes: activePage.footnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: nextScore,
        citationAuditStatus: activePage.citationAuditStatus,
      });
      setDraftContent(updatedContent);
      await recordChapterVersionSnapshot({
        chapterId: activePage.chapterId,
        label: `تحسين أسلوبي (${proposal.issueType}) · ص ${toArabicIndic(activeDisplayPageNum)}`,
        editOrigin: 'ai_correction',
        isAiEdit: true,
        aiFeatureName: 'وكيل التدقيق اللغوي والأدبي',
        targetPageId: activePage.id,
        targetPageNumber: activePage.pageNumber,
        aiModifiedSegments: [proposal.refinedPhrase],
        overridePageState: {
          pageId: activePage.id,
          content: updatedContent,
          linguisticScore: nextScore,
        },
      });
      setExportNotice(`تم اعتماد الصياغة الأكاديمية المحسّنة (${proposal.issueType}) في الصفحة الحالية.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد المقترح الأسلوبي.');
    } finally {
      setApplyingLiteraryEdit(false);
    }
  };

  const handleApplyPolishedFullPage = async () => {
    if (!activeProject || !activePage || !literaryAgentResult?.polishedFullContent) return;
    await flushPendingEdit();
    setApplyingLiteraryEdit(true);
    setError(null);
    try {
      await ensurePreAiBaselineSnapshot(
        activePage.chapterId,
        `قبل التحرير الأدبي الشامل · ص ${toArabicIndic(activeDisplayPageNum)}`
      );
      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: activePage.sectionTitle,
        content: literaryAgentResult.polishedFullContent,
        footnotes: activePage.footnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: literaryAgentResult.overallScore,
        citationAuditStatus: activePage.citationAuditStatus,
      });
      setDraftContent(literaryAgentResult.polishedFullContent);
      await recordChapterVersionSnapshot({
        chapterId: activePage.chapterId,
        label: `تحرير أدبي ولغوي شامل · ص ${toArabicIndic(activeDisplayPageNum)}`,
        editOrigin: 'ai_correction',
        isAiEdit: true,
        aiFeatureName: 'وكيل التدقيق اللغوي والأدبي',
        targetPageId: activePage.id,
        targetPageNumber: activePage.pageNumber,
        aiModifiedSegments:
          literaryAgentResult.weakStyleProposals.length > 0
            ? literaryAgentResult.weakStyleProposals.map((p) => p.refinedPhrase).slice(0, 30)
            : [literaryAgentResult.polishedFullContent.slice(0, 220)],
        overridePageState: {
          pageId: activePage.id,
          content: literaryAgentResult.polishedFullContent,
          linguisticScore: literaryAgentResult.overallScore,
        },
      });
      setExportNotice(
        `تم تطبيق التحرير الأدبي واللغوي الشامل وحفظ الصفحة بدرجة (${toArabicIndic(Math.round(literaryAgentResult.overallScore))}/١٠٠).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تطبيق التحرير الأدبي الشامل.');
    } finally {
      setApplyingLiteraryEdit(false);
    }
  };

  const handleUnifyTerminology = async (
    item: ChapterTerminologyConsistencyItem,
    scope: 'page' | 'chapter'
  ) => {
    if (!activeProject || !activePage || item.variantTermsFound.length === 0) return;
    await flushPendingEdit();
    setApplyingLiteraryEdit(true);
    setError(null);
    try {
      const variantsSorted = [...item.variantTermsFound]
        .map((v) => v.trim())
        .filter((v) => v && v !== item.canonicalTerm.trim())
        .sort((a, b) => b.length - a.length);

      if (variantsSorted.length === 0) return;

      const replaceVariants = (text: string): string => {
        let next = text;
        for (const variant of variantsSorted) {
          const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          next = next.replace(new RegExp(escaped, 'g'), item.canonicalTerm.trim());
        }
        return next;
      };

      const targetPages =
        scope === 'page'
          ? [activePage]
          : orderedPages.filter((p) => p.chapterId === activePage.chapterId);

      await ensurePreAiBaselineSnapshot(
        activePage.chapterId,
        scope === 'chapter'
          ? `قبل توحيد مصطلح «${item.canonicalTerm}» في الفصل`
          : `قبل توحيد مصطلح «${item.canonicalTerm}» · ص ${toArabicIndic(activeDisplayPageNum)}`
      );

      let updatedCount = 0;
      for (const pg of targetPages) {
        const currentText = pg.id === activePage.id && draftDirty ? draftContent : pg.content;
        const nextText = replaceVariants(currentText);
        if (nextText !== currentText) {
          await createOrSavePage(uid, activeProject.id, {
            id: pg.id,
            chapterId: pg.chapterId,
            pageNumber: pg.pageNumber,
            sectionTitle: pg.sectionTitle,
            content: nextText,
            footnotes: pg.footnotes,
            humanityScore: pg.humanityScore,
            linguisticScore: pg.linguisticScore,
            citationAuditStatus: pg.citationAuditStatus,
          });
          if (pg.id === activePage.id) {
            setDraftContent(nextText);
          }
          updatedCount += 1;
        }
      }

      if (updatedCount > 0) {
        await recordChapterVersionSnapshot({
          chapterId: activePage.chapterId,
          label:
            scope === 'chapter'
              ? `توحيد مصطلح «${item.canonicalTerm}» عبر الفصل (${toArabicIndic(updatedCount)} ص)`
              : `توحيد مصطلح «${item.canonicalTerm}» · ص ${toArabicIndic(activeDisplayPageNum)}`,
          editOrigin: 'ai_correction',
          isAiEdit: true,
          aiFeatureName: 'مراقب اتساق المصطلحات الأكاديمية',
          targetPageId: activePage.id,
          targetPageNumber: activePage.pageNumber,
          aiModifiedSegments: [item.canonicalTerm],
        });
        setExportNotice(
          `تم توحيد المصطلح المعتمد «${item.canonicalTerm}» في ${toArabicIndic(updatedCount)} صفحة وحفظ نسخة للمراجعة.`
        );
      } else {
        setExportNotice(`لم تُعثر على صيغ مغايرة قابلة للاستبدال المباشر للمصطلح «${item.canonicalTerm}».`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر توحيد المصطلحات العلمية.');
    } finally {
      setApplyingLiteraryEdit(false);
    }
  };

  const handleInsertSelectedSourceFootnote = async () => {
    if (!activeProject || !activePage || !selectedSourceToCite) return;
    const src = sources.find((s) => s.id === selectedSourceToCite);
    if (!src) return;

    const guard = canCiteSourceOnPage(src.id, activePage.id, orderedPages, sources);
    if (!guard.allowed) {
      setError(guard.reason || 'تعذر إدراج الحاشية لمخالفة ضوابط المراجع.');
      return;
    }

    const nextIdx = (activePage.footnotes?.length || 0) + 1;
    const marker = `(${toArabicIndic(nextIdx)})`;
    const citationText = formatFootnoteCitation(
      src,
      activeProject.citationStyle,
      customFootnotePageRef.trim() || undefined
    );
    const updatedContent = `${activePage.content.trimEnd()} ${marker}`;
    const updatedFootnotes: FootnoteItem[] = [
      ...(activePage.footnotes || []),
      {
        marker,
        text: citationText,
        sourceId: src.id,
        sourceTitle: src.title,
        doiOrUrl: src.doiOrUrl || '',
        pageRef: customFootnotePageRef.trim() || '',
      },
    ];
    await handleSaveManualEdit(updatedContent, activePage.sectionTitle || '', updatedFootnotes);
    setSelectedSourceToCite('');
    setCustomFootnotePageRef('');
  };

  const handleRemoveFootnote = async (idx: number) => {
    if (!activePage) return;
    const nextFootnotes = activePage.footnotes.filter((_, i) => i !== idx);
    await handleSaveManualEdit(activePage.content, activePage.sectionTitle || '', nextFootnotes);
  };

  const togglePortalForCite = (portalId: string) => {
    setSelectedPortalsForCite((prev) =>
      prev.includes(portalId) ? prev.filter((id) => id !== portalId) : [...prev, portalId]
    );
  };

  const handleAutoCiteFromPortals = async () => {
    if (!activeProject || !activePage) return;
    const placeholderPattern =
      /يُطلب التحقق|لعدم توفر مصادر|عدم توفر مصادر مرفقة|مرجع غير محدد|غير موثق حالياً|بحاجة للتوثيق/i;
    const keptExistingFootnotes = (activePage.footnotes || []).filter(
      (fn) => !placeholderPattern.test(fn.text || '')
    );

    if (keptExistingFootnotes.length >= MAX_REFERENCES_PER_PAGE) {
      setError(
        `بلغت الصفحة الحالية الحد الأقصى المسموح به (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع للصفحة الواحدة). احذف حاشية لإضافة مرجع جديد.`
      );
      return;
    }

    setAutoCiteLoading(true);
    setError(null);
    setAutoCiteNotice(null);
    const usedElsewhere = getUsedElsewhereTitles(activePage.id);

    try {
      const data = await fetchApiJson<{
        verifiedSources?: Array<{
          title: string;
          authors: string;
          publicationPlace?: string;
          year?: string;
          publisherOrJournal?: string;
          databaseProvider: string;
          doiOrUrl: string;
          language?: 'ar' | 'foreign';
          analyticalSummary?: string;
          keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
        }>;
        updatedContent?: string;
        addedFootnotes?: Array<{
          marker: string;
          text: string;
          sourceTitle: string;
          doiOrUrl?: string;
          pageRef?: string;
        }>;
        replacedPlaceholders?: boolean;
      }>(
        '/api/manuscript/auto-cite-page',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: activeProject.title,
            field: activeProject.field,
            citationStyle: activeProject.citationStyle,
            sectionTitle: activePage.sectionTitle || activeChapter?.title || '',
            pageContent: activePage.content,
            existingFootnotes: activePage.footnotes || [],
            usedSourceTitlesElsewhere: usedElsewhere,
            maxAllowedOnPage: MAX_REFERENCES_PER_PAGE,
            egyptianProfessorsOnly,
            portalIds:
              selectedPortalsForCite.length > 0
                ? selectedPortalsForCite
                : ['ekb', 'sciencedirect', 'researchgate', 'google-scholar'],
          }),
        },
        {
          onRetry: (status) => {
            setAutoCiteNotice(status.message);
          },
        }
      );

      const newSources = data.verifiedSources || [];
      const titleToSourceId = new Map<string, string>();
      const titleToSourceData = new Map<string, AcademicSource>();
      for (const s of sources) {
        const k = s.title.trim().toLowerCase();
        titleToSourceId.set(k, s.id);
        titleToSourceData.set(k, s);
      }

      for (const src of newSources) {
        const cleanTitle = (src.title || '').trim();
        const key = cleanTitle.toLowerCase();
        if (!cleanTitle || titleToSourceId.has(key)) continue;
        const payload = {
          originType: 'academic_search' as const,
          databaseProvider: src.databaseProvider || 'بوابة أكاديمية موثقة',
          title: cleanTitle,
          authors: src.authors || 'مؤلفون متعددون',
          publicationPlace: src.publicationPlace || '',
          year: src.year || '',
          publisherOrJournal: src.publisherOrJournal || '',
          doiOrUrl: src.doiOrUrl || '',
          language: src.language,
          analyticalSummary: src.analyticalSummary || '',
          keyQuotes: src.keyQuotes || [],
          credibilityLevel: 'peer_reviewed' as const,
        };
        const createdId = await addSourceToProject(uid, activeProject.id, payload);
        titleToSourceId.set(key, createdId);
        titleToSourceData.set(key, {
          id: createdId,
          ownerId: uid,
          projectId: activeProject.id,
          ...payload,
        });
      }

      const runningUsages = new Map(citationUsages);
      const usedElsewhereSet = new Set(usedElsewhere.map((t) => t.trim().toLowerCase()));
      const remainingSlots = Math.max(0, MAX_REFERENCES_PER_PAGE - keptExistingFootnotes.length);
      const acceptedAdditions: FootnoteItem[] = [];

      for (const fn of data.addedFootnotes || []) {
        if (acceptedAdditions.length >= remainingSlots) break;
        const matchedKey = (fn.sourceTitle || '').trim().toLowerCase();
        if (usedElsewhereSet.has(matchedKey)) continue;
        const matchedId = titleToSourceId.get(matchedKey) || '';
        const matchedSource = titleToSourceData.get(matchedKey);
        if (matchedId) {
          const curr = runningUsages.get(matchedId) || 0;
          if (curr >= MAX_CITATIONS_PER_SOURCE) {
            continue;
          }
          runningUsages.set(matchedId, curr + 1);
        }
        acceptedAdditions.push({
          marker: fn.marker || `(${toArabicIndic(keptExistingFootnotes.length + acceptedAdditions.length + 1)})`,
          text: matchedSource
            ? formatFootnoteCitation(matchedSource, activeProject.citationStyle, fn.pageRef)
            : fn.text,
          sourceId: matchedId,
          sourceTitle: fn.sourceTitle,
          doiOrUrl: fn.doiOrUrl || '',
          pageRef: fn.pageRef || '',
        });
      }

      const mergedFootnotes: FootnoteItem[] = [
        ...keptExistingFootnotes,
        ...acceptedAdditions,
      ]
        .slice(0, MAX_REFERENCES_PER_PAGE)
        .map((fn, idx) =>
          normalizeFootnoteItem(
            fn,
            idx,
            activeProject.citationStyle,
            Array.from(titleToSourceData.values())
          )
        );

      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: activePage.sectionTitle,
        content: data.updatedContent || activePage.content,
        footnotes: mergedFootnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: activePage.linguisticScore,
        citationAuditStatus: 'verified',
      });

      setAutoCiteNotice(
        data.replacedPlaceholders
          ? `تم استبدال الحواشي المؤقتة وتوثيق ${toArabicIndic(acceptedAdditions.length)} مراجع حصرية في الصفحة (بحد أقصى ٣ مراجع).`
          : `تم توثيق ${toArabicIndic(acceptedAdditions.length)} مراجع حصرية في هذه الصفحة دون مشاركة مع صفحات أخرى.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء إدراج المراجع والحواشي.');
    } finally {
      setAutoCiteLoading(false);
    }
  };

  const replaceOccurrenceWithSource = async (
    alert: OverusedCitationAlert,
    occurrenceIndex: number,
    replacementSource: AcademicSource,
    updatedSourcesPool: AcademicSource[]
  ) => {
    if (!activeProject) return;
    const occ = alert.occurrences[occurrenceIndex];
    if (!occ) return;
    const targetPage = orderedPages.find((p) => p.id === occ.pageId);
    if (!targetPage) return;

    await flushPendingEdit();

    let nextContent = targetPage.content || '';
    const nextFootnotes = [...(targetPage.footnotes || [])];

    if (
      occ.sourceLocation === 'footnote' &&
      occ.footnoteIndex >= 0 &&
      occ.footnoteIndex < nextFootnotes.length
    ) {
      const oldFn = nextFootnotes[occ.footnoteIndex];
      nextFootnotes[occ.footnoteIndex] = {
        marker: oldFn.marker || `(${toArabicIndic(occ.footnoteIndex + 1)})`,
        text: formatFootnoteCitation(replacementSource, activeProject.citationStyle, oldFn.pageRef),
        sourceId: replacementSource.id,
        sourceTitle: replacementSource.title,
        doiOrUrl: replacementSource.doiOrUrl || '',
        pageRef: oldFn.pageRef || '',
      };
    } else {
      // Inline citation replacement: swap parenthetical citation if found and append footnote if space allows
      const altAuthor = (replacementSource.authors || '').split(/[؛;,]/)[0]?.trim() || replacementSource.authors;
      const altYear = replacementSource.year || 'د.ت';
      const inlineReplacement = `(${altAuthor}، ${altYear})`;
      if (occ.excerpt) {
        const escaped = occ.excerpt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const flexiblePattern = escaped.replace(/\s+/g, '\\s+');
        const inlineRegex = new RegExp(flexiblePattern, 'i');
        if (inlineRegex.test(nextContent)) {
          nextContent = nextContent.replace(inlineRegex, inlineReplacement);
        }
      }
      if (nextFootnotes.length < MAX_REFERENCES_PER_PAGE) {
        const nextIdx = nextFootnotes.length;
        const marker = `(${toArabicIndic(nextIdx + 1)})`;
        nextFootnotes.push({
          marker,
          text: formatFootnoteCitation(replacementSource, activeProject.citationStyle),
          sourceId: replacementSource.id,
          sourceTitle: replacementSource.title,
          doiOrUrl: replacementSource.doiOrUrl || '',
          pageRef: '',
        });
      }
    }

    const normalizedFootnotes = nextFootnotes.map((fn, idx) =>
      normalizeFootnoteItem(fn, idx, activeProject.citationStyle, updatedSourcesPool)
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: nextContent,
      footnotes: normalizedFootnotes,
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: 'verified',
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(nextContent);
      draftContentRef.current = nextContent;
    }
    setExportNotice(
      `تم استبدال الاقتباس المكرر في ص ${toArabicIndic(occ.pageNumber)} بالمرجع البديل «${replacementSource.title}» حفاظاً على تنوع المصادر.`
    );
  };

  const handleReplaceOverusedWithLibrarySource = async (
    alert: OverusedCitationAlert,
    occurrenceIndex: number,
    existingSourceId: string
  ) => {
    const chosen = sources.find((s) => s.id === existingSourceId);
    if (!chosen) return;
    await replaceOccurrenceWithSource(alert, occurrenceIndex, chosen, sources);
  };

  const handleAddDiscoveredAlternativeSource = async (
    alt: AlternativeSourceSuggestion,
    replaceTarget?: { alert: OverusedCitationAlert; occurrenceIndex: number }
  ) => {
    if (!activeProject) return;
    const payload = {
      originType: 'academic_search' as const,
      databaseProvider: alt.databaseProvider || 'بوابة أكاديمية محكمة',
      title: alt.title,
      authors: alt.authors,
      year: alt.year || '',
      publicationPlace: alt.publicationPlace || '',
      publisherOrJournal: alt.publisherOrJournal || '',
      doiOrUrl: alt.doiOrUrl || '',
      analyticalSummary: alt.analyticalSummary || '',
      keyQuotes: [],
      credibilityLevel: alt.credibilityLevel || 'peer_reviewed',
      language: alt.language,
    };

    const existingMatch = sources.find(
      (s) => s.title.trim().toLowerCase() === alt.title.trim().toLowerCase()
    );
    const createdId = existingMatch
      ? existingMatch.id
      : await addSourceToProject(uid, activeProject.id, payload);

    const resolvedSource: AcademicSource = existingMatch || {
      id: createdId,
      ownerId: uid,
      projectId: activeProject.id,
      ...payload,
    };

    const nextPool = existingMatch ? sources : [...sources, resolvedSource];
    if (replaceTarget) {
      await replaceOccurrenceWithSource(
        replaceTarget.alert,
        replaceTarget.occurrenceIndex,
        resolvedSource,
        nextPool
      );
    } else {
      setExportNotice(`تمت إضافة المرجع البديل «${alt.title}» إلى خزانة مصادر المشروع.`);
    }
  };

  const handleApplyNonRepetitiveRewrite = async (
    targetPageId: string,
    originalExcerpt: string,
    rewrittenText: string
  ) => {
    if (!activeProject) return;
    await flushPendingEdit();
    const targetPage = orderedPages.find((p) => p.id === targetPageId);
    if (!targetPage) return;

    const currentBody = targetPage.content || '';
    const trimmedExcerpt = originalExcerpt.trim();
    let updatedBody = currentBody;

    if (trimmedExcerpt && currentBody.includes(trimmedExcerpt)) {
      updatedBody = currentBody.replace(trimmedExcerpt, rewrittenText.trim());
    } else if (trimmedExcerpt) {
      const flexPattern = trimmedExcerpt
        .slice(0, 120)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s+/g, '\\s+');
      const rx = new RegExp(`${flexPattern}[^\\n.]*[.]?`, 'i');
      if (rx.test(currentBody)) {
        updatedBody = currentBody.replace(rx, rewrittenText.trim());
      } else {
        updatedBody = `${currentBody.trimEnd()}\n\n${rewrittenText.trim()}`;
      }
    }

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل معالجة التداخل المفاهيمي · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedBody,
      footnotes: targetPage.footnotes || [],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `صياغة غير مكررة بالذكاء الاصطناعي · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`,
      editOrigin: 'ai_rewrite',
      isAiEdit: true,
      aiFeatureName: 'معالجة التداخل والاتساق المنطقي',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: [rewrittenText.trim()],
      overridePageState: {
        pageId: targetPage.id,
        content: updatedBody,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedBody);
      draftContentRef.current = updatedBody;
    }

    setExportNotice(
      `تم تطبيق الصياغة الانتقالية غير المكررة وحفظ التسلسل المنطقي في ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}.`
    );
  };

  const handleApplyAcademicReviewArgumentRevision = async (
    gap: AcademicReviewArgumentGap
  ): Promise<boolean> => {
    if (!activeProject || !gap.suggestedRevisedExcerpt) return false;
    await flushPendingEdit();
    const targetPage = orderedPages.find((p) => p.id === gap.pageId);
    if (!targetPage) return false;

    const currentBody = targetPage.content || '';
    const trimmedExcerpt = (gap.targetExcerpt || '').trim();
    const revised = gap.suggestedRevisedExcerpt.trim();
    let updatedBody = currentBody;

    if (trimmedExcerpt && currentBody.includes(trimmedExcerpt)) {
      updatedBody = currentBody.replace(trimmedExcerpt, revised);
    } else if (trimmedExcerpt) {
      const flexPattern = trimmedExcerpt
        .slice(0, 120)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s+/g, '\\s+');
      const rx = new RegExp(`${flexPattern}[^\\n.]*[.]?`, 'i');
      if (rx.test(currentBody)) {
        updatedBody = currentBody.replace(rx, revised);
      } else {
        updatedBody = `${currentBody.trimEnd()}\n\n${revised}`;
      }
    } else {
      updatedBody = `${currentBody.trimEnd()}\n\n${revised}`;
    }

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل تقوية الحجة عبر محاكي المراجعة · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedBody,
      footnotes: targetPage.footnotes || [],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `تقوية الحجة العلمية (محاكي المراجعة) · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`,
      editOrigin: 'ai_rewrite',
      isAiEdit: true,
      aiFeatureName: 'محاكي المراجعة الأكاديمية',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: [revised],
      overridePageState: {
        pageId: targetPage.id,
        content: updatedBody,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedBody);
      draftContentRef.current = updatedBody;
    }

    setExportNotice(
      `تم تطبيق تقوية الحجة العلمية وحفظ نسخة مقارنة في سجل الفصل (ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}).`
    );
    return true;
  };

  const handleInsertCognitiveBridgeParagraph = async (
    chapterId: string,
    pageId: string,
    bridgeParagraph: string
  ): Promise<boolean> => {
    if (!activeProject || !bridgeParagraph.trim()) return false;
    await flushPendingEdit();
    const targetPage =
      orderedPages.find((p) => p.id === pageId) ||
      orderedPages.find((p) => p.chapterId === chapterId);
    if (!targetPage) return false;

    const cleanParagraph = bridgeParagraph.trim();
    const currentBody = (targetPage.content || '').trimEnd();
    const updatedBody = currentBody ? `${currentBody}\n\n${cleanParagraph}` : cleanParagraph;
    const displayNum = displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber;

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل إدراج فقرة ربط معرفي · ص ${toArabicIndic(displayNum)}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedBody,
      footnotes: targetPage.footnotes || [],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `إدراج فقرة ربط دلالي (الخريطة المعرفية) · ص ${toArabicIndic(displayNum)}`,
      editOrigin: 'ai_rewrite',
      isAiEdit: true,
      aiFeatureName: 'الخريطة المعرفية للشبكة الدلالية',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: [cleanParagraph],
      overridePageState: {
        pageId: targetPage.id,
        content: updatedBody,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedBody);
      draftContentRef.current = updatedBody;
    }

    setExportNotice(
      `تم إدراج فقرة الربط الدلالي في ص ${toArabicIndic(displayNum)} وحفظ نسخة في سجل الفصل.`
    );
    return true;
  };

  const handleInsertNarrativeBridgeParagraph = async (
    chapterId: string,
    pageId: string,
    bridgeParagraph: string
  ): Promise<boolean> => {
    if (!activeProject || !bridgeParagraph.trim()) return false;
    await flushPendingEdit();
    const targetPage =
      orderedPages.find((p) => p.id === pageId) ||
      orderedPages.find((p) => p.chapterId === chapterId);
    if (!targetPage) return false;

    const cleanParagraph = bridgeParagraph.trim();
    const currentBody = (targetPage.content || '').trimStart();
    if (currentBody.includes(cleanParagraph)) {
      return true;
    }
    const updatedBody = currentBody ? `${cleanParagraph}\n\n${currentBody}` : cleanParagraph;
    const displayNum = displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber;

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل إدراج فقرة تمهيد سردي · ص ${toArabicIndic(displayNum)}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedBody,
      footnotes: targetPage.footnotes || [],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `إدراج فقرة جسر سردي (تدفق السرد) · ص ${toArabicIndic(displayNum)}`,
      editOrigin: 'ai_rewrite',
      isAiEdit: true,
      aiFeatureName: 'محلل تدفق السرد عبر الفصول',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: [cleanParagraph],
      overridePageState: {
        pageId: targetPage.id,
        content: updatedBody,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedBody);
      draftContentRef.current = updatedBody;
    }

    setExportNotice(
      `تم إدراج فقرة الجسر السردي في مستهل ص ${toArabicIndic(displayNum)} وحفظ نسخة في سجل الفصل.`
    );
    return true;
  };

  const handleApplyQuoteCorrection = async (params: {
    pageId: string;
    originalQuote: string;
    correctedQuote?: string;
    footnoteMarker?: string;
    correctedFootnoteText?: string;
    correctedPageRef?: string;
  }): Promise<boolean> => {
    if (!activeProject) return false;
    await flushPendingEdit();
    const targetPage = orderedPages.find((p) => p.id === params.pageId);
    if (!targetPage) return false;

    let updatedBody = targetPage.content || '';
    const orig = params.originalQuote.trim();
    const nextQuote = params.correctedQuote?.trim();

    if (nextQuote && orig && updatedBody.includes(orig)) {
      updatedBody = updatedBody.replace(orig, nextQuote);
    }

    const updatedFootnotes = (targetPage.footnotes || []).map((fn) => {
      if (params.footnoteMarker && fn.marker !== params.footnoteMarker) {
        return fn;
      }
      if (!params.footnoteMarker && (params.correctedFootnoteText || params.correctedPageRef)) {
        return fn;
      }
      return {
        ...fn,
        ...(params.correctedFootnoteText?.trim() ? { text: params.correctedFootnoteText.trim() } : {}),
        ...(params.correctedPageRef?.trim() ? { pageRef: params.correctedPageRef.trim() } : {}),
      };
    });

    const displayNum = displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber;

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل تصحيح الاقتباس · ص ${toArabicIndic(displayNum)}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedBody,
      footnotes: updatedFootnotes,
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `تصحيح اقتباس ومطابقة مرجع · ص ${toArabicIndic(displayNum)}`,
      editOrigin: 'ai_rewrite',
      isAiEdit: true,
      aiFeatureName: 'وكيل فحص الاقتباسات والمصادر',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: nextQuote ? [nextQuote] : undefined,
      overridePageState: {
        pageId: targetPage.id,
        content: updatedBody,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedBody);
      draftContentRef.current = updatedBody;
    }

    setExportNotice(
      `تم تصحيح الاقتباس وبيانات التوثيق في ص ${toArabicIndic(displayNum)} وحفظ نسخة في سجل الفصل.`
    );
    return true;
  };

  const handleSaveQuoteToSourceLibrary = async (params: {
    sourceId: string;
    quoteText: string;
    pageRef?: string;
  }): Promise<boolean> => {
    if (!activeProject || !params.sourceId || !params.quoteText.trim()) return false;
    const targetSource = sources.find((s) => s.id === params.sourceId);
    if (!targetSource) return false;

    const existing = targetSource.keyQuotes || [];
    const cleanQuote = params.quoteText.trim();
    const alreadyExists = existing.some(
      (q) => q.quote?.trim() === cleanQuote
    );
    if (alreadyExists) return true;

    const nextKeyQuotes = [
      ...existing,
      {
        quote: cleanQuote,
        ...(params.pageRef?.trim() ? { locationOrPage: params.pageRef.trim() } : {}),
        contextNote: 'مُضاف تلقائياً من وكيل فحص الاقتباسات في المخطوط',
      },
    ];

    await updateSourceKeyQuotes(activeProject.id, targetSource.id, nextKeyQuotes);
    setExportNotice(`تم حفظ الشاهد النصي في بطاقة المصدر «${targetSource.title}».`);
    return true;
  };

  const handleApplyConclusionRevision = async (
    targetPageId: string,
    originalExcerpt: string,
    rewrittenText: string
  ) => {
    if (!activeProject) return;
    await flushPendingEdit();
    const targetPage = orderedPages.find((p) => p.id === targetPageId);
    if (!targetPage) return;

    const currentBody = targetPage.content || '';
    const trimmedExcerpt = originalExcerpt.trim();
    let updatedBody = currentBody;

    if (trimmedExcerpt && currentBody.includes(trimmedExcerpt)) {
      updatedBody = currentBody.replace(trimmedExcerpt, rewrittenText.trim());
    } else if (trimmedExcerpt) {
      const flexPattern = trimmedExcerpt
        .slice(0, 120)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s+/g, '\\s+');
      const rx = new RegExp(`${flexPattern}[^\\n.]*[.]?`, 'i');
      if (rx.test(currentBody)) {
        updatedBody = currentBody.replace(rx, rewrittenText.trim());
      } else {
        updatedBody = `${currentBody.trimEnd()}\n\n${rewrittenText.trim()}`;
      }
    } else {
      updatedBody = `${currentBody.trimEnd()}\n\n${rewrittenText.trim()}`;
    }

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل ضبط صياغة الاستنتاجات · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedBody,
      footnotes: targetPage.footnotes || [],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `تعديل الصياغة الأكاديمية للاستنتاج · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`,
      editOrigin: 'ai_rewrite',
      isAiEdit: true,
      aiFeatureName: 'محلل الاستنتاجات واتساق المقدمات',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: [rewrittenText.trim()],
      overridePageState: {
        pageId: targetPage.id,
        content: updatedBody,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedBody);
      draftContentRef.current = updatedBody;
    }

    setExportNotice(
      `تم تطبيق الصياغة الأكاديمية المعدّلة للاستنتاج وحفظها في ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}.`
    );
  };

  const handleLinkAndCiteFromAssistant = async (
    proposal: AcademicAssistantSourceProposal,
    existingSourceId?: string
  ) => {
    if (!activeProject) return;
    await flushPendingEdit();

    const targetPage =
      orderedPages.find((p) => p.id === proposal.targetPageId) ||
      orderedPages.find((p) => p.chapterId === activeChapter?.id) ||
      orderedPages[0];

    if (!targetPage) {
      throw new Error('لم يتم العثور على الصفحة المستهدفة لإدراج الحاشية.');
    }

    let sourceId = existingSourceId;
    const existingRecord = existingSourceId
      ? sources.find((s) => s.id === existingSourceId)
      : sources.find((s) => s.title.trim().toLowerCase() === proposal.title.trim().toLowerCase());

    const sourcePayload: Omit<
      AcademicSource,
      'id' | 'ownerId' | 'projectId' | 'createdAt' | 'updatedAt'
    > = {
      originType: 'academic_search',
      databaseProvider: proposal.databaseProvider || 'بوابة أكاديمية موثقة',
      title: proposal.title,
      authors: proposal.authors || 'مؤلفون متعددون',
      year: proposal.year || 'د.ت',
      publicationPlace: proposal.publicationPlace || '',
      publisherOrJournal: proposal.publisherOrJournal || proposal.databaseProvider,
      doiOrUrl: proposal.doiOrUrl || proposal.googleScholarUrl,
      analyticalSummary: proposal.gapCompletionRationale || proposal.abstractText || '',
      extractedExcerpt: proposal.abstractText ? proposal.abstractText.slice(0, 4000) : '',
      keyQuotes: proposal.suggestedFootnoteContext
        ? [
            {
              quote: proposal.gapCompletionRationale || proposal.title,
              locationOrPage: `ص ${toArabicIndic(proposal.targetPageNumber)}`,
              contextNote: proposal.suggestedFootnoteContext,
            },
          ]
        : [],
      credibilityLevel: proposal.credibilityLevel || 'peer_reviewed',
      language: proposal.language,
    };

    if (!existingRecord) {
      sourceId = await addSourceToProject(uid, activeProject.id, sourcePayload);
    } else {
      sourceId = existingRecord.id;
    }

    const hydratedSource: AcademicSource = existingRecord || {
      id: sourceId!,
      ownerId: uid,
      projectId: activeProject.id,
      ...sourcePayload,
    };

    const nextSources = existingRecord ? sources : [...sources, hydratedSource];
    const guard = canCiteSourceOnPage(hydratedSource.id, targetPage.id, orderedPages, nextSources);
    if (!guard.allowed) {
      throw new Error(
        guard.reason ||
          `تم ربط المصدر بقاعدة البيانات، ولكن الصفحة بلغت الحد المسموح للحواشي أو المرجع مستخدم مسبقاً.`
      );
    }

    const nextIdx = (targetPage.footnotes?.length || 0) + 1;
    const marker = `(${toArabicIndic(nextIdx)})`;
    const citationText = formatFootnoteCitation(hydratedSource, activeProject.citationStyle);
    const updatedContent = `${(targetPage.content || '').trimEnd()} ${marker}`;

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل ربط مصدر مساعد البحث الأكاديمي · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedContent,
      footnotes: [
        ...(targetPage.footnotes || []),
        {
          marker,
          text: citationText,
          sourceId: hydratedSource.id,
          sourceTitle: hydratedSource.title,
          doiOrUrl: hydratedSource.doiOrUrl || '',
          pageRef: '',
        },
      ],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `ربط وتوثيق مرجع من مساعد البحث الأكاديمي · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`,
      editOrigin: 'ai_authoring',
      isAiEdit: true,
      aiFeatureName: 'محرك مساعد البحث الأكاديمي',
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      aiModifiedSegments: [citationText],
      overridePageState: {
        pageId: targetPage.id,
        content: updatedContent,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedContent);
      draftContentRef.current = updatedContent;
    }

    setExportNotice(
      `تم ربط «${hydratedSource.title}» بقاعدة بيانات المراجع وإدراجه في حاشية ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}.`
    );
  };

  const handleAddAndCitePlagiarismSource = async (finding: PlagiarismSentenceFinding) => {
    if (!activeProject) return;
    await flushPendingEdit();

    const targetPage =
      orderedPages.find((p) => p.id === finding.pageId) ||
      orderedPages.find((p) => p.chapterId === activeChapter?.id) ||
      orderedPages[0];
    if (!targetPage) {
      throw new Error('لم يتم العثور على الصفحة المستهدفة لإدراج التوثيق.');
    }

    const existingRecord =
      sources.find((s) => s.id === finding.matchedSourceId) ||
      sources.find(
        (s) => s.title.trim().toLowerCase() === finding.matchedSourceTitle.trim().toLowerCase()
      );

    const sourcePayload: Omit<
      AcademicSource,
      'id' | 'ownerId' | 'projectId' | 'createdAt' | 'updatedAt'
    > = {
      originType: 'academic_search',
      databaseProvider: finding.matchedDatabase || 'قواعد الأبحاث المنشورة',
      title: finding.matchedSourceTitle,
      authors: finding.matchedSourceAuthors || 'مؤلفون متعددون',
      year: finding.matchedSourceYear || 'د.ت',
      publicationPlace: '',
      publisherOrJournal: finding.matchedPublisherOrJournal || finding.matchedDatabase,
      doiOrUrl: finding.matchedDoiOrUrl || '',
      analyticalSummary: finding.matchedExcerpt || '',
      extractedExcerpt: finding.matchedExcerpt || '',
      keyQuotes: finding.matchedExcerpt
        ? [
            {
              quote: finding.matchedExcerpt,
              locationOrPage: `ص ${toArabicIndic(finding.pageNumber)}`,
              contextNote: 'تم اكتشافه وتوثيقه عبر كاشف الانتحال العلمي',
            },
          ]
        : [],
      credibilityLevel: 'peer_reviewed',
      language: finding.matchedLanguage,
    };

    const sourceId = existingRecord
      ? existingRecord.id
      : await addSourceToProject(uid, activeProject.id, sourcePayload);

    const hydratedSource: AcademicSource = existingRecord || {
      id: sourceId,
      ownerId: uid,
      projectId: activeProject.id,
      ...sourcePayload,
    };

    const nextSources = existingRecord ? sources : [...sources, hydratedSource];
    const guard = canCiteSourceOnPage(hydratedSource.id, targetPage.id, orderedPages, nextSources);
    if (!guard.allowed) {
      throw new Error(
        guard.reason ||
          'تم حفظ المرجع في مكتبة المشروع، لكن الصفحة المستهدفة بلغت الحد الأقصى للمراجع أو أن المرجع مكرر.'
      );
    }

    const nextIdx = (targetPage.footnotes?.length || 0) + 1;
    const marker = `(${toArabicIndic(nextIdx)})`;
    const citationText = formatFootnoteCitation(hydratedSource, activeProject.citationStyle);
    const updatedContent = `${(targetPage.content || '').trimEnd()} ${marker}`;

    await ensurePreAiBaselineSnapshot(
      targetPage.chapterId,
      `قبل التوثيق من كاشف الانتحال · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: targetPage.sectionTitle || '',
      content: updatedContent,
      footnotes: [
        ...(targetPage.footnotes || []),
        {
          marker,
          text: citationText,
          sourceId: hydratedSource.id,
          sourceTitle: hydratedSource.title,
          doiOrUrl: hydratedSource.doiOrUrl || '',
          pageRef: '',
        },
      ],
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId: targetPage.chapterId,
      label: `توثيق مرجع من كاشف الانتحال · ص ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}`,
      editOrigin: 'ai_autoformat',
      isAiEdit: false,
      targetPageId: targetPage.id,
      targetPageNumber: targetPage.pageNumber,
      overridePageState: {
        pageId: targetPage.id,
        content: updatedContent,
      },
    });

    if (activePage?.id === targetPage.id) {
      setDraftContent(updatedContent);
      draftContentRef.current = updatedContent;
    }

    setExportNotice(
      `تم حفظ «${hydratedSource.title}» وتوثيقه في حواشي الصفحة ${toArabicIndic(
        displayPageNumberById.get(targetPage.id) ?? targetPage.pageNumber
      )}.`
    );
  };

  const handleApplyComplianceQuickFix = async (
    paragraphIndex: number,
    fix: ComplianceQuickFixOption
  ) => {
    if (!activeProject || !activePage) return;
    setError(null);
    setApplyingComplianceFixId(fix.id);
    try {
      const targetPageSnapshot: ManuscriptPage =
        editMode === 'edit'
          ? {
              ...activePage,
              sectionTitle: draftTitle,
              content: draftContent,
            }
          : activePage;

      const fixed = applyParagraphComplianceQuickFix({
        page: targetPageSnapshot,
        paragraphIndex,
        fix,
        sources,
        citationStyle: activeProject.citationStyle,
      });

      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: targetPageSnapshot.sectionTitle || '',
        content: fixed.updatedContent,
        footnotes: fixed.updatedFootnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: activePage.linguisticScore,
        citationAuditStatus: activePage.citationAuditStatus,
      });

      setDraftContent(fixed.updatedContent);
      draftContentRef.current = fixed.updatedContent;
      setDraftDirty(false);
      setEditSaveStatus('saved');

      await recordChapterVersionSnapshot({
        chapterId: activePage.chapterId,
        label: `إصلاح توافق الاستشهاد (${getCitationStyleShortLabel(activeProject.citationStyle)}) · ص ${toArabicIndic(activeDisplayPageNum)}`,
        editOrigin: 'ai_autoformat',
        isAiEdit: false,
        targetPageId: activePage.id,
        targetPageNumber: activePage.pageNumber,
        overridePageState: {
          pageId: activePage.id,
          content: fixed.updatedContent,
        },
      });

      setExportNotice(fixed.appliedMessageAr);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تطبيق الإصلاح السريع للتوثيق.');
    } finally {
      setApplyingComplianceFixId(null);
    }
  };

  const handleAutoFixAllPageCompliance = async () => {
    if (!activeProject || !activePage) return;
    setError(null);
    setApplyingComplianceFixId('__ALL_PAGE__');
    try {
      const targetPageSnapshot: ManuscriptPage =
        editMode === 'edit'
          ? {
              ...activePage,
              sectionTitle: draftTitle,
              content: draftContent,
            }
          : activePage;

      const result = autoFixAllPageComplianceIssues({
        page: targetPageSnapshot,
        allPages: liveMonitoredPages,
        sources,
        citationStyle: activeProject.citationStyle,
        displayPageNumById: displayPageNumberById,
      });

      if (result.fixesAppliedCount === 0) {
        setExportNotice('الفقرات والحواشي متوافقة بالفعل ولا تحتاج تعديلات آلية إضافية.');
        return;
      }

      await createOrSavePage(uid, activeProject.id, {
        id: activePage.id,
        chapterId: activePage.chapterId,
        pageNumber: activePage.pageNumber,
        sectionTitle: targetPageSnapshot.sectionTitle || '',
        content: result.updatedContent,
        footnotes: result.updatedFootnotes,
        humanityScore: activePage.humanityScore,
        linguisticScore: activePage.linguisticScore,
        citationAuditStatus: 'verified',
      });

      setDraftContent(result.updatedContent);
      draftContentRef.current = result.updatedContent;
      setDraftDirty(false);
      setEditSaveStatus('saved');

      await recordChapterVersionSnapshot({
        chapterId: activePage.chapterId,
        label: `ضبط تلقائي لكافة تنبيهات التوافق (${getCitationStyleShortLabel(activeProject.citationStyle)}) · ص ${toArabicIndic(activeDisplayPageNum)}`,
        editOrigin: 'ai_autoformat',
        isAiEdit: false,
        targetPageId: activePage.id,
        targetPageNumber: activePage.pageNumber,
        overridePageState: {
          pageId: activePage.id,
          content: result.updatedContent,
        },
      });

      setExportNotice(
        `تم تطبيق ${toArabicIndic(result.fixesAppliedCount)} إصلاحات تلقائية وضبط أسلوب الاستشهاد وفق معيار ${getCitationStyleShortLabel(activeProject.citationStyle)}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر ضبط كافة تنبيهات التوافق للصفحة.');
    } finally {
      setApplyingComplianceFixId(null);
    }
  };

  const handleInsertChapterAbstractToFirstPage = async (
    chapterId: string,
    abstractItem: ChapterExecutiveAbstractItem
  ) => {
    if (!activeProject) return;
    await flushPendingEdit();

    const chapterPagesList = orderedPages
      .filter((p) => p.chapterId === chapterId)
      .sort((a, b) => a.pageNumber - b.pageNumber);
    const firstPage = chapterPagesList[0];
    if (!firstPage) {
      throw new Error('لم يتم العثور على صفحة محررة في هذا الفصل لإدراج الملخص التنفيذي.');
    }

    const abstractHeading = '### الملخص التنفيذي للفصل';
    const abstractBodyBlock = `${abstractHeading}\n${abstractItem.abstractAr.trim()}${
      abstractItem.keywordsAr.length > 0
        ? `\nالكلمات المفتاحية: ${abstractItem.keywordsAr.join(' · ')}.`
        : ''
    }`;

    const existingContent = (firstPage.content || '').trim();
    const abstractSectionRegex =
      /###\s*الملخص التنفيذي للفصل[\s\S]*?(?=\n\n###\s|\n\n[^\n]|$)/;

    const nextContent = abstractSectionRegex.test(existingContent)
      ? existingContent.replace(abstractSectionRegex, abstractBodyBlock)
      : existingContent
        ? `${abstractBodyBlock}\n\n${existingContent}`
        : abstractBodyBlock;

    if (nextContent.length > 24800) {
      throw new Error('تجاوز حجم الصفحة الحد المسموح بعد الإضافة. يُرجى نسخ الملخص إلى صفحة مستقلة.');
    }

    await ensurePreAiBaselineSnapshot(
      chapterId,
      `قبل إدراج الملخص التنفيذي · الفصل ${toArabicIndic(abstractItem.chapterOrder)}`
    );

    await createOrSavePage(uid, activeProject.id, {
      id: firstPage.id,
      chapterId: firstPage.chapterId,
      pageNumber: firstPage.pageNumber,
      sectionTitle: firstPage.sectionTitle || '',
      content: nextContent,
      footnotes: firstPage.footnotes || [],
      humanityScore: firstPage.humanityScore,
      linguisticScore: firstPage.linguisticScore,
      citationAuditStatus: firstPage.citationAuditStatus,
    });

    await recordChapterVersionSnapshot({
      chapterId,
      label: `إدراج الملخص التنفيذي للفصل ${toArabicIndic(abstractItem.chapterOrder)} (${toArabicIndic(abstractItem.actualWords)} كلمة)`,
      editOrigin: 'ai_authoring',
      isAiEdit: true,
      aiFeatureName: 'مساعد التلخيص التلقائي',
      targetPageId: firstPage.id,
      targetPageNumber: firstPage.pageNumber,
      aiModifiedSegments: [abstractItem.abstractAr.trim()],
      overridePageState: {
        pageId: firstPage.id,
        content: nextContent,
      },
    });

    if (activePage?.id === firstPage.id) {
      setDraftContent(nextContent);
      draftContentRef.current = nextContent;
    }

    setExportNotice(
      `تم إدراج الملخص التنفيذي في مفتتح الصفحة الأولى من الفصل ${toArabicIndic(abstractItem.chapterOrder)}.`
    );
  };

  const handleSaveManualCheckpoint = async (targetChapter: Chapter, customLabel?: string) => {
    await flushPendingEdit();
    await recordChapterVersionSnapshot({
      chapterId: targetChapter.id,
      label: customLabel?.trim() || `نسخة مرجعية محفوظة يدوياً`,
      editOrigin: 'manual',
      isAiEdit: false,
    });
  };

  const handleRestoreChapterVersion = async (targetChapter: Chapter, version: ChapterVersion) => {
    if (!activeProject) return;
    await flushPendingEdit();
    await ensurePreAiBaselineSnapshot(
      targetChapter.id,
      `نسخة احتياطية قبل استعادة ن${toArabicIndic(version.versionNumber)}`
    );

    const chapterPagesList = orderedPages.filter((p) => p.chapterId === targetChapter.id);
    const parsedSections = parseChapterSnapshotSections(version.snapshotText);

    if (version.targetPageId && parsedSections.length === 1) {
      const targetPg = chapterPagesList.find((p) => p.id === version.targetPageId);
      if (targetPg) {
        const sec = parsedSections[0];
        await createOrSavePage(uid, activeProject.id, {
          id: targetPg.id,
          chapterId: targetPg.chapterId,
          pageNumber: targetPg.pageNumber,
          sectionTitle: sec.sectionTitle || targetPg.sectionTitle || '',
          content: sec.content,
          footnotes: targetPg.footnotes || [],
          humanityScore: targetPg.humanityScore,
          linguisticScore: targetPg.linguisticScore,
          citationAuditStatus: targetPg.citationAuditStatus,
        });
        if (activePage?.id === targetPg.id) {
          setDraftTitle(sec.sectionTitle || targetPg.sectionTitle || '');
          setDraftContent(sec.content);
        }
      }
    } else {
      for (let i = 0; i < Math.min(chapterPagesList.length, parsedSections.length); i++) {
        const pg = chapterPagesList[i];
        const matchedSec =
          parsedSections.find(
            (s) =>
              s.pageNumber === pg.pageNumber ||
              s.pageNumber === (displayPageNumberById.get(pg.id) ?? pg.pageNumber)
          ) || parsedSections[i];
        if (!matchedSec) continue;
        await createOrSavePage(uid, activeProject.id, {
          id: pg.id,
          chapterId: pg.chapterId,
          pageNumber: pg.pageNumber,
          sectionTitle: matchedSec.sectionTitle || pg.sectionTitle || '',
          content: matchedSec.content,
          footnotes: pg.footnotes || [],
          humanityScore: pg.humanityScore,
          linguisticScore: pg.linguisticScore,
          citationAuditStatus: pg.citationAuditStatus,
        });
        if (activePage?.id === pg.id) {
          setDraftTitle(matchedSec.sectionTitle || pg.sectionTitle || '');
          setDraftContent(matchedSec.content);
        }
      }
    }

    await recordChapterVersionSnapshot({
      chapterId: targetChapter.id,
      label: `استعادة النسخة ${toArabicIndic(version.versionNumber)} (${version.label})`,
      editOrigin: 'restore',
      isAiEdit: false,
    });
  };

  const handleExportToComputer = async (
    format: ExportFormat,
    docxOptions?: DocxExportOptions
  ): Promise<DocxExportSummary | undefined> => {
    if (!activeProject || pages.length === 0) return undefined;
    await flushPendingEdit();
    setExportingFormat(format);
    setError(null);
    setExportNotice(null);
    try {
      const {
        exportManuscriptAsDocx,
        exportManuscriptAsPdf,
        exportManuscriptAsLatex,
        exportManuscriptAsPowerPoint,
      } = await import('../lib/exportManuscript');

      const mergedDocxOptions: DocxExportOptions = {
        ...docxOptions,
        glossaryEntries: docxOptions?.glossaryEntries ?? glossaryEntries,
        includeGlossaryAppendix:
          docxOptions?.includeGlossaryAppendix ?? false,
      };

      if (format === 'docx') {
        const summary = await exportManuscriptAsDocx(
          activeProject,
          chapters,
          pages,
          sources,
          setExportNotice,
          mergedDocxOptions
        );
        setExportNotice(
          `تم تصدير وحفظ ملف Word (.docx) بالحواشي الأصلية وترتيب المراجع (${summary.styleLabel})${summary.glossaryCount ? ` + ملحق المصطلحات (${toArabicIndic(summary.glossaryCount)})` : ''}.`
        );
        return summary;
      } else if (format === 'pdf') {
        const summary = await exportManuscriptAsPdf(
          activeProject,
          chapters,
          pages,
          sources,
          setExportNotice,
          mergedDocxOptions
        );
        setExportNotice(
          `تم تصدير وحفظ ملف PDF (.pdf) بالحواشي والهوامش وترتيب المراجع (${summary.styleLabel})${summary.glossaryCount ? ` + ملحق المصطلحات (${toArabicIndic(summary.glossaryCount)})` : ''}.`
        );
        return summary;
      } else if (format === 'latex') {
        const summary = await exportManuscriptAsLatex(
          activeProject,
          chapters,
          pages,
          sources,
          setExportNotice,
          mergedDocxOptions
        );
        setExportNotice(
          `تم تصدير ملف LaTeX (${summary.filename}${summary.companionBibFilename ? ` + ${summary.companionBibFilename}` : ''}) مع تحويل الحواشي وفق ${summary.styleLabel}${summary.glossaryCount ? ` + ملحق المصطلحات (${toArabicIndic(summary.glossaryCount)})` : ''}.`
        );
        return summary;
      } else {
        await exportManuscriptAsPowerPoint(activeProject, chapters, pages, sources, setExportNotice);
        setExportNotice('تم تصدير وحفظ ملف PowerPoint (.pptx) إلى جهازك بنجاح.');
        return undefined;
      }
    } catch (err) {
      setExportNotice(null);
      setError(err instanceof Error ? err.message : 'تعذر إتمام التصدير، يرجى المحاولة مرة أخرى.');
      return undefined;
    } finally {
      setExportingFormat(null);
    }
  };

  const handleChangeProjectCitationStyle = async (nextStyle: CitationStyle) => {
    if (!activeProject || nextStyle === activeProject.citationStyle) return;
    setUpdatingStyle(true);
    setError(null);
    setExportNotice(null);
    try {
      const nextCanonicalConfig = extractProfileConfig(CANONICAL_FORMATTING_PROFILES[nextStyle]);
      await updateProjectFields(activeProject.id, {
        citationStyle: nextStyle,
        formattingConfig: nextCanonicalConfig,
      });

      const sourceMap = new Map(sources.map((s) => [s.id, s]));
      let updatedFootnotesCount = 0;

      for (const page of pages) {
        if (!page.footnotes || page.footnotes.length === 0) continue;
        let changed = false;
        const nextFootnotes = page.footnotes.map((fn) => {
          const matchedSource =
            (fn.sourceId ? sourceMap.get(fn.sourceId) : undefined) ||
            sources.find((s) => fn.sourceTitle && s.title.trim() === fn.sourceTitle.trim());
          if (!matchedSource) return fn;
          changed = true;
          updatedFootnotesCount += 1;
          return {
            ...fn,
            sourceId: matchedSource.id,
            text: formatFootnoteCitation(matchedSource, nextStyle, fn.pageRef),
          };
        });

        if (changed) {
          await createOrSavePage(uid, activeProject.id, {
            id: page.id,
            chapterId: page.chapterId,
            pageNumber: page.pageNumber,
            sectionTitle: page.sectionTitle || '',
            content: page.content,
            footnotes: nextFootnotes,
            humanityScore: page.humanityScore,
            linguisticScore: page.linguisticScore,
            citationAuditStatus: page.citationAuditStatus,
          });
        }
      }

      const styleLabel =
        CITATION_STYLE_OPTIONS.find((opt) => opt.id === nextStyle)?.shortLabel || nextStyle;
      setExportNotice(
        updatedFootnotesCount > 0
          ? `تم تفعيل قالب ${styleLabel} وضبط الهوامش والمسافات البادئة والخطوط وتحديث ${toArabicIndic(updatedFootnotesCount)} حاشية تلقائياً.`
          : `تم اعتماد قالب ${styleLabel} وتطبيق هوامشه وخطوطه ومسافاته البادئة تلقائياً على المستندات.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث قالب التنسيق الأكاديمي.');
    } finally {
      setUpdatingStyle(false);
    }
  };

  const handleSaveCustomFormatting = async (config: ProjectFormattingConfig) => {
    if (!activeProject) return;
    setError(null);
    await updateProjectFields(activeProject.id, { formattingConfig: config });
  };

  const formatSinglePageSmart = async (targetPage: ManuscriptPage): Promise<AutoFormatResult> => {
    if (!activeProject) throw new Error('لا يوجد مشروع نشط.');
    const result = await fetchApiJson<AutoFormatResult>(
      '/api/manuscript/auto-format',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: activeProject.title,
          field: activeProject.field,
          citationStyle: activeProject.citationStyle,
          targetInstitutionGuide: activeProject.formattingConfig?.targetInstitutionGuide || '',
          sectionTitle: targetPage.sectionTitle || '',
          content: targetPage.content,
          footnotes: targetPage.footnotes || [],
          sources: sources.map((s) => ({
            id: s.id,
            title: s.title,
            authors: s.authors,
            year: s.year,
            publicationPlace: s.publicationPlace,
            publisherOrJournal: s.publisherOrJournal,
            doiOrUrl: s.doiOrUrl,
            keyQuotes: s.keyQuotes,
          })),
        }),
      },
      {
        onRetry: (status) => {
          setBatchFormatProgress(status.message);
        },
      }
    );

    const sourceMap = new Map(sources.map((s) => [s.id, s]));
    const updatedFootnotes = (targetPage.footnotes || []).map((fn) => {
      const matched =
        (fn.sourceId ? sourceMap.get(fn.sourceId) : undefined) ||
        sources.find((s) => fn.sourceTitle && s.title.trim() === fn.sourceTitle.trim());
      if (!matched) return fn;
      return {
        ...fn,
        sourceId: matched.id,
        text: formatFootnoteCitation(matched, activeProject.citationStyle, fn.pageRef),
      };
    });

    await createOrSavePage(uid, activeProject.id, {
      id: targetPage.id,
      chapterId: targetPage.chapterId,
      pageNumber: targetPage.pageNumber,
      sectionTitle: result.formattedSectionTitle || targetPage.sectionTitle || '',
      content: result.formattedContent || targetPage.content,
      footnotes: updatedFootnotes,
      humanityScore: targetPage.humanityScore,
      linguisticScore: targetPage.linguisticScore,
      citationAuditStatus: targetPage.citationAuditStatus,
    });

    return result;
  };

  const handleAutoFormatCurrentPage = async () => {
    if (!activeProject || !activePage) return;
    setInspectorTab('formatting');
    setAutoFormatLoading(true);
    setError(null);
    setExportNotice(null);
    try {
      await ensurePreAiBaselineSnapshot(
        activePage.chapterId,
        `قبل التنسيق التلقائي (${activeFormattingProfile.shortLabel}) · ص ${toArabicIndic(activeDisplayPageNum)}`
      );
      const res = await formatSinglePageSmart(activePage);
      await updateProjectFields(activeProject.id, {
        formattingConfig: extractProfileConfig(activeFormattingProfile),
      });
      await recordChapterVersionSnapshot({
        chapterId: activePage.chapterId,
        label: `تنسيق تلقائي (${activeFormattingProfile.shortLabel}) · ص ${toArabicIndic(activeDisplayPageNum)}`,
        editOrigin: 'ai_autoformat',
        isAiEdit: true,
        aiFeatureName: `التنسيق التلقائي (${activeFormattingProfile.shortLabel})`,
        targetPageId: activePage.id,
        targetPageNumber: activePage.pageNumber,
        aiModifiedSegments: (res.formattedContent || activePage.content)
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean)
          .slice(0, 35),
        overridePageState: {
          pageId: activePage.id,
          content: res.formattedContent || activePage.content,
          sectionTitle: res.formattedSectionTitle || activePage.sectionTitle || '',
        },
      });
      setLastFormatResult(res);
      setExportNotice(
        `تم تطبيق التنسيق التلقائي الذكي (${activeFormattingProfile.shortLabel}) على الصفحة الحالية وحفظ التعديلات.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تطبيق التنسيق التلقائي على الصفحة.');
    } finally {
      setBatchFormatProgress(null);
      setAutoFormatLoading(false);
    }
  };

  const handleAutoFormatAllPages = async () => {
    if (!activeProject || orderedPages.length === 0) return;
    setInspectorTab('formatting');
    setAutoFormatLoading(true);
    setError(null);
    setExportNotice(null);
    try {
      const nextConfig = extractProfileConfig(activeFormattingProfile);
      await updateProjectFields(activeProject.id, { formattingConfig: nextConfig });

      let lastRes: AutoFormatResult | null = null;
      for (let i = 0; i < orderedPages.length; i++) {
        const pg = orderedPages[i];
        setBatchFormatProgress(
          `جارٍ تنسيق الصفحة ${toArabicIndic(i + 1)} من ${toArabicIndic(orderedPages.length)} وفق معيار ${activeFormattingProfile.shortLabel}...`
        );
        lastRes = await formatSinglePageSmart(pg);
        if (i < orderedPages.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
        }
      }

      if (lastRes) setLastFormatResult(lastRes);
      setExportNotice(
        `اكتمل التنسيق التلقائي الذكي على جميع صفحات البحث (${toArabicIndic(orderedPages.length)} صفحة) وفق معيار ${activeFormattingProfile.shortLabel} (الهوامش، المسافات البادئة، الخطوط، والحواشي).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'توقف التنسيق التلقائي الجماعي بسبب خطأ.');
    } finally {
      setBatchFormatProgress(null);
      setAutoFormatLoading(false);
    }
  };

  const selectedModalStyleMeta =
    CITATION_STYLE_OPTIONS.find((item) => item.id === newCitationStyle) || CITATION_STYLE_OPTIONS[0];
  const selectedModalFormattingProfile = CANONICAL_FORMATTING_PROFILES[newCitationStyle];

  const currentPageIndex = activePage ? orderedPages.findIndex((p) => p.id === activePage.id) : -1;
  const activeDisplayPageNum = activePage
    ? displayPageNumberById.get(activePage.id) ?? activePage.pageNumber
    : 1;

  return (
    <div
      ref={focusContainerRef}
      className={
        focusMode
          ? 'fixed inset-0 z-40 bg-[#FBF9F5] overflow-y-auto px-4 sm:px-8 py-5 space-y-5'
          : 'max-w-[1440px] mx-auto px-6 py-6 space-y-6'
      }
    >
      {/* Studio Workspace Control Strip */}
      {!focusMode && (
        <div className="no-print bg-white border border-stone-200 rounded-md p-4 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {projects.length > 0 && (
            <select
              value={activeProject?.id || ''}
              onChange={(e) => onSelectProject(e.target.value)}
              className="px-3 py-2 text-sm font-semibold bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A] max-w-[300px]"
              aria-label="المشروع البحثي النشط"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookPlus className="w-4 h-4" />
            <span>مشروع كتاب / بحث جديد (٢٥٠+ صفحة)</span>
          </button>

          {activeProject && (
            <div className="text-xs text-stone-500 flex flex-wrap items-center gap-2 pr-2">
              <span className="tabular-nums">
                الصفحات المنجزة: <strong className="text-stone-900">{toArabicIndic(pages.length)}</strong> /{' '}
                {toArabicIndic(activeProject.targetPages)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{toArabicIndic(totalDraftedWords)} كلمة</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{toArabicIndic(sources.length)} مرجع موثق</span>
              <span aria-hidden="true">·</span>
              <label className="inline-flex items-center gap-1.5 text-stone-600">
                <span>قالب التوثيق:</span>
                <select
                  value={activeProject.citationStyle}
                  disabled={updatingStyle}
                  onChange={(e) => void handleChangeProjectCitationStyle(e.target.value as CitationStyle)}
                  aria-label="قالب التنسيق الأكاديمي للمشروع"
                  className="px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded focus:outline-none focus:border-[#1E3A8A] cursor-pointer disabled:opacity-50"
                >
                  {CITATION_STYLE_OPTIONS.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.shortLabel}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {activeProject && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented View Switch: Editor vs Book Index vs Analytics Dashboard vs Academic Readiness */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EBE6DF]/70 rounded-md ml-2">
              <button
                type="button"
                onClick={() => setStudioView('editor')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'editor'
                    ? 'bg-white text-[#1C1917] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>محرر المخطوط</span>
              </button>
              <button
                type="button"
                onClick={() => setStudioView('index')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'index'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
                <span>فهرس الكتاب</span>
              </button>
              <button
                type="button"
                onClick={() => setStudioView('dashboard')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'dashboard'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>لوحة البيانات</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('analytics');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'analytics'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>المحلل الإحصائي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('qualitative_linker');
                }}
                title="ربط الجمل الافتتاحية والمفاهيم الواردة بالدراسات النوعية في قائمة المصادر"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'qualitative_linker'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>الربط النوعي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('consistency');
                }}
                title="مراقب الاتساق المنطقي عبر فصول البحث (تضارب الأطروحات وتكرار الأفكار)"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'consistency'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>
                  مراقب الاتساق
                  {logicalConsistencyReport.alerts.length > 0
                    ? ` (${toArabicIndic(logicalConsistencyReport.alerts.length)})`
                    : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('peer_review');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'peer_review'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>محاكاة التحكيم</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('history');
                }}
                title="سجل التغييرات ومقارنة نسخ الفصل وتمييز تعديلات الذكاء الاصطناعي بالألوان"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'history'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>
                  سجل التغييرات
                  {chapterVersions.length > 0
                    ? ` (${toArabicIndic(chapterVersions.length)})`
                    : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('smart_research');
                }}
                title="مساعد البحث الذكي: ملخصات تنفيذية تلقائية للفصول المكتملة وتحليل الفجوات البحثية"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'smart_research'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>مساعد البحث الذكي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('conclusions');
                }}
                title="محلل الاستنتاجات: فحص الروابط المنطقية بين النتائج والفرضيات الأساسية واقتراح تعديلات الصياغة الأكاديمية"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'conclusions'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Workflow className="w-3.5 h-3.5" />
                <span>محلل الاستنتاجات</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('recommender');
                }}
                title="محرك التوصية الأكاديمية: اكتشاف مصادر محكّمة من قواعد البيانات لسد فجوات الفصل والاستنتاجات"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'recommender'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <BookMarked className="w-3.5 h-3.5" />
                <span>التوصية الأكاديمية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('assistant_engine');
                }}
                title="محرك مساعد البحث الأكاديمي: فحص الفصول المكتملة واقتراح المصادر المناسبة لسد الفجوات البحثية وربطها بقاعدة بيانات المراجع"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'assistant_engine'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>مساعد البحث الأكاديمي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('plagiarism');
                }}
                title="كاشف الانتحال العلمي: مقارنة محتوى الصفحات بالأبحاث المنشورة وإصدار تقرير نسبة الاقتباس"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'plagiarism'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <FileSearch className="w-3.5 h-3.5" />
                <span>كاشف الانتحال</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('auto_summarizer');
                }}
                title="مساعد التلخيص التلقائي: إنشاء ملخص تنفيذي (Abstract) لكل فصل مع ضمان شمولية الفكرة المركزية والنتائج وضبط الطول"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'auto_summarizer'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>مساعد التلخيص التلقائي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('knowledge_coverage');
                }}
                title="خريطة التغطية المعرفية (D3): عرض بصري لشمولية مراجع كل فصل مقارنة بالمعايير الأكاديمية وتمييز الفجوات البحثية بألوان تنبيهية"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'knowledge_coverage'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>خريطة التغطية المعرفية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('cognitive_map');
                }}
                title="الخريطة المعرفية للشبكة الدلالية (D3): رسم المسافات الدلالية والروابط بين أقسام البحث لكشف التداخلات الموضوعية والروابط المفقودة"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'cognitive_map'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Network className="w-3.5 h-3.5" />
                <span>الخريطة المعرفية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('academic_review');
                }}
                title="محاكي المراجعة الأكاديمية: فحص الفصل قبل التصدير وفق معايير جامعة عين شمس وكشف فجوات الحجج والتوثيق"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'academic_review'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>محاكي المراجعة الأكاديمية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('glossary_extractor');
                }}
                title="مستخرج المصطلحات الأكاديمية: مسح المخطوط وتوليد فهرس مصطلحات مرتب أبجدياً وموثق من مراجع المشروع"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'glossary_extractor'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <BookMarked className="w-3.5 h-3.5" />
                <span>مستخرج المصطلحات</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void flushPendingEdit();
                  setStudioView('quote_verifier');
                }}
                title="وكيل فحص الاقتباسات: مطابقة الاقتباسات المباشرة مع نصوص المصادر وبياناتها المرجعية في المكتبة تلقائياً"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'quote_verifier'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <BookOpenCheck className="w-3.5 h-3.5" />
                <span>
                  فحص الاقتباسات
                  {quoteVerificationReport.conflictsCount > 0 && (
                    <span className="mr-1 text-[#9A3412] font-bold tabular-nums">
                      ({toArabicIndic(quoteVerificationReport.conflictsCount)})
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setStudioView('readiness')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioView === 'readiness'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>الجاهزية الأكاديمية</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setExportModalInitialFormat('docx');
                  setShowDocxExportModal(true);
                }}
                disabled={pages.length === 0 || exportingFormat !== null}
                title="فتح أداة التصدير الأكاديمي بصيغة Word (.docx) مع الحواشي الأصلية وضبط الهوامش والترقيم تلقائياً"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                {exportingFormat === 'docx' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span>Word (.docx)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportModalInitialFormat('pdf');
                  setShowDocxExportModal(true);
                }}
                disabled={pages.length === 0 || exportingFormat !== null}
                title="فتح أداة التصدير الأكاديمي بصيغة PDF (.pdf) مع الحواشي المتزامنة ومعايير التوثيق المعتمدة"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-red-900 bg-[#FBF9F5] border border-red-900/30 rounded-md hover:bg-red-900/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                {exportingFormat === 'pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" />
                )}
                <span>PDF (.pdf)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportModalInitialFormat('latex');
                  setShowDocxExportModal(true);
                }}
                disabled={pages.length === 0 || exportingFormat !== null}
                title="تصدير الصفحات والمشروع بصيغة LaTeX (.tex + .bib) مع تحويل الحواشي لمعايير النشر الأكاديمي الصارم"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-emerald-900 bg-[#FBF9F5] border border-emerald-800/35 rounded-md hover:bg-emerald-900/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                {exportingFormat === 'latex' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileCode2 className="w-3.5 h-3.5" />
                )}
                <span>LaTeX (.tex)</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExportToComputer('pptx')}
                disabled={pages.length === 0 || exportingFormat !== null}
                title="تصدير المخطوط كعرض تقديمي PowerPoint (.pptx) إلى جهاز الكمبيوتر"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded-md hover:bg-[#78350F]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                {exportingFormat === 'pptx' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Presentation className="w-3.5 h-3.5" />
                )}
                <span>PowerPoint (.pptx)</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                disabled={pages.length === 0}
                title="فتح معاينة الطباعة المباشرة A4"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة A4</span>
              </button>

              <button
                type="button"
                onClick={() => void handleEnterFocusMode(false)}
                title="تفعيل وضع التركيز الخالي من التشتت للكتابة الأكاديمية المكثفة"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded-md hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>وضع التركيز</span>
              </button>

              <button
                type="button"
                onClick={() => triggerSearchOrchestratorBridge(studioView as StudioAiToolId, true)}
                title="إرسال سياق الفصل والأداة الحالية إلى وكيل الذكاء الاصطناعي في محرك البحث"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#78350F] rounded-md hover:bg-[#5C280B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>وكيل محرك البحث</span>
              </button>
            </div>
          </div>
        )}
        </div>
      )}

      {exportNotice && (
        <div className="no-print p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            {exportingFormat ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#1E3A8A]" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            )}
            <span>{exportNotice}</span>
          </div>
          {!exportingFormat && (
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer"
            >
              إغلاق
            </button>
          )}
        </div>
      )}

      {!focusMode && activeSearchBridgeContext && (
        <div className="no-print bg-[#F7F4EE] border border-[#1E3A8A]/30 rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[#1E3A8A] font-bold">
              <Bot className="w-4 h-4 shrink-0" />
              <span>سياق بحثي محوّل من وكيل محرك البحث الذكي: «{activeSearchBridgeContext.fromSearchQuery}»</span>
            </div>
            {(activeSearchBridgeContext.synthesisSummary || activeSearchBridgeContext.detectedGaps?.[0]) && (
              <p className="text-stone-700 leading-relaxed line-clamp-2">
                {activeSearchBridgeContext.synthesisSummary ||
                  `الفجوة المستهدفة: ${activeSearchBridgeContext.detectedGaps?.[0]}`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                triggerSearchOrchestratorBridge(
                  activeSearchBridgeContext.targetToolId,
                  false,
                  activeSearchBridgeContext.fromSearchQuery
                )
              }
              className="px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              العودة لوكيل البحث
            </button>
            <button
              type="button"
              onClick={() => setActiveSearchBridgeContext(null)}
              className="px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer whitespace-nowrap"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="no-print p-3 bg-red-50 border border-red-200 rounded-md flex flex-wrap items-center justify-between gap-3 text-sm text-red-800">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {(blockedAuditDraft || stashedBlockedDraft) && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void handleAutoFixBlockedDraft(
                    true,
                    blockedAuditDraft || stashedBlockedDraft || undefined
                  )
                }
                disabled={blockedDraftAutoFixing}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded hover:bg-[#0f3f22] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {blockedDraftAutoFixing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>التصحيح التلقائي لكافة الأخطاء ونشر الصفحة</span>
              </button>
              {!blockedAuditDraft && stashedBlockedDraft && (
                <button
                  type="button"
                  onClick={() => {
                    setBlockedAuditDraft(stashedBlockedDraft);
                    setBlockedDraftText(stashedBlockedDraft.content);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-stone-300 rounded hover:bg-stone-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>فتح نافذة التدقيق</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {!focusMode && activeProject && overusedCitations.length > 0 && (
        <RepeatedCitationAlertPanel
          projectTitle={activeProject.title}
          field={activeProject.field}
          citationStyle={activeProject.citationStyle}
          existingTitles={sources.map((s) => s.title)}
          neededLanguageBias={sourceBalanceBias}
          alerts={overusedCitations}
          nearLimitSources={citationMonitor.nearLimitSources}
          externalTrigger={watchdogTrigger}
          activePageId={activePage?.id}
          onJumpToPage={(pageId, chapterId) => {
            void handleNavigateToPage(pageId, chapterId);
            setStudioView('editor');
          }}
          onReplaceOccurrenceWithLibrarySource={handleReplaceOverusedWithLibrarySource}
          onAddDiscoveredSource={handleAddDiscoveredAlternativeSource}
          onOpenAcademicSearch={() => triggerSearchOrchestratorBridge('inspector_citations', true)}
        />
      )}

      {!focusMode && activeProject && (
        <ConceptOverlapAlertPanel
          projectTitle={activeProject.title}
          field={activeProject.field}
          activeChapter={activeChapter ?? undefined}
          allChapters={chapters}
          livePages={liveMonitoredPages}
          monitorResult={conceptOverlapMonitor}
          externalTrigger={conceptOverlapTrigger}
          onJumpToPage={(pageId, chapterId) => {
            void handleNavigateToPage(pageId, chapterId);
            setStudioView('editor');
          }}
          onApplyNonRepetitiveRewrite={handleApplyNonRepetitiveRewrite}
        />
      )}

      {!focusMode &&
        activeProject &&
        studioView !== 'quote_verifier' &&
        quoteVerificationReport.conflictsCount > 0 &&
        dismissedQuoteAlertCount !== quoteVerificationReport.conflictsCount && (() => {
          const topConflict = quoteVerificationReport.findings.find(
            (f) => f.severity === 'critical' || f.severity === 'warning'
          );
          if (!topConflict) return null;
          return (
            <aside
              role="alert"
              className="no-print bg-[#FFF8F5] border border-[#9A3412]/35 rounded-md p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <BookOpenCheck className="w-5 h-5 text-[#9A3412] shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#9A3412]">
                    <span>
                      تنبيه تلقائي من وكيل فحص الاقتباسات: رصد{' '}
                      <span className="tabular-nums">
                        {toArabicIndic(quoteVerificationReport.conflictsCount)}
                      </span>{' '}
                      تضارب بين الاقتباس المباشر والبيانات المرجعية
                    </span>
                  </div>
                  <p className="text-xs text-stone-700 leading-relaxed truncate">
                    <span className="font-semibold text-[#1C1917]">
                      ص {toArabicIndic(topConflict.pageNumber)} ({topConflict.chapterTitle}):
                    </span>{' '}
                    {topConflict.issueTitleAr} — «{topConflict.quoteText.slice(0, 90)}
                    {topConflict.quoteText.length > 90 ? '...' : ''}»
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void handleNavigateToPage(topConflict.pageId, topConflict.chapterId);
                    setStudioView('editor');
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-stone-700 bg-white border border-stone-300 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors whitespace-nowrap cursor-pointer"
                >
                  معاينة الصفحة
                </button>
                <button
                  type="button"
                  onClick={() => setStudioView('quote_verifier')}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded hover:bg-[#7C2D12] transition-colors whitespace-nowrap cursor-pointer"
                >
                  فتح وكيل فحص الاقتباسات ←
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDismissedQuoteAlertCount(quoteVerificationReport.conflictsCount)
                  }
                  aria-label="إغلاق تنبيه الاقتباسات"
                  className="p-1.5 text-stone-500 hover:text-stone-800 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </aside>
          );
        })()}

      {/* Empty Project State */}
      {!activeProject ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-5 max-w-2xl mx-auto my-8">
          <h2 className="font-academic text-3xl font-bold text-[#1C1917]">
            ابدأ تأليف كتابك العلمي أو أطروحتك الأكاديمية
          </h2>
          <p className="text-sm text-stone-600 leading-relaxed">
            يدعم استوديو مشكاة المعرفة تخطيط وتأليف الكتب العلمية المتخصصة والأطروحات الممتدة إلى ٢٥٠ صفحة فأكثر، مع ربط المراجع الموثقة والحواشي السفلية في أسفل كل صفحة.
          </p>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#1E3A8A] text-white text-sm font-semibold rounded-md hover:bg-[#172554] transition-colors cursor-pointer"
          >
            <BookPlus className="w-4 h-4" />
            <span>إنشاء أول مشروع علمي</span>
          </button>
        </div>
      ) : studioView === 'index' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل فهرس الكتاب العلمي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تحميل فهرس الكتاب العلمي...
              </div>
            }
          >
            <BookIndexView
              project={activeProject}
              chapters={chapters}
              pages={pages}
              sources={sources}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId, chapterId);
                setStudioView('editor');
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'dashboard' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل لوحة المؤشرات التحليلية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تحميل لوحة المؤشرات التحليلية...
              </div>
            }
          >
            <ManuscriptDashboard
              project={activeProject}
              chapters={chapters}
              pages={pages}
              sources={sources}
              chapterVersions={chapterVersions}
              blueprintLoading={blueprintLoading}
              updatingStyle={updatingStyle}
              onUpdateCitationStyle={(style) => void handleChangeProjectCitationStyle(style)}
              onGenerateBlueprint={() => void handleGenerateBlueprint()}
              onOpenConsistencyMonitor={() => setStudioView('consistency')}
              onOpenRecommender={(targetChapterId) => {
                setSelectedChapterId(targetChapterId);
                setStudioView('recommender');
              }}
              onReturnToEditor={() => setStudioView('editor')}
              onJumpToChapter={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              narrativeFlowAiReport={narrativeFlowAiReport}
              onSaveNarrativeFlowAiReport={handleSaveNarrativeFlowAiReport}
              onInsertNarrativeBridgeParagraph={handleInsertNarrativeBridgeParagraph}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'analytics' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة المحلل الإحصائي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة المحلل الإحصائي للمستوى الأكاديمي...
              </div>
            }
          >
            <StatisticalAnalyzerView
              uid={uid}
              project={activeProject}
              pages={orderedPages}
              activePage={activePage}
              displayPageNumById={displayPageNumberById}
              onSelectPage={(pageId) => onSelectPage(pageId)}
              onJumpToEditorPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId, chapterId);
                setStudioView('editor');
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'qualitative_linker' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة أداة الربط النوعي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة أداة ربط الجمل الافتتاحية والمفاهيم بالدراسات النوعية...
              </div>
            }
          >
            <QualitativeConceptLinkerView
              uid={uid}
              project={activeProject}
              chapters={chapters}
              pages={orderedPages}
              sources={sources}
              activePage={activePage}
              displayPageNumById={displayPageNumberById}
              onSelectPage={(pageId) => onSelectPage(pageId)}
              onJumpToEditorPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId, chapterId);
                setStudioView('editor');
              }}
              onGoToSources={onGoToSources}
              onGoToSearch={() => triggerSearchOrchestratorBridge('qualitative_linker', true)}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'consistency' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة مراقب الاتساق المنطقي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تحليل الاتساق المنطقي والمفاهيم الرئيسية عبر فصول البحث...
              </div>
            }
          >
            <LogicalConsistencyMonitorView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              report={logicalConsistencyReport}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onApplyRewrite={handleApplyNonRepetitiveRewrite}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'peer_review' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة هيئة محاكاة مراجعة الأقران">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة هيئة محاكاة مراجعة الأقران والتحكيم العلمي...
              </div>
            }
          >
            <PeerReviewSimulationView
              uid={uid}
              project={activeProject}
              chapters={chapters}
              pages={orderedPages}
              sources={sources}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'history' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل سجل التغييرات">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة سجل التغييرات ومقارنة نسخ الفصل...
              </div>
            }
          >
            <ChapterVersionHistoryView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              versions={chapterVersions}
              displayPageNumById={displayPageNumberById}
              initialChapterId={activeChapter?.id}
              onSaveManualCheckpoint={handleSaveManualCheckpoint}
              onRestoreVersion={handleRestoreChapterVersion}
              onDeleteVersion={async (versionId) => {
                await deleteChapterVersion(activeProject.id, versionId);
              }}
              onJumpToChapterEditor={(chapterId) => {
                const targetPg = orderedPages.find((p) => p.chapterId === chapterId);
                void handleNavigateToPage(targetPg?.id || null, chapterId);
                setStudioView('editor');
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'smart_research' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل مساعد البحث الذكي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة مساعد البحث الذكي وتحليل الفصول المكتملة...
              </div>
            }
          >
            <SmartResearchAssistantView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onUpdateChapterStatus={(chapterId, status) =>
                updateChapterStatus(activeProject.id, chapterId, status)
              }
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'conclusions' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل محلل الاستنتاجات">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة محلل الاستنتاجات وفحص الروابط المنطقية مع الفرضيات...
              </div>
            }
          >
            <ConclusionsAnalyzerView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onApplyRevision={handleApplyConclusionRevision}
              onOpenRecommender={(targetChapterId) => {
                if (targetChapterId) setSelectedChapterId(targetChapterId);
                setStudioView('recommender');
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'recommender' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل محرك التوصية الأكاديمية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة محرك التوصية الأكاديمية والاستعلام من قواعد البيانات المحكّمة...
              </div>
            }
          >
            <AcademicRecommenderView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              activeChapterId={activeChapter?.id || selectedChapterId}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onJumpToConclusionsAnalyzer={() => setStudioView('conclusions')}
              onAddSource={async (srcInput) => {
                const newId = await addSourceToProject(uid, activeProject.id, srcInput);
                setExportNotice(
                  `تمت إضافة المصدر الموصى به «${srcInput.title}» إلى مكتبة مصادر المشروع.`
                );
                return newId;
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'assistant_engine' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل محرك مساعد البحث الأكاديمي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة محرك مساعد البحث الأكاديمي لفحص الفصول المكتملة...
              </div>
            }
          >
            <AcademicAssistantEngineView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              activeChapterId={activeChapter?.id || selectedChapterId}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onAddSource={async (srcInput) => {
                const newId = await addSourceToProject(uid, activeProject.id, srcInput);
                setExportNotice(
                  `تم ربط المصدر «${srcInput.title}» بقاعدة بيانات المراجع للمشروع.`
                );
                return newId;
              }}
              onLinkAndCiteInChapter={handleLinkAndCiteFromAssistant}
              onOpenPortalsHub={onGoToPortals}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'plagiarism' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل كاشف الانتحال العلمي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة كاشف الانتحال العلمي ومقارنة قواعد الأبحاث المنشورة...
              </div>
            }
          >
            <PlagiarismDetectorView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              activePage={activePage}
              activeChapter={activeChapter}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId, chapterId);
                setStudioView('editor');
              }}
              onAddAndCiteSource={handleAddAndCitePlagiarismSource}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'auto_summarizer' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل مساعد التلخيص التلقائي">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة مساعد التلخيص التلقائي للفصول...
              </div>
            }
          >
            <AutoSummarizerView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              activeChapterId={activeChapter?.id || selectedChapterId}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onInsertAbstractIntoChapter={handleInsertChapterAbstractToFirstPage}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'knowledge_coverage' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل خريطة التغطية المعرفية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ رسم خريطة التغطية المعرفية لمراجع الفصول...
              </div>
            }
          >
            <KnowledgeCoverageMapView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onOpenRecommender={(targetChapterId) => {
                setSelectedChapterId(targetChapterId);
                setStudioView('recommender');
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'cognitive_map' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تحميل الخريطة المعرفية للشبكة الدلالية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ رسم الشبكة الدلالية وحساب المسافات المعرفية بين أقسام البحث...
              </div>
            }
          >
            <CognitiveMapView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              displayPageNumById={displayPageNumberById}
              aiEnrichment={cognitiveMapAiEnrichment}
              onSaveAiEnrichment={handleSaveCognitiveMapAiEnrichment}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onInsertBridgeParagraph={handleInsertCognitiveBridgeParagraph}
              onOpenConsistencyMonitor={() => setStudioView('consistency')}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'academic_review' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة محاكي المراجعة الأكاديمية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة محاكي المراجعة الأكاديمية وفحص معايير التوثيق...
              </div>
            }
          >
            <AcademicReviewSimulatorView
              project={activeProject}
              chapters={chapters}
              pages={orderedPages}
              sources={sources}
              initialChapterId={activeChapter?.id}
              displayPageNumById={displayPageNumberById}
              reportsByChapterId={academicReviewReportsByChapter}
              onSaveChapterReport={handleSaveAcademicReviewReport}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onApplyArgumentRevision={handleApplyAcademicReviewArgumentRevision}
              onOpenExportModal={() => {
                setExportModalInitialFormat('docx');
                setShowDocxExportModal(true);
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'glossary_extractor' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة مستخرج المصطلحات الأكاديمية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة مستخرج المصطلحات الأكاديمية وفهرس المفاهيم...
              </div>
            }
          >
            <GlossaryExtractorView
              project={activeProject}
              chapters={chapters}
              pages={orderedPages}
              sources={sources}
              entries={glossaryEntries}
              onUpdateEntries={handleUpdateGlossaryEntries}
              displayPageNumById={displayPageNumberById}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onExportWithGlossary={() => {
                setDefaultIncludeGlossaryOnExport(true);
                setExportModalInitialFormat('docx');
                setShowDocxExportModal(true);
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'quote_verifier' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة وكيل فحص الاقتباسات والمصادر">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ مطابقة الاقتباسات المباشرة في المتن مع سجلات المصادر في المكتبة...
              </div>
            }
          >
            <QuoteVerificationAgentView
              project={activeProject}
              chapters={chapters}
              pages={liveMonitoredPages}
              sources={sources}
              displayPageNumById={displayPageNumberById}
              aiResult={quoteVerificationAiResult}
              onSaveAiResult={handleSaveQuoteVerificationAiResult}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId || null, chapterId);
                setStudioView('editor');
              }}
              onApplyQuoteCorrection={handleApplyQuoteCorrection}
              onSaveQuoteToSourceLibrary={handleSaveQuoteToSourceLibrary}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : studioView === 'readiness' ? (
        <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة بوابة الجاهزية الأكاديمية">
          <Suspense
            fallback={
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center text-sm text-stone-500">
                جارٍ تهيئة بوابة الجاهزية والتحكيم العلمي...
              </div>
            }
          >
            <ReadinessGatekeeperView
              uid={uid}
              project={activeProject}
              chapters={chapters}
              pages={pages}
              sources={sources}
              onJumpToPage={(chapterId, pageId) => {
                void handleNavigateToPage(pageId, chapterId);
                setStudioView('editor');
              }}
              onGoToSources={onGoToSources}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      ) : (
        <div className={focusMode ? 'max-w-3xl mx-auto space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'}>
          {/* Column 1 (RTL Right): Instant Manuscript Search, Chapters & 250-Page Blueprint Rail */}
          {!focusMode && (
            <aside className="no-print lg:col-span-3 bg-white border border-stone-200 rounded-md p-4 space-y-4">
            {/* Instant Full-Manuscript Search & Jump */}
            <div className="space-y-2 pb-3 border-b border-stone-100">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manuscriptQuery}
                  onChange={(e) => setManuscriptQuery(e.target.value)}
                  placeholder="بحث فوري في المتن والحواشي..."
                  aria-label="بحث فوري داخل كامل المخطوط"
                  className="w-full pr-8 pl-7 py-1.5 text-xs bg-[#FBF9F5] border border-stone-200 rounded focus:outline-none focus:border-[#1E3A8A]"
                />
                {manuscriptQuery && (
                  <button
                    type="button"
                    onClick={() => setManuscriptQuery('')}
                    title="مسح البحث"
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {manuscriptQuery.trim() && (
                <div className="bg-[#FBF9F5] border border-stone-200 rounded p-2 space-y-1.5 max-h-[240px] overflow-y-auto">
                  <div className="text-[11px] font-semibold text-[#1E3A8A] flex items-center justify-between">
                    <span>نتائج البحث في المخطوط</span>
                    <span className="tabular-nums">{toArabicIndic(manuscriptSearchResults.length)}</span>
                  </div>
                  {manuscriptSearchResults.length === 0 ? (
                    <p className="text-[11px] text-stone-500 py-2 text-center">
                      لا توجد مطابقة في الصفحات أو الحواشي.
                    </p>
                  ) : (
                    manuscriptSearchResults.map((hit) => (
                      <button
                        key={hit.page.id}
                        type="button"
                        onClick={() => void handleNavigateToPage(hit.page.id, hit.page.chapterId)}
                        className={`w-full text-right p-2 rounded border transition-colors cursor-pointer space-y-0.5 ${
                          activePage?.id === hit.page.id
                            ? 'bg-white border-[#1E3A8A]'
                            : 'bg-white/70 border-stone-200 hover:border-[#1E3A8A]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-stone-800 truncate">{hit.chapterTitle}</span>
                          <span className="font-bold text-[#1E3A8A] tabular-nums shrink-0">
                            ص {toArabicIndic(hit.displayPageNum)}
                          </span>
                        </div>
                        <p className="text-[11px] text-stone-600 line-clamp-2 leading-snug">{hit.snippet}</p>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Live Full-Manuscript Scientific Integrity Index Widget */}
            <SidebarScientificIntegrityWidget
              metrics={scientificIntegrityMetrics}
              onSuggestAlternatives={(canonicalKey) => {
                const keyToTrigger =
                  canonicalKey || overusedCitations[0]?.canonicalKey || '';
                if (keyToTrigger) {
                  setWatchdogTrigger({
                    alertKey: keyToTrigger,
                    autoDiscover: true,
                    seq: Date.now(),
                  });
                } else {
                  triggerSearchOrchestratorBridge('editor', true);
                }
              }}
              onInspectOverlapsAndConsistency={() => {
                if (conceptOverlapMonitor.overlaps.length > 0) {
                  setConceptOverlapTrigger({
                    overlapId: conceptOverlapMonitor.overlaps[0].id,
                    runDeepScan: true,
                    seq: Date.now(),
                  });
                } else {
                  void flushPendingEdit();
                  setStudioView('consistency');
                }
              }}
              onOpenAcademicSearch={() => triggerSearchOrchestratorBridge('editor', true)}
            />

            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h2 className="text-sm font-bold text-stone-900">هيكل الكتاب والفصول</h2>
              <div className="flex items-center gap-2">
                {activeChapter && (
                  <button
                    type="button"
                    onClick={() => {
                      void flushPendingEdit();
                      setStudioView('history');
                    }}
                    className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                    title="استعراض سجل تغييرات الفصل الحالي"
                  >
                    سجل التغييرات
                  </button>
                )}
                <span className="text-xs text-stone-500 tabular-nums">{toArabicIndic(chapters.length)} فصول</span>
              </div>
            </div>

            {chapters.length === 0 ? (
              <div className="space-y-3 text-xs text-stone-600">
                <p className="leading-relaxed">
                  لم يُولّد هيكل الفصول بعد. يمكنك توليد خطة علمية كاملة موزعة على {toArabicIndic(activeProject.targetPages)} صفحة تلقائياً.
                </p>
                <button
                  type="button"
                  onClick={() => void handleGenerateBlueprint()}
                  disabled={blueprintLoading}
                  className="w-full py-2.5 px-3 bg-[#1E3A8A] text-white font-semibold rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {blueprintLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
                  <span>{blueprintLoading ? 'جارٍ تخطيط الفصول...' : `توليد خطة ${toArabicIndic(activeProject.targetPages)} صفحة`}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {chapters.map((ch) => {
                  const chPages = pages.filter((p) => p.chapterId === ch.id);
                  const isActiveCh = activeChapter?.id === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        if (chPages[0]) {
                          void handleNavigateToPage(chPages[0].id, ch.id);
                        } else {
                          setSelectedChapterId(ch.id);
                        }
                      }}
                      className={`w-full text-right p-3 rounded border transition-colors cursor-pointer space-y-1 ${
                        isActiveCh
                          ? 'bg-[#FBF9F5] border-[#1E3A8A]'
                          : 'bg-white border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#1E3A8A] tabular-nums">
                          {toArabicIndic(ch.orderIndex)}.
                        </span>
                        <span className="text-stone-500 tabular-nums">
                          {toArabicIndic(chPages.length)} / {toArabicIndic(ch.targetPages)} ص
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-stone-900 leading-snug">{ch.title}</div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Authoring Controls for Active Chapter */}
            <div className="pt-4 border-t border-stone-200 space-y-3">
              <label htmlFor="author-guidance" className="block text-xs font-semibold text-stone-800">
                توجيه البحث للصفحة التالية
              </label>
              <textarea
                id="author-guidance"
                value={authorGuidance}
                onChange={(e) => setAuthorGuidance(e.target.value)}
                rows={3}
                placeholder="مثال: ناقش المنهج التجريبي مقارنةً بدراسات بنك المعرفة المرفقة..."
                className="w-full p-2.5 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
              />

              <button
                type="button"
                onClick={() => void handleAuthorNextPage()}
                disabled={authoringLoading}
                className="w-full py-2.5 px-3 bg-[#1E3A8A] text-white text-xs font-semibold rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {authoringLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{batchProgress || (authoringLoading ? 'جارٍ التأليف والتوثيق...' : 'تأليف الصفحة التالية موثقةً')}</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleBatchAuthorPages(3)}
                  disabled={authoringLoading}
                  className="py-2 px-2 text-[11px] font-semibold text-[#1E3A8A] border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  تأليف ٣ صفحات متتابعة
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddBlankPage()}
                  disabled={authoringLoading}
                  className="py-2 px-2 text-[11px] font-medium text-stone-700 border border-stone-300 rounded hover:bg-stone-50 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>صفحة يدوية</span>
                </button>
              </div>

              {sources.length === 0 && (
                <div className="p-2.5 rounded bg-[#F7F4EE] border border-stone-200 text-[11px] text-stone-600 space-y-1.5">
                  <p>لا توجد مصادر مرفوعة لهذا المشروع بعد. ارفع ملفاتك أو ابحث لربط الحواشي.</p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => triggerSearchOrchestratorBridge('editor', true)}
                      className="text-[#1E3A8A] font-semibold hover:underline cursor-pointer"
                    >
                      البحث الأكاديمي والوكيل
                    </button>
                    <button type="button" onClick={onGoToSources} className="text-[#1E3A8A] font-semibold hover:underline cursor-pointer">
                      رفع مراجع
                    </button>
                  </div>
                </div>
              )}
            </div>
            </aside>
          )}

          {/* Column 2 (Center): Authentic A4 Academic Page Canvas */}
          <section className={focusMode ? 'space-y-4' : 'lg:col-span-6 space-y-4'}>
            {/* Distraction-Free Focus Mode Minimal Bar */}
            {focusMode && (
              <div className="no-print bg-white/95 border border-stone-200 rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span className="text-xs font-bold text-[#1E3A8A] shrink-0">وضع التركيز</span>
                  {activeChapter && (
                    <>
                      <span className="text-stone-300" aria-hidden="true">|</span>
                      <span className="text-xs font-medium text-stone-700 truncate max-w-[200px]">
                        {activeChapter.title}
                      </span>
                    </>
                  )}
                  <div className="flex items-center gap-1 pr-1">
                    <button
                      type="button"
                      disabled={currentPageIndex <= 0}
                      onClick={() =>
                        currentPageIndex > 0 && void handleNavigateToPage(orderedPages[currentPageIndex - 1].id)
                      }
                      className="p-1 rounded border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-35 cursor-pointer"
                      title="الصفحة السابقة"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-semibold text-stone-800 tabular-nums px-1 whitespace-nowrap">
                      {activePage
                        ? `صفحة ${toArabicIndic(activeDisplayPageNum)} من ${toArabicIndic(Math.max(orderedPages.length, activeProject.targetPages))}`
                        : 'لا توجد صفحات'}
                    </span>
                    <button
                      type="button"
                      disabled={currentPageIndex === -1 || currentPageIndex >= orderedPages.length - 1}
                      onClick={() =>
                        currentPageIndex < orderedPages.length - 1 &&
                        void handleNavigateToPage(orderedPages[currentPageIndex + 1].id)
                      }
                      className="p-1 rounded border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-35 cursor-pointer"
                      title="الصفحة التالية"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-stone-500 tabular-nums whitespace-nowrap">
                    {toArabicIndic(liveActiveWordCount)} كلمة
                  </span>

                  {activePage && (
                    <button
                      type="button"
                      onClick={() => void handleToggleEditMode()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-200 rounded hover:bg-stone-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {editMode === 'preview' ? <Edit3 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{editMode === 'preview' ? 'تحرير' : 'معاينة A4'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleBrowserFullscreen()}
                    title={isFullscreen ? 'إنهاء وضع ملء الشاشة' : 'تفعيل وضع ملء الشاشة الكامل'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    <span>{isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExitFocusMode()}
                    title="إنهاء وضع التركيز والعودة إلى أدوات الاستوديو"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>إنهاء التركيز</span>
                  </button>
                </div>
              </div>
            )}

            {/* Page Toolbar & Integrity Icons */}
            {!focusMode && (
              <div className="no-print bg-white border border-stone-200 rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPageIndex <= 0}
                  onClick={() =>
                    currentPageIndex > 0 && void handleNavigateToPage(orderedPages[currentPageIndex - 1].id)
                  }
                  className="p-1.5 rounded border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-35 cursor-pointer"
                  title="الصفحة السابقة"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold text-stone-800 tabular-nums px-1">
                  {activePage
                    ? `صفحة ${toArabicIndic(activeDisplayPageNum)} من ${toArabicIndic(Math.max(orderedPages.length, activeProject.targetPages))}`
                    : 'لا توجد صفحات بعد'}
                </span>
                <button
                  type="button"
                  disabled={currentPageIndex === -1 || currentPageIndex >= orderedPages.length - 1}
                  onClick={() =>
                    currentPageIndex < orderedPages.length - 1 &&
                    void handleNavigateToPage(orderedPages[currentPageIndex + 1].id)
                  }
                  className="p-1.5 rounded border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-35 cursor-pointer"
                  title="الصفحة التالية"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>

              {/* Dedicated Analysis & Integrity Icons */}
              {activePage && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleAutoCiteFromPortals()}
                    disabled={autoCiteLoading}
                    title="استجلاب وإدراج المراجع والحواشي من المواقع الأكاديمية المدرجة"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {autoCiteLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    <span>{autoCiteLoading ? 'جارٍ التوثيق...' : 'إدراج مراجع من القواعد'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void flushPendingEdit();
                      setInspectorTab('citations');
                    }}
                    title="مسح النص الحالي واقتراح المراجع المفقودة تلقائياً حسب المفاهيم"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                      inspectorTab === 'citations'
                        ? 'bg-[#1E3A8A]/10 border-[#1E3A8A] text-[#1E3A8A]'
                        : 'text-[#1E3A8A] bg-[#FBF9F5] border-[#1E3A8A]/35 hover:bg-[#1E3A8A]/5'
                    }`}
                  >
                    <ScanSearch className="w-3.5 h-3.5" />
                    <span>التوثيق الذكي</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunAudit('citations')}
                    disabled={auditLoading}
                    title="تحليل المصادر والاستشهادات والاقتباس"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors cursor-pointer"
                  >
                    <BookCheck className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    <span>تدقيق الاقتباس</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunLinguisticCorrect()}
                    disabled={linguisticLoading}
                    title="التصحيح اللغوي والإملائي الشامل وفق قواعد اللغة العربية الرصينة"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded hover:bg-[#78350F]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {linguisticLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <SpellCheck2 className="w-3.5 h-3.5 text-[#78350F]" />
                    )}
                    <span>{linguisticLoading ? 'جارٍ التصحيح...' : 'تصحيح لغوي وإملائي'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunLiteraryLinguisticAgent()}
                    disabled={literaryAgentLoading}
                    title="وكيل التدقيق اللغوي والأدبي وتحسين الأساليب الركيكة ومقارنة مصطلحات الفصل"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {literaryAgentLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Feather className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    )}
                    <span>{literaryAgentLoading ? 'جارٍ التدقيق الأدبي...' : 'وكيل التدقيق اللغوي والأدبي'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleExportToComputer('latex', {
                        latexOptions: {
                          exportScope: 'current_page',
                          targetChapterId: activePage?.chapterId,
                          targetPageId: activePage?.id,
                          latexEngine: 'xelatex',
                          citationPackage: 'auto_style',
                          footnoteConversion: 'biblatex_cite',
                          downloadCompanionBib: true,
                        },
                      })
                    }
                    disabled={exportingFormat !== null}
                    title="تصدير هذه الصفحة كملف LaTeX أكاديمي مستقل (.tex + .bib) مع تحويل حواشيها تلقائياً"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 bg-[#FBF9F5] border border-emerald-800/35 rounded hover:bg-emerald-900/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-emerald-900" />
                    <span>تصدير الصفحة LaTeX</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void flushPendingEdit();
                      setStudioView('academic_review');
                    }}
                    title="تشغيل محاكي المراجعة الأكاديمية على الفصل الحالي وفق معايير جامعة عين شمس قبل التصدير"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/35 rounded hover:bg-[#78350F]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Scale className="w-3.5 h-3.5 text-[#78350F]" />
                    <span>مراجعة الفصل قبل التصدير</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunAudit('humanity')}
                    disabled={auditLoading}
                    title="فحص بصمة الذكاء الاصطناعي ومؤشر الأصالة البشرية"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5 text-emerald-800" />
                    <span>الأصالة البشرية</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void flushPendingEdit();
                      setStudioView('analytics');
                    }}
                    title="فتح المحلل الإحصائي التفصيلي للمستوى الأكاديمي لهذه الصفحة"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors cursor-pointer"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>المحلل الإحصائي</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInspectorTab('formatting')}
                    title="ضبط وتطبيق التنسيق التلقائي (الهوامش، البادئة، الخطوط) وفق القالب المختار"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                      inspectorTab === 'formatting'
                        ? 'bg-[#1E3A8A]/10 border-[#1E3A8A] text-[#1E3A8A]'
                        : 'text-[#1E3A8A] bg-[#FBF9F5] border-[#1E3A8A]/35 hover:bg-[#1E3A8A]/5'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>التنسيق التلقائي ({activeFormattingProfile.shortLabel})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setComplianceReviewMode((v) => !v)}
                    title="تفعيل وضع مراجعة التوافق لعرض تنبيهات مرئية بجانب الفقرات وخيارات الإصلاح السريع لأسلوب الاستشهاد"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      complianceReviewMode
                        ? 'bg-[#78350F] text-white border-[#78350F]'
                        : 'text-[#78350F] bg-[#FBF9F5] border-[#78350F]/35 hover:bg-[#78350F]/10'
                    }`}
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    <span>
                      وضع مراجعة التوافق
                      {activePageComplianceReview && activePageComplianceReview.flaggedParagraphsCount > 0
                        ? ` (${toArabicIndic(activePageComplianceReview.flaggedParagraphsCount)})`
                        : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void flushPendingEdit();
                      setStudioView('plagiarism');
                    }}
                    title="فحص الانتحال العلمي وإصدار تقرير نسبة الاقتباس مقارنة بالأبحاث المنشورة"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSearch className="w-3.5 h-3.5" />
                    <span>كاشف الانتحال</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInspectorTab('assistant')}
                    title="إعادة صياغة الفقرات وتعزيز الأسلوب الأكاديمي وفحص التكرار"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                      inspectorTab === 'assistant'
                        ? 'bg-[#1E3A8A]/10 border-[#1E3A8A] text-[#1E3A8A] font-semibold'
                        : 'text-stone-700 bg-[#FBF9F5] border-stone-200 hover:border-[#1E3A8A] hover:text-[#1E3A8A]'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    <span>مساعد الكتابة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleEditMode()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 border border-stone-200 rounded hover:bg-stone-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {editMode === 'preview' ? <Edit3 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{editMode === 'preview' ? 'تحرير' : 'معاينة A4'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleEnterFocusMode(true)}
                    title="الدخول في وضع التركيز وملء الشاشة للكتابة المكثفة الخالية من التشتت"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded hover:bg-[#1E3A8A]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>وضع التركيز</span>
                  </button>
                </div>
              )}
              </div>
            )}

            {/* A4 Paper Surface */}
            {!activePage ? (
              <div className="bg-white border border-stone-200 rounded-md p-14 text-center space-y-4 min-h-[560px] flex flex-col items-center justify-center">
                <p className="font-academic text-2xl font-bold text-[#1C1917]">{activeProject.title}</p>
                <p className="text-sm text-stone-500 max-w-md leading-relaxed">
                  اضغط على «توليد خطة {toArabicIndic(activeProject.targetPages)} صفحة» في اللوحة الجانبية أو ابدأ مباشرة بتأليف الصفحة الأولى الموثقة بالمراجع.
                </p>
              </div>
            ) : (
              <article
                className={`bg-white border border-stone-200 rounded-md ${canvasClasses.paperPaddingClass} min-h-[880px] flex flex-col justify-between shadow-xs transition-all`}
              >
                <div className="space-y-6">
                  {/* Live Template Formatting Spec Ribbon (Screen-only guide) */}
                  <div className="no-print flex flex-wrap items-center justify-between gap-2 text-[10px] text-stone-500 bg-[#FBF9F5] border border-stone-200/80 rounded px-2.5 py-1">
                    <span className="font-semibold text-[#1E3A8A]">
                      قالب {activeFormattingProfile.shortLabel}
                    </span>
                    <span className="tabular-nums">
                      الهوامش: {toArabicIndic(activeFormattingProfile.marginTopCm)} /{' '}
                      {toArabicIndic(activeFormattingProfile.marginRightCm)} /{' '}
                      {toArabicIndic(activeFormattingProfile.marginBottomCm)} /{' '}
                      {toArabicIndic(activeFormattingProfile.marginLeftCm)} سم
                    </span>
                    <span className="tabular-nums">
                      البادئة: {toArabicIndic(activeFormattingProfile.firstLineIndentCm)} سم · التباعد:{' '}
                      {toArabicIndic(activeFormattingProfile.lineSpacing)} · {activeFormattingProfile.fontFamily} (
                      {toArabicIndic(activeFormattingProfile.fontSizePt)} pt)
                    </span>
                  </div>

                  {/* Running Header */}
                  <div className="flex items-center justify-between text-xs text-stone-400 border-b border-stone-200 pb-2">
                    <span className="truncate max-w-[60%]">
                      {activeFormattingProfile.runningHeadFormat === 'mla_author_page'
                        ? activeProject.authorName
                        : activeProject.title}
                    </span>
                    <span className="truncate max-w-[38%] tabular-nums">
                      {activeFormattingProfile.runningHeadFormat === 'mla_author_page' ||
                      activeFormattingProfile.runningHeadFormat === 'apa_title_page'
                        ? `ص ${toArabicIndic(activeDisplayPageNum)}`
                        : activeChapter?.title || ''}
                    </span>
                  </div>

                  {complianceReviewMode && activePageComplianceReview && (
                    <div
                      className={`no-print flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded border text-xs ${
                        activePageComplianceReview.isFullyCompliant
                          ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                          : 'bg-amber-50/80 border-amber-300 text-amber-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {activePageComplianceReview.isFullyCompliant ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-[#78350F] shrink-0" />
                        )}
                        <span className="font-bold">
                          وضع مراجعة التوافق ({activeFormattingProfile.shortLabel}):
                        </span>
                        <span className="tabular-nums">
                          {activePageComplianceReview.isFullyCompliant
                            ? `جميع فقرات الصفحة (${toArabicIndic(activePageComplianceReview.totalParagraphsEvaluated)}) متوافقة مع معايير التوثيق المعتمدة.`
                            : `رُصدت تنبيهات في ${toArabicIndic(activePageComplianceReview.flaggedParagraphsCount)} من أصل ${toArabicIndic(activePageComplianceReview.totalParagraphsEvaluated)} فقرة (${toArabicIndic(activePageComplianceReview.criticalCount)} حرج · ${toArabicIndic(activePageComplianceReview.warningCount)} تحذير).`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!activePageComplianceReview.isFullyCompliant && (
                          <button
                            type="button"
                            onClick={() => void handleAutoFixAllPageCompliance()}
                            disabled={applyingComplianceFixId !== null}
                            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {applyingComplianceFixId === '__ALL_PAGE__' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Wand2 className="w-3.5 h-3.5" />
                            )}
                            <span>إصلاح تلقائي لكافة تنبيهات الصفحة</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setComplianceReviewMode(false)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded hover:bg-stone-50 whitespace-nowrap cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>إغلاق المراجعة</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {editMode === 'edit' ? (
                    <div className="space-y-4">
                      <div className="no-print flex items-center justify-between gap-2 text-[11px] bg-[#FBF9F5] border border-stone-200 rounded px-3 py-1.5">
                        <span className="text-stone-600">
                          {editSaveStatus === 'saving'
                            ? 'جارٍ المزامنة السحابية...'
                            : editSaveStatus === 'pending'
                              ? 'تعديلات قيد الحفظ التلقائي...'
                              : editSaveStatus === 'saved'
                                ? 'تم الحفظ التلقائي في السحابة ✓'
                                : 'المحرر السريع نشط (حفظ تلقائي مؤجل لمنع بطء الكتابة)'}
                        </span>
                        {draftDirty && (
                          <button
                            type="button"
                            onClick={() => void flushPendingEdit()}
                            className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                          >
                            <Save className="w-3 h-3" />
                            <span>حفظ الآن</span>
                          </button>
                        )}
                      </div>
                      {complianceReviewMode &&
                        activePageComplianceReview &&
                        !activePageComplianceReview.isFullyCompliant && (
                          <div className="no-print bg-[#FBF9F5] border border-amber-300 rounded p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-[#78350F]">
                                تنبيهات الفقرات النشطة في المسودة (تتحدث تلقائياً أثناء التحرير):
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleToggleEditMode()}
                                className="text-[11px] font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap cursor-pointer"
                              >
                                عرض التنبيهات بجانب كل فقرة (معاينة A4)
                              </button>
                            </div>
                            <div className="space-y-2 max-h-52 overflow-y-auto pl-1">
                              {Object.entries(activePageComplianceReview.alertsByParagraphIndex).flatMap(
                                ([idxKey, alerts]) =>
                                  alerts.map((alert) => (
                                    <div
                                      key={alert.id}
                                      className={`p-2.5 rounded border text-xs space-y-1.5 ${
                                        alert.severity === 'critical'
                                          ? 'bg-red-50/70 border-red-300'
                                          : 'bg-amber-50/70 border-amber-300'
                                      }`}
                                    >
                                      <div className="font-bold text-[#1C1917]">
                                        الفقرة {toArabicIndic(Number(idxKey) + 1)}: {alert.titleAr}
                                      </div>
                                      <p className="text-[11px] text-stone-700 leading-relaxed">
                                        {alert.descriptionAr}
                                      </p>
                                      {alert.quickFixes.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                          {alert.quickFixes.map((fix) => (
                                            <button
                                              key={fix.id}
                                              type="button"
                                              onClick={() =>
                                                void handleApplyComplianceQuickFix(
                                                  Number(idxKey),
                                                  fix
                                                )
                                              }
                                              disabled={applyingComplianceFixId !== null}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] whitespace-nowrap cursor-pointer disabled:opacity-50"
                                            >
                                              {applyingComplianceFixId === fix.id ? (
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                              ) : (
                                                <Wand2 className="w-3 h-3" />
                                              )}
                                              <span>{fix.label}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))
                              )}
                            </div>
                          </div>
                        )}
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => {
                          setDraftTitle(e.target.value);
                          setDraftDirty(true);
                          setEditSaveStatus('pending');
                        }}
                        className={`w-full ${canvasClasses.fontClass} ${canvasClasses.headingSizeClass} ${canvasClasses.headingAlignClass} font-bold text-[#1E3A8A] border-b border-stone-200 pb-2 focus:outline-none`}
                        placeholder="عنوان المبحث..."
                      />
                      <textarea
                        value={draftContent}
                        onChange={(e) => {
                          setDraftContent(e.target.value);
                          setDraftDirty(true);
                          setEditSaveStatus('pending');
                        }}
                        rows={focusMode ? 28 : 22}
                        className={`w-full ${canvasClasses.fontClass} ${canvasClasses.bodyTextSizeClass} ${canvasClasses.bodyLineHeightClass} ${canvasClasses.bodyAlignClass} text-[#1C1917] bg-[#FBF9F5]/40 p-3 rounded border border-stone-200 focus:outline-none focus:border-[#1E3A8A] ${
                          focusMode ? 'min-h-[60vh]' : ''
                        }`}
                      />
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {activePage.sectionTitle && (
                        <h2
                          className={`${canvasClasses.fontClass} ${canvasClasses.headingSizeClass} ${canvasClasses.headingAlignClass} font-bold text-[#1E3A8A]`}
                        >
                          {activePage.sectionTitle}
                        </h2>
                      )}
                      <div
                        className={`${canvasClasses.fontClass} ${canvasClasses.bodyTextSizeClass} ${canvasClasses.bodyLineHeightClass} ${canvasClasses.bodyAlignClass} text-[#1C1917] space-y-3`}
                      >
                        {parseManuscriptParagraphs(activePage.content).map((block, idx) => {
                          if (block.isSubheading) {
                            return (
                              <h3
                                key={idx}
                                className="font-bold text-[#1E3A8A] text-lg pt-2 pb-0.5 text-right"
                              >
                                {block.text}
                              </h3>
                            );
                          }

                          const paragraphAlerts =
                            complianceReviewMode && activePageComplianceReview
                              ? activePageComplianceReview.alertsByParagraphIndex[idx] || []
                              : [];
                          const hasCriticalAlert = paragraphAlerts.some(
                            (a) => a.severity === 'critical'
                          );
                          const isSelected =
                            inspectorTab === 'assistant' && selectedParagraphIndex === idx;

                          const paragraphContentEl = block.isBlockquote ? (
                            <blockquote
                              key={idx}
                              className={`${canvasClasses.blockquoteIndentClass} border-r-2 border-stone-300 pr-4 py-1 text-stone-800 leading-relaxed text-[15.5px] bg-[#FBF9F5]/60 rounded-l`}
                            >
                              {block.text}
                            </blockquote>
                          ) : (
                            <p
                              key={idx}
                              onClick={() => {
                                setSelectedParagraphIndex(idx);
                                setInspectorTab('assistant');
                              }}
                              title="انقر لتحميل هذه الفقرة في مساعد الكتابة"
                              className={`${canvasClasses.firstLineIndentClass} rounded transition-colors cursor-pointer print:bg-transparent print:border-0 print:px-0 ${
                                complianceReviewMode && paragraphAlerts.length > 0
                                  ? hasCriticalAlert
                                    ? 'bg-red-50/40 border border-red-200 px-3 py-2'
                                    : 'bg-amber-50/45 border border-amber-200 px-3 py-2'
                                  : isSelected
                                    ? 'bg-[#1E3A8A]/[0.04] border-r-2 border-[#1E3A8A] pr-3 pl-1.5 py-1'
                                    : 'hover:bg-[#FBF9F5] px-1.5 -mx-1.5'
                              }`}
                            >
                              {block.text}
                            </p>
                          );

                          if (!complianceReviewMode) {
                            return paragraphContentEl;
                          }

                          return (
                            <div
                              key={idx}
                              className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start"
                            >
                              <div className="xl:col-span-7">{paragraphContentEl}</div>
                              <div className="no-print xl:col-span-5 space-y-2 font-sans text-right">
                                {paragraphAlerts.length === 0 ? (
                                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-emerald-200 bg-emerald-50/40 text-[11px] text-[#14532D]">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>فقرة متوافقة مع معايير التوثيق</span>
                                  </div>
                                ) : (
                                  paragraphAlerts.map((alert) => (
                                    <div
                                      key={alert.id}
                                      className={`p-3 rounded border space-y-2 ${
                                        alert.severity === 'critical'
                                          ? 'bg-red-50/75 border-red-300 text-red-950'
                                          : 'bg-amber-50/75 border-amber-300 text-amber-950'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2">
                                        {alert.severity === 'critical' ? (
                                          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                                        ) : (
                                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                        )}
                                        <div className="space-y-1 flex-1 min-w-0">
                                          <div className="text-xs font-bold leading-snug">
                                            {alert.titleAr}
                                          </div>
                                          <p className="text-[11px] leading-relaxed text-stone-700">
                                            {alert.descriptionAr}
                                          </p>
                                          {alert.offendingExcerpt && (
                                            <div className="text-[10px] text-stone-600 bg-white/80 border border-stone-200 rounded px-2 py-1 truncate">
                                              {alert.offendingExcerpt}
                                            </div>
                                          )}
                                        </div>
                                      </div>

                                      {alert.quickFixes.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                          {alert.quickFixes.map((fix) => (
                                            <button
                                              key={fix.id}
                                              type="button"
                                              onClick={() =>
                                                void handleApplyComplianceQuickFix(idx, fix)
                                              }
                                              disabled={applyingComplianceFixId !== null}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                              {applyingComplianceFixId === fix.id ? (
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                              ) : (
                                                <Wand2 className="w-3 h-3" />
                                              )}
                                              <span>{fix.label}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Per-Page Bottom Footnotes Zone & Academic Compliance Bar */}
                <footer className="mt-10 pt-4 space-y-4">
                  {activePageCompliance && (
                    <div
                      className={`no-print flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded border text-[11px] ${
                        activePageCompliance.footnoteCount === 0
                          ? 'bg-[#FBF9F5] border-stone-200 text-stone-600'
                          : activePageCompliance.isCompliant
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-amber-50 border-amber-300 text-amber-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {activePageCompliance.footnoteCount > 0 && activePageCompliance.isCompliant ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        ) : activePageCompliance.footnoteCount > 0 ? (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        ) : (
                          <BookCheck className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        )}
                        <span className="font-semibold tabular-nums">
                          {activePageCompliance.footnoteCount === 0
                            ? `لم تُضف مراجع بعد (الحد الأقصى ${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع حصرية للصفحة)`
                            : activePageCompliance.isCompliant
                              ? `صفحة متوافقة: ${toArabicIndic(activePageCompliance.footnoteCount)} / ${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع · حصرية دون مشاركة · تنسيق ${activeFormattingProfile.shortLabel}`
                              : [
                                  activePageCompliance.exceedsMax
                                    ? `تجاوز الحد (${toArabicIndic(activePageCompliance.footnoteCount)} / ${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع)`
                                    : '',
                                  activePageCompliance.sharedWithOtherPages.length > 0
                                    ? `مشاركة مرجع مع صفحات أخرى (${toArabicIndic(activePageCompliance.sharedWithOtherPages.length)})`
                                    : '',
                                  activePageCompliance.duplicateWithinPage ? 'تكرار مرجع داخل الصفحة' : '',
                                  activePageCompliance.needsCanonicalFormat
                                    ? `يحتاج توحيد تنسيق ${activeFormattingProfile.shortLabel}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                        </span>
                      </div>

                      {!activePageCompliance.isCompliant && activePageCompliance.footnoteCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleNormalizeActivePageCompliance()}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer"
                        >
                          توافق وضبط الصفحة تلقائياً
                        </button>
                      )}
                    </div>
                  )}

                  {activePage.footnotes && activePage.footnotes.length > 0 && (
                    <div className="space-y-2">
                      <div className="w-36 border-t border-stone-800 mb-2" />
                      <div className="space-y-1.5">
                        {activePage.footnotes.map((fn, idx) => {
                          const sharedConflict = activePageCompliance?.sharedWithOtherPages.find(
                            (c) => c.fnIndex === idx
                          );
                          const exceedsRowCap = idx >= MAX_REFERENCES_PER_PAGE;
                          return (
                            <div
                              key={idx}
                              className={`${canvasClasses.fontClass} ${canvasClasses.footnoteSizeClass} text-stone-700 leading-relaxed flex items-start justify-between gap-2 ${
                                sharedConflict || exceedsRowCap ? 'bg-amber-50/70 px-2 py-1 rounded border border-amber-200' : ''
                              }`}
                            >
                              <div className="space-y-0.5">
                                <p className={canvasClasses.bodyAlignClass}>
                                  <span className="font-bold text-[#1E3A8A] ml-1.5">{fn.marker}</span>
                                  <span>{fn.text}</span>
                                </p>
                                {(sharedConflict || exceedsRowCap) && (
                                  <p className="no-print text-[10px] font-semibold text-amber-800">
                                    {exceedsRowCap
                                      ? `يتجاوز حد الصفحة (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع كحد أقصى)`
                                      : `مرجع مشترك مع الصفحة ص ${sharedConflict!.otherPageNumbers.map((n) => toArabicIndic(n)).join('، ')}`}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleRemoveFootnote(idx)}
                                title="حذف الحاشية"
                                className="no-print text-stone-300 hover:text-red-700 shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs text-stone-400">
                    <button
                      type="button"
                      onClick={() => void deletePage(activeProject.id, activePage.id)}
                      className="no-print text-stone-400 hover:text-red-700 cursor-pointer"
                    >
                      حذف الصفحة
                    </button>
                    <span className={`${canvasClasses.fontClass} text-sm text-stone-600 tabular-nums`}>
                      — {toArabicIndic(activeDisplayPageNum)} —
                    </span>
                    <span className="tabular-nums">{toArabicIndic(activePage.wordCount || 0)} كلمة</span>
                  </div>
                </footer>
              </article>
            )}
          </section>

          {/* Column 3 (RTL Left): Writing Assistant, Citations, Auto-Formatting & Audit Inspector */}
          {!focusMode && (
            <aside className="no-print lg:col-span-3 space-y-4">
            {/* Segmented Inspector Switcher */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#EBE6DF]/70 rounded-md">
              <button
                type="button"
                onClick={() => setInspectorTab('assistant')}
                className={`py-1.5 px-1 text-[10.5px] font-medium rounded transition-colors cursor-pointer truncate ${
                  inspectorTab === 'assistant'
                    ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                مساعد الكتابة
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('citations')}
                className={`py-1.5 px-1 text-[10.5px] font-medium rounded transition-colors cursor-pointer truncate ${
                  inspectorTab === 'citations'
                    ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                المراجع
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('formatting')}
                className={`py-1.5 px-1 text-[10.5px] font-medium rounded transition-colors cursor-pointer truncate ${
                  inspectorTab === 'formatting'
                    ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                التنسيق
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('audit')}
                className={`py-1.5 px-1 text-[10.5px] font-medium rounded transition-colors cursor-pointer truncate ${
                  inspectorTab === 'audit'
                    ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                التدقيق
              </button>
            </div>

            {inspectorTab === 'formatting' && (
              <AutoFormatPanel
                project={activeProject}
                pagesCount={orderedPages.length}
                hasActivePage={Boolean(activePage)}
                chapters={chapters}
                pages={orderedPages}
                sources={sources}
                onChangeStyleAndPreset={handleChangeProjectCitationStyle}
                onSaveCustomConfig={handleSaveCustomFormatting}
                onAutoFormatCurrentPage={handleAutoFormatCurrentPage}
                onAutoFormatAllPages={handleAutoFormatAllPages}
                formattingLoading={autoFormatLoading || updatingStyle}
                batchFormatProgress={batchFormatProgress}
                lastFormatResult={lastFormatResult}
                onOpenDocxExporter={() => {
                  setExportModalInitialFormat('docx');
                  setShowDocxExportModal(true);
                }}
                onOpenLatexExporter={() => {
                  setExportModalInitialFormat('latex');
                  setShowDocxExportModal(true);
                }}
                onOpenPptxExporter={() => void handleExportToComputer('pptx')}
              />
            )}

            {inspectorTab === 'assistant' && activePage && (
              <div className="space-y-4">
                <div className="bg-white border border-stone-200 rounded-md p-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#1C1917]">مراقب تسلسل الفصول والمفاهيم</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        conceptOverlapMonitor.precedingChaptersCount === 0
                          ? 'text-stone-500'
                          : conceptOverlapMonitor.overlaps.length > 0
                            ? 'text-[#78350F]'
                            : 'text-emerald-800'
                      }`}
                    >
                      {conceptOverlapMonitor.precedingChaptersCount === 0
                        ? 'الفصل الافتتاحي'
                        : conceptOverlapMonitor.overlaps.length > 0
                          ? `${toArabicIndic(conceptOverlapMonitor.overlaps.length)} تداخل · ${toArabicIndic(conceptOverlapMonitor.logicalContinuityScore)}٪`
                          : `تسلسل سليم · ١٠٠٪`}
                    </span>
                  </div>
                  <p className="text-stone-500 leading-relaxed">
                    {conceptOverlapMonitor.precedingChaptersCount === 0
                      ? 'سيبدأ الرصد التلقائي للتداخل المفاهيمي عند الانتقال إلى الفصل الثاني وما بعده.'
                      : `يقارن الفصل الحالي بـ ${toArabicIndic(conceptOverlapMonitor.precedingChaptersCount)} فصول سابقة في الوقت الفعلي لمنع تكرار الأفكار.`}
                  </p>
                  {conceptOverlapMonitor.precedingChaptersCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setConceptOverlapTrigger({
                          runDeepScan: true,
                          seq: Date.now(),
                        });
                      }}
                      className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      {conceptOverlapMonitor.overlaps.length > 0
                        ? 'معالجة التداخل المفاهيمي واقتراح انتقال ←'
                        : 'تشغيل فحص دلالي عميق لتسلسل الفصول ←'}
                    </button>
                  )}
                </div>

                <WritingAssistantPanel
                  projectTitle={activeProject.title}
                  field={activeProject.field}
                  pageContent={activePage.content}
                  sources={sources}
                  ownerApprovedUnverifiedIds={ownerApprovedUnverifiedIds}
                  onToggleOwnerUnverifiedApproval={handleToggleOwnerUnverifiedApproval}
                  selectedParagraphIndex={selectedParagraphIndex}
                  onSelectParagraphIndex={setSelectedParagraphIndex}
                  externalDraftText={externalDraftForAssistant}
                  onClearExternalDraftText={() => setExternalDraftForAssistant(null)}
                  onApplyPageContent={async (updatedContent, aiModifiedSegment) => {
                    await ensurePreAiBaselineSnapshot(
                      activePage.chapterId,
                      `قبل صياغة مساعد الكتابة · ص ${toArabicIndic(activeDisplayPageNum)}`
                    );
                    await handleSaveManualEdit(
                      updatedContent,
                      activePage.sectionTitle || '',
                      activePage.footnotes
                    );
                    await recordChapterVersionSnapshot({
                      chapterId: activePage.chapterId,
                      label: `إعادة صياغة بمساعد الكتابة · ص ${toArabicIndic(activeDisplayPageNum)}`,
                      editOrigin: 'ai_rephrase',
                      isAiEdit: true,
                      aiFeatureName: 'مساعد الكتابة الأكاديمي',
                      targetPageId: activePage.id,
                      targetPageNumber: activePage.pageNumber,
                      aiModifiedSegments: aiModifiedSegment ? [aiModifiedSegment] : [],
                      overridePageState: {
                        pageId: activePage.id,
                        content: updatedContent,
                      },
                    });
                  }}
                />
              </div>
            )}

            {inspectorTab === 'assistant' && !activePage && (
              <div className="bg-white border border-stone-200 rounded-md p-4 text-xs text-stone-500 leading-relaxed">
                أنشئ أو اختر صفحة من المخطوط لتفعيل أدوات مساعد الكتابة لإعادة صياغة الفقرات وفحص التكرار.
              </div>
            )}

            {/* Smart Citation Scanner, Auto-Cite & Quick Footnote Linker */}
            {inspectorTab === 'citations' && activePage && (
              <>
                <LazyViewErrorBoundary fallbackLabel="تعذر تهيئة أداة التوثيق الذكي">
                  <Suspense
                    fallback={
                      <div className="bg-white border border-stone-200 rounded-md p-4 text-xs text-stone-500 text-center">
                        جارٍ تهيئة أداة التوثيق الذكي...
                      </div>
                    }
                  >
                    <SmartCitationPanel
                      uid={uid}
                      project={activeProject}
                      activePage={activePage}
                      orderedPages={orderedPages}
                      sources={sources}
                      citationUsages={citationUsages}
                      selectedPortalIds={selectedPortalsForCite}
                      onTogglePortal={togglePortalForCite}
                      onJumpToPage={(pageId, chapterId) => {
                        void handleNavigateToPage(pageId, chapterId);
                      }}
                    />
                  </Suspense>
                </LazyViewErrorBoundary>

                <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Globe className="w-4 h-4 text-[#1E3A8A]" />
                      <h3 className="text-xs font-bold text-stone-900">
                        استجلاب مراجع وحواشٍ من المواقع المدرجة
                      </h3>
                    </div>
                    <span className="text-[10px] font-semibold text-[#78350F] tabular-nums">
                      {toArabicIndic(activePage.footnotes?.length || 0)} / {toArabicIndic(MAX_REFERENCES_PER_PAGE)}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500 leading-relaxed">
                    استخلاص مصادر موثقة (٦٠٪ عربية متنوعة / ٤٠٪ أجنبية) بحد أقصى ٣ مراجع للصفحة ودون مشاركة مع الصفحات الأخرى:
                  </p>

                  <button
                    type="button"
                    onClick={() => setEgyptianProfessorsOnly((v) => !v)}
                    className={`w-full px-2.5 py-1.5 text-[11px] font-medium rounded border text-right transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      egyptianProfessorsOnly
                        ? 'bg-[#1E3A8A] border-[#1E3A8A] text-white font-semibold'
                        : 'bg-[#FBF9F5] border-stone-300 text-stone-700 hover:border-[#1E3A8A]'
                    }`}
                  >
                    <span>مرشح: أساتذة مصريون متخصصون</span>
                    <span className="text-[10px]">{egyptianProfessorsOnly ? 'مُفعّل' : 'الكل'}</span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    {TRUSTED_PORTALS_FOR_CITE.map((portal) => {
                      const active = selectedPortalsForCite.includes(portal.id);
                      return (
                        <button
                          key={portal.id}
                          type="button"
                          onClick={() => togglePortalForCite(portal.id)}
                          className={`px-2 py-1.5 text-[11px] font-medium rounded border text-right truncate transition-colors cursor-pointer ${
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
                    onClick={() => void handleAutoCiteFromPortals()}
                    disabled={autoCiteLoading || (activePage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE}
                    className="w-full py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {autoCiteLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    <span>
                      {autoCiteLoading
                        ? 'جارٍ البحث وتوثيق الحواشي...'
                        : (activePage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE
                          ? 'اكتمل حد الصفحة (٣/٣ مراجع)'
                          : 'توثيق الصفحة وإدراج الحواشي'}
                    </span>
                  </button>

                  {autoCiteNotice && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-[11px] text-emerald-800 leading-relaxed">
                      {autoCiteNotice}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => triggerSearchOrchestratorBridge('inspector_citations', true)}
                    className="w-full py-1.5 text-[11px] font-semibold text-[#78350F] border border-[#78350F]/35 rounded hover:bg-[#78350F]/5 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>تشغيل وكيل محرك البحث لهذه الصفحة</span>
                  </button>
                </div>

                <div className="bg-white border border-stone-200 rounded-md p-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#1C1917]">المراقب الفوري لتكرار الاقتباس</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        overusedCitations.length > 0
                          ? 'text-red-700'
                          : citationMonitor.nearLimitSources.length > 0
                            ? 'text-[#78350F]'
                            : 'text-emerald-800'
                      }`}
                    >
                      {overusedCitations.length > 0
                        ? `${toArabicIndic(overusedCitations.length)} متجاوز (> ٣)`
                        : citationMonitor.nearLimitSources.length > 0
                          ? `${toArabicIndic(citationMonitor.nearLimitSources.length)} عند الحد (٣/٣)`
                          : 'نشط · سليم'}
                    </span>
                  </div>
                  <p className="text-stone-500 leading-relaxed tabular-nums">
                    يراقب {toArabicIndic(citationMonitor.totalCitationsAnalyzed)} اقتباساً عبر {toArabicIndic(citationMonitor.totalUniqueReferencesUsed)} مرجعاً، وينبّه فورياً عند تجاوز ٣ اقتباسات لنفس المرجع.
                  </p>
                  {overusedCitations.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setWatchdogTrigger({
                          alertKey: overusedCitations[0].canonicalKey,
                          autoDiscover: true,
                          seq: Date.now(),
                        });
                      }}
                      className="text-[11px] font-semibold text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      فتح لوحة البدائل وجلب مصادر متنوعة ←
                    </button>
                  )}
                </div>

                <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-stone-900">إدراج حاشية من خزانة المشروع</h3>
                    <span className="text-[10px] text-stone-500">حد الصفحة ٣ مراجع · مرجع حصري لكل صفحة</span>
                  </div>
                  <select
                    value={selectedSourceToCite}
                    onChange={(e) => setSelectedSourceToCite(e.target.value)}
                    disabled={(activePage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE}
                    className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] disabled:opacity-60"
                    aria-label="اختر مرجعاً"
                  >
                    <option value="">
                      {(activePage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE
                        ? 'بلغت الصفحة الحد الأقصى (٣ مراجع)...'
                        : 'اختر مرجعاً غير مستخدم من خزانة المشروع...'}
                    </option>
                    {sources.map((s) => {
                      const locs = sourcePageLocations.get(s.id) || [];
                      const exhausted = locs.length >= MAX_CITATIONS_PER_SOURCE;
                      const locationSuffix =
                        locs.length > 0
                          ? ` [مستخدم في ص ${toArabicIndic(locs[0].pageNumber)}]`
                          : ' [متاح]';
                      return (
                        <option key={s.id} value={s.id} disabled={exhausted}>
                          {`${s.authors} — ${s.title}${locationSuffix}`}
                        </option>
                      );
                    })}
                  </select>
                  <input
                    type="text"
                    value={customFootnotePageRef}
                    onChange={(e) => setCustomFootnotePageRef(e.target.value)}
                    placeholder="رقم الصفحة في المصدر (مثال: ٤٢)"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleInsertSelectedSourceFootnote()}
                    disabled={!selectedSourceToCite || (activePage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE}
                    className="w-full py-2 text-xs font-semibold text-[#1E3A8A] border border-[#1E3A8A] rounded hover:bg-[#1E3A8A] hover:text-white transition-colors cursor-pointer disabled:opacity-45"
                  >
                    ترقيم وإدراج الحاشية أسفل الصفحة
                  </button>
                </div>
              </>
            )}

            {/* Audit Inspector, Literary/Terminology Agent & Classical Arabic Linguistic Corrector */}
            {inspectorTab === 'audit' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#EBE6DF]/70 rounded-md">
                  <button
                    type="button"
                    onClick={() => setAuditSubTab('literary_agent')}
                    className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer truncate ${
                      auditSubTab === 'literary_agent'
                        ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    وكيل التدقيق الأدبي والمصطلحات
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditSubTab('orthography_integrity')}
                    className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer truncate ${
                      auditSubTab === 'orthography_integrity'
                        ? 'bg-white text-[#78350F] font-semibold shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    التصحيح الإملائي والنزاهة
                  </button>
                </div>

                {auditSubTab === 'literary_agent' && (
                  <LiteraryLinguisticAgentPanel
                    project={activeProject}
                    activeChapter={activeChapter}
                    activePage={activePage}
                    chapterPagesCount={
                      activePage
                        ? orderedPages.filter((p) => p.chapterId === activePage.chapterId).length
                        : 0
                    }
                    result={literaryAgentResult}
                    loading={literaryAgentLoading}
                    applying={applyingLiteraryEdit}
                    intensity={literaryEditingIntensity}
                    onChangeIntensity={setLiteraryEditingIntensity}
                    onRunAgent={handleRunLiteraryLinguisticAgent}
                    onApplySingleProposal={handleApplyWeakStyleProposal}
                    onApplyFullPolished={handleApplyPolishedFullPage}
                    onUnifyTermInPage={(item) => handleUnifyTerminology(item, 'page')}
                    onUnifyTermInChapter={(item) => handleUnifyTerminology(item, 'chapter')}
                  />
                )}

                {auditSubTab === 'orthography_integrity' && (
                  <>
                    <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-stone-100 pb-2.5">
                        <h3 className="text-xs font-bold text-stone-900">التصحيح اللغوي والإملائي (قواعد العربية)</h3>
                        {activePage?.linguisticScore !== undefined && (
                          <span className="text-xs font-semibold text-[#78350F] tabular-nums">
                            سلامة {toArabicIndic(Math.round(activePage.linguisticScore))}٪
                          </span>
                        )}
                      </div>

                      {activePage && (
                        <button
                          type="button"
                          onClick={() => void handleRunLinguisticCorrect()}
                          disabled={linguisticLoading}
                          className="w-full py-2 text-xs font-semibold text-white bg-[#78350F] rounded hover:bg-[#5c280b] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {linguisticLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <SpellCheck2 className="w-3.5 h-3.5" />
                          )}
                          <span>{linguisticLoading ? 'جارٍ فحص وتصويب الصفحة...' : 'تشغيل برنامج التصحيح اللغوي والإملائي'}</span>
                        </button>
                      )}

                      {linguisticResult && (
                        <div className="space-y-3 pt-1">
                          <div className="flex items-center justify-between bg-[#FBF9F5] border border-stone-200 rounded p-2.5 text-xs">
                            <span className="font-semibold text-stone-700">درجة السلامة اللغوية والإملائية</span>
                            <span className="font-bold text-[#1E3A8A] tabular-nums">
                              {toArabicIndic(Math.round(linguisticResult.score))} / ١٠٠
                            </span>
                          </div>
                          <p className="text-xs text-stone-700 leading-relaxed">{linguisticResult.summary}</p>

                          <button
                            type="button"
                            onClick={() => void handleApplyLinguisticCorrections()}
                            disabled={applyingCorrections}
                            className="w-full py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {applyingCorrections ? 'جارٍ تطبيق التصويبات...' : 'تطبيق التصحيحات اللغوية وحفظ الصفحة'}
                          </button>

                          {linguisticResult.corrections.length > 0 && (
                            <div className="space-y-2 max-h-[260px] overflow-y-auto">
                              {linguisticResult.corrections.map((corr, idx) => (
                                <div
                                  key={idx}
                                  className="p-2.5 rounded border border-stone-200 bg-[#FBF9F5]/70 space-y-1 text-[11px]"
                                >
                                  <div className="font-semibold text-[#78350F]">{corr.category}</div>
                                  <div>
                                    <span className="line-through text-red-700 ml-1.5">{corr.original}</span>
                                    <span className="font-bold text-emerald-800">{corr.corrected}</span>
                                  </div>
                                  <p className="text-stone-600">{corr.explanation}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="bg-white border border-stone-200 rounded-md p-4 space-y-4">
                      <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                        <h3 className="text-xs font-bold text-stone-900">مختبر النزاهة والتدقيق العلمي</h3>
                        {activePage?.humanityScore !== undefined && (
                          <span className="text-xs font-semibold text-emerald-800 tabular-nums">
                            أصالة {toArabicIndic(Math.round(activePage.humanityScore))}٪
                          </span>
                        )}
                      </div>

                      {auditLoading ? (
                        <div className="py-8 text-center space-y-2">
                          <Loader2 className="w-6 h-6 text-[#1E3A8A] animate-spin mx-auto" />
                          <p className="text-xs text-stone-500">جارٍ التحليل الأكاديمي العميق...</p>
                        </div>
                      ) : !auditReport ? (
                        <p className="text-xs text-stone-500 leading-relaxed">
                          استخدم أيقونات «تدقيق الاقتباس» أو «الأصالة البشرية» أعلى الصفحة لفحص النص واستعراض الملاحظات العلمية الدقيقة هنا.
                        </p>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between bg-[#FBF9F5] border border-stone-200 rounded p-3">
                            <span className="text-xs font-semibold text-stone-700">
                              {auditReport.mode === 'citations'
                                ? 'نتيجة فحص المصادر والاقتباس'
                                : auditReport.mode === 'linguistic'
                                  ? 'سلامة اللغة والإملاء الأكاديمي'
                                  : 'مؤشر الأصالة البشرية'}
                            </span>
                            <span className="text-sm font-bold text-[#1E3A8A] tabular-nums">
                              {toArabicIndic(Math.round(auditReport.score))} / ١٠٠
                            </span>
                          </div>

                          <p className="text-xs text-stone-700 leading-relaxed">{auditReport.summary}</p>

                          {auditReport.mode === 'humanity' && (
                            <button
                              type="button"
                              onClick={() => void handleRunAudit('humanity', true)}
                              className="w-full py-2 text-xs font-semibold text-white bg-[#78350F] rounded hover:bg-[#5c280b] transition-colors cursor-pointer"
                            >
                              إعادة الصياغة بأسلوب بشري أكاديمي رصين
                            </button>
                          )}

                          {auditReport.issues.length === 0 ? (
                            <div className="flex items-center gap-2 text-xs text-emerald-800">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>لم تُرصد ملاحظات مخلة بالمعايير الأكاديمية.</span>
                            </div>
                          ) : (
                            <div className="space-y-2.5 max-h-[340px] overflow-y-auto">
                              {auditReport.issues.map((issue, idx) => (
                                <div key={idx} className="p-3 rounded border border-stone-200 bg-[#FBF9F5]/60 space-y-1 text-xs">
                                  <div className="font-semibold text-stone-900">{issue.location}</div>
                                  <p className="text-stone-700">{issue.issue}</p>
                                  <p className="text-[#1E3A8A] font-medium">المقترح: {issue.suggestion}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            </aside>
          )}
        </div>
      )}

      {/* Create New Book/Research Project Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-md max-w-xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
                إنشاء مشروع كتاب علمي أو بحث محكم
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-xs text-stone-500 hover:text-stone-900 cursor-pointer"
              >
                إغلاق
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">العنوان الرئيسي *</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="مثال: الحوكمة المعرفية وتطبيقات النماذج اللغوية في البحث العلمي"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">العنوان الفرعي</label>
                <input
                  type="text"
                  value={newSubtitle}
                  onChange={(e) => setNewSubtitle(e.target.value)}
                  placeholder="دراسة تأصيلية تحليلية مقارنة"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">المؤلف / الباحث *</label>
                  <input
                    type="text"
                    required
                    value={newAuthor}
                    onChange={(e) => setNewAuthor(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">الجامعة / المركز البحثي</label>
                  <input
                    type="text"
                    value={newInstitution}
                    onChange={(e) => setNewInstitution(e.target.value)}
                    placeholder="مثال: جامعة القاهرة / معهد الدراسات..."
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">التخصص العلمي *</label>
                  <input
                    type="text"
                    required
                    value={newField}
                    onChange={(e) => setNewField(e.target.value)}
                    placeholder="علوم الحاسب / الفقه / الطب..."
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">نوع العمل</label>
                  <select
                    value={newDocType}
                    onChange={(e) => setNewDocType(e.target.value as DocumentType)}
                    className="w-full px-2.5 py-2 text-sm border border-stone-300 rounded focus:outline-none"
                  >
                    <option value="book">كتاب علمي متخصص</option>
                    <option value="thesis">أطروحة / رسالة جامعية</option>
                    <option value="paper">ورقة بحثية محكمة</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">الصفحات المستهدفة</label>
                  <input
                    type="number"
                    min={10}
                    max={2000}
                    value={newTargetPages}
                    onChange={(e) => setNewTargetPages(Number(e.target.value) || 250)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded tabular-nums focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-stone-800">
                    قالب التنسيق الأكاديمي (المراجع والحواشي) *
                  </label>
                  <span className="text-[11px] text-[#1E3A8A] font-medium">
                    تطبيق تلقائي على المراجع والحواشي
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CITATION_STYLE_OPTIONS.map((st) => {
                    const isSelected = newCitationStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setNewCitationStyle(st.id)}
                        className={`p-2.5 rounded border text-right transition-colors cursor-pointer space-y-0.5 ${
                          isSelected
                            ? 'bg-[#1E3A8A]/10 border-[#1E3A8A] text-[#1E3A8A]'
                            : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:border-stone-300'
                        }`}
                      >
                        <div className="text-xs font-bold">{st.shortLabel}</div>
                        <div className="text-[10px] text-stone-500 line-clamp-1">{st.label}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Live Formatting Preview for the Chosen Academic Template */}
                <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded space-y-2 text-[11px]">
                  <div className="font-semibold text-stone-800">{selectedModalStyleMeta.label}</div>
                  <p className="text-stone-600 leading-relaxed">{selectedModalStyleMeta.description}</p>
                  <div className="pt-1.5 border-t border-stone-200/80 grid grid-cols-1 gap-1 text-stone-700">
                    <div>
                      <span className="font-semibold text-[#1E3A8A]">الهوامش والبادئة: </span>
                      <span>
                        {selectedModalFormattingProfile.marginSummaryAr} |{' '}
                        {selectedModalFormattingProfile.indentSummaryAr}
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#1E3A8A]">الخط والتباعد: </span>
                      <span>
                        {selectedModalFormattingProfile.fontLabelAr} ·{' '}
                        {selectedModalFormattingProfile.typographySummaryAr}
                      </span>
                    </div>
                  </div>
                  <div className="pt-1.5 border-t border-stone-200/80 space-y-1">
                    <div>
                      <span className="font-semibold text-[#78350F]">نموذج الحاشية: </span>
                      <span className="text-stone-700 font-academic">{selectedModalStyleMeta.sampleFootnote}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#1E3A8A]">نموذج قائمة المراجع: </span>
                      <span className="text-stone-700 font-academic">{selectedModalStyleMeta.sampleReference}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={creatingProject}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {creatingProject ? 'جارٍ الإنشاء...' : 'اعتماد وفتح المشروع'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Instant Non-Blocking Watchdog Toast (active in both normal Studio and Focus Mode) */}
      {instantWatchdogAlert && activeProject && (
        <aside
          role="alert"
          aria-live="assertive"
          className="no-print fixed bottom-5 left-5 z-50 w-[min(92vw,420px)] bg-[#FBF9F5] border border-amber-400 rounded-md shadow-lg p-4 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#78350F] shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-[#1C1917] tabular-nums">
                  تنبيه فوري · تجاوز حد الاقتباس (&gt; ٣ مرات)
                </div>
                <p className="text-[11px] text-stone-700 leading-relaxed">
                  تكرر الاقتباس من{' '}
                  <strong className="text-[#78350F]">{instantWatchdogAlert.alert.title}</strong>{' '}
                  <span className="font-bold tabular-nums">
                    ({toArabicIndic(instantWatchdogAlert.alert.citationCount)} مرات)
                  </span>
                  {instantWatchdogAlert.detectedInLiveDraft ? ' أثناء الكتابة الحالية.' : ' في المخطوط.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInstantWatchdogAlert(null)}
              aria-label="إغلاق التنبيه الفوري"
              className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {instantWatchdogAlert.alert.libraryAlternatives[0] && (
            <div className="bg-white border border-stone-200 rounded p-2.5 space-y-1 text-[11px]">
              <div className="font-semibold text-emerald-800">
                بديل متنوع جاهز من خزانتك ({instantWatchdogAlert.alert.libraryAlternatives[0].diversityRationale}):
              </div>
              <div className="font-bold text-[#1C1917] line-clamp-1">
                {instantWatchdogAlert.alert.libraryAlternatives[0].title}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const targetKey = instantWatchdogAlert.alert.canonicalKey;
                setInstantWatchdogAlert(null);
                if (focusMode) {
                  void handleExitFocusMode();
                }
                setStudioView('editor');
                setWatchdogTrigger({
                  alertKey: targetKey,
                  autoDiscover: true,
                  seq: Date.now(),
                });
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>اقتراح مصادر بديلة متنوعة</span>
            </button>

            {instantWatchdogAlert.alert.libraryAlternatives[0]?.existingSourceId && (
              <button
                type="button"
                onClick={() => {
                  const targetAlert = instantWatchdogAlert.alert;
                  const altId = targetAlert.libraryAlternatives[0].existingSourceId!;
                  const activeOccIdx = activePage
                    ? targetAlert.occurrences.findIndex((o) => o.pageId === activePage.id)
                    : -1;
                  const targetIdx =
                    activeOccIdx !== -1 ? activeOccIdx : Math.max(0, targetAlert.occurrences.length - 1);
                  setInstantWatchdogAlert(null);
                  void handleReplaceOverusedWithLibrarySource(targetAlert, targetIdx, altId);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#78350F] bg-white border border-stone-300 rounded hover:border-[#78350F] transition-colors cursor-pointer whitespace-nowrap"
              >
                استبدال فوري بالبديل
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Instant Non-Blocking Concept & Idea Overlap Watchdog Toast */}
      {instantConceptOverlapAlert && activeProject && activeChapter && (
        <aside
          role="alert"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 w-[min(92vw,420px)] bg-[#FBF9F5] border border-[#1E3A8A]/45 rounded-md shadow-lg p-4 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <GitCompare className="w-4 h-4 text-[#1E3A8A] shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-[#1C1917] tabular-nums">
                  تنبيه التسلسل المنطقي · تداخل مفاهيمي مع الفصل {toArabicIndic(instantConceptOverlapAlert.previousChapterOrder)}
                </div>
                <p className="text-[11px] text-stone-700 leading-relaxed">
                  رُصد تقاطع حول{' '}
                  <strong className="text-[#1E3A8A]">
                    «{instantConceptOverlapAlert.sharedConcepts.join('، ')}»
                  </strong>{' '}
                  (سبق طرحه في{' '}
                  <span className="font-semibold">
                    {instantConceptOverlapAlert.previousChapterTitle} · ص{' '}
                    {toArabicIndic(instantConceptOverlapAlert.previousPageNumber)}
                  </span>
                  ).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInstantConceptOverlapAlert(null)}
              aria-label="إغلاق تنبيه التداخل"
              className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-[11px] text-stone-600 bg-white border border-stone-200 rounded p-2 leading-relaxed">
            {instantConceptOverlapAlert.logicalFlowSuggestion}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const targetId = instantConceptOverlapAlert.id;
                setInstantConceptOverlapAlert(null);
                if (focusMode) {
                  void handleExitFocusMode();
                }
                setStudioView('editor');
                setConceptOverlapTrigger({
                  overlapId: targetId,
                  runDeepScan: false,
                  seq: Date.now(),
                });
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>مقارنة واقتراح صياغة غير مكررة</span>
            </button>
            {instantConceptOverlapAlert.previousPageId && (
              <button
                type="button"
                onClick={() => {
                  const pId = instantConceptOverlapAlert.previousPageId;
                  const cId = instantConceptOverlapAlert.previousChapterId;
                  setInstantConceptOverlapAlert(null);
                  if (focusMode) {
                    void handleExitFocusMode();
                  }
                  void handleNavigateToPage(pId, cId);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#78350F] bg-white border border-stone-300 rounded hover:border-[#78350F] transition-colors cursor-pointer whitespace-nowrap"
              >
                عرض الفصل السابق
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Instant Non-Blocking Thesis Conflict Alert Toast (Priority Alert Across Chapters) */}
      {instantThesisConflictAlert && activeProject && (
        <aside
          role="alert"
          aria-live="assertive"
          className="no-print fixed bottom-5 left-5 z-50 w-[min(92vw,420px)] bg-white border border-red-300 rounded-md shadow-lg p-4 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-red-800 tabular-nums">
                  تنبيه مراقب الاتساق المنطقي · تضارب أطروحات (الفصل{' '}
                  {toArabicIndic(instantThesisConflictAlert.partAChapterOrder)} ↔ الفصل{' '}
                  {toArabicIndic(instantThesisConflictAlert.partBChapterOrder)})
                </div>
                <p className="text-[11px] text-stone-700 leading-relaxed">
                  {instantThesisConflictAlert.diagnosisArabic}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInstantThesisConflictAlert(null)}
              aria-label="إغلاق تنبيه التضارب"
              className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInstantThesisConflictAlert(null);
                if (focusMode) {
                  void handleExitFocusMode();
                }
                setStudioView('consistency');
              }}
              className="flex-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer"
            >
              معالجة في مراقب الاتساق المنطقي
            </button>
          </div>
        </aside>
      )}
      {showDocxExportModal && activeProject && (
        <DocxExportModal
          project={activeProject}
          chapters={chapters}
          pages={pages}
          sources={sources}
          initialFormat={exportModalInitialFormat}
          activeChapterId={activeChapter?.id}
          activePageId={activePage?.id}
          activeChapterTitle={activeChapter?.title}
          activePageTitle={activePage?.sectionTitle}
          onClose={() => {
            setShowDocxExportModal(false);
            setDefaultIncludeGlossaryOnExport(undefined);
          }}
          onChangeStyle={handleChangeProjectCitationStyle}
          onExportDocx={(options) => handleExportToComputer('docx', options)}
          onExportPdf={(options) => handleExportToComputer('pdf', options)}
          onExportLatex={(options) => handleExportToComputer('latex', options)}
          updatingStyle={updatingStyle}
          exporting={
            exportingFormat === 'docx' ||
            exportingFormat === 'pdf' ||
            exportingFormat === 'latex'
          }
          exportingFormat={exportingFormat}
          exportProgress={
            exportingFormat === 'docx' ||
            exportingFormat === 'pdf' ||
            exportingFormat === 'latex'
              ? exportNotice
              : null
          }
          glossaryEntries={glossaryEntries}
          defaultIncludeGlossary={defaultIncludeGlossaryOnExport}
          activeChapterReviewReport={
            activeChapter?.id ? academicReviewReportsByChapter[activeChapter.id] || null : null
          }
          onOpenAcademicReviewSimulator={() => setStudioView('academic_review')}
          onOpenGlossaryExtractor={() => setStudioView('glossary_extractor')}
        />
      )}

      {/* Mandatory Post-Generation Audit Gate Modal (POST /v1/audit passed = false or clarification halt) */}
      {blockedAuditDraft && (
        <div
          className="no-print fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-gate-modal-title"
        >
          <div className="bg-[#FBF9F5] border border-stone-300 rounded-md shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 bg-white border-b border-stone-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {blockedAuditDraft.audit.needs_clarification ? (
                  <HelpCircle className="w-5 h-5 text-[#78350F] shrink-0" />
                ) : blockedAuditDraft.audit.passed ? (
                  <ShieldCheck className="w-5 h-5 text-[#14532D] shrink-0" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />
                )}
                <div className="min-w-0">
                  <h2 id="audit-gate-modal-title" className="text-sm font-bold text-[#1C1917] truncate">
                    {blockedAuditDraft.audit.needs_clarification
                      ? 'توقّف نموذج الكتابة عند الشك — يلزم توضيح الباحث قبل النشر'
                      : blockedAuditDraft.audit.passed
                        ? `تم التصحيح واجتياز بوابة التدقيق (POST /v1/audit · passed = true) — ص ${toArabicIndic(blockedAuditDraft.pageNumber)}`
                        : `بوابة حجب النشر الإلزامية (POST /v1/audit · passed = false) — ص ${toArabicIndic(blockedAuditDraft.pageNumber)}`}
                  </h2>
                  <p className="text-[11px] text-stone-600 mt-0.5">
                    {blockedAuditDraft.audit.passed
                      ? 'اجتازت المسودة فحص حزمة الأدلة بنجاح؛ يمكنك مراجعة التعديلات أو النشر مباشرة.'
                      : 'لم يُنشر النص في المخطوط. يمكنك التصحيح التلقائي لكافة الأخطاء بضغطة واحدة، أو التعديل يدوياً، أو إعادة التوليد.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStashedBlockedDraft({
                    ...blockedAuditDraft,
                    content: blockedDraftText || blockedAuditDraft.content,
                  });
                  setBlockedAuditDraft(null);
                }}
                aria-label="إغلاق نافذة التدقيق"
                className="p-1.5 text-stone-500 hover:text-stone-900 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {/* Audit Diagnostic Summary & Violations */}
              <div
                className={`p-3.5 rounded border space-y-2 ${
                  blockedAuditDraft.audit.needs_clarification
                    ? 'bg-amber-50 border-amber-300'
                    : blockedAuditDraft.audit.passed
                      ? 'bg-emerald-50 border-emerald-300'
                      : 'bg-red-50 border-red-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-stone-900">
                  <span>{blockedAuditDraft.audit.summaryAr}</span>
                  <div className="flex items-center gap-2">
                    {(!blockedAuditDraft.audit.passed || blockedAuditDraft.audit.needs_clarification) && (
                      <button
                        type="button"
                        onClick={() => void handleAutoFixBlockedDraft(false)}
                        disabled={
                          blockedDraftAutoFixing || blockedDraftReauditing || blockedDraftRegenerating
                        }
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] rounded hover:bg-[#0f3f22] transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {blockedDraftAutoFixing ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Wand2 className="w-3 h-3" />
                        )}
                        <span>تصحيح كافة الأخطاء تلقائياً في المحرر</span>
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-stone-700 tabular-nums whitespace-nowrap">
                      record_ids: {toArabicIndic(blockedAuditDraft.evidencePack.record_ids.length)}
                    </span>
                  </div>
                </div>

                {blockedDraftAutoFixNotes.length > 0 && (
                  <div className="p-2.5 bg-white/90 border border-emerald-300 rounded space-y-1 text-xs text-emerald-950">
                    <div className="font-bold text-[#14532D] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>الإصلاحات التلقائية المطبّقة:</span>
                    </div>
                    <ul className="space-y-0.5 text-[11px] list-disc list-inside text-stone-800">
                      {blockedDraftAutoFixNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {blockedAuditDraft.audit.needs_clarification && blockedAuditDraft.audit.clarification_question && (
                  <div className="p-2.5 bg-white border border-amber-200 rounded text-xs text-stone-800 leading-relaxed">
                    <span className="font-bold text-[#78350F]">سؤال النموذج: </span>
                    {blockedAuditDraft.audit.clarification_question}
                  </div>
                )}

                {blockedAuditDraft.audit.violations.length > 0 && (
                  <ul className="space-y-1.5 text-xs text-red-950">
                    {blockedAuditDraft.audit.violations.map((v, idx) => (
                      <li key={idx} className="bg-white/80 border border-red-200 rounded p-2 leading-relaxed">
                        <span className="font-mono text-[11px] font-bold text-red-800">[{v.code}] </span>
                        <span>{v.messageAr}</span>
                        {v.excerpt && (
                          <div className="mt-1 text-[11px] font-mono text-stone-600 truncate">
                            المقتطف: {v.excerpt}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Clarification Answer Input (if halted or regenerating) */}
              <div className="bg-white border border-stone-200 rounded p-3.5 space-y-2">
                <label
                  htmlFor="audit-clarification-reply"
                  className="block text-xs font-bold text-stone-900"
                >
                  توضيح أو توجيه إضافي للتصحيح التلقائي أو إعادة التوليد المقيّد (اختياري)
                </label>
                <input
                  id="audit-clarification-reply"
                  type="text"
                  value={clarificationReply}
                  onChange={(e) => setClarificationReply(e.target.value)}
                  placeholder="أجب عن سؤال النموذج أو حدّد السجلات المراد الاعتماد عليها حصراً (مثل: R1 و R2)..."
                  className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A]"
                />
              </div>

              {/* Manual Correction Textarea + Active Evidence Pack Side-by-Side */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label
                    htmlFor="blocked-draft-editor"
                    className="block text-xs font-bold text-stone-900"
                  >
                    تصحيح النص يدوياً أو مراجعة التصحيح التلقائي ثم التحقق عبر POST /v1/audit
                  </label>
                  <textarea
                    id="blocked-draft-editor"
                    rows={12}
                    value={blockedDraftText}
                    onChange={(e) => setBlockedDraftText(e.target.value)}
                    placeholder="صحّح الإحالات بالمفاتيح (R1، R2...) مرفقة بالـ DOI/الرابط الحرفي، أو صرّح بأن السجل غير موثّق آلياً عند استخدام approved_by_owner_despite_unverified = true..."
                    className="w-full p-3 text-xs font-academic leading-relaxed bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] text-justify"
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-stone-900">
                    سجلات حزمة الأدلة المتاحة لهذه الصفحة ({toArabicIndic(blockedAuditDraft.evidencePack.records.length)})
                  </div>
                  <div className="space-y-2 max-h-[295px] overflow-y-auto pr-1">
                    {blockedAuditDraft.evidencePack.records.length === 0 ? (
                      <div className="p-3 bg-white border border-stone-200 rounded text-xs text-stone-600">
                        حزمة الأدلة فارغة. العبارة المسموحة في حال غياب السجل هي: «لا يوجد مصدر موثّق في الحزمة يدعم هذا الادعاء».
                      </div>
                    ) : (
                      blockedAuditDraft.evidencePack.records.map((rec) => (
                        <div
                          key={rec.record_id}
                          className="p-2.5 bg-white border border-stone-200 rounded text-[11px] space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#1E3A8A] tabular-nums">
                              [{rec.key}] · {rec.authors} ({rec.year || 'د.ت'})
                            </span>
                            <span
                              className={`text-[10px] font-semibold whitespace-nowrap ${
                                rec.approved_by_owner_despite_unverified
                                  ? 'text-[#78350F]'
                                  : 'text-emerald-800'
                              }`}
                            >
                              {rec.approved_by_owner_despite_unverified
                                ? 'approved_by_owner_despite_unverified = true'
                                : 'موثّق آلياً'}
                            </span>
                          </div>
                          <div className="font-semibold text-stone-900">{rec.title}</div>
                          <div className="font-mono text-[10px] text-stone-600 break-all">
                            {rec.doiOrUrl || 'بلا DOI أو رابط'}
                          </div>
                          {rec.abstract && (
                            <p className="text-[10px] text-stone-600 line-clamp-2 leading-relaxed">
                              {rec.abstract}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {blockedDraftError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                  {blockedDraftError}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-white border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setBlockedAuditDraft(null);
                  setStashedBlockedDraft(null);
                  setBlockedDraftAutoFixNotes([]);
                }}
                className="px-3 py-2 text-xs font-semibold text-stone-700 bg-stone-100 rounded hover:bg-stone-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                إلغاء وحذف المسودة المحجوبة
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAutoFixBlockedDraft(true)}
                  disabled={
                    blockedDraftAutoFixing || blockedDraftReauditing || blockedDraftRegenerating
                  }
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded hover:bg-[#0f3f22] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {blockedDraftAutoFixing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>التصحيح التلقائي لكافة الأخطاء والنشر</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleRegenerateBlockedDraft()}
                  disabled={
                    blockedDraftRegenerating || blockedDraftReauditing || blockedDraftAutoFixing
                  }
                  className="px-3.5 py-2 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded hover:bg-[#78350F]/10 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {blockedDraftRegenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>إعادة التوليد المقيّد بالحزمة</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleReauditAndPublishBlockedDraft()}
                  disabled={
                    blockedDraftReauditing ||
                    blockedDraftRegenerating ||
                    blockedDraftAutoFixing ||
                    !blockedDraftText.trim()
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {blockedDraftReauditing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>فحص التصحيح عبر POST /v1/audit ثم النشر</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
