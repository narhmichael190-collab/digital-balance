LIBA BILANCIA V1.8.0 RELEASE SETUP REPAIR

Run from the project root:

  node .\FIX-LIBA-BILANCIA-V1.8.0-RELEASE-SETUP.cjs

This repair:
- aligns @tauri-apps/cli with the tauri crate version in Cargo.lock
- updates tauri-utils in Cargo.lock
- bumps package.json and src-tauri/tauri.conf.json to 1.8.0
- uses cmd.exe so npm.cmd works reliably on Windows
- does NOT generate or replace the updater signing key

After it finishes, load the EXISTING TAURI_SIGNING_PRIVATE_KEY in the same PowerShell session, then run:

  npm.cmd run tauri build

Tauri requires the existing private key when updater artifacts are enabled. Never paste the private key into chat or commit it to the repository.
