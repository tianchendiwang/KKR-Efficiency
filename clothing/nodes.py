"""服装部件标签选择（帽子 / 配饰 / 袜子 / 鞋子 / 裙子 / 连衣裙 / 手套 / 上衣）。

数据流：
  weilin-comfyui-tools 的 user_data/*_tags.db  ──首次生成──▶  clothing_tags.json
                                                              │
                                            按 mtime 热加载 ◀─┘  → 下拉选项 / 随机池

clothing_tags.json 是纯文本、可手改的映射：{"hat": ["..."], ...}。
改完保存即可，下次执行就会读到新内容；想从 weilin 标签库重新生成，删掉这个文件即可。
"""

import glob
import json
import os
import random as _random
import sqlite3
import threading

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
TAGS_FILE = os.path.join(_THIS_DIR, "clothing_tags.json")

CATEGORY = "KKR efficiency/服装"

# 每个分类从 weilin 标签库的哪些子类取标签；include 用于在同一个子类里按关键词拆分
CATEGORY_SPECS = {
    "hat": {"subgroups": (56,)},              # 帽子
    "accessory": {"subgroups": (58, 59, 54)},  # 小装饰 / 首饰 / 耳饰
    "socks": {"subgroups": (39,)},            # 袜子
    "shoes": {"subgroups": (44, 45)},         # 鞋子 / 靴子
    "skirt": {"subgroups": (35,), "include": "skirt"},  # 裙子（从「裙子」子类里按词拆）
    "dress": {"subgroups": (35,), "include": "dress", "extra": ("tutu", "ballgown")},
    "gloves": {"subgroups": (53,)},           # 手套
    "top": {"subgroups": (30,)},              # 上衣
}

# weilin 标签库读不到时的兜底，保证节点至少可用
FALLBACK_TAGS = {
    "hat": ("hat", "no_hat", "witch_hat", "top_hat", "beret"),
    "accessory": ("earrings", "necklace", "ring", "brooch", "hair_ornament"),
    "socks": ("socks", "thighhighs", "pantyhose", "kneehighs", "bare_legs"),
    "shoes": ("shoes", "boots", "high_heels", "barefoot", "loafers"),
    "skirt": ("skirt", "miniskirt", "pleated_skirt", "long_skirt", "pencil_skirt"),
    "dress": ("dress", "long_dress", "sundress", "wedding_dress", "sailor_dress"),
    "gloves": ("gloves", "long_gloves", "fingerless_gloves", "mittens", "elbow_gloves"),
    "top": ("blouse", "shirt", "t-shirt", "sweater", "cardigan"),
}

_LOCK = threading.RLock()
_CACHE = {"mtime": None, "data": {}}


def _dedupe(values):
    """按出现顺序去重，大小写不敏感，保留第一次出现的写法。"""
    seen = set()
    out = []
    for value in values:
        if not isinstance(value, str):
            continue
        text = value.strip()
        if not text:
            continue
        key = text.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(text)
    return out


def _custom_node_roots():
    roots = []
    try:
        import folder_paths

        roots.extend(folder_paths.get_folder_paths("custom_nodes"))
    except Exception:
        pass
    roots.append(os.path.dirname(_THIS_DIR))
    return roots


def _find_weilin_db():
    for root in _custom_node_roots():
        matches = sorted(glob.glob(os.path.join(root, "weilin-comfyui-tools", "user_data", "*_tags.db")))
        if not matches:
            continue
        for path in matches:
            if "zh_CN" in path:
                return path
        return matches[0]
    return None


def _seed_from_weilin():
    """从 weilin 的标签库按子类抽取，读不到就返回 None。"""
    db_path = _find_weilin_db()
    if not db_path:
        return None

    try:
        # 只读打开：weilin 自己用 WAL 写入时也不会被我们改脏
        con = sqlite3.connect("file:{}?mode=ro".format(db_path.replace("\\", "/")), uri=True, timeout=5)
    except sqlite3.Error:
        return None

    seeded = {}
    try:
        cur = con.cursor()
        for key, spec in CATEGORY_SPECS.items():
            tags = []
            for subgroup_id in spec["subgroups"]:
                try:
                    rows = cur.execute(
                        "SELECT text FROM tag_tags WHERE subgroup_id=? ORDER BY id_index",
                        (subgroup_id,),
                    ).fetchall()
                except sqlite3.Error:
                    rows = []
                for row in rows:
                    text = row[0] if row else ""
                    if not isinstance(text, str):
                        continue
                    keyword = spec.get("include")
                    if keyword and keyword not in text.lower():
                        continue
                    tags.append(text)
            tags.extend(spec.get("extra", ()))
            seeded[key] = _dedupe(tags)
    finally:
        con.close()

    return seeded


def _write_default_file():
    seeded = _seed_from_weilin() or {}
    data = {}
    for key in CATEGORY_SPECS:
        tags = seeded.get(key) or []
        data[key] = tags if tags else list(FALLBACK_TAGS.get(key, ()))
    with open(TAGS_FILE, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
    return data


def _ensure_file():
    if os.path.isfile(TAGS_FILE):
        return
    with _LOCK:
        if not os.path.isfile(TAGS_FILE):
            _write_default_file()


def load_all_tags():
    """按 mtime 热加载 clothing_tags.json。"""
    _ensure_file()
    try:
        mtime = os.path.getmtime(TAGS_FILE)
    except OSError:
        mtime = None

    with _LOCK:
        if _CACHE["data"] and mtime == _CACHE["mtime"]:
            return _CACHE["data"]
        try:
            with open(TAGS_FILE, "r", encoding="utf-8-sig") as handle:
                raw = json.load(handle)
        except (OSError, ValueError):
            return _CACHE["data"] or {}

        data = {}
        for key in CATEGORY_SPECS:
            values = raw.get(key) if isinstance(raw, dict) else None
            data[key] = _dedupe(values if isinstance(values, list) else [])

        _CACHE["data"] = data
        _CACHE["mtime"] = mtime
        return data


def tag_list(category):
    return list(load_all_tags().get(category, []))


class _ClothingPickerBase:
    CATEGORY_KEY = ""
    CATEGORY = CATEGORY
    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("tag",)
    OUTPUT_TOOLTIPS = ("选中的服装标签（英文 Danbooru 标签）。",)
    FUNCTION = "pick"

    @classmethod
    def INPUT_TYPES(cls):
        tags = tag_list(cls.CATEGORY_KEY)
        if not tags:
            tags = list(FALLBACK_TAGS.get(cls.CATEGORY_KEY, ("",)))
        return {
            "required": {
                "tag": (
                    tags,
                    {
                        "default": tags[0],
                        "tooltip": "从这里选一个标签；列表内容由 clothing_tags.json 提供，可随时修改。",
                    },
                ),
                "random": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "tooltip": "打开后忽略下拉选择，按种子从列表里随机抽一个。",
                    },
                ),
                "seed": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 0xFFFFFFFFFFFFFFFF,
                        "control_after_generate": True,
                        "tooltip": "随机种子。配合「运行后随机」可以在每条提示词里换一个部件。",
                    },
                ),
            }
        }

    def pick(self, tag="", random=False, seed=0):
        if random:
            tags = tag_list(self.CATEGORY_KEY)
            if tags:
                try:
                    seed_value = int(seed)
                except (TypeError, ValueError):
                    seed_value = 0
                return (_random.Random(seed_value).choice(tags),)
        return (tag,)


class HatPicker(_ClothingPickerBase):
    CATEGORY_KEY = "hat"
    DESCRIPTION = "帽子标签选择：从帽子列表里选一个，或用种子随机抽一个。"


class AccessoryPicker(_ClothingPickerBase):
    CATEGORY_KEY = "accessory"
    DESCRIPTION = "配饰标签选择：从小装饰 / 首饰 / 耳饰列表里选一个，或随机抽一个。"


class SocksPicker(_ClothingPickerBase):
    CATEGORY_KEY = "socks"
    DESCRIPTION = "袜子标签选择：从袜子列表里选一个，或随机抽一个。"


class ShoesPicker(_ClothingPickerBase):
    CATEGORY_KEY = "shoes"
    DESCRIPTION = "鞋子标签选择：从鞋子 / 靴子列表里选一个，或随机抽一个。"


class SkirtPicker(_ClothingPickerBase):
    CATEGORY_KEY = "skirt"
    DESCRIPTION = "裙子标签选择：从裙子列表里选一个，或随机抽一个。"


class DressPicker(_ClothingPickerBase):
    CATEGORY_KEY = "dress"
    DESCRIPTION = "连衣裙标签选择：从连衣裙列表里选一个，或随机抽一个。"


class GlovesPicker(_ClothingPickerBase):
    CATEGORY_KEY = "gloves"
    DESCRIPTION = "手套标签选择：从手套列表里选一个，或随机抽一个。"


class TopPicker(_ClothingPickerBase):
    CATEGORY_KEY = "top"
    DESCRIPTION = "上衣标签选择：从上衣列表里选一个，或随机抽一个。"


NODE_SPECS = (
    ("MyClothingHat", "KKR 帽子选择", HatPicker),
    ("MyClothingAccessory", "KKR 配饰选择", AccessoryPicker),
    ("MyClothingSocks", "KKR 袜子选择", SocksPicker),
    ("MyClothingShoes", "KKR 鞋子选择", ShoesPicker),
    ("MyClothingSkirt", "KKR 裙子选择", SkirtPicker),
    ("MyClothingDress", "KKR 连衣裙选择", DressPicker),
    ("MyClothingGloves", "KKR 手套选择", GlovesPicker),
    ("MyClothingTop", "KKR 上衣选择", TopPicker),
)

NODE_CLASS_MAPPINGS = {node_id: cls for node_id, _, cls in NODE_SPECS}
NODE_DISPLAY_NAME_MAPPINGS = {node_id: name for node_id, name, _ in NODE_SPECS}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "tag_list", "load_all_tags"]
