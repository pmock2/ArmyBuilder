import { SelectedUnit, isRetinueUnit } from '../types/roster';
import { computeUnitEquippedData } from './equippedStats';

export interface UnitSplitState {
  groupAModels: number;
  groupBModels: number;
  groupABattleShocked?: boolean;
  groupBBattleShocked?: boolean;
}

export interface OncePerBattleTrackerItem {
  id: string;
  label: string;
  kind: 'ability' | 'enhancement' | 'one-shot';
  ownerName?: string;
}

export interface UnitPlayState {
  modelsRemaining?: number;
  woundsRemaining?: number;
  kaTahUsed?: boolean;
  activeOrder?: string | null;
  riledUp?: boolean;
  battleShocked?: boolean;
  oncePerBattleUsed?: string[];
  split?: UnitSplitState | null;
}

export type RosterPlayState = Record<string, UnitPlayState>;

export interface ArmyRulePlayState {
  // Space Marines: Combat Doctrines
  activeDoctrine?: 'assault' | 'devastator' | 'tactical' | null;
  doctrineUses?: {
    assault: number;
    devastator: number;
    tactical: number;
  };

  // Imperial Knights: Code Chivalric
  chivalricDeed?: string | null;
  chivalricDeedRandom?: boolean;
  chivalricQuality?: string | null;
  chivalricQualityRandom?: boolean;
  chivalricHonoured?: boolean;
  chivalricFulfilledOaths?: Array<{ deed: string; quality: string }>;

  // Aeldari: Battle Focus
  battleFocusTokens?: number;
  agileManoeuvresUsed?: string[];

  // Drukhari: Power from Pain
  painTokens?: number;

  // Chaos Daemons: The Shadow of Chaos
  shadowNoMansLand?: boolean;
  shadowEnemyDz?: boolean;

  // Chaos Knights: Harbingers of Dread
  activeDreads?: string[];
  lastDreadRoll?: [number, number] | null;

  // Death Guard: Nurgle's Gift
  contagionRound?: 1 | 2 | 3;
  chosenPlague?: string | null;

  // Thousand Sons: Cabal of Sorcerers
  ritualsUsed?: string[];

  // World Eaters: Blessings of Khorne
  activeBlessings?: string[];
  blessingsDice?: number[] | null;

  // Genestealer Cults: Cult Ambush
  resurgencePoints?: number;
  cultAmbushMarkers?: number;

  // Adepta Sororitas: Acts of Faith
  miracleDice?: number[];

  // Adeptus Mechanicus: Doctrina Imperatives
  activeImperative?: 'protector' | 'conqueror' | null;

  // Grey Knights: Gate of Infinity
  gateOfInfinityUsed?: number;

  // Leagues of Votann: Prioritised Efficiency
  yieldPoints?: number;
  efficiencyMode?: 'hostile' | 'fortify' | null;

  // Tyranids: Shadow in the Warp
  shadowInTheWarpUsed?: boolean;

  // Orks: Waaagh! / Riled Up sources
  waaaghOncePerBattleUsed?: string[];
  waaaghRoundAbilitiesUsed?: string[];
}

const PLAY_STATE_PREFIX = 'wh40k_11e_play_state_';
const ARMY_RULE_STATE_PREFIX = 'wh40k_11e_army_rule_state_';

export function loadRosterPlayState(rosterId: string): RosterPlayState {
  if (!rosterId) return {};
  try {
    const raw = localStorage.getItem(`${PLAY_STATE_PREFIX}${rosterId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRosterPlayState(rosterId: string, state: RosterPlayState): void {
  if (!rosterId) return;
  try {
    if (!state || Object.keys(state).length === 0) {
      localStorage.removeItem(`${PLAY_STATE_PREFIX}${rosterId}`);
    } else {
      localStorage.setItem(`${PLAY_STATE_PREFIX}${rosterId}`, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
}

export function loadArmyRulePlayState(rosterId: string): ArmyRulePlayState {
  if (!rosterId) return {};
  try {
    const raw = localStorage.getItem(`${ARMY_RULE_STATE_PREFIX}${rosterId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveArmyRulePlayState(rosterId: string, state: ArmyRulePlayState): void {
  if (!rosterId) return;
  try {
    if (!state || Object.keys(state).length === 0) {
      localStorage.removeItem(`${ARMY_RULE_STATE_PREFIX}${rosterId}`);
    } else {
      localStorage.setItem(`${ARMY_RULE_STATE_PREFIX}${rosterId}`, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearArmyRulePlayState(rosterId: string): void {
  if (!rosterId) return;
  try {
    localStorage.removeItem(`${ARMY_RULE_STATE_PREFIX}${rosterId}`);
  } catch {
    // ignore storage errors
  }
}

export function hasArmyRulePlayStateChanges(state: ArmyRulePlayState): boolean {
  if (!state) return false;
  return Object.values(state).some((val) => {
    if (val === undefined || val === null || val === false) return false;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object') {
      return Object.values(val).some((inner) => Boolean(inner));
    }
    return true;
  });
}

export function clearRosterPlayState(rosterId: string): void {
  if (!rosterId) return;
  try {
    localStorage.removeItem(`${PLAY_STATE_PREFIX}${rosterId}`);
    localStorage.removeItem(`${ARMY_RULE_STATE_PREFIX}${rosterId}`);
  } catch {
    // ignore storage errors
  }
}

function cleanUnitPlayEntry(entry: UnitPlayState): UnitPlayState | null {
  const cleaned: UnitPlayState = {};
  if (typeof entry.modelsRemaining === 'number') cleaned.modelsRemaining = entry.modelsRemaining;
  if (typeof entry.woundsRemaining === 'number') cleaned.woundsRemaining = entry.woundsRemaining;
  if (entry.kaTahUsed) cleaned.kaTahUsed = true;
  if (entry.activeOrder) cleaned.activeOrder = entry.activeOrder;
  if (entry.riledUp) cleaned.riledUp = true;
  if (entry.battleShocked) cleaned.battleShocked = true;
  if (Array.isArray(entry.oncePerBattleUsed) && entry.oncePerBattleUsed.length > 0) {
    cleaned.oncePerBattleUsed = Array.from(new Set(entry.oncePerBattleUsed));
  }
  if (entry.split && typeof entry.split.groupAModels === 'number' && typeof entry.split.groupBModels === 'number') {
    cleaned.split = {
      groupAModels: Math.max(0, Math.round(entry.split.groupAModels)),
      groupBModels: Math.max(0, Math.round(entry.split.groupBModels)),
      ...(entry.split.groupABattleShocked ? { groupABattleShocked: true } : {}),
      ...(entry.split.groupBBattleShocked ? { groupBBattleShocked: true } : {})
    };
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

export function patchUnitPlayState(
  unitId: string,
  patch: Partial<UnitPlayState>,
  playState: RosterPlayState
): RosterPlayState {
  const existing = playState[unitId] || {};
  const merged = cleanUnitPlayEntry({ ...existing, ...patch });
  const nextState: RosterPlayState = { ...playState };
  if (!merged) {
    delete nextState[unitId];
  } else {
    nextState[unitId] = merged;
  }
  return nextState;
}

export function resetAllKaTahInPlayState(playState: RosterPlayState): RosterPlayState {
  const nextState: RosterPlayState = {};
  for (const [id, entry] of Object.entries(playState)) {
    const cleaned = cleanUnitPlayEntry({ ...entry, kaTahUsed: undefined });
    if (cleaned) nextState[id] = cleaned;
  }
  return nextState;
}

export function clearAllOrdersInPlayState(playState: RosterPlayState): RosterPlayState {
  const nextState: RosterPlayState = {};
  for (const [id, entry] of Object.entries(playState)) {
    const cleaned = cleanUnitPlayEntry({ ...entry, activeOrder: undefined });
    if (cleaned) nextState[id] = cleaned;
  }
  return nextState;
}

export function clearAllRiledUpInPlayState(playState: RosterPlayState): RosterPlayState {
  const nextState: RosterPlayState = {};
  for (const [id, entry] of Object.entries(playState)) {
    const cleaned = cleanUnitPlayEntry({ ...entry, riledUp: undefined });
    if (cleaned) nextState[id] = cleaned;
  }
  return nextState;
}

export function clearAllBattleShockInPlayState(playState: RosterPlayState): RosterPlayState {
  const nextState: RosterPlayState = {};
  for (const [id, entry] of Object.entries(playState)) {
    const nextSplit = entry.split
      ? {
          ...entry.split,
          groupABattleShocked: undefined,
          groupBBattleShocked: undefined
        }
      : entry.split;
    const cleaned = cleanUnitPlayEntry({
      ...entry,
      battleShocked: undefined,
      split: nextSplit
    });
    if (cleaned) nextState[id] = cleaned;
  }
  return nextState;
}

export function countBattleShockedUnitsInPlayState(playState: RosterPlayState): number {
  let count = 0;
  for (const entry of Object.values(playState)) {
    if (entry.battleShocked || entry.split?.groupABattleShocked || entry.split?.groupBBattleShocked) {
      count++;
    }
  }
  return count;
}

export function canSplitUnitInPlay(unit: SelectedUnit): boolean {
  return getUnitMaxModels(unit) >= 2;
}

export function initUnitSplitState(
  unit: SelectedUnit,
  playState: RosterPlayState,
  allUnitsInRoster: SelectedUnit[] = []
): UnitSplitState {
  const status = getUnitPlayStatus(unit, playState, allUnitsInRoster);
  const total = Math.max(0, status.current);
  const groupAModels = Math.ceil(total / 2);
  const groupBModels = Math.floor(total / 2);
  return { groupAModels, groupBModels };
}

const ONCE_PER_BATTLE_RE = /\bonce per battle\b(?!\s+round)/i;
const ONE_SHOT_RE = /\bone[- ]?shot\b/i;

/**
 * Extracts all Once-Per-Battle abilities, Once-Per-Battle Enhancements,
 * and [ONE SHOT] weapons for a unit (and any living attached Leader/Support/Retinue).
 */
export function extractOncePerBattleTrackers(
  unit: SelectedUnit,
  livingChildren: AttachedChildMember[] = [],
  allUnitsInRoster: SelectedUnit[] = []
): OncePerBattleTrackerItem[] {
  const items: OncePerBattleTrackerItem[] = [];
  const seen = new Set<string>();

  const scanMember = (member: SelectedUnit, includeOwner: boolean) => {
    const ownerName = includeOwner ? member.name : undefined;

    // 1. Datasheet abilities mentioning "once per battle" (excluding "once per battle round")
    for (const ab of member.datasheet?.abilities || []) {
      if (!ab.name || !ab.description) continue;
      if (ONCE_PER_BATTLE_RE.test(ab.description)) {
        const id = `ab:${member.instanceId}:${ab.name.trim().toLowerCase()}`;
        if (!seen.has(id)) {
          seen.add(id);
          items.push({ id, label: ab.name.trim(), kind: 'ability', ownerName });
        }
      }
    }

    // 2. Equipped enhancement mentioning "once per battle"
    if (member.enhancement?.name) {
      const enhText = member.enhancement.description || member.enhancement.profiles?.[0]?.description || '';
      if (ONCE_PER_BATTLE_RE.test(enhText)) {
        const id = `enh:${member.instanceId}:${member.enhancement.name.trim().toLowerCase()}`;
        if (!seen.has(id)) {
          seen.add(id);
          items.push({ id, label: member.enhancement.name.trim(), kind: 'enhancement', ownerName });
        }
      }
    }

    // 3. Equipped [ONE SHOT] weapons
    if (member.datasheet) {
      try {
        const equipped = computeUnitEquippedData(member.datasheet, member, undefined, allUnitsInRoster);
        const allWeapons = [...(equipped.equippedRangedWeapons || []), ...(equipped.equippedMeleeWeapons || [])];
        for (const w of allWeapons) {
          if (ONE_SHOT_RE.test(w.keywords || '')) {
            const cleanName = w.name.replace(/^➤\s*/, '').trim();
            const id = `os:${member.instanceId}:${cleanName.toLowerCase()}`;
            if (!seen.has(id)) {
              seen.add(id);
              items.push({ id, label: cleanName, kind: 'one-shot', ownerName });
            }
          }
        }
      } catch {
        // Fallback to raw datasheet weapons if equipped computation fails
        for (const w of [...(member.datasheet.rangedWeapons || []), ...(member.datasheet.meleeWeapons || [])]) {
          if (ONE_SHOT_RE.test(w.keywords || '')) {
            const cleanName = w.name.replace(/^➤\s*/, '').trim();
            const id = `os:${member.instanceId}:${cleanName.toLowerCase()}`;
            if (!seen.has(id)) {
              seen.add(id);
              items.push({ id, label: cleanName, kind: 'one-shot', ownerName });
            }
          }
        }
      }
    }
  };

  scanMember(unit, false);
  for (const child of livingChildren) {
    scanMember(child.unit, true);
  }

  return items;
}

export function getUnitMaxModels(unit: SelectedUnit): number {
  return Math.max(unit.datasheet?.minModels || 1, unit.modelsCount || 1);
}

export function isSingleModelUnit(unit: SelectedUnit): boolean {
  return getUnitMaxModels(unit) === 1;
}

export function getUnitMaxWounds(
  unit: SelectedUnit,
  allUnitsInRoster: SelectedUnit[] = []
): number {
  const baseRaw = unit.datasheet?.stats?.W || '1';
  let woundsStr = baseRaw;
  if (unit.datasheet) {
    try {
      const equipped = computeUnitEquippedData(
        unit.datasheet,
        unit,
        undefined,
        allUnitsInRoster
      );
      if (equipped?.modW?.value) {
        woundsStr = equipped.modW.value;
      }
    } catch {
      // fallback to base W
    }
  }
  const parsed = parseInt(String(woundsStr), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    const fallback = parseInt(String(baseRaw), 10);
    return Number.isFinite(fallback) && fallback >= 1 ? fallback : 1;
  }
  return parsed;
}

export interface UnitPlayStatus {
  isSingleModel: boolean;
  current: number;
  max: number;
  isDestroyed: boolean;
  isDamaged: boolean;
  isBelowHalf: boolean;
}

export function getUnitPlayStatus(
  unit: SelectedUnit,
  playState: RosterPlayState,
  allUnitsInRoster: SelectedUnit[] = []
): UnitPlayStatus {
  const single = isSingleModelUnit(unit);
  const entry = playState[unit.instanceId];

  if (single) {
    const max = getUnitMaxWounds(unit, allUnitsInRoster);
    const raw = entry?.woundsRemaining;
    const current =
      typeof raw === 'number' && Number.isFinite(raw)
        ? Math.min(Math.max(0, Math.round(raw)), max)
        : max;
    return {
      isSingleModel: true,
      current,
      max,
      isDestroyed: current <= 0,
      isDamaged: current < max,
      isBelowHalf: current > 0 && current < max / 2
    };
  }

  const max = getUnitMaxModels(unit);
  const raw = entry?.modelsRemaining;
  const current =
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.min(Math.max(0, Math.round(raw)), max)
      : max;
  return {
    isSingleModel: false,
    current,
    max,
    isDestroyed: current <= 0,
    isDamaged: current < max,
    isBelowHalf: current > 0 && current < max / 2
  };
}

export function setUnitPlayRemaining(
  unit: SelectedUnit,
  nextValue: number,
  playState: RosterPlayState,
  allUnitsInRoster: SelectedUnit[] = []
): RosterPlayState {
  const status = getUnitPlayStatus(unit, playState, allUnitsInRoster);
  const clamped = Math.min(Math.max(0, Math.round(nextValue)), status.max);
  const existing = playState[unit.instanceId] || {};

  if (clamped >= status.max) {
    const { modelsRemaining: _m, woundsRemaining: _w, ...rest } = existing;
    const cleaned = cleanUnitPlayEntry(rest);
    const nextState: RosterPlayState = { ...playState };
    if (!cleaned) {
      delete nextState[unit.instanceId];
    } else {
      nextState[unit.instanceId] = cleaned;
    }
    return nextState;
  }

  const nextEntry: UnitPlayState = { ...existing };
  if (status.isSingleModel) {
    delete nextEntry.modelsRemaining;
    nextEntry.woundsRemaining = clamped;
  } else {
    delete nextEntry.woundsRemaining;
    nextEntry.modelsRemaining = clamped;
  }
  return {
    ...playState,
    [unit.instanceId]: nextEntry
  };
}

export function stepUnitPlayRemaining(
  unit: SelectedUnit,
  delta: number,
  playState: RosterPlayState,
  allUnitsInRoster: SelectedUnit[] = []
): RosterPlayState {
  const status = getUnitPlayStatus(unit, playState, allUnitsInRoster);
  return setUnitPlayRemaining(unit, status.current + delta, playState, allUnitsInRoster);
}

export function isUnitDestroyedInPlay(
  unit: SelectedUnit,
  playState: RosterPlayState,
  allUnitsInRoster: SelectedUnit[] = []
): boolean {
  return getUnitPlayStatus(unit, playState, allUnitsInRoster).isDestroyed;
}

export interface AttachedChildMember {
  unit: SelectedUnit;
  role: 'Leader' | 'Support' | 'Retinue';
}

export function getAttachedChildrenForBodyguard(
  bodyguard: SelectedUnit,
  allUnitsInRoster: SelectedUnit[]
): AttachedChildMember[] {
  const result: AttachedChildMember[] = [];
  const seen = new Set<string>([bodyguard.instanceId]);

  const classifyRole = (u: SelectedUnit): 'Leader' | 'Support' | 'Retinue' => {
    if (isRetinueUnit(u)) return 'Retinue';
    if (u.isSupport && !u.isLeader) return 'Support';
    return 'Leader';
  };

  const pushMember = (u?: SelectedUnit, explicitRole?: 'Leader' | 'Support' | 'Retinue') => {
    if (!u || seen.has(u.instanceId)) return;
    seen.add(u.instanceId);
    result.push({ unit: u, role: explicitRole || classifyRole(u) });
  };

  if (bodyguard.attachedLeaderId) {
    pushMember(
      allUnitsInRoster.find((u) => u.instanceId === bodyguard.attachedLeaderId),
      'Leader'
    );
  }
  if (bodyguard.attachedSupportId) {
    pushMember(
      allUnitsInRoster.find((u) => u.instanceId === bodyguard.attachedSupportId),
      'Support'
    );
  }
  if (bodyguard.attachedRetinueId) {
    pushMember(
      allUnitsInRoster.find((u) => u.instanceId === bodyguard.attachedRetinueId),
      'Retinue'
    );
  }
  for (const u of allUnitsInRoster) {
    if (u.attachedToBodyguardId === bodyguard.instanceId) {
      pushMember(u);
    }
  }

  return result;
}

export function unitHasMartialKatah(
  unit: SelectedUnit,
  livingChildren: AttachedChildMember[] = []
): boolean {
  const hasOwn = (unit.datasheet?.abilities || []).some(
    (a) => a.name.toLowerCase() === "martial ka'tah"
  );
  if (hasOwn) return true;
  return livingChildren.some((c) =>
    (c.unit.datasheet?.abilities || []).some(
      (a) => a.name.toLowerCase() === "martial ka'tah"
    )
  );
}

export function unitHasWaaagh(
  unit: SelectedUnit,
  livingChildren: AttachedChildMember[] = []
): boolean {
  if (unit.datasheet?.isAllied) return false;
  const hasOwn = (unit.datasheet?.abilities || []).some(
    (a) => a.name.trim().toLowerCase() === 'waaagh!'
  );
  if (hasOwn) return true;
  return livingChildren.some((c) =>
    (c.unit.datasheet?.abilities || []).some(
      (a) => a.name.trim().toLowerCase() === 'waaagh!'
    )
  );
}

export function unitIsAlwaysRiledUp(
  unit: SelectedUnit,
  livingChildren: AttachedChildMember[] = []
): boolean {
  const checkSingle = (u: SelectedUnit): boolean => {
    const hasEffigy = (u.datasheet?.abilities || []).some(
      (a) => a.name.trim().toLowerCase() === 'waaagh! effigy'
    );
    if (hasEffigy) return true;
    const enhName = (u.enhancement?.name || '').replace(/[’‘]/g, "'").trim().toLowerCase();
    if (enhName === 'mekwaaagh! mastermind') return true;
    return false;
  };
  if (checkSingle(unit)) return true;
  return livingChildren.some((c) => checkSingle(c.unit));
}

/**
 * In Play Mode, living attached Leaders/Supports/Retinues are consolidated onto
 * their living Bodyguard's card instead of rendering duplicate cards in separate sections.
 * If either the attached unit OR its Bodyguard is destroyed, it is NOT hidden.
 */
export function isUnitConsolidatedUnderBodyguard(
  unit: SelectedUnit,
  playState: RosterPlayState,
  allUnitsInRoster: SelectedUnit[]
): boolean {
  if (!unit.attachedToBodyguardId) return false;
  if (isUnitDestroyedInPlay(unit, playState, allUnitsInRoster)) return false;

  const bodyguard = allUnitsInRoster.find(
    (u) => u.instanceId === unit.attachedToBodyguardId
  );
  if (!bodyguard) return false;
  if (isUnitDestroyedInPlay(bodyguard, playState, allUnitsInRoster)) return false;

  return true;
}
