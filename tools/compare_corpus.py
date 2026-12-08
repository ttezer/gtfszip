#!/usr/bin/env python3
"""Manually compare gtfszip's directory index with Python zipfile."""

from __future__ import annotations

import argparse
import subprocess
import sys
import zipfile
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CORPUS = PROJECT_ROOT.parent / "gtfs-analyzer" / "notgit" / "corpus" / "zips"
DEFAULT_BINARY = PROJECT_ROOT / "target" / "debug" / "examples" / "list_entries"


def raw_name(info: zipfile.ZipInfo) -> bytes:
    encoding = "utf-8" if info.flag_bits & (1 << 11) else "cp437"
    return info.orig_filename.encode(encoding)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-dir", type=Path, default=DEFAULT_CORPUS)
    parser.add_argument("--binary", type=Path, default=DEFAULT_BINARY)
    args = parser.parse_args()

    files = sorted(path for path in args.corpus_dir.iterdir() if path.is_file())
    if args.binary == DEFAULT_BINARY or not args.binary.is_file():
        subprocess.run(
            ["cargo", "build", "--example", "list_entries"],
            cwd=PROJECT_ROOT,
            check=True,
        )

    compared = 0
    errors = []
    for batch_start in range(0, len(files), 64):
        batch = files[batch_start : batch_start + 64]
        result = subprocess.run(
            [str(args.binary), *(str(path) for path in batch)],
            cwd=PROJECT_ROOT,
            check=True,
            capture_output=True,
            text=True,
        )
        rows = result.stdout.splitlines()
        if len(rows) != len(batch):
            raise RuntimeError("list_entries returned an unexpected number of result lines")

        for path, row in zip(batch, rows):
            compared += 1
            try:
                with zipfile.ZipFile(path) as archive:
                    expected_names = [raw_name(info).hex() for info in archive.infolist()]
                fields = row.split("\t", 2)
                actual_names = fields[2].split(",") if len(fields) > 2 and fields[2] else []
                if not fields or fields[0] != "OK":
                    errors.append((path.name, "Python opened archive but gtfszip rejected it"))
                elif int(fields[1]) != len(expected_names) or actual_names != expected_names:
                    errors.append((path.name, f"entry mismatch: gtfszip={len(actual_names)}, zipfile={len(expected_names)}"))
            except (zipfile.BadZipFile, OSError, UnicodeEncodeError):
                if row != "ERR":
                    errors.append((path.name, "Python rejected archive but gtfszip accepted it"))

    print(f"Compared {compared} files; mismatches={len(errors)}")
    for name, message in errors:
        print(f"{name}: {message}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
