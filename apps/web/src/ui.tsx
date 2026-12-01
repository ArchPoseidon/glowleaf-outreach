import { ReactNode, useEffect, useRef } from 'react';

const PILL: Record<string, string> = {
  CONFIRMED: 'bg-[#DCEFE3] text-[#14532D]',
  NEGOTIATING: 'bg-[#DCE7F7] text-[#1E3A8A]', AWAITING_CONFIRM: 'bg-[#DCE7F7] text-[#1E3A8A]', COUNTERED: 'bg-[#DCE7F7] text-[#1E3A8A]', CLARIFYING: 'bg-[#DCE7F7] text-[#1E3A8A]',
  AWAITING: 'bg-[#EEF0EE] text-[#3F4A44]', INVITED: 'bg-[#EEF0EE] text-[#3F4A44]', REMINDED: 'bg-[#EEF0EE] text-[#3F4A44]', PENDING: 'bg-[#EEF0EE] text-[#3F4A44]',
  ESCALATED: 'bg-[#FCE7CF] text-[#8A4106]',
  DECLINED: 'bg-[#E5E7E6] text-[#2B2F2D]', NO_RESPONSE: 'bg-[#E5E7E6] text-[#2B2F2D]',
};
/** Plain-language labels for status codes. The code itself stays in data-status and the tooltip (and in the summary email). */
export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Not launched', INVITED: 'Invited', REMINDED: 'Reminder sent', AWAITING_CONFIRM: 'Waiting for confirmation', COUNTERED: 'Counter-offer sent',
  CLARIFYING: 'Asked to clarify', CONFIRMED: 'Confirmed', ESCALATED: 'Escalated', DECLINED: 'Declined', NO_RESPONSE: 'No response', NEGOTIATING: 'Negotiating',
  VALIDATION_FAILED: 'Failed checks', READY: 'Ready to launch', LIVE: 'Live', COMPLETE: 'Complete',
};
const CAMPAIGN_PILL: Record<string, string> = { VALIDATION_FAILED: 'bg-[#FDECEC] text-[#8A1C1C]', READY: 'bg-[#DCE7F7] text-[#1E3A8A]', LIVE: 'bg-[#DCEFE3] text-[#14532D]', COMPLETE: 'bg-[#E5E7E6] text-[#2B2F2D]' };
export function Pill({ status, testId }: { status: string; testId?: string }) {
  return <span data-testid={testId} data-status={status} title={status} className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${PILL[status] || CAMPAIGN_PILL[status] || PILL.AWAITING}`}>{STATUS_LABEL[status] ?? status}</span>;
}
export const Loading = ({ what = 'Loading…' }: { what?: string }) => <div data-testid="loading" className="text-muted p-6">{what}</div>;
export const ErrorBox = ({ msg, retry }: { msg: string; retry?: () => void }) => (
  <div data-testid="error-box" className="err flex items-center justify-between gap-3">
    <span>Something went wrong: {msg}</span>{retry && <button data-testid="retry-button" className="btn" onClick={retry}>Retry</button>}
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) => <div data-testid="empty-state" className="card p-8 text-center text-muted">{children}</div>;
export const bucket = (s: string) =>
  s === 'INVITED' || s === 'REMINDED' || s === 'PENDING' ? 'awaiting' : ['AWAITING_CONFIRM', 'COUNTERED', 'CLARIFYING'].includes(s) ? 'negotiating' : s === 'ESCALATED' ? 'escalated' : s === 'CONFIRMED' ? 'confirmed' : 'closed';
export const pillText = (s: string) => STATUS_LABEL[s] ?? s;

/** Native modal dialog: traps focus, closes on Esc, returns focus to the opener. */
export function ConfirmDialog({ open, title, children, confirmLabel, busy, onConfirm, onCancel, testId }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; busy?: boolean; onConfirm: () => void; onCancel: () => void; testId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} data-testid={testId} aria-labelledby={testId ? `${testId}-title` : undefined} onCancel={(e) => { e.preventDefault(); onCancel(); }}
      className="rounded-xl border border-line p-0 w-[min(560px,calc(100vw-32px))] backdrop:bg-ink/40">
      <div className="p-5 flex flex-col gap-3">
        <h2 id={testId ? `${testId}-title` : undefined} className="text-xl">{title}</h2>
        {children}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" className="btn" onClick={onCancel} data-testid={testId ? `${testId}-cancel` : undefined}>Cancel</button>
          <button type="button" className="btn btn-p" disabled={busy} onClick={onConfirm} data-testid={testId ? `${testId}-confirm` : undefined}>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </dialog>
  );
}
