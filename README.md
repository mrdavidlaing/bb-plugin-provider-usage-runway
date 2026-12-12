# Provider Usage Runway

Open the line chart in BB's sidebar footer or the plugin's settings. Switch between weekly and five-hour limits. Claude's model-specific limits have their own selector. Hover the plot to read the nearest observation.

The horizontal axis covers one quota window, from its start to its reset. The top is 100% remaining and the bottom is empty. A dot marks the latest reading. The solid line connects observed samples, the dotted diagonal shows even consumption, and the dashed line projects average consumption since the window opened. A steep forecast early in a window can change quickly. Projections start after five minutes and stop at exhaustion or reset. No past samples are inferred.

## Sources and privacy

- Claude and Codex use BB's provider-usage.v1 RPC for the BB server's hostname or the sole available resource. No pool aggregation.
- Antigravity reads Omarchy's local $XDG_STATE_HOME/omarchy/agents/usage/agy.json (default ~/.local/state/omarchy/agents/usage/agy.json). Keep Omarchy Agents collecting usage. Refresh rereads this file and requests updated limits from BB.
- Every five minutes while the plugin runs, the backend samples provider data. The open panel rereads cached data each minute. Source timestamps determine chart points. Data older than 20 minutes is marked stale. BB plugin storage holds only the current windows, labels, percentages, timestamps and a hashed account identifier. A changed reset or known account starts a new series. Omarchy may omit account identity.
- No credentials, transcripts or external analytics are required by the plugin.

## Development

Use Node 22.18+ and BB with SDK 0.6.271. Run `npm ci`, `npm test`, `npm run check`, `bb plugin build` and `bb plugin install .`. After edits rebuild and run `bb plugin reload provider-usage-runway`. Adjust visibility in Settings → Appearance → Sidebar footer. The plugin itself leaves preferences unchanged.

## Banked resets

For a matching local Codex account, Runway displays available resets and the earliest known expiry from Omarchy's codex.json alongside agy.json. The balance is omitted if unavailable, stale (over 20 minutes), or past the reported expiry. It may lag redemption until Omarchy refreshes. **Use reset** opens [Codex Usage settings](https://chatgpt.com/codex/settings/usage) for review and confirmation. Runway never spends a reset. Check the account selected in your browser. Claude and Antigravity do not currently provide reset balances through these sources.
