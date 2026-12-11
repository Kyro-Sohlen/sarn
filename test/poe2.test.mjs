import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseItem, shouldPriceAsCurrency } = require('../src/main/trade/item-parser.js');
const { buildQuery } = require('../src/main/trade/query.js');
const { categoryFor } = require('../src/main/trade/categories.js');
const { gameForProcess } = require('../src/main/game-watch.js');

const poe2Item = `Item Class: Quarterstaves
Rarity: Rare
Doom Song
Long Quarterstaff
--------
Physical Damage: 42-78
Critical Strike Chance: 10.00%
Attacks per Second: 1.40
--------
Item Level: 80
--------
{ Prefix Modifier "Wicked" (Tier: 6) — Physical, Damage }
72% increased Physical Damage
{ Prefix Modifier "Flaming" (Tier: 6) — Elemental, Fire, Damage }
Adds 22 to 46 Fire Damage
--------
`;

test('detects the running game from its process name', () => {
  assert.equal(gameForProcess('PathOfExile2'), 'poe2');
  assert.equal(gameForProcess('PathOfExile2Steam'), 'poe2');
  assert.equal(gameForProcess('PathOfExileSteam'), 'poe1');
  assert.equal(gameForProcess('PathOfExile_x64'), 'poe1');
  assert.equal(gameForProcess('PathOfExile2Launcher'), '');
  assert.equal(gameForProcess('notepad'), '');
});

test('PoE2 Steam is distinguished from PoE1 by path and title', () => {
  assert.equal(
    gameForProcess('PathOfExileSteam', {
      title: 'Path of Exile 2',
      path: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe'
    }),
    'poe2'
  );
  assert.equal(
    gameForProcess('PathOfExileSteam', {
      title: 'Path of Exile',
      path: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile\\PathOfExileSteam.exe'
    }),
    'poe1'
  );
});

test('parses a PoE2 quarterstaff with its mods', () => {
  const parsed = parseItem(poe2Item);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.itemClass, 'Quarterstaves');
  assert.equal(parsed.item.rarity, 'rare');
  assert.equal(parsed.item.baseType, 'Long Quarterstaff');
  assert.equal(parsed.item.mods.length, 2);
  assert.equal(categoryFor(parsed.item.itemClass, null, 'poe2'), 'weapon.warstaff');
});

test('PoE2 property filters use equipment_filters and type ilvl', () => {
  const item = parseItem(poe2Item).item;
  const body = buildQuery(
    item,
    [
      { id: 'weapon.dps', min: 50 },
      { id: 'misc.ilvl', min: 75 }
    ],
    { category: 'weapon.warstaff', game: 'poe2' }
  );
  const filters = body.query.filters;
  assert.equal(filters.type_filters.filters.category.option, 'weapon.warstaff');
  assert.equal(filters.equipment_filters.filters.dps.min, 50);
  assert.equal(filters.type_filters.filters.ilvl.min, 75);
});


test('rune daggers are weapons, not rune currency', () => {
  assert.equal(shouldPriceAsCurrency({ itemClass: 'Rune Daggers', rarity: 'unique' }, 'poe1'), false);
  assert.equal(shouldPriceAsCurrency({ itemClass: 'Rune Daggers', rarity: 'unique' }, 'poe2'), false);
  assert.equal(shouldPriceAsCurrency({ itemClass: 'Runes', rarity: 'currency' }, 'poe2'), true);
});

test('soul cores route as currency items', () => {
  assert.equal(shouldPriceAsCurrency({ itemClass: 'SoulCore', rarity: 'currency' }), true);
  assert.equal(shouldPriceAsCurrency({ itemClass: 'Soul Cores', rarity: 'currency' }), true);
});
