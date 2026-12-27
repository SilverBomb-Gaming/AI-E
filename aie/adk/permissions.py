"""Permission profiles shared by tools, subagents, and teams."""

from __future__ import annotations

from dataclasses import dataclass


PROFILES = ("readonly", "restricted", "standard")


@dataclass(frozen=True)
class PermissionProfile:
    name: str
    allow_write: bool
    allow_shell: bool
    allow_network: bool
    allow_delegate: bool

    def to_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "allow_write": self.allow_write,
            "allow_shell": self.allow_shell,
            "allow_network": self.allow_network,
            "allow_delegate": self.allow_delegate,
        }


_PROFILES = {
    "readonly": PermissionProfile("readonly", False, False, False, False),
    "restricted": PermissionProfile("restricted", False, True, False, False),
    "standard": PermissionProfile("standard", True, True, False, True),
}


def get_profile(name: str | None) -> PermissionProfile:
    key = (name or "standard").strip().lower()
    if key not in _PROFILES:
        key = "standard"
    return _PROFILES[key]


def intersect_profiles(parent: PermissionProfile, child: PermissionProfile) -> PermissionProfile:
    """A child cannot exceed the parent boundary."""

    return PermissionProfile(
        name=child.name,
        allow_write=parent.allow_write and child.allow_write,
        allow_shell=parent.allow_shell and child.allow_shell,
        allow_network=parent.allow_network and child.allow_network,
        allow_delegate=parent.allow_delegate and child.allow_delegate,
    )
