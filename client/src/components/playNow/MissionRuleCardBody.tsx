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
const CALLOUT_KEYS = [
  'WHEN:',
  'WHEN DRAWN:',
  'WHEN DRAWN/START OF YOUR TURN:',
  'START OF YOUR TURN:',
  'START OF THE BATTLE:',
  'DESIGNER’S NOTE:',
  "DESIGNER'S NOTE:"
];

function formatTitleCaseKey(raw: string): string {
  const lower = raw.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function highlightInlineVp(line: string): React.ReactNode {
  const parts = line.split(/(\+?\d+\s*VP(?:\s+(?:FIXED|TACTICAL|CUMULATIVE))*(?:\s*\(UP TO \d+VP\))?)/gi);
  return parts.map((part, i) => {
    if (/^\+?\d+\s*VP/i.test(part)) {
      return (
        <span key={i} className="font-semibold text-theme-text">
          {part}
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
          <p key={`fluff-${i}`} className="text-xs italic text-theme-text-muted leading-relaxed">
            {line}
          </p>
        );
        continue;
      }

      if (TIMING_HEADERS.has(upper)) {
        blocks.push(
          <h4
            key={`hdr-${i}`}
            className="pt-2.5 first:pt-0 pb-1 border-b border-theme-border-subtle text-[11px] font-semibold uppercase tracking-wider text-theme-text-muted"
          >
            {line}
          </h4>
        );
        continue;
      }

      const calloutKey = CALLOUT_KEYS.find((k) => upper.startsWith(k));
      if (calloutKey) {
        const rest = line.slice(calloutKey.length).trim();
        const isNote = calloutKey.includes('NOTE');
        blocks.push(
          <p
            key={`call-${i}`}
            className={`text-xs sm:text-sm leading-relaxed ${
              isNote ? 'text-theme-text-muted italic pt-1' : 'text-theme-text-secondary'
            }`}
          >
            <span className="font-medium text-theme-text mr-1.5">
              {formatTitleCaseKey(line.slice(0, calloutKey.length))}
            </span>
            <span>{highlightInlineVp(rest)}</span>
          </p>
        );
        continue;
      }

      if (upper.startsWith('OR ')) {
        blocks.push(
          <div key={`or-${i}`} className="pl-3 border-l border-theme-border text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
            <span className="text-[11px] font-medium text-theme-text-muted mr-1.5">Or</span>
            {highlightInlineVp(line.slice(3))}
          </div>
        );
        continue;
      }

      if (line.startsWith('+ ')) {
        blocks.push(
          <div key={`plus-${i}`} className="pl-3 border-l border-theme-border text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
            <span className="text-xs font-medium text-theme-text-muted mr-1.5">+</span>
            {highlightInlineVp(line.slice(2))}
          </div>
        );
        continue;
      }

      if (line.startsWith('• ')) {
        blocks.push(
          <div key={`bul-${i}`} className="flex items-start gap-2 pl-2 text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
            <span className="text-theme-text-muted">•</span>
            <span>{highlightInlineVp(line.slice(2))}</span>
          </div>
        );
        continue;
      }

      blocks.push(
        <p key={`p-${i}`} className="text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
          {highlightInlineVp(line)}
        </p>
      );
    }
    return blocks;
  };

  return (
    <div className="space-y-2">
      {renderLines(mainLines)}

      {actionTitle && actionLines.length > 0 && (
        <div className="mt-3 rounded-xl border border-theme-border bg-theme-card/50 p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-theme-border-subtle">
            <span className="text-xs sm:text-sm font-semibold text-theme-text">
              {actionTitle}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-theme-text-muted">
              Objective Action
            </span>
          </div>
          <div className="space-y-1">
            {actionLines.map((line, i) => {
              const upper = line.toUpperCase();
              const key = ACTION_KEYS.find((k) => upper.startsWith(k));
              if (key) {
                return (
                  <p key={i} className="text-xs text-theme-text-secondary leading-relaxed">
                    <span className="font-medium text-theme-text mr-1.5">
                      {formatTitleCaseKey(line.slice(0, key.length))}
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
