import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg-boss", "exceljs", "xlsx", "@prisma/client", "prisma"],
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  turbopack: {},
  webpack: (config, { dev }) => {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: [
          "**/.git/**",
          "**/.next/**",
          "**/node_modules/**",
          "**/logs/**",
          "**/storage/**",
          "**/data/**",
          "**/backups/**",
        ],
      };
    }
    return config;
  },
};

export default nextConfig;
