import { prisma } from '../packages/server/src/db.js';
console.log('neon settings rows:', await prisma.setting.count(), '| campaigns:', await prisma.campaign.count());
await prisma.$disconnect();
