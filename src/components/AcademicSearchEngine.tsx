import React, { useState, useEffect } from 'react';
import {
  Search,
  ExternalLink,
  BookPlus,
  BookmarkCheck,
  Globe,
  AlertCircle,
  Loader2,
  FileText,
  GraduationCap,
  ShieldCheck,
  Bot,
  Workflow,
  CheckCircle2,
  Sparkles,
  ArrowLeft,
  Layers,
  PenLine,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ManuscriptPage,
  SearchEngineHandoffContext,
  SearchOrchestratorPipelineMode,
  SearchOrchestratorResult,
  SearchOrchestratorToolHandoff,
  SearchResultItem,
  StudioToolHandoffContext,
} from '../types/academic';
import { addSourceToProject } from '../lib/firestoreService';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface AcademicSearchEngineProps {
  uid: string;
  activeProject: AcademicProject | null;
  activeChapter?: Chapter | null;
  activePage?: ManuscriptPage | null;
  linkedSources: AcademicSource[];
  pendingUrl?: string;
  onClearPendingUrl?: () => void;
  pendingSearch?: { portalId: string; query: string };
  onClearPendingSearch?: () => void;
  pendingContext?: SearchEngineHandoffContext;
  onClearPendingContext?: () => void;
  onInsertCitation?: (source: AcademicSource) => void;
  onOpenAiToolWithContext?: (handoff: StudioToolHandoffContext) => void;
  onInjectAgentParagraphIntoPage?: (
    paragraph: string,
    citedSources: SearchResultItem[]
  ) => Promise<void>;
}

const SCOPES = [
  { id: 'all', label: 'الشبكة الموحدة (الكل)' },
  { id: 'ekb', label: 'بنك المعرفة المصري (EKB)' },
  { id: 'google-scholar', label: 'Google Scholar' },
  { id: 'sciencedirect', label: 'ScienceDirect / Springer' },
  { id: 'pubmed', label: 'PubMed / Europe PMC' },
  { id: 'arxiv', label: 'arXiv' },
  { id: 'semantic-scholar', label: 'Semantic Scholar' },
  { id: 'universities', label: 'مستودعات الجامعات العالمية والعربية' },
  { id: 'libraries', label: 'المكتبات والفهارس العالمية' },
  { id: 'heritage', label: 'المكتبات التراثية والمخطوطات' },
  { id: 'strategic', label: 'مراكز الفكر والدراسات الاستراتيجية والأممية' },
  { id: 'researchgate', label: 'ResearchGate' },
  { id: 'consensus', label: 'Consensus' },
  { id: 'scispace', label: 'SciSpace' },
];

const PORTAL_ID_TO_SCOPE_TAB: Record<string, string> = {
  pubmed: 'pubmed',
  europepmc: 'pubmed',
  arxiv: 'arxiv',
  'semantic-scholar': 'semantic-scholar',
  openalex: 'all',
  doaj: 'all',
  'ieee-xplore': 'sciencedirect',
  springer: 'sciencedirect',
  wiley: 'sciencedirect',
  jstor: 'libraries',
  'core-uk': 'universities',
  ssrn: 'all',
  'harvard-library': 'universities',
  'oxford-ora': 'universities',
  'cambridge-apollo': 'universities',
  'mit-dspace': 'universities',
  'leiden-digital': 'universities',
  'sorbonne-hal': 'universities',
  'cairo-univ-scholar': 'universities',
  'azhar-portal': 'universities',
  'ksu-repository': 'universities',
  worldcat: 'libraries',
  'library-of-congress': 'libraries',
  bibalex: 'libraries',
  qnl: 'libraries',
  mandumah: 'libraries',
  almanhal: 'libraries',
  'open-library': 'libraries',
  shamela: 'heritage',
  turath: 'heritage',
  dorar: 'heritage',
  waqfeya: 'heritage',
  'alecso-manuscripts': 'heritage',
  'qdl-heritage': 'heritage',
  'archive-heritage': 'heritage',
  ecss: 'strategic',
  'bibalex-css': 'strategic',
  europarabct: 'strategic',
  caert: 'strategic',
  'un-ctc': 'strategic',
  csis: 'strategic',
  chathamhouse: 'strategic',
  iiss: 'strategic',
  icct: 'strategic',
  isdglobal: 'strategic',
  etidal: 'strategic',
  ecssr: 'strategic',
  acpss: 'strategic',
  idsc: 'strategic',
  epc: 'strategic',
  strategic: 'strategic',
};

const SCIENTIFIC_SPECIALTIES = [
  { id: '', label: 'جميع التخصصات العلمية' },
  { id: 'العلوم التربوية والمناهج وطرق التدريس', label: 'العلوم التربوية والمناهج وطرق التدريس' },
  { id: 'القانون والدراسات الشرعية والتشريعية', label: 'القانون والدراسات الشرعية والتشريعية' },
  { id: 'الهندسة وتكنولوجيا المعلومات والذكاء الاصطناعي', label: 'الهندسة وتكنولوجيا المعلومات والذكاء الاصطناعي' },
  { id: 'الطب والعلوم الصحية والصيدلية', label: 'الطب والعلوم الصحية والصيدلية' },
  { id: 'الاقتصاد والعلوم السياسية والإدارة والمحاسبة', label: 'الاقتصاد والعلوم السياسية والإدارة والمحاسبة' },
  { id: 'الآداب والعلوم الإنسانية والاجتماعية', label: 'الآداب والعلوم الإنسانية والاجتماعية' },
  { id: 'العلوم الأساسية والزراعية والبيئية', label: 'العلوم الأساسية والزراعية والبيئية' },
];

const PIPELINE_MODES: Array<{ id: SearchOrchestratorPipelineMode; label: string; desc: string }> = [
  {
    id: 'full_automation',
    label: 'أتمتة شاملة وربط الأدوات',
    desc: 'تخطيط ثنائي اللغة + استقصاء فيدرالي + موازنة ٦٠/٤٠ + فقرة موثقة + ربط ١٢ أداة',
  },
  {
    id: 'gap_and_recommend',
    label: 'تحليل الفجوات والتوصية',
    desc: 'التركيز على كشف ثغرات الفصل واقتراح مصادر تسد النقص المعرفي والمنهجي',
  },
  {
    id: 'draft_and_cite',
    label: 'صياغة موثقة وإدراج فوري',
    desc: 'إنتاج فقرة أكاديمية جاهزة بالحواشي الرقمية وتمريرها لمساعد الكتابة والتوثيق',
  },
];

const DEFAULT_PIPELINE_PREVIEW = [
  {
    stepNumber: 1,
    elementNameAr: 'تخطيط الاستعلام الثنائي اللغة',
    connectedToolsAr: 'مساعد البحث الذكي · الفصول',
  },
  {
    stepNumber: 2,
    elementNameAr: 'الاستقصاء الفيدرالي الموحّد',
    connectedToolsAr: 'OpenAlex · EKB · الجامعات · التراث',
  },
  {
    stepNumber: 3,
    elementNameAr: 'التحقق المصدري وموازنة ٦٠/٤٠',
    connectedToolsAr: 'خزانة المصادر · كاشف الانتحال',
  },
  {
    stepNumber: 4,
    elementNameAr: 'اكتشاف الفجوات وصياغة الفقرة',
    connectedToolsAr: 'الاستنتاجات · التوصية · التوثيق الذكي',
  },
  {
    stepNumber: 5,
    elementNameAr: 'تهيئة شبكة ربط أدوات الذكاء',
    connectedToolsAr: '١٧ أداة ذكاء اصطناعي متصلة',
  },
];

const DEFAULT_TOOL_CATALOG: SearchOrchestratorToolHandoff[] = [
  {
    toolId: 'smart_research',
    toolLabelAr: 'المساعد البحثي الذكي',
    roleInChainAr: 'توليد مسودة الصفحة التالية بالاعتماد على المراجع المكتشفة',
    recommendedActionAr: 'نقل السياق البحثي إلى محرر التوليد الموثق',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'conclusions',
    toolLabelAr: 'محلل الاستنتاجات',
    roleInChainAr: 'مطابقة الفجوات البحثية مع استنتاجات الفصل وفرضياته',
    recommendedActionAr: 'فحص استنتاجات الفصل أمام الفجوات الجديدة',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'recommender',
    toolLabelAr: 'محرك التوصية الأكاديمية',
    roleInChainAr: 'تعميق اقتراح المصادر لسد ثغرات الاستنتاج',
    recommendedActionAr: 'توليد توصيات موجهة للفجوات الحرجة',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'assistant_engine',
    toolLabelAr: 'محرك مساعد البحث الأكاديمي',
    roleInChainAr: 'فحص الفصول المكتملة وربط المراجع بقاعدة البيانات',
    recommendedActionAr: 'ربط النتائج بالفصل النشط أو الفصول المكتملة',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'inspector_assistant',
    toolLabelAr: 'مساعد الكتابة والصياغة',
    roleInChainAr: 'تحسين الأسلوب الأكاديمي وفحص التكرار للفقرة الجاهزة',
    recommendedActionAr: 'إرسال الفقرة المولّدة للمراجعة الأسلوبية',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'linguistic_agent',
    toolLabelAr: 'وكيل التدقيق اللغوي والأدبي والمصطلحات',
    roleInChainAr: 'تدقيق الأساليب الركيكة وتوحيد المصطلحات العلمية عبر كامل الفصل',
    recommendedActionAr: 'تشغيل وكيل التدقيق الأدبي واتساق المصطلحات على الصفحة والفصل',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'inspector_citations',
    toolLabelAr: 'مساعد التوثيق الذكي والحواشي',
    roleInChainAr: 'ضبط الحواشي المرقمة وتطابقها مع قاعدة ٣ مراجع/صفحة',
    recommendedActionAr: 'فحص وتثبيت الحواشي على الصفحة النشطة',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'plagiarism',
    toolLabelAr: 'كاشف الانتحال العلمي',
    roleInChainAr: 'التحقق من أصالة النص مقابل الأبحاث المنشورة',
    recommendedActionAr: 'إجراء فحص نسبة الاقتباس بعد إدراج الفقرة',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'consistency',
    toolLabelAr: 'مراقب الاتساق المنطقي',
    roleInChainAr: 'ضمان انسجام الحجج المستجدة مع أطروحة البحث',
    recommendedActionAr: 'مراجعة الاتساق المنطقي وتداخل المفاهيم',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'auto_summarizer',
    toolLabelAr: 'مساعد التلخيص التلقائي',
    roleInChainAr: 'تحديث الملخص التنفيذي للفصل ليشمل الأدلة المضافة',
    recommendedActionAr: 'توليد ملخص تنفيذي محدث للفصل النشط',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'knowledge_coverage',
    toolLabelAr: 'خريطة التغطية المعرفية (D3)',
    roleInChainAr: 'قياس أثر المراجع الجديدة على سد فجوات الفصل بصرياً',
    recommendedActionAr: 'استعراض تغطية المراجع في الخريطة التفاعلية',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'qualitative_linker',
    toolLabelAr: 'محكم الدراسات النوعية',
    roleInChainAr: 'ربط المفاهيم النوعية بالاقتباسات المستخرجة',
    recommendedActionAr: 'فتح شبكة المفاهيم النوعية والدراسات المرجعية',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'readiness',
    toolLabelAr: 'بوابة الجاهزية والتدقيق',
    roleInChainAr: 'فحص جاهزية النشر النهائي والتوازن ٦٠/٤٠',
    recommendedActionAr: 'مراجعة مؤشرات الجاهزية والامتثال الشامل',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'academic_review',
    toolLabelAr: 'محاكي المراجعة الأكاديمية',
    roleInChainAr: 'مراجعة الفصل قبل التصدير وفق معايير جامعة عين شمس وكشف فجوات الحجج والتوثيق',
    recommendedActionAr: 'تشغيل وكيل المراجعة المؤسسية للفصل النشط قبل التصدير',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'glossary_extractor',
    toolLabelAr: 'مستخرج المصطلحات الأكاديمية',
    roleInChainAr: 'توليد فهرس مصطلحات مرتب أبجدياً وموثق من مراجع البحث مع التصدير كملحق',
    recommendedActionAr: 'استخراج فهرس المصطلحات وتضمينه ملحقاً عند التصدير',
    priority: 'medium',
    prefillQuery: '',
  },
  {
    toolId: 'cognitive_map',
    toolLabelAr: 'الخريطة المعرفية للشبكة الدلالية (D3)',
    roleInChainAr: 'رسم المسافات الدلالية بين أقسام البحث وكشف التداخلات الموضوعية والروابط المفقودة',
    recommendedActionAr: 'استعراض شبكة العلاقات الدلالية وبناء فقرات الربط المفقودة',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'quote_verifier',
    toolLabelAr: 'وكيل فحص الاقتباسات والمصادر',
    roleInChainAr: 'مطابقة الاقتباسات المباشرة في المتن مع المصادر المحفوظة وتنبيه الباحث عند أي تضارب',
    recommendedActionAr: 'التحقق الفوري من مطابقة الاقتباسات المباشرة مع مكتبة المراجع',
    priority: 'high',
    prefillQuery: '',
  },
  {
    toolId: 'narrative_flow',
    toolLabelAr: 'محلل تدفق السرد عبر الفصول',
    roleInChainAr: 'تحليل التباعد الدلالي بين الفصول ورصد الانتقالات المفاجئة واقتراح فقرات الربط',
    recommendedActionAr: 'استعراض مؤشر تدفق السرد والتباعد الدلالي في لوحة التحكم',
    priority: 'medium',
    prefillQuery: '',
  },
];

export const AcademicSearchEngine: React.FC<AcademicSearchEngineProps> = ({
  uid,
  activeProject,
  activeChapter,
  activePage,
  linkedSources,
  pendingUrl,
  onClearPendingUrl,
  pendingSearch,
  onClearPendingSearch,
  pendingContext,
  onClearPendingContext,
  onInsertCitation,
  onOpenAiToolWithContext,
  onInjectAgentParagraphIntoPage,
}) => {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('all');
  const [yearFrom, setYearFrom] = useState('2020');
  const [egyptianProfessorsOnly, setEgyptianProfessorsOnly] = useState(false);
  const [selectedSpecialty, setSelectedSpecialty] = useState('');
  const [customSpecialty, setCustomSpecialty] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [groundingLinks, setGroundingLinks] = useState<Array<{ uri?: string; title?: string }>>([]);
  const [savedTitles, setSavedTitles] = useState<Record<string, boolean>>({});

  // URL Context Analyzer state
  const [urlInput, setUrlInput] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);

  // AI Orchestrator Agent state
  const [agentGoal, setAgentGoal] = useState('');
  const [agentMode, setAgentMode] = useState<SearchOrchestratorPipelineMode>('full_automation');
  const [autoSaveTopBalanced, setAutoSaveTopBalanced] = useState(true);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const [injectingParagraph, setInjectingParagraph] = useState(false);
  const [orchestratorResult, setOrchestratorResult] = useState<SearchOrchestratorResult | null>(null);
  const [incomingContextBanner, setIncomingContextBanner] = useState<string | null>(null);

  const resolvedSpecialty =
    selectedSpecialty === '__custom__' ? customSpecialty.trim() : selectedSpecialty.trim();

  const isAlreadyLinked = (title: string) =>
    Boolean(savedTitles[title] || linkedSources.some((s) => s.title.trim() === title.trim()));

  const saveSearchItemToProject = async (item: SearchResultItem): Promise<string> => {
    if (!activeProject) {
      throw new Error('يرجى فتح أو إنشاء مشروع بحثي في استوديو التأليف لربط المراجع به.');
    }
    const sourceId = await addSourceToProject(uid, activeProject.id, {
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
    setSavedTitles((prev) => ({ ...prev, [item.title]: true }));
    return sourceId;
  };

  const pickBalancedSourcesToSave = (items: SearchResultItem[], limit = 3): SearchResultItem[] => {
    const unlinked = items.filter((item) => !isAlreadyLinked(item.title));
    if (unlinked.length === 0) return [];
    const ar = unlinked.filter((i) => i.language === 'ar');
    const en = unlinked.filter((i) => i.language !== 'ar');
    const picked: SearchResultItem[] = [];
    for (const item of ar.slice(0, 2)) picked.push(item);
    for (const item of en.slice(0, 1)) picked.push(item);
    for (const item of unlinked) {
      if (picked.length >= limit) break;
      if (!picked.some((p) => p.title === item.title)) picked.push(item);
    }
    return picked.slice(0, limit);
  };

  const runSearch = async (
    targetQuery: string,
    targetScope: string,
    egyptOnlyOverride?: boolean,
    specialtyOverride?: string
  ) => {
    const activeSpec = (specialtyOverride ?? resolvedSpecialty).trim();
    const useEgyptFilter = egyptOnlyOverride ?? egyptianProfessorsOnly;
    if (!targetQuery.trim() && !activeSpec) return;

    setLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<{
        results?: SearchResultItem[];
        groundingLinks?: Array<{ uri?: string; title?: string }>;
      }>('/api/academic/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: targetQuery.trim(),
          scope: targetScope,
          yearFrom,
          egyptianProfessorsOnly: useEgyptFilter,
          specialty: activeSpec,
        }),
      });
      setResults(data.results || []);
      setGroundingLinks(data.groundingLinks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء البحث.');
    } finally {
      setLoading(false);
    }
  };

  const runSearchOrchestrator = async (
    goalOverride?: string,
    scopeOverride?: string,
    egyptOverride?: boolean,
    specialtyOverride?: string,
    chapterTitleOverride?: string
  ) => {
    const effectiveGoal = (
      goalOverride ??
      (agentGoal.trim() || query.trim() || activeChapter?.title || activeProject?.title || '')
    ).trim();
    if (!effectiveGoal) {
      setError('أدخل هدفاً بحثياً أو عنوان فصل لتشغيل وكيل الأتمتة الذكي.');
      return;
    }

    const effectiveScope = scopeOverride ?? scope;
    const effectiveEgypt = egyptOverride ?? egyptianProfessorsOnly;
    const effectiveSpec = (specialtyOverride ?? resolvedSpecialty).trim();

    setAgentGoal(effectiveGoal);
    if (!query.trim()) setQuery(effectiveGoal);
    setAgentLoading(true);
    setError(null);
    setAgentNotice(null);

    try {
      const data = await fetchApiJson<SearchOrchestratorResult>('/api/academic/search-orchestrator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goalQuery: effectiveGoal,
          projectTitle: activeProject?.title || '',
          projectField: activeProject?.field || '',
          citationStyle: activeProject?.citationStyle || 'arabic_academic',
          yearFrom,
          egyptianProfessorsOnly: effectiveEgypt,
          specialty: effectiveSpec,
          preferredScope: effectiveScope,
          activeChapterTitle: chapterTitleOverride ?? activeChapter?.title ?? '',
          activePageContent: activePage?.content || '',
          existingSourceTitles: linkedSources.map((s) => s.title),
          mode: agentMode,
        }),
      });

      setOrchestratorResult(data);
      setResults(data.results || []);
      setGroundingLinks(data.groundingLinks || []);

      const nextLinkedMap: Record<string, boolean> = {};
      for (const item of data.results || []) {
        if (item.alreadyLinked) {
          nextLinkedMap[item.title] = true;
        }
      }

      let savedCount = 0;
      if (autoSaveTopBalanced && activeProject && (data.results?.length || 0) > 0) {
        const toAutoSave = pickBalancedSourcesToSave(data.results, 3);
        for (const src of toAutoSave) {
          try {
            await saveSearchItemToProject(src);
            nextLinkedMap[src.title] = true;
            savedCount += 1;
          } catch {
            // Skip duplicate or transient write errors during batch save
          }
        }
      }

      if (Object.keys(nextLinkedMap).length > 0) {
        setSavedTitles((prev) => ({ ...prev, ...nextLinkedMap }));
      }

      setAgentNotice(
        savedCount > 0
          ? `أتمّ الوكيل ربط عناصر المحرك الخمسة، واسترجع ${toArabicIndic(data.results.length)} مرجعاً موثقاً، وحفظ تلقائياً ${toArabicIndic(savedCount)} مراجع متوازنة في خزانة المشروع.`
          : `أتمّ الوكيل ربط عناصر المحرك الخمسة بنجاح واسترجع ${toArabicIndic(data.results.length)} مرجعاً موثقاً مع تجهيز السياق لـ ${toArabicIndic(data.toolHandoffs.length)} أداة ذكاء اصطناعي.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام دورة وكيل الأتمتة الذكي.');
    } finally {
      setAgentLoading(false);
    }
  };

  useEffect(() => {
    if (pendingUrl) {
      setUrlInput(pendingUrl);
      void handleAnalyzeUrl(pendingUrl);
      if (onClearPendingUrl) onClearPendingUrl();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingUrl]);

  useEffect(() => {
    if (pendingSearch) {
      const nextScope = SCOPES.some((s) => s.id === pendingSearch.portalId)
        ? pendingSearch.portalId
        : PORTAL_ID_TO_SCOPE_TAB[pendingSearch.portalId] || 'all';
      setScope(nextScope);
      const q = pendingSearch.query || activeProject?.title || '';
      if (q) {
        setQuery(q);
        setAgentGoal(q);
        void runSearch(q, pendingSearch.portalId || nextScope);
      }
      if (onClearPendingSearch) onClearPendingSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSearch]);

  useEffect(() => {
    if (!pendingContext) return;
    const nextScope =
      pendingContext.scope && SCOPES.some((s) => s.id === pendingContext.scope)
        ? pendingContext.scope
        : scope;
    if (pendingContext.scope) setScope(nextScope);
    if (pendingContext.egyptianProfessorsOnly !== undefined) {
      setEgyptianProfessorsOnly(pendingContext.egyptianProfessorsOnly);
    }
    if (pendingContext.specialty !== undefined) {
      const matchesPreset = SCIENTIFIC_SPECIALTIES.some((sp) => sp.id === pendingContext.specialty);
      if (matchesPreset) {
        setSelectedSpecialty(pendingContext.specialty);
      } else if (pendingContext.specialty) {
        setSelectedSpecialty('__custom__');
        setCustomSpecialty(pendingContext.specialty);
      }
    }

    const q = (
      pendingContext.query ||
      pendingContext.chapterTitle ||
      activeChapter?.title ||
      activeProject?.title ||
      ''
    ).trim();
    if (q) {
      setQuery(q);
      setAgentGoal(q);
    }

    const sourceLabel = pendingContext.sourceToolLabelAr || 'أداة الذكاء الاصطناعي في الاستوديو';
    setIncomingContextBanner(
      `تم استلام سياق بحثي مباشر من «${sourceLabel}»${pendingContext.chapterTitle ? ` (الفصل: ${pendingContext.chapterTitle})` : ''}.`
    );

    if (pendingContext.autoRunOrchestrator && q) {
      void runSearchOrchestrator(
        q,
        nextScope,
        pendingContext.egyptianProfessorsOnly,
        pendingContext.specialty,
        pendingContext.chapterTitle
      );
    }
    onClearPendingContext?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingContext]);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runSearch(query, scope);
  };

  const handleAnalyzeUrl = async (targetUrl?: string) => {
    const cleanUrl = (targetUrl ?? urlInput).trim();
    if (!cleanUrl) return;
    setUrlLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<{
        title?: string;
        authors?: string;
        publicationPlace?: string;
        year?: string;
        publisherOrJournal?: string;
        databaseProvider?: string;
        language?: 'ar' | 'foreign';
        analyticalSummary?: string;
        extractedExcerpt?: string;
        keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
        doiOrUrl?: string;
      }>('/api/academic/analyze-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanUrl }),
      });

      if (!activeProject) {
        setError('يرجى تحديد أو إنشاء مشروع كتاب/بحث أولاً لربط المصدر به.');
        return;
      }

      await addSourceToProject(uid, activeProject.id, {
        originType: 'url_import',
        databaseProvider: data.databaseProvider || 'رابط أكاديمي موثق',
        title: data.title || cleanUrl,
        authors: data.authors || 'مؤلف غير محدد',
        publicationPlace: data.publicationPlace || '',
        year: data.year || '',
        publisherOrJournal: data.publisherOrJournal || '',
        doiOrUrl: data.doiOrUrl || cleanUrl,
        language: data.language,
        analyticalSummary: data.analyticalSummary || '',
        keyQuotes: data.keyQuotes || [],
        extractedExcerpt: data.extractedExcerpt || '',
        credibilityLevel: 'peer_reviewed',
      });
      setUrlInput('');
      setSavedTitles((prev) => ({ ...prev, [data.title || cleanUrl]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحليل الرابط.');
    } finally {
      setUrlLoading(false);
    }
  };

  const handleLinkResult = async (item: SearchResultItem, alsoInsertFootnote: boolean) => {
    if (!activeProject) {
      setError('يرجى فتح أو إنشاء مشروع بحثي في استوديو التأليف لربط المراجع به.');
      return;
    }
    try {
      const sourceId = await saveSearchItemToProject(item);
      if (alsoInsertFootnote && onInsertCitation) {
        onInsertCitation({
          id: sourceId,
          ownerId: uid,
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
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المصدر في المشروع.');
    }
  };

  const handleBatchSaveBalanced = async () => {
    if (!activeProject) {
      setError('يرجى فتح أو إنشاء مشروع بحثي لحفظ المراجع فيه.');
      return;
    }
    const pool = orchestratorResult?.results || results;
    const candidates = pickBalancedSourcesToSave(pool, 3);
    if (candidates.length === 0) {
      setAgentNotice('جميع المراجع الأعلى صلة محفوظة بالفعل في خزانة المشروع.');
      return;
    }
    setBatchSaving(true);
    setError(null);
    let saved = 0;
    try {
      for (const item of candidates) {
        await saveSearchItemToProject(item);
        saved += 1;
      }
      setAgentNotice(`تم حفظ ${toArabicIndic(saved)} مراجع متوازنة (عربي/أجنبي) في خزانة المشروع بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام الحفظ التلقائي للمراجع.');
    } finally {
      setBatchSaving(false);
    }
  };

  const handleInjectParagraph = async () => {
    if (!orchestratorResult?.readyCitationParagraph || !onInjectAgentParagraphIntoPage) return;
    if (!activeProject) {
      setError('يرجى تحديد أو إنشاء مشروع بحثي أولاً لإدراج الفقرة وحواشيها.');
      return;
    }
    setInjectingParagraph(true);
    setError(null);
    try {
      const refTitles = new Set(
        orchestratorResult.recommendedFootnoteRefs.map((r) => r.sourceTitle.trim().toLowerCase())
      );
      const matchedSources = orchestratorResult.results
        .filter((item) => refTitles.has(item.title.trim().toLowerCase()))
        .slice(0, 3);
      const citedSources =
        matchedSources.length > 0 ? matchedSources : orchestratorResult.results.slice(0, 2);

      await onInjectAgentParagraphIntoPage(orchestratorResult.readyCitationParagraph, citedSources);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إدراج الفقرة الموثقة في الصفحة النشطة.');
    } finally {
      setInjectingParagraph(false);
    }
  };

  const handleLaunchTool = (handoff: SearchOrchestratorToolHandoff) => {
    if (!onOpenAiToolWithContext) return;
    const effectiveQuery = (
      handoff.prefillQuery ||
      orchestratorResult?.goalQuery ||
      agentGoal ||
      query ||
      activeChapter?.title ||
      activeProject?.title ||
      ''
    ).trim();

    onOpenAiToolWithContext({
      targetToolId: handoff.toolId,
      fromSearchQuery: effectiveQuery,
      synthesisSummary: orchestratorResult?.executiveSynthesisAr || undefined,
      readyParagraph: orchestratorResult?.readyCitationParagraph || undefined,
      detectedGaps: orchestratorResult?.detectedResearchGaps || undefined,
      discoveredSourceTitles: (orchestratorResult?.results || results)
        .slice(0, 6)
        .map((r) => r.title),
    });
  };

  const activeToolHandoffs = orchestratorResult?.toolHandoffs || DEFAULT_TOOL_CATALOG;
  const effectiveDisplaySteps = orchestratorResult?.agentSteps;

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-8">
      <div className="border-b border-stone-200 pb-6 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="font-academic text-3xl font-bold text-[#1C1917]">
            محرك البحث الأكاديمي المتخصص
          </h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
            {activeChapter && (
              <span>
                الفصل النشط: <strong className="text-[#1C1917]">{activeChapter.title}</strong>
              </span>
            )}
            <span>
              {activeProject
                ? `المشروع النشط للربط المرجعي: ${activeProject.title}`
                : 'لا يوجد مشروع نشط — أنشئ مشروعاً في استوديو التأليف لربط المراجع'}
            </span>
          </div>
        </div>
        <p className="text-sm text-stone-600 max-w-4xl">
          بحث علمي موحد يربط قواعد البيانات المحكّمة ومستودعات الجامعات العالمية والعربية والمكتبات الوطنية وأرشيفات التراث والمخطوطات (EKB، Google Scholar، ScienceDirect، PubMed/Europe PMC، arXiv، OpenAlex، Crossref، DOAJ، Semantic Scholar، WorldCat، هارفارد وأكسفورد والقاهرة والأزهر، وأرشيف التراث) وفق القواعد الأكاديمية العالمية المعتمدة دون اختلاق.
        </p>
      </div>

      {incomingContextBanner && (
        <div className="bg-[#F7F4EE] border border-[#1E3A8A]/30 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#1C1917]">
          <div className="flex items-center gap-2">
            <Workflow className="w-4 h-4 text-[#1E3A8A] shrink-0" />
            <span className="font-semibold">{incomingContextBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setIncomingContextBanner(null)}
            className="text-stone-500 hover:text-stone-900 font-semibold cursor-pointer whitespace-nowrap"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Main Search Form */}
      <form onSubmit={handleSearch} className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 relative">
            <Search className="w-4 h-4 text-stone-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالعربية أو الإنجليزية: مثال (الذكاء الاصطناعي في التشخيص الطبي، أو Arabic NLP Transformers)"
              className="w-full pr-10 pl-3 py-2.5 text-sm bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          <div className="lg:col-span-2">
            <input
              type="text"
              value={yearFrom}
              onChange={(e) => setYearFrom(e.target.value)}
              placeholder="من سنة (مثال 2020)"
              className="w-full px-3 py-2.5 text-sm bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A] tabular-nums"
              aria-label="من سنة"
            />
          </div>

          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={loading || (!query.trim() && !resolvedSpecialty)}
              className="w-full py-2.5 px-5 bg-[#1E3A8A] text-white text-sm font-semibold rounded-md hover:bg-[#172554] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>{loading ? 'جارٍ الاستقصاء الأكاديمي...' : 'بحث في القواعد العلمية'}</span>
            </button>
          </div>
        </div>

        {/* Scope Segmented Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScope(s.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === s.id
                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                  : 'bg-[#FBF9F5] text-stone-700 border-stone-200 hover:border-stone-300'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {scope === 'ekb' && (
          <div className="bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-[#1E3A8A]">
                بوابة الباحثين الرسمية — بنك المعرفة المصري (EKB)
              </div>
              <p className="text-[11px] text-stone-600">
                وصول مباشر لبوابة الباحثين في بنك المعرفة المصري للتحقق من الدوريات المحكّمة وقواعد النشر المتاحة لحسابك الأكاديمي.
              </p>
            </div>
            <a
              href="https://www.ekb.eg/ar/web/researchers/home"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>فتح بوابة الباحثين في بنك المعرفة المصري</span>
            </a>
          </div>
        )}

        {/* Dedicated Egyptian Scholars & Scientific Specialty Filter Box */}
        <div className="bg-[#FBF9F5] border border-stone-200 rounded-md p-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={egyptianProfessorsOnly}
                onChange={(e) => {
                  const nextVal = e.target.checked;
                  setEgyptianProfessorsOnly(nextVal);
                  if (query.trim() || resolvedSpecialty) {
                    void runSearch(query, scope, nextVal, resolvedSpecialty);
                  }
                }}
                className="w-4 h-4 accent-[#78350F] rounded border-stone-300 cursor-pointer"
              />
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1C1917]">
                <GraduationCap className="w-4 h-4 text-[#78350F]" />
                <span>تصفية: أبحاث ودوريات الأساتذة والخبراء المصريين فقط</span>
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-stone-600 whitespace-nowrap">
                التخصص العلمي المحدد:
              </span>
              <select
                value={selectedSpecialty}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedSpecialty(val);
                  const nextSpec = val === '__custom__' ? customSpecialty.trim() : val.trim();
                  if (query.trim() || nextSpec) {
                    void runSearch(query, scope, egyptianProfessorsOnly, nextSpec);
                  }
                }}
                aria-label="التخصص العلمي المحدد"
                className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] text-stone-800"
              >
                {SCIENTIFIC_SPECIALTIES.map((sp) => (
                  <option key={sp.id || 'all'} value={sp.id}>
                    {sp.label}
                  </option>
                ))}
                {activeProject?.field &&
                  !SCIENTIFIC_SPECIALTIES.some((sp) => sp.id === activeProject.field) && (
                    <option value={activeProject.field}>
                      تخصص المشروع الحالي: {activeProject.field}
                    </option>
                  )}
                <option value="__custom__">تخصص علمي دقيق مخصص...</option>
              </select>

              {selectedSpecialty === '__custom__' && (
                <input
                  type="text"
                  value={customSpecialty}
                  onChange={(e) => setCustomSpecialty(e.target.value)}
                  placeholder="أدخل التخصص (مثال: القانون المدني، جراحة العظام)"
                  className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded focus:outline-none focus:border-[#1E3A8A] min-w-[220px]"
                />
              )}

              {(egyptianProfessorsOnly || resolvedSpecialty) && (
                <button
                  type="button"
                  onClick={() => {
                    setEgyptianProfessorsOnly(false);
                    setSelectedSpecialty('');
                    setCustomSpecialty('');
                    if (query.trim()) {
                      void runSearch(query, scope, false, '');
                    }
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-[#78350F] hover:underline cursor-pointer whitespace-nowrap"
                >
                  إعادة ضبط المرشح
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] text-stone-600 leading-relaxed">
            يتيح هذا المرشح حصر النتائج أو ترجيحها للدوريات المحكمة وأبحاث أعضاء هيئة التدريس والخبراء في الجامعات والمراكز البحثية المصرية وبنك المعرفة المصري (EKB) وفق التخصص العلمي المختار.
          </p>
        </div>
      </form>

      {/* AI Orchestrator Agent & Cross-Tool Automation Workspace */}
      <section className="bg-white border border-stone-200 rounded-md p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#1E3A8A]">
              <Bot className="w-5 h-5" />
              <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
                وكيل الذكاء الاصطناعي المنسّق لعناصر المحرك وأدوات الاستوديو
              </h2>
            </div>
            <p className="text-xs text-stone-600 max-w-3xl leading-relaxed">
              يربط الوكيل الذكي عناصر محرك البحث (التخطيط الثنائي اللغة، الاستقصاء الفيدرالي، موازنة ٦٠/٤٠، استخلاص الفجوات، وصياغة الفقرة الموثقة) بأدوات الذكاء الاصطناعي الاثنتي عشرة في استوديو التأليف في دورة أتمتة متناسقة.
            </p>
          </div>
          {orchestratorResult && (
            <div className="text-xs text-stone-600 shrink-0 tabular-nums border border-stone-200 bg-[#FBF9F5] rounded px-3 py-2">
              آخر دورة أتمتة: {toArabicIndic(orchestratorResult.results.length)} مرجعاً ·{' '}
              {toArabicIndic(orchestratorResult.toolHandoffs.length)} أداة متصلة
            </div>
          )}
        </div>

        {/* Orchestrator Controls */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-8">
              <label htmlFor="agent-goal-input" className="block text-xs font-bold text-stone-800 mb-1.5">
                الهدف البحثي أو المحور المطلوب أتمتته وربطه
              </label>
              <input
                id="agent-goal-input"
                type="text"
                value={agentGoal}
                onChange={(e) => setAgentGoal(e.target.value)}
                placeholder={
                  activeChapter?.title
                    ? `مثال: ${activeChapter.title} — أو أدخل محوراً بحثياً محدداً...`
                    : 'مثال: توظيف نماذج اللغة الكبيرة في تحليل المخطوطات القانونية والتربوية'
                }
                className="w-full px-3.5 py-2.5 text-sm bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>

            <div className="lg:col-span-4 flex flex-col justify-end">
              <button
                type="button"
                onClick={() => void runSearchOrchestrator()}
                disabled={agentLoading}
                className="w-full py-2.5 px-4 bg-[#78350F] text-white text-sm font-semibold rounded-md hover:bg-[#5C280B] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {agentLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{agentLoading ? 'الوكيل ينسّق العناصر والأدوات...' : 'تشغيل الوكيل الذكي وأتمتة الربط'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#FBF9F5] border border-stone-200 rounded-md p-3">
            <div className="flex flex-wrap items-center gap-2">
              {PIPELINE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAgentMode(m.id)}
                  title={m.desc}
                  className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    agentMode === m.id
                      ? 'bg-[#1E3A8A] text-white border-[#1E3A8A] font-semibold'
                      : 'bg-white text-stone-700 border-stone-200 hover:border-stone-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-stone-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSaveTopBalanced}
                onChange={(e) => setAutoSaveTopBalanced(e.target.checked)}
                disabled={!activeProject}
                className="w-4 h-4 accent-[#1E3A8A] rounded border-stone-300 cursor-pointer"
              />
              <span>حفظ أفضل ٣ مراجع متوازنة تلقائياً في خزانة المشروع</span>
            </label>
          </div>

          {/* 5-Stage Connected Engine Pipeline */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            {effectiveDisplaySteps
              ? effectiveDisplaySteps.map((step) => (
                  <div
                    key={step.id}
                    className={`border rounded-md p-3 space-y-1.5 ${
                      step.status === 'completed'
                        ? 'bg-[#FBF9F5] border-emerald-300'
                        : 'bg-amber-50/50 border-amber-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#1E3A8A] tabular-nums">
                        المرحلة {toArabicIndic(step.stepNumber)}
                      </span>
                      <span className="text-stone-500 tabular-nums">
                        {toArabicIndic(step.durationMs)} مللي ث
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#1C1917] leading-snug">
                      {step.elementNameAr}
                    </div>
                    <div className="text-[11px] text-[#78350F] font-medium">
                      {step.connectedToolsAr}
                    </div>
                    <p className="text-[11px] text-stone-600 leading-relaxed">{step.summaryAr}</p>
                  </div>
                ))
              : DEFAULT_PIPELINE_PREVIEW.map((step) => (
                  <div
                    key={step.stepNumber}
                    className="border border-stone-200 bg-[#FBF9F5]/70 rounded-md p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#1E3A8A] tabular-nums">
                        المرحلة {toArabicIndic(step.stepNumber)}
                      </span>
                      <Layers className="w-3.5 h-3.5 text-stone-400" />
                    </div>
                    <div className="text-xs font-bold text-[#1C1917] leading-snug">
                      {step.elementNameAr}
                    </div>
                    <div className="text-[11px] text-stone-500">{step.connectedToolsAr}</div>
                  </div>
                ))}
          </div>

          {agentNotice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-3 text-xs text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{agentNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setAgentNotice(null)}
                className="font-semibold hover:underline cursor-pointer shrink-0"
              >
                إغلاق
              </button>
            </div>
          )}

          {/* Orchestrator Synthesis & Ready Citation Paragraph */}
          {orchestratorResult && (
            <div className="bg-[#FBF9F5] border border-stone-200 rounded-md p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span className="font-bold text-[#1C1917] tabular-nums">
                    حصيلة الوكيل: {toArabicIndic(orchestratorResult.balanceStats.total)} مرجعاً
                  </span>
                  <span className="font-semibold text-[#1E3A8A] tabular-nums">
                    عربية: {toArabicIndic(orchestratorResult.balanceStats.arabicCount)} (
                    {toArabicIndic(orchestratorResult.balanceStats.arabicPct)}٪)
                  </span>
                  <span className="font-semibold text-[#78350F] tabular-nums">
                    أجنبية: {toArabicIndic(orchestratorResult.balanceStats.foreignCount)} (
                    {toArabicIndic(100 - orchestratorResult.balanceStats.arabicPct)}٪)
                  </span>
                  <span className="text-stone-600 tabular-nums">
                    استعلامات الوكيل: «{orchestratorResult.arQuery}» | «{orchestratorResult.enQuery}»
                  </span>
                </div>

                {activeProject && (
                  <button
                    type="button"
                    onClick={() => void handleBatchSaveBalanced()}
                    disabled={batchSaving}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {batchSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <BookPlus className="w-3.5 h-3.5" />
                    )}
                    <span>حفظ أفضل ٣ مراجع متوازنة في المشروع</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold text-[#1E3A8A]">التركيب التحليلي التنفيذي</h3>
                    <p className="text-sm text-stone-800 leading-relaxed bg-white border border-stone-200 rounded p-3.5">
                      {orchestratorResult.executiveSynthesisAr}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold text-[#78350F]">
                      الفجوات البحثية المكتشفة ({toArabicIndic(orchestratorResult.detectedResearchGaps.length)})
                    </h3>
                    <ol className="space-y-1.5 bg-white border border-stone-200 rounded p-3.5 text-xs text-stone-700 list-decimal list-inside">
                      {orchestratorResult.detectedResearchGaps.map((gap, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {gap}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>

                <div className="space-y-3 bg-white border border-stone-200 rounded p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#1C1917]">
                      فقرة أكاديمية جاهزة بالتوثيق المضمن والحواشي
                    </h3>
                    <span className="text-[11px] text-stone-500 tabular-nums">
                      {toArabicIndic(orchestratorResult.recommendedFootnoteRefs.length)} حواشٍ موثقة
                    </span>
                  </div>

                  <p className="text-sm font-academic text-[#1C1917] leading-loose bg-[#FBF9F5] border border-stone-200/80 rounded p-3.5">
                    {orchestratorResult.readyCitationParagraph}
                  </p>

                  {orchestratorResult.recommendedFootnoteRefs.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-stone-100 text-[11px] text-stone-600">
                      {orchestratorResult.recommendedFootnoteRefs.map((fn, idx) => (
                        <div key={idx} className="leading-relaxed">
                          <span className="font-bold text-[#1E3A8A] ml-1.5">{fn.marker}</span>
                          <span>{fn.citationText}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {onInjectAgentParagraphIntoPage && (
                      <button
                        type="button"
                        onClick={() => void handleInjectParagraph()}
                        disabled={injectingParagraph || !activeProject}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E3A8A] text-white rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {injectingParagraph ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileText className="w-3.5 h-3.5" />
                        )}
                        <span>إدراج الفقرة وحواشيها في الصفحة النشطة</span>
                      </button>
                    )}

                    {onOpenAiToolWithContext && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAiToolWithContext({
                            targetToolId: 'inspector_assistant',
                            fromSearchQuery: orchestratorResult.goalQuery,
                            synthesisSummary: orchestratorResult.executiveSynthesisAr,
                            readyParagraph: orchestratorResult.readyCitationParagraph,
                            detectedGaps: orchestratorResult.detectedResearchGaps,
                            discoveredSourceTitles: orchestratorResult.results
                              .slice(0, 6)
                              .map((r) => r.title),
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#78350F] border border-[#78350F]/40 rounded hover:bg-[#78350F]/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        <span>تحسين الصياغة في مساعد الكتابة</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* All 12 Studio AI Tools Connected Grid */}
          <div className="space-y-3 pt-2 border-t border-stone-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1C1917]">
                شبكة الربط الكامل مع أدوات الذكاء الاصطناعي في الاستوديو ({toArabicIndic(activeToolHandoffs.length)} أداة)
              </h3>
              <span className="text-[11px] text-stone-500">
                اختر أي أداة لفتحها محمّلة بسياق البحث والمصادر والفجوات والفقرة المولّدة
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {activeToolHandoffs.map((handoff) => (
                <div
                  key={handoff.toolId}
                  className={`border rounded-md p-3.5 flex flex-col justify-between gap-3 ${
                    handoff.priority === 'high'
                      ? 'bg-[#FBF9F5] border-[#1E3A8A]/35'
                      : 'bg-white border-stone-200'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#1C1917]">{handoff.toolLabelAr}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          handoff.priority === 'high' ? 'text-[#1E3A8A]' : 'text-stone-500'
                        }`}
                      >
                        {handoff.priority === 'high' ? 'أولوية قصوى في السلسلة' : 'أداة مساندة متصلة'}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-600 leading-relaxed">{handoff.roleInChainAr}</p>
                    <p className="text-[11px] text-[#78350F] font-medium leading-snug">
                      {handoff.recommendedActionAr}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchTool(handoff)}
                    disabled={!onOpenAiToolWithContext}
                    className="w-full py-1.5 px-3 text-xs font-semibold text-[#1E3A8A] bg-white border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A] hover:text-white transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
                  >
                    <span>فتح وتشغيل بالسياق</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* URL Context Direct Analyzer */}
      <div className="bg-white border border-stone-200 rounded-md p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 shrink-0">
          <Globe className="w-4 h-4 text-[#1E3A8A]" />
          <span>تحليل رابط دراسة مباشرة (EKB / ScienceDirect / DOI):</span>
        </div>
        <input
          type="url"
          dir="ltr"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://..."
          className="flex-1 px-3 py-2 text-sm bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
        />
        <button
          type="button"
          onClick={() => void handleAnalyzeUrl()}
          disabled={urlLoading || !urlInput.trim()}
          className="px-4 py-2 text-xs font-semibold text-[#1E3A8A] border border-[#1E3A8A] rounded-md hover:bg-[#1E3A8A] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {urlLoading ? 'جارٍ قراءة الرابط...' : 'استخلاص وإضافة لخزانة المصادر'}
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Results List */}
      {results.length > 0 ? (
        <div className="space-y-5">
          {(() => {
            const arCount = results.filter((r) => r.language === 'ar').length;
            const enCount = results.length - arCount;
            const arPct = Math.round((arCount / results.length) * 100);
            const enPct = 100 - arPct;
            const places = Array.from(
              new Set(
                results
                  .filter((r) => r.language === 'ar')
                  .map((r) => (r.publicationPlace || '').trim())
                  .filter((p) => p && p !== 'د.م')
              )
            );
            const egyptCount = results.filter((r) => r.isEgyptianScholar).length;
            return (
              <div className="bg-white border border-stone-200 rounded-md p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="font-bold text-stone-900 tabular-nums">
                      نتائج موثقة خالية من الهلوسة ({toArabicIndic(results.length)})
                    </span>
                    <span className="text-[#1E3A8A] font-semibold tabular-nums">
                      عربية: {toArabicIndic(arCount)} ({toArabicIndic(arPct)}٪)
                    </span>
                    <span className="text-[#78350F] font-semibold tabular-nums">
                      أجنبية: {toArabicIndic(enCount)} ({toArabicIndic(enPct)}٪)
                    </span>
                    <span className="text-stone-700 tabular-nums">
                      التنوع الجغرافي العربي: {toArabicIndic(places.length)} مناطق
                      {places.length > 0 ? ` (${places.slice(0, 4).join('، ')})` : ''}
                    </span>
                    {egyptCount > 0 && (
                      <span className="text-emerald-800 font-semibold tabular-nums">
                        أساتذة ودوريات مصرية: {toArabicIndic(egyptCount)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {groundingLinks.length > 0 && (
                      <span className="text-stone-500 tabular-nums">
                        مدعوم بـ {toArabicIndic(groundingLinks.length)} روابط تحقق حية
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void runSearchOrchestrator(query || agentGoal)}
                      disabled={agentLoading || !(query.trim() || agentGoal.trim() || resolvedSpecialty)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[#78350F] border border-[#78350F]/40 rounded hover:bg-[#78350F] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>أتمتة هذه النتائج عبر الوكيل الذكي</span>
                    </button>
                  </div>
                </div>

                {(egyptianProfessorsOnly || resolvedSpecialty) && (
                  <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78350F] font-semibold">
                    <span>
                      التصفية المفعلة:{' '}
                      {egyptianProfessorsOnly
                        ? 'أبحاث ودوريات الأساتذة والخبراء المصريين حصراً'
                        : 'نتائج موسّعة'}
                      {resolvedSpecialty ? ` · التخصص العلمي: «${resolvedSpecialty}»` : ''}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="space-y-4">
            {results.map((item) => {
              const linked = isAlreadyLinked(item.title);
              return (
                <article
                  key={item.id}
                  className="bg-white border border-stone-200 rounded-md p-6 space-y-4"
                >
                  <div className="space-y-1.5">
                    <div className="text-xs text-stone-500 flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#1E3A8A]">{item.databaseProvider}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#78350F]">
                        {item.language === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي'}
                      </span>
                      {item.isEgyptianScholar && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                            <GraduationCap className="w-3.5 h-3.5" />
                            <span>{item.scholarAffiliation || 'باحث/أستاذ مصري متخصص'}</span>
                          </span>
                        </>
                      )}
                      {item.verificationBadge && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>
                              {item.verificationBadge === 'verified_doi'
                                ? 'موثق DOI'
                                : item.verificationBadge === 'verified_index'
                                  ? 'مفهرس علمياً'
                                  : 'مصدر ويب متحقق'}
                            </span>
                          </span>
                        </>
                      )}
                      {item.publicationPlace && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.publicationPlace}</span>
                        </>
                      )}
                      {item.publisherOrJournal && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.publisherOrJournal}</span>
                        </>
                      )}
                      {item.year && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{item.year}</span>
                        </>
                      )}
                      {item.citationCount !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{toArabicIndic(item.citationCount)} استشهاد</span>
                        </>
                      )}
                    </div>

                    <h3 className="font-academic text-xl font-bold text-[#1C1917] leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs font-medium text-stone-600">{item.authors}</p>
                  </div>

                  <div className="bg-[#FBF9F5] border border-stone-200/80 rounded p-4 space-y-2">
                    <div className="text-xs font-bold text-stone-800">الملخص التحليلي الأكاديمي</div>
                    <p className="text-sm text-stone-700 leading-relaxed">{item.analyticalSummary}</p>
                    {item.keyFindings.length > 0 && (
                      <ul className="pt-2 space-y-1 text-xs text-stone-600 list-disc list-inside">
                        {item.keyFindings.map((finding, idx) => (
                          <li key={idx}>{finding}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {item.recommendedCitationArabic && (
                    <div className="text-xs text-stone-600 border-t border-stone-100 pt-3">
                      <span className="font-semibold text-stone-800">صيغة التوثيق المقترحة: </span>
                      <span>{item.recommendedCitationArabic}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleLinkResult(item, false)}
                        disabled={linked}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                          linked
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-[#1E3A8A] text-white hover:bg-[#172554]'
                        }`}
                      >
                        {linked ? <BookmarkCheck className="w-3.5 h-3.5" /> : <BookPlus className="w-3.5 h-3.5" />}
                        <span>{linked ? 'مرتبط بخزانة المشروع' : 'حفظ في خزانة المصادر'}</span>
                      </button>

                      {onInsertCitation && (
                        <button
                          type="button"
                          onClick={() => void handleLinkResult(item, true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] border border-[#1E3A8A]/40 rounded hover:bg-[#1E3A8A]/5 transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>ربط وإدراج في حاشية الصفحة</span>
                        </button>
                      )}
                    </div>

                    {item.doiOrUrl && (
                      <a
                        href={item.doiOrUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-[#1E3A8A]"
                      >
                        <span>فتح المصدر الأصلي</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        !loading &&
        !agentLoading && (
          <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-2">
            <Search className="w-8 h-8 text-stone-300 mx-auto" />
            <p className="text-sm font-semibold text-stone-800">ابدأ الاستقصاء العلمي الموثق أو شغّل الوكيل الذكي</p>
            <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
              أدخل موضوع بحثك أو عنوان رسالتك أعلاه للبحث في بنك المعرفة المصري، ScienceDirect، ResearchGate، Google Scholar، وOpenAlex، أو شغّل الوكيل المنسّق لأتمتة الربط المباشر مع أدوات التأليف.
            </p>
          </div>
        )
      )}
    </div>
  );
};
