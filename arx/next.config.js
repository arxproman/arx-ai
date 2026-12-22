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
  // On the web (Vercel) the bare address shows the showcase page; ?app=1 or
  // ?module=... opens the app. The desktop bundle keeps the app at the root.
  async rewrites() {
    if (process.env.VERCEL !== '1') return [];
    return {
      beforeFiles: [
        // arxproman.com shows the maddix site.
        {
          source: '/:path*',
          has: [{ type: 'host', value: '(www\\.)?arxproman\\.com' }],
          destination: 'https://maddixmhn.vercel.app/:path*',
        },
        {
          source: '/',
          missing: [
            { type: 'query', key: 'app' },
            { type: 'query', key: 'module' },
            // These hosts open the ARX OS app straight away.
            { type: 'host', value: 'os\\.arxproman\\.com' },
          ],
          destination: '/showcase/index.html',
        },
      ],
    };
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
