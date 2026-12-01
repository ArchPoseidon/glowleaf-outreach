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

## For judges: the live app (real email, real conversations)

**https://glowleaf-outreach-cyan.vercel.app** is fully public with write access. Nothing is simulated: invitations go out from the app's Gmail account, land in real inboxes, the creator replies to that email, the app reads the reply, answers on the same thread, and keeps going until the invitation closes. The manager address in the sheet receives escalations and one summary.

A script only needs these calls; the app checks Gmail and runs its timers whenever the campaign is read, so no dashboard or worker is needed:

| Step | Call |
|---|---|
| Upload the roster (.xlsx in the template format, with real creator and manager inboxes) | `POST /api/campaigns/upload` (multipart field `file`) or `POST /api/campaigns/import-url` `{url}` |
| Check before sending (optional) | `GET /api/campaigns/:id/launch-check` |
| Send the invitations | `POST /api/campaigns/:id/launch` |
| Creators reply by email to the invitation (from their inbox, using Reply) | real email |
| Watch the conversation (poll every 5-10 s) | `GET /api/campaigns/:id/state` (every invitation's status, agreed fee and full email thread) |
| Escalations and the summary | `GET /api/escalations`, `GET /api/campaigns/:id/summary` |

Typical reply time is 15-25 seconds after the creator's email arrives. Demo timing: one reminder after 4 minutes of silence, no-response 4 minutes later, and everything closes 11 minutes after launch, when the summary is emailed. Gmail allows about 500 sent emails a day for the account.

## For judges: public test deployment

**https://glowleaf-judges.vercel.app** is a separate public copy for automated testing without real email (simulated replies, clock jumps, reset). It runs the same code with live Gemini reading replies, but email stays inside the app (sandbox): it has no Gmail credentials, so it cannot send real email. No sign-in is needed, and the full test API from the brief is open. Anyone can reset it, so expect other testers' data.

| Endpoint | Does |
|---|---|
| `POST /api/campaigns/upload` (multipart field `file`) | Upload a roster (.xlsx); returns `{campaignId, valid, problems, preview}` |
| `POST /api/campaigns/import-url` `{url}` | Same, from a public Google Sheets link |
| `POST /api/campaigns/:id/launch` | Launch a validated campaign |
| `POST /api/sandbox/reply` `{inviteId, campaignId?, body, fromEmail?, autoReply?}` | Reply as a creator (`inviteId` can be the code, e.g. `INV-001`) |
| `POST /api/sandbox/clock/advance` `{minutes}` | Move the clock forward and run due timers |
| `GET /api/campaigns/:id/state` | Every invitation's status, fee, counters and full email list |
| `GET /api/campaigns/:id/summary` | `{ready, text, sentAt}` |
| `GET /api/sandbox/outbox` | Every email the system sent |
| `POST /api/sandbox/reset` | Wipe all data |

```bash
BASE=https://glowleaf-judges.vercel.app
curl -s -X POST $BASE/api/sandbox/reset
CID=$(curl -s -F file=@fixtures/valid-roster-12.xlsx $BASE/api/campaigns/upload | python3 -c "import json,sys;print(json.load(sys.stdin)['campaignId'])")
curl -s -X POST $BASE/api/campaigns/$CID/launch
curl -s -X POST $BASE/api/sandbox/reply -H 'content-type: application/json' -d "{\"inviteId\":\"INV-001\",\"campaignId\":\"$CID\",\"body\":\"My rate is 20k\"}"
curl -s -X POST $BASE/api/sandbox/clock/advance -H 'content-type: application/json' -d '{"minutes":12}'
curl -s $BASE/api/campaigns/$CID/summary
```

Fixtures: `fixtures/valid-roster-12.xlsx`, `fixtures/fail-V1.xlsx` to `fail-V10.xlsx` (V10 needs `blocked@creatormail.test` to have opted out first), and `fixtures/mock/` (three 10-creator sheets in the owner's template). A complete judge-style run, `npx tsx scripts/judge-e2e.mts https://glowleaf-judges.vercel.app`, passes 107/107 checks (`docs/judge-run.md`).

The production app, **https://glowleaf-outreach-cyan.vercel.app**, is fully public with write access and sends **real email** through Gmail. Creators reply by real email to the app's Gmail inbox; the sandbox endpoints (simulated replies, clock jumps, reset) are only on the judges' deployment above. Demo timing: reminder 4 min, no-response 4 min later, close and summary 11 min after launch. Setting `ACCESS_KEY` in Vercel locks it to a private link again.

## Hosted app and live test

- **Live app:** https://glowleaf-outreach-cyan.vercel.app (Vercel project `glowleaf-outreach`, functions in Singapore next to the Neon database). It is fully public with write access (no `ACCESS_KEY` set). Setting `ACCESS_KEY` turns it into a read-only public view that the owner unlocks with a private link (`/?key=...`). The app always sends real email through Gmail; there is no sandbox in the product.
- **One Vercel project only:** this repo must be deployed from the repository root (`vercel.json` routes every `/api` path to `api/index.mjs` and builds the web app). A project whose Root Directory is `apps/web` cannot work, because the API lives outside that folder.
- **No always-on worker on Vercel Hobby:** the open dashboard asks the server to check mail and timers every 5 seconds. For unattended runs start `npm run dev` on a machine with the same `.env`.
- **Database:** the hosted app uses the `live` schema of the Neon database (`?schema=live`).
- **Input:** upload an .xlsx or paste a public Google Sheet link. Template headers: `creator_id, name, email, niche, standard_fee, max_fee` and `invite_id, creator_id, campaign, deliverables, post_deadline, manager_email` (`product` optional).
- **Docs:** `docs/product-flow.md`, `docs/component-map.html` (swimlane components map), `docs/email-samples.md`, `docs/edge-cases.md`, `docs/case-research.md`, `docs/live-test-playbook.md`, `docs/live-run-hosted.md` (real conversations from the deployed app).
- **Tests:** `npm test` (uses an internal test double for email, enabled only by `ALLOW_SANDBOX=1`), `npm run test:e2e`, `npm run redteam -- gemini`, `scripts/run-hosted.mts` (live test against the deployed app).
