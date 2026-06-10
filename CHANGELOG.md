# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims
to adhere to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The `[Unreleased]` section is the staging area: add notes here as you work, and
`npm run release` promotes them to a versioned section and publishes the GitHub
Release from them.

## [Unreleased]

### Added

- Project scaffold (P0): build/test/release pipeline, CI, and host wiring ported
  from the Midnight Tools sibling; right-clicking a MIDI clip opens a themed
  placeholder dialog.
- Pure circle-of-fifths core (P1): `fifths.ts` (wheel geometry, neighbourhoods,
  `keyToScale` bridge to the generator) and `spin.ts` (seeded, minor-weighted
  deterministic landing), both unit-tested.
- Interactive SVG wheel (P2): 12 major + 12 relative-minor wedges with radial
  labels, chrome rim pegs, a top flapper + two-sided "click" chevrons, and a
  SPIN hub. Click any wedge to select its key; the tonic and its in-key
  neighbourhood (IV / V / relative) light up while everything else dims, with
  the tonic emphasised by a bright outline, brightness lift, and a glow halo.
  A five-theme switcher — a single accent dot in the top-right opening a popout
  list of cosmic themes (Vortex / Pulsar / Eclipse / Aurora / Supernova,
  persisted) — that recolours the whole UI: title, pill, buttons, cards,
  selection glow, and the nebula background itself (tinted to the accent in the
  shader so it matches). Animated WebGL nebula background (drifting colour clouds
  + a parallax, twinkling star field).
- Spin & generate (P3): the SPIN hub (or Space/Enter) eases the wheel to a
  seeded, minor-weighted landing, then auto-generates a mood-biased diatonic
  progression in that key — shown in a chord strip (roman numerals + chord
  names) and a live canvas piano-roll preview. Per-chord lock; *Re-spin*
  reshuffles only the unlocked chords to in-key alternatives.
- Audition & apply (P4): an *Audition* button previews the staged chords through
  a small detuned-triangle synth at the song tempo, sweeping a playhead across
  the piano-roll and lighting up each chord card as it sounds (stops on spin,
  re-spin, key change, Escape, or a second click). *Apply* now writes the
  progression to Live: an output-target picker chooses Replace clip / New clip /
  New track, and the created clip is sized to the progression and stamped with a
  key + roman-numeral name (e.g. "Am · i–iv–v–i").
- Spin feel polish: gentler eased launch + settle (ease-in/out, slightly longer);
  a particle layer (`spinfx.ts`) whose dots spiral into the wheel centre as it
  winds up, swirl/orbit there for a beat, then spiral back out on the landing,
  over a gentle nebula zoom; blinking "click" chevrons that chase toward the
  flapper (and speed up mid-spin); and a peg-ratchet click that ticks as each rim
  peg passes the flapper, thinning out as the wheel slows. The particle layer is
  shadow-free (cheap additive glow) and DPR-capped to stay smooth.
- Click-to-build (P5): a *Build* toggle turns the wheel into a chord palette —
  while it's on, clicking a wedge appends the diatonic chord nearest that wedge's
  root (chromatic clicks snap into the current key) instead of re-keying, so a
  progression can be assembled by hand. Each card gains a remove ✕ (only shown in
  build mode), *Clear* empties the strip to start from scratch, and the key/scale
  stays anchored to the last spin. Per-chord lock, Audition, and Apply all work on
  a hand-built progression unchanged.
- `npm run preview` assembles the real dialog with a sample context and opens it
  in a browser — full wheel/spin/generate iteration without launching Live.

[Unreleased]: https://github.com/ecarter/ableton-spin-wheel-of-fifths/commits/main
