import json
import os

import numpy as np
import torch
from PIL import Image


NODE_NAME = "ColorSuperCaller"
DISPLAY_NAME = "KKR 色彩超级调用器"
CATEGORY = "KKR efficiency/色彩"


SIZE_PRESETS = ("512x512", "768x768", "1024x1024", "1280x1280", "custom")


# CSS3 标准颜色名（148 个关键字，含 rebeccapurple）
CSS3_NAMES = {
    "aliceblue": "#f0f8ff", "antiquewhite": "#faebd7", "aqua": "#00ffff",
    "aquamarine": "#7fffd4", "azure": "#f0ffff", "beige": "#f5f5dc",
    "bisque": "#ffe4c4", "black": "#000000", "blanchedalmond": "#ffebcd",
    "blue": "#0000ff", "blueviolet": "#8a2be2", "brown": "#a52a2a",
    "burlywood": "#deb887", "cadetblue": "#5f9ea0", "chartreuse": "#7fff00",
    "chocolate": "#d2691e", "coral": "#ff7f50", "cornflowerblue": "#6495ed",
    "cornsilk": "#fff8dc", "crimson": "#dc143c", "cyan": "#00ffff",
    "darkblue": "#00008b", "darkcyan": "#008b8b", "darkgoldenrod": "#b8860b",
    "darkgray": "#a9a9a9", "darkgreen": "#006400", "darkgrey": "#a9a9a9",
    "darkkhaki": "#bdb76b", "darkmagenta": "#8b008b",
    "darkolivegreen": "#556b2f", "darkorange": "#ff8c00",
    "darkorchid": "#9932cc", "darkred": "#8b0000", "darksalmon": "#e9967a",
    "darkseagreen": "#8fbc8f", "darkslateblue": "#483d8b",
    "darkslategray": "#2f4f4f", "darkslategrey": "#2f4f4f",
    "darkturquoise": "#00ced1", "darkviolet": "#9400d3",
    "deeppink": "#ff1493", "deepskyblue": "#00bfff", "dimgray": "#696969",
    "dimgrey": "#696969", "dodgerblue": "#1e90ff", "firebrick": "#b22222",
    "floralwhite": "#fffaf0", "forestgreen": "#228b22", "fuchsia": "#ff00ff",
    "gainsboro": "#dcdcdc", "ghostwhite": "#f8f8ff", "gold": "#ffd700",
    "goldenrod": "#daa520", "gray": "#808080", "green": "#008000",
    "greenyellow": "#adff2f", "grey": "#808080", "honeydew": "#f0fff0",
    "hotpink": "#ff69b4", "indianred": "#cd5c5c", "indigo": "#4b0082",
    "ivory": "#fffff0", "khaki": "#f0e68c", "lavender": "#e6e6fa",
    "lavenderblush": "#fff0f5", "lawngreen": "#7cfc00",
    "lemonchiffon": "#fffacd", "lightblue": "#add8e6",
    "lightcoral": "#f08080", "lightcyan": "#e0ffff",
    "lightgoldenrodyellow": "#fafad2", "lightgray": "#d3d3d3",
    "lightgreen": "#90ee90", "lightgrey": "#d3d3d3",
    "lightpink": "#ffb6c1", "lightsalmon": "#ffa07a",
    "lightseagreen": "#20b2aa", "lightskyblue": "#87cefa",
    "lightslategray": "#778899", "lightslategrey": "#778899",
    "lightsteelblue": "#b0c4de", "lightyellow": "#ffffe0",
    "lime": "#00ff00", "limegreen": "#32cd32", "linen": "#faf0e6",
    "magenta": "#ff00ff", "maroon": "#800000",
    "mediumaquamarine": "#66cdaa", "mediumblue": "#0000cd",
    "mediumorchid": "#ba55d3", "mediumpurple": "#9370db",
    "mediumseagreen": "#3cb371", "mediumslateblue": "#7b68ee",
    "mediumspringgreen": "#00fa9a", "mediumturquoise": "#48d1cc",
    "mediumvioletred": "#c71585", "midnightblue": "#191970",
    "mintcream": "#f5fffa", "mistyrose": "#ffe4e1", "moccasin": "#ffe4b5",
    "navajowhite": "#ffdead", "navy": "#000080", "oldlace": "#fdf5e6",
    "olive": "#808000", "olivedrab": "#6b8e23", "orange": "#ffa500",
    "orangered": "#ff4500", "orchid": "#da70d6",
    "palegoldenrod": "#eee8aa", "palegreen": "#98fb98",
    "paleturquoise": "#afeeee", "palevioletred": "#db7093",
    "papayawhip": "#ffefd5", "peachpuff": "#ffdab9", "peru": "#cd853f",
    "pink": "#ffc0cb", "plum": "#dda0dd", "powderblue": "#b0e0e6",
    "purple": "#800080", "rebeccapurple": "#663399", "red": "#ff0000",
    "rosybrown": "#bc8f8f", "royalblue": "#4169e1",
    "saddlebrown": "#8b4513", "salmon": "#fa8072", "sandybrown": "#f4a460",
    "seagreen": "#2e8b57", "seashell": "#fff5ee", "sienna": "#a0522d",
    "silver": "#c0c0c0", "skyblue": "#87ceeb", "slateblue": "#6a5acd",
    "slategray": "#708090", "slategrey": "#708090", "snow": "#fffafa",
    "springgreen": "#00ff7f", "steelblue": "#4682b4", "tan": "#d2b48c",
    "teal": "#008080", "thistle": "#d8bfd8", "tomato": "#ff6347",
    "turquoise": "#40e0d0", "violet": "#ee82ee", "wheat": "#f5deb3",
    "white": "#ffffff", "whitesmoke": "#f5f5f5", "yellow": "#ffff00",
    "yellowgreen": "#9acd32",
}


_NAME_TABLE = None


def _hex_to_rgb(value):
    h = str(value).strip()
    if h.startswith("#"):
        h = h[1:]
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError(f"无效的颜色值: {value}")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _name_table():
    global _NAME_TABLE
    if _NAME_TABLE is None:
        _NAME_TABLE = {name: _hex_to_rgb(hexv) for name, hexv in CSS3_NAMES.items()}
    return _NAME_TABLE


def _nearest_name(r, g, b):
    best_name = None
    best_dist = None
    for name, (r2, g2, b2) in _name_table().items():
        dr = r - r2
        dg = g - g2
        db = b - b2
        dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db
        if best_dist is None or dist < best_dist:
            best_dist = dist
            best_name = name
    return best_name


_ANIMA_TABLE = None


def _srgb_to_lab(rgb):
    def f(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (f(v) for v in rgb)
    x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047
    y = (r * 0.2126 + g * 0.7152 + b * 0.0722)
    z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883

    def g2(t):
        return t ** (1.0 / 3.0) if t > 0.008856 else (7.787 * t + 16.0 / 116.0)

    fx, fy, fz = g2(x), g2(y), g2(z)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def _pastel_phrase(phrase):
    p = str(phrase).strip()
    if p.lower().startswith("cherry blossom "):
        base = p[len("cherry blossom "):]
    else:
        words = p.split()
        if len(words) >= 3:
            base = " ".join(words[-2:])
        elif words:
            base = words[-1]
        else:
            base = p
    return "pastel " + base


def _anima_table():
    global _ANIMA_TABLE
    if _ANIMA_TABLE is None:
        path = os.path.join(os.path.dirname(__file__), "anima_colors.json")
        with open(path, "r", encoding="utf-8") as f:
            rows = json.load(f)
        table = []
        for row in rows:
            phrase = str(row["color_phrase"]).strip()
            hexv = str(row["hex"]).strip().upper()
            rgb = _hex_to_rgb(hexv)
            table.append({
                "phrase": phrase,
                "hex": hexv,
                "rgb": rgb,
                "lab": _srgb_to_lab(rgb),
                "pastel": str(row.get("pastel") or _pastel_phrase(phrase)),
            })
        _ANIMA_TABLE = table
    return _ANIMA_TABLE


def _nearest_anima(r, g, b):
    lab = _srgb_to_lab((r, g, b))
    best = None
    best_dist = None
    for row in _anima_table():
        l2, a2, b2 = row["lab"]
        dist = (lab[0] - l2) ** 2 + (lab[1] - a2) ** 2 + (lab[2] - b2) ** 2
        if best_dist is None or dist < best_dist:
            best_dist = dist
            best = row
    return best


def _pil_to_tensor(img):
    arr = np.array(img).astype(np.float32) / 255.0
    return torch.from_numpy(arr)[None, ...]


class ColorSuperCaller:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                # 由前端取色面板维护的隐藏载体
                "color": ("STRING", {"default": "#FFFFFF"}),
                "size": (list(SIZE_PRESETS), {"default": "512x512"}),
                "custom_width": ("INT", {"default": 512, "min": 4, "max": 16384, "step": 1}),
                "custom_height": ("INT", {"default": 512, "min": 4, "max": 16384, "step": 1}),
                "pastel": ("BOOLEAN", {"default": False}),
            },
            "optional": {
                "size_as": ("IMAGE",),
            },
        }

    RETURN_TYPES = ("COLOR", "STRING", "STRING", "STRING", "IMAGE", "STRING")
    RETURN_NAMES = ("color", "hex", "rgb", "name", "image", "ANIMA颜色名字")
    FUNCTION = "call"
    CATEGORY = CATEGORY

    def call(self, color="#FFFFFF", size="512x512", custom_width=512, custom_height=512, pastel=False, size_as=None):
        hexv = str(color or "#FFFFFF").strip()
        hexv = hexv.upper()
        if not hexv.startswith("#"):
            hexv = "#" + hexv
        r, g, b = _hex_to_rgb(hexv)
        hexv = "#{:02X}{:02X}{:02X}".format(r, g, b)
        rgb_text = "{}, {}, {}".format(r, g, b)
        name = _nearest_name(r, g, b)
        anima = _nearest_anima(r, g, b)
        anima_name = anima["pastel"] if pastel else anima["phrase"]

        if size_as is not None:
            w = int(size_as.shape[2])
            h = int(size_as.shape[1])
        elif size == "custom":
            w = max(1, int(custom_width))
            h = max(1, int(custom_height))
        else:
            try:
                parts = str(size).split("x")
                w = max(1, int(parts[0].strip()))
                h = max(1, int(parts[1].strip()))
            except Exception:
                w, h = 512, 512

        img = Image.new("RGB", (w, h), color=hexv)
        return {
            "ui": {
                # ComfyUI 会把 ui 里的每个值当成列表逐项展开；
                # 直接给字符串会被拆成单字符数组（RGB/NAME 出现逗号分隔的根因）。
                "hex": [hexv],
                "rgb": [rgb_text],
                "name": [name],
                "anima_name": [anima_name],
            },
            "result": (hexv, hexv, rgb_text, name, _pil_to_tensor(img), anima_name),
        }


NODE_CLASS_MAPPINGS = {NODE_NAME: ColorSuperCaller}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_NAME: DISPLAY_NAME}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
