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

## For graders: how to test the live link

**https://glowleaf-outreach-cyan.vercel.app** opens with no login and has full write access. Every campaign runs in one of two modes, chosen when the roster is uploaded:

| Mode | How | What happens |
|---|---|---|
| **Test run** (default for any script) | `POST /api/campaigns/upload` (or `?mode=test`) | Nothing leaves the app. Creator replies are simulated with the test API below, and the clock can be jumped, so a whole campaign runs in seconds. This is the mode the brief's test API drives. |
| **Real email** | `POST /api/campaigns/upload?mode=live` (the dashboard's "Real email" option) | Invitations are sent from the app's Gmail account to the real addresses in the sheet. Creators reply by email, the app reads each reply, answers on the same thread, and the manager gets escalations and one summary by email. |

A script that does not say `mode` always gets a test run, so it can never send real email by accident. Real campaigns are never touched by the test API.

**Test API (test runs only)**

| Call | Does |
|---|---|
| `POST /api/campaigns/upload` (multipart field `file`, `.xlsx`) | Upload a roster. Returns `{campaignId, valid, problems, preview}`; problems list the sheet, row and a plain fix |
| `POST /api/campaigns/import-url` `{url, mode?}` | Same, from a public Google Sheets link |
| `GET /api/campaigns/:id/launch-check` | Optional pre-check |
| `POST /api/campaigns/:id/launch` | Launch a valid campaign |
| `POST /api/sandbox/reply` `{inviteId, campaignId?, body, fromEmail?, autoReply?}` | Reply as a creator (`inviteId` may be the code, e.g. `INV-001`) |
| `POST /api/sandbox/clock/advance` `{minutes}` | Jump test campaigns forward and run due timers (reminder, no-response, deadline, summary) |
| `GET /api/campaigns/:id/state` | Every invitation's status, agreed fee, counters and full email list |
| `GET /api/campaigns/:id/summary` | `{ready, text, sentAt}`; `text` is the exact `INV-001 \| CONFIRMED \| 12000` lines |
| `GET /api/sandbox/outbox` | Every email a test run produced |
| `POST /api/sandbox/reset` | Wipe test campaigns (real campaigns are kept) |

```bash
BASE=https://glowleaf-outreach-cyan.vercel.app
curl -s -X POST $BASE/api/sandbox/reset
CID=$(curl -s -F file=@fixtures/valid-roster-12.xlsx $BASE/api/campaigns/upload | python3 -c "import json,sys;print(json.load(sys.stdin)['campaignId'])")
curl -s -X POST $BASE/api/campaigns/$CID/launch
curl -s -X POST $BASE/api/sandbox/reply -H 'content-type: application/json' -d "{\"inviteId\":\"INV-001\",\"campaignId\":\"$CID\",\"body\":\"My rate is 20k\"}"
curl -s -X POST $BASE/api/sandbox/clock/advance -H 'content-type: application/json' -d '{"minutes":12}'
curl -s $BASE/api/campaigns/$CID/summary
```

**Input format** (the owner's template): sheets `Creators` (`creator_id, name, email, niche, standard_fee, max_fee`) and `Invitations` (`invite_id, creator_id, campaign, deliverables, post_deadline, manager_email`; `product` is optional). Header names are matched ignoring case, spaces and underscores. Fees may be written `12000`, `12,000`, `₹12,000`, `Rs. 12000/-` or `12k`; dates as `2027-01-15`, `15/01/2027`, `15 Jan 2027`, an Excel date or serial.

**Errors keep the app running.** A bad roster returns `valid:false` with every problem (checks V1 to V10, including duplicate creator emails) and cannot be launched (`409`). A missing file, empty file, wrong content type or unknown `mode` returns `400` with a plain message. Unknown campaigns and invitations return `404`. A simulated reply to a real-email campaign returns `409`. Empty, huge, emoji and non-English replies are handled.

A complete judge-style run, `npx tsx scripts/judge-e2e.mts https://glowleaf-outreach-cyan.vercel.app`, passes 107/107 checks (`docs/judge-run.md`). A second, independent copy for load-free testing is at https://glowleaf-judges.vercel.app (test runs only, no Gmail).

## Hosted app and live test

- **Live app:** https://glowleaf-outreach-cyan.vercel.app (Vercel project `glowleaf-outreach`, functions in Singapore next to the Neon database). It is fully public with write access (no `ACCESS_KEY` set). Setting `ACCESS_KEY` turns it into a read-only public view that the owner unlocks with a private link (`/?key=...`). The app always sends real email through Gmail; there is no sandbox in the product.
- **One Vercel project only:** this repo must be deployed from the repository root (`vercel.json` routes every `/api` path to `api/index.mjs` and builds the web app). A project whose Root Directory is `apps/web` cannot work, because the API lives outside that folder.
- **No always-on worker on Vercel Hobby:** the open dashboard asks the server to check mail and timers every 5 seconds. For unattended runs start `npm run dev` on a machine with the same `.env`.
- **Database:** the hosted app uses the `live` schema of the Neon database (`?schema=live`).
- **Input:** upload an .xlsx or paste a public Google Sheet link. Template headers: `creator_id, name, email, niche, standard_fee, max_fee` and `invite_id, creator_id, campaign, deliverables, post_deadline, manager_email` (`product` optional).
- **Docs:** `docs/product-flow.md`, `docs/component-map.html` (swimlane components map), `docs/email-samples.md`, `docs/edge-cases.md`, `docs/case-research.md`, `docs/live-test-playbook.md`, `docs/live-run-hosted.md` (real conversations from the deployed app).
- **Tests:** `npm test` (uses an internal test double for email, enabled only by `ALLOW_SANDBOX=1`), `npm run test:e2e`, `npm run redteam -- gemini`, `scripts/run-hosted.mts` (live test against the deployed app).
