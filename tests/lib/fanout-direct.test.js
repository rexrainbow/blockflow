import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDiagramModel, layoutDiagram, renderSvg } from '../../src/lib/blockchart/index.js';
import { directBoundaryFanouts } from '../../src/lib/blockchart/layout/fanout-direct.js';
import {
  boundaryAccessQuality,
  acceptableBoundaryQuality,
  boundaryRoutesClear,
} from '../../src/lib/blockchart/layout/boundary-access.js';
import { netRouteQuality, uniqueNetLength } from '../../src/lib/blockchart/layout/route-quality.js';
import { parallelApproachIssues } from '../../src/lib/blockchart/layout/approach-spacing.js';

const policy = {
  quality: boundaryAccessQuality,
  accept: acceptableBoundaryQuality,
  clear: boundaryRoutesClear,
};
const rawFixture = () =>
  JSON.parse(
    readFileSync(new URL('../fixtures/blockchart/single-port-fanout.json', import.meta.url), 'utf8'),
  );
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
function fixture(rotation = 0) {
  const raw = rawFixture(),
    side = ['left', 'top', 'right', 'bottom'][rotation];
  for (const n of raw.modules) for (const p of n.ports) p.side = side;
  raw.groups[0].ports[0].side = side;
  raw.connections[0].to[1].feedback = true;
  raw.connections[0].to[2].constraint = true;
  const model = createDiagramModel(raw);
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
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    };
  };
  const modules = model.modules.map((n, i) => ({
    ...n,
    ...box({ x: 278.5, y: 79 + 158 * i, width: 262.7, height: 108 }),
    ports: n.ports.map((p, j) => ({ ...p, ...point({ x: 278.5, y: 109 + 158 * i + j * 48 }) })),
  }));
  const group = {
    ...model.groups[0],
    ...box({ x: 0.85, y: 0, width: 583.3, height: 704 }),
    ports: model.groups[0].ports.map((p) => ({
      ...p,
      ...point({ x: 0.85, y: 370 }),
      labelBounds: box({ x: 8.85, y: 340, width: 234.65, height: 24 }),
    })),
  };
  const path = (arr) => arr.map(([x, y]) => point({ x, y }));
  const tails = [
    [
      [246.5, 370],
      [246.5, 109],
      [278.5, 109],
    ],
    [
      [246.5, 370],
      [278.5, 370],
      [278.5, 353],
      [246.5, 353],
      [246.5, 267],
      [278.5, 267],
    ],
    [
      [246.5, 370],
      [278.5, 370],
      [278.5, 387],
      [269.5, 387],
      [269.5, 425],
      [278.5, 425],
    ],
    [
      [246.5, 370],
      [278.5, 370],
      [278.5, 387],
      [269.5, 387],
      [269.5, 583],
      [278.5, 583],
    ],
  ];
  const connections = model.connections.map((e, i) => ({
    ...e,
    netTrunkSections: 1,
    sections: [
      {
        points: path([
          [0.85, 370],
          [246.5, 370],
        ]),
      },
      { points: path(tails[i]) },
    ],
    routingInfo: { boundaryFanout: 'shared', method: 'fixed-orthogonal' },
  }));
  return { model, result: { modules, groups: [group], connections, terminals: [] }, point, box };
}

function bottomFixture(rotation = 0) {
  const f = fixture(rotation),
    source = f.result.groups[0].ports[0];
  Object.assign(source, f.point({ x: 0.85, y: 684 }));
  source.labelBounds = f.box({ x: 8.85, y: 654, width: 234.65, height: 24 });
  source.labelPosition = f.point({ x: 8.85, y: 666 });
  const path = (arr) => arr.map(([x, y]) => f.point({ x, y }));
  f.result.connections.forEach((e, i) => {
    const y = 109 + i * 158;
    e.sections = [
      {
        points: path([
          [0.85, 684],
          [269.5, 684],
        ]),
      },
      {
        points: path(
          i
            ? [
                [269.5, 684],
                [278.5, 684],
                [278.5, 669],
                [269.5, 669],
                [269.5, y],
                [278.5, y],
              ]
            : [
                [269.5, 684],
                [269.5, y],
                [278.5, y],
              ],
        ),
      },
    ];
  });
  return f;
}

for (let rotation = 0; rotation < 4; rotation++)
  test(`source and complete rail are evaluated jointly (${rotation})`, () => {
    const f = bottomFixture(rotation),
      before = structuredClone(f.result),
      saved = structuredClone(f.model);
    directBoundaryFanouts(f.result, f.model, policy);
    const source = f.result.groups[0].ports[0];
    assert.deepEqual({ x: source.x, y: source.y }, f.point({ x: 0.85, y: 346 }));
    assert.deepEqual(source.labelBounds, f.box({ x: 8.85, y: 316, width: 234.65, height: 24 }));
    assert.deepEqual(source.labelPosition, f.point({ x: 8.85, y: 328 }));
    assert.equal(source.boundaryAlignment, 'peer');
    assert.deepEqual(f.result.modules, before.modules);
    assert.deepEqual(f.model, saved);
    assert.equal(netRouteQuality(f.result).bends, 8);
    assert.ok(uniqueNetLength(f.result) < uniqueNetLength(before));
    f.result.connections.forEach((e, i) => {
      assert.deepEqual(e.sections[0].points[0], { x: source.x, y: source.y });
      assert.deepEqual(e.sections[1].points.at(-1), before.connections[i].sections[1].points.at(-1));
      for (const key of ['style', 'netStyle', 'constraint', 'feedback', 'direction', 'branchIndex'])
        assert.deepEqual(e[key], before.connections[i][key]);
    });
    const stable = structuredClone(f.result);
    directBoundaryFanouts(f.result, f.model, policy);
    assert.deepEqual(f.result, stable);
  });

test('joint source placement respects disconnected wall ports and label-aware ordering', () => {
  const f = bottomFixture(),
    group = f.result.groups[0],
    source = group.ports[0];
  const pin = {
    ...structuredClone(source),
    id: 'pin',
    y: 400,
    style: { ...source.style, hidden: true },
    labelBounds: { x: 8.85, y: 400, width: 0, height: 0 },
  };
  group.ports.unshift(pin);
  const before = structuredClone(pin);
  directBoundaryFanouts(f.result, f.model, policy);
  near(group.ports[1].y, 684); // disposable trials never mutate retained references
  near(f.result.groups[0].ports[1].y, 436);
  assert.deepEqual(f.result.groups[0].ports[0], before);
});

test('other incident connections pin the source even when the aligned Net is movable', () => {
  const f = bottomFixture();
  f.result.connections.push({
    ...structuredClone(f.result.connections[0]),
    id: 'foreign',
    netId: 'Other',
    sections: [
      {
        points: [
          { x: 0.85, y: 684 },
          { x: 20, y: 684 },
        ],
      },
    ],
  });
  const before = structuredClone(f.result);
  directBoundaryFanouts(f.result, f.model, policy);
  assert.deepEqual(f.result, before);
});

test('a source label cannot move over foreign wires, labels or hardware', () => {
  for (const kind of ['wire', 'label', 'body']) {
    const f = bottomFixture();
    if (kind === 'body')
      f.result.modules.push({
        ...structuredClone(f.result.modules[0]),
        id: 'Stop',
        x: 30,
        y: 320,
        width: 20,
        height: 10,
        ports: [],
      });
    else
      f.result.connections.push({
        ...structuredClone(f.result.connections[0]),
        id: 'foreign',
        netId: 'Other',
        source: { moduleId: 'Component0', portId: 'low' },
        target: { moduleId: 'Component1', portId: 'low' },
        sections:
          kind === 'wire'
            ? [
                {
                  points: [
                    { x: 30, y: 330 },
                    { x: 80, y: 330 },
                  ],
                },
              ]
            : [],
        ...(kind === 'label' ? { signalLabel: { bounds: { x: 30, y: 320, width: 20, height: 10 } } } : {}),
      });
    const before = structuredClone(f.result);
    directBoundaryFanouts(f.result, f.model, policy);
    assert.deepEqual(f.result, before);
  }
});

for (const rootGroupId of [undefined, 'Core'])
  for (const heights of ['compact', 'mixed'])
    test(`one-port height changes retain a clear shared rail (${heights}/${rootGroupId ?? 'full'})`, async () => {
      const raw = rawFixture();
      raw.modules.forEach((n, i) => {
        n.ports = n.ports.filter((p) => p.id === 'high');
        if (heights === 'mixed') n.height = 1 + i * 0.5;
      });
      const saved = structuredClone(raw),
        l = await layoutDiagram(createDiagramModel(raw), { rootGroupId });
      assert.deepEqual(raw, saved);
      assert.equal(l.connections.length, 4);
      const source = l.groups[0].ports[0],
        label = source.labelBounds;
      if (heights === 'compact') {
        near(source.y, 322);
        near(uniqueNetLength(l), 760.6666666666666);
      }
      for (const e of l.connections) {
        assert.equal(e.routingInfo.fanoutTopology, 'single-rail');
        assert.ok([2, 3].includes(e.sections[1].points.length));
        const fork = e.sections[1].points[0],
          bend = e.sections[1].points.at(-2),
          target = e.sections[1].points.at(-1);
        near(fork.x, bend.x);
        near(bend.y, target.y);
        near(fork.x - label.x - label.width, 8);
        near(target.x - fork.x, 27);
        assert.deepEqual(e.sections[0].points[0], { x: source.x, y: source.y });
      }
      assert.equal(
        netRouteQuality(l).bends,
        2 * l.modules.filter((n) => Math.abs(n.ports[0].y - source.y) > 1e-6).length,
      );
      assert.equal(netRouteQuality(l).crossings, 0);
      assert.equal(netRouteQuality(l).overlaps, 0);
      assert.deepEqual(parallelApproachIssues(l.connections), []);
    });

test('a joint candidate cannot spend extra length solely to widen an already simple rail', async () => {
  const raw = rawFixture();
  raw.modules.forEach((n) => {
    n.ports = n.ports.filter((p) => p.id === 'high');
    n.height = 3;
  });
  const l = await layoutDiagram(createDiagramModel(raw));
  near(uniqueNetLength(l), 1210.6666666666665);
  assert.equal(netRouteQuality(l).bends, 8);
  assert.equal(netRouteQuality(l).crossings, 0);
  assert.ok(l.connections.every((e) => e.routingInfo.fanoutTopology === undefined));
});

for (let rotation = 0; rotation < 4; rotation++)
  test(`aligned fanout replaces doglegs with one shared rail (${rotation})`, () => {
    const { model, result, point } = fixture(rotation),
      before = structuredClone(result),
      saved = structuredClone(model);
    directBoundaryFanouts(result, model, policy);
    near(uniqueNetLength(result), 832.65);
    assert.equal(netRouteQuality(result).bends, 8);
    assert.equal(netRouteQuality(result).crossings, 0);
    assert.equal(netRouteQuality(result).overlaps, 0);
    assert.deepEqual(parallelApproachIssues(result.connections), []);
    assert.deepEqual(result.modules, before.modules);
    assert.deepEqual(result.groups, before.groups);
    assert.deepEqual(model, saved);
    for (let i = 0; i < 4; i++) {
      const e = result.connections[i],
        b = before.connections[i];
      assert.deepEqual(
        e.sections[1].points,
        [
          { x: 251.5, y: 370 },
          { x: 251.5, y: 109 + 158 * i },
          { x: 278.5, y: 109 + 158 * i },
        ].map(point),
      );
      for (const key of Object.keys(b).filter((k) => !['sections', 'routingInfo'].includes(k)))
        assert.deepEqual(e[key], b[key]);
      assert.deepEqual(e.sections[0], result.connections[0].sections[0]);
      assert.equal(e.routingInfo.fanoutTopology, 'single-rail');
    }
    const stable = structuredClone(result);
    directBoundaryFanouts(result, model, policy);
    assert.deepEqual(result, stable);
  });

test('protected, differently painted, nonaligned and compound fanouts keep their baseline', () => {
  for (const change of [
    (f) => {
      f.result.connections[0].signalLabel = { bounds: { x: 20, y: 20, width: 10, height: 10 } };
    },
    (f) => {
      f.result.connections[0].routingInfo.channelStatus = 'routed';
    },
    (f) => {
      f.result.connections[0].style = { ...f.result.connections[0].style, strokeColor: '#00ffff' };
    },
    (f) => {
      f.result.modules[0].ports[0].x += 5;
    },
    (f) => {
      f.result.modules[0].ports[0].side = 'right';
    },
    (f) => {
      f.result.modules[0].type = 'concat';
    },
    (f) => {
      f.result.groups[0].ports[0].labelBounds.width = 300;
    },
  ]) {
    const f = fixture();
    change(f);
    const before = structuredClone(f.result);
    directBoundaryFanouts(f.result, f.model, policy);
    assert.deepEqual(f.result, before);
  }
});

test('hardware obstruction and foreign pinned names reject direct topology', () => {
  for (const kind of ['hardware', 'label']) {
    const f = fixture();
    if (kind === 'hardware') {
      f.result.modules.push({
        ...structuredClone(f.result.modules[0]),
        id: 'Blocker',
        x: 248,
        y: 190,
        width: 10,
        height: 20,
        ports: [],
      });
    } else {
      f.result.connections.push({
        ...structuredClone(f.result.connections[0]),
        id: 'foreign',
        netId: 'Other',
        sections: [],
        signalLabel: { bounds: { x: 248, y: 190, width: 10, height: 20 } },
      });
    }
    const before = structuredClone(f.result);
    directBoundaryFanouts(f.result, f.model, policy);
    assert.deepEqual(f.result, before);
  }
});

test('foreign-Net crossing increase cannot be traded for fewer bends', () => {
  const f = fixture();
  f.result.connections.push({
    ...structuredClone(f.result.connections[0]),
    id: 'foreign',
    netId: 'Other',
    sections: [
      {
        points: [
          { x: 248, y: 500 },
          { x: 258, y: 500 },
        ],
      },
    ],
  });
  const before = structuredClone(f.result);
  directBoundaryFanouts(f.result, f.model, policy);
  assert.deepEqual(f.result, before);
});

for (const rootGroupId of [undefined, 'Core'])
  test(`single-port has one rail, four branches and correct SVG ownership (${rootGroupId ?? 'full'})`, async () => {
    const raw = rawFixture(),
      saved = structuredClone(raw),
      model = createDiagramModel(raw),
      l = await layoutDiagram(model, { rootGroupId });
    assert.deepEqual(raw, saved);
    assert.equal(l.connections.length, 4);
    near(uniqueNetLength(l), 832.6666666666666);
    assert.deepEqual(netRouteQuality(l), { length: 1742.6666666666665, bends: 8, crossings: 0, overlaps: 0 });
    for (const e of l.connections) {
      assert.equal(e.routingInfo.fanoutTopology, 'single-rail');
      const points = e.sections[1].points;
      assert.equal(points.length, 3);
      near(l.modules[0].x - points[0].x, 27);
      const label = l.groups[0].ports[0].labelBounds;
      near(points[0].x - label.x - label.width, 8);
      const ref = model.connections.find((r) => r.id === e.id);
      for (const key of ['style', 'netStyle', 'source', 'target', 'constraint', 'feedback', 'branchIndex'])
        assert.deepEqual(e[key], ref[key]);
    }
    const svg = renderSvg(l);
    assert.ok(
      svg.includes(
        'data-connections="connection_0_branch_0 connection_0_branch_1 connection_0_branch_2 connection_0_branch_3"',
      ),
    );
    for (const moduleId of ['Component0', 'Component1', 'Component2', 'Component3'])
      assert.ok(svg.includes(`data-to="${moduleId}.high"`));
  });
