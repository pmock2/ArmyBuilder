// Direct browser client for Govee Cloud OpenAPI v1 (no backend required; CORS supported)
// Base URL: https://openapi.api.govee.com/router/api/v1

export const GOVEE_API_BASE = 'https://openapi.api.govee.com/router/api/v1';

const GOVEE_API_KEY_STORAGE = 'wh40k_11e_govee_api_key';
const GOVEE_DEVICES_STORAGE = 'wh40k_11e_govee_devices_v1';
const GOVEE_SELECTED_IDS_STORAGE = 'wh40k_11e_govee_selected_ids_v1';
const GOVEE_SCENES_CACHE_STORAGE = 'wh40k_11e_govee_scenes_cache_v1';
const GOVEE_AMBIENT_STATE_STORAGE = 'wh40k_11e_govee_ambient_state_v1';
const GOVEE_REVERT_MS_STORAGE = 'wh40k_11e_govee_revert_ms_v1';

export const DEFAULT_TARGET_DEVICE_NAMES = ['workstation lamp', 'workshop ceiling'];
export const MAX_REQUESTS_PER_MIN_PER_DEVICE = 8;
const RATE_WINDOW_MS = 60_000;
const DEDUPE_WINDOW_MS = 4_000;

export interface GoveeCapability {
  type: string;
  instance: string;
  parameters?: Record<string, unknown>;
}

export interface GoveeDevice {
  sku: string;
  device: string; // MAC-like device ID
  deviceName: string;
  type?: string;
  capabilities: GoveeCapability[];
}

export interface GoveeScene {
  name: string;
  value: unknown; // numeric ID or { id, paramId } object expected by Govee v1 API
  kind: 'lightScene' | 'diyScene';
}

export interface GoveeAmbientState {
  mode: 'rgb' | 'temp' | 'scene' | 'off';
  brightness: number; // 1..100
  rgbHex?: string; // e.g. #3B82F6
  colorTempK?: number; // 2000..6500
  scene?: { name: string; kind: 'lightScene' | 'diyScene'; value: unknown };
  updatedAt: string;
}

export interface GoveePreset {
  id: string;
  label: string;
  shortDesc: string;
  category: 'ambient' | 'trigger';
  colorHex?: string;
  colorTempK?: number;
  brightness: number;
  power?: boolean;
  sceneKeywords?: string[]; // optional hint to use a matching cached on-chip scene
  defaultDurationMs?: number;
}

export const GOVEE_TABLETOP_PRESETS: GoveePreset[] = [
  // Ambient / utility tabletop lighting
  {
    id: 'tabletop-bright',
    label: 'Dice & Measure',
    shortDesc: '4500K crisp white • 100%',
    category: 'ambient',
    colorTempK: 4500,
    brightness: 100,
    power: true
  },
  {
    id: 'warm-hobby',
    label: 'Warm Game Night',
    shortDesc: '3000K warm white • 75%',
    category: 'ambient',
    colorTempK: 3000,
    brightness: 75,
    power: true
  },
  {
    id: 'grimdark-candle',
    label: 'Grimdark Ambient',
    shortDesc: '2200K low amber • 50%',
    category: 'ambient',
    colorTempK: 2200,
    brightness: 50,
    power: true
  },
  {
    id: 'lights-off',
    label: 'Lights Off',
    shortDesc: 'Power off selected lights',
    category: 'ambient',
    brightness: 1,
    power: false
  },
  // Quick Match Events (exact 4 tabletop milestones requested for Lighting Studio)
  {
    id: 'event-game-start',
    label: 'Game Start',
    shortDesc: 'Dramatic battle opener',
    category: 'trigger',
    colorHex: '#38BDF8',
    brightness: 100,
    sceneKeywords: ['aurora', 'sunset', 'game', 'thunderstorm'],
    defaultDurationMs: 10000
  },
  {
    id: 'event-turn-start',
    label: 'Turn Start',
    shortDesc: 'Command phase pulse',
    category: 'trigger',
    colorHex: '#6366F1',
    brightness: 95,
    sceneKeywords: ['technology', 'meteor', 'aurora'],
    defaultDurationMs: 5000
  },
  {
    id: 'event-unit-destroyed',
    label: 'Unit Destroyed',
    shortDesc: 'Crimson casualty alert',
    category: 'trigger',
    colorHex: '#EF4444',
    brightness: 95,
    sceneKeywords: ['alarm', 'lava', 'fire', 'blood'],
    defaultDurationMs: 6000
  },
  {
    id: 'event-game-end',
    label: 'Game End',
    shortDesc: 'Victory / finale burst',
    category: 'trigger',
    colorHex: '#FACC15',
    brightness: 100,
    sceneKeywords: ['fireworks', 'dance party', 'party', 'sunset'],
    defaultDurationMs: 12000
  },
  // Extra temporary dramatic 40k triggers (auto-revert to ambient state)
  {
    id: 'trigger-battleshock',
    label: 'Battle-shock',
    shortDesc: 'Warp fuchsia / Halloween pulse',
    category: 'trigger',
    colorHex: '#A855F7',
    brightness: 100,
    sceneKeywords: ['halloween', 'aurora', 'mystic', 'nebula'],
    defaultDurationMs: 8000
  },
  {
    id: 'trigger-waaagh',
    label: 'Waaagh!',
    shortDesc: 'Ork green surge',
    category: 'trigger',
    colorHex: '#22C55E',
    brightness: 100,
    sceneKeywords: ['forest', 'mountain forest', 'jungle'],
    defaultDurationMs: 10000
  },
  {
    id: 'trigger-orbital',
    label: 'Orbital Strike',
    shortDesc: 'Solar fire blast',
    category: 'trigger',
    colorHex: '#F97316',
    brightness: 100,
    sceneKeywords: ['volcano', 'meteor', 'fire', 'bonfire'],
    defaultDurationMs: 8000
  },
  {
    id: 'trigger-warpstorm',
    label: 'Warp Storm',
    shortDesc: 'Arcane thunderstorm',
    category: 'trigger',
    colorHex: '#38BDF8',
    brightness: 95,
    sceneKeywords: ['thunderstorm', 'aurora', 'lightning', 'storm'],
    defaultDurationMs: 10000
  }
];

function emitGoveeUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('wh40k-govee-updated'));
  }
}

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------------------
// API Key & Config Storage
// ---------------------------------------------------------------------------

export function getGoveeApiKeySource(): 'local' | 'env' | 'none' {
  try {
    const localKey = localStorage.getItem(GOVEE_API_KEY_STORAGE);
    if (localKey && localKey.trim()) return 'local';
  } catch {
    // ignore
  }
  const envKey = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GOVEE_API_KEY;
  if (envKey && envKey.trim()) return 'env';
  return 'none';
}

export function getGoveeApiKey(): string {
  try {
    const localKey = localStorage.getItem(GOVEE_API_KEY_STORAGE);
    if (localKey && localKey.trim()) return localKey.trim();
  } catch {
    // ignore
  }
  const envKey = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GOVEE_API_KEY;
  if (envKey && envKey.trim()) return envKey.trim();
  return '';
}

export function setGoveeApiKeyOverride(key: string): void {
  try {
    const clean = key.trim();
    if (clean) {
      localStorage.setItem(GOVEE_API_KEY_STORAGE, clean);
    } else {
      localStorage.removeItem(GOVEE_API_KEY_STORAGE);
    }
    emitGoveeUpdated();
  } catch (err) {
    console.warn('Failed to store Govee API key override:', err);
  }
}

export function hasGoveeApiKey(): boolean {
  return Boolean(getGoveeApiKey());
}

export function getDefaultRevertMs(): number {
  try {
    const raw = Number(localStorage.getItem(GOVEE_REVERT_MS_STORAGE));
    if (Number.isFinite(raw) && raw >= 3000 && raw <= 60_000) return raw;
  } catch {
    // ignore
  }
  return 8000;
}

export function setDefaultRevertMs(ms: number): void {
  const clamped = Math.max(3000, Math.min(60_000, Math.round(ms)));
  try {
    localStorage.setItem(GOVEE_REVERT_MS_STORAGE, String(clamped));
  } catch {
    // ignore
  }
  emitGoveeUpdated();
}

export function loadCachedGoveeDevices(): GoveeDevice[] {
  try {
    const raw = localStorage.getItem(GOVEE_DEVICES_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GoveeDevice[]) : [];
  } catch {
    return [];
  }
}

function saveCachedGoveeDevices(devices: GoveeDevice[]): void {
  try {
    localStorage.setItem(GOVEE_DEVICES_STORAGE, JSON.stringify(devices));
  } catch {
    // ignore
  }
}

export function isPreferredTargetDevice(device: GoveeDevice): boolean {
  const name = (device.deviceName || '').trim().toLowerCase();
  return DEFAULT_TARGET_DEVICE_NAMES.some((target) => name === target || name.includes(target));
}

export function loadSelectedGoveeDeviceIds(): string[] {
  try {
    const raw = localStorage.getItem(GOVEE_SELECTED_IDS_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSelectedGoveeDeviceIds(ids: string[]): void {
  try {
    localStorage.setItem(GOVEE_SELECTED_IDS_STORAGE, JSON.stringify(Array.from(new Set(ids))));
    emitGoveeUpdated();
  } catch {
    // ignore
  }
}

export function getSelectedGoveeDevices(devices?: GoveeDevice[]): GoveeDevice[] {
  const list = devices || loadCachedGoveeDevices();
  const ids = loadSelectedGoveeDeviceIds();
  if (ids.length === 0) return list.filter(isPreferredTargetDevice);
  const idSet = new Set(ids);
  return list.filter((d) => idSet.has(d.device));
}

export function loadCachedScenesMap(): Record<string, GoveeScene[]> {
  try {
    const raw = localStorage.getItem(GOVEE_SCENES_CACHE_STORAGE);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, GoveeScene[]>) : {};
  } catch {
    return {};
  }
}

function saveCachedScenesForDevice(deviceId: string, scenes: GoveeScene[]): void {
  const map = loadCachedScenesMap();
  map[deviceId] = scenes;
  try {
    localStorage.setItem(GOVEE_SCENES_CACHE_STORAGE, JSON.stringify(map));
  } catch {
    // ignore quota issues
  }
  emitGoveeUpdated();
}

export function loadAmbientGoveeState(): GoveeAmbientState {
  try {
    const raw = localStorage.getItem(GOVEE_AMBIENT_STATE_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as GoveeAmbientState;
      if (parsed && parsed.mode) return parsed;
    }
  } catch {
    // ignore
  }
  return {
    mode: 'temp',
    colorTempK: 3000,
    brightness: 75,
    updatedAt: new Date().toISOString()
  };
}

export function saveAmbientGoveeState(state: GoveeAmbientState): void {
  try {
    localStorage.setItem(GOVEE_AMBIENT_STATE_STORAGE, JSON.stringify(state));
  } catch {
    // ignore
  }
  emitGoveeUpdated();
}

// ---------------------------------------------------------------------------
// Color Helpers
// ---------------------------------------------------------------------------

export function hexToRgbInt(hex: string): number {
  const clean = (hex || '').replace(/^#/, '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = Math.max(0, Math.min(255, parseInt(full.slice(0, 2), 16) || 0));
  const g = Math.max(0, Math.min(255, parseInt(full.slice(2, 4), 16) || 0));
  const b = Math.max(0, Math.min(255, parseInt(full.slice(4, 6), 16) || 0));
  return (r << 16) | (g << 8) | b;
}

export function supportsCapability(
  device: GoveeDevice,
  type: string,
  instance: string
): boolean {
  return (device.capabilities || []).some(
    (c) => c.type === type && c.instance === instance
  );
}

export function getCapabilityRange(
  device: GoveeDevice,
  type: string,
  instance: string,
  fallbackMin: number,
  fallbackMax: number
): { min: number; max: number } {
  const cap = (device.capabilities || []).find(
    (c) => c.type === type && c.instance === instance
  );
  const range = cap?.parameters?.range as { min?: number; max?: number } | undefined;
  const min = typeof range?.min === 'number' ? range.min : fallbackMin;
  const max = typeof range?.max === 'number' ? range.max : fallbackMax;
  return { min, max };
}

// ---------------------------------------------------------------------------
// Per-Device Rate-Limit Guard & Command Deduplication
// ---------------------------------------------------------------------------

const deviceTimestamps = new Map<string, number[]>();
const lastCommandByKey = new Map<string, { sig: string; at: number }>();

function pruneDeviceWindow(deviceId: string, now: number): number[] {
  const arr = (deviceTimestamps.get(deviceId) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  deviceTimestamps.set(deviceId, arr);
  return arr;
}

export function getDeviceRateLimitStatus(deviceId: string): {
  used: number;
  remaining: number;
  maxPerMin: number;
  retryAfterSec: number;
} {
  const now = Date.now();
  const recent = pruneDeviceWindow(deviceId, now);
  const remaining = Math.max(0, MAX_REQUESTS_PER_MIN_PER_DEVICE - recent.length);
  const retryAfterSec =
    remaining > 0 || recent.length === 0
      ? 0
      : Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - recent[0])) / 1000));
  return {
    used: recent.length,
    remaining,
    maxPerMin: MAX_REQUESTS_PER_MIN_PER_DEVICE,
    retryAfterSec
  };
}

// ---------------------------------------------------------------------------
// Core Cloud API Transport
// ---------------------------------------------------------------------------

async function goveeFetch<T>(
  endpoint: string,
  options: { method: 'GET' | 'POST'; body?: unknown; apiKey?: string }
): Promise<T> {
  const key = (options.apiKey ?? getGoveeApiKey()).trim();
  if (!key) {
    throw new Error('NO_GOVEE_KEY: Please enter your Govee API key to use lighting controls.');
  }

  const headers: Record<string, string> = {
    'Govee-API-Key': key
  };
  if (options.method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${GOVEE_API_BASE}${endpoint}`, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });

  if (!res.ok) {
    let errText = '';
    try {
      const errJson = await res.json();
      errText = errJson?.message || errJson?.error || '';
    } catch {
      errText = await res.text().catch(() => '');
    }
    throw new Error(errText || `Govee API error (HTTP ${res.status})`);
  }

  return (await res.json()) as T;
}

export async function discoverGoveeDevices(apiKeyOverride?: string): Promise<GoveeDevice[]> {
  const json = await goveeFetch<{
    code?: number;
    message?: string;
    data?: GoveeDevice[];
  }>('/user/devices', { method: 'GET', apiKey: apiKeyOverride });

  const rawDevices = Array.isArray(json.data) ? json.data : [];
  // Keep controllable lights (exclude air purifiers / undefined groups) with Workstation Lamp & Workshop Ceiling first
  const devices = rawDevices
    .filter((d) => d.type === 'devices.types.light' || supportsCapability(d, 'devices.capabilities.color_setting', 'colorRgb'))
    .sort((a, b) => {
      const ap = isPreferredTargetDevice(a) ? 0 : 1;
      const bp = isPreferredTargetDevice(b) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return (a.deviceName || '').localeCompare(b.deviceName || '');
    });
  saveCachedGoveeDevices(devices);

  // Auto-select "Workstation Lamp" and "Workshop Ceiling" on first discovery
  const existingIds = loadSelectedGoveeDeviceIds();
  const validExisting = existingIds.filter((id) => devices.some((d) => d.device === id));
  if (validExisting.length === 0) {
    const preferred = devices.filter(isPreferredTargetDevice).map((d) => d.device);
    if (preferred.length > 0) {
      saveSelectedGoveeDeviceIds(preferred);
    } else if (devices.length > 0) {
      saveSelectedGoveeDeviceIds(devices.map((d) => d.device));
    }
  } else if (validExisting.length !== existingIds.length) {
    saveSelectedGoveeDeviceIds(validExisting);
  }

  emitGoveeUpdated();
  return devices;
}

function normalizeScenesFromResponse(
  rawOptions: unknown,
  kind: 'lightScene' | 'diyScene'
): GoveeScene[] {
  if (!Array.isArray(rawOptions)) return [];
  const out: GoveeScene[] = [];
  const seen = new Set<string>();
  for (const item of rawOptions) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { name?: string; value?: unknown };
    const name = String(obj.name || '').trim();
    if (!name || obj.value === undefined) continue;
    const key = `${kind}:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, value: obj.value, kind });
  }
  return out;
}

export async function fetchDeviceScenes(
  device: GoveeDevice,
  apiKeyOverride?: string
): Promise<GoveeScene[]> {
  const scenes: GoveeScene[] = [];

  const extractOptions = (resp: unknown): unknown[] => {
    const r = resp as {
      payload?: { capabilities?: Array<{ instance?: string; parameters?: { options?: unknown[] } }> };
      data?: { capabilities?: Array<{ instance?: string; parameters?: { options?: unknown[] } }> };
    };
    const caps = r?.payload?.capabilities || r?.data?.capabilities || [];
    const options: unknown[] = [];
    for (const c of caps) {
      if (Array.isArray(c?.parameters?.options)) {
        options.push(...c.parameters.options);
      }
    }
    return options;
  };

  if (supportsCapability(device, 'devices.capabilities.dynamic_scene', 'lightScene')) {
    try {
      const resp = await goveeFetch<unknown>('/device/scenes', {
        method: 'POST',
        apiKey: apiKeyOverride,
        body: {
          requestId: makeRequestId(),
          payload: { sku: device.sku, device: device.device }
        }
      });
      scenes.push(...normalizeScenesFromResponse(extractOptions(resp), 'lightScene'));
    } catch (err) {
      console.warn(`Failed to fetch lightScenes for ${device.deviceName}:`, err);
    }
  }

  if (supportsCapability(device, 'devices.capabilities.dynamic_scene', 'diyScene')) {
    try {
      const resp = await goveeFetch<unknown>('/device/diy-scenes', {
        method: 'POST',
        apiKey: apiKeyOverride,
        body: {
          requestId: makeRequestId(),
          payload: { sku: device.sku, device: device.device }
        }
      });
      scenes.push(...normalizeScenesFromResponse(extractOptions(resp), 'diyScene'));
    } catch (err) {
      console.warn(`Failed to fetch diyScenes for ${device.deviceName}:`, err);
    }
  }

  saveCachedScenesForDevice(device.device, scenes);
  return scenes;
}

export interface ControlResult {
  device: string;
  deviceName: string;
  ok: boolean;
  skipped?: 'deduped' | 'rate-limited' | 'unsupported';
  error?: string;
}

/**
 * Sends a single capability command to one Govee device with rate-limit protection (max 8/min/device)
 * and short-window command deduplication. Never uses `segmentedColorRgb`.
 */
export async function sendDeviceCapability(
  device: GoveeDevice,
  capability: { type: string; instance: string; value: unknown },
  opts?: { force?: boolean }
): Promise<ControlResult> {
  if (capability.instance === 'segmentedColorRgb') {
    return {
      device: device.device,
      deviceName: device.deviceName,
      ok: false,
      skipped: 'unsupported',
      error: 'segmentedColorRgb is intentionally disabled for Cloud API compatibility.'
    };
  }

  if (!supportsCapability(device, capability.type, capability.instance)) {
    return {
      device: device.device,
      deviceName: device.deviceName,
      ok: false,
      skipped: 'unsupported'
    };
  }

  const now = Date.now();
  const dedupeKey = `${device.device}:${capability.instance}`;
  const sig = JSON.stringify(capability.value);
  const last = lastCommandByKey.get(dedupeKey);
  if (!opts?.force && last && last.sig === sig && now - last.at < DEDUPE_WINDOW_MS) {
    return {
      device: device.device,
      deviceName: device.deviceName,
      ok: true,
      skipped: 'deduped'
    };
  }

  const recent = pruneDeviceWindow(device.device, now);
  if (recent.length >= MAX_REQUESTS_PER_MIN_PER_DEVICE) {
    const waitSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - recent[0])) / 1000));
    return {
      device: device.device,
      deviceName: device.deviceName,
      ok: false,
      skipped: 'rate-limited',
      error: `Rate limit reached for ${device.deviceName} (${MAX_REQUESTS_PER_MIN_PER_DEVICE}/min). Retry in ${waitSec}s.`
    };
  }

  recent.push(now);
  deviceTimestamps.set(device.device, recent);
  lastCommandByKey.set(dedupeKey, { sig, at: now });

  try {
    await goveeFetch('/device/control', {
      method: 'POST',
      body: {
        requestId: makeRequestId(),
        payload: {
          sku: device.sku,
          device: device.device,
          capability
        }
      }
    });
    return { device: device.device, deviceName: device.deviceName, ok: true };
  } catch (err) {
    return {
      device: device.device,
      deviceName: device.deviceName,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function applyAmbientStateToDevices(
  state: GoveeAmbientState,
  devices?: GoveeDevice[],
  opts?: { force?: boolean }
): Promise<ControlResult[]> {
  const targets = devices || getSelectedGoveeDevices();
  const results: ControlResult[] = [];

  for (const dev of targets) {
    if (state.mode === 'off') {
      results.push(
        await sendDeviceCapability(
          dev,
          { type: 'devices.capabilities.on_off', instance: 'powerSwitch', value: 0 },
          opts
        )
      );
      continue;
    }

    if (state.mode === 'rgb' && state.rgbHex) {
      results.push(
        await sendDeviceCapability(
          dev,
          {
            type: 'devices.capabilities.color_setting',
            instance: 'colorRgb',
            value: hexToRgbInt(state.rgbHex)
          },
          opts
        )
      );
    } else if (state.mode === 'temp' && state.colorTempK) {
      const tempRange = getCapabilityRange(
        dev,
        'devices.capabilities.color_setting',
        'colorTemperatureK',
        2700,
        6500
      );
      const clampedTemp = Math.max(
        tempRange.min,
        Math.min(tempRange.max, Math.round(state.colorTempK))
      );
      results.push(
        await sendDeviceCapability(
          dev,
          {
            type: 'devices.capabilities.color_setting',
            instance: 'colorTemperatureK',
            value: clampedTemp
          },
          opts
        )
      );
    } else if (state.mode === 'scene' && state.scene) {
      results.push(
        await sendDeviceCapability(
          dev,
          {
            type: 'devices.capabilities.dynamic_scene',
            instance: state.scene.kind,
            value: state.scene.value
          },
          opts
        )
      );
    }

    if (state.brightness >= 1 && state.brightness <= 100) {
      results.push(
        await sendDeviceCapability(
          dev,
          {
            type: 'devices.capabilities.range',
            instance: 'brightness',
            value: Math.max(1, Math.min(100, Math.round(state.brightness)))
          },
          opts
        )
      );
    }
  }

  return results;
}

export async function applyGoveePreset(
  preset: GoveePreset,
  devices?: GoveeDevice[]
): Promise<ControlResult[]> {
  const targets = devices || getSelectedGoveeDevices();
  if (preset.power === false) {
    const offState: GoveeAmbientState = {
      mode: 'off',
      brightness: 1,
      updatedAt: new Date().toISOString()
    };
    saveAmbientGoveeState(offState);
    return applyAmbientStateToDevices(offState, targets);
  }

  const nextState: GoveeAmbientState = {
    mode: preset.colorTempK ? 'temp' : 'rgb',
    colorTempK: preset.colorTempK,
    rgbHex: preset.colorHex,
    brightness: preset.brightness,
    updatedAt: new Date().toISOString()
  };
  saveAmbientGoveeState(nextState);
  return applyAmbientStateToDevices(nextState, targets);
}

// ---------------------------------------------------------------------------
// Temporary Dramatic Triggers + Automatic Revert to Ambient State
// ---------------------------------------------------------------------------

export interface ActiveRevertInfo {
  label: string;
  revertAt: number;
}

let pendingRevertTimer: number | null = null;
let activeRevertInfo: ActiveRevertInfo | null = null;

export function getActiveRevertInfo(): ActiveRevertInfo | null {
  if (activeRevertInfo && activeRevertInfo.revertAt <= Date.now()) {
    activeRevertInfo = null;
  }
  return activeRevertInfo;
}

export function cancelPendingRevert(): void {
  if (pendingRevertTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingRevertTimer);
  }
  pendingRevertTimer = null;
  activeRevertInfo = null;
  emitGoveeUpdated();
}

export async function revertToAmbientNow(devices?: GoveeDevice[]): Promise<ControlResult[]> {
  cancelPendingRevert();
  const ambient = loadAmbientGoveeState();
  return applyAmbientStateToDevices(ambient, devices, { force: true });
}

function findBestSceneForKeywords(deviceId: string, keywords?: string[]): GoveeScene | null {
  if (!keywords || keywords.length === 0) return null;
  const cached = loadCachedScenesMap()[deviceId] || [];
  for (const kw of keywords) {
    const match = cached.find((s) => s.name.toLowerCase().includes(kw.toLowerCase()));
    if (match) return match;
  }
  return null;
}

export async function triggerDramaticEffect(
  preset: GoveePreset,
  opts?: { durationMs?: number; devices?: GoveeDevice[]; preferScene?: boolean }
): Promise<ControlResult[]> {
  const targets = opts?.devices || getSelectedGoveeDevices();
  const durationMs = opts?.durationMs ?? preset.defaultDurationMs ?? getDefaultRevertMs();
  const results: ControlResult[] = [];

  for (const dev of targets) {
    const matchedScene =
      opts?.preferScene !== false ? findBestSceneForKeywords(dev.device, preset.sceneKeywords) : null;

    if (matchedScene) {
      results.push(
        await sendDeviceCapability(
          dev,
          {
            type: 'devices.capabilities.dynamic_scene',
            instance: matchedScene.kind,
            value: matchedScene.value
          },
          { force: true }
        )
      );
    } else if (preset.colorHex) {
      results.push(
        await sendDeviceCapability(
          dev,
          {
            type: 'devices.capabilities.color_setting',
            instance: 'colorRgb',
            value: hexToRgbInt(preset.colorHex)
          },
          { force: true }
        )
      );
    }
  }

  cancelPendingRevert();
  if (typeof window !== 'undefined' && durationMs > 0) {
    activeRevertInfo = { label: preset.label, revertAt: Date.now() + durationMs };
    emitGoveeUpdated();
    pendingRevertTimer = window.setTimeout(() => {
      pendingRevertTimer = null;
      activeRevertInfo = null;
      emitGoveeUpdated();
      const ambient = loadAmbientGoveeState();
      applyAmbientStateToDevices(ambient, targets, { force: true }).catch((err) =>
        console.warn('Govee auto-revert failed:', err)
      );
    }, durationMs);
  }

  return results;
}
