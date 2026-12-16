"""KKR efficiency/提示词：POS 结构化提示词。"""

from .nodes import (
    NODE_CLASS_MAPPINGS,
    NODE_DISPLAY_NAME_MAPPINGS,
    view_preset_list,
    wildcard_keys,
)

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]


try:
    from server import PromptServer
    from aiohttp import web

    @PromptServer.instance.routes.get("/kkr/prompt/wildcards")
    async def _self_prompt_wildcards(request):
        return web.json_response({"wildcards": wildcard_keys(), "presets": view_preset_list()})

except Exception:
    # 前端面板热刷新路由，注册失败不影响节点本身
    pass
