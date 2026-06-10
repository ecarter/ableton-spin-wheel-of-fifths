// Pure circle-of-fifths geometry — the only genuinely new logic this extension
// adds over its Midnight Tools sibling.
//
// Like rhythm.ts / generator.ts / chordmodel.ts this has NO dependency on
// @ableton-extensions/sdk: it's plain pitch-class arithmetic, unit-tested on
// any Node. It owns three things:
//   1. Where each key sits on the wheel  (angleForKey / keyAtAngle).
//   2. What "in key" means geometrically  (relativeMinor / relativeMajor /
//      neighborhood) — proximity on the wheel == harmonic proximity.
//   3. The bridge to the generator  (keyToScale): hand a Scale to the unchanged
//      generator.ts so a landed/clicked key drives the existing harmony engine.
// Plus roman-numeral + key labelling for the clip name ("Am · i–iv–v–i").
//
// The wheel is two concentric rings: 12 MAJOR wedges on the outer ring in
// ascending fifths (C→G→D→…), and each major wedge's RELATIVE MINOR on the inner
// ring at the same angle (inner Am sits inside outer C — C's vi). So a minor
// key's wheel angle is its relative major's angle.

import type { Scale } from "./rhythm.js";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Major | minor — the two rings of the wheel. */
export type KeyMode = "major" | "minor";

/** A key on the wheel: a tonic pitch-class (0–11) and which ring it's on. */
export interface Key {
  pc: number;
  mode: KeyMode;
}

/**
 * The 12 major tonics in clockwise fifths order starting at C (top).
 * C G D A E B F#/Gb Db Ab Eb Bb F — index i sits at angle i·30°.
 */
export const CIRCLE_ORDER = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5] as const;

/** Degrees per wedge (12 wedges over 360°). */
export const WEDGE_DEG = 30;

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/** Relative minor of a major key: down a minor third (C → Am). Pure. */
export const relativeMinor = (pc: number): number => mod(pc + 9, 12);
/** Relative major of a minor key: up a minor third (Am → C). Pure. */
export const relativeMajor = (pc: number): number => mod(pc + 3, 12);

/** Wheel position (0–11) of a major tonic, i.e. its index in CIRCLE_ORDER. */
function majorIndex(majorPc: number): number {
  return CIRCLE_ORDER.indexOf(mod(majorPc, 12) as (typeof CIRCLE_ORDER)[number]);
}

/**
 * Clockwise angle (degrees, 0 = top/C) of a key's wedge. A minor key shares its
 * relative major's angle (inner ring aligns under the outer ring). Pure.
 */
export function angleForKey(pc: number, mode: KeyMode = "major"): number {
  const majorPc = mode === "major" ? pc : relativeMajor(pc);
  return majorIndex(majorPc) * WEDGE_DEG;
}

/**
 * The key at a given wheel angle on the chosen ring (inverse of angleForKey).
 * Snaps to the nearest wedge; wraps cleanly past 360°. Pure.
 */
export function keyAtAngle(angle: number, mode: KeyMode = "major"): Key {
  const idx = mod(Math.round(angle / WEDGE_DEG), 12);
  const majorPc = CIRCLE_ORDER[idx]!;
  return { pc: mode === "major" ? majorPc : relativeMinor(majorPc), mode };
}

/**
 * The in-key neighbourhood of a key — the wedges that glow when it's selected.
 * On the circle, a key's immediate angular neighbours are its subdominant (IV,
 * one fifth counter-clockwise) and dominant (V, one fifth clockwise) in the same
 * ring, and its relative key (vi for a major key / VI for a minor key) on the
 * other ring. These are the four pillars of a diatonic progression, and on the
 * wheel they're literally adjacent. Pure.
 */
export interface Neighborhood {
  tonic: Key; // I / i
  subdominant: Key; // IV / iv — left neighbour (a fifth down)
  dominant: Key; // V / v — right neighbour (a fifth up)
  relative: Key; // vi (from major) / VI (from minor) — the other ring
}

export function neighborhood(pc: number, mode: KeyMode = "major"): Neighborhood {
  const p = mod(pc, 12);
  const relative: Key =
    mode === "major"
      ? { pc: relativeMinor(p), mode: "minor" }
      : { pc: relativeMajor(p), mode: "major" };
  return {
    tonic: { pc: p, mode },
    subdominant: { pc: mod(p + 5, 12), mode }, // a perfect fifth below
    dominant: { pc: mod(p + 7, 12), mode }, // a perfect fifth above
    relative,
  };
}

// --- The bridge to the generator -------------------------------------------

/** Semitone intervals for the two rings (natural minor — dark is home). */
export const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
export const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10]; // natural minor

/**
 * Hand a {@link Scale} to the unchanged generator.ts for a landed/clicked key.
 * Major → major scale, minor → natural minor, rooted on the key's tonic. This
 * single function is the whole seam between the wheel and the existing harmony
 * engine. Pure.
 */
export function keyToScale(pc: number, mode: KeyMode = "minor"): Scale {
  return {
    root: mod(pc, 12),
    intervals: mode === "major" ? [...MAJOR_INTERVALS] : [...MINOR_INTERVALS],
  };
}

// --- Labelling --------------------------------------------------------------

/** Display name for a key, e.g. "C", "Am", "F#m". Pure. */
export function keyName(pc: number, mode: KeyMode = "major"): string {
  return NOTE_NAMES[mod(pc, 12)]! + (mode === "minor" ? "m" : "");
}

// Diatonic triad qualities per ring, as roman numerals (0-indexed degree). Case
// encodes quality: UPPER = major, lower = minor, ° = diminished.
const ROMAN_MAJOR = ["I", "ii", "iii", "IV", "V", "vi", "vii°"];
const ROMAN_MINOR = ["i", "ii°", "III", "iv", "v", "VI", "VII"]; // natural minor

/**
 * Roman numeral for a 0-indexed scale degree in the key's mode (wraps past 7,
 * so degree 7 ≡ degree 0). Pure.
 */
export function romanNumeral(degree: number, mode: KeyMode = "major"): string {
  const table = mode === "major" ? ROMAN_MAJOR : ROMAN_MINOR;
  return table[mod(degree, 7)]!;
}

/**
 * A human label for a generated progression, e.g. "Am · i–iv–v–i" — used to
 * stamp the created clip's name. `degrees` are 0-indexed scale degrees. Pure.
 */
export function progressionLabel(pc: number, mode: KeyMode, degrees: number[]): string {
  const romans = degrees.map((d) => romanNumeral(d, mode)).join("–");
  return `${keyName(pc, mode)} · ${romans}`;
}
