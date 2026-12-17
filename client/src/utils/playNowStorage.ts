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

function parseTimestampMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function getSavedGameDateMs(game: SavedGame): number {
  return (
    parseTimestampMs(game.completedAt) ||
    parseTimestampMs(game.updatedAt) ||
    parseTimestampMs(game.createdAt)
  );
}

export function sortSavedGamesByDateDesc(games: SavedGame[]): SavedGame[] {
  return [...games].sort((a, b) => {
    const diff = getSavedGameDateMs(b) - getSavedGameDateMs(a);
    if (diff !== 0) return diff;
    const updatedDiff = parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt);
    if (updatedDiff !== 0) return updatedDiff;
    return parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt);
  });
}

export const MAX_VALID_GAME_DURATION_SECONDS = 12 * 3600; // 12 hours max reasonable battle duration

export function sanitizeGameDuration(totalSeconds?: number | null): number | undefined {
  if (totalSeconds === undefined || totalSeconds === null || !Number.isFinite(totalSeconds)) {
    return undefined;
  }
  const safe = Math.floor(totalSeconds);
  if (safe <= 0 || safe > MAX_VALID_GAME_DURATION_SECONDS) {
    return undefined;
  }
  return safe;
}

export function loadAllSavedGames(): SavedGame[] {
  try {
    const raw = localStorage.getItem(SAVED_GAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    let scrubbedAny = false;
    const cleaned = (parsed as SavedGame[]).map((g) => {
      if (g.durationSeconds === undefined) return g;
      const valid = sanitizeGameDuration(g.durationSeconds);
      if (valid === g.durationSeconds) return g;
      scrubbedAny = true;
      const copy = { ...g };
      if (valid === undefined) {
        delete copy.durationSeconds;
      } else {
        copy.durationSeconds = valid;
      }
      return copy;
    });
    if (scrubbedAny) {
      try {
        localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(cleaned));
      } catch {
        // Ignore storage write errors during passive cleanup
      }
    }
    return sortSavedGamesByDateDesc(cleaned);
  } catch {
    return [];
  }
}

export function formatElapsedClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatDurationLabel(totalSeconds?: number): string {
  if (totalSeconds === undefined || totalSeconds === null || totalSeconds < 0) return '';
  const safe = Math.floor(totalSeconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function saveCompletedGame(game: SavedGame): SavedGame {
  const finalScores = computeGameTotals(game);
  const nowIso = new Date().toISOString();
  const completedAt = game.completedAt || nowIso;
  const isImported = Boolean(game.id?.startsWith('ttb_'));
  const rawDuration =
    game.durationSeconds !== undefined
      ? game.durationSeconds
      : !isImported && game.startedAt
      ? Math.max(0, Math.round((Date.parse(completedAt) - Date.parse(game.startedAt)) / 1000))
      : undefined;
  const computedDuration = sanitizeGameDuration(rawDuration);

  const finalized: SavedGame = {
    ...game,
    status: 'completed',
    completedAt,
    updatedAt: nowIso,
    finalScores
  };
  if (computedDuration !== undefined) {
    finalized.durationSeconds = computedDuration;
  } else {
    delete finalized.durationSeconds;
  }

  const existing = loadAllSavedGames();
  const idx = existing.findIndex(g => g.id === finalized.id);
  const updated = sortSavedGamesByDateDesc(
    idx >= 0
      ? existing.map((g, i) => (i === idx ? finalized : g))
      : [finalized, ...existing]
  );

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

export function serializeGameForExport(game: SavedGame, includePhotos: boolean): string {
  const payload: SavedGame = {
    ...game,
    photos: includePhotos ? (game.photos || []) : [],
    finalScores: computeGameTotals(game)
  };
  return JSON.stringify({ format: 'wh40k-11e-play-now-game', version: 1, game: payload }, null, includePhotos ? 2 : 0);
}

export function downloadGameJson(game: SavedGame): void {
  const json = serializeGameForExport(game, true);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const safeName = `${game.player.name}-vs-${game.opponent.name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const datePart = (game.completedAt || game.createdAt || new Date().toISOString()).slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `battle-${safeName || 'game'}-${datePart}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function swapGamePerspective(game: SavedGame): SavedGame {
  const swappedRounds: SavedGame['rounds'] = {};
  for (const [k, rd] of Object.entries(game.rounds || {})) {
    swappedRounds[Number(k)] = {
      player: rd.opponent,
      opponent: rd.player
    };
  }
  const swapped: SavedGame = {
    ...game,
    player: game.opponent,
    opponent: game.player,
    defender: game.defender === 'player' ? 'opponent' : 'player',
    goesFirst: game.goesFirst === 'player' ? 'opponent' : 'player',
    rounds: swappedRounds
  };
  return {
    ...swapped,
    finalScores: computeGameTotals(swapped)
  };
}

export function parseImportedGameJson(rawText: string, swapPerspective = false): SavedGame {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Please paste game JSON or choose a .json file.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('Invalid JSON format. Make sure you copied the full exported game.');
  }

  const obj = parsed as Record<string, unknown>;
  const candidate = (obj?.game && typeof obj.game === 'object' ? obj.game : obj) as Partial<SavedGame>;

  if (
    !candidate ||
    !candidate.player ||
    !candidate.opponent ||
    !candidate.rounds ||
    typeof candidate.player.name !== 'string' ||
    typeof candidate.opponent.name !== 'string'
  ) {
    throw new Error('This JSON does not look like a valid Play Now game export.');
  }

  const cleanImportedDuration = sanitizeGameDuration(candidate.durationSeconds);
  const baseGame: SavedGame = {
    ...(candidate as SavedGame),
    id: `game_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    status: 'completed',
    startedAt: undefined,
    durationSeconds: cleanImportedDuration,
    photos: Array.isArray(candidate.photos) ? candidate.photos : [],
    updatedAt: new Date().toISOString()
  };
  delete baseGame.startedAt;
  if (cleanImportedDuration === undefined) {
    delete baseGame.durationSeconds;
  }

  const finalGame = swapPerspective ? swapGamePerspective(baseGame) : baseGame;
  return {
    ...finalGame,
    finalScores: computeGameTotals(finalGame)
  };
}
