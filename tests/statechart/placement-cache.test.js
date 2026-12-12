import test from 'node:test';
import assert from 'node:assert/strict';
import { cachePlacements } from '../../src/lib/statechart/placement-cache.js';
import { layoutStatechart, renderStatechartSvg } from '../../src/lib/statechart/index.js';

const graph = (spacing) => ({
  children: [{ id: 'A' }, { id: 'B' }],
  edges: [{ id: 'e', sources: ['A'], targets: ['B'] }],
  layoutOptions: { 'elk.spacing.nodeNode': String(spacing) },
});

function geometry() {
  return {
    width: 100,
    height: 40,
    children: [{ id: 'A', x: 5, y: 6, width: 20, height: 10, ports: [{ id: 'p', x: 20, y: 5 }] }],
    edges: [
      {
        id: 'e',
        sections: [
          { startPoint: { x: 25, y: 11 }, bendPoints: [{ x: 47, y: 11 }], endPoint: { x: 47, y: 30 } },
        ],
      },
    ],
  };
}

test('ELK keys include order, priorities and spacing, and each result owns its geometry', async () => {
  let calls = 0;
  const place = cachePlacements(async (input) => {
    calls++;
    input.children[0].x = 300;
    return geometry();
  });
  const first = await place(graph(40));
  first.children[0].ports[0].x = -1;
  const second = await place(graph(40));
  assert.deepEqual(second, geometry());
  second.edges[0].sections[0].bendPoints[0].x = -1;
  assert.deepEqual(await place(graph(40)), geometry());
  assert.equal(calls, 1);
  const reordered = graph(40);
  reordered.children.reverse();
  await place(reordered);
  const priority = graph(40);
  priority.edges[0].layoutOptions = { 'elk.layered.priority.direction': '100' };
  await place(priority);
  await place(graph(41));
  assert.equal(calls, 4);
});

test('placement LRU refreshes hits, bypasses large inputs and outputs and retries failures', async () => {
  let calls = 0;
  const place = cachePlacements(async (input) => {
    calls++;
    if (calls === 1) throw new Error('temporary failure');
    const result = geometry();
    if (input.largeOutput) result.edges[0].id = 'x'.repeat(256 * 1024);
    return result;
  });
  await assert.rejects(place(graph(0)), /temporary failure/);
  for (let i = 0; i < 16; i++) await place(graph(i));
  await place(graph(0));
  await place(graph(16));
  await place(graph(0));
  assert.equal(calls, 18);
  await place(graph(1));
  assert.equal(calls, 19);
  for (let i = 0; i < 2; i++) {
    await place({ ...graph(0), padding: 'x'.repeat(256 * 1024) });
    await place({ ...graph(0), largeOutput: true });
  }
  assert.equal(calls, 23);
});

test('repeated layouts use the current state and condition text, IDs and paint', async () => {
  const doc = {
    version: 1,
    diagram: { name: 'Test' },
    states: [{ id: 'A', label: 'Run' }, { id: 'B' }],
    transitions: [{ id: 'start', from: 'A', to: 'B', label: 'abc' }],
  };
  const original = await layoutStatechart(doc);
  const edited = structuredClone(doc);
  edited.states[0].label = 'End';
  edited.states[0].style = { fillColor: '#abcdef' };
  edited.transitions[0].id = 'done';
  edited.transitions[0].label = 'xyz';
  const changed = await layoutStatechart(edited);
  assert.equal(changed.transitions[0].id, 'done');
  assert.equal(changed.transitions[0].displayLabel, 'xyz');
  const svg = renderStatechartSvg(changed);
  assert.match(svg, /#abcdef/);
  assert.match(svg, /End/);
  assert.match(svg, /xyz/);
  changed.transitions[0].sections[0].points[0].x = -1000;
  assert.deepEqual(await layoutStatechart(doc), original);
});
