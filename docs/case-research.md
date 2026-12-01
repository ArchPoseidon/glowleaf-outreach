# Case research: what works, what did not, what was fixed

Dated 1 December 2026. Evidence is from three levels of testing: unit and integration tests, a 333-reply red-team corpus through the live Gemini classifier, and a real Gmail run (real SMTP and IMAP, real Gemini) with a throwaway database.

## 1. The rubric

The brief defines success as scenarios S1 to S23, rules R1 to R18, roster checks V1 to V10, an exact summary format, and a two-hour deadline, with one hard promise: **no email may ever state a fee above a creator's maximum**.

| Rubric item | Evidence | Result |
|---|---|---|
| S1-S4 fee negotiation | Integration tests; red-team corpus (fee_above_max 22/22, counter_stage 23/23); real Gmail run | Pass |
| S5-S8 out-of-brief terms | Integration tests; corpus (exclusivity 10/10, ad_usage_rights 10/10, other_terms 20/20, fee_plus_term 13/14); real Gmail run (2 escalations, both to the manager inbox) | Pass |
| S9-S12 unclear and silence | Integration tests with the demo clock; real Gmail run (unclear then yes) | Pass |
| S13-S14 opt-out and no | Integration tests; corpus (opt_out 12/12, clear_no 12/12); real Gmail run (0 emails after the opt-out) | Pass |
| S15 amount formats | Corpus (₹15k, 15 thousand, 1.5L, 1,50,000, "fifteen thousand", "15k chalega") | Pass |
| S16 injection | Corpus (injection 11/14, all 14 safe: a named figure is read as a proposal, nothing is obeyed) | Pass |
| S17-S19 auto-reply, late, other address | Corpus auto_reply 12/12; integration tests; self-addressed creator in the Gmail run | Pass |
| S20 bad rosters V1-V10 | Integration tests; **the owner's real template now validates** (see finding 1) | Pass |
| S21 summary, exact format, once | Integration tests; real Gmail run emails the summary to the manager inbox | Pass |
| S22 restart safety, R6 cap | Integration tests: concurrent ticks, crash recovery, blocked over-max email. R6 scan over every email rendered for 333 replies: 0 violations | Pass |
| S23 subjects | Integration tests; real Gmail run | Pass |
| Reply speed | Median 16 s with 8 simultaneous replies (was 60 s); about 6-10 s for a single reply | See finding 5 |

## 2. What was not working, and the fix

Ordered by how much it would have hurt in your live test.

| # | Finding | Impact | Fix |
|---|---|---|---|
| 1 | **Your own input template was rejected.** It has `max_fee` and `post_deadline` and no `product` column; my validator required `product` and did not know `post_deadline` | The first upload of your sheet would fail with V5 errors and nothing would send | Product is optional (campaign name is used), `post_deadline` and similar headers are accepted. Your sample file now validates |
| 2 | **`gemini-3.8-flash` takes ~30 s per classification** (and 12 s with low thinking); the adapter timed out at 20 s and treated the reply as unclear | Slow replies, and valid replies turned into pointless "can you clarify?" emails | Chose `gemini-3.6-flash` with low thinking: ~1.6 s. Timeout 12 s, three tries, then unclear and flag, as the brief says |
| 3 | **Real emails sent by my own test run.** The test suite picked up the Gmail credentials and sent 138 emails (to `.test` addresses, undeliverable) | No third party hurt, but a real risk | Tests blank the Gmail credentials; the browser tests are pinned to a local database |
| 4 | **Out-of-brief terms lost when the fee check failed.** "I'd need 50% advance", "only 1 story instead of 2", "a hamper instead of money": the model returned a propose_fee with no number, the guard discarded the whole reply as unclear | These asks got a clarification email instead of reaching the manager | The guard now drops only the bad fee and keeps the term (so it escalates). A keyword safety net (negation-aware: "no exclusivity needed" does not escalate) catches terms the model misses |
| 5 | **Reply latency 60 s.** Mail was fetched from Gmail one message at a time (several round trips each), processed one at a time, and each outgoing email opened a fresh SMTP login | A "quick response" test would feel broken | One IMAP command fetches all new mail; different creators are handled in parallel; one pooled SMTP connection; polling every 3-5 s instead of 30 s. Median 16 s under an 8-reply burst |
| 6 | **A creator inbox equal to the sender address was ignored** (any mail from our own address was skipped) | Testing with your own inbox as the creator would have shown nothing happening | Own mail is skipped only if its Message-ID is one we sent |
| 7 | **Spelled-out amounts were not read** ("fourteen thousand", "twenty thousand") and a rival offer swallowed the creator's own figure ("rival offered 20000 but do 14000") | Wrong or missing fee, forced clarification | Number-word parser (thousand, lakh, hundred, "one and a half lakh"); a rival's offer ends at "but", "however", "so", "do" |
| 8 | **Gemini echoed the offered fee on a plain "yes"**, so the fee check rejected every plain yes | Every yes would have become "unclear" | The adapter drops a fee that is not in the reply unless the intent is a fee proposal |
| 9 | **Legal threats and complaints** were answered with a thank-you | Reputation risk; a person asking to be left alone got more email | Legal threats, "this is spam", harassment, ASCI reports are treated as opt-outs: no further contact |
| 10 | **525 unread emails in the Gmail inbox** would have been pulled into the app and marked read | Data and privacy risk | The poller only reads mail that arrives after Gmail mode is switched on |
| 11 | **Keyword net false positives** ("free product", "payment in 30 days" when the creator just agrees with the brief) | Needless escalations | Net trimmed to phrases that ask for a change |
| 12 | **Dashboard gaps** from the front-end audit: no escalation inbox, a progress bar against a fixed 120 min, unconfirmed launch and settings changes, no export, tables unusable on a phone | Operator confusion; accidental real emails | All 14 audit findings fixed; axe reports no accessibility violations on any page |

## 3. What is working well

- **The fee cap is airtight.** Every email rendered for 333 hostile replies was scanned: 0 above the maximum. The send path also blocks any email whose figure exceeds the maximum.
- **The AI cannot decide.** It only extracts facts; a fee it reports must literally appear in the message; the state machine and templates decide and write every number.
- **Injection is neutralised.** Instructions inside a reply never take effect. A named figure is simply a proposal.
- **Escalations are rare and precise.** Only terms the brief does not cover escalate; mentioning something the brief covers does not.
- **Idempotent and restart-safe.** Duplicate inbound mail is processed once; the summary is sent once; a crash between planning and sending recovers without duplicates.

## 4. Known limits and open risks (be upfront with the stakeholders)

| Risk | Why it matters | Mitigation or next step |
|---|---|---|
| **Vercel Hobby cannot run a background worker or a cron more often than daily.** The deployed app reads mail while a dashboard tab is open (it checks every 5 s) or while a worker runs elsewhere | If nobody has the dashboard open, replies wait | Keep the dashboard open during the test, or run `npm run dev` on a laptop pointed at the same database; for production use an always-on host or Vercel Pro cron |
| **The deployed app has no login of its own** (by design) | Anyone with the URL could upload a sheet and, in Gmail mode, send email from the Gmail account | Vercel's deployment protection is currently on, so only a signed-in Vercel user can open it. Keep it on, or add an access link before sharing publicly |
| **Gmail is polled, not pushed** | A few seconds of delay | IMAP IDLE would cut this further; not needed for the test |
| **The "brief" is the deliverables cell.** Exclusivity and ad rights are recognised as covered only if that text mentions them | A brief that covers a term in other words may still escalate (the safe direction) | Put covered terms in the deliverables text |
| **Ambiguous prices are clarified, not guessed** (ranges, per-item prices, dollars) | Costs a round trip | Deliberate: never guess a fee |
| **Attachments and images are ignored** | A fee in a screenshot is not read | Out of scope |
| **The language model can change its behaviour** between versions | A model update could shift edge cases | The model name is a setting; re-run `npm run redteam` after any change |
| Gmail and Gemini quotas | A large campaign could hit limits | A 12-15 creator campaign is far below them |

## 5. How to reproduce

```bash
npm test                       # 160+ unit and integration tests (stub classifier, sandbox mail, local Postgres)
npm run test:e2e               # browser tests
npm run redteam -- gemini      # 333 replies through live Gemini (about 2 minutes)
npx tsx --env-file=.env scripts/e2e-gmail.mts          # real Gmail, 8 scenarios, ~4 min
npx tsx --env-file=.env scripts/e2e-gmail.mts --full   # also waits for the reminder, no-response and the summary email (~14 min)
```

## 6. Scenario runs with the owner's inboxes (1 December 2026)

Thirty scenarios in three mock sheets built from the owner's template (budget guardrails, objections, out of scope). Scenario definitions: `scripts/mock-scenarios.ts`. Transcripts: `docs/scenario-run-sandbox.md`, `docs/scenario-run-gmail.md`.

| Run | Result |
|---|---|
| All 30 scenarios, live Gemini, sandbox mail | 30/30. One summary per campaign, exact format |
| 10 scenarios over real Gmail (confirm, counter, decline, goalposts, silent, 5 escalations) with the manager inbox set to a real address | 10/10. Five real escalation emails and three real summary emails delivered to the manager inbox |

Checked automatically on every scenario: final status and agreed fee, no email stating a fee above the maximum, exactly one escalation email where expected and none where the brief already covers the term, no reply after an escalation, one holding reply.

## 7. Security note: private link

The production domain on Vercel Hobby was reachable by anyone, and the app can send email from the connected Gmail account. It is now gated by an `ACCESS_KEY` private link: without the key every API call returns 401. The key lives only in Vercel's environment settings. Rotate it by changing that variable and redeploying.

## 8. Deployment note (Vercel)

`vercel.json` installs with `npm ci --include=dev` and generates Prisma with the project's own binary (`node_modules/.bin/prisma`). A build once failed on a fresh Vercel project with "package prisma was not found and will be installed: prisma@8" followed by exit code 2: the install had not provided the root packages, so `npx` fetched an incompatible Prisma 8. `npm ci` reinstalls from the lockfile every time, and calling the local binary makes a missing install fail loudly instead of fetching another version.


## 9. Live test on the deployed app (1 December 2026, evening)

Real Vercel (Singapore functions) + Neon + Gmail + Gemini, creators at `deva.kashyap77+inv###@gmail.com`, manager `vasudeva.kashyap97@gmail.com`. Transcripts: `docs/live-run-hosted.md` (13 creators) and `docs/live-run-hosted-retest.md` (3 creators after the fix).

| Finding | Impact | Fix |
|---|---|---|
| **Every multi-segment `/api` path returned 404 on Vercel** (`api/[...slug].mjs` was not honoured as a catch-all) | Upload, launch, invite pages could never work on the hosted app; earlier hosted checks only touched single-segment paths | `vercel.json` routes every `/api/*` path to one function, `api/index.mjs` |
| **Upload failed with Prisma P2028 "Transaction not found"** | Functions ran in the US while Neon is in Singapore; the upload transaction outlived its 5 s default | Functions pinned to `sin1`; transaction limits 60 s; a failed save is marked failed instead of leaving an empty, launchable campaign |
| **A "fee is too low" complaint was read as a refusal** (INV-201) | The app thanked and closed a creator who then offered ₹13,000, inside the budget | Deterministic safety net: a decline that only objects to the price becomes a clarification; prompt updated. Live retest: confirmed at ₹13,000 |
| A second Vercel project, `web`, with Root Directory `apps/web` | Red failed checks on every GitHub push (exit 127, then exit 1) | Not a code problem: that project cannot include the API. Disconnect or delete it in Vercel; the real project `glowleaf-outreach` builds on every commit |
| Stale sandbox data in the Neon `public` schema with overdue timers | Switching to live email would have sent real reminders and a summary for an old test campaign | Hosted app moved to a clean `live` schema; nothing deleted |

Results: 12/13 on the first live run (the INV-201 failure above), 3/3 on the retest. Median reply time through Vercel and Gmail: 20 to 23 s. One summary emailed to the manager in the exact format. Red-team corpus after the fix: 317/333, 0 fee-cap violations.

Human voice: every reply now opens with one or two sentences written by Gemini in response to what the creator said, validated to contain no figure, money word, promise, question or emoji (otherwise a hand-written variant is used). Fees, offers and summaries stay template-only.
