'use strict';

/**
 * Owns the campaign tracker and the Client.txt watcher, and exposes a single
 * state/action surface to IPC. Restarts itself when the game profile or the log
 * path changes.
 */

const path = require('node:path');
const campaigns = require('../data/campaigns');
const { CampaignTracker } = require('./campaign-tracker');
const { ClientLogWatcher } = require('./log-watcher');

function createCampaignService({ settings, userDataDir, onChanged, tail = true }) {
  let tracker = null;
  let watcher = null;
  let loaded = null;
  let key = '';

  function status() {
    return watcher ? watcher.status() : { watching: false, path: null, size: 0, error: null };
  }

  function state() {
    const s = settings.get();
    const base = tracker ? tracker.state() : { ok: false, reason: 'no-data' };
    return {
      ...base,
      watching: status().watching,
      logPath: s.clientLogPath || null,
      logError: status().error,
      logSize: status().size,
      dataPath: loaded ? loaded.path : null,
      dataError: loaded && !loaded.ok ? loaded.reason : null
    };
  }

  function notify() {
    if (onChanged) onChanged(state());
  }

  function stop() {
    if (watcher) {
      watcher.removeAllListeners();
      watcher.stop();
    }
    watcher = null;
  }

  function start() {
    stop();
    const s = settings.get();
    key = `${s.gameProfile}|${s.clientLogPath || ''}`;
    loaded = campaigns.load(s.gameProfile);

    if (!loaded.ok) {
      tracker = null;
      notify();
      return;
    }

    tracker = new CampaignTracker({
      storePath: path.join(userDataDir, 'campaign-progress.json'),
      campaign: loaded.data
    });
    tracker.onChange = notify;

    watcher = new ClientLogWatcher();
    watcher.on('line', (line) => tracker.applyLine(line));
    watcher.on('prime', (lines) => {
      tracker.prime(lines);
      notify();
    });
    watcher.on('reset', notify);
    watcher.on('status', notify);

    if (tail && s.clientLogPath) watcher.start(s.clientLogPath);
    notify();
  }

  function restartIfNeeded() {
    const s = settings.get();
    if (`${s.gameProfile}|${s.clientLogPath || ''}` !== key) start();
  }

  function setCharacter(id) {
    if (tracker) tracker.setActive(String(id || ''));
    notify();
    return state();
  }

  function createCharacter(name) {
    if (!tracker) return state();
    const result = tracker.createCharacter(name);
    notify();
    return { ...state(), created: Boolean(result.ok), reason: result.reason || null };
  }

  function deleteCharacter(id) {
    if (tracker) tracker.deleteCharacter(String(id || ''));
    notify();
    return state();
  }

  function completeBefore() {
    if (tracker) tracker.completeBefore();
    notify();
    return state();
  }

  function toggle(payload = {}) {
    if (tracker) {
      tracker.toggle(String(payload.objectiveId || ''), Boolean(payload.done), payload.characterId || null);
    }
    notify();
    return state();
  }

  function refresh() {
    if (watcher) watcher.stop();
    start();
    return state();
  }

  return {
    start,
    stop,
    state,
    setCharacter,
    createCharacter,
    deleteCharacter,
    completeBefore,
    toggle,
    refresh,
    restartIfNeeded
  };
}

module.exports = { createCampaignService };
