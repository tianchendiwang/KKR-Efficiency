"""
Conditioning Rebalance ABC — 主体 / 增强 / 细节 三段条件调度

* A = 主体, B = 增强, C = 细节雕琢.
* ``mode`` picks the stage letters over the timeline:
      aba  -> a, b, a
      abc  -> a, b, c
      abac -> a, b, a, c
      abca -> a, b, c, a
* ``split1..3`` are boundaries in sampling steps; stage i covers
  [split_i-1, split_i).  The last stage ends at ``steps``, so the schedule
  never leaves a gap.
* The returned CONDITIONING is one list whose entries carry ``start_percent`` /
  ``end_percent``, so a single sampler switches stages automatically.
* No CFG handling: CFG is a sampler parameter and cannot be switched from a
  conditioning node.

Licensed under the Apache License, Version 2.0. See LICENSE.
"""
from __future__ import annotations

import logging

from typing import Dict, List, Sequence, Tuple

try:  # package import (ComfyUI) / direct import (tests)
    from .nodes_v1 import _resolve_source, merge_conditioning
except ImportError:
    from nodes_v1 import _resolve_source, merge_conditioning

MODES: Dict[str, Tuple[str, ...]] = {
    "aba": ("a", "b", "a"),
    "abc": ("a", "b", "c"),
    "abac": ("a", "b", "a", "c"),
    "abca": ("a", "b", "c", "a"),
}

STAGE_MERGE = ("progressive", "own")


def stage_boundaries(mode: str, steps: int, splits: Sequence[int]) -> List[Tuple[int, int]]:
    """Turn split points into contiguous [start, end) ranges with no gaps."""
    n = len(MODES[mode])
    steps = max(n, int(steps))
    raw = [int(s) for s in splits[: n - 1]]
    raw += [0] * (n - 1 - len(raw))

    bounds = [0]
    for idx, s in enumerate(raw):
        lo = bounds[-1] + 1
        hi = steps - (len(raw) - idx)  # keep one step for every later stage
        hi = max(lo, hi)
        bounds.append(max(lo, min(int(s), hi)))
    bounds.append(steps)

    return [(bounds[i], bounds[i + 1]) for i in range(n)]


def _merge_stack(stack: Sequence[str], conds: Dict[str, list]) -> list:
    out = conds[stack[0]]
    for letter in stack[1:]:
        out = merge_conditioning(
            out,
            conds[letter],
            order="a_then_b",
            priority_a=1.0,
            priority_b=1.0,
            renormalize_priority=False,
            pooled_from="a",
            merge_attention_mask=True,
        )
    return out


def _strip_schedule(cond: list) -> list:
    return [[t, {k: v for k, v in ex.items()
                 if k not in ("start_percent", "end_percent", "stage", "stage_range")}]
            for t, ex in cond]


def build_stages(
    conds: Dict[str, list],
    mode: str,
    steps: int,
    splits: Sequence[int],
    stage_merge: str = "progressive",
) -> List[dict]:
    """One dict per stage: letter, [start, end), and the merged (unscheduled) cond."""
    letters = MODES[mode]
    ranges = stage_boundaries(mode, steps, splits)

    stack: List[str] = []
    stages = []
    for letter, (start, end) in zip(letters, ranges):
        if stage_merge == "own":
            stack = [letter]
        else:
            stack = [letter] if (letter == "a" or not stack) else stack + [letter]
        stages.append({
            "letter": letter,
            "start": start,
            "end": end,
            "cond": _strip_schedule(_merge_stack(stack, conds)),
        })
    return stages


def build_schedule(
    conds: Dict[str, list],
    mode: str,
    steps: int,
    splits: Sequence[int],
    stage_merge: str = "progressive",
) -> list:
    """Return one CONDITIONING list with per-stage timestep ranges."""
    steps = max(1, int(steps))
    out = []
    for st in build_stages(conds, mode, steps, splits, stage_merge):
        s = st["start"] / steps
        e = st["end"] / steps
        for t, ex in st["cond"]:
            meta = dict(ex)
            meta["start_percent"] = s
            meta["end_percent"] = e
            meta["stage"] = st["letter"]
            meta["stage_range"] = (st["start"], st["end"])
            out.append([t, meta])
    return out


class ConditioningRebalanceABC:
    """条件重平衡 ABC：三段条件按步数区间调度，并输出总步数。"""

    @classmethod
    def INPUT_TYPES(cls):
        advanced = {"advanced": True}
        return {
            "required": {
                "text_a": (
                    "STRING",
                    {"multiline": True, "default": "", "dynamicPrompts": True,
                     "tooltip": "主体文本（A 段）。非空时用 clip 编码，并屏蔽 conditioning_a。"},
                ),
                "text_b": (
                    "STRING",
                    {"multiline": True, "default": "", "dynamicPrompts": True,
                     "tooltip": "增强文本（B 段）。非空时用 clip_b 编码（未接则用 clip），并屏蔽 conditioning_b。"},
                ),
                "text_c": (
                    "STRING",
                    {"multiline": True, "default": "", "dynamicPrompts": True,
                     "tooltip": "细节雕琢文本（C 段）。非空时用 clip_c 编码（未接则用 clip），并屏蔽 conditioning_c。"},
                ),
                "mode": (
                    list(MODES.keys()),
                    {"default": "aba",
                     "tooltip": "aba=A→B→A，abc=A→B→C，abac=A→B→A→C，abca=A→B→C→A。"},
                ),
            },
            "optional": {
                "clip": ("CLIP", {"tooltip": "主体文本使用的 CLIP；三段共用时只接这一个。"}),
                "clip_b": ("CLIP", {"tooltip": "增强文本可选的独立 CLIP；不接则共用 clip。"}),
                "clip_c": ("CLIP", {"tooltip": "细节文本可选的独立 CLIP；不接则共用 clip。"}),
                "conditioning_a": ("CONDITIONING", {"tooltip": "主体条件（可选）。text_a 非空时忽略。"}),
                "conditioning_b": ("CONDITIONING", {"tooltip": "增强条件（可选）。text_b 非空时忽略。"}),
                "conditioning_c": ("CONDITIONING", {"tooltip": "细节条件（可选）。text_c 非空时忽略。"}),
                "steps": (
                    "INT",
                    {"default": 20, "min": 4, "max": 80, "step": 1,
                     "tooltip": "总采样步数。输出到采样器的 steps。", **advanced},
                ),
                "split1": (
                    "INT",
                    {"default": 7, "min": 0, "max": 80, "step": 1,
                     "tooltip": "第 1/2 阶段的分界步。", **advanced},
                ),
                "split2": (
                    "INT",
                    {"default": 13, "min": 0, "max": 80, "step": 1,
                     "tooltip": "第 2/3 阶段的分界步。", **advanced},
                ),
                "split3": (
                    "INT",
                    {"default": 17, "min": 0, "max": 80, "step": 1,
                     "tooltip": "第 3/4 阶段的分界步（仅 abac / abca）。", **advanced},
                ),
                "stage_merge": (
                    list(STAGE_MERGE),
                    {"default": "progressive",
                     "tooltip": "progressive：B 段=主体+增强，C 段=主体+增强+细节；own：每段只用自己。", **advanced},
                ),
            },
        }

    RETURN_TYPES = ("CONDITIONING", "INT")
    RETURN_NAMES = ("conditioning", "steps")
    FUNCTION = "schedule"
    CATEGORY = "KKR efficiency/条件"
    DESCRIPTION = (
        "Schedule subject / enhancement / detail conditioning over step ranges "
        "(aba, abc, abac, abca) and output the ranged conditioning + total steps."
    )

    def schedule(
        self,
        text_a: str = "",
        text_b: str = "",
        text_c: str = "",
        mode: str = "aba",
        clip=None,
        clip_b=None,
        clip_c=None,
        conditioning_a=None,
        conditioning_b=None,
        conditioning_c=None,
        steps: int = 20,
        split1: int = 7,
        split2: int = 13,
        split3: int = 17,
        stage_merge: str = "progressive",
    ):
        if mode not in MODES:
            raise ValueError(f"mode must be one of {list(MODES)}, got {mode!r}")
        if stage_merge not in STAGE_MERGE:
            raise ValueError(
                f"stage_merge must be one of {list(STAGE_MERGE)}, got {stage_merge!r}"
            )

        conds = {
            "a": _resolve_source(text_a, conditioning_a, clip, "主体"),
            "b": _resolve_source(text_b, conditioning_b, clip_b or clip, "增强"),
            "c": _resolve_source(text_c, conditioning_c, clip_c or clip, "细节雕琢"),
        }

        steps = max(4, min(80, int(steps)))
        scheduled = build_schedule(conds, mode, steps, [split1, split2, split3], stage_merge)

        summary = []
        for e in scheduled:
            ids = e[1].get("t5xxl_ids")
            summary.append((
                e[1].get("stage"),
                e[1].get("stage_range"),
                int(ids.shape[0]) if ids is not None else None,
            ))
        logging.info(
            "ConditioningRebalanceABC: mode=%s merge=%s steps=%d stages=%s",
            mode, stage_merge, steps, summary,
        )

        return (scheduled, steps)
