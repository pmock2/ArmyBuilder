import React, { useState, useEffect } from 'react';
import { Loader2, Swords, Play, Trash2 } from 'lucide-react';
import { ArmyRoster } from '../../types/roster';
import { MissionDeckData, SavedGame } from '../../types/playNow';
import {
  loadMissionDeck,
  loadActivePlayNowGame,
  saveActivePlayNowGame,
  saveCompletedGame,
  computeGameTotals
} from '../../utils/playNowStorage';
import { PlayNowSetup } from './PlayNowSetup';
import { PlayNowMissionBoard } from './PlayNowMissionBoard';
import { PlayNowResults } from './PlayNowResults';

interface PlayNowViewProps {
  rosters: ArmyRoster[];
  onAddRoster: (roster: ArmyRoster) => void;
  onExitToArmies: () => void;
  onOpenMyArmyPlayMode?: (rosterId: string) => void;
  autoResume?: boolean;
}

export const PlayNowView: React.FC<PlayNowViewProps> = ({
  rosters,
  onAddRoster,
  onExitToArmies,
  onOpenMyArmyPlayMode,
  autoResume = false
}) => {
  const [deck, setDeck] = useState<MissionDeckData | null>(null);
  const [loadError, setLoadError] = useState<string>('');
  const [activeGame, setActiveGame] = useState<SavedGame | null>(() => loadActivePlayNowGame());
  const [phase, setPhase] = useState<'resume-prompt' | 'setup' | 'playing' | 'results'>(() => {
    const existing = loadActivePlayNowGame();
    if (!existing) return 'setup';
    if (existing.status === 'completed') return 'results';
    return autoResume ? 'playing' : 'resume-prompt';
  });

  useEffect(() => {
    loadMissionDeck()
      .then(setDeck)
      .catch((err) => setLoadError(err?.message || 'Could not load Mission Deck 2026-27 data.'));
  }, []);

  const handleStartGame = (newGame: SavedGame) => {
    setActiveGame(newGame);
    saveActivePlayNowGame(newGame);
    setPhase('playing');
  };

  const handleUpdateGame = (nextGame: SavedGame) => {
    setActiveGame(nextGame);
    saveActivePlayNowGame(nextGame);
  };

  const handleFinishBattle = (finalGame: SavedGame) => {
    const saved = saveCompletedGame(finalGame);
    setActiveGame(saved);
    saveActivePlayNowGame(null);
    setPhase('results');
  };

  const handleStartNewGame = () => {
    setActiveGame(null);
    saveActivePlayNowGame(null);
    setPhase('setup');
  };

  if (loadError) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-950/30 p-6 text-center space-y-2">
        <p className="text-sm font-bold text-red-200">Failed to load Mission Deck 2026-27</p>
        <p className="text-xs text-red-300/80">{loadError}</p>
      </div>
    );
  }

  if (!deck) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-theme-text-muted">
        <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
        <p className="text-xs sm:text-sm">Loading Mission Deck 2026-27...</p>
      </div>
    );
  }

  if (phase === 'resume-prompt' && activeGame) {
    const totals = computeGameTotals(activeGame);
    return (
      <div className="max-w-lg mx-auto my-6 rounded-2xl border border-amber-500/40 bg-theme-surface p-5 sm:p-6 space-y-4 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300">
            <Swords className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-warhammer text-base sm:text-lg font-bold text-theme-text">
              Resume Active Battle?
            </h2>
            <p className="text-xs text-theme-text-muted">
              Round {activeGame.currentRound} • {activeGame.player.name} ({totals.playerTotal} VP) vs {activeGame.opponent.name} ({totals.opponentTotal} VP)
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => setPhase('playing')}
            className="btn-theme-primary flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5"
          >
            <Play className="w-4 h-4" />
            <span>Resume Battle</span>
          </button>
          <button
            type="button"
            onClick={handleStartNewGame}
            className="btn-theme-secondary flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" />
            <span>Start New Game</span>
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'playing' && activeGame) {
    return (
      <PlayNowMissionBoard
        game={activeGame}
        deck={deck}
        onUpdateGame={handleUpdateGame}
        onFinishBattle={handleFinishBattle}
        onAbandonOrExit={onExitToArmies}
        onOpenMyArmyPlayMode={onOpenMyArmyPlayMode}
      />
    );
  }

  if (phase === 'results' && activeGame) {
    return (
      <PlayNowResults
        game={activeGame}
        deck={deck}
        onStartNewGame={handleStartNewGame}
        onExitToArmies={onExitToArmies}
      />
    );
  }

  return (
    <PlayNowSetup
      deck={deck}
      rosters={rosters}
      onAddRoster={onAddRoster}
      onStartGame={handleStartGame}
      onExitToArmies={onExitToArmies}
    />
  );
};
