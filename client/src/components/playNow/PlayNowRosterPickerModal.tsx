import React, { useState, useMemo, useEffect } from 'react';
import { X, Search, Check, Shield, Swords } from 'lucide-react';
import { ArmyRoster, getRosterLastViewedMs, sortRostersByMostRecent } from '../../types/roster';
import { useBackNavigation } from '../../utils/backNavigation';

interface PlayNowRosterPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  rosters: ArmyRoster[];
  selectedRosterId: string;
  onSelectRoster: (rosterId: string) => void;
  title?: string;
  accent?: 'sky' | 'rose';
}

function getRosterGroupLabel(roster: ArmyRoster): string {
  if (roster.subFactionName && roster.subFactionName !== roster.factionName) {
    return `${roster.factionName} — ${roster.subFactionName}`;
  }
  return roster.subFactionName || roster.factionName || 'Other';
}

export const PlayNowRosterPickerModal: React.FC<PlayNowRosterPickerModalProps> = ({
  isOpen,
  onClose,
  rosters,
  selectedRosterId,
  onSelectRoster,
  title = 'Select Army List',
  accent = 'sky'
}) => {
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');

  useBackNavigation(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setSelectedGroup('ALL');
    }
  }, [isOpen]);

  // All faction/chapter groups sorted by most recently viewed list (with A-Z tie-breaker)
  const groups = useMemo(() => {
    const map = new Map<string, ArmyRoster[]>();
    for (const r of rosters) {
      const label = getRosterGroupLabel(r);
      const arr = map.get(label) || [];
      arr.push(r);
      map.set(label, arr);
    }
    return Array.from(map.entries())
      .map(([label, list]) => {
        const sortedRosters = sortRostersByMostRecent(list);
        return {
          label,
          rosters: sortedRosters,
          mostRecentMs: sortedRosters.length > 0 ? getRosterLastViewedMs(sortedRosters[0]) : 0
        };
      })
      .sort((a, b) => {
        const diff = b.mostRecentMs - a.mostRecentMs;
        if (diff !== 0) return diff;
        return a.label.localeCompare(b.label);
      });
  }, [rosters]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups
      .filter((g) => selectedGroup === 'ALL' || g.label === selectedGroup)
      .map((g) => ({
        label: g.label,
        rosters: q
          ? g.rosters.filter((r) => {
              const det = r.detachments?.[0]?.name || '';
              const disp = r.forceDisposition || r.forceDispositions?.[0] || '';
              return (
                r.name.toLowerCase().includes(q) ||
                g.label.toLowerCase().includes(q) ||
                det.toLowerCase().includes(q) ||
                disp.toLowerCase().includes(q)
              );
            })
          : g.rosters
      }))
      .filter((g) => g.rosters.length > 0);
  }, [groups, selectedGroup, search]);

  if (!isOpen) return null;

  const isSky = accent === 'sky';
  const activeChipClass = isSky
    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
    : 'bg-rose-500/20 border-rose-400 text-rose-200';
  const selectedRowClass = isSky
    ? 'bg-sky-950/45 border-sky-400/70'
    : 'bg-rose-950/45 border-rose-400/70';
  const checkColor = isSky ? 'text-sky-300' : 'text-rose-300';

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-theme-surface border border-theme-border rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[86vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {isSky ? (
              <Shield className="w-4 h-4 text-sky-400 shrink-0" />
            ) : (
              <Swords className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text truncate">
              {title}
            </h3>
            <span className="text-[11px] font-mono text-theme-text-muted shrink-0">
              ({rosters.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Faction/Chapter Filter Bar */}
        <div className="p-3 space-y-2.5 border-b border-theme-border-subtle bg-theme-surface shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-theme-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by list name, faction, or detachment..."
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-theme-bg border border-theme-border text-xs sm:text-sm text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-accent"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-theme-text-muted hover:text-theme-text"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {groups.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedGroup('ALL')}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedGroup === 'ALL'
                    ? activeChipClass
                    : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                }`}
              >
                All ({rosters.length})
              </button>
              {groups.map((g) => (
                <button
                  key={g.label}
                  type="button"
                  onClick={() => setSelectedGroup(g.label)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    selectedGroup === g.label
                      ? activeChipClass
                      : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
                  }`}
                >
                  {g.label} ({g.rosters.length})
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Grouped Roster List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {filteredGroups.length === 0 ? (
            <div className="py-10 text-center text-xs text-theme-text-muted">
              No matching army lists found.
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div key={group.label} className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <h4 className="text-[11px] font-mono uppercase tracking-wider font-bold text-theme-text-muted">
                    {group.label}
                  </h4>
                  <span className="text-[10px] font-mono text-theme-text-muted">
                    {group.rosters.length}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {group.rosters.map((r) => {
                    const isSelected = r.id === selectedRosterId;
                    const detName = r.detachments?.[0]?.name;
                    const disp = r.forceDisposition || r.forceDispositions?.[0];
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          onSelectRoster(r.id);
                          onClose();
                        }}
                        className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 ${
                          isSelected
                            ? selectedRowClass
                            : 'bg-theme-bg/75 border-theme-border-subtle hover:border-theme-border hover:bg-theme-card'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs sm:text-sm font-bold text-theme-text truncate">
                            {r.name}
                          </div>
                          {(detName || disp) && (
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-theme-text-muted">
                              {detName && <span className="truncate">{detName}</span>}
                              {detName && disp && <span>•</span>}
                              {disp && <span className="text-theme-text-secondary">{disp}</span>}
                            </div>
                          )}
                        </div>
                        {isSelected && <Check className={`w-4 h-4 shrink-0 ${checkColor}`} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
