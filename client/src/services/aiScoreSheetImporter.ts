import { callGeminiVision } from './geminiService';
import { MissionDeckData, SavedGame, RoundPlayerScore } from '../types/playNow';
import { normalizeDispositionId } from '../data/missionDeckRules';
import { computeGameTotals } from '../utils/playNowStorage';

interface ExtractedScoreSheet {
  dateIso?: string | null;
  deployment?: string | null;
  goesFirst?: 'player' | 'opponent' | null;
  player: {
    name?: string;
    faction?: string;
    detachment?: string;
    disposition?: string;
    primaryMission?: string;
    battleReady?: boolean;
  };
  opponent: {
    name?: string;
    faction?: string;
    detachment?: string;
    disposition?: string;
    primaryMission?: string;
    battleReady?: boolean;
  };
  rounds: {
    round: number;
    playerPrimary?: number;
    playerSecondary?: number;
    opponentPrimary?: number;
    opponentSecondary?: number;
    playerSecondaries?: { name: string; vp: number }[];
    opponentSecondaries?: { name: string; vp: number }[];
  }[];
}

function fileToCompressedBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 1400;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ base64, mimeType: 'image/jpeg' });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function matchByName<T extends { id: string; name: string }>(
  items: T[],
  rawName?: string | null
): T | undefined {
  if (!rawName) return undefined;
  const norm = rawName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm) return undefined;
  return (
    items.find((i) => i.name.toLowerCase().replace(/[^a-z0-9]/g, '') === norm) ||
    items.find((i) => {
      const k = i.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      return k.includes(norm) || norm.includes(k);
    })
  );
}

function buildRoundSide(
  primaryVp: number,
  secondaryVp: number,
  secondaries: { name: string; vp: number }[] | undefined,
  deck?: MissionDeckData | null
): RoundPlayerScore {
  const p = Math.max(0, Math.min(15, Math.round(Number(primaryVp) || 0)));
  const s = Math.max(0, Math.min(15, Math.round(Number(secondaryVp) || 0)));

  const activeSecondaries =
    Array.isArray(secondaries) && secondaries.length > 0
      ? secondaries.map((entry) => {
          const matched = deck ? matchByName(deck.secondaryMissions, entry.name) : undefined;
          const vp = Math.max(0, Math.round(Number(entry.vp) || 0));
          return {
            secondaryId: matched?.id || entry.name || 'imported-secondary',
            scoredVp: vp,
            achieved: vp > 0
          };
        })
      : s > 0
      ? [{ secondaryId: 'imported-secondary', scoredVp: s, achieved: true }]
      : [];

  return {
    primaryValues: {},
    primaryVpRaw: p,
    primaryVpCapped: p,
    secondaryMode: 'tactical',
    activeSecondaries,
    secondaryVpRaw: s,
    secondaryVpCapped: s,
    cpEnd: 0
  };
}

export async function importGameFromScoreSheetImage(
  file: File,
  deck?: MissionDeckData | null
): Promise<SavedGame> {
  const { base64, mimeType } = await fileToCompressedBase64(file);

  const prompt = `Extract the Warhammer 40,000 game scorecard from this Tabletop Battles (or similar) screenshot into JSON.
Return ONLY valid JSON matching this exact schema:
{
  "dateIso": "YYYY-MM-DD or null if not shown",
  "deployment": "deployment name or null",
  "goesFirst": "player" | "opponent" | null,
  "player": {
    "name": "Player 1 / left-side / top player name",
    "faction": "Faction or Chapter name",
    "detachment": "Detachment name or empty string",
    "disposition": "Force Disposition if shown (Take and Hold, Purge the Foe, Disruption, Reconnaissance, or Priority Assets), or empty string",
    "primaryMission": "Primary mission name or empty string",
    "battleReady": true or false (true if +10 Painted / Battle Ready is scored)
  },
  "opponent": {
    "name": "Player 2 / right-side / bottom player name",
    "faction": "Faction or Chapter name",
    "detachment": "Detachment name or empty string",
    "disposition": "Force Disposition if shown (Take and Hold, Purge the Foe, Disruption, Reconnaissance, or Priority Assets), or empty string",
    "primaryMission": "Primary mission name or empty string",
    "battleReady": true or false (true if +10 Painted / Battle Ready is scored)
  },
  "rounds": [
    {
      "round": 1,
      "playerPrimary": 0,
      "playerSecondary": 0,
      "opponentPrimary": 0,
      "opponentSecondary": 0,
      "playerSecondaries": [{ "name": "Secondary Name", "vp": 5 }],
      "opponentSecondaries": [{ "name": "Secondary Name", "vp": 5 }]
    }
  ]
}
Rules:
- Always include rounds 1 through 5 in "rounds".
- Read per-round Primary VP and Secondary VP accurately (not cumulative totals, unless only cumulative is shown—in which case convert to per-round deltas).
- If a secondary's individual name isn't shown, omit playerSecondaries/opponentSecondaries and just fill playerSecondary/opponentSecondary totals for each round.
- In Tabletop Battles, the user ("You" / top or left player) should be "player" and the other player should be "opponent".`;

  const raw = await callGeminiVision(prompt, base64, mimeType, {
    json: true,
    temperature: 0.1
  });

  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned) as ExtractedScoreSheet;

  const nowIso = new Date().toISOString();
  const completedAt =
    parsed.dateIso && /^\d{4}-\d{2}-\d{2}/.test(parsed.dateIso)
      ? new Date(`${parsed.dateIso.slice(0, 10)}T12:00:00Z`).toISOString()
      : nowIso;

  const matchedDep = deck ? matchByName(deck.deployments, parsed.deployment) : undefined;
  const matchedPPrim = deck ? matchByName(deck.primaryMissions, parsed.player?.primaryMission) : undefined;
  const matchedOPrim = deck ? matchByName(deck.primaryMissions, parsed.opponent?.primaryMission) : undefined;

  const rounds: SavedGame['rounds'] = {};
  for (let r = 1; r <= 5; r++) {
    const found = (parsed.rounds || []).find((x) => Number(x.round) === r);
    rounds[r] = {
      player: buildRoundSide(
        found?.playerPrimary ?? 0,
        found?.playerSecondary ?? 0,
        found?.playerSecondaries,
        deck
      ),
      opponent: buildRoundSide(
        found?.opponentPrimary ?? 0,
        found?.opponentSecondary ?? 0,
        found?.opponentSecondaries,
        deck
      )
    };
  }

  const pFaction = parsed.player?.faction?.trim() || 'Unknown Faction';
  const oFaction = parsed.opponent?.faction?.trim() || 'Unknown Faction';

  const resolvedPlayerDisposition =
    normalizeDispositionId(parsed.player?.disposition) ||
    matchedPPrim?.playerDisposition ||
    matchedOPrim?.opponentDisposition ||
    'TakeAndHold';
  const resolvedOpponentDisposition =
    normalizeDispositionId(parsed.opponent?.disposition) ||
    matchedOPrim?.playerDisposition ||
    matchedPPrim?.opponentDisposition ||
    'TakeAndHold';

  const game: SavedGame = {
    id: `ttb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    status: 'completed',
    createdAt: completedAt,
    updatedAt: nowIso,
    completedAt,
    currentRound: 5,
    deploymentId: matchedDep?.id || deck?.deployments[0]?.id || 'tipping-point',
    layoutId: deck?.layouts[0]?.id || '',
    twistId: null,
    defender: 'player',
    goesFirst: parsed.goesFirst === 'opponent' ? 'opponent' : 'player',
    photoReminderEnabled: false,
    player: {
      side: 'player',
      name: parsed.player?.name?.trim() || 'You',
      rosterId: null,
      rosterName: parsed.player?.detachment?.trim() || pFaction,
      factionName: pFaction,
      rosterSnapshot: null,
      disposition: resolvedPlayerDisposition,
      primaryMissionId: matchedPPrim?.id || deck?.primaryMissions[0]?.id || 'battlefield-dominance',
      battleReady: parsed.player?.battleReady ?? true,
      trackCp: false,
      secondaryMode: 'tactical',
      fixedSecondaryIds: [],
      remainingDeckIds: [],
      discardedIds: [],
      currentCp: 0
    },
    opponent: {
      side: 'opponent',
      name: parsed.opponent?.name?.trim() || 'Opponent',
      rosterId: null,
      rosterName: parsed.opponent?.detachment?.trim() || oFaction,
      factionName: oFaction,
      rosterSnapshot: null,
      disposition: resolvedOpponentDisposition,
      primaryMissionId: matchedOPrim?.id || deck?.primaryMissions[0]?.id || 'battlefield-dominance',
      battleReady: parsed.opponent?.battleReady ?? true,
      trackCp: false,
      secondaryMode: 'tactical',
      fixedSecondaryIds: [],
      remainingDeckIds: [],
      discardedIds: [],
      currentCp: 0
    },
    rounds,
    photos: []
  };

  return {
    ...game,
    finalScores: computeGameTotals(game)
  };
}
