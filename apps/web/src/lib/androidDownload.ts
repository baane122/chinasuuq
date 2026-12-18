import manifest from "../../../mobile/apk-manifest.json";

// Old downloads were cached for a day. A new Android version code must give
// returning customers a fresh URL, even while their previous APK is cached.
export const androidDownload = {
  href: `/app/chinasuuq.apk?build=${manifest.androidVersionCode}`,
  version: manifest.appVersion,
  build: manifest.androidVersionCode,
  megabytes: (manifest.bytes / 1_000_000).toFixed(1),
};
