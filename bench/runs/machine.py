"""The machine and the versions behind the results, kept next to them."""

import json
import os
import platform
from pathlib import Path
from subprocess import check_output

import duckdb

from bench.runs.kernel import physical_cores


def lines(*command: str) -> list[str]:
    return [line.strip() for line in check_output(command, text=True).splitlines()]


def describe() -> dict[str, object]:
    [model] = [line for line in lines("lscpu") if line.startswith("Model name:")]
    return {
        "commit": lines("git", "rev-parse", "HEAD")[0],
        "processor": model.removeprefix("Model name:").strip(),
        "physical_cores": len(physical_cores()),
        "memory_bytes": os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE"),
        "disks": lines(
            "lsblk", "--nodeps", "--noheadings", "--output", "NAME,SIZE,MODEL", "--exclude", "7"
        ),
        "kernel": platform.release(),
        "docker": lines("docker", "version", "--format", "{{.Server.Version}}")[0],
        "python": platform.python_version(),
        "duckdb": duckdb.__version__,
        "images": sorted(lines("docker", "compose", "--profile", "*", "config", "--images")),
    }


def check_machine(file: Path) -> None:
    """Results from two machines, or two versions, never enter the same file."""
    found = describe()
    if not file.exists():
        file.write_text(json.dumps(found, indent=2) + "\n")
    elif (known := json.loads(file.read_text())) != found:
        changed = [name for name in found if known.get(name) != found[name]]
        raise SystemExit(f"{file}: these results come from another {', '.join(changed)}")
