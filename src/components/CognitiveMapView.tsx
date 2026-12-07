import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  Compass,
  Download,
  GitBranch,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  Network,
  RotateCcw,
  Search,
  Sparkles,
  Unlink,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  CognitiveMapAiEnrichment,
  CognitiveMapEdge,
  CognitiveMapGranularity,
  CognitiveMapLinkType,
  CognitiveMapNode,
  ManuscriptPage,
} from '../types/academic';
import { buildCognitiveMapGraph } from '../lib/cognitiveMap';
import { fetchApiJson } from '../lib/apiClient';
import { toArabicIndic } from '../lib/citations';

interface CognitiveMapViewProps {
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  displayPageNumById?: Map<string, number>;
  aiEnrichment?: CognitiveMapAiEnrichment | null;
  onSaveAiEnrichment?: (enrichment: CognitiveMapAiEnrichment) => void;
  onJumpToPage: (chapterId: string, pageId?: string) => void;
  onInsertBridgeParagraph?: (
    chapterId: string,
    pageId: string,
    bridgeParagraph: string
  ) => Promise<boolean>;
  onOpenConsistencyMonitor?: () => void;
}

type InspectorTab = 'selected' | 'overlaps' | 'missing';

interface SimNode extends d3.SimulationNodeDatum, CognitiveMapNode {
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  edge: CognitiveMapEdge;
  source: string | SimNode;
  target: string | SimNode;
}

const CLUSTER_COLORS = [
  '#1E3A8A', // Deep Lapis
  '#78350F', // Archival Bronze
  '#14532D', // Forest Ink
  '#9A3412', // Terracotta
  '#44403C', // Warm Slate
  '#1D4ED8', // Cobalt
  '#854D0E', // Ochre
];

function getEdgeStyle(linkType: CognitiveMapLinkType): {
  stroke: string;
  labelAr: string;
  dasharray: string | null;
} {
  switch (linkType) {
    case 'thematic_overlap':
      return {
        stroke: '#9A3412',
        labelAr: 'تداخل موضوعي مرتفع',
        dasharray: null,
      };
    case 'strong_interrelation':
      return {
        stroke: '#1E3A8A',
        labelAr: 'ترابط دلالي متين',
        dasharray: null,
      };
    case 'citation_bridge':
      return {
        stroke: '#14532D',
        labelAr: 'جسر مرجعي مشترك',
        dasharray: '7,3',
      };
    case 'missing_link':
    default:
      return {
        stroke: '#B45309',
        labelAr: 'رابط مفقود مقترح',
        dasharray: '4,4',
      };
  }
}

export const CognitiveMapView: React.FC<CognitiveMapViewProps> = ({
  project,
  chapters,
  pages,
  sources,
  displayPageNumById,
  aiEnrichment = null,
  onSaveAiEnrichment,
  onJumpToPage,
  onInsertBridgeParagraph,
  onOpenConsistencyMonitor,
}) => {
  const [granularity, setGranularity] = useState<CognitiveMapGranularity>(() =>
    pages.length >= 2 ? 'sections' : 'chapters'
  );
  const [similarityThreshold, setSimilarityThreshold] = useState<number>(0.14);
  const [visibleEdgeTypes, setVisibleEdgeTypes] = useState<Record<CognitiveMapLinkType, boolean>>({
    strong_interrelation: true,
    thematic_overlap: true,
    citation_bridge: true,
    missing_link: true,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('selected');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<{
    kind: 'node' | 'edge';
    title: string;
    detail: string;
  } | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [insertingEdgeIds, setInsertingEdgeIds] = useState<Record<string, boolean>>({});
  const [insertedEdgeIds, setInsertedEdgeIds] = useState<Record<string, boolean>>({});

  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 780,
    height: 540,
  });

  const graphData = useMemo(
    () =>
      buildCognitiveMapGraph({
        project,
        chapters,
        pages,
        sources,
        granularity,
        displayPageNumById,
        similarityThreshold,
        aiEnrichment,
      }),
    [
      project,
      chapters,
      pages,
      sources,
      granularity,
      displayPageNumById,
      similarityThreshold,
      aiEnrichment,
    ]
  );

  const filteredEdges = useMemo(
    () => graphData.edges.filter((e) => visibleEdgeTypes[e.linkType]),
    [graphData.edges, visibleEdgeTypes]
  );

  const nodeMap = useMemo(
    () => new Map(graphData.nodes.map((n) => [n.id, n])),
    [graphData.nodes]
  );

  const matchingNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    graphData.nodes.forEach((n) => {
      if (
        n.title.toLowerCase().includes(q) ||
        n.chapterTitle.toLowerCase().includes(q) ||
        n.keyConcepts.some((c) => c.toLowerCase().includes(q))
      ) {
        set.add(n.id);
      }
    });
    return set;
  }, [graphData.nodes, searchQuery]);

  // Select default first node or edge when data changes
  useEffect(() => {
    if (selectedNodeId && !nodeMap.has(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    if (selectedEdgeId && !graphData.edges.some((e) => e.id === selectedEdgeId)) {
      setSelectedEdgeId(null);
    }
    if (!selectedNodeId && !selectedEdgeId && graphData.nodes.length > 0) {
      setSelectedNodeId(graphData.nodes[0].id);
    }
  }, [graphData.nodes, graphData.edges, nodeMap, selectedNodeId, selectedEdgeId]);

  useEffect(() => {
    const el = svgContainerRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(460, Math.round(el.clientWidth));
      const h = Math.max(480, Math.min(620, Math.round(w * 0.68)));
      setCanvasSize({ width: w, height: h });
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // D3 Force-Directed Network Rendering
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || graphData.nodes.length === 0) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const { width, height } = canvasSize;
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

    // Subtle archival dot-grid background pattern inside SVG
    const defs = svg.append('defs');
    const pattern = defs
      .append('pattern')
      .attr('id', 'cog-archival-grid')
      .attr('width', 24)
      .attr('height', 24)
      .attr('patternUnits', 'userSpaceOnUse');
    pattern
      .append('circle')
      .attr('cx', 12)
      .attr('cy', 12)
      .attr('r', 0.9)
      .attr('fill', '#D6D3D1');

    svg
      .append('rect')
      .attr('width', width)
      .attr('height', height)
      .attr('fill', '#FBF9F5');
    svg
      .append('rect')
      .attr('width', width)
      .attr('height', height)
      .attr('fill', 'url(#cog-archival-grid)')
      .attr('opacity', 0.65);

    const viewportGroup = svg.append('g').attr('class', 'network-viewport');

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.4, 2.8])
      .on('zoom', (event) => {
        viewportGroup.attr('transform', event.transform.toString());
      });

    zoomBehaviorRef.current = zoom;
    svg.call(zoom);

    const simNodes: SimNode[] = graphData.nodes.map((n, idx) => {
      // Seed radial initial positions in chapter sequence for deterministic aesthetics
      const angle = (idx / Math.max(1, graphData.nodes.length)) * Math.PI * 2 - Math.PI / 2;
      const rInit = Math.min(width, height) * 0.28;
      return {
        ...n,
        x: width / 2 + Math.cos(angle) * rInit,
        y: height / 2 + Math.sin(angle) * rInit,
      };
    });

    const simLinks: SimLink[] = filteredEdges.map((edge) => ({
      edge,
      source: edge.sourceId,
      target: edge.targetId,
    }));

    const radiusForNode = (d: CognitiveMapNode) => {
      const wordFactor = Math.min(10, Math.sqrt(Math.max(40, d.wordCount)) * 0.35);
      const centralFactor = (d.centralityScore / 100) * 6;
      return Math.round(13 + wordFactor + centralFactor);
    };

    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((l) => {
            if (l.edge.linkType === 'missing_link') return 185;
            if (l.edge.linkType === 'thematic_overlap') return 88;
            return Math.max(92, Math.round(190 - l.edge.semanticSimilarity * 110));
          })
          .strength((l) => (l.edge.linkType === 'missing_link' ? 0.16 : 0.48))
      )
      .force('charge', d3.forceManyBody<SimNode>().strength(-340))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force(
        'collide',
        d3.forceCollide<SimNode>().radius((d) => radiusForNode(d) + 26)
      )
      .force('x', d3.forceX<SimNode>(width / 2).strength(0.05))
      .force('y', d3.forceY<SimNode>(height / 2).strength(0.05));

    // Edges Layer
    const linkGroup = viewportGroup.append('g').attr('class', 'links-layer');
    const linkSelection = linkGroup
      .selectAll('g.edge-group')
      .data(simLinks)
      .join('g')
      .attr('class', 'edge-group')
      .style('cursor', 'pointer')
      .on('click', (event, l) => {
        event.stopPropagation();
        setSelectedEdgeId(l.edge.id);
        setSelectedNodeId(null);
        setInspectorTab('selected');
      })
      .on('mouseenter', (_event, l) => {
        const sNode = nodeMap.get(l.edge.sourceId);
        const tNode = nodeMap.get(l.edge.targetId);
        const st = getEdgeStyle(l.edge.linkType);
        setHoveredInfo({
          kind: 'edge',
          title: `${sNode?.title || ''} ⟷ ${tNode?.title || ''}`,
          detail: `${st.labelAr} · التشابه: ${toArabicIndic(
            Math.round(l.edge.semanticSimilarity * 100)
          )}٪ · المسافة الدلالية: ${toArabicIndic(
            Math.round(l.edge.semanticDistance * 100)
          )}٪`,
        });
      })
      .on('mouseleave', () => setHoveredInfo(null));

    const linkLines = linkSelection
      .append('line')
      .attr('stroke', (l) => getEdgeStyle(l.edge.linkType).stroke)
      .attr('stroke-width', (l) => {
        const isSel = l.edge.id === selectedEdgeId;
        if (isSel) return 4;
        if (l.edge.linkType === 'thematic_overlap') return 2.8;
        if (l.edge.linkType === 'missing_link') return 1.8;
        return Math.max(1.4, Number((1.2 + l.edge.semanticSimilarity * 2.4).toFixed(1)));
      })
      .attr('stroke-dasharray', (l) => getEdgeStyle(l.edge.linkType).dasharray)
      .attr('stroke-opacity', (l) => {
        if (matchingNodeIds) {
          return matchingNodeIds.has(l.edge.sourceId) || matchingNodeIds.has(l.edge.targetId)
            ? 0.9
            : 0.14;
        }
        if (selectedNodeId) {
          return l.edge.sourceId === selectedNodeId || l.edge.targetId === selectedNodeId
            ? 0.95
            : 0.18;
        }
        if (selectedEdgeId) {
          return l.edge.id === selectedEdgeId ? 1 : 0.2;
        }
        return l.edge.linkType === 'missing_link' ? 0.72 : 0.78;
      });

    // Edge distance micro-labels on selected or overlap/missing edges
    const edgeLabels = linkSelection
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('font-size', '9.5px')
      .attr('font-weight', '700')
      .attr('fill', (l) => getEdgeStyle(l.edge.linkType).stroke)
      .style('pointer-events', 'none')
      .style('opacity', (l) =>
        l.edge.id === selectedEdgeId ||
        l.edge.linkType === 'thematic_overlap' ||
        (selectedNodeId &&
          (l.edge.sourceId === selectedNodeId || l.edge.targetId === selectedNodeId))
          ? 0.95
          : 0
      )
      .text((l) => `${toArabicIndic(Math.round(l.edge.semanticSimilarity * 100))}٪`);

    // Nodes Layer
    const nodeGroup = viewportGroup.append('g').attr('class', 'nodes-layer');
    const nodeSelection = nodeGroup
      .selectAll<SVGGElement, SimNode>('g.node-group')
      .data(simNodes)
      .join('g')
      .attr('class', 'node-group')
      .style('cursor', 'grab')
      .on('click', (event, d) => {
        event.stopPropagation();
        setSelectedNodeId(d.id);
        setSelectedEdgeId(null);
        setInspectorTab('selected');
      })
      .on('mouseenter', (_event, d) => {
        setHoveredInfo({
          kind: 'node',
          title: `${d.title} (${d.chapterTitle})`,
          detail: `${toArabicIndic(d.wordCount)} كلمة · ${toArabicIndic(
            d.degreeCount
          )} روابط · المركزية: ${toArabicIndic(d.centralityScore)}٪`,
        });
      })
      .on('mouseleave', () => setHoveredInfo(null));

    // Outer diagnostic ring (overlap alert or isolated)
    nodeSelection
      .append('circle')
      .attr('r', (d) => radiusForNode(d) + 5)
      .attr('fill', 'none')
      .attr('stroke', (d) => {
        if (d.id === selectedNodeId) return '#1E3A8A';
        if (d.status === 'high_overlap') return '#9A3412';
        if (d.status === 'isolated') return '#B45309';
        return 'transparent';
      })
      .attr('stroke-width', (d) => (d.id === selectedNodeId ? 2.5 : 1.8))
      .attr('stroke-dasharray', (d) => (d.status === 'isolated' ? '3,3' : null));

    // Core node circle
    nodeSelection
      .append('circle')
      .attr('r', (d) => radiusForNode(d))
      .attr('fill', (d) => {
        if (d.id === selectedNodeId) return '#1E3A8A';
        if (d.status === 'high_overlap') return '#FFF7ED';
        if (d.status === 'isolated') return '#FEF3C7';
        return '#FFFFFF';
      })
      .attr('stroke', (d) => CLUSTER_COLORS[d.clusterId % CLUSTER_COLORS.length])
      .attr('stroke-width', (d) => (d.id === selectedNodeId ? 2.5 : 2))
      .attr('opacity', (d) => {
        if (matchingNodeIds) return matchingNodeIds.has(d.id) ? 1 : 0.25;
        return 1;
      });

    // Inside circle index code (chapter / page number)
    nodeSelection
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .attr('fill', (d) =>
        d.id === selectedNodeId ? '#FFFFFF' : CLUSTER_COLORS[d.clusterId % CLUSTER_COLORS.length]
      )
      .style('pointer-events', 'none')
      .style('font-variant-numeric', 'tabular-nums')
      .text((d) =>
        d.pageNumber
          ? `ص${toArabicIndic(d.pageNumber)}`
          : `ف${toArabicIndic(d.chapterOrder)}`
      );

    // Label beneath node
    nodeSelection
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('y', (d) => radiusForNode(d) + 17)
      .attr('font-size', '11px')
      .attr('font-weight', (d) => (d.id === selectedNodeId ? '700' : '600'))
      .attr('fill', '#1C1917')
      .style('pointer-events', 'none')
      .attr('opacity', (d) => {
        if (matchingNodeIds) return matchingNodeIds.has(d.id) ? 1 : 0.3;
        return 1;
      })
      .text((d) => (d.title.length > 22 ? `${d.title.slice(0, 21)}…` : d.title));

    // Drag behavior
    const dragBehavior = d3
      .drag<SVGGElement, SimNode>()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.25).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    nodeSelection.call(dragBehavior);

    simulation.on('tick', () => {
      linkLines
        .attr('x1', (l) => (l.source as SimNode).x ?? 0)
        .attr('y1', (l) => (l.source as SimNode).y ?? 0)
        .attr('x2', (l) => (l.target as SimNode).x ?? 0)
        .attr('y2', (l) => (l.target as SimNode).y ?? 0);

      edgeLabels
        .attr('x', (l) => (((l.source as SimNode).x ?? 0) + ((l.target as SimNode).x ?? 0)) / 2)
        .attr(
          'y',
          (l) => (((l.source as SimNode).y ?? 0) + ((l.target as SimNode).y ?? 0)) / 2 - 4
        );

      nodeSelection.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    // Clear selection when clicking background canvas
    svg.on('click', () => {
      setSelectedEdgeId(null);
    });

    return () => {
      simulation.stop();
    };
  }, [
    graphData.nodes,
    filteredEdges,
    canvasSize,
    selectedNodeId,
    selectedEdgeId,
    matchingNodeIds,
    nodeMap,
  ]);

  const handleZoomControl = (factor: number | 'reset') => {
    const svgEl = svgRef.current;
    const zoom = zoomBehaviorRef.current;
    if (!svgEl || !zoom) return;
    const sel = d3.select(svgEl);
    if (factor === 'reset') {
      sel.transition().duration(200).call(zoom.transform, d3.zoomIdentity);
    } else {
      sel.transition().duration(180).call(zoom.scaleBy, factor);
    }
  };

  const handleExportSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgEl);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cognitive_map_${project.title.replace(/[^\u0600-\u06FF\w-]+/g, '_')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleRunAiRefinement = async () => {
    if (graphData.nodes.length < 2) {
      setAiError('يتطلب التحليل الدلالي المتقدم وجود مبحثين أو فصلين على الأقل في المخطوط.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const pageById = new Map(pages.map((p) => [p.id, p]));
      const chapterPagesMap = new Map<string, ManuscriptPage[]>();
      pages.forEach((p) => {
        const arr = chapterPagesMap.get(p.chapterId) || [];
        arr.push(p);
        chapterPagesMap.set(p.chapterId, arr);
      });

      const payloadNodes = graphData.nodes.slice(0, 26).map((n) => {
        let excerpt = '';
        if (n.pageId) {
          excerpt = pageById.get(n.pageId)?.content?.slice(0, 420) || '';
        } else {
          const chPgs = chapterPagesMap.get(n.chapterId) || [];
          excerpt = chPgs.map((p) => p.content || '').join(' ').slice(0, 420);
        }
        return {
          id: n.id,
          title: n.title,
          chapterTitle: n.chapterTitle,
          wordCount: n.wordCount,
          keyConcepts: n.keyConcepts,
          excerpt,
        };
      });

      const payloadPairs = graphData.edges.slice(0, 24).map((e) => ({
        sourceId: e.sourceId,
        targetId: e.targetId,
        semanticSimilarity: e.semanticSimilarity,
        linkType: e.linkType,
        sharedConcepts: e.sharedConcepts,
      }));

      const data = await fetchApiJson<CognitiveMapAiEnrichment>(
        '/api/manuscript/cognitive-map-analyze',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            granularity,
            nodes: payloadNodes,
            candidatePairs: payloadPairs,
          }),
        }
      );

      onSaveAiEnrichment?.(data);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام التحليل الدلالي عبر الذكاء الاصطناعي.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyBridgeDraft = async (edge: CognitiveMapEdge) => {
    if (!edge.bridgeExcerptDraft || !onInsertBridgeParagraph) return;
    const sourceNode = nodeMap.get(edge.sourceId);
    if (!sourceNode) return;
    const targetPageId =
      sourceNode.pageId ||
      pages.find((p) => p.chapterId === sourceNode.chapterId)?.id;
    if (!targetPageId) return;

    setInsertingEdgeIds((prev) => ({ ...prev, [edge.id]: true }));
    try {
      const ok = await onInsertBridgeParagraph(
        sourceNode.chapterId,
        targetPageId,
        edge.bridgeExcerptDraft
      );
      if (ok) {
        setInsertedEdgeIds((prev) => ({ ...prev, [edge.id]: true }));
      }
    } finally {
      setInsertingEdgeIds((prev) => ({ ...prev, [edge.id]: false }));
    }
  };

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) || null : null;
  const selectedEdge = selectedEdgeId
    ? graphData.edges.find((e) => e.id === selectedEdgeId) || null
    : null;

  const selectedNodeEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graphData.edges
      .filter((e) => e.sourceId === selectedNode.id || e.targetId === selectedNode.id)
      .sort((a, b) => b.semanticSimilarity - a.semanticSimilarity);
  }, [graphData.edges, selectedNode]);

  const overlapEdges = useMemo(
    () =>
      graphData.edges
        .filter((e) => e.linkType === 'thematic_overlap')
        .sort((a, b) => b.semanticSimilarity - a.semanticSimilarity),
    [graphData.edges]
  );

  const missingEdges = useMemo(
    () =>
      graphData.edges
        .filter((e) => e.linkType === 'missing_link')
        .sort((a, b) => b.semanticDistance - a.semanticDistance),
    [graphData.edges]
  );

  // Pairwise similarity lookup for Matrix Table (top 8 nodes)
  const matrixNodes = useMemo(() => graphData.nodes.slice(0, 8), [graphData.nodes]);
  const edgeByPairKey = useMemo(() => {
    const map = new Map<string, CognitiveMapEdge>();
    graphData.edges.forEach((e) => {
      map.set([e.sourceId, e.targetId].sort().join('::'), e);
    });
    return map;
  }, [graphData.edges]);

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Controls Bar */}
      <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#78350F]">
              <Network className="w-4 h-4 shrink-0" />
              <span>تحليل الشبكة الدلالية وبنية الترابط البحثي</span>
            </div>
            <h2 className="text-xl font-bold text-[#1C1917] font-serif">
              الخريطة المعرفية للشبكة الدلالية (Cognitive Map)
            </h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              تصور تفاعلي للعلاقات البينية والمسافات الدلالية بين مباحث البحث وفصوله؛ يكشف
              التداخلات الموضوعية المكررة والروابط المفقودة بين المحاور المتعاقبة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRunAiRefinement}
              disabled={aiLoading || graphData.nodes.length < 2}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              {aiLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {aiLoading
                  ? 'جارٍ التحليل الدلالي...'
                  : aiEnrichment
                    ? 'تحديث التحليل الدلالي بالذكاء'
                    : 'كشف التداخلات والروابط بالذكاء الاصطناعي'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportSvg}
              disabled={graphData.nodes.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-stone-300 rounded-md hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              <Download className="w-4 h-4" />
              <span>تصدير الشبكة (SVG)</span>
            </button>

            {onOpenConsistencyMonitor && (
              <button
                type="button"
                onClick={onOpenConsistencyMonitor}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-[#1E3A8A]/35 rounded-md hover:bg-[#1E3A8A]/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-4 h-4" />
                <span>مراقب الاتساق</span>
              </button>
            )}
          </div>
        </div>

        {/* Network Controls Ribbon */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center text-xs">
          {/* Granularity segmented control */}
          <div className="lg:col-span-3 flex items-center gap-2">
            <span className="text-[11px] font-semibold text-stone-600 whitespace-nowrap">
              نطاق العُقد:
            </span>
            <div className="flex-1 inline-flex items-center p-1 bg-stone-100 rounded-md">
              <button
                type="button"
                onClick={() => setGranularity('sections')}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  granularity === 'sections'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                المباحث ({toArabicIndic(pages.length)})
              </button>
              <button
                type="button"
                onClick={() => setGranularity('chapters')}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  granularity === 'chapters'
                    ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                الفصول ({toArabicIndic(chapters.length)})
              </button>
            </div>
          </div>

          {/* Search input */}
          <div className="lg:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="تمييز مبحث أو مفهوم محوري في الشبكة..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          {/* Semantic Threshold Slider */}
          <div className="lg:col-span-5 flex items-center gap-3">
            <label
              htmlFor="cog-threshold"
              className="text-[11px] font-semibold text-stone-700 whitespace-nowrap"
            >
              عتبة التقارب الدلالي ({toArabicIndic(Math.round(similarityThreshold * 100))}٪):
            </label>
            <input
              id="cog-threshold"
              type="range"
              min={6}
              max={38}
              step={2}
              value={Math.round(similarityThreshold * 100)}
              onChange={(e) => setSimilarityThreshold(Number(e.target.value) / 100)}
              className="flex-1 accent-[#1E3A8A] cursor-pointer"
            />
          </div>
        </div>

        {/* Edge Type Layer Toggles & Summary Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-100 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'strong_interrelation', label: 'ترابط متين', count: graphData.strongLinkCount },
                { key: 'thematic_overlap', label: 'تداخل موضوعي', count: graphData.overlapCount },
                { key: 'missing_link', label: 'روابط مفقودة', count: graphData.missingLinkCount },
                { key: 'citation_bridge', label: 'جسور مرجعية', count: graphData.citationBridgeCount },
              ] as Array<{ key: CognitiveMapLinkType; label: string; count: number }>
            ).map((item) => {
              const active = visibleEdgeTypes[item.key];
              const style = getEdgeStyle(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    setVisibleEdgeTypes((prev) => ({
                      ...prev,
                      [item.key]: !prev[item.key],
                    }))
                  }
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#FBF9F5] border-stone-300 text-[#1C1917]'
                      : 'bg-white border-stone-200 text-stone-400'
                  }`}
                >
                  <svg width="18" height="6" className="shrink-0" aria-hidden="true">
                    <line
                      x1="0"
                      y1="3"
                      x2="18"
                      y2="3"
                      stroke={active ? style.stroke : '#D6D3D1'}
                      strokeWidth="2.5"
                      strokeDasharray={style.dasharray || undefined}
                    />
                  </svg>
                  <span>{item.label}</span>
                  <span className="tabular-nums text-stone-500">
                    ({toArabicIndic(item.count)})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-600 tabular-nums">
            <span>
              كثافة الشبكة: <strong className="text-[#1E3A8A]">{toArabicIndic(graphData.networkDensityPct)}٪</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              متوسط المسافة الدلالية:{' '}
              <strong className="text-[#78350F]">
                {toArabicIndic(Math.round(graphData.averageSemanticDistance * 100))}٪
              </strong>
            </span>
          </div>
        </div>
      </div>

      {aiError && (
        <div className="bg-red-50 border border-red-200 rounded-md p-3.5 flex items-center gap-2 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-700" />
          <span>{aiError}</span>
        </div>
      )}

      {/* Executive Semantic Diagnosis Line */}
      <div className="bg-[#FBF9F5] border border-stone-200 rounded-md px-5 py-3.5 text-xs text-stone-800 leading-relaxed flex flex-wrap items-center justify-between gap-2">
        <p>{graphData.executiveDiagnosisAr}</p>
        {aiEnrichment && (
          <span className="text-[11px] font-semibold text-[#1E3A8A] whitespace-nowrap">
            معزّز بالتحليل الدلالي الذكي
          </span>
        )}
      </div>

      {graphData.nodes.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-2">
          <Layers className="w-8 h-8 text-[#1E3A8A] mx-auto" />
          <h3 className="text-sm font-bold text-[#1C1917]">لا توجد أقسام مؤلفة لرسم الشبكة بعد</h3>
          <p className="text-xs text-stone-600 max-w-md mx-auto">
            أضف فصولاً وصفحات مؤلفة في استوديو التحرير لتوليد خريطة العلاقات والمسافات الدلالية
            تلقائياً.
          </p>
        </div>
      ) : (
        <>
          {/* 2-Column Network Canvas + Inspector Rail */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            {/* D3 Interactive Network Canvas (8 cols) */}
            <div className="xl:col-span-8 bg-white border border-stone-200 rounded-md p-4 flex flex-col justify-between space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                <div className="text-xs font-bold text-[#1C1917]">
                  فضاء الشبكة الدلالية التفاعلي (اسحب العُقد أو انقر على أي عقدة / خط ربط)
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleZoomControl(1.2)}
                    title="تكبير الشبكة"
                    className="p-1.5 text-stone-600 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoomControl(0.84)}
                    title="تصغير الشبكة"
                    className="p-1.5 text-stone-600 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoomControl('reset')}
                    title="إعادة ضبط التكبير"
                    className="p-1.5 text-stone-600 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A] hover:text-[#1E3A8A] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div
                ref={svgContainerRef}
                className="relative w-full border border-stone-200 rounded overflow-hidden bg-[#FBF9F5]"
              >
                <svg ref={svgRef} className="block w-full select-none" />
              </div>

              {/* Hover Readout & Legend Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-stone-600 min-h-[24px]">
                {hoveredInfo ? (
                  <div className="font-semibold text-[#1E3A8A]">
                    <span>{hoveredInfo.title}</span>
                    <span className="mx-2 text-stone-400">·</span>
                    <span className="text-stone-700">{hoveredInfo.detail}</span>
                  </div>
                ) : (
                  <div>
                    حجم العقدة يمثل الكثافة الكلمية والمركزية؛ وقِصَر المسافة بين العُقد يعكس تقاربها الدلالي.
                  </div>
                )}
              </div>
            </div>

            {/* Diagnostic Inspector Rail (4 cols) */}
            <aside className="xl:col-span-4 bg-white border border-stone-200 rounded-md p-4 flex flex-col space-y-4">
              {/* Segmented Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-md text-[11px]">
                <button
                  type="button"
                  onClick={() => setInspectorTab('selected')}
                  className={`py-1.5 px-2 rounded font-medium transition-colors cursor-pointer truncate ${
                    inspectorTab === 'selected'
                      ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  المحدّد حالياً
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('overlaps')}
                  className={`py-1.5 px-2 rounded font-medium transition-colors cursor-pointer truncate ${
                    inspectorTab === 'overlaps'
                      ? 'bg-white text-[#9A3412] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  التداخل ({toArabicIndic(overlapEdges.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('missing')}
                  className={`py-1.5 px-2 rounded font-medium transition-colors cursor-pointer truncate ${
                    inspectorTab === 'missing'
                      ? 'bg-white text-[#78350F] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  المفقود ({toArabicIndic(missingEdges.length)})
                </button>
              </div>

              {/* Inspector Content */}
              <div className="flex-1 overflow-y-auto max-h-[540px] space-y-3">
                {inspectorTab === 'selected' && selectedEdge && (
                  <div className="space-y-3 text-xs">
                    <div className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                      <div className="text-[11px] font-bold text-[#1E3A8A]">
                        {getEdgeStyle(selectedEdge.linkType).labelAr}
                      </div>
                      <div className="font-bold text-[#1C1917] leading-relaxed">
                        {nodeMap.get(selectedEdge.sourceId)?.title} ⟷{' '}
                        {nodeMap.get(selectedEdge.targetId)?.title}
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] tabular-nums">
                        <div className="bg-white border border-stone-200 rounded p-2">
                          <span className="text-stone-500 block">التشابه الدلالي</span>
                          <strong className="text-[#1E3A8A] text-sm">
                            {toArabicIndic(Math.round(selectedEdge.semanticSimilarity * 100))}٪
                          </strong>
                        </div>
                        <div className="bg-white border border-stone-200 rounded p-2">
                          <span className="text-stone-500 block">المسافة الدلالية</span>
                          <strong className="text-[#78350F] text-sm">
                            {toArabicIndic(Math.round(selectedEdge.semanticDistance * 100))}٪
                          </strong>
                        </div>
                      </div>
                      <p className="text-[11.5px] text-stone-700 leading-relaxed">
                        {selectedEdge.rationaleAr}
                      </p>
                      {selectedEdge.sharedConcepts.length > 0 && (
                        <div className="text-[11px] text-stone-600">
                          <strong>المفاهيم المشتركة:</strong>{' '}
                          {selectedEdge.sharedConcepts.join(' · ')}
                        </div>
                      )}
                      {selectedEdge.bridgeSuggestionAr && (
                        <p className="text-[11px] text-[#78350F] bg-white border border-stone-200 rounded p-2.5 leading-relaxed">
                          <strong>التوصية المنهجية:</strong> {selectedEdge.bridgeSuggestionAr}
                        </p>
                      )}
                      {selectedEdge.bridgeExcerptDraft && (
                        <div className="bg-white border border-stone-200 rounded p-2.5 space-y-2">
                          <div className="text-[10.5px] font-bold text-emerald-900">
                            مسودة فقرة ربط انتقالية مقترحة:
                          </div>
                          <p className="text-[11px] text-stone-700 leading-relaxed">
                            {selectedEdge.bridgeExcerptDraft}
                          </p>
                          {onInsertBridgeParagraph && (
                            <button
                              type="button"
                              onClick={() => void handleApplyBridgeDraft(selectedEdge)}
                              disabled={
                                Boolean(insertingEdgeIds[selectedEdge.id]) ||
                                Boolean(insertedEdgeIds[selectedEdge.id])
                              }
                              className="w-full py-1.5 px-3 text-[11px] font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] cursor-pointer disabled:opacity-60"
                            >
                              {insertedEdgeIds[selectedEdge.id]
                                ? 'تم إدراج فقرة الربط في المبحث'
                                : insertingEdgeIds[selectedEdge.id]
                                  ? 'جارٍ الإدراج...'
                                  : 'إدراج فقرة الربط في المبحث الأول'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {[selectedEdge.sourceId, selectedEdge.targetId].map((nId) => {
                        const nd = nodeMap.get(nId);
                        if (!nd) return null;
                        return (
                          <button
                            key={nId}
                            type="button"
                            onClick={() => onJumpToPage(nd.chapterId, nd.pageId)}
                            className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-2.5 text-[11px] font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-stone-300 rounded hover:border-[#1E3A8A] cursor-pointer"
                          >
                            <span className="truncate">{nd.title}</span>
                            <ArrowUpLeft className="w-3 h-3 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {inspectorTab === 'selected' && !selectedEdge && selectedNode && (
                  <div className="space-y-3 text-xs">
                    <div className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                        <span>{selectedNode.chapterTitle}</span>
                        <span className="tabular-nums font-semibold text-[#1E3A8A]">
                          {selectedNode.pageNumber
                            ? `ص ${toArabicIndic(selectedNode.pageNumber)}`
                            : `فصل ${toArabicIndic(selectedNode.chapterOrder)}`}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[#1C1917]">{selectedNode.title}</h3>
                      <div className="text-[11px] text-stone-600 tabular-nums">
                        {toArabicIndic(selectedNode.wordCount)} كلمة ·{' '}
                        {toArabicIndic(selectedNode.footnotesCount)} حاشية · المركزية:{' '}
                        <strong>{toArabicIndic(selectedNode.centralityScore)}٪</strong>
                      </div>
                      {selectedNode.keyConcepts.length > 0 && (
                        <div className="pt-1 text-[11px] text-stone-700 leading-relaxed">
                          <strong className="text-stone-900">المفاهيم المحورية: </strong>
                          {selectedNode.keyConcepts.join(' · ')}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onJumpToPage(selectedNode.chapterId, selectedNode.pageId)}
                        className="w-full mt-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] cursor-pointer"
                      >
                        <span>فتح في المحرر للمراجعة</span>
                        <ArrowUpLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-stone-700">
                        الروابط المتصلة بهذه العقدة ({toArabicIndic(selectedNodeEdges.length)})
                      </div>
                      {selectedNodeEdges.length === 0 ? (
                        <p className="text-[11px] text-[#78350F] bg-amber-50/70 border border-amber-200 rounded p-2.5">
                          عقدة معزولة عن الشبكة وفق عتبة التقارب الحالية؛ خفّض العتبة أو فعّل الروابط المفقودة لربطها.
                        </p>
                      ) : (
                        selectedNodeEdges.map((edge) => {
                          const otherId =
                            edge.sourceId === selectedNode.id ? edge.targetId : edge.sourceId;
                          const other = nodeMap.get(otherId);
                          const st = getEdgeStyle(edge.linkType);
                          return (
                            <button
                              key={edge.id}
                              type="button"
                              onClick={() => {
                                setSelectedEdgeId(edge.id);
                                setSelectedNodeId(null);
                              }}
                              className="w-full text-right p-2.5 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A] transition-colors cursor-pointer space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-bold" style={{ color: st.stroke }}>
                                  {st.labelAr}
                                </span>
                                <span className="tabular-nums text-stone-500">
                                  تشابه {toArabicIndic(Math.round(edge.semanticSimilarity * 100))}٪
                                </span>
                              </div>
                              <div className="text-xs font-semibold text-[#1C1917] truncate">
                                {other?.title || ''}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {inspectorTab === 'overlaps' && (
                  <div className="space-y-2.5">
                    {overlapEdges.length === 0 ? (
                      <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded text-xs text-emerald-900">
                        لا توجد تداخلات موضوعية مفرطة بين المباحث وفق العتبة الحالية.
                      </div>
                    ) : (
                      overlapEdges.map((edge) => {
                        const s = nodeMap.get(edge.sourceId);
                        const t = nodeMap.get(edge.targetId);
                        return (
                          <div
                            key={edge.id}
                            onClick={() => {
                              setSelectedEdgeId(edge.id);
                              setSelectedNodeId(null);
                              setInspectorTab('selected');
                            }}
                            className="p-3 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#9A3412] transition-colors cursor-pointer space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#9A3412]">
                              <span>تداخل موضوعي مرتفع</span>
                              <span className="tabular-nums">
                                {toArabicIndic(Math.round(edge.semanticSimilarity * 100))}٪
                              </span>
                            </div>
                            <div className="text-xs font-bold text-[#1C1917]">
                              {s?.title} ⟷ {t?.title}
                            </div>
                            <p className="text-[11px] text-stone-600 leading-relaxed">
                              {edge.rationaleAr}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {inspectorTab === 'missing' && (
                  <div className="space-y-2.5">
                    {missingEdges.length === 0 ? (
                      <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded text-xs text-emerald-900">
                        جميع الأقسام المتعاقبة والمحورية مترابطة دلالياً دون فجوات مقطوعة.
                      </div>
                    ) : (
                      missingEdges.map((edge) => {
                        const s = nodeMap.get(edge.sourceId);
                        const t = nodeMap.get(edge.targetId);
                        return (
                          <div
                            key={edge.id}
                            onClick={() => {
                              setSelectedEdgeId(edge.id);
                              setSelectedNodeId(null);
                              setInspectorTab('selected');
                            }}
                            className="p-3 bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#78350F] transition-colors cursor-pointer space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#78350F]">
                              <span>رابط مفقود مقترح</span>
                              <span className="tabular-nums">
                                مسافة {toArabicIndic(Math.round(edge.semanticDistance * 100))}٪
                              </span>
                            </div>
                            <div className="text-xs font-bold text-[#1C1917]">
                              {s?.title} ⟷ {t?.title}
                            </div>
                            <p className="text-[11px] text-stone-600 leading-relaxed">
                              {edge.bridgeSuggestionAr || edge.rationaleAr}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </aside>
          </div>

          {/* Semantic Distance Matrix Table */}
          {matrixNodes.length >= 2 && (
            <div className="bg-white border border-stone-200 rounded-md p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#1C1917]">
                  <GitBranch className="w-4 h-4 text-[#1E3A8A]" />
                  <span>
                    مصفوفة المسافات والترابط الدلالي ({toArabicIndic(matrixNodes.length)} عقد محورية)
                  </span>
                </div>
                <span className="text-[11px] text-stone-500">
                  انقر على أي خلية تقاطع لعرض تفاصيل العلاقة والمسافة الدلالية في الشبكة
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[11px] tabular-nums">
                  <thead>
                    <tr className="bg-[#FBF9F5]">
                      <th className="border border-stone-200 p-2 text-right font-bold text-[#1C1917] min-w-[140px]">
                        القسم / المحور
                      </th>
                      {matrixNodes.map((col, idx) => (
                        <th
                          key={col.id}
                          title={col.title}
                          className="border border-stone-200 p-2 text-center font-semibold text-[#1E3A8A] min-w-[78px]"
                        >
                          {col.pageNumber
                            ? `ص${toArabicIndic(col.pageNumber)}`
                            : `ف${toArabicIndic(col.chapterOrder)}`}
                          <div className="text-[10px] font-normal text-stone-500 truncate max-w-[74px] mx-auto">
                            {col.title.slice(0, 12)}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrixNodes.map((row) => (
                      <tr key={row.id}>
                        <td className="border border-stone-200 p-2 font-semibold text-[#1C1917] bg-[#FBF9F5]">
                          {row.title.length > 26 ? `${row.title.slice(0, 25)}…` : row.title}
                        </td>
                        {matrixNodes.map((col) => {
                          if (row.id === col.id) {
                            return (
                              <td
                                key={col.id}
                                className="border border-stone-200 p-2 text-center text-stone-300 bg-stone-50"
                              >
                                —
                              </td>
                            );
                          }
                          const edge = edgeByPairKey.get([row.id, col.id].sort().join('::'));
                          if (!edge) {
                            return (
                              <td
                                key={col.id}
                                className="border border-stone-200 p-2 text-center text-stone-400"
                              >
                                ٠٪
                              </td>
                            );
                          }
                          const simPct = Math.round(edge.semanticSimilarity * 100);
                          const bgClass =
                            edge.linkType === 'thematic_overlap'
                              ? 'bg-orange-50 text-[#9A3412] font-bold'
                              : edge.linkType === 'missing_link'
                                ? 'bg-amber-50/70 text-[#78350F] font-semibold'
                                : edge.linkType === 'citation_bridge'
                                  ? 'bg-emerald-50/60 text-emerald-900 font-semibold'
                                  : 'bg-blue-50/60 text-[#1E3A8A] font-semibold';
                          return (
                            <td
                              key={col.id}
                              onClick={() => {
                                setSelectedEdgeId(edge.id);
                                setSelectedNodeId(null);
                                setInspectorTab('selected');
                              }}
                              title={edge.rationaleAr}
                              className={`border border-stone-200 p-2 text-center cursor-pointer hover:ring-1 hover:ring-[#1E3A8A] ${bgClass}`}
                            >
                              {toArabicIndic(simPct)}٪
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
