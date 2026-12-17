import React, { useMemo, useState } from 'react';
import {
  Plus,
  Play,
  Trophy,
  Pencil,
  Trash2,
  Swords,
  BarChart3,
  Calendar,
  Upload,
  Share2,
  Radio,
  Clock,
  TrendingUp,
  History
} from 'lucide-react';
import { ArmyRoster } from '../../types/roster';
import { MissionDeckData, SavedGame } from '../../types/playNow';
import { computeGameTotals, formatDurationLabel, sanitizeGameDuration, sortSavedGamesByDateDesc } from '../../utils/playNowStorage';
import { PlayNowExportModal, PlayNowImportModal } from './PlayNowShareModal';
import { PlayNowJoinLiveModal } from './PlayNowLiveModal';
import { PlayNowAnalytics } from './PlayNowAnalytics';
import { useBackNavigation } from '../../utils/backNavigation';

interface PlayNowHistoryProps {
  deck: MissionDeckData;
  rosters: ArmyRoster[];
  activeGame: SavedGame | null;
  savedGames: SavedGame[];
  onStartNewGame: () => void;
  onJoinLiveGame: (game: SavedGame) => void;
  onResumeActiveGame: () => void;
  onDiscardActiveGame: () => void;
  onViewResults: (game: SavedGame) => void;
  onEditSavedGame: (game: SavedGame) => void;
  onDeleteSavedGame: (gameId: string) => void;
  onImportGame: (game: SavedGame) => void;
  onExitToArmies: () => void;
}

function formatGameDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  } catch {
    return '';
  }
}

export const PlayNowHistory: React.FC<PlayNowHistoryProps> = ({
  deck,
  rosters,
  activeGame,
  savedGames,
  onStartNewGame,
  onJoinLiveGame,
  onResumeActiveGame,
  onDiscardActiveGame,
  onViewResults,
  onEditSavedGame,
  onDeleteSavedGame,
  onImportGame
}) => {
  const [activeTab, setActiveTab] = useState<'games' | 'analytics'>('games');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDiscardActive, setConfirmDiscardActive] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [joinLiveOpen, setJoinLiveOpen] = useState(false);
  const [exportGame, setExportGame] = useState<SavedGame | null>(null);

  useBackNavigation(activeTab === 'analytics', () => setActiveTab('games'));

  useBackNavigation(importModalOpen, () => setImportModalOpen(false));
  useBackNavigation(joinLiveOpen, () => setJoinLiveOpen(false));
  useBackNavigation(exportGame !== null, () => setExportGame(null));

  const sortedGames = useMemo(() => sortSavedGamesByDateDesc(savedGames), [savedGames]);

  const activeTotals = activeGame ? computeGameTotals(activeGame) : null;

  // Compute summary stats for completed games
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let totalPlayerVp = 0;
  for (const g of savedGames) {
    const t = g.finalScores || computeGameTotals(g);
    totalPlayerVp += t.playerTotal;
    if (t.winner === 'player') wins++;
    else if (t.winner === 'opponent') losses++;
    else draws++;
  }
  const avgVp = savedGames.length > 0 ? Math.round(totalPlayerVp / savedGames.length) : 0;

  return (
    <div className="space-y-4 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <h1 className="font-warhammer text-lg sm:text-xl font-extrabold text-theme-text">
          Play Now
        </h1>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setJoinLiveOpen(true)}
            className="btn-theme-secondary flex-1 sm:flex-none px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
            title="Join a linked live game"
          >
            <Radio className="w-3.5 h-3.5 text-emerald-400" />
            <span>Join Live</span>
          </button>
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="btn-theme-secondary px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
            title="Import a shared game"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onStartNewGame}
            className="btn-theme-primary flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>New Game</span>
          </button>
        </div>
      </div>

      {/* Games / Analytics Toggle Tabs */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-theme-surface border border-theme-border-subtle">
        <button
          type="button"
          onClick={() => setActiveTab('games')}
          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === 'games'
              ? 'bg-theme-accent text-white shadow-sm'
              : 'text-theme-text-muted hover:text-theme-text'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Games ({savedGames.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === 'analytics'
              ? 'bg-theme-accent text-white shadow-sm'
              : 'text-theme-text-muted hover:text-theme-text'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5" />
          <span>Analytics</span>
        </button>
      </div>

      {activeTab === 'analytics' ? (
        <PlayNowAnalytics deck={deck} savedGames={savedGames} />
      ) : (
        <>
      {/* Ongoing Active Battle Card */}
      {activeGame && activeTotals && (
        <div className="rounded-2xl border border-amber-500/45 bg-gradient-to-br from-amber-950/30 via-theme-surface to-theme-surface p-4 space-y-3 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-amber-300">
                Ongoing Game • Round {activeGame.currentRound}
              </span>
              {activeGame.liveSync && (
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                  LIVE • {activeGame.liveSync.roomCode}
                </span>
              )}
            </div>
            <span className="text-[11px] text-theme-text-muted">
              {formatGameDate(activeGame.updatedAt || activeGame.createdAt)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-mono text-base sm:text-lg font-extrabold">
                <span className="text-sky-300 truncate">{activeGame.player.name}</span>
                <span className="text-sky-200">{activeTotals.playerTotal}</span>
                <span className="text-theme-text-muted text-xs">–</span>
                <span className="text-rose-200">{activeTotals.opponentTotal}</span>
                <span className="text-rose-300 truncate">{activeGame.opponent.name}</span>
              </div>
              <p className="text-xs text-theme-text-muted truncate mt-0.5">
                {activeGame.player.factionName} vs {activeGame.opponent.factionName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onResumeActiveGame}
              className="btn-theme-primary flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume Battle</span>
            </button>

            {confirmDiscardActive ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardActive(false);
                    onDiscardActiveGame();
                  }}
                  className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
                >
                  Confirm Discard
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDiscardActive(false)}
                  className="btn-theme-secondary px-2.5 py-2 rounded-xl text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDiscardActive(true)}
                className="btn-theme-secondary px-3 py-2 rounded-xl text-xs font-semibold text-theme-text-muted hover:text-red-400 flex items-center gap-1"
                title="Discard ongoing game"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Discard</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Career Stats Bar (when there are saved games) */}
      {savedGames.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-theme-border-subtle bg-theme-surface px-3 py-2.5 text-center">
            <div className="text-lg font-mono font-extrabold text-theme-text">{savedGames.length}</div>
            <div className="text-[10px] uppercase tracking-wider text-theme-text-muted">Games</div>
          </div>
          <div className="rounded-xl border border-theme-border-subtle bg-theme-surface px-3 py-2.5 text-center">
            <div className="text-lg font-mono font-extrabold text-theme-text">
              <span className="text-emerald-400">{wins}</span>
              <span className="text-theme-text-muted mx-0.5">-</span>
              <span className="text-rose-400">{losses}</span>
              {draws > 0 && (
                <>
                  <span className="text-theme-text-muted mx-0.5">-</span>
                  <span className="text-amber-300">{draws}</span>
                </>
              )}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-theme-text-muted">Record</div>
          </div>
          <div className="rounded-xl border border-theme-border-subtle bg-theme-surface px-3 py-2.5 text-center">
            <div className="text-lg font-mono font-extrabold text-sky-300">{avgVp}</div>
            <div className="text-[10px] uppercase tracking-wider text-theme-text-muted">Avg VP</div>
          </div>
        </div>
      )}

      {/* Previous Games List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-mono uppercase tracking-wider font-bold text-theme-text-muted">
            Previous Games
          </h2>
        </div>

        {savedGames.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-theme-border bg-theme-surface/60 p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-theme-card border border-theme-border-subtle flex items-center justify-center mx-auto text-theme-text-muted">
              <Swords className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-theme-text">No previous games yet</p>
              <p className="text-xs text-theme-text-muted max-w-xs mx-auto">
                Completed battles will appear here so you can review results, inspect round breakdowns, or edit scores.
              </p>
            </div>
            <button
              type="button"
              onClick={onStartNewGame}
              className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Start Your First Game</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sortedGames.map((game) => {
              const totals = game.finalScores || computeGameTotals(game);
              const layout = deck.layouts.find((l) => l.id === game.layoutId);
              const isWin = totals.winner === 'player';
              const isLoss = totals.winner === 'opponent';
              const badgeClass = isWin
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : isLoss
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-300';
              const badgeText = isWin ? 'Win' : isLoss ? 'Loss' : 'Draw';

              return (
                <div
                  key={game.id}
                  className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-3.5 sm:p-4 space-y-3 shadow-sm hover:border-theme-border transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-md border ${badgeClass}`}>
                          {badgeText}
                        </span>
                        <span className="text-[11px] text-theme-text-muted inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatGameDate(game.completedAt || game.updatedAt || game.createdAt)}
                        </span>
                        {sanitizeGameDuration(game.durationSeconds) !== undefined && (
                          <span className="text-[11px] text-theme-text-muted inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatDurationLabel(sanitizeGameDuration(game.durationSeconds))}
                          </span>
                        )}
                        {layout && (
                          <span className="text-[11px] text-theme-text-muted">
                            • Layout {layout.letter}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap font-mono text-sm sm:text-base font-extrabold">
                        <span className="text-sky-300">{game.player.name}</span>
                        <span className="px-2 py-0.5 rounded-lg bg-sky-950/50 border border-sky-500/35 text-sky-200">
                          {totals.playerTotal}
                        </span>
                        <span className="text-theme-text-muted text-xs">–</span>
                        <span className="px-2 py-0.5 rounded-lg bg-rose-950/50 border border-rose-500/35 text-rose-200">
                          {totals.opponentTotal}
                        </span>
                        <span className="text-rose-300">{game.opponent.name}</span>
                      </div>

                      <p className="text-xs text-theme-text-muted truncate">
                        {game.player.factionName} vs {game.opponent.factionName}
                      </p>
                    </div>

                    {isWin && <Trophy className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />}
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-theme-border-subtle">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onViewResults(game)}
                        className="btn-theme-primary px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Results</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditSavedGame(game)}
                        className="btn-theme-secondary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExportGame(game)}
                        className="btn-theme-secondary px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                        title="Export / share game"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Share</span>
                      </button>
                    </div>

                    {confirmDeleteId === game.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteSavedGame(game.id);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-theme-secondary px-2 py-1.5 rounded-xl text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(game.id)}
                        className="p-1.5 rounded-lg text-theme-text-muted hover:text-red-400 transition-colors"
                        title="Delete game"
                        aria-label="Delete game"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}

      <PlayNowExportModal game={exportGame} onClose={() => setExportGame(null)} />
      <PlayNowImportModal
        isOpen={importModalOpen}
        deck={deck}
        onClose={() => setImportModalOpen(false)}
        onImportGame={onImportGame}
      />
      <PlayNowJoinLiveModal
        isOpen={joinLiveOpen}
        onClose={() => setJoinLiveOpen(false)}
        rosters={rosters}
        onJoinedGame={onJoinLiveGame}
      />
    </div>
  );
};
