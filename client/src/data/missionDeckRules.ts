import {
  ForceDispositionId,
  PrimaryMissionRuleSpec,
  PrimaryScoringControl,
  SecondaryMissionRuleSpec
} from '../types/playNow';

/**
 * Normalizes any roster disposition string (e.g. "TAKE AND HOLD", "Purge the Foe")
 * into a canonical ForceDispositionId.
 */
export function normalizeDispositionId(raw?: string | null): ForceDispositionId | null {
  if (!raw) return null;
  const s = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (s.includes('takeandhold')) return 'TakeAndHold';
  if (s.includes('purgethefoe')) return 'PurgeTheFoe';
  if (s.includes('disruption')) return 'Disruption';
  if (s.includes('recon')) return 'Reconnaissance';
  if (s.includes('priorityasset')) return 'PriorityAssets';
  return null;
}

/**
 * Returns the canonical unordered pair key matching CA7_Layouts keys.
 */
export function getLayoutPairKey(a: ForceDispositionId, b: ForceDispositionId): string {
  const sorted = [a, b].sort();
  return `${sorted[0]}|${sorted[1]}`;
}

/**
 * Suggests a thematic Deployment ID based on the two Force Dispositions.
 * Players can still pick any of the 6 deployments.
 */
export function suggestDeploymentId(a: ForceDispositionId, b: ForceDispositionId): string {
  const pair = getLayoutPairKey(a, b);
  const map: Record<string, string> = {
    'TakeAndHold|TakeAndHold': 'tipping-point',
    'PurgeTheFoe|TakeAndHold': 'hammer-and-anvil',
    'Disruption|TakeAndHold': 'sweeping-engagement',
    'Reconnaissance|TakeAndHold': 'search-and-destroy',
    'PriorityAssets|TakeAndHold': 'crucible-of-battle',
    'PurgeTheFoe|PurgeTheFoe': 'dawn-of-war',
    'Disruption|PurgeTheFoe': 'crucible-of-battle',
    'PurgeTheFoe|Reconnaissance': 'sweeping-engagement',
    'PriorityAssets|PurgeTheFoe': 'hammer-and-anvil',
    'Disruption|Disruption': 'search-and-destroy',
    'Disruption|Reconnaissance': 'tipping-point',
    'Disruption|PriorityAssets': 'sweeping-engagement',
    'Reconnaissance|Reconnaissance': 'search-and-destroy',
    'PriorityAssets|Reconnaissance': 'crucible-of-battle',
    'PriorityAssets|PriorityAssets': 'dawn-of-war'
  };
  return map[pair] || 'tipping-point';
}

export function isControlActiveForRound(control: PrimaryScoringControl, round: number): boolean {
  switch (control.timing) {
    case 'r1':
      return round === 1;
    case 'r1_r2':
      return round === 1 || round === 2;
    case 'any':
      return true;
    case 'r2_plus':
      return round >= 2;
    case 'r2_r3':
      return round === 2 || round === 3;
    case 'r2_r4':
      return round >= 2 && round <= 4;
    case 'r4_plus':
      return round >= 4;
    case 'end_of_battle':
      return round === 5;
    default:
      return true;
  }
}

export function computeControlVp(control: PrimaryScoringControl, rawValue: number | undefined): number {
  const val = Number(rawValue || 0);
  if (control.type === 'toggle') {
    return val > 0 ? (control.vp || 0) : 0;
  }
  if (control.type === 'counter') {
    const clamped = Math.max(0, Math.min(control.maxCount ?? 6, val));
    return clamped * (control.vp || 0);
  }
  if (control.type === 'choice' && control.options) {
    return control.options[val]?.vp || 0;
  }
  return 0;
}

/**
 * Unique structured scoring UI spec for EVERY SINGLE ONE of the 25 Primary Missions in Mission Deck 2026-27.
 */
export const PRIMARY_MISSION_SPECS: Record<string, PrimaryMissionRuleSpec> = {
  'battlefield-dominance': {
    id: 'battlefield-dominance',
    shortSummary: 'R1–2: +2VP control more. R2+: 3VP per obj (+2VP each non-home if you hold home).',
    controls: [
      { id: 'more_r12', label: 'Control more objectives than opponent', shortRule: 'End of turn (R1–R2)', timing: 'r1_r2', whenLabel: 'End of Turn', type: 'toggle', vp: 2 },
      { id: 'obj_held', label: 'Objectives controlled', shortRule: '3VP each (R2+ Command / R5 End)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 3, maxCount: 6 },
      { id: 'non_home_bonus', label: 'Non-home objectives (while holding home)', shortRule: '+2VP cumulative each', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 2, maxCount: 5, dependsOn: 'obj_held' }
    ]
  },
  'immovable-object': {
    id: 'immovable-object',
    shortSummary: 'Any round: +3VP hold central. R2+: 5VP per non-home objective.',
    controls: [
      { id: 'central', label: 'Control 1+ central objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'non_home', label: 'Non-home objectives controlled', shortRule: '5VP each (R2–4 Cmd / R5 End)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 5, maxCount: 5 }
    ]
  },
  'determined-acquisition': {
    id: 'determined-acquisition',
    shortSummary: 'Any round: +2VP if you control 1+ newly flipped non-home obj. R2+: 3VP per non-home obj (+3VP if in enemy territory).',
    controls: [
      { id: 'flipped', label: 'Control 1+ non-home objective flipped this turn', shortRule: 'End of turn (Any round — v1.7)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 2 },
      { id: 'obj_held', label: 'Non-home objectives controlled', shortRule: '3VP each (R2+ Cmd / R5 End — v1.7)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 3, maxCount: 5 },
      { id: 'enemy_terr', label: 'Of those, in opponent’s territory', shortRule: '+3VP cumulative each', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 3, maxCount: 4, dependsOn: 'obj_held' }
    ]
  },
  'purge-and-secure': {
    id: 'purge-and-secure',
    shortSummary: 'Any: +3VP kill on/from obj. R2+: 4VP/non-home obj + 3VP if flipped 1+ non-home obj.',
    controls: [
      { id: 'kill_obj', label: 'Killed enemy unit on/from an objective', shortRule: 'Your unit on obj killed enemy OR enemy on obj was killed (End of turn)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'non_home', label: 'Non-home objectives controlled', shortRule: '4VP each (R2+ Cmd / R5 End)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 4, maxCount: 5 },
      { id: 'flipped', label: 'Flipped 1+ non-home objective this turn', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 3 }
    ]
  },
  'inescapable-dominion': {
    id: 'inescapable-dominion',
    shortSummary: 'Any: +4VP hold 3+. R2+: +5VP hold 2+, +4VP hold more. End: +5VP enemy home.',
    controls: [
      { id: 'hold3', label: 'Control 3+ objectives', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'hold2', label: 'Control 2+ objectives', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 5 },
      { id: 'hold_more', label: 'Control more objectives than opponent', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'enemy_home_end', label: 'Control opponent’s home objective', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'unstoppable-force': {
    id: 'unstoppable-force',
    shortSummary: 'Any: +3VP kill 1+. R2+: 4VP/non-home obj + 3VP flip obj. End: +5VP central.',
    controls: [
      { id: 'kill1', label: 'Destroyed 1+ enemy unit this turn', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'non_home', label: 'Non-home objectives controlled', shortRule: '4VP each (R2+ Cmd / R5 End)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 4, maxCount: 5 },
      { id: 'flipped', label: 'Flipped 1+ non-home objective this turn', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'central_end', label: 'Control 1+ central objective', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'meatgrinder': {
    id: 'meatgrinder',
    shortSummary: 'Any: +3VP kill 1+. R2+: +4VP hold non-home, +5VP kill more, +5VP enemy home.',
    controls: [
      { id: 'kill1', label: 'Destroyed 1+ enemy unit this turn', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'kill_more', label: 'Killed more enemy units than you lost last turn', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 5 },
      { id: 'enemy_home', label: 'Control opponent’s home objective', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 5 }
    ]
  },
  'punishment': {
    id: 'punishment',
    shortSummary: 'Condemn 1–3 enemy units at start of turn (+5VP if removed). R2+: +4VP non-home, +5VP more. End: +8VP enemy home.',
    specialNote: 'Start of turn: Condemn 1–3 enemy units on objectives or that killed your units last turn.',
    controls: [
      { id: 'condemned', label: '1+ Condemned enemy unit left the battlefield', shortRule: 'End of a turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 5 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'hold_more', label: 'Control more objectives than opponent', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 5 },
      { id: 'enemy_home_end', label: 'Control opponent’s home objective', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 8 }
    ]
  },
  'consecrate': {
    id: 'consecrate',
    shortSummary: 'Killers consecrate non-home objs (1–2: 3VP, 3+: 6VP). R2+: +4VP non-home, +4VP more. End: +5VP enemy home consecrated.',
    specialNote: 'Units that destroy an enemy become Consecration units and mark an unconsecrated non-home objective at end of turn.',
    controls: [
      {
        id: 'consecrated',
        label: 'Consecrated objectives on battlefield',
        shortRule: 'End of turn (Any round)',
        timing: 'any',
        whenLabel: 'End of Turn',
        type: 'choice',
        options: [
          { label: '0 (0VP)', vp: 0 },
          { label: '1–2 (+3VP)', vp: 3 },
          { label: '3+ (+6VP)', vp: 6 }
        ]
      },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'hold_more', label: 'Control more objectives than opponent', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'enemy_home_cons', label: 'Opponent’s home objective is consecrated', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'destroyer-s-wrath': {
    id: 'destroyer-s-wrath',
    shortSummary: 'Any: +3VP kill 1+. R2+: +4VP non-home, +6VP hold more, +4VP kill more.',
    controls: [
      { id: 'kill1', label: 'Destroyed 1+ enemy unit this turn', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'hold_more', label: 'Control more objectives than opponent', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 6 },
      { id: 'kill_more', label: 'Killed more enemy units than you lost last turn', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 4 }
    ]
  },
  'death-trap': {
    id: 'death-trap',
    shortSummary: 'Booby Trap terrain (2VP each, +3VP if obj) & +3VP kill enemy in trapped terrain. R2+: +4VP non-home.',
    objectiveAction: { name: 'BOOBY TRAP', summary: 'Shooting phase (completes immediately): Mark an untrapped terrain area/objective outside your DZ.' },
    controls: [
      { id: 'trapped', label: 'Terrain areas trapped this turn', shortRule: '2VP each (End of turn)', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 2, maxCount: 6 },
      { id: 'trapped_obj', label: 'Of those, terrain objectives', shortRule: '+3VP cumulative each', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 3, maxCount: 5, dependsOn: 'trapped' },
      { id: 'trapped_kill', label: 'Killed enemy unit starting in trapped terrain', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 }
    ]
  },
  'delaying-action': {
    id: 'delaying-action',
    shortSummary: 'Any: 2VP per enemy unit destroyed. R2+: +4VP non-home, +3VP hold central + expansion.',
    controls: [
      { id: 'kills', label: 'Enemy units destroyed this turn', shortRule: '2VP each (End of turn)', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 2, maxCount: 8 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'cent_exp', label: 'Control 1+ central AND 1+ expansion objective', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 3 }
    ]
  },
  'outmanoeuvre': {
    id: 'outmanoeuvre',
    shortSummary: 'Any: +10VP enemy home. Non-home objs scale: R1 4VP (end), R2–3 5VP (cmd), R4–5 6VP (end).',
    controls: [
      { id: 'enemy_home', label: 'Control opponent’s home objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 10 },
      { id: 'non_home_r1', label: 'Non-home objectives controlled (R1)', shortRule: '4VP each (R1 End of turn)', timing: 'r1', whenLabel: 'R1 End of Turn', type: 'counter', vp: 4, maxCount: 5 },
      { id: 'non_home_r23', label: 'Non-home objectives controlled (R2–3)', shortRule: '5VP each (Command phase)', timing: 'r2_r3', whenLabel: 'Command Phase', type: 'counter', vp: 5, maxCount: 5 },
      { id: 'non_home_r45', label: 'Non-home objectives controlled (R4–5)', shortRule: '6VP each (End of turn)', timing: 'r4_plus', whenLabel: 'End of Turn', type: 'counter', vp: 6, maxCount: 5 }
    ]
  },
  'smoke-and-mirrors': {
    id: 'smoke-and-mirrors',
    shortSummary: 'Decoy non-home objs (2VP each, +2VP if enemy territory). R2+: +4VP non-home. End: +10VP if 4+ decoyed.',
    objectiveAction: { name: 'DECOY', summary: 'Shooting phase on non-home obj (completes end of turn if controlled): Mark objective as decoyed.' },
    controls: [
      { id: 'decoyed', label: 'Total decoyed objectives', shortRule: '2VP each (End of turn)', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 2, maxCount: 5 },
      { id: 'decoyed_enemy', label: 'Of those, in opponent’s territory', shortRule: '+2VP cumulative each', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 2, maxCount: 4, dependsOn: 'decoyed' },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'decoy4_end', label: '4+ objectives are decoyed', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 10 }
    ]
  },
  'locate-and-deny': {
    id: 'locate-and-deny',
    shortSummary: 'Place 5 markers; Sensor Sweep down to 1 (+4VP holding last marker, +4VP kill on obj). R2+: +4VP non-home. End: +5VP last marker.',
    specialNote: 'Start of battle: Place 5 operation markers in terrain areas outside your deployment zone.',
    objectiveAction: { name: 'SENSOR SWEEP', summary: 'Shooting phase on central obj (once/turn): Remove 1 operation marker (if >1 remain).' },
    controls: [
      { id: 'kill_obj', label: 'Killed enemy unit starting on an objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'last_marker', label: 'Only 1 marker left & only your unit(s) in its terrain', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'last_marker_end', label: 'Only 1 marker left & only your unit(s) in its terrain', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'reconnaissance-sweep': {
    id: 'reconnaissance-sweep',
    shortSummary: 'Any: Table quarters (3Q: 3VP, 4Q: 6VP) + 1VP/kill. R2+: +3VP non-home.',
    controls: [
      {
        id: 'quarters',
        label: 'Table quarters occupied (>6" from center)',
        shortRule: 'End of turn (Any round)',
        timing: 'any',
        whenLabel: 'End of Turn',
        type: 'choice',
        options: [
          { label: '<3 (0VP)', vp: 0 },
          { label: '3 Quarters (+3VP)', vp: 3 },
          { label: '4 Quarters (+6VP)', vp: 6 }
        ]
      },
      { id: 'kills', label: 'Enemy units destroyed this turn', shortRule: '1VP each (End of turn)', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 1, maxCount: 10 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 3 }
    ]
  },
  'triangulation': {
    id: 'triangulation',
    shortSummary: 'R2+: +4VP non-home; Triangulate objs (1: 3VP, 2: 6VP, 3+: 10VP). End: +10VP hold 4+ objs.',
    objectiveAction: { name: 'TRIANGULATE', summary: 'R2+ Shooting phase on non-home obj (once/turn, completes end of turn): Mark obj triangulated.' },
    controls: [
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      {
        id: 'triangulated',
        label: 'Triangulated objectives',
        shortRule: 'End of turn (R2+)',
        timing: 'r2_plus',
        whenLabel: 'End of Turn',
        type: 'choice',
        options: [
          { label: '0 (0VP)', vp: 0 },
          { label: '1 (+3VP)', vp: 3 },
          { label: '2 (+6VP)', vp: 6 },
          { label: '3+ (+10VP)', vp: 10 }
        ]
      },
      { id: 'hold4_end', label: 'Control 4+ objectives', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 10 }
    ]
  },
  'surveil-the-foe': {
    id: 'surveil-the-foe',
    shortSummary: 'Surveil enemy within 18" (+4VP). R2+: +4VP non-home, +4VP more, +5VP clear enemy markers.',
    objectiveAction: { name: 'SURVEIL THE FOE', summary: 'Shooting phase (completes immediately): Pick visible enemy within 18" to surveil.' },
    controls: [
      { id: 'surveilled', label: '1+ enemy unit surveilled (not on marked obj)', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'hold_more', label: 'Control more objectives than opponent', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'no_enemy_markers', label: 'No opponent operation markers on battlefield', shortRule: 'End of turn (R2+)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'toggle', vp: 5 }
    ]
  },
  'gather-intel': {
    id: 'gather-intel',
    shortSummary: 'R1: +6VP central. R2+: +4VP non-home, 7VP per Extract Intelligence. End: +5VP 3+ markers, +5VP enemy home marker.',
    objectiveAction: { name: 'EXTRACT INTELLIGENCE', summary: 'R2+ Shooting phase on unmarked non-home obj (completes end of turn): Place operation marker.' },
    controls: [
      { id: 'central_r1', label: 'Control 1+ central objective (R1)', shortRule: 'R1 End of turn', timing: 'r1', whenLabel: 'R1 End of Turn', type: 'toggle', vp: 6 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'extracted', label: 'Units completing Extract Intelligence this turn', shortRule: '7VP each (R2+ End of turn)', timing: 'r2_plus', whenLabel: 'End of Turn', type: 'counter', vp: 7, maxCount: 3 },
      { id: 'markers3_end', label: '3+ of your operation markers on battlefield', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 },
      { id: 'enemy_home_marker', label: 'Operation marker on opponent’s home objective', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'search-and-scour': {
    id: 'search-and-scour',
    shortSummary: 'Any: +3VP central, +2VP kill enemy in terrain. R2+: 4VP/non-home obj. End: +5VP no enemies in your territory.',
    controls: [
      { id: 'central', label: 'Control 1+ central objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'kill_terrain', label: 'Killed enemy unit starting in terrain area', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 2 },
      { id: 'non_home', label: 'Non-home objectives controlled', shortRule: '4VP each (R2+ Cmd / R5 End)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'counter', vp: 4, maxCount: 5 },
      { id: 'clear_terr_end', label: 'No enemy units wholly within your territory', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'secure-asset': {
    id: 'secure-asset',
    shortSummary: 'Any: +4VP Secure Asset action, +2VP kill on central. R2+: +4VP non-home, +4VP hold 3+.',
    objectiveAction: { name: 'SECURE ASSET', summary: 'Shooting phase on non-home obj (once/turn, completes end of turn if controlled).' },
    controls: [
      { id: 'secured', label: 'Friendly unit completed Secure Asset', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'kill_central', label: 'Killed enemy unit starting on central objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 2 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'hold3', label: 'Control 3+ objectives', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 }
    ]
  },
  'vital-link': {
    id: 'vital-link',
    shortSummary: 'Any: +2VP central (+1VP/marker). R2+: +4VP non-home (+4VP if central). End: +10VP enemy home.',
    objectiveAction: { name: 'MAINTAIN CONTROL', summary: 'Shooting phase on central obj (once/turn): Place operation marker on central objective.' },
    controls: [
      { id: 'central', label: 'Control 1+ central objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 2 },
      { id: 'markers', label: 'Your markers on controlled central objective(s)', shortRule: '+1VP cumulative each', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 1, maxCount: 6, dependsOn: 'central' },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'hold_central_cmd', label: 'Includes 1+ central objective', shortRule: '+4VP cumulative (R2+ Cmd / R5 End)', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4, dependsOn: 'hold1' },
      { id: 'enemy_home_end', label: 'Control opponent’s home objective', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 10 }
    ]
  },
  'extract-relic': {
    id: 'extract-relic',
    shortSummary: 'Any: +4VP Sensor Sweep, +3VP kill on obj, +4VP hold last enemy marker. R2+: +4VP non-home. End: +5VP last marker.',
    objectiveAction: { name: 'SENSOR SWEEP', summary: 'Shooting phase on central obj (once/turn): Remove 1 operation marker (if >1 remain).' },
    controls: [
      { id: 'sweep', label: 'Friendly unit performed Sensor Sweep', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'kill_obj', label: 'Killed enemy unit starting on an objective', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 3 },
      { id: 'last_marker', label: 'Only 1 enemy marker left & only your unit(s) in its terrain', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'last_marker_end', label: 'Only 1 enemy marker left & only your unit(s) in its terrain', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 5 }
    ]
  },
  'vanguard-operation': {
    id: 'vanguard-operation',
    shortSummary: 'Any: +4VP Vanguard Operation action in enemy territory, +2VP kill 1+. R2+: +4VP non-home. End: +10VP enemy home.',
    objectiveAction: { name: 'VANGUARD OPERATION', summary: 'Shooting phase in terrain in enemy territory (once/turn, completes end of turn if no enemies in terrain).' },
    controls: [
      { id: 'vanguard', label: 'Friendly unit completed Vanguard Operation', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 4 },
      { id: 'kill1', label: 'Destroyed 1+ enemy unit this turn', shortRule: 'End of turn (Any round)', timing: 'any', whenLabel: 'End of Turn', type: 'toggle', vp: 2 },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 },
      { id: 'enemy_home_end', label: 'Control opponent’s home objective', shortRule: 'End of Battle bonus', timing: 'end_of_battle', whenLabel: 'End of Battle', type: 'toggle', vp: 10 }
    ]
  },
  'sabotage': {
    id: 'sabotage',
    shortSummary: 'Any: 3VP per Sabotage action (+2VP each if in enemy territory). R2+: +4VP non-home.',
    objectiveAction: { name: 'SABOTAGE', summary: 'Shooting phase on non-home obj (unlimited on different objs, completes end of turn if controlled).' },
    controls: [
      { id: 'sabotaged', label: 'Units committing Sabotage this turn', shortRule: '3VP each (End of turn)', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 3, maxCount: 5 },
      { id: 'sabotaged_enemy', label: 'Of those, in opponent’s territory', shortRule: '+2VP cumulative each', timing: 'any', whenLabel: 'End of Turn', type: 'counter', vp: 2, maxCount: 4, dependsOn: 'sabotaged' },
      { id: 'hold1', label: 'Control 1+ non-home objective', shortRule: 'R2+ Command / R5 End', timing: 'r2_plus', whenLabel: 'Command / R5 End', type: 'toggle', vp: 4 }
    ]
  }
};

/**
 * Structured short summaries & quick-score buttons for all 18 Secondary Missions.
 */
export const SECONDARY_MISSION_SPECS: Record<string, SecondaryMissionRuleSpec> = {
  'no-prisoners': {
    id: 'no-prisoners',
    shortSummary: '2VP per enemy unit destroyed this turn (max 5VP).',
    whenLabel: 'End of any turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '1 kill (2VP)', vp: 2 }, { label: '2 kills (4VP)', vp: 4 }, { label: '3+ kills (5VP)', vp: 5 }]
  },
  'overwhelming-force': {
    id: 'overwhelming-force',
    shortSummary: '3VP per enemy unit destroyed that started turn on an objective (max 5VP).',
    whenLabel: 'End of any turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '1 kill (3VP)', vp: 3 }, { label: '2+ kills (5VP)', vp: 5 }]
  },
  'plunder': {
    id: 'plunder',
    shortSummary: 'Action (Shooting, immediate) in terrain outside your territory: 5VP.',
    whenLabel: 'End of your turn',
    conflictWith: 'cleanse',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Plundered (5VP)', vp: 5 }]
  },
  'display-of-might': {
    id: 'display-of-might',
    shortSummary: 'More friendly units than enemy wholly in No Man’s Land: 2VP (your turn) / 5VP (opp turn).',
    whenLabel: 'End of turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Your turn (2VP)', vp: 2 }, { label: 'Opp turn (5VP)', vp: 5 }]
  },
  'outflank': {
    id: 'outflank',
    shortSummary: 'Within 6" of board edge outside your territory (3VP) or opposite edges (5VP).',
    whenLabel: 'End of your turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '1 edge (3VP)', vp: 3 }, { label: 'Opposite edges (5VP)', vp: 5 }]
  },
  'beacon': {
    id: 'beacon',
    shortSummary: 'Picked Beacon unit outside your DZ (3VP) or outside your territory (5VP).',
    whenLabel: 'End of opp turn / R5',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Outside DZ (3VP)', vp: 3 }, { label: 'Outside Terr (5VP)', vp: 5 }]
  },
  'cleanse': {
    id: 'cleanse',
    shortSummary: 'Action on non-home objective(s): 1 cleansed (2VP) or 2+ cleansed (5VP).',
    whenLabel: 'End of your turn',
    conflictWith: 'plunder',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '1 obj (2VP)', vp: 2 }, { label: '2+ objs (5VP)', vp: 5 }]
  },
  'a-grievous-blow': {
    id: 'a-grievous-blow',
    shortSummary: 'Destroy enemy unit with Starting Strength 13+: 5VP Tactical / 4VP Fixed (max 5VP).',
    whenLabel: 'End of any turn',
    isFixedEligible: true,
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Destroyed (5VP)', vp: 5 }],
    fixedOptions: [{ label: '0', vp: 0 }, { label: '1 unit (4VP)', vp: 4 }, { label: '2+ units (5VP)', vp: 5 }]
  },
  'defend-stronghold': {
    id: 'defend-stronghold',
    shortSummary: 'R2+: Control home objective (3VP) + no enemies in your DZ (+2VP). Cannot be drawn Round 1.',
    whenLabel: 'End of opp turn / R5',
    round1Rule: 'mandatory-redraw',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Home (3VP)', vp: 3 }, { label: 'Home + Clear DZ (5VP)', vp: 5 }]
  },
  'engage-on-all-fronts': {
    id: 'engage-on-all-fronts',
    shortSummary: 'Presence in 3 quarters (>6" from center): 3VP Tac/2VP Fix; 4 quarters: 5VP Tac/4VP Fix.',
    whenLabel: 'End of your turn',
    isFixedEligible: true,
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '3 Quarters (3VP)', vp: 3 }, { label: '4 Quarters (5VP)', vp: 5 }],
    fixedOptions: [{ label: '0', vp: 0 }, { label: '3 Quarters (2VP)', vp: 2 }, { label: '4 Quarters (4VP)', vp: 4 }]
  },
  'secure-no-man-s-land': {
    id: 'secure-no-man-s-land',
    shortSummary: 'Control 2+ objectives within No Man’s Land (excluding home): 5VP.',
    whenLabel: 'End of your turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '2+ NML objs (5VP)', vp: 5 }]
  },
  'forward-position': {
    id: 'forward-position',
    shortSummary: 'Control opponent’s home objective and/or each expansion objective: 5VP. Optional free redraw in R1.',
    whenLabel: 'End of your turn',
    round1Rule: 'optional-redraw',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Achieved (5VP)', vp: 5 }]
  },
  'centre-ground': {
    id: 'centre-ground',
    shortSummary: 'Friendly within 3" of center; no enemy within 3" (3VP) or 6" (5VP).',
    whenLabel: 'End of your turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Clear 3" (3VP)', vp: 3 }, { label: 'Clear 6" (5VP)', vp: 5 }]
  },
  'assassination': {
    id: 'assassination',
    shortSummary: 'Destroy enemy CHARACTER (5VP Tactical; Fixed: 3VP/char +1VP if W4+).',
    whenLabel: 'End of any turn',
    isFixedEligible: true,
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Char killed (5VP)', vp: 5 }],
    fixedOptions: [{ label: '0', vp: 0 }, { label: '3VP', vp: 3 }, { label: '4VP', vp: 4 }, { label: '5VP', vp: 5 }]
  },
  'a-tempting-target': {
    id: 'a-tempting-target',
    shortSummary: 'Opponent picks a NML objective; control it at end of your turn for 5VP.',
    whenLabel: 'End of your turn',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Controlled (5VP)', vp: 5 }]
  },
  'behind-enemy-lines': {
    id: 'behind-enemy-lines',
    shortSummary: '3VP per friendly unit wholly in opponent’s DZ (max 5VP). Optional free redraw in R1.',
    whenLabel: 'End of your turn',
    round1Rule: 'optional-redraw',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '1 unit (3VP)', vp: 3 }, { label: '2+ units (5VP)', vp: 5 }]
  },
  'bring-it-down': {
    id: 'bring-it-down',
    shortSummary: 'Destroy enemy model with W10+: 5VP Tactical / 4VP Fixed (max 5VP).',
    whenLabel: 'End of any turn',
    isFixedEligible: true,
    tacticalOptions: [{ label: '0', vp: 0 }, { label: 'Destroyed (5VP)', vp: 5 }],
    fixedOptions: [{ label: '0', vp: 0 }, { label: '1 model (4VP)', vp: 4 }, { label: '2+ models (5VP)', vp: 5 }]
  },
  'burden-of-trust': {
    id: 'burden-of-trust',
    shortSummary: '2VP per objective guarded by a chosen friendly unit (max 5VP).',
    whenLabel: 'End of opp turn / R5',
    tacticalOptions: [{ label: '0', vp: 0 }, { label: '1 obj (2VP)', vp: 2 }, { label: '2 objs (4VP)', vp: 4 }, { label: '3+ objs (5VP)', vp: 5 }]
  }
};
