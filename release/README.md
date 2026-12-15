# Windows release

**[Download PharmaSys-Setup.exe for Windows x64](https://github.com/AhmedELRomy8/PharmaSys/releases/latest/download/PharmaSys-Setup.exe)** · [Release history](https://github.com/AhmedELRomy8/PharmaSys/releases) · [دليل التفعيل والنسخ الاحتياطي](../docs/ACTIVATION-AND-BACKUPS-AR.md)

## Verify a download

Open the [latest release](https://github.com/AhmedELRomy8/PharmaSys/releases/latest) and download `PharmaSys-Setup.exe`. In the download directory, run the following command in PowerShell.

```powershell
Get-FileHash -Algorithm SHA256 .\PharmaSys-Setup.exe
```

Compare all 64 characters with the SHA-256 value on the same release. Letter case does not matter. If the values differ, discard the file. A checksum confirms file integrity. Windows publisher signing and the device activation license are separate checks. Back up the database before upgrading.

## Build from source

Use Windows x64 with Python 3.13 and Node.js 24 available in PowerShell. From the repository root run the production build.

```powershell
python -m venv src/backend/.venv
.\src\backend\.venv\Scripts\python.exe -m pip install -r src/backend/requirements-dev.txt
npm.cmd --prefix src/frontend ci
npm.cmd --prefix src/frontend run desktop:installer
```

For a build with Google sign-in preconfigured, set `PHARMASYS_GOOGLE_DESKTOP_JSON` to the absolute path of a Google OAuth Desktop app JSON file before running the installer build. Keep that file outside the checkout. Without it, users can choose the client file when connecting Drive. Never package user tokens, recovery passwords, real databases or private signing keys.

The build writes `release/PharmaSys-Setup.exe` and the unpacked application under `release/win-unpacked/`. GitHub Releases hosts the downloadable installer.

## Verify a build

With the development dependencies installed as described in the [source setup](../README.md#run-from-source), run the backend and frontend tests and the packaged API smoke test from the repository root.

```powershell
.\src\backend\.venv\Scripts\python -m pytest -q
node --test src/frontend/tests/*.test.mjs src/frontend/desktop/station-link.test.cjs
.\src\backend\.venv\Scripts\python src/backend/tests/smoke_packaged_api.py
```

The smoke test uses a disposable database. The [Windows desktop workflow](../.github/workflows/windows.yml) also checks the installer size, exercises activation and backup recovery on a disposable runner, and verifies that the production installer is unchanged after testing.
