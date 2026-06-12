#!/usr/bin/env node

import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  DATA_DIR,
  LEADS_JSON,
  PIPELINE_CONFIG,
  STRONG_BACKGROUND,
  WORKBOOK_PATH,
  ensureDir,
  loadCandidateContext,
  loadCvText,
  normalizeWhitespace,
  readJson,
  slugify,
  writeJson,
} from './shared.mjs';

const HERE = resolve(fileURLToPath(import.meta.url), '..');
let xlsx = null;
try {
  const mod = await import('xlsx');
  xlsx = mod.default ?? mod;
} catch {
  xlsx = null;
}

function cellValue(row, headers, aliases) {
  for (const alias of aliases) {
    const idx = headers.findIndex(h => normalizeKey(h) === alias);
    if (idx >= 0) {
      const value = row[idx];
      if (value !== undefined && value !== null && String(value).trim() !== '') return value;
    }
  }
  return '';
}

function normalizeKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return normalizeWhitespace(JSON.stringify(value));
  return normalizeWhitespace(String(value));
}

function buildFieldMap(headers, row) {
  const fields = {};
  for (let i = 0; i < headers.length; i++) {
    const header = normalizeWhitespace(String(headers[i] ?? ''));
    if (!header) continue;
    fields[header] = toText(row[i]);
  }
  return fields;
}

function pickField(fields, aliases) {
  const entries = Object.entries(fields);
  for (const alias of aliases) {
    const hit = entries.find(([key]) => normalizeKey(key) === alias);
    if (hit && hit[1]) return hit[1];
  }
  return '';
}

function normalizeLead(sheetName, index, headers, row) {
  const fields = buildFieldMap(headers, row);
  const priority = pickField(fields, ['priority', 'prio', 'rank', 'score', 'tier']);
  const organization = pickField(fields, ['organization', 'org', 'company', 'employer', 'sponsor', 'name']);
  const website = pickField(fields, ['website', 'site', 'url', 'company website', 'homepage']);
  const publicEmail = pickField(fields, ['public email', 'public_email', 'email', 'contact email', 'recruiter email', 'contact']);
  const linkedinSearchUrl = pickField(fields, ['linkedin search url', 'linkedin', 'linkedin url', 'search linkedin', 'linkedin search']);
  const instagramSearchUrl = pickField(fields, ['instagram social search url', 'instagram search url', 'instagram', 'instagram url', 'social search url']);
  const messageType = pickField(fields, ['message type', 'message_type', 'channel', 'outreach type', 'contact mode']);
  const notes = pickField(fields, ['notes', 'note', 'details', 'comment', 'message']);
  const status = pickField(fields, ['status', 'state', 'pipeline status', 'action']) || 'new';
  const roleTitle = pickField(fields, ['role title', 'role', 'title', 'position']);
  const contactName = pickField(fields, ['contact name', 'contact', 'person', 'recruiter']);
  const sourceUrl = pickField(fields, ['source url', 'source', 'job url', 'url']);

  const extraFields = {};
  for (const [key, value] of Object.entries(fields)) {
    const normalized = normalizeKey(key);
    const mapped = [
      'priority', 'prio', 'rank', 'score', 'tier',
      'organization', 'org', 'company', 'employer', 'sponsor', 'name',
      'website', 'site', 'url', 'company website', 'homepage',
      'public email', 'public_email', 'email', 'contact email', 'recruiter email', 'contact',
      'linkedin search url', 'linkedin', 'linkedin url', 'search linkedin', 'linkedin search',
      'instagram social search url', 'instagram search url', 'instagram', 'instagram url', 'social search url',
      'message type', 'message_type', 'channel', 'outreach type', 'contact mode',
      'notes', 'note', 'details', 'comment', 'message',
      'status', 'state', 'pipeline status', 'action',
      'role title', 'role', 'title', 'position',
      'contact name', 'person', 'recruiter',
      'source url', 'source', 'job url',
    ].includes(normalized);
    if (!mapped) extraFields[key] = value;
  }

  const inferredMessageType = messageType || (
    sheetName === 'Social Recruiter Searches' ? 'linkedin_dm'
      : sheetName === 'J1 Sponsors' ? 'email'
      : sheetName === 'US Host Targets' ? 'email'
      : sheetName === 'Canada Pathways' ? 'email'
      : 'email'
  );

  return {
    id: `${slugify(sheetName)}-${index + 1}`,
    source_sheet: sheetName,
    source_row: index + 2,
    priority: priority || '',
    organization: organization || '',
    website: website || sourceUrl || '',
    public_email: publicEmail || '',
    linkedin_search_url: linkedinSearchUrl || '',
    instagram_social_search_url: instagramSearchUrl || '',
    message_type: inferredMessageType,
    contact_name: contactName || '',
    role_title: roleTitle || '',
    notes: notes || '',
    status,
    source_fields: fields,
    extra_fields: extraFields,
  };
}

function normalizeTemplate(sheetName, index, headers, row) {
  const fields = buildFieldMap(headers, row);
  const templateName = pickField(fields, ['template name', 'name', 'label', 'title']);
  const messageType = pickField(fields, ['message type', 'message_type', 'channel', 'type']);
  const subject = pickField(fields, ['subject', 'email subject']);
  const body = pickField(fields, ['body', 'email body', 'message', 'copy', 'template']);
  const notes = pickField(fields, ['notes', 'note', 'instructions', 'guidance']);
  const targetSheet = pickField(fields, ['source sheet', 'target sheet', 'sheet', 'for sheet', 'applies to']);

  return {
    id: `${slugify(sheetName)}-${index + 1}`,
    source_sheet: sheetName,
    template_name: templateName || `template-${index + 1}`,
    target_sheet: targetSheet || '',
    message_type: messageType || '',
    subject: subject || '',
    body: body || '',
    notes: notes || '',
    source_fields: fields,
  };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const workbookArg = process.argv.find(arg => arg.startsWith('--workbook='));
  const workbookPath = resolve(workbookArg ? workbookArg.split('=')[1] : WORKBOOK_PATH);

  if (!xlsx || !existsSync(workbookPath)) {
    const candidate = loadCandidateContext();
    const cvText = loadCvText();
    const generatedAt = new Date().toISOString();
    writeJson(LEADS_JSON, {
      generated_at: generatedAt,
      workbook_path: workbookPath,
      candidate,
      cv_preview: cvText.slice(0, 1200),
      strong_background: STRONG_BACKGROUND,
      sheets: {},
      leads: [],
      templates: [],
      stats: {
        sheet_count: 0,
        lead_count: 0,
        template_count: 0,
      },
      warning: 'xlsx package unavailable or workbook missing; wrote an empty starter dataset.',
    });
    console.log(`Initialized empty Raheem leads dataset at ${LEADS_JSON}`);
    return;
  }

  ensureDir(DATA_DIR);

  const workbook = xlsx.readFile(workbookPath, { cellDates: true });
  const candidate = loadCandidateContext();
  const cvText = loadCvText();
  const generatedAt = new Date().toISOString();
  const sheets = {};
  const leads = [];
  const templates = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: false });
    if (!rows.length) continue;

    const headers = rows[0].map(header => normalizeWhitespace(String(header ?? '')));
    const dataRows = rows.slice(1).filter(row => row.some(cell => normalizeWhitespace(String(cell ?? '')).length > 0));
    const normalizedRows = [];

    dataRows.forEach((row, index) => {
      if (sheetName === 'Outreach Templates') {
        const template = normalizeTemplate(sheetName, index, headers, row);
        templates.push(template);
        normalizedRows.push(template);
      } else {
        const lead = normalizeLead(sheetName, index, headers, row);
        leads.push(lead);
        normalizedRows.push(lead);
      }
    });

    sheets[sheetName] = normalizedRows;
  }

  const data = {
    generated_at: generatedAt,
    workbook_path: workbookPath,
    candidate,
    cv_preview: cvText.slice(0, 1200),
    strong_background: STRONG_BACKGROUND,
    sheets,
    leads,
    templates,
    stats: {
      sheet_count: workbook.SheetNames.length,
      lead_count: leads.length,
      template_count: templates.length,
    },
  };

  writeJson(LEADS_JSON, data);
  console.log(`Imported ${leads.length} leads and ${templates.length} templates from ${workbookPath}`);
}

main();
