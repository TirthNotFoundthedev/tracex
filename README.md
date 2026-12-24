# TraceX

**TraceX helps police investigators see when the same person, phone number, bank account or vehicle shows up in more than one case, and shows the proof behind every link.**

## The problem

A criminal rarely works on one case only. The same phone number may appear in a robbery report in one district, in a bank transfer in another, and in a call record somewhere else. Each case sits in its own file, and the names are often spelled in different ways ("Mohd Irfan", "Mohammad Irfaan"), written in different scripts, or typed with small mistakes. Finding these connections by hand takes days, and some are never found.

## What TraceX does

1. **Reads case material.** FIR text, call records, bank statements and case details are loaded into the system.
2. **Finds the things that matter.** People, phone numbers, bank accounts, vehicles and organisations are picked out of each case.
3. **Compares across cases.** TraceX looks for the same item in different cases. It checks exact matches (the same phone number), similar names and spellings, and shared surroundings (the same contacts, the same account partners, the same place).
4. **Gives each link a score and a plain reason.** A link is either a **Strong match** (the system joins it) or a **Possible match** (a person must check it).
5. **Keeps a person in charge.** Officers confirm or reject links. Every decision is written to a tamper-evident audit log.

Every link shows **why we think so**, **why it may be wrong**, and **exactly where it came from** (case, document, page and line). Nothing is a black box.

## What it looks like

### Officer app: simple, one action per screen

Built for every rank, including officers who are not comfortable with computers. It works in **English and Hindi**.

| Where else does this person appear?                                                                                                           | Why are these linked?                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| ![Also appears in: a possible match in another case, and a case the officer cannot see](docs/design/screenshots/redesign/officer-also-en.png) | ![Please check this link: both records side by side, reasons for and against](docs/design/screenshots/redesign/officer-link-en.png) |

The officer opens a case, picks a person or phone number, and sees every other case it appears in. One tap shows the reasons, and the officer can confirm the link or say they are not the same.

**The same screen in Hindi:**

![Link detail in Hindi](docs/design/screenshots/redesign/officer-link-hi.png)

### Admin panel: for senior officers and system administrators

| Review queue                                                                                             | Network graph                                                                           |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Review queue showing strong and possible matches](docs/design/screenshots/redesign/admin-queue-en.png) | ![Network of linked phone numbers](docs/design/screenshots/redesign/admin-graph-en.png) |

| Audit log                                                         | Score thresholds                                                                 |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| ![Audit log](docs/design/screenshots/redesign/admin-audit-en.png) | ![Thresholds settings](docs/design/screenshots/redesign/admin-thresholds-en.png) |

The admin panel is where cases are uploaded and matched, where possible links are reviewed, where access requests and users are managed, and where the network of links can be explored as a picture.

## How a link is scored

| Band               | Meaning                    | What happens                                         |
| ------------------ | -------------------------- | ---------------------------------------------------- |
| **Strong match**   | The evidence is clear.     | Joined by the system, still open to review and undo. |
| **Possible match** | Some evidence, not enough. | Waits in the review queue for an officer to check.   |
| **Low**            | Weak or no evidence.       | Not shown as a link.                                 |

Scores run from 0 to 100. The cut-off points are set by an administrator on the Thresholds screen.

## Built-in safeguards

- **Access control.** Officers see only the cases in their own police area. A link to another area appears as a locked item, and the officer can ask for access.
- **Audit log.** Every sign-in, decision and change is recorded in a chain that shows if anything has been altered.
- **Reversible decisions.** A confirmed or rejected link can be undone by a supervisor.
- **Synthetic data only.** All demo data is made up. No real case, person or number is used.

## How it is built

| Part                                     | Folder          | Technology                          |
| ---------------------------------------- | --------------- | ----------------------------------- |
| Matching engine and API                  | `backend/`      | Python, FastAPI                     |
| Officer app                              | `apps/officer/` | React, TypeScript, Vite             |
| Admin panel                              | `apps/admin/`   | React, TypeScript, Vite, D3 (graph) |
| Shared screens, colours and translations | `packages/ui/`  | React, TypeScript                   |
| Graph of cases and links                 | Neo4j           | Cypher                              |
| Users, decisions and audit log           | PostgreSQL      |                                     |
| Demo data generator                      | `data-kit/`     | Python                              |
| API contract                             | `contracts/`    | OpenAPI                             |

For the full design, read [docs/architecture.md](docs/architecture.md). The API contract is in [contracts/openapi.yaml](contracts/openapi.yaml).

## Run it

You need:

- Docker with Compose v2
- [uv](https://docs.astral.sh/uv/) (installs Python 3.12 on demand)
- Node.js 22 and npm 10+

```
cp .env.example .env
docker compose up --build
```

This starts the API and both apps:

| What            | URL (default)         | Port variable in `.env` |
| --------------- | --------------------- | ----------------------- |
| Officer app     | http://localhost:4173 | `OFFICER_PORT`          |
| Admin app       | http://localhost:4174 | `ADMIN_PORT`            |
| API (`/health`) | http://localhost:8000 | `API_PORT`              |
| Neo4j Browser   | http://localhost:7474 | `NEO4J_HTTP_PORT`       |

Each app is served by its own small nginx container, which also forwards `/api` to the API. The browser talks to one address only, so the API needs no CORS setting.

**Sign in** with a seeded user: the officer app with `asha`, the admin app with `hari`. Passwords are `TRACEX_SEED_PASSWORD_<NAME>` in `.env` (dev default `dev-only-seed-<name>`).

**Add demo cases.** The apps start empty. Run the demo seed to load made-up cases; the steps are in [docs/runbook.md](docs/runbook.md).

If a port is busy on your machine, change it in `.env` before `docker compose up`.

## Test

Backend:

```
cd backend
uv sync
uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest
```

Frontend (from the repo root):

```
npm ci
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
```

## More documents

- [docs/architecture.md](docs/architecture.md): how the parts fit together
- [docs/runbook.md](docs/runbook.md): running, seeding and operating the system
- [docs/design/](docs/design/): every screen, with screenshots

---

This project was made for Smart India Hackathon 2026
