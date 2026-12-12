import test from 'node:test';
import assert from 'node:assert/strict';
import { cachePlacements } from '../../src/lib/flowchart/layout/placement-cache.js';

test('placement keys include full ordered input before mutation and retain only nested rectangles', async () => {
  const input = {
    id: 'root',
    layoutOptions: { direction: 'down' },
    children: [{ id: 'g', children: [{ id: 'a', ports: [{ x: 1 }] }, { id: 'b' }] }],
    edges: [{ id: 'ab', labels: [{ text: 'Yes' }] }],
  };
  let calls = 0;
  const place = cachePlacements(async (graph) => {
    calls++;
    Object.assign(graph.children[0], { x: 10, y: 20, width: 80, height: 90 });
    graph.children[0].children[0].x = 5;
    return graph;
  });
  const first = await place(structuredClone(input));
  first.children[0].x = 999;
  const hit = await place(structuredClone(input));
  assert.deepEqual(hit, {
    id: 'root',
    children: [{ id: 'g', x: 10, y: 20, width: 80, height: 90, children: [{ id: 'a', x: 5 }, { id: 'b' }] }],
  });
  hit.children[0].children[0].x = 42;
  assert.equal((await place(input)).children[0].children[0].x, 5);
  assert.equal(calls, 1);
  for (const change of [
    (g) => (g.layoutOptions.direction = 'left'),
    (g) => (g.edges[0].labels[0].text = 'No'),
    (g) => (g.children[0].children[0].ports[0].x = 2),
    (g) => g.children[0].children.reverse(),
  ]) {
    const graph = structuredClone(input);
    change(graph);
    await place(graph);
  }
  assert.equal(calls, 5);
});

test('placement cache evicts the least recently used entry and skips oversized or failed jobs', async () => {
  let calls = 0;
  const place = cachePlacements(async ({ id }) => {
    calls++;
    if (id === 'bad') throw new Error('failed');
    return { id, children: id === 'large' ? [{ id: 'a'.repeat(262144) }] : [] };
  });
  for (let i = 0; i < 8; i++) await place({ id: i });
  for (const id of [0, 8, 0, 1]) await place({ id });
  assert.equal(calls, 10);
  for (let i = 0; i < 2; i++) {
    await place({ id: 'large' });
    await place({ id: 'small', label: 'x'.repeat(262144) });
    await assert.rejects(place({ id: 'bad' }), /failed/);
  }
  assert.equal(calls, 16);
});
