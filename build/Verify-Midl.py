"""Verify Windows MIDL actions and rebaseline name-index-only TLB differences."""

import hashlib
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path


def normalize_name_index(data):
    if data[:8] != b"MSFT\x02\x00\x01\x00":
        raise ValueError("Unexpected type library format")
    (type_count,) = struct.unpack_from("<I", data, 0x20)
    segments = 0x54 + 4 * type_count
    table, table_length = struct.unpack_from("<II", data, segments + 6 * 16)
    names, names_length = struct.unpack_from("<II", data, segments + 7 * 16)
    if table_length != 512 or table + table_length > names or names + names_length > len(data):
        raise ValueError("Unexpected type library name table")

    normalized = bytearray(data)
    normalized[table:table + table_length] = bytes(table_length)
    entries = {}
    offset = 0
    while offset < names_length:
        start = names + offset
        _, next_name, length, _, name_hash = struct.unpack_from("<iiBBH", data, start)
        entries[offset] = (next_name, name_hash & 127)
        normalized[start + 4:start + 8] = bytes(4)
        normalized[start + 10:start + 12] = bytes(2)
        offset += (12 + length + 3) & ~3
    if offset != names_length:
        raise ValueError("Invalid name record length")

    visited = set()
    for bucket, name_offset in enumerate(struct.unpack_from("<128i", data, table)):
        while name_offset != -1:
            if name_offset in visited or name_offset not in entries:
                raise ValueError("Invalid name index chain")
            visited.add(name_offset)
            name_offset, actual_bucket = entries[name_offset]
            if actual_bucket != bucket:
                raise ValueError("Index bucket does not match the record hash")
    if len(visited) != len(entries):
        raise ValueError("Name record missing from index")
    return normalized


def load_actions(build_dir):
    midl_rules = {}
    templates = []
    actions = []
    rule = None
    with (build_dir / "toolchain.ninja").open(encoding="utf-8") as lines:
        for line in lines:
            if line.startswith("rule "):
                rule = line.split()[1]
            elif line.startswith("  command = "):
                if "/midl.py environment.x64 " in line and ".tlb " in line:
                    midl_rules[rule] = line.strip().removeprefix("command = ").split()[1:]
                if "/generate_user_system_idl.py " in line:
                    templates.append(line.strip().removeprefix("command = ").split()[1:])
            elif line.startswith("build gen/") and (".tlb:" in line or ".tlb " in line):
                if ": " not in line:
                    continue
                outputs, action = line.strip().split(": ", 1)
                action_rule, *inputs = action.split()
                if action_rule not in midl_rules:
                    continue
                tlb = next(Path(file) for file in outputs.split()[1:] if file.endswith(".tlb"))
                args = [
                    arg.replace("${source_name_part}", tlb.stem)
                    .replace("${in}", inputs[0]).replace("$:", ":")
                    for arg in midl_rules[action_rule]
                ]
                actions.append((tlb, args))
    return templates, actions


def run(python, args, build_dir):
    return subprocess.run(
        [str(python), *args], cwd=build_dir, check=False,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace"
    )


def compare_and_rebaseline(build_dir, tlb, args, result, backup_dir):
    match = re.search(r"^  copy /y (.+)\\\* (.+)$", result.stdout, re.MULTILINE)
    if not match:
        raise RuntimeError(result.stdout)
    generated = Path(match.group(1)).resolve()
    baseline = (build_dir / match.group(2).strip()).resolve()
    allowed_baseline = (build_dir / "../../third_party/win_build_output/midl").resolve()
    if not baseline.is_relative_to(allowed_baseline) or baseline.name != "x64":
        raise ValueError(f"Unexpected reference directory: {baseline}")

    generated_tlb = generated / tlb.name
    reference = baseline / tlb.name
    original = reference.read_bytes()
    replacement = generated_tlb.read_bytes()
    if original == replacement or normalize_name_index(original) != normalize_name_index(replacement):
        raise ValueError(f"Mismatch is not limited to name index bytes: {tlb}\n{result.stdout}")
    for filename in args[7:11]:
        if filename != "none" and (generated / filename).read_bytes() != (baseline / filename).read_bytes():
            raise ValueError(f"MIDL also changed {filename}")

    backup = backup_dir / reference.relative_to(allowed_baseline)
    backup.parent.mkdir(parents=True, exist_ok=True)
    if not backup.exists():
        shutil.copyfile(reference, backup)
    reference.write_bytes(replacement)
    print(f"Rebased {tlb.name}: {hashlib.sha256(original).hexdigest()} -> "
          f"{hashlib.sha256(replacement).hexdigest()}", flush=True)


def main():
    root = Path(sys.argv[1]).resolve()
    build_dir = root / "src/out/Quartz"
    python = root / "src/third_party/cpython3/host/bin/python3.exe"
    backup_dir = root / "logs/midl-originals"
    templates, actions = load_actions(build_dir)
    if not actions:
        raise ValueError("No matching MIDL actions in generated Ninja toolchain")
    for args in templates:
        output = build_dir / args[args.index("--idl_output_file") + 1]
        if not output.is_file():
            output.parent.mkdir(parents=True, exist_ok=True)
            result = run(python, args, build_dir)
            if result.returncode:
                raise RuntimeError(result.stdout)
    failures = []
    for tlb, args in actions:
        try:
            (build_dir / tlb).parent.mkdir(parents=True, exist_ok=True)
            result = run(python, args, build_dir)
            if result.returncode:
                compare_and_rebaseline(build_dir, tlb, args, result, backup_dir)
                result = run(python, args, build_dir)
            if result.returncode:
                raise RuntimeError(result.stdout)
            print(f"Verified {tlb}", flush=True)
        except (RuntimeError, ValueError, OSError) as exc:
            failures.append(tlb)
            print(f"Failed {tlb}: {exc}", flush=True)
    print(f"Verified {len(actions) - len(failures)} of {len(actions)} MIDL actions")
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
