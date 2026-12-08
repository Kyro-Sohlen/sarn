'use strict';

const { execFile } = require('node:child_process');

const GAME_PROCESS = /^PathOfExile.*\.exe$/i;
const LAUNCHER = /launcher/i;

function detect(callback) {
  execFile(
    'tasklist.exe',
    ['/FO', 'CSV', '/NH'],
    { windowsHide: true, timeout: 5000 },
    (error, stdout) => {
      if (error) {
        callback(false);
        return;
      }
      const running = String(stdout)
        .split(/\r?\n/)
        .some((line) => {
          const match = /^"([^"]+)"/.exec(line);
          return match && GAME_PROCESS.test(match[1]) && !LAUNCHER.test(match[1]);
        });
      callback(running);
    }
  );
}

/**
 * Calls onChange whenever a Path of Exile client process appears/disappears.
 * Returns a stop function.
 */
function startGameWatch(onChange, intervalMs = 4000) {
  let stopped = false;
  let last = null;
  let timer = null;

  const tick = () => {
    if (stopped) return;
    detect((running) => {
      if (stopped) return;
      if (running !== last) {
        last = running;
        onChange(running);
      }
    });
  };

  tick();
  timer = setInterval(tick, intervalMs);
  timer.unref?.();

  return () => {
    stopped = true;
    if (timer) clearInterval(timer);
  };
}

module.exports = { startGameWatch, detect };
