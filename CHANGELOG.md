# Changelog

## 2.4.0

- Orca now lists a single "专辑皮肤" theme (a dark/light pair) instead of two entries per album. If you had selected one specific album in Orca, click "Use" on the plugin card once.
- Add an Orca sidebar panel: search any album and click a cover to switch, without leaving Orca. It runs code, so Orca asks you to approve it on first install.
- Orca shows the whole cover at the same size as T3 Code, fading out to the left, with contrast and color tuned per cover so faces and titles stay recognizable.
- The web panel (`cli.js ui`) is now for T3 Code only and shares the simplified search-and-click page.
- Up to 32 albums. Removing an album no longer changes a tool that is using it; it stays until you switch.
- First install into Orca prepares only the album in use (about 2 s instead of 30 s).
- Network requests and external commands now time out, with readable messages when offline.
- Fix built-in albums becoming unselectable when an added album has the same name as their id (e.g. "Fantasy").
- Fix `export` clearing a non-empty directory, and uninstall removing T3 Code themes the user had named `album-*`.

## 2.3.0

- Add a command line tool (`cli.js`) that installs the same album palettes and fading covers into T3 Code and Orca.
- Install the extension into Cursor, Antigravity IDE, Windsurf or VS Code with `cli.js install <tool>`.
- Add a local web panel (`cli.js ui`) to search, add, remove and switch albums; changes sync to installed tools. Up to 31 albums, stored in `~/.album-skins/`.
- Orca gets its own full-cover artwork placed behind the chat pane, plus a fixed "current album" theme so `use orca <album>` and the panel can switch albums in open windows.

## 2.2.0

- Add shared and per-theme background opacity settings with validation and clamping (0.05–0.6).
- Increase default cover opacity to 0.30 for dark themes and 0.22 for light themes.
- Re-sync background configuration when opacity changes; background may still request Apply and Reload.
- Add current-theme opacity presets to the album quick pick.
- Document opacity inheritance and update the VSIX installation command.
