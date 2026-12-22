import React, { useState, useEffect, useRef } from 'react';
import {
  Crosshair,
  ArrowLeftRight,
  Sparkles,
  Shield,
  Swords,
  Zap,
  TrendingUp,
  Award,
  Key,
  RefreshCw,
  ChevronDown,
  AlertCircle,
  Layers
} from 'lucide-react';
import { ArmyRoster } from '../types/roster';
import { validateClientRoster } from '../utils/validator';
import { PlayNowRosterPickerModal } from './playNow/PlayNowRosterPickerModal';
import {
  SimSettings,
  SimulationReport,
  runMatchupSimulation
} from '../utils/battleSimulator';
import {
  AiMatchupAnalysis,
  fetchFactionDetailCached,
  generateAiMatchupAnalysis
} from '../services/aiBattleSimulator';
import { hasApiKey } from '../services/geminiService';

interface MatchupSimulatorViewProps {
  rosters: ArmyRoster[];
  onExitToArmies?: () => void;
  onOpenAiSettings?: () => void;
}

export const MatchupSimulatorView: React.FC<MatchupSimulatorViewProps> = ({
  rosters,
  onExitToArmies,
  onOpenAiSettings
}) => {
  const [rosterAId, setRosterAId] = useState<string>(() => rosters[0]?.id || '');
  const [rosterBId, setRosterBId] = useState<string>(() => (rosters[1] || rosters[0])?.id || '');
  const [pickerTarget, setPickerTarget] = useState<'A' | 'B' | null>(null);

  const [settings, setSettings] = useState<SimSettings>({
    coverMode: 'standard',
    deploymentMode: 'both',
    smartTactics: true,
    trials: 1200
  });

  const [report, setReport] = useState<SimulationReport | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [turnOrderTab, setTurnOrderTab] = useState<'all' | 'A_FIRST' | 'B_FIRST'>('all');
  const [deploymentTab, setDeploymentTab] = useState<'all' | 'short_edge' | 'long_edge'>('all');

  const [aiAnalysis, setAiAnalysis] = useState<AiMatchupAnalysis | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiRefinedRulesApplied, setAiRefinedRulesApplied] = useState(false);
  const [apiKeyPresent, setApiKeyPresent] = useState<boolean>(() => hasApiKey());

  const runCounterRef = useRef(0);

  useEffect(() => {
    const syncKey = () => setApiKeyPresent(hasApiKey());
    window.addEventListener('wh40k-ai-key-updated', syncKey);
    window.addEventListener('storage', syncKey);
    return () => {
      window.removeEventListener('wh40k-ai-key-updated', syncKey);
      window.removeEventListener('storage', syncKey);
    };
  }, []);

  useEffect(() => {
    if (rosters.length > 0) {
      if (!rosters.some((r) => r.id === rosterAId)) {
        setRosterAId(rosters[0].id);
      }
      if (!rosters.some((r) => r.id === rosterBId)) {
        setRosterBId((rosters[1] || rosters[0]).id);
      }
    }
  }, [rosters, rosterAId, rosterBId]);

  const rosterA = rosters.find((r) => r.id === rosterAId) || null;
  const rosterB = rosters.find((r) => r.id === rosterBId) || null;

  const handleSwapSides = () => {
    const prevA = rosterAId;
    setRosterAId(rosterBId);
    setRosterBId(prevA);
    setReport(null);
    setAiAnalysis(null);
    setAiError(null);
    setAiRefinedRulesApplied(false);
  };

  const executeSimulation = async (withAi = true, nextSettings?: SimSettings) => {
    if (!rosterA || !rosterB) return;
    const activeSettings = nextSettings || settings;
    const runId = ++runCounterRef.current;

    setIsSimulating(true);
    setAiError(null);
    setAiRefinedRulesApplied(false);
    if (withAi) setAiAnalysis(null);

    try {
      const [factionA, factionB] = await Promise.all([
        fetchFactionDetailCached(rosterA.factionId),
        fetchFactionDetailCached(rosterB.factionId)
      ]);
      if (runId !== runCounterRef.current) return;

      // Yield 1 frame so button loading state paints cleanly
      await new Promise((res) => setTimeout(res, 15));

      const baseReport = runMatchupSimulation(
        rosterA,
        rosterB,
        activeSettings,
        factionA,
        factionB
      );
      if (runId !== runCounterRef.current) return;

      setReport(baseReport);
      setIsSimulating(false);

      if (withAi && hasApiKey()) {
        setIsAiLoading(true);
        try {
          const { analysis, hasNewAdjustments } = await generateAiMatchupAnalysis(
            rosterA,
            rosterB,
            baseReport,
            factionA,
            factionB,
            activeSettings
          );
          if (runId !== runCounterRef.current) return;

          setAiAnalysis(analysis);

          if (hasNewAdjustments) {
            const refinedReport = runMatchupSimulation(
              rosterA,
              rosterB,
              activeSettings,
              factionA,
              factionB,
              analysis.ruleAdjustments?.armyA || null,
              analysis.ruleAdjustments?.armyB || null
            );
            if (runId === runCounterRef.current) {
              setReport(refinedReport);
              setAiRefinedRulesApplied(true);
            }
          }
        } catch (err: any) {
          if (runId === runCounterRef.current) {
            setAiError(err?.message || 'Could not generate AI tactical analysis.');
          }
        } finally {
          if (runId === runCounterRef.current) {
            setIsAiLoading(false);
          }
        }
      }
    } catch (err: any) {
      if (runId === runCounterRef.current) {
        setIsSimulating(false);
        setAiError(err?.message || 'Simulation failed.');
      }
    }
  };

  if (rosters.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-14 text-center max-w-md mx-auto">
        <div className="w-14 h-14 rounded-2xl bg-theme-surface border border-theme-border-subtle flex items-center justify-center mb-4">
          <Crosshair className="w-7 h-7 text-theme-accent-soft" />
        </div>
        <h2 className="font-warhammer text-lg sm:text-xl font-bold text-theme-text mb-2">
          No Saved Armies to Simulate
        </h2>
        <p className="text-xs sm:text-sm text-theme-text-secondary mb-5 leading-relaxed">
          Create or import at least one 11th Edition army list first, then come back here to run Monte Carlo + AI matchup simulations.
        </p>
        {onExitToArmies && (
          <button
            type="button"
            onClick={onExitToArmies}
            className="btn-theme-primary px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2"
          >
            <Layers className="w-4 h-4" />
            <span>Go to Army Lists</span>
          </button>
        )}
      </div>
    );
  }

  const valA = rosterA ? validateClientRoster(rosterA) : null;
  const valB = rosterB ? validateClientRoster(rosterB) : null;
  const activeDeploymentScenario =
    report && deploymentTab !== 'all'
      ? report.deploymentBreakdown.find((d) => d.key === deploymentTab) || null
      : null;

  const activeWinStats = report
    ? (() => {
        if (activeDeploymentScenario) {
          if (turnOrderTab === 'A_FIRST') {
            return {
              winA: activeDeploymentScenario.aFirstWinA,
              winB: activeDeploymentScenario.aFirstWinB,
              draw: activeDeploymentScenario.aFirstDraw,
              swing: activeDeploymentScenario.firstTurnSwing,
              trajectory: activeDeploymentScenario.trajectoryAFirst,
              edgeLabel: `${activeDeploymentScenario.label} • ${activeDeploymentScenario.subLabel}`
            };
          }
          if (turnOrderTab === 'B_FIRST') {
            return {
              winA: activeDeploymentScenario.bFirstWinA,
              winB: activeDeploymentScenario.bFirstWinB,
              draw: activeDeploymentScenario.bFirstDraw,
              swing: activeDeploymentScenario.firstTurnSwing,
              trajectory: activeDeploymentScenario.trajectoryBFirst,
              edgeLabel: `${activeDeploymentScenario.label} • ${activeDeploymentScenario.subLabel}`
            };
          }
          return {
            winA: activeDeploymentScenario.winA,
            winB: activeDeploymentScenario.winB,
            draw: activeDeploymentScenario.draw,
            swing: activeDeploymentScenario.firstTurnSwing,
            trajectory: activeDeploymentScenario.trajectoryCombined,
            edgeLabel: `${activeDeploymentScenario.label} • ${activeDeploymentScenario.subLabel}`
          };
        }

        if (turnOrderTab === 'A_FIRST') {
          return {
            winA: report.aFirstWinA,
            winB: report.aFirstWinB,
            draw: report.aFirstDraw,
            swing: report.firstTurnSwing,
            trajectory: report.trajectoryAFirst,
            edgeLabel: 'Combined • 28" Short Edge & 18" Long Edge'
          };
        }
        if (turnOrderTab === 'B_FIRST') {
          return {
            winA: report.bFirstWinA,
            winB: report.bFirstWinB,
            draw: report.bFirstDraw,
            swing: report.firstTurnSwing,
            trajectory: report.trajectoryBFirst,
            edgeLabel: 'Combined • 28" Short Edge & 18" Long Edge'
          };
        }
        return {
          winA: report.overallWinA,
          winB: report.overallWinB,
          draw: report.overallDraw,
          swing: report.firstTurnSwing,
          trajectory: report.trajectoryCombined,
          edgeLabel: 'Combined • 28" Short Edge & 18" Long Edge'
        };
      })()
    : null;

  const activeTrajectory = activeWinStats ? activeWinStats.trajectory : [];

  return (
    <div className="space-y-4 sm:space-y-5 pb-10">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-theme-accent/15 border border-theme-accent/35 flex items-center justify-center">
            <Crosshair className="w-5 h-5 text-theme-accent-soft" />
          </div>
          <div>
            <h2 className="font-warhammer text-base sm:text-xl font-extrabold tracking-wider text-theme-text">
              11E BATTLE SIMULATOR
            </h2>
            <p className="text-[11px] sm:text-xs text-theme-text-secondary">
              Monte Carlo 4-Round Combat Engine + Gemini Tactical Strategist
            </p>
          </div>
        </div>

        {report && (
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-theme-surface border border-theme-border-subtle text-theme-text-secondary">
            {settings.trials || 1200} Battles Simulated in {report.computeTimeMs}ms
          </span>
        )}
      </div>

      {/* Matchup Selection & Settings Panel */}
      <div className="card-theme p-3.5 sm:p-5 rounded-2xl space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-2.5 sm:gap-3 items-stretch">
          {/* Army A Selector Card */}
          <button
            type="button"
            onClick={() => setPickerTarget('A')}
            className="text-left rounded-xl p-3 sm:p-3.5 bg-sky-950/25 hover:bg-sky-950/40 border border-sky-500/40 hover:border-sky-400/70 transition-all flex items-center justify-between gap-3 group"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-300 mb-1">
                <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Army A</span>
              </div>
              {rosterA ? (
                <>
                  <div className="font-warhammer text-sm sm:text-base font-bold text-theme-text truncate">
                    {rosterA.name}
                  </div>
                  <div className="text-xs text-theme-text-secondary truncate mt-0.5">
                    {rosterA.subFactionName && rosterA.subFactionName !== rosterA.factionName
                      ? `${rosterA.factionName} • ${rosterA.subFactionName}`
                      : rosterA.factionName}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] font-mono">
                    <span className="text-sky-300 font-semibold">
                      {valA?.totalPoints ?? 0} pts
                    </span>
                    <span className="text-theme-text-muted">•</span>
                    <span className="text-theme-text-secondary">
                      {rosterA.units.length} units
                    </span>
                    {rosterA.detachments[0] && (
                      <>
                        <span className="text-theme-text-muted">•</span>
                        <span className="text-theme-text-secondary truncate max-w-[180px]">
                          {rosterA.detachments.map((d) => d.name).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-sm text-theme-text-muted">Select Army A...</div>
              )}
            </div>
            <ChevronDown className="w-4 h-4 text-sky-300/70 group-hover:text-sky-200 shrink-0" />
          </button>

          {/* Swap / VS Center */}
          <div className="flex lg:flex-col items-center justify-center gap-2 py-0.5">
            <span className="font-warhammer text-xs font-extrabold tracking-widest text-theme-text-muted">
              VS
            </span>
            <button
              type="button"
              onClick={handleSwapSides}
              title="Swap Army A and Army B"
              aria-label="Swap Army A and Army B"
              className="btn-theme-secondary p-2 rounded-xl text-xs"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          </div>

          {/* Army B Selector Card */}
          <button
            type="button"
            onClick={() => setPickerTarget('B')}
            className="text-left rounded-xl p-3 sm:p-3.5 bg-rose-950/25 hover:bg-rose-950/40 border border-rose-500/40 hover:border-rose-400/70 transition-all flex items-center justify-between gap-3 group"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-300 mb-1">
                <Swords className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>Army B</span>
              </div>
              {rosterB ? (
                <>
                  <div className="font-warhammer text-sm sm:text-base font-bold text-theme-text truncate">
                    {rosterB.name}
                  </div>
                  <div className="text-xs text-theme-text-secondary truncate mt-0.5">
                    {rosterB.subFactionName && rosterB.subFactionName !== rosterB.factionName
                      ? `${rosterB.factionName} • ${rosterB.subFactionName}`
                      : rosterB.factionName}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] font-mono">
                    <span className="text-rose-300 font-semibold">
                      {valB?.totalPoints ?? 0} pts
                    </span>
                    <span className="text-theme-text-muted">•</span>
                    <span className="text-theme-text-secondary">
                      {rosterB.units.length} units
                    </span>
                    {rosterB.detachments[0] && (
                      <>
                        <span className="text-theme-text-muted">•</span>
                        <span className="text-theme-text-secondary truncate max-w-[180px]">
                          {rosterB.detachments.map((d) => d.name).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-sm text-theme-text-muted">Select Army B...</div>
              )}
            </div>
            <ChevronDown className="w-4 h-4 text-rose-300/70 group-hover:text-rose-200 shrink-0" />
          </button>
        </div>

        {/* Parameters & Run Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-theme-border-subtle">
          <div className="flex flex-wrap items-center gap-2">
            {/* Terrain Cover Toggle */}
            <div className="inline-flex rounded-xl bg-theme-bg/70 p-1 border border-theme-border-subtle text-xs">
              <button
                type="button"
                onClick={() => {
                  const next: SimSettings = { ...settings, coverMode: 'standard' };
                  setSettings(next);
                  if (report) executeSimulation(false, next);
                }}
                title="Models 11e Hidden (12&quot; Gone to Ground / 15&quot; detection), Out-of-LoS Round 1 deployment &amp; midfield staging behind Obscuring ruins, and Benefit of Cover (-1 BS)"
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                  settings.coverMode === 'standard'
                    ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                    : 'text-theme-text-secondary hover:text-theme-text'
                }`}
              >
                11e Terrain &amp; Hidden
              </button>
              <button
                type="button"
                onClick={() => {
                  const next: SimSettings = { ...settings, coverMode: 'open' };
                  setSettings(next);
                  if (report) executeSimulation(false, next);
                }}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                  settings.coverMode === 'open'
                    ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                    : 'text-theme-text-secondary hover:text-theme-text'
                }`}
              >
                Open Board
              </button>
            </div>

            {/* Smart Transports & Reserves */}
            <button
              type="button"
              onClick={() => {
                const next: SimSettings = { ...settings, smartTactics: !settings.smartTactics };
                setSettings(next);
                if (report) executeSimulation(false, next);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                settings.smartTactics
                  ? 'bg-emerald-950/40 border-emerald-500/45 text-emerald-300'
                  : 'bg-theme-bg/70 border-theme-border-subtle text-theme-text-secondary'
              }`}
              title="Automatically embark short-range squads in Transports, deploy Deep Strike units in Reserves (8&quot; arrival R2/R3) for both sides, and stage behind Round 1 ruins"
            >
              Deep Strike &amp; Tactics: {settings.smartTactics ? 'Smart' : 'Off'}
            </button>
          </div>

          <button
            type="button"
            disabled={!rosterA || !rosterB || isSimulating}
            onClick={() => executeSimulation(true)}
            className="min-h-[42px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold tracking-wide bg-gradient-to-r from-theme-accent to-theme-accent-hover text-white shadow-md shadow-black/40 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50"
          >
            {isSimulating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Simulating...</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" />
                <span>{report ? 'Re-Run Simulation + AI' : 'Run Battle Simulation'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Results Dashboard */}
      {report && activeWinStats && (
        <div className="space-y-4 sm:space-y-5">
          {/* 1. Overall Win Probability & Scenario Toggles */}
          <div className="card-theme p-3.5 sm:p-5 rounded-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-theme-accent-soft shrink-0" />
                <span>Projected Win Probability (4-Round Matchup)</span>
              </h3>
              {aiRefinedRulesApplied && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/35 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>AI-Refined Faction Rules Applied</span>
                </span>
              )}
            </div>

            {/* Scenario Toggles: Who Goes First & Deployment Edge */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
              {/* Who Goes First Toggle */}
              <div className="flex flex-col gap-1 min-w-0 w-full lg:w-auto">
                <span className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">
                  First Turn
                </span>
                <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto rounded-xl bg-theme-bg/80 p-1 border border-theme-border-subtle text-[11px] sm:text-xs gap-0.5 sm:gap-0">
                  <button
                    type="button"
                    onClick={() => setTurnOrderTab('all')}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center min-w-0 ${
                      turnOrderTab === 'all'
                        ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    50/50
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurnOrderTab('A_FIRST')}
                    title={`${report.armyAName} Goes First`}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center gap-1 min-w-0 sm:max-w-[175px] ${
                      turnOrderTab === 'A_FIRST'
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    <span className="truncate">{report.armyAName}</span>
                    <span className="shrink-0">1st</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurnOrderTab('B_FIRST')}
                    title={`${report.armyBName} Goes First`}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center gap-1 min-w-0 sm:max-w-[175px] ${
                      turnOrderTab === 'B_FIRST'
                        ? 'bg-rose-500/25 text-rose-200 border border-rose-400/50'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    <span className="truncate">{report.armyBName}</span>
                    <span className="shrink-0">1st</span>
                  </button>
                </div>
              </div>

              {/* Short Edge vs Long Edge Toggle */}
              <div className="flex flex-col gap-1 min-w-0 w-full lg:w-auto">
                <span className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">
                  Deployment
                </span>
                <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto rounded-xl bg-theme-bg/80 p-1 border border-theme-border-subtle text-[11px] sm:text-xs gap-0.5 sm:gap-0">
                  <button
                    type="button"
                    onClick={() => setDeploymentTab('all')}
                    className={`px-1.5 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center whitespace-nowrap min-w-0 ${
                      deploymentTab === 'all'
                        ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    Both Edges
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeploymentTab('short_edge')}
                    title="Short Edge Deployment (60&quot; Long Board, 28&quot; Gap) — favors long-range shooting"
                    className={`px-1.5 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center whitespace-nowrap min-w-0 ${
                      deploymentTab === 'short_edge'
                        ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    <span className="sm:hidden">Short (28&quot;)</span>
                    <span className="hidden sm:inline">Short Edge (28&quot;)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeploymentTab('long_edge')}
                    title="Long Edge Deployment (44&quot; Short Board, 18&quot; Gap) — favors charging, melee &amp; melta"
                    className={`px-1.5 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center whitespace-nowrap min-w-0 ${
                      deploymentTab === 'long_edge'
                        ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    <span className="sm:hidden">Long (18&quot;)</span>
                    <span className="hidden sm:inline">Long Edge (18&quot;)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Tug of War Win Bar */}
            <div>
              <div className="grid grid-cols-2 sm:flex sm:items-baseline sm:justify-between gap-2 mb-2 sm:mb-1.5">
                <div className="min-w-0 sm:flex-1 flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
                  <span className="text-xs sm:text-sm font-bold text-sky-300 truncate">
                    {report.armyAName}
                  </span>
                  <span className="font-mono text-lg font-extrabold text-sky-300 leading-tight shrink-0">
                    {activeWinStats.winA}%
                  </span>
                </div>

                {activeWinStats.draw > 0.5 && (
                  <span className="hidden sm:inline-block text-[11px] font-mono text-theme-text-muted shrink-0 px-1">
                    Close/Draw {activeWinStats.draw}%
                  </span>
                )}

                <div className="min-w-0 sm:flex-1 flex flex-col sm:flex-row-reverse sm:items-baseline sm:gap-1.5 text-right">
                  <span className="text-xs sm:text-sm font-bold text-rose-300 truncate">
                    {report.armyBName}
                  </span>
                  <span className="font-mono text-lg font-extrabold text-rose-300 leading-tight shrink-0">
                    {activeWinStats.winB}%
                  </span>
                </div>
              </div>

              <div className="h-4 w-full rounded-full overflow-hidden bg-theme-bg border border-theme-border-subtle flex">
                <div
                  className="bg-gradient-to-r from-sky-600 to-sky-400 h-full transition-all duration-500"
                  style={{ width: `${activeWinStats.winA}%` }}
                />
                {activeWinStats.draw > 0 && (
                  <div
                    className="bg-slate-600/60 h-full transition-all duration-500"
                    style={{ width: `${activeWinStats.draw}%` }}
                  />
                )}
                <div
                  className="bg-gradient-to-l from-rose-600 to-rose-400 h-full transition-all duration-500"
                  style={{ width: `${activeWinStats.winB}%` }}
                />
              </div>

              {activeWinStats.draw > 0.5 && (
                <div className="sm:hidden mt-1.5 text-center text-[11px] font-mono text-theme-text-muted">
                  Close / Draw: {activeWinStats.draw}%
                </div>
              )}
            </div>

            {/* Contextual Scenario Summary Strip */}
            <div className="rounded-xl p-3 bg-theme-bg/60 border border-theme-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 min-w-0">
                <span className="text-[11px] text-theme-text-secondary">
                  {activeWinStats.edgeLabel}
                </span>
                {activeWinStats.winA > activeWinStats.winB + 2 ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border bg-sky-500/15 border-sky-500/35 text-sky-200 truncate max-w-full sm:max-w-[200px]">
                    Favors {report.armyAName}
                  </span>
                ) : activeWinStats.winB > activeWinStats.winA + 2 ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border bg-rose-500/15 border-rose-500/35 text-rose-200 truncate max-w-full sm:max-w-[200px]">
                    Favors {report.armyBName}
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border bg-theme-surface border-theme-border-subtle text-theme-text-secondary shrink-0">
                    Even Matchup
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-theme-border-subtle/60 sm:border-t-0 sm:pt-0 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-1 text-[11px] text-theme-text-secondary shrink-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:gap-1">
                  <span className="text-[10px] sm:text-[11px] text-theme-text-muted sm:text-theme-text-secondary uppercase sm:normal-case tracking-wider sm:tracking-normal">
                    End R4 Alive<span className="hidden sm:inline">:</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-mono text-sky-300 font-semibold">
                      {activeTrajectory[3]?.aPtsLeft ?? 0} pts
                    </span>{' '}
                    <span className="text-theme-text-muted">vs</span>{' '}
                    <span className="font-mono text-rose-300 font-semibold">
                      {activeTrajectory[3]?.bPtsLeft ?? 0} pts
                    </span>
                  </span>
                </div>
                <div
                  className="flex flex-col sm:flex-row sm:items-center sm:gap-1 text-right sm:text-left"
                  title={
                    activeWinStats.swing >= 25
                      ? 'High roll-off sensitivity — hiding & Strategic Reserves are critical going 2nd.'
                      : activeWinStats.swing >= 12
                      ? 'Moderate roll-off advantage — staging Turn 1 matters.'
                      : 'Resilient matchup — low sensitivity to the Turn 1 roll-off.'
                  }
                >
                  <span className="text-[10px] sm:text-[11px] text-theme-text-muted sm:text-theme-text-secondary uppercase sm:normal-case tracking-wider sm:tracking-normal">
                    Roll-Off Swing<span className="hidden sm:inline">:</span>
                  </span>
                  <span className="font-mono font-bold text-amber-300 whitespace-nowrap">
                    ±{activeWinStats.swing}%
                  </span>
                </div>
              </div>
            </div>

            {/* Active Modeled Rules Pills */}
            {(report.armyADetectedRules.length > 0 || report.armyBDetectedRules.length > 0) && (
              <div className="pt-2 border-t border-theme-border-subtle flex flex-wrap gap-1.5 text-[10px]">
                {report.armyADetectedRules.map((rl) => (
                  <span
                    key={`a-${rl}`}
                    className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/30 text-sky-200 font-medium"
                  >
                    A • {rl}
                  </span>
                ))}
                {report.armyBDetectedRules.map((rl) => (
                  <span
                    key={`b-${rl}`}
                    className="px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-200 font-medium"
                  >
                    B • {rl}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 2. Gemini AI Tactical Breakdown & Playbook */}
          <div className="card-theme p-4 sm:p-5 rounded-2xl space-y-3.5 border border-theme-accent/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>AI Tactical Matchup Analysis &amp; Playbook</span>
              </h3>

              {!apiKeyPresent && onOpenAiSettings && (
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="btn-theme-secondary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                >
                  <Key className="w-3.5 h-3.5 text-sky-400" />
                  <span>Configure Gemini API Key</span>
                </button>
              )}

              {apiKeyPresent && !isAiLoading && !aiAnalysis && (
                <button
                  type="button"
                  onClick={() => executeSimulation(true)}
                  className="btn-theme-secondary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Generate AI Playbook</span>
                </button>
              )}
            </div>

            {!apiKeyPresent ? (
              <p className="text-xs text-theme-text-secondary">
                Add your Gemini API key in AI Settings to unlock custom 11th Edition S/T breakpoint insights, Stratagem recommendations, and Going-1st vs Going-2nd playbooks on top of the Monte Carlo simulation.
              </p>
            ) : isAiLoading ? (
              <div className="flex items-center gap-2.5 py-4 text-xs sm:text-sm text-theme-text-secondary">
                <RefreshCw className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                <span>Analyzing 11th Edition datasheets, detachment stratagems, and S/T breakpoints...</span>
              </div>
            ) : aiError ? (
              <div className="flex items-start gap-2 rounded-xl p-3 bg-rose-950/30 border border-rose-500/40 text-xs text-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            ) : aiAnalysis ? (
              <div className="space-y-4">
                <div className="rounded-xl p-3 bg-theme-bg/70 border border-theme-border-subtle text-xs sm:text-sm text-theme-text leading-relaxed font-medium">
                  {aiAnalysis.headlineVerdict}
                </div>

                {aiAnalysis.keyBreakpointsAndRules?.length > 0 && (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1.5">
                      Key 11e Rules &amp; Stat Breakpoints
                    </div>
                    <ul className="space-y-1.5 text-xs text-theme-text-secondary">
                      {aiAnalysis.keyBreakpointsAndRules.map((pt, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-amber-400 font-bold mt-0.5">•</span>
                          <span className="leading-relaxed">{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Army A Playbook */}
                  <div className="rounded-xl p-3.5 bg-sky-950/20 border border-sky-500/30 space-y-2 text-xs">
                    <div className="font-warhammer text-xs sm:text-sm font-bold text-sky-300 truncate">
                      {report.armyAName} Playbook
                    </div>
                    <div>
                      <span className="font-bold text-sky-200">Going First: </span>
                      <span className="text-theme-text-secondary">{aiAnalysis.armyAPlaybook?.goingFirst}</span>
                    </div>
                    <div>
                      <span className="font-bold text-sky-200">Going Second: </span>
                      <span className="text-theme-text-secondary">{aiAnalysis.armyAPlaybook?.goingSecond}</span>
                    </div>
                    <div>
                      <span className="font-bold text-sky-200">Priority Targets: </span>
                      <span className="text-theme-text-secondary">{aiAnalysis.armyAPlaybook?.priorityTargets}</span>
                    </div>
                    {aiAnalysis.armyAPlaybook?.bestStratagems?.length > 0 && (
                      <div>
                        <span className="font-bold text-sky-200 block mb-1">Key Stratagems:</span>
                        <ul className="space-y-1 text-theme-text-secondary">
                          {aiAnalysis.armyAPlaybook.bestStratagems.map((st, idx) => (
                            <li key={idx} className="pl-2 border-l-2 border-sky-500/40">
                              {st}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Army B Playbook */}
                  <div className="rounded-xl p-3.5 bg-rose-950/20 border border-rose-500/30 space-y-2 text-xs">
                    <div className="font-warhammer text-xs sm:text-sm font-bold text-rose-300 truncate">
                      {report.armyBName} Playbook
                    </div>
                    <div>
                      <span className="font-bold text-rose-200">Going First: </span>
                      <span className="text-theme-text-secondary">{aiAnalysis.armyBPlaybook?.goingFirst}</span>
                    </div>
                    <div>
                      <span className="font-bold text-rose-200">Going Second: </span>
                      <span className="text-theme-text-secondary">{aiAnalysis.armyBPlaybook?.goingSecond}</span>
                    </div>
                    <div>
                      <span className="font-bold text-rose-200">Priority Targets: </span>
                      <span className="text-theme-text-secondary">{aiAnalysis.armyBPlaybook?.priorityTargets}</span>
                    </div>
                    {aiAnalysis.armyBPlaybook?.bestStratagems?.length > 0 && (
                      <div>
                        <span className="font-bold text-rose-200 block mb-1">Key Stratagems:</span>
                        <ul className="space-y-1 text-theme-text-secondary">
                          {aiAnalysis.armyBPlaybook.bestStratagems.map((st, idx) => (
                            <li key={idx} className="pl-2 border-l-2 border-rose-500/40">
                              {st}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* 3. Turn-by-Turn Battle Attrition (Round 1 -> Round 4) */}
          <div className="card-theme p-3.5 sm:p-5 rounded-2xl space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                  Turn-by-Turn Battle Attrition (Rounds 1–4)
                </h3>
                <p className="text-[11px] text-theme-text-secondary">
                  {(() => {
                    const gapDesc =
                      activeDeploymentScenario
                        ? `${activeDeploymentScenario.gap}" (${activeDeploymentScenario.label})`
                        : report.deploymentMode === 'both'
                        ? 'both 28" Short Edge & 18" Long Edge deployments'
                        : report.deploymentMode === 'long_edge'
                        ? '18" Long Edge (Short Board)'
                        : '28" Short Edge (Long Board)';
                    return settings.coverMode === 'standard'
                      ? `Assumes Vehicles/Monsters deploy out of LoS, eligible Infantry/Beasts/Swarms deploy Hidden (12" Gone to Ground / 15" detect), and Benefit of Cover (-1 BS) across ${gapDesc}`
                      : `Open board line-of-sight across ${gapDesc} — Turn 1 shooting, Turn 2+ Melta & Melee collisions`;
                  })()}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
                {report.deploymentBreakdown.length > 1 && (
                  <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto rounded-xl bg-theme-bg/80 p-1 border border-theme-border-subtle text-[11px] sm:text-xs gap-0.5 sm:gap-0">
                    <button
                      type="button"
                      onClick={() => setDeploymentTab('all')}
                      className={`px-1.5 sm:px-2 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center whitespace-nowrap min-w-0 ${
                        deploymentTab === 'all'
                          ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                          : 'text-theme-text-secondary hover:text-theme-text'
                      }`}
                    >
                      Both Edges
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeploymentTab('short_edge')}
                      className={`px-1.5 sm:px-2 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center whitespace-nowrap min-w-0 ${
                        deploymentTab === 'short_edge'
                          ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                          : 'text-theme-text-secondary hover:text-theme-text'
                      }`}
                    >
                      <span className="sm:hidden">Short (28&quot;)</span>
                      <span className="hidden sm:inline">Short Edge (28&quot;)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeploymentTab('long_edge')}
                      className={`px-1.5 sm:px-2 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center whitespace-nowrap min-w-0 ${
                        deploymentTab === 'long_edge'
                          ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                          : 'text-theme-text-secondary hover:text-theme-text'
                      }`}
                    >
                      <span className="sm:hidden">Long (18&quot;)</span>
                      <span className="hidden sm:inline">Long Edge (18&quot;)</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto rounded-xl bg-theme-bg/80 p-1 border border-theme-border-subtle text-[11px] sm:text-xs gap-0.5 sm:gap-0">
                  <button
                    type="button"
                    onClick={() => setTurnOrderTab('all')}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center min-w-0 ${
                      turnOrderTab === 'all'
                        ? 'bg-theme-accent/25 text-theme-accent-soft border border-theme-accent/40'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    50/50
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurnOrderTab('A_FIRST')}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center gap-1 min-w-0 sm:max-w-[170px] ${
                      turnOrderTab === 'A_FIRST'
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    <span className="truncate">{report.armyAName}</span>
                    <span className="shrink-0">1st</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurnOrderTab('B_FIRST')}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg font-semibold transition-colors flex items-center justify-center gap-1 min-w-0 sm:max-w-[170px] ${
                      turnOrderTab === 'B_FIRST'
                        ? 'bg-rose-500/25 text-rose-200 border border-rose-400/50'
                        : 'text-theme-text-secondary hover:text-theme-text'
                    }`}
                  >
                    <span className="truncate">{report.armyBName}</span>
                    <span className="shrink-0">1st</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {activeTrajectory.map((pt) => (
                <div
                  key={pt.round}
                  className="rounded-xl p-3 bg-theme-bg/60 border border-theme-border-subtle space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-warhammer text-xs font-extrabold tracking-wider text-theme-text">
                      ROUND {pt.round}
                    </span>
                    <span className="text-[10px] font-mono text-theme-text-muted">
                      End of R{pt.round}
                    </span>
                  </div>

                  {/* Army A Round Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-sky-300 font-semibold truncate max-w-[55%]">
                        {report.armyAName}
                      </span>
                      <span className="font-mono text-sky-200">
                        {pt.aPtsLeft} pts ({pt.aWoundsPct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-theme-surface overflow-hidden">
                      <div
                        className="h-full bg-sky-400 rounded-full"
                        style={{ width: `${Math.min(100, Math.max(0, pt.aWoundsPct))}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-theme-text-secondary">
                      Dealt: <span className="text-sky-300">{pt.aShootW.toFixed(1)}W</span> shoot +{' '}
                      <span className="text-sky-300">{pt.aMeleeW.toFixed(1)}W</span> melee
                    </div>
                  </div>

                  {/* Army B Round Bar */}
                  <div className="space-y-1 pt-1 border-t border-theme-border-subtle/60">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-rose-300 font-semibold truncate max-w-[55%]">
                        {report.armyBName}
                      </span>
                      <span className="font-mono text-rose-200">
                        {pt.bPtsLeft} pts ({pt.bWoundsPct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-theme-surface overflow-hidden">
                      <div
                        className="h-full bg-rose-400 rounded-full"
                        style={{ width: `${Math.min(100, Math.max(0, pt.bWoundsPct))}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-theme-text-secondary">
                      Dealt: <span className="text-rose-300">{pt.bShootW.toFixed(1)}W</span> shoot +{' '}
                      <span className="text-rose-300">{pt.bMeleeW.toFixed(1)}W</span> melee
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 4. Range-Bracket Alpha Strike Comparison */}
          <div className="card-theme p-4 sm:p-5 rounded-2xl space-y-3.5">
            <div>
              <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
                Single-Turn Output by Engagement Range (Full-Strength Alpha)
              </h3>
              <p className="text-[11px] text-theme-text-secondary">
                Expected wounds &amp; points destroyed if the entire army unloads at each distance (respecting no-spillover weapon allocation)
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.rangeBrackets.map((br) => {
                const maxPts = Math.max(1, br.armyAPtsKilled, br.armyBPtsKilled);
                return (
                  <div
                    key={br.key}
                    className="rounded-xl p-3.5 bg-theme-bg/60 border border-theme-border-subtle space-y-2.5"
                  >
                    <div>
                      <div className="font-warhammer text-xs sm:text-sm font-bold text-theme-text">
                        {br.label}
                      </div>
                      <div className="text-[11px] text-theme-text-muted">{br.subLabel}</div>
                    </div>

                    {/* Army A -> B */}
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-sky-300 font-semibold truncate max-w-[48%]">
                          {report.armyAName}
                        </span>
                        <span className="font-mono text-sky-200">
                          <span className="font-bold">{br.armyAWounds} W</span>{' '}
                          <span className="text-[10px] text-theme-text-muted">
                            (IQR {br.armyAIqr[0]}–{br.armyAIqr[1]}W • ~{br.armyAPtsKilled} pts)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-theme-surface overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-sky-600 to-sky-400 rounded-full"
                          style={{ width: `${Math.min(100, (br.armyAPtsKilled / maxPts) * 100)}%` }}
                        />
                      </div>
                    </div>

                    {/* Army B -> A */}
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-rose-300 font-semibold truncate max-w-[48%]">
                          {report.armyBName}
                        </span>
                        <span className="font-mono text-rose-200">
                          <span className="font-bold">{br.armyBWounds} W</span>{' '}
                          <span className="text-[10px] text-theme-text-muted">
                            (IQR {br.armyBIqr[0]}–{br.armyBIqr[1]}W • ~{br.armyBPtsKilled} pts)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-theme-surface overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-rose-600 to-rose-400 rounded-full"
                          style={{ width: `${Math.min(100, (br.armyBPtsKilled / maxPts) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5. Unit-by-Unit MVP Efficiency Leaderboards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Army A MVPs */}
            <div className="card-theme p-4 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-warhammer text-xs sm:text-sm font-bold text-sky-300 flex items-center gap-1.5 truncate">
                  <Award className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>{report.armyAName} — Unit Performance</span>
                </h3>
                <span className="text-[10px] font-mono text-theme-text-muted">
                  Avg per 4-Rd Game
                </span>
              </div>

              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {report.mvpA.map((u, idx) => (
                  <div
                    key={u.id}
                    className="rounded-xl px-3 py-2 bg-theme-bg/60 border border-theme-border-subtle flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono font-bold text-sky-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="text-xs font-bold text-theme-text truncate">
                          {u.name}
                        </span>
                        <span className="text-[10px] font-mono text-theme-text-muted shrink-0">
                          ({u.pts} pts)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono text-theme-text-secondary">
                        <span>Shoot {u.avgShootWounds}W</span>
                        <span>•</span>
                        <span>Melee {u.avgMeleeWounds}W</span>
                        <span>•</span>
                        <span>Survives {u.survivalPct}%</span>
                        {u.badges.map((b) => (
                          <span
                            key={b}
                            className="px-1.5 py-0.2 rounded bg-sky-500/10 border border-sky-500/25 text-sky-200 font-sans"
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs sm:text-sm font-bold text-sky-300">
                        ~{u.avgPtsDestroyed} pts
                      </div>
                      <div
                        className={`text-[10px] font-mono font-semibold ${
                          u.roi >= 1 ? 'text-emerald-400' : 'text-theme-text-muted'
                        }`}
                      >
                        {u.roi.toFixed(2)}× ROI
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Army B MVPs */}
            <div className="card-theme p-4 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-warhammer text-xs sm:text-sm font-bold text-rose-300 flex items-center gap-1.5 truncate">
                  <Award className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{report.armyBName} — Unit Performance</span>
                </h3>
                <span className="text-[10px] font-mono text-theme-text-muted">
                  Avg per 4-Rd Game
                </span>
              </div>

              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {report.mvpB.map((u, idx) => (
                  <div
                    key={u.id}
                    className="rounded-xl px-3 py-2 bg-theme-bg/60 border border-theme-border-subtle flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono font-bold text-rose-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="text-xs font-bold text-theme-text truncate">
                          {u.name}
                        </span>
                        <span className="text-[10px] font-mono text-theme-text-muted shrink-0">
                          ({u.pts} pts)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono text-theme-text-secondary">
                        <span>Shoot {u.avgShootWounds}W</span>
                        <span>•</span>
                        <span>Melee {u.avgMeleeWounds}W</span>
                        <span>•</span>
                        <span>Survives {u.survivalPct}%</span>
                        {u.badges.map((b) => (
                          <span
                            key={b}
                            className="px-1.5 py-0.2 rounded bg-rose-500/10 border border-rose-500/25 text-rose-200 font-sans"
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs sm:text-sm font-bold text-rose-300">
                        ~{u.avgPtsDestroyed} pts
                      </div>
                      <div
                        className={`text-[10px] font-mono font-semibold ${
                          u.roi >= 1 ? 'text-emerald-400' : 'text-theme-text-muted'
                        }`}
                      >
                        {u.roi.toFixed(2)}× ROI
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Saved Roster Picker Modal */}
      <PlayNowRosterPickerModal
        isOpen={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        rosters={rosters}
        selectedRosterId={pickerTarget === 'A' ? rosterAId : rosterBId}
        accent={pickerTarget === 'A' ? 'sky' : 'rose'}
        title={pickerTarget === 'A' ? 'Select Army A' : 'Select Army B'}
        onSelectRoster={(id) => {
          if (pickerTarget === 'A') setRosterAId(id);
          else if (pickerTarget === 'B') setRosterBId(id);
          setPickerTarget(null);
          setReport(null);
          setAiAnalysis(null);
          setAiError(null);
          setAiRefinedRulesApplied(false);
        }}
      />
    </div>
  );
};
