import React, { useState } from "react";
import { Copy, Download, Newspaper, RefreshCw, Sparkles } from "lucide-react";

interface ExternalAiExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (options: {
    includeAll: boolean;
    taskBacklink: boolean;
    taskStructure: boolean;
    taskNewsDraft?: boolean;
    taskDeepDiveScreening?: boolean;
    taskGoogleSlides?: boolean;
    copyOnly?: boolean;
  }) => void;
  onDownloadTextOnly?: () => void;
  onRefreshNotes?: () => Promise<void> | void;
  isBulk?: boolean;
  targetName?: string;
  notesCount?: number;
}

export default function ExternalAiExportModal({
  isOpen,
  onClose,
  onExport,
  onRefreshNotes,
  isBulk,
  targetName,
  notesCount,
}: ExternalAiExportModalProps) {
  const [taskNewsDraft, setTaskNewsDraft] = useState(false);
  const [includeAll, setIncludeAll] = useState(false);
  const [taskBacklink, setTaskBacklink] = useState(false);
  const [taskStructure, setTaskStructure] = useState(false);
  const [taskDeepDiveScreening, setTaskDeepDiveScreening] = useState(false);
  const [taskGoogleSlides, setTaskGoogleSlides] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  if (!isOpen) return null;

  const isAnySelected = taskNewsDraft || taskBacklink || taskStructure || taskDeepDiveScreening || taskGoogleSlides;

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" onClick={onClose} />
      <div className="bg-[var(--surface)] border border-[var(--border2)] rounded-xl p-5 md:p-6 w-[480px] max-w-full max-h-[90vh] overflow-y-auto shadow-2xl relative z-[301] flex flex-col gap-4">
        {/* Header */}
        <div>
          <div className="text-base font-bold text-[var(--bright)] flex items-center gap-2">
            <Download className="w-5 h-5 text-[#7ee787]" />
            {isBulk ? "外部AI用プロンプト出力（フォルダ一括）" : "外部AI用プロンプト出力"}
          </div>
          <p className="text-xs text-[var(--subtle)] mt-1 leading-relaxed">
            外部AI（ChatGPT、Claude、Geminiなど）に貼り付けて処理させるためのプロンプトを作成し、テキストファイル（.txt）としてダウンロードします。
          </p>
          {targetName && (
            <div className="mt-2 text-xs text-emerald-300 font-semibold bg-emerald-950/40 border border-emerald-500/25 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
              <span className="truncate">📁 対象: {targetName}</span>
              <div className="flex items-center gap-2 shrink-0">
                {notesCount !== undefined && (
                  <span className="text-[11px] text-gray-300">
                    合計 {notesCount} 件の記事
                  </span>
                )}
                {onRefreshNotes && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      setIsRefreshing(true);
                      try {
                        await onRefreshNotes();
                      } finally {
                        setIsRefreshing(false);
                      }
                    }}
                    disabled={isRefreshing}
                    className="p-1 px-1.5 rounded bg-emerald-800/40 hover:bg-emerald-700/60 text-emerald-200 text-[10px] cursor-pointer flex items-center gap-1 transition-colors disabled:opacity-50"
                    title="Googleスプレッドシートから最新の記事を再同期"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`} />
                    <span>{isRefreshing ? "同期中..." : "最新に更新"}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Task Selection Section */}
        <div className="flex flex-col gap-2.5">
          <div className="text-xs font-bold text-[var(--bright)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            <span>出力するAIタスクの選択（1つ以上選択してください）</span>
          </div>

          {/* 1. ニュース原稿チェックボックス */}
          <label className={`flex items-start gap-2.5 p-3 rounded-lg cursor-pointer transition-all border ${
            taskNewsDraft
              ? "bg-emerald-950/35 border-emerald-500/50 shadow-xs"
              : "bg-[#161b22] border-[var(--border2)] hover:border-emerald-500/30"
          }`}>
            <input
              type="checkbox"
              className="mt-0.5 cursor-pointer accent-[#2ea043] w-4 h-4"
              checked={taskNewsDraft}
              onChange={(e) => setTaskNewsDraft(e.target.checked)}
            />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-white block">
                  {isBulk
                    ? "当該フォルダ記事をまとめたニュース原稿を作成"
                    : "ニュース原稿・解説記事を作成"}
                </span>
              </div>
              <span className="text-[11px] text-gray-300 mt-1 block leading-relaxed">
                {isBulk
                  ? "フォルダ内の記事群を横断的に要約・統合し、リード・全体トレンド・各記事の要点解説・記事間の考察・今後の見通しを網羅した1本のニュース原稿を作成するプロンプトを出力します。"
                  : "記事の内容を整理し、リード・キーファクト・詳細解説・今後の見通しをまとめたニュース原稿を作成するプロンプトを出力します。"}
              </span>
            </div>
          </label>

          {/* Other options */}
          <div className="bg-[rgba(163,113,247,0.04)] border border-[rgba(163,113,247,0.15)] rounded-lg p-3 flex flex-col gap-2.5">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 cursor-pointer accent-[var(--purple)]"
                checked={taskBacklink}
                onChange={(e) => setTaskBacklink(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">バックリンク（関連ノート）の提案</span>
                <span className="text-[10px] text-[var(--subtle)] mt-0.5 block">
                  既存のノート一覧から関連する記事を探し出し、[[記事タイトル]] リンクする指示を含めます。
                </span>
              </div>
            </label>

            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 cursor-pointer accent-[var(--purple)]"
                checked={taskStructure}
                onChange={(e) => setTaskStructure(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">図解（Mermaid）の抽出</span>
                <span className="text-[10px] text-[var(--subtle)] mt-0.5 block">
                  比較・時系列・因果関係をMermaid記法の図として抽出する指示を含めます。
                </span>
              </div>
            </label>

            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 cursor-pointer accent-[var(--purple)]"
                checked={taskDeepDiveScreening}
                onChange={(e) => setTaskDeepDiveScreening(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-white block">🔍 深掘り判定・選定文脈の一括スクリーニング</span>
                <span className="text-[10px] text-[var(--subtle)] mt-0.5 block">
                  フォルダ内の全記事について、深掘り優先度（high / medium / low）となぜこの記事が取り上げられたのか（選定背景: selectionContext）を判定・出力します。
                </span>
              </div>
            </label>

            <label className="flex items-start gap-2 cursor-pointer pt-2 border-t border-[var(--border2)]/50">
              <input
                type="checkbox"
                className="mt-0.5 cursor-pointer accent-blue-400"
                checked={taskGoogleSlides}
                onChange={(e) => setTaskGoogleSlides(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-blue-300 block">📊 Googleスライド用構成（1枚完結スライド）</span>
                <span className="text-[10px] text-[var(--subtle)] mt-0.5 block">
                  複数枚に分けず、Googleスライド「1枚」で誰が見ても一目でわかる構成（題名: その一日をまとめるひと言、背景・図解・影響の3ブロック、スピーカーノート）を出力します。
                </span>
              </div>
            </label>
          </div>

          {/* Backlink target scope */}
          {taskBacklink && (
            <div className="bg-[rgba(163,113,247,0.05)] border border-[rgba(163,113,247,0.2)] rounded-lg p-2.5">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 cursor-pointer accent-[var(--purple)]"
                  checked={includeAll}
                  onChange={(e) => setIncludeAll(e.target.checked)}
                />
                <div className="flex-1">
                  <span className="text-xs font-bold text-white block">アプリ全体の既存ノートタイトルを候補に含める</span>
                  <span className="text-[10px] text-[var(--subtle)] mt-0.5 block">
                    チェックを入れるとアプリ全体の全ノートタイトル一覧を候補としてプロンプト末尾に追加します。チェックを外すと候補リストを一切含めず、プロンプトを大幅に短縮します。
                  </span>
                </div>
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-2 border-t border-[var(--border2)] pt-3 mt-1">
          {!isAnySelected && (
            <p className="text-[11px] text-amber-400/90 text-right">
              ※ 出力するAIタスクを上記から1つ以上チェックしてください
            </p>
          )}
          <div className="flex gap-2 justify-end items-center">
            <button
              type="button"
              className="text-xs text-[var(--subtle)] border border-[var(--border2)] hover:bg-[var(--border)] p-2 px-3 rounded-md cursor-pointer font-medium transition-colors"
              onClick={onClose}
            >
              キャンセル
            </button>
            <button
              type="button"
              className="text-xs p-2 px-3 rounded-md font-medium border border-[var(--border2)] bg-[#21262d] hover:bg-[#30363d] text-gray-200 cursor-pointer transition-all active:scale-95 flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              disabled={!isAnySelected}
              onClick={() => onExport({ includeAll, taskBacklink, taskStructure, taskNewsDraft, taskDeepDiveScreening, taskGoogleSlides, copyOnly: true })}
              title="プロンプトをクリップボードにコピーします"
            >
              <Copy className="w-3.5 h-3.5 text-gray-400" />
              <span>クリップボードにコピー</span>
            </button>
            <button
              type="button"
              className="text-xs p-2 px-4 rounded-md font-bold bg-[#2ea043] hover:bg-[#34b64c] text-white cursor-pointer transition-all shadow-md active:scale-95 flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              disabled={!isAnySelected}
              onClick={() => onExport({ includeAll, taskBacklink, taskStructure, taskNewsDraft, taskDeepDiveScreening, taskGoogleSlides, copyOnly: false })}
            >
              <Download className="w-3.5 h-3.5" />
              <span>プロンプトをダウンロード (.txt)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
