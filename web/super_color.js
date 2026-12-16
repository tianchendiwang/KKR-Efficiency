// KKR 色彩节点前端扩展：ColorSuperCaller + ColorMigrationScheduler
// 共用：小色块 + 右侧内联 HSV 调节 + 彩虹取色长条 + 浮动调色板
const { app } = window.comfyAPI.app;

const SUPER_NODE = "ColorSuperCaller";
const MIGRATION_NODE = "ColorMigrationScheduler";

function findWidget(node, name) {
  return (node.widgets || []).find((w) => w.name === name);
}

function hideWidget(widget) {
  if (!widget) return;
  widget.hidden = true;
  widget.computeSize = () => [0, -4];
  widget.serialize = true;
}

function normalizeHex(value) {
  let h = String(value || "").trim();
  if (h.startsWith("#")) h = h.slice(1);
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return "#" + h.toUpperCase();
}

function rgbTextOf(hex) {
  const h = hex.replace("#", "");
  return `${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}`;
}

function ensureStyle() {
  if (document.getElementById("super-color-style")) return;
  const style = document.createElement("style");
  style.id = "super-color-style";
  style.textContent = `
    .sc-wrap{display:flex;flex-direction:column;gap:6px;min-height:245px;color:#d7d7d7;font:11px sans-serif;padding:2px;box-sizing:border-box}
    .sc-top{display:flex;gap:8px;align-items:stretch}
    .sc-left{width:84px;flex:0 0 84px;display:flex;flex-direction:column;gap:5px}
    .sc-swatch{height:46px;border-radius:6px;border:1px solid #555;cursor:pointer;background:#ffffff;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25)}
    .sc-swatch:hover{border-color:#9be}
    .sc-hex{width:100%;background:#141414;color:#eee;border:1px solid #444;border-radius:4px;padding:3px 5px;font:10px monospace;box-sizing:border-box}
    .sc-right{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
    .sc-sv{position:relative;height:76px;border-radius:4px;cursor:crosshair;background-color:#f00;background-image:linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,rgba(255,255,255,0));touch-action:none}
    .sc-sv-knob{position:absolute;width:11px;height:11px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #000,0 1px 4px rgba(0,0,0,.5);transform:translate(-50%,-50%);pointer-events:none}
    .sc-hue{position:relative;height:10px;border-radius:5px;cursor:pointer;background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00);touch-action:none}
    .sc-hue-knob{position:absolute;top:50%;width:10px;height:14px;border:2px solid #fff;border-radius:3px;box-shadow:0 0 0 1px #000,0 1px 4px rgba(0,0,0,.5);transform:translate(-50%,-50%);pointer-events:none}
    .sc-sliders{display:flex;gap:6px}
    .sc-slider{flex:1;display:flex;align-items:center;gap:4px;min-width:0}
    .sc-slider span{width:10px;color:#b8c7d9;font-size:9px;text-align:center}
    .sc-slider input[type=range]{flex:1;min-width:0;height:12px;accent-color:#9be;cursor:pointer}
    .sc-eyedrop{position:relative;width:100%;height:28px;border-radius:6px;border:1px solid #555;background:#252525;cursor:pointer;padding:0 8px;overflow:hidden;font:600 12px sans-serif;letter-spacing:.5px}
    .sc-eyedrop span{background-image:linear-gradient(90deg,#ff5f6d,#ffc371,#f6f06a,#5be36b,#4dd7ff,#6f7bff,#c86bff);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent}
    .sc-eyedrop:hover{border-color:#9be;background:#2c2c2c}
    .sc-smallrow{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
    .sc-btn{background:#303030;color:#eee;border:1px solid #555;border-radius:4px;padding:3px 9px;font-size:11px;cursor:pointer}
    .sc-btn:hover{border-color:#9be;color:#fff}
    .sc-info{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px}
    .sc-info-2{grid-template-columns:1fr 1fr}
    .sc-field{background:#1d1d1d;border:1px solid #333;border-radius:4px;padding:3px 6px;font-size:10px;color:#b8c7d9;min-width:0}
    .sc-field b{color:#e8e8e8;font-weight:600}
    .sc-anima{background:#1d1d1d;border:1px solid #333;border-radius:4px;padding:4px 6px;font-size:10px;color:#b8c7d9}
    .sc-anima b{color:#e8e8e8;font-weight:600}
    .sc-err{color:#f77}
    .sc-foot{color:#8a8a8a;font-size:10px}
  `;
  document.head.appendChild(style);
}

// ---------- 颜色换算 ----------
function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hexToRgb(hex) {
  const h = normalizeHex(hex);
  if (!h) return null;
  return {
    r: parseInt(h.slice(1, 3), 16),
    g: parseInt(h.slice(3, 5), 16),
    b: parseInt(h.slice(5, 7), 16),
  };
}

function rgbToHsv({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToRgb({ h, s, v }) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

function rgbToHex({ r, g, b }) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}

// ---------- 浮动调色板 ----------
const PALETTE_PRESETS = [
  "#FFFFFF", "#000000", "#FF0000", "#FF7F00", "#FFFF00", "#00FF00",
  "#00FFFF", "#0000FF", "#8B00FF", "#FF00FF", "#808080", "#8B4513",
];

let scPalette = null;

function ensurePaletteStyle() {
  if (document.getElementById("super-color-palette-style")) return;
  const style = document.createElement("style");
  style.id = "super-color-palette-style";
  style.textContent = `
    .sc-palette{position:fixed;z-index:100000;width:236px;background:#232323;border:1px solid #4a4a4a;border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,.55);color:#ddd;font:11px sans-serif;user-select:none;overflow:hidden}
    .sc-palette-head{display:flex;align-items:center;gap:7px;padding:6px 8px;background:#2e2e2e;border-bottom:1px solid #444;cursor:move;touch-action:none}
    .sc-palette-dot{width:14px;height:14px;border-radius:3px;border:1px solid #666;background:#fff;flex:0 0 auto}
    .sc-palette-title{flex:1;font-weight:600;letter-spacing:.3px;color:#e6e6e6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .sc-palette-close{background:none;border:none;color:#9a9a9a;font-size:13px;line-height:1;cursor:pointer;padding:2px 5px;border-radius:3px;flex:0 0 auto}
    .sc-palette-close:hover{color:#fff;background:#444}
    .sc-palette-body{padding:8px;display:flex;flex-direction:column;gap:8px}
    .sc-palette .sc-sv{position:relative;height:132px;border-radius:4px;cursor:crosshair;background-color:#f00;background-image:linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,rgba(255,255,255,0));touch-action:none}
    .sc-palette .sc-sv-knob{position:absolute;width:12px;height:12px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #000,0 1px 4px rgba(0,0,0,.5);transform:translate(-50%,-50%);pointer-events:none}
    .sc-palette .sc-hue{position:relative;height:12px;border-radius:6px;cursor:pointer;background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00);touch-action:none}
    .sc-palette .sc-hue-knob{position:absolute;top:50%;width:14px;height:16px;border:2px solid #fff;border-radius:4px;box-shadow:0 0 0 1px #000,0 1px 4px rgba(0,0,0,.5);transform:translate(-50%,-50%);pointer-events:none}
    .sc-palette-row{display:flex;gap:6px;align-items:center}
    .sc-palette-hex{flex:1;min-width:0;background:#141414;color:#eee;border:1px solid #444;border-radius:4px;padding:4px 6px;font:11px monospace;box-sizing:border-box}
    .sc-presets{display:grid;grid-template-columns:repeat(12,1fr);gap:3px}
    .sc-preset{height:14px;border:1px solid rgba(255,255,255,.18);border-radius:2px;cursor:pointer;padding:0}
    .sc-preset:hover{border-color:#9be}
  `;
  document.head.appendChild(style);
}

function hidePalette() {
  if (!scPalette) return;
  scPalette.root.style.display = "none";
  scPalette.onPick = null;
  scPalette.anchor = null;
}

function buildPalette() {
  ensurePaletteStyle();

  const root = document.createElement("div");
  root.className = "sc-palette";
  root.style.display = "none";
  root.innerHTML = `
    <div class="sc-palette-head">
      <span class="sc-palette-dot"></span>
      <span class="sc-palette-title">调色板 · 拖动标题栏移动</span>
      <button type="button" class="sc-palette-close" title="关闭 (Esc)">✕</button>
    </div>
    <div class="sc-palette-body">
      <div class="sc-sv"><div class="sc-sv-knob"></div></div>
      <div class="sc-hue"><div class="sc-hue-knob"></div></div>
      <div class="sc-palette-row"><input class="sc-palette-hex" spellcheck="false" /></div>
      <div class="sc-presets"></div>
    </div>`;
  document.body.appendChild(root);

  const head = root.querySelector(".sc-palette-head");
  const dot = root.querySelector(".sc-palette-dot");
  const closeBtn = root.querySelector(".sc-palette-close");
  const sv = root.querySelector(".sc-sv");
  const svKnob = root.querySelector(".sc-sv-knob");
  const hue = root.querySelector(".sc-hue");
  const hueKnob = root.querySelector(".sc-hue-knob");
  const hexInput = root.querySelector(".sc-palette-hex");
  const presets = root.querySelector(".sc-presets");

  const api = {
    root, anchor: null, onPick: null,
    h: 0, s: 1, v: 1, hex: "#FFFFFF",
    raf: 0, drag: null,
  };

  function render(emit = true) {
    const hex = rgbToHex(hsvToRgb({ h: api.h, s: api.s, v: api.v }));
    api.hex = hex;
    sv.style.backgroundColor = `hsl(${api.h}, 100%, 50%)`;
    svKnob.style.left = `${api.s * 100}%`;
    svKnob.style.top = `${(1 - api.v) * 100}%`;
    hueKnob.style.left = `${(api.h / 360) * 100}%`;
    dot.style.background = hex;
    if (document.activeElement !== hexInput) hexInput.value = hex;
    if (emit && api.onPick) {
      if (api.raf) cancelAnimationFrame(api.raf);
      api.raf = requestAnimationFrame(() => {
        api.raf = 0;
        api.onPick?.(api.hex);
      });
    }
  }

  function setHex(value, emit = true) {
    const rgb = hexToRgb(value);
    if (!rgb) return false;
    const hsv = rgbToHsv(rgb);
    if (hsv.s > 0.0001) api.h = hsv.h;
    api.s = hsv.s;
    api.v = hsv.v;
    render(emit);
    return true;
  }

  function pointToSv(e) {
    const r = sv.getBoundingClientRect();
    api.s = clampNumber((e.clientX - r.left) / r.width, 0, 1);
    api.v = clampNumber(1 - (e.clientY - r.top) / r.height, 0, 1);
    render();
  }

  function pointToHue(e) {
    const r = hue.getBoundingClientRect();
    api.h = clampNumber((e.clientX - r.left) / r.width, 0, 0.99999) * 360;
    render();
  }

  function endAreaDrag(e) {
    if (api.drag && api.drag.id === e.pointerId) {
      api.drag = null;
      sv.releasePointerCapture?.(e.pointerId);
      hue.releasePointerCapture?.(e.pointerId);
    }
  }

  sv.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    api.drag = { area: "sv", id: e.pointerId };
    sv.setPointerCapture?.(e.pointerId);
    pointToSv(e);
  });
  sv.addEventListener("pointermove", (e) => {
    if (api.drag?.area === "sv" && api.drag.id === e.pointerId) {
      e.preventDefault();
      pointToSv(e);
    }
  });
  sv.addEventListener("pointerup", endAreaDrag);
  sv.addEventListener("pointercancel", endAreaDrag);

  hue.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    api.drag = { area: "hue", id: e.pointerId };
    hue.setPointerCapture?.(e.pointerId);
    pointToHue(e);
  });
  hue.addEventListener("pointermove", (e) => {
    if (api.drag?.area === "hue" && api.drag.id === e.pointerId) {
      e.preventDefault();
      pointToHue(e);
    }
  });
  hue.addEventListener("pointerup", endAreaDrag);
  hue.addEventListener("pointercancel", endAreaDrag);

  hexInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      if (setHex(hexInput.value.trim(), true)) hexInput.blur();
      else hexInput.select();
    } else if (e.key === "Escape") {
      hexInput.blur();
    }
  });
  hexInput.addEventListener("blur", () => {
    if (!setHex(hexInput.value.trim(), true)) hexInput.value = api.hex;
  });

  PALETTE_PRESETS.forEach((color) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sc-preset";
    button.style.background = color;
    button.title = color;
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      setHex(color, true);
    });
    presets.appendChild(button);
  });

  head.addEventListener("pointerdown", (e) => {
    if (e.target === closeBtn) return;
    e.preventDefault();
    e.stopPropagation();
    const r = root.getBoundingClientRect();
    api.drag = {
      area: "head", id: e.pointerId,
      dx: e.clientX - r.left, dy: e.clientY - r.top,
    };
    head.setPointerCapture?.(e.pointerId);
  });
  head.addEventListener("pointermove", (e) => {
    if (api.drag?.area !== "head" || api.drag.id !== e.pointerId) return;
    e.preventDefault();
    root.style.left = `${clampNumber(e.clientX - api.drag.dx, 4, Math.max(4, window.innerWidth - root.offsetWidth - 4))}px`;
    root.style.top = `${clampNumber(e.clientY - api.drag.dy, 4, Math.max(4, window.innerHeight - root.offsetHeight - 4))}px`;
  });
  const endHeadDrag = (e) => {
    if (api.drag?.area === "head" && api.drag.id === e.pointerId) {
      api.drag = null;
      head.releasePointerCapture?.(e.pointerId);
    }
  };
  head.addEventListener("pointerup", endHeadDrag);
  head.addEventListener("pointercancel", endHeadDrag);

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    hidePalette();
  });

  // 面板内的操作不要漏给画布（避免节点拖动/画布缩放/右键菜单）
  root.addEventListener("pointerdown", (e) => e.stopPropagation());
  root.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  root.addEventListener("contextmenu", (e) => e.stopPropagation());

  api.show = function (anchor, value, onPick) {
    api.anchor = anchor || null;
    api.onPick = onPick || null;
    setHex(value || api.hex, false);
    root.style.display = "block";

    const w = root.offsetWidth;
    const h = root.offsetHeight;
    const r = anchor && anchor.getBoundingClientRect
      ? anchor.getBoundingClientRect()
      : { left: (window.innerWidth - w) / 2, top: 80, bottom: 100, width: 0 };

    let left = r.left + (r.width - w) / 2;
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = r.top - h - 8;

    root.style.left = `${clampNumber(left, 8, Math.max(8, window.innerWidth - w - 8))}px`;
    root.style.top = `${clampNumber(top, 8, Math.max(8, window.innerHeight - h - 8))}px`;
    hexInput.blur();
  };

  api.sync = function (value) {
    setHex(value, false);
  };

  return api;
}

function openPalette(anchor, value, onPick) {
  ensurePaletteStyle();
  if (!scPalette) {
    scPalette = buildPalette();
    document.addEventListener("pointerdown", (e) => {
      if (!scPalette || scPalette.root.style.display === "none") return;
      if (scPalette.anchor && (e.target === scPalette.anchor || scPalette.anchor.contains?.(e.target))) return;
      if (!scPalette.root.contains(e.target)) hidePalette();
    }, true);
    document.addEventListener("keydown", (e) => {
      if (!scPalette || scPalette.root.style.display === "none") return;
      if (e.key === "Escape") {
        e.stopPropagation();
        hidePalette();
      }
    }, true);
  }
  scPalette.show(anchor, value, onPick);
}

// ---------- 节点内联取色面板 ----------
function createColorPanel(node, colorWidget, options = {}) {
  ensureStyle();
  const {
    showMeta = true,
    footText = "点击色块打开调色板；屏幕取色需要 Chrome/Edge（EyeDropper）",
  } = options;
  const markDirty = () => app.graph?.setDirtyCanvas?.(true, true);

  const wrap = document.createElement("div");
  wrap.className = "sc-wrap";

  // 顶部：左小色块 + 右侧内联 HSV 调节
  const top = document.createElement("div");
  top.className = "sc-top";

  const left = document.createElement("div");
  left.className = "sc-left";
  const swatch = document.createElement("div");
  swatch.className = "sc-swatch";
  swatch.title = "点击打开调色板";
  const hexInput = document.createElement("input");
  hexInput.className = "sc-hex";
  hexInput.value = "#FFFFFF";
  hexInput.title = "直接输入 HEX 后回车";
  hexInput.spellcheck = false;
  left.append(swatch, hexInput);

  const right = document.createElement("div");
  right.className = "sc-right";
  const sv = document.createElement("div");
  sv.className = "sc-sv";
  const svKnob = document.createElement("div");
  svKnob.className = "sc-sv-knob";
  sv.append(svKnob);
  const hue = document.createElement("div");
  hue.className = "sc-hue";
  const hueKnob = document.createElement("div");
  hueKnob.className = "sc-hue-knob";
  hue.append(hueKnob);
  const sliders = document.createElement("div");
  sliders.className = "sc-sliders";

  const makeSlider = (label, title) => {
    const wrapEl = document.createElement("label");
    wrapEl.className = "sc-slider";
    const tag = document.createElement("span");
    tag.textContent = label;
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "1";
    input.title = title;
    wrapEl.append(tag, input);
    return { wrapEl, input };
  };
  const sSlider = makeSlider("S", "饱和度");
  const vSlider = makeSlider("V", "明度");
  const sRange = sSlider.input;
  const vRange = vSlider.input;
  sliders.append(sSlider.wrapEl, vSlider.wrapEl);
  right.append(sv, hue, sliders);
  top.append(left, right);

  // 屏幕取色：横向长条大按钮，文字彩虹渐变
  const pickBtn = document.createElement("button");
  pickBtn.type = "button";
  pickBtn.className = "sc-eyedrop";
  const pickText = document.createElement("span");
  pickText.textContent = "屏幕取色 · EyeDropper";
  pickBtn.append(pickText);

  // 小按钮行：放在取色长条下方
  const smallRow = document.createElement("div");
  smallRow.className = "sc-smallrow";
  const paletteBtn = document.createElement("button");
  paletteBtn.type = "button";
  paletteBtn.className = "sc-btn";
  paletteBtn.textContent = "🎨 调色板";
  paletteBtn.title = "打开浮动调色板（SV / 色相 / HEX / 预设色）";
  smallRow.append(paletteBtn);

  // 信息区
  const info = document.createElement("div");
  info.className = showMeta ? "sc-info" : "sc-info sc-info-2";
  const fHex = document.createElement("div");
  fHex.className = "sc-field";
  fHex.innerHTML = "<b>HEX</b> <span>#FFFFFF</span>";
  const fRgb = document.createElement("div");
  fRgb.className = "sc-field";
  fRgb.innerHTML = "<b>RGB</b> <span>255, 255, 255</span>";
  const fName = document.createElement("div");
  fName.className = "sc-field";
  fName.innerHTML = "<b>NAME</b> <span>—</span>";
  info.append(fHex, fRgb);
  if (showMeta) info.append(fName);

  const animaLine = document.createElement("div");
  animaLine.className = "sc-anima";
  animaLine.innerHTML = "<b>ANIMA</b> <span>—</span>";
  if (!showMeta) animaLine.style.display = "none";

  const extra = document.createElement("div");
  extra.className = "sc-foot";
  extra.style.display = showMeta ? "none" : "";

  const err = document.createElement("div");
  err.className = "sc-err";
  err.style.display = "none";

  const foot = document.createElement("div");
  foot.className = "sc-foot";
  foot.textContent = footText;

  wrap.append(top, pickBtn, smallRow, info, animaLine, extra, err, foot);

  const state = { h: 0, s: 1, v: 1, hex: "#FFFFFF", raf: 0, drag: null };

  function setInfo(hex) {
    fHex.querySelector("span").textContent = hex;
    fRgb.querySelector("span").textContent = rgbTextOf(hex);
    err.style.display = "none";
  }

  function render(emit = true) {
    const hex = rgbToHex(hsvToRgb({ h: state.h, s: state.s, v: state.v }));
    state.hex = hex;
    sv.style.backgroundColor = `hsl(${state.h}, 100%, 50%)`;
    svKnob.style.left = `${state.s * 100}%`;
    svKnob.style.top = `${(1 - state.v) * 100}%`;
    hueKnob.style.left = `${(state.h / 360) * 100}%`;
    sRange.value = String(Math.round(state.s * 100));
    vRange.value = String(Math.round(state.v * 100));
    sRange.style.background = `linear-gradient(to right, hsl(${state.h}, 0%, 50%), hsl(${state.h}, 100%, 50%))`;
    vRange.style.background = `linear-gradient(to right, #000, hsl(${state.h}, ${Math.round(state.s * 100)}%, 50%))`;
    swatch.style.background = hex;
    if (document.activeElement !== hexInput) hexInput.value = hex;
    if (emit) {
      if (state.raf) cancelAnimationFrame(state.raf);
      state.raf = requestAnimationFrame(() => {
        state.raf = 0;
        applyHex(state.hex);
      });
    }
  }

  function setHex(value, emit = false) {
    const rgb = hexToRgb(value);
    if (!rgb) return false;
    const hsv = rgbToHsv(rgb);
    // 灰色没有色相：保留上次 h，避免色相条跳回红色
    if (hsv.s > 0.0001) state.h = hsv.h;
    state.s = hsv.s;
    state.v = hsv.v;
    render(emit);
    return true;
  }

  function applyHex(raw, { fromExecuted = false } = {}) {
    const hex = normalizeHex(raw);
    if (!hex) {
      err.textContent = "无效的颜色值，需要 #RRGGBB 或 #RGB";
      err.style.display = "";
      return;
    }
    if (colorWidget) colorWidget.value = hex;
    state.hex = hex;
    swatch.style.background = hex;
    hexInput.value = hex;
    if (!fromExecuted) {
      if (showMeta) fName.querySelector("span").textContent = "—";
      animaLine.querySelector("span").textContent = "—";
    }
    setInfo(hex);
    setHex(hex, false);
    if (scPalette && scPalette.root.style.display !== "none" && scPalette.anchor && wrap.contains(scPalette.anchor)) {
      scPalette.sync(hex);
    }
    markDirty();
  }

  function pointToSv(e) {
    const r = sv.getBoundingClientRect();
    state.s = clampNumber((e.clientX - r.left) / r.width, 0, 1);
    state.v = clampNumber(1 - (e.clientY - r.top) / r.height, 0, 1);
    render();
  }

  function pointToHue(e) {
    const r = hue.getBoundingClientRect();
    state.h = clampNumber((e.clientX - r.left) / r.width, 0, 0.99999) * 360;
    render();
  }

  function endAreaDrag(e) {
    if (state.drag && state.drag.id === e.pointerId) {
      state.drag = null;
      sv.releasePointerCapture?.(e.pointerId);
      hue.releasePointerCapture?.(e.pointerId);
    }
  }

  sv.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    state.drag = { area: "sv", id: e.pointerId };
    sv.setPointerCapture?.(e.pointerId);
    pointToSv(e);
  });
  sv.addEventListener("pointermove", (e) => {
    if (state.drag?.area === "sv" && state.drag.id === e.pointerId) {
      e.preventDefault();
      pointToSv(e);
    }
  });
  sv.addEventListener("pointerup", endAreaDrag);
  sv.addEventListener("pointercancel", endAreaDrag);

  hue.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    state.drag = { area: "hue", id: e.pointerId };
    hue.setPointerCapture?.(e.pointerId);
    pointToHue(e);
  });
  hue.addEventListener("pointermove", (e) => {
    if (state.drag?.area === "hue" && state.drag.id === e.pointerId) {
      e.preventDefault();
      pointToHue(e);
    }
  });
  hue.addEventListener("pointerup", endAreaDrag);
  hue.addEventListener("pointercancel", endAreaDrag);

  sRange.addEventListener("input", () => {
    state.s = clampNumber(Number(sRange.value) / 100, 0, 1);
    render();
  });
  vRange.addEventListener("input", () => {
    state.v = clampNumber(Number(vRange.value) / 100, 0, 1);
    render();
  });

  hexInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      if (normalizeHex(hexInput.value)) {
        applyHex(hexInput.value);
        hexInput.blur();
      } else {
        applyHex(hexInput.value);
        hexInput.select();
      }
    } else if (e.key === "Escape") {
      hexInput.blur();
    }
  });
  hexInput.addEventListener("blur", () => {
    if (normalizeHex(hexInput.value)) {
      applyHex(hexInput.value);
    } else {
      applyHex(hexInput.value);
      hexInput.value = state.hex;
    }
  });

  function togglePalette(anchor) {
    const openForThis =
      scPalette &&
      scPalette.root.style.display !== "none" &&
      scPalette.anchor === anchor;
    if (openForThis) {
      hidePalette();
      return;
    }
    openPalette(anchor, normalizeHex(colorWidget?.value) || state.hex || "#FFFFFF", applyHex);
  }

  swatch.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePalette(swatch);
  });
  paletteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePalette(paletteBtn);
  });

  async function pickScreen() {
    if (typeof window.EyeDropper !== "function") {
      err.textContent = "当前浏览器不支持屏幕取色（需要 Chrome/Edge），请用调色板或输入 HEX";
      err.style.display = "";
      return;
    }
    try {
      const result = await new window.EyeDropper().open();
      applyHex(result.sRGBHex);
    } catch (_) {
      // 用户取消
    }
  }
  pickBtn.addEventListener("click", pickScreen);

  wrap.addEventListener("pointerdown", (e) => e.stopPropagation());
  wrap.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  wrap.addEventListener("contextmenu", (e) => e.stopPropagation());

  function setExtra(text) {
    extra.textContent = text || "";
    extra.style.display = text ? "" : (showMeta ? "none" : "");
  }

  // 初始值
  applyHex(colorWidget?.value || "#FFFFFF", { fromExecuted: true });

  return {
    wrap, applyHex, setHex, pickScreen, togglePalette,
    swatch, paletteBtn, pickBtn, hexInput, fHex, fRgb, fName, animaLine, extra, err, foot,
    setExtra,
  };
}

// ---------- 注册扩展 ----------
app.registerExtension({
  name: "kkr.color.ui",
  beforeRegisterNodeDef(nodeType, nodeData) {
    const isSuper = nodeData.name === SUPER_NODE;
    const isMigration = nodeData.name === MIGRATION_NODE;
    if (!isSuper && !isMigration) return;

    const originalOnCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      originalOnCreated?.apply(this, arguments);

      const node = this;
      const colorWidget = findWidget(node, "color");
      hideWidget(colorWidget);

      const panel = createColorPanel(node, colorWidget, {
        showMeta: isSuper,
        footText: isSuper
          ? "点击色块打开调色板；屏幕取色需要 Chrome/Edge（EyeDropper）"
          : "点击色块打开调色板；执行后显示实际目标色与源色",
      });

      node.addDOMWidget(
        isSuper ? "super_color_picker" : "color_migration_picker",
        isSuper ? "SuperColor" : "ColorMigrationPicker",
        panel.wrap,
        {
          serialize: false,
          hideOnZoom: false,
          getMinHeight: () => (isSuper ? 270 : 245),
        }
      );

      node.resizable = true;
      const minW = 340;
      const minH = isSuper ? 500 : 450;
      if (node.size[0] < minW || node.size[1] < minH) {
        node.setSize([Math.max(node.size[0], minW), Math.max(node.size[1], minH)]);
      }

      const originalOnRemoved = node.onRemoved;
      node.onRemoved = function () {
        if (scPalette && (scPalette.anchor === panel.swatch || scPalette.anchor === panel.paletteBtn)) {
          hidePalette();
        }
        originalOnRemoved?.apply(this, arguments);
      };

      const originalOnExecuted = node.onExecuted;
      const first = (value) => (Array.isArray(value) ? value[0] : value);
      node.onExecuted = function (message) {
        originalOnExecuted?.apply(this, arguments);
        if (isSuper) {
          const hexMsg = first(message?.hex);
          if (hexMsg) {
            panel.applyHex(hexMsg, { fromExecuted: true });
            const rgbMsg = first(message.rgb);
            const nameMsg = first(message.name);
            const animaMsg = first(message.anima_name);
            if (rgbMsg) panel.fRgb.querySelector("span").textContent = String(rgbMsg);
            if (nameMsg) panel.fName.querySelector("span").textContent = String(nameMsg);
            if (animaMsg) panel.animaLine.querySelector("span").textContent = String(animaMsg);
          }
        } else {
          const target = first(message?.target_color);
          if (target) panel.applyHex(target, { fromExecuted: true });
          const src = first(message?.source_color);
          const deltas = first(message?.deltas);
          const parts = [];
          if (src) parts.push(`源色 ${src}`);
          if (deltas) parts.push(String(deltas));
          if (parts.length) panel.setExtra(parts.join(" · "));
        }
      };

      const originalConfigure = node.onConfigure;
      node.onConfigure = function () {
        originalConfigure?.apply(this, arguments);
        panel.applyHex(colorWidget?.value || "#FFFFFF", { fromExecuted: true });
        if (isMigration) {
          const linked = (node.inputs || []).some((i) => i.name === "color" && i.link != null);
          if (linked) panel.setExtra("已连接上游颜色；执行后显示实际目标色");
        }
      };
    };
  },
});
