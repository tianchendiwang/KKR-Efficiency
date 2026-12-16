# Changelog

## 1.1.7

- Fixed `KSampler (Efficient)` / `KKR efficiency` cache missing prompt-weight changes:
  conditioning hashes now include full per-entry metadata (`t5xxl_weights`, `t5xxl_ids`,
  `attention_mask`, `pooled_output`, etc.), not only the main hidden-state tensor.
- Changing an Anima prompt weight (e.g. `white latex kneehighs:1.2`) now invalidates the
  cached latent and forces a new generation. Applied to both `efficiency-nodes-comfyui`
  and the KKR `efficiency_port` copy.
- `tensor_to_hash` also handles bf16 / non-contiguous / nested tensors robustly.

## 1.1.6

- Fixed main-button circle/label misalignment: the SVG shape host is now absolutely positioned so the 6px viewBox padding is actually applied and the circle is centered on the label container.

## 1.1.5

- Fixed KKR eff. button main-button label centering in the normal (non-wheel) state:
  icon/name/id now use full-width centered layout, and the custom name's top margin was removed.

## 1.1.4

- KKR eff. button wheel: main button no longer shrinks; it shifts slightly away from the hovered wheel item.
- Wheel item sizes now grade by distance from the hovered item: hovered item 1.22×, adjacent items stay 1×, further items shrink smoothly to 0.78× at the farthest item (reversed automatically when hovering Cancel).

## 1.1.3

- Fixed KKR eff. button wheel hover bug: moving the pointer from a wheel item back to the main button now clears the active state and restores the main shape and label size.
- Hovering a wheel item now immediately shrinks the other wheel items (removed stagger delay during hover switching; stronger shrink scale).

## 1.1.2

- Added a circular red-X Stop button to the KKR eff. button wheel.
  It interrupts the running prompt and clears the whole pending queue in one click.
- Hovering the Stop button enlarges it and shows a bold "Cancel all tasks" tooltip.
- Restored Circle as the default shape; shape options are now Circle and Rectangle only.

## 1.1.1

- **ColorSuperCaller / ColorMigrationScheduler UI**: shared inline color panel with a small swatch, SV area, hue bar, S/V sliders and HEX input directly in the node.
- Clicking the swatch opens the floating palette; Eyedropper is now a separate rainbow-gradient long button, with the palette button and small actions placed below it.
- Floating palette keeps SV / hue / HEX / preset swatches and stays in sync with the inline controls.
- `ColorMigrationScheduler` now has the same color picker; `color` is an optional widget and can still be connected to an upstream hex output. Old workflow links and `widgets_values` remain compatible.
- `ColorMigrationScheduler` returns `target_color` / `source_color` / `deltas` UI data so the panel can show the actual picked colors; outputs and type ids are unchanged.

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
