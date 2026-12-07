# PharmaSys

**A pharmacy management MVP for the Damanhour University Hospital pharmacy.**

PharmaSys includes secure sign-in, barcode checkout, shifts, warehouse receiving, treasury reconciliation and printable reports. The Windows desktop installer adds local database backups and separate system printer selections for receipts and barcode labels. Both clients include Arabic and English interfaces, light and dark themes and an offline Egyptian package catalog. [دليل تشغيل الصيدلية بالعربي](docs/PHARMACY-OPERATIONS-AR.md)

> Software Engineering Final Project · Faculty of Computers and Information, Damanhour University · 2027

---

## Lab 01: Branch Protection, Pull Requests & Merge Conflict

This repository implements and satisfies all deliverables and grading criteria for **Lab 01 (Version Control & Team Collaboration)** under the supervision of **Prof. Dr. Amr Abohany**.

* 📄 **Official Lab 01 Report:** [`docs/lab01/Lab01_Report.md`](docs/lab01/Lab01_Report.md)
* 📁 **Screenshots Directory:** [`docs/lab01/lab01_screenshots/`](docs/lab01/lab01_screenshots/)

### Lab 01 Deliverables & Evidence Summary

| Lab Criterion | Points | Status | Evidence Reference |
|:---|:---:|:---:|:---|
| **Repository Structure, .gitignore & README** | 2 / 2 | Fulfilled | Standardized repository layout, comprehensive `.gitignore`, and detailed `README.md` |
| **Merged, Reviewed PR from Every Member** | 3 / 3 | Fulfilled | [PRs #15 to #22](#merged-pull-requests-by-team-members) merged with peer review approvals |
| **Branch Protection Enforced on `main`** | 2 / 2 | Fulfilled | [Branch protection rule settings](#branch-protection-rule) |
| **Merge Conflict Created & Resolved Correctly** | 2 / 2 | Fulfilled | [Conflict drill & resolution walkthrough](#merge-conflict-creation--resolution) |
| **Commit Message Quality (Conventional)** | 1 / 1 | Fulfilled | Consistent conventional commits (`feat:`, `docs:`, `chore:`, descriptive titles) |
| **Total Score** | **10 / 10** | **Ready** | Full compliance with Lab 01 rubric |

---

### Branch Protection Rule
A branch protection rule was configured for the `main` branch:
- **Branch name pattern:** `main`
- **Require a pull request before merging:** Enabled
- **Require approvals:** Enabled (1 review required)
- **Dismiss stale pull request approvals when new commits are pushed:** Enabled
- **Enforced on administrators:** Enabled (`enforce_admins: true`)

![Branch Protection Rule](docs/lab01/lab01_screenshots/branch-protection.png)

---

### Merged Pull Requests by Team Members
Every team member contributed through pull requests rather than relying on one person to submit all changes:
* **Ahmed Tamer Elromy** ([@AhmedELRomy8](https://github.com/AhmedELRomy8)): PRs [#15](https://github.com/AhmedELRomy8/PharmaSys/pull/15), [#16](https://github.com/AhmedELRomy8/PharmaSys/pull/16), [#20](https://github.com/AhmedELRomy8/PharmaSys/pull/20)
* **Ali Mahmoud Ali** ([@AliMahmoud25845](https://github.com/AliMahmoud25845)): PRs [#17](https://github.com/AhmedELRomy8/PharmaSys/pull/17), [#19](https://github.com/AhmedELRomy8/PharmaSys/pull/19), [#21](https://github.com/AhmedELRomy8/PharmaSys/pull/21), [#22](https://github.com/AhmedELRomy8/PharmaSys/pull/22)
* **Abdelrahman Mahmoud Ali** ([@AbdelrahmanMahmoud312005](https://github.com/AbdelrahmanMahmoud312005)): PR [#18](https://github.com/AhmedELRomy8/PharmaSys/pull/18)

![All Pull Requests](docs/lab01/lab01_screenshots/all-pull-requests.png)

---

### Merge Conflict Creation & Resolution
During Lab 01, the team created and merged pull requests for changes to `TEAM.md` and `README.md`. A merge conflict occurred in `README.md` because the `ahmed` and `Ali` branches modified `README.md` concurrently. We resolved the conflict by merging `main`, selecting the intended final content (`2027`), and removing conflict markers. After committing the resolution and receiving peer review approval from AhmedELRomy8, the pull request was successfully merged into `main`.

1. **GitHub Detected the Conflict in PR #21:**
   
   ![Merge Conflict Detected](docs/lab01/lab01_screenshots/merge-conflict-detected.png)

2. **Conflict Resolved, Approved by Reviewer, and Merged:**
   
   ![Pull Request Successfully Merged](docs/lab01/lab01_screenshots/pull-request-merged.png)

---

## Vision

Hospital pharmacies lose time to manual sales logs, expired stock, and limited revenue visibility. The MVP digitizes the counter: cashiers can scan a barcode, review a calculated bill, take cash or card, and print a receipt. Checkout rechecks expiry and stock on the server and saves the invoice and stock changes in one transaction. Admins can review daily metrics, search inventory, see low-stock and expiry states, and add medicines.

## Features

- Username and password sign-in with admin/staff role checks
- Barcode and text search, cart editing, cash/card checkout, change calculation, and a printable receipt
- Server-side stock and expiry checks with atomic stock decrement and invoice creation
- Admin inventory list with search, low-stock/expiry filters, medicine editing, and soft-discontinuation that preserves invoice history
- Admin dashboard with daily sales, order count, sellable units, low-stock and expiry metrics, and recent invoices
- Daily and weekly sales reports with CSV export and gross profit coverage details
- Internal barcode assignment for new medicines and printable 3 × 8 A4 adhesive labels; staff can print from the read-only inventory view
- Windows x64 NSIS installer with an embedded local API, first-run administrator setup, and a per-user SQLite database
- Responsive layouts, keyboard scanner input, F2 checkout, visible focus states, and accessible status messages
- SQLite demo database and seeded sample accounts/catalog for local development

## UI/UX Design

* 🎨 **Figma Prototype:** [PharmaSys UI/UX Design on Figma](https://www.figma.com/design/uPhS36R2iNh8oTuTsQ05HG/Untitled?node-id=0-1&t=Q2DnbSz4QHAd6omc-1)

## Team

| Member | GitHub | Lab roles | Responsibility |
|:---|:---|:---|:---|
| **Ahmed Tamer ELromy** | [@AhmedELRomy8](https://github.com/AhmedELRomy8) | Team Lead · Git Master | Authentication, authorization, and app shell |
| **Ali Mahmoud Ali** | [@AliMahmoud25845](https://github.com/AliMahmoud25845) | QA Lead · Doc Lead | POS checkout, transaction safety, and sale walkthrough |
| **Abdelrahman Mahmoud Ali** | [@AbdelrahmanMahmoud312005](https://github.com/AbdelrahmanMahmoud312005) | Architect | Inventory management, admin dashboard, and data summaries |

The working agreement — rules, story ownership, sprints — lives in [`docs/team/TEAM-PLAN.md`](docs/team/TEAM-PLAN.md), with one personal playbook per member in `docs/team/`.

## Tech stack

| Layer | Choice |
| --- | --- |
| Backend | Python · FastAPI · SQLAlchemy — layered: router → service → repository |
| Database | SQLite (current demo) · PostgreSQL (planned production target) |
| Frontend | React · Vite · TypeScript · Tailwind CSS |
| Devices | WebHID / WebUSB with keyboard-mode fallback |
| Packaging | Electron + PyInstaller → NSIS installer |
| Quality | pytest · ruff · GitHub Actions |

Every significant decision is recorded as an ADR in `docs/adr/`.

## Repository layout

```
PharmaSys/
├── docs/
│   ├── lab01/                 # Lab 01 report and screenshots
│   │   ├── Lab01_Report.md
│   │   └── lab01_screenshots/
│   ├── team/                  # TEAM-PLAN.md + a personal playbook per member
│   ├── diagrams/              # PlantUML sources & high-resolution PNG exports
│   │   ├── source/            # Version-controlled .puml diagram sources
│   │   └── exports/           # Compiled production PNG diagrams
│   ├── adr/                   # Architecture Decision Records (ADR-001, ADR-002)
│   ├── requirements.md        # 27 user stories with Gherkin acceptance criteria
│   ├── use-cases.md           # Fully-dressed use case specifications
│   └── traceability.md        # Bidirectional requirements-to-design matrix
├── src/
│   ├── backend/
│   │   ├── app/                # FastAPI, services, repositories and models
│   │   └── tests/              # Unit, database and packaged API checks
│   └── frontend/
│       ├── src/                # React and TypeScript application
│       └── desktop/            # Electron launcher and Windows integrations
├── pytest.ini
├── TEAM.md                     # Team profiles and roles
└── .github/workflows/          # Repository automation, when configured
```

## Run the MVP locally

For the Windows installer, each pharmacy receives a device-bound activation file from the publisher. The setup wizard configures scheduled local backups or encrypted copies in an existing cloud-sync folder. [دليل التفعيل والنسخ والاسترجاع](docs/ACTIVATION-AND-BACKUPS-AR.md)

Start the API from one terminal:

```powershell
cd src/backend
Copy-Item .env.example .env
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload
```

Start the web app from a second terminal:

```powershell
cd src/frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Local demo logins are listed in [the application walkthrough](docs/APP-WALKTHROUGH.md). The API schema is available at `http://127.0.0.1:8000/docs`.

## Workflow

Every change reaches `main` through a reviewed pull request (GitHub Flow):

1. branch — `feature/US-07-scan-barcode`
2. small conventional commits — `feat(pos): add scan to cart`
3. pull request — reviewed by a teammate (rotation defined in TEAM-PLAN)
4. merge — then the board card moves to Done

## Status

The [course project report](docs/FINAL-REPORT.md) includes the integrated demo and verification results. See the [database ERD](docs/diagrams/database.md) and [Arabic team practice guide](docs/team/ORAL-PRACTICE.md) for the oral examination.

Labs 01–04 — repository workflow, requirements, UML, and architecture — are complete. The current review branches cover sign-in, POS checkout, staff shifts and drawer reconciliation, inventory and cost capture, staff accounts, period reports, the admin dashboard, barcode labels, and the Windows installer build. Remaining planned stories include returns, camera/device integration, interaction warnings, generic alternatives, purchase-order drafts, digital receipts, and dark mode. The installer has not been exercised on a clean Windows VM, and cloud sync, production database migrations, and code signing remain pending.

### Lab Deliverables Index
* **Lab 01 (Version Control & Team Collaboration):**
  - 📄 Report & Evidence: [docs/lab01/Lab01_Report.md](docs/lab01/Lab01_Report.md)
* **Lab 02 (Requirements Engineering):**
  - 📋 Requirements Specification: [docs/requirements.md](docs/requirements.md) (27 User Stories, INVEST breakdown, Gherkin criteria)
* **Lab 03 (UML Modelling I):**
  - 📐 Use Case Diagram: [docs/diagrams/exports/use-case.png](docs/diagrams/exports/use-case.png) ([source](docs/diagrams/source/use-case.puml))
  - 🏛️ Domain Class Diagram: [docs/diagrams/exports/domain-classes.png](docs/diagrams/exports/domain-classes.png) ([source](docs/diagrams/source/domain-classes.puml))
  - 📝 Fully-Dressed Use Case: [docs/use-cases.md](docs/use-cases.md)
  - 🔗 Requirements Traceability Matrix: [docs/traceability.md](docs/traceability.md)
* **Lab 04 (Modelling II & Software Architecture):**
  - ⏱️ Sequence Diagram 1 (POS Sale): [docs/diagrams/exports/sequence-sale.png](docs/diagrams/exports/sequence-sale.png) ([source](docs/diagrams/source/sequence-sale.puml))
  - ⏱️ Sequence Diagram 2 (Auth & RBAC): [docs/diagrams/exports/sequence-login.png](docs/diagrams/exports/sequence-login.png) ([source](docs/diagrams/source/sequence-login.puml))
  - 🔄 State Machine Diagram (Sale Lifecycle): [docs/diagrams/exports/state-sale.png](docs/diagrams/exports/state-sale.png) ([source](docs/diagrams/source/state-sale.puml))
  - 🏗️ Component Architecture Diagram: [docs/diagrams/exports/component-architecture.png](docs/diagrams/exports/component-architecture.png) ([source](docs/diagrams/source/component-architecture.puml))
  - 📜 ADR-001 (Layered Architecture): [docs/adr/ADR-001-layered-architecture.md](docs/adr/ADR-001-layered-architecture.md)
  - 📜 ADR-002 (Technology Stack): [docs/adr/ADR-002-technology-stack.md](docs/adr/ADR-002-technology-stack.md)
* **UI/UX Design:**
  - 🎨 Figma Prototype: [PharmaSys UI/UX Design on Figma](https://www.figma.com/design/uPhS36R2iNh8oTuTsQ05HG/Untitled?node-id=0-1&t=Q2DnbSz4QHAd6omc-1)
* **Team Governance:**
  - 🗺️ Roadmap & Team Ownership: [docs/team/TEAM-PLAN.md](docs/team/TEAM-PLAN.md)

