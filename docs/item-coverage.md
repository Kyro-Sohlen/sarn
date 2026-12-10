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

## Not yet supported

- PoE2 currency items as price checks
- omens
- essences
- delirium orbs
- soul cores/runes bought as standalone items
- idols and ancient augments bought as standalone items
- PoE2 maps and tablets as price checks
- unidentified unique pricing
- bulk exchange for anything other than divination cards

This list is deliberately explicit. A modifier being visible on an item does
not automatically mean the item category has a complete price-check path.
