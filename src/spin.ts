// Pure, seeded "spin the wheel" landing.
//
// The whole point of keeping this pure is that the LANDING is deterministic from
// a seed: main.ts's RAF animation merely eases the wheel from 0 to `finalAngle`,
// and because the same seed always yields the same key, what you hear in the
// audition is exactly what Apply writes. No SDK dependency — unit-tested on Node.
//
// The landing is "minor-weighted so Am is a common, satisfying outcome": mode is
// minor with high probability (`minorBias`), and within a ring the key is chosen
// inversely to how many accidentals its key signature carries (`keyBias`), so the
// producer's home keys — A minor (0 accidentals), then E/D minor, … — come up far
// more often than F#m/Ebm. Set keyBias = 1 for a flat, uniform wheel.

import {
  CIRCLE_ORDER,
  angleForKey,
  relativeMajor,
  type Key,
  type KeyMode,
} from "./fifths.js";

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

export interface SpinOptions {
  /** P(landing in the minor ring). Default 0.78 — minor is home. 0..1. */
  minorBias?: number;
  /**
   * Falloff per accidental when picking the key within a ring (0 < keyBias ≤ 1).
   * 1 = every key equally likely; smaller = sharper bias toward few-accidental
   * keys (Am, Em, Dm…). Default 0.6.
   */
  keyBias?: number;
  /** Minimum full turns before landing (visual heft). Default 3. */
  minTurns?: number;
}

export interface SpinResult {
  pc: number;
  mode: KeyMode;
  /** Total clockwise degrees to rotate (incl. full turns); wedge lands at the
   *  top pointer. main.ts eases 0 → finalAngle. */
  finalAngle: number;
  /** Suggested animation duration, capped at ~2.5s. */
  durationMs: number;
}

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/**
 * Accidentals in a key's signature: its circle distance from C (0–6). A minor
 * key inherits its relative major's signature. Pure.
 */
export function accidentals(pc: number, mode: KeyMode): number {
  const majorPc = mode === "major" ? pc : relativeMajor(pc);
  const i = CIRCLE_ORDER.indexOf(mod(majorPc, 12) as (typeof CIRCLE_ORDER)[number]);
  return Math.min(i, 12 - i);
}

/** Weighted pick of an index into `weights` using one draw `r` in [0,1). */
function weightedPick(weights: number[], r: number): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let acc = r * total;
  for (let i = 0; i < weights.length; i++) {
    acc -= weights[i]!;
    if (acc < 0) return i;
  }
  return weights.length - 1;
}

/**
 * Land the wheel on a key, deterministically from `seed`. Draw order is fixed
 * (mode → key → turns) so the result is stable for a given seed + options. Pure.
 */
export function landedKey(seed: number, opts: SpinOptions = {}): SpinResult {
  const minorBias = opts.minorBias ?? 0.78;
  const keyBias = opts.keyBias ?? 0.6;
  const minTurns = Math.max(1, Math.floor(opts.minTurns ?? 3));
  const rng = mulberry32(seed);

  const mode: KeyMode = rng() < minorBias ? "minor" : "major";

  // Weight the 12 tonics of this ring by 1 / accidentals-falloff.
  const tonics = CIRCLE_ORDER.map((majorPc) =>
    mode === "major" ? majorPc : mod(majorPc + 9, 12),
  ); // relative minor = majorPc + 9
  const weights = tonics.map((pc) => Math.pow(keyBias, accidentals(pc, mode)));
  const pc = tonics[weightedPick(weights, rng())]!;

  // Land the chosen wedge under the top pointer, after a few full turns. The
  // wheel rotates clockwise, so we offset by (360 − wedgeAngle).
  const turns = minTurns + Math.floor(rng() * 3); // minTurns .. minTurns+2
  const settle = mod(360 - angleForKey(pc, mode), 360);
  const finalAngle = turns * 360 + settle;
  const durationMs = Math.min(2500, 1800 + turns * 200);

  return { pc, mode, finalAngle, durationMs };
}

/** The key a finished spin landed on (pc + mode), as a {@link Key}. Pure. */
export function landedAsKey(res: SpinResult): Key {
  return { pc: res.pc, mode: res.mode };
}
