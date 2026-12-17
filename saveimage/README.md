# KKR Image Output eff. / KKR 图片输出 eff.

保存图像并在节点内显示 ComfyUI 标准预览。

## 输入

| 输入 | 说明 |
| --- | --- |
| `images` | 要处理的图像批次 |
| `filename` | 图片名字。留空时用 5 位随机代号；填写后随机代号替换为该内容 |
| `timestamp_mode` | 时间戳：不添加 / 仅年月日（YYYYMMDD）/ 仅日时分（DDHHMM） |
| `output_folder` | 保存目录。默认是 ComfyUI 根目录下的 `Image output eff.`（**只有运行保存时才创建目录**）；会记住上次实际保存的目录；相对路径基于 `ComfyUI/output`；支持绝对路径、`%VAR%` / `$VAR%` 环境变量与 `~` |
| `preview_only` | 打开后只写 `ComfyUI/temp` 并在节点内预览，**不会创建或写入 `output_folder`** |
| `save_metadata` | 打开时 PNG 写入 `prompt` 与 `workflow`；关闭时写入纯 PNG |
| `privacy` | 显示在“显示高级输入”折叠中（显示名“隐私开关”）；打开后节点画布不显示图片，文件仍保存到 `output_folder`，并保留在资产与活动任务栏中 |
| `auto_open_folder` | 显示在“显示高级输入”折叠中（显示名“自动打开文件夹”）；默认关闭，保存完成后自动打开输出文件夹 |

## 命名规则

`temp_` 是仅预览模式的标记：保存到文件夹时不带 `temp_`，只预览时带。

```text
preview_only = 关闭（保存到文件夹）
  filename 留空      -> ab3kd_00001_.png
  filename = cat     -> cat_00001_.png
  filename = cat     -> cat_00002_.png        # 同名前缀自动递增

preview_only = 打开（只写 temp）
  filename 留空      -> temp_ab3kd_00001_.png
  filename = cat     -> temp_cat_00001_.png

时间戳放在名字与编号之间：
  filename = cat, 仅年月日 -> cat_20261129_00001_.png
  filename = cat, 仅日时分 -> cat_291657_00001_.png
```

文件名中的 `<>:"/\|?*` 与控制字符会替换为 `_`；`%batch_num%`、`%year%`、`%month%`、`%day%`、`%hour%`、`%minute%`、`%second%`、`%width%`、`%height%` 由 ComfyUI 的保存路径逻辑展开。

编号在保存与仅预览之间共用：同一个名字会扫描 `ComfyUI/output` 与 `ComfyUI/temp` 两边的文件，取最大编号继续递增，不会因为切换 `preview_only` 而重置。

## 默认目录与最近保存路径

- 新节点/新工作流的 `output_folder` 初始值是 `ComfyUI 根目录/Image output eff.`。
- 拉取节点、打开工作流都不会提前创建该目录；只有实际运行保存（`preview_only` 关闭）时才创建。
- 每次实际保存后，目录会持久化到 ComfyUI 的 user 配置；重启 ComfyUI 后，新拉取的节点仍会预填上次实际使用的保存目录。
- `preview_only` 打开时只写 temp，不覆盖“最近保存路径”。

## 预览

- `preview_only = 关闭`：保存到 `output_folder`，节点内显示保存后的图像。
- `preview_only = 打开`：只写 `ComfyUI/temp`，节点内显示预览；`output_folder` 被完全忽略。

保存到 `ComfyUI/output` 之外的绝对路径时，ComfyUI 的 `/view` 无法直接读取该文件，因此节点会在 `ComfyUI/temp` 额外写一份带 `temp_` 前缀的预览副本；原图仍只保存在目标文件夹。

## 元数据

- `save_metadata = 打开`：与标准 `SaveImage` 一致，写入 `prompt` 与 `workflow`。
- `save_metadata = 关闭`：`pnginfo=None`，不写入文本块。
- 如果 ComfyUI 启动时带了 `--disable-metadata`，元数据会被全局禁用，节点开关无法覆盖。

## 隐私模式

`privacy` 只影响节点画布上的图片预览：

- 节点画布不显示图片，适合录屏 / 共享屏幕时避免图片出现在画面里。
- `ui.images` 仍然正常返回，所以 ComfyUI 的资产面板、活动 / 任务栏历史和输出文件夹都能看到图片。
- 如果同时打开 `preview_only`，图片只写入 `ComfyUI/temp`，不会出现在输出文件夹；需要输出文件夹可见时请关闭 `preview_only`。

隐私模式是显示层开关，不是加密：PNG 仍以明文保存在输出目录，ComfyUI 资产库仍会索引它。

## 打开输出文件夹

节点底部有一个按钮：

```text
[打开输出文件夹] / [Open Output Folder]
```

- 点击后在 **ComfyUI 所在机器** 上打开资源管理器。
- 优先按当前 `output_folder` 解析；外部目录尚未创建时，回退到该节点上一次实际保存的目录。
- `preview_only` 打开时，按钮打开 `ComfyUI/temp`。
- 自动打开开关在“显示高级输入”折叠里，默认关闭；开启后每次执行保存完成只打开一次。
- 隐私模式开启时不会自动打开文件夹，避免在录屏时把图片弹到屏幕上；需要时仍可手动点按钮。

这个按钮只支持本机 ComfyUI（请求来自 `127.0.0.1` / `::1`）。如果 ComfyUI 跑在另一台机器、NAS、Docker 或 WSL 里，打开的是服务器那台机器的资源管理器，而不是当前浏览器所在电脑的。
