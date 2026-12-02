import React from 'react';

interface MissionRuleCardBodyProps {
  text: string;
  fluff?: string;
}

const TIMING_HEADERS = new Set([
  'ANY BATTLE ROUND',
  'FIRST BATTLE ROUND',
  'FIRST AND SECOND BATTLE ROUND',
  'SECOND BATTLE ROUND ONWARDS',
  'SECOND TO FOURTH BATTLE ROUND',
  'SECOND AND THIRD BATTLE ROUND',
  'FOURTH BATTLE ROUND ONWARDS',
  'FIFTH BATTLE ROUND',
  'END OF THE BATTLE'
]);

const ACTION_KEYS = ['STARTS:', 'UNITS:', 'USE LIMIT:', 'COMPLETES:', 'EFFECT:', 'RESTRICTIONS:'];
const CALLOUT_KEYS = ['WHEN:', 'WHEN DRAWN:', 'WHEN DRAWN/START OF YOUR TURN:', 'START OF YOUR TURN:', 'START OF THE BATTLE:', 'DESIGNER’S NOTE:', "DESIGNER'S NOTE:"];

function highlightInlineVp(line: string): React.ReactNode {
  const parts = line.split(/(\+?\d+\s*VP(?:\s+(?:FIXED|TACTICAL|CUMULATIVE))*(?:\s*\(UP TO \d+VP\))?)/gi);
  return parts.map((part, i) => {
    if (/^\+?\d+\s*VP/i.test(part)) {
      return (
        <span
          key={i}
          className="inline-block mx-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 font-mono text-[11px] font-bold align-baseline"
        >
          {part.trim()}
        </span>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const MissionRuleCardBody: React.FC<MissionRuleCardBodyProps> = ({ text, fluff }) => {
  const rawLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^Secondary Missions:\s*Attacker/i.test(l) && l !== 'Primary Mission' && l !== 'Secondary Mission');

  // Split out Objective Action block if present
  const actionHeaderIdx = rawLines.findIndex((l) => l.toUpperCase() === 'OBJECTIVE ACTION');
  const mainLines = actionHeaderIdx > 0 ? rawLines.slice(0, actionHeaderIdx - 1) : rawLines;
  const actionTitle = actionHeaderIdx > 0 ? rawLines[actionHeaderIdx - 1] : null;
  const actionLines = actionHeaderIdx > 0 ? rawLines.slice(actionHeaderIdx + 1) : [];

  const renderLines = (lines: string[]) => {
    const blocks: React.ReactNode[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const upper = line.toUpperCase();

      if (fluff && line === fluff.trim()) {
        blocks.push(
          <p key={`fluff-${i}`} className="text-xs italic text-theme-text-muted border-l-2 border-theme-border pl-3 py-0.5">
            {line}
          </p>
        );
        continue;
      }

      if (TIMING_HEADERS.has(upper)) {
        blocks.push(
          <div
            key={`hdr-${i}`}
            className="pt-2 first:pt-0"
          >
            <div className="px-2.5 py-1 rounded-lg bg-sky-950/60 border border-sky-600/40 text-[11px] font-mono font-bold tracking-wider text-sky-200 uppercase">
              {line}
            </div>
          </div>
        );
        continue;
      }

      const calloutKey = CALLOUT_KEYS.find((k) => upper.startsWith(k));
      if (calloutKey) {
        const rest = line.slice(calloutKey.length).trim();
        const isNote = calloutKey.includes('NOTE');
        blocks.push(
          <div
            key={`call-${i}`}
            className={`text-xs leading-relaxed rounded-lg px-2.5 py-1.5 ${
              isNote
                ? 'bg-theme-card border border-theme-border-subtle text-theme-text-muted italic'
                : 'bg-theme-card/60 text-theme-text'
            }`}
          >
            <span className="font-bold text-amber-300 uppercase tracking-wide text-[11px] mr-1.5">
              {line.slice(0, calloutKey.length)}
            </span>
            <span>{highlightInlineVp(rest)}</span>
          </div>
        );
        continue;
      }

      if (upper.startsWith('OR ')) {
        blocks.push(
          <div key={`or-${i}`} className="pl-2 border-l-2 border-amber-500/50 text-xs sm:text-sm text-theme-text leading-relaxed">
            <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[10px] font-bold">
              OR
            </span>
            {highlightInlineVp(line.slice(3))}
          </div>
        );
        continue;
      }

      if (line.startsWith('+ ')) {
        blocks.push(
          <div key={`plus-${i}`} className="pl-2 border-l-2 border-emerald-500/50 text-xs sm:text-sm text-theme-text leading-relaxed">
            <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[10px] font-bold">
              +
            </span>
            {highlightInlineVp(line.slice(2))}
          </div>
        );
        continue;
      }

      if (line.startsWith('• ')) {
        blocks.push(
          <div key={`bul-${i}`} className="flex items-start gap-2 pl-2 text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
            <span className="text-sky-400 font-bold mt-0.5">•</span>
            <span>{highlightInlineVp(line.slice(2))}</span>
          </div>
        );
        continue;
      }

      blocks.push(
        <p key={`p-${i}`} className="text-xs sm:text-sm text-theme-text leading-relaxed">
          {highlightInlineVp(line)}
        </p>
      );
    }
    return blocks;
  };

  return (
    <div className="space-y-2.5">
      {renderLines(mainLines)}

      {actionTitle && actionLines.length > 0 && (
        <div className="mt-3 rounded-xl border border-amber-500/45 bg-amber-950/25 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 pb-1.5">
            <span className="font-warhammer text-xs sm:text-sm font-bold text-amber-200 tracking-wide">
              {actionTitle}
            </span>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold">
              Objective Action
            </span>
          </div>
          <div className="space-y-1.5">
            {actionLines.map((line, i) => {
              const upper = line.toUpperCase();
              const key = ACTION_KEYS.find((k) => upper.startsWith(k));
              if (key) {
                return (
                  <p key={i} className="text-xs text-theme-text leading-relaxed">
                    <span className="font-bold text-amber-300 text-[11px] uppercase mr-1.5">
                      {line.slice(0, key.length)}
                    </span>
                    <span>{line.slice(key.length).trim()}</span>
                  </p>
                );
              }
              return (
                <p key={i} className="text-xs text-theme-text-secondary leading-relaxed">
                  {line}
                </p>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
