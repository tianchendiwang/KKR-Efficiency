# KKR efficiency

个人自用的 ComfyUI 自定义节点包。所有节点都挂在 **`KKR efficiency`** 根分类下，
在节点选择侧边栏展开 `KKR efficiency`（或直接搜索 `kkr` / `KKR`）即可看到全部节点。

## 安装

把仓库克隆到 ComfyUI 的 `custom_nodes` 目录，然后重启 ComfyUI：

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/tianchendiwang/KKR-Efficiency.git
```

浏览器刷新（Ctrl+F5）后，节点选择侧边栏会出现 **KKR efficiency** 分组。

## 目录与功能

| 目录 | 内容 |
| --- | --- |
| `conditioning/` | 条件重平衡 v1 / ABC、KKR 采样器 Adv. ABC |
| `color/` | 色彩超级调用器、色彩迁移调度器 |
| `resolution/` | 超级分辨率选择器（宽高比 + 百万像素） |
| `posprompt/` | 结构化提示词（14 分区 / 双镜头 / 通配符；支持「空格」分隔符） |
| `string/` | 字符串连接、字符串替换（分隔符支持无/空格/换行；非空白文本保留首尾空格） |
| `wildcard/` | 通配符解析 / 下拉选择（节点内实时预览） |
| `clothing/` | 服装标签选择（8 个部件）+ 动态颜色替换 |
| `character/` | 角色选择（成熟 / 少女 / 萝莉 / 男性 / 非人类） |
| `setget/` | `KKRSetNode` / `KKRGetNode` 跨节点传值 |
| `saveimage/` | `KKRSaveImagePlus` 图片输出（预览 / 隐私开关 / 输出目录） |
| `efficiency_port/` | Efficiency Nodes 移植版（采样器、Script、XY Plot 等 30 个节点） |
| `res4lyf_samplers/` | RES4LYF 采样器与 `bong_tangent` / `beta57` 调度器（不注册节点） |
| `quickrun/` | 悬浮运行球（纯前端扩展） |
| `web/` | 所有前端脚本 |

## 节点 ID

- 通用节点保留稳定 type id（如 `SuperResolutionSelector`、`ColorSuperCaller`）。
- 文本节点 type id 为 `KKRStringJoin` / `KKRStringReplace`；旧 `MyStringJoin` /
  `MyStringReplace` 工作流已通过迁移脚本同步更新。
- 结构化提示词的 type id 为 `KKRPromptComposer`，显示名为 `KKR 结构化提示词`。
- Efficiency 移植版统一使用 `KKR efficiency ...` 前缀。
- Set / Get 为 `KKRSetNode` / `KKRGetNode`；图片输出为 `KKRSaveImagePlus`。

## 许可与致谢

本仓库包含从 [efficiency-nodes-comfyui](https://github.com/jags111/efficiency-nodes-comfyui)
（GPL-3.0）和 [RES4LYF](https://github.com/ClownsharkBatwing/RES4LYF)（MIT）
移植/改写的代码，详见 `THIRD_PARTY_NOTICES.md`。由于包含 GPL-3.0 代码，
本仓库整体按 GPL-3.0 发布，见 `LICENSE`。
