import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getEngine } = require('../src/main/data/matrix/engine.js');
const { parseItem } = require('../src/main/trade/item-parser.js');
const { manualItemText, rollText } = await import('../src/renderer/js/views/manual.js');

test('manual search finds uniques and accepts base names', () => {
  const engine = getEngine();
  const byName = engine.searchUniques('twyzel');
  assert.equal(byName[0].name, 'Twyzel');
  assert.equal(byName[0].hasCurrent, true);
  const byBase = engine.searchUniques('blasting wand');
  assert.ok(byBase.some((item) => item.name === 'Twyzel'));
});

test('manual unique exposes current and legacy variants with their real bases', () => {
  const unique = getEngine().manualUnique(1322);
  const current = unique.variants.find((variant) => variant.current);
  const legacy = unique.variants.filter((variant) => !variant.current);
  assert.equal(current.base, 'Blasting Wand');
  assert.ok(legacy.length >= 2);
  assert.ok(legacy.every((variant) => variant.base === 'Sage Wand'));
  assert.ok(current.mods.some((mod) => /Physical Damage/.test(mod.text)));
});

test('an OCR item can be opened as an editable manual item', () => {
  const ctx = {
    manual: {
      item: {
        name: 'Twyzel',
        base: 'Blasting Wand',
        class: 'Wands',
        rarity: 'unique',
        corrupted: false,
        unidentified: false
      },
      unique: null,
      variantId: null,
      ilvl: 85,
      quality: 0,
      mods: [
        { text: 'Cannot roll Caster Modifiers', implicit: true },
        { text: '136% increased Physical Damage', implicit: false },
        { text: 'Adds 8 to 13 Physical Damage', implicit: false }
      ],
      corruptions: []
    }
  };
  const text = manualItemText(ctx);
  assert.match(text, /Rarity: Unique/);
  assert.match(text, /Twyzel/);
  assert.match(text, /136% increased Physical Damage/);
  const parsed = parseItem(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.mods.length, 3);
});

test('manual corrupted implicits are searchable and produce valid item text', () => {  const engine = getEngine();
  const corruptions = engine.corruptionMods('lightning');
  assert.ok(corruptions.length > 0);

  const unique = engine.manualUnique(1322);
  const variant = unique.variants.find((entry) => entry.current);
  const ctx = {
    league: 'Covens',
    manual: {
      unique,
      variantId: variant.id,
      ilvl: 85,
      quality: 0,
      mods: variant.mods.map((mod) => ({
        text: rollText(mod.text),
        implicit: Boolean(mod.implicit)
      })),
      corruptions: [
        {
          text: rollText('(3-5) to (55-60) Added Lightning Damage'),
          original: '(3-5) to (55-60) Added Lightning Damage'
        }
      ]
    }
  };
  const text = manualItemText(ctx);
  assert.match(text, /Item Class: Wands/);
  assert.match(text, /Blasting Wand/);
  assert.match(text, /Corrupted/);
  assert.doesNotMatch(text, /Cannot roll Caster Modifiers/);
  const parsed = parseItem(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.corrupted, true);
  assert.equal(parsed.item.mods[0].type, 'implicit');
  assert.match(parsed.item.mods[0].text, /Lightning Damage/);
});
