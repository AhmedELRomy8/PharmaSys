# Windows release

**[Download PharmaSys-Setup.exe for Windows x64](https://github.com/AhmedELRomy8/PharmaSys/releases/latest/download/PharmaSys-Setup.exe)** · [Release history](https://github.com/AhmedELRomy8/PharmaSys/releases) · [دليل التفعيل والنسخ الاحتياطي](../docs/ACTIVATION-AND-BACKUPS-AR.md)

## Build from source

Use Windows x64 with Python 3.13 and Node.js 24 available in PowerShell. From the repository root run the production build.

```powershell
npm --prefix src/frontend ci
npm --prefix src/frontend run desktop:installer
```

The build writes `release/PharmaSys-Setup.exe` and the unpacked application under `release/win-unpacked/`. GitHub Releases hosts the downloadable installer.

## Verify a build

With the development dependencies installed as described in the [source setup](../README.md#run-from-source), run the backend suite and the packaged API smoke test from the repository root.

```powershell
.\src\backend\.venv\Scripts\python -m pytest -q
.\src\backend\.venv\Scripts\python src/backend/tests/smoke_packaged_api.py
```

The smoke test uses a disposable database. The [Windows desktop workflow](../.github/workflows/windows.yml) also checks the installer size, exercises activation and backup recovery on a disposable runner, and verifies that the production installer is unchanged after testing.

To check a downloaded installer, compare the result with the SHA-256 value in its GitHub release notes.

```powershell
Get-FileHash .\PharmaSys-Setup.exe -Algorithm SHA256
```
