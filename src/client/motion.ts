/**
 * Motion helpers shared by the TV and phone screens. Design: design/polish.md.
 *
 * Both screens redraw themselves from scratch on every server message, so a CSS entrance animation
 * placed on an element would replay each time a ballot comes in. These helpers let a screen animate a
 * thing once: when it first appears or when the scene changes, and never again on a plain redraw.
 * Nothing here knows any game rule; it only decides when something counts as new.
 */

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** When each named slot last changed its key. */
const slots = new Map<string, { key: string; at: number }>();

/**
 * Says whether the thing in `slot` is still making its entrance. The entrance starts when `key` differs
 * from the key the slot had last time. Returns how many milliseconds of the entrance have already
 * played (0 on the first draw), or null once `ms` have passed. A redraw in the middle of an entrance
 * gets the elapsed time back, so the animation can pick up where it was instead of starting over.
 */
export function entering(slot: string, key: string, ms: number, clock: () => number = now): number | null {
  const t = clock();
  let s = slots.get(slot);
  if (!s || s.key !== key) {
    s = { key, at: t };
    slots.set(slot, s);
  }
  const elapsed = t - s.at;
  return elapsed < ms ? Math.round(elapsed) : null;
}

/**
 * Marks `el` as entering (class `enter`, with `--enter-skip` set to the time already played) while the
 * entrance in `slot` lasts, and clears the mark otherwise. Call it on every redraw.
 */
export function markEntering(el: HTMLElement, slot: string, key: string, ms: number): void {
  const elapsed = entering(slot, key, ms);
  el.classList.toggle('enter', elapsed !== null);
  if (elapsed === null) el.style.removeProperty('--enter-skip');
  else el.style.setProperty('--enter-skip', `${-elapsed}ms`);
}

/** Inline style for an element drawn as an HTML string while it is entering; the caller adds the class `enter`. */
export function enterStyle(elapsed: number | null): string {
  return elapsed === null ? '' : `--enter-skip:${-elapsed}ms;`;
}

/** Ids already seen in each named list. */
const lists = new Map<string, Map<string, number>>();

/**
 * Tracks a list of ids across redraws and returns the ones that are new since the list was last drawn
 * (and still inside their `ms` entrance), each with the time its entrance has already played. The very
 * first draw of a list counts nothing as new, so a page reload does not make the whole table pop.
 * Pass `scope` to start a list afresh (a new room, a new game).
 */
export function newcomers(list: string, scope: string, ids: string[], ms: number, clock: () => number = now): Map<string, number> {
  const t = clock();
  const key = `${list}\n${scope}`;
  let seen = lists.get(key);
  const first = !seen;
  if (!seen) {
    // Only the current scope of a list is kept.
    for (const k of lists.keys()) if (k.startsWith(`${list}\n`)) lists.delete(k);
    seen = new Map();
    lists.set(key, seen);
  }
  const out = new Map<string, number>();
  const live = new Set(ids);
  for (const id of [...seen.keys()]) if (!live.has(id)) seen.delete(id);
  for (const id of ids) {
    let at = seen.get(id);
    if (at === undefined) {
      at = first ? -Infinity : t;
      seen.set(id, at);
    }
    if (t - at < ms) out.set(id, Math.round(t - at));
  }
  return out;
}

/** The last value shown in each named slot, for things that glide from their old value to the new one. */
const lastValue = new Map<string, number>();

/**
 * Remembers `value` for `slot` and returns the value it had before (or `value` itself the first time, or
 * when `scope` changed). A progress bar is drawn at the old value and then moved to the new one, so it
 * glides instead of jumping when the screen is redrawn.
 */
export function previous(slot: string, scope: string, value: number): number {
  const key = `${slot}\n${scope}`;
  const was = lastValue.get(key);
  for (const k of lastValue.keys()) if (k.startsWith(`${slot}\n`) && k !== key) lastValue.delete(k);
  lastValue.set(key, value);
  return was ?? value;
}

/** Moves every bar drawn with `data-to` from the width it was drawn at to its new width, on the next frame. */
export function glideBars(root: ParentNode): void {
  const bars = Array.from(root.querySelectorAll<HTMLElement>('[data-to]'));
  if (!bars.length) return;
  requestAnimationFrame(() => requestAnimationFrame(() => bars.forEach((b) => (b.style.width = `${b.dataset.to}%`))));
}

const loaded = new Map<string, Promise<void>>();

/**
 * Fetches and decodes a picture ahead of time, so it is ready the moment a scene needs it. Resolves when
 * the picture can be drawn without a pause; a picture that fails to load resolves too (the scene then
 * simply shows without it). Asking for the same picture twice costs nothing.
 */
export function preload(url: string): Promise<void> {
  let p = loaded.get(url);
  if (!p) {
    p = new Promise<void>((resolve) => {
      if (typeof Image === 'undefined') return resolve();
      const img = new Image();
      img.onload = () => {
        if (typeof img.decode === 'function') img.decode().then(resolve, resolve);
        else resolve();
      };
      img.onerror = () => resolve();
      img.src = url;
    });
    loaded.set(url, p);
  }
  return p;
}

/** Preloads several pictures in the background, one after another so they do not fight a scene for the connection. */
export function preloadAll(urls: string[]): void {
  void urls.reduce((chain, u) => chain.then(() => preload(u)), Promise.resolve());
}

/**
 * The scene backdrop behind the TV screen: two stacked layers that cross-fade when the scene changes,
 * once the new picture has loaded. Works in every browser (a CSS transition on background-image does not).
 */
export function setBackdrop(url: string): void {
  let host = document.getElementById('backdrop');
  if (!host) {
    host = document.createElement('div');
    host.id = 'backdrop';
    host.className = 'backdrop';
    document.body.prepend(host);
    document.body.classList.add('has-backdrop');
  }
  if (host.dataset.url === url) return;
  host.dataset.url = url;
  const layer = document.createElement('i');
  layer.style.backgroundImage = `url(${url})`;
  const stage = host;
  void preload(url).then(() => {
    // A newer scene took over while this picture was loading.
    if (stage.dataset.url !== url) return;
    stage.appendChild(layer);
    // Read the layout once so the fade starts from transparent.
    void layer.offsetWidth;
    layer.classList.add('on');
    const old = Array.from(stage.children).filter((c) => c !== layer);
    setTimeout(() => old.forEach((c) => c.remove()), 1300);
  });
}

let lock: { release: () => Promise<void> } | null = null;
let wanted = false;

/**
 * Keeps the screen from dimming or sleeping while `on` is true (a TV running the show, a phone in a
 * game). Browsers without this feature, or that refuse it, are left alone: nothing breaks.
 */
export function keepAwake(on: boolean): void {
  wanted = on;
  const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener: (e: string, cb: () => void) => void }> } };
  if (!on) {
    void lock?.release().catch(() => {});
    lock = null;
    return;
  }
  if (lock || !nav.wakeLock || document.visibilityState !== 'visible') return;
  nav.wakeLock
    .request('screen')
    .then((l) => {
      if (!wanted) return void l.release().catch(() => {});
      lock = l;
      l.addEventListener('release', () => {
        if (lock === l) lock = null;
      });
    })
    .catch(() => {});
}
if (typeof document !== 'undefined') {
  // The browser drops the lock when the page is hidden; take it again when the page comes back.
  document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'visible') keepAwake(true);
  });
}

/** True when the person has asked their device for less motion. */
export function calmMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
