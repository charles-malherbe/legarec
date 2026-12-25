# Installs the application as a colleague does, opens it, and keeps a picture of the screen. Nobody is signed in: it stops at the sign-in page.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force ecrans | Out-Null
$setup = Get-ChildItem apps/desktop/src-tauri/target/release/bundle/nsis/*.exe | Select-Object -First 1
$install = Start-Process $setup.FullName -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) { throw "The installer ended with $($install.ExitCode)" }
$program = Get-ChildItem "$env:LOCALAPPDATA/Legarec/*.exe" | Where-Object Name -NotLike 'uninstall*' | Select-Object -First 1
if (-not $program) { throw 'The program was not installed' }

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
