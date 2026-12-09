/** Public contract for the local matrix recognition engine. */

export type ModifierDomain =
  | 'explicit_prefix'
  | 'explicit_suffix'
  | 'unique_explicit'
  | 'base_implicit'
  | 'synthesised_implicit'
  | 'corrupted_implicit'
  | 'delve_implicit'
  | 'fractured'
  | 'crafted'
  | 'veiled'
  | 'enchant'
  | 'foulborn'
  | 'scourge'
  | 'eldritch_searing'
  | 'eldritch_eater'
  | `influence_${'shaper' | 'elder' | 'crusader' | 'redeemer' | 'hunter' | 'warlord'}`
  | 'cluster_enchant'
  | 'cluster_notable'
  | 'socketed_gem_or_rune'
  | 'scalability'
  | 'map'
  | 'unknown_unclassified';

export interface ParsedMod {
  text: string;
  display?: string;
  type?: string;
  label?: string | null;
  values?: number[];
  bounds?: { min: number; max: number } | null;
  parts?: Array<{ min: number; max: number; value: number }>;
  statId?: string | null;
  unscalable?: boolean;
  [key: string]: unknown;
}

export interface StatClassification {
  normalized: string;
  domain: ModifierDomain;
  domainLabel: string;
  kind: string;
  origin?: string | null;
  affix?: string | null;
  influence?: string | null;
  multiRoll?: boolean;
  confidence: 'exact' | 'local' | 'none';
  tradeStat?: { stat_id: string; stat_text: string; stat_type: string } | null;
  tradeStats?: Array<{ stat_id: string; stat_text: string; stat_type: string }>;
}

export interface EnrichedStat extends ParsedMod {
  classification: StatClassification;
}

export interface UniqueCandidate {
  id: number;
  name: string;
  base: string;
  hits: number;
  precision: number;
  recall: number;
  score: number;
}

export interface RecognitionResult {
  engine: 'local-matrix';
  base: {
    id: number;
    name: string;
    class: string | null;
    subType: string | null;
    tags: Record<string, boolean>;
    properties: Record<string, unknown>;
    pools: Array<{ pool: string; domain_code: string; mod_count: number }>;
  } | null;
  rarityRules: Array<Record<string, unknown>>;
  uniqueCandidates: UniqueCandidate[];
  selectedUnique: UniqueCandidate | null;
  stats: EnrichedStat[];
  unresolved: number;
}
