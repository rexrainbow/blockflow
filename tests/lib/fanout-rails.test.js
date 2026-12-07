import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDiagramModel, layoutDiagram, renderSvg } from '../../src/lib/blockchart/index.js';
import { reuseFanoutRails } from '../../src/lib/blockchart/layout/fanout-rails.js';
import {
  boundaryAccessQuality,
  acceptableBoundaryQuality,
  betterBoundaryQuality,
  boundaryRoutesClear,
} from '../../src/lib/blockchart/layout/boundary-access.js';
import { uniqueNetLength, netRouteQuality } from '../../src/lib/blockchart/layout/route-quality.js';
import { parallelApproachIssues } from '../../src/lib/blockchart/layout/approach-spacing.js';
const policy = {
  quality: boundaryAccessQuality,
  accept: acceptableBoundaryQuality,
  better: betterBoundaryQuality,
  clear: boundaryRoutesClear,
};
const near = (a, b) => Math.abs(a - b) < 1e-6;
function fixture(rotation = 0) {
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
  const side = ['left', 'top', 'right', 'bottom'][rotation];
  const model = createDiagramModel({
    version: 1,
    diagram: { name: 'Reusable receiver rails' },
    layout: { direction: rotation % 2 ? 'down' : 'right' },
    modules: ['A', 'B'].map((id) => ({
      id,
      style: { label: { hidden: true } },
      ports: [{ id: 'in', direction: 'inout', side, style: { hidden: true } }],
    })),
    groups: [
      {
        id: 'Core',
        type: 'boundary',
        style: { label: { hidden: true } },
        members: ['A', 'B'],
        ports: [{ id: 'p', direction: 'inout', side, style: { hidden: true } }],
      },
    ],
    connections: [
      {
        id: 'N',
        from: 'Core.p',
        to: [
          { endpoint: 'A.in', constraint: false, feedback: true },
          { endpoint: 'B.in', constraint: true },
        ],
        direction: 'both',
        style: { strokeColor: '#176b74', strokeWidth: 1.7 },
      },
    ],
  });
  const placed = (p, where) => ({
    ...p,
    ...point(where),
    labelPosition: { ...point(where), anchor: 'start' },
    labelBounds: { ...point(where), width: 0, height: 0 },
  });
  const modules = model.modules.map((n, i) => ({
    ...n,
    ...box({ x: 300, y: i ? 230 : 100, width: 80, height: 60 }),
    ports: n.ports.map((p) => placed(p, { x: 300, y: i ? 260 : 130 })),
  }));
  const group = {
    ...model.groups[0],
    ...box({ x: 0, y: 0, width: 500, height: 400 }),
    ports: model.groups[0].ports.map((p) => placed(p, { x: 0, y: 60 })),
  };
  const tails = [
    [
      [80, 60],
      [240, 60],
      [240, 130],
      [300, 130],
    ],
    [
      [80, 60],
      [280, 60],
      [280, 260],
      [300, 260],
    ],
  ];
  const connections = model.connections.map((e, i) => ({
    ...e,
    netTrunkSections: 1,
    sections: [
      {
        points: [
          [0, 60],
          [80, 60],
        ].map(([x, y]) => point({ x, y })),
      },
      { points: tails[i].map(([x, y]) => point({ x, y })) },
    ],
    routingInfo: { method: 'fixed-orthogonal', boundaryFanout: 'shared' },
  }));
  return { model, result: { modules, groups: [group], terminals: [], connections }, point, box };
}
for (let rotation = 0; rotation < 4; rotation++)
  test(`same-Net receiver rails coalesce without moving anchors or prefixes (${rotation})`, () => {
    const { model, result, point } = fixture(rotation),
      before = structuredClone(result),
      saved = structuredClone(model),
      length = uniqueNetLength(result);
    reuseFanoutRails(result, model, policy);
    assert.ok(near(length - uniqueNetLength(result), 110));
    assert.deepEqual(result.modules, before.modules);
    assert.deepEqual(result.groups, before.groups);
    assert.deepEqual(model, saved);
    const a = result.connections[0],
      b = result.connections[1];
    assert.deepEqual(a.sections.at(-1).points.at(-3), point({ x: 280, y: 60 }));
    assert.equal(a.routingInfo.sameNetRail, 'reused');
    assert.deepEqual(b, before.connections[1]);
    for (let i = 0; i < result.connections.length; i++) {
      const next = result.connections[i],
        old = before.connections[i];
      for (const key of [
        'id',
        'source',
        'target',
        'netId',
        'style',
        'netStyle',
        'feedback',
        'constraint',
        'direction',
        'branchIndex',
        'netTrunkSections',
      ])
        assert.deepEqual(next[key], old[key]);
      assert.deepEqual(next.sections[0], old.sections[0]);
      assert.deepEqual(next.sections.at(-1).points.at(-1), old.sections.at(-1).points.at(-1));
    }
    assert.deepEqual(parallelApproachIssues(result.connections), []);
    const stable = structuredClone(result);
    reuseFanoutRails(result, model, policy);
    assert.deepEqual(result, stable);
  });

test('foreign Nets, different paint, pinned labels and reservations are not borrowed or moved', () => {
  for (const change of [
    (f) => {
      f.result.connections[1].netId = 'Foreign';
      f.model.connections[1].netId = 'Foreign';
    },
    (f) => {
      f.result.connections[1].style = { ...f.result.connections[1].style, strokeColor: '#aa00ff' };
    },
    (f) => {
      f.result.connections[0].signalEndLabel = { bounds: { x: 285, y: 120, width: 10, height: 10 } };
    },
    (f) => {
      f.result.connections[0].routingInfo.channelStatus = 'routed';
    },
    (f) => {
      f.result.connections[1].routingInfo.method = 'outer-aabb';
    },
  ]) {
    const f = fixture();
    change(f);
    const before = structuredClone(f.result);
    reuseFanoutRails(f.result, f.model, policy);
    assert.deepEqual(f.result, before);
  }
});

test('unsafe rail extensions roll back when either existing coordinate is blocked', () => {
  const f = fixture();
  f.result.connections[1].sections[1].points = [
    [80, 60],
    [80, 100],
    [280, 100],
    [280, 260],
    [300, 260],
  ].map(([x, y]) => ({ x, y }));
  for (const [id, rect] of [
    ['StopA', { x: 270, y: 70, width: 20, height: 20 }],
    ['StopB', { x: 230, y: 180, width: 20, height: 20 }],
  ]) {
    const n = createDiagramModel({
      version: 1,
      diagram: { name: 'Blocker' },
      modules: [{ id, ports: [], style: { label: { hidden: true } } }],
      connections: [],
    }).modules[0];
    f.model.modules.push(n);
    f.model.groups[0].members.push(id);
    f.result.groups[0].members.push(id);
    f.result.modules.push({ ...n, ...rect, ports: [] });
  }
  const before = structuredClone(f.result);
  reuseFanoutRails(f.result, f.model, policy);
  assert.deepEqual(f.result, before);
});

for (const rootGroupId of [undefined, 'Core'])
  test(`Component0.high joins the established HighPort receiver rail (${rootGroupId ?? 'full'})`, async () => {
    const raw = JSON.parse(
        readFileSync(new URL('../fixtures/blockchart/component0-shared-rail.json', import.meta.url), 'utf8'),
      ),
      saved = structuredClone(raw),
      model = createDiagramModel(raw),
      l = await layoutDiagram(model, { rootGroupId });
    assert.deepEqual(raw, saved);
    const high = l.connections.filter((e) => e.netId === 'HighPort'),
      a = high.find((e) => e.target.moduleId === 'Component0'),
      b = high.find((e) => e.target.moduleId === 'Component1');
    assert.ok(a && b);
    assert.equal(high.length, 5);
    assert.equal(a.routingInfo.sameNetRail, 'reused');
    const own = a.sections.at(-1).points,
      peer = b.sections.at(-1).points;
    assert.ok(near(own.at(-3).x, peer.at(-3).x));
    assert.ok(near(own.at(-2).x, peer.at(-2).x));
    assert.ok(near(uniqueNetLength(l), 2921.633333333333));
    assert.equal(netRouteQuality(l).crossings, 3);
    assert.equal(netRouteQuality(l).overlaps, 0);
    assert.deepEqual(parallelApproachIssues(l.connections), []);
    for (const e of l.connections) {
      const ref = model.connections.find((r) => r.id === e.id);
      assert.deepEqual(e.style, ref.style);
      assert.equal(e.constraint, ref.constraint);
      assert.equal(e.feedback, ref.feedback);
    }
    const component = l.modules.find((n) => n.id === 'Component0'),
      port = component.ports.find((p) => p.id === 'high');
    assert.ok(near(port.x - own.at(-2).x, 30.1));
    const router = l.modules.find((n) => n.id === 'LowPortRouter');
    assert.ok(near(own.at(-2).x - router.x - router.width, 30.1));
    assert.ok(near(router.y - own.at(-3).y, 24));
    assert.ok(
      l.junctions.some((j) => j.netId === 'HighPort' && near(j.x, own.at(-2).x) && near(j.y, port.y)),
    );
    assert.ok(renderSvg(l).includes('data-net="HighPort"'));
  });

test('ordinary diagrams incur no receiver-rail quality search', () => {
  const f = fixture();
  for (const e of f.result.connections) delete e.routingInfo.boundaryFanout;
  reuseFanoutRails(f.result, f.model, {
    ...policy,
    quality: () => {
      throw new Error('unexpected search');
    },
  });
});
