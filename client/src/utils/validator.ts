import {
  ArmyRoster,
  BattleSizeConfig,
  Datasheet,
  SelectedDetachment,
  SelectedUnit,
  UnitContext,
  ValidationIssue,
  ValidationResult,
  getUnitTotalPts,
  canUnitLeadBodyguard,
  isRetinueUnit,
  canRetinueAttachToBodyguard,
  isUnitEffectivelyBattleline,
  isUnitAllowedForChapter,
  getDatasheetEffectiveMaxPerArmy,
  isArmigerUnit,
  isWarDogUnit,
  isUnitEffectivelyCharacter,
  isTitanicUnit,
  isCrucibleUnit,
  isImperialKnightUnit,
  isChaosKnightUnit,
  isAgentsOfImperiumUnit,
  isDamnedUnit,
  hasUnitKeywordOrCategory,
  normalizeDetachmentName
} from '../types/roster';

export const BATTLE_SIZE_CONFIGS: Record<string, BattleSizeConfig> = {
  incursion: {
    name: 'Incursion',
    points: 1000,
    dp: 2,
    enhancements: 2,
    unitLimit: 2,
    battlelineLimit: 4
  },
  'strike-force': {
    name: 'Strike Force',
    points: 2000,
    dp: 3,
    enhancements: 4,
    unitLimit: 3,
    battlelineLimit: 6
  },
  onslaught: {
    name: 'Onslaught',
    points: 3000,
    dp: 4,
    enhancements: 6,
    unitLimit: 4,
    battlelineLimit: 8
  }
};

export const ASSIGNED_AGENTS_QUOTAS: Record<string, { retinue: number; character: number; requisitioned: number }> = {
  incursion: { retinue: 1, character: 1, requisitioned: 1 },
  'strike-force': { retinue: 2, character: 2, requisitioned: 1 },
  onslaught: { retinue: 3, character: 3, requisitioned: 2 }
};

export interface DatasheetLimitStatus {
  maxAllowed: number;
  inRosterCount: number;
  isMaxedOut: boolean;
  blockReason?: string;
  sharedLabel?: string;
  sharedCount?: number;
  sharedMax?: number;
}

export function getDatasheetRosterLimitStatus(
  datasheet: Datasheet,
  options: {
    units: SelectedUnit[];
    battleSize?: string;
    factionId?: string | null;
    factionName?: string | null;
    detachments?: SelectedDetachment[];
  }
): DatasheetLimitStatus {
  const battleSizeKey = (options.battleSize || 'strike-force').toLowerCase().replace(/\s+/g, '-');
  const limits = BATTLE_SIZE_CONFIGS[battleSizeKey] || BATTLE_SIZE_CONFIGS['strike-force'];
  const units = options.units || [];
  const context: UnitContext = {
    factionId: options.factionId,
    factionName: options.factionName,
    detachments: options.detachments
  };

  const inRosterCount = units.filter(
    u => u.datasheetId === datasheet.id || u.name === datasheet.name
  ).length;

  const effectiveMaxPerArmy = getDatasheetEffectiveMaxPerArmy(datasheet, context);
  const isEffectiveBattleline = isUnitEffectivelyBattleline(datasheet, context);
  const baseMax = effectiveMaxPerArmy
    ? effectiveMaxPerArmy
    : datasheet.isEpicHero
    ? 1
    : isEffectiveBattleline || datasheet.isDedicatedTransport
    ? limits.battlelineLimit
    : limits.unitLimit;

  let maxAllowed = baseMax;
  let blockReason: string | undefined;
  let sharedLabel: string | undefined;
  let sharedCount: number | undefined;
  let sharedMax: number | undefined;

  const factionIdLower = (options.factionId || '').toLowerCase();

  // 1. Onslaught-only Fortification restriction
  const isOnslaughtOnly = (datasheet.abilities || []).some(a =>
    /only include this fortification in your army in games of onslaught/i.test(a.description || '')
  );
  if (isOnslaughtOnly && battleSizeKey !== 'onslaught') {
    maxAllowed = 0;
    blockReason = 'Can only be included in Onslaught (3,000+ pts) battles';
  }

  // 2. Crucible keyword / ability cap (max 3 total Crucible units across all Crucible datasheets)
  if (!blockReason && isCrucibleUnit(datasheet)) {
    const crucibleCount = units.filter(u => isCrucibleUnit(u)).length;
    sharedLabel = 'Crucible';
    sharedCount = crucibleCount;
    sharedMax = 3;
    maxAllowed = Math.min(maxAllowed, 3);
    if (crucibleCount >= 3) {
      blockReason = `Crucible limit reached (${crucibleCount}/3 total Crucible units)`;
    }
  }

  // 3. Freeblades: Allied Imperial Knights in non-Imperial Knights Imperium armies
  if (!blockReason && datasheet.isAllied && isImperialKnightUnit(datasheet) && factionIdLower !== 'imperium-imperial-knights') {
    const alliedArmigerModels = units
      .filter(u => u.datasheet?.isAllied && isImperialKnightUnit(u) && isArmigerUnit(u))
      .reduce((sum, u) => sum + (u.modelsCount || 1), 0);
    const alliedTitanicIK = units.filter(
      u => u.datasheet?.isAllied && isImperialKnightUnit(u) && isTitanicUnit(u)
    ).length;

    if (isArmigerUnit(datasheet)) {
      sharedLabel = 'Allied Armiger';
      sharedCount = alliedArmigerModels;
      sharedMax = 3;
      maxAllowed = Math.min(maxAllowed, 3);
      if (alliedTitanicIK > 0) {
        blockReason = 'Freeblades: Cannot include Armigers alongside an allied Titanic Knight';
      } else if (alliedArmigerModels + (datasheet.minModels || 1) > 3) {
        blockReason = `Freeblades limit reached (${alliedArmigerModels}/3 Armiger models)`;
      }
    } else if (isTitanicUnit(datasheet)) {
      sharedLabel = 'Allied Titanic Knight';
      sharedCount = alliedTitanicIK;
      sharedMax = 1;
      maxAllowed = Math.min(maxAllowed, 1);
      if (alliedArmigerModels > 0) {
        blockReason = 'Freeblades: Cannot include a Titanic Knight alongside allied Armigers';
      } else if (alliedTitanicIK >= 1) {
        blockReason = 'Freeblades limit reached (1/1 allied Titanic Knight)';
      }
    }
  }

  // 4. Dreadblades: Allied Chaos Knights in non-Chaos Knights Chaos armies
  if (!blockReason && datasheet.isAllied && isChaosKnightUnit(datasheet) && factionIdLower !== 'chaos-chaos-knights') {
    const alliedWarDogModels = units
      .filter(u => u.datasheet?.isAllied && isChaosKnightUnit(u) && isWarDogUnit(u))
      .reduce((sum, u) => sum + (u.modelsCount || 1), 0);
    const alliedTitanicCK = units.filter(
      u => u.datasheet?.isAllied && isChaosKnightUnit(u) && isTitanicUnit(u)
    ).length;

    if (isWarDogUnit(datasheet)) {
      sharedLabel = 'Allied War Dog';
      sharedCount = alliedWarDogModels;
      sharedMax = 3;
      maxAllowed = Math.min(maxAllowed, 3);
      if (alliedTitanicCK > 0) {
        blockReason = 'Dreadblades: Cannot include War Dogs alongside an allied Titanic Chaos Knight';
      } else if (alliedWarDogModels + (datasheet.minModels || 1) > 3) {
        blockReason = `Dreadblades limit reached (${alliedWarDogModels}/3 War Dog models)`;
      }
    } else if (isTitanicUnit(datasheet)) {
      sharedLabel = 'Allied Titanic Knight';
      sharedCount = alliedTitanicCK;
      sharedMax = 1;
      maxAllowed = Math.min(maxAllowed, 1);
      if (alliedWarDogModels > 0) {
        blockReason = 'Dreadblades: Cannot include a Titanic Chaos Knight alongside allied War Dogs';
      } else if (alliedTitanicCK >= 1) {
        blockReason = 'Dreadblades limit reached (1/1 allied Titanic Chaos Knight)';
      }
    }
  }

  // 5. Assigned Agents: Allied Agents of the Imperium quotas
  if (!blockReason && datasheet.isAllied && isAgentsOfImperiumUnit(datasheet) && factionIdLower !== 'imperium-agents-of-the-imperium') {
    const agentQuotas = ASSIGNED_AGENTS_QUOTAS[battleSizeKey] || ASSIGNED_AGENTS_QUOTAS['strike-force'];
    const alliedAgents = units.filter(u => u.datasheet?.isAllied && isAgentsOfImperiumUnit(u));

    if (hasUnitKeywordOrCategory(datasheet, 'Retinue')) {
      const count = alliedAgents.filter(u => hasUnitKeywordOrCategory(u, 'Retinue')).length;
      sharedLabel = 'Retinue';
      sharedCount = count;
      sharedMax = agentQuotas.retinue;
      maxAllowed = Math.min(maxAllowed, agentQuotas.retinue);
      if (count >= agentQuotas.retinue) {
        blockReason = `Assigned Agents Retinue limit reached (${count}/${agentQuotas.retinue})`;
      }
    } else if (hasUnitKeywordOrCategory(datasheet, 'Requisitioned')) {
      const count = alliedAgents.filter(u => hasUnitKeywordOrCategory(u, 'Requisitioned')).length;
      sharedLabel = 'Requisitioned';
      sharedCount = count;
      sharedMax = agentQuotas.requisitioned;
      maxAllowed = Math.min(maxAllowed, agentQuotas.requisitioned);
      if (count >= agentQuotas.requisitioned) {
        blockReason = `Assigned Agents Requisitioned limit reached (${count}/${agentQuotas.requisitioned})`;
      }
    } else if (datasheet.isCharacter) {
      const count = alliedAgents.filter(
        u => u.isCharacter && !hasUnitKeywordOrCategory(u, 'Retinue') && !hasUnitKeywordOrCategory(u, 'Requisitioned')
      ).length;
      sharedLabel = 'Agents Character';
      sharedCount = count;
      sharedMax = agentQuotas.character;
      maxAllowed = Math.min(maxAllowed, agentQuotas.character);
      if (count >= agentQuotas.character) {
        blockReason = `Assigned Agents Character limit reached (${count}/${agentQuotas.character})`;
      }
    }
  }

  const isMaxedOut = inRosterCount >= maxAllowed || Boolean(blockReason);
  return {
    maxAllowed,
    inRosterCount,
    isMaxedOut,
    blockReason,
    sharedLabel,
    sharedCount,
    sharedMax
  };
}

export const CATALOGUE_ID_TO_FACTION_SLUG: Record<string, { slug: string; name: string }> = {
  '34a5-8c7e-f468-82d1': { slug: 'aeldari-craftworlds', name: 'Aeldari' },
  '38de-521f-1ce0-44a0': { slug: 'aeldari-drukhari', name: 'Drukhari' },
  'd265-877b-e03d-30ca': { slug: 'chaos-chaos-daemons', name: 'Chaos Daemons' },
  '46d8-abc8-ef3a-9f85': { slug: 'chaos-chaos-knights', name: 'Chaos Knights' },
  'c8da-e875-58f7-f6d6': { slug: 'chaos-chaos-space-marines', name: 'Chaos Space Marines' },
  '5108-f98-63c2-53cb': { slug: 'chaos-death-guard', name: 'Death Guard' },
  '03fe-a162-4c02-f07b': { slug: 'chaos-emperor-s-children', name: "Emperor's Children" },
  '1069-10ff-3ba9-873b': { slug: 'chaos-thousand-sons', name: 'Thousand Sons' },
  '880c-c7e-4a43-a0c1': { slug: 'chaos-titanicus-traitoris', name: 'Titanicus Traitoris' },
  'df9a-59b2-f464-59ad': { slug: 'chaos-world-eaters', name: 'World Eaters' },
  '3bdf-a114-5035-c6ac': { slug: 'genestealer-cults', name: 'Genestealer Cults' },
  'b39e-4401-8f3e-fdf7': { slug: 'imperium-adepta-sororitas', name: 'Adepta Sororitas' },
  '1f19-6509-d906-ca10': { slug: 'imperium-adeptus-custodes', name: 'Adeptus Custodes' },
  '77b9-2f66-3f9b-5cf3': { slug: 'imperium-adeptus-mechanicus', name: 'Adeptus Mechanicus' },
  'bdc0-c0d-72d7-87e2': { slug: 'imperium-adeptus-titanicus', name: 'Adeptus Titanicus' },
  'b00-cd86-4b4c-97ba': { slug: 'imperium-agents-of-the-imperium', name: 'Agents of the Imperium' },
  'b0ae-12a5-c84-ea45': { slug: 'imperium-astra-militarum', name: 'Astra Militarum' },
  '36d3-36bc-68dd-40ac': { slug: 'imperium-black-templars', name: 'Black Templars' },
  '4ef9-15ce-e3e6-36de': { slug: 'imperium-blood-angels', name: 'Blood Angels' },
  '470a-6daa-9014-12df': { slug: 'imperium-dark-angels', name: 'Dark Angels' },
  'f89b-84e0-6e3b-f1e2': { slug: 'imperium-deathwatch', name: 'Deathwatch' },
  '50c4-3e83-fe54-97c4': { slug: 'imperium-grey-knights', name: 'Grey Knights' },
  '5d6e-fd3-330a-11dd': { slug: 'imperium-imperial-fists', name: 'Imperial Fists' },
  '25dd-7aa0-6bf4-f2d5': { slug: 'imperium-imperial-knights', name: 'Imperial Knights' },
  'f27e-18c0-b73e-748e': { slug: 'imperium-iron-hands', name: 'Iron Hands' },
  '6e59-e1ee-47ad-6ce5': { slug: 'imperium-raven-guard', name: 'Raven Guard' },
  '2261-79a5-19d9-1668': { slug: 'imperium-salamanders', name: 'Salamanders' },
  'e0af-67df-9d63-8fb7': { slug: 'imperium-space-marines', name: 'Space Marines' },
  '94bb-3284-ee14-57a1': { slug: 'imperium-space-wolves', name: 'Space Wolves' },
  '4029-9237-e8db-af55': { slug: 'imperium-ultramarines', name: 'Ultramarines' },
  '67c1-fc13-f9a1-cbbf': { slug: 'imperium-white-scars', name: 'White Scars' },
  'f616-3f08-ee8e-3349': { slug: 'leagues-of-votann', name: 'Leagues of Votann' },
  'b654-a18a-ea1-3bf2': { slug: 'necrons', name: 'Necrons' },
  'a55f-b7b3-6c65-a05f': { slug: 'orks', name: 'Orks' },
  'd81a-61dd-6d27-a3ce': { slug: 't-au-empire', name: "T'au Empire" },
  'b984-7317-81cc-20f': { slug: 'tyranids', name: 'Tyranids' }
};

export function validateClientRoster(roster: ArmyRoster): ValidationResult {
  const issues: ValidationIssue[] = [];
  const battleSizeKey = (roster.battleSize || 'strike-force').toLowerCase().replace(/\s+/g, '-');
  const limits = BATTLE_SIZE_CONFIGS[battleSizeKey] || BATTLE_SIZE_CONFIGS['strike-force'];
  const effectivePointsLimit =
    roster.customPointsLimit && roster.customPointsLimit > 0
      ? roster.customPointsLimit
      : limits.points;

  const units = roster.units || [];
  const detachments = roster.detachments || [];

  // 1. Calculate Total Points
  let totalPoints = 0;
  for (const u of units) {
    totalPoints += getUnitTotalPts(u, units);
  }

  if (totalPoints > effectivePointsLimit) {
    issues.push({
      id: 'points-limit',
      severity: 'error',
      title: 'Points Budget Exceeded',
      message: `Total army points (${totalPoints} pts) exceeds the ${roster.customPointsLimit ? 'custom' : limits.name} limit of ${effectivePointsLimit} pts.`
    });
  }

  // 2. Detachment Points (DP) Budget
  let totalDP = 0;
  for (const d of detachments) {
    totalDP += Number(d.dpCost || 0);
  }

  // Incursion 3DP exception (Section 25.04)
  const isIncursion3DPException = limits.dp === 2 && detachments.length === 1 && totalDP === 3;

  if (totalDP > limits.dp && !isIncursion3DPException) {
    issues.push({
      id: 'dp-limit',
      severity: 'error',
      title: 'Detachment Points Exceeded',
      message: `Total Detachment Points (${totalDP} DP) exceeds the ${limits.name} budget (${limits.dp} DP).`
    });
  }

  // 3. Detachment Tag & Mutual Exclusion Check
  const seenTags = new Map<string, string>();
  const normTag = (t: string) => {
    const u = t.trim().toUpperCase();
    return u === 'AUXILIARIES' ? 'AUXILIARY' : u;
  };
  for (let i = 0; i < detachments.length; i++) {
    const d = detachments[i];
    const exclusiveTags = ((d.constraints && d.constraints.exclusiveTags) || []).map(normTag);
    const allTags = new Set([...(d.tags || []).map(normTag), ...exclusiveTags]);

    for (const upperTag of allTags) {
      const isExclHere = exclusiveTags.includes(upperTag);
      const prevConflict = detachments.slice(0, i).find(prev => {
        const prevExcl = ((prev.constraints && prev.constraints.exclusiveTags) || []).map(normTag);
        const prevAll = new Set([...(prev.tags || []).map(normTag), ...prevExcl]);
        return (isExclHere && prevAll.has(upperTag)) || (prevExcl.includes(upperTag) && allTags.has(upperTag));
      });
      if (prevConflict && !seenTags.has(upperTag)) {
        seenTags.set(upperTag, d.name);
        issues.push({
          id: `tag-conflict-${upperTag}`,
          severity: 'error',
          title: `Detachment Conflict: [${upperTag}]`,
          message: `'${d.name}' has the ${upperTag} tag and cannot be taken with '${prevConflict.name}'.`
        });
      }
    }
  }

  // 4. Detachment Duplication Check
  const detachmentCounts: Record<string, number> = {};
  for (const d of detachments) {
    detachmentCounts[d.name] = (detachmentCounts[d.name] || 0) + 1;
    if (detachmentCounts[d.name] > 1) {
      issues.push({
        id: `duplicate-detachment-${d.name}`,
        severity: 'error',
        title: 'Duplicate Detachment',
        message: `Detachment '${d.name}' cannot be selected more than once.`
      });
    }
  }

  // 5. Detachment Faction / Chapter Restriction Check
  for (const d of detachments) {
    if (d.constraints?.requiredPrimaryCatalogue) {
      const requiredCat = d.constraints.requiredPrimaryCatalogue;
      const targetFaction = CATALOGUE_ID_TO_FACTION_SLUG[requiredCat];
      const targetSlug = targetFaction ? targetFaction.slug : requiredCat;
      const targetName = targetFaction ? targetFaction.name.toLowerCase() : '';

      const rosterSubFactionName = (roster.subFactionName || '').toLowerCase();
      const rosterFactionName = (roster.factionName || '').toLowerCase();

      const isMatchingCat =
        roster.subFactionId === targetSlug ||
        roster.factionId === targetSlug ||
        roster.subFactionId === requiredCat ||
        roster.factionId === requiredCat ||
        (targetName && (rosterSubFactionName.includes(targetName) || targetName.includes(rosterSubFactionName))) ||
        (targetName && (rosterFactionName.includes(targetName) || targetName.includes(rosterFactionName)));

      if (!isMatchingCat) {
        issues.push({
          id: `detachment-invalid-subfaction-${d.name}`,
          severity: 'error',
          title: 'Invalid Detachment for Sub-Faction',
          message: `'${d.name}' is exclusive to ${targetFaction ? targetFaction.name : 'its specific sub-faction'} and cannot be taken by ${roster.subFactionName || roster.factionName}.`
        });
      }
    }
  }

  // 6. Warlord Check
  const factionIdLower = (roster.factionId || '').toLowerCase();
  const warlords = units.filter(u => u.isWarlord);
  if (warlords.length === 0) {
    issues.push({
      id: 'no-warlord',
      severity: 'error',
      title: 'No Warlord Designated',
      message: 'You must designate exactly one CHARACTER model in your army as your Warlord.'
    });
  } else if (warlords.length > 1) {
    issues.push({
      id: 'multiple-warlords',
      severity: 'error',
      title: 'Multiple Warlords',
      message: `You have appointed ${warlords.length} Warlords (${warlords.map(w => w.name).join(', ')}). Exactly one is allowed.`
    });
  }
  const allowNonCharWarlord =
    factionIdLower === 'chaos-titanicus-traitoris' ||
    factionIdLower === 'imperium-adeptus-titanicus';
  if (!allowNonCharWarlord) {
    for (const w of warlords) {
      if (!isUnitEffectivelyCharacter(w, detachments) && !w.datasheet?.hasCharacterModel) {
        issues.push({
          id: `non-character-warlord-${w.instanceId}`,
          severity: 'error',
          title: `Invalid Warlord: ${w.name}`,
          message: `'${w.name}' cannot be your Warlord because it does not have the CHARACTER keyword.`,
          unitInstanceId: w.instanceId
        });
      }
    }
  }

  // 6. Datasheet Duplication Limits
  const datasheetCounts: Record<string, number> = {};
  const epicHeroSeen = new Set<string>();

  for (const u of units) {
    const name = u.name;
    datasheetCounts[name] = (datasheetCounts[name] || 0) + 1;

    if (u.isEpicHero) {
      if (epicHeroSeen.has(name)) {
        issues.push({
          id: `duplicate-epic-hero-${name}`,
          severity: 'error',
          title: `Duplicate Epic Hero: ${name}`,
          message: `Your army cannot include more than one instance of the Epic Hero '${name}'.`,
          unitInstanceId: u.instanceId
        });
      }
      epicHeroSeen.add(name);
    } else {
      const effectiveMaxPerArmy = getDatasheetEffectiveMaxPerArmy(u.datasheet, roster);
      const maxAllowed = effectiveMaxPerArmy
        ? effectiveMaxPerArmy
        : (isUnitEffectivelyBattleline(u, roster) || u.isDedicatedTransport) ? limits.battlelineLimit : limits.unitLimit;
      if (datasheetCounts[name] > maxAllowed) {
        issues.push({
          id: `unit-limit-${name}`,
          severity: 'error',
          title: `Datasheet Limit Exceeded: ${name}`,
          message: effectiveMaxPerArmy
            ? `Included ${datasheetCounts[name]} copies of '${name}', exceeding the limit of ${maxAllowed} per army.`
            : `Included ${datasheetCounts[name]} copies of '${name}', exceeding the ${limits.name} limit of ${maxAllowed}.`,
          unitInstanceId: u.instanceId
        });
      }
    }
  }

  // 7. Support Units Attachment Check (11e rule)
  for (const u of units) {
    if (u.isSupport && !u.attachedToBodyguardId) {
      issues.push({
        id: `unattached-support-${u.instanceId}`,
        severity: 'error',
        title: `Unattached Support Unit: ${u.name}`,
        message: `In 11th Edition, every SUPPORT unit must be attached to an eligible Bodyguard unit.`,
        unitInstanceId: u.instanceId
      });
    }
  }

  // 8. Bodyguard Slot Limits (1 Leader + 1 Support + 1 Retinue max) & Attachment Eligibility
  const bodyguardSlots: Record<string, { leaders: number; supports: number; retinues: number }> = {};
  const characterBodyguards: Record<string, Set<string>> = {};
  const recordCharacterAssignment = (charId: string | undefined, bgId: string) => {
    if (!charId) return;
    if (!characterBodyguards[charId]) characterBodyguards[charId] = new Set<string>();
    characterBodyguards[charId].add(bgId);
  };

  for (const u of units) {
    recordCharacterAssignment(u.attachedLeaderId, u.instanceId);
    recordCharacterAssignment(u.attachedSupportId, u.instanceId);
    recordCharacterAssignment(u.attachedRetinueId, u.instanceId);

    if (u.attachedToBodyguardId) {
      const bgId = u.attachedToBodyguardId;
      recordCharacterAssignment(u.instanceId, bgId);
      bodyguardSlots[bgId] = bodyguardSlots[bgId] || { leaders: 0, supports: 0, retinues: 0 };
      const uIsRetinue = isRetinueUnit(u);
      if (uIsRetinue) bodyguardSlots[bgId].retinues += 1;
      else if (u.isLeader) bodyguardSlots[bgId].leaders += 1;
      else if (u.isSupport) bodyguardSlots[bgId].supports += 1;

      const bgUnit = units.find(x => x.instanceId === bgId);
      if (bgUnit) {
        if (uIsRetinue && !canRetinueAttachToBodyguard(u, bgUnit, units)) {
          issues.push({
            id: `ineligible-retinue-${u.instanceId}`,
            severity: 'error',
            title: `Ineligible Retinue Attachment: ${u.name}`,
            message: `'${u.name}' can only join a unit being led by a CRYPTEK model.`,
            unitInstanceId: u.instanceId
          });
        } else if (!uIsRetinue && !canUnitLeadBodyguard(u, bgUnit)) {
          issues.push({
            id: `ineligible-attachment-${u.instanceId}`,
            severity: 'error',
            title: `Ineligible Attachment: ${u.name}`,
            message: `'${u.name}' cannot currently attach to '${bgUnit.name}'.`,
            unitInstanceId: u.instanceId
          });
        }
      }
    }
  }

  for (const [charId, bgSet] of Object.entries(characterBodyguards)) {
    if (bgSet.size > 1) {
      const charUnit = units.find(u => u.instanceId === charId);
      if (charUnit) {
        issues.push({
          id: `multi-attached-${charId}`,
          severity: 'error',
          title: `Attached to Multiple Units: ${charUnit.name}`,
          message: `'${charUnit.name}' is attached to ${bgSet.size} units (maximum 1 permitted).`,
          unitInstanceId: charId
        });
      }
    }
  }

  for (const [bgId, att] of Object.entries(bodyguardSlots)) {
    const bgUnit = units.find(u => u.instanceId === bgId);
    const bgName = bgUnit ? bgUnit.name : 'Bodyguard unit';
    if (att.leaders > 1) {
      issues.push({
        id: `excess-leaders-${bgId}`,
        severity: 'error',
        title: `Excess Leaders on ${bgName}`,
        message: `'${bgName}' has ${att.leaders} Leader units attached (maximum 1 permitted).`,
        unitInstanceId: bgId
      });
    }
    if (att.supports > 1) {
      issues.push({
        id: `excess-supports-${bgId}`,
        severity: 'error',
        title: `Excess Support Units on ${bgName}`,
        message: `'${bgName}' has ${att.supports} Support units attached (maximum 1 permitted).`,
        unitInstanceId: bgId
      });
    }
    if (att.retinues > 1) {
      issues.push({
        id: `excess-retinues-${bgId}`,
        severity: 'error',
        title: `Excess Retinue Units on ${bgName}`,
        message: `'${bgName}' has ${att.retinues} Retinue units joined (maximum 1 Cryptothralls or Canoptek Tomb Crawlers permitted).`,
        unitInstanceId: bgId
      });
    }
  }

  // 9. Enhancements Quota & Uniqueness
  const enhancementCounts: Record<string, number> = {};
  let standardEnhancementCount = 0;

  for (const u of units) {
    if (u.enhancement) {
      const enh = u.enhancement;
      const isUpgrade = !!enh.isUpgrade;

      enhancementCounts[enh.name] = (enhancementCounts[enh.name] || 0) + 1;

      if (!isUpgrade) {
        standardEnhancementCount += 1;
        if (enhancementCounts[enh.name] > 1) {
          issues.push({
            id: `duplicate-enhancement-${enh.name}`,
            severity: 'error',
            title: `Duplicate Enhancement: ${enh.name}`,
            message: `Your army cannot include more than one copy of '${enh.name}'.`,
            unitInstanceId: u.instanceId
          });
        }
        if (u.isEpicHero) {
          issues.push({
            id: `epic-hero-enhancement-${u.name}`,
            severity: 'error',
            title: `Invalid Enhancement on ${u.name}`,
            message: `Epic Heroes cannot be given enhancements.`,
            unitInstanceId: u.instanceId
          });
        }
        if (isCrucibleUnit(u)) {
          issues.push({
            id: `crucible-enhancement-${u.instanceId}`,
            severity: 'error',
            title: `Invalid Enhancement on ${u.name}`,
            message: `Crucible characters cannot be given enhancements.`,
            unitInstanceId: u.instanceId
          });
        }
        const requiresCharacter = !enh.requiredKeywords || enh.requiredKeywords.some(k => k.toLowerCase() === 'character');
        if (requiresCharacter && !isUnitEffectivelyCharacter(u, detachments) && !u.datasheet?.hasCharacterModel) {
          issues.push({
            id: `non-character-enhancement-${u.name}`,
            severity: 'error',
            title: `Invalid Enhancement on ${u.name}`,
            message: `Only CHARACTER units can take standard enhancements.`,
            unitInstanceId: u.instanceId
          });
        }
      } else {
        if (enhancementCounts[enh.name] === 1) {
          standardEnhancementCount += 1;
        }
        if (enhancementCounts[enh.name] > 3) {
          issues.push({
            id: `excess-upgrades-${enh.name}`,
            severity: 'error',
            title: `Upgrade Limit Exceeded: ${enh.name}`,
            message: `You can include at most 3 copies of '${enh.name}' in your army.`,
            unitInstanceId: u.instanceId
          });
        }
      }
    }
  }

  if (standardEnhancementCount > limits.enhancements) {
    issues.push({
      id: 'enhancement-quota',
      severity: 'error',
      title: 'Enhancement Limit Exceeded',
      message: `Selected ${standardEnhancementCount} enhancements, exceeding the ${limits.name} limit of ${limits.enhancements}.`
    });
  }

  // 10. Attached Unit Enhancement Cap
  for (const u of units) {
    if (u.attachedToBodyguardId && u.enhancement) {
      const bgUnit = units.find(x => x.instanceId === u.attachedToBodyguardId);
      if (bgUnit && bgUnit.enhancement) {
        issues.push({
          id: `attached-unit-multiple-enhancements-${u.instanceId}`,
          severity: 'error',
          title: 'Multiple Enhancements in Attached Unit',
          message: `Both '${u.name}' and '${bgUnit.name}' have an enhancement. An attached unit cannot have more than one enhancement in total.`,
          unitInstanceId: u.instanceId
        });
      }
    }
  }

  // 11. Faction / Sub-Faction Unit Eligibility Check
  for (const u of units) {
    if (roster.factionId && !isUnitAllowedForChapter(u, roster.factionId, roster.subFactionName)) {
      issues.push({
        id: `ineligible-faction-unit-${u.instanceId}`,
        severity: 'error',
        title: `Invalid Unit for Faction: ${u.name}`,
        message: `'${u.name}' is not eligible for a ${roster.subFactionName || roster.factionName} army.`,
        unitInstanceId: u.instanceId
      });
    }
  }

  // 12. Dedicated Transport Embarkation Check (Warning)
  for (const u of units) {
    if (u.isDedicatedTransport && (!u.embarkedUnitIds || u.embarkedUnitIds.length === 0)) {
      issues.push({
        id: `empty-dedicated-transport-${u.instanceId}`,
        severity: 'warning',
        title: `Empty Dedicated Transport: ${u.name}`,
        message: `'${u.name}' must start the battle with a friendly unit embarked within it, or it will be destroyed.`,
        unitInstanceId: u.instanceId
      });
    }
  }

  // 13. Keyword, Allied Quota & Detachment Unit Restrictions
  const detNames = detachments.map(d => normalizeDetachmentName(d.name));

  // 13a. Onslaught-only Fortifications
  if (battleSizeKey !== 'onslaught') {
    for (const u of units) {
      const isOnslaughtOnly = (u.datasheet?.abilities || []).some(a =>
        /only include this fortification in your army in games of onslaught/i.test(a.description || '')
      );
      if (isOnslaughtOnly) {
        issues.push({
          id: `onslaught-only-${u.instanceId}`,
          severity: 'error',
          title: `Onslaught-Only Unit: ${u.name}`,
          message: `'${u.name}' can only be included in games of Onslaught size or greater.`,
          unitInstanceId: u.instanceId
        });
      }
    }
  }

  // 13b. Crucible Keyword Limit (max 3 total Crucible units)
  const crucibleUnits = units.filter(u => isCrucibleUnit(u));
  if (crucibleUnits.length > 3) {
    issues.push({
      id: 'crucible-keyword-limit',
      severity: 'error',
      title: 'Crucible Unit Limit Exceeded',
      message: `Included ${crucibleUnits.length} Crucible units, exceeding the maximum of 3 Crucible units per army.`
    });
  }

  // 13c. Freeblades (Allied Imperial Knights in non-Imperial Knights Imperium armies)
  if (factionIdLower !== 'imperium-imperial-knights') {
    const alliedArmigers = units.filter(
      u => u.datasheet?.isAllied && isImperialKnightUnit(u) && isArmigerUnit(u)
    );
    const alliedArmigerModels = alliedArmigers.reduce((sum, u) => sum + (u.modelsCount || 1), 0);
    const alliedTitanicIK = units.filter(
      u => u.datasheet?.isAllied && isImperialKnightUnit(u) && isTitanicUnit(u)
    );
    if (alliedTitanicIK.length > 0 && alliedArmigers.length > 0) {
      issues.push({
        id: 'freeblades-mutual-exclusion',
        severity: 'error',
        title: 'Freeblades Restriction Violated',
        message: `You can include either 1 TITANIC Imperial Knight OR up to 3 ARMIGER models as Freeblade allies, not both.`
      });
    } else if (alliedArmigerModels > 3) {
      issues.push({
        id: 'freeblades-armiger-limit',
        severity: 'error',
        title: 'Freeblades Armiger Limit Exceeded',
        message: `Included ${alliedArmigerModels} allied ARMIGER models, exceeding the Freeblades maximum of 3 ARMIGER models.`
      });
    } else if (alliedTitanicIK.length > 1) {
      issues.push({
        id: 'freeblades-titanic-limit',
        severity: 'error',
        title: 'Freeblades Titanic Knight Limit Exceeded',
        message: `Included ${alliedTitanicIK.length} allied TITANIC Imperial Knights, exceeding the Freeblades maximum of 1.`
      });
    }
  }

  // 13d. Dreadblades (Allied Chaos Knights in non-Chaos Knights Chaos armies)
  if (factionIdLower !== 'chaos-chaos-knights') {
    const alliedWarDogs = units.filter(
      u => u.datasheet?.isAllied && isChaosKnightUnit(u) && isWarDogUnit(u)
    );
    const alliedWarDogModels = alliedWarDogs.reduce((sum, u) => sum + (u.modelsCount || 1), 0);
    const alliedTitanicCK = units.filter(
      u => u.datasheet?.isAllied && isChaosKnightUnit(u) && isTitanicUnit(u)
    );
    if (alliedTitanicCK.length > 0 && alliedWarDogs.length > 0) {
      issues.push({
        id: 'dreadblades-mutual-exclusion',
        severity: 'error',
        title: 'Dreadblades Restriction Violated',
        message: `You can include either 1 TITANIC Chaos Knight OR up to 3 WAR DOG models as Dreadblade allies, not both.`
      });
    } else if (alliedWarDogModels > 3) {
      issues.push({
        id: 'dreadblades-wardog-limit',
        severity: 'error',
        title: 'Dreadblades War Dog Limit Exceeded',
        message: `Included ${alliedWarDogModels} allied WAR DOG models, exceeding the Dreadblades maximum of 3 WAR DOG models.`
      });
    } else if (alliedTitanicCK.length > 1) {
      issues.push({
        id: 'dreadblades-titanic-limit',
        severity: 'error',
        title: 'Dreadblades Titanic Knight Limit Exceeded',
        message: `Included ${alliedTitanicCK.length} allied TITANIC Chaos Knights, exceeding the Dreadblades maximum of 1.`
      });
    }
  }

  // 13e. Assigned Agents (Allied Agents of the Imperium quotas)
  if (factionIdLower !== 'imperium-agents-of-the-imperium') {
    const agentQuotas = ASSIGNED_AGENTS_QUOTAS[battleSizeKey] || ASSIGNED_AGENTS_QUOTAS['strike-force'];
    const alliedAgents = units.filter(u => u.datasheet?.isAllied && isAgentsOfImperiumUnit(u));
    const retinueCount = alliedAgents.filter(u => hasUnitKeywordOrCategory(u, 'Retinue')).length;
    const reqCount = alliedAgents.filter(u => hasUnitKeywordOrCategory(u, 'Requisitioned')).length;
    const charCount = alliedAgents.filter(
      u => u.isCharacter && !hasUnitKeywordOrCategory(u, 'Retinue') && !hasUnitKeywordOrCategory(u, 'Requisitioned')
    ).length;

    if (retinueCount > agentQuotas.retinue) {
      issues.push({
        id: 'assigned-agents-retinue-limit',
        severity: 'error',
        title: 'Assigned Agents Retinue Limit Exceeded',
        message: `Included ${retinueCount} allied RETINUE units, exceeding the ${limits.name} limit of ${agentQuotas.retinue}.`
      });
    }
    if (charCount > agentQuotas.character) {
      issues.push({
        id: 'assigned-agents-character-limit',
        severity: 'error',
        title: 'Assigned Agents Character Limit Exceeded',
        message: `Included ${charCount} allied Agents CHARACTER units, exceeding the ${limits.name} limit of ${agentQuotas.character}.`
      });
    }
    if (reqCount > agentQuotas.requisitioned) {
      issues.push({
        id: 'assigned-agents-requisitioned-limit',
        severity: 'error',
        title: 'Assigned Agents Requisitioned Limit Exceeded',
        message: `Included ${reqCount} allied REQUISITIONED units, exceeding the ${limits.name} limit of ${agentQuotas.requisitioned}.`
      });
    }
  }

  // 13f. Detachment-Specific Allied & Minimum Unit Rules
  if (factionIdLower === 'imperium-imperial-knights') {
    const admechUnits = units.filter(
      u => (u.datasheet?.factionKeywords || []).some(fk => fk.toLowerCase() === 'adeptus mechanicus')
    );
    if (admechUnits.length > 0) {
      if (!detNames.includes('questor forgepact')) {
        issues.push({
          id: 'mechanicus-allies-detachment',
          severity: 'error',
          title: 'Questor Forgepact Required',
          message: `Adeptus Mechanicus units can only be included in an Imperial Knights army when using the 'Questor Forgepact' detachment.`
        });
      } else {
        const admechPts = admechUnits.reduce((sum, u) => sum + getUnitTotalPts(u, units), 0);
        if (admechPts > 500) {
          issues.push({
            id: 'mechanicus-allies-points',
            severity: 'error',
            title: 'Mechanicus Allies Limit Exceeded',
            message: `Combined Adeptus Mechanicus allies (${admechPts} pts) exceed the Questor Forgepact maximum of 500 pts.`
          });
        }
      }
    }
  }

  if (factionIdLower === 'chaos-chaos-knights') {
    const damnedUnits = units.filter(u => isDamnedUnit(u));
    if (damnedUnits.length > 0) {
      if (!detNames.includes('iconoclast fiefdom')) {
        issues.push({
          id: 'damned-allies-detachment',
          severity: 'error',
          title: 'Iconoclast Fiefdom Required',
          message: `DAMNED units can only be included in a Chaos Knights army when using the 'Iconoclast Fiefdom' detachment.`
        });
      } else {
        const damnedPts = damnedUnits.reduce((sum, u) => sum + getUnitTotalPts(u, units), 0);
        if (damnedPts > 500) {
          issues.push({
            id: 'damned-allies-points',
            severity: 'error',
            title: 'Wretched Thralls Limit Exceeded',
            message: `Combined DAMNED units (${damnedPts} pts) exceed the Iconoclast Fiefdom maximum of 500 pts.`
          });
        }
      }
    }
    if (detNames.includes('houndpack lance')) {
      const warDogUnits = units.filter(u => isWarDogUnit(u)).length;
      if (warDogUnits < 3) {
        issues.push({
          id: 'houndpack-lance-min-wardogs',
          severity: 'error',
          title: 'Houndpack Lance Minimum War Dogs',
          message: `Houndpack Lance requires at least 3 WAR DOG units (currently ${warDogUnits}).`
        });
      }
      const houndpackChars = units.filter(u => isWarDogUnit(u) && u.isHoundpackCharacter);
      if (houndpackChars.length < 3) {
        issues.push({
          id: 'houndpack-lance-min-characters',
          severity: 'error',
          title: 'Houndpack Lance Characters Required',
          message: `Houndpack Lance requires marking 3 WAR DOG units as CHARACTER (currently ${houndpackChars.length}/3).`
        });
      } else if (houndpackChars.length > 3) {
        issues.push({
          id: 'houndpack-lance-max-characters',
          severity: 'error',
          title: 'Houndpack Lance Character Limit Exceeded',
          message: `Houndpack Lance allows designating at most 3 WAR DOG units as CHARACTER (currently ${houndpackChars.length}).`
        });
      }
    }
  }

  if (factionIdLower === 'genestealer-cults') {
    const broodCap = battleSizeKey === 'incursion' ? 500 : battleSizeKey === 'onslaught' ? 1500 : 1000;
    const amUnits = units.filter(
      u => (u.datasheet?.factionKeywords || []).some(fk => fk.toLowerCase() === 'astra militarum')
    );
    if (amUnits.length > 0) {
      const amPts = amUnits.reduce((sum, u) => sum + getUnitTotalPts(u, units), 0);
      if (!detNames.includes('brood brother auxilia')) {
        issues.push({
          id: 'brood-brothers-detachment',
          severity: 'error',
          title: 'Brood Brother Auxilia Required',
          message: `Astra Militarum units can only be included when using the 'Brood Brother Auxilia' detachment.`
        });
      } else if (amPts > broodCap) {
        issues.push({
          id: 'brood-brothers-points',
          severity: 'error',
          title: 'Brood Brothers Points Limit Exceeded',
          message: `Combined Astra Militarum units (${amPts} pts) exceed the ${limits.name} Brood Brothers cap of ${broodCap} pts.`
        });
      }
    }
    const tyrUnits = units.filter(
      u => (u.datasheet?.factionKeywords || []).some(fk => fk.toLowerCase() === 'tyranids')
    );
    if (tyrUnits.length > 0) {
      const tyrPts = tyrUnits.reduce((sum, u) => sum + getUnitTotalPts(u, units), 0);
      if (!detNames.includes('final day')) {
        issues.push({
          id: 'final-day-detachment',
          severity: 'error',
          title: 'Final Day Detachment Required',
          message: `Tyranids units can only be included when using the 'Final Day' detachment.`
        });
      } else if (tyrPts > broodCap) {
        issues.push({
          id: 'final-day-points',
          severity: 'error',
          title: 'Final Day Points Limit Exceeded',
          message: `Combined Tyranids units (${tyrPts} pts) exceed the ${limits.name} Final Day cap of ${broodCap} pts.`
        });
      }
    }
  }

  // Validate cross-group unitMax wargear limits (e.g. max 2 fusion blasters per Stealth unit)
  for (const u of units) {
    const groups = u.datasheet?.wargearGroups;
    if (!groups || groups.length === 0) continue;
    const unitMaxCounts: Record<string, { count: number; max: number }> = {};
    for (const g of groups) {
      const selIds = u.selectedOptions?.[g.id] ?? g.defaultOptionIds ?? [];
      for (const optId of selIds) {
        const opt = g.options.find(o => o.id === optId);
        if (opt?.unitMax) {
          if (!unitMaxCounts[opt.unitMax.key]) {
            unitMaxCounts[opt.unitMax.key] = { count: 0, max: opt.unitMax.max };
          }
          unitMaxCounts[opt.unitMax.key].count += 1;
        }
      }
    }
    for (const [key, info] of Object.entries(unitMaxCounts)) {
      if (info.count > info.max) {
        issues.push({
          id: `unit-wargear-max-${u.instanceId}-${key}`,
          severity: 'error',
          title: 'Wargear Limit Exceeded',
          message: `${u.name} has ${info.count} '${key.replace(/-/g, ' ')}' selections, exceeding the unit maximum of ${info.max}.`,
          unitInstanceId: u.instanceId
        });
      }
    }
  }

  return {
    isValid: issues.filter(i => i.severity === 'error').length === 0,
    errorsCount: issues.filter(i => i.severity === 'error').length,
    warningsCount: issues.filter(i => i.severity === 'warning').length,
    totalPoints,
    pointsLimit: effectivePointsLimit,
    totalDP,
    dpLimit: limits.dp,
    enhancementCount: standardEnhancementCount,
    enhancementLimit: limits.enhancements,
    issues
  };
}

