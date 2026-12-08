param([string]$Name = 'PathOfExile*')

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

$p = Get-Process -Name $Name -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } |
  Select-Object -First 1

if (-not $p) {
  'no'
  exit 0
}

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

Start-Sleep -Milliseconds 180
if ([SarnFocus]::GetForegroundWindow() -eq $handle) {
  'ok'
} else {
  'no'
}
