import { describe, expect, it } from "vitest";
import {
  CIRCLE_ORDER,
  angleForKey,
  keyAtAngle,
  keyName,
  keyToScale,
  neighborhood,
  progressionLabel,
  relativeMajor,
  relativeMinor,
  romanNumeral,
} from "./fifths.js";

describe("CIRCLE_ORDER", () => {
  it("is the 12 pitch classes in ascending-fifths order from C", () => {
    expect(CIRCLE_ORDER.length).toBe(12);
    expect(CIRCLE_ORDER[0]).toBe(0); // C at the top
    expect(CIRCLE_ORDER[1]).toBe(7); // G, a fifth up
    expect(CIRCLE_ORDER[11]).toBe(5); // F, a fifth below C
    expect([...CIRCLE_ORDER].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe("relative keys", () => {
  it("maps a major key to its relative minor and back", () => {
    expect(relativeMinor(0)).toBe(9); // C → Am
    expect(relativeMajor(9)).toBe(0); // Am → C
    expect(relativeMinor(7)).toBe(4); // G → Em
    expect(relativeMajor(4)).toBe(7); // Em → G
  });
  it("round-trips for every pitch class", () => {
    for (let pc = 0; pc < 12; pc++) {
      expect(relativeMajor(relativeMinor(pc))).toBe(pc);
      expect(relativeMinor(relativeMajor(pc))).toBe(pc);
    }
  });
});

describe("angleForKey / keyAtAngle", () => {
  it("places C at 0° and walks fifths in 30° steps", () => {
    expect(angleForKey(0, "major")).toBe(0); // C
    expect(angleForKey(7, "major")).toBe(30); // G
    expect(angleForKey(2, "major")).toBe(60); // D
    expect(angleForKey(5, "major")).toBe(330); // F (last wedge)
  });
  it("aligns a minor key under its relative major", () => {
    expect(angleForKey(9, "minor")).toBe(angleForKey(0, "major")); // Am under C
    expect(angleForKey(4, "minor")).toBe(angleForKey(7, "major")); // Em under G
  });
  it("inverts back to the key, snapping to the nearest wedge", () => {
    expect(keyAtAngle(0, "major")).toEqual({ pc: 0, mode: "major" });
    expect(keyAtAngle(30, "major")).toEqual({ pc: 7, mode: "major" });
    expect(keyAtAngle(0, "minor")).toEqual({ pc: 9, mode: "minor" }); // Am
    expect(keyAtAngle(14, "major")).toEqual({ pc: 0, mode: "major" }); // snaps to C
    expect(keyAtAngle(16, "major")).toEqual({ pc: 7, mode: "major" }); // snaps to G
    expect(keyAtAngle(360, "major")).toEqual({ pc: 0, mode: "major" }); // wraps
  });
  it("round-trips every wedge on both rings", () => {
    for (const majorPc of CIRCLE_ORDER) {
      expect(keyAtAngle(angleForKey(majorPc, "major"), "major")).toEqual({
        pc: majorPc,
        mode: "major",
      });
      const minorPc = relativeMinor(majorPc);
      expect(keyAtAngle(angleForKey(minorPc, "minor"), "minor")).toEqual({
        pc: minorPc,
        mode: "minor",
      });
    }
  });
});

describe("neighborhood", () => {
  it("gives I/IV/V/vi for a major key", () => {
    expect(neighborhood(0, "major")).toEqual({
      tonic: { pc: 0, mode: "major" }, // C
      subdominant: { pc: 5, mode: "major" }, // F
      dominant: { pc: 7, mode: "major" }, // G
      relative: { pc: 9, mode: "minor" }, // Am
    });
  });
  it("gives i/iv/v/VI for a minor key", () => {
    expect(neighborhood(9, "minor")).toEqual({
      tonic: { pc: 9, mode: "minor" }, // Am
      subdominant: { pc: 2, mode: "minor" }, // Dm
      dominant: { pc: 4, mode: "minor" }, // Em
      relative: { pc: 0, mode: "major" }, // C
    });
  });
  it("keeps the sub/dom as immediate angular neighbours on the wheel", () => {
    const n = neighborhood(9, "minor");
    const wedgesFromTonic = (pc: number): number => {
      const t = angleForKey(n.tonic.pc, "minor");
      return (((angleForKey(pc, "minor") - t) % 360) + 360) % 360;
    };
    expect(wedgesFromTonic(n.dominant.pc)).toBe(30); // V: one wedge clockwise
    expect(wedgesFromTonic(n.subdominant.pc)).toBe(330); // IV: one wedge counter-clockwise
  });
});

describe("keyToScale", () => {
  it("hands a natural-minor scale to the generator for a minor key", () => {
    expect(keyToScale(9, "minor")).toEqual({ root: 9, intervals: [0, 2, 3, 5, 7, 8, 10] });
  });
  it("hands a major scale for a major key", () => {
    expect(keyToScale(0, "major")).toEqual({ root: 0, intervals: [0, 2, 4, 5, 7, 9, 11] });
  });
  it("defaults to minor (dark is home)", () => {
    expect(keyToScale(9).intervals).toEqual([0, 2, 3, 5, 7, 8, 10]);
  });
});

describe("labelling", () => {
  it("names keys", () => {
    expect(keyName(0, "major")).toBe("C");
    expect(keyName(9, "minor")).toBe("Am");
    expect(keyName(6, "minor")).toBe("F#m");
  });
  it("renders roman numerals with quality casing", () => {
    expect(romanNumeral(0, "major")).toBe("I");
    expect(romanNumeral(5, "major")).toBe("vi");
    expect(romanNumeral(6, "major")).toBe("vii°");
    expect(romanNumeral(0, "minor")).toBe("i");
    expect(romanNumeral(3, "minor")).toBe("iv");
    expect(romanNumeral(5, "minor")).toBe("VI");
    expect(romanNumeral(7, "minor")).toBe("i"); // wraps past the octave
  });
  it("labels a minor progression for the clip name", () => {
    expect(progressionLabel(9, "minor", [0, 3, 4, 0])).toBe("Am · i–iv–v–i");
  });
});
