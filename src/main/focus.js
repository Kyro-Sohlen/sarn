'use strict';

const { execFile } = require('node:child_process');

/**
 * Activate the game by process name, not window title: a browser tab called
 * "Path of Exile Wiki" must never steal the copy.
 */
function activate() {
  return new Promise((resolve) => {
    const script = [
      '$ws = New-Object -ComObject WScript.Shell',
      "$p = Get-Process | Where-Object { $_.ProcessName -like 'PathOfExile*' -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1",
      "if ($p -and $ws.AppActivate($p.Id)) { 'ok' } else { 'no' }"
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

async function focusGame() {
  const ok = await activate();
  return ok ? { ok: true } : { ok: false };
}

module.exports = { focusGame };
