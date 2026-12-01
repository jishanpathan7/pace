import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Pace — auto speed for YouTube',
    description:
      'Plays every YouTube video at your speed. Music, Shorts, live and short clips stay at 1×. Speeds per channel and per category.',
    // Content scripts in the page's world (world: 'MAIN') need Chrome 111+.
    minimum_chrome_version: '111',
    permissions: ['storage'],
    host_permissions: ['https://www.youtube.com/*'],
  },
});
