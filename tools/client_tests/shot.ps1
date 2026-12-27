param([string]$Dmb,[string]$Out)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public class W { [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r); public struct R { public int L,T,Ri,B; } }
'@
$p = Start-Process "C:\Program Files (x86)\BYOND\bin\dreamseeker.exe" -ArgumentList "`"$Dmb`"" -PassThru
try {
  for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 500; $p.Refresh(); if ($p.HasExited) { break }; if ($p.MainWindowTitle -match 'webmap|DM Webmap|Dream') { break } }
  Start-Sleep -Seconds 4; $p.Refresh()
  "title: $($p.MainWindowTitle) exited: $($p.HasExited)"
  $r = New-Object W+R; [void][W]::GetWindowRect($p.MainWindowHandle, [ref]$r)
  $b = New-Object Drawing.Bitmap ($r.Ri - $r.L), ($r.B - $r.T); $g = [Drawing.Graphics]::FromImage($b); $dc = $g.GetHdc()
  [void][W]::PrintWindow($p.MainWindowHandle, $dc, 2); $g.ReleaseHdc($dc); $b.Save($Out); "$($b.Width)x$($b.Height)"
} finally { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } }
