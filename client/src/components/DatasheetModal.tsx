import React, { useState, useEffect, useMemo } from 'react';
import { X, Shield, Swords, Crosshair, Sparkles, Tag, Users, Star, Eye, Check, ChevronDown, ChevronRight, Plus, Minus, Zap, Camera, AlertTriangle, Crown } from 'lucide-react';
import {
  ArmyRoster,
  Datasheet,
  SelectedUnit,
  Enhancement,
  SelectedDetachment,
  WargearOption,
  isLegendsUnit,
  isSpecialUnit,
  getUnitRole,
  getUnitWargearPts,
  getUnitPerModelCount,
  getUnitTotalPts,
  getEligibleEnhancementsForUnit,
  getUnitBaseCostForModelCount,
  getEffectiveOptionMaxCount,
  getEffectiveGroupMaxCount,
  adjustSelectedOptionsForModelCount,
  getEffectiveUnitAddedKeywords,
  getEffectiveCanLead,
  canUnitLeadBodyguard,
  isRetinueUnit,
  hasAttachedCryptek,
  getAttachedCryptekForBodyguard,
  canRetinueAttachToBodyguard,
  isWarDogUnit,
  hasHoundpackLance,
  isUnitEffectivelyCharacter
} from '../types/roster';
import { computeUnitEquippedData, computeModifiedStat } from '../utils/equippedStats';
import {
  RosterPlayState,
  UnitPlayState,
  getAttachedChildrenForBodyguard,
  getUnitPlayStatus,
  isUnitDestroyedInPlay,
  extractOncePerBattleTrackers
} from '../utils/playTracking';
import { useBackNavigation } from '../utils/backNavigation';
import { buildUnitGoogleImagesUrl, buildUnitImageSearchQuery } from '../utils/unitImageSearch';
import { KeywordTooltip } from './KeywordTooltip';
import { FormattedText } from './FormattedText';
import { PlayTrackerRow } from './PlayTrackerRow';
import { PlayMathHammerPanel, OpponentRosterEntry } from './PlayMathHammerPanel';
import {
  Stratagem,
  CORE_STRATAGEMS,
  getDetachmentStratagems,
  getEligibleStratagemIdsForUnit
} from '../data/stratagems';

interface DatasheetModalProps {
  unit: Datasheet | null;
  selectedUnit?: SelectedUnit | null;
  activeRoster?: ArmyRoster | null;
  opponentRosters?: OpponentRosterEntry[];
  allUnitsInRoster?: SelectedUnit[];
  availableEnhancements?: Enhancement[];
  selectedDetachments?: SelectedDetachment[];
  factionId?: string | null;
  factionName?: string | null;
  subFactionName?: string | null;
  isPlayMode?: boolean;
  playState?: RosterPlayState;
  onStepPlayRemaining?: (unit: SelectedUnit, delta: number) => void;
  onSetPlayRemaining?: (unit: SelectedUnit, nextValue: number) => void;
  onPatchUnitPlayState?: (unitId: string, patch: Partial<UnitPlayState>) => void;
  onQuickSwapToRoster?: (roster: ArmyRoster) => void;
  onUpdateUnit?: (updated: SelectedUnit) => void;
  onSetWarlord?: (instanceId: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

export const DatasheetModal: React.FC<DatasheetModalProps> = ({
  unit,
  selectedUnit,
  activeRoster = null,
  opponentRosters = [],
  allUnitsInRoster = [],
  availableEnhancements = [],
  selectedDetachments = [],
  factionId = null,
  factionName = null,
  subFactionName = null,
  isPlayMode = false,
  playState = {},
  onStepPlayRemaining,
  onSetPlayRemaining,
  onPatchUnitPlayState,
  onQuickSwapToRoster,
  onUpdateUnit,
  onSetWarlord,
  isOpen,
  onClose
}) => {
  const [inspectingOption, setInspectingOption] = useState<WargearOption | null>(null);
  const [previewSelectedOptions, setPreviewSelectedOptions] = useState<Record<string, string[]>>({});
  const [isWargearOpen, setIsWargearOpen] = useState(false);
  const [isEnhancementsOpen, setIsEnhancementsOpen] = useState(false);
  const [isAbilitiesOpen, setIsAbilitiesOpen] = useState(false);
  const [isStratagemsOpen, setIsStratagemsOpen] = useState(false);
  const [eligibleStratIds, setEligibleStratIds] = useState<Set<string>>(new Set());
  const [expandedStratId, setExpandedStratId] = useState<string | null>(null);

  const modalSessionKey = isOpen && isPlayMode && selectedUnit ? selectedUnit.instanceId : null;
  const [attachedSessionState, setAttachedSessionState] = useState<{
    key: string | null;
    preserveAttachedWhileOpen: boolean;
  }>({ key: null, preserveAttachedWhileOpen: false });

  const resolvedSessionBg =
    selectedUnit?.attachedToBodyguardId
      ? allUnitsInRoster.find((u) => u.instanceId === selectedUnit.attachedToBodyguardId)
      : selectedUnit;

  const isCurrentlyAttachedAlive = Boolean(
    modalSessionKey &&
      selectedUnit &&
      !isUnitDestroyedInPlay(selectedUnit, playState, allUnitsInRoster) &&
      (!selectedUnit.attachedToBodyguardId ||
        (resolvedSessionBg && !isUnitDestroyedInPlay(resolvedSessionBg, playState, allUnitsInRoster)))
  );

  if (attachedSessionState.key !== modalSessionKey) {
    setAttachedSessionState({
      key: modalSessionKey,
      preserveAttachedWhileOpen: isCurrentlyAttachedAlive
    });
  } else if (
    modalSessionKey &&
    !attachedSessionState.preserveAttachedWhileOpen &&
    isCurrentlyAttachedAlive
  ) {
    setAttachedSessionState({
      key: modalSessionKey,
      preserveAttachedWhileOpen: true
    });
  }

  const preserveAttachedWhileOpen =
    attachedSessionState.key === modalSessionKey
      ? attachedSessionState.preserveAttachedWhileOpen
      : isCurrentlyAttachedAlive;

  const attachedUnitMembers: SelectedUnit[] = (() => {
    if (!isPlayMode || !selectedUnit) return [];
    // When inspecting a destroyed unit directly from Destroyed Units, show that specific unit.
    // Keep attached members visible if the unit was destroyed while this modal was already open.
    if (isUnitDestroyedInPlay(selectedUnit, playState, allUnitsInRoster) && !preserveAttachedWhileOpen) {
      return [];
    }
    let bodyguard: SelectedUnit = selectedUnit;
    if (selectedUnit.attachedToBodyguardId) {
      const foundBg = allUnitsInRoster.find((u) => u.instanceId === selectedUnit.attachedToBodyguardId);
      // If the Bodyguard was already destroyed before opening, surviving attached units operate independently
      if (!foundBg || (isUnitDestroyedInPlay(foundBg, playState, allUnitsInRoster) && !preserveAttachedWhileOpen)) {
        return [];
      }
      bodyguard = foundBg;
    }
    const members: SelectedUnit[] = [];
    const seen = new Set<string>();
    const pushUnique = (u?: SelectedUnit) => {
      if (u && !seen.has(u.instanceId)) {
        seen.add(u.instanceId);
        members.push(u);
      }
    };
    pushUnique(bodyguard);
    if (bodyguard.attachedLeaderId) {
      pushUnique(allUnitsInRoster.find((u) => u.instanceId === bodyguard.attachedLeaderId));
    }
    if (bodyguard.attachedSupportId) {
      pushUnique(allUnitsInRoster.find((u) => u.instanceId === bodyguard.attachedSupportId));
    }
    if (bodyguard.attachedRetinueId) {
      pushUnique(allUnitsInRoster.find((u) => u.instanceId === bodyguard.attachedRetinueId));
    }
    for (const u of allUnitsInRoster) {
      if (u.attachedToBodyguardId === bodyguard.instanceId) {
        pushUnique(u);
      }
    }
    return members;
  })();

  const isShowingAttachedUnit = isPlayMode && attachedUnitMembers.length > 1;
  const attachedMemberNamesKey = attachedUnitMembers.map((m) => m.name).join('|');

  useBackNavigation(isOpen && Boolean(unit), onClose);
  useBackNavigation(isOpen && Boolean(unit) && Boolean(inspectingOption), () => setInspectingOption(null));

  useEffect(() => {
    setIsWargearOpen(false);
    setIsEnhancementsOpen(false);
    setIsAbilitiesOpen(false);
    setIsStratagemsOpen(false);
    setInspectingOption(null);
    setExpandedStratId(null);

    if (isOpen && unit?.name) {
      let active = true;
      const targetNames =
        isShowingAttachedUnit && attachedUnitMembers.length > 1
          ? Array.from(new Set(attachedUnitMembers.map((m) => m.name)))
          : [unit.name];
      Promise.all(targetNames.map((n) => getEligibleStratagemIdsForUnit(n))).then((sets) => {
        if (!active) return;
        const merged = new Set<string>();
        for (const s of sets) {
          for (const id of s) merged.add(id);
        }
        setEligibleStratIds(merged);
      });
      return () => {
        active = false;
      };
    } else {
      setEligibleStratIds(new Set());
    }
  }, [unit?.id, unit?.name, selectedUnit?.instanceId, isOpen, isShowingAttachedUnit, attachedMemberNamesKey]);

  const primaryPlayUnit =
    isOpen && unit
      ? (isShowingAttachedUnit ? attachedUnitMembers[0] : selectedUnit) || null
      : null;

  const primaryLivingChildren = useMemo(() => {
    if (!isPlayMode || !primaryPlayUnit) return [];
    return getAttachedChildrenForBodyguard(primaryPlayUnit, allUnitsInRoster).filter(
      (c) => !isUnitDestroyedInPlay(c.unit, playState, allUnitsInRoster)
    );
  }, [isPlayMode, primaryPlayUnit, allUnitsInRoster, playState]);

  const modalOncePerBattleItems = useMemo(() => {
    if (!isPlayMode || !primaryPlayUnit) return [];
    return extractOncePerBattleTrackers(primaryPlayUnit, primaryLivingChildren, allUnitsInRoster);
  }, [isPlayMode, primaryPlayUnit, primaryLivingChildren, allUnitsInRoster]);

  if (!isOpen || !unit) return null;

  const detachmentGroups = getDetachmentStratagems(selectedDetachments);
  const cannotBeTargetedByStratagems = unit.abilities?.some(
    (a) => a.name.trim().toLowerCase() === 'autonomous payload'
  );
  const eligibleStratagemGroups: {
    key: string;
    sourceLabel: string;
    isCore: boolean;
    stratagems: Stratagem[];
  }[] = cannotBeTargetedByStratagems
    ? []
    : [
        ...detachmentGroups
          .map((g, idx) => ({
            key: `det-${selectedDetachments[idx]?.id || idx}-${g.detachmentName}`,
            sourceLabel: g.detachmentName,
            isCore: false,
            stratagems: g.stratagems.filter((s) => eligibleStratIds.has(s.id))
          }))
          .filter((g) => g.stratagems.length > 0),
        ...(() => {
          const coreStrats = CORE_STRATAGEMS.filter((s) => eligibleStratIds.has(s.id));
          return coreStrats.length > 0
            ? [
                {
                  key: 'core',
                  sourceLabel: 'Core Stratagems',
                  isCore: true,
                  stratagems: coreStrats
                }
              ]
            : [];
        })()
      ];
  const eligibleStratagemsCount = eligibleStratagemGroups.reduce(
    (sum, g) => sum + g.stratagems.length,
    0
  );

  const currentModelsCount = Math.max(unit.minModels || 1, selectedUnit?.modelsCount || unit.minModels || 1);
  const perModelCount = getUnitPerModelCount(
    unit,
    currentModelsCount,
    selectedUnit?.selectedOptions,
    previewSelectedOptions
  );
  const wargearPts = getUnitWargearPts(selectedUnit, previewSelectedOptions, unit, currentModelsCount);
  const currentCost = selectedUnit
    ? getUnitTotalPts(selectedUnit, allUnitsInRoster)
    : unit.baseCost + wargearPts;

  const wargearGroups = unit.wargearGroups || [];

  const destroyedUnitIds = isPlayMode
    ? new Set(
        allUnitsInRoster
          .filter((u) => isUnitDestroyedInPlay(u, playState, allUnitsInRoster))
          .map((u) => u.instanceId)
      )
    : undefined;

  const primaryEquippedData = computeUnitEquippedData(
    unit,
    selectedUnit,
    previewSelectedOptions,
    allUnitsInRoster,
    destroyedUnitIds
  );
  const {
    getGroupSelectedIds,
    inheritedLeaderEnhancements,
    inheritedUnitAbilities
  } = primaryEquippedData;

  const unitContext = { factionId, factionName, detachments: selectedDetachments };
  const attachedPrimaryMember = isShowingAttachedUnit ? attachedUnitMembers[0] : selectedUnit || null;
  const displayUnitName = isShowingAttachedUnit && attachedPrimaryMember ? attachedPrimaryMember.name : unit.name;
  const displayPrimaryCategory =
    isShowingAttachedUnit && attachedPrimaryMember
      ? getUnitRole(attachedPrimaryMember, unitContext)
      : getUnitRole(selectedUnit || unit, unitContext);
  const displayCurrentCost = isShowingAttachedUnit
    ? attachedUnitMembers.reduce((sum, m) => sum + getUnitTotalPts(m, allUnitsInRoster), 0)
    : currentCost;
  const displayCurrentModelsCount = isShowingAttachedUnit
    ? attachedUnitMembers.reduce((sum, m) => sum + Math.max(m.datasheet.minModels || 1, m.modelsCount || 1), 0)
    : currentModelsCount;

  const getAttachedMemberRole = (m: SelectedUnit, idx: number): 'Bodyguard' | 'Leader' | 'Support' | 'Retinue' => {
    if (idx === 0) return 'Bodyguard';
    if (isRetinueUnit(m)) return 'Retinue';
    if (m.isSupport && !m.isLeader) return 'Support';
    return 'Leader';
  };

  const getMemberRoleBadgeClass = (role: 'Bodyguard' | 'Leader' | 'Support' | 'Retinue'): string => {
    if (role === 'Leader') return 'bg-indigo-950/70 text-indigo-300 border-indigo-600/50';
    if (role === 'Support') return 'bg-emerald-950/70 text-emerald-300 border-emerald-600/50';
    if (role === 'Retinue') return 'bg-teal-950/70 text-teal-300 border-teal-600/50';
    return 'bg-sky-950/70 text-sky-300 border-sky-700/50';
  };

  type DisplayMemberBundle = {
    key: string;
    name: string;
    role: 'Bodyguard' | 'Leader' | 'Support' | 'Retinue';
    modelsCount: number;
    cost: number;
    datasheet: Datasheet;
    selectedUnit?: SelectedUnit | null;
    equipped: ReturnType<typeof computeUnitEquippedData>;
  };

  const displayMembers: DisplayMemberBundle[] = isShowingAttachedUnit
    ? attachedUnitMembers.map((m, idx) => ({
        key: m.instanceId,
        name: m.name,
        role: getAttachedMemberRole(m, idx),
        modelsCount: Math.max(m.datasheet.minModels || 1, m.modelsCount || 1),
        cost: getUnitTotalPts(m, allUnitsInRoster),
        datasheet: m.datasheet,
        selectedUnit: m,
        equipped:
          selectedUnit && m.instanceId === selectedUnit.instanceId
            ? primaryEquippedData
            : computeUnitEquippedData(m.datasheet, m, {}, allUnitsInRoster, destroyedUnitIds)
      }))
    : [
        {
          key: selectedUnit?.instanceId || unit.id,
          name: unit.name,
          role: 'Bodyguard',
          modelsCount: currentModelsCount,
          cost: currentCost,
          datasheet: unit,
          selectedUnit,
          equipped: primaryEquippedData
        }
      ];

  const minSquadModels = unit.minModels || 1;
  const maxSquadModels = unit.maxModels || minSquadModels;

  const handleStepSquadModels = (delta: number) => {
    if (!selectedUnit || !onUpdateUnit) return;
    const baseCurrent = Math.max(minSquadModels, selectedUnit.modelsCount);
    const nextCount = Math.min(Math.max(baseCurrent + delta, minSquadModels), maxSquadModels);
    if (nextCount === selectedUnit.modelsCount) return;

    const newBaseCost = getUnitBaseCostForModelCount(unit, nextCount);

    // Adjust special options and squad loadout totals for the new model count
    const updatedSelectedOptions = adjustSelectedOptionsForModelCount(
      unit,
      selectedUnit.selectedOptions,
      baseCurrent,
      nextCount
    );

    onUpdateUnit({
      ...selectedUnit,
      modelsCount: nextCount,
      cost: newBaseCost,
      selectedOptions: updatedSelectedOptions
    });
  };

  const getUnitMaxSelectedCount = (unitMaxKey: string, excludeGroupId?: string): number => {
    return wargearGroups.reduce((sum, wg) => {
      if (excludeGroupId && wg.id === excludeGroupId) return sum;
      const wgSelIds = getGroupSelectedIds(wg.id, wg.defaultOptionIds);
      return (
        sum +
        wg.options
          .filter((o) => o.unitMax?.key === unitMaxKey)
          .reduce((s, o) => s + wgSelIds.filter((id) => id === o.id).length, 0)
      );
    }, 0);
  };

  const handleStepOptionCount = (
    groupId: string,
    optionId: string,
    delta: number,
    effectiveMax: number,
    defaultIds: string[],
    effectiveGroupMax = 0,
    swappableDefaultId: string | null = null
  ) => {
    const currentSelected = getGroupSelectedIds(groupId, defaultIds);
    const curCount = currentSelected.filter((id) => id === optionId).length;
    const nextCount = Math.max(0, Math.min(curCount + delta, effectiveMax));
    if (nextCount === curCount) return;

    if (delta > 0) {
      const targetGroup = wargearGroups.find((g) => g.id === groupId);
      const targetOpt = targetGroup?.options.find((o) => o.id === optionId);
      if (targetOpt?.unitMax && getUnitMaxSelectedCount(targetOpt.unitMax.key) >= targetOpt.unitMax.max) {
        return;
      }
    }

    let nextSelected: string[];
    if (delta > 0) {
      nextSelected = [...currentSelected];
      if (
        effectiveGroupMax > 0 &&
        nextSelected.length >= effectiveGroupMax &&
        swappableDefaultId &&
        optionId !== swappableDefaultId
      ) {
        const swapIdx = nextSelected.indexOf(swappableDefaultId);
        if (swapIdx >= 0) {
          nextSelected.splice(swapIdx, 1);
        }
      }
      nextSelected.push(optionId);
    } else {
      const idx = currentSelected.indexOf(optionId);
      if (idx >= 0) {
        nextSelected = [...currentSelected];
        nextSelected.splice(idx, 1);
      } else {
        nextSelected = currentSelected;
      }
    }

    if (selectedUnit && onUpdateUnit) {
      const healedModelsCount = Math.max(minSquadModels, selectedUnit.modelsCount);
      const newBaseCost =
        healedModelsCount !== selectedUnit.modelsCount
          ? getUnitBaseCostForModelCount(unit, healedModelsCount)
          : selectedUnit.cost;

      onUpdateUnit({
        ...selectedUnit,
        modelsCount: healedModelsCount,
        cost: newBaseCost,
        selectedOptions: {
          ...(selectedUnit.selectedOptions || {}),
          [groupId]: nextSelected
        }
      });
    } else {
      setPreviewSelectedOptions((prev) => ({
        ...prev,
        [groupId]: nextSelected
      }));
    }
  };

  const handleToggleOption = (
    groupId: string,
    optionId: string,
    isExclusive: boolean,
    max: number,
    min: number,
    defaultIds: string[]
  ) => {
    const currentSelected = getGroupSelectedIds(groupId, defaultIds);
    const targetGroup = wargearGroups.find((g) => g.id === groupId);
    const targetOpt = targetGroup?.options.find((o) => o.id === optionId);
    let nextSelected: string[];

    if (isExclusive) {
      if (currentSelected.includes(optionId) && min === 0) {
        nextSelected = [];
      } else {
        if (
          targetOpt?.unitMax &&
          !currentSelected.includes(optionId) &&
          getUnitMaxSelectedCount(targetOpt.unitMax.key, groupId) >= targetOpt.unitMax.max
        ) {
          return;
        }
        nextSelected = [optionId];
      }
    } else {
      const isCurrentlySelected = currentSelected.includes(optionId);
      if (isCurrentlySelected) {
        if (currentSelected.length <= min) {
          return;
        }
        nextSelected = currentSelected.filter((id) => id !== optionId);
      } else {
        if (targetOpt?.unitMax && getUnitMaxSelectedCount(targetOpt.unitMax.key) >= targetOpt.unitMax.max) {
          return;
        }
        if (max > 0 && currentSelected.length >= max) {
          nextSelected = [...currentSelected.slice(1), optionId];
        } else {
          nextSelected = [...currentSelected, optionId];
        }
      }
    }

    if (selectedUnit && onUpdateUnit) {
      onUpdateUnit({
        ...selectedUnit,
        selectedOptions: {
          ...(selectedUnit.selectedOptions || {}),
          [groupId]: nextSelected
        }
      });
    } else {
      setPreviewSelectedOptions((prev) => ({
        ...prev,
        [groupId]: nextSelected
      }));
    }
  };

  const handleToggleEnhancement = (enh: Enhancement) => {
    if (!selectedUnit || !onUpdateUnit) return;
    const isCurrentlySelected = selectedUnit.enhancement?.id === enh.id;
    if (isCurrentlySelected && enh.isMandatory) return;
    const nextUnit: SelectedUnit = isCurrentlySelected
      ? (() => {
          const { enhancement: _removed, ...rest } = selectedUnit;
          return { ...rest, enhancement: undefined };
        })()
      : { ...selectedUnit, enhancement: enh };

    // If losing/switching an enhancement revokes eligibility for the currently attached bodyguard, detach cleanly
    if (nextUnit.attachedToBodyguardId) {
      const currentBg = allUnitsInRoster.find((u) => u.instanceId === nextUnit.attachedToBodyguardId);
      if (currentBg && !canUnitLeadBodyguard(nextUnit, currentBg)) {
        nextUnit.attachedToBodyguardId = undefined;
      }
    }

    onUpdateUnit(nextUnit);
  };

  const handleInspectEnhancement = (enh: Enhancement) => {
    const profiles =
      enh.profiles && enh.profiles.length > 0
        ? enh.profiles
        : enh.description
        ? [{ name: enh.name, type: 'ability' as const, description: enh.description }]
        : [];
    setInspectingOption({
      id: enh.id,
      name: `${enh.name} (+${enh.pts} pts)`,
      maxCount: 1,
      pts: enh.pts,
      profiles,
      statModifiers: enh.statModifiers
    });
  };

  const isAttachedToAnotherSlotOrUnit = (
    candidate: SelectedUnit,
    bodyguard: SelectedUnit,
    currentSlotUnitId?: string
  ) => {
    if (currentSlotUnitId === candidate.instanceId) return false;
    if (candidate.attachedToBodyguardId) {
      if (candidate.attachedToBodyguardId !== bodyguard.instanceId) {
        if (allUnitsInRoster.some((bg) => bg.instanceId === candidate.attachedToBodyguardId)) {
          return true;
        }
      } else {
        // Already attached to this bodyguard in a different slot
        return true;
      }
    }
    return allUnitsInRoster.some(
      (bg) =>
        bg.instanceId !== bodyguard.instanceId &&
        (bg.attachedLeaderId === candidate.instanceId ||
          bg.attachedSupportId === candidate.instanceId ||
          bg.attachedRetinueId === candidate.instanceId)
    );
  };

  // Eligible leaders in roster that can attach to this bodyguard (including enhancement-unlocked keywords)
  const eligibleLeaders = allUnitsInRoster.filter(
    (u) =>
      u.isLeader &&
      Boolean(selectedUnit) &&
      canUnitLeadBodyguard(u, selectedUnit!) &&
      !isAttachedToAnotherSlotOrUnit(u, selectedUnit!, selectedUnit!.attachedLeaderId)
  );

  // Eligible supports in roster that can attach to this bodyguard (including enhancement-unlocked keywords)
  const eligibleSupports = allUnitsInRoster.filter(
    (u) =>
      u.isSupport &&
      Boolean(selectedUnit) &&
      canUnitLeadBodyguard(u, selectedUnit!) &&
      !isAttachedToAnotherSlotOrUnit(u, selectedUnit!, selectedUnit!.attachedSupportId)
  );

  const effectiveAddedCategories = (() => {
    const merged: { kw: string; source: string }[] = [];
    const seen = new Set<string>();
    for (const dm of displayMembers) {
      for (const ak of getEffectiveUnitAddedKeywords(dm.selectedUnit || dm.datasheet, undefined, unitContext)) {
        const key = ak.kw.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(ak);
        }
      }
    }
    return merged;
  })();

  const mergedBaseCategories = (() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const dm of displayMembers) {
      for (const cat of dm.datasheet.categories) {
        const key = cat.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(cat);
        }
      }
    }
    return merged;
  })();

  const mergedAbilities = (() => {
    const list: {
      name: string;
      description: string;
      sourceInfo?: { label: string; type: 'wargear' | 'enhancement' | 'ability' };
      ownerName: string;
      ownerRole: 'Bodyguard' | 'Leader' | 'Support' | 'Retinue';
    }[] = [];
    const seenCoreBySignature = new Set<string>();

    for (const dm of displayMembers) {
      for (const ab of dm.equipped.equippedAbilities) {
        const sourceInfo = dm.equipped.abilitySourceMap[ab.name];
        if (
          isShowingAttachedUnit &&
          sourceInfo &&
          (sourceInfo.type === 'ability' || /^(?:Leader|Support|Bodyguard|Retinue)\s+\(/.test(sourceInfo.label))
        ) {
          continue;
        }
        const normSig = `${ab.name.toLowerCase()}::${(ab.description || '').replace(/\s+/g, ' ').trim().toLowerCase()}`;
        // Deduplicate identical shared rules (like Reanimation Protocols / Oath of Moment) across members
        if (!sourceInfo && seenCoreBySignature.has(normSig)) {
          continue;
        }
        seenCoreBySignature.add(normSig);
        list.push({
          name: ab.name,
          description: ab.description,
          sourceInfo,
          ownerName: dm.name,
          ownerRole: dm.role
        });
      }
      if (
        dm.selectedUnit?.isHoundpackCharacter &&
        isWarDogUnit(dm.datasheet) &&
        hasHoundpackLance(selectedDetachments) &&
        !dm.equipped.equippedAbilities.some((a) => a.name.trim().toLowerCase() === 'strategic commander')
      ) {
        list.push({
          name: 'Strategic Commander',
          description:
            'Through experience, instinct or artifice, some leaders are capable of orchestrating exceptional strategic conquests.\n\nAt the start of the battle round, if a model with this ability is your WARLORD, gain 1CP.',
          sourceInfo: { label: 'Detachment: Houndpack Lance', type: 'ability' },
          ownerName: dm.name,
          ownerRole: dm.role
        });
      }
    }
    return list;
  })();

  const effectiveCanLeadInfo = getEffectiveCanLead(selectedUnit || unit);

  // Eligible enhancements for this unit based on active detachments & unit restrictions
  const eligibleEnhancements = getEligibleEnhancementsForUnit(
    selectedUnit || unit,
    availableEnhancements,
    selectedDetachments
  ).filter((enh) => {
    if (selectedUnit?.enhancement?.id === enh.id) return true;
    const maxAllowed = enh.maxPerRoster || (enh.isUpgrade ? 3 : 1);
    const otherEquippedCount = allUnitsInRoster.filter(
      (u) => (!selectedUnit || u.instanceId !== selectedUnit.instanceId) && u.enhancement?.name === enh.name
    ).length;
    return otherEquippedCount < maxAllowed;
  });

  const unitIsRetinue = isRetinueUnit(selectedUnit || unit);
  const unitHasCryptek = Boolean(selectedUnit && hasAttachedCryptek(selectedUnit, allUnitsInRoster));

  // Retinue units (e.g. Cryptothralls, Canoptek Tomb Crawlers) eligible to join this Cryptek-led Bodyguard
  const eligibleRetinues =
    selectedUnit && unitHasCryptek
      ? allUnitsInRoster.filter(
          (u) =>
            isRetinueUnit(u) &&
            u.instanceId !== selectedUnit.instanceId &&
            (!u.attachedToBodyguardId || u.attachedToBodyguardId === selectedUnit.instanceId)
        )
      : [];

  // Cryptek-led Bodyguard units in roster that a Retinue unit can join
  const eligibleRetinueBodyguards =
    selectedUnit && unitIsRetinue
      ? allUnitsInRoster.filter(
          (bg) =>
            canRetinueAttachToBodyguard(selectedUnit, bg, allUnitsInRoster) &&
            (!bg.attachedRetinueId || bg.attachedRetinueId === selectedUnit.instanceId)
        )
      : [];

  const canUnitHaveRetinue = Boolean(
    !unitIsRetinue && !unit.isLeader && !unit.isSupport && (unitHasCryptek || selectedUnit?.attachedRetinueId)
  );
  const canUnitBeLed = Boolean(unit.canBeLed || eligibleLeaders.length > 0 || selectedUnit?.attachedLeaderId);
  const canUnitHaveSupport = Boolean(unit.canHaveSupport || eligibleSupports.length > 0 || selectedUnit?.attachedSupportId);
  const hasSquadSizeChoices = Boolean((unit.maxModels || 1) > (unit.minModels || 1) || (unit.costTiers && unit.costTiers.length > 1));
  const hasEnhancementChoices = Boolean(
    selectedUnit &&
      onUpdateUnit &&
      (eligibleEnhancements.length > 0 || Boolean(selectedUnit.enhancement)) &&
      (!selectedUnit.isEpicHero || eligibleEnhancements.some((e) => e.isUpgrade) || Boolean(selectedUnit.enhancement?.isUpgrade))
  );
  const isHoundpackWarDogEligible = Boolean(
    selectedUnit && isWarDogUnit(selectedUnit) && hasHoundpackLance(selectedDetachments)
  );
  const houndpackDesignatedCount = allUnitsInRoster.filter(
    (u) => isWarDogUnit(u) && u.isHoundpackCharacter
  ).length;
  const isEffectiveChar = Boolean(
    selectedUnit && isUnitEffectivelyCharacter(selectedUnit, selectedDetachments)
  );

  const hasAnyLoadoutConfig = Boolean(
    selectedUnit &&
      onUpdateUnit &&
      (isEffectiveChar ||
        isHoundpackWarDogEligible ||
        hasEnhancementChoices ||
        unitIsRetinue ||
        hasSquadSizeChoices ||
        (!selectedUnit.isLeader && !selectedUnit.isSupport && (canUnitBeLed || canUnitHaveSupport || canUnitHaveRetinue)) ||
        selectedUnit.attachedToBodyguardId)
  );

  const primaryPlayEntry = primaryPlayUnit ? playState[primaryPlayUnit.instanceId] : undefined;
  const primaryBattleShocked = Boolean(primaryPlayEntry?.battleShocked);
  const primaryUsedOnceIds = primaryPlayEntry?.oncePerBattleUsed || [];

  // Format keyword pills inside text or lists (with optional added keywords from modifiers)
  const renderKeywordsWithTooltips = (keywordsStr: string, addedKeywords: { kw: string; source: string }[] = []) => {
    const baseParts = keywordsStr ? keywordsStr.split(/,\s*/).filter(Boolean) : [];
    const baseSet = new Set(baseParts.map((k) => k.toLowerCase()));
    const seenExtra = new Map<string, { kw: string; sources: string[] }>();
    for (const a of addedKeywords) {
      if (!a.kw) continue;
      const key = a.kw.toLowerCase();
      if (baseSet.has(key)) continue;
      if (key.includes(':') && baseSet.has(key.split(':')[0].trim())) continue;
      const existing = seenExtra.get(key);
      if (existing) {
        if (!existing.sources.includes(a.source)) existing.sources.push(a.source);
      } else {
        seenExtra.set(key, { kw: a.kw, sources: [a.source] });
      }
    }
    const extraParts = Array.from(seenExtra.values()).map((e) => ({
      kw: e.kw,
      source: e.sources.join(', ')
    }));

    if (baseParts.length === 0 && extraParts.length === 0) return null;

    return (
      <div className="flex flex-wrap gap-1 mt-1">
        {baseParts.map((kw, i) => (
          <span
            key={`base-${i}`}
            className="inline-flex items-center text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-750 text-sky-300 hover:text-sky-200 border border-sky-700/40 transition-colors leading-tight"
          >
            <KeywordTooltip keyword={kw}>{kw}</KeywordTooltip>
          </span>
        ))}
        {extraParts.map((item, i) => (
          <span
            key={`added-${i}`}
            title={`Added by ${item.source}`}
            className="inline-flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-950/40 text-amber-300 border border-amber-500/50 transition-colors leading-tight"
          >
            <KeywordTooltip keyword={item.kw}>{item.kw}</KeywordTooltip>
            <span className="text-[9px] font-mono text-amber-400/90">★</span>
          </span>
        ))}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-700 w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header Banner */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 bg-slate-900/95">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700">
                {displayPrimaryCategory}
              </span>
              {isShowingAttachedUnit && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-amber-950/60 text-amber-300 border border-amber-500/45">
                  Attached Unit ({displayMembers.length})
                </span>
              )}
              {displayMembers.some((dm) => isLegendsUnit(dm.datasheet)) && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-purple-950/80 text-purple-300 border border-purple-600/50 font-mono">
                  LEGENDS
                </span>
              )}
              {displayMembers.some((dm) => isSpecialUnit(dm.datasheet)) && (
                <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-500/50 font-mono">
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                  <span>SPECIAL</span>
                </span>
              )}
              {!isShowingAttachedUnit && unit.stats.Base && (
                <span className="text-xs font-mono text-slate-400 font-semibold">
                  Base: {unit.stats.Base}
                </span>
              )}
            </div>
            <h2 className="font-warhammer text-lg sm:text-xl font-bold text-slate-100 mt-1">
              {displayUnitName}
            </h2>
            {isShowingAttachedUnit && (
              <p className="text-xs text-sky-300/90 font-medium mt-0.5">
                + {displayMembers.slice(1).map((m) => m.name).join(' + ')}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="text-right whitespace-nowrap">
              <div className="font-mono text-sky-400 font-bold text-base sm:text-lg">
                {displayCurrentCost} pts
              </div>
              <div className="text-xs text-slate-400 font-medium">
                {displayCurrentModelsCount} {displayCurrentModelsCount === 1 ? 'Model' : 'Models'}
              </div>
            </div>

            {!isPlayMode && (
              <a
                href={buildUnitGoogleImagesUrl(unit, factionName, subFactionName)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-theme-icon min-w-[38px] min-h-[38px] rounded-xl"
                title={`Search Google Images for "${buildUnitImageSearchQuery(unit, factionName, subFactionName)}"`}
                aria-label={`Search Google Images for ${displayUnitName}`}
              >
                <Camera className="w-4 h-4 stroke-[2]" />
              </a>
            )}

            <button
              onClick={onClose}
              className="btn-theme-icon min-w-[38px] min-h-[38px] rounded-xl"
              aria-label="Close datasheet"
            >
              <X className="w-4 h-4 stroke-[2]" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Content */}
        <div className="p-3.5 sm:p-6 overflow-y-auto space-y-5 text-xs sm:text-sm flex-1">
          
          {/* Unit Makeup & Attachment Status Header */}
          <div className="p-3 sm:p-3.5 rounded-xl bg-slate-850 border border-slate-750 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm">
            {isShowingAttachedUnit ? (
              <div className="w-full space-y-2">
                <div className="flex items-center gap-2 text-slate-300 font-medium">
                  <Users className="w-4 h-4 text-sky-400 flex-shrink-0" />
                  <span>Attached Unit Composition:</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {displayMembers.map((dm) => {
                    const isMemberDestroyed = Boolean(
                      isPlayMode &&
                        dm.selectedUnit &&
                        isUnitDestroyedInPlay(dm.selectedUnit, playState, allUnitsInRoster)
                    );
                    return (
                      <div
                        key={dm.key}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border flex-wrap ${
                          isMemberDestroyed
                            ? 'bg-red-950/25 border-red-800/50 opacity-80'
                            : 'bg-slate-900/75 border-slate-700/80'
                        }`}
                      >
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${getMemberRoleBadgeClass(dm.role)}`}
                        >
                          {dm.role}
                        </span>
                        <span
                          className={`font-bold ${
                            isMemberDestroyed
                              ? 'text-red-200 line-through decoration-red-400/70'
                              : 'text-slate-100'
                          }`}
                        >
                          {dm.modelsCount}x {dm.name}
                        </span>
                        <span className="font-mono text-[11px] text-sky-400">
                          ({dm.cost} pts)
                        </span>
                        {isMemberDestroyed && (
                          <span className="text-[10px] font-mono font-extrabold uppercase px-1.5 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-700/60">
                            Destroyed
                          </span>
                        )}
                        {dm.selectedUnit?.isWarlord && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded font-bold flex items-center gap-1 bg-indigo-950/80 text-indigo-300 border border-indigo-700/50">
                            <Star className="w-3 h-3 fill-indigo-400 text-indigo-400" />
                            <span>Warlord</span>
                          </span>
                        )}
                        {dm.selectedUnit?.enhancement && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-amber-950/60 text-amber-300 border border-amber-600/50">
                            {dm.selectedUnit.enhancement.name}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-400 flex-shrink-0" />
                  <span className="text-slate-300 font-medium">Squad:</span>
                  <span className="font-bold text-slate-100">
                    {currentModelsCount}x {unit.stats.name || unit.name}
                  </span>
                </div>

                {selectedUnit && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {selectedUnit.isWarlord && (
                      <span className="text-xs px-2.5 py-1 rounded-md font-bold flex items-center gap-1 bg-indigo-950/80 text-indigo-300 border border-indigo-700/50">
                        <Star className="w-3.5 h-3.5 fill-indigo-400 text-indigo-400" />
                        <span>Warlord</span>
                      </span>
                    )}
                    {selectedUnit.enhancement && (
                      <span className="text-xs px-2.5 py-1 rounded-md font-semibold bg-amber-950/60 text-amber-300 border border-amber-600/50">
                        Enhancement: {selectedUnit.enhancement.name} (+{selectedUnit.enhancement.pts} pts)
                      </span>
                    )}
                    {inheritedLeaderEnhancements.map(({ enhancement: lEnh, leaderName }, idx) => (
                      <span
                        key={`${lEnh.id}-${idx}`}
                        className="text-xs px-2.5 py-1 rounded-md font-semibold bg-amber-950/50 text-amber-300 border border-amber-500/45"
                      >
                        Leader Enhancement: {lEnh.name} (via {leaderName})
                      </span>
                    ))}
                    {inheritedUnitAbilities.map(({ ability: uAb, ownerName, roleLabel }, idx) => (
                      <span
                        key={`${uAb.name}-${ownerName}-${idx}`}
                        className="text-xs px-2.5 py-1 rounded-md font-semibold bg-sky-950/50 text-sky-300 border border-sky-500/45"
                      >
                        {roleLabel} Ability: {uAb.name} (via {ownerName})
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Play Mode Unit Tracking (Models Remaining / Wounds Remaining) */}
          {isPlayMode && selectedUnit && onStepPlayRemaining && (
            <div className="p-3 sm:p-3.5 rounded-xl bg-slate-850 border border-slate-700 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-warhammer text-xs font-bold uppercase tracking-wider text-sky-300">
                  Battlefield Tracking
                </span>
                {isShowingAttachedUnit && (
                  <span className="text-[11px] text-slate-400">
                    Track squad models &amp; attached characters separately
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {displayMembers.map((dm) => {
                  if (!dm.selectedUnit) return null;
                  const memberStatus = getUnitPlayStatus(dm.selectedUnit, playState, allUnitsInRoster);
                  return (
                    <PlayTrackerRow
                      key={dm.key}
                      roleBadge={isShowingAttachedUnit ? dm.role : undefined}
                      label={
                        isShowingAttachedUnit
                          ? dm.name
                          : memberStatus.isSingleModel
                          ? 'Wounds Remaining'
                          : 'Models Remaining'
                      }
                      status={memberStatus}
                      onStep={(delta) => onStepPlayRemaining(dm.selectedUnit!, delta)}
                      onMarkDestroyed={() =>
                        onSetPlayRemaining
                          ? onSetPlayRemaining(dm.selectedUnit!, 0)
                          : onStepPlayRemaining(dm.selectedUnit!, -memberStatus.current)
                      }
                    />
                  );
                })}
              </div>
              {isShowingAttachedUnit &&
                displayMembers[0]?.selectedUnit &&
                isUnitDestroyedInPlay(displayMembers[0].selectedUnit, playState, allUnitsInRoster) &&
                displayMembers.slice(1).some(
                  (dm) => dm.selectedUnit && !isUnitDestroyedInPlay(dm.selectedUnit, playState, allUnitsInRoster)
                ) && (
                  <p className="text-[11px] text-amber-300/90 font-medium">
                    Bodyguard destroyed — surviving attached unit(s) now operate independently.
                  </p>
                )}

              {/* Battle-shock & Once-Per-Battle / [ONE SHOT] Trackers inside Modal */}
              {primaryPlayUnit && onPatchUnitPlayState && (
                <div className="pt-2 border-t border-slate-700/70 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onPatchUnitPlayState(primaryPlayUnit.instanceId, {
                          battleShocked: !primaryBattleShocked
                        })
                      }
                      className={`min-h-[30px] px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                        primaryBattleShocked
                          ? 'bg-fuchsia-500/25 border-fuchsia-400/70 text-fuchsia-200 hover:bg-fuchsia-500/35'
                          : 'bg-slate-800 border-slate-600 text-slate-300 hover:border-fuchsia-400/60 hover:text-white'
                      }`}
                    >
                      <AlertTriangle className={`w-3.5 h-3.5 ${primaryBattleShocked ? 'text-fuchsia-300' : 'text-slate-400'}`} />
                      <span>{primaryBattleShocked ? 'Battle-shocked (OC 0) — Tap to Clear' : 'Mark Battle-shocked'}</span>
                    </button>
                  </div>

                  {modalOncePerBattleItems.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                        Once-Per-Battle &amp; One-Shot Trackers
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {modalOncePerBattleItems.map((item) => {
                          const used = primaryUsedOnceIds.includes(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                const next = used
                                  ? primaryUsedOnceIds.filter((id) => id !== item.id)
                                  : [...primaryUsedOnceIds, item.id];
                                onPatchUnitPlayState(primaryPlayUnit.instanceId, {
                                  oncePerBattleUsed: next
                                });
                              }}
                              className={`min-h-[28px] px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                                used
                                  ? 'bg-slate-900/70 border-slate-700 text-slate-500 line-through'
                                  : item.kind === 'one-shot'
                                  ? 'bg-orange-500/20 border-orange-500/60 text-orange-200 hover:bg-orange-500/30'
                                  : item.kind === 'enhancement'
                                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 hover:bg-amber-500/30'
                                  : 'bg-sky-500/20 border-sky-500/60 text-sky-200 hover:bg-sky-500/30'
                              }`}
                            >
                              {item.kind === 'one-shot' ? (
                                <Crosshair className="w-3 h-3 shrink-0" />
                              ) : (
                                <Zap className="w-3 h-3 shrink-0" />
                              )}
                              <span>{item.label}</span>
                              {item.ownerName && (
                                <span className="text-[10px] opacity-75">({item.ownerName})</span>
                              )}
                              <span className="font-mono text-[10px] opacity-80">
                                {used ? 'USED' : item.kind === 'one-shot' ? '1-SHOT' : '1×'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Play Mode MathHammer Panel (Targets Opponent Roster(s) in Singles & Doubles, or Generic Presets) */}
          {isPlayMode && primaryPlayUnit && activeRoster && (
            <PlayMathHammerPanel
              selectedUnit={primaryPlayUnit}
              activeRoster={activeRoster}
              activePlayState={playState}
              opponentRosters={opponentRosters}
              onQuickSwapToRoster={(targetRoster) => {
                onClose();
                onQuickSwapToRoster?.(targetRoster);
              }}
            />
          )}

          {/* Loadout & Squad Configuration (when selected in roster and not in Play Mode) */}
          {!isPlayMode && selectedUnit && onUpdateUnit && hasAnyLoadoutConfig && (
            <div className="p-3.5 sm:p-4 rounded-xl bg-slate-850 border border-slate-700 space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-400" />
                  <span>Unit Loadout & Configuration</span>
                </span>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Chaos Knights Houndpack Lance: Designate up to 3 War Dogs as CHARACTER */}
                  {isHoundpackWarDogEligible && (
                    <button
                      type="button"
                      disabled={!selectedUnit.isHoundpackCharacter && houndpackDesignatedCount >= 3}
                      onClick={() => {
                        const nextVal = !selectedUnit.isHoundpackCharacter;
                        onUpdateUnit({
                          ...selectedUnit,
                          isHoundpackCharacter: nextVal,
                          ...(nextVal
                            ? {}
                            : {
                                isWarlord: false,
                                enhancement: selectedUnit.enhancement?.isUpgrade ? selectedUnit.enhancement : undefined
                              })
                        });
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-bold transition-all border ${
                        selectedUnit.isHoundpackCharacter
                          ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 hover:bg-amber-500/30'
                          : houndpackDesignatedCount >= 3
                          ? 'bg-slate-800/50 border-slate-700 text-slate-500 cursor-not-allowed'
                          : 'bg-slate-800 border-slate-600 text-slate-200 hover:border-amber-400/60 hover:text-amber-200'
                      }`}
                      title="Houndpack Lance: Select up to 3 War Dog units to gain the CHARACTER keyword and Strategic Commander ability."
                    >
                      <Crown className={`w-3.5 h-3.5 ${selectedUnit.isHoundpackCharacter ? 'text-amber-300' : ''}`} />
                      <span>
                        {selectedUnit.isHoundpackCharacter
                          ? `Houndpack Character (${houndpackDesignatedCount}/3)`
                          : `Make Character (${houndpackDesignatedCount}/3)`}
                      </span>
                    </button>
                  )}

                  {/* Character Warlord Button */}
                  {isEffectiveChar && onSetWarlord && (
                    <button
                      type="button"
                      onClick={() => onSetWarlord(selectedUnit.instanceId)}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-bold transition-all shadow-md active:translate-y-[1px] active:shadow-sm ${
                        selectedUnit.isWarlord
                          ? 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-indigo-950/60 border border-indigo-400/60 border-t-indigo-300/60'
                          : 'bg-gradient-to-b from-slate-750 to-slate-800 hover:from-slate-700 hover:to-slate-750 text-slate-200 hover:text-white border border-slate-650/80 border-t-slate-500/50 shadow-slate-950/40'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${selectedUnit.isWarlord ? 'fill-white' : ''}`} />
                      <span>{selectedUnit.isWarlord ? 'Supreme Commander (Warlord)' : 'Appoint as Warlord'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Squad Size Selector & Stepper */}
              {hasSquadSizeChoices && (
                <div className="space-y-2.5 p-3 rounded-xl bg-slate-800/60 border border-slate-700/80">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-warhammer text-xs sm:text-sm font-bold text-slate-200">
                        Squad Models & Composition
                      </span>
                      <span className="text-[11px] text-slate-400 block">
                        Total: {currentModelsCount} models • Base Cost: <span className="text-sky-400 font-mono font-bold">{selectedUnit.cost} pts</span>
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      Min: {unit.minModels || 1} • Max: {unit.maxModels || 1}
                    </span>
                  </div>

                  {/* Standard / Normal Models Stepper */}
                  <div className="flex items-center justify-between gap-3 p-2 rounded-lg bg-slate-850 border border-slate-750">
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-bold text-slate-200 block truncate">
                        Squad Models
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Total models in unit
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 p-0.5 shadow-sm">
                      <button
                        type="button"
                        disabled={currentModelsCount <= minSquadModels}
                        onClick={() => handleStepSquadModels(-1)}
                        className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-750 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        title={`Decrease squad models (Min: ${minSquadModels})`}
                        aria-label="Decrease squad models"
                      >
                        <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>

                      <span className="text-xs font-mono font-bold text-slate-200 px-2 min-w-[24px] text-center">
                        {currentModelsCount}
                      </span>

                      <button
                        type="button"
                        disabled={currentModelsCount >= maxSquadModels}
                        onClick={() => handleStepSquadModels(1)}
                        className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-750 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        title={`Increase squad models (Max: ${maxSquadModels})`}
                        aria-label="Increase squad models"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Tier Jump Buttons (if multiple tiers exist) */}
                  {unit.costTiers && unit.costTiers.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {unit.costTiers.map((tier) => (
                        <button
                          key={tier.models}
                          type="button"
                          onClick={() => {
                            const newBaseCost = getUnitBaseCostForModelCount(unit, tier.models);
                            const updatedSelectedOptions = adjustSelectedOptionsForModelCount(
                              unit,
                              selectedUnit.selectedOptions,
                              currentModelsCount,
                              tier.models
                            );
                            onUpdateUnit({
                              ...selectedUnit,
                              modelsCount: tier.models,
                              cost: newBaseCost,
                              selectedOptions: updatedSelectedOptions
                            });
                          }}
                          className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all border ${
                            currentModelsCount === tier.models
                              ? 'bg-blue-600/90 border-blue-400 text-white shadow-sm shadow-blue-950/60'
                              : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-750'
                          }`}
                        >
                          {tier.models} models ({tier.cost} pts)
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Attachment Controls for Bodyguards (Leader, Support, and Cryptek-led Retinue) */}
              {!selectedUnit.isLeader && !selectedUnit.isSupport && !unitIsRetinue && (canUnitBeLed || canUnitHaveSupport || canUnitHaveRetinue) && (
                <div className={`grid grid-cols-1 ${canUnitBeLed && canUnitHaveSupport ? 'sm:grid-cols-2' : ''} gap-3 pt-1`}>
                  {canUnitBeLed && (
                    <div>
                      <label className="text-xs font-bold text-slate-300 block mb-1.5">
                        Attached Leader (Max 1):
                      </label>
                      <select
                        value={selectedUnit.attachedLeaderId || ''}
                        onChange={(e) => {
                          onUpdateUnit({
                            ...selectedUnit,
                            attachedLeaderId: e.target.value || undefined
                          });
                        }}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-sky-500"
                      >
                        <option value="">No Leader Attached</option>
                        {eligibleLeaders.map((l) => (
                          <option key={l.instanceId} value={l.instanceId}>
                            {l.name} ({l.cost} pts)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {canUnitHaveSupport && (
                    <div>
                      <label className="text-xs font-bold text-slate-300 block mb-1.5">
                        Attached Support (Max 1):
                      </label>
                      <select
                        value={selectedUnit.attachedSupportId || ''}
                        onChange={(e) => {
                          onUpdateUnit({
                            ...selectedUnit,
                            attachedSupportId: e.target.value || undefined
                          });
                        }}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-sky-500"
                      >
                        <option value="">No Support Unit Attached</option>
                        {eligibleSupports.map((s) => (
                          <option key={s.instanceId} value={s.instanceId}>
                            {s.name} ({s.cost} pts)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {canUnitHaveRetinue && (
                    <div className={canUnitBeLed && canUnitHaveSupport ? 'sm:col-span-2' : ''}>
                      <label className="text-xs font-bold text-teal-300 block mb-1.5">
                        Attached Cryptek Retinue (Max 1 • Cryptothralls / Canoptek Tomb Crawlers):
                      </label>
                      <select
                        value={selectedUnit.attachedRetinueId || ''}
                        onChange={(e) => {
                          onUpdateUnit({
                            ...selectedUnit,
                            attachedRetinueId: e.target.value || undefined
                          });
                        }}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-slate-800 border border-teal-700/60 text-slate-100 text-sm focus:outline-none focus:border-teal-500"
                      >
                        <option value="">No Retinue Attached</option>
                        {eligibleRetinues.map((r) => (
                          <option key={r.instanceId} value={r.instanceId}>
                            {r.name} ({r.cost} pts)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Join Cryptek-Led Unit selector for Retinue units (Cryptothralls / Canoptek Tomb Crawlers) */}
              {unitIsRetinue && (
                <div className="pt-1 space-y-1.5">
                  <label className="text-xs font-bold text-teal-300 block">
                    Join Cryptek-Led Unit (Max 1):
                  </label>
                  {eligibleRetinueBodyguards.length > 0 ? (
                    <select
                      value={selectedUnit.attachedToBodyguardId || ''}
                      onChange={(e) => {
                        onUpdateUnit({
                          ...selectedUnit,
                          attachedToBodyguardId: e.target.value || undefined
                        });
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-slate-800 border border-teal-700/60 text-slate-100 text-sm focus:outline-none focus:border-teal-500"
                    >
                      <option value="">Standalone (Not Joined to a Unit)</option>
                      {eligibleRetinueBodyguards.map((bg) => {
                        const cryptek = getAttachedCryptekForBodyguard(bg, allUnitsInRoster);
                        return (
                          <option key={bg.instanceId} value={bg.instanceId}>
                            {bg.name}{cryptek ? ` (Led by ${cryptek.name})` : ''} ({bg.cost} pts)
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <p className="text-xs text-slate-400 italic p-2.5 rounded-lg bg-slate-800/70 border border-slate-700">
                      Attach a Cryptek (e.g. Technomancer, Chronomancer, Plasmancer, Psychomancer, Geomancer, Orikan) to a Bodyguard unit first to join this Retinue to it.
                    </p>
                  )}
                </div>
              )}

              {/* Detach option if attached to a Bodyguard (hidden for Retinue which uses selector above) */}
              {!unitIsRetinue && selectedUnit.attachedToBodyguardId && (
                <div className="pt-1 flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-800 border border-slate-700">
                  <span className="text-slate-300">
                    Currently attached to a bodyguard unit.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateUnit({
                        ...selectedUnit,
                        attachedToBodyguardId: undefined
                      });
                    }}
                    className="px-3 py-1 rounded bg-red-950/70 text-red-300 hover:text-white font-semibold transition-colors"
                  >
                    Detach Unit
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Enhancements & Detachment Upgrades (Toggle Checkboxes, same pattern as Wargear Options, Hidden in Play Mode) */}
          {!isPlayMode && hasEnhancementChoices && selectedUnit && (
            <div className="rounded-xl bg-slate-850 border border-slate-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsEnhancementsOpen((prev) => !prev)}
                className="w-full p-3.5 sm:p-4 flex items-center justify-between gap-2 text-left hover:bg-slate-800/60 transition-colors"
                aria-expanded={isEnhancementsOpen}
              >
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-sky-300 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-sky-400 flex-shrink-0" />
                    <span>Enhancements</span>
                  </span>
                  {selectedUnit.enhancement && (
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-amber-950/60 text-amber-300 border border-amber-500/45 truncate">
                      {selectedUnit.enhancement.name} (+{selectedUnit.enhancement.pts} pts)
                    </span>
                  )}
                </div>
                <span className="btn-theme-icon min-h-[30px] min-w-[30px] rounded-lg flex-shrink-0 pointer-events-none">
                  {isEnhancementsOpen ? (
                    <ChevronDown className="w-4 h-4 stroke-[2.2]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 stroke-[2.2]" />
                  )}
                </span>
              </button>

              {isEnhancementsOpen && (
                <div className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 pt-1 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Available Detachment Enhancements
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 font-semibold">
                      {selectedUnit.enhancement ? '1/1' : '0/1'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {eligibleEnhancements.map((enh) => {
                      const isSelected = selectedUnit.enhancement?.id === enh.id;

                      return (
                        <div
                          key={enh.id}
                          onClick={() => handleToggleEnhancement(enh)}
                          className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border transition-all cursor-pointer active:scale-[0.99] ${
                            isSelected
                              ? 'bg-slate-800 border-sky-500/60 shadow-sm shadow-sky-950/40'
                              : 'bg-slate-900/60 border-slate-750/80 hover:border-slate-650'
                          }`}
                        >
                          {/* Left: Toggle Checkbox + Enhancement Name + Points + Detachment */}
                          <div className="flex items-center gap-2.5 min-w-0 flex-1 flex-wrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleEnhancement(enh);
                              }}
                              className={`w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0 transition-all border ${
                                isSelected
                                  ? 'bg-gradient-to-b from-blue-500 to-blue-600 border-blue-400 text-white shadow-sm shadow-blue-950/60'
                                  : 'bg-slate-900 border-slate-600 text-transparent hover:border-slate-400'
                              }`}
                              aria-label={`Select ${enh.name}`}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </button>

                            <span
                              className={`font-warhammer text-xs sm:text-sm font-bold truncate ${
                                isSelected ? 'text-slate-100' : 'text-slate-400'
                              }`}
                            >
                              {enh.name}
                            </span>

                            {enh.isMandatory && (
                              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 flex-shrink-0">
                                Mandatory
                              </span>
                            )}

                            <span
                              className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border flex-shrink-0 ${
                                isSelected
                                  ? 'bg-sky-950/80 text-sky-300 border-sky-600/50'
                                  : 'bg-slate-800/80 text-slate-400 border-slate-700'
                              }`}
                            >
                              +{enh.pts} pts
                            </span>

                            {enh.detachment && (
                              <span className="text-[10px] font-mono text-slate-400 px-2 py-0.5 rounded bg-slate-900/80 border border-slate-750 truncate">
                                {enh.detachment}
                              </span>
                            )}
                          </div>

                          {/* Right: Eyeball Button to Inspect Enhancement Rules */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleInspectEnhancement(enh);
                            }}
                            className="btn-theme-icon min-h-[32px] min-w-[32px] rounded-lg flex-shrink-0"
                            title={`Inspect ${enh.name}`}
                            aria-label={`Inspect ${enh.name}`}
                          >
                            <Eye className="w-4 h-4 stroke-[2]" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Configurable Wargear & Weapon Options (Collapsible, Default Collapsed, Hidden in Play Mode) */}
          {!isPlayMode && wargearGroups.length > 0 && (
            <div className="rounded-xl bg-slate-850 border border-slate-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsWargearOpen((prev) => !prev)}
                className="w-full p-3.5 sm:p-4 flex items-center justify-between gap-2 text-left hover:bg-slate-800/60 transition-colors"
                aria-expanded={isWargearOpen}
              >
                <span className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-sky-300 flex items-center gap-2">
                  <Crosshair className="w-4 h-4 text-sky-400 flex-shrink-0" />
                  <span>Weapon & Wargear Options</span>
                </span>
                <span className="btn-theme-icon min-h-[30px] min-w-[30px] rounded-lg flex-shrink-0 pointer-events-none">
                  {isWargearOpen ? (
                    <ChevronDown className="w-4 h-4 stroke-[2.2]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 stroke-[2.2]" />
                  )}
                </span>
              </button>

              {isWargearOpen && (
                <div className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 pt-1 border-t border-slate-800 space-y-3.5">
                  {wargearGroups.map((group) => {
                    const reqGroup = group.requiresOption
                      ? wargearGroups.find((g) => g.id === group.requiresOption!.groupId)
                      : undefined;
                    const reqCount = group.requiresOption && reqGroup
                      ? getGroupSelectedIds(reqGroup.id, reqGroup.defaultOptionIds).filter(
                          (id) => id === group.requiresOption!.optionId
                        ).length
                      : 1;
                    if (reqCount === 0) return null;

                    const selectedIds = getGroupSelectedIds(group.id, group.defaultOptionIds);
                    const canToggle = true;
                    const effectiveGroupMax = getEffectiveGroupMaxCount(group, unit, currentModelsCount);
                    const isSquadLoadoutGroup =
                      group.id.endsWith('-squad-options') && group.min >= 1 && !group.isExclusive;
                    const effectiveGroupMin =
                      group.requiresOption && group.isExclusive
                        ? 1
                        : isSquadLoadoutGroup && effectiveGroupMax > 0
                        ? effectiveGroupMax
                        : group.min;
                    const swappableDefaultId =
                      isSquadLoadoutGroup &&
                      group.defaultOptionIds.length > 0 &&
                      group.defaultOptionIds.every((id) => id === group.defaultOptionIds[0])
                        ? group.defaultOptionIds[0]
                        : null;

                    return (
                      <div key={group.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                            {group.name}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 font-semibold">
                            {group.isExclusive
                              ? reqCount > 1
                                ? `Select 1 (×${reqCount})`
                                : 'Select 1'
                              : effectiveGroupMax > 0
                              ? `${selectedIds.length}/${effectiveGroupMax} selected`
                              : `${selectedIds.length} selected`}
                            {group.perModel && !group.requiresOption && perModelCount > 1 && (
                              <span className="ml-1.5 text-sky-400/90">
                                (per model ×{perModelCount})
                              </span>
                            )}
                            {(group.subGroupLimits || []).map((limit) => {
                              const subCount = selectedIds.filter((id) => limit.optionIds.includes(id)).length;
                              return (
                                <span
                                  key={limit.id}
                                  className={`ml-2 ${subCount >= limit.max ? 'text-sky-400' : 'text-slate-400'}`}
                                >
                                  ({limit.name}: {subCount}/{limit.max})
                                </span>
                              );
                            })}
                            {!group.isExclusive && effectiveGroupMin > 0 && selectedIds.length < effectiveGroupMin && (
                              <span className="text-amber-400 ml-1">
                                (min {effectiveGroupMin})
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {group.options.map((opt) => {
                            const isExclusive = group.isExclusive;
                            const effectiveMaxCurrent = getEffectiveOptionMaxCount(opt, unit, currentModelsCount, group);

                            const currentCount = selectedIds.filter((id) => id === opt.id).length;
                            const isSelected = currentCount > 0;
                            const subGroupAtCap = (group.subGroupLimits || []).some(
                              (limit) =>
                                limit.optionIds.includes(opt.id) &&
                                selectedIds.filter((id) => limit.optionIds.includes(id)).length >= limit.max
                            );
                            const unitMaxAtCap = opt.unitMax
                              ? (isExclusive
                                  ? getUnitMaxSelectedCount(opt.unitMax.key, group.id) >= opt.unitMax.max
                                  : getUnitMaxSelectedCount(opt.unitMax.key) >= opt.unitMax.max)
                              : false;
                            const exceedsAllowance = currentCount >= effectiveMaxCurrent || subGroupAtCap || unitMaxAtCap;
                            const groupHasRoom = !effectiveGroupMax || effectiveGroupMax <= 0 || selectedIds.length < effectiveGroupMax;
                            const canSwapFromDefault =
                              Boolean(swappableDefaultId) &&
                              opt.id !== swappableDefaultId &&
                              selectedIds.includes(swappableDefaultId!);

                            const canAddOption = !exceedsAllowance && (groupHasRoom || canSwapFromDefault);
                            const canSelectExclusive = isExclusive && canToggle && (isSelected || !exceedsAllowance);

                            return (
                              <div
                                key={opt.id}
                                onClick={() => {
                                  if (isExclusive && canSelectExclusive) {
                                    handleToggleOption(
                                      group.id,
                                      opt.id,
                                      group.isExclusive,
                                      group.max,
                                      effectiveGroupMin,
                                      group.defaultOptionIds
                                    );
                                  }
                                }}
                                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border transition-all ${
                                  isExclusive && canSelectExclusive
                                    ? 'cursor-pointer active:scale-[0.99]'
                                    : isExclusive && !canSelectExclusive
                                    ? 'opacity-50 cursor-not-allowed'
                                    : ''
                                } ${
                                  isSelected
                                    ? 'bg-slate-800 border-sky-500/60 shadow-sm shadow-sky-950/40'
                                    : 'bg-slate-900/60 border-slate-750/80 hover:border-slate-650'
                                }`}
                              >
                                {/* Left: Toggle / Stepper Box + Option Name */}
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  {isExclusive ? (
                                    <button
                                      type="button"
                                      disabled={!canSelectExclusive}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (canSelectExclusive) {
                                          handleToggleOption(
                                            group.id,
                                            opt.id,
                                            group.isExclusive,
                                            group.max,
                                            effectiveGroupMin,
                                            group.defaultOptionIds
                                          );
                                        }
                                      }}
                                      title={
                                        !canSelectExclusive && unitMaxAtCap && opt.unitMax
                                          ? `Unit limit reached (${opt.unitMax.max} allowed)`
                                          : undefined
                                      }
                                      className={`w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0 transition-all border disabled:opacity-40 disabled:pointer-events-none ${
                                        isSelected
                                          ? 'bg-gradient-to-b from-blue-500 to-blue-600 border-blue-400 text-white shadow-sm shadow-blue-950/60'
                                          : 'bg-slate-900 border-slate-600 text-transparent hover:border-slate-400'
                                      }`}
                                      aria-label={`Select ${opt.name}`}
                                    >
                                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                                    </button>
                                  ) : (
                                    <div
                                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 p-0.5 shadow-sm"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        disabled={currentCount === 0}
                                        onClick={() =>
                                          handleStepOptionCount(
                                            group.id,
                                            opt.id,
                                            -1,
                                            effectiveMaxCurrent,
                                            group.defaultOptionIds
                                          )
                                        }
                                        className="w-6 h-6 rounded flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-750 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                                        title={`Remove 1 ${opt.name}`}
                                        aria-label={`Decrease ${opt.name}`}
                                      >
                                        <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                                      </button>

                                      <span className="text-xs font-mono font-bold text-slate-200 px-1 min-w-[20px] text-center">
                                        {currentCount}
                                        {effectiveMaxCurrent > 1 && (
                                          <span className="text-slate-400 font-normal text-[10px]">
                                            /{effectiveMaxCurrent}
                                          </span>
                                        )}
                                      </span>

                                      <button
                                        type="button"
                                        disabled={!canAddOption}
                                        onClick={() =>
                                          handleStepOptionCount(
                                            group.id,
                                            opt.id,
                                            1,
                                            effectiveMaxCurrent,
                                            group.defaultOptionIds,
                                            effectiveGroupMax,
                                            swappableDefaultId
                                          )
                                        }
                                        className="w-6 h-6 rounded flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-750 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                                        title={
                                          exceedsAllowance
                                            ? `Limit reached (${effectiveMaxCurrent} allowed)`
                                            : !groupHasRoom && !canSwapFromDefault
                                            ? `Group limit reached`
                                            : `Add 1 ${opt.name}`
                                        }
                                        aria-label={`Increase ${opt.name}`}
                                      >
                                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                                      </button>
                                    </div>
                                  )}

                                  <span
                                    className={`font-warhammer text-xs sm:text-sm font-bold truncate ${
                                      isSelected ? 'text-slate-100' : 'text-slate-400'
                                    }`}
                                  >
                                    {opt.name}
                                  </span>

                                  {opt.pts && opt.pts > 0 && (
                                    <span
                                      className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border flex-shrink-0 ${
                                        isSelected
                                          ? 'bg-sky-950/80 text-sky-300 border-sky-600/50'
                                          : 'bg-slate-800/80 text-slate-400 border-slate-700'
                                      }`}
                                    >
                                      {group.perModel && !group.requiresOption && perModelCount > 1
                                        ? `+${opt.pts} pts/model (×${perModelCount})`
                                        : `+${opt.pts} pts`}
                                    </span>
                                  )}
                                </div>

                                {/* Right: Eyeball Button to Inspect Stat Profile / Description */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectingOption(opt);
                                  }}
                                  className="btn-theme-icon min-h-[32px] min-w-[32px] rounded-lg flex-shrink-0"
                                  title={`Inspect ${opt.name}`}
                                  aria-label={`Inspect ${opt.name}`}
                                >
                                  <Eye className="w-4 h-4 stroke-[2]" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 1. Model Stat Profile (Condensed Mobile-First 7-Column Grid) */}
          <div>
            <h3 className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 mb-2 flex items-center gap-2">
              <Shield className="w-4 h-4 text-sky-400" />
              <span>Model Profiles</span>
            </h3>

            <div className="rounded-xl border border-slate-750 bg-slate-850 p-2.5 sm:p-3 space-y-2.5">
              {displayMembers.flatMap((dm) =>
                dm.equipped.statProfiles.map((sp, spIdx) => ({
                  dm,
                  sp,
                  spIdx
                }))
              ).map(({ dm, sp, spIdx }, flatIdx) => (
                <div
                  key={`${dm.key}-${sp.name}-${spIdx}`}
                  className={flatIdx > 0 ? 'pt-2.5 border-t border-slate-800/80 space-y-2' : 'space-y-2'}
                >
                  <div className="text-xs font-bold text-slate-100 flex items-center justify-between gap-2 flex-wrap">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      {isShowingAttachedUnit && (
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${getMemberRoleBadgeClass(dm.role)}`}
                        >
                          {dm.role}
                        </span>
                      )}
                      <span>
                        {sp.count !== undefined ? `x${sp.count} ` : ''}{sp.name}
                      </span>
                    </span>
                    {sp.Base && (
                      <span className="text-[11px] font-mono text-slate-400 font-semibold">
                        Base: {sp.Base}
                      </span>
                    )}
                  </div>

                  {/* Condensed 7-column stat grid spanning 100% width with zero horizontal scrolling */}
                  <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center font-mono">
                    {[
                      { key: 'M', stat: sp.M, defaultTextClass: 'text-slate-100', defaultBorder: 'border-slate-700/80', labelClass: 'text-slate-400' },
                      { key: 'T', stat: sp.T, defaultTextClass: 'text-slate-100', defaultBorder: 'border-slate-700/80', labelClass: 'text-slate-400' },
                      { key: 'SV', stat: sp.Sv, defaultTextClass: 'text-slate-100', defaultBorder: 'border-slate-700/80', labelClass: 'text-slate-400' },
                      { key: 'W', stat: sp.W, defaultTextClass: 'text-sky-300', defaultBorder: 'border-slate-700/80', labelClass: 'text-slate-400' },
                      { key: 'LD', stat: sp.Ld, defaultTextClass: 'text-slate-100', defaultBorder: 'border-slate-700/80', labelClass: 'text-slate-400' },
                      { key: 'OC', stat: sp.OC, defaultTextClass: 'text-sky-300', defaultBorder: 'border-slate-700/80', labelClass: 'text-slate-400' },
                      { key: 'INSV', stat: sp.InSv, defaultTextClass: 'text-sky-300', defaultBorder: 'border-sky-600/40', labelClass: 'text-sky-400' }
                    ].map(({ key, stat, defaultTextClass, defaultBorder, labelClass }) => (
                      <div
                        key={key}
                        title={
                          stat.isModified
                            ? `Modified (${stat.baseValue || '—'} → ${stat.value || '—'}) • ${stat.sources.join(', ')}`
                            : undefined
                        }
                        className={`py-1.5 px-0.5 rounded-lg border transition-colors ${
                          stat.isModified
                            ? 'bg-amber-950/25 border-amber-500/50'
                            : `bg-slate-800/90 ${defaultBorder}`
                        }`}
                      >
                        <span
                          className={`text-[10px] font-sans font-bold block ${
                            stat.isModified ? 'text-amber-400' : labelClass
                          }`}
                        >
                          {key}
                        </span>
                        <span
                          className={`text-xs sm:text-sm ${
                            stat.isModified
                              ? 'font-extrabold text-amber-300 underline decoration-amber-400/60 decoration-dotted underline-offset-2'
                              : `font-bold ${defaultTextClass}`
                          }`}
                        >
                          {stat.value || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {(() => {
                const modCallouts = displayMembers.flatMap((dm) =>
                  [
                    { label: 'M', stat: dm.equipped.modM },
                    { label: 'T', stat: dm.equipped.modT },
                    { label: 'SV', stat: dm.equipped.modSv },
                    { label: 'W', stat: dm.equipped.modW },
                    { label: 'LD', stat: dm.equipped.modLd },
                    { label: 'OC', stat: dm.equipped.modOC },
                    { label: 'INSV', stat: dm.equipped.modInSv }
                  ]
                    .filter((x) => x.stat.isModified)
                    .map((x) => ({ ...x, ownerName: dm.name }))
                );
                if (modCallouts.length === 0) return null;
                return (
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {modCallouts.map(({ label, stat, ownerName }, idx) => (
                      <span
                        key={`${ownerName}-${label}-${idx}`}
                        className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-950/30 text-amber-300/95 border border-amber-500/35"
                      >
                        {isShowingAttachedUnit ? <strong>{ownerName} • </strong> : null}
                        <strong>{label}</strong>: {stat.baseValue || '—'} → <strong>{stat.value}</strong> ({stat.sources.join(', ')})
                      </span>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 2 & 3. Ranged and Melee Weapons (Unified Condensed Tables) */}
          {(['ranged', 'melee'] as const).map((weaponType) => {
            const isRanged = weaponType === 'ranged';
            const memberWeaponSections = displayMembers
              .map((dm) => ({
                dm,
                weapons: isRanged ? dm.equipped.equippedRangedWeapons : dm.equipped.equippedMeleeWeapons
              }))
              .filter((sec) => sec.weapons.length > 0);

            return (
              <div key={weaponType}>
                <h3 className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 mb-2 flex items-center gap-2">
                  {isRanged ? (
                    <Crosshair className="w-4 h-4 text-sky-400" />
                  ) : (
                    <Swords className="w-4 h-4 text-sky-400" />
                  )}
                  <span>{isRanged ? 'Ranged Weapons' : 'Melee Weapons'}</span>
                </h3>

                {memberWeaponSections.length > 0 ? (
                  <div className="rounded-xl border border-slate-750 bg-slate-850 overflow-hidden divide-y divide-slate-800">
                    <div className="bg-slate-800/80 px-2.5 sm:px-3 py-1.5 grid grid-cols-[1fr_repeat(6,2.1rem)] sm:grid-cols-[1fr_repeat(6,2.75rem)] gap-1 items-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Weapon</span>
                      <span className="text-center">Rng</span>
                      <span className="text-center">A</span>
                      <span className="text-center">{isRanged ? 'BS' : 'WS'}</span>
                      <span className="text-center">S</span>
                      <span className="text-center">AP</span>
                      <span className="text-center">D</span>
                    </div>

                    {memberWeaponSections.map(({ dm, weapons }) => (
                      <React.Fragment key={dm.key}>
                        {isShowingAttachedUnit && (
                          <div className="px-2.5 sm:px-3 py-1 bg-slate-900/80 flex items-center gap-1.5">
                            <span
                              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${getMemberRoleBadgeClass(dm.role)}`}
                            >
                              {dm.role}
                            </span>
                            <span className="text-xs font-bold text-slate-200">{dm.name}</span>
                          </div>
                        )}
                        {weapons.map((w, idx) => {
                          const mods = dm.equipped.activeStatModifiers;
                          const rangeStat = isRanged
                            ? computeModifiedStat((w as any).range, 'range', mods, 'ranged', w.keywords)
                            : null;
                          const aStat = computeModifiedStat(w.A, 'A', mods, weaponType, w.keywords);
                          const skillStat = computeModifiedStat(
                            isRanged ? (w as any).BS || '3+' : (w as any).WS || '3+',
                            isRanged ? 'BS' : 'WS',
                            mods,
                            weaponType,
                            w.keywords
                          );
                          const sStat = computeModifiedStat(w.S, 'S', mods, weaponType, w.keywords);
                          const apStat = computeModifiedStat(w.AP, 'AP', mods, weaponType, w.keywords);
                          const dStat = computeModifiedStat(w.D, 'D', mods, weaponType, w.keywords);
                          const addedKws = mods
                            .filter((m) => {
                              if (m.mod.target !== weaponType || m.mod.stat !== 'keywords' || m.mod.type !== 'append') {
                                return false;
                              }
                              if (m.mod.requiredWeaponKeyword) {
                                return (w.keywords || '').toLowerCase().includes(m.mod.requiredWeaponKeyword.toLowerCase());
                              }
                              return true;
                            })
                            .map((m) => ({ kw: String(m.mod.value), source: m.source }));
                          const weaponSource = dm.equipped.weaponSourceMap[w.name];

                          return (
                            <div key={`${dm.key}-${w.name}-${idx}`} className="px-2.5 sm:px-3 py-2">
                              <div className="grid grid-cols-[1fr_repeat(6,2.1rem)] sm:grid-cols-[1fr_repeat(6,2.75rem)] gap-1 items-center">
                                <div className="min-w-0 pr-1 flex items-center gap-1.5 flex-wrap">
                                  <span className="font-warhammer text-xs sm:text-sm font-bold text-slate-100 leading-snug">
                                    {dm.equipped.getEquippedWeaponDisplayName(w.name, weaponType)}
                                  </span>
                                  {weaponSource && (
                                    <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-amber-950/40 text-amber-300 border border-amber-500/40">
                                      {weaponSource.label}
                                    </span>
                                  )}
                                </div>
                                {rangeStat ? (
                                  <span
                                    title={rangeStat.isModified ? `Base: ${rangeStat.baseValue} → ${rangeStat.value} (${rangeStat.sources.join(', ')})` : undefined}
                                    className={`text-center font-mono text-[11px] sm:text-xs ${
                                      rangeStat.isModified
                                        ? 'font-extrabold text-amber-300 underline decoration-amber-400/60 decoration-dotted underline-offset-2'
                                        : 'font-medium text-slate-300'
                                    }`}
                                  >
                                    {rangeStat.value}
                                  </span>
                                ) : (
                                  <span className="text-center font-mono text-[11px] sm:text-xs font-medium text-slate-400">
                                    Melee
                                  </span>
                                )}
                                {[
                                  { stat: aStat, def: 'font-semibold text-slate-200' },
                                  { stat: skillStat, def: 'font-semibold text-slate-100' },
                                  { stat: sStat, def: 'font-bold text-sky-300' },
                                  { stat: apStat, def: 'font-semibold text-slate-200' },
                                  { stat: dStat, def: 'font-bold text-sky-300' }
                                ].map(({ stat, def }, cIdx) => (
                                  <span
                                    key={cIdx}
                                    title={stat.isModified ? `Base: ${stat.baseValue} → ${stat.value} (${stat.sources.join(', ')})` : undefined}
                                    className={`text-center font-mono text-xs sm:text-sm ${
                                      stat.isModified
                                        ? 'font-extrabold text-amber-300 underline decoration-amber-400/60 decoration-dotted underline-offset-2'
                                        : def
                                    }`}
                                  >
                                    {stat.value}
                                  </span>
                                ))}
                              </div>

                              {(w.keywords || addedKws.length > 0) && renderKeywordsWithTooltips(w.keywords, addedKws)}
                            </div>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-400 italic p-2.5 bg-slate-850 rounded-xl border border-slate-750 text-xs">
                    {isRanged ? 'This unit has no ranged weapons equipped.' : 'This unit has no melee weapons equipped.'}
                  </p>
                )}
              </div>
            );
          })}

          {/* 4. Abilities */}
          <div className="rounded-xl bg-slate-850 border border-slate-750 overflow-hidden">
            <button
              type="button"
              onClick={() => setIsAbilitiesOpen((prev) => !prev)}
              className="w-full p-3.5 sm:p-4 flex items-start justify-between gap-3 text-left hover:bg-slate-800/60 transition-colors"
              aria-expanded={isAbilitiesOpen}
            >
              <div className="min-w-0 flex-1">
                <h3 className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-sky-400 flex-shrink-0" />
                  <span>Abilities</span>
                </h3>
                {!isAbilitiesOpen && (
                  <p className="mt-1.5 text-xs sm:text-sm text-sky-300 font-medium leading-relaxed">
                    {mergedAbilities.length > 0
                      ? mergedAbilities.map((ab) => ab.name).join(', ')
                      : 'No special abilities listed.'}
                  </p>
                )}
              </div>
              <span className="btn-theme-icon min-h-[30px] min-w-[30px] rounded-lg flex-shrink-0 pointer-events-none">
                {isAbilitiesOpen ? (
                  <ChevronDown className="w-4 h-4 stroke-[2.2]" />
                ) : (
                  <ChevronRight className="w-4 h-4 stroke-[2.2]" />
                )}
              </span>
            </button>

            {isAbilitiesOpen && (
              <div className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 pt-2.5 border-t border-slate-800">
                {mergedAbilities.length > 0 ? (
                  <div className="space-y-2.5">
                    {mergedAbilities.map((ab, idx) => {
                      const sourceInfo = ab.sourceInfo;
                      return (
                        <div
                          key={`${ab.ownerName}-${ab.name}-${idx}`}
                          className={`p-3 sm:p-4 rounded-xl bg-slate-900/70 border ${
                            sourceInfo
                              ? sourceInfo.type === 'enhancement'
                                ? 'border-amber-500/45 bg-amber-950/10'
                                : 'border-sky-600/45 bg-sky-950/10'
                              : 'border-slate-750'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                            <h4
                              className={`font-warhammer font-bold text-xs sm:text-sm ${
                                sourceInfo && sourceInfo.type === 'enhancement'
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                              }`}
                            >
                              {ab.name}
                            </h4>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isShowingAttachedUnit && (
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getMemberRoleBadgeClass(ab.ownerRole)}`}
                                >
                                  {ab.ownerRole} • {ab.ownerName}
                                </span>
                              )}
                              {sourceInfo && (
                                <span
                                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                                    sourceInfo.type === 'enhancement'
                                      ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                                      : 'bg-sky-950/60 text-sky-300 border-sky-600/40'
                                  }`}
                                >
                                  {sourceInfo.label}
                                </span>
                              )}
                            </div>
                          </div>
                          <FormattedText
                            text={ab.description}
                            className="text-slate-300 text-xs sm:text-sm font-sans"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-slate-400 italic text-xs">No special abilities listed.</p>
                )}
              </div>
            )}
          </div>

          {/* 5. Leader / Support Attachment Eligibility (Hidden in Play Mode) */}
          {!isPlayMode && (unit.isLeader || unit.isSupport) && effectiveCanLeadInfo.targets.length > 0 && (
            <div className="p-3 sm:p-4 rounded-xl bg-slate-850 border border-sky-700/40">
              <h4 className="font-warhammer font-bold text-sky-300 text-xs sm:text-sm mb-1.5">
                Eligible Bodyguard Units
              </h4>
              <p className="text-xs text-slate-300 mb-2.5">
                This {unit.isSupport && !unit.isLeader ? 'Support unit' : 'Leader'} can attach to any of the following units to form an Attached Unit (1 Leader + 1 Support max):
              </p>
              <div className="flex flex-wrap gap-1.5 sm:gap-2">
                {effectiveCanLeadInfo.targets.map((target, i) => {
                  const isUnlocked = effectiveCanLeadInfo.unlockedTargets.includes(target);
                  return (
                    <span
                      key={i}
                      title={
                        isUnlocked && selectedUnit?.enhancement
                          ? `Unlocked by ${selectedUnit.enhancement.name}`
                          : undefined
                      }
                      className={`min-h-[28px] inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${
                        isUnlocked
                          ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                          : 'bg-slate-800 border-slate-700 text-sky-200'
                      }`}
                    >
                      <span>{target}</span>
                      {isUnlocked && selectedUnit?.enhancement && (
                        <span className="text-[10px] text-amber-300/90 font-normal">
                          ({selectedUnit.enhancement.name})
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Keywords & Categories */}
          <div>
            <h3 className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 mb-2 flex items-center gap-2">
              <Tag className="w-4 h-4 text-sky-400" />
              <span>Keywords & Faction Tags</span>
            </h3>

            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {mergedBaseCategories.map((cat, i) => (
                <span
                  key={i}
                  className={`min-h-[28px] inline-flex items-center text-xs px-2.5 py-0.5 rounded-lg border font-semibold ${
                    cat.startsWith('Faction:')
                      ? 'bg-sky-950/70 text-sky-300 border-sky-700/50 font-bold'
                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                  }`}
                >
                  <KeywordTooltip keyword={cat}>{cat}</KeywordTooltip>
                </span>
              ))}
              {effectiveAddedCategories.map((ak, i) => (
                <span
                  key={`added-${i}`}
                  title={`Granted by ${ak.source}`}
                  className="min-h-[28px] inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-lg border font-semibold bg-amber-950/60 text-amber-200 border-amber-500/50"
                >
                  <KeywordTooltip keyword={ak.kw}>{ak.kw}</KeywordTooltip>
                  <span className="text-[10px] text-amber-300/90 font-normal">
                    ({ak.source.replace(/^Enhancement:\s*/, '')})
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* 7. Eligible Stratagems (Wahapedia 11e) */}
          {eligibleStratagemsCount > 0 && (
            <div className="border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => setIsStratagemsOpen((prev) => !prev)}
                className="w-full flex items-center justify-between text-left group"
              >
                <h3 className="font-warhammer text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2 group-hover:text-sky-300 transition-colors">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span>Eligible Stratagems ({eligibleStratagemsCount})</span>
                </h3>
                {isStratagemsOpen ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {isStratagemsOpen && (
                <div className="mt-3 space-y-4">
                  {eligibleStratagemGroups.map((group) => (
                    <div key={group.key} className="space-y-2">
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800/80">
                        <div className="flex items-center gap-2 min-w-0">
                          <h4
                            className={`font-warhammer text-[11px] sm:text-xs font-bold uppercase tracking-wider truncate ${
                              group.isCore ? 'text-amber-300' : 'text-sky-400'
                            }`}
                          >
                            {group.sourceLabel}
                          </h4>
                          {!group.isCore && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-950/70 text-sky-300 border border-sky-700/50 shrink-0">
                              Detachment
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {group.stratagems.length}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {group.stratagems.map((strat) => {
                          const cardKey = `${group.key}:${strat.id}`;
                          const isExpanded = expandedStratId === cardKey;
                          const turnPill =
                            strat.turn === 'your'
                              ? 'bg-sky-950/80 text-sky-300 border-sky-700/60'
                              : strat.turn === 'opponent'
                                ? 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                                : 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60';
                          const turnLabel =
                            strat.turn === 'your'
                              ? 'Your Turn'
                              : strat.turn === 'opponent'
                                ? "Opponent's Turn"
                                : 'Either Turn';

                          return (
                            <div
                              key={cardKey}
                              onClick={() => setExpandedStratId(isExpanded ? null : cardKey)}
                              className="rounded-xl p-3 bg-slate-850/90 border border-slate-750 hover:border-slate-650 cursor-pointer transition-all"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[11px] font-mono font-black px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 border border-amber-500/40">
                                    {strat.cp}CP
                                  </span>
                                  <span className="font-warhammer text-xs sm:text-sm font-bold text-slate-100">
                                    {strat.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${turnPill}`}>
                                    {turnLabel}
                                  </span>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">
                                    {strat.phase}
                                  </span>
                                </div>
                              </div>

                              {isExpanded && (
                                <div className="mt-2.5 pt-2.5 border-t border-slate-800">
                                  <FormattedText
                                    text={strat.description}
                                    className="text-slate-300 text-xs font-sans"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-900/90 flex justify-end">
          <button
            onClick={onClose}
            className="btn-theme-secondary w-full sm:w-auto min-h-[42px] px-6 rounded-xl text-sm font-semibold"
          >
            Close Datasheet
          </button>
        </div>

      </div>

      {/* Wargear / Enhancement Option Profile & Description Pop-up Modal */}
      {inspectingOption && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setInspectingOption(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800 bg-slate-900/95">
              <h3 className="font-warhammer text-base sm:text-lg font-extrabold text-slate-100 truncate">
                {inspectingOption.name}
              </h3>
              <button
                type="button"
                onClick={() => setInspectingOption(null)}
                className="btn-theme-icon min-w-[36px] min-h-[36px] rounded-xl"
                aria-label="Close option details"
              >
                <X className="w-4 h-4 stroke-[2]" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 text-xs sm:text-sm">
              {inspectingOption.profiles && inspectingOption.profiles.length > 0 ? (
                inspectingOption.profiles.map((p, idx) => {
                  if (p.type === 'ranged' || p.type === 'melee') {
                    return (
                      <div key={idx} className="rounded-xl border border-slate-750 bg-slate-850 overflow-hidden">
                        <div className="bg-slate-800/80 px-2.5 py-1 grid grid-cols-[1fr_repeat(6,2.1rem)] sm:grid-cols-[1fr_repeat(6,2.5rem)] gap-1 items-center text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800">
                          <span>Profile</span>
                          <span className="text-center">Rng</span>
                          <span className="text-center">A</span>
                          <span className="text-center">{p.type === 'melee' ? 'WS' : 'BS'}</span>
                          <span className="text-center">S</span>
                          <span className="text-center">AP</span>
                          <span className="text-center">D</span>
                        </div>

                        <div className="px-2.5 py-2">
                          <div className="grid grid-cols-[1fr_repeat(6,2.1rem)] sm:grid-cols-[1fr_repeat(6,2.5rem)] gap-1 items-center">
                            <span className="font-warhammer text-xs sm:text-sm font-bold text-slate-100 leading-snug pr-1">
                              {p.count && p.count > 1 && !/^\d+x\s/i.test(p.name) ? `${p.count}x ${p.name}` : p.name}
                            </span>
                            <span className="text-center font-mono text-[11px] sm:text-xs font-medium text-slate-300">
                              {p.type === 'melee' ? 'Melee' : p.range || '24"'}
                            </span>
                            <span className="text-center font-mono text-xs sm:text-sm font-semibold text-slate-200">
                              {p.A || '1'}
                            </span>
                            <span className="text-center font-mono text-xs sm:text-sm font-semibold text-slate-100">
                              {p.type === 'melee' ? p.WS || '3+' : p.BS || '3+'}
                            </span>
                            <span className="text-center font-mono text-xs sm:text-sm font-bold text-sky-300">
                              {p.S || '4'}
                            </span>
                            <span className="text-center font-mono text-xs sm:text-sm font-semibold text-slate-200">
                              {p.AP || '0'}
                            </span>
                            <span className="text-center font-mono text-xs sm:text-sm font-bold text-sky-300">
                              {p.D || '1'}
                            </span>
                          </div>

                          {p.keywords && renderKeywordsWithTooltips(p.keywords)}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={idx} className="p-3 rounded-xl bg-slate-850 border border-slate-750">
                      <h4 className="font-warhammer font-bold text-sky-300 text-xs sm:text-sm mb-1.5">
                        {p.name}
                      </h4>
                      <FormattedText
                        text={p.description || ''}
                        className="text-slate-300 text-xs sm:text-sm font-sans"
                      />
                    </div>
                  );
                })
              ) : (
                <p className="text-slate-400 italic text-xs p-3 bg-slate-850 rounded-xl border border-slate-750">
                  Standard configuration option ({inspectingOption.name}).
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
