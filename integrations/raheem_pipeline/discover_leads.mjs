#!/usr/bin/env node

import { existsSync } from 'fs';
import { execFileSync } from 'child_process';
import {
  LEADS_JSON,
  PIPELINE_CONFIG,
  WORKBOOK_PATH,
  ensureDir,
  loadPipelineConfig,
  readJson,
  writeJson,
  plusDays,
  todayIso,
} from './shared.mjs';
import { filterAuthorizationLead } from './authorization_filter.mjs';

function maybeImport() {
  if (!existsSync(LEADS_JSON)) {
    execFileSync('node', ['integrations/raheem_pipeline/import_leads.mjs'], { stdio: 'inherit' });
  }
}

function enrichDiscovery(lead) {
  const contactPaths = [];
  if (lead.public_email) contactPaths.push('email');
  if (lead.website) contactPaths.push('website');
  if (lead.linkedin_search_url) contactPaths.push('linkedin');
  if (lead.instagram_social_search_url) contactPaths.push('instagram');

  return {
    ...lead,
    discovery: {
      contact_paths: contactPaths,
      discoverability: contactPaths.length ? 'discoverable' : 'manual_research_needed',
      discovered_at: todayIso(),
    },
    next_follow_up: lead.next_follow_up ?? (contactPaths.length ? plusDays(7) : ''),
    last_action: lead.last_action ?? 'discovered',
  };
}

function main() {
  maybeImport();
  const config = loadPipelineConfig();
  const data = readJson(LEADS_JSON);
  const leads = (data.leads ?? []).map(lead => enrichDiscovery(filterAuthorizationLead(lead, config)));

  const discovered = {
    ...data,
    leads,
    stats: {
      ...(data.stats ?? {}),
      discovered_count: leads.length,
      discoverable_count: leads.filter(lead => lead.discovery.discoverability === 'discoverable').length,
    },
    generated_at: new Date().toISOString(),
  };

  writeJson(LEADS_JSON, discovered);
  console.log(`Discovery complete: ${leads.length} leads ready for evaluation`);
}

main();

