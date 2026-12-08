import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Set by the Next.js "security" upgrade (16.4.0 -> 16.5.1, 2026-12-08) so
  // Next knows this app takes security patches via the agent upgrade flow.
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
