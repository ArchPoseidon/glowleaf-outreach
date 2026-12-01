import ExcelJS from 'exceljs';
import { validateRoster, renderCreatorEmail, ROSTER_ERROR_SUBJECT, type RawWorkbook, type Problem, type RosterResult } from '@glowleaf/core';
import { prisma } from '../db.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { timing, defaultCampaignMode, type CampaignMode } from '../settings.js';
import { planEmail, dispatchAll } from './outbox.js';
import { applyEvent, fmtDate } from './invitations.js';

function cellValue(v: any): unknown {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return v.text;
    if ('richText' in v) return v.richText.map((r: any) => r.text).join('');
    if ('hyperlink' in v) return v.hyperlink;
    return String(v);
  }
  return v;
}

export async function parseWorkbook(buf: Buffer): Promise<RawWorkbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  return {
    sheets: wb.worksheets.map((ws) => {
      const headerRow = ws.getRow(1);
      const headers: string[] = [];
      headerRow.eachCell({ includeEmpty: false }, (c, n) => { headers[n - 1] = String(cellValue(c.value)).trim(); });
      const rows: Record<string, unknown>[] = [];
      for (let r = 2; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        const obj: Record<string, unknown> = {};
        let any = false;
        headers.forEach((h, i) => { if (!h) return; const v = cellValue(row.getCell(i + 1).value); obj[h] = v; if (String(v).trim() !== '') any = true; });
        rows.push(any ? obj : { __empty: true, ...obj });
      }
      return { name: ws.name, headers: headers.filter(Boolean), rows: rows.filter((r) => !('__empty' in r)) };
    }),
  };
}

export interface ValidationView {
  campaignId: string; valid: boolean; problems: Problem[]; managersEmailed: string[];
  preview?: { invitations: any[]; sampleEmail: { subject: string; body: string; to: string } };
}

export async function uploadRoster(buf: Buffer, fileName: string, actor = 'manager', requestedMode?: CampaignMode): Promise<ValidationView> {
  const mode: CampaignMode = requestedMode ?? (await defaultCampaignMode());
  let wb: RawWorkbook;
  let result: RosterResult;
  const now = await clock.now();
  const dnc = new Set((await prisma.doNotContact.findMany({ select: { email: true } })).map((d) => d.email.toLowerCase()));
  try {
    wb = await parseWorkbook(buf);
    result = validateRoster(wb, { today: now, dnc });
  } catch {
    result = { ok: false, problems: [{ check: 'V1', message: 'The file could not be read as an Excel workbook.', fix: 'Upload an .xlsx file with a Creators sheet and an Invitations sheet.' }], creators: [], invitations: [], managerEmails: [], mapping: { sheet: {}, columns: {} } };
  }
  const names = [...new Set(result.invitations.map((i) => i.campaign).filter(Boolean))];
  const campaign = await prisma.campaign.create({
    data: { name: names.join(' / ') || fileName, fileName, mode, status: result.ok ? 'READY' : 'VALIDATION_FAILED', problems: result.problems as any, mapping: result.mapping as any, uploadedAt: now },
  });
  await audit(actor, 'roster_uploaded', { fileName, ok: result.ok, problems: result.problems.length, mapping: result.mapping }, { campaignId: campaign.id });
  if (!result.ok) {
    const managers: string[] = [];
    const planned: (string | null)[] = [];
    const body = `Your roster file "${fileName}" has ${result.problems.length} problem${result.problems.length === 1 ? '' : 's'}. Nothing has been sent to creators.\n\n` +
      result.problems.map((p, i) => `${i + 1}. [${p.check}] ${[p.sheet, p.row ? `row ${p.row}` : ''].filter(Boolean).join(' · ')}: ${p.message} Fix: ${p.fix}`).join('\n') + '\n\nPlease fix these and upload the file again.\n\nGlowleaf Partnerships';
    for (const to of result.managerEmails) {
      managers.push(to);
      planned.push(await planEmail(prisma, { kind: 'roster_error', campaignId: campaign.id, to, subject: ROSTER_ERROR_SUBJECT, body, key: `roster-error:${campaign.id}:${to}` }));
    }
    await dispatchAll(planned);
    return { campaignId: campaign.id, valid: false, problems: result.problems, managersEmailed: managers };
  }
  try {
    await prisma.$transaction(async (tx) => {
      const byCid = new Map<string, string>();
      for (const c of result.creators) {
        const cr = await tx.creator.upsert({
          where: { email: c.email.toLowerCase() },
          create: { externalId: c.creatorId, name: c.name, email: c.email.toLowerCase(), niche: c.niche, standardFee: Math.round(c.standardFee), maxFee: Math.round(c.maxFee) },
          update: { externalId: c.creatorId, name: c.name, niche: c.niche, standardFee: Math.round(c.standardFee), maxFee: Math.round(c.maxFee) },
        });
        byCid.set(c.creatorId.toLowerCase(), cr.id);
      }
      const credit = new Map(result.creators.map((c) => [c.creatorId.toLowerCase(), c]));
      for (const i of result.invitations) {
        const c = credit.get(i.creatorId.toLowerCase())!;
        await tx.invitation.create({
          data: { code: i.inviteId, campaignId: campaign.id, creatorId: byCid.get(i.creatorId.toLowerCase())!, product: i.product, deliverables: i.deliverables, postingDeadline: new Date(i.postingDeadline), managerEmail: i.managerEmail, standardFee: Math.round(c.standardFee), maxFee: Math.round(c.maxFee), currentOffer: Math.round(c.standardFee) },
        });
      }
    });
  } catch (e) {
    // A failed save must never leave a launchable campaign behind.
    const problems = [{ check: 'SAVE', message: 'The roster passed every check but could not be saved.', fix: 'Upload the file again. If it keeps failing, check the database connection.' }];
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: 'VALIDATION_FAILED', problems: problems as any } });
    await audit(actor, 'roster_save_failed', { error: (e as Error).message.slice(0, 300) }, { campaignId: campaign.id });
    return { campaignId: campaign.id, valid: false, problems, managersEmailed: [] };
  }
  return getValidation(campaign.id);
}

export async function getValidation(campaignId: string): Promise<ValidationView> {
  const c = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const problems = (c.problems as unknown as Problem[]) ?? [];
  const emailed = await prisma.emailMessage.findMany({ where: { campaignId, kind: 'roster_error' }, select: { toEmail: true } });
  const view: ValidationView = { campaignId, valid: c.status !== 'VALIDATION_FAILED', problems, managersEmailed: emailed.map((e) => e.toEmail) };
  if (view.valid) {
    const invs = await prisma.invitation.findMany({ where: { campaignId }, include: { creator: true } });
    invs.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    view.preview = {
      invitations: invs.map((i) => ({ code: i.code, creatorName: i.creator.name, creatorEmail: i.creator.email, product: i.product, standardFee: i.standardFee, maxFee: i.maxFee, deliverables: i.deliverables, postingDeadline: i.postingDeadline.toISOString(), managerEmail: i.managerEmail })),
      sampleEmail: { to: invs[0]?.creator.email ?? '', ...(invs[0] ? renderCreatorEmail('invite', { code: invs[0].code, creatorName: invs[0].creator.name, product: invs[0].product, deliverables: invs[0].deliverables, deadline: fmtDate(invs[0].postingDeadline), campaign: c.name, fee: invs[0].standardFee }) : { subject: '', body: '' }) },
    };
  }
  return view;
}

export class LaunchError extends Error {}

export async function launchCampaign(campaignId: string, actor = 'manager') {
  const now = await clock.now();
  const tm = await timing();
  const claim = await prisma.campaign.updateMany({ where: { id: campaignId, status: 'READY' }, data: { status: 'LIVE', launchedAt: now, hardDeadlineAt: new Date(now.getTime() + tm.hardDeadlineMin * 60_000) } });
  if (claim.count === 0) throw new LaunchError('Campaign is not ready to launch (it failed validation, or was already launched).');
  const camp = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, include: { invitations: true } });
  await prisma.timer.create({ data: { kind: 'DEADLINE', campaignId, dueAt: camp.hardDeadlineAt! } });
  await audit(actor, 'campaign_launched', { invitations: camp.invitations.length, hardDeadlineAt: camp.hardDeadlineAt }, { campaignId });
  const ordered = [...camp.invitations].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  for (const inv of ordered) await applyEvent(inv.id, { type: 'LAUNCH' }, { actor: 'system' });
}
