import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.NEWMEET_STANDALONE === "1" ? "standalone" : undefined,
  serverExternalPackages: ["playwright-core"],
  webpack: (config, { isServer }) => {
    if (isServer) {
      // Ensure Node.js built-in node:sqlite is left external for server runtime
      config.externals = config.externals || [];
      if (Array.isArray(config.externals)) {
        config.externals.push("node:sqlite");
      }
    }
    return config;
  },
};

export default nextConfig;
