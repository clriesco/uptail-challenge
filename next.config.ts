import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // At half-screen width its badge covers the message box. Errors still show up.
  devIndicators: false,
  // Otherwise `next dev` writes an AGENTS.md at the root of the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
