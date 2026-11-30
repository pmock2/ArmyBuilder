import { Datasheet, WeaponProfile, WargearOption } from '../types/roster';

const AEGIS_WEAPONS: { id: string; weapon: WeaponProfile }[] = [
  {
    id: 'aegis-pod-volkite-serpenta-salvo',
    weapon: {
      name: 'Volkite Serpenta-Salvo',
      range: '36"',
      A: '6',
      BS: '4+',
      S: '6',
      AP: '0',
      D: '2',
      keywords: 'Devastating Wounds, Heavy, One Shot'
    }
  },
  {
    id: 'aegis-pod-sol-lance-laser-salvo',
    weapon: {
      name: 'Sol-Lance Laser Salvo',
      range: '48"',
      A: '1',
      BS: '4+',
      S: '12',
      AP: '-3',
      D: 'D6+1',
      keywords: 'Heavy, One Shot'
    }
  },
  {
    id: 'aegis-pod-valkyrie-cluster-missile',
    weapon: {
      name: 'Valkyrie Cluster Missile',
      range: '48"',
      A: '2D6',
      BS: '4+',
      S: '5',
      AP: '-1',
      D: '1',
      keywords: 'Blast, Indirect Fire, Heavy, One Shot'
    }
  },
  {
    id: 'aegis-pod-hunter-krak-warhead',
    weapon: {
      name: 'Hunter-Krak Warhead',
      range: '48"',
      A: '1',
      BS: '4+',
      S: '10',
      AP: '-2',
      D: 'D6',
      keywords: 'Indirect Fire, Heavy, One Shot'
    }
  }
];

const AEGIS_WARGEAR_OPTIONS: WargearOption[] = AEGIS_WEAPONS.map(({ id, weapon }) => ({
  id,
  name: weapon.name,
  maxCount: 1,
  profiles: [
    {
      name: weapon.name,
      type: 'ranged',
      count: 1,
      range: weapon.range,
      A: weapon.A,
      BS: weapon.BS,
      S: weapon.S,
      AP: weapon.AP,
      D: weapon.D,
      keywords: weapon.keywords
    }
  ]
}));

export const AEGIS_AUTOMATED_MUNITIONS_POD: Datasheet = {
  id: 'special-aegis-automated-munitions-pod',
  name: 'Aegis-Pattern Automated Munitions Pod',
  primaryCategory: 'Vehicle',
  categories: [
    'Vehicle',
    'Artillery',
    'Aegis-Pattern Automated Munitions Pod',
    'Imperium',
    'Faction: Adeptus Astartes'
  ],
  keywords: ['Vehicle', 'Artillery', 'Aegis-Pattern Automated Munitions Pod'],
  factionKeywords: ['Imperium', 'Adeptus Astartes'],
  isCharacter: false,
  isEpicHero: false,
  isBattleline: false,
  isDedicatedTransport: false,
  isLeader: false,
  isSupport: false,
  isSpecial: true,
  maxPerArmy: 1,
  canLead: [],
  baseCost: 0,
  minModels: 1,
  maxModels: 1,
  costTiers: [{ models: 1, cost: 0 }],
  stats: {
    name: 'Aegis-Pattern Automated Munitions Pod',
    M: '0"',
    T: '6',
    Sv: '3+',
    InSv: '',
    W: '4',
    Ld: '7+',
    OC: '0',
    Base: '40mm or 60mm round base'
  },
  rangedWeapons: AEGIS_WEAPONS.map((w) => w.weapon),
  meleeWeapons: [],
  abilities: [
    {
      name: 'Deep Strike',
      description:
        'Core Ability: During deployment, you can set up this unit in Reserves instead of setting it up on the battlefield. In the Reinforcements step of one of your Movement phases, you can set up this unit anywhere on the battlefield that is more than 9" horizontally away from all enemy models.'
    },
    {
      name: 'Deadly Demise 1',
      description:
        'Core Ability: When this model is destroyed, roll one D6 before removing it from play. On a 6, it explodes, and each unit within 6" suffers 1 mortal wound.'
    },
    {
      name: 'Ordnance Drop',
      description:
        'During the Declare Battle Formations step, if this model is set up in Reserves, it can be deployed at the start of any of your Movement phases anywhere on the battlefield that is more than 9" away from all enemy models.'
    },
    {
      name: 'Autonomous Payload',
      description: 'This model can never be targeted by Stratagems.'
    },
    {
      name: 'Single-Salvo Munition',
      description:
        'During the battle, this model can only make ranged attacks a single time (including Overwatch). Once this model has resolved a single shooting activation with its selected ranged weapon, it cannot shoot again for the remainder of the battle and becomes an inert terrain feature until destroyed.'
    },
    {
      name: 'Non-Scoring Asset',
      description:
        'This unit cannot perform actions, hold objectives, or be used to score any Secondary Objectives (for either player, including positional, action-based, or kill-based Secondaries).'
    },
    {
      name: 'Unit Composition',
      description:
        '1 Aegis-Pattern Automated Munitions Pod (40mm or 60mm round base). House Rule / Narrative Asset — 1 per army.'
    }
  ],
  transportCapacity: null,
  wargearGroups: [
    {
      id: 'aegis-pod-ranged-weapon',
      name: 'Ranged Weapon (Select 1 before the battle)',
      min: 1,
      max: 1,
      isExclusive: true,
      defaultOptionIds: [AEGIS_WEAPONS[0].id],
      options: AEGIS_WARGEAR_OPTIONS
    }
  ],
  baseProfileNames: [
    'Aegis-Pattern Automated Munitions Pod',
    'Deep Strike',
    'Deadly Demise 1',
    'Ordnance Drop',
    'Autonomous Payload',
    'Single-Salvo Munition',
    'Non-Scoring Asset',
    'Unit Composition'
  ],
  baseWeaponCounts: {}
};

export const SPECIAL_UNITS: Datasheet[] = [AEGIS_AUTOMATED_MUNITIONS_POD];

function resolveFactionKeywordsForUnit(options?: {
  factionId?: string;
  factionName?: string | null;
  subFactionName?: string | null;
  superFaction?: string | null;
}): { factionKeywords: string[]; factionCategories: string[] } {
  const factionName = (options?.factionName || '').trim();
  const superFaction = (options?.superFaction || '').trim();
  const factionId = (options?.factionId || '').toLowerCase();

  if (!factionName) {
    return {
      factionKeywords: ['Imperium', 'Adeptus Astartes'],
      factionCategories: ['Imperium', 'Faction: Adeptus Astartes']
    };
  }

  const isSpaceMarines =
    factionName.toLowerCase() === 'space marines' ||
    factionId.includes('space-marines');

  if (isSpaceMarines) {
    return {
      factionKeywords: ['Imperium', 'Adeptus Astartes'],
      factionCategories: ['Imperium', 'Faction: Adeptus Astartes']
    };
  }

  const factionKeywords: string[] = [];
  const factionCategories: string[] = [];

  if (
    superFaction &&
    (superFaction.toLowerCase() === 'imperium' || superFaction.toLowerCase() === 'chaos') &&
    superFaction.toLowerCase() !== factionName.toLowerCase()
  ) {
    factionKeywords.push(superFaction);
    factionCategories.push(superFaction);
  }

  factionKeywords.push(factionName);
  factionCategories.push(`Faction: ${factionName}`);

  return { factionKeywords, factionCategories };
}

export function getSpecialUnitsForFaction(options?: {
  factionId?: string;
  factionName?: string | null;
  subFactionName?: string | null;
  superFaction?: string | null;
}): Datasheet[] {
  const { factionKeywords, factionCategories } = resolveFactionKeywordsForUnit(options);
  return SPECIAL_UNITS.map((unit) => ({
    ...unit,
    factionKeywords,
    categories: [...unit.keywords, ...factionCategories]
  }));
}
