import React, { useMemo, useState } from 'react';
import {
  Trophy,
  TrendingUp,
  Target,
  Clock,
  Flame,
  Swords,
  Layers,
  Award
} from 'lucide-react';
import { ForceDispositionId, MissionDeckData, SavedGame } from '../../types/playNow';
import { normalizeDispositionId } from '../../data/missionDeckRules';
import {
  computeGameTotals,
  formatDurationLabel,
  sanitizeGameDuration,
  sortSavedGamesByDateDesc
} from '../../utils/playNowStorage';

function resolveGamePlayerDisposition(
  game: SavedGame,
  deck: MissionDeckData
): ForceDispositionId | null {
  const stored = normalizeDispositionId(game.player?.disposition);
  const matchedPlayerPrim = game.player?.primaryMissionId
    ? deck.primaryMissions.find((m) => m.id === game.player.primaryMissionId)
    : undefined;
  const matchedOppPrim = game.opponent?.primaryMissionId
    ? deck.primaryMissions.find((m) => m.id === game.opponent.primaryMissionId)
    : undefined;
  const inferredFromMission =
    matchedPlayerPrim?.playerDisposition || matchedOppPrim?.opponentDisposition || null;
  const fromRoster =
    normalizeDispositionId(game.player?.rosterSnapshot?.forceDisposition) ||
    normalizeDispositionId(game.player?.rosterSnapshot?.forceDispositions?.[0]);

  // Earlier score-sheet imports hardcoded 'TakeAndHold' regardless of the matched Primary Mission
  if (game.id?.startsWith('ttb_') && stored === 'TakeAndHold' && inferredFromMission) {
    return inferredFromMission;
  }

  return stored || fromRoster || inferredFromMission;
}

interface PlayNowAnalyticsProps {
  deck: MissionDeckData;
  savedGames: SavedGame[];
}

export const PlayNowAnalytics: React.FC<PlayNowAnalyticsProps> = ({ deck, savedGames }) => {
  const [selectedFaction, setSelectedFaction] = useState<string>('ALL');

  const playedFactions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of savedGames) {
      const f = g.player.factionName || 'Unknown';
      counts.set(f, (counts.get(f) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [savedGames]);

  const filteredGames = useMemo(() => {
    const base =
      selectedFaction === 'ALL'
        ? savedGames
        : savedGames.filter((g) => (g.player.factionName || 'Unknown') === selectedFaction);
    return sortSavedGamesByDateDesc(base);
  }, [savedGames, selectedFaction]);

  const stats = useMemo(() => {
    const n = filteredGames.length;
    if (n === 0) return null;

    let wins = 0;
    let losses = 0;
    let draws = 0;
    let pTotalSum = 0;
    let oTotalSum = 0;
    let pPrimSum = 0;
    let pSecSum = 0;
    let oPrimSum = 0;
    let oSecSum = 0;

    let firstGames = 0;
    let firstWins = 0;
    let firstVpSum = 0;
    let secondGames = 0;
    let secondWins = 0;
    let secondVpSum = 0;

    let timedGames = 0;
    let totalDurationSec = 0;

    // Per-round scoring sums (1..5)
    const roundSums = [1, 2, 3, 4, 5].map((r) => ({
      round: r,
      pPrim: 0,
      pSec: 0,
      oPrim: 0,
      oSec: 0
    }));

    // Disposition stats
    const dispMap = new Map<
      string,
      { games: number; wins: number; primSum: number; totalSum: number }
    >();

    // Opponent faction matchup stats
    const oppMap = new Map<
      string,
      { games: number; wins: number; losses: number; draws: number; diffSum: number }
    >();

    // Secondary mission performance
    const secMap = new Map<string, { id: string; name: string; drawn: number; scored: number; vpSum: number }>();

    // Primary mission performance
    const primMap = new Map<string, { id: string; name: string; games: number; wins: number; primSum: number }>();

    for (const g of filteredGames) {
      const t = g.finalScores || computeGameTotals(g);
      pTotalSum += t.playerTotal;
      oTotalSum += t.opponentTotal;
      pPrimSum += t.playerPrimary;
      pSecSum += t.playerSecondary;
      oPrimSum += t.opponentPrimary;
      oSecSum += t.opponentSecondary;

      const isWin = t.winner === 'player';
      const isLoss = t.winner === 'opponent';
      if (isWin) wins++;
      else if (isLoss) losses++;
      else draws++;

      if (g.goesFirst === 'player') {
        firstGames++;
        if (isWin) firstWins++;
        firstVpSum += t.playerTotal;
      } else {
        secondGames++;
        if (isWin) secondWins++;
        secondVpSum += t.playerTotal;
      }

      const validDuration = sanitizeGameDuration(g.durationSeconds);
      if (validDuration !== undefined) {
        timedGames++;
        totalDurationSec += validDuration;
      }

      // Disposition
      const dKey = resolveGamePlayerDisposition(g, deck);
      if (dKey) {
        const cur = dispMap.get(dKey) || { games: 0, wins: 0, primSum: 0, totalSum: 0 };
        cur.games++;
        if (isWin) cur.wins++;
        cur.primSum += t.playerPrimary;
        cur.totalSum += t.playerTotal;
        dispMap.set(dKey, cur);
      }

      // Primary mission
      const pMisId = g.player.primaryMissionId;
      if (pMisId) {
        const mis = deck.primaryMissions.find((m) => m.id === pMisId);
        const cur = primMap.get(pMisId) || {
          id: pMisId,
          name: mis?.name || pMisId,
          games: 0,
          wins: 0,
          primSum: 0
        };
        cur.games++;
        if (isWin) cur.wins++;
        cur.primSum += t.playerPrimary;
        primMap.set(pMisId, cur);
      }

      // Opponent faction
      const oFac = g.opponent.factionName || 'Unknown';
      const oCur = oppMap.get(oFac) || { games: 0, wins: 0, losses: 0, draws: 0, diffSum: 0 };
      oCur.games++;
      if (isWin) oCur.wins++;
      else if (isLoss) oCur.losses++;
      else oCur.draws++;
      oCur.diffSum += t.playerTotal - t.opponentTotal;
      oppMap.set(oFac, oCur);

      // Rounds & Secondaries
      for (let r = 1; r <= 5; r++) {
        const rd = g.rounds?.[r];
        if (!rd) continue;
        const idx = r - 1;
        roundSums[idx].pPrim += rd.player?.primaryVpCapped || 0;
        roundSums[idx].pSec += rd.player?.secondaryVpCapped || 0;
        roundSums[idx].oPrim += rd.opponent?.primaryVpCapped || 0;
        roundSums[idx].oSec += rd.opponent?.secondaryVpCapped || 0;

        for (const s of rd.player?.activeSecondaries || []) {
          if (!s.secondaryId || s.secondaryId === 'imported-secondary') continue;
          const card = deck.secondaryMissions.find((c) => c.id === s.secondaryId);
          const sCur = secMap.get(s.secondaryId) || {
            id: s.secondaryId,
            name: card?.name || s.secondaryId,
            drawn: 0,
            scored: 0,
            vpSum: 0
          };
          sCur.drawn++;
          if (s.scoredVp > 0) sCur.scored++;
          sCur.vpSum += s.scoredVp;
          secMap.set(s.secondaryId, sCur);
        }
      }
    }

    // Current win/loss streak (filteredGames is newest-first)
    let streakType: 'W' | 'L' | 'D' | null = null;
    let streakCount = 0;
    for (const g of filteredGames) {
      const w = (g.finalScores || computeGameTotals(g)).winner;
      const cur: 'W' | 'L' | 'D' = w === 'player' ? 'W' : w === 'opponent' ? 'L' : 'D';
      if (!streakType) {
        streakType = cur;
        streakCount = 1;
      } else if (cur === streakType) {
        streakCount++;
      } else {
        break;
      }
    }

    // Chronological last 12 games for VP Trend chart
    const trendGames = [...filteredGames].reverse().slice(-12).map((g, idx) => {
      const t = g.finalScores || computeGameTotals(g);
      return {
        label: `G${idx + 1}`,
        playerVp: t.playerTotal,
        oppVp: t.opponentTotal,
        winner: t.winner
      };
    });

    const roundAverages = roundSums.map((rs) => ({
      round: rs.round,
      pPrim: rs.pPrim / n,
      pSec: rs.pSec / n,
      pTotal: (rs.pPrim + rs.pSec) / n,
      oTotal: (rs.oPrim + rs.oSec) / n
    }));

    const dispositions = Array.from(dispMap.entries())
      .map(([id, d]) => {
        const def = deck.dispositions.find((x) => x.id === id);
        return {
          id,
          name: def?.name || id,
          icon: def?.icon,
          games: d.games,
          winRate: Math.round((d.wins / d.games) * 100),
          avgPrim: (d.primSum / d.games).toFixed(1),
          avgTotal: Math.round(d.totalSum / d.games)
        };
      })
      .sort((a, b) => b.games - a.games || b.winRate - a.winRate);

    const matchups = Array.from(oppMap.entries())
      .map(([faction, m]) => ({
        faction,
        ...m,
        winRate: Math.round((m.wins / m.games) * 100),
        avgDiff: Math.round(m.diffSum / m.games)
      }))
      .sort((a, b) => b.games - a.games || b.winRate - a.winRate);

    const topSecondaries = Array.from(secMap.values())
      .map((s) => ({
        ...s,
        avgVp: (s.vpSum / s.drawn).toFixed(1),
        completionPct: Math.round((s.scored / s.drawn) * 100)
      }))
      .sort((a, b) => b.vpSum - a.vpSum || b.drawn - a.drawn)
      .slice(0, 6);

    const topPrimaries = Array.from(primMap.values())
      .map((p) => ({
        ...p,
        winRate: Math.round((p.wins / p.games) * 100),
        avgPrim: (p.primSum / p.games).toFixed(1)
      }))
      .sort((a, b) => b.games - a.games || Number(b.avgPrim) - Number(a.avgPrim))
      .slice(0, 5);

    return {
      n,
      wins,
      losses,
      draws,
      winRate: Math.round((wins / n) * 100),
      avgPlayerVp: (pTotalSum / n).toFixed(1),
      avgOppVp: (oTotalSum / n).toFixed(1),
      avgDiff: ((pTotalSum - oTotalSum) / n).toFixed(1),
      avgPlayerPrim: (pPrimSum / n).toFixed(1),
      avgPlayerSec: (pSecSum / n).toFixed(1),
      avgOppPrim: (oPrimSum / n).toFixed(1),
      avgOppSec: (oSecSum / n).toFixed(1),
      firstGames,
      firstWinRate: firstGames > 0 ? Math.round((firstWins / firstGames) * 100) : null,
      firstAvgVp: firstGames > 0 ? Math.round(firstVpSum / firstGames) : null,
      secondGames,
      secondWinRate: secondGames > 0 ? Math.round((secondWins / secondGames) * 100) : null,
      secondAvgVp: secondGames > 0 ? Math.round(secondVpSum / secondGames) : null,
      avgDurationSec: timedGames > 0 ? Math.round(totalDurationSec / timedGames) : null,
      streakType,
      streakCount,
      trendGames,
      roundAverages,
      dispositions,
      matchups,
      topSecondaries,
      topPrimaries
    };
  }, [filteredGames, deck]);

  if (savedGames.length === 0 || !stats) {
    return (
      <div className="rounded-2xl border border-dashed border-theme-border bg-theme-surface/60 p-8 text-center space-y-2">
        <div className="w-11 h-11 rounded-2xl bg-theme-card border border-theme-border-subtle flex items-center justify-center mx-auto text-theme-text-muted">
          <TrendingUp className="w-5 h-5" />
        </div>
        <p className="text-sm font-bold text-theme-text">No analytics data yet</p>
        <p className="text-xs text-theme-text-muted max-w-xs mx-auto">
          Complete or import games to unlock win-rate trends, round-by-round scoring tempo, disposition stats, and matchup breakdowns.
        </p>
      </div>
    );
  }

  // SVG VP Trend Chart geometry (mobile-friendly compact coordinate space)
  const chartW = 360;
  const chartH = 195;
  const padL = 34;
  const padR = 16;
  const padT = 22;
  const padB = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxVp = Math.max(100, ...stats.trendGames.flatMap((g) => [g.playerVp, g.oppVp]));
  const xForIdx = (i: number) =>
    stats.trendGames.length <= 1
      ? padL + plotW / 2
      : padL + (i / (stats.trendGames.length - 1)) * plotW;
  const yForVp = (v: number) => padT + plotH - (v / maxVp) * plotH;

  const playerLine = stats.trendGames.map((g, i) => `${xForIdx(i)},${yForVp(g.playerVp)}`).join(' ');
  const oppLine = stats.trendGames.map((g, i) => `${xForIdx(i)},${yForVp(g.oppVp)}`).join(' ');
  const maxRoundAvg = Math.max(20, ...stats.roundAverages.flatMap((r) => [r.pTotal, r.oTotal]));

  const diffNum = Number(stats.avgDiff);

  return (
    <div className="space-y-4 pb-8">
      {/* Faction Filter Pills (when multiple factions played) */}
      {playedFactions.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedFaction('ALL')}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              selectedFaction === 'ALL'
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-theme-surface border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
            }`}
          >
            All Armies ({savedGames.length})
          </button>
          {playedFactions.map(([fac, count]) => (
            <button
              key={fac}
              type="button"
              onClick={() => setSelectedFaction(fac)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedFaction === fac
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                  : 'bg-theme-surface border-theme-border-subtle text-theme-text-secondary hover:border-theme-border'
              }`}
            >
              {fac} ({count})
            </button>
          ))}
        </div>
      )}

      {/* Hero KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-theme-text-muted">
            <span className="uppercase tracking-wider font-semibold">Win Rate</span>
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-2xl font-mono font-black text-emerald-300 leading-tight">
            {stats.winRate}%
          </div>
          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-theme-text-muted">
            <span>
              {stats.wins}W-{stats.losses}L{stats.draws > 0 ? `-${stats.draws}D` : ''}
            </span>
            {stats.streakType && stats.streakCount >= 2 && (
              <span
                className={`inline-flex items-center gap-0.5 font-bold ${
                  stats.streakType === 'W' ? 'text-amber-300' : 'text-rose-300'
                }`}
              >
                <Flame className="w-3 h-3" />
                {stats.streakCount}
                {stats.streakType}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-theme-text-muted">
            <span className="uppercase tracking-wider font-semibold">Avg VP</span>
            <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-black text-sky-300 leading-tight">
              {stats.avgPlayerVp}
            </span>
            <span
              className={`text-xs font-mono font-bold ${
                diffNum >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {diffNum >= 0 ? `+${stats.avgDiff}` : stats.avgDiff}
            </span>
          </div>
          <div className="text-[11px] font-mono text-theme-text-muted">
            Opp avg: {stats.avgOppVp} VP
          </div>
        </div>

        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-theme-text-muted">
            <span className="uppercase tracking-wider font-semibold">P / S Avg</span>
            <Target className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-xl sm:text-2xl font-mono font-black text-theme-text leading-tight">
            <span className="text-amber-300">{stats.avgPlayerPrim}</span>
            <span className="text-theme-text-muted text-sm mx-1">/</span>
            <span className="text-sky-300">{stats.avgPlayerSec}</span>
          </div>
          <div className="text-[11px] font-mono text-theme-text-muted">
            Primary / Secondary (of 45)
          </div>
        </div>

        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-theme-text-muted">
            <span className="uppercase tracking-wider font-semibold">
              {stats.avgDurationSec ? 'Avg Time' : '1st Turn'}
            </span>
            <Clock className="w-3.5 h-3.5 text-purple-400" />
          </div>
          <div className="text-2xl font-mono font-black text-theme-text leading-tight">
            {stats.avgDurationSec
              ? formatDurationLabel(stats.avgDurationSec)
              : stats.firstWinRate !== null
              ? `${stats.firstWinRate}%`
              : '—'}
          </div>
          <div className="text-[11px] font-mono text-theme-text-muted">
            {stats.avgDurationSec ? 'Per timed battle' : `Win rate going 1st (${stats.firstGames}g)`}
          </div>
        </div>
      </div>

      {/* VP Trend Line Chart */}
      <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-warhammer text-sm font-bold text-theme-text">
            VP Trend (Last {stats.trendGames.length} {stats.trendGames.length === 1 ? 'Game' : 'Games'})
          </h3>
          <div className="flex items-center gap-3 text-[11px] font-semibold">
            <span className="flex items-center gap-1 text-sky-300">
              <span className="w-2.5 h-1 rounded bg-sky-400 inline-block" /> You
            </span>
            <span className="flex items-center gap-1 text-rose-300">
              <span className="w-2.5 h-1 rounded bg-rose-400 inline-block" /> Opponent
            </span>
          </div>
        </div>

        <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-auto max-h-[250px]">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yForVp(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="rgba(148,163,184,0.16)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 7}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#94a3b8"
                  fontFamily="monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {stats.trendGames.length > 1 && (
            <>
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={playerLine}
              />
              <polyline
                fill="none"
                stroke="#fb7185"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="4 3"
                points={oppLine}
              />
            </>
          )}

          {stats.trendGames.map((g, i) => {
            const x = xForIdx(i);
            const py = yForVp(g.playerVp);
            const oy = yForVp(g.oppVp);
            const showLabels = stats.trendGames.length <= 8 || i === stats.trendGames.length - 1;
            const pAbove = g.playerVp >= g.oppVp;
            return (
              <g key={i}>
                <text
                  x={x}
                  y={chartH - 6}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="#94a3b8"
                  fontFamily="monospace"
                >
                  {g.label}
                </text>
                <circle cx={x} cy={oy} r="3.5" fill="#fb7185" stroke="#0f172a" strokeWidth="1.2" />
                <circle cx={x} cy={py} r="4.2" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.4" />
                {showLabels && (
                  <text
                    x={x}
                    y={pAbove ? py - 8 : Math.min(padT + plotH - 2, py + 15)}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#7dd3fc"
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {g.playerVp}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Round-by-Round Scoring Tempo (R1..R5) */}
      <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-warhammer text-sm font-bold text-theme-text">
            Scoring Tempo by Battle Round
          </h3>
          <span className="text-[11px] text-theme-text-muted">Avg VP per round</span>
        </div>

        <div className="grid grid-cols-5 gap-2 items-end h-36 pt-4">
          {stats.roundAverages.map((r) => {
            const pH = Math.max(4, Math.round((r.pTotal / maxRoundAvg) * 100));
            const oH = Math.max(4, Math.round((r.oTotal / maxRoundAvg) * 100));
            return (
              <div key={r.round} className="flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="w-full flex items-end justify-center gap-1 flex-1">
                  <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[24px]">
                    <span className="text-[10px] font-mono font-bold text-sky-300 mb-0.5">
                      {r.pTotal.toFixed(0)}
                    </span>
                    <div
                      style={{ height: `${pH}%` }}
                      className="w-full rounded-t-md bg-gradient-to-t from-sky-600 to-sky-400"
                      title={`Your R${r.round} avg: ${r.pTotal.toFixed(1)} VP (P:${r.pPrim.toFixed(1)} + S:${r.pSec.toFixed(1)})`}
                    />
                  </div>
                  <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[24px]">
                    <span className="text-[10px] font-mono text-rose-300/80 mb-0.5">
                      {r.oTotal.toFixed(0)}
                    </span>
                    <div
                      style={{ height: `${oH}%` }}
                      className="w-full rounded-t-md bg-rose-500/55"
                      title={`Opponent R${r.round} avg: ${r.oTotal.toFixed(1)} VP`}
                    />
                  </div>
                </div>
                <span className="text-[11px] font-mono font-bold text-theme-text-muted">
                  R{r.round}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Turn Order & Force Disposition Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Going 1st vs Going 2nd */}
        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Swords className="w-4 h-4 text-amber-400" />
            <h3 className="font-warhammer text-sm font-bold text-theme-text">
              Turn Order Impact
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-theme-card border border-theme-border-subtle p-3 space-y-1">
              <div className="text-[11px] font-semibold text-theme-text-muted">Going First</div>
              <div className="text-xl font-mono font-black text-sky-300">
                {stats.firstWinRate !== null ? `${stats.firstWinRate}%` : '—'}
              </div>
              <div className="text-[11px] font-mono text-theme-text-muted">
                {stats.firstGames}g{stats.firstAvgVp !== null ? ` • ${stats.firstAvgVp} avg` : ''}
              </div>
            </div>
            <div className="rounded-xl bg-theme-card border border-theme-border-subtle p-3 space-y-1">
              <div className="text-[11px] font-semibold text-theme-text-muted">Going Second</div>
              <div className="text-xl font-mono font-black text-emerald-300">
                {stats.secondWinRate !== null ? `${stats.secondWinRate}%` : '—'}
              </div>
              <div className="text-[11px] font-mono text-theme-text-muted">
                {stats.secondGames}g{stats.secondAvgVp !== null ? ` • ${stats.secondAvgVp} avg` : ''}
              </div>
            </div>
          </div>
        </div>

        {/* Force Dispositions */}
        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-400" />
            <h3 className="font-warhammer text-sm font-bold text-theme-text">
              Force Dispositions
            </h3>
          </div>
          <div className="space-y-2">
            {stats.dispositions.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-theme-card border border-theme-border-subtle"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {d.icon && (
                    <img
                      src={`${import.meta.env.BASE_URL}data/mission_maps/icons/${d.icon}`}
                      alt={d.name}
                      className="w-5 h-5 object-contain shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-theme-text truncate">{d.name}</div>
                    <div className="text-[10px] font-mono text-theme-text-muted">
                      {d.games}g • {d.avgPrim} avg Primary
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono font-extrabold text-emerald-300">
                    {d.winRate}% W
                  </div>
                  <div className="text-[10px] font-mono text-theme-text-muted">
                    {d.avgTotal} VP
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Matchups & Top Secondaries */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Opponent Faction Matchups */}
        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-rose-400" />
            <h3 className="font-warhammer text-sm font-bold text-theme-text">
              Opponent Matchups
            </h3>
          </div>
          <div className="space-y-1.5">
            {stats.matchups.map((m) => (
              <div
                key={m.faction}
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-theme-card border border-theme-border-subtle text-xs"
              >
                <span className="font-semibold text-theme-text truncate">{m.faction}</span>
                <div className="flex items-center gap-2 font-mono shrink-0">
                  <span className="text-theme-text-muted">
                    {m.wins}W-{m.losses}L{m.draws > 0 ? `-${m.draws}D` : ''}
                  </span>
                  <span
                    className={`font-bold min-w-[36px] text-right ${
                      m.avgDiff >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {m.avgDiff >= 0 ? `+${m.avgDiff}` : m.avgDiff}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Scoring Tactical Secondaries */}
        <div className="rounded-2xl border border-theme-border-subtle bg-theme-surface p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-sky-400" />
            <h3 className="font-warhammer text-sm font-bold text-theme-text">
              Top Tactical Secondaries
            </h3>
          </div>
          {stats.topSecondaries.length === 0 ? (
            <p className="text-xs text-theme-text-muted py-3">
              Draw &amp; score Tactical Secondaries in Play Now to track your highest-performing cards.
            </p>
          ) : (
            <div className="space-y-1.5">
              {stats.topSecondaries.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-theme-card border border-theme-border-subtle text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-theme-text truncate">{s.name}</div>
                    <div className="text-[10px] font-mono text-theme-text-muted">
                      Scored {s.scored}/{s.drawn} ({s.completionPct}%)
                    </div>
                  </div>
                  <span className="font-mono font-bold text-sky-300 shrink-0">
                    {s.avgVp} avg
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
