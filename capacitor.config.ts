import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.brianbrown.conquista',
  appName: 'Conquista',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;