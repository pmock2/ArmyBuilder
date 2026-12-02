import React, { useState, useRef } from 'react';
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
  Sparkles,
  Zap,
  Shield
} from 'lucide-react';
import {
  MissionDeckData,
  PlayerSide,
  RoundPlayerScore,
  SavedGame,
  SecondaryMode
} from '../../types/playNow';
import {
  PRIMARY_MISSION_SPECS,
  SECONDARY_MISSION_SPECS,
  isControlActiveForRound,
  computeControlVp
} from '../../data/missionDeckRules';
import { computeGameTotals } from '../../utils/playNowStorage';
import { PlayNowMapModal } from './PlayNowMapModal';
import { MissionRuleCardBody } from './MissionRuleCardBody';

interface PlayNowMissionBoardProps {
  game: SavedGame;
  deck: MissionDeckData;
  onUpdateGame: (next: SavedGame) => void;
  onFinishBattle: (finalGame: SavedGame) => void;
  onAbandonOrExit: () => void;
  onOpenMyArmyPlayMode?: (rosterId: string) => void;
}

export const PlayNowMissionBoard: React.FC<PlayNowMissionBoardProps> = ({
  game,
  deck,
  onUpdateGame,
  onFinishBattle,
  onAbandonOrExit,
  onOpenMyArmyPlayMode
}) => {
  const [infoModal, setInfoModal] = useState<{ title: string; subtitle?: string; body: string; fluff?: string } | null>(null);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [photoPromptRound, setPhotoPromptRound] = useState<number | null>(null);
  const [pendingActionAfterPhoto, setPendingActionAfterPhoto] = useState<'next-round' | 'finish' | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const round = game.currentRound;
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

  const switchSecondaryMode = (side: PlayerSide, mode: SecondaryMode) => {
    const cfg = getPlayerCfg(side);
    const currentRd = game.rounds[round];
    const nextGame: SavedGame = {
      ...game,
      [side]: {
        ...cfg,
        secondaryMode: mode
      },
      rounds: {
        ...game.rounds,
        [round]: {
          ...currentRd,
          [side]: {
            ...currentRd[side],
            secondaryMode: mode,
            activeSecondaries:
              mode === 'fixed'
                ? cfg.fixedSecondaryIds.map((id) => ({ secondaryId: id, scoredVp: 0 }))
                : currentRd[side].activeSecondaries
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
    if (round === 1 && spec?.round1Rule === 'mandatory-redraw' && cfg.secondaryMode === 'tactical') return;

    const currentRd = game.rounds[round];
    const nextFixed =
      cfg.secondaryMode === 'fixed'
        ? Array.from(new Set([...cfg.fixedSecondaryIds, secondaryId])).slice(0, 2)
        : cfg.fixedSecondaryIds;

    const nextGame: SavedGame = {
      ...game,
      [side]: {
        ...cfg,
        fixedSecondaryIds: nextFixed,
        remainingDeckIds:
          cfg.secondaryMode === 'tactical'
            ? cfg.remainingDeckIds.filter((id) => id !== secondaryId)
            : cfg.remainingDeckIds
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
          ? { ...entry, scoredVp: vp, achieved: vp > 0 && prev.secondaryMode === 'tactical' }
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
        discardedIds: Array.from(new Set([...cfg.discardedIds, secondaryId])),
        fixedSecondaryIds:
          cfg.secondaryMode === 'fixed'
            ? cfg.fixedSecondaryIds.filter((id) => id !== secondaryId)
            : cfg.fixedSecondaryIds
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
    // Carry over unachieved tactical secondaries & fixed secondaries into the next round if next round has none yet
    const prevRd = game.rounds[round];
    const nextRd = game.rounds[nextRound];
    if (!prevRd || !nextRd) return;

    const buildNextSide = (side: PlayerSide): RoundPlayerScore => {
      const target = nextRd[side];
      if (target.activeSecondaries.length > 0) return target;
      const cfg = getPlayerCfg(side);
      if (cfg.secondaryMode === 'fixed') {
        return {
          ...target,
          secondaryMode: 'fixed',
          activeSecondaries: cfg.fixedSecondaryIds.map((id) => ({ secondaryId: id, scoredVp: 0 }))
        };
      }
      // Keep unachieved tactical secondaries (where scoredVp === 0)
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

  const renderPlayerHalf = (side: PlayerSide, turnOrderLabel: string) => {
    const cfg = getPlayerCfg(side);
    const rdScore = game.rounds[round]?.[side];
    if (!rdScore) return null;

    const mission = deck.primaryMissions.find((m) => m.id === cfg.primaryMissionId);
    const missionSpec = PRIMARY_MISSION_SPECS[cfg.primaryMissionId];
    const activeControls = (missionSpec?.controls || []).filter((c) => isControlActiveForRound(c, round));
    const isPlayer = side === 'player';
    const borderClass = isPlayer ? 'border-sky-500/45' : 'border-rose-500/45';
    const accentBadge = isPlayer
      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
      : 'bg-rose-500/20 border-rose-400/50 text-rose-200';

    const cumPrim = isPlayer ? totals.playerPrimary : totals.opponentPrimary;
    const cumSec = isPlayer ? totals.playerSecondary : totals.opponentSecondary;
    const cumTotal = isPlayer ? totals.playerTotal : totals.opponentTotal;

    const eligibleManualSecondaries =
      cfg.secondaryMode === 'fixed'
        ? deck.secondaryMissions.filter((s) => s.isFixedEligible)
        : deck.secondaryMissions.filter((s) => {
            if (round === 1 && SECONDARY_MISSION_SPECS[s.id]?.round1Rule === 'mandatory-redraw') return false;
            return !rdScore.activeSecondaries.some((a) => a.secondaryId === s.id);
          });

    return (
      <section className={`rounded-2xl border ${borderClass} bg-theme-surface p-4 sm:p-5 space-y-4 shadow-lg`}>
        {/* Player Half Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-theme-border-subtle">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full border ${accentBadge}`}>
                {turnOrderLabel}
              </span>
              <h3 className="font-warhammer text-base sm:text-lg font-extrabold text-theme-text truncate">
                {cfg.name}
              </h3>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-theme-card border border-theme-border-subtle text-theme-text-muted">
                {game.defender === side ? 'Defender' : 'Attacker'}
              </span>
            </div>
            <p className="text-xs text-theme-text-muted truncate mt-0.5">
              {cfg.rosterName} ({cfg.factionName})
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {cfg.trackCp && (
              <div className="flex items-center gap-1 bg-theme-bg border border-theme-border rounded-xl px-2 py-1">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <button
                  type="button"
                  onClick={() => adjustCp(side, -1)}
                  className="p-1 rounded hover:bg-theme-card text-theme-text-secondary"
                  aria-label="Decrease CP"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-xs font-mono font-bold text-amber-300 min-w-[34px] text-center">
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

            <div className="text-right bg-theme-card border border-theme-border-subtle rounded-xl px-3 py-1">
              <div className="text-lg font-extrabold font-mono text-theme-text leading-tight">
                {cumTotal} <span className="text-[10px] font-normal text-theme-text-muted">VP</span>
              </div>
              <div className="text-[10px] font-mono text-theme-text-muted">
                P:{cumPrim}/45 • S:{cumSec}/45
              </div>
            </div>
          </div>
        </div>

        {/* PRIMARY MISSION BLOCK */}
        <div className="rounded-xl border border-theme-border-subtle bg-theme-card/70 p-3.5 sm:p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold">
                  Primary Mission
                </span>
                <h4 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                  {mission?.name || cfg.primaryMissionId}
                </h4>
              </div>
              {missionSpec && (
                <p className="text-xs text-theme-text-secondary mt-1 leading-relaxed">
                  {missionSpec.shortSummary}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-theme-bg border border-theme-border text-amber-300">
                +{rdScore.primaryVpCapped} / 15 VP
              </span>
              {mission && (
                <button
                  type="button"
                  onClick={() =>
                    setInfoModal({
                      title: mission.name,
                      subtitle: 'Primary Mission — Official 11th Edition Rules',
                      body: mission.fullText,
                      fluff: mission.fluff
                    })
                  }
                  className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg"
                  title="Read full Primary Mission rules"
                >
                  <Info className="w-4 h-4 text-sky-400" />
                </button>
              )}
            </div>
          </div>

          {missionSpec?.specialNote && (
            <div className="text-[11px] px-3 py-2 rounded-lg bg-sky-950/40 border border-sky-700/40 text-sky-200">
              <strong>Special Rule:</strong> {missionSpec.specialNote}
            </div>
          )}

          {missionSpec?.objectiveAction && (
            <div className="text-[11px] px-3 py-2 rounded-lg bg-amber-950/35 border border-amber-700/40 text-amber-200">
              <strong>Objective Action — {missionSpec.objectiveAction.name}:</strong> {missionSpec.objectiveAction.summary}
            </div>
          )}

          {/* Unique Controls for this Primary Mission in the Current Round */}
          {activeControls.length === 0 ? (
            <div className="text-xs text-theme-text-muted italic py-2">
              No Primary Mission scoring triggers in Round {round}.
            </div>
          ) : (
            <div className="space-y-2">
              {activeControls.map((ctrl) => {
                const val = rdScore.primaryValues[ctrl.id] || 0;
                const earned = computeControlVp(ctrl, val);
                const parentCtrl = ctrl.dependsOn
                  ? missionSpec?.controls.find((c) => c.id === ctrl.dependsOn)
                  : undefined;
                const parentVal = ctrl.dependsOn ? (rdScore.primaryValues[ctrl.dependsOn] || 0) : 1;
                const blockedByParent = Boolean(ctrl.dependsOn && parentVal <= 0);

                if (ctrl.type === 'toggle') {
                  const checked = val > 0 && !blockedByParent;
                  return (
                    <button
                      key={ctrl.id}
                      type="button"
                      disabled={blockedByParent}
                      onClick={() => handlePrimaryControlChange(side, ctrl.id, checked ? 0 : 1)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                        checked
                          ? 'bg-emerald-950/45 border-emerald-500/60 text-theme-text'
                          : 'bg-theme-bg/80 border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                              : 'border-theme-border bg-theme-surface'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-theme-text">{ctrl.label}</div>
                          <div className="text-[10px] text-theme-text-muted">{ctrl.shortRule}</div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-mono font-bold shrink-0 ${
                          checked ? 'text-emerald-300' : 'text-theme-text-muted'
                        }`}
                      >
                        +{ctrl.vp} VP
                      </span>
                    </button>
                  );
                }

                if (ctrl.type === 'counter') {
                  const baseMax = ctrl.maxCount ?? 6;
                  const maxC =
                    parentCtrl?.type === 'counter'
                      ? Math.min(baseMax, parentVal)
                      : blockedByParent
                      ? 0
                      : baseMax;
                  return (
                    <div
                      key={ctrl.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-theme-border-subtle bg-theme-bg/80 ${
                        blockedByParent ? 'opacity-45' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-theme-text">{ctrl.label}</div>
                        <div className="text-[10px] text-theme-text-muted">{ctrl.shortRule}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePrimaryControlChange(side, ctrl.id, Math.max(0, val - 1))}
                          disabled={val <= 0 || blockedByParent}
                          className="w-7 h-7 rounded-lg border border-theme-border bg-theme-card flex items-center justify-center text-theme-text disabled:opacity-40"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-6 text-center font-mono text-sm font-bold text-theme-text">
                          {val}
                        </span>
                        <button
                          type="button"
                          onClick={() => handlePrimaryControlChange(side, ctrl.id, Math.min(maxC, val + 1))}
                          disabled={val >= maxC || blockedByParent}
                          className="w-7 h-7 rounded-lg border border-theme-border bg-theme-card flex items-center justify-center text-theme-text disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-mono font-bold text-amber-300 min-w-[44px] text-right">
                          +{earned} VP
                        </span>
                      </div>
                    </div>
                  );
                }

                if (ctrl.type === 'choice' && ctrl.options) {
                  return (
                    <div
                      key={ctrl.id}
                      className="px-3 py-2.5 rounded-xl border border-theme-border-subtle bg-theme-bg/80 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-theme-text">{ctrl.label}</div>
                          <div className="text-[10px] text-theme-text-muted">{ctrl.shortRule}</div>
                        </div>
                        <span className="text-xs font-mono font-bold text-amber-300">+{earned} VP</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ctrl.options.map((opt, idx) => {
                          const active = val === idx;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => handlePrimaryControlChange(side, ctrl.id, idx)}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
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

        {/* SECONDARY MISSION TRACKER */}
        <div className="rounded-xl border border-theme-border-subtle bg-theme-card/70 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 font-bold">
                Secondary Missions
              </span>
              <div className="inline-flex rounded-lg bg-theme-bg border border-theme-border p-0.5 text-[11px]">
                {(['tactical', 'fixed'] as SecondaryMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => switchSecondaryMode(side, mode)}
                    className={`px-2 py-0.5 rounded-md font-semibold capitalize ${
                      cfg.secondaryMode === mode
                        ? 'bg-theme-accent text-white'
                        : 'text-theme-text-muted hover:text-theme-text'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-theme-bg border border-theme-border text-sky-300">
              +{rdScore.secondaryVpCapped} / 15 VP
            </span>
          </div>

          {/* Draw Random / Pick Secondary Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {cfg.secondaryMode === 'tactical' && (
              <>
                <button
                  type="button"
                  onClick={() => drawRandomSecondary(side)}
                  disabled={cfg.remainingDeckIds.length === 0}
                  className="btn-theme-primary px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Dices className="w-3.5 h-3.5" />
                  <span>Draw Random ({cfg.remainingDeckIds.length} left)</span>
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
              </>
            )}

            <select
              value=""
              onChange={(e) => addSpecificSecondary(side, e.target.value)}
              className="flex-1 min-w-[170px] px-2.5 py-1.5 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-xs"
            >
              <option value="">
                {cfg.secondaryMode === 'fixed'
                  ? '+ Pick Fixed Secondary (max 2)...'
                  : '+ Pick Specific Secondary...'}
              </option>
              {eligibleManualSecondaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {round === 1 && cfg.secondaryMode === 'tactical' && (
            <p className="text-[10px] text-theme-text-muted flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Round 1 rules: Defend Stronghold cannot be drawn in Round 1. Forward Position &amp; Behind Enemy Lines offer a free optional redraw if drawn.</span>
            </p>
          )}

          {/* Active Secondaries List */}
          {rdScore.activeSecondaries.length === 0 ? (
            <div className="text-xs text-theme-text-muted italic py-2 text-center border border-dashed border-theme-border-subtle rounded-xl">
              No active secondary missions for Round {round}. Draw random or pick above.
            </div>
          ) : (
            <div className="space-y-2">
              {rdScore.activeSecondaries.map((entry) => {
                const card = deck.secondaryMissions.find((s) => s.id === entry.secondaryId);
                const spec = SECONDARY_MISSION_SPECS[entry.secondaryId];
                const options =
                  cfg.secondaryMode === 'fixed' && spec?.fixedOptions
                    ? spec.fixedOptions
                    : spec?.tacticalOptions || [
                        { label: '0', vp: 0 },
                        { label: '2VP', vp: 2 },
                        { label: '3VP', vp: 3 },
                        { label: '5VP', vp: 5 }
                      ];

                return (
                  <div
                    key={entry.secondaryId}
                    className={`rounded-xl border p-3 space-y-2 ${
                      entry.scoredVp > 0
                        ? 'bg-emerald-950/35 border-emerald-600/50'
                        : 'bg-theme-bg/80 border-theme-border-subtle'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-theme-text">
                            {card?.name || entry.secondaryId}
                          </span>
                          {spec?.whenLabel && (
                            <span className="text-[10px] text-theme-text-muted">({spec.whenLabel})</span>
                          )}
                        </div>
                        {spec && (
                          <p className="text-[11px] text-theme-text-secondary mt-0.5 leading-snug">
                            {spec.shortSummary}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {round === 1 && cfg.secondaryMode === 'tactical' && spec?.round1Rule === 'optional-redraw' && (
                          <button
                            type="button"
                            onClick={() => optionalRedrawSecondary(side, entry.secondaryId)}
                            className="px-2 py-1 rounded-lg bg-sky-950/60 border border-sky-500/50 text-sky-200 text-[10px] font-bold hover:bg-sky-900/70 flex items-center gap-1"
                            title="Round 1 optional rule: shuffle this card back and draw a new one for free"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Free R1 Redraw</span>
                          </button>
                        )}
                        {card && (
                          <button
                            type="button"
                            onClick={() =>
                              setInfoModal({
                                title: card.name,
                                subtitle: `Secondary Mission${card.isFixedEligible ? ' • Fixed Eligible' : ''}`,
                                body: card.fullText,
                                fluff: card.fluff
                              })
                            }
                            className="btn-theme-icon min-w-[28px] min-h-[28px] rounded-lg"
                            title="Read full Secondary Mission rules"
                          >
                            <Info className="w-3.5 h-3.5 text-sky-400" />
                          </button>
                        )}
                        {cfg.secondaryMode === 'tactical' && cfg.trackCp && (
                          <button
                            type="button"
                            onClick={() => discardSecondary(side, entry.secondaryId, true)}
                            className="px-2 py-1 rounded-lg bg-amber-950/50 border border-amber-600/40 text-amber-300 text-[10px] font-bold hover:bg-amber-900/60"
                            title="Discard for +1 CP at end of turn"
                          >
                            +1 CP
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => discardSecondary(side, entry.secondaryId, false)}
                          className="p-1.5 rounded-lg text-theme-text-muted hover:text-red-400"
                          title="Discard secondary"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Quick VP Buttons */}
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
    <div className="space-y-4 pb-16">
      {/* Top Sticky Scoreboard & Round Bar */}
      <div className="sticky top-0 z-30 rounded-2xl border border-theme-border bg-theme-surface p-3 sm:p-4 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 font-mono text-sm sm:text-base font-extrabold">
              <span className="text-sky-300 truncate max-w-[110px] sm:max-w-[160px]">{game.player.name}</span>
              <span className="px-2 py-0.5 rounded-lg bg-sky-950/60 border border-sky-500/40 text-sky-200">
                {totals.playerTotal}
              </span>
              <span className="text-theme-text-muted text-xs">vs</span>
              <span className="px-2 py-0.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200">
                {totals.opponentTotal}
              </span>
              <span className="text-rose-300 truncate max-w-[110px] sm:max-w-[160px]">{game.opponent.name}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {game.player.rosterId && onOpenMyArmyPlayMode && (
              <button
                type="button"
                onClick={() => onOpenMyArmyPlayMode(game.player.rosterId!)}
                className="btn-theme-primary px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"
                title="Open your army list in Play Mode (with a quick button to return to this battle)"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>My Army</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMapModalOpen(true)}
              className="btn-theme-secondary px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
            >
              <MapIcon className="w-3.5 h-3.5 text-amber-400" />
              <span>Map</span>
            </button>
            {twist && (
              <button
                type="button"
                onClick={() => setInfoModal({ title: `Twist: ${twist.name}`, body: twist.fullText })}
                className="btn-theme-secondary px-2.5 py-1.5 rounded-xl text-xs font-semibold text-purple-300"
              >
                Twist
              </button>
            )}
            <button
              type="button"
              onClick={onAbandonOrExit}
              className="btn-theme-secondary px-2.5 py-1.5 rounded-xl text-xs font-semibold"
            >
              Save &amp; Exit
            </button>
          </div>
        </div>

        {/* Battle Round Tabs 1..5 */}
        <div className="grid grid-cols-5 gap-1.5">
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
                className={`py-1.5 px-2 rounded-xl border text-xs font-bold transition-all ${
                  active
                    ? 'bg-theme-accent/25 border-theme-accent text-theme-text'
                    : rdPts > 0
                    ? 'bg-theme-card border-emerald-700/40 text-emerald-300'
                    : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                }`}
              >
                Round {r}
              </button>
            );
          })}
        </div>
      </div>

      {/* TOP HALF: GOES FIRST PLAYER */}
      {renderPlayerHalf(firstSide, `Round ${round} • Top (Goes First)`)}

      {/* BOTTOM HALF: GOES SECOND PLAYER */}
      {renderPlayerHalf(secondSide, `Round ${round} • Bottom (Goes Second)`)}

      {/* Next Round / Finish Battle Action */}
      <div className="pt-2 flex justify-end">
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
    </div>
  );
};
