import { ArmyRoster, SelectedUnit } from '../types/roster';
import {
  buildSimArmy,
  DiceExpr,
  ParsedSimWeapon,
  SimModelSubPool,
  SimUnit,
  woundThreshold
} from './battleSimulator';
import {
  getAttachedChildrenForBodyguard,
  getUnitPlayStatus,
  isUnitDestroyedInPlay,
  RosterPlayState
} from './playTracking';

export interface MathHammerTargetPreset {
  id: string;
  label: string;
  subLabel: string;
  models: number;
  T: number;
  sv: number;
  inv: number; // 7 if none
  invRangedOnly?: boolean;
  woundsPerModel: number;
  fnp: number; // 7 if none
  stealth?: boolean;
  keywords: string[];
}

export const MATHHAMMER_TARGET_PRESETS: MathHammerTargetPreset[] = [
  {
    id: 'preset-geq',
    label: 'GEQ Infantry (10)',
    subLabel: 'T3 · 5+ · 1W',
    models: 10,
    T: 3,
    sv: 5,
    inv: 7,
    woundsPerModel: 1,
    fnp: 7,
    keywords: ['infantry']
  },
  {
    id: 'preset-meq',
    label: 'MEQ Marines (5)',
    subLabel: 'T4 · 3+ · 2W',
    models: 5,
    T: 4,
    sv: 3,
    inv: 7,
    woundsPerModel: 2,
    fnp: 7,
    keywords: ['infantry']
  },
  {
    id: 'preset-teq',
    label: 'TEQ Terminators (5)',
    subLabel: 'T5 · 2+/4++ · 3W',
    models: 5,
    T: 5,
    sv: 2,
    inv: 4,
    woundsPerModel: 3,
    fnp: 7,
    keywords: ['infantry']
  },
  {
    id: 'preset-transport',
    label: 'Light Vehicle / Rhino',
    subLabel: 'T9 · 3+ · 10W',
    models: 1,
    T: 9,
    sv: 3,
    inv: 7,
    woundsPerModel: 10,
    fnp: 7,
    keywords: ['vehicle']
  },
  {
    id: 'preset-tank',
    label: 'Heavy Tank',
    subLabel: 'T11 · 2+ · 16W',
    models: 1,
    T: 11,
    sv: 2,
    inv: 7,
    woundsPerModel: 16,
    fnp: 7,
    keywords: ['vehicle']
  },
  {
    id: 'preset-knight',
    label: 'Titanic Knight',
    subLabel: 'T12 · 3+/5++(R) · 26W',
    models: 1,
    T: 12,
    sv: 3,
    inv: 5,
    invRangedOnly: true,
    woundsPerModel: 26,
    fnp: 7,
    keywords: ['vehicle', 'walker', 'titanic']
  }
];

export interface MathHammerOptions {
  phase: 'shooting' | 'melee' | 'both';
  halfRange: boolean;
  inCover: boolean;
  hitMod: -1 | 0 | 1;
  woundMod: -1 | 0 | 1;
  rerollHits: 'none' | 'ones' | 'all';
  rerollWounds: 'none' | 'ones' | 'all';
  trials?: number;
}

export interface MathHammerWeaponResult {
  name: string;
  phase: 'ranged' | 'melee';
  avgDamage: number;
  avgKills: number;
  shotsAvg: number;
  modeChosen?: boolean;
}

export interface MathHammerResult {
  attackerName: string;
  attackerModelsLabel: string;
  defenderName: string;
  defenderModelsStart: number;
  defenderWoundsStart: number;
  defenderStatsLabel: string;
  avgDamage: number;
  medianDamage: number;
  avgModelsSlain: number;
  wipeChancePct: number;
  belowHalfChancePct: number;
  killAtLeastOnePct: number;
  weaponBreakdown: MathHammerWeaponResult[];
}

function rollDiceExpr(expr: DiceExpr): number {
  let total = expr.flat;
  for (let i = 0; i < expr.diceCount; i++) {
    total += 1 + Math.floor(Math.random() * expr.diceSides);
  }
  return Math.max(0, total);
}

function d6(): number {
  return 1 + Math.floor(Math.random() * 6);
}

/**
 * Extracts a single SimUnit (plus any living attached Leader/Support/Retinue) from a roster,
 * scaled to current remaining models/wounds in Play Mode.
 */
export function buildPlaySimUnit(
  unit: SelectedUnit,
  roster: ArmyRoster,
  playState: RosterPlayState = {}
): { simUnit: SimUnit; currentModels: number; currentWounds: number } | null {
  const allUnits = roster.units || [];
  let rootUnit = unit;
  if (unit.attachedToBodyguardId) {
    const bg = allUnits.find((u) => u.instanceId === unit.attachedToBodyguardId);
    if (bg && !isUnitDestroyedInPlay(bg, playState, allUnits)) {
      rootUnit = bg;
    }
  }

  const children = getAttachedChildrenForBodyguard(rootUnit, allUnits).filter(
    (c) => !isUnitDestroyedInPlay(c.unit, playState, allUnits)
  );
  const includedUnits = [rootUnit, ...children.map((c) => c.unit)];
  const miniRoster: ArmyRoster = {
    ...roster,
    units: includedUnits
  };

  const built = buildSimArmy(miniRoster);
  const simUnit = built.units[0];
  if (!simUnit) return null;

  // Apply current remaining models / wounds from Play Mode playState
  const rootStatus = getUnitPlayStatus(rootUnit, playState, allUnits);
  let totalModels = 0;
  let totalWounds = 0;

  if (rootStatus.isSingleModel) {
    const curW = Math.max(1, rootStatus.current);
    totalModels += 1;
    totalWounds += curW;
    if (simUnit.subPools[0]) {
      simUnit.subPools[0] = { ...simUnit.subPools[0], woundsPerModel: curW };
    }
  } else {
    const curM = Math.max(1, rootStatus.current);
    const ratio = rootStatus.max > 0 ? curM / rootStatus.max : 1;
    totalModels += curM;
    const bgW = simUnit.subPools[0]?.woundsPerModel || 1;
    totalWounds += curM * bgW;
    if (simUnit.subPools[0]) {
      simUnit.subPools[0] = { ...simUnit.subPools[0], maxModels: curM };
    }
    // Scale bodyguard weapon counts proportionally to remaining models
    const scaleGroup = (groups: ParsedSimWeapon[][]): ParsedSimWeapon[][] =>
      groups.map((grp) =>
        grp.map((w) =>
          w.ownerRole === 'bodyguard' && w.scalesWithModels
            ? { ...w, count: Math.max(1, Math.round(w.count * ratio)) }
            : w
        )
      );
    simUnit.rangedGroups = scaleGroup(simUnit.rangedGroups);
    simUnit.meleeGroups = scaleGroup(simUnit.meleeGroups);
    simUnit.extraMeleeGroups = scaleGroup(simUnit.extraMeleeGroups);
  }

  for (let i = 0; i < children.length; i++) {
    const childStatus = getUnitPlayStatus(children[i].unit, playState, allUnits);
    const pool = simUnit.subPools[i + 1];
    if (childStatus.isSingleModel) {
      const curW = Math.max(1, childStatus.current);
      totalModels += 1;
      totalWounds += curW;
      if (pool) {
        simUnit.subPools[i + 1] = { ...pool, woundsPerModel: curW };
      }
    } else {
      const curM = Math.max(1, childStatus.current);
      totalModels += curM;
      totalWounds += curM * (pool?.woundsPerModel || 1);
      if (pool) {
        simUnit.subPools[i + 1] = { ...pool, maxModels: curM };
      }
    }
  }

  return { simUnit, currentModels: totalModels, currentWounds: totalWounds };
}

export function buildPresetSimUnit(preset: MathHammerTargetPreset): {
  simUnit: SimUnit;
  currentModels: number;
  currentWounds: number;
} {
  const pool: SimModelSubPool = {
    label: preset.label,
    role: 'bodyguard',
    maxModels: preset.models,
    woundsPerModel: preset.woundsPerModel,
    T: preset.T,
    sv: preset.sv,
    inv: preset.inv,
    invRangedOnly: Boolean(preset.invRangedOnly),
    fnp: preset.fnp
  };
  const kwSet = new Set(preset.keywords.map((k) => k.toLowerCase()));
  const simUnit: SimUnit = {
    id: preset.id,
    name: preset.label,
    pts: 0,
    M: 6,
    T: preset.T,
    totalStartingModels: preset.models,
    totalStartingWounds: preset.models * preset.woundsPerModel,
    subPools: [pool],
    keywords: kwSet,
    isVehicle: kwSet.has('vehicle'),
    isMonster: kwSet.has('monster'),
    isWalker: kwSet.has('walker'),
    isTitanic: kwSet.has('titanic'),
    isFly: kwSet.has('fly'),
    isInfantry: kwSet.has('infantry'),
    canBeHidden: kwSet.has('infantry') || kwSet.has('beasts') || kwSet.has('swarm'),
    isAircraft: kwSet.has('aircraft'),
    isFortification: kwSet.has('fortification'),
    shootWhileHidden: false,
    detectionBonus: 0,
    loneOperativeRange: 0,
    infiltrators: false,
    isDedicatedTransport: false,
    transportCapacity: 0,
    canTransportGravis: false,
    canTransportJump: false,
    isGravis: false,
    isJumpPack: false,
    isTerminator: false,
    hasDeepStrike: false,
    hasMysteriousGuardian: false,
    hasExplosives: false,
    rerollOneHit: false,
    rerollOneWound: false,
    rerollOneDamage: false,
    rerollHitOnes: false,
    rerollWoundOnes: false,
    rerollAllDamageRanged: false,
    plusHitAboveHalf: false,
    plusHitClosest: false,
    plusWoundIsolated: false,
    sustainedWithin24: false,
    sustainedStationary: false,
    stealth: Boolean(preset.stealth),
    minusWoundHighS: false,
    defenderShield4Plus: false,
    regenPerTurn: 0,
    damagedThreshold: 0,
    freeCrushingImpact: false,
    freeStratPerTurn: false,
    hammerOfWrath4Plus: false,
    ramJetsD3Move: false,
    rerollCharges: false,
    advanceAndCharge: false,
    plusChargeBonus: 0,
    expectedRangedOutput: 0,
    expectedMeleeOutput: 0,
    meleeReliant: false,
    hasEffectiveLongRangeShooting: false,
    detectedBadges: [],
    rangedGroups: [],
    meleeGroups: [],
    extraMeleeGroups: []
  };
  return {
    simUnit,
    currentModels: preset.models,
    currentWounds: preset.models * preset.woundsPerModel
  };
}

interface DefenderPoolLive {
  modelsLeft: number;
  currentModelWounds: number;
  maxWoundsPerModel: number;
  sv: number;
  inv: number;
  invRangedOnly: boolean;
  fnp: number;
}

function makeLivePools(def: SimUnit): DefenderPoolLive[] {
  return def.subPools.map((p) => ({
    modelsLeft: p.maxModels,
    currentModelWounds: p.woundsPerModel,
    maxWoundsPerModel: p.woundsPerModel,
    sv: p.sv,
    inv: p.inv,
    invRangedOnly: p.invRangedOnly,
    fnp: p.fnp
  }));
}

function getActivePool(pools: DefenderPoolLive[]): DefenderPoolLive | null {
  for (const p of pools) {
    if (p.modelsLeft > 0) return p;
  }
  return null;
}

function countLiveModels(pools: DefenderPoolLive[]): number {
  let sum = 0;
  for (const p of pools) sum += p.modelsLeft;
  return sum;
}

function allocateDamage(
  pools: DefenderPoolLive[],
  damage: number,
  isMortal: boolean
): { dmgDealt: number; kills: number } {
  let dmgDealt = 0;
  let kills = 0;

  if (isMortal) {
    for (let m = 0; m < damage; m++) {
      const pool = getActivePool(pools);
      if (!pool) break;
      if (pool.fnp <= 6 && d6() >= pool.fnp) continue;
      pool.currentModelWounds -= 1;
      dmgDealt += 1;
      if (pool.currentModelWounds <= 0) {
        pool.modelsLeft -= 1;
        kills += 1;
        pool.currentModelWounds = pool.modelsLeft > 0 ? pool.maxWoundsPerModel : 0;
      }
    }
    return { dmgDealt, kills };
  }

  const pool = getActivePool(pools);
  if (!pool) return { dmgDealt: 0, kills: 0 };

  let effectiveDmg = 0;
  for (let i = 0; i < damage; i++) {
    if (pool.fnp <= 6 && d6() >= pool.fnp) continue;
    effectiveDmg += 1;
  }
  if (effectiveDmg <= 0) return { dmgDealt: 0, kills: 0 };

  const applied = Math.min(pool.currentModelWounds, effectiveDmg);
  pool.currentModelWounds -= applied;
  dmgDealt += applied;
  if (pool.currentModelWounds <= 0) {
    pool.modelsLeft -= 1;
    kills += 1;
    pool.currentModelWounds = pool.modelsLeft > 0 ? pool.maxWoundsPerModel : 0;
  }
  return { dmgDealt, kills };
}

function resolveWeaponTrial(
  w: ParsedSimWeapon,
  att: SimUnit,
  def: SimUnit,
  pools: DefenderPoolLive[],
  opts: MathHammerOptions
): { dmg: number; kills: number; shots: number } {
  const modelsRemaining = countLiveModels(pools);
  if (modelsRemaining <= 0) return { dmg: 0, kills: 0, shots: 0 };

  const isMelee = w.isMelee;
  const isMV = def.isMonster || def.isVehicle;

  // Compute total attack dice
  let shots = 0;
  for (let c = 0; c < w.count; c++) {
    let a = rollDiceExpr(w.attacks);
    if (!isMelee && w.rapidFire && opts.halfRange) {
      a += rollDiceExpr(w.rapidFire);
    }
    if (!isMelee && w.blast > 0) {
      a += Math.floor(modelsRemaining / 5) * w.blast;
    }
    if (w.cleave > 0) {
      a += Math.floor(modelsRemaining / 5) * w.cleave;
    }
    shots += a;
  }

  // Hit & wound modifiers
  let hitMod: number = opts.hitMod;
  if (!isMelee && def.stealth) hitMod -= 1;
  hitMod = Math.max(-1, Math.min(1, hitMod));

  let woundMod: number = opts.woundMod;
  if (isMelee && w.lance) woundMod += 1;
  if (def.minusWoundHighS && w.strength > def.T) woundMod -= 1;
  woundMod = Math.max(-1, Math.min(1, woundMod));

  // Anti-X threshold
  let antiThreshold = 7;
  for (const ar of w.antiRules) {
    if (def.keywords.has(ar.keyword.toLowerCase())) {
      antiThreshold = Math.min(antiThreshold, ar.threshold);
    }
  }

  const baseWoundNeeded = woundThreshold(w.strength, def.T);
  const effectiveWoundNeeded = Math.max(2, Math.min(6, baseWoundNeeded - woundMod));

  const sustainedApplies =
    Boolean(w.sustained) &&
    (w.sustainedRestriction === 'all' ||
      (w.sustainedRestriction === 'mv' && isMV) ||
      (w.sustainedRestriction === 'non_mv' && !isMV));
  const lethalApplies =
    w.lethal &&
    (w.lethalRestriction === 'all' ||
      (w.lethalRestriction === 'mv' && isMV) ||
      (w.lethalRestriction === 'non_mv' && !isMV));
  const devApplies =
    w.devWounds &&
    (w.devRestriction === 'all' ||
      (w.devRestriction === 'mv' && isMV) ||
      (w.devRestriction === 'non_mv' && !isMV));

  const rrHits =
    opts.rerollHits === 'all'
      ? 'all'
      : opts.rerollHits === 'ones' || att.rerollHitOnes
      ? 'ones'
      : 'none';
  const rrWounds =
    opts.rerollWounds === 'all' || w.twinLinked
      ? 'all'
      : opts.rerollWounds === 'ones' || att.rerollWoundOnes
      ? 'ones'
      : 'none';

  // v1.7 Core Rule Update #9: if target has Stealth, [Ignores Cover] has no effect
  const effectiveCover = !isMelee && opts.inCover && (!w.ignoresCover || def.stealth);

  let normalHits = 0;
  let autoWounds = 0;

  if (w.torrent) {
    normalHits = shots;
  } else {
    const neededHit = Math.max(2, Math.min(6, w.skill - hitMod));
    for (let i = 0; i < shots; i++) {
      let r = d6();
      const isCrit = r === 6;
      const isHit = isCrit || (r !== 1 && r >= neededHit);
      if (!isHit) {
        if (rrHits === 'all' || (rrHits === 'ones' && r === 1)) {
          r = d6();
        }
      }
      const crit = r === 6;
      const hit = crit || (r !== 1 && r >= neededHit);
      if (!hit) continue;

      if (crit && lethalApplies) {
        autoWounds += 1;
      } else {
        normalHits += 1;
      }
      if (crit && sustainedApplies && w.sustained) {
        normalHits += rollDiceExpr(w.sustained);
      }
    }
  }

  let normalWounds = autoWounds;
  let devWounds = 0;

  for (let i = 0; i < normalHits; i++) {
    let r = d6();
    const isCritWound = r === 6 || r >= antiThreshold;
    const isWound = isCritWound || (r !== 1 && r >= effectiveWoundNeeded);
    if (!isWound) {
      if (rrWounds === 'all' || (rrWounds === 'ones' && r === 1)) {
        r = d6();
      }
    }
    const critW = r === 6 || r >= antiThreshold;
    const wound = critW || (r !== 1 && r >= effectiveWoundNeeded);
    if (!wound) continue;

    if (critW && devApplies) {
      devWounds += 1;
    } else {
      normalWounds += 1;
    }
  }

  let totalDmg = 0;
  let totalKills = 0;

  const computeWeaponDamage = () => {
    let d = rollDiceExpr(w.damage);
    if (!isMelee && w.melta > 0 && opts.halfRange) d += w.melta;
    return Math.max(1, d);
  };

  // Resolve normal wounds with saves
  for (let i = 0; i < normalWounds; i++) {
    const pool = getActivePool(pools);
    if (!pool) break;

    let armorSave = pool.sv + w.ap;
    if (effectiveCover) {
      // Benefit of Cover doesn't improve a 3+ or better save vs AP 0
      if (!(pool.sv <= 3 && w.ap === 0)) {
        armorSave -= 1;
      }
    }
    const invApplies = pool.inv <= 6 && (!pool.invRangedOnly || !isMelee);
    const bestSave = invApplies ? Math.min(armorSave, pool.inv) : armorSave;
    const saveRoll = d6();
    if (saveRoll !== 1 && saveRoll >= bestSave) continue;

    const res = allocateDamage(pools, computeWeaponDamage(), false);
    totalDmg += res.dmgDealt;
    totalKills += res.kills;
  }

  // Resolve devastating wounds (bypass saves, spill like mortal wounds in 11e)
  for (let i = 0; i < devWounds; i++) {
    if (!getActivePool(pools)) break;
    const res = allocateDamage(pools, computeWeaponDamage(), true);
    totalDmg += res.dmgDealt;
    totalKills += res.kills;
  }

  return { dmg: totalDmg, kills: totalKills, shots };
}

/**
 * Picks the best mode from each weapon group (e.g., Strike vs Sweep or Standard vs Supercharge)
 * against this defender.
 */
function selectBestPerWeaponGroup(
  groups: ParsedSimWeapon[][],
  att: SimUnit,
  def: SimUnit,
  opts: MathHammerOptions
): ParsedSimWeapon[] {
  const selected: ParsedSimWeapon[] = [];
  for (const modes of groups) {
    if (!modes || modes.length === 0) continue;
    if (modes.length === 1) {
      selected.push(modes[0]);
      continue;
    }
    let bestMode = modes[0];
    let bestScore = -1;
    for (const mode of modes) {
      let dmgSum = 0;
      for (let t = 0; t < 40; t++) {
        const pools = makeLivePools(def);
        dmgSum += resolveWeaponTrial(mode, att, def, pools, opts).dmg;
      }
      if (dmgSum > bestScore) {
        bestScore = dmgSum;
        bestMode = mode;
      }
    }
    selected.push(bestMode);
  }
  return selected;
}

export function runUnitMathHammer(
  attacker: { simUnit: SimUnit; currentModels: number; currentWounds: number },
  defender: { simUnit: SimUnit; currentModels: number; currentWounds: number },
  opts: MathHammerOptions
): MathHammerResult {
  const trials = Math.max(100, Math.min(2000, opts.trials ?? 600));
  const att = attacker.simUnit;
  const def = defender.simUnit;

  const rangedPool =
    opts.phase === 'shooting' || opts.phase === 'both'
      ? selectBestPerWeaponGroup(att.rangedGroups, att, def, opts)
      : [];
  const meleePool =
    opts.phase === 'melee' || opts.phase === 'both'
      ? [
          ...selectBestPerWeaponGroup(att.meleeGroups, att, def, opts),
          ...selectBestPerWeaponGroup(att.extraMeleeGroups, att, def, opts)
        ]
      : [];

  const allActiveWeapons = [...rangedPool, ...meleePool];

  const weaponTotals = allActiveWeapons.map((w) => ({
    name: w.rawName.replace(/^➤\s*/, ''),
    phase: w.isMelee ? ('melee' as const) : ('ranged' as const),
    dmgSum: 0,
    killsSum: 0,
    shotsSum: 0,
    modeChosen: w.isMultiMode
  }));

  const damageSamples: number[] = [];
  let totalDamageSum = 0;
  let totalKillsSum = 0;
  let wipes = 0;
  let belowHalfCount = 0;
  let killOneCount = 0;

  const startModels = defender.currentModels;
  const startWounds = defender.currentWounds;

  for (let t = 0; t < trials; t++) {
    const pools = makeLivePools(def);
    let trialDmg = 0;
    let trialKills = 0;

    for (let wi = 0; wi < allActiveWeapons.length; wi++) {
      if (countLiveModels(pools) <= 0) break;
      const r = resolveWeaponTrial(allActiveWeapons[wi], att, def, pools, opts);
      trialDmg += r.dmg;
      trialKills += r.kills;
      weaponTotals[wi].dmgSum += r.dmg;
      weaponTotals[wi].killsSum += r.kills;
      weaponTotals[wi].shotsSum += r.shots;
    }

    damageSamples.push(trialDmg);
    totalDamageSum += trialDmg;
    totalKillsSum += trialKills;

    const remModels = countLiveModels(pools);
    const remWounds = Math.max(0, startWounds - trialDmg);
    if (remModels <= 0) wipes += 1;
    if (trialKills >= 1) killOneCount += 1;

    const isBelowHalf =
      startModels === 1 ? remWounds < startWounds / 2 : remModels < startModels / 2;
    if (isBelowHalf) belowHalfCount += 1;
  }

  damageSamples.sort((a, b) => a - b);
  const medianDamage = damageSamples[Math.floor(damageSamples.length / 2)] || 0;

  const primaryDefPool = def.subPools[0];
  const invStr =
    primaryDefPool && primaryDefPool.inv <= 6
      ? `/${primaryDefPool.inv}++${primaryDefPool.invRangedOnly ? '(R)' : ''}`
      : '';
  const fnpStr = primaryDefPool && primaryDefPool.fnp <= 6 ? ` · ${primaryDefPool.fnp}+++` : '';
  const defenderStatsLabel = primaryDefPool
    ? `T${def.T} · ${primaryDefPool.sv}+${invStr} · ${primaryDefPool.woundsPerModel}W${fnpStr}${def.stealth ? ' · Stealth' : ''}`
    : `T${def.T}`;

  const attackerModelsLabel =
    attacker.currentModels === 1
      ? `${attacker.currentWounds}W`
      : `${attacker.currentModels} models`;

  return {
    attackerName: att.name,
    attackerModelsLabel,
    defenderName: def.name,
    defenderModelsStart: startModels,
    defenderWoundsStart: startWounds,
    defenderStatsLabel,
    avgDamage: Number((totalDamageSum / trials).toFixed(1)),
    medianDamage,
    avgModelsSlain: Number((totalKillsSum / trials).toFixed(1)),
    wipeChancePct: Math.round((wipes / trials) * 100),
    belowHalfChancePct: Math.round((belowHalfCount / trials) * 100),
    killAtLeastOnePct: Math.round((killOneCount / trials) * 100),
    weaponBreakdown: weaponTotals
      .map((wt) => ({
        name: wt.name,
        phase: wt.phase,
        avgDamage: Number((wt.dmgSum / trials).toFixed(1)),
        avgKills: Number((wt.killsSum / trials).toFixed(1)),
        shotsAvg: Number((wt.shotsSum / trials).toFixed(1)),
        modeChosen: wt.modeChosen
      }))
      .sort((a, b) => b.avgDamage - a.avgDamage)
  };
}
