import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  CognitiveMapAiEnrichment,
  CognitiveMapEdge,
  CognitiveMapGranularity,
  CognitiveMapGraphData,
  CognitiveMapLinkType,
  CognitiveMapNode,
  ManuscriptPage,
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

interface RawSectionDoc {
  node: CognitiveMapNode;
  termFreq: Map<string, number>;
  displayByStem: Map<string, string>;
  totalTokens: number;
}

function extractDocumentProfile(text: string): {
  termFreq: Map<string, number>;
  displayByStem: Map<string, string>;
  totalTokens: number;
} {
  const cleaned = normalizeText(text);
  const words = cleaned
    .split(/[\s،,؛;:.!?«»""''()\[\]{}\/\\\-–—_]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const termFreq = new Map<string, number>();
  const displayByStem = new Map<string, string>();
  let totalTokens = 0;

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
    totalTokens += 1;

    // Include key conceptual bigrams with boost weight
    if (prevStem && prevStem !== stem && prevDisplay) {
      const bg = `${prevStem} ${stem}`;
      termFreq.set(bg, (termFreq.get(bg) || 0) + 1.4);
      if (!displayByStem.has(bg)) displayByStem.set(bg, `${prevDisplay} ${w}`);
    }
    prevStem = stem;
    prevDisplay = w;
  }

  return { termFreq, displayByStem, totalTokens };
}

export function buildCognitiveMapGraph(params: {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  granularity: CognitiveMapGranularity;
  displayPageNumById?: Map<string, number>;
  similarityThreshold?: number;
  aiEnrichment?: CognitiveMapAiEnrichment | null;
}): CognitiveMapGraphData {
  const {
    project,
    chapters,
    pages,
    granularity,
    displayPageNumById,
    similarityThreshold = 0.14,
    aiEnrichment = null,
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

  const docs: RawSectionDoc[] = [];

  if (granularity === 'chapters' || sortedPages.length <= 1) {
    sortedChapters.forEach((ch, idx) => {
      const chPages = sortedPages.filter((p) => p.chapterId === ch.id);
      const combinedText = [
        ch.title,
        ch.objective || '',
        ...chPages.map((p) => `${p.sectionTitle || ''}\n${p.content || ''}`),
      ]
        .filter(Boolean)
        .join('\n\n');

      const wordCount = chPages.reduce(
        (sum, p) => sum + (p.wordCount || countArabicWords(p.content || '')),
        0
      );
      const fnSourceIds = Array.from(
        new Set(
          chPages.flatMap((p) =>
            (p.footnotes || []).map((f) => f.sourceId).filter((id): id is string => Boolean(id))
          )
        )
      );
      const fnCount = chPages.reduce((s, p) => s + (p.footnotes?.length || 0), 0);
      const prof = extractDocumentProfile(combinedText);

      docs.push({
        node: {
          id: `ch:${ch.id}`,
          chapterId: ch.id,
          chapterOrder: ch.orderIndex || idx + 1,
          chapterTitle: ch.title,
          title: ch.title,
          wordCount,
          footnotesCount: fnCount,
          keyConcepts: [],
          footnoteSourceIds: fnSourceIds,
          centralityScore: 0,
          degreeCount: 0,
          clusterId: idx,
          status: 'well_connected',
        },
        ...prof,
      });
    });
  } else {
    sortedPages.forEach((pg, idx) => {
      const ch = chapterMap.get(pg.chapterId);
      const chIdx = ch ? chapterOrderMap.get(ch.id) ?? idx : idx;
      const pNo = displayPageNumById?.get(pg.id) ?? pg.pageNumber;
      const secTitle = (pg.sectionTitle || '').trim() || `مبحث صفحة ${toArabicIndic(pNo)}`;
      const combinedText = `${ch?.title || ''}\n${secTitle}\n${pg.content || ''}`;
      const fnSourceIds = Array.from(
        new Set(
          (pg.footnotes || []).map((f) => f.sourceId).filter((id): id is string => Boolean(id))
        )
      );
      const prof = extractDocumentProfile(combinedText);

      docs.push({
        node: {
          id: `pg:${pg.id}`,
          chapterId: pg.chapterId,
          chapterOrder: ch?.orderIndex || chIdx + 1,
          chapterTitle: ch?.title || 'فصل غير مصنف',
          pageId: pg.id,
          pageNumber: pNo,
          title: secTitle,
          wordCount: pg.wordCount || countArabicWords(pg.content || ''),
          footnotesCount: pg.footnotes?.length || 0,
          keyConcepts: [],
          footnoteSourceIds: fnSourceIds,
          centralityScore: 0,
          degreeCount: 0,
          clusterId: chIdx,
          status: 'well_connected',
        },
        ...prof,
      });
    });
  }

  // Compute IDF weights across docs
  const N = Math.max(1, docs.length);
  const docFreq = new Map<string, number>();
  docs.forEach((d) => {
    d.termFreq.forEach((_, stem) => {
      docFreq.set(stem, (docFreq.get(stem) || 0) + 1);
    });
  });

  const tfidfVectors: Array<Map<string, number>> = docs.map((d) => {
    const vec = new Map<string, number>();
    let normSq = 0;
    d.termFreq.forEach((tf, stem) => {
      const df = docFreq.get(stem) || 1;
      const idf = Math.log(1 + N / df) + 0.45;
      const w = (1 + Math.log(tf)) * idf;
      vec.set(stem, w);
      normSq += w * w;
    });
    const norm = Math.sqrt(normSq) || 1;
    vec.forEach((w, stem) => vec.set(stem, w / norm));

    // Top 5 salient concepts for this node
    const topConcepts = Array.from(vec.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([stem]) => d.displayByStem.get(stem) || stem);
    d.node.keyConcepts = Array.from(new Set(topConcepts)).slice(0, 5);
    return vec;
  });

  // Pairwise analysis
  const edges: CognitiveMapEdge[] = [];
  const edgePairKeys = new Set<string>();

  const aiSuggestionByPair = new Map<string, CognitiveMapAiEnrichment['suggestions'][number]>();
  if (aiEnrichment?.suggestions) {
    aiEnrichment.suggestions.forEach((sug) => {
      const pairKey = [sug.sourceId, sug.targetId].sort().join('::');
      aiSuggestionByPair.set(pairKey, sug);
    });
  }

  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i];
      const b = docs[j];
      const vecA = tfidfVectors[i];
      const vecB = tfidfVectors[j];

      let cosine = 0;
      const sharedWeights: Array<{ stem: string; score: number }> = [];
      vecA.forEach((wA, stem) => {
        const wB = vecB.get(stem);
        if (wB !== undefined) {
          const prod = wA * wB;
          cosine += prod;
          sharedWeights.push({ stem, score: prod });
        }
      });

      const sharedConcepts = sharedWeights
        .sort((x, y) => y.score - x.score)
        .slice(0, 5)
        .map(({ stem }) => a.displayByStem.get(stem) || b.displayByStem.get(stem) || stem);

      const srcSetA = new Set(a.node.footnoteSourceIds);
      const citationOverlapCount = b.node.footnoteSourceIds.filter((id) => srcSetA.has(id)).length;

      // Boost similarity subtly if they cite shared foundational literature
      const combinedSim = Math.min(
        0.99,
        Math.max(0, cosine * 0.88 + Math.min(0.18, citationOverlapCount * 0.06))
      );

      const pairKey = [a.node.id, b.node.id].sort().join('::');
      const aiOverride = aiSuggestionByPair.get(pairKey);

      const finalSim =
        typeof aiOverride?.refinedSemanticSimilarity === 'number'
          ? Math.max(0.01, Math.min(0.99, aiOverride.refinedSemanticSimilarity))
          : Number(combinedSim.toFixed(3));
      const semanticDistance = Number((1 - finalSim).toFixed(3));

      const isAdjacentLogical =
        Math.abs(a.node.chapterOrder - b.node.chapterOrder) === 1 ||
        (a.node.chapterId === b.node.chapterId && Math.abs(i - j) === 1);

      let linkType: CognitiveMapLinkType | null = aiOverride?.linkType || null;

      if (!linkType) {
        if (finalSim >= 0.48) {
          linkType = 'thematic_overlap';
        } else if (finalSim >= Math.max(similarityThreshold, 0.24)) {
          linkType = 'strong_interrelation';
        } else if (citationOverlapCount >= 1 && finalSim >= similarityThreshold * 0.7) {
          linkType = 'citation_bridge';
        } else if (
          isAdjacentLogical &&
          finalSim < Math.max(0.1, similarityThreshold * 0.72) &&
          a.totalTokens >= 15 &&
          b.totalTokens >= 15
        ) {
          linkType = 'missing_link';
        }
      }

      if (linkType) {
        edgePairKeys.add(pairKey);
        const simPct = toArabicIndic(Math.round(finalSim * 100));
        const rationaleAr =
          aiOverride?.rationaleAr ||
          (linkType === 'thematic_overlap'
            ? `تداخل موضوعي مرتفع (${simPct}٪) في المفاهيم المحورية (${sharedConcepts.slice(0, 3).join('، ') || 'تطابق دلالي'}) يستحق المراجعة لتفادي التكرار.`
            : linkType === 'strong_interrelation'
              ? `ترابط دلالي متين (${simPct}٪) يؤسس لتسلسل فكري متماسك عبر: ${sharedConcepts.slice(0, 3).join('، ') || 'السياق المشترك'}.`
              : linkType === 'citation_bridge'
                ? `جسر مرجعي مشترك عبر ${toArabicIndic(citationOverlapCount)} من المصادر العلمية المعتمدة وتقارب دلالي (${simPct}٪).`
                : `فجوة ربط محتملة بين قسمين متعاقبين بمسافة دلالية مرتفعة (${toArabicIndic(Math.round(semanticDistance * 100))}٪) تستدعي فقرة ربط منهجية.`);

        edges.push({
          id: `edge-${a.node.id}-${b.node.id}`,
          sourceId: a.node.id,
          targetId: b.node.id,
          linkType,
          semanticSimilarity: finalSim,
          semanticDistance,
          citationOverlapCount,
          sharedConcepts,
          rationaleAr,
          bridgeSuggestionAr:
            aiOverride?.bridgeSuggestionAr ||
            (linkType === 'missing_link'
              ? `يُقترح إضافة عبارة انتقال مفهومي في نهاية «${a.node.title}» تمهد لمحور «${b.node.title}» وتوضح العلاقة السببية بينهما.`
              : linkType === 'thematic_overlap'
                ? `راجع المفاهيم المشتركة (${sharedConcepts.slice(0, 2).join('، ')}) لتخصيص زاوية المعالجة في «${b.node.title}» عن «${a.node.title}».`
                : undefined),
          bridgeExcerptDraft: aiOverride?.bridgeExcerptDraft,
        });
      }
    }
  }

  // Ensure completely isolated nodes (>2 nodes total) get a clear missing-link recommendation
  // connecting them to the most structurally adjacent or topically closest partner.
  if (docs.length >= 3) {
    const connectedIds = new Set<string>();
    edges.forEach((e) => {
      if (e.linkType !== 'missing_link') {
        connectedIds.add(e.sourceId);
        connectedIds.add(e.targetId);
      }
    });

    docs.forEach((d, idx) => {
      if (!connectedIds.has(d.node.id)) {
        // Find partner with highest similarity or adjacent section
        let bestJ = -1;
        let bestSim = -1;
        for (let j = 0; j < docs.length; j++) {
          if (j === idx) continue;
          const pairKey = [d.node.id, docs[j].node.id].sort().join('::');
          if (edgePairKeys.has(pairKey)) {
            bestJ = -1;
            break;
          }
          let sim = 0;
          tfidfVectors[idx].forEach((wA, stem) => {
            const wB = tfidfVectors[j].get(stem);
            if (wB !== undefined) sim += wA * wB;
          });
          if (sim > bestSim) {
            bestSim = sim;
            bestJ = j;
          }
        }
        if (bestJ >= 0) {
          const target = docs[bestJ];
          const pairKey = [d.node.id, target.node.id].sort().join('::');
          edgePairKeys.add(pairKey);
          const simVal = Number(Math.max(0.02, bestSim).toFixed(3));
          const distVal = Number((1 - simVal).toFixed(3));
          edges.push({
            id: `edge-iso-${d.node.id}-${target.node.id}`,
            sourceId: d.node.id,
            targetId: target.node.id,
            linkType: 'missing_link',
            semanticSimilarity: simVal,
            semanticDistance: distVal,
            citationOverlapCount: 0,
            sharedConcepts: [],
            rationaleAr: `عقدة معزولة دلالياً: مسافة دلالية مرتفعة (${toArabicIndic(Math.round(distVal * 100))}٪) عن أقرب محور في البحث («${target.node.title}»).`,
            bridgeSuggestionAr: `يُنصح بربط «${d.node.title}» نظرياً أو مرجعياً بمحور «${target.node.title}» لتعزيز التماسك البنيوي للأطروحة.`,
          });
        }
      }
    });
  }

  // Compute node degree, centrality & status
  const degreeById = new Map<string, number>();
  const overlapNodeIds = new Set<string>();
  const activeEdges = edges.filter((e) => e.linkType !== 'missing_link');

  activeEdges.forEach((e) => {
    degreeById.set(e.sourceId, (degreeById.get(e.sourceId) || 0) + 1);
    degreeById.set(e.targetId, (degreeById.get(e.targetId) || 0) + 1);
    if (e.linkType === 'thematic_overlap') {
      overlapNodeIds.add(e.sourceId);
      overlapNodeIds.add(e.targetId);
    }
  });

  const maxDeg = Math.max(1, ...Array.from(degreeById.values()), 1);
  const nodes: CognitiveMapNode[] = docs.map((d) => {
    const deg = degreeById.get(d.node.id) || 0;
    const centrality = Math.round((deg / maxDeg) * 100);
    const status: CognitiveMapNode['status'] = overlapNodeIds.has(d.node.id)
      ? 'high_overlap'
      : deg === 0
        ? 'isolated'
        : 'well_connected';
    return {
      ...d.node,
      degreeCount: deg,
      centralityScore: centrality,
      status,
    };
  });

  const strongLinkCount = edges.filter((e) => e.linkType === 'strong_interrelation').length;
  const overlapCount = edges.filter((e) => e.linkType === 'thematic_overlap').length;
  const missingLinkCount = edges.filter((e) => e.linkType === 'missing_link').length;
  const citationBridgeCount = edges.filter((e) => e.linkType === 'citation_bridge').length;

  const avgDistance =
    edges.length > 0
      ? Number((edges.reduce((s, e) => s + e.semanticDistance, 0) / edges.length).toFixed(2))
      : 1;

  const possiblePairs = Math.max(1, (nodes.length * (nodes.length - 1)) / 2);
  const networkDensityPct = Math.min(
    100,
    Math.round((activeEdges.length / possiblePairs) * 100)
  );

  const executiveDiagnosisAr =
    aiEnrichment?.executiveDiagnosisAr ||
    `ترصد الخريطة المعرفية ${toArabicIndic(nodes.length)} ${
      granularity === 'chapters' ? 'فصول' : 'مباحث'
    } عبر شبكة تضم ${toArabicIndic(strongLinkCount + citationBridgeCount)} روابط دلالية ومرجعية متماسكة، و${toArabicIndic(
      overlapCount
    )} حالات تداخل موضوعي مرتفع، و${toArabicIndic(missingLinkCount)} روابط مفقودة مقترحة للربط البنيوي.`;

  return {
    projectId: project.id,
    granularity,
    nodes,
    edges,
    strongLinkCount,
    overlapCount,
    missingLinkCount,
    citationBridgeCount,
    averageSemanticDistance: avgDistance,
    networkDensityPct,
    executiveDiagnosisAr,
  };
}
