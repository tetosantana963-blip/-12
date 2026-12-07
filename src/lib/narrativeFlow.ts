import type {
  AcademicProject,
  Chapter,
  ManuscriptPage,
  NarrativeFlowAiReport,
  NarrativeFlowAnalysisResult,
  NarrativeFlowChapterNode,
  NarrativeFlowScope,
  NarrativeTransitionStatus,
  NarrativeTransitionStep,
} from '../types/academic';
import { toArabicIndic } from './citations';
import { countArabicWords } from './versionDiff';

const STOPWORDS = new Set([
  'في', 'من', 'على', 'الى', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'حول', 'خلال', 'عبر',
  'ان', 'أن', 'إن', 'كان', 'كانت', 'يكون', 'تكون', 'قد', 'لقد', 'فقد', 'وقد', 'حيث',
  'التي', 'الذي', 'الذين', 'اللاتي', 'هذا', 'هذه', 'ذلك', 'تلك', 'هؤلاء', 'كما', 'كذلك',
  'ايضا', 'أيضاً', 'اي', 'أي', 'او', 'أو', 'ثم', 'بل', 'لكن', 'غير', 'دون', 'بعد', 'قبل',
  'عند', 'لدى', 'منذ', 'كل', 'بعض', 'جميع', 'اكثر', 'أكثر', 'اقل', 'أقل', 'اول', 'ثاني',
  'فصل', 'الفصل', 'مبحث', 'المبحث', 'دراسة', 'الدراسة', 'بحث', 'البحث', 'باحث', 'الباحث',
  'نتائج', 'النتائج', 'اهداف', 'أهداف', 'اهمية', 'أهمية', 'مقدمة', 'خاتمة', 'سابق', 'سابقة',
  'الحالي', 'الحالية', 'السابق', 'السابقة', 'المشار', 'تعد', 'يعد', 'تعتبر', 'يعتبر', 'تم', 'يتم',
  'تتم', 'يمكن', 'ينبغي', 'يجب', 'وفق', 'بناء', 'نظرا', 'نظراً', 'ضوء', 'اطار', 'إطار',
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'these', 'those', 'which',
  'what', 'when', 'where', 'while', 'such', 'more', 'most', 'study', 'research', 'chapter',
  'section', 'results', 'findings', 'analysis', 'approach', 'between', 'through', 'during',
]);

const TRANSITIONAL_MARKERS_RX =
  /(?:وانطلاقاً من|انطلاقاً من|بناءً على ما سبق|واستكمالاً لما|بعد أن تناول|في ضوء الفصل|استناداً إلى ما سبق|وترتيباً على ذلك|امتداداً للتحليل|عقب استعراض|أما وقد فرغ|Building on the previous|Following the discussion|Extending the analysis|As established in the preceding|Having examined)/i;

function normalizeText(text: string): string {
  return (text || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\(\s*[٠-٩0-9]+\s*\)/g, ' ')
    .replace(/\[\s*[0-9]+\s*\]/g, ' ');
}

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9]/g, '');
}

function stemToken(raw: string): string {
  let w = normalizeToken(raw);
  if (!w) return '';
  if (/^[\u0600-\u06FF]+$/.test(w)) {
    if (w.startsWith('لل') && w.length >= 5) w = w.slice(2);
    else if (/^[وفبكل]ال/.test(w) && w.length >= 6) w = w.slice(3);
    else if (w.startsWith('ال') && w.length >= 5) w = w.slice(2);
    if (w.endsWith('يات') && w.length >= 6) w = w.slice(0, -3);
    else if (
      (w.endsWith('ات') || w.endsWith('ون') || w.endsWith('ين') || w.endsWith('يه')) &&
      w.length >= 5
    ) {
      w = w.slice(0, -2);
    }
  } else if (/^[a-z]+$/.test(w)) {
    if (w.endsWith('ies') && w.length >= 6) w = `${w.slice(0, -3)}y`;
    else if (w.endsWith('ing') && w.length >= 6) w = w.slice(0, -3);
    else if (w.endsWith('ed') && w.length >= 5) w = w.slice(0, -2);
    else if (w.endsWith('s') && w.length >= 5 && !w.endsWith('ss')) w = w.slice(0, -1);
  }
  return w;
}

interface TextProfile {
  termFreq: Map<string, number>;
  displayByStem: Map<string, string>;
}

function extractTextProfile(text: string): TextProfile {
  const cleaned = normalizeText(text);
  const words = cleaned
    .split(/[\s،,؛;:.!?«»""''()\[\]{}\/\\\-–—_]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const termFreq = new Map<string, number>();
  const displayByStem = new Map<string, string>();
  let prevStem: string | null = null;
  let prevDisplay: string | null = null;

  for (const w of words) {
    const norm = normalizeToken(w);
    if (!norm || norm.length < 3 || STOPWORDS.has(norm)) {
      prevStem = null;
      prevDisplay = null;
      continue;
    }
    const stem = stemToken(w);
    if (!stem || stem.length < 3 || STOPWORDS.has(stem)) {
      prevStem = null;
      prevDisplay = null;
      continue;
    }
    termFreq.set(stem, (termFreq.get(stem) || 0) + 1);
    if (!displayByStem.has(stem)) displayByStem.set(stem, w);

    if (prevStem && prevStem !== stem && prevDisplay) {
      const bg = `${prevStem} ${stem}`;
      termFreq.set(bg, (termFreq.get(bg) || 0) + 1.35);
      if (!displayByStem.has(bg)) displayByStem.set(bg, `${prevDisplay} ${w}`);
    }
    prevStem = stem;
    prevDisplay = w;
  }

  return { termFreq, displayByStem };
}

function computeCosineFromProfiles(
  a: TextProfile,
  b: TextProfile,
  idfMap: Map<string, number>
): number {
  if (a.termFreq.size === 0 || b.termFreq.size === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [term, tfA] of a.termFreq.entries()) {
    const wA = tfA * (idfMap.get(term) || 1);
    normA += wA * wA;
    const tfB = b.termFreq.get(term);
    if (tfB) {
      const wB = tfB * (idfMap.get(term) || 1);
      dot += wA * wB;
    }
  }
  for (const [term, tfB] of b.termFreq.entries()) {
    const wB = tfB * (idfMap.get(term) || 1);
    normB += wB * wB;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

export const ABRUPT_JUMP_DISTANCE_THRESHOLD = 0.74;
export const MODERATE_SHIFT_DISTANCE_THRESHOLD = 0.56;

export function analyzeNarrativeFlow(params: {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  scope?: NarrativeFlowScope;
  displayPageNumById?: Map<string, number>;
  aiReport?: NarrativeFlowAiReport | null;
}): NarrativeFlowAnalysisResult {
  const {
    project,
    chapters,
    pages,
    scope = 'chapters',
    displayPageNumById,
    aiReport = null,
  } = params;

  const sortedChapters = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
  const chapterMap = new Map(sortedChapters.map((c) => [c.id, c]));
  const chapterOrderMap = new Map(sortedChapters.map((c, idx) => [c.id, idx]));

  const sortedPages = [...pages].sort((a, b) => {
    const ca = chapterOrderMap.get(a.chapterId) ?? 9999;
    const cb = chapterOrderMap.get(b.chapterId) ?? 9999;
    if (ca !== cb) return ca - cb;
    return a.pageNumber - b.pageNumber;
  });

  interface SequenceUnit {
    id: string;
    chapterId: string;
    chapterOrder: number;
    title: string;
    pageId?: string;
    pageNumber?: number;
    wordCount: number;
    fullText: string;
    openingText: string;
    closingText: string;
    fullProfile: TextProfile;
    openingProfile: TextProfile;
    closingProfile: TextProfile;
  }

  const units: SequenceUnit[] = [];

  if (scope === 'chapters' || sortedPages.length <= 1) {
    sortedChapters.forEach((ch, idx) => {
      const chPages = sortedPages.filter((p) => p.chapterId === ch.id);
      const firstPage = chPages[0];
      const lastPage = chPages[chPages.length - 1];

      const fullText = [
        ch.title,
        ch.objective || '',
        ...chPages.map((p) => `${p.sectionTitle || ''}\n${p.content || ''}`),
      ]
        .filter(Boolean)
        .join('\n\n');

      const openingText = chPages
        .slice(0, 2)
        .map((p) => `${p.sectionTitle || ''}\n${p.content || ''}`)
        .join('\n')
        .slice(0, 2200) || `${ch.title}\n${ch.objective || ''}`;

      const closingText = chPages
        .slice(-2)
        .map((p) => `${p.sectionTitle || ''}\n${p.content || ''}`)
        .join('\n')
        .slice(-2200) || `${ch.title}\n${ch.objective || ''}`;

      const wordCount = chPages.reduce(
        (sum, p) => sum + (p.wordCount || countArabicWords(p.content || '')),
        0
      );

      // Include chapters that either have written pages or explicit objective
      if (chPages.length > 0 || (ch.objective && ch.objective.trim().length > 10)) {
        units.push({
          id: `nf_ch_${ch.id}`,
          chapterId: ch.id,
          chapterOrder: ch.orderIndex || idx + 1,
          title: ch.title,
          pageId: firstPage?.id,
          pageNumber: firstPage
            ? displayPageNumById?.get(firstPage.id) ?? firstPage.pageNumber
            : undefined,
          wordCount,
          fullText,
          openingText,
          closingText: lastPage ? closingText : openingText,
          fullProfile: extractTextProfile(fullText),
          openingProfile: extractTextProfile(openingText),
          closingProfile: extractTextProfile(closingText),
        });
      }
    });
  } else {
    sortedPages.forEach((pg) => {
      const ch = chapterMap.get(pg.chapterId);
      const displayNum = displayPageNumById?.get(pg.id) ?? pg.pageNumber;
      const fullText = `${pg.sectionTitle || ''}\n${pg.content || ''}`.trim();
      if (!fullText) return;
      const openingText = fullText.slice(0, 900);
      const closingText = fullText.slice(-900);
      units.push({
        id: `nf_pg_${pg.id}`,
        chapterId: pg.chapterId,
        chapterOrder: ch?.orderIndex ?? 1,
        title: pg.sectionTitle?.trim()
          ? `${pg.sectionTitle.trim()} (ص ${toArabicIndic(displayNum)})`
          : `ص ${toArabicIndic(displayNum)} · ${ch?.title || 'مبحث'}`,
        pageId: pg.id,
        pageNumber: displayNum,
        wordCount: pg.wordCount || countArabicWords(pg.content || ''),
        fullText,
        openingText,
        closingText,
        fullProfile: extractTextProfile(fullText),
        openingProfile: extractTextProfile(openingText),
        closingProfile: extractTextProfile(closingText),
      });
    });
  }

  if (units.length === 0) {
    return {
      projectId: project.id,
      scope,
      nodes: [],
      transitions: [],
      coherenceScore: 100,
      averageSemanticDistance: 0,
      abruptJumpsCount: 0,
      moderateShiftsCount: 0,
      weakestTransitionId: null,
      summaryDiagnosisAr:
        'أضف صفحات أو فصولاً مكتوبة أولاً ليقوم المحلل برسم مسار تدفق السرد وقياس التباعد الدلالي بين الأفكار البحثية.',
    };
  }

  // Build IDF dictionary across sequence units
  const df = new Map<string, number>();
  for (const u of units) {
    for (const term of u.fullProfile.termFreq.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }
  const N = Math.max(1, units.length);
  const idfMap = new Map<string, number>();
  for (const [term, docFreq] of df.entries()) {
    idfMap.set(term, Math.log((N + 1) / (docFreq + 0.5)) + 1);
  }

  // Top key concepts per unit
  const keyConceptsByUnit = new Map<string, string[]>();
  for (const u of units) {
    const scored = Array.from(u.fullProfile.termFreq.entries())
      .filter(([term]) => !term.includes(' '))
      .map(([term, tf]) => ({
        term,
        display: u.fullProfile.displayByStem.get(term) || term,
        score: tf * (idfMap.get(term) || 1),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    keyConceptsByUnit.set(
      u.id,
      scored.map((s) => s.display)
    );
  }

  const aiByTransitionId = new Map(
    (aiReport?.suggestions || []).map((s) => [s.transitionId, s])
  );

  const transitions: NarrativeTransitionStep[] = [];
  const incomingByNodeId = new Map<
    string,
    { distance: number; status: NarrativeTransitionStatus }
  >();

  for (let i = 0; i < units.length - 1; i++) {
    const prev = units[i];
    const next = units[i + 1];
    const transitionId = `${prev.id}__${next.id}`;

    const macroSim = computeCosineFromProfiles(prev.fullProfile, next.fullProfile, idfMap);
    const boundarySim = computeCosineFromProfiles(
      prev.closingProfile,
      next.openingProfile,
      idfMap
    );
    const hasTransitionMarker = TRANSITIONAL_MARKERS_RX.test(next.openingText.slice(0, 420));

    // Blend macro conceptual continuity (45%) + exact boundary closing->opening continuity (55%)
    let blendedSim = macroSim * 0.45 + boundarySim * 0.55;
    if (hasTransitionMarker) {
      blendedSim = Math.min(0.95, blendedSim + 0.12);
    }
    const semanticSimilarity = Number(Math.max(0, Math.min(1, blendedSim)).toFixed(3));
    const semanticDistance = Number((1 - semanticSimilarity).toFixed(3));

    const prevSingleTerms = new Map(
      Array.from(prev.fullProfile.termFreq.entries()).filter(([k]) => !k.includes(' '))
    );
    const nextSingleTerms = new Map(
      Array.from(next.fullProfile.termFreq.entries()).filter(([k]) => !k.includes(' '))
    );

    const sharedScored: Array<{ display: string; weight: number }> = [];
    const droppedScored: Array<{ display: string; weight: number }> = [];
    const introducedScored: Array<{ display: string; weight: number }> = [];

    for (const [stem, tfP] of prevSingleTerms.entries()) {
      const idf = idfMap.get(stem) || 1;
      const disp = prev.fullProfile.displayByStem.get(stem) || stem;
      const tfN = nextSingleTerms.get(stem);
      if (tfN) {
        sharedScored.push({ display: disp, weight: (tfP + tfN) * idf });
      } else {
        droppedScored.push({ display: disp, weight: tfP * idf });
      }
    }
    for (const [stem, tfN] of nextSingleTerms.entries()) {
      if (!prevSingleTerms.has(stem)) {
        const idf = idfMap.get(stem) || 1;
        const disp = next.fullProfile.displayByStem.get(stem) || stem;
        introducedScored.push({ display: disp, weight: tfN * idf });
      }
    }

    sharedScored.sort((a, b) => b.weight - a.weight);
    droppedScored.sort((a, b) => b.weight - a.weight);
    introducedScored.sort((a, b) => b.weight - a.weight);

    const sharedConcepts = sharedScored.slice(0, 4).map((x) => x.display);
    const droppedConcepts = droppedScored.slice(0, 3).map((x) => x.display);
    const introducedConcepts = introducedScored.slice(0, 3).map((x) => x.display);

    let status: NarrativeTransitionStatus = 'smooth';
    if (
      semanticDistance >= ABRUPT_JUMP_DISTANCE_THRESHOLD ||
      (sharedConcepts.length === 0 && !hasTransitionMarker)
    ) {
      status = 'abrupt_jump';
    } else if (semanticDistance >= MODERATE_SHIFT_DISTANCE_THRESHOLD) {
      status = 'moderate_shift';
    }

    const aiOverride = aiByTransitionId.get(transitionId);
    if (aiOverride?.status) {
      status = aiOverride.status;
    }

    const distPct = Math.round(semanticDistance * 100);
    let alertTitleAr = '';
    let diagnosisAr = '';
    let suggestedBridgeAr = '';

    if (status === 'abrupt_jump') {
      alertTitleAr = `انتقال مفاجئ / انقطاع منطقي بين «${prev.title}» و«${next.title}»`;
      diagnosisAr =
        aiOverride?.illogicalRiskReasonAr ||
        `التباعد الدلالي مرتفع (${toArabicIndic(distPct)}٪) والتشابه عند نقطة الانتقال (${toArabicIndic(
          Math.round(boundarySim * 100)
        )}٪)${
          !hasTransitionMarker ? ' مع غياب عبارات الربط الانتقالية في الاستهلال' : ''
        }. يتم الانتقال فجأة إلى مفاهيم (${
          introducedConcepts.join('، ') || 'موضوعات جديدة'
        }) دون تمهيد من محاور (${droppedConcepts.join('، ') || prev.title}).`;
      suggestedBridgeAr =
        aiOverride?.recommendedBridgeAr ||
        `أضف فقرة تمهيدية في مستهل «${next.title}» تربط نتائج «${prev.title}» (${
          droppedConcepts[0] || sharedConcepts[0] || prev.title
        }) بالمحور الجديد (${introducedConcepts[0] || next.title}).`;
    } else if (status === 'moderate_shift') {
      alertTitleAr = `تحول موضوعي يحتاج تمهيداً أوضح نحو «${next.title}»`;
      diagnosisAr =
        aiOverride?.illogicalRiskReasonAr ||
        `تباعد دلالي متوسط (${toArabicIndic(distPct)}٪). توجد خيوط رابطة (${
          sharedConcepts.join('، ') || 'روابط عامة'
        })، لكن يُفضل تقوية الجسر التمهيدي نحو (${introducedConcepts[0] || next.title}).`;
      suggestedBridgeAr =
        aiOverride?.recommendedBridgeAr ||
        `اربط خاتمة «${prev.title}» بمقدمة «${next.title}» عبر جملة انتقالية توضح العلاقة السببية أو المنهجية.`;
    } else {
      alertTitleAr = `انتقال سردي متماسك ومنطقي إلى «${next.title}»`;
      diagnosisAr =
        aiOverride?.illogicalRiskReasonAr ||
        `تدفق فكري مترابط بتباعد دلالي منخفض (${toArabicIndic(
          distPct
        )}٪) عبر المفاهيم المشتركة: ${sharedConcepts.join('، ') || 'سياق موحد'}.`;
      suggestedBridgeAr = aiOverride?.recommendedBridgeAr || '';
    }

    transitions.push({
      id: transitionId,
      index: i + 1,
      fromId: prev.id,
      toId: next.id,
      fromChapterId: prev.chapterId,
      toChapterId: next.chapterId,
      fromChapterOrder: prev.chapterOrder,
      toChapterOrder: next.chapterOrder,
      fromTitle: prev.title,
      toTitle: next.title,
      fromPageId: prev.pageId,
      toPageId: next.pageId,
      fromPageNumber: prev.pageNumber,
      toPageNumber: next.pageNumber,
      semanticSimilarity,
      semanticDistance,
      boundarySimilarity: Number(boundarySim.toFixed(3)),
      hasTransitionMarker,
      status,
      sharedConcepts,
      droppedConcepts,
      introducedConcepts,
      alertTitleAr,
      diagnosisAr,
      suggestedBridgeAr,
      bridgeParagraphDraft: aiOverride?.bridgeParagraphDraft,
    });

    incomingByNodeId.set(next.id, { distance: semanticDistance, status });
  }

  const nodes: NarrativeFlowChapterNode[] = units.map((u) => {
    const inc = incomingByNodeId.get(u.id);
    return {
      id: u.id,
      chapterId: u.chapterId,
      chapterOrder: u.chapterOrder,
      title: u.title,
      pageId: u.pageId,
      pageNumber: u.pageNumber,
      wordCount: u.wordCount,
      keyConcepts: keyConceptsByUnit.get(u.id) || [],
      incomingDistance: inc ? inc.distance : null,
      incomingStatus: inc?.status,
    };
  });

  const abruptJumpsCount = transitions.filter((t) => t.status === 'abrupt_jump').length;
  const moderateShiftsCount = transitions.filter((t) => t.status === 'moderate_shift').length;

  const avgDist =
    transitions.length > 0
      ? Number(
          (
            transitions.reduce((acc, t) => acc + t.semanticDistance, 0) /
            transitions.length
          ).toFixed(3)
        )
      : 0;

  // Score penalizes abrupt jumps and high average semantic distance
  const rawCoherence =
    transitions.length === 0
      ? 100
      : Math.round(
          Math.max(
            18,
            Math.min(
              100,
              100 - avgDist * 45 - abruptJumpsCount * 14 - moderateShiftsCount * 5
            )
          )
        );

  const weakestTransition =
    transitions.length > 0
      ? [...transitions].sort((a, b) => b.semanticDistance - a.semanticDistance)[0]
      : null;

  const summaryDiagnosisAr =
    aiReport?.executiveSummaryAr ||
    (transitions.length === 0
      ? 'يتضمن المشروع وحدة بحثية واحدة مكتوبة حتى الآن؛ أضف الفصل أو المبحث التالي لتحليل الانتقال الدلالي بينهما.'
      : abruptJumpsCount > 0
        ? `رُصد ${toArabicIndic(
            abruptJumpsCount
          )} انتقال مفاجئ أو غير منطقي في تدفق السرد (أشدها عند «${
            weakestTransition?.fromTitle
          } ← ${weakestTransition?.toTitle}» بتباعد ${toArabicIndic(
            Math.round((weakestTransition?.semanticDistance || 0) * 100)
          )}٪). يُوصى بإضافة فقرات تمهيدية رابطة.`
        : moderateShiftsCount > 0
          ? `تدفق السرد متزن إجمالاً (${toArabicIndic(
              rawCoherence
            )}٪) مع وجود ${toArabicIndic(
              moderateShiftsCount
            )} انتقالات موضوعية متدرجة يمكن تقوية صياغتها التمهيدية.`
          : `انسيابية السرد عبر الفصول عالية ومنطقية (${toArabicIndic(
              rawCoherence
            )}٪) دون أي قفزات دلالية مفاجئة.`);

  return {
    projectId: project.id,
    scope,
    nodes,
    transitions,
    coherenceScore: rawCoherence,
    averageSemanticDistance: avgDist,
    abruptJumpsCount,
    moderateShiftsCount,
    weakestTransitionId: weakestTransition?.id || null,
    summaryDiagnosisAr,
  };
}
