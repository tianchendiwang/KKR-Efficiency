# -*- coding: utf-8 -*-
"""保存图像：标准预览 + 仅预览开关 + 文件名 / 输出目录 / PNG 元数据。"""

import json
import logging
import os
import random
import re
import string
import time

import numpy as np
from PIL import Image
from PIL.PngImagePlugin import PngInfo

import folder_paths
from comfy.cli_args import args

from .folder_utils import (
    default_output_dir,
    get_recent_output_dir,
    is_inside,
    open_folder,
    remember_recent_output_dir,
    relative_subfolder,
    remember_last_folder,
    resolve_output_dir,
)


NODE_ID = "KKRSaveImagePlus"
DISPLAY_NAME = "KKR 图片输出 eff."
CATEGORY = "KKR efficiency/图像"

_INVALID_NAME_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RANDOM_ALPHABET = string.ascii_lowercase
_RANDOM_CODES = {}


def _random_code(length=5):
    return "".join(random.choices(_RANDOM_ALPHABET, k=length))


def _sanitize_name(name):
    name = _INVALID_NAME_CHARS.sub("_", name or "").strip().strip(".")
    return name[:100]


def _code_for(filename, unique_id):
    name = _sanitize_name(filename)
    if name:
        return name
    key = str(unique_id) if unique_id is not None else None
    if key is None:
        return _random_code()
    if key not in _RANDOM_CODES:
        _RANDOM_CODES[key] = _random_code()
    return _RANDOM_CODES[key]


def _timestamp_for(mode):
    if mode == "仅年月日":
        return time.strftime("%Y%m%d")
    if mode in ("仅日时分", "仅日分"):
        return time.strftime("%d%H%M")
    return ""


def _make_prefixes(filename, preview_only, timestamp_mode, unique_id):
    """Return (code, save_prefix, preview_prefix).

    preview_only 打开时保存目标就是 temp，文件名带 temp_ 标记；
    关闭时保存到目标文件夹，文件名不带 temp_ 标记。
    """
    code = _code_for(filename, unique_id)
    stamp = _timestamp_for(timestamp_mode)
    suffix = f"_{stamp}" if stamp else ""
    preview_prefix = f"temp_{code}{suffix}"
    save_prefix = preview_prefix if preview_only else f"{code}{suffix}"
    return code, save_prefix, preview_prefix


def _max_counter(directory, prefix):
    if not os.path.isdir(directory):
        return 1
    pattern = re.compile(rf"^{re.escape(prefix)}_(?:\d{{4,8}}_)?(\d{{5}})_\.png$")
    name_prefix = prefix + "_"
    highest = 0
    try:
        for name in os.listdir(directory):
            if not name.startswith(name_prefix):
                continue
            match = pattern.match(name)
            if match:
                highest = max(highest, int(match.group(1)))
    except OSError:
        pass
    return highest + 1


def _shared_counter(code, target_dir):
    temp_dir = folder_paths.get_temp_directory()
    # 预览模式下预览文件先写到 temp；用户点预览的保存按钮后，浏览器会把
    # temp_<name>_xxxxx_.png 下载到浏览器保存目录。若该目录恰好等于
    # output_folder，下一次预览必须避开这个已存在的 temp_ 文件，否则浏览器
    # 会对同名文件追加 "(1)"。
    return max(
        _max_counter(target_dir, code),
        _max_counter(target_dir, f"temp_{code}"),
        _max_counter(temp_dir, f"temp_{code}"),
    )


def _build_metadata(prompt, extra_pnginfo, enabled):
    if not enabled or args.disable_metadata:
        return None
    metadata = PngInfo()
    if prompt is not None:
        metadata.add_text("prompt", json.dumps(prompt))
    if extra_pnginfo is not None:
        for key, value in extra_pnginfo.items():
            metadata.add_text(key, json.dumps(value))
    return metadata


class SaveImagePlus:
    def __init__(self):
        self.output_dir = folder_paths.get_output_directory()
        self.compress_level = 4

    @classmethod
    def INPUT_TYPES(cls):
        default_folder = get_recent_output_dir() or default_output_dir()
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "要保存或预览的图像批次。"}),
                "filename": ("STRING", {
                    "default": "",
                    "multiline": False,
                    "tooltip": "留空时使用随机代号；填写后随机代号替换为这里的内容。保存模式不带 temp_，仅预览模式带 temp_。",
                }),
                "timestamp_mode": (["不添加", "仅年月日", "仅日时分"], {
                    "default": "不添加",
                    "tooltip": "时间戳放在名字与编号之间：不添加 / 年月日（YYYYMMDD）/ 日时分（DDHHMM）。",
                }),
                "output_folder": ("STRING", {
                    "default": default_folder,
                    "multiline": False,
                    "tooltip": "保存目录。默认是 ComfyUI 根目录下的 Image output eff.（仅运行保存时创建）；会记住上次实际保存的路径；相对路径基于 ComfyUI/output，也支持绝对路径与环境变量。",
                }),
                "preview_only": ("BOOLEAN", {
                    "default": False,
                    "label_on": "打开",
                    "label_off": "关闭",
                    "tooltip": "打开后只写入 ComfyUI/temp 并在节点上预览，绝不会写入 output_folder。",
                }),
                "save_metadata": ("BOOLEAN", {
                    "default": True,
                    "label_on": "打开",
                    "label_off": "关闭",
                    "tooltip": "控制 PNG 中是否写入 prompt 与 workflow 元数据。",
                }),
                "privacy": ("BOOLEAN", {
                    "default": False,
                    "label_on": "打开",
                    "label_off": "关闭",
                    "advanced": True,
                    "tooltip": "打开 / 关闭",
                }),
                "auto_open_folder": ("BOOLEAN", {
                    "default": False,
                    "label_on": "打开",
                    "label_off": "关闭",
                    "advanced": True,
                    "tooltip": "打开 / 关闭",
                }),
            },
            "hidden": {
                "prompt": "PROMPT",
                "extra_pnginfo": "EXTRA_PNGINFO",
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("images",)
    FUNCTION = "save_images"
    OUTPUT_NODE = True
    CATEGORY = CATEGORY
    DESCRIPTION = "保存图像并在节点内预览；可切换仅预览、隐私模式、文件名、时间戳、输出目录与 PNG 元数据。"
    SEARCH_ALIASES = [
        "kkr image output",
        "save image plus",
        "save image preview",
        "kkr 图片输出",
        "图片输出",
        "保存图像",
        "预览并保存",
        "image saver",
    ]

    def save_images(
        self,
        images,
        filename="",
        timestamp_mode="不添加",
        output_folder="",
        preview_only=False,
        save_metadata=True,
        privacy=False,
        auto_open_folder=False,
        prompt=None,
        extra_pnginfo=None,
        unique_id=None,
    ):
        if images is None or len(images) == 0:
            return {"ui": {"images": []}, "result": (images,)}

        code, save_prefix, preview_prefix = _make_prefixes(
            filename, preview_only, timestamp_mode, unique_id
        )
        metadata = _build_metadata(prompt, extra_pnginfo, save_metadata)
        height, width = images[0].shape[0], images[0].shape[1]

        if preview_only:
            temp_dir = folder_paths.get_temp_directory()
            target_dir = resolve_output_dir(output_folder)
            counter = _shared_counter(code, target_dir) if "%" not in code else None
            ui_images = self._save_batch(
                images,
                save_prefix,
                temp_dir,
                metadata,
                width,
                height,
                compress_level=1,
                ui_type="temp",
                counter=counter,
            )
            remember_last_folder(unique_id, temp_dir)
            self._tag_privacy(ui_images, privacy)
            return {"ui": {"images": ui_images}, "result": (images,)}

        target_dir = resolve_output_dir(output_folder)
        try:
            os.makedirs(target_dir, exist_ok=True)
        except OSError as exc:
            raise RuntimeError(f"无法创建输出目录：{target_dir}") from exc
        if not os.path.isdir(target_dir):
            raise RuntimeError(f"输出路径不是文件夹：{target_dir}")

        counter = _shared_counter(code, target_dir) if "%" not in code else None
        saved = self._save_batch(
            images,
            save_prefix,
            target_dir,
            metadata,
            width,
            height,
            compress_level=self.compress_level,
            ui_type="output",
            counter=counter,
        )

        remember_recent_output_dir(target_dir)
        remember_last_folder(unique_id, target_dir)
        if auto_open_folder and not privacy:
            try:
                open_folder(target_dir)
            except Exception:
                logging.warning("[KKR efficiency/SaveImage] 自动打开输出文件夹失败", exc_info=True)

        if is_inside(self.output_dir, target_dir):
            base_rel = relative_subfolder(self.output_dir, target_dir)
            for item in saved:
                item["subfolder"] = "/".join(part for part in (base_rel, item["subfolder"]) if part)
            ui_images = saved
        else:
            # /view 只能读取 output/input/temp，外部目录需要一份 temp 预览副本。
            ui_images = self._save_batch(
                images,
                preview_prefix,
                folder_paths.get_temp_directory(),
                metadata,
                width,
                height,
                compress_level=1,
                ui_type="temp",
                counter=counter,
            )

        self._tag_privacy(ui_images, privacy)
        return {"ui": {"images": ui_images}, "result": (images,)}

    @staticmethod
    def _tag_privacy(ui_images, privacy):
        if not privacy:
            return
        for item in ui_images:
            item["kkr_privacy"] = True

    def _save_batch(
        self,
        images,
        prefix,
        save_dir,
        metadata,
        width,
        height,
        compress_level,
        ui_type,
        counter=None,
    ):
        full_output_folder, name, local_counter, subfolder, _ = folder_paths.get_save_image_path(
            prefix, save_dir, width, height
        )
        if counter is None:
            counter = local_counter
        results = []
        for batch_number, image in enumerate(images):
            pixels = 255.0 * image.cpu().numpy()
            img = Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8))
            filename_with_batch = name.replace("%batch_num%", str(batch_number))
            file = f"{filename_with_batch}_{counter:05}_.png"
            img.save(
                os.path.join(full_output_folder, file),
                pnginfo=metadata,
                compress_level=compress_level,
            )
            results.append({
                "filename": file,
                "subfolder": subfolder,
                "type": ui_type,
            })
            counter += 1
        return results


NODE_CLASS_MAPPINGS = {NODE_ID: SaveImagePlus}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_ID: DISPLAY_NAME}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "SaveImagePlus"]
