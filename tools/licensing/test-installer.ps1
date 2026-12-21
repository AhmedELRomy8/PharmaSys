# Run only on a disposable Windows runner with no previous activation.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$original = (Get-FileHash -LiteralPath 'release/PharmaSys-Setup.exe').Hash
node --test src/frontend/tests/*.test.mjs src/frontend/desktop/*.test.cjs
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& ./src/backend/.venv/Scripts/python.exe src/backend/tests/smoke_packaged_api.py
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$forbidden = Get-ChildItem -LiteralPath release/win-unpacked -Recurse -File |
  Where-Object Name -Match '(?i)keygen|^issuer\.|\.pharmalic$|\.dpapi$|^workstation\.json$|^secret\.key$'
if ($forbidden) { throw 'Private publisher or workstation files in package' }
$setup = Start-Process -FilePath (Resolve-Path release/PharmaSys-Setup.exe).Path -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
if ($setup.ExitCode -ne 4) { throw "Expected activation rejection, got exit code $($setup.ExitCode)" }
$digest = (Get-FileHash release/PharmaSys-Setup.exe -Algorithm SHA256).Hash.ToLowerInvariant()
"$digest  PharmaSys-Setup.exe" | Set-Content -Encoding ascii release/PharmaSys-Setup.exe.sha256
if ($original -ne $digest) { throw 'Installer changed during verification' }
Write-Output 'Public installer checks passed. Licensed installation is verified separately.'
