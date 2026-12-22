# PharmaSys documentation

[Overview and screenshots](../README.md) · [Windows installation](../README.md#install-on-windows) · [Demonstration](FINAL-REPORT.md#desktop-demonstration) · [Design gallery](diagrams/README.md)

## Operator guides

- [Windows setup, activation, pairing and recovery](DEPLOYMENT.md)
- [First sale](../README.md#try-a-sale) and [workspaces](../README.md#a-day-in-the-pharmacy)
- [Current desktop UI and prototype](DESIGN.md)

## Development and delivery

[Refactoring report](REFACTORING.md) · [Workflow boundaries](adr/ADR-003-workflow-boundaries.md) · [Regression checks](TESTING.md) · [Changed files](refactoring-files.md)

| Task | Guide |
| --- | --- |
| Start the API and web interface | [Run from source](../README.md#run-from-source) and [demo accounts](APP-WALKTHROUGH.md#development-demo-accounts) |
| Follow sign-in, checkout, stock or shift reconciliation through the code | [Application walkthrough](APP-WALKTHROUGH.md) |
| Look up an endpoint, payload or permission | [HTTP reference and examples](api.md) |
| Check tables, columns and foreign keys | [Database diagrams and data dictionary](diagrams/database.md) |
| Run tests, package the desktop app or find the installer | [Windows build and verification](../release/README.md) |
| Inspect the architecture | [Layers and responsibilities](adr/ADR-001-layered-architecture.md), [technology choices](adr/ADR-002-technology-stack.md) and [database model](diagrams/database.md) |
| Read or edit a UML diagram | [Gallery and rendering steps](diagrams/README.md) and [PlantUML sources](diagrams/source) |

## Course evidence

The [course report](FINAL-REPORT.md) includes a till-to-stock demonstration, verification results and remaining acceptance checks. Compare the [archived Lab 02 baseline](requirements-lab02.md) with the [current requirements](requirements.md) and [quality targets](requirements.md#quality-requirements). The release catalog covers 33 tracked stories and five locally documented additions.

- [Use cases](use-cases.md) and [requirements traceability](traceability.md)
- [Lab 01 report and collaboration evidence](lab01/Lab01_Report.md)
- [Team members](../TEAM.md), [working agreement](team/TEAM-PLAN.md) and [oral practice guide](team/ORAL-PRACTICE.md)
- [UI design](DESIGN.md), [story board](https://github.com/users/AhmedELRomy8/projects/1) and [user stories](https://github.com/AhmedELRomy8/PharmaSys/issues?q=is%3Aissue+label%3Auser-story)
