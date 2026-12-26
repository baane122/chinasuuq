# ChinaSuuq Mobile · Unified Market 1.0.0

ChinaSuuq Mobile is a React Native/Expo application for the ChinaSuuq logistics platform, enabling users to track shipments, get quotes, and manage orders on the go.

## Tech Stack

- **Framework**: Expo SDK 58 (React Native 0.88)
- **Navigation**: Expo Router
- **State Management**: Zustand v5
- **Database**: Supabase (PostgreSQL)
- **Styling**: React Native core + Tailwind-like utilities
- **Translation**: Custom i18n with expo-localization
- **Native Modules**: Secure Store, Haptics, Image, Linear Gradient, WebView, Camera/Screen capture

## Setup Instructions

### Prerequisites

- Node.js 22+
- npm or pnpm
- Expo CLI (`npm install -g eas-cli`)
- Expo account (for EAS builds)
- Apple Developer account (iOS builds) / Google Play Console (Android builds)

### Local Development

```bash
# Navigate to mobile app
cd apps/mobile

# Install dependencies
npm install

# Start development server
npm start

# Run on Android emulator
npm run android

# Run on iOS simulator
npm run ios

# Run on web (for testing)
npm run web
```

### Expo Go

1. Install Expo Go from [App Store](https://apps.apple.com/app/expo-go/id982107779) or [Google Play](https://play.google.com/store/apps/details?id=host.exp.exponent)
2. Scan the QR code from the terminal after running `npm start`
3. App will load on your device

## Environment Variables

Create a `.env` file in `apps/mobile/` with the following variables:

```env
# Supabase Configuration
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here

# Optional: Development flags
EXPO_PUBLIC_DEV_BUILD=1
```

> **Note**: The app uses `app.config.js` to merge environment variables. For EAS builds, set these in the EAS dashboard or `eas.json`.

## Unified market configuration

The five customer tabs are Home, Categories, Basket, Orders and Account.
Photo and link requests stay on the device until the customer chooses a handoff.
The app searches the ChinaSuuq catalogue locally when the provider service is unavailable.

- Set `EXPO_PUBLIC_MARKETPLACE_ORIGIN` only to the HTTPS origin of the deployed marketplace service. Omit it for catalogue and draft mode. Provider credentials stay on the service.
- Unified Market 1.0.0 uses the existing server-configured fee and `submit_mobile_order`. The proposed tiered pricing and v2 database migration remain on the experimental branch.
- The public version stays at **1.0.0** on Android and iOS. EAS increments the internal Android build number for every preview APK. The internal runtime `1.0.0-glass` requires a new binary with expo-blur. Keep builds on `1.0.0-unified` on their existing update stream. Check `apk-manifest.json` for the signed APK currently offered on the website.

## Available Scripts

| Script | Description |
|--------|-------------|
| `start` | Start Expo development server |
| `android` | Build and run on Android device/emulator |
| `ios` | Build and run on iOS simulator |
| `web` | Start web development server |
| `tsc` | Type check without emitting |
| `verify` | Run all verification scripts (TypeScript + feature checks) |

### Verification Scripts

These scripts verify critical functionality before deployment:

```bash
# Run all verifications
npm run verify

# Individual verification scripts
npm run verify:webview      # Verify webview runtime
npm run verify:translate    # Verify translation client
npm run verify:translate-inpage  # Verify in-page translation
npm run verify:usd          # Verify USD conversion
npm run verify:inbatches    # Verify batch operations
npm run verify:session      # Verify marketplace session
npm run verify:states       # Verify cart and states
```

## Folder Structure

```
apps/mobile/
├── app/                    # Expo Router file-based routing
│   ├── (auth)/            # Authentication screens
│   ├── (tabs)/            # Main tab navigation
│   │   ├── home.tsx       # Home screen
│   │   ├── categories.tsx # Markets and categories
│   │   ├── basket.tsx     # Shared basket
│   │   ├── orders.tsx     # Orders and tracking
│   │   └── account.tsx    # User profile
│   └── +not-found.tsx     # 404 fallback
├── src/
│   ├── api/               # API client and service layer
│   ├── components/        # Reusable UI components
│   │   ├── ui/           # Base UI primitives
│   │   ├── home/         # Home screen components
│   │   ├── marketplace/  # Marketplace components
│   │   ├── product/      # Product detail components
│   │   ├── checkout/     # Checkout flow
│   │   ├── profile/      # Profile components
│   │   ├── cart/         # Shopping cart
│   │   ├── market/       # Market-specific components
│   │   ├── staff/        # Staff/admin features
│   │   ├── orders/       # Order management
│   │   └── animations/   # Lottie/animations
│   ├── config/            # App configuration
│   ├── db/                # Database helpers
│   ├── hooks/             # Custom React hooks
│   ├── i18n/              # Internationalization
│   ├── lib/               # Shared utilities and clients
│   ├── store/             # Zustand stores
│   └── types/             # TypeScript type definitions
├── assets/                # Images, fonts, and static files
│   ├── images/           # App icons and splash screen
│   └── fonts/            # Custom fonts
├── scripts/               # Build and verification scripts
├── app.json              # Expo configuration
├── app.config.js         # Dynamic config with env vars
├── eas.json              # EAS Build profiles
├── babel.config.js       # Babel configuration
├── metro.config.js       # Metro bundler config
└── tsconfig.json         # TypeScript configuration
```

## Deployment Guide

### Expo Go (Development)

```bash
npm start
```
Scan the QR code with Expo Go app.

### Development Build (Custom Client)

```bash
# Install development build on device
eas build --profile development --platform android
eas build --profile development --platform ios
```

### Mac release launcher

On a clean `release/chinasuuq-<version>` branch, run `./Release-ChinaSuuq.command --check` at the repository root to check the existing signed APK and version settings offline. The launcher expects Node 22+, EAS CLI, GitHub SSH or a signed-in GitHub CLI, Java and Android SDK Build Tools.

Double-click `Release-ChinaSuuq.command` to push the release branch, start or resume both EAS builds and download the artifacts to `.build/<version>/`. Complete any Apple signing prompts in Terminal. The launcher checks the Android package, ARM support, certificate, increasing version code and source commit before it updates the website APK on the release branch. The launcher reconciles separate Git histories only when the files match exactly. It stops if GitHub has different changes. Review the signed APK commit before merging to `main` for deployment. Rerun after a connection failure to resume. Neither app is submitted to a store.

### Android APK and iOS release

Run these commands from `apps/mobile` with an authenticated EAS CLI. The APK uses the existing Android signing key. The IPA requires Apple distribution credentials for `com.chinasuuq.app`. EAS increments the internal build numbers independently of the version in `app.json`.

```bash
eas build --platform android --profile preview
eas build --platform ios --profile production
```

With GitHub linked to the Expo project, run `eas workflow:run mobile-release.yml` to build both without submitting them. Use the separate manual `production.yml` workflow only when ready to submit both apps to the stores.

For an iOS Simulator build without Apple signing, run `eas build --platform ios --profile ios-simulator`. This release build runs without Metro on a Mac and cannot be installed on an iPhone.

For a Google Play bundle, run `eas build --platform android --profile production`.

### Submit to Stores

```bash
# Submit Android to Google Play
eas submit --platform android

# Submit iOS to App Store Connect
eas submit --platform ios
```

### OTA Updates (Expo Updates)

```bash
# Publish update to existing installed apps
eas update --branch main

# Publish to specific branch
eas update --branch develop
```

## Troubleshooting

### Common Issues

| Issue | Solution |
|-------|----------|
| `expo start` fails | Run `npm install` and clear cache: `npx expo start --clear` |
| Build fails on iOS | Ensure Xcode command line tools are set: `xcode-select --parse-snapshot` |
| Android build fails | Check Java version: `java -version` (requires JDK 17+) |
| Supabase connection fails | Verify env vars are set correctly in `app.config.js` |
| Metro bundler port conflict | Kill existing process: `lsof -ti:8081 | xargs kill` |

### Clear Cache

```bash
# Clear Expo cache
npx expo start --clear

# Clear npm cache
npm cache clean --force
```

### Reset Project

```bash
# Remove node_modules and reinstall
rm -rf node_modules
npm install

# Remove build artifacts
rm -rf .expo dist android ios
```

## Additional Resources

- [Expo Documentation](https://docs.expo.dev/)
- [EAS Build Guide](https://docs.expo.dev/eas/build/)
- [Expo Router](https://docs.expo.dev/router/introduction/)
- [Supabase React Native](https://supabase.com/docs/guides/getting-started/tutorials/with-expo-react-native)
- [Zustand](https://zustand.docs.pmnd.rs/)
