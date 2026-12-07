export type CitationStyle =
  | 'arabic_academic'
  | 'apa7'
  | 'mla'
  | 'chicago'
  | 'ieee'
  | 'harvard'
  | 'vancouver'
  | 'ama'
  | 'acs'
  | 'oscola'
  | 'turabian';
export type DocumentType = 'book' | 'thesis' | 'paper';
export type ProjectStatus = 'draft' | 'in_review' | 'finalized';
export type ChapterStatus = 'planned' | 'drafted' | 'audited';
export type CitationAuditStatus = 'pending' | 'verified' | 'needs_review';
export type SourceOriginType = 'uploaded_file' | 'academic_search' | 'url_import';
export type CredibilityLevel = 'peer_reviewed' | 'institutional' | 'preprint' | 'uploaded_primary';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  preferredCitationStyle: CitationStyle;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FootnoteItem {
  marker: string;
  text: string;
  sourceId?: string;
  sourceTitle?: string;
  doiOrUrl?: string;
  pageRef?: string;
}

export interface KeyQuote {
  quote: string;
  locationOrPage?: string;
  contextNote?: string;
}

export interface ProjectFormattingConfig {
  presetStyle: CitationStyle;
  marginTopCm: number;
  marginBottomCm: number;
  marginRightCm: number;
  marginLeftCm: number;
  firstLineIndentCm: number;
  hangingIndentCm: number;
  fontFamily: string;
  fontSizePt: number;
  lineSpacing: number;
  alignment: 'start' | 'justify';
  headingAlignment: 'start' | 'center';
  targetInstitutionGuide?: string;
  lastAutoFormattedAt?: string;
}

export interface AcademicProject {
  id: string;
  ownerId: string;
  title: string;
  subtitle?: string;
  authorName: string;
  institution?: string;
  field: string;
  documentType: DocumentType;
  citationStyle: CitationStyle;
  targetPages: number;
  status: ProjectStatus;
  outlineSummary?: string;
  formattingConfig?: ProjectFormattingConfig;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Chapter {
  id: string;
  ownerId: string;
  projectId: string;
  orderIndex: number;
  title: string;
  objective?: string;
  targetPages: number;
  status: ChapterStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ManuscriptPage {
  id: string;
  ownerId: string;
  projectId: string;
  chapterId: string;
  pageNumber: number;
  sectionTitle?: string;
  content: string;
  footnotes: FootnoteItem[];
  wordCount: number;
  humanityScore?: number;
  linguisticScore?: number;
  citationAuditStatus: CitationAuditStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SourceLanguage = 'ar' | 'foreign';

export interface AcademicSource {
  id: string;
  ownerId: string;
  projectId: string;
  originType: SourceOriginType;
  databaseProvider: string;
  title: string;
  authors: string;
  year?: string;
  publicationPlace?: string;
  publisherOrJournal?: string;
  doiOrUrl?: string;
  fileName?: string;
  analyticalSummary?: string;
  keyQuotes: KeyQuote[];
  extractedExcerpt?: string;
  credibilityLevel: CredibilityLevel;
  language?: SourceLanguage;
  approved_by_owner_despite_unverified?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SearchResultItem {
  id: string;
  title: string;
  authors: string;
  publicationPlace?: string;
  year: string;
  publisherOrJournal: string;
  databaseProvider: string;
  doiOrUrl: string;
  language?: SourceLanguage;
  sourceRegion?: string;
  isEgyptianScholar?: boolean;
  scholarAffiliation?: string;
  verificationBadge?: 'verified_doi' | 'verified_index' | 'grounded_web';
  abstractText: string;
  analyticalSummary: string;
  keyFindings: string[];
  citationCount?: number;
  credibilityLevel: CredibilityLevel;
  recommendedCitationArabic: string;
  alreadyLinked?: boolean;
}

export interface AuditIssue {
  severity: 'high' | 'medium' | 'low';
  location: string;
  issue: string;
  suggestion: string;
}

export interface AuditReport {
  mode: 'citations' | 'linguistic' | 'humanity';
  score: number;
  summary: string;
  issues: AuditIssue[];
  revisedContent?: string;
}

export interface CodeDiagnostic {
  id: string;
  ownerId: string;
  language: string;
  originalCode: string;
  fixedCode?: string;
  diagnosisArabic?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WritingAssistantAction = 'rephrase_academic' | 'check_repetition';
export type WritingAssistantTone = 'classical_rigorous' | 'concise_analytical' | 'humanized_flow';

export interface RepetitionFinding {
  phrase: string;
  count: number;
  suggestion: string;
}

export interface WritingAssistantResult {
  action: WritingAssistantAction;
  summary: string;
  revisedParagraph: string;
  cleanlinessScore?: number;
  improvements?: string[];
  repeatedPhrases?: RepetitionFinding[];
  usedLocalFallback?: boolean;
  needsClarification?: boolean;
  clarificationQuestion?: string;
  evidencePack?: EvidencePack;
  audit?: EvidenceAuditResponse;
}

export interface LinguisticCorrectionItem {
  original: string;
  corrected: string;
  category: 'إملاء' | 'نحو' | 'ترقيم' | 'أسلوب رصين';
  explanation: string;
}

export interface LinguisticCorrectionResult {
  score: number;
  summary: string;
  correctedContent: string;
  corrections: LinguisticCorrectionItem[];
  usedLocalFallback?: boolean;
}

export type LiteraryEditingIntensity =
  | 'conservative_academic'
  | 'rhetorical_polish'
  | 'strict_terminology';

export interface WeakStyleProposal {
  id: string;
  weakPhrase: string;
  refinedPhrase: string;
  issueType:
    | 'ركاكة أسلوبية'
    | 'حشو وتكرار'
    | 'ضعف الربط'
    | 'مخالفة نحوية وإملائية'
    | 'تعبير غير أكاديمي';
  rhetoricalRationale: string;
}

export interface ChapterTerminologyConsistencyItem {
  id: string;
  canonicalTerm: string;
  variantTermsFound: string[];
  affectedPages: number[];
  occurrencesCount: number;
  standardizationNote: string;
}

export interface LiteraryLinguisticAgentResult {
  overallScore: number;
  rhetoricScore: number;
  grammarScore: number;
  terminologyConsistencyScore: number;
  executiveCritique: string;
  weakStyleProposals: WeakStyleProposal[];
  terminologyConsistencies: ChapterTerminologyConsistencyItem[];
  polishedFullContent: string;
  usedLocalFallback?: boolean;
}

export interface AutoFormatResult {
  citationStyle: CitationStyle;
  formattedSectionTitle: string;
  formattedContent: string;
  appliedRules: string[];
  structureScore: number;
  usedLocalFallback?: boolean;
}

export interface DefenseQuestionItem {
  question: string;
  suggestedResponseAxis: string;
}

export interface ExecutiveAbstractResult {
  arabicAbstract: string;
  arabicKeywords: string[];
  englishAbstract: string;
  englishKeywords: string[];
  defenseQuestions: DefenseQuestionItem[];
  usedLocalFallback?: boolean;
}

export interface SmartCitationSuggestedSource {
  existingSourceId?: string;
  title: string;
  authors: string;
  publicationPlace?: string;
  publisherOrJournal: string;
  year: string;
  databaseProvider: string;
  doiOrUrl: string;
  language: SourceLanguage;
  isEgyptianScholar?: boolean;
  scholarAffiliation?: string;
  sourceRegion?: string;
  verificationBadge?: 'verified_doi' | 'verified_index' | 'grounded_web';
  analyticalSummary: string;
  pageRef?: string;
}

export interface SmartCitationSuggestion {
  id: string;
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  conceptTitle: string;
  targetExcerpt: string;
  rationaleArabic: string;
  relevanceScore: number;
  suggestedSource: SmartCitationSuggestedSource;
}

export interface SmartCitationScanResult {
  scannedPagesCount: number;
  extractedConcepts: string[];
  suggestions: SmartCitationSuggestion[];
  usedFallbackIndex?: boolean;
}

export type AcademicMaturityTier =
  | 'journal_grade'
  | 'thesis_standard'
  | 'needs_refinement'
  | 'draft_informal';

export interface SentenceLengthBucket {
  id: 'short' | 'medium' | 'long' | 'very_long';
  label: string;
  rangeLabel: string;
  count: number;
  percentage: number;
}

export interface DetectedLexicalHit {
  phrase: string;
  count: number;
  category: 'academic_term' | 'connector' | 'hedging' | 'ai_cliche' | 'informal';
}

export interface PageStatisticalSummary {
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  wordCount: number;
  overallScore: number;
  lexicalRichnessScore: number;
  academicToneScore: number;
  coherenceScore: number;
  structuralBalanceScore: number;
  evidenceDensityScore: number;
  sentenceCount: number;
  avgSentenceLength: number;
  footnotesCount: number;
  aiClicheCount: number;
}

export interface AcademicStatisticalMetrics {
  totalWords: number;
  uniqueWords: number;
  totalSentences: number;
  totalParagraphs: number;
  totalFootnotes: number;
  typeTokenRatioPct: number;
  guiraudRichnessIndex: number;
  complexWordRatioPct: number;
  avgSentenceLength: number;
  sentenceLengthStdDev: number;
  sentenceLengthCVPct: number;
  avgParagraphWords: number;
  academicTermsPer1k: number;
  nominalizationRatioPct: number;
  logicalConnectorsPer1k: number;
  hedgingMarkersPer1k: number;
  objectivityScorePct: number;
  citationsPer100Words: number;
  readabilityIndex: number;
  aiClicheCount: number;
  informalMarkersCount: number;
  sentenceLengthBuckets: SentenceLengthBucket[];
  sentenceLengthsSeries: number[];
  topAcademicTerms: DetectedLexicalHit[];
  topConnectors: DetectedLexicalHit[];
  detectedAiCliches: DetectedLexicalHit[];
  detectedInformalMarkers: DetectedLexicalHit[];
  scores: {
    overall: number;
    academicTone: number;
    lexicalRichness: number;
    coherence: number;
    structuralBalance: number;
    evidenceDensity: number;
  };
  maturityTier: AcademicMaturityTier;
  maturityLabel: string;
  maturityGuidance: string;
  pageBreakdown?: PageStatisticalSummary[];
}

export interface StatisticalWeaknessItem {
  metricName: string;
  severity: 'high' | 'medium' | 'low';
  observedExcerpt: string;
  diagnosisArabic: string;
  recommendationArabic: string;
}

export interface DeepStatisticalCritiqueResult {
  executiveVerdict: string;
  registerClassification: string;
  journalReadinessEstimatePct: number;
  registerStrengths: string[];
  statisticalWeaknesses: StatisticalWeaknessItem[];
  targetWeakExcerpt: string;
  upgradedSampleParagraph: string;
}

export type JournalTierId = 'q1_international' | 'arabic_peer_reviewed' | 'thesis_committee';

export type EditorialDecisionCode =
  | 'accept_as_is'
  | 'minor_revisions'
  | 'major_revisions'
  | 'resubmit_required';

export interface PeerReviewCriterionScores {
  originality: number;
  methodology: number;
  structureCoherence: number;
  literatureRigor: number;
  languageAndCitations: number;
  discussionDepth: number;
}

export interface SimulatedReviewerReport {
  reviewerId: string;
  reviewerTitle: string;
  specialtyFocus: string;
  recommendation: EditorialDecisionCode;
  recommendationLabel: string;
  score: number;
  summaryAssessment: string;
  strengths: string[];
  concerns: string[];
}

export interface StructuralImprovementItem {
  id: string;
  category:
    | 'chapter_balance'
    | 'methodology_gap'
    | 'literature_synthesis'
    | 'abstract_conclusion'
    | 'citation_compliance';
  priority: 'critical' | 'major' | 'minor';
  title: string;
  targetScope: string;
  rationaleArabic: string;
  actionableSteps: string[];
  suggestedChapterToAdd?: {
    title: string;
    objective: string;
    targetPages: number;
  };
}

export interface PeerReviewPageRevision {
  id: string;
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  reviewerTitle: string;
  priority: 'critical' | 'major' | 'minor';
  issueDescription: string;
  targetExcerpt: string;
  suggestedAcademicRevision: string;
  rebuttalTemplateArabic: string;
}

export interface PeerReviewSimulationResult {
  journalTier: JournalTierId;
  journalTierLabel: string;
  decisionCode: EditorialDecisionCode;
  decisionLabel: string;
  overallJournalScore: number;
  estimatedAcceptanceChancePct: number;
  editorLetter: string;
  criterionScores: PeerReviewCriterionScores;
  reviewers: SimulatedReviewerReport[];
  structuralImprovements: StructuralImprovementItem[];
  pageRevisions: PeerReviewPageRevision[];
}

export type QualitativeLinkingIntent =
  | 'chapter_opening'
  | 'thematic_bridge'
  | 'comparative_synthesis'
  | 'gap_framing';

export interface QualitativeSourceClassification {
  isQualitativeLikely: boolean;
  methodologyTag: string;
  confidence: 'high' | 'medium' | 'general';
  matchedSignals: string[];
}

export interface QualitativeConceptEvidence {
  sourceId: string;
  sourceTitle: string;
  authors: string;
  year?: string;
  evidenceNote: string;
}

export interface ExtractedQualitativeConcept {
  id: string;
  conceptArabic: string;
  conceptEnglish?: string;
  theoreticalDefinition: string;
  relationType: 'convergence' | 'divergence' | 'complementarity';
  relationLabel: string;
  evidenceBySource: QualitativeConceptEvidence[];
}

export interface GeneratedOpeningSentenceLink {
  id: string;
  patternLabel: string;
  openingSentence: string;
  linkedConcepts: string[];
  linkedSourceIds: string[];
  pedagogicalRationale: string;
  suggestedInsertMode: 'prepend_opening' | 'append_bridge';
}

export interface QualitativeConceptLinkResult {
  synthesisOverview: string;
  detectedMethodologyProfile: string;
  concepts: ExtractedQualitativeConcept[];
  openingSentences: GeneratedOpeningSentenceLink[];
}

export type ZoteroLibraryType = 'user' | 'group';

export interface ZoteroCollectionInfo {
  key: string;
  name: string;
  numItems: number;
}

export interface ZoteroPreviewItem {
  zoteroKey: string;
  itemType: string;
  title: string;
  authors: string;
  year: string;
  publicationPlace: string;
  publisherOrJournal: string;
  doiOrUrl: string;
  analyticalSummary: string;
  language: SourceLanguage;
  credibilityLevel: CredibilityLevel;
  tags: string[];
  collectionKeys: string[];
}

export interface ZoteroFetchResult {
  libraryType: ZoteroLibraryType;
  libraryId: string;
  libraryLabel: string;
  resolvedCollectionKey?: string;
  usedServerKey: boolean;
  collections: ZoteroCollectionInfo[];
  items: ZoteroPreviewItem[];
}

export interface MendeleyProfile {
  id: string;
  displayName: string;
  email?: string;
}

export interface MendeleyAuthStatus {
  configured: boolean;
  connected: boolean;
  profile?: MendeleyProfile;
  redirectUri: string;
}

export interface MendeleyFolderInfo {
  id: string;
  name: string;
  parentId?: string;
}

export interface MendeleyPreviewItem {
  mendeleyId: string;
  itemType: string;
  title: string;
  authors: string;
  year: string;
  publicationPlace: string;
  publisherOrJournal: string;
  doiOrUrl: string;
  analyticalSummary: string;
  language: SourceLanguage;
  credibilityLevel: CredibilityLevel;
  tags: string[];
  folderIds: string[];
}

export interface MendeleyLibraryResult {
  libraryLabel: string;
  profile?: MendeleyProfile;
  usedOAuth: boolean;
  folders: MendeleyFolderInfo[];
  items: MendeleyPreviewItem[];
}

export interface OverusedCitationOccurrence {
  pageId: string;
  chapterId: string;
  pageNumber: number;
  footnoteIndex: number;
  sourceLocation: 'footnote' | 'inline';
  excerpt: string;
}

export interface AlternativeSourceSuggestion {
  kind: 'library' | 'discovered';
  existingSourceId?: string;
  title: string;
  authors: string;
  year?: string;
  publicationPlace?: string;
  publisherOrJournal: string;
  databaseProvider: string;
  doiOrUrl: string;
  language: SourceLanguage;
  credibilityLevel: CredibilityLevel;
  analyticalSummary: string;
  diversityRationale: string;
}

export interface OverusedCitationAlert {
  canonicalKey: string;
  sourceId?: string;
  title: string;
  authors: string;
  year?: string;
  language: SourceLanguage;
  publisherOrJournal?: string;
  publicationPlace?: string;
  citationCount: number;
  occurrences: OverusedCitationOccurrence[];
  libraryAlternatives: AlternativeSourceSuggestion[];
}

export interface AlternativeSourcesResponse {
  alternatives: AlternativeSourceSuggestion[];
  searchSummary: string;
}

export interface NearLimitCitationWarning {
  canonicalKey: string;
  sourceId?: string;
  title: string;
  authors: string;
  citationCount: number;
  pageNumbers: number[];
}

export interface CitationMonitorSummary {
  overusedAlerts: OverusedCitationAlert[];
  nearLimitSources: NearLimitCitationWarning[];
  totalUniqueReferencesUsed: number;
  totalCitationsAnalyzed: number;
}

export type ConceptOverlapType = 'definitional_repeat' | 'idea_overlap' | 'thematic_redundancy';

export interface ConceptOverlapItem {
  id: string;
  overlapType: ConceptOverlapType;
  severity: 'high' | 'medium';
  similarityScore: number;
  sharedConcepts: string[];
  currentExcerpt: string;
  currentPageId: string;
  currentPageNumber: number;
  previousChapterId: string;
  previousChapterOrder: number;
  previousChapterTitle: string;
  previousPageId: string;
  previousPageNumber: number;
  previousExcerpt: string;
  logicalFlowSuggestion: string;
  sourceEngine: 'realtime' | 'semantic_ai';
}

export interface RecurringConceptCluster {
  conceptLabel: string;
  currentOccurrences: number;
  previousOccurrences: number;
  previousChapters: Array<{ chapterOrder: number; chapterTitle: string; pageNumber: number }>;
}

export interface ConceptOverlapMonitorResult {
  activeChapterId: string;
  activeChapterOrder: number;
  activeChapterTitle: string;
  precedingChaptersCount: number;
  overlaps: ConceptOverlapItem[];
  recurringConcepts: RecurringConceptCluster[];
  logicalContinuityScore: number;
}

export interface ConceptOverlapRewriteOption {
  strategyLabel: string;
  rationale: string;
  rewrittenText: string;
}

export interface ConceptOverlapResolveResponse {
  action: 'deep_scan' | 'rewrite_progression';
  deepOverlaps?: Array<{
    overlapType: ConceptOverlapType;
    severity: 'high' | 'medium';
    similarityScore: number;
    sharedConcepts: string[];
    currentExcerpt: string;
    previousChapterOrder: number;
    previousChapterTitle: string;
    previousExcerpt: string;
    logicalFlowSuggestion: string;
  }>;
  progressionRoadmap?: string;
  rewriteOptions?: ConceptOverlapRewriteOption[];
}

export type ConsistencyAlertType =
  | 'thesis_conflict'
  | 'unjustified_repetition'
  | 'conceptual_drift';

export type ConceptConsistencyStatus =
  | 'coherent'
  | 'thesis_conflict'
  | 'unjustified_repetition'
  | 'conceptual_drift';

export interface LogicalConsistencyAlert {
  id: string;
  alertType: ConsistencyAlertType;
  severity: 'critical' | 'warning';
  conceptLabel: string;
  similarityScore: number;
  partAChapterId: string;
  partAChapterOrder: number;
  partAChapterTitle: string;
  partAPageId: string;
  partAPageNumber: number;
  partAExcerpt: string;
  partAStanceLabel?: string;
  partBChapterId: string;
  partBChapterOrder: number;
  partBChapterTitle: string;
  partBPageId: string;
  partBPageNumber: number;
  partBExcerpt: string;
  partBStanceLabel?: string;
  diagnosisArabic: string;
  resolutionGuidanceArabic: string;
  sourceEngine: 'realtime' | 'semantic_ai';
}

export interface KeyConceptChapterAppearance {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  pageNumber: number;
  pageId: string;
  occurrences: number;
  dominantStance: 'affirmative' | 'critical_negating' | 'analytical_neutral';
  sampleExcerpt: string;
}

export interface KeyConceptCrossChapterRow {
  conceptKey: string;
  conceptLabel: string;
  totalOccurrences: number;
  chaptersCount: number;
  consistencyStatus: ConceptConsistencyStatus;
  appearances: KeyConceptChapterAppearance[];
}

export interface LogicalConsistencyReport {
  overallConsistencyScore: number;
  thesisConflictsCount: number;
  unjustifiedRepetitionsCount: number;
  conceptualDriftsCount: number;
  analyzedChaptersCount: number;
  analyzedConcepts: KeyConceptCrossChapterRow[];
  alerts: LogicalConsistencyAlert[];
}

export interface ConsistencyReconcileOption {
  targetPart: 'part_a' | 'part_b';
  strategyLabel: string;
  rationale: string;
  rewrittenText: string;
}

export interface LogicalConsistencyDeepAuditResponse {
  overallConsistencyScore: number;
  executiveSummary: string;
  keyThesesEvaluated: string[];
  deepAlerts: Array<{
    alertType: ConsistencyAlertType;
    severity: 'critical' | 'warning';
    conceptLabel: string;
    partAChapterOrder: number;
    partAChapterTitle: string;
    partAExcerpt: string;
    partBChapterOrder: number;
    partBChapterTitle: string;
    partBExcerpt: string;
    diagnosisArabic: string;
    resolutionGuidanceArabic: string;
  }>;
}

export interface LogicalConsistencyReconcileResponse {
  options: ConsistencyReconcileOption[];
}

export type VersionEditOrigin =
  | 'manual'
  | 'ai_authoring'
  | 'ai_rephrase'
  | 'ai_correction'
  | 'ai_autoformat'
  | 'ai_rewrite'
  | 'restore';

export interface ChapterVersion {
  id: string;
  ownerId: string;
  projectId: string;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  versionNumber: number;
  label: string;
  editOrigin: VersionEditOrigin;
  isAiEdit: boolean;
  aiFeatureName?: string;
  targetPageId?: string;
  targetPageNumber?: number;
  snapshotText: string;
  aiModifiedSegments: string[];
  wordCount: number;
  avgLinguisticScore?: number;
  avgHumanityScore?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EvidencePackRecord {
  key: string;
  record_id: string;
  title: string;
  authors: string;
  year: string;
  publicationPlace: string;
  publisherOrJournal: string;
  doiOrUrl: string;
  abstract: string;
  keyQuotes: KeyQuote[];
  hasFullText: boolean;
  verifiedAutomatically: boolean;
  approved_by_owner_despite_unverified: boolean;
}

export interface EvidencePack {
  records: EvidencePackRecord[];
  record_ids: string[];
  unverifiedApprovedKeys: string[];
}

export interface EvidenceAuditRequest {
  text: string;
  record_ids: string[];
  evidence_pack?: EvidencePackRecord[];
  strict_mode?: boolean;
  deepCheck?: boolean;
}

export type EvidenceAuditViolationCode =
  | 'EMPTY_TEXT'
  | 'UNATTRIBUTED_CITATION_KEY'
  | 'UNKNOWN_RECORD_ID'
  | 'HALLUCINATED_DOI_OR_URL'
  | 'MISSING_EVIDENCE_ATTRIBUTION'
  | 'UNDECLARED_UNVERIFIED_SOURCE'
  | 'MODIFIED_VERBATIM_QUOTE'
  | 'UNVERIFIED_AUTHOR_OR_YEAR'
  | 'INFERRED_UNPROVIDED_CONTENT'
  | 'CLARIFICATION_REQUIRED';

export interface EvidenceAuditViolation {
  code: EvidenceAuditViolationCode;
  severity: 'critical' | 'warning';
  messageAr: string;
  excerpt?: string;
}

export interface EvidenceAuditResponse {
  passed: boolean;
  status: 'passed' | 'blocked_failed_audit' | 'needs_clarification';
  record_ids: string[];
  referenced_keys: string[];
  missing_attribution_claims: string[];
  detected_dois_or_urls: string[];
  unverified_disclosure_ok: boolean;
  needs_clarification: boolean;
  clarification_question?: string;
  violations: EvidenceAuditViolation[];
  summaryAr: string;
  auditedAt: string;
}

export interface EvidenceAutoFixRequest {
  text: string;
  record_ids: string[];
  evidence_pack?: EvidencePackRecord[];
  violations?: EvidenceAuditViolation[];
  clarification_reply?: string;
  strict_mode?: boolean;
}

export interface EvidenceAutoFixResponse {
  fixedText: string;
  audit: EvidenceAuditResponse;
  appliedFixesAr: string[];
  usedAiRepair: boolean;
}

// ============================================================
// Smart Research Assistant (Executive Summaries & Research Gaps)
// ============================================================

export type ResearchGapSeverity = 'critical' | 'moderate' | 'minor';

export type ResearchGapCategory =
  | 'theoretical'
  | 'methodological'
  | 'empirical'
  | 'citation_evidence'
  | 'structural';

export interface ChapterKeyFinding {
  id: string;
  title: string;
  detail: string;
  evidenceBasis: string;
  strength: 'high' | 'moderate';
}

export interface ChapterResearchGap {
  id: string;
  category: ResearchGapCategory;
  categoryLabel: string;
  severity: ResearchGapSeverity;
  gapTitle: string;
  description: string;
  recommendedAction: string;
  suggestedNextSection: string;
}

export interface CompletedChapterExecutiveBrief {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  completionReason: 'audited_status' | 'target_pages_reached' | 'manual_analysis';
  draftedPagesCount: number;
  targetPagesCount: number;
  totalWords: number;
  footnotesCount: number;
  executiveSummary: string;
  keyFindings: ChapterKeyFinding[];
  researchGaps: ChapterResearchGap[];
  objectiveAlignmentPct: number;
  alignmentNotes: string;
  nextStepRecommendation: string;
  generatedAt: string;
  contentFingerprint: string;
}

// ============================================================
// Conclusions Analyzer (Logical Coherence & Hypotheses Alignment)
// ============================================================

export type LogicalLinkStatus = 'aligned' | 'partial' | 'weak_link' | 'contradictory';

export interface HypothesisPremiseNode {
  id: string;
  label: string;
  statement: string;
  sourceOrigin: 'outline' | 'intro_chapter' | 'user_custom';
}

export interface ConclusionHypothesisLink {
  id: string;
  conclusionTitle: string;
  conclusionExcerpt: string;
  hypothesisLabel: string;
  hypothesisStatement: string;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  pageId: string;
  pageNumber: number;
  linkStatus: LogicalLinkStatus;
  logicalScore: number;
  premiseConsistencyAnalysis: string;
  logicalFlawOrGap: string;
  academicRevisionSuggestion: string;
  revisionRationale: string;
}

export interface UnaddressedHypothesisItem {
  hypothesisLabel: string;
  statement: string;
  recommendation: string;
}

export interface ConclusionsAnalysisReport {
  overallLogicalCoherencePct: number;
  methodologyVerdict: string;
  extractedPremises: HypothesisPremiseNode[];
  links: ConclusionHypothesisLink[];
  unaddressedHypotheses: UnaddressedHypothesisItem[];
  analyzedAt: string;
  manuscriptFingerprint: string;
}

// ============================================================
// Academic Recommender Engine (Knowledge Gaps -> Verified Sources)
// ============================================================

export interface RecommendationKnowledgeGap {
  id: string;
  title: string;
  description: string;
  origin: 'conclusions_analyzer' | 'chapter_diagnosis';
  severity: 'high' | 'moderate';
  relatedHypothesis?: string;
  searchQueryAr: string;
  searchQueryEn: string;
  googleScholarUrl: string;
}

export interface AcademicSourceRecommendation {
  id: string;
  gapId: string;
  gapTitle: string;
  title: string;
  authors: string;
  year: string;
  publicationPlace: string;
  publisherOrJournal: string;
  databaseProvider: string;
  doiOrUrl: string;
  googleScholarLookupUrl: string;
  abstractText: string;
  language: 'ar' | 'foreign';
  citationCount?: number;
  credibilityLevel: 'peer_reviewed' | 'institutional' | 'preprint';
  relevanceScore: number;
  whyRelevantArabic: string;
  suggestedIntegrationNote: string;
}

export interface AcademicRecommendationReport {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  chapterFocusSummary: string;
  detectedGaps: RecommendationKnowledgeGap[];
  recommendations: AcademicSourceRecommendation[];
  databasesQueried: string[];
  analyzedAt: string;
  chapterFingerprint: string;
}

// ============================================================
// Academic Research Assistant Engine (Completed Chapters -> DB)
// ============================================================

export type RepositoryKind = 'database' | 'university' | 'library' | 'heritage';

export interface AcademicAssistantGap {
  id: string;
  title: string;
  description: string;
  gapType: 'citation_deficit' | 'comparative_literature' | 'methodological' | 'heritage_origin' | 'empirical_support';
  targetPageId: string;
  targetPageNumber: number;
  chapterExcerpt: string;
  searchQueryAr: string;
  searchQueryEn: string;
}

export interface AcademicAssistantSourceProposal {
  id: string;
  gapId: string;
  gapTitle: string;
  targetPageId: string;
  targetPageNumber: number;
  title: string;
  authors: string;
  year: string;
  publicationPlace: string;
  publisherOrJournal: string;
  databaseProvider: string;
  repositoryKind: RepositoryKind;
  doiOrUrl: string;
  googleScholarUrl: string;
  abstractText: string;
  language: 'ar' | 'foreign';
  citationCount?: number;
  credibilityLevel: 'peer_reviewed' | 'institutional' | 'preprint' | 'uploaded_primary';
  relevanceScore: number;
  gapCompletionRationale: string;
  suggestedFootnoteContext: string;
}

export interface AcademicAssistantChapterScan {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  draftedPagesCount: number;
  footnotesCount: number;
  chapterAssessment: string;
  gaps: AcademicAssistantGap[];
  proposedSources: AcademicAssistantSourceProposal[];
  repositoriesQueried: string[];
  scannedAt: string;
  chapterFingerprint: string;
}

// ============================================================
// Scientific Plagiarism Detector (Live Published DB Comparison)
// ============================================================

export type PlagiarismScanScope = 'current_page' | 'selected_chapter' | 'all_pages';
export type PlagiarismMatchType = 'exact_overlap' | 'near_verbatim' | 'paraphrase_similarity';

export interface PlagiarismMatchedSource {
  id: string;
  title: string;
  authors: string;
  year: string;
  publisherOrJournal: string;
  databaseProvider: string;
  doiOrUrl: string;
  abstractSnippet: string;
  language: 'ar' | 'foreign';
  similarityPct: number;
  matchedFindingsCount: number;
  isAlreadyInLibrary: boolean;
}

export interface PlagiarismSentenceFinding {
  id: string;
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  manuscriptExcerpt: string;
  matchedSourceId: string;
  matchedSourceTitle: string;
  matchedSourceAuthors: string;
  matchedSourceYear: string;
  matchedPublisherOrJournal: string;
  matchedDatabase: string;
  matchedDoiOrUrl: string;
  matchedExcerpt: string;
  matchedLanguage: 'ar' | 'foreign';
  matchType: PlagiarismMatchType;
  sentenceSimilarityPct: number;
  isProperlyCited: boolean;
  isAlreadyInLibrary: boolean;
  recommendedCitationArabic: string;
}

export interface PlagiarismPageBreakdown {
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  wordCount: number;
  similarityPct: number;
  unattributedSimilarityPct: number;
  properlyCitedPct: number;
  findingsCount: number;
}

export interface PlagiarismScanReport {
  scope: PlagiarismScanScope;
  scannedPagesCount: number;
  totalWordsScanned: number;
  overallSimilarityPct: number;
  originalityPct: number;
  citedSimilarityPct: number;
  unattributedSimilarityPct: number;
  verdictLevel: 'original' | 'acceptable_with_citations' | 'needs_paraphrase' | 'high_similarity';
  verdictLabelAr: string;
  verdictSummaryAr: string;
  databasesQueried: string[];
  matchedSources: PlagiarismMatchedSource[];
  findings: PlagiarismSentenceFinding[];
  pageBreakdown: PlagiarismPageBreakdown[];
  scannedAt: string;
}

// ============================================================
// Compliance Review Mode (Per-Paragraph Citation Alerts & Quick Fixes)
// ============================================================

export type ComplianceIssueCategory =
  | 'unsupported_claim'
  | 'style_syntax_mismatch'
  | 'quote_missing_page'
  | 'footnote_format_mismatch'
  | 'footnote_limit_or_duplicate'
  | 'unverified_source_notice';

export type ComplianceQuickFixActionKind =
  | 'convert_inline_to_style'
  | 'normalize_arabic_citation_punctuation'
  | 'attach_library_citation'
  | 'attach_existing_footnote_marker'
  | 'append_quote_page_ref'
  | 'normalize_page_footnotes'
  | 'append_unverified_disclosure';

export interface ComplianceQuickFixOption {
  id: string;
  label: string;
  actionKind: ComplianceQuickFixActionKind;
  targetSourceId?: string;
  targetFootnoteIndex?: number;
  rawMatch?: string;
}

export interface ParagraphComplianceAlert {
  id: string;
  paragraphIndex: number;
  category: ComplianceIssueCategory;
  severity: 'critical' | 'warning';
  titleAr: string;
  descriptionAr: string;
  offendingExcerpt?: string;
  quickFixes: ComplianceQuickFixOption[];
}

export interface PageComplianceReviewSummary {
  pageId: string;
  citationStyle: CitationStyle;
  totalParagraphsEvaluated: number;
  compliantParagraphsCount: number;
  flaggedParagraphsCount: number;
  criticalCount: number;
  warningCount: number;
  alertsByParagraphIndex: Record<number, ParagraphComplianceAlert[]>;
  isFullyCompliant: boolean;
}

// ============================================================
// Automatic Chapter Abstract Summarizer (مساعد التلخيص التلقائي)
// ============================================================

export type ChapterAbstractLengthPreset =
  | 'concise'
  | 'standard'
  | 'comprehensive'
  | 'custom';

export interface ChapterAbstractCoverageCheck {
  coversCentralThesis: boolean;
  coversKeyResults: boolean;
  coversMethodology: boolean;
  groundedPagesCount: number;
  targetWordRange: [number, number];
}

export interface ChapterExecutiveAbstractItem {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  lengthPreset: ChapterAbstractLengthPreset;
  targetWords: number;
  actualWords: number;
  abstractAr: string;
  abstractEn?: string;
  centralThesis: string;
  keyResults: string[];
  methodologyNote: string;
  keywordsAr: string[];
  coverage: ChapterAbstractCoverageCheck;
  chapterFingerprint: string;
  generatedAt: string;
  usedLocalFallback?: boolean;
}

// ============================================================
// Search Engine AI Orchestrator & Cross-Tool Automation Bridge
// ============================================================

export type StudioAiToolId =
  | 'editor'
  | 'smart_research'
  | 'conclusions'
  | 'recommender'
  | 'assistant_engine'
  | 'plagiarism'
  | 'auto_summarizer'
  | 'knowledge_coverage'
  | 'consistency'
  | 'peer_review'
  | 'qualitative_linker'
  | 'analytics'
  | 'readiness'
  | 'inspector_assistant'
  | 'inspector_citations'
  | 'inspector_audit'
  | 'linguistic_agent'
  | 'academic_review'
  | 'glossary_extractor'
  | 'cognitive_map'
  | 'quote_verifier'
  | 'narrative_flow';

export type SearchOrchestratorPipelineMode =
  | 'full_automation'
  | 'gap_and_recommend'
  | 'draft_and_cite';

export interface SearchOrchestratorStep {
  id: string;
  stepNumber: number;
  elementNameAr: string;
  connectedToolsAr: string;
  status: 'completed' | 'skipped' | 'warning';
  durationMs: number;
  summaryAr: string;
  itemsProcessed: number;
}

export interface SearchOrchestratorToolHandoff {
  toolId: StudioAiToolId;
  toolLabelAr: string;
  roleInChainAr: string;
  recommendedActionAr: string;
  priority: 'high' | 'medium';
  prefillQuery: string;
}

export interface SearchOrchestratorFootnoteRef {
  marker: string;
  sourceTitle: string;
  citationText: string;
  doiOrUrl: string;
}

export interface SearchOrchestratorResult {
  goalQuery: string;
  arQuery: string;
  enQuery: string;
  activatedScopes: string[];
  agentSteps: SearchOrchestratorStep[];
  results: SearchResultItem[];
  groundingLinks: Array<{ uri?: string; title?: string }>;
  executiveSynthesisAr: string;
  detectedResearchGaps: string[];
  readyCitationParagraph: string;
  recommendedFootnoteRefs: SearchOrchestratorFootnoteRef[];
  toolHandoffs: SearchOrchestratorToolHandoff[];
  balanceStats: {
    total: number;
    arabicCount: number;
    foreignCount: number;
    arabicPct: number;
    egyptianCount: number;
    distinctPlacesCount: number;
  };
  executedAt: string;
  usedFallbackModel?: boolean;
}

export interface SearchEngineHandoffContext {
  query: string;
  scope?: string;
  sourceToolId?: StudioAiToolId;
  sourceToolLabelAr?: string;
  chapterId?: string;
  chapterTitle?: string;
  autoRunOrchestrator?: boolean;
  specialty?: string;
  egyptianProfessorsOnly?: boolean;
}

export interface StudioToolHandoffContext {
  targetToolId: StudioAiToolId;
  fromSearchQuery: string;
  synthesisSummary?: string;
  readyParagraph?: string;
  detectedGaps?: string[];
  discoveredSourceTitles?: string[];
}

export type ReferenceVerificationStatus = 'verified' | 'needs_completion' | 'unverified';

export interface ReferenceVerificationItem {
  sourceId: string;
  title: string;
  authors: string;
  year: string;
  doiOrUrl: string;
  status: ReferenceVerificationStatus;
  missingFields: string[];
  tagText: string;
  citedPageNumbers: number[];
}

export interface FormattingQaCheck {
  id: string;
  labelAr: string;
  passed: boolean;
  detailAr: string;
}

export interface FormattingWorkflowPhase {
  phaseNumber: number;
  titleAr: string;
  status: 'completed' | 'attention';
  summaryAr: string;
}

export interface ReferenceVerificationReport {
  generatedAt: string;
  activeStyle: CitationStyle;
  targetInstitutionGuide: string;
  totalCitedCount: number;
  totalLibrarySourcesCount: number;
  verifiedCount: number;
  needsCompletionCount: number;
  unverifiedCount: number;
  unmatchedCitationsCount: number;
  unmatchedCitationLocations: Array<{ pageNumber: number; marker: string; reason: string }>;
  duplicateCount: number;
  duplicateTitles: string[];
  verifiedLinks: Array<{ sourceId: string; title: string; doiOrUrl: string }>;
  items: ReferenceVerificationItem[];
  qaChecklist: FormattingQaCheck[];
  workflowPhases: FormattingWorkflowPhase[];
  contentPreservedConfirmed: boolean;
}

// ============================================================
// Academic Review Simulator (Pre-Export Chapter Institutional Audit)
// ============================================================

export type InstitutionReviewStandardId =
  | 'ain_shams'
  | 'cairo_university'
  | 'al_azhar'
  | 'ksu_gulf'
  | 'international_apa_scopus'
  | 'custom';

export interface AcademicReviewCitationWeakness {
  id: string;
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  severity: 'critical' | 'warning';
  category:
    | 'حاشية ناقصة'
    | 'تجاوز حد المراجع'
    | 'ادعاء بلا عزو'
    | 'تكرار مرجع'
    | 'عدم اتساق النمط';
  excerpt: string;
  issueDescriptionAr: string;
  remediationSuggestionAr: string;
}

export interface AcademicReviewArgumentGap {
  id: string;
  pageId: string;
  pageNumber: number;
  sectionTitle: string;
  severity: 'critical' | 'warning';
  gapType:
    | 'حجة غير مبرهنة'
    | 'سرد وصفي دون تحليل'
    | 'قفزة استنتاجية'
    | 'غياب الرأي المقابل'
    | 'ضعف الربط بالفرضية';
  targetExcerpt: string;
  analysisAr: string;
  strengtheningSuggestionAr: string;
  suggestedRevisedExcerpt?: string;
}

export interface AcademicReviewCriterionEvaluation {
  id: string;
  criterionTitle: string;
  score: number;
  status: 'compliant' | 'needs_attention' | 'non_compliant';
  observationAr: string;
}

export interface AcademicReviewSimulationResult {
  chapterId: string;
  chapterTitle: string;
  standardId: InstitutionReviewStandardId;
  standardLabel: string;
  preExportVerdict:
    | 'ready_for_export'
    | 'minor_revisions_before_export'
    | 'blocked_until_revised';
  verdictLabelAr: string;
  overallReadinessScore: number;
  documentationScore: number;
  argumentRigourScore: number;
  institutionalComplianceScore: number;
  executiveVerdictSummaryAr: string;
  criteriaEvaluations: AcademicReviewCriterionEvaluation[];
  citationWeaknesses: AcademicReviewCitationWeakness[];
  argumentGaps: AcademicReviewArgumentGap[];
  preExportChecklist: Array<{
    id: string;
    labelAr: string;
    passed: boolean;
    detailAr: string;
  }>;
  reviewedAt: string;
  usedLocalFallback?: boolean;
}

// ============================================================
// Academic Terminology Extractor & Auto-Glossary Appendix
// ============================================================

export type GlossarySortMode =
  | 'arabic_first'
  | 'english_first'
  | 'unified_alphabetical';

export interface AcademicGlossaryEntry {
  id: string;
  termAr: string;
  termEn?: string;
  alphabetLetter: string;
  category:
    | 'مفهوم نظري'
    | 'مصطلح منهجي'
    | 'إجراء تطبيقي'
    | 'مصطلح تخصصي';
  definition: string;
  sourceId?: string;
  sourceCitation: string;
  isVerifiedSourceBacked: boolean;
  occurrencePages: number[];
  chapterTitles: string[];
}

export interface AcademicGlossaryExtractionResult {
  projectId: string;
  projectTitle: string;
  sortMode: GlossarySortMode;
  entries: AcademicGlossaryEntry[];
  scannedPagesCount: number;
  scannedSourcesCount: number;
  verifiedBackedCount: number;
  contextualCount: number;
  generatedAt: string;
  usedLocalFallback?: boolean;
}

// ============================================================
// Cognitive Map Network Graph (Interrelationships & Semantic Distances)
// ============================================================

export type CognitiveMapGranularity = 'sections' | 'chapters';

export type CognitiveMapLinkType =
  | 'strong_interrelation'
  | 'thematic_overlap'
  | 'citation_bridge'
  | 'missing_link';

export interface CognitiveMapNode {
  id: string;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  pageId?: string;
  pageNumber?: number;
  title: string;
  wordCount: number;
  footnotesCount: number;
  keyConcepts: string[];
  footnoteSourceIds: string[];
  centralityScore: number; // 0..100
  degreeCount: number;
  clusterId: number;
  status: 'well_connected' | 'high_overlap' | 'isolated';
}

export interface CognitiveMapEdge {
  id: string;
  sourceId: string;
  targetId: string;
  linkType: CognitiveMapLinkType;
  semanticSimilarity: number; // 0..1
  semanticDistance: number; // 0..1 (1 - similarity)
  citationOverlapCount: number;
  sharedConcepts: string[];
  rationaleAr: string;
  bridgeSuggestionAr?: string;
  bridgeExcerptDraft?: string;
}

export interface CognitiveMapAiEdgeSuggestion {
  sourceId: string;
  targetId: string;
  linkType: CognitiveMapLinkType;
  refinedSemanticSimilarity?: number;
  rationaleAr: string;
  bridgeSuggestionAr?: string;
  bridgeExcerptDraft?: string;
}

export interface CognitiveMapAiEnrichment {
  executiveDiagnosisAr: string;
  suggestions: CognitiveMapAiEdgeSuggestion[];
  analyzedAt: string;
}

export interface CognitiveMapGraphData {
  projectId: string;
  granularity: CognitiveMapGranularity;
  nodes: CognitiveMapNode[];
  edges: CognitiveMapEdge[];
  strongLinkCount: number;
  overlapCount: number;
  missingLinkCount: number;
  citationBridgeCount: number;
  averageSemanticDistance: number;
  networkDensityPct: number;
  executiveDiagnosisAr: string;
}

// ============================================================
// Narrative Flow & Semantic Transition Analysis
// ============================================================

export type NarrativeTransitionStatus = 'smooth' | 'moderate_shift' | 'abrupt_jump';
export type NarrativeFlowScope = 'chapters' | 'sections';

export interface NarrativeFlowChapterNode {
  id: string;
  chapterId: string;
  chapterOrder: number;
  title: string;
  pageId?: string;
  pageNumber?: number;
  wordCount: number;
  keyConcepts: string[];
  incomingDistance: number | null;
  incomingStatus?: NarrativeTransitionStatus;
}

export interface NarrativeTransitionStep {
  id: string;
  index: number;
  fromId: string;
  toId: string;
  fromChapterId: string;
  toChapterId: string;
  fromChapterOrder: number;
  toChapterOrder: number;
  fromTitle: string;
  toTitle: string;
  fromPageId?: string;
  toPageId?: string;
  fromPageNumber?: number;
  toPageNumber?: number;
  semanticSimilarity: number; // 0..1
  semanticDistance: number; // 0..1
  boundarySimilarity: number; // 0..1 (closing -> opening boundary)
  hasTransitionMarker: boolean;
  status: NarrativeTransitionStatus;
  sharedConcepts: string[];
  droppedConcepts: string[];
  introducedConcepts: string[];
  alertTitleAr: string;
  diagnosisAr: string;
  suggestedBridgeAr?: string;
  bridgeParagraphDraft?: string;
}

export interface NarrativeFlowAiSuggestion {
  transitionId: string;
  fromChapterOrder: number;
  toChapterOrder: number;
  status: NarrativeTransitionStatus;
  illogicalRiskReasonAr: string;
  recommendedBridgeAr: string;
  bridgeParagraphDraft: string;
}

export interface NarrativeFlowAiReport {
  executiveSummaryAr: string;
  suggestions: NarrativeFlowAiSuggestion[];
  analyzedAt: string;
}

export interface NarrativeFlowAnalysisResult {
  projectId: string;
  scope: NarrativeFlowScope;
  nodes: NarrativeFlowChapterNode[];
  transitions: NarrativeTransitionStep[];
  coherenceScore: number; // 0..100
  averageSemanticDistance: number; // 0..1
  abruptJumpsCount: number;
  moderateShiftsCount: number;
  weakestTransitionId: string | null;
  summaryDiagnosisAr: string;
}

// ============================================================
// Quote Verification Agent (Direct Quote vs Library Reference)
// ============================================================

export type QuoteDiscrepancyType =
  | 'verified_exact'
  | 'text_mismatch'
  | 'meaning_or_year_conflict'
  | 'author_mismatch'
  | 'page_ref_mismatch'
  | 'wrong_source_attribution'
  | 'unlinked_quote';

export type QuoteDiscrepancySeverity = 'critical' | 'warning' | 'verified';

export interface QuoteVerificationFinding {
  id: string;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  pageId: string;
  pageNumber: number;
  paragraphIndex: number;
  quoteText: string;
  surroundingContext: string;
  inlineAuthorMention?: string;
  inlineYearMention?: string;
  inlinePageRefMention?: string;
  linkedFootnoteMarker?: string;
  linkedFootnoteText?: string;
  matchedSourceId?: string;
  matchedSourceTitle?: string;
  matchedSourceAuthors?: string;
  matchedSourceYear?: string;
  libraryRecordedQuote?: string;
  libraryRecordedPageRef?: string;
  libraryHasTextRecord: boolean;
  betterMatchingSourceId?: string;
  betterMatchingSourceTitle?: string;
  textSimilarityPct: number; // 0..100, or -1 if library source has no saved text
  discrepancyType: QuoteDiscrepancyType;
  severity: QuoteDiscrepancySeverity;
  issueTitleAr: string;
  issueDetailsAr: string;
  suggestedCorrectedQuote?: string;
  suggestedCorrectedFootnoteText?: string;
  suggestedCorrectedPageRef?: string;
}

export interface QuoteVerificationAiFinding {
  findingId: string;
  verdict: 'confirmed_conflict' | 'subtle_distortion' | 'verified_paraphrase' | 'verified_exact';
  discrepancyExplanationAr: string;
  suggestedCorrectedQuote?: string;
  suggestedCorrectedFootnoteText?: string;
  suggestedCorrectedPageRef?: string;
}

export interface QuoteVerificationAiResult {
  summaryAr: string;
  findings: QuoteVerificationAiFinding[];
  analyzedAt: string;
}

export interface QuoteVerificationReport {
  findings: QuoteVerificationFinding[];
  totalQuotesScanned: number;
  verifiedCount: number;
  conflictsCount: number;
  criticalConflictsCount: number;
  unlinkedCount: number;
  integrityScorePct: number;
}
