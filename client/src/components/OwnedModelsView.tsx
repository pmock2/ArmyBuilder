import React, { useState, useEffect, useMemo } from 'react';
import {
  Package,
  Plus,
  Minus,
  Trash2,
  Search,
  X,
  Shield,
  Loader2,
  Check,
  Sparkles,
  Paintbrush,
  SlidersHorizontal
} from 'lucide-react';
import { FactionSummary, FactionDetail } from '../types/faction';
import {
  Datasheet,
  getUnitRole,
  isLegendsUnit,
  isUnitAllowedForChapter
} from '../types/roster';
import factionsIndexData from '../data/factions_index.json';
import {
  OwnedFactionInventory,
  OwnedUnitEntry,
  PaintStatus,
  PAINT_STATUS_ORDER,
  PAINT_STATUS_STEPS,
  createEmptyPaintBreakdown,
  createUniformPaintBreakdown,
  getUnitPaintBreakdown,
  getUnitUniformPaintStatus,
  setUnitUniformPaintStatus,
  adjustUnitModelCountWithPaint,
  adjustUnitPaintStepCount,
  saveOwnedFaction,
  deleteOwnedFaction
} from '../utils/ownedModelsStorage';
import { useBackNavigation } from '../utils/backNavigation';

interface OwnedModelsViewProps {
  ownedModels: Record<string, OwnedFactionInventory>;
  onUpdateOwnedModels: (next: Record<string, OwnedFactionInventory>) => void;
  onOpenAiArmyCreator?: () => void;
}

const ROLE_ORDER = [
  'Epic Hero',
  'Character',
  'Battleline',
  'Infantry',
  'Mounted',
  'Beast',
  'Swarm',
  'Monster',
  'Vehicle',
  'Dedicated Transport',
  'Aircraft',
  'Fortification',
  'Allied Units'
];

const PAINT_STEP_META: Record<
  PaintStatus,
  {
    label: string;
    dotClass: string;
    barClass: string;
    activeStepClass: string;
    passedStepClass: string;
    badgeClass: string;
    filterActiveClass: string;
  }
> = {
  unprimed: {
    label: 'Unprimed',
    dotClass: 'bg-slate-400',
    barClass: 'bg-slate-500',
    activeStepClass: 'bg-slate-800/95 border-slate-400 text-slate-100 shadow-sm',
    passedStepClass: 'bg-slate-800/45 border-slate-600/70 text-slate-300',
    badgeClass: 'bg-slate-800/90 border-slate-600 text-slate-200',
    filterActiveClass: 'bg-slate-800 border-slate-400 text-white shadow-sm'
  },
  primed: {
    label: 'Primed',
    dotClass: 'bg-sky-400',
    barClass: 'bg-sky-400',
    activeStepClass: 'bg-sky-950/90 border-sky-400 text-sky-200 shadow-sm',
    passedStepClass: 'bg-sky-950/35 border-sky-700/60 text-sky-300/90',
    badgeClass: 'bg-sky-950/80 border-sky-500/60 text-sky-300',
    filterActiveClass: 'bg-sky-950/90 border-sky-400 text-sky-200 shadow-sm'
  },
  based: {
    label: 'Based',
    dotClass: 'bg-amber-400',
    barClass: 'bg-amber-400',
    activeStepClass: 'bg-amber-950/80 border-amber-400 text-amber-200 shadow-sm',
    passedStepClass: 'bg-amber-950/30 border-amber-700/60 text-amber-300/90',
    badgeClass: 'bg-amber-950/70 border-amber-500/60 text-amber-300',
    filterActiveClass: 'bg-amber-950/80 border-amber-400 text-amber-200 shadow-sm'
  },
  unfinished: {
    label: 'Unfinished',
    dotClass: 'bg-violet-400',
    barClass: 'bg-violet-400',
    activeStepClass: 'bg-violet-950/85 border-violet-400 text-violet-200 shadow-sm',
    passedStepClass: 'bg-violet-950/35 border-violet-700/60 text-violet-300/90',
    badgeClass: 'bg-violet-950/75 border-violet-500/60 text-violet-300',
    filterActiveClass: 'bg-violet-950/85 border-violet-400 text-violet-200 shadow-sm'
  },
  finished: {
    label: 'Finished',
    dotClass: 'bg-emerald-400',
    barClass: 'bg-emerald-400',
    activeStepClass: 'bg-emerald-950/85 border-emerald-400 text-emerald-200 shadow-sm',
    passedStepClass: 'bg-emerald-950/35 border-emerald-700/60 text-emerald-300/90',
    badgeClass: 'bg-emerald-950/75 border-emerald-500/60 text-emerald-300',
    filterActiveClass: 'bg-emerald-950/85 border-emerald-400 text-emerald-200 shadow-sm'
  }
};

export const OwnedModelsView: React.FC<OwnedModelsViewProps> = ({
  ownedModels,
  onUpdateOwnedModels,
  onOpenAiArmyCreator
}) => {
  const factions = factionsIndexData as FactionSummary[];
  const trackedFactionIds = Object.keys(ownedModels);

  const [selectedFactionId, setSelectedFactionId] = useState<string>(
    () => trackedFactionIds[0] || ''
  );
  const [isAddFactionOpen, setIsAddFactionOpen] = useState(false);
  const [superFactionTab, setSuperFactionTab] = useState<'Imperium' | 'Chaos' | 'Xenos'>('Imperium');
  const [factionSearch, setFactionSearch] = useState('');

  // Faction datasheets state for adding units
  const [factionData, setFactionData] = useState<FactionDetail | null>(null);
  const [isLoadingFaction, setIsLoadingFaction] = useState(false);
  const [isAddUnitModalOpen, setIsAddUnitModalOpen] = useState(false);
  const [unitSearch, setUnitSearch] = useState('');
  const [unitRoleFilter, setUnitRoleFilter] = useState('All');
  const [includeLegends, setIncludeLegends] = useState(false);

  // Owned list filters & per-model split UI state
  const [ownedSearch, setOwnedSearch] = useState('');
  const [paintFilter, setPaintFilter] = useState<'all' | PaintStatus>('all');
  const [expandedSplitIds, setExpandedSplitIds] = useState<Record<string, boolean>>({});

  useBackNavigation(isAddFactionOpen, () => setIsAddFactionOpen(false));
  useBackNavigation(isAddUnitModalOpen, () => setIsAddUnitModalOpen(false));

  // Keep selectedFactionId valid if tracked list changes
  useEffect(() => {
    if (selectedFactionId && ownedModels[selectedFactionId]) return;
    const keys = Object.keys(ownedModels);
    if (keys.length > 0) {
      setSelectedFactionId(keys[0]);
    } else {
      setSelectedFactionId('');
    }
  }, [ownedModels, selectedFactionId]);

  // Reset per-faction filters when switching armies
  useEffect(() => {
    setPaintFilter('all');
    setOwnedSearch('');
    setExpandedSplitIds({});
  }, [selectedFactionId]);

  // Fetch faction datasheets when opening Add Unit modal or switching tracked faction
  useEffect(() => {
    if (!selectedFactionId) {
      setFactionData(null);
      return;
    }

    let active = true;
    setIsLoadingFaction(true);
    fetch(`${import.meta.env.BASE_URL}data/factions/${selectedFactionId}.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: FactionDetail | null) => {
        if (active) setFactionData(data);
      })
      .catch((err) => {
        console.error('Failed to load faction datasheets for owned models:', err);
        if (active) setFactionData(null);
      })
      .finally(() => {
        if (active) setIsLoadingFaction(false);
      });

    return () => {
      active = false;
    };
  }, [selectedFactionId]);

  const currentInventory = selectedFactionId ? ownedModels[selectedFactionId] : null;
  const currentFactionSummary = factions.find((f) => f.id === selectedFactionId);

  const handleSelectOrCreateFaction = (fac: FactionSummary) => {
    if (!ownedModels[fac.id]) {
      const updated = saveOwnedFaction({
        factionId: fac.id,
        factionName: fac.name,
        units: [],
        updatedAt: new Date().toISOString()
      });
      onUpdateOwnedModels(updated);
    }
    setSelectedFactionId(fac.id);
    setIsAddFactionOpen(false);
    setFactionSearch('');
  };

  const handleRemoveFaction = (factionId: string) => {
    const updated = deleteOwnedFaction(factionId);
    onUpdateOwnedModels(updated);
  };

  const handleAddUnit = (ds: Datasheet) => {
    if (!currentInventory) return;
    const minModels = ds.minModels || 1;
    const maxModels = ds.maxModels || minModels;
    const existingIdx = currentInventory.units.findIndex(
      (u) => u.datasheetId === ds.id || u.name === ds.name
    );

    let nextUnits: OwnedUnitEntry[];
    if (existingIdx >= 0) {
      nextUnits = currentInventory.units.map((u, idx) =>
        idx === existingIdx
          ? adjustUnitModelCountWithPaint(u, u.modelsCount + minModels)
          : u
      );
    } else {
      nextUnits = [
        ...currentInventory.units,
        {
          datasheetId: ds.id,
          name: ds.name,
          role: getUnitRole(ds),
          modelsCount: minModels,
          minModels,
          maxModels,
          baseCost: ds.baseCost || 0,
          paintStatus: 'unprimed',
          paintBreakdown: createUniformPaintBreakdown('unprimed', minModels)
        }
      ];
    }

    const updated = saveOwnedFaction({
      ...currentInventory,
      units: nextUnits
    });
    onUpdateOwnedModels(updated);
  };

  const handleSetModelCount = (datasheetId: string, nextCount: number) => {
    if (!currentInventory) return;
    const clamped = Math.max(0, Math.floor(nextCount));
    const nextUnits =
      clamped === 0
        ? currentInventory.units.filter((u) => u.datasheetId !== datasheetId)
        : currentInventory.units.map((u) =>
            u.datasheetId === datasheetId
              ? adjustUnitModelCountWithPaint(u, clamped)
              : u
          );

    const updated = saveOwnedFaction({
      ...currentInventory,
      units: nextUnits
    });
    onUpdateOwnedModels(updated);
  };

  const handleSetPaintStatus = (datasheetId: string, status: PaintStatus) => {
    if (!currentInventory) return;
    const nextUnits = currentInventory.units.map((u) =>
      u.datasheetId === datasheetId ? setUnitUniformPaintStatus(u, status) : u
    );
    const updated = saveOwnedFaction({
      ...currentInventory,
      units: nextUnits
    });
    onUpdateOwnedModels(updated);
  };

  const handleAdjustPaintStep = (
    datasheetId: string,
    step: PaintStatus,
    delta: 1 | -1
  ) => {
    if (!currentInventory) return;
    const nextUnits = currentInventory.units.map((u) =>
      u.datasheetId === datasheetId ? adjustUnitPaintStepCount(u, step, delta) : u
    );
    const updated = saveOwnedFaction({
      ...currentInventory,
      units: nextUnits
    });
    onUpdateOwnedModels(updated);
  };

  const toggleSplitExpanded = (datasheetId: string) => {
    setExpandedSplitIds((prev) => ({
      ...prev,
      [datasheetId]: !prev[datasheetId]
    }));
  };

  const availableUnitsForPicker = useMemo(() => {
    if (!factionData?.units || !selectedFactionId) return [];
    const subName = currentFactionSummary?.isSubFaction ? currentFactionSummary.name : undefined;
    const roleCtx = { factionId: selectedFactionId, factionName: currentFactionSummary?.name || null };
    return factionData.units
      .filter((d) => {
        if (!isUnitAllowedForChapter(d, selectedFactionId, subName)) return false;
        if (!includeLegends && isLegendsUnit(d)) return false;
        if (unitRoleFilter !== 'All' && getUnitRole(d, roleCtx) !== unitRoleFilter) return false;
        if (unitSearch.trim()) {
          const q = unitSearch.toLowerCase();
          if (
            !d.name.toLowerCase().includes(q) &&
            !(d.categories || []).some((c) => c.toLowerCase().includes(q))
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [factionData, selectedFactionId, currentFactionSummary, includeLegends, unitRoleFilter, unitSearch]);

  const pickerRoles = useMemo(() => {
    if (!factionData?.units || !selectedFactionId) return ['All'];
    const subName = currentFactionSummary?.isSubFaction ? currentFactionSummary.name : undefined;
    const roleCtx = { factionId: selectedFactionId, factionName: currentFactionSummary?.name || null };
    const roleSet = new Set<string>();
    for (const d of factionData.units) {
      if (!isUnitAllowedForChapter(d, selectedFactionId, subName)) continue;
      if (!includeLegends && isLegendsUnit(d)) continue;
      roleSet.add(getUnitRole(d, roleCtx));
    }
    return ['All', ...ROLE_ORDER.filter((r) => roleSet.has(r))];
  }, [factionData, selectedFactionId, currentFactionSummary, includeLegends]);

  const armyPaintTotals = useMemo(() => {
    const totals = createEmptyPaintBreakdown();
    if (!currentInventory) return totals;
    for (const u of currentInventory.units) {
      const b = getUnitPaintBreakdown(u);
      for (const step of PAINT_STATUS_ORDER) {
        totals[step] += b[step];
      }
    }
    return totals;
  }, [currentInventory]);

  const groupedOwnedUnits = useMemo(() => {
    if (!currentInventory) return [];
    const q = ownedSearch.trim().toLowerCase();
    const filtered = currentInventory.units.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q)) return false;
      if (paintFilter !== 'all') {
        const b = getUnitPaintBreakdown(u);
        if (b[paintFilter] <= 0) return false;
      }
      return true;
    });

    const groups = new Map<string, OwnedUnitEntry[]>();
    for (const u of filtered) {
      const role = u.role || 'Other';
      if (!groups.has(role)) groups.set(role, []);
      groups.get(role)!.push(u);
    }

    return Array.from(groups.entries())
      .sort(([a], [b]) => {
        const ia = ROLE_ORDER.indexOf(a);
        const ib = ROLE_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      })
      .map(([role, units]) => ({
        role,
        units: units.sort((a, b) => a.name.localeCompare(b.name))
      }));
  }, [currentInventory, ownedSearch, paintFilter]);

  const totalModelsInFaction = currentInventory
    ? currentInventory.units.reduce((sum, u) => sum + u.modelsCount, 0)
    : 0;

  const finishedPercent =
    totalModelsInFaction > 0
      ? Math.round((armyPaintTotals.finished / totalModelsInFaction) * 100)
      : 0;

  // Factions filtered for Add Faction modal
  const selectableFactions = useMemo(() => {
    const q = factionSearch.trim().toLowerCase();
    return factions
      .filter((f) => {
        if (q) return f.name.toLowerCase().includes(q);
        return f.superFaction.toLowerCase() === superFactionTab.toLowerCase();
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [factions, superFactionTab, factionSearch]);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header & Tracked Armies Bar */}
      <div className="bg-theme-surface border border-theme-border-subtle rounded-2xl p-3 sm:p-4 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
          <div>
            <h2 className="font-warhammer text-base sm:text-lg font-bold text-theme-text flex items-center gap-2">
              <Package className="w-5 h-5 text-sky-400 shrink-0" />
              <span>Owned Models Collection</span>
            </h2>
            <p className="text-xs text-theme-text-secondary mt-0.5 leading-relaxed">
              Track your units, model counts, and painting progress per army.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto flex-shrink-0">
            {onOpenAiArmyCreator && totalModelsInFaction > 0 && (
              <button
                type="button"
                onClick={onOpenAiArmyCreator}
                className="flex-1 sm:flex-initial justify-center min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white shadow-sm flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Build AI List</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsAddFactionOpen(true)}
              className="btn-theme-primary flex-1 sm:flex-initial justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
              <span>Track Army</span>
            </button>
          </div>
        </div>

        {/* Tracked Army Pills */}
        {trackedFactionIds.length > 0 && (
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto sm:flex-wrap pt-2.5 pb-0.5 border-t border-theme-border-subtle">
            {trackedFactionIds.map((fid) => {
              const inv = ownedModels[fid];
              const count = inv.units.reduce((s, u) => s + u.modelsCount, 0);
              const isSelected = fid === selectedFactionId;
              return (
                <button
                  key={fid}
                  type="button"
                  onClick={() => setSelectedFactionId(fid)}
                  className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-2 ${
                    isSelected
                      ? 'bg-sky-950/80 border-sky-500 text-white shadow-sm'
                      : 'bg-theme-card border-theme-border text-theme-text-secondary hover:text-theme-text'
                  }`}
                >
                  <span className="whitespace-nowrap">{inv.factionName}</span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-900/90 text-sky-300 border border-slate-700/80">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty State: No Faction Tracked */}
      {!currentInventory ? (
        <div className="bg-theme-surface border border-theme-border-subtle rounded-2xl p-6 sm:p-12 text-center max-w-lg mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-sky-950/60 border border-sky-700/50 flex items-center justify-center mx-auto mb-4 text-sky-400">
            <Package className="w-7 h-7" />
          </div>
          <h3 className="font-warhammer text-base sm:text-lg font-bold text-theme-text mb-2">
            No Armies Tracked Yet
          </h3>
          <p className="text-xs sm:text-sm text-theme-text-secondary mb-5 leading-relaxed">
            Pick your first Warhammer 40,000 army to start logging the units, models, and paint progress on your shelf.
          </p>
          <button
            type="button"
            onClick={() => setIsAddFactionOpen(true)}
            className="btn-theme-primary min-h-[42px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Select an Army to Track</span>
          </button>
        </div>
      ) : (
        /* Active Army Collection */
        <div className="bg-theme-surface border border-theme-border-subtle rounded-2xl p-3 sm:p-4 shadow-md space-y-3.5 sm:space-y-4">
          {/* Army Title + Delete */}
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-theme-border-subtle">
            <div className="min-w-0">
              <h3 className="font-warhammer text-base sm:text-lg font-extrabold text-theme-text truncate">
                {currentInventory.factionName}
              </h3>
              <div className="flex items-center gap-2 flex-wrap mt-1">
                <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-sky-950/70 text-sky-300 border border-sky-700/50">
                  {currentInventory.units.length} {currentInventory.units.length === 1 ? 'unit' : 'units'} • {totalModelsInFaction} {totalModelsInFaction === 1 ? 'model' : 'models'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleRemoveFaction(currentInventory.factionId)}
              className="btn-theme-danger-icon min-h-[36px] min-w-[36px] rounded-xl shrink-0"
              title={`Stop tracking ${currentInventory.factionName}`}
              aria-label={`Remove ${currentInventory.factionName}`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {/* Search + Add Unit Row */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={ownedSearch}
                onChange={(e) => setOwnedSearch(e.target.value)}
                placeholder="Search units..."
                aria-label="Filter owned units by name"
                className="w-full min-h-[38px] bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
              />
              {ownedSearch && (
                <button
                  type="button"
                  onClick={() => setOwnedSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsAddUnitModalOpen(true)}
              className="btn-theme-primary min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Unit</span>
            </button>
          </div>

          {/* Army Paint Progress & Filter Controls */}
          {currentInventory.units.length > 0 && (
            <div className="rounded-xl bg-theme-bg/60 border border-theme-border-subtle p-2.5 sm:p-3 space-y-2.5">
              {/* Stacked Paint Progress Bar */}
              {totalModelsInFaction > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-theme-text-secondary flex items-center gap-1.5">
                      <Paintbrush className="w-3.5 h-3.5 text-theme-accent-soft" />
                      <span>Paint Progress</span>
                    </span>
                    <span className="font-mono font-bold text-emerald-300">
                      {armyPaintTotals.finished}/{totalModelsInFaction} finished ({finishedPercent}%)
                    </span>
                  </div>
                  <div
                    className="h-2 w-full rounded-full overflow-hidden flex bg-slate-900 border border-theme-border-subtle"
                    aria-label={`Paint progress: ${finishedPercent}% finished`}
                  >
                    {PAINT_STATUS_ORDER.map((step) => {
                      const count = armyPaintTotals[step];
                      if (count <= 0) return null;
                      const pct = (count / totalModelsInFaction) * 100;
                      return (
                        <div
                          key={step}
                          style={{ width: `${pct}%` }}
                          className={`${PAINT_STEP_META[step].barClass} transition-all duration-300`}
                          title={`${PAINT_STEP_META[step].label}: ${count}`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Paint Status Filter Pills (3x2 grid on mobile, inline flex on desktop) */}
              <div
                className="grid grid-cols-3 sm:flex sm:flex-wrap gap-1.5"
                role="group"
                aria-label="Filter models by paint status"
              >
                <button
                  type="button"
                  onClick={() => setPaintFilter('all')}
                  aria-pressed={paintFilter === 'all'}
                  className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all flex items-center justify-between sm:justify-start gap-1.5 ${
                    paintFilter === 'all'
                      ? 'bg-theme-accent/20 border-theme-accent text-theme-text shadow-sm'
                      : 'bg-theme-card/80 border-theme-border-subtle text-theme-text-secondary hover:text-theme-text'
                  }`}
                >
                  <span className="truncate">All</span>
                  <span className="font-mono text-[10px] opacity-85">{totalModelsInFaction}</span>
                </button>

                {PAINT_STATUS_STEPS.map((step) => {
                  const meta = PAINT_STEP_META[step.id];
                  const active = paintFilter === step.id;
                  const count = armyPaintTotals[step.id];
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setPaintFilter(active ? 'all' : step.id)}
                      aria-pressed={active}
                      className={`min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all flex items-center justify-between sm:justify-start gap-1 ${
                        active
                          ? meta.filterActiveClass
                          : 'bg-theme-card/80 border-theme-border-subtle text-theme-text-secondary hover:text-theme-text'
                      }`}
                    >
                      <span className="flex items-center gap-1 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                        <span className="truncate">{step.label}</span>
                      </span>
                      <span className="font-mono text-[10px] opacity-85 shrink-0">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Units List */}
          {currentInventory.units.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs sm:text-sm text-theme-text-secondary">
                No units added to {currentInventory.factionName} yet.
              </p>
              <button
                type="button"
                onClick={() => setIsAddUnitModalOpen(true)}
                className="btn-theme-secondary min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-sky-400" />
                <span>Browse {currentInventory.factionName} Units</span>
              </button>
            </div>
          ) : groupedOwnedUnits.length === 0 ? (
            <div className="py-8 text-center space-y-2.5">
              <p className="text-xs text-slate-400">
                {paintFilter !== 'all' && ownedSearch.trim()
                  ? `No ${PAINT_STEP_META[paintFilter].label.toLowerCase()} units match "${ownedSearch}".`
                  : paintFilter !== 'all'
                  ? `No models marked as ${PAINT_STEP_META[paintFilter].label.toLowerCase()}.`
                  : `No owned units match "${ownedSearch}".`}
              </p>
              {(paintFilter !== 'all' || ownedSearch.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setPaintFilter('all');
                    setOwnedSearch('');
                  }}
                  className="btn-theme-secondary px-3 py-1.5 rounded-lg text-xs font-semibold"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-5">
              {groupedOwnedUnits.map((group) => {
                const totalGroupModels = group.units.reduce((s, u) => s + u.modelsCount, 0);
                const matchingGroupModels =
                  paintFilter === 'all'
                    ? totalGroupModels
                    : group.units.reduce(
                        (s, u) => s + getUnitPaintBreakdown(u)[paintFilter],
                        0
                      );

                return (
                  <div key={group.role}>
                    <h4 className="font-warhammer text-xs font-bold uppercase tracking-wider text-sky-400 mb-2 flex items-center gap-2">
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span>{group.role}</span>
                      <span className="text-slate-400 font-mono text-[11px]">
                        {paintFilter === 'all'
                          ? `(${totalGroupModels} ${totalGroupModels === 1 ? 'model' : 'models'})`
                          : `(${matchingGroupModels} ${PAINT_STEP_META[paintFilter].label.toLowerCase()})`}
                      </span>
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {group.units.map((u) => {
                        const breakdown = getUnitPaintBreakdown(u);
                        const uniformStatus = getUnitUniformPaintStatus(breakdown, u.modelsCount);
                        const isMixed = uniformStatus === null;
                        const activeStepIdx = uniformStatus
                          ? PAINT_STATUS_ORDER.indexOf(uniformStatus)
                          : -1;
                        const isSplitOpen = Boolean(expandedSplitIds[u.datasheetId]);

                        return (
                          <div
                            key={u.datasheetId}
                            className="card-theme-item p-3 sm:p-3.5 flex flex-col gap-2.5"
                          >
                            {/* Unit Title & Remove */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="font-warhammer text-sm font-bold text-theme-text leading-snug break-words">
                                  {u.name}
                                </div>
                                <div className="text-[11px] text-theme-text-muted font-mono mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                  <span>
                                    Size: {u.minModels}
                                    {u.maxModels > u.minModels ? `–${u.maxModels}` : ''} • {u.baseCost} pts
                                  </span>
                                  {paintFilter !== 'all' && isMixed && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[10px] font-sans font-bold ${PAINT_STEP_META[paintFilter].badgeClass}`}
                                    >
                                      {breakdown[paintFilter]}/{u.modelsCount}{' '}
                                      {PAINT_STEP_META[paintFilter].label}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleSetModelCount(u.datasheetId, 0)}
                                className="btn-theme-danger-icon w-8 h-8 rounded-lg shrink-0"
                                title={`Remove ${u.name}`}
                                aria-label={`Remove ${u.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Models Owned Count Stepper */}
                            <div className="flex items-center justify-between gap-2 bg-theme-bg/55 border border-theme-border-subtle/80 rounded-xl px-2.5 py-1.5">
                              <span className="text-[11px] font-semibold text-theme-text-secondary">
                                Models owned
                              </span>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSetModelCount(u.datasheetId, u.modelsCount - 1)}
                                  className="btn-theme-icon w-8 h-8 rounded-lg"
                                  aria-label={`Decrease ${u.name} owned count`}
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>

                                <input
                                  type="number"
                                  min={0}
                                  value={u.modelsCount}
                                  onChange={(e) =>
                                    handleSetModelCount(
                                      u.datasheetId,
                                      parseInt(e.target.value, 10) || 0
                                    )
                                  }
                                  className="w-12 h-8 text-center font-mono text-xs font-bold bg-slate-900 border border-slate-700 rounded-lg text-sky-300 focus:outline-none focus:border-sky-500"
                                  aria-label={`${u.name} model count`}
                                />

                                <button
                                  type="button"
                                  onClick={() => handleSetModelCount(u.datasheetId, u.modelsCount + 1)}
                                  className="btn-theme-icon w-8 h-8 rounded-lg"
                                  aria-label={`Increase ${u.name} owned count`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Painting Section */}
                            <div className="pt-2 border-t border-theme-border-subtle/80 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Paintbrush className="w-3.5 h-3.5 text-theme-accent-soft shrink-0" />
                                  <span className="text-[11px] font-bold uppercase tracking-wider text-theme-text-secondary">
                                    Painting
                                  </span>
                                  {isMixed ? (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md border bg-theme-elevated border-theme-border text-theme-text">
                                      Mixed
                                    </span>
                                  ) : (
                                    uniformStatus && (
                                      <span
                                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${PAINT_STEP_META[uniformStatus].badgeClass}`}
                                      >
                                        {PAINT_STEP_META[uniformStatus].label}
                                      </span>
                                    )
                                  )}
                                </div>

                                {u.modelsCount > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleSplitExpanded(u.datasheetId)}
                                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border flex items-center gap-1 transition-colors shrink-0 ${
                                      isSplitOpen
                                        ? 'bg-theme-accent/20 border-theme-accent text-theme-accent-soft'
                                        : 'bg-theme-elevated/80 border-theme-border text-theme-text-secondary hover:text-theme-text'
                                    }`}
                                    aria-expanded={isSplitOpen}
                                    aria-label={`Track painting by model for ${u.name}`}
                                  >
                                    <SlidersHorizontal className="w-3 h-3" />
                                    <span>{isSplitOpen ? 'Done' : 'By Model'}</span>
                                  </button>
                                )}
                              </div>

                              {/* Mini Unit Paint Progress Strip */}
                              {u.modelsCount > 0 && (
                                <div className="h-1 w-full rounded-full overflow-hidden flex bg-slate-900/90">
                                  {PAINT_STATUS_ORDER.map((step) => {
                                    const count = breakdown[step];
                                    if (count <= 0) return null;
                                    const pct = (count / u.modelsCount) * 100;
                                    return (
                                      <div
                                        key={step}
                                        style={{ width: `${pct}%` }}
                                        className={PAINT_STEP_META[step].barClass}
                                      />
                                    );
                                  })}
                                </div>
                              )}

                              {/* 5-Step Paint Status Selector */}
                              <div
                                className="grid grid-cols-5 gap-1"
                                role="group"
                                aria-label={`Paint status steps for ${u.name}`}
                              >
                                {PAINT_STATUS_STEPS.map((step, idx) => {
                                  const meta = PAINT_STEP_META[step.id];
                                  const stepCount = breakdown[step.id];
                                  const isCurrent = uniformStatus === step.id;
                                  const isPassed = !isMixed && activeStepIdx > idx;
                                  const hasModelsInStep = isMixed && stepCount > 0;

                                  let stepStyle =
                                    'bg-theme-bg/60 border-theme-border-subtle text-theme-text-muted hover:text-theme-text hover:border-theme-border';
                                  if (isCurrent || hasModelsInStep) {
                                    stepStyle = meta.activeStepClass;
                                  } else if (isPassed) {
                                    stepStyle = meta.passedStepClass;
                                  }

                                  return (
                                    <button
                                      key={step.id}
                                      type="button"
                                      onClick={() => handleSetPaintStatus(u.datasheetId, step.id)}
                                      aria-pressed={isCurrent || hasModelsInStep}
                                      title={`Set all ${u.name} models to ${step.label}`}
                                      className={`min-h-[38px] px-0.5 py-1 rounded-lg border text-[10px] font-semibold leading-tight flex flex-col items-center justify-center gap-0.5 transition-all active:scale-[0.98] ${stepStyle}`}
                                    >
                                      <span className="flex items-center gap-1">
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full ${
                                            isCurrent || isPassed || hasModelsInStep
                                              ? meta.dotClass
                                              : 'bg-slate-600'
                                          }`}
                                        />
                                        {isMixed && stepCount > 0 && (
                                          <span className="font-mono text-[10px] font-bold">
                                            {stepCount}
                                          </span>
                                        )}
                                      </span>
                                      <span className="truncate max-w-full">{step.label}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Optional Per-Model Breakdown Editor */}
                              {isSplitOpen && u.modelsCount > 1 && (
                                <div className="pt-1.5 space-y-1.5 border-t border-theme-border-subtle/60">
                                  <div className="text-[10px] text-theme-text-muted flex items-center justify-between">
                                    <span>Assign individual models per stage</span>
                                    <span className="font-mono">Total: {u.modelsCount}</span>
                                  </div>
                                  {PAINT_STATUS_STEPS.map((step, idx) => {
                                    const meta = PAINT_STEP_META[step.id];
                                    const count = breakdown[step.id];
                                    const canDecrement = idx > 0 && count > 0;
                                    const canIncrement = count < u.modelsCount;
                                    return (
                                      <div
                                        key={step.id}
                                        className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-theme-bg/55 border border-theme-border-subtle/70"
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                                          <span className="text-xs font-medium text-theme-text truncate">
                                            {step.label}
                                          </span>
                                        </div>

                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            type="button"
                                            disabled={count === u.modelsCount}
                                            onClick={() => handleSetPaintStatus(u.datasheetId, step.id)}
                                            className="px-1.5 h-7 rounded-md text-[10px] font-semibold border border-theme-border bg-theme-elevated/80 text-theme-text-secondary hover:text-theme-text disabled:opacity-35 disabled:pointer-events-none"
                                            title={`Set all ${u.modelsCount} models to ${step.label}`}
                                          >
                                            All
                                          </button>
                                          <button
                                            type="button"
                                            disabled={!canDecrement}
                                            onClick={() =>
                                              handleAdjustPaintStep(u.datasheetId, step.id, -1)
                                            }
                                            className="btn-theme-icon w-7 h-7 rounded-md disabled:opacity-35 disabled:pointer-events-none"
                                            aria-label={`Move 1 ${u.name} model back from ${step.label}`}
                                          >
                                            <Minus className="w-3 h-3" />
                                          </button>
                                          <span className="w-6 text-center font-mono text-xs font-bold text-theme-text">
                                            {count}
                                          </span>
                                          <button
                                            type="button"
                                            disabled={!canIncrement}
                                            onClick={() =>
                                              handleAdjustPaintStep(u.datasheetId, step.id, 1)
                                            }
                                            className="btn-theme-icon w-7 h-7 rounded-md disabled:opacity-35 disabled:pointer-events-none"
                                            aria-label={`Move 1 ${u.name} model to ${step.label}`}
                                          >
                                            <Plus className="w-3 h-3" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Track New Army / Faction */}
      {isAddFactionOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/80 backdrop-blur-md"
          onClick={() => setIsAddFactionOpen(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800">
              <h3 className="font-warhammer text-base font-bold text-slate-100">
                Select Army to Track
              </h3>
              <button
                type="button"
                onClick={() => setIsAddFactionOpen(false)}
                className="btn-theme-icon w-9 h-9 rounded-xl"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 sm:p-4 space-y-3 border-b border-slate-800 bg-slate-900/70">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={factionSearch}
                  onChange={(e) => setFactionSearch(e.target.value)}
                  placeholder="Search factions (e.g. Salamanders, Necrons, Orks)..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>

              {!factionSearch.trim() && (
                <div className="grid grid-cols-3 gap-2">
                  {(['Imperium', 'Chaos', 'Xenos'] as const).map((sf) => (
                    <button
                      key={sf}
                      type="button"
                      onClick={() => setSuperFactionTab(sf)}
                      className={`py-1.5 rounded-xl text-xs font-bold border transition-all ${
                        superFactionTab === sf
                          ? 'bg-sky-950/80 border-sky-500 text-sky-300'
                          : 'bg-slate-850 border-slate-750 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sf}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3 sm:p-4 overflow-y-auto flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {selectableFactions.map((fac) => {
                const alreadyTracked = Boolean(ownedModels[fac.id]);
                return (
                  <button
                    key={fac.id}
                    type="button"
                    onClick={() => handleSelectOrCreateFaction(fac)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                      alreadyTracked
                        ? 'bg-sky-950/40 border-sky-600/60 text-sky-200'
                        : 'bg-slate-850 border-slate-750 hover:border-sky-500/60 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-warhammer text-xs sm:text-sm font-bold truncate">
                        {fac.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {fac.superFaction}{fac.isSubFaction ? ' • Subfaction' : ''}
                      </div>
                    </div>
                    {alreadyTracked && <Check className="w-4 h-4 text-sky-400 flex-shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Units to Selected Army */}
      {isAddUnitModalOpen && currentInventory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-md"
          onClick={() => setIsAddUnitModalOpen(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 w-full max-w-3xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800 gap-2">
              <div className="min-w-0">
                <h3 className="font-warhammer text-sm sm:text-base font-bold text-slate-100 truncate">
                  Add Owned {currentInventory.factionName} Units
                </h3>
                <p className="text-[11px] text-slate-400">
                  Tap + Add to log a unit with its base squad size, or adjust counts anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddUnitModalOpen(false)}
                className="btn-theme-icon w-9 h-9 rounded-xl shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 sm:p-4 border-b border-slate-800 bg-slate-900/80 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={unitSearch}
                    onChange={(e) => setUnitSearch(e.target.value)}
                    placeholder="Search units by name or keyword..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer px-2.5 py-2 rounded-xl bg-slate-850 border border-slate-750 self-start sm:self-auto shrink-0">
                  <input
                    type="checkbox"
                    checked={includeLegends}
                    onChange={(e) => setIncludeLegends(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-sky-500"
                  />
                  <span>Include Legends</span>
                </label>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {pickerRoles.map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setUnitRoleFilter(role)}
                    className={`whitespace-nowrap px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      unitRoleFilter === role
                        ? 'bg-sky-600 text-white border-sky-400'
                        : 'bg-slate-850 text-slate-300 border-slate-750 hover:border-slate-600'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 sm:p-4 overflow-y-auto flex-1 space-y-2">
              {isLoadingFaction ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sky-400 text-sm">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Loading {currentInventory.factionName} units...</span>
                </div>
              ) : availableUnitsForPicker.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No units match your search/filter.
                </div>
              ) : (
                availableUnitsForPicker.map((ds) => {
                  const ownedEntry = currentInventory.units.find(
                    (u) => u.datasheetId === ds.id || u.name === ds.name
                  );
                  return (
                    <div
                      key={ds.id}
                      className="p-3 rounded-xl bg-slate-850 border border-slate-750 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-warhammer text-xs sm:text-sm font-bold text-slate-100 leading-snug">
                            {ds.name}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700">
                            {getUnitRole(ds)}
                          </span>
                          {ownedEntry && (
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/50">
                              Owned: {ownedEntry.modelsCount}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Base squad: {ds.minModels || 1}
                          {ds.maxModels && ds.maxModels > (ds.minModels || 1)
                            ? `–${ds.maxModels}`
                            : ''}{' '}
                          models • {ds.baseCost} pts
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddUnit(ds)}
                        className="btn-theme-primary min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 flex-shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>{ownedEntry ? `+${ds.minModels || 1}` : 'Add'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
