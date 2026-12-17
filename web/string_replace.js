// 字符串替换（动态分组）—— 前端部分
//
// 后端声明了 text + find1..12 / replace1..12 共 25 个槽位；
// 新节点只显示 text + 第 1 组，碰到第 N 组就补出第 N+1 组（最多 12 组），
// 尾部整组都没连时再收回去。

import { app } from "../../scripts/app.js";

const NODE_TYPE = "KKRStringReplace";
const MAX_GROUPS = 12;
const MIN_GROUPS = 1;
const GROUP_PATTERN = /^(find|replace)(\d+)$/;
const INPUT_TYPE = 1;
// ComfyUI frontend SlotShape.HollowCircle；可选输入端口用空心圆并参与连线吸附
const OPTIONAL_SHAPE = 7;

function slotGroup(name) {
  const match = GROUP_PATTERN.exec(name || "");
  return match ? Number(match[2]) : 0;
}

function labelPrefix(node, kind) {
  // 沿用后端 find1/replace1 已本地化的前缀（如「查找 1」→「查找」）
  const sample = (node.inputs || []).find((input) => input?.name === `${kind}1`);
  const template = sample?.localized_name || sample?.label || (kind === "find" ? "查找 1" : "替换 1");
  return template.replace(/\s*\d+\s*$/, "");
}

function normalizeInputMeta(node, name, label) {
  const input = (node.inputs || []).find((item) => item?.name === name);
  if (!input) return null;
  if (!input.localized_name) input.localized_name = label;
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
    // 尺寸只是观感，失败不影响功能
  }
}

function reflow(node, prune) {
  if (!Array.isArray(node.inputs)) return;

  let maxUsed = 0;
  for (const input of node.inputs) {
    const group = slotGroup(input?.name);
    if (group > 0 && input.link != null) maxUsed = Math.max(maxUsed, group);
  }

  // 只要当前组被碰过，就留出下一组
  const target = Math.min(MAX_GROUPS, Math.max(MIN_GROUPS, maxUsed + 1));
  const prefixes = {
    find: labelPrefix(node, "find"),
    replace: labelPrefix(node, "replace"),
  };

  for (let group = 1; group <= target; group += 1) {
    for (const kind of ["find", "replace"]) {
      const name = `${kind}${group}`;
      const label = `${prefixes[kind]} ${group}`;
      let input = normalizeInputMeta(node, name, label);
      if (!input) {
        input = node.addInput(name, "STRING", {
          shape: OPTIONAL_SHAPE,
          localized_name: label,
        });
        normalizeInputMeta(node, name, label);
      }
    }
  }

  if (prune) {
    // 倒序删；target 之后的槽位必然未连接，删掉不会断线
    for (let i = node.inputs.length - 1; i >= 0; i -= 1) {
      if (slotGroup(node.inputs[i]?.name) > target) node.removeInput(i);
    }
  }

  resize(node);
}

app.registerExtension({
  name: "kkr.string.replace",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_TYPE) return;

    const onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = onCreated?.apply(this, arguments);
      reflow(this, true);
      return result;
    };

    const onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const result = onConfigure?.apply(this, arguments);
      // 载入工作流时连线在 configure 之后才恢复，延后一拍再整理
      setTimeout(() => reflow(this, true), 100);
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
