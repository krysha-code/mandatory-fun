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

/**
 * A fingerprint of a file's contents as the browser last saw them (its size and the time it was last
 * written), sent as the ETag header. A browser that already holds the file sends the fingerprint back,
 * and is answered "not modified" instead of being sent the whole file again.
 */
export function fileTag(size: number, mtimeMs: number): string {
  return `"${size.toString(36)}-${Math.round(mtimeMs).toString(36)}"`;
}

/** File kinds that are large and do not change during a party: art, audio, video and fonts. */
const LONG_LIVED = new Set(['.webp', '.png', '.jpg', '.mp3', '.mp4', '.woff2', '.ico']);
/** Seconds a browser may reuse a long-lived file without asking the server. */
const LONG_LIVED_SECONDS = 3600;

/**
 * The Cache-Control header for a file, by its extension. Art, audio and fonts may be reused for an hour,
 * so a scene's picture or the narrator's line is not downloaded again each time it is needed. Pages,
 * scripts, styles and data are always checked with the server first, so an update shows at once.
 */
export function cacheControl(ext: string): string {
  return LONG_LIVED.has(ext.toLowerCase()) ? `public, max-age=${LONG_LIVED_SECONDS}` : 'no-cache';
}
