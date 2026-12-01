# Component map

## How the pieces connect

```mermaid
flowchart LR
  F[Founder] --> D[Dashboard<br/>React]
  D --> A[API<br/>Fastify on Vercel]
  A --> E[Engine<br/>rules and replies]
  E --> N[(Neon Postgres<br/>state, audit log)]
  E --> G[Gemini<br/>reads replies only]
  E <--> M[Gmail<br/>SMTP send, IMAP read]
  M <--> C[Creators]
  M --> MG[Manager<br/>escalations, summary]
  W[Worker<br/>optional, always-on] --> E
```

## The path of one reply

```mermaid
flowchart TB
  P[1 Poll Gmail every 3-5 s, match the thread] --> CL[2 Clean the reply: strip quotes and signatures]
  CL --> AI[3 Gemini extracts intent, amount, terms]
  AI --> GU[4 Guardrails: valid schema, confidence, fee appears in text, keyword safety nets]
  GU --> R[5 State machine decides: next state, event]
  R --> T[6 Template email, fee cap checked, sent once]
  R -. term not in brief .-> ESC[Escalation email to manager]
```

## Components and where they live

| Component | What it does | Files |
|---|---|---|
| **Dashboard** | Upload (file or Google Sheet link), validation, launch confirm, campaign board, invite thread, escalations inbox, summary, export, settings | `apps/web/src/` (pages, `api.ts`, `ui.tsx`) |
| **API** | Upload, launch, state, sandbox/test endpoints, escalations, exports, private-link gate, tick | `apps/api/src/index.ts`, `apps/api/src/serverless.ts` (Vercel entry), `api/index.mjs` (generated bundle; vercel.json routes every /api path to it) |
| **Worker** | Ticks every 5 s: due timers, mail polling, retries. Optional on Vercel, required for unattended runs | `apps/worker/src/index.ts`, `packages/server/src/engine/timers.ts` |
| **State machine** | One pure function `next(state, event)`: every status and fee change | `packages/core/src/stateMachine.ts` |
| **Reply reader** | Cleaning, classifier interface, guardrails, keyword safety nets, legal-threat opt-out, `decide()` | `packages/core/src/reply.ts`, `classifier.ts`, `amounts.ts` |
| **Gemini adapter** | Structured JSON extraction, low thinking, 12 s timeout, 3 tries | `packages/server/src/classifier-gemini.ts` |
| **Email templates** | Every creator, escalation and summary email. Numbers inserted by code | `packages/core/src/templates.ts` |
| **Outbox** | Idempotent send, do-not-contact and fee-cap checks at send time, crash recovery | `packages/server/src/engine/outbox.ts` |
| **Mail transports** | Gmail (pooled SMTP, batched IMAP) and sandbox (in-app mailbox) | `packages/server/src/mail/` |
| **Inbound** | Thread matching, storing, classifying, applying events | `packages/server/src/engine/inbound.ts`, `invitations.ts` |
| **Roster** | Excel and Google Sheet import, header mapping, checks V1 to V10 | `packages/core/src/roster.ts`, `packages/server/src/engine/campaigns.ts`, `sheetLink.ts` |
| **Summary** | One summary per manager, exact format, sent once | `packages/server/src/engine/summary.ts` |
| **Manager tools** | Escalation inbox, launch pre-check, CSV/Excel export | `packages/server/src/engine/manager.ts` |
| **Data** | Creator, Campaign, Invitation, EmailMessage, Timer, ClassifierRun, Escalation, DoNotContact, Setting, AuditEvent | `prisma/schema.prisma`, `prisma/migrations/` |
| **Tests** | Unit, integration, browser, red-team corpus, real-Gmail and scenario runs | `tests/`, `scripts/run-redteam.mts`, `scripts/run-scenarios.mts`, `scripts/e2e-gmail.mts` |

## Where each rule is enforced

| Rule | Enforced in |
|---|---|
| No email states a fee above the maximum (R6) | `outbox.ts` at send time (and `templates.ts` builds the number) |
| The AI never decides | `stateMachine.ts` and `classifier.ts` (`decide`); the adapter only returns facts |
| A fee the AI reports must be in the reply | `classifier.ts` (`guard`) |
| One counter, one clarification, one reminder | `stateMachine.ts` counters per invitation |
| Opt-out gets no email, ever | `outbox.ts` do-not-contact check + `stateMachine.ts` |
| Summary sent once | `summary.ts` atomic claim in the database |
| No duplicate emails after a restart | `outbox.ts` unique idempotency key per planned email |
| Private link | `apps/api/src/index.ts` `ACCESS_KEY` gate |
