"""服装颜色动态替换（按部件上色）

把一段服装标签文本按部件上色：上衣 / 裙子 / 手套 / 袜子 / 内裤 / 鞋子 / 配饰
各自一个颜色，其余没匹配到的部件走「无具体指定」颜色，默认全部黑色。

输入文本按逗号分隔，每个标签会先剥掉已有的颜色前缀，再按部件匹配重新拼成
「颜色_部件」。非衣物标签（材质 / 形容词）原样透传，不参与上色。
"""

import re

NODE_TYPE = "MyClothingColorReplace"
DISPLAY_NAME = "KKR 服装动态替换"
CATEGORY = "KKR efficiency/服装"

# 常见颜色词（剥前缀用，小写）
COLOR_WORDS = {
    "black", "white", "red", "blue", "green", "yellow", "pink", "purple",
    "orange", "brown", "gray", "grey", "gold", "silver", "cyan", "magenta",
    "navy", "teal", "violet", "lavender", "beige", "tan", "crimson", "maroon",
    "olive", "aqua", "turquoise", "coral", "salmon", "peach", "ivory", "cream",
    "khaki", "indigo", "plum", "rose", "mint", "sky", "light", "dark", "pale",
    "blonde", "blond", "brunette", "rainbow", "multicolored",
}

# 7 个指定部件的关键词（小写，匹配时按词或下划线拼接后的子串）
CATEGORY_KEYWORDS = {
    "top": (
        "blouse", "shirt", "t-shirt", "tshirt", "sweater", "cardigan",
        "hoodie", "jacket", "coat", "vest", "tank_top", "tanktop",
        "crop_top", "croptop", "corset", "jersey", "turtleneck",
        "camisole", "bodysuit", "leotard",
    ),
    "skirt": (
        "skirt", "miniskirt", "pleated_skirt", "pencil_skirt", "long_skirt",
        "dress", "long_dress", "sundress", "wedding_dress", "sailor_dress",
        "tutu", "ballgown", "gown",
    ),
    "gloves": (
        "glove", "gloves", "long_gloves", "fingerless_gloves",
        "elbow_gloves", "mittens",
    ),
    "socks": (
        "sock", "socks", "thighhighs", "thigh_highs", "pantyhose",
        "kneehighs", "knee_highs", "stockings", "legwear", "tights",
    ),
    "panties": (
        "panties", "panty", "underwear", "briefs", "shimapan",
        "striped_panties", "pantsu",
    ),
    "shoes": (
        "shoe", "shoes", "boot", "boots", "high_heels", "highheels",
        "heels", "loafers", "sneakers", "sandals", "pumps", "mules", "flats",
    ),
    "accessory": (
        "earrings", "necklace", "ring", "brooch", "hair_ornament",
        "hairclip", "hair_clip", "bracelet", "choker", "ribbon", "bow",
        "glasses", "headband", "crown", "scarf", "hair_bow",
    ),
}

CATEGORY_COLOR_KEY = {
    "top": "top_color",
    "skirt": "skirt_color",
    "gloves": "gloves_color",
    "socks": "socks_color",
    "panties": "panties_color",
    "shoes": "shoes_color",
    "accessory": "accessory_color",
}

# 没进 7 个指定部件、但仍是衣物的关键词，走「无具体指定」颜色
OTHER_GARMENT_KEYWORDS = (
    "hat", "beret", "cap", "hood", "veil", "cape", "cloak", "robe", "kimono",
    "yukata", "apron", "overalls", "swimsuit", "bikini", "onepiece",
    "one-piece", "shawl", "poncho", "raincoat", "belt", "suspenders",
    "witch_hat", "top_hat", "straw_hat",
)

# 不该上色的「无 / 裸」标签，原样透传
SKIP_PREFIXES = ("bare", "no_")

_WORD_SPLIT = re.compile(r"[_\s]+")


def _split_words(tag):
    return [w for w in _WORD_SPLIT.split(tag.strip()) if w]


def _strip_leading_colors(words):
    index = 0
    while index < len(words) and words[index].lower() in COLOR_WORDS:
        index += 1
    return words[index:]


def _classify(words):
    joined = "_".join(words)
    for category, keywords in CATEGORY_KEYWORDS.items():
        for keyword in keywords:
            if keyword in words or keyword in joined:
                return category
    for keyword in OTHER_GARMENT_KEYWORDS:
        if keyword in words or keyword in joined:
            return "other"
    return None


class ClothingColorReplace:
    """按部件把服装标签文本重新上色。"""

    @classmethod
    def INPUT_TYPES(cls):
        required = {
            "clothing": (
                "STRING",
                {"forceInput": True, "tooltip": "服装标签文本（逗号分隔），通常接「字符串连接」的输出。"},
            ),
            "top_color": ("STRING", {"default": "black", "tooltip": "上衣颜色"}),
            "skirt_color": ("STRING", {"default": "black", "tooltip": "裙子 / 连衣裙颜色"}),
            "gloves_color": ("STRING", {"default": "black", "tooltip": "手套颜色"}),
            "socks_color": ("STRING", {"default": "black", "tooltip": "袜子颜色"}),
            "panties_color": ("STRING", {"default": "black", "tooltip": "内裤颜色"}),
            "shoes_color": ("STRING", {"default": "black", "tooltip": "鞋子颜色"}),
            "accessory_color": ("STRING", {"default": "black", "tooltip": "配饰颜色"}),
            "other_color": ("STRING", {"default": "black", "tooltip": "无具体指定部件的颜色（帽子 / 斗篷等）。"}),
        }
        return {"required": required}

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("clothing",)
    OUTPUT_TOOLTIPS = ("按部件上色后的服装标签文本。",)
    FUNCTION = "replace"
    CATEGORY = CATEGORY
    DESCRIPTION = (
        "把服装标签文本按部件重新上色：上衣 / 裙子 / 手套 / 袜子 / 内裤 / 鞋子 / 配饰各自一个颜色，"
        "其余部件走「无具体指定」颜色，默认全部黑色。已有颜色前缀会被替换。"
    )

    def replace(self, clothing="", **kwargs):
        if clothing is None:
            return ("",)
        if not isinstance(clothing, str):
            clothing = str(clothing)

        colors = {
            category: kwargs.get(color_key) or "black"
            for category, color_key in CATEGORY_COLOR_KEY.items()
        }
        colors["other"] = kwargs.get("other_color") or "black"

        chunks = [part.strip() for part in clothing.split(",")]
        out = []
        for chunk in chunks:
            if not chunk:
                continue
            words = _split_words(chunk)
            if not words:
                continue

            remaining = _strip_leading_colors(words)
            if not remaining:
                # 整段只有颜色，没有部件，丢弃
                continue

            joined_remaining = "_".join(remaining).lower()
            if joined_remaining.startswith(SKIP_PREFIXES):
                out.append(chunk)
                continue

            category = _classify(remaining)
            if category is None:
                # 非衣物标签（材质 / 形容词）原样透传
                out.append(chunk)
                continue

            color = str(colors.get(category, "black")).strip()
            garment = "_".join(remaining)
            if not color:
                out.append(garment)
            else:
                out.append("{}_{}".format(color, garment))

        return (", ".join(out),)


NODE_CLASS_MAPPINGS = {NODE_TYPE: ClothingColorReplace}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_TYPE: DISPLAY_NAME}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
