# Regression testing

## Recorded runs

The source baseline is `53704b9f22e6a3e128ab1e7d59ea3f82fcafe7b2`. Tests used disposable SQLite databases, synthetic identities and stock. The local build reused installed dependencies in an isolated worktree. The same interpreter and dependency versions were used for both revisions. This was a Windows x64 run with Python 3.13, Node 24.18.0, FastAPI 0.165.2, SQLAlchemy 2.1.10 and Pydantic 2.14.4.

| Checkpoint | Python | Node | Other evidence |
| --- | ---: | ---: | --- |
| Original source | 84 | 7 | TypeScript, Vite, PyInstaller and packaged API passed |
| Added characterization tests on original code | 109 | 7 | API surface, unit prices, payment edges and competing writers |
| Checkout and customer workflows | 109 | 7 | Same OpenAPI and SQLite definitions |
| Supplier, purchasing and treasury | 109 | 7 | Same definitions, existing ledger tests passed |
| Returns and stocktakes | 109 | 7 | Restored the existing allocation import after a collection failure |
| Catalog, reports, staff, receipts and workstation | 110 | 7 | Boundary test and rebuilt packaged API passed |
| POS hooks and shared types | 110 | 9 | TypeScript and Vite passed |
| Shift service and extra API scenarios | 113 | 9 | The 17 HTTP cases also passed on 53704b9 |
| Purchasing, returns and treasury views | 113 | 10 | Existing receipt test caught an export change. Re-exported InvoicePaper and repeated both suites |
| Shared finance rules and report CSV | 113 | 10 | Repeated type check, Vite build, full contract comparison, browser comparison, Windows packaging and packaged API smoke |

No existing failure was observed on the baseline. Vite gave a main-chunk size warning on both builds. Test counts include parameterized cases and Node subtests. A passing count is not line or branch coverage.

## Repeat the checks

Use a development checkout with dependencies installed as in the [README](../README.md#run-from-source). Use a free local port 47861 for station-link tests. Run PowerShell from the repository root.

```powershell
$python = (Resolve-Path src/backend/.venv/Scripts/python.exe).Path
$env:PHARMASYS_DATABASE_URL = "sqlite+aiosqlite:///:memory:"
$env:PHARMASYS_PRELOAD_INVENTORY = "false"
$env:PHARMASYS_SEED_DEMO_DATA = "false"
& $python -m pytest -q
npm.cmd --prefix src/frontend run build
npm.cmd --prefix src/frontend run desktop:backend
node --test src/frontend/tests/*.test.mjs src/frontend/desktop/*.test.cjs
& $python src/backend/tests/smoke_packaged_api.py src/backend/dist/PharmaSysBackend/PharmaSysBackend.exe
```

The web build runs strict TypeScript checking before bundling. The packaged backend supplies the station test's certificate helper. For the Windows package use a separate build shell, leave the Google client setting unset for a credential-free test, then run the following commands.

```powershell
npm.cmd --prefix src/frontend run desktop:installer
& ./src/backend/.venv/Scripts/python.exe src/backend/tests/smoke_packaged_api.py release/win-unpacked/resources/backend/PharmaSysBackend.exe
```

The existing [Windows workflow](../.github/workflows/windows.yml) runs on its configured branches and manual dispatch. Its [installer test](../tools/licensing/test-installer.ps1) requires a disposable Windows runner with no previous activation. Keep it away from active workstations.

## Differential checks

Use an independent copy of the original revision, with the same toolchain. The contract tool starts a separate Python process per tree. It compares full sorted OpenAPI JSON and SQLite table and index definitions, excluding SQLite's internal objects. It fails if any byte differs. The project test also compares [declared operations](../src/backend/tests/http-contract.txt) on every Python suite run.

```powershell
$reference = Join-Path $env:TEMP ("PharmaSys-reference-" + [guid]::NewGuid())
git worktree add --detach $reference 53704b9f22e6a3e128ab1e7d59ea3f82fcafe7b2
& $python tools/qa/compare_contracts.py $reference
```

The optional [browser capture](../tools/qa/capture_workflows.py) needs Python Playwright and its Chromium runtime in a QA environment. Build each frontend separately. The script intercepts requests, serves the compiled assets, and sends API requests to the selected FastAPI application in-process. It creates temporary synthetic data and a first administrator. It saves component geometry, visible strings, screenshots and normalized response data outside the source tree.

```powershell
npm.cmd --prefix "$reference/src/frontend" ci
npm.cmd --prefix "$reference/src/frontend" run build
$evidence = Join-Path $env:TEMP ("PharmaSys-evidence-" + [guid]::NewGuid())
& $python tools/qa/capture_workflows.py "$evidence/before" --root $reference
& $python tools/qa/capture_workflows.py "$evidence/after"
Get-ChildItem "$evidence/before" -Filter *.json | ForEach-Object {
    $other = Join-Path "$evidence/after" $_.Name
    if ((Get-FileHash $_.FullName).Hash -ne (Get-FileHash $other).Hash) { throw $_.Name }
}
```

Compare images in the same Chromium build and font environment. The recorded run used English dark at 1440 × 900 and Arabic light at 1920 × 900. Each language covered empty POS, highlighted results, populated cart, inline product entry and customer credit. English also covered overview, customers, inventory, staff, shifts, reports, purchasing, treasury, settings and sales returns. The exercise checked first selection, ArrowDown, Enter, F6/F5/F4, F12, F1, rapid barcode submission, customer selection, partial tender and F10 completion. The 20 geometry and text files matched exactly. The final rerun matched 17 of 20 PNGs exactly. The English search, cart and inline-entry captures differed at 6, 2 and 2 pixels respectively. The maximum absolute RGB channel difference was 5 on a 0–255 scale. An earlier run had four differing PNGs and a maximum channel difference of 1. All 27 recorded browser responses matched after sorting and omitting generated times, invoice identifiers, retry metadata and tokens. Browser screenshots suppress animations and the caret. Physical timing, print alignment and all possible UI states were outside this comparison.

## Release acceptance still required

Use licensed disposable machines for clean install, upgrade, activation rejection and success, scheduled backup, real Drive consent and a restore rehearsal. Exercise two actual Windows stations, scanner hardware, tray interaction, thermal receipt and barcode label printers. Confirm an authorized production package uses the intended signing and OAuth configuration. See the [security review](SECURITY-REVIEW.md).
