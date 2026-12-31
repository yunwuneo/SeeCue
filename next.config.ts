import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const versionJson = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "version.json"), "utf8")
) as { version: string; build: number };

const nextConfig: NextConfig = {
  output: process.env.NEWMEET_STANDALONE === "1" ? "standalone" : undefined,
  outputFileTracingRoot: process.cwd(),
  outputFileTracingExcludes: {
    "*": ["**/Application Data/**", "**/AppData/**"],
  },
  serverExternalPackages: ["playwright-core"],
  env: {
    NEXT_PUBLIC_APP_VERSION:
      process.env.SEECUE_APP_VERSION?.trim() || versionJson.version,
    NEXT_PUBLIC_APP_BUILD:
      process.env.SEECUE_APP_BUILD?.trim() || String(versionJson.build),
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      // Ensure Node.js built-in node:sqlite is left external for server runtime
      config.externals = config.externals || [];
      if (Array.isArray(config.externals)) {
        config.externals.push("node:sqlite");
      }
    }
    config.watchOptions = {
      ...config.watchOptions,
      ignored: ["**/Application Data/**", "**/AppData/**"],
    };
    return config;
  },
};

export default nextConfig;
