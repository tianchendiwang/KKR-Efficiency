import importlib
import os
import random
import re
import shutil
import string
import sys
import tempfile

import torch
from PIL import Image


COMFY_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
if COMFY_ROOT not in sys.path:
    sys.path.insert(0, COMFY_ROOT)

node_module = importlib.import_module("custom_nodes.KKR_Efficiency.saveimage.nodes")
folder_utils = importlib.import_module("custom_nodes.KKR_Efficiency.saveimage.folder_utils")
SaveImagePlus = node_module.SaveImagePlus


def make_images(batch=2):
    base = torch.zeros((batch, 32, 48, 3), dtype=torch.float32)
    base[..., 0] = torch.linspace(0, 1, 48)
    base[..., 1] = torch.linspace(0, 1, 32).unsqueeze(1)
    base[..., 2] = 0.25
    return base


def unique(prefix):
    return prefix + "".join(random.choices(string.ascii_lowercase, k=6))


def main():
    node = SaveImagePlus()
    root = tempfile.mkdtemp(prefix="kkr_saveimage_test_")
    try:
        # 1. save mode, empty name -> random code without temp_ prefix
        out_sub = os.path.join(root, "out")
        res = node.save_images(
            make_images(),
            filename="",
            output_folder=out_sub,
            preview_only=False,
            save_metadata=True,
            prompt={"1": {"class_type": "Test"}},
            extra_pnginfo={"workflow": {"nodes": []}},
        )
        files = sorted(os.listdir(out_sub))
        assert len(files) == 2, files
        assert re.fullmatch(r"[a-z]{5}_00001_\.png", files[0]), files
        assert re.fullmatch(r"[a-z]{5}_00002_\.png", files[1]), files
        assert res["ui"]["images"][0]["type"] == "temp", res["ui"]["images"]
        assert "kkr_privacy" not in res["ui"]["images"][0], res["ui"]["images"]
        with Image.open(os.path.join(out_sub, files[0])) as im:
            assert "prompt" in im.info and "workflow" in im.info, im.info.keys()
        print("PASS save empty-name:", files)

        # 2. save mode, filled name -> cat_00001_.png, no temp_ prefix
        name = unique("unit_cat_")
        node.save_images(make_images(1), filename=name, output_folder=out_sub)
        node.save_images(make_images(1), filename=name, output_folder=out_sub)
        named = sorted(f for f in os.listdir(out_sub) if f.startswith(name))
        assert named == [f"{name}_00001_.png", f"{name}_00002_.png"], named
        print("PASS save filled-name:", named)

        # 3. preview-only -> temp_ prefix and never touches output_folder
        ghost = os.path.join(root, "ghost_folder")
        preview_name = unique("preview_unit_")
        res = node.save_images(
            make_images(1),
            filename=preview_name,
            output_folder=ghost,
            preview_only=True,
        )
        assert not os.path.exists(ghost), "preview_only created output_folder"
        item = res["ui"]["images"][0]
        assert item["type"] == "temp", item
        assert item["filename"].startswith(f"temp_{preview_name}_"), item
        assert os.path.isfile(
            os.path.join(node_module.folder_paths.get_temp_directory(), item["subfolder"], item["filename"])
        ), item
        print("PASS preview-only:", item["filename"])

        # 4. metadata off -> no text chunks
        out_sub2 = os.path.join(root, "out_nometa")
        name = unique("nometa_")
        res = node.save_images(
            make_images(1),
            filename=name,
            output_folder=out_sub2,
            save_metadata=False,
            prompt={"1": {"class_type": "Test"}},
            extra_pnginfo={"workflow": {"nodes": []}},
        )
        path = os.path.join(out_sub2, f"{name}_00001_.png")
        assert os.path.isfile(path), path
        with Image.open(path) as im:
            assert "prompt" not in im.info and "workflow" not in im.info, im.info.keys()
        print("PASS metadata off")

        # 5. external absolute folder -> real file has no temp_, UI gets temp_ preview copy
        external = os.path.join(root, "external_out")
        name = unique("external_unit_")
        res = node.save_images(make_images(1), filename=name, output_folder=external)
        assert os.listdir(external) == [f"{name}_00001_.png"], os.listdir(external)
        assert res["ui"]["images"][0]["type"] == "temp", res["ui"]["images"]
        assert res["ui"]["images"][0]["filename"].startswith(f"temp_{name}_"), res["ui"]["images"]
        print("PASS external save:", os.listdir(external), "ui:", res["ui"]["images"][0]["filename"])

        # 6. invalid characters are sanitized
        res = node.save_images(make_images(1), filename='bad:name*?<>|', output_folder=out_sub)
        assert "bad_name______00001_.png" in os.listdir(out_sub), os.listdir(out_sub)
        assert res["ui"]["images"][0]["filename"].startswith("temp_bad_name______"), res["ui"]["images"]
        print("PASS sanitize:", res["ui"]["images"][0]["filename"])

        # 7. empty folder -> ComfyUI/output, no temp_ prefix
        name = unique("default_dir_unit_")
        res = node.save_images(make_images(1), filename=name, output_folder="")
        item = res["ui"]["images"][0]
        assert item["filename"] == f"{name}_00001_.png", item
        assert item["type"] == "output", item
        path = os.path.join(node.output_dir, item["subfolder"], item["filename"])
        assert os.path.isfile(path), path
        os.remove(path)
        print("PASS default output dir:", item)

        # 8. privacy flag keeps the output but tells the frontend to hide the node preview
        name = unique("privacy_unit_")
        res = node.save_images(make_images(1), filename=name, output_folder=out_sub, privacy=True)
        item = res["ui"]["images"][0]
        assert item.get("kkr_privacy") is True, item
        assert f"{name}_00001_.png" in os.listdir(out_sub), os.listdir(out_sub)
        print("PASS privacy save:", item)

        ghost2 = os.path.join(root, "ghost_privacy")
        res = node.save_images(
            make_images(1),
            filename=unique("privacy_preview_"),
            output_folder=ghost2,
            preview_only=True,
            privacy=True,
        )
        assert not os.path.exists(ghost2), "privacy preview created output_folder"
        assert res["ui"]["images"][0].get("kkr_privacy") is True, res["ui"]["images"]
        print("PASS privacy preview-only:", res["ui"]["images"][0]["filename"])

        # 9. auto-open runs once per save, records the folder, and respects privacy / preview-only
        opened = []
        original_open = node_module.open_folder
        node_module.open_folder = lambda path: opened.append(os.path.abspath(path))
        try:
            name = unique("autoopen_")
            node.save_images(
                make_images(1),
                filename=name,
                output_folder=out_sub,
                auto_open_folder=True,
                unique_id="auto-open-node",
            )
            assert opened == [os.path.abspath(out_sub)], opened
            assert folder_utils.get_last_folder("auto-open-node") == os.path.abspath(out_sub)

            opened.clear()
            node.save_images(
                make_images(1),
                filename=unique("autoopen_privacy_"),
                output_folder=out_sub,
                auto_open_folder=True,
                privacy=True,
                unique_id="auto-open-privacy",
            )
            assert opened == [], opened

            opened.clear()
            node.save_images(
                make_images(1),
                filename=unique("autoopen_preview_"),
                output_folder=os.path.join(root, "autoopen_ghost"),
                auto_open_folder=True,
                preview_only=True,
                unique_id="auto-open-preview",
            )
            assert opened == [], opened
            assert folder_utils.get_last_folder("auto-open-preview") == os.path.abspath(
                folder_utils.folder_paths.get_temp_directory()
            )

            opened.clear()
            node.save_images(
                make_images(1),
                filename=unique("autoopen_off_"),
                output_folder=out_sub,
                auto_open_folder=False,
                unique_id="auto-open-off",
            )
            assert opened == [], opened
        finally:
            node_module.open_folder = original_open
        print("PASS auto-open button backend")

        # 10. folder resolution used by the button route
        assert folder_utils.resolve_request_folder("route-test", str(out_sub), False) == os.path.abspath(
            out_sub
        )
        assert folder_utils.resolve_request_folder("route-test", "", False) == os.path.abspath(
            folder_utils.folder_paths.get_output_directory()
        )
        assert folder_utils.resolve_request_folder("route-test", "", True) == os.path.abspath(
            folder_utils.folder_paths.get_temp_directory()
        )
        try:
            folder_utils.resolve_request_folder("route-test", "Z:/definitely-not-exists-12345", False)
        except FileNotFoundError:
            pass
        else:
            raise AssertionError("missing external folder should raise FileNotFoundError")
        print("PASS folder route resolution")

        # 11. save and preview share one counter for the same name
        counter_out = os.path.join(root, "counter_out")
        name = unique("counter_")
        node.save_images(make_images(1), filename=name, output_folder=counter_out)
        node.save_images(
            make_images(1),
            filename=name,
            output_folder=counter_out,
            preview_only=True,
        )
        node.save_images(make_images(1), filename=name, output_folder=counter_out)
        saved_names = sorted(os.listdir(counter_out))
        assert saved_names == [f"{name}_00001_.png", f"{name}_00003_.png"], saved_names
        temp_name = os.path.join(
            folder_utils.folder_paths.get_temp_directory(), f"temp_{name}_00002_.png"
        )
        assert os.path.isfile(temp_name), temp_name
        print("PASS shared save/preview counter:", saved_names)

        # 12. timestamp sits between name and counter, and does not reset the counter
        stamp_out = os.path.join(root, "stamp_out")
        name = unique("stamp_")
        node.save_images(
            make_images(1),
            filename=name,
            output_folder=stamp_out,
            timestamp_mode="仅年月日",
        )
        node.save_images(
            make_images(1),
            filename=name,
            output_folder=stamp_out,
            timestamp_mode="仅日时分",
        )
        stamped = sorted(os.listdir(stamp_out))
        assert re.fullmatch(rf"{re.escape(name)}_\d{{8}}_00001_\.png", stamped[0]), stamped
        assert re.fullmatch(rf"{re.escape(name)}_\d{{6}}_00002_\.png", stamped[1]), stamped
        print("PASS timestamp modes:", stamped)

        # 13. empty name keeps one random code per node, so its counter also continues
        empty_out = os.path.join(root, "empty_stable")
        node.save_images(make_images(1), filename="", output_folder=empty_out, unique_id="stable-empty")
        node.save_images(make_images(1), filename="", output_folder=empty_out, unique_id="stable-empty")
        empty_names = sorted(os.listdir(empty_out))
        first = re.fullmatch(r"([a-z]{5})_00001_\.png", empty_names[0])
        second = re.fullmatch(r"([a-z]{5})_00002_\.png", empty_names[1])
        assert first and second and first.group(1) == second.group(1), empty_names
        print("PASS stable empty-name code:", empty_names)
    finally:
        shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    main()
