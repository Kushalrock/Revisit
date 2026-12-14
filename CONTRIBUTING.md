# Contributing to Revisit

Use a GitHub issue for a bug or a feature proposal. Include the version, platform, and steps to reproduce the problem. If the issue needs study content, create a small original example with fictional data. Keep credentials, backups, production URLs, and copyrighted study material out of reports and pull requests.

## Develop the Web app

Use Node.js 22. From the repository root:

```sh
npm ci
npm run dev
```

Run `npm run build` before submitting changes. Use `npm run preview` to test the production files in `dist/` at `http://127.0.0.1:4173`. When the build already exists, `node scripts/serve.mjs` can serve it without installing dependencies. Host at the origin root over HTTPS outside localhost so the service worker can operate.

## Build Android for development

Use Node.js 22, JDK 21, and Android SDK Platform 35. Capacitor packages the production Web assets in the APK. From the repository root:

```powershell
npm ci
npm run android:sync
Set-Location android
.\gradlew.bat :app:assembleDebug
```

On macOS or Linux, use `./gradlew :app:assembleDebug` from the `android` directory. The development APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. Install it with Android Studio or `adb install -r app-debug.apk`. Maintainers can follow the [Android signing guide](docs/android-signing.md) for release builds.

## Check your changes

For fixes that affect study or sync, exercise the affected flow in both device-only and server modes. Test Android changes to importing, exporting, or networking on a device or emulator. Check the layout at phone and tablet widths.

Keep pull requests focused. Include the behavior you changed and the checks you ran. Preserve pack and item IDs unless the meaning changes, and preserve local data when updating storage.

Contributions to Revisit are made under [GPL-3.0-only](LICENSE). See the [Code of Conduct](CODE_OF_CONDUCT.md) and send vulnerability reports through the process in [SECURITY.md](SECURITY.md).
