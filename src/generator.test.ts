import { describe, expect, it } from "vitest";
import {
  appendChord,
  chordAlternatives,
  degreeForPc,
  diatonicChord,
  generateChords,
  generateProgression,
  invert,
  preserveLocked,
  relayout,
  removeSlot,
  reshuffleUnlocked,
  slotPitches,
  slotsToNotes,
  type ChordSlot,
  type GeneratedProgression,
  type Mood,
} from "./generator.js";
import { detectChords, snapToScale, type Scale } from "./rhythm.js";

// A natural minor (root pitch-class 9): A B C D E F G.
const aMinor: Scale = { root: 9, intervals: [0, 2, 3, 5, 7, 8, 10] };

describe("diatonicChord", () => {
  it("builds the tonic and subdominant triads of A minor", () => {
    expect(diatonicChord(aMinor, 0, 3, 4)).toEqual([57, 60, 64]); // i  = A C E (Am)
    expect(diatonicChord(aMinor, 3, 3, 4)).toEqual([62, 65, 69]); // iv = D F A (Dm)
  });

  it("adds the diatonic 7th for size 4", () => {
    expect(diatonicChord(aMinor, 0, 4, 4)).toEqual([57, 60, 64, 67]); // Am7 = A C E G
  });
});

describe("generateProgression", () => {
  const base = { scale: aMinor, bars: 4, beatsPerBar: 4, mood: "dark" as Mood };

  it("is deterministic for a given seed", () => {
    expect(generateProgression({ ...base, seed: 7 })).toEqual(
      generateProgression({ ...base, seed: 7 }),
    );
  });

  it("fills exactly `bars` bars within the clip length", () => {
    const notes = generateProgression({ ...base, bars: 4, seed: 1 });
    expect(notes.length).toBeGreaterThan(0);
    expect(Math.min(...notes.map((n) => n.startTime))).toBe(0);
    expect(Math.max(...notes.map((n) => n.startTime + n.duration))).toBeCloseTo(16);
  });

  it("keeps every generated pitch in the chosen scale", () => {
    const notes = generateProgression({ ...base, mood: "dreamy", chordType: "sevenths", seed: 3 });
    expect(notes.every((n) => snapToScale(n.pitch, aMinor) === n.pitch)).toBe(true);
  });

  it("uses one chord per bar by default, two when density is 'two'", () => {
    const one = detectChords(generateProgression({ ...base, density: "one", seed: 5 }), 4);
    const two = detectChords(generateProgression({ ...base, density: "two", seed: 5 }), 4);
    expect(one).toHaveLength(4); // 4 bars × 1 chord
    expect(two).toHaveLength(8); // 4 bars × 2 chords
  });

  it("uses triads by default and 7ths when chordType is 'sevenths'", () => {
    const triads = generateProgression({ ...base, chordType: "triads", seed: 2 });
    const sevenths = generateProgression({ ...base, chordType: "sevenths", seed: 2 });
    const perChord = (ns: ReturnType<typeof generateProgression>) =>
      detectChords(ns, 4)[0]!.pitches.length;
    expect(perChord(triads)).toBe(3);
    expect(perChord(sevenths)).toBe(4);
  });
});

describe("chordAlternatives", () => {
  it("lists the original degree first, then in-key substitutes (mod 7)", () => {
    expect(chordAlternatives(0)).toEqual([0, 5, 2, 4]); // i, VI, III, IV
    // Wraps within the 7 scale degrees and de-dupes.
    expect(chordAlternatives(6)).toEqual([6, 4, 1, 3]);
  });

  it("normalises out-of-range degrees", () => {
    expect(chordAlternatives(7)).toEqual(chordAlternatives(0));
    expect(chordAlternatives(-1)).toEqual(chordAlternatives(6));
  });
});

describe("generateChords + slotsToNotes", () => {
  const base = { scale: aMinor, bars: 4, beatsPerBar: 4, mood: "dark" as Mood };

  it("renders to exactly the same notes as generateProgression", () => {
    const prog = generateChords({ ...base, seed: 9 });
    expect(slotsToNotes(prog, aMinor)).toEqual(generateProgression({ ...base, seed: 9 }));
  });

  it("yields one slot per chord with cycleable in-key alternatives", () => {
    const prog = generateChords({ ...base, density: "two", seed: 4 });
    expect(prog.slots).toHaveLength(8); // 4 bars × 2 chords
    for (const slot of prog.slots) {
      expect(slot.alternatives).toContain(slot.degree);
      expect(slot.alternatives.every((d) => d >= 0 && d < 7)).toBe(true);
    }
  });

  it("re-renders in key after a chord is swapped to an alternative", () => {
    const prog = generateChords({ ...base, seed: 1 });
    const slot = prog.slots[0]!;
    slot.degree = slot.alternatives[1]!; // pick the first substitute
    const notes = slotsToNotes(prog, aMinor);
    expect(notes.every((n) => snapToScale(n.pitch, aMinor) === n.pitch)).toBe(true);
  });
});

describe("invert", () => {
  it("moves the lowest n voices up an octave (n=1 → 1st inversion)", () => {
    expect(invert([57, 60, 64], 0)).toEqual([57, 60, 64]); // Am root
    expect(invert([57, 60, 64], 1)).toEqual([60, 64, 69]); // C E A (1st)
    expect(invert([57, 60, 64], 2)).toEqual([64, 69, 72]); // E A C (2nd)
  });

  it("clamps n so it never wraps past the top voice", () => {
    expect(invert([57, 60, 64], 5)).toEqual(invert([57, 60, 64], 2));
    expect(invert([57, 60, 64], -3)).toEqual([57, 60, 64]);
  });
});

describe("per-chord overrides (slotPitches / slotsToNotes)", () => {
  // One Am tonic slot to exercise overrides against (A minor, octave 4).
  const tonic = (over: Partial<ChordSlot> = {}): GeneratedProgression => ({
    slots: [{ degree: 0, start: 0, span: 4, velocity: 96, alternatives: [0], ...over }],
    size: 3,
    octave: 4,
  });

  it("applies a per-chord extension: sus2/sus4 swap the 3rd, add9 stacks the 9th", () => {
    expect(slotPitches(tonic({ extension: "sus2" }).slots[0]!, tonic(), aMinor)).toEqual([57, 59, 64]); // A B E
    expect(slotPitches(tonic({ extension: "sus4" }).slots[0]!, tonic(), aMinor)).toEqual([57, 62, 64]); // A D E
    expect(slotPitches(tonic({ extension: "add9" }).slots[0]!, tonic(), aMinor)).toEqual([57, 60, 64, 71]); // A C E + B9
  });

  it("applies a per-chord inversion", () => {
    expect(slotPitches(tonic({ inversion: 1 }).slots[0]!, tonic(), aMinor)).toEqual([60, 64, 69]);
  });

  it("adds a slash-bass an octave below the chord", () => {
    const notes = slotPitches(tonic({ bass: 3 }).slots[0]!, tonic(), aMinor); // /D bass
    expect(Math.min(...notes)).toBe(50); // D3
    expect(notes).toContain(57); // chord tones intact
  });

  it("a per-card voicing overrides the default voicing", () => {
    const prog = tonic({ extension: "add9", voicing: "drop2" }); // 4 voices so drop2 acts
    const out = slotPitches(prog.slots[0]!, prog, aMinor, "close");
    // drop2 lowers the 2nd-from-top (E64) an octave → 52
    expect(out).toContain(52);
  });

  it("smooth voice-leading reduces motion between chords vs root position", () => {
    // Am → Em → Am: in root position the top voices leap; smooth should pick
    // inversions that keep the total motion no larger.
    const prog: GeneratedProgression = {
      slots: [
        { degree: 0, start: 0, span: 4, velocity: 96, alternatives: [0] },
        { degree: 4, start: 4, span: 4, velocity: 96, alternatives: [4] },
        { degree: 0, start: 8, span: 4, velocity: 96, alternatives: [0] },
      ],
      size: 3,
      octave: 4,
    };
    const motion = (ns: ReturnType<typeof slotsToNotes>) => {
      const byStart = new Map<number, number[]>();
      for (const n of ns) byStart.set(n.startTime, [...(byStart.get(n.startTime) ?? []), n.pitch]);
      const chords = [...byStart.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1].sort((a, b) => a - b));
      let total = 0;
      for (let i = 1; i < chords.length; i++)
        total += chords[i]!.reduce((s, p) => s + Math.min(...chords[i - 1]!.map((q) => Math.abs(p - q))), 0);
      return total;
    };
    const plain = motion(slotsToNotes(prog, aMinor));
    const smooth = motion(slotsToNotes(prog, aMinor, { smooth: true }));
    expect(smooth).toBeLessThanOrEqual(plain);
  });

  it("smooth keeps every pitch in key", () => {
    const prog = generateChords({ scale: aMinor, bars: 8, mood: "melancholy", seed: 6 });
    const notes = slotsToNotes(prog, aMinor, { smooth: true, defaultVoicing: "spread" });
    expect(notes.every((n) => snapToScale(n.pitch, aMinor) === n.pitch)).toBe(true);
  });
});

describe("locking + variations", () => {
  const base = { scale: aMinor, bars: 4, beatsPerBar: 4, mood: "dark" as Mood };

  it("preserveLocked keeps a locked slot's harmony but takes the rest fresh", () => {
    const prev = generateChords({ ...base, seed: 1 });
    prev.slots[0]!.locked = true;
    prev.slots[0]!.degree = 5; // a deliberately distinct locked chord
    prev.slots[0]!.voicing = "spread";
    const next = generateChords({ ...base, seed: 999 });
    const merged = preserveLocked(next, prev);
    expect(merged.slots[0]!.degree).toBe(5); // locked harmony survived
    expect(merged.slots[0]!.voicing).toBe("spread"); // overrides survived
    expect(merged.slots[0]!.start).toBe(next.slots[0]!.start); // timing is the new layout's
    for (let i = 1; i < merged.slots.length; i++)
      expect(merged.slots[i]!.degree).toBe(next.slots[i]!.degree); // unlocked = fresh
  });

  it("preserveLocked is a no-op when lengths differ", () => {
    const prev = generateChords({ ...base, bars: 4, seed: 1 });
    prev.slots[0]!.locked = true;
    const next = generateChords({ ...base, bars: 8, seed: 1 });
    expect(preserveLocked(next, prev)).toBe(next);
    expect(preserveLocked(next, null)).toBe(next);
  });

  it("reshuffleUnlocked changes only unlocked degrees, always in key, deterministic", () => {
    const prog = generateChords({ ...base, bars: 8, seed: 2 });
    prog.slots[2]!.locked = true;
    const lockedDeg = prog.slots[2]!.degree;
    const a = reshuffleUnlocked(prog, 42);
    const b = reshuffleUnlocked(prog, 42);
    expect(a.slots.map((s) => s.degree)).toEqual(b.slots.map((s) => s.degree)); // deterministic
    expect(a.slots[2]!.degree).toBe(lockedDeg); // locked untouched
    // every chosen degree is one of that slot's in-key alternatives
    a.slots.forEach((s, i) => expect(prog.slots[i]!.alternatives).toContain(s.degree));
    expect(slotsToNotes(a, aMinor).every((n) => snapToScale(n.pitch, aMinor) === n.pitch)).toBe(true);
  });
});

describe("degreeForPc (click-to-build mapping)", () => {
  // A natural minor: A(9)=0 B(11)=1 C(0)=2 D(2)=3 E(4)=4 F(5)=5 G(7)=6.
  it("maps each diatonic pitch-class to its scale degree", () => {
    expect(degreeForPc(aMinor, 9)).toBe(0); // A  → i
    expect(degreeForPc(aMinor, 11)).toBe(1); // B  → ii°
    expect(degreeForPc(aMinor, 0)).toBe(2); // C  → III
    expect(degreeForPc(aMinor, 2)).toBe(3); // D  → iv
    expect(degreeForPc(aMinor, 4)).toBe(4); // E  → v
    expect(degreeForPc(aMinor, 5)).toBe(5); // F  → VI
    expect(degreeForPc(aMinor, 7)).toBe(6); // G  → VII
  });

  it("snaps a chromatic pitch-class to the nearest diatonic degree", () => {
    expect(degreeForPc(aMinor, 1)).toBe(2); // C#/Db — one semitone from C (deg 2)
    expect(degreeForPc(aMinor, 6)).toBe(5); // F#/Gb — one semitone from F (deg 5)
    // G#/Ab is equidistant from G (deg 6) and A (deg 0); ties take the lower degree.
    expect(degreeForPc(aMinor, 8)).toBe(0);
  });

  it("normalises out-of-range pitch-classes", () => {
    expect(degreeForPc(aMinor, 9 + 12)).toBe(0);
    expect(degreeForPc(aMinor, 0 - 12)).toBe(2);
  });
});

describe("appendChord / removeSlot / relayout (build-mode edits)", () => {
  const base = { scale: aMinor, beatsPerBar: 4, mood: "dark" as const };

  it("appends a one-bar chord after the last slot with in-key alternatives", () => {
    const start: GeneratedProgression = { slots: [], size: 3, octave: 4 };
    const one = appendChord(start, 3, 4); // iv
    expect(one.slots).toHaveLength(1);
    expect(one.slots[0]).toMatchObject({ degree: 3, start: 0, span: 4, velocity: 96 });
    expect(one.slots[0]!.alternatives).toEqual(chordAlternatives(3));
    const two = appendChord(one, 4, 4); // v, right after iv
    expect(two.slots[1]).toMatchObject({ degree: 4, start: 4, span: 4 });
    expect(start.slots).toHaveLength(0); // pure: original untouched
  });

  it("normalises the appended degree into 0..6", () => {
    const start: GeneratedProgression = { slots: [], size: 3, octave: 4 };
    expect(appendChord(start, 7, 4).slots[0]!.degree).toBe(0);
    expect(appendChord(start, -1, 4).slots[0]!.degree).toBe(6);
  });

  it("appends after the real end even when the last slot is wider than a bar", () => {
    const prog: GeneratedProgression = {
      slots: [{ degree: 0, start: 0, span: 8, velocity: 96, alternatives: [0] }],
      size: 3,
      octave: 4,
    };
    expect(appendChord(prog, 3, 4).slots[1]!.start).toBe(8);
  });

  it("removeSlot drops the indexed slot and is a no-op out of range", () => {
    const prog = generateChords({ ...base, bars: 4, seed: 1 });
    const without1 = removeSlot(prog, 1);
    expect(without1.slots).toHaveLength(3);
    expect(without1.slots.map((s) => s.degree)).toEqual(
      [prog.slots[0], prog.slots[2], prog.slots[3]].map((s) => s!.degree),
    );
    expect(removeSlot(prog, 99)).toBe(prog);
    expect(removeSlot(prog, -1)).toBe(prog);
  });

  it("relayout closes timeline gaps, preserving each span", () => {
    const prog = generateChords({ ...base, bars: 4, seed: 1 });
    const tiled = relayout(removeSlot(prog, 1), 4);
    expect(tiled.slots.map((s) => s.start)).toEqual([0, 4, 8]); // contiguous, no hole
    expect(tiled.slots.every((s) => s.span === 4)).toBe(true);
  });
});
