'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');

const SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SarnForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
function SarnGame($proc) {
  if (-not $proc) { return '' }
  $name = [string]$proc.ProcessName
  if ($name -match 'Launcher|CrashHandler') { return '' }
  $path = ''
  try { $path = [string]$proc.Path } catch { }
  $title = [string]$proc.MainWindowTitle
  if ($path -match 'Path of Exile 2' -or $title -match 'Path of Exile 2' -or $name -match '^PathOfExile2') { return 'poe2' }
  if ($path -match 'Path of Exile' -or $title -match 'Path of Exile' -or $name -match '^PathOfExile') { return 'poe1' }
  return ''
}
function SarnCapture($proc) {
  if (-not $proc) { return 0 }
  $name = [string]$proc.ProcessName
  $title = [string]$proc.MainWindowTitle
  if ($name -match 'SnippingTool|ScreenClipping|ScreenSketch|GameBar') { return 1 }
  if ($title -match 'Snipping Tool|Screen Snip|Snip & Sketch') { return 1 }
  return 0
}
while ($true) {
  $handle = [SarnForeground]::GetForegroundWindow()
  $procId = [uint32]0
  [void][SarnForeground]::GetWindowThreadProcessId($handle, [ref]$procId)
  $focusProc = $null
  try { $focusProc = Get-Process -Id $procId -ErrorAction Stop } catch {}
  $procs = @(Get-Process -Name 'PathOfExile*' -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -notmatch 'Launcher|CrashHandler' })
  $running = $procs.Count -gt 0
  $focusGame = SarnGame $focusProc
  $focused = $running -and [bool]$focusGame
  $runningGames = @($procs | ForEach-Object { SarnGame $_ } | Where-Object { $_ } | Select-Object -Unique)
  $game = if ($running) { $focusGame } else { '' }
  if (-not $game -and $runningGames.Count -eq 1) { $game = $runningGames[0] }
  $capture = SarnCapture $focusProc
  Write-Output ("{0}|{1}|{2}|{3}" -f [int]$running, [int]$focused, $game, [int]$capture)
  Start-Sleep -Milliseconds 800
}
`;

/**
 * Which game a process belongs to. Kept in JS so the detection rules are
 * testable; the PowerShell watcher mirrors them.
 */
function gameForProcess(processName, { path = '', title = '' } = {}) {
  const name = String(processName || '');
  if (/Launcher|CrashHandler/i.test(name)) return '';
  if (/Path of Exile 2/i.test(path) || /Path of Exile 2/i.test(title) || /^PathOfExile2/i.test(name)) {
    return 'poe2';
  }
  if (/Path of Exile/i.test(path) || /Path of Exile/i.test(title) || /^PathOfExile/i.test(name)) {
    return 'poe1';
  }
  return '';
}

/** Windows screen-capture front ends whose overlay must own the mouse. */
function captureForProcess(processName, title = '') {
  const name = String(processName || '');
  if (/SnippingTool|ScreenClipping|ScreenSketch|GameBar/i.test(name)) return true;
  return /Snipping Tool|Screen Snip|Snip & Sketch/i.test(String(title || ''));
}

/**
 * Persistent foreground watcher: emits { running, focused, game } when any
 * changes. The game is whichever client has focus, or the only running client
 * when Sarn itself has focus. Returns a stop function.
 */
function startGameWatch(onChange) {
  let stopped = false;
  let last = '';
  let child = null;
  let lines = null;
  let restartTimer = null;

  const launch = () => {
    if (stopped) return;
    last = '';
    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
    } catch {
      onChange({ running: false, focused: false, game: '' });
      return;
    }

    lines = readline.createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      const match = /^([01])\|([01])\|(poe1|poe2)?\|([01])$/.exec(line.trim());
      if (!match) return;
      const state = {
        running: match[1] === '1',
        focused: match[2] === '1',
        game: match[3] || '',
        capture: match[4] === '1'
      };
      const key = `${Number(state.running)}${Number(state.focused)}${state.game}${Number(state.capture)}`;
      if (key === last) return;
      last = key;
      onChange(state);
    });

    child.on('error', () => {
      if (!stopped) onChange({ running: false, focused: false, game: '', capture: false });
    });
    child.on('exit', () => {
      if (stopped) return;
      // The helper should not take the overlay down with it; restart after a beat.
      lines?.close();
      onChange({ running: false, focused: false, game: '', capture: false });
      restartTimer = setTimeout(launch, 1500);
    });
  };

  launch();

  return () => {
    stopped = true;
    if (restartTimer) clearTimeout(restartTimer);
    lines?.close();
    if (child && !child.killed) child.kill();
  };
}

module.exports = { startGameWatch, gameForProcess, captureForProcess };
