import { MissionDeckData, SavedGame, RoundPlayerScore, PlayerSide } from '../types/playNow';

const SAVED_GAMES_KEY = 'wh40k_11e_saved_games';
const ACTIVE_GAME_KEY = 'wh40k_11e_active_play_now_game';

let cachedMissionDeck: MissionDeckData | null = null;

export async function loadMissionDeck(): Promise<MissionDeckData> {
  if (cachedMissionDeck) return cachedMissionDeck;
  const res = await fetch(`${import.meta.env.BASE_URL}data/mission_deck.json`);
  if (!res.ok) {
    throw new Error(`Failed to load mission_deck.json (${res.status})`);
  }
  const data = (await res.json()) as MissionDeckData;
  cachedMissionDeck = data;
  return data;
}

export function createEmptyRoundScore(secondaryMode: 'tactical' | 'fixed', fixedIds: string[], cpEnd: number): RoundPlayerScore {
  return {
    primaryValues: {},
    primaryVpRaw: 0,
    primaryVpCapped: 0,
    secondaryMode,
    activeSecondaries:
      secondaryMode === 'fixed'
        ? fixedIds.map(id => ({ secondaryId: id, scoredVp: 0 }))
        : [],
    secondaryVpRaw: 0,
    secondaryVpCapped: 0,
    cpEnd
  };
}

export function computeGameTotals(game: SavedGame) {
  let playerPrimaryRaw = 0;
  let playerSecondaryRaw = 0;
  let opponentPrimaryRaw = 0;
  let opponentSecondaryRaw = 0;

  for (let r = 1; r <= 5; r++) {
    const rd = game.rounds[r];
    if (!rd) continue;
    playerPrimaryRaw += rd.player.primaryVpCapped;
    playerSecondaryRaw += rd.player.secondaryVpCapped;
    opponentPrimaryRaw += rd.opponent.primaryVpCapped;
    opponentSecondaryRaw += rd.opponent.secondaryVpCapped;
  }

  const playerPrimary = Math.min(45, playerPrimaryRaw);
  const playerSecondary = Math.min(45, playerSecondaryRaw);
  const playerBattleReady = game.player.battleReady ? 10 : 0;
  const playerTotal = playerPrimary + playerSecondary + playerBattleReady;

  const opponentPrimary = Math.min(45, opponentPrimaryRaw);
  const opponentSecondary = Math.min(45, opponentSecondaryRaw);
  const opponentBattleReady = game.opponent.battleReady ? 10 : 0;
  const opponentTotal = opponentPrimary + opponentSecondary + opponentBattleReady;

  let winner: PlayerSide | 'draw' = 'draw';
  if (playerTotal > opponentTotal) winner = 'player';
  else if (opponentTotal > playerTotal) winner = 'opponent';

  return {
    playerPrimary,
    playerSecondary,
    playerBattleReady,
    playerTotal,
    opponentPrimary,
    opponentSecondary,
    opponentBattleReady,
    opponentTotal,
    winner
  };
}

export function loadActivePlayNowGame(): SavedGame | null {
  try {
    const raw = localStorage.getItem(ACTIVE_GAME_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedGame;
  } catch {
    return null;
  }
}

export function saveActivePlayNowGame(game: SavedGame | null): void {
  try {
    if (!game) {
      localStorage.removeItem(ACTIVE_GAME_KEY);
    } else {
      localStorage.setItem(ACTIVE_GAME_KEY, JSON.stringify({ ...game, updatedAt: new Date().toISOString() }));
    }
  } catch (err) {
    console.warn('Failed to persist active Play Now game:', err);
  }
}

export function loadAllSavedGames(): SavedGame[] {
  try {
    const raw = localStorage.getItem(SAVED_GAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedGame[]) : [];
  } catch {
    return [];
  }
}

export function saveCompletedGame(game: SavedGame): SavedGame {
  const finalScores = computeGameTotals(game);
  const finalized: SavedGame = {
    ...game,
    status: 'completed',
    completedAt: game.completedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finalScores
  };

  const existing = loadAllSavedGames();
  const idx = existing.findIndex(g => g.id === finalized.id);
  const updated =
    idx >= 0
      ? existing.map((g, i) => (i === idx ? finalized : g))
      : [finalized, ...existing];

  try {
    localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(updated));
  } catch (err) {
    // If photos pushed localStorage over quota, strip photo dataUrls as fallback and retry
    console.warn('Saved games quota exceeded, retrying without inline photo payloads:', err);
    const trimmed = updated.map(g => (g.id === finalized.id ? { ...g, photos: [] } : g));
    localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(trimmed));
  }

  return finalized;
}

export function deleteSavedGame(gameId: string): SavedGame[] {
  const next = loadAllSavedGames().filter(g => g.id !== gameId);
  localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(next));
  return next;
}
