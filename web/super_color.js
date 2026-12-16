// 色彩超级调用器 - 前端扩展（ComfyUI 2.0 兼容，支持屏幕取色）
const { app } = window.comfyAPI.app;

const NODE_TYPE = "ColorSuperCaller";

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
    .sc-wrap{display:flex;flex-direction:column;gap:6px;min-height:210px;color:#d7d7d7;font:11px sans-serif;padding:2px}
    .sc-swatch{height:64px;border-radius:6px;border:1px solid #555;cursor:crosshair;background:#ffffff;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25)}
    .sc-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .sc-btn{background:#303030;color:#eee;border:1px solid #555;border-radius:4px;padding:4px 10px;font-size:11px;cursor:pointer}
    .sc-btn:hover{border-color:#9be;color:#fff}
    .sc-btn.sc-primary{background:#1f3a4f;border-color:#3a6b8f}
    .sc-hex{flex:1;min-width:120px;background:#141414;color:#eee;border:1px solid #444;border-radius:4px;padding:4px 6px;font:11px monospace}
    .sc-info{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px}
    .sc-field{background:#1d1d1d;border:1px solid #333;border-radius:4px;padding:3px 6px;font-size:10px;color:#b8c7d9}
    .sc-field b{color:#e8e8e8;font-weight:600}
    .sc-anima{background:#1d1d1d;border:1px solid #333;border-radius:4px;padding:4px 6px;font-size:10px;color:#b8c7d9}
    .sc-anima b{color:#e8e8e8;font-weight:600}
    .sc-err{color:#f77}
    .sc-foot{color:#8a8a8a;font-size:10px}
  `;
  document.head.appendChild(style);
}

// ---------- 悬浮调色板（锚定按钮、可拖动、不依赖原生 color input） ----------
const PALETTE_PRESETS = [
  "#FFFFFF", "#000000", "#FF0000", "#FF7F00", "#FFFF00", "#00FF00",
  "#00FFFF", "#0000FF", "#8B00FF", "#FF00FF", "#808080", "#8B4513",
];

let scPalette = null;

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
    .sc-sv{position:relative;height:132px;border-radius:4px;cursor:crosshair;background-color:#f00;background-image:linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,rgba(255,255,255,0));touch-action:none}
    .sc-sv-knob{position:absolute;width:12px;height:12px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #000,0 1px 4px rgba(0,0,0,.5);transform:translate(-50%,-50%);pointer-events:none}
    .sc-hue{position:relative;height:12px;border-radius:6px;cursor:pointer;background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00);touch-action:none}
    .sc-hue-knob{position:absolute;top:50%;width:14px;height:16px;border:2px solid #fff;border-radius:4px;box-shadow:0 0 0 1px #000,0 1px 4px rgba(0,0,0,.5);transform:translate(-50%,-50%);pointer-events:none}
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
    // 灰色没有色相：保留上次的 h，避免色相条跳回红色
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

  return api;
}

function openPalette(anchor, value, onPick) {
  ensurePaletteStyle();
  if (!scPalette) {
    scPalette = buildPalette();
    document.addEventListener("pointerdown", (e) => {
      if (!scPalette || scPalette.root.style.display === "none") return;
      if (e.target === scPalette.anchor) return;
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

app.registerExtension({
  name: "super.color.caller",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_TYPE) return;

    const originalOnCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      originalOnCreated?.apply(this, arguments);

      const node = this;
      ensureStyle();

      const colorWidget = findWidget(node, "color");
      hideWidget(colorWidget);

      const markDirty = () => app.graph?.setDirtyCanvas?.(true, true);

      const wrap = document.createElement("div");
      wrap.className = "sc-wrap";

      const swatch = document.createElement("div");
      swatch.className = "sc-swatch";
      swatch.title = "点击直接屏幕取色";

      const row = document.createElement("div");
      row.className = "sc-row";

      const pickBtn = document.createElement("button");
      pickBtn.className = "sc-btn sc-primary";
      pickBtn.textContent = "🖱 屏幕取色";
      pickBtn.title = "从屏幕任意位置取色（EyeDropper）";

      const paletteBtn = document.createElement("button");
      paletteBtn.className = "sc-btn";
      paletteBtn.textContent = "🎨 调色板";

      const hexInput = document.createElement("input");
      hexInput.className = "sc-hex";
      hexInput.value = "#FFFFFF";
      hexInput.title = "直接输入 HEX 后回车";

      row.append(pickBtn, paletteBtn, hexInput);

      const info = document.createElement("div");
      info.className = "sc-info";
      const fHex = document.createElement("div");
      fHex.className = "sc-field";
      fHex.innerHTML = "<b>HEX</b> <span>#FFFFFF</span>";
      const fRgb = document.createElement("div");
      fRgb.className = "sc-field";
      fRgb.innerHTML = "<b>RGB</b> <span>255, 255, 255</span>";
      const fName = document.createElement("div");
      fName.className = "sc-field";
      fName.innerHTML = "<b>NAME</b> <span>—</span>";
      info.append(fHex, fRgb, fName);

      const animaLine = document.createElement("div");
      animaLine.className = "sc-anima";
      animaLine.innerHTML = "<b>ANIMA</b> <span>—</span>";

      const err = document.createElement("div");
      err.className = "sc-err";
      err.style.display = "none";

      const foot = document.createElement("div");
      foot.className = "sc-foot";
      foot.textContent = "屏幕取色需要 Chrome/Edge（EyeDropper）；点色块也可直接取色";

      wrap.append(swatch, row, info, animaLine, err, foot);

      function setInfo(hex) {
        fHex.querySelector("span").textContent = hex;
        fRgb.querySelector("span").textContent = rgbTextOf(hex);
        err.style.display = "none";
      }

      function applyHex(raw, { fromExecuted = false } = {}) {
        const hex = normalizeHex(raw);
        if (!hex) {
          err.textContent = "无效的颜色值，需要 #RRGGBB 或 #RGB";
          err.style.display = "";
          return;
        }
        if (colorWidget) colorWidget.value = hex;
        swatch.style.background = hex;
        hexInput.value = hex;
        if (!fromExecuted) fName.querySelector("span").textContent = "—";
        if (!fromExecuted) animaLine.querySelector("span").textContent = "—";
        setInfo(hex);
        markDirty();
      }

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

      swatch.addEventListener("click", pickScreen);
      pickBtn.addEventListener("click", pickScreen);

      paletteBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const openForThis =
          scPalette &&
          scPalette.root.style.display !== "none" &&
          scPalette.anchor === paletteBtn;
        if (openForThis) {
          hidePalette();
          return;
        }
        openPalette(paletteBtn, normalizeHex(colorWidget?.value) || "#FFFFFF", applyHex);
      });

      hexInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") applyHex(hexInput.value);
      });
      hexInput.addEventListener("blur", () => applyHex(hexInput.value));

      node.addDOMWidget("super_color_picker", "SuperColor", wrap, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => 220,
      });
      node.resizable = true;
      if (node.size[0] < 340 || node.size[1] < 420) {
        node.setSize([Math.max(node.size[0], 340), Math.max(node.size[1], 420)]);
      }

      const originalOnRemoved = node.onRemoved;
      node.onRemoved = function () {
        if (scPalette?.anchor === paletteBtn) hidePalette();
        originalOnRemoved?.apply(this, arguments);
      };

      // 执行后回填真实计算值（HEX/RGB/颜色名）
      node.onExecuted = function (message) {
        // ComfyUI 的 ui 输出是“每项一个数组”，这里统一取第一项；
        // 兼容旧版直接给字符串的情况。
        const first = (value) => (Array.isArray(value) ? value[0] : value);
        const hexMsg = first(message?.hex);
        if (hexMsg) {
          applyHex(hexMsg, { fromExecuted: true });
          const rgbMsg = first(message.rgb);
          const nameMsg = first(message.name);
          const animaMsg = first(message.anima_name);
          if (rgbMsg) fRgb.querySelector("span").textContent = String(rgbMsg);
          if (nameMsg) fName.querySelector("span").textContent = String(nameMsg);
          if (animaMsg) animaLine.querySelector("span").textContent = String(animaMsg);
          markDirty();
        }
      };

      // 初始值
      applyHex(colorWidget?.value || "#FFFFFF", { fromExecuted: true });

      const originalConfigure = node.onConfigure;
      node.onConfigure = function () {
        originalConfigure?.apply(this, arguments);
        applyHex(colorWidget?.value || "#FFFFFF", { fromExecuted: true });
      };
    };
  },
});
