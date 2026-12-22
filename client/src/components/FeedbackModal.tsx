import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  MessageSquarePlus,
  ExternalLink,
  Copy,
  Check,
  Bug,
  Lightbulb,
  HelpCircle,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Send,
  ClipboardList,
  RefreshCw,
  Rocket,
  GitMerge,
  Bot,
  Wrench,
  Trash2,
  ArrowRight,
  Plus
} from 'lucide-react';
import { ArmyRoster } from '../types/roster';
import { AUTOMATION_ENDPOINT_BASE, ADMIN_SECRET_STORAGE_KEY } from '../utils/automationApi';
import {
  GITHUB_REPO,
  STAGING_PREVIEW_URL,
  TicketCategory,
  TicketLiveStatus,
  TicketStage,
  UserSubmittedTicket,
  fetchUserTicketStatuses,
  loadUserTickets,
  removeUserTicket,
  saveUserTicket
} from '../utils/userTickets';
import { isStagingBuild } from './StagingBanner';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeRoster?: ArmyRoster | null;
  initialTab?: 'new' | 'tickets';
  onTicketsCountChange?: (count: number) => void;
}

const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;

const CATEGORY_OPTIONS: {
  id: TicketCategory;
  label: string;
  description: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'bug',
    label: 'Bug / Data Issue',
    description: 'Broken UI, wrong points, missing unit/rule',
    icon: <Bug className="w-4 h-4 text-red-400" />
  },
  {
    id: 'enhancement',
    label: 'Feature Request',
    description: 'New capability or UX improvement',
    icon: <Lightbulb className="w-4 h-4 text-amber-400" />
  },
  {
    id: 'question',
    label: 'Question / Other',
    description: 'General feedback or question',
    icon: <HelpCircle className="w-4 h-4 text-sky-400" />
  }
];

const PIPELINE_STEPS: {
  key: 'picked_up' | 'in_progress' | 'work_complete' | 'staging_ready';
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}[] = [
  {
    key: 'picked_up',
    label: 'Picked Up by Agent',
    shortLabel: 'Picked Up',
    icon: <Bot className="w-3.5 h-3.5" />
  },
  {
    key: 'in_progress',
    label: 'Work in Progress',
    shortLabel: 'In Progress',
    icon: <Wrench className="w-3.5 h-3.5" />
  },
  {
    key: 'work_complete',
    label: 'Work Complete',
    shortLabel: 'Work Done',
    icon: <GitMerge className="w-3.5 h-3.5" />
  },
  {
    key: 'staging_ready',
    label: 'Staging Build Ready',
    shortLabel: 'Staging Live',
    icon: <Rocket className="w-3.5 h-3.5" />
  }
];

function getStageRank(stage: TicketStage): number {
  switch (stage) {
    case 'opened':
      return 0;
    case 'picked_up':
      return 1;
    case 'in_progress':
      return 2;
    case 'work_complete':
      return 3;
    case 'staging_ready':
      return 4;
    case 'failed':
      return 2;
  }
}

function getStagePillClasses(stage: TicketStage): string {
  switch (stage) {
    case 'staging_ready':
      return 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200';
    case 'work_complete':
      return 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200';
    case 'in_progress':
      return 'bg-amber-500/20 border-amber-400/50 text-amber-200';
    case 'picked_up':
      return 'bg-sky-500/20 border-sky-400/50 text-sky-200';
    case 'failed':
      return 'bg-red-500/20 border-red-400/50 text-red-200';
    default:
      return 'bg-slate-800 border-slate-600/60 text-slate-300';
  }
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  isOpen,
  onClose,
  activeRoster,
  initialTab = 'new',
  onTicketsCountChange
}) => {
  const [activeTab, setActiveTab] = useState<'new' | 'tickets'>(initialTab);
  const [category, setCategory] = useState<TicketCategory>('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [stepsToReproduce, setStepsToReproduce] = useState('');
  const [expectedBehavior, setExpectedBehavior] = useState('');
  const [factionOrUnit, setFactionOrUnit] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [requestAiFix, setRequestAiFix] = useState(false);
  const [adminKey, setAdminKey] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [createdIssue, setCreatedIssue] = useState<{
    number: number;
    title: string;
    url: string;
    aiFixTriggered: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // My Tickets state
  const [myTickets, setMyTickets] = useState<UserSubmittedTicket[]>(() => loadUserTickets());
  const [ticketStatuses, setTicketStatuses] = useState<Record<number, TicketLiveStatus>>({});
  const [isLoadingStatuses, setIsLoadingStatuses] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [highlightIssueNumber, setHighlightIssueNumber] = useState<number | null>(null);
  const [manualIssueInput, setManualIssueInput] = useState('');

  const refreshTicketStatuses = useCallback(async (ticketsList?: UserSubmittedTicket[]) => {
    const target = ticketsList ?? loadUserTickets();
    if (target.length === 0) {
      setTicketStatuses({});
      return;
    }
    setIsLoadingStatuses(true);
    setStatusError('');
    try {
      const statuses = await fetchUserTicketStatuses(target.map((t) => t.number));
      setTicketStatuses(statuses);
      setLastRefreshedAt(new Date().toISOString());
    } catch (err: any) {
      setStatusError(err?.message || 'Could not load live ticket statuses right now.');
    } finally {
      setIsLoadingStatuses(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      const loaded = loadUserTickets();
      setMyTickets(loaded);
      onTicketsCountChange?.(loaded.length);
      setActiveTab(initialTab);
      setCopied(false);
      setSubmitError('');
      setCreatedIssue(null);
      setHighlightIssueNumber(null);
      setAdminKey(localStorage.getItem(ADMIN_SECRET_STORAGE_KEY) || '');
      if (activeRoster && !factionOrUnit) {
        const fac = activeRoster.subFactionName
          ? `${activeRoster.factionName} (${activeRoster.subFactionName})`
          : activeRoster.factionName;
        setFactionOrUnit(fac);
      }
      if (loaded.length > 0) {
        refreshTicketStatuses(loaded);
      }
    }
  }, [isOpen, activeRoster, initialTab, refreshTicketStatuses, onTicketsCountChange]);

  // Auto-poll every 30s while viewing My Tickets if any ticket is not yet staging_ready
  useEffect(() => {
    if (!isOpen || activeTab !== 'tickets' || myTickets.length === 0) return;
    const hasPending = myTickets.some((t) => {
      const st = ticketStatuses[t.number]?.stage;
      return !st || (st !== 'staging_ready' && st !== 'failed');
    });
    if (!hasPending) return;

    const timer = window.setInterval(() => {
      refreshTicketStatuses(myTickets);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isOpen, activeTab, myTickets, ticketStatuses, refreshTicketStatuses]);

  if (!isOpen) return null;

  const buildIssueBody = (): string => {
    const sections: string[] = [];

    sections.push(`### Description\n${description.trim()}`);

    if (factionOrUnit.trim()) {
      sections.push(`### Affected Faction / Unit\n${factionOrUnit.trim()}`);
    }

    if (category === 'bug') {
      if (stepsToReproduce.trim()) {
        sections.push(`### Steps to Reproduce\n${stepsToReproduce.trim()}`);
      }
      if (expectedBehavior.trim()) {
        sections.push(`### Expected Behavior\n${expectedBehavior.trim()}`);
      }
    }

    if (includeContext && typeof window !== 'undefined') {
      const contextLines = [
        `- **URL**: ${window.location.origin}${window.location.pathname}`,
        `- **Viewport**: ${window.innerWidth}x${window.innerHeight}`,
        `- **User Agent**: ${navigator.userAgent}`
      ];
      if (activeRoster) {
        contextLines.push(
          `- **Active Roster**: ${activeRoster.factionName}${activeRoster.subFactionName ? ` (${activeRoster.subFactionName})` : ''} • ${activeRoster.battleSize} • ${activeRoster.units.length} units`
        );
      }
      sections.push(`### Environment\n${contextLines.join('\n')}`);
    }

    return sections.join('\n\n');
  };

  const canSubmit = Boolean(title.trim().length >= 3 && description.trim().length >= 5);

  const buildGithubIssueUrl = (): string => {
    const labels = requestAiFix ? `${category},ai-fix` : category;
    const params = new URLSearchParams({
      title: title.trim(),
      body: buildIssueBody(),
      labels
    });
    return `${GITHUB_REPO_URL}/issues/new?${params.toString()}`;
  };

  const handleOpenGithubFallback = () => {
    if (!canSubmit) return;
    window.open(buildGithubIssueUrl(), '_blank', 'noopener,noreferrer');
    onClose();
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || isSubmitting) return;

    const trimmedKey = adminKey.trim();
    if (requestAiFix && !trimmedKey) {
      setSubmitError('Enter your admin key to enable AI Auto-Fix, or uncheck it to file a regular issue.');
      return;
    }

    setSubmitError('');
    setIsSubmitting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (trimmedKey) {
        headers['X-Promote-Secret'] = trimmedKey;
      }

      const submittedTitle = title.trim();
      const res = await fetch(`${AUTOMATION_ENDPOINT_BASE}/issues`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: submittedTitle,
          body: buildIssueBody(),
          category,
          requestAiFix,
          website: honeypot
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        localStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
        setSubmitError(data?.error || 'Invalid admin key for AI Auto-Fix.');
        return;
      }
      if (!res.ok) {
        setSubmitError(data?.error || `Failed to create issue (${res.status}).`);
        return;
      }

      if (trimmedKey) {
        localStorage.setItem(ADMIN_SECRET_STORAGE_KEY, trimmedKey);
      }

      const newTicket: UserSubmittedTicket = {
        number: Number(data.number),
        title: data.title || submittedTitle,
        url: data.url || `${GITHUB_REPO_URL}/issues/${data.number}`,
        category,
        aiFixRequested: Boolean(data.aiFixTriggered),
        createdAt: new Date().toISOString()
      };
      const updatedList = saveUserTicket(newTicket);
      setMyTickets(updatedList);
      onTicketsCountChange?.(updatedList.length);

      setCreatedIssue({
        number: newTicket.number,
        title: newTicket.title,
        url: newTicket.url,
        aiFixTriggered: newTicket.aiFixRequested
      });
      setTitle('');
      setDescription('');
      setStepsToReproduce('');
      setExpectedBehavior('');
    } catch (err: any) {
      setSubmitError(err?.message || 'Network error while creating GitHub issue.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTrackNewlyCreated = () => {
    if (!createdIssue) return;
    const num = createdIssue.number;
    setHighlightIssueNumber(num);
    setCreatedIssue(null);
    setActiveTab('tickets');
    refreshTicketStatuses(loadUserTickets());
  };

  const handleAddManualIssue = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = Number(manualIssueInput.replace(/[^0-9]/g, ''));
    if (!Number.isInteger(cleaned) || cleaned <= 0) return;
    const added: UserSubmittedTicket = {
      number: cleaned,
      title: `Issue #${cleaned}`,
      url: `${GITHUB_REPO_URL}/issues/${cleaned}`,
      category: 'bug',
      aiFixRequested: false,
      createdAt: new Date().toISOString()
    };
    const updatedList = saveUserTicket(added);
    setMyTickets(updatedList);
    onTicketsCountChange?.(updatedList.length);
    setHighlightIssueNumber(cleaned);
    setManualIssueInput('');
    refreshTicketStatuses(updatedList);
  };

  const handleRemoveTicket = (issueNumber: number) => {
    const next = removeUserTicket(issueNumber);
    setMyTickets(next);
    onTicketsCountChange?.(next.length);
  };

  const handleCopyMarkdown = async () => {
    if (!canSubmit) return;
    const text = `# ${title.trim()}\n\n${buildIssueBody()}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleOpenStagingTest = () => {
    if (isStagingBuild) {
      window.location.reload();
    } else {
      window.open(STAGING_PREVIEW_URL, '_blank', 'noopener,noreferrer');
    }
  };

  const readyCount = myTickets.filter(
    (t) => ticketStatuses[t.number]?.stage === 'staging_ready'
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-theme-surface border border-theme-border w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-theme-border-subtle bg-theme-card">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-theme-accent/20 border border-theme-accent/40 flex items-center justify-center text-theme-accent-soft">
              {activeTab === 'tickets' ? (
                <ClipboardList className="w-5 h-5" />
              ) : (
                <MessageSquarePlus className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-warhammer text-base sm:text-lg font-bold text-theme-text">
                Feedback &amp; My Tickets
              </h2>
              <p className="text-xs text-theme-text-muted">
                Submit issues &amp; track AI fix progress to Staging
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[36px] min-h-[36px] rounded-xl"
            aria-label="Close feedback"
          >
            <X className="w-4 h-4 stroke-[2]" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-theme-border-subtle bg-theme-surface/90 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
              activeTab === 'new'
                ? 'bg-theme-accent/20 border-theme-accent text-theme-text shadow-sm'
                : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:text-theme-text'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Ticket</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('tickets');
              refreshTicketStatuses();
            }}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
              activeTab === 'tickets'
                ? 'bg-theme-accent/20 border-theme-accent text-theme-text shadow-sm'
                : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:text-theme-text'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>My Tickets</span>
            {myTickets.length > 0 && (
              <span
                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                  readyCount > 0
                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                    : 'bg-theme-bg text-theme-text-secondary border border-theme-border'
                }`}
              >
                {myTickets.length}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'tickets' ? (
          /* MY TICKETS TRACKER TAB */
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4 text-xs sm:text-sm">
            {/* Refresh Strip */}
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-theme-text-muted">
                {myTickets.length === 0
                  ? 'Tickets you create on this device appear here.'
                  : lastRefreshedAt
                  ? `Live status • Updated ${new Date(lastRefreshedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}`
                  : 'Checking live GitHub & staging build status...'}
              </div>
              {myTickets.length > 0 && (
                <button
                  type="button"
                  onClick={() => refreshTicketStatuses()}
                  disabled={isLoadingStatuses}
                  className="btn-theme-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingStatuses ? 'animate-spin' : ''}`} />
                  <span>{isLoadingStatuses ? 'Checking...' : 'Refresh'}</span>
                </button>
              )}
            </div>

            {statusError && (
              <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-600/40 text-amber-200 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{statusError}</span>
              </div>
            )}

            {myTickets.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-theme-border bg-theme-card/40 text-center space-y-3">
                <div className="w-11 h-11 mx-auto rounded-2xl bg-theme-accent/15 border border-theme-accent/35 flex items-center justify-center text-theme-accent-soft">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="font-warhammer text-sm font-bold text-theme-text">
                    No Tracked Tickets Yet
                  </p>
                  <p className="text-xs text-theme-text-muted max-w-sm mx-auto leading-relaxed">
                    Open a bug report or feature request under <strong>New Ticket</strong> to automatically track agent pickup, work in progress, and staging build completion here.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('new')}
                  className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Create a Ticket</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {myTickets.map((ticket) => {
                  const live = ticketStatuses[ticket.number];
                  const stage: TicketStage =
                    live?.stage || (ticket.aiFixRequested ? 'picked_up' : 'opened');
                  const stageLabel =
                    live?.stageLabel ||
                    (ticket.aiFixRequested ? 'Picked Up by Agent' : 'Ticket Opened');
                  const detail =
                    live?.detail ||
                    (isLoadingStatuses
                      ? 'Checking GitHub issue and staging build status...'
                      : ticket.aiFixRequested
                      ? 'Tagged for AI Auto-Fix — awaiting status check.'
                      : 'Waiting for triage or AI agent pickup.');
                  const rank = getStageRank(stage);
                  const isHighlighted = highlightIssueNumber === ticket.number;
                  const displayTitle = live?.title || ticket.title;

                  return (
                    <div
                      key={ticket.number}
                      className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 transition-all ${
                        isHighlighted
                          ? 'bg-emerald-950/25 border-emerald-400/60 ring-1 ring-emerald-400/30'
                          : 'bg-theme-card border-theme-border-subtle'
                      }`}
                    >
                      {/* Title & Status Pill */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-xs font-bold text-theme-accent-soft">
                              #{ticket.number}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${getStagePillClasses(
                                stage
                              )}`}
                            >
                              {stage === 'in_progress' && (
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              )}
                              {stage === 'staging_ready' && (
                                <CheckCircle2 className="w-2.5 h-2.5" />
                              )}
                              <span>{stageLabel}</span>
                            </span>
                          </div>
                          <h3 className="font-semibold text-xs sm:text-sm text-theme-text mt-1 leading-snug break-words">
                            {displayTitle}
                          </h3>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveTicket(ticket.number)}
                          title="Remove from My Tickets"
                          aria-label={`Remove ticket #${ticket.number}`}
                          className="p-1.5 rounded-lg text-theme-text-muted hover:text-red-400 hover:bg-red-950/30 transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* 4-Step Pipeline Progress Stepper */}
                      <div className="grid grid-cols-4 gap-1.5">
                        {PIPELINE_STEPS.map((step, idx) => {
                          const stepNum = idx + 1;
                          const isCompleted =
                            stage !== 'failed'
                              ? rank > stepNum || (rank === 4 && stepNum === 4)
                              : stepNum < 2;
                          const isCurrent =
                            stage !== 'failed'
                              ? rank === stepNum && rank < 4
                              : stepNum === 2;
                          const isFailedStep = stage === 'failed' && stepNum === 2;

                          return (
                            <div
                              key={step.key}
                              title={step.label}
                              className={`rounded-xl px-1.5 py-2 border text-center flex flex-col items-center gap-1 transition-colors ${
                                isFailedStep
                                  ? 'bg-red-950/40 border-red-500/50 text-red-300'
                                  : isCompleted
                                  ? 'bg-emerald-950/40 border-emerald-500/45 text-emerald-300'
                                  : isCurrent
                                  ? 'bg-amber-950/40 border-amber-400/60 text-amber-200'
                                  : 'bg-theme-bg/60 border-theme-border-subtle text-theme-text-muted/70'
                              }`}
                            >
                              <div className="flex items-center justify-center">
                                {isFailedStep ? (
                                  <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                                ) : isCompleted ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                ) : isCurrent ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                                ) : (
                                  step.icon
                                )}
                              </div>
                              <span className="text-[10px] font-semibold leading-tight">
                                {step.shortLabel}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Status Description */}
                      <p className="text-[11px] text-theme-text-secondary leading-relaxed">
                        {detail}
                      </p>

                      {/* Action Footer */}
                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-theme-border-subtle/70">
                        <div className="flex items-center gap-3">
                          <a
                            href={live?.url || ticket.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-theme-text-secondary hover:text-theme-accent-soft transition-colors"
                          >
                            <span>GitHub #{ticket.number}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          {live?.stagingRunUrl && stage === 'work_complete' && (
                            <a
                              href={live.stagingRunUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 transition-colors"
                            >
                              <span>Staging Build Log</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>

                        {stage === 'staging_ready' && (
                          <button
                            type="button"
                            onClick={handleOpenStagingTest}
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                          >
                            <Rocket className="w-3.5 h-3.5" />
                            <span>{isStagingBuild ? 'Reload Staging to Test' : 'Test in Staging'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Track Existing Issue # Helper */}
            <form
              onSubmit={handleAddManualIssue}
              className="pt-3 border-t border-theme-border-subtle flex items-center gap-2"
            >
              <input
                type="text"
                inputMode="numeric"
                value={manualIssueInput}
                onChange={(e) => setManualIssueInput(e.target.value.replace(/[^0-9#]/g, ''))}
                placeholder="Track existing issue # (e.g. 84)"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted text-xs focus:outline-none focus:border-theme-accent"
              />
              <button
                type="submit"
                disabled={!manualIssueInput.replace(/[^0-9]/g, '')}
                className="btn-theme-secondary px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Track</span>
              </button>
            </form>
          </div>
        ) : createdIssue ? (
          /* TICKET CREATED CONFIRMATION + TRACKER PROMPT */
          <div className="p-5 sm:p-6 space-y-4 text-xs sm:text-sm">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-emerald-200">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5 min-w-0">
                <p className="font-semibold text-sm text-emerald-100">
                  Issue #{createdIssue.number} created on GitHub!
                </p>
                <p className="text-xs text-emerald-200/85 leading-relaxed">
                  {createdIssue.aiFixTriggered
                    ? 'AI Auto-Fix (ai-fix) has been triggered and will target the staging branch (~3 minutes).'
                    : 'Your ticket has been logged in pmock2/ArmyBuilder and added to your personal tracker.'}
                </p>
                <a
                  href={createdIssue.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2 pt-0.5"
                >
                  <span>View Issue #{createdIssue.number} on GitHub</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Prompt directing user to My Tickets tracker */}
            <div className="p-4 rounded-xl bg-sky-950/35 border border-sky-500/40 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <ClipboardList className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-bold text-sky-100">
                    Track Your Ticket&apos;s Live Progress
                  </p>
                  <p className="text-xs text-sky-200/80 leading-relaxed">
                    Follow <strong>#{createdIssue.number}</strong> in <strong>My Tickets</strong> to see when the AI agent picks it up, starts working, finishes the fix, and completes the <strong>Staging</strong> build so you can test it. You can reopen <strong>My Tickets</strong> anytime from the Feedback button in the sidebar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleTrackNewlyCreated}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
              >
                <ClipboardList className="w-4 h-4" />
                <span>Track Ticket #{createdIssue.number} Progress</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="pt-1 flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreatedIssue(null)}
                className="btn-theme-secondary min-h-[40px] px-4 rounded-xl text-xs font-semibold"
              >
                Submit Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn-theme-primary min-h-[40px] px-5 rounded-xl text-xs sm:text-sm font-bold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* NEW TICKET FORM */
          <form onSubmit={handleSubmitIssue} className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs sm:text-sm">
            {/* Honeypot field for basic bot filtering */}
            <input
              type="text"
              name="website"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="hidden"
            />
            {/* Category */}
            <div>
              <label className="block text-theme-text-secondary font-semibold mb-2 uppercase tracking-wider text-xs">
                Issue Type
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {CATEGORY_OPTIONS.map((opt) => {
                  const isSelected = category === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCategory(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'bg-theme-accent/20 border-theme-accent text-theme-text shadow-sm'
                          : 'bg-theme-card border-theme-border-subtle text-theme-text-secondary hover:border-theme-accent/50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-xs">
                        {opt.icon}
                        <span>{opt.label}</span>
                      </div>
                      <p className="text-[11px] text-theme-text-muted mt-0.5 leading-snug">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Title */}
            <div>
              <label htmlFor="feedback-title" className="block text-theme-text-secondary font-semibold mb-1.5 uppercase tracking-wider text-xs">
                Issue Title <span className="text-red-400">*</span>
              </label>
              <input
                id="feedback-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  category === 'bug'
                    ? 'e.g. Unit cost not updating for...'
                    : 'e.g. Add support for...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted focus:outline-none focus:border-theme-accent text-sm"
              />
            </div>

            {/* Affected Faction / Unit */}
            <div>
              <label htmlFor="feedback-faction" className="block text-theme-text-secondary font-semibold mb-1.5 uppercase tracking-wider text-xs">
                Faction / Unit (Optional)
              </label>
              <input
                id="feedback-faction"
                type="text"
                value={factionOrUnit}
                onChange={(e) => setFactionOrUnit(e.target.value)}
                placeholder="e.g. Space Marines — Captain with Jump Pack"
                className="w-full px-3.5 py-2.5 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted focus:outline-none focus:border-theme-accent text-xs sm:text-sm"
              />
            </div>

            {/* Description */}
            <div>
              <label htmlFor="feedback-description" className="block text-theme-text-secondary font-semibold mb-1.5 uppercase tracking-wider text-xs">
                Description <span className="text-red-400">*</span>
              </label>
              <textarea
                id="feedback-description"
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what happened or what you'd like to see..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted focus:outline-none focus:border-theme-accent text-xs sm:text-sm resize-y"
              />
            </div>

            {/* Bug-specific fields */}
            {category === 'bug' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="feedback-steps" className="block text-theme-text-secondary font-semibold mb-1.5 uppercase tracking-wider text-xs">
                    Steps to Reproduce
                  </label>
                  <textarea
                    id="feedback-steps"
                    rows={2}
                    value={stepsToReproduce}
                    onChange={(e) => setStepsToReproduce(e.target.value)}
                    placeholder="1. Create list...&#10;2. Add unit..."
                    className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted focus:outline-none focus:border-theme-accent text-xs resize-y"
                  />
                </div>

                <div>
                  <label htmlFor="feedback-expected" className="block text-theme-text-secondary font-semibold mb-1.5 uppercase tracking-wider text-xs">
                    Expected Behavior
                  </label>
                  <textarea
                    id="feedback-expected"
                    rows={2}
                    value={expectedBehavior}
                    onChange={(e) => setExpectedBehavior(e.target.value)}
                    placeholder="What should happen instead?"
                    className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted focus:outline-none focus:border-theme-accent text-xs resize-y"
                  />
                </div>
              </div>
            )}

            {/* Include environment context & AI auto-fix option */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-theme-text-secondary">
                <input
                  type="checkbox"
                  checked={includeContext}
                  onChange={(e) => setIncludeContext(e.target.checked)}
                  className="w-4 h-4 rounded border-theme-border bg-theme-bg accent-sky-500"
                />
                <span>Include browser &amp; viewport details to help reproduce</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-emerald-300 font-medium">
                <input
                  type="checkbox"
                  checked={requestAiFix}
                  onChange={(e) => {
                    setRequestAiFix(e.target.checked);
                    setSubmitError('');
                  }}
                  className="w-4 h-4 rounded border-theme-border bg-theme-bg accent-emerald-500"
                />
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>
                  Request AI Auto-Fix (<code className="font-mono text-[11px] bg-emerald-950/60 px-1 py-0.5 rounded border border-emerald-700/50">ai-fix</code> label)
                </span>
              </label>

              {requestAiFix && (
                <div className="pl-6 pt-1 space-y-1.5">
                  <label htmlFor="feedback-admin-key" className="flex items-center gap-1.5 text-[11px] text-theme-text-secondary font-semibold uppercase tracking-wider">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>Admin Key (required for AI Auto-Fix)</span>
                  </label>
                  <input
                    id="feedback-admin-key"
                    type="password"
                    value={adminKey}
                    onChange={(e) => {
                      setAdminKey(e.target.value);
                      if (submitError) setSubmitError('');
                    }}
                    placeholder="Enter admin / promote key..."
                    className="w-full px-3 py-2 rounded-xl bg-theme-bg border border-theme-border text-theme-text placeholder-theme-text-muted focus:outline-none focus:border-emerald-500 text-xs"
                  />
                </div>
              )}
            </div>

            {submitError && (
              <div className="p-3 rounded-xl bg-red-950/40 border border-red-700/50 text-red-200 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
                {canSubmit && (
                  <button
                    type="button"
                    onClick={handleOpenGithubFallback}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-300 hover:text-red-100 underline underline-offset-2"
                  >
                    <span>Open pre-filled issue on GitHub instead</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Footer Actions */}
            <div className="pt-3 border-t border-theme-border-subtle flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCopyMarkdown}
                disabled={!canSubmit || isSubmitting}
                className="btn-theme-secondary min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:pointer-events-none"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy Markdown'}</span>
              </button>

              <button
                type="submit"
                disabled={!canSubmit || isSubmitting}
                className="btn-theme-primary min-h-[40px] px-5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creating Issue...</span>
                  </>
                ) : (
                  <>
                    <span>Create GitHub Issue</span>
                    <Send className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
