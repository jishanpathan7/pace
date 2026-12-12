import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Pace — auto speed for YouTube',
    description:
      'Plays every YouTube video at your speed. Music, Shorts, live and short clips stay at 1×. Speeds per channel and per category.',
    // Content scripts in the page's world (world: 'MAIN') need Chrome 111+.
    minimum_chrome_version: '111',
    // offscreen: runs the on-device speech model for subtitles (off until the user turns them on).
    permissions: ['storage', 'offscreen'],
    host_permissions: ['https://www.youtube.com/*'],
    // The speech runtime is WebAssembly, loaded from the package itself.
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';" },
  },
});
