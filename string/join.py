"""字符串连接（动态输入）

- 输入槽 a..l 共 12 个，前端按连接情况自动增删（最少 2 个，最多 12 个）；
- 分隔符用下拉选择，选项参照 POS-Prompt 节点的写法；
- 非空白文本原样保留（不裁剪首尾空格）；空字符串 / 纯空白段直接跳过。
"""

NODE_TYPE = "KKRStringJoin"

MAX_INPUTS = 12
# 槽位名用单字母，对应「a + b + c + d …」的直觉
SLOT_KEYS = ("a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l")

SEPARATOR_COMMA_EN = "逗号（英文）"
SEPARATOR_COMMA_ZH = "逗号（中文）"
SEPARATOR_PERIOD_EN = "句号（英文）"
SEPARATOR_PERIOD_ZH = "句号（中文）"
SEPARATOR_SPACE = "空格"
SEPARATOR_NEWLINE = "换行"
SEPARATOR_NONE = "无"
SEPARATOR_CUSTOM = "自定义"

SEPARATOR_OPTIONS = (
    SEPARATOR_COMMA_EN,
    SEPARATOR_COMMA_ZH,
    SEPARATOR_PERIOD_EN,
    SEPARATOR_PERIOD_ZH,
    SEPARATOR_SPACE,
    SEPARATOR_NEWLINE,
    SEPARATOR_NONE,
    SEPARATOR_CUSTOM,
)

# 英文逗号 / 句号后面带一个空格，拼提示词时不会粘在一起
SEPARATOR_VALUES = {
    SEPARATOR_COMMA_EN: ", ",
    SEPARATOR_COMMA_ZH: "，",
    SEPARATOR_PERIOD_EN: ". ",
    SEPARATOR_PERIOD_ZH: "。",
    SEPARATOR_SPACE: " ",
    SEPARATOR_NEWLINE: "\n",
    SEPARATOR_NONE: "",
}

DEFAULT_SEPARATOR = SEPARATOR_COMMA_EN

CATEGORY = "KKR efficiency/文本"


class StringJoin:
    """把最多 12 段字符串按选定的分隔符合并成一段。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "separator": (
                    list(SEPARATOR_OPTIONS),
                    {
                        "default": DEFAULT_SEPARATOR,
                        "tooltip": "段与段之间用什么分隔。选「无」直接首尾相接；选「自定义」时使用下面的自定义分隔符。",
                    },
                ),
                "separator_custom": (
                    "STRING",
                    {
                        "default": ", ",
                        "tooltip": "仅当分隔符选「自定义」时生效；留空表示直接相连、不加任何分隔。",
                    },
                ),
            },
            "optional": {
                key: ("STRING", {"forceInput": True}) for key in SLOT_KEYS
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)
    OUTPUT_TOOLTIPS = ("按分隔符合并后的字符串。",)
    FUNCTION = "join"
    CATEGORY = CATEGORY
    DESCRIPTION = (
        "把多段字符串按选定的分隔符合并输出。输入数量随连接自动增加（2～12 个），"
        "空白段会被跳过，非空白文本首尾空格原样保留。"
    )

    def join(self, separator=DEFAULT_SEPARATOR, separator_custom=", ", **kwargs):
        if separator == SEPARATOR_CUSTOM:
            # 自定义留空 = 直接相连，这是有意义的用法，不做兜底替换
            sep = separator_custom if isinstance(separator_custom, str) else ""
        else:
            sep = SEPARATOR_VALUES.get(separator, SEPARATOR_VALUES[DEFAULT_SEPARATOR])

        parts = []
        for key in SLOT_KEYS:
            value = kwargs.get(key)
            if value is None:
                continue
            if not isinstance(value, str):
                value = str(value)
            # 纯空白段跳过；非空白文本原样保留，避免吃掉提示词首尾空格
            if value.strip() == "":
                continue
            parts.append(value)

        return (sep.join(parts),)


NODE_CLASS_MAPPINGS = {NODE_TYPE: StringJoin}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_TYPE: "KKR 字符串连接"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
