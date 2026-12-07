import assert from 'node:assert/strict';
import test from 'node:test';
import { placePartialGrid } from '../../src/lib/blockchart/layout/partial-grid-placement.js';

function graph(id) {
  return {
    id: '@partial-grid',
    layoutOptions: { 'elk.direction': 'RIGHT' },
    children: [
      { id: '@grid', width: 100, height: 50 },
      { id, width: 40, height: 20 },
    ],
    edges: [
      {
        id: 'e',
        sources: [id],
        targets: ['@grid'],
        layoutOptions: { 'elk.layered.priority.direction': '10' },
      },
    ],
  };
}

function countingElk() {
  return {
    calls: 0,
    async layout(input) {
      this.calls++;
      return {
        ...input,
        width: 200,
        height: 60,
        children: input.children.map((n, i) => ({ ...n, x: 70 * i, y: i })),
        edges: [{ sections: [] }],
      };
    },
  };
}

test('partial Grid caches only local positions and frame size for the complete ordered ELK input', async () => {
  const elk = countingElk();
  const input = graph('Router');
  const expected = {
    width: 200,
    height: 60,
    children: [
      { id: '@grid', x: 0, y: 0 },
      { id: 'Router', x: 70, y: 1 },
    ],
  };
  assert.deepEqual(await placePartialGrid(elk, input), expected);
  assert.deepEqual(await placePartialGrid(elk, structuredClone(input)), expected);
  assert.equal(elk.calls, 1);
  const edits = [
    (g) => (g.children[0].width += 1),
    (g) => g.children.reverse(),
    (g) => (g.layoutOptions['elk.direction'] = 'DOWN'),
    (g) => (g.edges[0].layoutOptions['elk.layered.priority.direction'] = '0'),
    (g) => (g.edges = []),
  ];
  for (const edit of edits) {
    const changed = structuredClone(input);
    edit(changed);
    await placePartialGrid(elk, changed);
  }
  assert.deepEqual(await placePartialGrid(elk, input), expected);
  assert.equal(elk.calls, 1 + edits.length);
});

test('partial Grid retries failed placements and evicts least recently used placements', async () => {
  const elk = countingElk();
  const first = graph('first'),
    second = graph('second');
  await assert.rejects(
    placePartialGrid(
      {
        layout: async () => {
          throw new Error('ELK failed');
        },
      },
      first,
    ),
    /ELK failed/,
  );
  await placePartialGrid(elk, first);
  await placePartialGrid(elk, second);
  for (let i = 2; i < 16; i++) await placePartialGrid(elk, graph('eviction-' + i));
  await placePartialGrid(elk, first);
  await placePartialGrid(elk, graph('newest'));
  await placePartialGrid(elk, first);
  assert.equal(elk.calls, 17);
  await placePartialGrid(elk, second);
  assert.equal(elk.calls, 18);
  const large = graph('x'.repeat(65536));
  await placePartialGrid(elk, large);
  await placePartialGrid(elk, large);
  assert.equal(elk.calls, 20);
});
