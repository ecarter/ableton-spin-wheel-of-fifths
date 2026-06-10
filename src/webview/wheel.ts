// SVG circle-of-fifths wheel — the P2 static wheel, built from the locked Pencil
// sketch (design/extension.pen) and driven by the pure geometry in fifths.ts.
//
// Layout (SVG user units, matches the sketch proportions):
//   centre (260,260); major ring r 160→222, minor ring r 100→160; hub r 92.
//   24 rim pegs at r 226; a gold flapper at top pointing at the 12-o'clock wedge;
//   radial labels at r 190 (major) / 128 (minor) — upright at top, tilting down
//   the sides, inverted at the bottom (rotation = wheelAngle, i.e. "up points
//   outward"). Clicking any wedge selects that key; the selected key + its
//   in-key neighbourhood (IV / V / relative) brighten, everything else dims.
//
// SVG (not canvas) for the wheel so wedges stay clickable, labels stay crisp,
// and theme colours come straight from CSS custom properties. The piano-roll
// preview (P3+) is the only canvas piece.

import {
  CIRCLE_ORDER,
  WEDGE_DEG,
  keyName,
  neighborhood,
  relativeMinor,
  relativeMajor,
  type Key,
  type KeyMode,
} from "../fifths.js";

const NS = "http://www.w3.org/2000/svg";
const C = 260; // centre x/y
const R_OUT_MAJ = 222;
const R_IN_MAJ = 160;
const R_OUT_MIN = 160;
const R_IN_MIN = 100;
const R_LABEL_MAJ = 190;
const R_LABEL_MIN = 128;
const R_PEG = 226;
const WEDGE_GAP = 2; // degrees of gap between wedges

const el = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

/** Point on the wheel at clockwise angle `a` (deg, 0 = top) and radius `r`. */
function pt(r: number, a: number): [number, number] {
  const rad = (a * Math.PI) / 180;
  return [C + r * Math.sin(rad), C - r * Math.cos(rad)];
}

/** Annular-sector path between two radii from angle a0 to a1 (a1 > a0). */
function sectorPath(rIn: number, rOut: number, a0: number, a1: number): string {
  const [ox0, oy0] = pt(rOut, a0);
  const [ox1, oy1] = pt(rOut, a1);
  const [ix1, iy1] = pt(rIn, a1);
  const [ix0, iy0] = pt(rIn, a0);
  return (
    `M ${ox0} ${oy0} A ${rOut} ${rOut} 0 0 1 ${ox1} ${oy1} ` +
    `L ${ix1} ${iy1} A ${rIn} ${rIn} 0 0 0 ${ix0} ${iy0} Z`
  );
}

const wedgeHue = (i: number): number => i * 30;
const majorFill = (i: number): string => `hsl(${wedgeHue(i)} 58% 46%)`;
const minorFill = (i: number): string => `hsl(${wedgeHue(i)} 30% 26%)`;

const keyId = (mode: KeyMode, i: number): string => `${mode}:${i}`;

/** Wheel index (0–11) of the wedge a key lives in. */
function wheelIndex(key: Key): number {
  const majorPc = key.mode === "major" ? key.pc : relativeMajor(key.pc);
  return CIRCLE_ORDER.indexOf(((majorPc % 12) + 12) % 12 as (typeof CIRCLE_ORDER)[number]);
}

export interface Wheel {
  el: SVGSVGElement;
  setSelected(key: Key): void;
  getSelected(): Key;
  /** Rotate the spinning rotor to `deg` (clockwise degrees about the centre). */
  setRotation(deg: number): void;
}

/**
 * Build the wheel. `onSelect` fires whenever a wedge is clicked (geometry =
 * harmony: the inner wedge under a major is its relative minor, the right
 * neighbour its dominant, the left its subdominant). `initial` is the starting
 * selection (defaults to A minor, since minor is home).
 */
export function buildWheel(
  onSelect: (key: Key) => void,
  onSpin: () => void = () => {},
  initial: Key = { pc: 9, mode: "minor" },
): Wheel {
  const svg = el("svg", { viewBox: "0 0 520 520", class: "wheel" });

  // --- defs: peg gradient + selection halo blur ---
  const defs = el("defs");
  const pegGrad = el("radialGradient", { id: "peg" });
  pegGrad.append(
    el("stop", { offset: "0%", "stop-color": "#fbfdff" }),
    el("stop", { offset: "100%", "stop-color": "#9aa7b6" }),
  );
  const haloFilter = el("filter", { id: "halo", x: "-100%", y: "-100%", width: "300%", height: "300%" });
  haloFilter.append(el("feGaussianBlur", { stdDeviation: "13" }));
  defs.append(pegGrad, haloFilter);
  svg.append(defs);

  // The rotor holds everything that spins (ring bases, wedges, labels, pegs,
  // halo); the flapper / chevrons / hub stay fixed on top. Because labels rotate
  // WITH their wedges, the wedge that lands under the top pointer ends with its
  // label upright (its own radial rotation + the rotor's settle sum to 360°).
  const rotor = el("g", { class: "rotor" });

  // --- ring bases (dark backing so gaps read as space) ---
  rotor.append(
    el("circle", { cx: C, cy: C, r: R_OUT_MAJ, fill: "#0c1118", stroke: "#1e2a38" }),
    el("circle", { cx: C, cy: C, r: R_OUT_MIN, fill: "#0c1118", stroke: "#22303f" }),
  );

  // --- selection halo (positioned/recoloured on select) ---
  const halo = el("circle", { r: 30, fill: "#ff5a6a", filter: "url(#halo)", opacity: "0", class: "halo" });
  rotor.append(halo);

  // --- wedges ---
  const wedges = new Map<string, SVGPathElement>();
  for (let i = 0; i < 12; i++) {
    const a0 = i * WEDGE_DEG - (WEDGE_DEG - WEDGE_GAP) / 2;
    const a1 = i * WEDGE_DEG + (WEDGE_DEG - WEDGE_GAP) / 2;
    const major = el("path", {
      d: sectorPath(R_IN_MAJ, R_OUT_MAJ, a0, a1),
      fill: majorFill(i),
      class: "wedge",
    });
    const minor = el("path", {
      d: sectorPath(R_IN_MIN, R_OUT_MIN, a0, a1),
      fill: minorFill(i),
      class: "wedge",
    });
    const majorKey: Key = { pc: CIRCLE_ORDER[i]!, mode: "major" };
    const minorKey: Key = { pc: relativeMinor(CIRCLE_ORDER[i]!), mode: "minor" };
    major.addEventListener("click", () => select(majorKey));
    minor.addEventListener("click", () => select(minorKey));
    wedges.set(keyId("major", i), major);
    wedges.set(keyId("minor", i), minor);
    rotor.append(major, minor);
  }

  // --- labels (radial, click-through to the wedge below) ---
  const labels = new Map<string, SVGTextElement>();
  for (let i = 0; i < 12; i++) {
    const a = i * WEDGE_DEG;
    for (const [mode, rLabel] of [
      ["major", R_LABEL_MAJ],
      ["minor", R_LABEL_MIN],
    ] as const) {
      const [lx, ly] = pt(rLabel, a);
      const pc = mode === "major" ? CIRCLE_ORDER[i]! : relativeMinor(CIRCLE_ORDER[i]!);
      const t = el("text", {
        x: lx,
        y: ly,
        transform: `rotate(${a} ${lx} ${ly})`,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        class: `label label-${mode}`,
      });
      t.textContent = keyName(pc, mode);
      labels.set(keyId(mode, i), t);
      rotor.append(t);
    }
  }

  // --- rim pegs (24, half on wedge boundaries, half on centres) ---
  for (let k = 0; k < 24; k++) {
    const [px, py] = pt(R_PEG, k * 15);
    rotor.append(el("circle", { cx: px, cy: py, r: k % 2 ? 4.5 : 3.5, fill: "url(#peg)", stroke: "#0b0f15", class: "peg" }));
  }

  svg.append(rotor);

  // --- flapper + click chevrons at top ---
  const [tipX] = pt(R_OUT_MAJ, 0);
  const flapTipY = C - R_OUT_MAJ + 16;
  svg.append(
    el("path", { d: `M ${tipX - 12} ${flapTipY - 32} L ${tipX + 12} ${flapTipY - 32} L ${tipX} ${flapTipY} Z`, class: "flapper" }),
    el("circle", { cx: tipX, cy: flapTipY - 36, r: 8, class: "flapper-pivot" }),
  );
  for (let s = 0; s < 3; s++) {
    const off = 52 + s * 34;
    const op = String(0.85 - s * 0.27);
    // Blink chase travels outer → inner (toward the flapper): the outermost
    // chevron (s=2) fires first, so the wave reads as motion into the pointer.
    const delay = `${((2 - s) * 0.12).toFixed(2)}s`;
    // right side points left toward the flapper, left side mirrors it
    svg.append(
      el("polyline", { points: `${tipX + off + 6},${flapTipY - 30} ${tipX + off},${flapTipY - 22} ${tipX + off + 6},${flapTipY - 14}`, class: "chevron", opacity: op, style: `animation-delay:${delay}` }),
      el("polyline", { points: `${tipX - off - 6},${flapTipY - 30} ${tipX - off},${flapTipY - 22} ${tipX - off - 6},${flapTipY - 14}`, class: "chevron", opacity: op, style: `animation-delay:${delay}` }),
    );
  }

  // --- hub (SPIN button — wired in P3) ---
  const hub = el("g", { class: "hub" });
  hub.append(
    el("circle", { cx: C, cy: C, r: 92, class: "hub-disc" }),
    Object.assign(el("text", { x: C, y: C - 4, "text-anchor": "middle", "dominant-baseline": "central", class: "hub-title" }), { textContent: "SPIN" }),
    Object.assign(el("text", { x: C, y: C + 20, "text-anchor": "middle", "dominant-baseline": "central", class: "hub-sub" }), { textContent: "minor-weighted" }),
  );
  hub.addEventListener("click", () => onSpin());
  svg.append(hub);

  // --- selection state ---
  let selected: Key = initial;

  function setSelected(key: Key): void {
    selected = key;
    const near = neighborhood(key.pc, key.mode);
    const tonicId = keyId(key.mode, wheelIndex(key));
    const nearIds = new Set([near.subdominant, near.dominant, near.relative].map((k) => keyId(k.mode, wheelIndex(k))));

    for (const [id, w] of wedges) {
      w.classList.toggle("is-tonic", id === tonicId);
      w.classList.toggle("is-near", nearIds.has(id) && id !== tonicId);
      w.classList.toggle("is-dim", id !== tonicId && !nearIds.has(id));
    }
    for (const [id, t] of labels) {
      t.classList.toggle("is-tonic", id === tonicId);
      t.classList.toggle("is-dim", id !== tonicId && !nearIds.has(id));
    }

    const [hx, hy] = pt(key.mode === "minor" ? R_LABEL_MIN : R_LABEL_MAJ, wheelIndex(key) * WEDGE_DEG);
    halo.setAttribute("cx", String(hx));
    halo.setAttribute("cy", String(hy));
    halo.setAttribute("r", "46");
    halo.setAttribute("fill", key.mode === "minor" ? "#ff6a7a" : "#ffd06a");
    halo.setAttribute("opacity", "0.9");
  }

  function select(key: Key): void {
    setSelected(key);
    onSelect(key);
  }

  function setRotation(deg: number): void {
    rotor.setAttribute("transform", `rotate(${deg} ${C} ${C})`);
  }

  setSelected(initial);
  return { el: svg, setSelected, getSelected: () => selected, setRotation };
}
