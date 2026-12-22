import React, { useMemo, useState } from 'react';
import { Swords, Crosshair, ArrowLeftRight, Shield, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { ArmyRoster, SelectedUnit } from '../types/roster';
import {
  getUnitPlayStatus,
  isUnitConsolidatedUnderBodyguard,
  isUnitDestroyedInPlay,
  loadRosterPlayState,
  RosterPlayState
} from '../utils/playTracking';
import {
  buildPlaySimUnit,
  buildPresetSimUnit,
  MATHHAMMER_TARGET_PRESETS,
  MathHammerOptions,
  runUnitMathHammer
} from '../utils/unitMathHammer';

export interface OpponentRosterEntry {
  roster: ArmyRoster;
  label: string; // e.g. "Opponent" or "Opp 1 (Player Name)"
}

interface PlayMathHammerPanelProps {
  selectedUnit: SelectedUnit;
  activeRoster: ArmyRoster;
  activePlayState: RosterPlayState;
  opponentRosters: OpponentRosterEntry[];
  onQuickSwapToRoster?: (roster: ArmyRoster) => void;
}

export const PlayMathHammerPanel: React.FC<PlayMathHammerPanelProps> = ({
  selectedUnit,
  activeRoster,
  activePlayState,
  opponentRosters,
  onQuickSwapToRoster
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [phase, setPhase] = useState<MathHammerOptions['phase']>('shooting');
  const [halfRange, setHalfRange] = useState(false);
  const [inCover, setInCover] = useState(false);
  const [hitMod, setHitMod] = useState<-1 | 0 | 1>(0);
  const [woundMod, setWoundMod] = useState<-1 | 0 | 1>(0);
  const [rerollHits, setRerollHits] = useState<'none' | 'ones' | 'all'>('none');
  const [rerollWounds, setRerollWounds] = useState<'none' | 'ones' | 'all'>('none');

  // Build selectable living targets from opponent roster(s) (Singles or Doubles!)
  const opponentTargets = useMemo(() => {
    const groups: {
      roster: ArmyRoster;
      label: string;
      playState: RosterPlayState;
      units: { unit: SelectedUnit; key: string; remainingLabel: string }[];
    }[] = [];

    for (const entry of opponentRosters) {
      const oppState = loadRosterPlayState(entry.roster.id);
      const allUnits = entry.roster.units || [];
      const living = allUnits.filter(
        (u) =>
          !isUnitDestroyedInPlay(u, oppState, allUnits) &&
          !isUnitConsolidatedUnderBodyguard(u, oppState, allUnits)
      );
      if (living.length === 0) continue;
      groups.push({
        roster: entry.roster,
        label: entry.label,
        playState: oppState,
        units: living.map((u) => {
          const st = getUnitPlayStatus(u, oppState, allUnits);
          return {
            unit: u,
            key: `opp:${entry.roster.id}:${u.instanceId}`,
            remainingLabel: st.isSingleModel
              ? `${st.current}/${st.max}W`
              : `${st.current}/${st.max}m`
          };
        })
      });
    }
    return groups;
  }, [opponentRosters]);

  const defaultTargetKey = useMemo(() => {
    if (opponentTargets[0]?.units[0]) {
      return opponentTargets[0].units[0].key;
    }
    return 'preset:preset-meq';
  }, [opponentTargets]);

  const [selectedTargetKey, setSelectedTargetKey] = useState<string>('');
  const effectiveTargetKey = useMemo(() => {
    if (selectedTargetKey) {
      if (selectedTargetKey.startsWith('preset:')) return selectedTargetKey;
      const found = opponentTargets.some((g) => g.units.some((u) => u.key === selectedTargetKey));
      if (found) return selectedTargetKey;
    }
    return defaultTargetKey;
  }, [selectedTargetKey, opponentTargets, defaultTargetKey]);

  const resolvedTarget = useMemo(() => {
    if (effectiveTargetKey.startsWith('preset:')) {
      const pid = effectiveTargetKey.slice('preset:'.length);
      const preset = MATHHAMMER_TARGET_PRESETS.find((p) => p.id === pid) || MATHHAMMER_TARGET_PRESETS[1];
      return {
        isOpponentUnit: false as const,
        preset,
        built: buildPresetSimUnit(preset)
      };
    }
    for (const g of opponentTargets) {
      const found = g.units.find((u) => u.key === effectiveTargetKey);
      if (found) {
        return {
          isOpponentUnit: true as const,
          roster: g.roster,
          unit: found.unit,
          built: buildPlaySimUnit(found.unit, g.roster, g.playState)
        };
      }
    }
    const fallback = MATHHAMMER_TARGET_PRESETS[1];
    return {
      isOpponentUnit: false as const,
      preset: fallback,
      built: buildPresetSimUnit(fallback)
    };
  }, [effectiveTargetKey, opponentTargets]);

  const activeBuilt = useMemo(
    () => (isOpen ? buildPlaySimUnit(selectedUnit, activeRoster, activePlayState) : null),
    [isOpen, selectedUnit, activeRoster, activePlayState]
  );

  const canSwap = resolvedTarget.isOpponentUnit;
  const effectiveSwapped = canSwap && swapped;

  const result = useMemo(() => {
    if (!isOpen || !activeBuilt || !resolvedTarget.built) return null;
    const attacker = effectiveSwapped ? resolvedTarget.built : activeBuilt;
    const defender = effectiveSwapped ? activeBuilt : resolvedTarget.built;
    return runUnitMathHammer(attacker, defender, {
      phase,
      halfRange,
      inCover,
      hitMod,
      woundMod,
      rerollHits,
      rerollWounds,
      trials: 600
    });
  }, [
    isOpen,
    activeBuilt,
    resolvedTarget,
    effectiveSwapped,
    phase,
    halfRange,
    inCover,
    hitMod,
    woundMod,
    rerollHits,
    rerollWounds
  ]);

  const totalOpponentUnits = opponentTargets.reduce((sum, g) => sum + g.units.length, 0);

  return (
    <div className="rounded-xl border border-amber-500/35 bg-gradient-to-br from-amber-950/20 via-slate-900/75 to-slate-900/90 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-amber-500/10 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-amber-300 truncate">
            Play Mode MathHammer
          </span>
          {totalOpponentUnits > 0 ? (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 shrink-0">
              {totalOpponentUnits} Opp Units Ready
            </span>
          ) : (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400 shrink-0">
              Presets
            </span>
          )}
        </div>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-amber-300 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-amber-300 shrink-0" />
        )}
      </button>

      {isOpen && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-amber-500/20 space-y-3">
          {/* Target Picker + Swap Attacker/Defender */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex-1 min-w-0">
              <label className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block mb-1">
                {effectiveSwapped ? 'Opponent Attacker' : 'Target Unit'}
              </label>
              <select
                value={effectiveTargetKey}
                onChange={(e) => {
                  setSelectedTargetKey(e.target.value);
                  if (e.target.value.startsWith('preset:')) setSwapped(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-semibold text-slate-100 focus:outline-none focus:border-amber-400"
              >
                {opponentTargets.map((grp) => (
                  <optgroup key={grp.roster.id} label={`${grp.label} — ${grp.roster.name}`}>
                    {grp.units.map((u) => (
                      <option key={u.key} value={u.key}>
                        {u.unit.name} ({u.remainingLabel})
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Generic Target Profiles">
                  {MATHHAMMER_TARGET_PRESETS.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`}>
                      {p.label} — {p.subLabel}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {canSwap && (
              <div className="flex items-end gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSwapped((v) => !v)}
                  className={`h-[34px] px-2.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    effectiveSwapped
                      ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                      : 'bg-slate-800 border-slate-600 text-slate-200 hover:border-amber-400/60'
                  }`}
                  title="Swap Attacker and Defender to check their retaliation"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{effectiveSwapped ? 'Their Turn' : 'Swap'}</span>
                </button>

                {onQuickSwapToRoster && resolvedTarget.isOpponentUnit && (
                  <button
                    type="button"
                    onClick={() => onQuickSwapToRoster(resolvedTarget.roster)}
                    className="h-[34px] px-2.5 rounded-lg border border-sky-500/40 bg-sky-950/50 text-sky-200 hover:bg-sky-900/50 text-xs font-semibold transition-colors"
                    title={`Switch Play Mode to ${resolvedTarget.roster.name}`}
                  >
                    Open Opp List
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Phase & Quick Modifiers */}
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'shooting', label: 'Shooting', icon: Crosshair },
              { id: 'melee', label: 'Melee', icon: Swords },
              { id: 'both', label: 'Shoot + Fight', icon: Sparkles }
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPhase(id)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors ${
                  phase === id
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{label}</span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => setHalfRange((v) => !v)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold ${
                halfRange
                  ? 'bg-orange-500/20 border-orange-400/60 text-orange-200'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
              title="Triggers [MELTA] and [RAPID FIRE]"
            >
              ≤½ Range
            </button>

            <button
              type="button"
              onClick={() => setInCover((v) => !v)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 ${
                inCover
                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Shield className="w-3 h-3" />
              <span>Cover</span>
            </button>

            <button
              type="button"
              onClick={() => setHitMod((m) => (m === 0 ? 1 : m === 1 ? -1 : 0))}
              className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold ${
                hitMod > 0
                  ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-200'
                  : hitMod < 0
                  ? 'bg-rose-500/20 border-rose-500/60 text-rose-200'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {hitMod === 0 ? '±Hit' : hitMod > 0 ? '+1 Hit' : '-1 Hit'}
            </button>

            <button
              type="button"
              onClick={() => setWoundMod((m) => (m === 0 ? 1 : m === 1 ? -1 : 0))}
              className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold ${
                woundMod > 0
                  ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-200'
                  : woundMod < 0
                  ? 'bg-rose-500/20 border-rose-500/60 text-rose-200'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {woundMod === 0 ? '±Wnd' : woundMod > 0 ? '+1 Wnd' : '-1 Wnd'}
            </button>

            <button
              type="button"
              onClick={() =>
                setRerollHits((r) => (r === 'none' ? 'ones' : r === 'ones' ? 'all' : 'none'))
              }
              className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold ${
                rerollHits !== 'none'
                  ? 'bg-indigo-500/20 border-indigo-400/60 text-indigo-200'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {rerollHits === 'none' ? 'RR Hit' : rerollHits === 'ones' ? 'RR1 Hit' : 'RR All Hit'}
            </button>

            <button
              type="button"
              onClick={() =>
                setRerollWounds((r) => (r === 'none' ? 'ones' : r === 'ones' ? 'all' : 'none'))
              }
              className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold ${
                rerollWounds !== 'none'
                  ? 'bg-indigo-500/20 border-indigo-400/60 text-indigo-200'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {rerollWounds === 'none' ? 'RR Wnd' : rerollWounds === 'ones' ? 'RR1 Wnd' : 'RR All Wnd'}
            </button>
          </div>

          {/* Results Summary */}
          {result && (
            <div className="space-y-2.5">
              <div className="text-[11px] text-slate-300 flex items-center justify-between gap-2 flex-wrap px-2 py-1 rounded-lg bg-slate-950/60 border border-slate-800">
                <span>
                  <strong className={effectiveSwapped ? 'text-rose-300' : 'text-sky-300'}>
                    {result.attackerName}
                  </strong>{' '}
                  <span className="text-slate-500">({result.attackerModelsLabel})</span> →{' '}
                  <strong className={effectiveSwapped ? 'text-sky-300' : 'text-rose-300'}>
                    {result.defenderName}
                  </strong>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {result.defenderStatsLabel}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-2 px-1">
                  <div className="text-base sm:text-lg font-mono font-black text-amber-300 leading-none">
                    {result.avgDamage}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Avg Dmg</div>
                </div>
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-2 px-1">
                  <div className="text-base sm:text-lg font-mono font-black text-sky-300 leading-none">
                    {result.avgModelsSlain}
                    <span className="text-[10px] text-slate-500 font-normal">/{result.defenderModelsStart}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Slain</div>
                </div>
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-2 px-1">
                  <div className="text-base sm:text-lg font-mono font-black text-emerald-300 leading-none">
                    {result.wipeChancePct}%
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Wipe Unit</div>
                </div>
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-2 px-1">
                  <div className="text-base sm:text-lg font-mono font-black text-fuchsia-300 leading-none">
                    {result.belowHalfChancePct}%
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">&lt;½ Str</div>
                </div>
              </div>

              {result.weaponBreakdown.length > 0 ? (
                <div className="rounded-lg bg-slate-950/60 border border-slate-800 divide-y divide-slate-800/80">
                  {result.weaponBreakdown.map((wb, idx) => (
                    <div
                      key={`${wb.name}-${idx}`}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-[9px] font-mono uppercase px-1 py-0.5 rounded ${
                            wb.phase === 'ranged'
                              ? 'bg-sky-950 text-sky-300 border border-sky-800/60'
                              : 'bg-rose-950 text-rose-300 border border-rose-800/60'
                          }`}
                        >
                          {wb.phase === 'ranged' ? 'RNG' : 'MEL'}
                        </span>
                        <span className="text-slate-200 font-medium truncate">{wb.name}</span>
                      </div>
                      <div className="font-mono text-slate-300 shrink-0">
                        <span className="text-amber-300 font-bold">{wb.avgDamage}</span> dmg
                        <span className="text-slate-500 ml-1.5">({wb.avgKills} slain)</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400 text-center py-2">
                  No {phase === 'shooting' ? 'ranged' : phase === 'melee' ? 'melee' : ''} weapons equipped.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
