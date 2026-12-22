import { AUTOMATION_ENDPOINT_BASE } from './automationApi';

export const USER_TICKETS_STORAGE_KEY = 'wh40k_11e_user_tickets_v1';
export const GITHUB_REPO = 'pmock2/ArmyBuilder';
export const STAGING_PREVIEW_URL = 'https://pmock2.github.io/ArmyBuilder/staging/';

export type TicketCategory = 'bug' | 'enhancement' | 'question';

export interface UserSubmittedTicket {
  number: number;
  title: string;
  url: string;
  category: TicketCategory;
  aiFixRequested: boolean;
  createdAt: string;
}

export type TicketStage =
  | 'opened'
  | 'picked_up'
  | 'in_progress'
  | 'work_complete'
  | 'staging_ready'
  | 'failed';

export interface TicketLiveStatus {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'closed';
  labels: string[];
  stage: TicketStage;
  stageLabel: string;
  detail: string;
  prUrl?: string | null;
  stagingRunUrl?: string | null;
  stagingRunStatus?: string | null;
  workCompletedAt?: string | null;
  stagingDeployedAt?: string | null;
  updatedAt: string;
}

export function loadUserTickets(): UserSubmittedTicket[] {
  try {
    const raw = localStorage.getItem(USER_TICKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => t && typeof t.number === 'number' && t.number > 0)
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
  } catch {
    return [];
  }
}

export function saveUserTicket(ticket: UserSubmittedTicket): UserSubmittedTicket[] {
  const existing = loadUserTickets().filter((t) => t.number !== ticket.number);
  const next = [ticket, ...existing].slice(0, 50);
  try {
    localStorage.setItem(USER_TICKETS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function removeUserTicket(issueNumber: number): UserSubmittedTicket[] {
  const next = loadUserTickets().filter((t) => t.number !== issueNumber);
  try {
    localStorage.setItem(USER_TICKETS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

interface RawGhIssue {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  labels?: { name?: string }[];
  created_at?: string;
  updated_at?: string;
  closed_at?: string | null;
}

interface RawGhComment {
  body?: string;
  created_at?: string;
  updated_at?: string;
}

interface RawGhWorkflowRun {
  status?: string;
  conclusion?: string | null;
  created_at?: string;
  updated_at?: string;
  html_url?: string;
  head_branch?: string;
  head_sha?: string;
}

interface RawGhCommit {
  sha?: string;
  commit?: {
    message?: string;
    committer?: { date?: string };
    author?: { date?: string };
  };
}

export function computeTicketStatus(
  issue: RawGhIssue,
  comments: RawGhComment[],
  stagingCommits: RawGhCommit[],
  stagingRuns: RawGhWorkflowRun[]
): TicketLiveStatus {
  const labels = (issue.labels || []).map((l) => String(l.name || '').trim()).filter(Boolean);
  const hasTriggerLabel = labels.includes('ai-fix') || labels.includes('ai-fix-pro');
  const hasInProgressLabel = labels.includes('ai-fix-in-progress');
  const hasThreadLabel = labels.includes('ai-thread');

  const botComments = (comments || []).filter((c) => String(c.body || '').trim().startsWith('🤖'));
  const latestBot = botComments.length > 0 ? botComments[botComments.length - 1] : null;
  const latestBotBody = String(latestBot?.body || '');

  // Check if any bot comment reports merged into staging or PR created
  const mergedBotComment = [...botComments]
    .reverse()
    .find((c) => /Fixed and auto-merged into\s+`?staging`?/i.test(String(c.body || '')));
  const prCreatedBotComment = [...botComments]
    .reverse()
    .find((c) => /Created PR targeting\s+`?staging`?/i.test(String(c.body || '')));

  const prLinkMatch = (mergedBotComment?.body || prCreatedBotComment?.body || '').match(
    /https:\/\/github\.com\/[^\s)]+\/pull\/\d+/
  );
  const prUrl = prLinkMatch ? prLinkMatch[0] : null;

  // Also check recent commits on staging branch referencing #<number>
  const issueRefRe = new RegExp(`#${issue.number}\\b`);
  const matchingStagingCommit = (stagingCommits || []).find((c) =>
    issueRefRe.test(String(c.commit?.message || ''))
  );
  const matchingCommitDate =
    matchingStagingCommit?.commit?.committer?.date ||
    matchingStagingCommit?.commit?.author?.date ||
    null;

  // Determine if agent work is complete (auto-merged, commit on staging, or issue closed)
  const workCompletedAt =
    mergedBotComment?.created_at ||
    matchingCommitDate ||
    (issue.state === 'closed' ? issue.closed_at || issue.updated_at || null : null);

  const isWorkComplete = Boolean(mergedBotComment || matchingStagingCommit || issue.state === 'closed');

  const isFailureBot =
    !hasInProgressLabel &&
    !isWorkComplete &&
    latestBot &&
    /encountered an error|production build failed|reached its time limit|did not produce any file changes/i.test(
      latestBotBody
    );

  // Evaluate staging GitHub Pages deploy runs relative to workCompletedAt
  const completedMs = workCompletedAt ? Date.parse(workCompletedAt) : 0;
  const relevantRuns = (stagingRuns || []).filter((r) => {
    const rMs = Date.parse(r.created_at || r.updated_at || '');
    if (!Number.isFinite(rMs)) return false;
    // Allow 15s clock jitter between git push/comment and workflow trigger
    return completedMs > 0 ? rMs >= completedMs - 15000 : false;
  });

  const latestRelevantRun = relevantRuns[0] || null;
  const successfulDeployRun = relevantRuns.find(
    (r) => r.status === 'completed' && r.conclusion === 'success'
  );
  const inProgressDeployRun = relevantRuns.find(
    (r) => r.status === 'queued' || r.status === 'in_progress' || r.status === 'waiting'
  );
  const failedDeployRun =
    !successfulDeployRun && !inProgressDeployRun
      ? relevantRuns.find(
          (r) =>
            r.status === 'completed' &&
            r.conclusion &&
            r.conclusion !== 'success' &&
            r.conclusion !== 'cancelled'
        )
      : null;

  let stage: TicketStage = 'opened';
  let stageLabel = 'Ticket Opened';
  let detail = 'Waiting for triage or AI agent pickup.';

  if (hasInProgressLabel) {
    stage = 'in_progress';
    stageLabel = 'Work in Progress';
    detail = 'AI agent is actively implementing and verifying the fix.';
  } else if (isWorkComplete) {
    if (successfulDeployRun) {
      stage = 'staging_ready';
      stageLabel = 'Staging Build Complete';
      detail = 'Fix is live on staging and ready for you to test!';
    } else if (inProgressDeployRun) {
      stage = 'work_complete';
      stageLabel = 'Work Complete — Building Staging';
      detail = 'Fix merged to staging. GitHub Pages is currently building the staging preview (~1–2 min).';
    } else if (failedDeployRun) {
      stage = 'work_complete';
      stageLabel = 'Work Complete (Staging Deploy Failed)';
      detail = 'Fix merged to staging, but the GitHub Pages deploy workflow failed.';
    } else if (issue.state === 'closed' && !mergedBotComment && !matchingStagingCommit) {
      // Closed manually (possibly already deployed earlier)
      const latestSuccessAny = (stagingRuns || []).find(
        (r) => r.status === 'completed' && r.conclusion === 'success'
      );
      if (latestSuccessAny && completedMs > 0 && Date.parse(latestSuccessAny.updated_at || '') >= completedMs - 15000) {
        stage = 'staging_ready';
        stageLabel = 'Staging Build Complete';
        detail = 'Issue resolved and staging build is up to date.';
      } else {
        stage = 'work_complete';
        stageLabel = 'Work Complete';
        detail = 'Issue marked closed. Waiting for the next staging build to finish.';
      }
    } else {
      stage = 'work_complete';
      stageLabel = 'Work Complete — Queuing Staging Build';
      detail = 'Fix merged to staging. Waiting for GitHub Pages deploy workflow to start.';
    }
  } else if (isFailureBot) {
    stage = 'failed';
    stageLabel = 'Needs Attention';
    if (/production build failed/i.test(latestBotBody)) {
      detail = 'AI agent attempted a fix, but the production build failed. Check GitHub comments.';
    } else if (/time limit/i.test(latestBotBody)) {
      detail = 'AI agent hit its time limit before finishing. Comment /AI on GitHub to retry.';
    } else if (/did not produce any file changes/i.test(latestBotBody)) {
      detail = 'AI agent inspected the issue and left notes without changing files.';
    } else {
      detail = 'AI agent encountered an error while working on this ticket.';
    }
  } else if (prCreatedBotComment) {
    stage = 'work_complete';
    stageLabel = 'PR Ready (Manual Merge Needed)';
    detail = 'AI agent opened a pull request targeting staging, awaiting merge.';
  } else if (hasTriggerLabel || hasThreadLabel) {
    stage = 'picked_up';
    stageLabel = 'Picked Up by Agent';
    detail = 'Tagged for AI Auto-Fix — Cloud Run agent is spinning up to work on this ticket.';
  }

  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url || `https://github.com/${GITHUB_REPO}/issues/${issue.number}`,
    state: issue.state,
    labels,
    stage,
    stageLabel,
    detail,
    prUrl,
    stagingRunUrl: successfulDeployRun?.html_url || latestRelevantRun?.html_url || null,
    stagingRunStatus: successfulDeployRun
      ? 'success'
      : inProgressDeployRun?.status || failedDeployRun?.conclusion || null,
    workCompletedAt,
    stagingDeployedAt: successfulDeployRun?.updated_at || null,
    updatedAt: issue.updated_at || new Date().toISOString()
  };
}

async function fetchTicketStatusesViaPublicGithub(
  issueNumbers: number[]
): Promise<Record<number, TicketLiveStatus>> {
  const headers = { Accept: 'application/vnd.github+json' };

  const [commitsRes, runsRes] = await Promise.all([
    fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits?sha=staging&per_page=25`, { headers }),
    fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/deploy.yml/runs?branch=staging&per_page=10`,
      { headers }
    )
  ]);

  const stagingCommits: RawGhCommit[] = commitsRes.ok ? await commitsRes.json() : [];
  const runsJson = runsRes.ok ? await runsRes.json() : null;
  const stagingRuns: RawGhWorkflowRun[] = Array.isArray(runsJson?.workflow_runs)
    ? runsJson.workflow_runs
    : [];

  const results: Record<number, TicketLiveStatus> = {};

  await Promise.all(
    issueNumbers.map(async (num) => {
      const [issueRes, commentsRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues/${num}`, { headers }),
        fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues/${num}/comments?per_page=30`, {
          headers
        })
      ]);
      if (!issueRes.ok) return;
      const issue: RawGhIssue = await issueRes.json();
      const comments: RawGhComment[] = commentsRes.ok ? await commentsRes.json() : [];
      results[num] = computeTicketStatus(issue, comments, stagingCommits, stagingRuns);
    })
  );

  return results;
}

/**
 * Fetches live pipeline statuses for the user's tracked GitHub tickets.
 * Tries the authenticated Cloud Run webhook endpoint first (fast batched lookup),
 * and gracefully falls back to GitHub's public REST API if unavailable.
 */
export async function fetchUserTicketStatuses(
  issueNumbers: number[]
): Promise<Record<number, TicketLiveStatus>> {
  const unique = Array.from(new Set(issueNumbers.filter((n) => Number.isInteger(n) && n > 0))).slice(
    0,
    20
  );
  if (unique.length === 0) return {};

  try {
    const res = await fetch(
      `${AUTOMATION_ENDPOINT_BASE}/issues/status?numbers=${encodeURIComponent(unique.join(','))}`,
      { method: 'GET' }
    );
    if (res.ok) {
      const data = await res.json();
      if (data && data.tickets && typeof data.tickets === 'object') {
        const mapped: Record<number, TicketLiveStatus> = {};
        for (const [k, v] of Object.entries(data.tickets)) {
          const n = Number(k);
          if (n > 0 && v) mapped[n] = v as TicketLiveStatus;
        }
        return mapped;
      }
    }
  } catch {
    // Fall back to public GitHub REST API below
  }

  return fetchTicketStatusesViaPublicGithub(unique);
}
