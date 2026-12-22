# Workstation deployment and recovery

[Release](../release/README.md) · [Activation sequence](../README.md#how-the-key-generator-works) · [Backup diagram](diagrams/exports/backup-recovery.png) · [Station link](../src/frontend/desktop/station-link.cjs)

## Build verification

The [deployment view](diagrams/exports/deployment.png) shows the existing station roles. The refactor keeps one Python backend on each database owner. Its snapshot and catalog adapters are packaged from the repository layer. The activation helper, pairing protocol, installer settings and printer IPC remain unchanged. For local build evidence and the clean-machine release checklist see [Testing](TESTING.md).

## Select a station

| Deployment | Owner of the records | What to test |
| --- | --- | --- |
| Standalone | This computer | Close fully and restart. An invoice and its updated stock must remain available. |
| Main | The host computer | Back up on this computer. Confirm a connected counter sees the same invoice. |
| Connected | The paired main station | Pair through the application on the local network. Disconnecting the host interrupts shared operations. Reconnect before retrying a sale. |

Run the Windows installer and copy its device code. Obtain the signed license from the publisher and choose that file during setup. Sign-in credentials and device activation are independent. Keep activation files and pairing information private. The first administrator creates the staff accounts.

The standalone and main installations normally use `%APPDATA%\PharmaSys` for the Windows user's application data. The paired endpoint uses HTTPS on port 47861. Limit access to the pharmacy network. A connected counter relies on the host. It does not post offline transactions into a second copy of the database.

## Backup choices

1. Select a writable emergency folder outside the application installation. Ensure the user who runs PharmaSys can access it.
2. Choose offline-only or Google Drive. Local-only setup keeps the latest SQLite copy. Treat offline copies and manual SQLite downloads as sensitive, unencrypted data.
3. For Drive, create a recovery password, complete browser authorization and check the last verified upload. The desktop OAuth client can be supplied at build time or selected locally. The authorization uses the Drive file scope. No account tokens belong in the project.
4. The desktop checks a six-hour schedule while the Windows user is signed in. Set the cloud retention period and periodically verify that recent files can be restored. The local database and Drive file serve different purposes. A backup does not synchronize checkout terminals.
5. Use Settings to disconnect a linked account. Removing access does not erase uploaded files. Manage those files in Drive under the pharmacy's retention policy.

## Restore a copy

- Stop sales, note the latest invoice and preserve a separate copy of the current data. Record the backup time and any sales that occurred afterwards.
- Test recovery in isolation before replacing live records. For an encrypted `.psbackup`, keep the recovery password available. Google sign-in alone cannot decrypt it.
- Use the recovery controls for the relevant format. Verify the restored database opens, inspect the latest invoices, compare whole and loose stock, and check customer, supplier and drawer balances.
- Keep the original data until the verification is complete. Restart the host before reconnecting additional counters. Reconcile any transactions newer than the snapshot.

## Update and exit

Take a backup, save unfinished work and right-click the tray icon to quit. Install the newer package in the same location. Check that activation, backup policy and station mode were retained. Clicking the window close button hides the application. A left click on the tray icon or relaunching restores it. Shifts remain open until explicitly reconciled in Shifts.
