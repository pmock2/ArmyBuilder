import {
  Datasheet,
  SelectedUnit,
  Enhancement,
  StatModifier,
  WargearOption,
  WeaponProfile,
  Ability,
  isRetinueUnit
} from '../types/roster';

export interface SourcedStatModifier {
  mod: StatModifier;
  source: string;
  sourceType: 'wargear' | 'enhancement' | 'ability';
}

export interface ComputedStatValue {
  value: string;
  baseValue: string;
  isModified: boolean;
  sources: string[];
}

export interface ComputedStatProfile {
  name: string;
  count?: number;
  Base?: string;
  M: ComputedStatValue;
  T: ComputedStatValue;
  Sv: ComputedStatValue;
  W: ComputedStatValue;
  Ld: ComputedStatValue;
  OC: ComputedStatValue;
  InSv: ComputedStatValue;
}

export interface ComputedWeaponProfile {
  name: string;
  displayName: string;
  range: ComputedStatValue;
  A: ComputedStatValue;
  skill: ComputedStatValue;
  S: ComputedStatValue;
  AP: ComputedStatValue;
  D: ComputedStatValue;
  baseKeywords: string;
  addedKeywords: { kw: string; source: string }[];
  weaponSource?: { label: string; type: 'wargear' | 'enhancement' };
}

export interface ComputedAbility extends Ability {
  sourceInfo?: { label: string; type: 'wargear' | 'enhancement' | 'ability' };
}

export interface ExtractedAbilityModifiers {
  mods: StatModifier[];
  requiresLeading: boolean;
}

const KNOWN_UNBRACKETED_WEAPON_KEYWORDS: RegExp[] = [
  /\blethal\s+hits(?:\s*:\s*non-[a-z/]+)?/gi,
  /\bsustained\s+hits\s+\d+(?:\s*:\s*non-[a-z/]+)?/gi,
  /\bdevastating\s+wounds(?:\s*:\s*non-[a-z/]+)?/gi,
  /\bignores\s+cover\b/gi,
  /\blance\b/gi,
  /\bassault\b/gi,
  /\bprecision\b/gi,
  /\btwin-linked\b/gi,
  /\brapid\s+fire\s+\d+\b/gi,
  /\banti-[a-z/]+\s+\d\+/gi,
  /\bheavy\b/gi
];

const KNOWN_FILTER_WEAPON_KEYWORDS = new Set([
  'melta',
  'torrent',
  'psychic',
  'blast',
  'heavy',
  'pistol',
  'twin-linked',
  'flamer',
  'hazardous',
  'indirect fire',
  'lance',
  'lethal hits',
  'sustained hits',
  'devastating wounds',
  'precision',
  'ignores cover',
  'rapid fire',
  'assault'
]);

const CONDITIONAL_CLAUSE_RE =
  /\b(?:if\b|when\b|while\b|whilst\b|once\s+per|in\s+your\b|in\s+the\b|at\s+the\s+start|at\s+the\s+end|each\s+time\b|until\s+the\s+end|until\s+the\s+start|select\s+one|you\s+can\b|unless\b|provided\b|that\s+target|targeting\b|remained\s+stationary|within\s+\d|against\b|excluding\b|except\b|made\s+a\s+charge|charge\s+move|normal\s+move|advance\s+move|fall-?back\s+move|empowered|battle-?shocked|below\s+half|below\s+starting|on\s+top\s+of|bodyguard\s+models|other\s+character\s+models)\b/i;

const MENTIONS_UNIT_RE =
  /\b(?:this\s+unit|that\s+unit|the\s+bearer's\s+unit|this\s+model's\s+unit)\b|(?:^|[,.:]\s*|\band\s+|\bby\s+)(?:all\s+)?models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's)\s+unit\b/i;

const UNIT_POSSESSIVE_RE = "(?:this|that|the\\s+bearer's|this\\s+model's)\\s+unit's";
const UNIT_EQUIPPER_RE = "(?:(?:(?:all\\s+)?models\\s+in\\s+)?(?:this|that|the\\s+bearer's|this\\s+model's)\\s+unit)";

function formatWeaponKeywordLabel(raw: string): string {
  const cleaned = raw.replace(/[\[\]\*\^]/g, '').replace(/\s+/g, ' ').trim();
  const colonIdx = cleaned.indexOf(':');
  const mainPart = (colonIdx >= 0 ? cleaned.slice(0, colonIdx) : cleaned).trim();
  const suffixPart = colonIdx >= 0 ? cleaned.slice(colonIdx + 1).trim() : '';

  const formatMain = (s: string) =>
    s
      .split(/\s+/)
      .map((word) => {
        if (word.includes('-')) {
          const [first, ...rest] = word.split('-');
          const capFirst = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
          const capRest = rest.map((r) =>
            first.toLowerCase() === 'anti'
              ? r.charAt(0).toUpperCase() + r.slice(1).toLowerCase()
              : r.toLowerCase()
          );
          return [capFirst, ...capRest].join('-');
        }
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      })
      .join(' ');

  const formattedMain = formatMain(mainPart);
  if (!suffixPart) return formattedMain;
  return `${formattedMain}: ${suffixPart}`;
}

function expandAbilityClauses(body: string): string[] {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const expandedBlocks: string[] = [];
  let activeStem: string | null = null;

  for (const line of lines) {
    const isBullet = /^[-•▪\*]\s*/.test(line);
    const cleanedLine = line.replace(/^[-•▪\*]\s*/, '').trim();
    if (!cleanedLine) continue;

    if (isBullet && activeStem) {
      expandedBlocks.push(`${activeStem} ${cleanedLine}`);
      continue;
    }

    if (cleanedLine.endsWith(':') && !/[.!?]\s+\S/.test(cleanedLine)) {
      activeStem = cleanedLine.slice(0, -1).trim();
      continue;
    }

    activeStem = null;
    expandedBlocks.push(cleanedLine);
  }

  const clauses: string[] = [];
  for (const block of expandedBlocks) {
    const sentences = block
      .split(/(?<=[.!?])\s+|;+\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sentence of sentences) {
      const parts = sentence
        .split(/,\s*and\s+|\s+and\s+(?=(?:ranged\s+|melee\s+|weapons\s+|models\s+|this\s+|that\s+|add\s+|improve\s+|change\s+|set\s+))/i)
        .map((p) => p.trim())
        .filter(Boolean);
      clauses.push(...parts);
    }
  }
  return clauses;
}

function pushWeaponStatTokenMods(
  mods: StatModifier[],
  targets: ('ranged' | 'melee')[],
  statToken: string,
  val: number,
  requiredWeaponKeyword?: string,
  requiredWeaponName?: string
) {
  const token = statToken.trim().toLowerCase();
  let stat: StatModifier['stat'] | null = null;
  let type: 'increment' | 'decrement' = 'increment';

  if (token === 'a' || token === 'attack' || token === 'attacks') {
    stat = 'A';
    type = 'increment';
  } else if (token === 's' || token === 'strength') {
    stat = 'S';
    type = 'increment';
  } else if (token === 'd' || token === 'damage') {
    stat = 'D';
    type = 'increment';
  } else if (token === 'r' || token === 'range') {
    stat = 'range';
    type = 'increment';
  } else if (token === 'ap' || token === 'armour penetration') {
    stat = 'AP';
    type = 'decrement';
  } else if (token === 'bs' || token === 'ballistic skill') {
    stat = 'BS';
    type = 'decrement';
  } else if (token === 'ws' || token === 'weapon skill') {
    stat = 'WS';
    type = 'decrement';
  }

  if (!stat || !(val > 0)) return;
  for (const t of targets) {
    if (stat === 'BS' && t !== 'ranged') continue;
    if (stat === 'WS' && t !== 'melee') continue;
    if (stat === 'range' && t !== 'ranged') continue;
    const mod: StatModifier = { target: t, stat, type, value: val };
    if (requiredWeaponKeyword) mod.requiredWeaponKeyword = requiredWeaponKeyword;
    if (requiredWeaponName) mod.requiredWeaponName = requiredWeaponName;
    mods.push(mod);
  }
}

/**
 * Extracts unconditional unit-wide StatModifiers from a datasheet or wargear ability
 * (such as Tactical Precision granting [LETHAL HITS: non-MONSTER/VEHICLE] to the unit's attacks).
 */
export function extractStatModifiersFromAbility(
  ability?: Ability | null
): ExtractedAbilityModifiers | null {
  if (!ability?.description) return null;

  const raw = ability.description
    .replace(/[\*\^]/g, '')
    .replace(/[\u2011\u2013\u2014]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/^[\s:•▪\-]+/, '')
    .trim();

  const leadingMatch = raw.match(
    /^while\s+(?:(?:this\s+(?:model|unit)|the\s+bearer)\s+is\s+)?leading\s+a(?:\s+bodyguard)?\s+unit(?:\s+and\s+contains\s+(?:a|an)\s+[^,]+)?,?\s*([\s\S]+)$/i
  );
  const requiresLeading = Boolean(leadingMatch);
  let body = (leadingMatch ? leadingMatch[1] : raw).trim();

  if (!leadingMatch) {
    const containsModelMatch = body.match(
      /^while\s+this\s+unit\s+contains\s+(?:a|an)\s+[^,.:]+,?\s*([\s\S]+)$/i
    );
    if (containsModelMatch) {
      body = containsModelMatch[1].trim();
    }
  }

  const clauses = expandAbilityClauses(body);
  const mods: StatModifier[] = [];

  for (const clause of clauses) {
    if (CONDITIONAL_CLAUSE_RE.test(clause)) continue;
    if (!MENTIONS_UNIT_RE.test(clause)) continue;

    // 1. Weapon keyword & "+X A/S/AP/D/R" grants
    const attacksMatch = clause.match(
      new RegExp(`\\b${UNIT_POSSESSIVE_RE}\\s+(ranged\\s+|melee\\s+)?(?:attacks|weapons)\\s+have(?:\\s+the)?\\s+(.+)$`, 'i')
    );
    const weaponsMatch = clause.match(
      new RegExp(`\\b(ranged\\s+|melee\\s+)?weapons\\s+equipped\\s+by\\s+${UNIT_EQUIPPER_RE}\\s+have(?:\\s+the)?\\s+(.+)$`, 'i')
    );

    const kwScopeMatch = attacksMatch || weaponsMatch;
    if (kwScopeMatch) {
      const scopeWord = (kwScopeMatch[1] || '').trim().toLowerCase();
      const targets: ('ranged' | 'melee')[] =
        scopeWord === 'ranged'
          ? ['ranged']
          : scopeWord === 'melee'
          ? ['melee']
          : ['ranged', 'melee'];
      const tail = kwScopeMatch[2];

      const bracketMatches = Array.from(tail.matchAll(/\[([^\]]+)\]/g));
      const keywordsToAdd: string[] = [];

      if (bracketMatches.length > 0) {
        for (const bm of bracketMatches) {
          const formatted = formatWeaponKeywordLabel(bm[1]);
          if (formatted && !keywordsToAdd.some((k) => k.toLowerCase() === formatted.toLowerCase())) {
            keywordsToAdd.push(formatted);
          }
        }
      } else if (!/^\+\d+/.test(tail.trim())) {
        for (const pattern of KNOWN_UNBRACKETED_WEAPON_KEYWORDS) {
          const m = tail.match(pattern);
          if (m) {
            for (const rawKw of m) {
              const formatted = formatWeaponKeywordLabel(rawKw);
              if (formatted && !keywordsToAdd.some((k) => k.toLowerCase() === formatted.toLowerCase())) {
                keywordsToAdd.push(formatted);
              }
            }
          }
        }
      }

      for (const kw of keywordsToAdd) {
        for (const t of targets) {
          mods.push({
            target: t,
            stat: 'keywords',
            type: 'append',
            value: kw
          });
        }
      }

      // Check inline "+X A/S/AP/D/R/BS/WS" in the same tail (e.g. "This unit's melee attacks have +1 A.")
      const weaponBonusMatches = Array.from(
        tail.matchAll(/\+(\d+)(?:["″])?\s*((?:(?:A|S|AP|D|R|Range|BS|WS)(?:\s*,\s*|\s+and\s+)?)+)(?=\.|$|\s+(?:and|or)\b)/gi)
      );
      for (const bm of weaponBonusMatches) {
        const val = Number(bm[1]);
        const statList = bm[2]
          .split(/\s*,\s*|\s+and\s+/i)
          .map((s) => s.trim())
          .filter(Boolean);
        for (const st of statList) {
          pushWeaponStatTokenMods(mods, targets, st, val);
        }
      }
    }

    // 2. "add X to the <chars> characteristic of <weapons>" or "improve the <chars> characteristic of <weapons> by X"
    const addWeaponCharMatch = clause.match(
      new RegExp(
        `add\\s+(\\d+)(?:["″])?\\s+to\\s+the\\s+(.+?)\\s+characteristics?\\s+of\\s+(?:(ranged|melee)\\s+)?(?:([A-Za-z0-9\\s-]+?)\\s+)?weapons\\s+equipped\\s+by\\s+${UNIT_EQUIPPER_RE}\\b`,
        'i'
      )
    );
    const improveWeaponCharMatch = clause.match(
      new RegExp(
        `improve\\s+the\\s+(.+?)\\s+characteristics?\\s+of\\s+(?:(ranged|melee)\\s+)?(?:([A-Za-z0-9\\s-]+?)\\s+)?weapons\\s+equipped\\s+by\\s+${UNIT_EQUIPPER_RE}\\s+by\\s+(\\d+)(?:["″])?`,
        'i'
      )
    );

    const wCharMatch = addWeaponCharMatch || improveWeaponCharMatch;
    if (wCharMatch) {
      const val = Number(addWeaponCharMatch ? wCharMatch[1] : wCharMatch[4]);
      const charsRaw = addWeaponCharMatch ? wCharMatch[2] : wCharMatch[1];
      const scopeWord = (wCharMatch[3] || '').trim().toLowerCase();
      const filterWord = (addWeaponCharMatch ? wCharMatch[4] : wCharMatch[3] || '').trim();

      let reqKw: string | undefined;
      let reqName: string | undefined;
      if (filterWord) {
        if (KNOWN_FILTER_WEAPON_KEYWORDS.has(filterWord.toLowerCase())) {
          reqKw = filterWord;
        } else {
          reqName = filterWord;
        }
      }

      const targets: ('ranged' | 'melee')[] =
        scopeWord === 'ranged'
          ? ['ranged']
          : scopeWord === 'melee'
          ? ['melee']
          : reqKw?.toLowerCase() === 'melta'
          ? ['ranged']
          : ['ranged', 'melee'];

      const charTokens: string[] = [];
      if (/\battacks?\b/i.test(charsRaw)) charTokens.push('attacks');
      if (/\bstrength\b/i.test(charsRaw)) charTokens.push('strength');
      if (/\bdamage\b/i.test(charsRaw)) charTokens.push('damage');
      if (/\brange\b/i.test(charsRaw)) charTokens.push('range');
      if (/\b(?:armour\s+penetration|AP)\b/i.test(charsRaw)) charTokens.push('ap');
      if (/\b(?:ballistic\s+skill|BS)\b/i.test(charsRaw)) charTokens.push('bs');
      if (/\b(?:weapon\s+skill|WS)\b/i.test(charsRaw)) charTokens.push('ws');

      for (const ct of charTokens) {
        pushWeaponStatTokenMods(mods, targets, ct, val, reqKw, reqName);
      }
    }

    // 3. Unit characteristic increments (short "+X T/OC/M/W" and long "add/improve ... characteristic of models in unit")
    const shortUnitBonusMatches = Array.from(
      clause.matchAll(
        /(?:this|that|the\s+bearer's|this\s+model's)\s+unit\s+(?:has|have)\s+\+(\d+)(?:["″])?\s*(M|T|W|OC)\b/gi
      )
    );
    for (const m of shortUnitBonusMatches) {
      const val = Number(m[1]);
      const stat = m[2].toUpperCase() as 'M' | 'T' | 'W' | 'OC';
      if (val > 0) {
        mods.push({ target: 'unit', stat, type: 'increment', value: val });
      }
    }

    const addUnitCharMatch = clause.match(
      new RegExp(
        `add\\s+(\\d+)(?:["″])?\\s+to\\s+the\\s+(.+?)\\s+characteristics?\\s+of\\s+${UNIT_EQUIPPER_RE}\\b`,
        'i'
      )
    );
    const improveUnitCharMatch = clause.match(
      new RegExp(
        `improve\\s+the\\s+(.+?)\\s+characteristics?\\s+of\\s+${UNIT_EQUIPPER_RE}\\s+by\\s+(\\d+)(?:["″])?`,
        'i'
      )
    );
    const uCharMatch = addUnitCharMatch || improveUnitCharMatch;
    if (uCharMatch && !/\bweapons\s+equipped\s+by\b/i.test(clause)) {
      const val = Number(addUnitCharMatch ? uCharMatch[1] : uCharMatch[2]);
      const charsRaw = addUnitCharMatch ? uCharMatch[2] : uCharMatch[1];
      if (val > 0) {
        if (/\b(?:move|movement)\b/i.test(charsRaw)) {
          mods.push({ target: 'unit', stat: 'M', type: 'increment', value: val });
        }
        if (/\btoughness\b/i.test(charsRaw)) {
          mods.push({ target: 'unit', stat: 'T', type: 'increment', value: val });
        }
        if (/\bwounds?\b/i.test(charsRaw)) {
          mods.push({ target: 'unit', stat: 'W', type: 'increment', value: val });
        }
        if (/\b(?:objective\s+control|OC)\b/i.test(charsRaw)) {
          mods.push({ target: 'unit', stat: 'OC', type: 'increment', value: val });
        }
        if (/\b(?:leadership|Ld)\b/i.test(charsRaw)) {
          mods.push({ target: 'unit', stat: 'Ld', type: 'decrement', value: val });
        }
        if (/\bsave\b/i.test(charsRaw) && !/\binvulnerable\b/i.test(charsRaw)) {
          mods.push({ target: 'unit', stat: 'Sv', type: 'decrement', value: val });
        }
      }
    }

    // 4. Unit characteristic sets (Sv, InSv, M, Ld)
    const svSetMatch =
      clause.match(/(?:has|have)\s+(?:a\s+)?Save\s+characteristic\s+of\s+(\d\+)/i) ||
      clause.match(
        new RegExp(`\\b(?:change|set)\\s+the\\s+Save\\s+characteristic\\s+of\\s+${UNIT_EQUIPPER_RE}\\s+to\\s+(\\d\\+)`, 'i')
      );
    if (svSetMatch) {
      mods.push({ target: 'unit', stat: 'Sv', type: 'set', value: svSetMatch[1] });
    }

    const inSvSetMatch =
      clause.match(/(?:has|have)\s+(?:a\s+|an\s+)?(\d\+)\s+(?:invulnerable\s+save|InvSv)\b/i) ||
      clause.match(/(?:has|have)\s+(?:an\s+)?invulnerable\s+save\s+characteristic\s+of\s+(\d\+)/i) ||
      (/\b(?:has|have)\b/i.test(clause)
        ? clause.match(/\b(?:a|an)\s+(\d\+)\s+(?:invulnerable\s+save|InvSv)\b/i)
        : null);
    if (inSvSetMatch) {
      mods.push({ target: 'unit', stat: 'InSv', type: 'set', value: inSvSetMatch[1] });
    }

    const moveSetMatch =
      clause.match(/(?:has|have)\s+(?:a\s+)?Move\s+characteristic\s+of\s+(\d+)(?:["″])?/i) ||
      clause.match(
        new RegExp(`\\b(?:change|set)\\s+the\\s+Move\\s+characteristic\\s+of\\s+${UNIT_EQUIPPER_RE}\\s+to\\s+(\\d+)(?:["″])?`, 'i')
      );
    if (moveSetMatch) {
      mods.push({ target: 'unit', stat: 'M', type: 'set', value: `${moveSetMatch[1]}"` });
    }

    const ldSetMatch =
      clause.match(/(?:has|have)\s+(?:a\s+)?Leadership\s+characteristic\s+of\s+(\d+\+)/i) ||
      clause.match(
        new RegExp(`\\b(?:change|set)\\s+the\\s+Leadership\\s+characteristic\\s+of\\s+${UNIT_EQUIPPER_RE}\\s+to\\s+(\\d+\\+)`, 'i')
      );
    if (ldSetMatch) {
      mods.push({ target: 'unit', stat: 'Ld', type: 'set', value: ldSetMatch[1] });
    }
  }

  return mods.length > 0 ? { mods, requiresLeading } : null;
}

function getUnitDirectEquippedAbilities(ds: Datasheet, sel?: SelectedUnit | null): Ability[] {
  const wargearGroups = ds.wargearGroups || [];
  const getGroupSelIds = (groupId: string, defaultIds: string[]): string[] => {
    if (sel?.selectedOptions && sel.selectedOptions[groupId] !== undefined) {
      return sel.selectedOptions[groupId];
    }
    return defaultIds || [];
  };
  const baseProfileSet = new Set(ds.baseProfileNames || []);
  const selectedSet = new Set<string>();
  const unselectedSet = new Set<string>();
  const optionAbilities: Ability[] = [];

  for (const group of wargearGroups) {
    if (group.requiresOption) {
      const reqGroup = wargearGroups.find((wg) => wg.id === group.requiresOption!.groupId);
      const reqSelIds = reqGroup ? getGroupSelIds(reqGroup.id, reqGroup.defaultOptionIds) : [];
      if (!reqSelIds.includes(group.requiresOption.optionId)) {
        for (const opt of group.options) {
          for (const p of opt.profiles || []) unselectedSet.add(p.name);
        }
        continue;
      }
    }
    const selIds = getGroupSelIds(group.id, group.defaultOptionIds);
    for (const opt of group.options) {
      const isSelected = selIds.includes(opt.id);
      for (const p of opt.profiles || []) {
        if (isSelected) {
          selectedSet.add(p.name);
          if (p.type === 'ability' && p.description && !optionAbilities.some((a) => a.name === p.name)) {
            optionAbilities.push({ name: p.name, description: p.description });
          }
        } else {
          unselectedSet.add(p.name);
        }
      }
    }
  }

  const isEq = (name: string): boolean => {
    if (wargearGroups.length === 0) return true;
    return selectedSet.has(name) || baseProfileSet.has(name) || !unselectedSet.has(name);
  };

  const result: Ability[] = [...(ds.abilities || []).filter((a) => isEq(a.name))];
  for (const oa of optionAbilities) {
    if (!result.some((a) => a.name === oa.name)) {
      result.push(oa);
    }
  }
  return result;
}

/**
 * Checks whether an enhancement equipped by a Leader/Support unit grants
 * rules or stat bonuses to the unit it is leading.
 */
export function doesEnhancementAffectLedUnit(enh?: Enhancement | null): boolean {
  if (!enh) return false;
  const rawDesc = [
    enh.description || '',
    ...(enh.profiles || []).map((p) => p.description || '')
  ].join(' ');
  const desc = rawDesc.replace(/[\*\^]/g, '');
  return /bearer['’]?s\s+unit|leading\s+a|while\s+(?:the\s+bearer|this\s+model)\s+is\s+leading|models\s+in\s+(?:that|this|the\s+bearer['’]?s)\s+unit|\bthis\s+unit\b|bodyguard/i.test(
    desc
  );
}

/**
 * Determines whether a specific StatModifier on a Leader's enhancement applies
 * to the led bodyguard unit (rather than only to the bearer model itself).
 */
export function doesStatModifierApplyToLedUnit(enh: Enhancement, sm: StatModifier): boolean {
  if (!doesEnhancementAffectLedUnit(enh)) return false;
  const rawDesc = [
    enh.description || '',
    ...(enh.profiles || []).map((p) => p.description || '')
  ].join(' ');
  const desc = rawDesc.replace(/[\*\^]/g, '');

  if (sm.target === 'unit') {
    if (sm.stat === 'W') {
      return /wounds\s+characteristic\s+of\s+(?:models\s+in\s+)?(?:that|this|the\s+bearer['’]?s)\s+unit/i.test(
        desc
      );
    }
    if (sm.stat === 'T') {
      if (
        /bearer['’]?s\s+toughness\s+characteristic/i.test(desc) &&
        !/toughness\s+characteristic\s+of\s+models\s+in/i.test(desc)
      ) {
        return false;
      }
    }
    if (sm.stat === 'OC') {
      if (
        /bearer['’]?s\s+objective\s+control\s+characteristic/i.test(desc) &&
        !/objective\s+control\s+characteristic\s+of\s+models\s+in/i.test(desc)
      ) {
        return false;
      }
    }
    if (sm.stat === 'Sv' || sm.stat === 'InSv') {
      if (
        /the\s+bearer\s+has\s+a\s+\d\+\s+(?:invulnerable\s+)?save/i.test(desc) &&
        !/(?:models\s+in\s+(?:that|this|the\s+bearer['’]?s)\s+unit|this\s+unit)\s+(?:has|have)\s+a\s+\d\+/i.test(
          desc
        )
      ) {
        return false;
      }
    }
    return true;
  }

  if (sm.target === 'ranged' || sm.target === 'melee') {
    const mentionsUnitWeapons =
      /weapons\s+equipped\s+by\s+(?:(?:the\s+)?models\s+in\s+)?(?:that|this|the\s+bearer['’]?s|this\s+model['’]?s)\s+unit|(?:that|this|the\s+bearer['’]?s|this\s+model['’]?s)\s+unit['’]?s\s+(?:ranged\s+|melee\s+)?(?:weapons|attacks)|(?:ranged|melee)\s+attacks\s+made\s+by\s+(?:models\s+in\s+)?(?:that|this|the\s+bearer['’]?s|this\s+model['’]?s)\s+unit|models\s+in\s+(?:that|this|the\s+bearer['’]?s|this\s+model['’]?s)\s+unit\s+have\s+(?:the\s+)?\[/i.test(
        desc
      );
    const mentionsBearerWeaponsOnly =
      /bearer['’]?s\s+(?:melee\s+|ranged\s+)?weapons|weapons\s+equipped\s+by\s+the\s+bearer|this\s+model['’]?s\s+(?:melee\s+|ranged\s+)?(?:weapons|attacks)/i.test(
        desc
      );
    if (mentionsBearerWeaponsOnly && !mentionsUnitWeapons) {
      return false;
    }
    return mentionsUnitWeapons;
  }

  return false;
}

export function applyStatDelta(rawVal: string, delta: number): string {
  const trimmed = (rawVal || '').trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') return rawVal;

  // Dice notation like D6, 2D6, D3+1
  const diceMatch = trimmed.match(/^(\d*D\d+)(?:([+-])(\d+))?$/i);
  if (diceMatch) {
    const dicePart = diceMatch[1].toUpperCase();
    const existingBonus = diceMatch[2]
      ? (diceMatch[2] === '-' ? -Number(diceMatch[3]) : Number(diceMatch[3]))
      : 0;
    const nextBonus = existingBonus + delta;
    if (nextBonus > 0) return `${dicePart}+${nextBonus}`;
    if (nextBonus < 0) return `${dicePart}${nextBonus}`;
    return dicePart;
  }

  // Number with optional suffix like 6", 3+, -1, 4
  const numMatch = trimmed.match(/^(-?\d+)("|\\+|\+)?$/);
  if (numMatch) {
    const nextNum = Number(numMatch[1]) + delta;
    const suffix = numMatch[2] || '';
    return `${nextNum}${suffix}`;
  }

  return rawVal;
}

export function doesWeaponMatchModifier(
  mod: StatModifier,
  weaponKeywords?: string,
  weaponName?: string
): boolean {
  if (mod.requiredWeaponKeyword) {
    const kwLower = (weaponKeywords || '').toLowerCase();
    if (!kwLower.includes(mod.requiredWeaponKeyword.toLowerCase())) return false;
  }
  if (mod.requiredWeaponName) {
    const nameLower = (weaponName || '').toLowerCase();
    if (!nameLower.includes(mod.requiredWeaponName.toLowerCase())) return false;
  }
  return true;
}

export function computeModifiedStat(
  baseVal: string,
  statName: StatModifier['stat'],
  activeMods: SourcedStatModifier[],
  target: StatModifier['target'],
  weaponKeywords?: string,
  weaponName?: string
): ComputedStatValue {
  let current = baseVal || '';
  const sources: string[] = [];

  for (const item of activeMods) {
    const { mod, source } = item;
    if (mod.target !== target || mod.stat !== statName) continue;
    if (!doesWeaponMatchModifier(mod, weaponKeywords, weaponName)) continue;

    if (mod.type === 'set') {
      if (statName === 'InSv' || statName === 'Sv' || statName === 'Ld') {
        const curNum = parseInt(current, 10);
        const nextNum = parseInt(String(mod.value), 10);
        if (Number.isFinite(curNum) && Number.isFinite(nextNum) && curNum <= nextNum) {
          continue;
        }
      }
      if (current === String(mod.value)) {
        continue;
      }
      current = String(mod.value);
      if (!sources.includes(source)) sources.push(source);
    } else if (mod.type === 'increment' || mod.type === 'decrement') {
      const numVal = Number(mod.value || 0);
      if (!isNaN(numVal) && numVal !== 0) {
        const delta = mod.type === 'increment' ? numVal : -numVal;
        current = applyStatDelta(current, delta);
        if (!sources.includes(source)) sources.push(source);
      }
    }
  }

  const isModified = sources.length > 0 && current !== (baseVal || '');
  return {
    value: current,
    baseValue: baseVal || '',
    isModified,
    sources
  };
}

export function computeUnitEquippedData(
  unit: Datasheet,
  selectedUnit?: SelectedUnit | null,
  previewSelectedOptions?: Record<string, string[]>,
  allUnitsInRoster: SelectedUnit[] = [],
  destroyedUnitIds?: Set<string>
) {
  const wargearGroups = unit.wargearGroups || [];

  const getGroupSelectedIds = (groupId: string, defaultIds: string[]): string[] => {
    if (selectedUnit?.selectedOptions && selectedUnit.selectedOptions[groupId] !== undefined) {
      return selectedUnit.selectedOptions[groupId];
    }
    if (!selectedUnit && previewSelectedOptions && previewSelectedOptions[groupId] !== undefined) {
      return previewSelectedOptions[groupId];
    }
    return defaultIds || [];
  };

  const baseProfileSet = new Set(unit.baseProfileNames || []);
  const selectedProfileSet = new Set<string>();
  const unselectedProfileSet = new Set<string>();
  const selectedOptionProfiles: {
    profile: NonNullable<WargearOption['profiles']>[number];
    source: string;
    sourceType: 'wargear' | 'enhancement' | 'ability';
  }[] = [];
  const abilitySourceMap: Record<string, { label: string; type: 'wargear' | 'enhancement' | 'ability' }> = {};
  const weaponSourceMap: Record<string, { label: string; type: 'wargear' | 'enhancement' }> = {};
  const activeStatModifiers: SourcedStatModifier[] = [];
  const modelGroupPrefixes = new Map<string, { displayName: string; perModel: boolean }>();
  const modelPrefixModifiersMap: Record<string, SourcedStatModifier[]> = {};
  const squadOptionStatBatches: { name: string; count: number; mods: SourcedStatModifier[] }[] = [];
  const selectedOptionCountSum: Record<string, number> = {};
  const selectedOptionCountMax: Record<string, number> = {};
  const wargearAbilitiesWithExplicitMods = new Set<string>();

  const currentModels = Math.max(unit.minModels || 1, selectedUnit?.modelsCount || unit.minModels || 1);

  const getGroupRequiredCount = (group: typeof wargearGroups[number]): number => {
    if (!group.requiresOption) return 1;
    const reqGroup = wargearGroups.find((wg) => wg.id === group.requiresOption!.groupId);
    if (!reqGroup) return 0;
    const reqSelIds = getGroupSelectedIds(reqGroup.id, reqGroup.defaultOptionIds);
    return reqSelIds.filter((id) => id === group.requiresOption!.optionId).length;
  };

  // Count distinct single-model scopes (e.g. Sergeant, or optional specialist models)
  // so `perModel` exclusive groups (e.g. "Aggressors — Weapon Option") scale to the remaining models.
  const activeSingleModelPrefixes = new Set<string>();
  let nonExclusiveSpecialistCount = 0;
  for (const group of wargearGroups) {
    if (getGroupRequiredCount(group) === 0) continue;
    const selIds = getGroupSelectedIds(group.id, group.defaultOptionIds);
    if (selIds.length === 0) continue;
    if (!group.perModel && group.name.includes(' — ') && !group.id.endsWith('-squad-options') && !group.requiresOption) {
      const prefix = group.name.split(' — ')[0].trim();
      if (prefix.toLowerCase() !== unit.name.toLowerCase()) {
        activeSingleModelPrefixes.add(prefix);
      }
    } else if (!group.isExclusive && group.id.endsWith('-squad-options')) {
      nonExclusiveSpecialistCount += selIds.length;
    }
  }
  const perModelCount = Math.max(1, currentModels - activeSingleModelPrefixes.size - nonExclusiveSpecialistCount);
  const squadLoadoutWeaponKeys = new Set<string>();

  for (const group of wargearGroups) {
    const requiredCount = getGroupRequiredCount(group);
    if (requiredCount === 0) {
      for (const opt of group.options) {
        for (const p of opt.profiles || []) {
          unselectedProfileSet.add(p.name);
        }
      }
      continue;
    }

    const rawSelectedIds = getGroupSelectedIds(group.id, group.defaultOptionIds);
    const isMultiModelUnit = (unit.maxModels || 1) > 1;
    const groupPrefix = group.name.includes(' — ') ? group.name.split(' — ')[0].trim() : '';
    const groupPrefixKey = groupPrefix.toLowerCase();
    const isSquadOptionsGroup = group.id.endsWith('-squad-options');
    const isModelScoped =
      isMultiModelUnit &&
      Boolean(groupPrefix) &&
      groupPrefixKey !== unit.name.toLowerCase();
    const isSubModelScoped = isModelScoped && !group.perModel;

    if (isSquadOptionsGroup && group.min >= 1) {
      for (const opt of group.options) {
        for (const p of opt.profiles || []) {
          if (p.type === 'ranged' || p.type === 'melee') {
            squadLoadoutWeaponKeys.add(`${p.type}:${p.name}`);
            squadLoadoutWeaponKeys.add(p.name);
          }
        }
      }
    }

    if (isModelScoped && !isSquadOptionsGroup && !group.requiresOption) {
      const existingPrefix = modelGroupPrefixes.get(groupPrefixKey);
      modelGroupPrefixes.set(groupPrefixKey, {
        displayName: existingPrefix?.displayName || groupPrefix,
        perModel: Boolean(existingPrefix?.perModel || group.perModel)
      });
    }

    for (const opt of group.options) {
      const optCount = rawSelectedIds.filter((id) => id === opt.id).length;
      const isSelected = optCount > 0;
      if (isSelected && opt.statModifiers) {
        if (isModelScoped && isSquadOptionsGroup) {
          const unitModsForOpt: SourcedStatModifier[] = [];
          for (const sm of opt.statModifiers) {
            const sourced: SourcedStatModifier = {
              mod: sm,
              source: `Wargear: ${opt.name}`,
              sourceType: 'wargear'
            };
            if (sm.target === 'unit') {
              unitModsForOpt.push(sourced);
            } else {
              activeStatModifiers.push(sourced);
            }
          }
          if (unitModsForOpt.length > 0) {
            squadOptionStatBatches.push({
              name: opt.name,
              count: optCount,
              mods: unitModsForOpt
            });
          }
        } else {
          for (const sm of opt.statModifiers) {
            const repeatCount = sm.type === 'increment' ? optCount : 1;
            for (let r = 0; r < repeatCount; r++) {
              const sourced: SourcedStatModifier = {
                mod: sm,
                source: `Wargear: ${opt.name}`,
                sourceType: 'wargear'
              };
              if (isModelScoped && sm.target === 'unit') {
                if (!modelPrefixModifiersMap[groupPrefixKey]) {
                  modelPrefixModifiersMap[groupPrefixKey] = [];
                }
                modelPrefixModifiersMap[groupPrefixKey].push(sourced);
              } else {
                activeStatModifiers.push(sourced);
              }
            }
          }
        }
      }
      for (const p of opt.profiles || []) {
        if (isSelected) {
          if (p.type === 'ability' && opt.statModifiers && opt.statModifiers.length > 0) {
            wargearAbilitiesWithExplicitMods.add(p.name.toLowerCase());
          }
          selectedProfileSet.add(p.name);
          selectedOptionProfiles.push({
            profile: p,
            source: `Wargear: ${opt.name}`,
            sourceType: 'wargear'
          });
          if (p.type === 'ability' && !baseProfileSet.has(p.name)) {
            const existing = abilitySourceMap[p.name];
            if (isSubModelScoped) {
              const prevModels = existing?.label.includes('(') && existing.label.endsWith(')')
                ? existing.label.slice(existing.label.lastIndexOf('(') + 1, -1).split(', ')
                : [];
              const models = prevModels.includes(groupPrefix) ? prevModels : [...prevModels, groupPrefix];
              abilitySourceMap[p.name] = {
                label: `Wargear • ${opt.name} (${models.join(', ')})`,
                type: 'wargear'
              };
            } else if (!existing) {
              abilitySourceMap[p.name] = { label: `Wargear • ${opt.name}`, type: 'wargear' };
            }
          }
          if (p.type === 'ranged' || p.type === 'melee') {
            const effectiveOptCount = group.requiresOption
              ? optCount * requiredCount
              : (group.perModel ? optCount * perModelCount : optCount);
            const c = (p.count || 1) * effectiveOptCount;
            const typedKey = `${p.type}:${p.name}`;
            selectedOptionCountSum[typedKey] = (selectedOptionCountSum[typedKey] || 0) + c;
            selectedOptionCountMax[typedKey] = Math.max(selectedOptionCountMax[typedKey] || 0, c);
            selectedOptionCountSum[p.name] = (selectedOptionCountSum[p.name] || 0) + c;
            selectedOptionCountMax[p.name] = Math.max(selectedOptionCountMax[p.name] || 0, c);
          }
        } else {
          unselectedProfileSet.add(p.name);
        }
      }
    }
  }

  // 1. Include direct equipped enhancement profiles and stat modifiers on this unit
  const activeEnhancement = selectedUnit?.enhancement;
  if (activeEnhancement) {
    if (activeEnhancement.statModifiers) {
      for (const sm of activeEnhancement.statModifiers) {
        activeStatModifiers.push({
          mod: sm,
          source: `Enhancement: ${activeEnhancement.name}`,
          sourceType: 'enhancement'
        });
      }
    }
    if (activeEnhancement.profiles && activeEnhancement.profiles.length > 0) {
      for (const p of activeEnhancement.profiles) {
        selectedProfileSet.add(p.name);
        selectedOptionProfiles.push({
          profile: p,
          source: `Enhancement: ${activeEnhancement.name}`,
          sourceType: 'enhancement'
        });
        if (p.type === 'ability') {
          abilitySourceMap[p.name] = {
            label: `Enhancement • ${activeEnhancement.name}`,
            type: 'enhancement'
          };
        } else {
          weaponSourceMap[p.name] = {
            label: `Enhancement • ${activeEnhancement.name}`,
            type: 'enhancement'
          };
        }
      }
    } else if (activeEnhancement.description) {
      selectedProfileSet.add(activeEnhancement.name);
      selectedOptionProfiles.push({
        profile: {
          name: activeEnhancement.name,
          type: 'ability',
          description: activeEnhancement.description
        },
        source: `Enhancement: ${activeEnhancement.name}`,
        sourceType: 'enhancement'
      });
      abilitySourceMap[activeEnhancement.name] = {
        label: `Enhancement • ${activeEnhancement.name}`,
        type: 'enhancement'
      };
    }
  }

  // Resolve companion units in the same Attached Unit (Leader, Support, Retinue, or Bodyguard)
  const attachedCompanionUnits: { unit: SelectedUnit; roleLabel: string }[] = [];
  if (selectedUnit && allUnitsInRoster.length > 0) {
    const seenCompanionIds = new Set<string>([selectedUnit.instanceId]);
    const pushCompanion = (comp: SelectedUnit | undefined, roleLabel: string) => {
      if (!comp || seenCompanionIds.has(comp.instanceId)) return;
      if (destroyedUnitIds?.has(comp.instanceId)) return;
      seenCompanionIds.add(comp.instanceId);
      attachedCompanionUnits.push({ unit: comp, roleLabel });
    };

    const resolveRoleLabel = (u: SelectedUnit): string => {
      if (isRetinueUnit(u)) return 'Retinue';
      if (u.isSupport && !u.isLeader) return 'Support';
      if (u.isLeader) return 'Leader';
      return 'Leader';
    };

    if (selectedUnit.attachedToBodyguardId) {
      const bg = allUnitsInRoster.find((u) => u.instanceId === selectedUnit.attachedToBodyguardId);
      if (bg && !destroyedUnitIds?.has(bg.instanceId)) {
        pushCompanion(bg, 'Bodyguard');
        if (bg.attachedLeaderId) {
          pushCompanion(allUnitsInRoster.find((u) => u.instanceId === bg.attachedLeaderId), 'Leader');
        }
        if (bg.attachedSupportId) {
          pushCompanion(allUnitsInRoster.find((u) => u.instanceId === bg.attachedSupportId), 'Support');
        }
        if (bg.attachedRetinueId) {
          pushCompanion(allUnitsInRoster.find((u) => u.instanceId === bg.attachedRetinueId), 'Retinue');
        }
        for (const u of allUnitsInRoster) {
          if (u.attachedToBodyguardId === bg.instanceId) {
            pushCompanion(u, resolveRoleLabel(u));
          }
        }
      }
    } else {
      if (selectedUnit.attachedLeaderId) {
        pushCompanion(allUnitsInRoster.find((u) => u.instanceId === selectedUnit.attachedLeaderId), 'Leader');
      }
      if (selectedUnit.attachedSupportId) {
        pushCompanion(allUnitsInRoster.find((u) => u.instanceId === selectedUnit.attachedSupportId), 'Support');
      }
      if (selectedUnit.attachedRetinueId) {
        pushCompanion(allUnitsInRoster.find((u) => u.instanceId === selectedUnit.attachedRetinueId), 'Retinue');
      }
      for (const u of allUnitsInRoster) {
        if (u.attachedToBodyguardId === selectedUnit.instanceId) {
          pushCompanion(u, resolveRoleLabel(u));
        }
      }
    }
  }

  const isAttachedToUnit = Boolean(
    selectedUnit &&
      (selectedUnit.attachedToBodyguardId ||
        selectedUnit.attachedLeaderId ||
        selectedUnit.attachedSupportId ||
        selectedUnit.attachedRetinueId ||
        attachedCompanionUnits.length > 0)
  );

  // Fallback extraction for direct enhancement if no explicit statModifiers exist
  if (activeEnhancement && (!activeEnhancement.statModifiers || activeEnhancement.statModifiers.length === 0)) {
    const enhAbilityDescs = (activeEnhancement.profiles || [])
      .filter((p) => p.type === 'ability' && p.description)
      .map((p) => ({ name: p.name, description: p.description! }));
    if (enhAbilityDescs.length === 0 && activeEnhancement.description) {
      enhAbilityDescs.push({ name: activeEnhancement.name, description: activeEnhancement.description });
    }
    for (const ab of enhAbilityDescs) {
      const extracted = extractStatModifiersFromAbility(ab);
      if (!extracted) continue;
      if (extracted.requiresLeading && !isAttachedToUnit) continue;
      for (const sm of extracted.mods) {
        activeStatModifiers.push({
          mod: sm,
          source: `Enhancement: ${activeEnhancement.name}`,
          sourceType: 'enhancement'
        });
      }
    }
  }

  // 2. Include unit-affecting enhancements from attached companion units
  const inheritedLeaderEnhancements: { enhancement: Enhancement; leaderName: string }[] = [];
  const inheritedEnhancementAbilityNames = new Set<string>();
  for (const { unit: comp, roleLabel } of attachedCompanionUnits) {
    const compEnh = comp.enhancement;
    if (!compEnh || !doesEnhancementAffectLedUnit(compEnh)) continue;

    if (roleLabel === 'Leader' || roleLabel === 'Support') {
      inheritedLeaderEnhancements.push({
        enhancement: compEnh,
        leaderName: comp.name
      });
    }

    const sourceLabel = `${roleLabel} (${comp.name}) • ${compEnh.name}`;

    if (compEnh.statModifiers && compEnh.statModifiers.length > 0) {
      for (const sm of compEnh.statModifiers) {
        if (doesStatModifierApplyToLedUnit(compEnh, sm)) {
          activeStatModifiers.push({
            mod: sm,
            source: sourceLabel,
            sourceType: 'enhancement'
          });
        }
      }
    } else {
      const enhAbilityDescs = (compEnh.profiles || [])
        .filter((p) => p.type === 'ability' && p.description)
        .map((p) => ({ name: p.name, description: p.description! }));
      if (enhAbilityDescs.length === 0 && compEnh.description) {
        enhAbilityDescs.push({ name: compEnh.name, description: compEnh.description });
      }
      for (const ab of enhAbilityDescs) {
        const extracted = extractStatModifiersFromAbility(ab);
        if (!extracted) continue;
        if (extracted.requiresLeading && roleLabel === 'Bodyguard') continue;
        for (const sm of extracted.mods) {
          activeStatModifiers.push({
            mod: sm,
            source: sourceLabel,
            sourceType: 'enhancement'
          });
        }
      }
    }

    const abilityProfiles = (compEnh.profiles || []).filter((p) => p.type === 'ability');
    if (abilityProfiles.length > 0) {
      for (const p of abilityProfiles) {
        selectedProfileSet.add(p.name);
        inheritedEnhancementAbilityNames.add(p.name.toLowerCase());
        selectedOptionProfiles.push({
          profile: p,
          source: sourceLabel,
          sourceType: 'enhancement'
        });
        abilitySourceMap[p.name] = {
          label: sourceLabel,
          type: 'enhancement'
        };
      }
    } else if (compEnh.description) {
      selectedProfileSet.add(compEnh.name);
      inheritedEnhancementAbilityNames.add(compEnh.name.toLowerCase());
      selectedOptionProfiles.push({
        profile: {
          name: compEnh.name,
          type: 'ability',
          description: compEnh.description
        },
        source: sourceLabel,
        sourceType: 'enhancement'
      });
      abilitySourceMap[compEnh.name] = {
        label: sourceLabel,
        type: 'enhancement'
      };
    }
  }

  const getEquippedWeaponDisplayName = (weaponName: string, weaponType?: 'ranged' | 'melee'): string => {
    if (/^\d+x\s/i.test(weaponName)) return weaponName;
    const typedKey = weaponType ? `${weaponType}:${weaponName}` : null;
    const sameWeaponName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    const isBaseWeaponName = (name: string) =>
      baseProfileSet.has(name) ||
      Boolean(unit.baseProfileNames && unit.baseProfileNames.some((p) => sameWeaponName(p, name)));

    const getEffectiveProfilesForOption = (groupId: string, opt: WargearOption) => {
      const profiles = [...(opt.profiles || [])];
      const optNames = [opt.name];
      for (const subGroup of wargearGroups) {
        if (
          subGroup.requiresOption?.groupId === groupId &&
          subGroup.requiresOption?.optionId === opt.id
        ) {
          const subSelIds = getGroupSelectedIds(subGroup.id, subGroup.defaultOptionIds);
          for (const subId of subSelIds) {
            const subOpt = subGroup.options.find((o) => o.id === subId);
            if (subOpt) {
              optNames.push(subOpt.name);
              if (subOpt.profiles) profiles.push(...subOpt.profiles);
            }
          }
        }
      }
      return { profiles, optNames };
    };

    const optSum = (typedKey && selectedOptionCountSum[typedKey] !== undefined)
      ? selectedOptionCountSum[typedKey]
      : (selectedOptionCountSum[weaponName] || 0);

    const isBaseWeapon = isBaseWeaponName(weaponName);

    let totalCount = 1;

    const isHeterogeneousCharacterUnit =
      (unit.isEpicHero || unit.isCharacter) &&
      Boolean(unit.extraStats && unit.extraStats.length > 0);

    if (currentModels <= 1 || isHeterogeneousCharacterUnit) {
      const baseCount = (typedKey && unit.baseWeaponCounts?.[typedKey] !== undefined)
        ? unit.baseWeaponCounts[typedKey]
        : (unit.baseWeaponCounts?.[weaponName] || 1);
      totalCount = optSum > 0 ? optSum : baseCount;
    } else {
      if (isBaseWeapon && ((typedKey && squadLoadoutWeaponKeys.has(typedKey)) || squadLoadoutWeaponKeys.has(weaponName))) {
        const mandatoryBaseCount = (typedKey && unit.baseWeaponCounts?.[typedKey] !== undefined)
          ? unit.baseWeaponCounts[typedKey]
          : (unit.baseWeaponCounts?.[weaponName] || 0);
        let exclusiveReplacements = 0;
        for (const group of wargearGroups) {
          if (getGroupRequiredCount(group) === 0) continue;
          if (!group.isExclusive && (group.id.endsWith('-squad-options') || group.perModel || group.requiresOption)) continue;
          const selIds = getGroupSelectedIds(group.id, group.defaultOptionIds);
          const defaultOpts = group.options.filter(o => (group.defaultOptionIds || []).includes(o.id));
          const defaultHadThisWeapon = defaultOpts.some(o =>
            o.profiles?.some(p => sameWeaponName(p.name, weaponName))
          );
          const currentlyHasThisWeapon = selIds.some(id => {
            const opt = group.options.find(o => o.id === id);
            return opt?.profiles?.some(p => sameWeaponName(p.name, weaponName));
          });
          if (defaultHadThisWeapon && !currentlyHasThisWeapon) {
            exclusiveReplacements += group.perModel ? perModelCount : 1;
          }
        }
        totalCount = Math.max(0, mandatoryBaseCount - exclusiveReplacements + optSum);
      } else if (isBaseWeapon) {
        let replacements = 0;
        const hasNonPistolBaseRanged =
          weaponType === 'ranged' &&
          unit.rangedWeapons.some(
            (rw) => isBaseWeaponName(rw.name) && !rw.name.toLowerCase().includes('pistol')
          );

        for (const group of wargearGroups) {
          if (getGroupRequiredCount(group) === 0) continue;
          const selIds = getGroupSelectedIds(group.id, group.defaultOptionIds);

          if (group.isExclusive) {
            const defaultOpts = group.options.filter(o => (group.defaultOptionIds || []).includes(o.id));
            const defaultHadThisWeapon = defaultOpts.some(o =>
              o.profiles?.some(p => sameWeaponName(p.name, weaponName))
            );
            const currentlyHasThisWeapon = selIds.some(id => {
              const opt = group.options.find(o => o.id === id);
              return opt?.profiles?.some(p => sameWeaponName(p.name, weaponName));
            });
            if (defaultHadThisWeapon && !currentlyHasThisWeapon) {
              replacements += group.perModel ? perModelCount : 1;
            }
          } else if (group.id.endsWith('-squad-options')) {
            for (const opt of group.options) {
              const c = selIds.filter(id => id === opt.id).length;
              if (c > 0) {
                const { profiles: effProfiles, optNames } = getEffectiveProfilesForOption(group.id, opt);
                const stillCarriesThisWeapon = effProfiles.some(p => sameWeaponName(p.name, weaponName));
                if (stillCarriesThisWeapon) continue;

                const equipsThisType = effProfiles.some(p => p.type === weaponType);
                if (!equipsThisType) continue;

                if (
                  weaponType === 'melee' &&
                  effProfiles.some(p => p.type === 'melee' && isBaseWeaponName(p.name))
                ) {
                  continue;
                }

                const isSidearmPistol =
                  weaponType === 'ranged' &&
                  weaponName.toLowerCase().includes('pistol') &&
                  hasNonPistolBaseRanged &&
                  !optNames.some(n => n.toLowerCase().includes('pistol')) &&
                  !effProfiles.some(p => p.name.toLowerCase().includes('pistol'));
                if (!isSidearmPistol) {
                  replacements += c;
                }
              }
            }
          } else if (!group.perModel && !group.requiresOption) {
            const defaultOpts = group.options.filter(o => (group.defaultOptionIds || []).includes(o.id));
            const defaultHadThisWeapon = defaultOpts.some(o =>
              o.profiles?.some(p => sameWeaponName(p.name, weaponName))
            );
            const currentlyHasThisWeapon = selIds.some(id => {
              const opt = group.options.find(o => o.id === id);
              return opt?.profiles?.some(p => sameWeaponName(p.name, weaponName));
            });
            if (defaultHadThisWeapon && !currentlyHasThisWeapon) {
              replacements += 1;
            }
          }
        }
        totalCount = Math.max(1, currentModels - replacements);
      } else {
        totalCount = Math.max(1, optSum);
      }
    }

    return totalCount > 1 ? `${totalCount}x ${weaponName}` : weaponName;
  };

  const isProfileEquipped = (name: string): boolean => {
    if (wargearGroups.length === 0) return true;
    return selectedProfileSet.has(name) || baseProfileSet.has(name) || !unselectedProfileSet.has(name);
  };

  const equippedRangedRaw: WeaponProfile[] = [
    ...unit.rangedWeapons.filter((w) => isProfileEquipped(w.name))
  ];
  const equippedMeleeRaw: WeaponProfile[] = [
    ...unit.meleeWeapons.filter((w) => isProfileEquipped(w.name))
  ];
  const equippedAbilitiesRaw: Ability[] = [
    ...unit.abilities.filter((a) => isProfileEquipped(a.name))
  ];

  const overriddenRangedNames = new Set<string>();
  const overriddenMeleeNames = new Set<string>();

  for (const { profile: p } of selectedOptionProfiles) {
    if (p.type === 'ranged') {
      const existingIdx = equippedRangedRaw.findIndex((w) => w.name === p.name);
      const profileData: WeaponProfile = {
        name: p.name,
        range: p.range || '24"',
        A: p.A || '1',
        BS: p.BS || '3+',
        S: p.S || '4',
        AP: p.AP || '0',
        D: p.D || '1',
        keywords: p.keywords || ''
      };
      if (existingIdx === -1) {
        equippedRangedRaw.push(profileData);
      } else if (!baseProfileSet.has(p.name) && !overriddenRangedNames.has(p.name)) {
        equippedRangedRaw[existingIdx] = profileData;
        overriddenRangedNames.add(p.name);
      }
    } else if (p.type === 'melee') {
      const existingIdx = equippedMeleeRaw.findIndex((w) => w.name === p.name);
      const profileData: WeaponProfile = {
        name: p.name,
        range: 'Melee',
        A: p.A || '1',
        WS: p.WS || '3+',
        S: p.S || '4',
        AP: p.AP || '0',
        D: p.D || '1',
        keywords: p.keywords || ''
      };
      if (existingIdx === -1) {
        equippedMeleeRaw.push(profileData);
      } else if (!baseProfileSet.has(p.name) && !overriddenMeleeNames.has(p.name)) {
        equippedMeleeRaw[existingIdx] = profileData;
        overriddenMeleeNames.add(p.name);
      }
    } else if (p.type === 'ability' && p.description && !equippedAbilitiesRaw.some((a) => a.name === p.name)) {
      equippedAbilitiesRaw.push({
        name: p.name,
        description: p.description
      });
    }
  }

  // 3. Apply unconditional unit-affecting abilities from this unit's own equipped abilities
  for (const ab of equippedAbilitiesRaw) {
    const srcInfo = abilitySourceMap[ab.name];
    if (srcInfo?.type === 'enhancement') continue;
    if (inheritedEnhancementAbilityNames.has(ab.name.toLowerCase())) continue;
    if (wargearAbilitiesWithExplicitMods.has(ab.name.toLowerCase())) continue;

    const extracted = extractStatModifiersFromAbility(ab);
    if (!extracted) continue;
    if (extracted.requiresLeading && !isAttachedToUnit) continue;

    for (const sm of extracted.mods) {
      activeStatModifiers.push({
        mod: sm,
        source: `Ability: ${ab.name}`,
        sourceType: 'ability'
      });
    }
  }

  // 4. Inherit unconditional unit-affecting abilities from attached companion units
  //    (e.g., Lieutenant in Phobos Armour's Tactical Precision, Sanguinary Priest's Blood Chalice, etc.)
  const inheritedUnitAbilities: { ability: Ability; ownerName: string; roleLabel: string }[] = [];
  for (const { unit: comp, roleLabel } of attachedCompanionUnits) {
    const compAbilities = getUnitDirectEquippedAbilities(comp.datasheet, comp);
    for (const ab of compAbilities) {
      const extracted = extractStatModifiersFromAbility(ab);
      if (!extracted) continue;
      if (extracted.requiresLeading && roleLabel === 'Bodyguard') continue;

      const sourceLabel = `${roleLabel} (${comp.name}) • ${ab.name}`;
      for (const sm of extracted.mods) {
        activeStatModifiers.push({
          mod: sm,
          source: sourceLabel,
          sourceType: 'ability'
        });
      }

      inheritedUnitAbilities.push({
        ability: ab,
        ownerName: comp.name,
        roleLabel
      });

      if (!equippedAbilitiesRaw.some((existing) => existing.name.toLowerCase() === ab.name.toLowerCase())) {
        equippedAbilitiesRaw.push(ab);
        abilitySourceMap[ab.name] = {
          label: sourceLabel,
          type: 'ability'
        };
      }
    }
  }

  const buildProfileStats = (base: typeof unit.stats, mods: SourcedStatModifier[]) => ({
    M: computeModifiedStat(base.M, 'M', mods, 'unit'),
    T: computeModifiedStat(base.T, 'T', mods, 'unit'),
    Sv: computeModifiedStat(base.Sv, 'Sv', mods, 'unit'),
    W: computeModifiedStat(base.W, 'W', mods, 'unit'),
    Ld: computeModifiedStat(base.Ld, 'Ld', mods, 'unit'),
    OC: computeModifiedStat(base.OC, 'OC', mods, 'unit'),
    InSv: computeModifiedStat(base.InSv, 'InSv', mods, 'unit')
  });

  const statSignature = (sp: Pick<ComputedStatProfile, 'M' | 'T' | 'Sv' | 'W' | 'Ld' | 'OC' | 'InSv' | 'Base'>) =>
    [sp.M.value, sp.T.value, sp.Sv.value, sp.W.value, sp.Ld.value, sp.OC.value, sp.InSv.value, sp.Base || ''].join('|');

  const primaryKey = (unit.stats.name || unit.name).toLowerCase();
  const primaryMods = [
    ...activeStatModifiers,
    ...(modelPrefixModifiersMap[primaryKey] || [])
  ];
  const primaryStats = buildProfileStats(unit.stats, primaryMods);
  const { M: modM, T: modT, Sv: modSv, W: modW, Ld: modLd, OC: modOC, InSv: modInSv } = primaryStats;
  const primarySignature = statSignature({ ...primaryStats, Base: unit.stats.Base });

  const extraStatsList = unit.extraStats || [];
  const isPrimarySingleLeader =
    currentModels > 1 &&
    extraStatsList.length > 0 &&
    !modelGroupPrefixes.get(primaryKey)?.perModel &&
    modelGroupPrefixes.has(primaryKey) &&
    extraStatsList.some((es) => {
      const esKey = (es.name || '').toLowerCase();
      return esKey === unit.name.toLowerCase() || Boolean(modelGroupPrefixes.get(esKey)?.perModel);
    });

  const handledKeys = new Set<string>([primaryKey]);
  const squadOptionProfiles: ComputedStatProfile[] = [];
  for (const batch of squadOptionStatBatches) {
    const batchStats = buildProfileStats(unit.stats, [...activeStatModifiers, ...batch.mods]);
    if (statSignature({ ...batchStats, Base: unit.stats.Base }) !== primarySignature) {
      squadOptionProfiles.push({
        name: batch.name,
        count: batch.count,
        Base: unit.stats.Base,
        ...batchStats
      });
    }
  }

  const extraStatProfiles: ComputedStatProfile[] = extraStatsList.map((es) => {
    const esKey = (es.name || unit.name).toLowerCase();
    handledKeys.add(esKey);
    const esMods = [
      ...activeStatModifiers,
      ...(modelPrefixModifiersMap[esKey] || [])
    ];
    return {
      name: es.name || unit.name,
      count: 1,
      Base: es.Base,
      ...buildProfileStats(es, esMods)
    };
  });

  const subModelProfiles: ComputedStatProfile[] = [];
  for (const [prefixKey, info] of modelGroupPrefixes.entries()) {
    if (handledKeys.has(prefixKey)) continue;
    handledKeys.add(prefixKey);
    const subMods = [
      ...activeStatModifiers,
      ...(modelPrefixModifiersMap[prefixKey] || [])
    ];
    const subStats = buildProfileStats(unit.stats, subMods);
    if (statSignature({ ...subStats, Base: unit.stats.Base }) !== primarySignature) {
      subModelProfiles.push({
        name: info.displayName,
        count: 1,
        Base: unit.stats.Base,
        ...subStats
      });
    }
  }

  const squadOptionAssignedCount = squadOptionProfiles.reduce((acc, p) => acc + (p.count || 1), 0);
  const nonExtraOtherCount = subModelProfiles.length + squadOptionAssignedCount;

  if (isPrimarySingleLeader && extraStatProfiles.length > 0) {
    const bulkIdx = extraStatProfiles.findIndex((ep) => {
      const k = ep.name.toLowerCase();
      return k === unit.name.toLowerCase() || Boolean(modelGroupPrefixes.get(k)?.perModel);
    });
    const targetIdx = bulkIdx >= 0 ? bulkIdx : 0;
    const bulkCount = Math.max(1, currentModels - 1 - nonExtraOtherCount - (extraStatProfiles.length - 1));
    extraStatProfiles[targetIdx] = { ...extraStatProfiles[targetIdx], count: bulkCount };
  }

  const primaryCount = isPrimarySingleLeader
    ? 1
    : currentModels - nonExtraOtherCount - extraStatProfiles.length;

  const hasOtherProfiles = subModelProfiles.length > 0 || squadOptionProfiles.length > 0 || extraStatProfiles.length > 0;
  const rawStatProfiles: ComputedStatProfile[] = [
    ...(primaryCount > 0 || !hasOtherProfiles
      ? [{
          name: unit.stats.name || unit.name,
          count: Math.max(1, primaryCount),
          Base: unit.stats.Base,
          ...primaryStats
        }]
      : []),
    ...squadOptionProfiles,
    ...subModelProfiles,
    ...extraStatProfiles
  ];

  // Group any profiles with identical modified stats into a single combined profile row
  const statProfiles: ComputedStatProfile[] = [];
  const profileBySig = new Map<string, ComputedStatProfile>();
  for (const sp of rawStatProfiles) {
    const sig = statSignature(sp);
    const existing = profileBySig.get(sig);
    if (existing) {
      if (existing.count !== undefined && sp.count !== undefined) {
        existing.count += sp.count;
      }
      const existingNames = existing.name.split(' / ');
      if (!existingNames.includes(sp.name)) {
        existing.name = `${existing.name} / ${sp.name}`;
      }
    } else {
      const copy = { ...sp };
      profileBySig.set(sig, copy);
      statProfiles.push(copy);
    }
  }

  const dedupeAddedKeywords = (items: { kw: string; source: string }[]) => {
    const seen = new Map<string, { kw: string; sources: string[] }>();
    for (const item of items) {
      const key = item.kw.toLowerCase();
      const existing = seen.get(key);
      if (existing) {
        if (!existing.sources.includes(item.source)) existing.sources.push(item.source);
      } else {
        seen.set(key, { kw: item.kw, sources: [item.source] });
      }
    }
    return Array.from(seen.values()).map((e) => ({ kw: e.kw, source: e.sources.join(', ') }));
  };

  const computedRangedWeapons: ComputedWeaponProfile[] = equippedRangedRaw.map((w) => ({
    name: w.name,
    displayName: getEquippedWeaponDisplayName(w.name, 'ranged'),
    range: computeModifiedStat(w.range, 'range', activeStatModifiers, 'ranged', w.keywords, w.name),
    A: computeModifiedStat(w.A, 'A', activeStatModifiers, 'ranged', w.keywords, w.name),
    skill: computeModifiedStat(w.BS || '3+', 'BS', activeStatModifiers, 'ranged', w.keywords, w.name),
    S: computeModifiedStat(w.S, 'S', activeStatModifiers, 'ranged', w.keywords, w.name),
    AP: computeModifiedStat(w.AP, 'AP', activeStatModifiers, 'ranged', w.keywords, w.name),
    D: computeModifiedStat(w.D, 'D', activeStatModifiers, 'ranged', w.keywords, w.name),
    baseKeywords: w.keywords,
    addedKeywords: dedupeAddedKeywords(
      activeStatModifiers
        .filter(
          (m) =>
            m.mod.target === 'ranged' &&
            m.mod.stat === 'keywords' &&
            m.mod.type === 'append' &&
            doesWeaponMatchModifier(m.mod, w.keywords, w.name)
        )
        .map((m) => ({ kw: String(m.mod.value), source: m.source }))
    ),
    weaponSource: weaponSourceMap[w.name]
  }));

  const computedMeleeWeapons: ComputedWeaponProfile[] = equippedMeleeRaw.map((w) => ({
    name: w.name,
    displayName: getEquippedWeaponDisplayName(w.name, 'melee'),
    range: { value: 'Melee', baseValue: 'Melee', isModified: false, sources: [] },
    A: computeModifiedStat(w.A, 'A', activeStatModifiers, 'melee', w.keywords, w.name),
    skill: computeModifiedStat(w.WS || '3+', 'WS', activeStatModifiers, 'melee', w.keywords, w.name),
    S: computeModifiedStat(w.S, 'S', activeStatModifiers, 'melee', w.keywords, w.name),
    AP: computeModifiedStat(w.AP, 'AP', activeStatModifiers, 'melee', w.keywords, w.name),
    D: computeModifiedStat(w.D, 'D', activeStatModifiers, 'melee', w.keywords, w.name),
    baseKeywords: w.keywords,
    addedKeywords: dedupeAddedKeywords(
      activeStatModifiers
        .filter(
          (m) =>
            m.mod.target === 'melee' &&
            m.mod.stat === 'keywords' &&
            m.mod.type === 'append' &&
            doesWeaponMatchModifier(m.mod, w.keywords, w.name)
        )
        .map((m) => ({ kw: String(m.mod.value), source: m.source }))
    ),
    weaponSource: weaponSourceMap[w.name]
  }));

  const ARMY_RULE_NAMES = new Set([
    'for the greater good',
    'combat doctrines',
    'oath of moment',
    'reanimation protocols',
    'waaagh!',
    'synapse',
    'shadow in the warp',
    'dark pacts',
    'acts of faith',
    'blessings of khorne',
    "nurgle's gift",
    'cult ambush',
    'power from pain',
    'strands of fate',
    'battle focus',
    "martial ka'tah",
    'cabal of sorcerers',
    'voice of command',
    'prioritised efficiency',
    'harbingers of dread',
    'super-heavy walker',
    'code chivalric',
    'thrill seekers',
    'gate of infinity',
    'teleport assault',
    'doctrina imperatives',
    'assigned agents'
  ]);

  equippedAbilitiesRaw.sort((a, b) => {
    const aIsArmy = ARMY_RULE_NAMES.has(a.name.toLowerCase()) && !abilitySourceMap[a.name];
    const bIsArmy = ARMY_RULE_NAMES.has(b.name.toLowerCase()) && !abilitySourceMap[b.name];
    if (aIsArmy === bIsArmy) return 0;
    return aIsArmy ? 1 : -1;
  });

  const computedAbilities: ComputedAbility[] = equippedAbilitiesRaw.map((ab) => ({
    ...ab,
    sourceInfo: abilitySourceMap[ab.name]
  }));

  return {
    getGroupSelectedIds,
    getEquippedWeaponDisplayName,
    activeStatModifiers,
    inheritedLeaderEnhancements,
    inheritedUnitAbilities,
    abilitySourceMap,
    weaponSourceMap,
    equippedRangedWeapons: equippedRangedRaw,
    equippedMeleeWeapons: equippedMeleeRaw,
    equippedAbilities: equippedAbilitiesRaw,
    computedRangedWeapons,
    computedMeleeWeapons,
    computedAbilities,
    statProfiles,
    modM,
    modT,
    modSv,
    modW,
    modLd,
    modOC,
    modInSv
  };
}
