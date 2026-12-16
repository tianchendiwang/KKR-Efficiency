# -*- coding: utf-8 -*-
"""
KKR Character Select - 角色数据与分类引擎

数据来源:
    data/wai_characters.csv       WAI 角色表 (中文名, 英文 tag)
    data/wai_tag_assist.json      原作者维护的补充标注 (male / no humans / anthro ...)
    data/series_rules.txt         按作品分类: female / male / inhuman
    data/female.txt / male.txt / inhuman.txt   角色级性别分类
    data/age_series_rules.txt     按作品划分女性年龄段
    data/age_mature.txt / age_young.txt / age_loli.txt   角色级年龄段

分类优先级:
    性别: 角色清单 > 作品规则 > 原作者 tag_assist > 关键词规则 > 默认女性
    年龄: 角色清单 > 作品规则 > 关键词规则 > 默认"少女"

生成的分类结果保存在 data/character_categories.csv
(中文名, 英文 tag, 性别分类, 年龄段), 节点运行时会自动读取。
"""

from __future__ import annotations

import json
import os
import re

PACK_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(PACK_DIR, "data")

RAW_CSV = os.path.join(DATA_DIR, "wai_characters.csv")
CATEGORY_CSV = os.path.join(DATA_DIR, "character_categories.csv")
TAG_ASSIST_JSON = os.path.join(DATA_DIR, "wai_tag_assist.json")
SERIES_RULES_FILE = os.path.join(DATA_DIR, "series_rules.txt")
AGE_SERIES_RULES_FILE = os.path.join(DATA_DIR, "age_series_rules.txt")
SETTINGS_FILE = os.path.join(DATA_DIR, "settings.json")

CATEGORIES = ("female", "male", "inhuman")
AGE_GROUPS = ("mature", "young", "loli")
AGE_DEFAULT = "young"
RANDOM_ENTRY = "random"

OVERRIDE_FILES = {
    "female": os.path.join(DATA_DIR, "female.txt"),
    "male": os.path.join(DATA_DIR, "male.txt"),
    "inhuman": os.path.join(DATA_DIR, "inhuman.txt"),
}

AGE_OVERRIDE_FILES = {
    "mature": os.path.join(DATA_DIR, "age_mature.txt"),
    "young": os.path.join(DATA_DIR, "age_young.txt"),
    "loli": os.path.join(DATA_DIR, "age_loli.txt"),
}

DEFAULT_SETTINGS = {
    "group_by_series": True,
    "enable_all_female_node": False,
}

# ---------------------------------------------------------------------------
# 性别关键词规则
# ---------------------------------------------------------------------------

INHUMAN_WORDS = (
    "no humans", "no human", "non-human", "nonhuman",
    "pokemon", "pokémon", "digimon", "yokai watch", "kemono", "furry", "anthro",
    "creature", "monster", "dragon", "dinosaur", "kaiju", "alien", "zombie", "ghost",
    "animal", "beast", "pet", "mascot", "plushie", "plush",
    "cat", "kitten", "neko", "dog", "puppy", "inu", "wolf", "fox", "kitsune", "rabbit",
    "bunny", "hare", "bird", "eagle", "owl", "hawk", "falcon", "penguin", "swan", "duck",
    "chicken", "rooster", "crow", "raven", "sparrow", "horse", "pony", "unicorn",
    "pegasus", "cow", "bull", "sheep", "lamb", "goat", "pig", "boar", "deer", "moose",
    "raccoon", "squirrel", "hedgehog", "lion", "tiger", "leopard", "cheetah", "panther",
    "bear", "panda", "koala", "monkey", "gorilla", "elephant", "giraffe", "hippo",
    "rhino", "camel", "llama", "alpaca", "kangaroo", "mouse", "rat", "hamster",
    "ferret", "weasel", "otter", "seal", "walrus", "dolphin", "whale", "shark", "fish",
    "octopus", "squid", "jellyfish", "crab", "lobster", "shrimp", "starfish",
    "snake", "cobra", "lizard", "gecko", "chameleon", "crocodile", "alligator",
    "turtle", "tortoise", "frog", "toad", "salamander", "insect", "bug", "bee", "wasp",
    "ant", "spider", "scorpion", "butterfly", "moth", "dragonfly", "beetle", "snail", "worm",
    "robot", "mecha", "android", "gundam", "mobile suit", "drone", "machine",
)

MALE_WORDS = (
    "1boy", "boy", "male", "man", "gentleman", "guy", "father", "papa", "dad",
    "king", "prince", "brother", "uncle", "grandfather", "grandpa", "husband",
    "boyfriend", "son", "elder brother", "sir", "mr.", "shota", "bara", "otoko",
)

INHUMAN_SERIES = (
    "(pokemon)", "(pokémon)", "(digimon)", "(kemono friends)", "(my little pony)",
    "(sanrio)", "(neopets)", "(animal crossing)", "(pikmin)", "(sonic the hedgehog)",
    "(kirby)", "(splatoon)", "(rayman)", "(pac-man)", "(pacman)", "(angry birds)",
    "(peanuts)", "(tom and jerry)", "(looney tunes)", "(winnie the pooh)",
    "(chiikawa)", "(sumikko gurashi)", "(yo-kai watch)", "(agumon)",
)

_INHUMAN_RE = [(w, re.compile(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])")) for w in INHUMAN_WORDS]
_MALE_RE = [(w, re.compile(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])")) for w in MALE_WORDS]


def _default_heuristic(en_tag: str):
    """返回 'inhuman' / 'male' / None(默认女性)。"""
    tag = en_tag.lower().strip()

    for _word, pattern in _INHUMAN_RE:
        if pattern.search(tag):
            return "inhuman"
    for series in INHUMAN_SERIES:
        if series in tag:
            return "inhuman"
    for _word, pattern in _MALE_RE:
        if pattern.search(tag):
            return "male"
    return None


# ---------------------------------------------------------------------------
# 年龄关键词规则
# ---------------------------------------------------------------------------

LOLI_WORDS = (
    "loli", "little girl", "child", "kid", "elementary", "kindergarten",
    "toddler", "baby", "grade school", "preschool", "young girl", "underage",
)

MATURE_WORDS = (
    "mature", "adult", "mother", "mom", "milf", "onee-san", "oneesan",
    "teacher", "professor", "queen", "empress", "widow",
    "lady", "woman", "wife",
)

_LOLI_RE = [(w, re.compile(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])")) for w in LOLI_WORDS]
_MATURE_RE = [(w, re.compile(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])")) for w in MATURE_WORDS]

AGE_CN_HINTS = (
    ("loli", ("萝莉", "幼女")),
    ("mature", ("熟女", "人妻", "妈妈", "母亲")),
)


def _age_heuristic(en_tag: str, cn_name: str = ""):
    tag = en_tag.lower().strip()
    for _word, pattern in _LOLI_RE:
        if pattern.search(tag):
            return "loli"
    for _word, pattern in _MATURE_RE:
        if pattern.search(tag):
            return "mature"
    for group, hints in AGE_CN_HINTS:
        if any(hint in cn_name for hint in hints):
            return group
    return None


# ---------------------------------------------------------------------------
# 作品名归一化(把 Fate 各系列合并成一组,方便在节点列表里查找)
# ---------------------------------------------------------------------------

SERIES_FAMILY_RULES = (
    (re.compile(r"^fate(\b|/| )"), "Fate"),
    (re.compile(r"^honkai(\b| )"), "Honkai"),
    (re.compile(r"^arknights(\b| )"), "Arknights"),
    (re.compile(r"^pok(e|é)mon(\b| )"), "Pokemon"),
    (re.compile(r"^blue archive(\b| )"), "Blue Archive"),
    (re.compile(r"^idolmaster(\b| )"), "Idolmaster"),
    (re.compile(r"^(final fantasy|ff\d)"), "Final Fantasy"),
    (re.compile(r"^(dragon quest|dq\d)"), "Dragon Quest"),
    (re.compile(r"^sao(\b|-)"), "Sword Art Online"),
    (re.compile(r"^love live"), "Love Live"),
    (re.compile(r"^kancolle(\b| )"), "Kancolle"),
    (re.compile(r"^azur lane(\b| )"), "Azur Lane"),
    (re.compile(r"^girls'? frontline"), "Girls' Frontline"),
    (re.compile(r"^touhou(\b| )"), "Touhou"),
    (re.compile(r"^genshin impact"), "Genshin Impact"),
    (re.compile(r"^umamusume"), "Umamusume"),
    (re.compile(r"^nikke"), "Nikke"),
    (re.compile(r"^league of legends"), "League of Legends"),
    (re.compile(r"^persona( |\d)"), "Persona"),
    (re.compile(r"^granblue fantasy"), "Granblue Fantasy"),
    (re.compile(r"^fire emblem"), "Fire Emblem"),
    (re.compile(r"^(project moon|limbus company)"), "Project Moon"),
    (re.compile(r"^xenoblade"), "Xenoblade"),
    (re.compile(r"^senran kagura"), "Senran Kagura"),
    (re.compile(r"^neptunia"), "Neptunia"),
    (re.compile(r"^tekken"), "Tekken"),
    (re.compile(r"^street fighter"), "Street Fighter"),
    (re.compile(r"^kingdom hearts"), "Kingdom Hearts"),
    (re.compile(r"^re zero"), "Re:Zero"),
    (re.compile(r"^konosuba"), "Konosuba"),
    (re.compile(r"^sousou no frieren"), "Frieren"),
    (re.compile(r"^wuthering waves"), "Wuthering Waves"),
    (re.compile(r"^zenless zone zero"), "Zenless Zone Zero"),
    (re.compile(r"^princess connect"), "Princess Connect"),
    (re.compile(r"^vocaloid"), "Vocaloid"),
    (re.compile(r"^overwatch"), "Overwatch"),
    (re.compile(r"^(marvel|x-men|spider-)"), "Marvel"),
    (re.compile(r"^dc(\b| )"), "DC"),
    (re.compile(r"^naruto"), "Naruto"),
    (re.compile(r"^bleach"), "Bleach"),
    (re.compile(r"^one piece"), "One Piece"),
    (re.compile(r"^dragon ball"), "Dragon Ball"),
    (re.compile(r"^chainsaw man"), "Chainsaw Man"),
    (re.compile(r"^jujutsu kaisen"), "Jujutsu Kaisen"),
    (re.compile(r"^kimetsu no yaiba"), "Demon Slayer"),
    (re.compile(r"^boku no hero academia"), "My Hero Academia"),
    (re.compile(r"^shingeki no kyojin"), "Attack on Titan"),
    (re.compile(r"^hololive"), "Hololive"),
    (re.compile(r"^nijisanji"), "Nijisanji"),
)

_PAREN_RE = re.compile(r"\(([^()]*)\)")

# 括号里这些是服装 / 形态 / 属性标记,不是作品名,分组时要跳过
NON_SERIES_MARKERS = {
    "1st costume", "2nd costume", "3rd costume", "4th costume",
    "casual", "loungewear", "young", "old design", "school uniform",
    "swimsuit", "summer", "winter", "spring", "autumn", "halloween",
    "new year", "christmas", "birthday", "pajamas", "sleepwear",
    "street", "streetwear", "sundress", "businesswoman", "marching band",
    "bunny", "maid", "cheer squad", "track", "band", "dress",
    "female", "male", "character", "human", "lily", "alter", "append",
    "gothic lolita", "jirai kei", "aristocrat kei", "fubukitek",
    "button-down", "oversized shirt", "on campus", "street casual",
    "refined dress", "shining spirit", "goth", "nurse", "work",
    "new design", "old costume", "formal", "uniform",
    "red dress", "black dress", "white dress", "impulse form",
    "brilliant summer", "decisive battle chaldea uniform",
    "polar chaldea uniform", "beast style", "swimsuit archer",
    "magic dream costume", "platinum star dress",
    "swimsuit of perpetual summer", "ver. shinjuku 1999",
    "summer 2020", "exceed mode", "post timeskip",
    "first ascension", "second ascension", "third ascension",
    "final ascension", "santa alter",
    "angel's song",
}

_MARKER_RE = re.compile(
    r"(costume|outfit|ascension|uniform|swimsuit|form\b|style\b|dress\b|"
    r"summer|winter|spring|autumn|timeskip|ver\.|mode\b|kei\b|lily\b|alter\b|"
    r"young\b|old\b|append\b)",
    re.I,
)


def _is_series_marker(value):
    return (
        value in NON_SERIES_MARKERS
        or bool(_MARKER_RE.search(value))
        or bool(re.fullmatch(r"\d{4}", value))
    )


def series_of(en_tag):
    """取 tag 里最后一个"像作品名"的括号,例如 'x (a) (fate)' -> '(fate)'。

    服装 / 形态类后缀((1st costume)、(casual) ...)会被跳过。
    """
    found = _PAREN_RE.findall(en_tag)
    for item in reversed(found):
        value = item.strip().lower()
        if value and not _is_series_marker(value):
            return "({})".format(value)
    return ""


def series_family(en_tag):
    """把 'fate/grand order'、'fate/extra' 统一成 'Fate'。

    返回用于显示和排序的作品名;没有作品信息时返回空字符串。
    """
    series = series_of(en_tag)
    if not series:
        return ""
    raw = series.strip("()").strip()
    for pattern, family in SERIES_FAMILY_RULES:
        if pattern.search(raw):
            return family
    return raw[:1].upper() + raw[1:] if raw else ""


# ---------------------------------------------------------------------------
# 数据读取
# ---------------------------------------------------------------------------

def _read_raw_pairs():
    """读取原始角色表,返回 [(中文名, 英文 tag), ...]"""
    pairs = []
    seen = set()
    with open(RAW_CSV, "r", encoding="utf-8-sig") as handle:
        for line in handle:
            line = line.rstrip("\r\n")
            if not line.strip() or "," not in line:
                continue
            cn_name, en_tag = line.split(",", 1)
            cn_name, en_tag = cn_name.strip(), en_tag.strip()
            if not cn_name or not en_tag or cn_name in seen:
                continue
            seen.add(cn_name)
            pairs.append((cn_name, en_tag))
    return pairs


def _read_override_file(path):
    """读取手动清单,支持 # 注释,忽略空行。"""
    items = set()
    if not os.path.isfile(path):
        return items
    with open(path, "r", encoding="utf-8-sig") as handle:
        for line in handle:
            line = line.split("#", 1)[0].strip()
            if line:
                items.add(line.lower())
    return items


def load_overrides():
    return {name: _read_override_file(path) for name, path in OVERRIDE_FILES.items()}


def load_age_overrides():
    return {name: _read_override_file(path) for name, path in AGE_OVERRIDE_FILES.items()}


def _load_rules_file(path, allowed):
    rules = []
    if not os.path.isfile(path):
        return rules
    with open(path, "r", encoding="utf-8-sig") as handle:
        for line in handle:
            line = line.split("#", 1)[0].strip()
            if not line or "|" not in line:
                continue
            kind, series = line.split("|", 1)
            kind, series = kind.strip().lower(), series.strip().lower()
            if kind in allowed and series:
                if not series.startswith("("):
                    series = "({})".format(series)
                rules.append((kind, series))
    return rules


def load_series_rules():
    """性别作品规则,格式: female | (kancolle)"""
    return _load_rules_file(SERIES_RULES_FILE, CATEGORIES)


def load_age_series_rules():
    """年龄作品规则,格式: young | (blue archive)"""
    return _load_rules_file(AGE_SERIES_RULES_FILE, AGE_GROUPS)


def load_settings():
    settings = dict(DEFAULT_SETTINGS)
    if os.path.isfile(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, "r", encoding="utf-8-sig") as handle:
                data = json.load(handle)
            if isinstance(data, dict):
                settings.update({k: v for k, v in data.items() if k in DEFAULT_SETTINGS})
        except (OSError, ValueError):
            pass
    return settings


def load_tag_assist():
    """原作者标注 -> {'male': {...}, 'inhuman': {...}, 'female': {...}}"""
    result = {name: set() for name in CATEGORIES}
    if not os.path.isfile(TAG_ASSIST_JSON):
        return result
    try:
        with open(TAG_ASSIST_JSON, "r", encoding="utf-8-sig") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        return result
    for tag, note in data.items():
        note = str(note).lower()
        if "no human" in note or "anthro" in note or "furry" in note:
            result["inhuman"].add(tag.strip().lower())
        elif "male" in note:
            result["male"].add(tag.strip().lower())
        elif "female" in note:
            result["female"].add(tag.strip().lower())
    return result


# ---------------------------------------------------------------------------
# 分类
# ---------------------------------------------------------------------------

def classify(en_tag, overrides=None, assist=None, series_rules=None):
    overrides = overrides if overrides is not None else load_overrides()
    assist = assist if assist is not None else load_tag_assist()
    series_rules = series_rules if series_rules is not None else load_series_rules()
    key = en_tag.strip().lower()

    for name in CATEGORIES:  # female > male > inhuman
        if key in overrides[name]:
            return name

    series = series_of(key)
    family = series_family(key)
    if series:
        for name, rule_series in series_rules:
            rule_family = series_family(rule_series)
            if rule_series == series or (family and family.lower() == rule_family.lower()):
                return name

    for name in CATEGORIES:
        if key in assist[name]:
            return name
    guess = _default_heuristic(key)
    return guess if guess else "female"


def classify_age(en_tag, cn_name="", overrides=None, series_rules=None):
    overrides = overrides if overrides is not None else load_age_overrides()
    series_rules = series_rules if series_rules is not None else load_age_series_rules()
    key = en_tag.strip().lower()

    for name in AGE_GROUPS:
        if key in overrides[name]:
            return name

    series = series_of(key)
    family = series_family(key)
    if series:
        for name, rule_series in series_rules:
            rule_family = series_family(rule_series)
            if rule_series == series or (family and family.lower() == rule_family.lower()):
                return name

    guess = _age_heuristic(key, cn_name)
    return guess if guess else AGE_DEFAULT


def build_category_table():
    """重新计算全部分类并写入 data/character_categories.csv。"""
    overrides = load_overrides()
    age_overrides = load_age_overrides()
    assist = load_tag_assist()
    series_rules = load_series_rules()
    age_series_rules = load_age_series_rules()

    duplicated = [tag for tag in set().union(*overrides.values())
                  if sum(tag in overrides[name] for name in CATEGORIES) > 1]
    duplicated_age = [tag for tag in set().union(*age_overrides.values())
                      if sum(tag in age_overrides[name] for name in AGE_GROUPS) > 1]

    rows = []
    stats = {name: 0 for name in CATEGORIES}
    age_stats = {name: 0 for name in AGE_GROUPS}
    for cn_name, en_tag in _read_raw_pairs():
        category = classify(en_tag, overrides, assist, series_rules)
        stats[category] += 1
        if category == "female":
            age_group = classify_age(en_tag, cn_name, age_overrides, age_series_rules)
            age_stats[age_group] += 1
        else:
            age_group = ""
        rows.append((cn_name, en_tag, category, age_group))

    tmp_path = CATEGORY_CSV + ".tmp"
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as handle:
        for cn_name, en_tag, category, age_group in rows:
            handle.write("{},{},{},{}\n".format(cn_name, en_tag, category, age_group))
    os.replace(tmp_path, CATEGORY_CSV)

    return {
        "total": len(rows),
        "stats": stats,
        "age_stats": age_stats,
        "manual": {name: len(items) for name, items in overrides.items()},
        "age_manual": {name: len(items) for name, items in age_overrides.items()},
        "series_rules": len(series_rules),
        "age_series_rules": len(age_series_rules),
        "duplicated_overrides": duplicated,
        "duplicated_age_overrides": duplicated_age,
    }


# ---------------------------------------------------------------------------
# 供节点调用
# ---------------------------------------------------------------------------

_CACHE = {}


def _needs_rebuild():
    """角色表 / 清单文件比分类结果新时,自动重新生成。"""
    if not os.path.isfile(CATEGORY_CSV):
        return True
    try:
        target = os.path.getmtime(CATEGORY_CSV)
    except OSError:
        return True
    watched = [RAW_CSV, TAG_ASSIST_JSON, SERIES_RULES_FILE, AGE_SERIES_RULES_FILE]
    watched += list(OVERRIDE_FILES.values()) + list(AGE_OVERRIDE_FILES.values())
    for path in watched:
        try:
            if os.path.getmtime(path) > target:
                return True
        except OSError:
            continue
    return False


def _load_table():
    if _needs_rebuild():
        info = build_category_table()
        print("[KKR Character Select] 分类表已更新: {} / {} (共 {} 个角色)".format(
            info["stats"], info["age_stats"], info["total"]))
    rows = []
    with open(CATEGORY_CSV, "r", encoding="utf-8-sig") as handle:
        for line in handle:
            line = line.rstrip("\r\n")
            parts = line.split(",")
            if len(parts) == 3:
                cn_name, en_tag, category = parts
                age_group = AGE_DEFAULT if category == "female" else ""
            elif len(parts) == 4:
                cn_name, en_tag, category, age_group = parts
            else:
                continue
            cn_name, en_tag = cn_name.strip(), en_tag.strip()
            category, age_group = category.strip(), age_group.strip()
            if not cn_name or not en_tag or category not in CATEGORIES:
                continue
            if category == "female" and age_group not in AGE_GROUPS:
                age_group = AGE_DEFAULT
            if category != "female":
                age_group = ""
            rows.append((cn_name, en_tag, category, age_group))
    return rows


def get_table(force_reload=False):
    if force_reload or "table" not in _CACHE:
        _CACHE["table"] = _load_table()
    return _CACHE["table"]


def get_character_entries(category, age_group=None):
    """返回 [(中文名, 英文 tag), ...]"""
    if category not in CATEGORIES:
        raise ValueError("未知分类: {}".format(category))
    if age_group is not None and age_group not in AGE_GROUPS:
        raise ValueError("未知年龄段: {}".format(age_group))
    return [
        (cn, en) for cn, en, cat, age in get_table()
        if cat == category and (age_group is None or age == age_group)
    ]


def _build_labels(category, age_group=None):
    """生成下拉框标签 -> 英文 tag 的映射(保证标签唯一)。"""
    settings = load_settings()
    grouped = bool(settings.get("group_by_series", True))
    items = []
    used = set()
    for cn_name, en_tag in get_character_entries(category, age_group):
        family = series_family(en_tag) if grouped else ""
        base = "{}｜{}".format(family, cn_name) if family else cn_name
        label = base
        suffix = 2
        while label in used:
            label = "{} ({})".format(base, suffix)
            suffix += 1
        used.add(label)
        sort_key = (0, family.lower(), cn_name) if family else (1, "", cn_name)
        items.append((sort_key, label, en_tag))
    items.sort(key=lambda item: item[0])
    return [(label, en_tag) for _key, label, en_tag in items]


def get_character_list(category, age_group=None):
    """返回下拉框内容,第一项为 random。"""
    return [RANDOM_ENTRY] + [label for label, _en in _build_labels(category, age_group)]


def get_character_dict(category, age_group=None):
    return dict(_build_labels(category, age_group))


def refresh():
    """重建分类表并刷新缓存。"""
    stats = build_category_table()
    get_table(force_reload=True)
    return stats


if __name__ == "__main__":
    info = build_category_table()
    print("总角色数:", info["total"])
    for name in CATEGORIES:
        print("  {:8s} {:5d}".format(name, info["stats"][name]))
    print("女性年龄段:")
    for name in AGE_GROUPS:
        print("  {:8s} {:5d}".format(name, info["age_stats"][name]))
    print("性别清单:", info["manual"])
    print("年龄清单:", info["age_manual"])
    if info["duplicated_overrides"]:
        print("重复性别分类:", info["duplicated_overrides"][:20])
    if info["duplicated_age_overrides"]:
        print("重复年龄分类:", info["duplicated_age_overrides"][:20])
