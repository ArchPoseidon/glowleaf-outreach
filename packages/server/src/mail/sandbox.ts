import type { MailTransport } from './transport.js';
/** Sandbox: mail never leaves the machine. The EmailMessage row is the mailbox. */
export const sandboxTransport: MailTransport = { name: 'sandbox', async send() { /* stored in-app only */ } };
