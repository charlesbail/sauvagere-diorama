import bundleAnalyzer from '@next/bundle-analyzer'

// ANALYZE=1 next build → .next/analyze/client.json (used by scripts/size.mjs). Sandbox only.
const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === '1',
  openAnalyzer: false,
  analyzerMode: 'json',
})

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // NEXT_DIST_DIR=.next-prod keeps a production build apart from a running dev server (both write .next).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // .glb files imported from src/house (scenery props) are emitted as hashed static files: the
  // import gives their URL. The PWA needs the same rule when src/house moves there.
  webpack(config) {
    config.module.rules.push({ test: /\.glb$/, type: 'asset/resource' })
    return config
  },
}

export default withBundleAnalyzer(nextConfig)
