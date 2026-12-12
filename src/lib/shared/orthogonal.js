const eps = 1e-6;
const heading = (v) => (!v ? 0 : v.x < 0 ? 1 : v.x > 0 ? 2 : v.y < 0 ? 3 : v.y > 0 ? 4 : 0);
const axis = (dir) => (dir <= 2 ? 1 : 2);
const opposite = (a, b) => a && b && a !== b && axis(a) === axis(b);

const stepX = [-1, 1, 0, 0];
const stepY = [0, 0, -1, 1];

// Reuse only numeric storage. Large searches allocate their own arrays so a
// single complex diagram cannot pin a large workspace for the Worker lifetime.
const maxRetainedNodes = 16384;
let spare;
function workspace(nodes, stride) {
  if (spare && nodes <= spare.horizontal.length && nodes * stride <= spare.dist.length) {
    const buffers = spare;
    spare = undefined;
    buffers.horizontal.fill(0, 0, nodes);
    buffers.vertical.fill(0, 0, nodes);
    return buffers;
  }
  const capacity = nodes > maxRetainedNodes ? nodes : 2 ** Math.ceil(Math.log2(nodes));
  return {
    horizontal: new Float64Array(capacity),
    vertical: new Float64Array(capacity),
    dist: new Float64Array(capacity * stride),
    previous: new Int32Array(capacity * stride),
    remaining: new Uint8Array(capacity),
  };
}

// Index of the first coordinate >= value (or > value for an open lower bound).
function boundary(coordinates, value, open = false) {
  let lo = 0,
    hi = coordinates.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (coordinates[mid] < value || (open && coordinates[mid] === value)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Mark a half-open rectangle by its corners, then recover coverage with
// prefix sums. Even overlapping obstacles on tall, narrow grids cost only
// four updates each, plus one scan of the bounded routing grid.
function mark(costs, width, left, right, top, bottom) {
  if (left >= right || top >= bottom) return;
  const start = top * width,
    end = bottom * width;
  costs[start + left]++;
  if (right < width) costs[start + right]--;
  if (end < costs.length) {
    costs[end + left]--;
    if (right < width) costs[end + right]++;
  }
}

function resolveBlocks(costs, width, nodes, columns) {
  columns.fill(0, 0, width);
  for (let base = 0; base < nodes; base += width) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      columns[x] += costs[base + x];
      sum += columns[x];
      costs[base + x] = sum ? Infinity : 0;
    }
  }
}

// Each cell stores the cost of its right and downward links. An obstacle
// blocks links crossing its open interior, including links with both ends
// on the perimeter. This also blocks all approaches to an interior point.
function blockLinks(X, Y, buffers, obstacles) {
  if (!obstacles.length) return;
  // Borrow the first row of the distance array before search initializes it.
  const { horizontal, vertical, dist } = buffers;
  const width = X.length;
  for (const r of obstacles) {
    const left = boundary(X, r.x + eps, true),
      right = boundary(X, r.x + r.width - eps),
      top = boundary(Y, r.y + eps, true),
      bottom = boundary(Y, r.y + r.height - eps);
    mark(horizontal, width, Math.max(0, left - 1), right, top, bottom);
    // The original visibility test treats a sub-epsilon Y step as horizontal.
    // Only crossing a strip with no interior row can differ from that test.
    if (top === bottom && top > 0 && top < Y.length && Y[top] - Y[top - 1] < eps) continue;
    mark(vertical, width, left, right, Math.max(0, top - 1), bottom);
  }
  resolveBlocks(horizontal, width, width * Y.length, dist);
  resolveBlocks(vertical, width, width * Y.length, dist);
}

// Accumulate parallel ink in authoring order. Only overlapping links on
// tracks less than 12 units away contribute, with exact (not epsilon) axes.
function addParallelCosts(costs, tracks, along, trackStep, linkStep, offset, a, b) {
  const lo = Math.min(a, b),
    hi = Math.max(a, b),
    first = Math.max(0, boundary(along, lo, true) - 1),
    end = Math.min(along.length - 1, boundary(along, hi));
  if (first >= end) return;
  let start = boundary(tracks, offset);
  while (start > 0 && offset - tracks[start - 1] < 12) start--;
  for (let t = start; t < tracks.length && tracks[t] - offset < 12; t++) {
    for (let i = first; i < end; i++) {
      const overlap = Math.min(along[i + 1], hi) - Math.max(along[i], lo);
      costs[t * trackStep + i * linkStep] += 10 * Math.max(0, overlap);
    }
  }
}

/** Endpoint directions describe travel before start and after end, not outward target normals. */
export function routeOrthogonal(
  start,
  end,
  obstacles,
  bounds,
  clearance,
  avoid = [],
  { startDirection, endDirection } = {},
) {
  const startHeading = heading(startDirection),
    endHeading = heading(endDirection);
  const oriented = Boolean(startHeading || endHeading),
    stride = oriented ? 5 : 3;
  let minX = Math.min(start.x, end.x),
    maxX = Math.max(start.x, end.x),
    minY = Math.min(start.y, end.y),
    maxY = Math.max(start.y, end.y);
  const xs = new Set([start.x, end.x]),
    ys = new Set([start.y, end.y]);
  for (const r of obstacles) {
    xs.add(r.x);
    xs.add(r.x + r.width);
    ys.add(r.y);
    ys.add(r.y + r.height);
    minX = Math.min(minX, r.x, r.x + r.width);
    maxX = Math.max(maxX, r.x, r.x + r.width);
    minY = Math.min(minY, r.y, r.y + r.height);
    maxY = Math.max(maxY, r.y, r.y + r.height);
  }
  for (const [a, b] of avoid) {
    if (a.x === b.x) {
      xs.add(a.x - 16);
      xs.add(a.x + 16);
    }
    if (a.y === b.y) {
      ys.add(a.y - 16);
      ys.add(a.y + 16);
    }
  }
  xs.add(minX - clearance);
  xs.add(maxX + clearance);
  ys.add(minY - clearance);
  ys.add(maxY + clearance);
  const X = [...xs]
      .filter((x) => !bounds || (x >= bounds.x - eps && x <= bounds.x + bounds.width + eps))
      .sort((a, b) => a - b),
    Y = [...ys]
      .filter((y) => !bounds || (y >= bounds.y - eps && y <= bounds.y + bounds.height + eps))
      .sort((a, b) => a - b);
  if (X.length * Y.length > 250000)
    throw new Error('Orthogonal routing graph is too large; reduce diagram complexity.');
  const width = X.length,
    height = Y.length,
    nodes = width * height,
    from = Y.indexOf(start.y) * width + X.indexOf(start.x),
    to = Y.indexOf(end.y) * width + X.indexOf(end.x);

  const inside = (id) => {
    const x = X[id % width],
      y = Y[Math.floor(id / width)];
    return obstacles.some(
      (r) => x > r.x + eps && x < r.x + r.width - eps && y > r.y + eps && y < r.y + r.height - eps,
    );
  };
  if (from < 0 || to < 0 || inside(from) || inside(to))
    throw new Error('Endpoint access is obstructed. Increase spacing or change attachment sides.');

  const buffers = workspace(nodes, stride);
  const { horizontal, vertical, dist, previous } = buffers;
  blockLinks(X, Y, buffers, obstacles);
  for (const [a, b] of avoid) {
    if (a.x === b.x) addParallelCosts(vertical, X, Y, 1, width, a.x, a.y, b.y);
    if (a.y === b.y) addParallelCosts(horizontal, Y, X, width, 1, a.y, a.x, b.x);
  }

  // Equal costs keep their heap position. Prefer the left child on a tie.
  let heapKeys = new Int32Array(Math.min(1024, nodes * stride)),
    heapCosts = new Float64Array(heapKeys.length),
    size = 0;
  const push = (key, cost) => {
    if (size === heapKeys.length) {
      const keys = new Int32Array(size * 2),
        costs = new Float64Array(size * 2);
      keys.set(heapKeys);
      costs.set(heapCosts);
      heapKeys = keys;
      heapCosts = costs;
    }
    let i = size++;
    while (i) {
      const p = (i - 1) >> 1;
      if (heapCosts[p] <= cost) break;
      heapKeys[i] = heapKeys[p];
      heapCosts[i] = heapCosts[p];
      i = p;
    }
    heapKeys[i] = key;
    heapCosts[i] = cost;
  };
  let poppedKey = 0,
    poppedCost = 0;
  const pop = () => {
    poppedKey = heapKeys[0];
    poppedCost = heapCosts[0];
    const lastKey = heapKeys[size - 1],
      lastCost = heapCosts[size - 1];
    size--;
    if (size) {
      let i = 0;
      while (true) {
        let c = i * 2 + 1;
        if (c >= size) break;
        if (c + 1 < size && heapCosts[c + 1] < heapCosts[c]) c++;
        if (heapCosts[c] >= lastCost) break;
        heapKeys[i] = heapKeys[c];
        heapCosts[i] = heapCosts[c];
        i = c;
      }
      heapKeys[i] = lastKey;
      heapCosts[i] = lastCost;
    }
  };
  dist.fill(Infinity, 0, nodes * stride);
  const initial = from * stride + startHeading;
  const initialCost =
    from === to && startHeading && endHeading && axis(startHeading) !== axis(endHeading) ? 20 : 0;
  // A predecessor is read only after its state gets a finite distance.
  previous[initial] = -1;
  dist[initial] = initialCost;
  push(initial, initialCost);
  // One bit per departure in left, right, up, down order. An undirected
  // state can continue straight along either direction of its axis.
  const remaining = buffers.remaining;
  remaining.fill(15, 0, nodes);
  const straight = oriented ? [0, 1, 2, 4, 8] : [0, 3, 12];
  const back = oriented ? [0, 2, 1, 8, 4] : [0, 0, 0];
  const steps = [-1, 1, -width, width];
  const dirs = oriented ? [1, 2, 3, 4] : [1, 1, 2, 2];
  let finish = -1;
  while (size) {
    pop();
    const currentKey = poppedKey,
      currentCost = poppedCost;
    if (currentCost !== dist[currentKey]) continue;
    const id = Math.floor(currentKey / stride),
      dir = currentKey % stride;
    if (id === to && !opposite(dir, endHeading)) {
      finish = currentKey;
      break;
    }
    // Dijkstra settles arrivals in nondecreasing cost. Once a departure
    // was tried, a later turn into that same state cannot improve it.
    // Keep straight continuations (they save a bend) and any departure
    // that was forbidden as an immediate reversal on all earlier visits.
    const mask = (remaining[id] | straight[dir]) & ~back[dir];
    remaining[id] &= back[dir];
    const x = id % width,
      y = Math.floor(id / width),
      ax = X[x],
      ay = Y[y];
    for (let m = mask; m; m &= m - 1) {
      // Visit the lowest bit first to preserve heap ties.
      const n = 31 - Math.clz32(m & -m);
      const nx = x + stepX[n],
        ny = y + stepY[n];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = id + steps[n],
        nextDir = dirs[n];
      if (next === to && opposite(n + 1, endHeading)) continue;
      const key = next * stride + nextDir;
      // Distance, parallel penalties and both bend charges are nonnegative.
      if (dist[key] <= currentCost) continue;
      const bx = X[nx],
        by = Y[ny];
      const parallelCost = n < 2 ? horizontal[Math.min(id, next)] : vertical[Math.min(id, next)];
      if (!Number.isFinite(parallelCost)) continue;
      const cost =
        currentCost +
        Math.abs(ax - bx) +
        Math.abs(ay - by) +
        parallelCost +
        (dir && dir !== nextDir ? 20 : 0) +
        (next === to && endHeading && nextDir !== endHeading ? 20 : 0);
      if (cost < dist[key]) {
        dist[key] = cost;
        previous[key] = currentKey;
        push(key, cost);
      }
    }
  }
  if (nodes <= maxRetainedNodes) spare = buffers;
  if (finish < 0)
    throw new Error('No clear orthogonal route exists. Increase spacing or change attachment sides.');
  // Create path points only during reconstruction. A loop revisits the same point object.
  const shared = new Map(),
    point = (id) => {
      let p = shared.get(id);
      if (!p) shared.set(id, (p = { x: X[id % width], y: Y[Math.floor(id / width)] }));
      return p;
    };
  const points = [];
  for (let k = finish; k !== -1; k = previous[k]) points.push(point(Math.floor(k / stride)));
  return points.reverse();
}
