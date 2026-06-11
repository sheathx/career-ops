#!/usr/bin/env node

import { execFileSync } from 'child_process';
import { loadPipelineConfig } from './shared.mjs';

function run(script, args = []) {
  execFileSync('node', [script, ...args], { stdio: 'inherit' });
}

function main() {
  const config = loadPipelineConfig();
  const dryRun = process.argv.includes('--dry-run');

  run('integrations/raheem_pipeline/import_leads.mjs');
  run('integrations/raheem_pipeline/discover_leads.mjs');
  run('integrations/raheem_pipeline/evaluate_leads.mjs');

  if (config.outreach?.require_approval !== false) {
    run('integrations/raheem_pipeline/composio_outreach.mjs', dryRun ? ['--dry-run'] : []);
  }

  run('integrations/raheem_pipeline/sync_status.mjs');
}

main();

