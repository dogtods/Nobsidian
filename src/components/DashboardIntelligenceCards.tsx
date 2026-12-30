import React, { useMemo } from "react";
import { ArrowRight, BookOpen, Brain, Compass, GitBranch, Map as MapIcon, Network, Sparkles, Target } from "lucide-react";
import { DeepDivePriority, LearningQuestion, Note, ReviewState } from "../types";
import { CausalLink, computeWeeklyCausalDiffs, DUMMY_CAUSAL_LINKS, migrateLinks } from "../utils/causalDiffUtils";
import { getStoredAnalyses, getStoredDecisions, getStoredReviews } from "../utils/deepDiveUtils";

interface DashboardIntelligenceCardsProps {
  notes: Note[];
  deepDivePriorityMap: { [noteId: string]: DeepDivePriority };
  refreshToken: string;
  onOpenCausalDiff: (focusTitle?: string | null, initialTab?: "all-weeks" | "network" | "external" | "lag") => void;
  onOpenCausalMap: (links: CausalLink[]) => void;
  onOpenLearningModal: () => void;
  onOpenDeepDiveForNote: (noteId: string) => void;
  onFilterSidebarByDeepDive: (priority: "all" | DeepDivePriority) => void;
}

export default function DashboardIntelligenceCards({
  notes,
  deepDivePriorityMap,
  refreshToken,
  onOpenCausalDiff,
  onOpenCausalMap,
  onOpenLearningModal,
  onOpenDeepDiveForNote,
  onFilterSidebarByDeepDive,
}: DashboardIntelligenceCardsProps) {
  // 1. 因果リンクデータの集計
  const causalSummary = useMemo(() => {
    let links: CausalLink[] = [];
    let isSample = false;
    try {
      const saved = localStorage.getItem("cn_causal_links_cache");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          links = migrateLinks(parsed);
        }
      }
    } catch {
      // ignore storage parse error
    }

    if (links.length === 0) {
      links = DUMMY_CAUSAL_LINKS;
      isSample = true;
    }

    const weeklyGroups = computeWeeklyCausalDiffs(links);
    const latestWeek = weeklyGroups[0];
    const nodeSet = new Set<string>();
    let inferredCount = 0;

    links.forEach((l) => {
      if (l.source) nodeSet.add(l.source);
      if (l.target) nodeSet.add(l.target);
      if (l.detailedInference && l.detailedInference.trim().length > 0) {
        inferredCount++;
      }
    });

    const previewLinks = (latestWeek?.links || links).slice(0, 3);

    return {
      links,
      isSample,
      totalCount: links.length,
      nodeCount: nodeSet.size,
      inferredCount,
      latestWeekLabel: latestWeek?.weekLabel || "",
      latestNewCount: latestWeek?.newLinks.length || 0,
      previewLinks,
    };
  }, [refreshToken]);

  // 2. 学習・復習データの集計
  const learningSummary = useMemo(() => {
    let savedQuestions: LearningQuestion[] = [];
    let reviewStates: Record<string, ReviewState> = {};
    let folderUnmasteredWords: Record<string, Record<string, boolean>> = {};
    let incorrectOrHard: Array<{
      questionId: string;
      questionText: string;
      noteTitle: string;
      folder: string;
      rating: number;
      isCorrect: boolean;
      reviewedAt: number;
    }> = [];

    try {
      const qRaw = localStorage.getItem("cn_learning_cached_questions");
      if (qRaw) {
        const parsed = JSON.parse(qRaw);
        if (Array.isArray(parsed)) savedQuestions = parsed;
      }
    } catch {}

    try {
      const rRaw = localStorage.getItem("cn_learning_cached_review_states");
      if (rRaw) {
        const parsed = JSON.parse(rRaw);
        if (parsed && typeof parsed === "object") reviewStates = parsed;
      }
    } catch {}

    try {
      const uRaw = localStorage.getItem("cn_learning_folder_unmastered_words");
      if (uRaw) {
        const parsed = JSON.parse(uRaw);
        if (parsed && typeof parsed === "object") folderUnmasteredWords = parsed;
      }
    } catch {}

    try {
      const hRaw = localStorage.getItem("cn_learning_incorrect_or_hard_questions");
      if (hRaw) {
        const parsed = JSON.parse(hRaw);
        if (Array.isArray(parsed)) incorrectOrHard = parsed;
      }
    } catch {}

    const todayStr = new Date().toISOString().split("T")[0];
    let masteredCount = 0;
    let dueCount = 0;

    savedQuestions.forEach((q) => {
      const st = reviewStates[q.id];
      const isMastered = q.status === "mastered" || st?.masteryLevel === "mastered";
      if (isMastered) {
        masteredCount++;
        return;
      }
      if (!st || !st.nextReviewDate || !st.lastReviewedAt || (st.totalReviews || 0) === 0 || st.masteryLevel === "new") {
        dueCount++;
      } else if (st.nextReviewDate <= todayStr) {
        dueCount++;
      }
    });

    let totalReviewsSum = 0;
    let correctCountSum = 0;
    Object.values(reviewStates).forEach((st) => {
      totalReviewsSum += st.totalReviews || 0;
      correctCountSum += st.correctCount || 0;
    });
    const accuracy = totalReviewsSum > 0 ? Math.round((correctCountSum / totalReviewsSum) * 100) : null;

    const unmasteredTerms: { folder: string; term: string }[] = [];
    Object.entries(folderUnmasteredWords).forEach(([folder, wordsMap]) => {
      if (wordsMap && typeof wordsMap === "object") {
        Object.entries(wordsMap).forEach(([term, isActive]) => {
          if (isActive) unmasteredTerms.push({ folder, term });
        });
      }
    });

    const recentHard = incorrectOrHard
      .slice()
      .sort((a, b) => (b.reviewedAt || 0) - (a.reviewedAt || 0))
      .slice(0, 2);

    return {
      totalQuestions: savedQuestions.length,
      masteredCount,
      dueCount,
      accuracy,
      unmasteredCount: unmasteredTerms.length,
      unmasteredPreview: unmasteredTerms.slice(0, 5),
      hardCount: incorrectOrHard.length,
      recentHard,
    };
  }, [refreshToken]);

  // 3. 深掘り判定・分析データの集計
  const deepDiveSummary = useMemo(() => {
    const decisions = getStoredDecisions();
    const analyses = getStoredAnalyses();
    const reviews = getStoredReviews();

    const noteById = new Map<string, Note>();
    notes.forEach((n) => noteById.set(n.id, n));

    let high = 0;
    let medium = 0;
    let low = 0;

    notes.forEach((n) => {
      const p = deepDivePriorityMap[n.id];
      if (p === "high") high++;
      else if (p === "medium") medium++;
      else if (p === "low") low++;
    });

    const priorityRank: Record<DeepDivePriority, number> = { high: 0, medium: 1, low: 2 };
    const topDecisions = decisions
      .filter((d) => noteById.has(d.articleId))
      .slice()
      .sort((a, b) => {
        const rankDiff = (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
        if (rankDiff !== 0) return rankDiff;
        return (b.decisionDate || "").localeCompare(a.decisionDate || "");
      })
      .slice(0, 3);

    const fallbackNotes =
      topDecisions.length === 0
        ? notes
            .filter((n) => n.content && n.content.trim().length >= 30)
            .slice(0, 3)
        : [];

    const primaryLaunchNoteId = topDecisions[0]?.articleId || fallbackNotes[0]?.id || notes[0]?.id || null;

    return {
      high,
      medium,
      low,
      screenedTotal: high + medium + low,
      analysesCount: analyses.length,
      reviewsCount: reviews.length,
      topDecisions,
      fallbackNotes,
      primaryLaunchNoteId,
    };
  }, [notes, deepDivePriorityMap, refreshToken]);

  const priorityBadgeStyle = (priority: DeepDivePriority) => {
    if (priority === "high") {
      return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    }
    if (priority === "medium") {
      return "bg-amber-500/20 text-amber-300 border-amber-500/40";
    }
    return "bg-slate-500/20 text-slate-300 border-slate-500/40";
  };

  const priorityLabel = (priority: DeepDivePriority) => {
    if (priority === "high") return "HIGH";
    if (priority === "medium") return "MID";
    return "LOW";
  };

  return (
    <>
      {/* CARD A: 因果リンク・推論分析 (col-span-4) */}
      <div className="md:col-span-4 group hover:border-amber-500/40 bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 flex flex-col justify-between min-h-[260px]">
        <div>
          <div className="flex justify-between items-start">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-amber-400 tracking-wider uppercase">Causal Links</span>
                {causalSummary.isSample && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                    サンプル
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold text-white mt-0.5 flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-amber-400 shrink-0" />
                <span>因果リンク・マップ</span>
              </h2>
            </div>
            <span className="text-xs text-[var(--muted)] font-mono">
              {causalSummary.latestWeekLabel ? causalSummary.latestWeekLabel : "因果関係"}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 my-3 bg-[#0d1117] border border-[#30363d] rounded-lg p-2.5">
            <div>
              <div className="text-[10px] text-[var(--muted)]">総リンク数</div>
              <div className="text-lg font-bold text-white">
                {causalSummary.totalCount}
                {causalSummary.latestNewCount > 0 && (
                  <span className="text-[10px] text-emerald-400 ml-1 font-semibold">+{causalSummary.latestNewCount}</span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--muted)]">事象ノード</div>
              <div className="text-lg font-bold text-amber-300">{causalSummary.nodeCount}</div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--muted)]">AI推論済み</div>
              <div className="text-lg font-bold text-sky-300">{causalSummary.inferredCount}</div>
            </div>
          </div>

          <div className="space-y-1.5 mb-3">
            {causalSummary.previewLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => onOpenCausalDiff(link.source)}
                className="w-full text-left bg-[#0d1117] hover:bg-[#1c2330] border border-[#30363d] hover:border-amber-500/40 rounded-lg p-2 transition-colors cursor-pointer"
                title={link.reason}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-100 truncate">
                  <span className="text-amber-300 truncate max-w-[42%]">{link.source}</span>
                  <ArrowRight className="w-3 h-3 text-gray-500 shrink-0" />
                  <span className="text-sky-300 truncate max-w-[46%]">{link.target}</span>
                </div>
                {link.reason && (
                  <p className="text-[10px] text-gray-400 truncate mt-0.5">{link.reason}</p>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onOpenCausalDiff(null, "all-weeks")}
            className="text-center py-2 px-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-bold rounded-lg cursor-pointer transition-colors flex items-center justify-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">因果分析</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenCausalDiff(null, "network")}
            className="text-center py-2 px-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold rounded-lg cursor-pointer transition-colors flex items-center justify-center gap-1"
            title="インタラクティブ因果ネットワーク図へ切り替え"
          >
            <Network className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">ネットワーク図</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenCausalMap(causalSummary.links)}
            className="text-center py-2 px-1.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 text-[11px] font-bold rounded-lg cursor-pointer transition-colors flex items-center justify-center gap-1"
            title="全画面の俯瞰・探索マップを開く"
          >
            <MapIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">因果マップ</span>
          </button>
        </div>
      </div>

      {/* CARD B: 学習・復習状況 (col-span-4) */}
      <div className="md:col-span-4 group hover:border-indigo-500/40 bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 flex flex-col justify-between min-h-[260px]">
        <div>
          <div className="flex justify-between items-start">
            <div>
              <span className="text-[10px] font-bold text-indigo-400 tracking-wider uppercase">Active Learning</span>
              <h2 className="text-lg font-bold text-white mt-0.5 flex items-center gap-1.5">
                <Brain className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>学習・問題復習</span>
              </h2>
            </div>
            {learningSummary.dueCount > 0 ? (
              <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-bold">
                復習待ち {learningSummary.dueCount}問
              </span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-semibold">
                {learningSummary.totalQuestions > 0 ? "復習完了" : "未作成"}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 my-3 bg-[#0d1117] border border-[#30363d] rounded-lg p-2.5">
            <div>
              <div className="text-[10px] text-[var(--muted)]">今日の問題</div>
              <div className="text-lg font-bold text-indigo-300">{learningSummary.dueCount}</div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--muted)]">習得 / 総問題</div>
              <div className="text-lg font-bold text-white">
                {learningSummary.masteredCount}
                <span className="text-xs text-gray-400 font-normal">/{learningSummary.totalQuestions}</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--muted)]">正答率</div>
              <div className="text-lg font-bold text-emerald-300">
                {learningSummary.accuracy !== null ? `${learningSummary.accuracy}%` : "—"}
              </div>
            </div>
          </div>

          <div className="bg-[#0d1117] border border-[#30363d] rounded-lg p-2.5 mb-3 min-h-[104px] flex flex-col justify-between">
            {learningSummary.unmasteredPreview.length > 0 ? (
              <div>
                <div className="flex items-center justify-between text-[10px] text-gray-400 mb-1.5">
                  <span>未理解・要復習ワード</span>
                  <span className="text-amber-300 font-semibold">{learningSummary.unmasteredCount}語</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {learningSummary.unmasteredPreview.map((item, i) => (
                    <span
                      key={`${item.folder}-${item.term}-${i}`}
                      className="text-[10px] px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-500/30 text-indigo-200 truncate max-w-[140px]"
                      title={`${item.folder}: ${item.term}`}
                    >
                      {item.term}
                    </span>
                  ))}
                </div>
              </div>
            ) : learningSummary.recentHard.length > 0 ? (
              <div>
                <div className="flex items-center justify-between text-[10px] text-gray-400 mb-1.5">
                  <span>直近の要復習問題</span>
                  <span className="text-rose-300 font-semibold">{learningSummary.hardCount}問</span>
                </div>
                <div className="space-y-1">
                  {learningSummary.recentHard.map((q) => (
                    <div key={q.questionId} className="text-[10.5px] text-gray-300 truncate">
                      ・{q.questionText}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-gray-400 leading-relaxed my-auto">
                ノートの内容から確認問題・記述クイズを生成し、間隔反復（SRS）と未理解ワード管理で定着度を高めます。
              </div>
            )}

            <div className="flex items-center justify-between text-[10px] text-gray-500 border-t border-[#30363d]/70 pt-1.5 mt-2">
              <span>要復習ミス履歴: {learningSummary.hardCount}件</span>
              <span>未理解ワード: {learningSummary.unmasteredCount}語</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLearningModal}
          className="w-full text-center py-2 bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 text-indigo-300 text-xs font-bold rounded-lg cursor-pointer transition-colors flex items-center justify-center gap-1.5"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>問題生成・クイズ復習を開く</span>
        </button>
      </div>

      {/* CARD C: 深掘り判定・論点分析 (col-span-4) */}
      <div className="md:col-span-4 group hover:border-rose-500/40 bg-[#161b22] border border-[#30363d] rounded-xl p-5 relative overflow-hidden transition-all duration-300 flex flex-col justify-between min-h-[260px]">
        <div>
          <div className="flex justify-between items-start">
            <div>
              <span className="text-[10px] font-bold text-rose-400 tracking-wider uppercase">Deep Dive Research</span>
              <h2 className="text-lg font-bold text-white mt-0.5 flex items-center gap-1.5">
                <Target className="w-4 h-4 text-rose-400 shrink-0" />
                <span>深掘り判定・論点検証</span>
              </h2>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">
              分析 {deepDiveSummary.analysesCount} / 検証 {deepDiveSummary.reviewsCount}
            </span>
          </div>

          {/* Priority counts */}
          <div className="grid grid-cols-3 gap-2 my-3">
            <button
              type="button"
              onClick={() => onFilterSidebarByDeepDive("high")}
              className="bg-[#0d1117] hover:bg-rose-950/30 border border-[#30363d] hover:border-rose-500/40 rounded-lg p-2 text-left transition-colors cursor-pointer"
              title="優先度 HIGH でサイドバーを絞り込む"
            >
              <div className="text-[10px] text-rose-300 font-semibold">優先度 高</div>
              <div className="text-lg font-bold text-white">{deepDiveSummary.high}</div>
            </button>
            <button
              type="button"
              onClick={() => onFilterSidebarByDeepDive("medium")}
              className="bg-[#0d1117] hover:bg-amber-950/30 border border-[#30363d] hover:border-amber-500/40 rounded-lg p-2 text-left transition-colors cursor-pointer"
              title="優先度 MEDIUM でサイドバーを絞り込む"
            >
              <div className="text-[10px] text-amber-300 font-semibold">優先度 中</div>
              <div className="text-lg font-bold text-white">{deepDiveSummary.medium}</div>
            </button>
            <button
              type="button"
              onClick={() => onFilterSidebarByDeepDive("low")}
              className="bg-[#0d1117] hover:bg-slate-800/40 border border-[#30363d] hover:border-slate-500/40 rounded-lg p-2 text-left transition-colors cursor-pointer"
              title="優先度 LOW でサイドバーを絞り込む"
            >
              <div className="text-[10px] text-slate-300 font-semibold">優先度 低</div>
              <div className="text-lg font-bold text-white">{deepDiveSummary.low}</div>
            </button>
          </div>

          {/* Priority article list or fallback recent articles */}
          <div className="space-y-1.5 mb-3">
            {deepDiveSummary.topDecisions.length > 0 ? (
              deepDiveSummary.topDecisions.map((dec) => (
                <button
                  key={dec.articleId}
                  type="button"
                  onClick={() => onOpenDeepDiveForNote(dec.articleId)}
                  className="w-full text-left bg-[#0d1117] hover:bg-[#1c2330] border border-[#30363d] hover:border-rose-500/40 rounded-lg p-2 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-gray-100 truncate">{dec.articleTitle}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${priorityBadgeStyle(dec.priority)}`}>
                      {priorityLabel(dec.priority)}
                    </span>
                  </div>
                  {(dec.selectionContext || dec.reasonForDeepDive) && (
                    <p className="text-[10px] text-gray-400 truncate mt-0.5">
                      {dec.selectionContext || dec.reasonForDeepDive}
                    </p>
                  )}
                </button>
              ))
            ) : deepDiveSummary.fallbackNotes.length > 0 ? (
              <div className="bg-[#0d1117] border border-[#30363d] rounded-lg p-2.5 space-y-1.5">
                <div className="text-[10px] text-gray-400">まだ深掘り判定がありません（クリックして開始）:</div>
                {deepDiveSummary.fallbackNotes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onOpenDeepDiveForNote(n.id)}
                    className="w-full text-left text-[11px] text-rose-200 hover:text-white flex items-center justify-between gap-2 py-0.5 cursor-pointer"
                  >
                    <span className="truncate">・{n.title}</span>
                    <ArrowRight className="w-3 h-3 shrink-0 text-gray-500" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="bg-[#0d1117] border border-[#30363d] rounded-lg p-3 text-[11px] text-gray-400">
                ノートを取り込むと、深掘り優先度判定・論点分解・予測検証を実行できます。
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={!deepDiveSummary.primaryLaunchNoteId}
          onClick={() => {
            if (deepDiveSummary.primaryLaunchNoteId) {
              onOpenDeepDiveForNote(deepDiveSummary.primaryLaunchNoteId);
            }
          }}
          className="w-full text-center py-2 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold rounded-lg cursor-pointer transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Compass className="w-3.5 h-3.5" />
          <span>{deepDiveSummary.topDecisions.length > 0 ? "最優先記事の深掘りを開く" : "記事を選んで深掘りを開始"}</span>
        </button>
      </div>
    </>
  );
}
