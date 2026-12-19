LIBA BILANCIA V1.8.2 FOCUS SESSION RESUME FIX
==============================================

This patch fixes Focus sessions being lost when Liba Bilancia is paused or closed.

Behavior:
- Active Focus sessions are checkpointed locally about once per second.
- Pausing Focus saves the exact remaining time immediately.
- Closing the app saves the current remaining time before exit/tray handling.
- The browser/webview unload path also saves a final checkpoint when available.
- On the next launch, an unfinished Focus session is restored as PAUSED.
- The Focus screen shows SESSION PAUSED and the main button becomes Resume.
- The selected Focus mode and protected apps are restored with the session.
- Completing a Focus session removes its saved draft.
- Resetting a Focus session removes its saved draft.

No server data is used for the timer checkpoint. The draft stays on the local device.
