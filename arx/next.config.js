/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // scripts/pack-bundle.sh packs .next/standalone for the ARX AI desktop app.
  output: 'standalone',
  // Trace from this folder, not from the ARX AI workspace around it.
  outputFileTracingRoot: __dirname,
  images: {
    domains: ['localhost', '127.0.0.1'],
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
