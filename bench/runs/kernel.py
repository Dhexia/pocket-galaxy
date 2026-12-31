"""What Linux knows of a run: the counters of its control group, in version 2."""

import os
import re
from dataclasses import dataclass
from pathlib import Path

GROUPS = Path("/sys/fs/cgroup")
CORES = Path("/sys/devices/system/cpu")


@dataclass(frozen=True)
class Counters:
    # Bytes read from each disk.
    disks: dict[str, int]
    # Since the engine started.
    peak_bytes: int
    # How many times the kernel had to take memory back at the limit, from the disk cache first.
    limit_hits: int
    oom_kills: int


def group_of(process: str) -> Path:
    """Inside a container, the path starts at the container: a process can always find its own."""
    [line] = Path(f"/proc/{process}/cgroup").read_text().splitlines()
    return GROUPS / line.removeprefix("0::/")


def counters(group: Path) -> Counters:
    disks = {}
    for line in (group / "io.stat").read_text().splitlines():
        disk, *fields = line.split()
        disks[disk] = int(dict(field.split("=") for field in fields).get("rbytes", 0))
    events = dict(line.split() for line in (group / "memory.events").read_text().splitlines())
    return Counters(
        disks=disks,
        peak_bytes=int((group / "memory.peak").read_text()),
        limit_hits=int(events["max"]),
        oom_kills=int(events["oom_kill"]),
    )


def most_read(before: dict[str, int], after: dict[str, int]) -> int:
    """An array of disks and its disks count the same bytes: the largest number has them all."""
    return max((count - before.get(disk, 0) for disk, count in after.items()), default=0)


def between(before: Counters, after: Counters) -> dict[str, float]:
    return {
        "disk_bytes": most_read(before.disks, after.disks),
        "peak_bytes": after.peak_bytes,
        "limit_hits": after.limit_hits - before.limit_hits,
        "oom_kills": after.oom_kills - before.oom_kills,
    }


def physical_cores() -> list[int]:
    """The first thread of each core: two threads share the units of their core."""
    siblings = {file.read_text() for file in CORES.glob("cpu[0-9]*/topology/thread_siblings_list")}
    return sorted(int(re.split("[,-]", threads)[0]) for threads in siblings)


def empty_disk_cache() -> None:
    os.sync()
    Path("/proc/sys/vm/drop_caches").write_text("3")
