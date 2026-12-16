"""KKR efficiency/服装：服装部件标签选择 + 颜色动态替换。"""

from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS, tag_list
from .dynamic_color import NODE_CLASS_MAPPINGS as _COLOR_M
from .dynamic_color import NODE_DISPLAY_NAME_MAPPINGS as _COLOR_D

NODE_CLASS_MAPPINGS = {**NODE_CLASS_MAPPINGS, **_COLOR_M}
NODE_DISPLAY_NAME_MAPPINGS = {**NODE_DISPLAY_NAME_MAPPINGS, **_COLOR_D}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]


try:
    from server import PromptServer
    from aiohttp import web

    @PromptServer.instance.routes.get("/kkr/clothing/tags")
    async def _self_clothing_tags(request):
        category = request.query.get("category", "")
        return web.json_response({"category": category, "tags": tag_list(category)})

except Exception:
    # 只做前端热刷新用，路由注册失败不影响节点本身
    pass
