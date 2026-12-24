// TIDELEDGER simulation: terrain, tide flooding, passability, commissions and the
// day ledger. Pure functions over data.js so tests.mjs can prove the twist in Node:
// a delivery raises the tide, the raised tide drowns named roads, and a road that
// was walkable becomes boat-only. No DOM, no canvas in here.
import { WORLD, DISTRICTS, LANDMARKS, ROADS, CHANNELS, TIDES, VESSELS,
         CARGOES, COMMISSION_COUNT, DELIVERIES_TO_WIN, DAY_SECONDS } from "./data.js";

// Deterministic seeded RNG (mulberry32): ?seed= fixes the commission board, the
// NPC wander and the ambient scatter, so screenshots and tests are repeatable.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(px, py, x1 + t * dx, y1 + t * dy);
}

export function districtAt(x, y) {
  const col = Math.max(0, Math.min(2, Math.floor(x / (WORLD.w / 3))));
  const row = Math.max(0, Math.min(2, Math.floor(y / (WORLD.h / 3))));
  return DISTRICTS[row * 3 + col];
}

// Ground height in tide-steps. District base plus a smooth deterministic swell, so
// flooding creeps in patches instead of flipping a whole district at once.
export function groundHeight(x, y) {
  const d = districtAt(x, y);
  return d.base + Math.sin(x / 340) * 0.55 + Math.cos(y / 290) * 0.55
       + Math.sin((x + y) / 520) * 0.35;
}

// The road under a point, if any (roads are 46 units wide causeways).
export function roadAt(x, y) {
  let best = null, bestD = 23;
  for (const r of ROADS) {
    const A = LANDMARKS[r.a], B = LANDMARKS[r.b];
    const d = segDist(x, y, A.x, A.y, B.x, B.y);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

// Channel water under a point: {channel, deep} or null. Side cuts only hold
// water once the tide covers their sill; before that they are mud.
export function channelAt(x, y, tide) {
  for (const c of CHANNELS) {
    if (tide < c.sill) continue;
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const [x1, y1] = c.pts[i], [x2, y2] = c.pts[i + 1];
      if (segDist(x, y, x1, y1, x2, y2) < c.width / 2) return c;
    }
  }
  return null;
}

// Is this point under water at this tide? Channels always; a road when the tide
// reaches its drownsAt; open ground when the tide reaches its height. Landmark
// aprons sit on stilts and stay dry so a dropoff is always reachable somehow.
export function isFlooded(x, y, tide) {
  if (channelAt(x, y, tide)) return true;
  for (const lm of LANDMARKS) if (dist(x, y, lm.x, lm.y) < 58) return false;
  const road = roadAt(x, y);
  if (road) return tide >= road.drownsAt;
  return tide >= groundHeight(x, y);
}

// Passability by how you travel. This one function is the whole game:
// feet need dry ground, carts need a dry causeway, shallow hulls need any water,
// deep hulls need a channel. Raise the tide and the answer flips under you.
export function passable(x, y, tide, mode) {
  if (x < 24 || y < 24 || x > WORLD.w - 24 || y > WORLD.h - 24) return false;
  const flooded = isFlooded(x, y, tide);
  if (mode === "foot") return !flooded;
  if (mode === "cart") return !flooded && !!roadAt(x, y);
  if (mode === "shallow") return flooded;
  if (mode === "deep") return !!channelAt(x, y, tide);
  return false;
}

// The next named road the tide will take, for the HUD warning line.
export function nextRoadToDrown(tide) {
  const upcoming = ROADS.filter(r => r.drownsAt > tide && r.drownsAt <= 7)
    .sort((a, b) => a.drownsAt - b.drownsAt);
  return upcoming[0] || null;
}

export function roadsDrownedAt(tide) {
  return ROADS.filter(r => tide >= r.drownsAt && r.drownsAt <= 7);
}

// 48 commissions, seeded: cargo, from-landmark, to-landmark, pay, deadline tide.
export function makeCommissions(seed) {
  const rand = rng(seed * 7919 + 13);
  const list = [];
  for (let i = 0; i < COMMISSION_COUNT; i++) {
    const from = Math.floor(rand() * LANDMARKS.length);
    let to = Math.floor(rand() * LANDMARKS.length);
    if (to === from) to = (to + 7) % LANDMARKS.length;
    const A = LANDMARKS[from], B = LANDMARKS[to];
    const d = dist(A.x, A.y, B.x, B.y);
    list.push({
      id: i, cargo: CARGOES[Math.floor(rand() * CARGOES.length)],
      from, to, pay: Math.round(18 + d / 22 + rand() * 14),
      deadlineTide: 2 + Math.floor(rand() * 6), status: "open",
    });
  }
  return list;
}

// A fresh day on the delta. The player starts on Ledger Hill, the one dry place,
// with the first commission already pinned to the board.
export function newGame(seed = 7) {
  const start = LANDMARKS[16];
  return {
    seed, tide: 1, cycle: 1, deliveries: 0, pay: 0, clock: DAY_SECONDS,
    state: "title", // title | play | pause | map | win | lose
    player: { x: start.x + 70, y: start.y + 60, mode: "foot", vessel: -1, face: 1, moving: false },
    waypoint: null, active: null, carrying: false,
    commissions: makeCommissions(seed),
    visited: new Set([16]),
    vessels: VESSELS.map((v, i) => ({
      ...v, id: i,
      x: LANDMARKS[v.dock].x + (v.type === "cart" ? 66 : -66),
      y: LANDMARKS[v.dock].y + 44, aboard: false,
    })),
    message: "", messageT: 0,
  };
}

export function score(g) { return g.pay + g.visited.size * 5; }

// Accept a commission from the board (only one at a time: the ledger is strict).
export function acceptCommission(g, id) {
  const c = g.commissions.find(k => k.id === id && k.status === "open");
  if (!c || g.active) return false;
  c.status = "active"; g.active = c; g.carrying = false;
  return true;
}

// Where the route line points right now: pickup first, then the dropoff.
export function objective(g) {
  if (!g.active) return null;
  const lm = LANDMARKS[g.carrying ? g.active.to : g.active.from];
  return { x: lm.x, y: lm.y, landmark: lm, phase: g.carrying ? "deliver" : "pickup" };
}

// THE TWIST, in one function: a completed delivery is paid, and then the river
// rises one tide step because of it. Roads that carried you here go under.
// Win at 12 deliveries; the day clock (tickClock) is how you lose.
export function completeDelivery(g) {
  if (!g.active || !g.carrying) return null;
  const c = g.active;
  const late = g.tide > c.deadlineTide;
  const earned = late ? Math.ceil(c.pay / 2) : c.pay;
  g.pay += earned; g.deliveries += 1;
  c.status = "done"; g.active = null; g.carrying = false;
  const drownedBefore = roadsDrownedAt(g.tide).length;
  g.tide += 1;
  if (g.tide > TIDES.length) { g.tide = 1; g.cycle += 1; }
  const newly = roadsDrownedAt(g.tide).filter(r => r.drownsAt === g.tide);
  if (g.deliveries >= DELIVERIES_TO_WIN) g.state = "win";
  return { earned, late, tide: g.tide, cycle: g.cycle,
           newlyDrowned: newly.map(r => r.name),
           drownedBefore, drownedAfter: roadsDrownedAt(g.tide).length };
}

export function tickClock(g, dt) {
  if (g.state !== "play") return;
  g.clock -= dt;
  if (g.clock <= 0) { g.clock = 0; if (g.deliveries < DELIVERIES_TO_WIN) g.state = "lose"; }
}

// Boarding rules: a vessel must be unlocked by deliveries and next to the player;
// stepping off needs dry ground beside the hull (or a causeway for a cart).
export function nearestVessel(g, maxD = 95) {
  let best = null, bestD = maxD;
  for (const v of g.vessels) {
    const d = dist(g.player.x, g.player.y, v.x, v.y);
    if (d < bestD) { bestD = d; best = v; }
  }
  return best;
}
export function vesselUnlocked(g, v) { return g.deliveries >= v.unlock; }

export function boardOrLeave(g) {
  const p = g.player;
  if (p.vessel >= 0) {
    const v = g.vessels[p.vessel];
    // try stepping off in four directions onto dry ground / causeway
    for (const [dx, dy] of [[64,0],[-64,0],[0,64],[0,-64],[48,48],[-48,-48]]) {
      if (passable(p.x + dx, p.y + dy, g.tide, "foot")) {
        v.x = p.x; v.y = p.y; v.aboard = false;
        p.x += dx; p.y += dy; p.vessel = -1; p.mode = "foot";
        return { action: "left", vessel: v };
      }
    }
    return { action: "stuck", vessel: v };
  }
  const v = nearestVessel(g);
  if (!v) return { action: "none" };
  if (!vesselUnlocked(g, v)) return { action: "locked", vessel: v };
  v.aboard = true; p.vessel = v.id; p.mode = v.type; p.x = v.x; p.y = v.y;
  return { action: "boarded", vessel: v };
}

// Move the player, sliding along banks: try the full step, then each axis.
export function movePlayer(g, dx, dy, dt) {
  const p = g.player;
  const speed = p.vessel >= 0 ? g.vessels[p.vessel].speed : 265;
  const len = Math.hypot(dx, dy) || 1;
  const sx = dx / len * speed * dt, sy = dy / len * speed * dt;
  const tries = [[sx, sy], [sx, 0], [0, sy]];
  for (const [mx, my] of tries) {
    if ((mx || my) && passable(p.x + mx, p.y + my, g.tide, p.mode)) {
      p.x += mx; p.y += my; p.moving = true;
      if (mx) p.face = mx > 0 ? 1 : -1;
      if (p.vessel >= 0) { g.vessels[p.vessel].x = p.x; g.vessels[p.vessel].y = p.y; }
      return true;
    }
  }
  p.moving = false;
  return false;
}

// Landmark visits feed the ledger ticks and the score.
export function markVisited(g) {
  for (const lm of LANDMARKS) {
    if (dist(g.player.x, g.player.y, lm.x, lm.y) < 85) g.visited.add(lm.id);
  }
}
