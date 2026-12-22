import {
  ArmyRoster,
  SelectedUnit,
  getUnitTotalPts
} from '../types/roster';
import { FactionDetail } from '../types/faction';
import { computeUnitEquippedData, ComputedWeaponProfile } from './equippedStats';

export type DeploymentMode = 'both' | 'short_edge' | 'long_edge';

export interface SimSettings {
  coverMode: 'standard' | 'open'; // standard = cover >12", open = no cover
  deploymentMode?: DeploymentMode; // defaults to 'both' (Short Edge 28" Long Board & Long Edge 18" Short Board)
  startingGap?: 28 | 18; // optional legacy override when deploymentMode is single
  smartTactics: boolean; // auto-embark transports & use strategic reserves when advantageous
  trials?: number; // default 1200 for instant UI responsiveness
}

export interface AiArmyRuleAdjustment {
  rerollHitOnes?: boolean;
  rerollWoundOnes?: boolean;
  rerollOneHit?: boolean;
  rerollOneWound?: boolean;
  plusOneHitRanged?: boolean;
  plusOneHitMelee?: boolean;
  plusOneBsRanged?: boolean;
  plusOneWsMelee?: boolean;
  plusOneApRanged?: boolean;
  plusOneApMelee?: boolean;
  plusOneWoundRanged?: boolean;
  plusOneWoundMelee?: boolean;
  minusOneEnemyToughnessMelee?: boolean;
  sustainedHits1Ranged?: boolean;
  sustainedHits1Melee?: boolean;
  lethalHitsRanged?: boolean;
  lethalHitsMelee?: boolean;
  armyFnp?: number; // e.g. 6 for 6+
  armyStealth?: boolean;
  regenWoundsPerTurn?: number;
  advanceAndShootTurn1?: boolean;
  advanceAndChargeTurn2?: boolean;
  advanceAndShootAllTurns?: boolean;
  advanceAndChargeAllTurns?: boolean;
  plusChargeRoll?: number;
  shootWhileHiddenArmy?: boolean;
  detectionRangeBonus?: number;
  appliedRuleLabels?: string[];
}

export interface DiceExpr {
  diceCount: number;
  diceSides: number; // 0 if flat
  flat: number;
  avg: number;
}

export interface ParsedSimWeapon {
  id: string;
  rawName: string;
  rootGroup: string; // groups ➤ multi-mode siblings
  isMultiMode: boolean;
  hunterTarget: 'monster_vehicle' | null;
  hasBaseNonHunterSibling?: boolean;
  count: number; // number of guns across the full starting unit
  scalesWithModels: boolean;
  ownerRole: 'bodyguard' | 'attached';
  isMelee: boolean;
  range: number;
  attacks: DiceExpr;
  skill: number; // 2..6 (0 for Torrent)
  strength: number;
  ap: number; // positive magnitude e.g. 3 for AP-3
  damage: DiceExpr;
  // Weapon keywords
  torrent: boolean;
  heavy: boolean;
  assault: boolean;
  closeQuarters: boolean;
  twinLinked: boolean;
  lance: boolean;
  ignoresCover: boolean;
  indirectFire: boolean;
  blast: number; // 0 if not blast, else X per 5 models (standard Blast = 1)
  cleave: number;
  melta: number;
  rapidFire: DiceExpr | null;
  sustained: DiceExpr | null;
  sustainedRestriction: 'all' | 'non_mv' | 'mv';
  lethal: boolean;
  lethalRestriction: 'all' | 'non_mv' | 'mv';
  devWounds: boolean;
  devRestriction: 'all' | 'non_mv' | 'mv';
  conversion: boolean;
  oneShot: boolean;
  hazardous: boolean;
  extraAttacks: boolean;
  antiRules: { keyword: string; threshold: number }[];
}

export interface SimModelSubPool {
  label: string;
  role: 'bodyguard' | 'attached';
  maxModels: number;
  woundsPerModel: number;
  T: number;
  sv: number;
  inv: number; // 7 if none
  invRangedOnly: boolean;
  fnp: number; // 7 if none
}

export interface SimUnit {
  id: string;
  name: string;
  pts: number;
  M: number;
  T: number; // primary bodyguard toughness
  totalStartingModels: number;
  totalStartingWounds: number;
  subPools: SimModelSubPool[];
  keywords: Set<string>;
  isVehicle: boolean;
  isMonster: boolean;
  isWalker: boolean;
  isTitanic: boolean;
  isFly: boolean;
  isInfantry: boolean;
  canBeHidden: boolean; // 11e Core 13.09: INFANTRY / BEASTS / SWARM can use Hidden in terrain
  isAircraft: boolean;
  isFortification: boolean;
  shootWhileHidden: boolean;
  detectionBonus: number;
  loneOperativeRange: number;
  infiltrators: boolean;
  isDedicatedTransport: boolean;
  transportCapacity: number;
  canTransportGravis: boolean;
  canTransportJump: boolean;
  isGravis: boolean;
  isJumpPack: boolean;
  isTerminator: boolean;
  hasDeepStrike: boolean;
  hasMysteriousGuardian: boolean;
  hasExplosives: boolean;
  // Auto-detected datasheet & detachment rules
  rerollOneHit: boolean;
  rerollOneWound: boolean;
  rerollOneDamage: boolean;
  rerollHitOnes: boolean;
  rerollWoundOnes: boolean;
  rerollAllDamageRanged: boolean;
  plusHitAboveHalf: boolean;
  plusHitClosest: boolean;
  plusWoundIsolated: boolean;
  sustainedWithin24: boolean;
  sustainedStationary: boolean;
  stealth: boolean;
  minusWoundHighS: boolean;
  defenderShield4Plus: boolean;
  regenPerTurn: number;
  damagedThreshold: number; // e.g. 4, 6, 9, 33
  freeCrushingImpact: boolean;
  freeStratPerTurn: boolean;
  hammerOfWrath4Plus: boolean;
  ramJetsD3Move: boolean;
  rerollCharges: boolean;
  advanceAndCharge: boolean;
  plusChargeBonus: number;
  expectedRangedOutput: number;
  expectedMeleeOutput: number;
  meleeReliant: boolean;
  hasEffectiveLongRangeShooting: boolean;
  detectedBadges: string[];
  rangedGroups: ParsedSimWeapon[][];
  meleeGroups: ParsedSimWeapon[][];
  extraMeleeGroups: ParsedSimWeapon[][];
}

export interface DeploymentScenarioResult {
  key: 'short_edge' | 'long_edge';
  label: string;
  subLabel: string;
  gap: number;
  winA: number;
  winB: number;
  draw: number;
  aFirstWinA: number;
  aFirstWinB: number;
  aFirstDraw: number;
  bFirstWinA: number;
  bFirstWinB: number;
  bFirstDraw: number;
  firstTurnSwing: number;
  trajectoryAFirst: RoundTrajectoryPoint[];
  trajectoryBFirst: RoundTrajectoryPoint[];
  trajectoryCombined: RoundTrajectoryPoint[];
}

export interface RangeBracketResult {
  key: 'long' | 'mid' | 'close' | 'combined';
  label: string;
  subLabel: string;
  armyAWounds: number;
  armyAPtsKilled: number;
  armyAIqr: [number, number];
  armyBWounds: number;
  armyBPtsKilled: number;
  armyBIqr: [number, number];
}

export interface RoundTrajectoryPoint {
  round: number;
  aShootW: number;
  aMeleeW: number;
  bShootW: number;
  bMeleeW: number;
  aPtsLeft: number;
  bPtsLeft: number;
  aWoundsPct: number;
  bWoundsPct: number;
  aCumWinPct: number;
  bCumWinPct: number;
}

export interface UnitMvpEntry {
  id: string;
  name: string;
  pts: number;
  totalWounds: number;
  avgShootWounds: number;
  avgMeleeWounds: number;
  avgTotalWoundsDealt: number;
  avgPtsDestroyed: number;
  roi: number; // avgPtsDestroyed / pts
  survivalPct: number;
  badges: string[];
}

export interface SimulationReport {
  armyAName: string;
  armyAFaction: string;
  armyAPts: number;
  armyATotalWounds: number;
  armyAUnitCount: number;
  armyADetectedRules: string[];
  armyBName: string;
  armyBFaction: string;
  armyBPts: number;
  armyBTotalWounds: number;
  armyBUnitCount: number;
  armyBDetectedRules: string[];
  // Win rates (%)
  overallWinA: number;
  overallWinB: number;
  overallDraw: number;
  aFirstWinA: number;
  aFirstWinB: number;
  aFirstDraw: number;
  bFirstWinA: number;
  bFirstWinB: number;
  bFirstDraw: number;
  firstTurnSwing: number;
  // Trajectories
  trajectoryAFirst: RoundTrajectoryPoint[];
  trajectoryBFirst: RoundTrajectoryPoint[];
  trajectoryCombined: RoundTrajectoryPoint[];
  // Deployment breakdown (Short Edge 28" Long Board vs Long Edge 18" Short Board)
  deploymentMode: DeploymentMode;
  deploymentBreakdown: DeploymentScenarioResult[];
  // Range bracket comparison
  rangeBrackets: RangeBracketResult[];
  // Unit MVPs
  mvpA: UnitMvpEntry[];
  mvpB: UnitMvpEntry[];
  computeTimeMs: number;
}

function d6(): number {
  return Math.floor(Math.random() * 6) + 1;
}

function d3(): number {
  return Math.floor(Math.random() * 3) + 1;
}

export function parseDiceExpr(raw: string | undefined | null, fallback = 1): DiceExpr {
  if (!raw) return { diceCount: 0, diceSides: 0, flat: fallback, avg: fallback };
  const s = String(raw).trim().toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^(\d*)D(3|6)(?:([+-])(\d+))?$/);
  if (m) {
    const cnt = m[1] ? parseInt(m[1], 10) : 1;
    const sides = parseInt(m[2], 10);
    const sign = m[3] === '-' ? -1 : 1;
    const flat = m[4] ? sign * parseInt(m[4], 10) : 0;
    const avg = Math.max(0, cnt * ((sides + 1) / 2) + flat);
    return { diceCount: cnt, diceSides: sides, flat, avg };
  }
  const num = parseInt(s.replace(/[^0-9-]/g, ''), 10);
  const val = Number.isFinite(num) ? num : fallback;
  return { diceCount: 0, diceSides: 0, flat: val, avg: val };
}

function rollDiceExpr(expr: DiceExpr): number {
  if (expr.diceCount <= 0 || expr.diceSides <= 0) return Math.max(0, expr.flat);
  let sum = expr.flat;
  for (let i = 0; i < expr.diceCount; i++) {
    sum += expr.diceSides === 3 ? d3() : d6();
  }
  return Math.max(0, sum);
}

function parseIntStat(raw: string | undefined | null, fallback: number): number {
  if (!raw) return fallback;
  const m = String(raw).match(/-?\d+/);
  return m ? parseInt(m[0], 10) : fallback;
}

export function woundThreshold(S: number, T: number): number {
  if (S >= 2 * T) return 2;
  if (S > T) return 3;
  if (S === T) return 4;
  if (S * 2 <= T) return 6;
  return 5;
}

function parseRestriction(kwText: string, prefixRegex: RegExp): 'all' | 'non_mv' | 'mv' {
  const m = kwText.match(prefixRegex);
  if (!m) return 'all';
  const tail = (m[1] || '').toLowerCase();
  if (tail.includes('non-monster') || tail.includes('non-vehicle')) return 'non_mv';
  if (tail.includes('monster') || tail.includes('vehicle')) return 'mv';
  return 'all';
}

function restrictionMatchesTarget(rest: 'all' | 'non_mv' | 'mv', tgtIsMV: boolean): boolean {
  if (rest === 'all') return true;
  if (rest === 'non_mv') return !tgtIsMV;
  return tgtIsMV;
}

function parseComputedWeapon(
  cw: ComputedWeaponProfile,
  isMelee: boolean,
  ownerModels: number,
  ownerRole: 'bodyguard' | 'attached',
  idx: number
): ParsedSimWeapon {
  const disp = cw.displayName || cw.name;
  const countMatch = disp.match(/^(\d+)x\s+(.+)$/i);
  const count = countMatch ? Math.max(1, parseInt(countMatch[1], 10)) : 1;

  const cleanName = cw.name.replace(/^➤\s*/, '').trim();
  const isMultiMode = cw.name.includes('➤') || cleanName.includes(' - ');
  const hunterMatch = cleanName.match(/HUNTER\s*:\s*Monster\/Vehicle/i);
  const nameWithoutHunter = cleanName.replace(/\s*HUNTER\s*:\s*[^\s]+/gi, '').trim();
  const rootGroup = isMultiMode
    ? `${ownerRole}:${nameWithoutHunter.split(/\s+-\s+/)[0].trim().toLowerCase()}`
    : `${ownerRole}:${nameWithoutHunter.toLowerCase()}:${idx}`;

  const allKw = [cw.baseKeywords || '', ...(cw.addedKeywords || []).map((k) => k.kw)]
    .filter(Boolean)
    .join(', ');
  const kwLower = allKw.toLowerCase();

  const torrent = /\btorrent\b/i.test(allKw) || cw.skill.value === '-' || cw.skill.value.toUpperCase() === 'N/A';
  const skill = torrent ? 0 : Math.min(6, Math.max(2, parseIntStat(cw.skill.value, 4)));
  const range = isMelee ? 0 : Math.max(1, parseIntStat(cw.range.value, 24));
  const attacks = parseDiceExpr(cw.A.value, 1);
  const strength = Math.max(1, parseIntStat(cw.S.value, 4));
  const ap = Math.abs(parseIntStat(cw.AP.value, 0));
  const damage = parseDiceExpr(cw.D.value, 1);

  const meltaM = allKw.match(/\bmelta\s+(\d+)/i);
  const rfM = allKw.match(/\brapid\s+fire\s+([0-9dD+-]+)/i);
  const sustM = allKw.match(/\bsustained\s+hits\s+([0-9dD+-]+)/i);
  const blastM = allKw.match(/\bblast(?:\s+(\d+))?\b/i);
  const cleaveM = allKw.match(/\bcleave\s+(\d+)/i);

  const antiRules: { keyword: string; threshold: number }[] = [];
  const antiRegex = /\banti-([a-z\s-]+?)\s+(\d)\+/gi;
  let am: RegExpExecArray | null;
  while ((am = antiRegex.exec(allKw)) !== null) {
    antiRules.push({
      keyword: am[1].trim().toUpperCase(),
      threshold: parseInt(am[2], 10)
    });
  }

  return {
    id: `${ownerRole}-${cw.name}-${idx}`,
    rawName: cw.name,
    rootGroup,
    isMultiMode,
    hunterTarget: hunterMatch ? 'monster_vehicle' : null,
    count,
    scalesWithModels: ownerModels > 1 && count > 1,
    ownerRole,
    isMelee,
    range,
    attacks,
    skill,
    strength,
    ap,
    damage,
    torrent,
    heavy: /\bheavy\b/i.test(allKw),
    assault: /\bassault\b/i.test(allKw),
    closeQuarters: /\b(close-quarters|pistol)\b/i.test(allKw),
    twinLinked: /\btwin-linked\b/i.test(allKw),
    lance: /\blance\b/i.test(allKw),
    ignoresCover: /\bignores\s+cover\b/i.test(allKw),
    indirectFire: /\bindirect\s+fire\b/i.test(allKw),
    blast: blastM ? (blastM[1] ? parseInt(blastM[1], 10) : 1) : 0,
    cleave: cleaveM ? parseInt(cleaveM[1], 10) : 0,
    melta: meltaM ? parseInt(meltaM[1], 10) : 0,
    rapidFire: rfM ? parseDiceExpr(rfM[1], 1) : null,
    sustained: sustM ? parseDiceExpr(sustM[1], 1) : null,
    sustainedRestriction: parseRestriction(kwLower, /sustained\s+hits\s+[0-9d+-]+(?:\s*:\s*([^,\]]+))?/),
    lethal: /\blethal\s+hits\b/i.test(allKw),
    lethalRestriction: parseRestriction(kwLower, /lethal\s+hits(?:\s*:\s*([^,\]]+))?/),
    devWounds: /\bdevastating\s+wounds\b/i.test(allKw),
    devRestriction: parseRestriction(kwLower, /devastating\s+wounds(?:\s*:\s*([^,\]]+))?/),
    conversion: /\bconversion\b/i.test(allKw),
    oneShot: /\bone\s+shot\b/i.test(allKw),
    hazardous: /\bhazardous\b/i.test(allKw),
    extraAttacks: /\bextra\s+attacks\b/i.test(allKw),
    antiRules
  };
}

function groupWeaponProfiles(weapons: ParsedSimWeapon[]): ParsedSimWeapon[][] {
  // Handle HUNTER:Monster/Vehicle siblings + ➤ mode siblings
  const byRoot = new Map<string, ParsedSimWeapon[]>();
  for (const w of weapons) {
    const key = w.rootGroup;
    const arr = byRoot.get(key) || [];
    arr.push(w);
    byRoot.set(key, arr);
  }
  const groups: ParsedSimWeapon[][] = [];
  for (const arr of byRoot.values()) {
    const hasHunter = arr.some((x) => x.hunterTarget !== null);
    const hasNonHunter = arr.some((x) => x.hunterTarget === null);
    if (hasHunter && hasNonHunter) {
      for (const x of arr) x.hasBaseNonHunterSibling = true;
    }
    groups.push(arr);
  }
  return groups;
}

function detectArmyWideDefaults(
  roster: ArmyRoster,
  factionData?: FactionDetail | null,
  aiAdj?: AiArmyRuleAdjustment | null
) {
  const armyTexts = [
    ...(factionData?.armyRules || []).map((r) => `${r.name}: ${r.description}`),
    ...(roster.detachments || []).flatMap((d) => (d.rules || []).map((r) => `${d.name} - ${r.name}: ${r.description}`))
  ].join('\n');

  const detectedRules: string[] = [];
  let ironstormVehicles = false;
  let dreadReroll1s = false;
  let codeChivalricMartial = false;
  let armyFnp = 7;
  let regenPerTurn = 0;
  let reanimationD3 = false;
  let combatDoctrines = false;
  let waaagh = false;
  let darkPacts = false;
  let oathOfMoment = false;
  let synapseMeleeS = false;
  let nurglesGiftContagion = false;
  let blessingsOfKhorne = false;
  let forTheGreaterGood = false;
  let doctrinaImperatives = false;
  let martialKatah = false;
  let voiceOfCommand = false;
  let thrillSeekers = false;
  let harbingersDarkness = false;
  let battleFocus = false;
  let cabalOfSorcerers = false;
  let prioritisedEfficiency = false;
  let detectionRangeBonus = aiAdj?.detectionRangeBonus || 0;
  let shootWhileHiddenArmy = Boolean(aiAdj?.shootWhileHiddenArmy);
  let armyRerollCharges = false;
  let armyAdvanceAndCharge = false;
  let terminatorPlusOneCharge = false;
  let destroyerFlayedRerollCharges = false;

  if (/Friendly .*? units can re-roll charge rolls/i.test(armyTexts)) {
    armyRerollCharges = true;
    detectedRules.push('Army Re-roll Charge Rolls');
  }
  if (/units in your army are eligible to declare a charge in a turn in which they Advanced/i.test(armyTexts)) {
    armyAdvanceAndCharge = true;
    detectedRules.push('Army Advance & Charge');
  }
  if (/Terminator units have \+1 to charge rolls/i.test(armyTexts)) {
    terminatorPlusOneCharge = true;
    detectedRules.push('Terminators +1" Charge');
  }
  if (/DESTROYER CULT.*?re-roll the Charge roll/i.test(armyTexts)) {
    destroyerFlayedRerollCharges = true;
    detectedRules.push('Destroyer/Flayed Ones Re-roll Charge');
  }

  if (/Ironstorm Auto-Targeters/i.test(armyTexts)) {
    ironstormVehicles = true;
    detectedRules.push('Ironstorm Auto-Targeters (Vehicle Hit/Wound RR)');
  }
  if (/Enduring Vengeance|Dreadnought units can re-roll hit rolls of 1/i.test(armyTexts)) {
    dreadReroll1s = true;
    detectedRules.push('Enduring Vengeance (Dreadnought Hit RR 1s)');
  }
  if (/Code Chivalric/i.test(armyTexts) || roster.factionId.includes('imperial-knights')) {
    codeChivalricMartial = true;
    detectedRules.push('Code Chivalric: Martial Valour (1 Hit & 1 Wound RR)');
  }
  const fnpMatch = armyTexts.match(/models from your army have the Feel No Pain (\d)\+/i);
  if (fnpMatch) {
    armyFnp = Math.min(armyFnp, parseInt(fnpMatch[1], 10));
    detectedRules.push(`Army Feel No Pain ${fnpMatch[1]}+`);
  }
  if (/regains 1 lost wound/i.test(armyTexts)) {
    regenPerTurn = Math.max(regenPerTurn, 1);
    detectedRules.push('+1 Wound Regen / Turn');
  }
  if (/Reanimation Protocols/i.test(armyTexts) || roster.factionId === 'necrons') {
    reanimationD3 = true;
    detectedRules.push('Reanimation Protocols (D3 Wounds Heal/Revive)');
  }
  if (/Combat Doctrines/i.test(armyTexts)) {
    combatDoctrines = true;
    detectedRules.push('Combat Doctrines (T1 Assault Guns / T2 Adv+Charge)');
  }
  if (/\bWaaagh!\b/i.test(armyTexts) || roster.factionId === 'orks') {
    waaagh = true;
    detectedRules.push('Waaagh! (R2 Riled Up: 5++, Assault, Adv+Charge)');
  }
  if (/\bDark Pacts\b/i.test(armyTexts)) {
    darkPacts = true;
    detectedRules.push('Dark Pacts (Sustained Hits 1 / Lethal Hits)');
  }
  if (/\bOath of Moment\b/i.test(armyTexts)) {
    oathOfMoment = true;
    detectedRules.push('Oath of Moment (Focus Target Hit Rerolls)');
  }
  if (/\bSynapse\b/i.test(armyTexts) && /melee|\+1/i.test(armyTexts)) {
    synapseMeleeS = true;
    detectedRules.push('Synapse (+1 Melee Strength)');
  }
  if (/Nurgle'?s Gift/i.test(armyTexts) || roster.factionId === 'chaos-death-guard') {
    nurglesGiftContagion = true;
    detectedRules.push("Nurgle's Gift (-1T Contagion Aura 3\"/6\"/9\")");
  }
  if (/Blessings of Khorne/i.test(armyTexts) || roster.factionId === 'chaos-world-eaters') {
    blessingsOfKhorne = true;
    detectedRules.push('Blessings of Khorne (Melee Sustained/Lethal, +1" Charge)');
  }
  if (/For The Greater Good/i.test(armyTexts) || roster.factionId === 't-au-empire') {
    forTheGreaterGood = true;
    detectedRules.push('For The Greater Good (+1 BS Guided vs Spotted)');
  }
  if (/Doctrina Imperatives/i.test(armyTexts) || roster.factionId === 'imperium-adeptus-mechanicus') {
    doctrinaImperatives = true;
    detectedRules.push('Doctrina Imperatives (Protector +1 BS / Conqueror +1 WS)');
  }
  if (/Martial Ka'?tah/i.test(armyTexts) || roster.factionId === 'imperium-adeptus-custodes') {
    martialKatah = true;
    detectedRules.push("Martial Ka'tah (Melee Lethal vs M/V or RR Hit 1s)");
  }
  if (/Voice Of Command/i.test(armyTexts) || roster.factionId === 'imperium-astra-militarum') {
    voiceOfCommand = true;
    detectedRules.push('Voice of Command (Officer Orders: +1 BS / +1 WS)');
  }
  if (/Thrill Seekers/i.test(armyTexts) || roster.factionId === 'chaos-emperor-s-children') {
    thrillSeekers = true;
    detectedRules.push('Thrill Seekers (Advance + Shoot & Charge)');
  }
  if (/Harbingers of Dread/i.test(armyTexts) || roster.factionId === 'chaos-chaos-knights') {
    harbingersDarkness = true;
    detectedRules.push('Harbingers of Dread (Darkness: Stealth / Terror)');
  }
  if (/Battle Focus/i.test(armyTexts) || roster.factionId === 'aeldari-craftworlds') {
    battleFocus = true;
    detectedRules.push('Battle Focus (+2" Agile Manoeuvres)');
  }
  if (/Cabal of Sorcerers/i.test(armyTexts) || roster.factionId === 'chaos-thousand-sons') {
    cabalOfSorcerers = true;
    detectedRules.push("Cabal of Sorcerers (Destiny's Ruin Hit RR 1s)");
  }
  if (/Prioritised Efficiency/i.test(armyTexts) || roster.factionId === 'leagues-of-votann') {
    prioritisedEfficiency = true;
    detectedRules.push('Prioritised Efficiency (Yield Point Hit/Wound Buffs)');
  }
  if (/Far-reaching Doom/i.test(armyTexts)) {
    detectionRangeBonus = Math.max(detectionRangeBonus, 6);
    detectedRules.push('Far-reaching Doom (+6" Detection Range)');
  } else if (/Signal Flares|Scenting Fear|Harnessed Alien Instincts/i.test(armyTexts)) {
    detectionRangeBonus = Math.max(detectionRangeBonus, 3);
    detectedRules.push('+3" Detection Range');
  }

  if (aiAdj?.armyFnp && aiAdj.armyFnp >= 2 && aiAdj.armyFnp <= 6) {
    armyFnp = Math.min(armyFnp, aiAdj.armyFnp);
  }
  if (aiAdj?.regenWoundsPerTurn) {
    regenPerTurn = Math.max(regenPerTurn, aiAdj.regenWoundsPerTurn);
  }
  if (aiAdj?.appliedRuleLabels?.length) {
    for (const lbl of aiAdj.appliedRuleLabels) {
      if (!detectedRules.includes(lbl)) detectedRules.push(lbl);
    }
  }

  return {
    armyTexts,
    detectedRules,
    ironstormVehicles,
    dreadReroll1s,
    codeChivalricMartial,
    armyFnp,
    regenPerTurn,
    reanimationD3,
    combatDoctrines: combatDoctrines || Boolean(aiAdj?.advanceAndShootTurn1),
    assaultDocT2: combatDoctrines || Boolean(aiAdj?.advanceAndChargeTurn2),
    waaagh,
    darkPacts,
    oathOfMoment,
    synapseMeleeS,
    nurglesGiftContagion,
    blessingsOfKhorne,
    forTheGreaterGood,
    doctrinaImperatives,
    martialKatah,
    voiceOfCommand,
    thrillSeekers,
    harbingersDarkness,
    battleFocus,
    cabalOfSorcerers,
    prioritisedEfficiency,
    detectionRangeBonus,
    shootWhileHiddenArmy,
    armyRerollCharges,
    armyAdvanceAndCharge,
    terminatorPlusOneCharge,
    destroyerFlayedRerollCharges,
    aiAdj: aiAdj || null
  };
}

export function buildSimArmy(
  roster: ArmyRoster,
  factionData?: FactionDetail | null,
  aiAdj?: AiArmyRuleAdjustment | null
): { units: SimUnit[]; detectedRules: string[]; meta: ReturnType<typeof detectArmyWideDefaults> } {
  const meta = detectArmyWideDefaults(roster, factionData, aiAdj);
  const allSelected = roster.units || [];

  // Map attached companions under their bodyguard unit
  const attachedChildrenMap = new Map<string, SelectedUnit[]>();
  const childIds = new Set<string>();

  for (const u of allSelected) {
    if (u.attachedToBodyguardId) {
      const bg = allSelected.find((x) => x.instanceId === u.attachedToBodyguardId);
      if (bg) {
        const arr = attachedChildrenMap.get(bg.instanceId) || [];
        if (!arr.some((c) => c.instanceId === u.instanceId)) arr.push(u);
        attachedChildrenMap.set(bg.instanceId, arr);
        childIds.add(u.instanceId);
      }
    }
  }
  for (const bg of allSelected) {
    for (const refId of [bg.attachedLeaderId, bg.attachedSupportId, bg.attachedRetinueId]) {
      if (!refId) continue;
      const child = allSelected.find((x) => x.instanceId === refId);
      if (child && child.instanceId !== bg.instanceId) {
        const arr = attachedChildrenMap.get(bg.instanceId) || [];
        if (!arr.some((c) => c.instanceId === child.instanceId)) arr.push(child);
        attachedChildrenMap.set(bg.instanceId, arr);
        childIds.add(child.instanceId);
      }
    }
  }

  // Check army-wide aura buffs (like Vulkan Forgefather +2S to Melta/Torrent!)
  const hasForgefather = allSelected.some((u) =>
    (u.datasheet.abilities || []).some((a) => /Forgefather/i.test(a.name))
  );
  if (hasForgefather && !meta.detectedRules.some((r) => r.includes('Forgefather'))) {
    meta.detectedRules.push('Forgefather (+2S to Melta & Torrent <=24")');
  }

  const simUnits: SimUnit[] = [];

  for (const primary of allSelected) {
    if (childIds.has(primary.instanceId)) continue;
    const companions = attachedChildrenMap.get(primary.instanceId) || [];
    const members: { unit: SelectedUnit; role: 'bodyguard' | 'attached' }[] = [
      { unit: primary, role: 'bodyguard' },
      ...companions.map((c) => ({ unit: c, role: 'attached' as const }))
    ];

    const combinedName =
      companions.length > 0
        ? `${primary.name} + ${companions.map((c) => c.name).join(' + ')}`
        : primary.name;
    const totalPts = members.reduce((sum, m) => sum + getUnitTotalPts(m.unit), 0);

    const kwSet = new Set<string>();
    const subPools: SimModelSubPool[] = [];
    const allRanged: ParsedSimWeapon[] = [];
    const allMelee: ParsedSimWeapon[] = [];
    const badges = new Set<string>();

    let rerollOneHit = Boolean(meta.aiAdj?.rerollOneHit);
    let rerollOneWound = Boolean(meta.aiAdj?.rerollOneWound);
    let rerollOneDamage = false;
    let rerollHitOnes = Boolean(meta.aiAdj?.rerollHitOnes);
    let rerollWoundOnes = Boolean(meta.aiAdj?.rerollWoundOnes);
    let rerollAllDamageRanged = false;
    let plusHitAboveHalf = false;
    let plusHitClosest = false;
    let plusWoundIsolated = false;
    let sustainedWithin24 = false;
    let sustainedStationary = false;
    let stealth = Boolean(meta.aiAdj?.armyStealth || meta.harbingersDarkness);
    let minusWoundHighS = false;
    let defenderShield4Plus = false;
    let regenPerTurn = meta.regenPerTurn;
    let damagedThreshold = 0;
    let freeCrushingImpact = false;
    let freeStratPerTurn = false;
    let hammerOfWrath4Plus = false;
    let ramJetsD3Move = false;
    let rerollCharges = meta.armyRerollCharges;
    let advanceAndCharge = meta.armyAdvanceAndCharge;
    let plusChargeBonus = 0;
    let hasDeepStrike = false;
    let hasMysteriousGuardian = false;
    let shootWhileHidden = meta.shootWhileHiddenArmy;
    let detectionBonus = meta.detectionRangeBonus;
    let infiltrators = false;
    let loneOperativeCandidates: number[] = [];

    for (const { unit: su, role } of members) {
      const ds = su.datasheet;
      for (const k of [...(ds.keywords || []), ...(ds.categories || []), ...(ds.factionKeywords || [])]) {
        kwSet.add(k.toUpperCase().replace(/^FACTION:\s*/i, '').trim());
      }

      const eq = computeUnitEquippedData(ds, su, undefined, allSelected);
      const modelsCount = Math.max(ds.minModels || 1, su.modelsCount || ds.minModels || 1);

      const abText = eq.computedAbilities.map((a) => `${a.name}: ${a.description}`).join('\n');
      let unitFnp = meta.armyFnp;
      const fnpM = abText.match(/Feel No Pain (\d)\+/i);
      if (fnpM && !/against\s+\*\*?mortal/i.test(abText)) {
        unitFnp = Math.min(unitFnp, parseInt(fnpM[1], 10));
      }

      const invRaw = eq.modInSv.value || ds.stats.InSv || '';
      const invVal = invRaw ? parseIntStat(invRaw, 7) : 7;
      const invRangedOnly =
        invVal <= 6 &&
        (/ranged|\*/i.test(invRaw) || /invulnerable save against ranged attacks/i.test(abText));

      const isHeteroHero =
        (ds.isEpicHero || ds.isCharacter) && Boolean(ds.extraStats && ds.extraStats.length > 0);
      const effectivePoolModels = isHeteroHero ? 1 : modelsCount;

      subPools.push({
        label: su.name,
        role,
        maxModels: effectivePoolModels,
        woundsPerModel: Math.max(1, parseIntStat(eq.modW.value, 1)),
        T: Math.max(1, parseIntStat(eq.modT.value, 4)),
        sv: Math.min(7, Math.max(2, parseIntStat(eq.modSv.value, 4))),
        inv: invVal >= 2 && invVal <= 6 ? invVal : 7,
        invRangedOnly,
        fnp: unitFnp
      });

      if (invVal <= 5) badges.add(`${invVal}++${invRangedOnly ? ' (Rng)' : ''}`);
      if (unitFnp <= 6) badges.add(`${unitFnp}+ FNP`);

      // Parse abilities on this member
      if (/re-roll one hit roll/i.test(abText)) rerollOneHit = true;
      if (/re-roll one wound roll/i.test(abText)) rerollOneWound = true;
      if (/re-roll one damage roll/i.test(abText)) rerollOneDamage = true;
      if (/re-roll (?:a )?hit rolls? of 1/i.test(abText)) rerollHitOnes = true;
      if (/re-roll (?:a )?wound rolls? of 1/i.test(abText)) rerollWoundOnes = true;
      if (/ranged attacks can re-roll damage rolls|allocated to a .*? re-roll the Damage roll/i.test(abText)) {
        rerollAllDamageRanged = true;
        badges.add('RR Dmg');
      }
      if (/not below half-strength have \+1 to hit/i.test(abText)) plusHitAboveHalf = true;
      if (/closest eligible target, add 1 to the Hit roll/i.test(abText)) plusHitClosest = true;
      if (/not within 6" of any other enemy units have \+1 to wound/i.test(abText)) plusWoundIsolated = true;
      if (/within 24" of this unit have \[SUSTAINED HITS 1\]/i.test(abText)) sustainedWithin24 = true;
      if (/Remains Stationary.*?\[SUSTAINED HITS 1\]/i.test(abText)) sustainedStationary = true;
      if (/\bStealth\b/i.test(abText)) {
        stealth = true;
        badges.add('Stealth');
      }
      if (/S greater than (?:this|that) unit's T have -1 to wound|Strength characteristic.*?greater than.*?subtract 1 from the Wound roll/i.test(abText)) {
        minusWoundHighS = true;
        badges.add('-1 Wound (High S)');
      }
      if (/Selfless Protector/i.test(abText)) {
        defenderShield4Plus = true;
        badges.add('4++ Shield Aura');
      }
      const dmgBracket = abText.match(/Damaged:?\s*(?:1-)?(\d+)/i);
      if (dmgBracket) damagedThreshold = Math.max(damagedThreshold, parseInt(dmgBracket[1], 10));
      if (/Brutalis Charge/i.test(abText)) {
        freeCrushingImpact = true;
        badges.add('0CP Crushing Impact');
      }
      if (/Legendary Freeblade|reduce the CP cost of that use of that stratagem by 1CP/i.test(abText)) {
        freeStratPerTurn = true;
        badges.add('-1CP Strat/Turn');
      }
      if (/Hammer of Wrath/i.test(abText)) {
        hammerOfWrath4Plus = true;
        badges.add('Hammer of Wrath');
      }
      if (/Ram Jets/i.test(abText)) ramJetsD3Move = true;
      if (
        !/while.*riled up/i.test(abText) &&
        (/this (?:unit|model).*?re-?roll (?:advance and )?charge rolls/i.test(abText) ||
          /re-?roll (?:advance and )?charge rolls made for (?:this|that) unit/i.test(abText))
      ) {
        rerollCharges = true;
        badges.add('RR Charge');
      }
      if (
        !/while.*riled up/i.test(abText) &&
        (/eligible to declare a charge in a turn in which it (?:advanced|made an advance)/i.test(abText) ||
          /advance move.*?does not prevent.*?eligible to declare a charge/i.test(abText))
      ) {
        advanceAndCharge = true;
        badges.add('Adv+Charge');
      }
      const chgBonusM = abText.match(/(?:add|\+)\s*(\d+)\s+to\s+(?:advance\s+and\s+)?charge\s+rolls/i);
      if (chgBonusM && !/enemy/i.test(abText.slice(Math.max(0, (chgBonusM.index || 0) - 40), chgBonusM.index || 0))) {
        plusChargeBonus = Math.max(plusChargeBonus, parseInt(chgBonusM[1], 10));
        badges.add(`+${chgBonusM[1]}" Charge`);
      }
      if (/\bDeep Strike\b/i.test(abText) || kwSet.has('DEEP STRIKE')) {
        hasDeepStrike = true;
        badges.add('Deep Strike 8"');
      }
      if (/\bInfiltrators\b/i.test(abText) || kwSet.has('INFILTRATORS')) infiltrators = true;
      if (/do not prevent (?:this|that) unit from being (?:\*\*)?hidden|shoot and remain hidden/i.test(abText)) {
        shootWhileHidden = true;
        badges.add('Shoot Hidden');
      }
      if (/\+3"\s*detection range/i.test(abText)) detectionBonus = Math.max(detectionBonus, 3);
      const loneM = abText.match(/Lone Operative(?:\s+(\d+)")?/i);
      if (loneM) {
        loneOperativeCandidates.push(loneM[1] ? parseInt(loneM[1], 10) : 12);
      } else {
        loneOperativeCandidates.push(0);
      }
      if (su.enhancement && /Mysterious Guardian/i.test(su.enhancement.name)) {
        hasMysteriousGuardian = true;
        hasDeepStrike = true;
        badges.add('Mysterious Guardian');
      }

      // Check Thundercharge (+2A to melee weapons when dual melee equipped on Destrier)
      const hasThundercharge =
        /Thundercharge/i.test(abText) &&
        eq.computedMeleeWeapons.some((w) => /thundershock spear/i.test(w.name)) &&
        eq.computedMeleeWeapons.some((w) => /bellatus reaper chainsword/i.test(w.name));

      eq.computedRangedWeapons.forEach((cw, idx) => {
        const pw = parseComputedWeapon(cw, false, effectivePoolModels, role, idx);
        if (hasForgefather && (pw.melta > 0 || pw.torrent)) {
          pw.strength += 2;
        }
        if (meta.darkPacts) {
          pw.sustained = pw.sustained || { diceCount: 0, diceSides: 0, flat: 1, avg: 1 };
        }
        if (meta.aiAdj?.sustainedHits1Ranged && !pw.sustained) {
          pw.sustained = { diceCount: 0, diceSides: 0, flat: 1, avg: 1 };
        }
        if (meta.aiAdj?.lethalHitsRanged) pw.lethal = true;
        if (meta.aiAdj?.plusOneApRanged) pw.ap += 1;
        allRanged.push(pw);
      });

      eq.computedMeleeWeapons.forEach((cw, idx) => {
        const pw = parseComputedWeapon(cw, true, effectivePoolModels, role, idx);
        if (hasThundercharge && !/titanic feet/i.test(pw.rawName)) {
          pw.attacks = {
            ...pw.attacks,
            flat: pw.attacks.flat + 2,
            avg: pw.attacks.avg + 2
          };
        }
        if (meta.synapseMeleeS) pw.strength += 1;
        if (meta.darkPacts || meta.blessingsOfKhorne) {
          pw.sustained = pw.sustained || { diceCount: 0, diceSides: 0, flat: 1, avg: 1 };
        }
        if (meta.darkPacts) {
          pw.lethal = true;
        }
        if (meta.aiAdj?.sustainedHits1Melee && !pw.sustained) {
          pw.sustained = { diceCount: 0, diceSides: 0, flat: 1, avg: 1 };
        }
        if (meta.aiAdj?.lethalHitsMelee) pw.lethal = true;
        if (meta.aiAdj?.plusOneApMelee) pw.ap += 1;
        allMelee.push(pw);
      });
    }

    const isVehicle = kwSet.has('VEHICLE');
    const isMonster = kwSet.has('MONSTER');
    const isWalker = kwSet.has('WALKER');
    const isTitanic = kwSet.has('TITANIC');
    const isFly = kwSet.has('FLY');
    const isInfantry = kwSet.has('INFANTRY');
    const canBeHidden = isInfantry || kwSet.has('BEASTS') || kwSet.has('BEAST') || kwSet.has('SWARM');
    const isAircraft = kwSet.has('AIRCRAFT');
    const isFortification = kwSet.has('FORTIFICATION');
    const isDread = kwSet.has('DREADNOUGHT');

    // Detachment-level Shoot-While-Hidden / Hidden rules (e.g. Phobos Shadow Masters, Expert Fieldcraft)
    if (
      (/Shadow Masters/i.test(meta.armyTexts) && (kwSet.has('PHOBOS') || kwSet.has('SCOUT SQUAD'))) ||
      (/Expert Fieldcraft/i.test(meta.armyTexts) && (kwSet.has('PATHFINDER TEAM') || kwSet.has('STEALTH BATTLESUITS'))) ||
      (/Baffling Data Screed/i.test(meta.armyTexts) && kwSet.has('TECH-PRIEST'))
    ) {
      shootWhileHidden = true;
      badges.add('Shoot Hidden');
    }
    if (
      (/Dance of Distortion/i.test(meta.armyTexts) && kwSet.has('HARLEQUINS')) ||
      (/Masters of Camouflage/i.test(meta.armyTexts) && !isTitanic)
    ) {
      stealth = true;
      badges.add('Stealth');
    }
    if (/Shadow Masters/i.test(meta.armyTexts) && (kwSet.has('PHOBOS') || kwSet.has('SCOUT SQUAD'))) {
      // already handled
    }
    if (meta.cabalOfSorcerers || meta.prioritisedEfficiency) {
      rerollHitOnes = true;
    }
    if (meta.martialKatah && !isVehicle && !isMonster) {
      rerollHitOnes = true;
    }
    const loneOperativeRange =
      loneOperativeCandidates.length > 0 && loneOperativeCandidates.every((v) => v > 0)
        ? Math.min(...loneOperativeCandidates)
        : 0;
    if (loneOperativeRange > 0) badges.add(`Lone Op ${loneOperativeRange}"`);

    if (meta.ironstormVehicles && isVehicle && !isWalker) {
      rerollOneHit = true;
      rerollOneWound = true;
      badges.add('Ironstorm RR');
    }
    if (meta.dreadReroll1s && isDread) {
      rerollHitOnes = true;
      badges.add('Hit RR 1s');
    }
    if (meta.codeChivalricMartial && (isVehicle || isWalker || kwSet.has('IMPERIAL KNIGHTS'))) {
      rerollOneHit = true;
      rerollOneWound = true;
      badges.add('Martial Valour RR');
    }

    // Parse transport capacity if present on primary datasheet
    let transportCapacity = 0;
    let canTransportGravis = true;
    let canTransportJump = false;
    const primaryAbText = (primary.datasheet.abilities || []).map((a) => `${a.name}: ${a.description}`).join(' ');
    const capM = primaryAbText.match(/transport capacity of (\d+)/i);
    if (capM) {
      transportCapacity = parseInt(capM[1], 10);
      if (/cannot transport[^.]*gravis/i.test(primaryAbText)) canTransportGravis = false;
      if (!/cannot transport[^.]*jump pack/i.test(primaryAbText) && /jump pack/i.test(primaryAbText)) {
        canTransportJump = true;
      }
    }

    const primaryEq = computeUnitEquippedData(primary.datasheet, primary, undefined, allSelected);
    const moveVal = Math.max(4, parseIntStat(primaryEq.modM.value, 6));
    const bgPool = subPools[0];
    const totalStartingModels = subPools.reduce((s, p) => s + p.maxModels, 0);
    const totalStartingWounds = subPools.reduce((s, p) => s + p.maxModels * p.woundsPerModel, 0);

    // Filter non-vehicle Close-Quarters sidearms when primary non-Close-Quarters ranged weapons exist on same role
    const filteredRanged = allRanged.filter((w) => {
      if (isVehicle || isMonster || !w.closeQuarters) return true;
      const roleHasPrimaryGun = allRanged.some(
        (other) => other.ownerRole === w.ownerRole && !other.closeQuarters
      );
      return !roleHasPrimaryGun;
    });

    const standardMelee = allMelee.filter((w) => !w.extraAttacks);
    const extraMelee = allMelee.filter((w) => w.extraAttacks);

    const isTerminator = kwSet.has('TERMINATOR');
    if (meta.terminatorPlusOneCharge && isTerminator) {
      plusChargeBonus = Math.max(plusChargeBonus, 1);
      badges.add('+1" Charge');
    }
    if (meta.destroyerFlayedRerollCharges && (kwSet.has('DESTROYER CULT') || kwSet.has('FLAYED ONES'))) {
      rerollCharges = true;
      badges.add('RR Charge');
    }

    const rangedGroups = groupWeaponProfiles(filteredRanged);
    const meleeGroups = groupWeaponProfiles(standardMelee);
    const extraMeleeGroups = groupWeaponProfiles(extraMelee);

    const calcQuickWeaponProxy = (w: ParsedSimWeapon, isMelee: boolean): number => {
      const benchTargets = [
        { T: 4, sv: 3, w: 2 },
        { T: 9, sv: 3, w: 10 }
      ];
      let sum = 0;
      for (const bt of benchTargets) {
        let shots = w.attacks.avg * w.count;
        if (!isMelee && w.rapidFire) shots += w.rapidFire.avg * w.count * 0.5;
        const pHit = w.torrent ? 1 : Math.min(0.95, Math.max(1 / 6, (7 - w.skill) / 6));
        const wNeed = woundThreshold(w.strength, bt.T);
        let pWound = (7 - wNeed) / 6;
        if (w.twinLinked) pWound = 1 - (1 - pWound) * (1 - pWound);
        const svNeed = bt.sv + w.ap;
        const pUnsaved = svNeed > 6 ? 1 : Math.max(1 / 6, (svNeed - 1) / 6);
        const meltaAvg = !isMelee && w.melta > 0 ? w.melta * 0.5 : 0;
        const avgDmg = Math.min(bt.w, w.damage.avg + meltaAvg);
        sum += shots * pHit * pWound * pUnsaved * avgDmg;
      }
      return sum / benchTargets.length;
    };

    const expectedRangedOutput = rangedGroups.reduce(
      (sum, grp) => sum + Math.max(0, ...grp.map((w) => calcQuickWeaponProxy(w, false))),
      0
    );
    let expectedMeleeOutput = 0;
    for (const role of ['bodyguard', 'attached'] as const) {
      const roleGroups = meleeGroups.filter((g) => g[0]?.ownerRole === role);
      if (roleGroups.length > 0) {
        expectedMeleeOutput += Math.max(
          0,
          ...roleGroups.flatMap((grp) => grp.map((w) => calcQuickWeaponProxy(w, true)))
        );
      }
    }
    for (const grp of extraMeleeGroups) {
      expectedMeleeOutput += Math.max(0, ...grp.map((w) => calcQuickWeaponProxy(w, true)));
    }

    const maxDirectGunRange = Math.max(
      0,
      ...filteredRanged.filter((w) => !w.indirectFire).map((w) => w.range)
    );
    const meleeReliant =
      (expectedMeleeOutput > 0 && expectedRangedOutput === 0) ||
      (expectedMeleeOutput >= 2.2 && expectedMeleeOutput >= expectedRangedOutput * 0.7) ||
      hammerOfWrath4Plus ||
      freeCrushingImpact;
    const hasEffectiveLongRangeShooting =
      maxDirectGunRange >= 24 && expectedRangedOutput > expectedMeleeOutput * 1.35;

    simUnits.push({
      id: primary.instanceId,
      name: combinedName,
      pts: totalPts,
      M: moveVal,
      T: bgPool.T,
      totalStartingModels,
      totalStartingWounds,
      subPools,
      keywords: kwSet,
      isVehicle,
      isMonster,
      isWalker,
      isTitanic,
      isFly,
      isInfantry,
      canBeHidden,
      isAircraft,
      isFortification,
      shootWhileHidden,
      detectionBonus,
      loneOperativeRange,
      infiltrators,
      isDedicatedTransport: Boolean(primary.datasheet.isDedicatedTransport),
      transportCapacity,
      canTransportGravis,
      canTransportJump,
      isGravis: kwSet.has('GRAVIS'),
      isJumpPack: kwSet.has('JUMP PACK'),
      isTerminator,
      hasDeepStrike,
      hasMysteriousGuardian,
      hasExplosives: kwSet.has('EXPLOSIVES') || kwSet.has('GRENADES'),
      rerollOneHit,
      rerollOneWound,
      rerollOneDamage,
      rerollHitOnes,
      rerollWoundOnes,
      rerollAllDamageRanged,
      plusHitAboveHalf,
      plusHitClosest,
      plusWoundIsolated,
      sustainedWithin24,
      sustainedStationary,
      stealth,
      minusWoundHighS,
      defenderShield4Plus,
      regenPerTurn,
      damagedThreshold,
      freeCrushingImpact,
      freeStratPerTurn,
      hammerOfWrath4Plus,
      ramJetsD3Move,
      rerollCharges,
      advanceAndCharge,
      plusChargeBonus,
      expectedRangedOutput,
      expectedMeleeOutput,
      meleeReliant,
      hasEffectiveLongRangeShooting,
      detectedBadges: Array.from(badges).slice(0, 4),
      rangedGroups,
      meleeGroups,
      extraMeleeGroups
    });
  }

  return { units: simUnits, detectedRules: meta.detectedRules, meta };
}

interface LiveUnitState {
  unit: SimUnit;
  pools: { modelsLeft: number; curW: number; spec: SimModelSubPool }[];
  pos: number; // 1D battlefield coordinate in inches (Side A at 0..4 moving +1; Side B at gap+4..gap+8 moving -1)
  engaged: boolean;
  stationary: boolean;
  advanced: boolean;
  chargedThisTurn: boolean;
  usedOneShot: boolean;
  outOfLos: boolean; // deployed/staged behind obscuring terrain out of LoS (Vehicles/Monsters/etc.)
  lastRangedAttackTurn: number; // turnSeq of last ranged attack (for Hidden 13.09 & Gone to Ground 13.11.01)
  lastVisibleShotTurn: number; // turnSeq of last Hidden-breaking ranged attack
  embarkedInId: string | null;
  passengers: string[];
  inReserve: boolean;
  reserveType: 'none' | 'deep_strike' | 'strategic';
  reserveArrivalRound: number;
  usedMysteriousGuardian: boolean;
  screened4Plus: boolean;
  shootWoundsDealt: number;
  meleeWoundsDealt: number;
  ptsDestroyed: number;
}

function getLiveModelsLeft(st: LiveUnitState): number {
  return st.pools.reduce((s, p) => s + p.modelsLeft, 0);
}

function getLiveWoundsLeft(st: LiveUnitState): number {
  return st.pools.reduce(
    (s, p) => s + (p.modelsLeft > 0 ? (p.modelsLeft - 1) * p.spec.woundsPerModel + p.curW : 0),
    0
  );
}

function isLiveAlive(st: LiveUnitState): boolean {
  return st.pools.some((p) => p.modelsLeft > 0);
}

function getActiveToughness(st: LiveUnitState): number {
  const bg = st.pools.find((p) => p.spec.role === 'bodyguard' && p.modelsLeft > 0);
  if (bg) return bg.spec.T;
  const firstAlive = st.pools.find((p) => p.modelsLeft > 0);
  return firstAlive ? firstAlive.spec.T : st.unit.T;
}

function isUnitHidden(st: LiveUnitState, turnSeq: number, coverMode: SimSettings['coverMode']): boolean {
  if (coverMode !== 'standard') return false;
  if (!st.unit.canBeHidden || st.engaged || st.embarkedInId || st.inReserve) return false;
  // 13.09: Hidden while within terrain AND did not make Hidden-breaking ranged attacks this turn or previous turn
  return turnSeq - st.lastVisibleShotTurn > 1;
}

function isUnitGoneToGround(st: LiveUnitState, turnSeq: number, coverMode: SimSettings['coverMode']): boolean {
  if (!isUnitHidden(st, turnSeq, coverMode)) return false;
  // 13.11.01: Subtract 3" from detection range (15" -> 12") if unit has not shot this or previous turn
  return turnSeq - st.lastRangedAttackTurn > 1;
}

function canUnitSeeTarget(
  att: LiveUnitState,
  tgt: LiveUnitState,
  turnSeq: number,
  coverMode: SimSettings['coverMode'],
  round = 2
): { visible: boolean; allowIndirect: boolean } {
  if (!isLiveAlive(tgt) || tgt.embarkedInId || tgt.inReserve) {
    return { visible: false, allowIndirect: false };
  }
  const dist = unitDistance(att, tgt);
  if (tgt.unit.loneOperativeRange > 0 && dist > tgt.unit.loneOperativeRange) {
    return { visible: false, allowIndirect: false };
  }
  if (coverMode === 'open') {
    return { visible: true, allowIndirect: true };
  }
  // 13.10 Obscuring: units deployed/staged behind solid obscuring ruins are completely out of LoS
  // until the attacker genuinely flanks around the ruin footprint (<=6" in Round 1, <=9" in Round 2+)
  const flankDist = round <= 1 ? 6 : 9;
  if (tgt.outOfLos && dist > flankDist) {
    return { visible: false, allowIndirect: true };
  }
  // 13.09 Hidden: INFANTRY / BEASTS / SWARM in terrain are only visible within detection range (12" Gone to Ground / 15" base)
  if (isUnitHidden(tgt, turnSeq, coverMode)) {
    const gone = isUnitGoneToGround(tgt, turnSeq, coverMode);
    const detRange = (gone ? 12 : 15) + att.unit.detectionBonus;
    if (dist > detRange) {
      return { visible: false, allowIndirect: true };
    }
  }
  return { visible: true, allowIndirect: true };
}

// Fast analytical expected damage of a single weapon profile vs a target (used for choosing ➤ mode & target priority)
function estimateWeaponEv(
  w: ParsedSimWeapon,
  att: LiveUnitState,
  tgt: LiveUnitState,
  dist: number,
  cover: boolean,
  isMelee: boolean,
  indirectUnseen = false
): number {
  if (!isMelee && dist > w.range) return -1;
  const tgtIsMV = tgt.unit.isMonster || tgt.unit.isVehicle;
  if (w.hunterTarget === 'monster_vehicle' && !tgtIsMV && w.hasBaseNonHunterSibling) return -1;
  if (w.hunterTarget === null && tgtIsMV && w.hasBaseNonHunterSibling) return -1;

  const tgtModels = Math.max(1, getLiveModelsLeft(tgt));
  const poolModels = att.pools
    .filter((p) => p.spec.role === w.ownerRole)
    .reduce((s, p) => s + p.modelsLeft, 0);
  const startRoleModels = att.unit.subPools
    .filter((p) => p.role === w.ownerRole)
    .reduce((s, p) => s + p.maxModels, 0);
  if (poolModels <= 0) return 0;

  const effCount = w.scalesWithModels
    ? Math.max(1, Math.round((w.count * poolModels) / Math.max(1, startRoleModels)))
    : w.count;

  let avgShotsPerGun = w.attacks.avg;
  if (!isMelee && w.rapidFire && dist <= w.range / 2) avgShotsPerGun += w.rapidFire.avg;
  if (!isMelee && w.blast > 0) avgShotsPerGun += w.blast * Math.floor(tgtModels / 5);
  if (isMelee && w.cleave > 0) avgShotsPerGun += w.cleave * Math.floor(tgtModels / 5);
  const shots = avgShotsPerGun * effCount;

  let pHit = 1;
  let sustAvg = 0;
  let lethalP = 0;
  // 11e Core 13.08 & 24.33 & 24.18 (v1.7): Benefit of Cover worsens BS by 1; Stealth grants Benefit of Cover (not bypassed by Ignores Cover)
  const effectiveCover = !isMelee && ((cover && !w.ignoresCover) || indirectUnseen || tgt.unit.stealth);
  if (!w.torrent) {
    if (indirectUnseen) {
      // 10.07 Indirect Shooting: 1-5 fails (4+ if stationary & spotted, handled in execute), no hit rerolls
      pHit = 1 / 6;
    } else {
      const effSkill = w.skill + (effectiveCover ? 1 : 0);
      const need = Math.min(6, Math.max(2, effSkill - (!isMelee && w.heavy && att.stationary ? 1 : 0)));
      pHit = (7 - need) / 6;
      if (att.unit.rerollHitOnes) pHit *= 7 / 6;
      pHit = Math.min(0.97, pHit);
    }
    const critP = !isMelee && w.conversion && dist > 12 ? 0.5 : 1 / 6;
    if (w.sustained && restrictionMatchesTarget(w.sustainedRestriction, tgtIsMV)) {
      sustAvg = critP * w.sustained.avg;
    }
    if (w.lethal && restrictionMatchesTarget(w.lethalRestriction, tgtIsMV)) {
      lethalP = critP;
    }
  }

  const tgtT = getActiveToughness(tgt);
  let wNeed = woundThreshold(w.strength, tgtT);
  if (isMelee && w.lance && att.chargedThisTurn) wNeed = Math.max(2, wNeed - 1);
  if (tgt.unit.minusWoundHighS && w.strength > tgtT) wNeed = Math.min(6, wNeed + 1);
  for (const ar of w.antiRules) {
    if (tgt.unit.keywords.has(ar.keyword)) wNeed = Math.min(wNeed, ar.threshold);
  }
  let pWound = (7 - wNeed) / 6;
  if (w.twinLinked) pWound = 1 - (1 - pWound) * (1 - pWound);

  const activePool = tgt.pools.find((p) => p.modelsLeft > 0)?.spec || tgt.unit.subPools[0];
  const armor = activePool.sv + w.ap;
  const effInv = !isMelee && tgt.screened4Plus ? Math.min(4, activePool.inv) : activePool.inv;
  const canUseInv = !(isMelee && activePool.invRangedOnly);
  const svNeed = canUseInv ? Math.min(armor, effInv) : armor;
  const pUnsaved = svNeed > 6 ? 1 : Math.max(1 / 6, (svNeed - 1) / 6);

  const devActive = w.devWounds && restrictionMatchesTarget(w.devRestriction, tgtIsMV);
  let devCritP = devActive ? 1 / 6 : 0;
  if (devActive) {
    for (const ar of w.antiRules) {
      if (tgt.unit.keywords.has(ar.keyword)) devCritP = Math.max(devCritP, (7 - ar.threshold) / 6);
    }
  }

  const meltaB = !isMelee && w.melta > 0 && dist <= w.range / 2 ? w.melta : 0;
  // Cap per-hit damage to model wounds so Volcano Cannons don't think 5x18=90W into 2W Scouts beats shooting a 16W Tank!
  const cappedDmg = Math.min(activePool.woundsPerModel, w.damage.avg + meltaB) * (activePool.fnp <= 6 ? (activePool.fnp - 1) / 6 : 1);

  const normalHits = shots * Math.max(0, pHit - lethalP + sustAvg);
  const autoWounds = shots * lethalP;
  const expectedUnsaved =
    autoWounds * pUnsaved +
    normalHits * (devActive ? Math.max(0, pWound - devCritP) * pUnsaved + devCritP : pWound * pUnsaved);

  return expectedUnsaved * cappedDmg;
}

function applySingleDamagePacket(tgt: LiveUnitState, rawDmg: number): { woundsLost: number; killedUnit: boolean } {
  if (rawDmg <= 0 || !isLiveAlive(tgt)) return { woundsLost: 0, killedUnit: false };
  const active = tgt.pools.find((p) => p.modelsLeft > 0);
  if (!active) return { woundsLost: 0, killedUnit: false };

  let actual = rawDmg;
  if (active.spec.fnp <= 6) {
    let f = 0;
    for (let i = 0; i < rawDmg; i++) {
      if (d6() < active.spec.fnp) f++;
    }
    actual = f;
  }
  if (actual <= 0) return { woundsLost: 0, killedUnit: false };

  let lost = 0;
  if (actual >= active.curW) {
    lost = active.curW;
    active.modelsLeft--;
    active.curW = active.spec.woundsPerModel;
  } else {
    lost = actual;
    active.curW -= actual;
  }
  const killedUnit = !isLiveAlive(tgt);
  return { woundsLost: lost, killedUnit };
}

function executeWeaponAttack(
  w: ParsedSimWeapon,
  att: LiveUnitState,
  tgt: LiveUnitState,
  opts: {
    dist: number;
    cover: boolean;
    isMelee: boolean;
    rrPool: { hit: number; wound: number; dmg: number };
    armyMeta: ReturnType<typeof detectArmyWideDefaults>;
    enemyMeta?: ReturnType<typeof detectArmyWideDefaults>;
    round: number;
    isOathTarget: boolean;
    isSpottedTarget?: boolean;
    indirectUnseen?: boolean;
    spottedByFriendly?: boolean;
    overrideWeaponCount?: number;
  }
): number {
  if (!isLiveAlive(tgt)) return 0;
  const {
    dist,
    cover,
    isMelee,
    rrPool,
    armyMeta,
    enemyMeta,
    round,
    isOathTarget,
    isSpottedTarget,
    indirectUnseen,
    spottedByFriendly
  } = opts;
  if (!isMelee && dist > w.range) return 0;
  if (!isMelee && att.engaged && w.blast > 0) return 0;
  if (w.oneShot && att.usedOneShot) return 0;
  if (w.oneShot) att.usedOneShot = true;

  const poolModels = att.pools
    .filter((p) => p.spec.role === w.ownerRole)
    .reduce((s, p) => s + p.modelsLeft, 0);
  if (poolModels <= 0) return 0;
  const startRoleModels = att.unit.subPools
    .filter((p) => p.role === w.ownerRole)
    .reduce((s, p) => s + p.maxModels, 0);

  const effCount =
    opts.overrideWeaponCount !== undefined
      ? opts.overrideWeaponCount
      : w.scalesWithModels
      ? Math.max(1, Math.round((w.count * poolModels) / Math.max(1, startRoleModels)))
      : w.count;

  const tgtModels = Math.max(1, getLiveModelsLeft(tgt));
  const tgtIsMV = tgt.unit.isMonster || tgt.unit.isVehicle;

  let totalShots = 0;
  for (let g = 0; g < effCount; g++) {
    let s = rollDiceExpr(w.attacks);
    if (!isMelee && w.rapidFire && dist <= w.range / 2) s += rollDiceExpr(w.rapidFire);
    if (!isMelee && w.blast > 0) s += w.blast * Math.floor(tgtModels / 5);
    if (isMelee && w.cleave > 0) s += w.cleave * Math.floor(tgtModels / 5);
    totalShots += s;
  }
  if (totalShots <= 0) return 0;

  // 11e Core 13.08 & 24.33 & 24.18 (v1.7): Benefit of Cover worsens BS by 1; Stealth grants Benefit of Cover
  const ignoresCoverActive = w.ignoresCover || Boolean(!isMelee && armyMeta.forTheGreaterGood && isSpottedTarget);
  const effectiveCover =
    !isMelee && ((cover && !ignoresCoverActive) || Boolean(indirectUnseen) || tgt.unit.stealth);

  // Hit Rolls
  let normalHits = 0;
  let autoWounds = 0;
  if (w.torrent) {
    normalHits = totalShots;
  } else {
    let effSkill = w.skill;
    if (!isMelee) {
      if (effectiveCover) effSkill += 1;
      if (armyMeta.forTheGreaterGood && isSpottedTarget) effSkill -= 1;
      if (armyMeta.doctrinaImperatives && att.stationary) effSkill -= 1; // Protector Imperative +1 BS
      if (armyMeta.voiceOfCommand && att.unit.isInfantry) effSkill -= 1; // Take Aim! +1 BS
      if (armyMeta.aiAdj?.plusOneBsRanged) effSkill -= 1;
    } else {
      if (armyMeta.doctrinaImperatives && !att.stationary) effSkill -= 1; // Conqueror Imperative +1 WS
      if (armyMeta.voiceOfCommand && att.unit.isInfantry) effSkill -= 1; // Fix Bayonets! +1 WS
      if (armyMeta.aiAdj?.plusOneWsMelee) effSkill -= 1;
    }

    let hitMod = 0;
    if (!isMelee && w.heavy && att.stationary) hitMod += 1;
    if (!isMelee && att.unit.plusHitAboveHalf && getLiveWoundsLeft(tgt) * 2 > tgt.unit.totalStartingWounds) hitMod += 1;
    if (!isMelee && att.unit.plusHitClosest) hitMod += 1;
    if (!isMelee && armyMeta.aiAdj?.plusOneHitRanged) hitMod += 1;
    if (isMelee && armyMeta.aiAdj?.plusOneHitMelee) hitMod += 1;
    if (!isMelee && att.engaged && (att.unit.isVehicle || att.unit.isMonster)) hitMod -= 1;
    if (att.unit.damagedThreshold > 0 && getLiveWoundsLeft(att) <= att.unit.damagedThreshold) hitMod -= 1;
    hitMod = Math.max(-1, Math.min(1, hitMod));

    const hitNeed = indirectUnseen
      ? att.stationary && spottedByFriendly
        ? 4
        : 6
      : Math.min(6, Math.max(2, effSkill - hitMod));
    const critThresh = !isMelee && w.conversion && dist > 12 ? 4 : 6;
    const sustExpr =
      w.sustained && restrictionMatchesTarget(w.sustainedRestriction, tgtIsMV) ? w.sustained : null;
    const bonusSust1 =
      (!isMelee && att.unit.sustainedWithin24 && dist <= 24 ? 1 : 0) +
      (!isMelee && att.unit.sustainedStationary && att.stationary ? 1 : 0);
    const useLethal =
      (w.lethal && restrictionMatchesTarget(w.lethalRestriction, tgtIsMV)) ||
      (isMelee && armyMeta.martialKatah && tgtIsMV);

    for (let i = 0; i < totalShots; i++) {
      let r = d6();
      let ok = r === 6 || (r !== 1 && r >= hitNeed);
      if (!ok && !indirectUnseen) {
        if (isOathTarget || (att.unit.rerollHitOnes && r === 1)) {
          r = d6();
          ok = r === 6 || (r !== 1 && r >= hitNeed);
        } else if (rrPool.hit > 0) {
          rrPool.hit--;
          r = d6();
          ok = r === 6 || (r !== 1 && r >= hitNeed);
        }
      }
      if (ok) {
        if (r >= critThresh) {
          if (sustExpr) normalHits += rollDiceExpr(sustExpr);
          if (bonusSust1 > 0 && r === 6) normalHits += bonusSust1;
          if (useLethal && r === 6) autoWounds++;
          else normalHits++;
        } else {
          normalHits++;
        }
      }
    }
  }

  // Wound Rolls
  const effS = w.strength;
  let tgtT = getActiveToughness(tgt);
  const contagionRange = round <= 1 ? 3 : round === 2 ? 6 : 9;
  if (
    (armyMeta.nurglesGiftContagion && dist <= contagionRange) ||
    (isMelee && armyMeta.aiAdj?.minusOneEnemyToughnessMelee)
  ) {
    tgtT = Math.max(1, tgtT - 1);
  }
  let baseWoundNeed = woundThreshold(effS, tgtT);
  let woundMod = 0;
  if (isMelee && w.lance && att.chargedThisTurn) woundMod += 1;
  if (!isMelee && att.unit.plusWoundIsolated) woundMod += 1;
  if (!isMelee && armyMeta.aiAdj?.plusOneWoundRanged) woundMod += 1;
  if (isMelee && armyMeta.aiAdj?.plusOneWoundMelee) woundMod += 1;
  if (tgt.unit.minusWoundHighS && effS > tgtT) woundMod -= 1;
  woundMod = Math.max(-1, Math.min(1, woundMod));

  let finalWoundNeed = Math.min(6, Math.max(2, baseWoundNeed - woundMod));
  let antiCritThresh = 6;
  for (const ar of w.antiRules) {
    if (tgt.unit.keywords.has(ar.keyword)) {
      antiCritThresh = Math.min(antiCritThresh, ar.threshold);
      finalWoundNeed = Math.min(finalWoundNeed, ar.threshold);
    }
  }

  const devActive = w.devWounds && restrictionMatchesTarget(w.devRestriction, tgtIsMV);
  let normWounds = autoWounds;
  let devWoundsCount = 0;

  for (let i = 0; i < normalHits; i++) {
    let r = d6();
    let ok = r >= antiCritThresh || (r !== 1 && r >= finalWoundNeed);
    if (!ok) {
      if (w.twinLinked || (att.unit.rerollWoundOnes && r === 1)) {
        r = d6();
        ok = r >= antiCritThresh || (r !== 1 && r >= finalWoundNeed);
      } else if (rrPool.wound > 0) {
        rrPool.wound--;
        r = d6();
        ok = r >= antiCritThresh || (r !== 1 && r >= finalWoundNeed);
      }
    }
    if (ok) {
      if (devActive && r >= antiCritThresh) devWoundsCount++;
      else normWounds++;
    }
  }

  // Resolve Saves & Damage packet by packet (respecting sub-pools & no spillover past unit death!)
  const meltaB = !isMelee && w.melta > 0 && dist <= w.range / 2 ? w.melta : 0;
  let totalLostW = 0;

  const rollPacketDmg = (): number => {
    let dv = rollDiceExpr(w.damage);
    if (w.damage.diceCount > 0) {
      if (!isMelee && att.unit.rerollAllDamageRanged && dv < w.damage.avg) {
        dv = rollDiceExpr(w.damage);
      } else if (rrPool.dmg > 0 && dv < w.damage.avg) {
        rrPool.dmg--;
        dv = rollDiceExpr(w.damage);
      }
    }
    return Math.max(1, dv + meltaB);
  };

  // Orks 11e Waaagh! Riled Up grants 5+ invulnerable save during Round 2
  const defRiledUp5Inv = Boolean(enemyMeta?.waaagh && round === 2);

  for (let i = 0; i < normWounds; i++) {
    if (!isLiveAlive(tgt)) break;
    const active = tgt.pools.find((p) => p.modelsLeft > 0)!.spec;
    const armor = active.sv + w.ap;
    let effInv = active.inv;
    if (defRiledUp5Inv) effInv = Math.min(effInv, 5);
    if (!isMelee && tgt.screened4Plus) effInv = Math.min(effInv, 4);
    const canUseInv = !(isMelee && active.invRangedOnly);
    const svNeed = canUseInv ? Math.min(armor, effInv) : armor;

    const sr = d6();
    if (sr === 1 || sr < svNeed) {
      const res = applySingleDamagePacket(tgt, rollPacketDmg());
      totalLostW += res.woundsLost;
    }
  }

  for (let i = 0; i < devWoundsCount; i++) {
    if (!isLiveAlive(tgt)) break;
    const res = applySingleDamagePacket(tgt, rollPacketDmg());
    totalLostW += res.woundsLost;
  }

  return totalLostW;
}

function unitDistance(a: LiveUnitState, b: LiveUnitState): number {
  return Math.max(1, Math.abs(a.pos - b.pos));
}

function makeFreshLiveSide(
  units: SimUnit[],
  startingGap: number,
  smartTactics: boolean,
  isSideA = true,
  coverMode: SimSettings['coverMode'] = 'standard'
): LiveUnitState[] {
  const dzDepth = startingGap >= 24 ? 6 : 4;
  const states: LiveUnitState[] = units.map((u) => {
    const maxRange = Math.max(
      0,
      ...u.rangedGroups.flatMap((g) => g.map((w) => w.range))
    );
    const isBackline = !u.meleeReliant && maxRange >= 36;
    const isValuableAsset = (u.isVehicle || u.isMonster) && !u.meleeReliant && coverMode === 'standard';
    const infOffset = u.infiltrators && coverMode === 'standard' ? 3 : 0;
    const assetBackstep = isValuableAsset && !isBackline ? 2 : 0;
    const startPos = isSideA
      ? isBackline
        ? 0
        : Math.max(0, dzDepth - assetBackstep) + infOffset
      : isBackline
      ? dzDepth * 2 + startingGap
      : dzDepth + startingGap + assetBackstep - infOffset;

    // 11e Deployment: Vehicles/Monsters/Mounted (non-Hidden units) deploy out of LoS behind obscuring ruins;
    // INFANTRY/BEASTS/SWARM deploy inside terrain Hidden (12" Gone-to-Ground / 15" base detection range)
    const deploysOutOfLos = coverMode === 'standard' && !u.canBeHidden && !u.isFortification;

    return {
      unit: u,
      pools: u.subPools.map((sp) => ({
        modelsLeft: sp.maxModels,
        curW: sp.woundsPerModel,
        spec: sp
      })),
      pos: startPos,
      engaged: false,
      stationary: false,
      advanced: false,
      chargedThisTurn: false,
      usedOneShot: false,
      outOfLos: deploysOutOfLos,
      lastRangedAttackTurn: -99,
      lastVisibleShotTurn: -99,
      embarkedInId: null,
      passengers: [],
      inReserve: u.isAircraft, // 23.01: Aircraft always start in Strategic Reserves
      reserveType: u.isAircraft ? 'strategic' : 'none',
      reserveArrivalRound: 2,
      usedMysteriousGuardian: false,
      screened4Plus: false,
      shootWoundsDealt: 0,
      meleeWoundsDealt: 0,
      ptsDestroyed: 0
    };
  });

  if (smartTactics) {
    // 1. Auto-embark short-range infantry (<=18" guns or melee) into eligible Transports!
    const transports = states
      .filter((s) => s.unit.transportCapacity > 0)
      .sort((a, b) => (a.unit.isDedicatedTransport === b.unit.isDedicatedTransport ? b.unit.pts - a.unit.pts : a.unit.isDedicatedTransport ? -1 : 1));

    const infantryCands = states
      .filter((s) => s.unit.isInfantry && s.unit.transportCapacity === 0 && !s.unit.isTerminator)
      .sort((a, b) => b.unit.pts - a.unit.pts);

    for (const tr of transports) {
      let capLeft = tr.unit.transportCapacity;
      for (const inf of infantryCands) {
        if (inf.embarkedInId) continue;
        if (inf.unit.isJumpPack && !tr.unit.canTransportJump) continue;
        if (inf.unit.isGravis && !tr.unit.canTransportGravis) continue;
        const maxGunRange = Math.max(0, ...inf.unit.rangedGroups.flatMap((g) => g.map((w) => w.range)));
        // Dedicated transports MUST embark someone; regular transports embark <=24" short-range/melee units
        if (!tr.unit.isDedicatedTransport && maxGunRange > 24) continue;
        const slotMult = inf.unit.isGravis ? 2 : 1;
        const slotsNeeded = inf.unit.totalStartingModels * slotMult;
        if (slotsNeeded <= capLeft) {
          inf.embarkedInId = tr.unit.id;
          tr.passengers.push(inf.unit.id);
          capLeft -= slotsNeeded;
        }
      }
    }

    // 2. Apply Knight Defender 4++ screen to up to 2 highest-value friendly Knights on Turn 1
    const hasDefender = states.some((s) => s.unit.defenderShield4Plus);
    if (hasDefender) {
      let screened = 0;
      for (const s of [...states].sort((a, b) => b.unit.pts - a.unit.pts)) {
        if (s.unit.defenderShield4Plus) continue;
        if (s.unit.isVehicle && screened < 2) {
          s.screened4Plus = true;
          screened++;
        }
      }
    }
  }

  return states;
}

// Compute single-phase Range Bracket alpha strike (Side A shooting/fighting into Side B)
function computeAlphaBracket(
  attackers: SimUnit[],
  attMeta: ReturnType<typeof detectArmyWideDefaults>,
  defenders: SimUnit[],
  defMeta: ReturnType<typeof detectArmyWideDefaults>,
  dist: number,
  includeMelee: boolean,
  cover: boolean,
  trials: number
): { avgWounds: number; avgPtsKilled: number; iqr: [number, number] } {
  if (attackers.length === 0 || defenders.length === 0) {
    return { avgWounds: 0, avgPtsKilled: 0, iqr: [0, 0] };
  }
  const woundSamples = new Float64Array(trials);
  let ptsKilledSum = 0;

  for (let t = 0; t < trials; t++) {
    const attSide = makeFreshLiveSide(attackers, dist, false, true, 'open');
    const defSide = makeFreshLiveSide(defenders, dist, false, false, 'open');
    for (const a of attSide) {
      if (includeMelee) {
        const effM =
          a.unit.M +
          (a.unit.ramJetsD3Move ? d3() : 0) +
          (attMeta.battleFocus ? 2 : 0);
        const standOff = a.unit.meleeReliant ? 2.01 : Math.min(dist, 6);
        a.pos = Math.min(Math.max(0, dist - standOff), effM);
      } else {
        a.pos = 0;
      }
      a.stationary = dist >= 15 && !includeMelee;
      a.chargedThisTurn = false;
      a.engaged = false;
      a.inReserve = false;
      a.outOfLos = false;
    }
    for (const d of defSide) {
      d.pos = dist;
      d.inReserve = false;
      d.outOfLos = false;
    }

    // Oath target / Spotted target = highest-points defender
    const oathTarget = attMeta.oathOfMoment
      ? [...defSide].sort((a, b) => b.unit.pts - a.unit.pts)[0]?.unit.id || null
      : null;
    const spottedTarget =
      attMeta.forTheGreaterGood && attSide.length >= 2
        ? [...defSide].sort((a, b) => b.unit.pts - a.unit.pts)[0]?.unit.id || null
        : null;

    let totalW = 0;
    // Shooting
    for (const att of attSide) {
      const shootDist = Math.max(1, Math.abs(dist - att.pos));
      const rrPool = {
        hit: att.unit.rerollOneHit ? 1 : 0,
        wound: att.unit.rerollOneWound ? 1 : 0,
        dmg: att.unit.rerollOneDamage ? 1 : 0
      };
      // Sort weapon groups from highest max damage to lowest so single-die rerolls go to big guns first
      const sortedGroups = [...att.unit.rangedGroups].sort(
        (ga, gb) => Math.max(...gb.map((w) => w.damage.avg)) - Math.max(...ga.map((w) => w.damage.avg))
      );
      for (const grp of sortedGroups) {
        const aliveDefs = defSide.filter(isLiveAlive);
        if (aliveDefs.length === 0) break;
        let bestTgt = aliveDefs[0];
        let bestW = grp[0];
        let bestScore = -1;
        for (const candTgt of aliveDefs) {
          const unitValRatio = candTgt.unit.pts / Math.max(1, candTgt.unit.totalStartingWounds);
          for (const candW of grp) {
            const ev = estimateWeaponEv(candW, att, candTgt, shootDist, cover, false) * unitValRatio;
            if (ev > bestScore) {
              bestScore = ev;
              bestTgt = candTgt;
              bestW = candW;
            }
          }
        }
        if (bestScore <= 0) continue;
        totalW += executeWeaponAttack(bestW, att, bestTgt, {
          dist: shootDist,
          cover,
          isMelee: false,
          rrPool,
          armyMeta: attMeta,
          enemyMeta: defMeta,
          round: 2,
          isOathTarget: bestTgt.unit.id === oathTarget,
          isSpottedTarget: bestTgt.unit.id === spottedTarget
        });
      }
    }

    // Melee + Charge Distance Roll + Charge Mortals
    if (includeMelee) {
      let usedCrushing = false;
      const baseChargeBonus =
        (attMeta.blessingsOfKhorne ? 1 : 0) + (attMeta.aiAdj?.plusChargeRoll || 0);
      for (const att of attSide) {
        const aliveDefs = defSide.filter(isLiveAlive);
        if (aliveDefs.length === 0) break;
        const wantsCharge =
          att.unit.meleeReliant ||
          att.unit.hammerOfWrath4Plus ||
          att.unit.freeCrushingImpact ||
          att.unit.meleeGroups.some((gr) => gr.some((w) => w.attacks.avg * w.count >= 12));
        if (!wantsCharge) continue;

        const chargeDist = Math.max(1, Math.abs(dist - att.pos));
        if (chargeDist > 12) continue;
        const chargeNeed = Math.max(3, Math.ceil(chargeDist));
        const chargeBonus = baseChargeBonus + att.unit.plusChargeBonus;
        let cRoll = d6() + d6() + chargeBonus;
        if (cRoll < chargeNeed && att.unit.rerollCharges) {
          cRoll = d6() + d6() + chargeBonus;
        }
        if (cRoll < chargeNeed) continue;
        att.chargedThisTurn = true;

        aliveDefs.sort((a, b) => b.unit.pts - a.unit.pts);
        const mTgt = aliveDefs[0];

        if (att.unit.hammerOfWrath4Plus) {
          const mCnt = getLiveModelsLeft(att);
          for (let i = 0; i < mCnt; i++) {
            if (d6() >= 4) totalW += applySingleDamagePacket(mTgt, 1).woundsLost;
          }
        }
        if (
          (att.unit.freeCrushingImpact || (att.unit.freeStratPerTurn && !usedCrushing && att.unit.isVehicle)) &&
          isLiveAlive(mTgt)
        ) {
          if (!att.unit.freeCrushingImpact) usedCrushing = true;
          let mw = 0;
          for (let i = 0; i < att.unit.T; i++) if (d6() >= 5) mw++;
          mw = Math.min(6, mw);
          for (let i = 0; i < mw; i++) totalW += applySingleDamagePacket(mTgt, 1).woundsLost;
        }

        const rrPool = {
          hit: att.unit.rerollOneHit && attMeta.codeChivalricMartial ? 1 : 0,
          wound: att.unit.rerollOneWound && attMeta.codeChivalricMartial ? 1 : 0,
          dmg: 0
        };

        // Select best primary melee weapon per role (bodyguard vs attached) + any Extra Attacks weapons!
        for (const role of ['bodyguard', 'attached'] as const) {
          const roleGroups = att.unit.meleeGroups.filter((g) => g[0]?.ownerRole === role);
          if (roleGroups.length === 0 || !isLiveAlive(mTgt)) continue;
          let bestW: ParsedSimWeapon | null = null;
          let bestEv = -1;
          for (const grp of roleGroups) {
            for (const candW of grp) {
              const ev = estimateWeaponEv(candW, att, mTgt, 0, false, true);
              if (ev > bestEv) {
                bestEv = ev;
                bestW = candW;
              }
            }
          }
          if (bestW && bestEv > 0) {
            totalW += executeWeaponAttack(bestW, att, mTgt, {
              dist: 0,
              cover: false,
              isMelee: true,
              rrPool,
              armyMeta: attMeta,
              enemyMeta: defMeta,
              round: 2,
              isOathTarget: mTgt.unit.id === oathTarget
            });
          }
        }

        for (const grp of att.unit.extraMeleeGroups) {
          if (!isLiveAlive(mTgt)) break;
          totalW += executeWeaponAttack(grp[0], att, mTgt, {
            dist: 0,
            cover: false,
            isMelee: true,
            rrPool,
            armyMeta: attMeta,
            enemyMeta: defMeta,
            round: 2,
            isOathTarget: mTgt.unit.id === oathTarget
          });
        }
      }
    }

    woundSamples[t] = totalW;
    let killedPts = 0;
    for (const d of defSide) {
      const fracLost = 1 - getLiveWoundsLeft(d) / Math.max(1, d.unit.totalStartingWounds);
      killedPts += d.unit.pts * Math.max(0, Math.min(1, fracLost));
    }
    ptsKilledSum += killedPts;
  }

  woundSamples.sort();
  const mean = woundSamples.reduce((a, b) => a + b, 0) / trials;
  return {
    avgWounds: mean,
    avgPtsKilled: ptsKilledSum / trials,
    iqr: [
      Math.round(woundSamples[Math.floor(trials * 0.25)]),
      Math.round(woundSamples[Math.floor(trials * 0.75)])
    ]
  };
}

// Run 4-Round Turn-by-Turn Battle Simulation for a fixed turn order (firstIsA: true | false) and startingGap
function simulateFourRoundMatch(
  unitsA: SimUnit[],
  metaA: ReturnType<typeof detectArmyWideDefaults>,
  unitsB: SimUnit[],
  metaB: ReturnType<typeof detectArmyWideDefaults>,
  firstIsA: boolean,
  settings: SimSettings,
  startingGap: number,
  gamesCount: number
) {
  const dzDepth = startingGap >= 24 ? 6 : 4;
  const totalPtsA = Math.max(1, unitsA.reduce((s, u) => s + u.pts, 0));
  const totalPtsB = Math.max(1, unitsB.reduce((s, u) => s + u.pts, 0));
  const totalWoundsA = Math.max(1, unitsA.reduce((s, u) => s + u.totalStartingWounds, 0));
  const totalWoundsB = Math.max(1, unitsB.reduce((s, u) => s + u.totalStartingWounds, 0));

  const roundAgg = [1, 2, 3, 4].map((round) => ({
    round,
    aShootW: 0,
    aMeleeW: 0,
    bShootW: 0,
    bMeleeW: 0,
    aPtsLeft: 0,
    bPtsLeft: 0,
    aWoundsLeft: 0,
    bWoundsLeft: 0,
    aTablings: 0,
    bTablings: 0
  }));

  const mvpAccA = new Map<string, { shootW: number; meleeW: number; ptsKilled: number; survived: number }>();
  const mvpAccB = new Map<string, { shootW: number; meleeW: number; ptsKilled: number; survived: number }>();
  for (const u of unitsA) mvpAccA.set(u.id, { shootW: 0, meleeW: 0, ptsKilled: 0, survived: 0 });
  for (const u of unitsB) mvpAccB.set(u.id, { shootW: 0, meleeW: 0, ptsKilled: 0, survived: 0 });

  let winsA = 0;
  let winsB = 0;

  for (let g = 0; g < gamesCount; g++) {
    const sideA = makeFreshLiveSide(unitsA, startingGap, settings.smartTactics, true, settings.coverMode);
    const sideB = makeFreshLiveSide(unitsB, startingGap, settings.smartTactics, false, settings.coverMode);
    const mapA = new Map(sideA.map((s) => [s.unit.id, s]));
    const mapB = new Map(sideB.map((s) => [s.unit.id, s]));
    let turnSeq = 0;

    // 11e Reserves & Deep Strike (8" arrival in Round 2/3):
    // Both players deploy eligible Deep Strike threats in Reserves (up to 50% pts & 50% units cap);
    // Going Second also stages vulnerable non-Deep Strike short-range/melee units in Strategic Reserves.
    const setupReservesAndDeepStrike = (
      side: LiveUnitState[],
      totalPts: number,
      isGoingSecond: boolean
    ) => {
      if (!settings.smartTactics || side.length <= 1) return;
      const ptsCap = totalPts * 0.5;
      const unitCap = Math.max(1, Math.floor(side.length / 2));
      let resPts = side.filter((s) => s.inReserve).reduce((sum, s) => sum + s.unit.pts, 0);
      let resCount = side.filter((s) => s.inReserve).length;

      // 1. Deep Strike units (both Going First & Going Second): arrive Round 2/3 more than 8" from enemies
      const dsCands = side
        .filter(
          (s) =>
            !s.inReserve &&
            !s.embarkedInId &&
            s.passengers.length === 0 &&
            !s.unit.defenderShield4Plus &&
            !s.unit.isFortification &&
            s.unit.hasDeepStrike
        )
        .filter((s) => {
          const maxRng = Math.max(0, ...s.unit.rangedGroups.flatMap((gr) => gr.map((w) => w.range)));
          // Keep pure long-range 36"+ fire-support units on board unless going second; deep strike melee/short-range/elites
          return isGoingSecond || s.unit.meleeReliant || maxRng <= 24 || s.unit.isTerminator || s.unit.isJumpPack || s.unit.hasMysteriousGuardian;
        })
        .sort((a, b) => b.unit.pts - a.unit.pts);

      let deepStrikePlaced = 0;
      for (const c of dsCands) {
        if (resCount >= unitCap) break;
        if (resPts + c.unit.pts <= ptsCap) {
          c.inReserve = true;
          c.reserveType = 'deep_strike';
          // Primary wave drops Round 2; stagger 3rd+ deep strike unit to Round 3 for counter-drop pressure
          c.reserveArrivalRound = deepStrikePlaced >= 2 && !isGoingSecond ? 3 : 2;
          deepStrikePlaced++;
          resPts += c.unit.pts;
          resCount++;
        }
      }

      // 2. Going Second Strategic Reserves for vulnerable non-Deep Strike short-range / melee units
      if (!isGoingSecond) return;
      const stratCands = side
        .filter(
          (s) =>
            !s.inReserve &&
            !s.embarkedInId &&
            s.passengers.length === 0 &&
            !s.unit.defenderShield4Plus &&
            !s.unit.isFortification &&
            !s.unit.hasDeepStrike
        )
        .filter((s) => {
          const maxRng = Math.max(0, ...s.unit.rangedGroups.flatMap((gr) => gr.map((w) => w.range)));
          if (startingGap <= 20 && settings.coverMode === 'standard' && s.unit.meleeReliant && s.unit.M >= 10) {
            return false;
          }
          return maxRng <= 24 || s.unit.meleeReliant;
        })
        .sort((a, b) => b.unit.pts - a.unit.pts);

      for (const c of stratCands) {
        if (resCount >= unitCap) break;
        if (resPts + c.unit.pts <= ptsCap) {
          c.inReserve = true;
          c.reserveType = 'strategic';
          c.reserveArrivalRound = 2;
          resPts += c.unit.pts;
          resCount++;
        }
      }
    };

    setupReservesAndDeepStrike(sideA, totalPtsA, !firstIsA);
    setupReservesAndDeepStrike(sideB, totalPtsB, firstIsA);

    const runPlayerTurn = (
      active: LiveUnitState[],
      activeMap: Map<string, LiveUnitState>,
      activeMeta: ReturnType<typeof detectArmyWideDefaults>,
      enemy: LiveUnitState[],
      enemyMap: Map<string, LiveUnitState>,
      round: number,
      isSideA: boolean
    ) => {
      if (!enemy.some(isLiveAlive) || !active.some(isLiveAlive)) return;
      turnSeq++;
      const enemyMetaRef = isSideA ? metaB : metaA;

      let cp = 2;
      const dir = isSideA ? 1 : -1;
      const devDoc = activeMeta.combatDoctrines && round === 1;
      const assDoc = (activeMeta.assaultDocT2 || activeMeta.waaagh) && round === 2;
      const advShootAny =
        devDoc ||
        (activeMeta.waaagh && round === 2) ||
        activeMeta.thrillSeekers ||
        Boolean(activeMeta.aiAdj?.advanceAndShootAllTurns);
      const advChargeAny =
        assDoc ||
        activeMeta.thrillSeekers ||
        Boolean(activeMeta.aiAdj?.advanceAndChargeAllTurns);

      const getClosestEnemy = (fromPos: number): LiveUnitState | null => {
        const aliveE = enemy.filter((e) => isLiveAlive(e) && !e.embarkedInId && !e.inReserve);
        if (aliveE.length === 0) return null;
        aliveE.sort((a, b) => Math.abs(a.pos - fromPos) - Math.abs(b.pos - fromPos));
        return aliveE[0];
      };

      const stepToward = (fromPos: number, targetPos: number, maxStep: number, minStandOff = 2): number => {
        const curGap = Math.abs(targetPos - fromPos);
        if (curGap <= minStandOff) return fromPos;
        const moveAmt = Math.min(maxStep, curGap - minStandOff);
        return fromPos + Math.sign(targetPos - fromPos || dir) * moveAmt;
      };

      // 1. Command phase regeneration & Reanimation Protocols
      for (const u of active) {
        if (!isLiveAlive(u)) continue;
        if (u.unit.regenPerTurn > 0 && !u.inReserve && !u.embarkedInId) {
          const p = u.pools.find((x) => x.modelsLeft > 0 && x.curW < x.spec.woundsPerModel);
          if (p) p.curW = Math.min(p.spec.woundsPerModel, p.curW + u.unit.regenPerTurn);
        }
        if (activeMeta.reanimationD3 && !u.inReserve && !u.embarkedInId) {
          let healLeft = d3();
          while (healLeft > 0) {
            const woundedPool = u.pools.find((x) => x.modelsLeft > 0 && x.curW < x.spec.woundsPerModel);
            if (woundedPool) {
              woundedPool.curW++;
              healLeft--;
            } else {
              const revivePool = u.pools.find((x) => x.spec.role === 'bodyguard' && x.modelsLeft < x.spec.maxModels);
              if (revivePool) {
                revivePool.modelsLeft++;
                revivePool.curW = 1;
                healLeft--;
              } else {
                break;
              }
            }
          }
        }
        if (round > 1) u.screened4Plus = false;
      }

      // 2. Movement & Reserves Arrival
      for (const u of active) {
        if (!isLiveAlive(u) || u.embarkedInId) continue;
        u.stationary = false;
        u.advanced = false;
        u.chargedThisTurn = false;
        if (u.engaged) {
          if (!enemy.some((e) => isLiveAlive(e) && !e.embarkedInId && !e.inReserve && unitDistance(u, e) <= 2)) {
            u.engaged = false;
          } else {
            continue;
          }
        }

        const nearestE = getClosestEnemy(u.pos);
        const enemyFrontPos = nearestE ? nearestE.pos : isSideA ? dzDepth + startingGap : dzDepth;

        if (u.inReserve) {
          const readyToArrive = round >= u.reserveArrivalRound || u.usedMysteriousGuardian;
          if (readyToArrive) {
            const isDeepStrikeArrival =
              u.reserveType === 'deep_strike' || u.unit.hasDeepStrike || u.usedMysteriousGuardian;
            u.inReserve = false;
            u.reserveType = 'none';
            u.outOfLos = false;
            // 11e Deep Strike arrives >8" away (8" charge roll needed & puts 18" melta/RF in half-range);
            // standard Strategic Reserves walk on from board edges (~9" away)
            const arrivalGap = isDeepStrikeArrival ? 8 : 9;
            u.pos = enemyFrontPos - dir * arrivalGap;
          }
          continue;
        }

        const curDist = Math.abs(enemyFrontPos - u.pos);
        const effM =
          u.unit.M +
          (u.unit.ramJetsD3Move ? d3() : 0) +
          (activeMeta.battleFocus && round <= 2 ? 2 : 0);
        const allRanged = u.unit.rangedGroups.flatMap((gr) => gr);
        const maxGunRng = Math.max(0, ...allRanged.map((w) => w.range));
        const hasDirectGuns = allRanged.some((w) => !w.indirectFire);
        const hasIndirectOnly = allRanged.length > 0 && !hasDirectGuns;
        const hasMelta = allRanged.some((w) => w.melta > 0);
        const hasConversion = allRanged.some((w) => w.conversion);
        const wantsMelee = u.unit.meleeReliant;
        const canAdvAndCharge = advChargeAny || u.unit.advanceAndCharge;

        // Helper: check if stepping into firing lane from candidate pos reveals any legal direct-fire enemy target
        const flankDistHere = round <= 1 ? 6 : 9;
        const hasVisibleTargetFromPos = (candPos: number): boolean => {
          if (!hasDirectGuns) return false;
          for (const e of enemy) {
            if (!isLiveAlive(e) || e.embarkedInId || e.inReserve) continue;
            const d = Math.max(1, Math.abs(candPos - e.pos));
            if (d > maxGunRng) continue;
            if (e.unit.loneOperativeRange > 0 && d > e.unit.loneOperativeRange) continue;
            if (settings.coverMode === 'standard') {
              if (e.outOfLos && d > flankDistHere) continue;
              if (isUnitHidden(e, turnSeq, settings.coverMode)) {
                const gone = isUnitGoneToGround(e, turnSeq, settings.coverMode);
                if (d > (gone ? 12 : 15) + u.unit.detectionBonus) continue;
              }
            }
            return true;
          }
          return false;
        };

        // Transport Disembark logic
        // On Round 1 with standard terrain, transports stage behind midfield obscuring ruins rather than
        // dumping fragile squads into open fire lanes unless a visible enemy is already within <=15"
        const transportShouldDisembarkNow =
          u.passengers.length > 0 &&
          (round >= 2
            ? curDist <= 21
            : settings.coverMode === 'open'
            ? curDist <= 21
            : curDist <= 15 && hasVisibleTargetFromPos(stepToward(u.pos, enemyFrontPos, effM, 5)));

        if (transportShouldDisembarkNow) {
          u.pos = stepToward(u.pos, enemyFrontPos, effM, 5);
          u.outOfLos = settings.coverMode === 'standard' && !hasVisibleTargetFromPos(u.pos) && curDist > flankDistHere;
          for (const pid of u.passengers) {
            const pass = activeMap.get(pid);
            if (pass && pass.embarkedInId === u.unit.id) {
              pass.embarkedInId = null;
              pass.pos = stepToward(u.pos, enemyFrontPos, 3, 2);
              pass.outOfLos = false;
            }
          }
          u.passengers = [];
          continue;
        }

        // Round 1 transport staging behind midfield cover
        if (u.passengers.length > 0 && round === 1 && settings.coverMode === 'standard' && settings.smartTactics) {
          const stageStep = curDist > effM + 14 ? effM + d6() : effM;
          u.pos = stepToward(u.pos, enemyFrontPos, stageStep, 13);
          if (stageStep > effM) u.advanced = true;
          u.outOfLos = true;
          continue;
        }

        // Pure Indirect-Fire platform: stays safely out of LoS & Stationary
        if (hasIndirectOnly && !wantsMelee) {
          u.stationary = true;
          if (settings.coverMode === 'standard' && !u.unit.canBeHidden) u.outOfLos = true;
          continue;
        }

        if (hasConversion && !wantsMelee) {
          const canSeeNow = hasVisibleTargetFromPos(u.pos);
          if (curDist > 24 || (!canSeeNow && round >= 2)) {
            u.pos = stepToward(u.pos, enemyFrontPos, effM, 13);
            if (settings.coverMode === 'standard' && (hasVisibleTargetFromPos(u.pos) || round >= 2)) {
              u.outOfLos = false;
            }
          } else if (canSeeNow) {
            u.stationary = true;
            u.outOfLos = false;
          } else {
            u.stationary = true;
          }
          continue;
        }

        if (!wantsMelee && !hasMelta && maxGunRng >= 36 && curDist <= maxGunRng) {
          const canSeeFromHere = hasVisibleTargetFromPos(u.pos);
          if (canSeeFromHere) {
            u.stationary = true;
            u.outOfLos = false;
            continue;
          }
          // Round 1: If all enemies are hidden/out of LoS behind ruins, keep valuable long-range assets safely out of LoS
          if (round === 1 && settings.coverMode === 'standard' && settings.smartTactics && u.outOfLos) {
            u.stationary = true;
            continue;
          }
          // Round 2+: Step out to claim firing lanes / push midfield
          u.pos = stepToward(u.pos, enemyFrontPos, Math.min(effM, 6), 12);
          u.outOfLos = false;
          continue;
        }

        // Round 1 Tactical Staging on 11e Terrain Boards:
        // Vehicles, Monsters, and mid-range/melee assets stage behind midfield obscuring ruins instead of
        // walking into open cross-table shooting lanes when no target is visible or realistically chargeable.
        if (round === 1 && settings.coverMode === 'standard' && settings.smartTactics) {
          const maxAdvMove = effM + 3.5;
          const canThreatenT1Charge =
            wantsMelee &&
            ((canAdvAndCharge && curDist - maxAdvMove <= 9) || (!canAdvAndCharge && curDist - effM <= 9));

          if (!canThreatenT1Charge) {
            const candidatePos = stepToward(u.pos, enemyFrontPos, wantsMelee ? effM : Math.min(effM, 6), 13);
            const seesAfterStage = hasVisibleTargetFromPos(candidatePos);
            if (!seesAfterStage) {
              // Stage safely behind midfield terrain (Vehicles/Monsters stay outOfLos; Infantry stays Hidden >12"/15")
              u.pos = candidatePos;
              if (!u.unit.canBeHidden) {
                u.outOfLos = true;
              }
              continue;
            }
            // Valuable non-melee Vehicles/Monsters only step into the open if a worthwhile visible target is exposed
            if (!wantsMelee && (u.unit.isVehicle || u.unit.isMonster) && u.outOfLos) {
              u.pos = candidatePos;
              u.outOfLos = false;
              continue;
            }
          }
        }

        const shouldAdvance =
          (advShootAny && !wantsMelee && maxGunRng <= 24) ||
          (u.passengers.length > 0 && curDist > effM + 10) ||
          (canAdvAndCharge && wantsMelee && curDist > effM + 3) ||
          (wantsMelee &&
            !canAdvAndCharge &&
            curDist > effM + 10 &&
            !u.unit.hasEffectiveLongRangeShooting &&
            (curDist - effM > maxGunRng || maxGunRng <= 12));

        if (shouldAdvance) {
          u.pos = stepToward(u.pos, enemyFrontPos, effM + d6(), 2.01);
          u.advanced = true;
        } else {
          u.pos = stepToward(u.pos, enemyFrontPos, effM, wantsMelee ? 2.01 : 8);
        }

        if (settings.coverMode === 'standard' && u.outOfLos) {
          const closeToCharge = wantsMelee && Math.abs(enemyFrontPos - u.pos) <= 10;
          const seesTarget = hasVisibleTargetFromPos(u.pos);
          if (closeToCharge || seesTarget || (round >= 2 && hasDirectGuns && !wantsMelee)) {
            u.outOfLos = false;
          }
        }
      }

      // Explosives Stratagem (1 CP -> 6D6 on 4+ = ~3 MW within 8")
      let turnShootW = 0;
      if (cp > 0) {
        let bestExpPair: { carrier: LiveUnitState; target: LiveUnitState } | null = null;
        for (const u of active) {
          if (!isLiveAlive(u) || u.embarkedInId || u.inReserve || u.engaged || u.advanced || !u.unit.hasExplosives) continue;
          const in8 = enemy
            .filter((e) => isLiveAlive(e) && !e.embarkedInId && !e.inReserve && !e.engaged && unitDistance(u, e) <= 8)
            .sort((a, b) => b.unit.pts - a.unit.pts)[0];
          if (in8) {
            bestExpPair = { carrier: u, target: in8 };
            break;
          }
        }
        if (bestExpPair) {
          cp--;
          const { carrier: expCarrier, target: nearEnemy } = bestExpPair;
          const wBefore = getLiveWoundsLeft(nearEnemy);
          for (let i = 0; i < 6; i++) {
            if (d6() >= 4) applySingleDamagePacket(nearEnemy, 1);
          }
          const dealt = wBefore - getLiveWoundsLeft(nearEnemy);
          turnShootW += dealt;
          expCarrier.shootWoundsDealt += dealt;
          expCarrier.ptsDestroyed += (dealt / Math.max(1, nearEnemy.unit.totalStartingWounds)) * nearEnemy.unit.pts;
        }
      }

      // 3. Shooting Phase
      const onBoardAllies = active.filter((a) => isLiveAlive(a) && !a.embarkedInId && !a.inReserve);
      const oathTargetId = activeMeta.oathOfMoment
        ? enemy
            .filter((e) => isLiveAlive(e) && !e.embarkedInId && !e.inReserve)
            .sort((a, b) => b.unit.pts - a.unit.pts)[0]?.unit.id || null
        : null;
      const spottedTargetId =
        activeMeta.forTheGreaterGood && onBoardAllies.length >= 2
          ? enemy
              .filter(
                (e) =>
                  isLiveAlive(e) &&
                  !e.embarkedInId &&
                  !e.inReserve &&
                  onBoardAllies.some((ally) => canUnitSeeTarget(ally, e, turnSeq, settings.coverMode, round).visible)
              )
              .sort((a, b) => b.unit.pts - a.unit.pts)[0]?.unit.id || null
          : null;

      // On Round 1 with 11e tournament terrain, narrow cross-board firing lanes limit how many units
      // can simultaneously draw direct LoS >18" across midfield ruin footprints.
      let r1LongFiringLanesUsed = 0;
      const r1MaxLongLanes = startingGap >= 24 ? 2 : 3;

      for (const att of active) {
        if (!isLiveAlive(att) || att.embarkedInId || att.inReserve) continue;
        if (att.advanced && !advShootAny && !att.unit.rangedGroups.some((gr) => gr.some((w) => w.assault))) continue;
        if (att.engaged && !att.unit.isVehicle && !att.unit.isMonster) continue;

        // Hidden Preservation: melee Infantry/Beasts/Swarms won't throw away Hidden on weak <=12" pistols when out of detection/charge range
        if (
          settings.smartTactics &&
          settings.coverMode === 'standard' &&
          !att.unit.shootWhileHidden &&
          isUnitHidden(att, turnSeq, settings.coverMode)
        ) {
          const attWantsMelee = att.unit.meleeReliant;
          const maxAttRng = Math.max(0, ...att.unit.rangedGroups.flatMap((gr) => gr.map((w) => w.range)));
          const nearestE = getClosestEnemy(att.pos);
          const distToNearest = nearestE ? unitDistance(att, nearestE) : 99;
          if (attWantsMelee && maxAttRng <= 12 && distToNearest > 12) {
            continue;
          }
        }

        const rrPool = {
          hit: att.unit.rerollOneHit ? 1 : 0,
          wound: att.unit.rerollOneWound ? 1 : 0,
          dmg: att.unit.rerollOneDamage ? 1 : 0
        };

        const sortedGroups = [...att.unit.rangedGroups].sort(
          (ga, gb) => Math.max(...gb.map((w) => w.damage.avg)) - Math.max(...ga.map((w) => w.damage.avg))
        );

        let attDidShoot = false;
        let attUsedDirectLoS = false;
        let attClaimedR1LongLane = false;

        for (const grp of sortedGroups) {
          if (att.advanced && !advShootAny && !grp.some((w) => w.assault)) continue;
          const grpHasIndirect = grp.some((w) => w.indirectFire);

          const legalTargets = enemy.filter((e) => {
            if (!isLiveAlive(e) || e.embarkedInId || e.inReserve) return false;
            if (e.engaged && !grp.every((w) => w.blast === 0)) return false;
            const vis = canUnitSeeTarget(att, e, turnSeq, settings.coverMode, round);
            if (!vis.visible) return grpHasIndirect && vis.allowIndirect;
            // Round 1 cross-table firing lane cap (>18" direct LoS across midfield ruins)
            if (round === 1 && settings.coverMode === 'standard' && unitDistance(att, e) > 18) {
              if (!attClaimedR1LongLane && r1LongFiringLanesUsed >= r1MaxLongLanes) {
                return grpHasIndirect && vis.allowIndirect;
              }
            }
            return true;
          });
          if (legalTargets.length === 0) continue;

          let bestTgt = legalTargets[0];
          let bestW = grp[0];
          let bestScore = -1;
          let bestIndirectUnseen = false;
          for (const candTgt of legalTargets) {
            const dCheck = unitDistance(att, candTgt);
            const coverHere = settings.coverMode === 'standard' && dCheck > 12;
            const valPerW = candTgt.unit.pts / Math.max(1, candTgt.unit.totalStartingWounds);
            const rawVis = canUnitSeeTarget(att, candTgt, turnSeq, settings.coverMode, round);
            const laneBlocked =
              round === 1 &&
              settings.coverMode === 'standard' &&
              dCheck > 18 &&
              !attClaimedR1LongLane &&
              r1LongFiringLanesUsed >= r1MaxLongLanes;
            const visVisible = rawVis.visible && !laneBlocked;
            for (const candW of grp) {
              if (!visVisible && !candW.indirectFire) continue;
              const indUnseen = !visVisible && candW.indirectFire;
              const ev = estimateWeaponEv(candW, att, candTgt, dCheck, coverHere, false, indUnseen) * valPerW;
              if (ev > bestScore) {
                bestScore = ev;
                bestTgt = candTgt;
                bestW = candW;
                bestIndirectUnseen = indUnseen;
              }
            }
          }
          if (bestScore <= 0) continue;

          attDidShoot = true;
          if (!bestW.indirectFire) {
            attUsedDirectLoS = true;
            if (
              round === 1 &&
              settings.coverMode === 'standard' &&
              !attClaimedR1LongLane &&
              unitDistance(att, bestTgt) > 18
            ) {
              attClaimedR1LongLane = true;
              r1LongFiringLanesUsed++;
            }
          }

          const dActual = unitDistance(att, bestTgt);
          const coverActual = settings.coverMode === 'standard' && dActual > 12;
          const spottedByFriendly = bestIndirectUnseen
            ? active.some(
                (ally) =>
                  ally !== att &&
                  isLiveAlive(ally) &&
                  !ally.embarkedInId &&
                  !ally.inReserve &&
                  canUnitSeeTarget(ally, bestTgt, turnSeq, settings.coverMode, round).visible
              )
            : false;

          const wasAlive = isLiveAlive(bestTgt);
          const dealt = executeWeaponAttack(bestW, att, bestTgt, {
            dist: dActual,
            cover: coverActual,
            isMelee: false,
            rrPool,
            armyMeta: activeMeta,
            enemyMeta: enemyMetaRef,
            round,
            isOathTarget: bestTgt.unit.id === oathTargetId,
            isSpottedTarget: bestTgt.unit.id === spottedTargetId,
            indirectUnseen: bestIndirectUnseen,
            spottedByFriendly
          });
          turnShootW += dealt;
          att.shootWoundsDealt += dealt;
          att.ptsDestroyed += (dealt / Math.max(1, bestTgt.unit.totalStartingWounds)) * bestTgt.unit.pts;

          // Emergency disembark if transport destroyed!
          if (wasAlive && !isLiveAlive(bestTgt) && bestTgt.passengers.length > 0) {
            for (const pid of bestTgt.passengers) {
              const pass = enemyMap.get(pid);
              if (pass && pass.embarkedInId === bestTgt.unit.id) {
                pass.embarkedInId = null;
                pass.pos = bestTgt.pos;
                pass.outOfLos = false;
                const mCnt = getLiveModelsLeft(pass);
                for (let m = 0; m < mCnt; m++) {
                  if (d6() === 1) applySingleDamagePacket(pass, 1);
                }
              }
            }
            bestTgt.passengers = [];
          }
        }

        if (attDidShoot) {
          att.lastRangedAttackTurn = turnSeq;
          if (!att.unit.shootWhileHidden) {
            att.lastVisibleShotTurn = turnSeq;
          }
          if (attUsedDirectLoS) {
            att.outOfLos = false;
          }
        }
      }

      // 4. Charge & Fight Phase
      let turnMeleeW = 0;
      let usedCrushingThisPhase = false;
      const baseChargeBonus =
        (activeMeta.blessingsOfKhorne ? 1 : 0) + (activeMeta.aiAdj?.plusChargeRoll || 0);
      for (const att of active) {
        if (!isLiveAlive(att) || att.embarkedInId || att.inReserve || att.engaged || att.unit.isAircraft) continue;
        if (att.advanced && !advChargeAny && !att.unit.advanceAndCharge) continue;
        const wantsCharge =
          att.unit.meleeReliant ||
          att.unit.hammerOfWrath4Plus ||
          att.unit.freeCrushingImpact ||
          att.unit.meleeGroups.some((gr) => gr.some((w) => w.attacks.avg * w.count >= 12));
        if (!wantsCharge) continue;

        const legalChargeTargets = enemy
          .filter((e) => isLiveAlive(e) && !e.embarkedInId && !e.inReserve && !e.unit.isAircraft && unitDistance(att, e) <= 12)
          .sort((a, b) => unitDistance(att, a) - unitDistance(att, b) || b.unit.pts - a.unit.pts);
        if (legalChargeTargets.length === 0) continue;

        const cTgt = legalChargeTargets[0];
        const chargeNeed = Math.max(3, Math.ceil(unitDistance(att, cTgt)));
        const chargeBonus = baseChargeBonus + att.unit.plusChargeBonus;

        let cRoll = d6() + d6() + chargeBonus;
        if (cRoll < chargeNeed && att.unit.rerollCharges) {
          cRoll = d6() + d6() + chargeBonus;
        } else if (cRoll < chargeNeed && cp > 0 && (att.unit.pts >= 150 || att.unit.meleeReliant) && chargeNeed <= 10) {
          cp--;
          cRoll = d6() + d6() + chargeBonus;
        }
        if (cRoll >= chargeNeed) {
          att.engaged = true;
          att.chargedThisTurn = true;
          att.outOfLos = false;
          att.pos = cTgt.pos - dir * 1;
          cTgt.engaged = true;
          cTgt.outOfLos = false;

          // Charge Mortal Wounds
          if (att.unit.hammerOfWrath4Plus) {
            const mCnt = getLiveModelsLeft(att);
            let mwDealt = 0;
            for (let i = 0; i < mCnt; i++) {
              if (d6() >= 4) mwDealt += applySingleDamagePacket(cTgt, 1).woundsLost;
            }
            turnMeleeW += mwDealt;
            att.meleeWoundsDealt += mwDealt;
            att.ptsDestroyed += (mwDealt / Math.max(1, cTgt.unit.totalStartingWounds)) * cTgt.unit.pts;
          }
          if (
            (att.unit.freeCrushingImpact || (!usedCrushingThisPhase && (att.unit.freeStratPerTurn || cp > 0) && (att.unit.isVehicle || att.unit.isMonster) && att.unit.T >= 10)) &&
            isLiveAlive(cTgt)
          ) {
            if (!att.unit.freeCrushingImpact) {
              if (!att.unit.freeStratPerTurn) cp--;
              usedCrushingThisPhase = true;
            }
            let mw = 0;
            for (let i = 0; i < att.unit.T; i++) if (d6() >= 5) mw++;
            mw = Math.min(6, mw);
            let mwDealt = 0;
            for (let i = 0; i < mw; i++) mwDealt += applySingleDamagePacket(cTgt, 1).woundsLost;
            turnMeleeW += mwDealt;
            att.meleeWoundsDealt += mwDealt;
            att.ptsDestroyed += (mwDealt / Math.max(1, cTgt.unit.totalStartingWounds)) * cTgt.unit.pts;
          }
        }
      }

      // Fight activations (Active player's engaged units + Opponent's engaged units fight back!)
      const resolveMeleeFighter = (
        fighter: LiveUnitState,
        opponents: LiveUnitState[],
        oppMap: Map<string, LiveUnitState>,
        fMeta: ReturnType<typeof detectArmyWideDefaults>,
        fEnemyMeta: ReturnType<typeof detectArmyWideDefaults>,
        fOathId: string | null
      ): number => {
        if (!isLiveAlive(fighter) || !fighter.engaged) return 0;
        const engagedEnemies = opponents.filter(
          (e) => isLiveAlive(e) && !e.embarkedInId && !e.inReserve && unitDistance(fighter, e) <= 2.5
        );
        if (engagedEnemies.length === 0) {
          fighter.engaged = false;
          return 0;
        }
        engagedEnemies.sort((a, b) => b.unit.pts - a.unit.pts);
        const mTgt = engagedEnemies[0];
        const wasAlive = isLiveAlive(mTgt);

        const rrPool = {
          hit: fighter.unit.rerollOneHit && fMeta.codeChivalricMartial ? 1 : 0,
          wound: fighter.unit.rerollOneWound && fMeta.codeChivalricMartial ? 1 : 0,
          dmg: 0
        };

        let dealtSum = 0;
        for (const role of ['bodyguard', 'attached'] as const) {
          const roleGroups = fighter.unit.meleeGroups.filter((gr) => gr[0]?.ownerRole === role);
          if (roleGroups.length === 0 || !isLiveAlive(mTgt)) continue;
          let bestW: ParsedSimWeapon | null = null;
          let bestEv = -1;
          for (const grp of roleGroups) {
            for (const candW of grp) {
              const ev = estimateWeaponEv(candW, fighter, mTgt, 0, false, true);
              if (ev > bestEv) {
                bestEv = ev;
                bestW = candW;
              }
            }
          }
          if (bestW && bestEv > 0) {
            dealtSum += executeWeaponAttack(bestW, fighter, mTgt, {
              dist: 0,
              cover: false,
              isMelee: true,
              rrPool,
              armyMeta: fMeta,
              enemyMeta: fEnemyMeta,
              round,
              isOathTarget: mTgt.unit.id === fOathId
            });
          }
        }
        for (const grp of fighter.unit.extraMeleeGroups) {
          if (!isLiveAlive(mTgt)) break;
          dealtSum += executeWeaponAttack(grp[0], fighter, mTgt, {
            dist: 0,
            cover: false,
            isMelee: true,
            rrPool,
            armyMeta: fMeta,
            enemyMeta: fEnemyMeta,
            round,
            isOathTarget: mTgt.unit.id === fOathId
          });
        }

        fighter.meleeWoundsDealt += dealtSum;
        fighter.ptsDestroyed += (dealtSum / Math.max(1, mTgt.unit.totalStartingWounds)) * mTgt.unit.pts;

        if (wasAlive && !isLiveAlive(mTgt) && mTgt.passengers.length > 0) {
          for (const pid of mTgt.passengers) {
            const pass = oppMap.get(pid);
            if (pass && pass.embarkedInId === mTgt.unit.id) {
              pass.embarkedInId = null;
              pass.pos = mTgt.pos;
              pass.outOfLos = false;
            }
          }
          mTgt.passengers = [];
        }
        return dealtSum;
      };

      // Chargers (Fights First) swing first, then alternating ongoing combats / enemy clapback!
      for (const att of active.filter((u) => u.chargedThisTurn)) {
        turnMeleeW += resolveMeleeFighter(att, enemy, enemyMap, activeMeta, enemyMetaRef, oathTargetId);
      }
      let enemyClapbackW = 0;
      for (const def of enemy.filter((e) => isLiveAlive(e) && e.engaged)) {
        enemyClapbackW += resolveMeleeFighter(def, active, activeMap, enemyMetaRef, activeMeta, null);
      }
      for (const att of active.filter((u) => !u.chargedThisTurn && u.engaged)) {
        turnMeleeW += resolveMeleeFighter(att, enemy, enemyMap, activeMeta, enemyMetaRef, oathTargetId);
      }

      // End of turn: Opponent's Mysterious Guardian pickup if unengaged & >14" from nearest attacker;
      // and Opponent's AIRCRAFT return to Strategic Reserves per 23.02
      for (const e of enemy) {
        if (isLiveAlive(e) && e.unit.isAircraft && !e.inReserve) {
          e.inReserve = true;
          continue;
        }
        const closestAtt = active
          .filter((a) => isLiveAlive(a) && !a.embarkedInId && !a.inReserve)
          .sort((a, b) => unitDistance(e, a) - unitDistance(e, b))[0];
        const gapToAtt = closestAtt ? unitDistance(e, closestAtt) : 99;
        if (isLiveAlive(e) && e.unit.hasMysteriousGuardian && !e.usedMysteriousGuardian && !e.engaged && !e.inReserve && gapToAtt > 14) {
          e.usedMysteriousGuardian = true;
          e.inReserve = true;
        }
      }

      if (isSideA) {
        roundAgg[round - 1].aShootW += turnShootW;
        roundAgg[round - 1].aMeleeW += turnMeleeW;
        roundAgg[round - 1].bMeleeW += enemyClapbackW;
      } else {
        roundAgg[round - 1].bShootW += turnShootW;
        roundAgg[round - 1].bMeleeW += turnMeleeW;
        roundAgg[round - 1].aMeleeW += enemyClapbackW;
      }
    };

    for (let r = 1; r <= 4; r++) {
      if (sideA.some(isLiveAlive) && sideB.some(isLiveAlive)) {
        if (firstIsA) {
          runPlayerTurn(sideA, mapA, metaA, sideB, mapB, r, true);
          runPlayerTurn(sideB, mapB, metaB, sideA, mapA, r, false);
        } else {
          runPlayerTurn(sideB, mapB, metaB, sideA, mapA, r, false);
          runPlayerTurn(sideA, mapA, metaA, sideB, mapB, r, true);
        }
      }

      const aPtsNow = sideA.filter(isLiveAlive).reduce((s, u) => s + u.unit.pts, 0);
      const bPtsNow = sideB.filter(isLiveAlive).reduce((s, u) => s + u.unit.pts, 0);
      const aWNow = sideA.reduce((s, u) => s + getLiveWoundsLeft(u), 0);
      const bWNow = sideB.reduce((s, u) => s + getLiveWoundsLeft(u), 0);

      roundAgg[r - 1].aPtsLeft += aPtsNow;
      roundAgg[r - 1].bPtsLeft += bPtsNow;
      roundAgg[r - 1].aWoundsLeft += aWNow;
      roundAgg[r - 1].bWoundsLeft += bWNow;
      if (bPtsNow === 0 && aPtsNow > 0) roundAgg[r - 1].aTablings++;
      if (aPtsNow === 0 && bPtsNow > 0) roundAgg[r - 1].bTablings++;
    }

    // Determine game winner by tabling or remaining army value % (proportional to starting points!)
    const finalAFrac = sideA.reduce((s, u) => s + (getLiveWoundsLeft(u) / Math.max(1, u.unit.totalStartingWounds)) * u.unit.pts, 0) / totalPtsA;
    const finalBFrac = sideB.reduce((s, u) => s + (getLiveWoundsLeft(u) / Math.max(1, u.unit.totalStartingWounds)) * u.unit.pts, 0) / totalPtsB;

    if (finalBFrac <= 0.001 && finalAFrac > 0.001) winsA++;
    else if (finalAFrac <= 0.001 && finalBFrac > 0.001) winsB++;
    else if (finalAFrac > finalBFrac + 0.03) winsA++;
    else if (finalBFrac > finalAFrac + 0.03) winsB++;

    for (const s of sideA) {
      const acc = mvpAccA.get(s.unit.id)!;
      acc.shootW += s.shootWoundsDealt;
      acc.meleeW += s.meleeWoundsDealt;
      acc.ptsKilled += s.ptsDestroyed;
      if (isLiveAlive(s)) acc.survived++;
    }
    for (const s of sideB) {
      const acc = mvpAccB.get(s.unit.id)!;
      acc.shootW += s.shootWoundsDealt;
      acc.meleeW += s.meleeWoundsDealt;
      acc.ptsKilled += s.ptsDestroyed;
      if (isLiveAlive(s)) acc.survived++;
    }
  }

  const trajectory: RoundTrajectoryPoint[] = roundAgg.map((ra) => ({
    round: ra.round,
    aShootW: ra.aShootW / gamesCount,
    aMeleeW: ra.aMeleeW / gamesCount,
    bShootW: ra.bShootW / gamesCount,
    bMeleeW: ra.bMeleeW / gamesCount,
    aPtsLeft: Math.round(ra.aPtsLeft / gamesCount),
    bPtsLeft: Math.round(ra.bPtsLeft / gamesCount),
    aWoundsPct: Math.round((ra.aWoundsLeft / gamesCount / totalWoundsA) * 100),
    bWoundsPct: Math.round((ra.bWoundsLeft / gamesCount / totalWoundsB) * 100),
    aCumWinPct: Number(((ra.aTablings / gamesCount) * 100).toFixed(1)),
    bCumWinPct: Number(((ra.bTablings / gamesCount) * 100).toFixed(1))
  }));

  return {
    winAPct: (winsA / gamesCount) * 100,
    winBPct: (winsB / gamesCount) * 100,
    trajectory,
    mvpAccA,
    mvpAccB
  };
}

function averageTrajectories(trajectories: RoundTrajectoryPoint[][]): RoundTrajectoryPoint[] {
  if (trajectories.length === 0) return [];
  if (trajectories.length === 1) return trajectories[0];
  const n = trajectories.length;
  return trajectories[0].map((pt, idx) => ({
    round: pt.round,
    aShootW: trajectories.reduce((s, tr) => s + tr[idx].aShootW, 0) / n,
    aMeleeW: trajectories.reduce((s, tr) => s + tr[idx].aMeleeW, 0) / n,
    bShootW: trajectories.reduce((s, tr) => s + tr[idx].bShootW, 0) / n,
    bMeleeW: trajectories.reduce((s, tr) => s + tr[idx].bMeleeW, 0) / n,
    aPtsLeft: Math.round(trajectories.reduce((s, tr) => s + tr[idx].aPtsLeft, 0) / n),
    bPtsLeft: Math.round(trajectories.reduce((s, tr) => s + tr[idx].bPtsLeft, 0) / n),
    aWoundsPct: Math.round(trajectories.reduce((s, tr) => s + tr[idx].aWoundsPct, 0) / n),
    bWoundsPct: Math.round(trajectories.reduce((s, tr) => s + tr[idx].bWoundsPct, 0) / n),
    aCumWinPct: Number((trajectories.reduce((s, tr) => s + tr[idx].aCumWinPct, 0) / n).toFixed(1)),
    bCumWinPct: Number((trajectories.reduce((s, tr) => s + tr[idx].bCumWinPct, 0) / n).toFixed(1))
  }));
}

export function runMatchupSimulation(
  rosterA: ArmyRoster,
  rosterB: ArmyRoster,
  settings: SimSettings,
  factionDataA?: FactionDetail | null,
  factionDataB?: FactionDetail | null,
  aiAdjA?: AiArmyRuleAdjustment | null,
  aiAdjB?: AiArmyRuleAdjustment | null
): SimulationReport {
  const t0 = performance.now();
  const builtA = buildSimArmy(rosterA, factionDataA, aiAdjA);
  const builtB = buildSimArmy(rosterB, factionDataB, aiAdjB);

  const deploymentMode: DeploymentMode =
    settings.deploymentMode ||
    (settings.startingGap === 18 ? 'long_edge' : settings.startingGap === 28 ? 'short_edge' : 'both');

  const scenarios: { key: 'short_edge' | 'long_edge'; label: string; subLabel: string; gap: number }[] =
    deploymentMode === 'both'
      ? [
          {
            key: 'short_edge',
            label: 'Short Edge (Long Board)',
            subLabel: '28" Gap • Favors Long-Range Shooting',
            gap: 28
          },
          {
            key: 'long_edge',
            label: 'Long Edge (Short Board)',
            subLabel: '18" Gap • Favors Charging, Melee & Melta',
            gap: 18
          }
        ]
      : deploymentMode === 'short_edge'
      ? [
          {
            key: 'short_edge',
            label: 'Short Edge (Long Board)',
            subLabel: '28" Gap • Favors Long-Range Shooting',
            gap: 28
          }
        ]
      : [
          {
            key: 'long_edge',
            label: 'Long Edge (Short Board)',
            subLabel: '18" Gap • Favors Charging, Melee & Melta',
            gap: 18
          }
        ];

  const totalTrials = settings.trials || 1200;
  const gamesPerScenarioOrder = Math.max(150, Math.floor(totalTrials / (scenarios.length * 2)));
  const alphaTrials = Math.max(400, Math.floor(totalTrials * 0.6));
  const useCover = settings.coverMode === 'standard';

  const scenarioRuns = scenarios.map((sc) => {
    const resAFirst = simulateFourRoundMatch(
      builtA.units,
      builtA.meta,
      builtB.units,
      builtB.meta,
      true,
      settings,
      sc.gap,
      gamesPerScenarioOrder
    );
    const resBFirst = simulateFourRoundMatch(
      builtA.units,
      builtA.meta,
      builtB.units,
      builtB.meta,
      false,
      settings,
      sc.gap,
      gamesPerScenarioOrder
    );
    const aFirstWinA = Number(resAFirst.winAPct.toFixed(1));
    const aFirstWinB = Number(resAFirst.winBPct.toFixed(1));
    const aFirstDraw = Number(Math.max(0, 100 - aFirstWinA - aFirstWinB).toFixed(1));
    const bFirstWinA = Number(resBFirst.winAPct.toFixed(1));
    const bFirstWinB = Number(resBFirst.winBPct.toFixed(1));
    const bFirstDraw = Number(Math.max(0, 100 - bFirstWinA - bFirstWinB).toFixed(1));
    const winA = Number(((resAFirst.winAPct + resBFirst.winAPct) / 2).toFixed(1));
    const winB = Number(((resAFirst.winBPct + resBFirst.winBPct) / 2).toFixed(1));
    const draw = Number(Math.max(0, 100 - winA - winB).toFixed(1));
    const firstTurnSwing = Number(Math.abs(aFirstWinA - bFirstWinA).toFixed(1));
    return {
      sc,
      resAFirst,
      resBFirst,
      breakdown: {
        key: sc.key,
        label: sc.label,
        subLabel: sc.subLabel,
        gap: sc.gap,
        winA,
        winB,
        draw,
        aFirstWinA,
        aFirstWinB,
        aFirstDraw,
        bFirstWinA,
        bFirstWinB,
        bFirstDraw,
        firstTurnSwing,
        trajectoryAFirst: resAFirst.trajectory,
        trajectoryBFirst: resBFirst.trajectory,
        trajectoryCombined: averageTrajectories([resAFirst.trajectory, resBFirst.trajectory])
      } as DeploymentScenarioResult
    };
  });

  const aFirstWinA = Number(
    (scenarioRuns.reduce((s, r) => s + r.resAFirst.winAPct, 0) / scenarioRuns.length).toFixed(1)
  );
  const aFirstWinB = Number(
    (scenarioRuns.reduce((s, r) => s + r.resAFirst.winBPct, 0) / scenarioRuns.length).toFixed(1)
  );
  const aFirstDraw = Number(Math.max(0, 100 - aFirstWinA - aFirstWinB).toFixed(1));
  const bFirstWinA = Number(
    (scenarioRuns.reduce((s, r) => s + r.resBFirst.winAPct, 0) / scenarioRuns.length).toFixed(1)
  );
  const bFirstWinB = Number(
    (scenarioRuns.reduce((s, r) => s + r.resBFirst.winBPct, 0) / scenarioRuns.length).toFixed(1)
  );
  const bFirstDraw = Number(Math.max(0, 100 - bFirstWinA - bFirstWinB).toFixed(1));
  const overallWinA = Number(((aFirstWinA + bFirstWinA) / 2).toFixed(1));
  const overallWinB = Number(((aFirstWinB + bFirstWinB) / 2).toFixed(1));
  const overallDraw = Number(Math.max(0, 100 - overallWinA - overallWinB).toFixed(1));
  const firstTurnSwing = Number(Math.abs(aFirstWinA - bFirstWinA).toFixed(1));

  const trajectoryAFirst = averageTrajectories(scenarioRuns.map((r) => r.resAFirst.trajectory));
  const trajectoryBFirst = averageTrajectories(scenarioRuns.map((r) => r.resBFirst.trajectory));
  const trajectoryCombined = averageTrajectories([trajectoryAFirst, trajectoryBFirst]);
  const deploymentBreakdown = scenarioRuns.map((r) => r.breakdown);

  // Range Bracket Alpha Strike Matrix
  const bracketDefs: { key: RangeBracketResult['key']; label: string; subLabel: string; dist: number; melee: boolean; cover: boolean }[] = [
    { key: 'long', label: 'Long Range (>24")', subLabel: 'Turn 1 Opening Salvos (30")', dist: 30, melee: false, cover: useCover },
    { key: 'mid', label: 'Mid Range (18")', subLabel: '24" Guns Active, Outside Melta', dist: 18, melee: false, cover: useCover },
    { key: 'close', label: 'Point-Blank / Melta (<=9")', subLabel: 'All Melta & Rapid Fire Active', dist: 9, melee: false, cover: false },
    { key: 'combined', label: 'Full Combined Arms (12" Charge)', subLabel: 'Move M + Melta/RF Shooting + 2D6 Charge Roll', dist: 12, melee: true, cover: false }
  ];

  const rangeBrackets: RangeBracketResult[] = bracketDefs.map((bd) => {
    const aToB = computeAlphaBracket(builtA.units, builtA.meta, builtB.units, builtB.meta, bd.dist, bd.melee, bd.cover, alphaTrials);
    const bToA = computeAlphaBracket(builtB.units, builtB.meta, builtA.units, builtA.meta, bd.dist, bd.melee, bd.cover, alphaTrials);
    return {
      key: bd.key,
      label: bd.label,
      subLabel: bd.subLabel,
      armyAWounds: Number(aToB.avgWounds.toFixed(1)),
      armyAPtsKilled: Math.round(aToB.avgPtsKilled),
      armyAIqr: aToB.iqr,
      armyBWounds: Number(bToA.avgWounds.toFixed(1)),
      armyBPtsKilled: Math.round(bToA.avgPtsKilled),
      armyBIqr: bToA.iqr
    };
  });

  // Combine MVP stats across all scenarios and turn orders
  const totalGames = gamesPerScenarioOrder * 2 * scenarioRuns.length;
  const buildMvpList = (
    units: SimUnit[],
    accs: Map<string, { shootW: number; meleeW: number; ptsKilled: number; survived: number }>[]
  ): UnitMvpEntry[] => {
    return units
      .map((u) => {
        let shootSum = 0;
        let meleeSum = 0;
        let ptsSum = 0;
        let survSum = 0;
        for (const acc of accs) {
          const s = acc.get(u.id)!;
          shootSum += s.shootW;
          meleeSum += s.meleeW;
          ptsSum += s.ptsKilled;
          survSum += s.survived;
        }
        const avgShoot = shootSum / totalGames;
        const avgMelee = meleeSum / totalGames;
        const avgPts = ptsSum / totalGames;
        const surv = (survSum / totalGames) * 100;
        return {
          id: u.id,
          name: u.name,
          pts: u.pts,
          totalWounds: u.totalStartingWounds,
          avgShootWounds: Number(avgShoot.toFixed(1)),
          avgMeleeWounds: Number(avgMelee.toFixed(1)),
          avgTotalWoundsDealt: Number((avgShoot + avgMelee).toFixed(1)),
          avgPtsDestroyed: Math.round(avgPts),
          roi: Number((avgPts / Math.max(1, u.pts)).toFixed(2)),
          survivalPct: Math.round(surv),
          badges: u.detectedBadges
        };
      })
      .sort((a, b) => b.avgPtsDestroyed - a.avgPtsDestroyed || b.avgTotalWoundsDealt - a.avgTotalWoundsDealt);
  };

  const mvpA = buildMvpList(
    builtA.units,
    scenarioRuns.flatMap((r) => [r.resAFirst.mvpAccA, r.resBFirst.mvpAccA])
  );
  const mvpB = buildMvpList(
    builtB.units,
    scenarioRuns.flatMap((r) => [r.resAFirst.mvpAccB, r.resBFirst.mvpAccB])
  );

  const armyAPts = builtA.units.reduce((s, u) => s + u.pts, 0);
  const armyBPts = builtB.units.reduce((s, u) => s + u.pts, 0);
  const armyAWounds = builtA.units.reduce((s, u) => s + u.totalStartingWounds, 0);
  const armyBWounds = builtB.units.reduce((s, u) => s + u.totalStartingWounds, 0);

  return {
    armyAName: rosterA.name,
    armyAFaction:
      rosterA.subFactionName && rosterA.subFactionName !== rosterA.factionName
        ? `${rosterA.factionName} (${rosterA.subFactionName})`
        : rosterA.factionName,
    armyAPts,
    armyATotalWounds: armyAWounds,
    armyAUnitCount: builtA.units.length,
    armyADetectedRules: builtA.detectedRules,
    armyBName: rosterB.name,
    armyBFaction:
      rosterB.subFactionName && rosterB.subFactionName !== rosterB.factionName
        ? `${rosterB.factionName} (${rosterB.subFactionName})`
        : rosterB.factionName,
    armyBPts,
    armyBTotalWounds: armyBWounds,
    armyBUnitCount: builtB.units.length,
    armyBDetectedRules: builtB.detectedRules,
    overallWinA,
    overallWinB,
    overallDraw,
    aFirstWinA,
    aFirstWinB,
    aFirstDraw,
    bFirstWinA,
    bFirstWinB,
    bFirstDraw,
    firstTurnSwing,
    trajectoryAFirst,
    trajectoryBFirst,
    trajectoryCombined,
    deploymentMode,
    deploymentBreakdown,
    rangeBrackets,
    mvpA,
    mvpB,
    computeTimeMs: Math.round(performance.now() - t0)
  };
}
