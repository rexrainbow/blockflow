import assert from 'node:assert/strict';
import test from 'node:test';
import { placeRoot } from '../../src/lib/blockchart/layout/root-placement.js';

function graph(id) {
  return {
    id: '@root',
    children: [
      {
        id,
        children: [
          { id: 'A', width: 32, height: 40, ports: [{ id: 'out', x: 32, y: 20 }] },
          { id: 'B', width: 40, height: 40, ports: [{ id: 'in', x: 0, y: 20 }] },
        ],
        edges: [{ id: 'link', sources: ['out'], targets: ['in'] }],
      },
    ],
    layoutOptions: { 'elk.direction': 'RIGHT' },
  };
}

function countingElk() {
  return {
    calls: 0,
    async layout(input) {
      this.calls++;
      const layout = structuredClone(input);
      for (const edge of layout.children[0].edges) {
        edge.container = layout.children[0].id;
        edge.sections = [
          { startPoint: { x: 32, y: 20 }, bendPoints: [{ x: 44, y: 20 }], endPoint: { x: 44, y: 50 } },
        ];
      }
      return layout;
    },
  };
}

test('root cache returns private nested port and edge geometry and keys the complete ordered graph', async () => {
  const input = graph('Core'),
    elk = countingElk();
  const first = await placeRoot(elk, input);
  const expected = structuredClone(first);
  first.children[0].edges[0].sections[0].bendPoints.length = 0;
  const hit = await placeRoot(elk, structuredClone(input));
  assert.deepEqual(hit, expected);
  hit.children[0].children[0].ports[0].x++;
  assert.deepEqual(await placeRoot(elk, input), expected);
  assert.equal(elk.calls, 1);
  for (const change of [
    (g) => g.children[0].children.reverse(),
    (g) => (g.children[0].children[0].ports[0].y += 1),
    (g) => (g.children[0].children[0].width += 1),
    (g) => (g.children[0].edges = []),
    (g) => (g.children[0].edges[0].layoutOptions = { 'elk.layered.priority.direction': '0' }),
    (g) => (g.layoutOptions['elk.direction'] = 'DOWN'),
  ]) {
    const changed = structuredClone(input);
    change(changed);
    await placeRoot(elk, changed);
  }
  assert.equal(elk.calls, 7);
});

test('root cache evicts by recent use and skips failed or oversized results', async () => {
  const first = graph('first'),
    second = graph('second'),
    elk = countingElk();
  const failed = {
    layout: async () => {
      throw new Error('placement failed');
    },
  };
  await assert.rejects(placeRoot(failed, first), /placement failed/);
  await placeRoot(elk, first);
  await placeRoot(elk, second);
  for (let i = 0; i < 18; i++) await placeRoot(elk, graph('fill' + i));
  await placeRoot(elk, first);
  await placeRoot(elk, graph('extra'));
  await placeRoot(elk, first);
  assert.equal(elk.calls, 21);
  await placeRoot(elk, second);
  assert.equal(elk.calls, 22);

  const large = 'x'.repeat(256 * 1024);
  await placeRoot(elk, graph(large));
  await placeRoot(elk, graph(large));
  assert.equal(elk.calls, 24);
  const bigResult = {
    layout: async (input) => ({ ...(await elk.layout(input)), labels: [{ text: large }] }),
  };
  await placeRoot(bigResult, graph('large result'));
  await placeRoot(bigResult, graph('large result'));
  assert.equal(elk.calls, 26);
});

test('root placements share the aggregate budget and overlapping misses count only once', async () => {
  const elk = countingElk();
  // Each key plus snapshot is about 220 Ki units. Nine fit, ten do not.
  const large = (i) => ({ ...graph('budget' + i), padding: 'x'.repeat(110 * 1024) });
  const [a, b] = await Promise.all([placeRoot(elk, large(0)), placeRoot(elk, large(0))]);
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
  for (let i = 1; i < 9; i++) await placeRoot(elk, large(i));
  await placeRoot(elk, large(0));
  assert.equal(elk.calls, 10);
  await placeRoot(elk, large(9));
  await placeRoot(elk, large(0));
  assert.equal(elk.calls, 11);
  await placeRoot(elk, large(1));
  assert.equal(elk.calls, 12);
});
