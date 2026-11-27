import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDiagramModel, layoutDiagram } from '../../src/lib/blockchart/index.js';
import { preserveGroupPortOrder } from '../../src/lib/blockchart/layout/groups.js';

function pending() {
  const model = createDiagramModel({
    version: 1,
    diagram: { name: 'Deferred boundary ports' },
    modules: [{ id: 'A', ports: [{ id: 'io', direction: 'inout' }] }],
    groups: [
      {
        id: 'G',
        type: 'boundary',
        members: ['A'],
        ports: [
          { id: 'p0', direction: 'inout', side: 'left' },
          { id: 'p1', direction: 'inout', side: 'left' },
        ],
      },
    ],
    connections: [],
  });
  const group = {
    ...model.groups[0],
    x: 0,
    y: 0,
    width: 300,
    height: 300,
    ports: model.groups[0].ports.map((p, i) => ({
      ...p,
      x: 0,
      y: i ? 80 : 180,
      labelPosition: { x: 10, y: i ? 80 : 180 },
      labelBounds: { x: 10, y: i ? 75 : 175, width: 20, height: 10 },
    })),
  };
  const edges = [
    {
      id: 'source',
      source: { moduleId: 'G', portId: 'p0' },
      target: { moduleId: 'A', portId: 'io' },
      sections: [
        {
          points: [
            { x: 0, y: 180 },
            { x: 150, y: 120 },
          ],
        },
      ],
    },
    {
      id: 'target',
      source: { moduleId: 'A', portId: 'io' },
      target: { moduleId: 'G', portId: 'p1' },
      sections: [
        {
          points: [
            { x: 150, y: 140 },
            { x: 0, y: 80 },
          ],
        },
      ],
    },
  ];
  return { group, edges };
}

test('port ordering moves deferred source/target anchors without stitching an unrouted diagonal', () => {
  const { group, edges } = pending(),
    ends = [structuredClone(edges[0].sections[0].points[1]), structuredClone(edges[1].sections[0].points[0])];
  preserveGroupPortOrder([group], edges, 'right', new Set(['source', 'target']));
  assert.ok(group.ports[0].y < group.ports[1].y);
  assert.deepEqual(edges[0].sections[0].points[0], { x: group.ports[0].x, y: group.ports[0].y });
  assert.deepEqual(edges[1].sections[0].points[1], { x: group.ports[1].x, y: group.ports[1].y });
  assert.deepEqual(edges[0].sections[0].points[1], ends[0]);
  assert.deepEqual(edges[1].sections[0].points[0], ends[1]);
  const before = structuredClone({ group, edges });
  preserveGroupPortOrder([group], edges, 'right', new Set(['source', 'target']));
  assert.deepEqual({ group, edges }, before);
});

test('a diagonal claimed as an already-routed ELK section still fails the departure invariant', () => {
  const { group, edges } = pending();
  assert.throws(() => preserveGroupPortOrder([group], edges), /Expected flow-aligned group port departure/);
});

const sample = (file) =>
  JSON.parse(readFileSync(new URL('../fixtures/blockchart/' + file, import.meta.url), 'utf8'));
function verify(layout, model) {
  const nodes = new Map([...layout.modules, ...layout.groups].map((n) => [n.id, n]));
  for (const group of layout.groups)
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const axis = ['left', 'right'].includes(side) ? 'y' : 'x',
        ports = group.ports.filter((p) => p.side === side);
      for (let i = 1; i < ports.length; i++)
        assert.ok(ports[i][axis] > ports[i - 1][axis], `${group.id} ${side} order`);
    }
  const high = layout.connections.filter((e) => e.netId === 'HighPort');
  assert.equal(high.length, 5);
  assert.deepEqual(
    high.map((e) => e.branchIndex),
    [0, 1, 2, 3, 4],
  );
  for (const edge of layout.connections) {
    const ref = model.connections.find((e) => e.id === edge.id);
    assert.ok(ref);
    assert.deepEqual(edge.style, ref.style);
    assert.equal(edge.constraint, ref.constraint);
    assert.equal(edge.feedback, ref.feedback);
    for (const [end, point] of [
      [edge.source, edge.sections[0].points[0]],
      [edge.target, edge.sections.at(-1).points.at(-1)],
    ]) {
      const port = nodes.get(end.moduleId).ports.find((p) => p.id === end.portId);
      assert.ok(
        Math.abs(point.x - port.x) < 1e-6 && Math.abs(point.y - port.y) < 1e-6,
        edge.id + ' fixed endpoint',
      );
    }
    for (const section of edge.sections)
      for (let i = 1; i < section.points.length; i++) {
        const a = section.points[i - 1],
          b = section.points[i];
        assert.ok(
          Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6,
          'required routing replaces every deferred diagonal',
        );
      }
  }
}

for (const rootGroupId of [undefined, 'Core'])
  test(`updated multiple-ports fanout supports all 32 Placement combinations (${rootGroupId ?? 'full'})`, async () => {
    const original = sample('multiple-ports-placement.json');
    for (let bits = 0; bits < 32; bits++) {
      const raw = structuredClone(original);
      raw.connections[0].to = original.connections[0].to.map((t, i) => {
        const target = typeof t === 'string' ? { endpoint: t } : structuredClone(t);
        target.constraint = !(bits & (1 << i));
        return target;
      });
      const saved = structuredClone(raw),
        model = createDiagramModel(raw),
        before = structuredClone(model);
      const layout = await layoutDiagram(model, { rootGroupId });
      verify(layout, model);
      assert.deepEqual(raw, saved);
      assert.deepEqual(model, before);
    }
  });

test('mixed Placement fanout remains routable when explicit Grid cells also defer initial paths', async () => {
  const raw = sample('multiple-ports.json');
  raw.connections[0].to = raw.connections[0].to.map((t, i) =>
    i >= 3 ? { endpoint: t, constraint: false } : t,
  );
  const model = createDiagramModel(raw);
  verify(await layoutDiagram(model), model);
});
