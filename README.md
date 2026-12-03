<div align="center">
  <h1><img src="https://github.com/ravinraven/polaris/blob/master/res/readme/logo.png?raw=true"/></h1>

  [![Actions Status](https://github.com/ravinraven/polaris-web/workflows/Build/badge.svg)](https://github.com/ravinraven/polaris-web/actions)
  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

  ![Polaris Web UI](https://github.com/ravinraven/polaris/blob/master/res/readme/web_ui.png?raw=true "Polaris Web UI")
</div>

# About

Polaris Web is the built-in web client of the [Polaris](https://github.com/ravinraven/polaris) music server, to enjoy your music collection from any computer or mobile device. It is free and open-source software.

## About this fork

This is a personal fork of [agersant/polaris-web](https://github.com/agersant/polaris-web), made to go with the [ravinraven/polaris](https://github.com/ravinraven/polaris) server fork. It uses the OpenSubsonic API that the server fork provides, so it needs that server and will not work against upstream Polaris. Issues and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

# Features

- 💿️ Browse your music by album, artist or genre
- 📂 Browse your music as a file tree, with a filter by name or extension, and folders that only hold one folder opened for you
- 🔍️ Search with per-field queries
- 🌊 Song audio-waveform visualization
- 🎶 Optional gapless playback (in the preferences)
- ⌨️ Keyboard shortcuts for playback, pages and search (press `?` to list them)
- 📝 Playlists, with import and export (M3U8) and a report of what an import left out
- 🔑 API key management, and an administrator switch for the OpenSubsonic API
- 🌈 Dark mode variants and customizable color palette
- 👁️ Button to show a password while typing it
- 💬 Tooltips that name icon-only controls

# Getting started

Polaris Web has to be served by a Polaris server fork. Build it, then point the server at the result:

1. Install [Node.js](https://nodejs.org) version 22.12 or more
2. Run `npm install` followed by `npm run build`
3. Start Polaris with `-w` set to the `dist` folder created by the build, for example `polaris -w path/to/polaris-web/dist`. See the [server documentation](https://github.com/ravinraven/polaris#installation) to install and configure the server.

To work on the client, see [CONTRIBUTING.md](CONTRIBUTING.md).

# Documentation

- 👷 [Contribute to Polaris Web](CONTRIBUTING.md)
- 🔌 [OpenSubsonic API](https://github.com/ravinraven/polaris/blob/master/docs/OPENSUBSONIC.md)
- 📒 [Server changelog](https://github.com/ravinraven/polaris/blob/master/CHANGELOG.md)
- 🔧 [Server configuration](https://github.com/ravinraven/polaris/blob/master/docs/CONFIGURATION.md)

# License

[MIT](LICENSE). Polaris was created by [Antoine Gersant](https://github.com/agersant), this fork builds on that work.
