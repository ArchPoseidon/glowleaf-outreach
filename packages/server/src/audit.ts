import { prisma, type Db } from './db.js';
import { clock } from './clock.js';

export async function audit(actor: string, type: string, data: Record<string, unknown> = {}, ref: { campaignId?: string | null; invitationId?: string | null } = {}, db: Db = prisma) {
  await db.auditEvent.create({ data: { at: await clock.now(), actor, type, campaignId: ref.campaignId ?? null, invitationId: ref.invitationId ?? null, data: data as any } });
}
