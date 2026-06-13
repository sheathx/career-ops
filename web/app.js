import {
  ANALYTICS,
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
} from "./data.js";

const app = document.querySelector("#app");
const demoMessage =
  "Workspace data is empty until the CLI generates it. Use the command runner to populate the real files.";

function clone(value) {
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function uid(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function withIds(items, prefix) {
  return items.map((item) => ({ id: item.id || uid(prefix), ...clone(item) }));
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeTrackerScore(score) {
  const value = Number.parseFloat(score);
  return Number.isFinite(value) ? `${value.toFixed(1)}/5` : "0.0/5";
}

function buildTrackerRow(application, index) {
  return {
    num: String(application.num || index + 1),
    date: application.date || application.lastTouch || todayIso(),
    company: application.company || "",
    role: application.role || "",
    score: normalizeTrackerScore(application.score),
    status: application.status || "Evaluated",
    pdf: application.pdf || "❌",
    report: application.report || "—",
    notes: application.notes || "",
  };
}

function splitRoles(value) {
  return String(value || "")
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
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

function buildInitialData() {
  return {
    applications: [],
    leads: [],
    jobs: [],
    drafts: [],
    settings: clone(SETTINGS),
  };
}

function buildInitialState() {
  const data = buildInitialData();
  return {
    screen: getScreenFromHash(),
    sidebarOpen: false,
    search: "",
    dataSource: "workspace",
    trackerApplications: [],
    selectedApplicationId: data.applications[0]?.id || null,
    selectedLeadId: data.leads[0]?.id || null,
    selectedJobId: data.jobs[0]?.id || null,
    selectedDraftId: data.drafts[0]?.id || null,
    pendingToast: "",
    modalOpen: false,
    composer: {
      subject: "",
      body: "",
    },
    data,
    filters: {
      auth: {
        remote: true,
        authOnly: true,
        compFloor: true,
        travel: true,
      },
    },
  };
}

function hydrateFromWorkspace(workspace) {
  const data = buildInitialData();
  if (!workspace) {
    return buildInitialState();
  }

  const source = workspace.data || workspace;
  const applications = withIds(source.applications || data.applications, "app");
  const leads = withIds(source.leads || data.leads, "lead");
  const jobs = withIds(source.jobs || data.jobs, "job");
  const drafts = withIds(source.drafts || data.drafts, "draft");
  const settings = {
    profile: {
      ...clone(data.settings.profile),
      ...(source.settings?.profile || snapshot.settings?.profile || {}),
    },
  };

  return {
    screen: workspace.screen && NAV_ITEMS.some((item) => item.id === workspace.screen) ? workspace.screen : getScreenFromHash(),
    sidebarOpen: Boolean(workspace.sidebarOpen),
    search: "",
    dataSource: workspace.dataSource || "workspace",
    trackerApplications: workspace.trackerApplications || [],
    selectedApplicationId: workspace.selectedApplicationId || applications[0]?.id || null,
    selectedLeadId: workspace.selectedLeadId || leads[0]?.id || null,
    selectedJobId: workspace.selectedJobId || jobs[0]?.id || null,
    selectedDraftId: workspace.selectedDraftId || drafts[0]?.id || null,
    pendingToast: workspace.pendingToast || "",
    modalOpen: Boolean(workspace.modalOpen),
    composer: {
      subject: workspace.composer?.subject || "",
      body: workspace.composer?.body || "",
    },
    data: {
      applications,
      leads,
      jobs,
      drafts,
      settings,
    },
    filters: {
      auth: {
        remote: workspace.filters?.auth?.remote ?? true,
        authOnly: workspace.filters?.auth?.authOnly ?? true,
        compFloor: workspace.filters?.auth?.compFloor ?? true,
        travel: workspace.filters?.auth?.travel ?? true,
      },
    },
    workspace: workspace.workspace || null,
    runs: workspace.workspace?.runs || workspace.runs || [],
  };
}

async function saveTrackerState() {
  try {
    await fetch("/api/applications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        applications: state.data.applications.map(buildTrackerRow),
      }),
    });
  } catch {
    // Tracker writes fall back to the browser-local state snapshot.
  }
}

async function saveProfileState() {
  try {
    await fetch("/api/profile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        candidate: {
          full_name: state.data.settings.profile.name,
          email: state.data.settings.profile.email,
          timezone: state.data.settings.profile.timezone,
          location: "Remote",
        },
        target_roles: {
          primary: splitRoles(state.data.settings.profile.targetRoles),
        },
        compensation: {
          target_range: state.data.settings.profile.compTarget || "$185k - $240k",
        },
        narrative: {
          headline: state.data.settings.profile.headline || "Career-Ops dashboard user",
        },
      }),
    });
  } catch {
    // Profile writes are best-effort.
  }
}

function saveDataState() {
  void saveTrackerState();
  void saveProfileState();
}

let state = buildInitialState();

async function loadWorkspaceState() {
  const response = await fetch("/api/workspace", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Unable to load workspace state: ${response.status}`);
  }

  const workspace = await response.json();
  state = hydrateFromWorkspace(workspace);
  return state;
}

async function runCommand(command, args = []) {
  const response = await fetch("/api/commands", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ command, args }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Command failed: ${command}`);
  }

  return response.json();
}

async function refreshWorkspace() {
  const previous = {
    screen: state.screen,
    sidebarOpen: state.sidebarOpen,
    search: state.search,
    selectedApplicationId: state.selectedApplicationId,
    selectedLeadId: state.selectedLeadId,
    selectedJobId: state.selectedJobId,
    selectedDraftId: state.selectedDraftId,
    pendingToast: state.pendingToast,
    modalOpen: state.modalOpen,
    composer: clone(state.composer),
    filters: clone(state.filters),
  };
  await loadWorkspaceState();
  state.screen = previous.screen;
  state.sidebarOpen = previous.sidebarOpen;
  state.search = previous.search;
  state.selectedApplicationId = previous.selectedApplicationId;
  state.selectedLeadId = previous.selectedLeadId;
  state.selectedJobId = previous.selectedJobId;
  state.selectedDraftId = previous.selectedDraftId;
  state.pendingToast = previous.pendingToast;
  state.modalOpen = previous.modalOpen;
  state.composer = previous.composer;
  state.filters = previous.filters;
  syncContent();
  syncSidebar();
  syncSearch();
  syncOverlays();
}

async function waitForRun(runId, timeoutMs = 60000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const response = await fetch("/api/runs", { cache: "no-store" });
    if (!response.ok) {
      break;
    }
    const payload = await response.json();
    const run = (payload.runs || []).find((item) => item.id === runId);
    if (!run || !["queued", "running"].includes(run.status)) {
      return run || null;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
  }
  return null;
}

function getScreenFromHash() {
  const hash = window.location.hash.replace("#", "").trim();
  return NAV_ITEMS.some((item) => item.id === hash) ? hash : "dashboard";
}

function icon(name, fill = false) {
  return `<span class="material-symbols-outlined" style="${fill ? "font-variation-settings:'FILL' 1;" : ""}">${name}</span>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatScore(score) {
  return Number(score).toFixed(1);
}

function setHash(screen) {
  if (window.location.hash.replace("#", "") !== screen) {
    window.location.hash = screen;
  }
}

function statusClass(status) {
  const slug = status.toLowerCase().replace(/[^a-z]+/g, "-");
  if (slug.includes("interview")) return "is-interview";
  if (slug.includes("offer")) return "is-offer";
  if (slug.includes("applied")) return "is-applied";
  if (slug.includes("evaluated")) return "is-evaluated";
  if (slug.includes("reject") || slug.includes("discard")) return "is-rejected";
  if (slug.includes("skip")) return "is-skip";
  return "is-evaluated";
}

function accentClass(accent) {
  switch (accent) {
    case "primary":
      return "is-accent-primary";
    case "secondary":
      return "is-accent-secondary";
    case "tertiary":
      return "is-accent-tertiary";
    case "error":
      return "is-accent-error";
    default:
      return "";
  }
}

function toneClass(tone) {
  switch (tone) {
    case "danger":
      return "is-danger";
    case "warning":
      return "is-warning";
    case "success":
      return "is-success";
    case "primary":
      return "is-active";
    default:
      return "";
  }
}

function getDashboardMetrics() {
  const applications = state.data.applications;
  const leads = state.data.leads;
  const jobs = state.data.jobs;
  const drafts = state.data.drafts;
  const approved = applications.filter((item) => ["Interview", "Offer"].includes(item.status)).length;
  const replies = state.data.leads.filter((item) => item.message.toLowerCase().includes("reply") || item.message.toLowerCase().includes("follow")).length;
  const followUps = drafts.filter((item) => item.status !== "Approved").length;
  const risks = applications.filter((item) => Number(item.score) < 4).length;

  return [
    { label: "Total Leads", value: String(leads.length), icon: "group", accent: "primary" },
    { label: "Jobs Discovered", value: String(jobs.length), icon: "search", accent: "neutral" },
    { label: "Recommended", value: String(applications.filter((item) => Number(item.score) >= 4.5).length), icon: "star", accent: "neutral" },
    { label: "Approved", value: String(approved), icon: "check_circle", accent: "secondary" },
    { label: "Drafts Created", value: String(drafts.length), icon: "edit_document", accent: "neutral" },
    { label: "Replies", value: String(replies), icon: "chat_bubble", accent: "primary" },
    { label: "Follow-ups", value: String(followUps), icon: "schedule", accent: "tertiary" },
    { label: "Blocked / Risks", value: String(risks), icon: "warning", accent: "error" },
  ];
}

function navItemHtml(item) {
  const active = item.id === state.screen ? "is-active" : "";
  return `
    <button class="nav-item ${active}" data-nav="${item.id}" type="button">
      ${icon(item.icon, item.id === state.screen)}
      <span>${escapeHtml(item.label)}</span>
    </button>
  `;
}

function renderSidebar() {
  return `
    <aside class="sidebar ${state.sidebarOpen ? "is-open" : ""}" id="sidebar">
      <div class="sidebar__brand">
        <div class="sidebar__logo">${icon("rocket_launch", true)}</div>
        <div>
          <p class="sidebar__brand-name">Career-Ops</p>
          <p class="sidebar__brand-subtitle">AI Command Center</p>
        </div>
      </div>
      <nav class="sidebar__nav" aria-label="Primary">
        ${NAV_ITEMS.map(navItemHtml).join("")}
      </nav>
      <div class="sidebar__section">
        <button class="sidebar__cta" type="button" data-action="new-application">
          ${icon("add", true)}
          New Application
        </button>
      </div>
    </aside>
  `;
}

function renderTopbar() {
  return `
    <header class="topbar">
      <button class="icon-button icon-button--ghost mobile-toggle" id="menuToggle" type="button" aria-label="Open navigation">
        ${icon("menu")}
      </button>
      <div class="topbar__search">
        <label class="search" aria-label="Search">
          ${icon("search")}
          <input id="searchInput" type="search" placeholder="Search commands, leads, or jobs... (Cmd+K)" value="${escapeHtml(state.search)}" />
        </label>
      </div>
      <div class="topbar__actions">
        <button class="button" type="button" data-action="refresh-data">${icon("sync")} Sync Data</button>
        <button class="icon-button" type="button" aria-label="Notifications">
          ${icon("notifications")}
        </button>
        <button class="avatar" type="button" aria-label="Profile">
          RA
        </button>
      </div>
    </header>
  `;
}

function renderStatCard(metric) {
  return `
    <article class="glass-panel stat-card ${accentClass(metric.accent)}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;">
        <p class="stat-card__label">${escapeHtml(metric.label)}</p>
        <div class="stat-card__icon">${icon(metric.icon, metric.accent === "secondary")}</div>
      </div>
      <div class="stat-card__value">${escapeHtml(metric.value)}</div>
    </article>
  `;
}

function renderCommandRun(run) {
  const statusClassName =
    run.status === "completed" ? "is-success" :
    run.status === "failed" ? "is-danger" :
    run.status === "running" ? "is-active" :
    "is-warning";
  const output = (run.stdout || run.stderr || "").trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || "Waiting for output";
  return `
    <div class="alert-row">
      <div class="alert-row__left">
        <div class="alert-row__badge" style="color: var(--secondary);">${icon("terminal")}</div>
        <div>
          <div class="chip ${statusClassName}" style="margin-bottom:0.5rem;">${escapeHtml(run.label || run.command)}</div>
          <p class="alert-row__title">${escapeHtml(run.command)}</p>
          <p class="alert-row__desc">${escapeHtml(output)}</p>
          ${run.executor ? `<p class="muted tiny" style="margin-top:0.35rem;">Executor: ${escapeHtml(run.executor)}</p>` : ""}
        </div>
      </div>
      <div class="muted tiny">${escapeHtml(run.status)}</div>
    </div>
  `;
}

function renderDashboard() {
  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Overview</h1>
          <p>Command center status as of today. Backed by <code>data/applications.md</code>, <code>data/pipeline.md</code>, and the Raheem pipeline files when they exist.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${icon("auto_awesome", true)} Live shell</span>
          <span class="chip">${icon("calendar_month")} Today</span>
          <span class="chip">${icon("sync")} Ready</span>
        </div>
      </header>

      <section class="section-grid grid-4">
        ${getDashboardMetrics().map(renderStatCard).join("")}
      </section>

      <section class="glass-panel glass-panel--compact" style="padding:1.25rem;">
        <div class="glass-panel__header">
          <div>
            <h3 class="panel-title">Lead Pipeline Conversion</h3>
            <p class="panel-subtitle">Shared shell styling carried across the full app.</p>
          </div>
          <button class="icon-button" type="button" aria-label="More options">${icon("more_horiz")}</button>
        </div>
        <div class="chart" aria-label="Pipeline conversion chart">
          ${PIPELINE_STAGES.map((stage) => `
            <div class="chart__col">
              <div class="chart__bar ${stage.tone === "primary" ? "is-primary" : stage.tone === "success" ? "is-secondary" : stage.tone === "tertiary" ? "is-tertiary" : ""}" style="height:${stage.count * 3.2}px"></div>
              <div class="chart__label">${escapeHtml(stage.title)}</div>
            </div>
          `).join("")}
        </div>
      </section>

      <section class="section-grid grid-auto-2">
        <article class="glass-panel glass-panel--compact" style="padding:1.25rem;">
          <div class="glass-panel__header">
            <h3 class="panel-title">${icon("bolt", true)} Today's Actions</h3>
            <button class="button is-muted" type="button">View All</button>
          </div>
          <div class="stack">
            ${DASHBOARD_ACTIONS.map(
              (action) => `
                <div class="action-row">
                  <div class="action-row__left">
                    <div class="action-row__badge" style="color: var(--${action.accent === "primary" ? "primary" : action.accent === "secondary" ? "secondary" : action.accent === "tertiary" ? "tertiary" : "text-muted"});">
                      ${icon(action.icon)}
                    </div>
                    <div>
                      <p class="action-row__title">${escapeHtml(action.title)}</p>
                      <p class="action-row__desc">${escapeHtml(action.description)}</p>
                    </div>
                  </div>
                  <button class="action-row__button ${action.actionClass}" type="button" data-action="${action.action === "Review" ? "go-jobs" : action.action === "Approve All" ? "go-drafts" : "go-outreach"}">${escapeHtml(action.action)}</button>
                </div>
              `
            ).join("")}
          </div>
        </article>

        <article class="glass-panel glass-panel--compact" style="padding:1.25rem;">
          <div class="glass-panel__header">
            <h3 class="panel-title">${icon("warning", true)} Attention Needed</h3>
          </div>
          <div class="stack">
            ${DASHBOARD_ALERTS.map(
              (alert) => `
                <div class="alert-row">
                  <div class="alert-row__left">
                    <div class="alert-row__badge" style="color: var(--${alert.tone === "danger" ? "error" : "tertiary"});">${icon(alert.tone === "danger" ? "error" : "priority_high")}</div>
                    <div>
                      <div class="chip ${toneClass(alert.tone)}" style="margin-bottom:0.55rem;">${escapeHtml(alert.label)}</div>
                      <p class="alert-row__title">${escapeHtml(alert.title)}</p>
                      <p class="alert-row__desc">${escapeHtml(alert.description)}</p>
                    </div>
                  </div>
                  <div class="muted tiny">${escapeHtml(alert.time)}</div>
                </div>
              `
            ).join("")}
          </div>
        </article>

        <article class="glass-panel glass-panel--compact" style="padding:1.25rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">${icon("terminal", true)} Live Commands</h3>
              <p class="panel-subtitle">Most buttons run direct CLI/API workflows. <code>Process inbox</code> is the Kilo-backed agent step.</p>
            </div>
            <div class="chip-row">
              <span class="chip ${state.workspace?.env?.composioApiKey && state.workspace?.env?.composioGmailAccount ? "is-success" : "is-warning"}">
                ${icon("hub")} Composio ${state.workspace?.env?.composioApiKey && state.workspace?.env?.composioGmailAccount ? "ready" : "needs env"}
              </span>
            </div>
          </div>
          <div class="toolbar" style="margin-bottom:0.85rem;flex-wrap:wrap;">
            <button class="button is-primary" type="button" data-command="scan">${icon("travel_explore", true)} Run scan</button>
            <button class="button" type="button" data-command="scan-full">${icon("public")} ATS sweep</button>
            <button class="button" type="button" data-command="pipeline">${icon("inbox")} Process inbox</button>
            <button class="button" type="button" data-command="verify">${icon("verified")} Verify tracker</button>
            <button class="button" type="button" data-command="merge">${icon("call_merge")} Merge tracker</button>
            <button class="button" type="button" data-command="dedup">${icon("content_copy")} Dedup tracker</button>
            <button class="button" type="button" data-command="normalize">${icon("rule")} Normalize statuses</button>
            <button class="button" type="button" data-command="followup">${icon("schedule")} Follow-up cadence</button>
            <button class="button" type="button" data-command="patterns">${icon("insights")} Analyze patterns</button>
            <button class="button" type="button" data-command="doctor">${icon("medical_services")} Run doctor</button>
            <button class="button" type="button" data-command="validatePortals">${icon("fact_check")} Validate portals</button>
            <button class="button" type="button" data-command="raheem:import">${icon("upload_file")} Import leads</button>
            <button class="button" type="button" data-command="raheem:discover">${icon("search")} Discover leads</button>
            <button class="button" type="button" data-command="raheem:evaluate">${icon("psychology")} Evaluate leads</button>
            <button class="button" type="button" data-command="raheem:pipeline">${icon("campaign")} Run Raheem pipeline</button>
            <button class="button" type="button" data-command="raheem:outreach:dry">${icon("visibility")} Preview outreach</button>
            <button class="button" type="button" data-command="raheem:outreach">${icon("forward_to_inbox")} Create Gmail drafts</button>
            <button class="button" type="button" data-command="raheem:sync">${icon("sync_alt")} Sync outreach status</button>
          </div>
          <div class="stack">
            ${(state.runs || []).slice(0, 5).map(renderCommandRun).join("") || `<p class="bottom-note">No command runs yet. Launch a scan or pipeline job to populate this panel.</p>`}
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderStageCard(stage) {
  return `
    <article class="glass-panel column-card">
      <div class="column-card__heading">
        <div>
          <h3 class="panel-title">${escapeHtml(stage.title)}</h3>
          <p class="panel-subtitle">${stage.count} active cards</p>
        </div>
        <span class="chip ${stage.tone === "primary" ? "is-active" : stage.tone === "success" ? "is-success" : stage.tone === "tertiary" ? "is-warning" : ""}">Stage</span>
      </div>
      ${stage.cards
        .map(
          (card) => `
            <div class="lead-card">
              <div class="lead-card__top">
                <div>
                  <p class="lead-card__title">${escapeHtml(card.company)}</p>
                  <p class="muted tiny">${escapeHtml(card.role)}</p>
                </div>
                <span class="chip is-active">${escapeHtml(card.score)}</span>
              </div>
              <div class="chip-row">
                <span class="chip">${escapeHtml(card.due)}</span>
              </div>
            </div>
          `
        )
        .join("")}
    </article>
  `;
}

function renderLeads() {
  const leads = state.data.leads;
  const filtered = leads.filter((lead) => {
    const haystack = `${lead.name} ${lead.role} ${lead.company} ${lead.message} ${lead.context.join(" ")}`.toLowerCase();
    return haystack.includes(state.search.toLowerCase());
  });
  const selectedLead = filtered.find((lead) => lead.id === state.selectedLeadId) || filtered[0] || leads[0];

  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Leads Pipeline</h1>
          <p>Qualification, prioritization, and outreach prep. Same shell, denser content.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${filtered.length} visible</span>
          <span class="chip">${leads.length} total leads</span>
          <span class="chip">${icon("filter_alt")} Priority first</span>
        </div>
      </header>

      <section class="section-grid grid-4">
        ${[
          ["Warm Leads", "18", "primary"],
          ["Requests Pending", "7", "secondary"],
          ["New Signals", "24", "tertiary"],
          ["Needs Review", "5", "error"],
        ]
          .map(
            ([label, value, accent]) => `
              <article class="glass-panel stat-card ${accentClass(accent)}" style="min-height:100px;">
                <p class="stat-card__label">${label}</p>
                <div class="stat-card__value">${value}</div>
              </article>
            `
          )
          .join("")}
      </section>

      <section class="pipeline-grid">
        ${PIPELINE_STAGES.map(renderStageCard).join("")}
      </section>

      <section class="glass-panel glass-panel--compact" style="padding:1.25rem;">
        <div class="glass-panel__header">
          <div>
            <h3 class="panel-title">Lead detail cards</h3>
            <p class="panel-subtitle">Signal-rich outreach context from the stitched design language.</p>
          </div>
          <div class="chip-row">
            <span class="chip is-active">${icon("groups", true)} Relationship score</span>
            <span class="chip">${icon("bolt")} Fast lane</span>
          </div>
        </div>
        <div class="section-grid grid-auto-2" style="margin-top:1rem;">
          <div class="stack">
            ${filtered
              .map(
                (lead) => `
                  <button class="lead-card ${lead.id === selectedLead?.id ? "is-active" : ""}" data-select="lead" data-id="${escapeHtml(lead.id)}" type="button" style="text-align:left;width:100%;">
                    <div class="lead-card__top">
                      <div style="display:flex;gap:0.85rem;align-items:flex-start;">
                        <div class="avatar" style="width:3rem;height:3rem;">${escapeHtml(lead.initials)}</div>
                        <div>
                          <p class="lead-card__title">${escapeHtml(lead.name)}</p>
                          <p class="muted tiny">${escapeHtml(lead.role)} · ${escapeHtml(lead.company)}</p>
                        </div>
                      </div>
                      <span class="chip ${lead.tone === "primary" ? "is-active" : lead.tone === "success" ? "is-success" : lead.tone === "tertiary" ? "is-warning" : ""}">${escapeHtml(lead.company)}</span>
                    </div>
                    <div class="chip-row">
                      ${lead.context.map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join("")}
                    </div>
                    <p class="bottom-note">${escapeHtml(lead.message)}</p>
                  </button>
                `
              )
              .join("")}
          </div>

          <article class="settings-card">
            <div class="glass-panel__header">
              <div>
                <h3 class="panel-title">${escapeHtml(selectedLead?.name || "Lead")}</h3>
                <p class="panel-subtitle">${escapeHtml(selectedLead?.role || "")} · ${escapeHtml(selectedLead?.company || "")}</p>
              </div>
              <button class="button is-primary" type="button" data-action="compose-from-lead">Generate Draft</button>
            </div>
            <div class="field">
              <label>Message note</label>
              <textarea data-field="lead-message" data-id="${escapeHtml(selectedLead?.id || "")}">${escapeHtml(selectedLead?.message || "")}</textarea>
            </div>
            <div class="chip-row">
              ${selectedLead?.context.map((item) => `<span class="chip is-active">${escapeHtml(item)}</span>`).join("") || ""}
            </div>
          </article>
        </div>
      </section>
    </section>
  `;
}

function renderApplications() {
  const applications = state.data.applications;
  const filtered = applications.filter((row) => {
    const haystack = `${row.company} ${row.role} ${row.status} ${row.location} ${row.notes} ${row.nextStep}`.toLowerCase();
    return haystack.includes(state.search.toLowerCase());
  });
  const selected = filtered.find((row) => row.id === state.selectedApplicationId) || filtered[0] || applications[0];

  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Job Applications</h1>
          <p>Review status, scores, and next actions across the tracker. Built to stay readable on smaller screens.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${filtered.length} visible</span>
          <span class="chip">${applications.length} tracked</span>
          <span class="chip">${icon("receipt_long")} Pipeline ready</span>
        </div>
      </header>

      <section class="split-layout">
        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Tracker table</h3>
              <p class="panel-subtitle">Score-led application review with canonical status chips.</p>
              <p class="panel-subtitle">Loaded from <code>data/applications.md</code> and written back through the API.</p>
            </div>
            <div class="toolbar__group">
              <button class="button is-muted" type="button" data-action="refresh-data">Sync data</button>
              <button class="button is-muted" type="button" data-action="new-application">New application</button>
              <button class="button is-muted" type="button" data-command="merge">Merge tracker</button>
              <button class="button is-muted" type="button" data-command="verify">Verify tracker</button>
            </div>
          </div>
          <table class="table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Role</th>
                <th>Score</th>
                <th>Status</th>
                <th>Next step</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (row) => `
                    <tr data-select="application" data-id="${escapeHtml(row.id)}" style="cursor:pointer;${row.id === selected?.id ? "background:rgba(173,198,255,0.06);" : ""}">
                      <td>
                        <strong>${escapeHtml(row.company)}</strong>
                        <div class="muted tiny">${escapeHtml(row.location)}</div>
                      </td>
                      <td>${escapeHtml(row.role)}</td>
                      <td><strong>${formatScore(row.score)}/5</strong></td>
                      <td><span class="status-pill ${statusClass(row.status)}">${escapeHtml(row.status)}</span></td>
                      <td class="muted">${escapeHtml(row.nextStep)}</td>
                    </tr>
                  `
                )
                .join("")}
            </tbody>
          </table>
        </article>

        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Application detail</h3>
              <p class="panel-subtitle">Selected row stays consistent with the top-level shell.</p>
            </div>
          </div>
          <div class="settings-card">
            <div class="screen-shell__hero" style="align-items:center;">
              <div>
                <h2 style="font-size:1.35rem;">${escapeHtml(selected?.company || "No application selected")}</h2>
                <p>${escapeHtml(selected?.role || "Click a row to inspect")}</p>
              </div>
              ${selected ? `<span class="status-pill ${statusClass(selected.status)}">${escapeHtml(selected.status)}</span>` : ""}
            </div>
            <div class="stack" style="margin-top:1rem;">
              <div class="field">
                <label>Company</label>
                <input data-field="application-company" data-id="${escapeHtml(selected?.id || "")}" value="${escapeHtml(selected?.company || "")}" />
              </div>
              <div class="field">
                <label>Role</label>
                <input data-field="application-role" data-id="${escapeHtml(selected?.id || "")}" value="${escapeHtml(selected?.role || "")}" />
              </div>
              <div class="field">
                <label>Status</label>
                <select data-field="application-status" data-id="${escapeHtml(selected?.id || "")}" class="glass-input">
                  ${["Evaluated","Applied","Responded","Interview","Offer","Rejected","Discarded","SKIP"].map((status) => `<option value="${status}" ${selected?.status === status ? "selected" : ""}>${status}</option>`).join("")}
                </select>
              </div>
              <div class="field">
                <label>Score</label>
                <input data-field="application-score" data-id="${escapeHtml(selected?.id || "")}" type="number" min="0" max="5" step="0.1" value="${selected ? selected.score : 0}" />
              </div>
              <div class="field">
                <label>Notes</label>
                <textarea data-field="application-notes" data-id="${escapeHtml(selected?.id || "")}">${escapeHtml(selected?.notes || "")}</textarea>
              </div>
              <div class="chip-row">
                <span class="chip is-active">${escapeHtml(selected?.location || "")}</span>
                <span class="chip">${escapeHtml(selected ? `${formatScore(selected.score)}/5` : "0/5")}</span>
                <span class="chip">${escapeHtml(selected?.lastTouch || "")}</span>
              </div>
            </div>
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderOutreach() {
  const lead = state.data.leads.find((item) => item.id === state.selectedLeadId) || state.data.leads[0];
  const selectedJob = state.data.jobs.find((item) => item.id === state.selectedJobId) || state.data.jobs[0];
  const defaultSubject = selectedJob ? `${selectedJob.company} / ${selectedJob.title}` : "Outreach draft";
  const defaultBody = lead
    ? `Hi ${lead.name},\n\nI noticed your work at ${lead.company} and wanted to reach out because ${lead.message.toLowerCase()}\n\nWould you be open to a quick chat next week?\n\nBest,\n[Your Name]`
    : "Select a lead to generate a draft.";
  const draftSubject = state.composer.subject || defaultSubject;
  const draftBody = state.composer.body || defaultBody;

  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>AI Outreach</h1>
          <p>Context-rich drafting tuned for referrals, follow-ups, and recruiter outreach. Gmail draft creation is launched by the CLI.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${icon("send", true)} Draft mode</span>
          <span class="chip">${icon("shield")} Never auto-send</span>
          <span class="chip">${icon("auto_awesome")} AI assisted</span>
          <span class="chip ${state.workspace?.env?.composioApiKey && state.workspace?.env?.composioGmailAccount ? "is-success" : "is-warning"}">
            ${icon("hub")} ${state.workspace?.env?.composioApiKey && state.workspace?.env?.composioGmailAccount ? "Composio ready" : "Composio env missing"}
          </span>
        </div>
      </header>

      <section class="split-layout">
        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="stack">
            <div class="settings-card">
              <div class="glass-panel__header">
                <div style="display:flex;gap:0.85rem;align-items:center;">
                  <div class="avatar" style="width:3rem;height:3rem;">${escapeHtml(lead?.initials || "RA")}</div>
                  <div>
                    <h3>${escapeHtml(lead?.name || "Lead selected from the pipeline")}</h3>
                    <p>${escapeHtml(lead?.role || "")} ${lead ? `· ${escapeHtml(lead.company)}` : ""}</p>
                  </div>
                </div>
              </div>
              <div class="chip-row">
                ${(lead?.context || []).map((item) => `<span class="chip is-active">${escapeHtml(item)}</span>`).join("")}
              </div>
            </div>

            <div class="settings-card">
              <h3>Outreach Strategy</h3>
              <p>Referral Request, direct follow-up, networking coffee, or recruiter outreach.</p>
              <div class="stack">
                <label class="toggle"><span>Referral Request</span><span class="switch is-on"></span></label>
                <label class="toggle"><span>Direct App Follow-up</span><span class="switch"></span></label>
                <label class="toggle"><span>Networking Coffee</span><span class="switch"></span></label>
                <label class="toggle"><span>Recruiter Outreach</span><span class="switch"></span></label>
              </div>
            </div>

            <div class="settings-card">
              <h3>Voice &amp; Tone</h3>
              <div class="chip-row" style="margin-top:0.9rem;">
                <span class="chip is-active">${icon("stylus")} Concise</span>
                <span class="chip">Professional</span>
                <span class="chip">Direct</span>
                <span class="chip">Warm</span>
              </div>
            </div>
          </div>
        </article>

        <article class="glass-panel glass-panel--compact editor" style="padding:1.15rem;">
          <div class="toolbar">
            <div class="chip-row">
              <span class="chip is-active">${icon("mail", true)} Email Draft</span>
              <span class="chip">${icon("chat")} LinkedIn / DM</span>
            </div>
            <button class="button is-muted" type="button" data-action="edit-draft">Edit manually</button>
          </div>

          <div class="field">
            <label for="subject">Subject Line</label>
            <input id="subject" data-field="outreach-subject" type="text" value="${escapeHtml(draftSubject)}" />
          </div>

          <div class="field" style="flex:1;">
            <div class="toolbar">
              <label for="message">Message Body</label>
              <button class="button is-muted" type="button" data-action="regenerate-draft">${icon("sync")} Regenerate</button>
            </div>
            <textarea id="message" data-field="outreach-body">${escapeHtml(draftBody)}</textarea>
          </div>

          <div class="bottom-note">
            Emails are created as drafts by default. Nothing is sent without explicit approval.
          </div>

          <div class="toolbar">
            <button class="button is-muted" type="button" data-action="save-draft">Save Draft</button>
            <div class="toolbar__group">
              <button class="button" type="button" data-command="raheem:outreach:dry">${icon("visibility")} Preview outreach</button>
              <button class="button" type="button" data-command="raheem:outreach">${icon("forward_to_inbox")} Create Gmail drafts</button>
              <button class="button is-primary" type="button" data-action="approve-draft">${icon("check_circle", true)} Mark Approved</button>
            </div>
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderDrafts() {
  const drafts = state.data.drafts;
  const filtered = drafts.filter((draft) => {
    const haystack = `${draft.subject} ${draft.audience} ${draft.preview} ${draft.status}`.toLowerCase();
    return haystack.includes(state.search.toLowerCase());
  });
  const selected = filtered.find((draft) => draft.id === state.selectedDraftId) || filtered[0] || drafts[0];

  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Gmail Drafts</h1>
          <p>Review outbound messages with the same command-center tone and pacing.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${filtered.length} visible</span>
          <span class="chip">${drafts.length} drafts</span>
          <span class="chip">${icon("mail")} Draft-first</span>
        </div>
      </header>

      <section class="split-drafts">
        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Draft queue</h3>
              <p class="panel-subtitle">The list mirrors the density of the stitched surfaces.</p>
              <p class="panel-subtitle">Double-click a draft card to open it in the editor.</p>
            </div>
          </div>
          <div class="draft-list">
            ${filtered
              .map(
                (draft, index) => `
                  <button class="draft-item ${draft.id === selected?.id ? "is-active" : ""}" data-select="draft" data-id="${escapeHtml(draft.id)}" type="button" style="text-align:left;">
                    <div class="toolbar" style="margin-bottom:0.35rem;">
                      <strong>${escapeHtml(draft.subject)}</strong>
                      <span class="status-pill ${draft.status === "Approved" ? "is-applied" : draft.status === "Pending" ? "is-interview" : "is-evaluated"}">${escapeHtml(draft.status)}</span>
                    </div>
                    <div class="muted tiny">${escapeHtml(draft.audience)}</div>
                  </button>
                `
              )
              .join("")}
          </div>
        </article>

        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Draft preview</h3>
              <p class="panel-subtitle">Use the same shell language to keep the app coherent.</p>
            </div>
          </div>
          <div class="settings-card">
            <div class="toolbar" style="margin-bottom:0.75rem;">
              <div>
                <h3>${escapeHtml(selected?.subject || "Select a draft")}</h3>
                <p>${escapeHtml(selected?.audience || "")}</p>
              </div>
              ${selected ? `<span class="status-pill ${selected.status === "Approved" ? "is-applied" : selected.status === "Pending" ? "is-interview" : "is-evaluated"}">${escapeHtml(selected.status)}</span>` : ""}
            </div>
            <div class="field">
              <label>Subject</label>
              <input data-field="draft-subject" data-id="${escapeHtml(selected?.id || "")}" type="text" value="${escapeHtml(selected?.subject || "")}" />
            </div>
            <div class="field">
              <label>Body</label>
              <textarea data-field="draft-preview" data-id="${escapeHtml(selected?.id || "")}">${escapeHtml(selected?.preview || "")}</textarea>
            </div>
            <div class="chip-row" style="margin-top:1rem;">
              <span class="chip is-active">${icon("sync")} Refresh</span>
              <span class="chip">${icon("edit")} Edit</span>
              <span class="chip">${icon("visibility")} Preview</span>
            </div>
          </div>
          <div class="stack" style="margin-top:1rem;">
            <div class="toggle"><span>Sent from Gmail Drafts</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>Awaiting approval</span><button class="button is-primary" type="button" data-action="approve-draft">Approve</button></div>
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderJobs() {
  const jobs = state.data.jobs;
  const filtered = jobs.filter((job) => {
    const haystack = `${job.title} ${job.company} ${job.location} ${job.salary} ${job.status} ${job.tags.join(" ")}`.toLowerCase();
    return haystack.includes(state.search.toLowerCase());
  });

  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Discovered Jobs</h1>
          <p>Surface the actual pipeline inbox and discovery results produced by <code>scan.mjs</code>.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${filtered.length} visible</span>
          <span class="chip">${jobs.length} jobs</span>
          <span class="chip">${icon("travel_explore")} Auto-scanned</span>
        </div>
      </header>

      <section class="toolbar">
        <div class="toolbar__group">
          <span class="chip is-active">${icon("filter_alt", true)} Top matches</span>
          <span class="chip">Remote</span>
          <span class="chip">High comp</span>
          <span class="chip">AI / Product</span>
        </div>
        <div class="toolbar__group">
          <button class="button is-muted" type="button" data-command="scan">${icon("travel_explore")} Run scan</button>
          <button class="button is-muted" type="button" data-command="scan-full">${icon("public")} ATS sweep</button>
        </div>
      </section>

      <section class="section-grid grid-2">
        ${filtered
          .map(
            (job) => `
              <button class="job-card" data-select="job" data-id="${escapeHtml(job.id)}" type="button" style="text-align:left;">
                <div class="job-card__top">
                  <div>
                    <p class="job-card__title">${escapeHtml(job.title)}</p>
                    <p class="muted tiny">${escapeHtml(job.company)} · ${escapeHtml(job.location)}</p>
                  </div>
                  <span class="status-pill is-evaluated">${escapeHtml(job.status)}</span>
                </div>
                <div class="toolbar">
                  <strong>${escapeHtml(job.salary)}</strong>
                  <span class="chip is-active">Match ${escapeHtml(job.match)}</span>
                </div>
                <div class="chip-row">
                  ${job.tags.map((tag) => `<span class="chip">${escapeHtml(tag)}</span>`).join("")}
                </div>
                <div class="toolbar">
                  <span class="button is-muted" role="presentation">Save</span>
                  <span class="button is-primary" role="presentation">${icon("open_in_new", true)} Review</span>
                </div>
              </button>
            `
          )
          .join("")}
      </section>
    </section>
  `;
}

function renderAuthFilter() {
  const authState = state.filters.auth;
  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Authorization Filter</h1>
          <p>Screen roles against work authorization, location, and fit rules before they enter the pipeline.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${icon("security", true)} Gate on</span>
          <span class="chip">${icon("checklist")} Rules first</span>
        </div>
      </header>

      <section class="section-grid grid-3">
        ${AUTH_FILTER_RULES.map(
          (rule) => `
            <article class="filter-card">
              <div class="toolbar" style="margin-bottom:0.6rem;">
                <strong>${escapeHtml(rule.name)}</strong>
                <span class="chip ${toneClass(rule.tone)}">${escapeHtml(rule.value)}</span>
              </div>
              <p class="bottom-note">Use this rule to short-circuit low-fit roles before the evaluator spends time on them.</p>
            </article>
          `
        ).join("")}
      </section>

      <section class="split-layout">
        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Flagged jobs</h3>
              <p class="panel-subtitle">Low-confidence roles are surfaced with clear reasons.</p>
            </div>
          </div>
          <div class="stack">
            ${[
              {
                label: "Work authorization mismatch",
                title: "Enterprise AI PM at FintechCo",
                note: "Requires sponsorship and full-time on-site presence.",
                tone: "danger",
              },
              {
                label: "Comp floor shortfall",
                title: "Growth PM at StartupCo",
                note: "Target comp falls below the stated floor.",
                tone: "warning",
              },
              {
                label: "Strong fit",
                title: "Applied AI Lead at Vercel",
                note: "Remote-friendly and stack-aligned.",
                tone: "success",
              },
            ]
              .map(
                (item) => `
                  <div class="alert-row">
                    <div class="alert-row__left">
                      <div class="alert-row__badge" style="color: var(--${item.tone === "success" ? "secondary" : item.tone === "warning" ? "tertiary" : "error"});">
                        ${icon(item.tone === "success" ? "verified" : item.tone === "warning" ? "priority_high" : "block")}
                      </div>
                      <div>
                        <div class="chip ${toneClass(item.tone)}" style="margin-bottom:0.5rem;">${escapeHtml(item.label)}</div>
                        <p class="alert-row__title">${escapeHtml(item.title)}</p>
                        <p class="alert-row__desc">${escapeHtml(item.note)}</p>
                      </div>
                    </div>
                  </div>
                `
              )
              .join("")}
          </div>
        </article>

        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Policy summary</h3>
              <p class="panel-subtitle">These controls keep the pipeline focused on real-fit roles.</p>
            </div>
          </div>
          <div class="settings-card">
            <div class="stack">
              <button class="toggle" data-action="toggle-filter" data-filter="compFloor" type="button"><span>Require salary floor</span><span class="switch ${authState.compFloor ? "is-on" : ""}"></span></button>
              <button class="toggle" data-action="toggle-filter" data-filter="authOnly" type="button"><span>Reject sponsorship-only roles</span><span class="switch ${authState.authOnly ? "is-on" : ""}"></span></button>
              <button class="toggle" data-action="toggle-filter" data-filter="remote" type="button"><span>Prefer remote roles</span><span class="switch ${authState.remote ? "is-on" : ""}"></span></button>
              <button class="toggle" data-action="toggle-filter" data-filter="travel" type="button"><span>Flag heavy travel</span><span class="switch ${authState.travel ? "is-on" : ""}"></span></button>
            </div>
            <p class="bottom-note" style="margin-top:1rem;">The layout mirrors the command-center shell, so every controls surface reads as part of the same product.</p>
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderAnalytics() {
  const applications = state.data.applications;
  const drafted = state.data.drafts.length;
  const approved = applications.filter((item) => ["Interview", "Offer"].includes(item.status)).length;
  const replyRate = applications.length ? Math.round((drafted / applications.length) * 100) : 0;
  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Career-Ops Analytics</h1>
          <p>Progress, cadence, and conversion signals laid out with the same glassy density as the command center.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${icon("leaderboard", true)} Trend view</span>
          <span class="chip">${icon("update")} Daily refresh</span>
        </div>
      </header>

      <section class="section-grid grid-4">
        ${[
          ["Reply rate", `${replyRate}%`, "primary"],
          ["Approved rate", `${applications.length ? ((approved / applications.length) * 100).toFixed(1) : "0.0"}%`, "secondary"],
          ["Follow-up SLA", "1.9d", "tertiary"],
          ["Risk flags", String(applications.filter((item) => Number(item.score) < 4).length), "error"],
        ]
          .map(
            ([label, value, accent]) => `
              <article class="glass-panel stat-card ${accentClass(accent)}" style="min-height:100px;">
                <p class="stat-card__label">${label}</p>
                <div class="stat-card__value">${value}</div>
              </article>
            `
          )
          .join("")}
      </section>

      <section class="section-grid grid-auto-2">
        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Conversion funnel</h3>
              <p class="panel-subtitle">Flow chart rebuilt to fit the same screen system.</p>
            </div>
          </div>
          <div class="stack">
            ${ANALYTICS.funnel
              .map(
                (item) => `
                  <div class="toggle" style="align-items:center;">
                    <div>
                      <strong>${escapeHtml(item.label)}</strong>
                      <div class="muted tiny">${escapeHtml(item.value)} total</div>
                    </div>
                    <div style="flex:1;max-width:16rem;margin-left:1rem;height:0.7rem;border-radius:999px;background:rgba(54,57,65,.4);overflow:hidden;">
                      <div class="chart__bar ${item.tone === "primary" ? "is-primary" : item.tone === "success" ? "is-secondary" : item.tone === "tertiary" ? "is-tertiary" : ""}" style="height:100%;width:${item.bar}%;border-radius:999px;"></div>
                    </div>
                  </div>
                `
              )
              .join("")}
          </div>
        </article>

        <article class="glass-panel glass-panel--compact" style="padding:1.15rem;">
          <div class="glass-panel__header">
            <div>
              <h3 class="panel-title">Cadence trend</h3>
              <p class="panel-subtitle">Simple weekly activity trend to keep the UI responsive and legible.</p>
            </div>
          </div>
          <div class="chart" style="height:220px;">
            ${ANALYTICS.cadence.map((item, index) => `
              <div class="chart__col">
                <div class="chart__bar ${index % 2 ? "is-secondary" : "is-primary"}" style="height:${item.value * 1.6}px"></div>
                <div class="chart__label">${escapeHtml(item.label)}</div>
              </div>
            `).join("")}
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderSettings() {
  const profile = state.data.settings.profile;
  return `
    <section class="screen-shell">
      <header class="screen-shell__hero page-header">
        <div>
          <h1>Career-Ops Settings</h1>
          <p>Profile, notifications, and targeting controls backed by <code>config/profile.yml</code> and the CLI.</p>
        </div>
        <div class="chip-row">
          <span class="chip is-active">${icon("settings", true)} Configured</span>
          <span class="chip">${icon("palette")} Design system aligned</span>
          <span class="chip">${icon("description")} CV ${state.workspace?.files?.cv ? "present" : "missing"}</span>
        </div>
      </header>

      <section class="settings-grid">
        <article class="glass-panel settings-card">
          <h3>Profile</h3>
          <p>Personalization data that would feed matching, outreach, and scoring.</p>
          <div class="stack">
            <div class="field">
              <label for="name">Full name</label>
              <input id="name" data-field="profile-name" type="text" value="${escapeHtml(profile.name)}" />
            </div>
            <div class="field">
              <label for="email">Email</label>
              <input id="email" data-field="profile-email" type="email" value="${escapeHtml(profile.email)}" />
            </div>
            <div class="field">
              <label for="timezone">Timezone</label>
              <input id="timezone" data-field="profile-timezone" type="text" value="${escapeHtml(profile.timezone)}" />
            </div>
          </div>
        </article>

        <article class="glass-panel settings-card">
          <h3>Target roles</h3>
          <p>Role targeting stays editable without changing the shared shell.</p>
          <div class="stack">
            <div class="field">
              <label for="roles">Primary roles</label>
              <textarea id="roles" data-field="profile-targetRoles" class="glass-input">${escapeHtml(profile.targetRoles)}</textarea>
            </div>
            <div class="field">
              <label>Comp target</label>
              <input data-field="profile-comp" type="text" value="${escapeHtml(profile.compTarget || "$185k - $240k")}" />
            </div>
          </div>
        </article>

        <article class="glass-panel settings-card">
          <h3>Notifications</h3>
          <p>Choose what surfaces in the command center.</p>
          <div class="stack">
            <div class="toggle"><span>New matching roles</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>Application status updates</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>Outreach approvals</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>Follow-up reminders</span><span class="switch is-on"></span></div>
          </div>
        </article>

        <article class="glass-panel settings-card">
          <h3>Search policy</h3>
          <p>Keep the filter rules tight so the app remains quality-first.</p>
          <div class="stack">
            <div class="toggle"><span>Remote preferred</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>US work authorization only</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>Ignore low-comp roles</span><span class="switch is-on"></span></div>
            <div class="toggle"><span>Prioritize AI and systems work</span><span class="switch is-on"></span></div>
          </div>
        </article>
      </section>
    </section>
  `;
}

function renderScreen() {
  switch (state.screen) {
    case "dashboard":
      return renderDashboard();
    case "leads":
      return renderLeads();
    case "jobs":
      return renderJobs();
    case "auth":
      return renderAuthFilter();
    case "outreach":
      return renderOutreach();
    case "drafts":
      return renderDrafts();
    case "applications":
      return renderApplications();
    case "analytics":
      return renderAnalytics();
    case "settings":
      return renderSettings();
    default:
      return renderDashboard();
  }
}

function mount() {
  app.innerHTML = `
    <div class="ambient-glow" aria-hidden="true"></div>
    <div class="app-shell">
      ${renderSidebar()}
      <div class="main">
        ${renderTopbar()}
        <main class="content">
          <div class="content__inner" id="screenContent"></div>
        </main>
      </div>
    </div>
    <div id="scrim" class="${state.sidebarOpen ? "" : "hidden"}" style="position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:40;"></div>
    <div id="toastHost"></div>
    <div id="modalHost"></div>
  `;

  syncContent();
  syncSidebar();
  syncSearch();
  syncOverlays();
  bindEvents();
}

function syncSidebar() {
  const sidebar = document.querySelector("#sidebar");
  const scrim = document.querySelector("#scrim");
  if (sidebar) sidebar.classList.toggle("is-open", state.sidebarOpen);
  if (scrim) scrim.classList.toggle("hidden", !state.sidebarOpen);
  document.querySelectorAll("[data-nav]").forEach((item) => {
    item.classList.toggle("is-active", item.dataset.nav === state.screen);
  });
}

function syncSearch() {
  const search = document.querySelector("#searchInput");
  if (search && search.value !== state.search) {
    search.value = state.search;
  }
}

function syncContent() {
  const screenContent = document.querySelector("#screenContent");
  if (screenContent) {
    screenContent.innerHTML = renderScreen();
  }
}

function syncOverlays() {
  const toastHost = document.querySelector("#toastHost");
  const modalHost = document.querySelector("#modalHost");
  if (toastHost) toastHost.innerHTML = renderToast();
  if (modalHost) modalHost.innerHTML = renderNewApplicationModal();
}

function persistAndRefresh({ overlays = true } = {}) {
  saveDataState();
  syncContent();
  syncSidebar();
  if (overlays) syncOverlays();
}

function findSelected(kind) {
  if (kind === "application") {
    return state.data.applications.find((item) => item.id === state.selectedApplicationId);
  }
  if (kind === "lead") {
    return state.data.leads.find((item) => item.id === state.selectedLeadId);
  }
  if (kind === "job") {
    return state.data.jobs.find((item) => item.id === state.selectedJobId);
  }
  if (kind === "draft") {
    return state.data.drafts.find((item) => item.id === state.selectedDraftId);
  }
  return null;
}

function setScreen(screen) {
  state.screen = screen;
  state.sidebarOpen = false;
  setHash(screen);
  syncSidebar();
  syncContent();
}

function setToast(message) {
  state.pendingToast = message;
  syncOverlays();
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    state.pendingToast = "";
    syncOverlays();
  }, 2200);
}

function renderToast() {
  if (!state.pendingToast) return "";
  return `
    <div class="glass-panel" style="position:fixed;right:1rem;bottom:1rem;z-index:60;padding:.9rem 1rem;max-width:24rem;">
      <div class="toolbar">
        <strong>Career-Ops</strong>
        <button class="icon-button" type="button" data-action="dismiss-toast" aria-label="Dismiss">${icon("close")}</button>
      </div>
      <p class="bottom-note" style="margin-top:.4rem;">${escapeHtml(state.pendingToast)}</p>
    </div>
  `;
}

function renderNewApplicationModal() {
  if (!state.modalOpen) return "";
  return `
    <div style="position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.45);backdrop-filter:blur(8px);display:grid;place-items:center;padding:1rem;">
      <div class="glass-panel" style="width:min(560px,100%);max-height:calc(100vh - 2rem);overflow:auto;padding:1.25rem;">
        <div class="glass-panel__header">
          <div>
            <h3 class="panel-title">Create application</h3>
            <p class="panel-subtitle">Add a real record to the local tracker.</p>
          </div>
          <button class="icon-button" type="button" data-action="close-modal" aria-label="Close">${icon("close")}</button>
        </div>
        <div class="stack">
          <div class="field"><label>Company</label><input data-field="new-app-company" type="text" placeholder="Company" /></div>
          <div class="field"><label>Role</label><input data-field="new-app-role" type="text" placeholder="Role" /></div>
          <div class="field"><label>Score</label><input data-field="new-app-score" type="number" min="0" max="5" step="0.1" value="4.0" /></div>
          <div class="field"><label>Notes</label><textarea data-field="new-app-notes" placeholder="Fit notes"></textarea></div>
          <div class="toolbar">
            <button class="button is-muted" type="button" data-action="close-modal">Cancel</button>
            <button class="button is-primary" type="button" data-action="create-application">${icon("add", true)} Add application</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function bindEvents() {
  document.addEventListener("click", (event) => {
    const nav = event.target.closest("[data-nav]");
    if (nav) {
      setScreen(nav.dataset.nav);
      return;
    }

    if (event.target.closest("#menuToggle")) {
      state.sidebarOpen = !state.sidebarOpen;
      syncSidebar();
      return;
    }

    if (event.target.closest("#scrim")) {
      state.sidebarOpen = false;
      syncSidebar();
      return;
    }

    const selectable = event.target.closest("[data-select]");
    if (selectable) {
      const kind = selectable.dataset.select;
      const id = selectable.dataset.id;
      if (kind === "application") state.selectedApplicationId = id;
      if (kind === "lead") state.selectedLeadId = id;
      if (kind === "job") state.selectedJobId = id;
      if (kind === "draft") state.selectedDraftId = id;
      persistAndRefresh();
      return;
    }

    const command = event.target.closest("[data-command]");
    if (command) {
      const name = command.dataset.command;
      setToast(`Started ${name}.`);
      void runCommand(name)
        .then(async (run) => {
          await waitForRun(run.id);
          await refreshWorkspace();
          if (name === "scan" || name === "scan-full") {
            setToast(`${run.label || name} finished. Feeding the pipeline...`);
            await refreshWorkspace();
            setToast("Scan complete. New leads are now in the inbox.");
            return;
          }
          setToast(`${run.label || name} finished.`);
        })
        .catch((error) => {
          setToast(error?.message || `Failed to start ${name}.`);
        });
      return;
    }

    const action = event.target.closest("[data-action]");
    if (!action) {
      return;
    }

    const kind = action.dataset.action;
    if (kind === "refresh-data") {
      refreshWorkspace()
        .then(() => setToast("Reloaded workspace from the CLI files."))
        .catch((error) => setToast(error?.message || "Unable to refresh workspace."));
      return;
    }

    if (kind === "new-application") {
      state.modalOpen = true;
      syncOverlays();
      return;
    }

    if (kind === "close-modal") {
      state.modalOpen = false;
      syncOverlays();
      return;
    }

    if (kind === "dismiss-toast") {
      state.pendingToast = "";
      syncOverlays();
      return;
    }

    if (kind === "go-jobs") {
      setScreen("jobs");
      return;
    }

    if (kind === "go-drafts") {
      setScreen("drafts");
      return;
    }

    if (kind === "go-outreach") {
      setScreen("outreach");
      return;
    }

    if (kind === "compose-from-lead") {
      const lead = findSelected("lead") || state.data.leads[0];
      const job = findSelected("job") || state.data.jobs[0];
      if (lead) state.selectedLeadId = lead.id;
      if (job) state.selectedJobId = job.id;
      state.composer = {
        subject: `${job?.company || lead?.company || "Career-Ops"} outreach`,
        body: lead
          ? `Hi ${lead.name},\n\nI noticed your work at ${lead.company} and wanted to reach out because ${lead.message.toLowerCase()}\n\nWould you be open to a quick chat next week?\n\nBest,\n[Your Name]`
          : "",
      };
      setScreen("outreach");
      setToast("Draft generated from the selected lead.");
      return;
    }

    if (kind === "regenerate-draft") {
      const lead = findSelected("lead") || state.data.leads[0];
      const job = findSelected("job") || state.data.jobs[0];
      state.composer = {
        subject: `${job?.company || "Career-Ops"} / ${job?.title || "Outreach"}`,
        body: lead
          ? `Hi ${lead.name},\n\nI wanted to follow up based on ${lead.company} and your recent context: ${lead.message}\n\nBest,\n[Your Name]`
          : "Select a lead to generate a draft.",
      };
      persistAndRefresh({ overlays: false });
      setToast("Draft regenerated.");
      return;
    }

    if (kind === "save-draft" || kind === "create-gmail-draft") {
      const subject = state.composer.subject || document.querySelector("[data-field=outreach-subject]")?.value || "";
      const body = state.composer.body || document.querySelector("[data-field=outreach-body]")?.value || "";
      if (!subject.trim() || !body.trim()) {
        setToast("Add a subject and body before saving the draft.");
        return;
      }
      state.composer = { subject, body };
      persistAndRefresh({ overlays: false });
      if (kind === "create-gmail-draft") {
        setToast("Creating Gmail drafts via Composio.");
        void runCommand("raheem:outreach")
          .then(async (run) => {
            await waitForRun(run.id);
            await refreshWorkspace();
            setScreen("drafts");
            setToast("Gmail drafts created from the CLI.");
          })
          .catch((error) => setToast(error?.message || "Composio draft creation failed."));
      } else {
        setScreen("drafts");
        setToast("Draft saved.");
      }
      return;
    }

    if (kind === "approve-draft") {
      const draft = findSelected("draft") || state.data.drafts[0];
      if (draft) {
        draft.status = "Approved";
        persistAndRefresh();
        setToast("Draft marked approved.");
      }
      return;
    }

    if (kind === "toggle-filter") {
      const filterKey = action.dataset.filter;
      state.filters.auth[filterKey] = !state.filters.auth[filterKey];
      persistAndRefresh();
      return;
    }

    if (kind === "create-application") {
      const company = document.querySelector('[data-field="new-app-company"]')?.value.trim() || window.prompt("Company name")?.trim();
      if (!company) return;
      const role = document.querySelector('[data-field="new-app-role"]')?.value.trim() || "New role";
      const score = Number.parseFloat(document.querySelector('[data-field="new-app-score"]')?.value || "4.0") || 4.0;
      const notes = document.querySelector('[data-field="new-app-notes"]')?.value.trim() || "Created from the UI.";
      const numericIds = state.data.applications
        .map((item) => Number.parseInt(item.num || item.id, 10))
        .filter((value) => Number.isFinite(value));
      const nextNum = String((numericIds.length ? Math.max(...numericIds) : state.data.applications.length) + 1);
      const newApp = {
        id: nextNum,
        num: nextNum,
        date: todayIso(),
        company,
        role,
        score,
        status: "Evaluated",
        location: "Remote",
        pay: "TBD",
        lastTouch: todayIso(),
        nextStep: deriveNextStep("Evaluated"),
        notes,
      };
      state.data.applications.unshift(newApp);
      state.selectedApplicationId = newApp.id;
      state.modalOpen = false;
      persistAndRefresh();
      setScreen("applications");
      setToast(`Added ${company} to the tracker.`);
      return;
    }

    if (kind === "edit-draft") {
      setToast("Draft fields are editable inline.");
      return;
    }
  });

  document.addEventListener("input", (event) => {
    const target = event.target;
    if (target.id === "searchInput") {
      state.search = target.value;
      syncContent();
      syncSidebar();
      return;
    }

    const field = target.dataset?.field;
    const id = target.dataset?.id;
    if (!field) return;

    const application = id && state.data.applications.find((item) => item.id === id);
    const lead = id && state.data.leads.find((item) => item.id === id);
    const draft = id && state.data.drafts.find((item) => item.id === id);

    if (field === "application-company" && application) application.company = target.value;
    if (field === "application-role" && application) application.role = target.value;
    if (field === "application-status" && application) application.status = target.value;
    if (field === "application-score" && application) application.score = Number.parseFloat(target.value) || 0;
    if (field === "application-notes" && application) application.notes = target.value;
    if (field === "lead-message" && lead) lead.message = target.value;
    if (field === "draft-subject" && draft) draft.subject = target.value;
    if (field === "draft-preview" && draft) draft.preview = target.value;
    if (field === "profile-name") state.data.settings.profile.name = target.value;
    if (field === "profile-email") state.data.settings.profile.email = target.value;
    if (field === "profile-timezone") state.data.settings.profile.timezone = target.value;
    if (field === "profile-targetRoles") state.data.settings.profile.targetRoles = target.value;
    if (field === "outreach-subject") state.composer.subject = target.value;
    if (field === "outreach-body") state.composer.body = target.value;
    if (field === "new-app-company") {
      state.newAppCompany = target.value;
    }
    saveDataState();
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    const field = target.dataset?.field;
    const id = target.dataset?.id;
    if (!field) return;
    if (field === "application-status" || field === "application-score") {
      const application = id && state.data.applications.find((item) => item.id === id);
      if (!application) return;
      if (field === "application-status") application.status = target.value;
      if (field === "application-score") application.score = Number.parseFloat(target.value) || 0;
      persistAndRefresh({ overlays: false });
    }
    if (field === "profile-comp") {
      state.data.settings.profile.compTarget = target.value;
      persistAndRefresh({ overlays: false });
    }
  });

  window.addEventListener("hashchange", () => {
    state.screen = getScreenFromHash();
    state.sidebarOpen = false;
    syncSidebar();
    syncContent();
  });

  window.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      const search = document.querySelector("#searchInput");
      if (search) {
        search.focus();
        search.select();
      }
    }
    if (event.key === "Escape" && state.sidebarOpen) {
      state.sidebarOpen = false;
      syncSidebar();
    }
  });
}

async function loadTrackerData() {
  try {
    await refreshWorkspace();
    return true;
  } catch {
    state = buildInitialState();
    return false;
  }
}

async function boot() {
  await loadTrackerData();
  mount();
}

boot();
