import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Lightbulb,
  Power,
  RefreshCw,
  Sparkles,
  Sun,
  Flame,
  Key,
  RotateCcw,
  Check,
  AlertCircle,
  Loader2,
  Search
} from 'lucide-react';
import {
  ActiveRevertInfo,
  ControlResult,
  GoveeAmbientState,
  GoveeDevice,
  GoveePreset,
  GoveeScene,
  GOVEE_TABLETOP_PRESETS,
  applyAmbientStateToDevices,
  applyGoveePreset,
  discoverGoveeDevices,
  fetchDeviceScenes,
  getActiveRevertInfo,
  getDefaultRevertMs,
  getDeviceRateLimitStatus,
  getGoveeApiKeySource,
  getSelectedGoveeDevices,
  hasGoveeApiKey,
  isPreferredTargetDevice,
  loadAmbientGoveeState,
  loadCachedGoveeDevices,
  loadCachedScenesMap,
  loadSelectedGoveeDeviceIds,
  revertToAmbientNow,
  saveAmbientGoveeState,
  saveSelectedGoveeDeviceIds,
  setDefaultRevertMs,
  setGoveeApiKeyOverride,
  triggerDramaticEffect
} from '../services/goveeService';
import { useBackNavigation } from '../utils/backNavigation';

interface GoveeLightsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const TEMP_BUTTONS = [
  { label: '2200K', k: 2200, desc: 'Candle' },
  { label: '3000K', k: 3000, desc: 'Warm' },
  { label: '4000K', k: 4000, desc: 'Neutral' },
  { label: '5000K', k: 5000, desc: 'Daylight' },
  { label: '6500K', k: 6500, desc: 'Cool' }
];

const REVERT_CHOICES = [
  { label: '5s', ms: 5000 },
  { label: '8s', ms: 8000 },
  { label: '12s', ms: 12000 },
  { label: '20s', ms: 20000 }
];

const QUICK_COLORS = [
  { name: 'Ultramarines', hex: '#2563EB' },
  { name: 'Blood Angels', hex: '#DC2626' },
  { name: 'Necrons', hex: '#10B981' },
  { name: 'Imperial Gold', hex: '#EAB308' },
  { name: 'Warp Purple', hex: '#9333EA' },
  { name: 'Aeldari Teal', hex: '#06B6D4' }
];

export const GoveeLightsModal: React.FC<GoveeLightsModalProps> = ({ isOpen, onClose }) => {
  useBackNavigation(isOpen, onClose);

  const [keyInput, setKeyInput] = useState('');
  const [showKeyEditor, setShowKeyEditor] = useState(false);
  const [keySource, setKeySource] = useState<'local' | 'env' | 'none'>(() => getGoveeApiKeySource());
  const [hasKey, setHasKey] = useState(() => hasGoveeApiKey());

  const [devices, setDevices] = useState<GoveeDevice[]>(() => loadCachedGoveeDevices());
  const [selectedIds, setSelectedIds] = useState<string[]>(() => loadSelectedGoveeDeviceIds());
  const [scenesMap, setScenesMap] = useState<Record<string, GoveeScene[]>>(() => loadCachedScenesMap());
  const [ambient, setAmbient] = useState<GoveeAmbientState>(() => loadAmbientGoveeState());
  const [revertMs, setRevertMs] = useState<number>(() => getDefaultRevertMs());
  const [activeRevert, setActiveRevert] = useState<ActiveRevertInfo | null>(() => getActiveRevertInfo());
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [isDiscovering, setIsDiscovering] = useState(false);
  const [isLoadingScenes, setIsLoadingScenes] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sceneQuery, setSceneQuery] = useState('');
  const [customHex, setCustomHex] = useState(() => loadAmbientGoveeState().rgbHex || '#F59E0B');

  useEffect(() => {
    const sync = () => {
      setKeySource(getGoveeApiKeySource());
      setHasKey(hasGoveeApiKey());
      setDevices(loadCachedGoveeDevices());
      setSelectedIds(loadSelectedGoveeDeviceIds());
      setScenesMap(loadCachedScenesMap());
      setAmbient(loadAmbientGoveeState());
      setRevertMs(getDefaultRevertMs());
      setActiveRevert(getActiveRevertInfo());
    };
    window.addEventListener('wh40k-govee-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('wh40k-govee-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !activeRevert) return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
      const cur = getActiveRevertInfo();
      if (!cur) setActiveRevert(null);
    }, 300);
    return () => window.clearInterval(id);
  }, [isOpen, activeRevert]);

  // Auto-discover devices once when opened with a key and empty cache
  useEffect(() => {
    if (!isOpen || !hasKey || devices.length > 0 || isDiscovering) return;
    void handleDiscover();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, hasKey]);

  const targetDevices = useMemo(
    () => getSelectedGoveeDevices(devices),
    [devices, selectedIds]
  );

  // Merge cached scenes available across selected target devices
  const availableScenes = useMemo(() => {
    const seen = new Set<string>();
    const out: GoveeScene[] = [];
    for (const dev of targetDevices) {
      for (const sc of scenesMap[dev.device] || []) {
        const key = `${sc.kind}:${sc.name.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(sc);
      }
    }
    const q = sceneQuery.trim().toLowerCase();
    const filtered = q ? out.filter((s) => s.name.toLowerCase().includes(q)) : out;
    return filtered.slice(0, 60);
  }, [targetDevices, scenesMap, sceneQuery]);

  if (!isOpen) return null;

  const summarizeResults = (results: ControlResult[], okLabel: string) => {
    const failed = results.filter((r) => !r.ok && r.skipped !== 'unsupported' && r.skipped !== 'deduped');
    const rateLimited = failed.filter((r) => r.skipped === 'rate-limited');
    if (rateLimited.length > 0) {
      setErrorMsg(rateLimited[0].error || 'Rate limit reached — wait a few seconds.');
      setStatusMsg(null);
    } else if (failed.length > 0) {
      setErrorMsg(failed[0].error || 'Some lights did not respond.');
      setStatusMsg(null);
    } else {
      setErrorMsg(null);
      setStatusMsg(okLabel);
    }
  };

  const handleDiscover = async (overrideKey?: string) => {
    setIsDiscovering(true);
    setErrorMsg(null);
    setStatusMsg('Discovering Govee lights...');
    try {
      const found = await discoverGoveeDevices(overrideKey);
      setDevices(found);
      setSelectedIds(loadSelectedGoveeDeviceIds());
      const preferredCount = found.filter(isPreferredTargetDevice).length;
      setStatusMsg(
        found.length === 0
          ? 'Connected, but no Govee devices were returned.'
          : preferredCount > 0
          ? `Found ${found.length} light${found.length === 1 ? '' : 's'} (auto-selected Workstation Lamp / Workshop Ceiling).`
          : `Found ${found.length} light${found.length === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reach Govee Cloud API.');
      setStatusMsg(null);
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleSaveKeyAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = keyInput.trim();
    if (!clean) {
      setErrorMsg('Please enter your Govee API key.');
      return;
    }
    setGoveeApiKeyOverride(clean);
    setKeyInput('');
    setShowKeyEditor(false);
    await handleDiscover(clean);
  };

  const handleClearLocalKey = () => {
    setGoveeApiKeyOverride('');
    setShowKeyEditor(false);
    setStatusMsg('Cleared local Govee API key override.');
    setErrorMsg(null);
  };

  const handleToggleDevice = (deviceId: string) => {
    const cur = new Set(selectedIds);
    if (cur.has(deviceId)) {
      cur.delete(deviceId);
    } else {
      cur.add(deviceId);
    }
    const next = Array.from(cur);
    saveSelectedGoveeDeviceIds(next);
    setSelectedIds(next);
  };

  const handleRefreshScenes = async () => {
    if (targetDevices.length === 0) {
      setErrorMsg('Select at least one light first.');
      return;
    }
    setIsLoadingScenes(true);
    setErrorMsg(null);
    setStatusMsg('Fetching native on-chip scenes...');
    try {
      let total = 0;
      for (const dev of targetDevices) {
        const list = await fetchDeviceScenes(dev);
        total += list.length;
      }
      setScenesMap(loadCachedScenesMap());
      setStatusMsg(`Cached ${total} native scene${total === 1 ? '' : 's'} across ${targetDevices.length} light${targetDevices.length === 1 ? '' : 's'}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load scenes.');
      setStatusMsg(null);
    } finally {
      setIsLoadingScenes(false);
    }
  };

  const runControl = async (fn: () => Promise<ControlResult[]>, okLabel: string) => {
    if (targetDevices.length === 0) {
      setErrorMsg('Select at least one target light first.');
      return;
    }
    setIsSending(true);
    setErrorMsg(null);
    try {
      const res = await fn();
      summarizeResults(res, okLabel);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Command failed.');
    } finally {
      setIsSending(false);
    }
  };

  const handlePresetClick = (preset: GoveePreset) => {
    if (preset.category === 'trigger') {
      void runControl(
        () => triggerDramaticEffect(preset, { durationMs: revertMs, devices: targetDevices }),
        `Triggered "${preset.label}" (auto-reverts in ${Math.round(revertMs / 1000)}s)`
      );
    } else {
      void runControl(
        () => applyGoveePreset(preset, targetDevices),
        `Applied "${preset.label}"`
      );
    }
  };

  const handleSceneClick = (scene: GoveeScene) => {
    const nextAmbient: GoveeAmbientState = {
      mode: 'scene',
      brightness: ambient.brightness || 85,
      scene: { name: scene.name, kind: scene.kind, value: scene.value },
      updatedAt: new Date().toISOString()
    };
    saveAmbientGoveeState(nextAmbient);
    void runControl(
      () => applyAmbientStateToDevices(nextAmbient, targetDevices, { force: true }),
      `Running "${scene.name}" on chip`
    );
  };

  const handleColorTemp = (k: number) => {
    const nextAmbient: GoveeAmbientState = {
      mode: 'temp',
      colorTempK: k,
      brightness: ambient.brightness || 85,
      updatedAt: new Date().toISOString()
    };
    saveAmbientGoveeState(nextAmbient);
    void runControl(
      () => applyAmbientStateToDevices(nextAmbient, targetDevices),
      `Set to ${k}K`
    );
  };

  const handleSolidColor = (hex: string, label?: string) => {
    setCustomHex(hex);
    const nextAmbient: GoveeAmbientState = {
      mode: 'rgb',
      rgbHex: hex,
      brightness: ambient.brightness || 85,
      updatedAt: new Date().toISOString()
    };
    saveAmbientGoveeState(nextAmbient);
    void runControl(
      () => applyAmbientStateToDevices(nextAmbient, targetDevices),
      label ? `Color: ${label}` : `Color: ${hex.toUpperCase()}`
    );
  };

  const handleBrightnessApply = (value: number) => {
    const nextAmbient: GoveeAmbientState = {
      ...ambient,
      mode: ambient.mode === 'off' ? 'temp' : ambient.mode,
      colorTempK: ambient.colorTempK || 3000,
      brightness: value,
      updatedAt: new Date().toISOString()
    };
    saveAmbientGoveeState(nextAmbient);
    void runControl(
      () => applyAmbientStateToDevices(nextAmbient, targetDevices),
      `Brightness: ${value}%`
    );
  };

  const revertSecLeft = activeRevert
    ? Math.max(0, Math.ceil((activeRevert.revertAt - nowTick) / 1000))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl bg-theme-surface border border-theme-border shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-theme-border-subtle flex items-center justify-between gap-3 bg-theme-card/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300 shrink-0">
              <Lightbulb className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-warhammer text-sm sm:text-base font-extrabold text-theme-text truncate">
                Tabletop Govee Lights
              </h2>
              <p className="text-[11px] text-theme-text-muted truncate">
                Direct Cloud OpenAPI • {targetDevices.length} target{targetDevices.length === 1 ? '' : 's'} active
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasKey && (
              <button
                type="button"
                onClick={() => setShowKeyEditor((v) => !v)}
                className="btn-theme-icon w-8 h-8 rounded-lg"
                title="Govee API Key settings"
                aria-label="Govee API Key settings"
              >
                <Key className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-theme-icon w-8 h-8 rounded-lg"
              aria-label="Close Govee Lights"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Active Revert Countdown Banner */}
          {activeRevert && revertSecLeft > 0 && (
            <div className="rounded-xl border border-amber-400/60 bg-amber-500/15 px-3 py-2 flex items-center justify-between gap-2">
              <div className="text-xs text-amber-100 font-semibold">
                <Sparkles className="w-3.5 h-3.5 inline mr-1 text-amber-300" />
                {activeRevert.label} active • reverting in <span className="font-mono font-bold">{revertSecLeft}s</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void runControl(() => revertToAmbientNow(targetDevices), 'Reverted to ambient lighting')
                }
                className="px-2.5 py-1 rounded-lg bg-amber-500/25 border border-amber-300/60 text-amber-100 text-[11px] font-bold flex items-center gap-1 hover:bg-amber-500/35 shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Revert Now</span>
              </button>
            </div>
          )}

          {/* Status / Error feedback */}
          {errorMsg && (
            <div className="rounded-xl border border-red-500/50 bg-red-950/50 px-3 py-2 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {statusMsg && !errorMsg && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* API Key Prompt / Override Form */}
          {(!hasKey || showKeyEditor) && (
            <form
              onSubmit={handleSaveKeyAndConnect}
              className="rounded-xl border border-theme-border bg-theme-card p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-theme-text flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-amber-400" />
                  <span>{hasKey ? 'Update Govee API Key' : 'Enter Your Govee API Key'}</span>
                </h3>
                {keySource !== 'none' && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-theme-bg border border-theme-border-subtle text-theme-text-muted">
                    Source: {keySource === 'local' ? 'Device Override' : 'Build Secret'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-theme-text-secondary">
                Get your key in the Govee Home app: <strong>Profile → Settings → Apply for API Key</strong>. It is stored only in your browser and sent directly to <code className="text-[10px]">openapi.api.govee.com</code>.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="Paste Govee-API-Key..."
                  autoComplete="off"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-theme-bg border border-theme-border text-xs text-theme-text focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={isDiscovering}
                  className="btn-theme-primary px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  {isDiscovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Connect</span>
                </button>
              </div>
              {keySource === 'local' && (
                <button
                  type="button"
                  onClick={handleClearLocalKey}
                  className="text-[11px] text-red-300 hover:text-red-200 font-semibold"
                >
                  Clear saved local override
                </button>
              )}
            </form>
          )}

          {hasKey && (
            <>
              {/* Device Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-theme-text-muted">
                    Target Fixtures
                  </span>
                  <button
                    type="button"
                    disabled={isDiscovering}
                    onClick={() => void handleDiscover()}
                    className="text-[11px] font-semibold text-sky-300 hover:text-sky-200 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${isDiscovering ? 'animate-spin' : ''}`} />
                    <span>Refresh Devices</span>
                  </button>
                </div>

                {devices.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-theme-border p-3 text-center text-xs text-theme-text-muted">
                    No devices cached yet. Tap <strong>Refresh Devices</strong> to discover Workstation Lamp &amp; Workshop Ceiling.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {devices.map((d) => {
                      const active = targetDevices.some((t) => t.device === d.device);
                      const rl = getDeviceRateLimitStatus(d.device);
                      return (
                        <button
                          key={d.device}
                          type="button"
                          onClick={() => handleToggleDevice(d.device)}
                          className={`px-3 py-1.5 rounded-xl border text-left transition-all ${
                            active
                              ? 'bg-amber-500/20 border-amber-400/70 text-theme-text'
                              : 'bg-theme-card border-theme-border-subtle text-theme-text-muted hover:text-theme-text'
                          }`}
                        >
                          <div className="text-xs font-bold flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                active ? 'bg-emerald-400' : 'bg-theme-border'
                              }`}
                            />
                            <span>{d.deviceName}</span>
                          </div>
                          <div className="text-[10px] font-mono text-theme-text-muted">
                            {d.sku} • {rl.remaining}/{rl.maxPerMin} cmds/m
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 40k Dramatic Triggers (with auto-revert) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-theme-text-muted flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-orange-400" />
                    <span>Match Triggers (Auto-Revert)</span>
                  </span>
                  <div className="inline-flex items-center gap-1 bg-theme-bg border border-theme-border-subtle rounded-lg p-0.5">
                    {REVERT_CHOICES.map((c) => (
                      <button
                        key={c.ms}
                        type="button"
                        onClick={() => {
                          setDefaultRevertMs(c.ms);
                          setRevertMs(c.ms);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-colors ${
                          revertMs === c.ms
                            ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                            : 'text-theme-text-muted hover:text-theme-text'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {GOVEE_TABLETOP_PRESETS.filter((p) => p.category === 'trigger').map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isSending}
                      onClick={() => handlePresetClick(p)}
                      className="rounded-xl border border-theme-border-subtle bg-theme-card hover:border-amber-400/60 p-2.5 text-left transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: p.colorHex }}
                        />
                        <span className="text-xs font-bold text-theme-text truncate">{p.label}</span>
                      </div>
                      <span className="text-[10px] text-theme-text-muted block truncate mt-0.5">
                        {p.shortDesc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Tabletop Ambient Presets */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-theme-text-muted flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                  <span>Ambient Presets</span>
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {GOVEE_TABLETOP_PRESETS.filter((p) => p.category === 'ambient').map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isSending}
                      onClick={() => handlePresetClick(p)}
                      className="rounded-xl border border-theme-border-subtle bg-theme-card hover:border-sky-400/60 p-2.5 text-left transition-all active:scale-[0.98] flex items-center justify-between gap-2 disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-theme-text block truncate">{p.label}</span>
                        <span className="text-[10px] text-theme-text-muted block truncate">{p.shortDesc}</span>
                      </div>
                      {p.power === false ? (
                        <Power className="w-4 h-4 text-rose-400 shrink-0" />
                      ) : (
                        <Sun className="w-4 h-4 text-amber-300 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Direct Controls: Power, Brightness, Temp, Solid RGB */}
              <div className="rounded-xl border border-theme-border-subtle bg-theme-card p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-theme-text">Brightness ({ambient.brightness}%)</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        void runControl(
                          async () => {
                            const nextState: GoveeAmbientState = {
                              ...ambient,
                              mode: ambient.mode === 'off' ? 'temp' : ambient.mode,
                              colorTempK: ambient.colorTempK || 3000,
                              updatedAt: new Date().toISOString()
                            };
                            saveAmbientGoveeState(nextState);
                            return applyAmbientStateToDevices(nextState, targetDevices, { force: true });
                          },
                          'Lights turned on'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg border border-emerald-500/50 bg-emerald-500/15 text-emerald-200 text-[11px] font-bold"
                    >
                      On
                    </button>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        void runControl(
                          () => applyGoveePreset(GOVEE_TABLETOP_PRESETS.find((x) => x.id === 'lights-off')!, targetDevices),
                          'Lights turned off'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg border border-rose-500/50 bg-rose-500/15 text-rose-200 text-[11px] font-bold"
                    >
                      Off
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={1}
                  max={100}
                  value={ambient.brightness}
                  onChange={(e) => setAmbient((prev) => ({ ...prev, brightness: Number(e.target.value) }))}
                  onMouseUp={(e) => handleBrightnessApply(Number((e.target as HTMLInputElement).value))}
                  onTouchEnd={(e) => handleBrightnessApply(Number((e.target as HTMLInputElement).value))}
                  className="w-full accent-amber-400"
                />

                {/* Color Temperature */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-theme-text-muted">White Temperature</span>
                  <div className="grid grid-cols-5 gap-1.5">
                    {TEMP_BUTTONS.map((tb) => (
                      <button
                        key={tb.k}
                        type="button"
                        disabled={isSending}
                        onClick={() => handleColorTemp(tb.k)}
                        className={`py-1.5 px-1 rounded-lg border text-center transition-colors ${
                          ambient.mode === 'temp' && ambient.colorTempK === tb.k
                            ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                            : 'bg-theme-bg border-theme-border-subtle text-theme-text-secondary hover:border-amber-400/50'
                        }`}
                      >
                        <div className="text-[10px] font-mono font-bold">{tb.label}</div>
                        <div className="text-[9px] text-theme-text-muted">{tb.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Solid RGB */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-theme-text-muted">Faction / Solid Color</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {QUICK_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        disabled={isSending}
                        onClick={() => handleSolidColor(c.hex, c.name)}
                        className="px-2 py-1 rounded-lg bg-theme-bg border border-theme-border-subtle hover:border-theme-accent/60 text-[10px] font-semibold text-theme-text flex items-center gap-1.5"
                      >
                        <span className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: c.hex }} />
                        <span>{c.name}</span>
                      </button>
                    ))}
                    <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-theme-bg border border-theme-border-subtle cursor-pointer text-[10px] font-semibold text-theme-text">
                      <input
                        type="color"
                        value={customHex}
                        onChange={(e) => setCustomHex(e.target.value)}
                        onBlur={(e) => handleSolidColor(e.target.value)}
                        className="w-4 h-4 rounded bg-transparent border-0 cursor-pointer"
                      />
                      <span>Custom</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Native On-Chip Animated Scenes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-theme-text-muted flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                    <span>Native Hardware Scenes ({availableScenes.length})</span>
                  </span>
                  <button
                    type="button"
                    disabled={isLoadingScenes}
                    onClick={() => void handleRefreshScenes()}
                    className="text-[11px] font-semibold text-sky-300 hover:text-sky-200 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${isLoadingScenes ? 'animate-spin' : ''}`} />
                    <span>Sync Scenes</span>
                  </button>
                </div>

                {availableScenes.length > 0 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-theme-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={sceneQuery}
                      onChange={(e) => setSceneQuery(e.target.value)}
                      placeholder="Filter cached scenes (fire, lightning, aurora...)"
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-theme-bg border border-theme-border-subtle text-xs text-theme-text focus:outline-none focus:border-sky-400"
                    />
                  </div>
                )}

                {availableScenes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-theme-border p-3 text-center text-xs text-theme-text-muted">
                    No scenes cached yet. Tap <strong>Sync Scenes</strong> to cache on-chip animations for smooth 1-call playback.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                    {availableScenes.map((sc) => (
                      <button
                        key={`${sc.kind}:${sc.name}`}
                        type="button"
                        disabled={isSending}
                        onClick={() => handleSceneClick(sc)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                          ambient.mode === 'scene' && ambient.scene?.name === sc.name
                            ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                            : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:text-theme-text hover:border-sky-400/50'
                        }`}
                      >
                        {sc.name}
                        {sc.kind === 'diyScene' && (
                          <span className="ml-1 text-[9px] font-mono text-amber-300">DIY</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
