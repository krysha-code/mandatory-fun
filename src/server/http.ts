/** Small HTTP helpers for the static file server in main.ts, kept apart so tests can use them without starting a server. */

/**
 * Reads a `Range: bytes=...` request header against a file of `size` bytes.
 * Returns the first and last byte to send, null when the whole file should be sent
 * (no header, or one this server does not handle, such as several ranges),
 * or 'unsatisfiable' when the range starts beyond the end of the file.
 */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | null | 'unsatisfiable' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    // "bytes=-500": the last 500 bytes.
    const last = Number(m[2]);
    if (last === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(m[1]);
  if (start >= size) return 'unsatisfiable';
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (end < start) return null;
  return { start, end };
}
