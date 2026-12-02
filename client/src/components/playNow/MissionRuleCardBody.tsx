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

const TRAILING_VP_RE =
  /\s+((?:\+?\d+\s*VP(?:\s+(?:FIXED|TACTICAL|CUMULATIVE))*(?:\s*\(UP TO \d+\s*VP\))?\s*)+)$/i;

function formatTitleCaseKey(raw: string): string {
  const lower = raw.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function cleanPunctuation(line: string): string {
  return line.replace(/\s+([.,)])/g, '$1').replace(/\(\s+/g, '(').trim();
}

function splitLeadingVp(line: string): { vp: string | null; body: string } {
  const match = line.match(TRAILING_VP_RE);
  if (!match) return { vp: null, body: cleanPunctuation(line) };
  const vp = match[1].replace(/\s+/g, ' ').trim();
  const body = cleanPunctuation(line.slice(0, match.index));
  return { vp, body };
}

function renderScoringLine(rawLine: string, key: string): React.ReactNode {
  const { vp, body } = splitLeadingVp(rawLine);
  if (vp) {
    return (
      <div key={key} className="flex items-baseline gap-2 text-xs sm:text-sm leading-relaxed">
        <span className="font-mono font-semibold text-theme-text shrink-0">{vp}</span>
        <span className="text-theme-text-secondary">{body}</span>
      </div>
    );
  }
  return (
    <p key={key} className="text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
      {body}
    </p>
  );
}

function isRedundantDeckHeader(line: string): boolean {
  return /^(Secondary Mission|Primary Mission|Secondary Missions:\s*(Attacker|Defender)|Missions:\s*(Attacker|Defender))/i.test(
    line
  );
}

export const MissionRuleCardBody: React.FC<MissionRuleCardBodyProps> = ({ text, fluff }) => {
  const trimmedFluff = fluff?.trim() || '';

  const rawLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !isRedundantDeckHeader(l) && (!trimmedFluff || l !== trimmedFluff));

  const actionHeaderIdx = rawLines.findIndex((l) => l.toUpperCase() === 'OBJECTIVE ACTION');
  const mainLines = actionHeaderIdx > 0 ? rawLines.slice(0, actionHeaderIdx - 1) : rawLines;
  const actionTitle = actionHeaderIdx > 0 ? rawLines[actionHeaderIdx - 1] : null;
  const actionLines = actionHeaderIdx > 0 ? rawLines.slice(actionHeaderIdx + 1) : [];

  const renderLines = (lines: string[]) => {
    const blocks: React.ReactNode[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const upper = line.toUpperCase();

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
        const rest = cleanPunctuation(line.slice(calloutKey.length).trim());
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
            <span>{rest}</span>
          </p>
        );
        continue;
      }

      if (upper.startsWith('OR ')) {
        blocks.push(
          <React.Fragment key={`or-${i}`}>
            <div className="flex items-center gap-3 py-0.5">
              <div className="h-px flex-1 bg-theme-border-subtle" />
              <span className="text-[10px] font-mono uppercase tracking-widest text-theme-text-muted">
                OR
              </span>
              <div className="h-px flex-1 bg-theme-border-subtle" />
            </div>
            {renderScoringLine(line.slice(3), `or-body-${i}`)}
          </React.Fragment>
        );
        continue;
      }

      if (line.startsWith('+ ')) {
        blocks.push(renderScoringLine(line.slice(2), `plus-${i}`));
        continue;
      }

      if (line.startsWith('• ')) {
        blocks.push(
          <div key={`bul-${i}`} className="flex items-start gap-2 pl-2 text-xs sm:text-sm text-theme-text-secondary leading-relaxed">
            <span className="text-theme-text-muted">•</span>
            <span>{cleanPunctuation(line.slice(2))}</span>
          </div>
        );
        continue;
      }

      blocks.push(renderScoringLine(line, `p-${i}`));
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
                    <span>{cleanPunctuation(line.slice(key.length).trim())}</span>
                  </p>
                );
              }
              return (
                <p key={i} className="text-xs text-theme-text-secondary leading-relaxed">
                  {cleanPunctuation(line)}
                </p>
              );
            })}
          </div>
        </div>
      )}

      {trimmedFluff && (
        <p className="pt-2.5 mt-2 border-t border-theme-border-subtle text-xs italic text-theme-text-muted leading-relaxed">
          {cleanPunctuation(trimmedFluff)}
        </p>
      )}
    </div>
  );
};
