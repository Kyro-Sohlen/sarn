'use strict';

const { execFile } = require('node:child_process');

const TITLES = {
  poe1: 'Path of Exile',
  poe2: 'Path of Exile 2'
};

function activate(title) {
  return new Promise((resolve) => {
    const script = [
      '$ws = New-Object -ComObject WScript.Shell',
      'try {',
      `  if ($ws.AppActivate('${title.replace(/'/g, "''")}')) { 'ok' } else { 'no' }`,
      "} catch { 'error' }"
    ].join('; ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 3000 },
      (error, stdout) => {
        if (error) {
          resolve(false);
          return;
        }
        resolve(String(stdout).trim() === 'ok');
      }
    );
  });
}

/** Bring the game window back to the foreground before sending Ctrl+C. */
async function focusGame(profile = 'poe1') {
  const order = profile === 'poe2' ? [TITLES.poe2, TITLES.poe1] : [TITLES.poe1, TITLES.poe2];
  for (const title of order) {
    if (await activate(title)) return { ok: true, title };
  }
  return { ok: false };
}

module.exports = { focusGame };
