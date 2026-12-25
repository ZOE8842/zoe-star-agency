// Synthetisches Raster mit demselben Raum in zwei Maerkten.
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const L = load(path.join(root, "lib/live/data.ts"));
const now = Date.parse("2026-12-25T10:00:00Z");
const iso = ms => new Date(now - ms).toISOString();
function makeBoard() {
  const rooms = [["DE","123",100],["FR","123",20],["FR","456",50]].map(([market,room_id,diamonds_session]) =>
    L.toRoom({ market, room_id, creator_id:"host_"+room_id, handle:"host_"+room_id,
      started_at:iso(600000), status:"live", status_at:iso(10000), measured_at:iso(10000),
      in_master:true, source:"scout_feed", diamonds_session, check_requested_at:iso(60000) }));
  return L.buildBoard({ connected:true, problem:null, rooms,
    checks:rooms.map(({market,id,room})=>({market,id,room,eligible:true,at:now-20000})),
    master:new Set(rooms.map(r=>r.id)), roster:new Map(), decided:new Set(), blocked:new Set(),
    decisions:[], health:[], healthNotes:[], events:[], armedAt:null, alertsOpen:0, teamBackstage:[] }, now);
}

module.exports = { makeBoard, now };
