#!/usr/bin/env python3
"""Migrate legacy MyStringJoin / MyStringReplace type IDs in workflow JSON files.

Default mode is a dry run. Pass --apply together with --backup-dir to rewrite
the files after copying the originals to the backup directory.
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path


TYPE_REPLACEMENTS = {
    "MyStringJoin": "KKRStringJoin",
    "MyStringReplace": "KKRStringReplace",
}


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


def replace_type_ids(text: str) -> tuple[str, dict[str, int]]:
    counts: dict[str, int] = {}
    for old, new in TYPE_REPLACEMENTS.items():
        needle = f'"{old}"'
        count = text.count(needle)
        if count:
            counts[old] = count
            text = text.replace(needle, f'"{new}"')
    return text, counts


def backup_path_for(backup_dir: Path, root: Path, file_path: Path) -> Path:
    try:
        relative = file_path.relative_to(root)
    except ValueError:
        relative = Path(file_path.name)
    root_name = root.name if root.name else "files"
    return backup_dir / root_name / relative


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
    total_counts = {old: 0 for old in TYPE_REPLACEMENTS}

    for root, file_path in iter_json_files(roots):
        raw_bytes = file_path.read_bytes()
        text = raw_bytes.decode("utf-8")
        json.loads(text)  # Refuse to touch files that are not valid JSON.
        new_text, counts = replace_type_ids(text)
        if not counts:
            continue

        json.loads(new_text)
        total_files += 1
        for old, count in counts.items():
            total_counts[old] += count

        summary = ", ".join(f"{old}={count}" for old, count in counts.items())
        print(f"{file_path} :: {summary}")

        if args.apply:
            backup_path = backup_path_for(args.backup_dir, root, file_path)
            backup_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file_path, backup_path)
            file_path.write_bytes(new_text.encode("utf-8"))

    mode = "APPLIED" if args.apply else "DRY-RUN"
    detail = ", ".join(f"{old}={count}" for old, count in total_counts.items())
    print(f"{mode}: files={total_files}, references={sum(total_counts.values())} ({detail})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
