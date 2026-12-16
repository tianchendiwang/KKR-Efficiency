import colorsys
import math

import numpy as np
import torch
from PIL import Image


NODE_NAME = "ColorMigrationScheduler"
DISPLAY_NAME = "KKR 色彩迁移调度器"
CATEGORY = "KKR efficiency/色彩"


def _parse_hex(value):
    h = str(value or "#FFFFFF").strip()
    if h.startswith("#"):
        h = h[1:]
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError("无效的颜色值: {}".format(value))
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _hex_to_hsv(value):
    r, g, b = _parse_hex(value)
    h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    return (h * 360.0, s, v)


def _hsv_to_hex(h, s, v):
    h = (h % 360.0) / 360.0
    r, g, b = colorsys.hsv_to_rgb(h, max(0.0, min(1.0, s)), max(0.0, min(1.0, v)))
    return "#{:02X}{:02X}{:02X}".format(
        int(round(r * 255)), int(round(g * 255)), int(round(b * 255))
    )


def _tensor_to_pil(frame):
    arr = (np.clip(frame.detach().cpu().numpy(), 0.0, 1.0) * 255.0).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def _pil_to_tensor(pil_img):
    arr = np.asarray(pil_img, dtype=np.float32) / 255.0
    return torch.from_numpy(arr)


def _average_hsv(frame_np, mask=None):
    """平均色：RGB 平均后转 HSV（可加权 mask）。"""
    rgb = frame_np.astype(np.float32)
    if mask is not None:
        w = mask[..., None].astype(np.float32)
        denom = max(w.sum(), 1e-6)
        rgb = (rgb * w).sum(axis=(0, 1)) / denom
    else:
        rgb = rgb.mean(axis=(0, 1))
    h, s, v = colorsys.rgb_to_hsv(float(rgb[0]), float(rgb[1]), float(rgb[2]))
    return (h * 360.0, s, v)


def _dominant_hsv(frame_np, mask=None):
    """主色调：按饱和度×亮度加权，取权重最大的 10° 色相桶的平均 HSV。"""
    pil = Image.fromarray((np.clip(frame_np, 0.0, 1.0) * 255.0).astype(np.uint8), mode="RGB")
    hsv = np.asarray(pil.convert("HSV"), dtype=np.float32)  # H,S,V 0..255
    hh, ss, vv = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    weight = (ss / 255.0) * (vv / 255.0)
    if mask is not None:
        weight = weight * mask.astype(np.float32)
    if weight.sum() < 1e-4:
        return _average_hsv(frame_np, mask)
    bins = np.floor(hh / 255.0 * 36.0).astype(np.int64) % 36
    sums = np.bincount(bins.ravel(), weights=weight.ravel(), minlength=36)
    bin_idx = int(np.argmax(sums))
    sel = bins == bin_idx
    hh_sel = hh[sel].astype(np.float64)
    ww_sel = weight[sel].astype(np.float64)
    ang = hh_sel / 255.0 * 2.0 * math.pi
    mean_h = math.atan2(float(np.sum(ww_sel * np.sin(ang))), float(np.sum(ww_sel * np.cos(ang))))
    mean_h = (mean_h % (2.0 * math.pi)) * 180.0 / math.pi
    mean_s = float(np.average(ss[sel], weights=ww_sel)) / 255.0
    mean_v = float(np.average(vv[sel], weights=ww_sel)) / 255.0
    return (mean_h, mean_s, mean_v)


def _apply_deltas(pil_img, dh_deg, ds, dv):
    """把 HSV 迁移量施加到 PIL RGB 图像。"""
    hsv = pil_img.convert("HSV")
    h, s, v = hsv.split()
    h = h.point(lambda x: int((x + dh_deg / 360.0 * 255.0)) % 255)
    s = s.point(lambda x: max(0, min(255, int(round(x + ds * 255.0)))))
    v = v.point(lambda x: max(0, min(255, int(round(x + dv * 255.0)))))
    return Image.merge("HSV", (h, s, v)).convert("RGB")


class ColorMigrationScheduler:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "method": (["主色调", "平均色", "参考色"], {"default": "主色调"}),
                "strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
            },
            "optional": {
                # 目标色：可接「色彩超级调用器」的 hex 输出，也可直接作为颜色控件使用。
                # 放在 method/strength 之后，避免旧工作流 widgets_values 错位。
                "color": ("STRING", {"default": "#FFFFFF"}),
                "source_color": ("STRING", {"forceInput": True, "default": ""}),
                "mask": ("MASK",),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING", "STRING", "FLOAT", "FLOAT", "FLOAT", "STRING")
    RETURN_NAMES = ("image", "source_color", "target_color", "hue_delta", "sat_delta", "val_delta", "deltas")
    FUNCTION = "migrate"
    CATEGORY = CATEGORY

    def migrate(
        self,
        image,
        color="#FFFFFF",
        method="主色调",
        strength=1.0,
        source_color="",
        mask=None,
    ):
        color_value = str(color or "#FFFFFF").strip() or "#FFFFFF"
        target_hex = "#{:02X}{:02X}{:02X}".format(*_parse_hex(color_value))
        target_h, target_s, target_v = _hex_to_hsv(target_hex)

        batch = image
        if batch.ndim == 3:
            batch = batch.unsqueeze(0)
        b, hh, ww, cc = batch.shape

        # mask 预处理
        masks = None
        if mask is not None:
            m = mask
            if m.ndim == 2:
                m = m.unsqueeze(0)
            masks = m.float()

        frames = []
        for i in range(b):
            frame_np = np.clip(batch[i].detach().cpu().numpy(), 0.0, 1.0)
            m_np = None
            if masks is not None:
                mi = masks[i] if masks.shape[0] == b else masks[0]
                mi = np.asarray(mi.detach().cpu().numpy(), dtype=np.float32)
                if mi.shape != (hh, ww):
                    mi = np.asarray(
                        Image.fromarray((np.clip(mi, 0, 1) * 255).astype(np.uint8), mode="L").resize(
                            (ww, hh), Image.BILINEAR
                        ),
                        dtype=np.float32,
                    ) / 255.0
                m_np = mi

            # 源色提取
            if method == "参考色" and source_color:
                src_h, src_s, src_v = _hex_to_hsv(source_color)
            elif method == "平均色":
                src_h, src_s, src_v = _average_hsv(frame_np, m_np)
            else:
                src_h, src_s, src_v = _dominant_hsv(frame_np, m_np)

            # 迁移量（口径与画布内置 Hue and Saturation 一致）
            dh = (target_h - src_h + 180.0) % 360.0 - 180.0
            ds = (target_s - src_s) * 100.0
            dv = (target_v - src_v) * 100.0

            src_hex = _hsv_to_hex(src_h, src_s, src_v)
            target_hex = "#{:02X}{:02X}{:02X}".format(*_parse_hex(color_value))

            # 施加（带强度）
            pil_img = Image.fromarray((frame_np * 255.0).astype(np.uint8), mode="RGB")
            adjusted = _apply_deltas(pil_img, dh * strength, ds / 100.0 * strength, dv / 100.0 * strength)
            out_np = np.asarray(adjusted, dtype=np.float32) / 255.0

            if m_np is not None:
                w = m_np[..., None].astype(np.float32)
                out_np = frame_np * (1.0 - w) + out_np * w

            frames.append(torch.from_numpy(out_np))

        out = torch.stack(frames, dim=0)
        if image.ndim == 3:
            out = out[0]

        deltas_text = "色相 {:+.1f}°  饱和度 {:+.0f}  亮度 {:+.0f}  (强度 {:d}%)".format(
            dh, ds, dv, int(round(strength * 100))
        )
        return {
            "ui": {
                # ComfyUI 的 ui 输出按列表展开；每个值必须是单元素列表。
                "target_color": [target_hex],
                "source_color": [src_hex],
                "deltas": [deltas_text],
            },
            "result": (out, src_hex, target_hex, float(dh), float(ds), float(dv), deltas_text),
        }


NODE_CLASS_MAPPINGS = {NODE_NAME: ColorMigrationScheduler}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_NAME: DISPLAY_NAME}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
