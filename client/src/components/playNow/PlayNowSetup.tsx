import React, { useState, useEffect, useMemo } from 'react';
import {
  Swords,
  Shield,
  Users,
  Map as MapIcon,
  Layers,
  Dices,
  Plus,
  Upload,
  QrCode,
  Info,
  Maximize2,
  Camera,
  Check,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  X
} from 'lucide-react';
import { ArmyRoster } from '../../types/roster';
import {
  ForceDispositionId,
  MissionDeckData,
  PlayerSide,
  SavedGame
} from '../../types/playNow';
import {
  normalizeDispositionId,
  getLayoutPairKey,
  suggestDeploymentId,
  PRIMARY_MISSION_SPECS
} from '../../data/missionDeckRules';
import { createEmptyRoundScore } from '../../utils/playNowStorage';
import { PlayNowMapModal } from './PlayNowMapModal';
import CreateArmyModal from '../CreateArmyModal';
import { ImportRosterModal } from '../ImportRosterModal';

interface PlayNowSetupProps {
  deck: MissionDeckData;
  rosters: ArmyRoster[];
  onAddRoster: (roster: ArmyRoster) => void;
  onStartGame: (game: SavedGame) => void;
}

type SetupStep = 1 | 2 | 3 | 4 | 5;

export const PlayNowSetup: React.FC<PlayNowSetupProps> = ({
  deck,
  rosters,
  onAddRoster,
  onStartGame
}) => {
  const [step, setStep] = useState<SetupStep>(1);

  // Step 1: Players & Armies
  const [playerName, setPlayerName] = useState('You');
  const [opponentName, setOpponentName] = useState('Opponent');
  const [playerRosterId, setPlayerRosterId] = useState<string>(rosters[0]?.id || '');
  const [opponentRosterId, setOpponentRosterId] = useState<string>(rosters[1]?.id || rosters[0]?.id || '');

  const [playerDisposition, setPlayerDisposition] = useState<ForceDispositionId | ''>('');
  const [opponentDisposition, setOpponentDisposition] = useState<ForceDispositionId | ''>('');

  const [playerBattleReady, setPlayerBattleReady] = useState(true);
  const [opponentBattleReady, setOpponentBattleReady] = useState(true);
  const [playerTrackCp, setPlayerTrackCp] = useState(true);
  const [opponentTrackCp, setOpponentTrackCp] = useState(true);
  const [photoReminderEnabled, setPhotoReminderEnabled] = useState(false);

  // Opponent army creation/import modals
  const [isOppCreateOpen, setIsOppCreateOpen] = useState(false);
  const [oppImportTab, setOppImportTab] = useState<'paste' | 'qr' | null>(null);

  // Step 2: Primary Missions (pre-selected from dispositions, overridable)
  const [playerMissionId, setPlayerMissionId] = useState<string>('');
  const [opponentMissionId, setOpponentMissionId] = useState<string>('');
  const [missionManualOverride, setMissionManualOverride] = useState(false);

  // Step 3: Deployment
  const [deploymentId, setDeploymentId] = useState<string>(deck.deployments[0]?.id || 'tipping-point');
  const [deploymentManualOverride, setDeploymentManualOverride] = useState(false);

  // Step 4: Terrain Layout Map
  const [layoutId, setLayoutId] = useState<string>('');
  const [showAllLayouts, setShowAllLayouts] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [mapModalTab, setMapModalTab] = useState<'layout' | 'deployment'>('layout');

  // Step 5: Roll Offs & Optional Twist
  const [defender, setDefender] = useState<PlayerSide>('player');
  const [goesFirst, setGoesFirst] = useState<PlayerSide>('player');
  const [twistId, setTwistId] = useState<string>('');

  // Rule info modal
  const [infoModal, setInfoModal] = useState<{ title: string; body: string } | null>(null);

  const playerRoster = useMemo(
    () => rosters.find((r) => r.id === playerRosterId) || null,
    [rosters, playerRosterId]
  );
  const opponentRoster = useMemo(
    () => rosters.find((r) => r.id === opponentRosterId) || null,
    [rosters, opponentRosterId]
  );

  // Auto-fill player disposition from selected roster
  useEffect(() => {
    if (!playerRoster) return;
    const fromRoster =
      normalizeDispositionId(playerRoster.forceDisposition) ||
      normalizeDispositionId(playerRoster.forceDispositions?.[0]);
    if (fromRoster) setPlayerDisposition(fromRoster);
  }, [playerRoster?.id]);

  // Auto-fill opponent disposition from selected roster
  useEffect(() => {
    if (!opponentRoster) return;
    const fromRoster =
      normalizeDispositionId(opponentRoster.forceDisposition) ||
      normalizeDispositionId(opponentRoster.forceDispositions?.[0]);
    if (fromRoster) setOpponentDisposition(fromRoster);
  }, [opponentRoster?.id]);

  // Recommended missions & deployment & 3 layouts from disposition pair
  const recommendedPlayerMission = useMemo(() => {
    if (!playerDisposition || !opponentDisposition) return null;
    const row = deck.primaryMissionMatrix.find(
      (r) => r.playerDisposition === playerDisposition && r.opponentDisposition === opponentDisposition
    );
    return row ? deck.primaryMissions.find((m) => m.id === row.missionId) || null : null;
  }, [deck, playerDisposition, opponentDisposition]);

  const recommendedOpponentMission = useMemo(() => {
    if (!playerDisposition || !opponentDisposition) return null;
    const row = deck.primaryMissionMatrix.find(
      (r) => r.playerDisposition === opponentDisposition && r.opponentDisposition === playerDisposition
    );
    return row ? deck.primaryMissions.find((m) => m.id === row.missionId) || null : null;
  }, [deck, playerDisposition, opponentDisposition]);

  const suggestedDeploymentId = useMemo(() => {
    if (!playerDisposition || !opponentDisposition) return deck.deployments[0]?.id || 'tipping-point';
    return suggestDeploymentId(playerDisposition, opponentDisposition);
  }, [deck, playerDisposition, opponentDisposition]);

  const recommendedLayouts = useMemo(() => {
    if (!playerDisposition || !opponentDisposition) return deck.layouts.slice(0, 3);
    const pairKey = getLayoutPairKey(playerDisposition, opponentDisposition);
    const matching = deck.layouts.filter((l) => l.pairKey === pairKey);
    return matching.length > 0 ? matching : deck.layouts.slice(0, 3);
  }, [deck, playerDisposition, opponentDisposition]);

  // Sync recommended missions when dispositions change (unless user manually overrode)
  useEffect(() => {
    if (recommendedPlayerMission && !missionManualOverride) {
      setPlayerMissionId(recommendedPlayerMission.id);
    }
    if (recommendedOpponentMission && !missionManualOverride) {
      setOpponentMissionId(recommendedOpponentMission.id);
    }
  }, [recommendedPlayerMission?.id, recommendedOpponentMission?.id, missionManualOverride]);

  // Sync suggested deployment
  useEffect(() => {
    if (!deploymentManualOverride) {
      setDeploymentId(suggestedDeploymentId);
    }
  }, [suggestedDeploymentId, deploymentManualOverride]);

  // Default to first recommended layout (Layout A) when disposition pair changes
  useEffect(() => {
    if (recommendedLayouts.length > 0 && !recommendedLayouts.some((l) => l.id === layoutId)) {
      setLayoutId(recommendedLayouts[0].id);
    }
  }, [recommendedLayouts]);

  const selectedDeployment = deck.deployments.find((d) => d.id === deploymentId) || deck.deployments[0];
  const selectedLayout = deck.layouts.find((l) => l.id === layoutId) || recommendedLayouts[0] || deck.layouts[0];

  const step1Valid = Boolean(
    playerName.trim() &&
      opponentName.trim() &&
      playerDisposition &&
      opponentDisposition &&
      (playerRoster || rosters.length === 0)
  );

  const handleLaunchBattle = () => {
    if (!playerDisposition || !opponentDisposition) return;
    const allSecIds = deck.secondaryMissions.map((s) => s.id);
    const pMission = playerMissionId || recommendedPlayerMission?.id || deck.primaryMissions[0].id;
    const oMission = opponentMissionId || recommendedOpponentMission?.id || deck.primaryMissions[0].id;

    const now = new Date().toISOString();
    const initialRounds: SavedGame['rounds'] = {};
    for (let r = 1; r <= 5; r++) {
      initialRounds[r] = {
        player: createEmptyRoundScore('tactical', [], 0),
        opponent: createEmptyRoundScore('tactical', [], 0)
      };
    }

    const newGame: SavedGame = {
      id: `game-${Date.now()}`,
      status: 'in-progress',
      createdAt: now,
      updatedAt: now,
      currentRound: 1,
      deploymentId: selectedDeployment?.id || 'tipping-point',
      layoutId: selectedLayout?.id || deck.layouts[0]?.id || '',
      twistId: twistId || null,
      defender,
      goesFirst,
      photoReminderEnabled,
      player: {
        side: 'player',
        name: playerName.trim() || 'You',
        rosterId: playerRoster?.id || null,
        rosterName: playerRoster?.name || 'Custom Army',
        factionName: playerRoster?.subFactionName || playerRoster?.factionName || 'Unassigned Faction',
        rosterSnapshot: playerRoster,
        disposition: playerDisposition,
        primaryMissionId: pMission,
        battleReady: playerBattleReady,
        trackCp: playerTrackCp,
        secondaryMode: 'tactical',
        fixedSecondaryIds: [],
        remainingDeckIds: [...allSecIds],
        discardedIds: [],
        currentCp: 0
      },
      opponent: {
        side: 'opponent',
        name: opponentName.trim() || 'Opponent',
        rosterId: opponentRoster?.id || null,
        rosterName: opponentRoster?.name || 'Opponent Army',
        factionName: opponentRoster?.subFactionName || opponentRoster?.factionName || 'Opponent Faction',
        rosterSnapshot: opponentRoster,
        disposition: opponentDisposition,
        primaryMissionId: oMission,
        battleReady: opponentBattleReady,
        trackCp: opponentTrackCp,
        secondaryMode: 'tactical',
        fixedSecondaryIds: [],
        remainingDeckIds: [...allSecIds],
        discardedIds: [],
        currentCp: 0
      },
      rounds: initialRounds,
      photos: []
    };

    onStartGame(newGame);
  };

  const steps: { id: SetupStep; label: string; icon: React.ReactNode }[] = [
    { id: 1, label: '1. Armies', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 2, label: '2. Mission', icon: <Swords className="w-3.5 h-3.5" /> },
    { id: 3, label: '3. Deployment', icon: <MapIcon className="w-3.5 h-3.5" /> },
    { id: 4, label: '4. Table Map', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 5, label: '5. Roll Offs', icon: <Dices className="w-3.5 h-3.5" /> }
  ];

  const displayedLayouts = showAllLayouts ? deck.layouts : recommendedLayouts;

  return (
    <div className="space-y-4 pb-12">
      {/* Stepper Header */}
      <div className="rounded-2xl border border-theme-border bg-theme-surface p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="font-warhammer text-base sm:text-lg font-extrabold text-theme-text flex items-center gap-2">
              <Swords className="w-4 h-4 text-amber-400" />
              <span>Play Now — Match Setup</span>
            </h2>
            <p className="text-xs text-theme-text-muted">
              11th Edition • Mission Deck 2026-27
            </p>
          </div>
          <span className="text-xs font-mono text-theme-text-secondary">Step {step} of 5</span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {steps.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            const disabled = s.id > 1 && !step1Valid;
            return (
              <button
                key={s.id}
                type="button"
                disabled={disabled}
                onClick={() => setStep(s.id)}
                className={`px-2 py-2 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 border transition-all disabled:opacity-40 ${
                  active
                    ? 'bg-theme-accent/20 border-theme-accent text-theme-text'
                    : done
                    ? 'bg-emerald-950/30 border-emerald-700/50 text-emerald-300'
                    : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                }`}
              >
                {s.icon}
                <span className="hidden sm:inline truncate">{s.label}</span>
                <span className="sm:hidden">{s.id}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 1: ARMIES, DISPOSITIONS, NAMES & OPTIONS */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Your Army Card */}
            <div className="rounded-2xl border border-sky-500/35 bg-theme-surface p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-theme-border-subtle pb-2.5">
                <Shield className="w-4 h-4 text-sky-400" />
                <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                  Your Force
                </h3>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-theme-text-secondary mb-1">
                  Your Name
                </label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Enter your name..."
                  className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-sm focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-theme-text-secondary mb-1">
                  Your Army Roster
                </label>
                <select
                  value={playerRosterId}
                  onChange={(e) => setPlayerRosterId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-sm focus:outline-none focus:border-sky-500"
                >
                  {rosters.length === 0 && <option value="">No saved rosters yet</option>}
                  {rosters.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} — {r.subFactionName || r.factionName} ({r.units.length} units)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-theme-text-secondary mb-1.5">
                  Force Disposition <span className="text-red-400">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {deck.dispositions.map((d) => {
                    const selected = playerDisposition === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setPlayerDisposition(d.id);
                          setMissionManualOverride(false);
                          setDeploymentManualOverride(false);
                        }}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-all ${
                          selected
                            ? 'bg-sky-500/20 border-sky-400 text-theme-text font-bold'
                            : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                        }`}
                      >
                        <img
                          src={`${import.meta.env.BASE_URL}data/mission_maps/icons/${d.icon}`}
                          alt={d.name}
                          className="w-5 h-5 object-contain shrink-0"
                        />
                        <span className="truncate">{d.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-theme-card border border-theme-border-subtle cursor-pointer text-xs text-theme-text">
                  <input
                    type="checkbox"
                    checked={playerBattleReady}
                    onChange={(e) => setPlayerBattleReady(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Battle Ready (+10 VP)</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-theme-card border border-theme-border-subtle cursor-pointer text-xs text-theme-text">
                  <input
                    type="checkbox"
                    checked={playerTrackCp}
                    onChange={(e) => setPlayerTrackCp(e.target.checked)}
                    className="w-4 h-4 accent-sky-500"
                  />
                  <span>Track Command Points</span>
                </label>
              </div>
            </div>

            {/* Opponent Army Card */}
            <div className="rounded-2xl border border-rose-500/35 bg-theme-surface p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-theme-border-subtle pb-2.5">
                <div className="flex items-center gap-2">
                  <Swords className="w-4 h-4 text-rose-400" />
                  <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                    Opponent Force
                  </h3>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsOppCreateOpen(true)}
                    className="btn-theme-secondary px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1"
                    title="Create opponent army manually"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Manual</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOppImportTab('paste')}
                    className="btn-theme-secondary px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1"
                    title="Import opponent army via Copy/Paste"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Paste</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOppImportTab('qr')}
                    className="btn-theme-secondary px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1"
                    title="Import opponent army via QR Code Scan"
                  >
                    <QrCode className="w-3 h-3" />
                    <span>QR</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-theme-text-secondary mb-1">
                  Opponent Name
                </label>
                <input
                  type="text"
                  value={opponentName}
                  onChange={(e) => setOpponentName(e.target.value)}
                  placeholder="Enter opponent name..."
                  className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-sm focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-theme-text-secondary mb-1">
                  Opponent Army Roster
                </label>
                <select
                  value={opponentRosterId}
                  onChange={(e) => setOpponentRosterId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-sm focus:outline-none focus:border-rose-500"
                >
                  <option value="">-- Optional / Unnamed Opponent List --</option>
                  {rosters.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} — {r.subFactionName || r.factionName} ({r.units.length} units)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-theme-text-secondary mb-1.5">
                  Force Disposition <span className="text-red-400">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {deck.dispositions.map((d) => {
                    const selected = opponentDisposition === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setOpponentDisposition(d.id);
                          setMissionManualOverride(false);
                          setDeploymentManualOverride(false);
                        }}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-all ${
                          selected
                            ? 'bg-rose-500/20 border-rose-400 text-theme-text font-bold'
                            : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                        }`}
                      >
                        <img
                          src={`${import.meta.env.BASE_URL}data/mission_maps/icons/${d.icon}`}
                          alt={d.name}
                          className="w-5 h-5 object-contain shrink-0"
                        />
                        <span className="truncate">{d.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-theme-card border border-theme-border-subtle cursor-pointer text-xs text-theme-text">
                  <input
                    type="checkbox"
                    checked={opponentBattleReady}
                    onChange={(e) => setOpponentBattleReady(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Battle Ready (+10 VP)</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-theme-card border border-theme-border-subtle cursor-pointer text-xs text-theme-text">
                  <input
                    type="checkbox"
                    checked={opponentTrackCp}
                    onChange={(e) => setOpponentTrackCp(e.target.checked)}
                    className="w-4 h-4 accent-rose-500"
                  />
                  <span>Track Command Points</span>
                </label>
              </div>
            </div>
          </div>

          {/* Photo Reminder Toggle */}
          <label className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-theme-border bg-theme-surface cursor-pointer">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400 shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-bold text-theme-text">
                  Remind me to take a battlefield photo after every round
                </div>
                <div className="text-[11px] text-theme-text-muted">
                  Prompts at the end of each round with a button that opens your camera app
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={photoReminderEnabled}
              onChange={(e) => setPhotoReminderEnabled(e.target.checked)}
              className="w-5 h-5 accent-amber-500 shrink-0"
            />
          </label>

          {!step1Valid && (
            <p className="text-xs text-amber-300 text-center">
              Select a Force Disposition for both {playerName || 'Player'} and {opponentName || 'Opponent'} to continue.
            </p>
          )}
        </div>
      )}

      {/* STEP 2: SELECT PRIMARY MISSIONS */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                  Primary Missions (Pre-selected by Force Dispositions)
                </h3>
                <p className="text-xs text-theme-text-muted">
                  In 11th Edition Mission Deck 2026-27, each player’s Primary Mission is determined by matching their Force Disposition against their opponent’s — or override with any of the 25 missions below.
                </p>
              </div>
              {missionManualOverride && recommendedPlayerMission && recommendedOpponentMission && (
                <button
                  type="button"
                  onClick={() => {
                    setMissionManualOverride(false);
                    setPlayerMissionId(recommendedPlayerMission.id);
                    setOpponentMissionId(recommendedOpponentMission.id);
                  }}
                  className="btn-theme-secondary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Reset to Suggested</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {[
                {
                  label: `${playerName}'s Primary Mission`,
                  border: 'border-sky-500/40',
                  value: playerMissionId,
                  recommended: recommendedPlayerMission,
                  onChange: (id: string) => {
                    setPlayerMissionId(id);
                    setMissionManualOverride(true);
                  }
                },
                {
                  label: `${opponentName}'s Primary Mission`,
                  border: 'border-rose-500/40',
                  value: opponentMissionId,
                  recommended: recommendedOpponentMission,
                  onChange: (id: string) => {
                    setOpponentMissionId(id);
                    setMissionManualOverride(true);
                  }
                }
              ].map((slot) => {
                const chosen = deck.primaryMissions.find((m) => m.id === slot.value) || slot.recommended || deck.primaryMissions[0];
                const spec = PRIMARY_MISSION_SPECS[chosen.id];
                return (
                  <div key={slot.label} className={`rounded-xl border ${slot.border} bg-theme-card p-4 space-y-3`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-theme-text-secondary">
                        {slot.label}
                      </span>
                      {slot.recommended && chosen.id === slot.recommended.id && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-600/50 text-emerald-300 font-semibold">
                          Suggested for Disposition
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={chosen.id}
                        onChange={(e) => slot.onChange(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-sm font-semibold"
                      >
                        {deck.primaryMissions.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} {slot.recommended?.id === m.id ? '★ (Suggested)' : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setInfoModal({ title: chosen.name, body: chosen.fullText })}
                        className="btn-theme-icon min-w-[38px] min-h-[38px] rounded-xl"
                        title="View full Primary Mission rules"
                      >
                        <Info className="w-4 h-4 text-sky-400" />
                      </button>
                    </div>

                    {spec && (
                      <div className="rounded-xl bg-theme-bg/80 border border-theme-border-subtle p-3 space-y-1.5 text-xs">
                        <p className="text-theme-text leading-relaxed">{spec.shortSummary}</p>
                        {spec.objectiveAction && (
                          <p className="text-[11px] text-amber-300">
                            <strong>Action ({spec.objectiveAction.name}):</strong> {spec.objectiveAction.summary}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: DEPLOYMENT */}
      {step === 3 && (
        <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                Select Deployment
              </h3>
              <p className="text-xs text-theme-text-muted">
                Suggested deployment is highlighted — pick any of the 6 official Chapter Approved deployments or roll randomly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const pick = deck.deployments[Math.floor(Math.random() * deck.deployments.length)];
                setDeploymentId(pick.id);
                setDeploymentManualOverride(true);
              }}
              className="btn-theme-secondary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
            >
              <Dices className="w-3.5 h-3.5 text-amber-400" />
              <span>Random Deployment</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {deck.deployments.map((dp) => {
              const selected = dp.id === deploymentId;
              const isSuggested = dp.id === suggestedDeploymentId;
              return (
                <button
                  key={dp.id}
                  type="button"
                  onClick={() => {
                    setDeploymentId(dp.id);
                    setDeploymentManualOverride(true);
                  }}
                  className={`rounded-xl overflow-hidden border text-left transition-all flex flex-col bg-theme-card ${
                    selected
                      ? 'border-theme-accent ring-2 ring-theme-accent/40'
                      : 'border-theme-border-subtle hover:border-theme-border'
                  }`}
                >
                  <div className="relative bg-black/40 p-2 flex items-center justify-center">
                    <img
                      src={`${import.meta.env.BASE_URL}${dp.image}`}
                      alt={dp.name}
                      className="h-36 sm:h-44 w-auto object-contain rounded"
                    />
                    {isSuggested && (
                      <span className="absolute top-2 left-2 text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-500/60 text-emerald-300 font-bold">
                        Suggested
                      </span>
                    )}
                    {selected && (
                      <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-theme-accent text-white flex items-center justify-center">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <div className="px-3 py-2 text-xs font-bold text-theme-text text-center">
                    {dp.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 4: DEPLOYMENT / TERRAIN LAYOUT MAP */}
      {step === 4 && (
        <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                Select Battlefield Terrain Map
              </h3>
              <p className="text-xs text-theme-text-muted">
                Showing the 3 official layouts (A, B, C) for your selected Force Dispositions — or browse all 45 maps.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAllLayouts((prev) => !prev)}
                className="btn-theme-secondary px-3 py-1.5 rounded-xl text-xs font-semibold"
              >
                {showAllLayouts ? 'Show Suggested 3 Only' : `Browse All ${deck.layouts.length} Maps`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMapModalTab('layout');
                  setMapModalOpen(true);
                }}
                className="btn-theme-primary px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Full Screen w/ Measurements</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-h-[540px] overflow-y-auto pr-1">
            {displayedLayouts.map((lay) => {
              const selected = lay.id === selectedLayout?.id;
              const isSuggested = recommendedLayouts.some((r) => r.id === lay.id);
              return (
                <button
                  key={lay.id}
                  type="button"
                  onClick={() => setLayoutId(lay.id)}
                  className={`rounded-xl overflow-hidden border text-left transition-all flex flex-col bg-theme-card ${
                    selected
                      ? 'border-theme-accent ring-2 ring-theme-accent/40'
                      : 'border-theme-border-subtle hover:border-theme-border'
                  }`}
                >
                  <div className="relative bg-black/40 p-2 flex items-center justify-center">
                    <img
                      src={`${import.meta.env.BASE_URL}${lay.image}`}
                      alt={lay.name}
                      loading="lazy"
                      className="h-44 w-auto object-contain rounded"
                    />
                    {isSuggested && (
                      <span className="absolute top-2 left-2 text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-500/60 text-emerald-300 font-bold">
                        Layout {lay.letter} ★
                      </span>
                    )}
                    {selected && (
                      <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-theme-accent text-white flex items-center justify-center">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <div className="px-3 py-2 space-y-0.5">
                    <div className="text-xs font-bold text-theme-text truncate">
                      #{lay.number} — Layout {lay.letter}
                    </div>
                    <div className="text-[11px] text-theme-text-muted truncate">{lay.name}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 5: ROLL OFFS & START BATTLE */}
      {step === 5 && (
        <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-5">
          <div>
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
              Pre-Battle Roll Offs
            </h3>
            <p className="text-xs text-theme-text-muted">
              Set who is Defender (deploys first) and who Goes First (determines Top vs Bottom turn order in the Mission Tracker).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Defender Roll-Off */}
            <div className="rounded-xl border border-theme-border-subtle bg-theme-card p-4 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-theme-text-secondary">
                Defender (Deploys First)
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['player', 'opponent'] as PlayerSide[]).map((side) => {
                  const active = defender === side;
                  const label = side === 'player' ? playerName : opponentName;
                  return (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setDefender(side)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-theme-bg border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-theme-text-muted">
                Attacker: <strong className="text-theme-text">{defender === 'player' ? opponentName : playerName}</strong>
              </p>
            </div>

            {/* Goes First Roll-Off */}
            <div className="rounded-xl border border-theme-border-subtle bg-theme-card p-4 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-theme-text-secondary">
                Goes First (Top Half of Battle Screen)
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['player', 'opponent'] as PlayerSide[]).map((side) => {
                  const active = goesFirst === side;
                  const label = side === 'player' ? playerName : opponentName;
                  return (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setGoesFirst(side)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                        active
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-theme-bg border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-theme-text-muted">
                Goes Second: <strong className="text-theme-text">{goesFirst === 'player' ? opponentName : playerName}</strong>
              </p>
            </div>
          </div>

          {/* Optional Twist Card */}
          <div className="rounded-xl border border-theme-border-subtle bg-theme-card p-4 space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-theme-text-secondary">
              Optional Twist Card
            </label>
            <select
              value={twistId}
              onChange={(e) => setTwistId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text text-sm"
            >
              <option value="">No Twist (Standard Chapter Approved)</option>
              {deck.twists.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Footer Navigation Buttons */}
      <div className="flex items-center justify-between gap-2 pt-2">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1) as SetupStep)}
          className="btn-theme-secondary px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 disabled:opacity-40"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        {step < 5 ? (
          <button
            type="button"
            disabled={step === 1 && !step1Valid}
            onClick={() => setStep((s) => Math.min(5, s + 1) as SetupStep)}
            className="btn-theme-primary px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 disabled:opacity-40"
          >
            <span>Next Step</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!step1Valid}
            onClick={handleLaunchBattle}
            className="btn-theme-primary px-6 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-2 shadow-lg"
          >
            <Swords className="w-4 h-4" />
            <span>Begin Battle (Round 1)</span>
          </button>
        )}
      </div>

      {/* Full Screen Map Modal */}
      <PlayNowMapModal
        isOpen={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        layout={selectedLayout}
        deployment={selectedDeployment}
        initialTab={mapModalTab}
      />

      {/* Opponent Manual Army Creation */}
      <CreateArmyModal
        isOpen={isOppCreateOpen}
        onClose={() => setIsOppCreateOpen(false)}
        onCreate={(newRoster) => {
          onAddRoster(newRoster);
          setOpponentRosterId(newRoster.id);
          setIsOppCreateOpen(false);
        }}
      />

      {/* Opponent Copy/Paste or QR Import */}
      <ImportRosterModal
        isOpen={oppImportTab !== null}
        initialTab={oppImportTab || 'paste'}
        onClose={() => setOppImportTab(null)}
        onImportRoster={(importedRoster) => {
          onAddRoster(importedRoster);
          setOpponentRosterId(importedRoster.id);
          setOppImportTab(null);
        }}
      />

      {/* Full Mission Rule Text Modal */}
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
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                {infoModal.title}
              </h3>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto text-xs sm:text-sm text-theme-text-secondary whitespace-pre-line leading-relaxed">
              {infoModal.body}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
