import type { Config } from 'tailwindcss';

/** Tokens do design system (PRD M01.3). Cores via variáveis CSS para suportar tema escuro. */
const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: 'rgb(var(--c-primary) / <alpha-value>)', hover: 'rgb(var(--c-primary-hover) / <alpha-value>)' },
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
        warning: 'rgb(var(--c-warning) / <alpha-value>)',
        success: 'rgb(var(--c-success) / <alpha-value>)',
        surface: { DEFAULT: 'rgb(var(--c-surface) / <alpha-value>)', muted: 'rgb(var(--c-surface-muted) / <alpha-value>)' },
        brand: { DEFAULT: 'rgb(var(--c-brand) / <alpha-value>)', ink: 'rgb(var(--c-brand-ink) / <alpha-value>)' },
        gold: 'rgb(var(--c-gold) / <alpha-value>)',
        ink: { DEFAULT: 'rgb(var(--c-text) / <alpha-value>)', muted: 'rgb(var(--c-text-muted) / <alpha-value>)' },
      },
      fontFamily: { sans: ['var(--font-inter)', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
export default config;
