"""KKR efficiency —— 个人 ComfyUI 节点库。

    conditioning/  条件重平衡（v1 / ABC / 采样器）
    color/         色彩超级调用器、色彩迁移调度器
    resolution/    超级分辨率选择器
    posprompt/     结构化提示词
    string/        字符串连接、字符串替换
    wildcard/      通配符解析（节点内实时预览选中的行）
    clothing/      服装标签选择
    character/     角色选择
    setget/        Set / Get 跨节点传值（KKRSetNode / KKRGetNode）
    quickrun/      悬浮运行球（纯前端）
    saveimage/     KKR 图片输出（预览 / 隐私开关）
"""

from .conditioning import NODE_CLASS_MAPPINGS as _M_COND
from .conditioning import NODE_DISPLAY_NAME_MAPPINGS as _D_COND
from .color import NODE_CLASS_MAPPINGS as _M_COLOR
from .color import NODE_DISPLAY_NAME_MAPPINGS as _D_COLOR
from .resolution import NODE_CLASS_MAPPINGS as _M_RES
from .resolution import NODE_DISPLAY_NAME_MAPPINGS as _D_RES
from .posprompt import NODE_CLASS_MAPPINGS as _M_POS
from .posprompt import NODE_DISPLAY_NAME_MAPPINGS as _D_POS
from .string import NODE_CLASS_MAPPINGS as _M_STRING
from .string import NODE_DISPLAY_NAME_MAPPINGS as _D_STRING
from .wildcard import NODE_CLASS_MAPPINGS as _M_WILDCARD
from .wildcard import NODE_DISPLAY_NAME_MAPPINGS as _D_WILDCARD
from .clothing import NODE_CLASS_MAPPINGS as _M_CLOTH
from .clothing import NODE_DISPLAY_NAME_MAPPINGS as _D_CLOTH
from .character import NODE_CLASS_MAPPINGS as _M_CHAR
from .character import NODE_DISPLAY_NAME_MAPPINGS as _D_CHAR
from .setget import NODE_CLASS_MAPPINGS as _M_SETGET
from .setget import NODE_DISPLAY_NAME_MAPPINGS as _D_SETGET
from .saveimage import NODE_CLASS_MAPPINGS as _M_SAVEIMAGE
from .saveimage import NODE_DISPLAY_NAME_MAPPINGS as _D_SAVEIMAGE

# This import must stay ahead of efficiency_port: efficiency nodes snapshot
# ComfyUI's scheduler list at import time and would otherwise miss beta57.
from . import res4lyf_samplers  # noqa: F401

from .efficiency_port import NODE_CLASS_MAPPINGS as _M_EFF
from .efficiency_port import NODE_DISPLAY_NAME_MAPPINGS as _D_EFF

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

for _mapping, _names in (
    (_M_COND, _D_COND),
    (_M_COLOR, _D_COLOR),
    (_M_RES, _D_RES),
    (_M_POS, _D_POS),
    (_M_STRING, _D_STRING),
    (_M_WILDCARD, _D_WILDCARD),
    (_M_CLOTH, _D_CLOTH),
    (_M_CHAR, _D_CHAR),
    (_M_SETGET, _D_SETGET),
    (_M_SAVEIMAGE, _D_SAVEIMAGE),
    (_M_EFF, _D_EFF),
):
    NODE_CLASS_MAPPINGS.update(_mapping)
    NODE_DISPLAY_NAME_MAPPINGS.update(_names)

WEB_DIRECTORY = "./web"
__version__ = "1.1.3"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY", "__version__"]
