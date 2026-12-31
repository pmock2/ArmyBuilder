import type { AppTheme } from '../utils/themeStorage';

export type BattleSize = 'incursion' | 'strike-force' | 'onslaught';

export interface BattleSizeConfig {
  name: string;
  points: number;
  dp: number;
  enhancements: number;
  unitLimit: number;
  battlelineLimit: number;
}

export interface UnitStatProfile {
  name: string;
  M: string;
  T: string;
  Sv: string;
  InSv: string;
  W: string;
  Ld: string;
  OC: string;
  Base: string;
}

export interface WeaponProfile {
  name: string;
  range: string;
  A: string;
  BS?: string;
  WS?: string;
  S: string;
  AP: string;
  D: string;
  keywords: string;
}

export interface Ability {
  name: string;
  description: string;
}

export interface CostTier {
  models: number;
  cost: number;
}

export interface DuplicatePenaltyTier {
  afterCount: number;
  penalty: number;
}

export interface WargearProfile {
  name: string;
  type: 'ranged' | 'melee' | 'ability';
  count?: number;
  range?: string;
  A?: string;
  BS?: string;
  WS?: string;
  S?: string;
  AP?: string;
  D?: string;
  keywords?: string;
  description?: string;
}

export interface StatModifier {
  target: 'unit' | 'ranged' | 'melee';
  stat: 'M' | 'T' | 'Sv' | 'W' | 'Ld' | 'OC' | 'InSv' | 'A' | 'BS' | 'WS' | 'S' | 'AP' | 'D' | 'keywords' | 'range';
  type: 'increment' | 'decrement' | 'set' | 'append';
  value: number | string;
  requiredWeaponKeyword?: string;
}

export interface WargearOption {
  id: string;
  name: string;
  maxCount?: number;
  pts?: number;
  unitMax?: {
    key: string;
    max: number;
  };
  profiles: WargearProfile[];
  statModifiers?: StatModifier[];
}

export interface WargearSubGroupLimit {
  id: string;
  name: string;
  max: number;
  optionIds: string[];
}

export interface WargearGroup {
  id: string;
  name: string;
  min: number;
  max: number;
  isExclusive: boolean;
  perModel?: boolean;
  requiresOption?: {
    groupId: string;
    optionId: string;
  };
  subGroupLimits?: WargearSubGroupLimit[];
  defaultOptionIds: string[];
  options: WargearOption[];
}

export interface Datasheet {
  id: string;
  name: string;
  primaryCategory: string;
  categories: string[];
  keywords: string[];
  factionKeywords: string[];
  isCharacter: boolean;
  isEpicHero: boolean;
  isBattleline: boolean;
  isDedicatedTransport: boolean;
  isLeader: boolean;
  isSupport: boolean;
  hasCharacterModel?: boolean;
  characterKeywords?: string[];
  canLead: string[];
  canBeLed?: boolean;
  canHaveSupport?: boolean;
  baseCost: number;
  minModels: number;
  maxModels: number;
  costTiers: CostTier[];
  duplicatePenalties?: DuplicatePenaltyTier[];
  stats: UnitStatProfile;
  extraStats?: UnitStatProfile[];
  rangedWeapons: WeaponProfile[];
  meleeWeapons: WeaponProfile[];
  abilities: Ability[];
  transportCapacity?: string | null;
  wargearGroups?: WargearGroup[];
  baseProfileNames?: string[];
  baseWeaponCounts?: Record<string, number>;
  enhancementGroupIds?: string[];
  isAllied?: boolean;
  isLegends?: boolean;
  isSpecial?: boolean;
  maxPerArmy?: number;
}

export function isSpecialUnit(unit: Datasheet | SelectedUnit | { isSpecial?: boolean }): boolean {
  if (!unit) return false;
  const d: any = 'datasheet' in unit && (unit as any).datasheet ? (unit as any).datasheet : unit;
  return Boolean(d.isSpecial);
}

export function isLegendsUnit(unit: Datasheet | SelectedUnit | { name: string; categories?: string[]; keywords?: string[]; isLegends?: boolean }): boolean {
  if (!unit) return false;
  const d: any = 'datasheet' in unit && (unit as any).datasheet ? (unit as any).datasheet : unit;
  if (d.isLegends !== undefined) return Boolean(d.isLegends);
  if (d.name && (d.name.includes('[Legends]') || d.name.toLowerCase().includes('legends'))) return true;
  if (Array.isArray(d.categories) && d.categories.some((c: string) => c.toLowerCase().includes('legends'))) return true;
  if (Array.isArray(d.keywords) && d.keywords.some((k: string) => k.toLowerCase().includes('legends'))) return true;
  return false;
}

export function isUnitAllowedForChapter(
  unit: Datasheet | SelectedUnit,
  factionId: string,
  subFactionName?: string | null
): boolean {
  const d: any = 'datasheet' in unit && (unit as any).datasheet ? (unit as any).datasheet : unit;
  const cats: string[] = d.categories || [];
  const catsLower = cats.map((c: string) => c.toLowerCase());
  const factionKeywordsLower: string[] = (Array.isArray(d.factionKeywords) ? d.factionKeywords : []).map(
    (k: string) => k.toLowerCase()
  );

  // Enforce Aeldari (Asuryani/Ynnari) vs Drukhari faction exclusivity
  // (Both catalogues share Aeldari Library in BSData.)
  const normalizedFactionId = (factionId || '').toLowerCase();
  const isDrukhariUnit =
    factionKeywordsLower.includes('drukhari') || catsLower.includes('faction: drukhari');
  const isAsuryaniUnit =
    factionKeywordsLower.includes('asuryani') || catsLower.includes('faction: asuryani');
  const isYnnariUnit =
    factionKeywordsLower.includes('ynnari') || catsLower.includes('faction: ynnari');
  const isCorsairsOrTravellingPlayers =
    catsLower.includes('corsairs and travelling players');

  if (normalizedFactionId === 'aeldari-craftworlds' || normalizedFactionId === 'aeldari') {
    if (isDrukhariUnit) {
      return false;
    }
  } else if (normalizedFactionId === 'aeldari-drukhari' || normalizedFactionId === 'drukhari') {
    if (isYnnariUnit) {
      return false;
    }
    if (isAsuryaniUnit && !isCorsairsOrTravellingPlayers) {
      return false;
    }
    if (!d.isAllied && !d.isSpecial && !isDrukhariUnit && !isCorsairsOrTravellingPlayers) {
      return false;
    }
  }

  const ALL_CHAPTER_KEYWORDS = [
    'Faction: Salamanders',
    'Faction: Blood Angels',
    'Faction: Dark Angels',
    'Faction: Space Wolves',
    'Faction: Black Templars',
    'Faction: Deathwatch',
    'Faction: Imperial Fists',
    'Faction: Iron Hands',
    'Faction: Raven Guard',
    'Faction: White Scars',
    'Faction: Ultramarines',
    'Faction: Blood Ravens',
    'Faction: Crimson Fists',
    'Faction: Flesh Tearers'
  ];

  const unitChapterCats = cats.filter(c => ALL_CHAPTER_KEYWORDS.includes(c));
  if (unitChapterCats.length > 0) {
    const active = (subFactionName || factionId || '').toLowerCase();
    for (const chapterKw of unitChapterCats) {
      const rawChapter = chapterKw.replace('Faction: ', '').toLowerCase().replace(/\s+/g, '-');
      if (!active.includes(rawChapter) && !active.includes(rawChapter.replace(/-/g, ' '))) {
        return false;
      }
    }
  }

  // Also disallow Allied Deathwatch in Space Marine armies
  const isAstartes = (factionId || '').toLowerCase().includes('space-marines') || (factionId || '').toLowerCase().includes('salamanders') || (subFactionName || '').toLowerCase().includes('salamanders');
  if (isAstartes && d.isAllied && (cats.some(c => c.toLowerCase().includes('deathwatch')) || d.name.toLowerCase().includes('artemis') || d.name.toLowerCase().includes('watch master') || d.name.toLowerCase().includes('corvus blackstar'))) {
    return false;
  }

  return true;
}

export interface UnitContext {
  factionId?: string | null;
  factionName?: string | null;
  detachments?: SelectedDetachment[] | null;
}

export function isDamnedUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const kws = (d.keywords || []).map(k => k.toLowerCase());
  return cats.includes('damned') || kws.includes('damned');
}

export function isWarDogUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const kws = (d.keywords || []).map(k => k.toLowerCase());
  return cats.includes('war dog') || kws.includes('war dog');
}

export function isArmigerUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const kws = (d.keywords || []).map(k => k.toLowerCase());
  return cats.includes('armiger') || kws.includes('armiger');
}

export function isTitanicUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const kws = (d.keywords || []).map(k => k.toLowerCase());
  return cats.includes('titanic') || kws.includes('titanic');
}

export function isCrucibleUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const kws = (d.keywords || []).map(k => k.toLowerCase());
  const abs = (d.abilities || []).map(a => a.name.toLowerCase());
  return cats.includes('crucible') || kws.includes('crucible') || abs.includes('crucible');
}

export function isImperialKnightUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const fks = (d.factionKeywords || []).map(k => k.toLowerCase());
  return fks.includes('imperial knights') || cats.includes('faction: imperial knights');
}

export function isChaosKnightUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const fks = (d.factionKeywords || []).map(k => k.toLowerCase());
  return fks.includes('chaos knights') || cats.includes('faction: chaos knights');
}

export function isAgentsOfImperiumUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map(c => c.toLowerCase());
  const fks = (d.factionKeywords || []).map(k => k.toLowerCase());
  return fks.includes('agents of the imperium') || cats.includes('faction: agents of the imperium');
}

export function hasUnitKeywordOrCategory(
  unitOrDatasheet: Datasheet | SelectedUnit,
  keyword: string
): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const kwLower = keyword.trim().toLowerCase();
  return (
    (d.categories || []).some(c => c.toLowerCase() === kwLower) ||
    (d.keywords || []).some(k => k.toLowerCase() === kwLower)
  );
}

export function hasUnitAbility(
  unitOrDatasheet: Datasheet | SelectedUnit,
  abilityName: string
): boolean {
  if (!unitOrDatasheet) return false;
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const target = abilityName.trim().toLowerCase();
  return (d.abilities || []).some(a => a.name.toLowerCase() === target);
}

export function isUnitEffectivelyAllied(
  unitOrDatasheet: Datasheet | SelectedUnit,
  context?: UnitContext
): boolean {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  if (d.isAllied || d.primaryCategory === 'Allied Units') return true;
  const isChaosKnights =
    (context?.factionId || '').toLowerCase() === 'chaos-chaos-knights' ||
    (context?.factionName || '').toLowerCase() === 'chaos knights';
  if (isChaosKnights && isDamnedUnit(d)) {
    const hasIconoclast = (context?.detachments || []).some(
      det => normalizeDetachmentName(det.name) === 'iconoclast fiefdom'
    );
    if (!hasIconoclast) return true;
  }
  return false;
}

export function isUnitEffectivelyBattleline(
  unitOrDatasheet: Datasheet | SelectedUnit,
  context?: UnitContext
): boolean {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  if (d.isBattleline) return true;
  const detNames = (context?.detachments || []).map(det => normalizeDetachmentName(det.name));
  if (isWarDogUnit(d) && detNames.includes('houndpack lance')) return true;
  if (isArmigerUnit(d) && detNames.includes('spearhead-at-arms')) return true;
  const uName = (d.name || '').trim().toLowerCase();
  if (uName === 'windriders' && detNames.includes('windrider host')) return true;
  if ((uName === 'wraithblades' || uName === 'wraithguard') && detNames.includes('spirit conclave')) return true;
  if (uName === 'troupe' && (detNames.includes('ghosts of the webway') || detNames.includes("serpent's brood"))) return true;
  if (uName === 'tzaangors' && detNames.includes('warpmeld pact')) return true;
  return false;
}

export function getDatasheetEffectiveMaxPerArmy(
  datasheet: Datasheet,
  context?: UnitContext
): number | undefined {
  if (!datasheet) return undefined;
  if (datasheet.maxPerArmy && datasheet.maxPerArmy > 0) {
    return datasheet.maxPerArmy;
  }
  const uName = (datasheet.name || '').trim().toLowerCase();
  if (uName === 'patriarch' && hasUnitAbility(datasheet, 'Supreme Commander')) return 1;
  if (uName.includes("emperor's champion") && hasUnitAbility(datasheet, 'Chosen of the Emperor')) return 1;
  if (
    (uName === 'death jester' || uName === 'shadowseer' || uName === 'troupe master') &&
    hasUnitAbility(datasheet, 'Travelling Players')
  ) {
    const detNames = (context?.detachments || []).map(det => normalizeDetachmentName(det.name));
    if (detNames.includes('ghosts of the webway') || detNames.includes("serpent's brood")) return 3;
    return 1;
  }
  return undefined;
}

export function getUnitRole(unit: Datasheet | SelectedUnit, context?: UnitContext): string {
  const d = 'datasheet' in unit ? unit.datasheet : unit;
  
  if (isUnitEffectivelyAllied(d, context)) return 'Allied Units';
  if (d.isEpicHero) return 'Epic Hero';
  if (isUnitEffectivelyCharacter(unit, context?.detachments ?? undefined)) return 'Character';
  if (isUnitEffectivelyBattleline(d, context)) return 'Battleline';
  if (d.isDedicatedTransport) return 'Dedicated Transport';

  const cats = (d.categories || []).map(c => c.toLowerCase());
  if (cats.includes('aircraft')) return 'Aircraft';
  if (cats.includes('fortification')) return 'Fortification';
  if (cats.includes('beast') || cats.includes('beasts')) return 'Beast';
  if (cats.includes('swarm') || cats.includes('swarms')) return 'Swarm';
  if (cats.includes('mounted')) return 'Mounted';
  if (cats.includes('monster')) return 'Monster';
  if (cats.includes('vehicle')) return 'Vehicle';
  if (cats.includes('infantry')) return 'Infantry';

  return d.primaryCategory || 'Other';
}

export interface Enhancement {
  id: string;
  name: string;
  pts: number;
  description: string;
  isUpgrade: boolean;
  isMandatory?: boolean;
  groupId?: string;
  detachment?: string;
  maxPerRoster?: number;
  requiredKeywords?: string[];
  anyOfKeywords?: string[][];
  excludedKeywords?: string[];
  addedKeywords?: string[];
  profiles?: WargearProfile[];
  statModifiers?: StatModifier[];
}

export function normalizeDetachmentName(name?: string | null): string {
  return String(name || '').replace(/[’‘]/g, "'").trim().toLowerCase();
}

function normalizeDetachmentTag(tag: string): string {
  const upper = tag.trim().toUpperCase();
  if (upper === 'AUXILIARIES') return 'AUXILIARY';
  return upper;
}

export function getDetachmentConflictReason(
  det: SelectedDetachment,
  selectedDetachments: SelectedDetachment[]
): string | null {
  if (!det || !selectedDetachments || selectedDetachments.length === 0) return null;
  if (selectedDetachments.some(d => d.name === det.name)) return null;

  const myExcl = (det.constraints?.exclusiveTags || []).map(normalizeDetachmentTag);
  const myAll = new Set([...(det.tags || []).map(normalizeDetachmentTag), ...myExcl]);

  for (const selected of selectedDetachments) {
    const selExcl = (selected.constraints?.exclusiveTags || []).map(normalizeDetachmentTag);
    const selAll = new Set([...(selected.tags || []).map(normalizeDetachmentTag), ...selExcl]);

    for (const tag of myAll) {
      if (selExcl.includes(tag)) {
        return `Conflicts with '${selected.name}' (shared exclusive tag: ${tag})`;
      }
    }
    for (const tag of selAll) {
      if (myExcl.includes(tag)) {
        return `Conflicts with '${selected.name}' (shared exclusive tag: ${tag})`;
      }
    }
  }

  return null;
}

export function getUnitBaseCostForModelCount(
  datasheet: Datasheet,
  modelCount: number
): number {
  if (!datasheet) return 0;
  const minModels = datasheet.minModels || 1;
  const maxModels = datasheet.maxModels || minModels;
  const baseCost = Number(datasheet.baseCost) || 0;
  const count = Math.min(Math.max(modelCount, minModels), maxModels);

  if (count <= minModels) return baseCost;

  // Clean and normalize tiers
  const rawTiers = (datasheet.costTiers || [])
    .filter(t => t.models >= minModels && t.cost > 0)
    .sort((a, b) => a.models - b.models);

  const tiers: CostTier[] = [];
  for (let i = 0; i < rawTiers.length; i++) {
    const t = rawTiers[i];
    let m = t.models;
    // Normalize Battlescribe artifact where the top tier model count was stored as minModels + 1
    if (i === rawTiers.length - 1 && m < maxModels && maxModels > minModels) {
      m = maxModels;
    }
    if (!tiers.some(x => x.models === m)) {
      tiers.push({ models: m, cost: t.cost });
    }
  }

  if (tiers.length === 0) return baseCost;

  // Find the threshold tier whose models >= count (10e Munitorum Field Manual threshold cost)
  const matchingTier = tiers.find(t => count <= t.models);
  if (matchingTier) {
    return matchingTier.cost;
  }

  // If count exceeds all defined tiers, take the highest tier's cost
  return tiers[tiers.length - 1].cost;
}

export function getEffectiveOptionMaxCount(
  option: WargearOption,
  datasheet: Datasheet,
  currentModelsCount: number,
  group?: WargearGroup
): number {
  const maxSquadAllowed = option.maxCount || 1;
  const minModels = datasheet.minModels || 1;
  const maxModels = datasheet.maxModels || minModels;

  const isSquadOptionsGroup = Boolean(group && group.id.endsWith('-squad-options'));

  // Non-squad-options groups (e.g. model weapon hardpoints like Coldstar Commander's
  // Support Systems (1-4), Drones (0-2), per-model Crisis weapons, or vehicle mounts)
  // specify maxCount per group/model rather than as a count of models in the squad.
  if (group && !isSquadOptionsGroup) {
    return group.max > 0 ? Math.min(maxSquadAllowed, group.max) : maxSquadAllowed;
  }

  if (!group && maxModels <= 1) {
    return maxSquadAllowed;
  }

  // Max special weapon models cannot exceed non-sergeant models in the squad when a fixed leader exists
  const hasFixedLeader = maxSquadAllowed < maxModels;
  const availableRoomInSquad = hasFixedLeader
    ? Math.max(1, currentModelsCount - 1)
    : currentModelsCount;

  if (maxModels <= minModels || maxSquadAllowed <= 1) {
    return Math.min(maxSquadAllowed, availableRoomInSquad);
  }

  // Scale allowed count based on squad size thresholds up to maxSquadAllowed:
  // e.g. Intercessors (5-10 models, maxCount 2): 1 per 5 models -> 1 at 5-9 models, 2 at 10 models.
  // e.g. Death Company w/ Jump Packs (5-10 models, maxCount 4): 2 per 5 models -> 2 at 5-9 models, 4 at 10 models.
  // e.g. Eradicators (3-6 models, maxCount 2): 1 per 3 models -> 1 at 3-5 models, 2 at 6 models.
  let scaled: number;
  if (
    maxModels > minModels &&
    maxModels % minModels === 0 &&
    maxSquadAllowed < maxModels - 1 &&
    maxSquadAllowed % (maxModels / minModels) === 0
  ) {
    const tiers = maxModels / minModels;
    const perTier = maxSquadAllowed / tiers;
    scaled = Math.floor(currentModelsCount / minModels) * perTier;
  } else {
    scaled = Math.floor((currentModelsCount / maxModels) * maxSquadAllowed);
  }
  const effective = Math.min(maxSquadAllowed, scaled);

  return Math.min(effective, availableRoomInSquad);
}

export function getEffectiveGroupMaxCount(
  group: WargearGroup,
  datasheet: Datasheet,
  currentModelsCount: number
): number {
  const minSquadModels = datasheet.minModels || 1;
  const isSquadLoadout = group.id.endsWith('-squad-options') && group.min >= 1;
  const defaultLoadoutLen = group.defaultOptionIds?.length || 0;
  if (isSquadLoadout && group.max >= minSquadModels - 1) {
    return Math.min(
      group.max,
      Math.max(group.min, currentModelsCount - Math.max(0, minSquadModels - defaultLoadoutLen))
    );
  }
  return group.max;
}

export function clampSelectedOptionsForModelCount(
  datasheet: Datasheet,
  selectedOptions: Record<string, string[]> | undefined,
  nextModelsCount: number
): { selectedOptions: Record<string, string[]> | undefined; changed: boolean } {
  if (!datasheet.wargearGroups || !selectedOptions) {
    return { selectedOptions, changed: false };
  }

  let optionsChanged = false;
  const nextOptMap: Record<string, string[]> = { ...selectedOptions };

  for (const group of datasheet.wargearGroups) {
    const curList = nextOptMap[group.id];
    if (!curList || curList.length === 0) continue;

    const counts: Record<string, number> = {};
    for (const optId of curList) {
      counts[optId] = (counts[optId] || 0) + 1;
    }

    let groupNeedsClamp = false;
    for (const opt of group.options) {
      const effMax = getEffectiveOptionMaxCount(opt, datasheet, nextModelsCount, group);
      if ((counts[opt.id] || 0) > effMax) {
        groupNeedsClamp = true;
        break;
      }
    }

    const effectiveGroupMax = getEffectiveGroupMaxCount(group, datasheet, nextModelsCount);
    if (!group.isExclusive && effectiveGroupMax > 0 && curList.length > effectiveGroupMax) {
      groupNeedsClamp = true;
    }

    if (groupNeedsClamp) {
      optionsChanged = true;
      const newGroupList: string[] = [];
      const running: Record<string, number> = {};
      for (const optId of curList) {
        const opt = group.options.find((o) => o.id === optId);
        const effMax = opt ? getEffectiveOptionMaxCount(opt, datasheet, nextModelsCount, group) : 1;
        if ((running[optId] || 0) < effMax) {
          running[optId] = (running[optId] || 0) + 1;
          newGroupList.push(optId);
        }
      }
      if (!group.isExclusive && effectiveGroupMax > 0 && newGroupList.length > effectiveGroupMax) {
        newGroupList.length = effectiveGroupMax;
      }
      nextOptMap[group.id] = newGroupList;
    }
  }

  // Enforce cross-group unitMax limits (e.g., max 2 fusion blasters across Shas'ui & Shas'vre)
  const unitMaxRunning: Record<string, number> = {};
  for (const group of datasheet.wargearGroups) {
    const curList = nextOptMap[group.id];
    if (!curList || curList.length === 0) continue;

    let exceededUnitMax = false;
    const filteredList: string[] = [];
    for (const optId of curList) {
      const opt = group.options.find((o) => o.id === optId);
      if (opt?.unitMax) {
        const used = unitMaxRunning[opt.unitMax.key] || 0;
        if (used < opt.unitMax.max) {
          unitMaxRunning[opt.unitMax.key] = used + 1;
          filteredList.push(optId);
        } else {
          exceededUnitMax = true;
        }
      } else {
        filteredList.push(optId);
      }
    }

    if (exceededUnitMax) {
      optionsChanged = true;
      if (filteredList.length < group.min && group.defaultOptionIds.length > 0) {
        nextOptMap[group.id] = [...group.defaultOptionIds];
      } else {
        nextOptMap[group.id] = filteredList;
      }
    }
  }

  return {
    selectedOptions: optionsChanged ? nextOptMap : selectedOptions,
    changed: optionsChanged
  };
}

export function adjustSelectedOptionsForModelCount(
  datasheet: Datasheet,
  selectedOptions: Record<string, string[]> | undefined,
  prevModelsCount: number,
  nextModelsCount: number
): Record<string, string[]> | undefined {
  const clamped = clampSelectedOptionsForModelCount(datasheet, selectedOptions, nextModelsCount);
  let nextOptMap = clamped.selectedOptions;

  if (nextModelsCount > prevModelsCount && datasheet.wargearGroups && nextOptMap) {
    let grown = false;
    const updatedMap: Record<string, string[]> = { ...nextOptMap };
    for (const group of datasheet.wargearGroups) {
      const isUniformSquadLoadout =
        group.id.endsWith('-squad-options') &&
        group.min >= 1 &&
        !group.isExclusive &&
        group.defaultOptionIds.length > 0 &&
        group.defaultOptionIds.every((id) => id === group.defaultOptionIds[0]);
      if (!isUniformSquadLoadout) continue;

      const defaultId = group.defaultOptionIds[0];
      const defaultOpt = group.options.find((o) => o.id === defaultId);
      if (!defaultOpt) continue;

      const prevEffMax = getEffectiveGroupMaxCount(group, datasheet, prevModelsCount);
      const nextEffMax = getEffectiveGroupMaxCount(group, datasheet, nextModelsCount);
      const curList = updatedMap[group.id] || [];

      if (nextEffMax > prevEffMax && curList.length >= prevEffMax && curList.length < nextEffMax) {
        const effOptMax = getEffectiveOptionMaxCount(defaultOpt, datasheet, nextModelsCount, group);
        let curDefaultCount = curList.filter((id) => id === defaultId).length;
        const needed = nextEffMax - curList.length;
        const additions: string[] = [];
        for (let i = 0; i < needed && curDefaultCount < effOptMax; i++) {
          additions.push(defaultId);
          curDefaultCount++;
        }
        if (additions.length > 0) {
          updatedMap[group.id] = [...curList, ...additions];
          grown = true;
        }
      }
    }
    if (grown) nextOptMap = updatedMap;
  }

  return nextOptMap;
}

export function getUnitPerModelCount(
  ds?: Datasheet | null,
  modelsCount?: number,
  selectedOptions?: Record<string, string[]>,
  previewSelectedOptions?: Record<string, string[]>
): number {
  if (!ds) return 1;
  const currentModels = Math.max(ds.minModels || 1, modelsCount || ds.minModels || 1);
  const wargearGroups = ds.wargearGroups || [];

  const resolveGroupSelected = (group: WargearGroup): string[] => {
    if (selectedOptions && selectedOptions[group.id] !== undefined) {
      return selectedOptions[group.id];
    }
    if (!selectedOptions && previewSelectedOptions && previewSelectedOptions[group.id] !== undefined) {
      return previewSelectedOptions[group.id];
    }
    return group.defaultOptionIds || [];
  };

  const getGroupRequiredCount = (group: WargearGroup): number => {
    if (!group.requiresOption) return 1;
    const reqGroup = wargearGroups.find((wg) => wg.id === group.requiresOption!.groupId);
    if (!reqGroup) return 0;
    return resolveGroupSelected(reqGroup).filter((id) => id === group.requiresOption!.optionId).length;
  };

  const activeSingleModelPrefixes = new Set<string>();
  let nonExclusiveSpecialistCount = 0;
  for (const group of wargearGroups) {
    if (getGroupRequiredCount(group) === 0) continue;
    const selIds = resolveGroupSelected(group);
    if (selIds.length === 0) continue;
    if (
      !group.perModel &&
      group.name.includes(' — ') &&
      !group.id.endsWith('-squad-options') &&
      !group.requiresOption
    ) {
      const prefix = group.name.split(' — ')[0].trim();
      if (prefix.toLowerCase() !== ds.name.toLowerCase()) {
        activeSingleModelPrefixes.add(prefix);
      }
    } else if (!group.isExclusive && group.id.endsWith('-squad-options')) {
      nonExclusiveSpecialistCount += selIds.length;
    }
  }

  return Math.max(1, currentModels - activeSingleModelPrefixes.size - nonExclusiveSpecialistCount);
}

export function getUnitWargearPts(
  unit?: SelectedUnit | null,
  previewSelectedOptions?: Record<string, string[]>,
  datasheetOverride?: Datasheet | null,
  modelsCountOverride?: number
): number {
  const ds = datasheetOverride || unit?.datasheet;
  if (!ds || !ds.wargearGroups) return 0;

  const resolveGroupSelected = (group: WargearGroup): string[] => {
    if (unit?.selectedOptions && unit.selectedOptions[group.id] !== undefined) {
      return unit.selectedOptions[group.id];
    }
    if (!unit && previewSelectedOptions && previewSelectedOptions[group.id] !== undefined) {
      return previewSelectedOptions[group.id];
    }
    return group.defaultOptionIds || [];
  };

  const perModelCount = getUnitPerModelCount(
    ds,
    modelsCountOverride ?? unit?.modelsCount,
    unit?.selectedOptions,
    previewSelectedOptions
  );

  let wargearPts = 0;
  for (const g of ds.wargearGroups) {
    let requiredMult = 1;
    if (g.requiresOption) {
      const reqGroup = ds.wargearGroups.find(wg => wg.id === g.requiresOption!.groupId);
      const reqSelected = reqGroup ? resolveGroupSelected(reqGroup) : [];
      requiredMult = reqSelected.filter(id => id === g.requiresOption!.optionId).length;
      if (requiredMult === 0) continue;
    }

    const modelMult = g.perModel && !g.requiresOption ? perModelCount : 1;
    const selectedIds = resolveGroupSelected(g);
    for (const opt of g.options) {
      const count = selectedIds.filter(id => id === opt.id).length;
      if (count > 0 && opt.pts && opt.pts > 0) {
        wargearPts += Number(opt.pts) * count * requiredMult * modelMult;
      }
    }
  }
  return wargearPts;
}

export function getUnitDuplicatePenalty(unit: SelectedUnit, allUnits?: SelectedUnit[] | null): number {
  const penalties = unit?.datasheet?.duplicatePenalties;
  if (!penalties || penalties.length === 0 || !allUnits || allUnits.length === 0) return 0;

  let priorCount = 0;
  for (const u of allUnits) {
    if (u.instanceId === unit.instanceId) break;
    if (u.datasheetId === unit.datasheetId || u.name === unit.name) {
      priorCount++;
    }
  }

  let totalPenalty = 0;
  for (const tier of penalties) {
    if (priorCount >= tier.afterCount) {
      totalPenalty += Number(tier.penalty) || 0;
    }
  }
  return totalPenalty;
}

export function getUnitTotalPts(unit: SelectedUnit, allUnits?: SelectedUnit[]): number {
  const dupPenalty = allUnits ? getUnitDuplicatePenalty(unit, allUnits) : 0;
  return Number(unit.cost || 0) + getUnitWargearPts(unit) + Number(unit.enhancement?.pts || 0) + dupPenalty;
}

export function hasHoundpackLance(detachments?: SelectedDetachment[]): boolean {
  return (detachments || []).some((det) => normalizeDetachmentName(det.name) === 'houndpack lance');
}

export function isUnitEffectivelyCharacter(
  unitOrDatasheet: Datasheet | SelectedUnit,
  activeDetachments?: SelectedDetachment[]
): boolean {
  if ('datasheet' in unitOrDatasheet) {
    if (unitOrDatasheet.isCharacter || unitOrDatasheet.datasheet?.isCharacter) return true;
    if (
      unitOrDatasheet.isHoundpackCharacter &&
      isWarDogUnit(unitOrDatasheet) &&
      hasHoundpackLance(activeDetachments)
    ) {
      return true;
    }
    return false;
  }
  return Boolean(unitOrDatasheet.isCharacter);
}

export function unitMatchesEnhancementKeyword(
  d: Datasheet,
  keyword: string,
  context?: UnitContext,
  isHoundpackChar = false
): boolean {
  const kwNorm = keyword.trim().toLowerCase();
  if (!kwNorm) return true;
  if (kwNorm === 'character' && (d.isCharacter || d.hasCharacterModel || isHoundpackChar)) return true;
  if (kwNorm === 'epic hero' && d.isEpicHero) return true;
  if (kwNorm === 'battleline' && isUnitEffectivelyBattleline(d, context)) return true;
  if (kwNorm === 'dedicated transport' && d.isDedicatedTransport) return true;
  if (kwNorm === 'leader' && d.isLeader) return true;
  if (kwNorm === 'support' && d.isSupport) return true;

  for (const ck of d.characterKeywords || []) {
    if (ck.toLowerCase() === kwNorm) return true;
  }

  const cats = d.categories || [];
  for (const c of cats) {
    const cLower = c.toLowerCase();
    if (cLower === kwNorm || cLower === `faction: ${kwNorm}`) return true;
    const stripped = cLower.replace(/^faction:\s*/, '').trim();
    if (stripped === kwNorm) return true;
  }

  const kws = d.keywords || [];
  for (const k of kws) {
    if (k.toLowerCase() === kwNorm) return true;
  }

  const uName = (d.name || '').toLowerCase();
  if (uName === kwNorm || uName.includes(kwNorm)) return true;

  return false;
}

export function isEnhancementEligibleForUnit(
  unitOrDatasheet: Datasheet | SelectedUnit,
  enh: Enhancement,
  activeDetachments?: SelectedDetachment[]
): boolean {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const isHoundpackChar =
    'datasheet' in unitOrDatasheet &&
    Boolean(unitOrDatasheet.isHoundpackCharacter) &&
    isWarDogUnit(d) &&
    hasHoundpackLance(activeDetachments);
  const isUnitSpecificUpgrade = Boolean(enh.isUpgrade && enh.groupId && enh.groupId === d.id);
  if (!d || d.isAllied || (d.isEpicHero && !isUnitSpecificUpgrade)) return false;
  if (!enh.isUpgrade && isCrucibleUnit(d)) return false;

  // Check enhancement group link if indexed (Houndpack Lance War Dog Characters bypass empty native groupId)
  if (!isHoundpackChar) {
    if (Array.isArray(d.enhancementGroupIds)) {
      if (d.enhancementGroupIds.length === 0) return false;
      if (enh.groupId && !d.enhancementGroupIds.includes(enh.groupId)) return false;
    } else {
      // Fallback for legacy stored units before hydration
      if (!d.isCharacter && !d.hasCharacterModel && !enh.isUpgrade) return false;
    }
  }

  // Every enhancement must belong to an active detachment
  if (!enh.detachment) return false;
  if (!activeDetachments || activeDetachments.length === 0) return false;
  const targetDet = normalizeDetachmentName(enh.detachment);
  const hasDetachment = activeDetachments.some(det => normalizeDetachmentName(det.name) === targetDet);
  if (!hasDetachment) return false;

  const detContext: UnitContext = { detachments: activeDetachments };

  // Check required keywords
  if (enh.requiredKeywords && enh.requiredKeywords.length > 0) {
    for (const rk of enh.requiredKeywords) {
      if (!unitMatchesEnhancementKeyword(d, rk, detContext, isHoundpackChar)) return false;
    }
  } else if (!enh.anyOfKeywords && !enh.isUpgrade) {
    if (!d.isCharacter && !d.hasCharacterModel && !isHoundpackChar) return false;
  }

  // Check any-of keyword groups (at least one keyword in each group must match)
  if (enh.anyOfKeywords && enh.anyOfKeywords.length > 0) {
    for (const group of enh.anyOfKeywords) {
      if (!group.some(k => unitMatchesEnhancementKeyword(d, k, detContext, isHoundpackChar))) return false;
    }
  }

  // Check excluded keywords
  if (enh.excludedKeywords && enh.excludedKeywords.length > 0) {
    if (enh.excludedKeywords.some(ek => unitMatchesEnhancementKeyword(d, ek, detContext, isHoundpackChar))) return false;
  }

  return true;
}

export function getEligibleEnhancementsForUnit(
  unitOrDatasheet: Datasheet | SelectedUnit,
  allEnhancements: Enhancement[],
  activeDetachments?: SelectedDetachment[]
): Enhancement[] {
  if (!allEnhancements || allEnhancements.length === 0) return [];
  return allEnhancements.filter(enh => isEnhancementEligibleForUnit(unitOrDatasheet, enh, activeDetachments));
}

export function getMandatoryEnhancementForUnit(
  unitOrDatasheet: Datasheet | SelectedUnit,
  allEnhancements: Enhancement[],
  activeDetachments?: SelectedDetachment[]
): Enhancement | undefined {
  if (!allEnhancements || allEnhancements.length === 0) return undefined;
  return allEnhancements.find(
    enh => Boolean(enh.isMandatory) && isEnhancementEligibleForUnit(unitOrDatasheet, enh, activeDetachments)
  );
}

export const DESTROYER_CULT_BODYGUARD_TARGETS = [
  'SKORPEKH DESTROYERS',
  'OPHYDIAN DESTROYERS',
  'LOKHUST DESTROYERS',
  'LOKHUST HEAVY DESTROYERS'
];

/**
 * Extracts keywords added to the bearer by an Enhancement (from indexed
 * `addedKeywords`, plus a prose fallback for legacy cached enhancements).
 */
export function getEnhancementAddedKeywords(enh?: Enhancement | null): string[] {
  if (!enh) return [];
  const result: string[] = [];
  const seenLower = new Set<string>();
  const pushKw = (raw: string) => {
    const cleaned = String(raw || '').replace(/[\*\^]/g, '').trim();
    if (!cleaned || cleaned.length < 2) return;
    const lower = cleaned.toLowerCase();
    if (seenLower.has(lower)) return;
    seenLower.add(lower);
    const normalized =
      cleaned === cleaned.toUpperCase()
        ? cleaned.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
        : cleaned;
    result.push(normalized);
  };

  for (const kw of enh.addedKeywords || []) {
    pushKw(kw);
  }

  const textParts = [enh.description || '', ...(enh.profiles || []).map((p) => p.description || '')];
  for (const txt of textParts) {
    const regex = /the bearer has the\s+([^\.\,\n;]+?)\s+keyword\b/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(txt)) !== null) {
      pushKw(m[1]);
    }
  }

  return result;
}

/**
 * Returns enhancement- or detachment-granted keywords on a unit along with their source label,
 * excluding keywords the unit already natively possesses.
 */
export function getEffectiveUnitAddedKeywords(
  unitOrDatasheet: Datasheet | SelectedUnit,
  enhancementOverride?: Enhancement | null,
  context?: UnitContext
): { kw: string; source: string }[] {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const enh =
    enhancementOverride !== undefined
      ? enhancementOverride
      : 'enhancement' in unitOrDatasheet
      ? unitOrDatasheet.enhancement
      : undefined;

  const nativeLower = new Set((d.categories || []).map((c) => c.toLowerCase()));
  const added: { kw: string; source: string }[] = [];

  if (enh) {
    const kws = getEnhancementAddedKeywords(enh);
    for (const kw of kws) {
      if (!nativeLower.has(kw.toLowerCase())) {
        nativeLower.add(kw.toLowerCase());
        added.push({ kw, source: `Enhancement: ${enh.name}` });
      }
    }
  }

  const detNames = (context?.detachments || []).map((det) => normalizeDetachmentName(det.name));
  const uNameLower = (d.name || '').trim().toLowerCase();

  if (isWarDogUnit(d) && !d.isBattleline && !nativeLower.has('battleline') && detNames.includes('houndpack lance')) {
    added.push({ kw: 'Battleline', source: 'Detachment: Houndpack Lance' });
  }
  if (
    'datasheet' in unitOrDatasheet &&
    unitOrDatasheet.isHoundpackCharacter &&
    isWarDogUnit(d) &&
    !d.isCharacter &&
    !nativeLower.has('character') &&
    detNames.includes('houndpack lance')
  ) {
    added.push({ kw: 'Character', source: 'Detachment: Houndpack Lance' });
  }
  if (isArmigerUnit(d) && !d.isBattleline && !nativeLower.has('battleline') && detNames.includes('spearhead-at-arms')) {
    added.push({ kw: 'Battleline', source: 'Detachment: Spearhead-at-Arms' });
  }
  if (uNameLower === 'windriders' && !nativeLower.has('battleline') && detNames.includes('windrider host')) {
    added.push({ kw: 'Battleline', source: 'Detachment: Windrider Host' });
  }
  if ((uNameLower === 'wraithblades' || uNameLower === 'wraithguard') && !nativeLower.has('battleline') && detNames.includes('spirit conclave')) {
    added.push({ kw: 'Battleline', source: 'Detachment: Spirit Conclave' });
  }
  if (uNameLower === 'troupe' && !nativeLower.has('battleline') && (detNames.includes('ghosts of the webway') || detNames.includes("serpent's brood"))) {
    added.push({
      kw: 'Battleline',
      source: detNames.includes('ghosts of the webway') ? 'Detachment: Ghosts of the Webway' : "Detachment: Serpent's Brood"
    });
  }
  if (uNameLower === 'tzaangors' && !nativeLower.has('battleline') && detNames.includes('warpmeld pact')) {
    added.push({ kw: 'Battleline', source: 'Detachment: Warpmeld Pact' });
  }

  return added;
}

export function getEffectiveUnitCategories(
  unitOrDatasheet: Datasheet | SelectedUnit,
  enhancementOverride?: Enhancement | null,
  context?: UnitContext
): string[] {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const base = d.categories || [];
  const added = getEffectiveUnitAddedKeywords(unitOrDatasheet, enhancementOverride, context).map((x) => x.kw);
  return added.length > 0 ? [...base, ...added] : base;
}

/**
 * Computes effective bodyguard targets a character unit can lead/support,
 * combining its native `canLead` list with any targets unlocked by equipped
 * enhancement keywords (e.g. Cursed Legion enhancements granting Destroyer Cult).
 */
export function getEffectiveCanLead(
  unitOrDatasheet: Datasheet | SelectedUnit,
  enhancementOverride?: Enhancement | null
): { targets: string[]; unlockedTargets: string[] } {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const isCharLeadOrSupport =
    ('isLeader' in unitOrDatasheet ? unitOrDatasheet.isLeader : d.isLeader) ||
    ('isSupport' in unitOrDatasheet ? unitOrDatasheet.isSupport : d.isSupport);

  const baseTargets = [...(d.canLead || [])];
  if (!isCharLeadOrSupport) {
    return { targets: baseTargets, unlockedTargets: [] };
  }

  const enh =
    enhancementOverride !== undefined
      ? enhancementOverride
      : 'enhancement' in unitOrDatasheet
      ? unitOrDatasheet.enhancement
      : undefined;

  const addedFromEnh = getEnhancementAddedKeywords(enh).map((k) => k.toLowerCase());
  const unlockedTargets: string[] = [];

  if (addedFromEnh.includes('destroyer cult')) {
    const existingUpper = new Set(baseTargets.map((t) => t.toUpperCase()));
    for (const dt of DESTROYER_CULT_BODYGUARD_TARGETS) {
      if (!existingUpper.has(dt)) {
        existingUpper.add(dt);
        unlockedTargets.push(dt);
      }
    }
  }

  return {
    targets: [...baseTargets, ...unlockedTargets],
    unlockedTargets
  };
}

export function matchesBodyguardTarget(
  bodyguardUnit: Datasheet | SelectedUnit,
  target: string,
  context?: UnitContext
): boolean {
  const d: Datasheet = 'datasheet' in bodyguardUnit ? bodyguardUnit.datasheet : bodyguardUnit;
  const uName = (bodyguardUnit.name || d.name || '').toUpperCase();
  const tName = target.toUpperCase();
  if (uName === tName || uName.includes(tName) || tName.includes(uName)) return true;
  const isBattleline = isUnitEffectivelyBattleline(bodyguardUnit, context);
  if (tName.includes('BATTLELINE') && isBattleline) return true;
  return false;
}

export function canUnitLeadBodyguard(
  characterUnit: SelectedUnit,
  bodyguardUnit: SelectedUnit
): boolean {
  if (!characterUnit || !bodyguardUnit) return false;
  if ((!characterUnit.isLeader && !characterUnit.isSupport) || characterUnit.instanceId === bodyguardUnit.instanceId) {
    return false;
  }
  const { targets } = getEffectiveCanLead(characterUnit);
  return targets.some((t) => matchesBodyguardTarget(bodyguardUnit, t));
}

export interface SelectedUnit {
  instanceId: string;
  datasheetId: string;
  name: string;
  cost: number;
  modelsCount: number;
  isCharacter: boolean;
  isEpicHero: boolean;
  isBattleline: boolean;
  isDedicatedTransport: boolean;
  isLeader: boolean;
  isSupport: boolean;
  isWarlord: boolean;
  isHoundpackCharacter?: boolean; // Chaos Knights Houndpack Lance: up to 3 War Dogs designated as CHARACTER
  enhancement?: Enhancement;
  selectedOptions?: Record<string, string[]>;
  attachedToBodyguardId?: string; // If this unit is a Leader/Support/Retinue attached to a Bodyguard
  attachedLeaderId?: string;     // If this is a Bodyguard with a Leader attached
  attachedSupportId?: string;    // If this is a Bodyguard with a Support attached
  attachedRetinueId?: string;    // If this is a Bodyguard with a Retinue (e.g. Cryptothralls) joined
  embarkedUnitIds?: string[];    // If this is a Transport
  datasheet: Datasheet;
}

export function isCryptekUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map((c) => c.toLowerCase());
  const kws = (d.keywords || []).map((k) => k.toLowerCase());
  return cats.includes('cryptek') || kws.includes('cryptek');
}

export function isRetinueUnit(unitOrDatasheet: Datasheet | SelectedUnit): boolean {
  const d: Datasheet = 'datasheet' in unitOrDatasheet ? unitOrDatasheet.datasheet : unitOrDatasheet;
  const cats = (d.categories || []).map((c) => c.toLowerCase());
  if (cats.includes('canoptek retinue')) return true;
  const abs = (d.abilities || []).map((a) => a.name.toLowerCase());
  return abs.includes('cryptek retinue') || abs.includes('canoptek retinue');
}

export function getAttachedCryptekForBodyguard(
  bodyguardUnit: SelectedUnit,
  allUnitsInRoster: SelectedUnit[]
): SelectedUnit | undefined {
  const candidates: SelectedUnit[] = [];
  if (bodyguardUnit.attachedLeaderId) {
    const l = allUnitsInRoster.find((u) => u.instanceId === bodyguardUnit.attachedLeaderId);
    if (l) candidates.push(l);
  }
  if (bodyguardUnit.attachedSupportId) {
    const s = allUnitsInRoster.find((u) => u.instanceId === bodyguardUnit.attachedSupportId);
    if (s) candidates.push(s);
  }
  for (const u of allUnitsInRoster) {
    if (u.attachedToBodyguardId === bodyguardUnit.instanceId && (u.isLeader || u.isSupport)) {
      candidates.push(u);
    }
  }
  return candidates.find((c) => isCryptekUnit(c));
}

export function hasAttachedCryptek(
  bodyguardUnit: SelectedUnit,
  allUnitsInRoster: SelectedUnit[]
): boolean {
  return Boolean(getAttachedCryptekForBodyguard(bodyguardUnit, allUnitsInRoster));
}

export function canRetinueAttachToBodyguard(
  retinueUnit: SelectedUnit,
  bodyguardUnit: SelectedUnit,
  allUnitsInRoster: SelectedUnit[]
): boolean {
  if (!retinueUnit || !bodyguardUnit) return false;
  if (!isRetinueUnit(retinueUnit)) return false;
  if (retinueUnit.instanceId === bodyguardUnit.instanceId) return false;
  if (bodyguardUnit.isLeader || bodyguardUnit.isSupport || isRetinueUnit(bodyguardUnit)) return false;
  return hasAttachedCryptek(bodyguardUnit, allUnitsInRoster);
}

export interface SelectedDetachment {
  id: string;
  name: string;
  dpCost: number;
  tags: string[];
  rules: { name: string; description: string }[];
  constraints: {
    exclusiveTags: string[];
    exclusiveChapters: boolean;
    requiredPrimaryCatalogue: string | null;
    synergies: any[];
  };
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  message: string;
  unitInstanceId?: string;
}

export interface ValidationResult {
  isValid: boolean;
  errorsCount: number;
  warningsCount: number;
  totalPoints: number;
  pointsLimit: number;
  totalDP: number;
  dpLimit: number;
  enhancementCount: number;
  enhancementLimit: number;
  issues: ValidationIssue[];
}

export interface DoublesSyncConfig {
  pairCode: string;
  slot: 'A' | 'B';
  collection?: 'doublesSync' | 'liveGames';
  enabled: boolean;
  lastSyncedAt?: string;
  lastPartnerRevision?: number;
}

export interface ArmyRoster {
  id: string;
  name: string;
  factionId: string;
  factionName: string;
  superFaction: string;
  subFactionId?: string | null;
  subFactionName?: string | null;
  battleSize: BattleSize;
  customPointsLimit?: number | null;
  detachments: SelectedDetachment[];
  forceDisposition?: string | null;
  forceDispositions?: string[];
  includeLegends?: boolean;
  includeSpecialUnits?: boolean;
  themeId?: string | null;
  customTheme?: AppTheme | null;
  doublesEnabled?: boolean;
  partnerRosterId?: string | null;
  doublesSync?: DoublesSyncConfig | null;
  units: SelectedUnit[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
  lastViewedAt?: string;
}

export function getRosterLastViewedMs(
  roster: Pick<ArmyRoster, 'lastViewedAt' | 'updatedAt' | 'createdAt'>
): number {
  const candidates = [roster.lastViewedAt, roster.updatedAt, roster.createdAt];
  for (const value of candidates) {
    if (!value) continue;
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

export function sortRostersByMostRecent(rosters: ArmyRoster[]): ArmyRoster[] {
  return [...rosters].sort((a, b) => {
    const diff = getRosterLastViewedMs(b) - getRosterLastViewedMs(a);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });
}

