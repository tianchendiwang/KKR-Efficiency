# -*- coding: utf-8 -*-
"""
KKR Character Select

参考 ComfyUI_Mira 的 "WAI illustrious Character Select CN" 复刻。
女性角色再按年龄段拆成三个节点:

    Mature Female Character Select CN   成熟女性
    Young Female Character Select CN    少女 / 年轻女性
    Loli Character Select CN            萝莉 / 幼女

每个节点的输入输出与原节点保持一致。
"""

from __future__ import annotations

import math

from .character_data import (
    AGE_GROUPS,
    CATEGORIES,
    RANDOM_ENTRY,
    get_character_dict,
    get_character_list,
    load_settings,
)

NODE_CATEGORY = "KKR efficiency/角色"


class _CharacterSelectBase:
    """所有分类节点共用的实现。"""

    CATEGORY_KEY = "female"
    AGE_GROUP = None
    CATEGORY_LABEL = "Female"
    AGE_LABEL = ""

    RETURN_TYPES = ("STRING", "STRING")
    RETURN_NAMES = ("prompt", "info")
    FUNCTION = "select_character"
    CATEGORY = NODE_CATEGORY

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "optional": {
                "custom_prompt": ("STRING", {
                    "display": "input",
                    "multiline": True,
                }),
            },
            "required": {
                "character": (get_character_list(cls.CATEGORY_KEY, cls.AGE_GROUP),),
                "random_action_seed": ("INT", {
                    "default": 1024,
                    "min": 0,
                    "max": 0xffffffffffffffff,
                    "display": "input",
                }),
                "character_weight": ("FLOAT", {
                    "default": 1.0,
                    "min": 0.1,
                    "max": 2.0,
                    "step": 0.05,
                }),
                "insert_before_character": ("BOOLEAN", {"default": False}),
            },
        }

    def select_character(self, character, random_action_seed, character_weight,
                         insert_before_character, custom_prompt=""):
        mapping = get_character_dict(self.CATEGORY_KEY, self.AGE_GROUP)
        entries = sorted(mapping.items())

        picked = character
        if str(character).strip().lower() == RANDOM_ENTRY:
            if entries:
                picked = entries[int(random_action_seed) % len(entries)][0]
            else:
                return ("", "{}: 名单为空".format(self.CATEGORY_LABEL))

        character_tag = mapping.get(picked, picked)
        character_tag = character_tag.replace("(", "\\(").replace(")", "\\)")

        if not math.isclose(character_weight, 1.0):
            character_tag = "({}:{:0.2f})".format(character_tag, character_weight)

        if not character_tag.endswith(","):
            character_tag = "{}, ".format(character_tag)

        custom = "" if custom_prompt is None else str(custom_prompt).strip()
        if custom and not custom.endswith(","):
            custom = "{}, ".format(custom)

        if insert_before_character:
            prompt = "{}{}".format(custom, character_tag)
        else:
            prompt = "{}{}".format(character_tag, custom)
        prompt = prompt.strip()

        category_line = self.CATEGORY_LABEL
        if self.AGE_LABEL:
            category_line = "{} / {}".format(self.CATEGORY_LABEL, self.AGE_LABEL)
        info = "Category:{}\nCharacter:{}[{}]\nCustom Prompt:{}".format(
            category_line, picked, character_tag.strip(), custom,
        )
        return (prompt, info)


class MatureFemaleCharacterSelectCN(_CharacterSelectBase):
    """成熟女性角色选择"""
    CATEGORY_KEY = "female"
    AGE_GROUP = "mature"
    CATEGORY_LABEL = "Female"
    AGE_LABEL = "Mature"


class YoungFemaleCharacterSelectCN(_CharacterSelectBase):
    """少女 / 年轻女性角色选择"""
    CATEGORY_KEY = "female"
    AGE_GROUP = "young"
    CATEGORY_LABEL = "Female"
    AGE_LABEL = "Young"


class LoliCharacterSelectCN(_CharacterSelectBase):
    """萝莉 / 幼女角色选择"""
    CATEGORY_KEY = "female"
    AGE_GROUP = "loli"
    CATEGORY_LABEL = "Female"
    AGE_LABEL = "Loli"


class FemaleCharacterSelectCN(_CharacterSelectBase):
    """全部女性角色(默认不注册,可在 data/settings.json 打开)"""
    CATEGORY_KEY = "female"
    AGE_GROUP = None
    CATEGORY_LABEL = "Female"
    AGE_LABEL = "All"


class MaleCharacterSelectCN(_CharacterSelectBase):
    """男性角色选择"""
    CATEGORY_KEY = "male"
    AGE_GROUP = None
    CATEGORY_LABEL = "Male"
    AGE_LABEL = ""


class InhumanCharacterSelectCN(_CharacterSelectBase):
    """非人类角色选择"""
    CATEGORY_KEY = "inhuman"
    AGE_GROUP = None
    CATEGORY_LABEL = "Inhuman"
    AGE_LABEL = ""


NODE_CLASS_MAPPINGS = {
    "MatureFemaleCharacterSelectCN": MatureFemaleCharacterSelectCN,
    "YoungFemaleCharacterSelectCN": YoungFemaleCharacterSelectCN,
    "LoliCharacterSelectCN": LoliCharacterSelectCN,
    "MaleCharacterSelectCN": MaleCharacterSelectCN,
    "InhumanCharacterSelectCN": InhumanCharacterSelectCN,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "MatureFemaleCharacterSelectCN": "KKR 女性角色（成熟）",
    "YoungFemaleCharacterSelectCN": "KKR 女性角色（少女）",
    "LoliCharacterSelectCN": "KKR 女性角色（萝莉）",
    "MaleCharacterSelectCN": "KKR 男性角色",
    "InhumanCharacterSelectCN": "KKR 非人类角色",
}

if load_settings().get("enable_all_female_node", False):
    NODE_CLASS_MAPPINGS["FemaleCharacterSelectCN"] = FemaleCharacterSelectCN
    NODE_DISPLAY_NAME_MAPPINGS["FemaleCharacterSelectCN"] = "KKR 女性角色（全部）"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "CATEGORIES", "AGE_GROUPS"]
