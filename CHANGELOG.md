# Changelog

## 1.1.0

- **KKR eff. button 1.9.0**: hover wheel UI with Move / Bind / Edit bindings / Settings / Color buttons.
- Direct binding from the wheel (no right-click required); edit-bindings and color dialogs added.
- Shape setting reduced to square; left-side move paddle removed and replaced by the wheel Move button.
- Custom hotkey (default `Alt + -`) cycles through bound non-running nodes in binding order.
- Matte glass + subtle starlight styling; colors are clamped in saturation/lightness to avoid candy-bright highlights.
- Full `zh` / `en` / `ja` / `ko` locales for all 58 nodes (947 inputs, 127 outputs per language).
- `KKR eff. button` UI translations for zh/en/ja/ko; other locales fall back to English.

## 1.0.0

- Renamed the node pack to **KKR efficiency**.
- All nodes are grouped under the `KKR efficiency` root category in the node sidebar.
- Efficiency port node ids and display names use the `KKR efficiency ...` prefix.
- Added `KKRSetNode` / `KKRGetNode`, `KKRSaveImagePlus`, `KKRWildcard` / `KKRWildcardPicker`.
- String Join preserves leading/trailing spaces; String Join and POS Prompt v1/v2
  accept a space-only separator.
- String Replace falls back to whitespace-trimmed and word-boundary matching when
  an exact `find` string does not match.
- Efficiency port keeps the latent-hash fix for flipped / bfloat16 / nested latents.
- Updated internal routes to `/kkr/...` and the wildcard env var to `KKR_WILDCARD_PATHS`.
