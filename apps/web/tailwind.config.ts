import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#05070B',
        bone: '#EEF2F6',
        telemetry: '#8A96A3',
        freeze: {
          DEFAULT: '#EE5B2C',
          glow: '#C52C20',
        },
        shaded: '#F8A94F',
        sunlit: '#22E58B',
        ice: '#38E8FF',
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
