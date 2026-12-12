'use strict';

/**
 * Windows DWM animates new top-level windows (a short fade/slide). These are
 * tool overlays, so replaying that native animation reads as a double-open.
 * DwmSetWindowAttribute(DWMWA_TRANSITIONS_FORCEDISABLED) turns it off for one
 * HWND. This runs synchronously at window creation, before the first show.
 */

const { spawnSync } = require('node:child_process');

const SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SarnDwm {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindow(string className, string windowName);
  [DllImport("dwmapi.dll")]
  public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref bool value, int size);
}
"@
$handle = [SarnDwm]::FindWindow($null, $env:SARN_DWM_TITLE)
if ($handle -ne [IntPtr]::Zero) {
  $disabled = $true
  [void][SarnDwm]::DwmSetWindowAttribute($handle, 3, [ref]$disabled, 4)
}
`;

function disableWindowAnimations(title) {
  if (process.platform !== 'win32' || !title) return;
  try {
    spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', SCRIPT],
      {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 1200,
        env: { ...process.env, SARN_DWM_TITLE: String(title) }
      }
    );
  } catch {
    /* an animation is not worth failing a window over */
  }
}

module.exports = { disableWindowAnimations };
