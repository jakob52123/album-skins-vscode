# Changelog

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
