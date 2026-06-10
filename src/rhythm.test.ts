import { describe, expect, it } from "vitest";
import {
  BEATS_PER_BAR,
  detectChords,
  humanize,
  chordName,
  reRhythm,
  revoice,
  scaleStep,
  snapToScale,
  swing,
  type Note,
  type Scale,
} from "./rhythm.js";

// A natural-minor scale rooted on A (pitch class 9): A B C D E F G.
const aMinor: Scale = { root: 9, intervals: [0, 2, 3, 5, 7, 8, 10] };

// Am triad held for a bar, then Dm triad in the next bar.
const Am = [57, 60, 64];
const Dm = [62, 65, 69];
const chord = (pitches: number[], startTime: number, duration = BEATS_PER_BAR): Note[] =>
  pitches.map((pitch) => ({ pitch, startTime, duration, velocity: 100 }));

describe("detectChords", () => {
  it("clusters notes sharing an onset into one chord", () => {
    const chords = detectChords(chord(Am, 0));
    expect(chords).toHaveLength(1);
    expect(chords[0]!.pitches).toEqual(Am);
  });

  it("orders chords by onset and spans each to the next", () => {
    const chords = detectChords([...chord(Dm, BEATS_PER_BAR), ...chord(Am, 0)]);
    expect(chords.map((c) => c.bar)).toEqual([0, 1]);
    expect(chords[0]!.pitches).toEqual(Am);
    expect(chords[1]!.pitches).toEqual(Dm);
    expect(chords[0]!.span).toBe(BEATS_PER_BAR); // gap to the next onset
  });

  it("keeps multiple chords within one bar, each spanning to the next", () => {
    const chords = detectChords([...chord(Am, 0), ...chord(Dm, 2)]);
    expect(chords).toHaveLength(2); // no longer collapsed (multi-chord-per-bar)
    expect(chords[0]!.pitches).toEqual(Am);
    expect(chords[0]!.span).toBe(2); // Am spans beats 0–2
    expect(chords[1]!.pitches).toEqual(Dm);
    expect(chords.every((c) => c.bar === 0)).toBe(true);
  });

  it("assigns bar numbers using the given beats-per-bar (time signature)", () => {
    // Beat 6 is bar 1 in 4/4 but bar 2 in 3/4.
    expect(detectChords(chord(Am, 6), 4)[0]!.bar).toBe(1);
    expect(detectChords(chord(Am, 6), 3)[0]!.bar).toBe(2);
  });

  it("re-rhythms two chords in a bar within their own spans", () => {
    // Charleston on two half-bar chords: each gets its onset within its span.
    const out = reRhythm([...chord(Am, 0, 2), ...chord(Dm, 2, 2)], "charleston");
    const amOnsets = out.filter((n) => Am.includes(n.pitch)).map((n) => n.startTime);
    const dmOnsets = out.filter((n) => Dm.includes(n.pitch)).map((n) => n.startTime);
    expect(Math.min(...amOnsets)).toBe(0); // Am chord starts at beat 0
    expect(Math.min(...dmOnsets)).toBe(2); // Dm chord starts at beat 2
    expect(Math.max(...amOnsets)).toBeLessThan(2); // Am hits stay inside its span
  });
});

describe("reRhythm: charleston", () => {
  it("places the chord on beats 0 and 2.5 in the first phrase", () => {
    const out = reRhythm(chord(Am, 0), "charleston");
    const onsets = [...new Set(out.map((n) => n.startTime))];
    expect(onsets).toEqual([0, 2.5]);
    expect(out.every((n) => n.duration === 0.5)).toBe(true);
    // every onset carries the full triad
    expect(out.filter((n) => n.startTime === 0)).toHaveLength(3);
  });

  it("adds a third hit (1.5) in the second 4-bar phrase", () => {
    const out = reRhythm(chord(Am, 4 * BEATS_PER_BAR), "charleston"); // bar 4 -> phrase 1
    const onsetsInBar = [...new Set(out.map((n) => n.startTime - 4 * BEATS_PER_BAR))].sort(
      (a, b) => a - b,
    );
    expect(onsetsInBar).toEqual([0, 1.5, 2.5]);
  });
});

describe("reRhythm: anticipation", () => {
  it("does not anticipate bar 0", () => {
    const out = reRhythm(chord(Am, 0), "anticipation");
    expect(Math.min(...out.map((n) => n.startTime))).toBe(0);
  });

  it("pulls a later bar's chord an eighth early and sustains across it", () => {
    const out = reRhythm(chord(Dm, BEATS_PER_BAR), "anticipation"); // bar 1, phrase 0
    expect(out[0]!.startTime).toBeCloseTo(BEATS_PER_BAR - 0.5);
    expect(out[0]!.duration).toBeCloseTo(BEATS_PER_BAR + 0.5);
  });
});

describe("reRhythm: slowStabs", () => {
  it("emits a sustained lower pad plus short offbeat stabs", () => {
    const out = reRhythm(chord(Am, 0), "slowStabs");
    const pad = out.filter((n) => n.duration === BEATS_PER_BAR);
    const stabs = out.filter((n) => n.duration === 0.25);
    expect(pad.length).toBe(Am.length - 1); // top voice omitted from the pad
    expect([...new Set(stabs.map((n) => n.startTime))]).toEqual([1.5, 3.5]);
  });
});

describe("reRhythm: sustainedMovingTop", () => {
  it("holds the chord and re-articulates only the top voice", () => {
    const out = reRhythm(chord(Am, 0), "sustainedMovingTop");
    const held = out.filter((n) => n.duration === BEATS_PER_BAR);
    const motion = out.filter((n) => n.duration === 0.5);
    expect(held).toHaveLength(Am.length);
    expect(motion.every((n) => n.pitch === Math.max(...Am))).toBe(true);
  });
});

describe("revoice", () => {
  it("close is identity (sorted, de-duped)", () => {
    expect(revoice(Am, "close")).toEqual(Am);
    expect(revoice([64, 57, 60, 57], "close")).toEqual(Am);
  });

  it("drop2 lowers the 2nd voice from the top by an octave", () => {
    // Am [57,60,64]: 2nd-from-top is 60 -> 48; re-sorted = [48,57,64]
    expect(revoice(Am, "drop2")).toEqual([48, 57, 64]);
  });

  it("spread raises the 2nd voice from the bottom by an octave", () => {
    // Am [57,60,64]: 2nd-from-bottom is 60 -> 72; re-sorted = [57,64,72]
    expect(revoice(Am, "spread")).toEqual([57, 64, 72]);
  });

  it("drop24 lowers the 2nd and 4th voices from the top by an octave", () => {
    // Am7 [57,60,64,67]: 2nd-from-top 64->52, 4th-from-top 57->45; sorted
    expect(revoice([57, 60, 64, 67], "drop24")).toEqual([45, 52, 60, 67]);
  });

  it("rootless drops the root of a 7th chord", () => {
    // Am7 [57,60,64,67] -> drop 57 -> [60,64,67]
    expect(revoice([57, 60, 64, 67], "rootless")).toEqual([60, 64, 67]);
  });

  it("leaves chords too small for the move unchanged", () => {
    expect(revoice([60], "drop2")).toEqual([60]);
    expect(revoice([60, 64], "spread")).toEqual([60, 64]); // needs >=3 voices
    expect(revoice(Am, "drop24")).toEqual(Am); // needs >=4 voices
    expect(revoice(Am, "rootless")).toEqual(Am); // bare 3rd+5th not useful
  });

  it("composes with a rhythm strategy without changing onset count", () => {
    const plain = reRhythm(chord(Am, 0), "charleston");
    const voiced = reRhythm(chord(Am, 0), "charleston", "drop2");
    const onsets = (ns: Note[]) => [...new Set(ns.map((n) => n.startTime))].sort((a, b) => a - b);
    expect(onsets(voiced)).toEqual(onsets(plain)); // rhythm unchanged
    expect(new Set(voiced.map((n) => n.pitch))).toContain(48); // dropped voice present
  });
});

describe("humanize", () => {
  it("is deterministic and sets velocityDeviation within range", () => {
    const a = humanize(chord(Am, 0));
    const b = humanize(chord(Am, 0));
    expect(a).toEqual(b);
    expect(a.every((n) => Math.abs(n.velocityDeviation ?? 0) <= 8)).toBe(true);
    expect(a.every((n) => n.startTime >= 0)).toBe(true);
  });

  it("exposes independent timing and velocity amounts", () => {
    const wide = humanize(chord(Am, 0), 0, 20); // no timing, big velocity range
    expect(wide.every((n) => n.startTime === 0)).toBe(true); // timing 0 → onsets unmoved
    expect(wide.some((n) => Math.abs(n.velocityDeviation ?? 0) > 8)).toBe(true);
  });
});

describe("swing", () => {
  // Straight eighths at 0, 0.5, 1, 1.5 — offbeats are 0.5 and 1.5.
  const eighths: Note[] = [0, 0.5, 1, 1.5].map((t) => ({
    pitch: 60,
    startTime: t,
    duration: 0.5,
    velocity: 100,
  }));

  it("leaves onbeats put and delays offbeats", () => {
    const out = swing(eighths, 1); // full triplet swing
    const at = (t: number) => out.find((n) => Math.abs(n.startTime - t) < 1e-9);
    expect(at(0)).toBeTruthy(); // beat 1 unmoved
    expect(at(1)).toBeTruthy(); // beat 2 unmoved
    // 0.5 -> 0.5 + (0.5/3) = 0.6667; duration trimmed so the end stays at 1.0
    const off = out.find((n) => n.startTime > 0.5 && n.startTime < 1)!;
    expect(off.startTime).toBeCloseTo(0.5 + 0.5 / 3);
    expect(off.startTime + off.duration).toBeCloseTo(1);
  });

  it("amount 0 is a no-op (but a fresh copy)", () => {
    const out = swing(eighths, 0);
    expect(out).toEqual(eighths);
    expect(out[0]).not.toBe(eighths[0]);
  });
});

describe("snapToScale / scaleStep", () => {
  it("snaps off-scale pitches to a scale tone (every chromatic is a tie in minor → up)", () => {
    // Natural minor has no scale tone adjacent to a chromatic on both sides at
    // unequal distance, so every out-of-scale pitch is equidistant → tie goes up.
    expect(snapToScale(61, aMinor)).toBe(62); // C#→D (tie up)
    expect(snapToScale(58, aMinor)).toBe(59); // A#→B (tie up)
    expect(snapToScale(60, aMinor)).toBe(60); // C is in A-minor, unchanged
    expect(snapToScale(64, aMinor)).toBe(64); // E is in A-minor, unchanged
  });

  it("walks scale degrees, crossing octaves", () => {
    expect(scaleStep(57, 1, aMinor)).toBe(59); // A → B
    expect(scaleStep(57, 2, aMinor)).toBe(60); // A → C
    expect(scaleStep(57, 7, aMinor)).toBe(69); // A → A an octave up
    expect(scaleStep(57, -1, aMinor)).toBe(55); // A → G below
  });
});

describe("chordName", () => {
  it("names common triads and sevenths", () => {
    expect(chordName(Am)).toBe("Am"); // [57,60,64] = A C E
    expect(chordName([60, 64, 67])).toBe("C"); // C E G
    expect(chordName([62, 65, 69])).toBe("Dm"); // D F A
    expect(chordName([55, 59, 62, 65])).toBe("G7"); // G B D F
    expect(chordName([60, 64, 67, 71])).toBe("Cmaj7");
    expect(chordName([62, 65, 69, 72])).toBe("Dm7");
  });

  it("handles inversions, single notes, and unknown clusters", () => {
    expect(chordName([64, 69, 72])).toBe("Am"); // A-minor, E in the bass (1st inv)
    expect(chordName([60])).toBe("C");
    expect(chordName([])).toBe("");
    expect(chordName([60, 61])).toBe("C"); // C with a b9 cluster → bass-note fallback
  });
});

describe("reRhythm: arpeggiate", () => {
  it("spreads chord tones across the span as single notes, ascending", () => {
    const out = reRhythm(chord(Am, 0), "arpeggiate", "close", BEATS_PER_BAR, { arp: "up" });
    expect(out.every((n) => out.filter((m) => m.startTime === n.startTime).length === 1)).toBe(true);
    expect(out.map((n) => n.pitch)).toEqual(Am); // up = ascending chord tones
    const onsets = out.map((n) => n.startTime);
    expect(onsets).toEqual([...onsets].sort((a, b) => a - b)); // strictly time-ordered
  });

  it("reverses for down and folds for up & down", () => {
    const down = reRhythm(chord(Am, 0), "arpeggiate", "close", BEATS_PER_BAR, { arp: "down" });
    expect(down.map((n) => n.pitch)).toEqual([...Am].reverse());
    const ud = reRhythm(chord(Am, 0), "arpeggiate", "close", BEATS_PER_BAR, { arp: "updown" });
    expect(ud.map((n) => n.pitch)).toEqual([57, 60, 64, 60]); // up then back, no repeat of ends
  });
});

describe("reRhythm: sustainedMovingTop with a scale", () => {
  it("walks the top voice up the scale instead of repeating it", () => {
    const out = reRhythm(chord(Am, 0), "sustainedMovingTop", "close", BEATS_PER_BAR, {
      scale: aMinor,
    });
    const motion = out.filter((n) => n.duration === 0.5).map((n) => n.pitch);
    // top of Am is 64 (E); scale steps up A-minor → F(65), G(67)
    expect(motion).toEqual([65, 67]);
    expect(motion.every((p) => snapToScale(p, aMinor) === p)).toBe(true); // stays in key
  });
});
