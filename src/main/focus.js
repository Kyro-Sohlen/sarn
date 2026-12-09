'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');

const SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SarnFocus {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
"@
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line -or $line -eq 'exit') { break }
  $p = Get-Process -Name 'PathOfExile*' -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 } |
    Select-Object -First 1
  if (-not $p) { 'no'; continue }

  $handle = $p.MainWindowHandle
  [void][SarnFocus]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [void][SarnFocus]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][SarnFocus]::ShowWindow($handle, 9)

  $foreground = [SarnFocus]::GetForegroundWindow()
  $foregroundPid = [uint32]0
  $foregroundThread = [SarnFocus]::GetWindowThreadProcessId($foreground, [ref]$foregroundPid)
  $currentThread = [SarnFocus]::GetCurrentThreadId()
  [void][SarnFocus]::AttachThreadInput($currentThread, $foregroundThread, $true)
  [void][SarnFocus]::SetForegroundWindow($handle)
  [void][SarnFocus]::AttachThreadInput($currentThread, $foregroundThread, $false)

  Start-Sleep -Milliseconds 90
  if ([SarnFocus]::GetForegroundWindow() -eq $handle) { 'ok' } else { 'no' }
}
`;

let child = null;
let lines = null;
let pending = [];
let starting = false;

function finish(value) {
  const next = pending.shift();
  if (next) next(value);
}

function ensureStarted() {
  if (child && !child.killed) return;
  if (starting) return;
  starting = true;
  try {
    child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
    );
  } catch {
    starting = false;
    child = null;
    finish({ ok: false });
    return;
  }
  lines = readline.createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const value = line.trim();
    if (value === 'ok') finish({ ok: true });
    else if (value === 'no') finish({ ok: false });
  });
  child.on('error', () => {
    starting = false;
    child = null;
    finish({ ok: false });
  });
  child.on('exit', () => {
    starting = false;
    child = null;
    while (pending.length) finish({ ok: false });
  });
  starting = false;
}

function warmFocus() {
  ensureStarted();
}

function focusGame() {
  ensureStarted();
  if (!child || child.killed || !child.stdin.writable) {
    return Promise.resolve({ ok: false });
  }
  return new Promise((resolve) => {
    pending.push(resolve);
    try {
      child.stdin.write('focus\n');
    } catch {
      pending.pop();
      resolve({ ok: false });
    }
  });
}

function stopFocus() {
  try {
    if (child && child.stdin.writable) child.stdin.write('exit\n');
    if (child && !child.killed) child.kill();
  } catch {
    /* shutdown */
  }
  child = null;
  if (lines) lines.close();
  lines = null;
  while (pending.length) finish({ ok: false });
}

module.exports = { focusGame, warmFocus, stopFocus };
