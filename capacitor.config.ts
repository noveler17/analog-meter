import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.noveler17.analogmeter',
  appName: 'AnalogMeter',
  webDir: 'dist-native',
  loggingBehavior: 'none',
  android: { webContentsDebuggingEnabled: false },
}

export default config
