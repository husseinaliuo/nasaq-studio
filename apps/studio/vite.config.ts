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
});
