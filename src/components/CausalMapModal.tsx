/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from "react";
import { Note } from "../types";
import { CausalLink } from "../utils/causalDiffUtils";
import { X, Sparkles, Filter, RefreshCw, ArrowRight, AlertTriangle, CheckCircle, ExternalLink } from "lucide-react";

export interface CausalMapNode {
  id: string;
  label: string;
  category: string;
  period: string;
  weight: number;
}

export interface CausalMapEdge {
  id: string;
  source: string;
  target: string;
  polarity: '+' | '-' | '?';
  confidence: number | null;
  lag_days: number | null;
  primary_reason_id: string;
  reason_ids: string[];
  period: string;
}

export interface CausalMapReason {
  id: string;
  reason_tag: string;
  summary: string;
  evidence_refs: string[];
  status: 'verified' | 'unverified';
  updated_at: number;
}

export interface CausalMapCategory {
  id: string;
  name: string;
}

interface CausalMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  links: CausalLink[];
  notes: Note[];
}

// サンプルデータ（実データ0件の時）
const MOCK_CATEGORIES: CausalMapCategory[] = [
  { id: "cat-1", name: "AI・半導体" },
  { id: "cat-2", name: "エネルギー" },
  { id: "cat-3", name: "サプライチェーン" }
];

const MOCK_NODES: CausalMapNode[] = [
  { id: "n1", label: "生成AI普及", category: "AI・半導体", period: "2026-W42", weight: 5 },
  { id: "n2", label: "電力需要急増", category: "エネルギー", period: "2026-W42", weight: 6 },
  { id: "n3", label: "地熱・自営電源", category: "エネルギー", period: "2026-W42", weight: 3 },
  { id: "n4", label: "半導体不足", category: "AI・半導体", period: "2026-W41", weight: 4 },
  { id: "n5", label: "サプライチェーン再構築", category: "サプライチェーン", period: "2026-W41", weight: 4 },
  { id: "n6", label: "物流コスト高騰", category: "サプライチェーン", period: "2026-W40", weight: 2 },
  { id: "n7", label: "CO2排出規制", category: "エネルギー", period: "2026-W40", weight: 3 },
  { id: "n8", label: "次世代チップ量産", category: "AI・半導体", period: "2026-W43", weight: 5 }
];

const MOCK_REASONS: CausalMapReason[] = [
  { id: "r1", reason_tag: "電力消費", summary: "LLMの学習・推論負荷による電力急増", evidence_refs: ["論文A", "日経記事"], status: "verified", updated_at: Date.now() },
  { id: "r2", reason_tag: "系統制約", summary: "既存送電網の容量限界と対策", evidence_refs: ["業界レポート"], status: "unverified", updated_at: Date.now() },
  { id: "r3", reason_tag: "調達リスク", summary: "地政学リスクによる素材調達の滞り", evidence_refs: ["Q3決算"], status: "verified", updated_at: Date.now() },
  { id: "r4", reason_tag: "環境基準", summary: "国際的な脱炭素義務の強化", evidence_refs: ["COP声明"], status: "unverified", updated_at: Date.now() }
];

const MOCK_EDGES: CausalMapEdge[] = [
  { id: "e1", source: "n1", target: "n2", polarity: "+", confidence: 0.92, lag_days: 14, primary_reason_id: "r1", reason_ids: ["r1"], period: "2026-W42" },
  { id: "e2", source: "n2", target: "n3", polarity: "+", confidence: 0.85, lag_days: 30, primary_reason_id: "r2", reason_ids: ["r1", "r2"], period: "2026-W42" },
  { id: "e3", source: "n3", target: "n7", polarity: "-", confidence: 0.78, lag_days: null, primary_reason_id: "r4", reason_ids: ["r4"], period: "2026-W40" },
  { id: "e4", source: "n4", target: "n5", polarity: "+", confidence: 0.95, lag_days: 7, primary_reason_id: "r3", reason_ids: ["r3"], period: "2026-W41" },
  { id: "e5", source: "n5", target: "n6", polarity: "+", confidence: 0.65, lag_days: null, primary_reason_id: "r3", reason_ids: ["r3"], period: "2026-W40" },
  { id: "e6", source: "n1", target: "n8", polarity: "+", confidence: 0.90, lag_days: 60, primary_reason_id: "r1", reason_ids: ["r1"], period: "2026-W43" }
];

function convertLinksToCausalMapData(links: CausalLink[], notes: Note[]) {
  if (!links || links.length === 0) {
    return {
      nodes: MOCK_NODES,
      edges: MOCK_EDGES,
      reasons: MOCK_REASONS,
      categories: MOCK_CATEGORIES,
      isSample: true
    };
  }

  const nodeMap = new Map<string, CausalMapNode>();
  const edgeList: CausalMapEdge[] = [];
  const reasonList: CausalMapReason[] = [];
  const catSet = new Set<string>();

  catSet.add("未分類");

  links.forEach((l, idx) => {
    const s = (l.source || "").trim();
    const t = (l.target || "").trim();
    if (!s || !t) return;

    const cat = "未分類";

    if (!nodeMap.has(s)) {
      nodeMap.set(s, {
        id: `node-${s}`,
        label: s,
        category: cat,
        period: l.periodKey || "不明",
        weight: 1
      });
    } else {
      nodeMap.get(s)!.weight += 1;
    }

    if (!nodeMap.has(t)) {
      nodeMap.set(t, {
        id: `node-${t}`,
        label: t,
        category: cat,
        period: l.periodKey || "不明",
        weight: 1
      });
    } else {
      nodeMap.get(t)!.weight += 1;
    }

    const reasonText = l.reason || "因果関係の説明なし";
    const reasonId = `r-${idx}`;
    const tag = s.slice(0, 4) + "起因";
    const summary = reasonText.length > 40 ? reasonText.slice(0, 37) + "..." : reasonText;

    reasonList.push({
      id: reasonId,
      reason_tag: tag,
      summary,
      evidence_refs: l.articleTitle ? [l.articleTitle] : [l.periodKey || "不明"],
      status: l.origin === "manual" ? "verified" : "unverified",
      updated_at: l.updatedAt || Date.now()
    });

    const polarity: '+' | '-' | '?' = reasonText.includes("減少") || reasonText.includes("低下") || reasonText.includes("抑制") ? '-' : '+';

    edgeList.push({
      id: `e-${idx}`,
      source: `node-${s}`,
      target: `node-${t}`,
      polarity,
      confidence: null,
      lag_days: null,
      primary_reason_id: reasonId,
      reason_ids: [reasonId],
      period: l.periodKey || "不明"
    });
  });

  const categories: CausalMapCategory[] = Array.from(catSet).map((c, i) => ({
    id: `cat-${i}`,
    name: c
  }));

  return {
    nodes: Array.from(nodeMap.values()),
    edges: edgeList,
    reasons: reasonList,
    categories,
    isSample: false
  };
}

export default function CausalMapModal({ isOpen, onClose, links, notes }: CausalMapModalProps) {
  const [activeCategory, setActiveCategory] = useState<string>("すべて");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [nodeCategories, setNodeCategories] = useState<Record<string, string>>({});
  const [dateSortOrder, setDateSortOrder] = useState<"desc" | "asc">("desc");

  const sortedLinks = useMemo(() => {
    if (!links) return [];
    return [...links].sort((a, b) => {
      const pA = a.periodKey || "";
      const pB = b.periodKey || "";
      return dateSortOrder === "desc" ? pB.localeCompare(pA) : pA.localeCompare(pB);
    });
  }, [links, dateSortOrder]);

  const mapData = useMemo(() => convertLinksToCausalMapData(sortedLinks, notes), [sortedLinks, notes]);

  const nodes = useMemo(() => {
    return mapData.nodes.map(n => ({
      ...n,
      category: nodeCategories[n.id] || n.category
    }));
  }, [mapData.nodes, nodeCategories]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    nodes.forEach(n => set.add(n.category || "未分類"));
    return ["すべて", ...Array.from(set)];
  }, [nodes]);

  const edges = mapData.edges;
  const reasonsMap = useMemo(() => {
    const m = new Map<string, CausalMapReason>();
    mapData.reasons.forEach(r => m.set(r.id, r));
    return m;
  }, [mapData.reasons]);

  const nodeDegrees = useMemo(() => {
    const inMap = new Map<string, number>();
    const outMap = new Map<string, number>();
    const crossMap = new Map<string, number>();

    edges.forEach(e => {
      const sNode = nodes.find(n => n.id === e.source);
      const tNode = nodes.find(n => n.id === e.target);
      if (!sNode || !tNode) return;

      outMap.set(e.source, (outMap.get(e.source) || 0) + 1);
      inMap.set(e.target, (inMap.get(e.target) || 0) + 1);

      if (activeCategory !== "すべて" && sNode.category !== tNode.category) {
        crossMap.set(e.source, (crossMap.get(e.source) || 0) + 1);
        crossMap.set(e.target, (crossMap.get(e.target) || 0) + 1);
      }
    });

    return { inMap, outMap, crossMap };
  }, [edges, nodes, activeCategory]);

  const filteredNodes = useMemo(() => {
    if (activeCategory === "すべて") return nodes;
    return nodes.filter(n => (n.category || "未分類") === activeCategory);
  }, [nodes, activeCategory]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map(n => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return edges.filter(e => filteredNodeIds.has(e.source) && filteredNodeIds.has(e.target));
  }, [edges, filteredNodeIds]);

  const crossBorderCountMap = useMemo(() => {
    const m = new Map<string, number>();
    edges.forEach(e => {
      const sNode = nodes.find(n => n.id === e.source);
      const tNode = nodes.find(n => n.id === e.target);
      if (sNode && tNode && sNode.category !== tNode.category) {
        m.set(e.source, (m.get(e.source) || 0) + 1);
        m.set(e.target, (m.get(e.target) || 0) + 1);
      }
    });
    return m;
  }, [edges, nodes]);

  const { chainComponents, oneToOnePairs, isolatedCrossNodes } = useMemo(() => {
    const adj = new Map<string, string[]>();
    const revAdj = new Map<string, string[]>();

    filteredNodes.forEach(n => {
      adj.set(n.id, []);
      revAdj.set(n.id, []);
    });

    filteredEdges.forEach(e => {
      if (adj.has(e.source)) adj.get(e.source)!.push(e.target);
      if (revAdj.has(e.target)) revAdj.get(e.target)!.push(e.source);
    });

    const visited = new Set<string>();
    const comps: string[][] = [];

    filteredNodes.forEach(n => {
      if (!visited.has(n.id)) {
        const comp: string[] = [];
        const q = [n.id];
        visited.add(n.id);
        while (q.length > 0) {
          const curr = q.shift()!;
          comp.push(curr);
          const neighbors = [...(adj.get(curr) || []), ...(revAdj.get(curr) || [])];
          neighbors.forEach(nb => {
            if (!visited.has(nb) && filteredNodeIds.has(nb)) {
              visited.add(nb);
              q.push(nb);
            }
          });
        }
        comps.push(comp);
      }
    });

    const chainComps: CausalMapEdge[][] = [];
    const pairs: CausalMapEdge[][] = [];
    const isolated: string[] = [];

    comps.forEach(comp => {
      const compNodeIds = new Set(comp);
      const compEdges = filteredEdges.filter(e => compNodeIds.has(e.source) && compNodeIds.has(e.target));

      if (comp.length >= 3 || compEdges.length >= 2 || (comp.length === 2 && compEdges.length === 2)) {
        if (compEdges.length > 0) chainComps.push(compEdges);
      } else if (comp.length === 2 && compEdges.length === 1) {
        pairs.push(compEdges);
      } else if (comp.length === 1) {
        if (crossBorderCountMap.has(comp[0])) {
          isolated.push(comp[0]);
        }
      }
    });

    return { chainComponents: chainComps, oneToOnePairs: pairs, isolatedCrossNodes: isolated };
  }, [filteredNodes, filteredEdges, filteredNodeIds, crossBorderCountMap]);

  const categoryCounts = useMemo(() => {
    return {
      chains: chainComponents.length,
      pairs: oneToOnePairs.length
    };
  }, [chainComponents.length, oneToOnePairs.length]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-[#0d1117]/95 z-[1200] flex flex-col animate-[fadeIn_0.2s_ease-out] text-[var(--text)]">
      
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex justify-between items-center gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 shrink-0" />
            <span className="text-base font-bold text-[var(--bright)]">因果マップ（俯瞰・探索）</span>
          </div>
          {mapData.isSample ? (
            <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">
              サンプル表示
            </span>
          ) : (
            <span className="text-[10px] px-2.5 py-1 rounded-md bg-emerald-950/60 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>実データ反映中 ({links.length}件のリンク)</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Date Sort Toggle */}
          <button
            type="button"
            onClick={() => setDateSortOrder(prev => prev === "desc" ? "asc" : "desc")}
            className="px-2.5 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-xs text-gray-200 rounded-md border border-[var(--border2)] transition-colors cursor-pointer font-medium flex items-center gap-1"
            title="期間・日付のソート順を切替"
          >
            <span>📅 日付ソート: {dateSortOrder === "desc" ? "新しい順 ▼" : "古い順 ▲"}</span>
          </button>
          {(selectedNodeId || selectedEdgeId) && (
            <button
              onClick={() => { setSelectedNodeId(null); setSelectedEdgeId(null); }}
              className="px-3 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-xs text-[var(--bright)] rounded-md border border-[var(--border2)] transition-colors cursor-pointer font-bold"
            >
              選択クリア
            </button>
          )}
          <div
            onClick={onClose}
            className="p-2 text-[var(--muted)] hover:text-white cursor-pointer text-xl font-bold transition-colors select-none"
            title="閉じる"
          >
            <X className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="px-4 py-2.5 bg-[#161b22] border-b border-[var(--border)] flex items-center gap-2 overflow-x-auto shrink-0">
        {categories.map(cat => {
          const isSel = activeCategory === cat;
          return (
            <button
              key={cat}
              onClick={() => { setActiveCategory(cat); setSelectedNodeId(null); setSelectedEdgeId(null); }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                isSel ? "bg-emerald-600 text-white shadow-md" : "bg-[#21262d] text-[var(--subtle)] hover:bg-[#30363d]"
              }`}
            >
              <span>{cat}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/30">
                連鎖 {categoryCounts.chains} / 1対1 {categoryCounts.pairs}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden relative">
        
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-8">
          
          {/* 上段：長鎖・循環 */}
          <div className="space-y-4">
            <div className="text-xs font-bold text-[var(--bright)] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>上段：長鎖・循環ネットワーク（連鎖・フィードバック）</span>
            </div>

            {chainComponents.length === 0 ? (
              <div className="bg-[#161b22]/50 border border-[var(--border2)] rounded-xl p-6 text-center text-xs text-[var(--muted)]">
                該当する長鎖・循環リンクはありません
              </div>
            ) : (
              <div className="space-y-6">
                {chainComponents.map((compEdges, idx) => {
                  const compNodeIds = new Set<string>();
                  compEdges.forEach(e => { compNodeIds.add(e.source); compNodeIds.add(e.target); });
                  const compNodes = nodes.filter(n => compNodeIds.has(n.id));

                  return (
                    <div key={idx} className="bg-[#161b22] border border-[var(--border)] rounded-xl p-4 sm:p-6 overflow-x-auto">
                      <div className="flex items-center gap-4 min-w-[600px] py-4 relative">
                        {compNodes.map(node => {
                          const isSel = selectedNodeId === node.id;
                          const isDimmed = selectedNodeId !== null && !isSel && !compEdges.some(e => (e.source === selectedNodeId && e.target === node.id) || (e.target === selectedNodeId && e.source === node.id));
                          const crossCount = crossBorderCountMap.get(node.id) || 0;
                          const inD = nodeDegrees.inMap.get(node.id) || 0;
                          const outD = nodeDegrees.outMap.get(node.id) || 0;

                          return (
                            <div
                              key={node.id}
                              onClick={() => setSelectedNodeId(node.id === selectedNodeId ? null : node.id)}
                              className={`relative p-3 rounded-xl border transition-all cursor-pointer min-w-[140px] text-center select-none ${
                                isSel ? "bg-emerald-950/60 border-emerald-500 shadow-lg scale-105" :
                                isDimmed ? "opacity-30 bg-[#12161c] border-[var(--border2)]" :
                                "bg-[#1f242c] hover:bg-[#252b36] border-[var(--border2)]"
                              }`}
                            >
                              <div className="text-xs font-bold text-white truncate">{node.label}</div>
                              <div className="text-[10px] text-[var(--muted)] mt-1 flex justify-center gap-2">
                                <span>入: {inD}</span>
                                <span>出: {outD}</span>
                              </div>
                              {crossCount > 0 && (
                                <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-full bg-amber-500/30 text-amber-300 text-[9px] font-bold border border-amber-500/50">
                                  外へ+{crossCount}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="mt-4 pt-3 border-t border-[var(--border2)] flex flex-wrap gap-2">
                        {compEdges.map(edge => {
                          const sNode = nodes.find(n => n.id === edge.source);
                          const tNode = nodes.find(n => n.id === edge.target);
                          const primaryReason = reasonsMap.get(edge.primary_reason_id);
                          const isSel = selectedEdgeId === edge.id;

                          return (
                            <div
                              key={edge.id}
                              onClick={() => setSelectedEdgeId(edge.id === selectedEdgeId ? null : edge.id)}
                              className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-2 cursor-pointer transition-all ${
                                isSel ? "bg-emerald-950/60 border-emerald-500" : "bg-[#12161c] hover:bg-[#1a212b] border-[var(--border2)]"
                              }`}
                            >
                              <span className="font-bold text-emerald-400">{sNode?.label}</span>
                              <span className="text-emerald-400 font-bold">({edge.polarity})</span>
                              <ArrowRight className="w-3.5 h-3.5 text-gray-400" />
                              <span className="font-bold text-blue-400">{tNode?.label}</span>
                              {primaryReason && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                  {primaryReason.reason_tag}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 下段：1対1ペア */}
          <div className="space-y-4 pt-4">
            <div className="text-xs font-bold text-[var(--bright)] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-400"></span>
              <span>下段：1対1ペア ＆ 越境リンク単独ノード</span>
            </div>

            {oneToOnePairs.length === 0 && isolatedCrossNodes.length === 0 ? (
              <div className="bg-[#161b22]/50 border border-[var(--border2)] rounded-xl p-6 text-center text-xs text-[var(--muted)]">
                該当する1対1ペアはありません
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {oneToOnePairs.map((pairEdges, idx) => {
                  const edge = pairEdges[0];
                  if (!edge) return null;
                  const sNode = nodes.find(n => n.id === edge.source);
                  const tNode = nodes.find(n => n.id === edge.target);
                  const primaryReason = reasonsMap.get(edge.primary_reason_id);
                  const isSel = selectedEdgeId === edge.id;

                  return (
                    <div
                      key={edge.id || idx}
                      onClick={() => setSelectedEdgeId(edge.id === selectedEdgeId ? null : edge.id)}
                      className={`p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSel ? "bg-emerald-950/60 border-emerald-500 shadow-md" : "bg-[#161b22] hover:bg-[#1c2333] border-[var(--border)]"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="font-bold text-xs text-emerald-300 truncate">{sNode?.label}</span>
                        <span className="text-emerald-400 font-bold shrink-0">({edge.polarity})</span>
                        <ArrowRight className="w-4 h-4 text-gray-400 shrink-0" />
                        <span className="font-bold text-xs text-blue-300 truncate">{tNode?.label}</span>
                      </div>
                      {primaryReason && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40 font-bold">
                            {primaryReason.reason_tag}
                          </span>
                          {primaryReason.status === 'unverified' && (
                            <span className="w-2 h-2 rounded-full bg-amber-400" title="未確認"></span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        </div>

        {/* Detail Panel */}
        {(selectedNodeId || selectedEdgeId) && (
          <div className="w-full sm:w-96 bg-[#161b22] border-l border-[var(--border)] flex flex-col z-20 absolute sm:relative inset-x-0 bottom-0 top-auto sm:inset-auto max-h-[70vh] sm:max-h-none shadow-2xl animate-[slideUp_0.2s_ease-out]">
            
            <div className="p-4 border-b border-[var(--border)] flex justify-between items-center bg-[#12161c] shrink-0">
              <span className="text-xs font-bold text-[var(--bright)] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>詳細インスペクター</span>
              </span>
              <button
                onClick={() => { setSelectedNodeId(null); setSelectedEdgeId(null); }}
                className="text-[var(--muted)] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {selectedNodeId && (() => {
                const node = nodes.find(n => n.id === selectedNodeId);
                if (!node) return null;
                const crossCount = crossBorderCountMap.get(node.id) || 0;
                const connectedEdges = edges.filter(e => e.source === node.id || e.target === node.id);

                return (
                  <div className="space-y-4">
                    <div>
                      <div className="text-[10px] text-[var(--muted)] uppercase tracking-wider">事象名</div>
                      <div className="text-base font-bold text-white mt-0.5">{node.label}</div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">時期</div>
                        <div className="font-semibold text-[var(--bright)] mt-0.5">{node.period || "不明"}</div>
                      </div>
                      <div className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">カテゴリ変更</div>
                        <select
                          value={node.category}
                          onChange={e => setNodeCategories(prev => ({ ...prev, [node.id]: e.target.value }))}
                          className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-1 py-1 text-xs text-[var(--bright)] mt-0.5"
                        >
                          {categories.filter(c => c !== "すべて").map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {crossCount > 0 && (
                      <div className="bg-amber-950/30 border border-amber-500/30 rounded-lg p-3 space-y-2">
                        <div className="font-bold text-amber-300 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>越境リンク (外へ+{crossCount})</span>
                        </div>
                        <p className="text-[11px] text-[var(--muted)]">別カテゴリの事象と接続しています。</p>
                      </div>
                    )}

                    <div>
                      <div className="font-bold text-[var(--bright)] mb-2">接続しているリンク一覧 ({connectedEdges.length})</div>
                      <div className="space-y-2">
                        {connectedEdges.map(e => {
                          const s = nodes.find(n => n.id === e.source);
                          const t = nodes.find(n => n.id === e.target);
                          const conf = e.confidence !== null ? `${Math.round(e.confidence * 100)}%` : "不明";

                          return (
                            <div key={e.id} className="bg-[#12161c] p-2.5 rounded-lg border border-[var(--border2)] space-y-1">
                              <div className="flex items-center justify-between font-semibold">
                                <span className="text-emerald-300">{s?.label} ➔ {t?.label}</span>
                                <span className="text-[10px] text-gray-400">確度: {conf}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {selectedEdgeId && (() => {
                const edge = edges.find(e => e.id === selectedEdgeId);
                if (!edge) return null;
                const s = nodes.find(n => n.id === edge.source);
                const t = nodes.find(n => n.id === edge.target);
                const allReasons = edge.reason_ids.map(rid => reasonsMap.get(rid)).filter(Boolean) as CausalMapReason[];

                return (
                  <div className="space-y-4">
                    <div className="bg-[#12161c] p-3 rounded-lg border border-[var(--border2)] text-center">
                      <div className="font-bold text-sm text-white">{s?.label} <span className="text-emerald-400">({edge.polarity})</span> ➔ {t?.label}</div>
                      <div className="text-[10px] text-[var(--muted)] mt-1">
                        ラグ日数: {edge.lag_days !== null ? `${edge.lag_days}日` : "不明"} ／ 確度: {edge.confidence !== null ? `${Math.round(edge.confidence * 100)}%` : "不明"}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="font-bold text-[var(--bright)]">理由・メカニズム一覧</div>
                      {allReasons.map((r, i) => (
                        <div key={r.id || i} className="bg-[#12161c] p-3 rounded-lg border border-[var(--border2)] space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-purple-300">{r.reason_tag}</span>
                            {r.status === 'unverified' ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-bold flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> 未確認
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px] font-bold flex items-center gap-1">
                                <CheckCircle className="w-3 h-3" /> 確認済み
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-white leading-relaxed">{r.summary}</p>
                          <div className="text-[10px] text-[var(--muted)]">
                            根拠: {r.evidence_refs.join(", ")}
                          </div>
                        </div>
                      ))}
                    </div>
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
