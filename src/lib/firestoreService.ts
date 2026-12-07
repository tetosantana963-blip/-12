import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  ChapterStatus,
  ChapterVersion,
  CitationStyle,
  CodeDiagnostic,
  DocumentType,
  FootnoteItem,
  KeyQuote,
  ManuscriptPage,
  VersionEditOrigin,
} from '../types/academic';
import {
  extractProfileConfig,
  resolveFormattingProfile,
} from './academicFormatting';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

export async function ensureUserProfile(user: User, preferredCitationStyle: CitationStyle = 'arabic_academic') {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || 'باحث أكاديمي').slice(0, 160),
        email: (user.email || '').slice(0, 254),
        photoURL: (user.photoURL || '').slice(0, 600),
        preferredCitationStyle,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: (user.displayName || 'باحث أكاديمي').slice(0, 160),
        photoURL: (user.photoURL || '').slice(0, 600),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeProjects(
  uid: string,
  onData: (projects: AcademicProject[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'projects';
  const q = query(collection(db, 'projects'), where('ownerId', '==', uid), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AcademicProject, 'id'>) }));
      onData(rows);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createProject(
  uid: string,
  input: {
    title: string;
    subtitle?: string;
    authorName: string;
    institution?: string;
    field: string;
    documentType: DocumentType;
    citationStyle: CitationStyle;
    targetPages: number;
  }
): Promise<string> {
  const projectId = generateSafeId('proj');
  const path = `projects/${projectId}`;
  const defaultProfile = extractProfileConfig(resolveFormattingProfile(input.citationStyle));
  try {
    await setDoc(doc(db, 'projects', projectId), {
      ownerId: uid,
      title: input.title.trim().slice(0, 300),
      subtitle: (input.subtitle || '').trim().slice(0, 400),
      authorName: input.authorName.trim().slice(0, 200),
      institution: (input.institution || '').trim().slice(0, 250),
      field: input.field.trim().slice(0, 120),
      documentType: input.documentType,
      citationStyle: input.citationStyle,
      targetPages: Math.max(1, Math.min(2000, Math.round(input.targetPages))),
      status: 'draft',
      outlineSummary: '',
      formattingConfig: defaultProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return projectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProjectFields(
  projectId: string,
  fields: Partial<
    Pick<
      AcademicProject,
      | 'title'
      | 'subtitle'
      | 'authorName'
      | 'institution'
      | 'field'
      | 'citationStyle'
      | 'targetPages'
      | 'outlineSummary'
      | 'formattingConfig'
    >
  >
) {
  const path = `projects/${projectId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (fields.title !== undefined) clean.title = fields.title.slice(0, 300);
    if (fields.subtitle !== undefined) clean.subtitle = fields.subtitle.slice(0, 400);
    if (fields.authorName !== undefined) clean.authorName = fields.authorName.slice(0, 200);
    if (fields.institution !== undefined) clean.institution = fields.institution.slice(0, 250);
    if (fields.field !== undefined) clean.field = fields.field.slice(0, 120);
    if (fields.citationStyle !== undefined) clean.citationStyle = fields.citationStyle;
    if (fields.targetPages !== undefined) clean.targetPages = Math.max(1, Math.min(2000, Math.round(fields.targetPages)));
    if (fields.outlineSummary !== undefined) clean.outlineSummary = fields.outlineSummary.slice(0, 12000);
    if (fields.formattingConfig !== undefined) {
      const cfg = fields.formattingConfig;
      clean.formattingConfig = {
        presetStyle: cfg.presetStyle,
        marginTopCm: Math.max(0.5, Math.min(6.0, Number(cfg.marginTopCm))),
        marginBottomCm: Math.max(0.5, Math.min(6.0, Number(cfg.marginBottomCm))),
        marginRightCm: Math.max(0.5, Math.min(6.0, Number(cfg.marginRightCm))),
        marginLeftCm: Math.max(0.5, Math.min(6.0, Number(cfg.marginLeftCm))),
        firstLineIndentCm: Math.max(0, Math.min(4.0, Number(cfg.firstLineIndentCm))),
        hangingIndentCm: Math.max(0, Math.min(4.0, Number(cfg.hangingIndentCm))),
        fontFamily: String(cfg.fontFamily || 'Amiri').slice(0, 120),
        fontSizePt: Math.max(9, Math.min(20, Number(cfg.fontSizePt))),
        lineSpacing: Math.max(1.0, Math.min(3.0, Number(cfg.lineSpacing))),
        alignment: cfg.alignment === 'start' ? 'start' : 'justify',
        headingAlignment: cfg.headingAlignment === 'center' ? 'center' : 'start',
        ...(cfg.lastAutoFormattedAt ? { lastAutoFormattedAt: String(cfg.lastAutoFormattedAt).slice(0, 60) } : {}),
      };
    }
    await updateDoc(doc(db, 'projects', projectId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeChapters(
  uid: string,
  projectId: string,
  onData: (chapters: Chapter[]) => void
): Unsubscribe {
  const path = `projects/${projectId}/chapters`;
  const q = query(
    collection(db, 'projects', projectId, 'chapters'),
    where('ownerId', '==', uid),
    where('projectId', '==', projectId),
    orderBy('orderIndex', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Chapter, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function saveChaptersBlueprint(
  uid: string,
  projectId: string,
  outlineSummary: string,
  chapters: Array<{ orderIndex: number; title: string; objective: string; targetPages: number }>
): Promise<string[]> {
  const path = `projects/${projectId}/chapters`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'projects', projectId), {
      outlineSummary: outlineSummary.slice(0, 12000),
      updatedAt: serverTimestamp(),
    });
    const createdIds: string[] = [];
    for (const ch of chapters.slice(0, 30)) {
      const chId = generateSafeId(`ch${ch.orderIndex}`);
      createdIds.push(chId);
      batch.set(doc(db, 'projects', projectId, 'chapters', chId), {
        ownerId: uid,
        projectId,
        orderIndex: Math.max(1, Math.min(200, Math.round(ch.orderIndex))),
        title: ch.title.slice(0, 300),
        objective: (ch.objective || '').slice(0, 2500),
        targetPages: Math.max(1, Math.min(500, Math.round(ch.targetPages))),
        status: 'planned',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return createdIds;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createSingleChapter(
  uid: string,
  projectId: string,
  input: { orderIndex: number; title: string; objective?: string; targetPages: number }
): Promise<string> {
  const chId = generateSafeId('ch');
  const path = `projects/${projectId}/chapters/${chId}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'chapters', chId), {
      ownerId: uid,
      projectId,
      orderIndex: Math.max(1, Math.min(200, Math.round(input.orderIndex))),
      title: input.title.trim().slice(0, 300),
      objective: (input.objective || '').trim().slice(0, 2500),
      targetPages: Math.max(1, Math.min(500, Math.round(input.targetPages))),
      status: 'planned',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return chId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChapterStatus(
  projectId: string,
  chapterId: string,
  status: ChapterStatus
): Promise<void> {
  const path = `projects/${projectId}/chapters/${chapterId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId, 'chapters', chapterId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribePages(
  uid: string,
  projectId: string,
  onData: (pages: ManuscriptPage[]) => void
): Unsubscribe {
  const path = `projects/${projectId}/pages`;
  const q = query(
    collection(db, 'projects', projectId, 'pages'),
    where('ownerId', '==', uid),
    where('projectId', '==', projectId),
    orderBy('pageNumber', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ManuscriptPage, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

function sanitizeFootnotes(footnotes: FootnoteItem[]): FootnoteItem[] {
  return footnotes.slice(0, 30).map((f) => {
    const clean: FootnoteItem = {
      marker: String(f.marker || '(١)').slice(0, 20),
      text: String(f.text || '').slice(0, 1500),
    };
    if (f.sourceId) clean.sourceId = String(f.sourceId).slice(0, 128);
    if (f.sourceTitle) clean.sourceTitle = String(f.sourceTitle).slice(0, 300);
    if (f.doiOrUrl) clean.doiOrUrl = String(f.doiOrUrl).slice(0, 400);
    if (f.pageRef) clean.pageRef = String(f.pageRef).slice(0, 80);
    return clean;
  });
}

export async function createOrSavePage(
  uid: string,
  projectId: string,
  page: {
    id?: string;
    chapterId: string;
    pageNumber: number;
    sectionTitle?: string;
    content: string;
    footnotes: FootnoteItem[];
    humanityScore?: number;
    linguisticScore?: number;
    citationAuditStatus?: 'pending' | 'verified' | 'needs_review';
  }
): Promise<string> {
  const pageId = page.id || generateSafeId(`p${page.pageNumber}`);
  const path = `projects/${projectId}/pages/${pageId}`;
  const words = page.content.trim() ? page.content.trim().split(/\s+/).length : 0;
  const cleanFootnotes = sanitizeFootnotes(page.footnotes);

  try {
    if (page.id) {
      await updateDoc(doc(db, 'projects', projectId, 'pages', pageId), {
        chapterId: page.chapterId,
        pageNumber: Math.max(1, Math.min(2000, Math.round(page.pageNumber))),
        sectionTitle: (page.sectionTitle || '').slice(0, 300),
        content: page.content.slice(0, 25000),
        footnotes: cleanFootnotes,
        wordCount: Math.min(5000, words),
        ...(page.humanityScore !== undefined ? { humanityScore: Math.max(0, Math.min(100, page.humanityScore)) } : {}),
        ...(page.linguisticScore !== undefined ? { linguisticScore: Math.max(0, Math.min(100, page.linguisticScore)) } : {}),
        citationAuditStatus: page.citationAuditStatus || 'pending',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'projects', projectId, 'pages', pageId), {
        ownerId: uid,
        projectId,
        chapterId: page.chapterId,
        pageNumber: Math.max(1, Math.min(2000, Math.round(page.pageNumber))),
        sectionTitle: (page.sectionTitle || '').slice(0, 300),
        content: page.content.slice(0, 25000),
        footnotes: cleanFootnotes,
        wordCount: Math.min(5000, words),
        humanityScore: page.humanityScore ?? 94,
        ...(page.linguisticScore !== undefined ? { linguisticScore: Math.max(0, Math.min(100, page.linguisticScore)) } : {}),
        citationAuditStatus: page.citationAuditStatus || 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return pageId;
  } catch (error) {
    handleFirestoreError(error, page.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deletePage(projectId: string, pageId: string) {
  const path = `projects/${projectId}/pages/${pageId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'pages', pageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resequenceProjectPagesFromChapterOne(
  projectId: string,
  chapters: Chapter[],
  pages: ManuscriptPage[]
): Promise<number> {
  const path = `projects/${projectId}/pages`;
  const chapterOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
  const orderedPages = [...pages].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId) ?? 9999;
    const cb = chapterOrder.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });

  const batch = writeBatch(db);
  let changed = 0;
  orderedPages.forEach((p, idx) => {
    const targetNum = idx + 1;
    if (p.pageNumber !== targetNum) {
      changed += 1;
      batch.update(doc(db, 'projects', projectId, 'pages', p.id), {
        pageNumber: targetNum,
        updatedAt: serverTimestamp(),
      });
    }
  });

  if (changed > 0) {
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  return changed;
}

export function subscribeSources(
  uid: string,
  projectId: string,
  onData: (sources: AcademicSource[]) => void
): Unsubscribe {
  const path = `projects/${projectId}/sources`;
  const q = query(
    collection(db, 'projects', projectId, 'sources'),
    where('ownerId', '==', uid),
    where('projectId', '==', projectId),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AcademicSource, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function addSourceToProject(
  uid: string,
  projectId: string,
  input: Omit<AcademicSource, 'id' | 'ownerId' | 'projectId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const sourceId = generateSafeId('src');
  const path = `projects/${projectId}/sources/${sourceId}`;
  const cleanQuotes = (input.keyQuotes || []).slice(0, 20).map((q) => ({
    quote: String(q.quote || '').slice(0, 2000),
    ...(q.locationOrPage ? { locationOrPage: String(q.locationOrPage).slice(0, 120) } : {}),
    ...(q.contextNote ? { contextNote: String(q.contextNote).slice(0, 400) } : {}),
  }));

  try {
    await setDoc(doc(db, 'projects', projectId, 'sources', sourceId), {
      ownerId: uid,
      projectId,
      originType: input.originType,
      databaseProvider: (input.databaseProvider || 'مصدر أكاديمي').slice(0, 120),
      title: (input.title || 'مرجع علمي').slice(0, 500),
      authors: (input.authors || 'مؤلف غير محدد').slice(0, 400),
      year: (input.year || '').slice(0, 20),
      publicationPlace: (input.publicationPlace || '').slice(0, 200),
      publisherOrJournal: (input.publisherOrJournal || '').slice(0, 300),
      doiOrUrl: (input.doiOrUrl || '').slice(0, 600),
      fileName: (input.fileName || '').slice(0, 255),
      analyticalSummary: (input.analyticalSummary || '').slice(0, 6000),
      keyQuotes: cleanQuotes,
      extractedExcerpt: (input.extractedExcerpt || '').slice(0, 25000),
      credibilityLevel: input.credibilityLevel || 'peer_reviewed',
      language: input.language || (/[\u0600-\u06FF]/.test(input.title || '') ? 'ar' : 'foreign'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return sourceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSource(projectId: string, sourceId: string) {
  const path = `projects/${projectId}/sources/${sourceId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'sources', sourceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateSourceKeyQuotes(
  projectId: string,
  sourceId: string,
  keyQuotes: KeyQuote[]
): Promise<void> {
  const path = `projects/${projectId}/sources/${sourceId}`;
  const cleanQuotes = (keyQuotes || []).slice(0, 20).map((q) => ({
    quote: String(q.quote || '').slice(0, 2000),
    ...(q.locationOrPage ? { locationOrPage: String(q.locationOrPage).slice(0, 120) } : {}),
    ...(q.contextNote ? { contextNote: String(q.contextNote).slice(0, 400) } : {}),
  }));
  try {
    await updateDoc(doc(db, 'projects', projectId, 'sources', sourceId), {
      keyQuotes: cleanQuotes,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeCodeDiagnostics(
  uid: string,
  onData: (items: CodeDiagnostic[]) => void
): Unsubscribe {
  const path = 'codeDiagnostics';
  const q = query(collection(db, 'codeDiagnostics'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CodeDiagnostic, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function saveCodeDiagnostic(
  uid: string,
  input: { language: string; originalCode: string; fixedCode: string; diagnosisArabic: string }
): Promise<string> {
  const diagId = generateSafeId('diag');
  const path = `codeDiagnostics/${diagId}`;
  try {
    await setDoc(doc(db, 'codeDiagnostics', diagId), {
      ownerId: uid,
      language: input.language.slice(0, 50),
      originalCode: input.originalCode.slice(0, 30000),
      fixedCode: input.fixedCode.slice(0, 30000),
      diagnosisArabic: input.diagnosisArabic.slice(0, 15000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return diagId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeChapterVersions(
  uid: string,
  projectId: string,
  onData: (versions: ChapterVersion[]) => void
): Unsubscribe {
  const path = `projects/${projectId}/chapterVersions`;
  const q = query(
    collection(db, 'projects', projectId, 'chapterVersions'),
    where('ownerId', '==', uid),
    where('projectId', '==', projectId),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChapterVersion, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function saveChapterVersion(
  uid: string,
  projectId: string,
  input: {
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
  }
): Promise<string> {
  const versionId = generateSafeId(`ver_ch${input.chapterOrder}`);
  const path = `projects/${projectId}/chapterVersions/${versionId}`;
  const cleanSegments = (input.aiModifiedSegments || [])
    .map((s) => String(s || '').trim().slice(0, 2000))
    .filter((s) => s.length > 0)
    .slice(0, 40);

  const payload: Record<string, unknown> = {
    ownerId: uid,
    projectId,
    chapterId: sanitizeId(input.chapterId),
    chapterOrder: Math.max(1, Math.min(200, Math.round(input.chapterOrder))),
    chapterTitle: (input.chapterTitle || 'فصل غير معنون').trim().slice(0, 300) || 'فصل',
    versionNumber: Math.max(1, Math.min(5000, Math.round(input.versionNumber))),
    label: (input.label || 'نسخة محفوظة').trim().slice(0, 240) || 'نسخة محفوظة',
    editOrigin: input.editOrigin,
    isAiEdit: Boolean(input.isAiEdit),
    snapshotText: (input.snapshotText || '').slice(0, 55000),
    aiModifiedSegments: cleanSegments,
    wordCount: Math.max(0, Math.min(50000, Math.round(input.wordCount))),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.aiFeatureName?.trim()) {
    payload.aiFeatureName = input.aiFeatureName.trim().slice(0, 120);
  }
  if (input.targetPageId?.trim()) {
    payload.targetPageId = sanitizeId(input.targetPageId);
  }
  if (typeof input.targetPageNumber === 'number' && Number.isFinite(input.targetPageNumber)) {
    payload.targetPageNumber = Math.max(1, Math.min(2000, Math.round(input.targetPageNumber)));
  }
  if (typeof input.avgLinguisticScore === 'number' && Number.isFinite(input.avgLinguisticScore)) {
    payload.avgLinguisticScore = Math.max(0, Math.min(100, Number(input.avgLinguisticScore)));
  }
  if (typeof input.avgHumanityScore === 'number' && Number.isFinite(input.avgHumanityScore)) {
    payload.avgHumanityScore = Math.max(0, Math.min(100, Number(input.avgHumanityScore)));
  }

  try {
    await setDoc(doc(db, 'projects', projectId, 'chapterVersions', versionId), payload);
    return versionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteChapterVersion(projectId: string, versionId: string) {
  const path = `projects/${projectId}/chapterVersions/${versionId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'chapterVersions', versionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

