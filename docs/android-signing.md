# Android release signing

Android requires a signing certificate for installation. GitHub CI normally produces a **debug APK** with the debug certificate. A signed release APK uses a permanent release key so future versions can update the same app. An APK signed with the new release key cannot upgrade an earlier debug installation in place.

Before switching from a debug build, sync your library or export and verify a backup under **You → Data**. Uninstall the debug build, install the release APK, then sign in or restore the backup.

## Build a signed APK in GitHub Actions

1. Open **Actions → Android APK → Run workflow**.
2. Select `main` and enable **Build an APK with the release signing key**.
3. Open the successful run and download **Revisit-Android-release** from **Artifacts**. It contains `Revisit-release.apk`.

The signing job is manual and limited to `main`. It assembles the unsigned release, aligns and signs it, and verifies the result with `apksigner` before uploading the APK. Normal pushes and pull requests publish only a debug APK.

## Configure signing in your own repository

Use a restricted GitHub Actions environment named `android-release`. Allow deployments from `main` only. In that environment, create these secrets:

| Environment secret | Value |
|---|---|
| `REVISIT_ANDROID_KEYSTORE_BASE64` | Base64 of the password-protected PKCS#12 keystore, with its signing key under the alias `revisit`. |
| `REVISIT_ANDROID_KEYSTORE_PASSWORD` | Keystore and private-key password. |

Set these through GitHub environment secrets or `gh secret set --repo OWNER/REPO --env android-release NAME`. Keep the encrypted keystore and its password in secure, separately backed-up storage. GitHub Actions secrets are write-only through the GitHub API. Reuse the same signing certificate and increase Android's `versionCode` for upgrades.

For a local check, run `apksigner verify --verbose --print-certs Revisit-release.apk` and compare the public SHA-256 certificate fingerprint with your signing key's certificate.

The release certificate for the original Revisit repository has the SHA-256 fingerprint `F7:93:2C:E9:29:B1:97:2E:2D:41:30:8C:C2:FA:69:67:DB:32:90:7B:7A:60:FD:3C:B5:6F:2A:75:EB:3D:69:93`.
