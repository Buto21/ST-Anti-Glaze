# Verification

## Automated
Run `node --test tests/*.test.js` from the extension folder. Tests include both generation/event orders, duplicate event coalescing, streaming text changes, render fallback, dry-run and quiet events, chat and swipe changes, cancellation and busy timeouts. Core tests cover no-op, paragraph replacement, untouched separators, malformed/truncated JSON, disabled categories, protected reasoning/HUD/code, rejected short replacements, sensitivity, settings bounds, request construction, active swipe update, stale-chat rejection and save rollback.

## Feedback tests
Toast messages use text content, expire automatically, and respect individual notification settings. Badges are tied to matching text and swipes and support undo. In the live app, verify the correction toast and inline badge after a valid edit, clean confirmation after a clean scan, badge removal on undo or swipe change, and the Notifications toggles.

## Live smoke test (requires Tavern and configured model)
1. Reload Tavern with competing post-processors disabled. Confirm extension panel renders and there are no new browser-console errors.
2. Turn auto-review OFF, choose Preview, click Test connection. Send a normal message; scan manually. Verify clean responses are untouched.
3. Send a deliberately arrogant claim without evidence. Look at report and inspect individual edits. Apply. Check the full chat reply, formatting and end; reload and confirm persistence.
4. Click Undo before switching chats on a second review. Confirm original visible reply and active swipe restore.
5. Try rejecting an early romantic proposition. Confirm warmth/established affection is not automatically removed and that rejection is not rewritten as hidden attraction.
6. Enable auto-review. Generate a reply, including a manual regeneration/new swipe. Check that one review runs, not a loop. View a previously existing swipe; it should not trigger a review merely from viewing.
7. Switch chats or edit the message while a request is running; confirm original remains unchanged.
8. Test a refused or disconnected model; confirm the response remains unchanged and an error is displayed. Test separate profile, if desired, then switch back to Current.
9. Try a group chat, then re-enable Stepped Thinking if it was disabled. Verify no interference. Do not run multiple automatic rewriters simultaneously.
10. Toggle Enable OFF and reload. Confirm no editor requests or preventive prompts run.
