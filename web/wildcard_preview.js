// KKR 通配符解析 —— 节点内实时预览
//
// 预览有两个来源：
// 1. 输入变化（文本 / seed / 模式 / 固定行号）→ 防抖请求后端预览接口；
// 2. 工作流执行完成 → onExecuted 用真实结果覆盖，保证看到的就是实际使用的值。
// 后端预览与执行共用同一套解析和同一个 seed，随机模式下预览值就是下一次执行值。

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_TYPE = "KKRWildcard";
const ENDPOINT = "/kkr/wildcard/preview";
const DEBOUNCE_MS = 260;
const TYPING_DEBOUNCE_MS = 420;

const COLORS = {
  text: "#d7dee8",
  dim: "#8a94a6",
  token: "#7fb3ff",
  warn: "#ffcc80",
  error: "#ff9c9c",
  bg: "#141414",
  border: "#333",
};

const HOOKED_WIDGETS = ["text", "seed", "mode", "index", "break_mode"];

function findWidget(node, name) {
  return (node.widgets || []).find((widget) => widget.name === name);
}

function widgetValue(node, name, fallback) {
  const widget = findWidget(node, name);
  return widget ? widget.value : fallback;
}

function readInputs(node) {
  return {
    text: String(widgetValue(node, "text", "") ?? ""),
    seed: Number(widgetValue(node, "seed", 0)) || 0,
    mode: String(widgetValue(node, "mode", "随机") ?? "随机"),
    index: Number(widgetValue(node, "index", 0)) || 0,
    break_mode: String(widgetValue(node, "break_mode", "关闭") ?? "关闭"),
  };
}

function textIsLinked(node) {
  const input = (node.inputs || []).find(
    (item) => item?.name === "text" || item?.widget?.name === "text"
  );
  return !!input && input.link != null;
}

function setStatus(node, text, color) {
  if (!node.__swStatus) return;
  node.__swStatus.textContent = text;
  node.__swStatus.style.color = color || COLORS.dim;
}

function makePickRow(pick) {
  const row = document.createElement("div");
  row.style.cssText =
    "display:flex;gap:5px;align-items:baseline;white-space:pre-wrap;word-break:break-word;";

  const token = document.createElement("span");
  token.style.cssText = `color:${COLORS.token};flex:0 0 auto;`;
  token.textContent = String(pick?.token || "");

  const arrow = document.createElement("span");
  arrow.style.cssText = `color:${COLORS.dim};flex:0 0 auto;`;
  arrow.textContent = "→";

  const value = document.createElement("span");
  value.style.cssText = `color:${COLORS.text};flex:1 1 auto;`;
  value.textContent = String(pick?.value || "");

  const metaParts = [];
  if (pick?.count) {
    metaParts.push(`${pick.count} 项 / 共 ${pick.total || 0}`);
  } else if (pick?.index) {
    metaParts.push(`第 ${pick.index} / 共 ${pick.total || 0}`);
  }
  if (pick?.source) metaParts.push(String(pick.source));

  const meta = document.createElement("span");
  meta.style.cssText = `color:${COLORS.dim};flex:0 0 auto;font-size:10px;`;
  meta.textContent = metaParts.length ? `[${metaParts.join(" · ")}]` : "";

  row.append(token, arrow, value, meta);
  return row;
}

function render(node, data, source) {
  if (!node.__swOut || !node.__swPicks) return;

  const text = typeof data?.text === "string" ? data.text : "";
  node.__swOut.textContent = text || "（结果为空）";
  node.__swOut.style.color = text ? COLORS.text : COLORS.dim;

  node.__swPicks.replaceChildren();
  const picks = Array.isArray(data?.picks) ? data.picks : [];
  if (picks.length === 0) {
    const empty = document.createElement("div");
    empty.style.cssText = `color:${COLORS.dim};`;
    empty.textContent = "（没有命中通配符）";
    node.__swPicks.appendChild(empty);
  } else {
    for (const pick of picks) node.__swPicks.appendChild(makePickRow(pick));
  }

  const bits = [`seed ${data?.seed ?? 0}`, data?.mode || "随机"];
  if (data?.break_mode && data.break_mode !== "关闭") {
    bits.push(`BREAK ${data.break_mode}`);
  }
  bits.push(picks.length ? `${picks.length} 处命中` : "无命中");
  if (Array.isArray(data?.warnings) && data.warnings.length) {
    bits.push(`${data.warnings.length} 条提醒`);
  }
  setStatus(
    node,
    `${source === "executed" ? "已执行" : "实时预览"} · ${bits.join(" · ")}`,
    Array.isArray(data?.warnings) && data.warnings.length ? COLORS.warn : COLORS.dim
  );
  node.__swStatus.title = Array.isArray(data?.warnings)
    ? data.warnings.join("\n")
    : "";
}

function renderEmpty(node) {
  if (!node.__swOut) return;
  node.__swOut.textContent = "在 text 里写 __通配符__，这里会实时显示选中的内容。";
  node.__swOut.style.color = COLORS.dim;
  node.__swPicks.replaceChildren();
  setStatus(node, "通配符预览 · 等待输入", COLORS.dim);
  node.__swStatus.title = "";
}

async function refresh(node) {
  if (!node.__swReady) return;
  if (textIsLinked(node)) {
    // 连接了上游 STRING 时，节点本地拿不到上游值；执行后由 onExecuted 回填。
    setStatus(node, "text 已连接输入 · 执行后显示实际结果", COLORS.dim);
    return;
  }
  const inputs = readInputs(node);
  if (!inputs.text.trim()) {
    renderEmpty(node);
    return;
  }

  node.__swSeq = (node.__swSeq || 0) + 1;
  const seq = node.__swSeq;
  try {
    node.__swAbort?.abort();
  } catch (_) {
    // 旧请求已经结束
  }
  const controller = new AbortController();
  node.__swAbort = controller;
  setStatus(node, "预览中…", COLORS.dim);

  try {
    const response = await api.fetchApi(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...inputs, node_id: String(node.id ?? "") }),
      signal: controller.signal,
    });
    if (response.status === 404) {
      throw new Error("预览接口未注册，重启 ComfyUI 后生效");
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (seq !== node.__swSeq) return;
    if (!data?.ok) throw new Error(data?.error || "解析失败");
    render(node, data, "preview");
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (seq !== node.__swSeq) return;
    setStatus(node, `预览失败：${error?.message || error}`, COLORS.error);
  }
}

function schedule(node, delay = DEBOUNCE_MS) {
  if (!node.__swReady) return;
  if (node.__swTimer) clearTimeout(node.__swTimer);
  node.__swTimer = setTimeout(() => {
    node.__swTimer = null;
    refresh(node);
  }, delay);
}

function setup(node) {
  if (node.__swReady) return;
  if (typeof node.addDOMWidget !== "function") return;
  node.__swReady = true;

  const wrap = document.createElement("div");
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:4px;" +
    "height:100%;box-sizing:border-box;" +
    "font:11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;";

  const status = document.createElement("div");
  status.style.cssText =
    `color:${COLORS.dim};font-size:10px;white-space:nowrap;flex:1 1 auto;` +
    "overflow:hidden;text-overflow:ellipsis;";
  status.textContent = "通配符预览 · 等待输入";

  const refreshButton = document.createElement("button");
  refreshButton.type = "button";
  refreshButton.textContent = "↻";
  refreshButton.title = "重新读取通配符文件并刷新预览";
  refreshButton.style.cssText =
    `border:1px solid ${COLORS.border};background:#1d1d1d;color:#9fb0c6;` +
    "border-radius:3px;width:18px;height:18px;padding:0;cursor:pointer;" +
    "font-size:12px;line-height:14px;flex:0 0 auto;";
  refreshButton.addEventListener("pointerdown", (event) => event.stopPropagation());
  refreshButton.addEventListener("mousedown", (event) => event.stopPropagation());
  refreshButton.addEventListener("click", (event) => {
    event.stopPropagation();
    refresh(node);
  });

  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;align-items:center;gap:6px;";
  bar.append(status, refreshButton);

  const out = document.createElement("pre");
  out.style.cssText =
    `margin:0;padding:4px 6px;min-height:42px;` +
    "overflow:auto;white-space:pre-wrap;word-break:break-word;" +
    `background:${COLORS.bg};border:1px solid ${COLORS.border};` +
    "border-radius:4px;user-select:text;cursor:text;";
  out.textContent = "在 text 里写 __通配符__，这里会实时显示选中的内容。";

  const picks = document.createElement("div");
  picks.style.cssText =
    "display:flex;flex-direction:column;gap:2px;user-select:text;";

  // 结果与明细放在同一个滚动区，节点高度变化时不会被裁掉。
  const body = document.createElement("div");
  body.style.cssText =
    "display:flex;flex-direction:column;gap:4px;flex:1 1 auto;" +
    "min-height:120px;overflow:auto;";
  body.append(out, picks);

  wrap.append(bar, body);
  node.addDOMWidget("kkr_wildcard_preview", "通配符预览", wrap, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => 215,
  });

  node.__swStatus = status;
  node.__swOut = out;
  node.__swPicks = picks;

  const textWidget = findWidget(node, "text");
  if (textWidget?.inputEl) {
    textWidget.inputEl.placeholder =
      "例如：masterpiece, 1girl, __hair__, {red|blue} eyes";
    textWidget.inputEl.addEventListener("input", () => {
      schedule(node, TYPING_DEBOUNCE_MS);
    });
  }

  for (const name of HOOKED_WIDGETS) {
    const widget = findWidget(node, name);
    if (!widget) continue;
    const callback = widget.callback;
    widget.callback = function (...args) {
      const result = callback?.apply(this, args);
      if (name === "index") {
        // index 只在固定模式有意义；动 index 就自动切过去，避免预览不动。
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
    // 丢弃执行前发出的预览请求，避免它晚到后覆盖真实执行结果。
    node.__swSeq = (node.__swSeq || 0) + 1;
    try {
      node.__swAbort?.abort();
    } catch (_) {
      // 已经结束
    }
    const first = (value) => (Array.isArray(value) ? value[0] : value);
    let meta = {};
    try {
      meta = JSON.parse(first(message?.meta) ?? "{}");
    } catch (_) {
      meta = {};
    }
    const resolved = first(message?.resolved);
    if (typeof resolved === "string") {
      render(
        this,
        {
          text: resolved,
          picks: Array.isArray(meta.picks) ? meta.picks : [],
          warnings: Array.isArray(meta.warnings) ? meta.warnings : [],
          seed: meta.seed,
          mode: meta.mode,
          break_mode: meta.break_mode,
        },
        "executed"
      );
    }
    return result;
  };

  const originalConfigure = node.onConfigure;
  node.onConfigure = function () {
    const result = originalConfigure?.apply(this, arguments);
    schedule(this, 80);
    return result;
  };

  const originalRemoved = node.onRemoved;
  node.onRemoved = function () {
    if (node.__swTimer) clearTimeout(node.__swTimer);
    try {
      node.__swAbort?.abort();
    } catch (_) {
      // 已经结束
    }
    return originalRemoved?.apply(this, arguments);
  };

  const originalConnections = node.onConnectionsChange;
  node.onConnectionsChange = function () {
    const result = originalConnections?.apply(this, arguments);
    schedule(this, 0);
    return result;
  };

  if (node.size && (node.size[0] < 360 || node.size[1] < 510)) {
    node.setSize?.([Math.max(node.size[0], 360), Math.max(node.size[1], 510)]);
  }

  setTimeout(() => schedule(node, 0), 0);
}

app.registerExtension({
  name: "self.wildcard.preview",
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
