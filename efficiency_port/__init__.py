"""Efficiency Nodes port for KKR_Efficiency.

Self-contained copy of the Efficiency Nodes KSampler family + Script nodes +
XY Plot family + Image Overlay, with the resolution-flip-aware latent hash fix
(tsc_utils.tensor_to_hash includes shape + dtype). Upstream updates to
efficiency-nodes-comfyui cannot overwrite this copy.

All node names are registered with a "KKR efficiency " prefix so they do not
collide with the original efficiency-nodes-comfyui package (still installed).
"""

from . import efficiency_nodes as _en

NODE_CLASS_MAPPINGS = {
    # KSamplers
    "KKR efficiency ADV. Ksampler": _en.TSC_KSamplerAdvanced,
    "KKR efficiency Ksampler": _en.TSC_KSampler,
    "KKR efficiency SDXL Ksampler": _en.TSC_KSamplerSDXL,
    # Scripts (connect to the SCRIPT input of the efficiency KSamplers)
    "KKR efficiency HighRes-Fix Script": _en.TSC_HighRes_Fix,
    "KKR efficiency Tiled Upscaler Script": _en.TSC_Tiled_Upscaler,
    "KKR efficiency Noise Control Script": _en.TSC_Noise_Control_Script,
    # XY Plot
    "KKR efficiency XY Plot": _en.TSC_XYplot,
    "KKR efficiency XY Input: Seeds++ Batch": _en.TSC_XYplot_SeedsBatch,
    "KKR efficiency XY Input: Add/Return Noise": _en.TSC_XYplot_AddReturnNoise,
    "KKR efficiency XY Input: Steps": _en.TSC_XYplot_Steps,
    "KKR efficiency XY Input: CFG Scale": _en.TSC_XYplot_CFG,
    "KKR efficiency XY Input: Sampler/Scheduler": _en.TSC_XYplot_Sampler_Scheduler,
    "KKR efficiency XY Input: Denoise": _en.TSC_XYplot_Denoise,
    "KKR efficiency XY Input: VAE": _en.TSC_XYplot_VAE,
    "KKR efficiency XY Input: Prompt S/R": _en.TSC_XYplot_PromptSR,
    "KKR efficiency XY Input: Aesthetic Score": _en.TSC_XYplot_AScore,
    "KKR efficiency XY Input: Refiner On/Off": _en.TSC_XYplot_Refiner_OnOff,
    "KKR efficiency XY Input: Checkpoint": _en.TSC_XYplot_Checkpoint,
    "KKR efficiency XY Input: Clip Skip": _en.TSC_XYplot_ClipSkip,
    "KKR efficiency XY Input: LoRA": _en.TSC_XYplot_LoRA,
    "KKR efficiency XY Input: LoRA Plot": _en.TSC_XYplot_LoRA_Plot,
    "KKR efficiency XY Input: LoRA Stacks": _en.TSC_XYplot_LoRA_Stacks,
    "KKR efficiency XY Input: Control Net": _en.TSC_XYplot_Control_Net,
    "KKR efficiency XY Input: Control Net Plot": _en.TSC_XYplot_Control_Net_Plot,
    "KKR efficiency XY Input: Manual XY Entry": _en.TSC_XYplot_Manual_XY_Entry,
    "KKR efficiency Manual XY Entry Info": _en.TSC_XYplot_Manual_XY_Entry_Info,
    "KKR efficiency Join XY Inputs of Same Type": _en.TSC_XYplot_JoinInputs,
    # Misc
    "KKR efficiency Image Overlay": _en.TSC_ImageOverlay,
    "KKR efficiency LoRA Stack to String": _en.TSC_LoRA_Stack2String,
}

NODE_DISPLAY_NAME_MAPPINGS = {k: k for k in NODE_CLASS_MAPPINGS}

# 把所有移植节点挂到 KKR efficiency 根分类下，保证节点侧边栏里能直接看到。
# 这里只改本包内复制出来的类，不会影响原 efficiency-nodes-comfyui 包。
for _cls in set(NODE_CLASS_MAPPINGS.values()):
    _category = getattr(_cls, "CATEGORY", "") or ""
    if _category.startswith("Efficiency Nodes/"):
        _category = "KKR efficiency/" + _category[len("Efficiency Nodes/"):]
    elif not _category.startswith("KKR efficiency"):
        _category = "KKR efficiency/" + (_category.split("/")[-1] if _category else "Misc")
    _cls.CATEGORY = _category

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
