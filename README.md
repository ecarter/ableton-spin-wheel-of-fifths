# Spin the Wheel of Fifths

An interactive **circle-of-fifths** chord-progression generator for **Ableton
Live 12**, built on the official [Extensions SDK](https://www.ableton.com/)
(1.0.0-beta). Right-click a MIDI clip to open an animated wheel:

- **Spin for a progression** — hit *Spin*, watch the wheel ease to a landing
  (minor-weighted, so A-minor and friends come up often), and get a mood-biased
  diatonic progression auto-generated in that key.
- **Click-to-build** — tap wedges to set the key or append chords; geometric
  proximity on the wheel *is* harmonic proximity (relative minor = vi, right
  neighbour = V, left = IV).

Both modes feed the same chord model and the same hear-before-commit WebAudio
audition + Apply path. It's a sibling of
[Midnight Tools](https://github.com/ecarter/ableton-midnight-tools) and shares
its pure musical core.

> **Status:** early development. The scaffold, host wiring, and pure
> circle-of-fifths logic are in place; the wheel UI, spin animation, and
> audition/apply flow are being built (see the phased plan in the repo).

## Development

```sh
npm install        # SDK is optional — pure tests + typecheck run without it
npm test           # vitest (pure modules)
npm run typecheck:ci  # typecheck the SDK-free targets
npm run preview    # open the dialog in a browser (no Live needed)
```

### Getting the SDK

The Ableton Extensions SDK + CLI are a proprietary beta and are **not**
redistributed in this repo. They're declared as `optionalDependencies` resolved
from `vendor/*.tgz` (gitignored), so `npm install` and CI succeed without them —
only building/packaging the `.ablx` needs them. Drop the two SDK tarballs into
`vendor/` and re-run `npm install` to build locally.

## License

MIT © E. T. Carter
