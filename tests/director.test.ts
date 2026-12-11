/** The director: narrator lines and scenes must not repeat until every variant has been used. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDirector, draw, sanitizeRecent, RECENT_LIMIT } from '../src/server/director.ts';

const SEEDS = [1, 7, 42, 2026, 99991];
const VARIANTS = 5;

test('a beat uses every variant once before any variant comes back', () => {
  for (const seed of SEEDS) {
    const d = createDirector(seed);
    for (let round = 0; round < 4; round++) {
      const seen = new Set<number>();
      for (let i = 0; i < VARIANTS; i++) seen.add(draw(d, 'night', VARIANTS));
      assert.equal(seen.size, VARIANTS, `seed ${seed} round ${round}`);
    }
  }
});

test('the same variant never plays twice in a row, even across a refill', () => {
  for (const seed of SEEDS) {
    for (const count of [2, 3, VARIANTS]) {
      const d = createDirector(seed);
      let prev = -1;
      for (let i = 0; i < count * 6; i++) {
        const v = draw(d, 'fired', count);
        assert.notEqual(v, prev, `seed ${seed} count ${count} draw ${i}`);
        prev = v;
      }
    }
  }
});

test('beats are dealt independently of each other', () => {
  const a = createDirector(SEEDS[0]);
  const b = createDirector(SEEDS[0]);
  const plain = Array.from({ length: VARIANTS }, () => draw(a, 'night', VARIANTS));
  const mixed = Array.from({ length: VARIANTS }, () => (draw(b, 'vote', 3), draw(b, 'night', VARIANTS)));
  assert.deepEqual([...plain].sort(), [...mixed].sort());
});

test('a beat with one variant always gets it', () => {
  const d = createDirector(SEEDS[1]);
  assert.equal(draw(d, 'tie', 1), 0);
  assert.equal(draw(d, 'tie', 1), 0);
  assert.equal(draw(d, 'tie', 0), 0);
});

test('different rooms open differently', () => {
  const firsts = new Set(Array.from({ length: 40 }, (_, seed) => draw(createDirector(seed), 'intro', VARIANTS)));
  assert.ok(firsts.size > 1);
});

test('a new room plays what this TV has not heard lately first, then the oldest', () => {
  for (const seed of SEEDS) {
    const d = createDirector(seed, { night: [3, 0, 3, 1] });
    const order = Array.from({ length: VARIANTS }, () => draw(d, 'night', VARIANTS));
    assert.deepEqual([...order.slice(0, 2)].sort(), [2, 4], `seed ${seed}`);
    assert.deepEqual(order.slice(2), [0, 3, 1], `seed ${seed}`);
  }
});

test('a bag is rebuilt when a beat gains variants', () => {
  const d = createDirector(SEEDS[2]);
  draw(d, 'leak', 3);
  const seen = new Set(Array.from({ length: VARIANTS }, () => draw(d, 'leak', VARIANTS)));
  assert.equal(seen.size, VARIANTS);
});

test('history from a browser is cleaned before use', () => {
  assert.deepEqual(sanitizeRecent(null), {});
  assert.deepEqual(sanitizeRecent([1, 2]), {});
  assert.deepEqual(sanitizeRecent({ night: [1, 'x', -1, 2.5, 4], bad: 'no', empty: [] }), { night: [1, 4] });
  const long = sanitizeRecent({ night: Array.from({ length: RECENT_LIMIT * 2 }, (_, i) => i) });
  assert.equal(long.night.length, RECENT_LIMIT);
  assert.equal(long.night.at(-1), RECENT_LIMIT * 2 - 1);
});
