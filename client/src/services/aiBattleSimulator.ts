import { ArmyRoster, getUnitTotalPts } from '../types/roster';
import { FactionDetail } from '../types/faction';
import { getDetachmentStratagems } from '../data/stratagems';
import { callGemini } from './geminiService';
import { AiArmyRuleAdjustment, SimulationReport } from '../utils/battleSimulator';

export interface AiSidePlaybook {
  goingFirst: string;
  goingSecond: string;
  bestStratagems: string[];
  priorityTargets: string;
}

export interface AiMatchupAnalysis {
  headlineVerdict: string;
  keyBreakpointsAndRules: string[];
  armyAPlaybook: AiSidePlaybook;
  armyBPlaybook: AiSidePlaybook;
  ruleAdjustments?: {
    armyA?: AiArmyRuleAdjustment;
    armyB?: AiArmyRuleAdjustment;
  };
}

const factionCache = new Map<string, FactionDetail | null>();

export async function fetchFactionDetailCached(factionId: string): Promise<FactionDetail | null> {
  if (!factionId) return null;
  if (factionCache.has(factionId)) return factionCache.get(factionId) || null;

  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/factions/${factionId}.json`);
    if (res.ok) {
      const data: FactionDetail = await res.json();
      factionCache.set(factionId, data);
      return data;
    }
  } catch {
    // ignore and try API fallback
  }

  try {
    const apiRes = await fetch(`/api/factions/${factionId}`);
    if (apiRes.ok) {
      const data: FactionDetail = await apiRes.json();
      factionCache.set(factionId, data);
      return data;
    }
  } catch {
    // ignore
  }

  factionCache.set(factionId, null);
  return null;
}

function summarizeRosterForSimAi(
  label: string,
  roster: ArmyRoster,
  factionData: FactionDetail | null,
  detectedRules: string[]
): string {
  const lines: string[] = [];
  const fLabel =
    roster.subFactionName && roster.subFactionName !== roster.factionName
      ? `${roster.factionName} (${roster.subFactionName})`
      : roster.factionName;

  lines.push(`=== ${label}: ${roster.name} [${fLabel}] ===`);

  if (factionData?.armyRules?.length) {
    lines.push(
      `Army Rules: ${factionData.armyRules
        .map((r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 320)}`)
        .join(' | ')}`
    );
  }

  if (roster.detachments?.length) {
    lines.push(
      `Detachments: ${roster.detachments
        .map((d) => {
          const rText = (d.rules || [])
            .map((r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 260)}`)
            .join('; ');
          return `${d.name} (${d.dpCost} DP)${rText ? ` [${rText}]` : ''}`;
        })
        .join(' | ')}`
    );

    const detStrats = getDetachmentStratagems(roster.detachments);
    const stratSummaries = detStrats
      .flatMap((ds) =>
        ds.stratagems.slice(0, 4).map((s) => `${s.name} (${s.cp}CP, ${s.phase}): ${s.description.replace(/\s+/g, ' ').slice(0, 180)}`)
      )
      .slice(0, 8);
    if (stratSummaries.length) {
      lines.push(`Detachment Stratagems: ${stratSummaries.join(' || ')}`);
    }
  }

  lines.push(`Already Modeled by Monte Carlo Engine: ${detectedRules.length ? detectedRules.join(', ') : 'Core Datasheet Stats & Weapon Keywords'}`);
  lines.push('Units:');
  for (const u of roster.units || []) {
    const pts = getUnitTotalPts(u);
    const st = u.datasheet.stats;
    const enh = u.enhancement ? ` [Enhancement: ${u.enhancement.name}]` : '';
    const abs = (u.datasheet.abilities || [])
      .filter((a) => a.name && a.description && a.description.length < 260)
      .slice(0, 3)
      .map((a) => a.name)
      .join(', ');
    lines.push(
      `  - ${u.name} (${u.modelsCount || 1}x, ${pts} pts) [M:${st.M} T:${st.T} Sv:${st.Sv}${st.InSv ? `/${st.InSv}` : ''} W:${st.W}]${enh}${abs ? ` {${abs}}` : ''}`
    );
  }
  return lines.join('\n');
}

function hasNonEmptyAdjustment(adj?: AiArmyRuleAdjustment): boolean {
  if (!adj) return false;
  return Boolean(
    adj.rerollHitOnes ||
      adj.rerollWoundOnes ||
      adj.rerollOneHit ||
      adj.rerollOneWound ||
      adj.plusOneHitRanged ||
      adj.plusOneHitMelee ||
      adj.plusOneWoundRanged ||
      adj.plusOneWoundMelee ||
      adj.sustainedHits1Ranged ||
      adj.sustainedHits1Melee ||
      adj.lethalHitsRanged ||
      adj.lethalHitsMelee ||
      adj.armyFnp ||
      adj.regenWoundsPerTurn ||
      adj.advanceAndShootTurn1 ||
      adj.advanceAndChargeTurn2
  );
}

export async function generateAiMatchupAnalysis(
  rosterA: ArmyRoster,
  rosterB: ArmyRoster,
  report: SimulationReport,
  factionA: FactionDetail | null,
  factionB: FactionDetail | null
): Promise<{ analysis: AiMatchupAnalysis; hasNewAdjustments: boolean }> {
  const systemInstruction = `You are an elite Warhammer 40,000 11th Edition tournament mathhammer analyst and tactician.
You are given two exact 11th Edition army rosters and the verified results of a 4-round Monte Carlo combat simulation between them.
Never invent units or rules that are not in the provided rosters/detachments. Reference the actual simulated win percentages, range brackets, and top MVP units cleanly.
Return strictly valid JSON matching the requested schema.`;

  const prompt = `${summarizeRosterForSimAi('ARMY A', rosterA, factionA, report.armyADetectedRules)}

${summarizeRosterForSimAi('ARMY B', rosterB, factionB, report.armyBDetectedRules)}

=== MONTE CARLO SIMULATION RESULTS (4 BATTLE ROUNDS) ===
- Overall Win Rate (50/50 Roll-Off): ${report.armyAName} ${report.overallWinA}% vs ${report.armyBName} ${report.overallWinB}% (Draw/Close: ${report.overallDraw}%)
- If ${report.armyAName} Goes First: ${report.armyAName} wins ${report.aFirstWinA}% (End R2 Avg Alive: A ${report.trajectoryAFirst[1]?.aPtsLeft ?? 0} pts vs B ${report.trajectoryAFirst[1]?.bPtsLeft ?? 0} pts)
- If ${report.armyBName} Goes First: ${report.armyBName} wins ${report.bFirstWinB}% (${report.armyAName} wins ${report.bFirstWinA}%; End R2 Avg Alive: A ${report.trajectoryBFirst[1]?.aPtsLeft ?? 0} pts vs B ${report.trajectoryBFirst[1]?.bPtsLeft ?? 0} pts)
- First-Turn Roll-Off Swing: ${report.firstTurnSwing}%
- Range Bracket Expected Alpha Damage:
${report.rangeBrackets
  .map(
    (b) =>
      `  * ${b.label}: ${report.armyAName} deals ${b.armyAWounds}W (~${b.armyAPtsKilled} pts) | ${report.armyBName} deals ${b.armyBWounds}W (~${b.armyBPtsKilled} pts)`
  )
  .join('\n')}
- Top ${report.armyAName} MVPs: ${report.mvpA
    .slice(0, 4)
    .map((u) => `${u.name} (${u.avgTotalWoundsDealt}W, ~${u.avgPtsDestroyed} pts killed, ${u.roi}x ROI)`)
    .join('; ')}
- Top ${report.armyBName} MVPs: ${report.mvpB
    .slice(0, 4)
    .map((u) => `${u.name} (${u.avgTotalWoundsDealt}W, ~${u.avgPtsDestroyed} pts killed, ${u.roi}x ROI)`)
    .join('; ')}

Return a JSON object with this exact shape:
{
  "headlineVerdict": "1-2 crisp sentences summarizing who is favored, why, and how big the going-first vs going-second swing is.",
  "keyBreakpointsAndRules": [
    "3 to 4 concise, high-signal bullets naming specific weapon S vs T breakpoints, invuln/melee gaps, range mismatches, or rule interactions between these exact two lists."
  ],
  "armyAPlaybook": {
    "goingFirst": "1-2 sentences on Turn 1-2 staging, target priority, and closing distance when going first.",
    "goingSecond": "1-2 sentences on reserves, transports, or screening to survive Turn 1 when going second.",
    "bestStratagems": ["Top 2 specific Core or Detachment stratagems for Army A in this matchup and who to use them on"],
    "priorityTargets": "Top 1-2 enemy units Army A must neutralize first and why"
  },
  "armyBPlaybook": {
    "goingFirst": "1-2 sentences on Turn 1-2 gameplan when going first.",
    "goingSecond": "1-2 sentences on surviving/counter-punching when going second.",
    "bestStratagems": ["Top 2 specific Core or Detachment stratagems for Army B in this matchup and who to use them on"],
    "priorityTargets": "Top 1-2 enemy units Army B must neutralize first and why"
  },
  "ruleAdjustments": {
    "armyA": {},
    "armyB": {}
  }
}

IMPORTANT on "ruleAdjustments": ONLY set boolean/number fields inside ruleAdjustments.armyA or ruleAdjustments.armyB if an army has an active army-wide rule NOT ALREADY listed in "Already Modeled by Monte Carlo Engine" (allowed optional keys: rerollHitOnes, rerollWoundOnes, rerollOneHit, rerollOneWound, plusOneHitRanged, plusOneHitMelee, plusOneWoundRanged, plusOneWoundMelee, sustainedHits1Ranged, sustainedHits1Melee, lethalHitsRanged, lethalHitsMelee, armyFnp, regenWoundsPerTurn, advanceAndShootTurn1, advanceAndChargeTurn2, appliedRuleLabels: string[]). Otherwise leave armyA and armyB as empty objects {}.`;

  const raw = await callGemini(prompt, {
    systemInstruction,
    json: true,
    temperature: 0.25
  });

  let parsed: AiMatchupAnalysis;
  try {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Failed to parse AI tactical analysis response.');
  }

  const hasNewAdjustments =
    hasNonEmptyAdjustment(parsed.ruleAdjustments?.armyA) ||
    hasNonEmptyAdjustment(parsed.ruleAdjustments?.armyB);

  return {
    analysis: parsed,
    hasNewAdjustments
  };
}
