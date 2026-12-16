"""KKR efficiency/通配符：解析并输出字符串，附带节点内实时预览。"""

import logging

from .core import BREAK_OFF, MODE_RANDOM, resolve, wildcard_keys
from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS


try:
    from server import PromptServer
    from aiohttp import web

    @PromptServer.instance.routes.post("/kkr/wildcard/preview")
    async def _kkr_wildcard_preview(request):
        """实时预览接口：与执行共用 resolve()，只预看计数器、不推进。"""
        try:
            data = await request.json()
        except Exception:
            return web.json_response(
                {"ok": False, "error": "请求体不是合法 JSON"}, status=400
            )

        try:
            result = resolve(
                data.get("text", ""),
                seed=data.get("seed", 0),
                mode=data.get("mode", MODE_RANDOM),
                index=data.get("index", 0),
                break_mode=data.get("break_mode", BREAK_OFF),
                node_id=str(data.get("node_id", "preview")),
                advance=False,
            )
            return web.json_response(
                {
                    "ok": True,
                    "text": result.text,
                    "picks": result.picks,
                    "warnings": result.warnings,
                    "seed": result.seed,
                    "mode": result.mode,
                    "break_mode": result.break_mode,
                    "wildcards": result.wildcard_count,
                }
            )
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)})
        except Exception as exc:
            logging.exception("[KKR efficiency/Wildcard] 预览失败")
            return web.json_response({"ok": False, "error": str(exc)})

    @PromptServer.instance.routes.get("/kkr/wildcard/list")
    async def _kkr_wildcard_list(request):
        """下拉框数据源：返回所有可用通配符 key。"""
        try:
            keys = wildcard_keys()
            return web.json_response(
                {"ok": True, "wildcards": keys, "count": len(keys)}
            )
        except Exception as exc:
            logging.exception("[KKR efficiency/Wildcard] 读取通配符列表失败")
            return web.json_response({"ok": False, "error": str(exc)})

except Exception:
    # 前端预览路由注册失败不影响节点执行；重启 ComfyUI 后再试即可。
    pass


__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
