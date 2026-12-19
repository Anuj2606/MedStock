/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#18332b',
        muted: '#64756e',
        canvas: '#f5f8f6',
        leaf: '#176b4a',
        mint: '#e5f3ec',
      },
    },
  },
  plugins: [],
};
