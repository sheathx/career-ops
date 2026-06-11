#!/usr/bin/env node

import { existsSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { execFileSync } from 'child_process';
import {
  LEADS_JSON,
  STATUS_TSV,
  ensureDir,
  loadPipelineConfig,
  normalizeWhitespace,
  plusDays,
  readJson,
  todayIso,
} from './shared.mjs';

function maybeEvaluate() {
  if (!existsSync(LEADS_JSON)) {
    execFileSync('node', ['integrations/raheem_pipeline/evaluate_leads.mjs'], { stdio: 'inherit' });
  }
}

function nextFollowUp(lead) {
  if (lead.next_follow_up) return lead.next_follow_up;
  switch (lead.status) {
    case 'approved_for_outreach':
    case 'draft_created':
      return plusDays(7);
    case 'review_needed':
      return plusDays(3);
    default:
      return '';
  }
}

function lastAction(lead) {
  return lead.last_action || (lead.status === 'draft_created' ? 'gmail_draft_created' : lead.status || 'imported');
}

function main() {
  maybeEvaluate();
  const data = readJson(LEADS_JSON);
  const rows = data.leads ?? [];
  ensureDir(dirname(STATUS_TSV));

  const lines = [
    ['source_sheet', 'priority', 'organization', 'email', 'website', 'status', 'last_action', 'next_follow_up', 'notes'].join('\t'),
    ...rows.map(lead => [
      lead.source_sheet ?? '',
      lead.priority ?? '',
      lead.organization ?? '',
      lead.public_email ?? lead.contact_email ?? '',
      lead.website ?? '',
      lead.status ?? 'new',
      lastAction(lead),
      nextFollowUp(lead),
      normalizeWhitespace(lead.notes ?? ''),
    ].join('\t')),
  ];

  writeFileSync(STATUS_TSV, `${lines.join('\n')}\n`);
  console.log(`Wrote ${rows.length} outreach status rows to ${STATUS_TSV}`);
}

main();
