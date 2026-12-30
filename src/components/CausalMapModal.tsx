/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from "react";
import { Note } from "../types";
import { CausalLink } from "../utils/causalDiffUtils";
import { X, Sparkles, Filter, ArrowRight, Calendar, Tag, ShieldCheck, HelpCircle } from "lucide-react";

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
  rawLink: CausalLink;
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
  { id: "e1", source: "n1", target: "n2", polarity: "+", confidence: 0.92, lag_days: 14, primary_reason_id: "r1", reason_ids: ["r1"], period: "2026-W42", rawLink: {} as any },
  { id: "e2", source: "n2", target: "n3", polarity: "+", confidence: 0.85, lag_days: 30, primary_reason_id: "r2", reason_ids: ["r1", "r2"], period: "2026-W42", rawLink: {} as any },
  { id: "e3", source: "n3", target: "n7", polarity: "-", confidence: 0.78, lag_days: null, primary_reason_id: "r4", reason_ids: ["r4"], period: "2026-W40", rawLink: {} as any },
  { id: "e4", source: "n4", target: "n5", polarity: "+", confidence: 0.95, lag_days: 7, primary_reason_id: "r3", reason_ids: ["r3"], period: "2026-W41", rawLink: {} as any },
  { id: "e5", source: "n5", target: "n6", polarity: "+", confidence: 0.65, lag_days: null, primary_reason_id: "r3", reason_ids: ["r3"], period: "2026-W40", rawLink: {} as any },
  { id: "e6", source: "n1", target: "n8", polarity: "+", confidence: 0.90, lag_days: 60, primary_reason_id: "r1", reason_ids: ["r1"], period: "2026-W43", rawLink: {} as any }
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
    const summary = reasonText.length > 50 ? reasonText.slice(0, 47) + "..." : reasonText;

    reasonList.push({
      id: reasonId,
      reason_tag: tag,
      summary,
      evidence_refs: l.articleTitle ? [l.articleTitle] : [l.periodKey || "不明"],
      status: l.origin === "manual" ? "verified" : "unverified",
      updated_at: l.updatedAt || Date.now()
    });

    const polarity: '+' | '-' | '?' = reasonText.includes("減少") || reasonText.includes("低下") || reasonText.includes("抑制") || reasonText.includes("下方") ? '-' : '+';

    edgeList.push({
      id: `e-${idx}`,
      source: `node-${s}`,
      target: `node-${t}`,
      polarity,
      confidence: null,
      lag_days: null,
      primary_reason_id: reasonId,
      reason_ids: [reasonId],
      period: l.periodKey || "不明",
      rawLink: l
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

  const filteredNodes = useMemo(() => {
    if (activeCategory === "すべて") return nodes;
    return nodes.filter(n => (n.category || "未分類") === activeCategory);
  }, [nodes, activeCategory]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map(n => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return edges.filter(e => filteredNodeIds.has(e.source) && filteredNodeIds.has(e.target));
  }, [edges, filteredNodeIds]);

  // Compute node positions on a gorgeous circular / grid network layout
  const nodePositions = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    const total = filteredNodes.length;
    if (total === 0) return pos;

    const width = 900;
    const height = 650;
    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(width, height) * 0.36;

    filteredNodes.forEach((node, i) => {
      const angle = (i / total) * 2 * Math.PI;
      const r = radius * (0.8 + 0.2 * Math.min(1, (node.weight || 1) / 5));
      const x = centerX + r * Math.cos(angle);
      const y = centerY + r * Math.sin(angle);
      pos.set(node.id, { x, y });
    });

    return pos;
  }, [filteredNodes]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-[#0d1117]/95 z-[1200] flex flex-col animate-[fadeIn_0.2s_ease-out] text-[var(--text)] select-none">
      
      {/* Header */}
      <div className="px-5 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex justify-between items-center gap-3 shrink-0 shadow-md">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 shrink-0" />
            <span className="text-base font-bold text-[var(--bright)]">因果ネットワーク図（俯瞰・探索マップ）</span>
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

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDateSortOrder(prev => prev === "desc" ? "asc" : "desc")}
            className="px-3 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-xs text-gray-200 rounded-md border border-[var(--border2)] transition-colors cursor-pointer font-medium flex items-center gap-1.5 shadow-xs"
            title="期間・日付のソート順を切替"
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span>日付ソート: {dateSortOrder === "desc" ? "新しい順 ▼" : "古い順 ▲"}</span>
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
            className="p-2 text-[var(--muted)] hover:text-white cursor-pointer transition-colors rounded-lg hover:bg-white/5"
            title="閉じる"
          >
            <X className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="px-5 py-2.5 bg-[#161b22] border-b border-[var(--border)] flex items-center gap-2 overflow-x-auto shrink-0">
        <span className="text-xs text-[var(--muted)] font-semibold flex items-center gap-1 shrink-0 mr-1">
          <Filter className="w-3.5 h-3.5" /> フィルター:
        </span>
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
                {cat === "すべて" ? filteredNodes.length : filteredNodes.filter(n => (n.category || "未分類") === cat).length} 件
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Canvas & Detail View */}
      <div className="flex-1 flex overflow-hidden relative bg-[#090d12]">
        
        {/* SVG Network Canvas */}
        <div className="flex-1 relative overflow-auto flex items-center justify-center p-4">
          <svg className="w-full h-full min-w-[700px] min-h-[550px]" viewBox="0 0 900 650">
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX="22"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#58a6ff" />
              </marker>
              <marker
                id="arrow-sel"
                viewBox="0 0 10 10"
                refX="22"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
              </marker>
            </defs>

            {/* Background grid dots */}
            <pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="#30363d" opacity="0.6" />
            </pattern>
            <rect width="100%" height="100%" fill="url(#grid)" />

            {/* Edges */}
            {filteredEdges.map(edge => {
              const sPos = nodePositions.get(edge.source);
              const tPos = nodePositions.get(edge.target);
              if (!sPos || !tPos) return null;

              const isSel = selectedEdgeId === edge.id;
              const isConnected = selectedNodeId === edge.source || selectedNodeId === edge.target;
              const isDimmed = (selectedNodeId !== null && !isConnected) || (selectedEdgeId !== null && !isSel);
              const primaryReason = reasonsMap.get(edge.primary_reason_id);

              const midX = (sPos.x + tPos.x) / 2;
              const midY = (sPos.y + tPos.y) / 2;

              return (
                <g key={edge.id} className="cursor-pointer transition-all" onClick={() => setSelectedEdgeId(edge.id === selectedEdgeId ? null : edge.id)}>
                  <line
                    x1={sPos.x}
                    y1={sPos.y}
                    x2={tPos.x}
                    y2={tPos.y}
                    stroke={isSel ? "#34d399" : isConnected ? "#58a6ff" : "#30363d"}
                    strokeWidth={isSel || isConnected ? 3 : 1.5}
                    strokeOpacity={isDimmed ? 0.2 : 0.85}
                    markerEnd={isSel ? "url(#arrow-sel)" : "url(#arrow)"}
                  />
                  {/* Reason label badge on edge */}
                  {primaryReason && (
                    <g transform={`translate(${midX}, ${midY})`} opacity={isDimmed ? 0.2 : 1}>
                      <rect
                        x={-40}
                        y={-12}
                        width={80}
                        height={24}
                        rx={6}
                        fill="#161b22"
                        stroke={isSel ? "#34d399" : "#30363d"}
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={3}
                        fill={isSel ? "#34d399" : "#8b949e"}
                        fontSize={10}
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {primaryReason.reason_tag} ({edge.polarity})
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {filteredNodes.map(node => {
              const pos = nodePositions.get(node.id);
              if (!pos) return null;

              const isSel = selectedNodeId === node.id;
              const isConnected = selectedEdgeId !== null ? (edges.find(e => e.id === selectedEdgeId)?.source === node.id || edges.find(e => e.id === selectedEdgeId)?.target === node.id) : false;
              const isDimmed = (selectedNodeId !== null && !isSel && !edges.some(e => (e.source === selectedNodeId && e.target === node.id) || (e.target === selectedNodeId && e.source === node.id))) || (selectedEdgeId !== null && !isConnected);

              const radius = Math.min(36, 24 + (node.weight || 1) * 2);

              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  className="cursor-pointer transition-all"
                  onClick={() => setSelectedNodeId(node.id === selectedNodeId ? null : node.id)}
                  opacity={isDimmed ? 0.25 : 1}
                >
                  <circle
                    r={radius}
                    fill={isSel ? "#065f46" : "#1f6feb"}
                    stroke={isSel ? "#34d399" : isConnected ? "#58a6ff" : "#30363d"}
                    strokeWidth={isSel ? 3 : 2}
                  />
                  <text
                    x={0}
                    y={-4}
                    fill="#ffffff"
                    fontSize={11}
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    {node.label.length > 9 ? node.label.slice(0, 8) + "…" : node.label}
                  </text>
                  <text
                    x={0}
                    y={11}
                    fill="#8b949e"
                    fontSize={9}
                    textAnchor="middle"
                  >
                    {node.period}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Canvas Floating Legend / Hint */}
          <div className="absolute bottom-4 left-4 bg-[#161b22]/90 border border-[var(--border)] rounded-xl p-3 text-[11px] text-[var(--subtle)] shadow-xl pointer-events-none flex flex-col gap-1">
            <div className="font-bold text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> 操作ヒント
            </div>
            <div>• ノードや矢印線をクリックすると詳細を確認できます</div>
            <div>• 丸の大きさは因果のつながり（頻度）を表します</div>
          </div>
        </div>

        {/* Detail Inspector Sidebar */}
        {(selectedNodeId || selectedEdgeId) && (
          <div className="w-full sm:w-[420px] bg-[#161b22] border-l border-[var(--border)] flex flex-col z-20 shadow-2xl animate-[slideUp_0.2s_ease-out]">
            
            <div className="p-4 border-b border-[var(--border)] flex justify-between items-center bg-[#12161c] shrink-0">
              <span className="text-xs font-bold text-[var(--bright)] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>因果要素・詳細インスペクター</span>
              </span>
              <button
                onClick={() => { setSelectedNodeId(null); setSelectedEdgeId(null); }}
                className="text-[var(--muted)] hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {selectedNodeId && (() => {
                const node = nodes.find(n => n.id === selectedNodeId);
                if (!node) return null;
                const connectedEdges = edges.filter(e => e.source === node.id || e.target === node.id);

                return (
                  <div className="space-y-4">
                    <div>
                      <div className="text-[10px] text-[var(--muted)] uppercase tracking-wider">選択された事象・キーワード</div>
                      <div className="text-base font-bold text-white mt-1 flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-blue-500"></span>
                        {node.label}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">検出時期</div>
                        <div className="font-semibold text-[var(--bright)] mt-0.5">{node.period || "不明"}</div>
                      </div>
                      <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">関連因果の数</div>
                        <div className="font-semibold text-emerald-400 mt-0.5">{connectedEdges.length} 件のつながり</div>
                      </div>
                    </div>

                    <div className="space-y-2 pt-2">
                      <div className="text-xs font-bold text-[var(--bright)] flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-blue-400" />
                        <span>関連する因果エッジ一覧</span>
                      </div>
                      {connectedEdges.map(ce => {
                        const sNode = nodes.find(n => n.id === ce.source);
                        const tNode = nodes.find(n => n.id === ce.target);
                        const reason = reasonsMap.get(ce.primary_reason_id);

                        return (
                          <div key={ce.id} className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)] space-y-2">
                            <div className="flex items-center gap-1.5 font-bold text-white">
                              <span className="text-emerald-400">{sNode?.label}</span>
                              <span className="text-emerald-300">({ce.polarity})</span>
                              <ArrowRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              <span className="text-blue-300">{tNode?.label}</span>
                            </div>
                            {reason && (
                              <div className="text-[11px] text-[var(--subtle)] bg-[#161b22] p-2 rounded-lg border border-[var(--border2)]">
                                <span className="font-bold text-purple-300">[{reason.reason_tag}]</span> {reason.summary}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {selectedEdgeId && (() => {
                const edge = edges.find(e => e.id === selectedEdgeId);
                if (!edge) return null;
                const sNode = nodes.find(n => n.id === edge.source);
                const tNode = nodes.find(n => n.id === edge.target);
                const reason = reasonsMap.get(edge.primary_reason_id);
                const link = edge.rawLink;

                return (
                  <div className="space-y-4">
                    <div>
                      <div className="text-[10px] text-[var(--muted)] uppercase tracking-wider">因果関係エッジ</div>
                      <div className="text-sm font-bold text-white mt-1 flex items-center gap-2 flex-wrap">
                        <span className="text-emerald-400">{sNode?.label}</span>
                        <span className="text-emerald-300 font-bold">({edge.polarity})</span>
                        <ArrowRight className="w-4 h-4 text-gray-400" />
                        <span className="text-blue-300">{tNode?.label}</span>
                      </div>
                    </div>

                    <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)] space-y-2">
                      <div className="text-[10px] text-[var(--muted)]">メカニズム・理由</div>
                      <div className="text-white font-medium leading-relaxed">
                        {reason ? reason.summary : (link?.reason || "（説明なし）")}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">検出期間</div>
                        <div className="font-semibold text-[var(--bright)] mt-0.5">{edge.period || link?.periodKey || "不明"}</div>
                      </div>
                      <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)]">
                        <div className="text-[10px] text-[var(--muted)]">ソース元</div>
                        <div className="font-semibold text-purple-300 mt-0.5">{link?.articleTitle || "外部AIインポート"}</div>
                      </div>
                    </div>

                    {link?.detailedInference && (
                      <div className="bg-[#12161c] p-3 rounded-xl border border-[var(--border2)] space-y-1.5">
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
