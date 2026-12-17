#!/usr/bin/env python3
"""Migrate legacy POS Prompt workflow nodes to the final KKRPromptComposer type.

Handles both legacy shapes:
- POSPromptComposer with the old single-camera widget layout (converted to the
  dual-camera layout before renaming);
- POSPromptComposerV2 / POSPromptComposer with the dual-camera layout (renamed
  to KKRPromptComposer).

Default mode is a dry run; use --apply --backup-dir to write while backing up
the original files.
"""

from __future__ import annotations

import argparse
import copy
import json
import shutil
from pathlib import Path


LEGACY_V1_TYPE = "POSPromptComposer"
LEGACY_V2_TYPE = "POSPromptComposerV2"
FINAL_TYPE = "KKRPromptComposer"
CAMERA2_INPUTS = (
    ("camera2_mode", "COMBO"),
    ("camera2_preset", "STRING"),
    ("camera2_strength", "FLOAT"),
)


def default_roots() -> list[Path]:
    comfy_root = Path(__file__).resolve().parents[3]
    return [
        comfy_root / "user" / "default" / "workflows",
        comfy_root / "user" / "default" / "subgraphs",
    ]


def iter_json_files(roots: list[Path]):
    seen: set[Path] = set()
    for root in roots:
        if root.is_dir():
            for path in sorted(root.rglob("*.json")):
                resolved = path.resolve()
                if resolved not in seen:
                    seen.add(resolved)
                    yield root, path
        elif root.is_file() and root.suffix.lower() == ".json":
            resolved = root.resolve()
            if resolved not in seen:
                seen.add(resolved)
                yield root.parent, root


def _rename_input(input_obj: dict, new_name: str) -> None:
    input_obj["name"] = new_name
    input_obj["localized_name"] = new_name
    widget = input_obj.get("widget")
    if isinstance(widget, dict):
        widget["name"] = new_name


def _has_legacy_v1_shape(node: dict) -> bool:
    inputs = node.get("inputs")
    if not isinstance(inputs, list):
        return False
    names = {item.get("name") for item in inputs if isinstance(item, dict)}
    return "view_mode" in names or "view_preset" in names or "view_strength" in names


def _convert_v1_layout(node: dict) -> None:
    inputs = node.get("inputs")
    if isinstance(inputs, list):
        new_inputs = []
        camera2_inserted = False
        for input_obj in inputs:
            if not isinstance(input_obj, dict):
                new_inputs.append(input_obj)
                continue
            name = input_obj.get("name")
            if name == "view_mode":
                renamed = copy.deepcopy(input_obj)
                _rename_input(renamed, "camera_mode")
                new_inputs.append(renamed)
            elif name == "view_preset":
                renamed = copy.deepcopy(input_obj)
                _rename_input(renamed, "camera_preset")
                new_inputs.append(renamed)
            elif name == "view_strength":
                renamed = copy.deepcopy(input_obj)
                _rename_input(renamed, "camera_strength")
                new_inputs.append(renamed)
                if not camera2_inserted:
                    for camera2_name, camera2_type in CAMERA2_INPUTS:
                        new_inputs.append({
                            "localized_name": camera2_name,
                            "name": camera2_name,
                            "type": camera2_type,
                            "widget": {"name": camera2_name},
                            "link": None,
                        })
                    camera2_inserted = True
            else:
                new_inputs.append(input_obj)
        node["inputs"] = new_inputs

    values = node.get("widgets_values")
    if isinstance(values, list) and len(values) >= 11:
        node["widgets_values"] = (
            values[:3]
            + ["外部输入", "—", 1]
            + values[3:]
        )


def migrate_node(node: dict) -> bool:
    node_type = node.get("type")
    if node_type not in (LEGACY_V1_TYPE, LEGACY_V2_TYPE, FINAL_TYPE):
        return False

    legacy_shape = _has_legacy_v1_shape(node)
    if legacy_shape:
        _convert_v1_layout(node)

    changed = legacy_shape or node_type != FINAL_TYPE
    node["type"] = FINAL_TYPE

    properties = node.setdefault("properties", {})
    if isinstance(properties, dict):
        if properties.get("Node name for S&R") in (LEGACY_V1_TYPE, LEGACY_V2_TYPE):
            properties["Node name for S&R"] = FINAL_TYPE

    return changed


def migrate_tree(obj, counter: list[int]) -> None:
    if isinstance(obj, dict):
        if migrate_node(obj):
            counter[0] += 1
        for value in obj.values():
            migrate_tree(value, counter)
    elif isinstance(obj, list):
        for value in obj:
            migrate_tree(value, counter)


def backup_path_for(backup_dir: Path, root: Path, file_path: Path) -> Path:
    try:
        relative = file_path.relative_to(root)
    except ValueError:
        relative = Path(file_path.name)
    return backup_dir / root.name / relative


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "paths",
        nargs="*",
        type=Path,
        help="Workflow JSON files or directories; defaults to user/default/workflows and subgraphs.",
    )
    parser.add_argument("--apply", action="store_true", help="Rewrite files in place.")
    parser.add_argument(
        "--backup-dir",
        type=Path,
        help="Required with --apply: directory used to store copies of modified files.",
    )
    args = parser.parse_args()
    if args.apply and args.backup_dir is None:
        parser.error("--apply requires --backup-dir")

    roots = [path.resolve() for path in args.paths] if args.paths else default_roots()
    total_files = 0
    total_nodes = 0

    for root, file_path in iter_json_files(roots):
        raw = file_path.read_text(encoding="utf-8-sig")
        data = json.loads(raw)
        counter = [0]
        migrate_tree(data, counter)
        if counter[0] == 0:
            continue

        total_files += 1
        total_nodes += counter[0]
        print(f"{file_path} :: nodes={counter[0]}")

        if args.apply:
            compact = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            if raw.rstrip("\n") == compact:
                new_text = compact + ("\n" if raw.endswith("\n") else "")
            else:
                new_text = json.dumps(data, ensure_ascii=False, indent=2)
                if raw.endswith("\n"):
                    new_text += "\n"
            backup_path = backup_path_for(args.backup_dir, root, file_path)
            backup_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file_path, backup_path)
            file_path.write_text(new_text, encoding="utf-8", newline="")

    mode = "APPLIED" if args.apply else "DRY-RUN"
    print(f"{mode}: files={total_files}, nodes={total_nodes}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
