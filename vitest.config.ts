import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx,js,jsx}"],
    environmentOptions: {
      jsdom: {
        pretendToBeVisual: true,
        url: "https://example.com",
      },
    },
    includeSource: ["src/**/*.{ts,tsx,js,jsx}"],
    // @ts-expect-error - vitest supports test.resolve but TS types may not reflect it
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        "@bi": path.resolve(__dirname, "./src/bi"),
      },
      extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@bi": path.resolve(__dirname, "./src/bi"),
    },
    extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
  },
});
