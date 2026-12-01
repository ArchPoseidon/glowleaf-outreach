import { prisma } from '@glowleaf/server';
import { setSetting } from '@glowleaf/server';
// Minimal seed: default settings only. Rosters are uploaded through the app (see fixtures/).
await setSetting('emailMode', process.env.EMAIL_MODE || 'sandbox');
await setSetting('clockMode', process.env.CLOCK_MODE || 'demo');
console.log('Seeded default settings.');
await prisma.$disconnect();
