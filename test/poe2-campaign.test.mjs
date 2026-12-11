import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const campaign = JSON.parse(
  fs.readFileSync(new URL('../data/poe2-campaign.json', import.meta.url), 'utf8')
);

test('PoE2 campaign includes only Acts 1-4 guidance', () => {
  assert.equal(campaign.game, 'poe2');
  assert.equal(campaign.verified, false);
  assert.deepEqual(campaign.acts.map((act) => act.id), ['act1', 'act2', 'act3', 'act4']);
  assert.equal(campaign.acts.length, 4);
});

test('every PoE2 act has its town and useful area guidance', () => {
  const expectedTowns = {
    act1: 'Clearfell Encampment',
    act2: 'The Ardura Caravan',
    act3: 'Ziggurat Encampment',
    act4: 'Kingsmarch'
  };
  let zones = 0;
  for (const act of campaign.acts) {
    assert.equal(act.town, expectedTowns[act.id]);
    assert.ok(act.zones.some((zone) => zone.name === act.town), `${act.id} has its town`);
    for (const zone of act.zones) {
      zones += 1;
      assert.ok(Array.isArray(zone.objectives) && zone.objectives.length === 0);
      assert.ok(Array.isArray(zone.guide), `${zone.name} has a guide array`);
      if (zone.name !== act.town) {
        assert.ok(zone.guide.length > 0, `${zone.name} has at least one guide step`);
      }
    }
  }
  assert.equal(zones, 75);
});

test('PoE2 Acts 5 and 6 are intentionally pending', () => {
  assert.equal(campaign.acts.some((act) => /act5|act6/i.test(act.id)), false);
  assert.match(campaign.notes, /Acts 5-6 are intentionally absent/i);
});
