<p align="center"><img src="public/brand/icon-large.png" alt="" width="64"></p>

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/wordmark-dark.svg">
    <img alt="Revisit" src="public/brand/wordmark-light.svg" width="190">
  </picture>
</h1>

<p align="center">An offline-first study app for Android and the web.</p>

<p align="center">
  <a href="https://github.com/Kushalrock/Revisit/releases/latest"><strong>Download for Android</strong></a>
  · <a href="#run-your-own-server">Self-host Revisit</a>
  · <a href="docs/study-packs.md">Make a study pack</a>
</p>

Open a subtopic, work through an explanation and a step-by-step example, then see what you can recall or answer. Revisit organizes study packs into **projects → subjects → topics → subtopics**, so you can pick up exactly where you left off.

<p align="center">
  <a href="docs/screenshots/home.png"><img src="docs/screenshots/home.png" alt="Revisit Home showing the next study session and its stages" width="235"></a>
  <a href="docs/screenshots/worked-example.png"><img src="docs/screenshots/worked-example.png" alt="A worked example with two revealed steps and a bookmark control" width="235"></a>
  <a href="docs/screenshots/search.png"><img src="docs/screenshots/search.png" alt="Library search with actions to open a matching explanation, example, or quiz" width="235"></a>
</p>

## Get started

1. Install the signed APK from the [latest Android release](https://github.com/Kushalrock/Revisit/releases/latest), or open your Revisit server address in a browser.
2. Choose **On this device** to study without an account. Choose **Connect a server** if you have a Revisit account and want to sync across devices.
3. Import a study pack or collection ZIP, or try the built-in sample. You can add more packs from **Library** or the Android share menu.

## How studying works

- **Review a subtopic.** Read explanations with formulas and charts, reveal worked steps as you go, and check your recall. Packs can include case studies with linked exhibits and questions.
- **Practice across topics.** Shuffle recall prompts, take a quiz, or return to missed questions in **Practice → Revisit list**.
- **Find and save what matters.** Search installed packs offline. Bookmark a formula, chart, or worked step under **Library → My projects → Saved for later**. Bookmarks stay on the device where you saved them.
- **Build a routine on Android.** Choose a time and days under **You → Reminders**. Adjust study haptics in **You → Haptic feedback**.

## Run your own server

The Revisit server hosts the web app and handles account sync and shared collections. Run Docker Compose from the repository directory.

```sh
docker compose up --build -d
```

1. Open the PocketBase setup link shown by `docker compose logs revisit`. The dashboard is at `http://127.0.0.1:8090/_/`.
2. In the dashboard, create a record in the `users` collection for each person who should have access. Registration is closed by default.
3. Put Revisit behind an HTTPS reverse proxy for access from other devices. Then enter that HTTPS address under **You → Storage and sync** in the Android app, or open it in a browser.

If Caddy runs on the Docker host, this site block forwards requests to Revisit.

```caddy
study.example.com {
    reverse_proxy 127.0.0.1:8090
}
```

Docker stores the server database in the `revisit-data` volume. You can set `REVISIT_REGISTRATION=open` in Compose’s `.env` for self-registration, or use `invite` with a `REVISIT_INVITE_CODE` of at least 20 characters. Configure PocketBase email delivery for email-based account recovery.

Server mode caches your library on each device. You can still study and log answers offline. Choose **Private** or **Public on this server** when importing a collection. A public import shares the selected material and your display name with members of that server. Your review history stays private. Manage your connection, profile, and backups from **You**.

## Make a study pack

A study pack is a ZIP with a JSON manifest and any bundled images. It can contain one topic with multiple subtopics, LaTeX formulas, tables, worked steps, recall prompts, and vignette questions. A collection ZIP can group several packs into one import.

Start with the [study pack authoring guide](docs/study-packs.md), [sample manifest](examples/average-speed/manifest.json), or [JSON Schema](src/study-pack.schema.json).

## Contributing

See [Contributing](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md), and the [Security policy](SECURITY.md). Revisit is licensed under the [GNU General Public License v3.0 only](LICENSE). [Third-party notices](THIRD_PARTY_NOTICES.md) cover bundled fonts and dependencies. Study materials have their own terms.
