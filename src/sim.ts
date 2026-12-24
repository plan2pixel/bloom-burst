// The rules of Bloom Burst, shared by the game and the level maker.
// Each cell: -2 void (no soil, petals fly over), -1 rock (stops petals), 0 empty soil, 1-3 a bud with that many petals.

export const VOID = -2;
export const ROCK = -1;
export const BURST_AT = 4;

export type Board = { w: number; h: number; cells: number[] };

export type Flight = { from: number; dir: number; to: number | null; wave: number; dist: number }; // to = landing cell, null = flew away or hit a rock
export type Burst = { cell: number; wave: number };
export type Result = { cells: number[]; bursts: Burst[]; flights: Flight[] };

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** Water one bud: +1 petal, then resolve every chain reaction in waves. */
export function water(b: Board, at: number, record = true): Result {
  const cells = b.cells.slice();
  const bursts: Burst[] = [];
  const flights: Flight[] = [];
  if (cells[at] < 1) return { cells, bursts, flights };
  cells[at]++;
  let wave = 0;
  let queue = cells[at] >= BURST_AT ? [at] : [];
  while (queue.length) {
    const next: number[] = [];
    for (const c of queue) {
      cells[c] = 0;
      if (record) bursts.push({ cell: c, wave });
      const x0 = c % b.w, y0 = Math.floor(c / b.w);
      DIRS.forEach(([dx, dy], dir) => {
        let x = x0 + dx, y = y0 + dy, dist = 1;
        let to: number | null = null;
        while (x >= 0 && y >= 0 && x < b.w && y < b.h) {
          const v = cells[y * b.w + x];
          if (v === ROCK) break;
          if (v >= 1) { to = y * b.w + x; break; }
          x += dx; y += dy; dist++;
        }
        if (record) flights.push({ from: c, dir, to, wave, dist });
        if (to !== null) {
          cells[to]++;
          if (cells[to] === BURST_AT) next.push(to);
        }
      });
    }
    queue = next;
    wave++;
  }
  return { cells, bursts, flights };
}

export const budsLeft = (cells: number[]) => cells.reduce((n, v) => n + (v >= 1 ? 1 : 0), 0);
export const petalsLeft = (cells: number[]) => cells.reduce((n, v) => n + (v >= 1 ? v : 0), 0);
