"""通配符解析节点：输出解析后的字符串，并在节点内实时显示选中的行。"""

from __future__ import annotations

import hashlib
import json
import logging

from .core import (
    BREAK_MODES,
    BREAK_OFF,
    MODES,
    MODE_DECREMENT,
    MODE_INCREMENT,
    MODE_RANDOM,
    available_count,
    format_picks,
    index_stamp,
    resolve,
)


NODE_NAME = "KKRWildcard"
DISPLAY_NAME = "KKR 通配符解析"
PICKER_NODE_NAME = "KKRWildcardPicker"
PICKER_DISPLAY_NAME = "KKR 通配符选择"
CATEGORY = "KKR efficiency/文本"


class KKRWildcard:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": (
                    "STRING",
                    {
                        "multiline": True,
                        "dynamicPrompts": False,
                        "default": "",
                        "tooltip": (
                            "通配符文本。支持 __名称__、{a|b|c}、{2$$a|b|c}、"
                            "2#__名称__、权重 3::选项，以及 # 开头的注释行。"
                        ),
                    },
                ),
                "mode": (
                    list(MODES),
                    {
                        "default": MODE_RANDOM,
                        "tooltip": (
                            "随机：由 seed 决定，预览与执行一致。\n"
                            "固定：使用下面的行号。\n"
                            "递增 / 递减：每执行一次换下一行，预览显示的是下一次的值。"
                        ),
                    },
                ),
                "seed": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 0xFFFFFFFFFFFFFFFF,
                        "control_after_generate": True,
                        "tooltip": "随机与递增/递减模式的种子；固定模式不使用。",
                    },
                ),
                "index": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 999999,
                        "tooltip": (
                            "固定模式下选择的行号，从 0 开始；超出时自动取模。"
                            "改动行号会自动把模式切到「固定」，预览随行号变化。"
                        ),
                    },
                ),
                "break_mode": (
                    list(BREAK_MODES),
                    {
                        "default": BREAK_OFF,
                        "tooltip": (
                            "关闭：删掉文本里的 BREAK 标记。\n"
                            "保留：按通配符卡原样输出 BREAK，用来分隔姿势段与角色段。\n"
                            "末尾追加：先删掉原有 BREAK，再在结果末尾加一个 BREAK。\n"
                            "注意：ComfyUI 原生 CLIPTextEncode 不解析 BREAK；"
                            "只有支持 A1111 语法的节点才需要打开。"
                        ),
                    },
                ),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("STRING", "STRING")
    RETURN_NAMES = ("text", "picks")
    OUTPUT_TOOLTIPS = (
        "通配符展开后的文本。",
        "本次选中的行与来源文件，便于核对和写回工作流。",
    )
    FUNCTION = "run"
    CATEGORY = CATEGORY
    DESCRIPTION = (
        "解析 __通配符__ / {动态选项} 并输出字符串。节点自带实时预览："
        "修改文本、seed 或模式时，节点内直接显示当前会选中的行，不必等执行完再看输出。"
        "BREAK 开关控制是否保留姿势段与角色段之间的分隔符。"
    )

    def run(
        self,
        text="",
        mode=MODE_RANDOM,
        seed=0,
        index=0,
        break_mode=BREAK_OFF,
        unique_id="",
    ):
        result = resolve(
            text,
            seed=seed,
            mode=mode,
            index=index,
            break_mode=break_mode,
            node_id=str(unique_id),
            advance=True,
        )
        picks_text = format_picks(result.picks)
        meta = {
            "seed": result.seed,
            "mode": result.mode,
            "break_mode": result.break_mode,
            "wildcards": result.wildcard_count,
            "picks": result.picks,
            "warnings": result.warnings,
        }
        logging.info(
            "[KKR efficiency/Wildcard] seed=%s mode=%s break=%s hits=%s -> %s",
            result.seed,
            result.mode,
            result.break_mode,
            len(result.picks),
            result.text.replace("\n", " ")[:160],
        )
        return {
            "ui": {
                "resolved": [result.text],
                "detail": [picks_text],
                "meta": [json.dumps(meta, ensure_ascii=False)],
            },
            "result": (result.text, picks_text),
        }

    @classmethod
    def IS_CHANGED(
        cls,
        text="",
        mode=MODE_RANDOM,
        seed=0,
        index=0,
        break_mode=BREAK_OFF,
        **kwargs,
    ):
        # 递增 / 递减每次执行都必须推进计数器，不能被缓存命中。
        if mode in (MODE_INCREMENT, MODE_DECREMENT):
            return float("nan")
        count, newest = index_stamp()
        payload = (
            f"{text}\x00{mode}\x00{seed}\x00{index}\x00{break_mode}"
            f"\x00{count}\x00{newest}"
        )
        return hashlib.sha1(payload.encode("utf-8")).hexdigest()


class KKRWildcardPicker:
    """下拉选择通配符文件，直接输出其中一行。

    `wildcard_file` 由前端下拉框写入并隐藏；普通用户不需要手写 __名字__。
    """

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                # 前端隐藏的载体：下拉框选中的通配符 key
                "wildcard_file": (
                    "STRING",
                    {
                        "default": "",
                        "tooltip": "由节点内下拉框维护，通常不需要手动填写。",
                    },
                ),
                "mode": (
                    list(MODES),
                    {
                        "default": MODE_RANDOM,
                        "tooltip": "随机：由 seed 决定；固定：用行号；递增/递减：每次执行换一行。",
                    },
                ),
                "seed": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 0xFFFFFFFFFFFFFFFF,
                        "control_after_generate": True,
                        "tooltip": "随机与递增/递减模式的种子；固定模式不使用。",
                    },
                ),
                "index": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 999999,
                        "tooltip": (
                            "固定模式的行号，从 0 开始；超出时自动取模。"
                            "改动行号会自动切到固定模式；面板的 ◀ / ▶ 可逐行浏览。"
                        ),
                    },
                ),
                "break_mode": (
                    list(BREAK_MODES),
                    {
                        "default": BREAK_OFF,
                        "tooltip": (
                            "关闭：删掉 BREAK；保留：原样输出；末尾追加：在末尾补一个。"
                            "ComfyUI 原生 CLIPTextEncode 不解析 BREAK。"
                        ),
                    },
                ),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("STRING", "STRING")
    RETURN_NAMES = ("text", "picks")
    OUTPUT_TOOLTIPS = (
        "从下拉框选中的通配符文件里抽出的完整一行。",
        "选中的文件、行号与行数。",
    )
    FUNCTION = "run"
    CATEGORY = CATEGORY
    DESCRIPTION = (
        "从下拉框选择通配符文件，按 seed / 模式抽一行输出字符串。"
        "节点内可筛选文件并实时预览当前会选中的内容，不需要手写 __通配符__。"
    )

    def run(
        self,
        wildcard_file="",
        mode=MODE_RANDOM,
        seed=0,
        index=0,
        break_mode=BREAK_OFF,
        unique_id="",
    ):
        key = str(wildcard_file or "").strip()
        if key.startswith("__") and key.endswith("__") and len(key) > 4:
            key = key[2:-2]

        if not key:
            detail = "（未选择通配符）"
            meta = {
                "seed": int(seed or 0),
                "mode": mode,
                "break_mode": break_mode,
                "wildcards": 0,
                "picks": [],
                "warnings": ["未选择通配符文件"],
                "file": "",
            }
            return {
                "ui": {
                    "resolved": [""],
                    "detail": [detail],
                    "meta": [json.dumps(meta, ensure_ascii=False)],
                },
                "result": ("", detail),
            }

        result = resolve(
            f"__{key}__",
            seed=seed,
            mode=mode,
            index=index,
            break_mode=break_mode,
            node_id=str(unique_id),
            advance=True,
        )
        picks_text = format_picks(result.picks)
        meta = {
            "seed": result.seed,
            "mode": result.mode,
            "break_mode": result.break_mode,
            "wildcards": result.wildcard_count,
            "picks": result.picks,
            "warnings": result.warnings,
            "file": key,
        }
        logging.info(
            "[KKR efficiency/WildcardPicker] file=%s seed=%s mode=%s break=%s -> %s",
            key,
            result.seed,
            result.mode,
            result.break_mode,
            result.text.replace("\n", " ")[:160],
        )
        return {
            "ui": {
                "resolved": [result.text],
                "detail": [picks_text],
                "meta": [json.dumps(meta, ensure_ascii=False)],
            },
            "result": (result.text, picks_text),
        }

    @classmethod
    def IS_CHANGED(
        cls,
        wildcard_file="",
        mode=MODE_RANDOM,
        seed=0,
        index=0,
        break_mode=BREAK_OFF,
        **kwargs,
    ):
        if mode in (MODE_INCREMENT, MODE_DECREMENT):
            return float("nan")
        count, newest = index_stamp()
        payload = (
            f"{wildcard_file}\x00{mode}\x00{seed}\x00{index}\x00{break_mode}"
            f"\x00{count}\x00{newest}"
        )
        return hashlib.sha1(payload.encode("utf-8")).hexdigest()


NODE_CLASS_MAPPINGS = {
    NODE_NAME: KKRWildcard,
    PICKER_NODE_NAME: KKRWildcardPicker,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    NODE_NAME: DISPLAY_NAME,
    PICKER_NODE_NAME: PICKER_DISPLAY_NAME,
}

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "KKRWildcardPicker",
    "KKRWildcard",
    "available_count",
]
