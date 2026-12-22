import React, { useState, useEffect, useRef } from 'react';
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
import {
  pushLiveGameUpdate,
  subscribeLiveGameRoom
} from '../../utils/playNowLiveSync';
import { useBackNavigation } from '../../utils/backNavigation';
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
  const [liveSyncStatus, setLiveSyncStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const [liveOpponentConnected, setLiveOpponentConnected] = useState<boolean>(false);
  const [liveConnectedCount, setLiveConnectedCount] = useState<number>(1);
  const [liveMaxPlayers, setLiveMaxPlayers] = useState<number>(2);
  const [liveTeam1Connected, setLiveTeam1Connected] = useState<number>(1);
  const [liveTeam2Connected, setLiveTeam2Connected] = useState<number>(0);
  const [phase, setPhase] = useState<'hub' | 'setup' | 'playing' | 'results'>(() => {
    const existing = loadActivePlayNowGame();
    if (autoResume && existing && existing.status !== 'completed') return 'playing';
    return 'hub';
  });

  const activeGameRef = useRef<SavedGame | null>(activeGame);
  activeGameRef.current = activeGame;

  useEffect(() => {
    loadMissionDeck()
      .then(setDeck)
      .catch((err) => setLoadError(err?.message || 'Could not load Mission Deck 2026-27 data.'));
  }, []);

  useEffect(() => {
    onFullscreenChange?.(phase !== 'hub');
  }, [phase, onFullscreenChange]);

  useBackNavigation(phase !== 'hub', () => setPhase('hub'));

  // Persistent Firestore real-time subscription for linked live games
  const liveRoomCode = activeGame?.liveSync?.roomCode;
  const liveRole = activeGame?.liveSync?.role;

  useEffect(() => {
    if (!liveRoomCode || !liveRole) {
      setLiveOpponentConnected(false);
      return;
    }

    const unsub = subscribeLiveGameRoom(
      liveRoomCode,
      liveRole,
      () => activeGameRef.current,
      {
        onStatusChange: (st) => setLiveSyncStatus(st),
        onRemoteGame: (remoteGame, meta) => {
          setLiveOpponentConnected(meta.opponentConnected);
          setLiveConnectedCount(meta.connectedCount);
          setLiveMaxPlayers(meta.maxPlayers);
          setLiveTeam1Connected(meta.team1Connected);
          setLiveTeam2Connected(meta.team2Connected);
          setActiveGame(remoteGame);
          saveActivePlayNowGame(remoteGame);
        },
        onError: (err) => {
          console.warn('Live game sync error:', err);
        }
      }
    );

    return unsub;
  }, [liveRoomCode, liveRole]);

  const handleStartNewGame = () => {
    setPhase('setup');
  };

  const handleStartGame = (newGame: SavedGame) => {
    setActiveGame(newGame);
    saveActivePlayNowGame(newGame);
    setSessionMode('active');
    setPhase('playing');
  };

  const handleJoinLiveGame = (joinedGame: SavedGame) => {
    setActiveGame(joinedGame);
    saveActivePlayNowGame(joinedGame);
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

  const handleRoomCreated = (roomCode: string) => {
    if (!activeGame) return;
    const linked: SavedGame = {
      ...activeGame,
      liveSync: { roomCode, role: 'host' }
    };
    setActiveGame(linked);
    saveActivePlayNowGame(linked);
  };

  const handleUnlinkRoom = () => {
    if (!activeGame) return;
    const { liveSync: _removed, ...unlinked } = activeGame;
    setActiveGame(unlinked);
    saveActivePlayNowGame(unlinked);
    setLiveOpponentConnected(false);
  };

  const handleUpdateBoardGame = (nextGame: SavedGame) => {
    if (sessionMode === 'editing-saved') {
      const saved = saveCompletedGame(nextGame);
      setSelectedGame(saved);
      setSavedGames(loadAllSavedGames());
    } else {
      const prevGame = activeGameRef.current;
      const stamped: SavedGame = { ...nextGame, updatedAt: new Date().toISOString() };
      setActiveGame(stamped);
      saveActivePlayNowGame(stamped);
      if (stamped.liveSync) {
        pushLiveGameUpdate(
          stamped.liveSync.roomCode,
          stamped.liveSync.role,
          stamped,
          prevGame
        ).catch((err) => console.warn('Failed to push live game update:', err));
      }
    }
  };

  const handleFinishBoardGame = (finalGame: SavedGame) => {
    const prevGame = activeGameRef.current;
    const saved = saveCompletedGame(finalGame);
    if (sessionMode === 'active') {
      if (finalGame.liveSync) {
        pushLiveGameUpdate(
          finalGame.liveSync.roomCode,
          finalGame.liveSync.role,
          saved,
          prevGame
        ).catch((err) => console.warn('Failed to push completed live game:', err));
      }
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
          rosters={rosters}
          onUpdateGame={handleUpdateBoardGame}
          onFinishBattle={handleFinishBoardGame}
          onAbandonOrExit={() => setPhase('hub')}
          onOpenMyArmyPlayMode={sessionMode === 'active' ? onOpenMyArmyPlayMode : undefined}
          liveSyncEnabled={sessionMode === 'active'}
          liveSyncStatus={liveSyncStatus}
          liveOpponentConnected={liveOpponentConnected}
          liveConnectedCount={liveConnectedCount}
          liveMaxPlayers={liveMaxPlayers}
          liveTeam1Connected={liveTeam1Connected}
          liveTeam2Connected={liveTeam2Connected}
          onRoomCreated={handleRoomCreated}
          onUnlinkRoom={handleUnlinkRoom}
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
      rosters={rosters}
      activeGame={activeGame}
      savedGames={savedGames}
      onStartNewGame={handleStartNewGame}
      onJoinLiveGame={handleJoinLiveGame}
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
