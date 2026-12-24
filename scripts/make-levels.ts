// Makes the puzzle gardens: random buds on hand-drawn garden beds, kept only when a
// search finds a neat solution. Par = the fewest drops found (proved exact up to 3).
import { writeFileSync } from "node:fs";
import { budsLeft, petalsLeft, water, ROCK, VOID, type Board } from "../src/sim.ts";

// "." soil, " " void, "R" rock (fixed), "r" a spot where a rock may appear
const SHAPES: Record<string, string[]> = {
  sprout: ["......", "......", "......", "......", "......", "......"],
  diamond: ["   ..   ", "  ....  ", " ...... ", "........", "........", " ...... ", "  ....  ", "   ..   "],
  heart: [" ..  .. ", "........", "........", "........", " ...... ", "  ....  ", "   ..   "],
  ring: ["  ....  ", " ...... ", "..R..R..", "...  ...", "...  ...", "..R..R..", " ...... ", "  ....  "],
  cross: ["   ...   ", "   ...   ", "   ...   ", ".........", "....R....", ".........", "   ...   ", "   ...   ", "   ...   "],
  islands: ["...  ...", "...  ...", "...  ...", "        ", "...  ...", "...  ...", "...  ..."],
  maze: [".....R....", ".R.R.R.R..", "..........", ".R..R...R.", "....R.....", ".R....R...", "...R......", ".R...R.R..", "..........", "..R....R.."],
  hourglass: [".........", " ....... ", "  .....  ", "   ...   ", "    .    ", "   ...   ", "  .....  ", " ....... ", "........."],
  lawn: ["..........", "..........", "..........", "..........", "..........", "..........", "..........", "..........", "..........", ".........."],
  stepping: [".. .. .. .", ".. .. .. .", "          ", ".. .. .. .", ".. .. .. .", "          ", ".. .. .. .", ".. .. .. ."],
  spiral: ["..........", ".RRRRRRRR.", ".R......R.", ".R.RRRR.R.", ".R.R..R.R.", ".R.R....R.", ".R.RRRRRR.", ".R........", ".RRRRRRRRR", ".........."],
  flower: ["   ....   ", "  ......  ", "  ......  ", "....RR....", "...R..R...", "...R..R...", "....RR....", "  ......  ", "  ......  ", "   ....   "],
};

type Spec = { name: string; shape: string; density: number; heavy: number; minPar: number; maxPar: number };
// heavy = chance a bud starts with 3 petals (more chains)
const SPECS: Spec[] = [
  { name: "First Sprouts", shape: "sprout", density: 0.35, heavy: 0.9, minPar: 1, maxPar: 1 },
  { name: "Little Bed", shape: "sprout", density: 0.5, heavy: 0.8, minPar: 1, maxPar: 1 },
  { name: "Two Drops", shape: "sprout", density: 0.6, heavy: 0.6, minPar: 2, maxPar: 2 },
  { name: "The Diamond", shape: "diamond", density: 0.45, heavy: 0.8, minPar: 1, maxPar: 2 },
  { name: "Sweetheart", shape: "heart", density: 0.55, heavy: 0.7, minPar: 2, maxPar: 2 },
  { name: "Pond Ring", shape: "ring", density: 0.5, heavy: 0.7, minPar: 2, maxPar: 3 },
  { name: "Crossroads", shape: "cross", density: 0.55, heavy: 0.65, minPar: 2, maxPar: 3 },
  { name: "Island Hop", shape: "islands", density: 0.6, heavy: 0.6, minPar: 3, maxPar: 4 },
  { name: "Hourglass", shape: "hourglass", density: 0.55, heavy: 0.65, minPar: 2, maxPar: 3 },
  { name: "Stepping Stones", shape: "stepping", density: 0.65, heavy: 0.6, minPar: 3, maxPar: 4 },
  { name: "Hedge Maze", shape: "maze", density: 0.5, heavy: 0.6, minPar: 3, maxPar: 4 },
  { name: "Big Lawn", shape: "lawn", density: 0.4, heavy: 0.75, minPar: 2, maxPar: 3 },
  { name: "The Flower", shape: "flower", density: 0.55, heavy: 0.6, minPar: 3, maxPar: 4 },
  { name: "Snail Shell", shape: "spiral", density: 0.6, heavy: 0.55, minPar: 3, maxPar: 7 },
  { name: "Busy Bed", shape: "sprout", density: 0.85, heavy: 0.4, minPar: 3, maxPar: 4 },
  { name: "Diamond Rush", shape: "diamond", density: 0.75, heavy: 0.45, minPar: 3, maxPar: 5 },
  { name: "Broken Heart", shape: "heart", density: 0.8, heavy: 0.4, minPar: 4, maxPar: 5 },
  { name: "Lily Ring", shape: "ring", density: 0.8, heavy: 0.4, minPar: 4, maxPar: 5 },
  { name: "Long Paths", shape: "cross", density: 0.8, heavy: 0.4, minPar: 4, maxPar: 5 },
  { name: "Far Islands", shape: "islands", density: 0.85, heavy: 0.35, minPar: 4, maxPar: 6 },
  { name: "Sandglass", shape: "hourglass", density: 0.8, heavy: 0.4, minPar: 4, maxPar: 6 },
  { name: "Puddle Jumps", shape: "stepping", density: 0.85, heavy: 0.4, minPar: 4, maxPar: 6 },
  { name: "Lost in the Hedge", shape: "maze", density: 0.75, heavy: 0.4, minPar: 4, maxPar: 6 },
  { name: "Full Bloom", shape: "flower", density: 0.8, heavy: 0.4, minPar: 4, maxPar: 6 },
  { name: "Deep Spiral", shape: "spiral", density: 0.8, heavy: 0.4, minPar: 4, maxPar: 8 },
  { name: "Summer Lawn", shape: "lawn", density: 0.55, heavy: 0.45, minPar: 4, maxPar: 10 },
];

let seed = 20261224;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

function makeBoard(spec: Spec): Board {
  const rows = SHAPES[spec.shape];
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const cells: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y][x] ?? " ";
    if (ch === " ") cells.push(VOID);
    else if (ch === "R") cells.push(ROCK);
    else if (rnd() < spec.density) cells.push(rnd() < spec.heavy ? 3 : rnd() < 0.6 ? 2 : 1);
    else cells.push(0);
  }
  return { w, h, cells };
}

const key = (c: number[]) => c.join("");

function buds(c: number[]) { const out: number[] = []; c.forEach((v, i) => { if (v >= 1) out.push(i); }); return out; }

/** Exact fewest drops up to `limit`, by iterative deepening. */
function exact(b: Board, limit: number): number | null {
  const seen = new Map<string, number>();
  const dfs = (cells: number[], left: number): boolean => {
    if (!budsLeft(cells)) return true;
    if (!left) return false;
    const k = key(cells);
    if ((seen.get(k) ?? -1) >= left) return false;
    seen.set(k, left);
    for (const i of buds(cells)) if (dfs(water({ ...b, cells }, i, false).cells, left - 1)) return true;
    return false;
  };
  for (let d = 1; d <= limit; d++) { seen.clear(); if (dfs(b.cells, d)) return d; }
  return null;
}

/** Beam search for a short solution on bigger boards. */
function beam(b: Board, width = 400, maxDepth = 12): number | null {
  let layer = [b.cells];
  for (let d = 1; d <= maxDepth; d++) {
    const next = new Map<string, number[]>();
    for (const cells of layer) for (const i of buds(cells)) {
      const r = water({ ...b, cells }, i, false).cells;
      if (!budsLeft(r)) return d;
      next.set(key(r), r);
    }
    layer = [...next.values()].sort((a, c) => petalsLeft(a) - petalsLeft(c) || budsLeft(a) - budsLeft(c)).slice(0, width);
  }
  return null;
}

const levels: { name: string; w: number; h: number; cells: number[]; par: number }[] = [];
for (const spec of SPECS) {
  let found = null;
  for (let tries = 0; tries < 600 && !found; tries++) {
    const b = makeBoard(spec);
    const n = budsLeft(b.cells);
    if (n < 3) continue;
    let par: number | null;
    if (spec.maxPar <= 3) par = exact(b, spec.maxPar);
    else { par = exact(b, 2); if (par === null) par = beam(b, 150, 14); }
    if (par !== null && par >= spec.minPar && par <= spec.maxPar) found = { name: spec.name, ...b, par };
  }
  if (!found) { console.log("could not make", spec.name); continue; }
  levels.push(found);
  console.log(`${String(levels.length).padStart(2)} ${spec.name.padEnd(18)} ${found.w}x${found.h} buds=${budsLeft(found.cells)} par=${found.par}`);
}
// Sort by par so the difficulty climbs gently.
levels.sort((a, b) => a.par - b.par); // stable, so beds of equal par keep their order
writeFileSync(new URL("../src/levels.json", import.meta.url), JSON.stringify(levels));
