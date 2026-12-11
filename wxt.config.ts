import { defineConfig } from 'wxt';

/*
 * Experimental generated subtitles are built only with PACE_SUBTITLES=1
 * (into .output-subtitles). The normal build, the one in the store, has no
 * subtitles code, no offscreen permission and no speech runtime.
 */
const SUBTITLES = process.env.PACE_SUBTITLES === '1';

export default defineConfig({
  outDir: SUBTITLES ? '.output-subtitles' : '.output',
  filterEntrypoints: SUBTITLES ? undefined : ['background', 'bridge', 'youtube', 'popup', 'welcome'],
  vite: () => ({ define: { __PACE_SUBTITLES__: JSON.stringify(SUBTITLES) } }),
  manifest: {
    name: 'Pace — auto speed for YouTube',
    description:
      'Plays every YouTube video at your speed. Music, Shorts, live and short clips stay at 1×. Speeds per channel and per category.',
    // Content scripts in the page's world (world: 'MAIN') need Chrome 111+.
    minimum_chrome_version: '111',
    permissions: SUBTITLES ? ['storage', 'offscreen'] : ['storage'],
    host_permissions: ['https://www.youtube.com/*'],
    ...(SUBTITLES && {
      // The speech runtime is WebAssembly, loaded from the package itself.
      content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';" },
    }),
  },
});
