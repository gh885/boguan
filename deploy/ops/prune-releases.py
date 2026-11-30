#!/usr/bin/env python3
"""保留当前版本、上一版本与一个更旧版本；按 release 根目录判断保护对象。"""
from pathlib import Path
import shutil
import sys


def release_root(path: Path) -> Path:
    resolved = path.resolve()
    return resolved.parent if resolved.name == "dist" else resolved


root = Path(sys.argv[1])
protected = {release_root(root / "dist"), release_root(root / sys.argv[2])}
releases = sorted((root / "releases").iterdir(), key=lambda path: path.name, reverse=True)
kept = sum(1 for path in protected if path.is_dir())
for release in releases:
    if not release.is_dir() or release.is_symlink() or release.resolve() in protected:
        continue
    if kept < 3:
        kept += 1
    else:
        shutil.rmtree(release)
