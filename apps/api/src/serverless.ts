// Vercel entry: one Fastify app per warm function instance, handed each incoming request.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from './index.js';

let ready: ReturnType<typeof buildApp> | null = null;
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await (ready ??= buildApp().then(async (a) => { await a.ready(); return a; }));
  app.server.emit('request', req, res);
}
