# Liba Bilancia v1.7.8

## Journal, rewards, and theme polish

- Journal cosmetic purchases now deduct Balance Coins through an atomic wallet update.
- Equipped journal covers now appear on the locked journal screen, with a distinct finish in light mode.
- Reward cards are readable in light mode, and paid Flux themes now have their own accent and surface treatment alongside the Core styles.
- Theme changes no longer call the Windows startup manager unless the startup preference changes, reducing unnecessary work during theme switching.
- Refined the journal mood picker, webcam capture layout, app category guidance, and guided workshop.
- Feedback Hub supports up to two pasted or uploaded screenshots and includes them with the feedback email through the `submit-feedback` Edge Function.

## Update

This release is published through the existing GitHub Actions workflow. It builds signed Windows NSIS and MSI installers and publishes the Tauri updater manifest.
