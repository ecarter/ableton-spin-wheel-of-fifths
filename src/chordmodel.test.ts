import { describe, expect, it } from "vitest";
import {
  detectionToModel,
  editChord,
  modelToNotes,
  progressionToModel,
  renderModelChord,
  type ModelChord,
} from "./chordmodel.js";
import { reRhythm, type Note } from "./rhythm.js";
import { generateChords } from "./generator.js";

// Am–Dm–Em–Am, one sustained triad per bar (the canonical demo clip).
const clip: Note[] = [
  [57, 60, 64],
  [62, 65, 69],
  [64, 67, 71],
  [57, 60, 64],
].flatMap((ps, b) => ps.map((pitch) => ({ pitch, startTime: b * 4, duration: 4, velocity: 100 })));

const key = (n: Note) => `${n.pitch}@${n.startTime.toFixed(4)}:${n.duration.toFixed(4)}`;
const sortKeys = (ns: Note[]) => ns.map(key).sort();

describe("detectionToModel", () => {
  it("fills one detected chord per onset, lossless + editable", () => {
    const model = detectionToModel(clip);
    expect(model.length).toBe(4);
    expect(model.map((c) => c.source)).toEqual(["detected", "detected", "detected", "detected"]);
    // Best-effort symbolic spec from the pitches.
    expect(model.map((c) => c.name)).toEqual(["Am", "Dm", "Em", "Am"]);
    expect(model[0]!.root).toBe(9); // A
    expect(model[0]!.quality).toBe("m");
    // Original notes retained for lossless Keep-timing.
    expect(model[0]!.rawNotes?.map((n) => n.pitch).sort((a, b) => a - b)).toEqual([57, 60, 64]);
    expect(model.every((c) => !c.edited)).toBe(true);
  });
});

describe("modelToNotes parity with reRhythm", () => {
  it("matches the existing Transform path for untouched detected chords", () => {
    const model = detectionToModel(clip);
    for (const strat of ["charleston", "anticipation", "slowStabs"] as const) {
      const viaModel = modelToNotes(model, { strategy: strat });
      const viaTransform = reRhythm(clip, strat);
      expect(sortKeys(viaModel)).toEqual(sortKeys(viaTransform));
    }
  });
});

describe("Keep timing (original) is lossless", () => {
  it("round-trips a clip's notes unchanged", () => {
    const model = detectionToModel(clip);
    const out = modelToNotes(model, { strategy: "original" });
    expect(sortKeys(out)).toEqual(sortKeys(clip));
    // velocities survive too
    expect(out.every((n) => n.velocity === 100)).toBe(true);
  });

  it("preserves staggered (strummed) onsets within a chord", () => {
    const strum: Note[] = [
      { pitch: 60, startTime: 0, duration: 4, velocity: 90 },
      { pitch: 64, startTime: 0.05, duration: 3.9, velocity: 80 },
      { pitch: 67, startTime: 0.1, duration: 3.8, velocity: 70 },
    ];
    const out = modelToNotes(detectionToModel(strum), { strategy: "original" });
    expect(sortKeys(out)).toEqual(sortKeys(strum));
  });
});

describe("commit-on-edit", () => {
  it("flips a detected chord to symbolic rendering on first edit", () => {
    const model = detectionToModel(clip);
    const before = model[0]!; // Am (A minor): pitches 57,60,64
    expect(before.edited).toBe(false);

    const after = editChord(before, { quality: "" }); // A minor -> A major
    expect(after.edited).toBe(true);
    expect(after.source).toBe("detected"); // source label stays; render path changes
    expect(after.root).toBe(9);
    expect(after.name).toBe("A");
    // A major triad in the chord's register (A4 = 57).
    expect(after.pitches).toEqual([57, 61, 64]);

    // Keep-timing now re-blocks from the edited pitches, not the original notes.
    const out = modelToNotes([after], { strategy: "original" });
    expect(out.map((n) => n.pitch).sort((a, b) => a - b)).toEqual([57, 61, 64]);
    expect(out.every((n) => n.startTime === 0 && n.duration === 4)).toBe(true);
  });

  it("does not mutate the input chord", () => {
    const model = detectionToModel(clip);
    const original = model[0]!;
    const snapshot = JSON.stringify(original);
    editChord(original, { quality: "" });
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});

describe("renderModelChord", () => {
  const base: ModelChord = {
    pitches: [],
    startTime: 0,
    duration: 4,
    velocity: 100,
    source: "authored",
    locked: false,
    name: "",
    root: 0,
    quality: "",
    octave: 5,
    inversion: 0,
    voicing: "close",
    extension: "none",
    slashBass: null,
    edited: false,
  };

  it("renders a root-position C major triad", () => {
    expect(renderModelChord(base)).toEqual([60, 64, 67]);
  });

  it("applies inversion", () => {
    expect(renderModelChord({ ...base, inversion: 1 })).toEqual([64, 67, 72]);
  });

  it("applies a slash bass below the chord", () => {
    // C/E — an E below the C-major triad.
    const out = renderModelChord({ ...base, slashBass: 4 });
    expect(out[0]).toBe(52); // E3, an octave-ish below C4
    expect(out).toContain(60);
  });

  it("sus2 replaces the third", () => {
    expect(renderModelChord({ ...base, extension: "sus2" })).toEqual([60, 62, 67]);
  });
});

describe("progressionToModel", () => {
  it("produces authored chords that re-block to the generator's notes", () => {
    const scale = { root: 9, intervals: [0, 2, 3, 5, 7, 8, 10] }; // A natural minor
    const prog = generateChords({ scale, bars: 4, mood: "dark", seed: 7 });
    const model = progressionToModel(prog, scale);
    expect(model.length).toBe(prog.slots.length);
    expect(model.every((c) => c.source === "authored")).toBe(true);

    // Keep-timing on authored chords = sustained blocks; compare to slotsToNotes.
    const viaModel = modelToNotes(model, { strategy: "original" });
    const viaGen = prog.slots.flatMap((s) =>
      model
        .find((m) => m.startTime === s.start)!
        .pitches.map((pitch) => ({ pitch, startTime: s.start, duration: s.span })),
    );
    expect(sortKeys(viaModel)).toEqual(sortKeys(viaGen as Note[]));
  });
});
