import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

const INTEGRATION = "**/*.integration.test.{ts,tsx}";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
    projects: [
      { extends: true, test: { name: "unit", exclude: [...configDefaults.exclude, INTEGRATION] } },
      {
        extends: true,
        test: {
          name: "integration",
          include: [INTEGRATION],
          setupFiles: ["./src/test/own-database.ts"],
          globalSetup: ["./src/test/own-database.global.ts"],
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // server-only is not a direct dep; Next bundles it. Tests get the no-op variant.
      "server-only": path.resolve(__dirname, "node_modules/next/dist/compiled/server-only/empty.js"),
    },
  },
});
