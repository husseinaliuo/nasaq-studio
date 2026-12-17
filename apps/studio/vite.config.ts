import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import arIQ from '../../packages/i18n/src/locales/ar-IQ.json' with { type: 'json' };

/** Fills the few words in index.html from the strings file, so no text is written in code. */
function htmlStrings(): Plugin {
  return {
    name: 'nasaq-html-strings',
    transformIndexHtml(html) {
      return html
        .replaceAll('%APP_NAME%', arIQ.app.name)
        .replaceAll('%NOSCRIPT%', arIQ.app.noscript);
    },
  };
}

export default defineConfig({
  plugins: [react(), cloudflare(), htmlStrings()],
  build: {
    // The page's rules (public/_headers) take fonts from the site only, never inlined in the
    // stylesheet, so even the smallest font file stays a file of its own.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
});
