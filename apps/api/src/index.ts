import { timingSafeEqual } from 'node:crypto';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import cors from '@fastify/cors';
import {
  prisma, env, clock, emailMode, sandboxAllowed, testCampaignsEnabled, defaultCampaignMode, advanceTestClock, SandboxRefused, clockMode, timing, setSetting, gmailConfigured, geminiConfigured, classifierName, uploadRoster, getValidation, launchCampaign, LaunchError,
  listCampaigns, campaignDetail, fetchSheetXlsx, SheetLinkError, listEscalations, setEscalationHandled, launchCheck, exportCsv, exportXlsx, NotFound, campaignState, inviteDetail, mailbox, auditLog, RULES, sandboxReply, resetSandbox, tick,
} from '@glowleaf/server';
import { emailOut } from '@glowleaf/server';

export async function buildApp() {
  const app = Fastify({ logger: false, bodyLimit: 20 * 1024 * 1024 });
  await app.register(cors, { origin: true });
  await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024 } });
  // Accept POSTs that declare JSON but send no body (common for launch/reset/tick from test scripts).
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    try { done(null, body ? JSON.parse(body as string) : {}); } catch (e) { (e as any).statusCode = 400; done(e as Error, undefined); }
  });

  // Access tiers (no accounts). Set ACCESS_KEY and the owner opens the app once from a private link (/?key=...), which sets a cookie.
  //   Owner:   everything.
  //   Visitor: can look around and run a SANDBOX demo (upload, launch, simulated replies). Emails are masked, and anything that could send
  //            real email or change shared state is refused: settings, reset, clock jumps, exports, and every write while live Gmail mode is on.
  // Leave ACCESS_KEY empty for local development (everything open).
  const accessKey = env('ACCESS_KEY', '');
  const same = (a: unknown, b: string) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const isOwner = (req: any): boolean => {
    if (!accessKey) return true;
    const jar: Record<string, string> = {};
    for (const part of (req.headers.cookie ?? '').split(';')) { const i = part.indexOf('='); if (i > 0) jar[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
    return same(jar.glowleaf_key ?? req.headers['x-access-key'], accessKey);
  };
  const OWNER_ONLY = (m: string, p: string) =>
    (m === 'PUT' && p === '/api/settings') || p === '/api/sandbox/reset' || p === '/api/sandbox/clock/advance' || /^\/api\/escalations\/[^/]+\/handled$/.test(p) || /\/export$/.test(p) || p === '/api/cron/tick';
  app.addHook('onRequest', async (req, reply) => {
    if (!accessKey) return;
    const path = req.url.split('?')[0];
    if (path === '/api/health' || path === '/api/unlock' || !path.startsWith('/api/')) return;
    (req as any).owner = isOwner(req);
    if ((req as any).owner) return;
    if (OWNER_ONLY(req.method, path)) return reply.code(403).send({ error: 'Only the owner can do this. This is a public demo: you can look around and run the sandbox.' });
    if (req.method !== 'GET' && req.method !== 'HEAD' && path !== '/api/tick' && (await emailMode()) !== 'sandbox') {
      return reply.code(403).send({ error: 'This is a read-only public view. Only the owner can upload, launch or reply, because the app sends real email.' });
    }
  });
  // Visitors never see real addresses: u***@domain.
  app.addHook('onSend', async (req, _reply, payload) => {
    if (!accessKey || (req as any).owner !== false || typeof payload !== 'string') return payload;
    return payload.replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g, '$1***@$2');
  });
  app.get('/api/unlock', async (req, reply) => {
    if (!accessKey) return { ok: true, open: true, owner: true };
    if (!same((req.query as any).key, accessKey)) return reply.code(401).send({ error: 'That key is not right.' });
    reply.header('Set-Cookie', `glowleaf_key=${encodeURIComponent(accessKey)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
    return { ok: true, owner: true };
  });
  app.get('/api/whoami', async (req) => ({ owner: isOwner(req), publicDemo: !!accessKey && !isOwner(req) }));

  // The app checks Gmail and runs due timers whenever someone reads a campaign (a script polling state, or the dashboard), so a real
  // email conversation keeps moving on a host with no background worker. Throttled; a slow check finishes on the next read.
  let lastAuto = 0;
  app.addHook('onRequest', async (req) => {
    if (req.method !== 'GET') return;
    const path = req.url.split('?')[0];
    if (!/^\/api\/(campaigns|escalations|mailbox|invitations|audit)\b/.test(path)) return;
    if (Date.now() - lastAuto < Number(env('AUTO_TICK_MS', '5000'))) return;
    lastAuto = Date.now();
    try { await Promise.race([tick(), new Promise((r) => setTimeout(r, Number(env('AUTO_TICK_WAIT_MS', '9000'))))]); } catch { /* the next read retries */ }
  });

  const settings = async () => ({
    emailMode: await emailMode(), sandboxAvailable: sandboxAllowed(), defaultCampaignMode: await defaultCampaignMode(), testCampaignsEnabled: testCampaignsEnabled(), clockMode: await clockMode(), classifier: classifierName(), gmailConfigured: gmailConfigured(), geminiConfigured: geminiConfigured(),
    timing: await timing(), clockOffsetMin: await clock.offsetMin(), now: (await clock.now()).toISOString(),
  });
  // The test API (simulated replies, clock jumps, outbox, reset) only ever acts on TEST campaigns; live campaigns send real email and are never touched by it.
  const sandboxOnly = async (reply: any) => { if (!testCampaignsEnabled()) { reply.code(403).send({ error: 'Test campaigns are disabled on this deployment.' }); return false; } return true; };
  const parseMode = (v: unknown): 'live' | 'test' | undefined | null => (v === undefined || v === null || v === '' ? undefined : v === 'live' || v === 'test' ? v : null);
  const nf = (reply: any) => reply.code(404).send({ error: 'Not found' });

  // `commit` is the git commit this deployment was built from, so anyone can compare it with the repository (https://github.com/ArchPoseidon/glowleaf-outreach/commits/main).
  app.get('/api/health', async () => ({ ok: true, commit: (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7) || null, repo: 'https://github.com/ArchPoseidon/glowleaf-outreach' }));
  app.get('/api/settings', settings);
  app.put('/api/settings', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (b.emailMode === 'sandbox' && !sandboxAllowed()) return reply.code(400).send({ error: 'Sandbox mode has been removed: this app always sends real email through Gmail.' });
    if (b.emailMode === 'gmail' && !gmailConfigured()) return reply.code(400).send({ error: 'Gmail is not configured: set GMAIL_USER and GMAIL_APP_PASSWORD in .env.' });
    if (b.emailMode === 'gmail' && (await emailMode()) !== 'gmail') await setSetting('gmailSince', new Date().toISOString()); // inbox cut-off: only mail from now on
    if (b.emailMode === 'sandbox' || b.emailMode === 'gmail') await setSetting('emailMode', b.emailMode);
    if (b.clockMode === 'demo' || b.clockMode === 'real') await setSetting('clockMode', b.clockMode);
    return settings();
  });

  // Lets the open dashboard (or a cron / uptime pinger) drive the worker loop where no long-running worker process exists, e.g. on Vercel.
  // Safe to call often: timers are claimed atomically, mail is deduplicated, and calls inside the interval are skipped.
  let lastTick = 0;
  app.post('/api/tick', async () => {
    const gap = Number(env('TICK_GAP_MS', '3000'));
    if (Date.now() - lastTick < gap) return { ok: true, skipped: true };
    lastTick = Date.now();
    await tick();
    return { ok: true, skipped: false };
  });
  app.get('/api/cron/tick', async (req, reply) => {
    const secret = env('CRON_SECRET', '');
    if (secret && req.headers.authorization !== `Bearer ${secret}`) return reply.code(401).send({ error: 'Not allowed' });
    await tick();
    return { ok: true };
  });

  app.get('/api/campaigns', listCampaigns);
  // Mode is chosen when a campaign is uploaded: ?mode=live (real email through Gmail) or ?mode=test (nothing is sent; replies are simulated with the test API).
  // Without the parameter the deployment's default applies (test unless DEFAULT_CAMPAIGN_MODE=live), so a script that omits it can never send real email by accident.
  const modeFor = async (reply: any, raw: unknown) => {
    const m = parseMode(raw);
    if (m === null) { reply.code(400).send({ error: 'mode must be "live" or "test".' }); return null; }
    const mode = m ?? (await defaultCampaignMode());
    if (mode === 'live' && !gmailConfigured()) { reply.code(400).send({ error: 'Live email is not connected on this deployment, so use mode=test (no email is sent, replies are simulated).' }); return null; }
    if (mode === 'test' && !testCampaignsEnabled()) { reply.code(400).send({ error: 'Test campaigns are disabled on this deployment.' }); return null; }
    return mode;
  };
  app.post('/api/campaigns/upload', async (req, reply) => {
    if (!(req as any).isMultipart?.()) return reply.code(400).send({ error: 'Send the roster as multipart/form-data with the .xlsx in the field "file" (curl -F file=@roster.xlsx).' });
    const mode = await modeFor(reply, (req.query as any).mode);
    if (!mode) return;
    let file: any;
    try { file = await (req as any).file(); } catch { return reply.code(400).send({ error: 'The upload could not be read. Send multipart/form-data with the .xlsx in the field "file".' }); }
    if (!file) return reply.code(400).send({ error: 'Attach the roster as multipart field "file".' });
    const buf = await file.toBuffer();
    if (!buf.length) return reply.code(400).send({ error: 'The uploaded file is empty.' });
    return uploadRoster(buf, file.filename || 'roster.xlsx', 'manager', mode);
  });
  // Import from a Google Sheets link shared as "Anyone with the link can view". Same checks as a file upload.
  app.post('/api/campaigns/import-url', async (req, reply) => {
    const url = ((req.body ?? {}) as any).url;
    if (typeof url !== 'string' || !url.trim()) return reply.code(400).send({ error: 'Paste a Google Sheets link in "url".' });
    const mode = await modeFor(reply, ((req.body ?? {}) as any).mode ?? (req.query as any).mode);
    if (!mode) return;
    try {
      const { buf, sheetId } = await fetchSheetXlsx(url);
      return await uploadRoster(buf, `Google Sheet ${sheetId.slice(0, 10)}…`, 'manager', mode);
    } catch (e) {
      if (e instanceof SheetLinkError) return reply.code(400).send({ error: e.message, fix: e.fix });
      throw e;
    }
  });
  app.get('/api/campaigns/:id/validation', async (req, reply) => { try { return await getValidation((req.params as any).id); } catch { return nf(reply); } });
  app.post('/api/campaigns/:id/launch', async (req, reply) => {
    const camp = await prisma.campaign.findUnique({ where: { id: (req.params as any).id }, select: { mode: true } });
    if (!camp) return nf(reply);
    if (camp?.mode === 'live' && !gmailConfigured()) return reply.code(409).send({ error: 'Connect Gmail before launching a live campaign: set GMAIL_USER and GMAIL_APP_PASSWORD.' });
    // Launch sends the invitations itself; mail checks and timers run on the next read or tick, so this returns quickly.
    try { await launchCampaign((req.params as any).id); return { ok: true }; }
    catch (e) { if (e instanceof LaunchError) return reply.code(409).send({ error: e.message }); return reply.code(404).send({ error: 'Not found' }); }
  });
  app.get('/api/campaigns/:id', async (req, reply) => (await campaignDetail((req.params as any).id)) ?? nf(reply));
  app.get('/api/campaigns/:id/state', async (req, reply) => (await campaignState((req.params as any).id)) ?? nf(reply));
  app.get('/api/campaigns/:id/summary', async (req, reply) => {
    const c = await prisma.campaign.findUnique({ where: { id: (req.params as any).id } });
    if (!c) return nf(reply);
    return { ready: !!c.summarySentAt, text: c.summaryText, sentAt: c.summarySentAt };
  });
  app.get('/api/campaigns/:id/launch-check', async (req, reply) => {
    try { return await launchCheck((req.params as any).id); } catch (e) { if (e instanceof NotFound) return nf(reply); throw e; }
  });
  app.get('/api/campaigns/:id/export', async (req, reply) => {
    const format = ((req.query as any).format ?? 'csv').toString();
    try {
      if (format === 'xlsx') {
        const f = await exportXlsx((req.params as any).id);
        return reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('Content-Disposition', `attachment; filename="${f.fileName}"`).send(f.body);
      }
      if (format !== 'csv') return reply.code(400).send({ error: 'format must be csv or xlsx' });
      const f = await exportCsv((req.params as any).id);
      return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${f.fileName}"`).send(f.body);
    } catch (e) { if (e instanceof NotFound) return nf(reply); throw e; }
  });

  // Escalation inbox. Marking handled records the manager's outcome only: no status, fee or email change.
  app.get('/api/escalations', async (req) => {
    const f = ((req.query as any).status ?? 'open').toString();
    return listEscalations(f === 'handled' || f === 'all' ? f : 'open');
  });
  app.post('/api/escalations/:inviteId/handled', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    try { return await setEscalationHandled((req.params as any).inviteId, b.handled !== false, typeof b.note === 'string' ? b.note : undefined); }
    catch (e) { if (e instanceof NotFound) return nf(reply); throw e; }
  });
  app.get('/api/invitations/:id', async (req, reply) => { try { return (await inviteDetail((req.params as any).id)) ?? nf(reply); } catch { return nf(reply); } });
  app.get('/api/mailbox', async (req) => { const q = req.query as any; return mailbox(q.folder ?? 'all', q.campaignId || undefined); });
  app.get('/api/audit', async (req) => auditLog(Number((req.query as any).limit) || 200));
  app.get('/api/rules', async () => ({ rules: RULES, dnc: (await prisma.doNotContact.findMany({ orderBy: { at: 'desc' } })).map((d) => ({ email: d.email, reason: d.reason, at: d.at })) }));

  // Live updates: poll the audit table so changes made by the worker process are seen too.
  app.get('/api/events', (req, reply) => {
    if (process.env.VERCEL) { reply.code(204).send(); return; } // no long-lived streams on serverless; the dashboard polls instead
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    let lastId = -1;
    const send = async () => {
      try { const a = await prisma.auditEvent.aggregate({ _max: { id: true } }); const id = a._max.id ?? 0; if (id !== lastId) { if (lastId !== -1) reply.raw.write(`event: change\ndata: ${JSON.stringify({ id })}\n\n`); lastId = id; } else reply.raw.write(': ping\n\n'); } catch { /* ignore */ }
    };
    reply.raw.write('retry: 3000\n\n');
    void send();
    const t = setInterval(send, 1000);
    req.raw.on('close', () => clearInterval(t));
  });

  // ---- Test API from the brief. Acts on TEST campaigns only; refuses live ones. ----
  {
    app.post('/api/sandbox/reply', async (req, reply) => {
      if (!(await sandboxOnly(reply))) return;
      const b = (req.body ?? {}) as any;
      if (!b.inviteId || typeof b.body !== 'string') return reply.code(400).send({ error: 'inviteId and body are required' });
      let inv: Awaited<ReturnType<typeof sandboxReply>>;
      try { inv = await sandboxReply({ inviteId: b.inviteId, campaignId: b.campaignId, body: b.body, fromEmail: b.fromEmail, subject: b.subject, autoReply: !!b.autoReply }); }
      catch (e) { if (e instanceof SandboxRefused) return reply.code(409).send({ error: e.message }); throw e; }
      if (!inv) return reply.code(404).send({ error: 'Invitation not found' });
      const cur = await prisma.invitation.findUniqueOrThrow({ where: { id: inv.id } });
      const emails = await prisma.emailMessage.findMany({ where: { invitationId: inv.id }, orderBy: { createdAt: 'asc' } });
      return { ok: true, status: cur.status, emails: emails.map(emailOut) };
    });
    app.post('/api/sandbox/clock/advance', async (req, reply) => {
      if (!(await sandboxOnly(reply))) return;
      const rawMinutes = ((req.body ?? {}) as any).minutes;
      const minutes = rawMinutes === null || rawMinutes === undefined || rawMinutes === '' || typeof rawMinutes === 'boolean' ? NaN : Number(rawMinutes);
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 100_000) return reply.code(400).send({ error: 'minutes must be a number between 0 and 100000' });
      const offset = await advanceTestClock(minutes); // test campaigns only; live campaigns keep real time
      await tick();
      return { now: (await clock.now()).toISOString(), clockOffsetMin: offset, appliesTo: 'test campaigns' };
    });
    app.post('/api/sandbox/tick', async (_req, reply) => { if (!(await sandboxOnly(reply))) return; await tick(); return { ok: true }; });
    app.get('/api/sandbox/outbox', async (req, reply) => {
      if (!(await sandboxOnly(reply))) return;
      const cid = (req.query as any).campaignId as string | undefined;
      const ms = await prisma.emailMessage.findMany({ where: { direction: 'OUT', mode: 'sandbox', ...(cid ? { campaignId: cid } : {}) }, orderBy: { createdAt: 'asc' } });
      return ms.map(emailOut);
    });
    app.post('/api/sandbox/reset', async (_req, reply) => { if (!(await sandboxOnly(reply))) return; await resetSandbox(); return { ok: true }; });
  }
  return app;
}

if (process.argv[1] && /apps\/api\/src\/index\.ts$/.test(process.argv[1])) {
  const app = await buildApp();
  const port = Number(env('API_PORT', '4000'));
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`[api] listening on http://localhost:${port}`);
}
