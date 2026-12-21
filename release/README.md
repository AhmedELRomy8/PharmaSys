# Windows release

**[Download PharmaSys-Setup.exe for Windows x64](https://github.com/AhmedELRomy8/PharmaSys/releases/latest/download/PharmaSys-Setup.exe)** · [Release history](https://github.com/AhmedELRomy8/PharmaSys/releases) · [Activation and backups](../docs/DEPLOYMENT.md)

## Verify a download

Open the [latest release](https://github.com/AhmedELRomy8/PharmaSys/releases/latest) and download `PharmaSys-Setup.exe`. In the download directory, run the following command in PowerShell.

```powershell
Get-FileHash -Algorithm SHA256 .\PharmaSys-Setup.exe
```

Compare all 64 characters with the SHA-256 value on the same release. Letter case does not matter. If the values differ, discard the file. A checksum confirms file integrity. Windows publisher signing and the device activation license are separate checks. Back up the database before upgrading.

## Version identifiers

The [0.2.9 release](https://github.com/AhmedELRomy8/PharmaSys/releases/tag/v0.2.9) matches the desktop package version. [FastAPI metadata](../src/backend/app/main.py) still displays 0.1.0. Verify the installer using the SHA-256 digest on the release page.

## Build from source

Use Windows x64 with Python 3.13 and Node.js 24 available in PowerShell. The [setup build](../src/frontend/desktop/build-setup.cjs) expects the .NET Framework C# compiler at `%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`. Allow network access for dependencies and packaging tools on the first build. Start in the repository root.

```powershell
python -m venv src/backend/.venv
.\src\backend\.venv\Scripts\python.exe -m pip install -r src/backend/requirements-dev.txt
npm.cmd --prefix src/frontend ci
npm.cmd --prefix src/frontend run desktop:installer
```

For a build with Google sign-in preconfigured, set `PHARMASYS_GOOGLE_DESKTOP_JSON` to the absolute path of a Google OAuth Desktop app JSON file before running the installer build. Keep that file outside the checkout. Without it, users can choose the client file when connecting Drive. Never package user tokens, recovery passwords, real databases or private signing keys.

The build writes `release/PharmaSys-Setup.exe` and the unpacked application under `release/win-unpacked/`. GitHub Releases hosts the downloadable installer.

The [installer script](../src/frontend/package.json) builds the React application, compiles the workstation helpers, packages the [backend](../src/backend/build_desktop.py) with PyInstaller and produces a Windows x64 NSIS installer through electron-builder. It uses `--publish never`. The installer still requires an authorized device license. A new database asks for the first administrator.

## Verify a build

Run each group from the repository root. Use [source setup](../README.md#run-from-source) first. The first group runs with development dependencies and does not require a built installer.

```powershell
.\src\backend\.venv\Scripts\python.exe -m pytest -q
node --test src/frontend/tests/*.test.mjs
npm.cmd --prefix src/frontend run build
.\src\backend\.venv\Scripts\python.exe src/backend/tests/smoke_packaged_api.py src/backend/run_desktop.py
```

The [network test](../src/frontend/desktop/station-link.test.cjs) needs `src/backend/dist/PharmaSysBackend/PharmaSysBackend.exe` and loopback port 47861 available. The installer build creates this backend. To build only the backend, run `npm.cmd --prefix src/frontend run desktop:backend`.

```powershell
node --test src/frontend/desktop/station-link.test.cjs
.\src\backend\.venv\Scripts\python.exe src/backend/tests/smoke_packaged_api.py src/backend/dist/PharmaSysBackend/PharmaSysBackend.exe
```

After `desktop:installer`, verify the backend in the unpacked application and calculate the new installer checksum.

```powershell
.\src\backend\.venv\Scripts\python.exe src/backend/tests/smoke_packaged_api.py
Get-FileHash -Algorithm SHA256 .\release\PharmaSys-Setup.exe
```

With no argument the [API smoke test](../src/backend/tests/smoke_packaged_api.py) expects `release/win-unpacked/resources/backend/PharmaSysBackend.exe`. It launches the supplied backend with a disposable database and exercises setup, authorization, stock, sales, accounts, returns and restoration. A local build can have a different checksum from a published download.

## CI and workstation acceptance

The [Windows workflow](../.github/workflows/windows.yml) runs on main and abdo pushes and by manual dispatch. It runs pytest, builds the Windows installer, checks the 150,000,000 byte limit and runs [distribution checks](../tools/licensing/test-installer.ps1). Those checks now run the Node tests, exercise the bundled API, look for excluded files, verify that fresh unlicensed setup is rejected and compare hashes. A licensed install or uninstall is a separate workstation acceptance exercise. The CI artifact has its own digest and does not include a configured Drive client.

Use a disposable Windows environment for installation tests. A clean Windows 10 and 11 rehearsal, scanner input and physical printing remain separate checks. See [verification and open work](../docs/FINAL-REPORT.md#verification-and-open-work).
