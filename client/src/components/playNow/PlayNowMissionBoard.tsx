import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Info,
  Dices,
  Plus,
  Minus,
  Trash2,
  Check,
  Map as MapIcon,
  Camera,
  ChevronRight,
  Flag,
  X,
  RotateCcw,
  Zap,
  Shield,
  Radio,
  Clock,
  Lightbulb
} from 'lucide-react';
import { ArmyRoster } from '../../types/roster';
import {
  MissionDeckData,
  PlayerSide,
  PrimaryScoringControl,
  RoundPlayerScore,
  SavedGame
} from '../../types/playNow';
import {
  PRIMARY_MISSION_SPECS,
  SECONDARY_MISSION_SPECS,
  isControlActiveForRound,
  computeControlVp
} from '../../data/missionDeckRules';
import {
  computeGameTotals,
  formatElapsedClock,
  MAX_VALID_GAME_DURATION_SECONDS,
  sanitizeGameDuration
} from '../../utils/playNowStorage';
import { useBackNavigation } from '../../utils/backNavigation';
import { PlayNowMapModal } from './PlayNowMapModal';
import { MissionRuleCardBody } from './MissionRuleCardBody';
import { PlayNowLinkModal } from './PlayNowLiveModal';
import { PlayNowRosterPickerModal } from './PlayNowRosterPickerModal';
import { PlayNowSelect } from './PlayNowSelect';
import { GoveeLightsModal } from '../GoveeLightsModal';

interface PlayNowMissionBoardProps {
  game: SavedGame;
  deck: MissionDeckData;
  rosters?: ArmyRoster[];
  onUpdateGame: (next: SavedGame) => void;
  onFinishBattle: (finalGame: SavedGame) => void;
  onAbandonOrExit: () => void;
  onOpenMyArmyPlayMode?: (rosterId: string) => void;
  liveSyncEnabled?: boolean;
  liveSyncStatus?: 'connecting' | 'connected' | 'offline';
  liveOpponentConnected?: boolean;
  liveConnectedCount?: number;
  liveMaxPlayers?: number;
  liveTeam1Connected?: number;
  liveTeam2Connected?: number;
  onRoomCreated?: (roomCode: string) => void;
  onUnlinkRoom?: () => void;
}

function getFutureUnlockLabel(timing: PrimaryScoringControl['timing'], currentRound: number): string | null {
  if (timing === 'r2_plus' && currentRound < 2) return 'Round 2+';
  if (timing === 'r2_r3' && currentRound < 2) return 'Rounds 2–3';
  if (timing === 'r2_r4' && currentRound < 2) return 'Rounds 2–4';
  if (timing === 'r4_plus' && currentRound < 4) return 'Round 4+';
  if (timing === 'end_of_battle' && currentRound < 5) return 'Round 5 (End of Battle)';
  return null;
}

export const PlayNowMissionBoard: React.FC<PlayNowMissionBoardProps> = ({
  game,
  deck,
  rosters = [],
  onUpdateGame,
  onFinishBattle,
  onAbandonOrExit,
  onOpenMyArmyPlayMode,
  liveSyncEnabled = false,
  liveSyncStatus = 'connecting',
  liveOpponentConnected = false,
  liveConnectedCount = 1,
  liveMaxPlayers,
  liveTeam1Connected,
  liveTeam2Connected,
  onRoomCreated,
  onUnlinkRoom
}) => {
  const [infoModal, setInfoModal] = useState<{ title: string; subtitle?: string; body: string; fluff?: string } | null>(null);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [goveeModalOpen, setGoveeModalOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [rosterPickerOpen, setRosterPickerOpen] = useState(false);
  const [earlyFinishConfirmOpen, setEarlyFinishConfirmOpen] = useState(false);
  const [photoPromptRound, setPhotoPromptRound] = useState<number | null>(null);
  const [pendingActionAfterPhoto, setPendingActionAfterPhoto] = useState<'next-round' | 'finish' | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const linkedRoster = useMemo(
    () => (game.player.rosterId ? rosters.find((r) => r.id === game.player.rosterId) || null : null),
    [rosters, game.player.rosterId]
  );

  const handleSelectMyRoster = (rosterId: string, openAfterSelect = false) => {
    const picked = rosters.find((r) => r.id === rosterId);
    if (!picked) return;
    const linkedPartnerId =
      game.isDoubles && picked.doublesEnabled && picked.partnerRosterId
        ? picked.partnerRosterId
        : game.player.partnerRosterId ?? null;
    const nextGame: SavedGame = {
      ...game,
      player: {
        ...game.player,
        rosterId: picked.id,
        partnerRosterId: linkedPartnerId,
        rosterSnapshot: picked,
        ...(!game.isDoubles
          ? {
              rosterName: picked.name,
              factionName: picked.subFactionName || picked.factionName
            }
          : {})
      }
    };
    onUpdateGame(nextGame);
    if (openAfterSelect && onOpenMyArmyPlayMode) {
      onOpenMyArmyPlayMode(picked.id);
    }
  };

  const round = game.currentRound;

  // Live Battle Timer (runs only for active games with an explicit startedAt; never ticks on completed/imported games or >12h)
  useEffect(() => {
    if (game.status === 'completed') {
      setElapsedSec(sanitizeGameDuration(game.durationSeconds) ?? null);
      return;
    }
    if (!game.startedAt) {
      setElapsedSec(null);
      return;
    }
    const startMs = Date.parse(game.startedAt);
    if (Number.isNaN(startMs)) {
      setElapsedSec(null);
      return;
    }
    let intervalId: number | undefined;
    const tick = () => {
      const sec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      if (sec > MAX_VALID_GAME_DURATION_SECONDS) {
        setElapsedSec(null);
        if (intervalId !== undefined) window.clearInterval(intervalId);
        return;
      }
      setElapsedSec(sec);
    };
    tick();
    intervalId = window.setInterval(tick, 1000);
    return () => {
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [game.status, game.durationSeconds, game.startedAt]);

  // Android hardware/gesture Back support across rounds & all board modals
  useBackNavigation(round >= 2, () => advanceToRound(1));
  useBackNavigation(round >= 3, () => advanceToRound(2));
  useBackNavigation(round >= 4, () => advanceToRound(3));
  useBackNavigation(round >= 5, () => advanceToRound(4));
  useBackNavigation(mapModalOpen, () => setMapModalOpen(false));
  useBackNavigation(linkModalOpen, () => setLinkModalOpen(false));
  useBackNavigation(infoModal !== null, () => setInfoModal(null));
  useBackNavigation(earlyFinishConfirmOpen, () => setEarlyFinishConfirmOpen(false));
  useBackNavigation(photoPromptRound !== null, () => {
    setPhotoPromptRound(null);
    setPendingActionAfterPhoto(null);
  });
  const totals = computeGameTotals(game);
  const deployment = deck.deployments.find((d) => d.id === game.deploymentId) || null;
  const layout = deck.layouts.find((l) => l.id === game.layoutId) || null;
  const twist = game.twistId ? deck.twists.find((t) => t.id === game.twistId) || null : null;

  const firstSide: PlayerSide = game.goesFirst;
  const secondSide: PlayerSide = game.goesFirst === 'player' ? 'opponent' : 'player';

  const getPlayerCfg = (side: PlayerSide) => (side === 'player' ? game.player : game.opponent);

  const updateRoundScore = (side: PlayerSide, updater: (prev: RoundPlayerScore) => RoundPlayerScore) => {
    const currentRd = game.rounds[round];
    if (!currentRd) return;
    const updatedSide = updater(currentRd[side]);
    const nextGame: SavedGame = {
      ...game,
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: updatedSide
        }
      }
    };
    onUpdateGame(nextGame);
  };

  const handlePrimaryControlChange = (side: PlayerSide, controlId: string, newVal: number) => {
    const cfg = getPlayerCfg(side);
    const spec = PRIMARY_MISSION_SPECS[cfg.primaryMissionId];
    if (!spec) return;

    updateRoundScore(side, (prev) => {
      const nextValues = { ...prev.primaryValues, [controlId]: newVal };

      // Enforce parent -> dependent cumulative control constraints
      for (const ctrl of spec.controls) {
        if (!ctrl.dependsOn) continue;
        const parentCtrl = spec.controls.find((c) => c.id === ctrl.dependsOn);
        const parentVal = nextValues[ctrl.dependsOn] || 0;
        if (parentVal <= 0) {
          nextValues[ctrl.id] = 0;
        } else if (parentCtrl?.type === 'counter' && ctrl.type === 'counter') {
          nextValues[ctrl.id] = Math.min(nextValues[ctrl.id] || 0, parentVal);
        }
      }

      let raw = 0;
      for (const ctrl of spec.controls) {
        if (!isControlActiveForRound(ctrl, round)) continue;
        raw += computeControlVp(ctrl, nextValues[ctrl.id]);
      }
      return {
        ...prev,
        primaryValues: nextValues,
        primaryVpRaw: raw,
        primaryVpCapped: Math.min(15, raw)
      };
    });
  };

  const adjustCp = (side: PlayerSide, delta: number) => {
    const cfg = getPlayerCfg(side);
    const nextCp = Math.max(0, cfg.currentCp + delta);
    const currentRd = game.rounds[round];
    const nextGame: SavedGame = {
      ...game,
      [side]: {
        ...cfg,
        currentCp: nextCp
      },
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: {
            ...currentRd[side],
            cpEnd: nextCp
          }
        }
      }
    };
    onUpdateGame(nextGame);
  };

  const drawRandomSecondary = (side: PlayerSide) => {
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    if (!rdScore) return;
    const activeIds = new Set(rdScore.activeSecondaries.map((s) => s.secondaryId));

    // Filter remaining deck: strictly exclude already-active cards and mandatory Round 1 redraws (Defend Stronghold).
    // Optional Round 1 redraws (Forward Position, Behind Enemy Lines) ARE drawable and offer a free redraw button!
    const eligibleIds = cfg.remainingDeckIds.filter((id) => {
      if (activeIds.has(id)) return false;
      const card = deck.secondaryMissions.find((s) => s.id === id);
      const spec = SECONDARY_MISSION_SPECS[id];
      if (!card) return false;
      if (round === 1 && spec?.round1Rule === 'mandatory-redraw') return false;
      // Avoid drawing conflicting Plunder/Cleanse if the other is active
      if (card.conflictWith && activeIds.has(card.conflictWith)) return false;
      return true;
    });

    if (eligibleIds.length === 0) return;
    const pickedId = eligibleIds[Math.floor(Math.random() * eligibleIds.length)];

    const currentRd = game.rounds[round];
    const nextGame: SavedGame = {
      ...game,
      [side]: {
        ...cfg,
        remainingDeckIds: cfg.remainingDeckIds.filter((id) => id !== pickedId)
      },
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: {
            ...rdScore,
            activeSecondaries: [...rdScore.activeSecondaries, { secondaryId: pickedId, scoredVp: 0 }]
          }
        }
      }
    };
    onUpdateGame(nextGame);
  };

  const optionalRedrawSecondary = (side: PlayerSide, secondaryId: string) => {
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    if (!rdScore) return;

    const remainingWithoutThis = rdScore.activeSecondaries.filter((s) => s.secondaryId !== secondaryId);
    const activeIds = new Set(remainingWithoutThis.map((s) => s.secondaryId));

    // Shuffle this card back into the deck, then draw a different eligible card (excluding itself & mandatory R1 blocks)
    const deckWithReturned = Array.from(new Set([...cfg.remainingDeckIds, secondaryId]));
    const eligibleIds = deckWithReturned.filter((id) => {
      if (id === secondaryId || activeIds.has(id)) return false;
      const card = deck.secondaryMissions.find((s) => s.id === id);
      const spec = SECONDARY_MISSION_SPECS[id];
      if (!card) return false;
      if (round === 1 && spec?.round1Rule === 'mandatory-redraw') return false;
      if (card.conflictWith && activeIds.has(card.conflictWith)) return false;
      return true;
    });

    const pickedId = eligibleIds.length > 0 ? eligibleIds[Math.floor(Math.random() * eligibleIds.length)] : null;
    const nextActive = pickedId
      ? [...remainingWithoutThis, { secondaryId: pickedId, scoredVp: 0 }]
      : remainingWithoutThis;
    const raw = nextActive.reduce((acc, s) => acc + s.scoredVp, 0);
    const currentRd = game.rounds[round];

    onUpdateGame({
      ...game,
      [side]: {
        ...cfg,
        remainingDeckIds: pickedId ? deckWithReturned.filter((id) => id !== pickedId) : deckWithReturned
      },
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: {
            ...rdScore,
            activeSecondaries: nextActive,
            secondaryVpRaw: raw,
            secondaryVpCapped: Math.min(15, raw)
          }
        }
      }
    });
  };

  const addSpecificSecondary = (side: PlayerSide, secondaryId: string) => {
    if (!secondaryId) return;
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    if (!rdScore) return;
    if (rdScore.activeSecondaries.some((s) => s.secondaryId === secondaryId)) return;

    // Enforce mandatory Round 1 restriction (Defend Stronghold)
    const spec = SECONDARY_MISSION_SPECS[secondaryId];
    if (round === 1 && spec?.round1Rule === 'mandatory-redraw') return;

    const currentRd = game.rounds[round];
    const nextGame: SavedGame = {
      ...game,
      [side]: {
        ...cfg,
        remainingDeckIds: cfg.remainingDeckIds.filter((id) => id !== secondaryId)
      },
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: {
            ...rdScore,
            activeSecondaries: [...rdScore.activeSecondaries, { secondaryId, scoredVp: 0 }]
          }
        }
      }
    };
    onUpdateGame(nextGame);
  };

  const setSecondaryScore = (side: PlayerSide, secondaryId: string, vp: number) => {
    updateRoundScore(side, (prev) => {
      const nextList = prev.activeSecondaries.map((entry) =>
        entry.secondaryId === secondaryId
          ? { ...entry, scoredVp: vp, achieved: vp > 0 }
          : entry
      );
      const raw = nextList.reduce((acc, s) => acc + s.scoredVp, 0);
      return {
        ...prev,
        activeSecondaries: nextList,
        secondaryVpRaw: raw,
        secondaryVpCapped: Math.min(15, raw)
      };
    });
  };

  const discardSecondary = (side: PlayerSide, secondaryId: string, gainCp: boolean) => {
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    if (!rdScore) return;

    const nextList = rdScore.activeSecondaries.filter((s) => s.secondaryId !== secondaryId);
    const raw = nextList.reduce((acc, s) => acc + s.scoredVp, 0);
    const nextCp = gainCp && cfg.trackCp ? cfg.currentCp + 1 : cfg.currentCp;
    const currentRd = game.rounds[round];

    const nextGame: SavedGame = {
      ...game,
      [side]: {
        ...cfg,
        currentCp: nextCp,
        discardedIds: Array.from(new Set([...cfg.discardedIds, secondaryId]))
      },
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: {
            ...rdScore,
            activeSecondaries: nextList,
            secondaryVpRaw: raw,
            secondaryVpCapped: Math.min(15, raw),
            cpEnd: nextCp
          }
        }
      }
    };
    onUpdateGame(nextGame);
  };

  const reshuffleTacticalDeck = (side: PlayerSide) => {
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    const activeIds = new Set((rdScore?.activeSecondaries || []).map((s) => s.secondaryId));
    const allIds = deck.secondaryMissions.map((s) => s.id).filter((id) => !activeIds.has(id));
    onUpdateGame({
      ...game,
      [side]: {
        ...cfg,
        remainingDeckIds: allIds,
        discardedIds: []
      }
    });
  };

  const advanceToRound = (nextRound: number) => {
    // Carry over unachieved tactical secondaries into the next round if next round has none yet
    const prevRd = game.rounds[round];
    const nextRd = game.rounds[nextRound];
    if (!prevRd || !nextRd) return;

    const buildNextSide = (side: PlayerSide): RoundPlayerScore => {
      const target = nextRd[side];
      if (target.activeSecondaries.length > 0) return target;
      const carried = prevRd[side].activeSecondaries
        .filter((s) => s.scoredVp === 0 && !s.achieved)
        .map((s) => ({ secondaryId: s.secondaryId, scoredVp: 0 }));
      return {
        ...target,
        secondaryMode: 'tactical',
        activeSecondaries: carried
      };
    };

    onUpdateGame({
      ...game,
      currentRound: nextRound,
      rounds: {
        ...game.rounds,
        [nextRound]: {
          player: buildNextSide('player'),
          opponent: buildNextSide('opponent')
        }
      }
    });
  };

  const handleRoundAdvanceClick = () => {
    const action = round < 5 ? 'next-round' : 'finish';
    if (game.photoReminderEnabled) {
      setPhotoPromptRound(round);
      setPendingActionAfterPhoto(action);
    } else if (action === 'next-round') {
      advanceToRound(round + 1);
    } else {
      onFinishBattle(game);
    }
  };

  const completePendingAfterPhoto = (updatedGame?: SavedGame) => {
    const targetGame = updatedGame || game;
    const action = pendingActionAfterPhoto;
    setPhotoPromptRound(null);
    setPendingActionAfterPhoto(null);
    if (action === 'next-round') {
      if (updatedGame) onUpdateGame(updatedGame);
      advanceToRound(round + 1);
    } else if (action === 'finish') {
      onFinishBattle(targetGame);
    }
  };

  const handlePhotoCaptured = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || photoPromptRound === null) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Compress thumbnail to keep localStorage fast & within quota
        const maxW = 720;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        const nextGame: SavedGame = {
          ...game,
          photos: [
            ...game.photos,
            { round: photoPromptRound, dataUrl, capturedAt: new Date().toISOString() }
          ]
        };
        onUpdateGame(nextGame);
        completePendingAfterPhoto(nextGame);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const renderPlayerHalf = (side: PlayerSide) => {
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    if (!rdScore) return null;

    const mission = deck.primaryMissions.find((m) => m.id === cfg.primaryMissionId);
    const missionSpec = PRIMARY_MISSION_SPECS[cfg.primaryMissionId];
    const visibleControls = (missionSpec?.controls || []).filter(
      (c) => isControlActiveForRound(c, round) || getFutureUnlockLabel(c.timing, round) !== null
    );
    const isPlayer = side === 'player';
    const borderClass = isPlayer ? 'border-sky-500/40' : 'border-rose-500/40';
    const dotClass = isPlayer ? 'bg-sky-400' : 'bg-rose-400';

    const roundTotal = rdScore.primaryVpCapped + rdScore.secondaryVpCapped;

    const eligibleManualSecondaries = deck.secondaryMissions
      .filter((s) => {
        if (round === 1 && SECONDARY_MISSION_SPECS[s.id]?.round1Rule === 'mandatory-redraw') return false;
        return !rdScore.activeSecondaries.some((a) => a.secondaryId === s.id);
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return (
      <section className={`rounded-2xl border ${borderClass} bg-theme-surface p-3.5 sm:p-4 space-y-3 shadow-lg`}>
        {/* Streamlined Player Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-theme-border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
            <h3 className="font-warhammer text-base sm:text-lg font-extrabold text-theme-text truncate">
              {cfg.name}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {cfg.trackCp && (
              <div className="flex items-center gap-1 bg-theme-bg border border-theme-border rounded-lg px-1.5 py-0.5">
                <Zap className="w-3 h-3 text-amber-400" />
                <button
                  type="button"
                  onClick={() => adjustCp(side, -1)}
                  className="p-1 rounded hover:bg-theme-card text-theme-text-secondary"
                  aria-label="Decrease CP"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-xs font-mono font-bold text-amber-300 min-w-[30px] text-center">
                  {cfg.currentCp} CP
                </span>
                <button
                  type="button"
                  onClick={() => adjustCp(side, 1)}
                  className="p-1 rounded hover:bg-theme-card text-theme-text-secondary"
                  aria-label="Increase CP"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            )}

            <span className="text-xs font-mono font-bold px-2 py-1 rounded-lg bg-theme-card border border-theme-border-subtle text-theme-text">
              +{roundTotal} VP
            </span>
          </div>
        </div>

        {/* PRIMARY MISSION */}
        <div className="rounded-xl border border-theme-border-subtle bg-theme-card/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold shrink-0">
                Primary
              </span>
              <h4 className="font-warhammer text-sm font-bold text-theme-text truncate">
                {mission?.name || cfg.primaryMissionId}
              </h4>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-theme-bg border border-theme-border text-amber-300">
                +{rdScore.primaryVpCapped}/15
              </span>
              {mission && (
                <button
                  type="button"
                  onClick={() =>
                    setInfoModal({
                      title: mission.name,
                      subtitle: 'Primary Mission',
                      body: mission.fullText,
                      fluff: mission.fluff
                    })
                  }
                  className="btn-theme-icon min-w-[28px] min-h-[28px] rounded-lg"
                  title="View Primary Mission rules"
                >
                  <Info className="w-3.5 h-3.5 text-sky-400" />
                </button>
              )}
            </div>
          </div>

          {visibleControls.length === 0 ? (
            <div className="text-xs text-theme-text-muted italic py-1">
              No primary scoring in Round {round}.
            </div>
          ) : (
            <div className="space-y-1.5">
              {visibleControls.map((ctrl) => {
                const unlockLabel = getFutureUnlockLabel(ctrl.timing, round);
                const isFutureLocked = Boolean(unlockLabel);
                const val = isFutureLocked ? 0 : (rdScore.primaryValues[ctrl.id] || 0);
                const earned = isFutureLocked ? 0 : computeControlVp(ctrl, val);
                const parentCtrl = ctrl.dependsOn
                  ? missionSpec?.controls.find((c) => c.id === ctrl.dependsOn)
                  : undefined;
                const parentVal = ctrl.dependsOn ? (rdScore.primaryValues[ctrl.dependsOn] || 0) : 1;
                const blockedByParent = Boolean(ctrl.dependsOn && parentVal <= 0);
                const isDisabled = isFutureLocked || blockedByParent;

                if (ctrl.type === 'toggle') {
                  const checked = val > 0 && !isDisabled;
                  return (
                    <button
                      key={ctrl.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handlePrimaryControlChange(side, ctrl.id, checked ? 0 : 1)}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                        checked
                          ? 'bg-emerald-950/45 border-emerald-500/60 text-theme-text'
                          : 'bg-theme-bg/80 border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                              : 'border-theme-border bg-theme-surface'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-theme-text leading-snug">
                            {ctrl.label}
                          </div>
                          <div className="text-[10px] text-theme-text-muted leading-tight mt-0.5">
                            {unlockLabel ? `Available ${unlockLabel}` : ctrl.whenLabel}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-mono font-bold shrink-0 ${
                          checked ? 'text-emerald-300' : 'text-theme-text-muted'
                        }`}
                      >
                        +{ctrl.vp}
                      </span>
                    </button>
                  );
                }

                if (ctrl.type === 'counter') {
                  const baseMax = ctrl.maxCount ?? 6;
                  const maxC =
                    parentCtrl?.type === 'counter'
                      ? Math.min(baseMax, parentVal)
                      : isDisabled
                      ? 0
                      : baseMax;
                  return (
                    <div
                      key={ctrl.id}
                      className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border border-theme-border-subtle bg-theme-bg/80 ${
                        isDisabled ? 'opacity-45' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-theme-text leading-snug">
                          {ctrl.label}
                        </div>
                        <div className="text-[10px] text-theme-text-muted leading-tight mt-0.5">
                          {unlockLabel ? `Available ${unlockLabel}` : ctrl.whenLabel}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePrimaryControlChange(side, ctrl.id, Math.max(0, val - 1))}
                          disabled={val <= 0 || isDisabled}
                          className="w-7 h-7 rounded-lg border border-theme-border bg-theme-card flex items-center justify-center text-theme-text disabled:opacity-40"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-5 text-center font-mono text-sm font-bold text-theme-text">
                          {val}
                        </span>
                        <button
                          type="button"
                          onClick={() => handlePrimaryControlChange(side, ctrl.id, Math.min(maxC, val + 1))}
                          disabled={val >= maxC || isDisabled}
                          className="w-7 h-7 rounded-lg border border-theme-border bg-theme-card flex items-center justify-center text-theme-text disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-mono font-bold text-amber-300 min-w-[34px] text-right">
                          +{earned}
                        </span>
                      </div>
                    </div>
                  );
                }

                if (ctrl.type === 'choice' && ctrl.options) {
                  return (
                    <div
                      key={ctrl.id}
                      className={`px-3 py-2 rounded-xl border border-theme-border-subtle bg-theme-bg/80 space-y-1.5 ${
                        isDisabled ? 'opacity-45' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-theme-text">{ctrl.label}</div>
                          <div className="text-[10px] text-theme-text-muted leading-tight mt-0.5">
                            {unlockLabel ? `Available ${unlockLabel}` : ctrl.whenLabel}
                          </div>
                        </div>
                        <span className="text-xs font-mono font-bold text-amber-300 shrink-0">+{earned}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ctrl.options.map((opt, idx) => {
                          const active = !isDisabled && val === idx;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => handlePrimaryControlChange(side, ctrl.id, idx)}
                              className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                                  : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                return null;
              })}
            </div>
          )}
        </div>

        {/* SECONDARY MISSIONS (Tactical) */}
        <div className="rounded-xl border border-theme-border-subtle bg-theme-card/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 font-bold">
              Secondaries
            </span>
            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-theme-bg border border-theme-border text-sky-300">
              +{rdScore.secondaryVpCapped}/15
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => drawRandomSecondary(side)}
              disabled={cfg.remainingDeckIds.length === 0}
              className="btn-theme-primary px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Dices className="w-3.5 h-3.5" />
              <span>Draw ({cfg.remainingDeckIds.length})</span>
            </button>
            {cfg.remainingDeckIds.length === 0 && (
              <button
                type="button"
                onClick={() => reshuffleTacticalDeck(side)}
                className="btn-theme-secondary px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reshuffle</span>
              </button>
            )}

            <div className="flex-1 min-w-[150px]">
              <PlayNowSelect
                value=""
                onChange={(val) => addSpecificSecondary(side, val)}
                options={eligibleManualSecondaries.map((s) => ({
                  value: s.id,
                  label: s.name,
                  subtitle: SECONDARY_MISSION_SPECS[s.id]?.whenLabel
                }))}
                placeholder="+ Pick Secondary..."
                title="Pick Secondary Mission"
                accent={isPlayer ? 'sky' : 'rose'}
                compact
              />
            </div>
          </div>

          {rdScore.activeSecondaries.length > 0 && (
            <div className="space-y-1.5">
              {rdScore.activeSecondaries.map((entry) => {
                const card = deck.secondaryMissions.find((s) => s.id === entry.secondaryId);
                const spec = SECONDARY_MISSION_SPECS[entry.secondaryId];
                const options = spec?.tacticalOptions || [
                  { label: '0', vp: 0 },
                  { label: '2VP', vp: 2 },
                  { label: '3VP', vp: 3 },
                  { label: '5VP', vp: 5 }
                ];

                return (
                  <div
                    key={entry.secondaryId}
                    className={`rounded-xl border p-2.5 space-y-2 ${
                      entry.scoredVp > 0
                        ? 'bg-emerald-950/35 border-emerald-600/50'
                        : 'bg-theme-bg/80 border-theme-border-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-theme-text truncate">
                          {card?.name || entry.secondaryId}
                        </div>
                        {spec?.whenLabel && (
                          <div className="text-[10px] text-theme-text-muted leading-tight">
                            {spec.whenLabel}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {round === 1 && spec?.round1Rule === 'optional-redraw' && (
                          <button
                            type="button"
                            onClick={() => optionalRedrawSecondary(side, entry.secondaryId)}
                            className="px-2 py-0.5 rounded-lg bg-sky-950/60 border border-sky-500/50 text-sky-200 text-[10px] font-bold hover:bg-sky-900/70 flex items-center gap-1"
                            title="Round 1 optional redraw"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Redraw</span>
                          </button>
                        )}
                        {card && (
                          <button
                            type="button"
                            onClick={() =>
                              setInfoModal({
                                title: card.name,
                                subtitle: 'Secondary Mission',
                                body: card.fullText,
                                fluff: card.fluff
                              })
                            }
                            className="btn-theme-icon min-w-[26px] min-h-[26px] rounded-lg"
                            title="View Secondary Mission rules"
                          >
                            <Info className="w-3.5 h-3.5 text-sky-400" />
                          </button>
                        )}
                        {cfg.trackCp && (
                          <button
                            type="button"
                            onClick={() => discardSecondary(side, entry.secondaryId, true)}
                            className="px-2 py-0.5 rounded-lg bg-amber-950/50 border border-amber-600/40 text-amber-300 text-[10px] font-bold hover:bg-amber-900/60"
                            title="Discard for +1 CP"
                          >
                            +1 CP
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => discardSecondary(side, entry.secondaryId, false)}
                          className="p-1 rounded-lg text-theme-text-muted hover:text-red-400"
                          title="Discard"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {options.map((opt) => {
                        const active = entry.scoredVp === opt.vp;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => setSecondaryScore(side, entry.secondaryId, opt.vp)}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all ${
                              active
                                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                                : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-3.5 pb-16">
      {/* Top Sticky Scoreboard & Streamlined Round Bar */}
      <div className="sticky top-0 z-30 rounded-2xl border border-theme-border bg-theme-surface px-3 py-2.5 sm:px-4 sm:py-3 shadow-xl space-y-2">
        {/* Hero Scoreboard */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
          <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 min-w-0 bg-sky-950/35 border border-sky-500/35 rounded-xl px-2.5 py-1.5">
            <div className="min-w-0 text-left sm:text-right">
              <div className="text-xs sm:text-sm font-bold text-sky-200 truncate">{game.player.name}</div>
              <div className="text-[10px] font-mono text-sky-300/70">
                P:{totals.playerPrimary} · S:{totals.playerSecondary}
              </div>
            </div>
            <span className="text-2xl sm:text-3xl font-black font-mono text-sky-300 leading-none tabular-nums">
              {totals.playerTotal}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center gap-0.5 shrink-0">
            <span className="text-[10px] font-mono uppercase tracking-widest text-theme-text-muted font-bold leading-none">
              VS
            </span>
            {elapsedSec !== null && (
              <span
                className="inline-flex items-center gap-0.5 text-[10px] font-mono text-amber-300/90 tabular-nums"
                title="Battle Timer"
              >
                <Clock className="w-2.5 h-2.5" />
                {formatElapsedClock(elapsedSec)}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-start gap-2 sm:gap-3 min-w-0 bg-rose-950/35 border border-rose-500/35 rounded-xl px-2.5 py-1.5">
            <span className="text-2xl sm:text-3xl font-black font-mono text-rose-300 leading-none tabular-nums">
              {totals.opponentTotal}
            </span>
            <div className="min-w-0 text-right sm:text-left">
              <div className="text-xs sm:text-sm font-bold text-rose-200 truncate">{game.opponent.name}</div>
              <div className="text-[10px] font-mono text-rose-300/70">
                P:{totals.opponentPrimary} · S:{totals.opponentSecondary}
              </div>
            </div>
          </div>
        </div>

        {/* Compact Round Pills + Utility Controls (single row on mobile, no dead void) */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="inline-flex items-center gap-0.5 sm:gap-1 rounded-xl bg-theme-bg border border-theme-border-subtle p-0.5 sm:p-1 shrink-0">
            {[1, 2, 3, 4, 5].map((r) => {
              const active = round === r;
              const rdData = game.rounds[r];
              const rdPts =
                (rdData?.player.primaryVpCapped || 0) +
                (rdData?.player.secondaryVpCapped || 0) +
                (rdData?.opponent.primaryVpCapped || 0) +
                (rdData?.opponent.secondaryVpCapped || 0);
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => advanceToRound(r)}
                  className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-mono font-bold transition-all ${
                    active
                      ? 'bg-theme-accent text-white shadow-sm'
                      : rdPts > 0
                      ? 'text-emerald-300 hover:bg-theme-card'
                      : 'text-theme-text-muted hover:text-theme-text hover:bg-theme-card'
                  }`}
                >
                  R{r}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-1 sm:gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setGoveeModalOpen(true)}
              className="btn-theme-secondary px-2 py-1 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center gap-1 shrink-0 text-amber-300"
              title="Tabletop Govee Lights"
              aria-label="Tabletop Govee Lights"
            >
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Lights</span>
            </button>
            {liveSyncEnabled && onRoomCreated && onUnlinkRoom && (
              <button
                type="button"
                onClick={() => setLinkModalOpen(true)}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold flex items-center gap-1 shrink-0 border transition-colors ${
                  game.liveSync
                    ? liveSyncStatus === 'offline'
                      ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                      : 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                    : 'btn-theme-secondary font-semibold'
                }`}
                title={
                  game.liveSync
                    ? `Live Room ${game.liveSync.roomCode} (${liveConnectedCount}/${liveMaxPlayers || (game.isDoubles ? 4 : 2)} players)`
                    : game.isDoubles
                    ? 'Link up to 4 players for live Doubles scoring'
                    : 'Link opponent for live scoring'
                }
              >
                <Radio className={`w-3.5 h-3.5 ${game.liveSync ? (liveSyncStatus === 'offline' ? 'text-amber-400' : 'text-emerald-400 animate-pulse') : 'text-sky-400'}`} />
                <span className="hidden sm:inline">{game.liveSync ? game.liveSync.roomCode : 'Link'}</span>
                {game.liveSync && game.isDoubles && (
                  <span className="text-[10px] font-mono px-1 rounded bg-emerald-500/20 text-emerald-200">
                    {liveConnectedCount}/{liveMaxPlayers || 4}
                  </span>
                )}
              </button>
            )}
            {onOpenMyArmyPlayMode && (linkedRoster || rosters.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  if (linkedRoster) {
                    onOpenMyArmyPlayMode(linkedRoster.id);
                  } else {
                    setRosterPickerOpen(true);
                  }
                }}
                className="btn-theme-primary px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold flex items-center gap-1 shrink-0"
                title={linkedRoster ? 'Open your army list in Play Mode' : 'Select your army list to view in Play Mode'}
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="sm:hidden">Army</span>
                <span className="hidden sm:inline">{linkedRoster ? 'My Army' : 'Select Army'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMapModalOpen(true)}
              className="btn-theme-secondary px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center gap-1 shrink-0"
              title="View Table Map"
            >
              <MapIcon className="w-3.5 h-3.5 text-amber-400" />
              <span>Map</span>
            </button>
            {twist && (
              <button
                type="button"
                onClick={() => setInfoModal({ title: `Twist: ${twist.name}`, body: twist.fullText })}
                className="btn-theme-secondary px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold text-purple-300 shrink-0"
              >
                Twist
              </button>
            )}
            <button
              type="button"
              onClick={onAbandonOrExit}
              className="btn-theme-secondary px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold shrink-0"
            >
              Exit
            </button>
          </div>
        </div>
      </div>

      {/* TOP HALF: FIRST PLAYER */}
      {renderPlayerHalf(firstSide)}

      {/* BOTTOM HALF: SECOND PLAYER */}
      {renderPlayerHalf(secondSide)}

      {/* Next Round / Finish Early / End Battle Actions */}
      <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
        {round < 5 && (
          <button
            type="button"
            onClick={() => setEarlyFinishConfirmOpen(true)}
            className="btn-theme-secondary px-4 py-2.5 sm:py-3 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5"
          >
            <Flag className="w-4 h-4 text-amber-400" />
            <span>Finish Early</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleRoundAdvanceClick}
          className="btn-theme-primary w-full sm:w-auto px-6 py-3 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-xl"
        >
          {round < 5 ? (
            <>
              <span>Complete Round {round} → Round {round + 1}</span>
              <ChevronRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <Flag className="w-4 h-4" />
              <span>End Battle &amp; View Results</span>
            </>
          )}
        </button>
      </div>

      {/* Finish Early Confirmation Modal */}
      {earlyFinishConfirmOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEarlyFinishConfirmOpen(false)}
        >
          <div
            className="bg-theme-surface border border-amber-500/50 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300 shrink-0">
                <Flag className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-warhammer text-base font-bold text-theme-text">
                  Finish Battle Early?
                </h3>
                <p className="text-xs text-theme-text-muted">
                  End the game in Round {round} at {totals.playerTotal}–{totals.opponentTotal} VP{elapsedSec !== null ? ` and stop the timer (${formatElapsedClock(elapsedSec)})` : ''}.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEarlyFinishConfirmOpen(false)}
                className="btn-theme-secondary flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEarlyFinishConfirmOpen(false);
                  onFinishBattle({ ...game, endedEarlyRound: round });
                }}
                className="btn-theme-primary flex-1 py-2.5 px-4 rounded-xl text-xs font-bold"
              >
                End &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden Mobile Camera File Input */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoCaptured}
        className="hidden"
      />

      {/* Round Photo Reminder Modal */}
      {photoPromptRound !== null && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-theme-surface border border-amber-500/50 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300 shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-warhammer text-base font-bold text-theme-text">
                  Round {photoPromptRound} Battlefield Photo
                </h3>
                <p className="text-xs text-theme-text-muted">
                  Snap a quick table photo before moving on!
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="btn-theme-primary flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                <span>Open Camera</span>
              </button>
              <button
                type="button"
                onClick={() => completePendingAfterPhoto()}
                className="btn-theme-secondary flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold"
              >
                Skip &amp; Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Screen Map Modal */}
      <PlayNowMapModal
        isOpen={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        layout={layout}
        deployment={deployment}
      />

      {/* Live Game Sync Modal */}
      {liveSyncEnabled && onRoomCreated && onUnlinkRoom && (
        <PlayNowLinkModal
          isOpen={linkModalOpen}
          onClose={() => setLinkModalOpen(false)}
          game={game}
          rosters={rosters}
          syncStatus={liveSyncStatus}
          opponentConnected={liveOpponentConnected}
          connectedCount={liveConnectedCount}
          maxPlayers={liveMaxPlayers}
          team1Connected={liveTeam1Connected}
          team2Connected={liveTeam2Connected}
          onRoomCreated={onRoomCreated}
          onUnlinkRoom={onUnlinkRoom}
          onSelectMyRoster={(id) => handleSelectMyRoster(id, false)}
        />
      )}

      {rosters.length > 0 && (
        <PlayNowRosterPickerModal
          isOpen={rosterPickerOpen}
          onClose={() => setRosterPickerOpen(false)}
          rosters={rosters}
          selectedRosterId={linkedRoster?.id || ''}
          onSelectRoster={(id) => handleSelectMyRoster(id, true)}
          title="Select Your Army List"
          accent="sky"
        />
      )}

      {/* Full Official Rule Text Modal */}
      {infoModal && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
          onClick={() => setInfoModal(null)}
        >
          <div
            className="bg-theme-surface border border-theme-border rounded-2xl max-w-lg w-full max-h-[85vh] overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card">
              <div className="min-w-0">
                <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text truncate">
                  {infoModal.title}
                </h3>
                {infoModal.subtitle && (
                  <p className="text-[11px] text-theme-text-muted truncate">{infoModal.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto">
              <MissionRuleCardBody text={infoModal.body} fluff={infoModal.fluff} />
            </div>
          </div>
        </div>
      )}
      <GoveeLightsModal
        isOpen={goveeModalOpen}
        onClose={() => setGoveeModalOpen(false)}
      />
    </div>
  );
};
