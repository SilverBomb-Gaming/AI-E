"""Layer 5: versioned local plugin bundles.

A plugin is a directory with ``aie-plugin.json`` or ``plugin.json`` plus
optional ``skills/``, ``agents/``, ``hooks/``, and ``commands/``. The
registry lives under ``$AIE_HOME/plugins``. Enable wires those assets into
Layers 2-4. Nothing is downloaded.
"""

from __future__ import annotations

import json
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

from .errors import PluginError
from .paths import plugin_registry_path, plugins_dir, resolve_aie_home

MANIFEST_NAMES = ("aie-plugin.json", "plugin.json")
_NAME = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
_VERSION = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$")


@dataclass(frozen=True)
class PluginManifest:
    name: str
    version: str
    description: str
    root: str
    skills: str = "skills"
    agents: str = "agents"
    hooks: str = "hooks"
    commands: str = "commands"
    raw: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "version": self.version,
            "description": self.description,
            "root": self.root,
            "skills": self.skills,
            "agents": self.agents,
            "hooks": self.hooks,
            "commands": self.commands,
        }


@dataclass(frozen=True)
class InstalledPlugin:
    manifest: PluginManifest
    enabled: bool
    install_path: str

    def to_dict(self) -> dict[str, Any]:
        payload = self.manifest.to_dict()
        payload["enabled"] = self.enabled
        payload["install_path"] = self.install_path
        return payload


@dataclass(frozen=True)
class PluginAssets:
    skill_dirs: tuple[Path, ...]
    agent_dirs: tuple[Path, ...]
    hook_files: tuple[Path, ...]
    commands: tuple[dict[str, Any], ...]


def find_manifest(root: Path) -> Path:
    for name in MANIFEST_NAMES:
        candidate = root / name
        if candidate.is_file():
            return candidate
    raise PluginError(f"plugin manifest not found in {root}")


def validate_plugin(path: str | Path) -> PluginManifest:
    root = Path(path).expanduser().resolve()
    if not root.is_dir():
        raise PluginError(f"plugin path is not a directory: {root}")
    manifest_path = find_manifest(root)
    try:
        payload = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise PluginError(f"plugin manifest is not valid JSON: {exc}") from exc
    if not isinstance(payload, dict):
        raise PluginError("plugin manifest must be a JSON object")
    name = str(payload.get("name") or "").strip()
    version = str(payload.get("version") or "").strip()
    description = str(payload.get("description") or "").strip()
    if not _NAME.match(name):
        raise PluginError("plugin name must be lowercase letters, digits, dot, underscore, or hyphen")
    if not _VERSION.match(version):
        raise PluginError("plugin version must look like 1.0.0")
    if not description:
        raise PluginError("plugin description is required")
    skills = str(payload.get("skills") or "skills")
    agents = str(payload.get("agents") or "agents")
    hooks = str(payload.get("hooks") or "hooks")
    commands = str(payload.get("commands") or "commands")
    for relative in (skills, agents, hooks, commands):
        if Path(relative).is_absolute() or ".." in Path(relative).parts:
            raise PluginError(f"plugin path escapes the bundle: {relative}")
    return PluginManifest(
        name=name,
        version=version,
        description=description,
        root=str(root),
        skills=skills,
        agents=agents,
        hooks=hooks,
        commands=commands,
        raw=payload,
    )


class PluginRegistry:
    def __init__(
        self,
        env: Mapping[str, str] | None = None,
        *,
        home: Path | None = None,
    ) -> None:
        self.env = env
        self.home = home
        self.root = plugins_dir(env, home=home)
        self.registry_path = plugin_registry_path(env, home=home)
        self.install_root = self.root / "installed"

    def list_plugins(self) -> tuple[InstalledPlugin, ...]:
        data = self._read()
        items = []
        for name, record in sorted((data.get("plugins") or {}).items()):
            items.append(self._installed_from_record(name, record))
        return tuple(items)

    def install(self, path: str | Path, *, enable: bool = True) -> InstalledPlugin:
        manifest = validate_plugin(path)
        self.install_root.mkdir(parents=True, exist_ok=True)
        destination = self.install_root / manifest.name
        if destination.exists():
            shutil.rmtree(destination)
        shutil.copytree(manifest.root, destination)
        installed_manifest = validate_plugin(destination)
        data = self._read()
        plugins = dict(data.get("plugins") or {})
        plugins[manifest.name] = {
            "name": installed_manifest.name,
            "version": installed_manifest.version,
            "description": installed_manifest.description,
            "enabled": bool(enable),
            "path": str(destination),
        }
        data["plugins"] = plugins
        self._write(data)
        return InstalledPlugin(installed_manifest, bool(enable), str(destination))

    def uninstall(self, name: str) -> None:
        data = self._read()
        plugins = dict(data.get("plugins") or {})
        record = plugins.pop(name, None)
        if record is None:
            raise PluginError(f"plugin is not installed: {name}")
        install_path = Path(str(record.get("path") or self.install_root / name))
        if install_path.exists():
            shutil.rmtree(install_path)
        data["plugins"] = plugins
        self._write(data)

    def enable(self, name: str) -> InstalledPlugin:
        return self._set_enabled(name, True)

    def disable(self, name: str) -> InstalledPlugin:
        return self._set_enabled(name, False)

    def load_enabled_assets(self) -> PluginAssets:
        skill_dirs: list[Path] = []
        agent_dirs: list[Path] = []
        hook_files: list[Path] = []
        commands: list[dict[str, Any]] = []
        for plugin in self.list_plugins():
            if not plugin.enabled:
                continue
            root = Path(plugin.install_path)
            skills = root / plugin.manifest.skills
            agents = root / plugin.manifest.agents
            hooks_dir = root / plugin.manifest.hooks
            commands_dir = root / plugin.manifest.commands
            if skills.is_dir():
                skill_dirs.append(skills)
            if agents.is_dir():
                agent_dirs.append(agents)
            hook_file = hooks_dir / "hooks.json"
            if hook_file.is_file():
                hook_files.append(hook_file)
            elif (root / "hooks.json").is_file():
                hook_files.append(root / "hooks.json")
            if commands_dir.is_dir():
                for path in sorted(commands_dir.glob("*.json")):
                    payload = json.loads(path.read_text(encoding="utf-8"))
                    if isinstance(payload, dict) and payload.get("name"):
                        payload = dict(payload)
                        payload["plugin"] = plugin.manifest.name
                        commands.append(payload)
        return PluginAssets(tuple(skill_dirs), tuple(agent_dirs), tuple(hook_files), tuple(commands))

    def _set_enabled(self, name: str, enabled: bool) -> InstalledPlugin:
        data = self._read()
        plugins = dict(data.get("plugins") or {})
        record = plugins.get(name)
        if not isinstance(record, dict):
            raise PluginError(f"plugin is not installed: {name}")
        record = dict(record)
        record["enabled"] = enabled
        plugins[name] = record
        data["plugins"] = plugins
        self._write(data)
        return self._installed_from_record(name, record)

    def _installed_from_record(self, name: str, record: Mapping[str, Any]) -> InstalledPlugin:
        path = Path(str(record.get("path") or self.install_root / name))
        if path.is_dir():
            manifest = validate_plugin(path)
        else:
            manifest = PluginManifest(
                name=name,
                version=str(record.get("version") or "0.0.0"),
                description=str(record.get("description") or ""),
                root=str(path),
            )
        return InstalledPlugin(manifest, bool(record.get("enabled", False)), str(path))

    def _read(self) -> dict[str, Any]:
        if not self.registry_path.is_file():
            return {"plugins": {}}
        payload = json.loads(self.registry_path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            return {"plugins": {}}
        payload.setdefault("plugins", {})
        return payload

    def _write(self, data: Mapping[str, Any]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        self.registry_path.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def default_registry(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> PluginRegistry:
    resolve_aie_home(env, home=home)
    return PluginRegistry(env, home=home)
