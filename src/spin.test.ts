import { describe, expect, it } from "vitest";
import { accidentals, landedAsKey, landedKey } from "./spin.js";
import { angleForKey } from "./fifths.js";

const mod = (n: number, m: number): number => ((n % m) + m) % m;

describe("accidentals", () => {
  it("counts a key's distance from C (0–6)", () => {
    expect(accidentals(0, "major")).toBe(0); // C
    expect(accidentals(7, "major")).toBe(1); // G (1 sharp)
    expect(accidentals(5, "major")).toBe(1); // F (1 flat)
    expect(accidentals(6, "major")).toBe(6); // F# (6 sharps)
  });
  it("gives a minor key its relative major's signature", () => {
    expect(accidentals(9, "minor")).toBe(0); // Am ~ C
    expect(accidentals(4, "minor")).toBe(1); // Em ~ G
    expect(accidentals(2, "minor")).toBe(1); // Dm ~ F
  });
});

describe("landedKey", () => {
  it("is deterministic for a given seed + options", () => {
    expect(landedKey(12345)).toEqual(landedKey(12345));
    expect(landedKey(1, { minorBias: 0.5 })).toEqual(landedKey(1, { minorBias: 0.5 }));
  });

  it("lands the chosen wedge under the top pointer", () => {
    for (let seed = 0; seed < 200; seed++) {
      const r = landedKey(seed);
      // After rotating by finalAngle, the wedge's own angle is cancelled out.
      expect(mod(r.finalAngle + angleForKey(r.pc, r.mode), 360)).toBe(0);
    }
  });

  it("respects minorBias at the extremes", () => {
    for (let seed = 0; seed < 100; seed++) {
      expect(landedKey(seed, { minorBias: 1 }).mode).toBe("minor");
      expect(landedKey(seed, { minorBias: 0 }).mode).toBe("major");
    }
  });

  it("spins at least minTurns full turns and caps duration at ~2.5s", () => {
    for (let seed = 0; seed < 100; seed++) {
      const r = landedKey(seed, { minTurns: 4 });
      expect(r.finalAngle).toBeGreaterThanOrEqual(4 * 360);
      expect(r.durationMs).toBeLessThanOrEqual(2500);
      expect(r.durationMs).toBeGreaterThan(0);
    }
  });

  it("makes A minor the most common minor landing (key-signature weighting)", () => {
    const counts = new Array(12).fill(0);
    for (let seed = 0; seed < 3000; seed++) {
      const r = landedKey(seed);
      if (r.mode === "minor") counts[r.pc]++;
    }
    const maxPc = counts.indexOf(Math.max(...counts));
    expect(maxPc).toBe(9); // Am — 0 accidentals, highest weight
    expect(counts[9]).toBeGreaterThan(counts[6]!); // Am beats F#m (6 accidentals)
  });

  it("flattens to a near-uniform ring when keyBias = 1", () => {
    const counts = new Array(12).fill(0);
    for (let seed = 0; seed < 3000; seed++) {
      const r = landedKey(seed, { minorBias: 1, keyBias: 1 });
      counts[r.pc]++;
    }
    // No key signature is preferred — every minor key gets a meaningful share.
    expect(Math.min(...counts)).toBeGreaterThan(3000 / 12 / 3);
  });

  it("exposes the landing as a Key", () => {
    const r = landedKey(42);
    expect(landedAsKey(r)).toEqual({ pc: r.pc, mode: r.mode });
  });
});
