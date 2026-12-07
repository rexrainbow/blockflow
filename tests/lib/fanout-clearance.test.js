import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiagramModel } from '../../src/lib/blockchart/index.js';
import { spaceFanoutCorridors } from '../../src/lib/blockchart/layout/fanout-clearance.js';
import {
  boundaryAccessQuality,
  safeBoundaryQuality,
  boundaryRoutesClear,
} from '../../src/lib/blockchart/layout/boundary-access.js';
import { uniqueNetLength } from '../../src/lib/blockchart/layout/route-quality.js';

const policy = { quality: boundaryAccessQuality, safe: safeBoundaryQuality, clear: boundaryRoutesClear };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
function fixture(rotation = 0) {
  const point = ({ x, y }) => {
    for (let i = 0; i < rotation; i++) [x, y] = [-y, x];
    return { x, y };
  };
  const box = ({ x, y, width, height }) => {
    const a = point({ x, y }),
      b = point({ x: x + width, y: y + height });
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
    };
  };
  const side = ['left', 'top', 'right', 'bottom'][rotation];
  const port = (id, side) => ({ id, side, direction: 'inout', style: { hidden: true } });
  const model = createDiagramModel({
    version: 1,
    diagram: { name: 'Shared corridor' },
    modules: [
      { id: 'Router', ports: [port('mask', ['top', 'right', 'bottom', 'left'][rotation])] },
      ...['A', 'B'].map((id) => ({ id, ports: [port('high', side)] })),
    ].map((n) => ({ ...n, style: { label: { hidden: true } } })),
    groups: [
      {
        id: 'Core',
        type: 'boundary',
        members: ['Router', 'A', 'B'],
        ports: [port('high', side)],
        style: { label: { hidden: true } },
      },
    ],
    connections: [
      {
        id: 'N',
        from: 'Core.high',
        to: [
          { endpoint: 'Router.mask', feedback: true },
          { endpoint: 'A.high', constraint: false },
          { endpoint: 'B.high', constraint: true },
        ],
        style: { strokeColor: '#963f20', strokeWidth: 1.7 },
        direction: 'both',
      },
    ],
  });
  const placed = (p, at) => ({
    ...p,
    ...point(at),
    labelBounds: { ...point(at), width: 0, height: 0 },
    labelPosition: point(at),
  });
  const rects = [
    { x: 100, y: 80, width: 140, height: 240 },
    { x: 300, y: 100, width: 80, height: 60 },
    { x: 300, y: 220, width: 80, height: 60 },
  ];
  const anchors = [
    { x: 170, y: 80 },
    { x: 300, y: 130 },
    { x: 300, y: 250 },
  ];
  const modules = model.modules.map((n, i) => ({
    ...n,
    ...box(rects[i]),
    ports: [placed(n.ports[0], anchors[i])],
  }));
  const groups = [
    {
      ...model.groups[0],
      ...box({ x: 0, y: 0, width: 400, height: 360 }),
      ports: [placed(model.groups[0].ports[0], { x: 0, y: 50 })],
    },
  ];
  const path = (arr) => arr.map(([x, y]) => point({ x, y }));
  const tails = [
    [
      [80, 60],
      [170, 60],
      [170, 80],
    ],
    [
      [80, 60],
      [291, 60],
      [291, 130],
      [300, 130],
    ],
    [
      [80, 60],
      [291, 60],
      [291, 250],
      [300, 250],
    ],
  ];
  const connections = model.connections.map((e, i) => ({
    ...e,
    netTrunkSections: 1,
    sections: [
      {
        points: path([
          [0, 50],
          [80, 50],
          [80, 60],
        ]),
      },
      { points: path(tails[i]) },
    ],
    routingInfo: { method: 'fixed-orthogonal', boundaryFanout: 'shared' },
  }));
  return { model, result: { modules, groups, connections, terminals: [] }, point, box };
}

for (let rotation = 0; rotation < 4; rotation++)
  test(`shared fanout uses free channel and roof space (${rotation})`, () => {
    const { model, result, point } = fixture(rotation),
      before = structuredClone(result),
      saved = structuredClone(model),
      old = boundaryAccessQuality(result);
    spaceFanoutCorridors(result, model, policy);
    const a = result.connections[1].sections[1].points;
    assert.deepEqual(
      a,
      [
        { x: 80, y: 56 },
        { x: 270, y: 56 },
        { x: 270, y: 130 },
        { x: 300, y: 130 },
      ].map(point),
    );
    assert.deepEqual(result.modules, before.modules);
    assert.deepEqual(result.groups, before.groups);
    assert.deepEqual(model, saved);
    assert.ok(safeBoundaryQuality(boundaryAccessQuality(result), old));
    assert.ok(
      uniqueNetLength(result) <= uniqueNetLength(before) + Math.min(128, uniqueNetLength(before) * 0.1),
    );
    for (let i = 0; i < result.connections.length; i++) {
      const e = result.connections[i],
        b = before.connections[i];
      for (const key of Object.keys(b).filter((k) => !['sections', 'routingInfo'].includes(k)))
        assert.deepEqual(e[key], b[key]);
      assert.deepEqual(e.sections[0].points[0], b.sections[0].points[0]);
      assert.deepEqual(e.sections.at(-1).points.at(-1), b.sections.at(-1).points.at(-1));
      assert.deepEqual(e.sections[0], result.connections[0].sections[0]);
      assert.equal(e.routingInfo.fanoutClearance, 'spaced');
    }
    const stable = structuredClone(result);
    spaceFanoutCorridors(result, model, policy);
    assert.deepEqual(result, stable);
  });

test('protected, differently painted or compound fanouts retain their entire baseline', () => {
  for (const change of [
    (f) => {
      f.result.connections[0].signalLabel = { bounds: { x: 1, y: 1, width: 10, height: 10 } };
    },
    (f) => {
      f.result.connections[1].routingInfo.channelStatus = 'routed';
    },
    (f) => {
      f.result.connections[2].style = { ...f.result.connections[2].style, strokeColor: '#0000ff' };
    },
    (f) => {
      f.result.modules[1].type = 'concat';
    },
  ]) {
    const f = fixture();
    change(f);
    const before = structuredClone(f.result);
    spaceFanoutCorridors(f.result, f.model, policy);
    assert.deepEqual(f.result, before);
  }
});

test('pinned foreign label prevents unsafe rail movement but permits a clear roof', () => {
  const f = fixture();
  f.result.connections.push({
    ...structuredClone(f.result.connections[0]),
    id: 'foreign',
    netId: 'Other',
    sections: [],
    signalLabel: { bounds: { x: 240, y: 80, width: 51, height: 190 } },
  });
  spaceFanoutCorridors(f.result, f.model, policy);
  near(f.result.connections[1].sections[1].points[1].x, 291);
  near(f.result.connections[1].sections[1].points[1].y, 56);
});

test('failed quality trials roll back all branch and fork changes', () => {
  const f = fixture(),
    before = structuredClone(f.result);
  spaceFanoutCorridors(f.result, f.model, { ...policy, safe: () => false });
  assert.deepEqual(f.result, before);
});

test('rail move is rejected when it introduces foreign-Net crossings', () => {
  const f = fixture();
  f.result.connections.push({
    ...structuredClone(f.result.connections[0]),
    id: 'foreign',
    netId: 'Other',
    sections: [
      {
        points: [
          { x: 280, y: 0 },
          { x: 280, y: 300 },
        ],
      },
    ],
  });
  const before = boundaryAccessQuality(f.result);
  spaceFanoutCorridors(f.result, f.model, policy);
  near(f.result.connections[1].sections[1].points[1].x, 291);
  assert.equal(boundaryAccessQuality(f.result).crossings, before.crossings);
});

test('large branch expansions cannot exceed the Net length allowance', () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) {
    const id = `C${i}`,
      node = structuredClone(f.result.modules[2]);
    node.id = id;
    node.y = 140 + i * 15;
    node.height = 10;
    node.ports[0].y = node.y + 5;
    f.result.modules.push(node);
    f.model.modules.push({ ...node });
    f.model.groups[0].members.push(id);
    f.result.groups[0].members.push(id);
    const e = structuredClone(f.result.connections[2]);
    e.id = `extra${i}`;
    e.target.moduleId = id;
    e.sections[1].points.at(-1).y = e.sections[1].points.at(-2).y = node.ports[0].y;
    f.result.connections.push(e);
    f.model.connections.push(structuredClone(e));
  }
  const baseline = uniqueNetLength(f.result);
  spaceFanoutCorridors(f.result, f.model, policy);
  near(f.result.connections[1].sections[1].points[1].x, 291);
  assert.ok(uniqueNetLength(f.result) <= baseline + Math.min(128, baseline * 0.1));
});

test('narrow channel retains safe centered rail without expanding hardware', () => {
  const f = fixture();
  f.result.modules[0].width = 182;
  const nodes = structuredClone(f.result.modules);
  spaceFanoutCorridors(f.result, f.model, policy);
  near(f.result.connections[1].sections[1].points[1].x, 291);
  assert.deepEqual(f.result.modules, nodes);
});

test('ordinary diagrams do not perform optional clearance quality searches', () => {
  const f = fixture();
  for (const e of f.result.connections) delete e.routingInfo.boundaryFanout;
  spaceFanoutCorridors(f.result, f.model, {
    ...policy,
    quality: () => {
      throw new Error('unexpected search');
    },
  });
});
