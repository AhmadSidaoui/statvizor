# CafeManager agent

Runs SQL queries on behalf of a CafeManager connection that's set to **Run mode:
Agent** — for a database the backend itself can't reach (e.g. an on-prem SQL
Server behind a router, only visible on its own local network).

It never receives your SQL Server credentials from CafeManager. You configure
those locally, in this folder's `.env`, on a machine that already has network
access to the database. The agent only ever receives *what query to run*, and
only ever sends back rows or an error — never anything else about your
database.

## Two versions — pick one

- **`index.js`** (Node.js) — use this unless you have a reason not to.
- **`agent.ps1`** (PowerShell) — functionally identical, for a machine that
  can't run modern Node.js (Node 18+ doesn't support Windows 7/8/8.1). Needs
  only PowerShell 2.0+ and .NET Framework 4.5+, both already on any
  reasonably-current Windows 7 machine — no Node, no `npm install`, nothing
  else to install. Reads the same `.env` file.

  On an old, never-patched Windows 7 install, TLS 1.2 connections can fail
  even with .NET Framework 4.5+ present — see Troubleshooting below.

  Run it with `powershell.exe -ExecutionPolicy Bypass -File agent.ps1`, and
  point Task Scheduler's Action at `powershell.exe` with those same arguments
  instead of `node.exe`/`index.js`.

## How it works

1. It polls `GET /agent/next-job` every `POLL_INTERVAL_MS` (default 30s).
2. When a source's scheduled run or manual "Run" click on the platform is due
   for an agent-managed connection, that shows up as a job here.
3. It runs the job's query against the SQL Server configured in `.env`.
4. It reports the rows (or an error) back to the platform, which ingests them
   exactly the same way a direct connection or file upload would.

Nothing about scheduling lives here — daily/weekly/monthly schedules and
manual runs are still configured entirely on the platform's Sources/Workflows
pages. This script only executes what the platform already decided is due.

## Setup

1. Put this `agent` folder on a machine that's on the same network as your
   SQL Server (the POS machine itself, or a small always-on PC near it works
   well).
2. Install [Node.js](https://nodejs.org) (18 or newer) on that machine if it
   isn't already there.
3. Install dependencies:
   ```
   npm install
   ```
4. Copy `.env.example` to `.env` and fill it in:
   - `API_BASE_URL` — your CafeManager backend's address.
   - `AGENT_TOKEN` — on the Connections page, create (or edit) a connection
     with Run mode "Agent". A token is shown once — copy it in here. If you
     ever lose it, use "Regenerate token" on that connection to get a new one
     (this immediately invalidates the old one).
   - The `SQL_*` fields — the same values you'd put in the connection's form
     on the platform.
5. Start it:
   ```
   npm start
   ```
   You should see `CafeManager agent starting — polling ... every 30000ms`.

## Keeping it running

This is a plain long-running Node process — it needs to stay alive to be
useful, and restart if the machine reboots. A few ways to do that on Windows:

- **Task Scheduler**: create a task that runs `node index.js` (working
  directory set to this folder) "At startup," with "Repeat task if it fails"
  enabled.
- **[pm2](https://pm2.keymetrics.io/)**: `npm install -g pm2`, then
  `pm2 start index.js --name cafemanager-agent` and `pm2 save` +
  `pm2 startup` so it survives reboots.
- **[NSSM](https://nssm.cc/)** or `node-windows`: wraps it as an actual
  Windows service, if you want it to run without any user logged in.

Any of these work — pick whichever you're already comfortable with.

## Troubleshooting

- **Nothing happens after "Run" on the platform**: check the source's row on
  the Sources page — it should show "Waiting for agent…". If it stays that
  way, the agent isn't polling (check it's actually running and the token
  matches).
- **`401`/`404` from the backend**: the token in `.env` doesn't match a
  live agent-mode connection — regenerate it from the Connections page and
  update `.env`.
- **(PowerShell version) `The underlying connection was closed: An
  unexpected error occurred on a send`**: the OS itself can't negotiate a
  TLS 1.2 cipher suite the backend accepts — common on a Windows 7 machine
  that's never had Windows Update's 2015 security rollups applied, even with
  a recent .NET Framework installed (.NET relies on the OS's own TLS
  component, Schannel, for the actual handshake). Fix: install
  **KB3042058** from the
  [Microsoft Update Catalog](https://www.catalog.update.microsoft.com/Search.aspx?q=KB3042058)
  — search for "Security Update for Windows 7 (KB3042058)" (pick the
  x86/32-bit or x64 entry matching the machine), download the `.msu`, and
  install it. Installing a `.msu` requires the Windows Update service
  (`wuauserv`) to be running — if it's disabled, temporarily set it to
  Manual and start it (`services.msc`, or `sc config wuauserv start=
  demand` then `net start wuauserv`), install the update, reboot, and
  disable the service again afterward if you'd prefer it off.
- **SQL connection errors**: these show up as the source's "failed" message
  on the platform (the agent reports them back rather than failing silently)
  — check `SQL_HOST`/`SQL_PORT`/credentials in `.env` against what actually
  works from this machine.
