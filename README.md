# Liba Bilancia v1.8.0 — Focus Alarm + Season Repair

This patch is for the **current local v1.8.0 worktree**. It is intended to be tested locally before any release/tag push.

## What it fixes

- Native Windows Focus alarm playback using bundled WAV files, independent of WebView audio.
- Focus Alarms as a dedicated Reward Lab tab beside Themes, Frames, and Focus effects.
- 20 original Focus alarm sounds with preview, Balance Coin unlock, Equip, and per-account-on-device persistence.
- Focus completion triggers the equipped alarm even when the app is minimized.
- Focus leaderboard points and Balance-Coin exchange points now advance the Season score atomically on the server.
- The live affected account was restored to 2,000 leaderboard points and 2,000 Season Points.

## Apply locally

Put this ZIP's `FIX-LIBA-BILANCIA-V1.8.0-ALARMS-SEASON.cjs` and the `focus-alarms` folder in the project root, preserving the folder name.

```powershell
cd "C:\Users\Angel Narh\Desktop\liba-bilancia-v1.4.3-package"
node .\FIX-LIBA-BILANCIA-V1.8.0-ALARMS-SEASON.cjs
npm.cmd run build
npm.cmd run tauri dev
```

## Test before releasing

1. Open Rewards → **Focus alarms**.
2. Preview the free Default alarm and one paid alarm.
3. Buy/equip a paid alarm.
4. Start a short Focus session.
5. Minimize Liba.
6. Confirm the Windows notification **and the actual sound** fire at completion.
7. Restart Liba and confirm the equipped alarm remains selected.
8. Exchange Balance Coins for leaderboard points and confirm the Season score rises by the same leaderboard-point amount.
9. Complete a Focus session and confirm both leaderboard points and Season Points increase.
10. Refresh/restart and confirm the values remain correct.

## Release note

Do **not** push the v1.8.0 tag until the above local tests pass. The repository still contains many old patch scripts/backups, so stage only the intended v1.8.0 source/resource/migration files.

The SQL migration file is already applied live as `20261206152022_atomic_focus_and_exchange_season_points_v1`; keep the file for source-control parity and do not blindly re-run it against the live project.
