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

# Windows 11: the button « Agrandir » of the page is known by the system, which offers its arrangements of windows over it.
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Desk {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string name);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
}
'@
if ([Environment]::OSVersion.Version.Build -ge 22000) {
  [Desk]::SetProcessDPIAware() | Out-Null
  [Desk]::SetForegroundWindow($app.MainWindowHandle) | Out-Null
  $over = [Desk]::FindWindowEx($app.MainWindowHandle, [IntPtr]::Zero, 'LEGAREC_MAXIMIZE', $null)
  if ($over -eq [IntPtr]::Zero) { throw 'Windows does not know the button « Agrandir »' }
  $place = New-Object Desk+Rect
  [Desk]::GetWindowRect($over, [ref]$place) | Out-Null
  $middle = New-Object Desk+Point
  $middle.X = ($place.Left + $place.Right) / 2
  $middle.Y = ($place.Top + $place.Bottom) / 2
  Write-Host "« Agrandir »: $($place.Left), $($place.Top), $($place.Right), $($place.Bottom)"
  [Desk]::SetCursorPos($middle.X - 200, $middle.Y + 200) | Out-Null
  Start-Sleep -Milliseconds 300
  foreach ($step in 6..0) { [Desk]::SetCursorPos($middle.X - $step, $middle.Y) | Out-Null; [Desk]::mouse_event(1, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }
  Start-Sleep -Seconds 2
  Save-Screen 'dispositions'
  $found = [Desk]::WindowFromPoint($middle)
  $owner = [uint32]0
  [Desk]::GetWindowThreadProcessId($found, [ref]$owner) | Out-Null
  if ($found -ne $over -and $owner -ne $app.Id) {
    # Something of the computer itself: nothing to learn here.
    Write-Host "::warning::« $((Get-Process -Id $owner -ErrorAction SilentlyContinue).Name) » hides the application: the click on « Agrandir » is not tried"
  } else {
    if ($found -ne $over) { throw 'The page lies over the button « Agrandir »' }
    $before = [Desk]::IsZoomed($app.MainWindowHandle)
    [Desk]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 80
    [Desk]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Seconds 2
    Save-Screen 'agrandie'
    if ([Desk]::IsZoomed($app.MainWindowHandle) -eq $before) { throw 'A click on « Agrandir » does nothing' }
    Write-Host 'A click on « Agrandir » works'
  }
}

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
