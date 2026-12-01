// Manager-facing features: escalation inbox, launch pre-check, results export.
// None of these change an invitation's status or fee, and none send email. The rules engine stays the only decider.
import ExcelJS from 'exceljs';
import { isClosed } from '@glowleaf/core';
import { prisma } from '../db.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { emailMode } from '../settings.js';
import { env } from '../env.js';

const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, undefined, { numeric: true });

// ---------------- Escalation inbox ----------------
export type EscalationFilter = 'open' | 'handled' | 'all';

export async function listEscalations(filter: EscalationFilter = 'open') {
  const where = filter === 'open' ? { handledAt: null } : filter === 'handled' ? { handledAt: { not: null } } : {};
  const esc = await prisma.escalation.findMany({ where, orderBy: { at: 'desc' } });
  const invs = await prisma.invitation.findMany({ where: { id: { in: esc.map((e) => e.invitationId) } }, include: { creator: true, campaign: true } });
  const byId = new Map(invs.map((i) => [i.id, i]));
  const subjects = await prisma.emailMessage.findMany({ where: { invitationId: { in: esc.map((e) => e.invitationId) }, direction: 'OUT', kind: 'invite' }, select: { invitationId: true, subject: true } });
  const subj = new Map(subjects.map((s) => [s.invitationId, s.subject]));
  const items = esc.flatMap((e) => {
    const i = byId.get(e.invitationId);
    if (!i) return [];
    return [{
      inviteId: i.id, code: i.code, campaignId: i.campaignId, campaignName: i.campaign.name, campaignStatus: i.campaign.status,
      creatorName: i.creator.name, creatorEmail: i.creator.email, inviteStatus: i.status, offerOnTable: i.currentOffer, maxFee: i.maxFee,
      term: e.term, notes: e.notes, managerEmail: e.managerEmail, at: e.at, handledAt: e.handledAt, handledNote: e.handledNote,
      threadSubject: subj.get(i.id) ?? `[${i.code}] Glowleaf collaboration`,
    }];
  });
  const open = filter === 'open' ? items.length : await prisma.escalation.count({ where: { handledAt: null } });
  return { open, items };
}

export class NotFound extends Error {}

/** Record that the manager dealt with an escalation. Status, fee and outbox are untouched. */
export async function setEscalationHandled(inviteId: string, handled: boolean, note: string | undefined, actor = 'manager') {
  const e = await prisma.escalation.findUnique({ where: { invitationId: inviteId } });
  if (!e) throw new NotFound('No escalation for this invitation');
  const inv = await prisma.invitation.findUniqueOrThrow({ where: { id: inviteId } });
  const now = await clock.now();
  const cleanNote = (note ?? '').toString().trim().slice(0, 1000) || null;
  await prisma.escalation.update({ where: { invitationId: inviteId }, data: handled ? { handledAt: now, handledNote: cleanNote } : { handledAt: null, handledNote: null } });
  await audit(actor, handled ? 'escalation_handled' : 'escalation_reopened', { code: inv.code, note: cleanNote }, { campaignId: inv.campaignId, invitationId: inviteId });
  return { ok: true };
}

// ---------------- Launch pre-check ----------------
export async function launchCheck(campaignId: string) {
  const c = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { invitations: { include: { creator: true } } } });
  if (!c) throw new NotFound('Campaign not found');
  const creatorIds = c.invitations.map((i) => i.creatorId);
  const elsewhere = await prisma.invitation.findMany({
    where: { creatorId: { in: creatorIds }, campaignId: { not: campaignId }, campaign: { status: 'LIVE' } },
    include: { campaign: true },
  });
  const overlaps = c.invitations.sort(byCode).flatMap((i) =>
    elsewhere.filter((o) => o.creatorId === i.creatorId && !isClosed(o.status)).map((o) => ({
      code: i.code, creatorName: i.creator.name, creatorEmail: i.creator.email, otherCampaign: o.campaign.name, otherCode: o.code, otherStatus: o.status,
    })));
  const dnc = new Set((await prisma.doNotContact.findMany({ where: { email: { in: c.invitations.map((i) => i.creator.email.toLowerCase()) } } })).map((d) => d.email.toLowerCase()));
  const blocked = c.invitations.filter((i) => dnc.has(i.creator.email.toLowerCase())).map((i) => ({ code: i.code, creatorName: i.creator.name, creatorEmail: i.creator.email }));
  const mode = c.mode === 'test' ? 'sandbox' : 'gmail';
  return {
    campaignId, status: c.status, invitations: c.invitations.length, emailMode: mode, campaignMode: c.mode,
    sender: mode === 'gmail' ? env('GMAIL_USER', '') : 'test run (no real email is sent)',
    overlaps, blocked,
  };
}

// ---------------- Results export ----------------
const HEADERS = ['Invite', 'Creator', 'Creator email', 'Niche', 'Product', 'Deliverables', 'Posting deadline', 'Standard fee (INR)', 'Max fee (INR)',
  'Status', 'Agreed fee (INR)', 'Last offer (INR)', 'Counter used', 'Reminder sent', 'Escalation', 'Escalation handled', 'Manager', 'Last event'] as const;

export async function exportRows(campaignId: string) {
  const c = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { invitations: { include: { creator: true } } } });
  if (!c) throw new NotFound('Campaign not found');
  const esc = new Map((await prisma.escalation.findMany({ where: { invitationId: { in: c.invitations.map((i) => i.id) } } })).map((e) => [e.invitationId, e]));
  const rows = [...c.invitations].sort(byCode).map((i) => {
    const e = esc.get(i.id);
    return [i.code, i.creator.name, i.creator.email, i.creator.niche, i.product, i.deliverables, i.postingDeadline.toISOString().slice(0, 10), i.standardFee, i.maxFee,
      i.status, i.agreedFee ?? '', i.currentOffer, i.counterUsed ? 'yes' : 'no', i.reminderUsed ? 'yes' : 'no',
      e ? `${e.term}: ${e.notes}` : '', e ? (e.handledAt ? `yes${e.handledNote ? `: ${e.handledNote}` : ''}` : 'no') : '', i.managerEmail, i.lastEvent] as (string | number)[];
  });
  const safe = c.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'campaign';
  return { name: c.name, fileBase: `glowleaf-${safe}-results`, rows };
}

const csvCell = (v: string | number) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection from creator-supplied text
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function exportCsv(campaignId: string) {
  const { fileBase, rows } = await exportRows(campaignId);
  const body = '﻿' + [HEADERS as readonly string[], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return { fileName: `${fileBase}.csv`, body };
}

export async function exportXlsx(campaignId: string) {
  const { name, fileBase, rows } = await exportRows(campaignId);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Results');
  ws.addRow([...HEADERS]).font = { bold: true };
  for (const r of rows) ws.addRow(r.map((v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v)));
  ws.columns.forEach((col, i) => { col.width = Math.min(48, Math.max(10, HEADERS[i].length + 2)); });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  wb.creator = 'Glowleaf Outreach';
  wb.title = name;
  return { fileName: `${fileBase}.xlsx`, body: Buffer.from(await wb.xlsx.writeBuffer()) };
}
