import React, { useMemo, useState } from 'react';
import { Crown, Trash2, Copy, Eye, Skull, Check, Zap, Flame, X, Star, AlertTriangle, Crosshair, Split, Minus, Plus } from 'lucide-react';
import {
  SelectedUnit,
  Enhancement,
  SelectedDetachment,
  BattleSize,
  isLegendsUnit,
  isSpecialUnit,
  getUnitTotalPts,
  getUnitWargearPts,
  getUnitDuplicatePenalty,
  getDatasheetEffectiveMaxPerArmy,
  hasHoundpackLance,
  isWarDogUnit
} from '../types/roster';
import { getDatasheetRosterLimitStatus } from '../utils/validator';
import { doesEnhancementAffectLedUnit } from '../utils/equippedStats';
import {
  RosterPlayState,
  UnitPlayState,
  getAttachedChildrenForBodyguard,
  getUnitPlayStatus,
  isUnitDestroyedInPlay,
  unitHasMartialKatah,
  unitHasWaaagh,
  unitIsAlwaysRiledUp,
  extractOncePerBattleTrackers,
  canSplitUnitInPlay,
  initUnitSplitState
} from '../utils/playTracking';
import { ASTRA_ORDERS, TrackableArmyRuleType } from '../utils/armyRuleTracking';
import { DatasheetModal } from './DatasheetModal';

interface UnitCardProps {
  unit: SelectedUnit;
  allUnitsInRoster: SelectedUnit[];
  availableEnhancements: Enhancement[];
  selectedDetachments?: SelectedDetachment[];
  factionId?: string | null;
  factionName?: string | null;
  battleSize?: BattleSize;
  isPlayMode?: boolean;
  playState?: RosterPlayState;
  isDestroyedCard?: boolean;
  armyRuleType?: TrackableArmyRuleType | null;
  onStepPlayRemaining?: (unit: SelectedUnit, delta: number) => void;
  onSetPlayRemaining?: (unit: SelectedUnit, nextValue: number) => void;
  onPatchUnitPlayState?: (unitId: string, patch: Partial<UnitPlayState>) => void;
  onOpenDatasheet?: (unit: SelectedUnit) => void;
  onUpdateUnit: (updated: SelectedUnit) => void;
  onDuplicateUnit: (unit: SelectedUnit) => void;
  onRemoveUnit: (instanceId: string) => void;
  onSetWarlord: (instanceId: string) => void;
}

export const UnitCard: React.FC<UnitCardProps> = ({
  unit,
  allUnitsInRoster,
  availableEnhancements,
  selectedDetachments = [],
  factionId = null,
  factionName = null,
  battleSize = 'strike-force',
  isPlayMode = false,
  playState = {},
  isDestroyedCard = false,
  armyRuleType = null,
  onStepPlayRemaining,
  onSetPlayRemaining,
  onPatchUnitPlayState,
  onOpenDatasheet,
  onUpdateUnit,
  onDuplicateUnit,
  onRemoveUnit,
  onSetWarlord
}) => {
  const [isDatasheetOpen, setIsDatasheetOpen] = useState(false);
  const [isOrderPickerOpen, setIsOrderPickerOpen] = useState(false);

  const openDatasheet = () => {
    if (onOpenDatasheet) {
      onOpenDatasheet(unit);
    } else {
      setIsDatasheetOpen(true);
    }
  };

  const wargearPts = getUnitWargearPts(unit);
  const dupPenalty = getUnitDuplicatePenalty(unit, allUnitsInRoster);

  // Attached unit references
  const attachedLeader = allUnitsInRoster.find((u) => u.instanceId === unit.attachedLeaderId);
  const attachedSupport = allUnitsInRoster.find((u) => u.instanceId === unit.attachedSupportId);
  const attachedRetinue = allUnitsInRoster.find((u) => u.instanceId === unit.attachedRetinueId);
  const attachedToBodyguard = allUnitsInRoster.find((u) => u.instanceId === unit.attachedToBodyguardId);

  const attachedChildren =
    isPlayMode && !isDestroyedCard && !unit.attachedToBodyguardId
      ? getAttachedChildrenForBodyguard(unit, allUnitsInRoster)
      : [];
  const livingAttachedChildren = attachedChildren.filter(
    (c) => !isUnitDestroyedInPlay(c.unit, playState, allUnitsInRoster)
  );
  const destroyedAttachedChildren = attachedChildren.filter((c) =>
    isUnitDestroyedInPlay(c.unit, playState, allUnitsInRoster)
  );

  const totalCost =
    isPlayMode && !isDestroyedCard && livingAttachedChildren.length > 0
      ? getUnitTotalPts(unit, allUnitsInRoster) +
        livingAttachedChildren.reduce((sum, c) => sum + getUnitTotalPts(c.unit, allUnitsInRoster), 0)
      : getUnitTotalPts(unit, allUnitsInRoster);

  const leaderUnitEnhancement =
    attachedLeader?.enhancement &&
    doesEnhancementAffectLedUnit(attachedLeader.enhancement) &&
    !(isPlayMode && isUnitDestroyedInPlay(attachedLeader, playState, allUnitsInRoster))
      ? { enhancement: attachedLeader.enhancement, leaderName: attachedLeader.name }
      : null;

  const supportUnitEnhancement =
    attachedSupport?.enhancement &&
    doesEnhancementAffectLedUnit(attachedSupport.enhancement) &&
    !(isPlayMode && isUnitDestroyedInPlay(attachedSupport, playState, allUnitsInRoster))
      ? { enhancement: attachedSupport.enhancement, leaderName: attachedSupport.name }
      : null;

  const bodyguardDestroyedWhileIndependent = Boolean(
    isPlayMode &&
      !isDestroyedCard &&
      attachedToBodyguard &&
      isUnitDestroyedInPlay(attachedToBodyguard, playState, allUnitsInRoster)
  );

  const hasWarlordInCard =
    unit.isWarlord ||
    (isPlayMode && !isDestroyedCard && livingAttachedChildren.some((c) => c.unit.isWarlord));

  const showKatahToggle = Boolean(
    isPlayMode &&
      !isDestroyedCard &&
      armyRuleType === 'martial-katah' &&
      onPatchUnitPlayState &&
      unitHasMartialKatah(unit, livingAttachedChildren)
  );
  const isKatahUsed = Boolean(playState[unit.instanceId]?.kaTahUsed);

  const showOrderControl = Boolean(
    isPlayMode &&
      !isDestroyedCard &&
      armyRuleType === 'voice-of-command' &&
      onPatchUnitPlayState &&
      !unit.datasheet?.isAllied
  );
  const activeOrderId = playState[unit.instanceId]?.activeOrder || null;
  const activeOrderDef = activeOrderId
    ? ASTRA_ORDERS.find((o) => o.id === activeOrderId) || null
    : null;

  const showRiledUpControl = Boolean(
    isPlayMode &&
      !isDestroyedCard &&
      armyRuleType === 'waaagh' &&
      onPatchUnitPlayState &&
      unitHasWaaagh(unit, livingAttachedChildren)
  );
  const isAlwaysRiledUp =
    showRiledUpControl && unitIsAlwaysRiledUp(unit, livingAttachedChildren);
  const isRiledUp = isAlwaysRiledUp || Boolean(playState[unit.instanceId]?.riledUp);

  const unitPlayEntry = playState[unit.instanceId];
  const unitPlayStatus = useMemo(
    () => (isPlayMode ? getUnitPlayStatus(unit, playState, allUnitsInRoster) : null),
    [isPlayMode, unit, playState, allUnitsInRoster]
  );
  const isBattleShocked = Boolean(unitPlayEntry?.battleShocked);
  const splitState = unitPlayEntry?.split || null;
  const canSplit = Boolean(isPlayMode && !isDestroyedCard && onPatchUnitPlayState && canSplitUnitInPlay(unit));

  const oncePerBattleItems = useMemo(
    () =>
      isPlayMode && !isDestroyedCard
        ? extractOncePerBattleTrackers(unit, livingAttachedChildren, allUnitsInRoster)
        : [],
    [isPlayMode, isDestroyedCard, unit, livingAttachedChildren, allUnitsInRoster]
  );
  const usedOnceIds = unitPlayEntry?.oncePerBattleUsed || [];

  const handleToggleOncePerBattle = (itemId: string) => {
    if (!onPatchUnitPlayState) return;
    const isUsed = usedOnceIds.includes(itemId);
    const next = isUsed ? usedOnceIds.filter((id) => id !== itemId) : [...usedOnceIds, itemId];
    onPatchUnitPlayState(unit.instanceId, { oncePerBattleUsed: next });
  };

  const handleToggleSplit = () => {
    if (!onPatchUnitPlayState) return;
    if (splitState) {
      onPatchUnitPlayState(unit.instanceId, { split: null });
    } else {
      const nextSplit = initUnitSplitState(unit, playState, allUnitsInRoster);
      onPatchUnitPlayState(unit.instanceId, { split: nextSplit });
    }
  };

  const handleStepSplitGroup = (group: 'A' | 'B', delta: number) => {
    if (!onPatchUnitPlayState || !splitState) return;
    const maxTotal = unitPlayStatus?.max || unit.modelsCount || 2;
    const nextA = group === 'A' ? Math.max(0, Math.min(maxTotal - splitState.groupBModels, splitState.groupAModels + delta)) : splitState.groupAModels;
    const nextB = group === 'B' ? Math.max(0, Math.min(maxTotal - splitState.groupAModels, splitState.groupBModels + delta)) : splitState.groupBModels;
    const nextTotal = nextA + nextB;
    onPatchUnitPlayState(unit.instanceId, {
      split: { ...splitState, groupAModels: nextA, groupBModels: nextB },
      modelsRemaining: nextTotal >= maxTotal ? undefined : nextTotal
    });
  };

  const showPlayStatusStrip = Boolean(
    isPlayMode && !isDestroyedCard && onPatchUnitPlayState
  );

  const isHoundpackWarDog = !isPlayMode && isWarDogUnit(unit) && hasHoundpackLance(selectedDetachments);
  const houndpackDesignatedCount = isHoundpackWarDog
    ? allUnitsInRoster.filter((u) => isWarDogUnit(u) && u.isHoundpackCharacter).length
    : 0;

  return (
    <>
      {/* Sleek, Elevated Unit Card */}
      <div
        onClick={openDatasheet}
        className={`card-theme-item px-3.5 sm:px-4 py-3 flex flex-col gap-2.5 cursor-pointer active:scale-[0.998] group ${
          isDestroyedCard
            ? '!border-red-900/55 !bg-theme-card/65 opacity-90 hover:opacity-100'
            : isPlayMode && isBattleShocked
            ? '!border-fuchsia-500/65 !bg-fuchsia-950/15'
            : ''
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          {/* Left: Name, Model Count, Badges */}
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1.5 min-w-0">
              {hasWarlordInCard && (
                <span
                  title="Warlord"
                  aria-label="Warlord"
                  className="shrink-0 mt-0.5 text-amber-400"
                >
                  <Crown className="w-4 h-4 fill-amber-400/20 stroke-[2.2]" />
                </span>
              )}

              {isDestroyedCard && (
                <span
                  title="Destroyed"
                  aria-label="Destroyed"
                  className="shrink-0 mt-0.5 text-red-400"
                >
                  <Skull className="w-4 h-4 stroke-[2.2]" />
                </span>
              )}

              {isPlayMode && unit.isHoundpackCharacter && isWarDogUnit(unit) && hasHoundpackLance(selectedDetachments) && (
                <span
                  title="Houndpack Lance: Designated CHARACTER (gains Strategic Commander)"
                  className="shrink-0 mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-200 border border-amber-400/50 font-mono tracking-wider"
                >
                  CHARACTER
                </span>
              )}

              {isLegendsUnit(unit) && (
                <span className="shrink-0 mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-theme-elevated text-theme-text-secondary border border-theme-border font-mono tracking-wider">
                  LEGENDS
                </span>
              )}

              {isSpecialUnit(unit) && (
                <span
                  title="Special / House-Rule Unit"
                  aria-label="Special Unit"
                  className="shrink-0 mt-0.5 text-amber-400"
                >
                  <Star className="w-4 h-4 fill-amber-400 stroke-[2]" />
                </span>
              )}

              <h4
                className={`font-warhammer text-sm sm:text-base font-bold transition-colors tracking-wide leading-snug line-clamp-2 min-w-0 flex-1 ${
                  isDestroyedCard
                    ? 'text-red-200/90 group-hover:text-red-100'
                    : 'text-theme-text group-hover:text-theme-accent-soft'
                }`}
              >
                {unit.name}
              </h4>
            </div>

            <div className="flex items-center gap-2 text-xs text-theme-text-secondary flex-wrap mt-1">
              <span className="font-medium">
                {unit.modelsCount} {unit.modelsCount === 1 ? 'Model' : 'Models'}
              </span>

              {isHoundpackWarDog && (unit.isHoundpackCharacter || houndpackDesignatedCount < 3) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const nextVal = !unit.isHoundpackCharacter;
                    onUpdateUnit({
                      ...unit,
                      isHoundpackCharacter: nextVal,
                      ...(nextVal
                        ? {}
                        : {
                            isWarlord: false,
                            enhancement: unit.enhancement?.isUpgrade ? unit.enhancement : undefined
                          })
                    });
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold transition-colors ${
                    unit.isHoundpackCharacter
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                      : 'bg-theme-surface border-theme-border-subtle text-theme-text-secondary hover:border-amber-400/60 hover:text-amber-200'
                  }`}
                  title={
                    unit.isHoundpackCharacter
                      ? 'Houndpack Lance: Designated CHARACTER (click to unmark)'
                      : 'Houndpack Lance: Mark this War Dog as CHARACTER (gains Strategic Commander & Enhancement/Warlord eligibility)'
                  }
                >
                  <span>
                    {unit.isHoundpackCharacter
                      ? `Character (${houndpackDesignatedCount}/3)`
                      : `+ Make Character (${houndpackDesignatedCount}/3)`}
                  </span>
                </button>
              )}

              {unit.enhancement && (
                <span className="text-amber-300/95 font-medium truncate max-w-[260px]">
                  • {unit.enhancement.name} (+{unit.enhancement.pts} pts)
                </span>
              )}

              {wargearPts > 0 && (
                <span className="text-theme-accent-soft/85 font-mono font-medium">
                  • Wargear (+{wargearPts} pts)
                </span>
              )}

              {dupPenalty > 0 && (
                <span
                  title="Additional points penalty applied for taking multiple copies of this unit"
                  className="text-amber-400/95 font-mono font-medium"
                >
                  • Duplicate Penalty (+{dupPenalty} pts)
                </span>
              )}

              {!isPlayMode && attachedLeader && (
                <span className="text-theme-text-secondary font-medium truncate max-w-[220px]">
                  • Leader: {attachedLeader.name}
                </span>
              )}

              {leaderUnitEnhancement && (
                <span className="text-amber-300/95 font-medium truncate max-w-[280px]">
                  • {leaderUnitEnhancement.enhancement.name} (via {leaderUnitEnhancement.leaderName})
                </span>
              )}

              {!isPlayMode && attachedSupport && (
                <span className="text-theme-text-secondary font-medium truncate max-w-[220px]">
                  • Support: {attachedSupport.name}
                </span>
              )}

              {!isPlayMode && attachedRetinue && (
                <span className="text-teal-300/90 font-medium truncate max-w-[220px]">
                  • Retinue: {attachedRetinue.name}
                </span>
              )}

              {supportUnitEnhancement && (
                <span className="text-amber-300/95 font-medium truncate max-w-[280px]">
                  • {supportUnitEnhancement.enhancement.name} (via {supportUnitEnhancement.leaderName})
                </span>
              )}

              {!isPlayMode && attachedToBodyguard && (
                <span className="text-theme-text-muted font-medium truncate max-w-[200px]">
                  • Attached to: {attachedToBodyguard.name}
                </span>
              )}

              {bodyguardDestroyedWhileIndependent && attachedToBodyguard && (
                <span className="text-amber-300/85 font-medium truncate max-w-[240px]">
                  • Operating Solo ({attachedToBodyguard.name} destroyed)
                </span>
              )}

              {isPlayMode && isDestroyedCard && attachedToBodyguard && (
                <span className="text-theme-text-muted font-medium truncate max-w-[220px]">
                  • Was attached to: {attachedToBodyguard.name}
                </span>
              )}

              {isPlayMode &&
                !isDestroyedCard &&
                livingAttachedChildren.map((child) => (
                  <span
                    key={child.unit.instanceId}
                    className={`${
                      child.role === 'Retinue'
                        ? 'text-teal-300/90'
                        : 'text-theme-text-secondary'
                    } font-medium truncate max-w-[260px]`}
                  >
                    • {child.role}: {child.unit.name}
                    {child.unit.enhancement && !doesEnhancementAffectLedUnit(child.unit.enhancement)
                      ? ` (${child.unit.enhancement.name})`
                      : ''}
                  </span>
                ))}

              {isPlayMode &&
                !isDestroyedCard &&
                destroyedAttachedChildren.map((dc) => (
                  <span
                    key={dc.unit.instanceId}
                    className="text-red-300/85 font-medium truncate max-w-[220px]"
                  >
                    • {dc.role}: {dc.unit.name} (Destroyed)
                  </span>
                ))}
            </div>
          </div>

          {/* Right: Cost & Action Buttons */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
            <span className="font-mono text-sm sm:text-base font-bold text-theme-text whitespace-nowrap mr-0.5">
              {totalCost} <span className="text-xs font-normal text-theme-text-secondary">pts</span>
            </span>

            {isPlayMode ? (
              <button
                type="button"
                onClick={openDatasheet}
                className="btn-theme-icon min-h-[34px] min-w-[34px] rounded-lg"
                title="View Datasheet"
                aria-label={`View ${unit.name} datasheet`}
              >
                <Eye className="w-3.5 h-3.5 stroke-[2]" />
              </button>
            ) : (
              <>
                {!unit.isEpicHero &&
                  getDatasheetEffectiveMaxPerArmy(unit.datasheet, { factionId, factionName, detachments: selectedDetachments }) !== 1 && (() => {
                    const dupLimit = getDatasheetRosterLimitStatus(unit.datasheet, {
                      units: allUnitsInRoster,
                      battleSize,
                      factionId,
                      factionName,
                      detachments: selectedDetachments
                    });
                    return (
                      <button
                        type="button"
                        disabled={dupLimit.isMaxedOut}
                        onClick={() => onDuplicateUnit(unit)}
                        className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center ${
                          dupLimit.isMaxedOut
                            ? 'bg-theme-elevated/40 text-theme-text-muted border border-theme-border-subtle cursor-not-allowed'
                            : 'btn-theme-icon'
                        }`}
                        title={dupLimit.blockReason || (dupLimit.isMaxedOut ? 'Maximum unit limit reached' : 'Duplicate unit')}
                        aria-label="Duplicate unit"
                      >
                        <Copy className="w-3.5 h-3.5 stroke-[2]" />
                      </button>
                    );
                  })()}

                <button
                  type="button"
                  onClick={() => onRemoveUnit(unit.instanceId)}
                  className="btn-theme-danger-icon min-h-[34px] min-w-[34px] rounded-lg"
                  title="Remove unit"
                  aria-label="Remove unit"
                >
                  <Trash2 className="w-3.5 h-3.5 stroke-[2]" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Play Mode Status Controls: Battle-shock, Split Unit, Once-Per-Battle, & Per-Unit Army Rules */}
        {(showPlayStatusStrip || showKatahToggle || showOrderControl || showRiledUpControl) && (
          <div
            className="pt-2 border-t border-theme-border-subtle/60 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Row 1: Battle-shock & Split Unit toggles */}
            {showPlayStatusStrip && onPatchUnitPlayState && (
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {!splitState && (
                    <button
                      type="button"
                      onClick={() =>
                        onPatchUnitPlayState(unit.instanceId, {
                          battleShocked: !isBattleShocked
                        })
                      }
                      className={`min-h-[26px] px-2 py-0.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors ${
                        isBattleShocked
                          ? 'bg-fuchsia-500/20 border-fuchsia-400/70 text-fuchsia-200 hover:bg-fuchsia-500/30'
                          : unitPlayStatus?.isBelowHalf
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-200 hover:bg-amber-500/25'
                          : 'bg-theme-surface border-theme-border-subtle text-theme-text-muted hover:text-theme-text hover:border-fuchsia-500/40'
                      }`}
                      title={
                        isBattleShocked
                          ? 'Unit is Battle-shocked (OC 0, cannot be targeted by Stratagems). Click to clear.'
                          : unitPlayStatus?.isBelowHalf
                          ? 'Below Half-strength — take a Battle-shock test in your Command phase!'
                          : 'Mark unit Battle-shocked'
                      }
                    >
                      <AlertTriangle className={`w-3 h-3 shrink-0 ${isBattleShocked ? 'text-fuchsia-300' : unitPlayStatus?.isBelowHalf ? 'text-amber-400' : ''}`} />
                      <span>
                        {isBattleShocked
                          ? 'Battle-shocked (OC 0)'
                          : unitPlayStatus?.isBelowHalf
                          ? '<½ Test BS'
                          : 'Battle-shock'}
                      </span>
                    </button>
                  )}

                  {canSplit && (
                    <button
                      type="button"
                      onClick={handleToggleSplit}
                      className={`min-h-[26px] px-2 py-0.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                        splitState
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-200 hover:bg-sky-500/30'
                          : 'bg-theme-surface border-theme-border-subtle text-theme-text-muted hover:text-theme-text hover:border-sky-500/40'
                      }`}
                      title={splitState ? 'Merge split unit back into one card' : 'Split unit into two equal sub-units (e.g. Combat Squads / Venom / Immolator)'}
                    >
                      <Split className="w-3 h-3 shrink-0" />
                      <span>{splitState ? 'Unsplit' : 'Split Unit'}</span>
                    </button>
                  )}
                </div>

                {unitPlayStatus && !splitState && (
                  <span className="text-[10px] font-mono text-theme-text-muted">
                    {unitPlayStatus.isSingleModel
                      ? `${unitPlayStatus.current}/${unitPlayStatus.max}W`
                      : `${unitPlayStatus.current}/${unitPlayStatus.max}m`}
                  </span>
                )}
              </div>
            )}

            {/* Split Unit Group A / Group B Mini Trackers */}
            {splitState && onPatchUnitPlayState && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {(['A', 'B'] as const).map((grp) => {
                  const count = grp === 'A' ? splitState.groupAModels : splitState.groupBModels;
                  const bs = grp === 'A' ? Boolean(splitState.groupABattleShocked) : Boolean(splitState.groupBBattleShocked);
                  const halfCap = grp === 'A' ? Math.ceil((unitPlayStatus?.max || unit.modelsCount || 2) / 2) : Math.floor((unitPlayStatus?.max || unit.modelsCount || 2) / 2);
                  const belowHalf = count > 0 && count < halfCap / 2;
                  return (
                    <div
                      key={grp}
                      className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border ${
                        count <= 0
                          ? 'bg-red-950/20 border-red-800/50 opacity-75'
                          : bs
                          ? 'bg-fuchsia-950/25 border-fuchsia-500/50'
                          : 'bg-theme-bg/60 border-theme-border-subtle'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono font-bold uppercase text-sky-300">
                          Grp {grp}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onPatchUnitPlayState(unit.instanceId, {
                              split: {
                                ...splitState,
                                ...(grp === 'A' ? { groupABattleShocked: !bs } : { groupBBattleShocked: !bs })
                              }
                            })
                          }
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            bs
                              ? 'bg-fuchsia-500/25 border-fuchsia-400/70 text-fuchsia-200'
                              : belowHalf
                              ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                              : 'bg-theme-surface border-theme-border-subtle text-theme-text-muted hover:text-theme-text'
                          }`}
                          title="Toggle Battle-shock for this split half"
                        >
                          {bs ? 'BS (OC 0)' : belowHalf ? '<½ BS' : 'BS'}
                        </button>
                      </div>
                      <div className="inline-flex items-center gap-0.5 rounded-md bg-theme-surface border border-theme-border p-0.5">
                        <button
                          type="button"
                          disabled={count <= 0}
                          onClick={() => handleStepSplitGroup(grp, -1)}
                          className="w-6 h-6 rounded flex items-center justify-center text-theme-text-secondary hover:text-theme-text hover:bg-theme-elevated disabled:opacity-25"
                          aria-label={`Decrease Group ${grp} models`}
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className={`font-mono text-xs font-bold px-1.5 ${count <= 0 ? 'text-red-300' : 'text-theme-text'}`}>
                          {count}/{halfCap}
                        </span>
                        <button
                          type="button"
                          disabled={count >= halfCap}
                          onClick={() => handleStepSplitGroup(grp, 1)}
                          className="w-6 h-6 rounded flex items-center justify-center text-theme-text-secondary hover:text-theme-text hover:bg-theme-elevated disabled:opacity-25"
                          aria-label={`Increase Group ${grp} models`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Once-Per-Battle & [ONE SHOT] Trackers */}
            {oncePerBattleItems.length > 0 && onPatchUnitPlayState && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {oncePerBattleItems.map((item) => {
                  const used = usedOnceIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleToggleOncePerBattle(item.id)}
                      className={`min-h-[25px] px-2 py-0.5 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-colors ${
                        used
                          ? 'bg-theme-surface/60 border-theme-border-subtle text-theme-text-muted line-through opacity-70 hover:opacity-100'
                          : item.kind === 'one-shot'
                          ? 'bg-orange-500/15 border-orange-500/50 text-orange-200 hover:bg-orange-500/25'
                          : item.kind === 'enhancement'
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25'
                          : 'bg-sky-500/15 border-sky-500/50 text-sky-200 hover:bg-sky-500/25'
                      }`}
                      title={`${item.label}${item.ownerName ? ` (${item.ownerName})` : ''} — ${
                        item.kind === 'one-shot' ? '[ONE SHOT] weapon' : 'Once per battle'
                      }. Click to toggle used.`}
                    >
                      {item.kind === 'one-shot' ? (
                        <Crosshair className="w-3 h-3 shrink-0" />
                      ) : (
                        <Zap className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate max-w-[170px]">{item.label}</span>
                      <span className="font-mono text-[9px] opacity-80">
                        {used ? 'USED' : item.kind === 'one-shot' ? '1-SHOT' : '1×'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {showKatahToggle && onPatchUnitPlayState && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-theme-text-muted">
                  Martial Ka&apos;tah
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onPatchUnitPlayState(unit.instanceId, {
                      kaTahUsed: !isKatahUsed
                    })
                  }
                  className={`min-h-[28px] px-2.5 py-0.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                    isKatahUsed
                      ? 'bg-theme-surface border-theme-border-subtle text-theme-text-muted'
                      : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25'
                  }`}
                >
                  {isKatahUsed ? (
                    <span>Ka&apos;tah Used</span>
                  ) : (
                    <>
                      <Check className="w-3 h-3 stroke-[2.5]" />
                      <span>Readied</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {showOrderControl && onPatchUnitPlayState && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold text-theme-text-muted">
                    Order
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setIsOrderPickerOpen((v) => !v)}
                      className={`min-h-[28px] px-2.5 py-0.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors ${
                        activeOrderDef
                          ? 'bg-amber-500/15 border-amber-400/60 text-amber-200 hover:bg-amber-500/25'
                          : 'bg-theme-surface border-theme-border-subtle text-theme-text-secondary hover:border-amber-500/40'
                      }`}
                    >
                      <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>
                        {activeOrderDef
                          ? `${activeOrderDef.name} (${activeOrderDef.shortName})`
                          : '+ Issue Order'}
                      </span>
                    </button>
                    {activeOrderDef && (
                      <button
                        type="button"
                        onClick={() => {
                          onPatchUnitPlayState(unit.instanceId, { activeOrder: null });
                          setIsOrderPickerOpen(false);
                        }}
                        className="min-h-[28px] min-w-[28px] rounded-lg bg-theme-surface border border-theme-border-subtle text-theme-text-muted hover:text-theme-text flex items-center justify-center"
                        title="Clear Order"
                        aria-label="Clear Order"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {isOrderPickerOpen && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 pt-1">
                    {ASTRA_ORDERS.map((ord) => {
                      const selected = activeOrderId === ord.id;
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => {
                            onPatchUnitPlayState(unit.instanceId, {
                              activeOrder: selected ? null : ord.id
                            });
                            setIsOrderPickerOpen(false);
                          }}
                          className={`text-left px-2 py-1.5 rounded-lg border text-[11px] transition-colors ${
                            selected
                              ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 font-bold'
                              : 'bg-theme-surface border-theme-border-subtle text-theme-text-secondary hover:border-amber-500/40'
                          }`}
                        >
                          <div className="font-bold truncate text-theme-text">{ord.name}</div>
                          <div className="text-[10px] text-amber-300/90 font-mono">{ord.shortName}</div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {showRiledUpControl && onPatchUnitPlayState && (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-semibold text-theme-text-muted shrink-0">
                    Waaagh!
                  </span>
                  {isRiledUp && (
                    <span className="text-[10px] text-emerald-300/85 font-mono truncate">
                      5+ InSv • Assault • Adv+Chg
                    </span>
                  )}
                </div>
                {isAlwaysRiledUp ? (
                  <span className="min-h-[28px] px-2.5 py-0.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 text-[11px] font-bold flex items-center gap-1 shrink-0">
                    <Flame className="w-3 h-3 stroke-[2.2]" />
                    <span>Riled Up (Always)</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onPatchUnitPlayState(unit.instanceId, {
                        riledUp: !isRiledUp
                      })
                    }
                    className={`min-h-[28px] px-2.5 py-0.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors shrink-0 ${
                      isRiledUp
                        ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-theme-surface border-theme-border-subtle text-theme-text-secondary hover:border-amber-500/40'
                    }`}
                  >
                    {isRiledUp ? (
                      <>
                        <Flame className="w-3 h-3 stroke-[2.2]" />
                        <span>Riled Up</span>
                      </>
                    ) : (
                      <span>+ Riled Up</span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Fallback local Datasheet Modal when not hoisted to parent */}
      {!onOpenDatasheet && (
        <DatasheetModal
          unit={unit.datasheet}
          selectedUnit={unit}
          allUnitsInRoster={allUnitsInRoster}
          availableEnhancements={availableEnhancements}
          selectedDetachments={selectedDetachments}
          factionId={factionId}
          factionName={factionName}
          isPlayMode={isPlayMode}
          playState={playState}
          onStepPlayRemaining={onStepPlayRemaining}
          onSetPlayRemaining={onSetPlayRemaining}
          onUpdateUnit={onUpdateUnit}
          onSetWarlord={onSetWarlord}
          isOpen={isDatasheetOpen}
          onClose={() => setIsDatasheetOpen(false)}
        />
      )}
    </>
  );
};
