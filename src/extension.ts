// spin-wheel-of-fifths — an interactive circle-of-fifths chord-progression
// generator for MIDI clips.
//
// Right-clicking a MidiClip opens a modal webview with an animated wheel: spin
// for a (minor-weighted) key + auto-generated diatonic progression, or click
// wedges to build one by hand. Nothing touches the Set until Apply, which posts
// the chosen notes back over Live's WebView bridge. All musical logic lives in
// the pure, unit-tested modules (./fifths, ./spin, ./generator, ./chordmodel,
// ./rhythm); the dialog UI is in ./webview, inlined at build time as
// __INTERFACE_HTML__.
//
// This is the P0 scaffold: the host wiring + apply path are in place (ported
// from the Midnight Tools sibling), and the webview currently opens a themed
// placeholder. The wheel renderer + generate/audition flow land in P2–P5.
import {
  initialize,
  ClipSlot,
  MidiClip,
  Track,
  type ActivationContext,
  type ExtensionContext,
  type Handle,
} from "@ableton-extensions/sdk";
import { type Note } from "./rhythm.js";

type OutputTarget = "replace" | "newClip" | "newTrack";
interface ApplyResult {
  notes: Note[];
  target?: OutputTarget;
  length?: number; // beats, for sizing a freshly-created clip
  name?: string;
}

// Injected by build.ts: the dialog HTML with the UI bundle inlined and a
// `__CTX_JSON__` placeholder we fill per-invocation.
declare const __INTERFACE_HTML__: string;

const ID = "wheel-of-fifths";

// Live's time signature is global and not exposed per-clip in API 1.0.0 — only
// per Scene. We seed the dialog's meter from the first scene's signature as a
// best-effort default (quarter-note beats per bar); the dialog lets the user
// correct it. Falls back to 4/4 and warns if the read is unavailable.
function songBeatsPerBar(context: ExtensionContext<"1.0.0">): number {
  try {
    const scene = context.application.song.scenes[0];
    // The SDK returns these as BigInt — convert before any arithmetic, or
    // `num * 4` throws "Cannot mix BigInt and other types".
    const num = Number(scene?.signatureNumerator);
    const den = Number(scene?.signatureDenominator);
    if (!num || !den || Number.isNaN(num) || Number.isNaN(den)) return 4;
    return (num * 4) / den;
  } catch (err) {
    console.warn(`[${ID}] could not read time signature, defaulting to 4/4:`, err);
    return 4;
  }
}

// The clip's key, only when Live's Scale Mode is actually on — otherwise we
// can't trust rootNote/scaleName to reflect the music, so the wheel falls back
// to its own default focus (A minor) instead of pre-selecting a wedge.
function songScale(
  context: ExtensionContext<"1.0.0">,
): { root: number; intervals: number[]; name: string } | null {
  try {
    const song = context.application.song;
    if (!song.scaleMode) return null;
    const intervals = song.scaleIntervals;
    if (!intervals?.length) return null;
    return { root: song.rootNote, intervals, name: song.scaleName };
  } catch (err) {
    console.warn(`[${ID}] could not read scale:`, err);
    return null;
  }
}

function songTempo(context: ExtensionContext<"1.0.0">): number | undefined {
  try {
    return context.application.song.tempo;
  } catch {
    return undefined;
  }
}

/**
 * Write the produced notes to the chosen destination. "replace" is a single
 * undo step (sync, withinTransaction). "newClip"/"newTrack" create a clip,
 * which is async, so they run outside a transaction (the SDK's withinTransaction
 * is sync-only) — the creation + note-fill is still atomic from the user's view.
 */
async function applyResult(
  context: ExtensionContext<"1.0.0">,
  clip: MidiClip<"1.0.0">,
  res: ApplyResult,
): Promise<void> {
  const target = res.target ?? "replace";
  const length = res.length && res.length > 0 ? res.length : 16;

  if (target === "replace") {
    context.withinTransaction(() => {
      clip.notes = res.notes;
    });
    return;
  }

  let dest: MidiClip<"1.0.0">;
  if (target === "newTrack") {
    const track = await context.application.song.createMidiTrack();
    if (res.name) track.name = res.name;
    const slot = track.clipSlots[0];
    if (!slot) throw new Error("new track has no clip slot");
    dest = await slot.createMidiClip(length);
  } else {
    // newClip — same track as the clicked clip; needs an empty session slot.
    const slot = clip.parent;
    if (!(slot instanceof ClipSlot)) {
      throw new Error("New clip needs a Session-view clip (no slot for this clip)");
    }
    const track = slot.parent;
    if (!(track instanceof Track)) throw new Error("clip slot has no track");
    const empty = track.clipSlots.find((s) => s.clip === null);
    if (!empty) throw new Error("no empty clip slot on this track — free one and retry");
    dest = await empty.createMidiClip(length);
  }
  dest.notes = res.notes;
  if (res.name) dest.name = res.name;
}

/**
 * Surface a failed Apply to the user. SDK 1.0.0's UI has no toast/notification —
 * only modal dialogs — so a failure that used to vanish into console.error gets
 * a small modal instead. Best-effort: if even this dialog can't open, we've
 * still logged at the call site.
 */
async function showError(context: ExtensionContext<"1.0.0">, err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  const esc = (s: string): string =>
    s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><style>` +
    `html,body{margin:0;height:100%;font:13px/1.5 system-ui,-apple-system,sans-serif;` +
    `background:#160d24;color:#e8e3f5;display:flex;flex-direction:column}` +
    `main{padding:20px 22px;flex:1}h1{margin:0 0 8px;font-size:14px;color:#ff5fa8}` +
    `p{margin:0;color:#cdc6e0;white-space:pre-wrap;word-break:break-word}` +
    `footer{padding:12px 22px;text-align:right;border-top:1px solid #2a1d44}` +
    `button{font:inherit;padding:7px 16px;border-radius:6px;border:1px solid transparent;` +
    `color:#fff;font-weight:600;cursor:pointer;background:linear-gradient(120deg,#7b3ff2,#ff2b8e)}` +
    `</style></head><body><main><h1>Wheel of Fifths couldn't apply</h1><p>${esc(message)}</p></main>` +
    `<footer><button id="ok" autofocus>OK</button></footer><script>` +
    `var send=function(){var m={method:"close_and_send",params:["ok"]};` +
    `if(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.live)` +
    `window.webkit.messageHandlers.live.postMessage(m);` +
    `else if(window.chrome&&window.chrome.webview)window.chrome.webview.postMessage(m);};` +
    `document.getElementById("ok").onclick=send;` +
    `document.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key==="Escape")send();});` +
    `</script></body></html>`;
  try {
    await context.ui.showModalDialog(`data:text/html,${encodeURIComponent(html)}`, 460, 200);
  } catch {
    /* the error dialog itself failed to open — the console.error at the call site stands */
  }
}

export function activate(activation: ActivationContext) {
  const context = initialize(activation, "1.0.0");
  console.info(`[${ID}] activate() ran — registering actions`);

  // Spin the Wheel of Fifths via the modal webview.
  context.commands.registerCommand(`${ID}.spin`, (arg: unknown) => {
    void (async () => {
      try {
        const clip = context.getObjectFromHandle(arg as Handle, MidiClip);
        const ctx = {
          notes: clip.notes,
          duration: clip.duration,
          name: clip.name,
          beatsPerBar: songBeatsPerBar(context),
          tempo: songTempo(context),
          scale: songScale(context),
        };
        // The SDK types numeric getters as `number` but some return BigInt at
        // runtime (e.g. scene signature). JSON.stringify throws on BigInt, which
        // would silently stop the dialog from opening — coerce defensively.
        const json = JSON.stringify(ctx, (_k, v) => (typeof v === "bigint" ? Number(v) : v));
        const html = __INTERFACE_HTML__.replace("__CTX_JSON__", () => json);
        const result = await context.ui.showModalDialog(
          `data:text/html,${encodeURIComponent(html)}`,
          // The wheel + chord strip + piano-roll preview share a near-square
          // dialog; Live's WKWebView runs AbletonSans taller than a browser's
          // system font, so keep headroom (final size tuned against the Pencil
          // sketch in P2).
          820,
          760,
        );
        const parsed = JSON.parse(result) as ApplyResult | null;
        // Cancel/Escape posts back null; an empty notes array means "nothing
        // staged" — never replace a clip with no notes (it reads as a silent
        // no-op / data loss). The webview also disables Apply here; this is the
        // host-side backstop.
        if (!parsed?.notes?.length) return;
        try {
          await applyResult(context, clip, parsed);
        } catch (err) {
          console.error(`[${ID}] Wheel of Fifths apply failed:`, err);
          await showError(context, err);
        }
      } catch (err) {
        console.error(`[${ID}] Wheel of Fifths dialog failed:`, err);
      }
    })();
  });
  context.ui.registerContextMenuAction("MidiClip", "Spin the Wheel of Fifths…", `${ID}.spin`);
}
