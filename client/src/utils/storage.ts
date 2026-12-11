import { ArmyRoster, getRosterLastViewedMs, sortRostersByMostRecent } from '../types/roster';
import { bumpFactionGroupToTop } from './commandRosterStorage';
import { clearRosterPlayState } from './playTracking';
import { getExportableCustomTheme, sanitizeAppTheme } from './themeStorage';

const STORAGE_KEY = 'wh40k_11e_rosters';
const ACTIVE_ROSTER_KEY = 'wh40k_11e_active_roster_id';
const PLAY_MODE_KEY = 'wh40k_11e_play_mode';

export function loadActiveRosterId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ROSTER_KEY);
  } catch {
    return null;
  }
}

export function saveActiveRosterId(rosterId: string | null): void {
  try {
    if (rosterId) {
      localStorage.setItem(ACTIVE_ROSTER_KEY, rosterId);
    } else {
      localStorage.removeItem(ACTIVE_ROSTER_KEY);
    }
  } catch (err) {
    console.error('Failed to save active roster ID:', err);
  }
}

export function loadPlayMode(): boolean {
  try {
    return localStorage.getItem(PLAY_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function savePlayMode(isPlayMode: boolean): void {
  try {
    if (isPlayMode) {
      localStorage.setItem(PLAY_MODE_KEY, 'true');
    } else {
      localStorage.removeItem(PLAY_MODE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadAllRosters(): ArmyRoster[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortRostersByMostRecent(parsed);
  } catch (err) {
    console.error('Failed to load rosters from localStorage:', err);
    return [];
  }
}

export interface SaveRosterOptions {
  preserveTimestamps?: boolean;
  markViewed?: boolean;
}

export function saveRoster(roster: ArmyRoster, options: SaveRosterOptions = {}): ArmyRoster[] {
  const current = loadAllRosters();
  const idx = current.findIndex(r => r.id === roster.id);
  const now = new Date().toISOString();
  const existing = idx >= 0 ? current[idx] : undefined;

  const updatedRoster: ArmyRoster = {
    ...roster,
    updatedAt: options.preserveTimestamps
      ? roster.updatedAt || existing?.updatedAt || now
      : now,
    lastViewedAt: options.markViewed
      ? now
      : options.preserveTimestamps
      ? roster.lastViewedAt ?? existing?.lastViewedAt
      : now
  };

  if (idx >= 0) {
    current[idx] = updatedRoster;
  } else {
    current.unshift(updatedRoster);
  }

  const sorted = sortRostersByMostRecent(current);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
  } catch (err) {
    console.error('Failed to save roster to localStorage:', err);
  }

  if (options.markViewed) {
    bumpFactionGroupToTop(updatedRoster);
  }

  return sorted;
}

export function markRosterViewed(rosterId: string): ArmyRoster | null {
  const current = loadAllRosters();
  const idx = current.findIndex(r => r.id === rosterId);
  if (idx < 0) return null;

  const now = new Date().toISOString();
  const updatedRoster: ArmyRoster = {
    ...current[idx],
    lastViewedAt: now
  };
  current[idx] = updatedRoster;

  const sorted = sortRostersByMostRecent(current);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
  } catch (err) {
    console.error('Failed to mark roster as viewed in localStorage:', err);
  }

  bumpFactionGroupToTop(updatedRoster);
  return updatedRoster;
}

export function deleteRoster(rosterId: string): ArmyRoster[] {
  const current = sortRostersByMostRecent(loadAllRosters().filter(r => r.id !== rosterId));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    if (loadActiveRosterId() === rosterId) {
      saveActiveRosterId(null);
    }
    clearRosterPlayState(rosterId);
  } catch (err) {
    console.error('Failed to delete roster:', err);
  }
  return current;
}

export function duplicateRoster(rosterId: string): ArmyRoster | null {
  const current = loadAllRosters();
  const original = current.find(r => r.id === rosterId);
  if (!original) return null;

  const now = new Date().toISOString();
  const origMs = getRosterLastViewedMs(original);
  const copyViewedIso = origMs > 0 ? new Date(origMs + 1).toISOString() : now;
  const copy: ArmyRoster = {
    ...original,
    id: `roster-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    name: `${original.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
    lastViewedAt: copyViewedIso
  };

  saveRoster(copy, { preserveTimestamps: true });
  return copy;
}

export function exportRosterJSON(roster: ArmyRoster) {
  const exportableTheme = getExportableCustomTheme(roster.themeId, roster.customTheme);
  const payload: ArmyRoster = exportableTheme
    ? { ...roster, customTheme: exportableTheme }
    : roster;
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  const cleanName = roster.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  downloadAnchor.setAttribute('download', `${cleanName}_11e.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

export function parseRosterJSON(fileContent: string): ArmyRoster {
  const parsed = JSON.parse(fileContent);
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.name !== 'string' ||
    !parsed.name.trim() ||
    typeof parsed.factionId !== 'string' ||
    !parsed.factionId.trim() ||
    !Array.isArray(parsed.units)
  ) {
    throw new Error('Invalid Army Roster JSON format.');
  }

  const now = new Date().toISOString();
  const baseTs = Date.now();
  const idMap = new Map<string, string>();

  // First pass: assign fresh instanceIds so repeated imports never collide
  const units = parsed.units.map((u: any, idx: number) => {
    const oldId = typeof u?.instanceId === 'string' ? u.instanceId : `old-${idx}`;
    const freshId = `unit-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    idMap.set(oldId, freshId);
    return {
      ...u,
      instanceId: freshId
    };
  });

  // Second pass: remap attachment & transport IDs
  const remappedUnits = units.map((u: any) => ({
    ...u,
    attachedToBodyguardId: u.attachedToBodyguardId
      ? idMap.get(u.attachedToBodyguardId) || u.attachedToBodyguardId
      : undefined,
    attachedLeaderId: u.attachedLeaderId
      ? idMap.get(u.attachedLeaderId) || u.attachedLeaderId
      : undefined,
    attachedSupportId: u.attachedSupportId
      ? idMap.get(u.attachedSupportId) || u.attachedSupportId
      : undefined,
    attachedRetinueId: u.attachedRetinueId
      ? idMap.get(u.attachedRetinueId) || u.attachedRetinueId
      : undefined,
    embarkedUnitIds: Array.isArray(u.embarkedUnitIds)
      ? u.embarkedUnitIds.map((id: string) => idMap.get(id) || id)
      : undefined
  }));

  const validBattleSize =
    parsed.battleSize === 'incursion' ||
    parsed.battleSize === 'strike-force' ||
    parsed.battleSize === 'onslaught'
      ? parsed.battleSize
      : 'strike-force';

  const forceDisposition =
    typeof parsed.forceDisposition === 'string' && parsed.forceDisposition.trim()
      ? parsed.forceDisposition.trim()
      : Array.isArray(parsed.forceDispositions) && typeof parsed.forceDispositions[0] === 'string'
      ? parsed.forceDispositions[0].trim()
      : null;

  const sanitizedCustomTheme = parsed.customTheme
    ? sanitizeAppTheme(parsed.customTheme, typeof parsed.themeId === 'string' ? parsed.themeId : null)
    : undefined;

  return {
    ...parsed,
    id: `roster-${baseTs}-${Math.random().toString(36).slice(2, 7)}`,
    name: parsed.name.trim(),
    battleSize: validBattleSize,
    detachments: Array.isArray(parsed.detachments) ? parsed.detachments : [],
    forceDisposition,
    forceDispositions: forceDisposition ? [forceDisposition] : [],
    ...(sanitizedCustomTheme ? { customTheme: sanitizedCustomTheme } : { customTheme: undefined }),
    units: remappedUnits,
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : now,
    updatedAt: now,
    lastViewedAt: now
  } as ArmyRoster;
}

