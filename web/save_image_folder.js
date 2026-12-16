// KKR Image Output — 节点底部按钮：在 ComfyUI 所在机器上打开输出文件夹。

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_TYPE = "KKRSaveImagePlus";

function isChinese() {
  try {
    const locale = app?.ui?.settings?.getSettingValue?.("Comfy.Locale");
    if (typeof locale === "string" && locale) {
      return locale.toLowerCase().startsWith("zh");
    }
  } catch (_) {
    // 设置接口不可用时退回浏览器语言
  }
  return String(navigator.language || "").toLowerCase().startsWith("zh");
}

function findWidget(node, name) {
  return (node.widgets || []).find((widget) => widget.name === name);
}

function showMessage(message) {
  try {
    const text = document.createElement("div");
    text.textContent = String(message);
    app.ui.dialog.show(text);
  } catch (_) {
    console.warn("[KKR efficiency/ImageOutput]", message);
  }
}

async function openOutputFolder(node, button) {
  if (button) button.disabled = true;
  try {
    const folderWidget = findWidget(node, "output_folder");
    const previewWidget = findWidget(node, "preview_only");
    const response = await api.fetchApi("/kkr/saveimage/open-folder", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-KKR-Action": "open-folder",
      },
      body: JSON.stringify({
        node_id: String(node.id),
        folder: folderWidget?.value ?? "",
        preview_only: !!previewWidget?.value,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      showMessage(
        data.error ||
          (isChinese() ? "打开输出文件夹失败。" : "Failed to open output folder."),
      );
    }
  } catch (error) {
    showMessage(
      isChinese()
        ? `打开输出文件夹失败：${error?.message ?? error}`
        : `Failed to open output folder: ${error?.message ?? error}`,
    );
  } finally {
    if (button) button.disabled = false;
  }
}

function setupButton(node) {
  const label = isChinese() ? "打开输出文件夹" : "Open Output Folder";
  let busy = false;
  const button = node.addWidget("button", label, null, () => {
    if (busy) return;
    busy = true;
    void openOutputFolder(node, button).finally(() => {
      busy = false;
    });
  });
  button.serialize = false;
  button.options = { ...(button.options || {}), serialize: false };
}

app.registerExtension({
  name: "KKR.SaveImageFolder",
  nodeCreated(node) {
    const type = node.comfyClass ?? node.constructor?.comfyClass ?? node.type;
    if (type !== NODE_TYPE) return;
    setupButton(node);
  },
});
