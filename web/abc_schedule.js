// Conditioning Rebalance ABC — live step-range readout
const { app } = window.comfyAPI.app;

const NODE_TYPES = ["ConditioningRebalanceABC", "KSamplerAdvABCEfficiency"];
const MODES = {
  aba: ["a", "b", "a"],
  abc: ["a", "b", "c"],
  abac: ["a", "b", "a", "c"],
  abca: ["a", "b", "c", "a"],
};
const LABELS = { a: "主体", b: "增强", c: "细节雕琢" };
const CIRCLED = ["①", "②", "③", "④"];

function findWidget(node, name) {
  return (node.widgets || []).find((w) => w.name === name);
}

function boundaries(letters, steps, splits) {
  const n = letters.length;
  const raw = splits.slice(0, n - 1);
  const bounds = [0];
  for (let i = 0; i < raw.length; i++) {
    const lo = bounds[bounds.length - 1] + 1;
    let hi = steps - (raw.length - i);
    hi = Math.max(lo, hi);
    const v = Number(raw[i].value);
    bounds.push(Math.max(lo, Math.min(isFinite(v) ? v : 0, hi)));
  }
  bounds.push(steps);
  const out = [];
  for (let i = 0; i < n; i++) out.push([bounds[i], bounds[i + 1]]);
  return out;
}

app.registerExtension({
  name: "conditioning.rebalance.abc",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (!NODE_TYPES.includes(nodeData.name)) return;

    const originalOnCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      originalOnCreated?.apply(this, arguments);
      const node = this;

      const el = document.createElement("div");
      el.style.cssText =
        "font:11px ui-monospace,monospace;color:#cdd6e3;background:#141414;" +
        "border:1px solid #333;border-radius:4px;padding:4px 6px;line-height:1.55;" +
        "white-space:pre;user-select:text";
      node.addDOMWidget("abc_schedule", "schedule", el, {
        serialize: false,
        getMinHeight: () => 72,
      });

      const update = () => {
        const modeW = findWidget(node, "mode");
        const stepsW = findWidget(node, "steps");
        const splits = ["split1", "split2", "split3"].map((k) => findWidget(node, k));
        const letters = MODES[modeW?.value] || MODES.aba;
        const steps = Math.max(
          letters.length,
          Math.min(80, Math.max(4, Number(stepsW?.value) || 20))
        );
        const ranges = boundaries(letters, steps, splits);
        const mergeW = findWidget(node, "stage_merge");
        const mergeMode = mergeW ? mergeW.value : "progressive";
        let stack = [];
        const comps = ranges.map((_, i) => {
          const letter = letters[i];
          if (mergeMode === "own") {
            stack = [letter];
          } else {
            stack = letter === "a" || stack.length === 0 ? [letter] : stack.concat([letter]);
          }
          return stack.map((x) => x.toUpperCase()).join("+");
        });
        const lines = ranges
          .map(([s, e], i) => {
            const p1 = Math.round((s / steps) * 100);
            const p2 = Math.round((e / steps) * 100);
            const name = LABELS[letters[i]] || letters[i];
            return `${CIRCLED[i] || i + 1} ${name}  ${s}–${e}  (${p1}%–${p2}%)  [${comps[i]}]`;
          });
        el.textContent = `merge: ${mergeMode}\n` + lines.join("\n");
        node.setSize?.([node.size[0], Math.max(node.size[1], 260)]);
      };

      for (const name of ["mode", "steps", "split1", "split2", "split3", "stage_merge"]) {
        const widget = findWidget(node, name);
        if (!widget) continue;
        const cb = widget.callback;
        widget.callback = function () {
          const r = cb?.apply(this, arguments);
          update();
          return r;
        };
      }

      const originalWidgetChanged = node.onWidgetChanged;
      node.onWidgetChanged = function () {
        const r = originalWidgetChanged?.apply(this, arguments);
        update();
        return r;
      };

      const originalConfigure = node.onConfigure;
      node.onConfigure = function () {
        originalConfigure?.apply(this, arguments);
        requestAnimationFrame(update);
      };
      setTimeout(update, 0);
    };
  },
});