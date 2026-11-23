/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Slack Aubergine brand ramp — primary is Slack's signature
        // deep purple (#611C69 light / #A559A5 dark). Components follow
        // the existing `text-brand-600 dark:text-brand-400` pattern. Each step reads a CSS variable (the Theme Changer
        // sets them); the triplets here are the default aubergine.
        brand: {
          50: 'rgb(var(--brand-50, 250 245 251) / <alpha-value>)',
          100: 'rgb(var(--brand-100, 243 232 244) / <alpha-value>)',
          200: 'rgb(var(--brand-200, 231 209 234) / <alpha-value>)',
          300: 'rgb(var(--brand-300, 212 173 217) / <alpha-value>)',
          400: 'rgb(var(--brand-400, 192 124 192) / <alpha-value>)',
          500: 'rgb(var(--brand-500, 165 89 165) / <alpha-value>)',
          600: 'rgb(var(--brand-600, 97 28 105) / <alpha-value>)',
          700: 'rgb(var(--brand-700, 75 21 76) / <alpha-value>)',
          800: 'rgb(var(--brand-800, 61 18 64) / <alpha-value>)',
          900: 'rgb(var(--brand-900, 51 16 55) / <alpha-value>)',
          950: 'rgb(var(--brand-950, 30 8 33) / <alpha-value>)',
        },
        // Warm purple-gray neutral ramp — complements the aubergine
        // accent and reads correctly in dark-mode surfaces via
        // `dark:bg-surface-900` convention.
        surface: {
          50: '#faf8fb',
          100: '#f4f0f7',
          200: '#e5dde8',
          300: '#cfc3d4',
          400: '#8c7a94',
          500: '#6b5a73',
          600: '#5a4660',
          700: '#45354b',
          750: '#392b3f',
          800: '#2d2333',
          850: '#231a29',
          900: '#1a0f24',
          950: '#0d0614',
        },
      },
      fontFamily: {
        sans: ['Outfit', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-out',
        'slide-up': 'slideUp 0.3s ease-out',
        'slide-in-right': 'slideInRight 0.3s ease-out',
        'pulse-slow': 'pulse 3s infinite',
        'shimmer': 'shimmer 2s infinite',
        'collapsible-down': 'collapsible-down 0.2s ease-out',
        'collapsible-up': 'collapsible-up 0.2s ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideInRight: {
          '0%': { opacity: '0', transform: 'translateX(20px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'collapsible-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-collapsible-content-height)' },
        },
        'collapsible-up': {
          from: { height: 'var(--radix-collapsible-content-height)' },
          to: { height: '0' },
        },
      },
    },
  },
  plugins: [],
};
