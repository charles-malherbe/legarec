# Installs the application as a colleague does, opens it, and keeps a picture of the screen. Nobody is signed in: it stops at the sign-in page.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force ecrans | Out-Null
$setup = Get-ChildItem apps/desktop/src-tauri/target/release/bundle/nsis/*.exe | Select-Object -First 1
$install = Start-Process $setup.FullName -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) { throw "The installer ended with $($install.ExitCode)" }
$program = Get-ChildItem "$env:LOCALAPPDATA/Legarec/*.exe" | Where-Object Name -NotLike 'uninstall*' | Select-Object -First 1
if (-not $program) { throw 'The program was not installed' }

# The ARM computers of GitHub open on the welcome screen of Windows, over everything.
Get-Process WWAHost, CloudExperienceHostBroker, UserOOBEBroker -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

$app = Start-Process $program.FullName -PassThru
Start-Sleep -Seconds 25
$app.Refresh()

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Save-Screen($name) {
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $picture = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
  $picture.Save("$PWD/ecrans/$name.png")
}
Save-Screen 'windows'

if ($app.HasExited) { throw "The application closed by itself ($($app.ExitCode))" }
if (-not $app.Responding) { throw 'The application does not respond' }
if ($app.MainWindowTitle -notlike '*Legarec*') { throw "Unexpected window: « $($app.MainWindowTitle) »" }

# One size: all of the screen but the taskbar. Restored by the keys of the system, it comes back.
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Desk {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int how);
}
'@
[Desk]::SetProcessDPIAware() | Out-Null
$handle = $app.MainWindowHandle
function Assert-Whole($when) {
  if (-not [Desk]::IsZoomed($handle)) { throw "The window does not fill the screen $when" }
  $inside = New-Object Desk+Rect
  [Desk]::GetClientRect($handle, [ref]$inside) | Out-Null
  $free = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  Write-Host "The window $when`: $($inside.Right) x $($inside.Bottom), free screen: $($free.Width) x $($free.Height)"
  if ([Math]::Abs($inside.Right - $free.Width) -gt 2 -or [Math]::Abs($inside.Bottom - $free.Height) -gt 2) { throw "The window does not have the size of the free screen $when" }
}
Assert-Whole 'at the start'
[Desk]::ShowWindowAsync($handle, 9) | Out-Null
Start-Sleep -Seconds 2
Assert-Whole 'once restored'
[Desk]::ShowWindowAsync($handle, 6) | Out-Null
Start-Sleep -Seconds 2
if (-not [Desk]::IsIconic($handle)) { throw 'The window cannot be reduced' }
[Desk]::ShowWindowAsync($handle, 9) | Out-Null
Start-Sleep -Seconds 2
Assert-Whole 'back from the taskbar'
Save-Screen 'agrandie'

# A second start brings the first one forward and leaves.
$second = Start-Process $program.FullName -PassThru
if (-not $second.WaitForExit(15000)) { throw 'A second copy stays open' }

# A legarec:// link is given to the copy already open.
$command = (Get-Item 'HKCU:\Software\Classes\legarec\shell\open\command').GetValue('')
if ($command -notlike "*$($program.Name)*") { throw "The links are not those of the application: $command" }
Start-Process 'legarec://relances'
Start-Sleep -Seconds 5
$app.Refresh()
if ($app.HasExited) { throw 'A link closed the application' }
if (@(Get-Process -Name $program.BaseName).Count -ne 1) { throw 'A link opened a second copy' }
Stop-Process -Id $app.Id

# A notification under the name of the installed application, then the notification centre that holds it.
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p legarec-core toast -- --include-ignored
if ($LASTEXITCODE -ne 0) { throw 'The notification did not reach Windows' }
Start-Process 'ms-actioncenter:'
Start-Sleep -Seconds 4
Save-Screen 'notification'
