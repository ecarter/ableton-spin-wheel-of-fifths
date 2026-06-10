// The shared chord model — the single render/preview/edit currency for the
// merged Midnight Tools screen (v1.3).
//
// Both ways of getting chords fill the SAME `ModelChord[]`:
//   - detection (a clip's notes)  -> source "detected", carries rawNotes
//   - generation (the chord engine) -> source "authored"
// and ONE pipeline, `modelToNotes`, flattens the model to the Note[] that the
// preview draws and Apply writes. So the (former) Transform and Generate modes
// become one screen over one model.
//
// Commit-on-edit makes the merge lossless until the user opts in: a *detected*
// chord renders straight from its original notes (bit-for-bit the clip) until
// it is edited — the first edit flips `edited` true (a "commit") and the chord
// then renders from its symbolic fields like an authored one. So detection
// fidelity only matters once you choose to change a chord.
//
// Pure, like rhythm.ts/generator.ts: no @ableton-extensions/sdk dependency, so
// it is unit-testable on plain Node.
import {
  BEATS_PER_BAR,
  CHORD_TEMPLATES,
  chordName,
  chordsToNotes,
  detectChords,
  humanize,
  matchChord,
  revoice,
  swing,
  type ArpDirection,
  type Chord,
  type Note,
  type RhythmStrategy,
  type Scale,
  type VoicingStyle,
} from "./rhythm.js";
import {
  invert,
  slotsToNotes,
  type ChordExtension,
  type GeneratedProgression,
} from "./generator.js";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export type ChordSource = "authored" | "detected";

// Quality = one of the CHORD_TEMPLATES suffixes ("" = major triad). Kept as a
// plain string so it never drifts from detection's matcher; QUALITY_INTERVALS is
// derived from the very same templates, so a detected quality always renders.
export type ChordQuality = string;

/** Quality suffix -> interval set, built from rhythm's templates (no drift). */
export const QUALITY_INTERVALS: Record<string, number[]> = Object.fromEntries(
  CHORD_TEMPLATES.map(([q, iv]) => [q, [...iv]]),
);

// Human labels for the quality picker. Anything missing falls back to the raw
// suffix (so a new template still shows *something* sensible).
export const QUALITY_LABELS: Record<string, string> = {
  "": "Major",
  m: "Minor",
  maj7: "Maj7",
  m7: "Min7",
  "7": "Dom7",
  m7b5: "m7♭5",
  dim7: "Dim7",
  "6": "6",
  m6: "Min6",
  dim: "Dim",
  aug: "Aug",
  sus2: "Sus2",
  sus4: "Sus4",
};

/** One chord in the shared model. `pitches` is what renders; the symbolic
 *  fields exist so a chord can be edited and re-voiced after the fact. */
export interface ModelChord {
  pitches: number[]; // current voiced tones (ascending) — drives render + preview
  startTime: number; // beats
  duration: number; // beats — span to the next chord (or clip end)
  velocity: number;
  source: ChordSource;
  locked: boolean;
  name: string; // display label, e.g. "Am7", "F/A"
  rawNotes?: Note[]; // detected only: the exact source notes (lossless Keep-timing)
  // ---- symbolic spec (recompute `pitches` after an edit) -------------------
  root: number; // pitch class 0-11
  quality: ChordQuality;
  octave: number; // register of the root (octave*12 + root ≈ the bass)
  inversion: number;
  voicing: VoicingStyle;
  extension: ChordExtension;
  slashBass: number | null; // absolute pitch class an octave below, or null
  edited: boolean; // detected -> true on first edit (commit-on-edit)
}

export type ChordModel = ModelChord[];

// --- Symbolic render: ModelChord -> pitches --------------------------------

/** Interval stack for a quality + extension (semitones above the root).
 *  sus2/sus4 replace the 3rd; add9 stacks the 9th on top. */
function chordIntervals(quality: ChordQuality, ext: ChordExtension): number[] {
  const base = QUALITY_INTERVALS[quality] ?? QUALITY_INTERVALS[""]!;
  let steps = [...base];
  // The 3rd is whichever of the base tones sits a 3rd above the root (3 or 4).
  if (ext === "sus2" || ext === "sus4") {
    steps = steps.filter((s) => s !== 3 && s !== 4);
    steps.push(ext === "sus2" ? 2 : 5);
  } else if (ext === "add9") {
    steps.push(14);
  }
  return [...new Set(steps)].sort((a, b) => a - b);
}

/**
 * Render a chord's symbolic spec to absolute pitches: quality+extension stack →
 * inversion → voicing → optional slash bass. Pure; ascending + de-duped. This is
 * what a *committed* (edited or authored) chord renders from.
 */
export function renderModelChord(mc: ModelChord): number[] {
  const root = mc.octave * 12 + (((mc.root % 12) + 12) % 12);
  let pitches = [...new Set(chordIntervals(mc.quality, mc.extension).map((s) => root + s))].sort(
    (a, b) => a - b,
  );
  pitches = invert(pitches, mc.inversion);
  pitches = revoice(pitches, mc.voicing);
  if (mc.slashBass != null) {
    // Nearest occurrence of the slash pitch class at or below the chord's bass.
    const low = pitches[0] ?? root;
    let bp = ((mc.slashBass % 12) + 12) % 12 + Math.floor(low / 12) * 12;
    if (bp >= low) bp -= 12;
    if (!pitches.includes(bp)) pitches = [bp, ...pitches];
  }
  return [...new Set(pitches)].sort((a, b) => a - b);
}

/** Display label for a chord, honouring its slash bass. */
function labelFor(mc: Pick<ModelChord, "pitches" | "root" | "slashBass">): string {
  const base = chordName(mc.pitches) || NOTE_NAMES[((mc.root % 12) + 12) % 12]!;
  if (mc.slashBass != null) return `${base}/${NOTE_NAMES[((mc.slashBass % 12) + 12) % 12]}`;
  return base;
}

// --- Filling the model ------------------------------------------------------

/**
 * Build the shared model from a clip's notes by detecting chords. Each chord is
 * `source: "detected"`, keeps its original notes (for lossless Keep-timing), and
 * is seeded with a best-effort symbolic spec so it can be edited. Pure.
 */
export function detectionToModel(notes: Note[], beatsPerBar = BEATS_PER_BAR): ChordModel {
  return detectChords(notes, beatsPerBar).map((c) => {
    const m = matchChord(c.pitches);
    const low = c.pitches.length ? Math.min(...c.pitches) : 60;
    const root = m ? m.rootPc : ((low % 12) + 12) % 12;
    return {
      pitches: [...c.pitches],
      startTime: c.start,
      duration: c.span,
      velocity: c.velocity,
      source: "detected" as const,
      locked: false,
      name: chordName(c.pitches) || NOTE_NAMES[root]!,
      rawNotes: c.notes,
      root,
      quality: m ? m.quality : "",
      octave: Math.floor(low / 12),
      inversion: 0,
      voicing: "close",
      extension: "none",
      slashBass: null,
      edited: false,
    };
  });
}

/**
 * Build the shared model from a generated progression. Renders the progression
 * once (so Smooth voice-leading is honoured across chords), then groups the
 * notes back per slot into authored ModelChords. Pure.
 */
export function progressionToModel(
  prog: GeneratedProgression,
  scale: Scale,
  opts: { defaultVoicing?: VoicingStyle; smooth?: boolean } = {},
): ChordModel {
  const notes = slotsToNotes(prog, scale, opts);
  return prog.slots.map((slot) => {
    const pitches = notes
      .filter((n) => Math.abs(n.startTime - slot.start) < 1e-6)
      .map((n) => n.pitch)
      .sort((a, b) => a - b);
    const m = matchChord(pitches);
    const low = pitches.length ? pitches[0]! : 60;
    const root = m ? m.rootPc : ((low % 12) + 12) % 12;
    const slashBass = slot.bass != null && pitches.length ? ((pitches[0]! % 12) + 12) % 12 : null;
    return {
      pitches,
      startTime: slot.start,
      duration: slot.span,
      velocity: slot.velocity,
      source: "authored" as const,
      locked: !!slot.locked,
      name: labelFor({ pitches, root, slashBass }),
      root,
      quality: m ? m.quality : "",
      octave: Math.floor(low / 12),
      inversion: slot.inversion ?? 0,
      voicing: slot.voicing ?? opts.defaultVoicing ?? "close",
      extension: slot.extension ?? "none",
      slashBass,
      edited: false,
    };
  });
}

// --- Editing (commit-on-edit) ----------------------------------------------

/** The symbolic fields a chord edit may touch. */
export type ChordEdit = Partial<
  Pick<ModelChord, "root" | "quality" | "octave" | "inversion" | "voicing" | "extension" | "slashBass">
>;

/**
 * Apply a symbolic edit to a chord and re-render it. For a *detected* chord the
 * first edit commits it (`edited` → true): it stops rendering from its original
 * notes and starts rendering from the (now-authoritative) symbolic fields.
 * Returns a new ModelChord; does not mutate the input. Pure.
 */
export function editChord(mc: ModelChord, patch: ChordEdit): ModelChord {
  const next: ModelChord = { ...mc, ...patch, edited: true };
  next.pitches = renderModelChord(next);
  next.name = labelFor(next);
  return next;
}

// --- The single render pipeline --------------------------------------------

export interface FeelOptions {
  strategy: RhythmStrategy;
  beatsPerBar?: number;
  swing?: number; // 0..1
  humTiming?: number; // beats of timing humanize
  humVel?: number; // velocity units of humanize
  arp?: ArpDirection; // for the arpeggiate strategy
  scale?: Scale; // for melodic strategies (moving top / arp snap)
}

/**
 * Flatten the shared model to notes with the chosen feel — the one path the
 * preview and Apply both use. Untouched detected chords keep their original
 * notes (so "Keep timing" is bit-for-bit); everything else is re-rhythmed from
 * its pitch set. Swing + humanize ride on top. Pure.
 */
export function modelToNotes(model: ChordModel, opts: FeelOptions): Note[] {
  const bpb = opts.beatsPerBar && opts.beatsPerBar > 0 ? opts.beatsPerBar : BEATS_PER_BAR;
  const chords: Chord[] = model.map((mc) => ({
    start: mc.startTime,
    span: Math.max(mc.duration, 1e-6),
    bar: Math.floor(mc.startTime / bpb + 1e-6),
    pitches: mc.pitches,
    velocity: mc.velocity,
    // Original notes only survive for an untouched detected chord; once edited
    // (or authored) "Keep timing" re-blocks from the current pitches instead.
    notes: mc.source === "detected" && !mc.edited ? mc.rawNotes : undefined,
  }));
  let out = chordsToNotes(chords, opts.strategy, bpb, { arp: opts.arp, scale: opts.scale });
  if (opts.swing && opts.swing > 0) out = swing(out, opts.swing);
  if ((opts.humTiming ?? 0) > 0 || (opts.humVel ?? 0) > 0) {
    out = humanize(out, opts.humTiming ?? 0, opts.humVel ?? 0);
  }
  return out;
}
