import { fileURLToPath } from 'node:url';

// A full path, because Turbopack resolves a relative plugin path from its own
// build folder rather than from this file.
const tintFallback = fileURLToPath(new URL('./postcss-tint-fallback.cjs', import.meta.url));

const config = {
  plugins: {
    '@tailwindcss/postcss': {},
    // After Tailwind: gives tints a see-through fallback for browsers without
    // color-mix(), which otherwise paint `bg-error/10` solid red.
    [tintFallback]: {},
  },
};

export default config;
