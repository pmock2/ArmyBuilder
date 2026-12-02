import React, { useState, useMemo, useEffect } from 'react';
import { ChevronDown, Search, Check, X } from 'lucide-react';
import { useBackNavigation } from '../../utils/backNavigation';

export interface PlayNowSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
}

interface PlayNowSelectProps {
  value: string;
  options: PlayNowSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  title?: string;
  searchable?: boolean;
  accent?: 'sky' | 'rose' | 'amber' | 'purple';
  compact?: boolean;
  disabled?: boolean;
  className?: string;
}

export const PlayNowSelect: React.FC<PlayNowSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  title = 'Select Option',
  searchable,
  accent = 'sky',
  compact = false,
  disabled = false,
  className = ''
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useBackNavigation(open, () => setOpen(false));

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const showSearch = searchable ?? options.length >= 7;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q)) ||
        (o.badge && o.badge.toLowerCase().includes(q))
    );
  }, [options, query]);

  const hoverBorder =
    accent === 'rose'
      ? 'hover:border-rose-400/70'
      : accent === 'amber'
      ? 'hover:border-amber-400/70'
      : accent === 'purple'
      ? 'hover:border-purple-400/70'
      : 'hover:border-sky-400/70';

  const selectedRowClass =
    accent === 'rose'
      ? 'bg-rose-950/45 border-rose-400/70'
      : accent === 'amber'
      ? 'bg-amber-950/45 border-amber-400/70'
      : accent === 'purple'
      ? 'bg-purple-950/45 border-purple-400/70'
      : 'bg-sky-950/45 border-sky-400/70';

  const checkColor =
    accent === 'rose'
      ? 'text-rose-300'
      : accent === 'amber'
      ? 'text-amber-300'
      : accent === 'purple'
      ? 'text-purple-300'
      : 'text-sky-300';

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`w-full rounded-xl bg-theme-bg border border-theme-border ${hoverBorder} text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
        } ${className}`}
      >
        <span className={`truncate ${selected ? 'text-theme-text font-medium' : 'text-theme-text-muted'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown className="w-4 h-4 text-theme-text-muted shrink-0" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-theme-surface border border-theme-border rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[82vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card shrink-0">
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text truncate">
                {title}
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {showSearch && (
              <div className="p-3 border-b border-theme-border-subtle bg-theme-surface shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-theme-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search..."
                    className="w-full pl-9 pr-8 py-2 rounded-xl bg-theme-bg border border-theme-border text-xs sm:text-sm text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-accent"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-theme-text-muted hover:text-theme-text"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {filtered.length === 0 ? (
                <div className="py-8 text-center text-xs text-theme-text-muted">
                  No matching options.
                </div>
              ) : (
                filtered.map((opt) => {
                  const isSelected = opt.value === value && value !== '';
                  return (
                    <button
                      key={opt.value || '__empty__'}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 ${
                        isSelected
                          ? selectedRowClass
                          : 'bg-theme-bg/75 border-theme-border-subtle hover:border-theme-border hover:bg-theme-card'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-theme-text">
                            {opt.label}
                          </span>
                          {opt.badge && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold">
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.subtitle && (
                          <div className="text-[11px] text-theme-text-muted mt-0.5 truncate">
                            {opt.subtitle}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check className={`w-4 h-4 shrink-0 ${checkColor}`} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
