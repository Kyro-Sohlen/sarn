'use strict';

/**
 * Canonical stat-template normalization.
 * Numbers, signed values and ranges collapse to "#"; option IDs and leading
 * punctuation are removed; whitespace is collapsed. The same function is used
 * by ingestion, classification and unique-signature scoring.
 */
function normalizeStat(text) {
  return String(text || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:[-+]?\d+(?:\.\d+)?\s*[-\u2013]\s*)?[-+]?\d+(?:\.\d+)?\)/g, '#')
    .replace(/[-+]?\d+(?:\.\d+)?\s*[-\u2013]\s*[-+]?\d+(?:\.\d+)?/g, '#')
    .replace(/[-+]?\d+(?:\.\d+)?/g, '#')
    .replace(/^[^a-z#]+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { normalizeStat };
