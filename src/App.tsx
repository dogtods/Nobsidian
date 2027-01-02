/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  FileText,
  Clock,
  BookOpen,
  Settings,
  Sparkles,
  Menu,
  Download,
  RefreshCw,
  Folder,
  Plus,
  FolderOpen,
  CloudLightning,
  ChevronDown,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  Globe,
  Waves,
  AreaChart,
  Grid,
  Copy,
  Link2,
  FileJson,
  FileCode,
  Maximize2,
  Minimize2,
  X,
  Clipboard,
  Volume2,
  Square,
  Play,
  MapPin,
  Save,
  Check,
  Calendar,
  ArrowUpDown,
  Compass,
  FoldHorizontal,
  Type,
  Pin,
  Moon,
  Bookmark,
  Search,
  Crop,
  Image as ImageIcon,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
  Eye,
  Edit3,
  Trash2,
  AlertCircle,
  Network
} from "lucide-react";

import { Note, FolderRelation } from "./types";
import { ImageCropModal } from "./components/ImageCropModal";
import { GuideBar } from "./components/GuideBar";
import { ChemicalFormula, LatexMathViewer, isChemicalExpression } from "./components/ChemicalRenderer";
import { getStoredPrompt, DEFAULT_PROMPTS } from "./components/PromptSettingsModal";
import {
  getFolderFromKeywords,
  getFolderFromColumnN,
  formatDateStr,
  extractWikiLinks,
  extractKeywordsSectionLinks,
  parseHeatmapData,
  parseCoOccurData,
  parseStreamData,
  parseBubbleData,
  getFilteredNotes,
  getNoteDateMillis,
  getNoteDisplayDate,
  getNoteYMD,
  compareNotesByDate,
  parseCategory,
  getMajorCategory,
  getMinorCategory,
  ParsedCategory
} from "./utils/graphDataParser";
import { fetchGasGet, fetchGasPost, sanitizeGasUrl } from "./utils/gasClient";
import {
  saveNotesLocally,
  loadNotesLocally,
  getStoredAutoSyncSync,
  saveAutoSyncPreference,
  loadAutoSyncPreferenceAsync,
  LS_KEY
} from "./utils/storage";
import { getStoredDecisions, saveStoredDecision } from "./utils/deepDiveUtils";

// Import charts and config modals
import HeatmapModal from "./components/HeatmapModal";
import CoOccurModal from "./components/CoOccurModal";
import PairHeatmapModal from "./components/PairHeatmapModal";
import CausalDiffModal from "./components/CausalDiffModal";
import StreamModal from "./components/StreamModal";
import BubbleModal from "./components/BubbleModal";
import KnowledgeGraphModal from "./components/KnowledgeGraphModal";
import SettingsModal from "./components/SettingsModal";
import PromptSettingsModal from "./components/PromptSettingsModal";
import ImportModal from "./components/ImportModal";
import TimelineModal from "./components/TimelineModal";
import ConfirmModal from "./components/ConfirmModal";
import ExternalAiExportModal from "./components/ExternalAiExportModal";
import SyncManagerModal from "./components/SyncManagerModal";
import QuestionGenerationModal from "./components/QuestionGenerationModal";
import ArticleExportModal from "./components/ArticleExportModal";
import DeepDiveModal from "./components/DeepDiveModal";
import CausalMapModal from "./components/CausalMapModal";
import DashboardIntelligenceCards from "./components/DashboardIntelligenceCards";
import { CausalLink, DUMMY_CAUSAL_LINKS, migrateLinks } from "./utils/causalDiffUtils";
import { MermaidViewer } from "./components/MermaidViewer";

const DEFAULT_API_URL = "";

const compressContent = (content: string, maxLength: number): string => {
  if (!content) return "";
  
  // 1. Strip markdown code blocks (which often consume massive tokens)
  let clean = content.replace(/```[\s\S]*?```/g, "[コードブロック省略/Token Saving]");
  
  // 2. Strip markdown tables (highly verbose)
  clean = clean.split("\n")
    .filter(line => !line.trim().startsWith("|"))
    .join("\n");
  
  // 3. Remove excessive empty lines and spaces
  clean = clean.replace(/\n\s*\n/g, "\n").trim();
  
  // 4. Truncate to maxLength
  if (clean.length > maxLength) {
    clean = clean.substring(0, maxLength) + "\n...[長文のため後半をカット/Token Saving]";
  }
  
  return clean;
};

const formatVisualStructure = (raw: any): string => {
  if (!raw) return "";
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.includes('```mermaid')) return trimmed;
    return "```mermaid\n" + trimmed + "\n```";
  }
  if (Array.isArray(raw)) {
    return raw.map((item: any) => {
      if (!item) return "";
      if (typeof item === "string") {
        const trimmed = item.trim();
        return trimmed.includes('```mermaid') ? trimmed : "```mermaid\n" + trimmed + "\n```";
      }
      const code = item.visual_structure || item.code || "";
      const desc = item.description || item.desc || "";
      let wrappedCode = "";
      if (code) {
        const trimmedCode = String(code).trim();
        wrappedCode = trimmedCode.includes('```mermaid') ? trimmedCode : "```mermaid\n" + trimmedCode + "\n```";
      }
      return [wrappedCode, desc].filter(Boolean).join("\n\n");
    }).filter(Boolean).join("\n\n");
  }
  return "";
};

// プレビュー表示に基づく音声読み上げ用テキストの抽出・整形
// 1. 保存日時・作成日時などの単一メタ情報行のみを安全に除去（本文の途中切断や空化を完全根絶）
// 2. 他記事へのリンク名称（[[...]]）や関連ノートブロックは一切読み上げない
// 3. プレビューの見た目に基づき、Mermaid図や生JSONの構文、Markdown記号、URLなどを適切に除去・変換
const cleanTextForSpeech = (rawText: string, title?: string, notesList?: Note[]): string => {
  let text = (rawText || "").trim();
  const cleanTitle = (title || "").trim();

  if (!text && !cleanTitle) return "";

  const summaryOnly = typeof window !== "undefined" && localStorage.getItem("cn_tts_summary_only") === "true";
  if (summaryOnly) {
    const summaryRegex = /【\s*要約\s*】([\s\S]*?)(?=【[^】]+】|$)/i;
    const match = text.match(summaryRegex);
    if (match && match[1] && match[1].trim()) {
      text = match[1].trim();
    }
  }

  const existingNoteTitles = new Set(
    (notesList || []).map(n => (n.title || "").trim().toLowerCase())
  );

  // 1. 保存日時・作成日時などの単一メタ情報行の除去（splitによる本文消失を防止し、行単位で安全に除去）
  text = text.replace(/^(?:>|\s*[-*+•▸]\s*)?(?:保存日時|保存日|作成日時|作成日|更新日時|更新日|取得日時|取得日|登録日時|登録日|公開日時|公開日|配信日時|配信日)[：:]\s*.*$/gim, '');

  // 2. 関連ノート/記事セクションの除去
  text = text.replace(/(?:^|\n)(?:#{1,6}\s+|【\s*)関連(?:ノート|記事|リンク|ナレッジ)[：:]?\s*】?[\s\S]*?(?=(?:\n#{1,6}\s+|\n【|$))/gi, '');

  // 3. 【重要】別記事へのリンクは読まないが、単語のリンク（リンク先ノートがないもの）は読み上げる
  text = text.replace(/^\s*(?:[-*+•▸]\s+)?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*$/gm, (match, target, display) => {
    const cleanTarget = (target || "").trim().toLowerCase();
    const displayName = (display ? display : target).trim();
    if (existingNoteTitles.has(cleanTarget)) {
      return ''; // 別記事へのリンク: 読まない
    }
    return displayName; // 単語のリンク: 読み上げる
  });

  text = text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (match, target, display) => {
    const cleanTarget = (target || "").trim().toLowerCase();
    const displayName = (display ? display : target).trim();
    if (existingNoteTitles.has(cleanTarget)) {
      return ''; // 別記事へのリンク: 読まない
    }
    return displayName; // 単語のリンク: 読み上げる
  });

  // 3. 【重要】プレビューの表示に基づくクリーンアップ
  // 3-1. Mermaidコードブロックの除去（図形構文は読み上げない）
  text = text.replace(/```mermaid[\s\S]*?```/gi, '');

  // 3-2. visual_structure を含むJSONコードブロック・生JSONブロックの処理（コードは除外し、descriptionのみ読み上げ）
  text = text.replace(/```json[\s\S]*?```/gi, (match) => {
    if (match.includes('"visual_structure"')) {
      try {
        const parsed = JSON.parse(match.replace(/^```json\s*/i, '').replace(/```$/, '').trim());
        if (parsed.visual_structure) {
          const items = Array.isArray(parsed.visual_structure) ? parsed.visual_structure : [parsed.visual_structure];
          const descs = items.map((it: any) => it.description || it.desc || '').filter(Boolean);
          return descs.length > 0 ? '\n' + descs.join('。\n') + '\n' : '';
        }
      } catch {}
    }
    return '';
  });

  text = text.replace(/\{\s*"visual_structure"[\s\S]*?\}(?:\s*\]\s*\})?/gi, (match) => {
    try {
      const parsed = JSON.parse(match);
      if (parsed.visual_structure) {
        const items = Array.isArray(parsed.visual_structure) ? parsed.visual_structure : [parsed.visual_structure];
        const descs = items.map((it: any) => it.description || it.desc || '').filter(Boolean);
        return descs.length > 0 ? '\n' + descs.join('。\n') + '\n' : '';
      }
    } catch {}
    return '';
  });

  // 3-3. 一般コードブロック（``` ... ```）の除去
  text = text.replace(/```[\s\S]*?```/g, '');
  // インラインコード (`code`) はコードの中身のテキストのみ残す
  text = text.replace(/`([^`\n]+)`/g, '$1');

  // 3-4. 数式・化学式ブロック ($$...$$, $...$) の除去・平文抽出
  text = text.replace(/\$\$[\s\S]*?\$\$/g, '');
  text = text.replace(/\$([^\$\n]+)\$/g, '$1');

  // 3-5. 画像の完全除去（★ユーザー要望: 音声読み上げ時は画像、コメント、URL、Base64を完全に無視する）
  text = text.replace(/!\[[^\]]*\]\([^\)]+\)/g, '');
  text = text.replace(/!\[[\s\S]*?\]\([\s\S]*?\)/g, '');
  text = text.replace(/<figure\b[\s\S]*?<\/figure>/gi, '');
  text = text.replace(/<figcaption\b[\s\S]*?<\/figcaption>/gi, '');
  text = text.replace(/<img\b[^>]*>/gi, '');
  text = text.replace(/data:image\/[a-zA-Z0-9+.\/]+;base64,[a-zA-Z0-9+/=\s]+/gi, '');

  // 3-6. マークダウンリンク [表示テキスト](url) -> プレビュー表示と同様に「表示テキスト」のみ採用（URL部分は一切読まない）
  text = text.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1');

  // 3-7. むき出しのURL (https://..., http://...) の除去
  text = text.replace(/https?:\/\/[^\s\)\>]+/g, '');

  // 3-8. マークダウン表（テーブル）の処理
  // テーブル区切り行（|---|---|）の除去
  text = text.replace(/^\s*\|[ \-:|]+\|\s*$/gm, '');
  // 各行のセル区切りパイプ | を読点やスペースに変換
  text = text.replace(/^\s*\|(.+)\|\s*$/gm, (_, row) => {
    return row.split('|').map((col: string) => col.trim()).filter(Boolean).join('、 ');
  });

  // 3-9. マークダウン見出し記号（#）の除去
  text = text.replace(/^#+\s+/gm, '');

  // 3-10. 文字装飾（太字・斜体・打ち消し線）の記号除去
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
  text = text.replace(/(\*|_)(.*?)\1/g, '$2');
  text = text.replace(/~~(.*?)~~/g, '$2');

  // 3-11. 引用記号（>）、リスト記号（- [ ]、-、*、+、1.）のプレーン化
  text = text.replace(/^>\s?/gm, '');
  text = text.replace(/^(\s*)-\s+\[[ xX]\]\s*/gm, '');
  text = text.replace(/^(\s*)[-*+•▸]\s+/gm, '');
  text = text.replace(/^(\s*)\d+\.\s+/gm, '');

  // 3-12. 水平線（---、***、___）の除去
  text = text.replace(/^(?:-{3,}|\*{3,}|_{3,})$/gm, '');

  // 3-13. HTMLタグの処理（<br>は改行に、その他タグは除去）
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<[^>]+>/g, '');

  // 3-14. 連続する改行や空白の整理
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  // 4. タイトルの処理: 音声読み上げでは記事冒頭でタイトルが明確に読み上げられることが重要
  if (cleanTitle) {
    if (!text) {
      return cleanTitle;
    }
    const firstLine = text.split('\n')[0].trim();
    // 本文の先頭行がまだタイトルを含んでいない場合、先頭にタイトルを明示的に付与
    if (!firstLine.includes(cleanTitle) && !cleanTitle.includes(firstLine)) {
      text = `${cleanTitle}。\n\n${text}`;
    }
  }

  return text;
};

const parseAIJSON = (rawText: string) => {
  let cleanText = rawText.trim();
  const match = cleanText.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (match) {
    cleanText = match[1].trim();
  } else if (cleanText.startsWith("```")) {
    cleanText = cleanText.replace(/^```[a-z]*\n?/, "").replace(/\n?```$/, "").trim();
  }
  
  try {
    return JSON.parse(cleanText);
  } catch (e: any) {
    try {
      const fixedStr = cleanText.replace(/"([^"\\]|\\.)*"/g, (m: string) => {
        return m.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
      });
      return JSON.parse(fixedStr);
    } catch (fallbackErr) {
      const extractMatch = cleanText.match(/(\{|\[)[\s\S]*(\}|\])/);
      if (extractMatch) {
        const fixedStr = extractMatch[0].replace(/"([^"\\]|\\.)*"/g, (m: string) => {
          return m.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
        });
        return JSON.parse(fixedStr);
      }
      throw e;
    }
  }
};

const getApiUrl = () => {
  try {
    return localStorage.getItem("cn_gas_api_url") || DEFAULT_API_URL;
  } catch {
    return DEFAULT_API_URL;
  }
};

// 記事・テキスト本文の横幅4段階トグル設定（広 1/4 → 中 2/4 → 狭 3/4 → 最狭 4/4）
export type ContentWidthLevel = 1 | 2 | 3 | 4;

export const CONTENT_WIDTH_CONFIG: Record<
  ContentWidthLevel,
  { label: string; fraction: string; className: string }
> = {
  1: {
    label: "広",
    fraction: "1/4",
    className: "w-full max-w-3xl",
  },
  2: {
    label: "中",
    fraction: "2/4",
    className: "w-[85%] md:w-full max-w-2xl",
  },
  3: {
    label: "狭",
    fraction: "3/4",
    className: "w-[70%] md:w-full max-w-lg",
  },
  4: {
    label: "最狭",
    fraction: "4/4",
    className: "w-[45%] min-w-[190px] md:w-full max-w-[310px]",
  },
};

// E列（要約・ハイライト）をメモ書き画面（プレビュー・編集）に忠実に配置するヘルパー
// 勝手な見出し(#)や日付(---\n**日付:**)の付加は行わず、E列テキストそのものを保持する
const normalizeNoteItem = (n: Note): Note => {
  const rawText = (n.rawContent || n.columnJ || "").trim();
  // E列の内容を最優先とし、未設定の場合のみcontent（メモ書き内容）を参照
  const memoText = (n.content !== undefined && n.content !== null && n.content !== "")
    ? n.content 
    : (n.summary !== undefined ? n.summary : "");

  let normKeywords = n.keywords || "";
  // 過去に付与された [folder:〇〇] を検知した場合、シンプルなフォルダ名にクリーンアップ
  if (normKeywords.includes("[folder:")) {
    const match = normKeywords.match(/\[folder:(.+?)\]/i);
    if (match) {
      normKeywords = match[1].trim();
    } else {
      normKeywords = normKeywords.replace(/\[folder:[^\]]+\]/gi, "").trim();
    }
  }

  let normColumnN = n.columnN !== undefined && n.columnN !== null ? String(n.columnN) : "";
  if (!normColumnN && normKeywords) {
    normColumnN = normKeywords;
  }
  if (!normKeywords && normColumnN) {
    normKeywords = normColumnN;
  }

  return {
    ...n,
    content: memoText,  // メモ書き画面（エディタ・プレビュー）にE列をそのまま配置
    summary: memoText,  // E列の内容を保持
    keywords: normKeywords,
    columnJ: rawText,
    rawContent: rawText,
    columnN: normColumnN,
    rowIndex: n.rowIndex,
  };
};

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const notesRef = useRef<Note[]>([]);

  // Keep notesRef in sync with real state for async operations to bypass stale closure bugs
  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  // Batch folder linking state & progress tracker
  const [bulkProgress, setBulkProgress] = useState<{
    isOpen: boolean;
    folderName: string;
    majorName?: string;
    total: number;
    current: number;
    activeTitle: string;
    mode: "ai" | "local" | "choosing";
    logs: string[];
  } | null>(null);
  const bulkCancelRef = useRef(false);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<"edit" | "preview">("preview");

  // Reset source memo display when active note changes
  useEffect(() => {
    setShowSourceMemo(false);
  }, [activeId]);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedFolders, setCollapsedFolders] = useState<{ [f: string]: boolean }>({});
  const [editingFolder, setEditingFolder] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState<string>("");
  const [toastMessage, setToastMessage] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  
  // Date filters
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");
  const [isSidebarDateFilterOpen, setIsSidebarDateFilterOpen] = useState(false);

  // Note sorting mode ("date-desc" | "date-asc" | "updated-desc" | "title-asc")
  const [noteSortMode, setNoteSortMode] = useState<"date-desc" | "date-asc" | "updated-desc" | "title-asc">(() => {
    return (localStorage.getItem("cn_note_sort_mode") as any) || "date-desc";
  });

  const handleSortChange = (mode: "date-desc" | "date-asc" | "updated-desc" | "title-asc") => {
    setNoteSortMode(mode);
    localStorage.setItem("cn_note_sort_mode", mode);
  };

  // Sync statuses
  const [syncStatus, setSyncStatus] = useState<"synced" | "syncing" | "offline" | "error">("offline");
  const [syncLabel, setSyncLabel] = useState("オフライン");
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [hasPendingSave, setHasPendingSave] = useState(false);

  // Auto sync state (Persists in both LocalStorage and IndexedDB so it's never lost across reloads)
  const [autoSync, setAutoSync] = useState<boolean>(() => {
    return getStoredAutoSyncSync();
  });
  const autoSyncRef = useRef(autoSync);

  useEffect(() => {
    autoSyncRef.current = autoSync;
    saveAutoSyncPreference(autoSync);
  }, [autoSync]);

  const handleAutoSyncChange = (newVal: boolean) => {
    setAutoSync(newVal);
    autoSyncRef.current = newVal;
    saveAutoSyncPreference(newVal);
    if (newVal) {
      toast("クラウド自動同期を有効化しました ✦");
      const url = getApiUrl();
      if (url && !url.includes("YOUR_") && !url.includes("YOUR_GAS_URL")) {
        syncFromServer(true).catch(() => {});
      }
    } else {
      toast("手動同期モードに切り替えました（勝手な同期は行われません） 🔒");
    }
  };

  // AI results box state within the editor helper panel
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiIsLoading, setAiIsLoading] = useState(false);
  const [aiResults, setAiResults] = useState<any | null>(null);

  // TTS State
  const [ttsQueue, setTtsQueue] = useState<Note[]>([]);
  const [isTtsPlaying, setIsTtsPlaying] = useState(false);
  const [isTtsLoading, setIsTtsLoading] = useState(false);
  const [ttsSpeed, setTtsSpeed] = useState<number>(() => {
    const v = parseFloat(localStorage.getItem("cn_tts_speed") || "1.2");
    return isNaN(v) ? 1.2 : v;
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const keepAliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const wakeLockRef = useRef<any>(null);
  const isDeviceSpeakingRef = useRef(false);
  const isTtsPlayingRef = useRef(false);
  const keepAliveTimerRef = useRef<any>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const sessionRef = useRef<number>(0);
  const [ttsSelectionPopup, setTtsSelectionPopup] = useState<{ top: number; left: number; text: string } | null>(null);
  const [isTtsMenuOpen, setIsTtsMenuOpen] = useState(false);
  const [ttsContinuousExtracted, setTtsContinuousExtracted] = useState<boolean>(() => {
    try {
      return localStorage.getItem("cn_tts_continuous_extracted") === "true";
    } catch {
      return false;
    }
  });

  // Bookmarks State with scroll position & line focus
  interface BookmarkItem {
    noteId: string;
    sheetName?: string;
    scrollRatio?: number;
    timestamp: number;
  }
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => {
    try {
      const saved = localStorage.getItem("cn_bookmarks");
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        // Migration from string[] to BookmarkItem[]
        return parsed.map((item: any) => typeof item === "string" ? { noteId: item, scrollRatio: 0, timestamp: Date.now() } : item);
      }
      return [];
    } catch {
      return [];
    }
  });
  const [isBookmarksModalOpen, setIsBookmarksModalOpen] = useState(false);

  const bookmarkedIds = useMemo(() => bookmarks.map(b => b.noteId), [bookmarks]);

  // 現在表示中のシート（notes）に実際に存在するしおり付きノート
  const currentSheetBookmarkedNotes = useMemo(() => {
    return notes.filter(n => bookmarkedIds.includes(n.id));
  }, [notes, bookmarkedIds]);

  const currentSheetBookmarkCount = currentSheetBookmarkedNotes.length;

  useEffect(() => {
    try {
      localStorage.setItem("cn_bookmarks", JSON.stringify(bookmarks));
    } catch (_) {}
  }, [bookmarks]);

  const toggleBookmark = (noteId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const currentSheetName = localStorage.getItem("cn_gas_sheet_name") || "Notes";
    setBookmarks(prev => {
      const exists = prev.some(b => b.noteId === noteId);
      if (exists) {
        toast("しおりを外しました 🔖");
        return prev.filter(b => b.noteId !== noteId);
      } else {
        let scrollRatio = 0;
        const container = previewRef.current || editorRef.current;
        if (container && container.scrollHeight > 0) {
          scrollRatio = container.scrollTop / container.scrollHeight;
        }
        toast("しおりを挟みました（現在の表示位置を記憶） 🔖");
        return [...prev, { noteId, sheetName: currentSheetName, scrollRatio, timestamp: Date.now() }];
      }
    });
  };

  // Auto-complete Wiki suggestions state
  const [suggest, setSuggest] = useState<{
    show: boolean;
    query: string;
    items: string[];
    index: number;
    startPos: number;
    top: number;
    left: number;
  }>({ show: false, query: "", items: [], index: -1, startPos: -1, top: 0, left: 0 });

  // Modals state flags
  const [isHeatmapOpen, setIsHeatmapOpen] = useState(false);
  const [isCoOccurOpen, setIsCoOccurOpen] = useState(false);
  const [isPairHeatmapOpen, setIsPairHeatmapOpen] = useState(false);
  const [isCausalModalOpen, setIsCausalModalOpen] = useState(false);
  const [causalFocusTitle, setCausalFocusTitle] = useState<string | null>(null);
  const [causalInitialTab, setCausalInitialTab] = useState<"all-weeks" | "network" | "external" | "lag">("all-weeks");
  const [dashboardCausalMapLinks, setDashboardCausalMapLinks] = useState<CausalLink[] | null>(null);
  const [causalMapFocusNode, setCausalMapFocusNode] = useState<string | null>(null);
  const [causalMapTraceDepth, setCausalMapTraceDepth] = useState<number>(2);
  const [articleTraceDepthInput, setArticleTraceDepthInput] = useState<number>(2);
  const [articleCausalTraceModal, setArticleCausalTraceModal] = useState<{
    note: Note;
    allLinks: CausalLink[];
    matchedLinks: CausalLink[];
    isFallbackMatch: boolean;
    nodeChoices: Array<{ label: string; role: "原因" | "結果" | "両方" }>;
  } | null>(null);
  const [isStreamOpen, setIsStreamOpen] = useState(false);
  const [isBubbleOpen, setIsBubbleOpen] = useState(false);
  const [isGraphOpen, setIsGraphOpen] = useState(false);
  const [graphCenterNodeId, setGraphCenterNodeId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPromptOpen, setIsPromptOpen] = useState(false);
  const [isExternalPasteOpen, setIsExternalPasteOpen] = useState(false);
  const [externalPasteText, setExternalPasteText] = useState("");
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isSyncManagerOpen, setIsSyncManagerOpen] = useState(false);
  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(false);
  const [isArticleExportModalOpen, setIsArticleExportModalOpen] = useState(false);
  const [isDeepDiveModalOpen, setIsDeepDiveModalOpen] = useState(false);
  const [deepDivePriorityMap, setDeepDivePriorityMap] = useState<{ [noteId: string]: "high" | "medium" | "low" }>({});
  const [deepDiveFilter, setDeepDiveFilter] = useState<"all" | "high" | "medium" | "low">("all");

  const deepDiveStats = useMemo(() => {
    let high = 0;
    let medium = 0;
    let low = 0;
    notes.forEach(n => {
      const p = deepDivePriorityMap[n.id];
      if (p === "high") high++;
      else if (p === "medium") medium++;
      else if (p === "low") low++;
    });
    return { high, medium, low, total: high + medium + low };
  }, [notes, deepDivePriorityMap]);

  useEffect(() => {
    try {
      const decisions = getStoredDecisions();
      const map: { [noteId: string]: "high" | "medium" | "low" } = {};
      decisions.forEach(d => {
        if (d.articleId && d.priority) {
          map[d.articleId] = d.priority;
        }
      });
      setDeepDivePriorityMap(map);
    } catch (_) {}
  }, [notes, isDeepDiveModalOpen]);

  const [isImageCropModalOpen, setIsImageCropModalOpen] = useState(false);
  const [cropModalInitialImage, setCropModalInitialImage] = useState<string | null>(null);
  const [cropModalInitialAlt, setCropModalInitialAlt] = useState<string>("");
  const [cropModalInitialSize, setCropModalInitialSize] = useState<string>("260px");
  const [previewImageModalUrl, setPreviewImageModalUrl] = useState<string | null>(null);
  // 画像操作ツールバー（スマホは長押しで表示）／削除確認（window.confirm はiframe等でブロックされるためアプリ内UIに置換）
  const [activeImgToolbarKey, setActiveImgToolbarKey] = useState<string | null>(null);
  const [deleteImageTarget, setDeleteImageTarget] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const suppressImgClickRef = useRef(false);
  const lastEditorSelRef = useRef<{ start: number; end: number } | null>(null);
  const [isTimelineOpen, setIsTimelineOpen] = useState(false);
  const [externalExportTarget, setExternalExportTarget] = useState<{ type: 'single'; noteId?: string } | { type: 'folder'; folderName: string } | { type: 'major'; majorName: string } | null>(null);
  const [showSourceMemo, setShowSourceMemo] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isExtractingStructure, setIsExtractingStructure] = useState(false);
  const [sourceMemoFontSize, setSourceMemoFontSize] = useState<"text-base" | "text-lg" | "text-xl">("text-base");
  const [sourceMemoLineHeight, setSourceMemoLineHeight] = useState<"1.2" | "1.5" | "2.0">("1.5");

  // 記事・テキスト本文の横幅4段階トグル（1広 1/4 → 2中 2/4 → 3狭 3/4 → 4最狭 4/4）
  const [contentWidthLevel, setContentWidthLevel] = useState<ContentWidthLevel>(() => {
    try {
      const saved = parseInt(localStorage.getItem("cn_content_width_level") || "1", 10);
      if (saved === 1 || saved === 2 || saved === 3 || saved === 4) {
        return saved as ContentWidthLevel;
      }
    } catch (_) {}
    return 1;
  });

  // E列記事本文のフォントサイズ調整（基準サイズ ±10pt、初期値 0pt）
  const [articleFontDelta, setArticleFontDelta] = useState<number>(() => {
    try {
      const saved = parseInt(localStorage.getItem("cn_article_font_delta") || "0", 10);
      if (!isNaN(saved) && saved >= -10 && saved <= 10) {
        return saved;
      }
    } catch (_) {}
    return 0;
  });

  // 読書支援ガイドバー (GuideBar) State & 画面上の行(Visual Line)計算
  const [isGuideBarOpen, setIsGuideBarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("cn_guidebar_open") === "true";
    } catch (_) {
      return false;
    }
  });
  const [guideLineIndex, setGuideLineIndex] = useState<number>(0);

  // ガイドライン位置固定モード State (画面上の一定位置にガイドラインを固定し、文章側がスクロールする)
  const [isGuideLineFixed, setIsGuideLineFixed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("cn_guideline_fixed");
      if (saved !== null) return saved === "true";
    } catch (_) {}
    return true; // デフォルトで有効（目の動きを最小限にするため固定）
  });
  // 固定位置の比率（プレビュー画面の上部からの位置、標準は上位50%＝0.5）
  const [guideLineFixedRatio, setGuideLineFixedRatio] = useState<number>(() => {
    try {
      const saved = parseFloat(localStorage.getItem("cn_guideline_fixed_ratio") || "0.5");
      if (!isNaN(saved) && saved >= 0.15 && saved <= 0.85) return saved;
    } catch (_) {}
    return 0.5;
  });

  // ガイドライン暗転モード State（必要なE列の現在行文字以外を暗転させ読書に集中する）
  const [isGuideLineDimmed, setIsGuideLineDimmed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("cn_guideline_dimmed");
      if (saved !== null) return saved === "true";
    } catch (_) {}
    return true; // デフォルトで暗転有効
  });
  const isAutoScrollingRef = useRef(false);
  const isArticleSwitchingRef = useRef(false);
  const autoScrollTimerRef = useRef<any>(null);

  const [visualLines, setVisualLines] = useState<{
    index: number;
    top: number;
    left: number;
    width: number;
    height: number;
  }[]>([]);
  const previewRef = useRef<HTMLDivElement | null>(null);

  // 画面上の視覚行（Visual Lines: 目で見て1行）をDOMのレンダリング結果から計算
  const computeVisualLines = useCallback((container: HTMLElement) => {
    const containerRect = container.getBoundingClientRect();
    const scrollTop = container.scrollTop;
    const scrollLeft = container.scrollLeft;

    const rawRects: { top: number; bottom: number; left: number; right: number; width: number; height: number; center: number }[] = [];

    // テキストノードをTreeWalkerで走査
    const walker = document.createTreeWalker(
      container,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          if (!node.textContent || !node.textContent.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          // ガイドバー要素自身、非表示要素、スクリプトなどは除外
          if (
            parent.closest("#visual-reading-guide-line") ||
            parent.closest(".image-block-wrapper") ||
            parent.closest(".hidden") ||
            parent.closest("button") ||
            parent.tagName.toLowerCase() === "script" ||
            parent.tagName.toLowerCase() === "style"
          ) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let textNode = walker.nextNode();
    while (textNode) {
      const range = document.createRange();
      range.selectNodeContents(textNode);
      const rectList = range.getClientRects();
      for (let i = 0; i < rectList.length; i++) {
        const r = rectList[i];
        if (r.width > 2 && r.height > 2) {
          rawRects.push({
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
            width: r.width,
            height: r.height,
            center: (r.top + r.bottom) / 2,
          });
        }
      }
      textNode = walker.nextNode();
    }

    // テキストを持たないブロック要素（hr など）
    const specialElements = container.querySelectorAll("hr");
    specialElements.forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width > 2) {
        rawRects.push({
          top: r.top - 4,
          bottom: r.bottom + 4,
          left: r.left,
          right: r.right,
          width: r.width,
          height: Math.max(r.height + 8, 16),
          center: (r.top + r.bottom) / 2,
        });
      }
    });

    if (rawRects.length === 0) return [];

    // Y座標でソート（topが近い場合はleft順）
    rawRects.sort((a, b) => {
      if (Math.abs(a.top - b.top) > 5) {
        return a.top - b.top;
      }
      return a.left - b.left;
    });

    // 画面上で同じ行（Y座標が重なる）Rect同士を1つの行（VisualLine）にマージ
    const merged: { index: number; top: number; left: number; width: number; height: number }[] = [];

    for (const r of rawRects) {
      const last = merged[merged.length - 1];
      const lastClientTop = last ? last.top - scrollTop + containerRect.top : 0;
      const lastClientBottom = last ? last.top + last.height - scrollTop + containerRect.top : 0;
      const lastCenter = (lastClientTop + lastClientBottom) / 2;

      const overlap = last ? Math.min(lastClientBottom, r.bottom) - Math.max(lastClientTop, r.top) : 0;
      const isSameLine = last && (
        overlap > Math.min(last.height, r.height) * 0.4 ||
        Math.abs(r.center - lastCenter) < Math.min(last.height, r.height) * 0.45
      );

      if (last && isSameLine) {
        const relLeft = r.left - containerRect.left + scrollLeft;
        const relRight = r.right - containerRect.left + scrollLeft;
        const relTop = r.top - containerRect.top + scrollTop;
        const relBottom = r.bottom - containerRect.top + scrollTop;

        const newLeft = Math.min(last.left, relLeft);
        const newRight = Math.max(last.left + last.width, relRight);
        const newTop = Math.min(last.top, relTop);
        const newBottom = Math.max(last.top + last.height, relBottom);

        last.left = newLeft;
        last.width = newRight - newLeft;
        last.top = newTop;
        last.height = newBottom - newTop;
      } else {
        const relTop = r.top - containerRect.top + scrollTop;
        const relLeft = r.left - containerRect.left + scrollLeft;
        merged.push({
          index: merged.length,
          top: relTop,
          left: relLeft,
          width: r.width,
          height: r.height,
        });
      }
    }

    merged.forEach((item, idx) => {
      item.index = idx;
    });

    return merged;
  }, []);

  // プレビュー表示時の視覚行更新関数
  const updateVisualLines = useCallback(() => {
    if (!previewRef.current) return;
    const lines = computeVisualLines(previewRef.current);
    if (lines.length > 0) {
      setVisualLines(lines);
    }
  }, [computeVisualLines]);

  // 記事変更・ガイドバー開閉・モード変更・文字幅変更・フォントサイズ変更時の視覚行更新
  const currentNoteContent = notes.find(n => n.id === activeId)?.content;

  // 記事が切り替わった時は、ガイドバー行インデックスを確実に0（先頭）にリセットし、プレビュー最上部にスクロールする
  useEffect(() => {
    setGuideLineIndex(0);
    setVisualLines([]);
    if (previewRef.current) {
      previewRef.current.scrollTo({ top: 0, left: 0, behavior: "instant" as any });
      previewRef.current.scrollTop = 0;
    }
    isAutoScrollingRef.current = true;
    isArticleSwitchingRef.current = true;

    // レンダリング直後（DOM更新後）に先頭位置を固定し、視覚行を再計算
    const t1 = setTimeout(() => {
      if (previewRef.current) {
        previewRef.current.scrollTo({ top: 0, left: 0, behavior: "instant" as any });
        previewRef.current.scrollTop = 0;
      }
      if (isGuideBarOpen && mode === "preview") {
        updateVisualLines();
      }
    }, 40);

    const t2 = setTimeout(() => {
      if (previewRef.current) {
        previewRef.current.scrollTop = 0;
      }
      if (isGuideBarOpen && mode === "preview") {
        updateVisualLines();
      }
      isAutoScrollingRef.current = false;
      isArticleSwitchingRef.current = false;
    }, 240);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [activeId, isGuideBarOpen, mode, updateVisualLines]);

  useEffect(() => {
    if (!isGuideBarOpen || mode !== "preview") return;
    const timer1 = setTimeout(() => {
      updateVisualLines();
    }, 80);
    const timer2 = setTimeout(() => {
      updateVisualLines();
    }, 260);
    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [activeId, currentNoteContent, isGuideBarOpen, mode, contentWidthLevel, articleFontDelta, updateVisualLines]);

  // 画面リサイズ監視（ウィンドウ幅変更で行の折り返し位置が変わるため再計算）
  useEffect(() => {
    if (!previewRef.current || !isGuideBarOpen) return;
    let resizeTimer: any;
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        updateVisualLines();
      }, 100);
    });
    observer.observe(previewRef.current);
    return () => {
      observer.disconnect();
      clearTimeout(resizeTimer);
    };
  }, [isGuideBarOpen, updateVisualLines]);

  // ガイドバーの行進行に合わせてプレビューをスムーズスクロール
  useEffect(() => {
    if (!isGuideBarOpen || visualLines.length === 0) return;
    const line = visualLines[guideLineIndex];
    if (!line || !previewRef.current) return;

    const container = previewRef.current;
    const currentScrollTop = container.scrollTop;
    const containerHeight = container.clientHeight;
    const lineTop = line.top;

    // 0行目（記事の頭）の場合は、確実に最上部（scrollTop = 0）へスクロール
    if (guideLineIndex === 0) {
      isAutoScrollingRef.current = true;
      clearTimeout(autoScrollTimerRef.current);
      if (isArticleSwitchingRef.current) {
        container.scrollTo({ top: 0, behavior: "instant" as any });
        container.scrollTop = 0;
      } else {
        container.scrollTo({ top: 0, behavior: "smooth" });
      }
      autoScrollTimerRef.current = setTimeout(() => {
        isAutoScrollingRef.current = false;
      }, 250);
      return;
    }

    if (isGuideLineFixed) {
      // 【位置固定モード】: 画面上の指定位置（guideLineFixedRatio、約35%）に現在行が来るよう正確にスクロール
      const targetScrollTop = lineTop - (containerHeight * guideLineFixedRatio);
      const clampedTarget = Math.max(0, targetScrollTop);

      isAutoScrollingRef.current = true;
      clearTimeout(autoScrollTimerRef.current);
      container.scrollTo({
        top: clampedTarget,
        behavior: isArticleSwitchingRef.current ? "instant" as any : "smooth"
      });
      autoScrollTimerRef.current = setTimeout(() => {
        isAutoScrollingRef.current = false;
      }, 250);
    } else {
      // 【通常追従モード】: 画面の上から約38%の位置に現在行が来るよう快適にスクロール
      const targetScrollTop = lineTop - (containerHeight * 0.38);

      const isOutOfView =
        lineTop < currentScrollTop + 40 ||
        lineTop > currentScrollTop + containerHeight - 80;

      if (isOutOfView || Math.abs(currentScrollTop - targetScrollTop) > 70) {
        isAutoScrollingRef.current = true;
        clearTimeout(autoScrollTimerRef.current);
        container.scrollTo({
          top: Math.max(0, targetScrollTop),
          behavior: "smooth"
        });
        autoScrollTimerRef.current = setTimeout(() => {
          isAutoScrollingRef.current = false;
        }, 250);
      }
    }
  }, [guideLineIndex, isGuideBarOpen, visualLines, isGuideLineFixed, guideLineFixedRatio]);

  // 位置固定モード時、ユーザーがマウスホイールやタッチで手動スクロールした際に固定ライン位置にある行を自動同期
  const handlePreviewScroll = useCallback(() => {
    if (!isGuideLineFixed || !isGuideBarOpen || visualLines.length === 0 || !previewRef.current) return;
    if (isAutoScrollingRef.current || isArticleSwitchingRef.current) return;

    const container = previewRef.current;
    // スクロール位置が最上部（先頭付近: scrollTop <= 25）なら、確実に0行目（記事の頭）を維持する
    if (container.scrollTop <= 25) {
      setGuideLineIndex(0);
      return;
    }

    const fixedY = container.scrollTop + (container.clientHeight * guideLineFixedRatio);

    let closestIndex = 0;
    let minDiff = Infinity;
    for (let i = 0; i < visualLines.length; i++) {
      const l = visualLines[i];
      const lineCenter = l.top + l.height / 2;
      const diff = Math.abs(fixedY - lineCenter);
      if (diff < minDiff) {
        minDiff = diff;
        closestIndex = i;
      }
    }

    setGuideLineIndex((prev) => {
      if (prev !== closestIndex) {
        return closestIndex;
      }
      return prev;
    });
  }, [isGuideLineFixed, isGuideBarOpen, visualLines, guideLineFixedRatio]);

  // プレビュー内クリックで画面上のその行にガイドバーを直接ジャンプ移動
  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isGuideBarOpen || visualLines.length === 0) return;

    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return;

    const container = previewRef.current;
    if (!container) return;

    const containerRect = container.getBoundingClientRect();
    const clickY = e.clientY - containerRect.top + container.scrollTop;

    let closestIndex = 0;
    let minDiff = Infinity;

    for (let i = 0; i < visualLines.length; i++) {
      const l = visualLines[i];
      if (clickY >= l.top && clickY <= l.top + l.height) {
        closestIndex = i;
        break;
      }
      const diff = Math.abs(clickY - (l.top + l.height / 2));
      if (diff < minDiff) {
        minDiff = diff;
        closestIndex = i;
      }
    }

    setGuideLineIndex(closestIndex);
  };

  // ガイドライン位置固定トグル（通常追従 ⇔ 画面上固定）
  const toggleGuideLineFixed = () => {
    setIsGuideLineFixed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("cn_guideline_fixed", String(next));
      } catch (_) {}

      if (next) {
        // 現在の行が画面の適正位置（15%〜70%）にあればその位置を固定位置として採用、それ以外は標準35%
        const container = previewRef.current;
        if (container && visualLines[guideLineIndex]) {
          const currentLineTop = visualLines[guideLineIndex].top;
          const currentScrollTop = container.scrollTop;
          const containerHeight = container.clientHeight;
          const currentRatio = (currentLineTop - currentScrollTop) / containerHeight;
          if (currentRatio >= 0.15 && currentRatio <= 0.70) {
            setGuideLineFixedRatio(currentRatio);
            try {
              localStorage.setItem("cn_guideline_fixed_ratio", String(currentRatio));
            } catch (_) {}
          } else {
            setGuideLineFixedRatio(0.35);
            try {
              localStorage.setItem("cn_guideline_fixed_ratio", "0.35");
            } catch (_) {}
          }
        }
        toast("📌 ガイドライン位置固定: ON（画面の固定位置で文章を送ります）");
      } else {
        toast("ガイドライン位置固定: OFF（通常追従モードに戻しました）");
      }
      return next;
    });
  };

  // ガイドライン暗転モードトグル（必要なE列文字以外を暗転 ⇔ 通常表示）
  const toggleGuideLineDimmed = () => {
    setIsGuideLineDimmed(prev => {
      const next = !prev;
      try {
        localStorage.setItem("cn_guideline_dimmed", String(next));
      } catch (_) {}
      toast(next ? "🌙 暗転モード: ON（必要な文字以外を暗転します）" : "暗転モード: OFF（通常表示に戻しました）");
      return next;
    });
  };

  const toggleGuideBar = () => {
    setIsGuideBarOpen(prev => {
      const nextVal = !prev;
      try {
        localStorage.setItem("cn_guidebar_open", String(nextVal));
      } catch (_) {}
      if (nextVal) {
        if (!activeId) {
          const { groups, sortedFolders } = getCategorizedNotes();
          for (const f of sortedFolders) {
            if (groups[f] && groups[f].length > 0) {
              setActiveId(groups[f][0].id);
              break;
            }
          }
        }
        setMode("preview");
        setGuideLineIndex(0);
        setTimeout(() => updateVisualLines(), 80);
        toast("📖 ガイドバーを開始しました");
      } else {
        toast("ガイドバーを終了しました");
      }
      return nextVal;
    });
  };

  // Touch event coordinates for mobile article/note navigation
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // ConfirmModal State
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: "primary" | "danger" | "success";
    onConfirm: () => void;
    onCancel?: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const showConfirm = (params: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: "primary" | "danger" | "success";
    onConfirm: () => void;
    onCancel?: () => void;
  }) => {
    setConfirmState({
      isOpen: true,
      title: params.title,
      message: params.message,
      confirmText: params.confirmText,
      cancelText: params.cancelText,
      variant: params.variant,
      onConfirm: () => {
        params.onConfirm();
        setConfirmState(prev => ({ ...prev, isOpen: false }));
      },
      onCancel: () => {
        if (params.onCancel) {
          params.onCancel();
        }
        setConfirmState(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  // 除外キーワード
  const [excludedKeywords, setExcludedKeywords] = useState<string[]>([]);

  const handleExcludeKeyword = (kw: string) => {
    const updated = Array.from(new Set([...excludedKeywords, kw]));
    setExcludedKeywords(updated);
    localStorage.setItem("cn_excluded_keywords", JSON.stringify(updated));
    toast(`キーワード 「${kw}」 を除外しました`);
  };

  const handleIncludeKeyword = (kw: string) => {
    const updated = excludedKeywords.filter(k => k.toLowerCase() !== kw.toLowerCase());
    setExcludedKeywords(updated);
    localStorage.setItem("cn_excluded_keywords", JSON.stringify(updated));
    toast(`キーワード 「${kw}」 の除外を解除しました`);
  };

  // 除外カテゴリ (バブル Y軸用)
  const [excludedCategories, setExcludedCategories] = useState<string[]>([]);

  const handleExcludeCategory = (cat: string) => {
    const updated = Array.from(new Set([...excludedCategories, cat]));
    setExcludedCategories(updated);
    localStorage.setItem("cn_excluded_categories", JSON.stringify(updated));
    toast(`カテゴリ 「${cat}」 を除外しました`);
  };

  const handleIncludeCategory = (cat: string) => {
    const updated = excludedCategories.filter(c => c.toLowerCase() !== cat.toLowerCase());
    setExcludedCategories(updated);
    localStorage.setItem("cn_excluded_categories", JSON.stringify(updated));
    toast(`カテゴリ 「${cat}」 の除外を解除しました`);
  };

  const [isExportCollapsed, setIsExportCollapsed] = useState(() => {
    try {
      const stored = localStorage.getItem("cn_export_collapsed");
      return stored ? JSON.parse(stored) : false;
    } catch {
      return false;
    }
  });

  const toggleExportCollapsed = () => {
    const newVal = !isExportCollapsed;
    setIsExportCollapsed(newVal);
    localStorage.setItem("cn_export_collapsed", JSON.stringify(newVal));
  };

  // Refs for element sizing
  const editorRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!activeImgToolbarKey) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest && t.closest("[data-img-toolbar]")) return;
      // ツールバーを閉じるタップが、そのまま画像クリック（編集画面へ移動）にならないようにする
      suppressImgClickRef.current = true;
      window.setTimeout(() => { suppressImgClickRef.current = false; }, 400);
      setActiveImgToolbarKey(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [activeImgToolbarKey]);
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const localSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLocalSaveRef = useRef<{ notes: Note[]; activeId: string | null } | null>(null);

  const [themeMode, setThemeMode] = useState<"novel" | "dark">(() => {
    try {
      return (localStorage.getItem("cn_theme_mode") as "novel" | "dark") || "novel";
    } catch {
      return "novel";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("cn_theme_mode", themeMode);
    } catch {}
    if (themeMode === "novel") {
      document.body.classList.add("novel-paper-theme");
      document.body.classList.remove("dark-theme");
      document.documentElement.classList.add("novel-paper-theme");
      document.documentElement.classList.remove("dark-theme");
      document.documentElement.style.backgroundColor = "#f4ecd8";
      document.body.style.backgroundColor = "#f4ecd8";
    } else {
      document.body.classList.remove("novel-paper-theme");
      document.body.classList.add("dark-theme");
      document.documentElement.classList.remove("novel-paper-theme");
      document.documentElement.classList.add("dark-theme");
      document.documentElement.style.backgroundColor = "#0d1117";
      document.body.style.backgroundColor = "#0d1117";
    }
  }, [themeMode]);

  const [folderColumnSource, setFolderColumnSource] = useState<"D" | "N">(() => {
    try {
      return (localStorage.getItem("cn_folder_column_source") as "D" | "N") || "D";
    } catch {
      return "D";
    }
  });

  const handleFolderColumnChange = (col: "D" | "N") => {
    setFolderColumnSource(col);
    try {
      localStorage.setItem("cn_folder_column_source", col);
    } catch {}
    toast(col === "D" ? "フォルダリストを「D列（カテゴリ・タグ）」基準に切り替えました ✦" : "フォルダリストを「N列（14列目）」基準に切り替えました ✦");
  };

  const getFolder = (note: Note) => {
    if (folderColumnSource === "N") {
      return getFolderFromColumnN(note);
    }
    return getFolderFromKeywords(note.keywords);
  };

  // Local Saving (Dual-layer persistence via IndexedDB and LocalStorage)
  const flushLocalSave = () => {
    if (localSaveTimerRef.current) {
      clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    if (pendingLocalSaveRef.current) {
      const { notes: latestNotes, activeId: latestActiveId } = pendingLocalSaveRef.current;
      pendingLocalSaveRef.current = null;
      saveNotesLocally(latestNotes, latestActiveId).catch(() => {});
    }
  };

  const triggerLocalSave = (updatedNotes: Note[], activeNoteId: string | null) => {
    if (localSaveTimerRef.current) {
      clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    pendingLocalSaveRef.current = null;
    notesRef.current = updatedNotes;
    saveNotesLocally(updatedNotes, activeNoteId).catch(() => {});
  };

  const scheduleDelayedLocalSave = (updatedNotes: Note[], activeNoteId: string | null) => {
    notesRef.current = updatedNotes;
    pendingLocalSaveRef.current = { notes: updatedNotes, activeId: activeNoteId };
    if (localSaveTimerRef.current) clearTimeout(localSaveTimerRef.current);
    localSaveTimerRef.current = setTimeout(() => {
      localSaveTimerRef.current = null;
      if (pendingLocalSaveRef.current) {
        const { notes: latestNotes, activeId: latestActiveId } = pendingLocalSaveRef.current;
        pendingLocalSaveRef.current = null;
        saveNotesLocally(latestNotes, latestActiveId).catch(() => {});
      }
    }, 400);
  };

  // Toast Helper
  const toast = (msg: string, durationMs?: number) => {
    setToastMessage(msg);
    const time = durationMs || (msg.includes("\n") || msg.length > 50 ? 5000 : 2500);
    setTimeout(() => setToastMessage(""), time);
  };

  const [ttsLogs, setTtsLogs] = useState<string[]>([]);
  const [isTtsDebugOpen, setIsTtsDebugOpen] = useState(true);
  const [showTtsDebugLog, setShowTtsDebugLog] = useState<boolean>(() => {
    return typeof window !== "undefined" && localStorage.getItem("cn_show_tts_log") === "true";
  });

  const logTts = (msg: string, durationMs?: number) => {
    const timeStr = new Date().toLocaleTimeString();
    const entry = `[${timeStr}] ${msg}`;
    setTtsLogs(prev => [entry, ...prev].slice(0, 100));
    // デバッグログ表の表示がONの場合のみトースト表示（OFFの場合は画面をログで邪魔しない）
    if (showTtsDebugLog) {
      toast(msg, durationMs);
    }
  };

  // 記事閲覧エリアの文字幅トグル（4段階循環: 1広 1/4 → 2中 2/4 → 3狭 3/4 → 4最狭 4/4）
  const cycleContentWidth = () => {
    setContentWidthLevel((prev) => {
      const next = (prev >= 4 ? 1 : prev + 1) as ContentWidthLevel;
      try {
        localStorage.setItem("cn_content_width_level", String(next));
      } catch (_) {}
      toast(`文字幅: ${CONTENT_WIDTH_CONFIG[next].label} (${CONTENT_WIDTH_CONFIG[next].fraction}) に変更しました ✦`);
      return next;
    });
  };

  // E列記事本文のフォントサイズ変更ハンドラ（基準サイズ ±10pt）
  const changeArticleFontSize = (delta: number) => {
    setArticleFontDelta((prev) => {
      const next = Math.max(-10, Math.min(10, prev + delta));
      try {
        localStorage.setItem("cn_article_font_delta", String(next));
      } catch (_) {}
      const sign = next > 0 ? `+${next}` : next === 0 ? "±0" : `${next}`;
      toast(`記事フォント: ${sign}pt に変更しました ✦`);
      return next;
    });
  };

  const resetArticleFontSize = () => {
    setArticleFontDelta(0);
    try {
      localStorage.setItem("cn_article_font_delta", "0");
    } catch (_) {}
    toast("記事フォント: 標準サイズ (±0pt) にリセットしました ✦");
  };

  const copyToClipboard = async (text: string, successMsg: string = "コピーしました ✦") => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast(successMsg);
        return true;
      }
      throw new Error("Clipboard API unavailable");
    } catch (e) {
      console.warn("Clipboard writeText failed, falling back to execCommand", e);
      try {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        textArea.style.top = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const successful = document.execCommand("copy");
        document.body.removeChild(textArea);
        if (successful) {
          toast(successMsg);
          return true;
        }
      } catch (err) {
        console.error("execCommand copy failed", err);
      }
      toast("コピーに失敗しました。お手数ですが手動でコピーしてください。");
      return false;
    }
  };
   const apiPost = async (body: any) => {
    const rawUrl = getApiUrl();
    const url = sanitizeGasUrl(rawUrl);
    if (!url || url.includes("YOUR_")) throw new Error("API URL is unconfigured.");
    
    // GAS URLの形式チェック
    if (!url.startsWith("https://script.google.com/macros/s/") || !url.endsWith("/exec")) {
      console.warn("GAS URL format may be invalid:", url);
    }

    const targetSheetName = localStorage.getItem("cn_gas_sheet_name");
    if (targetSheetName && targetSheetName.trim() !== "") {
      if (!body.sheetName) {
        body.sheetName = targetSheetName.trim();
      }
    }
    const targetSsUrl = localStorage.getItem("cn_gas_target_ss_url");
    if (targetSsUrl && targetSsUrl.trim() !== "") {
      if (!body.targetSsUrl) {
        body.targetSsUrl = targetSsUrl.trim();
      }
    }
    
    return await fetchGasPost(url, body);
  };

  // 学習専用API呼び出し関数 (ノート用URLやシート名と混同しない独立実装)
  const learningApiPost = async (body: any) => {
    const rawUrl = getApiUrl();
    const url = sanitizeGasUrl(rawUrl);
    if (!url || url.includes("YOUR_")) throw new Error("API URL is unconfigured.");
    
    // GAS URLの形式チェック
    if (!url.startsWith("https://script.google.com/macros/s/") || !url.endsWith("/exec")) {
      console.warn("GAS URL format may be invalid:", url);
    }

    // 学習用スプレッドシートURLを専用パラメータ learningSpreadsheetUrl として付与
    const learningSpreadsheetUrl = localStorage.getItem("cn_learning_spreadsheet_url");
    if (learningSpreadsheetUrl && learningSpreadsheetUrl.trim() !== "") {
      if (!body.learningSpreadsheetUrl) {
        body.learningSpreadsheetUrl = learningSpreadsheetUrl.trim();
      }
    }
    // ノート用の cn_gas_sheet_name や cn_gas_target_ss_url は混同防止のため付与しない

    return await fetchGasPost(url, body);
  };

  // 深掘り判断・分析・振り返り専用API呼び出し関数
  const deepDiveApiPost = async (body: any) => {
    const rawUrl = getApiUrl();
    const url = sanitizeGasUrl(rawUrl);
    if (!url || url.includes("YOUR_")) throw new Error("GAS WebアプリURLが設定されていません。設定画面 ⚙ からURLを入力してください。");
    const ssUrl = localStorage.getItem("cn_deep_dive_spreadsheet_url");
    if (ssUrl && ssUrl.trim() !== "" && !body.deepDiveSpreadsheetUrl) {
      body.deepDiveSpreadsheetUrl = ssUrl.trim();
    }
    return await fetchGasPost(url, body);
  };

  const apiGet = async (action: string) => {
    const rawUrl = getApiUrl();
    const url = sanitizeGasUrl(rawUrl);
    if (!url || url.includes("YOUR_")) throw new Error("API URL is unconfigured.");
    
    const params: Record<string, string> = { action };
    const sheetName = localStorage.getItem("cn_gas_sheet_name");
    if (sheetName && sheetName.trim() !== "") {
      params.sheetName = sheetName.trim();
    }
    const targetSsUrl = localStorage.getItem("cn_gas_target_ss_url");
    if (targetSsUrl && targetSsUrl.trim() !== "") {
      params.targetSsUrl = targetSsUrl.trim();
    }
    
    // 他の機能（強制アップロード・個別保存等）で安定して動作している POST 方式を最優先
    try {
      return await fetchGasPost(url, params);
    } catch (postErr) {
      console.warn("apiGet via POST failed, trying GET fallback:", postErr);
      return await fetchGasGet(url, params);
    }
  };

  // Set visual status
  const updateSyncStatus = (status: "synced" | "syncing" | "offline" | "error", label: string) => {
    setSyncStatus(status);
    setSyncLabel(label);
  };

  // Sync pull & push logic (supports background startup sync)
  const syncFromServer = async (isBackground = false) => {
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("YOUR_GAS_URL")) {
      updateSyncStatus("offline", "GAS未設定");
      return; // Added missing return to prevent immediately starting API requests
    }
    updateSyncStatus("syncing", isBackground ? "自動同期中..." : "同期中...");
    
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    // 同期開始前にローカルの未保存内容（追記・入力中テキスト）があれば先行アップロードフラッシュ
    if (hasPendingSave) {
      setHasPendingSave(false);
      const active = getActiveNote();
      if (active) {
        try {
          await pushNoteToServer(active, false);
        } catch (flushErr) {
          console.warn("Pre-sync note flush error:", flushErr);
        }
      }
    }

    try {
      const targetSheet = localStorage.getItem("cn_gas_sheet_name") || "Notes";
      const data = await apiGet("getNotes");
      if (data.error) throw new Error(data.error);

      if (data.notes) {
        if (data.sheetName === undefined) {
           throw new Error("⚠️ GASのコードが古いため、別シートの指定が無視されました。「設定⚙」の「📋 最新GASコードをコピー」から新しいコードをGASに貼り付けて【新しいデプロイ】を行ってください。");
        } else if (data.sheetName !== targetSheet) {
           throw new Error(`⚠️ GAS側で読み込まれたシート（${data.sheetName}）が指定したシート（${targetSheet}）と異なります。GASの【新しいデプロイ】が正しく行われているか確認してください。`);
        }

        const serverNotes: Note[] = data.notes.map(normalizeNoteItem);
        const mergedMap: { [id: string]: Note } = {};
        const rowIndexMap: { [rowIndex: number]: string } = {};

        // Map server notes by id and rowIndex
        serverNotes.forEach(n => {
          mergedMap[n.id] = n;
          if (n.rowIndex) {
            rowIndexMap[n.rowIndex] = n.id;
          }
        });

        let localHasNewerUpdates = false;
        // Use dynamically updated notesRef instead of stale capture to preserve newly imported notes
        const currentLocalNotes = notesRef.current;
        currentLocalNotes.forEach(localNote => {
          // Check matching server note by ID or by rowIndex
          let matchedServerId = localNote.id;
          if (!mergedMap[matchedServerId] && localNote.rowIndex && rowIndexMap[localNote.rowIndex]) {
            matchedServerId = rowIndexMap[localNote.rowIndex];
          }

          const serverNote = mergedMap[matchedServerId];
          if (!serverNote) {
            mergedMap[localNote.id] = localNote;
            localHasNewerUpdates = true;
          } else {
            // Check if server note or local note has newer/appended content in Column E
            const serverE = (serverNote.summary || serverNote.content || "").trim();
            const localE = (localNote.content || localNote.summary || "").trim();

            if (serverE !== localE) {
              if (serverE.includes(localE)) {
                // スプレッドシート側（E列）に直接追記・加筆された場合: シート側の最新内容を優先採用
                mergedMap[matchedServerId] = {
                  ...localNote,
                  ...serverNote,
                  id: serverNote.id || localNote.id,
                  rowIndex: serverNote.rowIndex || localNote.rowIndex,
                  content: serverNote.content || serverNote.summary,
                  summary: serverNote.summary || serverNote.content,
                  updatedAt: Math.max(serverNote.updatedAt || 0, localNote.updatedAt || 0)
                };
              } else if (localE.includes(serverE)) {
                // Webアプリ側で追記・加筆された場合: ローカル内容を保持してスプレッドシートへ同期
                mergedMap[matchedServerId] = {
                  ...serverNote,
                  ...localNote,
                  id: serverNote.id || localNote.id,
                  rowIndex: serverNote.rowIndex || localNote.rowIndex,
                  content: localNote.content,
                  summary: localNote.content,
                  updatedAt: localNote.updatedAt
                };
                localHasNewerUpdates = true;
              } else if (localNote.updatedAt > (serverNote.updatedAt || 0)) {
                // ローカル更新日時がより新しい場合
                mergedMap[matchedServerId] = {
                  ...serverNote,
                  ...localNote,
                  id: serverNote.id || localNote.id,
                  rowIndex: serverNote.rowIndex || localNote.rowIndex,
                  content: localNote.content,
                  summary: localNote.content,
                  updatedAt: localNote.updatedAt
                };
                localHasNewerUpdates = true;
              } else {
                // サーバー更新日時がより新しい場合
                mergedMap[matchedServerId] = {
                  ...localNote,
                  ...serverNote,
                  id: serverNote.id || localNote.id,
                  rowIndex: serverNote.rowIndex || localNote.rowIndex,
                  content: serverNote.content || serverNote.summary,
                  summary: serverNote.summary || serverNote.content,
                  updatedAt: serverNote.updatedAt
                };
              }
            } else {
              // 内容同一: メタデータを安全に統合
              mergedMap[matchedServerId] = {
                ...serverNote,
                ...localNote,
                id: serverNote.id || localNote.id,
                rowIndex: serverNote.rowIndex || localNote.rowIndex,
                content: localNote.content || serverNote.content,
                summary: localNote.summary || serverNote.summary,
                updatedAt: Math.max(serverNote.updatedAt || 0, localNote.updatedAt || 0)
              };
            }
          }
        });

        const mergedList = Object.values(mergedMap).map(normalizeNoteItem);
        
        notesRef.current = mergedList;
        setNotes(mergedList);
        triggerLocalSave(mergedList, activeId);
        
        // バックグラウンド自動同期時はスプレッドシート全体の全消去・全上書き(saveAll)を行わない
        // 手動同期でかつローカルに新規・更新ノートが存在する場合のみsaveAllを呼び出す
        if (localHasNewerUpdates && !isBackground) {
          updateSyncStatus("syncing", "サーバーとアップロード同期中...");
          await apiPost({ action: "saveAll", notes: mergedList });
        }

        updateSyncStatus("synced", "同期済");
        if (isBackground) {
          toast(`スプレッドシートから最新データ（全${serverNotes.length}件）を自動同期しました ✦`);
        } else {
          toast("サーバーと同期が完了しました ✦");
        }
      }
    } catch (e: any) {
      updateSyncStatus("error", "エラー");
      if (!isBackground) {
        toast("同期エラー: " + e.message);
        throw e;
      } else {
        console.warn("Background auto-sync failed:", e);
      }
    }
  };

  const forceUploadToServer = async () => {
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("YOUR_GAS_URL")) {
      throw new Error("GASのウェブアプリURLが未設定です。設定画面から設定してください。");
    }
    updateSyncStatus("syncing", "強制保存中...");
    try {
      const currentLocalNotes = notesRef.current;
      const res = await apiPost({ action: "saveAll", notes: currentLocalNotes });
      if (res && res.error) throw new Error(res.error);
      
      updateSyncStatus("synced", "同期済");
      toast("ローカルを「最新」として、スプレッドシートへ全件強制上書き保存しました ✦");
    } catch (e: any) {
      updateSyncStatus("error", "エラー");
      toast("アップロード失敗: " + e.message);
      throw e;
    }
  };

  const forceDownloadFromServer = async () => {
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("YOUR_GAS_URL")) {
      throw new Error("GASのウェブアプリURLが未設定です。設定画面から設定してください。");
    }
    updateSyncStatus("syncing", "ダウンロード中...");
    try {
      const targetSheet = localStorage.getItem("cn_gas_sheet_name") || "Notes";
      const data = await apiGet("getNotes");
      if (data && data.error) throw new Error(data.error);
      
      // 古いGASスクリプトかどうかのチェック
      if (data && data.notes) {
        if (data.sheetName === undefined) {
           throw new Error("⚠️ GASのコードが古いため、別シートの指定が無視されました。「設定⚙」の「📋 最新GASコードをコピー」から新しいコードをGASに貼り付けて【新しいデプロイ】を行ってください。");
        } else if (data.sheetName !== targetSheet) {
           throw new Error(`⚠️ GAS側で読み込まれたシート（${data.sheetName}）が指定したシート（${targetSheet}）と異なります。GASの【新しいデプロイ】が正しく行われているか確認してください。`);
        }

        const serverNotes: Note[] = data.notes.map(normalizeNoteItem);
        setNotes(serverNotes);
        if (serverNotes.length > 0) {
          setActiveId(serverNotes[0].id);
        } else {
          setActiveId(null);
        }
        triggerLocalSave(serverNotes, serverNotes[0]?.id || null);
        updateSyncStatus("synced", "同期済");
        toast(`シート「${data.sheetName}」から全${serverNotes.length}件をダウンロードし、ローカルを完全上書きしました ✦`);
      } else {
        throw new Error("スプレッドシートにデータが見つかりませんでした。");
      }
    } catch (e: any) {
      updateSyncStatus("error", "エラー");
      toast("ダウンロード失敗: " + e.message);
      throw e;
    }
  };

  const handleSyncExternalSources = async (options: { 
    raindrop: boolean; 
    drive: boolean; 
    driveSourceFolder?: string;
    driveProcessedFolder?: string;
    persona?: string; 
    syncPrompt?: string; 
    weeklyReportPrompt?: string; 
    targetSheetName?: string;
    targetSsUrl?: string;
    createBatchDigest?: boolean;
    generateNewsDraft?: boolean;
    autoReloadApp?: boolean;
  }) => {
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("YOUR_GAS_URL")) {
      throw new Error("GASのウェブアプリURLが未設定です。「設定⚙」からWebアプリURLを設定してください。");
    }
    updateSyncStatus("syncing", "外部データ取り込み中...");
    try {
      const targetSheet = (options.targetSheetName && options.targetSheetName.trim()) 
        ? options.targetSheetName.trim() 
        : (localStorage.getItem("cn_external_sync_sheet_name") || localStorage.getItem("cn_gas_sheet_name") || "Notes");

      const res = await apiPost({ 
        action: "syncExternalSources", 
        options, 
        sheetName: targetSheet,
        targetSsUrl: options.targetSsUrl
      });
      if (!res || !res.success) {
        throw new Error(res?.error || "外部データの取得に失敗しました");
      }

      updateSyncStatus("synced", "同期済");
      return res;
    } catch (e: any) {
      updateSyncStatus("error", "エラー");
      toast("外部取り込みエラー: " + e.message);
      throw e;
    }
  };

  const pushNoteToServer = async (note: Note, isExplicit = false) => {
    if (!isExplicit && !autoSyncRef.current) {
      setHasPendingSave(false);
      return;
    }
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("YOUR_GAS_URL")) {
      setHasPendingSave(false);
      if (isExplicit) {
        toast("GASのURLが設定されていません。「設定⚙」からURLを入力してください。");
      }
      return;
    }

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setHasPendingSave(false);
    setIsSavingNote(true);
    updateSyncStatus("syncing", "保存中...");
    try {
      const finalContent = (note.content !== undefined && note.content !== null) ? note.content : (note.summary || "");
      const noteToSave: Note = {
        ...note,
        summary: finalContent,
        content: finalContent,
      };
      const res = await apiPost({ action: "saveNote", note: noteToSave });
      if (res && res.error) {
        throw new Error(res.error);
      }
      // サーバーから返却された最新の rowIndex, id, updatedAt をローカルノートに反映
      if (res && (res.action === "updated" || res.action === "created")) {
        setNotes(prev => {
          const updatedList = prev.map(n => {
            if (n.id === note.id || (res.id && n.id === res.id)) {
              return {
                ...n,
                id: res.id || n.id,
                rowIndex: res.rowIndex || n.rowIndex,
                updatedAt: res.updatedAt || n.updatedAt || Date.now(),
              };
            }
            return n;
          });
          triggerLocalSave(updatedList, activeId);
          return updatedList;
        });
      }
      setIsSavingNote(false);
      updateSyncStatus("synced", "同期済");
      if (isExplicit) {
        toast("スプレッドシートに即時反映しました ✦");
      }
    } catch (err: any) {
      setIsSavingNote(false);
      updateSyncStatus("error", "保存エラー");
      if (isExplicit) {
        toast("保存エラー: " + (err.message || "通信に失敗しました"));
      } else {
        console.error("Auto-sync pushNoteToServer failed:", err);
      }
    }
  };

  const pushDeleteToServer = async (id: string) => {
    if (!autoSyncRef.current) return;
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("YOUR_GAS_URL")) return;
    try {
      await apiPost({ action: "deleteNote", id });
    } catch {}
  };

  // Initialize and Boot (Restores from IndexedDB/LocalStorage, handles background auto-sync and mobile lifecycle)
  useEffect(() => {
    let isMounted = true;

    const bootStorage = async () => {
      let loadedNotes: Note[] = [];

      // 1. Synchronous attempt from localStorage for immediate flicker-free display
      try {
        const stored = localStorage.getItem(LS_KEY);
        const lastActiveId = localStorage.getItem("cn_last_active_id");
        if (stored) {
          const data = JSON.parse(stored);
          if (data && data.notes && Array.isArray(data.notes) && data.notes.length > 0) {
            loadedNotes = data.notes.map(normalizeNoteItem);
            setNotes(loadedNotes);
            // 初期画面はダッシュボード（activeId: null）
          }
        }
      } catch (e) {}

      // 2. Asynchronous check in IndexedDB (primary source with no 5MB quota limit)
      try {
        const idbData = await loadNotesLocally();
        if (isMounted && idbData && idbData.notes && Array.isArray(idbData.notes) && idbData.notes.length > 0) {
          if (loadedNotes.length === 0 || idbData.notes.length >= loadedNotes.length) {
            const normalized = idbData.notes.map(normalizeNoteItem);
            setNotes(normalized);
            loadedNotes = normalized;
            // 初期画面はダッシュボード（activeId: null）
          }
        }
      } catch (e) {}

      // If no notes exist at all (first-time visitor), seed a helpful sample note showcasing chemical equations
      if (isMounted && loadedNotes.length === 0) {
        const sampleNote: Note = {
          id: `note-${Date.now()}`,
          title: "化学反応式とノート機能",
          content: `# 化学反応式のレンダリング例

ObsidianライクなMarkdown内で、化学反応式や化学式が自動的に美しく整形されます。

## 1. 硝酸の生成反応
$\\mathrm{NO_2 + OH \\rightarrow HNO_3}$ （硝酸）

## 2. 係数を含む反応式
$\\mathrm{2H_2 + O_2 \\rightarrow 2H_2O}$ （水の生成）

## 3. 代表的な化学式とイオン
- 水: $\\mathrm{H_2O}$
- 二酸化炭素: $\\mathrm{CO_2}$
- 二酸化硫黄: $\\mathrm{SO_2}$
- 二酸化窒素: $\\mathrm{NO_2}$
- 硝酸: $\\mathrm{HNO_3}$
- アンモニウムイオン: $\\mathrm{NH_4^+}$
- 硫酸イオン: $\\mathrm{SO_4^{2-}}$
- 炭酸カルシウム: $\\mathrm{CaCO_3}$

## 4. 可逆反応（化学平衡）
$\\mathrm{N_2 + 3H_2 \\rightleftharpoons 2NH_3}$ （アンモニア合成）

## 5. 通常の数学LaTeX数式との両立
数学の数式はKaTeXによって適切にレンダリングされます：
$E = mc^2$
$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$

## 6. Markdown記法と装飾のネスト
- **太字** と *斜体*、そして \`inline code\`
- **塩素原子（\`Cl\`）** や **硝酸分子（\`HNO3\`）** のように太字内のコード記法も正しく解析されます。
- [リンク表記](https://ja.wikipedia.org/wiki/化学反応式)
- > これは引用文ブロックです。Markdown記法をそのまま保持し、プレビューモードで美しくレンダリングされます。
`,
          keywords: "化学反応式, 硝酸, LaTeX",
          summary: "化学反応式（下付き文字、矢印、係数、イオン電荷、説明タグ）と通常数式の両立レンダリング",
          sourceUrl: "",
          columnN: "化学",
          dateStr: formatDateStr(Date.now()),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setNotes([sampleNote]);
        // 初期画面はダッシュボード（activeId: null）
        triggerLocalSave([sampleNote], null);
      }

      // 3. Ensure autoSync state is synchronized from IndexedDB if localStorage was cleared on mobile
      try {
        const idbAutoSync = await loadAutoSyncPreferenceAsync();
        if (isMounted && idbAutoSync !== null && idbAutoSync !== autoSyncRef.current) {
          setAutoSync(idbAutoSync);
          autoSyncRef.current = idbAutoSync;
        }
      } catch (e) {}

      // 4. If autoSync is ON and GAS API URL is configured:
      // Automatically pull latest notes from Google Sheets in the background!
      const currentAutoSync = autoSyncRef.current;
      const gasUrl = getApiUrl();
      if (currentAutoSync && gasUrl && !gasUrl.includes("YOUR_") && !gasUrl.includes("YOUR_GAS_URL")) {
        setTimeout(() => {
          if (isMounted) {
            syncFromServer(true).catch(() => {});
          }
        }, 600);
      }
    };

    bootStorage();

    setFilterStartDate(localStorage.getItem("cn_filter_start_date") || "");
    setFilterEndDate(localStorage.getItem("cn_filter_end_date") || "");
    
    try {
      const storedEx = localStorage.getItem("cn_excluded_keywords");
      if (storedEx) {
        setExcludedKeywords(JSON.parse(storedEx));
      }
    } catch (ex) {}

    try {
      const storedCat = localStorage.getItem("cn_excluded_categories");
      if (storedCat) {
        setExcludedCategories(JSON.parse(storedCat));
      }
    } catch (ex) {}

    // Mobile screen close / app switch lifecycle handler:
    // 1. Flush any pending note edits immediately when the user closes their phone screen or switches tabs
    // 2. Automatically sync latest notes from Google Sheets when returning to the app so restarting is never required!
    let lastResumeSyncTime = 0;
    const triggerForegroundSync = () => {
      const now = Date.now();
      // Throttle foreground sync to at most once every 10 seconds to avoid spamming GAS API
      if (now - lastResumeSyncTime < 10000) return;
      lastResumeSyncTime = now;
      const gasUrl = getApiUrl();
      if (autoSyncRef.current && gasUrl && !gasUrl.includes("YOUR_") && !gasUrl.includes("YOUR_GAS_URL")) {
        syncFromServer(true).catch(() => {});
      }
    };

    const handleVisibilityOrPageHide = () => {
      if (document.visibilityState === "hidden") {
        flushLocalSave();
        if (saveTimerRef.current) {
          flushPendingSave(false);
        }
      } else if (document.visibilityState === "visible") {
        triggerForegroundSync();
      }
    };

    const handleWindowFocus = () => {
      triggerForegroundSync();
    };

    document.addEventListener("visibilitychange", handleVisibilityOrPageHide);
    window.addEventListener("pagehide", handleVisibilityOrPageHide);
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      isMounted = false;
      document.removeEventListener("visibilitychange", handleVisibilityOrPageHide);
      window.removeEventListener("pagehide", handleVisibilityOrPageHide);
      window.removeEventListener("focus", handleWindowFocus);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (localSaveTimerRef.current) clearTimeout(localSaveTimerRef.current);
    };
  }, []);

  // Reset AI analysis panel & reading guide position when active note changes
  useEffect(() => {
    setAiResults(null);
    setAiPanelOpen(false);
    setGuideLineIndex(0);
  }, [activeId]);

  // 設定モーダルが閉じたときに音声読み上げ速度を同期
  useEffect(() => {
    if (!isSettingsOpen) {
      const v = parseFloat(localStorage.getItem("cn_tts_speed") || "1.2");
      if (!isNaN(v)) setTtsSpeed(v);
    }
  }, [isSettingsOpen]);

  // 読書ガイドバーの対象行が変更されたら、スムーズに画面中央へスクロール
  useEffect(() => {
    if (!isGuideBarOpen) return;
    const targetEl = document.getElementById(`guide-line-${guideLineIndex}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [guideLineIndex, isGuideBarOpen, activeId]);

  const loadDefaultNotes = () => {
    const fresh: Note[] = [];
    setNotes(fresh);
    setActiveId(null);
  };

  const getActiveNote = (): Note | undefined => {
    return notes.find(n => n.id === activeId);
  };

  // CRUD Core functions
  const handleCreateNote = (titleInput: string = "", bodyContent: string = "", keywordMetadata: string = "") => {
    const formattedTitle = (titleInput.trim() || `新規ノート`).replace(/^#\s*/, "");
    
    // Check duplicates to prevent conflicts
    const duplicate = notes.find(n => n.title.toLowerCase() === formattedTitle.toLowerCase());
    if (duplicate) {
      setActiveId(duplicate.id);
      setMode("preview");
      return;
    }

    const contentVal = bodyContent || `# ${formattedTitle}\n\n`;

    const newN: Note = {
      id: Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
      title: formattedTitle,
      content: contentVal,
      summary: contentVal, // E列用に同期
      keywords: keywordMetadata,
      sourceUrl: "",
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    const nextList = [newN, ...notes];
    setNotes(nextList);
    setActiveId(newN.id);
    setMode("preview");
    triggerLocalSave(nextList, newN.id);
    pushNoteToServer(newN);
    setAiPanelOpen(false);
  };

  const handleCreateNoteFromExternal = (title: string, content: string, folder: string, sourceUrl: string, timestamp?: number): Note => {
    const f = folder ? folder.trim() : "";
    const newN: Note = {
      id: Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
      title: title,
      content: content,
      summary: content, // E列用に同期
      keywords: f,
      columnN: f,
      sourceUrl: sourceUrl || "",
      createdAt: timestamp || Date.now(),
      updatedAt: Date.now()
    };

    const nextList = [newN, ...notes];
    setNotes(nextList);
    setActiveId(newN.id);
    setMode("preview");
    triggerLocalSave(nextList, newN.id);
    pushNoteToServer(newN);
    setAiPanelOpen(false);
    return newN;
  };

  const handleBatchUpgradeNotes = (batchList: Note[], overwrite = false) => {
    const applyUpgrade = (finalUpdatedRange: Note[]) => {
      setNotes(finalUpdatedRange);
      if (finalUpdatedRange.length > 0) {
        setActiveId(finalUpdatedRange[0].id);
      }
      triggerLocalSave(finalUpdatedRange, finalUpdatedRange[0]?.id || null);

      // Auto-save/sync to Google Sheet if API is set up and autoSync is enabled
      if (autoSyncRef.current) {
        const url = getApiUrl();
        if (url && !url.includes("YOUR_") && !url.includes("YOUR_GAS_URL")) {
          apiPost({ action: "saveAll", notes: finalUpdatedRange })
            .then(() => toast("Googleスプレッドシートに同期・保存しました"))
            .catch((e) => console.error("Auto GAS sync error", e));
        }
      }
    };

    if (overwrite) {
      showConfirm({
        title: "すべてのノートを上書きしてインポートしますか？",
        message: `【警告】現在アプリ内に保存されているすべてのノート（${notes.length}件）が【完全に削除】され、インポートした新しい${batchList.length}件のノートのみに置き換わります（現在のノートは消去されます）。この操作は取り消せません。本当に実行しますか？`,
        confirmText: "丸ごと上書きする",
        cancelText: "キャンセル",
        variant: "danger",
        onConfirm: () => {
          const finalUpdatedRange = [...batchList].sort((a, b) => b.updatedAt - a.updatedAt);
          applyUpgrade(finalUpdatedRange);
        }
      });
    } else {
      const nextList = [...batchList, ...notes];
      
      // Filter duplicates
      const uniqueListMap: { [id: string]: Note } = {};
      nextList.forEach(item => {
        uniqueListMap[item.id] = item;
      });

      const finalUpdatedRange = Object.values(uniqueListMap).sort((a, b) => b.updatedAt - a.updatedAt);
      applyUpgrade(finalUpdatedRange);
    }
  };

  const handleDeleteNote = (id: string, event: React.MouseEvent) => {
    event.stopPropagation();
    
    const targetNote = notes.find(n => n.id === id);
    const title = targetNote ? `「${targetNote.title}」` : "このノート";

    showConfirm({
      title: "ノートの削除",
      message: `${title} を削除しますか？この操作は取り消せません。`,
      confirmText: "削除する",
      cancelText: "キャンセル",
      variant: "danger",
      onConfirm: () => {
        const nextList = notes.filter(n => n.id !== id);
        setNotes(nextList);
        setBookmarks(prev => prev.filter(b => b.noteId !== id));
        
        let nextActiveId = activeId;
        if (activeId === id) {
          nextActiveId = nextList[0]?.id || null;
          setActiveId(nextActiveId);
        }

        triggerLocalSave(nextList, nextActiveId);
        pushDeleteToServer(id);
        setAiPanelOpen(false);
        toast("ノートを削除しました");
      }
    });
  };

  // Editor Change functions
  const scheduleDelayedSave = (note: Note) => {
    setHasPendingSave(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      pushNoteToServer(note, false);
    }, 800);
  };

  const flushPendingSave = async (isExplicit = false) => {
    flushLocalSave();
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const active = getActiveNote();
    if (active) {
      await pushNoteToServer(active, isExplicit);
    }
  };

  const handleEditorBlur = () => {
    flushLocalSave();
    if (saveTimerRef.current) {
      flushPendingSave(false);
    }
  };

  const selectNote = (id: string | null) => {
    flushLocalSave();
    if (saveTimerRef.current) {
      flushPendingSave(false);
    }
    setActiveId(id);
    setGuideLineIndex(0);
    if (id) {
      try { localStorage.setItem("cn_last_active_id", id); } catch {}
      // ノート選択時はそのノートが属するフォルダを展開
      const targetNote = (notesRef.current && notesRef.current.length > 0 ? notesRef.current : notes).find(n => n.id === id);
      if (targetNote) {
        const folder = getFolder(targetNote);
        if (folder) {
          setCollapsedFolders(prev => ({
            ...prev,
            [folder]: false
          }));
        }
      }
    } else {
      try { localStorage.removeItem("cn_last_active_id"); } catch {}
    }
    setAiPanelOpen(false);
    setSidebarOpen(false);
  };

  const handleNoteContentChange = (val: string) => {
    const active = getActiveNote();
    if (!active) return;

    const updated: Note = {
      ...active,
      content: val,
      summary: val, // E列（summary）にも同じ内容を反映して保存させる
      updatedAt: Date.now()
    };

    let newList: Note[] = [];
      setNotes(prev => {
        newList = prev.map(n => n.id === active.id ? updated : n);
        scheduleDelayedLocalSave(newList, active.id);
        return newList;
      });
    scheduleDelayedSave(updated);

    // Track Autocomplete query on [[ trigger
    checkForWikiLinksSuggest(val);
  };

  const handleNoteTitleChange = (val: string) => {
    const active = getActiveNote();
    if (!active) return;

    const updated: Note = {
      ...active,
      title: val,
      updatedAt: Date.now()
    };

    let newList: Note[] = [];
      setNotes(prev => {
        newList = prev.map(n => n.id === active.id ? updated : n);
        scheduleDelayedLocalSave(newList, active.id);
        return newList;
      });
    scheduleDelayedSave(updated);
  };

  const handleNoteFolderChange = (val: string) => {
    const active = getActiveNote();
    if (!active) return;

    const newFolder = val.trim();

    if (folderColumnSource === "N") {
      const updated = {
        ...active,
        columnN: newFolder,
        updatedAt: Date.now()
      };
      let newList: Note[] = [];
      setNotes(prev => {
        newList = prev.map(n => n.id === active.id ? updated : n);
        triggerLocalSave(newList, active.id);
        return newList;
      });
      scheduleDelayedSave(updated);
      return;
    }

    // D列基準: [folder:...] を付与せず、シンプルなフォルダ名そのものを保存
    const updated = {
      ...active,
      keywords: newFolder,
      updatedAt: Date.now()
    };

    let newList: Note[] = [];
      setNotes(prev => {
        newList = prev.map(n => n.id === active.id ? updated : n);
        triggerLocalSave(newList, active.id);
        return newList;
      });
    scheduleDelayedSave(updated);
  };

  // Autocomplete suggestions handler
  const checkForWikiLinksSuggest = (val: string) => {
    if (!editorRef.current) return;
    const pos = editorRef.current.selectionStart;
    const textBefore = val.slice(0, pos);
    const lastOpen = textBefore.lastIndexOf("[[");
    const lastClose = textBefore.lastIndexOf("]]");

    if (lastOpen !== -1 && lastOpen >= lastClose) {
      const query = textBefore.slice(lastOpen + 2);
      if (query.includes("\n")) {
        setSuggest(prev => ({ ...prev, show: false }));
        return;
      }

      const filteredTitles = notes.map(n => n.title)
        .filter(t => !query || t.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 10);

      // Compute cursor layout coordinates organically
      const rect = editorRef.current.getBoundingClientRect();
      const lh = 22; // Computed selection coordinates offset
      const top = Math.min(rect.height + 20, 240); // Standard layout heights

      setSuggest({
        show: true,
        query,
        items: filteredTitles,
        index: 0,
        startPos: lastOpen,
        top,
        left: 45
      });
    } else {
      setSuggest(prev => ({ ...prev, show: false }));
    }
  };

  const applyWikiLinkSuggestion = (index: number = suggest.index) => {
    if (!editorRef.current || suggest.startPos === -1) return;

    const val = editorRef.current.value;
    const pos = editorRef.current.selectionStart;
    const before = val.slice(0, suggest.startPos);
    let after = val.slice(pos);

    if (after.startsWith("]]")) {
      after = after.slice(2);
    }

    let inserted = "";
    if (suggest.items.length === 0 || index < 0 || index >= suggest.items.length) {
      inserted = `[[${suggest.query}]] `;
    } else {
      inserted = `[[${suggest.items[index]}]] `;
    }

    const resultText = before + inserted + after;
    handleNoteContentChange(resultText);

    const newPos = before.length + inserted.length;
    setTimeout(() => {
      if (editorRef.current) {
        editorRef.current.setSelectionRange(newPos, newPos);
        editorRef.current.focus();
      }
    }, 50);

    setSuggest(prev => ({ ...prev, show: false }));
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl+S / Cmd+S: 即時スプレッドシート（E列）保存
    if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
      e.preventDefault();
      flushPendingSave(true);
      return;
    }

    if (!suggest.show) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const len = suggest.items.length || 1;
      setSuggest(prev => ({ ...prev, index: (prev.index + 1) % len }));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const len = suggest.items.length || 1;
      setSuggest(prev => ({ ...prev, index: (prev.index - 1 + len) % len }));
    } else if (e.key === "Enter") {
      e.preventDefault();
      applyWikiLinkSuggestion();
    } else if (e.key === "Escape") {
      setSuggest(prev => ({ ...prev, show: false }));
    }
  };

  // 全体ショートカット（エディタ外でもCtrl+Sで即時保存）
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        flushPendingSave(true);
      }
    };

    const handleGlobalPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      const active = notes.find(n => n.id === activeId);
      if (!active) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            const reader = new FileReader();
            reader.onload = (event) => {
              setCropModalInitialImage(event.target?.result as string);
              setIsImageCropModalOpen(true);
            };
            reader.readAsDataURL(blob);
            break;
          }
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("paste", handleGlobalPaste);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("paste", handleGlobalPaste);
    };
  }, [activeId, notes]);

  // Parsing WikiLinks and raw elements inside Markdown Renderer
  const handleWikiLinkClick = (targetTitle: string) => {
    const target = notes.find(n => n.title.toLowerCase() === targetTitle.toLowerCase());
    if (target) {
      setActiveId(target.id);
      setMode("preview");
    } else {
      showConfirm({
        title: `リンク「${targetTitle}」の操作`,
        message: `「${targetTitle}」のノートはまだ存在しません。ウェブ検索を行いますか、それとも新記事として作成しますか？`,
        confirmText: "🔍 ネット検索する",
        cancelText: "📝 新記事を作成する",
        variant: "primary",
        onConfirm: () => {
          window.open(`https://www.google.com/search?q=${encodeURIComponent(targetTitle)}`, '_blank');
        },
        onCancel: () => {
          handleCreateNote(targetTitle);
        }
      });
    }
  };

  // フォルダリスト順に前後のノートへ遷移（最下段・最上段に達した場合はfalseを返す）
  const navigateNote = (direction: "next" | "prev"): boolean => {
    const { groups, sortedFolders } = getCategorizedNotes();
    const orderedList: Note[] = [];
    sortedFolders.forEach(folderName => {
      const groupList = groups[folderName] || [];
      orderedList.push(...groupList);
    });

    if (orderedList.length === 0) return false;

    const currentIndex = orderedList.findIndex(n => n.id === activeId);

    let targetIndex = currentIndex;
    if (currentIndex === -1) {
      if (direction === "next") {
        targetIndex = 0;
      } else {
        targetIndex = orderedList.length - 1;
      }
    } else if (direction === "next") {
      targetIndex = currentIndex + 1;
      if (targetIndex >= orderedList.length) {
        // フォルダリストの最下段に達した（ループしない）
        return false;
      }
    } else {
      targetIndex = currentIndex - 1;
      if (targetIndex < 0) {
        // フォルダリストの最上段に達した（ループしない）
        return false;
      }
    }

    const targetNote = orderedList[targetIndex];
    if (targetNote) {
      setActiveId(targetNote.id);
      setGuideLineIndex(0);
      setAiPanelOpen(false);
      setSidebarOpen(false);
      toast(`📖 [[${targetNote.title}]] へ切り替えました`);
      return true;
    }
    return false;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    // ツールバー、上部アクションボタン列、入力欄、各種ボタンでの操作時はスワイプによるページ送りを防止
    const target = e.target as HTMLElement | null;
    if (
      !target ||
      target.closest(
        '[data-no-swipe], [data-toolbar], header, nav, button, input, textarea, select, .overflow-x-auto, .overflow-x-scroll, .custom-scrollbar'
      )
    ) {
      touchStartRef.current = null;
      return;
    }

    if (e.touches.length === 1) {
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current) return;
    const start = touchStartRef.current;
    touchStartRef.current = null;

    const target = e.target as HTMLElement | null;
    if (
      !target ||
      target.closest(
        '[data-no-swipe], [data-toolbar], header, nav, button, input, textarea, select, .overflow-x-auto, .overflow-x-scroll, .custom-scrollbar'
      )
    ) {
      return;
    }

    if (e.changedTouches.length === 1) {
      const endX = e.changedTouches[0].clientX;
      const endY = e.changedTouches[0].clientY;
      const deltaX = endX - start.x;
      const deltaY = endY - start.y;

      const minSwipeDistance = 75; // 75px以上の明瞭な横スワイプ
      const maxVerticalVariance = 45; // 垂直移動は小さく保ち誤作動を防ぐ

      if (Math.abs(deltaX) > minSwipeDistance && Math.abs(deltaY) < maxVerticalVariance) {
        if (deltaX > 0) {
          // Swipe Right -> Next Note! (Going down in list)
          navigateNote("next");
        } else {
          // Swipe Left -> Previous Note! (Going up in list)
          navigateNote("prev");
        }
      }
    }
  };

  const noteByLowerTitleMap = useMemo(() => {
    const map = new Map<string, Note>();
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const key = n.title.toLowerCase();
      if (!map.has(key)) map.set(key, n);
    }
    return map;
  }, [notes]);

  const parseInlineMarkdownToElements = (text: string): React.ReactNode[] => {
    // Stage 1: WikiLink [[links]]
    let parts: React.ReactNode[] = [text];
    
    const wikiRegex = /\[\[([^\]]+)\]\]/g;
    let nextParts: React.ReactNode[] = [];
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      
      let lastIndex = 0;
      let match;
      wikiRegex.lastIndex = 0;
      
      while ((match = wikiRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }
        
        const lTitle = match[1].trim();
        const noteExistsObj = noteByLowerTitleMap.get(lTitle.toLowerCase());
        const exists = !!noteExistsObj;
        const isEmpty = noteExistsObj ? (!noteExistsObj.content || noteExistsObj.content.trim().length <= noteExistsObj.title.length + 5) : false;
        
        let linkCls = "wiki-link exists";
        if (!exists) linkCls = "wiki-link new";
        else if (isEmpty) linkCls = "wiki-link empty-node";
        
        nextParts.push(
          <span
            key={`wiki-${matchIndex}-${lTitle}`}
            className={linkCls}
            onClick={() => handleWikiLinkClick(lTitle)}
          >
            {lTitle}
          </span>
        );
        lastIndex = wikiRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 1.5: LaTeX Math & Chemical Reactions / Formulas
    // A. $$...$$ or $...$ with optional description like （硝酸）
    nextParts = [];
    const mathAndChemRegex = /\$\$([\s\S]+?)\$\$|\$((?:\\\$|[^$\n])+?)\$(?:[\s　]*([（\(][^）\)\n]+[）\)]))?/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }

      let lastIndex = 0;
      let match;
      mathAndChemRegex.lastIndex = 0;

      while ((match = mathAndChemRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }

        const isBlock = !!match[1];
        const expr = (match[1] || match[2] || "").trim();
        const desc = match[3] || "";

        if (isChemicalExpression(expr)) {
          nextParts.push(
            <ChemicalFormula
              key={`chem-${matchIndex}`}
              expression={expr}
              description={desc}
            />
          );
        } else {
          nextParts.push(
            <React.Fragment key={`math-${matchIndex}`}>
              <LatexMathViewer math={expr} isBlock={isBlock} />
              {desc && <span className="ml-1 text-[var(--subtle)]">{desc}</span>}
            </React.Fragment>
          );
        }

        lastIndex = mathAndChemRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 1.6: Explicit \ce{...} (mhchem syntax)
    nextParts = [];
    const ceRegex = /\\ce\{([^}]+)\}(?:[\s　]*([（\(][^）\)\n]+[）\)]))?/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      let lastIndex = 0;
      let match;
      ceRegex.lastIndex = 0;
      while ((match = ceRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }
        const expr = match[1].trim();
        const desc = match[2] || "";
        nextParts.push(
          <ChemicalFormula
            key={`ce-${matchIndex}`}
            expression={expr}
            description={desc}
          />
        );
        lastIndex = ceRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 1.7: Plain chemical reactions (e.g., 2H2 + O2 -> 2H2O, NO2 + OH -> HNO3 （硝酸）)
    nextParts = [];
    const plainReactionRegex = /(?:^|(?<=[\s\n]))([0-9]*[A-Z][a-zA-Z0-9_₀-₉⁺⁻²³\^\(\)\+\-\s]*?\s*(?:->|-->|→|<=>|⇄|⇌)\s*[0-9]*[A-Z][a-zA-Z0-9_₀-₉⁺⁻²³\^\(\)\+\-\s]+?)(?:[\s　]*([（\(][^）\)\n]+[）\)]))?(?=$|[\s\n.,!?;:])/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      let lastIndex = 0;
      let match;
      plainReactionRegex.lastIndex = 0;
      while ((match = plainReactionRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        const candidate = match[1].trim();
        if (isChemicalExpression(candidate)) {
          if (matchIndex > lastIndex) {
            nextParts.push(part.slice(lastIndex, matchIndex));
          }
          const desc = match[2] || "";
          nextParts.push(
            <ChemicalFormula
              key={`plainchem-${matchIndex}`}
              expression={candidate}
              description={desc}
            />
          );
          lastIndex = plainReactionRegex.lastIndex;
        }
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 1.8: Common chemical species in plain text (e.g. H2O, CO2, SO2, NO2, HNO3, NH4+, SO4^2-, CaCO3, H₂O, CO₂, etc.)
    nextParts = [];
    const commonSpeciesRegex = /\b(H2O|CO2|SO2|NO2|HNO3|NH4\+|SO4\^?2\-?|CaCO3|NaCl|HCl|NaOH|CH4|C6H12O6)\b|(?:\b|^)(H₂O|CO₂|SO₂|NO₂|HNO₃|NH₄⁺|SO₄²⁻|CaCO₃)(?=\b|$|\s|[、。，．（\)])/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      let lastIndex = 0;
      let match;
      commonSpeciesRegex.lastIndex = 0;
      while ((match = commonSpeciesRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        const formula = match[0].trim();
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }
        nextParts.push(
          <ChemicalFormula
            key={`species-${matchIndex}`}
            expression={formula}
          />
        );
        lastIndex = commonSpeciesRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 1.9: Markdown Images ![alt](url) or ![alt|size](url)
    nextParts = [];
    const mdImageRegex = /!\[([^\]|]*)(?:\|([^\]]*))?\]\((data:image\/[a-zA-Z0-9+.\/]+;base64,[^\s\)]+|https?:\/\/[^\s\)]+)\)/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      let lastIndex = 0;
      let match;
      mdImageRegex.lastIndex = 0;
      while ((match = mdImageRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }
        const altText = (match[1] || "").trim();
        const sizeSpec = (match[2] || "").trim();
        const imgUrl = match[3];
        const resolvedWidth = sizeSpec
          ? (sizeSpec === "100%" || sizeSpec === "full" ? "100%" : (/^\d+$/.test(sizeSpec) ? `${sizeSpec}px` : sizeSpec))
          : "auto";

        nextParts.push(
          <span
            key={`inline-img-${matchIndex}`}
            className="inline-block my-1 max-w-full align-middle image-block-wrapper"
            style={{ width: resolvedWidth !== "auto" ? resolvedWidth : undefined }}
          >
            <img
              src={imgUrl}
              alt={altText}
              style={{ width: resolvedWidth !== "auto" ? "100%" : undefined, height: "auto" }}
              className="max-w-full max-h-[360px] rounded-lg border border-[var(--border2)] object-contain shadow-sm cursor-pointer hover:border-sky-500 transition-colors"
              onClick={() => handleImageClick(imgUrl)}
              title="クリックして編集画面へ"
            />
          </span>
        );
        lastIndex = mdImageRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 2: Markdown Links [text](url)
    nextParts = [];
    const mdLinkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      
      let lastIndex = 0;
      let match;
      mdLinkRegex.lastIndex = 0;
      
      while ((match = mdLinkRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }
        
        const linkText = match[1];
        const linkUrl = match[2];
        
        nextParts.push(
          <a
            key={`mdlink-${matchIndex}`}
            href={linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--blue)] hover:underline break-all"
          >
            {linkText}
          </a>
        );
        lastIndex = mdLinkRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 3: Raw URLs and bracketed URLs
    nextParts = [];
    const rawUrlRegex = /(https?:\/\/[^\s\)\"\'\>]+)/g;
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      
      let lastIndex = 0;
      let match;
      rawUrlRegex.lastIndex = 0;
      
      while ((match = rawUrlRegex.exec(part)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          nextParts.push(part.slice(lastIndex, matchIndex));
        }
        
        const urlValue = match[1];
        
        nextParts.push(
          <a
            key={`rawurl-${matchIndex}`}
            href={urlValue}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--blue)] hover:underline break-all"
          >
            {urlValue}
          </a>
        );
        lastIndex = rawUrlRegex.lastIndex;
      }
      if (lastIndex < part.length) {
        nextParts.push(part.slice(lastIndex));
      }
    }
    parts = nextParts;

    // Stage 4: Inline formatting with nesting support (code, bold, italic, strikethrough, br)
    const parseFormatting = (rawStr: string, depth = 0): React.ReactNode[] => {
      if (!rawStr) return [];
      if (depth > 5) return [rawStr]; // Guard against infinite recursion

      // Matches:
      // 1. `inline code`
      // 2. **bold** or __bold__
      // 3. *italic* or _italic_
      // 4. ~~strikethrough~~
      // 5. <br> / <br/>
      const inlineRegex = /(`([^`\n]+)`)|(\*\*([^*]+?)\*\*|__([^_]+?)__)|(\*([^*]+?)\*|_([^_]+?)_)|(~~([^~]+?)~~)|(<br\s*\/?>)/gi;
      const result: React.ReactNode[] = [];
      let lastIndex = 0;
      let match;
      inlineRegex.lastIndex = 0;

      while ((match = inlineRegex.exec(rawStr)) !== null) {
        const matchIndex = match.index;
        if (matchIndex > lastIndex) {
          result.push(rawStr.slice(lastIndex, matchIndex));
        }

        if (match[1]) {
          // Inline code `...`
          const codeContent = match[2];
          result.push(
            <code
              key={`code-${depth}-${matchIndex}`}
              className="bg-[var(--surface)] text-[var(--orange)] border border-[var(--border2)]/50 px-1.5 py-0.5 rounded font-mono text-[13px] inline-block align-baseline mx-0.5"
            >
              {codeContent}
            </code>
          );
        } else if (match[3]) {
          // Bold **...** or __...__
          const boldContent = match[4] || match[5] || "";
          result.push(
            <strong key={`bold-${depth}-${matchIndex}`} className="font-bold text-[var(--bright)]">
              {parseFormatting(boldContent, depth + 1)}
            </strong>
          );
        } else if (match[6]) {
          // Italic *...* or _..._
          const italicContent = match[7] || match[8] || "";
          result.push(
            <em key={`italic-${depth}-${matchIndex}`} className="italic text-[var(--subtle)]">
              {parseFormatting(italicContent, depth + 1)}
            </em>
          );
        } else if (match[9]) {
          // Strikethrough ~~...~~
          const strikeContent = match[10] || "";
          result.push(
            <del key={`del-${depth}-${matchIndex}`} className="line-through text-[var(--muted)]">
              {parseFormatting(strikeContent, depth + 1)}
            </del>
          );
        } else if (match[11]) {
          // <br>
          result.push(<br key={`br-${depth}-${matchIndex}`} />);
        }

        lastIndex = inlineRegex.lastIndex;
      }

      if (lastIndex < rawStr.length) {
        result.push(rawStr.slice(lastIndex));
      }

      return result;
    };

    nextParts = [];
    for (const part of parts) {
      if (typeof part !== "string") {
        nextParts.push(part);
        continue;
      }
      nextParts.push(...parseFormatting(part, 0));
    }
    parts = nextParts;

    return parts;
  };

const renderMarkdownToElements = (contentStr: string) => {
  if (!contentStr) return null;
  const lines = contentStr.split("\n");
  const elements: React.ReactNode[] = [];
  
  let i = 0;
  let keySeq = 0;

  // テーブルをパースするヘルパー関数
  const parseTable = (startIdx: number): { element: React.ReactNode; nextIdx: number } | null => {
    // 最低でもヘッダーとセパレータの2行が必要
    if (startIdx + 1 >= lines.length) return null;
    
    const headerLine = lines[startIdx];
    const separatorLine = lines[startIdx + 1];
    
    // 簡易的なテーブル判定（行が | で始まり | で終わる、かつ2行目がセパレータ形式か）
    const isTable = headerLine.trim().startsWith("|") && 
                    separatorLine.trim().startsWith("|") && 
                    /^[|:\s-]+$/.test(separatorLine.trim());
    
    if (!isTable) return null;

    const parseRow = (rowStr: string) => {
      // 前後の | を削除して分割
      const trimmed = rowStr.trim().replace(/^\||\|$/g, "");
      return trimmed.split("|").map(cell => cell.trim());
    };

    const headers = parseRow(headerLine);
    const aligns = parseRow(separatorLine).map(col => {
      if (col.startsWith(":") && col.endsWith(":")) return "center";
      if (col.endsWith(":")) return "right";
      return "left"; // デフォルト
    });

    const rows: string[][] = [];
    let currentIdx = startIdx + 2;

    // 後続のデータ行を収集
    while (currentIdx < lines.length && lines[currentIdx].trim().startsWith("|")) {
      rows.push(parseRow(lines[currentIdx]));
      currentIdx++;
    }

    const tableElement = (
      <div key={`table-wrapper-${keySeq++}`} className="my-4 overflow-x-auto">
        <table className="min-w-full border-collapse border border-[var(--border)]">
          <thead>
            <tr className="bg-[var(--surface)]">
              {headers.map((h, idx) => (
                <th key={idx} style={{ textAlign: aligns[idx] as any }} className="border border-[var(--border)] p-2 font-bold text-sm">
                  {parseInlineMarkdownToElements(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr key={rIdx} className="odd:bg-[var(--background)] even:bg-[var(--surface)]">
                {headers.map((_, cIdx) => (
                  <td key={cIdx} style={{ textAlign: aligns[cIdx] as any }} className="border border-[var(--border)] p-2 text-sm">
                    {parseInlineMarkdownToElements(row[cIdx] || "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

    return { element: tableElement, nextIdx: currentIdx };
  };

  // メインループ
  while (i < lines.length) {
    const line = lines[i];

    // 1. コードブロック処理
    if (line.startsWith("```")) {
      const codeBlockLanguage = line.slice(3).trim();
      const codeBlockContent: string[] = [];
      i++; // 最初の ``` を消費
      
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeBlockContent.push(lines[i]);
        i++;
      }
      
      const codeString = codeBlockContent.join("\n");
      if (codeBlockLanguage.toLowerCase() === "mermaid") {
        elements.push(
          <div key={`code-${keySeq++}`} className="my-3">
            <MermaidViewer code={codeString} />
          </div>
        );
      } else if (codeBlockLanguage.toLowerCase() === "json" && codeString.includes('"visual_structure"')) {
        let renderedAsMermaid = false;
        try {
          const parsed = JSON.parse(codeString.trim());
          if (parsed && parsed.visual_structure) {
            const vs = parsed.visual_structure;
            const items = Array.isArray(vs) ? vs : [{ visual_structure: String(vs), description: "" }];
            items.forEach((item: any) => {
              const code = typeof item === "string" ? item : (item.visual_structure || item.code || "");
              const desc = typeof item === "object" ? (item.description || item.desc || "") : "";
              if (code) {
                const cleanCode = code.replace(/^```mermaid\s*/i, "").replace(/^```\s*/, "").replace(/```$/, "").trim();
                elements.push(
                  <div key={`code-json-mermaid-${keySeq++}`} className="my-3">
                    <MermaidViewer code={cleanCode} />
                  </div>
                );
              }
              if (desc) {
                elements.push(
                  <p key={`code-json-desc-${keySeq++}`} className="text-sm text-[var(--subtle)] my-2 leading-relaxed">
                    {desc}
                  </p>
                );
              }
            });
            renderedAsMermaid = true;
          }
        } catch {}
        if (!renderedAsMermaid) {
          elements.push(
            <pre
              key={`code-${keySeq++}`}
              className="bg-[var(--surface)] text-[var(--fg)] p-4 rounded-md my-4 overflow-x-auto text-sm font-mono border border-[var(--border)]"
            >
              <code>{codeString}</code>
            </pre>
          );
        }
      } else {
        elements.push(
          <pre
            key={`code-${keySeq++}`}
            className="bg-[var(--surface)] text-[var(--fg)] p-4 rounded-md my-4 overflow-x-auto text-sm font-mono border border-[var(--border)]"
          >
            <code>{codeString}</code>
          </pre>
        );
      }
      i++; // 閉じ ``` を消費
      continue;
    }

    // 1.2. 生JSON形式の visual_structure ブロックの自動検知と Mermaid レンダリング
    const trimmedLine = line.trim();
    if (trimmedLine.startsWith("{") && (trimmedLine.includes('"visual_structure"') || lines.slice(i, i + 8).some(l => l.includes('"visual_structure"')))) {
      let jsonStr = "";
      let j = i;
      let depth = 0;
      let foundJson = false;
      while (j < lines.length) {
        jsonStr += lines[j] + "\n";
        for (const char of lines[j]) {
          if (char === '{') depth++;
          if (char === '}') depth--;
        }
        if (depth === 0) {
          foundJson = true;
          j++;
          break;
        }
        j++;
      }
      if (foundJson) {
        try {
          const parsed = JSON.parse(jsonStr.trim());
          if (parsed && parsed.visual_structure) {
            const vs = parsed.visual_structure;
            const items = Array.isArray(vs) ? vs : [{ visual_structure: String(vs), description: "" }];
            items.forEach((item: any) => {
              const code = typeof item === "string" ? item : (item.visual_structure || item.code || "");
              const desc = typeof item === "object" ? (item.description || item.desc || "") : "";
              if (code) {
                const cleanCode = code.replace(/^```mermaid\s*/i, "").replace(/^```\s*/, "").replace(/```$/, "").trim();
                elements.push(
                  <div key={`auto-json-mermaid-${keySeq++}`} className="my-3">
                    <MermaidViewer code={cleanCode} />
                  </div>
                );
              }
              if (desc) {
                elements.push(
                  <p key={`auto-json-desc-${keySeq++}`} className="text-sm text-[var(--subtle)] my-2 leading-relaxed">
                    {desc}
                  </p>
                );
              }
            });
            i = j;
            continue;
          }
        } catch {}
      }
    }

    // 1.5. 数式・化学式ブロック ($$ ... $$)
    if (line.trim().startsWith("$$")) {
      const trimmed = line.trim();
      let mathBlockContent = "";
      if (trimmed.length > 2 && trimmed.endsWith("$$")) {
        // 単一行の $$...$$
        mathBlockContent = trimmed.slice(2, -2).trim();
        i++;
      } else {
        // 複数行の $$ ... $$
        const mathLines: string[] = [];
        const firstLineRest = trimmed.slice(2).trim();
        if (firstLineRest) mathLines.push(firstLineRest);
        i++;
        while (i < lines.length && !lines[i].trim().endsWith("$$")) {
          mathLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) {
          const lastLineRest = lines[i].trim().slice(0, -2).trim();
          if (lastLineRest) mathLines.push(lastLineRest);
          i++; // 閉じ $$ を消費
        }
        mathBlockContent = mathLines.join("\n").trim();
      }

      if (isChemicalExpression(mathBlockContent)) {
        elements.push(
          <div key={`chem-block-${keySeq++}`} className="my-3 flex justify-center overflow-x-auto py-1">
            <ChemicalFormula expression={mathBlockContent} className="text-base px-3.5 py-1.5" />
          </div>
        );
      } else {
        elements.push(
          <div key={`math-block-${keySeq++}`} className="my-3">
            <LatexMathViewer math={mathBlockContent} isBlock={true} />
          </div>
        );
      }
      continue;
    }

    // 1.8. ブロック画像処理 (![alt](url) または ![alt|size](url) または ![|size](url))
    const standaloneImgMatch = line.trim().match(/^!\[([^\]|]*)(?:\|([^\]]*))?\]\((data:image\/[a-zA-Z0-9+.\/]+;base64,[^\s\)]+|https?:\/\/[^\s\)]+)\)$/);
    if (standaloneImgMatch) {
      const altComment = (standaloneImgMatch[1] || "").trim();
      const rawSize = (standaloneImgMatch[2] || "").trim();
      const imgUrl = standaloneImgMatch[3];

      const currentSize = rawSize || "260px";
      const resolvedWidth = currentSize === "100%" || currentSize === "full"
        ? "100%"
        : (/^\d+$/.test(currentSize) ? `${currentSize}px` : currentSize);
      const imgKey = `${imgUrl.length}:${imgUrl.slice(-48)}`;
      const isToolbarOpen = activeImgToolbarKey === imgKey;
      const clearLongPress = () => {
        if (longPressTimerRef.current !== null) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
      };

      elements.push(
        <div
          key={`block-img-${keySeq++}`}
          className="my-4 group relative inline-flex flex-col items-center max-w-full"
          style={{ width: resolvedWidth !== "100%" ? resolvedWidth : "100%" }}
        >
          <div
            className="relative w-full flex justify-center"
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              longPressFiredRef.current = false;
              clearLongPress();
              longPressTimerRef.current = window.setTimeout(() => {
                longPressFiredRef.current = true;
                longPressTimerRef.current = null;
                setActiveImgToolbarKey(imgKey);
                try { (navigator as any).vibrate?.(20); } catch (_) {}
              }, 450);
            }}
            onTouchMove={clearLongPress}
            onTouchEnd={clearLongPress}
            onTouchCancel={clearLongPress}
            onContextMenu={(e) => {
              // スマホの長押しで出る標準メニュー（画像保存など）を抑止
              if (longPressFiredRef.current) e.preventDefault();
            }}
          >
            <img
              src={imgUrl}
              alt={altComment}
              draggable={false}
              style={{
                width: resolvedWidth !== "100%" ? "100%" : undefined,
                height: "auto",
                WebkitTouchCallout: "none",
                WebkitUserSelect: "none",
                userSelect: "none"
              } as React.CSSProperties}
              className="max-w-full max-h-[600px] rounded-xl border border-[var(--border2)] object-contain shadow-md hover:border-sky-500 transition-colors cursor-pointer bg-black/20"
              onClick={() => {
                // 長押し直後・ツールバーを閉じたタップでは編集画面へ飛ばない
                if (longPressFiredRef.current) { longPressFiredRef.current = false; return; }
                if (suppressImgClickRef.current) return;
                handleImageClick(imgUrl);
              }}
              title="クリックして編集画面へ（スマホは長押しで操作ボタン）"
            />

            {/* Quick floating toolbar: PC=ホバー / スマホ=長押しで表示。書き出し(HTML)・印刷(PDF)には含めない */}
            <div
              data-img-toolbar="true"
              data-export-ignore="true"
              onTouchStart={(e) => e.stopPropagation()}
              className={`absolute top-2 right-2 flex flex-wrap items-center gap-1 transition-opacity bg-black/85 backdrop-blur-md p-1 rounded-lg border border-white/15 shadow-xl z-10 max-w-[calc(100%-16px)] print:hidden ${
                isToolbarOpen
                  ? "opacity-100"
                  : "opacity-0 pointer-events-none [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto"
              }`}
            >
              {/* Size preset pills (Includes 極小 160px and 小 260px) */}
              <div className="flex items-center gap-0.5 px-1 py-0.5 bg-white/10 rounded">
                {[
                  { label: "極小", size: "160px" },
                  { label: "小", size: "260px" },
                  { label: "中", size: "460px" },
                  { label: "大", size: "720px" },
                  { label: "全幅", size: "100%" },
                ].map((s) => (
                  <button
                    key={s.size}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleResizeImage(imgUrl, s.size);
                    }}
                    className={`px-1.5 py-0.5 text-[10px] rounded font-medium cursor-pointer transition ${
                      currentSize === s.size
                        ? "bg-sky-500 text-white font-bold shadow-sm"
                        : "text-gray-300 hover:text-white hover:bg-white/10"
                    }`}
                    title={`画像サイズを${s.label}(${s.size})に変更`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="w-px h-3.5 bg-white/20 mx-0.5" />

              {/* Move position arrows */}
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMoveImage(imgUrl, 'up');
                  }}
                  className="p-1 text-gray-300 hover:text-white hover:bg-white/15 rounded text-[10px] cursor-pointer transition"
                  title="1段落上へ移動"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMoveImage(imgUrl, 'down');
                  }}
                  className="p-1 text-gray-300 hover:text-white hover:bg-white/15 rounded text-[10px] cursor-pointer transition"
                  title="1段落下へ移動"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMoveImage(imgUrl, 'top');
                  }}
                  className="p-1 text-gray-300 hover:text-white hover:bg-white/15 rounded text-[10px] cursor-pointer transition"
                  title="ノート先頭へ移動"
                >
                  <ArrowUpToLine className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMoveImage(imgUrl, 'bottom');
                  }}
                  className="p-1 text-gray-300 hover:text-white hover:bg-white/15 rounded text-[10px] cursor-pointer transition"
                  title="ノート末尾へ移動"
                >
                  <ArrowDownToLine className="w-3 h-3" />
                </button>
              </div>

              <div className="w-px h-3.5 bg-white/20 mx-0.5" />

              {/* Re-crop button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCropModalInitialImage(imgUrl);
                  setCropModalInitialAlt(altComment);
                  setCropModalInitialSize(currentSize);
                  setIsImageCropModalOpen(true);
                }}
                className="px-1.5 py-0.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer transition active:scale-95 shadow-sm"
                title="この画像を再トリミング（切り抜き）する"
              >
                <Crop className="w-3 h-3" />
                <span className="hidden sm:inline">トリミング</span>
              </button>

              {/* Enlarge lightbox button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPreviewImageModalUrl(imgUrl);
                }}
                className="p-1 bg-gray-700 hover:bg-gray-600 text-white rounded text-[10px] cursor-pointer transition"
                title="画像を拡大表示"
              >
                <Maximize2 className="w-3 h-3" />
              </button>

              {/* Delete image button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveImgToolbarKey(null);
                  setDeleteImageTarget(imgUrl);
                }}
                className="p-1 bg-red-900/70 hover:bg-red-600 text-white rounded text-[10px] cursor-pointer transition shadow-sm"
                title="この画像をノートから削除"
              >
                <Trash2 className="w-3 h-3 text-red-200" />
              </button>
            </div>
          </div>

          {/* Caption comment under photo: only displayed if non-empty */}
          {altComment ? (
            <div className="text-xs text-[var(--muted)] mt-1.5 text-center font-normal select-text">
              {altComment}
            </div>
          ) : null}
        </div>
      );
      i++;
      continue;
    }

    // 2. テーブル処理（先読み判定）
    if (line.trim().startsWith("|")) {
      const tableResult = parseTable(i);
      if (tableResult) {
        elements.push(tableResult.element);
        i = tableResult.nextIdx;
        continue;
      }
    }

    // 3. 引用ブロック処理 (> ...)
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i].startsWith(">") || (quoteLines.length > 0 && lines[i].trim() !== "" && !lines[i].startsWith("#") && !lines[i].startsWith("```") && !lines[i].startsWith("- ") && !lines[i].match(/^\d+\.\s/)))) {
        const qLine = lines[i].startsWith(">") ? lines[i].replace(/^>\s?/, "") : lines[i];
        quoteLines.push(qLine);
        i++;
      }
      elements.push(
        <blockquote key={keySeq++} className="border-l-4 border-[var(--blue)]/60 bg-[var(--surface)]/50 pl-4 py-2 my-3 rounded-r-md text-[var(--subtle)] italic leading-relaxed">
          {quoteLines.map((ql, qIdx) => (
            <div key={qIdx} className={qIdx > 0 ? "mt-1.5" : ""}>
              {parseInlineMarkdownToElements(ql)}
            </div>
          ))}
        </blockquote>
      );
      continue;
    }

    // 4. 見出し (# 〜 ######)
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingContent = headingMatch[2];
      const parsedHeading = parseInlineMarkdownToElements(headingContent);

      if (level === 1) {
        elements.push(<h1 key={keySeq++}>{parsedHeading}</h1>);
      } else if (level === 2) {
        elements.push(<h2 key={keySeq++}>{parsedHeading}</h2>);
      } else if (level === 3) {
        elements.push(<h3 key={keySeq++}>{parsedHeading}</h3>);
      } else if (level === 4) {
        elements.push(<h4 key={keySeq++}>{parsedHeading}</h4>);
      } else if (level === 5) {
        elements.push(<h5 key={keySeq++}>{parsedHeading}</h5>);
      } else {
        elements.push(<h6 key={keySeq++}>{parsedHeading}</h6>);
      }
      i++;
      continue;
    }

    // 5. チェックボックスリスト (- [ ] / - [x])
    const taskMatch = line.match(/^(\s*)-\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const indentSpaces = taskMatch[1].length;
      const isDone = taskMatch[2].toLowerCase() === "x";
      const taskText = taskMatch[3];
      elements.push(
        <div
          key={keySeq++}
          className="check-row"
          style={{ paddingLeft: `${indentSpaces * 8}px` }}
        >
          <span className={`check-icon ${isDone ? "done" : "todo"}`}>
            {isDone ? "✓" : "○"}
          </span>
          <span className={isDone ? "done-text" : ""}>
            {parseInlineMarkdownToElements(taskText)}
          </span>
        </div>
      );
      i++;
      continue;
    }

    // 6. 番号付きリスト (1. 2. 3. ...)
    const orderedMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (orderedMatch) {
      const indentSpaces = orderedMatch[1].length;
      const num = orderedMatch[2];
      const itemText = orderedMatch[3];
      elements.push(
        <div
          key={keySeq++}
          className="list-item"
          style={{ paddingLeft: `${indentSpaces * 8}px` }}
        >
          <span className="list-num">{num}.</span>
          <div className="flex-1">{parseInlineMarkdownToElements(itemText)}</div>
        </div>
      );
      i++;
      continue;
    }

    // 7. 箇条書きリスト (- または * または +)
    const bulletMatch = line.match(/^(\s*)(?:[-*+])\s+(.*)$/);
    if (bulletMatch) {
      const indentSpaces = bulletMatch[1].length;
      const bulletText = bulletMatch[2];
      elements.push(
        <div
          key={keySeq++}
          className="list-item"
          style={{ paddingLeft: `${indentSpaces * 8}px` }}
        >
          <span className="bullet">▸</span>
          <div className="flex-1">{parseInlineMarkdownToElements(bulletText)}</div>
        </div>
      );
      i++;
      continue;
    }

    // 8. 水平線 (---, ***, ___)
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      elements.push(
        <hr
          key={keySeq++}
          style={{ border: "none", borderTop: "1px solid var(--border)", margin: "18px 0" }}
        />
      );
      i++;
      continue;
    }

    // 9. 空行 (スペーサー)
    if (line.trim() === "") {
      elements.push(
        <div key={keySeq++} className="spacer" />
      );
      i++;
      continue;
    }

    // 10. 通常のパラグラフ
    elements.push(
      <p key={keySeq++}>
        {parseInlineMarkdownToElements(line)}
      </p>
    );
    i++;
  }

  return elements;
};

  // Backlink & outlink statistics
  const getBacklinks = (noteTitle: string): Note[] => {
    return notes.filter(n => n.title.toLowerCase() !== noteTitle.toLowerCase() && n.content.toLowerCase().includes(`[[${noteTitle.toLowerCase()}]]`));
  };

  const getOutlinks = (content: string): string[] => {
    if (!content) return [];
    const matches = content.match(/\[\[([^\]]+)\]\]/g) || [];
    return Array.from(new Set(matches.map(m => m.slice(2, -2).trim())));
  };

  // 書き出し用: Base64画像データ（data:image/...）を取り除く（MD / JSON 用）
  const stripEmbeddedImages = (text: string): string => {
    if (!text) return text;
    let out = text.replace(
      /!\[([^\]|]*)(?:\|[^\]]*)?\]\(data:image\/[a-zA-Z0-9+.\/-]+;base64,[^\s)]+\)/g,
      (_m, alt: string) => (alt && alt.trim() ? `[図: ${alt.trim()}]` : "")
    );
    // 万一むき出しで残っているdata URLも除去
    out = out.replace(/data:image\/[a-zA-Z0-9+.\/-]+;base64,[A-Za-z0-9+\/=]+/g, "");
    return out.replace(/\n{3,}/g, "\n\n");
  };

  const sanitizeNoteForExport = (n: any) => {
    const o: any = { ...n };
    for (const k of Object.keys(o)) {
      if (typeof o[k] === "string" && o[k].includes("data:image/")) {
        o[k] = stripEmbeddedImages(o[k]);
      }
    }
    return o;
  };

  // Downloader
  const downloadBlob = (content: string, filename: string, mime: string) => {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      // Do NOT use display: none because WebKit / iOS Safari cancels clicks on display: none elements!
      a.style.position = "fixed";
      a.style.left = "-9999px";
      a.style.top = "-9999px";
      a.style.width = "1px";
      a.style.height = "1px";
      a.style.opacity = "0";
      a.style.pointerEvents = "none";
      document.body.appendChild(a);

      try {
        const clickEvent = new MouseEvent("click", {
          view: window,
          bubbles: true,
          cancelable: true,
        });
        a.dispatchEvent(clickEvent);
      } catch {
        a.click();
      }

      // Revoke the object URL after a delay so large files have time to be read
      setTimeout(() => {
        try {
          if (document.body.contains(a)) document.body.removeChild(a);
          URL.revokeObjectURL(url);
        } catch {}
      }, 30000);
    } catch (err) {
      console.error("downloadBlob error:", err);
      toast("ダウンロードに失敗しました");
    }
  };

  const downloadSingleMarkdown = () => {
    const active = getActiveNote();
    if (!active) return;
    downloadBlob(stripEmbeddedImages(active.content), `${active.title}.md`, "text/markdown");
    toast("ダウンロードしました");
  };

  const downloadAllMarkdowns = () => {
    const assembledStr = notes.map(n => `# ${n.title}\n\n${stripEmbeddedImages(n.content)}\n\n---\n`).join("\n");
    downloadBlob(assembledStr, `connected-notes-${formatDateStr(Date.now())}.md`, "text/markdown");
    toast("全ファイルをマージダウンロードしました");
  };

  const downloadBackupJSON = () => {
    const data = JSON.stringify({ notes: notes.map(sanitizeNoteForExport), exportedAt: new Date().toISOString() }, null, 2);
    downloadBlob(data, `cn-backup-${formatDateStr(Date.now())}.json`, "application/json");
    toast("JSONバックアップファイルをダウンロードしました");
  };

  const downloadOverallCoOccurCSV = () => {
    const filteredNotes = getFilteredNotes(notes, filterStartDate || "", filterEndDate || "");
    const rawData = parseCoOccurData(notes, filterStartDate || "", filterEndDate || "", 500, excludedKeywords);
    
    const pairArticles: { [pairKey: string]: { titles: Set<string>; dates: Set<string>; folders: Set<string> } } = {};
    
    filteredNotes.forEach(note => {
      const folder = getFolder(note);
      const dateStr = note.dateStr || getNoteDisplayDate(note) || "";
      const links = Array.from(new Set(extractKeywordsSectionLinks(note.summary || note.content || "")));
      
      for (let i = 0; i < links.length; i++) {
        for (let j = i + 1; j < links.length; j++) {
          const a = links[i], b = links[j];
          const key = a < b ? `${a}|${b}` : `${b}|${a}`;
          if (!pairArticles[key]) {
            pairArticles[key] = { titles: new Set(), dates: new Set(), folders: new Set() };
          }
          if (note.title) pairArticles[key].titles.add(note.title);
          if (dateStr) pairArticles[key].dates.add(dateStr);
          if (folder) pairArticles[key].folders.add(folder);
        }
      }
    });

    const nodeMap = new Map<string, number>();
    rawData.nodes.forEach(n => nodeMap.set(n.id, n.count));

    let csvContent = "data:text/csv;charset=utf-8,\uFEFF";
    csvContent += "Source,Target,CoOccurCount,JaccardCorrelation,Folders,Dates,ArticleTitles\r\n";

    rawData.edges.forEach(e => {
      const srcId = typeof e.source === "string" ? e.source : (e.source as any).id;
      const tgtId = typeof e.target === "string" ? e.target : (e.target as any).id;
      const countA = nodeMap.get(srcId) || 1;
      const countB = nodeMap.get(tgtId) || 1;
      const unionCount = countA + countB - e.weight;
      const jaccard = unionCount > 0 ? Number((e.weight / unionCount).toFixed(3)) : 0;

      const key = srcId < tgtId ? `${srcId}|${tgtId}` : `${tgtId}|${srcId}`;
      const info = pairArticles[key] || { titles: new Set(), dates: new Set(), folders: new Set() };
      
      const foldersStr = Array.from(info.folders).join("; ").replace(/"/g, '""');
      const datesStr = Array.from(info.dates).join("; ").replace(/"/g, '""');
      const titlesStr = Array.from(info.titles).join("; ").replace(/"/g, '""');

      csvContent += `"${srcId}","${tgtId}",${e.weight},${jaccard},"${foldersStr}","${datesStr}","${titlesStr}"\r\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `overall-co-occurrence-with-articles-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast("記事情報（日付・フォルダ名）付きの全体共起データをCSVでダウンロードしました");
  };

  const downloadArticleListCSV = () => {
    const filteredNotes = getFilteredNotes(notes, filterStartDate || "", filterEndDate || "");
    
    let csvContent = "data:text/csv;charset=utf-8,\uFEFF";
    csvContent += "Title,Date,Folder,KeywordsTag,ExtractedWikiLinks\r\n";

    filteredNotes.forEach(note => {
      const title = (note.title || "").replace(/"/g, '""');
      const date = (note.dateStr || getNoteDisplayDate(note) || "").replace(/"/g, '""');
      const folder = (getFolder(note) || "").replace(/"/g, '""');
      const keywordsTag = (note.keywords || "").replace(/"/g, '""');
      const wikiLinks = Array.from(new Set(extractWikiLinks(note.content || note.summary || ""))).join("; ").replace(/"/g, '""');

      csvContent += `"${title}","${date}","${folder}","${keywordsTag}","${wikiLinks}"\r\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `articles-keyword-list-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast("記事別の日付・フォルダ・キーワード一覧をCSVでダウンロードしました");
  };

  // Gemini AI Operations
  const optimizeTitleWithAI = async () => {
    const active = getActiveNote();
    if (!active) return;
    if (active.content.trim().length < 10) return toast("本文が短すぎてタイトルを生成できません");

    const apiKey = localStorage.getItem("cn_gemini_key");
    if (!apiKey) {
      toast("AI設定 ⚙ から Gemini APIキーを設定してください");
      setIsSettingsOpen(true);
      return;
    }

    const btn = document.getElementById("ai-title-btn");
    if (btn) btn.classList.add("loading");

    try {
      let model = localStorage.getItem("cn_gemini_model") || "gemini-flash-latest";

      const promptTemplate = getStoredPrompt("TITLE");
      const prompt = promptTemplate.replace("{content}", active.content.substring(0, 2000));

      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: "POST",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: 60 }
        })
      });

      if (!res.ok) throw new Error(`HTTP Error ${res.status}: ${res.status === 404 ? 'API Endpoint not found. Please check your URL or Model settings.' : ''}`);
      const data = await res.json();
      let optTitle = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";

      if (optTitle) {
        optTitle = optTitle.replace(/^#\s*/, "").replace(/[\"\'「」]/g, "").trim();
        handleNoteTitleChange(optTitle);
        toast("タイトルを最適化完了しました ✦");
      }
    } catch (e: any) {
      toast("タイトル提案エラー: " + e.message);
    } finally {
      if (btn) btn.classList.remove("loading");
    }
  };

  const buildAnalysisPrompt = (activeNote: Note, options: { allTitles?: boolean; taskBacklink?: boolean; taskAnalysis?: boolean; taskStructure?: boolean; taskNewsDraft?: boolean; taskDeepDiveScreening?: boolean; taskDailyDigest?: boolean; taskGoogleSlides?: boolean } = {}): string => {
    const { allTitles = false, taskBacklink = true, taskAnalysis = true, taskStructure = false, taskNewsDraft = false, taskDeepDiveScreening = false, taskDailyDigest = false, taskGoogleSlides = false } = options;
    const optimizeEnabled = localStorage.getItem("cn_optimize_api_tokens") !== "false";
    const maxCandidatesLimit = parseInt(localStorage.getItem("cn_max_candidates_limit") || "20", 10);
    const maxContentLength = parseInt(localStorage.getItem("cn_max_content_length") || "2500", 10);

    const rawBody = (activeNote.content || activeNote.rawContent || activeNote.columnJ || activeNote.summary || "");
    const compressedContent = compressContent(rawBody, maxContentLength);

    // 類似度に基づく事前フィルタリング
    const getTokens = (text: string) => {
      const t = text.replace(/\s+/g, "").toLowerCase();
      const tokens = new Set<string>();
      for (let i = 0; i < t.length - 1; i++) {
        tokens.add(t.substring(i, i + 2));
      }
      return tokens;
    };
    
    const activeTokens = getTokens(activeNote.title + compressedContent + (activeNote.keywords || ""));

    const scoredNotes = notes
      .filter(n => n.id !== activeNote.id)
      .map(n => {
        const isMentioned = rawBody.toLowerCase().includes(n.title.toLowerCase());
        
        let score = 0;
        if (isMentioned) {
          score += 10000;
        }
        
        const nTokens = getTokens(n.title + n.content.substring(0, 1000) + (n.keywords || ""));
        let matchCount = 0;
        for (const tk of nTokens) {
          if (activeTokens.has(tk)) matchCount++;
        }
        score += matchCount / (activeTokens.size + nTokens.size - matchCount || 1);
        
        return { note: n, score, isMentioned };
      })
      .filter(item => allTitles || item.isMentioned || item.score > 0.01)
      .sort((a, b) => b.score - a.score);

    const targetNotes = allTitles ? scoredNotes : scoredNotes.slice(0, maxCandidatesLimit);

    const existingTitles = targetNotes
      .map(({ note: n, isMentioned }) => {
        const suffix = isMentioned ? " (★本文中で直接言及されています - 接続を強く推奨)" : "";
        if (optimizeEnabled) {
          const folder = getFolder(n);
          let kws = n.keywords || "";
          kws = kws.replace(/\[folder:(.+?)\]/g, "").trim();
          const kwStr = kws ? `, キーワード: ${kws}` : "";
          return `- ${n.title} (フォルダ: ${folder}${kwStr})${suffix}`;
        } else {
          return `- ${n.title}${suffix}`;
        }
      })
      .join("\n");

    const optSummary = localStorage.getItem("cn_ai_opt_summary") === "true";
    const skipKw = localStorage.getItem("cn_ai_opt_skip_keywords");
    const optSkipKeywords = skipKw === null ? true : skipKw === "true";

    // ニュース原稿・ダイジェスト・スライド構成モード（単体ノート）
    if (options.taskNewsDraft || taskDailyDigest || taskGoogleSlides) {
      let extraInstructions = "";
      if (taskDailyDigest) {
        extraInstructions += `\n\n## 🌟 3行の核心 ＋ 1枚のMermaid図（デイリーダイジェスト形式）\n- 以下の構成を含むダイジェスト解説を作成してください：\n  1. 【3行の核心】: 記事の本質的メッセージを3行の箇条書きでシャープに要約。\n  2. 【1枚のMermaid図解】: 全体を俯瞰する完全なMermaid図（theme init行付き）。`;
      }
      if (taskGoogleSlides) {
        extraInstructions += `\n\n## 📊 Googleスライド用構成（1枚完結スライド）
- 記事の内容を、Googleスライド「1枚」で誰が見ても一目で理解できるようにまとめた1枚完結スライド構成（1-Slide Executive Summary）として出力してください。複数枚のスライドに分けず、1枚のスライドとしてレイアウトしてください：
  1. 【スライドタイトル（最重要）】その一日を象徴・総括する「その一日をまとめるひと言（シャープなワンフレーズ見出し）」にしてください。サブタイトルにはその背景・結論を補足する1文を添えてください。
  2. 【3分割ボディレイアウト】
     - [左ブロック: 背景・課題] なぜこの事象が起きているのか（要点箇条書き2〜3点）
     - [中央ブロック: メカニズム図解(Mermaid)] 因果関係やプロセスの流れを示すコンパクトなMermaid図（theme init行付き）
     - [右ブロック: キーファクト・今後の影響] 主要な数値・決定事項・次の展開（要点箇条書き2〜3点）
  3. 【スピーカーノート】: このスライド1枚を投影してプレゼン・説明する際の簡潔なトークスクリプト（30秒〜1分）。`;
      }
      if (taskStructure) {
        extraInstructions += `\n\n## 3. 構造化図解（Mermaid）\n- 本文の比較・時系列・因果関係を示すMermaid図（flowchart または timeline）を作成してください。`;
      }
      let existingTitlesSection = "";
      if (taskBacklink && allTitles) {
        existingTitlesSection = `\n\n【既存ノートのタイトル一覧（関連チェック用）】\n"""\n${existingTitles}\n"""`;
        extraInstructions += `\n- 解説の中で関連する既存ノートを [[記事タイトル]] 形式で自然にリンクしてください。`;
      } else if (taskBacklink) {
        extraInstructions += `\n- 解説の中で言及・関連のあるテーマや記事を [[記事タイトル]] 形式で自然にリンクしてください。`;
      }
      const template = getStoredPrompt("NEWS_DRAFT_SINGLE") || DEFAULT_PROMPTS.NEWS_DRAFT_SINGLE;
      return template
        .replace(/{title}/g, activeNote.title)
        .replace(/{content}/g, compressedContent)
        .replace(/{extraInstructions}/g, extraInstructions)
        .replace(/{existingTitlesSection}/g, existingTitlesSection)
        .trim();
    }

    let hasKeywords = false;
    if (activeNote.keywords) {
      const clean = activeNote.keywords.replace(/\[folder:(.+?)\]/, "").trim();
      if (clean.length > 0) hasKeywords = true;
    }

    const needSummary = taskAnalysis && optSummary;
    const needKeywords = taskAnalysis && !(optSkipKeywords && hasKeywords);

    const jsonFields: string[] = [];
    const instructions: string[] = [];

    if (needKeywords) {
      jsonFields.push(`  "keywords": ["キーワード1", "キーワード2", "キーワード3", "キーワード4", "キーワード5"]`);
      jsonFields.push(`  "new_keywords": ["新規に作成すべきキーワード1", "新規に作成すべきキーワード2"]`);
      instructions.push(`- keywordsは固有名詞・概念・テーマを5〜8個抽出（名詞のみ）`);
      instructions.push(`- new_keywordsはkeywordsの中でまだ既存ノートにないもの`);
    }
    if (needSummary) {
      jsonFields.push(`  "summary": "このメモの要点を2〜3文で日本語でまとめてください"`);
    }
    
    if (taskStructure) {
      jsonFields.push(`    "visual_structure": "該当ノートの比較・時系列・因果関係を示すMermaidコードと簡単な説明文。該当情報がなければ空文字"`);
      instructions.push(`- visual_structureには、「比較できるもの」「時系列で変化したもの」「因果関係があるもの」「情報の階層構造」をMermaid記法の図として出力してください（目的は要約の網羅性ではなく、理解コストの削減）。`);
      instructions.push(`- 【重要】出力形式ルール:
  1. Mermaidの図解は、必ず \`\`\`mermaid [コード] \`\`\` の形式で出力すること。省略や要約（「...」など）をせず、必ず実行可能な完全なコードを出力してください。
  2. Mermaid以外のテキスト（解説やまとめ）も、必ず見出し(#)、箇条書き(-)、太字(**)などのMarkdown記法を使用して構造化すること。
  3. すべてのMermaidコードブロックの先頭に必ず次のinit行を挿入すること: %%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#1f6feb', 'primaryTextColor': '#ffffff', 'primaryBorderColor': '#ffffff', 'lineColor': '#58a6ff', 'textColor': '#ffffff', 'background': '#0d1117', 'mainBkg': '#0d1117', 'nodeBorder': '#ffffff', 'clusterBkg': '#0d1117', 'edgeLabelBackground':'#0d1117', 'fontSize': '16px' }}}%%
  4. グラフ直下に簡単な説明文（100文字程度）をセットで含めること。
  5. 枠からはみ出さないよう、flowchartのノード内やtimelineの項目は短く（1行10文字以内目安）し、必要に応じ<br>で改行すること。
  6. グラフ種別: 量の比較は xychart-beta または pie。xychart-beta は構文が厳格なため、以下の形式を厳守すること。
     【xychart-beta 正解例】: xychart-beta [改行] title "売上比較" [改行] x-axis ["1月", "2月"] [改行] y-axis "万円" 0 --> 100 [改行] bar [50, 80]
  7. Mermaidコードブロック前後には必ず空行を入れること。`);
    }
    
    if (taskBacklink) {
      jsonFields.push(`  "related_notes": ["既存ノートタイトル1", "既存ノートタイトル2"]`);
      if (allTitles) {
        instructions.push(`- related_notesは既存ノートの中から関連するもの・テーマが著しく類似するもの・相互に補完しあうナレッジを抽出（なければ空配列）`);
        instructions.push(`- 特に入力タイトル一覧に「★本文中で直接言及されています」と付いている既存ノートは、本文中で明示的に語られているため、確実に related_notes に含めてください。`);
        instructions.push(`- 既存ノートの持つタグ（フォルダ）や抽出済みキーワード情報を手がかりに、テーマの潜在的なつながりを的確に捉え、リンク判定の抜け漏れがないようにしてください。`);
      } else {
        instructions.push(`- related_notesは本文中で直接言及されている重要な関連テーマや概念記事を抽出（なければ空配列）`);
      }
    }

    if (taskDeepDiveScreening) {
      jsonFields.push(`  "deep_dive": {\n    "priority": "high",\n    "selectionContext": "この記事がなぜこのテーマ・フォルダにおいて取り上げられたのか（選定理由・背景）"\n  }`);
      instructions.push(`- deep_dive.priorityには "high" (高), "medium" (中), "low" (低) のいずれかを指定してください。`);
      instructions.push(`- deep_dive.selectionContextには、この記事がなぜ選ばれ取り上げられたのかの理由と背景を簡潔に記述してください。`);
    }

    const template = getStoredPrompt("ANALYZE");
    const backlinkInstructionHeader = (taskBacklink && allTitles)
      ? "- 上記の【対象のメモ】と、最後にある【既存ノートのタイトル一覧】を必ず最後まで読み込んでから処理を開始してください。\n"
      : "";
    let prompt = template
      .replace("{title}", activeNote.title)
      .replace("{content}", compressedContent)
      .replace("{instructions}", backlinkInstructionHeader + instructions.join("\n"))
      .replace("{jsonFields}", jsonFields.join(",\n"));
      
    if (taskBacklink && allTitles) {
      prompt = prompt.replace("{existingTitles}", existingTitles || "（まだ他のノートはありません）");
    } else {
      prompt = prompt
        .replace(/\n*【既存ノートのタイトル一覧[\s\S]*$/g, "")
        .replace("{existingTitles}", "")
        .trim();
    }
    return prompt;
  };

  const buildBulkAnalysisPrompt = (
    targetNotesList: Note[],
    options: {
      allTitles?: boolean;
      taskBacklink?: boolean;
      taskStructure?: boolean;
      taskNewsDraft?: boolean;
      taskDeepDiveScreening?: boolean;
      taskGoogleSlides?: boolean;
      targetName?: string;
    } = {}
  ): string => {
    const {
      allTitles = false,
      taskBacklink = false,
      taskStructure = false,
      taskNewsDraft = false,
      taskDeepDiveScreening = false,
      taskGoogleSlides = false,
      targetName = "指定フォルダ"
    } = options;
    const optimizeEnabled = localStorage.getItem("cn_optimize_api_tokens") !== "false";

    // フォルダ内の全記事（ID、タイトル、要約、本文）。記事は省略・切り詰めをしない。
    let notesText = "";
    targetNotesList.forEach((activeNote, idx) => {
      const dateStr = activeNote.dateStr ? ` (日付: ${activeNote.dateStr})` : "";
      const folder = getFolder(activeNote);
      const summaryPart = activeNote.summary ? `要約:\n${activeNote.summary}\n` : "";
      const body = String(activeNote.content || activeNote.rawContent || activeNote.columnJ || activeNote.summary || "（本文なし）").trim();
      notesText += `\n---\n[記事${idx + 1}] ID: ${activeNote.id}\nタイトル: ${activeNote.title || "無題"}${dateStr}\nフォルダ: ${folder}\n${summaryPart}本文:\n"""\n${body}\n"""\n`;
    });

    let existingTitlesSection = "";
    if (taskBacklink && allTitles) {
      const existingTitles = notes
        .map(n => {
          if (optimizeEnabled) {
            const folder = getFolder(n);
            let kws = n.keywords || "";
            kws = kws.replace(/\[folder:(.+?)\]/g, "").trim();
            const kwStr = kws ? `, キーワード: ${kws}` : "";
            return `- ${n.title} (フォルダ: ${folder}${kwStr})`;
          } else {
            return `- ${n.title}`;
          }
        })
        .join("\n");
      existingTitlesSection = `\n\n【既存ノートのタイトル一覧（バックリンク・関連チェック用）】\n"""\n${existingTitles}\n"""`;
    }

    // 1. 純粋なJSON抽出・分析タスク（ニュース原稿やスライドの作成指示がない場合）
    // 以前の出力形式（外部AIにJSON配列を出力させてアプリに別途読み込ませる形式）を完全維持
    if (!taskNewsDraft && !taskGoogleSlides) {
      const jsonFields: string[] = [];
      const instructions: string[] = [];

      jsonFields.push(`    "id": "対象ノートのID"`);
      jsonFields.push(`    "title": "記事のタイトル"`);

      if (taskBacklink) {
        jsonFields.push(`    "related_notes": ["既存ノートタイトル1", "既存ノートタイトル2"]`);
        if (allTitles) {
          instructions.push(`- related_notesは下記の【既存ノートのタイトル一覧】の中から、関連するもの・テーマが著しく類似するもの・相互に補完しあうナレッジを抽出してください（なければ空配列 []）。`);
          instructions.push(`- 既存ノートの持つタグ（フォルダ）やキーワード情報を手がかりに、テーマの潜在的なつながりを的確に捉え、リンク判定の抜け漏れがないようにしてください。`);
        } else {
          instructions.push(`- related_notesは対象のメモ一覧同士（フォルダ内の記事間）、または本文中で言及・関連のあるテーマや記事タイトルを抽出してください（なければ空配列 []）。`);
        }
      }

      if (taskStructure) {
        jsonFields.push(`    "visual_structure": "該当ノートの比較・時系列・因果関係を示すMermaidコードと簡単な説明文。該当情報がなければ空文字"`);
        instructions.push(`- visual_structureには、「比較できるもの」「時系列で変化したもの」「因果関係があるもの」「情報の階層構造」をMermaid記法の図として出力してください（目的は要約の網羅性ではなく、理解コストの削減）。`);
        instructions.push(`- 【重要】Mermaid出力ルール: 必ず \`\`\`mermaid [コード] \`\`\` の形式で出力し、コードブロック先頭に必ず次のinit行を挿入してください: %%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#1f6feb', 'primaryTextColor': '#ffffff', 'primaryBorderColor': '#ffffff', 'lineColor': '#58a6ff', 'textColor': '#ffffff', 'background': '#0d1117', 'mainBkg': '#0d1117', 'nodeBorder': '#ffffff', 'clusterBkg': '#0d1117', 'edgeLabelBackground':'#0d1117', 'fontSize': '16px' }}}%%`);
      }

      if (taskDeepDiveScreening) {
        jsonFields.push(`    "selectionContext": "なぜ取り上げられたか（選定理由・背景）"`);
        jsonFields.push(`    "priority": "high / medium / low"`);
        instructions.push(`- selectionContextには、なぜこの記事が取り上げられたか（選定理由・背景）を評価・記述してください。記事本文にない事実は補わず、推測は「推定」と明記してください。`);
        instructions.push(`- priorityには、深掘り優先度として "high"、"medium"、"low" のいずれかを指定してください。`);
      }

      const prompt = `あなたはナレッジベース管理AIです。以下の【対象のメモ一覧】を読み込み、指定された【指示】と【出力形式】に従って、各ノートごとに分析結果を含むJSON配列を出力してください。
外部AIに読み込ませた際にプロンプト部分を見逃さないよう、プロンプト指示文を上部に配置しています。

【指示】
${(taskBacklink && allTitles) ? "- 上記の【対象のメモ一覧】と、下記の【既存ノートのタイトル一覧】を必ず最後まで読み込んでから処理を開始してください。\n" : "- 上記の【対象のメモ一覧】を必ず最後まで読み込んでから処理を開始してください。\n"}${instructions.join("\n")}
- JSON配列のみを返すこと。マークダウンのコードブロック外や前後にテキストによる解説・挨拶は一切出力しないでください。全記事を漏れなく出力してください。

【出力形式】
必ず以下のJSON配列形式のみで返してください。
\`\`\`json
[
  {
${jsonFields.join(",\n")}
  }
]
\`\`\`${existingTitlesSection}

========================================

【対象のメモ一覧（全記事・省略なし）】
${notesText}`;

      return prompt.trim();
    }

    // 2. ニュース原稿・スライド構成作成モード（文章作成が主目的で、必要に応じてJSONを付録とするモード）
    let instructions = "";
    if (taskNewsDraft) {
      instructions += `\n- 【ニュース原稿・解説記事の作成】フォルダ内の記事群を横断的に要約・統合し、リード・全体トレンド・各記事の要点解説・記事間の考察・今後の見通しを網羅した1本のニュース原稿を作成してください。`;
    }
    if (taskGoogleSlides) {
      instructions += `\n- 【Googleスライド用構成（1枚完結スライド）】フォルダ内の記事群全体を、Googleスライド「1枚」で誰が見ても一目で把握できる1枚完結スライド構成（1-Slide Executive Summary）として出力してください。複数枚のスライドに分けず、1枚のスライドとしてレイアウトしてください：
  1. 【スライド表題（最重要）】その一日（または対象期間）の動向を端的に凝縮した「その一日をまとめるひと言（インパクトのあるワンフレーズ見出し）」にしてください。サブタイトルにはその結論を補足する1文を添えてください。
  2. 【3分割ボディレイアウト】
     - [左ブロック: 背景と全体トレンド] フォルダ内記事群に共通する背景・課題（要点箇条書き3点以内）
     - [中央ブロック: 構造・因果・全体相関図(Mermaid)] 記事間のつながりや市場の動きを示す1枚のMermaid図（theme init行付き）
     - [右ブロック: 各記事の要点と今後の見通し] 主要ファクト、注目すべきインパクト、ネクストアクション（要点箇条書き3点以内）
  3. 【スピーカーノート】この1枚スライドを使って全体をプレゼン・説明するための簡潔なトークスクリプト。`;
    }
    if (taskStructure) {
      instructions += `\n- 【構造化図解（Mermaid）】記事群の相互関係・因果関係や時系列推移を完全なMermaid記法の図として出力してください。`;
    }
    if (taskBacklink) {
      if (allTitles) {
        instructions += `\n- 【バックリンク提案】下記の既存ノートタイトル一覧から関連する記事を探索し、[[記事タイトル]] 形式で自然に言及してください。`;
      } else {
        instructions += `\n- 【バックリンク提案】フォルダ内の各記事間や本文中で言及・関連するテーマや記事を探索し、[[記事タイトル]] 形式で自然に言及してください。`;
      }
    }
    if (taskDeepDiveScreening) {
      instructions += `\n- 【深掘り判定】各記事について、選定背景（selectionContext）と深掘り優先度（priority: high / medium / low）を判定してください。`;
    }

    let jsonAppendix = "";
    if (taskDeepDiveScreening || taskBacklink || taskStructure) {
      const appendixFields: string[] = [`    "id": "記事のID"`];
      if (taskBacklink) appendixFields.push(`    "related_notes": ["既存ノートタイトル1", "既存ノートタイトル2"]`);
      if (taskStructure) appendixFields.push(`    "visual_structure": "該当ノートのMermaid図解コード"`);
      if (taskDeepDiveScreening) {
        appendixFields.push(`    "selectionContext": "なぜ取り上げられたか（選定理由・背景）"`);
        appendixFields.push(`    "priority": "high / medium / low"`);
      }

      jsonAppendix = `\n\n## 【付録：システム連携用JSON配列】
- アプリへの反映・個別メタデータ保存用として、原稿の末尾に以下のJSON配列ブロックを出力してください：
\`\`\`json
[
  {
${appendixFields.join(",\n")}
  }
]
\`\`\``;
    }

    const fullPrompt = `以下のフォルダ「${targetName}」（全 ${targetNotesList.length} 件）の記事群を対象に、指定されたタスクを実行してください。

【指示】
${instructions}
${jsonAppendix}${existingTitlesSection}

========================================

【対象のメモ一覧（全記事・省略なし）】
${notesText}`;

    return fullPrompt.trim();
  };

  const handleApplyExternalJSON = () => {
    if (!externalPasteText.trim()) {
      toast("JSONが入力されていません");
      return;
    }
    
    try {
      const isArray = externalPasteText.includes('[') && externalPasteText.indexOf('[') < externalPasteText.indexOf('{');
      
      const jsonStr = externalPasteText.substring(
        isArray ? externalPasteText.indexOf('[') : externalPasteText.indexOf('{'),
        (isArray ? externalPasteText.lastIndexOf(']') : externalPasteText.lastIndexOf('}')) + 1
      );
      
      if (!jsonStr) throw new Error("JSONが見つかりません");
      
      const parsed = parseAIJSON(jsonStr);
      
      if (Array.isArray(parsed)) {
        let updatedCount = 0;
        let newNotesList = [...notes];
        const newDeepDivePriorityMap = { ...deepDivePriorityMap };
        
        parsed.forEach((resultItem: any) => {
          if (!resultItem.id) return;
          const targetIndex = newNotesList.findIndex(n => n.id === resultItem.id);
          if (targetIndex !== -1) {
            const current = newNotesList[targetIndex];
            
            let linkStr = "";
            if (resultItem.related_notes && Array.isArray(resultItem.related_notes)) {
              linkStr = resultItem.related_notes
                .map((title: string) => `[[${title.replace(/^-\s*/, "").replace(/ \(フォルダ:.*$/, "").replace(/ \(★本文中で直接言及されています.*\)/, "").trim()}]]`)
                .join("\n");
            }
            
            let baseText = resultItem.summary || current.summary;
            let newContent = baseText;
            if (linkStr) {
              const existingLinks = baseText.match(/\[\[(.*?)\]\]/g) || [];
              const newLinks = linkStr.split('\n').filter(l => !existingLinks.includes(l));
              if (newLinks.length > 0) {
                newContent = baseText + "\n\n" + newLinks.join('\n');
              }
            }
            if (resultItem.visual_structure) {
              const formatted = formatVisualStructure(resultItem.visual_structure);
              if (formatted) {
                newContent = newContent + "\n\n" + formatted;
              }
            }
            
            // ネストされた deep_dive、またはフラットな priority / selectionContext の両方に対応
            const p = resultItem.deep_dive?.priority || resultItem.priority;
            const ctx = resultItem.deep_dive?.selectionContext || resultItem.selectionContext;
            if (p && ["high", "medium", "low"].includes(p)) {
              newDeepDivePriorityMap[resultItem.id] = p;
              const existingDec = getStoredDecisions().find(d => d.articleId === resultItem.id);
              saveStoredDecision({
                analysisId: existingDec?.analysisId || (Math.random().toString(36).substring(2, 9) + Date.now().toString(36)),
                articleId: resultItem.id,
                articleTitle: current.title,
                articleUrl: current.sourceUrl || "",
                publishedDate: current.dateStr || "",
                registeredDate: existingDec?.registeredDate || formatDateStr(Date.now()),
                existingSummary: current.content || "",
                keywords: current.keywords || "",
                marketTrendSummary: existingDec?.marketTrendSummary || "",
                selectionContext: ctx || existingDec?.selectionContext || "",
                coreClaim: existingDec?.coreClaim || "",
                articleType: existingDec?.articleType || "ニュース・速報",
                currentStage: existingDec?.currentStage || "企画・構想",
                importanceEval: existingDec?.importanceEval || "",
                currentFeasibility: existingDec?.currentFeasibility || "",
                priority: p,
                reasonForDeepDive: existingDec?.reasonForDeepDive || "",
                reasonForSkipping: existingDec?.reasonForSkipping || "",
                missingInformation: existingDec?.missingInformation || "",
                recommendedIssues: existingDec?.recommendedIssues || [],
                ...existingDec
              });
            }
            
            // D列には [folder:〇〇] や長いキーワード群を書き込まず、シンプルなフォルダ名だけを維持
            const folder = getFolder(current);
            const cleanFolder = (folder && folder !== "未分類") ? folder : "";
            const newKeywords = folderColumnSource === "D"
              ? cleanFolder
              : (getFolderFromKeywords(current.keywords || "") !== "未分類" ? getFolderFromKeywords(current.keywords || "") : "");
            
            newNotesList[targetIndex] = {
              ...current,
              content: newContent,
              summary: newContent, // 常に完全同期
              keywords: newKeywords,
              updatedAt: Date.now()
            };
            updatedCount++;
          }
        });
        
        if (updatedCount > 0) {
          setNotes(newNotesList);
          setDeepDivePriorityMap(newDeepDivePriorityMap);
          const active = getActiveNote();
          if (active) {
            triggerLocalSave(newNotesList, active.id);
          } else if (newNotesList.length > 0) {
            triggerLocalSave(newNotesList, newNotesList[0].id);
          }
          toast(`${updatedCount}件のノートを一括更新しました ✦`);
        } else {
          toast("更新対象のノートが見つかりませんでした");
        }
        
        setIsExternalPasteOpen(false);
        setExternalPasteText("");
        
      } else {
        if (!parsed.keywords && !parsed.summary && !parsed.related_notes && !parsed.visual_structure) {
          throw new Error("必要なプロパティ(keywords, summary, related_notes, visual_structure 等)が見つかりません");
        }
        
        setAiResults(parsed);
        setAiPanelOpen(true);
        setIsExternalPasteOpen(false);
        setExternalPasteText("");
        toast("外部AIの結果を読み込みました ✦");
      }
    } catch (e: any) {
      toast("JSONの解析に失敗しました: " + e.message);
    }
  };

  const copyAIPromptForExternal = () => {
    const active = getActiveNote();
    if (!active) return toast("ノートを選択してください");
    setExternalExportTarget({ type: 'single', noteId: active.id });
  };

  const copyAIPromptForFolder = (folderName: string) => {
    const folderNotes = notes.filter(n => getFolder(n) === folderName);
    if (folderNotes.length === 0) return toast("ノートがありません");
    setExternalExportTarget({ type: 'folder', folderName });
  };


  // フォルダごとの要約・本文を一括ダウンロードするハンドラー
  const handleDownloadFolderNotesSidebar = (folderName: string) => {
    const folderNotes = notes.filter(n => getFolder(n) === folderName);
    if (folderNotes.length === 0) {
      toast(`フォルダ「${folderName}」にノートがありません。`);
      return;
    }
    let content = `# フォルダ「${folderName}」 記事・要約まとめ (${folderNotes.length}件)\n`;
    content += `出力日時: ${new Date().toLocaleString()}\n\n`;
    content += "==================================================\n\n";

    folderNotes.forEach((n, idx) => {
      const title = String(n.title || "無題").trim();
      const dateStr = n.dateStr || "";
      const summary = String(n.summary || "").trim();
      const body = String(n.content || n.rawContent || n.columnJ || "").trim();
      const url = n.sourceUrl || "";

      content += `[${idx + 1}] タイトル: ${title}\n`;
      if (dateStr) content += `日付: ${dateStr}\n`;
      if (url) content += `URL: ${url}\n`;
      content += "\n【AI要約・ポイント】\n";
      content += (summary || "（要約なし）") + "\n\n";
      content += "【本文 / 原文】\n";
      content += (body || "（本文なし）") + "\n";
      content += "\n--------------------------------------------------\n\n";
    });

    const safeName = (folderName || "folder").replace(/[\/\?%*:|"<>|\r\n\t]/g, "_").substring(0, 40);
    downloadBlob(content, `folder_notes_${safeName}_${new Date().toISOString().slice(0, 10)}.txt`, "text/plain;charset=utf-8");
    toast(`フォルダ「${folderName}」の要約・本文 (${folderNotes.length}件) をテキストファイルでダウンロードしました！`);
  };

  const copyAIPromptForMajor = (majorName: string) => {
    const majorNotes = notes.filter(n => parseCategory(getFolder(n)).major === majorName);
    if (majorNotes.length === 0) return toast("ノートがありません");
    setExternalExportTarget({ type: 'major', majorName });
  };

  const handleExternalAiExport = async (options: {
    includeAll: boolean;
    taskBacklink: boolean;
    taskStructure: boolean;
    taskNewsDraft?: boolean;
    taskDeepDiveScreening?: boolean;
    taskGoogleSlides?: boolean;
    copyOnly?: boolean;
  }) => {
    const target = externalExportTarget;
    if (!target) return;

    try {
      if (target.type === 'single') {
        const active = (target.noteId ? notes.find(n => n.id === target.noteId) : null) || getActiveNote();
        if (!active) {
          toast("ノートを選択してください");
          return;
        }
        
        const prompt = buildAnalysisPrompt(active, {
          allTitles: options.includeAll,
          taskBacklink: options.taskBacklink,
          taskStructure: options.taskStructure,
          taskNewsDraft: options.taskNewsDraft,
          taskDeepDiveScreening: options.taskDeepDiveScreening,
          taskGoogleSlides: options.taskGoogleSlides,
        });

        if (options.copyOnly) {
          await copyToClipboard(prompt, "プロンプトをクリップボードにコピーしました 📋");
          setExternalExportTarget(null);
          return;
        }
        
        const safeTitle = (active.title || "note").replace(/[\\/:*?"<>|\r\n\t]/g, "_").substring(0, 40).trim() || "note";
        const prefix = options.taskNewsDraft ? "NewsDraft_Prompt_" : (options.taskGoogleSlides ? "Slide_1Page_Prompt_" : "Prompt_AI_Analysis_");
        downloadBlob(prompt, `${prefix}${safeTitle}.txt`, "text/plain;charset=utf-8");

        toast("プロンプトをテキストファイルとしてダウンロードしました ✦");
        setExternalExportTarget(null);
      } else if (target.type === 'folder') {
        const folderNotes = notes.filter(n => getFolder(n) === target.folderName);
        if (folderNotes.length === 0) {
          toast(`フォルダ「${target.folderName}」にノートがありません`);
          return;
        }

        const prompt = buildBulkAnalysisPrompt(folderNotes, {
          allTitles: options.includeAll,
          taskBacklink: options.taskBacklink,
          taskStructure: options.taskStructure,
          taskNewsDraft: options.taskNewsDraft,
          taskDeepDiveScreening: options.taskDeepDiveScreening,
          taskGoogleSlides: options.taskGoogleSlides,
          targetName: target.folderName,
        });

        if (options.copyOnly) {
          await copyToClipboard(prompt, `フォルダ「${target.folderName}」用のプロンプトをコピーしました 📋 (${folderNotes.length}件)`);
          setExternalExportTarget(null);
          return;
        }

        const safeFolderName = (target.folderName || "folder").replace(/[\\/:*?"<>|\r\n\t]/g, "_").substring(0, 40).trim() || "folder";
        const prefix = options.taskNewsDraft ? "NewsDraft_Prompt_" : (options.taskGoogleSlides ? "Slide_1Page_Prompt_" : "Bulk_Prompt_");
        downloadBlob(prompt, `${prefix}${safeFolderName}.txt`, "text/plain;charset=utf-8");
        
        toast(`フォルダ「${target.folderName}」用のプロンプトをダウンロードしました（${folderNotes.length}件） ✦`);
        setExternalExportTarget(null);
      } else if (target.type === 'major') {
        const majorNotes = notes.filter(n => parseCategory(getFolder(n)).major === target.majorName);
        if (majorNotes.length === 0) {
          toast(`大項目「${target.majorName}」にノートがありません`);
          return;
        }

        const prompt = buildBulkAnalysisPrompt(majorNotes, {
          allTitles: options.includeAll,
          taskBacklink: options.taskBacklink,
          taskStructure: options.taskStructure,
          taskNewsDraft: options.taskNewsDraft,
          taskDeepDiveScreening: options.taskDeepDiveScreening,
          taskGoogleSlides: options.taskGoogleSlides,
          targetName: `大項目「${target.majorName}」`,
        });

        if (options.copyOnly) {
          await copyToClipboard(prompt, `大項目「${target.majorName}」用のプロンプトをコピーしました 📋 (${majorNotes.length}件)`);
          setExternalExportTarget(null);
          return;
        }

        const safeMajorName = (target.majorName || "major").replace(/[\\/:*?"<>|\r\n\t]/g, "_").substring(0, 40).trim() || "major";
        const prefix = options.taskNewsDraft ? "NewsDraft_Prompt_Major_" : (options.taskGoogleSlides ? "Slide_1Page_Prompt_Major_" : "Bulk_Prompt_Major_");
        downloadBlob(prompt, `${prefix}${safeMajorName}.txt`, "text/plain;charset=utf-8");
        
        toast(`大項目「${target.majorName}」用のプロンプトをダウンロードしました（${majorNotes.length}件） ✦`);
        setExternalExportTarget(null);
      }
    } catch (e: any) {
      console.error("handleExternalAiExport error:", e);
      toast("出力に失敗しました: " + (e?.message || ""));
      setExternalExportTarget(null);
    }
  };

  const handleAppendFromClipboard = async () => {
    const active = getActiveNote();
    if (!active) return toast("ノートを選択してください");

    try {
      let text = "";
      try {
        text = await navigator.clipboard.readText();
      } catch (clipErr) {
        console.warn("Clipboard API failed, falling back to prompt", clipErr);
        const promptText = window.prompt("クリップボードの読み取り許可がありません。ここにテキストを貼り付けてください:");
        if (promptText === null) return; // User cancelled
        text = promptText;
      }

      if (!text.trim()) {
        return toast("テキストが入力されていません");
      }

      const appendText = (() => {
        const trimmed = text.trim();
        const mermaidKeywords = ['graph', 'flowchart', 'sequenceDiagram', 'classDiagram', 'stateDiagram', 'erDiagram', 'journey', 'gantt', 'pie', 'quadrantChart', 'xychart-beta', 'timeline'];
        const lines = trimmed.split('\n');
        const firstLine = lines[0].toLowerCase();
        const secondLine = lines.length > 1 ? lines[1].toLowerCase() : "";
        const isMermaid = mermaidKeywords.some(kw => firstLine.includes(kw) || secondLine.includes(kw)) || trimmed.startsWith('%%{init');
        
        if (isMermaid && !trimmed.includes('```mermaid')) {
          return "```mermaid\n" + trimmed + "\n```\n";
        }
        return text;
      })();

      const nextContent = (active.content ? active.content.trim() + "\n\n" : "") + appendText;
      const updated: Note = {
        ...active,
        content: nextContent,
        summary: nextContent, // E列（summary）にも同一内容を完全に反映
        updatedAt: Date.now()
      };
      let newList: Note[] = [];
      setNotes(prev => {
        newList = prev.map(n => n.id === active.id ? updated : n);
        notesRef.current = newList;
        triggerLocalSave(newList, active.id);
        return newList;
      });
      scheduleDelayedSave(updated);
      toast("内容を末尾に追記し、自動保存予約しました ✦");
    } catch (e: any) {
      console.error(e);
      toast("追記に失敗しました。");
    }
  };

  const updateActiveNoteContent = (newContent: string) => {
    const active = getActiveNote();
    if (!active) return;
    const updated: Note = {
      ...active,
      content: newContent,
      summary: newContent,
      updatedAt: Date.now()
    };
    let newList: Note[] = [];
    setNotes(prev => {
      newList = prev.map(n => n.id === active.id ? updated : n);
      notesRef.current = newList;
      triggerLocalSave(newList, active.id);
      return newList;
    });
    scheduleDelayedSave(updated);
  };

  // ★ 画像タグの検索は文字列検索で行う。
  // Base64（数百KB〜数MB）を new RegExp に埋め込むと実行時に「Regular expression too large」で例外になり、
  // 削除・サイズ変更・移動・再トリミングの各ボタンが全て無反応になるため、正規表現は使わない。
  const findImageTag = (
    content: string,
    imgUrl: string
  ): { start: number; end: number; alt: string; size: string; tag: string } | null => {
    if (!content || !imgUrl) return null;
    const needle = `](${imgUrl})`;
    let from = 0;
    while (true) {
      const idx = content.indexOf(needle, from);
      if (idx === -1) return null;
      const bs = content.lastIndexOf("![", idx);
      if (bs !== -1) {
        const inner = content.slice(bs + 2, idx);
        if (!inner.includes("]") && !inner.includes("\n")) {
          const pipe = inner.indexOf("|");
          const alt = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
          const size = (pipe === -1 ? "" : inner.slice(pipe + 1)).trim();
          const end = idx + needle.length;
          return { start: bs, end, alt, size, tag: content.slice(bs, end) };
        }
      }
      from = idx + needle.length;
    }
  };

  const getImageInfoFromNote = (imgUrl: string): { comment: string; size: string } => {
    const active = getActiveNote();
    if (!active || !active.content) return { comment: "", size: "260px" };
    const f = findImageTag(active.content, imgUrl);
    if (f) {
      return { comment: f.alt, size: f.size || "260px" };
    }
    return { comment: "", size: "260px" };
  };

  const handleImageClick = (imgUrl: string) => {
    setPreviewImageModalUrl(null);
    setMode("edit");
    setTimeout(() => {
      if (editorRef.current) {
        const active = getActiveNote();
        const content = active?.content || "";
        const idx = content.indexOf(imgUrl);
        if (idx !== -1) {
          const before = content.lastIndexOf("![", idx);
          const targetPos = before !== -1 ? before : idx;
          editorRef.current.focus();
          editorRef.current.setSelectionRange(targetPos, targetPos);

          const textUpToTarget = content.substring(0, targetPos);
          const lineCount = textUpToTarget.split("\n").length;
          const totalLines = content.split("\n").length;
          const scrollFraction = lineCount / Math.max(1, totalLines);
          editorRef.current.scrollTop = scrollFraction * editorRef.current.scrollHeight;
        } else {
          editorRef.current.focus();
        }
      }
    }, 80);
    toast("編集画面に切り替えました ✏️");
  };

  const handleResizeImage = (imgUrl: string, newSize: string) => {
    const active = getActiveNote();
    if (!active || !active.content) return;

    const f = findImageTag(active.content, imgUrl);
    if (!f) return toast("画像が見つかりませんでした");
    const replacement = f.alt ? `![${f.alt}|${newSize}](${imgUrl})` : `![|${newSize}](${imgUrl})`;
    const newContent = active.content.slice(0, f.start) + replacement + active.content.slice(f.end);

    if (newContent !== active.content) {
      updateActiveNoteContent(newContent);
      toast(`画像サイズを ${newSize} に変更しました ✦`);
    }
  };

  const handleMoveImage = (imgUrl: string, direction: 'up' | 'down' | 'top' | 'bottom') => {
    const active = getActiveNote();
    if (!active || !active.content) return;

    const found = findImageTag(active.content, imgUrl);
    if (!found) return toast("画像が見つかりませんでした");

    const fullImgTag = found.tag;
    const rawBlocks = active.content.split(/\n\n+/);
    const imgBlockIdx = rawBlocks.findIndex(b => b.includes(fullImgTag));
    if (imgBlockIdx === -1) return toast("画像の配置位置を特定できませんでした");

    let blocks: string[] = [];
    rawBlocks.forEach((b, idx) => {
      if (idx === imgBlockIdx) {
        const trimmed = b.trim();
        if (trimmed === fullImgTag) {
          blocks.push(fullImgTag);
        } else {
          const parts = b.split(fullImgTag);
          if (parts[0] && parts[0].trim()) blocks.push(parts[0].trim());
          blocks.push(fullImgTag);
          if (parts[1] && parts[1].trim()) blocks.push(parts[1].trim());
        }
      } else {
        if (b.trim()) blocks.push(b.trim());
      }
    });

    const currentIndex = blocks.findIndex(b => b === fullImgTag);
    if (currentIndex === -1) return;

    if (direction === 'top') {
      const isFirstBlockTitle = /^#\s+/.test(blocks[0]);
      const targetIdx = isFirstBlockTitle ? 1 : 0;
      if (currentIndex === targetIdx) {
        return toast("すでに記事の先頭に配置されています");
      }
      const [imgItem] = blocks.splice(currentIndex, 1);
      blocks.splice(targetIdx, 0, imgItem);
      toast("画像を記事の先頭に移動しました ⤒✦");
    } else if (direction === 'bottom') {
      if (currentIndex === blocks.length - 1) {
        return toast("すでに記事の末尾に配置されています");
      }
      const [imgItem] = blocks.splice(currentIndex, 1);
      blocks.push(imgItem);
      toast("画像を記事の末尾に移動しました ⤓✦");
    } else if (direction === 'up') {
      if (currentIndex === 0) {
        return toast("これ以上上には移動できません");
      }
      if (currentIndex === 1 && /^#\s+/.test(blocks[0])) {
        return toast("記事タイトルより上には移動できません");
      }
      const temp = blocks[currentIndex - 1];
      blocks[currentIndex - 1] = blocks[currentIndex];
      blocks[currentIndex] = temp;
      toast("画像を1段落上へ移動しました ↑✦");
    } else if (direction === 'down') {
      if (currentIndex >= blocks.length - 1) {
        return toast("これ以上下には移動できません");
      }
      const temp = blocks[currentIndex + 1];
      blocks[currentIndex + 1] = blocks[currentIndex];
      blocks[currentIndex] = temp;
      toast("画像を1段落下へ移動しました ↓✦");
    }

    const newContent = blocks.join("\n\n");
    updateActiveNoteContent(newContent);
  };

  const handleDeleteImage = (imgUrl: string) => {
    const active = getActiveNote();
    if (!active || !active.content) return;
    // 確認はアプリ内ダイアログ（deleteImageTarget）で実施済み

    let work = active.content;
    let f = findImageTag(work, imgUrl);
    while (f) {
      let s0 = f.start;
      while (s0 > 0 && /\s/.test(work[s0 - 1])) s0--;
      let e0 = f.end;
      while (e0 < work.length && /\s/.test(work[e0])) e0++;
      work = work.slice(0, s0) + "\n\n" + work.slice(e0);
      f = findImageTag(work, imgUrl);
    }
    const newContent = work.replace(/\n\s*\n\s*\n/g, "\n\n").trim();

    if (newContent !== active.content) {
      updateActiveNoteContent(newContent);
      toast("画像を削除しました 🗑️✦");
    } else {
      toast("削除対象の画像が見つかりませんでした");
    }
  };

  const handleInsertCroppedImage = (
    imageDataUrl: string,
    comment: string = "",
    size: string = "260px",
    position: 'cursor' | 'top' | 'bottom' = "cursor"
  ) => {
    const active = getActiveNote();
    if (!active) return toast("ノートを選択してください");

    const cleanComment = (comment || "").trim();
    const cleanSize = (size || "260px").trim();
    const imgTag = cleanComment ? `![${cleanComment}|${cleanSize}](${imageDataUrl})` : `![|${cleanSize}](${imageDataUrl})`;
    const imgMarkdown = `\n\n${imgTag}\n\n`;

    let nextContent = "";
    if (cropModalInitialImage && active.content.includes(cropModalInitialImage)) {
      const oldFound = findImageTag(active.content, cropModalInitialImage);
      const removeOld = (c: string): string => {
        const ff = findImageTag(c, cropModalInitialImage);
        return ff ? c.slice(0, ff.start) + c.slice(ff.end) : c;
      };

      if (position === 'top') {
        const contentWithoutOld = removeOld(active.content).replace(/\n\s*\n\s*\n/g, "\n\n");
        const titleMatch = contentWithoutOld.match(/^#\s+[^\n]+\n*/);
        if (titleMatch) {
          nextContent = titleMatch[0] + "\n" + imgTag + "\n\n" + contentWithoutOld.substring(titleMatch[0].length).trimStart();
        } else {
          nextContent = imgTag + "\n\n" + contentWithoutOld.trimStart();
        }
        toast("画像をトリミングし、ノート先頭へ移動しました 🖼️✦");
      } else if (position === 'bottom') {
        const contentWithoutOld = removeOld(active.content).replace(/\n\s*\n\s*\n/g, "\n\n");
        nextContent = contentWithoutOld.trim() + "\n\n" + imgTag + "\n";
        toast("画像をトリミングし、ノート末尾へ移動しました 🖼️✦");
      } else {
        if (oldFound) {
          nextContent = active.content.slice(0, oldFound.start) + imgTag + active.content.slice(oldFound.end);
        } else {
          const at = active.content.indexOf(cropModalInitialImage);
          nextContent = active.content.slice(0, at) + imageDataUrl + active.content.slice(at + cropModalInitialImage.length);
        }
        toast("既存の画像をトリミングした画像に差し替えました ✂️✦");
      }
    } else if (position === 'top') {
      const titleMatch = active.content.match(/^#\s+[^\n]+\n*/);
      if (titleMatch) {
        nextContent = titleMatch[0] + "\n" + imgTag + "\n\n" + active.content.substring(titleMatch[0].length).trimStart();
      } else {
        nextContent = imgTag + "\n\n" + active.content;
      }
      toast("画像をノート先頭（タイトル直下）に挿入しました 🖼️✦ プレビューを表示中");
    } else if (position === 'bottom') {
      nextContent = (active.content ? active.content.trim() + "\n\n" : "") + imgTag + "\n";
      toast("画像をノート末尾に挿入しました 🖼️✦ プレビューを表示中");
    } else if (mode === "edit" && editorRef.current) {
      const len = active.content.length;
      const sel = lastEditorSelRef.current;
      const start = Math.min(len, sel ? sel.start : (editorRef.current.selectionStart || 0));
      const end = Math.min(len, sel ? sel.end : (editorRef.current.selectionEnd || 0));
      const before = active.content.substring(0, start);
      const after = active.content.substring(end);
      nextContent = before + imgMarkdown + after;
      toast("画像をカーソル位置に挿入しました 🖼️✦ プレビューを表示中");
    } else {
      nextContent = (active.content ? active.content.trim() + "\n\n" : "") + imgTag + "\n";
      toast("画像をノートに挿入しました 🖼️✦ プレビューを表示中");
    }

    setCropModalInitialImage(null);
    setCropModalInitialAlt("");
    setCropModalInitialSize("260px");
    updateActiveNoteContent(nextContent);

    // ★ プレビューモードに自動切り替えし、挿入された画像へスムーズスクロール＆ハイライト
    setMode("preview");
    setTimeout(() => {
      const previewEl = document.getElementById("preview");
      if (previewEl) {
        const images = previewEl.querySelectorAll("img");
        if (images.length > 0) {
          const targetImg = position === 'top' ? images[0] : images[images.length - 1];
          targetImg?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          targetImg?.classList.add("ring-4", "ring-rose-500", "ring-offset-2");
          setTimeout(() => {
            targetImg?.classList.remove("ring-4", "ring-rose-500", "ring-offset-2");
          }, 2500);
        }
      }
    }, 120);
  };

  const runVisualExtraction = async () => {
    const active = getActiveNote();
    if (!active) return toast("ノートを選択してください");
    if (active.content.trim().length < 15) return toast("内容が短すぎます");
    
    setIsExtractingStructure(true);
    
    const template = getStoredPrompt("EXTRACT_STRUCTURE");
    const promptText = template.replace("{content}", active.columnJ || active.content);

    await copyToClipboard(promptText, "外部AI用のプロンプトをコピーしました📋 ChatGPT等に貼り付けて実行し、得られた結果をこのノートの本文に貼り付けてください");
    setIsExtractingStructure(false);
  };


  const runGeminiAnalysis = async () => {

    const active = getActiveNote();
    if (!active) return toast("ノートを選択してください");
    if (active.content.trim().length < 15) return toast("内容が短すぎます");

    const apiKey = localStorage.getItem("cn_gemini_key");
    if (!apiKey) {
      toast("まずAI設定 ⚙ から Gemini APIキーを設定してください");
      setIsSettingsOpen(true);
      return;
    }

    setAiIsLoading(true);
    setAiPanelOpen(true);

    const prompt = buildAnalysisPrompt(active);

    const optSummary = localStorage.getItem("cn_ai_opt_summary") === "true";
    const skipKw = localStorage.getItem("cn_ai_opt_skip_keywords");
    const optSkipKeywords = skipKw === null ? true : skipKw === "true";

    let hasKeywords = false;
    if (active.keywords) {
      const clean = active.keywords.replace(/\[folder:(.+?)\]/, "").trim();
      if (clean.length > 0) hasKeywords = true;
    }

    const needSummary = optSummary;
    const needKeywords = !(optSkipKeywords && hasKeywords);

    try {
      let model = localStorage.getItem("cn_gemini_model") || "gemini-flash-latest";

      const temperature = parseFloat(localStorage.getItem("cn_gemini_temp") || "0.1");
      const maxOutputTokens = parseInt(localStorage.getItem("cn_gemini_tokens") || "1200", 10);

      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: "POST",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature, maxOutputTokens, response_mime_type: "application/json" }
        })
      });

      if (!res.ok) throw new Error("API call failed");
      const rData = await res.json();
      const rawText = rData.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const resultObj = parseAIJSON(rawText);

      setAiResults(resultObj);

      // D列には [folder:〇〇] や長いキーワード群を書き込まず、シンプルなフォルダ名だけを維持
      const currentFolder = getFolder(active);
      const cleanFolder = (currentFolder && currentFolder !== "未分類") ? currentFolder : "";
      const cleanKeywords = folderColumnSource === "D"
        ? cleanFolder
        : (getFolderFromKeywords(active.keywords || "") !== "未分類" ? getFolderFromKeywords(active.keywords || "") : "");

      const newSummary = (needSummary && resultObj.summary) ? resultObj.summary : (active.content || active.summary);
      const updated = {
        ...active,
        keywords: cleanKeywords, // D列にはシンプルなフォルダ名のみを維持
        summary: newSummary,
        content: newSummary, // E列用に同期
        updatedAt: Date.now()
      };

      let newList: Note[] = [];
      setNotes(prev => {
        newList = prev.map(n => n.id === active.id ? updated : n);
        notesRef.current = newList;
        triggerLocalSave(newList, active.id);
        return newList;
      });
      pushNoteToServer(updated);

      toast("AI分析完了しました ✦");
    } catch (e: any) {
      toast("AI解析エラー: " + e.message);
    } finally {
      setAiIsLoading(false);
    }
  };

  const insertSingleKeyword = (kw: string) => {
    const active = getActiveNote();
    if (!active) return;

    if (active.content.includes(`[[${kw}]]`)) {
      return toast(`[[${kw}]] は既に挿入されています`);
    }

    let nextContent = active.content;
    if (nextContent.includes("## キーワード")) {
      nextContent = nextContent.replace("## キーワード", `## キーワード\n- [[${kw}]]`);
    } else {
      nextContent = nextContent.trimEnd() + `\n\n## キーワード\n- [[${kw}]]`;
    }

    handleNoteContentChange(nextContent);
    toast(`[[${kw}]] を挿入しました`);
  };

  const insertAllKeywordsChain = () => {
    const active = getActiveNote();
    if (!active || !aiResults) return;

    const allKws = [...new Set([
      ...(aiResults.keywords || []),
      ...(aiResults.new_keywords || [])
    ])];

    const uninserted = allKws.filter(k => !active.content.includes(`[[${k}]]`));
    if (uninserted.length === 0) return toast("全キーワードは既に挿入済みです");

    let nextContent = active.content.trimEnd();
    const listLines = uninserted.map(k => `- [[${k}]]`).join("\n");

    if (nextContent.includes("## キーワード")) {
      nextContent = nextContent.replace("## キーワード", `## キーワード\n${listLines}`);
    } else {
      nextContent += `\n\n## キーワード\n${listLines}`;
    }

    handleNoteContentChange(nextContent);
    toast(`${uninserted.length}個のキーワードを挿入しました ✦`);
  };

  const insertAiSummaryQuote = () => {
    const active = getActiveNote();
    if (!active || !aiResults?.summary) return;

    const quotePrefix = `> [!NOTE] AI要約 (${new Date().toLocaleDateString("ja-JP")})`;
    const blockText = `${quotePrefix}\n> ${aiResults.summary.replace(/\n/g, "\n> ")}\n\n`;

    let nextContent = active.content;
    const titleMatch = nextContent.match(/^# .+\n/);

    if (titleMatch) {
      nextContent = nextContent.replace(titleMatch[0], titleMatch[0] + "\n" + blockText);
    } else {
      nextContent = blockText + nextContent;
    }

    handleNoteContentChange(nextContent);
    toast("要約を挿入しました ✦");
  };

  const insertRelatedNotesLinks = () => {
    const active = getActiveNote();
    if (!active || !aiResults?.related_notes) return;

    const bulletList = aiResults.related_notes.map((t: string) => `- [[${t}]]`).join("\n");
    const nextContent = active.content.trimEnd() + `\n\n## 関連ノート\n${bulletList}`;

    handleNoteContentChange(nextContent);
    toast("関連リンクを末尾にバインドしました");
  };

  // Group notes dynamically based on categorized Folder tags (Hierarchical: Major Category -> Minor Category -> Notes)
  const categorizedData = useMemo(() => {
    const queryRaw = searchQuery.toLowerCase().trim();
    const queryTerms = queryRaw ? queryRaw.split(/[\s\u3000]+/).filter(Boolean) : [];
    const startYMD = filterStartDate.trim();
    const endYMD = filterEndDate.trim();
    const folderOf = (n: Note) => (folderColumnSource === "N" ? getFolderFromColumnN(n) : getFolderFromKeywords(n.keywords));

    const groups: { [folderName: string]: Note[] } = {};
    const majorMap: { [major: string]: { directNotes: Note[]; subMap: { [minor: string]: Note[] } } } = {};

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (startYMD || endYMD) {
        const noteYMD = getNoteYMD(n);
        if (!noteYMD) continue;
        if (startYMD && noteYMD < startYMD) continue;
        if (endYMD && noteYMD > endYMD) continue;
      }

      if (deepDiveFilter !== "all") {
        if (deepDivePriorityMap[n.id] !== deepDiveFilter) continue;
      }

      const folderName = folderOf(n);
      const parsed = parseCategory(folderName);

      if (queryTerms.length > 0) {
        const titleLower = n.title.toLowerCase();
        const contentLower = n.content.toLowerCase();
        const folderLower = folderName.toLowerCase();
        const majorLower = parsed.major.toLowerCase();
        const minorLower = parsed.minor.toLowerCase();
        const allMatched = queryTerms.every(
          (term) =>
            titleLower.includes(term) ||
            contentLower.includes(term) ||
            folderLower.includes(term) ||
            majorLower.includes(term) ||
            minorLower.includes(term)
        );
        if (!allMatched) continue;
      }

      if (!groups[folderName]) groups[folderName] = [];
      groups[folderName].push(n);

      const { major, minor } = parsed;
      if (!majorMap[major]) {
        majorMap[major] = { directNotes: [], subMap: {} };
      }
      if (minor) {
        if (!majorMap[major].subMap[minor]) {
          majorMap[major].subMap[minor] = [];
        }
        majorMap[major].subMap[minor].push(n);
      } else {
        majorMap[major].directNotes.push(n);
      }
    }

    // Sort notes inside each group according to noteSortMode (西暦・月・日単位でソート)
    const sortNoteList = (list: Note[]) => {
      list.sort((a, b) => {
        if (noteSortMode === "date-desc" || noteSortMode === "date-asc") {
          return compareNotesByDate(a, b, noteSortMode);
        } else if (noteSortMode === "updated-desc") {
          return (b.updatedAt || 0) - (a.updatedAt || 0);
        } else if (noteSortMode === "title-asc") {
          return a.title.localeCompare(b.title, "ja");
        }
        return compareNotesByDate(a, b, "date-desc");
      });
    };

    Object.keys(groups).forEach(folder => {
      sortNoteList(groups[folder]);
    });

    const majorGroups: { [major: string]: { major: string; totalCount: number; directNotes: Note[]; subcategories: Array<{ minor: string; fullName: string; notes: Note[] }> } } = {};
    Object.keys(majorMap).forEach(major => {
      sortNoteList(majorMap[major].directNotes);
      const subcategories: Array<{ minor: string; fullName: string; notes: Note[] }> = [];
      let totalCount = majorMap[major].directNotes.length;

      Object.keys(majorMap[major].subMap).forEach(minor => {
        const subNotes = majorMap[major].subMap[minor];
        sortNoteList(subNotes);
        totalCount += subNotes.length;
        subcategories.push({
          minor,
          fullName: `${major} ${minor}`,
          notes: subNotes
        });
      });

      subcategories.sort((a, b) => a.minor.localeCompare(b.minor, "ja"));

      majorGroups[major] = {
        major,
        totalCount,
        directNotes: majorMap[major].directNotes,
        subcategories
      };
    });

    const sortedFolders = Object.keys(groups).sort((a, b) => {
      if (a === "未分類") return 1;
      if (b === "未分類") return -1;
      return b.localeCompare(a); // Descending chronological folder naming
    });

    const sortedMajors = Object.keys(majorGroups).sort((a, b) => {
      if (a === "未分類") return 1;
      if (b === "未分類") return -1;
      if (a === "要確認" && b === "未分類") return -1;
      if (b === "要確認" && a === "未分類") return 1;
      if (a === "要確認") return 1;
      if (b === "要確認") return -1;
      return a.localeCompare(b, "ja");
    });

    return { groups, sortedFolders, majorGroups, sortedMajors };
  }, [notes, searchQuery, filterStartDate, filterEndDate, deepDiveFilter, deepDivePriorityMap, folderColumnSource, noteSortMode]);

  const getCategorizedNotes = () => categorizedData;

  const getFilteredAndSortedNotesForQuiz = (): Note[] => {
    const { groups, sortedFolders } = getCategorizedNotes();
    const result: Note[] = [];
    sortedFolders.forEach(folder => {
      if (groups[folder]) {
        result.push(...groups[folder]);
      }
    });
    return result.length > 0 ? result : notes;
  };

  const toggleFolderCollapse = (folderName: string) => {
    setCollapsedFolders(prev => {
      const isSearching = searchQuery.trim().length > 0;
      const defaultCollapsed = isSearching ? false : true;
      const current = prev[folderName] ?? defaultCollapsed;
      return {
        ...prev,
        [folderName]: !current
      };
    });
  };

  const collapseAllFolders = () => {
    const nextCollapsed: { [f: string]: boolean } = {};
    const { sortedMajors, majorGroups, sortedFolders } = getCategorizedNotes();
    sortedMajors.forEach(major => {
      nextCollapsed[major] = true;
      majorGroups[major].subcategories.forEach(sub => {
        nextCollapsed[sub.fullName] = true;
      });
    });
    sortedFolders.forEach(folder => {
      nextCollapsed[folder] = true;
    });
    setCollapsedFolders(nextCollapsed);
    toast("全てのフォルダを折りたたみました ✦");
  };

  const expandAllFolders = () => {
    const nextCollapsed: { [f: string]: boolean } = {};
    const { sortedMajors, majorGroups, sortedFolders } = getCategorizedNotes();
    sortedMajors.forEach(major => {
      nextCollapsed[major] = false;
      majorGroups[major].subcategories.forEach(sub => {
        nextCollapsed[sub.fullName] = false;
      });
    });
    sortedFolders.forEach(folder => {
      nextCollapsed[folder] = false;
    });
    setCollapsedFolders(nextCollapsed);
    toast("全てのフォルダを展開しました ✦");
  };

  // バックグラウンド・画面消灯時再生用の無音オーディオURL生成（Web Speech APIの停止を防ぐキープアライブ）
  const getSilentAudioUrl = (): string => {
    try {
      const sampleRate = 8000;
      const numSamples = sampleRate * 2; // 2秒の無音
      const buffer = new ArrayBuffer(44 + numSamples);
      const view = new DataView(buffer);

      view.setUint32(0, 0x52494646, false); // 'RIFF'
      view.setUint32(4, 36 + numSamples, true);
      view.setUint32(8, 0x57415645, false); // 'WAVE'
      view.setUint32(12, 0x666d7420, false); // 'fmt '
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); // PCM
      view.setUint16(22, 1, true); // Mono
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate, true);
      view.setUint16(32, 1, true);
      view.setUint16(34, 8, true);
      view.setUint32(36, 0x64617461, false); // 'data'
      view.setUint32(40, numSamples, true);

      const uint8 = new Uint8Array(buffer, 44, numSamples);
      uint8.fill(128); // 8-bit PCM 無音中心値

      const blob = new Blob([buffer], { type: "audio/wav" });
      return URL.createObjectURL(blob);
    } catch (e) {
      console.warn("Failed to generate silent audio blob", e);
      return "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
    }
  };

  const startAudioKeepAlive = (note?: Note) => {
    try {
      const isDeviceSpeech = typeof window !== "undefined" && (localStorage.getItem("cn_use_device_speech") === "true" || !localStorage.getItem("cn_gcp_tts_key"));
      // 端末音声（Web Speech API）利用時は、HTML5 audioタグを再生すると音声出力排他制御によりWeb Speechがキャンセルされる場合があるため、
      // 画面消灯防止（WakeLock）とMediaSessionのみを適用し、audio.play()は実行しない
      if (!isDeviceSpeech) {
        if (!keepAliveAudioRef.current) {
          const el = new Audio();
          el.loop = true;
          el.volume = 0.01;
          keepAliveAudioRef.current = el;
        }
        const audio = keepAliveAudioRef.current;
        if (audio.paused || !audio.src) {
          audio.src = getSilentAudioUrl();
          audio.play().catch(e => {
            console.warn("Keepalive audio play:", e);
          });
        }
      }

      // 画面の自動消灯を防止（利用中の画面保持）
      if (typeof navigator !== "undefined" && 'wakeLock' in navigator && !wakeLockRef.current) {
        (navigator as any).wakeLock.request('screen').then((lock: any) => {
          wakeLockRef.current = lock;
          lock.addEventListener('release', () => {
            wakeLockRef.current = null;
          });
        }).catch(() => {});
      }

      // MediaSession 設定（画面消灯時や他アプリ利用時でもバックグラウンド再生を維持・通知バー操作対応）
      if (typeof navigator !== "undefined" && 'mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: note?.title || 'Connected Notes',
          artist: `${(note ? getFolder(note) : '') || 'ノート'} (読み上げ中)`,
          album: 'Connected Notes'
        });

        // 端末音声時はブラウザの無音自動検出によるpause誤爆を防ぐため、MediaSession再生状態の強制は避ける
        if (!isDeviceSpeech) {
          navigator.mediaSession.playbackState = 'playing';
          navigator.mediaSession.setActionHandler('pause', () => {
            stopTts();
          });
        }

        navigator.mediaSession.setActionHandler('play', () => {
          if (isDeviceSpeech) {
            if (typeof window !== "undefined" && "speechSynthesis" in window && window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            }
          } else {
            if (audioRef.current && audioRef.current.paused) {
              audioRef.current.play().catch(() => {});
            }
          }
        });

        navigator.mediaSession.setActionHandler('stop', () => {
          stopTts();
        });

        navigator.mediaSession.setActionHandler('nexttrack', () => {
          if (!isDeviceSpeech && audioRef.current) {
            audioRef.current.pause();
          }
          setTtsQueue(prev => prev.slice(1));
        });
      }
    } catch (err) {
      console.warn("startAudioKeepAlive error:", err);
    }
  };

  const stopAudioKeepAlive = () => {
    try {
      if (keepAliveAudioRef.current) {
        keepAliveAudioRef.current.pause();
        keepAliveAudioRef.current.removeAttribute('src');
        keepAliveAudioRef.current.load();
      }
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      if (typeof navigator !== "undefined" && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
        try {
          navigator.mediaSession.setActionHandler('play', null);
          navigator.mediaSession.setActionHandler('pause', null);
          navigator.mediaSession.setActionHandler('stop', null);
          navigator.mediaSession.setActionHandler('nexttrack', null);
        } catch (_) {}
      }
    } catch (err) {
      console.warn("stopAudioKeepAlive error:", err);
    }
  };

  // 画面点灯や他アプリからブラウザ復帰時の音声再開ハンドラ
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (isTtsPlaying && isDeviceSpeakingRef.current) {
          if (typeof window !== "undefined" && "speechSynthesis" in window) {
            if (window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            }
          }
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isTtsPlaying]);

  // TTS Initialization and Handlers
  useEffect(() => {
    const audio = new Audio();
    audio.onended = () => {
      setTtsQueue(prev => prev.slice(1));
    };
    audio.onerror = (e) => {
      if (!audio.src || audio.src === window.location.href) return;
      console.error("Audio error", e);
      setIsTtsPlaying(false);
      toast("音声の再生に失敗しました");
    };
    audioRef.current = audio;
    return () => {
      audio.pause();
      audio.src = "";
      stopAudioKeepAlive();
    };
  }, []);

  useEffect(() => {
    isTtsPlayingRef.current = isTtsPlaying;
  }, [isTtsPlaying]);

  useEffect(() => {
    if (isTtsPlaying && !isTtsLoading && ttsQueue.length > 0) {
      const isDevice = localStorage.getItem("cn_use_device_speech") === "true" || !localStorage.getItem("cn_gcp_tts_key");
      if (isDevice) {
        if (!isDeviceSpeakingRef.current) {
          playNextTts();
        }
      } else {
        if (!audioRef.current || audioRef.current.paused) {
          playNextTts();
        }
      }
    } else if (ttsQueue.length === 0 && isTtsPlaying) {
      setIsTtsPlaying(false);
      isTtsPlayingRef.current = false;
      isDeviceSpeakingRef.current = false;
      stopAudioKeepAlive();
      toast("すべての記事の読み上げが完了しました ✦");
    }
  }, [isTtsPlaying, ttsQueue, isTtsLoading]);

  // 読み上げ中のテキスト位置に合わせて画面を自然に下方向へ追従スクロールする関数
  // （画面の下側中盤〜約62%に到達した時点で、その部分が見えるようにしつつスムーズに下へスクロール）
  const scrollSpeechIntoView = useCallback((chunkText: string) => {
    const container = previewRef.current;
    if (!container || !chunkText) return;
    if (isAutoScrollingRef.current) return;

    const rawSnippet = chunkText.trim();
    if (!rawSnippet) return;

    // 検索用スニペット（Markdown記号や空白・句読点を除去した先頭文字）
    const cleanSnippet = rawSnippet.replace(/[\s\r\n#*`_\[\]()\-•>|。、！？]/g, "").slice(0, 14);
    if (cleanSnippet.length < 2) return;

    // 1. 直近の該当HTML要素を探す
    const elements = container.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, div.list-item, div.check-row");
    let targetEl: HTMLElement | null = null;

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i] as HTMLElement;
      if (el.clientHeight > container.clientHeight * 1.5) continue;
      const elText = (el.textContent || "").replace(/[\s\r\n#*`_\[\]()\-•>|。、！？]/g, "");
      if (elText.includes(cleanSnippet)) {
        targetEl = el;
        break;
      }
    }

    // 2. 見つからない場合はテキストノードを走査
    if (!targetEl) {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const nodeText = (node.textContent || "").replace(/[\s\r\n#*`_\[\]()\-•>|。、！？]/g, "");
        if (nodeText.includes(cleanSnippet)) {
          targetEl = node.parentElement;
          break;
        }
      }
    }

    if (!targetEl) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = targetEl.getBoundingClientRect();

    let itemTop = elRect.top;
    let itemBottom = elRect.bottom;

    // 段落が長い場合、該当文のテキストノードからピンポイントでRangeRectを取得
    try {
      const walker = document.createTreeWalker(targetEl, NodeFilter.SHOW_TEXT, null);
      let textNode: Node | null;
      while ((textNode = walker.nextNode())) {
        const val = (textNode.textContent || "").replace(/[\s\r\n#*`_\[\]()\-•>|。、！？]/g, "");
        if (val.includes(cleanSnippet.slice(0, 6))) {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          const rRect = range.getBoundingClientRect();
          if (rRect.height > 0) {
            itemTop = rRect.top;
            itemBottom = rRect.bottom;
            break;
          }
        }
      }
    } catch (_) {}

    // コンテナ可視領域の上端からの相対位置（px）
    const relativeTop = itemTop - containerRect.top;
    const relativeBottom = itemBottom - containerRect.top;
    const containerHeight = container.clientHeight;

    // ★ユーザー要望:
    // 「おおよそ画面の下側中盤になったら、その部分は見えるようにしつつしたにスクロールしてほしい」
    // 下側中盤: 画面の高さの約62%〜70%に到達した場合にトリガー
    const scrollTriggerThreshold = containerHeight * 0.62;

    if (relativeTop > scrollTriggerThreshold || relativeBottom > containerHeight * 0.80) {
      // 読み上げ行が見える状態を保ちつつ、画面の上から約32%の快適な位置へスムーズスクロール
      const scrollDelta = relativeTop - (containerHeight * 0.32);
      const targetScrollTop = Math.max(0, container.scrollTop + scrollDelta);

      isAutoScrollingRef.current = true;
      clearTimeout(autoScrollTimerRef.current);
      container.scrollTo({
        top: targetScrollTop,
        behavior: "smooth"
      });
      autoScrollTimerRef.current = setTimeout(() => {
        isAutoScrollingRef.current = false;
      }, 400);
    } else if (relativeTop < 20) {
      // ユーザーの手動操作等で現在読み上げ行が画面上端より上に隠れてしまった場合の引き戻し
      const scrollDelta = relativeTop - (containerHeight * 0.25);
      const targetScrollTop = Math.max(0, container.scrollTop + scrollDelta);

      isAutoScrollingRef.current = true;
      clearTimeout(autoScrollTimerRef.current);
      container.scrollTo({
        top: targetScrollTop,
        behavior: "smooth"
      });
      autoScrollTimerRef.current = setTimeout(() => {
        isAutoScrollingRef.current = false;
      }, 400);
    }
  }, []);

  // ボイス選択を pickVoice(utterance, retryTier) 関数に切り出す
  const pickVoice = (utterance: SpeechSynthesisUtterance, retryTier: number, excludedVoiceUris: string[]) => {
    try {
      const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
      const voices = window.speechSynthesis.getVoices();
      if (voices.length === 0) {
        utterance.lang = "ja-JP";
        return;
      }

      if (retryTier >= 2) {
        // Tier 2以上では言語のみ ja (国コード省略フォールバック)
        utterance.lang = "ja";
        return;
      }

      if (retryTier === 1) {
        // Tier 1では言語指定 ja-JP のみ（ボイスオブジェクトの強制指定を回避）
        utterance.lang = "ja-JP";
        return;
      }

      const savedVoiceUri = localStorage.getItem("cn_selected_voice_uri");
      if (savedVoiceUri && !excludedVoiceUris.includes(savedVoiceUri)) {
        const matched = voices.find(v => v.voiceURI === savedVoiceUri);
        if (matched) {
          utterance.voice = matched;
          utterance.lang = matched.lang || "ja-JP";
          return;
        }
      }

      // 2. localService === true の ja 音声
      const localJaVoice = voices.find(v => (v.lang === "ja-JP" || v.lang === "ja_JP" || v.lang.startsWith("ja") || v.lang.includes("JP")) && (v as any).localService === true && !excludedVoiceUris.includes(v.voiceURI));
      if (localJaVoice) {
        utterance.voice = localJaVoice;
        utterance.lang = localJaVoice.lang || "ja-JP";
        return;
      }

      // 3. 任意の ja 音声 (Androidの場合はオンラインGoogle音声オブジェクトの指定でsynthesis-failedが多発するため、lang指定のみに留める)
      const anyJaVoice = voices.find(v => (v.lang === "ja-JP" || v.lang === "ja_JP" || v.lang.startsWith("ja") || v.lang.includes("JP")) && !excludedVoiceUris.includes(v.voiceURI));
      if (anyJaVoice && !isAndroid) {
        utterance.voice = anyJaVoice;
        utterance.lang = anyJaVoice.lang || "ja-JP";
      } else {
        utterance.lang = "ja-JP";
      }
    } catch (_) {
      utterance.lang = "ja-JP";
    }
  };

  // 端末内蔵音声エンジン（Web Speech API）での発話処理（堅牢版・世代ID & 状態追跡）
  const playDeviceSpeech = (
    text: string,
    currentNote: Note,
    onEnd: () => void,
    onError: (e: any) => void
  ) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      toast("お使いのブラウザは端末音声合成に対応していません");
      onError(new Error("Web Speech API not supported"));
      return;
    }

    const session = ++sessionRef.current;
    const alive = () => session === sessionRef.current && isTtsPlayingRef.current && isDeviceSpeakingRef.current;

    let startedAny = false;

    const finish = (err?: any) => {
      if (session !== sessionRef.current) return;
      isDeviceSpeakingRef.current = false;
      activeUtteranceRef.current = null;
      (window as any).__activeUtterance = null;
      if (keepAliveTimerRef.current) {
        clearInterval(keepAliveTimerRef.current);
        keepAliveTimerRef.current = null;
      }
      if (!err && !startedAny) {
        logTts("音声が一度も再生されませんでした（無音終了）");
        err = new Error("TTS silent: no chunk started");
      }
      if (err) {
        onError(err);
      } else {
        onEnd();
      }
    };

    try {
      const voicesCount = window.speechSynthesis.getVoices().length;
      const speaking = window.speechSynthesis.speaking;
      const isTransientActive = (navigator as any).userActivation ? (navigator as any).userActivation.isActive : "N/A";
      const hasBeenActive = (navigator as any).userActivation ? (navigator as any).userActivation.hasBeenActive : "N/A";
      const isInIframe = typeof window !== "undefined" && window.self !== window.top;
      const noKeepAlive = localStorage.getItem("cn_debug_no_keepalive") === "1";

      logTts(`Init: voices=${voicesCount}, iframe=${isInIframe}, keepalive=${!noKeepAlive}, active=${hasBeenActive}, speaking=${speaking}`, 5000);

      window.speechSynthesis.cancel();

      isDeviceSpeakingRef.current = true;
      isTtsPlayingRef.current = true;

      // バックグラウンド・消灯時の画面維持（WakeLock / KeepAlive）
      if (!noKeepAlive) {
        startAudioKeepAlive(currentNote);
      }

      // 1. チャンク分割 (正規表現の後読み回避)
      const rawSentences = text.match(/[^。！？\n]+[。！？]?/g) || [text.trim()];
      const cleanSentences = rawSentences.map(s => s.trim()).filter(Boolean);
      const chunks: string[] = [];
      let tempChunk = "";
      for (const s of cleanSentences) {
        if (!tempChunk) {
          tempChunk = s;
        } else if (tempChunk.length + s.length < 130) {
          tempChunk += (tempChunk.endsWith("\n") || s.startsWith("\n") ? "" : " ") + s;
        } else {
          if (tempChunk.trim()) chunks.push(tempChunk.trim());
          tempChunk = s;
        }
      }
      if (tempChunk.trim()) {
        chunks.push(tempChunk.trim());
      }
      const finalChunks = chunks.length > 0 ? chunks.filter(c => c.length > 0) : [text.trim()];

      if (finalChunks.length === 0 || !finalChunks[0]) {
        finish();
        return;
      }

      let currentIndex = 0;
      let lastActivityTime = Date.now();
      let attemptSeq = 0;
      let failStreak = 0;
      let retryCount = 0;
      let currentRetryTier = 0;
      const excludedVoiceUris: string[] = [];

      // Voices load check / wait if needed
      const checkAndStart = () => {
        if (!alive()) return;
        const voices = window.speechSynthesis.getVoices();
        if (voices.length === 0) {
          // voiceschanged イベントまたは最大1.5秒待機
          let loaded = false;
          const handler = () => {
            if (loaded) return;
            loaded = true;
            window.speechSynthesis.removeEventListener("voiceschanged", handler);
            if (alive()) speakNextChunk();
          };
          window.speechSynthesis.addEventListener("voiceschanged", handler);
          setTimeout(() => {
            if (!loaded) {
              loaded = true;
              window.speechSynthesis.removeEventListener("voiceschanged", handler);
              if (alive()) speakNextChunk();
            }
          }, 1500);
          return;
        }
        speakNextChunk();
      };

      const speakNextChunk = () => {
        if (!alive()) return;

        if (currentIndex >= finalChunks.length) {
          finish();
          return;
        }

        const chunkIndex = currentIndex;
        const chunkText = finalChunks[chunkIndex];
        if (!chunkText) {
          currentIndex++;
          speakNextChunk();
          return;
        }

        const myAttempt = ++attemptSeq;
        const stale = () => session !== sessionRef.current || myAttempt !== attemptSeq || !alive();

        const utterance = new SpeechSynthesisUtterance(chunkText);
        utterance.lang = "ja-JP";
        utterance.rate = ttsSpeed;

        activeUtteranceRef.current = utterance;
        (window as any).__activeUtterance = utterance;

        pickVoice(utterance, currentRetryTier, excludedVoiceUris);

        const voiceName = utterance.voice ? utterance.voice.name : "default";
        const voiceUri = utterance.voice ? utterance.voice.voiceURI : "";
        logTts(`speak idx=${chunkIndex} len=${chunkText.length} tier=${currentRetryTier} voice=${voiceName}`, 4000);

        let hasStarted = false;
        const chunkStartTime = Date.now();
        let watchdogTimer: any = null;

        const clearWatchdog = () => {
          if (watchdogTimer) {
            clearTimeout(watchdogTimer);
            watchdogTimer = null;
          }
        };

        const abandon = () => {
          if (utterance) {
            utterance.onstart = utterance.onend = utterance.onerror = null;
          }
          clearWatchdog();
          try {
            window.speechSynthesis.cancel();
          } catch (_) {}
        };

        // ウォッチドッグ (8秒以内にonstartが来なければ再試行)
        watchdogTimer = setTimeout(() => {
          if (stale()) return;
          if (!hasStarted) {
            console.warn(`TTS watchdog triggered for chunk ${chunkIndex}: no onstart within 8s`);
            abandon();
            retryCount++;
            if (retryCount > 2) {
              currentRetryTier++;
              retryCount = 0;
              if (voiceUri) excludedVoiceUris.push(voiceUri);
            }
            setTimeout(() => {
              if (stale()) return;
              speakNextChunk();
            }, 100);
          }
        }, 8000);

        utterance.onstart = () => {
          if (stale()) return;
          hasStarted = true;
          startedAny = true;
          failStreak = 0;
          retryCount = 0;
          lastActivityTime = Date.now();
          clearWatchdog();
          logTts(`start idx=${chunkIndex}`, 3000);
          scrollSpeechIntoView(chunkText);
        };

        utterance.onend = () => {
          if (stale()) return;
          clearWatchdog();
          utterance.onstart = utterance.onend = utterance.onerror = null;

          const duration = Date.now() - chunkStartTime;
          logTts(`end idx=${chunkIndex} 経過ms=${duration} started=${hasStarted}`, 4000);
          const minExpectedDuration = chunkText.length * 15; // heuristic

          if ((!hasStarted || duration < minExpectedDuration) && retryCount < 2) {
            retryCount++;
            if (retryCount > 1 && voiceUri) {
              excludedVoiceUris.push(voiceUri);
              currentRetryTier = Math.min(currentRetryTier + 1, 2);
            }
            console.warn(`Silent end detected on chunk ${chunkIndex} (hasStarted: ${hasStarted}, duration: ${duration}ms). Retrying...`);
            abandon();
            setTimeout(() => {
              if (stale()) return;
              speakNextChunk();
            }, 150);
            return;
          }

          retryCount = 0;
          activeUtteranceRef.current = null;
          (window as any).__activeUtterance = null;
          lastActivityTime = Date.now();
          currentIndex++;

          setTimeout(() => {
            if (alive()) {
              speakNextChunk();
            }
          }, 50);
        };

        utterance.onerror = (e) => {
          if (stale()) return;
          clearWatchdog();
          utterance.onstart = utterance.onend = utterance.onerror = null;

          logTts(`error idx=${chunkIndex} e.error=${e.error}`, 5000);
          console.warn(`Device Speech chunk event (${e.error}, chunk ${chunkIndex}):`, e);

          if (e.error === "canceled" || e.error === "interrupted") {
            return;
          }

          if (e.error === "synthesis-failed" && retryCount < 2) {
            retryCount++;
            if (voiceUri) excludedVoiceUris.push(voiceUri);
            if (retryCount >= 2) {
              currentRetryTier = Math.min(currentRetryTier + 1, 2);
            }
            console.warn(`Synthesis failed on chunk ${chunkIndex}. Excluding voice and retrying...`);
            abandon();
            setTimeout(() => {
              if (stale()) return;
              speakNextChunk();
            }, 200);
            return;
          }

          failStreak++;
          if (failStreak >= 2 || e.error === "synthesis-failed") {
            const inIframe = typeof window !== "undefined" && window.self !== window.top;
            if (inIframe) {
              logTts(`端末音声エラー: ${e.error}（AI Studioプレビュー等のiframe内ではブラウザの権限ポリシーによりWeb Speech APIがブロックされます）`);
              toast(`プレビュー画面(iframe)内では端末音声が利用できません。右上の「別タブ」アイコンから直接URLを開いてお試しください。`, 9000);
            } else {
              logTts(`端末音声エラー: ${e.error}（端末TTSエンジンの合成失敗）`);
              toast(`端末音声が利用できません (${e.error})。Androidの「設定 > ユーザー補助 > テキスト読み上げ」でGoogle音声サービスの日本語データがダウンロードされているか確認するか、Google Cloud TTSキーをご利用ください。`, 9000);
            }
            finish(new Error("TTS failed: " + e.error));
            return;
          }

          abandon();
          setTimeout(() => {
            if (stale()) return;
            currentIndex++;
            speakNextChunk();
          }, 100);
        };

        try {
          window.speechSynthesis.speak(utterance);
        } catch (speakErr) {
          console.error("speechSynthesis.speak error:", speakErr);
          clearWatchdog();
          abandon();
          setTimeout(() => {
            if (stale()) return;
            currentIndex++;
            speakNextChunk();
          }, 100);
        }
      };

      // キープアライブ（Androidでは無効化、Android以外では12秒以上膠着時のみpause/resume）
      const isAndroid = /Android/i.test(navigator.userAgent);
      if (!isAndroid) {
        if (keepAliveTimerRef.current) clearInterval(keepAliveTimerRef.current);
        keepAliveTimerRef.current = setInterval(() => {
          if (!alive()) {
            if (keepAliveTimerRef.current) {
              clearInterval(keepAliveTimerRef.current);
              keepAliveTimerRef.current = null;
            }
            return;
          }

          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          } else if (window.speechSynthesis.speaking && Date.now() - lastActivityTime > 12000) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
            lastActivityTime = Date.now();
          }
        }, 4000);
      }

      // cancel() 後の待機 (100ms) から voices 読み込みチェック付き開始へ
      setTimeout(() => {
        if (!alive()) return;
        checkAndStart();
      }, 100);

    } catch (err) {
      finish(err);
    }
  };

  const playNextTts = async () => {
    if (ttsQueue.length === 0) return;
    
    const currentNote = ttsQueue[0];
    if (currentNote.id) {
      if (activeId !== currentNote.id && previewRef.current) {
        previewRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
      setActiveId(currentNote.id);
      setMode("preview");
    }
    setIsTtsLoading(true);
    
    try {
      const rawBody = (currentNote.content && currentNote.content.trim())
        || (currentNote.summary && currentNote.summary.trim())
        || (currentNote.rawContent && currentNote.rawContent.trim())
        || "";
      const cleanText = cleanTextForSpeech(rawBody, currentNote.title, notes);
      
      if (!cleanText) {
        setTtsQueue(prev => prev.slice(1));
        setIsTtsLoading(false);
        return;
      }

      const isDeviceSpeech = localStorage.getItem("cn_use_device_speech") === "true" || !localStorage.getItem("cn_gcp_tts_key");

      // 端末標準音声が有効な場合（Web Speech API: 1500文字制限不要・文ごと連続発話）
      if (isDeviceSpeech) {
        setIsTtsLoading(false);
        playDeviceSpeech(
          cleanText,
          currentNote,
          () => {
            setTtsQueue(prev => prev.slice(1));
          },
          (err) => {
            console.error("Device speech error", err);
            toast("端末音声の再生でエラーが発生しました");
            stopTts();
          }
        );
        return;
      }
      
      // Google Cloud TTS API を使用する場合（APIペイロード上限対策としてのみ1500文字分割）
      let textToRead = cleanText;
      if (cleanText.length > 1500) {
        textToRead = cleanText.substring(0, 1500);
        const remainingText = cleanText.substring(1500);
        
        // Add the remaining text as the next item in the queue
        setTtsQueue(prev => {
          const newQueue = [...prev];
          newQueue.splice(1, 0, { ...currentNote, content: remainingText, title: "" });
          return newQueue;
        });
      }
      
      // Google Cloud TTS API を使用する場合
      const apiKey = localStorage.getItem("cn_gcp_tts_key");

      if (!apiKey) {
        throw new Error("Google Cloud APIキーが設定されていません。設定画面でキーを入力するか、『端末内蔵の音声を使用する』にチェックを入れてください。");
      }

      const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`, {
        method: 'POST',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text: textToRead },
          voice: { languageCode: "ja-JP", name: "ja-JP-Neural2-B" },
          audioConfig: { audioEncoding: "MP3" }
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error?.message || 'TTS Fetch Failed');
      }

      const data = await res.json();
      
      if (data.audioContent) {
        const byteCharacters = atob(data.audioContent);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: 'audio/mp3' });
        const audioSrc = URL.createObjectURL(blob);

        if (audioRef.current) {
          if (audioRef.current.src && audioRef.current.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioRef.current.src);
          }
          audioRef.current.src = audioSrc;
          audioRef.current.playbackRate = ttsSpeed;
          
          if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: currentNote.title,
              artist: getFolder(currentNote),
              album: 'Connected Notes'
            });
            navigator.mediaSession.playbackState = 'playing';
            navigator.mediaSession.setActionHandler('nexttrack', () => {
              if (audioRef.current) audioRef.current.pause();
              setTtsQueue(prev => prev.slice(1));
            });
            navigator.mediaSession.setActionHandler('stop', () => stopTts());
            navigator.mediaSession.setActionHandler('pause', () => stopTts());
          }
          
          await audioRef.current.play();
        }
      }
    } catch (e: any) {
      console.error(e);
      toast(e?.message || "音声の取得に失敗しました");
      setIsTtsPlaying(false);
    } finally {
      setIsTtsLoading(false);
    }
  };

  const cycleTtsSpeed = () => {
    const speeds = [0.8, 1.0, 1.2, 1.5, 1.8, 2.0];
    const currIdx = speeds.findIndex(s => Math.abs(s - ttsSpeed) < 0.05);
    const next = currIdx === -1 ? 1.2 : speeds[(currIdx + 1) % speeds.length];
    setTtsSpeed(next);
    try {
      localStorage.setItem("cn_tts_speed", String(next));
    } catch (_) {}
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
    toast(`読み上げ速度: ${next}x に変更しました ✦`);
  };

  const extractedNotesFlat = useMemo(() => {
    const list: Note[] = [];
    for (const majorName of categorizedData.sortedMajors) {
      const mg = categorizedData.majorGroups[majorName];
      if (!mg) continue;
      for (const sub of mg.subcategories) {
        list.push(...sub.notes);
      }
      if (mg.directNotes.length > 0) {
        list.push(...mg.directNotes);
      }
    }
    return list;
  }, [categorizedData]);

  // 抽出された全記事（検索・日付・深掘り評価フィルタ反映済み）をフォルダを跨いで連続音声出力
  const startTtsExtractedArticles = (fromActiveNote = false) => {
    if (extractedNotesFlat.length === 0) {
      toast("現在抽出されている記事がありません");
      return;
    }

    let queue = extractedNotesFlat;
    if (fromActiveNote && activeId) {
      const idx = extractedNotesFlat.findIndex(n => n.id === activeId);
      if (idx !== -1) {
        queue = extractedNotesFlat.slice(idx);
      }
    }

    if (queue.length === 0) return;

    const wasPlaying = isTtsPlayingRef.current;
    if (wasPlaying) {
      stopTts();
    }

    startAudioKeepAlive(queue[0]);

    if (wasPlaying) {
      setTimeout(() => {
        isTtsPlayingRef.current = true;
        setTtsQueue(queue);
        setIsTtsPlaying(true);
      }, 120);
    } else {
      isTtsPlayingRef.current = true;
      setTtsQueue(queue);
      setIsTtsPlaying(true);
    }

    toast(`抽出した記事 ${queue.length}件 の連続音声出力を開始します ✦`);
  };

  const startTtsFromCurrent = () => {
    if (ttsContinuousExtracted) {
      startTtsExtractedArticles(true);
      return;
    }

    const active = getActiveNote();
    if (!active) return;
    
    if (isTtsPlayingRef.current) {
      stopTts();
    }
    startAudioKeepAlive(active);

    const { groups } = getCategorizedNotes();
    const folder = getFolder(active);
    const groupList = groups[folder] || [];
    const startIndex = groupList.findIndex(n => n.id === active.id);
    
    if (startIndex === -1) return;
    
    const queue = groupList.slice(startIndex);
    isTtsPlayingRef.current = true;
    setTtsQueue(queue);
    setIsTtsPlaying(true);
    toast(`${queue.length}件の記事の連続読み上げを開始します ✦`);
  };

  // 現在開いている1記事のみを読み上げて末尾で自動停止
  const startTtsCurrentNoteOnly = () => {
    const active = getActiveNote();
    if (!active) return;

    if (isTtsPlayingRef.current) {
      stopTts();
    }
    startAudioKeepAlive(active);
    isTtsPlayingRef.current = true;
    setTtsQueue([active]);
    setIsTtsPlaying(true);
    toast(`「${active.title || '現在の記事'}」の読み上げを開始します ✦（記事末尾で自動停止）`);
  };

  // 端末音声クイック診断（1文テスト & 環境判定）
  const runTtsDiagnostic = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      toast("お使いのブラウザは端末音声合成（Web Speech API）に対応していません");
      return;
    }
    const inIframe = typeof window !== "undefined" && window.self !== window.top;
    const voices = window.speechSynthesis.getVoices();
    const jaVoices = voices.filter(v => v.lang.startsWith("ja") || v.lang.includes("JP"));
    const localJa = jaVoices.filter(v => (v as any).localService === true);

    logTts(`[クイック診断] iframe=${inIframe}, voices=${voices.length}件 (ja=${jaVoices.length}件, localJa=${localJa.length}件)`, 7000);

    if (inIframe) {
      toast("警告: AI Studioプレビュー画面(iframe)内ではブラウザにより端末音声が制限されます。右上の「別タブ」アイコンから直接URLを開いてお試しください。", 8000);
    }

    try {
      window.speechSynthesis.cancel();
      const testUtterance = new SpeechSynthesisUtterance("端末音声テストです。正常に動作しています。");
      testUtterance.lang = "ja-JP";
      testUtterance.rate = 1.0;

      testUtterance.onstart = () => {
        logTts("診断結果: 発話が開始されました（正常）✦", 5000);
        toast("端末音声は正常に動作しています ✦");
      };
      testUtterance.onend = () => {
        logTts("診断結果: 発話が完了しました", 4000);
      };
      testUtterance.onerror = (e) => {
        logTts(`診断エラー: e.error=${e.error}`, 8000);
        if (inIframe) {
          toast(`診断エラー: ${e.error} (プレビューiframeの制限です。画面右上の別タブボタンで開いてください)`, 9000);
        } else {
          toast(`診断エラー: ${e.error} (AndroidのGoogle音声サービスの日本語データ未DLや設定を確認してください)`, 9000);
        }
      };

      window.speechSynthesis.speak(testUtterance);
    } catch (err: any) {
      logTts(`診断例外: ${err?.message}`, 8000);
    }
  };

  // 本文(content)の中から選択テキスト(searchText)の開始位置を高精度に特定する関数（Markdown記法や空白の揺れを吸収）
  const findTextIndexInContent = (content: string, searchText: string): number => {
    if (!content || !searchText) return -1;
    const rawTarget = searchText.trim();
    if (!rawTarget) return -1;

    // 1. 完全一致
    let idx = content.indexOf(rawTarget);
    if (idx !== -1) return idx;

    // 2. 空白・改行の正規化（連続空白を1つに）
    const cleanSnippet = rawTarget.replace(/[\r\n\s]+/g, " ").trim();
    if (cleanSnippet.length >= 3) {
      idx = content.indexOf(cleanSnippet);
      if (idx !== -1) return idx;
    }

    // 3. 先頭15文字（Markdown装飾除去前）
    const prefix15 = cleanSnippet.slice(0, 15);
    if (prefix15.length >= 3) {
      idx = content.indexOf(prefix15);
      if (idx !== -1) return idx;
    }

    // 4. Markdown記号（# * ` _ [ ] ( ) - • > | 等）を除去した先頭12文字
    const strippedSnippet = cleanSnippet.replace(/[#*`_\[\]()\-•>|]/g, "").trim();
    const strippedPrefix = strippedSnippet.slice(0, 12);
    if (strippedPrefix.length >= 3) {
      idx = content.indexOf(strippedPrefix);
      if (idx !== -1) return idx;
    }

    // 5. 行単位の比較（Markdownの各行テキストと照合）
    const lines = content.split("\n");
    let accumulatedOffset = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const strippedLine = line.replace(/[#*`_\[\]()\-•>|]/g, "").trim();
      if (
        (strippedLine.length >= 4 && (strippedSnippet.includes(strippedLine) || strippedLine.includes(strippedSnippet.slice(0, 8)))) ||
        (cleanSnippet.length >= 4 && (line.includes(cleanSnippet) || cleanSnippet.includes(line.trim())))
      ) {
        return accumulatedOffset;
      }
      accumulatedOffset += line.length + 1; // +1 for '\n'
    }

    // 6. 空白・記号を完全に無視した正規化インデックス検索
    const normalize = (s: string) => s.replace(/[\s\r\n#*`_\[\]()\-•>|]/g, "");
    const normContent = normalize(content);
    const normTarget = normalize(rawTarget);
    const targetSub = normTarget.slice(0, 10);
    if (targetSub.length >= 3) {
      const normIdx = normContent.indexOf(targetSub);
      if (normIdx !== -1) {
        let normCount = 0;
        for (let c = 0; c < content.length; c++) {
          if (!/[\s\r\n#*`_\[\]()\-•>|]/.test(content[c])) {
            if (normCount === normIdx) {
              return c;
            }
            normCount++;
          }
        }
      }
    }

    return -1;
  };

  // 読書ガイドバーの現在行位置から正確に読み上げ対象テキストを抽出する関数
  const getTextFromGuideLine = (guideIdx: number, active: Note): { contentToRead: string; lineNum: number; snippet: string } => {
    const content = active.content || "";
    if (!content.trim()) return { contentToRead: "", lineNum: 1, snippet: "" };

    let foundIdx = -1;
    let snippet = "";
    const container = previewRef.current;
    const totalVisual = visualLines.length;

    // 1. プレビュー表示中のDOMキャレット・ヒットテスト（画面上の現在ガイド行Rectから直接テキストを抽出）
    if (mode === "preview" && container && totalVisual > 0 && visualLines[guideIdx]) {
      const line = visualLines[guideIdx];
      const containerRect = container.getBoundingClientRect();
      const testY = containerRect.top + (line.top - container.scrollTop) + (line.height / 2);

      // 行の複数のX座標（左端15px, 45px, 90px, 150px）でキャレット位置をテスト
      const xOffsets = [15, 45, 90, 150];
      for (const xOff of xOffsets) {
        const testX = containerRect.left + Math.min(line.left + xOff, line.left + Math.max(10, line.width - 5));
        let range: Range | null = null;
        if (typeof document.caretRangeFromPoint === "function") {
          range = document.caretRangeFromPoint(testX, testY);
        } else if (typeof (document as any).caretPositionFromPoint === "function") {
          const pos = (document as any).caretPositionFromPoint(testX, testY);
          if (pos && pos.offsetNode) {
            range = document.createRange();
            range.setStart(pos.offsetNode, pos.offset);
            range.collapse(true);
          }
        }

        if (range && range.startContainer) {
          const textNode = range.startContainer;
          if (textNode.nodeType === Node.TEXT_NODE) {
            const rawNodeText = textNode.textContent || "";
            const textAfterOffset = rawNodeText.substring(range.startOffset).trim();
            if (textAfterOffset.length >= 2) {
              snippet = textAfterOffset.slice(0, 35);
              foundIdx = findTextIndexInContent(content, snippet);
              if (foundIdx !== -1) break;
            }
            if (rawNodeText.trim().length >= 3) {
              snippet = rawNodeText.trim().slice(0, 35);
              foundIdx = findTextIndexInContent(content, snippet);
              if (foundIdx !== -1) break;
            }
          } else if (textNode.nodeType === Node.ELEMENT_NODE) {
            const el = textNode as HTMLElement;
            const elText = el.textContent || "";
            if (elText.trim().length >= 3) {
              snippet = elText.trim().slice(0, 35);
              foundIdx = findTextIndexInContent(content, snippet);
              if (foundIdx !== -1) break;
            }
          }
        }
      }

      // 2. DOMブロック要素（p, h1-h6, li, blockquote等）とガイド行Y座標の照合
      if (foundIdx === -1) {
        const blocks = container.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre");
        for (let i = 0; i < blocks.length; i++) {
          const el = blocks[i] as HTMLElement;
          const bRect = el.getBoundingClientRect();
          const elTop = bRect.top - containerRect.top + container.scrollTop;
          const elBottom = elTop + bRect.height;
          if (line.top >= elTop - 4 && line.top <= elBottom + 4) {
            const bText = (el.textContent || "").trim();
            if (bText.length >= 3) {
              const elHeight = Math.max(1, bRect.height);
              const relY = Math.max(0, (line.top - elTop) / elHeight);
              const approxCharStart = Math.floor(bText.length * relY);
              const sub = bText.substring(approxCharStart, approxCharStart + 35).trim() || bText.slice(0, 35);
              foundIdx = findTextIndexInContent(content, sub);
              if (foundIdx === -1) {
                foundIdx = findTextIndexInContent(content, bText.slice(0, 35));
              }
              if (foundIdx !== -1) {
                snippet = sub;
                break;
              }
            }
          }
        }
      }
    }

    // 3. 視覚行比率による文境界（。や改行）スナップ・フォールバック
    if (foundIdx === -1) {
      if (totalVisual > 0 && guideIdx > 0) {
        const ratio = guideIdx / totalVisual;
        const approxOffset = Math.floor(content.length * ratio);
        const lastPeriod = content.lastIndexOf("。", approxOffset);
        const lastNl = content.lastIndexOf("\n", approxOffset);
        const breakIdx = Math.max(lastPeriod, lastNl);
        foundIdx = breakIdx !== -1 && (approxOffset - breakIdx < 120) ? breakIdx + 1 : approxOffset;
      } else {
        const lines = content.split("\n");
        const targetLine = Math.min(guideIdx, lines.length - 1);
        let offset = 0;
        for (let i = 0; i < targetLine; i++) {
          offset += lines[i].length + 1;
        }
        foundIdx = offset;
      }
    }

    foundIdx = Math.max(0, Math.min(foundIdx, content.length));
    const contentToRead = content.substring(foundIdx);
    return {
      contentToRead,
      lineNum: guideIdx + 1,
      snippet
    };
  };

  // ガイドバーの現在位置から音声を再生開始
  const startTtsFromGuideLine = () => {
    const active = getActiveNote();
    if (!active || !active.content) return;

    const { contentToRead, lineNum, snippet } = getTextFromGuideLine(guideLineIndex, active);
    if (!contentToRead.trim()) {
      toast("現在行以降に読み上げるテキストがありません");
      return;
    }

    stopTts();
    startAudioKeepAlive(active);

    const { groups } = getCategorizedNotes();
    const folder = getFolder(active);
    const groupList = groups[folder] || [];
    const startIndex = groupList.findIndex(n => n.id === active.id);
    const subsequent = startIndex !== -1 ? groupList.slice(startIndex + 1) : [];

    const customFirstNote: Note = {
      ...active,
      content: contentToRead
    };

    setTimeout(() => {
      isTtsPlayingRef.current = true;
      setTtsQueue([customFirstNote, ...subsequent]);
      setIsTtsPlaying(true);
    }, 120);

    const previewSnippet = snippet ? `（「${snippet.slice(0, 12)}...」）` : "";
    toast(`読書ガイドバーの位置（${lineNum}行目${previewSnippet}）から読み上げを開始します ✦`);
  };

  // 指定した場所（選択テキスト、カーソル位置、または現在の画面/ガイド位置）から音声を流す
  const startTtsFromSpecified = (
    option: 'from_selection' | 'selection_only' = 'from_selection',
    explicitText?: string
  ) => {
    const active = getActiveNote();
    if (!active) return;

    let contentToRead = "";
    let displayMsg = "";

    // 1. エディタモードの場合
    if (mode === "edit" && editorRef.current) {
      const start = editorRef.current.selectionStart || 0;
      const end = editorRef.current.selectionEnd || 0;
      if (start !== end && option === 'selection_only') {
        contentToRead = active.content.substring(start, end);
        displayMsg = "選択範囲の読み上げを開始します ✦";
      } else {
        contentToRead = active.content.substring(start);
        displayMsg = `指定位置（カーソル以降）から読み上げを開始します ✦`;
      }
    } else {
      // 2. プレビューモード等の場合
      const sel = typeof window !== "undefined" ? window.getSelection() : null;
      const selectedText = (explicitText || (sel ? sel.toString().trim() : "")).trim();

      if (selectedText) {
        if (option === 'selection_only') {
          contentToRead = selectedText;
          displayMsg = "選択箇所の読み上げを開始します ✦";
        } else {
          // 選択テキストの位置を本文から高精度検索
          const foundIdx = findTextIndexInContent(active.content, selectedText);
          if (foundIdx !== -1) {
            contentToRead = active.content.substring(foundIdx);
            const previewSnippet = selectedText.slice(0, 15);
            displayMsg = `「${previewSnippet}${selectedText.length > 15 ? '...' : ''}」から末尾まで読み上げを開始します ✦`;
          } else {
            // テキスト直接一致しない場合: 画面のスクロール位置をフォールバックとして利用
            let fallbackOffset = 0;
            if (previewRef.current && previewRef.current.scrollHeight > 0) {
              const scrollRatio = previewRef.current.scrollTop / (previewRef.current.scrollHeight - previewRef.current.clientHeight || 1);
              fallbackOffset = Math.floor(active.content.length * scrollRatio);
            }
            const nextBreak = active.content.indexOf('。', fallbackOffset);
            const startIdx = nextBreak !== -1 && nextBreak - fallbackOffset < 80 ? nextBreak + 1 : fallbackOffset;
            contentToRead = active.content.substring(startIdx);
            displayMsg = "指定位置付近から末尾まで読み上げを開始します ✦";
          }
        }
      } else {
        // 選択テキストがない場合のスマート位置判定:
        // A. ガイドバーが表示されている場合 -> ガイドバーの現在行から開始
        if (isGuideBarOpen && guideLineIndex >= 0) {
          startTtsFromGuideLine();
          return;
        } else if (previewRef.current && previewRef.current.scrollTop > 40) {
          // B. プレビューでスクロールしている場合 -> 画面中央付近のテキストから開始
          const container = previewRef.current;
          const scrollRatio = container.scrollTop / (container.scrollHeight - container.clientHeight || 1);
          const approxOffset = Math.floor(active.content.length * scrollRatio);
          const breakIdx = active.content.lastIndexOf('。', approxOffset);
          const startIdx = breakIdx !== -1 ? breakIdx + 1 : approxOffset;
          contentToRead = active.content.substring(startIdx);
          displayMsg = "画面の表示位置から末尾まで読み上げを開始します ✦";
        } else {
          // C. 先頭付近の場合は通常通り最初から
          startTtsFromCurrent();
          return;
        }
      }
    }

    if (!contentToRead.trim()) {
      toast("指定位置以降に読み上げるテキストがありません");
      return;
    }

    // 既存再生を停止
    stopTts();
    startAudioKeepAlive(active);

    const { groups } = getCategorizedNotes();
    const folder = getFolder(active);
    const groupList = groups[folder] || [];
    const startIndex = groupList.findIndex(n => n.id === active.id);
    const subsequent = startIndex !== -1 ? groupList.slice(startIndex + 1) : [];

    const customFirstNote: Note = {
      ...active,
      content: contentToRead
    };

    setTimeout(() => {
      isTtsPlayingRef.current = true;
      setTtsQueue([customFirstNote, ...subsequent]);
      setIsTtsPlaying(true);
    }, 120);
    toast(displayMsg);
  };

  const stopTts = () => {
    sessionRef.current++;
    setIsTtsPlaying(false);
    isTtsPlayingRef.current = false;
    setIsTtsLoading(false);
    isDeviceSpeakingRef.current = false;
    setTtsQueue([]);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (keepAliveTimerRef.current) {
      clearInterval(keepAliveTimerRef.current);
      keepAliveTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
    }
    stopAudioKeepAlive();
  };

  // 時間フォーマット補助関数（何分何秒形式）
  const formatDurationString = (sec: number): string => {
    if (sec <= 0) return "0秒";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return `${s}秒`;
    return `${m}分${s > 0 ? `${s.toString().padStart(2, "0")}秒` : "00秒"}`;
  };

  // 現在選択中ノートのクリーンテキスト（タイトルやMarkdown記法、保存日時行を除去）
  const cleanArticleText = useMemo(() => {
    const active = getActiveNote();
    if (!active) return "";
    const rawText = (active.content && active.content.trim())
      || (active.summary && active.summary.trim())
      || (active.rawContent && active.rawContent.trim())
      || "";
    return cleanTextForSpeech(rawText, active.title, notes);
  }, [activeId, notes]);

  // 音声読み上げ（現在の記事）の予想所要時間（秒）
  const currentArticleTtsSeconds = useMemo(() => {
    if (!cleanArticleText) return 0;
    const punctuationCount = (cleanArticleText.match(/[、。！？\n,!?]/g) || []).length;
    const cleanChars = cleanArticleText.replace(/[\s\r\n]/g, "").length;
    // 日本語標準朗読速度: 1.0x時 約330文字/分（約5.5文字/秒） + 句読点ポーズ各0.25秒
    const charSeconds = cleanChars / (5.5 * ttsSpeed);
    const pauseSeconds = (punctuationCount * 0.25) / ttsSpeed;
    return Math.max(1, Math.round(charSeconds + pauseSeconds));
  }, [cleanArticleText, ttsSpeed]);

  // 音声読み上げ（フォルダ全体連続）の予想所要時間
  const folderTtsInfo = useMemo(() => {
    const active = getActiveNote();
    if (!active) return { count: 0, seconds: 0, chars: 0 };
    const { groups } = getCategorizedNotes();
    const folder = getFolder(active);
    const groupList = groups[folder] || [];
    const startIndex = groupList.findIndex(n => n.id === active.id);
    if (startIndex === -1) {
      return { count: 1, seconds: currentArticleTtsSeconds, chars: cleanArticleText.replace(/\s/g, '').length };
    }

    const queue = groupList.slice(startIndex);
    let totalChars = 0;
    let totalSeconds = 0;
    for (const n of queue) {
      const raw = (n.content && n.content.trim())
        || (n.summary && n.summary.trim())
        || (n.rawContent && n.rawContent.trim())
        || "";
      const clean = cleanTextForSpeech(raw, n.title, notes);
      const pCount = (clean.match(/[、。！？\n,!?]/g) || []).length;
      const chars = clean.replace(/[\s\r\n]/g, "").length;
      totalChars += chars;
      totalSeconds += (chars / (5.5 * ttsSpeed)) + ((pCount * 0.25) / ttsSpeed);
    }
    return {
      count: queue.length,
      seconds: Math.max(1, Math.round(totalSeconds)),
      chars: totalChars
    };
  }, [activeId, notes, ttsSpeed, cleanArticleText, currentArticleTtsSeconds]);

  // ガイドバーの現在設定速度（localStorage）
  const guideBarSpeed = useMemo(() => {
    try {
      const saved = localStorage.getItem("cn_guidebar_speed");
      if (saved) return parseFloat(saved) || 1.0;
    } catch (_) {}
    return 1.0;
  }, [isGuideBarOpen]);

  const isGuideKanjiSlowdown = useMemo(() => {
    try {
      const saved = localStorage.getItem("cn_kanji_slowdown_enabled");
      if (saved !== null) return saved === "true";
    } catch (_) {}
    return true;
  }, [isGuideBarOpen]);

  // ガイドバー（現在行から末尾まで）の残り予想所要時間（秒）
  const currentGuideRemainingSeconds = useMemo(() => {
    const active = getActiveNote();
    if (!active || !active.content) return 0;
    const total = visualLines.length > 0 ? visualLines.length : active.content.split('\n').length;
    const remaining = Math.max(0, total - guideLineIndex);
    if (remaining <= 0) return 0;

    const lines = active.content.split("\n").filter(l => l.trim().length > 0);
    let totalSec = 0;
    for (let i = guideLineIndex; i < total; i++) {
      let lineText = "";
      if (lines.length > 0) {
        const lineIdx = Math.min(Math.floor((i / total) * lines.length), lines.length - 1);
        lineText = lines[lineIdx] || "";
      }
      const totalChars = lineText.replace(/\s+/g, "").length;
      let mult = 1.0;
      if (isGuideKanjiSlowdown && totalChars > 0) {
        const kanjiMatches = lineText.match(/[\u4e00-\u9faf\u3400-\u4dbf]/g);
        const kanjiCount = kanjiMatches ? kanjiMatches.length : 0;
        const kanjiRatio = kanjiCount / totalChars;
        if (kanjiRatio >= 0.6) mult = 1.5;
        else if (kanjiRatio >= 0.3) mult = 1.3;
        else if (kanjiCount > 0) mult = 1.1;
      }
      totalSec += guideBarSpeed * mult;
    }
    return Math.max(1, Math.round(totalSec));
  }, [activeId, notes, visualLines.length, guideLineIndex, guideBarSpeed, isGuideKanjiSlowdown]);

  // ガイドバー（記事全体）の予想所要時間（秒）
  const currentGuideTotalSeconds = useMemo(() => {
    const active = getActiveNote();
    if (!active || !active.content) return 0;
    const total = visualLines.length > 0 ? visualLines.length : active.content.split('\n').length;
    const lines = active.content.split("\n").filter(l => l.trim().length > 0);
    let totalSec = 0;
    for (let i = 0; i < total; i++) {
      let lineText = "";
      if (lines.length > 0) {
        const lineIdx = Math.min(Math.floor((i / total) * lines.length), lines.length - 1);
        lineText = lines[lineIdx] || "";
      }
      const totalChars = lineText.replace(/\s+/g, "").length;
      let mult = 1.0;
      if (isGuideKanjiSlowdown && totalChars > 0) {
        const kanjiMatches = lineText.match(/[\u4e00-\u9faf\u3400-\u4dbf]/g);
        const kanjiCount = kanjiMatches ? kanjiMatches.length : 0;
        const kanjiRatio = kanjiCount / totalChars;
        if (kanjiRatio >= 0.6) mult = 1.5;
        else if (kanjiRatio >= 0.3) mult = 1.3;
        else if (kanjiCount > 0) mult = 1.1;
      }
      totalSec += guideBarSpeed * mult;
    }
    return Math.max(1, Math.round(totalSec));
  }, [activeId, notes, visualLines.length, guideBarSpeed, isGuideKanjiSlowdown]);

  // 現在の設定で音声やガイドの終了予想時間を計算してトースト表示
  const showDurationCalculation = () => {
    const active = getActiveNote();
    if (!active) {
      toast("ノートが選択されていません");
      return;
    }

    const ttsArtTime = formatDurationString(currentArticleTtsSeconds);
    const ttsFolderTime = formatDurationString(folderTtsInfo.seconds);
    const guideRemTime = formatDurationString(currentGuideRemainingSeconds);
    const guideTotTime = formatDurationString(currentGuideTotalSeconds);

    const totalLines = visualLines.length > 0 ? visualLines.length : (active.content?.split('\n').length || 1);
    const remLines = Math.max(0, totalLines - guideLineIndex);
    const charsCount = cleanArticleText.replace(/\s/g, '').length;

    toast(
      `⏱【所要時間の計算結果（現在の設定）】\n` +
      `🔊 音声読み上げ (${ttsSpeed}x速):\n` +
      `  ・現在の記事 (${charsCount}文字): 約${ttsArtTime}\n` +
      `  ・フォルダ全体 (${folderTtsInfo.count}記事・計${folderTtsInfo.chars}文字): 約${ttsFolderTime}\n` +
      `🧭 読書ガイドバー (${guideBarSpeed}s/行${isGuideKanjiSlowdown ? "・漢字減速ON" : ""}):\n` +
      `  ・現在位置から末尾: 約${guideRemTime} (残り${remLines}行)\n` +
      `  ・記事全体: 約${guideTotTime} (全${totalLines}行)`
    );
  };

  // 画面上でテキストを選択した際に「ここから流す」フローティングバーを表示
  useEffect(() => {
    const handleSelectionCheck = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        return;
      }
      const text = sel.toString().trim();
      if (text.length < 2) return;

      try {
        if (sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const inPreview = previewRef.current?.contains(range.commonAncestorContainer);
            const inEditor = editorRef.current?.contains(range.commonAncestorContainer) || document.activeElement === editorRef.current;
            if (inPreview || inEditor) {
              setTtsSelectionPopup({
                top: Math.max(20, rect.top - 12),
                left: Math.max(120, Math.min(window.innerWidth - 120, rect.left + rect.width / 2)),
                text
              });
            }
          }
        }
      } catch (_) {}
    };

    const handleMouseUp = () => {
      setTimeout(handleSelectionCheck, 60);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTtsSelectionPopup(null);
      } else if (e.key === "Shift" || e.key.startsWith("Arrow")) {
        setTimeout(handleSelectionCheck, 60);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("#tts-selection-floating-bar")) {
        setTimeout(() => {
          const sel = window.getSelection();
          if (!sel || sel.isCollapsed) {
            setTtsSelectionPopup(null);
          }
        }, 120);
      }
    };

    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("keyup", handleKeyUp);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("keyup", handleKeyUp);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, []);

  const copyNoteToClipboard = async () => {
    const activeNote = getActiveNote();
    if (!activeNote) return;
    await copyToClipboard(activeNote.content, "記事の内容をクリップボードにコピーしました 📋");
  };

  const exportToPDF = async () => {
    const activeNote = getActiveNote();
    if (!activeNote) return;

    if (mode !== "preview") {
      toast("プレビューモードにしてからPDFダウンロードを実行してください。");
      setMode("preview");
      return;
    }

    // ブラウザのネイティブ印刷機能（Save as PDF）を呼び出す
    // CSSの @media print と @page 設定が適用されます
    window.print();
  };

  const convertMarkdownToHtmlBasic = (md: string): string => {
    if (!md) return "";
    let html = md
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // Code blocks
    html = html.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_match, lang, code) => {
      return `<pre><code class="language-${lang}">${code.trim()}</code></pre>`;
    });

    // Inline code
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

    // Headings
    html = html.replace(/^### (.*$)/gim, "<h3>$1</h3>");
    html = html.replace(/^## (.*$)/gim, "<h2>$1</h2>");
    html = html.replace(/^# (.*$)/gim, "<h1>$1</h1>");

    // Blockquote
    html = html.replace(/^\> (.*$)/gim, "<blockquote>$1</blockquote>");

    // Bold & italic
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");

    // WikiLinks
    html = html.replace(/\[\[([^\]]+)\]\]/g, '<span class="wikilink">[[$1]]</span>');

    // Horizontal rule
    html = html.replace(/^---$/gim, "<hr/>");

    // Paragraphs
    html = html.split("\n\n").map(p => {
      const trimmed = p.trim();
      if (!trimmed) return "";
      if (trimmed.startsWith("<h") || trimmed.startsWith("<pre") || trimmed.startsWith("<blockquote") || trimmed.startsWith("<hr")) {
        return trimmed;
      }
      return `<p>${trimmed.replace(/\n/g, "<br/>")}</p>`;
    }).join("\n");

    return html;
  };

  const generateStandaloneHtmlDocument = (note: Note, bodyHtml: string): string => {
    const safeTitle = (note.title || "無題のノート").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const updatedDate = formatDateStr(note.updatedAt || Date.now());
    const folderName = getFolder(note);
    const folder = folderName ? folderName.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : "";
    const keywords = note.keywords ? note.keywords.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : "";
    const sourceUrl = note.sourceUrl ? note.sourceUrl.replace(/"/g, "&quot;") : "";

    return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    :root {
      --bg: #ffffff;
      --text: #1f2328;
      --subtle: #57606a;
      --border: #d0d7de;
      --border-light: #eaeef2;
      --surface: #f6f8fa;
      --code-bg: #f6f8fa;
      --accent: #0969da;
      --accent-bg: #ddf4ff;
      --quote-border: #0969da;
      --quote-bg: #f0f6fc;
      --table-row-alt: #fbfcfd;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0d1117;
        --text: #e6edf3;
        --subtle: #8b949e;
        --border: #30363d;
        --border-light: #21262d;
        --surface: #161b22;
        --code-bg: #161b22;
        --accent: #58a6ff;
        --accent-bg: #0c2d6b;
        --quote-border: #1f6feb;
        --quote-bg: #111a2c;
        --table-row-alt: #13171f;
      }
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      line-height: 1.8;
      margin: 0;
      padding: 36px 16px;
      -webkit-font-smoothing: antialiased;
    }
    .cn-container {
      max-width: 880px;
      margin: 0 auto;
      padding: 0 12px;
    }
    .cn-header {
      margin-bottom: 28px;
      padding-bottom: 20px;
      border-bottom: 2px solid var(--border);
    }
    .cn-title {
      font-size: 2.1rem;
      font-weight: 800;
      line-height: 1.3;
      margin: 0 0 14px 0;
      letter-spacing: -0.015em;
      color: var(--text);
    }
    .cn-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      font-size: 0.85rem;
      color: var(--subtle);
    }
    .cn-badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 6px;
      background-color: var(--surface);
      border: 1px solid var(--border);
      color: var(--text);
      font-size: 0.82rem;
      text-decoration: none;
    }
    .cn-source-link {
      color: var(--accent);
      border-color: var(--accent);
      transition: opacity 0.2s;
    }
    .cn-source-link:hover {
      opacity: 0.8;
    }
    .cn-content {
      font-size: 1.02rem;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .cn-content h1, .cn-content h2, .cn-content h3, .cn-content h4, .cn-content h5, .cn-content h6 {
      font-weight: 700;
      line-height: 1.35;
      margin-top: 2rem;
      margin-bottom: 0.75rem;
      color: var(--text);
    }
    .cn-content h1 { font-size: 1.75rem; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
    .cn-content h2 { font-size: 1.45rem; border-bottom: 1px solid var(--border-light); padding-bottom: 5px; }
    .cn-content h3 { font-size: 1.25rem; }
    .cn-content h4 { font-size: 1.1rem; }
    .cn-content p { margin: 1em 0; line-height: 1.8; }
    .cn-content blockquote {
      margin: 1.2em 0;
      padding: 10px 18px;
      background-color: var(--quote-bg);
      border-left: 4px solid var(--quote-border);
      border-radius: 0 6px 6px 0;
      color: var(--subtle);
    }
    .cn-content pre {
      padding: 16px;
      overflow-x: auto;
      background-color: var(--code-bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88rem;
      line-height: 1.55;
    }
    .cn-content code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88em;
      background-color: var(--code-bg);
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid var(--border);
    }
    .cn-content pre code {
      border: none;
      padding: 0;
      background: transparent;
    }
    .cn-content table {
      width: 100%;
      border-collapse: collapse;
      margin: 1.5em 0;
      font-size: 0.95rem;
    }
    .cn-content th, .cn-content td {
      border: 1px solid var(--border);
      padding: 10px 14px;
      text-align: left;
    }
    .cn-content th {
      background-color: var(--surface);
      font-weight: 700;
    }
    .cn-content tr:nth-child(even) {
      background-color: var(--table-row-alt);
    }
    .cn-content ul, .cn-content ol {
      padding-left: 28px;
      margin: 1em 0;
    }
    .cn-content li { margin: 0.4em 0; }
    .cn-content hr {
      border: none;
      border-top: 1px solid var(--border);
      margin: 2.2em 0;
    }
    .cn-content a {
      color: var(--accent);
      text-decoration: underline;
    }
    .cn-content img {
      max-width: 100%;
      height: auto;
      border-radius: 10px;
      border: 1px solid var(--border);
    }
    .cn-content svg {
      max-width: 100%;
      height: auto;
      display: block;
      margin: 20px auto;
    }
    .cn-content .wikilink {
      color: var(--accent);
      font-weight: 600;
      background: var(--surface);
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid var(--border);
    }
    .cn-footer {
      margin-top: 50px;
      padding-top: 20px;
      border-top: 1px solid var(--border);
      font-size: 0.82rem;
      color: var(--subtle);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    @media print {
      body { padding: 0; background: #fff !important; color: #000 !important; }
      .cn-badge, .cn-content blockquote, .cn-content pre, .cn-content table th {
        background: #f8f9fa !important;
        border-color: #ccc !important;
        color: #000 !important;
      }
      .cn-title { color: #000 !important; }
    }
  </style>
</head>
<body>
  <div class="cn-container">
    <header class="cn-header">
      <h1 class="cn-title">${safeTitle}</h1>
      <div class="cn-meta">
        ${folder ? `<span class="cn-badge">📁 ${folder}</span>` : ""}
        <span class="cn-badge">🕒 ${updatedDate}</span>
        ${keywords ? `<span class="cn-badge">🏷️ ${keywords}</span>` : ""}
        ${sourceUrl ? `<a class="cn-badge cn-source-link" href="${sourceUrl}" target="_blank" rel="noopener noreferrer">🔗 元ソースを開く</a>` : ""}
      </div>
    </header>
    <main class="cn-content">
      ${bodyHtml}
    </main>
    <footer class="cn-footer">
      <span>Connected Notes</span>
      <span>出力日時: ${new Date().toLocaleString("ja-JP")}</span>
    </footer>
  </div>
</body>
</html>`;
  };

  const executeHtmlExport = (targetNote: Note) => {
    const previewEl = document.getElementById("preview");
    let contentHtml = "";

    if (previewEl) {
      // プレビューコンテナの複製
      const clone = previewEl.cloneNode(true) as HTMLElement;
      // 読書ガイドバー等の動的要素を除去
      clone.querySelectorAll('#visual-reading-guide-line, #visual-reading-guide-dim-top, #visual-reading-guide-dim-bottom').forEach(el => el.remove());
      // 印刷用一時非表示見出し(h1.hidden.print:block)を削除（HTMLヘッダーで美しく出すため）
      const hiddenH1 = clone.querySelector('h1.hidden');
      if (hiddenH1) hiddenH1.remove();
      // 画像のトリミング/移動/削除ツールバーなど、編集用UIを除去
      clone.querySelectorAll('[data-export-ignore], [data-img-toolbar]').forEach(el => el.remove());
      // 画像クリック用のtitle属性（「クリックして編集画面へ」）も不要
      clone.querySelectorAll('img').forEach(img => {
        img.removeAttribute('title');
        img.removeAttribute('draggable');
      });

      contentHtml = clone.innerHTML;
    }

    if (!contentHtml.trim()) {
      contentHtml = convertMarkdownToHtmlBasic(targetNote.content);
    }

    const fullHtml = generateStandaloneHtmlDocument(targetNote, contentHtml);
    const safeTitle = (targetNote.title || "note").replace(/[/\\:*?"<>|]/g, "_").trim() || "note";
    const filename = `${safeTitle}.html`;

    // UTF-8 BOM付きでダウンロード（ブラウザ・Excel文字化け完全防止）
    const blob = new Blob(["\uFEFF" + fullHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    toast(`📄 HTMLファイルをダウンロードしました: ${filename}`);
  };

  const exportToHTML = () => {
    const activeNote = getActiveNote();
    if (!activeNote) return;

    if (mode !== "preview") {
      setMode("preview");
      toast("プレビューに切り替えてHTMLファイルを生成中...");
      setTimeout(() => {
        executeHtmlExport(activeNote);
      }, 200);
      return;
    }

    executeHtmlExport(activeNote);
  };

  const exportNoteToJSON = () => {
    const activeNote = getActiveNote();
    if (!activeNote) return;

    const dataFromNote = {
      id: activeNote.id,
      title: activeNote.title,
      content: stripEmbeddedImages(activeNote.content),
      summary: stripEmbeddedImages(activeNote.summary || ""),
      keywords: activeNote.keywords || "",
      sourceUrl: activeNote.sourceUrl || "",
      createdAt: activeNote.createdAt,
      updatedAt: activeNote.updatedAt,
      timeline: activeNote.timeline || "",
      columnJ: activeNote.columnJ || ""
    };

    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(dataFromNote, null, 2));
    const downloadAnchorNode = document.createElement("a");
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", `${activeNote.title || "note"}.json`);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    toast(`JSONバックアップをダウンロードしました`);
  };

  const handleRenameFolderInline = (oldName: string, newName: string) => {
    if (oldName === "未分類") return toast("「未分類」は変更できません");
    if (!newName || newName.trim() === "" || newName.trim() === oldName) {
      setEditingFolder(null);
      return;
    }

    let trimmedNewName = newName.trim();
    const parsedOld = parseCategory(oldName);
    // If renaming a subcategory and user entered just the minor name, ensure major prefix is retained
    if (parsedOld.hasMinor && !trimmedNewName.includes(" ") && !trimmedNewName.includes("　")) {
      trimmedNewName = `${parsedOld.major} ${trimmedNewName}`;
    }

    const updatedList = notes.map(n => {
      if (getFolder(n) === oldName) {
        if (folderColumnSource === "N") {
          return {
            ...n,
            columnN: trimmedNewName,
            updatedAt: Date.now()
          };
        } else {
          return {
            ...n,
            keywords: trimmedNewName,
            updatedAt: Date.now()
          };
        }
      }
      return n;
    });

    setNotes(updatedList);
    setEditingFolder(null);
    triggerLocalSave(updatedList, activeId);
    if (autoSyncRef.current) {
      apiPost({ action: "saveAll", notes: updatedList })
        .then(() => toast("フォルダ名を変更し、クラウドへ同期しました"))
        .catch((e) => toast("更新保存エラー: " + e.message));
    } else {
      toast("フォルダ名を変更しました（手動同期モード）");
    }
  };

  const handleRenameMajorInline = (oldMajor: string, newMajor: string) => {
    if (oldMajor === "未分類") return toast("「未分類」は変更できません");
    if (!newMajor || newMajor.trim() === "" || newMajor.trim() === oldMajor) {
      setEditingFolder(null);
      return;
    }

    const trimmedNewMajor = newMajor.trim();
    const updatedList = notes.map(n => {
      const currentFolder = getFolder(n);
      const parsed = parseCategory(currentFolder);
      if (parsed.major === oldMajor) {
        // Keep minor category if present, e.g. "半導体 パワー半導体" -> "エレクトロニクス パワー半導体"
        const newFolderName = parsed.minor ? `${trimmedNewMajor} ${parsed.minor}` : trimmedNewMajor;
        if (folderColumnSource === "N") {
          return {
            ...n,
            columnN: newFolderName,
            updatedAt: Date.now()
          };
        } else {
          return {
            ...n,
            keywords: newFolderName,
            updatedAt: Date.now()
          };
        }
      }
      return n;
    });

    setNotes(updatedList);
    setEditingFolder(null);
    triggerLocalSave(updatedList, activeId);
    if (autoSyncRef.current) {
      apiPost({ action: "saveAll", notes: updatedList })
        .then(() => toast(`大項目名を「${trimmedNewMajor}」に変更し、クラウドへ同期しました`))
        .catch((e) => toast("更新保存エラー: " + e.message));
    } else {
      toast(`大項目名を「${trimmedNewMajor}」に変更しました（手動同期モード）`);
    }
  };

  const autoOrganizeWithAIPipeline = async () => {
    const apiKey = localStorage.getItem("cn_gemini_key");
    if (!apiKey) {
      toast("APIキーが設定されていません。AI設定より有効化してください。");
      setIsSettingsOpen(true);
      return;
    }

    const unorganized = notes.filter(n => getFolder(n) === "未分類" && n.content.trim().length > 10);
    if (unorganized.length === 0) {
      return toast("整理が必要な「未分類」ノートが見つかりませんでした。");
    }

    showConfirm({
      title: "AIでフォルダを自動整理しますか？",
      message: `未分類のノート ${unorganized.length} 件の内容をAIで分析し、最適なフォルダに自動的に振り分けます。よろしいですか？`,
      confirmText: "自動整理を開始する",
      cancelText: "キャンセル",
      variant: "primary",
      onConfirm: async () => {
        const btn = document.getElementById("ai-organize-btn");
        if (btn) btn.setAttribute("disabled", "true");
        toast("AIがカテゴリを推論中...");

        try {
          const listStr = unorganized.map(n => `[ID: ${n.id}, Title: ${n.title}]`).join("\n");
          const template = getStoredPrompt("ORGANIZE_FOLDER");
          const prompt = template.replace("{listStr}", listStr);

          let model = localStorage.getItem("cn_gemini_model") || "gemini-flash-latest";

          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: "POST",
        referrerPolicy: "no-referrer",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.2, response_mime_type: "application/json" }
            })
          });

          if (!res.ok) { const errText = await res.text(); throw new Error(`Gemini API call failed: ${res.status} ${errText}`); }
          const rData = await res.json();
          const text = rData.candidates?.[0]?.content?.parts?.[0]?.text;
          
          let cleanText = (text || "").trim();
          if (cleanText.startsWith("```")) {
            cleanText = cleanText.replace(/^```json\s*/, "").replace(/^```\s*/, "").replace(/```$/, "").trim();
          }
          const mapping = parseAIJSON(cleanText);

          let finalUpdatedList: Note[] = [];
          setNotes(prev => {
            finalUpdatedList = prev.map(n => {
              const nextFolder = mapping[n.id];
              if (nextFolder) {
                const trimmedFolder = nextFolder.trim();
                if (folderColumnSource === "N") {
                  return {
                    ...n,
                    columnN: trimmedFolder,
                    updatedAt: Date.now()
                  };
                } else {
                  return {
                    ...n,
                    keywords: trimmedFolder,
                    updatedAt: Date.now()
                  };
                }
              }
              return n;
            });
            triggerLocalSave(finalUpdatedList, activeId);
            return finalUpdatedList;
          });
          if (autoSyncRef.current) {
            await apiPost({ action: "saveAll", notes: finalUpdatedList });
            toast("AI一括カテゴリフォルダ分類が完了し、クラウドへ保存しました ✦");
          } else {
            toast("AI一括カテゴリフォルダ分類が完了しました（手動同期モード） ✦");
          }
        } catch (e: any) {
          toast("AIフォルダ自動化エラー: " + e.message);
        } finally {
          if (btn) btn.removeAttribute("disabled");
        }
      }
    });
  };

  const bulkFolderAiLinkPipeline = (folderName: string) => {
    const folderNotes = notes.filter(n => getFolder(n) === folderName);
    if (folderNotes.length < 2) {
      return toast("一括関連リンクを構築するには、フォルダ内に2つ以上のノートが必要です。");
    }

    bulkCancelRef.current = false;
    setBulkProgress({
      isOpen: true,
      folderName,
      total: folderNotes.length,
      current: 0,
      activeTitle: "",
      mode: "choosing",
      logs: [`フォルダ「${folderName}」に ${folderNotes.length} 件のノートがあります。相互リンクの構築方法を設定してください。`]
    });
  };

  const bulkMajorAiLinkPipeline = (majorName: string) => {
    const majorNotes = notes.filter(n => parseCategory(getFolder(n)).major === majorName);
    if (majorNotes.length < 2) {
      return toast("一括関連リンクを構築するには、大項目内に2つ以上のノートが必要です。");
    }

    bulkCancelRef.current = false;
    setBulkProgress({
      isOpen: true,
      folderName: `【大項目】${majorName}`,
      majorName,
      total: majorNotes.length,
      current: 0,
      activeTitle: "",
      mode: "choosing",
      logs: [`大項目「${majorName}」全体に ${majorNotes.length} 件のノートがあります。相互リンクの構築方法を設定してください。`]
    });
  };

  const runBulkLinkingProcess = async (mode: "ai" | "local") => {
    if (!bulkProgress) return;
    const { folderName, majorName } = bulkProgress;

    const apiKey = localStorage.getItem("cn_gemini_key");
    if (mode === "ai" && !apiKey) {
      toast("APIキーが設定されていません。AI設定より有効化してください。");
      setIsSettingsOpen(true);
      setBulkProgress(null);
      return;
    }

    setBulkProgress(prev => prev ? {
      ...prev,
      mode,
      logs: [...prev.logs, mode === "ai" ? "【精度最高・AI個別解析バッチ】処理を開始します..." : "【コスト優先・ローカル自動文字照合】処理を開始します..."]
    } : null);

    const folderNotes = majorName
      ? notesRef.current.filter(n => parseCategory(getFolder(n)).major === majorName)
      : notesRef.current.filter(n => getFolder(n) === folderName);
    const allExistingNotes = notesRef.current;
    let updatedNotesState = [...allExistingNotes];

    try {
      for (let i = 0; i < folderNotes.length; i++) {
        if (bulkCancelRef.current) {
          setBulkProgress(prev => prev ? {
            ...prev,
            logs: [...prev.logs, "🛑 ユーザーにより処理がキャンセルされました。"]
          } : null);
          break;
        }

        const note = folderNotes[i];
        const freshNote = updatedNotesState.find(n => n.id === note.id);
        if (!freshNote) continue;

        setBulkProgress(prev => prev ? {
          ...prev,
          current: i + 1,
          activeTitle: freshNote.title,
          logs: [...prev.logs, `🔄 [${i + 1}/${folderNotes.length}] 「${freshNote.title}」を解析中...`]
        } : null);

        let linksToAdd: string[] = [];

        if (mode === "local") {
          const otherTitles = allExistingNotes
            .filter(n => n.id !== freshNote.id && n.title.trim().length > 0)
            .map(n => n.title);

          const contentLower = freshNote.content.toLowerCase();
          otherTitles.forEach(t => {
            const tLower = t.toLowerCase();
            if (contentLower.includes(tLower) && !freshNote.content.includes(`[[${t}]]`)) {
              linksToAdd.push(t);
            }
          });

          if (linksToAdd.length > 0) {
            let currentContent = freshNote.content;
            const bulletList = linksToAdd.map(t => `- [[${t}]]`).join("\n");
            
            if (currentContent.includes("## 関連ノート")) {
              currentContent = currentContent.replace("## 関連ノート", `## 関連ノート\n${bulletList}`);
            } else {
              currentContent = currentContent.trimEnd() + `\n\n## 関連ノート\n${bulletList}`;
            }

            updatedNotesState = updatedNotesState.map(n => n.id === freshNote.id ? {
              ...n,
              content: currentContent,
              updatedAt: Date.now()
            } : n);

            setBulkProgress(prev => prev ? {
              ...prev,
              logs: [...prev.logs, `  ↳ 【ローカル検出】${linksToAdd.length}件の言及（${linksToAdd.join(", ")}）を自動リンク化しました。`]
            } : null);
          } else {
            setBulkProgress(prev => prev ? {
              ...prev,
              logs: [...prev.logs, "  ↳ 本文中に他のノートタイトルと言及が一致しませんでした。"]
            } : null);
          }

        } else if (mode === "ai") {
          const optimizeEnabled = localStorage.getItem("cn_optimize_api_tokens") !== "false";
          const maxCandidatesLimit = parseInt(localStorage.getItem("cn_max_candidates_limit") || "20", 10);
          const maxContentLength = parseInt(localStorage.getItem("cn_max_content_length") || "2500", 10);

          const compressedContent = compressContent(freshNote.content, maxContentLength);

          // Get tokens for similarity filtering
          const getTokens = (text: string) => {
            const t = text.replace(/\s+/g, "").toLowerCase();
            const tokens = new Set<string>();
            for (let i = 0; i < t.length - 1; i++) {
              tokens.add(t.substring(i, i + 2));
            }
            return tokens;
          };

          const activeTokens = getTokens(freshNote.title + compressedContent + (freshNote.keywords || ""));

          const scoredNotes = allExistingNotes
            .filter(n => n.id !== freshNote.id)
            .map(n => {
              const isMentioned = freshNote.content.toLowerCase().includes(n.title.toLowerCase());
              let score = 0;
              if (isMentioned) {
                score += 10000;
              }
              const nTokens = getTokens(n.title + n.content.substring(0, 1000) + (n.keywords || ""));
              let matchCount = 0;
              for (const tk of nTokens) {
                if (activeTokens.has(tk)) matchCount++;
              }
              score += matchCount / (activeTokens.size + nTokens.size - matchCount || 1);
              return { note: n, score, isMentioned };
            })
            .filter(item => item.isMentioned || item.score > 0.01)
            .sort((a, b) => b.score - a.score);

          const targetCandidates = scoredNotes.slice(0, maxCandidatesLimit);

          const candidateNotesInfo = targetCandidates
            .map(({ note: n }) => {
              const fName = getFolder(n);
              if (optimizeEnabled) {
                let kws = n.keywords || "";
                kws = kws.replace(/\[folder:(.+?)\]/g, "").trim();
                const kwStr = kws ? ` (キーワード: ${kws})` : "";
                return `- ${n.title} (フォルダ: ${fName}${kwStr})`;
              } else {
                return `- ${n.title} (フォルダ: ${fName})`;
              }
            })
            .join("\n");

          const template = getStoredPrompt("FIND_RELATED");
          const prompt = template
            .replace("{title}", freshNote.title)
            .replace("{content}", compressedContent)
            .replace("{candidateNotesInfo}", candidateNotesInfo || "（候補となる既存ノートはありません）");

          let model = localStorage.getItem("cn_gemini_model") || "gemini-flash-latest";

          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: "POST",
        referrerPolicy: "no-referrer",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { 
                temperature: 0.1, 
                maxOutputTokens: 600,
                response_mime_type: "application/json"
              }
            })
          });

          if (!res.ok) throw new Error(`Gemini API 呼び出し失敗: status ${res.status}`);
          const rData = await res.json();
          const text = rData.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
          let cleanText = text.trim();
          if (cleanText.startsWith("```")) {
            cleanText = cleanText.replace(/^```json\s*/, "").replace(/^```\s*/, "").replace(/```$/, "").trim();
          }

          let aiParsedList: string[] = [];
          try {
            aiParsedList = parseAIJSON(cleanText);
          } catch (jsonErr) {
            console.error("Failed to parse AI response JSON:", cleanText);
            setBulkProgress(prev => prev ? {
              ...prev,
              logs: [...prev.logs, "  ↳ ⚠️ AIの応答をJSON解析できませんでした。スキップします。"]
            } : null);
            continue;
          }

          if (Array.isArray(aiParsedList) && aiParsedList.length > 0) {
            const filteredAiList = aiParsedList.filter(t => t && t.trim() !== "" && !freshNote.content.includes(`[[${t}]]`));
            if (filteredAiList.length > 0) {
              let currentContent = freshNote.content;
              const bulletList = filteredAiList.map(t => `- [[${t}]]`).join("\n");
              
              if (currentContent.includes("## 関連ノート")) {
                currentContent = currentContent.replace("## 関連ノート", `## 関連ノート\n${bulletList}`);
              } else {
                currentContent = currentContent.trimEnd() + `\n\n## 関連ノート\n${bulletList}`;
              }

              updatedNotesState = updatedNotesState.map(n => n.id === freshNote.id ? {
                ...n,
                content: currentContent,
                updatedAt: Date.now()
              } : n);

              setBulkProgress(prev => prev ? {
                ...prev,
                logs: [...prev.logs, `  ↳ ✦ 【AI推薦】潜在的リンクを ${filteredAiList.length} 件検出しました:（${filteredAiList.join(", ")}）`]
              } : null);
            } else {
              setBulkProgress(prev => prev ? {
                ...prev,
                logs: [...prev.logs, "  ↳ AIは既存リンク以上の新しいつながりを見つけませんでした。"]
              } : null);
            }
          } else {
            setBulkProgress(prev => prev ? {
              ...prev,
              logs: [...prev.logs, "  ↳ 関連テーマの検出はありませんでした。"]
            } : null);
          }
        }

        
        // 1件完了ごとにステートを更新して保存（進行度の同期）
        let nextState: Note[] = [];
        setNotes(prev => {
          nextState = prev.map(n => n.id === freshNote.id ? updatedNotesState.find(u => u.id === freshNote.id) || n : n);
          triggerLocalSave(nextState, activeId);
          return nextState;
        });
        if (autoSyncRef.current) {
          apiPost({ action: "saveNote", note: nextState.find(n => n.id === freshNote.id)! }).catch(err => {
            console.warn("Intermediate server sync mismatch:", err);
          });
        }


        // 1件毎の冷却スリープ（AI時のみ）
        if (mode === "ai" && i < folderNotes.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 600));
        }
      }

      setBulkProgress(prev => prev ? {
        ...prev,
        logs: [...prev.logs, "✨ フォルダ内の相互リンク一括構築が正常に完了しました！"]
      } : null);

      toast("相互リンク構築が完了しました！✦");
    } catch (e: any) {
      setBulkProgress(prev => prev ? {
        ...prev,
        logs: [...prev.logs, `⚠️ エラーが発生しました: ${e.message}`]
      } : null);
      toast("一括リンク処理中にエラー: " + e.message);
    }
  };

  const handleCommonDateFilterChange = (start: string, end: string) => {
    setFilterStartDate(start);
    setFilterEndDate(end);
    
    if (start) {
      localStorage.setItem("cn_filter_start_date", start);
    } else {
      localStorage.removeItem("cn_filter_start_date");
    }
    
    if (end) {
      localStorage.setItem("cn_filter_end_date", end);
    } else {
      localStorage.removeItem("cn_filter_end_date");
    }
  };

  const activeNote = getActiveNote();
  const { groups: categorizedGroups, sortedFolders, majorGroups, sortedMajors } = categorizedData;

  const dashboardStats = useMemo(() => {
    if (activeId) return null;
    const dashboardNotes = getFilteredNotes(notes, filterStartDate, filterEndDate);
    const totalDashboardNotesCount = dashboardNotes.length;
    const existingTitlesSet = new Set(notes.map(n => n.title.toLowerCase()));
    const excludedSet = new Set(excludedKeywords.map(k => k.toLowerCase()));
    const uniqueKeywordsSet = new Set<string>();
    const foldersSet = new Set<string>();
    let totalDashboardWikiLinksCount = 0;

    for (let i = 0; i < dashboardNotes.length; i++) {
      const n = dashboardNotes[i];
      foldersSet.add(folderColumnSource === "N" ? getFolderFromColumnN(n) : getFolderFromKeywords(n.keywords));
      const links = extractWikiLinks(n.content);
      for (let j = 0; j < links.length; j++) {
        const kw = links[j];
        const lower = kw.toLowerCase();
        if (!excludedSet.has(lower)) {
          totalDashboardWikiLinksCount++;
          if (!existingTitlesSet.has(lower)) {
            uniqueKeywordsSet.add(kw);
          }
        }
      }
    }

    return {
      totalDashboardNotesCount,
      totalDashboardWikiLinksCount,
      dashboardUniqueKeywordsCount: uniqueKeywordsSet.size,
      totalDashboardFoldersCount: foldersSet.size
    };
  }, [activeId, notes, filterStartDate, filterEndDate, excludedKeywords, folderColumnSource]);

  const dashboardCoOccurData = useMemo(() => {
    if (activeId) return null;
    return parseCoOccurData(notes, filterStartDate, filterEndDate, 6, excludedKeywords);
  }, [activeId, notes, filterStartDate, filterEndDate, excludedKeywords]);

  const dashboardHeatmapData = useMemo(() => {
    if (activeId) return null;
    return parseHeatmapData(notes, filterStartDate, filterEndDate, 4, excludedKeywords);
  }, [activeId, notes, filterStartDate, filterEndDate, excludedKeywords]);

  const dashboardCategoryBubbles = useMemo(() => {
    if (activeId) return null;
    const catCounts: { [c: string]: number } = {};
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const c = folderColumnSource === "N" ? getFolderFromColumnN(n) : getFolderFromKeywords(n.keywords);
      catCounts[c] = (catCounts[c] || 0) + 1;
    }
    let sortedCats = Object.keys(catCounts).sort((a, b) => catCounts[b] - catCounts[a]).slice(0, 4);
    if (sortedCats.length === 0) {
      sortedCats = ["未分類", "タスク", "研究", "アイデア"];
    }
    return { catCounts, sortedCats };
  }, [activeId, notes, folderColumnSource]);

  const dashboardTimelinePreview = useMemo(() => {
    if (activeId) return [];
    const demoExtracted: { date: string; event: string; title?: string }[] = [];
    const dateRegex = /(?:(\d{4})[./-](\d{1,2})[./-](\d{1,2}))|(?:(\d{4})年\s*(\d{1,2})月(?:\s*(\d{1,2})日)?)/;
    for (const note of notes) {
      const lines = note.content.split(/\n/);
      for (const line of lines) {
        const match = dateRegex.exec(line);
        if (match) {
          const year = match[1] || match[4];
          const month = match[2] || match[5];
          let displayDate = `${year}年`;
          if (month) displayDate += `${month}月`;
          demoExtracted.push({
            date: displayDate,
            event: line.trim().slice(0, 52) + (line.length > 52 ? "..." : ""),
            title: note.title
          });
          break;
        }
      }
      if (demoExtracted.length >= 3) break;
    }
    return demoExtracted;
  }, [activeId, notes]);

  return (
    <div className={`flex h-screen overflow-hidden bg-[#0d1117] text-[var(--text)] text-sm font-sans select-none antialiased print:block print:h-auto print:overflow-visible print:bg-white print:text-black print:p-0 print:m-0 ${
      isFullScreen ? "p-0 gap-0" : "p-2 md:p-3 gap-2 md:gap-3"
    } ${themeMode === "novel" ? "novel-paper-theme" : "dark-theme"}`}>
      
      {/* SIDEBAR CANVASES */}
      <div
        className={`w-[260px] min-w-[260px] bg-[#161b22] border border-[#30363d] rounded-2xl flex flex-col z-[100] transition-all duration-300 absolute md:relative h-full md:m-0 print:hidden print:w-0 print:h-0 ${
          isFullScreen ? "hidden md:hidden" : (sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0")
        } ${isGuideBarOpen && isGuideLineDimmed ? "opacity-20 pointer-events-none" : ""}`}
      >
        <div className="p-4 border-b border-[var(--border)] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold tracking-wider text-[var(--blue)] uppercase flex items-center gap-2">
              <span className="p-1 rounded bg-blue-500/10 text-[var(--blue)] font-bold">◈</span>
              Connected Notes
            </div>
            
            <div
              className={`text-[9.5px] font-medium p-1 px-2 rounded-full cursor-pointer hover:brightness-110 whitespace-nowrap select-none ${
                syncStatus === "synced" ? "bg-[rgba(63,185,80,0.12)] text-[var(--green)]" :
                syncStatus === "syncing" ? "bg-[rgba(88,166,255,0.12)] text-[var(--blue)]" :
                "bg-[rgba(240,136,62,0.12)] text-[var(--orange)]"
              }`}
              onClick={() => setIsSyncManagerOpen(true)}
              title="クリックして同期オプションを選択（アップロード・ダウンロード・自動マージ）"
              style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              {syncStatus === "syncing" ? (
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              ) : (
                "●"
              )}
              {syncLabel}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-[11px] text-[var(--subtle)] cursor-pointer select-none hover:text-white transition-colors">
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => {
                  handleAutoSyncChange(e.target.checked);
                }}
                className="rounded bg-[#0d1117] border-[#30363d] text-[var(--blue)] focus:ring-0 cursor-pointer w-3.5 h-3.5"
                title={autoSync ? "自動同期が有効です。起動時および編集時に自動でスプレッドシートと同期します。" : "チェックを入れると起動時・編集時に自動でスプレッドシートへ同期します。"}
              />
              <span className={autoSync ? "text-[var(--blue)] font-medium" : "text-gray-400"}>
                {autoSync ? "クラウド自動同期: ON" : "自動同期: OFF (手動)"}
              </span>
            </label>
          </div>

          <button
            onClick={() => {
              setActiveId(null);
              setSidebarOpen(false);
            }}
            className={`w-full p-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all ${
              activeId === null
                ? "bg-[#58a6ff1a] border-[#58a6ff44] text-[var(--blue)] font-bold shadow-sm"
                : "bg-transparent border-[var(--border2)] text-[var(--subtle)] hover:bg-[var(--border)] hover:text-white"
            }`}
          >
            <Grid className="w-3.5 h-3.5" /> ダッシュボード表示
          </button>

          <div className="flex gap-2">
            <button
              onClick={() => handleCreateNote()}
              className="flex-1 p-2 bg-transparent border border-[var(--border2)] text-xs text-[var(--subtle)] rounded-lg font-semibold hover:bg-[var(--border)] hover:text-white hover:border-[#58a6ff44] cursor-pointer transition-all flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--blue)]" /> 新規ノート
            </button>
            <button
              onClick={() => setIsImportOpen(true)}
              className="p-2 px-3 bg-transparent border border-[var(--border2)] text-xs rounded-lg hover:bg-[var(--border)] hover:text-white cursor-pointer transition-colors"
              title="外部ドキュメント・PDF取り込み"
            >
              📥
            </button>
            <button
              onClick={() => setIsQuestionModalOpen(true)}
              className="p-2 px-2.5 bg-transparent border border-[var(--border2)] text-indigo-300 text-xs rounded-lg hover:bg-indigo-500/20 cursor-pointer transition-colors"
              title="学習問題生成・クイズ復習"
            >
              🎓
            </button>
            <button
              onClick={() => {
                const next = themeMode === "novel" ? "dark" : "novel";
                setThemeMode(next);
                toast(next === "novel" ? "📖 小説風ペーパーモードに切り替えました ✦" : "🌙 ダークモードに切り替えました ✦");
              }}
              className="p-2 px-2.5 bg-transparent border border-[var(--border2)] text-amber-300 text-xs rounded-lg hover:bg-amber-500/20 cursor-pointer transition-colors flex items-center justify-center font-bold"
              title={themeMode === "novel" ? "ダークモードへ切り替え" : "小説風ペーパーモードへ切り替え"}
            >
              {themeMode === "novel" ? "🌙" : "📖"}
            </button>
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 px-3 bg-transparent border border-[var(--border2)] text-[var(--subtle)] text-xs rounded-lg hover:bg-[var(--border)] hover:text-white cursor-pointer transition-colors"
              title="AI / 全体設定"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Searching & auto categorization */}
        <div className="p-3 border-b border-[var(--border)] flex gap-2">
          <input
            className="flex-1 p-2 bg-[var(--bg)] border border-[var(--border)] rounded-md text-xs placeholder:text-[var(--muted)] text-[var(--text)] outline-none focus:border-blue-500/50"
            placeholder="ノートを検索（スペース区切りで複数可）..."
            title="半角・全角スペースで区切ると、複数単語をすべて含むノートをAND検索します"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button
            id="ai-organize-btn"
            onClick={autoOrganizeWithAIPipeline}
            className="p-1 px-2.5 bg-[#a371f715] hover:bg-[#a371f728] border border-[#a371f744] text-[var(--purple)] text-[10px] font-bold rounded-md cursor-pointer transition-colors whitespace-nowrap"
            title="未分類ノートをAIで自動的にフォルダ分けします"
          >
            ✦ 整理
          </button>
        </div>

        {/* Active date filter banner & sort selector */}
        <div className="relative px-3 py-1.5 bg-[#11141a] border-b border-[var(--border)] flex items-center justify-between text-[11px] gap-2">
          <div 
            onClick={() => setIsSidebarDateFilterOpen(!isSidebarDateFilterOpen)}
            className="flex items-center gap-1.5 overflow-hidden cursor-pointer hover:opacity-80 transition-opacity flex-1"
            title="クリックして期間フィルター（西暦・月・日）を設定"
          >
            <Calendar className="w-3 h-3 text-[var(--purple)] shrink-0" />
            {filterStartDate || filterEndDate ? (
              <div className="flex items-center gap-1 truncate">
                <span className="text-purple-300 font-mono text-[10px] truncate" title={`期間フィルター: ${filterStartDate || '最古'} 〜 ${filterEndDate || '最新'}`}>
                  {filterStartDate === filterEndDate ? `${filterStartDate} (指定日)` : `${filterStartDate || "最古"} 〜 ${filterEndDate || "最新"}`}
                </span>
              </div>
            ) : (
              <span className="text-[var(--muted)] text-[10px]">全期間 (日付指定)</span>
            )}
          </div>
          {(filterStartDate || filterEndDate) && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleCommonDateFilterChange("", "");
                toast("期間フィルターを解除しました（全期間表示）");
              }}
              className="text-gray-400 hover:text-red-400 transition-colors p-0.5 cursor-pointer text-[10px]"
              title="期間フィルターを解除して全期間を表示"
            >
              ✕
            </button>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <ArrowUpDown className="w-3 h-3 text-[var(--muted)]" />
            <select
              value={noteSortMode}
              onChange={(e) => handleSortChange(e.target.value as any)}
              className="bg-[#161b22] border border-[#30363d] text-[10px] text-gray-300 rounded px-1.5 py-0.5 outline-none cursor-pointer focus:border-[var(--purple)]"
              title="西暦・月・日単位でソート（同一日はタイトル順）"
            >
              <option value="date-desc">日付 (新→古)</option>
              <option value="date-asc">日付 (古→新)</option>
              <option value="updated-desc">更新日時</option>
              <option value="title-asc">名前順</option>
            </select>
          </div>

          {/* Quick Date Filter Popover */}
          {isSidebarDateFilterOpen && (
            <div className="absolute top-full left-0 right-0 z-50 bg-[#161b22] border border-[#30363d] shadow-2xl p-3 flex flex-col gap-2 rounded-b-xl animate-in fade-in duration-150">
              <div className="flex items-center justify-between pb-1 border-b border-[#30363d]">
                <span className="text-[11px] font-bold text-white flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[var(--purple)]" />
                  <span>日付フィルター (年月日指定)</span>
                </span>
                <button
                  onClick={() => setIsSidebarDateFilterOpen(false)}
                  className="text-gray-400 hover:text-white text-xs cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="text-[10px] text-gray-400 leading-tight">
                西暦・月・日（YYYY-MM-DD）で完全一致・期間抽出します。特定の日（例: 2026-08-24）のみに絞り込む場合は、開始日と終了日を同じ日付に設定してください。
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] bg-[#0d1117] p-1.5 px-2 rounded border border-[#30363d]">
                  <span className="text-gray-400 shrink-0 w-12">開始日:</span>
                  <input
                    type="date"
                    value={filterStartDate}
                    onChange={(e) => handleCommonDateFilterChange(e.target.value, filterEndDate)}
                    className="w-full bg-transparent text-[11px] text-white font-mono outline-none cursor-pointer text-right [color-scheme:dark]"
                  />
                  {filterStartDate && (
                    <button
                      onClick={() => handleCommonDateFilterChange("", filterEndDate)}
                      className="ml-1 text-gray-500 hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] bg-[#0d1117] p-1.5 px-2 rounded border border-[#30363d]">
                  <span className="text-gray-400 shrink-0 w-12">終了日:</span>
                  <input
                    type="date"
                    value={filterEndDate}
                    onChange={(e) => handleCommonDateFilterChange(filterStartDate, e.target.value)}
                    className="w-full bg-transparent text-[11px] text-white font-mono outline-none cursor-pointer text-right [color-scheme:dark]"
                  />
                  {filterEndDate && (
                    <button
                      onClick={() => handleCommonDateFilterChange(filterStartDate, "")}
                      className="ml-1 text-gray-500 hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1 pt-1">
                {filterStartDate && (
                  <button
                    onClick={() => {
                      handleCommonDateFilterChange(filterStartDate, filterStartDate);
                      toast(`期間を「${filterStartDate}（1日のみ）」に設定しました`);
                    }}
                    className="flex-1 py-1 px-1.5 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-200 text-[10px] font-semibold rounded cursor-pointer transition-colors text-center"
                    title="開始日と同じ日付を終了日にセットして単日抽出"
                  >
                    この日のみ
                  </button>
                )}
                <button
                  onClick={() => {
                    const today = new Date();
                    const y = today.getFullYear();
                    const m = String(today.getMonth() + 1).padStart(2, "0");
                    const d = String(today.getDate()).padStart(2, "0");
                    const str = `${y}-${m}-${d}`;
                    handleCommonDateFilterChange(str, str);
                    toast("期間を「今日」に設定しました");
                  }}
                  className="flex-1 py-1 px-1.5 bg-[#21262d] hover:bg-[#30363d] text-gray-300 text-[10px] rounded cursor-pointer transition-colors text-center"
                >
                  今日
                </button>
                <button
                  onClick={() => {
                    handleCommonDateFilterChange("", "");
                    toast("期間フィルターを解除しました");
                  }}
                  className="flex-1 py-1 px-1.5 bg-[#21262d] hover:bg-[#30363d] text-gray-400 hover:text-white text-[10px] rounded cursor-pointer transition-colors text-center"
                >
                  解除
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Category lists elements & Column selection */}
        <div className="px-3 py-2 border-b border-[var(--border)] bg-[#11141a] select-none shrink-0 border-t flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[10px] text-[var(--muted)] font-semibold">
            <span className="flex items-center gap-1.5 text-gray-300 font-bold">
              <Folder className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
              <span>フォルダリスト ({sortedMajors.length}大項目 / {sortedFolders.length}カテゴリ)</span>
            </span>
            <div className="flex gap-1.5 items-center text-[10px]">
              <button
                type="button"
                onClick={collapseAllFolders}
                className="text-gray-400 hover:text-white hover:underline transition-colors cursor-pointer bg-transparent border-0 p-0 font-medium"
                title="全てのフォルダ・大項目を折りたたむ"
              >
                一括たたむ
              </button>
              <span className="opacity-30">|</span>
              <button
                type="button"
                onClick={expandAllFolders}
                className="text-gray-400 hover:text-white hover:underline transition-colors cursor-pointer bg-transparent border-0 p-0 font-medium"
                title="全てのフォルダ・大項目を展開する"
              >
                一括展開
              </button>
            </div>
          </div>

          {/* D列 / N列 フォルダ基準列切り替えボタン */}
          <div className="flex items-center justify-between gap-1 pt-0.5">
            <span className="text-[10px] text-gray-400 font-medium shrink-0">基準列:</span>
            <div className="flex bg-[#0d1117] p-0.5 rounded-md border border-[#30363d] text-[10px] font-semibold">
              <button
                type="button"
                id="btn-folder-col-d"
                onClick={() => handleFolderColumnChange("D")}
                className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 cursor-pointer ${
                  folderColumnSource === "D"
                    ? "bg-[#1f6feb] text-white shadow-sm font-bold"
                    : "text-gray-400 hover:text-gray-200 hover:bg-[#161b22]"
                }`}
                title="スプレッドシートのD列（カテゴリ・タグ）を元にフォルダリストを分類します"
              >
                {folderColumnSource === "D" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>}
                <span>D列 (カテゴリ)</span>
              </button>
              <button
                type="button"
                id="btn-folder-col-o"
                onClick={() => handleFolderColumnChange("N")}
                className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 cursor-pointer ${
                  folderColumnSource === "N"
                    ? "bg-[#1f6feb] text-white shadow-sm font-bold"
                    : "text-gray-400 hover:text-gray-200 hover:bg-[#161b22]"
                }`}
                title="スプレッドシートのN列（14列目: 更新日・ロット・情報）を元にフォルダリストを分類します"
              >
                {folderColumnSource === "N" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>}
                <span>N列 (14列目)</span>
              </button>
            </div>
          </div>

          {/* 深掘りスクリーニング 優先度フィルター（評価済みデータがある場合に表示） */}
          {deepDiveStats.total > 0 && (
            <div className="flex flex-col gap-1 pt-1.5 mt-1 border-t border-[#30363d]/40">
              <div className="flex items-center justify-between text-[10px] text-gray-400">
                <span className="font-semibold flex items-center gap-1 text-sky-300">
                  <span>🔍 深掘り評価:</span>
                  <span className="text-[9px] text-gray-400 font-normal">({deepDiveStats.total}件評価済)</span>
                </span>
                {deepDiveFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => setDeepDiveFilter("all")}
                    className="text-[9px] text-gray-400 hover:text-white cursor-pointer underline"
                  >
                    解除 (全件)
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={() => setDeepDiveFilter("all")}
                  className={`px-1.5 py-0.5 rounded cursor-pointer transition-all ${
                    deepDiveFilter === "all"
                      ? "bg-sky-600 text-white font-bold"
                      : "bg-[#0d1117] text-gray-400 hover:text-gray-200 border border-[#30363d]"
                  }`}
                  title="すべてのノートを表示"
                >
                  全件
                </button>
                <button
                  type="button"
                  onClick={() => setDeepDiveFilter(deepDiveFilter === "high" ? "all" : "high")}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-all flex items-center gap-1 ${
                    deepDiveFilter === "high"
                      ? "bg-rose-500 text-white font-bold shadow-sm"
                      : "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/30"
                  }`}
                  title="高（深掘り推奨）のみ絞り込み"
                >
                  <span>高</span>
                  <span className="text-[8.5px] opacity-80 font-mono">({deepDiveStats.high})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeepDiveFilter(deepDiveFilter === "medium" ? "all" : "medium")}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-all flex items-center gap-1 ${
                    deepDiveFilter === "medium"
                      ? "bg-amber-500 text-white font-bold shadow-sm"
                      : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30"
                  }`}
                  title="中（条件付き深掘り）のみ絞り込み"
                >
                  <span>中</span>
                  <span className="text-[8.5px] opacity-80 font-mono">({deepDiveStats.medium})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeepDiveFilter(deepDiveFilter === "low" ? "all" : "low")}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-all flex items-center gap-1 ${
                    deepDiveFilter === "low"
                      ? "bg-gray-600 text-white font-bold shadow-sm"
                      : "bg-gray-700/20 text-gray-400 hover:bg-gray-700/30 border border-gray-600/30"
                  }`}
                  title="低（深掘り見送り）のみ絞り込み"
                >
                  <span>低</span>
                  <span className="text-[8.5px] opacity-80 font-mono">({deepDiveStats.low})</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 2-Level Accordion: Major Category -> Minor Category -> Notes */}
        <div className="flex-1 overflow-y-auto py-2">
          {sortedMajors.map(majorName => {
            const majorGroup = majorGroups[majorName];
            if (!majorGroup) return null;

            const isSearching = searchQuery.trim().length > 0;
            const isMajorCollapsed = isSearching ? (collapsedFolders[majorName] ?? false) : (collapsedFolders[majorName] ?? true);
            const isTriage = majorName === "要確認";
            const isUncategorized = majorName === "未分類";

            return (
              <div key={majorName} className="mb-1">
                {/* Level 1: 大項目 (Major Category) Accordion Header */}
                <div
                  onClick={() => toggleFolderCollapse(majorName)}
                  className={`group p-2 px-3 flex items-center gap-1.5 text-xs cursor-pointer font-bold select-none transition-colors ${
                    isTriage
                      ? "text-amber-300 hover:text-amber-100 hover:bg-amber-950/20 border-l-2 border-amber-500/80 bg-amber-950/10"
                      : isUncategorized
                      ? "text-gray-400 hover:text-gray-200 hover:bg-[#1c2128]"
                      : "text-gray-200 hover:text-[var(--text)] hover:bg-[#1c2128]"
                  }`}
                >
                  <span className="text-[9px] text-[var(--muted)] scale-90 w-3">
                    {isMajorCollapsed ? "▶" : "▼"}
                  </span>
                  {isTriage ? (
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Folder className={`w-3.5 h-3.5 ${isUncategorized ? "text-gray-500" : "text-blue-400/90"} shrink-0`} />
                  )}

                  {editingFolder === `major:${majorName}` ? (
                    <input
                      type="text"
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.stopPropagation();
                          handleRenameMajorInline(majorName, editingValue);
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setEditingFolder(null);
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      autoFocus
                      className="flex-1 min-w-[50px] bg-[#0d1117] border border-blue-500 rounded text-xs px-1.5 py-0.5 text-white outline-none font-bold"
                    />
                  ) : (
                    <span className="flex-1 truncate flex items-center gap-1.5">
                      <span>{majorName}</span>
                      {majorGroup.subcategories.length > 0 && (
                        <span className="text-[9px] font-normal px-1 py-0.5 bg-[#21262d] text-gray-400 rounded">
                          {majorGroup.subcategories.length}小項目
                        </span>
                      )}
                    </span>
                  )}

                  <span className="text-[10px] font-normal text-[var(--border2)] shrink-0">
                    {majorGroup.totalCount}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* 外部AI用プロンプト一括出力ボタン (大項目全体) */}
                    {!isMajorCollapsed && majorGroup.totalCount >= 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          copyAIPromptForMajor(majorName);
                        }}
                        className="bg-green-900/40 border border-green-500/20 hover:bg-green-600 hover:text-white p-1 rounded text-green-400 cursor-pointer flex items-center justify-center gap-1 px-1.5 transition-all text-[9px] shrink-0"
                        title={`大項目「${majorName}」全体の外部AI用プロンプト一括出力（ニュース原稿作成対応）`}
                      >
                        <Download className="w-3 h-3 text-green-300" />
                        <span>AI出力</span>
                      </button>
                    )}
                    {/* 一括AI相互リンク生成ボタン (大項目全体) */}
                    {!isMajorCollapsed && majorGroup.totalCount >= 2 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          bulkMajorAiLinkPipeline(majorName);
                        }}
                        className="bg-purple-900/40 border border-purple-500/20 hover:bg-purple-600 hover:text-white p-1 rounded text-purple-400 cursor-pointer flex items-center justify-center gap-1 px-1.5 transition-all text-[9px] shrink-0"
                        title={`大項目「${majorName}」内の相互リンク一括構築`}
                      >
                        <Link2 className="w-3 h-3 text-purple-300" />
                        <span>リンク一括</span>
                      </button>
                    )}

                    {!isUncategorized ? (
                      editingFolder === `major:${majorName}` ? (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRenameMajorInline(majorName, editingValue);
                            }}
                            className="p-0.5 hover:bg-green-500/20 text-green-400 rounded cursor-pointer"
                            title="保存"
                          >
                            ✓
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingFolder(null);
                            }}
                            className="p-0.5 hover:bg-red-500/20 text-red-400 rounded cursor-pointer"
                            title="キャンセル"
                          >
                            ✕
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingFolder(`major:${majorName}`);
                            setEditingValue(majorName);
                          }}
                          className="opacity-0 group-hover:opacity-100 hover:opacity-100 p-0.5 hover:bg-[var(--border2)] rounded text-[var(--muted)] hover:text-white cursor-pointer"
                          title="大項目名変更"
                        >
                          ✎
                        </button>
                      )
                    ) : null}
                  </div>
                </div>

                {/* Level 2: Expanded Content of Major Category */}
                {!isMajorCollapsed && (
                  <div className="flex flex-col pl-3 border-l border-[#30363d]/40 ml-3.5 my-0.5 space-y-0.5">
                    {/* Subcategories (小項目アコーディオン) */}
                    {majorGroup.subcategories.map(sub => {
                      const isSubCollapsed = isSearching
                        ? (collapsedFolders[sub.fullName] ?? false)
                        : (collapsedFolders[sub.fullName] ?? true);

                      return (
                        <div key={sub.fullName} className="mb-0.5">
                          <div
                            onClick={() => toggleFolderCollapse(sub.fullName)}
                            className="group p-1.5 px-2 flex items-center gap-1.5 text-xs text-gray-300 hover:text-white hover:bg-[#1c2128]/70 rounded cursor-pointer select-none"
                          >
                            <span className="text-[8px] text-[var(--muted)] scale-75 w-2.5">
                              {isSubCollapsed ? "▶" : "▼"}
                            </span>
                            <Folder className="w-3 h-3 text-cyan-400/80 shrink-0" />

                            {editingFolder === sub.fullName ? (
                              <input
                                type="text"
                                value={editingValue}
                                onChange={(e) => setEditingValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.stopPropagation();
                                    handleRenameFolderInline(sub.fullName, editingValue);
                                  } else if (e.key === "Escape") {
                                    e.stopPropagation();
                                    setEditingFolder(null);
                                  }
                                }}
                                onClick={(e) => e.stopPropagation()}
                                autoFocus
                                className="flex-1 min-w-[50px] bg-[#0d1117] border border-cyan-500 rounded text-xs px-1 py-0.5 text-white outline-none"
                              />
                            ) : (
                              <span className="flex-1 truncate text-[11.5px] font-medium text-gray-300">
                                ↳ {sub.minor}
                              </span>
                            )}

                            <span className="text-[9.5px] font-normal text-[var(--border2)] shrink-0">
                              {sub.notes.length}
                            </span>

                            <div className="flex items-center gap-1 shrink-0">
                              {!isSubCollapsed && sub.notes.length >= 1 && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    copyAIPromptForFolder(sub.fullName);
                                  }}
                                  className="bg-green-900/30 border border-green-500/20 hover:bg-green-600 hover:text-white p-0.5 px-1.5 rounded text-green-400 text-[8.5px] cursor-pointer flex items-center gap-0.5 transition-all"
                                  title={`フォルダ「${sub.minor}」のAI出力（ニュース原稿プロンプト）`}
                                >
                                  <Download className="w-2.5 h-2.5 text-green-300" />
                                  <span>AI出力</span>
                                </button>
                              )}
                              {!isSubCollapsed && sub.notes.length >= 2 && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    bulkFolderAiLinkPipeline(sub.fullName);
                                  }}
                                  className="bg-purple-900/30 border border-purple-500/20 hover:bg-purple-600 hover:text-white p-0.5 px-1 rounded text-purple-400 text-[8.5px] cursor-pointer"
                                  title={`小項目「${sub.minor}」の相互リンク構築`}
                                >
                                  リンク
                                </button>
                              )}
                              {editingFolder === sub.fullName ? (
                                <>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRenameFolderInline(sub.fullName, editingValue);
                                    }}
                                    className="p-0.5 hover:bg-green-500/20 text-green-400 rounded cursor-pointer text-[10px]"
                                    title="保存"
                                  >
                                    ✓
                                  </button>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingFolder(null);
                                    }}
                                    className="p-0.5 hover:bg-red-500/20 text-red-400 rounded cursor-pointer text-[10px]"
                                    title="キャンセル"
                                  >
                                    ✕
                                  </button>
                                </>
                              ) : (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingFolder(sub.fullName);
                                    setEditingValue(sub.minor);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 hover:opacity-100 p-0.5 hover:bg-[var(--border2)] rounded text-[var(--muted)] hover:text-white cursor-pointer text-[10px]"
                                  title="小項目名変更"
                                >
                                  ✎
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Notes inside this subcategory */}
                          {!isSubCollapsed && (
                            <div className="flex flex-col pl-3 border-l border-[#30363d]/30 ml-2 my-0.5">
                              {sub.notes.map(n => {
                                const isEmpty = !n.content || n.content.trim().length <= n.title.length + 5;
                                const displayDate = getNoteDisplayDate(n);
                                return (
                                  <div
                                    key={n.id}
                                    onClick={() => selectNote(n.id)}
                                    className={`note-item relative group flex items-center gap-2 p-1.5 px-2 text-xs border-l-2 cursor-pointer transition-all hover:bg-[#1c2128] rounded-r ${
                                      activeId === n.id 
                                        ? "bg-[#1f2d3d] border-[var(--blue)] text-[var(--bright)] font-semibold" 
                                        : deepDivePriorityMap[n.id] === "high"
                                        ? "border-rose-500 bg-rose-950/20 text-rose-200"
                                        : deepDivePriorityMap[n.id] === "medium"
                                        ? "border-amber-500/80 bg-amber-950/15 text-amber-200"
                                        : deepDivePriorityMap[n.id] === "low"
                                        ? "border-gray-600/40 text-[var(--subtle)]"
                                        : "border-transparent text-[var(--subtle)]"
                                    }`}
                                  >
                                    {isEmpty ? (
                                      <BookOpen className="w-3.5 h-3.5 text-[var(--muted)] flex-shrink-0" />
                                    ) : (
                                      <FileText className={`w-3.5 h-3.5 flex-shrink-0 ${
                                        activeId === n.id 
                                          ? "text-[var(--blue)]" 
                                          : deepDivePriorityMap[n.id] === "high"
                                          ? "text-rose-400"
                                          : deepDivePriorityMap[n.id] === "medium"
                                          ? "text-amber-400"
                                          : "text-[var(--muted)]"
                                      }`} />
                                    )}
                                    <span className={`${isEmpty ? "text-[var(--muted)] italic" : ""} flex-1 min-w-0 truncate`}>{n.title}</span>

                                    {bookmarkedIds.includes(n.id) && (
                                      <Bookmark className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                                    )}
                                    {displayDate && (
                                      <span className="text-[10px] text-[var(--muted)] font-mono shrink-0 group-hover:opacity-0 transition-opacity">
                                        {displayDate.split(" ")[0]}
                                      </span>
                                    )}
                                    <div className="absolute right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <button
                                        onClick={(e) => toggleBookmark(n.id, e)}
                                        className="border-0 bg-transparent text-[var(--muted)] hover:text-amber-400 p-0.5 cursor-pointer"
                                        title={bookmarkedIds.includes(n.id) ? "しおりを外す" : "しおりを挟む"}
                                      >
                                        <Bookmark className={`w-3.5 h-3.5 ${bookmarkedIds.includes(n.id) ? "fill-amber-400 text-amber-400" : ""}`} />
                                      </button>
                                      <button
                                        onClick={(e) => handleDeleteNote(n.id, e)}
                                        className="border-0 bg-transparent text-[var(--muted)] hover:text-[var(--red)] p-0.5 cursor-pointer"
                                        title="ノートを削除"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Direct notes (notes directly under major category) */}
                    {majorGroup.directNotes.length > 0 && (
                      <div className="flex flex-col">
                        {majorGroup.subcategories.length > 0 && (
                          <div className="text-[10px] text-gray-500 font-semibold px-2 py-0.5 flex items-center gap-1">
                            <span>📁 (大項目直下)</span>
                            <span className="text-[9px] text-gray-600">({majorGroup.directNotes.length})</span>
                          </div>
                        )}
                        <div className={majorGroup.subcategories.length > 0 ? "pl-2 border-l border-[#30363d]/30 ml-2" : ""}>
                          {majorGroup.directNotes.map(n => {
                            const isEmpty = !n.content || n.content.trim().length <= n.title.length + 5;
                            const displayDate = getNoteDisplayDate(n);
                            return (
                              <div
                                key={n.id}
                                onClick={() => selectNote(n.id)}
                                className={`note-item relative group flex items-center gap-2 p-1.5 px-2 text-xs border-l-2 cursor-pointer transition-all hover:bg-[#1c2128] rounded-r ${
                                  activeId === n.id 
                                    ? "bg-[#1f2d3d] border-[var(--blue)] text-[var(--bright)] font-semibold" 
                                    : deepDivePriorityMap[n.id] === "high"
                                    ? "border-rose-500 bg-rose-950/20 text-rose-200"
                                    : deepDivePriorityMap[n.id] === "medium"
                                    ? "border-amber-500/80 bg-amber-950/15 text-amber-200"
                                    : deepDivePriorityMap[n.id] === "low"
                                    ? "border-gray-600/40 text-[var(--subtle)]"
                                    : "border-transparent text-[var(--subtle)]"
                                }`}
                              >
                                {isEmpty ? (
                                  <BookOpen className="w-3.5 h-3.5 text-[var(--muted)] flex-shrink-0" />
                                ) : (
                                  <FileText className={`w-3.5 h-3.5 flex-shrink-0 ${
                                    activeId === n.id 
                                      ? "text-[var(--blue)]" 
                                      : deepDivePriorityMap[n.id] === "high"
                                      ? "text-rose-400"
                                      : deepDivePriorityMap[n.id] === "medium"
                                      ? "text-amber-400"
                                      : "text-[var(--muted)]"
                                  }`} />
                                )}
                                <span className={`${isEmpty ? "text-[var(--muted)] italic" : ""} flex-1 min-w-0 truncate`}>{n.title}</span>

                                {bookmarkedIds.includes(n.id) && (
                                  <Bookmark className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                                )}
                                {displayDate && (
                                  <span className="text-[10px] text-[var(--muted)] font-mono shrink-0 group-hover:opacity-0 transition-opacity">
                                    {displayDate.split(" ")[0]}
                                  </span>
                                )}
                                <div className="absolute right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <button
                                    onClick={(e) => toggleBookmark(n.id, e)}
                                    className="border-0 bg-transparent text-[var(--muted)] hover:text-amber-400 p-0.5 cursor-pointer"
                                    title={bookmarkedIds.includes(n.id) ? "しおりを外す" : "しおりを挟む"}
                                  >
                                    <Bookmark className={`w-3.5 h-3.5 ${bookmarkedIds.includes(n.id) ? "fill-amber-400 text-amber-400" : ""}`} />
                                  </button>
                                  <button
                                    onClick={(e) => handleDeleteNote(n.id, e)}
                                    className="border-0 bg-transparent text-[var(--muted)] hover:text-[var(--red)] p-0.5 cursor-pointer"
                                    title="ノートを削除"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footing exports box */}
        <div className="p-4 border-t border-[var(--border)] bg-[#10141b]/40 flex flex-col gap-2">
          <div 
            onClick={toggleExportCollapsed}
            className="text-[10px] font-bold text-[var(--muted)] tracking-wider uppercase flex justify-between items-center cursor-pointer select-none hover:text-[var(--bright)] transition-colors py-0.5"
          >
            <span>エクスポート</span>
            <span className="text-[10px] transition-transform duration-200" style={{ transform: isExportCollapsed ? "rotate(0deg)" : "rotate(180deg)" }}>
              ▲
            </span>
          </div>
          
          {!isExportCollapsed && (
            <div className="flex flex-col gap-2 animate-[fadeIn_0.15s_ease-out] mt-1">
              <button
                onClick={downloadAllMarkdowns}
                className="w-full text-left p-1.5 bg-transparent hover:bg-[var(--border)] border border-[var(--border)] rounded text-[var(--subtle)] hover:text-white hover:border-[var(--border2)] text-[11px] cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Download className="w-3 h-3 text-[var(--green)]" /> 全ノート (.md)
              </button>
              <button
                onClick={downloadBackupJSON}
                className="w-full text-left p-1.5 bg-transparent hover:bg-[var(--border)] border border-[var(--border)] rounded text-[var(--subtle)] hover:text-white hover:border-[var(--border2)] text-[11px] cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Download className="w-3 h-3 text-[var(--green)]" /> バックアップ (.json)
              </button>
            </div>
          )}
        </div>
      </div>

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#00000060] z-[99] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* MAIN CONTAINER WORKSPACE */}
      <div className={`flex-1 flex flex-col overflow-hidden bg-[#161b22] min-w-0 print:border-none print:h-auto print:overflow-visible print:bg-white ${
        isFullScreen ? "border-0 rounded-none" : "border border-[#30363d] rounded-2xl"
      }`}>
        {activeNote ? (
          <div 
            className="flex-1 flex flex-col overflow-hidden print:h-auto print:overflow-visible print:bg-white"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {/* TOOLBAR */}
            <div 
              data-toolbar="true"
              data-no-swipe="true"
              onTouchStart={(e) => {
                e.stopPropagation();
                touchStartRef.current = null;
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                touchStartRef.current = null;
              }}
              className={`border-b border-[var(--border)] bg-[var(--bg)] z-10 select-none print:hidden transition-opacity duration-300 ${
                isFullScreen ? "landscape:hidden" : ""
              } ${isGuideBarOpen && isGuideLineDimmed ? "opacity-25" : ""}`}
            >
              {/* 上段: タイトル・フォルダ & 基本操作（プレビュー/編集・保存・全画面） */}
              <div 
                data-no-swipe="true"
                onTouchStart={(e) => {
                  e.stopPropagation();
                  touchStartRef.current = null;
                }}
                onTouchEnd={(e) => {
                  e.stopPropagation();
                  touchStartRef.current = null;
                }}
                className="p-2.5 px-4 flex items-center justify-between gap-3 min-h-[48px]"
              >
                {!isFullScreen && (
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <button
                      onClick={() => setSidebarOpen(true)}
                      className="md:hidden border-0 bg-transparent text-[var(--subtle)] mr-1 cursor-pointer shrink-0"
                    >
                      <Menu className="w-5 h-5" />
                    </button>

                    <div className="flex-1 flex flex-col min-w-0">
                      <div className="flex items-center w-full gap-2">
                        <input
                          className="text-base font-bold bg-transparent border-0 text-[var(--bright)] outline-none w-full min-w-0 focus:border-b focus:border-[var(--border2)]"
                          placeholder="タイトル"
                          value={activeNote.title}
                          onChange={(e) => handleNoteTitleChange(e.target.value)}
                        />
                        <button
                          id="ai-title-btn"
                          onClick={optimizeTitleWithAI}
                          className="p-1 rounded text-[var(--purple)] bg-transparent opacity-65 hover:opacity-100 hover:scale-105 active:scale-95 transition-all cursor-pointer flex-shrink-0"
                          title="AIでタイトルを最適化する"
                        >
                          <Sparkles className="w-4 h-4 text-[var(--purple)]" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 mt-0.5 text-[var(--muted)]">
                        <span className="scale-90 text-[10px]">📁</span>
                        <input
                          className="bg-transparent border-0 text-[11px] text-[var(--muted)] outline-none w-full placeholder:text-[var(--muted)]/50 focus:text-white"
                          placeholder="フォルダ名 (空欄で未分類)"
                          value={getFolder(activeNote) === "未分類" ? "" : getFolder(activeNote)}
                          onChange={(e) => handleNoteFolderChange(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* 右側: プレビュー/編集, 保存, 全画面 */}
                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  <div className="flex bg-[#1c2128] border border-[var(--border2)] rounded-md p-0.5">
                    <button
                      className={`px-2.5 py-1 text-[11px] font-semibold border-0 rounded cursor-pointer transition-all ${
                        mode === "preview" ? "bg-[var(--border)] text-[var(--blue)] font-bold mb-0" : "text-[var(--subtle)] hover:bg-[#ffffff08]"
                      }`}
                      onClick={() => {
                        flushPendingSave(false);
                        setMode("preview");
                      }}
                    >
                      プレビュー
                    </button>
                    <button
                      className={`px-2.5 py-1 text-[11px] font-semibold border-0 rounded cursor-pointer transition-all ${
                        mode === "edit" ? "bg-[var(--border)] text-[var(--blue)] font-bold mb-0" : "text-[var(--subtle)] hover:bg-[#ffffff08]"
                      }`}
                      onClick={() => setMode("edit")}
                    >
                      編集
                    </button>
                  </div>

                  {/* 保存 / 同期ステータスボタン */}
                  <button
                    onClick={() => flushPendingSave(true)}
                    disabled={isSavingNote}
                    className={`p-1 px-2.5 portrait:px-2 border text-xs font-semibold rounded-md cursor-pointer flex items-center gap-1.5 portrait:gap-0 transition-all ${
                      isSavingNote
                        ? "bg-blue-900/30 border-blue-500/40 text-blue-300"
                        : hasPendingSave
                        ? "bg-amber-900/30 border-amber-500/50 text-amber-300 hover:bg-amber-900/50 animate-pulse"
                        : autoSync
                        ? "bg-emerald-900/20 border-emerald-500/30 text-emerald-300 hover:bg-emerald-900/40"
                        : "bg-[#1c2128] border-[var(--border2)] text-gray-300 hover:text-white hover:bg-[var(--border)]"
                    }`}
                    title="即座に保存・同期します。ショートカット: Ctrl+S"
                  >
                    {isSavingNote ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
                        <span className="portrait:hidden">保存中...</span>
                      </>
                    ) : hasPendingSave ? (
                      <>
                        <Save className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="portrait:hidden">保存</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="portrait:hidden">同期済</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => setIsFullScreen(!isFullScreen)}
                    className={`p-1 px-2.5 portrait:px-2 bg-transparent border text-xs font-semibold rounded-md cursor-pointer flex items-center gap-1.5 portrait:gap-0 transition-all ${
                      isFullScreen 
                        ? "bg-blue-900/30 border-blue-500/30 text-blue-300 hover:bg-blue-900/50 animate-pulse" 
                        : "border-[var(--border2)] text-[var(--subtle)] hover:text-white hover:bg-[var(--border)]"
                    }`}
                    title={isFullScreen ? "全画面表示を解除します" : "サイドバーを非表示にして全画面で記事を表示します"}
                  >
                    {isFullScreen ? <Minimize2 className="w-3.5 h-3.5 text-blue-400 shrink-0" /> : <Maximize2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                    <span className="portrait:hidden hidden sm:inline">{isFullScreen ? "全画面解除" : "全画面"}</span>
                  </button>

                  <button
                    onClick={() => {
                      const next = themeMode === "novel" ? "dark" : "novel";
                      setThemeMode(next);
                      toast(next === "novel" ? "📖 小説風ペーパーモードに切り替えました ✦" : "🌙 ダークモードに切り替えました ✦");
                    }}
                    className="p-1 px-2.5 portrait:px-2 bg-transparent border border-[var(--border2)] text-xs font-semibold rounded-md text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] flex items-center gap-1.5 portrait:gap-0 transition-all cursor-pointer"
                    title={themeMode === "novel" ? "ダークモードへ切り替え" : "小説風ペーパーモードへ切り替え"}
                  >
                    <span>{themeMode === "novel" ? "🌙" : "📖"}</span>
                    <span className="portrait:hidden hidden sm:inline">{themeMode === "novel" ? "ダーク" : "小説風"}</span>
                  </button>

                  <a
                    href={typeof window !== "undefined" ? window.location.href : "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1 px-2.5 portrait:px-2 bg-transparent border border-[var(--border2)] text-xs font-semibold rounded-md text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] flex items-center gap-1.5 portrait:gap-0 transition-all"
                    title="現在の画面を独立した新しいブラウザタブで開きます（iframe内の端末音声合成制限を解除）"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span className="portrait:hidden hidden sm:inline">別タブ</span>
                  </a>
                </div>
              </div>

              {/* 下段: アクションツールバー（機能別に整理された整然とした配列、縦型時はアイコンのみで2行に集約） */}
              <div 
                data-no-swipe="true"
                onTouchStart={(e) => {
                  e.stopPropagation();
                  touchStartRef.current = null;
                }}
                onTouchEnd={(e) => {
                  e.stopPropagation();
                  touchStartRef.current = null;
                }}
                onWheel={(e) => {
                  if (e.deltaY !== 0 && e.deltaX === 0) {
                    e.currentTarget.scrollLeft += e.deltaY;
                  }
                }}
                className="px-3 py-1.5 border-t border-[var(--border)]/60 bg-[#161b22]/40 flex items-center justify-between portrait:justify-start gap-2 overflow-x-auto overscroll-x-contain touch-pan-x custom-scrollbar text-xs"
              >
                {/* 機能ボタングループ群 */}
                <div className="flex items-center gap-2 shrink-0">
                  {/* 1. AI連携グループ */}
                  <div className="flex items-center bg-[#1c2128] border border-[var(--border2)] rounded-md p-0.5 gap-0.5 shrink-0">
                    <button
                      onClick={runGeminiAnalysis}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--purple)] hover:bg-[#a371f71a] font-bold text-xs rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="Gemini AIで抽出解析"
                      disabled={aiIsLoading}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[var(--purple)] shrink-0" />
                      <span className="portrait:hidden">✦ AI解析</span>
                    </button>
                    <button
                      onClick={copyAIPromptForExternal}
                      className="p-1 px-2 portrait:px-1.5 text-[#7ee787] hover:bg-[#2ea0431a] font-semibold text-xs rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="外部AI（ChatGPT等）で解析するためのプロンプトをダウンロード"
                    >
                      <Download className="w-3 h-3 shrink-0" />
                      <span className="portrait:hidden">外部AI用に出力</span>
                    </button>
                    <button
                      onClick={() => setIsExternalPasteOpen(true)}
                      className="p-1 px-2 portrait:px-1.5 text-[#7ee787] hover:bg-[#2ea0431a] font-semibold text-xs rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="外部AI（ChatGPT等）から得られたJSON結果を適用"
                    >
                      <Clipboard className="w-3 h-3 shrink-0" />
                      <span className="portrait:hidden">結果の適用</span>
                    </button>
                    <button
                      onClick={() => setIsQuestionModalOpen(true)}
                      className="p-1 px-2 portrait:px-1.5 text-indigo-300 hover:bg-indigo-500/20 font-semibold text-xs rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all border-l border-[#30363d]"
                      title="ノートから学習問題を生成（外部AIモード / APIモード対応）"
                    >
                      <BookOpen className="w-3 h-3 shrink-0 text-indigo-400" />
                      <span className="portrait:hidden">🎓 問題生成</span>
                    </button>
                    <button
                      onClick={() => setIsArticleExportModalOpen(true)}
                      className="p-1 px-2 portrait:px-1.5 text-blue-300 hover:bg-blue-500/20 font-semibold text-xs rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all border-l border-[#30363d]"
                      title="この記事と関連する因果リンク・クイズ・要約をまとめてHTML/PDF出力"
                    >
                      <Download className="w-3 h-3 shrink-0 text-blue-400" />
                      <span className="portrait:hidden">📥 HTML/PDF出力</span>
                    </button>
                    <button
                      onClick={() => setIsDeepDiveModalOpen(true)}
                      className={`p-1 px-2 portrait:px-1.5 font-semibold text-xs rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all border-l border-[#30363d] ${
                        activeNote && deepDivePriorityMap[activeNote.id] === "high"
                          ? "text-rose-300 bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/40"
                          : activeNote && deepDivePriorityMap[activeNote.id] === "medium"
                          ? "text-amber-300 bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40"
                          : activeNote && deepDivePriorityMap[activeNote.id] === "low"
                          ? "text-gray-400 bg-gray-700/20 hover:bg-gray-700/30 border-gray-600/40"
                          : "text-sky-300 hover:bg-sky-500/20"
                      }`}
                      title="この記事をさらに深掘りする意味があるか判定・重要論点分析・スプレッドシート蓄積"
                    >
                      <Search className={`w-3 h-3 shrink-0 ${
                        activeNote && deepDivePriorityMap[activeNote.id] === "high"
                          ? "text-rose-400"
                          : activeNote && deepDivePriorityMap[activeNote.id] === "medium"
                          ? "text-amber-400"
                          : activeNote && deepDivePriorityMap[activeNote.id] === "low"
                          ? "text-gray-400"
                          : "text-sky-400"
                      }`} />
                      <span className="portrait:hidden">
                        {activeNote && deepDivePriorityMap[activeNote.id]
                          ? `🔍 深掘り: ${deepDivePriorityMap[activeNote.id] === 'high' ? '高' : deepDivePriorityMap[activeNote.id] === 'medium' ? '中' : '低'}`
                          : "🔍 深掘り判断"}
                      </span>
                    </button>
                  </div>

                  {/* 2. 閲覧支援グループ */}
                  <div className="relative flex items-center bg-[#1c2128] border border-[var(--border2)] rounded-md p-0.5 gap-0.5 shrink-0">
                    <button
                      onClick={isTtsPlaying ? stopTts : startTtsFromCurrent}
                      className={`p-1 px-2 portrait:px-1.5 text-xs font-medium rounded-l cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all ${
                        isTtsPlaying ? "text-red-400 bg-red-900/30" : "text-[var(--subtle)] hover:text-white hover:bg-[var(--border)]"
                      }`}
                      title={
                        isTtsPlaying
                          ? "読み上げを停止"
                          : ttsContinuousExtracted
                          ? `抽出した記事（${extractedNotesFlat.length}件）を連続で音声出力します`
                          : "画面消灯・バックグラウンド再生対応：記事を連続で読み上げます"
                      }
                    >
                      {isTtsLoading ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--blue)] shrink-0" />
                      ) : isTtsPlaying ? (
                        <Square className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-green-400 shrink-0" />
                      )}
                      <span className="portrait:hidden">{isTtsPlaying ? "停止" : "読み上げ"}</span>
                    </button>

                    {/* 読み上げメニュー（指定した場所から流す機能） */}
                    <button
                      type="button"
                      onClick={() => setIsTtsMenuOpen(prev => !prev)}
                      className="px-1 py-1 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] rounded cursor-pointer transition-all"
                      title="読み上げメニュー（この1記事のみ/指定した場所から流す）"
                    >
                      <ChevronDown className="w-3 h-3" />
                    </button>

                    {isTtsMenuOpen && (
                      <>
                        <div className="fixed inset-0 z-[120]" onClick={() => setIsTtsMenuOpen(false)} />
                        <div
                          className="absolute top-full left-0 mt-1 bg-[#161b22] border border-[var(--border2)] shadow-2xl rounded-md py-1 z-[130] min-w-[210px] text-xs animate-[fadeIn_0.1s_ease-out]"
                          onClick={() => setIsTtsMenuOpen(false)}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (isTtsPlaying) stopTts();
                              startTtsFromCurrent();
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-[var(--text)] flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            <Play className="w-3.5 h-3.5 text-green-400 shrink-0" />
                            <div>
                              <div className="font-semibold">最初から連続読み上げ</div>
                              <div className="text-[10px] text-[var(--subtle)]">
                                {ttsContinuousExtracted
                                  ? `抽出した記事（全${extractedNotesFlat.length}件）を連続再生`
                                  : `記事先頭からフォルダ末尾まで（約${formatDurationString(folderTtsInfo.seconds)}）`}
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isTtsPlaying) stopTts();
                              startTtsCurrentNoteOnly();
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-[var(--text)] flex items-center gap-2 cursor-pointer transition-colors border-t border-[#30363d]"
                          >
                            <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <div>
                              <div className="font-semibold text-white">この1記事のみ読み上げ</div>
                              <div className="text-[10px] text-[var(--subtle)]">現在の記事末尾で音声を自動停止（約{formatDurationString(currentArticleTtsSeconds)}）</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              startTtsFromSpecified('from_selection');
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-[var(--text)] flex items-center gap-2 cursor-pointer transition-colors border-t border-[#30363d]"
                          >
                            <MapPin className="w-3.5 h-3.5 text-[var(--purple)] shrink-0" />
                            <div>
                              <div className="font-semibold text-white">指定した場所から流す</div>
                              <div className="text-[10px] text-[var(--subtle)]">選択テキストまたはカーソル位置以降</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              startTtsFromSpecified('selection_only');
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-[var(--text)] flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <div>
                              <div className="font-semibold text-white">選択箇所のみ流す</div>
                              <div className="text-[10px] text-[var(--subtle)]">選択中のテキストだけを再生</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={showDurationCalculation}
                            className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-[var(--subtle)] hover:text-yellow-300 flex items-center gap-2 cursor-pointer transition-colors border-t border-[#30363d]"
                          >
                            <Clock className="w-3.5 h-3.5 text-yellow-400 shrink-0" />
                            <div>
                              <div className="font-semibold text-white">所要時間を計算・確認</div>
                              <div className="text-[10px] text-[var(--subtle)]">
                                音声: 約{formatDurationString(currentArticleTtsSeconds)} / ガイド: 約{formatDurationString(currentGuideRemainingSeconds)}
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={runTtsDiagnostic}
                            className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-cyan-400 flex items-center gap-2 cursor-pointer transition-colors border-t border-[#30363d]"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <div>
                              <div className="font-semibold text-cyan-300">端末音声クイック診断（1文テスト）</div>
                              <div className="text-[10px] text-[var(--subtle)]">iframe制限や端末TTSエンジンの動作状態を即座に判定</div>
                            </div>
                          </button>
                          {typeof window !== "undefined" && window.self !== window.top && (
                            <a
                              href={window.location.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full text-left px-3 py-2 hover:bg-[#1f2d3d] text-blue-400 flex items-center gap-2 cursor-pointer transition-colors border-t border-[#30363d]"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                              <div>
                                <div className="font-semibold text-blue-300">独立した別タブで開く</div>
                                <div className="text-[10px] text-[var(--subtle)]">プレビューiframeの音声制限を解除して利用</div>
                              </div>
                            </a>
                          )}
                        </div>
                      </>
                    )}

                    {/* 音声読み上げスピード切り替えボタン */}
                    <button
                      type="button"
                      onClick={cycleTtsSpeed}
                      className="px-1.5 py-0.5 text-[11px] font-mono font-bold text-purple-300 hover:text-purple-100 hover:bg-[var(--border)] rounded cursor-pointer transition-all border-l border-[#30363d]"
                      title="音声読み上げ速度（クリックで 1.0x / 1.2x / 1.5x / 1.8x / 2.0x / 0.8x を順繰り切り替え）"
                    >
                      {ttsSpeed}x
                    </button>

                    {/* 音声 & ガイド 終了所要時間（小さく表示 & クリックで計算） */}
                    <button
                      type="button"
                      onClick={showDurationCalculation}
                      className="p-1 px-1.5 portrait:px-1 text-[11px] font-mono text-[var(--subtle)] hover:text-yellow-300 hover:bg-[var(--border)] rounded cursor-pointer flex items-center gap-1 transition-all border-l border-[#30363d] shrink-0"
                      title={`【現在の設定での終了予想時間】\n・音声読み上げ (${ttsSpeed}x): 約${formatDurationString(currentArticleTtsSeconds)}\n・読書ガイドバー (${guideBarSpeed}s): 約${formatDurationString(currentGuideRemainingSeconds)}\n\nクリックすると全体の詳細計算結果を表示します`}
                    >
                      <Clock className="w-3.5 h-3.5 text-yellow-400/90 shrink-0" />
                      <span className="hidden xl:inline text-[10px] text-gray-300 font-sans">
                        ~{formatDurationString(currentArticleTtsSeconds)}
                      </span>
                      <span className="inline xl:hidden text-[10px] font-bold text-yellow-300/90">
                        ~{formatDurationString(currentArticleTtsSeconds)}
                      </span>
                    </button>

                    <button
                      onClick={toggleGuideBar}
                      className={`p-1 px-2 portrait:px-1.5 text-xs font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all ${
                        isGuideBarOpen
                          ? "bg-yellow-500/20 text-yellow-300 font-bold"
                          : "text-[var(--subtle)] hover:text-white hover:bg-[var(--border)]"
                      }`}
                      title="読書ガイドバー（自動行送り）の表示切り替え"
                    >
                      <Compass className={`w-3.5 h-3.5 shrink-0 ${isGuideBarOpen ? "text-yellow-400" : "text-[var(--subtle)]"}`} />
                      <span className="portrait:hidden">ガイドバー</span>
                    </button>

                    {/* しおり一覧ボタン */}
                    <button
                      onClick={() => setIsBookmarksModalOpen(true)}
                      className="p-1 px-2 portrait:px-1.5 text-xs font-medium text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] rounded cursor-pointer flex items-center gap-1 transition-all border-l border-[#30363d]"
                      title="しおりを挟んだノートの一覧を開く"
                    >
                      <span className="text-amber-400 text-sm shrink-0 select-none">🔖</span>
                      <span className="portrait:hidden">しおり</span>
                      {currentSheetBookmarkCount > 0 && (
                        <span className="bg-amber-500 text-black text-[10px] font-bold px-1 py-0.2 rounded-full min-w-[16px] text-center">
                          {currentSheetBookmarkCount}
                        </span>
                      )}
                    </button>

                    {/* ガイドバー稼働時の暗転モードトグルボタン */}
                    {isGuideBarOpen && (
                      <button
                        type="button"
                        onClick={toggleGuideLineDimmed}
                        className={`p-1 px-1.5 text-xs font-bold rounded cursor-pointer flex items-center gap-1 transition-all border-l border-[#30363d] ${
                          isGuideLineDimmed
                            ? "text-yellow-300 hover:text-yellow-100 bg-yellow-500/10"
                            : "text-[var(--subtle)] hover:text-white"
                        }`}
                        title={isGuideLineDimmed ? "暗転モード: ON (クリックでOFF / Dキー)" : "暗転モード: OFF (クリックでON / Dキー)"}
                      >
                        <Moon className={`w-3 h-3 ${isGuideLineDimmed ? "fill-yellow-400 text-yellow-400" : ""}`} />
                        <span className="portrait:hidden text-[11px]">{isGuideLineDimmed ? "暗転ON" : "暗転OFF"}</span>
                      </button>
                    )}

                    {/* 文字幅トグルボタン（4段階循環: 広 1/4 → 中 2/4 → 狭 3/4 → 最狭 4/4） */}
                    <button
                      type="button"
                      onClick={cycleContentWidth}
                      className="p-1 px-2 portrait:px-1.5 text-xs font-medium rounded cursor-pointer flex items-center gap-1.5 portrait:gap-1 transition-all text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] shrink-0 select-none"
                      title={`記事の文字幅を変更（クリックで 広 1/4 → 中 2/4 → 狭 3/4 → 最狭 4/4 を循環）\n現在の幅: ${CONTENT_WIDTH_CONFIG[contentWidthLevel].label} (${CONTENT_WIDTH_CONFIG[contentWidthLevel].fraction})`}
                    >
                      <FoldHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span className="portrait:hidden whitespace-nowrap">幅: {CONTENT_WIDTH_CONFIG[contentWidthLevel].label}</span>
                      <span className="hidden portrait:inline whitespace-nowrap">{CONTENT_WIDTH_CONFIG[contentWidthLevel].label}</span>
                      <span className="text-[10px] font-mono px-1 py-0.2 bg-[#0d1117] border border-[#30363d] rounded text-sky-300 font-bold whitespace-nowrap">
                        {CONTENT_WIDTH_CONFIG[contentWidthLevel].fraction}
                      </span>
                    </button>

                    {/* 記事フォントサイズ調整（基準サイズ ±10pt） */}
                    <div
                      className="flex items-center bg-[#0d1117] border border-[#30363d] rounded p-0.5 text-xs text-[var(--subtle)] shrink-0 select-none"
                      title={`記事フォントサイズ調整（基準サイズ比: -10pt 〜 +10pt）\n現在: ${articleFontDelta > 0 ? `+${articleFontDelta}` : articleFontDelta === 0 ? "±0" : articleFontDelta}pt\n[A-] 縮小 / [中央] リセット / [A+] 拡大`}
                    >
                      <Type className="w-3 h-3 text-emerald-400 mx-1 shrink-0 portrait:hidden" />
                      <button
                        type="button"
                        onClick={() => changeArticleFontSize(-1)}
                        disabled={articleFontDelta <= -10}
                        className="px-1.5 py-0.5 text-[11px] font-bold rounded cursor-pointer transition-colors hover:text-white hover:bg-[var(--border)] disabled:opacity-30 disabled:cursor-not-allowed"
                        title="フォントサイズを縮小 (-1pt, 最小 -10pt)"
                      >
                        A-
                      </button>
                      <button
                        type="button"
                        onClick={resetArticleFontSize}
                        className="px-1 py-0.5 text-[10px] font-mono font-bold text-emerald-400 hover:text-emerald-200 cursor-pointer transition-colors whitespace-nowrap min-w-[34px] text-center"
                        title="クリックで標準サイズ (±0pt) にリセット"
                      >
                        {articleFontDelta > 0 ? `+${articleFontDelta}` : articleFontDelta === 0 ? "±0" : `${articleFontDelta}`}pt
                      </button>
                      <button
                        type="button"
                        onClick={() => changeArticleFontSize(1)}
                        disabled={articleFontDelta >= 10}
                        className="px-1.5 py-0.5 text-[11px] font-bold rounded cursor-pointer transition-colors hover:text-white hover:bg-[var(--border)] disabled:opacity-30 disabled:cursor-not-allowed"
                        title="フォントサイズを拡大 (+1pt, 最大 +10pt)"
                      >
                        A+
                      </button>
                    </div>

                    {(activeNote.columnJ || activeNote.rawContent) && (activeNote.columnJ || activeNote.rawContent)!.trim() !== "" && (
                      <button
                        onClick={() => setShowSourceMemo(!showSourceMemo)}
                        className={`p-1 px-2 portrait:px-1.5 text-xs font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all ${
                          showSourceMemo 
                            ? "bg-blue-900/30 text-blue-300" 
                            : "text-[var(--subtle)] hover:text-white hover:bg-[var(--border)]"
                        }`}
                        title="元の記事本文の表示切り替え"
                      >
                        <FileText className={`w-3.5 h-3.5 shrink-0 ${showSourceMemo ? "text-blue-400" : "text-[var(--subtle)]"}`} />
                        <span className="portrait:hidden">記事全文</span>
                      </button>
                    )}
                  </div>

                  {/* 3. 編集・ツールグループ */}
                  <div className="flex items-center bg-[#1c2128] border border-[var(--border2)] rounded-md p-0.5 gap-0.5 shrink-0">
                    {activeNote && (
                      <button
                        onClick={() => toggleBookmark(activeNote.id)}
                        className={`p-1 px-2 portrait:px-1.5 text-xs font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all ${
                          bookmarkedIds.includes(activeNote.id)
                            ? "bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30"
                            : "text-[var(--subtle)] hover:text-white hover:bg-[var(--border)]"
                        }`}
                        title={bookmarkedIds.includes(activeNote.id) ? "しおりを外す" : "この記事にしおりを挟む"}
                      >
                        <span className="text-amber-400 text-sm shrink-0 select-none">🔖</span>
                        <span className="portrait:hidden">{bookmarkedIds.includes(activeNote.id) ? "しおり中" : "しおり"}</span>
                      </button>
                    )}

                    <button
                      onClick={copyNoteToClipboard}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="この記事の内容をクリップボードにコピー"
                    >
                      <Copy className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
                      <span className="portrait:hidden">コピー</span>
                    </button>

                    <button
                      onClick={handleAppendFromClipboard}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="クリップボードの内容をノート末尾に追記"
                    >
                      <Clipboard className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
                      <span className="portrait:hidden">末尾貼付</span>
                    </button>

                    <button
                      onClick={() => {
                        setCropModalInitialImage(null);
                        setIsImageCropModalOpen(true);
                      }}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="画像を選択またはペーストしてトリミング＆記事に挿入"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span className="portrait:hidden">画像挿入</span>
                    </button>

                    <button
                      onClick={() => {
                        setCropModalInitialImage(null);
                        setCropModalInitialAlt("");
                        setIsImageCropModalOpen(true);
                      }}
                      className="p-1 px-2 portrait:px-1.5 text-rose-300 hover:text-white hover:bg-rose-900/30 font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all border border-rose-500/30 bg-rose-500/10"
                      title="元記事PDFを開いて一部を図表・画像として切り抜き挿入（元のPDFは編集されません）"
                    >
                      <FileText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span className="portrait:hidden">PDF切り抜き</span>
                    </button>

                    <button
                      onClick={runVisualExtraction}
                      disabled={isExtractingStructure}
                      className={`p-1 px-2 portrait:px-1.5 text-xs font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all ${
                        isExtractingStructure ? 'opacity-50 cursor-not-allowed' : 'text-[var(--subtle)] hover:text-white hover:bg-[var(--border)]'
                      }`}
                      title="記事の図解（比較・時系列・因果）を抽出する"
                    >
                      {isExtractingStructure ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" /> : <Grid className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                      <span className="portrait:hidden">図解抽出</span>
                    </button>

                    <button
                      onClick={exportToPDF}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="A4サイズPDFとして出力"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
                      <span className="portrait:hidden">PDF</span>
                    </button>

                    <button
                      onClick={exportToHTML}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="装飾・図解付きの単一HTMLファイルとしてダウンロード"
                    >
                      <FileCode className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="portrait:hidden">HTML</span>
                    </button>

                    <button
                      onClick={exportNoteToJSON}
                      className="p-1 px-2 portrait:px-1.5 text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-1 portrait:gap-0 transition-all"
                      title="JSONファイルとしてダウンロード"
                    >
                      <FileJson className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="portrait:hidden">JSON</span>
                    </button>
                  </div>
                </div>

                {/* 右側: チャート・可視化グループ */}
                {!isFullScreen && (
                  <div className="flex items-center bg-[#1c2128] border border-[var(--border2)] rounded-md p-0.5 gap-0.5 shrink-0">
                    <span className="portrait:hidden text-[10px] text-[var(--muted)] px-1.5 font-medium select-none">チャート:</span>
                    <button
                      onClick={() => {
                        setGraphCenterNodeId(activeNote?.id || activeId || null);
                        setIsGraphOpen(true);
                      }}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="ナレッジグラフ表示（この記事を中心に表示）"
                    >
                      <span>🕸</span>
                      <span className="portrait:hidden">グラフ</span>
                    </button>

                    <button
                      onClick={() => setIsTimelineOpen(true)}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="時系列年表表示"
                    >
                      <span>📅</span>
                      <span className="portrait:hidden">年表</span>
                    </button>
                    
                    <button
                      onClick={() => setIsHeatmapOpen(true)}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="ヒートマップ表示"
                    >
                      <Grid className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="portrait:hidden hidden xl:inline">ヒートマップ</span>
                    </button>

                    <button
                      onClick={() => setIsCoOccurOpen(true)}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="キーワード共起ネットワーク表示"
                    >
                      <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="portrait:hidden hidden xl:inline">共起</span>
                    </button>

                    <button
                      onClick={() => setIsPairHeatmapOpen(true)}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="ペア時系列ヒートマップ表示（新興・急増トレンド検出）"
                    >
                      <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="portrait:hidden">ペア時系列</span>
                    </button>

                    <button
                      onClick={() => {
                        if (activeNote) {
                          setCausalFocusTitle(activeNote.title);
                        } else {
                          setCausalFocusTitle(null);
                        }
                        setCausalInitialTab("all-weeks");
                        setIsCausalModalOpen(true);
                      }}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title={activeNote ? `この記事（${activeNote.title}）に関連する因果リンク・因果差分を表示` : "因果リンクの週次差分表示（AI因果関係抽出）"}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="portrait:hidden">因果リンク</span>
                    </button>

                    {activeNote && (
                      <button
                        onClick={() => {
                          let allLinks: CausalLink[] = [];
                          try {
                            const saved = localStorage.getItem("cn_causal_links_cache");
                            if (saved) {
                              const parsed = JSON.parse(saved);
                              if (Array.isArray(parsed) && parsed.length > 0) allLinks = migrateLinks(parsed);
                            }
                          } catch {}
                          if (allLinks.length === 0) allLinks = DUMMY_CAUSAL_LINKS;

                          const normTitle = (activeNote.title || "").trim().toLowerCase();
                          let matchedLinks = allLinks.filter((l) => {
                            if (l.articleId && String(l.articleId) === String(activeNote.id)) return true;
                            const lt = (l.articleTitle || "").trim().toLowerCase();
                            if (!lt || !normTitle) return false;
                            return lt === normTitle || lt.includes(normTitle) || normTitle.includes(lt);
                          });

                          let isFallbackMatch = false;
                          if (matchedLinks.length === 0) {
                            const bodyText = `${activeNote.title || ""}\n${activeNote.keywords || ""}\n${activeNote.content || ""}`.toLowerCase();
                            matchedLinks = allLinks.filter(
                              (l) =>
                                (l.source && bodyText.includes(l.source.toLowerCase())) ||
                                (l.target && bodyText.includes(l.target.toLowerCase()))
                            );
                            isFallbackMatch = matchedLinks.length > 0;
                          }

                          const roleMap = new Map<string, { cause: boolean; effect: boolean }>();
                          matchedLinks.forEach((l) => {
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

                          const nodeChoices = Array.from(roleMap.entries()).map(([label, r]) => ({
                            label,
                            role: (r.cause && r.effect ? "両方" : r.cause ? "原因" : "結果") as "原因" | "結果" | "両方"
                          }));

                          setArticleCausalTraceModal({
                            note: activeNote,
                            allLinks,
                            matchedLinks,
                            isFallbackMatch,
                            nodeChoices
                          });
                        }}
                        className="p-1 px-1.5 text-xs text-emerald-300 hover:text-white hover:bg-emerald-900/40 font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                        title={`この記事（${activeNote.title}）の因果ノードを選択してネットワーク図へ移動`}
                      >
                        <Network className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="portrait:hidden">ノード追跡</span>
                      </button>
                    )}

                    <button
                      onClick={() => setIsStreamOpen(true)}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="推移ストリームグラフ表示"
                    >
                      <Waves className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="portrait:hidden hidden xl:inline">ストリーム</span>
                    </button>

                    <button
                      onClick={() => setIsBubbleOpen(true)}
                      className="p-1 px-1.5 text-xs text-[var(--subtle)] hover:text-white hover:bg-[var(--border)] font-medium rounded cursor-pointer flex items-center gap-0.5 portrait:gap-0 transition-all"
                      title="カテゴリバブルチャート表示"
                    >
                      <AreaChart className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="portrait:hidden hidden xl:inline">バブル</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* CONTENT SPLIT EDITOR PANE */}
            <div className="flex-1 flex overflow-hidden relative print:overflow-visible print:bg-white print:border-none print:m-0 print:p-0">
              <div className="flex-1 flex flex-col overflow-hidden relative print:overflow-visible print:bg-white print:border-none print:m-0 print:p-0">
                {showSourceMemo && (activeNote.columnJ || activeNote.rawContent) && (
                  <div className="mx-auto mt-6 md:mt-8 w-[99%] max-w-3xl p-4 bg-[#0d1117] border border-[#30363d] rounded-lg animate-in fade-in flex flex-col shrink-0 max-h-[58vh] print:hidden">
                    <div className="text-xs text-gray-400 font-semibold mb-3 flex flex-shrink-0 items-center justify-between border-b border-[#30363d] pb-2">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5 text-blue-400 font-medium">
                          <FileText className="w-4 h-4" />
                          <span>記事全文</span>
                        </div>
                        <div className="flex items-center gap-1 bg-[#161b22] p-0.5 rounded border border-[#30363d]">
                          <span className="text-gray-500 px-1">文字:</span>
                          <button 
                            onClick={() => setSourceMemoFontSize("text-base")} 
                            className={`px-2.5 py-1 rounded-sm transition-colors ${sourceMemoFontSize === "text-base" ? "bg-[#30363d] text-gray-200" : "text-gray-500 hover:text-gray-300"}`}
                            title="小サイズ"
                          >
                            小
                          </button>
                          <button 
                            onClick={() => setSourceMemoFontSize("text-lg")} 
                            className={`px-2.5 py-1 rounded-sm transition-colors ${sourceMemoFontSize === "text-lg" ? "bg-[#30363d] text-gray-200" : "text-gray-500 hover:text-gray-300"}`}
                            title="中サイズ"
                          >
                            中
                          </button>
                          <button 
                            onClick={() => setSourceMemoFontSize("text-xl")} 
                            className={`px-2.5 py-1 rounded-sm transition-colors ${sourceMemoFontSize === "text-xl" ? "bg-[#30363d] text-gray-200" : "text-gray-500 hover:text-gray-300"}`}
                            title="大サイズ"
                          >
                            大
                          </button>
                        </div>
                        <div className="flex items-center gap-1 bg-[#161b22] p-0.5 rounded border border-[#30363d]">
                          <span className="text-gray-500 px-1">行間:</span>
                          <button 
                            onClick={() => setSourceMemoLineHeight("1.2")} 
                            className={`px-2.5 py-1 rounded-sm transition-colors ${sourceMemoLineHeight === "1.2" ? "bg-[#30363d] text-gray-200" : "text-gray-500 hover:text-gray-300"}`}
                            title="狭い"
                          >
                            狭
                          </button>
                          <button 
                            onClick={() => setSourceMemoLineHeight("1.5")} 
                            className={`px-2.5 py-1 rounded-sm transition-colors ${sourceMemoLineHeight === "1.5" ? "bg-[#30363d] text-gray-200" : "text-gray-500 hover:text-gray-300"}`}
                            title="標準 (フォントサイズの半分)"
                          >
                            普
                          </button>
                          <button 
                            onClick={() => setSourceMemoLineHeight("2.0")} 
                            className={`px-2.5 py-1 rounded-sm transition-colors ${sourceMemoLineHeight === "2.0" ? "bg-[#30363d] text-gray-200" : "text-gray-500 hover:text-gray-300"}`}
                            title="広い"
                          >
                            広
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={async () => {
                            const fullTxt = activeNote.columnJ || activeNote.rawContent || "";
                            if (fullTxt) {
                              await copyToClipboard(fullTxt, "記事全文をコピーしました");
                            }
                          }}
                          className="p-1 px-2.5 bg-transparent border border-[#30363d] text-xs text-gray-400 hover:text-white hover:bg-[#30363d] font-medium rounded-md cursor-pointer flex items-center gap-1.5 transition-all"
                          title="全文をコピー"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>コピー</span>
                        </button>
                        <button onClick={() => setShowSourceMemo(false)} className="hover:text-gray-200 cursor-pointer p-1">✕</button>
                      </div>
                    </div>
                    <div 
                      className={`${sourceMemoFontSize} text-[var(--text)] whitespace-pre-wrap overflow-y-auto custom-scrollbar pr-2 flex-1 select-text`}
                      style={{ fontFamily: "var(--font-sans)", lineHeight: sourceMemoLineHeight }}
                    >
                      {activeNote.columnJ || activeNote.rawContent}
                    </div>
                  </div>
                )}

                {mode === "edit" ? (
                  <textarea
                    ref={editorRef}
                      id="editor"
                      style={{ fontSize: `calc(14px + ${articleFontDelta}pt)` }}
                      className={`flex-1 mx-auto ${CONTENT_WIDTH_CONFIG[contentWidthLevel].className} print:w-full print:max-w-none transition-[max-width,width] duration-200 p-6 md:p-8 bg-transparent text-[var(--text)] font-mono text-sm leading-relaxed overflow-y-auto outline-none border-0 resize-none select-text print:hidden break-words [overflow-wrap:anywhere]`}
                      placeholder="ここにメモを書きましょう。&#10;[[ノート名]] と書くと自動的につながり（リンク）になります。"
                      value={activeNote.content}
                    onChange={(e) => handleNoteContentChange(e.target.value)}
                    onBlur={(e) => {
                      lastEditorSelRef.current = { start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd };
                      handleEditorBlur();
                    }}
                    onSelect={(e) => {
                      lastEditorSelRef.current = { start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd };
                    }}
                    onKeyDown={handleEditorKeyDown}
                    onPaste={(e) => {
                      const items = e.clipboardData?.items;
                      if (items) {
                        for (let i = 0; i < items.length; i++) {
                          if (items[i].type.indexOf("image") !== -1) {
                            const blob = items[i].getAsFile();
                            if (blob) {
                              e.preventDefault();
                              const reader = new FileReader();
                              reader.onload = (event) => {
                                setCropModalInitialImage(event.target?.result as string);
                                setIsImageCropModalOpen(true);
                              };
                              reader.readAsDataURL(blob);
                              break;
                            }
                          }
                        }
                      }
                    }}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes("Files")) {
                        e.preventDefault();
                      }
                    }}
                    onDrop={(e) => {
                      const files = e.dataTransfer.files;
                      if (files && files.length > 0) {
                        const file = files[0];
                        if (file.type.startsWith("image/")) {
                          e.preventDefault();
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            setCropModalInitialImage(event.target?.result as string);
                            setIsImageCropModalOpen(true);
                          };
                          reader.readAsDataURL(file);
                        }
                      }
                    }}
                  />
                ) : (
                  <div 
                    ref={previewRef}
                    id="preview" 
                    onClick={handlePreviewClick}
                    onScroll={handlePreviewScroll}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes("Files")) {
                        e.preventDefault();
                      }
                    }}
                    onDrop={(e) => {
                      const files = e.dataTransfer.files;
                      if (files && files.length > 0) {
                        const file = files[0];
                        if (file.type.startsWith("image/")) {
                          e.preventDefault();
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            setCropModalInitialImage(event.target?.result as string);
                            setIsImageCropModalOpen(true);
                          };
                          reader.readAsDataURL(file);
                        }
                      }
                    }}
                    style={{ ['--article-font-delta' as any]: `${articleFontDelta}pt` }}
                    className={`relative flex-1 p-6 md:p-8 overflow-y-auto block md select-text print:p-0 print:m-0 print:overflow-visible ${
                      isGuideBarOpen ? "pb-28 cursor-pointer" : ""
                    }`}
                  >
                    {/* 画面上の「目で見て1行」を正確に追従する読書ガイドバー */}
                    {isGuideBarOpen && visualLines[guideLineIndex] && (
                      <div
                        id="visual-reading-guide-line"
                        className="pointer-events-none absolute transition-all duration-150 ease-out z-20 rounded"
                        style={{
                          top: `${visualLines[guideLineIndex].top - 3}px`,
                          left: `${Math.max(12, visualLines[guideLineIndex].left - 8)}px`,
                          width: `${Math.max(visualLines[guideLineIndex].width + 16, 120)}px`,
                          height: `${visualLines[guideLineIndex].height + 6}px`,
                          backgroundColor: "rgba(250, 204, 21, 0.22)",
                          borderLeft: "4px solid #facc15",
                          borderBottom: "2px solid rgba(250, 204, 21, 0.6)",
                          boxShadow: "0 0 14px rgba(250, 204, 21, 0.25)",
                        }}
                      />
                    )}

                    {/* 🌙 暗転モード: 必要なE列の現在行文字以外の上下テキストを暗転 */}
                    {isGuideBarOpen && isGuideLineDimmed && visualLines[guideLineIndex] && (
                      <>
                        {/* 現在行の上部を暗転 */}
                        <div
                          id="visual-reading-guide-dim-top"
                          className="pointer-events-none absolute left-0 right-0 top-0 z-10 transition-all duration-150 ease-out"
                          style={{
                            height: `${Math.max(0, visualLines[guideLineIndex].top - 3)}px`,
                            backgroundColor: "rgba(10, 14, 20, 0.85)",
                          }}
                        />
                        {/* 現在行の下部を暗転 */}
                        <div
                          id="visual-reading-guide-dim-bottom"
                          className="pointer-events-none absolute left-0 right-0 z-10 transition-all duration-150 ease-out"
                          style={{
                            top: `${visualLines[guideLineIndex].top + visualLines[guideLineIndex].height + 3}px`,
                            bottom: 0,
                            minHeight: "100%",
                            backgroundColor: "rgba(10, 14, 20, 0.85)",
                          }}
                        />
                      </>
                    )}

                    {/* E列 記事本文コンテナ（4段階の文字幅切り替え） */}
                    <div className={`mx-auto ${CONTENT_WIDTH_CONFIG[contentWidthLevel].className} print:w-full print:max-w-none transition-[max-width,width] duration-200 break-words [overflow-wrap:anywhere]`}>
                      <h1 className="hidden print:block text-3xl font-bold mb-6 text-black border-b pb-2">{activeNote.title || "Untitled Note"}</h1>
                      {renderMarkdownToElements(activeNote.content)}
                    </div>
                  </div>
                )}

                {/* Floating Autocomplete popup snippet */}
                {suggest.show && (
                  <div
                    className="absolute bg-[#161b22] border border-[#30363d] rounded-md z-[1000] shadow-[0_4px_12px_rgba(0,0,0,0.5)] min-w-[200px] overflow-hidden"
                    style={{ top: suggest.top, left: suggest.left }}
                  >
                    {suggest.items.length === 0 ? (
                      <div
                        className={`p-2 px-3 text-xs text-[var(--subtle)] flex items-center gap-2 cursor-pointer transition-colors hover:bg-[#1f2d3d]`}
                        onClick={() => applyWikiLinkSuggestion(-1)}
                      >
                        <Plus className="w-3 h-3 text-[var(--blue)]" />
                        <span>新規作成: [[{suggest.query}]]</span>
                      </div>
                    ) : (
                      suggest.items.map((it, idx) => (
                        <div
                          key={it}
                          className={`p-2 px-3 text-xs text-[var(--text)] flex items-center gap-2 cursor-pointer transition-colors ${
                            idx === suggest.index ? "bg-[#1f2d3d] text-white font-semibold" : "hover:bg-[#1c2128]"
                          }`}
                          onClick={() => applyWikiLinkSuggestion(idx)}
                        >
                          <BookOpen className="w-3 h-3 text-[var(--muted)]" />
                          <span>{it}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* BACKLINKS RIGHT SIDE PANEL */}
              <div className={`w-[210px] min-w-[210px] border-l border-[var(--border)] bg-[var(--surface)] p-4 overflow-y-auto print:hidden transition-all duration-300 ${
                isFullScreen ? "hidden" : "hidden md:block"
              } ${isGuideBarOpen && isGuideLineDimmed ? "opacity-20 pointer-events-none" : ""}`}>
                {/* Backlinks */}
                {(() => {
                  const bls = getBacklinks(activeNote.title);
                  return (
                    <div className="mb-6 select-none">
                      <div className="text-[10px] font-bold tracking-wider text-[var(--muted)] uppercase mb-3">
                        バックリンク ({bls.length})
                      </div>
                      {bls.length === 0 ? (
                        <div className="text-[11px] text-[var(--muted)] opacity-50 italic py-1 text-center">リンクなし</div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {bls.map(b => (
                            <div
                              key={b.id}
                              onClick={() => {
                                setActiveId(b.id);
                                setMode("preview");
                                setAiPanelOpen(false);
                              }}
                              className="p-1 px-2 border border-transparent rounded bg-[var(--bg)] hover:bg-[#1c2128] hover:border-[var(--border)] cursor-pointer transition-all min-w-0"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <div className="text-[11px] font-semibold text-[var(--blue)] truncate flex-1">
                                  ◈ {b.title}
                                </div>
                                {getNoteDisplayDate(b) && (
                                  <span className="text-[9px] text-[var(--muted)] font-mono shrink-0">
                                    {getNoteDisplayDate(b)}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-[var(--muted)] line-clamp-2 mt-0.5 leading-normal">
                                {b.content.replace(/#\s.+/, "").substring(0, 50)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Outlinks */}
                {(() => {
                  const ols = getOutlinks(activeNote.content);
                  return (
                    <div className="select-none">
                      <div className="text-[10px] font-bold tracking-wider text-[var(--muted)] uppercase mb-3">
                        登録リンク先 ({ols.length})
                      </div>
                      {ols.length === 0 ? (
                        <div className="text-[11px] text-[var(--muted)] opacity-50 italic py-1 text-center">空っぽ</div>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          {ols.map(l => {
                            const foundObj = notes.find(n => n.title.toLowerCase() === l.toLowerCase());
                            const isEmptyNote = foundObj ? (!foundObj.content || foundObj.content.trim().length <= foundObj.title.length + 5) : false;

                            return (
                              <div
                                key={l}
                                onClick={() => handleWikiLinkClick(l)}
                                className={`p-1.5 rounded text-[11px] text-[var(--blue)] hover:bg-[#1c2128] hover:text-white cursor-pointer transition-colors flex items-center justify-between gap-1.5 ${
                                  isEmptyNote ? "opacity-60 italic" : ""
                                }`}
                              >
                                <span className="truncate flex-1">→ {l}</span>
                                {foundObj && getNoteDisplayDate(foundObj) && (
                                  <span className="text-[9px] text-[var(--muted)] font-mono shrink-0">
                                    {getNoteDisplayDate(foundObj)}
                                  </span>
                                )}
                                {!foundObj && <span className="text-[9px] text-[var(--orange)] border border-[var(--orange)]/30 px-1 rounded-sm flex-shrink-0 font-bold scale-90">新規</span>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* AI DRAWER BOTTOM PANE */}
            <div
              className={`print:hidden border-t border-[var(--border)] bg-[#0d1117] transition-all duration-300 overflow-hidden relative ${
                aiPanelOpen ? "max-h-[380px] overflow-y-auto border-t-[3px] border-t-[var(--purple)]/35 shadow-2xl" : "max-h-0"
              }`}
            >
              <div className="p-4 px-6 relative">
                {/* Dismiss Drawer button */}
                <button
                  className="absolute right-5 top-4 border-0 bg-transparent text-xl font-normal text-[var(--muted)] hover:text-white cursor-pointer"
                  onClick={() => setAiPanelOpen(false)}
                >
                  ✕
                </button>

                {aiIsLoading ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-3">
                    <RefreshCw className="w-8 h-8 text-[var(--purple)] animate-spin" />
                    <span className="text-xs text-[var(--subtle)] font-medium animate-pulse">LMMモデルで内容を深く分析中...</span>
                  </div>
                ) : aiResults ? (
                  <div className="flex flex-col gap-4 text-xs">
                    {/* Summary */}
                    {aiResults.summary && (
                      <div>
                        <div className="text-[10px] font-bold text-[var(--purple)] tracking-wider uppercase mb-2">✦ AI要約</div>
                        <div className="p-3 bg-[var(--surface)] border border-[var(--border)] rounded-md text-[var(--subtle)] leading-relaxed md">
                          {renderMarkdownToElements(aiResults.summary)}
                        </div>
                        <button
                          className="mt-2 text-[11px] text-[var(--blue)] border border-[#58a6ff33] rounded p-1.5 px-3 hover:bg-[#58a6ff1a] cursor-pointer font-semibold transition-all flex items-center gap-1"
                          onClick={insertAiSummaryQuote}
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[var(--blue)]" /> この要約の引用を、ノート先頭に挿入
                        </button>
                      </div>
                    )}

                    {/* Extracted Keywords */}
                    {(() => {
                      const allKws = [...new Set([
                        ...(aiResults.keywords || []),
                        ...(aiResults.new_keywords || [])
                      ])];

                      if (allKws.length === 0) return null;
                      return (
                        <div className="mt-1">
                          <div className="text-[10px] font-bold text-[var(--purple)] tracking-wider uppercase mb-2">
                            ✦ 抽出キーワード <span className="text-[9px] text-[var(--muted)] font-normal tracking-wide lowercase italic border-0">（クリックで挿入）</span>
                          </div>
                          <div className="flex flex-wrap gap-2.5">
                            {allKws.map(kw => {
                              const exists = notes.some(n => n.title.toLowerCase() === kw.toLowerCase());
                              const linked = activeNote.content.includes(`[[${kw}]]`);

                              return (
                                <button
                                  key={kw}
                                  className={`p-1 px-3 border rounded-full text-[11px] cursor-pointer transition-all ${
                                    linked ? "opacity-45 line-through border-[var(--border)] bg-[#1c2128]" :
                                    exists ? "text-[var(--blue)] border-[var(--blue)]/40 hover:bg-[#58a6ff15]" :
                                    "text-[var(--orange)] border-[var(--orange)]/40 hover:bg-[#f0883e15]"
                                  }`}
                                  onClick={() => !linked && insertSingleKeyword(kw)}
                                  disabled={linked}
                                >
                                  [[{kw}]] {exists ? "◈" : "New"}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            className="mt-3.5 text-[11.5px] text-purple-300 border border-[var(--purple)]/30 bg-[#a371f710] rounded p-2 px-4 hover:bg-[#a371f720] cursor-pointer font-bold transition-all w-full flex items-center justify-center gap-1.5"
                            onClick={insertAllKeywordsChain}
                          >
                            <Plus className="w-3.5 h-3.5" /> 全てのキーワードをまとめて挿入 (一括Wikiタグ化)
                          </button>
                        </div>
                      );
                    })()}

                    {/* Related links */}
                    {aiResults.related_notes && aiResults.related_notes.length > 0 && (
                      <div className="mt-1">
                        <div className="text-[10px] font-bold text-[var(--purple)] tracking-wider uppercase mb-2">✦ 関連する既存ノート</div>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                          {aiResults.related_notes.map((t: string) => {
                            const existsObj = notes.find(n => n.title.toLowerCase() === t.toLowerCase());
                            return (
                              <button
                                key={t}
                                className="text-left p-1.5 border border-[var(--border)] hover:border-[var(--border2)] rounded bg-[var(--surface)] text-[var(--blue)] hover:text-white text-[11px] transition-colors truncate flex items-center gap-1.5"
                                onClick={() => {
                                  if (existsObj) {
                                    setActiveId(existsObj.id);
                                    setAiPanelOpen(false);
                                  }
                                }}
                                disabled={!existsObj}
                              >
                                <span>{existsObj ? "◈" : "◇"}</span>
                                <span className="truncate flex-1">{t}</span>
                              </button>
                            );
                          })}
                        </div>
                        <button
                          className="mt-3 text-[11px] text-[var(--blue)] border border-[#58a6ff33] rounded p-1.5 px-3 hover:bg-[#58a6ff1a] cursor-pointer font-semibold transition-all flex items-center gap-1"
                          onClick={insertRelatedNotesLinks}
                        >
                          <Plus className="w-3.5 h-3.5" /> 関連ノートへのリンクを本文末尾に追記
                        </button>
                      </div>
                    )}

                    {aiResults.visual_structure && (
                      <div className="mt-4 pt-4 border-t border-[var(--border2)]">
                        <div className="text-[10px] font-bold text-[var(--purple)] tracking-wider uppercase mb-2">✦ 抽出された図解 (Mermaid)</div>
                        <pre className="text-[10px] text-[var(--subtle)] whitespace-pre-wrap font-mono p-2 bg-[#0d1117] rounded border border-[var(--border2)] max-h-32 overflow-y-auto mb-2">
                          {formatVisualStructure(aiResults.visual_structure)}
                        </pre>
                        <button
                          className="text-[11px] text-[var(--blue)] border border-[#58a6ff33] rounded p-1.5 px-3 hover:bg-[#58a6ff1a] cursor-pointer font-semibold transition-all flex items-center gap-1"
                          onClick={() => {
                            const active = getActiveNote();
                            if (active) {
                              const formatted = formatVisualStructure(aiResults.visual_structure);
                              const nextContent = active.content + "\n\n" + formatted;
                              const updated: Note = {
                                ...active,
                                content: nextContent,
                                summary: nextContent,
                                updatedAt: Date.now()
                              };
                              let newList: Note[] = [];
                              setNotes(prev => {
                                newList = prev.map(n => n.id === active.id ? updated : n);
                                notesRef.current = newList;
                                triggerLocalSave(newList, active.id);
                                return newList;
                              });
                              scheduleDelayedSave(updated);
                              toast("図解（Mermaid）を本文末尾に追記し、保存予約しました ✦");
                            }
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" /> 本文末尾に図解を追記
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-center text-xs text-[var(--muted)] py-6 italic border-0">分析結果なし</p>
                )}
              </div>
            </div>

            {/* METRICS METADATA BAR FOOTERS */}
            <div className="py-1.5 px-3 md:px-6 border-t border-[var(--border)] text-[10px] md:text-[11px] text-[var(--muted)] flex items-center justify-between gap-3 select-none flex-wrap">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="flex items-center gap-1 font-medium text-gray-300">
                  <Calendar className="w-3 h-3 text-[var(--blue)] shrink-0" />
                  <span>発行日:</span>
                  <span className="text-white font-mono bg-[#1c2128] border border-[#30363d] px-1.5 py-0.5 rounded">
                    {activeNote.dateStr?.trim() || "未設定"}
                  </span>
                </span>
                <span className="hidden sm:inline">
                  更新日: {new Date(activeNote.updatedAt).toLocaleDateString("ja-JP")}
                </span>
                {activeNote.sourceUrl && (
                  <div className="flex items-center gap-1.5 print:hidden">
                    <a
                      href={activeNote.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--blue)] bg-blue-900/30 border border-blue-500/30 px-1.5 py-0.5 rounded flex items-center gap-1 hover:bg-blue-900/50 transition-colors"
                      title="元記事URLを開く"
                    >
                      🔗 元記事
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setCropModalInitialImage(null);
                        setCropModalInitialAlt("");
                        setIsImageCropModalOpen(true);
                      }}
                      className="text-rose-300 bg-rose-950/40 border border-rose-500/30 px-1.5 py-0.5 rounded flex items-center gap-1 hover:bg-rose-900/50 transition-colors cursor-pointer text-[10px] md:text-[11px] font-medium"
                      title="元記事のPDFまたはWeb記事を開いて図表を切り抜き挿入（元PDFは編集されません）"
                    >
                      <FileText className="w-3 h-3 text-rose-400" />
                      <span>PDF切り抜き</span>
                    </button>
                  </div>
                )}
                {activeNote.content && /!\[[^\]]*\]\((?:data:image|https?:)[^\)]+\)/.test(activeNote.content) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("preview");
                      setTimeout(() => {
                        const previewEl = document.getElementById("preview");
                        const firstImg = previewEl?.querySelector("img");
                        if (firstImg) {
                          firstImg.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          firstImg.classList.add("ring-4", "ring-rose-500", "ring-offset-2");
                          setTimeout(() => {
                            firstImg.classList.remove("ring-4", "ring-rose-500", "ring-offset-2");
                          }, 2500);
                        }
                      }, 120);
                    }}
                    className="print:hidden text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 px-1.5 py-0.5 rounded flex items-center gap-1 hover:bg-emerald-900/50 transition-colors cursor-pointer text-[10px] md:text-[11px] font-medium"
                    title="ノート内の切り抜き画像へジャンプしてプレビュー表示"
                  >
                    <ImageIcon className="w-3 h-3 text-emerald-400" />
                    <span>画像へジャンプ</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3 ml-auto">
                <span>{activeNote.content.length.toLocaleString()} 文字</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-[#0d1117] text-white">
            {/* TITLE SECTION WITH RE-SYNC & NEW NOTE */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => setSidebarOpen(true)}
                  className="md:hidden p-1.5 border border-[#30363d] bg-[#161b22] rounded-lg hover:bg-[#30363d] cursor-pointer text-white flex items-center justify-center shrink-0"
                  title="メニューを開く"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-xl md:text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-blue-500/10 text-[var(--blue)] border border-[#58a6ff33] hidden sm:inline-block">◈</span>
                    Connected Notes Analytics Dashboard
                  </h1>
                  <p className="text-xs text-[var(--muted)] mt-1">
                    Bento Layout | WikiLinks & Co-occurrence Network Live Analysis
                  </p>
                </div>
              </div>
              
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleCreateNote()}
                  className="p-2 px-4 bg-[#58a6ff15] hover:bg-[#58a6ff28] border border-[#58a6ff44] text-[var(--blue)] text-xs font-semibold rounded-lg cursor-pointer transition-all flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> 新規ノート作成
                </button>
                <button
                  onClick={() => setIsExternalPasteOpen(true)}
                  className="p-2 px-3 border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs rounded-lg hover:bg-emerald-500/20 cursor-pointer flex items-center gap-1.5 font-semibold transition"
                  title="外部AI（ChatGPT等）で出力されたJSON配列を貼り付けて一括反映"
                >
                  <Clipboard className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">結果の適用 (JSON)</span>
                </button>
                <button
                  onClick={() => setIsImportOpen(true)}
                  className="p-2 border border-[#30363d] bg-[#161b22] text-xs rounded-lg hover:bg-[#30363d] cursor-pointer text-white"
                  title="外部取り込み"
                >
                  📥
                </button>
                <button
                  onClick={() => setIsQuestionModalOpen(true)}
                  className="p-2 border border-indigo-500/40 bg-indigo-500/10 text-indigo-300 text-xs rounded-lg hover:bg-indigo-500/20 cursor-pointer flex items-center gap-1 font-semibold transition"
                  title="学習問題生成・クイズ復習"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">問題生成・復習</span>
                </button>
                <button
                  onClick={() => {
                    const next = themeMode === "novel" ? "dark" : "novel";
                    setThemeMode(next);
                    toast(next === "novel" ? "📖 小説風ペーパーモードに切り替えました ✦" : "🌙 ダークモードに切り替えました ✦");
                  }}
                  className={`p-2 px-3 border text-xs font-semibold rounded-lg cursor-pointer transition-all flex items-center gap-1.5 shadow-sm active:scale-95 ${
                    themeMode === "novel"
                      ? "bg-amber-100/80 border-amber-300 text-amber-900 hover:bg-amber-200/80"
                      : "bg-[#21262d] border-[#30363d] text-gray-200 hover:bg-[#30363d] hover:text-white"
                  }`}
                  title={themeMode === "novel" ? "ダークモードへ切り替え" : "小説風ペーパーモードへ切り替え"}
                >
                  <span className="text-sm">{themeMode === "novel" ? "🌙" : "📖"}</span>
                  <span className="font-bold">{themeMode === "novel" ? "ダーク表示へ" : "小説風表示へ"}</span>
                </button>
                <button
                  onClick={() => setIsSettingsOpen(true)}
                  className="p-2 border border-[#30363d] bg-[#161b22] text-[var(--subtle)] text-xs rounded-lg hover:bg-[#30363d] hover:text-white cursor-pointer"
                  title="AI / 全体設定"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* BENTO GRID */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              
              {/* CARD 1: WikiLink Analysis stats (col-span-4) */}
              <div className="md:col-span-4 group hover:border-[#58a6ff44] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 flex flex-col justify-between min-h-[180px]">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--blue)] tracking-wider uppercase">Overview</span>
                    <h2 className="text-lg font-bold text-white mt-1">WikiLink 分析統計</h2>
                  </div>
                  <span className="text-lg opacity-40 group-hover:opacity-100 group-hover:scale-110 transition-all">📈</span>
                </div>
                
                {dashboardStats && (
                  <div className="grid grid-cols-2 gap-4 my-4">
                    <div>
                      <div className="text-[10px] text-[var(--muted)]">総ノート数</div>
                      <div className="text-xl font-bold text-white">{dashboardStats.totalDashboardNotesCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--muted)] font-mono">総WikiLink数</div>
                      <div className="text-xl font-bold text-[var(--blue)]">{dashboardStats.totalDashboardWikiLinksCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--muted)]" title="どことも紐づいていない（実在ノートがない）WikiLink">ユニークキーワード数</div>
                      <div className="text-xl font-bold text-[var(--purple)]">{dashboardStats.dashboardUniqueKeywordsCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--muted)]">分類カテゴリ数</div>
                      <div className="text-xl font-bold text-[var(--green)]">{dashboardStats.totalDashboardFoldersCount}</div>
                    </div>
                  </div>
                )}

                <div className="text-[10px] text-[var(--muted)] border-t border-[#30363d] pt-2">
                  ※ キーワードとは、どことも紐づいていない（まだノートが存在しない）[[WikiLink]] のことです
                </div>
              </div>

              {/* CARD 2: Date filter context (col-span-4) */}
              <div className="md:col-span-4 group hover:border-[#a371f744] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 flex flex-col justify-between min-h-[220px]">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--purple)] tracking-wider uppercase">Filter & Sort</span>
                    <h2 className="text-lg font-bold text-white mt-1">対象期間・最適化</h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {filterStartDate || filterEndDate ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-900/40 border border-purple-500/40 text-purple-300 font-semibold">
                        指定中
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#21262d] border border-[#30363d] text-gray-400">
                        全期間
                      </span>
                    )}
                    <span className="text-lg opacity-40 group-hover:opacity-100 group-hover:scale-110 transition-all">📅</span>
                  </div>
                </div>
                
                {/* Direct Date Input Fields & Sort */}
                <div className="my-2.5 space-y-2 flex-1 flex flex-col justify-center">
                  <div className="flex items-center justify-between text-xs bg-[#0d1117] p-1.5 px-2.5 rounded-lg border border-[#30363d] focus-within:border-[var(--purple)] transition-all">
                    <span className="text-[var(--muted)] text-[11px] shrink-0 w-14">開始日:</span>
                    <input
                      type="date"
                      value={filterStartDate}
                      onChange={(e) => handleCommonDateFilterChange(e.target.value, filterEndDate)}
                      className="w-full bg-transparent text-xs text-white font-mono outline-none cursor-pointer text-right [color-scheme:dark]"
                    />
                    {filterStartDate && (
                      <button
                        onClick={() => handleCommonDateFilterChange("", filterEndDate)}
                        className="ml-2 text-gray-500 hover:text-white text-xs cursor-pointer"
                        title="開始日をクリア"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs bg-[#0d1117] p-1.5 px-2.5 rounded-lg border border-[#30363d] focus-within:border-[var(--purple)] transition-all">
                    <span className="text-[var(--muted)] text-[11px] shrink-0 w-14">終了日:</span>
                    <input
                      type="date"
                      value={filterEndDate}
                      onChange={(e) => handleCommonDateFilterChange(filterStartDate, e.target.value)}
                      className="w-full bg-transparent text-xs text-white font-mono outline-none cursor-pointer text-right [color-scheme:dark]"
                    />
                    {filterEndDate && (
                      <button
                        onClick={() => handleCommonDateFilterChange(filterStartDate, "")}
                        className="ml-2 text-gray-500 hover:text-white text-xs cursor-pointer"
                        title="終了日をクリア"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Sort Mode Dropdown */}
                  <div className="flex items-center justify-between text-xs bg-[#0d1117] p-1.5 px-2.5 rounded-lg border border-[#30363d] focus-within:border-[var(--purple)] transition-all">
                    <span className="text-[var(--muted)] text-[11px] shrink-0 flex items-center gap-1">
                      <ArrowUpDown className="w-3 h-3 text-purple-400" />
                      <span>並び順:</span>
                    </span>
                    <select
                      value={noteSortMode}
                      onChange={(e) => handleSortChange(e.target.value as any)}
                      className="bg-transparent text-xs text-gray-200 outline-none cursor-pointer text-right [color-scheme:dark]"
                      title="西暦・月・日単位でソート（同一日のノートは五十音順）"
                    >
                      <option value="date-desc" className="bg-[#161b22] text-white">📅 日付 (年月日・新しい順)</option>
                      <option value="date-asc" className="bg-[#161b22] text-white">📅 日付 (年月日・古い順)</option>
                      <option value="updated-desc" className="bg-[#161b22] text-white">🕒 最終更新 (新しい順)</option>
                      <option value="title-asc" className="bg-[#161b22] text-white">🔤 タイトル五十音順</option>
                    </select>
                  </div>
                </div>
                
                {/* Preset period buttons */}
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {filterStartDate && (
                    <button
                      onClick={() => {
                        handleCommonDateFilterChange(filterStartDate, filterStartDate);
                        toast(`期間を「${filterStartDate}（1日のみ）」に設定しました`);
                      }}
                      className="flex-1 text-center py-1.5 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-[11px] font-semibold rounded-lg text-purple-200 transition-colors cursor-pointer whitespace-nowrap"
                      title="開始日と同じ日付を終了日に設定して単日抽出"
                    >
                      同日(単日)
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const today = new Date();
                      const yyyy = today.getFullYear();
                      const mm = String(today.getMonth() + 1).padStart(2, "0");
                      const dd = String(today.getDate()).padStart(2, "0");
                      const todayStr = `${yyyy}-${mm}-${dd}`;
                      handleCommonDateFilterChange(todayStr, todayStr);
                      toast("期間を「今日」に設定しました");
                    }}
                    className="flex-1 text-center py-1.5 bg-transparent hover:bg-[var(--border)] border border-[#30363d] text-[11px] font-semibold rounded-lg text-[var(--subtle)] hover:text-white transition-colors cursor-pointer"
                    title="今日だけをフィルタ表示"
                  >
                    今日
                  </button>
                  <button
                    onClick={() => {
                      const today = new Date();
                      const lastWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
                      const yyyy1 = lastWeek.getFullYear();
                      const mm1 = String(lastWeek.getMonth() + 1).padStart(2, "0");
                      const dd1 = String(lastWeek.getDate()).padStart(2, "0");
                      const yyyy2 = today.getFullYear();
                      const mm2 = String(today.getMonth() + 1).padStart(2, "0");
                      const dd2 = String(today.getDate()).padStart(2, "0");
                      handleCommonDateFilterChange(`${yyyy1}-${mm1}-${dd1}`, `${yyyy2}-${mm2}-${dd2}`);
                      toast("期間を「過去1週間」に設定しました");
                    }}
                    className="flex-1 text-center py-1.5 bg-transparent hover:bg-[var(--border)] border border-[#30363d] text-[11px] font-semibold rounded-lg text-[var(--subtle)] hover:text-white transition-colors cursor-pointer"
                    title="今日までの1週間をフィルタ表示"
                  >
                    過去7日
                  </button>
                  <button
                    onClick={() => {
                      const today = new Date();
                      const pastMonth = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
                      const yyyy1 = pastMonth.getFullYear();
                      const mm1 = String(pastMonth.getMonth() + 1).padStart(2, "0");
                      const dd1 = String(pastMonth.getDate()).padStart(2, "0");
                      const yyyy2 = today.getFullYear();
                      const mm2 = String(today.getMonth() + 1).padStart(2, "0");
                      const dd2 = String(today.getDate()).padStart(2, "0");
                      handleCommonDateFilterChange(`${yyyy1}-${mm1}-${dd1}`, `${yyyy2}-${mm2}-${dd2}`);
                      toast("期間を「過去30日」に設定しました");
                    }}
                    className="flex-1 text-center py-1.5 bg-transparent hover:bg-[var(--border)] border border-[#30363d] text-[11px] font-semibold rounded-lg text-[var(--subtle)] hover:text-white transition-colors cursor-pointer"
                    title="今日までの30日間をフィルタ表示"
                  >
                    過去30日
                  </button>
                  <button
                    onClick={() => {
                      handleCommonDateFilterChange("", "");
                      toast("期間フィルタを解除しました（全期間表示）");
                    }}
                    className="flex-1 text-center py-1.5 bg-transparent hover:bg-[var(--border)] border border-[#30363d] text-[11px] font-semibold rounded-lg text-[var(--subtle)] hover:text-white transition-colors cursor-pointer"
                    title="期間フィルタを解除して全期間を表示"
                  >
                    リセット
                  </button>
                </div>

                {/* Column reference explanatory notice */}
                <div className="text-[10px] text-[var(--muted)] border-t border-[#30363d] pt-2 mt-2 leading-relaxed">
                  <div className="flex items-center justify-between">
                    <span>
                      ※ 参照列: <strong className="text-purple-300 font-semibold">K列（発行日・記事日付）</strong>
                      <span className="text-[9px] text-gray-500 ml-1">（空欄時はF列登録日）</span>
                    </span>
                    <button
                      onClick={() => setIsSettingsOpen(true)}
                      className="text-[10px] text-[var(--blue)] hover:underline cursor-pointer shrink-0 ml-1"
                    >
                      詳細 ⚙
                    </button>
                  </div>
                  <div className="text-[9.5px] text-gray-400 mt-1">
                    💡 西暦・月・日（YYYY-MM-DD）で厳密にソート・抽出します。例えば2026年8月24日の記事のみを抽出したい場合は、開始日と終了日の両方に「2026-08-24」を設定してください（時刻に左右されずにその日の記事だけが選択されます）。
                  </div>
                </div>
              </div>

              {/* CARD 3: AI Quick Auto Organize category (col-span-4) */}
              <div className="md:col-span-4 group hover:border-[#f0883e44] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 flex flex-col justify-between min-h-[180px]">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--orange)] tracking-wider uppercase">Auto Category</span>
                    <h2 className="text-lg font-bold text-white mt-1">AI フォルダ自動整理</h2>
                  </div>
                  <span className="text-lg opacity-40 group-hover:opacity-100 group-hover:scale-110 transition-all">✨</span>
                </div>
                
                <div className="my-3 text-xs text-[var(--muted)] leading-relaxed">
                  未分類のノート（「未分類」フォルダにあるもの）をAIで分析し、自律的にフォルダ（タグ）にバッチ分類します。
                </div>

                <button
                  onClick={autoOrganizeWithAIPipeline}
                  className="w-full text-center py-2 bg-[#a371f715] hover:bg-[#a371f728] border border-[#a371f744] text-[var(--purple)] text-xs font-bold rounded-lg cursor-pointer transition-colors"
                >
                  ✦ AI 自動整理パイプライン実行
                </button>
              </div>

              {/* CARDS: Causal Links, Learning/Review, Deep Dive (col-span-4 x 3) */}
              <DashboardIntelligenceCards
                notes={notes}
                deepDivePriorityMap={deepDivePriorityMap}
                refreshToken={`${isCausalModalOpen}-${isQuestionModalOpen}-${isDeepDiveModalOpen}-${dashboardCausalMapLinks !== null}`}
                onOpenCausalDiff={(focusTitle, initialTab) => {
                  setCausalFocusTitle(focusTitle || null);
                  setCausalInitialTab(initialTab || "all-weeks");
                  setIsCausalModalOpen(true);
                }}
                onOpenCausalMap={(links) => setDashboardCausalMapLinks(links)}
                onOpenLearningModal={() => setIsQuestionModalOpen(true)}
                onOpenDeepDiveForNote={(noteId) => {
                  setActiveId(noteId);
                  setMode("preview");
                  setIsDeepDiveModalOpen(true);
                }}
                onFilterSidebarByDeepDive={(priority) => {
                  setDeepDiveFilter(priority);
                  setSidebarOpen(true);
                  toast(`深掘り優先度「${priority.toUpperCase()}」でサイドバーを絞り込みました`);
                }}
              />

              {/* CARD 4: Network preview (col-span-8) */}
              <div
                onClick={() => {
                  setGraphCenterNodeId(null);
                  setIsGraphOpen(true);
                }}
                className="md:col-span-8 group hover:border-[#58a6ff55] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 cursor-pointer flex flex-col justify-between min-h-[300px]"
              >
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--blue)] tracking-wider uppercase">Live Network</span>
                    <h2 className="text-lg font-bold text-white mt-0.5">WikiLink 共起・ナレッジ ネットワーク</h2>
                  </div>
                  <span className="text-xs text-[var(--muted)] font-mono flex items-center gap-1">
                    クリックしてフル表示 <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>
                
                {/* Mini live interactive network representation inside SVG */}
                <div className="flex-1 bg-[#0d1117] rounded-lg border border-[#30363d] overflow-hidden relative flex items-center justify-center p-4">
                  {(() => {
                    const coData = dashboardCoOccurData;
                    const topNodes = coData ? coData.nodes : [];
                    
                    if (!coData || topNodes.length === 0) {
                      return (
                        <div className="text-xs text-[var(--muted)] italic text-center p-4">
                          ノートに [[WikiLink]] を書くと、自動で共起ネットワークがここに描画されます。
                        </div>
                      );
                    }

                    // Static coordinates for up to 6 nodes
                    const coord = [
                      { x: 150, y: 80 },
                      { x: 300, y: 70 },
                      { x: 100, y: 150 },
                      { x: 250, y: 180 },
                      { x: 380, y: 140 },
                      { x: 210, y: 120 }
                    ];

                    return (
                      <svg viewBox="0 0 500 240" className="w-full h-full">
                        {/* Lines */}
                        {coData.edges.slice(0, 8).map((edge, idx) => {
                          const sLabel = typeof edge.source === 'string' ? edge.source : (edge.source as any).id;
                          const tLabel = typeof edge.target === 'string' ? edge.target : (edge.target as any).id;
                          const sIdx = topNodes.findIndex(n => n.id === sLabel);
                          const tIdx = topNodes.findIndex(n => n.id === tLabel);
                          if (sIdx !== -1 && tIdx !== -1 && coord[sIdx] && coord[tIdx]) {
                            const sPt = coord[sIdx];
                            const tPt = coord[tIdx];
                            return (
                              <line
                                key={idx}
                                x1={sPt.x}
                                y1={sPt.y}
                                x2={tPt.x}
                                y2={tPt.y}
                                stroke="rgba(88, 166, 255, 0.25)"
                                strokeWidth={Math.min(edge.weight * 1.5, 4)}
                                className="animate-pulse"
                              />
                            );
                          }
                          return null;
                        })}

                        {/* Circles & Labels */}
                        {topNodes.slice(0, 6).map((node, idx) => {
                          const pt = coord[idx] || { x: 100 + idx * 50, y: 100 };
                          const size = 12 + Math.min(node.count * 1.5, 12);
                          return (
                            <g key={node.id} className="transition-all hover:scale-105">
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={size}
                                fill={idx === 0 ? "rgba(163, 113, 247, 0.2)" : "rgba(88, 166, 255, 0.15)"}
                                stroke={idx === 0 ? "rgba(163, 113, 247, 0.8)" : "rgba(88, 166, 255, 0.8)"}
                                strokeWidth="1.5"
                              />
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r="4"
                                fill={idx === 0 ? "rgb(163, 113, 247)" : "rgb(88, 166, 255)"}
                              />
                              <text
                                x={pt.x}
                                y={pt.y - size - 4}
                                fill="#f0f6fc"
                                fontSize="10"
                                textAnchor="middle"
                                fontWeight="bold"
                                className="pointer-events-none drop-shadow-md select-none"
                              >
                                {node.id}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              </div>

              {/* CARD 5: Keyword Timeline Contribution Matrix heatmap (col-span-4) */}
              <div
                onClick={() => setIsHeatmapOpen(true)}
                className="md:col-span-4 group hover:border-[#3fb95055] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 cursor-pointer flex flex-col justify-between min-h-[300px]"
              >
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--green)] tracking-wider uppercase">Keyword Intensity</span>
                    <h2 className="text-lg font-bold text-white mt-0.5">WikiLink 発現ヒートマップ</h2>
                  </div>
                  <span className="text-lg opacity-40 group-hover:opacity-100 transition-all">🟩</span>
                </div>

                <div className="flex-1 bg-[#0d1117] rounded-lg border border-[#30363d] p-3 flex flex-col gap-3.5 justify-center">
                  {(() => {
                    const hmData = dashboardHeatmapData;
                    if (!hmData || hmData.keywords.length === 0) {
                      return (
                        <div className="text-[10px] text-[var(--muted)] italic text-center">ノートを作成すると表示。</div>
                      );
                    }

                    const maxVal = Math.max(...hmData.matrix.flat(), 1);

                    return (
                      <div className="space-y-4">
                        <div className="text-[10px] text-[var(--muted)] text-right font-mono pr-1">← 古い順 | 最新 10日間 →</div>
                        {hmData.keywords.map((kw, i) => {
                          const rowValues = hmData.matrix[i].slice(-10);
                          return (
                            <div key={kw} className="space-y-1">
                              <div className="flex justify-between items-center pr-1">
                                <span className="text-[10.5px] font-bold text-white truncate max-w-[120px]">
                                  [[{kw}]]
                                </span>
                                <span className="text-[9px] text-[var(--muted)]">
                                  {rowValues.reduce((a, b) => a + b, 0)} 回
                                </span>
                              </div>
                              
                              <div className="grid grid-cols-10 gap-1">
                                {rowValues.map((val, cellIdx) => {
                                  let fillClass = "bg-[#161b22] hover:bg-[#30363d]";
                                  if (val > 0) {
                                    const ratio = val / maxVal;
                                    if (ratio < 0.3) fillClass = "bg-green-900/40 border border-green-700/30";
                                    else if (ratio < 0.6) fillClass = "bg-green-700/60 border border-green-500/40";
                                    else fillClass = "bg-green-500 border border-green-300";
                                  }
                                  return (
                                    <div
                                      key={cellIdx}
                                      className={`h-4.5 rounded transition-all cursor-crosshair ${fillClass}`}
                                      title={`Keyword: ${kw}, Value: ${val}`}
                                    />
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* CARD 6: Dynamic flowing Stream (col-span-6) */}
              <div
                onClick={() => setIsStreamOpen(true)}
                className="md:col-span-6 group hover:border-[#12adff55] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 cursor-pointer flex flex-col justify-between min-h-[220px]"
              >
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--blue)] tracking-wider uppercase">Trends Volume</span>
                    <h2 className="text-lg font-bold text-white mt-0.5">時間推移ストリームグラフ</h2>
                  </div>
                  <span className="text-xs text-[var(--muted)] font-mono flex items-center gap-1">
                    表示 <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>

                <div className="flex-1 bg-[#0d1117] rounded-lg border border-[#30363d] overflow-hidden flex items-center justify-center p-2 relative">
                  <svg viewBox="0 0 500 130" className="w-full h-full">
                    <path
                      d="M0,65 C80,30 160,110 240,65 C320,20 400,90 500,55 L500,130 L0,130 Z"
                      fill="url(#gradient-blue)"
                      className="transition-all hover:opacity-95"
                    />
                    <path
                      d="M0,85 C90,60 170,120 250,85 C330,50 420,105 500,75 L500,130 L0,130 Z"
                      fill="url(#gradient-green)"
                      className="transition-all hover:opacity-95"
                    />
                    <path
                      d="M0,100 C100,90 180,115 260,100 C340,85 410,110 500,95 L500,130 L0,130 Z"
                      fill="url(#gradient-orange)"
                      className="transition-all hover:opacity-95"
                    />
                    
                    <defs>
                      <linearGradient id="gradient-blue" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="rgba(88, 166, 255, 0.45)" />
                        <stop offset="100%" stopColor="rgba(88, 166, 255, 0.08)" />
                      </linearGradient>
                      <linearGradient id="gradient-green" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="rgba(63, 185, 80, 0.45)" />
                        <stop offset="100%" stopColor="rgba(63, 185, 80, 0.08)" />
                      </linearGradient>
                      <linearGradient id="gradient-orange" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="rgba(240, 136, 62, 0.35)" />
                        <stop offset="100%" stopColor="rgba(240, 136, 62, 0.05)" />
                      </linearGradient>
                    </defs>
                  </svg>
                </div>
              </div>

              {/* CARD 7: Category Bubble Chart Density (col-span-6) */}
              <div
                onClick={() => setIsBubbleOpen(true)}
                className="md:col-span-6 group hover:border-[#f0883e55] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 cursor-pointer flex flex-col justify-between min-h-[220px]"
              >
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <span className="text-[10px] font-bold text-[var(--orange)] tracking-wider uppercase">Density Distribution</span>
                    <h2 className="text-lg font-bold text-white mt-0.5">カテゴリ & キーワードバブル</h2>
                  </div>
                  <span className="text-xs text-[var(--muted)] font-mono flex items-center gap-1">
                    表示 <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>

                <div className="flex-1 bg-[#0d1117] rounded-lg border border-[#30363d] p-3 flex items-center justify-around relative">
                  {(() => {
                    if (!dashboardCategoryBubbles) return null;
                    const { catCounts, sortedCats } = dashboardCategoryBubbles;
                    const themeColors = [
                      "rgba(88, 166, 255, 0.25)",
                      "rgba(163, 113, 247, 0.25)",
                      "rgba(63, 185, 80, 0.25)",
                      "rgba(240, 136, 62, 0.25)"
                    ];
                    const borderColors = [
                      "border-[#58a6ff66]",
                      "border-[#a371f766]",
                      "border-[#3fb95066]",
                      "border-[#f0883e66]"
                    ];

                    return (
                      <div className="flex justify-around items-center w-full">
                        {sortedCats.length === 0 ? (
                          <div className="text-xs text-gray-500 italic py-6">
                            ノートがありません (0個)
                          </div>
                        ) : (
                          sortedCats.map((cat, idx) => {
                            const count = catCounts[cat] || 0;
                            const size = 48 + Math.min(count * 10, 40);
                            return (
                              <div
                                key={cat}
                                style={{ width: size, height: size, backgroundColor: themeColors[idx % 4] }}
                                className={`rounded-full flex flex-col items-center justify-center border font-semibold hover:scale-110 transition-all text-center p-1 cursor-pointer shadow-lg ${borderColors[idx % 4]}`}
                              >
                                <span className="text-[10.5px] text-white truncate max-w-full font-bold">{cat}</span>
                                <span className="text-[9px] text-[var(--subtle)] font-semibold mt-0.5">{count}個</span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* CARD 7: Chronology Timeline Bento block (col-span-12) */}
              <div
                onClick={() => setIsTimelineOpen(true)}
                className="md:col-span-12 group hover:border-[#2dd4bf66] bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 cursor-pointer flex flex-col justify-between min-h-[140px]"
                title="記事から抽出された提携関係、設立日等の日程を時系列に沿って並べたパノラマ年表を表示"
              >
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <span className="text-[10px] font-bold text-teal-400 tracking-wider uppercase">Strategic Chronology</span>
                    <h2 className="text-lg font-bold text-white mt-0.5">🗓 戦略ナレッジ時系列年表</h2>
                  </div>
                  <span className="text-xs text-[var(--muted)] font-mono flex items-center gap-1">
                    クリックして年表一覧を表示 <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>

                <div className="flex-1 overflow-hidden mt-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {dashboardTimelinePreview.length === 0 ? (
                    <div className="sm:col-span-3 text-center text-xs text-gray-500 italic py-4 bg-[#0d1117] rounded-lg border border-[#30363d]/50">
                      本文に「2026年3月」など日付を含む記述をノートに作成すると、ここに自動でタイムラインのプレビューが表示されます。
                    </div>
                  ) : (
                    dashboardTimelinePreview.map((ev, idx) => (
                      <div key={idx} className="bg-[#0d1117] border border-[#2d333b] p-3 rounded-lg flex flex-col gap-1 transition group-hover:border-teal-500/30">
                        <span className="text-[10px] font-mono font-bold text-teal-400">{ev.date}</span>
                        <p className="text-[11px] text-gray-300 font-medium truncate">{ev.event}</p>
                        <span className="text-[9px] text-gray-500 truncate mt-1">🏷 源泉: {ev.title}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>
          </div>
        )}
      </div>

      {/* RENDER MODAL INTEGRATIONS */}
      {isHeatmapOpen && (
        <HeatmapModal
          isOpen={isHeatmapOpen}
          onClose={() => setIsHeatmapOpen(false)}
          notes={notes}
          filterStart={filterStartDate}
          filterEnd={filterEndDate}
          excludedKeywords={excludedKeywords}
          onExcludeKeyword={handleExcludeKeyword}
          onIncludeKeyword={handleIncludeKeyword}
          focusNote={activeNote}
        />
      )}

      {isCoOccurOpen && (
        <CoOccurModal
          isOpen={isCoOccurOpen}
          onClose={() => setIsCoOccurOpen(false)}
          notes={notes}
          filterStart={filterStartDate}
          filterEnd={filterEndDate}
          excludedKeywords={excludedKeywords}
          onExcludeKeyword={handleExcludeKeyword}
          onIncludeKeyword={handleIncludeKeyword}
          focusNote={activeNote}
        />
      )}

      {isPairHeatmapOpen && (
        <PairHeatmapModal
          isOpen={isPairHeatmapOpen}
          onClose={() => setIsPairHeatmapOpen(false)}
        />
      )}

      {isCausalModalOpen && (
        <CausalDiffModal
          isOpen={isCausalModalOpen}
          onClose={() => setIsCausalModalOpen(false)}
          notes={notes}
          apiPost={apiPost}
          onToast={(msg) => toast(msg)}
          initialFocusTitle={causalFocusTitle}
          initialTab={causalInitialTab}
        />
      )}

      {dashboardCausalMapLinks !== null && (
        <CausalMapModal
          isOpen={dashboardCausalMapLinks !== null}
          onClose={() => {
            setDashboardCausalMapLinks(null);
            setCausalMapFocusNode(null);
          }}
          links={dashboardCausalMapLinks}
          notes={notes}
          initialViewMode="network"
          initialFocusNodeLabel={causalMapFocusNode}
          initialTraceDepth={causalMapTraceDepth}
          onInspectArticle={(link) => {
            const found =
              (link.articleId && notes.find((n) => String(n.id) === String(link.articleId))) ||
              (link.articleTitle &&
                notes.find((n) => n.title && n.title.trim().toLowerCase() === link.articleTitle.trim().toLowerCase()));
            if (found) {
              setDashboardCausalMapLinks(null);
              setCausalMapFocusNode(null);
              setActiveId(found.id);
              setMode("preview");
            } else {
              toast(`記事「${link.articleTitle || "不明"}」が現在のノート一覧に見つかりませんでした`);
            }
          }}
        />
      )}

      {/* 記事からネットワークノード選択モーダル */}
      {articleCausalTraceModal && (
        <div
          className="fixed inset-0 z-[1250] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setArticleCausalTraceModal(null);
          }}
        >
          <div className="bg-[#161b22] border border-[var(--border)] rounded-2xl w-full max-w-xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden text-[var(--text)]">
            <div className="px-5 py-3.5 bg-[#0d1117] border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Network className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-sm font-bold text-white truncate">
                  記事から因果ネットワーク図のノードを追跡
                </span>
              </div>
              <button
                type="button"
                onClick={() => setArticleCausalTraceModal(null)}
                className="text-gray-400 hover:text-white p-1 rounded hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="bg-[#0d1117] border border-[var(--border2)] rounded-xl p-3 space-y-1">
                <div className="text-[10px] text-[var(--muted)]">対象の記事</div>
                <div className="font-bold text-white text-sm leading-snug">
                  {articleCausalTraceModal.note.title}
                </div>
                {articleCausalTraceModal.isFallbackMatch && (
                  <div className="text-[10.5px] text-amber-300 pt-1">
                    ※ この記事タイトルでの直接抽出リンクがないため、本文・キーワードに登場する因果ノードを候補表示しています。
                  </div>
                )}
              </div>

              {articleCausalTraceModal.matchedLinks.length === 0 ? (
                <div className="bg-[#0d1117] border border-amber-500/30 rounded-xl p-4 text-center space-y-3">
                  <div className="text-amber-300 font-bold">
                    この記事に関連づく因果リンクがまだ見つかりませんでした
                  </div>
                  <p className="text-[11px] text-gray-400">
                    因果リンク抽出を実行すると、この記事から原因・結果のノードが登録され、ここから直接追跡できるようになります。
                  </p>
                  <div className="flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setArticleCausalTraceModal(null);
                        setCausalFocusTitle(articleCausalTraceModal.note.title);
                        setCausalInitialTab("external");
                        setIsCausalModalOpen(true);
                      }}
                      className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-lg cursor-pointer"
                    >
                      因果リンクを抽出する
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const all = articleCausalTraceModal.allLinks;
                        setArticleCausalTraceModal(null);
                        setCausalMapFocusNode(null);
                        setDashboardCausalMapLinks(all);
                      }}
                      className="px-3.5 py-1.5 bg-[#21262d] hover:bg-[#30363d] text-gray-200 font-bold rounded-lg border border-[var(--border2)] cursor-pointer"
                    >
                      全体のネットワーク図を開く
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* 表示階層数入力 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0d1117] border border-emerald-500/30 rounded-xl p-3">
                    <span className="font-bold text-emerald-300">
                      選択ノードからの表示階層数:
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setArticleTraceDepthInput((d) => Math.max(1, d - 1))}
                        className="w-6 h-6 rounded bg-[#21262d] hover:bg-[#30363d] text-white font-bold cursor-pointer"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={articleTraceDepthInput}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          setArticleTraceDepthInput(isNaN(v) ? 1 : Math.max(1, Math.min(15, v)));
                        }}
                        className="w-12 bg-[#161b22] border border-[var(--border2)] rounded text-center text-xs font-bold text-emerald-300 py-1"
                      />
                      <button
                        type="button"
                        onClick={() => setArticleTraceDepthInput((d) => Math.min(15, d + 1))}
                        className="w-6 h-6 rounded bg-[#21262d] hover:bg-[#30363d] text-white font-bold cursor-pointer"
                      >
                        +
                      </button>
                      <span className="text-gray-400">階層まで</span>
                    </div>
                  </div>

                  {/* 選択肢: ノード一覧 */}
                  <div className="space-y-2">
                    <div className="font-bold text-[var(--bright)]">
                      追跡したいノードを選択してください（{articleCausalTraceModal.nodeChoices.length}個の候補）:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {articleCausalTraceModal.nodeChoices.map((nc) => (
                        <button
                          key={nc.label}
                          type="button"
                          onClick={() => {
                            const all = articleCausalTraceModal.allLinks;
                            setCausalMapFocusNode(nc.label);
                            setCausalMapTraceDepth(articleTraceDepthInput);
                            setArticleCausalTraceModal(null);
                            setDashboardCausalMapLinks(all);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-950/50 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-black/30 text-amber-300">
                            {nc.role}
                          </span>
                          <span>{nc.label}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* この記事内の因果リンク詳細 */}
                  <div className="space-y-2 pt-2 border-t border-[var(--border2)]">
                    <div className="font-bold text-gray-300">
                      この記事に関連する因果リンク（{articleCausalTraceModal.matchedLinks.length}件）:
                    </div>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {articleCausalTraceModal.matchedLinks.map((ml, idx) => (
                        <div
                          key={ml.id || idx}
                          className="p-2.5 bg-[#0d1117] border border-[var(--border2)] rounded-lg space-y-1"
                        >
                          <div className="flex items-center gap-1.5 flex-wrap font-bold">
                            <button
                              type="button"
                              onClick={() => {
                                const all = articleCausalTraceModal.allLinks;
                                setCausalMapFocusNode(ml.source);
                                setCausalMapTraceDepth(articleTraceDepthInput);
                                setArticleCausalTraceModal(null);
                                setDashboardCausalMapLinks(all);
                              }}
                              className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 cursor-pointer"
                            >
                              {ml.source}
                            </button>
                            <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <button
                              type="button"
                              onClick={() => {
                                const all = articleCausalTraceModal.allLinks;
                                setCausalMapFocusNode(ml.target);
                                setCausalMapTraceDepth(articleTraceDepthInput);
                                setArticleCausalTraceModal(null);
                                setDashboardCausalMapLinks(all);
                              }}
                              className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 cursor-pointer"
                            >
                              {ml.target}
                            </button>
                          </div>
                          {ml.reason && <p className="text-[11px] text-gray-400">{ml.reason}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {isStreamOpen && (
        <StreamModal
          isOpen={isStreamOpen}
          onClose={() => setIsStreamOpen(false)}
          notes={notes}
          filterStart={filterStartDate}
          filterEnd={filterEndDate}
          excludedKeywords={excludedKeywords}
          onExcludeKeyword={handleExcludeKeyword}
          onIncludeKeyword={handleIncludeKeyword}
          onCopy={copyToClipboard}
          focusNote={activeNote}
        />
      )}

      {isBubbleOpen && (
        <BubbleModal
          isOpen={isBubbleOpen}
          onClose={() => setIsBubbleOpen(false)}
          notes={notes}
          filterStart={filterStartDate}
          filterEnd={filterEndDate}
          excludedKeywords={excludedKeywords}
          onExcludeKeyword={handleExcludeKeyword}
          onIncludeKeyword={handleIncludeKeyword}
          excludedCategories={excludedCategories}
          onExcludeCategory={handleExcludeCategory}
          onIncludeCategory={handleIncludeCategory}
          focusNote={activeNote}
        />
      )}

      {externalExportTarget !== null && (
        <ExternalAiExportModal
          isOpen={externalExportTarget !== null}
          onClose={() => setExternalExportTarget(null)}
          onExport={handleExternalAiExport}
          onRefreshNotes={syncFromServer}
          onDownloadTextOnly={
            externalExportTarget.type === 'folder'
              ? () => handleDownloadFolderNotesSidebar(externalExportTarget.folderName)
              : (externalExportTarget.type === 'major'
                  ? () => handleDownloadFolderNotesSidebar(externalExportTarget.majorName)
                  : undefined)
          }
          isBulk={externalExportTarget.type === 'folder' || externalExportTarget.type === 'major'}
          targetName={
            externalExportTarget.type === 'major'
              ? `大項目「${externalExportTarget.majorName}」全体`
              : (externalExportTarget.type === 'folder' ? externalExportTarget.folderName : undefined)
          }
          notesCount={
            externalExportTarget.type === 'folder'
              ? notes.filter(n => getFolder(n) === externalExportTarget.folderName).length
              : (externalExportTarget.type === 'major'
                  ? notes.filter(n => parseCategory(getFolder(n)).major === externalExportTarget.majorName).length
                  : 1)
          }
        />
      )}

      {isTimelineOpen && (
        <TimelineModal
          isOpen={isTimelineOpen}
          onClose={() => setIsTimelineOpen(false)}
          notes={notes}
          filterStart={filterStartDate}
          filterEnd={filterEndDate}
          onSelectNote={(noteId) => {
            setActiveId(noteId);
            setMode("preview");
          }}
          toast={toast}
          focusNote={activeNote}
        />
      )}

      {isGraphOpen && (
        <KnowledgeGraphModal
          isOpen={isGraphOpen}
          onClose={() => setIsGraphOpen(false)}
          notes={notes}
          onSelectNote={(id) => {
            setActiveId(id);
            setMode("preview");
          }}
          onSaveToast={toast}
          onCreateNoteExt={handleCreateNoteFromExternal}
          apiPost={apiPost}
          onForceRefreshNotes={syncFromServer}
          filterStart={filterStartDate}
          filterEnd={filterEndDate}
          initialCenterNodeId={graphCenterNodeId || activeNote?.id || activeId || undefined}
        />
      )}

      {/* 外部AI JSON適用モーダル */}
      {isExternalPasteOpen && (
        <div className="fixed inset-0 bg-[#0d1117]/80 backdrop-blur-sm z-[999] flex items-center justify-center p-4">
          <div className="bg-[#161b22] border border-[var(--border2)] rounded-lg w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-3 border-b border-[var(--border2)]">
              <h2 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                <Clipboard className="w-4 h-4 text-[#7ee787]" />
                外部AIの結果を適用
              </h2>
              <button onClick={() => setIsExternalPasteOpen(false)} className="text-[var(--subtle)] hover:text-[var(--text)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <p className="text-xs text-[var(--subtle)]">外部AI（ChatGPTなど）が生成したJSONをここに貼り付けて「適用する」を押してください。<br /><span className="text-[10px] text-gray-400">※ 深掘り判定（priority / selectionContext）、バックリンク（related_notes）、図解（visual_structure）の全項目に自動対応しています。</span></p>
              <textarea
                className="w-full h-64 p-3 font-mono text-xs bg-[var(--bg)] border border-[var(--border2)] rounded text-[var(--text)] outline-none focus:border-[var(--purple)]"
                placeholder={'[\n  {\n    "id": "記事のID",\n    "title": "記事のタイトル",\n    "selectionContext": "なぜ取り上げられたか（選定理由・背景）",\n    "priority": "high",\n    "related_notes": ["関連ノート1"]\n  }\n]'}
                value={externalPasteText}
                onChange={(e) => setExternalPasteText(e.target.value)}
              />
            </div>
            <div className="p-3 border-t border-[var(--border2)] flex justify-end gap-2">
              <button onClick={() => setIsExternalPasteOpen(false)} className="px-3 py-1.5 text-xs text-[var(--subtle)] hover:bg-[var(--border)] rounded cursor-pointer">キャンセル</button>
              <button onClick={handleApplyExternalJSON} className="px-3 py-1.5 text-xs bg-[var(--purple)] hover:opacity-90 text-white rounded font-bold cursor-pointer">適用する</button>
            </div>
          </div>
        </div>
      )}

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => {
          setIsSettingsOpen(false);
          setShowTtsDebugLog(localStorage.getItem("cn_show_tts_log") === "true");
          setTtsContinuousExtracted(localStorage.getItem("cn_tts_continuous_extracted") === "true");
        }}
        onPromptOpen={() => {
          setIsSettingsOpen(false);
          setIsPromptOpen(true);
        }}
        onSaveToast={toast}
        onFilterChange={handleCommonDateFilterChange}
      />

      {/* しおり一覧モーダル */}
      {isBookmarksModalOpen && (
        <div className="fixed inset-0 z-[150] bg-black/60 flex items-center justify-center p-4 backdrop-blur-sm animate-[fadeIn_0.15s_ease-out]">
          <div className="bg-[#161b22] border border-[var(--border2)] rounded-xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center p-4 border-b border-[var(--border2)] bg-[#1c2128]">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span className="text-amber-400 text-sm shrink-0 select-none">🔖</span>
                しおりを挟んだノート一覧 ({currentSheetBookmarkCount}件)
              </h2>
              <button
                onClick={() => setIsBookmarksModalOpen(false)}
                className="text-[var(--subtle)] hover:text-white cursor-pointer p-1 rounded hover:bg-[#30363d]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <div className="p-4 overflow-y-auto flex-1 flex flex-col gap-2">
              {currentSheetBookmarkCount === 0 ? (
                <div className="text-center py-10 text-[var(--subtle)] text-xs flex flex-col items-center gap-2">
                  <Bookmark className="w-8 h-8 text-gray-600 stroke-1" />
                  <p>このシートにしおりが挟まれたノートはありません。<br />各ノートの「しおり」ボタンを押して登録できます。</p>
                </div>
              ) : (
                currentSheetBookmarkedNotes.map(n => {
                  const folderName = getFolder(n);
                  const displayDate = getNoteDisplayDate(n);
                  return (
                    <div
                      key={n.id}
                      onClick={() => {
                        selectNote(n.id);
                        setIsBookmarksModalOpen(false);
                        const bm = bookmarks.find(b => b.noteId === n.id);
                        if (bm && typeof bm.scrollRatio === "number") {
                          setTimeout(() => {
                            const container = previewRef.current || editorRef.current;
                            if (container) {
                              container.scrollTo({
                                top: bm.scrollRatio * container.scrollHeight,
                                behavior: "smooth"
                              });
                            }
                          }, 150);
                        }
                      }}
                      className="group flex items-center justify-between p-3 bg-[#1c2128] hover:bg-[#21262d] border border-[var(--border2)] hover:border-[var(--purple)] rounded-lg cursor-pointer transition-all"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <Bookmark className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white truncate">{n.title}</div>
                          <div className="text-[10px] text-[var(--subtle)] flex items-center gap-2 mt-0.5">
                            <span className="bg-[#30363d] px-1.5 py-0.5 rounded text-gray-300">{folderName}</span>
                            {displayDate && <span className="font-mono">{displayDate}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleBookmark(n.id);
                          }}
                          className="text-gray-400 hover:text-red-400 p-1.5 rounded hover:bg-[#30363d] cursor-pointer transition-colors"
                          title="しおりを外す"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-[var(--border2)] bg-[#1c2128] flex items-center justify-between gap-2">
              {bookmarks.length > currentSheetBookmarkCount ? (
                <button
                  type="button"
                  onClick={() => {
                    setBookmarks(prev => prev.filter(b => notes.some(n => n.id === b.noteId)));
                    toast("現在のシート以外の不要なしおりデータを整理しました 🧹");
                  }}
                  className="text-[11px] text-[var(--subtle)] hover:text-amber-300 underline cursor-pointer truncate"
                  title="現在のシートに存在しない古いしおりや他シートのしおりデータをストレージから削除します"
                >
                  他シートの不要なしおりデータを整理 ({bookmarks.length - currentSheetBookmarkCount}件)
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setIsBookmarksModalOpen(false)}
                className="px-4 py-1.5 text-xs bg-[var(--surface)] hover:bg-[var(--border)] text-white rounded font-medium cursor-pointer transition-colors shrink-0"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      <PromptSettingsModal
        isOpen={isPromptOpen}
        onClose={() => setIsPromptOpen(false)}
        onSettingsClick={() => {
          setIsPromptOpen(false);
          setIsSettingsOpen(true);
        }}
        onSaveToast={toast}
      />

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onCreateNoteExt={(title, content, folder, sUrl) => {
          handleCreateNoteFromExternal(title, content, folder, sUrl);
        }}
        onSaveToast={toast}
        apiPost={apiPost}
        learningApiPost={learningApiPost}
        deepDiveApiPost={deepDiveApiPost}
        onNotesUpdateBatch={handleBatchUpgradeNotes}
        onSyncExternalSources={handleSyncExternalSources}
        onSyncFromServer={syncFromServer}
        syncStatus={syncStatus}
        syncLabel={syncLabel}
        notesCount={notes.length}
      />

      <ConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        confirmText={confirmState.confirmText}
        cancelText={confirmState.cancelText}
        variant={confirmState.variant}
        onConfirm={confirmState.onConfirm}
        onCancel={confirmState.onCancel || (() => setConfirmState(prev => ({ ...prev, isOpen: false })))}
      />

      <SyncManagerModal
        isOpen={isSyncManagerOpen}
        onClose={() => setIsSyncManagerOpen(false)}
        onMergeSync={syncFromServer}
        onForceDownload={forceDownloadFromServer}
        onForceUpload={forceUploadToServer}
        syncStatus={syncStatus}
        syncLabel={syncLabel}
        autoSync={autoSync}
        setAutoSync={handleAutoSyncChange}
      />

      <QuestionGenerationModal
        isOpen={isQuestionModalOpen}
        onClose={() => setIsQuestionModalOpen(false)}
        notes={getFilteredAndSortedNotesForQuiz()}
        activeNote={activeNote}
        learningApiPost={learningApiPost}
        onSaveToast={toast}
        onOpenSettings={() => {
          setIsQuestionModalOpen(false);
          setIsSettingsOpen(true);
        }}
      />

      {isArticleExportModalOpen && activeNote && (
        <ArticleExportModal
          isOpen={isArticleExportModalOpen}
          onClose={() => setIsArticleExportModalOpen(false)}
          note={activeNote}
          notes={notes}
          allCausalLinks={[]}
          allQuestions={[]}
          onToast={toast}
        />
      )}

      {isDeepDiveModalOpen && activeNote && (
        <DeepDiveModal
          isOpen={isDeepDiveModalOpen}
          onClose={() => setIsDeepDiveModalOpen(false)}
          note={activeNote}
          apiPost={deepDiveApiPost}
          onToast={toast}
        />
      )}

      {/* 画像削除の確認ダイアログ（window.confirmの代替） */}
      {deleteImageTarget && (
        <div
          className="fixed inset-0 z-[10001] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDeleteImageTarget(null)}
        >
          <div
            className="bg-[#161b22] border border-[#30363d] rounded-xl p-4 w-full max-w-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-bold text-white mb-1">この画像を削除しますか？</p>
            <p className="text-xs text-gray-400 mb-3">ノートからこの画像が取り除かれます。</p>
            <img
              src={deleteImageTarget}
              alt=""
              className="max-h-32 mx-auto mb-3 rounded border border-[#30363d] object-contain bg-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteImageTarget(null)}
                className="px-3 py-1.5 text-xs rounded-lg bg-[#21262d] hover:bg-[#30363d] text-gray-200 border border-[#30363d] cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => {
                  const url = deleteImageTarget;
                  setDeleteImageTarget(null);
                  handleDeleteImage(url);
                }}
                className="px-3 py-1.5 text-xs rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                削除する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Crop & Paste Modal */}
      <ImageCropModal
        isOpen={isImageCropModalOpen}
        onClose={() => {
          setIsImageCropModalOpen(false);
          setCropModalInitialImage(null);
          setCropModalInitialAlt("");
          setCropModalInitialSize("260px");
        }}
        initialImageData={cropModalInitialImage}
        initialAltText={cropModalInitialAlt}
        initialSize={cropModalInitialSize}
        sourceUrl={getActiveNote()?.sourceUrl}
        noteContent={[getActiveNote()?.content, getActiveNote()?.rawContent, getActiveNote()?.metaInfo].filter(Boolean).join("\n")}
        noteTitle={getActiveNote()?.title}
        apiPost={apiPost}
        onInsertImage={handleInsertCroppedImage}
      />

      {/* Image Zoom / Lightbox Preview Modal */}
      {previewImageModalUrl && (() => {
        const info = getImageInfoFromNote(previewImageModalUrl);
        return (
          <div
            className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 select-none animate-[fadeIn_0.15s_ease-out]"
            onClick={() => setPreviewImageModalUrl(null)}
          >
            <div className="relative max-w-5xl max-h-[95vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
              <div className="w-full flex flex-wrap items-center justify-between gap-2 pb-2 text-white border-b border-white/10 mb-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs text-gray-300 font-bold">画像プレビュー</span>
                  {/* Size switcher (Includes 極小 160px and 小 260px) */}
                  <div className="flex items-center gap-1 bg-white/10 px-1.5 py-0.5 rounded-lg text-xs">
                    <span className="text-[10px] text-gray-400 mr-0.5">サイズ:</span>
                    {[
                      { label: "極小", size: "160px" },
                      { label: "小", size: "260px" },
                      { label: "中", size: "460px" },
                      { label: "大", size: "720px" },
                      { label: "全幅", size: "100%" },
                    ].map((s) => (
                      <button
                        key={s.size}
                        type="button"
                        onClick={() => handleResizeImage(previewImageModalUrl, s.size)}
                        className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer transition ${
                          info.size === s.size
                            ? "bg-sky-500 text-white font-bold"
                            : "text-gray-300 hover:text-white hover:bg-white/10"
                        }`}
                        title={`記事内サイズを${s.label}(${s.size})に変更`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {/* Move position switcher */}
                  <div className="flex items-center gap-1 bg-white/10 px-1.5 py-0.5 rounded-lg text-xs">
                    <span className="text-[10px] text-gray-400 mr-0.5">位置:</span>
                    <button
                      type="button"
                      onClick={() => handleMoveImage(previewImageModalUrl, 'up')}
                      className="px-1.5 py-0.5 text-[10px] text-gray-300 hover:text-white hover:bg-white/15 rounded flex items-center gap-0.5 cursor-pointer"
                      title="1段落上へ移動"
                    >
                      <ArrowUp className="w-3 h-3" />
                      <span>上へ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveImage(previewImageModalUrl, 'down')}
                      className="px-1.5 py-0.5 text-[10px] text-gray-300 hover:text-white hover:bg-white/15 rounded flex items-center gap-0.5 cursor-pointer"
                      title="1段落下へ移動"
                    >
                      <ArrowDown className="w-3 h-3" />
                      <span>下へ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveImage(previewImageModalUrl, 'top')}
                      className="px-1.5 py-0.5 text-[10px] text-gray-300 hover:text-white hover:bg-white/15 rounded flex items-center gap-0.5 cursor-pointer"
                      title="ノート先頭へ移動"
                    >
                      <ArrowUpToLine className="w-3 h-3" />
                      <span>先頭</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveImage(previewImageModalUrl, 'bottom')}
                      className="px-1.5 py-0.5 text-[10px] text-gray-300 hover:text-white hover:bg-white/15 rounded flex items-center gap-0.5 cursor-pointer"
                      title="ノート末尾へ移動"
                    >
                      <ArrowDownToLine className="w-3 h-3" />
                      <span>末尾</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const imgToCrop = previewImageModalUrl;
                      setPreviewImageModalUrl(null);
                      setCropModalInitialImage(imgToCrop);
                      setCropModalInitialAlt(info.comment);
                      setCropModalInitialSize(info.size);
                      setIsImageCropModalOpen(true);
                    }}
                    className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow transition"
                    title="この画像をトリミング（切り抜き）する"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>トリミング</span>
                  </button>
                  <a
                    href={previewImageModalUrl}
                    download="article-image"
                    className="px-3 py-1 bg-[#21262d] hover:bg-[#30363d] text-gray-200 hover:text-white rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition border border-[#30363d]"
                    title="画像を保存"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>保存</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const urlToDelete = previewImageModalUrl;
                      setPreviewImageModalUrl(null);
                      setDeleteImageTarget(urlToDelete);
                    }}
                    className="px-2.5 py-1 bg-red-900/80 hover:bg-red-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition shadow"
                    title="この画像を削除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">削除</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewImageModalUrl(null)}
                    className="p-1 text-gray-400 hover:text-white rounded-lg hover:bg-gray-800 transition cursor-pointer"
                    title="閉じる"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <img
                src={previewImageModalUrl}
                alt={info.comment || "拡大プレビュー"}
                className="max-w-full max-h-[80vh] rounded-xl border border-[#30363d] shadow-2xl object-contain bg-[#090d13]"
              />
              {info.comment ? (
                <div className="mt-2 text-xs text-gray-300 bg-black/60 px-3 py-1 rounded-full border border-white/10 text-center font-normal">
                  {info.comment}
                </div>
              ) : null}
            </div>
          </div>
        );
      })()}

      {/* Batch Folder Link progress modal */}
      {bulkProgress && bulkProgress.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[200] p-4 animate-in fade-in duration-200">
          <div className="bg-[#1b222c] border border-[#30363d] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-4 border-b border-[#30363d] flex items-center justify-between bg-[#161b22]">
              <div className="flex items-center gap-2">
                <Link2 className="w-5 h-5 text-purple-400" />
                <span className="font-semibold text-gray-100 text-sm">
                  {bulkProgress.mode === "choosing" 
                    ? `「${bulkProgress.folderName}」の相互リンク一括構築` 
                    : `相互リンク構築中...`}
                </span>
              </div>
              {bulkProgress.mode === "choosing" && (
                <button 
                  onClick={() => setBulkProgress(null)} 
                  className="text-gray-400 hover:text-gray-200 text-xs px-2 py-1 rounded hover:bg-[#21262d]"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Body */}
            <div className="p-5 flex-1 overflow-y-auto flex flex-col gap-4 text-xs text-gray-300 leading-relaxed">
              {bulkProgress.mode === "choosing" ? (
                <>
                  <p className="text-gray-400">
                    フォルダ内のメモ <strong>{bulkProgress.total} 件</strong> に対し、その他のメモへの「相互リンク [[タイトル]]」を一括接続します。記事数が増えても精度を犠牲にしない方法を選択してください。
                  </p>
                  
                  <div className="grid grid-cols-1 gap-3 mt-1">
                    {/* Mode AI Option */}
                    <div 
                      className="border border-purple-500/30 bg-purple-500/5 hover:bg-purple-500/10 p-3.5 rounded-xl transition cursor-pointer flex flex-col gap-1"
                      onClick={() => runBulkLinkingProcess("ai")}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-purple-300 text-xs">
                        <Sparkles className="w-3.5 h-3.5 text-purple-400 animate-pulse" />
                        ✦ 精度最高：個別AI解析バッチ (Gemini)
                      </div>
                      <p className="text-[11px] text-gray-400 ml-5 leading-normal">
                        各メモを1件ずつ個別にAI分析し、全体のタイトル辞書と照合。文脈やテーマの潜在的なつながりまで見落とさず、すべての記事で【手動分析と同等の極めて高い抽出精度】を保証します。
                      </p>
                    </div>

                    {/* Mode Local Option */}
                    <div 
                      className="border border-[#30363d] bg-[#161b22] hover:bg-[#21262d] p-3.5 rounded-xl transition cursor-pointer flex flex-col gap-1"
                      onClick={() => runBulkLinkingProcess("local")}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-blue-300 text-xs">
                        <FileText className="w-3.5 h-3.5 text-blue-400" />
                        ⚡ コスト最小：ローカル文字照合 (完全無料)
                      </div>
                      <p className="text-[11px] text-gray-400 ml-5 leading-normal">
                        本文中に他のメモのタイトルがテキストとして直接含まれていれば、100%確実に検出して [[タイトル]] にWikiリンク置換。APIを全く消費せず一瞬で終わります。
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Progress Info */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-[11px] text-gray-400">
                      <span>進捗状況: {bulkProgress.current} / {bulkProgress.total} 件</span>
                      <span>{bulkProgress.total > 0 ? Math.round((bulkProgress.current / bulkProgress.total) * 100) : 0}%</span>
                    </div>
                    {/* Bar */}
                    <div className="w-full bg-[#161b22] h-2 rounded-full overflow-hidden border border-[#30363d]">
                      <div 
                        className={`h-full transition-all duration-300 ${bulkProgress.mode === "ai" ? "bg-purple-600" : "bg-blue-600"}`}
                        style={{ width: `${bulkProgress.total > 0 ? (bulkProgress.current / bulkProgress.total) * 100 : 0}%` }}
                      />
                    </div>
                  </div>

                  {bulkProgress.activeTitle && (
                    <div className="flex items-center gap-2 bg-[#161b22] border border-[#30363d] p-2.5 rounded-lg text-[11px] text-gray-300">
                      <span className="animate-spin text-purple-400 text-xs">✦</span>
                      <span>処理中: <strong className="text-gray-100">「{bulkProgress.activeTitle}」</strong></span>
                    </div>
                  )}

                  {/* Terminal Logs */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] text-gray-400 uppercase tracking-wider font-mono">一括リンク中継ログ</span>
                    <div className="bg-[#0d1117] border border-[#30363d] p-3 rounded-lg h-40 overflow-y-auto font-mono text-[10px] text-slate-300 flex flex-col gap-1.5 select-text">
                      {bulkProgress.logs.map((log, idx) => (
                        <div key={idx} className="whitespace-pre-wrap leading-relaxed border-l border-purple-500/20 pl-2">
                          {log}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="p-3 bg-[#161b22] border-t border-[#30363d] flex justify-end gap-2">
              {bulkProgress.mode === "choosing" ? (
                <button
                  onClick={() => setBulkProgress(null)}
                  className="px-4 py-1.5 rounded-lg text-xs bg-gray-800 hover:bg-gray-700 text-gray-200 transition cursor-pointer"
                >
                  キャンセル
                </button>
              ) : (
                <>
                  {bulkProgress.current < bulkProgress.total && !bulkProgress.logs.some(l => l.includes("🛑") || l.includes("⚠️")) ? (
                    <button
                      onClick={() => {
                        bulkCancelRef.current = true;
                        toast("処理の中止をリクエストしました...");
                      }}
                      className="px-4 py-1.5 rounded-lg text-xs bg-red-600 hover:bg-red-500 text-white font-medium transition cursor-pointer"
                    >
                      処理を中止
                    </button>
                  ) : (
                    <button
                      onClick={() => setBulkProgress(null)}
                      className="px-5 py-1.5 rounded-lg text-xs bg-purple-600 hover:bg-purple-500 text-white font-medium transition cursor-pointer animate-pulse"
                    >
                      完了
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 読書支援ガイドバー (GuideBar) */}
      {isGuideBarOpen && activeNote && (
        <GuideBar
          isOpen={isGuideBarOpen}
          totalLines={visualLines.length > 0 ? visualLines.length : undefined}
          onClose={() => {
            setIsGuideBarOpen(false);
            setGuideLineIndex(0);
            try {
              localStorage.setItem("cn_guidebar_open", "false");
            } catch (_) {}
          }}
          activeNote={activeNote}
          currentLineIndex={guideLineIndex}
          onLineChange={(idx) => setGuideLineIndex(idx)}
          onShowCalculation={showDurationCalculation}
          onStartTtsFromHere={startTtsFromGuideLine}
          isTtsPlaying={isTtsPlaying}
          onNextArticle={() => {
            const moved = navigateNote("next");
            if (moved) {
              setGuideLineIndex(0);
              if (previewRef.current) {
                previewRef.current.scrollTop = 0;
              }
              return true;
            } else {
              setIsGuideBarOpen(false);
              setGuideLineIndex(0);
              try {
                localStorage.setItem("cn_guidebar_open", "false");
              } catch (_) {}
              toast("フォルダリスト最下段の記事まで到達したため、ガイドバーを解除しました");
              return false;
            }
          }}
          onPrevArticle={() => {
            const moved = navigateNote("prev");
            if (moved) {
              setGuideLineIndex(0);
              if (previewRef.current) {
                previewRef.current.scrollTop = 0;
              }
              return true;
            }
            return false;
          }}
          isPositionFixed={isGuideLineFixed}
          onTogglePositionFixed={toggleGuideLineFixed}
          isDimmed={isGuideLineDimmed}
          onToggleDimmed={toggleGuideLineDimmed}
        />
      )}

      {/* 選択テキストからの読み上げフローティングバー */}
      {ttsSelectionPopup && (
        <div
          id="tts-selection-floating-bar"
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-[9990] bg-[#161b22] border border-[var(--purple)] shadow-2xl rounded-lg p-1 px-1.5 flex items-center gap-1.5 animate-[fadeIn_0.15s_ease-out] backdrop-blur-md select-none"
          style={{
            top: `${ttsSelectionPopup.top}px`,
            left: `${ttsSelectionPopup.left}px`,
            transform: "translate(-50%, -100%)",
          }}
        >
          <button
            type="button"
            onClick={() => {
              const textToRead = ttsSelectionPopup.text;
              setTtsSelectionPopup(null);
              startTtsFromSpecified('from_selection', textToRead);
            }}
            className="px-2.5 py-1 text-xs font-bold text-white bg-[var(--purple)] hover:brightness-110 rounded flex items-center gap-1 cursor-pointer transition-all shadow-sm active:scale-95"
            title="選択した位置からノートの末尾まで連続で読み上げます"
          >
            <Volume2 className="w-3.5 h-3.5 shrink-0 text-white" />
            <span>ここから流す</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const textToRead = ttsSelectionPopup.text;
              setTtsSelectionPopup(null);
              startTtsFromSpecified('selection_only', textToRead);
            }}
            className="px-2 py-1 text-xs font-medium text-gray-300 hover:text-white hover:bg-[#30363d] rounded flex items-center gap-1 cursor-pointer transition-all active:scale-95"
            title="選択したテキストのみを読み上げます"
          >
            <span>選択箇所のみ</span>
          </button>
          <button
            type="button"
            onClick={() => setTtsSelectionPopup(null)}
            className="p-1 text-gray-400 hover:text-white rounded hover:bg-[#30363d] cursor-pointer text-xs"
            title="閉じる"
          >
            ✕
          </button>
        </div>
      )}

      {/* TTS Debug Console Panel (persistent, scrollable) */}
      {showTtsDebugLog && ttsLogs.length > 0 && (
        <div className="print:hidden fixed bottom-24 right-4 z-[9998] w-96 max-w-[92vw] bg-[#0d1117] border border-[var(--purple)] rounded-lg shadow-2xl overflow-hidden flex flex-col font-mono text-[11px]">
          <div className="bg-[#161b22] p-2 px-3 border-b border-[#30363d] flex items-center justify-between">
            <span className="font-bold text-purple-400 flex items-center gap-1.5">
              <span>🔊 端末音声デバッグログ ({ttsLogs.length})</span>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  const text = ttsLogs.join("\n");
                  copyToClipboard(text, "デバッグログをコピーしました ✦");
                }}
                className="px-2 py-0.5 bg-[#30363d] hover:bg-[#484f58] text-gray-200 rounded text-[10px] cursor-pointer transition"
              >
                コピー
              </button>
              <button
                onClick={() => setTtsLogs([])}
                className="px-2 py-0.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-[10px] cursor-pointer transition"
              >
                クリア
              </button>
              <button
                onClick={() => setIsTtsDebugOpen(!isTtsDebugOpen)}
                className="px-2 py-0.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-[10px] cursor-pointer transition"
              >
                {isTtsDebugOpen ? "折りたたむ" : "展開"}
              </button>
              <button
                onClick={() => {
                  setShowTtsDebugLog(false);
                  localStorage.setItem("cn_show_tts_log", "false");
                }}
                className="px-1.5 py-0.5 text-gray-400 hover:text-white text-xs cursor-pointer rounded hover:bg-gray-800"
                title="非表示にする（設定画面でいつでも再表示可能）"
              >
                ✕
              </button>
            </div>
          </div>
          {isTtsDebugOpen && (
            <div className="p-2.5 max-h-60 overflow-y-auto flex flex-col gap-1 text-gray-300 bg-[#0d1117]/95 select-text">
              {ttsLogs.map((log, i) => (
                <div key={i} className="border-b border-gray-800 pb-1 whitespace-pre-wrap leading-tight text-[10px] font-mono">
                  {log}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Central Notification Toast element */}
      {toastMessage && (
        <div className="print:hidden fixed bottom-20 left-1/2 -translate-x-1/2 p-2.5 px-5 rounded-lg bg-[var(--surface)] text-[var(--bright)] text-xs font-semibold border border-[var(--border2)] shadow-2xl z-[9999] pointer-events-none transition-all duration-300 whitespace-pre-line text-left max-w-[92vw] leading-relaxed">
          {toastMessage}
        </div>
      )}
    </div>
  );
}