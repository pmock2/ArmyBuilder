import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { ArmyRoster } from '../../types/roster';
import { MissionDeckData, SavedGame } from '../../types/playNow';
import {
  loadMissionDeck,
  loadActivePlayNowGame,
  saveActivePlayNowGame,
  loadAllSavedGames,
  saveCompletedGame,
  deleteSavedGame
} from '../../utils/playNowStorage';
import { PlayNowHistory } from './PlayNowHistory';
import { PlayNowSetup } from './PlayNowSetup';
import { PlayNowMissionBoard } from './PlayNowMissionBoard';
import { PlayNowResults } from './PlayNowResults';

interface PlayNowViewProps {
  rosters: ArmyRoster[];
  onAddRoster: (roster: ArmyRoster) => void;
  onExitToArmies: () => void;
  onOpenMyArmyPlayMode?: (rosterId: string) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
  autoResume?: boolean;
}

export const PlayNowView: React.FC<PlayNowViewProps> = ({
  rosters,
  onAddRoster,
  onExitToArmies,
  onOpenMyArmyPlayMode,
  onFullscreenChange,
  autoResume = false
}) => {
  const [deck, setDeck] = useState<MissionDeckData | null>(null);
  const [loadError, setLoadError] = useState<string>('');
  const [activeGame, setActiveGame] = useState<SavedGame | null>(() => loadActivePlayNowGame());
  const [savedGames, setSavedGames] = useState<SavedGame[]>(() => loadAllSavedGames());
  const [selectedGame, setSelectedGame] = useState<SavedGame | null>(null);
  const [sessionMode, setSessionMode] = useState<'active' | 'editing-saved'>('active');
  const [phase, setPhase] = useState<'hub' | 'setup' | 'playing' | 'results'>(() => {
    const existing = loadActivePlayNowGame();
    if (autoResume && existing && existing.status !== 'completed') return 'playing';
    return 'hub';
  });

  useEffect(() => {
    loadMissionDeck()
      .then(setDeck)
      .catch((err) => setLoadError(err?.message || 'Could not load Mission Deck 2026-27 data.'));
  }, []);

  useEffect(() => {
    onFullscreenChange?.(phase !== 'hub');
  }, [phase, onFullscreenChange]);

  const handleStartNewGame = () => {
    setPhase('setup');
  };

  const handleStartGame = (newGame: SavedGame) => {
    setActiveGame(newGame);
    saveActivePlayNowGame(newGame);
    setSessionMode('active');
    setPhase('playing');
  };

  const handleResumeActiveGame = () => {
    if (!activeGame) return;
    setSessionMode('active');
    setPhase('playing');
  };

  const handleDiscardActiveGame = () => {
    setActiveGame(null);
    saveActivePlayNowGame(null);
  };

  const handleViewResults = (game: SavedGame) => {
    setSelectedGame(game);
    setPhase('results');
  };

  const handleEditSavedGame = (game: SavedGame) => {
    setSelectedGame(game);
    setSessionMode('editing-saved');
    setPhase('playing');
  };

  const handleDeleteSavedGame = (gameId: string) => {
    const next = deleteSavedGame(gameId);
    setSavedGames(next);
    if (selectedGame?.id === gameId) {
      setSelectedGame(null);
    }
  };

  const handleImportGame = (game: SavedGame) => {
    saveCompletedGame(game);
    setSavedGames(loadAllSavedGames());
  };

  const handleUpdateBoardGame = (nextGame: SavedGame) => {
    if (sessionMode === 'editing-saved') {
      const saved = saveCompletedGame(nextGame);
      setSelectedGame(saved);
      setSavedGames(loadAllSavedGames());
    } else {
      setActiveGame(nextGame);
      saveActivePlayNowGame(nextGame);
    }
  };

  const handleFinishBoardGame = (finalGame: SavedGame) => {
    const saved = saveCompletedGame(finalGame);
    if (sessionMode === 'active') {
      setActiveGame(null);
      saveActivePlayNowGame(null);
    }
    setSelectedGame(saved);
    setSavedGames(loadAllSavedGames());
    setPhase('results');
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

  if (phase === 'playing') {
    const boardGame = sessionMode === 'editing-saved' ? selectedGame : activeGame;
    if (boardGame) {
      return (
        <PlayNowMissionBoard
          game={boardGame}
          deck={deck}
          onUpdateGame={handleUpdateBoardGame}
          onFinishBattle={handleFinishBoardGame}
          onAbandonOrExit={() => setPhase('hub')}
          onOpenMyArmyPlayMode={sessionMode === 'active' ? onOpenMyArmyPlayMode : undefined}
        />
      );
    }
  }

  if (phase === 'results' && selectedGame) {
    return (
      <PlayNowResults
        game={selectedGame}
        deck={deck}
        onStartNewGame={handleStartNewGame}
        onExitToArmies={onExitToArmies}
        onBackToGames={() => setPhase('hub')}
        onEditGame={() => handleEditSavedGame(selectedGame)}
      />
    );
  }

  if (phase === 'setup') {
    return (
      <PlayNowSetup
        deck={deck}
        rosters={rosters}
        onAddRoster={onAddRoster}
        onStartGame={handleStartGame}
        onExitToArmies={() => setPhase('hub')}
      />
    );
  }

  return (
    <PlayNowHistory
      deck={deck}
      activeGame={activeGame}
      savedGames={savedGames}
      onStartNewGame={handleStartNewGame}
      onResumeActiveGame={handleResumeActiveGame}
      onDiscardActiveGame={handleDiscardActiveGame}
      onViewResults={handleViewResults}
      onEditSavedGame={handleEditSavedGame}
      onDeleteSavedGame={handleDeleteSavedGame}
      onImportGame={handleImportGame}
      onExitToArmies={onExitToArmies}
    />
  );
};
