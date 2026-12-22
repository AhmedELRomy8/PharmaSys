# Security review for the maintenance branch

This is a source review and a set of functional checks. It does not certify the application or replace a release security review.

## Controls retained

* [Authentication](../src/backend/app/core/security.py) uses bcrypt and signed, expiring JWTs. [Dependencies](../src/backend/app/api/dependencies.py) and the auth service reload the user. A test revokes access while retaining the same signed token. An authenticated operator cannot retrieve an invoice moved to another synthetic pharmacy.
* [Electron main](../src/frontend/desktop/main.cjs) retains sandboxing, context isolation, disabled renderer Node integration, sender checks, navigation limits and print handling. [Preload](../src/frontend/desktop/preload.cjs) retains its exposed operations. The station-link test exercises local HTTPS pairing and shared data on one host.
* The Windows helper and public verification material are unchanged. The publisher's private signing process remains outside this repository. No test bypass for activation was added.
* The packaged API smoke test creates and restores a disposable SQLite snapshot. Desktop Drive tests cover local OAuth callback handling, scope selection, current-user storage, simulated upload integrity and retention. They do not make a live Drive transfer.

## Separate decisions for a future release

| Observation | Impact and follow-up |
| --- | --- |
| The source server has development defaults for the signing secret and demo seeding. | A production launch using those defaults would be unsafe. Require explicit production configuration in a separately reviewed change. Retain the current development workflow here. |
| Local-only SQLite snapshots contain readable records. | Limit folder access and retention. Evaluate an encrypted local format with tested recovery and compatibility for older copies. |
| Accounts are reloaded per request. Token validity still depends on the existing expiration and signing policy. | Decide whether password changes must end all prior sessions before changing token or session semantics. |
| The local QA build has no publisher code-signing certificate and no bundled Google client credentials. | Run the approved release process with managed configuration. Verify activation, consent, scheduled uploads and recovery on disposable licensed stations before distribution. |
| Existing deployment assumes one trusted pharmacy per database owner. | Preserve scoped queries and test cross-pharmacy fixtures. Reassess tenancy constraints and all backup/export paths before any hosted deployment. |

No production database, private issuer, user token, recovery password or workstation activation file was used for this verification.
