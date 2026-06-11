#!/usr/bin/env node

import { clamp, normalizeWhitespace, pick } from './shared.mjs';

const REQUIRES_EXISTING_AUTH = [
  /must have (?:current )?(?:u\.?s\.?|us|canadian|local) work authorization/i,
  /no sponsorship/i,
  /cannot sponsor/i,
  /sponsorship not available/i,
  /citizen only/i,
  /permanent resident/i,
  /pr only/i,
  /eligible to work in (?:the )?(?:u\.?s\.?|us|canada)/i,
];

const J1_TERMS = [
  /j-1/i,
  /j1/i,
  /intern/i,
  /trainee/i,
  /designated sponsor/i,
  /exchange visitor/i,
];

const CANADA_TERMS = [
  /lmia/i,
  /work permit/i,
  /employer[- ]supported/i,
  /employer sponsored/i,
  /sponsorship/i,
];

const REMOTE_TERMS = [
  /remote/i,
  /contractor/i,
  /freelance/i,
  /jamaica/i,
  /caribbean/i,
  /distributed/i,
  /global/i,
];

function combinedText(lead) {
  return normalizeWhitespace([
    lead.source_sheet,
    lead.organization,
    lead.role_title,
    lead.website,
    lead.public_email,
    lead.linkedin_search_url,
    lead.instagram_social_search_url,
    lead.notes,
    JSON.stringify(lead.source_fields ?? {}),
  ].filter(Boolean).join(' | '));
}

function hasAny(text, patterns) {
  return patterns.some(pattern => pattern.test(text));
}

function scoreBase(sheet) {
  switch (sheet) {
    case 'J1 Sponsors':
      return 4.5;
    case 'US Host Targets':
      return 4.2;
    case 'Canada Pathways':
      return 4.1;
    case 'Social Recruiter Searches':
      return 3.6;
    default:
      return 3.0;
  }
}

function pathwayLabel(sheet, text) {
  if (sheet === 'J1 Sponsors') return 'j1_sponsor';
  if (sheet === 'US Host Targets') return 'host_j1';
  if (sheet === 'Canada Pathways') return 'canada_pathway';
  if (sheet === 'Social Recruiter Searches' && hasAny(text, REMOTE_TERMS)) return 'remote_contractor';
  return 'general';
}

export function scoreAuthorizationLead(lead, config = {}) {
  const text = combinedText(lead);
  const sheet = lead.source_sheet ?? '';
  const threshold = Number(config?.thresholds?.min_authorization_score ?? 3.5);
  const reasons = [];
  let score = scoreBase(sheet);
  let blocked = false;

  if (hasAny(text, REQUIRES_EXISTING_AUTH)) {
    if (!(hasAny(text, J1_TERMS) || hasAny(text, CANADA_TERMS) || hasAny(text, REMOTE_TERMS))) {
      blocked = true;
      reasons.push('Requires existing work authorization with no sponsor path');
      score = Math.min(score, 1.0);
    } else {
      score -= 0.8;
      reasons.push('Authorization language present, but pathway terms also present');
    }
  }

  if (hasAny(text, J1_TERMS)) {
    score += 0.6;
    reasons.push('J-1 / intern / trainee pathway signal found');
  }

  if (hasAny(text, CANADA_TERMS)) {
    score += 0.5;
    reasons.push('Canada employer-supported / LMIA signal found');
  }

  if (hasAny(text, REMOTE_TERMS)) {
    score += 0.4;
    reasons.push('Remote / contractor / Jamaica signal found');
  }

  if (/tech|support|systems|software|qa|developer|engineer/i.test(text)) {
    score += 0.2;
    reasons.push('Role aligns with target technical support / junior engineering path');
  }

  if (sheet === 'Social Recruiter Searches' && !lead.public_email) {
    score -= 0.3;
    reasons.push('No public email found; prioritize DM and manual review');
  }

  score = clamp(score);
  const viable = !blocked && score >= threshold;
  const decision = blocked ? 'blocked' : viable ? 'approved_for_outreach' : 'review_needed';

  return {
    score,
    threshold,
    decision,
    blocked,
    pathway: pathwayLabel(sheet, text),
    reasons: reasons.length ? reasons : ['No strong authorization signal yet'],
  };
}

export function filterAuthorizationLead(lead, config = {}) {
  const result = scoreAuthorizationLead(lead, config);
  return {
    ...lead,
    authorization_score: result.score,
    authorization_decision: result.decision,
    authorization_pathway: result.pathway,
    authorization_reasons: result.reasons,
    status: result.decision === 'approved_for_outreach' ? 'approved_for_outreach' : (lead.status ?? 'new'),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const lead = JSON.parse(process.argv[2] ?? '{}');
  console.log(JSON.stringify(scoreAuthorizationLead(lead), null, 2));
}

