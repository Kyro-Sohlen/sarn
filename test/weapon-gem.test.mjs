import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { parseItem } = require('../src/main/trade/item-parser.js');
const { buildGemQuery, gemFilterRows, mapListing, marketPriceWarning, cleanTradeModText } = require('../src/main/trade/client.js');
const { uniqueDust } = require('../src/main/trade/dust.js');

const rebuke = parseItem(fs.readFileSync(path.join(process.cwd(), 'test/fixtures/rebuke-vaal.txt'), 'utf8')).item;

test('trade total DPS excludes chaos; dust counts corruption', () => {
  assert.equal(rebuke.weapon.dps, 844.7);
  assert.equal(rebuke.weapon.pdps, 329.2);
  assert.equal(rebuke.weapon.edps, 515.6);
  assert.equal(rebuke.weapon.cdps, 161.5);
  assert.equal(uniqueDust(rebuke).value, 61180);
});

test('single-ended damage ranges use average damage bounds, not the high endpoint', () => {
  const lightning = rebuke.mods.find((mod) => /Lightning Damage/.test(mod.text));
  assert.deepEqual(lightning.values, [1, 230]);
  assert.deepEqual(lightning.bounds, { min: 105.5, max: 125.5 });
});

test('transfigured gems query by base skill and the gem discriminator', () => {
  const body = buildGemQuery(
    { baseType: 'Summon Reaper of Revenants', gemLevel: 20, gemLevelMax: true, gemTransfigured: true },
    { gemBaseType: 'Summon Reaper', discriminator: 'alt_x' }
  );
  assert.deepEqual(body.type, { discriminator: 'alt_x', option: 'Summon Reaper' });
  assert.equal(body.filters.misc_filters.filters.gem_transfigured, undefined);
});

test('gem level and quality are editable minimum filters', () => {
  const rows = gemFilterRows(
    { gemLevel: 19, quality: 20 },
    { mins: { 'gem.level': 20 }, maxs: {} }
  );
  const level = rows.find((row) => row.id === 'gem.level');
  assert.equal(level.min, 20);
  assert.equal(level.max, null);
  assert.equal(level.enabled, true);
  const quality = rows.find((row) => row.id === 'gem.quality');
  assert.equal(quality.min, 20);
});

test('gem listings expose level and quality instead of ilvl', () => {
  const listing = mapListing({
    id: 'gem-listing',
    listing: { price: { amount: 3, currency: 'chaos' }, account: { name: 'seller' } },
    item: {
      frameType: 4,
      frameTypeId: 'Gem',
      typeLine: 'Pact of Ghor',
      baseType: 'Pact of Ghor',
      ilvl: 0,
      properties: [
        { name: 'Level', values: [['19', 0]] },
        { name: 'Quality', values: [['+20%', 1]] }
      ]
    }
  });
  assert.equal(listing.gemLevel, 19);
  assert.equal(listing.gemLevelMax, false);
  assert.equal(listing.quality, 20);
});

test('gem corrupted search can be toggled for an uncorrupted gem', () => {
  const body = buildGemQuery(
    { baseType: 'Pyroclast Mine of Sabotage', gemLevel: 17, corrupted: false },
    { gemBaseType: 'Pyroclast Mine', discriminator: 'alt_x', corruptedOnly: true }
  );
  assert.equal(body.filters.misc_filters.filters.corrupted.option, 'true');
  assert.equal(body.type.option, 'Pyroclast Mine');
});

test('warns when ninja and live card prices are wildly different', () => {
  const warning = marketPriceWarning({
    ninjaChaos: 1,
    offers: [{ unitChaos: 3 }, { unitChaos: 5 }, { unitChaos: 5 }],
    volume: 0.1
  });
  assert.equal(warning.ninja, 1);
  assert.equal(warning.trade, 5);
  assert.equal(warning.best, 3);
  assert.equal(warning.count, 3);

  assert.equal(
    marketPriceWarning({
      ninjaChaos: 10,
      offers: [{ unitChaos: 9 }, { unitChaos: 10 }, { unitChaos: 11 }],
      volume: 10
    }),
    null
  );
});

test('cluster notable localization markers are stripped from listings', () => {
  assert.equal(
    cleanTradeModText(
      '1 Added Passive Skill is [affliction_notable_fuel_the_fight|Fuel the Fight]'
    ),
    '1 Added Passive Skill is Fuel the Fight'
  );

  const listing = mapListing({
    id: 'cluster-listing',
    listing: { price: { amount: 1, currency: 'divine' }, account: { name: 'seller' } },
    item: {
      rarity: 'rare',
      baseType: 'Large Cluster Jewel',
      typeLine: 'Large Cluster Jewel',
      ilvl: 83,
      explicitMods: [
        '1 Added Passive Skill is [affliction_notable_fuel_the_fight|Fuel the Fight]'
      ]
    }
  });
  assert.equal(listing.mods[0].text, '1 Added Passive Skill is Fuel the Fight');
});

test('imbued gems include their built-in support stat', () => {
  const body = buildGemQuery(
    { baseType: 'Kinetic Blast', gemLevel: 20, gemLevelMax: true, gemImbued: true },
    { gemBaseType: 'Kinetic Blast', supportIds: ['imbued.pseudo_built_in_support|3674002686'] }
  );
  assert.equal(body.filters.misc_filters.filters.gem_imbued.option, 'true');
  assert.equal(body.stats[0].filters[0].id, 'imbued.pseudo_built_in_support|3674002686');
});
