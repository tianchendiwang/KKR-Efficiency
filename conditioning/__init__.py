"""KKR efficiency/条件：条件重平衡 v1 / ABC 与 ABC 采样器。"""

from .nodes_v1 import ConditioningRebalanceV1, merge_conditioning
from .nodes_abc import ConditioningRebalanceABC
from .nodes_abc_eff import KSamplerAdvABCEfficiency

NODE_CLASS_MAPPINGS = {
    "ConditioningRebalanceV1": ConditioningRebalanceV1,
    "ConditioningRebalanceABC": ConditioningRebalanceABC,
    "KSamplerAdvABCEfficiency": KSamplerAdvABCEfficiency,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "ConditioningRebalanceV1": "KKR 条件重平衡 v1",
    "ConditioningRebalanceABC": "KKR 条件重平衡 ABC",
    "KSamplerAdvABCEfficiency": "KKR 采样器 Adv. ABC",
}

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "ConditioningRebalanceV1",
    "ConditioningRebalanceABC",
    "KSamplerAdvABCEfficiency",
    "merge_conditioning",
]
