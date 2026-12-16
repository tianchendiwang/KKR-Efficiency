# -*- coding: utf-8 -*-
"""KKR 超级分辨率选择器（原 V3 节点改写为 V1 注册）。

ComfyUI 的 custom_nodes 加载器在模块同时暴露 NODE_CLASS_MAPPINGS 和
comfy_entrypoint 时只会走 V1 分支，因此为了让本节点和 KKR_Efficiency 里其它
V1 节点共存，这里用 V1 形式重新注册，计算逻辑与原 V3 版本一致。

与 V3 版相比少一个 RESOLUTION_PREVIEW 实时预览控件（V1 没有对应的
输入类型），其余参数与输出保持不变。
"""

import math

import torch

import comfy.model_management


NODE_ID = "SuperResolutionSelector"
DISPLAY_NAME = "KKR 超级分辨率选择器"
CATEGORY = "KKR efficiency/分辨率"
DESCRIPTION = (
    "由「宽高比 + 百万像素」计算输出尺寸。宽高比下拉只保留一个方向，"
    "竖屏用「翻转宽高比」开关得到；可开启高级输入用自定义宽高覆盖。"
)

MEGAPIXEL = 1024 * 1024
LATENT_CHANNELS = 4
VAE_DOWNSCALE = 8

ASPECT_RATIOS = {
    "1:1 (Square)": (1, 1),
    "5:4 (Large Format)": (5, 4),
    "4:3 (Standard)": (4, 3),
    "3:2 (Photo)": (3, 2),
    "16:10 (Wide Screen)": (16, 10),
    "16:9.5 (Huawei Wide)": (16, 9.5),
    "16:9 (Widescreen)": (16, 9),
    "2:1 (Univisium)": (2, 1),
    "20:9 (Modern Phone)": (20, 9),
    "21:9 (Ultrawide)": (21, 9),
    "2.39:1 (Cinemascope)": (2.39, 1),
    "3:1 (Banner)": (3, 1),
    "32:9 (Super Ultrawide)": (32, 9),
}

DEFAULT_RATIO = "1:1 (Square)"


def _fmt_ratio_value(value: float) -> str:
    value = float(value)
    return str(int(value)) if value.is_integer() else str(value)


def _ratio_text(width_ratio: float, height_ratio: float) -> str:
    return f"{_fmt_ratio_value(width_ratio)}:{_fmt_ratio_value(height_ratio)}"


def _ratio_of(aspect_ratio) -> tuple[float, float]:
    return ASPECT_RATIOS.get(str(aspect_ratio), ASPECT_RATIOS[DEFAULT_RATIO])


def _as_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return str(value).strip().lower() in ("1", "true", "yes", "on", "enable", "enabled")


def _reduce_ratio(width: int, height: int) -> str:
    divisor = math.gcd(int(width), int(height)) or 1
    return f"{int(width) // divisor}:{int(height) // divisor}"


def _solve(width_ratio: float, height_ratio: float, megapixels: float, multiple: int) -> tuple[int, int]:
    total_pixels = max(float(megapixels), 0.01) * MEGAPIXEL
    scale = math.sqrt(total_pixels / (width_ratio * height_ratio))
    width = round(width_ratio * scale / multiple) * multiple
    height = round(height_ratio * scale / multiple) * multiple
    return max(width, multiple), max(height, multiple)


class SuperResolutionSelector:
    """按宽高比 + 百万像素算出宽高，可选翻转与自定义尺寸。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "aspect_ratio": (
                    list(ASPECT_RATIOS.keys()),
                    {"default": DEFAULT_RATIO, "tooltip": "输出的宽高比（每个比例只保留一个方向）。"},
                ),
                "flip": (
                    "BOOLEAN",
                    {"default": True, "tooltip": "把宽和高对调：3:2 变成 2:3、16:9 变成 9:16。"},
                ),
                "megapixels": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.1, "max": 16.0, "step": 0.1, "tooltip": "目标总像素数。"},
                ),
                "batch_size": (
                    "INT",
                    {"default": 1, "min": 1, "max": 4096, "step": 1, "tooltip": "一次生成几张（空 latent 的批量大小）。"},
                ),
            },
            "optional": {
                "multiple": (
                    "INT",
                    {
                        "default": 8,
                        "min": 8,
                        "max": 128,
                        "step": 4,
                        "advanced": True,
                        "tooltip": "把算出的宽高对齐到该值的最近倍数。",
                    },
                ),
                "custom_enabled": (
                    "BOOLEAN",
                    {"default": False, "advanced": True, "tooltip": "打开后忽略宽高比与百万像素，直接使用自定义宽高。"},
                ),
                "custom_width": (
                    "INT",
                    {"default": 1024, "min": 8, "max": 16384, "step": 8, "advanced": True, "tooltip": "自定义宽度（像素）。"},
                ),
                "custom_height": (
                    "INT",
                    {"default": 1024, "min": 8, "max": 16384, "step": 8, "advanced": True, "tooltip": "自定义高度（像素）。"},
                ),
            },
        }

    RETURN_TYPES = ("INT", "INT", "STRING", "LATENT")
    RETURN_NAMES = ("width", "height", "resolution", "latent")
    FUNCTION = "run"
    CATEGORY = CATEGORY
    DESCRIPTION = DESCRIPTION

    def run(
        self,
        aspect_ratio,
        flip=True,
        megapixels=1.0,
        batch_size=1,
        multiple=8,
        custom_enabled=False,
        custom_width=1024,
        custom_height=1024,
    ):
        width = height = 0
        if _as_bool(custom_enabled):
            try:
                width, height = int(custom_width), int(custom_height)
            except (TypeError, ValueError):
                width = height = 0
            if width <= 0 or height <= 0:
                width = height = 0

        if width > 0 and height > 0:
            ratio_text = _reduce_ratio(width, height)
        else:
            width_ratio, height_ratio = _ratio_of(aspect_ratio)
            if _as_bool(flip):
                width_ratio, height_ratio = height_ratio, width_ratio
            try:
                step = max(int(multiple), 1)
            except (TypeError, ValueError):
                step = 8
            width, height = _solve(width_ratio, height_ratio, megapixels, step)
            ratio_text = _ratio_text(width_ratio, height_ratio)

        try:
            batch = max(int(batch_size), 1)
        except (TypeError, ValueError):
            batch = 1

        latent = torch.zeros(
            [batch, LATENT_CHANNELS, height // VAE_DOWNSCALE, width // VAE_DOWNSCALE],
            device=comfy.model_management.intermediate_device(),
            dtype=comfy.model_management.intermediate_dtype(),
        )
        return (
            width,
            height,
            f"{ratio_text}_{width}x{height}",
            {"samples": latent, "downscale_ratio_spacial": VAE_DOWNSCALE},
        )


NODE_CLASS_MAPPINGS = {NODE_ID: SuperResolutionSelector}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_ID: DISPLAY_NAME}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "SuperResolutionSelector"]
