# KKR 通配符解析

节点类型：`KKRWildcard`  
菜单位置：`KKR efficiency/文本` → **KKR 通配符解析**

输入一段带通配符的文本，输出展开后的 `STRING`；节点内部会实时显示当前选中的行、
行号、总数和来源文件，不需要等执行完再去看下游的文本输出。

## 两个节点

| 节点 | 类型 | 适合 |
| --- | --- | --- |
| **KKR 通配符解析** | `KKRWildcard` | 需要手写 `__名字__`、拼接多个通配符或模板文本 |
| **KKR 通配符选择** | `KKRWildcardPicker` | 只想从下拉框选文件、直接输出一行（推荐） |

`KKR 通配符选择` 的面板包含筛选框、文件下拉框、刷新按钮和实时预览。
下拉框是原生 HTML `<select>`，字号使用 `rem` 并乘以画布缩放系数，所以浏览器放大和
ComfyUI 画布缩放都会让字体一起变大。

### KKR 通配符选择

| 输入 | 说明 |
| --- | --- |
| `wildcard_file` | 由下拉框维护的隐藏字段，工作流会保存选择 |
| `mode` / `seed` / `index` | 与解析节点一致 |
| `break_mode` | 关闭 / 保留 / 末尾追加 |

输出 `text` 是选中的整行，`picks` 是文件、行号和总行数。需要多个通配符时，放多个
选择节点，再用 **KKR 字符串连接** 合并。

### 逐行预览

`index` 只在「固定」模式下决定选哪一行。为了避免改了 index 预览不动：

- 改动 `index`（或点面板里的 `◀` / `▶`）会自动把模式切到「固定」；
- 面板显示 `第 N / 共 M 行`，可以直接逐行浏览整个文件；
- `◀` / `▶` 到头会停在第一行 / 最后一行，不会越界；
- 随机模式下 index 不参与，切回随机即可继续抽卡。

## 输入 / 输出

| 名称 | 说明 |
| --- | --- |
| `text` | 通配符文本，支持多行 |
| `mode` | 随机 / 固定 / 递增 / 递减 |
| `seed` | 随机与递增/递减使用；固定模式忽略 |
| `index` | 固定模式的行号，从 0 开始 |
| `break_mode` | 关闭 / 保留 / 末尾追加；控制输出里的 `BREAK` 分隔符 |
| `text`（输出） | 展开后的字符串，可直接接 `CLIPTextEncode` 等 |
| `picks`（输出） | 选中明细文本，例如 `__hair__ → silver hair [第 3 / 共 12 · hair]` |

## 预览行为

- 修改 `text`、`seed`、`mode`、`index` 后，节点内会防抖请求
  `POST /kkr/wildcard/preview`，用与执行完全相同的解析器和 seed 计算预览；
- 工作流执行完成后，`onExecuted` 会用真实结果覆盖预览；
- 右上角 `↻` 按钮强制重新扫描通配符文件；文件改动的索引缓存最多 2 秒，
  点一下 `↻` 或修改任意输入即可看到新内容；
- 随机模式下「预览值 = 下一次执行值」；递增/递减模式下预览显示的是下一次的值，
  执行后才推进计数器。
- `break_mode=关闭` 会删掉卡里的 `BREAK`；`保留` 原样输出；`末尾追加` 会先清理
  原有 `BREAK`，再在结果末尾补一个。ComfyUI 原生 `CLIPTextEncode` 不解析
  `BREAK`，只有支持 A1111 语法的节点才需要打开。

## 通配符目录（按优先级，同名先到先得）

1. 环境变量 `KKR_WILDCARD_PATHS`（`;` 分隔）
2. `ComfyUI/wildcards`
3. `ComfyUI/models/wildcards`
4. `KKR_Efficiency/wildcard/wildcards`
5. Impact Pack 的 `custom_wildcards` / `wildcards`（含 `impact-pack.ini` 里配置的路径）
6. Easy-Use 的 `wildcards`
7. `wildcard_paths.txt` 中追加的目录（相对路径按 ComfyUI 根目录解析）

文件名就是通配符名：`hair.txt` → `__hair__`；`pose/stand.txt` → `__pose/stand__`
或唯一后缀 `__stand__`。空行与 `#` 开头的行会被忽略。

## 语法

| 写法 | 效果 |
| --- | --- |
| `__hair__` | 从 `hair.txt` 随机选一行 |
| `{red\|blue\|green}` | 从选项里选一个 |
| `{2$$red\|blue\|green}` | 选 2 个，空格连接 |
| `{2$$, $$red\|blue\|green}` | 选 2 个，逗号连接 |
| `{2-3$$red\|blue\|green}` | 随机选 2～3 个 |
| `2#__hair__` | 从 `hair.txt` 抽 2 行，逗号连接 |
| `3::silver hair` | 权重写法（文件行或选项内均可） |
| `# 注释` | 整行忽略 |

通配符行内还可以继续嵌套 `__其它通配符__` 或 `{a|b}`；循环引用会被检测并保留原文。

## 安装 / 生效

文件已放在 `custom_nodes/KKR_Efficiency/wildcard/`，并在 `KKR_Efficiency/__init__.py` 注册。
**新增节点和 HTTP 路由需要重启 ComfyUI**；只改前端 JS 时强制刷新浏览器即可。

## 常见问题

- **节点显示「预览接口未注册」**：后端还没加载新路由，重启 ComfyUI。
- **预览是原文、有「未找到通配符」提醒**：检查文件名、目录优先级和 `__名称__` 拼写。
- **递增模式下预览和执行差一位**：预览显示的是下一次执行值；执行完成后会显示实际值。
