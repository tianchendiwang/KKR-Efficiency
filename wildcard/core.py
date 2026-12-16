"""通配符解析核心：目录扫描、行选择、展开与命中明细。

设计约束：
- 目录顺序即优先级：用户目录在前，第三方包目录在后，同名 key 先到先得；
- 解析只依赖传入的 seed，预览与执行走同一条代码路径，随机模式下结果完全一致；
- 递增 / 递减使用「预看计数器」：预览只预看、不推进，执行才推进，
  所以预览显示的就是下一次执行会选中的行。
"""

from __future__ import annotations

import fnmatch
import os
import random
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple


MAX_TEXT_CHARS = 200_000
MAX_EXPAND_DEPTH = 24
MAX_PICKS = 256
SCAN_TTL_SECONDS = 2.0

MODE_RANDOM = "随机"
MODE_FIXED = "固定"
MODE_INCREMENT = "递增"
MODE_DECREMENT = "递减"
MODES = (MODE_RANDOM, MODE_FIXED, MODE_INCREMENT, MODE_DECREMENT)

BREAK_OFF = "关闭"
BREAK_KEEP = "保留"
BREAK_APPEND = "末尾追加"
BREAK_MODES = (BREAK_OFF, BREAK_KEEP, BREAK_APPEND)

# 与 Impact Pack 的命名规则保持一致：通配符名不能包含空白和结构性符号。
_TOKEN_RE = re.compile(r"__(?P<key>[^\s{}|$:#<>()\[\],]+?)__")
_QUANT_RE = re.compile(
    r"(?P<count>\d{1,3})#(?P<token>__(?P<key>[^\s{}|$:#<>()\[\],]+?)__)"
)
_WEIGHT_RE = re.compile(r"^\s*(?P<weight>\d+(?:\.\d+)?)::")
_MULTI_RE = re.compile(r"^(?P<range>\d{1,3}(?:-\d{1,3})?)\$\$(?P<rest>.*)$", re.S)
_BREAK_RE = re.compile(r"(?<![A-Za-z0-9_])BREAK(?![A-Za-z0-9_])", re.IGNORECASE)


def normalize_key(value: str) -> str:
    """Impact 风格归一化：反斜杠转斜杠、空格转短横、小写。"""
    return str(value).replace("\\", "/").replace(" ", "-").strip().lower()


def _short(value, limit: int) -> str:
    text = str(value)
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)] + "…"


def _split_weight(line: str) -> Tuple[str, float]:
    match = _WEIGHT_RE.match(line)
    if not match:
        return line, 1.0
    try:
        weight = float(match.group("weight"))
    except (TypeError, ValueError):
        weight = 1.0
    return line[match.end():], max(0.0, weight)


def _weighted_pick(items: Sequence[Tuple[str, float]], rng: random.Random) -> int:
    total = sum(weight for _, weight in items)
    if total <= 0:
        return rng.randrange(len(items))
    needle = rng.random() * total
    acc = 0.0
    for index, (_, weight) in enumerate(items):
        acc += weight
        if needle < acc:
            return index
    return len(items) - 1


def _read_lines(path: str) -> List[str]:
    text: Optional[str] = None
    for encoding in ("utf-8-sig", "utf-8", "gbk", "latin-1"):
        try:
            with open(path, "r", encoding=encoding) as handle:
                text = handle.read()
            break
        except (UnicodeDecodeError, LookupError):
            continue
        except OSError:
            return []
    if text is None:
        return []

    lines: List[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        lines.append(line)
    return lines


def _dedupe_paths(paths: Sequence[str]) -> List[str]:
    seen = set()
    out: List[str] = []
    for path in paths:
        if not path:
            continue
        try:
            key = os.path.normcase(os.path.abspath(path))
        except OSError:
            continue
        if key in seen:
            continue
        seen.add(key)
        out.append(path)
    return out


def wildcard_roots() -> List[str]:
    """按优先级返回通配符根目录（只返回真实存在的目录）。"""
    roots: List[str] = []
    base: Optional[str] = None

    # 环境变量优先，便于临时挂载其它目录
    env_paths = os.environ.get("KKR_WILDCARD_PATHS", "")
    for part in env_paths.split(os.pathsep):
        part = part.strip()
        if part:
            roots.append(os.path.expanduser(os.path.expandvars(part)))

    try:
        import folder_paths

        base = getattr(folder_paths, "base_path", None)
        try:
            roots.extend(folder_paths.get_folder_paths("wildcards"))
        except Exception:
            pass
    except Exception:
        pass

    package_dir = os.path.dirname(os.path.abspath(__file__))

    if base:
        roots.append(os.path.join(base, "wildcards"))
        roots.append(os.path.join(base, "models", "wildcards"))
    roots.append(os.path.join(package_dir, "wildcards"))

    custom_nodes = os.path.dirname(os.path.dirname(package_dir))
    for relative in (
        "ComfyUI-Impact-Pack/custom_wildcards",
        "ComfyUI-Impact-Pack/wildcards",
        "ComfyUI-Easy-Use/wildcards",
    ):
        roots.append(os.path.join(custom_nodes, *relative.split("/")))

    # Impact Pack 允许在 impact-pack.ini 里改 custom_wildcards 路径，跟着一起扫。
    impact_ini = os.path.join(custom_nodes, "ComfyUI-Impact-Pack", "impact-pack.ini")
    if os.path.isfile(impact_ini):
        try:
            import configparser

            parser = configparser.ConfigParser()
            parser.read(impact_ini, encoding="utf-8")
            configured = parser.get("default", "custom_wildcards", fallback="")
            configured = configured.strip().strip("'\"")
            if configured:
                roots.append(os.path.expanduser(os.path.expandvars(configured)))
        except Exception:
            pass

    # 用户自定义路径文件：每行一个目录，# 开头为注释；相对路径按 ComfyUI 根目录解析
    extra_file = os.path.join(package_dir, "wildcard_paths.txt")
    if os.path.isfile(extra_file):
        try:
            with open(extra_file, "r", encoding="utf-8-sig") as handle:
                for raw in handle:
                    line = raw.strip()
                    if not line or line.startswith("#"):
                        continue
                    line = os.path.expanduser(os.path.expandvars(line))
                    if not os.path.isabs(line):
                        line = os.path.join(base or package_dir, line)
                    roots.append(line)
        except OSError:
            pass

    return _dedupe_paths([root for root in roots if root and os.path.isdir(root)])


class WildcardIndex:
    """通配符文件索引；带 TTL，文件改动最多 2 秒后生效。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._files: Dict[str, str] = {}
        self._display: Dict[str, str] = {}
        self._lines: Dict[str, Tuple[Tuple[int, int], List[str]]] = {}
        self._stamp: Tuple[int, int] = (0, 0)
        self._last_scan = 0.0

    def _ensure_locked(self, force: bool = False) -> None:
        now = time.monotonic()
        if force or not self._files or now - self._last_scan >= SCAN_TTL_SECONDS:
            self._scan_locked()

    def _scan_locked(self) -> None:
        files: Dict[str, str] = {}
        display: Dict[str, str] = {}
        count = 0
        newest = 0

        for root in wildcard_roots():
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = sorted(
                    name for name in dirnames if not name.startswith(".")
                )
                for filename in sorted(filenames):
                    if not filename.lower().endswith(".txt"):
                        continue
                    full = os.path.join(dirpath, filename)
                    relative = os.path.relpath(full, root).replace("\\", "/")
                    key = normalize_key(relative[:-4])
                    if not key or key in files:
                        continue
                    try:
                        stat = os.stat(full)
                    except OSError:
                        continue
                    files[key] = full
                    display[key] = relative[:-4]
                    count += 1
                    newest = max(newest, stat.st_mtime_ns)

        self._files = files
        self._display = display
        self._stamp = (count, newest)
        self._last_scan = time.monotonic()

    def refresh(self) -> None:
        with self._lock:
            self._ensure_locked(force=True)

    def size(self) -> int:
        with self._lock:
            self._ensure_locked()
            return len(self._files)

    def stamp(self) -> Tuple[int, int]:
        with self._lock:
            self._ensure_locked()
            return self._stamp

    def keys(self) -> List[str]:
        """返回所有可用的通配符 key（相对路径、不含 .txt）。"""
        with self._lock:
            self._ensure_locked()
            return sorted(self._files.keys())

    def find(self, key: str) -> Tuple[List[str], str]:
        """返回 (文件路径列表, 展示用来源)。精确命中优先，其次后缀 / 通配符匹配。"""
        normalized = normalize_key(key)
        with self._lock:
            self._ensure_locked()
            if normalized in self._files:
                return [self._files[normalized]], self._display[normalized]

            if "*" in normalized or "?" in normalized:
                matches = sorted(
                    name
                    for name in self._files
                    if fnmatch.fnmatchcase(name, normalized)
                )
                if not matches:
                    matches = sorted(
                        name
                        for name in self._files
                        if fnmatch.fnmatchcase(name.rsplit("/", 1)[-1], normalized)
                    )
            else:
                matches = sorted(
                    name
                    for name in self._files
                    if name.endswith("/" + normalized)
                )

            if not matches:
                return [], ""

            paths = [self._files[name] for name in matches]
            names = [self._display[name] for name in matches]
            if len(names) == 1:
                source = names[0]
            elif len(names) <= 3:
                source = " + ".join(names)
            else:
                source = "、".join(names[:3]) + f" 等 {len(names)} 个文件"
            return paths, source

    def lines(self, path: str) -> List[str]:
        try:
            stat = os.stat(path)
        except OSError:
            return []
        signature = (stat.st_mtime_ns, stat.st_size)
        with self._lock:
            cached = self._lines.get(path)
            if cached is not None and cached[0] == signature:
                return cached[1]
            data = _read_lines(path)
            self._lines[path] = (signature, data)
            return data


INDEX = WildcardIndex()


# 递增 / 递减计数器：按 (节点, 通配符名) 计数；预览只读不写。
_COUNTERS: Dict[Tuple[str, str], int] = {}
_COUNTER_LOCK = threading.Lock()


def _counter(node_id: str, key: str, advance: bool) -> int:
    slot = (str(node_id), normalize_key(key))
    with _COUNTER_LOCK:
        current = _COUNTERS.get(slot, 0)
        nxt = current + 1
        if advance:
            _COUNTERS[slot] = nxt
        return nxt


def reset_counters() -> None:
    with _COUNTER_LOCK:
        _COUNTERS.clear()


@dataclass
class _State:
    rng: random.Random
    mode: str
    index: int
    seed: int
    node_id: str
    advance: bool
    picks: List[dict] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)
    warned: set = field(default_factory=set)
    budget: int = MAX_PICKS

    def warn(self, message: str) -> None:
        if message in self.warned:
            return
        self.warned.add(message)
        self.warnings.append(message)


@dataclass
class ResolveResult:
    text: str
    picks: List[dict]
    warnings: List[str]
    wildcard_count: int
    mode: str
    seed: int
    break_mode: str


def _drop_comment_lines(text: str) -> str:
    kept = [line for line in text.split("\n") if not line.lstrip().startswith("#")]
    return "\n".join(kept)


def _match_brace(text: str, start: int) -> int:
    depth = 0
    for index in range(start, len(text)):
        char = text[index]
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return index
    return -1


def _split_top(body: str) -> List[str]:
    parts: List[str] = []
    depth = 0
    last = 0
    for index, char in enumerate(body):
        if char == "{":
            depth += 1
        elif char == "}":
            depth = max(0, depth - 1)
        elif char == "|" and depth == 0:
            parts.append(body[last:index])
            last = index + 1
    parts.append(body[last:])
    return parts


def _parse_count(spec: str, rng: random.Random) -> int:
    if "-" in spec:
        low_text, high_text = spec.split("-", 1)
        try:
            low, high = int(low_text), int(high_text)
        except ValueError:
            return 1
        low, high = min(low, high), max(low, high)
        return rng.randint(max(1, low), max(1, high))
    try:
        return max(1, int(spec))
    except ValueError:
        return 1


def _choose_brace(body: str, state: _State) -> Optional[Tuple[str, dict]]:
    options = _split_top(body)
    if len(options) < 2:
        return None

    count: Optional[int] = None
    separator = " "
    first = options[0]
    multi = _MULTI_RE.match(first)
    if multi:
        count = _parse_count(multi.group("range"), state.rng)
        rest = multi.group("rest")
        chunks = rest.split("$$", 1)
        if len(chunks) == 2:
            separator = chunks[0] or " "
            options = [chunks[1]] + options[1:]
        else:
            options = [rest] + options[1:]

    items = [_split_weight(option) for option in options]
    items = [item for item in items if item[0] != ""]
    if not items:
        return None

    if count is None:
        position = _weighted_pick(items, state.rng)
        value = items[position][0]
        return value, {
            "index": position + 1,
            "total": len(items),
            "count": 0,
        }

    count = max(1, min(count, len(items)))
    pool = list(range(len(items)))
    chosen: List[int] = []
    for _ in range(count):
        position = _weighted_pick([items[index] for index in pool], state.rng)
        chosen.append(pool.pop(position))
    values = [items[index][0] for index in chosen]
    return separator.join(values), {
        "index": 0,
        "total": len(items),
        "count": len(chosen),
        "indexes": [index + 1 for index in chosen],
    }


def _expand_braces(text: str, state: _State) -> str:
    index = 0
    while index < len(text) and state.budget > 0:
        if text[index] != "{":
            index += 1
            continue
        end = _match_brace(text, index)
        if end < 0:
            break
        original = text[index: end + 1]
        chosen = _choose_brace(text[index + 1: end], state)
        if chosen is None:
            index += 1
            continue
        replacement, meta = chosen
        if replacement == original:
            index += 1
            continue
        state.picks.append(
            {
                "kind": "option",
                "token": _short(original, 120),
                "key": "",
                "value": _short(replacement, 400),
                "index": meta["index"],
                "total": meta["total"],
                "count": meta["count"],
                "source": "",
            }
        )
        state.budget -= 1
        text = text[:index] + replacement + text[end + 1:]
    return text


def _pick_line(
    state: _State,
    key: str,
    lines: Sequence[str],
) -> Optional[Tuple[str, int, int]]:
    items = [_split_weight(line) for line in lines]
    if not items:
        return None
    total = len(items)

    if state.mode == MODE_FIXED:
        position = state.index % total
    elif state.mode in (MODE_INCREMENT, MODE_DECREMENT):
        tick = _counter(state.node_id, key, state.advance)
        if state.mode == MODE_INCREMENT:
            position = (abs(state.seed) + tick) % total
        else:
            position = (abs(state.seed) - tick) % total
    else:
        position = _weighted_pick(items, state.rng)

    return items[position][0], position + 1, total


def _merged_lines(paths: Sequence[str]) -> List[str]:
    lines: List[str] = []
    for path in paths:
        lines.extend(INDEX.lines(path))
    return lines


def _expand_tokens(text: str, state: _State) -> str:
    def replace_quantifier(match: re.Match) -> str:
        if state.budget <= 0:
            return match.group(0)
        key = match.group("key")
        paths, source = INDEX.find(key)
        if not paths:
            state.warn(f"未找到通配符：__{key}__")
            return match.group(0)
        lines = _merged_lines(paths)
        if not lines:
            state.warn(f"通配符文件为空：{source}")
            return match.group(0)

        count = max(1, min(int(match.group("count")), len(lines), 32))
        indexes = sorted(state.rng.sample(range(len(lines)), count))
        values = [_split_weight(lines[index])[0] for index in indexes]
        value = ", ".join(values)
        state.picks.append(
            {
                "kind": "wildcard",
                "token": _short(match.group(0), 120),
                "key": key,
                "value": _short(value, 400),
                "index": indexes[0] + 1,
                "total": len(lines),
                "count": count,
                "source": source,
            }
        )
        state.budget -= 1
        return value

    text = _QUANT_RE.sub(replace_quantifier, text)

    def replace_token(match: re.Match) -> str:
        if state.budget <= 0:
            return match.group(0)
        key = match.group("key")
        paths, source = INDEX.find(key)
        if not paths:
            state.warn(f"未找到通配符：__{key}__")
            return match.group(0)
        lines = _merged_lines(paths)
        if not lines:
            state.warn(f"通配符文件为空：{source}")
            return match.group(0)

        picked = _pick_line(state, key, lines)
        if picked is None:
            return match.group(0)
        value, position, total = picked
        if value == match.group(0):
            state.warn(f"通配符自引用：__{key}__")
            return match.group(0)
        state.picks.append(
            {
                "kind": "wildcard",
                "token": _short(match.group(0), 120),
                "key": key,
                "value": _short(value, 400),
                "index": position,
                "total": total,
                "count": 0,
                "source": source,
            }
        )
        state.budget -= 1
        return value

    return _TOKEN_RE.sub(replace_token, text)


def _strip_break(text: str) -> str:
    """去掉 BREAK 标记，并清掉它留下的空逗号。"""
    value = _BREAK_RE.sub(", ", text)
    value = re.sub(r"(?:,\s*){2,}", ", ", value)
    value = re.sub(r"[ \t]*,[ \t]*", ", ", value)
    value = re.sub(r"^\s*,\s*", "", value)
    value = re.sub(r"\s*,\s*$", "", value)
    return value


def _apply_break_mode(text: str, mode: str) -> str:
    if mode == BREAK_KEEP:
        return text
    value = _strip_break(text)
    if mode == BREAK_APPEND and value.strip():
        return value.rstrip(" ,\n\t") + ", BREAK"
    return value


def resolve(
    text,
    *,
    seed: int = 0,
    mode: str = MODE_RANDOM,
    index: int = 0,
    break_mode: str = BREAK_OFF,
    node_id: str = "",
    advance: bool = False,
) -> ResolveResult:
    raw = "" if text is None else str(text)
    if len(raw) > MAX_TEXT_CHARS:
        raise ValueError(f"通配符文本过长：{len(raw)} 字符（上限 {MAX_TEXT_CHARS}）")
    try:
        seed = int(seed)
    except (TypeError, ValueError):
        seed = 0
    seed &= 0xFFFFFFFFFFFFFFFF
    try:
        index = int(index)
    except (TypeError, ValueError):
        index = 0
    if mode not in MODES:
        mode = MODE_RANDOM
    if break_mode not in BREAK_MODES:
        break_mode = BREAK_OFF

    state = _State(
        rng=random.Random(seed),
        mode=mode,
        index=index,
        seed=seed,
        node_id=str(node_id),
        advance=advance,
    )

    value = _drop_comment_lines(raw)
    for _ in range(MAX_EXPAND_DEPTH):
        before = value
        value = _expand_braces(value, state)
        value = _expand_tokens(value, state)
        if value == before:
            break
    else:
        state.warn(f"展开达到 {MAX_EXPAND_DEPTH} 层上限，可能存在循环引用")

    if state.budget <= 0:
        state.warn(f"命中数量达到上限 {MAX_PICKS}，其余通配符未展开")

    value = _apply_break_mode(value, break_mode)

    return ResolveResult(
        text=value,
        picks=state.picks,
        warnings=state.warnings,
        wildcard_count=INDEX.size(),
        mode=mode,
        seed=seed,
        break_mode=break_mode,
    )


def format_picks(picks: Sequence[dict]) -> str:
    if not picks:
        return "（没有命中通配符）"
    rows: List[str] = []
    for pick in picks:
        bits: List[str] = []
        if pick.get("count"):
            bits.append(f"{pick['count']} 项 / 共 {pick.get('total', 0)}")
        elif pick.get("index"):
            bits.append(f"第 {pick['index']} / 共 {pick.get('total', 0)}")
        if pick.get("source"):
            bits.append(str(pick["source"]))
        suffix = f"  [{' · '.join(bits)}]" if bits else ""
        rows.append(f"{pick.get('token', '')} → {pick.get('value', '')}{suffix}")
    return "\n".join(rows)


def index_stamp() -> Tuple[int, int]:
    return INDEX.stamp()


def available_count() -> int:
    return INDEX.size()


def wildcard_keys() -> List[str]:
    return INDEX.keys()


__all__ = [
    "MODES",
    "BREAK_APPEND",
    "BREAK_KEEP",
    "BREAK_MODES",
    "BREAK_OFF",
    "MODE_DECREMENT",
    "MODE_FIXED",
    "MODE_INCREMENT",
    "MODE_RANDOM",
    "ResolveResult",
    "available_count",
    "format_picks",
    "index_stamp",
    "normalize_key",
    "reset_counters",
    "resolve",
    "wildcard_keys",
    "wildcard_roots",
]
