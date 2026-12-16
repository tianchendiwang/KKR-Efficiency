"""RES4LYF sampler & scheduler port for KKR_Efficiency.

Ported from RES4LYF (https://github.com/ClownsharkBatwing/RES4LYF, MIT).
Only the sampler functions and the two scheduler handlers are registered here;
no RES4LYF nodes are added to the node list.

On import this registers into ComfyUI:
  samplers  : res_2m/3m/2s/3s/5s/6s, the matching *_ode variants,
              deis_2m/3m, deis_2m_ode/3m_ode, rk, rk_beta, legacy_rk
  schedulers: bong_tangent, beta57
so the stock KSampler (and any node reading KSampler.SAMPLERS /
SCHEDULER_HANDLERS) can select them.
"""

import importlib
from functools import partial

import comfy.samplers
from comfy.samplers import SchedulerHandler, SCHEDULER_HANDLERS, SCHEDULER_NAMES

from . import res4lyf
from .res4lyf import RESplain

# Same init RES4LYF's own __init__.py calls (config / logging / timestep switch).
try:
    res4lyf.init()
except Exception as _err:  # noqa: BLE001
    print(f"(KKR res4lyf_samplers) init warning: {_err}")


def _register_schedulers():
    from . import sigmas

    if "bong_tangent" not in SCHEDULER_HANDLERS:
        SCHEDULER_HANDLERS["bong_tangent"] = SchedulerHandler(
            handler=sigmas.bong_tangent_scheduler, use_ms=True
        )
        SCHEDULER_NAMES.append("bong_tangent")

    if "beta57" not in SCHEDULER_HANDLERS:
        SCHEDULER_HANDLERS["beta57"] = SchedulerHandler(
            handler=partial(comfy.samplers.beta_scheduler, alpha=0.5, beta=0.7),
            use_ms=True,
        )
        SCHEDULER_NAMES.append("beta57")


def _collect_extra_samplers():
    extra = {}
    try:
        from .beta import add_beta

        _, _, extra = add_beta({}, {}, extra)
        RESplain("KKR: RES4LYF beta samplers loaded")
    except Exception as err:  # noqa: BLE001
        print(f"(KKR res4lyf_samplers) Failed to load beta samplers: {err}")
    try:
        from .legacy import add_legacy

        _, _, extra = add_legacy({}, {}, extra)
        RESplain("KKR: RES4LYF legacy samplers loaded")
    except Exception as err:  # noqa: BLE001
        print(f"(KKR res4lyf_samplers) Failed to load legacy samplers: {err}")
    return extra


def _register_samplers(extra_samplers):
    from comfy.samplers import KSampler, k_diffusion_sampling

    added = 0
    for sampler, fn in extra_samplers.items():
        if sampler not in KSampler.SAMPLERS:
            try:
                idx = KSampler.SAMPLERS.index("uni_pc_bh2")
                KSampler.SAMPLERS.insert(idx + 1, sampler)
                setattr(k_diffusion_sampling, "sample_" + sampler, fn)
                added += 1
            except ValueError:
                pass
    if added:
        importlib.reload(k_diffusion_sampling)
    RESplain(f"KKR: registered {added} RES4LYF samplers")
    return added


def _refresh_loaded_efficiency_modules():
    """Refresh scheduler lists already snapshotted by efficiency-nodes.

    The upstream efficiency nodes build a module-level ``SCHEDULERS`` list at
    import time.  ComfyUI may import them before this port registers beta57,
    which leaves their combo boxes without the new scheduler even though the
    stock KSampler can see it.  Update only already-loaded copies; SELF's own
    efficiency port is imported afterwards and sees the registered list.
    """
    import sys

    extras = ["AYS SD1", "AYS SDXL", "AYS SVD", "GITS"]
    merged = list(comfy.samplers.KSampler.SCHEDULERS)
    for name in extras:
        if name not in merged:
            merged.append(name)

    for module in list(sys.modules.values()):
        module_file = (getattr(module, "__file__", "") or "").replace("\\", "/")
        if not module_file.endswith("/efficiency_nodes.py"):
            continue
        if not hasattr(module, "TSC_KSampler"):
            continue
        if hasattr(module, "SCHEDULERS"):
            module.SCHEDULERS = list(merged)
        if hasattr(module, "SCHEDULER_NAMES"):
            module.SCHEDULER_NAMES = list(comfy.samplers.SCHEDULER_NAMES) + extras


_register_schedulers()
_refresh_loaded_efficiency_modules()
_EXTRA_SAMPLERS = _collect_extra_samplers()
_register_samplers(_EXTRA_SAMPLERS)

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "_EXTRA_SAMPLERS"]
