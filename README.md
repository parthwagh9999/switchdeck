# SwitchDeck — Visual Tab Workspace Switcher

> Swap entire browser workspaces—Work, Study, Research, Personal—in one click like virtual desktops inside Chrome.

**Manifest V3 (`v1.0.0`)** · Local-First · Zero Login · Zero Tracking

![SwitchDeck Preview](docs/preview.png)

## What It Can Do (Screenshots)

| 1. Side Panel Launcher | 2. Saved Tab Decks |
| :---: | :---: |
| ![1. Side Panel Launcher](docs/01-overview.png)<br>_One-click workspace capture from active Chrome windows._ | ![2. Saved Tab Decks](docs/02-action.png)<br>_Multiple tab collections stored locally with tab counts._ |

| 3. Inspect & Resume Notes | 4. Dark Theme & Export |
| :---: | :---: |
| ![3. Inspect & Resume Notes](docs/03-controls.png)<br>_Expanded tab URL list with persistent resume-where-I-left-off notes._ | ![4. Dark Theme & Export](docs/04-result.png)<br>_Dark appearance with Markdown/JSON export and reset actions._ |

## Overview
Save and swap entire browser workspaces with Tab Groups and context notes in one click. Built using `Chrome Side Panel, Background Service Worker` with `chrome.storage.local` persistence and zero external dependencies.

## Features
- Chrome Side Panel Bento workspace switcher with auto-backup before switching
- Preserves native Chrome Tab Groups (by distinct group identity) and pinned tabs
- Per-workspace 'Where I Left Off' auto-saved context scratch-note
- 1-click `+ Tab` to append the active tab to any workspace
- Right-click Context Menu to teleport web tabs into another workspace
- Instant cross-workspace search with Clear button + Merge/Replace JSON import & Markdown export

## Reset & Data Controls
Dedicated recovery and reset actions are built into the UI so you can clear state cleanly at any point:

- `Clear All`

## Permissions & Privacy
**Permissions declared in `manifest.json`:** `tabs, tabGroups, storage, sidePanel, contextMenus`

- **`tabs`**: Reads/manages open browser tabs, URLs, or titles only when performing user-initiated tab actions.
- **`tabGroups`**: Reads and preserves Chrome Tab Group names and colors.
- **`storage`**: Persists user preferences, rules, and local data inside `chrome.storage` without external servers.
- **`sidePanel`**: Hosts the extension workspace inside Chrome's native Side Panel.
- **`contextMenus`**: Adds right-click browser context menu actions for quick workflows.

All data stays inside your browser profile. See [PRIVACY.md](PRIVACY.md).

## Install Locally (Developer Mode)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/parthwagh9999/switchdeck.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `switchdeck` folder.

## Project Structure
```text
switchdeck/
.gitignore
LICENSE.md
PRIVACY.md
README.md
background.js
manifest.json
docs/
  preview.png
  01-overview.png
  02-action.png
  03-controls.png
  04-result.png
icons/
  icon128.png
  icon16.png
  icon48.png
sidepanel/
  sidepanel.css
  sidepanel.html
  sidepanel.js
```

## License
Source-Available for **Personal, Non-Commercial Use Only**. See [LICENSE.md](LICENSE.md).
