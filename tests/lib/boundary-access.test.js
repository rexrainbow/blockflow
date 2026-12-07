import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { createDiagramModel, layoutDiagram, renderSvg } from '../../src/lib/blockchart/index.js';
import {
  boundaryAccessQuality,
  optimizeBoundaryAccess,
} from '../../src/lib/blockchart/layout/boundary-access.js';
import { routeSemanticConnections } from '../../src/lib/blockchart/layout/routing-policy.js';
import { packBoundaryPorts } from '../../src/lib/blockchart/layout/boundary-port-plan.js';
import { uniqueNetLength, netRouteQuality } from '../../src/lib/blockchart/layout/route-quality.js';
import { parallelApproachIssues } from '../../src/lib/blockchart/layout/approach-spacing.js';
const sample = () =>
  JSON.parse(
    readFileSync(new URL('../fixtures/blockchart/boundary-side-fanout.json', import.meta.url), 'utf8'),
  );

function fixed(rotation = 0) {
  const point = ({ x, y }) => {
    for (let i = 0; i < rotation; i++) [x, y] = [-y, x];
    return { x, y };
  };
  const box = (b) => {
    const a = point(b),
      c = point({ x: b.x + b.width, y: b.y + b.height });
    return {
      x: Math.min(a.x, c.x),
      y: Math.min(a.y, c.y),
      width: Math.abs(a.x - c.x),
      height: Math.abs(a.y - c.y),
    };
  };
  const side = ['left', 'top', 'right', 'bottom'][rotation],
    axis = ['left', 'right'].includes(side) ? 'y' : 'x';
  const order = ['p0', 'p1'].sort(
    (a, b) =>
      point({ x: 0, y: a === 'p0' ? 180 : 300 })[axis] - point({ x: 0, y: b === 'p0' ? 180 : 300 })[axis],
  );
  const raw = {
    version: 1,
    diagram: { name: 'Boundary alignment' },
    layout: { direction: rotation % 2 ? 'down' : 'right' },
    modules: ['A', 'B'].map((id) => ({
      id,
      style: { label: { hidden: true } },
      ports: [{ id: 'in', direction: 'input', side, style: { hidden: true } }],
    })),
    groups: [
      {
        id: 'Core',
        type: 'boundary',
        members: ['A', 'B'],
        style: { label: { hidden: true } },
        ports: order.map((id) => ({ id, direction: 'input', side, style: { hidden: true } })),
      },
    ],
    connections: [
      { id: 'a', from: 'Core.p0', to: ['A.in'] },
      { id: 'b', from: 'Core.p1', to: ['B.in'] },
    ],
  };
  const model = createDiagramModel(raw);
  const placed = (p, where) => ({
    ...p,
    ...point(where),
    labelPosition: { ...point(where), anchor: 'start' },
    labelBounds: { ...point(where), width: 0, height: 0 },
  });
  const modules = model.modules.map((n, i) => ({
    ...n,
    ...box({ x: 250, y: i ? 230 : 100, width: 100, height: 60 }),
    ports: n.ports.map((p) => placed(p, { x: 250, y: i ? 260 : 130 })),
  }));
  const group = {
    ...model.groups[0],
    ...box({ x: 0, y: 0, width: 450, height: 400 }),
    ports: model.groups[0].ports.map((p) => placed(p, { x: 0, y: p.id === 'p0' ? 180 : 300 })),
  };
  const paths = [
    [
      [0, 180],
      [230, 180],
      [230, 130],
      [250, 130],
    ],
    [
      [0, 300],
      [225, 300],
      [225, 260],
      [250, 260],
    ],
  ];
  const connections = model.connections.map((e, i) => ({
    ...e,
    sections: [{ points: paths[i].map(([x, y]) => point({ x, y })) }],
    routingInfo: { method: 'fixed-orthogonal' },
  }));
  return { model, result: { modules, groups: [group], terminals: [], connections }, axis };
}
for (let rotation = 0; rotation < 4; rotation++)
  test(`Boundary alignment keeps the side, order and all fixed node geometry (${rotation})`, () => {
    const { model, result, axis } = fixed(rotation),
      before = structuredClone(result),
      saved = structuredClone(model);
    optimizeBoundaryAccess(result, model, () => {});
    assert.deepEqual(result.modules, before.modules);
    for (const k of ['x', 'y', 'width', 'height', 'members'])
      assert.deepEqual(result.groups[0][k], before.groups[0][k]);
    assert.deepEqual(model, saved);
    const nodes = new Map(result.modules.map((n) => [n.id, n]));
    for (const port of result.groups[0].ports) {
      assert.equal(port.side, before.groups[0].ports.find((p) => p.id === port.id).side);
      const peer = nodes.get(port.id === 'p0' ? 'A' : 'B').ports[0];
      assert.equal(port[axis], peer[axis]);
    }
    const ports = result.groups[0].ports;
    assert.ok(ports[0][axis] < ports[1][axis]);
    const stable = structuredClone(result);
    optimizeBoundaryAccess(result, model, () => {});
    assert.deepEqual(result, stable);
    const weak = fixed(rotation);
    for (const e of weak.model.connections) e.constraint = false;
    for (const e of weak.result.connections) e.constraint = false;
    optimizeBoundaryAccess(weak.result, weak.model, () => {});
    assert.deepEqual(weak.result.groups[0].ports, result.groups[0].ports);
    assert.deepEqual(
      weak.result.connections.map((e) => e.sections),
      result.connections.map((e) => e.sections),
    );
  });

test('semantic alignment keeps the old port, labels and route sections intact', () => {
  const { result, model } = fixed();
  const port = result.groups[0].ports[0];
  const sections = result.connections.map((e) => e.sections);
  const saved = structuredClone({ port, sections });
  routeSemanticConnections(result, model);
  assert.equal(result.groups[0].ports[0].boundaryAlignment, 'peer');
  assert.notEqual(result.groups[0].ports[0].y, port.y);
  assert.deepEqual({ port, sections }, saved);
});

test('Boundary quality totals every foreign overlap span under its unique Net pair', () => {
  const { result } = fixed();
  const geometry = (id, netId, points) => ({
    ...result.connections[0],
    id,
    netId,
    sections: [{ points: points.map(([x, y]) => ({ x, y })) }],
  });
  result.connections = [
    geometry('a0', 'A', [
      [0, 0],
      [10, 0],
      [10, 10],
    ]),
    geometry('a1', 'A', [
      [0, 0],
      [4, 0],
    ]),
    geometry('b', 'B', [
      [2, 0],
      [10, 0],
      [10, 5],
    ]),
    geometry('touch', 'C', [
      [10, 10],
      [12, 10],
    ]),
  ];
  const quality = boundaryAccessQuality(result);
  assert.equal(quality.overlaps, 1);
  assert.deepEqual([...quality.overlapPairs], [[JSON.stringify(['A', 'B']), 15]]);
});

test('pinned names and candidate failures retain the complete baseline', () => {
  const { model, result } = fixed();
  result.connections[1].signalLabel = { bounds: { x: 0, y: 120, width: 20, height: 20 } };
  const before = structuredClone(result);
  optimizeBoundaryAccess(result, model, () => {});
  assert.deepEqual(result, before);
  const fresh = fixed(),
    saved = structuredClone(fresh.result);
  optimizeBoundaryAccess(fresh.result, fresh.model, (trial) => {
    trial.modules[0].ports[0].labelBounds.x++;
    trial.connections.at(-1).sections[0].points[0].x++;
    throw new Error('blocked candidate');
  });
  assert.deepEqual(fresh.result, saved);
  for (const reason of ['reserved', 'outer']) {
    const f = fixed();
    for (const e of f.result.connections)
      e.routingInfo = reason === 'reserved' ? { channelStatus: 'routed' } : { method: 'outer-aabb' };
    const old = structuredClone(f.result);
    optimizeBoundaryAccess(f.result, f.model, () => {});
    assert.deepEqual(f.result, old);
  }
});

test('port packing retains pins and refuses insufficient frame space', () => {
  const f = fixed(),
    g = f.result.groups[0],
    items = g.ports.map((p) => ({ port: p, desired: 130, fixed: p.id === 'p1' }));
  const coords = packBoundaryPorts(items, g, 'y');
  assert.equal(coords[1], 300);
  assert.ok(coords[0] < coords[1]);
  const tooSmall = { ...g, height: 30 };
  assert.equal(
    packBoundaryPorts(
      items.map((e) => ({ ...e, fixed: false })),
      tooSmall,
      'y',
    ),
    null,
  );
});

for (const rootGroupId of [undefined, 'Core'])
  test(`left Boundary high fanout uses a shared roof and straight Low access (${rootGroupId ?? 'full'})`, async () => {
    const raw = sample();
    raw.groups[0].ports[0].side = 'left';
    const saved = structuredClone(raw),
      model = createDiagramModel(raw),
      before = structuredClone(model);
    const l = await layoutDiagram(model, { rootGroupId }),
      g = l.groups.find((g) => g.id === 'Core'),
      router = l.modules.find((n) => n.id === 'LowPortRouter');
    assert.deepEqual(raw, saved);
    assert.deepEqual(model, before);
    for (const p of g.ports.filter((p) => p.id.startsWith('low')))
      assert.ok(Math.abs(p.y - router.ports.find((q) => q.id === p.id).y) < 1e-6);
    assert.equal(g.ports[0].side, 'left');
    assert.ok(g.ports[0].y < router.y);
    assert.ok(uniqueNetLength(l) < 3500);
    assert.equal(netRouteQuality(l).overlaps, 0);
    assert.ok(netRouteQuality(l).crossings <= 4);
    assert.deepEqual(parallelApproachIssues(l.connections), []);
    const high = l.connections.filter((e) => e.netId === 'HighPort');
    assert.equal(high.length, 5);
    assert.ok(high.every((e) => e.constraint === false && e.netTrunkSections === 1));
    for (const e of high) assert.deepEqual(e.sections[0], high[0].sections[0]);
    const components = l.modules
      .filter((n) => n.id.startsWith('Component'))
      .sort((a, b) => a.id.localeCompare(b.id));
    assert.ok(components.every((n) => Math.abs(n.x - components[0].x) < 1e-6));
    for (let i = 1; i < components.length; i++)
      assert.ok(components[i].y > components[i - 1].y + components[i - 1].height);
    const xml = new DOMParser().parseFromString(renderSvg(l), 'image/svg+xml');
    const paths = Array.from(xml.getElementsByTagName('path'));
    assert.ok(
      paths.some(
        (p) =>
          p.getAttribute('data-net') === 'HighPort' &&
          p.getAttribute('data-connections').split(' ').length === 5,
      ),
    );
  });

test('shared unnamed trunks retain branch styles, feedback, constraints, order and SVG ownership', async () => {
  const raw = sample();
  raw.groups[0].ports[0].side = 'left';
  raw.connections[0].to[2] = {
    ...raw.connections[0].to[2],
    feedback: true,
    style: { strokeColor: '#7c3aed', strokeWidth: 2.3 },
  };
  const model = createDiagramModel(raw),
    l = await layoutDiagram(model);
  const high = l.connections.filter((e) => e.netId === 'HighPort');
  assert.equal(high.length, 5);
  assert.deepEqual(
    high.map((e) => e.branchIndex),
    [0, 1, 2, 3, 4],
  );
  for (const edge of high) {
    const ref = model.connections.find((e) => e.id === edge.id);
    assert.deepEqual(edge.style, ref.style);
    assert.equal(edge.feedback, ref.feedback);
    assert.equal(edge.constraint, ref.constraint);
  }
  assert.ok(high.every((e) => e.netTrunkSections === 1));
  const xml = new DOMParser().parseFromString(renderSvg(l), 'image/svg+xml'),
    paths = Array.from(xml.getElementsByTagName('path'));
  assert.ok(
    paths.some(
      (p) =>
        p.getAttribute('data-connections').split(' ').length === 5 && p.getAttribute('stroke') === '#963f20',
    ),
  );
  assert.ok(
    paths.some(
      (p) => p.getAttribute('data-connection') === high[2].id && p.getAttribute('stroke') === '#7c3aed',
    ),
  );
});

for (const hidden of [false, true])
  test(`fanout sharing retains an existing ${hidden ? 'hidden' : 'visible'} label`, async () => {
    const raw = sample();
    raw.groups[0].ports[0].side = 'left';
    raw.connections[0].label = 'Shared high';
    raw.connections[0].style.label = { hidden };
    const before = structuredClone(raw),
      l = await layoutDiagram(createDiagramModel(raw));
    const high = l.connections.filter((e) => e.netId === 'HighPort');
    assert.equal(high.length, 5);
    assert.ok(high.every((e) => e.label === 'Shared high' && e.netTrunkSections > 0));
    if (!hidden) assert.ok(high.every((e) => e.labelInstances?.length));
    assert.deepEqual(raw, before);
  });

test('physical Net length merges partial shared segments but retains distinct Nets', () => {
  const edge = (id, netId, points) => ({
    id,
    netId,
    sections: [{ points: points.map(([x, y]) => ({ x, y })) }],
  });
  const connections = [
    edge('a', 'N', [
      [0, 0],
      [10, 0],
    ]),
    edge('b', 'N', [
      [5, 0],
      [15, 0],
    ]),
    edge('c', 'M', [
      [0, 0],
      [10, 0],
    ]),
  ];
  assert.equal(uniqueNetLength({ connections }), 25);
  assert.equal(uniqueNetLength({ connections: [...connections].reverse() }), 25);
});
