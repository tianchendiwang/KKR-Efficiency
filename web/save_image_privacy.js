// KKR Image Output — 隐私模式：隐藏节点画布上的图片预览。
//
// 输出仍然照常返回 ui.images，所以服务端资产注册、活动/任务栏历史和
// 输出文件夹都不受影响；这里只处理节点自身的前端预览。

import { app } from "../../scripts/app.js";

const NODE_TYPE = "KKRSaveImagePlus";
const PREVIEW_WIDGETS = new Set([
  "$$canvas-image-preview",
  "$$comfy_animation_preview",
]);

function findWidget(node, name) {
  return (node.widgets || []).find((widget) => widget.name === name);
}

function privacyOn(node) {
  return !!findWidget(node, "privacy")?.value;
}

function removePreviewWidgets(node) {
  if (!Array.isArray(node.widgets)) return;
  for (let i = node.widgets.length - 1; i >= 0; i--) {
    const widget = node.widgets[i];
    if (!PREVIEW_WIDGETS.has(widget?.name)) continue;
    try {
      widget.onRemove?.();
    } catch (_) {
      // 预览控件清理失败不影响隐藏图片本身
    }
    node.widgets.splice(i, 1);
  }
}

function hideNodePreview(node) {
  node.hideOutputImages = true;
  if (node.imgs?.length) node.imgs = undefined;
  removePreviewWidgets(node);
  node.setDirtyCanvas?.(true, true);
}

function showNodePreview(node) {
  node.hideOutputImages = false;
  // 清掉旧的预览状态，让核心从 nodeOutputs 重新加载图片。
  if (!node.imgs?.length) {
    node.images = undefined;
    node.preview = undefined;
  }
  node.setDirtyCanvas?.(true, true);
}

function applyPrivacy(node) {
  if (privacyOn(node)) hideNodePreview(node);
  else showNodePreview(node);
}

function applyOutputPrivacy(node, output) {
  const flagged =
    Array.isArray(output?.images) &&
    output.images.some((image) => image?.kkr_privacy);
  if (flagged || privacyOn(node)) hideNodePreview(node);
  else showNodePreview(node);
}

function setupNode(node) {
  const widget = findWidget(node, "privacy");
  if (widget) {
    const originalCallback = widget.callback;
    widget.callback = function (...args) {
      const result = originalCallback?.apply(this, args);
      applyPrivacy(node);
      return result;
    };
  }

  applyPrivacy(node);

  const originalExecuted = node.onExecuted;
  node.onExecuted = function (output) {
    const result = originalExecuted?.apply(this, arguments);
    applyOutputPrivacy(node, output);
    return result;
  };
}

app.registerExtension({
  name: "KKR.SaveImagePrivacy",

  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_TYPE) return;

    const originalDraw = nodeType.prototype.onDrawBackground;
    nodeType.prototype.onDrawBackground = function (...args) {
      // 工作流恢复输出时也可能绕过 onExecuted，这里兜底清掉画布图片。
      if (this.hideOutputImages && this.imgs?.length) {
        this.imgs = undefined;
        removePreviewWidgets(this);
      }
      return originalDraw?.apply(this, args);
    };
  },

  nodeCreated(node) {
    const type = node.comfyClass ?? node.constructor?.comfyClass ?? node.type;
    if (type !== NODE_TYPE) return;
    setupNode(node);
  },
});
