import http from 'node:http';
import crypto from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';

const PORT = Number(process.env.PORT || 8080);
const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT;
const REGION = process.env.GOOGLE_CLOUD_LOCATION || 'us-central1';
const JOB_NAME = process.env.CLOUD_RUN_JOB_NAME || 'armybuilder-ai-fixer';
const TRIGGER_LABEL = (process.env.TRIGGER_LABEL || 'ai-fix').trim();
const THREAD_LABEL = (process.env.THREAD_LABEL || 'ai-thread').trim();
const IN_PROGRESS_LABEL = 'ai-fix-in-progress';
const BOT_COMMENT_PREFIX = '🤖';
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const GITHUB_WEBHOOK_SECRET = (process.env.GITHUB_WEBHOOK_SECRET || '').trim();
const GITHUB_TOKEN = (process.env.GITHUB_TOKEN || '').trim();
const GITHUB_REPO = (process.env.GITHUB_REPO || 'pmock2/ArmyBuilder').trim();
const PROMOTE_SECRET = (process.env.PROMOTE_SECRET || '').trim();

const ALLOWED_ORIGINS = new Set([
  'https://pmock2.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);
const VALID_ISSUE_CATEGORIES = new Set(['bug', 'enhancement', 'question']);
const ISSUE_RATE_WINDOW_MS = 60 * 60 * 1000;
const ISSUE_RATE_LIMIT_PUBLIC = 5;
const ISSUE_RATE_LIMIT_ADMIN = 30;
const issueSubmissionsByIp = new Map();

const auth = new GoogleAuth({
  scopes: ['https://www.googleapis.com/auth/cloud-platform']
});

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Promote-Secret');
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function verifyGithubSignature(rawBody, signatureHeader) {
  if (!GITHUB_WEBHOOK_SECRET) return false;
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

  const expected =
    'sha256=' +
    crypto.createHmac('sha256', GITHUB_WEBHOOK_SECRET).update(rawBody).digest('hex');

  const sigBuf = Buffer.from(signatureHeader);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function verifyPromoteSecret(provided) {
  if (!PROMOTE_SECRET || typeof provided !== 'string') return false;
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(PROMOTE_SECRET);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function ghApi(endpoint, options = {}) {
  if (!GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is not configured on webhook service.');
  const res = await fetch(`https://api.github.com${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, ok: res.ok, data };
}

async function triggerCloudRunJob(issueNumber, { triggerReason = 'label' } = {}) {
  const client = await auth.getClient();
  const accessTokenResponse = await client.getAccessToken();
  const token = accessTokenResponse?.token;
  if (!token) {
    throw new Error('Failed to acquire GCP access token via ADC.');
  }

  const url = `https://run.googleapis.com/v2/projects/${PROJECT_ID}/locations/${REGION}/jobs/${JOB_NAME}:run`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      overrides: {
        containerOverrides: [
          {
            env: [
              { name: 'ISSUE_NUMBER', value: String(issueNumber) },
              { name: 'TRIGGER_REASON', value: String(triggerReason) }
            ]
          }
        ]
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloud Run Job trigger failed (${res.status}): ${errText}`);
  }
  return res.json();
}

async function checkCanPromote() {
  const cmp = await ghApi(`/repos/${GITHUB_REPO}/compare/master...staging`);
  if (!cmp.ok) {
    throw new Error(cmp.data?.message || `GitHub compare failed (${cmp.status})`);
  }

  const { status, ahead_by: aheadBy = 0, behind_by: behindBy = 0, commits = [] } = cmp.data;
  if (aheadBy === 0) {
    return {
      canMerge: false,
      aheadBy,
      behindBy,
      status,
      reason: 'staging has no new commits ahead of master.'
    };
  }

  // Check if any deployment / merge conflicts would block merging staging -> master
  // If behindBy === 0, fast-forward / clean merge is guaranteed
  return {
    canMerge: true,
    aheadBy,
    behindBy,
    status,
    commits: commits.slice(-5).map(c => ({
      sha: c.sha?.slice(0, 7),
      message: (c.commit?.message || '').split('\n')[0]
    }))
  };
}

function getClientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'unknown';
}

function checkIssueRateLimit(ip, limit) {
  const now = Date.now();
  const cutoff = now - ISSUE_RATE_WINDOW_MS;
  const recent = (issueSubmissionsByIp.get(ip) || []).filter((ts) => ts > cutoff);
  if (recent.length >= limit) {
    issueSubmissionsByIp.set(ip, recent);
    const oldest = recent[0] || now;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + ISSUE_RATE_WINDOW_MS - now) / 1000)) };
  }
  recent.push(now);
  issueSubmissionsByIp.set(ip, recent);
  if (issueSubmissionsByIp.size > 500) {
    for (const [key, timestamps] of issueSubmissionsByIp.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) issueSubmissionsByIp.delete(key);
      else issueSubmissionsByIp.set(key, active);
    }
  }
  return { allowed: true };
}

async function readRawBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function handleCreateIssue(req, res) {
  let payload;
  try {
    const rawBody = await readRawBody(req, 32 * 1024);
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch (err) {
    sendJson(res, err?.statusCode || 400, { error: err?.statusCode === 413 ? 'Payload too large.' : 'Invalid JSON payload.' });
    return;
  }

  if (typeof payload?.website === 'string' && payload.website.trim().length > 0) {
    sendJson(res, 400, { error: 'Invalid submission.' });
    return;
  }

  const title = typeof payload?.title === 'string' ? payload.title.trim() : '';
  const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
  const category = typeof payload?.category === 'string' ? payload.category.trim() : 'bug';
  const requestAiFix = Boolean(payload?.requestAiFix);

  if (title.length < 3 || title.length > 200) {
    sendJson(res, 400, { error: 'Issue title must be between 3 and 200 characters.' });
    return;
  }
  if (body.length < 5 || body.length > 12000) {
    sendJson(res, 400, { error: 'Issue description must be between 5 and 12,000 characters.' });
    return;
  }
  if (!VALID_ISSUE_CATEGORIES.has(category)) {
    sendJson(res, 400, { error: 'Invalid issue category.' });
    return;
  }

  const isAdmin = verifyPromoteSecret(req.headers['x-promote-secret']);
  if (requestAiFix && !isAdmin) {
    sendJson(res, 401, { error: 'Invalid or missing admin key for AI Auto-Fix.' });
    return;
  }

  const rate = checkIssueRateLimit(
    getClientIp(req),
    isAdmin ? ISSUE_RATE_LIMIT_ADMIN : ISSUE_RATE_LIMIT_PUBLIC
  );
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    sendJson(res, 429, { error: 'Too many issue submissions from this address. Please try again later.' });
    return;
  }

  const labels = requestAiFix ? [category, TRIGGER_LABEL] : [category];
  try {
    const issueRes = await ghApi(`/repos/${GITHUB_REPO}/issues`, {
      method: 'POST',
      body: JSON.stringify({ title, body, labels })
    });
    if (!issueRes.ok) {
      sendJson(res, 502, { error: issueRes.data?.message || `GitHub issue creation failed (${issueRes.status})` });
      return;
    }
    sendJson(res, 201, {
      number: issueRes.data.number,
      url: issueRes.data.html_url,
      title: issueRes.data.title,
      labels,
      aiFixTriggered: requestAiFix
    });
  } catch (err) {
    console.error('Create issue error:', err);
    sendJson(res, 500, { error: err.message });
  }
}

async function handleGetIssuesStatus(req, res) {
  let urlObj;
  try {
    urlObj = new URL(req.url, 'http://localhost');
  } catch {
    sendJson(res, 400, { error: 'Invalid URL' });
    return;
  }

  const rawNumbers = (urlObj.searchParams.get('numbers') || '').trim();
  const numbers = Array.from(
    new Set(
      rawNumbers
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0 && n < 1000000)
    )
  ).slice(0, 20);

  if (numbers.length === 0) {
    sendJson(res, 200, { tickets: {} });
    return;
  }

  try {
    const [commitsRes, runsRes] = await Promise.all([
      ghApi(`/repos/${GITHUB_REPO}/commits?sha=staging&per_page=25`),
      ghApi(`/repos/${GITHUB_REPO}/actions/workflows/deploy.yml/runs?branch=staging&per_page=10`)
    ]);

    const stagingCommits = commitsRes.ok && Array.isArray(commitsRes.data) ? commitsRes.data : [];
    const stagingRuns =
      runsRes.ok && Array.isArray(runsRes.data?.workflow_runs) ? runsRes.data.workflow_runs : [];

    const tickets = {};
    await Promise.all(
      numbers.map(async (num) => {
        const [issueRes, commentsRes] = await Promise.all([
          ghApi(`/repos/${GITHUB_REPO}/issues/${num}`),
          ghApi(`/repos/${GITHUB_REPO}/issues/${num}/comments?per_page=30`)
        ]);
        if (!issueRes.ok || !issueRes.data) return;

        const issue = issueRes.data;
        const comments = commentsRes.ok && Array.isArray(commentsRes.data) ? commentsRes.data : [];
        const labels = (issue.labels || []).map((l) => String(l.name || '').trim()).filter(Boolean);
        const hasTriggerLabel = labels.includes(TRIGGER_LABEL) || labels.includes('ai-fix-pro');
        const hasInProgressLabel = labels.includes(IN_PROGRESS_LABEL);
        const hasThreadLabel = labels.includes(THREAD_LABEL);

        const botComments = comments.filter((c) => String(c.body || '').trim().startsWith(BOT_COMMENT_PREFIX));
        const latestBot = botComments.length > 0 ? botComments[botComments.length - 1] : null;
        const latestBotBody = String(latestBot?.body || '');

        const mergedBotComment = [...botComments]
          .reverse()
          .find((c) => /Fixed and auto-merged into\s+`?staging`?/i.test(String(c.body || '')));
        const prCreatedBotComment = [...botComments]
          .reverse()
          .find((c) => /Created PR targeting\s+`?staging`?/i.test(String(c.body || '')));
        const prMatch = (mergedBotComment?.body || prCreatedBotComment?.body || '').match(
          /https:\/\/github\.com\/[^\s)]+\/pull\/\d+/
        );
        const prUrl = prMatch ? prMatch[0] : null;

        const issueRefRe = new RegExp(`#${issue.number}\\b`);
        const matchingCommit = stagingCommits.find((c) => issueRefRe.test(String(c.commit?.message || '')));
        const matchingCommitDate =
          matchingCommit?.commit?.committer?.date || matchingCommit?.commit?.author?.date || null;

        const workCompletedAt =
          mergedBotComment?.created_at ||
          matchingCommitDate ||
          (issue.state === 'closed' ? issue.closed_at || issue.updated_at || null : null);
        const isWorkComplete = Boolean(mergedBotComment || matchingCommit || issue.state === 'closed');

        const isFailureBot =
          !hasInProgressLabel &&
          !isWorkComplete &&
          latestBot &&
          /encountered an error|production build failed|reached its time limit|did not produce any file changes/i.test(
            latestBotBody
          );

        const completedMs = workCompletedAt ? Date.parse(workCompletedAt) : 0;
        const relevantRuns = stagingRuns.filter((r) => {
          const rMs = Date.parse(r.created_at || r.updated_at || '');
          return Number.isFinite(rMs) && completedMs > 0 && rMs >= completedMs - 15000;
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

        let stage = 'opened';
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
          } else if (issue.state === 'closed' && !mergedBotComment && !matchingCommit) {
            const latestSuccessAny = stagingRuns.find(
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

        tickets[num] = {
          number: issue.number,
          title: issue.title,
          url: issue.html_url,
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
      })
    );

    sendJson(res, 200, { tickets });
  } catch (err) {
    console.error('Issue status error:', err);
    sendJson(res, 500, { error: err.message });
  }
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/healthz') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && (req.url === '/promote/check' || req.url === '/promote/merge')) {
    const providedSecret = req.headers['x-promote-secret'];
    if (!verifyPromoteSecret(providedSecret)) {
      sendJson(res, 401, { error: 'Invalid promote secret.' });
      return;
    }

    try {
      const check = await checkCanPromote();
      if (req.url === '/promote/check') {
        sendJson(res, 200, check);
        return;
      }

      if (!check.canMerge) {
        sendJson(res, 200, { merged: false, ...check });
        return;
      }

      const mergeRes = await ghApi(`/repos/${GITHUB_REPO}/merges`, {
        method: 'POST',
        body: JSON.stringify({
          base: 'master',
          head: 'staging',
          commit_message: `Promote staging to master (${check.aheadBy} commit${check.aheadBy === 1 ? '' : 's'})`
        })
      });

      if (mergeRes.status === 201) {
        sendJson(res, 200, {
          merged: true,
          sha: mergeRes.data?.sha?.slice(0, 7),
          aheadBy: check.aheadBy,
          message: 'Merged staging into master. Production deployment has been triggered.'
        });
        return;
      }

      if (mergeRes.status === 204) {
        sendJson(res, 200, {
          merged: false,
          reason: 'master already contains all commits from staging.'
        });
        return;
      }

      if (mergeRes.status === 409) {
        sendJson(res, 409, {
          merged: false,
          error: 'Merge conflict between staging and master. Resolve conflicts on a PR before promoting.'
        });
        return;
      }

      sendJson(res, 502, {
        merged: false,
        error: mergeRes.data?.message || `GitHub merge failed (${mergeRes.status})`
      });
    } catch (err) {
      console.error('Promote error:', err);
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/issues') {
    await handleCreateIssue(req, res);
    return;
  }

  if (req.method === 'GET' && req.url && req.url.startsWith('/issues/status')) {
    await handleGetIssuesStatus(req, res);
    return;
  }

  if (req.method !== 'POST' || req.url !== '/webhook') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req, 512 * 1024);
  } catch (err) {
    sendJson(res, err?.statusCode || 400, { error: err.message });
    return;
  }

  const sig = req.headers['x-hub-signature-256'];
  if (!verifyGithubSignature(rawBody, sig)) {
    sendJson(res, 401, { error: 'Invalid webhook signature' });
    return;
  }

  const event = req.headers['x-github-event'];
  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.writeHead(400);
    res.end('Invalid JSON');
    return;
  }

  if (event === 'ping') {
    sendJson(res, 200, { pong: true });
    return;
  }

  if (
    event === 'issues' &&
    payload?.action === 'labeled' &&
    payload?.label?.name === TRIGGER_LABEL &&
    payload?.issue?.number
  ) {
    const issueNumber = payload.issue.number;
    try {
      const execution = await triggerCloudRunJob(issueNumber, { triggerReason: 'label' });
      sendJson(res, 202, { triggered: true, issueNumber, execution: execution.name });
    } catch (err) {
      console.error('Failed to trigger job:', err);
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (
    event === 'issue_comment' &&
    payload?.action === 'created' &&
    payload?.issue?.number &&
    !payload?.issue?.pull_request &&
    payload?.issue?.state === 'open'
  ) {
    const commentBody = (payload?.comment?.body || '').trim();
    const authorAssoc = payload?.comment?.author_association || '';
    const issueLabels = (payload?.issue?.labels || []).map((l) => l.name);

    if (!commentBody || commentBody.startsWith(BOT_COMMENT_PREFIX)) {
      sendJson(res, 200, { ignored: true, reason: 'bot or empty comment' });
      return;
    }
    if (!TRUSTED_ASSOCIATIONS.has(authorAssoc)) {
      sendJson(res, 200, { ignored: true, reason: 'untrusted author_association', authorAssoc });
      return;
    }
    const explicitlyMentioned = /(^|\s)\/ai\b/i.test(commentBody);
    const inAiThread = issueLabels.includes(THREAD_LABEL) || issueLabels.includes(TRIGGER_LABEL);
    if (!inAiThread && !explicitlyMentioned) {
      sendJson(res, 200, { ignored: true, reason: 'issue not in ai-thread and no /ai command' });
      return;
    }

    if (issueLabels.includes(IN_PROGRESS_LABEL)) {
      if (!explicitlyMentioned) {
        sendJson(res, 200, { ignored: true, reason: 'issue already in progress' });
        return;
      }
      // Explicit /AI command from trusted owner clears any stale in-progress lock so retries always work
      try {
        await ghApi(`/repos/${GITHUB_REPO}/issues/${payload.issue.number}/labels/${encodeURIComponent(IN_PROGRESS_LABEL)}`, {
          method: 'DELETE'
        });
      } catch {
        // Ignore if label was already cleared
      }
    }

    const issueNumber = payload.issue.number;
    try {
      const execution = await triggerCloudRunJob(issueNumber, { triggerReason: 'comment' });
      sendJson(res, 202, { triggered: true, reason: 'comment', issueNumber, execution: execution.name });
    } catch (err) {
      console.error('Failed to trigger job from comment:', err);
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  sendJson(res, 200, { ignored: true, event, action: payload?.action });
});

server.listen(PORT, () => {
  console.log(`Webhook listener running on port ${PORT}`);
});
