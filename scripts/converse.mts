// Sends one real email reply as a creator into an existing thread, then only READS the campaign state until the app replies.
//   tsx --env-file=.env scripts/converse.mts <baseUrl> <campaignId> <INV-code> <creator-alias> "<text>"
import nodemailer from 'nodemailer';
const [BASE, CID, CODE, ALIAS, TEXT] = process.argv.slice(2);
const USER = process.env.GMAIL_USER!, PASS = process.env.GMAIL_APP_PASSWORD!;
const get = async () => (await (await fetch(`${BASE}/api/campaigns/${CID}/state`)).json()).invitations.find((i: any) => i.code === CODE);
const inv = await get();
const outs = inv.emails.filter((e: any) => e.direction === 'OUT' && e.status === 'SENT');
const last = outs[outs.length - 1];
const t0 = Date.now();
await nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: USER, pass: PASS } })
  .sendMail({ from: USER, to: USER, bcc: ALIAS, subject: `Re: ${last.subject.replace(/^(\[INV-\d+\]) Re: /, '$1 ')}`, text: TEXT, inReplyTo: last.messageId, references: outs.map((o: any) => o.messageId) });
console.log(`${CODE} creator emailed: "${TEXT}"`);
for (let k = 0; k < 60; k++) {
  await new Promise((r) => setTimeout(r, 4000));
  const now = await get();
  const o = now.emails.filter((e: any) => e.direction === 'OUT' && e.status === 'SENT');
  if (o.length > outs.length || (now.status !== inv.status && ['ESCALATED', 'DECLINED'].includes(now.status) && o.length >= outs.length)) {
    const r = o[o.length - 1];
    console.log(`  -> after ${Math.round((Date.now() - t0) / 1000)}s: status ${now.status}${now.agreedFee ? ' @' + now.agreedFee : ''}; app replied (${r.kind}):\n     ${r.body.split('\n').filter((l: string) => l.trim()).slice(1, 3).join(' / ').slice(0, 260)}`);
    process.exit(0);
  }
}
console.log('  -> no reply within 4 minutes'); process.exit(1);
