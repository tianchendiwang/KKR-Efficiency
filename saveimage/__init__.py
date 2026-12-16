"""KKR efficiency/图像：保存图像（预览 / 隐私 / 打开文件夹）。"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

try:
    from . import routes  # noqa: F401  (注册本地打开文件夹路由)
except Exception:
    # 路由注册失败不影响节点执行；重启 ComfyUI 后再试即可。
    pass

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
