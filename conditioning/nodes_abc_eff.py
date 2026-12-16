"""
KSampler Adv. ABC Efficiency — 三段条件 + 分段 CFG 的 KSampler Adv. (Efficient)

Interface and output shape follow efficiency-nodes' "KSampler Adv. (Efficient)":
    in : model, seed, steps, sampler, scheduler, positive, negative, latent,
         preview_method, vae_decode, optional_vae, hidden(prompt/extra_pnginfo/unique_id)
    out: MODEL, CONDITIONING+, CONDITIONING-, LATENT, VAE, IMAGE

Differences:
* positive is built from three segments (A 主体 / B 增强 / C 细节雕琢).
* CFG switches per stage internally; there are no CFG output ports.
* The node runs the stages itself, exactly the way chained KSamplerAdvanced nodes
  hand off: stage 1 adds noise, intermediate stages keep leftover noise and start
  with add_noise=disable, the last stage forces a full denoise.

This is a separate node from Conditioning Rebalance ABC (the conditioning scheduler).

Licensed under the Apache License, Version 2.0. See LICENSE.
"""
from __future__ import annotations

from typing import Dict

import torch

try:  # package import (ComfyUI) / direct import (tests)
    from .nodes_abc import MODES, STAGE_MERGE, build_stages
    from .nodes_v1 import _resolve_source
except ImportError:
    from nodes_abc import MODES, STAGE_MERGE, build_stages
    from nodes_v1 import _resolve_source


def _scheduler_options():
    import comfy.samplers

    names = list(comfy.samplers.KSampler.SCHEDULERS)
    for n in comfy.samplers.SCHEDULER_NAMES:
        if n not in names:
            names.append(n)
    return names


def _empty_image() -> torch.Tensor:
    return torch.zeros((1, 1, 1, 4), dtype=torch.float32)


class KSamplerAdvABCEfficiency:
    """KSampler Adv. ABC Efficiency：内部换条件 / 换 CFG 的多阶段采样。"""

    @classmethod
    def INPUT_TYPES(cls):
        import comfy.samplers

        advanced = {"advanced": True}
        return {
            "required": {
                "model": ("MODEL",),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                                 "control_after_generate": True}),
                "text_a": (
                    "STRING",
                    {"multiline": True, "default": "", "dynamicPrompts": True,
                     "tooltip": "主体文本（A 段）。非空时用 clip 编码，并屏蔽 conditioning_a。"},
                ),
                "text_b": (
                    "STRING",
                    {"multiline": True, "default": "", "dynamicPrompts": True,
                     "tooltip": "增强文本（B 段）。"},
                ),
                "text_c": (
                    "STRING",
                    {"multiline": True, "default": "", "dynamicPrompts": True,
                     "tooltip": "细节雕琢文本（C 段）。"},
                ),
                "mode": (
                    list(MODES.keys()),
                    {"default": "aba",
                     "tooltip": "aba=A→B→A，abc=A→B→C，abac=A→B→A→C，abca=A→B→C→A。"},
                ),
                "negative": ("CONDITIONING",),
                "latent_image": ("LATENT",),
                "sampler_name": (comfy.samplers.KSampler.SAMPLERS,),
                "scheduler": (_scheduler_options(),),
                "preview_method": (["auto", "latent2rgb", "taesd", "vae_decoded_only", "none"],),
                "vae_decode": (["true", "true (tiled)", "false"],),
            },
            "optional": {
                "optional_vae": ("VAE",),
                "clip": ("CLIP", {"tooltip": "主体文本使用的 CLIP；三段共用时只接这一个。"}),
                "clip_b": ("CLIP", {"tooltip": "增强文本可选的独立 CLIP。"}),
                "clip_c": ("CLIP", {"tooltip": "细节文本可选的独立 CLIP。"}),
                "conditioning_a": ("CONDITIONING", {"tooltip": "主体条件（可选）。text_a 非空时忽略。"}),
                "conditioning_b": ("CONDITIONING", {"tooltip": "增强条件（可选）。text_b 非空时忽略。"}),
                "conditioning_c": ("CONDITIONING", {"tooltip": "细节条件（可选）。text_c 非空时忽略。"}),
                "steps": (
                    "INT",
                    {"default": 20, "min": 4, "max": 80, "step": 1,
                     "tooltip": "总采样步数。", **advanced},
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
                "cfg_a": (
                    "FLOAT",
                    {"default": 5.0, "min": 0.0, "max": 30.0, "step": 0.1,
                     "tooltip": "A 阶段内部使用的 CFG。", **advanced},
                ),
                "cfg_b": (
                    "FLOAT",
                    {"default": 4.5, "min": 0.0, "max": 30.0, "step": 0.1,
                     "tooltip": "B 阶段内部使用的 CFG。", **advanced},
                ),
                "cfg_c": (
                    "FLOAT",
                    {"default": 4.0, "min": 0.0, "max": 30.0, "step": 0.1,
                     "tooltip": "C 阶段内部使用的 CFG。", **advanced},
                ),
                "stage_merge": (
                    list(STAGE_MERGE),
                    {"default": "progressive",
                     "tooltip": "progressive：B=主体+增强，C=主体+增强+细节；own：每段只用自己。", **advanced},
                ),
                "add_noise": (
                    ["enable", "disable"],
                    {"default": "enable",
                     "tooltip": "第一阶段是否加噪。", **advanced},
                ),
                "renoise_stages": (
                    "BOOLEAN",
                    {"default": False,
                     "tooltip": "每段开始时重新加噪（等同串联多个 KSampler Adv. 并各自开启 add_noise）。关闭则连续交接残留噪声，画面更稳。", **advanced},
                ),
            },
            "hidden": {
                "prompt": "PROMPT",
                "extra_pnginfo": "EXTRA_PNGINFO",
                "my_unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("MODEL", "CONDITIONING", "CONDITIONING", "LATENT", "VAE", "IMAGE")
    RETURN_NAMES = ("MODEL", "CONDITIONING+", "CONDITIONING-", "LATENT", "VAE", "IMAGE")
    FUNCTION = "sample_adv"
    CATEGORY = "KKR efficiency/条件"
    OUTPUT_NODE = True
    DESCRIPTION = (
        "KSampler Adv. (Efficient) with three prompt segments and per-stage CFG, "
        "switched internally at user-defined step splits (aba, abc, abac, abca)."
    )

    def sample_adv(
        self,
        model,
        seed: int,
        text_a: str = "",
        text_b: str = "",
        text_c: str = "",
        mode: str = "aba",
        negative=None,
        latent_image=None,
        sampler_name: str = "euler",
        scheduler: str = "normal",
        preview_method: str = "auto",
        vae_decode: str = "true",
        optional_vae=(None,),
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
        cfg_a: float = 5.0,
        cfg_b: float = 4.5,
        cfg_c: float = 4.0,
        stage_merge: str = "progressive",
        add_noise: str = "enable",
        renoise_stages: bool = False,
        prompt=None,
        extra_pnginfo=None,
        my_unique_id=None,
    ):
        import nodes as comfy_nodes

        if mode not in MODES:
            raise ValueError(f"mode must be one of {list(MODES)}, got {mode!r}")
        if stage_merge not in STAGE_MERGE:
            raise ValueError(
                f"stage_merge must be one of {list(STAGE_MERGE)}, got {stage_merge!r}"
            )
        if negative is None:
            raise ValueError("KSampler Adv. ABC Efficiency 需要连接 negative。")
        if latent_image is None:
            raise ValueError("KSampler Adv. ABC Efficiency 需要连接 latent_image。")

        vae = optional_vae
        if vae == (None,) and vae_decode != "false":
            vae_decode = "false"

        letters = set(MODES[mode])
        conds: Dict[str, list] = {}
        if "a" in letters:
            conds["a"] = _resolve_source(text_a, conditioning_a, clip, "主体")
        if "b" in letters:
            conds["b"] = _resolve_source(text_b, conditioning_b, clip_b or clip, "增强")
        if "c" in letters:
            conds["c"] = _resolve_source(text_c, conditioning_c, clip_c or clip, "细节雕琢")

        steps = max(4, min(80, int(steps)))
        stages = build_stages(
            conds, mode, steps, [split1, split2, split3], stage_merge
        )
        cfgs = {"a": float(cfg_a), "b": float(cfg_b), "c": float(cfg_c)}

        samples = latent_image
        last = len(stages) - 1
        for i, st in enumerate(stages):
            if renoise_stages:
                # Re-noise at every stage's start sigma; each stage must fully
                # denoise first so the next one starts from a clean x0.
                stage_add = add_noise if i == 0 else "enable"
                leftover = "disable"
            else:
                # Continuous handoff: keep leftover noise between stages.
                stage_add = add_noise if i == 0 else "disable"
                leftover = "disable" if i == last else "enable"
            samples = comfy_nodes.KSamplerAdvanced().sample(
                model,
                stage_add,
                int(seed),
                steps,
                cfgs[st["letter"]],
                sampler_name,
                scheduler,
                st["cond"],
                negative,
                samples,
                int(st["start"]),
                int(st["end"]),
                leftover,
                denoise=1.0,
            )[0]

        scheduled = []
        for st in stages:
            s = st["start"] / steps
            e = st["end"] / steps
            for t, ex in st["cond"]:
                meta = dict(ex)
                meta["start_percent"] = s
                meta["end_percent"] = e
                meta["stage"] = st["letter"]
                scheduled.append([t, meta])

        images = _empty_image()
        if vae_decode != "false" and vae is not None and vae != (None,):
            if "tiled" in vae_decode:
                images = comfy_nodes.VAEDecodeTiled().decode(vae, samples, 320)[0]
            else:
                images = comfy_nodes.VAEDecode().decode(vae, samples)[0]

        preview = None
        if preview_method != "none" and "true" in vae_decode and images is not None:
            preview = comfy_nodes.PreviewImage().save_images(
                images, prompt=prompt, extra_pnginfo=extra_pnginfo
            )["ui"]

        result = (model, scheduled, negative, samples, vae, images)
        if preview is not None:
            return {"ui": preview, "result": result}
        return {"result": result}
