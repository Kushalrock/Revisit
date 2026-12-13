# Contributing to Revisit

Use a GitHub issue for a bug or a feature proposal. Include the version, platform, and steps to reproduce the problem. If the issue needs study content, create a small original example with fictional data. Keep credentials, backups, production URLs, and copyrighted study material out of reports and pull requests.

Use Node.js 22. Run `npm ci` and `npm run build` before submitting changes. For fixes that affect study or sync, exercise the affected flow in both device-only and server modes. Check the layout at phone and tablet widths. Use the Android build instructions in the [README](README.md) for changes to importing, exporting, or native networking.

Keep pull requests focused. Include the behavior you changed and the checks you ran. Preserve pack and item IDs unless the meaning changes, and preserve local data when updating storage.

Contributions to Revisit are made under [GPL-3.0-only](LICENSE). See the [Code of Conduct](CODE_OF_CONDUCT.md) and send vulnerability reports through the process in [SECURITY.md](SECURITY.md).
