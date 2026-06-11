#!/usr/bin/env node

import { STRONG_BACKGROUND, loadCandidateContext, normalizeWhitespace, pick } from './shared.mjs';

function templateFor(templates, lead) {
  const sheet = lead.source_sheet ?? '';
  const messageType = (lead.message_type ?? '').toLowerCase();
  const entries = templates ?? [];

  return entries.find(template => {
    const targetSheet = normalizeWhitespace(template.target_sheet ?? template.source_sheet ?? '');
    const templateType = normalizeWhitespace(template.message_type ?? '').toLowerCase();
    if (targetSheet && targetSheet !== sheet) return false;
    if (templateType && messageType && templateType !== messageType) return false;
    return true;
  }) ?? entries.find(template => template.source_sheet === 'Outreach Templates') ?? null;
}

function contactLine(lead, candidate) {
  return [
    candidate.name,
    'Systems Engineer',
    'CS student',
    '4+ years in IT support and systems work',
  ].join(' | ');
}

function introLine() {
  return 'Systems Engineer and CS student with 4+ years of IT support/systems experience, endpoint compliance, remote-work readiness, rollout support, Azure Virtual Desktop, VPN validation, BeyondTrust, SCCM, BitLocker, SentinelOne/S1, Zscaler, and technical documentation.';
}

function emailTail(candidate) {
  return [
    '',
    `Best,`,
    candidate.name,
    candidate.email,
  ].join('\n');
}

function j1SponsorEmail(lead, candidate) {
  const org = lead.organization || 'your program';
  return {
    subject: `J-1 eligibility question for a Jamaican applicant`,
    body: [
      `Hi ${lead.contact_name || org},`,
      '',
      'I am reaching out from Kingston, Jamaica to ask about J-1 eligibility and tech placements.',
      introLine(),
      '',
      'Could you confirm:',
      '- whether Jamaican applicants are eligible;',
      '- whether you place technical candidates in IT support, systems, QA, or junior software roles;',
      '- whether sponsorship is self-arranged or matched through your program;',
      '- and what fees/processes apply?',
      '',
      'If there is a path for me, I would appreciate any next steps or screening details.',
      emailTail(candidate),
    ].join('\n'),
  };
}

function usHostEmail(lead, candidate) {
  const org = lead.organization || 'your team';
  return {
    subject: `Question about hosting a J-1 intern/trainee`,
    body: [
      `Hi ${lead.contact_name || org},`,
      '',
      'I am exploring U.S. host opportunities through a designated J-1 sponsor.',
      introLine(),
      '',
      'Would your team ever consider hosting a J-1 intern or trainee role for a candidate from Jamaica through an approved sponsor?',
      'I am especially interested in IT support, systems support, technical support, QA intern, junior software, and junior systems work.',
      '',
      'If this is something your team supports, I would love to learn what the process looks like and who I should speak with.',
      emailTail(candidate),
    ].join('\n'),
  };
}

function canadaPathwayEmail(lead, candidate) {
  const org = lead.organization || 'your team';
  return {
    subject: `Question about employer-supported Canada pathways`,
    body: [
      `Hi ${lead.contact_name || org},`,
      '',
      'I am exploring Canada-based opportunities and wanted to ask about employer-supported pathways.',
      introLine(),
      '',
      'Do you ever support LMIA discussions or employer-specific work permit pathways for candidates in support, systems, QA, or junior software roles?',
      'If so, I would appreciate any guidance on how your team handles those conversations.',
      emailTail(candidate),
    ].join('\n'),
  };
}

function recruiterDm(lead, candidate) {
  const org = lead.organization || 'your network';
  return {
    subject: '',
    body: [
      `Hi ${lead.contact_name || org},`,
      '',
      'I found your search and wanted to connect.',
      'I am a Systems Engineer and CS student with 4+ years in IT support/systems, endpoint compliance, remote-work readiness, Azure Virtual Desktop, VPN validation, SCCM, BitLocker, SentinelOne/S1, Zscaler, and technical documentation.',
      'I am open to IT support, systems support, technical support, QA intern, junior software, and junior systems roles — especially if there is a J-1, LMIA, or remote contractor path.',
      '',
      'Happy to connect if you think I should keep an eye on your searches.',
      '',
      candidate.name,
    ].join('\n'),
  };
}

function emailFallback(lead, candidate, template) {
  const org = lead.organization || 'your team';
  const subject = template?.subject || `Quick question about opportunities at ${org}`;
  const body = template?.body
    ? `${template.body}\n\n${emailTail(candidate)}`
    : [
        `Hi ${lead.contact_name || org},`,
        '',
        introLine(),
        '',
        'I am reaching out to ask whether there is a pathway for someone with my background.',
        emailTail(candidate),
      ].join('\n');
  return { subject, body };
}

export function buildOutreachDraft(lead, templates = [], context = {}) {
  const candidate = context.candidate ?? loadCandidateContext().candidate;
  const template = templateFor(templates, lead);

  let draft;
  switch (lead.source_sheet) {
    case 'J1 Sponsors':
      draft = j1SponsorEmail(lead, candidate);
      break;
    case 'US Host Targets':
      draft = usHostEmail(lead, candidate);
      break;
    case 'Canada Pathways':
      draft = canadaPathwayEmail(lead, candidate);
      break;
    case 'Social Recruiter Searches':
      draft = recruiterDm(lead, candidate);
      break;
    default:
      draft = emailFallback(lead, candidate, template);
      break;
  }

  if (template?.subject && !draft.subject) draft.subject = template.subject;
  if (template?.body && draft.body.length < 40) {
    draft.body = `${template.body}\n\n${draft.body}`;
  }

  return {
    source_sheet: lead.source_sheet,
    organization: lead.organization,
    channel: lead.source_sheet === 'Social Recruiter Searches' ? 'linkedin_dm' : 'email',
    subject: draft.subject,
    body: draft.body,
    template_id: template?.id ?? null,
    message_type: lead.message_type ?? null,
    notes: lead.notes ?? '',
    background: STRONG_BACKGROUND,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const lead = JSON.parse(process.argv[2] ?? '{}');
  console.log(JSON.stringify(buildOutreachDraft(lead), null, 2));
}

