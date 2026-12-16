"""
Conditioning Rebalance v1 — 主体 + 增强 的条件合并

Input model
-----------
* A = 主体 (subject), B = 增强 (enhancement / material).
* Each side can come from a text string (encoded in-node with CLIP) or from an
  already-encoded CONDITIONING. A non-empty string wins and masks that side's
  conditioning input.
* ``clip_b`` is optional; when unconnected the enhancement text reuses ``clip``.

Why the merge has to be special
-------------------------------
Anima's text path is:

    out = llm_adapter(cross_attn, t5xxl_ids)   # queries = t5xxl_ids
    out = out * t5xxl_weights

The number of context tokens is decided by ``t5xxl_ids``, not by ``cross_attn``.
ComfyUI's core ConditioningConcat keeps only ``conditioning_to``'s extras, so the
second prompt's tokens are demoted to KV-only and its details are compressed away.

Why priority is implemented as token resampling
-----------------------------------------------
Scaling ``t5xxl_weights`` only scales the context vector. Anima's cross-attention
does ``k = RMSNorm(k_proj(context))``, so the key side is scale-invariant: attention
weights do not move at all, and only the value side scales before a gated residual
add. Measured on the real Attention module, a 1.0 -> 1.3 priority shifts the
cross-attn output by ~5%, which is visually invisible.

The only structural lever is how many tokens a segment contributes: duplicate
tokens to raise its attention mass, subsample to lower it. This node resamples
each segment on both axes (hidden/KV and T5/queries) by the same factor before
merging.

Licensed under the Apache License, Version 2.0. See LICENSE.
"""
from __future__ import annotations

import logging
from typing import Dict, List, Optional, Sequence, Tuple

import torch

ORDER_ACCEPTED = ("b_then_a", "a_then_b")
POOLED_SOURCES = ("a", "b")

# t5xxl_ids / t5xxl_weights live on the T5 token axis (Anima: 54 tokens for a
# 47-token Qwen hidden sequence). attention_mask lives on the hidden axis.
_T5_KEYS = ("t5xxl_ids", "t5xxl_weights")
_MASK_DEFAULT = ("ones", torch.float32)


def _seq_len(t: torch.Tensor) -> int:
    return int(t.shape[1]) if t.dim() >= 2 else 0


def _cat_seq(parts: Sequence[torch.Tensor]) -> torch.Tensor:
    if len(parts) == 1:
        return parts[0]
    dim = 0 if parts[0].dim() == 1 else -1
    return torch.cat(list(parts), dim=dim)


def _mask_fill(n: int, like: Optional[torch.Tensor]) -> torch.Tensor:
    shape: Tuple[int, ...] = (n,)
    device = None
    if like is not None:
        device = like.device
        if like.dim() >= 2:
            shape = (*like.shape[:-1], n)
    return torch.ones(shape, dtype=_MASK_DEFAULT[1], device=device)


def _context_len(cond) -> int:
    """Length of the sequence the LM adapter will actually emit (T5 axis)."""
    total = 0
    for t, ex in cond:
        ids = ex.get("t5xxl_ids")
        total += int(ids.shape[0]) if torch.is_tensor(ids) else _seq_len(t)
    return total


def _resample_axis(v: torch.Tensor, dim: int, factor: float) -> torch.Tensor:
    """Duplicate or drop entries along one axis, evenly spaced."""
    n = int(v.shape[dim])
    target = max(1, int(round(n * factor)))
    if target == n:
        return v
    idx = (torch.arange(target, device=v.device) * n) // target
    idx = idx.clamp(max=n - 1)
    return v.index_select(dim, idx)


def resample_conditioning(cond, factor: float):
    """Resample every token-axis payload of a CONDITIONING by ``factor``."""
    if cond is None or abs(float(factor) - 1.0) < 1e-6:
        return cond
    out = []
    for t, ex in cond:
        n_hidden = _seq_len(t)
        new_ex = {}
        for k, v in ex.items():
            if not torch.is_tensor(v):
                new_ex[k] = v
                continue
            if k == "pooled_output":
                new_ex[k] = v
                continue
            if v.dim() == 1:
                # T5 token axis (ids / weights)
                new_ex[k] = _resample_axis(v, 0, factor)
            elif v.dim() == 2 and int(v.shape[-1]) == n_hidden:
                # hidden axis (attention_mask and friends)
                new_ex[k] = _resample_axis(v, -1, factor)
            else:
                new_ex[k] = v
        out.append([_resample_axis(t, 1, factor), new_ex])
    return out


def _merge_extras(
    segs: List[Tuple[torch.Tensor, dict]],
    pooled_ex: dict,
    merge_attention_mask: bool,
) -> dict:
    """Stitch per-token extras across segments, in the same order as the tokens."""
    extras: dict = {}
    keys = set()
    for _, ex in segs:
        keys.update(ex.keys())

    first_by_key: Dict[str, torch.Tensor] = {}
    for _, ex in segs:
        for k, v in ex.items():
            if torch.is_tensor(v):
                first_by_key.setdefault(k, v)

    for k in sorted(keys):
        if k == "pooled_output":
            continue
        vals = [ex.get(k) for _, ex in segs]
        lens = [_seq_len(t) for t, _ in segs]

        if k in _T5_KEYS:
            if any(v is None for v in vals):
                # A segment without T5 metadata was never adapter-encoded and its
                # T5 token count is unknown; inventing ids would fabricate text.
                # Drop the key so Anima falls back to the raw hidden path.
                logging.warning(
                    "Conditioning Rebalance v1: dropping %s because one segment "
                    "does not carry it.", k,
                )
                continue
            extras[k] = _cat_seq(list(vals)).to(first_by_key[k].dtype)
            continue

        if k == "attention_mask":
            if not merge_attention_mask:
                first = next((v for v in vals if v is not None), None)
                if first is not None:
                    extras[k] = first
                continue
            if any(v is None for v in vals):
                like = first_by_key.get(k)
                vals = [
                    v if v is not None else _mask_fill(n, like)
                    for v, n in zip(vals, lens)
                ]
            extras[k] = _cat_seq(list(vals)).to(first_by_key[k].dtype)
            continue

        present = [v for v in vals if v is not None]
        if present:
            extras[k] = present[0]

    if pooled_ex.get("pooled_output") is not None:
        extras["pooled_output"] = pooled_ex["pooled_output"]
    else:
        for _, ex in segs:
            if ex.get("pooled_output") is not None:
                extras["pooled_output"] = ex["pooled_output"]
                break

    return extras


def merge_conditioning(
    conditioning_a,
    conditioning_b,
    order: str = "a_then_b",
    priority_a: float = 1.0,
    priority_b: float = 1.0,
    renormalize_priority: bool = True,
    pooled_from: str = "a",
    merge_attention_mask: bool = True,
):
    """Merge two CONDITIONING lists, keeping every per-token payload aligned.

    ``priority_*`` is a token-mass multiplier: >1 duplicates tokens, <1 subsamples
    them. ``renormalize_priority`` keeps the merged context length close to the
    unadjusted total, so raising one segment lowers the other instead of making
    the whole prompt longer.
    """
    if order not in ORDER_ACCEPTED:
        raise ValueError(f"order must be one of {ORDER_ACCEPTED}, got {order!r}")
    if pooled_from not in POOLED_SOURCES:
        raise ValueError(
            f"pooled_from must be one of {POOLED_SOURCES}, got {pooled_from!r}"
        )

    fa, fb = float(priority_a), float(priority_b)
    if renormalize_priority:
        na, nb = _context_len(conditioning_a), _context_len(conditioning_b)
        denom = na * fa + nb * fb
        if denom > 1e-8 and (na + nb) > 0:
            k = (na + nb) / denom
            fa *= k
            fb *= k

    conditioning_a = resample_conditioning(conditioning_a, fa)
    conditioning_b = resample_conditioning(conditioning_b, fb)

    if len(conditioning_a) != len(conditioning_b):
        logging.warning(
            "Conditioning Rebalance v1: conditioning lists differ in length "
            "(%d vs %d); merging the first %d.",
            len(conditioning_a),
            len(conditioning_b),
            min(len(conditioning_a), len(conditioning_b)),
        )

    out = []
    for i in range(min(len(conditioning_a), len(conditioning_b))):
        t_a, ex_a = conditioning_a[i]
        t_b, ex_b = conditioning_b[i]
        if t_a.shape[0] != t_b.shape[0] or t_a.shape[2:] != t_b.shape[2:]:
            raise ValueError(
                "Conditioning Rebalance v1: token tensors are not compatible: "
                f"{tuple(t_a.shape)} vs {tuple(t_b.shape)}"
            )

        segs = [(t_a, ex_a), (t_b, ex_b)]
        if order == "b_then_a":
            segs.reverse()

        merged_t = torch.cat([s[0] for s in segs], dim=1)
        pooled_ex = ex_b if pooled_from == "b" else ex_a
        merged_ex = _merge_extras(segs, pooled_ex, merge_attention_mask)
        out.append([merged_t, merged_ex])
    return out


def encode_text(clip, text: str):
    """Same call CLIPTextEncode makes, inlined to save a node."""
    return clip.encode_from_tokens_scheduled(clip.tokenize(text.strip()))


def _resolve_source(text, conditioning, clip, label):
    if text is not None and str(text).strip():
        if clip is None:
            raise ValueError(
                f"{label}：有文本但没有连接 CLIP。请接上 CLIP，或清空文本改用条件输入。"
            )
        return encode_text(clip, str(text))
    if conditioning is not None:
        return conditioning
    raise ValueError(
        f"{label}：文本为空，且没有连接条件输入。请填文本或接 CONDITIONING。"
    )


class ConditioningRebalanceV1:
    """条件重平衡 v1：主体 + 增强，文本/条件二选一，按 token 数量调优先级。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text_a": (
                    "STRING",
                    {
                        "multiline": True,
                        "default": "",
                        "dynamicPrompts": True,
                        "tooltip": "主体文本。非空时用 clip 编码，并屏蔽 conditioning_a。",
                    },
                ),
                "text_b": (
                    "STRING",
                    {
                        "multiline": True,
                        "default": "",
                        "dynamicPrompts": True,
                        "tooltip": "增强文本（材质/提亮）。非空时用 clip_b 编码（未接则用 clip），并屏蔽 conditioning_b。",
                    },
                ),
                "order": (
                    list(ORDER_ACCEPTED),
                    {
                        "default": "a_then_b",
                        "tooltip": "两段 token 在合并序列中的先后。默认主体在前。",
                    },
                ),
                "priority_a": (
                    "FLOAT",
                    {
                        "default": 1.0,
                        "min": 0.0,
                        "max": 4.0,
                        "step": 0.05,
                        "tooltip": "主体段的 token 数量倍率：>1 复制 token 提高注意力占比，<1 抽样减少。这是结构性的，能真正改变结果。",
                    },
                ),
                "priority_b": (
                    "FLOAT",
                    {
                        "default": 1.0,
                        "min": 0.0,
                        "max": 4.0,
                        "step": 0.05,
                        "tooltip": "增强段的 token 数量倍率：>1 复制 token，<1 抽样减少。提亮不够就加大。",
                    },
                ),
                "renormalize_priority": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "tooltip": "开启后压缩另一段以维持总 token 数；关闭则只增减当前段，另一段不变。默认关闭。",
                    },
                ),
            },
            "optional": {
                "clip": (
                    "CLIP",
                    {
                        "tooltip": "主体文本使用的 CLIP；两段共用时只接这一个。",
                    },
                ),
                "clip_b": (
                    "CLIP",
                    {
                        "tooltip": "增强文本可选的独立 CLIP；不接则共用 clip。",
                    },
                ),
                "conditioning_a": (
                    "CONDITIONING",
                    {
                        "tooltip": "主体条件（可选）。text_a 非空时忽略。",
                    },
                ),
                "conditioning_b": (
                    "CONDITIONING",
                    {
                        "tooltip": "增强条件（可选）。text_b 非空时忽略。",
                    },
                ),
                "pooled_from": (
                    list(POOLED_SOURCES),
                    {
                        "default": "a",
                        "tooltip": "哪一段提供 pooled_output。Anima 不使用；SDXL 系才需要注意。",
                    },
                ),
                "merge_attention_mask": (
                    "BOOLEAN",
                    {
                        "default": True,
                        "tooltip": "一并拼接 attention_mask，避免合并后被遮住的 token 重新生效。",
                    },
                ),
            },
        }

    RETURN_TYPES = ("CONDITIONING",)
    RETURN_NAMES = ("conditioning",)
    FUNCTION = "merge"
    CATEGORY = "KKR efficiency/条件"
    DESCRIPTION = (
        "Merge subject + enhancement conditioning. Text is encoded in-node (CLIP), "
        "non-empty text masks that side's CONDITIONING input, t5xxl metadata is "
        "stitched, and priority is applied by resampling token counts."
    )

    def merge(
        self,
        text_a: str = "",
        text_b: str = "",
        order: str = "a_then_b",
        priority_a: float = 1.0,
        priority_b: float = 1.0,
        renormalize_priority: bool = True,
        clip=None,
        clip_b=None,
        conditioning_a=None,
        conditioning_b=None,
        pooled_from: str = "a",
        merge_attention_mask: bool = True,
    ):
        cond_a = _resolve_source(text_a, conditioning_a, clip, "主体")
        cond_b = _resolve_source(text_b, conditioning_b, clip_b or clip, "增强")
        return (
            merge_conditioning(
                cond_a,
                cond_b,
                order=order,
                priority_a=priority_a,
                priority_b=priority_b,
                renormalize_priority=renormalize_priority,
                pooled_from=pooled_from,
                merge_attention_mask=merge_attention_mask,
            ),
        )
