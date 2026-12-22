import React, { useState, useEffect, useMemo } from 'react';
import { X, Settings, Pencil, Coins, RotateCcw, Palette, Check, Star, Users, Upload, ChevronDown, Radio, Copy, RefreshCw, Unlink, QrCode, Loader2, Wifi, WifiOff } from 'lucide-react';
import { BattleSize, ArmyRoster, DoublesSyncConfig } from '../types/roster';
import { getAllThemes, AppTheme } from '../utils/themeStorage';
import { PlayNowRosterPickerModal } from './playNow/PlayNowRosterPickerModal';
import { ImportRosterModal } from './ImportRosterModal';
import { generateQRCode, qrToSvgDataUrl } from '../utils/qrCode';
import { formatDoublesPairQrPayload, normalizeDoublesPairCode } from '../utils/doublesLiveSync';

interface ListSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  battleSize: BattleSize;
  onUpdateBattleSize: (size: BattleSize) => void;
  includeLegends: boolean;
  onToggleLegends: (enabled: boolean) => void;
  includeSpecialUnits?: boolean;
  onToggleSpecialUnits?: (enabled: boolean) => void;
  rosterName: string;
  onRenameRoster: (newName: string) => void;
  customPointsLimit?: number | null;
  defaultPointsLimit: number;
  onSetCustomPointsLimit: (limit: number | null) => void;
  themeId?: string | null;
  customTheme?: AppTheme | null;
  onSetThemeId?: (themeId: string | null) => void;
  currentRosterId?: string;
  allRosters?: ArmyRoster[];
  doublesEnabled?: boolean;
  onToggleDoubles?: (enabled: boolean) => void;
  partnerRosterId?: string | null;
  onSetPartnerRosterId?: (rosterId: string | null) => void;
  onImportPartnerRoster?: (roster: ArmyRoster) => void;
  doublesSync?: DoublesSyncConfig | null;
  doublesSyncStatus?: 'connecting' | 'connected' | 'waiting' | 'offline' | null;
  onCreateDoublesSync?: () => Promise<void>;
  onJoinDoublesSync?: (pairCode: string) => Promise<void>;
  onToggleDoublesSyncEnabled?: (enabled: boolean) => void;
  onSyncDoublesNow?: () => Promise<void>;
  onDisconnectDoublesSync?: () => void;
}

export const ListSettingsModal: React.FC<ListSettingsModalProps> = ({
  isOpen,
  onClose,
  battleSize,
  onUpdateBattleSize,
  includeLegends,
  onToggleLegends,
  includeSpecialUnits = false,
  onToggleSpecialUnits,
  rosterName,
  onRenameRoster,
  customPointsLimit,
  defaultPointsLimit,
  onSetCustomPointsLimit,
  themeId = null,
  customTheme = null,
  onSetThemeId,
  currentRosterId,
  allRosters = [],
  doublesEnabled = false,
  onToggleDoubles,
  partnerRosterId = null,
  onSetPartnerRosterId,
  onImportPartnerRoster,
  doublesSync = null,
  doublesSyncStatus = null,
  onCreateDoublesSync,
  onJoinDoublesSync,
  onToggleDoublesSyncEnabled,
  onSyncDoublesNow,
  onDisconnectDoublesSync
}) => {
  const [nameDraft, setNameDraft] = useState(rosterName);
  const [pointsDraft, setPointsDraft] = useState<string>(
    String(customPointsLimit || defaultPointsLimit)
  );
  const [availableThemes, setAvailableThemes] = useState<AppTheme[]>(() => getAllThemes());
  const displayedThemes = useMemo(() => {
    if (customTheme && !availableThemes.some((t) => t.id === customTheme.id)) {
      return [...availableThemes, customTheme];
    }
    return availableThemes;
  }, [availableThemes, customTheme]);
  const [partnerPickerOpen, setPartnerPickerOpen] = useState(false);
  const [partnerImportOpen, setPartnerImportOpen] = useState(false);
  const [syncJoinInput, setSyncJoinInput] = useState('');
  const [syncBusy, setSyncBusy] = useState<'create' | 'join' | 'push' | null>(null);
  const [syncError, setSyncError] = useState('');
  const [syncCopied, setSyncCopied] = useState(false);
  const [showSyncQr, setShowSyncQr] = useState(false);

  const doublesSyncQrUrl = useMemo(() => {
    if (!doublesSync?.pairCode) return '';
    try {
      const qr = generateQRCode(formatDoublesPairQrPayload(doublesSync.pairCode), 'M');
      return qrToSvgDataUrl(qr, 3);
    } catch {
      return '';
    }
  }, [doublesSync?.pairCode]);

  const handleCopySyncCode = async () => {
    if (!doublesSync?.pairCode) return;
    try {
      await navigator.clipboard.writeText(doublesSync.pairCode);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = doublesSync.pairCode;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setSyncCopied(true);
    setTimeout(() => setSyncCopied(false), 1800);
  };

  const eligiblePartnerRosters = allRosters.filter((r) => r.id !== currentRosterId);
  const partnerRoster = partnerRosterId
    ? allRosters.find((r) => r.id === partnerRosterId) || null
    : null;

  useEffect(() => {
    if (isOpen) {
      setNameDraft(rosterName);
      setAvailableThemes(getAllThemes());
    }
  }, [isOpen, rosterName]);

  useEffect(() => {
    if (isOpen) {
      setPointsDraft(String(customPointsLimit || defaultPointsLimit));
    }
  }, [isOpen, customPointsLimit, defaultPointsLimit]);

  const isOnslaught = battleSize === 'onslaught';

  if (!isOpen) return null;

  const commitChangesAndClose = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== rosterName) {
      onRenameRoster(trimmed);
    }
    const parsedPts = parseInt(pointsDraft, 10);
    const currentEffectiveLimit = customPointsLimit || defaultPointsLimit;
    if (!isNaN(parsedPts) && parsedPts > 0 && parsedPts !== currentEffectiveLimit) {
      if (parsedPts === defaultPointsLimit) {
        onSetCustomPointsLimit(null);
      } else {
        onSetCustomPointsLimit(parsedPts);
      }
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-theme-border-subtle bg-theme-surface">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-theme-accent/20 border border-theme-accent/40 flex items-center justify-center text-theme-accent-soft">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-warhammer text-base sm:text-lg font-bold text-theme-text">
                List Settings
              </h2>
              <p className="text-xs text-theme-text-muted truncate max-w-xs sm:max-w-sm">
                Configuration for {rosterName}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="btn-theme-icon min-w-[38px] min-h-[38px] rounded-xl"
            aria-label="Close settings"
          >
            <X className="w-4 h-4 stroke-[2]" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          {/* Setting 0: Roster Name */}
          <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5">
            <label
              htmlFor="roster-name-input"
              className="font-warhammer text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2 mb-2"
            >
              <Pencil className="w-4 h-4 text-theme-accent-soft" />
              <span>Roster Name</span>
            </label>
            <input
              id="roster-name-input"
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitChangesAndClose();
                }
              }}
              placeholder="Enter army roster name..."
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-theme-accent"
            />
          </div>

          {/* Setting 1: Custom Points Limit */}
          <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="custom-points-input"
                className="font-warhammer text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2"
              >
                <Coins className="w-4 h-4 text-theme-accent-soft" />
                <span>Points Limit</span>
              </label>
              {customPointsLimit && (
                <button
                  type="button"
                  onClick={() => {
                    onSetCustomPointsLimit(null);
                    setPointsDraft(String(defaultPointsLimit));
                  }}
                  className="text-xs text-theme-text-secondary hover:text-theme-text flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset ({defaultPointsLimit})</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                id="custom-points-input"
                type="number"
                min={100}
                max={20000}
                step={50}
                value={pointsDraft}
                onChange={(e) => setPointsDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitChangesAndClose();
                  }
                }}
                className="w-32 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-sm font-mono font-bold text-slate-100 focus:outline-none focus:border-theme-accent"
              />
              <span className="text-xs text-slate-400 font-medium">pts</span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {[500, 1000, 1500, 2000, 3000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPointsDraft(String(preset))}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                    Number(pointsDraft) === preset
                      ? 'bg-theme-accent/20 text-theme-accent-soft border-theme-accent/50'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Setting 2: Onslaught Battle Size Toggle */}
          <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
            <div>
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-slate-100">
                Onslaught (3,000 pts)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                3,000 pts limit • 4 DP • 6 Enhancements • Up to 4 per unit
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isOnslaught}
              onClick={() => onUpdateBattleSize(isOnslaught ? 'strike-force' : 'onslaught')}
              className={`relative inline-flex h-8 w-14 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none active:scale-95 items-center p-0.5 ${
                isOnslaught
                  ? 'bg-theme-accent ring-2 ring-theme-accent/50'
                  : 'bg-slate-800'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  isOnslaught ? 'translate-x-6' : 'translate-x-0 bg-slate-300'
                }`}
              />
            </button>
          </div>

          {/* Setting 3: Warhammer Legends Toggle */}
          <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-slate-100">
              Include Legends Units
            </h3>

            <button
              type="button"
              role="switch"
              aria-checked={includeLegends}
              onClick={() => onToggleLegends(!includeLegends)}
              className={`relative inline-flex h-8 w-14 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none active:scale-95 items-center p-0.5 ${
                includeLegends
                  ? 'bg-theme-accent ring-2 ring-theme-accent/50'
                  : 'bg-slate-800'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  includeLegends ? 'translate-x-6' : 'translate-x-0 bg-slate-300'
                }`}
              />
            </button>
          </div>

          {/* Setting 3.5: Doubles Mode (2v2 Partner List) */}
          {onToggleDoubles && onSetPartnerRosterId && (
            <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-warhammer text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
                    <Users className="w-4 h-4 text-sky-400" />
                    <span>Doubles Mode (2v2)</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Link a partner&apos;s list to swap between both armies in Play Mode and auto-fill Doubles setup in Play Now.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={doublesEnabled}
                  onClick={() => onToggleDoubles(!doublesEnabled)}
                  className={`relative inline-flex h-8 w-14 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none active:scale-95 items-center p-0.5 ${
                    doublesEnabled
                      ? 'bg-theme-accent ring-2 ring-theme-accent/50'
                      : 'bg-slate-800'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                      doublesEnabled ? 'translate-x-6' : 'translate-x-0 bg-slate-300'
                    }`}
                  />
                </button>
              </div>

              {doublesEnabled && (
                <div className="pt-2 border-t border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Partner&apos;s Army List
                    </span>
                    {partnerRoster && (
                      <button
                        type="button"
                        onClick={() => onSetPartnerRosterId(null)}
                        className="text-[11px] text-slate-400 hover:text-red-400 transition-colors"
                      >
                        Unlink
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPartnerPickerOpen(true)}
                    disabled={eligiblePartnerRosters.length === 0}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-sky-400/70 text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50"
                  >
                    {partnerRoster ? (
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-100 truncate">
                          {partnerRoster.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {partnerRoster.subFactionName || partnerRoster.factionName}
                          {partnerRoster.detachments?.[0]?.name
                            ? ` • ${partnerRoster.detachments[0].name}`
                            : ''}
                        </div>
                      </div>
                    ) : (
                      <span className="text-sm text-slate-400">
                        {eligiblePartnerRosters.length === 0
                          ? 'No other saved lists yet'
                          : 'Choose saved partner list...'}
                      </span>
                    )}
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  {onImportPartnerRoster && (
                    <button
                      type="button"
                      onClick={() => setPartnerImportOpen(true)}
                      className="btn-theme-secondary w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Import Partner&apos;s List (Paste / QR / JSON)</span>
                    </button>
                  )}

                  {/* Live Cloud Sync for Shared Doubles Lists */}
                  {onCreateDoublesSync && onJoinDoublesSync && (
                    <div className="mt-3 pt-3 border-t border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Radio
                            className={`w-3.5 h-3.5 ${
                              doublesSync?.pairCode && doublesSync.enabled
                                ? doublesSyncStatus === 'offline'
                                  ? 'text-amber-400'
                                  : 'text-emerald-400 animate-pulse'
                                : 'text-sky-400'
                            }`}
                          />
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-200">
                            Live Shared Doubles Sync
                          </span>
                        </div>
                        {doublesSync?.pairCode && onToggleDoublesSyncEnabled && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={doublesSync.enabled}
                            onClick={() => onToggleDoublesSyncEnabled(!doublesSync.enabled)}
                            title={doublesSync.enabled ? 'Pause automatic live updates' : 'Resume automatic live updates'}
                            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out items-center p-0.5 ${
                              doublesSync.enabled ? 'bg-emerald-500' : 'bg-slate-700'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 ${
                                doublesSync.enabled ? 'translate-x-5' : 'translate-x-0 bg-slate-300'
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      {doublesSync?.pairCode ? (
                        <div className="rounded-xl bg-slate-900/90 border border-slate-700/80 p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5">
                              {doublesSyncStatus === 'offline' ? (
                                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                              ) : (
                                <Wifi
                                  className={`w-3.5 h-3.5 ${
                                    !doublesSync.enabled
                                      ? 'text-slate-500'
                                      : doublesSyncStatus === 'connected'
                                      ? 'text-emerald-400'
                                      : 'text-sky-400'
                                  }`}
                                />
                              )}
                              <span className="font-semibold text-slate-200">
                                {!doublesSync.enabled
                                  ? 'Live updates paused'
                                  : doublesSyncStatus === 'offline'
                                  ? 'Offline (will sync on reconnect)'
                                  : doublesSyncStatus === 'connected'
                                  ? 'Synced live with partner'
                                  : 'Waiting for partner to join...'}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] uppercase text-slate-400">
                              Slot {doublesSync.slot}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800">
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                                Shared Pair Code
                              </div>
                              <div className="font-mono text-lg font-black tracking-[0.2em] text-emerald-300">
                                {doublesSync.pairCode}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={handleCopySyncCode}
                                className="btn-theme-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1"
                              >
                                {syncCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                <span>{syncCopied ? 'Copied' : 'Copy'}</span>
                              </button>
                              {doublesSyncQrUrl && (
                                <button
                                  type="button"
                                  onClick={() => setShowSyncQr((v) => !v)}
                                  className="btn-theme-secondary px-2 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1"
                                  title="Show/Hide Pair QR Code"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {showSyncQr && doublesSyncQrUrl && (
                            <div className="flex flex-col items-center gap-1.5 pt-1">
                              <div className="p-2 rounded-xl bg-white">
                                <img src={doublesSyncQrUrl} alt={`Doubles Sync ${doublesSync.pairCode} QR`} className="w-36 h-36 block" />
                              </div>
                              <p className="text-[10px] text-slate-400 text-center">
                                Partner enters code <strong>{doublesSync.pairCode}</strong> in their List Settings → Doubles Mode.
                              </p>
                            </div>
                          )}

                          {syncError && (
                            <p className="text-[11px] text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-2.5 py-1.5">
                              {syncError}
                            </p>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                            <span className="text-slate-400 truncate">
                              {doublesSync.lastSyncedAt
                                ? `Updated ${new Date(doublesSync.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                : 'Auto-syncs on every edit'}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {onSyncDoublesNow && (
                                <button
                                  type="button"
                                  disabled={syncBusy !== null}
                                  onClick={async () => {
                                    setSyncBusy('push');
                                    setSyncError('');
                                    try {
                                      await onSyncDoublesNow();
                                    } catch (err) {
                                      setSyncError(err instanceof Error ? err.message : 'Sync failed.');
                                    } finally {
                                      setSyncBusy(null);
                                    }
                                  }}
                                  className="text-sky-300 hover:text-sky-200 font-semibold flex items-center gap-1 disabled:opacity-50"
                                >
                                  <RefreshCw className={`w-3 h-3 ${syncBusy === 'push' ? 'animate-spin' : ''}`} />
                                  <span>Sync Now</span>
                                </button>
                              )}
                              {onDisconnectDoublesSync && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowSyncQr(false);
                                    setSyncError('');
                                    onDisconnectDoublesSync();
                                  }}
                                  className="text-red-400 hover:text-red-300 font-semibold flex items-center gap-1"
                                >
                                  <Unlink className="w-3 h-3" />
                                  <span>Unlink</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            Sync both players&apos; lists automatically via cloud so roster tweaks update in real time without re-importing.
                          </p>

                          <button
                            type="button"
                            disabled={syncBusy !== null}
                            onClick={async () => {
                              setSyncBusy('create');
                              setSyncError('');
                              try {
                                await onCreateDoublesSync();
                              } catch (err) {
                                setSyncError(err instanceof Error ? err.message : 'Could not create live sync pair.');
                              } finally {
                                setSyncBusy(null);
                              }
                            }}
                            className="btn-theme-primary w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                          >
                            {syncBusy === 'create' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}
                            <span>{syncBusy === 'create' ? 'Creating Pair Code...' : 'Enable Live Sync (Create Pair Code)'}</span>
                          </button>

                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={syncJoinInput}
                              onChange={(e) => {
                                setSyncJoinInput(normalizeDoublesPairCode(e.target.value));
                                if (syncError) setSyncError('');
                              }}
                              maxLength={6}
                              placeholder="Partner code (e.g. K7M9P2)"
                              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest uppercase text-slate-100 placeholder:tracking-normal placeholder:font-sans placeholder:font-normal placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                            />
                            <button
                              type="button"
                              disabled={syncBusy !== null || syncJoinInput.length !== 6}
                              onClick={async () => {
                                setSyncBusy('join');
                                setSyncError('');
                                try {
                                  await onJoinDoublesSync(syncJoinInput);
                                  setSyncJoinInput('');
                                } catch (err) {
                                  setSyncError(err instanceof Error ? err.message : 'Could not join Doubles Sync pair.');
                                } finally {
                                  setSyncBusy(null);
                                }
                              }}
                              className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                            >
                              {syncBusy === 'join' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{syncBusy === 'join' ? 'Joining...' : 'Join'}</span>
                            </button>
                          </div>

                          {syncError && (
                            <p className="text-[11px] text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-2.5 py-1.5">
                              {syncError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Setting 4: Special / House-Rule Units Toggle */}
          {onToggleSpecialUnits && (
            <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-warhammer text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400/30" />
                  <span>Include Special Units</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Enable custom house-rule &amp; narrative units (indicated with ★)
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={includeSpecialUnits}
                onClick={() => onToggleSpecialUnits(!includeSpecialUnits)}
                className={`relative inline-flex h-8 w-14 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none active:scale-95 items-center p-0.5 ${
                  includeSpecialUnits
                    ? 'bg-theme-accent ring-2 ring-theme-accent/50'
                    : 'bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    includeSpecialUnits ? 'translate-x-6' : 'translate-x-0 bg-slate-300'
                  }`}
                />
              </button>
            </div>
          )}

          {/* Setting 4: Roster UI Theme */}
          {onSetThemeId && (
            <div className="bg-slate-850 border border-slate-750 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-theme-accent-soft" />
                  <h3 className="font-warhammer text-sm sm:text-base font-bold text-slate-100">
                    Roster UI Theme
                  </h3>
                </div>
                {themeId && (
                  <button
                    type="button"
                    onClick={() => onSetThemeId(null)}
                    className="text-xs text-theme-text-secondary hover:text-theme-text flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Use Global</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onSetThemeId(null)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                    !themeId
                      ? 'bg-theme-accent/20 border-theme-accent/60 text-theme-accent-soft'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="text-xs font-semibold truncate">Global Default</span>
                  {!themeId && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>

                {displayedThemes.map((t) => {
                  const isSelected = themeId === t.id;
                  const isImportedOnly =
                    Boolean(customTheme && t.id === customTheme.id) &&
                    !availableThemes.some((at) => at.id === t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSetThemeId(t.id)}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                        isSelected
                          ? 'bg-theme-accent/20 border-theme-accent/60 text-theme-accent-soft'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full border border-white/20 shrink-0 flex items-center justify-center"
                          style={{ background: t.bgColor }}
                        >
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ background: t.accentColor }}
                          />
                        </span>
                        <span className="text-xs font-semibold truncate">{t.name}</span>
                        {isImportedOnly && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">
                            Shared
                          </span>
                        )}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-900/90 flex justify-end">
          <button
            type="button"
            onClick={commitChangesAndClose}
            className="btn-theme-primary w-full sm:w-auto min-h-[42px] px-6 rounded-xl text-sm tracking-wide"
          >
            Done
          </button>
        </div>

      </div>

      {onSetPartnerRosterId && (
        <PlayNowRosterPickerModal
          isOpen={partnerPickerOpen}
          onClose={() => setPartnerPickerOpen(false)}
          rosters={eligiblePartnerRosters}
          selectedRosterId={partnerRosterId || ''}
          onSelectRoster={(id) => onSetPartnerRosterId(id)}
          title="Select Partner's Army List"
          accent="sky"
        />
      )}

      {onImportPartnerRoster && (
        <ImportRosterModal
          isOpen={partnerImportOpen}
          initialTab="paste"
          onClose={() => setPartnerImportOpen(false)}
          onImportRoster={(imported) => {
            onImportPartnerRoster(imported);
            setPartnerImportOpen(false);
          }}
        />
      )}
    </div>
  );
};
