'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');

function scriptPath() {
  const base = __dirname.includes('app.asar')
    ? __dirname.replace('app.asar', 'app.asar.unpacked')
    : __dirname;
  return path.join(base, 'assets', 'focus.ps1');
}

/**
 * Bring the game window to the foreground. WScript.AppActivate can report success
 * without changing focus, so this uses Win32 SetForegroundWindow with the
 * AttachThreadInput/Alt unlock instead.
 */
function focusGame() {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath()],
      { windowsHide: true, timeout: 5000 },
      (error, stdout) => {
        if (error) {
          resolve({ ok: false });
          return;
        }
        resolve({ ok: String(stdout).trim() === 'ok' });
      }
    );
  });
}

module.exports = { focusGame };
