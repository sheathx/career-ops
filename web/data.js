export const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard" },
  { id: "leads", label: "Leads Pipeline", icon: "person_search" },
  { id: "jobs", label: "Discovered Jobs", icon: "work" },
  { id: "auth", label: "Authorization Filter", icon: "security" },
  { id: "outreach", label: "AI Outreach", icon: "send" },
  { id: "drafts", label: "Gmail Drafts", icon: "draft" },
  { id: "applications", label: "Job Applications", icon: "assignment" },
  { id: "analytics", label: "Analytics", icon: "leaderboard" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export const DASHBOARD_METRICS = [
  { label: "Total Leads", value: "1,284", icon: "group", accent: "primary" },
  { label: "Jobs Discovered", value: "452", icon: "search", accent: "neutral" },
  { label: "Recommended", value: "86", icon: "star", accent: "neutral" },
  { label: "Approved", value: "32", icon: "check_circle", accent: "secondary" },
  { label: "Drafts Created", value: "24", icon: "edit_document", accent: "neutral" },
  { label: "Replies", value: "12", icon: "chat_bubble", accent: "primary" },
  { label: "Follow-ups", value: "5", icon: "schedule", accent: "tertiary" },
  { label: "Blocked / Risks", value: "3", icon: "warning", accent: "error" },
];

export const DASHBOARD_ACTIONS = [
  {
    icon: "star",
    accent: "primary",
    title: "Review 5 Recommended Jobs",
    description: "High-confidence matches generated overnight.",
    action: "Review",
    actionClass: "is-primary",
  },
  {
    icon: "edit_document",
    accent: "secondary",
    title: "Approve 3 Outreach Drafts",
    description: "Pending approval for Product Manager roles.",
    action: "Approve All",
    actionClass: "is-success",
  },
  {
    icon: "schedule",
    accent: "tertiary",
    title: "Follow up with TechCorp Recruiter",
    description: "No response after 4 days. Draft ready.",
    action: "Send Ping",
    actionClass: "is-muted",
  },
];

export const DASHBOARD_ALERTS = [
  {
    label: "Missing Data",
    time: "2 hrs ago",
    title: "Stripe Lead Data Incomplete",
    description: "Unable to locate verified email for hiring manager.",
    tone: "danger",
  },
  {
    label: "Low Confidence",
    time: "5 hrs ago",
    title: "Vercel Match Score Dropped",
    description: "AI indicates missing required skill: React Native.",
    tone: "warning",
  },
];

export const PIPELINE_STAGES = [
  {
    title: "New",
    count: 28,
    tone: "neutral",
    cards: [
      { company: "Nova Labs", role: "AI Product Designer", score: "4.9", due: "Today" },
      { company: "Northstar", role: "Applied AI Engineer", score: "4.6", due: "Tomorrow" },
    ],
  },
  {
    title: "Eval",
    count: 19,
    tone: "neutral",
    cards: [
      { company: "Cloudline", role: "Growth PM", score: "4.4", due: "Later today" },
      { company: "Atlas Works", role: "Data Platform Lead", score: "4.2", due: "2d" },
    ],
  },
  {
    title: "Rec",
    count: 14,
    tone: "primary",
    cards: [
      { company: "Stripe", role: "Product Designer", score: "4.9", due: "Priority" },
      { company: "Vercel", role: "Applied AI PM", score: "4.7", due: "Priority" },
    ],
  },
  {
    title: "Apprv",
    count: 11,
    tone: "success",
    cards: [
      { company: "Ramp", role: "AI Ops Lead", score: "4.5", due: "Ready" },
      { company: "Notion", role: "Workflow Engineer", score: "4.3", due: "Ready" },
    ],
  },
];

export const APPLICATIONS = [
  {
    company: "Stripe",
    role: "Senior Product Designer",
    score: 4.8,
    status: "Interview",
    location: "Remote",
    pay: "$210k",
    lastTouch: "2h ago",
    nextStep: "Prep portfolio case",
    notes: "CMU connection and strong design systems fit.",
  },
  {
    company: "Ramp",
    role: "AI Ops Lead",
    score: 4.6,
    status: "Applied",
    location: "NYC / Remote",
    pay: "$195k",
    lastTouch: "Yesterday",
    nextStep: "Follow up in 3 days",
    notes: "Strong automation overlap and fast-moving team.",
  },
  {
    company: "Vercel",
    role: "Applied AI PM",
    score: 4.4,
    status: "Evaluated",
    location: "Remote",
    pay: "$205k",
    lastTouch: "3d ago",
    nextStep: "Draft intro note",
    notes: "Need stronger React Native or mobile proof point.",
  },
  {
    company: "Notion",
    role: "Workflow Engineer",
    score: 4.2,
    status: "Interview",
    location: "Remote",
    pay: "$180k",
    lastTouch: "4d ago",
    nextStep: "Schedule round 2",
    notes: "Great fit for tooling and process automation.",
  },
  {
    company: "Cloudline",
    role: "Growth PM",
    score: 3.9,
    status: "Rejected",
    location: "Berlin",
    pay: "$165k",
    lastTouch: "1w ago",
    nextStep: "Archive",
    notes: "Lower match due to heavy travel and on-site bias.",
  },
];

export const LEADS = [
  {
    initials: "SC",
    name: "Sarah Chen",
    role: "Senior Product Designer",
    company: "Stripe",
    context: ["Shared alma mater", "Recent promotion", "Hiring for Growth"],
    message: "Referral request with CMU connection and billing rollout reference.",
    tone: "primary",
  },
  {
    initials: "AR",
    name: "Ava Rivera",
    role: "Recruiter",
    company: "Ramp",
    context: ["Warm intro", "Open headcount", "Follow-up window"],
    message: "Recruiter outreach ready after 4-day pause.",
    tone: "success",
  },
  {
    initials: "MK",
    name: "Mina Kim",
    role: "Hiring Manager",
    company: "Vercel",
    context: ["React Native gap", "High upside", "Team expansion"],
    message: "Direct note with a clear proof-point framing.",
    tone: "tertiary",
  },
  {
    initials: "JB",
    name: "Jordan Blake",
    role: "VP Engineering",
    company: "Notion",
    context: ["Workflow automation", "Cross-functional", "Long-term fit"],
    message: "Coffee intro focused on systems thinking.",
    tone: "neutral",
  },
];

export const JOBS = [
  {
    title: "Applied AI Product Manager",
    company: "Vercel",
    location: "Remote",
    salary: "$190k-$240k",
    match: "4.7",
    status: "Recommended",
    tags: ["AI", "B2B", "Product"],
  },
  {
    title: "Senior Workflow Engineer",
    company: "Notion",
    location: "Remote",
    salary: "$175k-$215k",
    match: "4.4",
    status: "Approved",
    tags: ["Automation", "Notion", "Ops"],
  },
  {
    title: "AI Design Lead",
    company: "Stripe",
    location: "Remote",
    salary: "$200k-$250k",
    match: "4.9",
    status: "Top Match",
    tags: ["Design systems", "Scale", "Fintech"],
  },
  {
    title: "Developer Experience PM",
    company: "Ramp",
    location: "NYC / Remote",
    salary: "$185k-$225k",
    match: "4.2",
    status: "Worth Review",
    tags: ["Platform", "Developer tooling", "AI"],
  },
];

export const DRAFTS = [
  {
    subject: "CMU Alum / Design ops at Stripe",
    audience: "Sarah Chen · Stripe",
    status: "Approved",
    preview:
      "Hi Sarah, I noticed your recent promotion and wanted to reach out because your work on the Growth design team aligns closely with my background in systems-heavy product design...",
  },
  {
    subject: "Quick follow-up on Ramp AI Ops Lead",
    audience: "Ava Rivera · Ramp",
    status: "Pending",
    preview:
      "A brief note checking whether the team has had a chance to review the application and if there is a preferred owner for the role...",
  },
  {
    subject: "Notion workflow systems intro",
    audience: "Jordan Blake · Notion",
    status: "Draft",
    preview:
      "I’m reaching out because your team’s approach to workflow primitives maps directly to the automation patterns I’ve built...",
  },
];

export const AUTH_FILTER_RULES = [
  { name: "Work authorization", value: "Must be US-eligible", tone: "danger" },
  { name: "Location", value: "Remote first or NYC", tone: "primary" },
  { name: "Company size", value: "20+ people", tone: "neutral" },
  { name: "Stack fit", value: "React, AI, systems", tone: "success" },
  { name: "Comp floor", value: ">= $175k", tone: "warning" },
  { name: "Travel", value: "No heavy travel", tone: "danger" },
];

export const ANALYTICS = {
  funnel: [
    { label: "Leads", value: 1284, bar: 90, tone: "neutral" },
    { label: "Qualified", value: 452, bar: 74, tone: "neutral" },
    { label: "Recommended", value: 86, bar: 58, tone: "primary" },
    { label: "Approved", value: 32, bar: 45, tone: "success" },
    { label: "Drafted", value: 24, bar: 34, tone: "neutral" },
    { label: "Sent", value: 12, bar: 26, tone: "primary" },
    { label: "Replies", value: 7, bar: 18, tone: "secondary" },
    { label: "Offers", value: 2, bar: 12, tone: "tertiary" },
  ],
  cadence: [
    { label: "Mon", value: 72 },
    { label: "Tue", value: 89 },
    { label: "Wed", value: 64 },
    { label: "Thu", value: 98 },
    { label: "Fri", value: 86 },
    { label: "Sat", value: 44 },
    { label: "Sun", value: 31 },
  ],
};

export const SETTINGS = {
  profile: {
    name: "Raheem",
    email: "raheem@example.com",
    timezone: "America/Jamaica",
    targetRoles: "AI Product Manager, Senior Workflow Engineer, Design Systems Lead",
  },
};
