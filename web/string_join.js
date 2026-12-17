// 字符串连接（动态输入）—— 前端部分
//
// 后端已经把 a..l 共 12 个 STRING 槽位都声明好了，但新节点只显示 a、b；
// 每次连接变化后，按「已连接的最大序号 + 1」补齐槽位，并把多余的尾部槽位删掉，
// 所以连接数会随使用自动增长（2～12），不会一上来就摆 12 个空接口。

import { app } from "../../scripts/app.js";

const NODE_TYPE = "KKRStringJoin";
const SLOT_KEYS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
const MIN_SLOTS = 2;
const MAX_SLOTS = SLOT_KEYS.length;
const INPUT_TYPE = 1;
// ComfyUI frontend SlotShape.HollowCircle；可选输入端口用空心圆并参与连线吸附
const OPTIONAL_SHAPE = 7;

function findWidget(node, name) {
  return (node.widgets || []).find((widget) => widget.name === name);
}

function slotIndex(name) {
  return SLOT_KEYS.indexOf(name);
}

function slotLabel(node, key) {
  // 沿用后端 a/b 已本地化的前缀（如「输入 A」→「输入 」），生成 c..l 的同款标签
  const sample = (node.inputs || []).find((input) => slotIndex(input?.name) === 0);
  const template = sample?.localized_name || sample?.label || "输入 A";
  const prefix = template.replace(/[A-Za-z]\s*$/, "");
  return `${prefix}${key.toUpperCase()}`;
}

function normalizeSlotMeta(node, name) {
  const input = (node.inputs || []).find((item) => item?.name === name);
  if (!input) return null;
  if (!input.localized_name) input.localized_name = slotLabel(node, name);
  if (input.shape == null) input.shape = OPTIONAL_SHAPE;
  return input;
}

function resize(node) {
  try {
    const size = node.computeSize?.();
    if (size && node.size && size[1] !== node.size[1]) {
      node.setSize?.([node.size[0], size[1]]);
    }
  } catch (_) {
    // 尺寸只是观感问题，失败不影响功能
  }
}

function reflow(node, prune) {
  if (!Array.isArray(node.inputs)) return;

  let maxUsed = 0;
  for (const input of node.inputs) {
    const index = slotIndex(input?.name);
    if (index >= 0 && input.link != null) {
      maxUsed = Math.max(maxUsed, index + 1);
    }
  }

  // 永远留一个空槽给下一次连接；连满 12 个后不再增加
  const target = Math.min(MAX_SLOTS, Math.max(MIN_SLOTS, maxUsed + 1));

  for (let i = 0; i < target; i += 1) {
    const name = SLOT_KEYS[i];
    let input = normalizeSlotMeta(node, name);
    if (!input) {
      input = node.addInput(name, "STRING", {
        shape: OPTIONAL_SHAPE,
        localized_name: slotLabel(node, name),
      });
      normalizeSlotMeta(node, name);
    }
  }

  if (prune) {
    // 倒序删除，索引不会因前面的元素被删而错位；
    // target 之后必然都是未连接的槽位，删掉不会断开任何连线
    for (let i = node.inputs.length - 1; i >= 0; i -= 1) {
      if (slotIndex(node.inputs[i]?.name) >= target) node.removeInput(i);
    }
  }

  resize(node);
}

function syncCustomSeparator(node) {
  const separator = findWidget(node, "separator");
  const custom = findWidget(node, "separator_custom");
  if (!separator || !custom) return;

  const show = separator.value === "自定义";
  if (show) {
    custom.hidden = false;
    if (custom._mjSizeOverride) {
      delete custom.computeSize;
      custom._mjSizeOverride = false;
    }
  } else {
    custom.hidden = true;
    if (!custom._mjSizeOverride) {
      custom.computeSize = () => [0, -4];
      custom._mjSizeOverride = true;
    }
  }
  resize(node);
}

function hookWidget(node, name, after) {
  const widget = findWidget(node, name);
  if (!widget || widget._mjHooked) return;
  widget._mjHooked = true;
  const original = widget.callback;
  widget.callback = function (...args) {
    const result = original?.apply(this, args);
    after();
    return result;
  };
}

function setup(node) {
  reflow(node, true);
  syncCustomSeparator(node);

  hookWidget(node, "separator", () => syncCustomSeparator(node));

  if (!node._mjWidgetChanged) {
    node._mjWidgetChanged = true;
    const original = node.onWidgetChanged;
    node.onWidgetChanged = function () {
      const result = original?.apply(this, arguments);
      syncCustomSeparator(this);
      return result;
    };
  }
}

app.registerExtension({
  name: "kkr.string.join",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_TYPE) return;

    const onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = onCreated?.apply(this, arguments);
      setup(this);
      return result;
    };

    const onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const result = onConfigure?.apply(this, arguments);
      // 载入工作流时连线是在 configure 之后逐条恢复的，
      // 晚一拍再整理，避免把马上要接上线的槽位当成多余槽位删掉
      setTimeout(() => {
        reflow(this, true);
        syncCustomSeparator(this);
      }, 100);
      return result;
    };

    const onConnectionsChange = nodeType.prototype.onConnectionsChange;
    nodeType.prototype.onConnectionsChange = function (type) {
      const result = onConnectionsChange?.apply(this, arguments);
      const inputType = window.LiteGraph?.INPUT ?? INPUT_TYPE;
      if (type === inputType) reflow(this, true);
      return result;
    };
  },
});
