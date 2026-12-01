import { summaryLines, SUMMARY_SUBJECT, isClosed } from '@glowleaf/core';
import { prisma } from '../db.js';
import { clock } from '../clock.js';
import { audit } from '../audit.js';
import { planEmail, dispatchAll } from './outbox.js';

/** R18: when every invitation is closed, send one summary per manager, once only (DB flag claimed atomically). */
export async function maybeSendSummary(campaignId: string): Promise<boolean> {
  const camp = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { invitations: true } });
  if (!camp || camp.status !== 'LIVE' || camp.summarySentAt || camp.invitations.length === 0) return false;
  if (!camp.invitations.every((i) => isClosed(i.status))) return false;
  const now = await clock.now();
  const rows = camp.invitations.map((i) => ({ code: i.code, status: i.status, fee: i.agreedFee, manager: i.managerEmail }));
  const fullText = summaryLines(rows);
  const planned: (string | null)[] = [];
  const won = await prisma.$transaction(async (tx) => {
    const claim = await tx.campaign.updateMany({ where: { id: campaignId, summarySentAt: null, status: 'LIVE' }, data: { summarySentAt: now, status: 'COMPLETE', summaryText: fullText } });
    if (claim.count === 0) return false;
    const managers = [...new Set(rows.map((r) => r.manager))];
    for (const mgr of managers) {
      planned.push(await planEmail(tx, { kind: 'summary', campaignId, to: mgr, subject: SUMMARY_SUBJECT, body: summaryLines(rows.filter((r) => r.manager === mgr)), key: `summary:${campaignId}:${mgr}` }));
    }
    await audit('system', 'summary_sent', { managers, text: fullText }, { campaignId }, tx);
    return true;
  });
  if (won) await dispatchAll(planned);
  return won;
}
