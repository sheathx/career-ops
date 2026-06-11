#!/usr/bin/env node

import { existsSync } from 'fs';
import { execFileSync } from 'child_process';
import { Composio } from '@composio/core';
import {
  LEADS_JSON,
  ensureDir,
  loadPipelineConfig,
  readJson,
  writeJson,
  todayIso,
} from './shared.mjs';

function maybeEvaluate() {
  if (!existsSync(LEADS_JSON)) {
    execFileSync('node', ['integrations/raheem_pipeline/evaluate_leads.mjs'], { stdio: 'inherit' });
  }
}

function getComposio() {
  const apiKey = process.env.COMPOSIO_API_KEY;
  if (!apiKey) {
    throw new Error('Missing COMPOSIO_API_KEY. Set it before creating Gmail drafts.');
  }
  return new Composio({ apiKey });
}

async function createDraft(client, input) {
  const accountId = process.env.COMPOSIO_GMAIL_CONNECTED_ACCOUNT_ID;
  if (!accountId) {
    throw new Error('Missing COMPOSIO_GMAIL_CONNECTED_ACCOUNT_ID.');
  }

  const payload = {
    connectedAccountId: accountId,
    arguments: {
      to: [input.to],
      subject: input.subject,
      body: input.body,
    },
  };

  let result = await client.tools.execute('GMAIL_CREATE_EMAIL_DRAFT', payload);
  if (!result?.successful) {
    result = await client.tools.execute('GMAIL_CREATE_DRAFT', payload);
  }

  if (!result?.successful) {
    throw new Error(`Composio draft creation failed: ${result?.error ?? 'unknown error'}`);
  }

  return result.data ?? {};
}

function recipientFor(lead) {
  return lead.public_email || lead.contact_email || lead.source_fields?.['Public Email'] || lead.source_fields?.email || '';
}

function applyDraftResult(lead, draftMeta) {
  return {
    ...lead,
    status: 'draft_created',
    last_action: 'gmail_draft_created',
    draft_created_at: todayIso(),
    draft_id: draftMeta?.id ?? lead.draft_id ?? '',
    gmail_url: draftMeta?.display_url ?? draftMeta?.message?.display_url ?? lead.gmail_url ?? '',
    material: {
      ...(lead.material ?? {}),
      outreach: {
        ...(lead.material?.outreach ?? {}),
        draft_id: draftMeta?.id ?? '',
        gmail_url: draftMeta?.display_url ?? draftMeta?.message?.display_url ?? '',
      },
    },
  };
}

async function main() {
  maybeEvaluate();
  const dryRun = process.argv.includes('--dry-run');
  const config = loadPipelineConfig();
  const data = readJson(LEADS_JSON);
  const leads = data.leads ?? [];
  const batchSize = Number(config.outreach?.batch_size ?? 10);
  const approved = leads.filter(lead => lead.status === 'approved_for_outreach').slice(0, batchSize);

  if (!approved.length) {
    console.log('No approved leads ready for outreach.');
    return;
  }

  const updated = [];
  const client = dryRun ? null : getComposio();

  for (const lead of approved) {
    const outreach = lead.material?.outreach ?? {};
    const to = recipientFor(lead);

    if (!to) {
      updated.push({
        ...lead,
        last_action: 'missing_recipient',
        notes: `${lead.notes ? `${lead.notes} | ` : ''}No public email available for Gmail draft.`,
      });
      console.log(`Skipping ${lead.organization || lead.source_sheet}: no recipient email found`);
      continue;
    }

    if (dryRun) {
      console.log(`\n=== ${lead.organization || lead.source_sheet} ===`);
      console.log(`To: ${to}`);
      console.log(`Subject: ${outreach.subject || '(LinkedIn DM)'}`);
      console.log(outreach.body || '');
      continue;
    }

    const draftMeta = await createDraft(client, {
      to,
      subject: outreach.subject || `Quick question from Raheem Burgess`,
      body: outreach.body || '',
    });
    updated.push(applyDraftResult(lead, draftMeta));
    console.log(`Draft created for ${lead.organization || lead.source_sheet}`);
  }

  if (!dryRun) {
    const next = leads.map(lead => {
      const changed = updated.find(item => item.id === lead.id);
      return changed ?? lead;
    });

    writeJson(LEADS_JSON, {
      ...data,
      leads: next,
      generated_at: new Date().toISOString(),
    });
  }
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
