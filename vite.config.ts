import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function createQrHotelPrefetchPlugin(): Plugin {
  let cachedSnippet: string | null = null;

  const getSnippet = () => {
    if (cachedSnippet !== null) return cachedSnippet;
    try {
      const cfgPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
        apiKey?: string;
      };
      const projectId = encodeURIComponent(raw.projectId || '');
      const databaseId = encodeURIComponent(raw.firestoreDatabaseId || '(default)');
      const apiKey = encodeURIComponent(raw.apiKey || '');
      if (!projectId) {
        cachedSnippet = '';
        return cachedSnippet;
      }
      const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/hotels/`;
      const suffix = apiKey ? `?key=${apiKey}` : '';
      cachedSnippet = `<script>(function(){try{var id=(new URLSearchParams(location.search).get('hotel')||'').trim();if(!id||id.length<2||id.length>128||!/^[a-zA-Z0-9_-]+$/.test(id))return;var url=${JSON.stringify(baseUrl)}+encodeURIComponent(id)+${JSON.stringify(suffix)};window.__MAHLI_HOTEL_PREFETCH__={hotelId:id,promise:fetch(url,{headers:{Accept:'application/json'}}).then(function(r){return r.status===200?r.json().then(function(b){return{status:200,body:b};}):{status:r.status,body:null};}).catch(function(){return null;})};}catch(_){}})();</script>`;
      return cachedSnippet;
    } catch {
      cachedSnippet = '';
      return cachedSnippet;
    }
  };

  return {
    name: 'mahli-qr-hotel-prefetch',
    transformIndexHtml(html) {
      return html.replace('<!--MAHLI_QR_PREFETCH-->', getSnippet());
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), createQrHotelPrefetchPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
