// 服装标签选择 —— 前端热刷新
//
// 后端在 /object_info 里给的是「上次页面加载时」的列表；
// 这里在新建节点时再拉一次最新列表，避免改完 clothing_tags.json
// 之后必须重开页面才能看到新选项。

import { app } from "../../scripts/app.js";

const CATEGORY_BY_TYPE = {
  MyClothingHat: "hat",
  MyClothingAccessory: "accessory",
  MyClothingSocks: "socks",
  MyClothingShoes: "shoes",
  MyClothingSkirt: "skirt",
  MyClothingDress: "dress",
  MyClothingGloves: "gloves",
  MyClothingTop: "top",
};

function findWidget(node, name) {
  return (node.widgets || []).find((widget) => widget.name === name);
}

async function refreshTags(node, category) {
  let tags = [];
  try {
    const response = await fetch(`/kkr/clothing/tags?category=${encodeURIComponent(category)}`);
    if (!response.ok) return;
    const data = await response.json();
    tags = Array.isArray(data?.tags) ? data.tags.filter((t) => typeof t === "string") : [];
  } catch (_) {
    return; // 拉取失败就保持节点定义里那份列表
  }
  if (!tags.length) return;

  const widget = findWidget(node, "tag");
  if (!widget) return;

  if (!widget.options) widget.options = {};
  // 原地改 values，Vue 端拿的是同一个 options 对象
  widget.options.values = tags;
  node.setDirtyCanvas?.(true, true);
}

app.registerExtension({
  name: "my.clothing.picker",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    const category = CATEGORY_BY_TYPE[nodeData.name];
    if (!category) return;

    const onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = onCreated?.apply(this, arguments);
      refreshTags(this, category);
      return result;
    };
  },
});
