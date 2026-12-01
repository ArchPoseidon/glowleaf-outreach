import './env.js';
import { PrismaClient } from '@prisma/client';
// Generous transaction limits: on a hosted deployment the database may be a network hop away, and a roster upload writes many rows.
export const prisma = new PrismaClient({ transactionOptions: { maxWait: 15_000, timeout: 60_000 } });
export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
export type Db = typeof prisma | Tx;
