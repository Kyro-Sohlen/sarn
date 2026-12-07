#!/usr/bin/env node

/**
 * Validates the campaign JSON files against the documented shape.
 *
 * Usage: npm run validate:data
 * Exit code 1 on any error, so it can gate a commit or a release.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = join(ROOT, 'data');
const REWARD_TYPES = new Set(['passive', 'gem', 'respec', 'item', 'none']);

const errors = [];
const warnings = [];

function fail(file, message) {
  errors.push(`${file}: ${message}`);
}

function warn(file, message) {
  warnings.push(`${file}: ${message}`);
}

function checkString(file, value, label) {
  if (typeof value !== 'string' || value.trim() === '') fail(file, `${label} must be a non-empty string`);
}

function validate(file, data) {
  if (data.schemaVersion !== 1) fail(file, 'schemaVersion must be 1');
  if (data.game !== 'poe1' && data.game !== 'poe2') fail(file, 'game must be "poe1" or "poe2"');
  checkString(file, data.dataVersion, 'dataVersion');
  if (typeof data.verified !== 'boolean') fail(file, 'verified must be a boolean');
  if (!Array.isArray(data.acts)) return fail(file, 'acts must be an array');

  const actIds = new Set();
  const zoneNames = new Set();
  const questIds = new Set();

  for (const act of data.acts) {
    checkString(file, act.id, 'act.id');
    checkString(file, act.name, 'act.name');
    if (actIds.has(act.id)) fail(file, `duplicate act id "${act.id}"`);
    actIds.add(act.id);

    if (!Array.isArray(act.zones)) fail(file, `${act.id}.zones must be an array`);
    else {
      for (const zone of act.zones) {
        checkString(file, zone.name, `${act.id}.zones[].name`);
        const key = String(zone.name).toLowerCase();
        if (zoneNames.has(key)) warn(file, `duplicate zone name "${zone.name}"`);
        zoneNames.add(key);
      }
    }

    if (!Array.isArray(act.quests)) {
      fail(file, `${act.id}.quests must be an array`);
    } else {
      for (const quest of act.quests) {
        checkString(file, quest.id, `${act.id}.quests[].id`);
        checkString(file, quest.name, `${act.id}.quests[].name`);
        checkString(file, quest.zone, `${act.id}.quests[].zone`);
        if (questIds.has(quest.id)) fail(file, `duplicate quest id "${quest.id}"`);
        questIds.add(quest.id);
        if (typeof quest.verified !== 'boolean') warn(file, `${quest.id}: no verified flag`);
        if (!quest.reward || !REWARD_TYPES.has(quest.reward.type)) {
          fail(file, `${quest.id}: reward.type must be one of ${[...REWARD_TYPES].join(', ')}`);
        }
        if (quest.reward && quest.reward.type === 'passive' && !Number.isInteger(quest.reward.amount)) {
          fail(file, `${quest.id}: passive reward needs an integer amount`);
        }
      }
    }

    if (!Array.isArray(act.trials)) fail(file, `${act.id}.trials must be an array`);
  }

  if (data.game === 'poe2' && data.acts.length === 0) {
    warn(file, 'PoE 2 campaign data is still a skeleton');
  }
}

const files = readdirSync(DATA_DIR).filter((name) => name.endsWith('-campaign.json'));
if (files.length === 0) fail('data', 'no *-campaign.json files found');

for (const file of files) {
  const full = join(DATA_DIR, file);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(full, 'utf8'));
  } catch (error) {
    fail(file, `invalid JSON — ${error.message}`);
    continue;
  }
  validate(file, parsed);
}

for (const line of warnings) console.warn(`warn  ${line}`);
for (const line of errors) console.error(`error ${line}`);

if (errors.length) {
  console.error(`\n${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(1);
}

console.log(`ok    ${files.length} file(s) valid, ${warnings.length} warning(s)`);
