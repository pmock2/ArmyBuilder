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
  /\btwin-linked\b/gi
];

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

const KNOWN_SCOPED_WEAPON_KEYWORDS: Record<string, { label: string; targets: ('ranged' | 'melee')[] }> = {
  melta: { label: 'Melta', targets: ['ranged'] },
  torrent: { label: 'Torrent', targets: ['ranged'] },
  'rapid fire': { label: 'Rapid Fire', targets: ['ranged'] },
  blast: { label: 'Blast', targets: ['ranged'] },
  heavy: { label: 'Heavy', targets: ['ranged'] },
  pistol: { label: 'Pistol', targets: ['ranged'] },
  'indirect fire': { label: 'Indirect Fire', targets: ['ranged'] },
  psychic: { label: 'Psychic', targets: ['ranged', 'melee'] },
  hazardous: { label: 'Hazardous', targets: ['ranged', 'melee'] }
};

const NON_WEAPON_ABILITY_BRACKET_BLACKLIST = new Set([
  'deep strike',
  'fights first',
  'infiltrators',
  'stealth',
  'lone operative',
  'feel no pain',
  'deadly demise',
  'scouts',
  'leader',
  'support'
]);

function resolveUnitWeaponTargets(
  scopeRaw: string
): { targets: ('ranged' | 'melee')[]; requiredWeaponKeyword?: string } | null {
  const scope = scopeRaw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!scope) return { targets: ['ranged', 'melee'] };
  if (scope === 'ranged') return { targets: ['ranged'] };
  if (scope === 'melee') return { targets: ['melee'] };
  const known = KNOWN_SCOPED_WEAPON_KEYWORDS[scope];
  if (known) {
    return { targets: known.targets, requiredWeaponKeyword: known.label };
  }
  return null;
}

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
  "nurgle's gift (aura)",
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
  'assigned agents',
  'the shadow of chaos'
]);

const CONDITIONAL_CLAUSE_RE =
  /\b(?:if\b|when\b|while\b|once\s+per|in\s+your\b|in\s+the\b|in\s+(?:a|any|that|this)\s+turn\b|in\s+(?:a|any)\s+phase\b|was\s+set\s+up\b|set\s+up\s+on\b|at\s+the\s+start|at\s+the\s+end|until\s+the\s+end|until\s+the\s+start|select\s+(?:up\s+to\s+)?(?:one|two|three)\b|choose\s+(?:up\s+to\s+)?(?:one|two|three)\b|listed\s+below\b|shown\s+below\b|one\s+of\s+the\s+following\b|active\s+for\b|you\s+can\b|unless\b|that\s+target|targeting\b|that\s+targets\b|remained\s+stationary|remains\s+stationary|within\s+\d|within\s+range|against\b|excluding\b|made\s+a\s+charge|charge\s+move|normal\s+move|advance\s+move|fall-?back\s+move|empowered|battle-?shocked|below\s+half|below\s+starting|advances\b|advanced\b|charged\b|fell\s+back\b|disembarks\b|is\s+destroyed\b|selected\s+to\b|for\s+each\s+other\b|for\s+every\s+\d|bodyguard\s+models|servitor\s+models|wraith\s+construct|daemonhost\s+models|other\s+character\s+models|instead\b)\b/i;

const SECTION_SELECTION_INTRO_RE =
  /\b(?:listed\s+below|shown\s+below|abilities\s+below|imperatives\s+below|doctrines?\s+below|select\s+(?:up\s+to\s+)?(?:one|two|three|a)\b|choose\s+(?:up\s+to\s+)?(?:one|two|three|a)\b|one\s+of\s+the\s+following)\b/i;

const UNIT_REF_RE =
  /\b(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit\b/i;

const UNIT_MENTION_RE =
  /\b(?:this\s+unit|that\s+unit|the\s+bearer's\s+unit|this\s+model's\s+unit|that\s+model's\s+unit|models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit)\b/i;

const UNCONDITIONAL_EACH_TIME_ATTACK_RE =
  /^each\s+time\s+a\s+model\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit\s+makes\s+(?:an|a\s+(?:ranged|melee))\s+attack,\s+that\s+attack\s+has\b/i;

function isClauseConditional(clause: string): boolean {
  if (CONDITIONAL_CLAUSE_RE.test(clause)) return true;
  if (/\beach\s+time\b/i.test(clause) && !UNCONDITIONAL_EACH_TIME_ATTACK_RE.test(clause)) {
    return true;
  }
  return false;
}

/**
 * Extracts unconditional unit-wide StatModifiers from a datasheet or wargear ability
 * (such as Tactical Precision granting [LETHAL HITS: non-MONSTER/VEHICLE] to the unit's attacks).
 */
export function extractStatModifiersFromAbility(
  ability?: Ability | null
): ExtractedAbilityModifiers | null {
  if (!ability?.description) return null;
  if (ARMY_RULE_NAMES.has((ability.name || '').trim().toLowerCase())) return null;

  const raw = ability.description
    .replace(/<\/?[^>]+>/g, '')
    .replace(/[\*\^]/g, '')
    .replace(/[\u2011\u2013\u2014]/g, '-')
    .replace(/[’‘]/g, "'");

  const leadingRawMatch = raw.trim().match(
    /^while\s+(?:(?:this\s+(?:model|unit)|the\s+bearer)\s+is\s+)?leading\s+a(?:\s+bodyguard)?\s+unit[:,]?\s*([\s\S]+)$/i
  );
  const requiresLeading = Boolean(leadingRawMatch);
  const bodyRaw = (leadingRawMatch ? leadingRawMatch[1] : raw).trim();

  // Split into bullet/line clauses while preserving any header ending with ':'
  const rawLines = bodyRaw
    .split(/[\n\r▪■•]+/)
    .map((l) => l.replace(/^\s*[-–—]\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const clauses: string[] = [];
  let activeHeader: string | null = null;
  let activeHeaderConditional = false;
  let activeSectionConditional = false;

  for (const line of rawLines) {
    if (activeSectionConditional) {
      continue;
    }

    if (line.endsWith(':')) {
      activeHeader = line.slice(0, -1).trim();
      activeHeaderConditional = isClauseConditional(activeHeader);
      continue;
    }

    if (isClauseConditional(line) && SECTION_SELECTION_INTRO_RE.test(line)) {
      activeSectionConditional = true;
      continue;
    }

    if (/^or\s*:/i.test(line)) {
      continue;
    }

    // Break line into sentences, and split trailing "and you can ..." / "and each time ..." clauses
    const sentences = line
      .split(/(?<=[.!])\s+/)
      .flatMap((s) =>
        s.split(
          /\s+and\s+(?=you\s+can\b|each\s+time\b|add\s+\d+\s+to\s+the\s+(?:hit|wound)\s+roll\b|it\s+does\s+not\b)/i
        )
      )
      .map((s) => s.trim())
      .filter(Boolean);

    const isSubBullet = rawLines.length > 1 && activeHeader !== null;
    if (isSubBullet && activeHeaderConditional) {
      continue;
    }

    for (const s of sentences) {
      if (activeHeader && !UNIT_MENTION_RE.test(s) && !isClauseConditional(s)) {
        clauses.push(`${activeHeader} ${s}`.trim());
      } else {
        clauses.push(s);
      }
    }

    if (!rawLines.some((rl) => rl.endsWith(':'))) {
      activeHeader = null;
      activeHeaderConditional = false;
    }
  }

  const mods: StatModifier[] = [];
  const pushMod = (mod: StatModifier) => {
    const duplicate = mods.some(
      (m) =>
        m.target === mod.target &&
        m.stat === mod.stat &&
        m.type === mod.type &&
        String(m.value).toLowerCase() === String(mod.value).toLowerCase() &&
        (m.requiredWeaponKeyword || '') === (mod.requiredWeaponKeyword || '')
    );
    if (!duplicate) {
      mods.push(mod);
    }
  };

  for (const clause of clauses) {
    if (isClauseConditional(clause)) continue;
    if (!UNIT_MENTION_RE.test(clause)) continue;

    // 1. Weapon keyword grants
    const attacksMatch = clause.match(
      /\b(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit's\s+(ranged\s+|melee\s+)?attacks\s+have(?:\s+the)?\s+(.+)$/i
    );
    const weaponsMatch = clause.match(
      /\b(ranged\s+|melee\s+)?weapons\s+equipped\s+by\s+(?:models\s+(?:in\s+)?)?(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit\s+have\s+(?:the\s+)?(.+)$/i
    );
    const modelsHaveKwMatch = clause.match(
      /\bmodels\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit\s+have\s+(?:the\s+)?(\[.+\].*)$/i
    );
    const eachTimeAttackMatch = clause.match(
      /\beach\s+time\s+a\s+model\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit\s+makes\s+(?:an|a\s+(ranged|melee))\s+attack,\s+that\s+attack\s+has\s+(?:the\s+)?(.+)$/i
    );

    const kwMatches = [attacksMatch, weaponsMatch, modelsHaveKwMatch, eachTimeAttackMatch].filter(
      (m): m is RegExpMatchArray => Boolean(m)
    );

    for (const kwScopeMatch of kwMatches) {
      const hasExplicitScopeGroup = kwScopeMatch !== modelsHaveKwMatch;
      const scopeWord = hasExplicitScopeGroup
        ? (kwScopeMatch[1] || '').trim().toLowerCase()
        : '';
      const targets: ('ranged' | 'melee')[] =
        scopeWord === 'ranged'
          ? ['ranged']
          : scopeWord === 'melee'
          ? ['melee']
          : ['ranged', 'melee'];
      const tail = hasExplicitScopeGroup ? kwScopeMatch[2] : kwScopeMatch[1];

      const bracketMatches = Array.from(tail.matchAll(/\[([^\]]+)\]/g));
      const keywordsToAdd: string[] = [];

      if (bracketMatches.length > 0) {
        for (const bm of bracketMatches) {
          const formatted = formatWeaponKeywordLabel(bm[1]);
          if (
            formatted &&
            !NON_WEAPON_ABILITY_BRACKET_BLACKLIST.has(formatted.toLowerCase()) &&
            !keywordsToAdd.some((k) => k.toLowerCase() === formatted.toLowerCase())
          ) {
            keywordsToAdd.push(formatted);
          }
        }
      } else {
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
          pushMod({
            target: t,
            stat: 'keywords',
            type: 'append',
            value: kw
          });
        }
      }
    }

    // 2. Unconditional Unit Characteristic increments (M, T, W, OC, Ld)
    const shortPlusStatMatches = Array.from(
      clause.matchAll(/\b(?:this|that|the\s+bearer's|this\s+model's)\s+unit\s+has\s+\+(\d+)"?\s*(M|T|W|OC)\b/gi)
    );
    for (const m of shortPlusStatMatches) {
      const val = Number(m[1]);
      const stat = m[2].toUpperCase() as 'M' | 'T' | 'W' | 'OC';
      if (val > 0) {
        pushMod({ target: 'unit', stat, type: 'increment', value: val });
      }
    }

    const addToUnitCharRe =
      /(?:add\s+(\d+)"?\s+to|improve)\s+the\s+((?:(?:move|toughness|wounds|leadership|objective\s+control)\b(?:\s*(?:,|and)\s*)?)+)\s+characteristics?\s+of\s+models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit(?:\s+by\s+(\d+)"?)?/gi;
    for (const m of Array.from(clause.matchAll(addToUnitCharRe))) {
      const val = Number(m[1] || m[3]);
      if (!(val > 0)) continue;
      const statsText = m[2].toLowerCase();
      if (/\bmove\b/.test(statsText)) pushMod({ target: 'unit', stat: 'M', type: 'increment', value: val });
      if (/\btoughness\b/.test(statsText)) pushMod({ target: 'unit', stat: 'T', type: 'increment', value: val });
      if (/\bwounds\b/.test(statsText)) pushMod({ target: 'unit', stat: 'W', type: 'increment', value: val });
      if (/\bobjective\s+control\b/.test(statsText)) pushMod({ target: 'unit', stat: 'OC', type: 'increment', value: val });
      if (/\bleadership\b/.test(statsText)) pushMod({ target: 'unit', stat: 'Ld', type: 'decrement', value: val });
    }

    // 3. Unconditional Unit Move set (e.g. "models in that unit have a Move characteristic of 12"" / "change the Move characteristic of models in that unit to 14"")
    const moveSetMatch = clause.match(
      /(?:(?:(?:this|that)\s+unit|models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit)\s+(?:has|have)\s+a\s+Move\s+characteristic\s+of\s+(\d+)"?|change\s+the\s+Move\s+characteristic\s+of\s+models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit\s+to\s+(\d+)"?)/i
    );
    if (moveSetMatch) {
      const moveVal = moveSetMatch[1] || moveSetMatch[2];
      pushMod({
        target: 'unit',
        stat: 'M',
        type: 'set',
        value: `${moveVal}"`
      });
    }

    // 4. Unconditional Save characteristic set (e.g. "models in that unit have a Save characteristic of 2+")
    const svSetMatch = clause.match(
      /\b(?:this\s+unit|that\s+unit|models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit)\s+(?:has|have)\s+(?:a\s+)?(?:Save\s+characteristic\s+of\s+(\d\+)|(\d\+)\s+(?:Save|Sv)\b)/i
    );
    if (svSetMatch) {
      pushMod({
        target: 'unit',
        stat: 'Sv',
        type: 'set',
        value: svSetMatch[1] || svSetMatch[2]
      });
    }

    // 5. Unconditional Invulnerable save set
    const inSvMatch = clause.match(
      /\b(?:this\s+unit|that\s+unit|models\s+in\s+(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit)\s+(?:has|have)\s+(?:.*?\band\s+)?a\s+(\d\+)\s+(?:invulnerable\s+save|InvSv)\b/i
    );
    if (inSvMatch) {
      pushMod({
        target: 'unit',
        stat: 'InSv',
        type: 'set',
        value: inSvMatch[1]
      });
    }

    // 6. Unconditional Weapon Characteristic modifications (Range, Attacks, Strength, AP, Damage, BS, WS)
    const weaponStatRe =
      /(?:add\s+(\d+)"?\s+to|improve)\s+the\s+((?:(?:range|attacks|strength|armour\s+penetration|AP|damage|ballistic\s+skill|BS|weapon\s+skill|WS)\b(?:\s*(?:,|and)\s*)?)+)\s+characteristics?\s+of\s+([a-z\s-]*?)weapons\s+equipped\s+by\s+(?:models\s+(?:in\s+)?)?(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit(?:\s+by\s+(\d+)"?)?/gi;
    for (const m of Array.from(clause.matchAll(weaponStatRe))) {
      const val = Number(m[1] || m[4]);
      if (!(val > 0)) continue;
      const resolvedScope = resolveUnitWeaponTargets(m[3] || '');
      if (!resolvedScope) continue;

      const statsText = m[2].toLowerCase();
      const statsToPush: { stat: StatModifier['stat']; type: 'increment' | 'decrement' }[] = [];
      if (/\brange\b/.test(statsText)) statsToPush.push({ stat: 'range', type: 'increment' });
      if (/\battacks\b/.test(statsText)) statsToPush.push({ stat: 'A', type: 'increment' });
      if (/\bstrength\b/.test(statsText)) statsToPush.push({ stat: 'S', type: 'increment' });
      if (/\b(?:armour\s+penetration|ap)\b/.test(statsText)) statsToPush.push({ stat: 'AP', type: 'decrement' });
      if (/\bdamage\b/.test(statsText)) statsToPush.push({ stat: 'D', type: 'increment' });
      if (/\b(?:ballistic\s+skill|bs)\b/.test(statsText)) statsToPush.push({ stat: 'BS', type: 'decrement' });
      if (/\b(?:weapon\s+skill|ws)\b/.test(statsText)) statsToPush.push({ stat: 'WS', type: 'decrement' });

      for (const st of statsToPush) {
        for (const t of resolvedScope.targets) {
          if (st.stat === 'range' && t !== 'ranged') continue;
          if (st.stat === 'BS' && t !== 'ranged') continue;
          if (st.stat === 'WS' && t !== 'melee') continue;
          pushMod({
            target: t,
            stat: st.stat,
            type: st.type,
            value: val,
            ...(resolvedScope.requiredWeaponKeyword
              ? { requiredWeaponKeyword: resolvedScope.requiredWeaponKeyword }
              : {})
          });
        }
      }
    }

    const shortWeaponPlusMatch = clause.match(
      /\b(?:this|that|the\s+bearer's|this\s+model's|that\s+model's)\s+unit's\s+(ranged\s+|melee\s+)?(?:attacks|weapons)\s+have\s+\+(\d+)"?\s*(A|S|AP|D|R)\b/i
    );
    if (shortWeaponPlusMatch) {
      const scopeWord = (shortWeaponPlusMatch[1] || '').trim().toLowerCase();
      const val = Number(shortWeaponPlusMatch[2]);
      const statCode = shortWeaponPlusMatch[3].toUpperCase();
      if (val > 0) {
        const targets: ('ranged' | 'melee')[] =
          scopeWord === 'ranged'
            ? ['ranged']
            : scopeWord === 'melee'
            ? ['melee']
            : ['ranged', 'melee'];
        const mapped: { stat: StatModifier['stat']; type: 'increment' | 'decrement' } | null =
          statCode === 'A'
            ? { stat: 'A', type: 'increment' }
            : statCode === 'S'
            ? { stat: 'S', type: 'increment' }
            : statCode === 'AP'
            ? { stat: 'AP', type: 'decrement' }
            : statCode === 'D'
            ? { stat: 'D', type: 'increment' }
            : statCode === 'R'
            ? { stat: 'range', type: 'increment' }
            : null;
        if (mapped) {
          for (const t of targets) {
            if (mapped.stat === 'range' && t !== 'ranged') continue;
            pushMod({
              target: t,
              stat: mapped.stat,
              type: mapped.type,
              value: val
            });
          }
        }
      }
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
    if (sm.stat === 'M') {
      if (
        /(?:bearer['’]?s\s+move\s+characteristic|(?:the\s+bearer|this\s+model)\s+has\s+\+\d+"?\s*M\b)/i.test(desc) &&
        !/move\s+characteristic\s+of\s+models\s+in|this\s+unit\s+has\s+\+\d+"?\s*M\b/i.test(desc)
      ) {
        return false;
      }
    }
    if (sm.stat === 'T') {
      if (
        /(?:bearer['’]?s\s+toughness\s+characteristic|(?:the\s+bearer|this\s+model)\s+has\s+\+\d+\s*T\b)/i.test(desc) &&
        !/toughness\s+characteristic\s+of\s+models\s+in|this\s+unit\s+has\s+\+\d+\s*T\b/i.test(desc)
      ) {
        return false;
      }
    }
    if (sm.stat === 'OC') {
      if (
        /(?:bearer['’]?s\s+objective\s+control\s+characteristic|(?:the\s+bearer|this\s+model)\s+has\s+\+\d+\s*OC\b)/i.test(desc) &&
        !/objective\s+control\s+characteristic\s+of\s+models\s+in|this\s+unit\s+has\s+\+\d+\s*OC\b/i.test(desc)
      ) {
        return false;
      }
    }
    if (sm.stat === 'Sv' || sm.stat === 'InSv') {
      if (
        /(?:the\s+bearer|this\s+model)\s+has\s+(?:a\s+\d\+\s+(?:invulnerable\s+)?save|\d\+\s+(?:Sv|InSv|InvSv)|a\s+Save\s+characteristic\s+of\s+\d\+)/i.test(
          desc
        ) &&
        !/(?:models\s+in\s+(?:that|this|the\s+bearer['’]?s)\s+unit|this\s+unit)\s+(?:has|have)\s+(?:a\s+\d\+|a\s+Save\s+characteristic\s+of\s+\d\+)/i.test(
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
      /weapons\s+equipped\s+by\s+(?:the\s+)?(?:models\s+(?:in\s+)?)?(?:that|this|the\s+bearer['’]?s)\s+unit|this\s+unit['’]?s\s+(?:ranged\s+|melee\s+)?(?:weapons|attacks)|models\s+in\s+(?:that|this|the\s+bearer['’]?s)\s+unit\s+have\s+the\s+\[/i.test(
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
  const numMatch = trimmed.match(/^(-?\d+)("|\+)?$/);
  if (numMatch) {
    const nextNum = Number(numMatch[1]) + delta;
    const suffix = numMatch[2] || '';
    return `${nextNum}${suffix}`;
  }

  return rawVal;
}

export function computeModifiedStat(
  baseVal: string,
  statName: StatModifier['stat'],
  activeMods: SourcedStatModifier[],
  target: StatModifier['target'],
  weaponKeywords?: string
): ComputedStatValue {
  let current = baseVal || '';
  const sources: string[] = [];

  for (const item of activeMods) {
    const { mod, source } = item;
    if (mod.target !== target || mod.stat !== statName) continue;
    if (mod.requiredWeaponKeyword) {
      const kwLower = (weaponKeywords || '').toLowerCase();
      if (!kwLower.includes(mod.requiredWeaponKeyword.toLowerCase())) continue;
    }

    if (mod.type === 'set') {
      if (statName === 'InSv') {
        const curNum = parseInt(current, 10);
        const nextNum = parseInt(String(mod.value), 10);
        if (Number.isFinite(curNum) && Number.isFinite(nextNum) && curNum <= nextNum) {
          continue;
        }
      }
      const nextVal = String(mod.value);
      if (nextVal !== current) {
        current = nextVal;
        if (!sources.includes(source)) sources.push(source);
      }
    } else if (mod.type === 'increment' || mod.type === 'decrement') {
      const numVal = Number(mod.value || 0);
      if (!isNaN(numVal) && numVal !== 0) {
        const delta = mod.type === 'increment' ? numVal : -numVal;
        const nextVal = applyStatDelta(current, delta);
        if (nextVal !== current) {
          current = nextVal;
          if (!sources.includes(source)) sources.push(source);
        }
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

    const resolvedBodyguardId =
      selectedUnit.attachedToBodyguardId ||
      allUnitsInRoster.find(
        (u) =>
          u.attachedLeaderId === selectedUnit.instanceId ||
          u.attachedSupportId === selectedUnit.instanceId ||
          u.attachedRetinueId === selectedUnit.instanceId
      )?.instanceId;

    if (resolvedBodyguardId) {
      const bg = allUnitsInRoster.find((u) => u.instanceId === resolvedBodyguardId);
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
      (attachedCompanionUnits.length > 0 ||
        (allUnitsInRoster.length === 0 &&
          (selectedUnit.attachedToBodyguardId ||
            selectedUnit.attachedLeaderId ||
            selectedUnit.attachedSupportId ||
            selectedUnit.attachedRetinueId)))
  );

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
      const enhAbilities =
        compEnh.profiles && compEnh.profiles.length > 0
          ? compEnh.profiles.filter((p) => p.type === 'ability' && p.description)
          : compEnh.description
          ? [{ name: compEnh.name, description: compEnh.description }]
          : [];
      for (const ea of enhAbilities) {
        const extracted = extractStatModifiersFromAbility({
          name: ea.name,
          description: ea.description || ''
        });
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

    const normalizeWeaponCountKey = (key: string): string =>
      key.replace(/\u00e2\u017e\u00a4/g, '➤').toLowerCase();

    const getBaseWeaponCount = (fallback: number): number => {
      const counts = unit.baseWeaponCounts;
      if (!counts) return fallback;
      if (typedKey && counts[typedKey] !== undefined) return counts[typedKey];
      if (counts[weaponName] !== undefined) return counts[weaponName];
      const normTyped = typedKey ? normalizeWeaponCountKey(typedKey) : null;
      const normName = normalizeWeaponCountKey(weaponName);
      if (normTyped) {
        for (const [k, v] of Object.entries(counts)) {
          if (normalizeWeaponCountKey(k) === normTyped) return v;
        }
      }
      for (const [k, v] of Object.entries(counts)) {
        if (normalizeWeaponCountKey(k) === normName) return v;
      }
      return fallback;
    };

    if (currentModels <= 1 || isHeterogeneousCharacterUnit) {
      // Single model unit (e.g. Character, Vehicle) or heterogeneous multi-model Character/Hero unit
      // (e.g. Canis Rex + Sir Hekhtur, The Silent King + Menhirs, Fabius Bile + Surgeon Acolyte)
      const baseCount = getBaseWeaponCount(1);
      totalCount = optSum > 0 ? optSum : baseCount;
    } else {
      // Multi-model squad (e.g. 5 Intercessors, 3 Eradicators, 10 Boyz, 5 Terminators)
      if (isBaseWeapon && ((typedKey && squadLoadoutWeaponKeys.has(typedKey)) || squadLoadoutWeaponKeys.has(weaponName))) {
        // Explicit squad loadout group defines each non-leader model's carried weapons
        // (e.g. Terminator w/ Power Fist carries Storm bolter, Terminator w/ Heavy Weapon does not).
        const mandatoryBaseCount = getBaseWeaponCount(0);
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
        // Base squad weapon: default count is currentModels
        // Minus any models that replaced this base weapon in a specialist or sergeant loadout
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
            // Check if this exclusive group's default option originally provided this weapon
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
            // Squad specialist options (e.g. Heavy Intercessor w/ Heavy Bolter, Intercessor w/ Grenade Launcher).
            // Specialist options list the weapons that model carries; only subtract if this base weapon was replaced.
            for (const opt of group.options) {
              const c = selIds.filter(id => id === opt.id).length;
              if (c > 0) {
                const { profiles: effProfiles, optNames } = getEffectiveProfilesForOption(group.id, opt);
                const stillCarriesThisWeapon = effProfiles.some(p => sameWeaponName(p.name, weaponName));
                if (stillCarriesThisWeapon) continue;

                const equipsThisType = effProfiles.some(p => p.type === weaponType);
                if (!equipsThisType) continue;

                // If the specialist still carries a base melee weapon (e.g. Close combat weapon alongside
                // an added melee weapon), it did not replace base melee weapons.
                if (
                  weaponType === 'melee' &&
                  effProfiles.some(p => p.type === 'melee' && isBaseWeaponName(p.name))
                ) {
                  continue;
                }

                // Only replace sidearm pistol if the squad has no other ranged weapon or the option equips a pistol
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
            // Single-model optional wargear (e.g. "Reiver Sergeant — Optional Wargear"):
            // Additional optional wargear does not replace other base weapons,
            // but if this group's default granted this exact base weapon and it was deselected, subtract 1.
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
    if (ARMY_RULE_NAMES.has(ab.name.toLowerCase()) && !srcInfo) continue;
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
  //    (e.g., Lieutenant in Phobos Armour's Tactical Precision granting [LETHAL HITS: non-MONSTER/VEHICLE])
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
    range: computeModifiedStat(w.range, 'range', activeStatModifiers, 'ranged', w.keywords),
    A: computeModifiedStat(w.A, 'A', activeStatModifiers, 'ranged', w.keywords),
    skill: computeModifiedStat(w.BS || '3+', 'BS', activeStatModifiers, 'ranged', w.keywords),
    S: computeModifiedStat(w.S, 'S', activeStatModifiers, 'ranged', w.keywords),
    AP: computeModifiedStat(w.AP, 'AP', activeStatModifiers, 'ranged', w.keywords),
    D: computeModifiedStat(w.D, 'D', activeStatModifiers, 'ranged', w.keywords),
    baseKeywords: w.keywords,
    addedKeywords: dedupeAddedKeywords(
      activeStatModifiers
        .filter((m) => {
          if (m.mod.target !== 'ranged' || m.mod.stat !== 'keywords' || m.mod.type !== 'append') {
            return false;
          }
          if (m.mod.requiredWeaponKeyword) {
            return (w.keywords || '').toLowerCase().includes(m.mod.requiredWeaponKeyword.toLowerCase());
          }
          return true;
        })
        .map((m) => ({ kw: String(m.mod.value), source: m.source }))
    ),
    weaponSource: weaponSourceMap[w.name]
  }));

  const computedMeleeWeapons: ComputedWeaponProfile[] = equippedMeleeRaw.map((w) => ({
    name: w.name,
    displayName: getEquippedWeaponDisplayName(w.name, 'melee'),
    range: { value: 'Melee', baseValue: 'Melee', isModified: false, sources: [] },
    A: computeModifiedStat(w.A, 'A', activeStatModifiers, 'melee', w.keywords),
    skill: computeModifiedStat(w.WS || '3+', 'WS', activeStatModifiers, 'melee', w.keywords),
    S: computeModifiedStat(w.S, 'S', activeStatModifiers, 'melee', w.keywords),
    AP: computeModifiedStat(w.AP, 'AP', activeStatModifiers, 'melee', w.keywords),
    D: computeModifiedStat(w.D, 'D', activeStatModifiers, 'melee', w.keywords),
    baseKeywords: w.keywords,
    addedKeywords: dedupeAddedKeywords(
      activeStatModifiers
        .filter((m) => {
          if (m.mod.target !== 'melee' || m.mod.stat !== 'keywords' || m.mod.type !== 'append') {
            return false;
          }
          if (m.mod.requiredWeaponKeyword) {
            return (w.keywords || '').toLowerCase().includes(m.mod.requiredWeaponKeyword.toLowerCase());
          }
          return true;
        })
        .map((m) => ({ kw: String(m.mod.value), source: m.source }))
    ),
    weaponSource: weaponSourceMap[w.name]
  }));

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
