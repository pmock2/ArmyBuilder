import { ArmyRoster, getUnitTotalPts } from '../types/roster';
import { FactionDetail } from '../types/faction';
import { getDetachmentStratagems } from '../data/stratagems';
import { callGemini } from './geminiService';
import { AiArmyRuleAdjustment, SimSettings, SimulationReport } from '../utils/battleSimulator';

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
      `Army Rules (CRITICAL — factor these into tactical analysis & adjustments): ${factionData.armyRules
        .map((r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 900)}`)
        .join(' | ')}`
    );
  }

  if (roster.detachments?.length) {
    lines.push(
      `Detachments: ${roster.detachments
        .map((d) => {
          const rText = (d.rules || [])
            .map((r) => `${r.name}: ${r.description.replace(/\s+/g, ' ').slice(0, 450)}`)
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
    const kwUpper = new Set(
      [...(u.datasheet.keywords || []), ...(u.datasheet.categories || [])].map((k) => k.toUpperCase())
    );
    const canHide = kwUpper.has('INFANTRY') || kwUpper.has('BEASTS') || kwUpper.has('BEAST') || kwUpper.has('SWARM');
    const isVehMon = kwUpper.has('VEHICLE') || kwUpper.has('MONSTER') || kwUpper.has('MOUNTED');
    const deployTag = canHide
      ? 'Can Hide (12"/15" detect)'
      : isVehMon
      ? 'Deploys Out of LoS'
      : 'Standard';
    const hasIndirect = (u.datasheet.rangedWeapons || []).some((w) =>
      /indirect\s+fire/i.test(w.keywords || '')
    );
    const hasDeepStrike =
      kwUpper.has('DEEP STRIKE') ||
      (u.datasheet.abilities || []).some((a) => /\bDeep Strike\b/i.test(`${a.name} ${a.description}`)) ||
      Boolean(u.enhancement && /Mysterious Guardian/i.test(u.enhancement.name));
    const enh = u.enhancement ? ` [Enhancement: ${u.enhancement.name}]` : '';
    const abs = (u.datasheet.abilities || [])
      .filter((a) => a.name && a.description && a.description.length < 260)
      .slice(0, 3)
      .map((a) => a.name)
      .join(', ');
    const extraTags = [
      deployTag,
      hasDeepStrike ? 'Deep Strike (8" R2/R3)' : '',
      hasIndirect ? 'Indirect Fire' : '',
      abs
    ]
      .filter(Boolean)
      .join(', ');
    lines.push(
      `  - ${u.name} (${u.modelsCount || 1}x, ${pts} pts) [M:${st.M} T:${st.T} Sv:${st.Sv}${st.InSv ? `/${st.InSv}` : ''} W:${st.W}]${enh} {${extraTags}}`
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
      adj.plusOneBsRanged ||
      adj.plusOneWsMelee ||
      adj.plusOneApRanged ||
      adj.plusOneApMelee ||
      adj.plusOneWoundRanged ||
      adj.plusOneWoundMelee ||
      adj.minusOneEnemyToughnessMelee ||
      adj.sustainedHits1Ranged ||
      adj.sustainedHits1Melee ||
      adj.lethalHitsRanged ||
      adj.lethalHitsMelee ||
      adj.armyFnp ||
      adj.armyStealth ||
      adj.regenWoundsPerTurn ||
      adj.advanceAndShootTurn1 ||
      adj.advanceAndChargeTurn2 ||
      adj.advanceAndShootAllTurns ||
      adj.advanceAndChargeAllTurns ||
      adj.plusChargeRoll ||
      adj.shootWhileHiddenArmy ||
      adj.detectionRangeBonus
  );
}

export async function generateAiMatchupAnalysis(
  rosterA: ArmyRoster,
  rosterB: ArmyRoster,
  report: SimulationReport,
  factionA: FactionDetail | null,
  factionB: FactionDetail | null,
  simSettings?: SimSettings
): Promise<{ analysis: AiMatchupAnalysis; hasNewAdjustments: boolean }> {
  const terrainModeLabel =
    simSettings?.coverMode === 'open'
      ? 'Open Board (no terrain LoS blocking or Hidden)'
      : '11e Ruins Cover (Vehicles/Monsters deploy out of LoS behind Obscuring ruins; Infantry/Beasts/Swarms deploy Hidden in terrain)';

  const systemInstruction = `You are an elite Warhammer 40,000 11th Edition tournament mathhammer analyst and tactician.
You are given two exact 11th Edition army rosters (including their Army Rules, Detachment Rules, and Stratagems) and the verified results of a 4-round Monte Carlo combat simulation between them.

Critical 11th Edition Rules Context you MUST incorporate into your analysis:
1. Hidden Rule (13.09 / 13.11.01): INFANTRY, BEASTS, and SWARM units in terrain are Hidden if they did not make ranged attacks in the current or previous turn (true on Turn 1). Hidden units are only visible within 15" detection range, or 12" if Gone to Ground behind dense terrain. Units will deploy Hidden whenever eligible, and melee/staging units hold fire to stay Hidden until committing. (Only special rules that explicitly state attacks do not prevent being hidden keep Hidden after shooting.)
2. Out-of-LoS Deployment & Obscuring (13.10): VEHICLE, MONSTER, and MOUNTED units cannot be Hidden and deploy completely behind Obscuring terrain ruins on Round 1 (blocking cross-table LoS), staging behind midfield cover on Turn 1 rather than exposing themselves to full-army alpha strikes until Turn 2+ trades.
3. Deep Strike Reserves (11e — >8" Arrival): Both armies can deploy eligible Deep Strike units in Reserves (up to 50% points/units) to avoid Round 1 fire and drop in Round 2 or Round 3 more than 8" from enemy models (giving an 8" charge roll and putting 18" Melta/Rapid Fire guns in half-range).
4. Benefit of Cover (13.08 & 24.33): Worsens the attacking ranged BS characteristic by 1 (NOT +1 armor save). Stealth grants Benefit of Cover and cannot be bypassed by [IGNORES COVER] (v1.7).
5. Army Rules & Detachment Rules: Explicitly account for BOTH armies' Army Rules (e.g. Combat Doctrines, Waaagh! Riled Up 5++/Assault/Adv+Charge, Reanimation Protocols, For The Greater Good, Nurgle's Gift, Blessings of Khorne, Dark Pacts, Martial Ka'tah, Doctrina Imperatives, Voice of Command, Battle Focus, Power from Pain, Code Chivalric, etc.) and Detachment Rules in your verdict, breakpoints, and playbooks.

Never invent units or rules that are not in the provided rosters/detachments. Reference the actual simulated win percentages, range brackets, and top MVP units cleanly.
Return strictly valid JSON matching the requested schema.`;

  const deploymentLabel =
    report.deploymentMode === 'both'
      ? 'Both Short Edge (28" Long Board) & Long Edge (18" Short Board) averaged'
      : report.deploymentMode === 'long_edge'
      ? 'Long Edge Deployment (18" Gap, Short Board)'
      : 'Short Edge Deployment (28" Gap, Long Board)';

  const deploymentBreakdownText =
    report.deploymentBreakdown && report.deploymentBreakdown.length > 0
      ? report.deploymentBreakdown
          .map(
            (d) =>
              `  * ${d.label} (${d.gap}" Gap): ${report.armyAName} ${d.winA}% vs ${report.armyBName} ${d.winB}%`
          )
          .join('\n')
      : '';

  const prompt = `Battlefield Setup: ${terrainModeLabel} | Deployment: ${deploymentLabel} | Smart Transports/Reserves: ${simSettings?.smartTactics !== false ? 'On' : 'Off'}

${summarizeRosterForSimAi('ARMY A', rosterA, factionA, report.armyADetectedRules)}

${summarizeRosterForSimAi('ARMY B', rosterB, factionB, report.armyBDetectedRules)}

=== MONTE CARLO SIMULATION RESULTS (4 BATTLE ROUNDS) ===
- Overall Win Rate (50/50 Roll-Off): ${report.armyAName} ${report.overallWinA}% vs ${report.armyBName} ${report.overallWinB}% (Draw/Close: ${report.overallDraw}%)
${deploymentBreakdownText ? `- Win Rate by Board Deployment:\n${deploymentBreakdownText}\n` : ''}- If ${report.armyAName} Goes First: ${report.armyAName} wins ${report.aFirstWinA}% (End R2 Avg Alive: A ${report.trajectoryAFirst[1]?.aPtsLeft ?? 0} pts vs B ${report.trajectoryAFirst[1]?.bPtsLeft ?? 0} pts)
- If ${report.armyBName} Goes First: ${report.armyBName} wins ${report.bFirstWinB}% (${report.armyAName} wins ${report.bFirstWinA}%; End R2 Avg Alive: A ${report.trajectoryBFirst[1]?.aPtsLeft ?? 0} pts vs B ${report.trajectoryBFirst[1]?.bPtsLeft ?? 0} pts)
- First-Turn Roll-Off Swing: ${report.firstTurnSwing}%
- Range Bracket Expected Alpha Damage (Open-LoS Output Benchmark):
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
  "headlineVerdict": "1-2 crisp sentences summarizing who is favored, why (including Army Rules and 11e Hidden/LoS staging), and how big the going-first vs going-second swing is.",
  "keyBreakpointsAndRules": [
    "3 to 4 concise, high-signal bullets naming specific weapon S vs T breakpoints, Army Rule / Detachment interactions, 11e Hidden (12\"/15\" detection) or Out-of-LoS staging edges, and invuln/melee gaps between these exact two lists."
  ],
  "armyAPlaybook": {
    "goingFirst": "1-2 sentences on Turn 1-2 staging out of LoS / using Hidden (12\" Gone to Ground), Army Rule timing, and closing distance when going first.",
    "goingSecond": "1-2 sentences on deploying Vehicles out of LoS, keeping Infantry Hidden, and using reserves/transports/Army Rules to counter-punch when going second.",
    "bestStratagems": ["Top 2 specific Core or Detachment stratagems for Army A in this matchup and who to use them on"],
    "priorityTargets": "Top 1-2 enemy units Army A must neutralize first and why"
  },
  "armyBPlaybook": {
    "goingFirst": "1-2 sentences on Turn 1-2 staging, Hidden/LoS usage, and Army Rule timing when going first.",
    "goingSecond": "1-2 sentences on surviving Turn 1 via out-of-LoS deployment, Hidden units, reserves, and counter-punching when going second.",
    "bestStratagems": ["Top 2 specific Core or Detachment stratagems for Army B in this matchup and who to use them on"],
    "priorityTargets": "Top 1-2 enemy units Army B must neutralize first and why"
  },
  "ruleAdjustments": {
    "armyA": {},
    "armyB": {}
  }
}

IMPORTANT on "ruleAdjustments": ONLY set boolean/number fields inside ruleAdjustments.armyA or ruleAdjustments.armyB if an army has an active army-wide Army Rule or Detachment Rule NOT ALREADY listed in "Already Modeled by Monte Carlo Engine" (allowed optional keys: rerollHitOnes, rerollWoundOnes, rerollOneHit, rerollOneWound, plusOneHitRanged, plusOneHitMelee, plusOneBsRanged, plusOneWsMelee, plusOneApRanged, plusOneApMelee, plusOneWoundRanged, plusOneWoundMelee, minusOneEnemyToughnessMelee, sustainedHits1Ranged, sustainedHits1Melee, lethalHitsRanged, lethalHitsMelee, armyFnp, armyStealth, regenWoundsPerTurn, advanceAndShootTurn1, advanceAndChargeTurn2, advanceAndShootAllTurns, advanceAndChargeAllTurns, plusChargeRoll, shootWhileHiddenArmy, detectionRangeBonus, appliedRuleLabels: string[]). Otherwise leave armyA and armyB as empty objects {}.`;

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
