import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  theme: { extend: { colors: { brand: '#232B5D' } } },
  plugins: [],
}

export default config
