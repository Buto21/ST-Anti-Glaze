# ST Anti-Glaze 1.0.6

A standalone SillyTavern UI extension for independent NPCs, earned relationships and grounded narration. No server plugin, no npm installation, no external libraries.

## Install directly from SillyTavern (including on your phone)

1. Open **Extensions → Install Extension** in SillyTavern.
2. Paste `https://github.com/Buto21/ST-Anti-Glaze` and install.
3. Reload the page, expand **ST Anti-Glaze** in Extensions, and disable competing automatic rewriters for the initial test.

## Manual install on Mac (or the computer hosting Tavern)

1. Download the ZIP, unzip it and locate the **ST-Anti-Glaze** folder. It must directly contain `manifest.json`, `index.js`, `core.js` and `style.css`.
2. Quit or stop SillyTavern. Open the SillyTavern installation folder in Finder.
3. Copy the entire ST-Anti-Glaze folder into `SillyTavern/data/default-user/extensions/`. If you have a named Tavern account, use `data/<your-user-handle>/extensions/` instead. Create the extensions folder if required. Alternatively, for an all-users install, use `SillyTavern/public/scripts/extensions/third-party/`.
4. Start Tavern and reload the page (including on iPhone). Open Extensions and expand **ST Anti-Glaze**. Check Manage Extensions if the panel is missing.
5. Disable Jeved and Recast during the first test. You can keep Stepped Thinking and your lorebook; compatibility is not yet live-tested. Avoid simultaneous post-processing extensions.

For a terminal install, from your actual Tavern folder, copy the extracted extension (replace the path if needed):
```sh
mkdir -p data/default-user/extensions
cp -R ~/Downloads/ST-Anti-Glaze data/default-user/extensions/
```

For the manual ZIP route, install on the machine hosting Tavern. For mobile installation, use the repository URL above in Tavern's Install Extension menu.

## Plug and play

Defaults are enabled, automatic review, Fast (cue-triggered) review speed, automatic targeted correction, balanced sensitivity, all four categories, 90% minimum overall length, 4,096 editor output tokens and the active Tavern connection. The short preventive prompt is enabled. You can use Preview and approve edits if you prefer to inspect them first.

- Start a clean chat. Try a normal greeting, then an arrogant claim, then an early romantic advance.
- The editor reviews each completed generated assistant reply and asks for JSON containing only changed paragraph IDs and either compact numbered-section replacements or full replacement paragraphs. It never asks Tavern to regenerate the whole chat reply.
- A report lists specific edits, reasons, severity, and original/corrected paragraphs. Unchanged text and separators are kept verbatim.
- Use **Scan latest reply** to manually review the last assistant turn (before sending another user message). Use **Undo last edit** to restore the most recent correction if it is still on the same chat/swipe and has not been edited. Undo is session-local; it is cleared on a chat switch/reload. Preview mode supports Apply and Discard. Detection-only mode never changes messages.
- The extension does not edit model-generated reasoning stored separately in `extra.reasoning`. Inline reasoning blocks, code fences, HUD-like lines and structural tags are excluded. No hidden relationship meter is imposed.

## Notifications

Version 1.0.2 adds non-blocking correction and clean-review pop-ups, error alerts, and a small badge below corrected messages. Each can be disabled independently under Notifications. Badges are browser-session-local, associated with the exact message text and swipe; they are not added to chat or model context. Undo removes or restores the corresponding badge. The feedback features add no model requests.

## Model options

**Current Tavern model:** uses SillyTavern's native generateRaw API. This needs no separate key or subscription. Your provider/preset may still limit output. The editor requests the configured output token count.

**Separate Connection Manager profile:** create a profile in Tavern first, using your desired editing API/model (NanoGPT works when configured as a supported Tavern connection). Select the profile in Anti-Glaze and run Test connection. This uses Tavern's ConnectionManagerRequestService; it does not switch your active roleplay model or store your key. Profiles and compatibility depend on your Tavern build. If the profile is unavailable, the extension reports an error instead of silently using another provider. The test sends only a synthetic test prompt, not chat content.

At most one extra model request per review; Fast mode can skip it entirely. There is no retry loop. Depending on your provider this can consume tokens/credits and add latency. The preventive prompt adds a small number of tokens to the main generation. The selected provider receives the current reply, recent conversation text, and a bounded character description/personality/scenario. Full live lorebook injection is not included in the editor request; recent scene history and card details are used, and the main RP still uses its normal lorebook. No extra network endpoints, telemetry, credentials, or external storage are used.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Auto-review | On | Review new completed replies. Turn off for manual use. |
| Review speed | Fast | Local cue check before automatic API requests, compact context; Thorough reviews every reply using configured limits. Manual scans bypass the cue filter. |
| Correction mode | Automatic | Apply valid patches; Preview or Detect only available. |
| Sensitivity | Balanced | Gentle targets severity 3–4; balanced 2–4; strict 1–4. |
| Preventive prompt | On | Pre-generation autonomy guidance using Tavern's extension prompt API. |
| Categories | All on | Sycophancy, narrator bias, premature attraction, excessive spotlight. |
| History messages | 12 | Maximum prior non-system messages; Fast caps at 6. |
| History character cap | 24,000 | Upper bound for recent history text; Fast caps at 12,000. Character card and target reply are additional. |
| Output tokens | 4,096 | Requested editor output budget. Raise for unusually long edits. |
| Timeout | 90 s | Stops applying late output. Native raw calls may continue until the API settles. |
| Minimum length | 0.90 | Never accept a result shorter than 90% of original words. |
| Maximum length | 1.25 | Reject excessive expansion; no padding just to hit a count. |
| Extra preferences | Empty | Optional character-specific editing guidance. |

## Contextual detection (v1.0.4)

The editor now reviews the entire scene before deciding on paragraph patches. Lightweight contextual cues highlight possible romantic overreaction, repeated audience shock, jealousy, unearned admiration and other favoritism. They are not automatic violations and do not delete text. The editor is instructed to consider adjacent paragraphs, proportionality, established relationships and character traits, including rejection undermined by prolonged romantic-coded narration. Ordinary embarrassment and earned affection remain valid. Balanced mode can catch a clear cumulative pattern even if individual paragraphs are ambiguous. The same length/format safeguards and one-review-request workflow remain in place. Detection is model-dependent rather than guaranteed.

## Formatting fix (v1.0.5)

The validator now allows balanced italic narration and quoted dialogue to move within a paragraph rather than requiring identical start/end markers. It can restore omitted full-paragraph emphasis for unquoted prose. Clearly paired double-quoted dialogue can also recover omitted narration italics. Broken emphasis, ambiguous flattened formatting, new protected formatting and unsafe word counts are still rejected. It checks common roleplay emphasis conventions, not the full CommonMark grammar.

## Faster reviews (v1.0.6)

Fast is the default for new and existing settings without an explicit speed preference. A lightweight local cue filter checks the new reply and high-risk player prompts before automatic review. If it sees neither, it skips the model request entirely and displays a distinct status, not a claim that the reply is clean. This heuristic can miss indirect or unusual bias; **Scan latest reply** bypasses it. Select Thorough to review every reply with the full configured history limits. Fast mode uses at most 6 recent messages, 12,000 history characters (6,000 per message), and smaller card fields, or lower configured limits. Protected target paragraphs are represented by placeholders in Fast mode and retained unchanged. Context reduction can lose older relationship evidence; use Thorough for continuity-sensitive scenes.

Both modes support complete paragraph replacements and shorter numbered-section replacements. Ranges must reference valid, non-overlapping source segments; they pass the same full-paragraph formatting and length checks. The editor is explicitly asked to change disproportionate behavior rather than just tone down wording. This is still model-dependent and cannot guarantee semantic correctness. Reports show elapsed editor request time, which depends on the selected model/provider. No automatic provider/model switch or additional model call is made.

## Safeguards and limits

Version 1.0.3 validates each proposed replacement separately. Unsafe lengths, truncated paragraphs, or formatting mismatches are skipped with a reason, while valid patches may be applied. The full reply must still meet the configured minimum and maximum word counts. An incomplete JSON response or broken patch contract (unknown/duplicate/protected IDs) still rejects the entire review. Partial corrections may leave some favoritism untouched; the report shows skipped paragraphs. No additional API calls are made.

- Invalid JSON, unknown/duplicate paragraph IDs, protected blocks, malformed patch contracts and unexpected category values reject the result atomically. Suspicious endings, formatting and local length violations skip individual patches, and overall word-count bounds remain strict. It is better to leave one questionable response than cut off the scene.
- Paragraph-end punctuation and common balanced Markdown emphasis are checked, but perfect prose, formatting and event preservation cannot be verified algorithmically. A model can misjudge what is earned; Preview is available for sensitive scenes.
- Changes are applied to the active swipe and saved using Tavern's edit/save functions. A stale response is rejected if the chat, message instance, text or swipe changed. A save error triggers best-effort rollback. One original is retained in memory for undo.
- Auto-review listens to both generated message and completion events independently, coalesces duplicates, and waits for streaming text to settle and does not scan old swipes simply because they are viewed. Group chats may produce multiple messages per generation; v1 prioritizes the last eligible generated reply. Use manual scan for the latest reply when auto skips a busy generation. Stop/continue/swipe behavior varies with Tavern versions; verify before relying on unattended edits.
- Clicking Cancel invalidates the pending result. A separate profile can be aborted where supported. Native generateRaw has no exposed per-request abort in the researched signature; the extension waits for it to settle before starting another request. If a provider hangs indefinitely, reload Tavern.
- If the model returns invalid JSON or truncates it, raise output tokens or choose a better editor profile. No partial patch is applied.
- Turning off the extension's own Enable checkbox removes its prompt and disables reviews. Reload after disabling via extension manager if your version does not execute lifecycle hooks.
- This is not a magic personality engine. A sufficiently biased model can misclassify or rewrite poorly. There is no hard-coded romance outcome and no artificial hostility requirement.

## Research and tests

The extension uses the public `SillyTavern.getContext()` interface, `MESSAGE_RECEIVED`, `CHARACTER_MESSAGE_RENDERED`, `GENERATION_ENDED`, chat-change events, `generateRaw`, and the connection profile service. References:
- Official developer guide: https://docs.sillytavern.app/for-contributors/writing-extensions/
- Official release source (generateRaw options): https://github.com/SillyTavern/SillyTavern/blob/release/public/script.js
- Context API reference: https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/st-context.js
- Connection profile service source: https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/extensions/shared.js
- Community type declarations used to corroborate connection manager call shape: https://github.com/Inktomi93/SillyTavern-CharacterTools/blob/main/globals.d.ts

Testing: `node --test tests/*.test.js` or `npm test` (Node 18+). No dependencies. Manual scanning and correction were confirmed in a user's live Tavern session. Version 1.0.1 fixes a likely automatic-review event ordering issue and includes simulated event ordering tests; automatic correction on a live Tavern installation still needs verification. See TESTING.md for a short smoke-test checklist.
