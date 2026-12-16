"""KKR Image Output 的本地文件夹打开路由。"""

import logging

from aiohttp import web
from server import PromptServer

from .folder_utils import is_loopback, open_folder, resolve_request_folder


@PromptServer.instance.routes.post("/kkr/saveimage/open-folder")
async def kkr_saveimage_open_folder(request):
    if request.headers.get("X-KKR-Action") != "open-folder":
        return web.json_response({"ok": False, "error": "forbidden"}, status=403)
    if not is_loopback(request):
        return web.json_response(
            {"ok": False, "error": "仅支持在本机 ComfyUI 上打开文件夹。"},
            status=403,
        )

    try:
        data = await request.json()
    except Exception:
        return web.json_response(
            {"ok": False, "error": "请求体不是合法 JSON。"}, status=400
        )

    try:
        folder = resolve_request_folder(
            str(data.get("node_id", "")),
            data.get("folder", ""),
            bool(data.get("preview_only", False)),
        )
        open_folder(folder)
        return web.json_response({"ok": True, "folder": folder})
    except FileNotFoundError as exc:
        return web.json_response({"ok": False, "error": str(exc)}, status=404)
    except Exception as exc:
        logging.exception("[KKR efficiency/SaveImage] 打开文件夹失败")
        return web.json_response({"ok": False, "error": str(exc)}, status=500)
