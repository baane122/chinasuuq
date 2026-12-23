# ChinaSuuq Unified Market 1.0.0 build instructions

This document provides instructions for building and submitting the ChinaSuuq mobile app using Expo/EAS (Expo Application Services).

## Prerequisites

- Node.js 18+ installed
- npm or yarn package manager
- Expo CLI installed globally: `npm install -g expo-cli`
- EAS CLI installed globally: `npm install -g eas-cli`
- Expo account registered at https://expo.dev

## Android Build

### Build APK (for direct distribution)

```bash
cd apps/mobile
eas build --platform android --profile preview
```

The APK will be available for download from the EAS build output.

### Build AAB (for Google Play Store)

```bash
cd apps/mobile
eas build --platform android --profile production --clear-cache
```

This creates an Android App Bundle. Store submission is a separate step.

## iOS Build

### Build IPA (for TestFlight/App Store)

```bash
cd apps/mobile
eas build --platform ios --profile production
```

**Note:** iOS builds require:
- Apple Developer account ($99/year)
- Apple Distribution certificate installed
- Provisioning profile configured
- Mac with Xcode for signing (EAS Build handles this automatically)

### Build for TestFlight

```bash
cd apps/mobile
eas build --platform ios --profile production
eas submit --platform ios
```

## Submitting to Stores

### Google Play Store

1. Upload the AAB to Google Play Console
2. Fill in app details (store listing, privacy policy, etc.)
3. Set release tracks (internal, closed, open, production)
4. Review and publish

Required credentials:
- Google Play Console account
- Service account key (`google-service-account.json`) - configured in `eas.json`

### Apple App Store

1. Upload the IPA to App Store Connect
2. Fill in app details (metadata, screenshots, privacy policy)
3. Submit for App Review
4. Respond to any review feedback

Required credentials:
- Apple Developer account
- App Store Connect access
- Valid provisioning profiles

## Build Profiles

The project uses four EAS build profiles defined in `eas.json`:

| Profile | Description | Use Case |
|---------|-------------|----------|
| `development` | Development client | Local testing, CI debugging |
| `preview` | Internal distribution | Beta testing, internal review |
| `production` | Store distribution | Android AAB or signed iOS archive |
| `ios-simulator` | Standalone iOS simulator app | Testing on macOS |

## Environment Variables

The following environment variables are configured in `eas.json`:

- `EXPO_PUBLIC_SUPABASE_URL`: Supabase project URL
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`: Supabase anonymous key

## Verification Scripts

Before building, run the verification scripts to ensure code quality:

```bash
cd apps/mobile
npm run verify
```

This runs:
- TypeScript type check (`tsc --noEmit`)
- WebView runtime verification
- Translation client verification
- USD in-page verification
- In-batches verification
- Marketplace session verification
- Cart and states verification

## Troubleshooting

### Common Issues

1. **Build fails with certificate errors**: Ensure your Apple Developer certificates are up to date
2. **Play Store upload fails**: Check that your service account key has the correct permissions
3. **EAS build times out**: Increase build timeout or optimize app size

### Getting Build Logs

```bash
eas build:view --platform android --latest
eas build:view --platform ios --latest
```

## Version management

Keep the public version at **1.0.0** for Unified Market. Check `apps/mobile/app.json`, `apps/mobile/package.json` and the two root version entries in `apps/mobile/package-lock.json`.

EAS increments the Android preview build number so existing customers can update in place. Verify the certificate is unchanged and the new version code is higher than the one in `apps/mobile/apk-manifest.json`. The internal runtime `1.0.0-unified` isolates native updates from earlier builds. The app displays **1.0.0**.
