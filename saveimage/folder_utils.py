"""输出目录解析、最近保存目录记录，以及本地打开资源管理器。"""

import os
import subprocess
import sys

import folder_paths


_LAST_FOLDER = {}


def resolve_output_dir(raw):
    raw = (raw or "").strip().strip('"').strip("'")
    if not raw:
        return folder_paths.get_output_directory()
    raw = os.path.expandvars(os.path.expanduser(raw))
    if not os.path.isabs(raw):
        raw = os.path.join(folder_paths.get_output_directory(), raw)
    return os.path.abspath(raw)


def is_inside(base, path):
    try:
        base = os.path.normcase(os.path.realpath(base))
        path = os.path.normcase(os.path.realpath(path))
        return os.path.commonpath([base, path]) == base
    except ValueError:
        return False


def relative_subfolder(base, path):
    rel = os.path.relpath(path, base)
    return "" if rel == "." else rel.replace(os.sep, "/")


def remember_last_folder(node_id, folder):
    if node_id is None:
        return
    _LAST_FOLDER[str(node_id)] = os.path.abspath(folder)


def get_last_folder(node_id):
    if node_id is None:
        return None
    return _LAST_FOLDER.get(str(node_id))


def forget_last_folder(node_id):
    if node_id is None:
        return
    _LAST_FOLDER.pop(str(node_id), None)


def open_folder(path):
    path = os.path.abspath(path)
    if not os.path.isdir(path):
        raise FileNotFoundError(f"文件夹不存在：{path}")
    if sys.platform == "win32":
        os.startfile(path)
    elif sys.platform == "darwin":
        subprocess.Popen(["open", path])
    else:
        subprocess.Popen(["xdg-open", path])


def is_loopback(request):
    remote = request.remote or ""
    return remote in ("127.0.0.1", "::1") or remote.startswith("::ffff:127.0.0.1")


def resolve_request_folder(node_id, raw_folder, preview_only):
    if preview_only:
        return folder_paths.get_temp_directory()

    path = resolve_output_dir(raw_folder)
    if is_inside(folder_paths.get_output_directory(), path):
        os.makedirs(path, exist_ok=True)
        return path
    if os.path.isdir(path):
        return path

    # 外部目录还没创建时，回退到该节点上一次实际保存的位置。
    recorded = get_last_folder(node_id)
    if recorded and os.path.isdir(recorded) and not is_inside(
        folder_paths.get_temp_directory(), recorded
    ):
        return recorded

    if recorded:
        forget_last_folder(node_id)
    raise FileNotFoundError(
        f"目标文件夹尚未创建：{path}；请先运行一次保存，或检查输出路径。"
    )
