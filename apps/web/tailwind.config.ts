import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        alpine: {
          bg: '#0E1929',
          sky: '#132238',
          glass: 'rgba(11, 18, 30, 0.78)',
        },
        ice: {
          DEFAULT: '#38D4FF',
          glow: '#0EA5E9',
          severe: '#0284C7',
        },
        slateShade: '#94A3B8',
        sun: {
          DEFAULT: '#FFB020',
          glow: '#F59E0B',
        },
      },
      fontFamily: {
        display: ['var(--font-space-grotesk)', 'sans-serif'],
        sans: ['var(--font-inter)', 'sans-serif'],
        mono: ['var(--font-jetbrains-mono)', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
