import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.harmonystream.app",
  appName: "HarmonyStream",
  webDir: "dist-android",
  server: { androidScheme: "http", cleartext: true },
};

export default config;