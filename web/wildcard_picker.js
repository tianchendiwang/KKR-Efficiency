// KKR 通配符选择 —— 下拉选择通配符文件，直接输出其中一行
//
// 和 POS Prompt V2 的 wildcard 下拉一样：后端偷偷维护一个 hidden STRING，
// 前端用原生 <select> 选择文件；字号跟随 ComfyUI 画布缩放（浏览器缩放也会正常放大）。

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_TYPE = "KKRWildcardPicker";
const LIST_ENDPOINT = "/kkr/wildcard/list";
const PREVIEW_ENDPOINT = "/kkr/wildcard/preview";
const DEBOUNCE_MS = 260;

const COLORS = {
  text: "#d7dee8",
  dim: "#8a94a6",
  accent: "#7fb3ff",
  warn: "#ffcc80",
  error: "#ff9c9c",
  bg: "#141414",
  panel: "#1b1b1b",
  border: "#3a3a3a",
};

const HOOKED_WIDGETS = ["mode", "seed", "index", "break_mode"];

let styleReady = false;

function ensureStyle() {
  if (styleReady || document.getElementById("self-wildcard-picker-style")) {
    styleReady = true;
    return;
  }
  const style = document.createElement("style");
  style.id = "self-wildcard-picker-style";
  style.textContent = `
    .swp-root {
      display: flex;
      flex-direction: column;
      gap: 0.4em;
      height: 100%;
      box-sizing: border-box;
      color: ${COLORS.text};
      font-size: calc(0.8rem * var(--swp-zoom, 1));
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .swp-row { display: flex; gap: 0.4em; align-items: stretch; }
    .swp-filter {
      flex: 1 1 auto;
      min-width: 0;
      background: ${COLORS.panel};
      color: ${COLORS.text};
      border: 1px solid ${COLORS.border};
      border-radius: 0.25em;
      padding: 0.25em 0.45em;
      font: inherit;
    }
    .swp-filter::placeholder { color: #737d8c; }
    .swp-btn {
      flex: 0 0 auto;
      width: 2.1em;
      background: #242424;
      color: #aeb9c9;
      border: 1px solid ${COLORS.border};
      border-radius: 0.25em;
      padding: 0;
      font: inherit;
      cursor: pointer;
    }
    .swp-btn:hover { border-color: #777; color: #fff; }
    .swp-select {
      width: 100%;
      background: ${COLORS.panel};
      color: ${COLORS.text};
      border: 1px solid ${COLORS.border};
      border-radius: 0.25em;
      padding: 0.25em 0.35em;
      font: inherit;
    }
    .swp-select option { font: inherit; }
    .swp-browser {
      display: flex;
      align-items: center;
      gap: 0.4em;
      color: ${COLORS.dim};
      font-size: 0.82em;
    }
    .swp-step {
      flex: 0 0 auto;
      width: 2.1em;
      background: #242424;
      color: #aeb9c9;
      border: 1px solid ${COLORS.border};
      border-radius: 0.25em;
      padding: 0.1em 0;
      font: inherit;
      cursor: pointer;
    }
    .swp-step:hover { border-color: #777; color: #fff; }
    .swp-lineinfo { flex: 1 1 auto; text-align: center; }
    .swp-status {
      color: ${COLORS.dim};
      font-size: 0.82em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .swp-preview {
      margin: 0;
      padding: 0.35em 0.5em;
      min-height: 3.1em;
      max-height: 12em;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
      background: ${COLORS.bg};
      border: 1px solid #333;
      border-radius: 0.25em;
      font: inherit;
      font-size: 0.92em;
      user-select: text;
      cursor: text;
    }
    .swp-picks {
      display: flex;
      flex-direction: column;
      gap: 0.15em;
      max-height: 6em;
      overflow: auto;
      font-size: 0.82em;
      user-select: text;
    }
  `;
  document.head.appendChild(style);
  styleReady = true;
}

function findWidget(node, name) {
  return (node.widgets || []).find((widget) => widget.name === name);
}

function widgetValue(node, name, fallback) {
  const widget = findWidget(node, name);
  return widget ? widget.value : fallback;
}

function hideWidget(widget) {
  if (!widget) return;
  widget.hidden = true;
  widget.computeSize = () => [0, -4];
  widget.serialize = true;
}

function setStatus(node, text, color) {
  if (!node.__swpStatus) return;
  node.__swpStatus.textContent = text;
  node.__swpStatus.style.color = color || COLORS.dim;
}

function makeOption(value, text) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = text;
  return option;
}

function selectedFile(node) {
  return String(node.__swpFileWidget?.value || "").trim();
}

function rebuildOptions(node, query) {
  const select = node.__swpSelect;
  if (!select) return;
  const current = selectedFile(node);
  const keyword = String(query || "").trim().toLowerCase();
  const keys = keyword
    ? node.__swpKeys.filter((key) => key.toLowerCase().includes(keyword))
    : node.__swpKeys.slice();

  select.replaceChildren();
  select.appendChild(makeOption("", "(选择通配符…)"));
  if (current && !keys.includes(current)) keys.unshift(current);
  for (const key of keys) select.appendChild(makeOption(key, key));
  select.value = current;
}

function syncSelectFromWidget(node) {
  if (!node.__swpSelect) return;
  const current = selectedFile(node);
  if (current && !node.__swpKeys.includes(current)) {
    node.__swpKeys.push(current);
    node.__swpKeys.sort();
  }
  rebuildOptions(node, node.__swpFilter?.value || "");
}

function canvasZoom() {
  const scale = Number(app?.canvas?.ds?.scale);
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function applyZoom(node) {
  let zoom = canvasZoom();
  // 有些前端版本会把 DOM widget 一起缩放；已经缩放过就不再乘第二次。
  try {
    const rect = node.__swpRoot?.getBoundingClientRect?.();
    const width = node.__swpRoot?.offsetWidth || rect?.width || 0;
    if (rect && width > 0 && rect.width > 0) {
      const effective = rect.width / width;
      if (effective > 1.05 || effective < 0.95) zoom = 1;
    }
  } catch (_) {
    // 布局还没准备好时按画布缩放处理
  }
  zoom = Math.min(3, Math.max(0.5, zoom));
  if (node.__swpZoom === zoom) return;
  node.__swpZoom = zoom;
  node.__swpRoot?.style.setProperty("--swp-zoom", String(zoom));
}

function inputs(node) {
  const file = selectedFile(node);
  return {
    text: file ? `__${file}__` : "",
    seed: Number(widgetValue(node, "seed", 0)) || 0,
    mode: String(widgetValue(node, "mode", "随机") ?? "随机"),
    index: Number(widgetValue(node, "index", 0)) || 0,
    break_mode: String(widgetValue(node, "break_mode", "关闭") ?? "关闭"),
  };
}

function renderPicks(node, picks) {
  if (!node.__swpPicks) return;
  node.__swpPicks.replaceChildren();
  if (!Array.isArray(picks) || picks.length === 0) {
    const empty = document.createElement("div");
    empty.textContent = "（没有命中行）";
    node.__swpPicks.appendChild(empty);
    return;
  }
  for (const pick of picks) {
    const row = document.createElement("div");
    row.textContent = `${pick.token || ""} → ${pick.value || ""}  [第 ${
      pick.index || 0
    } / 共 ${pick.total || 0}${pick.source ? " · " + pick.source : ""}]`;
    node.__swpPicks.appendChild(row);
  }
}

function render(node, data, executed) {
  if (!node.__swpOut) return;
  const text = typeof data?.text === "string" ? data.text : "";
  node.__swpOut.textContent = text || "（结果为空）";
  node.__swpOut.style.color = text ? COLORS.text : COLORS.dim;

  renderPicks(node, data?.picks);

  const firstPick = Array.isArray(data?.picks) ? data.picks[0] : null;
  if (firstPick && firstPick.total) {
    node.__swpTotal = Number(firstPick.total);
    node.__swpLineInfo.textContent = `第 ${firstPick.index || 1} / ${firstPick.total} 行`;
  } else {
    node.__swpTotal = 0;
    node.__swpLineInfo.textContent = "第 - / - 行";
  }

  const file = data?.file || selectedFile(node);
  const bits = [];
  if (file) bits.push(file);
  bits.push(`seed ${data?.seed ?? 0}`, data?.mode || "随机");
  if (data?.break_mode && data.break_mode !== "关闭") {
    bits.push(`BREAK ${data.break_mode}`);
  }
  if (Array.isArray(data?.picks) && data.picks.length) {
    bits.push(`第 ${data.picks[0].index || 0} / 共 ${data.picks[0].total || 0}`);
  }
  if (Array.isArray(data?.warnings) && data.warnings.length) {
    bits.push(`${data.warnings.length} 条提醒`);
  }
  setStatus(
    node,
    `${executed ? "已执行" : "实时预览"} · ${bits.join(" · ")}`,
    Array.isArray(data?.warnings) && data.warnings.length ? COLORS.warn : COLORS.dim
  );
  node.__swpStatus.title = Array.isArray(data?.warnings)
    ? data.warnings.join("\n")
    : "";
}

function renderEmpty(node) {
  if (!node.__swpOut) return;
  node.__swpOut.textContent = selectedFile(node)
    ? "正在读取通配符…"
    : "从上面的下拉框选择一个通配符文件。";
  node.__swpOut.style.color = COLORS.dim;
  node.__swpPicks.replaceChildren();
  node.__swpTotal = 0;
  if (node.__swpLineInfo) node.__swpLineInfo.textContent = "第 - / - 行";
  setStatus(node, selectedFile(node) ? "预览中…" : "请选择通配符文件", COLORS.dim);
  node.__swpStatus.title = "";
}

async function preview(node) {
  if (!node.__swpReady) return;
  const payload = inputs(node);
  if (!payload.text) {
    renderEmpty(node);
    return;
  }

  node.__swpSeq = (node.__swpSeq || 0) + 1;
  const seq = node.__swpSeq;
  try {
    node.__swpAbort?.abort();
  } catch (_) {
    // 旧请求已结束
  }
  const controller = new AbortController();
  node.__swpAbort = controller;
  setStatus(node, "预览中…", COLORS.dim);

  try {
    const response = await api.fetchApi(PREVIEW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        node_id: String(node.id ?? ""),
      }),
      signal: controller.signal,
    });
    if (response.status === 404) {
      throw new Error("预览接口未注册，重启 ComfyUI 后生效");
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (seq !== node.__swpSeq) return;
    if (!data?.ok) throw new Error(data?.error || "解析失败");
    render(node, { ...data, file: selectedFile(node) }, false);
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (seq !== node.__swpSeq) return;
    setStatus(node, `预览失败：${error?.message || error}`, COLORS.error);
  }
}

function schedule(node, delay = DEBOUNCE_MS) {
  if (!node.__swpReady) return;
  if (node.__swpTimer) clearTimeout(node.__swpTimer);
  node.__swpTimer = setTimeout(() => {
    node.__swpTimer = null;
    preview(node);
  }, delay);
}

async function loadList(node) {
  try {
    const response = await api.fetchApi(LIST_ENDPOINT, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data?.ok) throw new Error(data?.error || "读取列表失败");
    node.__swpKeys = Array.isArray(data.wildcards) ? data.wildcards : [];
    return node.__swpKeys.length;
  } catch (error) {
    setStatus(node, `列表读取失败：${error?.message || error}`, COLORS.error);
    return -1;
  }
}

function applyFile(node, file) {
  const widget = node.__swpFileWidget;
  if (!widget) return;
  const value = String(file || "");
  if (widget.value === value) return;
  widget.value = value;
  widget.callback?.(value);
  node.setDirtyCanvas?.(true, true);
}

function stepLine(node, delta) {
  const indexWidget = findWidget(node, "index");
  if (!indexWidget) return;
  const total = Number(node.__swpTotal || 0);
  let value = Number(indexWidget.value || 0) + delta;
  if (total > 0) {
    value = Math.max(0, Math.min(total - 1, value));
  } else {
    value = Math.max(0, value);
  }
  indexWidget.value = value;

  // 手动浏览行时自动切到固定模式，否则预览仍是随机的。
  const modeWidget = findWidget(node, "mode");
  if (modeWidget && modeWidget.value !== "固定") {
    modeWidget.value = "固定";
    modeWidget.callback?.("固定");
  }
  indexWidget.callback?.(value);
  schedule(node, 0);
}

function setup(node) {
  if (node.__swpReady) return;
  if (typeof node.addDOMWidget !== "function") return;
  node.__swpReady = true;
  ensureStyle();

  const fileWidget = findWidget(node, "wildcard_file");
  if (fileWidget) hideWidget(fileWidget);
  node.__swpFileWidget = fileWidget;
  node.__swpKeys = [];

  const root = document.createElement("div");
  root.className = "swp-root";
  root.style.setProperty("--swp-zoom", "1");

  const row = document.createElement("div");
  row.className = "swp-row";

  const filter = document.createElement("input");
  filter.className = "swp-filter";
  filter.type = "text";
  filter.placeholder = "筛选通配符，例如 civitai / pov";
  filter.addEventListener("input", () => {
    rebuildOptions(node, filter.value);
  });
  filter.addEventListener("keydown", (event) => event.stopPropagation());
  filter.addEventListener("pointerdown", (event) => event.stopPropagation());

  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "swp-btn";
  refresh.textContent = "↻";
  refresh.title = "重新扫描通配符目录";
  refresh.addEventListener("pointerdown", (event) => event.stopPropagation());
  refresh.addEventListener("mousedown", (event) => event.stopPropagation());
  refresh.addEventListener("click", async (event) => {
    event.stopPropagation();
    await loadList(node);
    syncSelectFromWidget(node);
    schedule(node, 0);
  });

  row.append(filter, refresh);

  const select = document.createElement("select");
  select.className = "swp-select";
  select.title = "选择通配符文件（civitai/... 等子目录也会列出来）";
  select.addEventListener("change", () => {
    applyFile(node, select.value);
    schedule(node, 0);
  });
  select.addEventListener("keydown", (event) => event.stopPropagation());
  select.addEventListener("pointerdown", (event) => event.stopPropagation());

  const browser = document.createElement("div");
  browser.className = "swp-browser";

  const prevButton = document.createElement("button");
  prevButton.type = "button";
  prevButton.className = "swp-step";
  prevButton.textContent = "◀";
  prevButton.title = "上一行（自动切到固定模式）";
  prevButton.addEventListener("pointerdown", (event) => event.stopPropagation());
  prevButton.addEventListener("mousedown", (event) => event.stopPropagation());
  prevButton.addEventListener("click", (event) => {
    event.stopPropagation();
    stepLine(node, -1);
  });

  const lineInfo = document.createElement("span");
  lineInfo.className = "swp-lineinfo";
  lineInfo.textContent = "第 - / - 行";

  const nextButton = document.createElement("button");
  nextButton.type = "button";
  nextButton.className = "swp-step";
  nextButton.textContent = "▶";
  nextButton.title = "下一行（自动切到固定模式）";
  nextButton.addEventListener("pointerdown", (event) => event.stopPropagation());
  nextButton.addEventListener("mousedown", (event) => event.stopPropagation());
  nextButton.addEventListener("click", (event) => {
    event.stopPropagation();
    stepLine(node, 1);
  });

  browser.append(prevButton, lineInfo, nextButton);

  const status = document.createElement("div");
  status.className = "swp-status";
  status.textContent = "正在读取通配符列表…";

  const out = document.createElement("pre");
  out.className = "swp-preview";
  out.textContent = "从上面的下拉框选择一个通配符文件。";

  const picks = document.createElement("div");
  picks.className = "swp-picks";

  root.append(row, select, browser, status, out, picks);
  node.addDOMWidget("kkr_wildcard_picker", "通配符选择", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => 280,
  });

  node.__swpRoot = root;
  node.__swpFilter = filter;
  node.__swpSelect = select;
  node.__swpLineInfo = lineInfo;
  node.__swpStatus = status;
  node.__swpOut = out;
  node.__swpPicks = picks;

  for (const name of HOOKED_WIDGETS) {
    const widget = findWidget(node, name);
    if (!widget) continue;
    const callback = widget.callback;
    widget.callback = function (...args) {
      const result = callback?.apply(this, args);
      if (name === "index") {
        const modeWidget = findWidget(node, "mode");
        if (modeWidget && modeWidget.value !== "固定") {
          modeWidget.value = "固定";
          modeWidget.callback?.("固定");
        }
      }
      schedule(node, name === "index" ? 0 : DEBOUNCE_MS);
      return result;
    };
  }

  const originalWidgetChanged = node.onWidgetChanged;
  node.onWidgetChanged = function (name) {
    const result = originalWidgetChanged?.apply(this, arguments);
    if (HOOKED_WIDGETS.includes(name)) schedule(this);
    return result;
  };

  const originalExecuted = node.onExecuted;
  node.onExecuted = function (message) {
    const result = originalExecuted?.apply(this, arguments);
    node.__swpSeq = (node.__swpSeq || 0) + 1;
    try {
      node.__swpAbort?.abort();
    } catch (_) {
      // 已结束
    }
    const first = (value) => (Array.isArray(value) ? value[0] : value);
    let meta = {};
    try {
      meta = JSON.parse(first(message?.meta) ?? "{}");
    } catch (_) {
      meta = {};
    }
    if (meta.file) {
      applyFile(node, meta.file);
      syncSelectFromWidget(node);
    }
    const resolved = first(message?.resolved);
    if (typeof resolved === "string") {
      render(
        node,
        {
          text: resolved,
          picks: Array.isArray(meta.picks) ? meta.picks : [],
          warnings: Array.isArray(meta.warnings) ? meta.warnings : [],
          seed: meta.seed,
          mode: meta.mode,
          break_mode: meta.break_mode,
          file: meta.file,
        },
        true
      );
    }
    return result;
  };

  const originalConfigure = node.onConfigure;
  node.onConfigure = function () {
    const result = originalConfigure?.apply(this, arguments);
    setTimeout(() => {
      syncSelectFromWidget(this);
      schedule(this, 0);
    }, 60);
    return result;
  };

  const originalRemoved = node.onRemoved;
  node.onRemoved = function () {
    if (node.__swpTimer) clearTimeout(node.__swpTimer);
    try {
      node.__swpAbort?.abort();
    } catch (_) {
      // 已结束
    }
    return originalRemoved?.apply(this, arguments);
  };

  const originalDraw = node.onDrawForeground;
  node.onDrawForeground = function (ctx) {
    const result = originalDraw?.apply(this, arguments);
    applyZoom(this);
    return result;
  };

  if (node.size && (node.size[0] < 380 || node.size[1] < 480)) {
    node.setSize?.([Math.max(node.size[0], 380), Math.max(node.size[1], 480)]);
  }

  setTimeout(async () => {
    applyZoom(node);
    await loadList(node);
    syncSelectFromWidget(node);
    schedule(node, 0);
  }, 0);
}

app.registerExtension({
  name: "self.wildcard.picker",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_TYPE) return;

    const originalCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = originalCreated?.apply(this, arguments);
      setup(this);
      return result;
    };
  },
});
