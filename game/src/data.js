// TIDELEDGER data tables. The whole delta is declared here so the source outline
// shows the systems plainly: 9 districts, 36 landmarks, 48 commissions, 12 vessels,
// 7 tides. Every number in the title is a real table below, not decoration.

export const WORLD = { w: 3200, h: 2400 };
export const TITLE = "TIDELEDGER — every delivery raises the river that drowns your road home · 9 districts · 36 landmarks · 48 commissions · 12 vessels · 7 tides";

// 9 districts on a 3x3 delta grid. `base` is ground height in tide-steps: when the
// tide gauge reaches a patch of ground's height, that patch goes under water.
// Low districts (salt pans, reed flats) drown early; the ledger hill never does.
export const DISTRICTS = [
  { name: "Salt Pan Flats",   col: 0, row: 0, base: 1.6, color: "#e8dcc0", pattern: "pan",   roof: "#b5654a" },
  { name: "Reedmarket",       col: 1, row: 0, base: 2.4, color: "#cfe0b4", pattern: "reed",  roof: "#7a8c46" },
  { name: "Ferry Yards",      col: 2, row: 0, base: 3.2, color: "#d9c9a8", pattern: "yard",  roof: "#8a5a3b" },
  { name: "Lantern Rows",     col: 0, row: 1, base: 3.8, color: "#e6cf9f", pattern: "rows",  roof: "#a03d2d" },
  { name: "Ledger Hill",      col: 1, row: 1, base: 8.0, color: "#d8e2c4", pattern: "hill",  roof: "#44586e" },
  { name: "Netmender Quay",   col: 2, row: 1, base: 2.9, color: "#c9d8c9", pattern: "quay",  roof: "#3f6b6b" },
  { name: "Mudbrick Hollow",  col: 0, row: 2, base: 4.6, color: "#e0c39a", pattern: "brick", roof: "#96502e" },
  { name: "Eelgrass Bottoms", col: 1, row: 2, base: 1.9, color: "#bcd6a8", pattern: "eel",   roof: "#5d7a4a" },
  { name: "Bell Causeway End",col: 2, row: 2, base: 5.4, color: "#ddd3b8", pattern: "bell",  roof: "#6b4a7a" },
];

// 36 landmarks, four per district, at fixed offsets inside each district cell.
// `kind` picks the little building drawn on the world and the map.
const LM = [
  ["Brine Chapel","chapel"],["Pan Keeper's Hut","hut"],["White Stack No.4","stack"],["Gull Post","post"],
  ["Reed Exchange","hall"],["Dyer's Shed","shed"],["Canoe Steps","dock"],["Market Bell","bell"],
  ["Ferry Office","hall"],["Tar Kiln","kiln"],["Rope Walk","shed"],["Old Slipway","dock"],
  ["Lantern House","house"],["Paper Shop","shop"],["Night Market Arch","arch"],["Wick Store","store"],
  ["The Ledger Hall","hall"],["Tide Bell Tower","tower"],["Surveyor's Stone","stone"],["High Cistern","cistern"],
  ["Net Loft","loft"],["Sail Canvas Store","store"],["Quay Crane","crane"],["Fish Counter","shop"],
  ["Mudbrick Kiln","kiln"],["Well of Steps","well"],["Potter's Yard","yard"],["Hollow Chapel","chapel"],
  ["Eel Trap Gate","gate"],["Trap Keeper's Raft","raft"],["Sedge Dock","dock"],["Heron Blind","blind"],
  ["Great Bell Frame","bell"],["Causeway Toll House","house"],["Last Dry Inn","inn"],["South Beacon","beacon"],
];
const OFFSETS = [[0.26,0.30],[0.72,0.24],[0.30,0.74],[0.74,0.70]];
export const LANDMARKS = LM.map(([name, kind], i) => {
  const d = DISTRICTS[Math.floor(i / 4)];
  const [fx, fy] = OFFSETS[i % 4];
  return {
    id: i, name, kind, district: Math.floor(i / 4),
    x: Math.round((d.col + fx) * WORLD.w / 3),
    y: Math.round((d.row + fy) * WORLD.h / 3),
  };
});

// Roads: causeways joining landmark to landmark. `drownsAt` is the tide step that
// puts this road under: 2..7 drown during the day, 8 is the high causeway ring
// that stays dry. This table is the twist made visible — after each delivery the
// next road in it goes under, and the HUD names it before it does.
export const ROADS = [
  // low delta roads, first to drown
  { a: 0, b: 4,  drownsAt: 2, name: "Pan-to-Reed Track" },
  { a: 28, b: 30, drownsAt: 2, name: "Eelgrass Sedge Path" },
  { a: 4, b: 8,  drownsAt: 3, name: "Reedmarket Ferry Lane" },
  { a: 1, b: 13, drownsAt: 3, name: "Salt Wick Road" },
  { a: 21, b: 25, drownsAt: 3, name: "Canvas Shore Road" },
  { a: 29, b: 33, drownsAt: 4, name: "Trap Raft Causeway" },
  { a: 9, b: 20, drownsAt: 4, name: "Tar and Net Road" },
  { a: 12, b: 24, drownsAt: 4, name: "Lantern Hollow Road" },
  { a: 5, b: 17, drownsAt: 5, name: "Dyer's Climb" },
  { a: 22, b: 34, drownsAt: 5, name: "Crane-to-Inn Road" },
  { a: 26, b: 30, drownsAt: 5, name: "Potter's Sedge Road" },
  { a: 10, b: 21, drownsAt: 6, name: "Rope Walk Descent" },
  { a: 15, b: 27, drownsAt: 6, name: "Wick Hollow Lane" },
  { a: 31, b: 35, drownsAt: 6, name: "Heron Beacon Track" },
  { a: 14, b: 18, drownsAt: 7, name: "Arch-to-Surveyor Road" },
  { a: 19, b: 23, drownsAt: 7, name: "Cistern Quay Road" },
  { a: 27, b: 32, drownsAt: 7, name: "Hollow Bell Road" },
  // the high causeway ring around Ledger Hill: never drowns (drownsAt 8)
  { a: 16, b: 17, drownsAt: 8, name: "Ledger High Causeway" },
  { a: 17, b: 18, drownsAt: 8, name: "Ledger High Causeway" },
  { a: 18, b: 19, drownsAt: 8, name: "Ledger High Causeway" },
  { a: 16, b: 19, drownsAt: 8, name: "Ledger High Causeway" },
  { a: 17, b: 32, drownsAt: 8, name: "Bell High Causeway" },
  { a: 16, b: 13, drownsAt: 8, name: "Paper High Causeway" },
  { a: 18, b: 10, drownsAt: 8, name: "Rope High Causeway" },
  { a: 19, b: 26, drownsAt: 8, name: "Potter High Causeway" },
];

// Channels: permanent river water. Deep-draft vessels live here; two side gates
// only float a boat once the tide is high enough to cover their sill.
export const CHANNELS = [
  { name: "Main Channel", width: 92, sill: 0, pts: [[0,1150],[700,1050],[1300,1180],[1900,1020],[2600,1120],[3200,1000]] },
  { name: "North Reach",  width: 70, sill: 0, pts: [[1500,0],[1580,500],[1450,1050]] },
  { name: "South Reach",  width: 70, sill: 0, pts: [[1700,1150],[1820,1750],[1750,2400]] },
  { name: "Pan Cut",      width: 54, sill: 4, pts: [[250,500],[800,760],[1350,1120]] },
  { name: "Eel Cut",      width: 54, sill: 5, pts: [[900,2050],[1400,1600],[1720,1250]] },
  { name: "Quay Cut",     width: 54, sill: 3, pts: [[2750,600],[2350,900],[2050,1080]] },
];

// 7 tides. The gauge the HUD draws, the water level each step means, and the
// light of the day as the water climbs. Delivery N moves the gauge to step N+1
// (wrapping into a new cycle); the day clock ends the game either way.
export const TIDES = [
  { step: 1, name: "Low Water",    light: "#fff3d6", note: "every road dry" },
  { step: 2, name: "First Rise",   light: "#ffeecb", note: "pan tracks flood" },
  { step: 3, name: "Reed Rise",    light: "#ffe6bd", note: "ferry lane under" },
  { step: 4, name: "Quay Rise",    light: "#ffdcae", note: "shore roads drown" },
  { step: 5, name: "Bell Rise",    light: "#ffcf9c", note: "only causeways hold" },
  { step: 6, name: "Dusk Rise",    light: "#ffb98a", note: "delta is a lake" },
  { step: 7, name: "Ledger Tide",  light: "#ff9e7d", note: "hill is an island" },
];

// 12 vessels. Draft is the rule that matters: shallow skiffs cross flooded roads,
// deep barges need a channel, carts need a dry causeway. Later vessels unlock as
// deliveries mount, so the drowning map hands you new ways across it.
export const VESSELS = [
  { name: "Mudskipper Skiff", type: "shallow", speed: 300, draft: "0.2 m — crosses flooded roads", unlock: 0,  dock: 6 },
  { name: "Reed Canoe",       type: "shallow", speed: 260, draft: "0.1 m — crosses flooded roads", unlock: 0,  dock: 30 },
  { name: "Pan Cart",         type: "cart",    speed: 340, draft: "wheels — dry causeways only",  unlock: 0,  dock: 1 },
  { name: "Ledger Barge",     type: "deep",    speed: 380, draft: "1.8 m — channels only",        unlock: 1,  dock: 11 },
  { name: "Lantern Cart",     type: "cart",    speed: 360, draft: "wheels — dry causeways only",  unlock: 2,  dock: 12 },
  { name: "Netmender Launch", type: "shallow", speed: 350, draft: "0.3 m — crosses flooded roads", unlock: 3,  dock: 22 },
  { name: "Bell Causeway Cart",type:"cart",    speed: 420, draft: "wheels — dry causeways only",  unlock: 4,  dock: 33 },
  { name: "Eel Trap Raft",    type: "shallow", speed: 240, draft: "0.1 m — crosses flooded roads", unlock: 5,  dock: 29 },
  { name: "Quay Barge",       type: "deep",    speed: 410, draft: "2.0 m — channels only",        unlock: 6,  dock: 20 },
  { name: "Heron Skiff",      type: "shallow", speed: 390, draft: "0.2 m — crosses flooded roads", unlock: 7,  dock: 31 },
  { name: "Toll House Cart",  type: "cart",    speed: 460, draft: "wheels — dry causeways only",  unlock: 8,  dock: 34 },
  { name: "Ledger Tide Ferry",type: "deep",    speed: 470, draft: "1.5 m — channels only",        unlock: 10, dock: 8 },
];

// 48 commissions are generated from these cargoes between landmark pairs, seeded,
// so every run's board is the same ledger page. Pay scales with the distance and
// with how late in the tide the dropoff sits — drowned roads pay better.
export const CARGOES = [
  "sealed tide ledger","crate of lamp wicks","sack of pan salt","bundle of dyed reed",
  "jar of tar","coil of rope","basket of eels","tin of bell polish","roll of sail canvas",
  "box of paper lanterns","cask of brine","stack of mudbricks","pot of kiln glaze",
  "net of glass floats","sack of sedge seed","crate of surveyor's ink",
];
export const COMMISSION_COUNT = 48;
export const DELIVERIES_TO_WIN = 12;
export const DAY_SECONDS = 420;
