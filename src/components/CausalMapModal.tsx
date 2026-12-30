/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from "react";
import { Note } from "../types";
import { CausalLink, DUMMY_CAUSAL_LINKS, NoteLookupIndex, buildNoteLookupIndex, findNoteByLinkFast } from "../utils/causalDiffUtils";
import { getFolderFromColumnN, getFolderFromKeywords } from "../utils/graphDataParser";
import InteractiveCausalNetwork from "./InteractiveCausalNetwork";
import { MermaidViewer } from "./MermaidViewer";
import {
  ArrowRight,
  Calendar,
  Copy,
  FileText,
  GitBranch,
  LayoutGrid,
  Network,
  Orbit,
  Search,
  Sparkles,
  X
} from "lucide-react";

export type CausalMapViewMode = "network" | "radial" | "mermaid" | "list";

interface CausalMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  links: CausalLink[];
  notes: Note[];
  initialViewMode?: CausalMapViewMode;
  initialFolderFilter?: string;
  initialSearchQuery?: string;
  initialFocusNodeLabel?: string | null;
  initialTraceDepth?: number;
  initialArticleTrackTitle?: string | null;
  onInspectArticle?: (link: CausalLink) => void;
}

function resolveLinkFolder(link: CausalLink, noteIndex: NoteLookupIndex, colSource: "D" | "N"): string {
  const note = findNoteByLinkFast(link, noteIndex);
  if (note) {
    const f = colSource === "N" ? getFolderFromColumnN(note) : getFolderFromKeywords(note.keywords);
    if (f) return f;
  }
  if (link.origin === "sample") {
    if (
      link.source.includes("半導体") ||
      link.target.includes("半導体") ||
      link.source.includes("AI") ||
      link.target.includes("AI")
    ) {
      return "AI・半導体";
    }
    if (link.source.includes("電力") || link.target.includes("電力") || link.source.includes("地熱")) {
      return "エネルギー・電力";
    }
    return "サンプル";
  }
  return "未分類";
}

export default function CausalMapModal({
  isOpen,
  onClose,
  links,
  notes,
  initialViewMode = "network",
  initialFolderFilter = "すべて",
  initialSearchQuery = "",
  initialFocusNodeLabel = null,
  initialTraceDepth = 2,
  initialArticleTrackTitle = null,
  onInspectArticle
}: CausalMapModalProps) {
  const [viewMode, setViewMode] = useState<CausalMapViewMode>(initialViewMode);
  const [dateSortOrder, setDateSortOrder] = useState<"desc" | "asc">("desc");
  const [listSearch, setListSearch] = useState(initialSearchQuery || "");
  const [listFolder, setListFolder] = useState(initialFolderFilter || "すべて");
  const [copiedMermaid, setCopiedMermaid] = useState(false);

  const folderColumnSource: "D" | "N" = useMemo(() => {
    try {
      return localStorage.getItem("cn_folder_column_source") === "N" ? "N" : "D";
    } catch {
      return "D";
    }
  }, []);

  const isSample = !links || links.length === 0;
  const activeLinks = useMemo(
    () => (isSample ? DUMMY_CAUSAL_LINKS : links),
    [isSample, links]
  );

  const isListOrMermaid = isOpen && (viewMode === "mermaid" || viewMode === "list");

  const noteLookupIndex = useMemo(
    () => (isListOrMermaid ? buildNoteLookupIndex(notes) : buildNoteLookupIndex([])),
    [isListOrMermaid, notes]
  );

  const sortedLinks = useMemo(() => {
    if (!isListOrMermaid) return [];
    return [...activeLinks].sort((a, b) => {
      const pA = a.periodKey || "";
      const pB = b.periodKey || "";
      if (pA !== pB) {
        return dateSortOrder === "desc" ? pB.localeCompare(pA) : pA.localeCompare(pB);
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [isListOrMermaid, activeLinks, dateSortOrder]);

  const enrichedSortedLinks = useMemo(() => {
    if (!isListOrMermaid) return [];
    return sortedLinks.map((l) => ({
      link: l,
      folder: resolveLinkFolder(l, noteLookupIndex, folderColumnSource)
    }));
  }, [isListOrMermaid, sortedLinks, noteLookupIndex, folderColumnSource]);

  const folderNames = useMemo(() => {
    const map = new Map<string, number>();
    enrichedSortedLinks.forEach((item) => {
      map.set(item.folder, (map.get(item.folder) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [enrichedSortedLinks]);

  const filteredListItems = useMemo(() => {
    if (!isListOrMermaid) return [];
    const q = listSearch.trim().toLowerCase();
    return enrichedSortedLinks.filter(({ link, folder }) => {
      if (listFolder !== "すべて" && folder !== listFolder) return false;
      if (!q) return true;
      return (
        link.source.toLowerCase().includes(q) ||
        link.target.toLowerCase().includes(q) ||
        (link.reason && link.reason.toLowerCase().includes(q)) ||
        (link.articleTitle && link.articleTitle.toLowerCase().includes(q)) ||
        folder.toLowerCase().includes(q)
      );
    });
  }, [isListOrMermaid, enrichedSortedLinks, listFolder, listSearch]);

  const mermaidCode = useMemo(() => {
    if (!isOpen || viewMode !== "mermaid") return "";
    const target = filteredListItems.map((i) => i.link);
    if (target.length === 0) return "flowchart LR\n  Empty[表示できる因果リンクがありません]";

    const termToId = new Map<string, string>();
    let idCounter = 1;
    const getId = (term: string) => {
      const t = term.trim();
      if (!termToId.has(t)) termToId.set(t, `n_${idCounter++}`);
      return termToId.get(t)!;
    };

    let code =
      "%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#1f6feb', 'primaryTextColor': '#ffffff', 'primaryBorderColor': '#58a6ff', 'lineColor': '#58a6ff', 'textColor': '#ffffff', 'background': '#0d1117', 'mainBkg': '#0d1117', 'edgeLabelBackground':'#0d1117', 'fontSize': '15px' }}}%%\nflowchart LR\n";

    const added = new Set<string>();
    target.forEach((l) => {
      if (!l.source || !l.target) return;
      const sId = getId(l.source);
      const tId = getId(l.target);
      const k = `${sId}->${tId}`;
      if (added.has(k)) return;
      added.add(k);

      const safeS = l.source.replace(/["\n\r[\]]/g, " ");
      const safeT = l.target.replace(/["\n\r[\]]/g, " ");
      const label = l.reason ? l.reason.replace(/["\n\r|]/g, " ").slice(0, 18) : "";
      code += label
        ? `  ${sId}["${safeS}"] -->|${label}| ${tId}["${safeT}"]\n`
        : `  ${sId}["${safeS}"] --> ${tId}["${safeT}"]\n`;
    });

    return code;
  }, [isOpen, viewMode, filteredListItems]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-[#0d1117]/95 z-[1200] flex flex-col animate-[fadeIn_0.2s_ease-out] text-[var(--text)]">
      {/* Header */}
      <div className="px-4 sm:px-5 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex flex-wrap justify-between items-center gap-3 shrink-0 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 shrink-0" />
            <span className="text-sm sm:text-base font-bold text-[var(--bright)] truncate">
              因果リンク 俯瞰・探索マップ
            </span>
          </div>
          {isSample ? (
            <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40 shrink-0">
              サンプル表示
            </span>
          ) : (
            <span className="text-[10px] px-2.5 py-1 rounded-md bg-emerald-950/60 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1.5 shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>実データ反映中 ({activeLinks.length}件)</span>
            </span>
          )}
        </div>

        {/* View Mode Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 bg-[#0d1117] p-1 rounded-lg border border-[var(--border2)]">
          <button
            type="button"
            onClick={() => setViewMode("network")}
            className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              viewMode === "network"
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-[var(--muted)] hover:text-white"
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>インタラクティブネットワーク図</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("radial")}
            className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              viewMode === "radial"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-[var(--muted)] hover:text-white"
            }`}
          >
            <Orbit className="w-3.5 h-3.5" />
            <span>円形俯瞰図</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("mermaid")}
            className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              viewMode === "mermaid"
                ? "bg-purple-600 text-white shadow-sm"
                : "text-[var(--muted)] hover:text-white"
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Mermaid図</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              viewMode === "list"
                ? "bg-amber-600 text-white shadow-sm"
                : "text-[var(--muted)] hover:text-white"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>一覧カード</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-2 text-[var(--muted)] hover:text-white cursor-pointer transition-colors rounded-lg hover:bg-white/5"
          title="閉じる"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden flex flex-col p-3 sm:p-4 min-h-0">
        {(viewMode === "network" || viewMode === "radial") && (
          <InteractiveCausalNetwork
            links={activeLinks}
            notes={notes}
            folderColumnSource={folderColumnSource}
            initialFolderFilter={initialFolderFilter}
            initialSearchQuery={initialSearchQuery}
            initialFocusNodeLabel={initialFocusNodeLabel}
            initialTraceDepth={initialTraceDepth}
            initialArticleTrackTitle={initialArticleTrackTitle}
            dateSortOrder={dateSortOrder}
            onDateSortOrderChange={setDateSortOrder}
            layoutMode={viewMode === "radial" ? "radial" : "force"}
            onLayoutModeChange={(m) => setViewMode(m === "radial" ? "radial" : "network")}
            onInspectArticle={onInspectArticle}
            heightClassName="flex-1 min-h-0"
          />
        )}

        {(viewMode === "mermaid" || viewMode === "list") && (
          <div className="flex-1 flex flex-col overflow-hidden bg-[#090d12] border border-[var(--border2)] rounded-xl">
            {/* Sub-toolbar for Mermaid / List */}
            <div className="px-4 py-2.5 bg-[#161b22] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative min-w-[180px] flex-1 max-w-xs">
                  <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder="原因・結果・理由・記事で絞り込み..."
                    className="w-full bg-[#0d1117] border border-[var(--border2)] rounded-md pl-8 pr-3 py-1 text-xs text-[var(--bright)] placeholder-[var(--muted)]"
                  />
                </div>
                <select
                  value={listFolder}
                  onChange={(e) => setListFolder(e.target.value)}
                  className="bg-[#0d1117] border border-[var(--border2)] rounded-md px-2.5 py-1 text-xs text-[var(--bright)]"
                >
                  <option value="すべて">全フォルダ ({enrichedSortedLinks.length}件)</option>
                  {folderNames.map(([name, cnt]) => (
                    <option key={name} value={name}>
                      {name} ({cnt}件)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setDateSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
                  className="px-2.5 py-1 bg-[#21262d] hover:bg-[#30363d] text-xs text-gray-200 rounded-md border border-[var(--border2)] cursor-pointer flex items-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{dateSortOrder === "desc" ? "新しい順 ▼" : "古い順 ▲"}</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                {viewMode === "mermaid" && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(mermaidCode);
                        setCopiedMermaid(true);
                        setTimeout(() => setCopiedMermaid(false), 2000);
                      } catch {}
                    }}
                    className="px-3 py-1 bg-[#21262d] hover:bg-[#30363d] text-xs text-blue-300 rounded-md border border-[var(--border2)] cursor-pointer flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedMermaid ? "コピー済み" : "Mermaidコードをコピー"}</span>
                  </button>
                )}
                <span className="text-[11px] text-emerald-300 font-mono font-bold">
                  表示中: {filteredListItems.length}件
                </span>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4">
              {viewMode === "mermaid" ? (
                <MermaidViewer code={mermaidCode} />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredListItems.map(({ link, folder }, idx) => (
                    <div
                      key={link.id || idx}
                      className="bg-[#161b22] border border-[var(--border2)] hover:border-emerald-500/40 rounded-xl p-3.5 flex flex-col justify-between gap-2.5 transition-colors"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold truncate">
                            📁 {folder}
                          </span>
                          <span className="text-gray-400 font-mono shrink-0">
                            {link.weekLabel ? `${link.weekLabel} (${link.periodKey})` : link.periodKey}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap text-xs font-bold">
                          <span className="px-2 py-0.5 rounded bg-blue-950/60 border border-blue-500/40 text-blue-200">
                            {link.source}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-200">
                            {link.target}
                          </span>
                        </div>
                        {link.reason && (
                          <p className="text-[11px] text-gray-300 leading-relaxed">{link.reason}</p>
                        )}
                        {link.detailedInference && (
                          <div className="p-2 rounded bg-[#0d1117] border border-purple-500/30 text-[10.5px] text-purple-200 whitespace-pre-wrap line-clamp-4">
                            {link.detailedInference}
                          </div>
                        )}
                      </div>
                      <div className="pt-2 border-t border-[var(--border2)]/60 flex items-center justify-between gap-2 text-[10px] text-gray-400">
                        <span className="truncate">{link.articleTitle || "参照元なし"}</span>
                        {onInspectArticle && (
                          <button
                            type="button"
                            onClick={() => onInspectArticle(link)}
                            className="shrink-0 px-2 py-0.5 rounded bg-blue-950/50 hover:bg-blue-900/60 text-blue-300 border border-blue-500/30 flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            <span>記事</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
