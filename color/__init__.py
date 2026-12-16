"""KKR efficiency/色彩：色彩超级调用器 + 色彩迁移调度器。"""

from .super_caller.super_caller import NODE_CLASS_MAPPINGS as _SUPER_M
from .super_caller.super_caller import NODE_DISPLAY_NAME_MAPPINGS as _SUPER_D
from .migration.migration import NODE_CLASS_MAPPINGS as _MIG_M
from .migration.migration import NODE_DISPLAY_NAME_MAPPINGS as _MIG_D

NODE_CLASS_MAPPINGS = {**_SUPER_M, **_MIG_M}
NODE_DISPLAY_NAME_MAPPINGS = {**_SUPER_D, **_MIG_D}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
