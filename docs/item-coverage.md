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
- granted skills (`Grants Skill: Parry`, `Grants Skill: Level 16 Chaos Bolt`)
- implicit, prefix, suffix, unique, corruption, enchant, rune,
  fractured, crafted, veiled, desecrated, sanctified and unscalable lines
- corrupted, twice corrupted, mirrored, split, unidentified
- influences and special flags

## Searchable

- corrupted items and their extra rune sockets
- soul cores, runes, idols and ancient augments socketed into equipment
  (their implicit line is searched in GGG's `rune` group)
- fixed and variable unique modifiers, including corrupted rolls outside the normal range
- rare prefixes, suffixes and implicits
- cluster jewel modifiers with the shared colour rules
- local defence rolls on uniques
- corruption enhancements (GGG's `enchant` group)
- presence-only modifiers such as `Immune to Maim`
- socket count as an optional, minimum-only filter (off by default)
- granted skills as an optional exact-base search (off by default)
- runes, soul cores, idols, ancient augments, omens and essences as items
  through GGG's bulk exchange
- unidentified items by base and `identified: false`
- artefact/currency items with a GGG exchange id

## Manual search

- one search field across uniques, equipment bases, gems, currency and other
  obtainable base classes
- gems are listed with their real game-data variants (base, Vaal and
  transfigured names such as `Hexblast of Contradiction`)
- unique results are highlighted in the unique colour
- gems use gem level and quality; support/meta gem class is preserved
- gem level above the gem's game-data maximum (for example Enlighten 4)
  automatically marks the gem corrupted
- corrupted gems toggle the corrupted state only; they do not expose mod rows
- the manual item can be reopened from its price result to adjust a mistake
- currency items route through the official exchange
- maps/tablets still need their dedicated tier/property builder and are not yet
  complete in the manual search

## Not yet supported

- PoE2 maps and tablets as price checks
- unidentified unique pricing
- bulk exchange for anything other than currency-type items and divination cards

Currency-type items are supported through the official bulk exchange when GGG's static item
index gives them an exchange id. Delirium orbs are supported wherever that id exists.

This list is deliberately explicit. A modifier being visible on an item does
not automatically mean the item category has a complete price-check path.
