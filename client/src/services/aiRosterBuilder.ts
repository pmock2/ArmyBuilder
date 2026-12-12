// AI Roster Builder: Turns user natural language prompts into valid Warhammer 40k 11e rosters
// grounded in 11th Edition Core Rules, Mission Deck 2026-27, and modern tournament meta.

import {
  ArmyRoster,
  BattleSize,
  Datasheet,
  Enhancement,
  SelectedUnit,
  SelectedDetachment,
  ValidationResult,
  canRetinueAttachToBodyguard,
  canUnitLeadBodyguard,
  clampSelectedOptionsForModelCount,
  getDatasheetEffectiveMaxPerArmy,
  getDetachmentConflictReason,
  getMandatoryEnhancementForUnit,
  getUnitBaseCostForModelCount,
  getUnitRole,
  getUnitTotalPts,
  hasUnitAbility,
  isDamnedUnit,
  isEnhancementEligibleForUnit,
  isLegendsUnit,
  isRetinueUnit,
  isSpecialUnit,
  isUnitAllowedForChapter,
  isUnitEffectivelyBattleline,
  normalizeDetachmentName
} from '../types/roster';
import { FactionSummary, FactionDetail } from '../types/faction';
import { getDetachmentStratagems } from '../data/stratagems';
import {
  BATTLE_SIZE_CONFIGS,
  CATALOGUE_ID_TO_FACTION_SLUG,
  getDatasheetRosterLimitStatus,
  validateClientRoster
} from '../utils/validator';
import { callGemini } from './geminiService';
import factionsIndexData from '../data/factions_index.json';
import { getOwnedModelsForFaction } from '../utils/ownedModelsStorage';

interface MetaWinningList {
  eventName: string;
  date: string;
  playersNumber: number;
  rank: number;
  wins: number;
  loss: number;
  detachments: string[];
  forceDisposition?: string | null;
  listText: string;
}

interface MetaFactionEntry {
  factionId: string;
  factionName: string;
  podiumCount: number;
  firstPlaceCount: number;
  topDetachments: { name: string; count: number }[];
  topDetachmentCombos?: { name: string; count: number }[];
  topForceDispositions?: { name: string; count: number }[];
  topUnits?: { name: string; listCount: number }[];
  sampleWinningLists: MetaWinningList[];
}

interface MetaSnapshot {
  source: string;
  updatedAt: string;
  totalPodiumListsAnalyzed: number;
  topPerformingFactions?: {
    factionId: string;
    factionName: string;
    firstPlaceCount: number;
    podiumCount: number;
    topDetachment: string | null;
  }[];
  factions: Record<string, MetaFactionEntry>;
}

const DISPOSITION_DEFS = [
  { key: 'Priority Assets', tag: 'PRIORITY ASSETS', altTags: [] as string[], rx: /\bpriority\s+assets\b/i },
  { key: 'Purge the Foe', tag: 'PURGE THE FOE', altTags: [] as string[], rx: /\bpurge\s+the\s+foe\b/i },
  { key: 'Take and Hold', tag: 'TAKE AND HOLD', altTags: [] as string[], rx: /\btake\s+and\s+hold\b/i },
  { key: 'Reconnaissance', tag: 'RECONNAISSANCE', altTags: ['RECON'], rx: /\breconnaissance\b/i },
  { key: 'Disruption', tag: 'DISRUPTION', altTags: [] as string[], rx: /\bdisruption\b/i }
];

const CODEX_SM_SIBLINGS = [
  'imperium-ultramarines',
  'imperium-salamanders',
  'imperium-raven-guard',
  'imperium-imperial-fists',
  'imperium-iron-hands',
  'imperium-white-scars'
];

let cachedMetaSnapshot: MetaSnapshot | null | undefined = undefined;

async function loadMetaSnapshot(): Promise<MetaSnapshot | null> {
  if (cachedMetaSnapshot !== undefined) return cachedMetaSnapshot;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/meta_snapshot.json`);
    if (!res.ok) {
      cachedMetaSnapshot = null;
      return null;
    }
    cachedMetaSnapshot = await res.json();
    return cachedMetaSnapshot || null;
  } catch {
    cachedMetaSnapshot = null;
    return null;
  }
}

export interface AiUnitDirective {
  name: string;
  modelsCount?: number;
  isWarlord?: boolean;
  attachedTo?: string | null;
  enhancement?: string | null;
  wargear?: string[];
}

export interface AiRosterPlan {
  rosterName: string;
  battleSize: 'incursion' | 'strike-force' | 'onslaught';
  factionId: string;
  detachments: string[];
  forceDisposition?: string | null;
  units: AiUnitDirective[];
  summary?: string;
}

function normalizeName(str: string): string {
  return String(str || '')
    .replace(/[’‘]/g, "'")
    .replace(/\s*\[(?:legends|crucible)\]\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function findBestMatch<T>(
  query: string | undefined | null,
  items: T[],
  getName: (item: T) => string
): T | undefined {
  const clean = normalizeName(query || '');
  if (!clean) return undefined;

  // 1. Exact normalized match
  const exact = items.find((item) => normalizeName(getName(item)) === clean);
  if (exact) return exact;

  // 2. Singular/plural normalization match
  const cleanSingular = clean.replace(/s$/, '');
  const singular = items.find(
    (item) => normalizeName(getName(item)).replace(/s$/, '') === cleanSingular
  );
  if (singular) return singular;

  // 3. Longest containment match (prefer longest item name to avoid "Captain" matching "Captain in Gravis Armour" first)
  const contained = items
    .filter((item) => {
      const n = normalizeName(getName(item));
      return n.includes(clean) || clean.includes(n);
    })
    .sort((a, b) => getName(b).length - getName(a).length);

  return contained[0];
}

function getUnlockedDispositionsForDetachments(detachments: SelectedDetachment[]): string[] {
  const unlocked: string[] = [];
  for (const disp of DISPOSITION_DEFS) {
    const matches = detachments.some((det) =>
      (det.tags || []).some((t) => {
        const up = t.trim().toUpperCase();
        return up === disp.tag || disp.altTags.includes(up);
      })
    );
    if (matches) unlocked.push(disp.key);
  }
  return unlocked;
}

function isDetachmentAllowedForFaction(det: SelectedDetachment, factionData: FactionDetail): boolean {
  const reqCat = det.constraints?.requiredPrimaryCatalogue;
  if (!reqCat) return true;
  const target = CATALOGUE_ID_TO_FACTION_SLUG[reqCat];
  const targetSlug = target ? target.slug : reqCat;
  const targetName = target ? target.name.toLowerCase() : '';
  const fId = (factionData.faction.id || '').toLowerCase();
  const fCat = (factionData.faction.catalogueId || '').toLowerCase();
  const fName = (factionData.faction.name || '').toLowerCase();

  return (
    fId === targetSlug.toLowerCase() ||
    fCat === reqCat.toLowerCase() ||
    (Boolean(targetName) && (fName.includes(targetName) || targetName.includes(fName)))
  );
}

function getUnitDetachmentRequirement(unit: Datasheet, factionId: string): string | null {
  const fId = factionId.toLowerCase();
  const fks = (unit.factionKeywords || []).map((k) => k.toLowerCase());
  if (fId === 'imperium-imperial-knights' && fks.includes('adeptus mechanicus')) {
    return 'Questor Forgepact';
  }
  if (fId === 'chaos-chaos-knights' && isDamnedUnit(unit)) {
    return 'Iconoclast Fiefdom';
  }
  if (fId === 'genestealer-cults') {
    if (fks.includes('astra militarum')) return 'Brood Brother Auxilia';
    if (fks.includes('tyranids')) return 'Final Day';
  }
  return null;
}

// 1. Identify which faction the user wants from their prompt
export async function identifyTargetFaction(userPrompt: string): Promise<string> {
  const factions = factionsIndexData as FactionSummary[];
  const promptLower = userPrompt.toLowerCase();

  // Check longest/most-specific faction names first so sub-factions (e.g. "Space Wolves",
  // "Chaos Space Marines", "Black Templars", "Ultramarines") beat generic "Space Marines".
  const sortedByNameLen = [...factions].sort((a, b) => b.name.length - a.name.length);
  for (const f of sortedByNameLen) {
    const fNameLower = f.name.toLowerCase();
    if (promptLower.includes(fNameLower)) {
      return f.id;
    }
  }

  // Specific aliases ordered from most specific to most general
  const aliasRules: [RegExp, string][] = [
    [/\bblack\s*templar/i, 'imperium-black-templars'],
    [/\bblood\s*angel/i, 'imperium-blood-angels'],
    [/\bdark\s*angel/i, 'imperium-dark-angels'],
    [/\bspace\s*wolv|\bspace\s*wolf/i, 'imperium-space-wolves'],
    [/\bdeathwatch\b/i, 'imperium-deathwatch'],
    [/\bsalamander/i, 'imperium-salamanders'],
    [/\bultramarine/i, 'imperium-ultramarines'],
    [/\bimperial\s*fist/i, 'imperium-imperial-fists'],
    [/\biron\s*hand/i, 'imperium-iron-hands'],
    [/\braven\s*guard/i, 'imperium-raven-guard'],
    [/\bwhite\s*scar/i, 'imperium-white-scars'],
    [/\bgrey\s*knight/i, 'imperium-grey-knights'],
    [/\bchaos\s*knight/i, 'chaos-chaos-knights'],
    [/\bimperial\s*knight/i, 'imperium-imperial-knights'],
    [/\bchaos\s*(?:space\s*)?marine|\bcsm\b|\bblack\s*legion|\bheretic\s*astartes/i, 'chaos-chaos-space-marines'],
    [/\bdeath\s*guard|\bnurgle/i, 'chaos-death-guard'],
    [/\bworld\s*eater|\bkhorne/i, 'chaos-world-eaters'],
    [/\bthousand\s*son|\btzeentch|\brubric/i, 'chaos-thousand-sons'],
    [/\bemperor'?s\s*children|\bslaanesh/i, 'chaos-emperor-s-children'],
    [/\bchaos\s*daemon|\bdaemons\b/i, 'chaos-chaos-daemons'],
    [/\btitanicus\s*traitoris/i, 'chaos-titanicus-traitoris'],
    [/\badeptus\s*titanicus/i, 'imperium-adeptus-titanicus'],
    [/\bimperial\s*agents|\bagents\s*of\s*the\s*imperium|\binquisition/i, 'imperium-agents-of-the-imperium'],
    [/\bcustodes/i, 'imperium-adeptus-custodes'],
    [/\badmech|\bmechanicus/i, 'imperium-adeptus-mechanicus'],
    [/\bsororitas|\bsisters?\s*of\s*battle|\bsisters\b/i, 'imperium-adepta-sororitas'],
    [/\bastra\s*militarum|\bimperial\s*guard|\bcadian|\bcatachan|\bkrieg|\bguard\b/i, 'imperium-astra-militarum'],
    [/\bspace\s*marine|\bastartes/i, 'imperium-space-marines'],
    [/\bnecron/i, 'necrons'],
    [/\bt'?au\b|\bkroot/i, 't-au-empire'],
    [/\bork|\bwaaagh/i, 'orks'],
    [/\btyranid|\bnids?\b|\bhive\s*fleet/i, 'tyranids'],
    [/\bdrukhari|\bdark\s*eldar/i, 'aeldari-drukhari'],
    [/\baeldari|\beldar|\bcraftworld|\bharlequin|\bynnari/i, 'aeldari-craftworlds'],
    [/\bgenestealer|\bgsc\b/i, 'genestealer-cults'],
    [/\bvotann|\bkin\b|\bdwarf|\bsquat/i, 'leagues-of-votann']
  ];

  for (const [rx, factionId] of aliasRules) {
    if (rx.test(userPrompt)) {
      return factionId;
    }
  }

  // Fallback to Gemini if ambiguous
  const factionListStr = factions.map((f) => `${f.id}: ${f.name} (${f.superFaction})`).join('\n');
  const res = await callGemini(
    `Identify the best matching Warhammer 40k faction ID for this user prompt: "${userPrompt}"\n\nAvailable factions:\n${factionListStr}\n\nRespond ONLY with the exact faction ID string (e.g. "imperium-salamanders").`,
    { temperature: 0.1 }
  );

  const matched = res.trim().toLowerCase().replace(/['"`]/g, '');
  const exists = factions.find((f) => f.id === matched);
  return exists ? exists.id : 'imperium-space-marines';
}

// 2. Dynamically Generate a Creative Prompt Idea using AI + Modern Meta
export async function generateAiPromptIdea(): Promise<string> {
  const factions = factionsIndexData as FactionSummary[];
  const randomFac = factions[Math.floor(Math.random() * factions.length)];
  const metaSnapshot = await loadMetaSnapshot();
  const facMeta = metaSnapshot?.factions?.[randomFac.id];
  const topDet = facMeta?.topDetachments?.[0]?.name;
  const metaHint = topDet
    ? ` (current 11th Edition tournament meta favors detachments like "${topDet}")`
    : '';

  const systemInstruction = `You are an imaginative Warhammer 40,000 11th Edition player.
Generate a single, natural, 1-sentence prompt for building a 40k 11th Edition army list (e.g. "Build a 2k competitive Salamanders Forgefather's Seekers + Librarius Conclave list", "1000pt fast-attack White Scars mounted force with Outriders", "2000pt competitive Necrons Cursed Legion Destroyer list").
Keep it simple, punchy, and under 16 words. Respond ONLY with the prompt text itself—do NOT wrap in quotes or code blocks.`;

  try {
    const res = await callGemini(
      `Generate an army prompt for ${randomFac.name}${metaHint}.`,
      { systemInstruction, temperature: 0.85 }
    );
    const cleaned = res.trim().replace(/^["']|["']$/g, '');
    return cleaned || `Build a 2k competitive ${randomFac.name} Army`;
  } catch {
    return topDet
      ? `Build a 2k competitive ${randomFac.name} ${topDet} Army`
      : `Build a 2k competitive ${randomFac.name} Army`;
  }
}

interface ResolvedMetaResult {
  entry: MetaFactionEntry;
  isCodexFallback: boolean;
}

function resolveMetaEntry(
  metaSnapshot: MetaSnapshot | null,
  factionData: FactionDetail
): ResolvedMetaResult | null {
  if (!metaSnapshot?.factions) return null;
  const fId = factionData.faction.id;

  if (metaSnapshot.factions[fId]) {
    return { entry: metaSnapshot.factions[fId], isCodexFallback: false };
  }

  if (factionData.faction.parentFaction && metaSnapshot.factions[factionData.faction.parentFaction]) {
    return {
      entry: metaSnapshot.factions[factionData.faction.parentFaction],
      isCodexFallback: true
    };
  }

  // Fallback for generic Space Marines or Codex chapters with 0 direct podium entries
  if (fId === 'imperium-space-marines' || CODEX_SM_SIBLINGS.includes(fId)) {
    const siblingEntries = CODEX_SM_SIBLINGS
      .map((id) => metaSnapshot.factions[id])
      .filter((e): e is MetaFactionEntry => Boolean(e && e.sampleWinningLists?.length));

    if (siblingEntries.length > 0) {
      const detCounts = new Map<string, number>();
      const sampleLists: MetaWinningList[] = [];
      let podiumCount = 0;
      let firstPlaceCount = 0;

      for (const sib of siblingEntries) {
        podiumCount += sib.podiumCount;
        firstPlaceCount += sib.firstPlaceCount;
        for (const d of sib.topDetachments || []) {
          const k = d.name.trim();
          detCounts.set(k, (detCounts.get(k) || 0) + d.count);
        }
        if (sib.sampleWinningLists[0]) {
          sampleLists.push(sib.sampleWinningLists[0]);
        }
      }

      const topDetachments = Array.from(detCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, count]) => ({ name, count }));

      return {
        entry: {
          factionId: fId,
          factionName: factionData.faction.name,
          podiumCount,
          firstPlaceCount,
          topDetachments,
          sampleWinningLists: sampleLists.slice(0, 3)
        },
        isCodexFallback: true
      };
    }
  }

  return null;
}

function parseMetaWinningListInsights(
  meta: MetaFactionEntry,
  factionData: FactionDetail,
  candidateUnits: Datasheet[]
): {
  topDetachments: string[];
  topCombos: string[];
  topDispositions: string[];
  popularUnitsSummary: string[];
  attachedCombosSummary: string[];
  cleanExcerpts: string[];
} {
  // 1. Normalize & rank detachments that actually exist for this faction
  const allowedDetNames = new Set(
    (factionData.detachments || [])
      .filter((d) => isDetachmentAllowedForFaction(d, factionData))
      .map((d) => normalizeDetachmentName(d.name))
  );

  const detCountMap = new Map<string, { display: string; count: number }>();
  for (const d of meta.topDetachments || []) {
    const matchedDet = (factionData.detachments || []).find(
      (fd) => normalizeDetachmentName(fd.name) === normalizeDetachmentName(d.name)
    );
    if (!matchedDet || !allowedDetNames.has(normalizeDetachmentName(matchedDet.name))) continue;
    const key = normalizeDetachmentName(matchedDet.name);
    const prev = detCountMap.get(key);
    detCountMap.set(key, {
      display: matchedDet.name,
      count: (prev?.count || 0) + d.count
    });
  }
  const topDetachments = Array.from(detCountMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((x) => `${x.display} (${x.count} podiums)`);

  // 2. Detachment combos & Force Dispositions from lists + precomputed fields
  const comboMap = new Map<string, number>();
  for (const c of meta.topDetachmentCombos || []) {
    comboMap.set(c.name, (comboMap.get(c.name) || 0) + c.count);
  }
  const dispMap = new Map<string, number>();
  for (const fd of meta.topForceDispositions || []) {
    dispMap.set(fd.name, (dispMap.get(fd.name) || 0) + fd.count);
  }

  const unitAppearanceMap = new Map<string, { ds: Datasheet; count: number; models: Set<number> }>();
  const attachedComboCounts = new Map<string, number>();
  const cleanExcerpts: string[] = [];

  for (const list of meta.sampleWinningLists || []) {
    const validDets = (list.detachments || [])
      .map((dn) =>
        (factionData.detachments || []).find(
          (fd) =>
            normalizeDetachmentName(fd.name) === normalizeDetachmentName(dn) &&
            allowedDetNames.has(normalizeDetachmentName(fd.name))
        )?.name
      )
      .filter((x): x is string => Boolean(x));
    const dedupValidDets = Array.from(new Set(validDets));
    if (dedupValidDets.length > 0 && !(meta.topDetachmentCombos?.length)) {
      const comboKey = dedupValidDets.join(' + ');
      comboMap.set(comboKey, (comboMap.get(comboKey) || 0) + 1);
    }

    if (list.forceDisposition) {
      if (!(meta.topForceDispositions?.length)) {
        dispMap.set(list.forceDisposition, (dispMap.get(list.forceDisposition) || 0) + 1);
      }
    } else {
      const header = (list.listText || '').split('\n').slice(0, 14).join('\n');
      for (const disp of DISPOSITION_DEFS) {
        if (disp.rx.test(header)) {
          dispMap.set(disp.key, (dispMap.get(disp.key) || 0) + 1);
          break;
        }
      }
    }

    // Parse units & attached unit combos from listText and cross-reference against candidateUnits
    const lines = (list.listText || '').split(/\r?\n/);
    let inAttachedBlock = false;
    let currentAttachedParts: string[] = [];
    const flushAttached = () => {
      if (currentAttachedParts.length >= 2) {
        const key = currentAttachedParts.join(' + ');
        attachedComboCounts.set(key, (attachedComboCounts.get(key) || 0) + 1);
      }
      currentAttachedParts = [];
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      if (/^attached\s+unit\s+\d+/i.test(trimmed)) {
        flushAttached();
        inAttachedBlock = true;
        continue;
      }
      if (/^(?:CHARACTERS?|BATTLELINE|DEDICATED TRANSPORTS?|OTHER DATASHEETS|ALLIED UNITS)$/i.test(trimmed)) {
        flushAttached();
        inAttachedBlock = false;
        continue;
      }

      if (/^[•◦*\-]/.test(trimmed)) continue;

      const uMatch = trimmed.match(
        /^(.+?)\s*(?:\((\d+)\s*(?:points?|pts?)\)|\[(\d+)\s*(?:points?|pts?)\])\s*(?:-?\s*warlord.*)?$/i
      );
      if (!uMatch) continue;
      const rawUnitName = uMatch[1].trim();
      if (/\(\d+\s*detachment points?\)/i.test(trimmed)) continue;
      if (/^(?:strike force|incursion|onslaught|army roster)/i.test(rawUnitName)) continue;

      const matchedDs = findBestMatch(rawUnitName, candidateUnits, (u) => u.name);
      if (matchedDs) {
        const prev = unitAppearanceMap.get(matchedDs.id) || {
          ds: matchedDs,
          count: 0,
          models: new Set<number>()
        };
        prev.count += 1;
        unitAppearanceMap.set(matchedDs.id, prev);

        if (inAttachedBlock) {
          currentAttachedParts.push(matchedDs.name);
        }
      }
    }
    flushAttached();

    // Build clean excerpt (trim at last complete line if long)
    if (cleanExcerpts.length < 2 && list.listText) {
      let excerpt = list.listText.trim();
      if (excerpt.length > 2600) {
        const cut = excerpt.lastIndexOf('\n', 2600);
        excerpt = excerpt.slice(0, cut > 1200 ? cut : 2600) + '\n[...continued]';
      }
      cleanExcerpts.push(
        `--- GT List #${cleanExcerpts.length + 1}: #${list.rank} at ${list.eventName} (${list.date}, ${list.playersNumber} players, ${list.wins}-${list.loss}, Detachments: ${list.detachments.join(' + ')}) ---\n${excerpt}`
      );
    }
  }

  // Also include pre-aggregated topUnits if available
  for (const tu of meta.topUnits || []) {
    const matchedDs = findBestMatch(tu.name, candidateUnits, (u) => u.name);
    if (matchedDs && !unitAppearanceMap.has(matchedDs.id)) {
      unitAppearanceMap.set(matchedDs.id, {
        ds: matchedDs,
        count: tu.listCount,
        models: new Set<number>()
      });
    }
  }

  const topCombos = Array.from(comboMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, count]) => `${name} (${count}x)`);

  const topDispositions = Array.from(dispMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, count]) => `${name} (${count}x)`);

  const popularUnitsSummary = Array.from(unitAppearanceMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 14)
    .map(({ ds, count }) => `${ds.name} (seen ${count}x; ${ds.baseCost}pts base, ${getUnitRole(ds)})`);

  const attachedCombosSummary = Array.from(attachedComboCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([combo, count]) => `${combo} (${count}x)`);

  return {
    topDetachments,
    topCombos,
    topDispositions,
    popularUnitsSummary,
    attachedCombosSummary,
    cleanExcerpts
  };
}

function summarizeWeaponCompact(w: {
  name: string;
  range: string;
  A: string;
  BS?: string;
  WS?: string;
  S: string;
  AP: string;
  D: string;
  keywords: string;
}): string {
  const skill = w.BS ? `BS${w.BS}` : w.WS ? `WS${w.WS}` : '';
  const kw = w.keywords ? ` [${w.keywords}]` : '';
  return `${w.name}(${w.range === 'Melee' ? 'M' : w.range} A${w.A} ${skill} S${w.S} AP${w.AP} D${w.D}${kw})`;
}

function summarizeUnitForPrompt(u: Datasheet, ownedMaxModels?: number, factionId?: string): Record<string, any> {
  const entry: Record<string, any> = {
    name: u.name,
    role: getUnitRole(u),
    pts: u.baseCost,
    minM: u.minModels || 1,
    maxM: ownedMaxModels !== undefined ? Math.min(u.maxModels || 1, ownedMaxModels) : (u.maxModels || 1)
  };

  if (u.costTiers && u.costTiers.length > 1) {
    entry.tiers = u.costTiers.map((t) => `${t.models}m=${t.cost}pts`);
  }
  if (u.duplicatePenalties && u.duplicatePenalties.length > 0) {
    entry.dupPenalty = u.duplicatePenalties.map((p) => `after ${p.afterCount}:+${p.penalty}pts`);
  }
  if (u.isEpicHero) entry.isEpicHero = true;
  if (u.isCharacter) entry.isCharacter = true;
  if (u.isBattleline) entry.isBattleline = true;
  if (u.isDedicatedTransport) entry.isDedicatedTransport = true;
  if (u.isLeader) entry.isLeader = true;
  if (u.isSupport) entry.isSupport = true;
  if (u.isAllied) entry.isAllied = true;
  const effectiveMax = getDatasheetEffectiveMaxPerArmy(u);
  if (effectiveMax) entry.maxPerArmy = effectiveMax;
  if (u.canLead && u.canLead.length > 0) entry.canLead = u.canLead;
  if (ownedMaxModels !== undefined) entry.maxOwnedModels = ownedMaxModels;

  if (factionId) {
    const reqDet = getUnitDetachmentRequirement(u, factionId);
    if (reqDet) entry.requiresDetachment = reqDet;
  }

  if (u.stats) {
    const inv = u.stats.InSv ? `/${u.stats.InSv}++` : '';
    entry.stats = `M${u.stats.M} T${u.stats.T} Sv${u.stats.Sv}${inv} W${u.stats.W} OC${u.stats.OC}`;
  }

  const keyTags = (u.keywords || [])
    .filter((k) =>
      /^(?:infantry|vehicle|monster|walker|mounted|beast|swarm|fly|titanic|towering|tacticus|gravis|terminator|phobos|jump pack|psyker|crucible|deep strike|stealth|infiltrators|scouts|smoke|grenades|explosives|transport|dedicated transport|destroyer cult|aspect warrior|cryptek|damned|armiger|war dog)$/i.test(
        k
      )
    )
    .slice(0, 6);
  if (keyTags.length > 0) entry.tags = keyTags;

  const weapons: string[] = [
    ...(u.rangedWeapons || []).slice(0, 2).map(summarizeWeaponCompact),
    ...(u.meleeWeapons || []).slice(0, 2).map(summarizeWeaponCompact)
  ];
  if (weapons.length > 0) entry.weapons = weapons;

  const keyAbs = (u.abilities || [])
    .filter((a) => !/^(?:leader|support|core|faction)$/i.test(a.name.trim()))
    .slice(0, 3)
    .map((a) => `${a.name}: ${(a.description || '').replace(/\s+/g, ' ').slice(0, 110)}`);
  if (keyAbs.length > 0) entry.abilities = keyAbs;

  if (u.wargearGroups && u.wargearGroups.length > 0) {
    const notableOpts: string[] = [];
    for (const g of u.wargearGroups) {
      const defaults = new Set(g.defaultOptionIds || []);
      for (const opt of g.options) {
        if (!defaults.has(opt.id) || (opt.pts && opt.pts > 0)) {
          notableOpts.push(opt.pts && opt.pts > 0 ? `${opt.name} (+${opt.pts}pts)` : opt.name);
        }
      }
    }
    if (notableOpts.length > 0) {
      entry.wargear = Array.from(new Set(notableOpts)).slice(0, 8);
    }
  }

  return entry;
}

function buildFactionPromptContext(
  userPrompt: string,
  factionData: FactionDetail,
  detectedBattleSize: BattleSize,
  onlyOwnedModels?: boolean
) {
  const sizeCfg = BATTLE_SIZE_CONFIGS[detectedBattleSize] || BATTLE_SIZE_CONFIGS['strike-force'];
  const pointsTarget = sizeCfg.points;
  const dpBudget = sizeCfg.dp;
  const enhancementLimit = sizeCfg.enhancements;

  const allowLegends = /\blegends?\b/i.test(userPrompt);
  const allowSpecial = /\bspecial\b|\bcrucible\b|\baegis\b/i.test(userPrompt);

  const eligibleDetachments = (factionData.detachments || []).filter((d) =>
    isDetachmentAllowedForFaction(d, factionData)
  );

  const detachmentsList = eligibleDetachments.map((d) => {
    const stratData = getDetachmentStratagems([d])[0];
    const strats = (stratData?.stratagems || []).slice(0, 4).map(
      (s) => `${s.name} (${s.cp}CP, ${s.phase}): ${s.description.replace(/\s+/g, ' ').slice(0, 130)}`
    );
    const enhs = (factionData.enhancements || [])
      .filter((e) => e.detachment && normalizeDetachmentName(e.detachment) === normalizeDetachmentName(d.name))
      .map((e) => {
        const reqs = [
          ...(e.requiredKeywords || []),
          ...(e.anyOfKeywords || []).map((g) => g.join('/'))
        ].filter(Boolean);
        return {
          name: e.name,
          pts: e.pts,
          kind: e.isUpgrade ? 'Upgrade (non-Character, max 3)' : 'Enhancement (unique non-Epic Character)',
          ...(reqs.length > 0 ? { requires: reqs } : {}),
          ...(e.excludedKeywords?.length ? { excludes: e.excludedKeywords } : {}),
          effect: (e.description || '').replace(/\s+/g, ' ').slice(0, 130)
        };
      });

    return {
      name: d.name,
      dpCost: d.dpCost,
      unlockedDispositions: getUnlockedDispositionsForDetachments([d]),
      ...(d.constraints?.exclusiveTags?.length ? { exclusiveTags: d.constraints.exclusiveTags } : {}),
      rules: (d.rules || []).map((r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 320)}`),
      ...(strats.length > 0 ? { keyStratagems: strats } : {}),
      ...(enhs.length > 0 ? { enhancements: enhs } : {})
    };
  });

  const factionSubName = factionData.faction.isSubFaction ? factionData.faction.name : null;
  let candidateUnits = (factionData.units || []).filter((u) => {
    if (!isUnitAllowedForChapter(u, factionData.faction.id, factionSubName)) return false;
    if (!allowLegends && !onlyOwnedModels && isLegendsUnit(u)) return false;
    if (!allowSpecial && !onlyOwnedModels && isSpecialUnit(u)) return false;
    return true;
  });

  let ownedById: Map<string, number> | null = null;
  if (onlyOwnedModels) {
    const ownedEntries = getOwnedModelsForFaction(factionData.faction.id);
    if (ownedEntries.length === 0) {
      throw new Error(
        `You have no owned models recorded for ${factionData.faction.name}. Add units in the Owned Models tab or disable "Use only my Owned Models".`
      );
    }
    ownedById = new Map(ownedEntries.map((e) => [e.datasheetId, e.modelsCount]));
    candidateUnits = candidateUnits.filter((u) => {
      const ownedCount = ownedById!.get(u.id) || 0;
      return ownedCount >= (u.minModels || 1);
    });
    if (candidateUnits.length === 0) {
      throw new Error(
        `None of your owned models for ${factionData.faction.name} meet the minimum squad size for a unit.`
      );
    }
  }

  const unitsList = candidateUnits.map((u) =>
    summarizeUnitForPrompt(u, ownedById ? ownedById.get(u.id) || 0 : undefined, factionData.faction.id)
  );

  const armyRulesSummary = (factionData.armyRules || []).map(
    (r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 400)}`
  );

  return {
    pointsTarget,
    dpBudget,
    enhancementLimit,
    sizeCfg,
    eligibleDetachments,
    detachmentsList,
    candidateUnits,
    unitsList,
    armyRulesSummary
  };
}

// 3. Generate Roster Plan from Prompt and Faction Data
export async function generateRosterPlan(
  userPrompt: string,
  factionData: FactionDetail,
  preferredBattleSize?: BattleSize,
  onlyOwnedModels?: boolean
): Promise<AiRosterPlan> {
  let detectedBattleSize: BattleSize = preferredBattleSize || 'strike-force';
  if (!preferredBattleSize) {
    if (/\b(1k|1000|1000pt|1000pts|incursion)\b/i.test(userPrompt)) {
      detectedBattleSize = 'incursion';
    } else if (/\b(3k|3000|3000pt|3000pts|onslaught)\b/i.test(userPrompt)) {
      detectedBattleSize = 'onslaught';
    } else {
      detectedBattleSize = 'strike-force';
    }
  }

  const ctx = buildFactionPromptContext(userPrompt, factionData, detectedBattleSize, onlyOwnedModels);
  const { pointsTarget, dpBudget, enhancementLimit, sizeCfg, detachmentsList, candidateUnits, unitsList, armyRulesSummary } = ctx;

  const ownedModelsRule = onlyOwnedModels
    ? `\n8. OWNED MODELS RESTRICTION (STRICT):
   - The user has enabled "Owned Models Only". The catalogue ONLY contains units the user owns.
   - Each unit includes "maxOwnedModels", the TOTAL models owned across ALL copies of that unit combined.
   - NEVER include any unit not in the list, and NEVER exceed "maxOwnedModels" total models across the entire roster.`
    : '';

  const systemInstruction = `You are a veteran Warhammer 40,000 11th Edition GT Champion, List Architect, and Rules Expert.
Your job is to build a battle-forged, tournament-grade, rules-legal 11th Edition roster tailored to the user's request, grounded in the provided 11th Edition Faction Rules, Detachment Rules, Stratagems, Unit Datasheets, and Tournament Meta Reference.

CRITICAL 11TH EDITION ARMY BUILDING RULES (MUST OBEY ALL):
1. TARGET POINTS BUDGET: ${pointsTarget} pts (${detectedBattleSize.toUpperCase()}).
   - Aim tightly for ${pointsTarget - 35} to ${pointsTarget} pts. NEVER exceed ${pointsTarget} pts.
   - Use ONLY current points from CATALOGUE UNITS / DETACHMENTS (ignore older points printed in historical meta lists!). Account for "dupPenalty" and enhancement/wargear costs.
   - Never stop early with a partial list — fill out a complete, synergistic army!
2. DETACHMENT POINTS (DP) & FORCE DISPOSITION:
   - Budget: up to ${dpBudget} DP total${detectedBattleSize === 'incursion' ? ' (Incursion exception: ONE single 3 DP detachment is permitted as your only detachment)' : ''}.
   - Competitive lists often pair 2 synergistic detachments (e.g. 2 DP + 1 DP) or take 1 strong 3 DP detachment.
   - NEVER pick duplicate detachments or detachments sharing the same "exclusiveTags".
   - FORCE DISPOSITION (Mission Deck 2026-27): Select exactly ONE "forceDisposition" from the "unlockedDispositions" of your chosen detachments (e.g. "Take and Hold", "Purge the Foe", "Reconnaissance", "Priority Assets", "Disruption"). Match the tournament meta when competitive!
3. DUAL-ATTACHMENT ARCHITECTURE (LEADER + SUPPORT + BODYGUARD):
   - Each Bodyguard unit may attach up to 1 "isLeader" unit AND up to 1 "isSupport" unit simultaneously.
   - MANDATORY: Every "isSupport": true unit in your roster MUST have "attachedTo" set to a valid Bodyguard unit listed in its "canLead" targets! Unattached Support units are ILLEGAL.
   - Attach Leaders to synergistic Bodyguards matching their "canLead" targets.
4. ENHANCEMENTS & UPGRADES (Limit: ${enhancementLimit} slots):
   - Standard Enhancements: ONLY on non-Epic Hero CHARACTERS, unique per army, must belong to one of your selected detachments, and must satisfy "requires"/"excludes".
   - Upgrades ("kind": "Upgrade"): For eligible non-Character units, max 3 copies per army (2nd & 3rd copies do not consume Enhancement quota!).
   - CRITICAL: No attached unit (Leader + Support + Bodyguard combined) may carry more than 1 Enhancement/Upgrade total.
5. DATASHEET & ALLIED CAPS:
   - Max ${sizeCfg.unitLimit} copies of any standard datasheet; max ${sizeCfg.battlelineLimit} of Battleline or Dedicated Transport; max 1 of any Epic Hero; respect any "maxPerArmy" limit.
   - Only take units with "requiresDetachment" if that exact detachment is selected (and observe their 500pt / 50% allied cap).
   - Every Dedicated Transport MUST have a friendly infantry unit able to embark inside it.
   - Strategic Reserves cannot exceed 50% of army points.
6. WARLORD:
   - Exactly ONE CHARACTER unit must have "isWarlord": true. If your roster includes a Supreme Commander (e.g. Guilliman, Abaddon, Ghazghkull, Fulgrim, Cawl, Morvenn Vahl, Shadowsun), designate it Warlord.
7. 11TH EDITION COMPETITIVE META & BATTLEFIELD STRATEGY:
   - Terrain & Visibility: INFANTRY/BEASTS/SWARM gain the **Hidden** rule inside terrain areas (15" detection / 12" Gone to Ground); Vehicles/Monsters deploy behind Obscuring terrain; Stealth grants Benefit of Cover (not negated by Ignores Cover).
   - Build a balanced competitive toolkit unless the prompt specifies a skew/theme:
     * Primary holders (Battleline / tough high-OC bricks)
     * Scoring / screening / Hidden action units (cheap fast infantry, Infiltrators, Scouts, Deep Strike)
     * Anti-tank / Monster-Vehicle killers (high-S/AP/D shooting or melta/lascannon/devastating threats)
     * Melee hammer / counter-charge threats
     * Specify competitive "wargear" choices from the unit's "wargear" list where impactful.
   - ONLY use EXACT names from CATALOGUE DETACHMENTS, CATALOGUE UNITS, and enhancements.${ownedModelsRule}

Output strictly valid JSON conforming to this schema:
{
  "rosterName": "string",
  "battleSize": "${detectedBattleSize}",
  "detachments": ["exact detachment name"],
  "forceDisposition": "exact unlocked Force Disposition name",
  "units": [
    {
      "name": "exact unit name from catalog",
      "modelsCount": number,
      "isWarlord": boolean,
      "attachedTo": "exact bodyguard unit name or null",
      "enhancement": "exact enhancement name or null",
      "wargear": ["optional notable wargear option name from catalog"]
    }
  ],
  "summary": "2-3 sentence explanation of competitive 11e gameplan, Force Disposition, detachment synergy, and meta alignment"
}`;

  const metaSnapshot = await loadMetaSnapshot();
  const resolvedMeta = resolveMetaEntry(metaSnapshot, factionData);

  let metaContextSection = '';
  if (resolvedMeta) {
    const { entry: factionMeta, isCodexFallback } = resolvedMeta;
    const insights = parseMetaWinningListInsights(factionMeta, factionData, candidateUnits);

    const lines: string[] = [];
    lines.push(
      `MODERN 11TH EDITION TOURNAMENT META (${metaSnapshot?.source || 'Tournament Data'}, updated ${metaSnapshot?.updatedAt?.slice(0, 10) || 'recently'}):`
    );
    if (isCodexFallback) {
      lines.push(
        `Note: Aggregated from Codex Space Marines tournament winners (${factionMeta.firstPlaceCount} 1st-place finishes, ${factionMeta.podiumCount} podiums). Respect your specific chapter's exclusive Epic Heroes/units.`
      );
    } else {
      lines.push(
        `${factionMeta.factionName} Competitive Record: ${factionMeta.firstPlaceCount} 1st-place GT wins, ${factionMeta.podiumCount} total podium finishes.`
      );
    }

    if (insights.topDetachments.length > 0) {
      lines.push(`- Top Performing Detachments: ${insights.topDetachments.join(', ')}`);
    }
    if (insights.topCombos.length > 0) {
      lines.push(`- Top Winning Detachment Pairings: ${insights.topCombos.join(' | ')}`);
    }
    if (insights.topDispositions.length > 0) {
      lines.push(`- Most Chosen Force Dispositions: ${insights.topDispositions.join(', ')}`);
    }
    if (insights.popularUnitsSummary.length > 0) {
      lines.push(`- Most Frequently Played Meta Units (with current 11e catalogue costs): ${insights.popularUnitsSummary.join(' | ')}`);
    }
    if (insights.attachedCombosSummary.length > 0) {
      lines.push(`- Proven Leader + Support + Bodyguard Combos: ${insights.attachedCombosSummary.join(' | ')}`);
    }
    if (insights.cleanExcerpts.length > 0) {
      lines.push(`\nWINNING GT LIST REFERENCES (use for structure, detachment pairings, Force Dispositions, unit ratios & combos — ALWAYS recalculate points using current CATALOGUE UNITS below):\n${insights.cleanExcerpts.join('\n\n')}`);
    }
    metaContextSection = `\n${lines.join('\n')}\n`;
  } else {
    metaContextSection = `
NO DIRECT GT PODIUM DATA FOR THIS FACTION IN SNAPSHOT:
Derive the strongest competitive 11th Edition build directly from the Faction Army Rules, Detachment Rules, Stratagems, Enhancements/Upgrades, and unit stat/weapon/ability efficiencies provided below.
`;
  }

  const promptContent = `USER REQUEST: "${userPrompt}"
FACTION: ${factionData.faction.name} (${factionData.faction.id})
TARGET POINTS: ${pointsTarget} pts (${detectedBattleSize.toUpperCase()})
DP BUDGET: ${dpBudget} DP | ENHANCEMENT LIMIT: ${enhancementLimit} | STANDARD DATASHEET LIMIT: ${sizeCfg.unitLimit} | BATTLELINE/TRANSPORT LIMIT: ${sizeCfg.battlelineLimit}

FACTION ARMY RULES:
${armyRulesSummary.length > 0 ? armyRulesSummary.join('\n') : 'Standard Army Rules'}
${metaContextSection}
CATALOGUE DETACHMENTS (with 11e Rules, Dispositions, Stratagems & Enhancements):
${JSON.stringify(detachmentsList, null, 2)}

CATALOGUE UNITS (with Current 11e Points, Stats, Weapons, Abilities, Leader/Support & Wargear):
${JSON.stringify(unitsList, null, 2)}

Generate the complete, battle-forged JSON army roster plan targeting ~${pointsTarget} pts (never over ${pointsTarget} pts).`;

  const rawJson = await callGemini(promptContent, {
    systemInstruction,
    json: true,
    temperature: 0.2
  });

  try {
    const parsed: AiRosterPlan = JSON.parse(rawJson);
    parsed.factionId = factionData.faction.id;
    parsed.battleSize = detectedBattleSize;
    return parsed;
  } catch (err: any) {
    throw new Error(`Failed to parse AI roster plan: ${err.message}. Response was:\n${rawJson}`);
  }
}

function applyWargearPreferences(
  ds: Datasheet,
  modelsCount: number,
  preferredWargear?: string[]
): Record<string, string[]> {
  const defaultOptions: Record<string, string[]> = {};
  if (!ds.wargearGroups || ds.wargearGroups.length === 0) return defaultOptions;

  for (const g of ds.wargearGroups) {
    defaultOptions[g.id] = [...(g.defaultOptionIds || [])];
  }

  if (!preferredWargear || preferredWargear.length === 0) {
    return clampSelectedOptionsForModelCount(ds, defaultOptions, modelsCount).selectedOptions || defaultOptions;
  }

  const nextOptions: Record<string, string[]> = { ...defaultOptions };
  for (const pref of preferredWargear) {
    const cleanPref = normalizeName(pref.replace(/\s*\(\+?\d+\s*pts?\)\s*$/i, ''));
    if (!cleanPref) continue;

    for (const g of ds.wargearGroups) {
      const matchedOpt = findBestMatch(cleanPref, g.options, (o) => o.name);
      if (!matchedOpt) continue;

      if (g.isExclusive || g.max === 1) {
        nextOptions[g.id] = [matchedOpt.id];
      } else {
        const cur = [...(nextOptions[g.id] || [])];
        if (!cur.includes(matchedOpt.id)) {
          cur.push(matchedOpt.id);
          nextOptions[g.id] = cur;
        }
      }
      break;
    }
  }

  return clampSelectedOptionsForModelCount(ds, nextOptions, modelsCount).selectedOptions || nextOptions;
}

// 4. Convert AiRosterPlan into a hydrated ArmyRoster with 11th Edition legality checks
export function buildRosterFromPlan(
  plan: AiRosterPlan,
  factionData: FactionDetail,
  factionsIndex: FactionSummary[],
  onlyOwnedModels?: boolean
): ArmyRoster {
  const currentFaction = factionsIndex.find((f) => f.id === factionData.faction.id);
  const finalBattleSize: BattleSize = plan.battleSize || 'strike-force';
  const sizeCfg = BATTLE_SIZE_CONFIGS[finalBattleSize] || BATTLE_SIZE_CONFIGS['strike-force'];

  // 1. Detachments (enforce DP budget, Incursion 3DP exception, exclusivity, sub-faction eligibility)
  const eligibleDetachments = (factionData.detachments || []).filter((d) =>
    isDetachmentAllowedForFaction(d, factionData)
  );
  const selectedDetachments: SelectedDetachment[] = [];
  let runningDP = 0;

  for (const detName of plan.detachments || []) {
    const matched = findBestMatch(detName, eligibleDetachments, (d) => d.name);
    if (!matched) continue;
    if (selectedDetachments.some((sd) => sd.id === matched.id || sd.name === matched.name)) continue;
    if (getDetachmentConflictReason(matched, selectedDetachments)) continue;

    const cost = Number(matched.dpCost || 0);
    const wouldBeDP = runningDP + cost;
    const isIncursion3DP =
      finalBattleSize === 'incursion' && selectedDetachments.length === 0 && cost === 3;
    if (wouldBeDP > sizeCfg.dp && !isIncursion3DP) continue;

    selectedDetachments.push(matched);
    runningDP = wouldBeDP;
    if (isIncursion3DP) break;
  }

  if (selectedDetachments.length === 0 && eligibleDetachments.length > 0) {
    const fallbackDet =
      eligibleDetachments.find((d) => Number(d.dpCost || 0) <= sizeCfg.dp) || eligibleDetachments[0];
    selectedDetachments.push(fallbackDet);
  }

  // 2. Force Disposition
  const unlockedDispositions = getUnlockedDispositionsForDetachments(selectedDetachments);
  let chosenDisposition: string | null = null;
  if (plan.forceDisposition && unlockedDispositions.length > 0) {
    const matchedDisp = findBestMatch(plan.forceDisposition, unlockedDispositions, (d) => d);
    if (matchedDisp) chosenDisposition = matchedDisp;
  }
  if (!chosenDisposition && unlockedDispositions.length > 0) {
    chosenDisposition = unlockedDispositions[0];
  }

  // 3. Units Matching & Limit Enforcement
  const instantiatedUnits: SelectedUnit[] = [];
  const attachedMapping: { leaderInstanceId: string; bodyguardName: string }[] = [];
  const remainingOwned = onlyOwnedModels
    ? new Map<string, number>(
        getOwnedModelsForFaction(factionData.faction.id).map((e) => [e.datasheetId, e.modelsCount])
      )
    : null;

  const factionSubName = factionData.faction.isSubFaction ? factionData.faction.name : null;
  const allowedUnits = (factionData.units || []).filter((u) =>
    isUnitAllowedForChapter(u, factionData.faction.id, factionSubName)
  );
  const candidatePool = remainingOwned
    ? allowedUnits.filter((u) => remainingOwned.has(u.id))
    : allowedUnits;

  const activeDetEnhancements = (factionData.enhancements || []).filter(
    (e) =>
      e.detachment &&
      selectedDetachments.some(
        (sd) => normalizeDetachmentName(sd.name) === normalizeDetachmentName(e.detachment)
      )
  );
  const usedEnhancementCounts = new Map<string, number>();
  let standardEnhancementsUsed = 0;

  for (const uDirective of plan.units || []) {
    const ds = findBestMatch(uDirective.name, candidatePool, (u) => u.name);
    if (!ds) {
      console.warn(
        `AI suggested unit "${uDirective.name}" not found in ${onlyOwnedModels ? 'owned ' : ''}${factionData.faction.name} catalogue.`
      );
      continue;
    }

    // Check roster datasheet/allied/crucible/epic hero caps
    const limitStatus = getDatasheetRosterLimitStatus(ds, {
      units: instantiatedUnits,
      battleSize: finalBattleSize,
      factionId: factionData.faction.id,
      factionName: factionData.faction.name,
      detachments: selectedDetachments
    });
    if (limitStatus.isMaxedOut) {
      console.warn(`Skipping duplicate/restricted unit "${ds.name}": ${limitStatus.blockReason || 'limit reached'}`);
      continue;
    }

    // Check detachment-locked allied units (Questor Forgepact, Iconoclast Fiefdom, Brood Brothers, Final Day)
    const reqDet = getUnitDetachmentRequirement(ds, factionData.faction.id);
    if (
      reqDet &&
      !selectedDetachments.some((sd) => normalizeDetachmentName(sd.name) === normalizeDetachmentName(reqDet))
    ) {
      console.warn(`Skipping "${ds.name}" — requires detachment "${reqDet}".`);
      continue;
    }

    const minReq = ds.minModels || 1;
    let maxAllowed = ds.maxModels || 1;
    if (remainingOwned) {
      const avail = remainingOwned.get(ds.id) ?? 0;
      if (avail < minReq) {
        console.warn(`Skipping "${ds.name}" — insufficient remaining owned models (${avail} < ${minReq}).`);
        continue;
      }
      maxAllowed = Math.min(maxAllowed, avail);
    }

    const instanceId = `unit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const modelsCount = Math.min(maxAllowed, Math.max(minReq, uDirective.modelsCount || minReq));
    if (remainingOwned) {
      remainingOwned.set(ds.id, Math.max(0, (remainingOwned.get(ds.id) ?? 0) - modelsCount));
    }
    const cost = getUnitBaseCostForModelCount(ds, modelsCount);
    const selectedOptions = applyWargearPreferences(ds, modelsCount, uDirective.wargear);

    // Match & validate Enhancement / Upgrade
    let unitEnhancement: Enhancement | undefined = getMandatoryEnhancementForUnit(
      ds,
      activeDetEnhancements,
      selectedDetachments
    );

    if (!unitEnhancement && uDirective.enhancement) {
      const matchedEnh = findBestMatch(uDirective.enhancement, activeDetEnhancements, (e) => e.name);
      if (matchedEnh && isEnhancementEligibleForUnit(ds, matchedEnh, selectedDetachments)) {
        const curCount = usedEnhancementCounts.get(matchedEnh.name) || 0;
        const isUpgrade = Boolean(matchedEnh.isUpgrade);
        const consumesSlot = !isUpgrade || curCount === 0;
        const underCountCap = isUpgrade ? curCount < 3 : curCount < 1;
        const underQuota = !consumesSlot || standardEnhancementsUsed < sizeCfg.enhancements;

        if (underCountCap && underQuota) {
          unitEnhancement = matchedEnh;
          usedEnhancementCounts.set(matchedEnh.name, curCount + 1);
          if (consumesSlot) standardEnhancementsUsed += 1;
        }
      }
    } else if (unitEnhancement) {
      const curCount = usedEnhancementCounts.get(unitEnhancement.name) || 0;
      usedEnhancementCounts.set(unitEnhancement.name, curCount + 1);
      if (!unitEnhancement.isUpgrade || curCount === 0) standardEnhancementsUsed += 1;
    }

    const selectedUnit: SelectedUnit = {
      instanceId,
      datasheetId: ds.id,
      name: ds.name,
      cost,
      modelsCount,
      isCharacter: ds.isCharacter,
      isEpicHero: ds.isEpicHero,
      isBattleline: isUnitEffectivelyBattleline(ds, {
        factionId: factionData.faction.id,
        factionName: factionData.faction.name,
        detachments: selectedDetachments
      }),
      isDedicatedTransport: ds.isDedicatedTransport,
      isLeader: ds.isLeader,
      isSupport: ds.isSupport,
      isWarlord: Boolean(uDirective.isWarlord),
      enhancement: unitEnhancement,
      selectedOptions,
      datasheet: ds
    };

    instantiatedUnits.push(selectedUnit);

    if (uDirective.attachedTo && (ds.isLeader || ds.isSupport || isRetinueUnit(ds))) {
      attachedMapping.push({
        leaderInstanceId: instanceId,
        bodyguardName: uDirective.attachedTo
      });
    }
  }

  // 4. Resolve Leader, Support & Retinue attachments (11e Dual-Attachment Architecture)
  const tryAttachUnitToBodyguard = (attUnit: SelectedUnit, bgUnit: SelectedUnit): boolean => {
    if (attUnit.instanceId === bgUnit.instanceId || attUnit.attachedToBodyguardId) return false;
    if (isRetinueUnit(attUnit)) {
      if (bgUnit.attachedRetinueId) return false;
      if (!canRetinueAttachToBodyguard(attUnit, bgUnit, instantiatedUnits)) return false;
      bgUnit.attachedRetinueId = attUnit.instanceId;
      attUnit.attachedToBodyguardId = bgUnit.instanceId;
      return true;
    }
    if (attUnit.isSupport && !attUnit.isLeader) {
      if (bgUnit.attachedSupportId) return false;
      if (!canUnitLeadBodyguard(attUnit, bgUnit)) return false;
      bgUnit.attachedSupportId = attUnit.instanceId;
      attUnit.attachedToBodyguardId = bgUnit.instanceId;
      return true;
    }
    if (attUnit.isLeader) {
      if (!bgUnit.attachedLeaderId && canUnitLeadBodyguard(attUnit, bgUnit)) {
        bgUnit.attachedLeaderId = attUnit.instanceId;
        attUnit.attachedToBodyguardId = bgUnit.instanceId;
        return true;
      }
      if (attUnit.isSupport && !bgUnit.attachedSupportId && canUnitLeadBodyguard(attUnit, bgUnit)) {
        bgUnit.attachedSupportId = attUnit.instanceId;
        attUnit.attachedToBodyguardId = bgUnit.instanceId;
        return true;
      }
    }
    return false;
  };

  for (const { leaderInstanceId, bodyguardName } of attachedMapping) {
    const attUnit = instantiatedUnits.find((u) => u.instanceId === leaderInstanceId);
    if (!attUnit || attUnit.attachedToBodyguardId) continue;

    const cleanTarget = normalizeName(bodyguardName);
    const cleanTargetSingular = cleanTarget.replace(/s$/, '');

    // Sort candidates: exact name match first, then containment
    const matchingBodyguards = instantiatedUnits
      .filter((u) => {
        if (u.instanceId === attUnit.instanceId) return false;
        const uNorm = normalizeName(u.name);
        return (
          uNorm === cleanTarget ||
          uNorm.replace(/s$/, '') === cleanTargetSingular ||
          uNorm.includes(cleanTarget) ||
          cleanTarget.includes(uNorm)
        );
      })
      .sort((a, b) => {
        const aExact = normalizeName(a.name) === cleanTarget ? 0 : 1;
        const bExact = normalizeName(b.name) === cleanTarget ? 0 : 1;
        return aExact - bExact;
      });

    for (const bg of matchingBodyguards) {
      if (tryAttachUnitToBodyguard(attUnit, bg)) break;
    }
  }

  // Ensure every SUPPORT unit is attached to an eligible Bodyguard (11e mandatory rule)
  for (let i = instantiatedUnits.length - 1; i >= 0; i--) {
    const u = instantiatedUnits[i];
    if (u.isSupport && !u.attachedToBodyguardId) {
      const eligibleBg = instantiatedUnits.find(
        (bg) => bg.instanceId !== u.instanceId && !bg.attachedSupportId && canUnitLeadBodyguard(u, bg)
      );
      if (eligibleBg) {
        tryAttachUnitToBodyguard(u, eligibleBg);
      } else {
        // Cannot field an unattached SUPPORT unit in 11th Edition
        instantiatedUnits.splice(i, 1);
      }
    }
  }

  // Ensure no attached unit carries >1 Enhancement/Upgrade total
  for (const u of instantiatedUnits) {
    if (u.attachedToBodyguardId && u.enhancement) {
      const bg = instantiatedUnits.find((x) => x.instanceId === u.attachedToBodyguardId);
      if (bg && bg.enhancement) {
        // Keep the character's enhancement unless the bodyguard's is mandatory
        if (bg.enhancement.isMandatory && !u.enhancement.isMandatory) {
          u.enhancement = undefined;
        } else {
          bg.enhancement = undefined;
        }
      }
    }
  }

  // 5. Ensure exactly one valid Warlord (respecting Supreme Commander)
  const supremeCmdr = instantiatedUnits.find(
    (u) => u.isCharacter && hasUnitAbility(u.datasheet, 'Supreme Commander')
  );
  if (supremeCmdr) {
    for (const u of instantiatedUnits) {
      u.isWarlord = u.instanceId === supremeCmdr.instanceId;
    }
  } else {
    const warlordCount = instantiatedUnits.filter((u) => u.isWarlord && u.isCharacter).length;
    if (warlordCount === 0) {
      for (const u of instantiatedUnits) u.isWarlord = false;
      const firstChar = instantiatedUnits.find((u) => u.isCharacter);
      if (firstChar) firstChar.isWarlord = true;
    } else if (warlordCount > 1) {
      let keptFirst = false;
      for (const u of instantiatedUnits) {
        if (u.isWarlord && u.isCharacter) {
          if (!keptFirst) keptFirst = true;
          else u.isWarlord = false;
        } else {
          u.isWarlord = false;
        }
      }
    }
  }

  return {
    id: `roster-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: plan.rosterName || `${factionData.faction.name} Army`,
    factionId: factionData.faction.id,
    factionName: currentFaction?.name || factionData.faction.name,
    superFaction: currentFaction?.superFaction || factionData.faction.superFaction || 'Imperium',
    subFactionId: currentFaction?.isSubFaction ? currentFaction.id : null,
    subFactionName: currentFaction?.isSubFaction ? currentFaction.name : null,
    battleSize: finalBattleSize,
    detachments: selectedDetachments,
    forceDisposition: chosenDisposition,
    units: instantiatedUnits,
    notes: plan.summary || undefined,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function unlinkUnit(unit: SelectedUnit, units: SelectedUnit[]): void {
  if (unit.attachedToBodyguardId) {
    const bg = units.find((u) => u.instanceId === unit.attachedToBodyguardId);
    if (bg) {
      if (bg.attachedLeaderId === unit.instanceId) bg.attachedLeaderId = undefined;
      if (bg.attachedSupportId === unit.instanceId) bg.attachedSupportId = undefined;
      if (bg.attachedRetinueId === unit.instanceId) bg.attachedRetinueId = undefined;
    }
    unit.attachedToBodyguardId = undefined;
  }
  for (const other of units) {
    if (other.attachedToBodyguardId === unit.instanceId) {
      other.attachedToBodyguardId = undefined;
    }
  }
}

// Deterministic cleanup so the generated roster never exceeds points or leaves illegalities
function repairRosterToLegal(roster: ArmyRoster): ArmyRoster {
  const units = [...roster.units];

  // Ensure no unattached Support units remain
  for (let i = units.length - 1; i >= 0; i--) {
    if (units[i].isSupport && !units[i].attachedToBodyguardId) {
      unlinkUnit(units[i], units);
      units.splice(i, 1);
    }
  }

  let validation = validateClientRoster({ ...roster, units });

  // Trim over-points safely
  let guard = 0;
  while (validation.totalPoints > validation.pointsLimit && units.length > 1 && guard < 30) {
    guard++;

    // 1. Drop non-mandatory enhancements first (starting from last unit)
    const enhIdx = [...units]
      .reverse()
      .findIndex((u) => u.enhancement && !u.enhancement.isMandatory);
    if (enhIdx !== -1) {
      const target = units[units.length - 1 - enhIdx];
      target.enhancement = undefined;
      validation = validateClientRoster({ ...roster, units });
      continue;
    }

    // 2. Reduce squad size on a unit that is above minModels
    const oversizedIdx = [...units]
      .reverse()
      .findIndex((u) => u.modelsCount > (u.datasheet.minModels || 1));
    if (oversizedIdx !== -1) {
      const target = units[units.length - 1 - oversizedIdx];
      const minM = target.datasheet.minModels || 1;
      target.modelsCount = minM;
      target.cost = getUnitBaseCostForModelCount(target.datasheet, minM);
      target.selectedOptions =
        clampSelectedOptionsForModelCount(target.datasheet, target.selectedOptions, minM)
          .selectedOptions || target.selectedOptions;
      validation = validateClientRoster({ ...roster, units });
      continue;
    }

    // 3. Remove the cheapest/last non-warlord unit (preferring non-bodyguard units)
    let dropIdx = -1;
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i];
      if (!u.isWarlord && !u.attachedLeaderId && !u.attachedSupportId) {
        dropIdx = i;
        break;
      }
    }
    if (dropIdx === -1) {
      for (let i = units.length - 1; i >= 0; i--) {
        if (!units[i].isWarlord) {
          dropIdx = i;
          break;
        }
      }
    }
    if (dropIdx === -1) break;

    const removed = units[dropIdx];
    const attachedSupportId = removed.attachedSupportId;
    unlinkUnit(removed, units);
    units.splice(dropIdx, 1);

    // If removing a bodyguard orphaned a Support unit, re-attach or drop it
    if (attachedSupportId) {
      const supIdx = units.findIndex((u) => u.instanceId === attachedSupportId);
      if (supIdx !== -1) {
        const sup = units[supIdx];
        const newBg = units.find(
          (bg) => bg.instanceId !== sup.instanceId && !bg.attachedSupportId && canUnitLeadBodyguard(sup, bg)
        );
        if (newBg) {
          newBg.attachedSupportId = sup.instanceId;
          sup.attachedToBodyguardId = newBg.instanceId;
        } else {
          units.splice(supIdx, 1);
        }
      }
    }

    validation = validateClientRoster({ ...roster, units });
  }

  return {
    ...roster,
    units,
    updatedAt: new Date().toISOString()
  };
}

// 5. Full Pipeline: Generate -> Hydrate -> Validate -> AI Self-Correct if needed -> Deterministic Repair
export async function generateValidatedRoster(
  userPrompt: string,
  factionData: FactionDetail,
  factionsIndex: FactionSummary[],
  preferredBattleSize?: BattleSize,
  onlyOwnedModels?: boolean,
  onStatus?: (msg: string) => void
): Promise<{ roster: ArmyRoster; validation: ValidationResult; plan: AiRosterPlan }> {
  onStatus?.('Consulting 11th Edition rules, stratagems & tournament meta...');
  let plan = await generateRosterPlan(userPrompt, factionData, preferredBattleSize, onlyOwnedModels);

  onStatus?.('Assembling roster, Force Disposition, attachments & wargear...');
  let roster = buildRosterFromPlan(plan, factionData, factionsIndex, onlyOwnedModels);
  let validation = validateClientRoster(roster);

  const needsRefinement =
    !validation.isValid ||
    validation.totalPoints > validation.pointsLimit ||
    (!onlyOwnedModels && validation.totalPoints < validation.pointsLimit - 120);

  if (needsRefinement) {
    onStatus?.(
      `Refining roster (${validation.totalPoints}/${validation.pointsLimit} pts, ${validation.errorsCount} rule issue${validation.errorsCount === 1 ? '' : 's'})...`
    );

    try {
      const ctx = buildFactionPromptContext(
        userPrompt,
        factionData,
        plan.battleSize || 'strike-force',
        onlyOwnedModels
      );
      const issueLines = validation.issues
        .filter((i) => i.severity === 'error')
        .map((i) => `- [${i.title}] ${i.message}`)
        .join('\n');

      const currentUnitsBreakdown = roster.units
        .map((u) => {
          const pts = getUnitTotalPts(u, roster.units);
          return `- ${u.name} (${u.modelsCount}m, ${pts} pts${u.enhancement ? `, Enh: ${u.enhancement.name}` : ''})`;
        })
        .join('\n');

      const repairPrompt = `Your previous 11th Edition roster plan needs adjustment to be 100% tournament-legal and tightly budgeted.

USER REQUEST: "${userPrompt}"
CURRENT POINTS: ${validation.totalPoints} / ${validation.pointsLimit} pts (Target: ${validation.pointsLimit - 40} to ${validation.pointsLimit} pts, NEVER over ${validation.pointsLimit})
CURRENT DP: ${validation.totalDP} / ${validation.dpLimit} DP
CURRENT FORCE DISPOSITION: ${roster.forceDisposition || 'None'}

CURRENT ROSTER UNITS:
${currentUnitsBreakdown}

VALIDATION ERRORS TO FIX:
${issueLines || 'None — just adjust unit counts/units so total points are tightly within target range.'}

PREVIOUS JSON PLAN:
${JSON.stringify(plan, null, 2)}

AVAILABLE CATALOGUE DETACHMENTS (exact names & DP):
${JSON.stringify(
  ctx.detachmentsList.map((d) => ({
    name: d.name,
    dpCost: d.dpCost,
    unlockedDispositions: d.unlockedDispositions,
    exclusiveTags: d.exclusiveTags,
    enhancements: d.enhancements?.map((e) => `${e.name} (${e.pts}pts, ${e.kind})`)
  }))
)}

AVAILABLE CATALOGUE UNITS (exact names & current points):
${JSON.stringify(
  ctx.unitsList.map((u) => ({
    name: u.name,
    pts: u.pts,
    minM: u.minM,
    maxM: u.maxM,
    tiers: u.tiers,
    dupPenalty: u.dupPenalty,
    isCharacter: u.isCharacter,
    isEpicHero: u.isEpicHero,
    isBattleline: u.isBattleline,
    isLeader: u.isLeader,
    isSupport: u.isSupport,
    canLead: u.canLead,
    maxOwnedModels: u.maxOwnedModels
  }))
)}

Return the corrected, strictly valid JSON roster plan using the exact same JSON schema.`;

      const refinedJson = await callGemini(repairPrompt, {
        systemInstruction:
          'You are a strict Warhammer 40,000 11th Edition roster validator and optimizer. Output ONLY valid JSON fixing all listed rule errors and fitting points cleanly under the budget.',
        json: true,
        temperature: 0.15
      });

      const refinedPlan: AiRosterPlan = JSON.parse(refinedJson);
      refinedPlan.factionId = factionData.faction.id;
      refinedPlan.battleSize = plan.battleSize;
      const refinedRoster = buildRosterFromPlan(refinedPlan, factionData, factionsIndex, onlyOwnedModels);
      const refinedValidation = validateClientRoster(refinedRoster);

      // Accept refined roster if it fixes errors or improves points fit without introducing errors
      const improvedValidity = refinedValidation.errorsCount < validation.errorsCount;
      const bothValidBetterPts =
        refinedValidation.errorsCount <= validation.errorsCount &&
        refinedValidation.totalPoints <= refinedValidation.pointsLimit &&
        (validation.totalPoints > validation.pointsLimit ||
          Math.abs(refinedValidation.pointsLimit - refinedValidation.totalPoints) <
            Math.abs(validation.pointsLimit - validation.totalPoints));

      if (improvedValidity || bothValidBetterPts) {
        plan = refinedPlan;
        roster = refinedRoster;
        validation = refinedValidation;
      }
    } catch (refineErr) {
      console.warn('AI refinement pass skipped:', refineErr);
    }
  }

  onStatus?.('Finalizing validation & leader attachments...');
  roster = repairRosterToLegal(roster);
  validation = validateClientRoster(roster);

  return { roster, validation, plan };
}
