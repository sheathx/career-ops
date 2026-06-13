import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPLICATIONS,
  AUTH_FILTER_RULES,
  DASHBOARD_ACTIONS,
  DASHBOARD_ALERTS,
  DASHBOARD_METRICS,
  DRAFTS,
  JOBS,
  LEADS,
  NAV_ITEMS,
  PIPELINE_STAGES,
  SETTINGS,
  ANALYTICS,
} from "./web/data.js";
import yaml from "js-yaml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = __dirname;
const basePort = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const agentCli = (process.env.CAREER_OPS_AGENT_CLI || "kilo").trim().toLowerCase();
const stateFile = path.join(root, "data", "web-state.json");
const runsFile = path.join(root, "data", "web-runs.json");
const applicationsFile = path.join(root, "data", "applications.md");
const pipelineFile = path.join(root, "data", "pipeline.md");
const followUpsFile = path.join(root, "data", "follow-ups.md");
const scanHistoryFile = path.join(root, "data", "scan-history.tsv");
const portalsFile = path.join(root, "portals.yml");
const raheemDir = path.join(root, "data", "raheem");
const raheemLeadsFile = path.join(raheemDir, "leads.json");
const raheemStatusFile = path.join(raheemDir, "outreach_status.tsv");
const profileFile = path.join(root, "config", "profile.yml");
const jsonHeaders = { "Content-Type": "application/json; charset=utf-8" };

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".woff2", "font/woff2"],
]);

function contentType(filePath) {
  return mimeTypes.get(path.extname(filePath)) || "application/octet-stream";
}

function clone(value) {
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function uid(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function shortId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function withIds(items, prefix) {
  return items.map((item) => ({ id: item.id || uid(prefix), ...clone(item) }));
}

function normalizeScore(score) {
  const value = Number.parseFloat(score);
  return Number.isFinite(value) ? `${value.toFixed(1)}/5` : "0.0/5";
}

function normalizeHeading(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isPendingHeading(value) {
  const heading = normalizeHeading(value);
  return [
    "pending",
    "pendientes",
    "pendente",
    "pendentes",
    "inbox",
  ].includes(heading);
}

function isProcessedHeading(value) {
  const heading = normalizeHeading(value);
  return [
    "processed",
    "procesado",
    "procesados",
    "procesada",
    "procesadas",
    "completed",
  ].includes(heading);
}

function parseListBlock(text, matcher) {
  const lines = String(text || "").split(/\r?\n/);
  const items = [];
  let active = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const headingMatch = line.match(/^##\s+(.+)$/);
    if (headingMatch) {
      active = Boolean(matcher(headingMatch[1]));
      continue;
    }
    if (!active) continue;
    const match = line.match(/^- \[( |x|X|!)\] (.+)$/);
    if (!match) continue;
    items.push({ state: match[1], text: match[2] });
  }

  return items;
}

function parsePipelineEntry(text) {
  const [, url = "", company = "", title = ""] = String(text || "").match(
    /^(.+?)(?:\s*\|\s*([^|]+?)\s*\|\s*([^|]+?))?$/
  ) || [];
  return {
    url: url.trim(),
    company: company.trim(),
    title: title.trim(),
  };
}

function initialsFrom(value) {
  return String(value || "")
    .split(/[^a-z0-9]+/i)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "RA";
}

function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function parsePipelineMarkdown(text) {
  const pending = parseListBlock(text, isPendingHeading).map((item, index) => {
    const parsed = parsePipelineEntry(item.text);
    return {
      id: uid("pipe"),
      url: parsed.url,
      company: parsed.company || "Queued role",
      title: parsed.title || parsed.url || `Pending ${index + 1}`,
      status: "Pending",
      location: "Remote",
      salary: "TBD",
      match: "Queued",
      tags: ["Pipeline"],
      state: item.state,
    };
  });

  const processed = parseListBlock(text, isProcessedHeading).map((item) => {
    const parsed = parsePipelineEntry(item.text);
    return {
      id: uid("pipe"),
      url: parsed.url,
      company: parsed.company || "Processed role",
      title: parsed.title || parsed.url,
      status: "Processed",
      location: "Remote",
      salary: "TBD",
      match: "Done",
      tags: ["Processed"],
      state: item.state,
    };
  });

  return { pending, processed };
}

function parseFollowUpsMarkdown(text) {
  const lines = String(text || "").split(/\r?\n/);
  return lines
    .filter((line) => line.trim().startsWith("|"))
    .slice(2)
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()))
    .filter((cells) => cells.length >= 5)
    .map((cells, index) => ({
      id: uid("follow"),
      num: cells[0] || String(index + 1),
      company: cells[1] || "",
      role: cells[2] || "",
      status: cells[3] || "",
      next: cells[4] || "",
      notes: cells[5] || "",
    }));
}

function mapRaheemLead(lead, index) {
  const company = lead.organization || lead.source_sheet || "Lead";
  const role = lead.role_title || lead.contact_name || "Outreach target";
  const notes = lead.notes || lead.material?.cv_focus || lead.material?.cover_focus || "";
  const message = lead.material?.outreach?.body || notes || "Generated from the CLI pipeline.";
  const context = [
    lead.source_sheet,
    lead.message_type,
    lead.authorization_decision,
    lead.status,
  ].filter(Boolean);

  return {
    id: lead.id || uid("lead"),
    initials: initialsFrom(company),
    name: lead.contact_name || company,
    role,
    company,
    message,
    context,
    tone: lead.authorization_decision === "blocked" ? "error" : lead.status === "approved_for_outreach" ? "secondary" : "primary",
    score: normalizeScore(lead.combined_score ?? lead.fit_score ?? lead.authorization_score ?? 0),
  };
}

function mapDraftFromLead(lead, index) {
  return {
    id: lead.id || uid("draft"),
    subject: lead.material?.outreach?.subject || `${lead.organization || "Career-Ops"} outreach`,
    audience: lead.organization || lead.source_sheet || "Career-Ops",
    status: lead.status === "approved_for_outreach" ? "Approved" : lead.status === "draft_created" ? "Pending" : "Draft",
    preview: lead.material?.outreach?.body || lead.notes || `Draft ${index + 1}`,
  };
}

function loadJsonFile(filePath, fallback = null) {
  try {
    return safeJsonParse(readFileSync(filePath, "utf8"), fallback);
  } catch {
    return fallback;
  }
}

function deriveNextStep(status) {
  switch (String(status || "").toLowerCase()) {
    case "offer":
      return "Review offer";
    case "interview":
      return "Prep next round";
    case "responded":
      return "Reply and follow up";
    case "applied":
      return "Follow up in 3 days";
    case "rejected":
    case "discarded":
    case "skip":
      return "Archive";
    default:
      return "Draft intro note";
  }
}

function buildSeedApplications() {
  return APPLICATIONS.map((row, index) => ({
    num: String(index + 1),
    date: new Date().toISOString().slice(0, 10),
    company: row.company,
    role: row.role,
    score: normalizeScore(row.score),
    status: row.status,
    pdf: "❌",
    report: "—",
    notes: row.notes || "",
    location: row.location || "Remote",
    lastTouch: row.lastTouch || "Today",
    nextStep: row.nextStep || deriveNextStep(row.status),
  }));
}

function parseApplicationsTable(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"));

  if (!lines.length) return [];

  const rows = lines.slice(2);
  const parsed = [];
  for (const line of rows) {
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length < 9) continue;
    parsed.push({
      num: cells[0],
      date: cells[1],
      company: cells[2],
      role: cells[3],
      score: cells[4],
      status: cells[5],
      pdf: cells[6],
      report: cells[7],
      notes: cells[8],
      location: "Remote",
      lastTouch: cells[1],
      nextStep: deriveNextStep(cells[5]),
    });
  }

  return parsed;
}

function escapeTableCell(value) {
  return String(value ?? "").replaceAll("|", "\\|").replace(/\r?\n/g, " ").trim() || "—";
}

function serializeApplicationsTable(applications) {
  const rows = [
    "# Applications Tracker",
    "",
    "| # | Date | Company | Role | Score | Status | PDF | Report | Notes |",
    "|---|------|---------|------|-------|--------|-----|--------|-------|",
  ];

  applications.forEach((app, index) => {
    rows.push(
      `| ${escapeTableCell(app.num || String(index + 1))} | ${escapeTableCell(app.date)} | ${escapeTableCell(app.company)} | ${escapeTableCell(app.role)} | ${escapeTableCell(app.score)} | ${escapeTableCell(app.status)} | ${escapeTableCell(app.pdf || "❌")} | ${escapeTableCell(app.report || "—")} | ${escapeTableCell(app.notes)} |`
    );
  });

  return `${rows.join("\n")}\n`;
}

async function readApplications() {
  try {
    const text = await readFile(applicationsFile, "utf8");
    const parsed = parseApplicationsTable(text);
    return parsed.length ? parsed : buildSeedApplications();
  } catch {
    return buildSeedApplications();
  }
}

async function writeApplications(applications) {
  await mkdir(path.dirname(applicationsFile), { recursive: true });
  const next = [...applications]
    .sort((a, b) => Number.parseInt(a.num, 10) - Number.parseInt(b.num, 10))
    .map((item, index) => ({
    num: String(item.num || index + 1),
    date: item.date || new Date().toISOString().slice(0, 10),
    company: item.company || "",
    role: item.role || "",
    score: normalizeScore(item.score),
    status: item.status || "Evaluated",
    pdf: item.pdf || "❌",
    report: item.report || "—",
    notes: item.notes || "",
    }));
  await writeFile(applicationsFile, serializeApplicationsTable(next), "utf8");
  return next;
}

function buildSeedState() {
  const leads = withIds(LEADS, "lead");
  const jobs = withIds(JOBS, "job");
  const drafts = withIds(DRAFTS, "draft");
  const selectedLeadId = leads[0]?.id || null;
  const selectedJobId = jobs[0]?.id || null;
  const selectedDraftId = drafts[0]?.id || null;

  return {
    screen: NAV_ITEMS[0]?.id || "dashboard",
    sidebarOpen: false,
    search: "",
    selectedLeadId,
    selectedJobId,
    selectedDraftId,
    pendingToast: "",
    modalOpen: false,
    composer: {
      subject: "",
      body: "",
    },
    filters: {
      auth: {
        remote: true,
        authOnly: true,
        compFloor: true,
        travel: true,
      },
    },
    dataSource: "seed",
    data: {
      applications: [],
      leads,
      jobs,
      drafts,
      settings: clone(SETTINGS),
    },
    dashboard: {
      metrics: clone(DASHBOARD_METRICS),
      actions: clone(DASHBOARD_ACTIONS),
      alerts: clone(DASHBOARD_ALERTS),
      stages: clone(PIPELINE_STAGES),
      analytics: clone(ANALYTICS),
      authRules: clone(AUTH_FILTER_RULES),
    },
  };
}

function buildSeedProfile() {
  const profile = clone(SETTINGS.profile);
  const primaryRoles = String(profile.targetRoles || "")
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
  return {
    candidate: {
      full_name: profile.name,
      email: profile.email,
      location: "Remote",
      timezone: profile.timezone,
    },
    target_roles: {
      primary: primaryRoles,
    },
    narrative: {
      headline: "Career-Ops dashboard user",
    },
    compensation: {
      target_range: profile.compTarget || "$185k - $240k",
    },
  };
}

async function readProfile() {
  try {
    const text = await readFile(profileFile, "utf8");
    return yaml.load(text) || buildSeedProfile();
  } catch {
    return buildSeedProfile();
  }
}

async function writeProfile(profile) {
  await mkdir(path.dirname(profileFile), { recursive: true });
  const next = {
    candidate: {
      full_name: profile?.candidate?.full_name || profile?.name || SETTINGS.profile.name,
      email: profile?.candidate?.email || profile?.email || SETTINGS.profile.email,
      timezone: profile?.candidate?.timezone || profile?.timezone || SETTINGS.profile.timezone,
      location: profile?.candidate?.location || "Remote",
    },
    target_roles: {
      primary:
        profile?.target_roles?.primary ||
        (profile?.targetRoles ? [profile.targetRoles] : [SETTINGS.profile.targetRoles]),
    },
    narrative: {
      headline: profile?.narrative?.headline || "Career-Ops dashboard user",
    },
    compensation: {
      target_range: profile?.compensation?.target_range || profile?.compTarget || "$185k - $240k",
    },
  };
  await writeFile(profileFile, `${yaml.dump(next, { lineWidth: 1000 })}\n`, "utf8");
  return next;
}

async function readRuns() {
  try {
    const raw = await readFile(runsFile, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeRuns(runs) {
  await mkdir(path.dirname(runsFile), { recursive: true });
  await writeFile(runsFile, `${JSON.stringify(runs, null, 2)}\n`, "utf8");
}

async function readPipeline() {
  try {
    const raw = await readFile(pipelineFile, "utf8");
    return parsePipelineMarkdown(raw);
  } catch {
    return { pending: [], processed: [] };
  }
}

async function readFollowUps() {
  try {
    const raw = await readFile(followUpsFile, "utf8");
    return parseFollowUpsMarkdown(raw);
  } catch {
    return [];
  }
}

async function readScanHistory() {
  try {
    const raw = await readFile(scanHistoryFile, "utf8");
    return raw
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.startsWith("#"))
      .slice(1)
      .map((line) => line.split("\t"));
  } catch {
    return [];
  }
}

async function readRaheemLeads() {
  try {
    const raw = await readFile(raheemLeadsFile, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.leads) ? parsed.leads : [];
  } catch {
    return [];
  }
}

async function readWorkspaceFiles() {
  const [applications, profile, pipeline, followUps, scanHistory, raheemLeads, runs] = await Promise.all([
    readApplications(),
    readProfile(),
    readPipeline(),
    readFollowUps(),
    readScanHistory(),
    readRaheemLeads(),
    readRuns(),
  ]);

  const jobs = [...pipeline.pending, ...pipeline.processed];
  const leads = raheemLeads.map(mapRaheemLead);
  const drafts = raheemLeads.map(mapDraftFromLead);
  const trackerApplications = applications.map((application, index) => ({
    id: application.num || String(index + 1),
    num: application.num || String(index + 1),
    date: application.date || new Date().toISOString().slice(0, 10),
    company: application.company,
    role: application.role,
    score: application.score,
    status: application.status,
    report: application.report,
  }));

  return {
    screen: NAV_ITEMS[0]?.id || "dashboard",
    sidebarOpen: false,
    search: "",
    selectedLeadId: leads[0]?.id || null,
    selectedJobId: jobs[0]?.id || null,
    selectedDraftId: drafts[0]?.id || null,
    selectedApplicationId: trackerApplications[0]?.id || null,
    pendingToast: "",
    modalOpen: false,
    composer: {
      subject: "",
      body: "",
    },
    filters: {
      auth: {
        remote: true,
        authOnly: true,
        compFloor: true,
        travel: true,
      },
    },
    dataSource: "files",
    data: {
      applications: trackerApplications,
      leads,
      jobs,
      drafts,
      settings: {
        profile: {
          name: profile?.candidate?.full_name || profile?.name || SETTINGS.profile.name,
          email: profile?.candidate?.email || profile?.email || SETTINGS.profile.email,
          timezone: profile?.candidate?.timezone || profile?.timezone || SETTINGS.profile.timezone,
          targetRoles: Array.isArray(profile?.target_roles?.primary)
            ? profile.target_roles.primary.join(", ")
            : profile?.targetRoles || SETTINGS.profile.targetRoles,
          compTarget: profile?.compensation?.target_range || profile?.compTarget || SETTINGS.profile.compTarget,
          headline: profile?.narrative?.headline || SETTINGS.profile.headline || "Career-Ops dashboard user",
        },
      },
    },
    workspace: {
      profile,
      pipeline,
      followUps,
      scanHistory,
      raheem: {
        leads: raheemLeads,
        draftCount: drafts.length,
      },
      files: {
        applications: existsSync(applicationsFile),
        profile: existsSync(profileFile),
        pipeline: existsSync(pipelineFile),
        followUps: existsSync(followUpsFile),
        scanHistory: existsSync(scanHistoryFile),
        portals: existsSync(portalsFile),
        cv: existsSync(path.join(root, "cv.md")),
        raheemWorkbook: existsSync(path.join(root, "integrations", "raheem_pipeline", "leads.xlsx")),
      },
      env: {
        composioApiKey: Boolean(process.env.COMPOSIO_API_KEY),
        composioGmailAccount: Boolean(process.env.COMPOSIO_GMAIL_CONNECTED_ACCOUNT_ID),
      },
      runs,
    },
    trackerApplications,
    dashboard: {
      metrics: [
        { label: "Tracked applications", value: String(applications.length), icon: "assignment", accent: "primary" },
        { label: "Pending URLs", value: String(pipeline.pending.length), icon: "travel_explore", accent: "neutral" },
        { label: "Raheem leads", value: String(raheemLeads.length), icon: "group", accent: "secondary" },
        { label: "Follow-up rows", value: String(followUps.length), icon: "schedule", accent: "tertiary" },
        { label: "Command runs", value: String(runs.length), icon: "terminal", accent: "neutral" },
        { label: "Composable draft", value: String(drafts.length), icon: "mail", accent: "primary" },
        { label: "Scan history rows", value: String(scanHistory.length), icon: "history", accent: "neutral" },
        { label: "Composio ready", value: process.env.COMPOSIO_API_KEY && process.env.COMPOSIO_GMAIL_CONNECTED_ACCOUNT_ID ? "Yes" : "No", icon: "hub", accent: "error" },
      ],
      actions: clone(DASHBOARD_ACTIONS),
      alerts: clone(DASHBOARD_ALERTS),
      stages: clone(PIPELINE_STAGES),
      analytics: clone(ANALYTICS),
      authRules: clone(AUTH_FILTER_RULES),
    },
  };
}

const COMMANDS = {
  scan: { label: "Run scan", script: "scan.mjs", args: [], runner: "node" },
  "scan-full": { label: "ATS sweep", script: "scan-ats-full.mjs", args: [], runner: "node" },
  pipeline: {
    label: "Process inbox",
    runner: "kilo",
    instruction:
      "Process the pending URL inbox in data/pipeline.md according to modes/pipeline.md. Evaluate each pending URL, create or update report files, append tracker entries, and move processed items into the processed section. Use reserve-report-num.mjs for numbering and release numbers after writing reports. Return a concise summary of processed, skipped, and failed URLs.",
  },
  verify: { label: "Verify tracker", script: "verify-pipeline.mjs", args: [], runner: "node" },
  merge: { label: "Merge tracker", script: "merge-tracker.mjs", args: [], runner: "node" },
  dedup: { label: "Dedup tracker", script: "dedup-tracker.mjs", args: [], runner: "node" },
  normalize: { label: "Normalize statuses", script: "normalize-statuses.mjs", args: [], runner: "node" },
  followup: { label: "Follow-up cadence", script: "followup-cadence.mjs", args: ["--summary"], runner: "node" },
  patterns: { label: "Analyze patterns", script: "analyze-patterns.mjs", args: [], runner: "node" },
  doctor: { label: "Run doctor", script: "doctor.mjs", args: ["--json"], runner: "node" },
  validatePortals: { label: "Validate portals", script: "validate-portals.mjs", args: [], runner: "node" },
  "raheem:import": { label: "Import Raheem leads", script: "integrations/raheem_pipeline/import_leads.mjs", args: [], runner: "node" },
  "raheem:discover": { label: "Discover Raheem leads", script: "integrations/raheem_pipeline/discover_leads.mjs", args: [], runner: "node" },
  "raheem:evaluate": { label: "Evaluate Raheem leads", script: "integrations/raheem_pipeline/evaluate_leads.mjs", args: [], runner: "node" },
  "raheem:outreach:dry": { label: "Preview outreach", script: "integrations/raheem_pipeline/composio_outreach.mjs", args: ["--dry-run"], runner: "node" },
  "raheem:outreach": { label: "Create Gmail drafts", script: "integrations/raheem_pipeline/composio_outreach.mjs", args: [], runner: "node" },
  "raheem:sync": { label: "Sync outreach status", script: "integrations/raheem_pipeline/sync_status.mjs", args: [], runner: "node" },
  "raheem:pipeline": { label: "Run Raheem pipeline", script: "integrations/raheem_pipeline/pipeline.mjs", args: [], runner: "node" },
};

let cachedState = null;
let cachedRuns = [];
let commandQueue = Promise.resolve();

function snapshotRun(run, patch) {
  return { ...run, ...patch };
}

async function persistRuns() {
  await writeRuns(cachedRuns);
}

async function refreshCachedRuns() {
  cachedRuns = await readRuns();
  return cachedRuns;
}

async function executeCommand(runId, commandName, extraArgs = []) {
  const command = COMMANDS[commandName];
  if (!command) {
    throw new Error(`Unknown command: ${commandName}`);
  }

  const run = cachedRuns.find((item) => item.id === runId);
  if (!run) {
    throw new Error(`Missing run: ${runId}`);
  }

  const commandLine = command.script
    ? `node ${[command.script, ...command.args, ...extraArgs.filter(Boolean)].filter(Boolean).join(" ")}`
    : "";
  const prompt = [
    command.instruction || "Run the task in this repository.",
    commandLine ? `Execute: ${commandLine}` : "",
    "Return a concise completion summary and any notable file changes.",
  ].filter(Boolean).join("\n\n");
  const args = command.runner === "kilo"
    ? [
        "run",
        "--auto",
        "--format",
        "json",
        "--dir",
        root,
        "--title",
        command.label,
        prompt,
      ]
    : [command.script, ...command.args, ...extraArgs.filter(Boolean)];

  const bin = command.runner === "kilo" ? "kilo" : process.execPath;
  const child = spawn(bin, args, {
    cwd: root,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const stdoutChunks = [];
  const stderrChunks = [];
  const append = (bucket, chunk) => {
    bucket.push(Buffer.from(chunk).toString("utf8"));
    while (bucket.join("").length > 12000) bucket.shift();
  };

  run.status = "running";
  run.startedAt = new Date().toISOString();
  await persistRuns();

  child.stdout.on("data", (chunk) => append(stdoutChunks, chunk));
  child.stderr.on("data", (chunk) => append(stderrChunks, chunk));

  return new Promise((resolve) => {
    child.on("close", async (code) => {
      run.status = code === 0 ? "completed" : "failed";
      run.finishedAt = new Date().toISOString();
      run.exitCode = code;
      run.stdout = stdoutChunks.join("").slice(-12000);
      run.stderr = stderrChunks.join("").slice(-12000);
      run.executor = command.runner;
      await persistRuns();
      resolve(run);
    });
  });
}

async function queueCommand(commandName, extraArgs = []) {
  const command = COMMANDS[commandName];
  if (!command) {
    throw new Error(`Unknown command: ${commandName}`);
  }

  const run = {
    id: shortId("run"),
    command: commandName,
    label: command.label,
    args: extraArgs,
    executor: command.runner,
    status: "queued",
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    stdout: "",
    stderr: "",
  };

  cachedRuns = [run, ...cachedRuns].slice(0, 20);
  await persistRuns();

  commandQueue = commandQueue
    .then(() => executeCommand(run.id, commandName, extraArgs))
    .catch(async (error) => {
      const current = cachedRuns.find((item) => item.id === run.id);
      if (current) {
        current.status = "failed";
        current.finishedAt = new Date().toISOString();
        current.exitCode = 1;
        current.stderr = String(error?.stack || error);
        await persistRuns();
      }
    });

  return run;
}

async function readState() {
  if (cachedState) return cachedState;
  try {
    const raw = await readFile(stateFile, "utf8");
    const parsed = JSON.parse(raw);
    cachedState = { ...buildSeedState(), ...parsed, data: { ...buildSeedState().data, ...(parsed.data || {}) } };
    return cachedState;
  } catch {
    cachedState = buildSeedState();
    return cachedState;
  }
}

async function writeState(nextState) {
  const snapshot = { ...buildSeedState(), ...nextState, data: { ...buildSeedState().data, ...(nextState.data || {}) } };
  await mkdir(path.dirname(stateFile), { recursive: true });
  await writeFile(stateFile, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  cachedState = snapshot;
  return snapshot;
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function send(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, headers);
  res.end(body);
}

async function serveFile(res, filePath) {
  const body = await readFile(filePath);
  send(res, 200, body, { "Content-Type": contentType(filePath) });
}

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);

    if (urlPath === "/api/workspace" && req.method === "GET") {
      cachedRuns = cachedRuns.length ? cachedRuns : await readRuns();
      const workspace = await readWorkspaceFiles();
      workspace.workspace.runs = cachedRuns;
      send(res, 200, JSON.stringify(workspace), jsonHeaders);
      return;
    }

    if (urlPath === "/api/runs" && req.method === "GET") {
      cachedRuns = cachedRuns.length ? cachedRuns : await readRuns();
      send(res, 200, JSON.stringify({ runs: cachedRuns }), jsonHeaders);
      return;
    }

    if (urlPath === "/api/commands" && req.method === "POST") {
      const body = await readRequestBody(req);
      const commandName = String(body?.command || "").trim();
      const args = Array.isArray(body?.args) ? body.args.map((arg) => String(arg)) : [];
      if (!COMMANDS[commandName]) {
        send(res, 400, JSON.stringify({ error: `Unknown command: ${commandName}` }), jsonHeaders);
        return;
      }
      const run = await queueCommand(commandName, args);
      send(res, 202, JSON.stringify({ run }), jsonHeaders);
      return;
    }

    if (urlPath === "/api/commands" && req.method === "GET") {
      cachedRuns = cachedRuns.length ? cachedRuns : await readRuns();
      send(res, 200, JSON.stringify({ runs: cachedRuns }), jsonHeaders);
      return;
    }

    if (urlPath === "/api/state") {
      if (req.method === "GET") {
        const state = await readState();
        send(res, 200, JSON.stringify(state), jsonHeaders);
        return;
      }

      if (req.method === "POST") {
        const body = await readRequestBody(req);
        const nextState = await writeState(body);
        send(res, 200, JSON.stringify(nextState), jsonHeaders);
        return;
      }

      send(res, 405, JSON.stringify({ error: "Method not allowed" }), jsonHeaders);
      return;
    }

    if (urlPath === "/api/applications") {
      if (req.method === "GET") {
        const applications = await readApplications();
        send(res, 200, JSON.stringify({ applications }), jsonHeaders);
        return;
      }

      if (req.method === "POST") {
        const body = await readRequestBody(req);
        const applications = Array.isArray(body?.applications) ? body.applications : [];
        const next = await writeApplications(applications);
        send(res, 200, JSON.stringify({ applications: next }), jsonHeaders);
        return;
      }

      send(res, 405, JSON.stringify({ error: "Method not allowed" }), jsonHeaders);
      return;
    }

    if (urlPath === "/api/profile") {
      if (req.method === "GET") {
        const profile = await readProfile();
        send(res, 200, JSON.stringify(profile), jsonHeaders);
        return;
      }

      if (req.method === "POST") {
        const body = await readRequestBody(req);
        const profile = await writeProfile(body);
        send(res, 200, JSON.stringify(profile), jsonHeaders);
        return;
      }

      send(res, 405, JSON.stringify({ error: "Method not allowed" }), jsonHeaders);
      return;
    }

    let filePath = path.join(root, urlPath === "/" ? "web/index.html" : urlPath.slice(1));

    try {
      const fileStat = await stat(filePath);
      if (fileStat.isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      await serveFile(res, filePath);
      return;
    } catch {
      if (urlPath.startsWith("/api/")) {
        send(res, 404, JSON.stringify({ error: "Not found" }), jsonHeaders);
        return;
      }

      await serveFile(res, path.join(root, "web/index.html"));
    }
  } catch (error) {
    send(res, 500, String(error?.stack || error), {
      "Content-Type": "text/plain; charset=utf-8",
    });
  }
});

function listen(serverInstance, desiredPort) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      serverInstance.off("listening", onListening);
      reject(error);
    };

    const onListening = () => {
      serverInstance.off("error", onError);
      const address = serverInstance.address();
      resolve(address && typeof address === "object" ? address.port : desiredPort);
    };

    serverInstance.once("error", onError);
    serverInstance.once("listening", onListening);
    serverInstance.listen(desiredPort, host);
  });
}

async function start() {
  const maxAttempts = 10;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const desiredPort = basePort + attempt;
    try {
      const actualPort = await listen(server, desiredPort);
      if (actualPort !== basePort) {
        console.log(`Port ${basePort} was busy, using ${actualPort} instead.`);
      }
      console.log(`Career-Ops web app running at http://${host}:${actualPort}`);
      return;
    } catch (error) {
      if (error?.code !== "EADDRINUSE") {
        throw error;
      }
    }
  }

  throw new Error(`Unable to bind a port starting at ${basePort}.`);
}

start().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
