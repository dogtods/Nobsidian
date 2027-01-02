/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { FileSpreadsheet, ExternalLink, HelpCircle } from "lucide-react";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPromptOpen: () => void;
  onSaveToast: (msg: string) => void;
  onFilterChange: (start: string, end: string) => void;
}

export default function SettingsModal({ isOpen, onClose, onPromptOpen, onSaveToast, onFilterChange }: SettingsModalProps) {
  const [apiKey, setApiKey] = useState("");
  const [ttsApiKey, setTtsApiKey] = useState("");
  const [ttsSpeed, setTtsSpeed] = useState("1.2");
  const [ttsSummaryOnly, setTtsSummaryOnly] = useState(false);
  const [ttsContinuousExtracted, setTtsContinuousExtracted] = useState(false);
  const [useDeviceSpeech, setUseDeviceSpeech] = useState(false);
  const [deviceVoices, setDeviceVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const [model, setModel] = useState("gemini-2.5-flash");
  const [temp, setTemp] = useState("0.1");
  const [tokens, setTokens] = useState("1024");
  const [filterStart, setFilterStart] = useState("");
  const [filterEnd, setFilterEnd] = useState("");
  const [optimizeTokens, setOptimizeTokens] = useState(true);
  const [maxCandidates, setMaxCandidates] = useState("20");
  const [maxContentLength, setMaxContentLength] = useState("2500");
  const [noKeepAlive, setNoKeepAlive] = useState(false);
  const [showTtsDebugLog, setShowTtsDebugLog] = useState(false);
  const [learningSpreadsheetUrl, setLearningSpreadsheetUrl] = useState("");
  const [wikiLinkWebSearch, setWikiLinkWebSearch] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const loadVoices = () => {
        const voices = window.speechSynthesis.getVoices();
        const jaVoices = voices.filter(v => v.lang.startsWith("ja") || v.lang.includes("JP"));
        setDeviceVoices(jaVoices.length > 0 ? jaVoices : voices);
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setApiKey(localStorage.getItem("cn_gemini_key") || "");
      setTtsApiKey(localStorage.getItem("cn_gcp_tts_key") || "");
      setTtsSpeed(localStorage.getItem("cn_tts_speed") || "1.2");
      setTtsSummaryOnly(localStorage.getItem("cn_tts_summary_only") === "true");
      setTtsContinuousExtracted(localStorage.getItem("cn_tts_continuous_extracted") === "true");
      setUseDeviceSpeech(localStorage.getItem("cn_use_device_speech") === "true");
      setSelectedVoiceURI(localStorage.getItem("cn_selected_voice_uri") || "");
      setNoKeepAlive(localStorage.getItem("cn_debug_no_keepalive") === "1");
      setShowTtsDebugLog(localStorage.getItem("cn_show_tts_log") === "true");
      setLearningSpreadsheetUrl(localStorage.getItem("cn_learning_spreadsheet_url") || "");
      setWikiLinkWebSearch(localStorage.getItem("cn_wikilink_web_search") !== "false");
      let m = localStorage.getItem("cn_gemini_model") || "gemini-2.5-flash"; setModel(m);
      setTemp(localStorage.getItem("cn_gemini_temp") || "0.1");
      setTokens(localStorage.getItem("cn_gemini_tokens") || "1024");
      setOptimizeTokens(localStorage.getItem("cn_optimize_api_tokens") !== "false");
      setMaxCandidates(localStorage.getItem("cn_max_candidates_limit") || "20");
      setMaxContentLength(localStorage.getItem("cn_max_content_length") || "2500");
      
      setFilterStart(localStorage.getItem("cn_filter_start_date") || "");
      setFilterEnd(localStorage.getItem("cn_filter_end_date") || "");
    }
  }, [isOpen]);

  const handleSave = () => {
    if (apiKey.trim()) {
      localStorage.setItem("cn_gemini_key", apiKey.trim());
    } else {
      localStorage.removeItem("cn_gemini_key");
    }

    if (ttsApiKey.trim()) {
      localStorage.setItem("cn_gcp_tts_key", ttsApiKey.trim());
    } else {
      localStorage.removeItem("cn_gcp_tts_key");
    }

    if (learningSpreadsheetUrl.trim()) {
      localStorage.setItem("cn_learning_spreadsheet_url", learningSpreadsheetUrl.trim());
    } else {
      localStorage.removeItem("cn_learning_spreadsheet_url");
    }

    localStorage.setItem("cn_tts_speed", ttsSpeed);
    localStorage.setItem("cn_tts_summary_only", ttsSummaryOnly ? "true" : "false");
    localStorage.setItem("cn_tts_continuous_extracted", ttsContinuousExtracted ? "true" : "false");
    localStorage.setItem("cn_use_device_speech", useDeviceSpeech ? "true" : "false");
    localStorage.setItem("cn_selected_voice_uri", selectedVoiceURI);
    localStorage.setItem("cn_debug_no_keepalive", noKeepAlive ? "1" : "0");
    localStorage.setItem("cn_show_tts_log", showTtsDebugLog ? "true" : "false");
    localStorage.setItem("cn_wikilink_web_search", wikiLinkWebSearch ? "true" : "false");
    localStorage.setItem("cn_gemini_model", model);
    localStorage.setItem("cn_gemini_temp", temp);
    localStorage.setItem("cn_gemini_tokens", tokens);
    localStorage.setItem("cn_optimize_api_tokens", optimizeTokens ? "true" : "false");
    localStorage.setItem("cn_max_candidates_limit", maxCandidates);
    localStorage.setItem("cn_max_content_length", maxContentLength);

    if (filterStart) {
      localStorage.setItem("cn_filter_start_date", filterStart);
    } else {
      localStorage.removeItem("cn_filter_start_date");
    }

    if (filterEnd) {
      localStorage.setItem("cn_filter_end_date", filterEnd);
    } else {
      localStorage.removeItem("cn_filter_end_date");
    }

    onFilterChange(filterStart, filterEnd);
    onSaveToast("設定を保存しました ✦");
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-[#00000080] z-[200] flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-[var(--surface)] border border-[var(--border2)] rounded-xl p-6 w-[360px] max-w-full shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto gap-4 animate-[fadeIn_0.15s_ease-out]">
        <div>
          <div className="text-base font-bold text-[var(--bright)] flex items-center gap-2">
            <span>✦</span> Gemini AI 設定
          </div>
          <p className="text-xs text-[var(--subtle)] mt-1.5 leading-relaxed">
            APIキーを設定すると、ノートの内容を自動解析してキーワード抽出、要約、関連ノート提案ができます。
          </p>
        </div>

        <div>
          <label className="text-[11px] text-[var(--subtle)] font-bold block mb-1">Gemini API キー (解析用)</label>
          <input
            className="w-full font-mono text-xs p-2.5 bg-[var(--bg)] border border-[var(--border2)] rounded-md text-[var(--text)] outline-none focus:border-[var(--purple)] transition-all"
            type="password"
            placeholder="AIzaSy..."
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </div>

        <div>
          <label className="text-[11px] text-[var(--subtle)] font-bold block mb-1">学習用スプレッドシートURL</label>
          <input
            className="w-full font-mono text-xs p-2.5 bg-[var(--bg)] border border-[var(--border2)] rounded-md text-[var(--text)] outline-none focus:border-[var(--purple)] transition-all"
            type="url"
            placeholder="https://docs.google.com/spreadsheets/d/..."
            value={learningSpreadsheetUrl}
            onChange={(e) => setLearningSpreadsheetUrl(e.target.value)}
          />
          <p className="text-[10px] text-[var(--subtle)] mt-1 leading-relaxed">
            問題・解答・復習履歴を保存するスプレッドシートを指定してください。ノート用とは別のファイルを使用します。
          </p>
        </div>

        <div>
          <label className="text-[11px] text-[var(--subtle)] font-bold block mb-1">Google Cloud API キー (音声TTS用)</label>
          <input
            className={`w-full font-mono text-xs p-2.5 bg-[var(--bg)] border border-[var(--border2)] rounded-md text-[var(--text)] outline-none focus:border-[var(--purple)] transition-all mb-2 ${
              useDeviceSpeech ? "opacity-60" : ""
            }`}
            type="password"
            placeholder={useDeviceSpeech ? "端末標準音声が有効なため入力不要です" : "AIzaSy..."}
            value={ttsApiKey}
            onChange={(e) => setTtsApiKey(e.target.value)}
          />

          {/* 端末（スマホやWindows）の標準音声機能を使用するチェックボックス */}
          <div className="bg-[var(--bg)] border border-[var(--border2)] rounded-lg p-2.5 mb-3 flex flex-col gap-2">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--purple)] cursor-pointer"
                checked={useDeviceSpeech}
                onChange={(e) => setUseDeviceSpeech(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-[11px] font-bold text-white flex items-center gap-1.5 flex-wrap">
                  スマホやWindowsの標準音声を使用する
                  <span className="text-[9px] bg-green-500/20 text-green-300 border border-green-500/30 px-1.5 py-0.2 rounded font-normal">
                    完全無料・APIキー不要
                  </span>
                  <span className="text-[9px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-1.5 py-0.2 rounded font-normal">
                    消灯・バックグラウンド再生対応
                  </span>
                </span>
                <p className="text-[10px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                  端末内蔵の音声で読み上げます。再生中は自動スリープを防止します（※スマホの物理電源ボタンで完全に画面ロックするとOSの省電力仕様により音声が停止するため、暗くして聴く場合は電源ボタンを押さず画面を伏せるか輝度を下げてご利用ください）。
                </p>
              </div>
            </label>

            {useDeviceSpeech && (
              <div className="mt-1 pt-2 border-t border-[var(--border2)] flex flex-col gap-1.5 animate-[fadeIn_0.15s_ease-out]">
                <div className="flex justify-between items-center text-[10px] text-[var(--subtle)] font-bold">
                  <span>端末の音声（ボイス）</span>
                  <span className="text-[9px] text-[var(--purple)] font-normal">
                    {deviceVoices.length > 0 ? `${deviceVoices.length}個の音声を検出` : "標準音声"}
                  </span>
                </div>
                {deviceVoices.length > 0 ? (
                  <select
                    value={selectedVoiceURI}
                    onChange={(e) => setSelectedVoiceURI(e.target.value)}
                    className="w-full text-xs p-1.5 bg-[var(--surface)] border border-[var(--border2)] rounded text-[var(--text)] outline-none focus:border-[var(--purple)] cursor-pointer"
                  >
                    <option value="">自動選択（システムの標準日本語音声）</option>
                    {deviceVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} {v.lang ? `(${v.lang})` : ""} {v.default ? "★標準" : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-[10px] text-gray-400 italic">
                    端末内蔵の標準音声エンジンを使用します。
                  </p>
                )}

                {/* トラブルシューティング（Android音声競合対策） */}
                <div className="mt-2 pt-2 border-t border-[var(--border2)] flex flex-col gap-1.5">
                  <label className="flex items-start gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-amber-500 cursor-pointer"
                      checked={noKeepAlive}
                      onChange={(e) => setNoKeepAlive(e.target.checked)}
                    />
                    <div className="flex-1">
                      <span className="text-[10.5px] font-semibold text-amber-200">
                        キープアライブ（無音音声）を無効化する
                      </span>
                      <p className="text-[9.5px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                        一部のAndroid端末では、バックグラウンド維持用の無音オーディオとTTSエンジンが音声フォーカス競合を起こし「synthesis-failed」になる場合があります。エラーが出る場合はチェックを入れて保存してください。
                      </p>
                    </div>
                  </label>

                  {/* 外部テスト & 切り分けリンク */}
                  <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--subtle)] pt-1 border-t border-[var(--border2)]/50">
                    <a
                      href="https://mdn.github.io/dom-examples/web-speech-api/speech-synthesiser/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-400 hover:underline flex items-center gap-1"
                    >
                      <span>🔗 MDN公式Web Speechデモでテスト</span>
                    </a>
                    {typeof window !== "undefined" && window.self !== window.top && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-400 hover:underline flex items-center gap-1"
                      >
                        <span>↗ 別タブで開く（iframe制限解除）</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
          {/* 【要約】セクションのみ読み上げる設定チェックボックス */}
          <div className="mb-3 pt-2 border-t border-[var(--border2)]">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--purple)] cursor-pointer"
                checked={ttsSummaryOnly}
                onChange={(e) => setTtsSummaryOnly(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-[11px] font-bold text-white block">
                  【要約】の下の文のみを読み上げる
                </span>
                <p className="text-[10px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                  有効にすると、記事内の【要約】と記載のある箇所から次の【】（【具体的数値・事実】など）の手前までの文面のみを読み上げます。
                </p>
              </div>
            </label>
          </div>

          {/* 抽出した記事を連続的に音声出力する設定チェックボックス */}
          <div className="mb-3 pt-2 border-t border-[var(--border2)]">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--purple)] cursor-pointer"
                checked={ttsContinuousExtracted}
                onChange={(e) => setTtsContinuousExtracted(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-[11px] font-bold text-white block">
                  抽出した記事を連続的に音声出力する
                </span>
                <p className="text-[10px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                  有効にすると、検索・日付・深掘り評価などで抽出した全記事を対象に、フォルダを跨いで連続で音声出力します。チェックを外すと従来通り現在のフォルダ内のみ連続再生します。
                </p>
              </div>
            </label>
          </div>

          <label className="text-[11px] text-[var(--subtle)] font-bold flex justify-between mb-1">
            <span>読み上げ速度</span>
            <span className="font-mono text-[var(--purple)]">{ttsSpeed}x</span>
          </label>
          <input
            type="range"
            min="0.8"
            max="2.0"
            step="0.1"
            value={ttsSpeed}
            onChange={(e) => setTtsSpeed(e.target.value)}
            className="w-full accent-[var(--purple)] cursor-pointer"
          />

          {/* 音声欄の最下段：端末音声デバッグ・エラーログ表の表示制御チェックボックス */}
          <div className="mt-3 pt-2.5 border-t border-[var(--border2)]">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--purple)] cursor-pointer"
                checked={showTtsDebugLog}
                onChange={(e) => setShowTtsDebugLog(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                  端末音声デバッグ・エラーログ表を表示する
                </span>
                <p className="text-[10px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                  画面右下に表示される音声ログコンソール表（再生詳細・エラー履歴）の表示／非表示を制御します。チェックを外すとログ表は非表示になります。
                </p>
              </div>
            </label>
          </div>
          <div className="mt-2.5 bg-[rgba(163,113,247,0.04)] border border-[rgba(163,113,247,0.15)] rounded-lg p-2.5 flex flex-col gap-2">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--purple)] cursor-pointer"
                checked={optimizeTokens}
                onChange={(e) => setOptimizeTokens(e.target.checked)}
              />
              <div className="flex-1">
                <span className="text-[11px] font-bold text-white flex items-center gap-1">
                  トークン消費削減モード (🚀推奨)
                </span>
                <p className="text-[9px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                  グラフ分析時に、全ノートの本文を丸ごと送信する代わりにタイトル・タグ・キーワードなどの圧縮メタデータのみを送信し、API消費量を最大90%削減します。
                </p>
              </div>
            </label>

            <div className="mt-2 pt-2.5 border-t border-[rgba(163,113,247,0.15)] flex flex-col gap-2.5">
              <div>
                <div className="flex justify-between items-center text-[10px] font-bold text-gray-300">
                  <span>候補ノートの提示数上限 (10〜100)</span>
                  <span className="font-mono text-[var(--purple)] font-bold">{maxCandidates} 件</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="100"
                  step="5"
                  className="w-full cursor-pointer accent-[var(--purple)] mt-1"
                  value={maxCandidates}
                  onChange={(e) => setMaxCandidates(e.target.value)}
                />
                <p className="text-[8px] text-[var(--muted)] leading-tight mt-0.5">
                  値が小さいほどAPI送信トークンを大きく節約できます（通常は20〜30件で十分です）。
                </p>
              </div>

              <div>
                <div className="flex justify-between items-center text-[10px] font-bold text-gray-300">
                  <span>解析本文の最大文字数上限</span>
                  <span className="font-mono text-[var(--purple)] font-bold">{maxContentLength} 文字</span>
                </div>
                <input
                  type="range"
                  min="500"
                  max="10000"
                  step="500"
                  className="w-full cursor-pointer accent-[var(--purple)] mt-1"
                  value={maxContentLength}
                  onChange={(e) => setMaxContentLength(e.target.value)}
                />
                <p className="text-[8px] text-[var(--muted)] leading-tight mt-0.5">
                  長文を自動圧縮・切り詰め、不要なコードブロックや表を除去してトークン量を削減します。
                </p>
              </div>
            </div>
          </div>
        </div>

        <div>
          <label className="text-[11px] text-[var(--subtle)] font-bold block mb-1">モデル選択</label>
          <select
            className="w-full text-xs p-2.5 bg-[var(--bg)] border border-[var(--border2)] rounded-md text-[var(--text)] outline-none focus:border-[var(--purple)] transition-all"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="gemini-2.5-flash">gemini-2.5-flash (推奨・高速高精度)</option>
            <option value="gemini-flash-lite-latest">gemini-flash-lite-latest (超軽量・省コスト)</option>
            <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite (軽量最新)</option>
            <option value="gemini-2.0-flash-lite">gemini-2.0-flash-lite (軽量)</option>
            <option value="gemini-2.0-flash">gemini-2.0-flash</option>
            <option value="gemini-1.5-flash">gemini-1.5-flash</option>
            <option value="gemini-flash-latest">gemini-flash-latest</option>
            <option value="gemini-pro-latest">gemini-pro-latest</option>
          </select>
        </div>

        <div>
          <div className="flex justify-between items-center mb-1 text-[11px] text-[var(--subtle)] font-semibold">
            <span>Temperature (0.0〜1.4)</span>
            <span className="font-mono text-[var(--text)]">{temp}</span>
          </div>
          <input
            type="range"
            min="0"
            max="1.4"
            step="0.1"
            className="w-full cursor-pointer accent-[var(--purple)]"
            value={temp}
            onChange={(e) => setTemp(e.target.value)}
          />
        </div>

        <div>
          <div className="flex justify-between items-center mb-1 text-[11px] text-[var(--subtle)] font-semibold">
            <span>最大文字数 (Tokens)</span>
            <span className="font-mono text-[var(--text)]">{tokens}</span>
          </div>
          <input
            type="range"
            min="200"
            max="4000"
            step="100"
            className="w-full cursor-pointer accent-[var(--purple)]"
            value={tokens}
            onChange={(e) => setTokens(e.target.value)}
          />
        </div>

        <div className="border-t border-[var(--border)] pt-3.5">
          <div className="p-3 bg-[var(--surface)] border border-[var(--border2)] rounded-lg flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="text-[var(--purple)] font-bold">🔗 GAS同期・シート設定</span>
              <span className="text-[10px] text-[var(--muted)]">「取り込み」ハブに一元化されました</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-[var(--blue)] hover:underline font-medium cursor-pointer"
            >
              📥 取り込みを開く →
            </button>
          </div>
        </div>

        <div className="border-t border-[var(--border)] pt-3.5">
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              className="mt-0.5 accent-[var(--purple)] cursor-pointer"
              checked={wikiLinkWebSearch}
              onChange={(e) => setWikiLinkWebSearch(e.target.checked)}
            />
            <div className="flex-1">
              <span className="text-[11px] font-bold text-white block">
                存在しないリンクのタップ時にネット検索を行う
              </span>
              <p className="text-[10px] text-[var(--subtle)] mt-0.5 leading-relaxed">
                有効（デフォルト）の場合、アプリ内にまだノートがないリンクをタップするとGoogle検索を別タブで開きます。チェックを外すと従来通り新記事作成となります。
              </p>
            </div>
          </label>
        </div>

        <div className="border-t border-[var(--border)] pt-3.5">
          <label className="text-[11px] text-[var(--subtle)] font-bold block mb-2">📅 記事・グラフの日付フィルター範囲</label>
          <div className="flex gap-2.5">
            <div className="flex-1">
              <span className="text-[10px] text-[var(--muted)]">開始日</span>
              <input
                type="date"
                className="w-full text-xs p-2 mt-1 bg-[var(--bg)] border border-[var(--border2)] rounded-md text-[var(--text)] outline-none focus:border-[var(--purple)] transition-all"
                value={filterStart}
                onChange={(e) => setFilterStart(e.target.value)}
              />
            </div>
            <div className="flex-1">
              <span className="text-[10px] text-[var(--muted)]">終了日</span>
              <input
                type="date"
                className="w-full text-xs p-2 mt-1 bg-[var(--bg)] border border-[var(--border2)] rounded-md text-[var(--text)] outline-none focus:border-[var(--purple)] transition-all"
                value={filterEnd}
                onChange={(e) => setFilterEnd(e.target.value)}
              />
            </div>
          </div>
        </div>

        <a
          href="https://aistudio.google.com/app/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] text-[var(--blue)] hover:underline self-start"
        >
          → Google AI Studio でAPIキーを取得する (無料)
        </a>

        <div className="flex gap-2 justify-end border-t border-[var(--border2)] pt-4 mt-1">
          <button
            className="text-xs text-[var(--subtle)] border border-[var(--border2)] hover:bg-[var(--border)] p-2 px-4 rounded-md cursor-pointer font-medium transition-colors"
            onClick={onClose}
          >
            キャンセル
          </button>
          <button
            className="text-xs text-[var(--blue)] border border-[var(--border2)] hover:bg-[rgba(88,166,255,0.08)] p-2 px-4 rounded-md cursor-pointer font-semibold transition-colors"
            onClick={() => {
              onPromptOpen();
            }}
          >
            📝 プロンプト
          </button>
          <button
            className="text-xs text-[var(--purple)] bg-[#a371f715] border border-[#a371f744] hover:bg-[#a371f725] p-2 px-5 rounded-md cursor-pointer font-bold transition-all"
            onClick={handleSave}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
