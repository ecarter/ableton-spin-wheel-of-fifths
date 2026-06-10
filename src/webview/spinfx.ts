// Spin particle field — discrete particles that spiral INTO the wheel centre as
// it winds up, ORBIT/swirl there for a beat, then spiral back out on the landing.
// A transparent, full-screen canvas overlay (pointer-events:none) above the
// wheel; it runs only during a spin and clears itself when the burst ends. Kept
// separate from the nebula so the background keeps its own slow drift + zoom.
//
// Motion is kinematic in polar coordinates (angle + radius about the centre)
// rather than a physics sim: the radius eases from the rim down to a small orbit
// radius while the angle advances every frame, so the dots visibly circle the
// middle instead of just collapsing to a point; on the landing the radius grows
// again (still rotating) and they fade as they fly out.

interface Particle {
  ang: number; // current angle about the centre (radians)
  rad: number; // current radius from the centre (px)
  omega: number; // angular speed (rad/s); shared sign = coherent swirl
  startR: number; // initial (rim) radius
  orbitR: number; // radius it settles into while swirling in the middle
  expV: number; // outward radial speed once it bursts (px/s)
  hue: number;
  size: number;
  x: number;
  y: number;
  px: number; // previous position (for the motion-blur streak)
  py: number;
}

export interface SpinFx {
  /** Kick off a burst converging on (cx,cy) in CSS px, lasting ~durationMs. */
  burst(cx: number, cy: number, durationMs: number): void;
  /** Cancel + clear immediately (dialog teardown). */
  stop(): void;
}

const NOOP_FX: SpinFx = { burst() {}, stop() {} };

export function startSpinFx(canvas: HTMLCanvasElement): SpinFx {
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return NOOP_FX;
  const g: CanvasRenderingContext2D = ctx2d;

  let dpr = 1;
  function resize(): void {
    // Soft particles don't need full DPR; cap low to keep the fullscreen
    // overlay's per-frame compositing + fill cost down.
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  }
  resize();
  window.addEventListener("resize", resize);

  let raf = 0;
  let particles: Particle[] = [];

  function clear(): void {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  }

  function burst(cx: number, cy: number, durationMs: number): void {
    cancelAnimationFrame(raf);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const maxR = Math.hypot(w, h) * 0.55;
    const N = 64;
    const swirlDir = Math.random() < 0.5 ? 1 : -1; // one coherent swirl direction
    // Seat a particle at the rim and pick its orbit radius + angular speed.
    const place = (p: Particle): void => {
      p.ang = Math.random() * Math.PI * 2;
      p.startR = maxR * (0.4 + 0.6 * Math.random());
      p.rad = p.startR;
      p.orbitR = 24 + Math.random() * 80; // where it swirls in the middle
      p.omega = swirlDir * (2.8 + Math.random() * 2.4); // rad/s
      p.expV = 320 + Math.random() * 380; // outward speed on the burst
      p.x = cx + Math.cos(p.ang) * p.rad;
      p.y = cy + Math.sin(p.ang) * p.rad;
      p.px = p.x;
      p.py = p.y;
    };
    particles = Array.from({ length: N }, (_, i) => {
      const p: Particle = {
        ang: 0, rad: 0, omega: 0, startR: 0, orbitR: 0, expV: 0,
        hue: (i / N) * 360, size: 1.1 + Math.random() * 2.2,
        x: 0, y: 0, px: 0, py: 0,
      };
      place(p);
      return p;
    });

    const startedAt = performance.now();
    const suckEnd = durationMs * 0.45; // spiral-in completes → orbit/swirl phase
    const explodeAt = durationMs * 0.85; // then spiral back out
    let exploded = false;

    const step = (now: number): void => {
      const elapsed = now - startedAt;
      const t = Math.min(1, elapsed / durationMs);
      const dt = 1 / 60;
      const w2 = canvas.clientWidth;
      const h2 = canvas.clientHeight;

      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalCompositeOperation = "source-over";
      g.clearRect(0, 0, w2, h2);
      g.globalCompositeOperation = "lighter"; // additive glow
      g.lineCap = "round";

      if (!exploded && elapsed >= explodeAt) exploded = true;

      const explodeFade = exploded
        ? Math.max(0, 1 - (elapsed - explodeAt) / Math.max(1, durationMs - explodeAt))
        : 1;
      // Eased 0→1 spiral-in progress (radius rim → orbitR over the suck phase).
      const ti = Math.min(1, elapsed / suckEnd);
      const easeIn = 1 - Math.pow(1 - ti, 3);

      for (const p of particles) {
        // Angle always advances (the swirl); a touch faster when tighter, slower
        // as it flies out — capped so it can't blow up.
        const wScale = Math.min(2.2, Math.sqrt((p.orbitR + 30) / (p.rad + 30)));
        p.ang += p.omega * wScale * dt;
        p.rad = exploded
          ? p.rad + p.expV * dt // spiral back out
          : p.startR + (p.orbitR - p.startR) * easeIn; // spiral in, then hold orbit

        p.px = p.x;
        p.py = p.y;
        p.x = cx + Math.cos(p.ang) * p.rad;
        p.y = cy + Math.sin(p.ang) * p.rad;

        const alpha = explodeFade; // always visible while swirling; fades on burst
        if (alpha <= 0.01) continue;

        // Motion-blur streak + a cheap two-disc additive glow. (No shadowBlur —
        // a blur pass per particle per frame is what made it lag.)
        g.strokeStyle = `hsla(${p.hue}, 90%, 64%, ${alpha * 0.5})`;
        g.lineWidth = p.size;
        g.beginPath();
        g.moveTo(p.px, p.py);
        g.lineTo(p.x, p.y);
        g.stroke();

        g.fillStyle = `hsla(${p.hue}, 90%, 60%, ${alpha * 0.32})`;
        g.beginPath();
        g.arc(p.x, p.y, p.size * 3, 0, 6.2832);
        g.fill();
        g.fillStyle = `hsla(${p.hue}, 95%, 80%, ${alpha})`;
        g.beginPath();
        g.arc(p.x, p.y, p.size, 0, 6.2832);
        g.fill();
      }

      if (t < 1 && (!exploded || explodeFade > 0.02)) {
        raf = requestAnimationFrame(step);
      } else {
        clear();
        particles = [];
      }
    };
    raf = requestAnimationFrame(step);
  }

  return {
    burst,
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      clear();
      particles = [];
    },
  };
}
