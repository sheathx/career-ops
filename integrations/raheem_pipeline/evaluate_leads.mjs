#!/usr/bin/env node

import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { execFileSync } from 'child_process';
import {
  LEADS_JSON,
  OUTPUT_DIR,
  ensureDir,
  loadCandidateContext,
  loadPipelineConfig,
  readJson,
  slugify,
  writeJson,
  clamp,
  normalizeWhitespace,
  plusDays,
  todayIso,
} from './shared.mjs';
import { scoreAuthorizationLead } from './authorization_filter.mjs';
import { buildOutreachDraft } from './outreach_rules.mjs';

function maybeDiscover() {
  if (!existsSync(LEADS_JSON)) {
    execFileSync('node', ['integrations/raheem_pipeline/discover_leads.mjs'], { stdio: 'inherit' });
  }
}

function textBlob(lead) {
  return normalizeWhitespace([
    lead.organization,
    lead.role_title,
    lead.website,
    lead.public_email,
    lead.linkedin_search_url,
    lead.instagram_social_search_url,
    lead.notes,
  ].filter(Boolean).join(' | '));
}

function scoreFit(lead, config) {
  const text = textBlob(lead).toLowerCase();
  const targets = (config?.target_roles ?? []).map(role => role.toLowerCase());
  const sheetBase = {
    'J1 Sponsors': 3.9,
    'US Host Targets': 4.0,
    'Canada Pathways': 3.8,
    'Social Recruiter Searches': 3.3,
  }[lead.source_sheet] ?? 3.0;

  let score = sheetBase;
  const reasons = [];

  const keywordGroups = [
    { test: /(it support|technical support|help desk|service desk|desktop support|systems support)/i, bump: 0.6, reason: 'Support role fit' },
    { test: /(systems engineer|systems|infrastructure|endpoint|vpn|bitlocker|sccm|zscaler|sentinelone|beyondtrust)/i, bump: 0.6, reason: 'Systems / infrastructure fit' },
    { test: /(software developer|developer|software|qa|quality assurance|testing)/i, bump: 0.5, reason: 'Junior software / QA fit' },
    { test: /(intern|trainee|junior|entry)/i, bump: 0.4, reason: 'Junior / intern alignment' },
    { test: /(remote|hybrid|contractor|distributed|jamaica|caribbean)/i, bump: 0.3, reason: 'Remote / contractor friendliness' },
    { test: /(azure virtual desktop|vpn validation|technical documentation|rollout|deployment)/i, bump: 0.35, reason: 'Operational support experience' },
  ];

  for (const group of keywordGroups) {
    if (group.test.test(text)) {
      score += group.bump;
      reasons.push(group.reason);
    }
  }

  for (const target of targets) {
    if (!target) continue;
    const terms = target.split(/\s+/).filter(Boolean);
    if (terms.some(term => text.includes(term))) {
      score += 0.2;
      reasons.push(`Target role signal: ${target}`);
    }
  }

  if (lead.source_sheet === 'Social Recruiter Searches' && !lead.public_email) {
    score -= 0.2;
    reasons.push('No public email; keep as DM-first lead');
  }

  return {
    score: clamp(score),
    reasons: reasons.length ? reasons : ['Baseline fit from source sheet only'],
  };
}

function recommendedRole(lead, config) {
  const text = textBlob(lead).toLowerCase();
  const targets = config?.target_roles ?? [];
  const ranked = targets.filter(role => {
    const words = role.toLowerCase().split(/\s+/);
    return words.some(word => text.includes(word));
  });
  return ranked[0] ?? targets[0] ?? 'Systems Support';
}

function summaryText(lead, fit, auth, decision) {
  return [
    `Fit ${fit.score.toFixed(1)}/5`,
    `Auth ${auth.score.toFixed(1)}/5`,
    decision,
  ].join(' | ');
}

function buildLeadMaterial(lead, fit, auth, config, templates) {
  const draft = buildOutreachDraft(lead, templates, config);
  const role = recommendedRole(lead, config);

  const coverFocus = [
    `Target role: ${role}`,
    'Lead with Systems Engineer + CS student story',
    'Emphasize IT support, systems support, endpoint compliance, Azure Virtual Desktop, VPN validation, and technical documentation',
  ].join(' | ');

  return {
    outreach: draft,
    cv_focus: coverFocus,
    cover_focus: lead.source_sheet === 'Social Recruiter Searches'
      ? 'Keep intro concise and make the path to contact easy'
      : 'Frame the ask around pathway eligibility and technical fit',
    recommended_role: role,
    approval_thresholds: config.thresholds,
    decision: fit.score >= config.thresholds.min_fit_score && auth.score >= config.thresholds.min_authorization_score
      ? 'approved_for_outreach'
      : auth.blocked
        ? 'blocked_authorization'
        : 'review_needed',
  };
}

function writeLeadArtifact(lead, material, fit, auth) {
  const slug = lead.id || slugify(lead.organization || lead.source_sheet);
  const dir = join(OUTPUT_DIR, slug);
  ensureDir(dir);
  const { candidate } = loadCandidateContext();
  const coverPayload = {
    candidate,
    letter: {
      company: lead.organization || lead.source_sheet,
      role_title: material.recommended_role,
      city: candidate.location || 'Kingston, Jamaica',
      date: todayIso(),
      opening: `I am reaching out about ${material.recommended_role} opportunities and pathway-aligned work.`,
      profile_intro: material.cv_focus,
      achievements: [
        { lead: 'Systems Engineer', impact: '4+ years in IT support, systems work, endpoint compliance, and rollout support.' },
        { lead: 'Infrastructure support', impact: 'Azure Virtual Desktop, VPN validation, BeyondTrust, SCCM, BitLocker, SentinelOne/S1, Zscaler, and documentation.' },
      ],
      closing: 'Thank you for your time and consideration.',
    },
  };

  const md = [
    `# ${lead.organization || lead.source_sheet}`,
    '',
    `- Status: ${lead.status}`,
    `- Authorization: ${auth.score.toFixed(1)}/5 (${auth.decision})`,
    `- Fit: ${fit.score.toFixed(1)}/5`,
    `- Decision: ${material.decision}`,
    `- Recommended role: ${material.recommended_role}`,
    '',
    '## Outreach draft',
    '',
    `**Subject:** ${material.outreach.subject || '(LinkedIn DM)'}`,
    '',
    material.outreach.body,
    '',
    '## Notes',
    '',
    material.cv_focus,
  ].join('\n');

  writeFileSync(join(dir, 'summary.md'), `${md}\n`);
  writeJson(join(dir, 'summary.json'), { lead, fit, auth, material });
  writeJson(join(dir, 'cover-letter-payload.json'), coverPayload);
  writeFileSync(join(dir, 'cv-targeting.md'), `${material.cv_focus}\n${material.cover_focus}\n`);
}

function main() {
  maybeDiscover();
  const config = loadPipelineConfig();
  const data = readJson(LEADS_JSON);
  const templates = data.templates ?? [];

  const leads = (data.leads ?? []).map(lead => {
    const auth = scoreAuthorizationLead(lead, config);
    const fit = scoreFit(lead, config);
    const material = buildLeadMaterial(lead, fit, auth, config, templates);
    const approved = material.decision === 'approved_for_outreach' && config.outreach?.require_approval !== false;

    const nextStatus = approved
      ? 'approved_for_outreach'
      : material.decision === 'blocked_authorization'
        ? 'blocked_authorization'
        : 'review_needed';

    const updated = {
      ...lead,
      authorization_score: auth.score,
      authorization_decision: auth.decision,
      authorization_pathway: auth.pathway,
      authorization_reasons: auth.reasons,
      fit_score: fit.score,
      fit_reasons: fit.reasons,
      combined_score: clamp((fit.score * 0.6) + (auth.score * 0.4)),
      material,
      last_action: 'evaluated',
      next_follow_up: nextStatus === 'approved_for_outreach' ? plusDays(7) : lead.next_follow_up ?? '',
      status: nextStatus,
      evaluated_at: todayIso(),
    };

    writeLeadArtifact(updated, material, fit, auth);
    return updated;
  });

  const approvedCount = leads.filter(lead => lead.status === 'approved_for_outreach').length;
  const blockedCount = leads.filter(lead => lead.status === 'blocked_authorization').length;

  const updated = {
    ...data,
    leads,
    stats: {
      ...(data.stats ?? {}),
      evaluated_count: leads.length,
      approved_count: approvedCount,
      blocked_count: blockedCount,
    },
    generated_at: new Date().toISOString(),
  };

  writeJson(LEADS_JSON, updated);
  console.log(`Evaluation complete: ${approvedCount} approved, ${blockedCount} blocked, ${leads.length - approvedCount - blockedCount} review`);
}

main();
