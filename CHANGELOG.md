# Changelog

## 1.0.0

- Renamed the node pack from SELF_Nodes to **KKR efficiency**.
- All nodes are grouped under the `KKR efficiency` root category in the node sidebar.
- Efficiency port node ids and display names use the `KKR efficiency ...` prefix.
- Added `KKRSetNode` / `KKRGetNode`, `KKRSaveImagePlus`, `KKRWildcard` / `KKRWildcardPicker`.
- String Join preserves leading/trailing spaces; String Join and POS Prompt v1/v2
  accept a space-only separator.
- String Replace falls back to whitespace-trimmed and word-boundary matching when
  an exact `find` string does not match.
- Efficiency port keeps the latent-hash fix for flipped / bfloat16 / nested latents.
- Updated internal routes to `/kkr/...` and the wildcard env var to `KKR_WILDCARD_PATHS`.
