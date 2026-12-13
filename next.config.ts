import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the public demo deployable without a Convex/Clerk secret pair:
  // pages render a configuration notice instead of throwing at build time.
  output: "standalone",
  // This repo has its own README and docs; do not let the toolchain add agent files.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
