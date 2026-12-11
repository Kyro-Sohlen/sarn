# Roll classification and modifier tags

**Date:** 2026-12-11
**Scope:** PoE1 + PoE2 clipboard parser, modifier domains, and query labels.

## What is checked

- advanced modifier headers (`{ Prefix Modifier … }`, `{ Rune Modifier … }`, …)
- inline suffixes (`(rune)`, `(crafted)`, `(soul core)`, …)
- database modifier domains for both games
- parser type/label → resolver type → trade stat group

No trade request is needed for this check.

## Parser classes

| Roll | Header / marker | Type | Label |
| --- | --- | --- | --- |
| prefix | `Prefix Modifier` | explicit | prefix |
| suffix | `Suffix Modifier` | explicit | suffix |
| implicit | `Implicit Modifier` | implicit | implicit |
| corruption implicit | `Corruption Implicit` | implicit | corrupted |
| corruption enhancement | `Corruption Enhancement` | enchant | corrupted |
| fractured | `Fractured … Modifier` | fractured | fractured |
| crafted | `Crafted … Modifier` | crafted | crafted |
| veiled | `Veiled … Modifier` | veiled | veiled |
| enchant | `Enchanted / Enchantment` | enchant | enchant |
| rune | `Rune Modifier` / `(rune)` | rune | rune |
| soul core | `Soul Core Modifier` / `(soul core)` | rune | soulcore |
| augment | `Augment Modifier` / `(augment)` | rune | augment |
| desecrated | `Desecrated … Modifier` | desecrated | desecrated |
| sanctified | `Sanctified Modifier` | sanctified | sanctified |
| scourge | `Scourge … Modifier` | scourge | scourge |
| delve implicit | `Delve Implicit Modifier` | implicit | delve |
| synthesised implicit | `Synthesised Implicit Modifier` | implicit | synthesised |
| foulborn | `Foulborn … Modifier` | explicit | foulborn |
| cluster notable | `Cluster Jewel Notable` | explicit | cluster |
| cluster enchant | `Cluster Jewel Enchant` | enchant | enchant |
| Searing Exarch | `Searing Exarch Implicit` | implicit | searing |
| Eater of Worlds | `Eater of Worlds Implicit` | implicit | eater |
| Shaper / Elder / Crusader / Redeemer / Hunter / Warlord | matching influence header | implicit | influence name |
| unique | `Unique Modifier` | explicit | unique |

The generic `Implicit` rule is evaluated **after** all specific implicit families, so
Delve/Synthesised/influence headers do not collapse back to plain implicit.

## Database domains

### PoE 1

`unique_explicit`, `base_implicit`, `explicit_prefix`, `explicit_suffix`,
`eldritch_eater`, `eldritch_searing`, `synthesised_implicit`, `scourge`,
`socketed_gem_or_rune`, `crafted`, `foulborn`, `cluster_notable`,
`corrupted_implicit`, `cluster_enchant`, `veiled`, `delve_implicit`,
`influence_crusader`, `influence_elder`, `influence_hunter`,
`influence_redeemer`, `influence_shaper`, `influence_warlord`, plus
`scalability`/`map` meta domains.

### PoE 2

`unique_explicit`, `explicit_prefix`, `explicit_suffix`, `rune`, `base_implicit`,
`crafted`, `veiled`, `corrupted_implicit`, `desecrated`, `enchant`, plus
`fractured`/`sanctified`/`socketed_gem_or_rune` domains that currently have no
rows in this 1.0 export.

## Confirmed gaps / limits

1. **Soul cores have no separate GGG modifier domain in the exported data.**
   Socketed soul-core rolls are stored under the `rune` domain. Sarn now gives them
   the `soulcore` label when the clipboard header or `(soul core)` marker says so,
   but the actual query remains the rune group.
2. **No advanced headers:** when the client prints plain lines, Sarn can identify
   suffix-marked rolls but cannot prove ordinary prefix vs suffix. It treats the
   first mod block as implicit and the rest as explicit.
3. **Unknown future headers:** unknown headers remain `unknown`, never silently
   explicit. New families need a rule.
4. PoE2 currently has no rows for `fractured` or `sanctified`; the header rules
   exist for when they appear.
5. A socketed line without a header or suffix is indistinguishable from a normal
   implicit. Sarn does not guess.

## Verification

- `test/support-parser.test.mjs` covers all header families and labels.
- `test/mod-query.test.mjs` covers query/domain behavior for the resolved rolls.
- Full suite: **85 tests** after adding synthesised/delve/foulborn/cluster/soul-core/augment.
