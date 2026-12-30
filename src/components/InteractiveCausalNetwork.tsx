/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import * as d3 from "d3";
import { Note } from "../types";
import { CausalLink } from "../utils/causalDiffUtils";
import { getFolderFromColumnN, getFolderFromKeywords } from "../utils/graphDataParser";
import {
  ArrowRight,
  Calendar,
  FileText,
  Filter,
  Folder,
  Maximize2,
  Minimize2,
  Network,
  Orbit,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";

export interface InteractiveCausalNetworkProps {
  links: CausalLink[];
  notes: Note[];
  folderColumnSource?: "D" | "N";
  initialFolderFilter?: string;
  initialSearchQuery?: string;
  dateSortOrder?: "desc" | "asc";
  onDateSortOrderChange?: (order: "desc" | "asc") => void;
  layoutMode?: "force" | "radial";
  onLayoutModeChange?: (mode: "force" | "radial") => void;
  onInspectArticle?: (link: CausalLink) => void;
  heightClassName?: string;
  showToolbar?: boolean;
}

interface GraphNodeDatum extends d3.SimulationNodeDatum {
  id: string;
  label: string;
  folder: string;
  period: string;
  weight: number;
  inDegree: number;
  outDegree: number;
  x: number;
  y: number;
  fx?: number | null;
  fy?: number | null;
}

interface GraphEdgeDatum {
  id: string;
  source: string;
  target: string;
  polarity: "+" | "-";
  reason: string;
  folder: string;
  period: string;
  link: CausalLink;
  curveOffset: number;
}

function detectPolarity(reason: string): "+" | "-" {
  if (!reason) return "+";
  if (/(減少|低下|抑制|縮小|悪化|下落|鈍化|減速|懸念|阻害|喪失)/.test(reason)) {
    return "-";
  }
  return "+";
}

function resolveFolder(
  link: CausalLink,
  notes: Note[],
  folderColumnSource: "D" | "N"
): string {
  let note: Note | undefined;
  if (link.articleId) {
    note = notes.find((n) => String(n.id) === String(link.articleId));
  }
  if (!note && link.articleTitle) {
    const clean = link.articleTitle.trim().toLowerCase();
    if (clean) {
      note =
        notes.find((n) => n.title && n.title.trim().toLowerCase() === clean) ||
        notes.find(
          (n) =>
            n.title &&
            (n.title.toLowerCase().includes(clean) || clean.includes(n.title.toLowerCase()))
        );
    }
  }
  if (note) {
    const f =
      folderColumnSource === "N"
        ? getFolderFromColumnN(note)
        : getFolderFromKeywords(note.keywords);
    if (f) return f;
  }
  if (link.origin === "sample") {
    if (
      link.source.includes("半導体") ||
      link.target.includes("半導体") ||
      link.source.includes("AI") ||
      link.target.includes("AI") ||
      link.articleTitle?.includes("半導体")
    ) {
      return "AI・半導体";
    }
    if (
      link.source.includes("電力") ||
      link.target.includes("電力") ||
      link.source.includes("地熱") ||
      link.source.includes("炭素") ||
      link.target.includes("蓄電池")
    ) {
      return "エネルギー・電力";
    }
    if (link.source.includes("EV") || link.target.includes("充電")) {
      return "モビリティ・EV";
    }
    return "サンプル";
  }
  return "未分類";
}

export default function InteractiveCausalNetwork({
  links,
  notes,
  folderColumnSource: propFolderCol,
  initialFolderFilter = "すべて",
  initialSearchQuery = "",
  dateSortOrder: propDateSortOrder,
  onDateSortOrderChange,
  layoutMode: propLayoutMode,
  onLayoutModeChange,
  onInspectArticle,
  heightClassName = "h-[600px]",
  showToolbar = true
}: InteractiveCausalNetworkProps) {
  const folderColumnSource: "D" | "N" = useMemo(() => {
    if (propFolderCol) return propFolderCol;
    try {
      return localStorage.getItem("cn_folder_column_source") === "N" ? "N" : "D";
    } catch {
      return "D";
    }
  }, [propFolderCol]);

  const [internalDateSort, setInternalDateSort] = useState<"desc" | "asc">("desc");
  const dateSortOrder = propDateSortOrder ?? internalDateSort;
  const setDateSortOrder = (next: "desc" | "asc") => {
    if (onDateSortOrderChange) onDateSortOrderChange(next);
    else setInternalDateSort(next);
  };

  const [internalLayoutMode, setInternalLayoutMode] = useState<"force" | "radial">("force");
  const layoutMode = propLayoutMode ?? internalLayoutMode;
  const setLayoutMode = (next: "force" | "radial") => {
    if (onLayoutModeChange) onLayoutModeChange(next);
    else setInternalLayoutMode(next);
  };

  const [activeFolder, setActiveFolder] = useState<string>(initialFolderFilter || "すべて");
  const [searchQuery, setSearchQuery] = useState<string>(initialSearchQuery || "");
  const [showEdgeLabels, setShowEdgeLabels] = useState<boolean>(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);

  useEffect(() => {
    if (initialFolderFilter) setActiveFolder(initialFolderFilter);
  }, [initialFolderFilter]);

  useEffect(() => {
    if (initialSearchQuery !== undefined) setSearchQuery(initialSearchQuery);
  }, [initialSearchQuery]);

  // 1. Resolve folders & sort links by date
  const enrichedLinks = useMemo(() => {
    const sorted = [...(links || [])].sort((a, b) => {
      const pA = a.periodKey || "";
      const pB = b.periodKey || "";
      if (pA !== pB) {
        return dateSortOrder === "desc" ? pB.localeCompare(pA) : pA.localeCompare(pB);
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
    return sorted.map((l, idx) => ({
      link: l,
      folder: resolveFolder(l, notes, folderColumnSource),
      key: l.id || `edge-${idx}-${l.source}-${l.target}`
    }));
  }, [links, notes, folderColumnSource, dateSortOrder]);

  // Folder options with counts
  const folderOptions = useMemo(() => {
    const counts = new Map<string, number>();
    enrichedLinks.forEach((item) => {
      counts.set(item.folder, (counts.get(item.folder) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
      .map(([name, count]) => ({ name, count }));
  }, [enrichedLinks]);

  // Filtered links
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedLinks.filter((item) => {
      if (activeFolder !== "すべて" && item.folder !== activeFolder) return false;
      if (!q) return true;
      return (
        item.link.source.toLowerCase().includes(q) ||
        item.link.target.toLowerCase().includes(q) ||
        (item.link.reason && item.link.reason.toLowerCase().includes(q)) ||
        (item.link.articleTitle && item.link.articleTitle.toLowerCase().includes(q)) ||
        item.folder.toLowerCase().includes(q)
      );
    });
  }, [enrichedLinks, activeFolder, searchQuery]);

  // 2. Build Graph Nodes & Edges
  const graphData = useMemo(() => {
    const nodeMap = new Map<string, GraphNodeDatum>();
    const rawEdges: Array<{
      id: string;
      source: string;
      target: string;
      polarity: "+" | "-";
      reason: string;
      folder: string;
      period: string;
      link: CausalLink;
    }> = [];

    filteredItems.forEach(({ link, folder, key }) => {
      const s = (link.source || "").trim();
      const t = (link.target || "").trim();
      if (!s || !t) return;

      const sId = `n:${s}`;
      const tId = `n:${t}`;
      const period = link.periodKey || "不明";

      if (!nodeMap.has(sId)) {
        nodeMap.set(sId, {
          id: sId,
          label: s,
          folder,
          period,
          weight: 1,
          inDegree: 0,
          outDegree: 1,
          x: 550,
          y: 360
        });
      } else {
        const n = nodeMap.get(sId)!;
        n.weight += 1;
        n.outDegree += 1;
      }

      if (!nodeMap.has(tId)) {
        nodeMap.set(tId, {
          id: tId,
          label: t,
          folder,
          period,
          weight: 1,
          inDegree: 1,
          outDegree: 0,
          x: 550,
          y: 360
        });
      } else {
        const n = nodeMap.get(tId)!;
        n.weight += 1;
        n.inDegree += 1;
      }

      rawEdges.push({
        id: key,
        source: sId,
        target: tId,
        polarity: detectPolarity(link.reason || ""),
        reason: link.reason || "",
        folder,
        period,
        link
      });
    });

    // Group edges between the same unordered node pair so parallel/bidirectional edges curve neatly
    const pairCounts = new Map<string, number>();
    const pairSeen = new Map<string, number>();
    rawEdges.forEach((e) => {
      const pairKey = e.source < e.target ? `${e.source}||${e.target}` : `${e.target}||${e.source}`;
      pairCounts.set(pairKey, (pairCounts.get(pairKey) || 0) + 1);
    });

    const edges: GraphEdgeDatum[] = rawEdges.map((e) => {
      const pairKey = e.source < e.target ? `${e.source}||${e.target}` : `${e.target}||${e.source}`;
      const total = pairCounts.get(pairKey) || 1;
      const idx = pairSeen.get(pairKey) || 0;
      pairSeen.set(pairKey, idx + 1);

      let curveOffset = 0;
      if (e.source === e.target) {
        curveOffset = 45;
      } else if (total > 1) {
        const step = 28;
        const centered = idx - (total - 1) / 2;
        const dirSign = e.source < e.target ? 1 : -1;
        curveOffset = centered * step * dirSign;
      }

      return {
        ...e,
        curveOffset
      };
    });

    const nodes = Array.from(nodeMap.values());
    return { nodes, edges };
  }, [filteredItems]);

  // 3. Layout positions (Force-directed via D3 OR Radial ring) + Interactive Drag
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map());
  const positionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const nodesRef = useRef<GraphNodeDatum[]>([]);

  const SVG_W = 1100;
  const SVG_H = 720;

  useEffect(() => {
    const nodesCopy: GraphNodeDatum[] = graphData.nodes.map((n) => ({ ...n }));
    const edgesCopy = graphData.edges.map((e) => ({
      source: e.source,
      target: e.target
    }));

    if (nodesCopy.length === 0) {
      positionsRef.current = new Map();
      nodesRef.current = [];
      setPositions(new Map());
      return;
    }

    if (layoutMode === "radial") {
      const cx = SVG_W / 2;
      const cy = SVG_H / 2;
      const rBase = Math.max(200, Math.min(420, nodesCopy.length * 14));
      const nextMap = new Map<string, { x: number; y: number }>();
      nodesCopy.forEach((n, i) => {
        const angle = (i / nodesCopy.length) * Math.PI * 2 - Math.PI / 2;
        const ringFactor = 0.85 + 0.15 * Math.min(1, n.weight / 6);
        const x = cx + rBase * ringFactor * Math.cos(angle);
        const y = cy + rBase * ringFactor * Math.sin(angle);
        n.x = x;
        n.y = y;
        nextMap.set(n.id, { x, y });
      });
      positionsRef.current = nextMap;
      nodesRef.current = nodesCopy;
      setPositions(nextMap);
      return;
    }

    // Force-directed layout (pre-settled synchronously so there is zero initial flicker)
    const count = nodesCopy.length;
    const linkDist = count > 40 ? 135 : count > 20 ? 155 : 175;
    const chargeStrength = count > 40 ? -420 : count > 20 ? -520 : -650;

    // Seed initial circle to make force layout deterministic
    nodesCopy.forEach((n, i) => {
      const a = (i / count) * Math.PI * 2;
      const rad = 120 + (i % 3) * 60;
      n.x = SVG_W / 2 + rad * Math.cos(a);
      n.y = SVG_H / 2 + rad * Math.sin(a);
    });

    const sim = d3
      .forceSimulation<GraphNodeDatum>(nodesCopy)
      .force(
        "link",
        d3
          .forceLink<GraphNodeDatum, { source: string; target: string }>(edgesCopy)
          .id((d) => d.id)
          .distance(linkDist)
          .strength(0.7)
      )
      .force("charge", d3.forceManyBody().strength(chargeStrength))
      .force("center", d3.forceCenter(SVG_W / 2, SVG_H / 2))
      .force(
        "collide",
        d3.forceCollide<GraphNodeDatum>().radius((d) => Math.min(54, 34 + d.weight * 2.5)).iterations(2)
      )
      .force("x", d3.forceX(SVG_W / 2).strength(0.04))
      .force("y", d3.forceY(SVG_H / 2).strength(0.04))
      .stop();

    const ticks = Math.min(260, Math.max(120, count * 4));
    for (let i = 0; i < ticks; i++) {
      sim.tick();
    }

    const nextMap = new Map<string, { x: number; y: number }>();
    nodesCopy.forEach((n) => {
      nextMap.set(n.id, { x: n.x ?? SVG_W / 2, y: n.y ?? SVG_H / 2 });
    });
    positionsRef.current = nextMap;
    nodesRef.current = nodesCopy;
    setPositions(nextMap);
  }, [graphData, layoutMode]);

  // 4. SVG Zoom & Pan via d3.zoom
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomLayerRef = useRef<SVGGElement>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const fitView = useCallback(() => {
    const svgEl = svgRef.current;
    const zoom = zoomBehaviorRef.current;
    if (!svgEl || !zoom) return;

    const pts = Array.from(positionsRef.current.values());
    if (pts.length === 0) {
      d3.select(svgEl).transition().duration(250).call(zoom.transform, d3.zoomIdentity);
      return;
    }

    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    pts.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });

    const pad = 95;
    const contentW = Math.max(200, maxX - minX + pad * 2);
    const contentH = Math.max(200, maxY - minY + pad * 2);
    const scale = Math.min(1.4, Math.max(0.22, Math.min(SVG_W / contentW, SVG_H / contentH)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const tx = SVG_W / 2 - midX * scale;
    const ty = SVG_H / 2 - midY * scale;

    d3.select(svgEl)
      .transition()
      .duration(300)
      .call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
  }, []);

  useEffect(() => {
    const svgEl = svgRef.current;
    const layerEl = zoomLayerRef.current;
    if (!svgEl || !layerEl) return;

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.15, 4.5])
      .on("zoom", (event) => {
        layerEl.setAttribute("transform", event.transform.toString());
        setZoomScale(Number(event.transform.k.toFixed(2)));
      });

    zoomBehaviorRef.current = zoom;
    const sel = d3.select(svgEl);
    sel.call(zoom);
    // Double-click resets fit view
    sel.on("dblclick.zoom", null);

    return () => {
      sel.on(".zoom", null);
    };
  }, []);

  // Auto-fit when graph data or layout changes
  useEffect(() => {
    if (positions.size > 0) {
      const id = requestAnimationFrame(() => fitView());
      return () => cancelAnimationFrame(id);
    }
  }, [graphData, layoutMode, fitView]);

  const handleZoomBy = (factor: number) => {
    const svgEl = svgRef.current;
    const zoom = zoomBehaviorRef.current;
    if (!svgEl || !zoom) return;
    d3.select(svgEl).transition().duration(200).call(zoom.scaleBy, factor);
  };

  // Node dragging (pointer-based in SVG logical coordinates)
  const dragStateRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startNodeX: number;
    startNodeY: number;
    moved: boolean;
  } | null>(null);

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, nodeId: string) => {
    e.stopPropagation();
    const pos = positionsRef.current.get(nodeId);
    if (!pos) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      nodeId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNodeX: pos.x,
      startNodeY: pos.y,
      moved: false
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !svgRef.current) return;

    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const scaleToSvgX = SVG_W / rect.width;
    const scaleToSvgY = SVG_H / rect.height;
    const k = zoomScale || 1;

    const dxPx = e.clientX - drag.startClientX;
    const dyPx = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dxPx, dyPx) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;

    const nextX = drag.startNodeX + (dxPx * scaleToSvgX) / k;
    const nextY = drag.startNodeY + (dyPx * scaleToSvgY) / k;

    const nextMap = new Map(positionsRef.current);
    nextMap.set(drag.nodeId, { x: nextX, y: nextY });
    positionsRef.current = nextMap;
    setPositions(nextMap);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (!drag.moved) {
      // Treat as clean click on node
      setSelectedEdgeId(null);
      setSelectedNodeId((prev) => (prev === drag.nodeId ? null : drag.nodeId));
    }
    dragStateRef.current = null;
  };

  // Focus highlighting
  const activeNodeId = hoveredNodeId || selectedNodeId;
  const activeEdgeId = hoveredEdgeId || selectedEdgeId;

  const connectedToActiveNode = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (!activeNodeId) return { nodeIds, edgeIds };
    nodeIds.add(activeNodeId);
    graphData.edges.forEach((e) => {
      if (e.source === activeNodeId || e.target === activeNodeId) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        nodeIds.add(e.target);
      }
    });
    return { nodeIds, edgeIds };
  }, [activeNodeId, graphData.edges]);

  const activeEdgeObj = useMemo(
    () => (activeEdgeId ? graphData.edges.find((e) => e.id === activeEdgeId) || null : null),
    [activeEdgeId, graphData.edges]
  );

  // Selected inspector items
  const selectedNode = useMemo(
    () => (selectedNodeId ? graphData.nodes.find((n) => n.id === selectedNodeId) || null : null),
    [selectedNodeId, graphData.nodes]
  );
  const selectedEdge = useMemo(
    () => (selectedEdgeId ? graphData.edges.find((e) => e.id === selectedEdgeId) || null : null),
    [selectedEdgeId, graphData.edges]
  );

  return (
    <div className={`flex flex-col bg-[#090d12] border border-[var(--border2)] rounded-xl overflow-hidden ${heightClassName}`}>
      {/* Toolbar */}
      {showToolbar && (
        <div className="px-3.5 py-2.5 bg-[#161b22] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
            {/* Search */}
            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ノード・理由・記事で絞り込み..."
                className="w-full bg-[#0d1117] border border-[var(--border2)] rounded-md pl-8 pr-7 py-1 text-xs text-[var(--bright)] placeholder-[var(--muted)] focus:outline-none focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1.5 text-gray-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Folder Filter */}
            <div className="flex items-center gap-1 bg-[#0d1117] border border-[var(--border2)] rounded-md px-2 py-1 text-xs">
              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <select
                value={activeFolder}
                onChange={(e) => {
                  setActiveFolder(e.target.value);
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
                className="bg-transparent text-xs text-[var(--bright)] outline-none cursor-pointer max-w-[150px]"
              >
                <option value="すべて" className="bg-[#161b22]">
                  全フォルダ ({enrichedLinks.length}件)
                </option>
                {folderOptions.map((fo) => (
                  <option key={fo.name} value={fo.name} className="bg-[#161b22]">
                    {fo.name} ({fo.count}件)
                  </option>
                ))}
              </select>
            </div>

            {/* Date Sort Toggle */}
            <button
              type="button"
              onClick={() => setDateSortOrder(dateSortOrder === "desc" ? "asc" : "desc")}
              className="px-2.5 py-1 bg-[#21262d] hover:bg-[#30363d] text-xs text-gray-200 rounded-md border border-[var(--border2)] transition-colors cursor-pointer font-medium flex items-center gap-1.5"
              title="日付・期間の並び順を切替"
            >
              <Calendar className="w-3.5 h-3.5 text-emerald-400" />
              <span>{dateSortOrder === "desc" ? "新しい順 ▼" : "古い順 ▲"}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Layout Switch: Force vs Radial */}
            <div className="flex bg-[#0d1117] p-0.5 rounded-md border border-[var(--border2)] text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setLayoutMode("force")}
                className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                  layoutMode === "force"
                    ? "bg-emerald-600 text-white"
                    : "text-[var(--muted)] hover:text-white"
                }`}
                title="つながりから自動クラスタリング配置（ドラッグ移動可能）"
              >
                <Network className="w-3 h-3" />
                <span>力学ネットワーク</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("radial")}
                className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                  layoutMode === "radial"
                    ? "bg-sky-600 text-white"
                    : "text-[var(--muted)] hover:text-white"
                }`}
                title="全ノードを円形に俯瞰配置"
              >
                <Orbit className="w-3 h-3" />
                <span>円形配置</span>
              </button>
            </div>

            {/* Edge labels toggle */}
            <button
              type="button"
              onClick={() => setShowEdgeLabels((prev) => !prev)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold border cursor-pointer transition-colors ${
                showEdgeLabels
                  ? "bg-purple-600/30 border-purple-400/50 text-purple-200"
                  : "bg-[#21262d] border-[var(--border2)] text-gray-300 hover:text-white"
              }`}
              title="矢印上の理由ラベルを常時表示/非表示"
            >
              理由ラベル {showEdgeLabels ? "ON" : "OFF"}
            </button>

            <span className="text-[10px] px-2 py-1 rounded bg-[#0d1117] border border-[var(--border2)] text-emerald-300 font-mono font-bold">
              {graphData.nodes.length}ノード / {graphData.edges.length}リンク
            </span>
          </div>
        </div>
      )}

      {/* Main SVG + Inspector */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        {/* SVG Interactive Canvas */}
        <div className="flex-1 relative overflow-hidden bg-[#090d12]">
          {graphData.nodes.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 space-y-2">
              <Network className="w-10 h-10 text-gray-600" />
              <div className="text-sm font-bold text-gray-300">
                条件に一致する因果リンクがありません
              </div>
              <p className="text-xs text-gray-500">
                検索条件やフォルダフィルターをリセットしてご確認ください。
              </p>
              {(activeFolder !== "すべて" || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveFolder("すべて");
                    setSearchQuery("");
                  }}
                  className="mt-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-md cursor-pointer"
                >
                  絞り込みをリセット
                </button>
              )}
            </div>
          ) : (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full h-full touch-none select-none cursor-grab active:cursor-grabbing"
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }
              }}
            >
              <defs>
                <pattern id="icn-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="2" r="1" fill="#30363d" opacity="0.55" />
                </pattern>
                <marker
                  id="icn-arrow-pos"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#58a6ff" />
                </marker>
                <marker
                  id="icn-arrow-neg"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#f87171" />
                </marker>
                <marker
                  id="icn-arrow-sel"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
                </marker>
              </defs>

              <rect
                width="100%"
                height="100%"
                fill="url(#icn-grid)"
                onClick={() => {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
              />

              <g ref={zoomLayerRef}>
                {/* Edges */}
                {graphData.edges.map((edge) => {
                  const sPos = positions.get(edge.source);
                  const tPos = positions.get(edge.target);
                  if (!sPos || !tPos) return null;

                  const sNode = graphData.nodes.find((n) => n.id === edge.source);
                  const tNode = graphData.nodes.find((n) => n.id === edge.target);
                  const tRadius = Math.min(34, 18 + (tNode?.weight || 1) * 2.2) + 6;
                  const sRadius = Math.min(34, 18 + (sNode?.weight || 1) * 2.2) + 2;

                  const isSel = selectedEdgeId === edge.id;
                  const isHov = hoveredEdgeId === edge.id;
                  const isConnNode = connectedToActiveNode.edgeIds.has(edge.id);
                  const isHighlighted = isSel || isHov || isConnNode;
                  const isDimmed =
                    (activeNodeId !== null && !isConnNode) ||
                    (activeEdgeId !== null && !isSel && !isHov);

                  // Compute shortened start/end points on node perimeter so arrowheads sit cleanly at target edge
                  let pathD = "";
                  let labelX = (sPos.x + tPos.x) / 2;
                  let labelY = (sPos.y + tPos.y) / 2;

                  if (edge.source === edge.target) {
                    const loopR = 32;
                    pathD = `M ${sPos.x + 12} ${sPos.y - sRadius} C ${sPos.x + loopR * 1.6} ${
                      sPos.y - sRadius - loopR * 1.5
                    }, ${sPos.x - loopR * 1.6} ${sPos.y - sRadius - loopR * 1.5}, ${
                      sPos.x - 12
                    } ${sPos.y - sRadius}`;
                    labelX = sPos.x;
                    labelY = sPos.y - sRadius - loopR * 1.1;
                  } else {
                    const dx = tPos.x - sPos.x;
                    const dy = tPos.y - sPos.y;
                    const dist = Math.hypot(dx, dy) || 1;
                    const ux = dx / dist;
                    const uy = dy / dist;
                    // Perpendicular normal
                    const nx = -uy;
                    const ny = ux;

                    const sx = sPos.x + ux * sRadius;
                    const sy = sPos.y + uy * sRadius;
                    const ex = tPos.x - ux * tRadius;
                    const ey = tPos.y - uy * tRadius;

                    if (Math.abs(edge.curveOffset) < 1) {
                      pathD = `M ${sx} ${sy} L ${ex} ${ey}`;
                    } else {
                      const cx = (sx + ex) / 2 + nx * edge.curveOffset;
                      const cy = (sy + ey) / 2 + ny * edge.curveOffset;
                      pathD = `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
                      labelX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
                      labelY = 0.25 * sy + 0.5 * cy + 0.25 * ey;
                    }
                  }

                  const strokeColor = isHighlighted
                    ? "#34d399"
                    : edge.polarity === "-"
                    ? "#f87171"
                    : "#58a6ff";

                  const markerId = isHighlighted
                    ? "url(#icn-arrow-sel)"
                    : edge.polarity === "-"
                    ? "url(#icn-arrow-neg)"
                    : "url(#icn-arrow-pos)";

                  const showLabel = showEdgeLabels || isSel || isHov || isConnNode;
                  const shortReason =
                    edge.reason.length > 18 ? edge.reason.slice(0, 17) + "…" : edge.reason;

                  return (
                    <g
                      key={edge.id}
                      className="cursor-pointer"
                      onPointerEnter={() => setHoveredEdgeId(edge.id)}
                      onPointerLeave={() => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedNodeId(null);
                        setSelectedEdgeId((prev) => (prev === edge.id ? null : edge.id));
                      }}
                    >
                      {/* Wide transparent hit area for easy clicking */}
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={isHighlighted ? 2.6 : 1.5}
                        strokeOpacity={isDimmed ? 0.14 : isHighlighted ? 0.95 : 0.55}
                        markerEnd={markerId}
                      />
                      {showLabel && shortReason && (
                        <g
                          transform={`translate(${labelX}, ${labelY})`}
                          opacity={isDimmed ? 0.15 : 1}
                          className="pointer-events-none"
                        >
                          <rect
                            x={-Math.min(72, Math.max(36, shortReason.length * 4.8))}
                            y={-10}
                            width={Math.min(144, Math.max(72, shortReason.length * 9.6))}
                            height={20}
                            rx={5}
                            fill="#0d1117"
                            fillOpacity={0.92}
                            stroke={isHighlighted ? "#34d399" : "#30363d"}
                            strokeWidth={1}
                          />
                          <text
                            x={0}
                            y={3.5}
                            fill={isHighlighted ? "#6ee7b7" : "#c9d1d9"}
                            fontSize={9.5}
                            fontWeight="600"
                            textAnchor="middle"
                          >
                            {shortReason}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Nodes */}
                {graphData.nodes.map((node) => {
                  const pos = positions.get(node.id);
                  if (!pos) return null;

                  const isSel = selectedNodeId === node.id;
                  const isHov = hoveredNodeId === node.id;
                  const isEdgeEnd =
                    activeEdgeObj !== null &&
                    (activeEdgeObj.source === node.id || activeEdgeObj.target === node.id);
                  const isNeighbor = connectedToActiveNode.nodeIds.has(node.id);
                  const isDimmed =
                    (activeNodeId !== null && !isNeighbor) ||
                    (activeEdgeObj !== null && !isEdgeEnd);

                  const radius = Math.min(34, 18 + node.weight * 2.2);

                  // Role-based accent color: mostly cause -> amber, mostly effect -> emerald, hub -> blue
                  let fill = "#1e3a5f";
                  let stroke = "#58a6ff";
                  if (node.outDegree > node.inDegree * 1.4) {
                    fill = "#3b2809";
                    stroke = "#f59e0b";
                  } else if (node.inDegree > node.outDegree * 1.4) {
                    fill = "#064e3b";
                    stroke = "#34d399";
                  }

                  if (isSel || isHov) {
                    fill = "#065f46";
                    stroke = "#6ee7b7";
                  }

                  const displayLabel =
                    node.label.length > 12 ? node.label.slice(0, 11) + "…" : node.label;

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      className="cursor-pointer"
                      opacity={isDimmed ? 0.18 : 1}
                      onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                      onPointerEnter={() => setHoveredNodeId(node.id)}
                      onPointerLeave={() =>
                        setHoveredNodeId((prev) => (prev === node.id ? null : prev))
                      }
                    >
                      {(isSel || isHov) && (
                        <circle
                          r={radius + 6}
                          fill="none"
                          stroke="#34d399"
                          strokeOpacity={0.45}
                          strokeWidth={3}
                        />
                      )}
                      <circle
                        r={radius}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSel || isHov ? 2.8 : 1.8}
                      />
                      {/* Degree badge */}
                      {node.weight > 1 && (
                        <g transform={`translate(${radius * 0.72}, ${-radius * 0.72})`}>
                          <circle r={8.5} fill="#0d1117" stroke={stroke} strokeWidth={1.2} />
                          <text
                            x={0}
                            y={3}
                            fill="#e6edf3"
                            fontSize={8.5}
                            fontWeight="bold"
                            textAnchor="middle"
                          >
                            {node.weight}
                          </text>
                        </g>
                      )}
                      {/* Label underneath/centered cleanly */}
                      <rect
                        x={-(displayLabel.length * 5.2 + 8)}
                        y={radius + 4}
                        width={displayLabel.length * 10.4 + 16}
                        height={18}
                        rx={4}
                        fill="#0d1117"
                        fillOpacity={0.85}
                        stroke={isSel || isHov ? "#34d399" : "#30363d"}
                        strokeWidth={0.8}
                      />
                      <text
                        x={0}
                        y={radius + 16}
                        fill="#ffffff"
                        fontSize={10.5}
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {displayLabel}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}

          {/* Floating Zoom & Fit Controls */}
          <div className="absolute top-3 right-3 flex items-center gap-1 bg-[#161b22]/90 border border-[var(--border)] rounded-lg p-1 shadow-lg">
            <button
              type="button"
              onClick={() => handleZoomBy(1.25)}
              className="p-1.5 text-gray-300 hover:text-white hover:bg-[#21262d] rounded cursor-pointer"
              title="拡大"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomBy(0.8)}
              className="p-1.5 text-gray-300 hover:text-white hover:bg-[#21262d] rounded cursor-pointer"
              title="縮小"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitView}
              className="px-2 py-1 text-[10px] font-bold text-gray-300 hover:text-white hover:bg-[#21262d] rounded cursor-pointer flex items-center gap-1"
              title="全体が画面に収まるように表示"
            >
              <RotateCcw className="w-3 h-3" />
              <span>全体表示</span>
            </button>
          </div>

          {/* Floating Legend */}
          <div className="absolute bottom-3 left-3 bg-[#161b22]/90 border border-[var(--border)] rounded-xl px-3 py-2 text-[10px] text-[var(--subtle)] shadow-xl pointer-events-none space-y-1 max-w-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#3b2809] border border-amber-400"></span>
                <span>原因中心</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1e3a5f] border border-blue-400"></span>
                <span>ハブ因子</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#064e3b] border border-emerald-400"></span>
                <span>結果中心</span>
              </span>
            </div>
            <div className="text-[9.5px] text-gray-400">
              ドラッグでノード移動・ホイールで拡縮・クリックで詳細表示
            </div>
          </div>
        </div>

        {/* Detail Inspector Sidebar */}
        {(selectedNode || selectedEdge) && (
          <div className="w-full sm:w-[370px] bg-[#161b22] border-l border-[var(--border)] flex flex-col z-20 shadow-2xl shrink-0">
            <div className="px-4 py-3 border-b border-[var(--border)] flex justify-between items-center bg-[#12161c] shrink-0">
              <span className="text-xs font-bold text-[var(--bright)] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>因果ネットワーク詳細</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
                className="text-[var(--muted)] hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {selectedNode && (() => {
                const outgoing = graphData.edges.filter((e) => e.source === selectedNode.id);
                const incoming = graphData.edges.filter((e) => e.target === selectedNode.id);

                return (
                  <div className="space-y-4">
                    <div>
                      <div className="text-[10px] text-[var(--muted)]">選択ノード</div>
                      <div className="text-base font-bold text-white mt-0.5 break-words">
                        {selectedNode.label}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                          📁 {selectedNode.folder}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#0d1117] border border-[var(--border2)] text-gray-300 text-[10px]">
                          {selectedNode.period}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">引き起こす結果 (Out)</div>
                        <div className="font-bold text-amber-300 text-sm mt-0.5">
                          {outgoing.length}件
                        </div>
                      </div>
                      <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">受けている原因 (In)</div>
                        <div className="font-bold text-emerald-300 text-sm mt-0.5">
                          {incoming.length}件
                        </div>
                      </div>
                    </div>

                    {outgoing.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                          <ArrowRight className="w-3.5 h-3.5" />
                          <span>この因子が引き起こす結果 ({outgoing.length}件)</span>
                        </div>
                        {outgoing.map((ce) => {
                          const tNode = graphData.nodes.find((n) => n.id === ce.target);
                          return (
                            <button
                              key={ce.id}
                              type="button"
                              onClick={() => {
                                setSelectedNodeId(null);
                                setSelectedEdgeId(ce.id);
                              }}
                              className="w-full text-left bg-[#12161c] hover:bg-[#1c2330] p-2.5 rounded-lg border border-[var(--border2)] space-y-1 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2 font-bold text-white">
                                <span className="text-emerald-300 truncate">
                                  ➔ {tNode?.label}
                                </span>
                                <span className="text-[10px] text-gray-400 font-mono shrink-0">
                                  {ce.period}
                                </span>
                              </div>
                              {ce.reason && (
                                <p className="text-[11px] text-gray-400 line-clamp-2">{ce.reason}</p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {incoming.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-sky-300 flex items-center gap-1">
                          <Tag className="w-3.5 h-3.5" />
                          <span>この因子を引き起こす原因 ({incoming.length}件)</span>
                        </div>
                        {incoming.map((ce) => {
                          const sNode = graphData.nodes.find((n) => n.id === ce.source);
                          return (
                            <button
                              key={ce.id}
                              type="button"
                              onClick={() => {
                                setSelectedNodeId(null);
                                setSelectedEdgeId(ce.id);
                              }}
                              className="w-full text-left bg-[#12161c] hover:bg-[#1c2330] p-2.5 rounded-lg border border-[var(--border2)] space-y-1 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2 font-bold text-white">
                                <span className="text-amber-300 truncate">
                                  {sNode?.label} ➔
                                </span>
                                <span className="text-[10px] text-gray-400 font-mono shrink-0">
                                  {ce.period}
                                </span>
                              </div>
                              {ce.reason && (
                                <p className="text-[11px] text-gray-400 line-clamp-2">{ce.reason}</p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {selectedEdge && (() => {
                const sNode = graphData.nodes.find((n) => n.id === selectedEdge.source);
                const tNode = graphData.nodes.find((n) => n.id === selectedEdge.target);
                const link = selectedEdge.link;

                return (
                  <div className="space-y-3.5">
                    <div>
                      <div className="text-[10px] text-[var(--muted)]">選択された因果リンク</div>
                      <div className="text-sm font-bold text-white mt-1 flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEdgeId(null);
                            setSelectedNodeId(selectedEdge.source);
                          }}
                          className="text-amber-300 hover:underline cursor-pointer"
                        >
                          {sNode?.label}
                        </button>
                        <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEdgeId(null);
                            setSelectedNodeId(selectedEdge.target);
                          }}
                          className="text-emerald-300 hover:underline cursor-pointer"
                        >
                          {tNode?.label}
                        </button>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                            selectedEdge.polarity === "-"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-sky-500/20 text-sky-300"
                          }`}
                        >
                          {selectedEdge.polarity === "-" ? "抑制/負 (-)" : "促進/正 (+)"}
                        </span>
                      </div>
                    </div>

                    <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)] space-y-1.5">
                      <div className="text-[10px] text-[var(--muted)]">理由・メカニズム</div>
                      <div className="text-gray-100 leading-relaxed whitespace-pre-wrap">
                        {selectedEdge.reason || "（説明なし）"}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">検出期間</div>
                        <div className="font-semibold text-[var(--bright)] mt-0.5">
                          {link.weekLabel ? `${link.weekLabel} (${link.periodKey})` : selectedEdge.period}
                        </div>
                      </div>
                      <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">フォルダ</div>
                        <div className="font-semibold text-amber-300 mt-0.5 truncate">
                          {selectedEdge.folder}
                        </div>
                      </div>
                    </div>

                    <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)] space-y-2">
                      <div className="text-[10px] text-[var(--muted)]">参照元記事</div>
                      <div className="text-blue-300 font-semibold break-words">
                        {link.articleTitle || "（外部AIインポート / 手動登録）"}
                      </div>
                      {onInspectArticle && (
                        <button
                          type="button"
                          onClick={() => onInspectArticle(link)}
                          className="w-full py-1.5 px-3 bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>記事本文・要約を確認する</span>
                        </button>
                      )}
                    </div>

                    {link.detailedInference && (
                      <div className="bg-[#12161c] p-3 rounded-xl border border-purple-500/30 space-y-1.5">
                        <div className="text-[10px] text-purple-300 font-bold flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5" /> 専門的論理解明・図解
                        </div>
                        <div className="text-gray-300 whitespace-pre-wrap leading-relaxed text-[11px]">
                          {link.detailedInference}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
