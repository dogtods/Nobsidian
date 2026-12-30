/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import * as d3 from "d3";
import { Note } from "../types";
import { CausalLink, buildNoteLookupIndex, findNoteByLinkFast, NoteLookupIndex } from "../utils/causalDiffUtils";
import { getFolderFromColumnN, getFolderFromKeywords } from "../utils/graphDataParser";
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Folder,
  GitMerge,
  Layers,
  Link2,
  Network,
  Orbit,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Target,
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
  initialFocusNodeLabel?: string | null;
  initialTraceDepth?: number;
  initialArticleTrackTitle?: string | null;
  dateSortOrder?: "desc" | "asc";
  onDateSortOrderChange?: (order: "desc" | "asc") => void;
  layoutMode?: "force" | "radial";
  onLayoutModeChange?: (mode: "force" | "radial") => void;
  onInspectArticle?: (link: CausalLink) => void;
  heightClassName?: string;
  showToolbar?: boolean;
}

interface EnrichedItem {
  link: CausalLink;
  folder: string;
  key: string;
}

interface ConnectedSetInfo {
  id: string;
  index: number;
  nodeIds: Set<string>;
  edgeKeys: Set<string>;
  nodeCount: number;
  edgeCount: number;
  maxChainLength: number;
  topLabels: string[];
}

interface GraphNodeDatum extends d3.SimulationNodeDatum {
  id: string;
  label: string;
  folder: string;
  inSelectedFolder: boolean;
  period: string;
  weight: number;
  inDegree: number;
  outDegree: number;
  hopDepth: number | null; // 0 = selected node, +k = downstream, -k = upstream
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
  inSelectedFolder: boolean;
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
  noteIndex: NoteLookupIndex,
  folderColumnSource: "D" | "N"
): string {
  const note = findNoteByLinkFast(link, noteIndex);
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
  initialFocusNodeLabel = null,
  initialTraceDepth = 2,
  initialArticleTrackTitle = null,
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
  const [expandFolderChains, setExpandFolderChains] = useState<boolean>(true); // フォルダ外のつながりもセットで引き込む
  const [selectedChainSetId, setSelectedChainSetId] = useState<string>("all"); // "all" | "multi-only" | "set-X"
  const [searchQuery, setSearchQuery] = useState<string>(initialSearchQuery || "");
  const [showEdgeLabels, setShowEdgeLabels] = useState<boolean>(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(() =>
    initialFocusNodeLabel ? `n:${initialFocusNodeLabel.trim()}` : null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  // N階層トレース（選択ノードから何階層まで表示するか）
  const [traceDepth, setTraceDepth] = useState<number>(Math.max(1, initialTraceDepth || 2));
  const [traceDirection, setTraceDirection] = useState<"both" | "downstream" | "upstream">("both");
  const [isolateSubgraph, setIsolateSubgraph] = useState<boolean>(Boolean(initialFocusNodeLabel));

  // 記事から追跡モーダル/ピッカー
  const [isArticlePickerOpen, setIsArticlePickerOpen] = useState<boolean>(Boolean(initialArticleTrackTitle));
  const [articlePickerSearch, setArticlePickerSearch] = useState<string>("");
  const [pickedArticleTitle, setPickedArticleTitle] = useState<string | null>(initialArticleTrackTitle);

  // 外部AI理由レポートプロンプト表示・コピー状態
  const [isPromptPreviewOpen, setIsPromptPreviewOpen] = useState<boolean>(false);
  const [promptCopiedFeedback, setPromptCopiedFeedback] = useState<boolean>(false);

  const zoomScaleRef = useRef<number>(1);

  useEffect(() => {
    if (initialFolderFilter) setActiveFolder(initialFolderFilter);
  }, [initialFolderFilter]);

  useEffect(() => {
    if (initialSearchQuery !== undefined) setSearchQuery(initialSearchQuery);
  }, [initialSearchQuery]);

  useEffect(() => {
    if (initialFocusNodeLabel) {
      setSelectedNodeId(`n:${initialFocusNodeLabel.trim()}`);
      setSelectedEdgeId(null);
      setIsolateSubgraph(true);
    }
  }, [initialFocusNodeLabel]);

  useEffect(() => {
    if (initialArticleTrackTitle) {
      setPickedArticleTitle(initialArticleTrackTitle);
      setIsArticlePickerOpen(true);
    }
  }, [initialArticleTrackTitle]);

  const noteLookupIndex = useMemo(() => buildNoteLookupIndex(notes || []), [notes]);

  // 1. Resolve folders & sort links by date
  const enrichedLinks: EnrichedItem[] = useMemo(() => {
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
      folder: resolveFolder(l, noteLookupIndex, folderColumnSource),
      key: l.id || `edge-${idx}-${l.source}-${l.target}`
    }));
  }, [links, noteLookupIndex, folderColumnSource, dateSortOrder]);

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

  // 1-b. Compute Connected Components ("つながりセット") across ALL links
  const { connectedSets, itemSetMap } = useMemo(() => {
    const adj = new Map<string, Set<string>>();
    const nodeToEdges = new Map<string, Set<string>>();
    const dirAdj = new Map<string, Set<string>>();

    enrichedLinks.forEach((item) => {
      const s = (item.link.source || "").trim();
      const t = (item.link.target || "").trim();
      if (!s || !t) return;
      const sId = `n:${s}`;
      const tId = `n:${t}`;
      if (!adj.has(sId)) adj.set(sId, new Set());
      if (!adj.has(tId)) adj.set(tId, new Set());
      adj.get(sId)!.add(tId);
      adj.get(tId)!.add(sId);

      if (!dirAdj.has(sId)) dirAdj.set(sId, new Set());
      dirAdj.get(sId)!.add(tId);

      if (!nodeToEdges.has(sId)) nodeToEdges.set(sId, new Set());
      if (!nodeToEdges.has(tId)) nodeToEdges.set(tId, new Set());
      nodeToEdges.get(sId)!.add(item.key);
      nodeToEdges.get(tId)!.add(item.key);
    });

    const visited = new Set<string>();
    const rawSets: Array<{ nodeIds: Set<string>; edgeKeys: Set<string>; maxChainLength: number }> = [];

    const estimateLongestChain = (compNodes: Set<string>) => {
      // Strictly bounded DFS (depth <= 12, max 400 visits per component) to guarantee <1ms even on cyclic dense graphs
      let best = 1;
      let steps = 0;
      const MAX_STEPS = 400;
      const MAX_DEPTH = 12;
      const dfs = (u: string, stack: Set<string>, depth: number): number => {
        if (steps >= MAX_STEPS || depth >= MAX_DEPTH) return 0;
        steps++;
        let maxD = 0;
        const nexts = dirAdj.get(u);
        if (!nexts) return 0;
        for (const v of nexts) {
          if (steps >= MAX_STEPS) break;
          if (!stack.has(v)) {
            stack.add(v);
            const d = 1 + dfs(v, stack, depth + 1);
            if (d > maxD) maxD = d;
            stack.delete(v);
          }
        }
        return maxD;
      };
      let checked = 0;
      for (const n of compNodes) {
        if (checked++ >= 25 || steps >= MAX_STEPS) break;
        const d = dfs(n, new Set([n]), 0);
        if (d > best) best = d;
      }
      return best;
    };

    for (const startNode of adj.keys()) {
      if (visited.has(startNode)) continue;
      const compNodes = new Set<string>();
      const compEdges = new Set<string>();
      const queue = [startNode];
      visited.add(startNode);

      while (queue.length > 0) {
        const cur = queue.shift()!;
        compNodes.add(cur);
        nodeToEdges.get(cur)?.forEach((ek) => compEdges.add(ek));
        adj.get(cur)?.forEach((nb) => {
          if (!visited.has(nb)) {
            visited.add(nb);
            queue.push(nb);
          }
        });
      }

      rawSets.push({
        nodeIds: compNodes,
        edgeKeys: compEdges,
        maxChainLength: estimateLongestChain(compNodes)
      });
    }

    // Sort sets: largest edgeCount / maxChainLength first ("特にたくさん連なっているもの")
    rawSets.sort(
      (a, b) =>
        b.edgeKeys.size - a.edgeKeys.size ||
        b.maxChainLength - a.maxChainLength ||
        b.nodeIds.size - a.nodeIds.size
    );

    const setMap = new Map<string, string>();
    const sets: ConnectedSetInfo[] = rawSets.map((rs, idx) => {
      const id = `set-${idx + 1}`;
      rs.edgeKeys.forEach((ek) => setMap.set(ek, id));
      // Pick top 2 degree labels as representative title
      const degList = Array.from(rs.nodeIds).map((nid) => ({
        label: nid.slice(2),
        deg: adj.get(nid)?.size || 0
      }));
      degList.sort((a, b) => b.deg - a.deg);
      return {
        id,
        index: idx + 1,
        nodeIds: rs.nodeIds,
        edgeKeys: rs.edgeKeys,
        nodeCount: rs.nodeIds.size,
        edgeCount: rs.edgeKeys.size,
        maxChainLength: rs.maxChainLength,
        topLabels: degList.slice(0, 2).map((d) => d.label)
      };
    });

    return { connectedSets: sets, itemSetMap: setMap };
  }, [enrichedLinks]);

  // 2. Folder + Chain Expansion + Connected Set + Search Filtering
  const folderItemSet = useMemo(() => {
    const s = new Set<string>();
    enrichedLinks.forEach((item) => {
      if (activeFolder === "すべて" || item.folder === activeFolder) {
        s.add(item.key);
      }
    });
    return s;
  }, [enrichedLinks, activeFolder]);

  const filteredItems = useMemo(() => {
    // Step A: Folder filter (with optional connected-set expansion across folders)
    let baseItems = enrichedLinks;
    if (activeFolder !== "すべて") {
      if (expandFolderChains) {
        // Include ALL links belonging to any connected set that touches this folder!
        const touchedSets = new Set<string>();
        enrichedLinks.forEach((item) => {
          if (item.folder === activeFolder) {
            const sid = itemSetMap.get(item.key);
            if (sid) touchedSets.add(sid);
          }
        });
        baseItems = enrichedLinks.filter((item) => {
          const sid = itemSetMap.get(item.key);
          return item.folder === activeFolder || (sid && touchedSets.has(sid));
        });
      } else {
        baseItems = enrichedLinks.filter((item) => item.folder === activeFolder);
      }
    }

    // Step B: Connected Set filter
    if (selectedChainSetId === "multi-only") {
      const multiSets = new Set(connectedSets.filter((cs) => cs.edgeCount >= 2).map((cs) => cs.id));
      baseItems = baseItems.filter((item) => {
        const sid = itemSetMap.get(item.key);
        return sid ? multiSets.has(sid) : false;
      });
    } else if (selectedChainSetId.startsWith("set-")) {
      baseItems = baseItems.filter((item) => itemSetMap.get(item.key) === selectedChainSetId);
    }

    // Step C: Search Query
    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseItems;
    return baseItems.filter(
      (item) =>
        item.link.source.toLowerCase().includes(q) ||
        item.link.target.toLowerCase().includes(q) ||
        (item.link.reason && item.link.reason.toLowerCase().includes(q)) ||
        (item.link.articleTitle && item.link.articleTitle.toLowerCase().includes(q)) ||
        item.folder.toLowerCase().includes(q)
    );
  }, [
    enrichedLinks,
    activeFolder,
    expandFolderChains,
    selectedChainSetId,
    connectedSets,
    itemSetMap,
    searchQuery
  ]);

  // 3. N-Hierarchy Hop Computation from Selected Node
  const hierarchyInfo = useMemo(() => {
    const nodeHopMap = new Map<string, number>(); // signed or min distance: 0 = root, +k = downstream, -k = upstream
    const includedEdgeKeys = new Set<string>();

    if (!selectedNodeId) {
      return { nodeHopMap, includedEdgeKeys, downstreamPaths: [] as string[][], upstreamPaths: [] as string[][] };
    }

    const outAdj = new Map<string, Array<{ next: string; key: string }>>();
    const inAdj = new Map<string, Array<{ prev: string; key: string }>>();

    filteredItems.forEach((item) => {
      const s = (item.link.source || "").trim();
      const t = (item.link.target || "").trim();
      if (!s || !t) return;
      const sId = `n:${s}`;
      const tId = `n:${t}`;
      if (!outAdj.has(sId)) outAdj.set(sId, []);
      if (!inAdj.has(tId)) inAdj.set(tId, []);
      outAdj.get(sId)!.push({ next: tId, key: item.key });
      inAdj.get(tId)!.push({ prev: sId, key: item.key });
    });

    nodeHopMap.set(selectedNodeId, 0);

    // BFS Downstream
    if (traceDirection === "both" || traceDirection === "downstream") {
      const q: Array<{ id: string; depth: number }> = [{ id: selectedNodeId, depth: 0 }];
      const seen = new Set<string>([selectedNodeId]);
      while (q.length > 0) {
        const { id, depth } = q.shift()!;
        if (depth >= traceDepth) continue;
        for (const edge of outAdj.get(id) || []) {
          includedEdgeKeys.add(edge.key);
          if (!seen.has(edge.next)) {
            seen.add(edge.next);
            if (!nodeHopMap.has(edge.next)) nodeHopMap.set(edge.next, depth + 1);
            q.push({ id: edge.next, depth: depth + 1 });
          }
        }
      }
    }

    // BFS Upstream
    if (traceDirection === "both" || traceDirection === "upstream") {
      const q: Array<{ id: string; depth: number }> = [{ id: selectedNodeId, depth: 0 }];
      const seen = new Set<string>([selectedNodeId]);
      while (q.length > 0) {
        const { id, depth } = q.shift()!;
        if (depth >= traceDepth) continue;
        for (const edge of inAdj.get(id) || []) {
          includedEdgeKeys.add(edge.key);
          if (!seen.has(edge.prev)) {
            seen.add(edge.prev);
            if (!nodeHopMap.has(edge.prev)) nodeHopMap.set(edge.prev, -(depth + 1));
            q.push({ id: edge.prev, depth: depth + 1 });
          }
        }
      }
    }

    // Also include edges where both endpoints are within nodeHopMap
    filteredItems.forEach((item) => {
      const sId = `n:${(item.link.source || "").trim()}`;
      const tId = `n:${(item.link.target || "").trim()}`;
      const sH = nodeHopMap.get(sId);
      const tH = nodeHopMap.get(tId);
      if (sH !== undefined && tH !== undefined) {
        // Keep edge if it aligns with traced distance
        if (Math.abs(sH) < traceDepth || Math.abs(tH) < traceDepth) {
          includedEdgeKeys.add(item.key);
        }
      }
    });

    // Collect readable downstream & upstream chain paths up to traceDepth (deduplicated & step-capped)
    const downstreamPaths: string[][] = [];
    const upstreamPaths: string[][] = [];
    let walkSteps = 0;
    const MAX_WALK_STEPS = 600;

    const walkDown = (cur: string, path: string[], d: number) => {
      if (downstreamPaths.length >= 25 || walkSteps >= MAX_WALK_STEPS) return;
      walkSteps++;
      const seenTargets = new Set<string>();
      const nexts: string[] = [];
      for (const e of outAdj.get(cur) || []) {
        const lbl = e.next.slice(2);
        if (!seenTargets.has(e.next) && !path.includes(lbl)) {
          seenTargets.add(e.next);
          nexts.push(e.next);
        }
      }
      if (d >= traceDepth || nexts.length === 0) {
        if (path.length > 1) downstreamPaths.push(path);
        return;
      }
      for (const nxt of nexts) {
        if (downstreamPaths.length >= 25 || walkSteps >= MAX_WALK_STEPS) break;
        walkDown(nxt, [...path, nxt.slice(2)], d + 1);
      }
    };

    const walkUp = (cur: string, path: string[], d: number) => {
      if (upstreamPaths.length >= 25 || walkSteps >= MAX_WALK_STEPS) return;
      walkSteps++;
      const seenSources = new Set<string>();
      const prevs: string[] = [];
      for (const e of inAdj.get(cur) || []) {
        const lbl = e.prev.slice(2);
        if (!seenSources.has(e.prev) && !path.includes(lbl)) {
          seenSources.add(e.prev);
          prevs.push(e.prev);
        }
      }
      if (d >= traceDepth || prevs.length === 0) {
        if (path.length > 1) upstreamPaths.push([...path].reverse());
        return;
      }
      for (const prv of prevs) {
        if (upstreamPaths.length >= 25 || walkSteps >= MAX_WALK_STEPS) break;
        walkUp(prv, [...path, prv.slice(2)], d + 1);
      }
    };

    walkDown(selectedNodeId, [selectedNodeId.slice(2)], 0);
    walkUp(selectedNodeId, [selectedNodeId.slice(2)], 0);

    return { nodeHopMap, includedEdgeKeys, downstreamPaths, upstreamPaths };
  }, [selectedNodeId, filteredItems, traceDepth, traceDirection]);

  // Apply subgraph isolation if active
  const visibleItems = useMemo(() => {
    if (isolateSubgraph && selectedNodeId && hierarchyInfo.nodeHopMap.size > 0) {
      return filteredItems.filter((item) => hierarchyInfo.includedEdgeKeys.has(item.key));
    }
    return filteredItems;
  }, [filteredItems, isolateSubgraph, selectedNodeId, hierarchyInfo]);

  // 4. Build Graph Nodes & Edges (separated from nodeHopMap so clicking a node without isolate doesn't re-run D3 simulation!)
  const isolatedMissingNodeId =
    isolateSubgraph && selectedNodeId ? selectedNodeId : null;

  const graphData = useMemo(() => {
    const nodeMap = new Map<string, GraphNodeDatum>();
    const rawEdges: Array<{
      id: string;
      source: string;
      target: string;
      polarity: "+" | "-";
      reason: string;
      folder: string;
      inSelectedFolder: boolean;
      period: string;
      link: CausalLink;
    }> = [];

    visibleItems.forEach(({ link, folder, key }) => {
      const s = (link.source || "").trim();
      const t = (link.target || "").trim();
      if (!s || !t) return;

      const sId = `n:${s}`;
      const tId = `n:${t}`;
      const period = link.periodKey || "不明";
      const inFolder = activeFolder === "すべて" || folder === activeFolder;

      if (!nodeMap.has(sId)) {
        nodeMap.set(sId, {
          id: sId,
          label: s,
          folder,
          inSelectedFolder: inFolder,
          period,
          weight: 1,
          inDegree: 0,
          outDegree: 1,
          hopDepth: null,
          x: 550,
          y: 360
        });
      } else {
        const n = nodeMap.get(sId)!;
        n.weight += 1;
        n.outDegree += 1;
        if (inFolder) n.inSelectedFolder = true;
      }

      if (!nodeMap.has(tId)) {
        nodeMap.set(tId, {
          id: tId,
          label: t,
          folder,
          inSelectedFolder: inFolder,
          period,
          weight: 1,
          inDegree: 1,
          outDegree: 0,
          hopDepth: null,
          x: 550,
          y: 360
        });
      } else {
        const n = nodeMap.get(tId)!;
        n.weight += 1;
        n.inDegree += 1;
        if (inFolder) n.inSelectedFolder = true;
      }

      rawEdges.push({
        id: key,
        source: sId,
        target: tId,
        polarity: detectPolarity(link.reason || ""),
        reason: link.reason || "",
        folder,
        inSelectedFolder: inFolder,
        period,
        link
      });
    });

    // If isolated node has 0 visible edges, keep the node visible
    if (isolatedMissingNodeId && !nodeMap.has(isolatedMissingNodeId)) {
      const label = isolatedMissingNodeId.slice(2);
      nodeMap.set(isolatedMissingNodeId, {
        id: isolatedMissingNodeId,
        label,
        folder: activeFolder !== "すべて" ? activeFolder : "未分類",
        inSelectedFolder: true,
        period: "—",
        weight: 1,
        inDegree: 0,
        outDegree: 0,
        hopDepth: 0,
        x: 550,
        y: 360
      });
    }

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

      return { ...e, curveOffset };
    });

    const nodes = Array.from(nodeMap.values());
    return { nodes, edges, nodeMap };
  }, [visibleItems, activeFolder, isolatedMissingNodeId]);

  // 5. Article-to-Node Index ("記事から追跡")
  const articleTrackGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        title: string;
        links: CausalLink[];
        nodes: Array<{ label: string; role: "原因" | "結果" | "両方" }>;
      }
    >();

    enrichedLinks.forEach(({ link }) => {
      const title = (link.articleTitle || "").trim();
      if (!title) return;
      if (!map.has(title)) {
        map.set(title, { title, links: [], nodes: [] });
      }
      map.get(title)!.links.push(link);
    });

    return Array.from(map.values())
      .map((grp) => {
        const roleMap = new Map<string, { cause: boolean; effect: boolean }>();
        grp.links.forEach((l) => {
          if (l.source) {
            const s = l.source.trim();
            const cur = roleMap.get(s) || { cause: false, effect: false };
            cur.cause = true;
            roleMap.set(s, cur);
          }
          if (l.target) {
            const t = l.target.trim();
            const cur = roleMap.get(t) || { cause: false, effect: false };
            cur.effect = true;
            roleMap.set(t, cur);
          }
        });
        const nodesList = Array.from(roleMap.entries()).map(([label, r]) => ({
          label,
          role: (r.cause && r.effect ? "両方" : r.cause ? "原因" : "結果") as "原因" | "結果" | "両方"
        }));
        return { ...grp, nodes: nodesList };
      })
      .sort((a, b) => b.links.length - a.links.length || a.title.localeCompare(b.title, "ja"));
  }, [enrichedLinks]);

  const filteredArticleGroups = useMemo(() => {
    const q = articlePickerSearch.trim().toLowerCase();
    if (!q) return articleTrackGroups;
    return articleTrackGroups.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.nodes.some((n) => n.label.toLowerCase().includes(q))
    );
  }, [articleTrackGroups, articlePickerSearch]);

  const selectedArticleGroup = useMemo(() => {
    if (!pickedArticleTitle) return null;
    const clean = pickedArticleTitle.trim().toLowerCase();
    return (
      articleTrackGroups.find((g) => g.title.trim().toLowerCase() === clean) ||
      articleTrackGroups.find(
        (g) =>
          g.title.toLowerCase().includes(clean) || clean.includes(g.title.toLowerCase())
      ) ||
      null
    );
  }, [pickedArticleTitle, articleTrackGroups]);

  // 6. Layout positions (Force-directed via D3 OR Radial ring) + Interactive Drag
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map());
  const positionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const SVG_W = 1100;
  const SVG_H = 720;

  useEffect(() => {
    const nodesCopy: GraphNodeDatum[] = graphData.nodes.map((n) => ({
      ...n,
      hopDepth: hierarchyInfo.nodeHopMap.get(n.id) ?? null
    }));
    const edgesCopy = graphData.edges.map((e) => ({ source: e.source, target: e.target }));

    if (nodesCopy.length === 0) {
      positionsRef.current = new Map();
      setPositions(new Map());
      return;
    }

    if (layoutMode === "radial") {
      const cx = SVG_W / 2;
      const cy = SVG_H / 2;
      const rBase = Math.max(190, Math.min(420, nodesCopy.length * 14));
      const nextMap = new Map<string, { x: number; y: number }>();
      nodesCopy.forEach((n, i) => {
        if (isolateSubgraph && selectedNodeId && n.id === selectedNodeId) {
          nextMap.set(n.id, { x: cx, y: cy });
          return;
        }
        const angle = (i / nodesCopy.length) * Math.PI * 2 - Math.PI / 2;
        const ringFactor =
          isolateSubgraph && n.hopDepth !== null
            ? 0.45 + 0.3 * Math.min(3, Math.abs(n.hopDepth))
            : 0.85 + 0.15 * Math.min(1, n.weight / 6);
        const x = cx + rBase * ringFactor * Math.cos(angle);
        const y = cy + rBase * ringFactor * Math.sin(angle);
        nextMap.set(n.id, { x, y });
      });
      positionsRef.current = nextMap;
      setPositions(nextMap);
      return;
    }

    const count = nodesCopy.length;
    const linkDist = count > 40 ? 135 : count > 20 ? 155 : 175;
    const chargeStrength = count > 40 ? -420 : count > 20 ? -520 : -650;

    nodesCopy.forEach((n, i) => {
      if (isolateSubgraph && n.hopDepth !== null) {
        // Place left-to-right by hopDepth so upstream -> center -> downstream flows naturally!
        n.x = SVG_W / 2 + n.hopDepth * 175;
        n.y = SVG_H / 2 + ((i % 5) - 2) * 55;
      } else {
        const a = (i / count) * Math.PI * 2;
        const rad = 120 + (i % 3) * 60;
        n.x = SVG_W / 2 + rad * Math.cos(a);
        n.y = SVG_H / 2 + rad * Math.sin(a);
      }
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
      .force("charge", d3.forceManyBody().strength(chargeStrength).theta(0.95))
      .force("center", d3.forceCenter(SVG_W / 2, SVG_H / 2))
      .force(
        "collide",
        d3.forceCollide<GraphNodeDatum>().radius((d) => Math.min(54, 34 + d.weight * 2.5)).iterations(1)
      );

    if (isolateSubgraph && isolatedMissingNodeId) {
      sim.force(
        "x",
        d3.forceX<GraphNodeDatum>((d) => SVG_W / 2 + (d.hopDepth ?? 0) * 180).strength(0.35)
      );
      sim.force("y", d3.forceY(SVG_H / 2).strength(0.06));
    } else {
      sim.force("x", d3.forceX(SVG_W / 2).strength(0.04));
      sim.force("y", d3.forceY(SVG_H / 2).strength(0.04));
    }

    sim.stop();
    const ticks = count > 120 ? 90 : count > 60 ? 120 : Math.min(200, Math.max(100, count * 3));
    for (let i = 0; i < ticks; i++) sim.tick();

    const nextMap = new Map<string, { x: number; y: number }>();
    nodesCopy.forEach((n) => {
      nextMap.set(n.id, { x: n.x ?? SVG_W / 2, y: n.y ?? SVG_H / 2 });
    });
    positionsRef.current = nextMap;
    setPositions(nextMap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphData, layoutMode, isolateSubgraph, isolatedMissingNodeId]);

  // 7. SVG Zoom & Pan + Focus on Node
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

  const focusCameraOnNode = useCallback((nodeId: string) => {
    const svgEl = svgRef.current;
    const zoom = zoomBehaviorRef.current;
    const pos = positionsRef.current.get(nodeId);
    if (!svgEl || !zoom || !pos) return;

    const scale = 1.15;
    const tx = SVG_W / 2 - pos.x * scale;
    const ty = SVG_H / 2 - pos.y * scale;
    d3.select(svgEl)
      .transition()
      .duration(350)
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
        zoomScaleRef.current = event.transform.k;
      });

    zoomBehaviorRef.current = zoom;
    const sel = d3.select(svgEl);
    sel.call(zoom);
    sel.on("dblclick.zoom", null);

    return () => {
      sel.on(".zoom", null);
    };
  }, []);

  useEffect(() => {
    if (positionsRef.current.size > 0) {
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

  const handleJumpToNodeFromArticle = (nodeLabel: string) => {
    const targetId = `n:${nodeLabel.trim()}`;
    setSearchQuery("");
    setSelectedChainSetId("all");
    setActiveFolder("すべて");
    setSelectedEdgeId(null);
    setSelectedNodeId(targetId);
    setIsolateSubgraph(true);
    setIsArticlePickerOpen(false);
    setTimeout(() => focusCameraOnNode(targetId), 120);
  };

  // Node dragging (RAF-throttled so dragging never floods React renders)
  const dragStateRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startNodeX: number;
    startNodeY: number;
    moved: boolean;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
    };
  }, []);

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
    const k = zoomScaleRef.current || 1;

    const dxPx = e.clientX - drag.startClientX;
    const dyPx = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dxPx, dyPx) > 4) drag.moved = true;
    if (!drag.moved) return;

    const nextX = drag.startNodeX + (dxPx * scaleToSvgX) / k;
    const nextY = drag.startNodeY + (dyPx * scaleToSvgY) / k;

    const nextMap = new Map(positionsRef.current);
    nextMap.set(drag.nodeId, { x: nextX, y: nextY });
    positionsRef.current = nextMap;

    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        setPositions(new Map(positionsRef.current));
      });
    }
  };

  const handleSvgPointerUp = () => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
      setPositions(new Map(positionsRef.current));
    }
    if (!drag.moved) {
      setSelectedEdgeId(null);
      setSelectedNodeId((prev) => {
        const next = prev === drag.nodeId ? null : drag.nodeId;
        if (!next) setIsolateSubgraph(false);
        return next;
      });
    }
    dragStateRef.current = null;
  };

  // Highlight state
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

  const selectedNode = useMemo(
    () => (selectedNodeId ? graphData.nodeMap.get(selectedNodeId) || null : null),
    [selectedNodeId, graphData.nodeMap]
  );
  const selectedEdge = useMemo(
    () => (selectedEdgeId ? graphData.edges.find((e) => e.id === selectedEdgeId) || null : null),
    [selectedEdgeId, graphData.edges]
  );

  const multiChainSets = useMemo(
    () => connectedSets.filter((cs) => cs.edgeCount >= 2),
    [connectedSets]
  );

  // 選択中のノードまたはエッジに対する「因果リンクが成り立つ理由のレポート」用プロンプト生成
  const activeReasonReportPrompt = useMemo(() => {
    const findNoteForLink = (l: CausalLink): Note | undefined =>
      findNoteByLinkFast(l, noteLookupIndex);

    if (selectedEdge) {
      const link = selectedEdge.link;
      const sLabel = selectedEdge.source.slice(2);
      const tLabel = selectedEdge.target.slice(2);
      const relNote = findNoteForLink(link);
      const surroundingLinks = graphData.edges
        .filter(
          (e) =>
            e.id !== selectedEdge.id &&
            (e.source === selectedEdge.source ||
              e.target === selectedEdge.source ||
              e.source === selectedEdge.target ||
              e.target === selectedEdge.target)
        )
        .slice(0, 10)
        .map(
          (e) =>
            `- ${e.source.slice(2)} ➔ ${e.target.slice(2)} (${e.reason || "理由記載なし"})`
        );

      const noteSnippet = relNote
        ? `\n## 📄 参照元記事の抜粋\nタイトル: ${relNote.title}\n${(
            relNote.summary ||
            relNote.content ||
            ""
          ).slice(0, 1200)}`
        : "";

      const surroundingBlock =
        surroundingLinks.length > 0
          ? `\n## 🌐 ネットワーク上の周辺つながり（前後関係）\n${surroundingLinks.join("\n")}`
          : "";

      return `あなたは経済・産業・技術・社会構造に精通した因果分析アナリストです。
ネットワーク図で選択された以下の因果リンクについて、「なぜこの因果関係が成り立つのか」を論理的・構造的に解き明かす詳細レポートを作成してください。

## 🎯 分析対象の因果リンク
- 原因 (Source): ${sLabel}
- 結果 (Target): ${tLabel}
- 方向・極性: ${selectedEdge.polarity === "-" ? "抑制・負の影響 (-)" : "促進・正の影響 (+)"}
- 登録済みの理由メモ: ${selectedEdge.reason || "（未記載）"}
- フォルダ / 期間: ${selectedEdge.folder} / ${link.weekLabel ? `${link.weekLabel} (${link.periodKey})` : selectedEdge.period}
- 参照記事タイトル: ${link.articleTitle || "（なし）"}${noteSnippet}${surroundingBlock}

## 📝 レポートに必ず含めてほしい構成
1. **結論：この因果リンクが成り立つ核心的理由（2〜3行で簡潔に）**
2. **因果成立のメカニズム（ステップ別解説）**
   - 原因「${sLabel}」がどのような中間プロセス・行動・市場力学・制度変化を経て結果「${tLabel}」を引き起こすのか、段階的に説明してください。
3. **成立を支える前提条件・媒介変数**
   - この因果が成り立つために必要な背景条件や、効果を強めるドライバーは何ですか？
4. **例外条件・反証リスク（因果が成り立たなくなるケース）**
   - どのような状況変化や制約があると、この因果関係が弱まったり逆転したりする可能性がありますか？
5. **周辺ネットワークを踏まえた波及シナリオ**
   - 次の波及先や、今後の観察ポイント（先行指標）を簡潔にまとめてください。`;
    }

    if (selectedNode) {
      const targetLabel = selectedNode.label;
      const connectedEdges = graphData.edges.filter(
        (e) =>
          e.source === selectedNode.id ||
          e.target === selectedNode.id ||
          (isolateSubgraph && hierarchyInfo.includedEdgeKeys.has(e.id))
      );
      const uniqueEdges = connectedEdges.slice(0, 30);

      const linksText = uniqueEdges
        .map((e, i) => {
          const dir =
            e.source === selectedNode.id
              ? "結果へ波及"
              : e.target === selectedNode.id
              ? "原因として作用"
              : "連鎖内";
          return `[${i + 1}] (${dir}) ${e.source.slice(2)} ➔ ${e.target.slice(2)}\n  - 理由メモ: ${
            e.reason || "なし"
          }\n  - 期間/記事: ${e.period}${e.link.articleTitle ? ` / ${e.link.articleTitle}` : ""}`;
        })
        .join("\n");

      const chainsList = [
        ...hierarchyInfo.downstreamPaths.map((p) => `[波及パス] ${p.join(" ➔ ")}`),
        ...hierarchyInfo.upstreamPaths.map((p) => `[遡及パス] ${p.join(" ➔ ")}`)
      ];
      const chainsText =
        chainsList.length > 0 ? chainsList.join("\n") : "（直接接続リンクのみ）";

      const relatedNotesMap = new Map<string, Note>();
      uniqueEdges.forEach((e) => {
        const n = findNoteForLink(e.link);
        if (n && !relatedNotesMap.has(n.id)) relatedNotesMap.set(n.id, n);
      });
      const notesText = Array.from(relatedNotesMap.values())
        .slice(0, 8)
        .map((n) => `### ${n.title}\n${(n.summary || n.content || "").slice(0, 700)}`)
        .join("\n\n---\n\n");

      return `あなたは経済・産業・技術・社会構造に精通した因果分析アナリストです。
ネットワーク図で選択された事象ノード「${targetLabel}」（および${traceDepth}階層以内のつながり）について、各因果リンクがなぜ成り立つのかを解き明かす総合レポートを作成してください。

## 🎯 起点ノード
- 選択ノード: ${targetLabel}
- フォルダ / 期間: ${selectedNode.folder} / ${selectedNode.period}
- 追跡範囲: 最大 ${traceDepth} 階層 (${
        traceDirection === "both"
          ? "原因・結果の双方向"
          : traceDirection === "downstream"
          ? "結果への波及方向"
          : "原因への遡及方向"
      })

## 🔗 辿れる因果連鎖パス
${chainsText}

## 📊 関連する因果リンク一覧 (${uniqueEdges.length}件)
${linksText || "（リンクなし）"}
${notesText ? `\n## 📄 関連する記事・ノート抜粋\n${notesText}` : ""}

## 📝 レポートに必ず含めてほしい構成
1. **全体像：「${targetLabel}」が因果ネットワーク内で果たしている役割**
2. **各因果リンクが成り立つ理由と論理メカニズム**
   - 上記の各リンクについて、単なる相関ではなく「なぜ A が B を引き起こすのか」の仕組み・媒介要因をわかりやすく解説してください。
3. **連鎖（数珠つなぎ）が成立する構造的背景**
   - 複数の因果が連なって波及する際、どこがボトルネック・増幅装置になっているかを説明してください。
4. **成立条件とリスク（前提が崩れる条件）・今後の見通し**`;
    }

    return "";
  }, [
    selectedEdge,
    selectedNode,
    noteLookupIndex,
    graphData.edges,
    isolateSubgraph,
    hierarchyInfo,
    traceDepth,
    traceDirection
  ]);

  const handleCopyReportPrompt = async () => {
    if (!activeReasonReportPrompt) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeReasonReportPrompt);
        ok = true;
      }
    } catch {}
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = activeReasonReportPrompt;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {}
    }
    if (ok) {
      setPromptCopiedFeedback(true);
      setTimeout(() => setPromptCopiedFeedback(false), 2500);
    } else {
      setIsPromptPreviewOpen(true);
    }
  };

  const handleDownloadReportPrompt = () => {
    if (!activeReasonReportPrompt) return;
    const baseName = selectedEdge
      ? `${selectedEdge.source.slice(2)}_${selectedEdge.target.slice(2)}`
      : selectedNode
      ? selectedNode.label
      : "causal";
    const safeName = baseName.replace(/[\\/:*?"<>|]/g, "_").slice(0, 40);
    const filename = `因果理由レポート_${safeName}_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.txt`;
    const blob = new Blob(["\uFEFF" + activeReasonReportPrompt], {
      type: "text/plain;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className={`flex flex-col bg-[#090d12] border border-[var(--border2)] rounded-xl overflow-hidden ${heightClassName}`}>
      {/* Primary Toolbar */}
      {showToolbar && (
        <div className="px-3.5 py-2.5 bg-[#161b22] border-b border-[var(--border)] space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              {/* Search */}
              <div className="relative flex-1 min-w-[150px] max-w-[230px]">
                <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ノード・理由・記事で絞込..."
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

              {/* Folder Filter + Connected Chain Expansion Toggle */}
              <div className="flex items-center gap-1 bg-[#0d1117] border border-[var(--border2)] rounded-md px-2 py-1 text-xs">
                <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <select
                  value={activeFolder}
                  onChange={(e) => {
                    setActiveFolder(e.target.value);
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                    setIsolateSubgraph(false);
                  }}
                  className="bg-transparent text-xs text-[var(--bright)] outline-none cursor-pointer max-w-[140px]"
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

              {activeFolder !== "すべて" && (
                <button
                  type="button"
                  onClick={() => setExpandFolderChains((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                    expandFolderChains
                      ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                      : "bg-[#21262d] border-[var(--border2)] text-gray-400 hover:text-white"
                  }`}
                  title="フォルダ外の因果リンクでも、つながっているものはセットとして一緒に表示します"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>つながりセット表示 {expandFolderChains ? "ON" : "OFF"}</span>
                </button>
              )}

              {/* Connected Sets / Long Chains Filter */}
              <div className="flex items-center gap-1 bg-[#0d1117] border border-emerald-500/30 rounded-md px-2 py-1 text-xs">
                <GitMerge className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <select
                  value={selectedChainSetId}
                  onChange={(e) => {
                    setSelectedChainSetId(e.target.value);
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                    setIsolateSubgraph(false);
                  }}
                  className="bg-transparent text-xs text-emerald-200 outline-none cursor-pointer max-w-[200px] font-semibold"
                  title="つながっている因果リンクのセット（クラスター）別に表示"
                >
                  <option value="all" className="bg-[#161b22]">
                    連鎖セット: すべて ({connectedSets.length}組)
                  </option>
                  {multiChainSets.length > 0 && (
                    <option value="multi-only" className="bg-[#161b22]">
                      ★ 連なり(2本以上)のみ ({multiChainSets.length}組)
                    </option>
                  )}
                  {multiChainSets.map((cs) => (
                    <option key={cs.id} value={cs.id} className="bg-[#161b22]">
                      セット#{cs.index}: {cs.topLabels.join("・")} ({cs.edgeCount}本 / 最大{cs.maxChainLength}段)
                    </option>
                  ))}
                </select>
              </div>

              {/* Article-to-Node Tracker Button */}
              <button
                type="button"
                onClick={() => setIsArticlePickerOpen((prev) => !prev)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isArticlePickerOpen
                    ? "bg-blue-600 text-white border-blue-400"
                    : "bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/40 text-blue-300"
                }`}
                title="記事を選んで、その記事内の因果ノードをネットワーク図上で追跡します"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>記事からノード追跡</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Date Sort Toggle */}
              <button
                type="button"
                onClick={() => setDateSortOrder(dateSortOrder === "desc" ? "asc" : "desc")}
                className="px-2 py-1 bg-[#21262d] hover:bg-[#30363d] text-[11px] text-gray-200 rounded-md border border-[var(--border2)] transition-colors cursor-pointer font-medium flex items-center gap-1"
                title="日付・期間の並び順を切替"
              >
                <Calendar className="w-3 h-3 text-emerald-400" />
                <span>{dateSortOrder === "desc" ? "新しい順 ▼" : "古い順 ▲"}</span>
              </button>

              {/* Layout Switch */}
              <div className="flex bg-[#0d1117] p-0.5 rounded-md border border-[var(--border2)] text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setLayoutMode("force")}
                  className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                    layoutMode === "force"
                      ? "bg-emerald-600 text-white"
                      : "text-[var(--muted)] hover:text-white"
                  }`}
                >
                  <Network className="w-3 h-3" />
                  <span>力学</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("radial")}
                  className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                    layoutMode === "radial"
                      ? "bg-sky-600 text-white"
                      : "text-[var(--muted)] hover:text-white"
                  }`}
                >
                  <Orbit className="w-3 h-3" />
                  <span>円形</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowEdgeLabels((prev) => !prev)}
                className={`px-2 py-1 rounded-md text-[11px] font-bold border cursor-pointer transition-colors ${
                  showEdgeLabels
                    ? "bg-purple-600/30 border-purple-400/50 text-purple-200"
                    : "bg-[#21262d] border-[var(--border2)] text-gray-300 hover:text-white"
                }`}
              >
                ラベル {showEdgeLabels ? "ON" : "OFF"}
              </button>

              <span className="text-[10px] px-2 py-1 rounded bg-[#0d1117] border border-[var(--border2)] text-emerald-300 font-mono font-bold">
                {graphData.nodes.length}ノード / {graphData.edges.length}リンク
              </span>
            </div>
          </div>

          {/* N-Hierarchy Depth Control Bar (Active when a node is selected) */}
          {selectedNodeId && (
            <div className="pt-2 border-t border-[var(--border2)] flex flex-wrap items-center justify-between gap-2 text-xs bg-emerald-950/20 -mx-3.5 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>起点ノード:</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-600/30 border border-emerald-400/40 text-white">
                    {selectedNodeId.slice(2)}
                  </span>
                </span>

                {/* Number Input for Hierarchy Depth */}
                <div className="flex items-center gap-1.5 bg-[#0d1117] border border-emerald-500/40 rounded-md px-2 py-1">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-[11px] text-gray-300 font-semibold">表示階層数:</span>
                  <button
                    type="button"
                    onClick={() => setTraceDepth((d) => Math.max(1, d - 1))}
                    className="w-5 h-5 rounded bg-[#21262d] hover:bg-[#30363d] text-white font-bold flex items-center justify-center cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={traceDepth}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setTraceDepth(isNaN(val) ? 1 : Math.max(1, Math.min(15, val)));
                    }}
                    className="w-11 bg-[#161b22] border border-[var(--border2)] rounded text-center text-xs font-bold text-emerald-300 py-0.5 outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => setTraceDepth((d) => Math.min(15, d + 1))}
                    className="w-5 h-5 rounded bg-[#21262d] hover:bg-[#30363d] text-white font-bold flex items-center justify-center cursor-pointer"
                  >
                    +
                  </button>
                  <span className="text-[11px] text-gray-400">階層まで</span>
                </div>

                {/* Direction Filter */}
                <div className="flex bg-[#0d1117] p-0.5 rounded-md border border-[var(--border2)] text-[11px] font-bold">
                  {(
                    [
                      ["both", "双方向 (原因＋結果)"],
                      ["downstream", "結果へ波及 (➔)"],
                      ["upstream", "原因へ遡る (⬅)"]
                    ] as const
                  ).map(([dir, label]) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setTraceDirection(dir)}
                      className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                        traceDirection === dir
                          ? "bg-blue-600 text-white"
                          : "text-[var(--muted)] hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyReportPrompt}
                  className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                  title="選択中ノードとつながる因果リンクが成り立つ理由を外部AIに聞くプロンプトをコピー"
                >
                  {promptCopiedFeedback ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-200" />
                      <span>コピー完了</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>理由レポートAIプロンプト</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsolateSubgraph((prev) => !prev)}
                  className={`px-3 py-1 rounded-md text-[11px] font-bold border cursor-pointer transition-colors ${
                    isolateSubgraph
                      ? "bg-emerald-600 text-white border-emerald-400 shadow-sm"
                      : "bg-[#21262d] text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/20"
                  }`}
                  title="選択ノードから指定階層数以内のつながりだけを抜き出して見やすく表示します"
                >
                  {isolateSubgraph
                    ? `✔ ${traceDepth}階層のみ抽出表示中`
                    : `🎯 ${traceDepth}階層だけ抽出表示`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNodeId(null);
                    setIsolateSubgraph(false);
                  }}
                  className="px-2 py-1 text-[11px] text-gray-400 hover:text-white cursor-pointer"
                >
                  選択解除
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main SVG + Article Picker + Inspector */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        {/* Article-to-Node Choice Drawer Overlay */}
        {isArticlePickerOpen && (
          <div className="w-full sm:w-[390px] bg-[#161b22] border-r border-[var(--border)] flex flex-col z-30 shadow-2xl shrink-0">
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between bg-[#12161c]">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                <FileText className="w-4 h-4 text-blue-400" />
                <span>記事からネットワークノードを追跡</span>
              </div>
              <button
                type="button"
                onClick={() => setIsArticlePickerOpen(false)}
                className="text-gray-400 hover:text-white p-1 rounded hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedArticleGroup ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setPickedArticleTitle(null)}
                    className="text-[11px] text-blue-400 hover:underline cursor-pointer"
                  >
                    ← 他の記事を選び直す
                  </button>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold">
                    {selectedArticleGroup.links.length}件の因果リンク
                  </span>
                </div>

                <div className="bg-[#0d1117] border border-[var(--border2)] rounded-lg p-3 space-y-1">
                  <div className="text-[10px] text-[var(--muted)]">選択中の記事</div>
                  <div className="font-bold text-white leading-snug">
                    {selectedArticleGroup.title}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-emerald-300">
                    どのノードからネットワーク図を追跡しますか？（選択肢）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedArticleGroup.nodes.map((nodeOpt) => (
                      <button
                        key={nodeOpt.label}
                        type="button"
                        onClick={() => handleJumpToNodeFromArticle(nodeOpt.label)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-950/50 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <span className="text-[9px] px-1 py-0.2 rounded bg-black/30 text-amber-300">
                          {nodeOpt.role}
                        </span>
                        <span>{nodeOpt.label}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[var(--border2)]">
                  <div className="text-[11px] font-bold text-[var(--bright)]">
                    この記事に含まれる因果リンク一覧 ({selectedArticleGroup.links.length}件)
                  </div>
                  {selectedArticleGroup.links.map((l, idx) => (
                    <div
                      key={l.id || idx}
                      className="bg-[#12161c] border border-[var(--border2)] rounded-lg p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap font-bold">
                        <button
                          type="button"
                          onClick={() => handleJumpToNodeFromArticle(l.source)}
                          className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 cursor-pointer"
                          title="原因ノードへジャンプ"
                        >
                          {l.source}
                        </button>
                        <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <button
                          type="button"
                          onClick={() => handleJumpToNodeFromArticle(l.target)}
                          className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 cursor-pointer"
                          title="結果ノードへジャンプ"
                        >
                          {l.target}
                        </button>
                      </div>
                      {l.reason && <p className="text-[11px] text-gray-400">{l.reason}</p>}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="p-3 border-b border-[var(--border2)]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={articlePickerSearch}
                      onChange={(e) => setArticlePickerSearch(e.target.value)}
                      placeholder="記事タイトルやキーワードで検索..."
                      className="w-full bg-[#0d1117] border border-[var(--border2)] rounded-md pl-8 pr-3 py-1.5 text-xs text-[var(--bright)] placeholder-[var(--muted)]"
                    />
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
                  {filteredArticleGroups.length === 0 ? (
                    <div className="text-center text-gray-500 py-8">
                      該当する記事が見つかりません
                    </div>
                  ) : (
                    filteredArticleGroups.map((grp) => (
                      <button
                        key={grp.title}
                        type="button"
                        onClick={() => setPickedArticleTitle(grp.title)}
                        className="w-full text-left bg-[#12161c] hover:bg-[#1c2330] border border-[var(--border2)] hover:border-blue-500/50 rounded-lg p-3 space-y-1.5 cursor-pointer transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-gray-100 line-clamp-2">{grp.title}</span>
                          <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold">
                            {grp.links.length}因果
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {grp.nodes.slice(0, 5).map((n) => (
                            <span
                              key={n.label}
                              className="text-[10px] px-1.5 py-0.2 rounded bg-[#0d1117] border border-[var(--border2)] text-gray-300"
                            >
                              {n.label}
                            </span>
                          ))}
                          {grp.nodes.length > 5 && (
                            <span className="text-[10px] text-gray-500">
                              +{grp.nodes.length - 5}
                            </span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SVG Interactive Canvas */}
        <div className="flex-1 relative overflow-hidden bg-[#090d12]">
          {graphData.nodes.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 space-y-2">
              <Network className="w-10 h-10 text-gray-600" />
              <div className="text-sm font-bold text-gray-300">
                条件に一致する因果リンクがありません
              </div>
              <p className="text-xs text-gray-500">
                検索条件やフォルダ・セット絞り込みをリセットしてご確認ください。
              </p>
              {(activeFolder !== "すべて" || searchQuery || selectedChainSetId !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveFolder("すべて");
                    setSelectedChainSetId("all");
                    setSearchQuery("");
                    setIsolateSubgraph(false);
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
                  setIsolateSubgraph(false);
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
                  setIsolateSubgraph(false);
                }}
              />

              <g ref={zoomLayerRef}>
                {/* Edges */}
                {graphData.edges.map((edge) => {
                  const sPos = positions.get(edge.source);
                  const tPos = positions.get(edge.target);
                  if (!sPos || !tPos) return null;

                  const sNode = graphData.nodeMap.get(edge.source);
                  const tNode = graphData.nodeMap.get(edge.target);
                  const tRadius = Math.min(34, 18 + (tNode?.weight || 1) * 2.2) + 6;
                  const sRadius = Math.min(34, 18 + (sNode?.weight || 1) * 2.2) + 2;

                  const isSel = selectedEdgeId === edge.id;
                  const isHov = hoveredEdgeId === edge.id;
                  const isConnNode = connectedToActiveNode.edgeIds.has(edge.id);
                  const inTrace =
                    selectedNodeId !== null && hierarchyInfo.includedEdgeKeys.has(edge.id);
                  const isHighlighted = isSel || isHov || isConnNode || inTrace;
                  const isDimmed =
                    (activeNodeId !== null && !isConnNode && !inTrace) ||
                    (activeEdgeId !== null && !isSel && !isHov);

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
                        setIsolateSubgraph(false);
                        setSelectedEdgeId((prev) => (prev === edge.id ? null : edge.id));
                      }}
                    >
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={isHighlighted ? 2.6 : 1.5}
                        strokeDasharray={!edge.inSelectedFolder && activeFolder !== "すべて" ? "4 3" : undefined}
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

                  const hopDepth = hierarchyInfo.nodeHopMap.get(node.id) ?? null;
                  const isSel = selectedNodeId === node.id;
                  const isHov = hoveredNodeId === node.id;
                  const isEdgeEnd =
                    activeEdgeObj !== null &&
                    (activeEdgeObj.source === node.id || activeEdgeObj.target === node.id);
                  const isNeighbor = connectedToActiveNode.nodeIds.has(node.id);
                  const inTrace = selectedNodeId !== null && hopDepth !== null;
                  const isDimmed =
                    (activeNodeId !== null && !isNeighbor && !inTrace) ||
                    (activeEdgeObj !== null && !isEdgeEnd);

                  const radius = Math.min(34, 18 + node.weight * 2.2);

                  let fill = "#1e3a5f";
                  let stroke = "#58a6ff";
                  if (node.outDegree > node.inDegree * 1.4) {
                    fill = "#3b2809";
                    stroke = "#f59e0b";
                  } else if (node.inDegree > node.outDegree * 1.4) {
                    fill = "#064e3b";
                    stroke = "#34d399";
                  }

                  if (!node.inSelectedFolder && activeFolder !== "すべて") {
                    fill = "#241e38";
                    stroke = "#a78bfa";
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
                      opacity={isDimmed ? 0.16 : 1}
                      onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                      onPointerEnter={() => {
                        if (!dragStateRef.current) setHoveredNodeId(node.id);
                      }}
                      onPointerLeave={() =>
                        setHoveredNodeId((prev) => (prev === node.id ? null : prev))
                      }
                    >
                      {(isSel || isHov) && (
                        <circle
                          r={radius + 6}
                          fill="none"
                          stroke="#34d399"
                          strokeOpacity={0.5}
                          strokeWidth={3}
                        />
                      )}
                      <circle
                        r={radius}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSel || isHov ? 2.8 : 1.8}
                        strokeDasharray={!node.inSelectedFolder && activeFolder !== "すべて" ? "4 2" : undefined}
                      />

                      {/* Hop Depth Badge when tracing */}
                      {selectedNodeId !== null && hopDepth !== null && (
                        <g transform={`translate(${-radius * 0.72}, ${-radius * 0.72})`}>
                          <rect
                            x={-13}
                            y={-8}
                            width={26}
                            height={16}
                            rx={6}
                            fill={
                              hopDepth === 0
                                ? "#10b981"
                                : hopDepth > 0
                                ? "#0ea5e9"
                                : "#f59e0b"
                            }
                          />
                          <text
                            x={0}
                            y={3}
                            fill="#090d12"
                            fontSize={8.5}
                            fontWeight="bold"
                            textAnchor="middle"
                          >
                            {hopDepth === 0
                              ? "起点"
                              : hopDepth > 0
                              ? `+${hopDepth}段`
                              : `${hopDepth}段`}
                          </text>
                        </g>
                      )}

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

                      <rect
                        x={-(displayLabel.length * 5.2 + 8)}
                        y={radius + 4}
                        width={displayLabel.length * 10.4 + 16}
                        height={18}
                        rx={4}
                        fill="#0d1117"
                        fillOpacity={0.88}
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
          <div className="absolute bottom-3 left-3 bg-[#161b22]/90 border border-[var(--border)] rounded-xl px-3 py-2 text-[10px] text-[var(--subtle)] shadow-xl pointer-events-none space-y-1 max-w-sm">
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
              {activeFolder !== "すべて" && expandFolderChains && (
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#241e38] border border-purple-400 border-dashed"></span>
                  <span>フォルダ外連鎖</span>
                </span>
              )}
            </div>
            <div className="text-[9.5px] text-gray-400">
              ノード選択で階層数入力・抽出表示が可能 / ドラッグ移動・ホイール拡縮
            </div>
          </div>
        </div>

        {/* Detail Inspector Sidebar */}
        {(selectedNode || selectedEdge) && (
          <div className="w-full sm:w-[380px] bg-[#161b22] border-l border-[var(--border)] flex flex-col z-20 shadow-2xl shrink-0">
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
                  setIsolateSubgraph(false);
                }}
                className="text-[var(--muted)] hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* 外部AIに聞く「因果リンクが成り立つ理由のレポート」プロンプトカード */}
              {activeReasonReportPrompt && (
                <div className="bg-purple-950/25 border border-purple-500/40 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-purple-200 flex items-center gap-1.5 text-[11.5px]">
                      <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span>外部AIに聞くプロンプト（成立理由レポート）</span>
                    </div>
                  </div>
                  <p className="text-[10.5px] text-gray-300 leading-relaxed">
                    {selectedEdge
                      ? "選択中の因果リンクが「なぜ成り立つのか」のメカニズム・前提条件・反証リスクを外部AIにレポート作成させるプロンプトです。"
                      : "選択中のノードとつながる因果リンク群が「なぜ成り立つのか」の理由と連鎖背景を外部AIにレポート作成させるプロンプトです。"}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyReportPrompt}
                      className="flex-1 py-1.5 px-2.5 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-md text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
                    >
                      {promptCopiedFeedback ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-200" />
                          <span>コピーしました！</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>プロンプトをコピー</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadReportPrompt}
                      className="py-1.5 px-2.5 bg-[#21262d] hover:bg-[#30363d] text-gray-200 border border-[var(--border2)] font-semibold rounded-md text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                      title="テキストファイル (.txt) としてダウンロード"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      <span>.txt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPromptPreviewOpen((prev) => !prev)}
                      className={`py-1.5 px-2.5 border font-semibold rounded-md text-[11px] flex items-center gap-1 cursor-pointer transition-colors ${
                        isPromptPreviewOpen
                          ? "bg-purple-500/20 border-purple-400 text-purple-200"
                          : "bg-[#21262d] hover:bg-[#30363d] border-[var(--border2)] text-gray-300"
                      }`}
                      title="プロンプト本文を確認・手動コピー"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isPromptPreviewOpen ? "閉じる" : "内容"}</span>
                    </button>
                  </div>
                  {isPromptPreviewOpen && (
                    <textarea
                      readOnly
                      value={activeReasonReportPrompt}
                      onFocus={(e) => e.currentTarget.select()}
                      rows={8}
                      className="w-full bg-[#0d1117] border border-[var(--border2)] rounded-lg p-2.5 text-[10.5px] font-mono text-gray-200 leading-relaxed resize-y focus:outline-none focus:border-purple-400"
                    />
                  )}
                </div>
              )}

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

                    {/* Multi-hop Chain Paths */}
                    {(hierarchyInfo.downstreamPaths.length > 0 ||
                      hierarchyInfo.upstreamPaths.length > 0) && (
                      <div className="bg-[#12161c] p-3 rounded-xl border border-emerald-500/30 space-y-2">
                        <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                          <GitMerge className="w-3.5 h-3.5" />
                          <span>辿れる連鎖パス（最大 {traceDepth} 階層）</span>
                        </div>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                          {hierarchyInfo.downstreamPaths.map((p, i) => (
                            <div
                              key={`dp-${i}`}
                              className="text-[11px] text-gray-200 bg-[#0d1117] px-2 py-1.5 rounded border border-[var(--border2)] leading-relaxed"
                            >
                              <span className="text-[9px] text-sky-400 font-bold mr-1">波及</span>
                              {p.join(" ➔ ")}
                            </div>
                          ))}
                          {hierarchyInfo.upstreamPaths.map((p, i) => (
                            <div
                              key={`up-${i}`}
                              className="text-[11px] text-gray-200 bg-[#0d1117] px-2 py-1.5 rounded border border-[var(--border2)] leading-relaxed"
                            >
                              <span className="text-[9px] text-amber-400 font-bold mr-1">遡及</span>
                              {p.join(" ➔ ")}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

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
                          const tNode = graphData.nodeMap.get(ce.target);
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
                          const sNode = graphData.nodeMap.get(ce.source);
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
                const sNode = graphData.nodeMap.get(selectedEdge.source);
                const tNode = graphData.nodeMap.get(selectedEdge.target);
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
                      <div className="flex flex-wrap gap-1.5">
                        {link.articleTitle && (
                          <button
                            type="button"
                            onClick={() => {
                              setPickedArticleTitle(link.articleTitle);
                              setIsArticlePickerOpen(true);
                            }}
                            className="flex-1 py-1.5 px-2.5 bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 rounded-md text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          >
                            <GitMerge className="w-3.5 h-3.5" />
                            <span>この記事の他ノードを見る</span>
                          </button>
                        )}
                        {onInspectArticle && (
                          <button
                            type="button"
                            onClick={() => onInspectArticle(link)}
                            className="flex-1 py-1.5 px-2.5 bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 rounded-md text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>記事本文を確認</span>
                          </button>
                        )}
                      </div>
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
