LIBA BILANCIA v1.8.2 CANDIDATE
Focus rewards + 480-minute completion + inbox dismissal + Season finale + Settings cleanup

WHAT THIS PATCH CHANGES
1. Focus reward weighting
   Casual Focus = 1x points
   Smart Focus = 1.5x points
   Deep Focus = 2x points
   The weighting applies to both leaderboard points and Balance Coins.

2. 480-minute Focus sessions
   Focus now consistently accepts and saves sessions up to 480 minutes.
   The 0:00 completion path is guarded so the completion handler fires once.

3. Inbox dismissal
   Clicking X now uses the authenticated dismissal RPC and verifies the server-side dismissal.
   Dismissed remote messages stay dismissed after reopening the app.

4. Season 01 finale
   Reaching 6,000 Season Points now unlocks 5,000 Balance Coins and the Season Champion finale state.
   This replaces the not-yet-ready cash prize with a large in-app reward users can immediately spend in Rewards.

5. Settings cleanup
   Removed the unused "Categories / Teach Liba Bilancia your apps" panel and its onboarding step.

IMPORTANT
The production Supabase functions for the Focus sync, Season finale reward, and inbox RPC permissions have already been updated in the live project.
The migration is included here so the repository stays in sync and the change is reproducible.

APPLY
Copy these files/folders over the project root, preserving the paths:
- src/App.tsx
- src/lib/supabase.ts
- src-tauri/src/lib.rs
- supabase/migrations/20261219_v182_rewards_and_inbox.sql

THEN BUILD
npm.cmd run build
npm.cmd run tauri dev

TEST
- Complete short sessions in Casual, Smart, Deep Focus and verify both reward types increase in the intended order.
- Test a short timer ending at 0:00.
- Test a 480-minute session path if practical; the save path now supports the full 480-minute UI range.
- Dismiss an inbox message, close the app, reopen it, and confirm it stays dismissed.
- Open Season at/above 6,000 points and verify the finale claim shows 5,000 Balance Coins.
- Confirm Settings no longer contains the Categories panel.

DO NOT TAG OR PUBLISH v1.8.2 UNTIL THE LOCAL BUILD AND THESE CHECKS PASS.
