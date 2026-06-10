// Fast UI/logic iteration WITHOUT Live: assemble the real dialog HTML with a
// sample context and open it in the browser. Edit the webview or pure modules,
// re-run `npm run preview`, refresh. Apply/Cancel are inert here (no Live
// bridge) — this is for previewing the wheel + UI, not applying.
import * as esbuild from "esbuild";
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";

const ui = await esbuild.build({
  entryPoints: ["src/webview/main.ts"],
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const tpl = fs.readFileSync("src/webview/interface.html", "utf8");
const html = tpl.replace("/*__UI_BUNDLE__*/", () => ui.outputFiles[0]!.text);

// Sample: an empty A-minor clip — the wheel's default focus (minor is home).
const ctx = {
  notes: [],
  duration: 16,
  name: "demo: (empty clip)",
  beatsPerBar: 4,
  tempo: 122,
  // A natural minor (root pitch-class 9), mirroring Live's song.scale* fields.
  scale: { root: 9, intervals: [0, 2, 3, 5, 7, 8, 10], name: "Minor" },
};
const out = html.replace("__CTX_JSON__", () => JSON.stringify(ctx));

const outPath = "/tmp/wheel-of-fifths-preview.html";
fs.writeFileSync(outPath, out);
console.log(`wrote ${outPath} (${out.length} bytes)`);
try {
  execFileSync("open", [outPath]);
} catch {
  /* non-macOS / headless: just leave the file */
}
