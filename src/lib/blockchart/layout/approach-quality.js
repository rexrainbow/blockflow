import { wireClearance } from './routing-spacing.js';
import { segmentsContact } from './route-quality.js';
import { EPS, sectionSegments, collinearOverlap, samePoint } from './routing-geometry.js';

const net = (edge) => edge.netId ?? edge.id;

function issue(a, b, p, q, u, v) {
  const horizontal = Math.abs(p.y - q.y) < EPS;
  if (horizontal !== Math.abs(u.y - v.y) < EPS) return null;
  const axis = horizontal ? 'x' : 'y',
    cross = horizontal ? 'y' : 'x';
  const required = wireClearance(a, b);
  const distance = Math.abs(p[cross] - u[cross]);
  if (distance >= required - EPS) return null;
  const span =
    Math.min(Math.max(p[axis], q[axis]), Math.max(u[axis], v[axis])) -
    Math.max(Math.min(p[axis], q[axis]), Math.min(u[axis], v[axis]));
  if (span <= EPS) return null;
  const ends = (e) => [e.sections[0].points[0], e.sections.at(-1).points.at(-1)];
  if (
    ends(a).some(
      (x) =>
        ends(b).some((y) => samePoint(x, y)) &&
        [p, q].some((y) => samePoint(x, y)) &&
        [u, v].some((y) => samePoint(x, y)),
    )
  )
    return null;
  return { distance, required, span, missing: required - distance };
}
/** Parallel stroke proximity includes short projected overlap at a corner. Proper
 * perpendicular crossings and a shared fixed endpoint are different cases. */
export function parallelApproachIssues(edges) {
  const found = [];
  // Use the first point's cross coordinate, just as issue() does. Preserve
  // edge and segment order for ties and floating-point missing-gap totals.
  const segments = edges.map((edge) =>
    sectionSegments(edge.sections).map(([p, q]) => {
      const horizontal = Math.abs(p.y - q.y) < EPS;
      return { p, q, horizontal, coordinate: horizontal ? p.y : p.x };
    }),
  );
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i],
        b = edges[j];
      if (net(a) === net(b)) continue;
      const required = wireClearance(a, b);
      for (const s of segments[i])
        for (const t of segments[j]) {
          if (s.horizontal !== t.horizontal || Math.abs(s.coordinate - t.coordinate) >= required - EPS)
            continue;
          const hit = issue(a, b, s.p, s.q, t.p, t.q);
          if (hit) found.push({ ...hit, a: a.id, b: b.id });
        }
    }
  return found;
}
// One scorer per movable branch per iteration. Candidate moves keep both anchors
// and all foreign geometry fixed until the best move is committed.
export function createLocalScorer(edge, others) {
  // Outside the clearance-expanded bounds a segment cannot touch, overlap or
  // be too near this peer. Compute these bounds once for all proposed rails.
  const peers = others.map((other) => {
    const gap = wireClearance(edge, other) + EPS;
    const segments = sectionSegments(other.sections).map((points) => {
      const [a, b] = points;
      return {
        points,
        left: Math.min(a.x, b.x) - gap,
        right: Math.max(a.x, b.x) + gap,
        top: Math.min(a.y, b.y) - gap,
        bottom: Math.max(a.y, b.y) + gap,
      };
    });
    return { edge: other, segments };
  });
  const cache = new Map();
  function segmentHits(segment) {
    const [a, b] = segment;
    const key = `${a.x},${a.y},${b.x},${b.y}`;
    let hits = cache.get(key);
    if (hits) return hits;
    hits = [];
    const left = Math.min(a.x, b.x),
      right = Math.max(a.x, b.x),
      top = Math.min(a.y, b.y),
      bottom = Math.max(a.y, b.y);
    for (let i = 0; i < peers.length; i++) {
      const { edge: other, segments } = peers[i];
      for (const peer of segments) {
        if (left > peer.right || right < peer.left || top > peer.bottom || bottom < peer.top) continue;
        const [c, d] = peer.points;
        const contact = segmentsContact(segment, peer.points);
        const near = issue(edge, other, a, b, c, d);
        let overlap = 0;
        if (collinearOverlap(a, b, c, d)) {
          const axis = Math.abs(a.x - b.x) < EPS ? 'y' : 'x';
          overlap =
            Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) -
            Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
        }
        if (near || contact || overlap) (hits[i] ??= []).push({ near, contact, overlap });
      }
    }
    // Bound memory on long routes. An uncached segment is still scored in full.
    if (cache.size < 256) cache.set(key, hits);
    return hits;
  }
  return (sections) => {
    const bySegment = sectionSegments(sections).map(segmentHits);
    const score = {
      near: 0,
      nearSpan: 0,
      missing: 0,
      overlap: 0,
      contacts: 0,
      nearNets: new Set(),
      contactNets: new Set(),
    };
    // Replay in peer, candidate-segment, foreign-segment order. Retaining the
    // original summation and set insertion order also preserves score ties.
    for (let i = 0; i < peers.length; i++) {
      const peerNet = net(peers[i].edge);
      for (const hits of bySegment) {
        if (!hits[i]) continue;
        for (const { near, contact, overlap } of hits[i]) {
          if (contact) {
            score.contacts++;
            score.contactNets.add(peerNet);
          }
          if (near) {
            score.near++;
            score.nearSpan += near.span;
            score.missing += near.missing;
            score.nearNets.add(peerNet);
          }
          score.overlap += overlap;
        }
      }
    }
    return score;
  };
}
