// Webview UI for the Spin the Wheel of Fifths dialog (P4: + audition + apply).
//
// P2 built the static interactive wheel; P3 made it spin and generate; P4 adds
// a WebAudio preview and the real write-to-Live path:
//   - SPIN hub → seeded minor-weighted landing (spin.ts) → eased RAF rotation →
//     on land, fifths.keyToScale → generator.ts → a dark diatonic progression →
//     chord strip + canvas piano-roll preview.
//   - Clicking a wedge selects that key and regenerates (stable per key).
//   - Re-spin reshuffles the UNLOCKED chords to in-key alternatives; clicking a
//     card toggles its lock.
//   - Audition plays the staged chords through a small synth at the song tempo,
//     driving a roll playhead + the active-chord card highlight.
//   - Apply posts slotsToNotes(state.prog, state.scale) back to the host with the
//     chosen output target (replace / new clip / new track) + a key-stamped name;
//     the host (extension.ts applyResult) writes them. Note ≡ NoteDescription.
//   - Build mode (P5) flips the wheel into a chord palette: clicking a wedge
//     appends the diatonic chord nearest that wedge's root (degreeForPc → the
//     current scale) instead of re-keying; cards gain a remove ✕, plus Clear to
//     start from an empty strip. The key/scale stays anchored to the last spin.
import { BEATS_PER_BAR, type Note, type Scale } from "../rhythm.js";
import { keyName, keyToScale, progressionLabel, romanNumeral, type Key } from "../fifths.js";
import { startNebula, type Nebula } from "./nebula.js";
import { startSpinFx, type SpinFx } from "./spinfx.js";
import { buildWheel } from "./wheel.js";
import { landedKey, landedAsKey } from "../spin.js";
import {
  appendChord,
  degreeForPc,
  generateChords,
  relayout,
  removeSlot,
  reshuffleUnlocked,
  slotsToNotes,
  type GeneratedProgression,
} from "../generator.js";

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
// Cosmic theme set (distinct from the Midnight Tools sibling's names). `color` is
// the menu swatch; `tint`/`tintAmt` recolour the nebula background toward the
// accent so it matches the rest of the UI.
const THEMES = [
  // Vortex (default) leaves the nebula UNtinted (amt 0) so it keeps the original
  // rich multi-colour palette; its accent is already purple/magenta.
  { id: "vortex", color: "#7700ff", tint: [0.62, 0.2, 0.98], tintAmt: 0 },
  { id: "pulsar", color: "#3a7bd5", tint: [0.25, 0.52, 0.92], tintAmt: 0.62 },
  { id: "eclipse", color: "#9aa0a6", tint: [0.72, 0.74, 0.8], tintAmt: 0.8 },
  { id: "aurora", color: "#1fd17a", tint: [0.16, 0.86, 0.52], tintAmt: 0.6 },
  { id: "supernova", color: "#ff3b3b", tint: [1.0, 0.27, 0.22], tintAmt: 0.62 },
] as const;
const THEME_KEY = "swof.theme";
const DEFAULT_THEME = "vortex";

function applyTheme(id: string): void {
  // The #themeBtn dot recolours automatically — it's painted from --c-a/--c-b,
  // which the [data-theme] switch updates. We only flag the active menu option
  // and push the matching tint to the nebula so the background matches too.
  document.documentElement.setAttribute("data-theme", id);
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    // localStorage can throw in locked-down WKWebView contexts — theme just
    // won't persist; not worth surfacing.
  }
  document.querySelectorAll<HTMLElement>(".theme-opt").forEach((o) => {
    o.setAttribute("aria-pressed", String(o.dataset.theme === id));
  });
  const theme = THEMES.find((t) => t.id === id);
  if (theme) nebula.setTint(theme.tint[0], theme.tint[1], theme.tint[2], theme.tintAmt);
}

function buildThemeSwitcher(): void {
  const btn = document.getElementById("themeBtn");
  const menu = document.getElementById("themeMenu");
  if (!btn || !menu) return;
  const close = (): void => {
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
  };
  const open = (): void => {
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
  };
  for (const t of THEMES) {
    const opt = document.createElement("button");
    opt.className = "theme-opt";
    opt.dataset.theme = t.id;
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = t.color;
    const label = document.createElement("span");
    label.textContent = t.id.charAt(0).toUpperCase() + t.id.slice(1);
    opt.append(sw, label);
    opt.addEventListener("click", () => {
      applyTheme(t.id);
      close();
    });
    menu.append(opt);
  }
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.hidden) open();
    else close();
  });
  // Dismiss on an outside click, or on Escape (captured so it closes the menu
  // before the dialog-level Escape handler would close the whole dialog).
  document.addEventListener("click", (e) => {
    if (!menu.hidden && e.target !== btn && !menu.contains(e.target as Node)) close();
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !menu.hidden) {
        e.stopPropagation();
        close();
      }
    },
    true,
  );
  let saved = DEFAULT_THEME;
  try {
    saved = localStorage.getItem(THEME_KEY) ?? DEFAULT_THEME;
  } catch {
    /* default */
  }
  // Guard against an unknown/renamed stored id so it can't silently skip the tint.
  if (!THEMES.some((t) => t.id === saved)) saved = DEFAULT_THEME;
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
let building = false; // P5: wheel-as-chord-palette mode (clicks append, not re-key)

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
  // Empty strip while building: prompt instead of a blank gap.
  if (building && prog.slots.length === 0) {
    const hint = document.createElement("div");
    hint.className = "cards-hint";
    hint.textContent = "Click wedges to add chords";
    cards.replaceChildren(hint);
    return;
  }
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
      // Remove ✕ — CSS only shows it in build mode; stop the click from also
      // toggling the card's lock.
      const remove = document.createElement("button");
      remove.className = "remove";
      remove.type = "button";
      remove.textContent = "✕";
      remove.title = "Remove chord";
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
        removeSlotAt(i);
      });
      card.addEventListener("click", () => {
        slot.locked = !slot.locked;
        renderStrip();
      });
      card.append(rn, name, dots, lock, remove);
      card.dataset.i = String(i);
      return card;
    }),
  );
}

/** Total length of the staged progression in beats (clip-sizing + roll scale). */
function progLength(): number {
  if (!state) return BARS * beatsPerBar;
  return state.prog.slots.reduce((m, s) => Math.max(m, s.start + s.span), 0) || BARS * beatsPerBar;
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
  const totalBeats = progLength();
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

  // Audition playhead: a bright vertical line swept by the audio clock.
  if (playheadBeat != null && playheadBeat >= 0) {
    const px = (playheadBeat / totalBeats) * w;
    if (px <= w + 1) {
      g.fillStyle = "rgba(255,255,255,.9)";
      g.fillRect(px, 0, 1.5, h);
    }
  }
}

/** Select a key, generate its progression with `seed`, refresh all readouts. */
function selectKey(key: Key, seed: number): void {
  stopAudition(); // the staged chords are about to change out from under it
  const scale = keyToScale(key.pc, key.mode);
  const prog = generateChords({ scale, bars: BARS, beatsPerBar, mood: "dark", seed });
  state = { key, scale, prog };
  wheel.setSelected(key);
  updateKeyPill(key);
  renderStrip();
  drawRoll();
}

// --- Build mode (P5): hand-assemble a progression from wheel clicks -----------
/** Flip build mode on/off, syncing the toggle, Clear button, and body class. */
function setBuilding(on: boolean): void {
  building = on;
  document.body.classList.toggle("building", on);
  const btn = document.getElementById("build");
  btn?.classList.toggle("active", on);
  btn?.setAttribute("aria-pressed", String(on));
  const clear = document.getElementById("clear");
  if (clear) (clear as HTMLButtonElement).hidden = !on;
  renderStrip(); // show/hide the empty-state hint
}

/** Append the chord under a clicked wedge, snapped diatonic to the current key. */
function appendFromKey(key: Key): void {
  if (!state) return;
  stopAudition(); // the staged chords are about to change
  const degree = degreeForPc(state.scale, key.pc);
  state = { ...state, prog: appendChord(state.prog, degree, beatsPerBar) };
  // Clicking a wedge runs the wheel's own setSelected first; keep the halo +
  // highlight anchored on the home key rather than wherever we just clicked.
  wheel.setSelected(state.key);
  renderStrip();
  drawRoll();
}

/** Remove the chord card at `i` and close the gap it left in the timeline. */
function removeSlotAt(i: number): void {
  if (!state) return;
  stopAudition();
  state = { ...state, prog: relayout(removeSlot(state.prog, i), beatsPerBar) };
  renderStrip();
  drawRoll();
}

/** Empty the strip to build a progression from scratch. */
function clearProg(): void {
  if (!state) return;
  stopAudition();
  state = { ...state, prog: { ...state.prog, slots: [] } };
  renderStrip();
  drawRoll();
}

// --- Spin animation ---------------------------------------------------------
const SPIN_SLOWDOWN = 1.25; // stretch the eased spin so start + stop feel gentler
const PEG_STEP = 15; // degrees between rim pegs (24 pegs) — one tick per crossing
// The nebula keeps only a GENTLE field zoom (the discrete spinfx particles carry
// the "sucked in" motion); these are intentionally small.
const SUCK = 0.22; // peak inward star-warp while winding up
const EXPLODE = 0.3; // peak outward burst on the landing

// Eased spin with a gentle launch AND a long settle (both endpoints have ~zero
// velocity): a cubic ease-in crossfaded into a quart ease-out. Slower at both
// ends than a bare easeOut, which started at full speed.
function easeSpin(t: number): number {
  const easeIn = t * t * t;
  const easeOut = 1 - Math.pow(1 - t, 4);
  const w = t * t * (3 - 2 * t); // smoothstep: ease-in early, ease-out late
  return easeIn * (1 - w) + easeOut * w;
}

// Star-vortex envelope over spin progress: drawn toward the wheel centre as it
// winds up (positive = suck in), bursting outward on the landing (negative),
// relaxed to rest by the end. Smoothstep-interpolated keyframes.
function spinWarp(t: number): number {
  const kf: [number, number][] = [
    [0, 0],
    [0.5, SUCK],
    [0.78, SUCK],
    [0.92, -EXPLODE],
    [1, 0],
  ];
  for (let i = 1; i < kf.length; i++) {
    const [t1, v1] = kf[i]!;
    if (t <= t1) {
      const [t0, v0] = kf[i - 1]!;
      const u = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * (u * u * (3 - 2 * u));
    }
  }
  return 0;
}

function spin(): void {
  if (spinning) return;
  stopAudition(); // don't leave a preview sounding while the wheel turns
  spinning = true;
  wheel.el.classList.add("spinning"); // speed up the chevron blink
  const seed = randSeed();
  const res = landedKey(seed, { minorBias: 0.78 });
  const from = curRot;
  const to = curRot + res.finalAngle;
  const durationMs = res.durationMs * SPIN_SLOWDOWN;
  const startedAt = performance.now();
  let lastPeg = Math.floor(from / PEG_STEP);
  let prevRot = from;

  // Fire the gravity particles, converging on the wheel's screen centre.
  const box = wheel.el.getBoundingClientRect();
  spinfx.burst(box.left + box.width / 2, box.top + box.height / 2, durationMs);

  const step = (now: number): void => {
    const t = Math.min(1, (now - startedAt) / durationMs);
    const rot = from + (to - from) * easeSpin(t);
    wheel.setRotation(rot);

    // Ratchet: tick once each time a peg crosses the flapper. The rate falls
    // with the wheel's deceleration — the wheel-of-fortune slowing-tick.
    const peg = Math.floor(rot / PEG_STEP);
    if (peg > lastPeg) {
      lastPeg = peg;
      if (t < 0.995) playPegClick();
    }

    // Gentle background zoom only (the spinfx particles carry the real motion):
    // a light field warp with a touch of swirl tracking the wheel's speed.
    const swirl = (rot - prevRot) * 0.006;
    prevRot = rot;
    nebula.setWarp(spinWarp(t), swirl);

    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      curRot = to;
      spinning = false;
      wheel.el.classList.remove("spinning");
      nebula.setWarp(0, 0);
      selectKey(landedAsKey(res), seed); // same seed ⇒ audition === apply (P4)
    }
  };
  requestAnimationFrame(step);
}

// --- Audition (WebAudio synth preview + playhead) ---------------------------
// Ported from the Midnight Tools sibling: a tiny detuned-triangle voice per note,
// scheduled on the AudioContext clock at the song tempo, with a rAF loop mapping
// the clock back to beats to drive the roll playhead + active-chord card.
let audioCtx: AudioContext | null = null;
let auditionVoices: { stop(at: number): void }[] = [];
let auditionEndTimer: number | null = null;
let auditioning = false;
let auditionT0 = 0; // ac.currentTime at beat 0 (after the lead-in)
let auditionSpb = 0.5; // seconds per beat
let auditionRaf: number | null = null;
let playheadBeat: number | null = null;
const midiToFreq = (p: number): number => 440 * Math.pow(2, (p - 69) / 12);

/** Lazily create (and reuse) the shared AudioContext for audition + peg clicks. */
function getAudioCtx(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const AC = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = AC.AudioContext ?? AC.webkitAudioContext;
  if (!Ctor) return null;
  audioCtx = new Ctor();
  return audioCtx;
}

// A short tonal "tok" — the flapper arm clicking off a peg. A triangle blip with
// a fast pitch drop and an exponential gain envelope (no hard onset, so it never
// pops/crackles). De-duped to ~45/s so rapid peg crossings at peak speed don't
// pile into a glitchy buzz; the ratchet thins out naturally as the wheel slows.
let lastClickAt = 0;
function playPegClick(): void {
  const ac = getAudioCtx();
  if (!ac) return;
  void ac.resume?.();
  const t = ac.currentTime;
  if (t - lastClickAt < 0.022) return; // collapse overlapping crossings
  lastClickAt = t;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(2300 + Math.random() * 300, t);
  o.frequency.exponentialRampToValueAtTime(820, t + 0.018);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.002); // soft attack, no click-pop
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.06);
}

function setAuditionUI(on: boolean): void {
  auditioning = on;
  document.getElementById("audition")?.classList.toggle("playing", on);
  const ic = document.getElementById("audIcon");
  const label = document.getElementById("audLabel");
  if (ic) ic.textContent = on ? "◼" : "▶";
  if (label) label.textContent = on ? "Stop" : "Audition";
}

function stopAudition(): void {
  if (auditionEndTimer !== null) {
    clearTimeout(auditionEndTimer);
    auditionEndTimer = null;
  }
  if (auditionRaf !== null) {
    cancelAnimationFrame(auditionRaf);
    auditionRaf = null;
  }
  const now = audioCtx ? audioCtx.currentTime : 0;
  for (const v of auditionVoices) v.stop(now);
  auditionVoices = [];
  setAuditionUI(false);
  playheadBeat = null;
  setPlayingChord(null);
  drawRoll(); // clear the playhead
}

/** Drive the playhead + active-chord highlight from the audio clock. */
function auditionTick(): void {
  if (!auditioning || !audioCtx) return;
  playheadBeat = (audioCtx.currentTime - auditionT0) / auditionSpb;
  drawRoll();
  setPlayingChord(playheadBeat);
  auditionRaf = requestAnimationFrame(auditionTick);
}

/** Light up the chord card whose slot span the playhead is inside (null = none). */
function setPlayingChord(beat: number | null): void {
  let active = -1;
  if (beat != null && state) {
    active = state.prog.slots.findIndex(
      (s) => beat >= s.start - 1e-6 && beat < s.start + s.span - 1e-6,
    );
  }
  document.querySelectorAll<HTMLElement>("#cards .card").forEach((card, i) => {
    card.classList.toggle("playing", i === active);
  });
}

function makeVoice(
  ac: AudioContext,
  dest: AudioNode,
  freq: number,
  vel: number,
  start: number,
  dur: number,
): { stop(at: number): void } {
  const g = ac.createGain();
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1900;
  lp.Q.value = 0.6;
  lp.connect(g);
  g.connect(dest);
  const oscs: OscillatorNode[] = [];
  for (const detune of [-4, 4]) {
    const o = ac.createOscillator();
    o.type = "triangle";
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(lp);
    oscs.push(o);
  }
  const peak = 0.5 + 0.5 * vel;
  const atk = 0.012;
  const rel = 0.18;
  const susEnd = start + dur;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(peak, start + atk);
  g.gain.setValueAtTime(peak, Math.max(start + atk, susEnd - rel));
  g.gain.linearRampToValueAtTime(0, susEnd);
  for (const o of oscs) {
    o.start(start);
    o.stop(susEnd + 0.02);
  }
  return {
    stop(at: number) {
      const t = Math.max(at, ac.currentTime);
      try {
        g.gain.cancelScheduledValues(t);
        g.gain.linearRampToValueAtTime(0, t + 0.05);
        for (const o of oscs) o.stop(t + 0.06);
      } catch {
        /* already finished */
      }
    },
  };
}

function toggleAudition(): void {
  if (auditioning) return stopAudition();
  if (spinning || !state) return;
  const notes = slotsToNotes(state.prog, state.scale);
  if (!notes.length) return;
  const ac = getAudioCtx();
  if (!ac) return;
  void ac.resume?.();
  const spb = 60 / (ctx.tempo && ctx.tempo > 0 ? ctx.tempo : 120);
  const t0 = ac.currentTime + 0.06;
  const master = ac.createGain();
  master.gain.value = 0.16;
  master.connect(ac.destination);
  let end = t0;
  for (const n of notes) {
    const start = t0 + n.startTime * spb;
    const dur = Math.max(0.05, n.duration * spb);
    end = Math.max(end, start + dur);
    auditionVoices.push(makeVoice(ac, master, midiToFreq(n.pitch), (n.velocity ?? 100) / 127, start, dur));
  }
  auditionT0 = t0;
  auditionSpb = spb;
  setAuditionUI(true);
  auditionRaf = requestAnimationFrame(auditionTick);
  const ms = Math.max(0, (end - ac.currentTime + 0.4) * 1000);
  auditionEndTimer = window.setTimeout(() => {
    auditionEndTimer = null;
    stopAudition();
  }, ms);
}

// --- Apply ------------------------------------------------------------------
function outputTarget(): "replace" | "newClip" | "newTrack" {
  const v = (document.getElementById("target") as HTMLSelectElement | null)?.value;
  return v === "newClip" || v === "newTrack" ? v : "replace";
}

/** Post the staged chords to the host, which writes them to the chosen target. */
function apply(): void {
  if (!state) return;
  const notes = slotsToNotes(state.prog, state.scale);
  if (!notes.length) return; // host also backstops empty notes
  stopAudition();
  nebula.stop();
  spinfx.stop();
  sendClose({
    notes,
    target: outputTarget(),
    length: progLength(),
    name: progressionLabel(state.key.pc, state.key.mode, state.prog.slots.map((s) => s.degree)),
  });
}

// --- Wiring -----------------------------------------------------------------
const canvas = document.getElementById("nebula") as HTMLCanvasElement | null;
const nebula: Nebula = canvas ? startNebula(canvas) : { stop() {}, setWarp() {}, setTint() {} };
const fxCanvas = document.getElementById("spinfx") as HTMLCanvasElement | null;
const spinfx: SpinFx = fxCanvas ? startSpinFx(fxCanvas) : { burst() {}, stop() {} };

buildThemeSwitcher();

const wheel = buildWheel(
  (key) => {
    if (spinning) return;
    if (building) appendFromKey(key);
    else selectKey(key, seedForKey(key));
  },
  spin,
);
document.getElementById("wheelWrap")?.append(wheel.el);

// Initial selection: A minor (the wheel's default focus).
selectKey(wheel.getSelected(), seedForKey(wheel.getSelected()));

document.getElementById("respin")?.addEventListener("click", () => {
  if (!state || spinning) return;
  stopAudition(); // the staged chords change underneath it
  state = { ...state, prog: reshuffleUnlocked(state.prog, randSeed()) };
  renderStrip();
  drawRoll();
});
document.getElementById("audition")?.addEventListener("click", toggleAudition);
document.getElementById("build")?.addEventListener("click", () => {
  if (spinning) return;
  setBuilding(!building);
});
document.getElementById("clear")?.addEventListener("click", () => {
  if (!spinning) clearProg();
});
document.getElementById("apply")?.addEventListener("click", apply);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    stopAudition();
    nebula.stop();
    spinfx.stop();
    sendClose(null);
    return;
  }
  // Space/Enter spin the wheel (the dialog's primary gesture). Skip when a
  // control that has its own Space/Enter semantics is focused, so the select
  // and buttons still work by keyboard.
  if (e.key === " " || e.key === "Enter") {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "SELECT" || tag === "BUTTON" || tag === "OPTION") return;
    e.preventDefault();
    spin();
  }
});
window.addEventListener("resize", drawRoll);
