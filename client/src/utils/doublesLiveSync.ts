import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  Timestamp
} from 'firebase/firestore';
import { ArmyRoster, DoublesSyncConfig } from '../types/roster';
import { FactionSummary } from '../types/faction';
import { getFirestoreDb, getLiveDeviceId } from './playNowLiveSync';
import { encodeRosterToShareCode, decodeShareCodeToRoster } from './rosterShareCodec';

const PRIMARY_COLLECTION = 'doublesSync' as const;
const FALLBACK_COLLECTION = 'liveGames' as const;
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_TTL_DAYS = 90;

export interface DoublesCloudSlot {
  deviceId: string;
  rosterName: string;
  factionName: string;
  shareCode: string;
  updatedAt: string;
  revision: number;
}

export interface DoublesPairDoc {
  kind: 'doublesSync';
  pairCode: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: Timestamp;
  slots: {
    A?: DoublesCloudSlot | null;
    B?: DoublesCloudSlot | null;
  };
}

export function generateDoublesPairCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += PAIR_ALPHABET[Math.floor(Math.random() * PAIR_ALPHABET.length)];
  }
  return code;
}

export function normalizeDoublesPairCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const prefixed = trimmed.startsWith('WH40K-DOUBLES:')
    ? trimmed.slice('WH40K-DOUBLES:'.length)
    : trimmed;
  return prefixed.replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function formatDoublesPairQrPayload(pairCode: string): string {
  return `WH40K-DOUBLES:${pairCode}`;
}

function makeDoublesExpiresAt(): Timestamp {
  return Timestamp.fromMillis(Date.now() + PAIR_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function isPermissionDenied(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || String(err);
  return code === 'permission-denied' || /permission[- ]denied|insufficient permissions/i.test(msg);
}

async function buildCloudSlot(roster: ArmyRoster, revision: number): Promise<DoublesCloudSlot> {
  const shareCode = await encodeRosterToShareCode(roster);
  return {
    deviceId: getLiveDeviceId(),
    rosterName: roster.name,
    factionName: roster.subFactionName || roster.factionName,
    shareCode,
    updatedAt: new Date().toISOString(),
    revision
  };
}

/**
 * Creates a live Firestore-backed Doubles Pair for real-time two-way roster syncing.
 * Uses dedicated `doublesSync` collection and automatically falls back to `liveGames`
 * (tagged `kind: 'doublesSync'`) if Firestore rules only permit `liveGames`.
 */
export async function createDoublesSyncPair(
  myRoster: ArmyRoster,
  initialPartnerRoster?: ArmyRoster | null
): Promise<DoublesSyncConfig> {
  const db = getFirestoreDb();
  const nowIso = new Date().toISOString();
  const slotA = await buildCloudSlot(myRoster, 1);
  const slotB = initialPartnerRoster
    ? {
        ...(await buildCloudSlot(initialPartnerRoster, 1)),
        // Mark as unclaimed seed so Partner B's device can claim slot B cleanly
        deviceId: ''
      }
    : null;

  const tryCreateInCollection = async (
    collectionName: 'doublesSync' | 'liveGames'
  ): Promise<DoublesSyncConfig> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const pairCode = generateDoublesPairCode();
      const ref = doc(db, collectionName, pairCode);
      const existing = await getDoc(ref);
      if (existing.exists()) continue;

      const payload: DoublesPairDoc = {
        kind: 'doublesSync',
        pairCode,
        createdAt: nowIso,
        updatedAt: nowIso,
        expiresAt: makeDoublesExpiresAt(),
        slots: {
          A: slotA,
          B: slotB
        }
      };
      await setDoc(ref, payload);
      return {
        pairCode,
        slot: 'A',
        collection: collectionName,
        enabled: true,
        lastSyncedAt: nowIso,
        lastPartnerRevision: slotB ? 1 : 0
      };
    }
    throw new Error('Could not allocate a unique Doubles Sync code. Please try again.');
  };

  try {
    return await tryCreateInCollection(PRIMARY_COLLECTION);
  } catch (err) {
    if (isPermissionDenied(err)) {
      return await tryCreateInCollection(FALLBACK_COLLECTION);
    }
    throw err;
  }
}

async function locatePairDoc(pairCode: string): Promise<{
  collection: 'doublesSync' | 'liveGames';
  data: DoublesPairDoc;
} | null> {
  const db = getFirestoreDb();
  const candidates: ('doublesSync' | 'liveGames')[] = [PRIMARY_COLLECTION, FALLBACK_COLLECTION];

  for (const col of candidates) {
    try {
      const snap = await getDoc(doc(db, col, pairCode));
      if (snap.exists()) {
        const raw = snap.data() as Partial<DoublesPairDoc>;
        if (raw.kind === 'doublesSync' && raw.slots) {
          return { collection: col, data: raw as DoublesPairDoc };
        }
      }
    } catch (err) {
      if (!isPermissionDenied(err)) {
        throw err;
      }
    }
  }
  return null;
}

/**
 * Joins an existing live Doubles Sync pair by 6-char code, uploads your roster to your slot,
 * and decodes your partner's current list if present.
 */
export async function joinDoublesSyncPair(
  rawCode: string,
  myRoster: ArmyRoster,
  factionsIndex: FactionSummary[]
): Promise<{
  syncConfig: DoublesSyncConfig;
  partnerRoster: ArmyRoster | null;
  warnings: string[];
}> {
  const pairCode = normalizeDoublesPairCode(rawCode);
  if (pairCode.length !== 6) {
    throw new Error('Doubles Sync code must be 6 characters.');
  }

  const found = await locatePairDoc(pairCode);
  if (!found) {
    throw new Error(`Doubles Sync pair "${pairCode}" was not found. Check the code and try again.`);
  }

  const { collection, data } = found;
  const deviceId = getLiveDeviceId();
  const existingA = data.slots?.A || null;
  const existingB = data.slots?.B || null;

  // Re-claim your own slot if reconnecting from same device; otherwise take B (or A if empty)
  let mySlot: 'A' | 'B' = 'B';
  if (existingA?.deviceId === deviceId) {
    mySlot = 'A';
  } else if (existingB?.deviceId === deviceId) {
    mySlot = 'B';
  } else if (!existingA || !existingA.deviceId) {
    mySlot = 'A';
  } else {
    mySlot = 'B';
  }

  const partnerSlotKey: 'A' | 'B' = mySlot === 'A' ? 'B' : 'A';
  const myExisting = mySlot === 'A' ? existingA : existingB;
  const partnerSlotData = data.slots?.[partnerSlotKey] || null;

  const nextRevision = (myExisting?.revision || 0) + 1;
  const myCloudSlot = await buildCloudSlot(myRoster, nextRevision);
  const nowIso = new Date().toISOString();

  const db = getFirestoreDb();
  const ref = doc(db, collection, pairCode);
  await updateDoc(ref, {
    [`slots.${mySlot}`]: myCloudSlot,
    updatedAt: nowIso,
    expiresAt: makeDoublesExpiresAt()
  });

  let partnerRoster: ArmyRoster | null = null;
  let warnings: string[] = [];
  if (partnerSlotData?.shareCode) {
    const decoded = await decodeShareCodeToRoster(partnerSlotData.shareCode, factionsIndex);
    partnerRoster = decoded.roster;
    warnings = decoded.warnings;
  }

  return {
    syncConfig: {
      pairCode,
      slot: mySlot,
      collection,
      enabled: true,
      lastSyncedAt: nowIso,
      lastPartnerRevision: partnerSlotData?.revision || 0
    },
    partnerRoster,
    warnings
  };
}

/**
 * Pushes updated local roster to this player's dedicated slot (A or B) without touching the partner's slot.
 */
export async function pushDoublesRosterSlot(
  syncConfig: DoublesSyncConfig,
  myRoster: ArmyRoster
): Promise<string> {
  const db = getFirestoreDb();
  const col = syncConfig.collection || PRIMARY_COLLECTION;
  const ref = doc(db, col, syncConfig.pairCode);
  const snap = await getDoc(ref);

  const nowIso = new Date().toISOString();
  const existingData = snap.exists() ? (snap.data() as Partial<DoublesPairDoc>) : null;
  const prevSlot = existingData?.slots?.[syncConfig.slot] || null;
  const nextRevision = (prevSlot?.revision || 0) + 1;
  const cloudSlot = await buildCloudSlot(myRoster, nextRevision);

  if (!snap.exists()) {
    const payload: DoublesPairDoc = {
      kind: 'doublesSync',
      pairCode: syncConfig.pairCode,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt: makeDoublesExpiresAt(),
      slots: {
        A: syncConfig.slot === 'A' ? cloudSlot : null,
        B: syncConfig.slot === 'B' ? cloudSlot : null
      }
    };
    await setDoc(ref, payload);
  } else {
    await updateDoc(ref, {
      [`slots.${syncConfig.slot}`]: cloudSlot,
      updatedAt: nowIso,
      expiresAt: makeDoublesExpiresAt()
    });
  }

  return nowIso;
}

export interface DoublesSyncCallbacks {
  onPartnerSlotChanged: (
    partnerRoster: ArmyRoster,
    meta: {
      revision: number;
      updatedAt: string;
      partnerConnected: boolean;
      shareCode: string;
    }
  ) => void;
  onStatusChange?: (status: 'connecting' | 'connected' | 'waiting' | 'offline') => void;
  onError?: (err: Error) => void;
}

/**
 * Real-time Firestore listener for a synced Doubles pair.
 * Only decodes & emits when the partner's slot shareCode actually changes.
 */
export function subscribeDoublesPair(
  syncConfig: DoublesSyncConfig,
  factionsIndex: FactionSummary[],
  callbacks: DoublesSyncCallbacks
): () => void {
  const db = getFirestoreDb();
  const col = syncConfig.collection || PRIMARY_COLLECTION;
  const ref = doc(db, col, syncConfig.pairCode);
  const partnerSlotKey: 'A' | 'B' = syncConfig.slot === 'A' ? 'B' : 'A';
  const myDeviceId = getLiveDeviceId();

  let lastAppliedShareCode = '';
  let lastAppliedRevision = syncConfig.lastPartnerRevision || 0;
  let unsubscribed = false;

  callbacks.onStatusChange?.('connecting');

  const unsub = onSnapshot(
    ref,
    { includeMetadataChanges: true },
    async (snap) => {
      if (unsubscribed || !snap.exists()) return;
      const fromCache = snap.metadata.fromCache;
      const data = snap.data() as Partial<DoublesPairDoc>;
      const partnerSlot = data.slots?.[partnerSlotKey] || null;
      const partnerConnected = Boolean(partnerSlot && partnerSlot.deviceId && partnerSlot.deviceId !== myDeviceId);

      if (fromCache && !navigator.onLine) {
        callbacks.onStatusChange?.('offline');
      } else {
        callbacks.onStatusChange?.(partnerConnected || partnerSlot?.shareCode ? 'connected' : 'waiting');
      }

      if (!partnerSlot || !partnerSlot.shareCode) return;
      if (partnerSlot.deviceId === myDeviceId) return;
      if (
        partnerSlot.shareCode === lastAppliedShareCode &&
        partnerSlot.revision <= lastAppliedRevision
      ) {
        return;
      }

      lastAppliedShareCode = partnerSlot.shareCode;
      lastAppliedRevision = partnerSlot.revision;

      try {
        const { roster } = await decodeShareCodeToRoster(partnerSlot.shareCode, factionsIndex);
        if (unsubscribed) return;
        callbacks.onPartnerSlotChanged(roster, {
          revision: partnerSlot.revision,
          updatedAt: partnerSlot.updatedAt,
          partnerConnected,
          shareCode: partnerSlot.shareCode
        });
      } catch (err) {
        callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    },
    (err) => {
      callbacks.onStatusChange?.('offline');
      callbacks.onError?.(err);
    }
  );

  return () => {
    unsubscribed = true;
    unsub();
  };
}
