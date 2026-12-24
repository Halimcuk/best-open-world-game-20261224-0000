// TIDELEDGER — every delivery raises the river that drowns your road home.
// Top-down open-world delta: walk it, cart its causeways, sail its channels, and
// watch the map rewrite itself under you. Canvas only, no network, no assets.
import { WORLD, TITLE, DISTRICTS, LANDMARKS, ROADS, CHANNELS, TIDES, VESSELS, DELIVERIES_TO_WIN } from "./data.js";
import { rng, dist, districtAt, groundHeight, roadAt, isFlooded, passable,
         nextRoadToDrown, newGame, score, acceptCommission, objective,
         completeDelivery, tickClock, nearestVessel, vesselUnlocked,
         boardOrLeave, movePlayer, markVisited } from "./sim.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const params = new URLSearchParams(location.search);
const SEED = Number(params.get("seed") || 7);
const SHOT = params.get("shot") || "";
let W = 1280, H = 720;
function resize() {
  W = canvas.width = Math.min(1600, innerWidth);
  H = canvas.height = Math.min(1000, innerHeight);
}
addEventListener("resize", resize); resize();

let g = newGame(SEED);
let cam = { x: g.player.x, y: g.player.y };
let keys = new Set();
let muted = false;
let boardOpen = false;
let splashT = 0, bellT = 0;
const buttons = []; // {x,y,w,h,label,fn} rebuilt each frame for mouse play

// Ambient scatter + NPCs, seeded so every visit to the delta looks the same.
const scatterRand = rng(SEED * 31 + 5);
const SCATTER = Array.from({ length: 700 }, () => ({
  x: scatterRand() * WORLD.w, y: scatterRand() * WORLD.h,
  kind: ["reed", "net", "lantern", "stall", "post"][Math.floor(scatterRand() * 5)],
  s: 0.7 + scatterRand() * 0.8,
}));
const NPCS = Array.from({ length: 18 }, (_, i) => {
  const lm = LANDMARKS[(i * 2 + 3) % LANDMARKS.length];
  return { x: lm.x + 90, y: lm.y + 70, tx: lm.x, ty: lm.y, home: lm,
           hue: ["#a03d2d", "#3f6b6b", "#6b4a7a", "#8a5a3b"][i % 4], t: i * 1.7 };
});

// --- procedural WebAudio: pickup chirp, delivery bell, splash, drown rumble ---
let AC = null;
function tone(freq, dur, type = "sine", vol = 0.12, slide = 0) {
  if (muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), gn = AC.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), AC.currentTime + dur);
    gn.gain.setValueAtTime(vol, AC.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(gn).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* audio is garnish; never break the game for it */ }
}
const sfx = {
  pickup: () => { tone(660, 0.12); setTimeout(() => tone(880, 0.14), 90); },
  deliver: () => { tone(523, 0.5, "triangle", 0.16); setTimeout(() => tone(784, 0.6, "triangle", 0.14), 140); },
  drown: () => tone(140, 0.9, "sawtooth", 0.05, -70),
  splash: () => tone(300 + Math.random() * 120, 0.16, "sine", 0.04, -160),
  bell: () => tone(1175, 0.7, "sine", 0.07),
  board: () => tone(392, 0.15, "triangle", 0.1),
  deny: () => tone(196, 0.2, "square", 0.05),
};

function say(msg, secs = 4) { g.message = msg; g.messageT = secs; statusEl.textContent = msg; }

function startGame() {
  if (g.state === "title" || g.state === "win" || g.state === "lose") {
    const keepSeed = g.seed; g = newGame(keepSeed);
  }
  g.state = "play";
  if (!g.active) acceptCommission(g, g.commissions.find(c => c.status === "open").id);
  const o = objective(g);
  say(`Commission pinned: fetch the ${g.active.cargo} from ${LANDMARKS[g.active.from].name}.`, 5);
  g.waypoint = { x: o.x, y: o.y };
}

// Interact (E): pickup / deliver at the objective landmark, else board or leave.
function interact() {
  if (g.state !== "play") return;
  const o = objective(g);
  if (o && dist(g.player.x, g.player.y, o.x, o.y) < 100) {
    if (!g.carrying) {
      g.carrying = true; sfx.pickup();
      say(`Loaded the ${g.active.cargo}. Deliver to ${LANDMARKS[g.active.to].name} — and mind the tide it raises.`, 5);
      g.waypoint = { x: LANDMARKS[g.active.to].x, y: LANDMARKS[g.active.to].y };
      return;
    }
    const r = completeDelivery(g);
    if (r) {
      sfx.deliver(); bellT = 1;
      if (r.newlyDrowned.length) setTimeout(() => sfx.drown(), 350);
      say(r.newlyDrowned.length
        ? `Paid ${r.earned} coin. The river rises to tide ${r.tide} — ${r.newlyDrowned.join(" and ")} just drowned. Route home differently.`
        : `Paid ${r.earned} coin. The river rises to tide ${r.tide}.`, 6);
      if (g.state === "play" && !g.active) boardOpen = true;
      return;
    }
  }
  const r = boardOrLeave(g);
  if (r.action === "boarded") { sfx.board(); say(`Aboard ${r.vessel.name} — draft ${r.vessel.draft}. E to step off.`, 4); }
  else if (r.action === "left") say(`Stepped off ${r.vessel.name} onto dry ground.`, 3);
  else if (r.action === "locked") { sfx.deny(); say(`${r.vessel.name} unlocks after ${r.vessel.unlock} deliveries (you have ${g.deliveries}).`, 4); }
  else if (r.action === "stuck") { sfx.deny(); say("No dry ground beside the hull — sail to a bank or a landmark apron first.", 4); }
  else say("Nothing to do here. E works at docks, carts and the glowing objective.", 3);
}

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  if (k === "enter") { if (g.state !== "play") startGame(); }
  else if (k === "e") interact();
  else if (k === "m") { g.state = g.state === "map" ? "play" : (g.state === "play" ? "map" : g.state); }
  else if (k === "b") boardOpen = !boardOpen;
  else if (k === "p") { g.state = g.state === "pause" ? "play" : (g.state === "play" ? "pause" : g.state); }
  else if (k === "n") { muted = !muted; say(muted ? "Sound off." : "Sound on.", 2); }
  else if (k === "r") { g = newGame(SEED); startGame(); }
  else if (["1", "2", "3", "4", "5"].includes(k) && boardOpen) acceptFromBoard(Number(k) - 1);
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

function openBoard() { return g.commissions.filter(c => c.status === "open").slice(0, 5); }
function acceptFromBoard(i) {
  const c = openBoard()[i];
  if (!c) return;
  if (g.active) { say("Finish the pinned commission first — the ledger allows one at a time.", 3); return; }
  acceptCommission(g, c.id); boardOpen = false;
  g.waypoint = { x: LANDMARKS[c.from].x, y: LANDMARKS[c.from].y };
  say(`Pinned: ${c.cargo}, ${LANDMARKS[c.from].name} → ${LANDMARKS[c.to].name}, ${c.pay} coin.`, 4);
}

canvas.addEventListener("pointerdown", (e) => {
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * W / r.width, my = (e.clientY - r.top) * H / r.height;
  for (const b of buttons) {
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) { b.fn(); return; }
  }
  if (g.state === "title" || g.state === "win" || g.state === "lose") { startGame(); return; }
  if (g.state !== "play") return;
  // click sets the route waypoint in world space
  const scale = viewScale();
  g.waypoint = { x: cam.x + (mx - W / 2) / scale, y: cam.y + (my - H / 2) / scale };
  say(`Route set — ${Math.round(dist(g.player.x, g.player.y, g.waypoint.x, g.waypoint.y))} paces.`, 2);
});

function viewScale() { return Math.min(W / 1500, H / 940); }
const sx = (x) => W / 2 + (x - cam.x) * viewScale();
const sy = (y) => H / 2 + (y - cam.y) * viewScale();

// --- world rendering -------------------------------------------------------
function rr(x, y, w, h, r) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}
function text(str, x, y, size, color, align = "left", weight = "bold") {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function label(str, x, y, size, fg = "#fff8e7") {
  ctx.font = `bold ${size}px Georgia, serif`;
  const w = ctx.measureText(str).width + 14;
  ctx.fillStyle = "rgba(38,32,24,0.78)"; rr(x - w / 2, y - size * 0.85, w, size * 1.7, 6); ctx.fill();
  text(str, x, y + 1, size, fg, "center");
}

function drawDistricts(t) {
  const dw = WORLD.w / 3, dh = WORLD.h / 3, s = viewScale();
  for (const d of DISTRICTS) {
    const x = sx(d.col * dw), y = sy(d.row * dh);
    ctx.fillStyle = d.color; ctx.fillRect(x, y, dw * s + 2, dh * s + 2);
    // pattern speckle, deterministic per district
    const pr = rng(d.col * 17 + d.row * 101 + 3);
    ctx.fillStyle = "rgba(90,70,40,0.16)";
    for (let i = 0; i < 90; i++) {
      const px = x + pr() * dw * s, py = y + pr() * dh * s;
      if (d.pattern === "reed" || d.pattern === "eel") ctx.fillRect(px, py, 2, 9 * s + 3);
      else if (d.pattern === "pan") { ctx.strokeStyle = "rgba(120,100,60,0.25)"; ctx.strokeRect(px, py, 26 * s, 16 * s); }
      else ctx.beginPath(), ctx.arc(px, py, 2.4, 0, 7), ctx.fill();
    }
    ctx.strokeStyle = "rgba(70,55,35,0.35)"; ctx.lineWidth = 2;
    ctx.strokeRect(x, y, dw * s, dh * s);
  }
  // flood water over low ground: sampled grid, animated wave edge
  const step = 56;
  for (let wx = step / 2; wx < WORLD.w; wx += step) {
    for (let wy = step / 2; wy < WORLD.h; wy += step) {
      if (Math.abs(wx - cam.x) > W / viewScale() / 2 + 90) continue;
      if (Math.abs(wy - cam.y) > H / viewScale() / 2 + 90) continue;
      if (!isFlooded(wx, wy, g.tide)) continue;
      const depth = Math.min(1, (g.tide - groundHeight(wx, wy) + 1) / 3);
      ctx.fillStyle = `rgba(46,110,150,${0.34 + depth * 0.3})`;
      ctx.fillRect(sx(wx - step / 2), sy(wy - step / 2), step * s + 1, step * s + 1);
      ctx.strokeStyle = "rgba(220,245,255,0.35)"; ctx.lineWidth = 1.4;
      const wyv = sy(wy) + Math.sin(t * 1.6 + wx / 90) * 3;
      ctx.beginPath(); ctx.moveTo(sx(wx - 16), wyv); ctx.lineTo(sx(wx + 16), wyv); ctx.stroke();
    }
  }
}

function drawChannels(t) {
  const s = viewScale();
  for (const c of CHANNELS) {
    const dry = g.tide < c.sill;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = dry ? "rgba(150,125,85,0.55)" : "#2e6e96";
    ctx.lineWidth = c.width * s;
    ctx.beginPath();
    c.pts.forEach(([x, y], i) => i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)));
    ctx.stroke();
    if (!dry) {
      ctx.strokeStyle = "rgba(190,230,250,0.5)"; ctx.lineWidth = 2;
      ctx.setLineDash([14, 22]); ctx.lineDashOffset = -t * 26;
      ctx.stroke(); ctx.setLineDash([]);
    }
    const mid = c.pts[Math.floor(c.pts.length / 2)];
    label(dry ? `${c.name} — mud until tide ${c.sill}` : c.name, sx(mid[0]), sy(mid[1]), 13, "#dff2ff");
  }
}

function drawRoads() {
  const s = viewScale();
  for (const r of ROADS) {
    const A = LANDMARKS[r.a], B = LANDMARKS[r.b];
    const drowned = g.tide >= r.drownsAt;
    ctx.lineCap = "round";
    ctx.strokeStyle = drowned ? "rgba(46,110,150,0.85)" : (r.drownsAt >= 8 ? "#c9a86a" : "#e3d3a8");
    ctx.lineWidth = 34 * s;
    ctx.beginPath(); ctx.moveTo(sx(A.x), sy(A.y)); ctx.lineTo(sx(B.x), sy(B.y)); ctx.stroke();
    ctx.strokeStyle = drowned ? "rgba(220,245,255,0.8)" : "rgba(110,85,45,0.75)";
    ctx.lineWidth = 2.4; ctx.setLineDash(drowned ? [4, 10] : [16, 12]);
    ctx.beginPath(); ctx.moveTo(sx(A.x), sy(A.y)); ctx.lineTo(sx(B.x), sy(B.y)); ctx.stroke();
    ctx.setLineDash([]);
    const mx = sx((A.x + B.x) / 2), my = sy((A.y + B.y) / 2);
    if (mx > -80 && mx < W + 80 && my > 60 && my < H - 40) {
      label(drowned ? `${r.name} — DROWNED` : `${r.name} · drowns at tide ${r.drownsAt > 7 ? "never" : r.drownsAt}`,
            mx, my, 12.5, drowned ? "#bfe6ff" : "#ffe9b8");
    }
  }
}

function drawScatter() {
  const s = viewScale();
  for (const it of SCATTER) {
    const x = sx(it.x), y = sy(it.y);
    if (x < -30 || x > W + 30 || y < -30 || y > H + 30) continue;
    const flooded = isFlooded(it.x, it.y, g.tide);
    if (it.kind === "reed") {
      ctx.strokeStyle = flooded ? "#4a7a52" : "#7a9a52"; ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + i * 4, y); ctx.lineTo(x + i * 6, y - 16 * it.s); ctx.stroke(); }
    } else if (it.kind === "lantern") {
      ctx.fillStyle = "#5a4632"; ctx.fillRect(x - 1.5, y - 20 * it.s, 3, 20 * it.s);
      ctx.fillStyle = g.tide >= 5 ? "#ffd76a" : "#f2c14e";
      ctx.beginPath(); ctx.arc(x, y - 24 * it.s, 5.5, 0, 7); ctx.fill();
    } else if (it.kind === "net") {
      ctx.strokeStyle = "rgba(90,80,60,0.6)"; ctx.lineWidth = 1.2;
      ctx.strokeRect(x - 13 * it.s, y - 9 * it.s, 26 * it.s, 18 * it.s);
      ctx.beginPath(); ctx.moveTo(x - 13 * it.s, y); ctx.lineTo(x + 13 * it.s, y); ctx.stroke();
    } else if (it.kind === "stall") {
      ctx.fillStyle = "#a03d2d"; ctx.fillRect(x - 15 * it.s, y - 12 * it.s, 30 * it.s, 8);
      ctx.fillStyle = "#7a5a3b"; ctx.fillRect(x - 12 * it.s, y - 4, 24 * it.s, 12 * it.s);
    } else {
      ctx.fillStyle = "#6b5138"; ctx.fillRect(x - 2, y - 14 * it.s, 4, 14 * it.s);
    }
  }
}

function drawLandmark(lm, t) {
  const x = sx(lm.x), y = sy(lm.y), s = viewScale();
  if (x < -160 || x > W + 160 || y < -160 || y > H + 160) return;
  const d = DISTRICTS[lm.district];
  const o = objective(g);
  const isObj = o && o.landmark.id === lm.id;
  // stilt apron: always dry, always reachable
  ctx.fillStyle = "rgba(160,125,80,0.85)";
  ctx.beginPath(); ctx.ellipse(x, y + 16 * s, 58 * s, 30 * s, 0, 0, 7); ctx.fill();
  if (isObj) {
    const pulse = 66 + Math.sin(t * 4) * 8;
    ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(x, y + 14 * s, pulse * s, pulse * 0.55 * s, 0, 0, 7); ctx.stroke();
    text("▼", x, y - 92 * s - Math.abs(Math.sin(t * 3)) * 10, 30, "#ffd76a", "center");
  }
  // building body + roof, shape varies by kind
  const bw = 64 * s, bh = (lm.kind === "tower" || lm.kind === "beacon" ? 92 : 52) * s;
  ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.fillRect(x - bw / 2 + 5, y - bh + 8, bw, bh);
  ctx.fillStyle = "#f4ead2"; ctx.fillRect(x - bw / 2, y - bh, bw, bh);
  ctx.fillStyle = d.roof;
  ctx.beginPath(); ctx.moveTo(x - bw / 2 - 8, y - bh); ctx.lineTo(x, y - bh - 30 * s); ctx.lineTo(x + bw / 2 + 8, y - bh); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#4a3826"; ctx.fillRect(x - 8 * s, y - 30 * s, 16 * s, 30 * s);
  ctx.fillStyle = g.tide >= 4 ? "#ffd76a" : "#7a94a8";
  ctx.fillRect(x - bw / 2 + 8, y - bh + 12, 12 * s, 12 * s);
  ctx.fillRect(x + bw / 2 - 8 - 12 * s, y - bh + 12, 12 * s, 12 * s);
  if (lm.kind === "bell" || lm.kind === "tower") {
    ctx.fillStyle = "#d9a441"; ctx.beginPath(); ctx.arc(x, y - bh - 14 * s, 9 * s, 0, 7); ctx.fill();
  }
  if (lm.kind === "crane") {
    ctx.strokeStyle = "#5a4632"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x + 20 * s, y); ctx.lineTo(x + 20 * s, y - 110 * s); ctx.lineTo(x + 84 * s, y - 110 * s); ctx.stroke();
  }
  label(`${g.visited.has(lm.id) ? "✓ " : ""}${lm.name}`, x, y + 44 * s, 15);
  text(d.name.toUpperCase(), x, y + 66 * s, 10.5, "rgba(60,48,30,0.85)", "center");
}

function drawVesselShape(v, x, y, s, aboard) {
  ctx.save(); ctx.translate(x, y);
  if (v.type === "cart") {
    ctx.fillStyle = "#8a5a3b"; rr(-30 * s, -16 * s, 60 * s, 30 * s, 5); ctx.fill();
    ctx.fillStyle = "#c9a86a"; rr(-24 * s, -26 * s, 48 * s, 16 * s, 5); ctx.fill();
    ctx.fillStyle = "#3a2c1c";
    for (const wx of [-20, 20]) { ctx.beginPath(); ctx.arc(wx * s, 18 * s, 10 * s, 0, 7); ctx.fill(); }
  } else {
    ctx.fillStyle = v.type === "deep" ? "#5a4632" : "#7a4a2d";
    ctx.beginPath();
    ctx.moveTo(-44 * s, 0); ctx.lineTo(-30 * s, 16 * s); ctx.lineTo(32 * s, 16 * s);
    ctx.lineTo(48 * s, -4 * s); ctx.lineTo(30 * s, -12 * s); ctx.lineTo(-32 * s, -12 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#f4ead2";
    ctx.beginPath(); ctx.moveTo(0, -12 * s); ctx.lineTo(0, -58 * s); ctx.lineTo(30 * s, -14 * s); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#4a3826"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -12 * s); ctx.lineTo(0, -60 * s); ctx.stroke();
  }
  ctx.restore();
  const locked = !vesselUnlocked(g, v);
  label(aboard ? `${v.name} · draft ${v.draft}` : locked ? `${v.name} · unlocks at ${v.unlock} deliveries` : `${v.name} · E to board`,
        x, y + 52 * s, 13, locked ? "#cbb" : "#fff8e7");
}

function drawPerson(x, y, s, coat, face, moving, t, carrying) {
  const bob = moving ? Math.abs(Math.sin(t * 10)) * 4 : 0;
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath(); ctx.ellipse(x, y + 4, 15 * s, 6 * s, 0, 0, 7); ctx.fill();
  ctx.fillStyle = coat; rr(x - 11 * s, y - 34 * s - bob, 22 * s, 32 * s, 8 * s); ctx.fill();
  ctx.fillStyle = "#e8b98a"; ctx.beginPath(); ctx.arc(x, y - 44 * s - bob, 10 * s, 0, 7); ctx.fill();
  ctx.fillStyle = "#d9a441"; // ledger-keeper's wide hat
  ctx.beginPath(); ctx.ellipse(x, y - 52 * s - bob, 19 * s, 6 * s, 0, 0, 7); ctx.fill();
  ctx.fillRect(x - 9 * s, y - 64 * s - bob, 18 * s, 12 * s);
  if (carrying) {
    ctx.fillStyle = "#a03d2d"; rr(x + face * 14 * s - 9 * s, y - 40 * s - bob, 18 * s, 15 * s, 3); ctx.fill();
    text("§", x + face * 14 * s, y - 32 * s - bob, 13, "#ffe9b8", "center");
  }
}

function drawRoute(t) {
  const p = g.player, s = viewScale();
  const target = g.waypoint || (objective(g) && { x: objective(g).x, y: objective(g).y });
  if (!target || g.state === "title") return;
  ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 4; ctx.setLineDash([16, 12]);
  ctx.lineDashOffset = -t * 40;
  ctx.beginPath(); ctx.moveTo(sx(p.x), sy(p.y)); ctx.lineTo(sx(target.x), sy(target.y)); ctx.stroke();
  ctx.setLineDash([]);
  const d = Math.round(dist(p.x, p.y, target.x, target.y));
  const mx = sx((p.x + target.x) / 2), my = sy((p.y + target.y) / 2);
  label(`ROUTE ${d} paces`, mx, my - 16, 14, "#ffd76a");
  ctx.fillStyle = "#a03d2d";
  ctx.beginPath(); ctx.moveTo(sx(target.x), sy(target.y) - 44); ctx.lineTo(sx(target.x) + 26, sy(target.y) - 34);
  ctx.lineTo(sx(target.x), sy(target.y) - 24); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#4a3826"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx(target.x), sy(target.y)); ctx.lineTo(sx(target.x), sy(target.y) - 46); ctx.stroke();
}

// --- HUD, minimap, map/ledger, board --------------------------------------
function panel(x, y, w, h, fill = "rgba(34,28,20,0.88)") {
  ctx.fillStyle = fill; rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = "rgba(217,164,65,0.75)"; ctx.lineWidth = 2; ctx.stroke();
}
function button(x, y, w, h, labelText, fn) {
  ctx.fillStyle = "rgba(58,46,32,0.92)"; rr(x, y, w, h, 9); ctx.fill();
  ctx.strokeStyle = "#d9a441"; ctx.lineWidth = 2; ctx.stroke();
  text(labelText, x + w / 2, y + h / 2 + 1, 16, "#ffe9b8", "center");
  buttons.push({ x, y, w, h, label: labelText, fn });
}

function drawMinimap(x, y, w, h, big = false) {
  panel(x - 8, y - 30, w + 16, h + 40);
  text(big ? "DELTA MAP — blue is under water at this tide" : "DELTA MAP · M for ledger", x + w / 2, y - 14, big ? 17 : 14, "#ffe9b8", "center");
  const mx = (wx) => x + wx / WORLD.w * w, my = (wy) => y + wy / WORLD.h * h;
  for (const d of DISTRICTS) {
    ctx.fillStyle = d.color;
    ctx.fillRect(mx(d.col * WORLD.w / 3), my(d.row * WORLD.h / 3), w / 3, h / 3);
  }
  // flooded wash on the map itself, so the drowning is legible at a glance
  for (let wx = 60; wx < WORLD.w; wx += 120) for (let wy = 60; wy < WORLD.h; wy += 120) {
    if (isFlooded(wx, wy, g.tide)) {
      ctx.fillStyle = "rgba(46,110,150,0.55)";
      ctx.fillRect(mx(wx - 60), my(wy - 60), 120 / WORLD.w * w, 120 / WORLD.h * h);
    }
  }
  for (const c of CHANNELS) {
    ctx.strokeStyle = g.tide < c.sill ? "rgba(150,125,85,0.7)" : "#1f5a80";
    ctx.lineWidth = Math.max(3, c.width / WORLD.w * w); ctx.lineCap = "round";
    ctx.beginPath(); c.pts.forEach(([px, py], i) => i ? ctx.lineTo(mx(px), my(py)) : ctx.moveTo(mx(px), my(py))); ctx.stroke();
  }
  for (const r of ROADS) {
    const A = LANDMARKS[r.a], B = LANDMARKS[r.b], drowned = g.tide >= r.drownsAt;
    ctx.strokeStyle = drowned ? "#7fc4e8" : "#8a6a35"; ctx.lineWidth = big ? 3 : 2;
    ctx.setLineDash(drowned ? [3, 4] : []);
    ctx.beginPath(); ctx.moveTo(mx(A.x), my(A.y)); ctx.lineTo(mx(B.x), my(B.y)); ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const lm of LANDMARKS) {
    ctx.fillStyle = g.visited.has(lm.id) ? "#3f7a3a" : "#5a4632";
    ctx.beginPath(); ctx.arc(mx(lm.x), my(lm.y), big ? 5 : 3.4, 0, 7); ctx.fill();
    if (big) {
      const flip = mx(lm.x) > x + w - 170;
      text(lm.name, mx(lm.x) + (flip ? -8 : 8), my(lm.y), 12.5, "#2c2418", flip ? "right" : "left");
    }
  }
  for (const d of DISTRICTS) {
    text(d.name.toUpperCase(), mx((d.col + 0.5) * WORLD.w / 3), my(d.row * WORLD.h / 3) + 16,
         big ? 15 : 8.6, "rgba(44,36,24,0.9)", "center");
  }
  const o = objective(g);
  if (o) {
    ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 3.4; ctx.setLineDash([7, 6]);
    ctx.beginPath(); ctx.moveTo(mx(g.player.x), my(g.player.y)); ctx.lineTo(mx(o.x), my(o.y)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#a03d2d"; ctx.beginPath(); ctx.arc(mx(o.x), my(o.y), 7, 0, 7); ctx.fill();
    text("★", mx(o.x), my(o.y) + 1, 13, "#ffe9b8", "center");
  }
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "#a03d2d"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(mx(g.player.x), my(g.player.y), 7, 0, 7); ctx.fill(); ctx.stroke();
  text("YOU", mx(g.player.x), my(g.player.y) - 15, 12, "#a03d2d", "center");
}

function drawHUD(t) {
  buttons.length = 0;
  // top bar: title, tide gauge, day clock, coin
  panel(10, 10, W - 20, 74);
  text("TIDELEDGER", 26, 34, 30, "#ffd76a");
  text("every delivery raises the river that drowns your road home", 26, 62, 14.5, "#e8dcc0", "left", "normal");
  const gx = 470;
  text(`TIDE ${g.tide}/7 · ${TIDES[g.tide - 1].name}`, gx, 30, 19, "#bfe6ff");
  for (let i = 1; i <= 7; i++) {
    ctx.fillStyle = i <= g.tide ? "#2e8ec4" : "rgba(255,255,255,0.16)";
    rr(gx + (i - 1) * 44, 44, 38, 20, 5); ctx.fill();
    text(String(i), gx + (i - 1) * 44 + 19, 55, 14, i <= g.tide ? "#fff" : "#cbb", "center");
  }
  const next = nextRoadToDrown(g.tide);
  const mm = String(Math.floor(g.clock / 60)), ss = String(Math.floor(g.clock % 60)).padStart(2, "0");
  text(`DAY ${mm}:${ss}`, W - 330, 32, 20, g.clock < 60 ? "#ff9e7d" : "#ffe9b8", "right");
  text(`deliveries ${g.deliveries}/${DELIVERIES_TO_WIN} · coin ${g.pay} · score ${score(g)}`, W - 330, 60, 15.5, "#e8dcc0", "right");

  // task banner, always visible
  panel(10, 94, 560, 58, "rgba(90,40,28,0.9)");
  if (g.active) {
    const c = g.active;
    text(g.carrying ? `DELIVER: ${c.cargo}` : `FETCH: ${c.cargo}`, 26, 114, 19, "#ffd76a");
    text(`${LANDMARKS[c.from].name} → ${LANDMARKS[c.to].name} · pays ${c.pay} coin · deadline tide ${c.deadlineTide} · then the river rises`,
         26, 138, 14.5, "#ffe9d6", "left", "normal");
  } else {
    text("NO COMMISSION PINNED — press B for the board", 26, 114, 18, "#ffd76a");
    text("48 commissions in the ledger · 12 deliveries win the day", 26, 138, 14.5, "#ffe9d6", "left", "normal");
  }
  const here = districtAt(g.player.x, g.player.y);
  const aboard = g.player.vessel >= 0 ? g.vessels[g.player.vessel] : null;
  panel(10, 160, 560, 40);
  text(`${here.name} · visited ${g.visited.size}/36${aboard ? ` · aboard ${aboard.name}` : " · on foot"}`,
       26, 181, 15.5, "#e8dcc0");
  panel(10, 206, 560, 36, "rgba(70,44,20,0.9)");
  text(next ? `⚠ next road to drown: ${next.name} at tide ${next.drownsAt}` : "⚠ only the high causeways remain dry",
       26, 225, 15.5, "#ffb98a");

  drawMinimap(W - 312, 118, 292, 219);

  if (g.messageT > 0 && g.message) {
    panel(W / 2 - 430, H - 118, 860, 44, "rgba(34,28,20,0.92)");
    text(g.message, W / 2, H - 95, 16.5, "#fff3d6", "center");
  }
  // controls + clickable buttons
  panel(10, H - 62, W - 20, 52);
  text("WASD/arrows walk or sail · click = route · E fetch/deliver/board · B board · M map+ledger · P pause · N sound · R restart",
       26, H - 36, 15.5, "#e8dcc0");
  button(W - 470, H - 56, 104, 40, "E · ACT", () => interact());
  button(W - 356, H - 56, 104, 40, "B · BOARD", () => boardOpen = !boardOpen);
  button(W - 242, H - 56, 104, 40, "M · MAP", () => g.state = g.state === "map" ? "play" : "map");
  button(W - 128, H - 56, 104, 40, muted ? "N · MUTED" : "N · SOUND", () => muted = !muted);
}

function drawBoard() {
  const bw = 760, bh = 430, x = W / 2 - bw / 2, y = H / 2 - bh / 2;
  panel(x, y, bw, bh, "rgba(40,32,22,0.96)");
  text("COMMISSION BOARD — 48 in the ledger, five pinned up", W / 2, y + 38, 23, "#ffd76a", "center");
  text("press 1–5 or click · one at a time · each delivery raises the tide one step", W / 2, y + 66, 15, "#e8dcc0", "center", "normal");
  openBoard().forEach((c, i) => {
    const ry = y + 92 + i * 62;
    ctx.fillStyle = i % 2 ? "rgba(255,255,255,0.05)" : "rgba(255,215,106,0.08)";
    rr(x + 22, ry, bw - 44, 54, 9); ctx.fill();
    text(`${i + 1}. ${c.cargo}`, x + 40, ry + 18, 18, "#ffe9b8");
    text(`${LANDMARKS[c.from].name} → ${LANDMARKS[c.to].name} · ${c.pay} coin · deadline tide ${c.deadlineTide}`,
         x + 40, ry + 40, 14.5, "#d8cdb2", "left", "normal");
    buttons.push({ x: x + 22, y: ry, w: bw - 44, h: 54, label: "accept", fn: () => acceptFromBoard(i) });
  });
  text(`done ${g.commissions.filter(c => c.status === "done").length}/48 · B closes`, W / 2, y + bh - 22, 14.5, "#cbb", "center");
}

function drawMapLedger() {
  ctx.fillStyle = "rgba(24,20,14,0.82)"; ctx.fillRect(0, 0, W, H);
  drawMinimap(36, 74, 700, 525, true);
  const x = 772, y = 44, w = W - x - 24;
  panel(x, y, w, H - 88, "rgba(40,32,22,0.96)");
  text("LANDMARK LEDGER", x + w / 2, y + 30, 21, "#ffd76a", "center");
  text(`${g.visited.size}/36 visited · ✓ = walked or sailed there`, x + w / 2, y + 54, 13.5, "#e8dcc0", "center", "normal");
  LANDMARKS.forEach((lm, i) => {
    const col = i < 18 ? 0 : 1, row = i % 18;
    const lx = x + 18 + col * (w / 2), ly = y + 82 + row * 20.5;
    text(`${g.visited.has(lm.id) ? "✓" : "·"} ${lm.name}`, lx, ly, 13.5,
         g.visited.has(lm.id) ? "#a8e0a0" : "#d8cdb2");
  });
  const cy = y + 82 + 18 * 20.5 + 12;
  text("VESSELS (12)", x + 18, cy, 15, "#ffd76a");
  VESSELS.forEach((v, i) => {
    const col = i < 6 ? 0 : 1, row = i % 6;
    text(`${g.deliveries >= v.unlock ? "⚓" : "🔒"} ${v.name}`, x + 18 + col * (w / 2), cy + 22 + row * 19, 12.5, "#d8cdb2");
  });
  text("M closes · blue roads are drowned · gold roads never drown", x + w / 2, H - 62, 13.5, "#cbb", "center");
}

function drawTitle() {
  ctx.fillStyle = "rgba(24,20,14,0.55)"; ctx.fillRect(0, 0, W, H);
  const bw = 980, bh = 470, x = W / 2 - bw / 2, y = H / 2 - bh / 2;
  panel(x, y, bw, bh, "rgba(40,32,22,0.96)");
  text("TIDELEDGER", W / 2, y + 62, 58, "#ffd76a", "center");
  text("every delivery raises the river that drowns your road home", W / 2, y + 108, 21, "#bfe6ff", "center", "normal");
  const lines = [
    "9 districts · 36 landmarks · 48 commissions · 12 vessels · 7 tides",
    "Fetch cargo, deliver it, get paid — and the river rises one step because you did.",
    "Low roads drown in order. Carts need dry causeways, skiffs cross flooded roads,",
    "barges need channels, and two side cuts only float at high tide.",
    "Complete 12 deliveries before the day clock ends. The ledger remembers every road.",
    "",
    "WASD/arrows move · click sets route · E fetch/deliver/board · B board · M map",
  ];
  lines.forEach((l, i) => text(l, W / 2, y + 156 + i * 32, i === 0 ? 20 : 17.5, i === 0 ? "#ffe9b8" : "#e8dcc0", "center", i === 0 ? "bold" : "normal"));
  button(W / 2 - 170, y + bh - 78, 340, 54, "ENTER · OPEN THE LEDGER", () => startGame());
}

function drawEnd(win) {
  ctx.fillStyle = "rgba(24,20,14,0.66)"; ctx.fillRect(0, 0, W, H);
  const bw = 860, bh = 440, x = W / 2 - bw / 2, y = H / 2 - bh / 2;
  panel(x, y, bw, bh, "rgba(40,32,22,0.97)");
  text(win ? "THE LEDGER BALANCES" : "THE DAY DROWNS", W / 2, y + 60, 44, win ? "#a8e0a0" : "#ff9e7d", "center");
  const lines = [
    win ? "Twelve deliveries made, and the river took its toll in roads." : "The clock ran out with the delta under water.",
    `deliveries ${g.deliveries}/${DELIVERIES_TO_WIN} · coin earned ${g.pay}`,
    `landmarks visited ${g.visited.size}/36 · final tide ${g.tide}/7 (${TIDES[g.tide - 1].name})`,
    `SCORE ${score(g)}  (coin + 5 per landmark)`,
    "",
    "Every road you used is written down. So is every one the river kept.",
  ];
  lines.forEach((l, i) => text(l, W / 2, y + 126 + i * 36, i === 3 ? 26 : 18, i === 3 ? "#ffd76a" : "#e8dcc0", "center", i === 3 ? "bold" : "normal"));
  button(W / 2 - 150, y + bh - 76, 300, 52, "ENTER · NEW DAY", () => startGame());
}

// --- update + render loop --------------------------------------------------
function update(dt, t) {
  if (g.messageT > 0) g.messageT -= dt;
  if (g.state !== "play") return;
  tickClock(g, dt);
  let dx = 0, dy = 0;
  if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
  if (keys.has("d") || keys.has("arrowright")) dx += 1;
  if (keys.has("w") || keys.has("arrowup")) dy -= 1;
  if (keys.has("s") || keys.has("arrowdown")) dy += 1;
  g.player.moving = false;
  if (dx || dy) {
    const wasFlooded = isFlooded(g.player.x, g.player.y, g.tide);
    movePlayer(g, dx, dy, dt);
    if (g.player.moving && wasFlooded && g.player.vessel >= 0) {
      splashT -= dt; if (splashT <= 0) { sfx.splash(); splashT = 0.45; }
    }
  }
  markVisited(g);
  // NPCs amble between their landmark apron and the shore
  for (const n of NPCS) {
    n.t -= dt;
    if (n.t <= 0) {
      n.tx = n.home.x + (Math.sin(n.home.id * 7.3 + t) * 150);
      n.ty = n.home.y + (Math.cos(n.home.id * 5.1 + t) * 110);
      n.t = 3 + (n.home.id % 4);
    }
    const d = dist(n.x, n.y, n.tx, n.ty);
    if (d > 8) { n.x += (n.tx - n.x) / d * 42 * dt; n.y += (n.ty - n.y) / d * 42 * dt; }
  }
  // camera eases after the player, clamped to the delta
  cam.x += (g.player.x - cam.x) * Math.min(1, dt * 5);
  cam.y += (g.player.y - cam.y) * Math.min(1, dt * 5);
  // clamp loosely so edge districts can sit centre-frame, past the HUD panels
  cam.x = Math.max(300, Math.min(WORLD.w - 300, cam.x));
  cam.y = Math.max(240, Math.min(WORLD.h - 240, cam.y));
}

function render(t) {
  // day light shifts as the tide climbs: dawn gold to dusk ember
  ctx.fillStyle = TIDES[g.tide - 1].light; ctx.fillRect(0, 0, W, H);
  drawDistricts(t);
  drawChannels(t);
  drawRoads();
  drawScatter();
  // district name labels on the world itself
  for (const d of DISTRICTS) {
    const x = sx((d.col + 0.5) * WORLD.w / 3), y = sy(d.row * WORLD.h / 3 + 54);
    if (x > -200 && x < W + 200 && y > 90 && y < H - 60) label(d.name.toUpperCase(), x, y, 19, "#ffe9b8");
  }
  for (const lm of LANDMARKS) drawLandmark(lm, t);
  const s = viewScale();
  for (const v of g.vessels) {
    if (!v.aboard) drawVesselShape(v, sx(v.x), sy(v.y), s, false);
  }
  for (const n of NPCS) drawPerson(sx(n.x), sy(n.y), s * 0.92, n.hue, 1, true, t + n.home.id, false);
  drawRoute(t);
  const p = g.player;
  if (p.vessel >= 0) drawVesselShape(g.vessels[p.vessel], sx(p.x), sy(p.y), s, true);
  drawPerson(sx(p.x), sy(p.y) - (p.vessel >= 0 ? 14 : 0), s, "#a03d2d", p.face, p.moving, t, g.carrying);
  label(g.carrying ? `YOU · carrying ${g.active.cargo}` : "YOU · ledger keeper", sx(p.x), sy(p.y) + (p.vessel >= 0 ? 92 : 34), 14, "#ffd76a");
  // dusk wash at high tide
  if (g.tide >= 5) { ctx.fillStyle = `rgba(120,50,60,${(g.tide - 4) * 0.05})`; ctx.fillRect(0, 0, W, H); }

  drawHUD(t);
  if (boardOpen && g.state === "play") drawBoard();
  if (g.state === "map") drawMapLedger();
  if (g.state === "pause") {
    ctx.fillStyle = "rgba(24,20,14,0.6)"; ctx.fillRect(0, 0, W, H);
    panel(W / 2 - 260, H / 2 - 90, 520, 180);
    text("PAUSED — the river waits", W / 2, H / 2 - 24, 30, "#ffd76a", "center");
    text("P to resume · the tide does not rise while you rest", W / 2, H / 2 + 24, 16, "#e8dcc0", "center", "normal");
  }
  if (g.state === "title") drawTitle();
  if (g.state === "win") drawEnd(true);
  if (g.state === "lose") drawEnd(false);
}

// Deterministic screenshot states (?shot=map|foot|boat|ledger): real game state,
// posed so each frame proves a system — route, task, tide, vessel, ledger.
function poseShot() {
  if (!SHOT) return;
  startGame();
  if (SHOT === "map") {
    // tide 4: shore roads already drowned; carrying cargo across the delta
    g.tide = 4; g.deliveries = 3; g.pay = 148; g.clock = 318;
    g.carrying = true;
    g.player.x = 1560; g.player.y = 880;
    g.waypoint = { x: 1050, y: 700 }; // plotted leg toward Brine Chapel, label in frame
    [16, 17, 13, 4, 5, 12].forEach(id => g.visited.add(id));
    say("Paid 52 coin. The river rises to tide 4 — Tar and Net Road just drowned. Route home differently.", 99);
  } else if (SHOT === "foot") {
    g.tide = 2; g.deliveries = 1; g.pay = 44; g.clock = 384;
    g.active.status = "open";
    g.active = g.commissions[5]; g.active.status = "active"; g.carrying = false;
    const lm = LANDMARKS[g.active.from];
    g.player.x = lm.x - 80; g.player.y = lm.y + 150;
    g.waypoint = { x: lm.x, y: lm.y };
    [16, 17, lm.id].forEach(id => g.visited.add(id));
    say(`On foot to ${lm.name} for the ${g.active.cargo} — E to load it.`, 99);
  } else if (SHOT === "boat") {
    // tide 5 aboard the skiff, crossing a flooded road that carts cannot use
    g.tide = 5; g.deliveries = 4; g.pay = 226; g.clock = 262; g.carrying = true;
    const v = g.vessels[0];
    const A = LANDMARKS[9], B = LANDMARKS[20]; // Tar and Net Road, drowned at 4
    g.player.x = (A.x + B.x) / 2; g.player.y = (A.y + B.y) / 2;
    v.x = g.player.x; v.y = g.player.y; v.aboard = true;
    g.player.vessel = 0; g.player.mode = "shallow";
    g.waypoint = { x: LANDMARKS[g.active.to].x, y: LANDMARKS[g.active.to].y };
    [16, 17, 9, 20, 21, 8, 4].forEach(id => g.visited.add(id));
    say("Aboard Mudskipper Skiff over the drowned Tar and Net Road — carts stop here, shallow hulls do not.", 99);
  } else if (SHOT === "ledger") {
    g.tide = 5; g.deliveries = 4; g.pay = 226; g.clock = 262; g.carrying = true;
    g.player.x = 1560; g.player.y = 880;
    [16, 17, 18, 13, 4, 5, 12, 8, 9, 20, 21, 24].forEach(id => g.visited.add(id));
    g.commissions.slice(1, 5).forEach(c => c.status = "done");
    g.state = "map";
  }
  cam.x = g.player.x; cam.y = g.player.y;
  statusEl.textContent = TITLE;
}
// Pose first (screenshot states), then let the day run.
poseShot();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(SHOT ? 0 : dt, now / 1000);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
