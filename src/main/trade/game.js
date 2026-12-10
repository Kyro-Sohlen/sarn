'use strict';

/**
 * Per-game trade endpoints and cache suffixes. PoE1 and PoE2 must never share a
 * cache file or a search URL; the parser and query builder are shared.
 */
const GAMES = {
  poe1: {
    id: 'poe1',
    name: 'Path of Exile 1',
    data: 'https://www.pathofexile.com/api/trade/data',
    api: 'https://www.pathofexile.com/api/trade',
    search: 'https://www.pathofexile.com/api/trade/search',
    fetch: 'https://www.pathofexile.com/api/trade/fetch',
    exchange: 'https://www.pathofexile.com/api/trade/exchange',
    site: 'https://www.pathofexile.com/trade',
    cache: 'poe1',
    realm: ''
  },
  poe2: {
    id: 'poe2',
    name: 'Path of Exile 2',
    data: 'https://www.pathofexile.com/api/trade2/data',
    api: 'https://www.pathofexile.com/api/trade2',
    search: 'https://www.pathofexile.com/api/trade2/search/poe2',
    fetch: 'https://www.pathofexile.com/api/trade2/fetch',
    exchange: 'https://www.pathofexile.com/api/trade2/exchange/poe2',
    site: 'https://www.pathofexile.com/trade2',
    cache: 'poe2',
    realm: '/poe2'
  }
};

function gameConfig(game) {
  return GAMES[game] || GAMES.poe1;
}

function normalizeGame(game) {
  return game === 'poe2' ? 'poe2' : 'poe1';
}

module.exports = { GAMES, gameConfig, normalizeGame };
