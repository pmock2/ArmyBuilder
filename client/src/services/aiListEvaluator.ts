import {
  ArmyRoster,
  SelectedUnit,
  ValidationResult,
  getUnitRole,
  getUnitTotalPts,
  getUnitPerModelCount
} from '../types/roster';
import { FactionDetail } from '../types/faction';
import { callGemini } from './geminiService';
import { loadKeywordsCompendium } from './rulesSearchService';

interface MetaFactionEntry {
  factionName: string;
  podiumCount: number;
  firstPlaceCount: number;
  topDetachments: { name: string; count: number }[];
  topDetachmentCombos?: { name: string; count: number }[];
  topForceDispositions?: { name: string; count: number }[];
}

interface MetaSnapshot {
  totalPodiumListsAnalyzed?: number;
  factions?: Record<string, MetaFactionEntry>;
}

let cachedMeta: MetaSnapshot | null | undefined;

const CODEX_SM_FALLBACK_IDS = [
  'imperium-ultramarines',
  'imperium-salamanders',
  'imperium-raven-guard',
  'imperium-imperial-fists',
  'imperium-iron-hands',
  'imperium-white-scars'
];

async function getMetaFactionSummary(factionId: string): Promise<string> {
  if (cachedMeta === undefined) {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}data/meta_snapshot.json`);
      cachedMeta = res.ok ? await res.json() : null;
    } catch {
      cachedMeta = null;
    }
  }
  let entry = cachedMeta?.factions?.[factionId];
  let isFallback = false;
  if (!entry && (factionId === 'imperium-space-marines' || CODEX_SM_FALLBACK_IDS.includes(factionId))) {
    const firstSib = CODEX_SM_FALLBACK_IDS.map((id) => cachedMeta?.factions?.[id]).find(Boolean);
    if (firstSib) {
      entry = firstSib;
      isFallback = true;
    }
  }
  if (!entry) return '';
  const topDets = (entry.topDetachments || [])
    .slice(0, 4)
    .map((d) => `${d.name} (${d.count})`)
    .join(', ');
  const topCombos = (entry.topDetachmentCombos || [])
    .slice(0, 2)
    .map((c) => `${c.name} (${c.count})`)
    .join(', ');
  const topDisps = (entry.topForceDispositions || [])
    .slice(0, 3)
    .map((d) => `${d.name} (${d.count})`)
    .join(', ');
  return `Tournament Meta Snapshot for ${isFallback ? 'Codex Space Marines' : entry.factionName}: ${entry.podiumCount} podium finishes (${entry.firstPlaceCount} 1st places)${topDets ? `; top detachments: ${topDets}` : ''}${topCombos ? `; winning combos: ${topCombos}` : ''}${topDisps ? `; top Force Dispositions: ${topDisps}` : ''}.`;
}

function summarizeSelectedWargear(u: SelectedUnit): string[] {
  const chosen: string[] = [];
  const perModelCount = getUnitPerModelCount(u.datasheet, u.modelsCount, u.selectedOptions);
  const wargearGroups = u.datasheet.wargearGroups || [];
  const resolveSelected = (groupId: string, defaultIds: string[]) =>
    u.selectedOptions && u.selectedOptions[groupId] !== undefined
      ? u.selectedOptions[groupId]
      : defaultIds || [];
  for (const g of wargearGroups) {
    let requiredMult = 1;
    if (g.requiresOption) {
      const reqGroup = wargearGroups.find((wg) => wg.id === g.requiresOption!.groupId);
      const reqSel = reqGroup ? resolveSelected(reqGroup.id, reqGroup.defaultOptionIds) : [];
      requiredMult = reqSel.filter((id) => id === g.requiresOption!.optionId).length;
      if (requiredMult === 0) continue;
    }
    const modelMult = g.perModel && !g.requiresOption ? perModelCount : 1;
    const ids = resolveSelected(g.id, g.defaultOptionIds);
    if (!ids || ids.length === 0) continue;
    const counts = new Map<string, number>();
    for (const id of ids) {
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    for (const [id, count] of counts.entries()) {
      const opt = g.options.find((o) => o.id === id);
      if (!opt) continue;
      const effectiveCount = count * requiredMult * modelMult;
      const ptsStr = opt.pts && opt.pts > 0 ? ` (+${opt.pts * effectiveCount} pts)` : '';
      chosen.push(`${effectiveCount > 1 ? `${effectiveCount}x ` : ''}${opt.name}${ptsStr}`);
    }
  }
  return chosen;
}

function buildRosterSummaryForAi(
  roster: ArmyRoster,
  validation: ValidationResult,
  factionData?: FactionDetail | null
): string {
  const lines: string[] = [];
  lines.push(`Roster: ${roster.name}`);
  lines.push(
    `Faction: ${roster.subFactionName && roster.subFactionName !== roster.factionName ? `${roster.factionName} (${roster.subFactionName})` : roster.factionName}`
  );
  lines.push(`Battle Size: ${roster.battleSize} | Points: ${validation.totalPoints}/${validation.pointsLimit} | Detachment Points: ${validation.totalDP}/${validation.dpLimit}`);

  if (factionData?.armyRules && factionData.armyRules.length > 0) {
    lines.push(
      `Army Rules: ${factionData.armyRules
        .map((r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 650)}`)
        .join(' | ')}`
    );
  }

  if (roster.detachments.length > 0) {
    lines.push(
      `Detachments: ${roster.detachments
        .map((d) => {
          const rulesText = (d.rules || []).map((r) => `${r.name}: ${r.description}`).join(' | ');
          return `${d.name} (${d.dpCost} DP)${rulesText ? ` [${rulesText}]` : ''}`;
        })
        .join('; ')}`
    );
  } else {
    lines.push('Detachments: None selected');
  }

  if (roster.forceDisposition) {
    lines.push(`Force Disposition: ${roster.forceDisposition}`);
  }

  if (validation.issues.length > 0) {
    lines.push(
      `Current Validator Issues: ${validation.issues
        .map((i) => `[${i.severity.toUpperCase()}] ${i.message}`)
        .join(' | ')}`
    );
  }

  lines.push('\nUnits:');
  for (const u of roster.units) {
    const pts = getUnitTotalPts(u, roster.units);
    const role = getUnitRole(u, roster);
    const flags: string[] = [];
    if (u.isWarlord) flags.push('WARLORD');
    if (u.enhancement) flags.push(`Enhancement: ${u.enhancement.name} (+${u.enhancement.pts} pts)`);
    if (u.attachedToBodyguardId) {
      const target = roster.units.find((x) => x.instanceId === u.attachedToBodyguardId);
      if (target) flags.push(`Attached to: ${target.name}`);
    }
    if (u.attachedLeaderId) {
      const leader = roster.units.find((x) => x.instanceId === u.attachedLeaderId);
      if (leader) flags.push(`Led by: ${leader.name}`);
    }
    if (u.attachedSupportId) {
      const sup = roster.units.find((x) => x.instanceId === u.attachedSupportId);
      if (sup) flags.push(`Support: ${sup.name}`);
    }

    const wargear = summarizeSelectedWargear(u);
    const abs = (u.datasheet.abilities || [])
      .filter((a) => !['leader', 'support'].includes(a.name.toLowerCase()))
      .slice(0, 4)
      .map((a) => a.name);

    lines.push(
      `- [${role}] ${u.name} (${u.modelsCount} models, ${pts} pts)${flags.length ? ` | ${flags.join(', ')}` : ''}${wargear.length ? ` | Loadout: ${wargear.join(', ')}` : ''}${abs.length ? ` | Key Abilities: ${abs.join(', ')}` : ''}`
    );
  }

  return lines.join('\n');
}

export async function evaluateRosterWithAi(
  roster: ArmyRoster,
  validation: ValidationResult,
  factionData?: FactionDetail | null,
  customFocus?: string
): Promise<string> {
  const rosterSummary = buildRosterSummaryForAi(roster, validation, factionData);
  const metaSummary = await getMetaFactionSummary(roster.factionId);

  let hasKeywordsCompendium = false;
  try {
    const kws = await loadKeywordsCompendium();
    hasKeywordsCompendium = kws.length > 0;
  } catch {
    // Non-fatal
  }

  const keywordsHint = `Note: This roster is built for Warhammer 40,000 11th Edition (Detachment Points, Force Dispositions, multiple Detachments within DP limit; Hidden rule for INFANTRY/BEASTS/SWARM in terrain with 15" detection / 12" Gone to Ground; Obscuring terrain for deploying Vehicles/Monsters out of LoS; Benefit of Cover worsens BS by 1; Stealth grants Benefit of Cover).${
    hasKeywordsCompendium ? ' Core 11e keyword interactions apply.' : ''
  }`;

  const systemInstruction = `You are a veteran Warhammer 40,000 11th Edition competitive coach and list-building analyst.
Evaluate the user's current army list with concise, high-signal, easy-to-scan Markdown formatting.

Areas you CAN cover (ONLY include the ones genuinely warranted by THIS specific list — skip any section that isn't needed):
- **Overall Verdict** (1 short 1–2 sentence summary of competitiveness/gameplan)
- **Strengths & Weaknesses** (anti-tank vs anti-infantry, durability, scoring, screening, mobility, Hidden/terrain play)
- **Competitiveness** (casual vs tuned vs GT-ready pacing and meta fit)
- **Synergies** (Army Rule & detachment interactions, Leader/Support pairings, Force Disposition, enhancement/weapon combos)
- **Potential Issues** (unattached Leaders/Characters without bodyguards, illegalities, wasted points, matchup traps)
- **Suggestions** (concrete trims, swaps, attachments, or wargear tweaks)

Strict Formatting & Length Rules:
- Keep the entire response concise (~180–320 words max). Never write long paragraphs.
- Start directly with the evaluation (no conversational intro like "Here is an evaluation...").
- Separate topics using \`### Heading\` headings (with a blank line before and after each heading).
- Under each heading, use 2–4 short \`- \` bullet points. Lead each bullet with \`**Short Label:**\` followed by 1 crisp sentence referencing exact unit names/points from the roster.
- Never invent units or rules that are not in the roster context or 11th Edition framework.`;

  const promptParts = [
    keywordsHint,
    metaSummary,
    rosterSummary,
    customFocus?.trim()
      ? `\nAdditional evaluation focus from player: "${customFocus.trim()}"`
      : ''
  ].filter(Boolean);

  return await callGemini(promptParts.join('\n\n'), {
    systemInstruction,
    temperature: 0.35
  });
}

