'use strict';

/**
 * Windows DWM animates new top-level windows (a short fade/slide). These are
 * tool overlays, so replaying that native animation reads as a double-open.
 * DwmSetWindowAttribute(DWMWA_TRANSITIONS_FORCEDISABLED) turns it off for one
 * HWND. Electron gives us the real native handle even while the window is hidden.
 */

const { spawnSync } = require('node:child_process');

const SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SarnDwm {
  [DllImport("dwmapi.dll")]
  public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref bool value, int size);
}
"@
$handle = [IntPtr]([long]$env:SARN_DWM_HWND)
$disabled = $true
[void][SarnDwm]::DwmSetWindowAttribute($handle, 3, [ref]$disabled, 4)
`;

function disableWindowAnimations(nativeHandle) {
  if (process.platform !== 'win32' || !Buffer.isBuffer(nativeHandle) || nativeHandle.length < 4) return;
  try {
    const hwnd =
      nativeHandle.length >= 8
        ? nativeHandle.readBigUInt64LE(0)
        : BigInt(nativeHandle.readUInt32LE(0));
    spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', SCRIPT],
      {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 1200,
        env: { ...process.env, SARN_DWM_HWND: hwnd.toString() }
      }
    );
  } catch {
    /* an animation is not worth failing a window over */
  }
}

module.exports = { disableWindowAnimations };
