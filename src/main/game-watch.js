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
while ($true) {
  $handle = [SarnForeground]::GetForegroundWindow()
  $procId = [uint32]0
  [void][SarnForeground]::GetWindowThreadProcessId($handle, [ref]$procId)
  $name = ''
  try { $name = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch {}
  $procs = @(Get-Process -Name 'PathOfExile*' -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -notmatch 'Launcher' })
  $running = $procs.Count -gt 0
  $focused = $running -and ($name -match '^PathOfExile') -and ($name -notmatch 'Launcher')
  Write-Output ("{0}|{1}" -f [int]$running, [int]$focused)
  Start-Sleep -Milliseconds 800
}
`;

/**
 * Persistent foreground watcher: emits { running, focused } when either changes.
 * Returns a stop function.
 */
function startGameWatch(onChange) {
  let stopped = false;
  let last = '';
  let child = null;

  try {
    child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );
  } catch {
    onChange({ running: false, focused: false });
    return () => {};
  }

  const lines = readline.createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const match = /^([01])\|([01])$/.exec(line.trim());
    if (!match) return;
    const state = { running: match[1] === '1', focused: match[2] === '1' };
    const key = `${Number(state.running)}${Number(state.focused)}`;
    if (key === last) return;
    last = key;
    onChange(state);
  });

  child.on('error', () => {
    if (!stopped) onChange({ running: false, focused: false });
  });
  child.on('exit', () => {
    if (!stopped) onChange({ running: false, focused: false });
  });

  return () => {
    stopped = true;
    lines.close();
    if (child && !child.killed) child.kill();
  };
}

module.exports = { startGameWatch };
