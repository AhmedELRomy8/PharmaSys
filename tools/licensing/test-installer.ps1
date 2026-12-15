# Run on a disposable Windows CI runner. The release installer always retains the publisher's public key.
$ErrorActionPreference = 'Stop'
$repoDir = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$webDir = Join-Path $repoDir 'src/frontend'
$qaDir = Join-Path $env:RUNNER_TEMP ('PharmaSys-QA-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $qaDir | Out-Null
$issuer = Join-Path $PSScriptRoot 'issuer.py'
$python = Join-Path $repoDir 'src/backend/.venv/Scripts/python.exe'
$release = Join-Path $repoDir 'release/PharmaSys-Setup.exe'
$unpacked = Join-Path $repoDir 'release/win-unpacked'
$releaseHash = (Get-FileHash -LiteralPath $release).Hash
$installer = Start-Process -FilePath $release -ArgumentList '/S' -PassThru -Wait -WindowStyle Hidden
if ($installer.ExitCode -eq 0) {throw 'The unlicensed installer was accepted'}
& $python -m pip install -r (Join-Path $PSScriptRoot 'requirements.txt')
if ($LASTEXITCODE) {exit $LASTEXITCODE}
$key = Join-Path $qaDir 'public.xml'
& $python $issuer --store $qaDir init --public $key
if ($LASTEXITCODE) {exit $LASTEXITCODE}
$previousOffline = $env:PHARMASYS_OFFLINE_FOLDER
Push-Location $webDir
try {
    node desktop/build-setup.cjs $key
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    Copy-Item -LiteralPath 'build/StationSetup.exe' -Destination (Join-Path $unpacked 'resources/StationSetup.exe') -Force
    & './node_modules/.bin/electron-builder.cmd' --prepackaged $unpacked --win nsis --x64 "--config.directories.output=$qaDir" --publish never
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    $device = & $python -c "import subprocess; print(subprocess.check_output(['build/StationSetup.exe','device'],text=True).strip())"
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    $voucher = & $python $issuer --store $qaDir voucher 'Disposable QA'
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    $license = Join-Path $qaDir 'PharmaSys.pharmalic'
    & $python $issuer --store $qaDir redeem $voucher $device $license
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    & $python "$PSScriptRoot/test_keygen.py" $qaDir "$webDir/build/StationSetup.exe"
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    $env:PHARMASYS_OFFLINE_FOLDER = $qaDir
    $testSetup = Start-Process -FilePath (Join-Path $qaDir 'PharmaSys-Setup.exe') -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
    if ($testSetup.ExitCode) {throw "Licensed setup failed with exit code $($testSetup.ExitCode)"}
    $installed = Join-Path $env:ProgramFiles 'PharmaSys'
    if (!(Test-Path "$installed/PharmaSys.exe")) {throw 'Desktop executable missing'}
    $verified = Start-Process -FilePath "$installed/resources/StationSetup.exe" -ArgumentList verify -Wait -PassThru -WindowStyle Hidden
    if ($verified.ExitCode) {throw 'Installed device activation failed'}
    & $python "$PSScriptRoot/test_backups.py" "$installed/resources" $qaDir
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    & $python "$repoDir/src/backend/tests/smoke_packaged_api.py" "$installed/resources/backend/PharmaSysBackend.exe"
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    $uninstall = Start-Process -FilePath "$installed/Uninstall PharmaSys.exe" -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
    if ($uninstall.ExitCode -or (Test-Path "$installed/PharmaSys.exe")) {throw 'QA uninstall failed'}
    if ((Get-FileHash -LiteralPath $release).Hash -ne $releaseHash) {throw 'Production installer changed during QA'}
} finally { $env:PHARMASYS_OFFLINE_FOLDER = $previousOffline; Pop-Location }
