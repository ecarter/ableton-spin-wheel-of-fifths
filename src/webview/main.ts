// Webview UI for the Spin the Wheel of Fifths dialog (P3: spin + generate).
//
// P2 built the static interactive wheel; P3 makes it spin and generate:
//   - SPIN hub → seeded minor-weighted landing (spin.ts) → eased RAF rotation →
//     on land, fifths.keyToScale → generator.ts → a dark diatonic progression →
//     chord strip + canvas piano-roll preview.
//   - Clicking a wedge selects that key and regenerates (stable per key).
//   - Re-spin reshuffles the UNLOCKED chords to in-key alternatives; clicking a
//     card toggles its lock.
//
// Still to come: WebAudio audition + apply-to-Live (P4), full click-to-build
// (P5). Apply still closes cleanly without writing notes (the generated Note[]
// already lives in `state` — P4 sends it, since Note maps 1:1 to NoteDescription).
import { BEATS_PER_BAR, type Note, type Scale } from "../rhythm.js";
import { keyName, keyToScale, romanNumeral, type Key } from "../fifths.js";
import { startNebula } from "./nebula.js";
import { buildWheel } from "./wheel.js";
import { landedKey, landedAsKey } from "../spin.js";
import { generateChords, reshuffleUnlocked, slotsToNotes, type GeneratedProgression } from "../generator.js";

interface Ctx {
  notes: Note[];
  duration: number;
  name: string;
  beatsPerBar: number;
  tempo?: number;
  scale?: (Scale & { name?: string }) | null;
}

const ctx: Ctx = (window as unknown as { __CTX__?: Ctx }).__CTX__ ?? {
  notes: [],
  duration: BEATS_PER_BAR * 4,
  name: "(clip)",
  beatsPerBar: BEATS_PER_BAR,
};

const BARS = 4;
const beatsPerBar = ctx.beatsPerBar > 0 ? ctx.beatsPerBar : BEATS_PER_BAR;

// --- Live WebView bridge ----------------------------------------------------
function sendClose(result: unknown): void {
  const msg = { method: "close_and_send", params: [JSON.stringify(result)] };
  const w = window as unknown as {
    webkit?: { messageHandlers?: { live?: { postMessage(m: unknown): void } } };
    chrome?: { webview?: { postMessage(m: unknown): void } };
  };
  if (w.webkit?.messageHandlers?.live) w.webkit.messageHandlers.live.postMessage(msg);
  else if (w.chrome?.webview) w.chrome.webview.postMessage(msg);
}

const randSeed = (): number => (Math.random() * 0x7fffffff) >>> 0;
// Stable seed per key so clicking the same wedge always shows the same chords.
const seedForKey = (k: Key): number => ((k.pc << 1) | (k.mode === "minor" ? 1 : 0)) + 1;

// --- Themes -----------------------------------------------------------------
const THEMES = [
  { id: "midnight", color: "#7700ff" },
  { id: "twilight", color: "#3a7bd5" },
  { id: "noir", color: "#9aa0a6" },
  { id: "witchlight", color: "#1fd17a" },
  { id: "scarlet", color: "#ff3b3b" },
] as const;
const THEME_KEY = "swof.theme";

function applyTheme(id: string): void {
  document.documentElement.setAttribute("data-theme", id);
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    // localStorage can throw in locked-down WKWebView contexts — theme just
    // won't persist; not worth surfacing.
  }
  document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.theme === id));
  });
}

function buildThemeSwitcher(): void {
  const host = document.getElementById("themes");
  if (!host) return;
  for (const t of THEMES) {
    const b = document.createElement("button");
    b.className = "swatch";
    b.dataset.theme = t.id;
    b.style.background = t.color;
    b.title = t.id;
    b.addEventListener("click", () => applyTheme(t.id));
    host.append(b);
  }
  let saved = "midnight";
  try {
    saved = localStorage.getItem(THEME_KEY) ?? "midnight";
  } catch {
    /* default */
  }
  applyTheme(saved);
}

// --- Generation state -------------------------------------------------------
interface State {
  key: Key;
  scale: Scale;
  prog: GeneratedProgression;
}
let state: State | null = null;
let curRot = 0; // current rotor rotation (clockwise degrees)
let spinning = false;

function updateKeyPill(key: Key): void {
  // Bare note name + word, so a minor key reads "A minor" (not "Am minor").
  const label = document.getElementById("keyName");
  if (label) label.textContent = `${keyName(key.pc, "major")} ${key.mode}`;
}

/** Chord display name for a diatonic degree, e.g. "Am", "Dm", "C", "Bdim". */
function chordName(scale: Scale, degree: number, mode: Key["mode"]): string {
  const ivl = scale.intervals[((degree % 7) + 7) % 7]!;
  const rootPc = (((scale.root + ivl) % 12) + 12) % 12;
  const roman = romanNumeral(degree, mode);
  const suffix = roman.includes("°") ? "dim" : roman === roman.toUpperCase() ? "" : "m";
  return keyName(rootPc, "major") + suffix;
}

function renderStrip(): void {
  const cards = document.getElementById("cards");
  if (!cards || !state) return;
  const { prog, scale, key } = state;
  cards.replaceChildren(
    ...prog.slots.map((slot, i) => {
      const card = document.createElement("div");
      card.className = `card${slot.locked ? " locked" : ""}`;
      const rn = document.createElement("div");
      rn.className = "rn";
      rn.textContent = romanNumeral(slot.degree, key.mode);
      const name = document.createElement("div");
      name.className = "name";
      name.textContent = chordName(scale, slot.degree, key.mode);
      const dots = document.createElement("div");
      dots.className = "dots";
      dots.append(...[0, 1, 2].map(() => document.createElement("i")));
      const lock = document.createElement("div");
      lock.className = "lock";
      lock.textContent = slot.locked ? "🔒" : "🔓";
      card.addEventListener("click", () => {
        slot.locked = !slot.locked;
        renderStrip();
      });
      card.append(rn, name, dots, lock);
      card.dataset.i = String(i);
      return card;
    }),
  );
}

function drawRoll(): void {
  const c = document.getElementById("roll") as HTMLCanvasElement | null;
  if (!c || !state) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (w === 0 || h === 0) return;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);

  const notes = slotsToNotes(state.prog, state.scale);
  if (notes.length === 0) return;
  const totalBeats = state.prog.slots.reduce((m, s) => Math.max(m, s.start + s.span), 0) || BARS * beatsPerBar;
  const pitches = notes.map((n) => n.pitch);
  const lo = Math.min(...pitches) - 1;
  const hi = Math.max(...pitches) + 1;
  const span = Math.max(1, hi - lo);
  const rowH = Math.max(3, h / span - 1.5);

  for (const n of notes) {
    const x = (n.startTime / totalBeats) * w;
    const ww = Math.max(2, (n.duration / totalBeats) * w - 2);
    const y = h - ((n.pitch - lo) / span) * h;
    g.fillStyle = `rgba(255,150,210,${0.45 + 0.5 * ((n.velocity ?? 96) / 127)})`;
    g.fillRect(x + 1, y - rowH / 2, ww, rowH);
  }
}

/** Select a key, generate its progression with `seed`, refresh all readouts. */
function selectKey(key: Key, seed: number): void {
  const scale = keyToScale(key.pc, key.mode);
  const prog = generateChords({ scale, bars: BARS, beatsPerBar, mood: "dark", seed });
  state = { key, scale, prog };
  wheel.setSelected(key);
  updateKeyPill(key);
  renderStrip();
  drawRoll();
}

// --- Spin animation ---------------------------------------------------------
const easeOutQuart = (t: number): number => 1 - Math.pow(1 - t, 4);

function spin(): void {
  if (spinning) return;
  spinning = true;
  const seed = randSeed();
  const res = landedKey(seed, { minorBias: 0.78 });
  const from = curRot;
  const to = curRot + res.finalAngle;
  const startedAt = performance.now();

  const step = (now: number): void => {
    const t = Math.min(1, (now - startedAt) / res.durationMs);
    wheel.setRotation(from + (to - from) * easeOutQuart(t));
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      curRot = to;
      spinning = false;
      selectKey(landedAsKey(res), seed); // same seed ⇒ audition === apply (P4)
    }
  };
  requestAnimationFrame(step);
}

// --- Wiring -----------------------------------------------------------------
const canvas = document.getElementById("nebula") as HTMLCanvasElement | null;
const stopNebula = canvas ? startNebula(canvas) : () => {};

buildThemeSwitcher();

const wheel = buildWheel(
  (key) => {
    if (!spinning) selectKey(key, seedForKey(key));
  },
  spin,
);
document.getElementById("wheelWrap")?.append(wheel.el);

// Initial selection: A minor (the wheel's default focus).
selectKey(wheel.getSelected(), seedForKey(wheel.getSelected()));

document.getElementById("respin")?.addEventListener("click", () => {
  if (!state || spinning) return;
  state = { ...state, prog: reshuffleUnlocked(state.prog, randSeed()) };
  renderStrip();
  drawRoll();
});
document.getElementById("apply")?.addEventListener("click", () => {
  stopNebula();
  sendClose(null); // P4: send slotsToNotes(state.prog, state.scale) instead.
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    stopNebula();
    sendClose(null);
  }
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    spin();
  }
});
window.addEventListener("resize", drawRoll);
