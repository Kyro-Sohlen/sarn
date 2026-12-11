PRAGMA foreign_keys = ON;

-- schema_version is stored in dataset_meta (currently 3: unique_mods has
-- condition/min/max/variable columns).

CREATE TABLE IF NOT EXISTS dataset_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_classes (
  id INTEGER PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  name TEXT NOT NULL,
  UNIQUE (game_id, name)
);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS item_bases (
  id INTEGER PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  name TEXT NOT NULL,
  class_id INTEGER REFERENCES item_classes(id),
  sub_type TEXT,
  drop_level INTEGER,
  req_level INTEGER,
  req_str INTEGER,
  req_dex INTEGER,
  req_int INTEGER,
  armour_min REAL,
  armour_max REAL,
  evasion_min REAL,
  evasion_max REAL,
  energy_shield_min REAL,
  energy_shield_max REAL,
  ward_min REAL,
  ward_max REAL,
  block_chance REAL,
  movement_penalty REAL,
  implicit TEXT,
  implicit_ids_json TEXT NOT NULL DEFAULT '[]',
  damage_min REAL,
  damage_max REAL,
  attack_speed REAL,
  crit_chance REAL,
  weapon_range REAL,
  socket_limit INTEGER,
  properties_json TEXT NOT NULL DEFAULT '{}',
  influence_tags_json TEXT NOT NULL DEFAULT '{}',
  tags_json TEXT NOT NULL DEFAULT '{}',
  is_synthetic INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game_id, name, sub_type)
);

CREATE TABLE IF NOT EXISTS item_base_tags (
  base_id INTEGER NOT NULL REFERENCES item_bases(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (base_id, tag_id)
);

CREATE TABLE IF NOT EXISTS rarity_slot_rules (
  id INTEGER PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  item_category TEXT NOT NULL,
  rarity TEXT NOT NULL,
  prefix_slots INTEGER NOT NULL DEFAULT 0,
  suffix_slots INTEGER NOT NULL DEFAULT 0,
  implicit_slots INTEGER NOT NULL DEFAULT 0,
  crafted_slots INTEGER NOT NULL DEFAULT 0,
  veiled_slots INTEGER NOT NULL DEFAULT 0,
  fractured_slots INTEGER NOT NULL DEFAULT 0,
  synthesised_slots INTEGER NOT NULL DEFAULT 0,
  enchant_slots INTEGER NOT NULL DEFAULT 0,
  corrupted_slots INTEGER NOT NULL DEFAULT 0,
  scourge_slots INTEGER NOT NULL DEFAULT 0,
  eldritch_slots INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game_id, item_category, rarity)
);

CREATE TABLE IF NOT EXISTS modifier_domains (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  kind TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS modifiers (
  id INTEGER PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  key TEXT NOT NULL,
  domain_id INTEGER NOT NULL REFERENCES modifier_domains(id),
  origin TEXT,
  type TEXT,
  affix TEXT,
  influence TEXT,
  generation TEXT,
  level INTEGER,
  group_name TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  weights_json TEXT NOT NULL DEFAULT '[]',
  trade_hashes_json TEXT NOT NULL DEFAULT '{}',
  multi_roll INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game_id, key, domain_id)
);

CREATE TABLE IF NOT EXISTS modifier_texts (
  id INTEGER PRIMARY KEY,
  modifier_id INTEGER NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  normalized TEXT NOT NULL,
  stat_order_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_modifier_texts_normalized ON modifier_texts(normalized);

CREATE TABLE IF NOT EXISTS modifier_trade_stats (
  modifier_id INTEGER NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE,
  stat_id TEXT NOT NULL,
  stat_text TEXT,
  stat_type TEXT,
  PRIMARY KEY (modifier_id, stat_id)
);

CREATE TABLE IF NOT EXISTS trade_stat_texts (
  id INTEGER PRIMARY KEY,
  normalized TEXT NOT NULL,
  stat_type TEXT NOT NULL,
  stat_id TEXT NOT NULL,
  stat_text TEXT NOT NULL,
  UNIQUE (normalized, stat_type, stat_id)
);
CREATE INDEX IF NOT EXISTS idx_trade_stat_texts_lookup ON trade_stat_texts(normalized, stat_type);

CREATE TABLE IF NOT EXISTS base_mod_pools (
  base_id INTEGER NOT NULL REFERENCES item_bases(id) ON DELETE CASCADE,
  pool TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  mod_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (base_id, pool, domain_code)
);

CREATE TABLE IF NOT EXISTS modifier_weight_tags (
  modifier_id INTEGER NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  weight INTEGER NOT NULL,
  PRIMARY KEY (modifier_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_modifier_weight_tags_tag ON modifier_weight_tags(tag);
CREATE INDEX IF NOT EXISTS idx_item_base_tags_tag ON item_base_tags(tag_id);

-- Exact per-base eligibility, derived from spawn tags and weights.
CREATE VIEW IF NOT EXISTS base_eligible_mods AS
SELECT b.id AS base_id, m.id AS modifier_id, d.code AS domain_code, SUM(w.weight) AS weight
FROM item_bases b
JOIN item_base_tags bt ON bt.base_id = b.id
JOIN tags t ON t.id = bt.tag_id
JOIN modifier_weight_tags w ON w.tag = t.name
JOIN modifiers m ON m.id = w.modifier_id
JOIN modifier_domains d ON d.id = m.domain_id
WHERE m.level IS NULL OR m.level <= 100
GROUP BY b.id, m.id, d.code
HAVING SUM(w.weight) > 0;

CREATE TABLE IF NOT EXISTS base_influences (
  base_id INTEGER NOT NULL REFERENCES item_bases(id) ON DELETE CASCADE,
  influence TEXT NOT NULL,
  canonical TEXT,
  tag TEXT,
  PRIMARY KEY (base_id, influence)
);

CREATE TABLE IF NOT EXISTS unique_items (
  id INTEGER PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  name TEXT NOT NULL,
  base_id INTEGER REFERENCES item_bases(id),
  UNIQUE (game_id, name, base_id)
);

CREATE TABLE IF NOT EXISTS unique_variants (
  id INTEGER PRIMARY KEY,
  unique_id INTEGER NOT NULL REFERENCES unique_items(id) ON DELETE CASCADE,
  label TEXT,
  definition TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS unique_mods (
  id INTEGER PRIMARY KEY,
  unique_id INTEGER NOT NULL REFERENCES unique_items(id) ON DELETE CASCADE,
  variant_id INTEGER REFERENCES unique_variants(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  normalized TEXT NOT NULL,
  implicit INTEGER NOT NULL DEFAULT 0,
  multi_roll INTEGER NOT NULL DEFAULT 0,
  condition TEXT,
  min_value REAL,
  max_value REAL,
  parts_json TEXT NOT NULL DEFAULT '[]',
  variant_tag TEXT,
  variable INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_unique_mods_normalized ON unique_mods(normalized);

CREATE TABLE IF NOT EXISTS unique_signatures (
  unique_id INTEGER NOT NULL REFERENCES unique_items(id) ON DELETE CASCADE,
  normalized TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (unique_id, normalized)
);

CREATE TABLE IF NOT EXISTS cluster_rules (
  id INTEGER PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  base_name TEXT NOT NULL,
  size TEXT,
  min_passives INTEGER,
  max_passives INTEGER,
  notables_json TEXT NOT NULL DEFAULT '[]',
  small_passives_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE (game_id, base_name)
);

CREATE TABLE IF NOT EXISTS classification_aliases (
  normalized TEXT NOT NULL,
  modifier_id INTEGER NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE,
  stat_id TEXT,
  confidence TEXT NOT NULL DEFAULT 'local',
  PRIMARY KEY (normalized, modifier_id)
);

CREATE INDEX IF NOT EXISTS idx_modifiers_domain ON modifiers(domain_id);
CREATE INDEX IF NOT EXISTS idx_base_pools_base ON base_mod_pools(base_id);
CREATE INDEX IF NOT EXISTS idx_unique_items_base ON unique_items(base_id);
CREATE INDEX IF NOT EXISTS idx_item_bases_name_nocase ON item_bases(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_unique_items_name_nocase ON unique_items(name COLLATE NOCASE);
