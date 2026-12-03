// Pure chord-progression generator for Midnight Tools' "Generate" mode.
//
// Like rhythm.ts this has NO dependency on @ableton-extensions/sdk: it only
// imports the shared Note/Scale types and the scaleStep helper. It produces
// block chords (one or two sustained chords per bar) as Note[], which then feed
// the EXACT same reRhythm/voicing/swing/humanize pipeline as Transform mode —
// the generator decides the harmony, the transforms decide the feel.
//
// Everything is diatonic to the chosen scale: a chord on scale-degree d is the
// scale tones at d, d+2, d+4 (+d+6 for a 7th), so the quality (minor, major,
// diminished…) falls out of the scale automatically and is always in key.
// Deterministic for a given seed (mulberry32) so previews are stable and tests
// are exact.
import { revoice, scaleStep, type Note, type Scale, type VoicingStyle } from "./rhythm.js";

export type Mood = "dark" | "melancholy" | "tense" | "dreamy";

export const MOOD_LABELS: Record<Mood, string> = {
  dark: "Dark",
  melancholy: "Melancholy",
  tense: "Tense",
  dreamy: "Dreamy",
};

// Per-mood accent for the 2×2 color grid (design "Midnight Tools — Generate"):
// Dark = blue, Melancholy = purple, Tense = maroon, Dreamy = teal.
export const MOOD_COLORS: Record<Mood, string> = {
  dark: "#3b82f6",
  melancholy: "#a855f7",
  tense: "#b3324a",
  dreamy: "#2dd4bf",
};

// Chord size and chords-per-bar are now explicit user choices (the old
// complexity slider is gone), so a mood only biases the candidate progressions
// (0-indexed scale degrees, 0 = tonic) and the register.
interface MoodSpec {
  progressions: number[][];
  octave: number; // MIDI octave for the chord root (octave*12 + rootPc)
}

const MOODS: Record<Mood, MoodSpec> = {
  dark: { progressions: [[0, 3, 4, 0], [0, 5, 2, 4], [0, 0, 5, 4]], octave: 4 },
  melancholy: { progressions: [[0, 5, 2, 6], [0, 6, 5, 4], [5, 2, 6, 4]], octave: 4 },
  tense: { progressions: [[0, 1, 4, 0], [0, 6, 1, 4], [1, 4, 0, 6]], octave: 3 },
  dreamy: { progressions: [[0, 3, 5, 4], [0, 4, 5, 3], [5, 3, 0, 4]], octave: 4 },
};

export type ChordType = "triads" | "sevenths";
export type Density = "one" | "two"; // chords per bar

// Per-chord extension applied before inversion/voicing. sus2/sus4 replace the
// 3rd; add9 stacks the 9th on top. "none" = the plain diatonic stack.
export type ChordExtension = "none" | "add9" | "sus2" | "sus4";

export const EXTENSION_LABELS: Record<ChordExtension, string> = {
  none: "none",
  add9: "add9",
  sus2: "sus2",
  sus4: "sus4",
};

/** Small deterministic PRNG (mulberry32). Returns floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rootMidi(scale: Scale, octave: number): number {
  return octave * 12 + (((scale.root % 12) + 12) % 12);
}

/**
 * Diatonic chord stacked in thirds on the given scale degree. Pure.
 * size 3 = triad, 4 = seventh. Pitches ascend; quality follows the scale.
 */
export function diatonicChord(scale: Scale, degree: number, size: 3 | 4, octave: number): number[] {
  const base = rootMidi(scale, octave);
  const steps = size === 4 ? [0, 2, 4, 6] : [0, 2, 4];
  return steps.map((s) => scaleStep(base, degree + s, scale));
}

/**
 * In-key substitutes for a chord on scale degree `degree` (0-indexed). Returns
 * an ordered, de-duplicated list of diatonic degrees with the original FIRST, so
 * a UI can place the generated chord at index 0 and cycle through alternatives.
 * Pure — depends only on degree arithmetic (mod 7), so every result is diatonic
 * to whatever scale the chord is later built against; the quality falls out of
 * the scale. The substitutes are the classic third-relatives that share two of
 * three chord tones (mediant above d+2, mediant below d−2 ≡ d+5) plus the
 * subdominant-region neighbour (d+4) for a little more reach.
 */
export function chordAlternatives(degree: number): number[] {
  const d = ((degree % 7) + 7) % 7;
  return [...new Set([d, (d + 5) % 7, (d + 2) % 7, (d + 4) % 7])];
}

// One harmonic slot in a generated progression: a scale degree placed at a
// point in time, plus the in-key alternatives a chord card can cycle through.
// This is the source-of-truth the chord grid edits; slotsToNotes() renders it.
export interface ChordSlot {
  degree: number; // chosen scale degree (0-indexed); the rendered chord
  start: number; // beats
  span: number; // beats until the next slot
  velocity: number;
  alternatives: number[]; // in-key degrees to cycle (chosen degree is one of them)
  // ---- Per-chord overrides (all optional; absent = the global/default) ----
  voicing?: VoicingStyle; // overrides the progression's Default Voicing
  inversion?: number; // 0 = root position, 1 = 1st, … (ignored when smooth is on)
  bass?: number | null; // slash-bass scale degree placed an octave below; null = none
  extension?: ChordExtension; // add9 / sus2 / sus4 (default "none")
  locked?: boolean; // pinned: regeneration / reshuffles leave this chord untouched
}

export interface GeneratedProgression {
  slots: ChordSlot[];
  size: 3 | 4; // 3 = triad, 4 = seventh
  octave: number; // MIDI octave the chord roots sit in (mood-derived register)
}

export interface GenerateOptions {
  scale: Scale;
  bars: number;
  beatsPerBar?: number;
  mood: Mood;
  chordType?: ChordType; // triads (default) vs diatonic 7ths
  density?: Density; // one chord per bar (default) vs two
  seed?: number; // deterministic; default 1
}

/**
 * Build the structured progression (one sustained chord per bar, or two when
 * density is "two" — the second borrows the next progression degree for
 * motion). Pure & deterministic for a given seed. This is the harmony layer the
 * chord grid edits; call slotsToNotes() to render it for the feel pipeline.
 */
export function generateChords(opts: GenerateOptions): GeneratedProgression {
  const bars = Math.max(1, Math.floor(opts.bars));
  const bpb = opts.beatsPerBar && opts.beatsPerBar > 0 ? opts.beatsPerBar : 4;
  const spec = MOODS[opts.mood];
  const rng = mulberry32(opts.seed ?? 1);

  const prog = spec.progressions[Math.floor(rng() * spec.progressions.length)]!;
  const size: 3 | 4 = opts.chordType === "sevenths" ? 4 : 3;
  const twoPerBar = opts.density === "two";

  const slots: ChordSlot[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const perBar = twoPerBar ? 2 : 1;
    for (let s = 0; s < perBar; s++) {
      // The second slot borrows the next progression degree so the bar moves.
      const degree = s === 0 ? prog[bar % prog.length]! : prog[(bar + 1) % prog.length]!;
      const start = bar * bpb + (s * bpb) / perBar;
      const span = bpb / perBar;
      const velocity = 88 + Math.floor(rng() * 16); // 88..103, subtle variation
      slots.push({ degree, start, span, velocity, alternatives: chordAlternatives(degree) });
    }
  }
  return { slots, size, octave: spec.octave };
}

/**
 * Relative scale-step offsets (added to the slot degree) for a chord's tones,
 * before inversion/voicing. Plain chords stack thirds ([0,2,4] / [0,2,4,6]);
 * sus2/sus4 swap the 3rd (offset 2) for the 2nd/4th (offset 1/3); add9 appends
 * the 9th (offset 8 — the 2nd, an octave up). Pure.
 */
function chordRelSteps(size: 3 | 4, ext: ChordExtension): number[] {
  const stack = size === 4 ? [0, 2, 4, 6] : [0, 2, 4];
  if (ext === "sus2") return stack.map((s) => (s === 2 ? 1 : s));
  if (ext === "sus4") return stack.map((s) => (s === 2 ? 3 : s));
  if (ext === "add9") return [...stack, 8];
  return stack;
}

/**
 * Invert an ascending pitch set: move the lowest `n` voices up an octave, one at
 * a time (n=1 → 1st inversion, n=2 → 2nd, …). `n` is clamped to [0, voices−1] so
 * it never wraps back to root position. Pure; result is ascending + de-duped.
 */
export function invert(pitches: number[], n: number): number[] {
  const asc = [...new Set(pitches)].sort((a, b) => a - b);
  const k = Math.min(Math.max(0, Math.floor(n)), Math.max(0, asc.length - 1));
  const out = [...asc];
  for (let i = 0; i < k; i++) {
    out.push(out.shift()! + 12);
    out.sort((a, b) => a - b);
  }
  return out;
}

/**
 * Build one slot's pitches with an explicit voicing + inversion: extension →
 * inversion → voicing → optional slash-bass (a scale degree placed an octave
 * below). Pure. `voiceLeadInv`, when given, overrides the slot's own inversion
 * (used by the Smooth voice-leading pass).
 */
function renderSlotPitches(
  slot: ChordSlot,
  prog: GeneratedProgression,
  scale: Scale,
  voicing: VoicingStyle,
  inversion: number,
): number[] {
  const base = rootMidi(scale, prog.octave);
  const steps = chordRelSteps(prog.size, slot.extension ?? "none");
  let pitches = [...new Set(steps.map((s) => scaleStep(base, slot.degree + s, scale)))].sort(
    (a, b) => a - b,
  );
  pitches = invert(pitches, inversion);
  pitches = revoice(pitches, voicing);
  if (slot.bass != null) {
    const bp = scaleStep(rootMidi(scale, prog.octave - 1), slot.bass, scale);
    if (!pitches.includes(bp)) pitches = [bp, ...pitches];
  }
  return [...new Set(pitches)].sort((a, b) => a - b);
}

/** Resolved pitches for a slot honouring its own overrides + the default voicing. */
export function slotPitches(
  slot: ChordSlot,
  prog: GeneratedProgression,
  scale: Scale,
  defaultVoicing: VoicingStyle = "close",
): number[] {
  return renderSlotPitches(slot, prog, scale, slot.voicing ?? defaultVoicing, slot.inversion ?? 0);
}

/**
 * Voice-leading cost between two pitch sets: the sum of each note's distance to
 * its nearest neighbour in the other set, both directions. Lower = less motion.
 */
function voiceLeadCost(a: number[], b: number[]): number {
  const near = (xs: number[], ys: number[]) =>
    xs.reduce((s, x) => s + Math.min(...ys.map((y) => Math.abs(x - y))), 0);
  return near(a, b) + near(b, a);
}

export interface RenderOptions {
  /** Default voicing for slots without their own override. */
  defaultVoicing?: VoicingStyle;
  /** Auto-pick each chord's inversion to minimise motion from the previous one. */
  smooth?: boolean;
}

/**
 * Render a structured progression (possibly with swapped/edited chords) to the
 * Note[] shape Transform consumes, so the feel pipeline applies unchanged. Each
 * slot's per-chord overrides (voicing/inversion/extension/slash-bass) are baked
 * in here; with `smooth`, inversions are chosen to minimise voice movement from
 * the previous chord (overriding per-card inversions). Pure.
 */
export function slotsToNotes(
  prog: GeneratedProgression,
  scale: Scale,
  opts: RenderOptions = {},
): Note[] {
  const defaultVoicing = opts.defaultVoicing ?? "close";
  const notes: Note[] = [];
  let prev: number[] | null = null;
  for (const slot of prog.slots) {
    const voicing = slot.voicing ?? defaultVoicing;
    let pitches: number[];
    if (opts.smooth && prev) {
      // Try every inversion, keep the one closest to the previous chord.
      let best: number[] | null = null;
      let bestCost = Infinity;
      for (let inv = 0; inv < 4; inv++) {
        const cand = renderSlotPitches(slot, prog, scale, voicing, inv);
        const cost = voiceLeadCost(cand, prev);
        if (cost < bestCost) {
          bestCost = cost;
          best = cand;
        }
      }
      pitches = best!;
    } else {
      pitches = renderSlotPitches(slot, prog, scale, voicing, slot.inversion ?? 0);
    }
    prev = pitches;
    for (const pitch of pitches) {
      notes.push({ pitch, startTime: slot.start, duration: slot.span, velocity: slot.velocity });
    }
  }
  return notes;
}

/**
 * Generate a diatonic block-chord progression as Note[]. Convenience wrapper
 * over generateChords + slotsToNotes for callers (and tests) that only need the
 * flat notes. Pure & deterministic for a given seed.
 */
export function generateProgression(opts: GenerateOptions): Note[] {
  return slotsToNotes(generateChords(opts), opts.scale);
}

/**
 * Copy locked slots from `prev` onto a freshly generated `next` (matched by
 * index): a locked chord's harmony + per-chord overrides survive regeneration,
 * while its timing (start/span) follows the new layout. No-op when the two
 * progressions differ in length (e.g. bars/density changed). Pure.
 */
export function preserveLocked(
  next: GeneratedProgression,
  prev: GeneratedProgression | null,
): GeneratedProgression {
  if (!prev || prev.slots.length !== next.slots.length) return next;
  const slots = next.slots.map((s, i) => {
    const p = prev.slots[i]!;
    return p.locked ? { ...p, start: s.start, span: s.span } : s;
  });
  return { ...next, slots };
}

/**
 * Produce a variation by re-rolling ONLY the unlocked slots' chords to other
 * in-key alternatives (locked slots — and every slot's per-chord overrides —
 * are untouched). Deterministic for a given seed. Pure.
 */
export function reshuffleUnlocked(prog: GeneratedProgression, seed: number): GeneratedProgression {
  const rng = mulberry32(seed >>> 0);
  const slots = prog.slots.map((s) => {
    if (s.locked || s.alternatives.length < 2) return { ...s };
    return { ...s, degree: s.alternatives[Math.floor(rng() * s.alternatives.length)] ?? s.degree };
  });
  return { ...prog, slots };
}

// --- Click-to-build (P5): hand-assemble a progression by clicking wheel wedges -

/**
 * The scale degree (0–6) whose pitch-class matches `pc`, so a clicked wheel wedge
 * maps to a chord that's diatonic to the current key. A chromatic pc (one not in
 * the scale) snaps to the nearest degree by circular semitone distance, ties going
 * to the lower degree — every click yields an in-key chord. Pure.
 */
export function degreeForPc(scale: Scale, pc: number): number {
  const target = ((pc % 12) + 12) % 12;
  let bestDeg = 0;
  let bestDist = Infinity;
  for (let d = 0; d < scale.intervals.length; d++) {
    const dpc = ((((scale.root + scale.intervals[d]!) % 12) + 12) % 12);
    if (dpc === target) return d;
    const dist = Math.min((dpc - target + 12) % 12, (target - dpc + 12) % 12);
    if (dist < bestDist) {
      bestDist = dist;
      bestDeg = d;
    }
  }
  return bestDeg;
}

/**
 * Append a chord on scale degree `degree` to the end of a progression, occupying
 * one bar right after the last slot (contiguous regardless of the existing
 * layout). Default velocity 96; its in-key alternatives are filled in so the new
 * card cycles like a generated one. Pure — returns a new progression.
 */
export function appendChord(
  prog: GeneratedProgression,
  degree: number,
  beatsPerBar = 4,
): GeneratedProgression {
  const bpb = beatsPerBar > 0 ? beatsPerBar : 4;
  const last = prog.slots[prog.slots.length - 1];
  const start = last ? last.start + last.span : 0;
  const slot: ChordSlot = {
    degree: ((degree % 7) + 7) % 7,
    start,
    span: bpb,
    velocity: 96,
    alternatives: chordAlternatives(degree),
  };
  return { ...prog, slots: [...prog.slots, slot] };
}

/** Remove the slot at `index` (out-of-range index = no-op). Pure. */
export function removeSlot(prog: GeneratedProgression, index: number): GeneratedProgression {
  if (index < 0 || index >= prog.slots.length) return prog;
  return { ...prog, slots: prog.slots.filter((_, i) => i !== index) };
}

/**
 * Re-tile slots so they play back-to-back from beat 0 with no gaps, preserving
 * each slot's own span (used after a removal punches a hole in the timeline).
 * Pure.
 */
export function relayout(prog: GeneratedProgression, beatsPerBar = 4): GeneratedProgression {
  const bpb = beatsPerBar > 0 ? beatsPerBar : 4;
  let t = 0;
  const slots = prog.slots.map((s) => {
    const span = s.span > 0 ? s.span : bpb;
    const r = { ...s, start: t, span };
    t += span;
    return r;
  });
  return { ...prog, slots };
}
