"""字符串替换（动态分组）

- 基础文本 text 进来后，按 find1→replace1、find2→replace2 … 的顺序依次替换；
- 输入成对出现，前端碰到一组就补下一组（最少 1 组，最多 12 组）；
- find 为空/未连接 = 跳过该组；replace 未连接 = 替换为空（相当于删除）。
"""

NODE_TYPE = "KKRStringReplace"
MAX_GROUPS = 12


def _optional_inputs():
    inputs = {
        "text": (
            "STRING",
            {
                "forceInput": True,
                "tooltip": "要处理的原始文本；不连时按空字符串处理。",
            },
        )
    }
    for index in range(1, MAX_GROUPS + 1):
        inputs[f"find{index}"] = (
            "STRING",
            {
                "forceInput": True,
                "tooltip": f"第 {index} 组：要查找的文本；留空表示跳过这一组。",
            },
        )
        inputs[f"replace{index}"] = (
            "STRING",
            {
                "forceInput": True,
                "tooltip": f"第 {index} 组：替换成什么；不连则替换为空（相当于删除）。",
            },
        )
    return inputs


class StringReplace:
    """按组依次做文本替换。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}, "optional": _optional_inputs()}

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)
    OUTPUT_TOOLTIPS = ("依次替换后的文本。",)
    FUNCTION = "replace"
    CATEGORY = "KKR efficiency/文本"
    DESCRIPTION = (
        "按「查找 / 替换」成对输入依次替换文本。输入随连接按组自动增加（1～12 组），"
        "查找为空的组会被跳过。"
    )

    def replace(self, text="", **kwargs):
        if text is None:
            text = ""
        elif not isinstance(text, str):
            text = str(text)

        result = text
        for index in range(1, MAX_GROUPS + 1):
            find = kwargs.get(f"find{index}")
            if find is None:
                continue
            if not isinstance(find, str):
                find = str(find)
            # 空串的 str.replace 会在每个字符间插入内容，必须跳过
            if find == "":
                continue

            replacement = kwargs.get(f"replace{index}")
            if replacement is None:
                replacement = ""
            elif not isinstance(replacement, str):
                replacement = str(replacement)

            result = result.replace(find, replacement)

        return (result,)


NODE_CLASS_MAPPINGS = {NODE_TYPE: StringReplace}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_TYPE: "KKR 字符串替换"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
