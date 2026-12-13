import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["convex/**/*.test.ts", "app/**/*.test.ts", "scripts/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["convex/lib/**/*.ts"],
      thresholds: { statements: 100, functions: 100, lines: 100 },
    },
  },
});
