import React, { useState } from 'react';
import { Trophy, CheckCircle2, RotateCcw, ArrowLeft, Camera, Shield, Swords, Award, Pencil, Share2, Clock } from 'lucide-react';
import { MissionDeckData, SavedGame } from '../../types/playNow';
import { computeGameTotals, formatDurationLabel, sanitizeGameDuration } from '../../utils/playNowStorage';
import { PlayNowExportModal } from './PlayNowShareModal';
import { useBackNavigation } from '../../utils/backNavigation';

interface PlayNowResultsProps {
  game: SavedGame;
  deck: MissionDeckData;
  onStartNewGame: () => void;
  onExitToArmies: () => void;
  onBackToGames?: () => void;
  onEditGame?: () => void;
}

export const PlayNowResults: React.FC<PlayNowResultsProps> = ({
  game,
  deck,
  onStartNewGame,
  onExitToArmies,
  onBackToGames,
  onEditGame
}) => {
  const [exportOpen, setExportOpen] = useState(false);
  useBackNavigation(exportOpen, () => setExportOpen(false));
  const totals = computeGameTotals(game);
  const playerMission = deck.primaryMissions.find((m) => m.id === game.player.primaryMissionId);
  const opponentMission = deck.primaryMissions.find((m) => m.id === game.opponent.primaryMissionId);
  const deployment = deck.deployments.find((d) => d.id === game.deploymentId);
  const layout = deck.layouts.find((l) => l.id === game.layoutId);

  // Build cumulative VP series across rounds 0..5 (round 0 = 0, round 5 includes Battle Ready)
  const playerSeries: number[] = [0];
  const opponentSeries: number[] = [0];
  let pPrimCum = 0;
  let pSecCum = 0;
  let oPrimCum = 0;
  let oSecCum = 0;

  const roundRows = [1, 2, 3, 4, 5].map((r) => {
    const rd = game.rounds[r];
    const pP = rd?.player.primaryVpCapped || 0;
    const pS = rd?.player.secondaryVpCapped || 0;
    const oP = rd?.opponent.primaryVpCapped || 0;
    const oS = rd?.opponent.secondaryVpCapped || 0;

    pPrimCum = Math.min(45, pPrimCum + pP);
    pSecCum = Math.min(45, pSecCum + pS);
    oPrimCum = Math.min(45, oPrimCum + oP);
    oSecCum = Math.min(45, oSecCum + oS);

    const pCum = pPrimCum + pSecCum + (r === 5 && game.player.battleReady ? 10 : 0);
    const oCum = oPrimCum + oSecCum + (r === 5 && game.opponent.battleReady ? 10 : 0);
    playerSeries.push(pCum);
    opponentSeries.push(oCum);

    return { round: r, pP, pS, pRound: pP + pS, pCum, oP, oS, oRound: oP + oS, oCum };
  });

  // Count total secondaries scored
  const countSecondariesScored = (side: 'player' | 'opponent') => {
    let count = 0;
    for (let r = 1; r <= 5; r++) {
      const secs = game.rounds[r]?.[side]?.activeSecondaries || [];
      count += secs.filter((s) => s.scoredVp > 0).length;
    }
    return count;
  };

  const maxY = Math.max(100, ...playerSeries, ...opponentSeries);
  const chartW = 360;
  const chartH = 215;
  const padL = 34;
  const padR = 18;
  const padT = 24;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const xFor = (idx: number) => padL + (idx / 5) * plotW;
  const yFor = (val: number) => padT + plotH - (val / maxY) * plotH;
  const toPolyline = (series: number[]) => series.map((v, i) => `${xFor(i)},${yFor(v)}`).join(' ');

  const winnerLabel =
    totals.winner === 'draw'
      ? 'Battle Ended in a Draw!'
      : totals.winner === 'player'
      ? `${game.player.name} Wins!`
      : `${game.opponent.name} Wins!`;

  return (
    <div className="space-y-5 pb-12">
      {/* Victory Hero Banner */}
      <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-950/40 via-theme-surface to-theme-card p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300 shrink-0">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-600/50 text-emerald-300 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  Game Saved
                </span>
                <span className="text-xs text-theme-text-muted">
                  {game.endedEarlyRound ? `Ended Early (Round ${game.endedEarlyRound})` : '5 Battle Rounds Complete'}
                </span>
                {sanitizeGameDuration(game.durationSeconds) !== undefined && (
                  <span className="text-xs font-mono text-amber-300 inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDurationLabel(sanitizeGameDuration(game.durationSeconds))}
                  </span>
                )}
              </div>
              <h2 className="font-warhammer text-xl sm:text-2xl font-extrabold text-theme-text mt-1">
                {winnerLabel}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onBackToGames && (
              <button
                type="button"
                onClick={onBackToGames}
                className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Games</span>
              </button>
            )}
            {onEditGame && (
              <button
                type="button"
                onClick={onEditGame}
                className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              title="Share / export game"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={onStartNewGame}
              className="btn-theme-primary px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New Game</span>
            </button>
            {!onBackToGames && (
              <button
                type="button"
                onClick={onExitToArmies}
                className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Armies</span>
              </button>
            )}
          </div>
        </div>

        {/* Head-to-Head Final Score Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
          {[
            {
              side: 'player' as const,
              cfg: game.player,
              mission: playerMission,
              prim: totals.playerPrimary,
              sec: totals.playerSecondary,
              br: totals.playerBattleReady,
              total: totals.playerTotal,
              accent: 'sky',
              isWinner: totals.winner === 'player'
            },
            {
              side: 'opponent' as const,
              cfg: game.opponent,
              mission: opponentMission,
              prim: totals.opponentPrimary,
              sec: totals.opponentSecondary,
              br: totals.opponentBattleReady,
              total: totals.opponentTotal,
              accent: 'rose',
              isWinner: totals.winner === 'opponent'
            }
          ].map((p) => (
            <div
              key={p.side}
              className={`rounded-xl border p-4 bg-theme-bg/80 ${
                p.isWinner
                  ? 'border-amber-400/70 ring-1 ring-amber-400/30'
                  : 'border-theme-border-subtle'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-warhammer text-base font-bold text-theme-text truncate">
                      {p.cfg.name}
                    </span>
                    {p.isWinner && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold">
                        VICTOR
                      </span>
                    )}
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-theme-surface border border-theme-border text-theme-text-muted">
                      {game.defender === p.side ? 'Defender' : 'Attacker'} • {game.goesFirst === p.side ? '1st' : '2nd'}
                    </span>
                  </div>
                  <p className="text-xs text-theme-text-secondary truncate mt-0.5">
                    {p.cfg.rosterName} ({p.cfg.factionName})
                  </p>
                  <p className="text-[11px] text-theme-text-muted truncate">
                    Primary: {p.mission?.name || p.cfg.primaryMissionId}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-3xl font-extrabold font-mono text-theme-text leading-none">
                    {p.total}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-theme-text-muted mt-0.5">
                    Total VP
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-theme-border-subtle text-center">
                <div className="rounded-lg bg-theme-surface/70 py-1.5">
                  <div className="text-xs font-bold font-mono text-theme-text">{p.prim} / 45</div>
                  <div className="text-[10px] text-theme-text-muted">Primary</div>
                </div>
                <div className="rounded-lg bg-theme-surface/70 py-1.5">
                  <div className="text-xs font-bold font-mono text-theme-text">{p.sec} / 45</div>
                  <div className="text-[10px] text-theme-text-muted">Secondary</div>
                </div>
                <div className="rounded-lg bg-theme-surface/70 py-1.5">
                  <div className="text-xs font-bold font-mono text-theme-text">+{p.br}</div>
                  <div className="text-[10px] text-theme-text-muted">Battle Ready</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Points Over Time Chart */}
      <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
              Points Over Time (Cumulative VP)
            </h3>
            <p className="text-xs text-theme-text-muted">
              Cumulative Primary + Secondary VP across Rounds 1–5 (Battle Ready included in Round 5 total)
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1.5 text-sky-300 font-semibold">
              <span className="w-3 h-1 rounded bg-sky-400 inline-block" />
              {game.player.name}
            </span>
            <span className="flex items-center gap-1.5 text-rose-300 font-semibold">
              <span className="w-3 h-1 rounded bg-rose-400 inline-block" />
              {game.opponent.name}
            </span>
          </div>
        </div>

        <div className="w-full">
          <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-auto max-h-[290px]">
            {[0, 25, 50, 75, 100].map((tick) => {
              const y = yFor(tick);
              return (
                <g key={tick}>
                  <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="rgba(148,163,184,0.18)" strokeDasharray="3 3" />
                  <text x={padL - 7} y={y + 4} textAnchor="end" fontSize="11.5" fill="#94a3b8" fontFamily="monospace">
                    {tick}
                  </text>
                </g>
              );
            })}

            {[0, 1, 2, 3, 4, 5].map((r) => (
              <text key={r} x={xFor(r)} y={chartH - 7} textAnchor="middle" fontSize="11.5" fill="#94a3b8" fontFamily="monospace">
                {r === 0 ? 'Start' : `R${r}`}
              </text>
            ))}

            <polyline fill="none" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={toPolyline(playerSeries)} />
            <polyline fill="none" stroke="#fb7185" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={toPolyline(opponentSeries)} />

            {playerSeries.map((v, i) => {
              const isAbove = v >= opponentSeries[i];
              const labelY = isAbove ? yFor(v) - 9 : Math.min(padT + plotH - 2, yFor(v) + 17);
              return (
                <g key={`p-${i}`}>
                  <circle cx={xFor(i)} cy={yFor(v)} r="4.5" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.5" />
                  {i > 0 && (
                    <text x={xFor(i)} y={labelY} textAnchor="middle" fontSize="12" fill="#7dd3fc" fontWeight="bold" fontFamily="monospace">
                      {v}
                    </text>
                  )}
                </g>
              );
            })}

            {opponentSeries.map((v, i) => {
              const isAbove = v > playerSeries[i];
              const labelY = isAbove ? yFor(v) - 9 : Math.min(padT + plotH - 2, yFor(v) + 17);
              return (
                <g key={`o-${i}`}>
                  <circle cx={xFor(i)} cy={yFor(v)} r="4.5" fill="#fb7185" stroke="#0f172a" strokeWidth="1.5" />
                  {i > 0 && (
                    <text x={xFor(i)} y={labelY} textAnchor="middle" fontSize="12" fill="#fda4af" fontWeight="bold" fontFamily="monospace">
                      {v}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Round-by-Round Table */}
      <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-3">
        <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
          Round-by-Round Breakdown
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-theme-border text-theme-text-muted uppercase text-[10px]">
                <th className="py-2 pr-3">Round</th>
                <th className="py-2 px-2 text-sky-300">{game.player.name} Prim</th>
                <th className="py-2 px-2 text-sky-300">{game.player.name} Sec</th>
                <th className="py-2 px-2 text-sky-200 font-bold">Total</th>
                <th className="py-2 px-2 text-rose-300">{game.opponent.name} Prim</th>
                <th className="py-2 px-2 text-rose-300">{game.opponent.name} Sec</th>
                <th className="py-2 pl-2 text-rose-200 font-bold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme-border-subtle font-mono">
              {roundRows.map((row) => (
                <tr key={row.round}>
                  <td className="py-2 pr-3 font-sans font-semibold text-theme-text">Round {row.round}</td>
                  <td className="py-2 px-2 text-theme-text-secondary">{row.pP}</td>
                  <td className="py-2 px-2 text-theme-text-secondary">{row.pS}</td>
                  <td className="py-2 px-2 text-sky-300 font-bold">+{row.pRound} ({row.pCum})</td>
                  <td className="py-2 px-2 text-theme-text-secondary">{row.oP}</td>
                  <td className="py-2 px-2 text-theme-text-secondary">{row.oS}</td>
                  <td className="py-2 pl-2 text-rose-300 font-bold">+{row.oRound} ({row.oCum})</td>
                </tr>
              ))}
              <tr className="bg-theme-card/60 font-bold">
                <td className="py-2 pr-3 font-sans text-theme-text">Battle Ready</td>
                <td className="py-2 px-2" colSpan={2} />
                <td className="py-2 px-2 text-sky-300">+{totals.playerBattleReady}</td>
                <td className="py-2 px-2" colSpan={2} />
                <td className="py-2 pl-2 text-rose-300">+{totals.opponentBattleReady}</td>
              </tr>
              <tr className="bg-theme-card border-t-2 border-theme-border font-extrabold">
                <td className="py-2.5 pr-3 font-sans text-theme-text">Total</td>
                <td className="py-2.5 px-2 text-sky-300">{totals.playerPrimary}</td>
                <td className="py-2.5 px-2 text-sky-300">{totals.playerSecondary}</td>
                <td className="py-2.5 px-2 text-sky-200">{totals.playerTotal}</td>
                <td className="py-2.5 px-2 text-rose-300">{totals.opponentPrimary}</td>
                <td className="py-2.5 px-2 text-rose-300">{totals.opponentSecondary}</td>
                <td className="py-2.5 pl-2 text-rose-200">{totals.opponentTotal}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Match Stats & Metadata */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-theme-border-subtle bg-theme-surface p-4 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-theme-text">
            <Shield className="w-4 h-4 text-amber-400" />
            <span>Battlefield Setup</span>
          </div>
          <p className="text-xs text-theme-text-secondary">
            <span className="text-theme-text-muted">Deployment:</span> {deployment?.name || game.deploymentId}
          </p>
          <p className="text-xs text-theme-text-secondary">
            <span className="text-theme-text-muted">Terrain Layout:</span> {layout ? `Layout ${layout.letter} (#${layout.number})` : game.layoutId}
          </p>
          <p className="text-xs text-theme-text-secondary">
            <span className="text-theme-text-muted">Score Margin:</span> {Math.abs(totals.playerTotal - totals.opponentTotal)} VP
          </p>
        </div>

        <div className="rounded-xl border border-theme-border-subtle bg-theme-surface p-4 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-theme-text">
            <Award className="w-4 h-4 text-sky-400" />
            <span>Secondaries Scored</span>
          </div>
          <p className="text-xs text-theme-text-secondary">
            {game.player.name}: <strong className="text-theme-text">{countSecondariesScored('player')}</strong> cards ({game.player.secondaryMode})
          </p>
          <p className="text-xs text-theme-text-secondary">
            {game.opponent.name}: <strong className="text-theme-text">{countSecondariesScored('opponent')}</strong> cards ({game.opponent.secondaryMode})
          </p>
        </div>

        <div className="rounded-xl border border-theme-border-subtle bg-theme-surface p-4 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-theme-text">
            <Swords className="w-4 h-4 text-rose-400" />
            <span>Command Points</span>
          </div>
          <p className="text-xs text-theme-text-secondary">
            {game.player.name}: {game.player.trackCp ? `${game.player.currentCp} CP remaining` : 'Not tracked'}
          </p>
          <p className="text-xs text-theme-text-secondary">
            {game.opponent.name}: {game.opponent.trackCp ? `${game.opponent.currentCp} CP remaining` : 'Not tracked'}
          </p>
        </div>
      </div>

      {/* Round Photos Gallery (if captured) */}
      {game.photos && game.photos.length > 0 && (
        <div className="rounded-2xl border border-theme-border bg-theme-surface p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-amber-400" />
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
              Battlefield Photos ({game.photos.length})
            </h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {game.photos.map((photo, idx) => (
              <div key={`${photo.round}-${idx}`} className="rounded-xl overflow-hidden border border-theme-border bg-theme-bg">
                <img src={photo.dataUrl} alt={`Round ${photo.round}`} className="w-full h-28 object-cover" />
                <div className="px-2 py-1 text-[10px] font-mono text-theme-text-muted">
                  Round {photo.round}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <PlayNowExportModal game={exportOpen ? game : null} onClose={() => setExportOpen(false)} />
    </div>
  );
};
