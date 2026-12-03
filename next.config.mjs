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
}

export default withBundleAnalyzer(nextConfig)
