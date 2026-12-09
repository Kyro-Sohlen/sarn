import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { uniqueDust } = require('../src/main/trade/dust');

// PoEDB: Original Sin val 1128.89 => 2,822,225 at ilvl 84, 3,951,115 at q20.
const base = { rarity: 'unique', name: 'Original Sin', itemLevel: 84, quality: 0 };
assert.equal(uniqueDust(base).value, 2822225);
assert.equal(uniqueDust({ ...base, quality: 20 }).value, 3951115);
assert.equal(uniqueDust({ ...base, itemLevel: 65 }).value, 141110);
assert.equal(uniqueDust({ ...base, itemLevel: undefined }), null);
assert.equal(uniqueDust({ rarity: 'rare', name: 'Original Sin' }), null);

const belt = uniqueDust({ rarity: 'unique', name: 'Ceinture of Benevolence', itemLevel: 84, quality: 0 });
assert.equal(belt.value, 9900);

console.log('dust tests passed: ilvl84, q20, ilvl65, missing ilvl rejected, rare rejection, low-tier unique');
