import './style.css';
import { startMood, type Mood } from './mood';

// ---------- page ----------
const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

app.innerHTML = `
  <canvas id="scene"></canvas>
  <section class="panel">
    <h1>Seasonal foliage</h1>
    <p class="hint">Smile and the tree blooms. Frown and autumn comes.</p>
    <div class="season"><span id="season-name">Summer</span></div>
    <div class="meters">
      <label>😊 <meter id="m-happy" min="0" max="1" value="0"></meter></label>
      <label>😢 <meter id="m-sad" min="0" max="1" value="0"></meter></label>
    </div>
    <button id="cam">Turn on camera</button>
    <p class="small" id="status">The camera stays on your device. Or hold ↑ / ↓.</p>
  </section>
  <video id="video" playsinline muted></video>
`;

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const ctx = canvas.getContext('2d')!;
const video = document.querySelector<HTMLVideoElement>('#video')!;
const camBtn = document.querySelector<HTMLButtonElement>('#cam')!;
const statusEl = document.querySelector<HTMLElement>('#status')!;
const seasonEl = document.querySelector<HTMLElement>('#season-name')!;
const mHappy = document.querySelector<HTMLMeterElement>('#m-happy')!;
const mSad = document.querySelector<HTMLMeterElement>('#m-sad')!;

// ---------- random ----------
let seed = 7;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const range = (a: number, b: number) => a + (b - a) * rnd();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// ---------- tree ----------
interface Leaf {
  t: number; // position along branch
  side: number; // angle off the branch
  size: number;
  threshold: number; // vitality below which it falls
  autumnHue: number; // 0 yellow .. 1 red
  phase: number;
  attached: boolean;
  grow: number; // 0..1 while budding
}
interface Branch {
  angle: number; // relative to parent
  len: number; // relative to trunk length
  width: number;
  depth: number;
  t: number; // where on the parent it starts
  phase: number;
  children: Branch[];
  leaves: Leaf[];
  blossom: boolean;
}

const MAX_DEPTH = 8;

function grow(depth: number, len: number, width: number, angle: number, t: number): Branch {
  const b: Branch = { angle, len, width, depth, t, phase: rnd() * 6.28, children: [], leaves: [], blossom: false };
  if (depth < MAX_DEPTH) {
    const n = depth < 2 ? 3 : rnd() < 0.3 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const spread = depth === 0 ? 0.55 : 0.5;
      const a = lerp(-spread, spread, i / (n - 1)) + range(-0.18, 0.18);
      const ct = depth === 0 ? range(0.55, 1) : i === n - 1 ? 1 : range(0.55, 1);
      b.children.push(grow(depth + 1, len * range(0.68, 0.82), width * 0.68, a, ct));
    }
  }
  if (depth >= 4) {
    const count = depth === MAX_DEPTH ? 7 : 3;
    for (let i = 0; i < count; i++) {
      b.leaves.push({
        t: range(0.15, 1),
        side: (rnd() < 0.5 ? -1 : 1) * range(0.5, 1.1),
        size: range(0.75, 1.25),
        threshold: range(0.12, 0.62),
        autumnHue: rnd(),
        phase: rnd() * 6.28,
        attached: true,
        grow: 1,
      });
    }
    b.blossom = depth >= 6 && rnd() < 0.55;
  }
  return b;
}
const tree = grow(0, 1, 1, 0, 0);

// ---------- season state ----------
// vitality: 0 bare winter .. 1 full summer. Mood pushes it up or down.
let vitality = 0.85;
// autumn: 0 green .. 1 fully turned. Rises while vitality falls, fades while it rises.
let autumn = 0;
// spring: blossom strength. Rises while vitality climbs.
let spring = 0;
// snow cover on the ground and branches, 0..1
let groundSnow = 0;
let mood: Mood = { happy: 0, sad: 0, face: false };
const keys = { up: false, down: false };

// A season to start in, from the link: #spring, #summer, #autumn, #winter.
const start = location.hash.slice(1);
if (start === 'autumn') {
  vitality = 0.5;
  autumn = 1;
} else if (start === 'winter') {
  vitality = 0.05;
  autumn = 1;
  groundSnow = 1;
} else if (start === 'spring') {
  vitality = 0.45;
  spring = 1;
}
// Leaves already gone at the start do not fall again.
(function settle(b: Branch) {
  for (const l of b.leaves) l.attached = vitality >= l.threshold;
  b.children.forEach(settle);
})(tree);

interface Falling {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  color: string;
  phase: number;
  landed: number; // seconds on the ground, -1 while falling
}
const falling: Falling[] = [];
interface Flake {
  x: number;
  y: number;
  r: number;
  v: number;
  phase: number;
}
const flakes: Flake[] = [];

// ---------- colors ----------
type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

const SUMMER: RGB = [46, 125, 50];
const SPRING: RGB = [139, 195, 74];
const YELLOW: RGB = [240, 190, 40];
const ORANGE: RGB = [230, 110, 25];
const RED: RGB = [180, 35, 30];

function leafColor(l: Leaf): RGB {
  const fresh = mix(SUMMER, SPRING, clamp01(spring * 1.2));
  const turned = l.autumnHue < 0.5 ? mix(YELLOW, ORANGE, l.autumnHue * 2) : mix(ORANGE, RED, (l.autumnHue - 0.5) * 2);
  // Each leaf turns at its own pace: those that fall early turn first.
  const own = clamp01(autumn * 1.8 - (0.62 - l.threshold) * 1.4);
  return mix(fresh, turned, own);
}

// Each season has its own sky: three gradient stops and a sun.
interface Sky {
  stops: [RGB, RGB, RGB];
  sun: RGB; // glow color
  sunY: number; // 0 top .. 1 horizon
  sunR: number; // glow radius, share of the width
  sunA: number; // glow strength
}
const SKY_WINTER: Sky = { stops: [[34, 42, 58], [84, 96, 116], [168, 176, 188]], sun: [220, 230, 240], sunY: 0.55, sunR: 0.18, sunA: 0.15 };
const SKY_SPRING: Sky = { stops: [[110, 140, 225], [225, 170, 215], [255, 220, 195]], sun: [255, 240, 210], sunY: 0.4, sunR: 0.3, sunA: 0.55 };
const SKY_SUMMER: Sky = { stops: [[0, 70, 190], [40, 140, 240], [165, 220, 255]], sun: [255, 252, 225], sunY: 0.12, sunR: 0.28, sunA: 0.9 };
const SKY_AUTUMN: Sky = { stops: [[55, 30, 85], [225, 90, 55], [255, 195, 95]], sun: [255, 170, 60], sunY: 0.68, sunR: 0.45, sunA: 0.95 };

function mixSky(a: Sky, b: Sky, t: number): Sky {
  return {
    stops: [mix(a.stops[0], b.stops[0], t), mix(a.stops[1], b.stops[1], t), mix(a.stops[2], b.stops[2], t)],
    sun: mix(a.sun, b.sun, t),
    sunY: lerp(a.sunY, b.sunY, t),
    sunR: lerp(a.sunR, b.sunR, t),
    sunA: lerp(a.sunA, b.sunA, t),
  };
}

let winterness = 0;
function currentSky(): Sky {
  const smooth = (x: number) => x * x * (3 - 2 * x);
  const summer = smooth(clamp01((vitality - 0.5) / 0.4));
  winterness = smooth(clamp01((0.32 - vitality) / 0.27));
  let sky = mixSky(SKY_SPRING, SKY_SUMMER, summer);
  sky = mixSky(sky, SKY_AUTUMN, autumn * (1 - summer * 0.7));
  return mixSky(sky, SKY_WINTER, winterness);
}

// ---------- drawing ----------
let W = 0;
let H = 0;
let DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
}
window.addEventListener('resize', resize);
resize();

function drawLeaf(x: number, y: number, ang: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.55, -size * 0.45, size, 0);
  ctx.quadraticCurveTo(size * 0.55, size * 0.45, 0, 0);
  ctx.fill();
  ctx.restore();
}

function drawBranch(b: Branch, x: number, y: number, ang: number, trunk: number, time: number, wind: number) {
  const sway = Math.sin(time * 1.4 + b.phase) * 0.012 * b.depth * wind + Math.sin(time * 0.6) * 0.01 * b.depth;
  const a = ang + b.angle + sway;
  const L = b.len * trunk;
  const x2 = x + Math.sin(a) * L;
  const y2 = y - Math.cos(a) * L;
  const w = Math.max(1, b.width * trunk * 0.11);

  ctx.strokeStyle = b.depth < 3 ? '#4a3528' : '#5a4232';
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // snow sitting on the branch
  if (groundSnow > 0.05 && b.depth < 7) {
    ctx.strokeStyle = `rgba(255,255,255,${0.85 * groundSnow})`;
    ctx.lineWidth = Math.max(1, w * 0.45);
    ctx.beginPath();
    ctx.moveTo(x, y - w * 0.4);
    ctx.lineTo(x2, y2 - w * 0.4);
    ctx.stroke();
  }

  for (const c of b.children) {
    const cx = lerp(x, x2, c.t);
    const cy = lerp(y, y2, c.t);
    drawBranch(c, cx, cy, a, trunk, time, wind);
  }

  const leafSize = trunk * 0.075;
  for (const l of b.leaves) {
    const lx = lerp(x, x2, l.t);
    const ly = lerp(y, y2, l.t);
    const flutter = Math.sin(time * 3 + l.phase) * 0.15 * wind;
    const la = a + l.side + flutter - Math.PI / 2;

    if (l.attached && vitality < l.threshold) {
      l.attached = false;
      const c = leafColor(l);
      falling.push({
        x: lx,
        y: ly,
        vx: range(-20, 20),
        vy: range(0, 20),
        rot: la,
        vr: range(-2, 2),
        size: leafSize * l.size,
        color: css(c),
        phase: rnd() * 6.28,
        landed: -1,
      });
    } else if (!l.attached && vitality > l.threshold + 0.04) {
      l.attached = true;
      l.grow = 0;
    }
    if (!l.attached) continue;
    l.grow = Math.min(1, l.grow + 0.012);
    drawLeaf(lx, ly, la, leafSize * l.size * l.grow, css(leafColor(l), 0.95));
  }

  // spring blossoms at the twig ends
  if (b.blossom && spring > 0.02) {
    const s = trunk * 0.03 * spring;
    for (let i = 0; i < 5; i++) {
      const pa = (i / 5) * Math.PI * 2 + b.phase;
      ctx.fillStyle = `rgba(255,${190 + (b.phase * 10) % 40},${215},${0.9 * spring})`;
      ctx.beginPath();
      ctx.arc(x2 + Math.cos(pa) * s * 0.7, y2 + Math.sin(pa) * s * 0.7, s * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(250,220,90,${spring})`;
    ctx.beginPath();
    ctx.arc(x2, y2, s * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
}

function seasonName(): string {
  if (vitality < 0.15) return 'Winter';
  if (vitality > 0.8 && autumn < 0.3) return 'Summer';
  return autumn > spring ? 'Autumn' : 'Spring';
}

// ---------- loop ----------
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const time = now / 1000;

  // mood -> change of vitality
  let push = mood.happy - mood.sad;
  if (keys.up) push = 1;
  if (keys.down) push = -1;
  const dv = push * 0.2 * dt; // a full smile: winter to summer in about 5 s
  vitality = clamp01(vitality + dv);
  if (dv < -1e-4) {
    autumn = clamp01(autumn + dt * 0.5);
    spring = clamp01(spring - dt * 0.6);
  } else if (dv > 1e-4) {
    autumn = clamp01(autumn - dt * 1.2);
    spring = clamp01(spring + dt * 0.8 * (vitality < 0.9 ? 1 : 0.2));
  }
  if (vitality > 0.97) spring = clamp01(spring - dt * 0.25);
  const snowing = vitality < 0.15;
  groundSnow = clamp01(groundSnow + (snowing ? dt * 0.12 : -dt * 0.25));
  const wind = 1 + autumn * 1.5;

  // sky
  const sky = currentSky();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.9);
  g.addColorStop(0, css(sky.stops[0]));
  g.addColorStop(0.55, css(sky.stops[1]));
  g.addColorStop(1, css(sky.stops[2]));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // sun glow
  const sunX = W * 0.72;
  const sunY = H * sky.sunY;
  const sunR = W * sky.sunR;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
  glow.addColorStop(0, css(sky.sun, sky.sunA));
  glow.addColorStop(0.12, css(sky.sun, sky.sunA * 0.8));
  glow.addColorStop(1, css(sky.sun, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = css(sky.sun, Math.min(1, sky.sunA * 1.1));
  ctx.beginPath();
  ctx.arc(sunX, sunY, Math.min(W, H) * 0.035, 0, Math.PI * 2);
  ctx.fill();

  // winter overcast: heavy clouds roll in and hide the sun
  if (winterness > 0.01) {
    for (let i = 0; i < 7; i++) {
      const cx = ((i * 0.19 + time * 0.004 * (1 + i * 0.3)) % 1.3) * W - W * 0.15;
      const cy = H * (0.08 + (i % 3) * 0.1);
      const r = W * (0.18 + (i % 2) * 0.08);
      const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      cg.addColorStop(0, `rgba(60,66,80,${0.55 * winterness})`);
      cg.addColorStop(1, 'rgba(60,66,80,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }

  // ground
  const groundY = H * 0.88;
  const grass = mix(mix([120, 110, 80], [90, 150, 60], vitality), [150, 120, 60], autumn * 0.6);
  ctx.fillStyle = css(mix(grass, [245, 248, 252], groundSnow));
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.quadraticCurveTo(W / 2, groundY - H * 0.04, W, groundY);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.fill();

  // tree
  const trunk = Math.min(H * 0.24, W * 0.3);
  drawBranch(tree, W / 2, groundY - H * 0.02, 0, trunk, time, wind);

  // falling leaves
  for (let i = falling.length - 1; i >= 0; i--) {
    const f = falling[i]!;
    if (f.landed < 0) {
      f.vy = Math.min(f.vy + 140 * dt, 70 + f.size * 2);
      f.vx += Math.sin(time * 2 + f.phase) * 40 * dt * wind;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.vr * dt;
      const floor = groundY - H * 0.02 + Math.sin(f.phase) * H * 0.03;
      if (f.y >= floor) {
        f.y = floor;
        f.landed = 0;
      }
    } else {
      f.landed += dt * (vitality > 0.5 ? 3 : 1);
    }
    const alpha = f.landed < 0 ? 1 : clamp01(1 - f.landed / 25) * (1 - groundSnow * 0.8);
    if (alpha <= 0 || f.x < -50 || f.x > W + 50) {
      falling.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = alpha;
    drawLeaf(f.x, f.y, f.rot, f.size, f.color);
    ctx.globalAlpha = 1;
  }

  // snow
  if (snowing && flakes.length < 250) {
    for (let i = 0; i < 3; i++) flakes.push({ x: rnd() * W, y: -5, r: range(1, 3), v: range(25, 60), phase: rnd() * 6.28 });
  }
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = flakes.length - 1; i >= 0; i--) {
    const s = flakes[i]!;
    s.y += s.v * dt;
    s.x += Math.sin(time + s.phase) * 15 * dt;
    if (s.y > H || (!snowing && s.y > groundY)) {
      flakes.splice(i, 1);
      continue;
    }
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  seasonEl.textContent = seasonName();
  mHappy.value = keys.up ? 1 : mood.happy;
  mSad.value = keys.down ? 1 : mood.sad;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp') keys.up = true;
  if (e.key === 'ArrowDown') keys.down = true;
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowUp') keys.up = false;
  if (e.key === 'ArrowDown') keys.down = false;
});

camBtn.addEventListener('click', async () => {
  camBtn.disabled = true;
  statusEl.textContent = 'Starting the camera and the face model…';
  try {
    await startMood(video, (m) => {
      mood = m;
      statusEl.textContent = m.face ? 'Watching your face. Smile, or look sad.' : 'No face in view.';
    });
    video.classList.add('on');
    camBtn.hidden = true;
  } catch (err) {
    console.error(err);
    camBtn.disabled = false;
    statusEl.textContent = 'No camera. Hold ↑ to smile, ↓ to frown.';
  }
});

// Debug and screenshot hook: window.__setVitality(0.4)
(window as unknown as { __setVitality: (v: number) => void }).__setVitality = (v: number) => {
  vitality = v;
};
