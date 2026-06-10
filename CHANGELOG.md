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

[Unreleased]: https://github.com/ecarter/ableton-spin-wheel-of-fifths/commits/main
