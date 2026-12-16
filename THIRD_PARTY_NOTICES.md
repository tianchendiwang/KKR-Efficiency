# Third-party notices

KKR efficiency contains code adapted from the following projects:

## efficiency-nodes-comfyui

- Upstream: https://github.com/jags111/efficiency-nodes-comfyui
- License: GNU General Public License v3.0
- Location in this repository: `efficiency_port/`
- Notes: self-contained port of the KSampler / Adv / SDXL / Script / XY Plot /
  Image Overlay family, with the latent hash fix and `KKR efficiency` node prefix.
  The upstream `efficiency_port/LICENSE` is retained.

## RES4LYF

- Upstream: https://github.com/ClownsharkBatwing/RES4LYF
- License: MIT (as stated in the ported source header)
- Location in this repository: `res4lyf_samplers/`
- Notes: sampler and scheduler port only; no RES4LYF nodes are registered.

## ComfyUI

- Upstream: https://github.com/comfyanonymous/ComfyUI
- This repository is a custom-node pack for ComfyUI and follows its node API.

Because `efficiency_port/` is GPL-3.0, the combined work is distributed under
GPL-3.0. See `LICENSE`.
