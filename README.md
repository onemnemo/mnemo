<p align="center">
  <img src=".github/assets/banner.svg" width="100%" alt="Mnemo" />
</p>

<p align="center">
  <strong>Notes, databases, flashcards and mind maps in one open source app.</strong><br />
  Free for Windows, macOS and Linux. Your work stays on your computer.
</p>

<p align="center">
  <a href="https://github.com/onemnemo/mnemo/releases"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/download-dark.svg" /><img src=".github/assets/download-light.svg" alt="Download Mnemo" height="40" /></picture></a>&nbsp;
  <a href="https://www.mnemo.one/docs"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/docs-dark.svg" /><img src=".github/assets/docs-light.svg" alt="Documentation" height="40" /></picture></a>&nbsp;
  <a href="CONTRIBUTING.md"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/contribute-dark.svg" /><img src=".github/assets/contribute-light.svg" alt="Contribute" height="40" /></picture></a>
</p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://www.mnemo.one/readme/note-dark.webp" /><img alt="A chemistry note in Mnemo with a cover, equations and a table" src="https://www.mnemo.one/readme/note-light.webp" width="100%" /></picture>
</p>

<p align="center">
  <a href="#install">Install</a> &nbsp;&nbsp;
  <a href="#privacy">Privacy</a> &nbsp;&nbsp;
  <a href="#backups">Backups</a> &nbsp;&nbsp;
  <a href="https://www.mnemo.one/roadmap">Roadmap</a> &nbsp;&nbsp;
  <a href="SUPPORT.md">Support</a>
</p>

## Features

- **Notes.** Write with equations, images, tables and code. Link related pages and export to Markdown or PDF.
- **Databases.** Keep pages in a table, a list or a board, with filters, sorting and groups. Import and export CSV files.
- **Flashcards.** Review with FSRS or practise without changing your schedule. Import decks from Anki.
- **Mind maps.** Connect ideas on an infinite canvas. Export a diagram as PNG or SVG, or turn it into a Markdown outline.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.mnemo.one/readme/flashcards-dark.webp" /><img alt="Reviewing a flashcard with the answer shown" src="https://www.mnemo.one/readme/flashcards-light.webp" /></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.mnemo.one/readme/mindmap-dark.webp" /><img alt="A mind map of how memory works" src="https://www.mnemo.one/readme/mindmap-light.webp" /></picture></td>
</tr>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.mnemo.one/readme/database-dark.webp" /><img alt="Coursework in a database, shown as a table" src="https://www.mnemo.one/readme/database-light.webp" /></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.mnemo.one/readme/board-dark.webp" /><img alt="The same database shown as a board" src="https://www.mnemo.one/readme/board-light.webp" /></picture></td>
</tr>
</table>

<details>
<summary><strong>More features and formats</strong></summary>

Use cloze cards and image occlusion, organise decks in folders and export to Anki. Notes, decks and maps all support `.mnemo` files.

Arrange widgets on Home, search across your library and customise keyboard shortcuts. Choose a light or dark theme and use Mnemo in English, French, German, Spanish, Japanese or Norwegian Bokmål.

</details>

## Install

[Download Mnemo from GitHub Releases](https://github.com/onemnemo/mnemo/releases). Mnemo is in beta. [Back up your library](#backups) before upgrading.

| Platform | Download | Testing |
| --- | --- | --- |
| Windows 10 or 11, x64 | Installer or portable zip, not code signed yet | Most tested |
| macOS, Apple silicon | Installer or portable app, signed and notarized | Less tested |
| Linux, x64 | AppImage or portable archive | Least tested |

<details>
<summary><strong>Windows</strong></summary>

1. Download the Windows x64 installer, or download and unpack the portable zip.
2. Run Mnemo. If SmartScreen appears, choose **More info**, then **Run anyway**.

Mnemo requires the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/consumer/).
It is normally already present on Windows 11 and current Windows 10 installations. Windows
Server, LTSC and stripped Windows images may need it installed separately.

</details>

<details>
<summary><strong>macOS</strong></summary>

The macOS build supports Apple silicon. Download the `.pkg` installer, open it and follow the
steps.

For the portable app, download `Mnemo-Portable-osx-arm64.zip` and unpack it. Move **Mnemo.app**
into **Applications** before opening it the first time. Opened from Downloads, macOS runs it
from a read-only copy and Mnemo cannot update itself.

The first time you open Mnemo, macOS asks whether you want to open an app downloaded from the
internet. Choose **Open**.

</details>

<details>
<summary><strong>Linux</strong></summary>

The x64 build targets Ubuntu 22.04 or newer. Install the runtime packages for your distribution first.

**Ubuntu 24.04**

```bash
sudo apt install libfuse2t64 libwebkit2gtk-4.1-0 libjavascriptcoregtk-4.1-0 libgtk-3-0t64 libnotify4
```

**Ubuntu 22.04**

```bash
sudo apt install libfuse2 libwebkit2gtk-4.1-0 libjavascriptcoregtk-4.1-0 libgtk-3-0 libnotify4
```

Other distributions need equivalent GTK 3, WebKitGTK 4.1, JavaScriptCoreGTK, libnotify and
FUSE 2 packages. If libnotify, WebKitGTK, JavaScriptCoreGTK or GTK 3 is missing, Mnemo does not
start and says which package to install.

Download the AppImage, then run these commands in the download folder.

```bash
chmod +x Mnemo-linux-x64.AppImage
./Mnemo-linux-x64.AppImage
```

Mnemo turns off WebKit's DMA-BUF renderer at startup, because it causes a blank or black window
on some graphics drivers. It skips this if `WEBKIT_DISABLE_DMABUF_RENDERER` is already set. If
the window is still blank, check that the variable is not `0`, or set it explicitly:

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Mnemo-linux-x64.AppImage
```

</details>

<details>
<summary><strong>Verify a download</strong></summary>

Releases are built from this repository by GitHub Actions. Each release includes a
`SHA256SUMS.txt` file for its downloads.

Download `SHA256SUMS.txt` from the same release into the folder that holds your download, then
run the command for your platform there. In PowerShell, replace FILENAME with the downloaded file name. A match prints the file name, with `OK` on macOS and Linux.

* Windows, in PowerShell: `Select-String (Get-FileHash ".\FILENAME").Hash SHA256SUMS.txt`
* macOS: `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`
* Linux: `sha256sum -c --ignore-missing SHA256SUMS.txt`

</details>

<details>
<summary><strong>Upgrading to 0.10.0</strong></summary>

A library opened in 0.10.0 cannot be opened in an older version. Make a [backup](#backups) first. Mnemo also keeps a copy of the database in the backups folder for 30 days.

</details>

<details>
<summary><strong>Upgrading from 0.6.x</strong></summary>

Version 0.6.x does not offer the update, because the app's package identity changed in 0.8. Run
the new installer directly. Your data stays in the same folder and is migrated the first time
the new version opens. Close Mnemo and back up the data folder first.

</details>

## Privacy

Everything you create is stored on your computer. Mnemo has no accounts, ads or analytics. At startup, it checks GitHub Releases for updates. The request includes no account or usage data. Turn off the check in **Settings > Updates**.

## Backups

**Settings > Storage and data** creates a single backup file with your notes, databases, flashcards, mind
maps, settings, trash, and the images and files they use. Restore it from the same page. Mnemo
checks the file before replacing anything and keeps a copy of the data it replaces.

For a manual backup, open the data folder from **Settings > Storage and data**, close Mnemo, and
copy the whole folder.

A `.mnemo` export contains only the notes, decks or maps you selected. It does not include the
trash, the Home layout or settings. Items in the trash are deleted after 30 days.

<details>
<summary><strong>Uninstall Mnemo</strong></summary>

Remove an installed copy through the operating system. On macOS, drag **Mnemo.app** from
Applications to the Trash. Remove a portable copy by deleting its folder, or **Mnemo.app** on
macOS. Uninstalling does not delete your data folder. Delete it yourself to remove all Mnemo
data.

Turn off **Open Mnemo at login** in Settings before uninstalling. If Mnemo was removed first, clear the leftover
startup entry named `Mnemo` from the Windows Startup Apps list, the macOS login items, or your
Linux desktop's autostart settings.

</details>

## Contributing

Read the [contributor guide](CONTRIBUTING.md) and [coding standards](standards/README.md). See the [roadmap](https://www.mnemo.one/roadmap) for planned work.

<details>
<summary><strong>Architecture</strong></summary>

| Project | Contents |
| --- | --- |
| `mnemo-web` | React, TypeScript, Tailwind and Vite, with ProseMirror for editing and KaTeX for math. |
| `Mnemo.Host` | Opens the PhotinoX window, serves the interface and runs the local API on loopback only. |
| `Mnemo.Core` | Models and service interfaces. |
| `Mnemo.Infrastructure` | SQLite storage, notes, databases, flashcards, mind maps, import, export and PDF output through Typst. |

The backend uses .NET 10 and ASP.NET Core.

</details>

## Build from source

<details>
<summary><strong>Set up a development environment</strong></summary>

You will need the .NET 10 SDK, Node.js 24 and npm.

Install the frontend dependencies from the lockfile:

```bash
cd mnemo-web
npm ci
cd ..
```

Restore the bundled Typst binary, which PDF export needs:

```bash
./scripts/restore-typst.sh      # Linux and macOS
./scripts/restore-typst.ps1     # Windows
```

For development, start the host first:

```bash
dotnet run --project Mnemo.Host -- --dev
```

Then start the frontend in another terminal:

```bash
cd mnemo-web
npm run dev
```

The host writes the port and a token that Vite reads when it starts. On
Windows, `dev.bat` starts both in the right order.

Set `MNEMO_DATA_DIR` to an empty folder to develop against a separate profile.

</details>

## License

Mnemo is licensed under the [GNU Affero General Public License v3](LICENSE), except where a
directory contains its own `LICENSE` file. Versions up to and including 0.8.2 were released
under the Apache License 2.0. [NOTICE](NOTICE) has the details, and
[THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) covers bundled dependencies.

The Mnemo name and logo are covered by [BRAND.md](BRAND.md).
