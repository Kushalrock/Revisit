# Revisit

Revisit is an offline-first revision app for Web and Android. Organize study packs into projects and subjects, then revise each subtopic with explanations, worked examples, recall, and questions. Start with a library on your device, or connect to a self-hosted Revisit server for sync and sharing.

## Start the Web build

Node.js 22 is the development baseline.

```sh
npm ci
npm run dev
```

For a production Web build:

```sh
npm run build
npm run preview
```

The preview serves `dist/` on `http://127.0.0.1:4173`. When `dist/` has already been built, `node scripts/serve.mjs` starts the preview without installing dependencies. Serve at the origin root over HTTPS for a hosted installable Web app. The service worker needs a secure origin or localhost.

## Build and install Android

Use Node.js 22, JDK 21, and Android SDK Platform 35. Capacitor packages the same production Web assets that the browser uses. From the project root:

```powershell
npm ci
npm run android:sync
Set-Location android
.\gradlew.bat :app:assembleDebug
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. It is debug-signed for sideloading. Use Android Studio or `adb install -r app-debug.apk` to install it. For a store release, build with your own release signing credentials. Android accepts ZIP files in its file picker and file sharing menu.

GitHub Actions runs the **Android APK** workflow. It builds the web assets used by Capacitor and uploads a debug APK as the **Revisit-Android-debug** artifact. To download it, open a successful **Android APK** run and look under **Artifacts**.

## Self-host with Docker

```sh
docker compose up --build -d
```

The Web app and API are on `http://127.0.0.1:8090` by default, using a persistent Docker volume. Visit `http://127.0.0.1:8090/_/` through the installer link in `docker compose logs revisit` to create the PocketBase admin. In the dashboard, add a record with an email and password to the `users` collection. To use it from another device, put the service behind your HTTPS reverse proxy and enter its HTTPS origin in Revisit. For example, on a server where Caddy runs on the host:

```caddy
study.example.com {
    reverse_proxy 127.0.0.1:8090
}
```

Set `REVISIT_REGISTRATION=open` in a local Compose `.env` to enable self-registration, or set it to `invite` with `REVISIT_INVITE_CODE` of at least 20 characters to require a shared server invite. The default is `closed`. For a local Android emulator, use `adb reverse tcp:8090 tcp:8090` and enter `http://127.0.0.1:8090` in the app. Configure PocketBase email delivery if you want its standard email-based account recovery.

Each signed-in account gets a separate cached library on the device. Importing, reading and answering questions work offline after the app is installed or the web client has loaded and cached its assets. In server mode, private study data syncs to your account and is accessible only to that account through Revisit. A server administrator controls the host and its database.

Choose **Private** or **Public on this server** when importing a collection ZIP. A public import is installed immediately on the device and queued for publication on the next successful sync. Its selected packs and display name appear to signed-in members of that server. Review history stays private. You can cancel a queued publication or unpublish a shared collection. Already installed copies belong to their recipients.

In **You → Account profile**, edit your display name, email address, or password. Email and password changes require your current password and sign out other sessions. Changing the sign-in address clears its verification status.

## Study workflow

- **Library.** Create projects and subjects, import packs, and move topics without losing progress. The importer validates ZIP entries and content references, previews revisions, and tracks study history by stable item ID.
- **Collection ZIPs.** Import a whole subject or project from one ZIP. Export from a project or subject in Library, or download a server collection from Shared collections. All ZIP files contain study material only. Installed revisions and their progress are kept when they are already current.
- **Focus.** Read, reveal steps, try recall, and apply the idea. The stage strip reflects the material available. Choose Study in order to continue through a pack.
- **Practice.** Shuffle recall and questions, run a test with immediate or deferred feedback, and optionally time questions. Vignette questions stay together. Results link to explanations and group test scores by subtopic.
- **Review.** FSRS calculates due items from review history. The Revisit list keeps missed or partly recalled items until answered correctly twice. You can adjust a subtopic’s mastery after a session.
- **Data.** Export or restore a local backup from You. Backups contain the selected library and progress. Account passwords and tokens are outside the backup.

The manifest contract is `src/study-pack.schema.json`. ZIP integrity, exhibit links, and feedback links are also checked in `src/packs.mjs`. Keep stable pack and item IDs when publishing a revision that assesses the same material.

A collection ZIP contains existing individual pack ZIPs with an optional root `collection.json`. Format version 1 uses `title`, `project` and `packs` with one `{ "path": "packs/example.zip", "subject": "Subject name" }` entry per topic. For a ZIP of individual pack ZIPs without a collection manifest, Revisit uses the project and subjects in the individual manifests.

## Contributing and licensing

See [Contributing](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md), and the [Security policy](SECURITY.md). Revisit is licensed under the [GNU General Public License v3.0 only](LICENSE). [Third-party notices](THIRD_PARTY_NOTICES.md) cover bundled fonts and dependencies. Study materials have their own terms.
