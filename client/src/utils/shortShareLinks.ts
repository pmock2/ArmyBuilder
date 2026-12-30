import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { ArmyRoster } from '../types/roster';
import { getFirestoreDb } from './playNowLiveSync';

const PRIMARY_COLLECTION = 'sharedRosters' as const;
const FALLBACK_COLLECTION = 'liveGames' as const;
const SHORT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHORT_LINK_TTL_DAYS = 180;

export const SHORT_SHARE_PREFIX = '40KS:';

interface SharedRosterDoc {
  kind: 'sharedRoster';
  code: string;
  shareCode: string;
  rosterName: string;
  factionName: string;
  createdAt: string;
  expiresAt: Timestamp;
}

// Session cache so re-opening Export for an unchanged list reuses the same short code
const cachedShortCodeByPayload = new Map<string, string>();

function generateShortCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += SHORT_ALPHABET[Math.floor(Math.random() * SHORT_ALPHABET.length)];
  }
  return code;
}

function isPermissionDenied(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || String(err);
  return code === 'permission-denied' || /permission[- ]denied|insufficient permissions/i.test(msg);
}

function makeShortLinkExpiresAt(): Timestamp {
  return Timestamp.fromMillis(Date.now() + SHORT_LINK_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export function buildShortShareUrl(shortCode: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#s=${shortCode}`;
}

/**
 * Stores a compressed roster share code in Firestore under a 6-character ID
 * and returns a short URL (~45 chars, e.g. `.../#s=K7M9P2`).
 * Automatically falls back from `sharedRosters` to `liveGames` (tagged `kind: 'sharedRoster'`)
 * if Firestore security rules only allow `liveGames`.
 */
export async function createShortShareLink(
  roster: ArmyRoster,
  shareCode: string
): Promise<{ shortCode: string; url: string; token: string }> {
  const cached = cachedShortCodeByPayload.get(shareCode);
  if (cached) {
    return {
      shortCode: cached,
      url: buildShortShareUrl(cached),
      token: `${SHORT_SHARE_PREFIX}${cached}`
    };
  }

  const db = getFirestoreDb();
  const nowIso = new Date().toISOString();

  const tryStoreInCollection = async (
    collectionName: 'sharedRosters' | 'liveGames'
  ): Promise<string> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateShortCode();
      const ref = doc(db, collectionName, code);
      const existing = await getDoc(ref);
      if (existing.exists()) continue;

      const payload: SharedRosterDoc = {
        kind: 'sharedRoster',
        code,
        shareCode,
        rosterName: roster.name,
        factionName: roster.subFactionName || roster.factionName,
        createdAt: nowIso,
        expiresAt: makeShortLinkExpiresAt()
      };
      await setDoc(ref, payload);
      return code;
    }
    throw new Error('Could not allocate a unique short share code.');
  };

  let shortCode: string;
  try {
    shortCode = await tryStoreInCollection(PRIMARY_COLLECTION);
  } catch (err) {
    if (isPermissionDenied(err)) {
      shortCode = await tryStoreInCollection(FALLBACK_COLLECTION);
    } else {
      throw err;
    }
  }

  cachedShortCodeByPayload.set(shareCode, shortCode);
  return {
    shortCode,
    url: buildShortShareUrl(shortCode),
    token: `${SHORT_SHARE_PREFIX}${shortCode}`
  };
}

/**
 * Resolves a 6-character short share code back to its compressed `40K1Z:...` roster payload.
 */
export async function resolveShortShareCode(rawShortCode: string): Promise<string> {
  const clean = rawShortCode
    .trim()
    .toUpperCase()
    .replace(/^40KS:/, '')
    .replace(/^WH40K-SHARE:/, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  if (clean.length !== 6) {
    throw new Error('Invalid short share link code.');
  }

  const db = getFirestoreDb();
  const collections: ('sharedRosters' | 'liveGames')[] = [PRIMARY_COLLECTION, FALLBACK_COLLECTION];

  for (const col of collections) {
    try {
      const snap = await getDoc(doc(db, col, clean));
      if (snap.exists()) {
        const data = snap.data() as Partial<SharedRosterDoc>;
        if (data.kind === 'sharedRoster' && typeof data.shareCode === 'string' && data.shareCode) {
          return data.shareCode;
        }
      }
    } catch (err) {
      if (!isPermissionDenied(err)) {
        throw err;
      }
    }
  }

  throw new Error(`Shared list "${clean}" was not found or has expired.`);
}
