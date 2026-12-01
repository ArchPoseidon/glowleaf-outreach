export interface OutgoingMail { messageId: string; from: string; to: string; subject: string; body: string; inReplyTo?: string | null; references?: string[] }
export interface MailTransport { name: 'sandbox' | 'gmail'; send(m: OutgoingMail): Promise<void> }
