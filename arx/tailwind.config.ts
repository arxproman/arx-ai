import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './modules/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        arx: {
          dark: '#04060a',
          panel: '#0b1019',
          line: '#223045',
          text: '#e8eef5',
          muted: '#8ea3b8',
          accent: '#4fd1c5',
          accent2: '#7c9dff',
          warn: '#ff6b6b',
          ok: '#34d399',
          glass: 'rgba(10, 16, 26, 0.72)',
        },
      },
      backdropBlur: {
        xs: '2px',
        glass: '12px',
        heavy: '24px',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'ring': 'ring 1.5s infinite',
        'float': 'float 6s ease-in-out infinite',
        'scan': 'scan 2s linear infinite',
      },
      keyframes: {
        ring: {
          '0%': { boxShadow: '0 0 0 0 rgba(255, 107, 107, 0.6)' },
          '70%': { boxShadow: '0 0 0 14px rgba(255, 107, 107, 0)' },
          '100%': { boxShadow: '0 0 0 0 rgba(255, 107, 107, 0)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-12px)' },
        },
        scan: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100%)' },
        },
      },
      fontFamily: {
        vazir: ['"Vazirmatn"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
