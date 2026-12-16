"""Set / Get —— 跨节点传值（用 key 匹配，无需连线）。

Set 把任意类型的值存进一个按 key 命名的全局槽；Get 用同一个 key 把值取出来。
两个节点之间不连线，只靠 key 字符串对应。

执行顺序：ComfyUI 按依赖关系拓扑执行，Get 没有数据输入、可能先于 Set 运行。
因此这里的 Set 会把值原样透传输出——把 Set 的输出接进你的图（哪怕只是接一个
预览节点），就能保证 Set 一定被执行、槽里一定有值。简单场景下顺序天然正确。
"""

_STORE = {}


class SetNode:
    """按 key 存一个任意类型的值，并原样透传输出。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": (
                    "*",
                    {"tooltip": "要存入的值（任意类型）。同时会原样从输出透传。"},
                ),
                "key": (
                    "STRING",
                    {"default": "value", "tooltip": "槽名。Get 节点用同一个 key 取值。"},
                ),
            },
        }

    RETURN_TYPES = ("*",)
    RETURN_NAMES = ("value",)
    OUTPUT_TOOLTIPS = ("透传的输入值。",)
    FUNCTION = "set_value"
    CATEGORY = "KKR efficiency/工具"
    DESCRIPTION = "按 key 存一个任意类型的值并透传输出，供 Get 节点取用。"

    def set_value(self, value, key="value"):
        if key is None:
            key = ""
        _STORE[key] = value
        return (value,)


class GetNode:
    """按 key 取出之前 Set 存的值。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "key": (
                    "STRING",
                    {"default": "value", "tooltip": "槽名。与 Set 节点的 key 一致。"},
                ),
            },
        }

    RETURN_TYPES = ("*",)
    RETURN_NAMES = ("value",)
    OUTPUT_TOOLTIPS = ("取出的值；key 不存在时为 None。",)
    FUNCTION = "get_value"
    CATEGORY = "KKR efficiency/工具"
    DESCRIPTION = "按 key 取出之前 Set 存的值。"

    def get_value(self, key="value"):
        if key is None:
            key = ""
        return (_STORE.get(key),)


# 不要用 SetNode / GetNode：KJNodes 的前端虚拟节点用了这两个 type id，
# 同名会导致节点既被当前端虚拟节点、又被当后端节点，连接时多出类型输入。
NODE_CLASS_MAPPINGS = {"KKRSetNode": SetNode, "KKRGetNode": GetNode}
NODE_DISPLAY_NAME_MAPPINGS = {
    "KKRSetNode": "KKR 设置 (Set)",
    "KKRGetNode": "KKR 获取 (Get)",
}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
