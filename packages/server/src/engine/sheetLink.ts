// Import a roster from a Google Sheets link that is shared as "Anyone with the link can view".
// The whole spreadsheet is downloaded as .xlsx (all tabs), so the same parser and checks V1–V10 apply.
// Only Google hosts are fetched; any other link is refused (no fetching of arbitrary URLs).

export class SheetLinkError extends Error {
  constructor(message: string, public fix: string) { super(message); }
}

const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const ALLOWED_HOST = /^(docs\.google\.com|[a-z0-9-]+\.googleusercontent\.com)$/i;

/** Turn any Google Sheets link (edit, view, share, published) into its .xlsx export URL. */
export function sheetExportUrl(link: string): { exportUrl: string; sheetId: string } {
  let u: URL;
  try { u = new URL(link.trim()); } catch { throw new SheetLinkError('That is not a valid link.', 'Paste the full Google Sheets link, starting with https://docs.google.com/spreadsheets/…'); }
  if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'docs.google.com') {
    throw new SheetLinkError('Only Google Sheets links are supported.', 'Paste a link that starts with https://docs.google.com/spreadsheets/…, or download the sheet as .xlsx and upload the file instead.');
  }
  const published = u.pathname.match(/^\/spreadsheets\/d\/e\/([A-Za-z0-9_-]{20,})/);
  if (published) return { exportUrl: `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=xlsx`, sheetId: published[1] };
  const normal = u.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (normal) return { exportUrl: `https://docs.google.com/spreadsheets/d/${normal[1]}/export?format=xlsx`, sheetId: normal[1] };
  throw new SheetLinkError('That link is not a Google Sheets spreadsheet.', 'Open the spreadsheet in Google Sheets and copy the link from the address bar or the Share button.');
}

/** Download the spreadsheet as .xlsx bytes. Follows Google's redirects, but only to Google hosts. */
export async function fetchSheetXlsx(link: string, fetchImpl: typeof fetch = fetch): Promise<{ buf: Buffer; sheetId: string }> {
  const { exportUrl, sheetId } = sheetExportUrl(link);
  const notShared = new SheetLinkError(
    'The sheet is not shared publicly, so it could not be read.',
    'In Google Sheets click Share → General access → "Anyone with the link" → Viewer, then paste the link again.',
  );
  let url = exportUrl;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    for (let hop = 0; hop < 6; hop++) {
      const host = new URL(url).hostname;
      if (!ALLOWED_HOST.test(host)) throw notShared; // a redirect to a sign-in page or elsewhere means "not public"
      let res: Response;
      try { res = await fetchImpl(url, { redirect: 'manual', signal: ctrl.signal }); }
      catch { throw new SheetLinkError('Google Sheets could not be reached.', 'Check the internet connection and try again, or upload the file instead.'); }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw notShared;
        url = new URL(loc, url).toString();
        continue;
      }
      if (res.status === 401 || res.status === 403) throw notShared;
      if (res.status === 404) throw new SheetLinkError('That spreadsheet was not found.', 'Check the link, or make sure the sheet has not been deleted.');
      if (!res.ok) throw new SheetLinkError(`Google Sheets returned an error (${res.status}).`, 'Try again in a minute, or download the sheet as .xlsx and upload the file.');
      const len = Number(res.headers.get('content-length') || 0);
      if (len > MAX_BYTES) throw new SheetLinkError('The spreadsheet is too large (over 15 MB).', 'Remove unused tabs or rows and try again.');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new SheetLinkError('The spreadsheet is too large (over 15 MB).', 'Remove unused tabs or rows and try again.');
      // An .xlsx file is a zip ("PK"). An HTML page here is Google's sign-in or permission page.
      if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw notShared;
      return { buf, sheetId };
    }
    throw notShared;
  } finally { clearTimeout(timer); }
}
