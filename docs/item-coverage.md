# Item coverage

A checkbox list of what Sarn can read from an item and what can be searched.
This is internal; public release notes stay player-facing.

## Parsed from the clipboard

- item class, rarity, name and base type
- item level, quality, requirements
- armour, evasion, energy shield, ward, block, spirit
- weapon damage, attack speed, critical chance, range
- stack size, map tier, area level, gem level/quality
- rune sockets and links
- implicit, prefix, suffix, unique, corruption, enchant, rune,
  fractured, crafted, veiled, desecrated, sanctified and unscalable lines
- corrupted, twice corrupted, mirrored, split, unidentified
- influences and special flags

## Searchable

- corrupted items and their extra rune sockets
- soul cores, runes, idols and ancient augments socketed into equipment
  (their implicit line is searched in GGG's `rune` group)
- fixed and variable unique modifiers
- rare prefixes, suffixes and implicits
- local defence rolls on uniques
- corruption enhancements (GGG's `enchant` group)
- presence-only modifiers such as `Immune to Maim`
- socket count is displayed on the item card, but not sent as a trade filter
  until GGG's exact augment-socket field is verified
- runes, soul cores, idols, ancient augments, omens and essences as items
  through GGG's bulk exchange
- artefact/currency items with a GGG exchange id

## Not yet supported

- PoE2 maps and tablets as price checks
- unidentified unique pricing
- bulk exchange for anything other than currency-type items and divination cards

Currency-type items are supported through the official bulk exchange: runes,
soul cores, idols, ancient augments, omens and essences when GGG's static item
index gives them an exchange id. Delirium orbs are supported wherever GGG's
index has a matching id.

This list is deliberately explicit. A modifier being visible on an item does
not automatically mean the item category has a complete price-check path.
