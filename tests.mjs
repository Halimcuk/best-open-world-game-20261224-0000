// TIDELEDGER tests: the title numbers are real tables, the tide twist actually
// flips passability, deliveries raise the river, both endings are reachable and
// the seed is deterministic. Run: node tests.mjs
import assert from "node:assert";
import { DISTRICTS, LANDMARKS, ROADS, TIDES, VESSELS, COMMISSION_COUNT } from "./game/src/data.js";
import { newGame, makeCommissions, acceptCommission, completeDelivery, tickClock,
         passable, isFlooded, channelAt, roadsDrownedAt, nextRoadToDrown, boardOrLeave, score } from "./game/src/sim.js";

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); console.log("ok -", msg); n++; };

// the five title numbers
ok(DISTRICTS.length === 9, "9 districts");
ok(LANDMARKS.length === 36, "36 landmarks");
ok(new Set(LANDMARKS.map(l => l.name)).size === 36, "landmark names unique");
ok(DISTRICTS.every((_, d) => LANDMARKS.filter(l => l.district === d).length === 4), "4 landmarks per district");
ok(COMMISSION_COUNT === 48 && makeCommissions(7).length === 48, "48 commissions");
ok(VESSELS.length === 12, "12 vessels");
ok(TIDES.length === 7, "7 tides");
ok(new Set(VESSELS.map(v => v.type)).size === 3, "shallow, deep and cart vessels all exist");

// deterministic seed
assert.deepStrictEqual(makeCommissions(7), makeCommissions(7));
ok(JSON.stringify(makeCommissions(7)) !== JSON.stringify(makeCommissions(8)), "seed fixes the board, other seeds differ");

// tide flooding flips passability on a named road: Tar and Net Road drowns at 4
const road = ROADS.find(r => r.name === "Tar and Net Road");
const A = LANDMARKS[road.a], B = LANDMARKS[road.b];
const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
ok(!isFlooded(mx, my, 3) && isFlooded(mx, my, 4), "Tar and Net Road dry at tide 3, drowned at tide 4");
ok(passable(mx, my, 3, "foot") && !passable(mx, my, 4, "foot"), "feet lose the road when it drowns");
ok(passable(mx, my, 3, "cart") && !passable(mx, my, 4, "cart"), "carts lose the road when it drowns");
ok(!passable(mx, my, 3, "shallow") && passable(mx, my, 4, "shallow"), "shallow hulls gain the road when it drowns");
ok(roadsDrownedAt(7).length > roadsDrownedAt(1).length, "more roads drowned at tide 7 than tide 1");
ok(ROADS.some(r => r.drownsAt === 8), "a high causeway ring never drowns");
ok(nextRoadToDrown(1).drownsAt === 2, "HUD can name the next road to drown");

// deep hulls need channels; side cuts need their sill tide
ok(passable(1300, 1180, 1, "deep"), "deep barge floats in the Main Channel at tide 1");
ok(!passable(mx, my, 7, "deep"), "deep barge cannot use a flooded road");
ok(!channelAt(800, 760, 3) && channelAt(800, 760, 4)?.name === "Pan Cut", "Pan Cut is mud until tide 4, water after");

// a delivery pays AND raises the tide: the causal twist, end to end
let g = newGame(7); g.state = "play";
ok(acceptCommission(g, g.commissions[0].id), "accept a commission");
g.carrying = true;
const tideBefore = g.tide, payBefore = g.pay;
const r = completeDelivery(g);
ok(r && g.tide === tideBefore + 1, "delivery raises the tide one step");
ok(g.pay > payBefore && g.deliveries === 1, "delivery pays coin and counts");
ok(score(g) === g.pay + g.visited.size * 5, "score = coin + 5 per landmark");

// boarding respects unlocks and draft
g = newGame(7); g.state = "play";
const ferry = g.vessels.find(v => v.name === "Ledger Tide Ferry");
g.player.x = ferry.x; g.player.y = ferry.y;
ok(boardOrLeave(g).action === "locked", "late vessel locked before enough deliveries");
const skiff = g.vessels[0];
g.player.x = skiff.x; g.player.y = skiff.y;
ok(boardOrLeave(g).action === "boarded" && g.player.mode === "shallow", "starter skiff boards, mode = shallow draft");

// win reachable: 12 deliveries, tide wrapping through cycles on the way
g = newGame(7); g.state = "play";
for (let i = 0; i < 12; i++) {
  const c = g.commissions.find(k => k.status === "open");
  acceptCommission(g, c.id); g.carrying = true; completeDelivery(g);
}
ok(g.state === "win" && g.deliveries === 12, "12 deliveries win the day");
ok(g.cycle >= 2, "tide wrapped into a second cycle on the way");

// lose reachable: day clock runs out first
g = newGame(7); g.state = "play"; g.clock = 0.5;
tickClock(g, 1);
ok(g.state === "lose", "day clock ending before 12 deliveries loses");

console.log(`\n${n} assertions passed`);
