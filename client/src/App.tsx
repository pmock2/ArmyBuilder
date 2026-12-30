import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { ArmyRoster, BattleSize, Datasheet, SelectedUnit, SelectedDetachment, getUnitRole, isLegendsUnit, isSpecialUnit, isUnitAllowedForChapter, isEnhancementEligibleForUnit, getMandatoryEnhancementForUnit, normalizeDetachmentName, hasHoundpackLance, isRetinueUnit, hasAttachedCryptek, getUnitBaseCostForModelCount, getEffectiveGroupMaxCount, clampSelectedOptionsForModelCount } from './types/roster';
import {
  createDoublesSyncPair,
  joinDoublesSyncPair,
  pushDoublesRosterSlot,
  subscribeDoublesPair
} from './utils/doublesLiveSync';
import { FactionDetail, FactionSummary } from './types/faction';
import factionsIndexData from './data/factions_index.json';
import { clearShareImportFromUrl, decodeShareCodeToRoster, extractShareCodeFromInput } from './utils/rosterShareCodec';
import { getSpecialUnitsForFaction } from './data/specialUnits';
import { loadAllRosters, saveRoster, markRosterViewed, deleteRoster, duplicateRoster, loadActiveRosterId, saveActiveRosterId, loadPlayMode, savePlayMode } from './utils/storage';
import { validateClientRoster, BATTLE_SIZE_CONFIGS } from './utils/validator';
import { LandingPage } from './components/LandingPage';
import CreateArmyModal from './components/CreateArmyModal';
import { Navbar } from './components/Navbar';
import { DetachmentSelector } from './components/DetachmentSelector';
import { getUnlockedDispositions } from './components/ForceDispositionSelector';
import { UnitSection } from './components/UnitSection';
import { DestroyedUnitsSection } from './components/DestroyedUnitsSection';
import { DatasheetModal } from './components/DatasheetModal';
import { UnitBrowserModal } from './components/UnitBrowserModal';
import { ValidationDrawer } from './components/ValidationDrawer';
import { ExportModal, ExportFormat } from './components/ExportModal';
import { ListSettingsModal } from './components/ListSettingsModal';
import { AiSettingsModal } from './components/AiSettingsModal';
import { AiArmyCreatorModal } from './components/AiArmyCreatorModal';
import { AiRulesAssistant } from './components/AiRulesAssistant';
import { AiListEvaluatorModal } from './components/AiListEvaluatorModal';
import { FeedbackModal } from './components/FeedbackModal';
import { GoveeLightsModal } from './components/GoveeLightsModal';
import { loadUserTickets } from './utils/userTickets';
import { StagingBanner } from './components/StagingBanner';
import { InstallPromptBanner } from './components/InstallPromptBanner';
import { useBackNavigation } from './utils/backNavigation';
import { applyThemeToDocument, initTheme, resolveRosterTheme } from './utils/themeStorage';
import {
  RosterPlayState,
  UnitPlayState,
  ArmyRulePlayState,
  loadRosterPlayState,
  saveRosterPlayState,
  loadArmyRulePlayState,
  saveArmyRulePlayState,
  hasArmyRulePlayStateChanges,
  clearRosterPlayState,
  setUnitPlayRemaining,
  stepUnitPlayRemaining,
  patchUnitPlayState,
  resetAllKaTahInPlayState,
  clearAllOrdersInPlayState,
  clearAllRiledUpInPlayState,
  clearAllBattleShockInPlayState,
  countBattleShockedUnitsInPlayState,
  isUnitDestroyedInPlay,
  isUnitConsolidatedUnderBodyguard
} from './utils/playTracking';
import { loadActivePlayNowGame } from './utils/playNowStorage';
import { OpponentRosterEntry } from './components/PlayMathHammerPanel';
import { detectTrackableArmyRule } from './utils/armyRuleTracking';
import { hasApiKey } from './services/geminiService';
import { Shield, Sparkles, BookOpen, Plus, RotateCcw, Swords, ArrowLeft, Users, AlertCircle, AlertTriangle, X } from 'lucide-react';
import { BackroomsDarknessOverlay } from './components/BackroomsDarknessOverlay';
import {
  isBackroomsTriggerName,
  loadBackroomsCorruptedState,
  saveBackroomsCorruptedState
} from './utils/backroomsCorruption';

const BackroomsMode = lazy(() => import('./components/BackroomsMode'));

export const App: React.FC = () => {
  const [rosters, setRosters] = useState<ArmyRoster[]>(() => loadAllRosters());
  const [isImportingFromUrl, setIsImportingFromUrl] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(extractShareCodeFromInput(window.location.href));
  });
  const [urlImportError, setUrlImportError] = useState<string | null>(null);
  const [urlImportWarnings, setUrlImportWarnings] = useState<string[]>([]);
  const [isBackroomsActive, setIsBackroomsActive] = useState(false);
  const [isDarkCorrupted, setIsDarkCorrupted] = useState<boolean>(() => loadBackroomsCorruptedState());

  const handleBackroomsCollect = () => {
    setIsBackroomsActive(false);
    setIsDarkCorrupted(true);
    saveBackroomsCorruptedState(true);
  };

  const handleBackroomsExit = () => {
    setIsBackroomsActive(false);
  };

  const handleRestoreLights = () => {
    setIsDarkCorrupted(false);
    saveBackroomsCorruptedState(false);
  };
  const [activeRoster, setActiveRoster] = useState<ArmyRoster | null>(() => {
    if (typeof window !== 'undefined' && extractShareCodeFromInput(window.location.href)) {
      return null;
    }
    const loaded = loadAllRosters();
    const savedActiveId = loadActiveRosterId();
    if (!savedActiveId) return null;
    return loaded.find(r => r.id === savedActiveId) || null;
  });
  const [factionData, setFactionData] = useState<FactionDetail | null>(null);
  const [isLoadingFaction, setIsLoadingFaction] = useState(false);

  // Modals state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isBrowserModalOpen, setIsBrowserModalOpen] = useState(false);
  const [browserRoleFilter, setBrowserRoleFilter] = useState('All');
  const [isValidationDrawerOpen, setIsValidationDrawerOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState<ExportFormat>('share');
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isPlayMode, setIsPlayMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && extractShareCodeFromInput(window.location.href)) {
      return false;
    }
    return loadPlayMode();
  });
  const [playState, setPlayState] = useState<RosterPlayState>(() => {
    const savedActiveId = loadActiveRosterId();
    return savedActiveId ? loadRosterPlayState(savedActiveId) : {};
  });
  const [armyRuleState, setArmyRuleState] = useState<ArmyRulePlayState>(() => {
    const savedActiveId = loadActiveRosterId();
    return savedActiveId ? loadArmyRulePlayState(savedActiveId) : {};
  });
  const [activeDatasheetUnitId, setActiveDatasheetUnitId] = useState<string | null>(null);
  const [isAiSettingsModalOpen, setIsAiSettingsModalOpen] = useState(false);
  const [isAiArmyCreatorOpen, setIsAiArmyCreatorOpen] = useState(false);
  const [isAiRulesAssistantOpen, setIsAiRulesAssistantOpen] = useState(false);
  const [isAiEvaluatorOpen, setIsAiEvaluatorOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isGoveeModalOpen, setIsGoveeModalOpen] = useState(false);
  const [trackedTicketsCount, setTrackedTicketsCount] = useState<number>(() => loadUserTickets().length);
  const [pendingAiFeature, setPendingAiFeature] = useState<'creator' | 'rules' | 'evaluator' | null>(null);
  const [returnToPlayNow, setReturnToPlayNow] = useState(false);
  const [landingInitialNav, setLandingInitialNav] = useState<'armies' | 'play'>('armies');
  const [autoResumePlayNow, setAutoResumePlayNow] = useState(false);
  const [doublesAnchorId, setDoublesAnchorId] = useState<string | null>(null);
  const [doublesSyncStatuses, setDoublesSyncStatuses] = useState<Record<string, 'connecting' | 'connected' | 'waiting' | 'offline'>>({});
  const lastPushedDoublesFingerprintRef = useRef<Record<string, string>>({});
  const [playHomeAnchorId, setPlayHomeAnchorId] = useState<string | null>(null);
  const [playOpponentRosterIds, setPlayOpponentRosterIds] = useState<[string | null, string | null]>(() => {
    try {
      const raw = localStorage.getItem('wh40k_11e_play_opp_rosters');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return [typeof parsed[0] === 'string' ? parsed[0] : null, typeof parsed[1] === 'string' ? parsed[1] : null];
        }
      }
    } catch {
      // ignore
    }
    return [null, null];
  });

  useEffect(() => {
    try {
      localStorage.setItem('wh40k_11e_play_opp_rosters', JSON.stringify(playOpponentRosterIds));
    } catch {
      // ignore
    }
  }, [playOpponentRosterIds]);

  // Android / mobile hardware Back button navigation stack
  useBackNavigation(Boolean(activeRoster), () => {
    setIsPlayMode(false);
    setUrlImportWarnings([]);
    setRosters(loadAllRosters());
    setActiveRoster(null);
  });
  useBackNavigation(Boolean(activeRoster) && isPlayMode, () => setIsPlayMode(false));
  useBackNavigation(isCreateModalOpen, () => setIsCreateModalOpen(false));
  useBackNavigation(isBrowserModalOpen, () => setIsBrowserModalOpen(false));
  useBackNavigation(isValidationDrawerOpen, () => setIsValidationDrawerOpen(false));
  useBackNavigation(isExportModalOpen, () => setIsExportModalOpen(false));
  useBackNavigation(isSettingsModalOpen, () => setIsSettingsModalOpen(false));
  useBackNavigation(isAiSettingsModalOpen, () => setIsAiSettingsModalOpen(false));
  useBackNavigation(isAiArmyCreatorOpen, () => setIsAiArmyCreatorOpen(false));
  useBackNavigation(isAiRulesAssistantOpen, () => setIsAiRulesAssistantOpen(false));
  useBackNavigation(isAiEvaluatorOpen, () => setIsAiEvaluatorOpen(false));
  useBackNavigation(isFeedbackOpen, () => setIsFeedbackOpen(false));
  useBackNavigation(isGoveeModalOpen, () => setIsGoveeModalOpen(false));

  // Background Live Doubles Sync subscriptions (auto-updates partner lists in real time!)
  const syncedDoublesKey = rosters
    .filter((r) => r.doublesEnabled && r.doublesSync?.enabled && r.doublesSync.pairCode)
    .map((r) => `${r.id}:${r.doublesSync!.pairCode}:${r.doublesSync!.slot}:${r.doublesSync!.collection || 'doublesSync'}`)
    .sort()
    .join('|');

  useEffect(() => {
    const allCurrent = loadAllRosters();
    const syncedRosters = allCurrent.filter(
      (r) => r.doublesEnabled && r.doublesSync?.enabled && r.doublesSync.pairCode
    );
    if (syncedRosters.length === 0) return;

    const unsubs = syncedRosters.map((host) => {
      const cfg = host.doublesSync!;
      return subscribeDoublesPair(cfg, factionsIndexData as FactionSummary[], {
        onStatusChange: (status) => {
          setDoublesSyncStatuses((prev) =>
            prev[host.id] === status ? prev : { ...prev, [host.id]: status }
          );
        },
        onPartnerSlotChanged: (decodedPartner, meta) => {
          const latestAll = loadAllRosters();
          const freshHost = latestAll.find((r) => r.id === host.id);
          if (!freshHost || !freshHost.doublesSync?.enabled) return;

          const existingPartner = freshHost.partnerRosterId
            ? latestAll.find((r) => r.id === freshHost.partnerRosterId) || null
            : null;
          const preservedId = existingPartner ? existingPartner.id : decodedPartner.id;

          const mergedPartner: ArmyRoster = {
            ...decodedPartner,
            id: preservedId,
            createdAt: existingPartner?.createdAt || decodedPartner.createdAt,
            updatedAt: meta.updatedAt || new Date().toISOString()
          };
          saveRoster(mergedPartner);

          const updatedHost: ArmyRoster = {
            ...freshHost,
            doublesEnabled: true,
            partnerRosterId: preservedId,
            doublesSync: {
              ...freshHost.doublesSync,
              lastSyncedAt: meta.updatedAt || new Date().toISOString(),
              lastPartnerRevision: meta.revision
            }
          };
          saveRoster(updatedHost);

          const refreshedAll = loadAllRosters();
          setRosters(refreshedAll);
          setActiveRoster((prev) => {
            if (!prev) return prev;
            if (prev.id === preservedId) return mergedPartner;
            if (prev.id === updatedHost.id) {
              return {
                ...prev,
                partnerRosterId: preservedId,
                doublesSync: updatedHost.doublesSync
              };
            }
            return prev;
          });
        },
        onError: (err) => {
          console.warn('Doubles live sync error:', err);
        }
      });
    });

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [syncedDoublesKey]);

  // Debounced auto-push whenever the active roster with live Doubles Sync is edited
  useEffect(() => {
    if (!activeRoster?.doublesEnabled || !activeRoster.doublesSync?.enabled || !activeRoster.doublesSync.pairCode) {
      return;
    }
    const fingerprint = JSON.stringify({
      n: activeRoster.name,
      f: activeRoster.factionId,
      sf: activeRoster.subFactionId,
      sfn: activeRoster.subFactionName,
      bs: activeRoster.battleSize,
      cp: activeRoster.customPointsLimit,
      d: activeRoster.detachments.map((d) => d.id || d.name),
      fd: activeRoster.forceDisposition,
      lg: activeRoster.includeLegends,
      sp: activeRoster.includeSpecialUnits,
      nt: activeRoster.notes,
      u: activeRoster.units.map((u) => ({
        id: u.datasheetId,
        m: u.modelsCount,
        w: u.isWarlord,
        hc: u.isHoundpackCharacter,
        e: u.enhancement?.id || u.enhancement?.name,
        o: u.selectedOptions,
        al: u.attachedLeaderId,
        as: u.attachedSupportId,
        ar: u.attachedRetinueId,
        em: u.embarkedUnitIds
      }))
    });

    const prevFp = lastPushedDoublesFingerprintRef.current[activeRoster.id];
    if (prevFp === undefined) {
      // Seed initial fingerprint when opening the list; avoid spurious push on open
      lastPushedDoublesFingerprintRef.current[activeRoster.id] = fingerprint;
      return;
    }
    if (prevFp === fingerprint) return;

    const targetRoster = activeRoster;
    const syncCfg = activeRoster.doublesSync;
    const timer = window.setTimeout(() => {
      pushDoublesRosterSlot(syncCfg, targetRoster)
        .then((syncedAt) => {
          lastPushedDoublesFingerprintRef.current[targetRoster.id] = fingerprint;
          const fresh = loadAllRosters().find((r) => r.id === targetRoster.id);
          if (fresh && fresh.doublesSync) {
            const stamped: ArmyRoster = {
              ...fresh,
              doublesSync: { ...fresh.doublesSync, lastSyncedAt: syncedAt }
            };
            saveRoster(stamped);
            setRosters(loadAllRosters());
            setActiveRoster((prev) =>
              prev && prev.id === targetRoster.id && prev.doublesSync
                ? { ...prev, doublesSync: { ...prev.doublesSync, lastSyncedAt: syncedAt } }
                : prev
            );
          }
        })
        .catch((err) => console.warn('Failed to push live doubles roster update:', err));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [activeRoster]);

  // 1. Persist Active Roster ID & Play Mode across mobile browser reloads / sleep wakeups
  useEffect(() => {
    if (isImportingFromUrl) return;
    saveActiveRosterId(activeRoster?.id || null);
    setActiveDatasheetUnitId(null);
    if (activeRoster?.id) {
      markRosterViewed(activeRoster.id);
      setRosters(loadAllRosters());
      setPlayState(loadRosterPlayState(activeRoster.id));
      setArmyRuleState(loadArmyRulePlayState(activeRoster.id));
    } else {
      setPlayState({});
      setArmyRuleState({});
    }
  }, [activeRoster?.id, isImportingFromUrl]);

  // Handle shared roster links (#import=40K1Z:... or ?import=40K1Z:...) on initial load and hashchange
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    let activeAttempt = 0;

    const importFromCurrentUrl = async () => {
      const shareCode = extractShareCodeFromInput(window.location.href);
      if (!shareCode) {
        setIsImportingFromUrl(false);
        return;
      }

      const attemptId = ++activeAttempt;
      setIsImportingFromUrl(true);
      setUrlImportError(null);
      setUrlImportWarnings([]);

      try {
        const factionsIndex = factionsIndexData as FactionSummary[];
        const { roster, warnings } = await decodeShareCodeToRoster(shareCode, factionsIndex);
        if (cancelled || attemptId !== activeAttempt) return;

        clearShareImportFromUrl();
        setIsPlayMode(false);
        setReturnToPlayNow(false);
        setLandingInitialNav('armies');
        setAutoResumePlayNow(false);
        setDoublesAnchorId(null);
        setIsCreateModalOpen(false);
        setIsBrowserModalOpen(false);
        setIsValidationDrawerOpen(false);
        setIsExportModalOpen(false);
        setIsSettingsModalOpen(false);
        setIsAiSettingsModalOpen(false);
        setIsAiArmyCreatorOpen(false);
        setIsAiRulesAssistantOpen(false);
        setIsAiEvaluatorOpen(false);
        setIsFeedbackOpen(false);

        const updated = saveRoster(roster, { markViewed: true });
        setRosters(updated);
        setActiveRoster(updated.find((r) => r.id === roster.id) || roster);
        setUrlImportWarnings(warnings);
        if (isBackroomsTriggerName(roster.name)) {
          setIsBackroomsActive(true);
        }
      } catch (err: any) {
        if (cancelled || attemptId !== activeAttempt) return;
        setUrlImportError(err?.message || 'Unable to open the linked army list.');
      } finally {
        if (!cancelled && attemptId === activeAttempt) {
          setIsImportingFromUrl(false);
        }
      }
    };

    void importFromCurrentUrl();

    const handleHashChange = () => {
      void importFromCurrentUrl();
    };
    window.addEventListener('hashchange', handleHashChange);

    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  useEffect(() => {
    savePlayMode(isPlayMode);
  }, [isPlayMode]);

  // Apply per-roster UI theme when viewing an army list, or restore global theme on home page
  useEffect(() => {
    const resolved = resolveRosterTheme(activeRoster?.themeId, activeRoster?.customTheme);
    if (resolved) {
      applyThemeToDocument(resolved);
      return;
    }
    initTheme();
  }, [activeRoster?.id, activeRoster?.themeId, activeRoster?.customTheme]);

  // 1b. Auto-hydrate ALL saved rosters in localStorage when a new GW rules/points data patch ships
  useEffect(() => {
    const DATA_VERSION = 'v1.7.3-2026-12-10';
    const STORAGE_KEY = 'wh40k_11e_data_patch_version';
    try {
      if (localStorage.getItem(STORAGE_KEY) === DATA_VERSION) return;
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    (async () => {
      const saved = loadAllRosters();
      if (saved.length === 0) {
        try { localStorage.setItem(STORAGE_KEY, DATA_VERSION); } catch {}
        return;
      }

      const uniqueFactions = Array.from(new Set(saved.map(r => r.factionId).filter(Boolean)));
      const factionMap = new Map<string, FactionDetail>();
      await Promise.all(
        uniqueFactions.map(async (fId) => {
          try {
            const res = await fetch(`${import.meta.env.BASE_URL}data/factions/${fId}.json`, { cache: 'no-cache' });
            if (res.ok) {
              factionMap.set(fId, await res.json());
              return;
            }
          } catch {}
          try {
            const apiRes = await fetch(`/api/factions/${fId}`, { cache: 'no-cache' });
            if (apiRes.ok) factionMap.set(fId, await apiRes.json());
          } catch {}
        })
      );

      if (cancelled) return;
      let anyUpdated = false;
      for (const r of saved) {
        const data = factionMap.get(r.factionId);
        if (!data || !data.units) continue;
        let rosterChanged = false;

        const nextDets = (r.detachments || []).map(det => {
          const freshDet = (data.detachments || []).find(
            fd => fd.id === det.id || normalizeDetachmentName(fd.name) === normalizeDetachmentName(det.name)
          );
          if (!freshDet) return det;
          if (JSON.stringify(det.rules || []) !== JSON.stringify(freshDet.rules || []) || det.dpCost !== freshDet.dpCost) {
            rosterChanged = true;
            return freshDet;
          }
          return det;
        });

        const specialUnits = getSpecialUnitsForFaction({
          factionId: r.factionId,
          factionName: r.factionName,
          subFactionName: r.subFactionName,
          superFaction: r.superFaction
        });
        const allKnown = [...data.units, ...specialUnits];

        const nextUnits = (r.units || []).map(u => {
          const freshDs = allKnown.find(du => du.id === u.datasheetId || du.name === u.name);
          if (!freshDs) return u;
          let nu = u;
          const costChanged =
            JSON.stringify(u.datasheet.costTiers || []) !== JSON.stringify(freshDs.costTiers || []) ||
            u.datasheet.baseCost !== freshDs.baseCost;
          if (
            costChanged ||
            JSON.stringify(u.datasheet.stats || {}) !== JSON.stringify(freshDs.stats || {}) ||
            JSON.stringify(u.datasheet.rangedWeapons || []) !== JSON.stringify(freshDs.rangedWeapons || []) ||
            JSON.stringify(u.datasheet.meleeWeapons || []) !== JSON.stringify(freshDs.meleeWeapons || []) ||
            JSON.stringify(u.datasheet.abilities || []) !== JSON.stringify(freshDs.abilities || []) ||
            JSON.stringify(u.datasheet.wargearGroups || []) !== JSON.stringify(freshDs.wargearGroups || []) ||
            JSON.stringify(u.datasheet.duplicatePenalties || []) !== JSON.stringify(freshDs.duplicatePenalties || []) ||
            JSON.stringify(u.datasheet.keywords || []) !== JSON.stringify(freshDs.keywords || [])
          ) {
            const nextModels = Math.min(Math.max(u.modelsCount || 1, freshDs.minModels || 1), freshDs.maxModels || freshDs.minModels || 1);
            const nextCost = costChanged ? getUnitBaseCostForModelCount(freshDs, nextModels) : u.cost;
            nu = { ...nu, modelsCount: nextModels, cost: nextCost, isLeader: freshDs.isLeader, isSupport: freshDs.isSupport, datasheet: freshDs };
            rosterChanged = true;
          }
          if (nu.enhancement && data.enhancements) {
            const freshEnh = data.enhancements.find(e => e.id === nu.enhancement?.id || e.name === nu.enhancement?.name);
            if (freshEnh && JSON.stringify(nu.enhancement) !== JSON.stringify(freshEnh)) {
              nu = { ...nu, enhancement: freshEnh };
              rosterChanged = true;
            }
          }
          return nu;
        });

        if (rosterChanged) {
          saveRoster({ ...r, detachments: nextDets, units: nextUnits }, { preserveTimestamps: true });
          anyUpdated = true;
        }
      }

      try { localStorage.setItem(STORAGE_KEY, DATA_VERSION); } catch {}
      if (anyUpdated && !cancelled) {
        const refreshed = loadAllRosters();
        setRosters(refreshed);
        setActiveRoster(prev => (prev ? refreshed.find(x => x.id === prev.id) || prev : null));
      }
    })();

    return () => { cancelled = true; };
  }, []);

  // 2. Fetch Faction Data when Active Roster Changes
  useEffect(() => {
    if (!activeRoster) {
      setFactionData(null);
      return;
    }

    const hydrateRosterUnits = (data: FactionDetail) => {
      if (!data.units || !activeRoster) return;
      let changed = false;

      // Hydrate selected detachments with latest rules/descriptions from indexed data
      let hydratedDetachments = activeRoster.detachments;
      if (data.detachments && activeRoster.detachments.length > 0) {
        hydratedDetachments = activeRoster.detachments.map(det => {
          const freshDet = data.detachments.find(
            fd => fd.id === det.id || normalizeDetachmentName(fd.name) === normalizeDetachmentName(det.name)
          );
          if (!freshDet) return det;
          const oldRulesJson = JSON.stringify(det.rules || []);
          const newRulesJson = JSON.stringify(freshDet.rules || []);
          if (oldRulesJson !== newRulesJson || det.dpCost !== freshDet.dpCost) {
            changed = true;
            return freshDet;
          }
          return det;
        });
      }

      const specialUnits = getSpecialUnitsForFaction({
        factionId: activeRoster.factionId,
        factionName: activeRoster.factionName,
        subFactionName: activeRoster.subFactionName,
        superFaction: activeRoster.superFaction
      });
      const allKnownUnits = [...data.units, ...specialUnits];

      const hydratedUnits = activeRoster.units.map(u => {
        const freshDs = allKnownUnits.find(du => du.id === u.datasheetId || du.name === u.name);
        if (!freshDs) return u;
        let nextUnit = u;
        const oldWgJson = JSON.stringify(u.datasheet.wargearGroups || []);
        const newWgJson = JSON.stringify(freshDs.wargearGroups || []);
        const costTiersChanged = JSON.stringify(u.datasheet.costTiers || []) !== JSON.stringify(freshDs.costTiers || []);
        if (
          oldWgJson !== newWgJson ||
          JSON.stringify(u.datasheet.stats || {}) !== JSON.stringify(freshDs.stats || {}) ||
          JSON.stringify(u.datasheet.rangedWeapons || []) !== JSON.stringify(freshDs.rangedWeapons || []) ||
          JSON.stringify(u.datasheet.meleeWeapons || []) !== JSON.stringify(freshDs.meleeWeapons || []) ||
          JSON.stringify(u.datasheet.keywords || []) !== JSON.stringify(freshDs.keywords || []) ||
          JSON.stringify(u.datasheet.abilities || []) !== JSON.stringify(freshDs.abilities || []) ||
          JSON.stringify(u.datasheet.extraStats || []) !== JSON.stringify(freshDs.extraStats || []) ||
          JSON.stringify(u.datasheet.categories || []) !== JSON.stringify(freshDs.categories || []) ||
          u.datasheet.minModels !== freshDs.minModels ||
          u.datasheet.maxModels !== freshDs.maxModels ||
          !u.datasheet.baseProfileNames ||
          JSON.stringify(u.datasheet.baseProfileNames || []) !== JSON.stringify(freshDs.baseProfileNames || []) ||
          !u.datasheet.baseWeaponCounts ||
          JSON.stringify(u.datasheet.baseWeaponCounts || {}) !== JSON.stringify(freshDs.baseWeaponCounts || {}) ||
          JSON.stringify(u.datasheet.enhancementGroupIds || []) !== JSON.stringify(freshDs.enhancementGroupIds || []) ||
          JSON.stringify(u.datasheet.duplicatePenalties || []) !== JSON.stringify(freshDs.duplicatePenalties || []) ||
          Boolean(u.datasheet.isLegends) !== Boolean(freshDs.isLegends) ||
          Boolean(u.datasheet.isSpecial) !== Boolean(freshDs.isSpecial) ||
          u.datasheet.maxPerArmy !== freshDs.maxPerArmy ||
          u.datasheet.baseCost !== freshDs.baseCost ||
          costTiersChanged ||
          (u.cost === 0 && freshDs.baseCost > 0) ||
          u.datasheet.canBeLed === undefined ||
          u.datasheet.canHaveSupport === undefined
        ) {
          const nextModelsCount = Math.min(
            Math.max(u.modelsCount || 1, freshDs.minModels || 1),
            freshDs.maxModels || freshDs.minModels || 1
          );
          const updatedCost = (costTiersChanged || u.datasheet.baseCost !== freshDs.baseCost || (u.cost === 0 && freshDs.baseCost > 0))
            ? getUnitBaseCostForModelCount(freshDs, nextModelsCount)
            : u.cost;
          nextUnit = {
            ...nextUnit,
            modelsCount: nextModelsCount,
            cost: updatedCost,
            isLeader: freshDs.isLeader,
            isSupport: freshDs.isSupport,
            datasheet: freshDs
          };
          changed = true;
        }
        if (nextUnit.enhancement && data.enhancements) {
          const freshEnh = data.enhancements.find(e => e.id === nextUnit.enhancement?.id || e.name === nextUnit.enhancement?.name);
          if (freshEnh) {
            if (!isEnhancementEligibleForUnit(nextUnit, freshEnh, hydratedDetachments)) {
              const { enhancement, ...rest } = nextUnit;
              nextUnit = { ...rest, enhancement: undefined };
              changed = true;
            } else if (JSON.stringify(nextUnit.enhancement) !== JSON.stringify(freshEnh)) {
              nextUnit = { ...nextUnit, enhancement: freshEnh };
              changed = true;
            }
          }
        }
        if (!nextUnit.enhancement && data.enhancements) {
          const mandatoryEnh = getMandatoryEnhancementForUnit(nextUnit, data.enhancements, hydratedDetachments);
          if (mandatoryEnh) {
            nextUnit = { ...nextUnit, enhancement: mandatoryEnh };
            changed = true;
          }
        }
        if (freshDs.wargearGroups && freshDs.wargearGroups.length > 0) {
          const nextSelectedOptions: Record<string, string[]> = { ...(nextUnit.selectedOptions || {}) };
          let optsChanged = !nextUnit.selectedOptions;
          const modelsForOpts = Math.max(freshDs.minModels || 1, nextUnit.modelsCount || freshDs.minModels || 1);
          for (const g of freshDs.wargearGroups) {
            const validIds = new Set(g.options.map(o => o.id));
            const currentSel = nextSelectedOptions[g.id];
            const effectiveMax = getEffectiveGroupMaxCount(g, freshDs, modelsForOpts);
            if (currentSel === undefined) {
              nextSelectedOptions[g.id] = g.defaultOptionIds || [];
              optsChanged = true;
            } else {
              const filtered = currentSel.filter(id => validIds.has(id));
              const totalCount = filtered.length;
              if (
                filtered.length !== currentSel.length ||
                (effectiveMax > 0 && totalCount > effectiveMax && oldWgJson !== newWgJson) ||
                (g.max > 0 && totalCount > g.max) ||
                (g.min > 0 && totalCount < g.min)
              ) {
                nextSelectedOptions[g.id] = g.defaultOptionIds || [];
                optsChanged = true;
              }
            }
          }
          const clamped = clampSelectedOptionsForModelCount(freshDs, nextSelectedOptions, modelsForOpts);
          if (clamped.changed && clamped.selectedOptions) {
            Object.assign(nextSelectedOptions, clamped.selectedOptions);
            optsChanged = true;
          }
          if (optsChanged) {
            nextUnit = { ...nextUnit, selectedOptions: nextSelectedOptions };
            changed = true;
          }
        }
        return nextUnit;
      });
      if (changed) {
        const updatedRoster = {
          ...activeRoster,
          detachments: hydratedDetachments,
          units: hydratedUnits
        };
        setActiveRoster(updatedRoster);
        setRosters(saveRoster(updatedRoster, { preserveTimestamps: true }));
      }
    };

    const sanitizeFactionData = (raw: FactionDetail): FactionDetail => ({
      ...raw,
      units: (raw.units || []).filter(u =>
        isUnitAllowedForChapter(u, activeRoster.factionId, activeRoster.subFactionName)
      )
    });

    const fetchFaction = async () => {
      setIsLoadingFaction(true);
      const factionId = activeRoster.factionId;

      try {
        const staticRes = await fetch(`${import.meta.env.BASE_URL}data/factions/${factionId}.json`, { cache: 'no-cache' });
        if (staticRes.ok) {
          const rawData: FactionDetail = await staticRes.json();
          const data = sanitizeFactionData(rawData);
          setFactionData(data);
          hydrateRosterUnits(rawData);
          setIsLoadingFaction(false);
          return;
        }
      } catch (err) {
        // Fallback to Express API if static fetch fails
      }

      try {
        const apiRes = await fetch(`/api/factions/${factionId}`, { cache: 'no-cache' });
        if (apiRes.ok) {
          const rawData: FactionDetail = await apiRes.json();
          const data = sanitizeFactionData(rawData);
          setFactionData(data);
          hydrateRosterUnits(rawData);
        } else {
          console.error(`Failed to load faction data for ${factionId}`);
        }
      } catch (err) {
        console.error('Error loading faction data:', err);
      } finally {
        setIsLoadingFaction(false);
      }
    };

    fetchFaction();
  }, [activeRoster?.factionId]);

  // Handle Roster Actions
  const handleSaveActiveRoster = () => {
    if (!activeRoster) return;
    const updated = saveRoster(activeRoster);
    setRosters(updated);
  };

  const handleCreateNewRoster = (newRoster: ArmyRoster) => {
    const updated = saveRoster(newRoster, { markViewed: true });
    setRosters(updated);
    setActiveRoster(updated.find((r) => r.id === newRoster.id) || newRoster);
    setIsCreateModalOpen(false);
    if (isBackroomsTriggerName(newRoster.name)) {
      setIsBackroomsActive(true);
    }
  };

  const handleDeleteRoster = (rosterId: string) => {
    const updated = deleteRoster(rosterId);
    setRosters(updated);
    if (activeRoster?.id === rosterId) {
      setActiveRoster(null);
    }
  };

  const handleDuplicateRoster = (rosterId: string) => {
    const copy = duplicateRoster(rosterId);
    if (copy) {
      setRosters(loadAllRosters());
    }
  };

  const handleImportRoster = (imported: ArmyRoster) => {
    const updated = saveRoster(imported, { markViewed: true });
    setRosters(updated);
    setActiveRoster(updated.find((r) => r.id === imported.id) || imported);
    if (isBackroomsTriggerName(imported.name)) {
      setIsBackroomsActive(true);
    }
  };

  const handleUpdateBattleSize = (size: BattleSize) => {
    if (!activeRoster) return;
    const updated = { ...activeRoster, battleSize: size, customPointsLimit: null };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Detachment Toggle
  const getLinkedDoublesPartner = (roster: ArmyRoster | null): ArmyRoster | null => {
    if (!roster) return null;
    if (roster.doublesEnabled && roster.partnerRosterId) {
      const direct = rosters.find((r) => r.id === roster.partnerRosterId);
      if (direct) return direct;
    }
    return rosters.find((r) => r.doublesEnabled && r.partnerRosterId === roster.id) || null;
  };

  const handleToggleDetachment = (detachment: SelectedDetachment) => {
    if (!activeRoster) return;
    const exists = activeRoster.detachments.some(d => d.name === detachment.name);
    let newDetachments: SelectedDetachment[];

    if (exists) {
      newDetachments = activeRoster.detachments.filter(d => d.name !== detachment.name);
    } else {
      newDetachments = [...activeRoster.detachments, detachment];
    }

    // Check if current force disposition is still supported by the new detachments (or linked Doubles partner)
    const partnerForDisp = getLinkedDoublesPartner(activeRoster);
    let newDisposition = activeRoster.forceDisposition;
    if (newDisposition) {
      const unlocked = getUnlockedDispositions(newDetachments, partnerForDisp?.detachments);
      if (!unlocked.some((d) => d.meta.key === newDisposition)) {
        newDisposition = null;
      }
    }

    // Remove Houndpack Lance character designation if detachment is no longer selected,
    // remove any equipped enhancements whose detachment is no longer selected,
    // and auto-apply mandatory enhancements for newly active detachments
    const houndpackStillActive = hasHoundpackLance(newDetachments);
    const updatedUnits = activeRoster.units.map(u => {
      let nextUnit = u;
      if (!houndpackStillActive && nextUnit.isHoundpackCharacter) {
        const isNativeChar = Boolean(
          nextUnit.isCharacter || nextUnit.datasheet?.isCharacter || nextUnit.datasheet?.hasCharacterModel
        );
        nextUnit = {
          ...nextUnit,
          isHoundpackCharacter: false,
          ...(isNativeChar ? {} : { isWarlord: false })
        };
      }
      if (nextUnit.enhancement) {
        if (nextUnit.enhancement.detachment) {
          const enhDetNorm = normalizeDetachmentName(nextUnit.enhancement.detachment);
          const stillHasDet = newDetachments.some(d => normalizeDetachmentName(d.name) === enhDetNorm);
          if (!stillHasDet || !isEnhancementEligibleForUnit(nextUnit, nextUnit.enhancement, newDetachments)) {
            const { enhancement, ...rest } = nextUnit;
            nextUnit = { ...rest, enhancement: undefined };
          }
        } else if (!isEnhancementEligibleForUnit(nextUnit, nextUnit.enhancement, newDetachments)) {
          const { enhancement, ...rest } = nextUnit;
          nextUnit = { ...rest, enhancement: undefined };
        }
      }
      if (!nextUnit.enhancement && factionData?.enhancements) {
        const mandatoryEnh = getMandatoryEnhancementForUnit(nextUnit, factionData.enhancements, newDetachments);
        if (mandatoryEnh) {
          nextUnit = { ...nextUnit, enhancement: mandatoryEnh };
        }
      }
      return nextUnit;
    });

    const updated: ArmyRoster = {
      ...activeRoster,
      detachments: newDetachments,
      units: updatedUnits,
      forceDisposition: newDisposition,
      forceDispositions: newDisposition ? [newDisposition] : []
    };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Force Disposition Selection
  const handleSelectDisposition = (disposition: string | null) => {
    if (!activeRoster) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      forceDisposition: disposition,
      forceDispositions: disposition ? [disposition] : []
    };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Toggle Legends Units
  const handleToggleLegends = (enabled: boolean) => {
    if (!activeRoster) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      includeLegends: enabled
    };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Toggle Special / House-Rule Units
  const handleToggleSpecialUnits = (enabled: boolean) => {
    if (!activeRoster) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      includeSpecialUnits: enabled
    };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Rename Roster
  const handleRenameRoster = (newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setActiveRoster(prev => {
      if (!prev) return prev;
      const updated: ArmyRoster = {
        ...prev,
        name: trimmed
      };
      setRosters(saveRoster(updated));
      return updated;
    });
  };

  // Set Custom Points Limit
  const handleSetCustomPointsLimit = (limit: number | null) => {
    setActiveRoster(prev => {
      if (!prev) return prev;
      const updated: ArmyRoster = {
        ...prev,
        customPointsLimit: limit
      };
      setRosters(saveRoster(updated));
      return updated;
    });
  };

  // Set Per-Roster UI Theme
  const handleSetRosterTheme = (themeId: string | null) => {
    setActiveRoster(prev => {
      if (!prev) return prev;
      const updated: ArmyRoster = {
        ...prev,
        themeId
      };
      setRosters(saveRoster(updated));
      return updated;
    });
  };

  // Add Unit
  const handleAddUnit = (datasheet: Datasheet) => {
    if (!activeRoster) return;

    const defaultSelectedOptions: Record<string, string[]> = {};
    if (datasheet.wargearGroups) {
      for (const g of datasheet.wargearGroups) {
        defaultSelectedOptions[g.id] = g.defaultOptionIds || [];
      }
    }

    const newUnit: SelectedUnit = {
      instanceId: `unit-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      datasheetId: datasheet.id,
      name: datasheet.name,
      cost: datasheet.baseCost,
      modelsCount: datasheet.minModels || 1,
      isCharacter: datasheet.isCharacter,
      isEpicHero: datasheet.isEpicHero,
      isBattleline: datasheet.isBattleline,
      isDedicatedTransport: datasheet.isDedicatedTransport,
      isLeader: datasheet.isLeader,
      isSupport: datasheet.isSupport,
      isWarlord: false,
      selectedOptions: defaultSelectedOptions,
      datasheet
    };

    // Auto-apply any mandatory detachment enhancement (e.g. Pantheon of Woe Necrodermal Binding)
    if (factionData?.enhancements) {
      const mandatoryEnh = getMandatoryEnhancementForUnit(
        datasheet,
        factionData.enhancements,
        activeRoster.detachments
      );
      if (mandatoryEnh) {
        newUnit.enhancement = mandatoryEnh;
      }
    }

    // If this is the first character and no warlord exists, make it Warlord automatically!
    const hasWarlord = activeRoster.units.some(u => u.isWarlord);
    if (datasheet.isCharacter && !hasWarlord) {
      newUnit.isWarlord = true;
    }

    const updated = {
      ...activeRoster,
      units: [...activeRoster.units, newUnit]
    };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Update Unit (Squad size, Enhancement, Attachment) with bi-directional sync
  const handleUpdateUnit = (updatedUnit: SelectedUnit) => {
    if (!activeRoster) return;
    const oldUnit = activeRoster.units.find(u => u.instanceId === updatedUnit.instanceId);
    let updatedUnits = activeRoster.units.map(u =>
      u.instanceId === updatedUnit.instanceId ? updatedUnit : { ...u }
    );

    // 1. If attachedLeaderId changed on a bodyguard
    if (oldUnit && oldUnit.attachedLeaderId !== updatedUnit.attachedLeaderId) {
      const oldLeaderId = oldUnit.attachedLeaderId;
      const newLeaderId = updatedUnit.attachedLeaderId;
      updatedUnits = updatedUnits.map(u => {
        if (oldLeaderId && u.instanceId === oldLeaderId && (!u.attachedToBodyguardId || u.attachedToBodyguardId === updatedUnit.instanceId)) {
          return { ...u, attachedToBodyguardId: undefined };
        }
        if (newLeaderId && u.instanceId === newLeaderId) {
          return { ...u, attachedToBodyguardId: updatedUnit.instanceId };
        }
        // Clear any other bodyguard that previously pointed to newLeaderId
        if (newLeaderId && u.instanceId !== updatedUnit.instanceId) {
          const uCopy = { ...u };
          let touched = false;
          if (uCopy.attachedLeaderId === newLeaderId) { uCopy.attachedLeaderId = undefined; touched = true; }
          if (uCopy.attachedSupportId === newLeaderId) { uCopy.attachedSupportId = undefined; touched = true; }
          if (uCopy.attachedRetinueId === newLeaderId) { uCopy.attachedRetinueId = undefined; touched = true; }
          if (touched) return uCopy;
        }
        return u;
      });
    }

    // 2. If attachedSupportId changed on a bodyguard
    if (oldUnit && oldUnit.attachedSupportId !== updatedUnit.attachedSupportId) {
      const oldSupportId = oldUnit.attachedSupportId;
      const newSupportId = updatedUnit.attachedSupportId;
      updatedUnits = updatedUnits.map(u => {
        if (oldSupportId && u.instanceId === oldSupportId && (!u.attachedToBodyguardId || u.attachedToBodyguardId === updatedUnit.instanceId)) {
          return { ...u, attachedToBodyguardId: undefined };
        }
        if (newSupportId && u.instanceId === newSupportId) {
          return { ...u, attachedToBodyguardId: updatedUnit.instanceId };
        }
        // Clear any other bodyguard that previously pointed to newSupportId
        if (newSupportId && u.instanceId !== updatedUnit.instanceId) {
          const uCopy = { ...u };
          let touched = false;
          if (uCopy.attachedSupportId === newSupportId) { uCopy.attachedSupportId = undefined; touched = true; }
          if (uCopy.attachedLeaderId === newSupportId) { uCopy.attachedLeaderId = undefined; touched = true; }
          if (uCopy.attachedRetinueId === newSupportId) { uCopy.attachedRetinueId = undefined; touched = true; }
          if (touched) return uCopy;
        }
        return u;
      });
    }

    // 3. If attachedRetinueId changed on a bodyguard
    if (oldUnit && oldUnit.attachedRetinueId !== updatedUnit.attachedRetinueId) {
      const oldRetinueId = oldUnit.attachedRetinueId;
      const newRetinueId = updatedUnit.attachedRetinueId;
      updatedUnits = updatedUnits.map(u => {
        if (oldRetinueId && u.instanceId === oldRetinueId && (!u.attachedToBodyguardId || u.attachedToBodyguardId === updatedUnit.instanceId)) {
          return { ...u, attachedToBodyguardId: undefined };
        }
        if (newRetinueId && u.instanceId === newRetinueId) {
          return { ...u, attachedToBodyguardId: updatedUnit.instanceId };
        }
        // Clear any other bodyguard that previously pointed to newRetinueId
        if (newRetinueId && u.instanceId !== updatedUnit.instanceId && u.attachedRetinueId === newRetinueId) {
          return { ...u, attachedRetinueId: undefined };
        }
        return u;
      });
    }

    // 4. If attachedToBodyguardId changed on a Leader/Support/Retinue
    if (oldUnit && oldUnit.attachedToBodyguardId !== updatedUnit.attachedToBodyguardId) {
      const oldBgId = oldUnit.attachedToBodyguardId;
      const newBgId = updatedUnit.attachedToBodyguardId;
      const isRet = isRetinueUnit(updatedUnit);
      const displacedUnitIds = new Set<string>();
      updatedUnits = updatedUnits.map(u => {
        if (newBgId && u.instanceId === newBgId) {
          const uCopy = { ...u };
          if (isRet) {
            if (uCopy.attachedRetinueId && uCopy.attachedRetinueId !== updatedUnit.instanceId) {
              displacedUnitIds.add(uCopy.attachedRetinueId);
            }
            uCopy.attachedRetinueId = updatedUnit.instanceId;
          } else if (updatedUnit.isLeader) {
            if (uCopy.attachedLeaderId && uCopy.attachedLeaderId !== updatedUnit.instanceId) {
              displacedUnitIds.add(uCopy.attachedLeaderId);
            }
            uCopy.attachedLeaderId = updatedUnit.instanceId;
          } else if (updatedUnit.isSupport) {
            if (uCopy.attachedSupportId && uCopy.attachedSupportId !== updatedUnit.instanceId) {
              displacedUnitIds.add(uCopy.attachedSupportId);
            }
            uCopy.attachedSupportId = updatedUnit.instanceId;
          }
          return uCopy;
        }
        if ((oldBgId && u.instanceId === oldBgId) ||
            u.attachedLeaderId === updatedUnit.instanceId ||
            u.attachedSupportId === updatedUnit.instanceId ||
            u.attachedRetinueId === updatedUnit.instanceId) {
          const uCopy = { ...u };
          if (uCopy.attachedLeaderId === updatedUnit.instanceId) uCopy.attachedLeaderId = undefined;
          if (uCopy.attachedSupportId === updatedUnit.instanceId) uCopy.attachedSupportId = undefined;
          if (uCopy.attachedRetinueId === updatedUnit.instanceId) uCopy.attachedRetinueId = undefined;
          return uCopy;
        }
        return u;
      });
      if (displacedUnitIds.size > 0) {
        updatedUnits = updatedUnits.map(u =>
          displacedUnitIds.has(u.instanceId) ? { ...u, attachedToBodyguardId: undefined } : u
        );
      }
    }

    // 5. Ensure any Retinue unit attached to a bodyguard without an active Cryptek is unlinked cleanly
    const orphanedRetinueIds = new Set<string>();
    updatedUnits = updatedUnits.map(u => {
      if (u.attachedRetinueId && !hasAttachedCryptek(u, updatedUnits)) {
        orphanedRetinueIds.add(u.attachedRetinueId);
        return { ...u, attachedRetinueId: undefined };
      }
      return u;
    });
    if (orphanedRetinueIds.size > 0) {
      updatedUnits = updatedUnits.map(u =>
        orphanedRetinueIds.has(u.instanceId) ? { ...u, attachedToBodyguardId: undefined } : u
      );
    }

    const updated = { ...activeRoster, units: updatedUnits };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Remove Unit
  const handleRemoveUnit = (instanceId: string) => {
    if (!activeRoster) return;
    let updatedUnits = activeRoster.units.filter(u => u.instanceId !== instanceId);
    // Unlink any attachments pointing to this unit
    updatedUnits = updatedUnits.map(u => {
      const copy = { ...u };
      if (copy.attachedToBodyguardId === instanceId) copy.attachedToBodyguardId = undefined;
      if (copy.attachedLeaderId === instanceId) copy.attachedLeaderId = undefined;
      if (copy.attachedSupportId === instanceId) copy.attachedSupportId = undefined;
      if (copy.attachedRetinueId === instanceId) copy.attachedRetinueId = undefined;
      return copy;
    });

    // If removing a Cryptek left a bodyguard without any Cryptek, unlink its Retinue
    const orphanedRetinueIds = new Set<string>();
    updatedUnits = updatedUnits.map(u => {
      if (u.attachedRetinueId && !hasAttachedCryptek(u, updatedUnits)) {
        orphanedRetinueIds.add(u.attachedRetinueId);
        return { ...u, attachedRetinueId: undefined };
      }
      return u;
    });
    if (orphanedRetinueIds.size > 0) {
      updatedUnits = updatedUnits.map(u =>
        orphanedRetinueIds.has(u.instanceId) ? { ...u, attachedToBodyguardId: undefined } : u
      );
    }

    const updated = { ...activeRoster, units: updatedUnits };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Duplicate Unit
  const handleDuplicateUnit = (unit: SelectedUnit) => {
    if (!activeRoster || unit.isEpicHero) return;
    if (unit.datasheet?.maxPerArmy) {
      const existingCount = activeRoster.units.filter(
        u => u.datasheetId === unit.datasheetId || u.name === unit.name
      ).length;
      if (existingCount >= unit.datasheet.maxPerArmy) return;
    }
    const clone: SelectedUnit = {
      ...unit,
      instanceId: `unit-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      isWarlord: false,
      isHoundpackCharacter: undefined,
      ...(unit.isHoundpackCharacter && unit.enhancement && !unit.enhancement.isUpgrade
        ? { enhancement: undefined }
        : {}),
      attachedToBodyguardId: undefined,
      attachedLeaderId: undefined,
      attachedSupportId: undefined,
      attachedRetinueId: undefined
    };
    const updated = {
      ...activeRoster,
      units: [...activeRoster.units, clone]
    };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Set Warlord
  const handleSetWarlord = (instanceId: string) => {
    if (!activeRoster) return;
    const updatedUnits = activeRoster.units.map(u => ({
      ...u,
      isWarlord: u.instanceId === instanceId
    }));
    const updated = { ...activeRoster, units: updatedUnits };
    setActiveRoster(updated);
    saveRoster(updated);
  };

  // Play Mode Tracking Handlers
  const handleStepPlayRemaining = (unit: SelectedUnit, delta: number) => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = stepUnitPlayRemaining(unit, delta, prev, activeRoster.units);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  const handleSetPlayRemaining = (unit: SelectedUnit, nextValue: number) => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = setUnitPlayRemaining(unit, nextValue, prev, activeRoster.units);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  const handleResetPlayState = () => {
    if (!activeRoster) return;
    clearRosterPlayState(activeRoster.id);
    setPlayState({});
    setArmyRuleState({});
  };

  const handleChangeArmyRuleState = (next: ArmyRulePlayState) => {
    if (!activeRoster) return;
    setArmyRuleState(next);
    saveArmyRulePlayState(activeRoster.id, next);
  };

  const handlePatchUnitPlayState = (unitId: string, patch: Partial<UnitPlayState>) => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = patchUnitPlayState(unitId, patch, prev);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  const handleResetAllKaTah = () => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = resetAllKaTahInPlayState(prev);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  const handleClearAllOrders = () => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = clearAllOrdersInPlayState(prev);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  const handleClearAllRiledUp = () => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = clearAllRiledUpInPlayState(prev);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  const handleClearAllBattleShock = () => {
    if (!activeRoster) return;
    setPlayState((prev) => {
      const next = clearAllBattleShockInPlayState(prev);
      saveRosterPlayState(activeRoster.id, next);
      return next;
    });
  };

  // Launch Unit Browser
  const handleOpenBrowser = (roleKey: string) => {
    setBrowserRoleFilter(roleKey);
    setIsBrowserModalOpen(true);
  };

  // AI Modal Launchers with Strict API Key Gate
  const handleOpenAiArmyCreator = () => {
    if (!hasApiKey()) {
      setPendingAiFeature('creator');
      setIsAiSettingsModalOpen(true);
      return;
    }
    setIsAiArmyCreatorOpen(true);
  };

  const handleOpenAiRules = () => {
    if (!hasApiKey()) {
      setPendingAiFeature('rules');
      setIsAiSettingsModalOpen(true);
      return;
    }
    setIsAiRulesAssistantOpen(true);
  };

  const handleOpenAiEvaluate = () => {
    if (!hasApiKey()) {
      setPendingAiFeature('evaluator');
      setIsAiSettingsModalOpen(true);
      return;
    }
    setIsAiEvaluatorOpen(true);
  };

  const handleCloseAiSettings = () => {
    setIsAiSettingsModalOpen(false);
    setPendingAiFeature(null);
  };

  const handleAiKeySaved = (hasKey: boolean) => {
    if (hasKey && pendingAiFeature) {
      const target = pendingAiFeature;
      setPendingAiFeature(null);
      setIsAiSettingsModalOpen(false);
      if (target === 'creator') {
        setIsAiArmyCreatorOpen(true);
      } else if (target === 'rules') {
        setIsAiRulesAssistantOpen(true);
      } else if (target === 'evaluator') {
        setIsAiEvaluatorOpen(true);
      }
    }
  };

  const handleOpenArmyFromPlayNow = (rosterId: string) => {
    const viewed = markRosterViewed(rosterId);
    const all = loadAllRosters();
    setRosters(all);
    const found = viewed || all.find((r) => r.id === rosterId);
    if (!found) return;
    setReturnToPlayNow(true);
    setPlayHomeAnchorId(found.id);
    setDoublesAnchorId(found.doublesEnabled && found.partnerRosterId ? found.id : null);
    setActiveRoster(found);
    setIsPlayMode(true);
  };

  const handleReturnToPlayNow = () => {
    setIsPlayMode(false);
    setReturnToPlayNow(false);
    setDoublesAnchorId(null);
    setPlayHomeAnchorId(null);
    setLandingInitialNav('play');
    setAutoResumePlayNow(true);
    setRosters(loadAllRosters());
    setActiveRoster(null);
  };

  const handleToggleDoubles = (enabled: boolean) => {
    if (!activeRoster) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesEnabled: enabled,
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
    if (enabled && updated.partnerRosterId) {
      setDoublesAnchorId(updated.id);
      setPlayHomeAnchorId(updated.id);
    } else if (!enabled && doublesAnchorId === updated.id) {
      setDoublesAnchorId(null);
      if (playHomeAnchorId === updated.id) {
        setPlayHomeAnchorId(null);
      }
    }
  };

  const handleSetPartnerRosterId = (partnerId: string | null) => {
    if (!activeRoster) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesEnabled: partnerId ? true : activeRoster.doublesEnabled,
      partnerRosterId: partnerId,
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
    const nextAnchorId = updated.doublesEnabled && partnerId ? updated.id : null;
    setDoublesAnchorId(nextAnchorId);
    setPlayHomeAnchorId(nextAnchorId);
  };

  const handleImportPartnerRoster = (imported: ArmyRoster) => {
    if (!activeRoster) return;
    saveRoster(imported);
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesEnabled: true,
      partnerRosterId: imported.id,
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
    setDoublesAnchorId(updated.id);
    setPlayHomeAnchorId(updated.id);
  };

  const handleCreateDoublesSync = async () => {
    if (!activeRoster) return;
    const existingPartner = activeRoster.partnerRosterId
      ? rosters.find((r) => r.id === activeRoster.partnerRosterId) || null
      : null;
    const syncConfig = await createDoublesSyncPair(activeRoster, existingPartner);
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesEnabled: true,
      doublesSync: syncConfig,
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
  };

  const handleJoinDoublesSync = async (pairCode: string) => {
    if (!activeRoster) return;
    const { syncConfig, partnerRoster } = await joinDoublesSyncPair(
      pairCode,
      activeRoster,
      factionsIndexData as FactionSummary[]
    );
    let nextPartnerId = activeRoster.partnerRosterId || null;
    if (partnerRoster) {
      const existingPartner = nextPartnerId
        ? rosters.find((r) => r.id === nextPartnerId) || null
        : null;
      const mergedPartner: ArmyRoster = {
        ...partnerRoster,
        id: existingPartner ? existingPartner.id : partnerRoster.id,
        createdAt: existingPartner?.createdAt || partnerRoster.createdAt
      };
      saveRoster(mergedPartner);
      nextPartnerId = mergedPartner.id;
    }
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesEnabled: true,
      partnerRosterId: nextPartnerId,
      doublesSync: syncConfig,
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
    if (nextPartnerId) setDoublesAnchorId(updated.id);
  };

  const handleToggleDoublesSyncEnabled = (enabled: boolean) => {
    if (!activeRoster || !activeRoster.doublesSync) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesSync: { ...activeRoster.doublesSync, enabled },
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
  };

  const handleSyncDoublesNow = async () => {
    if (!activeRoster || !activeRoster.doublesSync) return;
    const syncedAt = await pushDoublesRosterSlot(activeRoster.doublesSync, activeRoster);
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesSync: { ...activeRoster.doublesSync, lastSyncedAt: syncedAt }
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
  };

  const handleDisconnectDoublesSync = () => {
    if (!activeRoster) return;
    const updated: ArmyRoster = {
      ...activeRoster,
      doublesSync: null,
      updatedAt: new Date().toISOString()
    };
    saveRoster(updated);
    setActiveRoster(updated);
    setRosters(loadAllRosters());
  };

  const handleDismissUrlImportError = () => {
    clearShareImportFromUrl();
    setUrlImportError(null);
  };

  const urlImportErrorModal = urlImportError ? (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-theme-surface border border-red-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <h3 className="font-warhammer text-base font-bold text-theme-text">
              Could Not Open Shared List
            </h3>
            <p className="text-xs text-theme-text-secondary mt-1 break-words">
              {urlImportError}
            </p>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleDismissUrlImportError}
            className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (isImportingFromUrl) {
    return (
      <div className="min-h-screen bg-transparent flex flex-col items-center justify-center p-6 text-theme-text">
        <div className="bg-theme-surface border border-theme-border rounded-2xl p-6 sm:p-8 max-w-sm w-full text-center shadow-2xl space-y-3">
          <div className="w-10 h-10 rounded-full border-2 border-theme-accent border-t-transparent animate-spin mx-auto" />
          <h2 className="font-warhammer text-lg font-bold tracking-wide text-theme-text">
            Opening Shared Army List
          </h2>
          <p className="text-xs text-theme-text-secondary">
            Decoding roster data and loading faction rules...
          </p>
        </div>
      </div>
    );
  }

  const backroomsPortal = (
    <>
      {isBackroomsActive && (
        <Suspense
          fallback={
            <div
              data-backrooms-exempt="true"
              className="fixed inset-0 z-[200] bg-black flex flex-col items-center justify-center font-mono text-amber-200/80 gap-3"
            >
              <div className="w-8 h-8 rounded-full border-2 border-amber-400/50 border-t-transparent animate-spin" />
              <p className="text-xs tracking-[0.3em] uppercase">No-clipping into Level 0...</p>
            </div>
          }
        >
          <BackroomsMode
            onCollect={handleBackroomsCollect}
            onExit={handleBackroomsExit}
          />
        </Suspense>
      )}
      <BackroomsDarknessOverlay
        active={isDarkCorrupted && !isBackroomsActive}
        onRestoreLights={handleRestoreLights}
        onReenterBackrooms={() => setIsBackroomsActive(true)}
      />
    </>
  );

  // If No Active Roster, Show Landing Page
  if (!activeRoster) {
    return (
      <>
        {backroomsPortal}
        {urlImportErrorModal}
        <LandingPage
          rosters={rosters}
          onCreateNew={() => setIsCreateModalOpen(true)}
          onSelectRoster={(r) => {
            const viewed = markRosterViewed(r.id);
            if (viewed) {
              setRosters(loadAllRosters());
            }
            setReturnToPlayNow(false);
            setLandingInitialNav('armies');
            setAutoResumePlayNow(false);
            setActiveRoster(viewed || r);
          }}
          onDuplicateRoster={handleDuplicateRoster}
          onDeleteRoster={handleDeleteRoster}
          onRostersChange={setRosters}
          onImportRoster={handleImportRoster}
          onOpenAiArmyCreator={handleOpenAiArmyCreator}
          onOpenAiRules={handleOpenAiRules}
          onOpenAiSettings={() => setIsAiSettingsModalOpen(true)}
          onOpenFeedback={() => setIsFeedbackOpen(true)}
          onOpenLightingStudio={() => setIsGoveeModalOpen(true)}
          trackedTicketsCount={trackedTicketsCount}
          initialNav={landingInitialNav}
          autoResumePlayNow={autoResumePlayNow}
          onOpenArmyInPlayMode={handleOpenArmyFromPlayNow}
        />
        <CreateArmyModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onCreate={handleCreateNewRoster}
          onOpenAiCreator={handleOpenAiArmyCreator}
        />
        <AiSettingsModal
          isOpen={isAiSettingsModalOpen}
          onClose={handleCloseAiSettings}
          onKeySaved={handleAiKeySaved}
        />

      <InstallPromptBanner />
        <AiArmyCreatorModal
          isOpen={isAiArmyCreatorOpen}
          onClose={() => setIsAiArmyCreatorOpen(false)}
          onOpenSettings={() => {
            setIsAiArmyCreatorOpen(false);
            setPendingAiFeature('creator');
            setIsAiSettingsModalOpen(true);
          }}
          onCreateRoster={handleCreateNewRoster}
        />
        <AiRulesAssistant
          isOpen={isAiRulesAssistantOpen}
          onClose={() => setIsAiRulesAssistantOpen(false)}
          onOpenSettings={() => {
            setIsAiRulesAssistantOpen(false);
            setPendingAiFeature('rules');
            setIsAiSettingsModalOpen(true);
          }}
          activeRoster={null}
        />
        <FeedbackModal
          isOpen={isFeedbackOpen}
          onClose={() => setIsFeedbackOpen(false)}
          activeRoster={null}
          onTicketsCountChange={setTrackedTicketsCount}
        />
        <GoveeLightsModal
          isOpen={isGoveeModalOpen}
          onClose={() => setIsGoveeModalOpen(false)}
        />
        <StagingBanner />
      </>
    );
  }

  // Active Roster Workspace
  const validation = validateClientRoster(activeRoster);
  const limits = BATTLE_SIZE_CONFIGS[activeRoster.battleSize] || BATTLE_SIZE_CONFIGS['strike-force'];
  const specialUnitsForRoster = getSpecialUnitsForFaction({
    factionId: activeRoster.factionId,
    factionName: activeRoster.factionName,
    subFactionName: activeRoster.subFactionName,
    superFaction: activeRoster.superFaction
  });
  const combinedFactionUnits = factionData?.units
    ? [...factionData.units, ...specialUnitsForRoster]
    : specialUnitsForRoster;

  const unitContext = {
    factionId: activeRoster.factionId,
    factionName: activeRoster.factionName,
    detachments: activeRoster.detachments
  };

  // Dynamically compute only categories that this army actually has access to
  const getActiveArmyCategories = () => {
    if (!factionData?.units) return [];
    const rolesSet = new Set<string>();

    for (const d of combinedFactionUnits) {
      if (!isUnitAllowedForChapter(d, activeRoster.factionId, activeRoster.subFactionName)) continue;
      if (!activeRoster.includeLegends && isLegendsUnit(d)) continue;
      if (!activeRoster.includeSpecialUnits && isSpecialUnit(d)) continue;
      rolesSet.add(getUnitRole(d, unitContext));
    }
    for (const u of activeRoster.units) {
      rolesSet.add(getUnitRole(u, unitContext));
    }

    const canonical = [
      { key: 'Epic Hero', title: 'Epic Heroes', limit: 1 },
      { key: 'Character', title: 'Characters', limit: limits.unitLimit },
      { key: 'Battleline', title: 'Battleline', limit: limits.battlelineLimit },
      { key: 'Infantry', title: 'Infantry', limit: limits.unitLimit },
      { key: 'Mounted', title: 'Mounted', limit: limits.unitLimit },
      { key: 'Beast', title: 'Beasts', limit: limits.unitLimit },
      { key: 'Swarm', title: 'Swarms', limit: limits.unitLimit },
      { key: 'Monster', title: 'Monsters', limit: limits.unitLimit },
      { key: 'Vehicle', title: 'Vehicles', limit: limits.unitLimit },
      { key: 'Dedicated Transport', title: 'Dedicated Transports', limit: limits.battlelineLimit },
      { key: 'Aircraft', title: 'Aircraft', limit: limits.unitLimit },
      { key: 'Fortification', title: 'Fortifications', limit: limits.unitLimit },
      { key: 'Allied Units', title: 'Allied Units', limit: limits.unitLimit }
    ];

    // Only categories available to this army!
    return canonical.filter(c => rolesSet.has(c.key));
  };

  const activeArmyCategories = getActiveArmyCategories();

  // Categorize Units by Role for Section rendering strictly using getUnitRole
  const destroyedUnits = isPlayMode
    ? activeRoster.units.filter((u) => isUnitDestroyedInPlay(u, playState, activeRoster.units))
    : [];

  const activeUnitsInPlay = isPlayMode
    ? activeRoster.units.filter((u) => !isUnitDestroyedInPlay(u, playState, activeRoster.units))
    : activeRoster.units;

  const hasAnyPlayTrackingChanges =
    Object.keys(playState).some((id) =>
      activeRoster.units.some((u) => u.instanceId === id)
    ) || hasArmyRulePlayStateChanges(armyRuleState);

  const trackableArmyRuleType = detectTrackableArmyRule(factionData?.armyRules);

  const activeDatasheetUnit = activeDatasheetUnitId
    ? activeRoster.units.find((u) => u.instanceId === activeDatasheetUnitId) || null
    : null;

  const getUnitsByRole = (role: string) => {
    return activeRoster.units.filter((u) => {
      if (getUnitRole(u, unitContext) !== role) return false;
      if (!isPlayMode) return true;
      if (isUnitDestroyedInPlay(u, playState, activeRoster.units)) return false;
      if (isUnitConsolidatedUnderBodyguard(u, playState, activeRoster.units)) return false;
      return true;
    });
  };

  return (
    <div className="min-h-screen bg-transparent flex flex-col pb-8">
      {urlImportErrorModal}
      
      {/* Top HUD */}
      <Navbar
        roster={activeRoster}
        validation={validation}
        isPlayMode={isPlayMode}
        onTogglePlayMode={() => {
          if (!isPlayMode) {
            const latestAll = loadAllRosters();
            setRosters(latestAll);
            const latestActive = latestAll.find((r) => r.id === activeRoster.id) || activeRoster;
            setActiveRoster(latestActive);
            setPlayHomeAnchorId(null);
            setDoublesAnchorId(
              latestActive.doublesEnabled && latestActive.partnerRosterId ? latestActive.id : null
            );
            setIsPlayMode(true);
          } else {
            setPlayHomeAnchorId(null);
            setIsPlayMode(false);
          }
        }}
        onUpdateBattleSize={handleUpdateBattleSize}
        onSave={handleSaveActiveRoster}
        onExport={() => {
          setExportModalFormat('share');
          setIsExportModalOpen(true);
        }}
        onShare={() => {
          setExportModalFormat('qr');
          setIsExportModalOpen(true);
        }}
        onBackToDashboard={() => {
          setIsPlayMode(false);
          setReturnToPlayNow(false);
          setDoublesAnchorId(null);
          setPlayHomeAnchorId(null);
          setLandingInitialNav('armies');
          setAutoResumePlayNow(false);
          setUrlImportWarnings([]);
          setRosters(loadAllRosters());
          setActiveRoster(null);
        }}
        onToggleValidationDrawer={() => setIsValidationDrawerOpen(true)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onOpenAiRules={handleOpenAiRules}
        onOpenAiEvaluate={handleOpenAiEvaluate}
        onOpenGoveeLights={() => setIsGoveeModalOpen(true)}
      />

      {/* Shared Link Import Notes */}
      {urlImportWarnings.length > 0 && (
        <div className="bg-amber-950/70 border-b border-amber-500/40 px-3 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 text-xs text-amber-200 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">Imported shared list with notes:</p>
                <ul className="list-disc list-inside text-amber-200/90">
                  {urlImportWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setUrlImportWarnings([])}
              className="p-1 rounded-lg text-amber-300 hover:text-amber-100 hover:bg-amber-900/50 shrink-0"
              aria-label="Dismiss import notes"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Quick Return to Active Play Now Battle */}
      {returnToPlayNow && (
        <div className="bg-amber-950/70 border-b border-amber-500/40 px-3 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-200 font-semibold min-w-0">
              <Swords className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">Active Play Now battle in progress</span>
            </div>
            <button
              type="button"
              onClick={handleReturnToPlayNow}
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shrink-0 shadow-sm transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Back to Battle</span>
            </button>
          </div>
        </div>
      )}

      {/* Unified Play Mode Roster Switcher Bar (Singles & Doubles Opponent List Quick Swap + MathHammer Context) */}
      {(() => {
        if (!isPlayMode) return null;

        const activeGame = loadActivePlayNowGame();
        const findRosterByIdOrSnap = (id?: string | null, snap?: ArmyRoster | null): ArmyRoster | null => {
          if (id) {
            const byId = rosters.find((r) => r.id === id);
            if (byId) return byId;
          }
          if (snap) return snap;
          return null;
        };

        // Determine Team 1 ("Your Side") anchor & optional Doubles partner
        const gamePlayer2 =
          activeGame?.isDoubles && activeGame.player.partnerRosterId
            ? findRosterByIdOrSnap(activeGame.player.partnerRosterId, null)
            : null;
        const gameOpp1 = activeGame
          ? findRosterByIdOrSnap(activeGame.opponent.rosterId, activeGame.opponent.rosterSnapshot)
          : null;
        const gameOpp2 =
          activeGame?.isDoubles && activeGame.opponent.partnerRosterId
            ? findRosterByIdOrSnap(activeGame.opponent.partnerRosterId, null)
            : null;

        const activeRosterFresh = rosters.find((r) => r.id === activeRoster.id) || activeRoster;
        const storedAnchor =
          (doublesAnchorId ? rosters.find((r) => r.id === doublesAnchorId) : null) ||
          (playHomeAnchorId ? rosters.find((r) => r.id === playHomeAnchorId) : null) ||
          activeRosterFresh;

        const isDoublesSession = Boolean(
          activeGame?.isDoubles ||
            (storedAnchor.doublesEnabled && storedAnchor.partnerRosterId)
        );

        const team1Primary = storedAnchor;
        const linkedPartnerFromRoster =
          storedAnchor.doublesEnabled && storedAnchor.partnerRosterId
            ? rosters.find((r) => r.id === storedAnchor.partnerRosterId) || null
            : null;
        const team1Partner = linkedPartnerFromRoster || gamePlayer2;

        const team2Opp1 =
          gameOpp1 ||
          (playOpponentRosterIds[0]
            ? rosters.find((r) => r.id === playOpponentRosterIds[0]) || null
            : null);
        const team2Opp2 = isDoublesSession
          ? gameOpp2 ||
            (playOpponentRosterIds[1]
              ? rosters.find((r) => r.id === playOpponentRosterIds[1]) || null
              : null)
          : null;

        const team1List: { roster: ArmyRoster; tag: string }[] = [
          { roster: team1Primary, tag: isDoublesSession ? 'You' : 'Your List' }
        ];
        if (team1Partner && team1Partner.id !== team1Primary.id) {
          team1List.push({ roster: team1Partner, tag: 'Partner' });
        }

        const team2List: { roster: ArmyRoster; tag: string; slotIdx: 0 | 1; fromGame: boolean }[] = [];
        if (team2Opp1 && !team1List.some((t) => t.roster.id === team2Opp1.id)) {
          team2List.push({
            roster: team2Opp1,
            tag: isDoublesSession ? 'Opp 1' : 'Opponent',
            slotIdx: 0,
            fromGame: Boolean(gameOpp1)
          });
        }
        if (
          team2Opp2 &&
          !team1List.some((t) => t.roster.id === team2Opp2.id) &&
          !team2List.some((t) => t.roster.id === team2Opp2.id)
        ) {
          team2List.push({
            roster: team2Opp2,
            tag: 'Opp 2',
            slotIdx: 1,
            fromGame: Boolean(gameOpp2)
          });
        }

        const usedIds = new Set([
          ...team1List.map((x) => x.roster.id),
          ...team2List.map((x) => x.roster.id)
        ]);
        const pickableOpponents = rosters.filter((r) => !usedIds.has(r.id));

        const handlePickRosterInPlay = (target: ArmyRoster) => {
          setPlayHomeAnchorId(team1Primary.id);
          if (team1Primary.doublesEnabled && team1Primary.partnerRosterId) {
            setDoublesAnchorId(team1Primary.id);
          }
          setActiveRoster(target);
        };

        const needsOpp1Picker = !team2Opp1 && pickableOpponents.length > 0;
        const needsOpp2Picker = isDoublesSession && Boolean(team2Opp1) && !team2Opp2 && pickableOpponents.length > 0;

        if (team1List.length === 1 && team2List.length === 0 && pickableOpponents.length === 0) {
          return null;
        }

        return (
          <div className="bg-theme-surface/95 border-b border-theme-border-subtle px-3 sm:px-6 py-2">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
                <Users className="w-4 h-4 text-sky-400 shrink-0 hidden sm:block" />

                {/* Team 1 tabs (You + optional Doubles Partner) */}
                {team1List.map(({ roster: r, tag }) => {
                  const selected = activeRoster.id === r.id;
                  return (
                    <button
                      key={`t1-${r.id}`}
                      type="button"
                      onClick={() => handlePickRosterInPlay(r)}
                      className={`px-2.5 py-1.5 rounded-lg text-left transition-all min-w-0 max-w-[200px] sm:max-w-[220px] ${
                        selected
                          ? 'bg-sky-500/20 border border-sky-400/70 text-theme-text shadow-sm'
                          : 'bg-theme-bg/70 border border-theme-border-subtle text-theme-text-muted hover:text-theme-text hover:border-sky-500/40'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono uppercase font-bold text-sky-300 shrink-0">
                          {tag}
                        </span>
                        <span className="text-xs font-bold truncate">{r.name}</span>
                      </div>
                      <div className="text-[10px] text-theme-text-muted truncate">
                        {r.subFactionName || r.factionName}
                      </div>
                    </button>
                  );
                })}

                {(team2List.length > 0 || needsOpp1Picker) && (
                  <span className="text-[10px] font-mono font-bold uppercase text-theme-text-muted px-1">
                    vs
                  </span>
                )}

                {/* Team 2 tabs (Opponent / Doubles Opp 1 & Opp 2) */}
                {team2List.map(({ roster: r, tag, slotIdx, fromGame }) => {
                  const selected = activeRoster.id === r.id;
                  return (
                    <div key={`t2-${r.id}`} className="inline-flex items-stretch max-w-[220px] sm:max-w-[240px]">
                      <button
                        type="button"
                        onClick={() => handlePickRosterInPlay(r)}
                        className={`px-2.5 py-1.5 text-left transition-all min-w-0 ${
                          !fromGame ? 'rounded-l-lg border-r-0' : 'rounded-lg'
                        } ${
                          selected
                            ? 'bg-rose-500/20 border border-rose-400/70 text-theme-text shadow-sm'
                            : 'bg-theme-bg/70 border border-theme-border-subtle text-theme-text-muted hover:text-theme-text hover:border-rose-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-mono uppercase font-bold text-rose-300 shrink-0">
                            {tag}
                          </span>
                          <span className="text-xs font-bold truncate">{r.name}</span>
                        </div>
                        <div className="text-[10px] text-theme-text-muted truncate">
                          {r.subFactionName || r.factionName}
                        </div>
                      </button>
                      {!fromGame && (
                        <button
                          type="button"
                          onClick={() => {
                            const next: [string | null, string | null] = [...playOpponentRosterIds] as [string | null, string | null];
                            next[slotIdx] = null;
                            setPlayOpponentRosterIds(next);
                            if (activeRoster.id === r.id) {
                              setActiveRoster(team1Primary);
                            }
                          }}
                          className="px-1.5 rounded-r-lg border border-theme-border-subtle bg-theme-bg/70 text-theme-text-muted hover:text-rose-300 hover:border-rose-500/50 flex items-center justify-center"
                          title={`Unlink ${tag} list`}
                          aria-label={`Unlink ${tag} list`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}

                {/* Quick Opponent List Picker (Singles or Doubles Opp 1 / Opp 2) */}
                {(needsOpp1Picker || needsOpp2Picker) && (
                  <select
                    value=""
                    onChange={(e) => {
                      const pickedId = e.target.value;
                      if (!pickedId) return;
                      setPlayHomeAnchorId(team1Primary.id);
                      setPlayOpponentRosterIds((prev) =>
                        needsOpp1Picker ? [pickedId, prev[1]] : [prev[0], pickedId]
                      );
                    }}
                    className="h-[42px] px-2.5 rounded-lg bg-theme-bg border border-dashed border-rose-500/50 text-xs font-semibold text-rose-200 hover:border-rose-400 focus:outline-none focus:border-rose-400 cursor-pointer"
                    aria-label={needsOpp1Picker ? 'Select opponent list for quick swap & MathHammer' : 'Select second opponent list for Doubles'}
                  >
                    <option value="">
                      {needsOpp1Picker
                        ? isDoublesSession
                          ? '+ Opp 1 List (MathHammer)'
                          : '+ Opponent List (Swap / MathHammer)'
                        : '+ Opp 2 List'}
                    </option>
                    {pickableOpponents.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.subFactionName || r.factionName})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Main Builder Scrollable Canvas */}
      <main className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-3 sm:py-4">
        
        {/* Loading Indicator */}
        {isLoadingFaction && (
          <div className="text-center py-8 text-sky-400 font-mono text-sm animate-pulse">
            Loading {activeRoster.factionName} battle archives...
          </div>
        )}

        {factionData && (
          <>
            {/* 1. Detachments & Force Disposition (Unified Compact Header) */}
            {(() => {
              const linkedPartner = getLinkedDoublesPartner(activeRoster);
              return (
            <DetachmentSelector
              armyRules={factionData.armyRules}
              availableDetachments={factionData.detachments}
              selectedDetachments={activeRoster.detachments}
              allEnhancements={factionData.enhancements}
              totalDP={validation.totalDP}
              dpLimit={validation.dpLimit}
              subFactionName={activeRoster.subFactionName}
              subFactionId={activeRoster.subFactionId}
              rosterUnits={activeRoster.units}
              partnerDetachments={linkedPartner?.detachments}
              partnerRosterName={linkedPartner?.name || null}
              currentDisposition={activeRoster.forceDisposition}
              isPlayMode={isPlayMode}
              battleSize={activeRoster.battleSize}
              playState={playState}
              armyRuleState={armyRuleState}
              onToggleDetachment={handleToggleDetachment}
              onSelectDisposition={handleSelectDisposition}
              onChangeArmyRuleState={handleChangeArmyRuleState}
              onResetAllKaTah={handleResetAllKaTah}
              onClearAllOrders={handleClearAllOrders}
              onClearAllRiledUp={handleClearAllRiledUp}
            />
              );
            })()}

            {/* 2. Battlefield Role Unit Sections */}
            {isPlayMode && (activeRoster.units.length > 0 || hasAnyPlayTrackingChanges) && (() => {
              const bsCount = countBattleShockedUnitsInPlayState(playState);
              return (
                <div className="mb-3 px-3 py-2 rounded-xl bg-theme-surface/85 border border-theme-border-subtle flex items-center justify-between gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                    <span className="font-semibold text-theme-text">
                      Active:{' '}
                      <span className="font-mono text-emerald-400 font-bold">
                        {activeUnitsInPlay.length}
                      </span>
                    </span>
                    <span className="text-theme-border">•</span>
                    <span className="font-semibold text-theme-text">
                      Destroyed:{' '}
                      <span
                        className={`font-mono font-bold ${
                          destroyedUnits.length > 0 ? 'text-red-400' : 'text-theme-text-muted'
                        }`}
                      >
                        {destroyedUnits.length}
                      </span>
                    </span>
                    {bsCount > 0 && (
                      <>
                        <span className="text-theme-border">•</span>
                        <span className="font-semibold text-fuchsia-300 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>
                            Battle-shocked:{' '}
                            <span className="font-mono font-bold">{bsCount}</span>
                          </span>
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {bsCount > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllBattleShock}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg border border-fuchsia-500/50 bg-fuchsia-500/15 hover:bg-fuchsia-500/25 text-fuchsia-200 flex items-center gap-1 text-xs font-semibold shrink-0"
                        title="Clear Battle-shock from all units (start of Command phase)"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Clear BS</span>
                      </button>
                    )}

                    {hasAnyPlayTrackingChanges && (
                      <button
                        type="button"
                        onClick={handleResetPlayState}
                        className="btn-theme-secondary min-h-[30px] px-2.5 py-1 rounded-lg flex items-center gap-1.5 text-xs font-semibold shrink-0"
                        title="Restore all units to full models and wounds"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                        <span>Reset Game</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-3 pb-6">
              {activeArmyCategories.map((cat) => (
                <UnitSection
                  key={cat.key}
                  title={cat.title}
                  roleKey={cat.key}
                  units={getUnitsByRole(cat.key)}
                  allUnitsInRoster={activeRoster.units}
                  availableEnhancements={factionData.enhancements}
                  selectedDetachments={activeRoster.detachments}
                  factionId={activeRoster.factionId}
                  factionName={activeRoster.factionName}
                  battleSize={activeRoster.battleSize}
                  isPlayMode={isPlayMode}
                  playState={playState}
                  armyRuleType={trackableArmyRuleType}
                  unitLimit={cat.limit}
                  onOpenBrowser={handleOpenBrowser}
                  onStepPlayRemaining={handleStepPlayRemaining}
                  onSetPlayRemaining={handleSetPlayRemaining}
                  onPatchUnitPlayState={handlePatchUnitPlayState}
                  onOpenDatasheet={(u) => setActiveDatasheetUnitId(u.instanceId)}
                  onUpdateUnit={handleUpdateUnit}
                  onDuplicateUnit={handleDuplicateUnit}
                  onRemoveUnit={handleRemoveUnit}
                  onSetWarlord={handleSetWarlord}
                />
              ))}

              {isPlayMode && (
                <DestroyedUnitsSection
                  units={destroyedUnits}
                  allUnitsInRoster={activeRoster.units}
                  availableEnhancements={factionData.enhancements}
                  selectedDetachments={activeRoster.detachments}
                  factionId={activeRoster.factionId}
                  factionName={activeRoster.factionName}
                  playState={playState}
                  onStepPlayRemaining={handleStepPlayRemaining}
                  onSetPlayRemaining={handleSetPlayRemaining}
                  onOpenDatasheet={(u) => setActiveDatasheetUnitId(u.instanceId)}
                  onUpdateUnit={handleUpdateUnit}
                  onDuplicateUnit={handleDuplicateUnit}
                  onRemoveUnit={handleRemoveUnit}
                  onSetWarlord={handleSetWarlord}
                />
              )}
            </div>
          </>
        )}

      </main>

      {/* Modals & Drawers */}
      {factionData && (() => {
        // Compute opposing team's roster(s) for Play Mode MathHammer (Singles & Doubles aware)
        const mathHammerOpponentRosters: OpponentRosterEntry[] = [];
        if (isPlayMode && activeRoster) {
          const activeGame = loadActivePlayNowGame();
          const resolveR = (id?: string | null, snap?: ArmyRoster | null): ArmyRoster | null => {
            if (id) {
              const found = rosters.find((r) => r.id === id);
              if (found) return found;
            }
            return snap || null;
          };
          const activeRosterFresh = rosters.find((r) => r.id === activeRoster.id) || activeRoster;
          const homeAnchor =
            (doublesAnchorId ? rosters.find((r) => r.id === doublesAnchorId) : null) ||
            (playHomeAnchorId ? rosters.find((r) => r.id === playHomeAnchorId) : null) ||
            activeRosterFresh;

          const t1: OpponentRosterEntry[] = [{ roster: homeAnchor, label: 'Your List' }];
          const linkedT1Partner =
            homeAnchor.doublesEnabled && homeAnchor.partnerRosterId
              ? rosters.find((r) => r.id === homeAnchor.partnerRosterId) || null
              : null;
          const t1Partner =
            linkedT1Partner ||
            (activeGame?.isDoubles ? resolveR(activeGame.player.partnerRosterId, null) : null);
          if (t1Partner && t1Partner.id !== homeAnchor.id) {
            t1.push({ roster: t1Partner, label: 'Partner' });
          }

          const t2: OpponentRosterEntry[] = [];
          const opp1 =
            (activeGame ? resolveR(activeGame.opponent.rosterId, activeGame.opponent.rosterSnapshot) : null) ||
            (playOpponentRosterIds[0] ? rosters.find((r) => r.id === playOpponentRosterIds[0]) || null : null);
          const opp2 =
            (activeGame?.isDoubles ? resolveR(activeGame.opponent.partnerRosterId, null) : null) ||
            (playOpponentRosterIds[1] ? rosters.find((r) => r.id === playOpponentRosterIds[1]) || null : null);
          if (opp1 && !t1.some((x) => x.roster.id === opp1.id)) {
            t2.push({ roster: opp1, label: opp2 ? 'Opp 1' : 'Opponent' });
          }
          if (opp2 && !t1.some((x) => x.roster.id === opp2.id) && !t2.some((x) => x.roster.id === opp2.id)) {
            t2.push({ roster: opp2, label: 'Opp 2' });
          }

          const viewingTeam2 = t2.some((x) => x.roster.id === activeRoster.id);
          const targets = viewingTeam2 ? t1 : t2;
          mathHammerOpponentRosters.push(...targets);
        }

        return (
          <DatasheetModal
            unit={activeDatasheetUnit?.datasheet || null}
            selectedUnit={activeDatasheetUnit}
            activeRoster={activeRoster}
            opponentRosters={mathHammerOpponentRosters}
            allUnitsInRoster={activeRoster.units}
            availableEnhancements={factionData.enhancements}
            selectedDetachments={activeRoster.detachments}
            factionId={activeRoster.factionId}
            factionName={activeRoster.factionName}
            subFactionName={activeRoster.subFactionName}
            isPlayMode={isPlayMode}
            playState={playState}
            onStepPlayRemaining={handleStepPlayRemaining}
            onSetPlayRemaining={handleSetPlayRemaining}
            onPatchUnitPlayState={handlePatchUnitPlayState}
            onQuickSwapToRoster={(targetRoster) => {
              if (!playHomeAnchorId && activeRoster) {
                setPlayHomeAnchorId(activeRoster.id);
              }
              setActiveRoster(targetRoster);
            }}
            onUpdateUnit={handleUpdateUnit}
            onSetWarlord={handleSetWarlord}
            isOpen={Boolean(activeDatasheetUnit)}
            onClose={() => setActiveDatasheetUnitId(null)}
          />
        );
      })()}

      {factionData && (
        <UnitBrowserModal
          isOpen={isBrowserModalOpen}
          onClose={() => setIsBrowserModalOpen(false)}
          availableDatasheets={combinedFactionUnits}
          unitsInRoster={activeRoster.units}
          battleSize={activeRoster.battleSize}
          totalPoints={validation.totalPoints}
          pointsLimit={validation.pointsLimit}
          initialRoleFilter={browserRoleFilter}
          includeLegends={activeRoster.includeLegends || false}
          includeSpecialUnits={activeRoster.includeSpecialUnits || false}
          factionId={activeRoster.factionId}
          factionName={activeRoster.factionName}
          subFactionName={activeRoster.subFactionName}
          selectedDetachments={activeRoster.detachments}
          onToggleLegends={handleToggleLegends}
          onAddUnit={handleAddUnit}
        />
      )}

      <ValidationDrawer
        isOpen={isValidationDrawerOpen}
        onClose={() => setIsValidationDrawerOpen(false)}
        validation={validation}
      />

      <ExportModal
        roster={activeRoster}
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        initialFormat={exportModalFormat}
      />

      <ListSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        battleSize={activeRoster.battleSize}
        onUpdateBattleSize={handleUpdateBattleSize}
        includeLegends={activeRoster.includeLegends || false}
        onToggleLegends={handleToggleLegends}
        includeSpecialUnits={activeRoster.includeSpecialUnits || false}
        onToggleSpecialUnits={handleToggleSpecialUnits}
        rosterName={activeRoster.name}
        onRenameRoster={handleRenameRoster}
        customPointsLimit={activeRoster.customPointsLimit}
        defaultPointsLimit={
          activeRoster.battleSize === 'incursion'
            ? 1000
            : activeRoster.battleSize === 'onslaught'
            ? 3000
            : 2000
        }
        onSetCustomPointsLimit={handleSetCustomPointsLimit}
        themeId={activeRoster.themeId || null}
        customTheme={activeRoster.customTheme || null}
        onSetThemeId={handleSetRosterTheme}
        currentRosterId={activeRoster.id}
        allRosters={rosters}
        doublesEnabled={Boolean(activeRoster.doublesEnabled)}
        onToggleDoubles={handleToggleDoubles}
        partnerRosterId={activeRoster.partnerRosterId || null}
        onSetPartnerRosterId={handleSetPartnerRosterId}
        onImportPartnerRoster={handleImportPartnerRoster}
        doublesSync={activeRoster.doublesSync || null}
        doublesSyncStatus={doublesSyncStatuses[activeRoster.id] || null}
        onCreateDoublesSync={handleCreateDoublesSync}
        onJoinDoublesSync={handleJoinDoublesSync}
        onToggleDoublesSyncEnabled={handleToggleDoublesSyncEnabled}
        onSyncDoublesNow={handleSyncDoublesNow}
        onDisconnectDoublesSync={handleDisconnectDoublesSync}
      />

      {/* Floating Rules AI Assistant Pill in Play Mode */}
      {isPlayMode && (
        <button
          type="button"
          onClick={handleOpenAiRules}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs sm:text-sm shadow-xl shadow-amber-950/70 border border-amber-300/60 active:scale-95 transition-all"
          title="Open Rules Arbiter AI"
          aria-label="Open Rules Arbiter AI"
        >
          <BookOpen className="w-4 h-4 stroke-[2.5]" />
          <span>Rules AI</span>
        </button>
      )}

      {/* Gemini AI Modals */}
      <AiSettingsModal
        isOpen={isAiSettingsModalOpen}
        onClose={handleCloseAiSettings}
        onKeySaved={handleAiKeySaved}
      />

      <AiArmyCreatorModal
        isOpen={isAiArmyCreatorOpen}
        onClose={() => setIsAiArmyCreatorOpen(false)}
        onOpenSettings={() => {
          setIsAiArmyCreatorOpen(false);
          setPendingAiFeature('creator');
          setIsAiSettingsModalOpen(true);
        }}
        onCreateRoster={handleCreateNewRoster}
      />

      <AiRulesAssistant
        isOpen={isAiRulesAssistantOpen}
        onClose={() => setIsAiRulesAssistantOpen(false)}
        onOpenSettings={() => {
          setIsAiRulesAssistantOpen(false);
          setPendingAiFeature('rules');
          setIsAiSettingsModalOpen(true);
        }}
        activeRoster={activeRoster}
      />

      <AiListEvaluatorModal
        isOpen={isAiEvaluatorOpen}
        onClose={() => setIsAiEvaluatorOpen(false)}
        onOpenSettings={() => {
          setIsAiEvaluatorOpen(false);
          setPendingAiFeature('evaluator');
          setIsAiSettingsModalOpen(true);
        }}
        roster={activeRoster}
        validation={validation}
        factionData={factionData}
      />

      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
        activeRoster={activeRoster}
        onTicketsCountChange={setTrackedTicketsCount}
      />

      <GoveeLightsModal
        isOpen={isGoveeModalOpen}
        onClose={() => setIsGoveeModalOpen(false)}
      />

      <InstallPromptBanner />
      <StagingBanner />
      {backroomsPortal}
    </div>
  );
};

