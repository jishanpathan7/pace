import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Pace — auto speed for YouTube',
    description:
      'Plays YouTube videos at your preferred speed automatically. Music, Shorts and live streams stay at 1x. Per-channel overrides.',
    permissions: ['storage'],
    host_permissions: ['https://www.youtube.com/*'],
  },
});
