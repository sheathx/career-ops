#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

const HERE = dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = resolve(HERE, '../..');
export const INTEGRATION_DIR = HERE;
export const DATA_DIR = join(ROOT_DIR, 'data', 'raheem');
export const OUTPUT_DIR = join(ROOT_DIR, 'output', 'raheem_pipeline');
export const WORKBOOK_PATH = join(INTEGRATION_DIR, 'leads.xlsx');
export const LEADS_JSON = join(DATA_DIR, 'leads.json');
export const STATUS_TSV = join(DATA_DIR, 'outreach_status.tsv');
export const PIPELINE_CONFIG = join(INTEGRATION_DIR, 'pipeline.config.json');
export const PROFILE_PATH = join(ROOT_DIR, 'config', 'profile.yml');
export const CV_PATH = join(ROOT_DIR, 'cv.md');

export const STRONG_BACKGROUND = [
  'Systems Engineer',
  'CS student',
  '4+ years IT support and systems experience',
  'endpoint compliance',
  'remote-work readiness',
  'software rollout support',
  'Azure Virtual Desktop',
  'VPN validation',
  'BeyondTrust',
  'SCCM',
  'BitLocker',
  'SentinelOne/S1',
  'Zscaler',
  'technical documentation',
];

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

export function writeJson(path, data) {
  ensureDir(dirname(path));
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

export function loadProfile() {
  const raw = readFileSync(PROFILE_PATH, 'utf-8');
  return yaml.load(raw) ?? {};
}

export function loadCandidateContext() {
  const profile = loadProfile();
  let pipeline = {};
  if (existsSync(PIPELINE_CONFIG)) {
    pipeline = readJson(PIPELINE_CONFIG);
  }
  const pipelineCandidate = pipeline?.candidate ?? {};
  return {
    profile,
    pipeline,
    candidate: {
      name: pipelineCandidate.name ?? profile?.candidate?.full_name ?? 'Raheem Burgess',
      email: pipelineCandidate.email ?? profile?.candidate?.email ?? 'raheemburgess86@gmail.com',
      location: pipelineCandidate.location ?? profile?.candidate?.location ?? 'Kingston, Jamaica',
      linkedin: profile?.candidate?.linkedin ?? 'linkedin.com/in/raheemkhalidburgess',
      github: profile?.candidate?.github ?? 'github.com/sheathx',
      portfolio_url: profile?.candidate?.portfolio_url ?? 'https://sheathx.github.io/',
      u_s_authorization: pipelineCandidate.u_s_authorization ?? '',
      canada_authorization: pipelineCandidate.canada_authorization ?? '',
    },
  };
}

export function loadPipelineConfig() {
  return readJson(PIPELINE_CONFIG);
}

export function loadCvText() {
  if (!existsSync(CV_PATH)) return '';
  return readFileSync(CV_PATH, 'utf-8');
}

export function slugify(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function normalizeWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function toArray(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (value == null || value === '') return [];
  return String(value)
    .split(/[|;,\n]/)
    .map(item => item.trim())
    .filter(Boolean);
}

export function coerceDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).trim();
  return d.toISOString().slice(0, 10);
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function plusDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function pick(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}

export function clamp(value, min = 0, max = 5) {
  return Math.max(min, Math.min(max, value));
}
