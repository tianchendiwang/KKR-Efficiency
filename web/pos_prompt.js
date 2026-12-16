// POS Prompt Composer / POS-PromptV2 - 前端扩展（ComfyUI 2.0 兼容）
const { app } = window.comfyAPI.app;

const NODE_TYPES = new Set(["POSPromptComposer", "POSPromptComposerV2"]);

const SLOTS = [
  ["quality", "质量"],
  ["style", "画风"],
  ["material", "材质描写"],
  ["char_name", "角色名字"],
  ["body", "身体"],
  ["clothing", "穿着"],
  ["clothing2", "穿着2"],
  ["pose", "姿势"],
  ["camera", "镜头/视角"],
  ["camera2", "镜头2"],
  ["scene", "场景"],
  ["man", "男人"],
  ["nsfw", "NSFW"],
  ["cum", "CUM"],
];
const SLOT_KEYS = SLOTS.map((s) => s[0]);

const MODES = [
  ["random", "随机"],
  ["fixed", "固定"],
  ["increment", "递增"],
  ["decrement", "递减"],
];

function findWidget(node, name) {
  return (node.widgets || []).find((w) => w.name === name);
}

function hideWidget(widget) {
  if (!widget) return;
  widget.hidden = true;
  widget.computeSize = () => [0, -4];
  widget.serialize = true;
}

function showWidget(widget) {
  if (!widget) return;
  widget.hidden = false;
  delete widget.computeSize;
}

function parseJSON(value, fallback) {
  try {
    const parsed = JSON.parse(value ?? "");
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

function ensureStyle() {
  if (document.getElementById("pos-prompt-style")) return;
  const style = document.createElement("style");
  style.id = "pos-prompt-style";
  style.textContent = `
    .pp-wrap{display:flex;flex-direction:column;gap:5px;min-height:380px;color:#d7d7d7;font:11px sans-serif;padding:2px;user-select:none}
    .pp-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:700;color:#e8e8e8}
    .pp-hint{color:#9a9a9a;font-weight:400}
    .pp-btn{background:#303030;color:#ddd;border:1px solid #555;border-radius:3px;padding:0 6px;font-size:10px;cursor:pointer}
    .pp-btn:hover{border-color:#999;color:#fff}
    .pp-view{display:flex;flex-direction:column;gap:4px;background:#202830;border:1px solid #3a4652;border-radius:4px;padding:4px 6px}
    .pp-view-row{display:flex;align-items:center;gap:6px}
    .pp-view-label{color:#b8c7d9;width:64px;flex:none}
    .pp-preset-sel{flex:1;min-width:0;background:#262626;color:#eee;border:1px solid #444;border-radius:3px;font-size:10px;padding:1px 2px}
    .pp-preset-sel:disabled{color:#777}
    .pp-table{display:flex;flex-direction:column;gap:2px;border:1px solid #333;border-radius:4px;padding:3px;background:#1d1d1d}
    .pp-row{display:grid;grid-template-columns:18px 22px 66px 1fr 62px 42px;gap:4px;align-items:center}
    .pp-row-head{color:#9a9a9a;font-size:10px;border-bottom:1px solid #333;padding-bottom:2px}
    .pp-handle{color:#777;cursor:grab;text-align:center;font-size:12px}
    .pp-row.pp-drag{opacity:.5}
    .pp-col{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .pp-cb{accent-color:#63c74d;width:14px;height:14px;cursor:pointer;justify-self:center}
    .pp-label{color:#e6e6e6}
    .pp-row.pp-off .pp-label{color:#777;text-decoration:line-through}
    .pp-row.pp-off .pp-wc,.pp-row.pp-off .pp-mode,.pp-row.pp-off .pp-idx{opacity:.45}
    .pp-select{width:100%;background:#262626;color:#eee;border:1px solid #444;border-radius:3px;font-size:10px;padding:1px 2px}
    .pp-num{width:100%;background:#262626;color:#eee;border:1px solid #444;border-radius:3px;font-size:10px;padding:1px 2px;box-sizing:border-box}
    .pp-num:disabled,.pp-select:disabled{color:#777}
    .pp-preview-title{color:#9a9a9a;font-size:10px}
    .pp-preview{margin:0;max-height:110px;overflow:auto;background:#141414;border:1px solid #333;border-radius:3px;padding:4px 6px;color:#cfe3cf;font:10px/1.5 monospace;white-space:pre-wrap;word-break:break-all;user-select:text}
    .pp-foot{color:#8a8a8a;font-size:10px}
  `;
  document.head.appendChild(style);
}

function createRow(slotKey, slotLabel, state, cfg, wildcardList, onChange) {
  const row = document.createElement("div");
  row.className = "pp-row";

  const handle = document.createElement("span");
  handle.className = "pp-handle";
  handle.textContent = "⠿";
  handle.draggable = true;
  handle.title = "拖拽调整分区拼接顺序";

  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.className = "pp-cb";
  cb.checked = state.enabled[slotKey] !== false;
  cb.title = "勾选 = 启用该输入端口";

  const label = document.createElement("span");
  label.className = "pp-col pp-label";
  label.textContent = slotLabel;

  const sel = document.createElement("select");
  sel.className = "pp-select pp-wc";
  sel.title = "为该分区绑定通配符（models/wildcards 下的 .txt）";
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = "(无)";
  sel.appendChild(noneOpt);
  for (const key of wildcardList) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = key;
    sel.appendChild(opt);
  }

  const modeSel = document.createElement("select");
  modeSel.className = "pp-select pp-mode";
  for (const [value, text] of MODES) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = text;
    modeSel.appendChild(opt);
  }

  const idx = document.createElement("input");
  idx.type = "number";
  idx.className = "pp-num pp-idx";
  idx.min = "0";
  idx.step = "1";
  idx.value = "0";
  idx.title = "固定模式下的行号（从 0 开始）";

  const cur = cfg[slotKey] || {};
  sel.value = cur.file || "";
  modeSel.value = cur.mode || "random";
  idx.value = String(cur.index ?? 0);
  idx.disabled = modeSel.value !== "fixed";

  function refresh() {
    row.classList.toggle("pp-off", !cb.checked);
    sel.disabled = !cb.checked;
    modeSel.disabled = !cb.checked;
    idx.disabled = !cb.checked || modeSel.value !== "fixed";
  }

  cb.addEventListener("change", () => {
    state.enabled[slotKey] = cb.checked;
    refresh();
    onChange();
  });
  sel.addEventListener("change", () => {
    if (sel.value) {
      cfg[slotKey] = { file: sel.value, mode: modeSel.value, index: Number(idx.value) || 0 };
    } else {
      delete cfg[slotKey];
    }
    onChange();
  });
  modeSel.addEventListener("change", () => {
    idx.disabled = modeSel.value !== "fixed";
    if (cfg[slotKey]) cfg[slotKey].mode = modeSel.value;
    onChange();
  });
  idx.addEventListener("change", () => {
    if (cfg[slotKey]) cfg[slotKey].index = Number(idx.value) || 0;
    onChange();
  });

  row.append(handle, cb, label, sel, modeSel, idx);
  refresh();
  return { row, refresh, setEnabled: (v) => { cb.checked = v; refresh(); } };
}

app.registerExtension({
  name: "pos.prompt.composer",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (!NODE_TYPES.has(nodeData.name)) return;
    const isV2 = nodeData.name === "POSPromptComposerV2";

    const originalOnCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      originalOnCreated?.apply(this, arguments);

      const node = this;
      ensureStyle();

      // ---------- 版本相关控件 ----------
      // 镜头键 -> { mode 控件, preset 载体, strength 控件, 端口名 }
      const camKeys = isV2 ? ["camera", "camera2"] : ["camera"];
      const modeWidgets = {};
      const presetWidgets = {};
      const strengthWidgets = {};
      for (const k of camKeys) {
        modeWidgets[k] = findWidget(node, isV2 ? `${k}_mode` : "view_mode");
        presetWidgets[k] = findWidget(node, isV2 ? `${k}_preset` : "view_preset");
        strengthWidgets[k] = findWidget(node, isV2 ? `${k}_strength` : "view_strength");
      }

      const statesWidget = findWidget(node, "slot_states");
      const wcWidget = findWidget(node, "wildcard_config");
      const orderWidget = findWidget(node, "slot_order");
      const separatorWidget = findWidget(node, "separator");
      const separatorCustomWidget = findWidget(node, "separator_custom");

      for (const w of [statesWidget, wcWidget, orderWidget, separatorCustomWidget]) {
        hideWidget(w);
      }
      for (const k of camKeys) {
        hideWidget(presetWidgets[k]);
      }

      const state = { enabled: parseJSON(statesWidget?.value, {}) };
      const cfg = parseJSON(wcWidget?.value, {});
      const parsedOrder = parseJSON(orderWidget?.value, null);
      state.order = Array.isArray(parsedOrder)
        ? parsedOrder.filter((k) => SLOT_KEYS.includes(k))
        : [];
      for (const k of SLOT_KEYS) {
        if (!state.order.includes(k)) state.order.push(k);
      }

      const markDirty = () => app.graph?.setDirtyCanvas?.(true, true);

      function syncWidgets() {
        if (statesWidget) statesWidget.value = JSON.stringify(state.enabled);
        if (wcWidget) wcWidget.value = JSON.stringify(cfg);
        if (orderWidget) orderWidget.value = JSON.stringify(state.order);
        markDirty();
      }

      // ---------- 底部面板 ----------
      const wrap = document.createElement("div");
      wrap.className = "pp-wrap";

      const head = document.createElement("div");
      head.className = "pp-head";
      const headTitle = document.createElement("span");
      headTitle.textContent = "分区开关 + 通配符配置";
      const hint = document.createElement("span");
      hint.className = "pp-hint";
      hint.textContent = "(⠿ 拖拽排序 · 取消勾选 = 停用端口)";
      const allOn = document.createElement("button");
      allOn.className = "pp-btn";
      allOn.textContent = "全开";
      const allOff = document.createElement("button");
      allOff.className = "pp-btn";
      allOff.textContent = "全关";
      head.append(headTitle, hint, allOn, allOff);

      // 视角预设区：每行 = 一个镜头
      const viewSection = document.createElement("div");
      viewSection.className = "pp-view";
      const camLabels = { camera: "镜头/视角", camera2: "镜头2" };
      const presetSelects = {};
      for (const k of camKeys) {
        const rowEl = document.createElement("div");
        rowEl.className = "pp-view-row";
        const labelEl = document.createElement("span");
        labelEl.className = "pp-view-label";
        labelEl.textContent = camLabels[k];
        const sel = document.createElement("select");
        sel.className = "pp-preset-sel";
        rowEl.append(labelEl, sel);
        viewSection.appendChild(rowEl);
        presetSelects[k] = sel;
      }
      const refreshPresets = document.createElement("button");
      refreshPresets.className = "pp-btn";
      refreshPresets.textContent = "刷新预设";
      refreshPresets.title = "重新读取 view_presets.txt";
      const refreshRow = document.createElement("div");
      refreshRow.className = "pp-view-row";
      refreshRow.style.justifyContent = "flex-end";
      refreshRow.appendChild(refreshPresets);
      viewSection.appendChild(refreshRow);

      const table = document.createElement("div");
      table.className = "pp-table";
      const headRow = document.createElement("div");
      headRow.className = "pp-row pp-row-head";
      for (const text of ["", "开", "分区", "通配符", "模式", "序号"]) {
        const span = document.createElement("span");
        span.className = "pp-col";
        span.textContent = text;
        headRow.appendChild(span);
      }
      table.appendChild(headRow);

      const rows = new Map();
      for (const [key, label] of SLOTS) {
        const item = createRow(key, label, state, cfg, [], () => {
          syncWidgets();
        });
        rows.set(key, item);
        table.appendChild(item.row);
      }

      function refreshAll() {
        for (const [key, item] of rows) {
          const enabled = state.enabled[key] !== false;
          item.setEnabled(enabled);
          const row = item.row;
          row.querySelector(".pp-wc").value = cfg[key]?.file || "";
          row.querySelector(".pp-mode").value = cfg[key]?.mode || "random";
          row.querySelector(".pp-idx").value = String(cfg[key]?.index ?? 0);
        }
      }

      function renderRows() {
        for (const key of state.order) {
          const item = rows.get(key);
          if (item) table.appendChild(item.row);
        }
        refreshAll();
      }

      function reorder(fromKey, toKey) {
        const fromIdx = state.order.indexOf(fromKey);
        const toIdx = state.order.indexOf(toKey);
        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
        state.order.splice(fromIdx, 1);
        state.order.splice(toIdx, 0, fromKey);
        renderRows();
        syncWidgets();
      }

      for (const [key, item] of rows) {
        const handle = item.row.querySelector(".pp-handle");
        handle.addEventListener("dragstart", (e) => {
          e.dataTransfer.setData("text/plain", key);
          e.dataTransfer.effectAllowed = "move";
          item.row.classList.add("pp-drag");
        });
        handle.addEventListener("dragend", () => item.row.classList.remove("pp-drag"));
        item.row.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        });
        item.row.addEventListener("drop", (e) => {
          e.preventDefault();
          const fromKey = e.dataTransfer.getData("text/plain");
          if (fromKey && fromKey !== key) reorder(fromKey, key);
        });
      }

      // ---------- 镜头模式：外部输入 / 内置预设 ----------
      function inputIndexOf(slotKey) {
        return (node.inputs || []).findIndex((i) => i.name === slotKey);
      }

      function syncCameraModes() {
        for (const k of camKeys) {
          const builtin = modeWidgets[k]?.value === "内置预设";
          if (strengthWidgets[k]) {
            if (builtin) showWidget(strengthWidgets[k]);
            else hideWidget(strengthWidgets[k]);
          }
          const sel = presetSelects[k];
          if (sel) {
            sel.disabled = !builtin;
            sel.style.opacity = builtin ? "" : "0.45";
          }
          const ci = inputIndexOf(k);
          if (ci >= 0 && node.inputs[ci]) {
            if (builtin) node.inputs[ci].color = "#666";
            else delete node.inputs[ci].color;
          }
        }
        node.setSize?.([node.size[0], node.size[1]]);
      }
      for (const k of camKeys) {
        if (modeWidgets[k]) {
          modeWidgets[k].callback = () => {
            syncCameraModes();
            markDirty();
          };
        }
      }
      if (separatorWidget) {
        separatorWidget.callback = () => {
          const custom = separatorWidget.value === "自定义";
          if (custom) showWidget(separatorCustomWidget);
          else hideWidget(separatorCustomWidget);
          node.setSize?.([node.size[0], node.size[1]]);
          markDirty();
        };
      }

      // ---------- 输出预览 ----------
      const previewTitle = document.createElement("div");
      previewTitle.className = "pp-preview-title";
      previewTitle.textContent = "输出预览";
      const preview = document.createElement("pre");
      preview.className = "pp-preview";
      preview.textContent = "（执行后显示拼接结果）";

      const foot = document.createElement("div");
      foot.className = "pp-foot";
      foot.textContent =
        "通配符目录: models/wildcards（另支持本节点 wildcards/ 目录）· 固定=序号行 · 随机=每次随机 · 递增/递减=按执行次数+seed 取行";

      wrap.append(head, viewSection, table, previewTitle, preview, foot);

      node.addDOMWidget("pos_prompt_config", "POS Config", wrap, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => 400,
      });
      node.resizable = true;
      if (node.size[0] < 420 || node.size[1] < 820) {
        node.setSize([Math.max(node.size[0], 420), Math.max(node.size[1], 820)]);
      }

      allOn.addEventListener("click", () => {
        for (const [key] of rows) state.enabled[key] = true;
        refreshAll();
        syncWidgets();
      });
      allOff.addEventListener("click", () => {
        for (const [key] of rows) state.enabled[key] = false;
        refreshAll();
        syncWidgets();
      });

      // ---------- 后端数据：通配符 + 视角预设（带分类） ----------
      let presets = [];

      function applyWildcardOptions(list) {
        for (const [key] of rows) {
          const sel = rows.get(key).row.querySelector(".pp-wc");
          sel.innerHTML = "";
          const noneOpt = document.createElement("option");
          noneOpt.value = "";
          noneOpt.textContent = "(无)";
          sel.appendChild(noneOpt);
          for (const wkey of list) {
            const opt = document.createElement("option");
            opt.value = wkey;
            opt.textContent = wkey;
            sel.appendChild(opt);
          }
          sel.value = cfg[key]?.file || "";
        }
      }

      function buildPresetOptions(sel, list) {
        sel.innerHTML = "";
        const none = document.createElement("option");
        none.value = "—";
        none.textContent = "— 不使用 —";
        sel.appendChild(none);
        if (!isV2) {
          for (const p of list) {
            const opt = document.createElement("option");
            opt.value = p.name;
            opt.textContent = `${p.name} · ${p.tags} · ${p.strength}`;
            sel.appendChild(opt);
          }
          return;
        }
        // V2：按分类分组（保持文件里出现的顺序）
        const catOrder = [];
        const byCat = new Map();
        for (const p of list) {
          const c = p.category || "默认";
          if (!byCat.has(c)) {
            byCat.set(c, []);
            catOrder.push(c);
          }
          byCat.get(c).push(p);
        }
        for (const c of catOrder) {
          const og = document.createElement("optgroup");
          og.label = c;
          for (const p of byCat.get(c)) {
            const opt = document.createElement("option");
            opt.value = p.name;
            opt.textContent = `${p.name} · ${p.tags} · ${p.strength}`;
            og.appendChild(opt);
          }
          sel.appendChild(og);
        }
      }

      function applyPresetList(list) {
        presets = list;
        for (const k of camKeys) {
          const sel = presetSelects[k];
          buildPresetOptions(sel, list);
          const cur = presetWidgets[k]?.value;
          sel.value = cur && list.some((p) => p.name === cur) ? cur : "—";
        }
      }

      function loadBackendData() {
        return fetch("/kkr/prompt/wildcards")
          .then((r) => r.json())
          .then((data) => {
            applyWildcardOptions(Array.isArray(data?.wildcards) ? data.wildcards : []);
            applyPresetList(Array.isArray(data?.presets) ? data.presets : []);
            refreshAll();
            markDirty();
          })
          .catch(() => {});
      }

      refreshPresets.addEventListener("click", () => {
        refreshPresets.disabled = true;
        loadBackendData().finally(() => {
          refreshPresets.disabled = false;
        });
      });

      for (const k of camKeys) {
        presetSelects[k].addEventListener("change", () => {
          const sel = presetSelects[k];
          if (presetWidgets[k]) presetWidgets[k].value = sel.value;
          const p = presets.find((x) => x.name === sel.value);
          if (p && strengthWidgets[k]) strengthWidgets[k].value = p.strength;
          markDirty();
        });
      }

      // ---------- 执行后回填预览 ----------
      node.onExecuted = function (message) {
        const text = message?.text ?? "";
        preview.textContent = text ? String(text) : "（该次输出为空）";
      };

      // ---------- 输入端口开关指示点 ----------
      node.onDrawForeground = function (ctx) {
        for (let i = 0; i < (node.inputs || []).length; i++) {
          const input = node.inputs[i];
          if (!input) continue;
          const enabled = state.enabled[input.name] !== false;
          try {
            const pos = node.getInputPos(i);
            if (!pos) continue;
            ctx.save();
            ctx.beginPath();
            ctx.arc(node.size[0] - 12, pos[1], 4, 0, Math.PI * 2);
            ctx.fillStyle = enabled ? "#63c74d" : "#666";
            ctx.fill();
            ctx.strokeStyle = "#111";
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          } catch (_) {}
        }
      };

      // ---------- 载入工作流后恢复 ----------
      const originalConfigure = node.onConfigure;
      node.onConfigure = function () {
        originalConfigure?.apply(this, arguments);
        state.enabled = parseJSON(statesWidget?.value, state.enabled);
        for (const k of Object.keys(cfg)) delete cfg[k];
        Object.assign(cfg, parseJSON(wcWidget?.value, {}));
        const restoredOrder = parseJSON(orderWidget?.value, null);
        if (Array.isArray(restoredOrder)) {
          state.order = restoredOrder.filter((k) => SLOT_KEYS.includes(k));
          for (const k of SLOT_KEYS) {
            if (!state.order.includes(k)) state.order.push(k);
          }
        }
        for (const k of camKeys) {
          const sel = presetSelects[k];
          const cur = presetWidgets[k]?.value;
          sel.value = cur && presets.some((p) => p.name === cur) ? cur : "—";
        }
        renderRows();
        syncCameraModes();
      };

      syncCameraModes();
      refreshAll();
      loadBackendData();
      requestAnimationFrame(syncCameraModes);
    };
  },
});
