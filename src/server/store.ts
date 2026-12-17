/**
 * The store: which packs are free, which belong to a paid expansion, and how a host proves they own one.
 * Host pays, guests play free: ownership belongs to the room's host screen, never to a phone.
 * What is sold lives in data/store.json. Design: design/store.md.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A paid set of packs, bought once. */
export interface Expansion {
  id: string;
  name: string;
  /** Display text only, such as "$5.99". The checkout sets the real price. */
  price: string;
  blurb: string;
  /** Ids of the packs this expansion unlocks. */
  packs: string[];
}

export interface Store {
  /** The checkout page, or empty when there is none yet. */
  buyUrl: string;
  expansions: Expansion[];
}

/** A store that sells nothing: every pack is free. */
export const FREE_STORE: Store = { buyUrl: '', expansions: [] };

/**
 * Reads data/store.json under `root` and checks it against the packs on offer: an expansion may only
 * list packs that exist, a pack belongs to one expansion at most, and the default pack must be free
 * (a new room opens on it before anyone has had a chance to buy anything).
 */
export function loadStore(root: string, packs: { defaultId: string; packs: Map<string, unknown> }): Store {
  const raw = JSON.parse(readFileSync(join(root, 'data/store.json'), 'utf8')) as Partial<Store>;
  const store: Store = { buyUrl: String(raw.buyUrl ?? ''), expansions: raw.expansions ?? [] };
  const seen = new Set<string>();
  for (const x of store.expansions) {
    for (const id of x.packs) {
      if (!packs.packs.has(id)) throw new Error(`data/store.json: expansion "${x.id}" lists the pack "${id}", which is not in data/packs/index.json`);
      if (seen.has(id)) throw new Error(`data/store.json: the pack "${id}" is in more than one expansion`);
      seen.add(id);
    }
  }
  if (seen.has(packs.defaultId)) throw new Error(`data/store.json: the default pack "${packs.defaultId}" must be free`);
  return store;
}

/** The expansion a pack is sold in, or undefined for a free pack. */
export function expansionOf(store: Store, packId: string): Expansion | undefined {
  return store.expansions.find((x) => x.packs.includes(packId));
}

/** The packs a host who owns `owned` (expansion ids) may not play. */
export function lockedPacks(store: Store, owned: ReadonlySet<string>): string[] {
  return store.expansions.filter((x) => !owned.has(x.id)).flatMap((x) => x.packs);
}

// Letters and digits that cannot be mistaken for each other when read off an email and typed on a TV.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const NONCE_BYTES = 5;
const SEAL_BYTES = 8;

function encode(bytes: Uint8Array): string {
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

function seal(secret: string, expansionId: string, nonce: string): string {
  return encode(createHmac('sha256', secret).update(`${expansionId}:${nonce}`).digest().subarray(0, SEAL_BYTES));
}

/** Tidies what a person typed: capitals, the leading `MF-` dropped, no spaces or dashes. */
export function normalizeCode(typed: string): string {
  return typed.toUpperCase().trim().replace(/^MF[-\s]+/, '').replace(/[^A-Z0-9]/g, '');
}

/** Shows a code the way it is printed: `MF-XXXX-XXXX-XXXX-XXXX-XXXX`. */
export function formatCode(code: string): string {
  return `MF-${normalizeCode(code).match(/.{1,4}/g)?.join('-') ?? ''}`;
}

/**
 * Makes an unlock code for an expansion. A code is a random part plus a seal only the holder of
 * `secret` can make, so codes need no database: the server checks the seal. `nonce` is for tests.
 */
export function makeCode(secret: string, expansionId: string, nonce: Uint8Array = randomBytes(NONCE_BYTES)): string {
  if (!secret) throw new Error('A secret is needed to make unlock codes.');
  const n = encode(nonce);
  return formatCode(n + seal(secret, expansionId, n));
}

/** The id of the expansion a typed code unlocks, or null when the code is not genuine. No secret, no codes. */
export function checkCode(secret: string, store: Store, typed: string): string | null {
  if (!secret) return null;
  const code = normalizeCode(typed);
  const nonceLen = Math.floor((NONCE_BYTES * 8) / 5);
  const sealLen = Math.floor((SEAL_BYTES * 8) / 5);
  if (code.length !== nonceLen + sealLen) return null;
  const nonce = code.slice(0, nonceLen);
  const given = Buffer.from(code.slice(nonceLen));
  for (const x of store.expansions) {
    const want = Buffer.from(seal(secret, x.id, nonce));
    if (want.length === given.length && timingSafeEqual(want, given)) return x.id;
  }
  return null;
}

/** What the server knows about a screen asking to be treated as the game's admin. */
export interface AdminAsk {
  /** The server's ADMIN_KEY setting; empty when not set. */
  adminKey: string;
  /** The key the screen sent, if any. */
  given?: unknown;
  /** The address the connection came from. */
  remoteAddress?: string;
  /** True when the request passed through a proxy (it carries a forwarded-for header). */
  forwarded: boolean;
}

/**
 * Whether a host screen is the game's admin (every pack open, plus the playtest desk).
 * With ADMIN_KEY set, only a screen that sends that key. Without it, only a browser on the same
 * computer as the server, reached directly: that is the owner running the game at home, and never a
 * visitor to a hosted copy, whose connection arrives through the host's proxy.
 */
export function isAdmin(ask: AdminAsk): boolean {
  if (ask.adminKey) {
    const a = Buffer.from(String(ask.given ?? ''));
    const b = Buffer.from(ask.adminKey);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  const from = ask.remoteAddress ?? '';
  return !ask.forwarded && (from === '127.0.0.1' || from === '::1' || from === '::ffff:127.0.0.1');
}
