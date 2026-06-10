import { defineConfig } from "vitest/config";

// Mirror esbuild's `.html` text loader (build.ts) so importing a `.html` dialog
// resolves to its contents as a string under vitest too.
function htmlAsText() {
  return {
    name: "html-as-text",
    transform(code: string, id: string) {
      if (!id.endsWith(".html")) return null;
      return { code: `export default ${JSON.stringify(code)};`, map: null };
    },
  };
}

export default defineConfig({
  plugins: [htmlAsText()],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
