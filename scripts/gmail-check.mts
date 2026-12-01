// Read-only connectivity check: SMTP login and IMAP login. Sends nothing, prints no secrets.
import 'dotenv/config';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
const user = process.env.GMAIL_USER ?? '', pass = process.env.GMAIL_APP_PASSWORD ?? '';
if (!user || !pass) { console.log('FAIL: GMAIL_USER or GMAIL_APP_PASSWORD is empty in .env'); process.exit(1); }
const why = (e: any) => /535|Invalid login|AUTHENTICATIONFAILED|Application-specific/i.test(String(e?.message ?? e) + String(e?.response ?? ''))
  ? 'Google rejected the login. Check the address, use a 16-letter App Password (not the normal password), and that 2-Step Verification is on.'
  : String(e?.message ?? e);
let ok = true;
try { await nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } }).verify(); console.log(`SMTP ok (${user})`); }
catch (e) { ok = false; console.log('SMTP FAIL:', why(e)); }
try {
  const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false });
  await c.connect(); const st = await c.status('INBOX', { messages: true, unseen: true }); await c.logout();
  console.log(st ? `IMAP ok (INBOX: ${st.messages} messages, ${st.unseen} unseen)` : 'IMAP ok');
} catch (e) { ok = false; console.log('IMAP FAIL:', why(e), /IMAP|disabled|not enabled/i.test(String(e)) ? '(enable IMAP in Gmail Settings > Forwarding and POP/IMAP)' : ''); }
process.exit(ok ? 0 : 1);
