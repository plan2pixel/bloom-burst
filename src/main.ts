import LEVELS from "./levels.json";
import { budsLeft, ROCK, VOID, water, type Board, type Result } from "./sim";
import { isMuted, setMuted, sfx, unlockAudio } from "./sound";
import { store } from "./store";

type Level = { name: string; w: number; h: number; cells: number[]; par: number };
const levels = LEVELS as Level[];
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- State ----------
type Mode = "puzzle" | "endless";
let mode: Mode = "puzzle";
let levelIdx = 0;
let board: Board = { w: 1, h: 1, cells: [0] };
let shown: number[] = [0];
let drops = 0;
let dropsMax = 0;
let used = 0;
let history: { cells: number[]; drops: number; used: number }[] = [];
let busy = false;
let over = false;
let paused = false;
let cursor = -1;
let hover = -1;
let bestChainThisGame = 0;
// Endless
let score = 0;
let gardens = 0;

const records: Record<number, { stars: number; used: number }> = store.get("records", {});

// ---------- Canvas & layout ----------
const cv = $<HTMLCanvasElement>("cv");
const ctx = cv.getContext("2d")!;
let W = 0, H = 0, S = 40, OX = 0, OY = 0;
function resize() {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  W = r.width; H = r.height;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  S = Math.floor(Math.min(W / (board.w + 0.4), H / (board.h + 0.4), 64));
  OX = (W - S * board.w) / 2;
  OY = (H - S * board.h) / 2;
}
const cx = (i: number) => OX + (i % board.w) * S + S / 2;
const cy = (i: number) => OY + Math.floor(i / board.w) * S + S / 2;
function cellAt(x: number, y: number) {
  const c = Math.floor((x - OX) / S), r = Math.floor((y - OY) / S);
  if (c < 0 || r < 0 || c >= board.w || r >= board.h) return -1;
  return r * board.w + c;
}

// ---------- Animation timeline ----------
type Ev = { t: number; run: () => void };
let timeline: Ev[] = [];
let t0 = 0;
type Flyer = { x0: number; y0: number; x1: number; y1: number; s: number; e: number; hue: number };
type Bit = { x: number; y: number; vx: number; vy: number; r: number; life: number; hue: number; rot: number };
type Pop = { x: number; y: number; text: string; life: number; big: boolean };
let flyers: Flyer[] = [];
let bits: Bit[] = [];
let pops: Pop[] = [];
const grow: number[] = []; // per-cell bounce timer
const SPEED = 55; // ms per cell for a flying petal

const HUES = [0, 285, 335, 12, 12, 12]; // petal colours by petal count

function playResult(start: number, res: Result, onDone: () => void) {
  busy = true;
  t0 = performance.now();
  timeline = [];
  const at = (t: number, run: () => void) => timeline.push({ t, run });
  at(0, () => { shown[start]++; grow[start] = 1; sfx.water(); });
  let waveStart = 140;
  let burstCount = 0;
  const maxWave = res.bursts.reduce((m, b) => Math.max(m, b.wave), -1);
  for (let w = 0; w <= maxWave; w++) {
    const ws = waveStart;
    for (const b of res.bursts.filter((x) => x.wave === w)) {
      at(ws, () => {
        burstCount++;
        shown[b.cell] = 0;
        sfx.burst(burstCount);
        for (let k = 0; k < 10; k++) {
          const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 3;
          bits.push({ x: cx(b.cell), y: cy(b.cell), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, r: S * (0.08 + Math.random() * 0.08), life: 1, hue: HUES[3], rot: Math.random() * 6 });
        }
        if (burstCount >= 3) pops.push({ x: cx(b.cell), y: cy(b.cell) - S * 0.5, text: `×${burstCount}`, life: 1, big: false });
      });
    }
    let longest = 0;
    for (const f of res.flights.filter((x) => x.wave === w)) {
      const dur = Math.max(90, f.dist * SPEED);
      longest = Math.max(longest, dur);
      const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][f.dir];
      const fx = (f.from % board.w), fy = Math.floor(f.from / board.w);
      const endX = f.to !== null ? f.to % board.w : fx + dx * f.dist;
      const endY = f.to !== null ? Math.floor(f.to / board.w) : fy + dy * f.dist;
      at(ws, () => flyers.push({ x0: OX + fx * S + S / 2, y0: OY + fy * S + S / 2, x1: OX + endX * S + S / 2, y1: OY + endY * S + S / 2, s: performance.now(), e: performance.now() + dur, hue: HUES[3] }));
      if (f.to !== null) {
        const to = f.to;
        at(ws + dur, () => { shown[to]++; grow[to] = 1; sfx.grow(shown[to]); });
      }
    }
    waveStart = ws + longest + 30;
  }
  const total = res.bursts.length;
  at(waveStart + 60, () => {
    shown = res.cells.slice();
    if (total > bestChainThisGame) bestChainThisGame = total;
    if (total >= 5) pops.push({ x: W / 2, y: OY + S * 0.6, text: total >= 12 ? `Mega bloom! ${total}` : total >= 8 ? `Super chain! ${total}` : `Chain of ${total}!`, life: 1.4, big: true });
    busy = false;
    onDone();
  });
  timeline.sort((a, b) => a.t - b.t);
}

function runTimeline(now: number) {
  while (timeline.length && now - t0 >= timeline[0].t) timeline.shift()!.run();
}

// ---------- Drawing ----------
function roundRect(x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function petal(x: number, y: number, ang: number, len: number, wid: number, hue: number, light = 70) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = `hsl(${hue} 85% ${light}%)`;
  ctx.beginPath();
  ctx.ellipse(0, -len * 0.55, wid, len * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `hsla(${hue} 90% 92% / 0.5)`;
  ctx.beginPath();
  ctx.ellipse(-wid * 0.25, -len * 0.65, wid * 0.35, len * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFlower(i: number, k: number, now: number) {
  const x = cx(i), y = cy(i);
  const g = grow[i] || 0;
  const bounce = 1 + Math.sin(g * Math.PI) * 0.25;
  const ready = k >= 3;
  const wob = ready ? Math.sin(now / 90 + i) * 0.08 : 0;
  const size = S * (0.22 + Math.min(k, 4) * 0.055) * bounce;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(wob);
  // leaves
  ctx.fillStyle = "#4f9a43";
  ctx.beginPath(); ctx.ellipse(-size * 0.9, size * 0.7, size * 0.45, size * 0.2, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(size * 0.9, size * 0.7, size * 0.45, size * 0.2, 0.5, 0, Math.PI * 2); ctx.fill();
  const hue = HUES[Math.min(k, 3)];
  for (let p = 0; p < Math.min(k, 4); p++) petal(0, 0, (p / Math.max(k, 1)) * Math.PI * 2 + (k === 1 ? 0 : Math.PI / 4), size * 1.25, size * 0.42, hue, ready ? 66 : 72);
  ctx.fillStyle = "#ffd54a";
  ctx.beginPath(); ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f2b705";
  ctx.beginPath(); ctx.arc(size * 0.1, size * 0.1, size * 0.18, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function draw(now: number) {
  ctx.clearRect(0, 0, W, H);
  const { w, h, cells } = board;
  // beds
  for (let i = 0; i < w * h; i++) {
    if (cells[i] === VOID) continue;
    const x = OX + (i % w) * S, y = OY + Math.floor(i / w) * S;
    ctx.fillStyle = "#8a5a3a";
    roundRect(x + 1.5, y + 1.5, S - 3, S - 3, S * 0.22);
    ctx.fill();
    ctx.fillStyle = "#a06c46";
    roundRect(x + 1.5, y + 1.5, S - 3, S - 6, S * 0.22);
    ctx.fill();
    if (i === hover || i === cursor) {
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 3;
      roundRect(x + 3, y + 3, S - 6, S - 6, S * 0.2);
      ctx.stroke();
    }
    if (cells[i] === ROCK) {
      ctx.fillStyle = "#9aa3a8";
      ctx.beginPath(); ctx.ellipse(x + S / 2, y + S * 0.55, S * 0.36, S * 0.28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#c3cacd";
      ctx.beginPath(); ctx.ellipse(x + S * 0.44, y + S * 0.47, S * 0.16, S * 0.09, -0.3, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (grow[i] > 0) grow[i] = Math.max(0, grow[i] - 0.08);
    if (shown[i] >= 1) drawFlower(i, shown[i], now);
  }
  // flying petals
  flyers = flyers.filter((f) => now < f.e + 20);
  for (const f of flyers) {
    const p = Math.min(1, Math.max(0, (now - f.s) / (f.e - f.s)));
    const x = f.x0 + (f.x1 - f.x0) * p, y = f.y0 + (f.y1 - f.y0) * p;
    petal(x, y, Math.atan2(f.y1 - f.y0, f.x1 - f.x0) + Math.PI / 2 + now / 80, S * 0.32, S * 0.12, f.hue);
  }
  // burst bits
  bits = bits.filter((b) => b.life > 0);
  for (const b of bits) {
    b.x += b.vx; b.y += b.vy; b.vy += 0.15; b.life -= 0.025; b.rot += 0.2;
    ctx.globalAlpha = Math.max(0, b.life);
    petal(b.x, b.y, b.rot, b.r * 2.2, b.r * 0.8, b.hue);
  }
  ctx.globalAlpha = 1;
  // popups
  pops = pops.filter((p) => p.life > 0);
  for (const p of pops) {
    p.life -= p.big ? 0.012 : 0.03;
    p.y -= p.big ? 0.4 : 0.8;
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.font = `900 ${p.big ? Math.max(22, S * 0.6) : Math.max(14, S * 0.35)}px ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.lineWidth = p.big ? 6 : 4;
    ctx.strokeStyle = "#fff";
    ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = p.big ? "#e2557f" : "#c2410c";
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}

function frame(now: number) {
  runTimeline(now);
  draw(now);
  requestAnimationFrame(frame);
}

// ---------- HUD ----------
function renderDrops(popIdx = -1) {
  const box = $("drops");
  if (mode === "endless" && drops > 12) {
    box.innerHTML = `<span class="drop"></span>&nbsp;× ${drops}`;
  } else {
    const n = mode === "puzzle" ? dropsMax : Math.max(drops, 1);
    box.innerHTML = Array.from({ length: n }, (_, k) => `<span class="drop${k >= drops ? " used" : ""}${k === popIdx ? " pop" : ""}"></span>`).join("");
  }
  box.setAttribute("aria-label", `${drops} drops of water left`);
}

function renderInfo() {
  if (mode === "puzzle") {
    const lv = levels[levelIdx];
    $("g-title").textContent = `${levelIdx + 1}. ${lv.name}`;
    $("g-info").textContent = `Gardener's best: ${lv.par} drop${lv.par === 1 ? "" : "s"}`;
    $<HTMLButtonElement>("btn-undo").disabled = !history.length || busy || over;
    $("btn-undo").style.visibility = "visible";
    $("btn-restart").style.visibility = "visible";
  } else {
    $("g-title").textContent = `Endless garden · ${gardens + 1}`;
    $("g-info").textContent = `Score ${score.toLocaleString("en-GB")}`;
    $("btn-undo").style.visibility = "hidden";
    $("btn-restart").style.visibility = "hidden";
  }
}

// ---------- Starting gardens ----------
function setBoard(b: Board) {
  board = { ...b, cells: b.cells.slice() };
  shown = board.cells.slice();
  grow.length = 0;
  flyers = []; bits = []; pops = []; timeline = [];
  busy = false;
  over = false;
  cursor = -1;
  resize();
}

function startPuzzle(i: number) {
  mode = "puzzle";
  levelIdx = i;
  const lv = levels[i];
  setBoard({ w: lv.w, h: lv.h, cells: lv.cells });
  dropsMax = lv.par + 2;
  drops = dropsMax;
  used = 0;
  history = [];
  bestChainThisGame = 0;
  store.set("lastLevel", i);
  renderDrops();
  renderInfo();
  show(null);
}

const ENDLESS_SHAPES = [
  ["........", "........", "........", "........", "........", "........", "........", "........"],
  ["   ..   ", "  ....  ", " ...... ", "........", "........", " ...... ", "  ....  ", "   ..   "],
  [" ..  .. ", "........", "........", "........", " ...... ", "  ....  ", "   ..   "],
  ["  ....  ", " ...... ", "..R..R..", "...  ...", "...  ...", "..R..R..", " ...... ", "  ....  "],
  ["   ...   ", "   ...   ", "...R.R...", ".........", "....R....", ".........", "...R.R...", "   ...   ", "   ...   "],
  ["..........", "..........", "...R..R...", "..........", "..........", "..........", "..........", "...R..R...", "..........", ".........."],
  ["   ....   ", "  ......  ", "  ......  ", "....RR....", "...R..R...", "...R..R...", "....RR....", "  ......  ", "  ......  ", "   ....   "],
];

function randomGarden(): Board {
  for (;;) {
    const rows = ENDLESS_SHAPES[Math.floor(Math.random() * ENDLESS_SHAPES.length)];
    const h = rows.length, w = Math.max(...rows.map((r) => r.length));
    const density = 0.5 + Math.random() * 0.25;
    const cells: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ch = rows[y][x] ?? " ";
      if (ch === " ") cells.push(VOID);
      else if (ch === "R") cells.push(ROCK);
      else cells.push(Math.random() < density ? (Math.random() < 0.5 ? 3 : Math.random() < 0.6 ? 2 : 1) : 0);
    }
    if (budsLeft(cells) >= 10) return { w, h, cells };
  }
}

function startEndless() {
  mode = "endless";
  score = 0;
  gardens = 0;
  drops = 8;
  bestChainThisGame = 0;
  setBoard(randomGarden());
  renderDrops();
  renderInfo();
  show(null);
}

// ---------- Playing ----------
function waterAt(i: number) {
  if (busy || over || paused || i < 0 || board.cells[i] < 1 || drops <= 0) return;
  unlockAudio();
  history.push({ cells: board.cells.slice(), drops, used });
  if (history.length > 50) history.shift();
  drops--;
  used++;
  renderDrops();
  const res = water(board, i);
  renderInfo();
  playResult(i, res, () => {
    board.cells = res.cells;
    const chain = res.bursts.length;
    if (mode === "endless") {
      score += chain * 10 * (1 + Math.floor(chain / 4));
      const bonus = chain >= 12 ? 3 : chain >= 8 ? 2 : chain >= 4 ? 1 : 0;
      if (bonus) {
        drops += bonus;
        sfx.bonus();
        pops.push({ x: W / 2, y: OY + board.h * S * 0.5, text: `+${bonus} drop${bonus > 1 ? "s" : ""} 💧`, life: 1.2, big: true });
        renderDrops(drops - 1);
      }
    }
    renderInfo();
    afterMove();
  });
}

function afterMove() {
  const left = budsLeft(board.cells);
  if (mode === "puzzle") {
    if (!left) return finish(true);
    if (drops <= 0) return finish(false);
  } else {
    if (!left) {
      gardens++;
      score += 250 * gardens;
      drops += 3;
      sfx.clear();
      pops.push({ x: W / 2, y: H / 2, text: `Garden cleared! +3 💧`, life: 1.6, big: true });
      renderInfo();
      renderDrops();
      busy = true;
      setTimeout(() => { setBoard(randomGarden()); renderInfo(); renderDrops(); }, 1300);
      return;
    }
    if (drops <= 0) return finish(false);
  }
  renderInfo();
}

function finish(won: boolean) {
  over = true;
  renderInfo();
  setTimeout(() => {
    if (mode === "puzzle") {
      const lv = levels[levelIdx];
      if (won) {
        const stars = used <= lv.par ? 3 : used === lv.par + 1 ? 2 : 1;
        const prev = records[levelIdx];
        records[levelIdx] = { stars: Math.max(prev?.stars ?? 0, stars), used: Math.min(prev?.used ?? 99, used) };
        store.set("records", records);
        sfx.clear();
        endCard({
          icon: used < lv.par ? "🏆" : "🌼", title: used < lv.par ? "Better than the gardener!" : "Garden cleared!", stars,
          text: used < lv.par ? `You beat the gardener's best of ${lv.par}. Amazing!` : stars === 3 ? "You matched the gardener's best. Perfect!" : `Can you do it in ${lv.par}? That's the gardener's best.`,
          stats: [["Drops used", String(used)], ["Biggest chain", String(bestChainThisGame)], ["Best", String(records[levelIdx].used)]],
          main: levelIdx + 1 < levels.length ? ["Next garden", () => startPuzzle(levelIdx + 1)] : ["All gardens", () => show("levels")],
          alt: ["Play again", () => startPuzzle(levelIdx)],
        });
      } else {
        sfx.fail();
        endCard({
          icon: "🥀", title: "Out of water", stars: -1,
          text: `${budsLeft(board.cells)} bud${budsLeft(board.cells) === 1 ? " is" : "s are"} still waiting. Try a bud that's ready to pop next to lots of others.`,
          stats: [["Biggest chain", String(bestChainThisGame)], ["Gardener's best", String(levels[levelIdx].par)]],
          main: ["Try again", () => startPuzzle(levelIdx)],
          alt: ["Undo last drop", () => { show(null); over = false; undo(); }],
        });
      }
    } else {
      const best = store.get<number>("endlessBest", 0);
      const isBest = score > best;
      if (isBest) store.set("endlessBest", score);
      sfx.fail();
      endCard({
        icon: isBest ? "🏆" : "🌻", title: isBest ? "New best garden!" : "The watering can is empty", stars: -1,
        text: isBest ? "That's your best score yet." : `Your best is ${best.toLocaleString("en-GB")}. Big chains earn extra drops.`,
        stats: [["Score", score.toLocaleString("en-GB")], ["Gardens", String(gardens)], ["Biggest chain", String(bestChainThisGame)]],
        main: ["Play again", () => startEndless()],
        alt: ["Puzzle gardens", () => show("levels")],
      });
    }
  }, 700);
}

function undo() {
  if (busy || mode !== "puzzle") return;
  const h = history.pop();
  if (!h) return;
  board.cells = h.cells;
  shown = h.cells.slice();
  drops = h.drops;
  used = h.used;
  over = false;
  sfx.undo();
  renderDrops();
  renderInfo();
}

// ---------- Input ----------
cv.addEventListener("pointerdown", (e) => {
  const r = cv.getBoundingClientRect();
  waterAt(cellAt(e.clientX - r.left, e.clientY - r.top));
});
cv.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const r = cv.getBoundingClientRect();
  const i = cellAt(e.clientX - r.left, e.clientY - r.top);
  hover = i >= 0 && board.cells[i] >= 1 ? i : -1;
  cv.style.cursor = hover >= 0 ? "pointer" : "default";
});
cv.addEventListener("pointerleave", () => { hover = -1; });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" || e.key.toLowerCase() === "p") { if (!overlayOpen() || paused) togglePause(); return; }
  if (overlayOpen()) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { undo(); return; }
  const mv: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (mv[e.key]) {
    e.preventDefault();
    if (cursor < 0) cursor = board.cells.findIndex((v) => v >= 0);
    const [dx, dy] = mv[e.key];
    let x = cursor % board.w, y = Math.floor(cursor / board.w);
    for (let k = 0; k < Math.max(board.w, board.h); k++) {
      x = (x + dx + board.w) % board.w; y = (y + dy + board.h) % board.h;
      if (board.cells[y * board.w + x] !== VOID) break;
    }
    cursor = y * board.w + x;
  } else if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    waterAt(cursor);
  }
});

$("btn-undo").onclick = () => undo();
$("btn-restart").onclick = () => { if (!busy) startPuzzle(levelIdx); };

// ---------- Screens ----------
const OVERLAYS = ["start", "how", "levels", "pause", "end"] as const;
type Ov = (typeof OVERLAYS)[number];
let returnTo: Ov | null = null;
function overlayOpen() { return OVERLAYS.some((o) => !$(o).hidden); }
function show(id: Ov | null) {
  for (const o of OVERLAYS) $(o).hidden = o !== id;
  paused = id !== null;
  if (id === "levels") renderLevels();
  if (id === "start") renderStart();
}
function togglePause() {
  if (!$("pause").hidden) { show(null); return; }
  if (overlayOpen() || over) return;
  show("pause");
}

type EndCfg = { icon: string; title: string; stars: number; text: string; stats: [string, string][]; main: [string, () => void]; alt: [string, () => void] };
function endCard(c: EndCfg) {
  $("e-icon").textContent = c.icon;
  $("e-title").textContent = c.title;
  $("e-stars").innerHTML = c.stars < 0 ? "" : [1, 2, 3].map((k) => `<span class="${k <= c.stars ? "" : "off"}">★</span>`).join("");
  $("e-stars").setAttribute("aria-label", c.stars < 0 ? "" : `${c.stars} of 3 stars`);
  $("e-text").textContent = c.text;
  $("e-stats").innerHTML = c.stats.map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join("");
  $("btn-e-main").textContent = c.main[0];
  $("btn-e-main").onclick = c.main[1];
  $("btn-e-alt").textContent = c.alt[0];
  $("btn-e-alt").onclick = c.alt[1];
  show("end");
}

function nextLevel() {
  const i = levels.findIndex((_, k) => !records[k]);
  return i < 0 ? 0 : i;
}

function renderLevels() {
  const done = levels.filter((_, k) => records[k]).length;
  const stars = Object.values(records).reduce((a, r) => a + r.stars, 0);
  $("lv-count").textContent = `${done} of ${levels.length} gardens cleared · ${stars} of ${levels.length * 3} stars`;
  const grid = $("lv-grid");
  grid.innerHTML = "";
  const nx = nextLevel();
  levels.forEach((lv, k) => {
    const rec = records[k];
    const b = document.createElement("button");
    b.type = "button";
    b.className = "lv" + (k === nx ? " next" : "");
    b.innerHTML = `<span class="num">${k + 1}</span><span class="nm">${lv.name}</span><span class="st">${[1, 2, 3].map((s) => `<span class="${rec && s <= rec.stars ? "" : "off"}">★</span>`).join("")}</span>`;
    b.setAttribute("aria-label", `Garden ${k + 1}, ${lv.name}${rec ? `, ${rec.stars} stars` : ""}`);
    b.onclick = () => { unlockAudio(); startPuzzle(k); };
    grid.appendChild(b);
  });
}

function renderStart() {
  const best = store.get<number>("endlessBest", 0);
  $("endless-best").textContent = best ? `best ${best.toLocaleString("en-GB")}` : "";
  $("btn-puzzles").textContent = Object.keys(records).length ? `Puzzle gardens (${Object.keys(records).length}/${levels.length})` : "Puzzle gardens";
}

$("btn-puzzles").onclick = () => { unlockAudio(); if (!Object.keys(records).length) startPuzzle(0); else show("levels"); };
$("btn-endless").onclick = () => { unlockAudio(); startEndless(); };
$("btn-how").onclick = () => { returnTo = "start"; show("how"); };
$("btn-menu").onclick = () => { if (!busy || over) show(mode === "puzzle" ? "levels" : "start"); };
$("btn-pause").onclick = () => togglePause();
$("btn-resume").onclick = () => show(null);
$("btn-p-restart").onclick = () => (mode === "puzzle" ? startPuzzle(levelIdx) : startEndless());
$("btn-p-menu").onclick = () => show("start");
$("btn-p-how").onclick = () => { returnTo = "pause"; show("how"); };
$("btn-e-menu").onclick = () => show("start");
document.querySelectorAll<HTMLElement>("[data-close]").forEach((b) => {
  b.onclick = () => {
    const back = returnTo; returnTo = null;
    if (back) show(back);
    else if (b.closest("#levels") && board.w === 1) show("start");
    else show(over ? "start" : null);
  };
});
$("btn-mute").onclick = () => { setMuted(!isMuted()); renderMute(); };
function renderMute() { $("btn-mute").textContent = isMuted() ? "🔇" : "🔊"; $("btn-mute").setAttribute("aria-label", isMuted() ? "Unmute" : "Mute"); }
renderMute();

document.addEventListener("visibilitychange", () => { if (document.hidden && !overlayOpen() && !over) show("pause"); });
window.addEventListener("blur", () => { if (!overlayOpen() && !over) show("pause"); });
window.addEventListener("resize", resize);

// A pretty garden behind the start screen.
setBoard({ w: levels[0].w, h: levels[0].h, cells: levels[0].cells });
renderDrops();
show("start");
requestAnimationFrame(frame);

// For automated checks.
(window as unknown as { __game: object }).__game = {
  get state() { return { mode, levelIdx, drops, used, busy, over, buds: budsLeft(board.cells), score, gardens }; },
  water: (i: number) => waterAt(i),
  buds: () => board.cells.map((v, i) => (v >= 1 ? i : -1)).filter((i) => i >= 0),
  start: (i: number) => startPuzzle(i),
  endless: () => startEndless(),
};
