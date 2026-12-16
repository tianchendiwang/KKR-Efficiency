# KKR Set / Get

节点类型：

```text
KKRSetNode   → KKR 设置 (Set)
KKRGetNode   → KKR 获取 (Get)
```

## 为什么不用 SetNode / GetNode

KJNodes 也在前端注册了虚拟节点 `SetNode` / `GetNode`（用于把连线藏起来）。
KKR 之前用 Python 注册了同名节点，两个定义叠加后，`SetNode` 会同时被当成
前端虚拟节点和后端真实节点；连接不同类型的线时会多出 `STRING` / `CONDITIONING`
/ `CLIP` 之类的动态输入，提交时后端不认，工作流就会报错。

现在 KKR 的类型 ID 改成唯一的 `KKRSetNode` / `KKRGetNode`，不再和 KJNodes 抢名字。

## 使用

- Set：把要存的值接到 `value`（任意类型），`key` 填槽名；
- Get：填同一个 `key`，从 `value` 输出取值；
- 两者不需要连线，只靠 key 对应。

## 旧工作流

- 工作流里的 `SetNode` / `GetNode`（`aux_id: kijai/ComfyUI-KJNodes`）是 KJNodes 的
  前端节点，不受影响，继续使用即可；
- 如果你以前确实用的是 KKR 的 Set/Get，重新从 KKR 菜单拖一个
  `KKRSetNode` / `KKRGetNode`，把 key 和连线接回去即可。
