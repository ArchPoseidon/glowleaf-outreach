/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { bg: '#F4F6F3', ink: '#17211C', brand: '#1E6B47', line: '#DDE3DE', mint: '#8FD3AE', muted: '#55615A' },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'], display: ['Space Grotesk', 'Inter', 'sans-serif'] },
    },
  },
  plugins: [],
};
