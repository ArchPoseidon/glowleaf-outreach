# Glowleaf Creator Outreach

Uploads a creator roster, emails invitations, negotiates fees **within approved limits**, escalates anything it may not decide, and sends the manager one summary per campaign. Code decides every fee and status; the language model only reads replies into structured facts.

## Quick start

```bash
npm install
cp .env.example .env        # defaults work: sandbox email, demo clock, stub classifier, embedded Postgres
npm run dev                 # embedded Postgres + migrations + API :4000 + worker + web :5173
npm test                    # unit + scenario tests (S1-S23) on a throwaway Postgres, no network
npm run test:e2e            # Playwright UI tests (needs `npm run dev` running; `npx playwright install chromium` once)
```
Open http://localhost:5173. The clickable mockups are in `mockups/index.html` (open the file directly).
`npm run fixtures` writes the sample rosters to `fixtures/` (one valid, one failing per check V1–V10). `npx tsx scripts/demo-campaign.mts` starts a demo campaign you can watch finish on its own.

## Layout
| Path | What |
|---|---|
| `packages/core` | Pure rules: lifecycle `next(state, event)`, amount parsing, classifier stub + guardrails + `decide`, email templates, roster validation V1–V10 |
| `packages/server` | Prisma/DB, clock, settings, outbox (idempotent, R6 + do-not-contact at send), inbound matching, timers/tick, summary, Gmail + Gemini adapters |
| `apps/api` | Fastify API + SSE (`/api/events`) |
| `apps/worker` | Separate process: ticks every 15 s (timers + Gmail polling every 30 s) |
| `apps/web` | React + Vite + Tailwind UI (every row/pill/button has a `data-testid`) |
| `prisma/` | Schema and migrations |

## Email modes (Settings screen, or `EMAIL_MODE`)
* **Sandbox (default).** Mail never leaves the machine; the in-app Mailbox is the outbox. Creator replies come from the Creator simulator (UI or `POST /api/sandbox/reply`). All other code is identical to Gmail mode.
* **Gmail.** Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a Gmail App Password; 2-Step Verification must be on; enable IMAP). Sends via SMTP `smtp.gmail.com:465` (Nodemailer), reads replies by polling IMAP every 30 s (ImapFlow + mailparser), marks processed mail seen, and never handles a message twice (unique Message-ID). Sandbox endpoints return 403 in this mode. Secrets live only in `.env` and are never logged or returned by the API.

## Clock modes (Settings, or `CLOCK_MODE`)
| | Reminder after no reply | No-response after reminder | Hard deadline after launch |
|---|---|---|---|
| **Real** | 40 min | 40 min | 110 min |
| **Demo** | 4 min | 4 min | 11 min |

All timing goes through one `Clock`; timers live in the database so a restart loses nothing. In sandbox, `POST /api/sandbox/clock/advance` jumps the clock (the UI has +5/+20/+60 buttons), so a full run takes seconds.

## Reading replies
`CLASSIFIER=auto` uses Gemini when `GEMINI_API_KEY` is set, else the deterministic stub. Gemini uses the Google Gen AI SDK, model from `GEMINI_MODEL`, temperature 0, JSON schema output; 3 attempts then falls back to "unclear" and flags the invite. Every adapter's output is schema-checked; confidence < 0.7 or a fee not literally present in the text is treated as unclear. Raw input, model output and decision are stored per reply and shown on the invite page.

## Test API (sandbox mode)
| Endpoint | Does |
|---|---|
| `POST /api/campaigns/upload` | multipart field `file`; returns `{campaignId, valid, problems[], managersEmailed[], preview}` |
| `POST /api/campaigns/:id/launch` | launch a validated campaign (409 otherwise) |
| `POST /api/sandbox/reply` | `{inviteId:"INV-003", campaignId?, body, fromEmail?, subject?, autoReply?}` |
| `POST /api/sandbox/clock/advance` | `{minutes}`; also runs a worker tick |
| `GET /api/campaigns/:id/state` | every invitation's status, fee, counters and emails, plus `summaryText` |
| `GET /api/sandbox/outbox` | every email sent (also `?campaignId=`), including BLOCKED ones |
| `POST /api/sandbox/reset` | wipe sandbox data and the clock offset |
Also: `POST /api/sandbox/tick`, `GET/PUT /api/settings`, `GET /api/campaigns`, `GET /api/invitations/:id`, `GET /api/mailbox`, `GET /api/audit`, `GET /api/rules`. Full UI contract: `docs/api-contract.md`.

## Switching to Neon / going live
Put the Neon string in `.env` as `DATABASE_URL` (the embedded Postgres is then skipped), run `npm run db:migrate`, then `npm run dev`. See `docs/review-packet.md` for the external checklist.

## Hosted app and live test

- **Live app:** https://glowleaf-outreach-cyan.vercel.app (Vercel project `glowleaf-outreach`, functions in Singapore next to the Neon database). Anyone can open it as a **read-only public view** with email addresses masked. The owner opens it once from the private link (`/?key=...`, the key is the `ACCESS_KEY` environment variable and is never in this repo) to upload, launch and change settings. The app always sends real email through Gmail; there is no sandbox in the product.
- **One Vercel project only:** this repo must be deployed from the repository root (`vercel.json` routes every `/api` path to `api/index.mjs` and builds the web app). A project whose Root Directory is `apps/web` cannot work, because the API lives outside that folder.
- **No always-on worker on Vercel Hobby:** the open dashboard asks the server to check mail and timers every 5 seconds. For unattended runs start `npm run dev` on a machine with the same `.env`.
- **Database:** the hosted app uses the `live` schema of the Neon database (`?schema=live`).
- **Input:** upload an .xlsx or paste a public Google Sheet link. Template headers: `creator_id, name, email, niche, standard_fee, max_fee` and `invite_id, creator_id, campaign, deliverables, post_deadline, manager_email` (`product` optional).
- **Docs:** `docs/product-flow.md`, `docs/component-map.html` (swimlane components map), `docs/email-samples.md`, `docs/edge-cases.md`, `docs/case-research.md`, `docs/live-test-playbook.md`, `docs/live-run-hosted.md` (real conversations from the deployed app).
- **Tests:** `npm test` (uses an internal test double for email, enabled only by `ALLOW_SANDBOX=1`), `npm run test:e2e`, `npm run redteam -- gemini`, `scripts/run-hosted.mts` (live test against the deployed app).
