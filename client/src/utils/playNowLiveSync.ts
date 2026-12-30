import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  Timestamp,
  Firestore
} from 'firebase/firestore';
import { SavedGame } from '../types/playNow';
import { ArmyRoster } from '../types/roster';
import { computeGameTotals, swapGamePerspective } from './playNowStorage';

const FIREBASE_PROJECT_ID = 'armybuilder-pmock2';
const LIVE_GAMES_COLLECTION = 'liveGames';
const DEVICE_ID_KEY = 'wh40k_11e_live_device_id';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omits 0/O/1/I

let cachedDb: Firestore | null = null;

export function getFirestoreDb(): Firestore {
  if (cachedDb) return cachedDb;
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId: FIREBASE_PROJECT_ID });
  try {
    cachedDb = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
  } catch {
    // Fallback if already initialized or IndexedDB unavailable (e.g. strict private mode)
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}

function getDb(): Firestore {
  return getFirestoreDb();
}

export function getLiveDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return `dev_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const prefixed = trimmed.startsWith('WH40K-LIVE:') ? trimmed.slice('WH40K-LIVE:'.length) : trimmed;
  return prefixed.replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function formatRoomQrPayload(roomCode: string): string {
  return `WH40K-LIVE:${roomCode}`;
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Strips bulky local-only fields (photos, full rosterSnapshot, liveSync) before writing to Firestore.
 */
function sanitizeGameForCloud(game: SavedGame): SavedGame {
  const { liveSync: _ls, ...rest } = game;
  return stripUndefined({
    ...rest,
    photos: [],
    player: { ...rest.player, rosterId: null, partnerRosterId: null, rosterSnapshot: null },
    opponent: { ...rest.opponent, rosterId: null, partnerRosterId: null, rosterSnapshot: null },
    finalScores: computeGameTotals(rest)
  });
}

function toHostPerspective(localGame: SavedGame, role: 'host' | 'guest'): SavedGame {
  const clean = sanitizeGameForCloud(localGame);
  return role === 'guest' ? swapGamePerspective(clean) : clean;
}

function fromHostPerspective(
  cloudGame: SavedGame,
  role: 'host' | 'guest',
  localBase: SavedGame | null,
  roomCode: string
): SavedGame {
  const oriented = role === 'guest' ? swapGamePerspective(cloudGame) : cloudGame;
  return {
    ...oriented,
    // Keep the viewed round local to each player so navigating to adjust previous rounds never yanks other players
    currentRound: localBase ? localBase.currentRound : oriented.currentRound,
    photos: localBase?.photos || [],
    liveSync: { roomCode, role },
    player: {
      ...oriented.player,
      rosterId: localBase ? localBase.player.rosterId : oriented.player.rosterId,
      partnerRosterId: localBase ? localBase.player.partnerRosterId : oriented.player.partnerRosterId,
      rosterSnapshot: localBase?.player.rosterSnapshot ?? null
    },
    opponent: {
      ...oriented.opponent,
      rosterId: localBase ? localBase.opponent.rosterId : oriented.opponent.rosterId,
      partnerRosterId: localBase ? localBase.opponent.partnerRosterId : oriented.opponent.partnerRosterId,
      rosterSnapshot: localBase?.opponent.rosterSnapshot ?? null
    }
  };
}

function makeExpiresAt(): Timestamp {
  return Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
}

export interface LiveParticipant {
  deviceId: string;
  team: 'host' | 'guest';
  joinedAt: string;
  rosterName?: string;
  factionName?: string;
}

export interface LiveRoomDoc {
  roomCode: string;
  hostDeviceId: string;
  guestDeviceId: string | null;
  guestConnectedAt: string | null;
  participants?: Record<string, LiveParticipant>;
  maxPlayers?: number;
  game: SavedGame;
  updatedBy: string;
  updatedAt: string;
  expiresAt: Timestamp;
}

export interface LiveRoomPreview {
  roomCode: string;
  isDoubles: boolean;
  team1Name: string;
  team1Faction: string;
  team2Name: string;
  team2Faction: string;
  team1Connected: number;
  team2Connected: number;
  maxPerTeam: number;
  connectedCount: number;
  maxPlayers: number;
  existingTeam: 'host' | 'guest' | null;
}

function getParticipantSummary(data: LiveRoomDoc): {
  participants: LiveParticipant[];
  connectedCount: number;
  team1Connected: number;
  team2Connected: number;
} {
  if (data.participants && Object.keys(data.participants).length > 0) {
    const list = Object.values(data.participants);
    const team1Connected = list.filter((p) => p.team === 'host').length;
    const team2Connected = list.filter((p) => p.team === 'guest').length;
    return {
      participants: list,
      connectedCount: list.length,
      team1Connected,
      team2Connected
    };
  }
  const hasGuest = Boolean(data.guestDeviceId);
  return {
    participants: [],
    connectedCount: hasGuest ? 2 : 1,
    team1Connected: 1,
    team2Connected: hasGuest ? 1 : 0
  };
}

/**
 * Creates a new live room in Firestore for the host's current game (2 players for Singles, up to 4 for Doubles).
 */
export async function createLiveGameRoom(localGame: SavedGame): Promise<string> {
  const db = getDb();
  const deviceId = getLiveDeviceId();
  const hostGame = toHostPerspective(localGame, 'host');
  const nowIso = new Date().toISOString();
  const maxPlayers = hostGame.isDoubles ? 4 : 2;

  for (let attempt = 0; attempt < 4; attempt++) {
    const roomCode = generateRoomCode();
    const ref = doc(db, LIVE_GAMES_COLLECTION, roomCode);
    const existing = await getDoc(ref);
    if (existing.exists()) continue;

    const payload: LiveRoomDoc = {
      roomCode,
      hostDeviceId: deviceId,
      guestDeviceId: null,
      guestConnectedAt: null,
      participants: {
        [deviceId]: {
          deviceId,
          team: 'host',
          joinedAt: nowIso,
          ...(localGame.player.rosterName ? { rosterName: localGame.player.rosterName } : {}),
          ...(localGame.player.factionName ? { factionName: localGame.player.factionName } : {})
        }
      },
      maxPlayers,
      game: hostGame,
      updatedBy: deviceId,
      updatedAt: nowIso,
      expiresAt: makeExpiresAt()
    };
    await setDoc(ref, payload);
    return roomCode;
  }
  throw new Error('Could not allocate a unique room code. Please try again.');
}

/**
 * Inspects a room before joining so Doubles players can pick which team they are on.
 */
export async function peekLiveGameRoom(rawCode: string): Promise<LiveRoomPreview> {
  const roomCode = normalizeRoomCode(rawCode);
  if (roomCode.length !== 6) {
    throw new Error('Room code must be 6 characters.');
  }

  const db = getDb();
  const ref = doc(db, LIVE_GAMES_COLLECTION, roomCode);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new Error(`Room "${roomCode}" was not found. Check the code and try again.`);
  }

  const rawData = snap.data() as Record<string, unknown>;
  if (rawData.kind === 'doublesSync') {
    throw new Error(`Code "${roomCode}" is a Live Doubles Roster Sync code, not a Play Now battle room.`);
  }
  if (rawData.kind === 'sharedRoster') {
    throw new Error(`Code "${roomCode}" is a Shared Army List link code, not a Play Now battle room.`);
  }
  if (!rawData.game) {
    throw new Error(`Room "${roomCode}" is not a valid Play Now battle room.`);
  }
  const data = rawData as unknown as LiveRoomDoc;
  const deviceId = getLiveDeviceId();
  const existingPart = data.participants?.[deviceId];
  const existingTeam: 'host' | 'guest' | null = existingPart
    ? existingPart.team
    : data.hostDeviceId === deviceId
    ? 'host'
    : data.guestDeviceId === deviceId
    ? 'guest'
    : null;

  const summary = getParticipantSummary(data);
  const maxPlayers = data.maxPlayers || (data.game.isDoubles ? 4 : 2);
  const maxPerTeam = data.game.isDoubles ? 2 : 1;

  return {
    roomCode,
    isDoubles: Boolean(data.game.isDoubles),
    team1Name: data.game.player.name,
    team1Faction: data.game.player.factionName,
    team2Name: data.game.opponent.name,
    team2Faction: data.game.opponent.factionName,
    team1Connected: summary.team1Connected,
    team2Connected: summary.team2Connected,
    maxPerTeam,
    connectedCount: summary.connectedCount,
    maxPlayers,
    existingTeam
  };
}

/**
 * Joins an existing live room by 6-char code. Supports up to 4 connected players in Doubles games.
 */
export async function joinLiveGameRoom(
  rawCode: string,
  chosenTeam?: 'host' | 'guest',
  selectedRoster?: ArmyRoster | null
): Promise<SavedGame> {
  const roomCode = normalizeRoomCode(rawCode);
  if (roomCode.length !== 6) {
    throw new Error('Room code must be 6 characters.');
  }

  const db = getDb();
  const ref = doc(db, LIVE_GAMES_COLLECTION, roomCode);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new Error(`Room "${roomCode}" was not found. Check the code and try again.`);
  }

  const rawData = snap.data() as Record<string, unknown>;
  if (rawData.kind === 'doublesSync') {
    throw new Error(`Code "${roomCode}" is a Live Doubles Roster Sync code, not a Play Now battle room.`);
  }
  if (rawData.kind === 'sharedRoster') {
    throw new Error(`Code "${roomCode}" is a Shared Army List link code, not a Play Now battle room.`);
  }
  if (!rawData.game) {
    throw new Error(`Room "${roomCode}" is not a valid Play Now battle room.`);
  }
  const data = rawData as unknown as LiveRoomDoc;
  const deviceId = getLiveDeviceId();
  const existingParticipants = data.participants || {
    [data.hostDeviceId]: { deviceId: data.hostDeviceId, team: 'host' as const, joinedAt: data.updatedAt }
  };
  const alreadyJoined = Boolean(existingParticipants[deviceId]);
  const maxPlayers = data.maxPlayers || (data.game.isDoubles ? 4 : 2);
  const maxPerTeam = data.game.isDoubles ? 2 : 1;

  if (!alreadyJoined && Object.keys(existingParticipants).length >= maxPlayers) {
    throw new Error(`Room "${roomCode}" is full (${maxPlayers}/${maxPlayers} players connected).`);
  }

  const isOriginalHost = data.hostDeviceId === deviceId;
  const role: 'host' | 'guest' =
    chosenTeam || (isOriginalHost ? 'host' : existingParticipants[deviceId]?.team || 'guest');

  // Enforce per-team capacity (2 per team in Doubles, 1 per team in Singles)
  const otherTeamMembers = Object.values(existingParticipants).filter(
    (p) => p.team === role && p.deviceId !== deviceId
  ).length;
  if (otherTeamMembers >= maxPerTeam) {
    const teamLabel = role === 'host' ? data.game.player.name : data.game.opponent.name;
    throw new Error(`Team "${teamLabel}" already has ${maxPerTeam}/${maxPerTeam} players connected.`);
  }

  const selectedFaction = selectedRoster
    ? selectedRoster.subFactionName || selectedRoster.factionName
    : '';

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    [`participants.${deviceId}`]: {
      deviceId,
      team: role,
      joinedAt: nowIso,
      ...(selectedRoster ? { rosterName: selectedRoster.name, factionName: selectedFaction } : {})
    },
    expiresAt: makeExpiresAt()
  };

  if (role === 'guest' && !data.guestDeviceId) {
    patch['guestDeviceId'] = deviceId;
    patch['guestConnectedAt'] = nowIso;
  }

  if (selectedRoster && !data.game.isDoubles) {
    const cloudSide = role === 'guest' ? 'opponent' : 'player';
    patch[`game.${cloudSide}.rosterName`] = selectedRoster.name;
    patch[`game.${cloudSide}.factionName`] = selectedFaction;
  }

  await updateDoc(ref, patch);

  const joined = fromHostPerspective(data.game, role, null, roomCode);

  if (selectedRoster) {
    const linkedPartnerId =
      joined.isDoubles && selectedRoster.doublesEnabled && selectedRoster.partnerRosterId
        ? selectedRoster.partnerRosterId
        : null;
    return {
      ...joined,
      player: {
        ...joined.player,
        rosterId: selectedRoster.id,
        partnerRosterId: linkedPartnerId,
        rosterSnapshot: selectedRoster,
        ...(!joined.isDoubles
          ? {
              rosterName: selectedRoster.name,
              factionName: selectedFaction
            }
          : {})
      },
      opponent: isOriginalHost
        ? joined.opponent
        : {
            ...joined.opponent,
            rosterId: null,
            partnerRosterId: null,
            rosterSnapshot: null
          }
    };
  }

  if (!isOriginalHost) {
    return {
      ...joined,
      player: {
        ...joined.player,
        rosterId: null,
        partnerRosterId: null,
        rosterSnapshot: null
      },
      opponent: {
        ...joined.opponent,
        rosterId: null,
        partnerRosterId: null,
        rosterSnapshot: null
      }
    };
  }

  return joined;
}

/**
 * Pushes only changed nested fields so Host and Guest can score simultaneously without overwriting each other.
 */
export async function pushLiveGameUpdate(
  roomCode: string,
  role: 'host' | 'guest',
  nextLocalGame: SavedGame,
  prevLocalGame?: SavedGame | null
): Promise<void> {
  const db = getDb();
  const ref = doc(db, LIVE_GAMES_COLLECTION, roomCode);
  const deviceId = getLiveDeviceId();

  const nextHost = toHostPerspective(nextLocalGame, role);
  const prevHost = prevLocalGame ? toHostPerspective(prevLocalGame, role) : null;

  const patch: Record<string, unknown> = {
    updatedBy: deviceId,
    updatedAt: new Date().toISOString(),
    expiresAt: makeExpiresAt(),
    'game.updatedAt': nextHost.updatedAt,
    'game.finalScores': nextHost.finalScores
  };

  if (!prevHost) {
    patch['game'] = nextHost;
  } else {
    let hasSyncedChanges = false;
    // Intentionally do NOT sync game.currentRound so each player can navigate rounds independently
    if (nextHost.status !== prevHost.status) {
      patch['game.status'] = nextHost.status;
      hasSyncedChanges = true;
    }
    if (nextHost.completedAt !== prevHost.completedAt && nextHost.completedAt) {
      patch['game.completedAt'] = nextHost.completedAt;
      hasSyncedChanges = true;
    }
    if (nextHost.durationSeconds !== prevHost.durationSeconds && nextHost.durationSeconds !== undefined) {
      patch['game.durationSeconds'] = nextHost.durationSeconds;
      hasSyncedChanges = true;
    }
    if (nextHost.endedEarlyRound !== prevHost.endedEarlyRound && nextHost.endedEarlyRound !== undefined) {
      patch['game.endedEarlyRound'] = nextHost.endedEarlyRound;
      hasSyncedChanges = true;
    }
    // Field-level dotted diffs for player/opponent & per-round scores so up to 4 Doubles players
    // can edit CP, primary, and secondaries simultaneously without clobbering each other.
    const diffObjectFields = (
      prefix: string,
      nextObj: Record<string, unknown>,
      prevObj: Record<string, unknown> | undefined
    ) => {
      const keys = new Set([...Object.keys(nextObj || {}), ...Object.keys(prevObj || {})]);
      for (const k of keys) {
        if (JSON.stringify(nextObj?.[k]) !== JSON.stringify(prevObj?.[k])) {
          if (nextObj?.[k] !== undefined) {
            patch[`${prefix}.${k}`] = nextObj[k];
            hasSyncedChanges = true;
          }
        }
      }
    };

    diffObjectFields(
      'game.player',
      nextHost.player as unknown as Record<string, unknown>,
      prevHost.player as unknown as Record<string, unknown>
    );
    diffObjectFields(
      'game.opponent',
      nextHost.opponent as unknown as Record<string, unknown>,
      prevHost.opponent as unknown as Record<string, unknown>
    );

    for (let r = 1; r <= 5; r++) {
      const nextRd = nextHost.rounds[r];
      const prevRd = prevHost.rounds[r];
      if (!nextRd) continue;
      if (JSON.stringify(nextRd.player) !== JSON.stringify(prevRd?.player)) {
        diffObjectFields(
          `game.rounds.${r}.player`,
          nextRd.player as unknown as Record<string, unknown>,
          prevRd?.player as unknown as Record<string, unknown> | undefined
        );
      }
      if (JSON.stringify(nextRd.opponent) !== JSON.stringify(prevRd?.opponent)) {
        diffObjectFields(
          `game.rounds.${r}.opponent`,
          nextRd.opponent as unknown as Record<string, unknown>,
          prevRd?.opponent as unknown as Record<string, unknown> | undefined
        );
      }
    }
    if (!hasSyncedChanges) {
      return;
    }
  }

  await updateDoc(ref, patch);
}

export interface LiveSyncCallbacks {
  onRemoteGame: (
    remoteLocalGame: SavedGame,
    meta: {
      opponentConnected: boolean;
      connectedCount: number;
      maxPlayers: number;
      team1Connected: number;
      team2Connected: number;
      participants: LiveParticipant[];
      fromCache: boolean;
    }
  ) => void;
  onStatusChange?: (status: 'connecting' | 'connected' | 'offline') => void;
  onError?: (err: Error) => void;
}

/**
 * Subscribes to live Firestore updates for a room. Automatically survives screen locks,
 * app switches, and transient network drops via Firestore's built-in persistent stream.
 */
export function subscribeLiveGameRoom(
  roomCode: string,
  role: 'host' | 'guest',
  getLocalBase: () => SavedGame | null,
  callbacks: LiveSyncCallbacks
): () => void {
  const db = getDb();
  const ref = doc(db, LIVE_GAMES_COLLECTION, roomCode);
  const deviceId = getLiveDeviceId();

  callbacks.onStatusChange?.('connecting');

  const handleOnline = () => callbacks.onStatusChange?.('connecting');
  const handleOffline = () => callbacks.onStatusChange?.('offline');
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  const unsub = onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) return;
      const fromCache = snap.metadata.fromCache;
      callbacks.onStatusChange?.(fromCache && !navigator.onLine ? 'offline' : 'connected');

      const rawData = snap.data() as Record<string, unknown>;
      if (rawData.kind === 'doublesSync' || rawData.kind === 'sharedRoster' || !rawData.game) {
        return;
      }
      const data = rawData as unknown as LiveRoomDoc;
      const summary = getParticipantSummary(data);
      const connectedCount = summary.connectedCount;
      const maxPlayers = data.maxPlayers || (data.game.isDoubles ? 4 : 2);
      const opponentConnected = Boolean(data.guestDeviceId) || connectedCount > 1;
      const team1Connected = role === 'guest' ? summary.team2Connected : summary.team1Connected;
      const team2Connected = role === 'guest' ? summary.team1Connected : summary.team2Connected;
      const meta = {
        opponentConnected,
        connectedCount,
        maxPlayers,
        team1Connected,
        team2Connected,
        participants: summary.participants,
        fromCache
      };

      // Ignore local echo from our own pending writes, still report opponentConnected
      if (snap.metadata.hasPendingWrites) {
        return;
      }

      const localBase = getLocalBase();
      const oriented = fromHostPerspective(data.game, role, localBase, roomCode);

      // Avoid clobbering if this snapshot is our own write echoing back
      if (data.updatedBy === deviceId && localBase && localBase.updatedAt === oriented.updatedAt) {
        callbacks.onRemoteGame(localBase, meta);
        return;
      }

      callbacks.onRemoteGame(oriented, meta);
    },
    (err) => {
      callbacks.onStatusChange?.('offline');
      callbacks.onError?.(err);
    }
  );

  return () => {
    unsub();
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}
