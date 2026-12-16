import json
import os
import random
import re
import threading

import folder_paths


NODE_NAME = "POSPromptComposer"
DISPLAY_NAME = "KKR 结构化提示词"
CATEGORY = "KKR efficiency/提示词"


# ---------------------------------------------------------------------------
# 14 个分区（默认拼接顺序；实际顺序由前端拖拽结果 slot_order 决定）
# ---------------------------------------------------------------------------
SLOTS = (
    ("quality",   "质量"),
    ("style",     "画风"),
    ("material",  "材质描写"),
    ("char_name", "角色名字"),
    ("body",      "身体"),
    ("clothing",  "穿着"),
    ("clothing2", "穿着2"),
    ("pose",      "姿势"),
    ("camera",    "镜头/视角"),
    ("camera2",   "镜头2"),
    ("scene",     "场景"),
    ("man",       "男人"),
    ("nsfw",      "NSFW"),
    ("cum",       "CUM"),
)
SLOT_KEYS = tuple(k for k, _ in SLOTS)


# ---------------------------------------------------------------------------
# 视角预设兜底（view_presets.txt 缺失或为空时使用）
# ---------------------------------------------------------------------------
VIEW_PRESET_FALLBACK = (
    ("特写", "close-up shot", 1.0),
    ("半身", "bust shot, upper body", 1.0),
    ("中景", "medium shot, waist-up", 1.0),
    ("全身", "full body shot", 1.0),
    ("远景", "wide shot, full body", 1.0),
    ("正面", "shot from front, front view", 1.0),
    ("背面", "shot from behind, back view", 1.0),
    ("侧面", "shot from side, side view", 1.0),
    ("四分之三侧", "three-quarter view", 1.0),
    ("平视", "eye-level shot", 1.0),
    ("仰视", "low angle shot, shot from below", 1.0),
    ("俯视", "high angle shot, shot from above", 1.0),
    ("越肩", "over-the-shoulder shot", 1.0),
    ("第一人称", "first-person view", 1.0),
    ("侧影", "profile view", 1.0),
)

_PRESETS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "view_presets.txt")
_PRESETS_MTIME = None
_PRESETS_CACHE = None


def _read_presets_from_file():
    presets = []
    category = "默认"
    try:
        with open(_PRESETS_FILE, "r", encoding="utf-8-sig") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#"):
                    continue
                if line.startswith("[") and line.endswith("]"):
                    category = line[1:-1].strip() or "默认"
                    continue
                parts = [p.strip() for p in line.split("|")]
                name = parts[0] or ""
                tags = parts[1] if len(parts) > 1 and parts[1] else name
                strength = 1.0
                if len(parts) > 2 and parts[2]:
                    try:
                        strength = float(parts[2])
                    except ValueError:
                        strength = 1.0
                if name:
                    presets.append({
                        "name": name,
                        "tags": tags,
                        "strength": strength,
                        "category": category,
                    })
    except OSError:
        pass
    return presets


def refresh_view_presets(force=False):
    """每次执行前自动检测文件 mtime，文件变了就重新读取。"""
    global _PRESETS_MTIME, _PRESETS_CACHE
    try:
        mtime = os.path.getmtime(_PRESETS_FILE) if os.path.isfile(_PRESETS_FILE) else None
    except OSError:
        mtime = None
    if force or _PRESETS_CACHE is None or mtime != _PRESETS_MTIME:
        presets = _read_presets_from_file()
        if not presets:
            presets = [
                {"name": n, "tags": t, "strength": s, "category": "默认"}
                for n, t, s in VIEW_PRESET_FALLBACK
            ]
        _PRESETS_CACHE = presets
        _PRESETS_MTIME = mtime
    return _PRESETS_CACHE


def view_preset_list():
    return list(refresh_view_presets())


def view_preset_options():
    return ["—"] + [p["name"] for p in refresh_view_presets()]


def _find_preset(name):
    for p in refresh_view_presets():
        if p["name"] == name:
            return p
    return None


# ---------------------------------------------------------------------------
# 通配符扫描 / 解析
# ---------------------------------------------------------------------------
_WILDCARD_FILES = {}
_WILDCARD_DISPLAY = []
_LINES_CACHE = {}


def _collect_wildcard_dirs():
    dirs = []
    try:
        dirs.extend(folder_paths.get_folder_paths("wildcards"))
    except Exception:
        pass
    try:
        dirs.append(os.path.join(folder_paths.base_path, "models", "wildcards"))
    except Exception:
        pass
    dirs.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wildcards"))
    return [d for d in dirs if d and os.path.isdir(d)]


def _scan_wildcards():
    global _WILDCARD_FILES, _WILDCARD_DISPLAY
    _WILDCARD_FILES = {}
    seen = {}
    for d in _collect_wildcard_dirs():
        for root, _dirs, files in os.walk(d):
            for f in files:
                if not f.lower().endswith(".txt"):
                    continue
                full = os.path.join(root, f)
                rel = os.path.relpath(full, d)
                key = rel[:-4].replace("\\", "/")
                lkey = key.lower()
                if lkey not in seen:
                    seen[lkey] = key
                    _WILDCARD_FILES[lkey] = full
    _WILDCARD_DISPLAY = sorted(seen.values(), key=lambda x: x.lower())


def wildcard_keys():
    if not _WILDCARD_FILES:
        _scan_wildcards()
    return list(_WILDCARD_DISPLAY)


def _load_lines(key):
    if not _WILDCARD_FILES:
        _scan_wildcards()
    lkey = key.strip().lower()
    path = _WILDCARD_FILES.get(lkey)
    if path is None:
        candidate = key.strip()
        if not candidate.lower().endswith(".txt"):
            candidate += ".txt"
        if os.path.isfile(candidate):
            path = candidate
    if not path:
        return None
    if path in _LINES_CACHE:
        return _LINES_CACHE[path]
    lines = []
    for enc in ("utf-8", "utf-8-sig", "gbk", "latin-1"):
        try:
            with open(path, "r", encoding=enc) as f:
                lines = f.read().splitlines()
            break
        except (UnicodeDecodeError, OSError):
            continue
    out = [ln.strip() for ln in lines if ln.strip()]
    _LINES_CACHE[path] = out
    return out


# ---------------------------------------------------------------------------
# 固定 / 递增 / 递减 / 随机
# ---------------------------------------------------------------------------
_COUNTERS = {}
_COUNTER_LOCK = threading.Lock()


def _bump_counter(node_id, key):
    ck = (str(node_id), key)
    with _COUNTER_LOCK:
        _COUNTERS[ck] = _COUNTERS.get(ck, 0) + 1
        return _COUNTERS[ck]


def _pick_line(lines, mode, index, seed, node_id, key):
    n = len(lines)
    if n == 0:
        return ""
    mode = (mode or "random").strip().lower()
    if mode == "fixed":
        try:
            idx = int(index)
        except (TypeError, ValueError):
            idx = 0
        return lines[idx % n]
    if mode == "increment":
        counter = _bump_counter(node_id, key)
        return lines[(abs(int(seed)) + counter) % n]
    if mode == "decrement":
        counter = _bump_counter(node_id, key)
        return lines[(abs(int(seed)) - counter) % n]
    return random.choice(lines)


_TOKEN_RE = re.compile(r"__([\w.\-+/*\\]+?)__")


def _resolve_tokens(text, mode, index, seed, node_id, slot):
    def _rep(m):
        lines = _load_lines(m.group(1))
        if lines is None:
            return m.group(0)
        return _pick_line(lines, mode, index, seed, node_id, slot + "/" + m.group(1))

    return _TOKEN_RE.sub(_rep, text)


# ---------------------------------------------------------------------------
# 文本整理（按行处理，保留换行分隔符）
# ---------------------------------------------------------------------------
_PUNCT_MAP = str.maketrans({
    "，": ",", "。": ",", "、": ",", "；": ";", "：": ":",
    "！": "!", "？": "?", "（": "(", "）": ")", "“": '"', "”": '"',
})


def _sanitize(text):
    lines = text.split("\n")
    out = []
    for ln in lines:
        ln = ln.translate(_PUNCT_MAP)
        ln = re.sub(r"\s*,\s*", ", ", ln)
        ln = re.sub(r",{2,}", ",", ln)
        ln = re.sub(r"\(\s*,", "(", ln)
        ln = re.sub(r",\s*\)", ")", ln)
        ln = re.sub(r"[ \t]+", " ", ln).strip(" ,")
        if ln:
            out.append(ln)
    return "\n".join(out)


def _safe_json(value, fallback):
    if isinstance(value, (dict, list)):
        return value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            return parsed if parsed is not None else fallback
        except Exception:
            return fallback
    return fallback


# ---------------------------------------------------------------------------
# 节点
# ---------------------------------------------------------------------------
class POSPromptComposer:
    @classmethod
    def INPUT_TYPES(cls):
        optional = {key: ("STRING", {"forceInput": True}) for key, _ in SLOTS}
        return {
            "required": {
                "view_mode": (["外部输入", "内置预设"], {"default": "外部输入"}),
                # 由前端 JS 维护的隐藏 STRING（底部面板里的预设下拉）
                "view_preset": ("STRING", {"default": "—"}),
                "view_strength": ("FLOAT", {"default": 1.0, "min": 0.5, "max": 2.0, "step": 0.05}),
                "separator": (["逗号", "换行", "自定义"], {"default": "逗号"}),
                "separator_custom": ("STRING", {"default": ", "}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF}),
                "fix_punctuation": ("BOOLEAN", {"default": True}),
                # 隐藏 widget（前端 JS 维护）
                "slot_states": ("STRING", {"default": "{}"}),
                "wildcard_config": ("STRING", {"default": "{}"}),
                "slot_order": ("STRING", {"default": "[]"}),
            },
            "optional": optional,
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("STRING",) * (1 + len(SLOTS))
    RETURN_NAMES = ("text",) + tuple(k for k, _ in SLOTS)
    FUNCTION = "compose"
    CATEGORY = CATEGORY

    def compose(
        self,
        view_mode="外部输入",
        view_preset="—",
        view_strength=1.0,
        separator="逗号",
        separator_custom=", ",
        seed=0,
        fix_punctuation=True,
        slot_states="{}",
        wildcard_config="{}",
        slot_order="[]",
        unique_id="",
        **kwargs,
    ):
        refresh_view_presets()
        states = _safe_json(slot_states, {})
        wc = _safe_json(wildcard_config, {})
        order = _safe_json(slot_order, None)
        if isinstance(order, list):
            order = [k for k in order if k in SLOT_KEYS]
            for k in SLOT_KEYS:
                if k not in order:
                    order.append(k)
        else:
            order = list(SLOT_KEYS)

        try:
            seed = int(seed)
        except (TypeError, ValueError):
            seed = 0
        try:
            view_strength = float(view_strength)
        except (TypeError, ValueError):
            view_strength = 1.0

        if separator == "换行":
            sep = "\n"
        elif separator == "自定义":
            sep = separator_custom if isinstance(separator_custom, str) and separator_custom else ", "
        else:
            sep = ", "

        results = {k: "" for k in SLOT_KEYS}
        parts = []
        for key in order:
            if not states.get(key, True):
                continue

            text = kwargs.get(key)
            if text is None:
                text = ""
            if not isinstance(text, str):
                text = str(text)

            # 视角：内置预设 + 强度
            if key == "camera" and view_mode == "内置预设" and view_preset not in ("", "—"):
                preset = _find_preset(view_preset)
                if preset is not None:
                    tags = preset["tags"]
                    if abs(view_strength - 1.0) > 1e-6:
                        text = "({}:{})".format(tags, ("%g" % view_strength))
                    else:
                        text = tags

            # 槽位通配符
            cfg = wc.get(key) or {}
            wfile = str(cfg.get("file") or "").strip()
            wmode = str(cfg.get("mode") or "random").strip()
            try:
                windex = int(cfg.get("index") or 0)
            except (TypeError, ValueError):
                windex = 0

            if wfile:
                lines = _load_lines(wfile)
                if lines is not None:
                    resolved = _pick_line(lines, wmode, windex, seed, unique_id, key)
                    if resolved:
                        text = (text + ", " + resolved) if text.strip() else resolved

            # 内联 __通配符__
            if text.strip():
                text = _resolve_tokens(text, wmode, windex, seed, unique_id, key)

            if text and text.strip():
                clean = _sanitize(text) if fix_punctuation else text.strip()
                results[key] = clean
                parts.append(clean)

        joined = sep.join(parts)
        joined = _sanitize(joined) if fix_punctuation else joined.strip()
        return (joined,) + tuple(results[k] for k in SLOT_KEYS)


# ---------------------------------------------------------------------------
# POS-PromptV2：镜头/镜头2 可各自选择内置预设与强度
# ---------------------------------------------------------------------------
def _builtin_preset_text(preset, strength):
    """返回内置预设应用强度后的文本；未命中返回 None。"""
    if preset in ("", "—"):
        return None
    p = _find_preset(preset)
    if p is None:
        return None
    tags = p["tags"]
    try:
        strength = float(strength)
    except (TypeError, ValueError):
        strength = 1.0
    if abs(strength - 1.0) > 1e-6:
        return "({}:{})".format(tags, ("%g" % strength))
    return tags


class POSPromptComposerV2:
    @classmethod
    def INPUT_TYPES(cls):
        optional = {key: ("STRING", {"forceInput": True}) for key, _ in SLOTS}
        return {
            "required": {
                "camera_mode": (["外部输入", "内置预设"], {"default": "外部输入"}),
                # 由前端面板维护的隐藏 STRING 载体
                "camera_preset": ("STRING", {"default": "—"}),
                "camera_strength": ("FLOAT", {"default": 1.0, "min": 0.5, "max": 2.0, "step": 0.05}),
                "camera2_mode": (["外部输入", "内置预设"], {"default": "外部输入"}),
                "camera2_preset": ("STRING", {"default": "—"}),
                "camera2_strength": ("FLOAT", {"default": 1.0, "min": 0.5, "max": 2.0, "step": 0.05}),
                "separator": (["逗号", "换行", "自定义"], {"default": "逗号"}),
                "separator_custom": ("STRING", {"default": ", "}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF}),
                "fix_punctuation": ("BOOLEAN", {"default": True}),
                "slot_states": ("STRING", {"default": "{}"}),
                "wildcard_config": ("STRING", {"default": "{}"}),
                "slot_order": ("STRING", {"default": "[]"}),
            },
            "optional": optional,
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("STRING",) * (1 + len(SLOTS))
    RETURN_NAMES = ("text",) + tuple(k for k, _ in SLOTS)
    FUNCTION = "compose"
    CATEGORY = CATEGORY

    def compose(
        self,
        camera_mode="外部输入",
        camera_preset="—",
        camera_strength=1.0,
        camera2_mode="外部输入",
        camera2_preset="—",
        camera2_strength=1.0,
        separator="逗号",
        separator_custom=", ",
        seed=0,
        fix_punctuation=True,
        slot_states="{}",
        wildcard_config="{}",
        slot_order="[]",
        unique_id="",
        **kwargs,
    ):
        refresh_view_presets()
        states = _safe_json(slot_states, {})
        wc = _safe_json(wildcard_config, {})
        order = _safe_json(slot_order, None)
        if isinstance(order, list):
            order = [k for k in order if k in SLOT_KEYS]
            for k in SLOT_KEYS:
                if k not in order:
                    order.append(k)
        else:
            order = list(SLOT_KEYS)

        try:
            seed = int(seed)
        except (TypeError, ValueError):
            seed = 0

        if separator == "换行":
            sep = "\n"
        elif separator == "自定义":
            sep = separator_custom if isinstance(separator_custom, str) and separator_custom else ", "
        else:
            sep = ", "

        results = {k: "" for k in SLOT_KEYS}
        parts = []
        for key in order:
            if not states.get(key, True):
                continue

            text = kwargs.get(key)
            if text is None:
                text = ""
            if not isinstance(text, str):
                text = str(text)

            # 镜头 / 镜头2：各自独立的内置预设 + 强度
            if key == "camera":
                preset_text = (
                    _builtin_preset_text(camera_preset, camera_strength)
                    if camera_mode == "内置预设" else None
                )
                if preset_text is not None:
                    text = preset_text
            elif key == "camera2":
                preset_text = (
                    _builtin_preset_text(camera2_preset, camera2_strength)
                    if camera2_mode == "内置预设" else None
                )
                if preset_text is not None:
                    text = preset_text

            # 槽位通配符
            cfg = wc.get(key) or {}
            wfile = str(cfg.get("file") or "").strip()
            wmode = str(cfg.get("mode") or "random").strip()
            try:
                windex = int(cfg.get("index") or 0)
            except (TypeError, ValueError):
                windex = 0

            if wfile:
                lines = _load_lines(wfile)
                if lines is not None:
                    resolved = _pick_line(lines, wmode, windex, seed, unique_id, key)
                    if resolved:
                        text = (text + ", " + resolved) if text.strip() else resolved

            # 内联 __通配符__
            if text.strip():
                text = _resolve_tokens(text, wmode, windex, seed, unique_id, key)

            if text and text.strip():
                clean = _sanitize(text) if fix_punctuation else text.strip()
                results[key] = clean
                parts.append(clean)

        joined = sep.join(parts)
        joined = _sanitize(joined) if fix_punctuation else joined.strip()
        return (joined,) + tuple(results[k] for k in SLOT_KEYS)


NODE_CLASS_MAPPINGS = {
    NODE_NAME: POSPromptComposer,
    "POSPromptComposerV2": POSPromptComposerV2,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    NODE_NAME: DISPLAY_NAME,
    "POSPromptComposerV2": "KKR 结构化提示词 V2",
}

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "view_preset_list",
    "refresh_view_presets",
    "wildcard_keys",
]
