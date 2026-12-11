# Statvizor

A multi-tenant analytics platform that pulls operational data from on-premise SQL Server databases, organizes it into hierarchies and signals, and turns it into dashboards. Live at [statvizor.com](https://statvizor.com).

## What it does

- **Connects to on-premise data**: a lightweight agent runs inside the customer's network, polls the platform for jobs and queries the local SQL Server, so the database is never exposed to the internet. It runs on old machines too (Node 12, Windows 7).
- **Models the data**: entities, hierarchies and signals with units and unit conversion. Supports daily, high-frequency and static values, file uploads (Excel) and manual entry.
- **Schedules ingestion**: data sources run on configurable schedules.
- **Visualizes it**: financial and inventory dashboards, plus saved views.
- **Multi-tenant**: workspaces with members, JWT authentication, email verification and an admin panel.
- **Secure by default**: database credentials are encrypted at rest (AES-256-GCM), and passwords are hashed with bcrypt.

## Architecture

```
Browser (React)  ──►  API (NestJS)  ──►  PostgreSQL (Prisma)
                          ▲
                          │ HTTPS polling with agent token
                          │
                  Agent (Node.js)  ──►  Customer SQL Server
                  inside customer network
```

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | React, TypeScript, Vite, TanStack Query, React Router |
| Backend | NestJS, TypeScript, Prisma, PostgreSQL, Passport/JWT, scheduled jobs |
| Agent | Node.js, mssql (plus a PowerShell variant) |
| Infra | Render, custom domain, Resend for email |

## Project structure

```
frontend/   React app (dashboards, data, connections, settings)
backend/    NestJS API and Prisma schema
agent/      On-premise SQL Server agent
```

## Running locally

```bash
npm install
npm run install:all
```

Copy each `.env.example` to `.env` in `backend/`, `frontend/` and `agent/`, fill in the values, then run:

```bash
npm run prisma:migrate --prefix backend
npm start
```

This starts the API on port 3000 and the frontend dev server together.
