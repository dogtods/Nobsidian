/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Note } from "../types";
import {
  CausalLink,
  DUMMY_CAUSAL_LINKS,
  ParseResult,
  WeekMode,
  buildExternalPrompt,
  collectExistingTerms,
  computeWeeklyCausalDiffs,
  edgeSignature,
  edgesToLinks,
  getWeekKeyFromTimestamp,
  linkKey,
  migrateLinks,
  parseExternalCausalResult,
  placeEdge,
  selectRecentNotes,
  buildCausalInferencePrompt,
  buildNoteLookupIndex,
  findNoteByLinkFast
} from "../utils/causalDiffUtils";
import CausalLagPanel from "./CausalLagPanel";
import { MermaidViewer } from "./MermaidViewer";
import ArticleExportModal from "./ArticleExportModal";
import CausalMapModal from "./CausalMapModal";
import InteractiveCausalNetwork from "./InteractiveCausalNetwork";
import { getStoredPrompt } from "./PromptSettingsModal";
import { getFolderFromKeywords, getFolderFromColumnN } from "../utils/graphDataParser";
import {
  ArrowRight,
  Sparkles,
  Download,
  Search,
  Plus,
  Trash2,
  Calendar,
  RefreshCw,
  Copy,
  ClipboardPaste,
  Check,
  Folder,
  FolderTree,
  ChevronDown,
  ChevronRight,
  Layers,
  Filter,
  ArrowUpDown,
  FileText,
  ExternalLink,
  X,
  BookOpen,
  Network,
  GitBranch,
  Maximize2
} from "lucide-react";

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface CausalDiffModalProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  apiPost?: (body: any) => Promise<any>;
  onToast?: (msg: string) => void;
  initialFocusTitle?: string | null;
  initialTab?: "all-weeks" | "network" | "external" | "lag";
}

export default function CausalDiffModal({ isOpen, onClose, notes, apiPost, onToast, initialFocusTitle, initialTab }: CausalDiffModalProps) {
  const [links, setLinks] = useState<CausalLink[]>(() => {
    try {
      const saved = localStorage.getItem("cn_causal_links_cache");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return migrateLinks(parsed);
      }
    } catch {}
    return DUMMY_CAUSAL_LINKS;
  });

  const [activeTab, setActiveTab] = useState<"all-weeks" | "network" | "external" | "lag">(initialTab || "all-weeks");
  const [networkViewMode, setNetworkViewMode] = useState<"interactive" | "mermaid">("interactive");
  const [networkFolderFilter, setNetworkFolderFilter] = useState<string>("すべて");
  const [networkSearchFilter, setNetworkSearchFilter] = useState<string>(() => initialFocusTitle || "");
  const [networkFocusNodeLabel, setNetworkFocusNodeLabel] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(() => initialFocusTitle || "");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStatus, setExtractStatus] = useState("");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newReason, setNewReason] = useState("");
  const [isCausalMapOpen, setIsCausalMapOpen] = useState(false);

  const [selectedCausalIds, setSelectedCausalIds] = useState<Set<string>>(() => new Set());
  const [chainDepth, setChainDepth] = useState<number>(2);
  const [causalLinkSearch, setCausalLinkSearch] = useState<string>("");

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    setSelectedCausalIds(new Set(links.map(l => l.id || `${l.source}__${l.target}`)));
  }, [links]);

  // 外部AI連携
  const [promptCount, setPromptCount] = useState(20);
  const [selectedFolder, setSelectedFolder] = useState<string>("all");
  // 📁 フォルダ基準 (2パターン: D列カテゴリ基準 vs N列14列目基準)
  const [folderColumnSource, setFolderColumnSource] = useState<"D" | "N">(() => {
    try {
      return localStorage.getItem("cn_folder_column_source") === "N" ? "N" : "D";
    } catch {
      return "D";
    }
  });

  const handleFolderColumnChange = (col: "D" | "N") => {
    setFolderColumnSource(col);
    try {
      localStorage.setItem("cn_folder_column_source", col);
    } catch {}
  };

  // フォルダ対応進捗の絞り込みモード: "all" (すべて) | "covered" (対応済み) | "uncovered" (未対応)
  const [folderFilterMode, setFolderFilterMode] = useState<"all" | "covered" | "uncovered">("all");
  const [folderSortOrder, setFolderSortOrder] = useState<"links-desc" | "name-asc" | "name-desc" | "notes-desc">("links-desc");

  // 外部AI向けプロンプト作成タブでのフォルダ並び順（デフォルト: 降順）
  const [externalFolderSortOrder, setExternalFolderSortOrder] = useState<"name-desc" | "name-asc" | "uncovered-first" | "links-desc">(() => {
    try {
      return (localStorage.getItem("cn_external_folder_sort") as any) || "name-desc";
    } catch {
      return "name-desc";
    }
  });

  const handleExternalFolderSortChange = (order: "name-desc" | "name-asc" | "uncovered-first" | "links-desc") => {
    setExternalFolderSortOrder(order);
    try {
      localStorage.setItem("cn_external_folder_sort", order);
    } catch {}
  };

  // 📅 週次推移一覧（フォルダ別、デフォルトで畳み込み）
  const [collapsedFolderMap, setCollapsedFolderMap] = useState<Record<string, boolean>>({});

  const toggleFolderCollapse = (key: string) => {
    setCollapsedFolderMap(prev => {
      const cur = prev[key] ?? true;
      return { ...prev, [key]: !cur };
    });
  };

  const handleCollapseAllFolders = () => {
    const map: Record<string, boolean> = {};
    folderTimelineGroups.forEach(fg => {
      map[`folder-${fg.folder}`] = true;
    });
    setCollapsedFolderMap(map);
  };

  const handleExpandAllFolders = () => {
    const map: Record<string, boolean> = {};
    folderTimelineGroups.forEach(fg => {
      map[`folder-${fg.folder}`] = false;
    });
    setCollapsedFolderMap(map);
  };

  const [promptMaxChars, setPromptMaxChars] = useState(500);
  const [includeTerms, setIncludeTerms] = useState(true);
  const [pasteText, setPasteText] = useState("");
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [weekMode, setWeekMode] = useState<WeekMode>("article");
  const [copyMsg, setCopyMsg] = useState("");
  const step1Ref = useRef<HTMLDivElement>(null);
  const step2Ref = useRef<HTMLDivElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  // Persist links locally and synchronize with Google Spreadsheet
  const saveLinksToSs = async (currentLinks: CausalLink[]) => {
    if (!apiPost) return;
    try {
      await apiPost({
        action: "saveCausalLinks",
        links: currentLinks
      });
    } catch (err) {
      console.warn("Failed to save causal links to spreadsheet:", err);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem("cn_causal_links_cache", JSON.stringify(links));
    } catch {}
  }, [links]);

  // 因果推論（論理解明・図解プロンプト・回答取り込み・スプレッドシート保管）用 State
  const [activeInferenceLinkId, setActiveInferenceLinkId] = useState<string | null>(null);
  const [pastedInferenceMap, setPastedInferenceMap] = useState<Record<string, string>>({});
  const [isSavingInferenceMap, setIsSavingInferenceMap] = useState<Record<string, boolean>>({});
  const [copiedPromptLinkId, setCopiedPromptLinkId] = useState<string | null>(null);
  const [isSyncingWithSs, setIsSyncingWithSs] = useState(false);

  // 📄 リンク元記事の確認用モーダル State & ヘルパー
  const [selectedArticleLink, setSelectedArticleLink] = useState<CausalLink | null>(null);
  const [isArticleExportOpen, setIsArticleExportOpen] = useState(false);

  const noteLookupIndex = useMemo(() => buildNoteLookupIndex(notes), [notes]);

  const findArticleForLink = useCallback((link: CausalLink): Note | undefined => {
    return findNoteByLinkFast(link, noteLookupIndex);
  }, [noteLookupIndex]);

  const selectedArticleNote = useMemo(() => {
    if (!selectedArticleLink) return null;
    return findArticleForLink(selectedArticleLink) || null;
  }, [selectedArticleLink, findArticleForLink]);

  const activeNetworkLinks = useMemo(() => {
    if (!links || links.length === 0) return [];
    if (selectedCausalIds.size > 0 && selectedCausalIds.size < links.length) {
      return links.filter(l => selectedCausalIds.has(l.id || `${l.source}__${l.target}`));
    }
    return links;
  }, [links, selectedCausalIds]);

  const causalMermaidCode = useMemo(() => {
    if (!isOpen || activeTab !== "network" || networkViewMode !== "mermaid") return "";
    if (!activeNetworkLinks || activeNetworkLinks.length === 0) return "flowchart LR\n  NoLinks[因果リンクがありません]";
    
    const termToId = new Map<string, string>();
    let idCounter = 1;
    const getId = (term: string) => {
      const trimmed = term.trim();
      if (!termToId.has(trimmed)) {
        termToId.set(trimmed, `node_${idCounter++}`);
      }
      return termToId.get(trimmed)!;
    };

    let code = "%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#1f6feb', 'primaryTextColor': '#ffffff', 'primaryBorderColor': '#ffffff', 'lineColor': '#58a6ff', 'textColor': '#ffffff', 'background': '#0d1117', 'mainBkg': '#0d1117', 'nodeBorder': '#ffffff', 'clusterBkg': '#0d1117', 'edgeLabelBackground':'#0d1117', 'fontSize': '16px' }}}%%\nflowchart LR\n";
    
    const sliceLinks = activeNetworkLinks.slice(0, 120);
    const edgesAdded = new Set<string>();

    sliceLinks.forEach(l => {
      if (!l.source || !l.target) return;
      const sId = getId(l.source);
      const tId = getId(l.target);
      const edgeKey = `${sId}->${tId}`;
      if (edgesAdded.has(edgeKey)) return;
      edgesAdded.add(edgeKey);

      const safeSource = l.source.replace(/["\n\r[\]]/g, " ");
      const safeTarget = l.target.replace(/["\n\r[\]]/g, " ");
      const label = l.reason ? l.reason.replace(/["\n\r|]/g, " ").substring(0, 16) : "";

      code += `  ${sId}["${safeSource}"] -->|${label}| ${tId}["${safeTarget}"]\n`;
    });

    return code;
  }, [isOpen, activeTab, networkViewMode, activeNetworkLinks]);

  const generateCausalReportPrompt = () => {
    const activeLinks = links.filter(l => selectedCausalIds.has(l.id || `${l.source}__${l.target}`));
    if (activeLinks.length === 0) return "";

    const adj = new Map<string, Array<{ target: string; reason: string; link: CausalLink }>>();
    links.forEach(l => {
      if (!l.source || !l.target) return;
      const s = l.source.trim();
      const t = l.target.trim();
      if (!adj.has(s)) adj.set(s, []);
      adj.get(s)!.push({ target: t, reason: l.reason || "", link: l });
    });

    const chainPaths: string[] = [];
    const visitedPaths = new Set<string>();
    let dfsSteps = 0;
    const MAX_DFS_STEPS = 1500;

    const dfs = (current: string, path: string[], depth: number) => {
      if (chainPaths.length >= 250 || dfsSteps >= MAX_DFS_STEPS) return;
      dfsSteps++;
      if (depth > chainDepth || !adj.has(current)) {
        if (path.length > 1) {
          const pathStr = path.join(" ➔ ");
          if (!visitedPaths.has(pathStr)) {
            visitedPaths.add(pathStr);
            chainPaths.push(pathStr);
          }
        }
        return;
      }
      for (const next of adj.get(current)!) {
        if (chainPaths.length >= 250 || dfsSteps >= MAX_DFS_STEPS) break;
        if (!path.includes(next.target)) {
          dfs(next.target, [...path, next.target], depth + 1);
        }
      }
    };

    activeLinks.forEach(l => {
      if (chainPaths.length >= 250 || dfsSteps >= MAX_DFS_STEPS) return;
      const s = l.source.trim();
      const t = l.target.trim();
      dfs(s, [s, t], 1);
    });

    const linksText = activeLinks.map((l, i) => 
      `[因果リンク ${i + 1}] ${l.source} ➔ ${l.target}\n- 理由/メカニズム: ${l.reason || "なし"}\n- 期間/週: ${l.periodKey || l.weekLabel || "—"}${l.articleTitle ? `\n- 関連記事: ${l.articleTitle}` : ""}${l.detailedInference ? `\n- 詳細推論・図解:\n${l.detailedInference}` : ""}`
    ).join("\n\n---\n\n");

    const chainsText = chainPaths.length > 0 
      ? chainPaths.map((p, idx) => `[数珠つなぎパス ${idx + 1}] ${p}`).join("\n")
      : "（展開できる数珠つなぎパスなし）";

    const relatedNotesText = notes
      .filter(n => activeLinks.some(l => 
        (l.articleTitle && n.title.includes(l.articleTitle)) ||
        n.content.includes(l.source) ||
        n.content.includes(l.target)
      ))
      .slice(0, 15)
      .map(n => `### ${n.title}\n${n.content.slice(0, 1500)}`)
      .join("\n\n---\n\n");

    const promptTemplate = getStoredPrompt("REPORT") || `以下のナレッジ・因果リンク群および数珠つなぎ（マルチホップ）の因果連鎖を分析し、包括的な総合レポートを作成してください。

## 🌐 選択された因果リンク一覧 ({count}件)
{causal_links}

## 🔗 因果の数珠つなぎ（最大 {depth} ホップの連鎖パス）
{chains_text}

## 📄 関連する記事・ノート本文
{notes_content}

## 分析・回答の必須指示（深掘り・派生・未来予測）
1. **因果が成り立つ理由とメカニズム**: それぞれの因果リンクにおいて、なぜその原因からその結果が生じるのか（背景にある論理的メカニズム・前提条件）を深く解明してください。
2. **派生と波及効果**: その因果がさらにどのような別の領域・因子・市場へ派生・拡大していくか（2次・3次波及）を分析してください。
3. **もたらされる可能性のある結果（シナリオ分析）**: 中長期的にどのような結果・影響をもたらす可能性があるか、ポジティブ・ネガティブ両面の結果予測と示唆をまとめてください。`;

    const prompt = promptTemplate
      .replace("{count}", String(activeLinks.length))
      .replace("{depth}", String(chainDepth))
      .replace("{causal_links}", linksText)
      .replace("{chains_text}", chainsText)
      .replace("{notes_content}", relatedNotesText || "（関連ノート本文なし）");

    return prompt;
  };

  const handleCopyCausalReportPrompt = async () => {
    const prompt = generateCausalReportPrompt();
    if (!prompt) {
      onToast?.("出力できる因果リンクがありません");
      return;
    }
    const ok = await copyText(prompt);
    if (ok) onToast?.(`外部AI用 因果レポートプロンプトをコピーしました 📋 (${links.length}件のリンク)`);
    else onToast?.("コピーに失敗しました");
  };

  const handleDownloadCausalReportPrompt = () => {
    const prompt = generateCausalReportPrompt();
    if (!prompt) {
      onToast?.("出力できる因果リンクがありません");
      return;
    }
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const filename = `因果レポートプロンプト_${dateStr}.txt`;

    const blob = new Blob(["\uFEFF" + prompt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast?.(`因果レポートプロンプトをダウンロードしました 📥 (${filename})`);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedArticleLink) {
        setSelectedArticleLink(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedArticleLink]);

  // Google Apps Script (CausalLinks シート) から既存の因果リンク・推論解説を同期
  useEffect(() => {
    let isMounted = true;
    const fetchCausalFromSs = async () => {
      if (!apiPost) return;
      try {
        setIsSyncingWithSs(true);
        const res = await apiPost({ action: "getCausalLinks" });
        if (isMounted && res && res.success && Array.isArray(res.links) && res.links.length > 0) {
          setLinks(prev => {
            const map = new Map<string, CausalLink>();
            prev.forEach(l => map.set(l.id || `${l.source}__${l.target}__${l.periodKey}`, l));
            res.links.forEach((remoteLink: CausalLink) => {
              const key = remoteLink.id || `${remoteLink.source}__${remoteLink.target}__${remoteLink.periodKey}`;
              const existing = map.get(key);
              if (existing) {
                map.set(key, {
                  ...existing,
                  ...remoteLink,
                  detailedInference: remoteLink.detailedInference || existing.detailedInference,
                  reason: remoteLink.reason || existing.reason
                });
              } else {
                map.set(key, remoteLink);
              }
            });
            return Array.from(map.values());
          });
        }
      } catch (err) {
        console.warn("Failed to fetch causal links from spreadsheet:", err);
      } finally {
        if (isMounted) setIsSyncingWithSs(false);
      }
    };

    fetchCausalFromSs();
    return () => { isMounted = false; };
  }, [apiPost]);

  const handleCopyInferencePrompt = async (link: CausalLink) => {
    const relatedNote = link.articleId
      ? notes.find(n => String(n.id) === String(link.articleId))
      : notes.find(n => link.articleTitle && n.title && n.title.includes(link.articleTitle));
    const prompt = buildCausalInferencePrompt(link, relatedNote);
    const ok = await copyText(prompt);
    if (ok) {
      setCopiedPromptLinkId(link.id);
      setTimeout(() => setCopiedPromptLinkId(null), 3000);
      onToast?.("因果推論プロンプトをコピーしました！外部AIに貼り付けてください。");
    } else {
      onToast?.("クリップボードへのコピーに失敗しました。");
    }
  };

  const handleSaveInferenceToSpreadsheet = async (link: CausalLink) => {
    const textToSave = (
      pastedInferenceMap[link.id] !== undefined
        ? pastedInferenceMap[link.id]
        : link.detailedInference || ""
    ).trim();

    if (!textToSave) {
      onToast?.("保存する因果推論の解説テキストを入力または貼り付けてください。");
      return;
    }

    const updatedLink: CausalLink = {
      ...link,
      detailedInference: textToSave,
      updatedAt: Date.now()
    };

    // 1. ローカルState即時更新
    setLinks(prev => prev.map(l => l.id === link.id ? updatedLink : l));

    // 2. スプレッドシートへ送信
    setIsSavingInferenceMap(prev => ({ ...prev, [link.id]: true }));
    try {
      if (apiPost) {
        const res = await apiPost({
          action: "saveCausalLinks",
          links: [updatedLink]
        });
        if (res && res.success) {
          onToast?.("因果推論の論理ステップ・図解をスプレッドシート（CausalLinksシート）に保存しました！");
        } else {
          onToast?.("スプレッドシートへの保存に失敗しましたが、ローカルには保存されました。");
        }
      } else {
        onToast?.("ローカルに因果推論の論理ステップを保存しました（スプレッドシート未接続）。");
      }
    } catch (e: any) {
      console.error("Save causal inference error:", e);
      onToast?.("スプレッドシート保存中にエラーが発生しました（ローカルには保持されています）");
    } finally {
      setIsSavingInferenceMap(prev => ({ ...prev, [link.id]: false }));
    }
  };

  // ノート側フォルダを1パスでインデックス化（count と recent preview を同時に作成）
  const { folderNotesCountMap, folderRecentNotesMap, noteFolderSet } = useMemo(() => {
    const counts: Record<string, number> = {};
    const recents: Record<string, Note[]> = {};
    const folderSet = new Set<string>();
    notes.forEach(n => {
      const f = folderColumnSource === "N" ? getFolderFromColumnN(n) : getFolderFromKeywords(n.keywords);
      if (f) folderSet.add(f);
      const folder = f || "未分類";
      counts[folder] = (counts[folder] || 0) + 1;
      if (!recents[folder]) recents[folder] = [];
      if (recents[folder].length < 2) recents[folder].push(n);
    });
    return { folderNotesCountMap: counts, folderRecentNotesMap: recents, noteFolderSet: folderSet };
  }, [notes, folderColumnSource]);

  // リンクごとのフォルダ判定を1パスでキャッシュ (O(L) with O(1) note lookup)
  const { linkFolderMap, folderLinksCountMap, folderNewLinksCountMap, linkFolderSet } = useMemo(() => {
    const map = new Map<CausalLink, string>();
    const counts: Record<string, number> = {};
    const newCounts: Record<string, number> = {};
    const folderSet = new Set<string>();

    links.forEach(link => {
      let folder = "未分類";
      const note = findNoteByLinkFast(link, noteLookupIndex);
      if (note) {
        const f = folderColumnSource === "N" ? getFolderFromColumnN(note) : getFolderFromKeywords(note.keywords);
        folder = f || "未分類";
      } else if (link.origin === "sample") {
        if (link.source.includes("半導体") || link.target.includes("半導体") || link.source.includes("AI") || link.target.includes("AI") || link.articleTitle.includes("半導体")) {
          folder = "AI・半導体";
        } else if (link.source.includes("電力") || link.target.includes("電力") || link.source.includes("地熱") || link.source.includes("炭素") || link.target.includes("蓄電池")) {
          folder = "エネルギー・電力";
        } else if (link.source.includes("EV") || link.target.includes("充電")) {
          folder = "モビリティ・EV";
        } else {
          folder = "サンプル";
        }
      }
      map.set(link, folder);
      folderSet.add(folder);
      counts[folder] = (counts[folder] || 0) + 1;
      if (link.isNew) {
        newCounts[folder] = (newCounts[folder] || 0) + 1;
      }
    });

    return {
      linkFolderMap: map,
      folderLinksCountMap: counts,
      folderNewLinksCountMap: newCounts,
      linkFolderSet: folderSet
    };
  }, [links, noteLookupIndex, folderColumnSource]);

  const getLinkFolder = useCallback((link: CausalLink): string => {
    return linkFolderMap.get(link) || "未分類";
  }, [linkFolderMap]);

  // 3. 全フォルダのユニーク一覧 (ノート由来 + リンク由来)
  const allFolderNames = useMemo(() => {
    const set = new Set<string>(noteFolderSet);
    linkFolderSet.forEach(f => set.add(f));
    return Array.from(set).sort();
  }, [noteFolderSet, linkFolderSet]);

  // 4. 全フォルダの対応状況（O(F) - リンク再スキャンなし）
  const allFolderStatusList = useMemo(() => {
    return allFolderNames.map(folder => {
      const linksCount = folderLinksCountMap[folder] || 0;
      const notesCount = folderNotesCountMap[folder] || 0;
      const isCovered = linksCount > 0;
      const newLinksCount = folderNewLinksCountMap[folder] || 0;

      return {
        folder,
        linksCount,
        notesCount,
        isCovered,
        newLinksCount
      };
    }).sort((a, b) => {
      // リンク数順、次にノート数順、最後に名前順
      return b.linksCount - a.linksCount || b.notesCount - a.notesCount || a.folder.localeCompare(b.folder, "ja", { numeric: true });
    });
  }, [allFolderNames, folderLinksCountMap, folderNotesCountMap, folderNewLinksCountMap]);

  // 4-b. 外部AIプロンプト作成タブ用のソート済みフォルダ一覧（デフォルト: 降順）
  const sortedExternalFolderList = useMemo(() => {
    const list = [...allFolderStatusList];
    switch (externalFolderSortOrder) {
      case "name-desc":
        return list.sort((a, b) => b.folder.localeCompare(a.folder, "ja", { numeric: true }));
      case "name-asc":
        return list.sort((a, b) => a.folder.localeCompare(b.folder, "ja", { numeric: true }));
      case "uncovered-first":
        return list.sort((a, b) => {
          if (a.isCovered !== b.isCovered) return a.isCovered ? 1 : -1;
          return b.folder.localeCompare(a.folder, "ja", { numeric: true });
        });
      case "links-desc":
        return list.sort((a, b) => b.linksCount - a.linksCount || b.notesCount - a.notesCount || b.folder.localeCompare(a.folder, "ja", { numeric: true }));
      default:
        return list.sort((a, b) => b.folder.localeCompare(a.folder, "ja", { numeric: true }));
    }
  }, [allFolderStatusList, externalFolderSortOrder]);

  // 5. フォルダ対応カバレッジ統計
  const folderCoverageStats = useMemo(() => {
    const total = allFolderNames.length;
    const covered = allFolderNames.filter(f => (folderLinksCountMap[f] || 0) > 0).length;
    const uncovered = total - covered;
    const percentage = total > 0 ? Math.round((covered / total) * 100) : 0;
    return {
      total,
      covered,
      uncovered,
      percentage
    };
  }, [allFolderNames, folderLinksCountMap]);

  // 6. 未対応フォルダ一覧（検索クエリ & 並び順に連動）
  const unhandledFoldersList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allFolderStatusList
      .filter(f => !f.isCovered)
      .filter(f => {
        if (!q) return true;
        return f.folder.toLowerCase().includes(q);
      });
    return list.sort((a, b) => {
      if (folderSortOrder === "name-asc") {
        return a.folder.localeCompare(b.folder, "ja", { numeric: true });
      } else if (folderSortOrder === "name-desc") {
        return b.folder.localeCompare(a.folder, "ja", { numeric: true });
      } else if (folderSortOrder === "notes-desc") {
        return b.notesCount - a.notesCount || b.folder.localeCompare(a.folder, "ja", { numeric: true });
      } else {
        return b.notesCount - a.notesCount || b.folder.localeCompare(a.folder, "ja", { numeric: true });
      }
    });
  }, [allFolderStatusList, searchQuery, folderSortOrder]);

  // 7. フォルダごとのプレビュー用ノート取得ヘルパー (O(1))
  const getFolderRecentNotes = useCallback((folderName: string, maxNotes: number = 2): Note[] => {
    return (folderRecentNotesMap[folderName] || []).slice(0, maxNotes);
  }, [folderRecentNotesMap]);

  // 8. 未対応フォルダから外部AIプロンプト作成タブへスムーズに移行するハンドラー
  const handleSelectFolderForExternalPrompt = useCallback((folderName: string) => {
    setSelectedFolder(folderName);
    setActiveTab("external");
    setTimeout(() => {
      step1Ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    onToast?.(`フォルダ「${folderName}」を選択しました。プロンプトを外部AIに渡して因果リンクを抽出してください。`);
  }, [onToast]);

  const availableFolders = useMemo(() => {
    return Array.from(noteFolderSet).sort();
  }, [noteFolderSet]);

  const networkNodeStats = useMemo(() => {
    const srcSet = new Set<string>();
    const tgtSet = new Set<string>();
    const sourceCounts = new Map<string, number>();
    links.forEach(l => {
      const s = l.source?.trim();
      const t = l.target?.trim();
      if (s) {
        srcSet.add(s);
        sourceCounts.set(s, (sourceCounts.get(s) || 0) + 1);
      }
      if (t) tgtSet.add(t);
    });
    const topSources = Array.from(sourceCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return {
      uniqueSourcesCount: srcSet.size,
      uniqueTargetsCount: tgtSet.size,
      topSources
    };
  }, [links]);

  const weeklyGroups = useMemo(() => {
    return computeWeeklyCausalDiffs(links);
  }, [links]);

  // Filter links based on search query
  const filteredGroups = useMemo(() => {
    if (!searchQuery.trim()) return weeklyGroups;
    const q = searchQuery.toLowerCase();
    return weeklyGroups.map(g => ({
      ...g,
      newLinks: g.newLinks.filter(l => l.source.toLowerCase().includes(q) || l.target.toLowerCase().includes(q) || l.reason.toLowerCase().includes(q)),
      continuingLinks: g.continuingLinks.filter(l => l.source.toLowerCase().includes(q) || l.target.toLowerCase().includes(q) || l.reason.toLowerCase().includes(q)),
      links: g.links.filter(l => l.source.toLowerCase().includes(q) || l.target.toLowerCase().includes(q) || l.reason.toLowerCase().includes(q))
    })).filter(g => g.newLinks.length > 0 || g.continuingLinks.length > 0);
  }, [weeklyGroups, searchQuery]);

  // フォルダ ➔ 週次推移データ（フォルダ別、週次推移を一覧）
  const folderTimelineGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filteredLinks = links.filter(l => {
      const folder = getLinkFolder(l);
      if (!q) return true;
      return (
        l.source.toLowerCase().includes(q) ||
        l.target.toLowerCase().includes(q) ||
        l.reason.toLowerCase().includes(q) ||
        l.articleTitle.toLowerCase().includes(q) ||
        folder.toLowerCase().includes(q)
      );
    });

    const folderMap: Record<string, CausalLink[]> = {};
    filteredLinks.forEach(l => {
      const folder = getLinkFolder(l);
      if (!folderMap[folder]) folderMap[folder] = [];
      folderMap[folder].push(l);
    });

    return Object.entries(folderMap).map(([folder, fLinks]) => {
      const wGroups = computeWeeklyCausalDiffs(fLinks);
      const totalNew = fLinks.filter(l => l.isNew).length;
      const noteCount = folderNotesCountMap[folder] || 0;
      return {
        folder,
        totalLinks: fLinks.length,
        totalNew,
        noteCount,
        weeks: wGroups.filter(w => w.links.length > 0)
      };
    }).sort((a, b) => {
      if (folderSortOrder === "name-asc") {
        return a.folder.localeCompare(b.folder, "ja");
      } else if (folderSortOrder === "name-desc") {
        return b.folder.localeCompare(a.folder, "ja");
      } else if (folderSortOrder === "notes-desc") {
        return b.noteCount - a.noteCount || a.folder.localeCompare(b.folder, "ja");
      } else {
        return b.totalLinks - a.totalLinks || a.folder.localeCompare(b.folder, "ja");
      }
    });
  }, [links, searchQuery, getLinkFolder, folderNotesCountMap, folderSortOrder]);

  const existingTerms = useMemo(() => collectExistingTerms(links), [links]);

  const selectedNotes = useMemo(() => selectRecentNotes(notes, promptCount, selectedFolder, folderColumnSource), [notes, promptCount, selectedFolder, folderColumnSource]);

  const externalPrompt = useMemo(
    () =>
      buildExternalPrompt(selectedNotes, {
        maxChars: promptMaxChars,
        existingTerms: includeTerms ? existingTerms : [],
        maxEdgesPerNote: 3,
        maxEdgesTotal: Math.max(10, Math.min(60, selectedNotes.length * 2))
      }),
    [selectedNotes, promptMaxChars, includeTerms, existingTerms]
  );

  // 解析結果のプレビュー情報（週・ノート特定・新規/既存/重複）
  const previewRows = useMemo(() => {
    if (!parsed) return [];
    const knownSigs = new Set(links.map(l => edgeSignature(l.source, l.target)));
    const existingKeys = new Set(links.map(linkKey));
    return parsed.edges.map((edge, i) => {
      const p = placeEdge(edge, notes, weekMode);
      const articleId = p.note ? String(p.note.id) : "";
      const key = linkKey({ source: edge.source, target: edge.target, periodKey: p.periodKey, articleId });
      const status: "dup" | "known" | "new" = existingKeys.has(key)
        ? "dup"
        : knownSigs.has(edgeSignature(edge.source, edge.target))
        ? "known"
        : "new";
      return { i, edge, p, status };
    });
  }, [parsed, links, notes, weekMode]);

  const handleCopyPrompt = async () => {
    const ok = await copyText(externalPrompt);
    setCopyMsg(ok ? "コピーしました" : "コピーに失敗しました。下の枠を長押しして全選択してください");
    setTimeout(() => setCopyMsg(""), 3000);
  };


    const handleDownloadPrompt = () => {
    const blob = new Blob([externalPrompt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `causal-prompt-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) {
        setPasteText(t);
        handleParsePaste(t);
      }
    } catch {
      setExtractStatus("クリップボードの読み取りが許可されていません。枠に直接貼り付けてください。");
    }
  };

  const handleParsePaste = (textOverride?: string) => {
    const r = parseExternalCausalResult(textOverride ?? pasteText);
    setParsed(r);
    setExcluded(new Set());
  };

  const handleImportParsed = () => {
    if (!parsed) return;
    const targets = parsed.edges.filter((_, i) => !excluded.has(i));
    const { links: added, skippedDuplicates } = edgesToLinks(targets, notes, weekMode, "external", links);
    if (added.length === 0) {
      setExtractStatus(`取り込める新しいリンクがありませんでした（重複スキップ ${skippedDuplicates}件）`);
      return;
    }
    const updated = [...added, ...links];
    setLinks(updated);
    saveLinksToSs(updated);
    setExtractStatus(
      `外部AIの結果を取り込みました: 追加 ${added.length}件 / 重複スキップ ${skippedDuplicates}件 / 除外・不正 ${
        excluded.size + parsed.issues.length
      }件`
    );
    setPasteText("");
    setParsed(null);
    setExcluded(new Set());
    setActiveTab("all-weeks");
  };

  const hasSample = links.some(l => l.origin === "sample" || l.id.startsWith("cl-"));
  const handleRemoveSamples = () => {
    const updated = links.filter(l => !(l.origin === "sample" || l.id.startsWith("cl-")));
    setLinks(updated);
    saveLinksToSs(updated);
  };

  // ヘッダーからのワンタップ操作
  const handleQuickPromptOut = async () => {
    setActiveTab("external");
    if (selectedNotes.length === 0) {
      setExtractStatus("本文のあるノートがないため、プロンプトを作れません");
      return;
    }
    const ok = await copyText(externalPrompt);
    setExtractStatus(
      ok
        ? `プロンプトをコピーしました（${selectedNotes.length}件・${externalPrompt.length.toLocaleString()}文字）。外部AIに貼り付けて実行し、結果は公式サイト等の「結果を入力」へ`
        : "自動コピーに失敗しました。表示された枠を長押しして全選択→コピーしてください"
    );
    setTimeout(() => step1Ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };

  const handleQuickInput = () => {
    setActiveTab("external");
    setTimeout(() => {
      step2Ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      pasteRef.current?.focus();
    }, 80);
  };

  const handleRemoveSamplesConfirm = () => {
    const n = links.filter(l => l.origin === "sample" || l.id.startsWith("cl-")).length;
    if (window.confirm(`サンプルデータ ${n}件を削除します。よろしいですか？`)) handleRemoveSamples();
  };

  // AI Extraction using Gemini API (アプリ内蔵)
  const handleRunAiExtraction = async () => {
    const apiKey = localStorage.getItem("cn_gemini_key");
    if (!apiKey) {
      alert("AI設定 ⚙ から Gemini APIキーを設定してください");
      return;
    }

    const targetNotes = selectRecentNotes(notes, promptCount, selectedFolder, folderColumnSource);
    if (targetNotes.length === 0) {
      alert("分析対象のノートがありません");
      return;
    }

    setIsExtracting(true);
    setExtractStatus("ノートから因果関係を抽出中...");

    try {
      const prompt = buildExternalPrompt(targetNotes, {
        maxChars: 600,
        existingTerms: existingTerms,
        maxEdgesPerNote: 3,
        maxEdgesTotal: 40
      });
      const model = localStorage.getItem("cn_gemini_model") || "gemini-flash-latest";
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
        })
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || data?.error) {
        throw new Error(data?.error?.message || `HTTP ${res.status}`);
      }
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || "").join("");
      if (!text) {
        throw new Error(`AIの応答が空でした (${data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || "理由不明"})`);
      }

      const result = parseExternalCausalResult(text);
      if (result.fatal) {
        setExtractStatus(result.fatal);
        return;
      }
      const { links: added, skippedDuplicates } = edgesToLinks(result.edges, targetNotes, "article", "gemini", links);
      if (added.length === 0) {
        setExtractStatus(`新しい因果リンクはありませんでした（重複スキップ ${skippedDuplicates}件）`);
        return;
      }
      const updated = [...added, ...links];
      setLinks(updated);
      saveLinksToSs(updated);
      setExtractStatus(
        `成功: ${added.length}件の因果リンクを追加しました（重複スキップ ${skippedDuplicates}件 / 不正 ${result.issues.length}件）`
      );
    } catch (e: any) {
      console.error(e);
      setExtractStatus(`抽出エラー: ${e.message}`);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAddManualLink = () => {
    if (!newSource.trim() || !newTarget.trim()) return;
    const now = Date.now();
    const { periodKey, weekLabel } = getWeekKeyFromTimestamp(now);
    const item: CausalLink = {
      id: `manual-${Date.now()}`,
      source: newSource.trim(),
      target: newTarget.trim(),
      periodKey,
      weekLabel,
      reason: newReason.trim() || "手動登録された因果関係",
      articleTitle: "手動追加",
      articleId: "",
      origin: "manual"
    };

    const sig = edgeSignature(item.source, item.target);
    const exists = links.some(l => l.periodKey === periodKey && edgeSignature(l.source, l.target) === sig);
    if (exists) {
      alert("すでに今週に同じ原因➔結果の因果リンクが存在します。");
      return;
    }

    const updated = [item, ...links];
    setLinks(updated);
    saveLinksToSs(updated);
    setNewSource("");
    setNewTarget("");
    setNewReason("");
    setIsAddModalOpen(false);
  };

  const handleDeleteLink = (id: string) => {
    const updated = links.filter(l => l.id !== id);
    setLinks(updated);
    saveLinksToSs(updated);
  };

  const handleSyncAllLinksToSs = async () => {
    if (!apiPost) {
      onToast?.("GAS（API）が設定されていません。");
      return;
    }
    setIsSyncingWithSs(true);
    try {
      const res = await apiPost({
        action: "saveCausalLinks",
        links: links
      });
      if (res && res.success) {
        onToast?.(`✔ 現在の因果リンク ${links.length}件をスプレッドシートに一括保存しました！`);
      } else {
        throw new Error(res?.error || "保存に失敗しました");
      }
    } catch (err: any) {
      onToast?.("スプレッドシートへの一括保存に失敗しました: " + (err?.message || ""));
    } finally {
      setIsSyncingWithSs(false);
    }
  };

  // Markdown Report Generator
  const generateMarkdownReport = () => {
    let md = `# 📊 因果リンク週次差分レポート\n\n`;
    weeklyGroups.forEach(g => {
      md += `## 📅 期間: ${g.weekLabel} (${g.periodKey})\n\n`;
      md += `### ✨ 新規エッジ (${g.newLinks.length}件)\n`;
      if (g.newLinks.length === 0) {
        md += `*今期の新規因果リンクはありません*\n\n`;
      } else {
        g.newLinks.forEach(l => {
          md += `- **${l.source}** ➔ **${l.target}** [📁 ${getLinkFolder(l)}]\n  - 理由: ${l.reason}\n  - 参照記事: *${l.articleTitle}*\n\n`;
        });
      }

      if (g.continuingLinks.length > 0) {
        md += `### 🔄 継続・既存エッジ (${g.continuingLinks.length}件)\n`;
        g.continuingLinks.forEach(l => {
          md += `- ${l.source} ➔ ${l.target} [📁 ${getLinkFolder(l)}] (${l.reason.substring(0, 40)}...)\n`;
        });
        md += `\n`;
      }
      md += `---\n\n`;
    });
    return md;
  };

  const handleDownloadMarkdown = () => {
    const md = generateMarkdownReport();
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `causal-links-weekly-diff-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-[#0d1117]/90 z-[1100] flex flex-col animate-[fadeIn_0.2s_ease-out] text-[var(--text)]">
      
      {/* Top Header (title + close: 常に表示) */}
      <div className="px-3 sm:px-6 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex justify-between items-center gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold flex items-center gap-2 min-w-0">
            <Sparkles className="w-5 h-5 shrink-0" />
            <span className="text-sm sm:text-base font-bold text-[var(--bright)] truncate">因果リンク週次差分 (A ➔ B)</span>
          </div>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold shrink-0">v3</span>
          <span className="text-xs text-[var(--muted)] hidden lg:inline">
            LLMによる方向性のある因果関係抽出・毎週の新規エッジ追跡
          </span>
        </div>
        <div
          onClick={onClose}
          className="px-2 py-1 text-[var(--muted)] hover:text-[var(--red)] cursor-pointer text-xl font-bold transition-colors select-none shrink-0"
          title="閉じる"
        >
          ✕
        </div>
      </div>

      {/* Action bar (横スクロール可) */}
      <div
        className="px-3 sm:px-6 py-2 bg-[var(--surface)] border-b border-[var(--border)] shrink-0 flex flex-nowrap items-center gap-2 overflow-x-auto"
        style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-x" } as React.CSSProperties}
      >
        <button
          onClick={handleRunAiExtraction}
          disabled={isExtracting}
          className="shrink-0 whitespace-nowrap px-3.5 py-2 bg-gradient-to-r from-blue-600 to-emerald-600 hover:from-blue-500 hover:to-emerald-500 text-white font-semibold text-xs rounded-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isExtracting ? "animate-spin" : ""}`} />
          {isExtracting ? "AI抽出中..." : "✨ AI因果抽出"}
        </button>
        <button
          onClick={handleQuickPromptOut}
          className="shrink-0 whitespace-nowrap px-3.5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs rounded-md transition-colors flex items-center gap-1.5 cursor-pointer"
          title="外部AIに渡すプロンプトを作ってコピー"
        >
          <Copy className="w-3.5 h-3.5" /> プロンプト出力
        </button>
        <button
          onClick={handleQuickInput}
          className="shrink-0 whitespace-nowrap px-3.5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs rounded-md transition-colors flex items-center gap-1.5 cursor-pointer"
          title="外部AIの結果を貼り付けて取り込む"
        >
          <ClipboardPaste className="w-3.5 h-3.5" /> 結果を入力
        </button>
        <button
          onClick={() => setIsAddModalOpen(true)}
          className="shrink-0 whitespace-nowrap px-3 py-2 bg-[#238636] hover:bg-[#2ea043] text-white font-semibold text-xs rounded-md transition-colors flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> 手動追加
        </button>
        <button
          onClick={() => setIsCausalMapOpen(true)}
          className="shrink-0 whitespace-nowrap px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-md transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
          title="因果リンクを俯瞰・探索する新画面を開く"
        >
          <span>🗺 因果マップ</span>
        </button>
        {hasSample && (
          <button
            onClick={handleRemoveSamplesConfirm}
            className="shrink-0 whitespace-nowrap px-3 py-2 bg-red-950/50 hover:bg-red-900/60 text-red-300 font-semibold text-xs rounded-md border border-red-500/40 transition-colors flex items-center gap-1 cursor-pointer"
            title="初期表示のサンプルデータを削除"
          >
            <Trash2 className="w-3.5 h-3.5" /> サンプル削除
          </button>
        )}
        <button
          onClick={handleDownloadMarkdown}
          className="shrink-0 whitespace-nowrap px-3 py-2 bg-[#21262d] hover:bg-[#30363d] text-[var(--bright)] font-semibold text-xs rounded-md border border-[var(--border2)] transition-colors flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-blue-400" /> レポート(.md)
        </button>
      </div>

      {/* Status banner */}
      {extractStatus && (
        <div className="px-3 sm:px-6 py-2 bg-blue-950/40 border-b border-blue-500/30 text-blue-300 text-xs flex items-start justify-between gap-3 shrink-0">
          <span className="min-w-0 break-words">{extractStatus}</span>
          <button onClick={() => setExtractStatus("")} className="text-blue-400 hover:text-white shrink-0 px-1">✕</button>
        </div>
      )}

      {/* Tabs (横スクロール可) + Search */}
      <div className="px-3 sm:px-6 py-3 bg-[#161b22] border-b border-[var(--border)] shrink-0 space-y-2">
        <div
          className="flex flex-nowrap items-center gap-2 overflow-x-auto"
          style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-x" } as React.CSSProperties}
        >
          {([
            ["all-weeks", `📅 週次推移一覧 (${folderCoverageStats.covered}/${folderCoverageStats.total}フォルダ・${links.length}件)`, "bg-[#388bfd33] text-[#58a6ff] border border-[#388bfd55]"],
            ["network", `🌐 因果ネットワーク図`, "bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"],
            ["external", `🔌 外部AI連携${folderCoverageStats.uncovered > 0 ? ` (未対応${folderCoverageStats.uncovered})` : ""}`, "bg-amber-500/20 text-amber-300 border border-amber-500/50"],
            ["lag", "📈 ラグ相関", "bg-purple-500/20 text-purple-300 border border-purple-500/50"]
          ] as const).map(([key, label, activeCls]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`shrink-0 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === key ? activeCls : "bg-[#21262d] text-[var(--subtle)] hover:bg-[#30363d]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={`relative ${activeTab === "all-weeks" ? "" : "hidden"}`}>
          <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder="因果リンク（原因・結果・理由・フォルダ・記事）を検索..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-[#0d1117] border border-[var(--border2)] rounded-md pl-8 pr-3 py-1.5 text-xs text-[var(--bright)] placeholder-[var(--muted)] focus:outline-none focus:border-blue-500 w-full"
          />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-6">

        {/* Tab Network: Causal Network Graph */}
        {activeTab === "network" && (
          <div className="space-y-6 max-w-4xl mx-auto">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-emerald-300 flex items-center gap-2">
                    <FolderTree className="w-4 h-4 text-emerald-400" />
                    <span>因果関係ネットワーク図（Causal Network Graph）</span>
                  </h3>
                  <p className="text-xs text-[var(--muted)] mt-1">
                    登録されているすべての因果リンク（{links.length}件）の関係（原因 ➔ 結果）をネットワーク構造として可視化します。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCausalReportPrompt}
                    className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-xs text-white rounded-md transition-all shadow-md cursor-pointer flex items-center gap-1.5 font-bold"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>📋 レポートプロンプトをコピー</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCausalReportPrompt}
                    className="px-3 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-xs text-gray-200 rounded-md border border-[var(--border2)] transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>📥 プロンプトDL (.txt)</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyText(causalMermaidCode);
                      if (ok) onToast?.("Mermaidネットワーク図のコードをコピーしました！");
                      else onToast?.("コピーに失敗しました");
                    }}
                    className="px-3 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-xs text-gray-200 rounded-md border border-[var(--border2)] transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5 text-blue-400" />
                    <span>コードをコピー</span>
                  </button>
                </div>
              </div>

              {/* 🎯 レポート用 因果リンク選択 & 数珠つなぎ（ホップ数）設定パネル */}
              <div className="bg-[#161b22] border border-[var(--border2)] rounded-xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border2)]">
                  <div className="flex items-center gap-2">
                    <Filter className="w-4 h-4 text-purple-400" />
                    <span className="text-xs font-bold text-[var(--bright)]">🎯 レポート用 因果リンクの選択 ＆ 数珠つなぎ（ホップ数）設定</span>
                    <span className="text-[10px] bg-purple-500/20 text-purple-300 border border-purple-500/40 px-2 py-0.5 rounded-full font-bold">
                      選択中: {selectedCausalIds.size} / {links.length} 件
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedCausalIds(new Set(links.map(l => l.id || `${l.source}__${l.target}`)))}
                      className="px-2 py-1 bg-[#21262d] hover:bg-[#30363d] text-gray-300 rounded text-[11px] cursor-pointer"
                    >
                      全選択
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCausalIds(new Set())}
                      className="px-2 py-1 bg-[#21262d] hover:bg-[#30363d] text-gray-300 rounded text-[11px] cursor-pointer"
                    >
                      全解除
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold text-[var(--bright)]">数珠つなぎの深さ（ホップ数）:</span>
                    <select
                      value={chainDepth}
                      onChange={e => setChainDepth(Number(e.target.value))}
                      className="w-full bg-[#0d1117] border border-[var(--border2)] rounded px-2 py-1.5 text-xs text-[var(--bright)]"
                    >
                      <option value={1}>1ホップ（直接の因果ペアのみ）</option>
                      <option value={2}>2ホップ（A ➔ B ➔ C の連鎖まで追跡）</option>
                      <option value={3}>3ホップ（A ➔ B ➔ C ➔ D の広範囲な波及）</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-[var(--bright)]">リンクの絞り込み検索:</span>
                    <input
                      type="text"
                      placeholder="原因・結果・理由で検索..."
                      value={causalLinkSearch}
                      onChange={e => setCausalLinkSearch(e.target.value)}
                      className="w-full bg-[#0d1117] border border-[var(--border2)] rounded px-2.5 py-1.5 text-xs text-[var(--bright)] placeholder-[var(--muted)]"
                    />
                  </label>
                </div>

                {/* Checklist of Links */}
                <div className="max-h-40 overflow-y-auto space-y-1 pr-1 border border-[var(--border2)] rounded-lg p-2 bg-[#0d1117]">
                  {links
                    .filter(l => {
                      if (!causalLinkSearch.trim()) return true;
                      const q = causalLinkSearch.trim().toLowerCase();
                      return l.source.toLowerCase().includes(q) || l.target.toLowerCase().includes(q) || (l.reason && l.reason.toLowerCase().includes(q));
                    })
                    .map(l => {
                      const id = l.id || `${l.source}__${l.target}`;
                      const isChecked = selectedCausalIds.has(id);
                      return (
                        <label key={id} className="flex items-center gap-2 p-1.5 hover:bg-[#161b22] rounded cursor-pointer text-xs">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={e => {
                              const next = new Set(selectedCausalIds);
                              if (e.target.checked) next.add(id);
                              else next.delete(id);
                              setSelectedCausalIds(next);
                            }}
                            className="accent-purple-500 w-3.5 h-3.5 cursor-pointer"
                          />
                          <span className="font-bold text-emerald-300">{l.source}</span>
                          <ArrowRight className="w-3 h-3 text-gray-400 shrink-0" />
                          <span className="font-bold text-blue-300">{l.target}</span>
                          {l.reason && <span className="text-[10px] text-gray-400 truncate ml-1">({l.reason})</span>}
                        </label>
                      );
                    })}
                </div>
              </div>

              {/* Network Stats Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="bg-[#161b22] rounded-lg p-2.5 border border-[var(--border2)]">
                  <div className="text-[10px] text-[var(--muted)]">総因果リンク数</div>
                  <div className="text-sm font-bold text-emerald-400">{links.length}件</div>
                </div>
                <div className="bg-[#161b22] rounded-lg p-2.5 border border-[var(--border2)]">
                  <div className="text-[10px] text-[var(--muted)]">ユニーク原因ノード</div>
                  <div className="text-sm font-bold text-blue-400">
                    {networkNodeStats.uniqueSourcesCount}語
                  </div>
                </div>
                <div className="bg-[#161b22] rounded-lg p-2.5 border border-[var(--border2)]">
                  <div className="text-[10px] text-[var(--muted)]">ユニーク結果ノード</div>
                  <div className="text-sm font-bold text-purple-400">
                    {networkNodeStats.uniqueTargetsCount}語
                  </div>
                </div>
                <div className="bg-[#161b22] rounded-lg p-2.5 border border-[var(--border2)]">
                  <div className="text-[10px] text-[var(--muted)]">カバーフォルダ数</div>
                  <div className="text-sm font-bold text-amber-400">{folderCoverageStats.covered} フォルダ</div>
                </div>
              </div>

              {/* Interactive Network Graph / Mermaid Viewer Switcher */}
              <div className="bg-[#0d1117] border border-[var(--border2)] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[var(--bright)] flex items-center gap-2">
                    <span>✦ インタラクティブ因果ネットワーク図</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                      {activeNetworkLinks.length}件対象
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex bg-[#161b22] p-0.5 rounded-lg border border-[var(--border2)] text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setNetworkViewMode("interactive")}
                        className={`px-2.5 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors ${
                          networkViewMode === "interactive"
                            ? "bg-emerald-600 text-white shadow-sm"
                            : "text-[var(--muted)] hover:text-white"
                        }`}
                      >
                        <Network className="w-3.5 h-3.5" />
                        <span>インタラクティブ図</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNetworkViewMode("mermaid")}
                        className={`px-2.5 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors ${
                          networkViewMode === "mermaid"
                            ? "bg-purple-600 text-white shadow-sm"
                            : "text-[var(--muted)] hover:text-white"
                        }`}
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>Mermaid図</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsCausalMapOpen(true)}
                      className="px-2.5 py-1 bg-[#21262d] hover:bg-[#30363d] text-emerald-300 text-[11px] font-bold rounded-md border border-emerald-500/30 flex items-center gap-1 cursor-pointer transition-colors"
                      title="全画面の俯瞰・探索マップへ切り替え"
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>全画面で開く</span>
                    </button>
                  </div>
                </div>
                {links.length === 0 ? (
                  <div className="text-xs text-[var(--muted)] py-12 text-center">
                    因果リンクが登録されていません。「外部AI連携」タブなどで因果関係を取り込んでください。
                  </div>
                ) : networkViewMode === "interactive" ? (
                  <InteractiveCausalNetwork
                    links={activeNetworkLinks}
                    notes={notes}
                    folderColumnSource={folderColumnSource}
                    initialFolderFilter={networkFolderFilter}
                    initialSearchQuery={networkSearchFilter}
                    initialFocusNodeLabel={networkFocusNodeLabel}
                    onInspectArticle={(link) => setSelectedArticleLink(link)}
                    heightClassName="h-[600px]"
                  />
                ) : (
                  <MermaidViewer code={causalMermaidCode} />
                )}
              </div>

              {/* Top Causal Hubs List */}
              <div className="space-y-2 pt-2">
                <div className="text-xs font-bold text-[var(--bright)]">🔗 主要な因果ハブ（影響力の大きい因子）</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {networkNodeStats.topSources.map(([term, count]) => (
                    <div key={term} className="bg-[#161b22] border border-[var(--border2)] rounded-lg p-2.5 flex items-center justify-between">
                      <span className="font-bold text-emerald-300 truncate">原因因子: {term}</span>
                      <span className="text-[10px] bg-emerald-950/50 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/30 shrink-0">
                        {count}件の後続に影響
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: All Weeks Timeline (週次推移一覧 - フォルダ別、デフォルトで畳み込み) */}
        {activeTab === "all-weeks" && (
          <div className="space-y-4">

            {/* 📊 フォルダ対応進捗（カバレッジ）ダッシュボード */}
            <div className="bg-gradient-to-r from-[#161b22] to-[#1c2333] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <FolderTree className="w-4 h-4 text-emerald-400" />
                    <span className="font-bold text-sm text-[var(--bright)]">因果リンク フォルダ対応進捗</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      folderCoverageStats.percentage === 100
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "bg-blue-500/20 text-blue-300 border border-blue-500/40"
                    }`}>
                      進捗率 {folderCoverageStats.percentage}%
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--muted)] mt-1">
                    全 {folderCoverageStats.total} フォルダ中、因果リンクが抽出・登録されているフォルダの割合です
                  </p>
                </div>

                {/* 進捗数値バッジ */}
                <div className="flex items-center gap-2 text-xs flex-wrap">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    <span>対応済み {folderCoverageStats.covered}</span>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-950/60 text-amber-300 border border-amber-500/40 font-bold flex items-center gap-1.5">
                    <span>⏳</span>
                    <span>未対応 {folderCoverageStats.uncovered}</span>
                  </span>
                  <span className="text-[11px] text-gray-400">
                    / 全 {folderCoverageStats.total} フォルダ
                  </span>
                </div>
              </div>

              {/* プログレスバー */}
              <div className="w-full bg-[#0d1117] h-2.5 rounded-full overflow-hidden border border-[var(--border2)]">
                <div
                  className="bg-gradient-to-r from-blue-500 to-emerald-500 h-full transition-all duration-500 ease-out rounded-full"
                  style={{ width: `${folderCoverageStats.percentage}%` }}
                />
              </div>

              {/* フィルター切り替え & クイックステータスピル */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border2)]/60">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-[var(--muted)] flex items-center gap-1 mr-1">
                    <Filter className="w-3 h-3" />
                    <span>表示絞り込み:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFolderFilterMode("all")}
                    className={`px-2.5 py-1 rounded text-xs font-bold transition-all cursor-pointer ${
                      folderFilterMode === "all"
                        ? "bg-blue-600 text-white shadow-sm"
                        : "bg-[#21262d] text-gray-400 hover:text-white"
                    }`}
                  >
                    すべて ({folderCoverageStats.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFolderFilterMode("covered")}
                    className={`px-2.5 py-1 rounded text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      folderFilterMode === "covered"
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "bg-[#21262d] text-emerald-400/80 hover:text-emerald-300"
                    }`}
                  >
                    <Check className="w-3 h-3" />
                    <span>対応済み ({folderCoverageStats.covered})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFolderFilterMode("uncovered")}
                    className={`px-2.5 py-1 rounded text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      folderFilterMode === "uncovered"
                        ? "bg-amber-600 text-white shadow-sm"
                        : "bg-[#21262d] text-amber-400/80 hover:text-amber-300"
                    }`}
                  >
                    <span>⏳</span>
                    <span>未対応 ({folderCoverageStats.uncovered})</span>
                  </button>
                </div>

                {folderCoverageStats.uncovered > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const firstUncovered = allFolderStatusList.find(f => !f.isCovered);
                      if (firstUncovered) {
                        handleSelectFolderForExternalPrompt(firstUncovered.folder);
                      } else {
                        setActiveTab("external");
                      }
                    }}
                    className="px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                  >
                    <span>⚡ 未対応フォルダを抽出する</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* フォルダ基準切り替え & 一括展開/畳み込みバー */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* 2パターンのフォルダ基準切り替え */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[var(--bright)] flex items-center gap-1.5">
                    <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>📁 フォルダ基準 (2パターン):</span>
                  </span>
                  <div className="flex bg-[#0d1117] p-0.5 rounded-lg border border-[var(--border2)] text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => handleFolderColumnChange("D")}
                      className={`px-3 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                        folderColumnSource === "D"
                          ? "bg-blue-600 text-white shadow-sm font-bold"
                          : "text-gray-400 hover:text-gray-200 hover:bg-[#161b22]"
                      }`}
                      title="スプレッドシートのD列（カテゴリ・タグ）を元にフォルダ分類します"
                    >
                      {folderColumnSource === "D" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>}
                      <span>D列 (カテゴリ・タグ)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFolderColumnChange("N")}
                      className={`px-3 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                        folderColumnSource === "N"
                          ? "bg-blue-600 text-white shadow-sm font-bold"
                          : "text-gray-400 hover:text-gray-200 hover:bg-[#161b22]"
                      }`}
                      title="スプレッドシートのN列（14列目: 更新日・ロット・情報）を元にフォルダ分類します"
                    >
                      {folderColumnSource === "N" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>}
                      <span>N列 (14列目)</span>
                    </button>
                  </div>
                </div>

                {/* 一括折りたたみ / 展開 ボタン & 並び順選択 */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] text-[var(--muted)]">
                    {folderTimelineGroups.length} フォルダ / {links.length} 件
                  </span>
                  <select
                    value={folderSortOrder}
                    onChange={(e) => setFolderSortOrder(e.target.value as any)}
                    className="bg-[#161b22] border border-[var(--border2)] rounded text-xs text-gray-200 py-1 px-2 outline-none cursor-pointer"
                    title="フォルダの並び順を変更"
                  >
                    <option value="links-desc">📊 リンク数が多い順</option>
                    <option value="name-asc">あ フォルダ名 昇順 (あいうえお/ABC)</option>
                    <option value="name-desc">ん フォルダ名 降順</option>
                    <option value="notes-desc">📝 ノート数が多い順</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setNetworkFolderFilter("すべて");
                      setNetworkSearchFilter(searchQuery);
                      setNetworkViewMode("interactive");
                      setActiveTab("network");
                    }}
                    className="px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 rounded text-xs font-bold transition cursor-pointer flex items-center gap-1"
                    title="インタラクティブ因果ネットワーク図へ切り替え"
                  >
                    <Network className="w-3.5 h-3.5" />
                    <span>ネットワーク図へ切替</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCollapseAllFolders}
                    className="px-2.5 py-1 bg-[#21262d] hover:bg-[#30363d] text-[var(--muted)] hover:text-white rounded text-xs transition cursor-pointer"
                  >
                    すべて畳む
                  </button>
                  <button
                    type="button"
                    onClick={handleExpandAllFolders}
                    className="px-2.5 py-1 bg-[#21262d] hover:bg-[#30363d] text-[var(--muted)] hover:text-white rounded text-xs transition cursor-pointer"
                  >
                    すべて展開
                  </button>
                </div>
              </div>
            </div>

            {/* Empty state when filtering covered folders */}
            {folderFilterMode !== "uncovered" && folderTimelineGroups.length === 0 && (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center space-y-3">
                <p className="text-gray-400 text-xs">
                  {searchQuery
                    ? `検索ワード「${searchQuery}」に一致する因果リンク（対応済みフォルダ）がありません。`
                    : "対応済みの因果リンクがありません。"}
                </p>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-bold cursor-pointer transition"
                  >
                    検索をリセット
                  </button>
                )}
              </div>
            )}

            {/* フォルダ別リスト（対応済みフォルダの週次推移） */}
            {folderFilterMode !== "uncovered" && folderTimelineGroups.length > 0 && (
              <div className="space-y-4">
                {folderTimelineGroups.map(fg => {
                  const isCollapsed = collapsedFolderMap[`folder-${fg.folder}`] ?? true;

                  return (
                    <div
                      key={fg.folder}
                      className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-3 transition-colors"
                    >
                      {/* フォルダヘッダー（クリックで畳み込み/展開） */}
                      <div
                        onClick={() => toggleFolderCollapse(`folder-${fg.folder}`)}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 cursor-pointer select-none group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                          {isCollapsed ? (
                            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-amber-400 transition-colors shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                          <span className="font-bold text-sm text-amber-300 flex items-center gap-2 truncate">
                            <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>{fg.folder}</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1 shrink-0">
                            <Check className="w-3 h-3" />
                            <span>対応済み</span>
                          </span>
                          <span className="text-[10px] text-gray-500 font-mono shrink-0">
                            ({folderColumnSource === "N" ? "N列基準" : "D列基準"})
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setNetworkFolderFilter(fg.folder);
                              setNetworkSearchFilter("");
                              setNetworkViewMode("interactive");
                              setActiveTab("network");
                            }}
                            className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                            title={`「${fg.folder}」のインタラクティブ因果ネットワーク図へ切り替え`}
                          >
                            <Network className="w-3 h-3" />
                            <span>ネットワーク図</span>
                          </button>
                          {fg.totalNew > 0 && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                              新規 {fg.totalNew}件
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-[#30363d] text-gray-200 font-bold text-[10px]">
                            因果リンク {fg.totalLinks}件
                          </span>
                          {fg.noteCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-blue-950/40 text-blue-300 border border-blue-500/30 font-bold text-[10px]">
                              ノート {fg.noteCount}件
                            </span>
                          )}
                          <span className="text-[11px] text-[var(--muted)] group-hover:text-white transition-colors">
                            {isCollapsed ? "開く ▼" : "畳む ▲"}
                          </span>
                        </div>
                      </div>

                      {/* 週ごとの推移 (展開時のみ表示) */}
                      {!isCollapsed && (
                        <div className="space-y-3 pt-1">
                          {fg.weeks.map(w => (
                            <div
                              key={w.periodKey}
                              className="bg-[#12161c] border border-[var(--border2)] rounded-lg p-3 sm:p-3.5 space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 border-b border-[var(--border2)]/60 pb-2">
                                <div className="flex items-center gap-2">
                                  <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                  <span className="font-bold text-xs text-white">{w.weekLabel}</span>
                                  <span className="text-[11px] text-gray-400 font-mono">({w.periodKey})</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {w.newLinks.length > 0 && (
                                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-500/30 font-semibold">
                                      新規 {w.newLinks.length}件
                                    </span>
                                  )}
                                  <span className="text-[10px] text-gray-400">
                                    計 {w.links.length}件
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-2">
                                {w.links.map(link => {
                                  const isInferenceOpen = activeInferenceLinkId === link.id;
                                  const hasInference = Boolean(link.detailedInference && link.detailedInference.trim());
                                  const isSaving = Boolean(isSavingInferenceMap[link.id]);
                                  const isCopied = copiedPromptLinkId === link.id;

                                  return (
                                    <div
                                      key={link.id}
                                      className="bg-[#0d1117] rounded-lg border border-[var(--border2)] hover:border-gray-600 transition-colors overflow-hidden"
                                    >
                                      {/* リンク基本情報 & アクションバー */}
                                      <div className="p-3 space-y-2">
                                        {/* 1. 原因 ➔ 結果（因果の2つ）& 理由 を横スクロールして見切れずに読めるエリア */}
                                        <div
                                          className="overflow-x-auto pb-1 max-w-full"
                                          style={{ scrollbarWidth: "thin" }}
                                          title="横スクロールで全文を確認できます"
                                        >
                                          <div className="flex items-center gap-2 min-w-max">
                                            {link.isNew && (
                                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 font-bold text-[9px] shrink-0 border border-emerald-500/30">
                                                NEW
                                              </span>
                                            )}

                                            {/* 原因 (Source) */}
                                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-950/60 border border-blue-500/50 text-blue-200 text-xs font-bold shrink-0 shadow-xs">
                                              <span className="text-[9px] text-blue-400 font-mono uppercase bg-blue-900/60 px-1 py-0.2 rounded border border-blue-500/30">
                                                原因
                                              </span>
                                              <span>{link.source}</span>
                                            </div>

                                            <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />

                                            {/* 結果 (Target) */}
                                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 text-xs font-bold shrink-0 shadow-xs">
                                              <span className="text-[9px] text-emerald-400 font-mono uppercase bg-emerald-900/60 px-1 py-0.2 rounded border border-emerald-500/30">
                                                結果
                                              </span>
                                              <span>{link.target}</span>
                                            </div>

                                            {/* 因果の理由 (Reason) */}
                                            {link.reason && (
                                              <div className="text-xs text-gray-300 bg-[#161b22] px-2.5 py-1 rounded-md border border-gray-700/60 shrink-0 flex items-center gap-1.5">
                                                <span className="text-[10px] text-gray-400 font-semibold">理由:</span>
                                                <span>{link.reason}</span>
                                              </div>
                                            )}

                                            {hasInference && (
                                              <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-bold text-[10px] shrink-0 flex items-center gap-1">
                                                <span>💡</span>
                                                <span>推論解説あり</span>
                                              </span>
                                            )}
                                          </div>
                                        </div>

                                        {/* 2. 記事特定ボタン & アクションバー */}
                                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border2)]/50 text-xs">
                                          {/* ユーザー要望: リンクごとに何の記事なのか知りたいので、ボタンがほしい */}
                                          <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <button
                                              type="button"
                                              onClick={() => setSelectedArticleLink(link)}
                                              className="px-2.5 py-1 rounded-md bg-[#161b22] hover:bg-[#21262d] text-blue-300 hover:text-blue-200 border border-blue-500/40 hover:border-blue-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all max-w-full sm:max-w-md group shadow-xs"
                                              title="この記事のタイトル・本文・要約・元URLをポップアップで確認"
                                            >
                                              <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0 group-hover:scale-110 transition-transform" />
                                              <span className="text-[11px] text-blue-300 font-bold shrink-0">📄 記事を確認:</span>
                                              <span className="truncate text-[11px] text-gray-200 group-hover:text-white underline decoration-blue-400/40 underline-offset-2">
                                                {link.articleTitle || findArticleForLink(link)?.title || "元記事詳細を見る"}
                                              </span>
                                            </button>

                                            {findArticleForLink(link)?.dateStr && (
                                              <span className="text-[10px] text-gray-500 hidden sm:inline shrink-0">
                                                ({findArticleForLink(link)?.dateStr})
                                              </span>
                                            )}
                                          </div>

                                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                                            {/* 因果推論の論理解明トグルボタン */}
                                            <button
                                              type="button"
                                              onClick={() => setActiveInferenceLinkId(prev => prev === link.id ? null : link.id)}
                                              className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                                                isInferenceOpen
                                                  ? "bg-purple-600 text-white shadow-sm"
                                                  : hasInference
                                                  ? "bg-purple-950/40 text-purple-300 border border-purple-500/40 hover:bg-purple-900/50"
                                                  : "bg-[#21262d] text-gray-300 hover:text-white border border-[var(--border2)]"
                                              }`}
                                              title="なぜこの因果リンクに至るのか、推論の論理ステップ・図解プロンプトを出力し、回答をスプレッドシートに保存します"
                                            >
                                              <Sparkles className="w-3 h-3 text-purple-400" />
                                              <span>{isInferenceOpen ? "推論を閉じる" : hasInference ? "💡 推論を確認・更新" : "💡 推論を解明"}</span>
                                            </button>

                                            <button
                                              type="button"
                                              onClick={() => handleDeleteLink(link.id)}
                                              className="text-[var(--muted)] hover:text-red-400 p-1 rounded hover:bg-red-950/30 cursor-pointer transition-colors"
                                              title="この因果リンクを削除"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      {/* 因果推論ドロワー（プロンプト出力・回答取り込み・スプレッドシート保管） */}
                                      {isInferenceOpen && (
                                        <div className="p-3.5 bg-[#12161f] border-t border-purple-500/30 space-y-3">
                                          <div className="flex items-center justify-between border-b border-[var(--border2)] pb-2">
                                            <div className="flex items-center gap-2">
                                              <span className="px-2 py-0.5 bg-purple-500/20 text-purple-300 text-[10px] font-bold rounded border border-purple-500/30">
                                                💡 なぜこの因果関係が想定されるのか？
                                              </span>
                                              <span className="text-xs font-bold text-[var(--bright)]">
                                                {link.source} ➔ {link.target} の推論プロセスの解明
                                              </span>
                                            </div>
                                            {link.updatedAt && (
                                              <span className="text-[10px] text-[var(--muted)]">
                                                更新: {new Date(link.updatedAt).toLocaleDateString()}
                                              </span>
                                            )}
                                          </div>

                                          {/* 保存済みの因果推論・図解解説がある場合 */}
                                          {hasInference && (
                                            <div className="space-y-1.5">
                                              <div className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                                                <Check className="w-3.5 h-3.5" />
                                                <span>保存済みの因果推論解説・図解:</span>
                                              </div>
                                              <div className="p-3 bg-[#0d1117] border border-[var(--border2)] rounded text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto font-sans">
                                                {link.detailedInference}
                                              </div>
                                            </div>
                                          )}

                                          {/* 3ステップ解明フロー */}
                                          <div className="space-y-3 pt-1">
                                            {/* STEP 1: プロンプト出力 */}
                                            <div className="p-2.5 bg-[#161b22] border border-[var(--border2)] rounded-lg space-y-1.5">
                                              <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="text-xs text-[var(--bright)] font-semibold flex items-center gap-1.5">
                                                  <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] flex items-center justify-center font-bold">1</span>
                                                  <span>外部AI向け推論解説プロンプトを出力</span>
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={() => handleCopyInferencePrompt(link)}
                                                  className="px-3 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs rounded-md shadow flex items-center gap-1.5 cursor-pointer transition-all"
                                                >
                                                  {isCopied ? (
                                                    <>
                                                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                                                      <span>コピー完了！</span>
                                                    </>
                                                  ) : (
                                                    <>
                                                      <Copy className="w-3.5 h-3.5" />
                                                      <span>📋 プロンプトをコピー</span>
                                                    </>
                                                  )}
                                                </button>
                                              </div>
                                              <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                                                外部AI（Gemini/ChatGPT/Claude等）に「1. 核心ロジック」「2. ステップ別因果チェーン図解」「3. 前提条件・媒介変数」を視覚的に分かりやすく出力させるプロンプトです。長文にならず直感的に理解できる形式を指定しています。
                                              </p>
                                            </div>

                                            {/* STEP 2: 回答取り込みフィールド */}
                                            <div className="p-2.5 bg-[#161b22] border border-[var(--border2)] rounded-lg space-y-1.5">
                                              <div className="text-xs text-[var(--bright)] font-semibold flex items-center gap-1.5">
                                                <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center font-bold">2</span>
                                                <span>AIの回答を取り込む</span>
                                              </div>
                                              <textarea
                                                rows={5}
                                                value={pastedInferenceMap[link.id] !== undefined ? pastedInferenceMap[link.id] : (link.detailedInference || "")}
                                                onChange={e => setPastedInferenceMap(prev => ({ ...prev, [link.id]: e.target.value }))}
                                                placeholder="外部AIが生成した因果推論の論理ステップ・図解（テキスト）をここに貼り付けてください..."
                                                className="w-full bg-[#0d1117] border border-[var(--border2)] rounded-lg p-2.5 text-xs text-[var(--bright)] placeholder:text-gray-500 focus:outline-none focus:border-purple-500 leading-relaxed font-sans"
                                              />
                                            </div>

                                            {/* STEP 3: スプレッドシートへ保管 */}
                                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border2)]">
                                              <span className="text-[11px] text-[var(--muted)] flex items-center gap-1">
                                                <span>📊</span>
                                                <span>Googleスプレッドシートの <b>CausalLinks</b> シートに保管されます</span>
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() => handleSaveInferenceToSpreadsheet(link)}
                                                disabled={isSaving}
                                                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs rounded-md shadow flex items-center gap-1.5 cursor-pointer transition-all"
                                              >
                                                {isSaving ? (
                                                  <>
                                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                    <span>スプレッドシートに保存中...</span>
                                                  </>
                                                ) : (
                                                  <>
                                                    <Download className="w-3.5 h-3.5" />
                                                    <span>💾 スプレッドシートに保存・更新</span>
                                                  </>
                                                )}
                                              </button>
                                            </div>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* ⏳ 未対応フォルダ（因果リンク未登録）セクション（「未対応」フィルター選択時のみ表示） */}
            {folderFilterMode === "uncovered" && unhandledFoldersList.length > 0 && (
              <div className="bg-[var(--surface)] border border-amber-500/40 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-amber-300 flex items-center gap-1.5">
                      <span>⏳</span>
                      <span>未対応フォルダ ({unhandledFoldersList.length}件)</span>
                    </span>
                    <span className="text-xs text-[var(--muted)] hidden sm:inline">
                      ノートは存在しますが、因果リンクがまだ抽出・登録されていないフォルダです
                    </span>
                  </div>
                  <span className="text-[11px] text-amber-400 font-medium">
                    「抽出する」を押すと外部AI連携タブで即座にプロンプトを生成します
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {unhandledFoldersList.map(item => {
                    const previewNotes = getFolderRecentNotes(item.folder, 2);
                    return (
                      <div
                        key={item.folder}
                        className="bg-[#0d1117] border border-[var(--border2)] rounded-lg p-3.5 flex flex-col justify-between gap-3 hover:border-amber-500/50 transition-colors"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 font-bold text-sm text-[var(--bright)] truncate">
                              <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                              <span className="truncate">{item.folder}</span>
                            </div>
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold shrink-0 flex items-center gap-1">
                              <span>⏳</span>
                              <span>未対応</span>
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                            <span>所属ノート: <b className="text-gray-200">{item.notesCount}件</b></span>
                            <span>・</span>
                            <span>因果リンク: <b className="text-amber-400 font-mono">0件</b></span>
                          </div>
                          {previewNotes.length > 0 && (
                            <div className="text-[11px] text-gray-400 bg-[#161b22] p-2 rounded border border-[var(--border2)] space-y-1">
                              <span className="text-[10px] text-[var(--muted)] block font-semibold">主要ノート:</span>
                              {previewNotes.map((pn, idx) => (
                                <div key={pn.id || idx} className="truncate text-gray-300">
                                  • {pn.title || "（無題）"}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-[var(--border2)]/60 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleSelectFolderForExternalPrompt(item.folder)}
                            className="px-3.5 py-1.5 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white font-bold text-xs rounded-md shadow flex items-center gap-1.5 cursor-pointer transition-all"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>外部AIで因果リンクを抽出する</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 未対応フィルター選択時に未対応が0件の場合 */}
            {folderFilterMode === "uncovered" && unhandledFoldersList.length === 0 && (
              <div className="bg-[var(--surface)] border border-emerald-500/30 rounded-xl p-8 text-center space-y-2">
                <span className="text-3xl">🎉</span>
                <h4 className="text-sm font-bold text-emerald-300">すべてのフォルダが対応済みです！</h4>
                <p className="text-xs text-[var(--muted)]">
                  未対応のフォルダはありません。全 {folderCoverageStats.total} フォルダに因果リンクが登録されています。
                </p>
              </div>
            )}
          </div>
        )}

        {/* Tab 5: Lag correlation */}
        {activeTab === "lag" && (
          <CausalLagPanel
            links={links}
            notes={notes}
            apiPost={apiPost}
            onToast={onToast}
            onUpdateLink={(updatedLink) => {
              setLinks(prev => prev.map(l => l.id === updatedLink.id ? updatedLink : l));
            }}
            onOpenNetworkForTerm={(term) => {
              setNetworkFolderFilter("すべて");
              setNetworkSearchFilter(term);
              setNetworkViewMode("interactive");
              setActiveTab("network");
            }}
          />
        )}

        {/* Tab 4: External AI */}
        {activeTab === "external" && (
          <div className="space-y-6 max-w-4xl mx-auto">

            {/* Bulk Save / Sync to Spreadsheet */}
            <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 flex items-center justify-between gap-4">
              <div>
                <h4 className="text-xs font-bold text-emerald-300">スプレッドシートへの一括保存・同期</h4>
                <p className="text-[11px] text-[var(--subtle)] mt-0.5">
                  すでに取り込んでいるすべての因果リンク（全 {links.length}件）をGoogleスプレッドシートへ一括で保存します。
                </p>
              </div>
              <button
                type="button"
                onClick={handleSyncAllLinksToSs}
                disabled={isSyncingWithSs}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 transition-all disabled:opacity-50 shadow-md"
              >
                <span>{isSyncingWithSs ? "保存中..." : `💾 すべての因果リンク(${links.length}件)を保存`}</span>
              </button>
            </div>

            {/* Step 1 */}
            <div ref={step1Ref} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px]">STEP 1</span>
                <h3 className="text-sm font-bold text-[var(--bright)]">外部AI向けプロンプトを作る</h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[var(--border2)]">
                <span className="text-xs font-semibold text-[var(--bright)]">📁 フォルダ基準:</span>
                <button
                  type="button"
                  onClick={() => { setFolderColumnSource("D"); setSelectedFolder("all"); try { localStorage.setItem("cn_folder_column_source", "D"); } catch {} }}
                  className={`px-2.5 py-1 rounded text-xs font-bold transition-colors cursor-pointer ${folderColumnSource === "D" ? "bg-blue-600 text-white" : "bg-[#161b22] text-[var(--muted)] border border-[var(--border2)]"}`}
                >
                  D列（カテゴリ・タグ）
                </button>
                <button
                  type="button"
                  onClick={() => { setFolderColumnSource("N"); setSelectedFolder("all"); try { localStorage.setItem("cn_folder_column_source", "N"); } catch {} }}
                  className={`px-2.5 py-1 rounded text-xs font-bold transition-colors cursor-pointer ${folderColumnSource === "N" ? "bg-blue-600 text-white" : "bg-[#161b22] text-[var(--muted)] border border-[var(--border2)]"}`}
                >
                  N列（14列目）
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--bright)] truncate">
                      フォルダ選択 ({folderColumnSource === "N" ? "N列" : "D列"})
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <ArrowUpDown className="w-3 h-3 text-amber-400" />
                      <select
                        value={externalFolderSortOrder}
                        onChange={e => handleExternalFolderSortChange(e.target.value as any)}
                        className="bg-[#12161c] border border-[var(--border2)] text-[10px] text-amber-300 rounded px-1.5 py-0.5 cursor-pointer font-medium focus:outline-none"
                        title="フォルダ一覧の並び順（デフォルト: 降順）"
                      >
                        <option value="name-desc">▼ 降順 (新しい順)</option>
                        <option value="name-asc">▲ 昇順 (古い順)</option>
                        <option value="uncovered-first">⚡ 未対応優先</option>
                        <option value="links-desc">📊 リンク数順</option>
                      </select>
                    </div>
                  </div>
                  <select
                    value={selectedFolder}
                    onChange={e => setSelectedFolder(e.target.value)}
                    className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-2 py-1.5 text-[var(--bright)] text-xs"
                  >
                    <option value="all">すべて（全フォルダ）</option>
                    {sortedExternalFolderList.map(st => (
                      <option key={st.folder} value={st.folder}>
                        {st.isCovered ? `[✅ 対応済: ${st.linksCount}件]` : `[⏳ 未対応: 0件]`} {st.folder} (ノート{st.notesCount}件)
                      </option>
                    ))}
                  </select>
                  {folderCoverageStats.uncovered > 0 && (
                    <div className="text-[10px] text-amber-400 flex items-center justify-between pt-0.5">
                      <span>未対応: {folderCoverageStats.uncovered}件</span>
                      <span className="text-[10px] text-[var(--muted)]">
                        {externalFolderSortOrder === "name-desc" ? "（降順で表示中）" : externalFolderSortOrder === "name-asc" ? "（昇順で表示中）" : externalFolderSortOrder === "uncovered-first" ? "（未対応優先）" : "（リンク数順）"}
                      </span>
                    </div>
                  )}
                </div>
                <label className="space-y-1">
                  <span className="block font-semibold text-[var(--bright)]">対象ノート数（新しい順）</span>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={promptCount}
                    onChange={e => {
                      const v = parseInt(e.target.value, 10);
                      setPromptCount(isNaN(v) ? 1 : Math.max(1, Math.min(500, v)));
                    }}
                    className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-2 py-1.5 text-[var(--bright)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block font-semibold text-[var(--bright)]">1件あたり本文の最大文字数</span>
                  <select
                    value={promptMaxChars}
                    onChange={e => setPromptMaxChars(Number(e.target.value))}
                    className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-2 py-1.5 text-[var(--bright)]"
                  >
                    {[300, 500, 800, 1200, 2000].map(n => <option key={n} value={n}>{n}字</option>)}
                  </select>
                </label>
                <label className="flex items-end gap-2 pb-1.5 cursor-pointer">
                  <input type="checkbox" checked={includeTerms} onChange={e => setIncludeTerms(e.target.checked)} />
                  <span className="text-[var(--bright)] font-semibold">既存用語を渡して表記を統一</span>
                </label>
              </div>

              {/* 未対応フォルダのワンタップクイック選択 */}
              {folderCoverageStats.uncovered > 0 && (
                <div className="p-3 bg-[#12161c] border border-amber-500/30 rounded-lg space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                      <span>⚡ 未対応フォルダを一発選択:</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-mono">
                        残り {folderCoverageStats.uncovered} フォルダ
                      </span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-300 font-sans border border-amber-500/30">
                        {externalFolderSortOrder === "name-desc" ? "▼ 降順" : externalFolderSortOrder === "name-asc" ? "▲ 昇順" : externalFolderSortOrder === "uncovered-first" ? "⚡ 未対応順" : "📊 リンク順"}
                      </span>
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      {externalFolderSortOrder === "name-desc" ? "降順（新しい順）で並んでいます" : "タップすると対象フォルダが自動選択されます"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-1">
                    {sortedExternalFolderList
                      .filter(st => !st.isCovered)
                      .map(st => (
                        <button
                          key={st.folder}
                          type="button"
                          onClick={() => setSelectedFolder(st.folder)}
                          className={`px-2.5 py-1 rounded text-xs transition cursor-pointer flex items-center gap-1.5 border ${
                            selectedFolder === st.folder
                              ? "bg-amber-600 text-white border-amber-400 font-bold shadow-sm"
                              : "bg-[#1c2128] text-amber-300 border-amber-500/40 hover:bg-amber-500/20"
                          }`}
                        >
                          <span>⏳ {st.folder}</span>
                          <span className="text-[10px] opacity-80 font-mono">({st.notesCount}件)</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* 選択中フォルダの対応状況案内 */}
              {selectedFolder !== "all" && (
                <div className="p-3 rounded-lg border border-[var(--border2)] text-xs">
                  {(() => {
                    const st = allFolderStatusList.find(f => f.folder === selectedFolder);
                    if (!st || !st.isCovered) {
                      return (
                        <div className="flex items-start sm:items-center gap-2 text-amber-300 bg-amber-950/20 border border-amber-500/40 p-2.5 rounded-md">
                          <span className="text-base shrink-0">⏳</span>
                          <div className="min-w-0">
                            <span className="font-bold">「{selectedFolder}」は因果リンク未登録（未対応）です。</span>
                            <span className="text-[11px] text-amber-200/80 block sm:inline sm:ml-1">
                              下のプロンプトを外部AIに貼り付けて因果リンクを生成し、STEP 2で取り込んでください。
                            </span>
                          </div>
                        </div>
                      );
                    } else {
                      return (
                        <div className="flex items-start sm:items-center gap-2 text-emerald-300 bg-emerald-950/20 border border-emerald-500/40 p-2.5 rounded-md">
                          <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                          <div className="min-w-0">
                            <span className="font-bold">「{selectedFolder}」はすでに対応済みです</span>
                            <span className="text-[11px] text-emerald-200/80 block sm:inline sm:ml-1">
                              （登録済み因果リンク: <b>{st.linksCount}件</b> / 所属ノート: <b>{st.notesCount}件</b>）。追加で抽出するか、「📅 週次推移一覧」タブでタイムラインをご確認ください。
                            </span>
                          </div>
                        </div>
                      );
                    }
                  })()}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
                <span>対象 {selectedNotes.length} 件</span>
                <span>・</span>
                <span>{externalPrompt.length.toLocaleString()} 文字</span>
                {externalPrompt.length > 30000 && (
                  <span className="text-amber-400 font-bold">長すぎる場合は件数か文字数を減らしてください</span>
                )}
                {selectedNotes.length === 0 && <span className="text-red-400 font-bold">本文のあるノートがありません</span>}
              </div>

              <textarea
                readOnly
                value={externalPrompt}
                onFocus={e => e.currentTarget.select()}
                className="w-full h-48 bg-[#0d1117] border border-[var(--border2)] rounded-lg p-3 text-[11px] font-mono text-[var(--bright)] leading-relaxed resize-y"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleCopyPrompt}
                  disabled={selectedNotes.length === 0}
                  className="px-3.5 py-1.5 bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50 text-white font-bold text-xs rounded-md transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> プロンプトをコピー
                </button>
                <button
                  onClick={handleDownloadPrompt}
                  disabled={selectedNotes.length === 0}
                  className="px-3 py-1.5 bg-[#21262d] hover:bg-[#30363d] disabled:opacity-50 text-[var(--bright)] font-semibold text-xs rounded-md border border-[var(--border2)] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-blue-400" /> .txt で保存
                </button>

                {copyMsg && <span className="text-xs text-emerald-400 font-bold flex items-center gap-1"><Check className="w-3.5 h-3.5" />{copyMsg}</span>}
              </div>
              <p className="text-[11px] text-[var(--muted)]">
                コピーしたら ChatGPT / Gemini / Claude など外部AIに貼り付けて実行し、返ってきたJSONをSTEP 2に貼り付けてください。
              </p>
            </div>

            {/* Step 2 */}
            <div ref={step2Ref} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px]">STEP 2</span>
                <h3 className="text-sm font-bold text-[var(--bright)]">外部AIの結果を貼り付けて取り込む</h3>
              </div>

              <textarea
                ref={pasteRef}
                value={pasteText}
                onChange={e => setPasteText(e.target.value)}
                placeholder={'外部AIの出力をそのまま貼り付け（```json で囲まれていても、前後に説明文があっても可）\n[ { "source": "...", "target": "...", "reason": "...", "noteId": "..." } ]'}
                className="w-full h-40 bg-[#0d1117] border border-[var(--border2)] rounded-lg p-3 text-[11px] font-mono text-[var(--bright)] leading-relaxed resize-y placeholder-[var(--muted)]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handlePasteFromClipboard}
                  className="px-3 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-[var(--bright)] font-semibold text-xs rounded-md border border-[var(--border2)] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-blue-400" /> クリップボードから貼り付け
                </button>
                <button
                  onClick={() => handleParsePaste()}
                  disabled={!pasteText.trim()}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs rounded-md transition-colors cursor-pointer"
                >
                  解析してプレビュー
                </button>
                {(pasteText || parsed) && (
                  <button
                    onClick={() => { setPasteText(""); setParsed(null); setExcluded(new Set()); }}
                    className="px-3 py-1.5 text-[var(--muted)] hover:text-white text-xs cursor-pointer"
                  >
                    クリア
                  </button>
                )}
              </div>

              {parsed?.fatal && (
                <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/40 text-red-300 text-xs">{parsed.fatal}</div>
              )}

              {parsed && !parsed.fatal && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                    <span className="text-[var(--bright)] font-bold">
                      有効 {parsed.edges.length}件
                      {parsed.issues.length > 0 && <span className="text-amber-400"> / 不正 {parsed.issues.length}件</span>}
                      {parsed.duplicatesInPaste > 0 && <span className="text-[var(--muted)]"> / 貼付内重複 {parsed.duplicatesInPaste}件</span>}
                    </span>
                    <label className="flex items-center gap-2 text-[var(--bright)]">
                      <span className="font-semibold">取り込む週:</span>
                      <select
                        value={weekMode}
                        onChange={e => setWeekMode(e.target.value as WeekMode)}
                        className="bg-[#161b22] border border-[var(--border2)] rounded px-2 py-1 text-[var(--bright)]"
                      >
                        <option value="article">記事の日付の週</option>
                        <option value="now">今週</option>
                      </select>
                    </label>
                  </div>

                  {parsed.issues.length > 0 && (
                    <ul className="p-3 rounded-lg bg-amber-950/30 border border-amber-500/30 text-[11px] text-amber-300 space-y-0.5">
                      {parsed.issues.slice(0, 8).map((iss, k) => (
                        <li key={k}>#{iss.index + 1}: {iss.message}（スキップ）</li>
                      ))}
                      {parsed.issues.length > 8 && <li>…ほか {parsed.issues.length - 8}件</li>}
                    </ul>
                  )}

                  <div className="space-y-2">
                    {previewRows.map(row => {
                      const off = excluded.has(row.i) || row.status === "dup";
                      return (
                        <div
                          key={row.i}
                          className={`p-3 bg-[#161b22] rounded-lg border border-[var(--border2)] space-y-1.5 ${off ? "opacity-40" : ""}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="overflow-x-auto pb-0.5 max-w-full" style={{ scrollbarWidth: "thin" }}>
                              <div className="flex items-center gap-2 min-w-max">
                                {row.status === "new" && <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 font-bold text-[9px] shrink-0 border border-emerald-500/30">新規エッジ</span>}
                                {row.status === "known" && <span className="px-1.5 py-0.5 rounded bg-blue-500/25 text-blue-300 font-bold text-[9px] shrink-0 border border-blue-500/30">既存エッジ</span>}
                                {row.status === "dup" && <span className="px-1.5 py-0.5 rounded bg-[#30363d] text-[var(--muted)] font-bold text-[9px] shrink-0">取込済み</span>}
                                <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-blue-950/60 border border-blue-500/40 text-blue-200 text-xs font-bold shrink-0">
                                  <span className="text-[9px] text-blue-400 font-mono">原因</span>
                                  <span>{row.edge.source}</span>
                                </div>
                                <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs font-bold shrink-0">
                                  <span className="text-[9px] text-emerald-400 font-mono">結果</span>
                                  <span>{row.edge.target}</span>
                                </div>
                              </div>
                            </div>
                            {row.status !== "dup" && (
                              <label className="flex items-center gap-1 text-[10px] text-[var(--muted)] shrink-0 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!excluded.has(row.i)}
                                  onChange={() =>
                                    setExcluded(prev => {
                                      const next = new Set(prev);
                                      if (next.has(row.i)) next.delete(row.i);
                                      else next.add(row.i);
                                      return next;
                                    })
                                  }
                                />
                                取込
                              </label>
                            )}
                          </div>
                          {row.edge.reason && <p className="text-[11px] text-[var(--text)] leading-relaxed">{row.edge.reason}</p>}
                          <div className="text-[10px] text-[var(--muted)] flex items-center justify-between gap-2 flex-wrap pt-0.5 border-t border-[var(--border2)]/40">
                            <div className="flex items-center gap-3">
                              <span>週: {row.p.weekLabel} ({row.p.periodKey})</span>
                              <span className={row.p.note ? "" : "text-amber-400"}>
                                参照: {row.p.note ? String((row.p.note as any).title || row.p.note.id) : `ノート未特定${row.edge.articleTitle ? `（${row.edge.articleTitle}）` : ""}`}
                              </span>
                            </div>
                            {row.p.note && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedArticleLink({
                                    id: `preview-${row.i}`,
                                    source: row.edge.source,
                                    target: row.edge.target,
                                    periodKey: row.p.periodKey,
                                    weekLabel: row.p.weekLabel,
                                    reason: row.edge.reason || "",
                                    articleTitle: (row.p.note as any).title || row.edge.articleTitle || "",
                                    articleId: String(row.p.note.id),
                                  });
                                }}
                                className="px-2 py-0.5 rounded bg-blue-950/40 hover:bg-blue-900/60 text-blue-300 border border-blue-500/30 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="w-3 h-3" />
                                <span>記事を確認</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    onClick={handleImportParsed}
                    disabled={previewRows.every(r => excluded.has(r.i) || r.status === "dup")}
                    className="w-full sm:w-auto px-5 py-2 bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50 text-white font-bold text-xs rounded-md transition-colors cursor-pointer"
                  >
                    チェックした {previewRows.filter(r => !excluded.has(r.i) && r.status !== "dup").length} 件を取り込む
                  </button>
                </div>
              )}
            </div>
          </div>
        )}



      </div>

      {/* Manual Add Link Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-[#00000080] z-[1200] flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
              <h3 className="text-base font-bold text-[var(--bright)]">因果リンクを手動追加</h3>
              <div onClick={() => setIsAddModalOpen(false)} className="cursor-pointer text-[var(--muted)] hover:text-white">✕</div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--bright)] mb-1">原因 (Source)</label>
                <input
                  type="text"
                  placeholder="例: 電力逼迫"
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-3 py-1.5 text-[var(--bright)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--bright)] mb-1">結果 (Target)</label>
                <input
                  type="text"
                  placeholder="例: 地熱・自営電源"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-3 py-1.5 text-[var(--bright)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--bright)] mb-1">因果の理由・説明</label>
                <textarea
                  placeholder="なぜこの因果関係が成り立つのか..."
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  className="w-full bg-[#161b22] border border-[var(--border2)] rounded px-3 py-1.5 text-[var(--bright)] h-20 resize-none"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--border)] flex justify-end gap-2">
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="px-3 py-1.5 bg-[#21262d] text-[var(--subtle)] rounded text-xs cursor-pointer"
              >
                キャンセル
              </button>
              <button
                onClick={handleAddManualLink}
                className="px-4 py-1.5 bg-[#238636] hover:bg-[#2ea043] text-white font-bold rounded text-xs cursor-pointer"
              >
                追加する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📄 リンク元記事詳細モーダル */}
      {selectedArticleLink && (
        <div
          className="fixed inset-0 z-[1300] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedArticleLink(null);
          }}
        >
          <div className="bg-[#161b22] border border-[var(--border)] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-[var(--border)] flex items-start justify-between gap-3 bg-[#0d1117]">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[10px] font-bold flex items-center gap-1">
                    <FileText className="w-3 h-3" />
                    <span>参照元記事</span>
                  </span>
                  {selectedArticleNote?.dateStr && (
                    <span className="text-xs text-[var(--muted)] flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3 text-gray-400" />
                      <span>{selectedArticleNote.dateStr}</span>
                    </span>
                  )}
                  {(selectedArticleNote?.columnN || getFolderFromKeywords(selectedArticleNote?.keywords || "")) && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[10px]">
                      📁 {selectedArticleNote?.columnN || getFolderFromKeywords(selectedArticleNote?.keywords || "")}
                    </span>
                  )}
                  {selectedArticleNote?.rowIndex && (
                    <span className="text-[10px] text-gray-500 font-mono">
                      (行 #{selectedArticleNote.rowIndex})
                    </span>
                  )}
                </div>
                <h2 className="text-sm sm:text-base font-bold text-[var(--bright)] leading-snug break-words">
                  {selectedArticleNote?.title || selectedArticleLink.articleTitle || "（記事タイトル未設定）"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedArticleLink(null)}
                className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-[#21262d] transition-colors shrink-0 cursor-pointer"
                title="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body: Scrollable */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
              {/* この因果リンクの情報 */}
              <div className="p-3 bg-[#0d1117] border border-blue-500/30 rounded-xl space-y-1.5">
                <div className="text-[11px] font-bold text-blue-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                  <span>この記事から抽出された因果関係:</span>
                </div>
                <div className="overflow-x-auto pb-1 max-w-full" style={{ scrollbarWidth: "thin" }}>
                  <div className="flex items-center gap-2 min-w-max text-xs pt-0.5">
                    <span className="font-bold text-blue-300 bg-blue-950/60 px-2.5 py-1 rounded border border-blue-500/40">
                      【原因】{selectedArticleLink.source}
                    </span>
                    <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="font-bold text-emerald-300 bg-emerald-950/60 px-2.5 py-1 rounded border border-emerald-500/40">
                      【結果】{selectedArticleLink.target}
                    </span>
                  </div>
                </div>
                {selectedArticleLink.reason && (
                  <p className="text-[11px] text-gray-300 pt-0.5 leading-relaxed">
                    <span className="text-gray-400 font-semibold mr-1">因果理由:</span>
                    {selectedArticleLink.reason}
                  </p>
                )}
                <div className="text-[10px] text-gray-400 flex items-center gap-3 pt-1 border-t border-gray-800">
                  <span>週: {selectedArticleLink.weekLabel} ({selectedArticleLink.periodKey})</span>
                  <span>フォルダ: {getLinkFolder(selectedArticleLink)}</span>
                </div>
                {/* この記事からネットワーク図のノードへ移動する選択肢 */}
                {(() => {
                  const articleLinks = links.filter(l =>
                    l.id === selectedArticleLink.id ||
                    (selectedArticleLink.articleId && l.articleId && l.articleId === selectedArticleLink.articleId) ||
                    (selectedArticleLink.articleTitle && l.articleTitle && l.articleTitle === selectedArticleLink.articleTitle)
                  );
                  const uniqueNodes = new Map<string, "原因" | "結果" | "両方">();
                  articleLinks.forEach(al => {
                    if (al.source) {
                      const prev = uniqueNodes.get(al.source);
                      uniqueNodes.set(al.source, prev === "結果" || prev === "両方" ? "両方" : "原因");
                    }
                    if (al.target) {
                      const prev = uniqueNodes.get(al.target);
                      uniqueNodes.set(al.target, prev === "原因" || prev === "両方" ? "両方" : "結果");
                    }
                  });
                  const nodeChoices = Array.from(uniqueNodes.entries());
                  if (nodeChoices.length === 0) return null;
                  return (
                    <div className="pt-2 border-t border-gray-800 space-y-1.5">
                      <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                        <Network className="w-3.5 h-3.5" />
                        <span>この記事の因果ノードをネットワーク図で追跡（ノードを選択）:</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {nodeChoices.map(([nodeLabel, role]) => (
                          <button
                            key={nodeLabel}
                            type="button"
                            onClick={() => {
                              setSelectedArticleLink(null);
                              setNetworkFolderFilter("すべて");
                              setNetworkSearchFilter("");
                              setNetworkFocusNodeLabel(nodeLabel);
                              setNetworkViewMode("interactive");
                              setActiveTab("network");
                            }}
                            className="px-2.5 py-1 rounded-md bg-emerald-950/50 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <span className="text-[9px] px-1 rounded bg-black/30 text-amber-300">{role}</span>
                            <span>{nodeLabel}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* 記事URLリンクがある場合 */}
              {selectedArticleNote?.sourceUrl && (
                <div className="flex items-center justify-between gap-2 p-2.5 bg-[#0d1117] border border-[var(--border2)] rounded-lg">
                  <span className="text-gray-400 truncate text-[11px] font-mono">
                    {selectedArticleNote.sourceUrl}
                  </span>
                  <a
                    href={selectedArticleNote.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded transition flex items-center gap-1 shrink-0"
                  >
                    <span>元記事を開く</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {/* 記事のAI要約 */}
              {selectedArticleNote?.summary && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[var(--bright)] text-xs flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span>記事の要約・ポイント:</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        copyText(selectedArticleNote.summary);
                        onToast?.("要約をクリップボードにコピーしました");
                      }}
                      className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>要約をコピー</span>
                    </button>
                  </div>
                  <div className="p-3 bg-[#0d1117] border border-[var(--border2)] rounded-xl text-gray-200 text-xs whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                    {selectedArticleNote.summary}
                  </div>
                </div>
              )}

              {/* 記事本文 / 原文 */}
              {(selectedArticleNote?.content || selectedArticleNote?.rawContent) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[var(--bright)] text-xs flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-400" />
                      <span>記事の本文 / 原文テキスト:</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        copyText(selectedArticleNote.content || selectedArticleNote.rawContent || "");
                        onToast?.("本文をクリップボードにコピーしました");
                      }}
                      className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>本文をコピー</span>
                    </button>
                  </div>
                  <div className="p-3 bg-[#0d1117] border border-[var(--border2)] rounded-xl text-gray-300 text-[11px] font-mono whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                    {selectedArticleNote.content || selectedArticleNote.rawContent}
                  </div>
                </div>
              )}

              {/* ノートが見つからなかった場合 */}
              {!selectedArticleNote && (
                <div className="p-4 bg-amber-950/20 border border-amber-500/30 rounded-xl space-y-2 text-amber-300">
                  <div className="flex items-center gap-1.5 font-bold">
                    <span>⚠️ ノート詳細がローカルキャッシュにありません</span>
                  </div>
                  <p className="text-[11px] text-amber-200/80 leading-relaxed">
                    因果リンクに記録されているタイトル「{selectedArticleLink.articleTitle || "（不明）"}」
                    {selectedArticleLink.articleId ? ` (ID: ${selectedArticleLink.articleId})` : ""}
                    は、現在アプリで読み込まれている直近ノート一覧（{notes.length}件）の中に直接ヒットしませんでした。
                    スプレッドシートの「CausalLinks」シートまたは取込シートをご確認ください。
                  </p>
                </div>
              )}

              {/* 同じ記事から抽出された他の因果リンク一覧 */}
              {(() => {
                const siblingLinks = links.filter(l =>
                  l.id !== selectedArticleLink.id &&
                  ((selectedArticleLink.articleId && l.articleId && l.articleId === selectedArticleLink.articleId) ||
                   (selectedArticleLink.articleTitle && l.articleTitle && l.articleTitle === selectedArticleLink.articleTitle))
                );
                if (siblingLinks.length === 0) return null;
                return (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--border2)]">
                    <span className="font-bold text-[var(--bright)] text-xs flex items-center gap-1.5">
                      <span>この記事から抽出された他の因果リンク ({siblingLinks.length}件):</span>
                    </span>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {siblingLinks.map(sl => (
                        <div key={sl.id} className="p-2 bg-[#0d1117] border border-[var(--border2)] rounded-lg text-[11px] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="text-blue-300 font-bold">{sl.source}</span>
                            <ArrowRight className="w-3 h-3 text-gray-500 shrink-0" />
                            <span className="text-emerald-300 font-bold">{sl.target}</span>
                            <span className="text-gray-400 truncate">({sl.reason})</span>
                          </div>
                          <span className="text-[10px] text-gray-500 shrink-0 font-mono">{sl.weekLabel}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="p-3 sm:p-4 bg-[#0d1117] border-t border-[var(--border)] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {selectedArticleNote && (
                  <button
                    type="button"
                    onClick={() => {
                      // Open ArticleExportModal for selectedArticleNote
                      setIsArticleExportOpen(true);
                    }}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>記事と関連成果物をHTML/PDF出力</span>
                  </button>
                )}
                <span className="text-[11px] text-[var(--muted)]">
                  Esc キーまたは枠外クリックで閉じます
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedArticleLink(null)}
                className="px-4 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-white text-xs font-bold rounded-lg border border-[var(--border2)] cursor-pointer transition"
              >
                閉じる
              </button>
            </div>

            {/* ArticleExportModal */}
            {isArticleExportOpen && selectedArticleNote && (
              <ArticleExportModal
                isOpen={isArticleExportOpen}
                onClose={() => setIsArticleExportOpen(false)}
                note={selectedArticleNote}
                notes={notes}
                allCausalLinks={links}
                allQuestions={[]}
                onToast={onToast}
              />
            )}
          </div>
        </div>
      )}

      {/* CausalMapModal */}
      {isCausalMapOpen && (
        <CausalMapModal
          isOpen={isCausalMapOpen}
          onClose={() => setIsCausalMapOpen(false)}
          links={links}
          notes={notes}
          initialViewMode="network"
          initialFolderFilter={networkFolderFilter}
          initialSearchQuery={networkSearchFilter}
          initialFocusNodeLabel={networkFocusNodeLabel}
          onInspectArticle={(link) => {
            setIsCausalMapOpen(false);
            setSelectedArticleLink(link);
          }}
        />
      )}

    </div>
  );
}
