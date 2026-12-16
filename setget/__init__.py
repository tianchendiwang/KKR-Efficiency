"""KKR efficiency/工具：Set / Get 跨节点传值。

类型 ID 使用 KKRSetNode / KKRGetNode，避免与 KJNodes 的前端虚拟
SetNode / GetNode 重名。
"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
