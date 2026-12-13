# Third-party local tools

AI-E does not vendor these programs, their weights, or their source. Each one stays on the owner's machine and is started as a separate process when a path is configured or auto-detected. If a tool is missing, that feature stays off.

| Tool | Upstream | License | How AI-E uses it |
| --- | --- | --- | --- |
| blender-skills-headless | automatorsplus/blender-skills headless fork | MIT | External process. Skill files stay on disk. AI-E writes a scene wrapper and runs `blender -b -P scene.py`. |
| blender-agent-skills | digitalkeed/blender-agent-skills | MIT | External process. `gallery/` is not read and is not shipped. |
| sfx-skill | owoevan-dev/sfx-skill | MIT | External Python process. `render` and `doctor` only. |
| sloptrim | seyedehsanhadi/sloptrim | Apache-2.0 | External Python process. `scripts/detect.py` scores copy. |
| explainer-video | kaomei/explainer-video | MIT | External Node process through `bin/cli.mjs` only. |
| Sculta | wrong-nebula/sculta (`sculta-3d`) | GPL-3.0-or-later | External process only. AI-E never copies or imports this code. |
| open-factory-spec | warpdotdev/open-factory-spec | MIT | Reference only. Nothing is executed and there is no package dependency. |

GPL-3.0-or-later software is not linked, imported, or committed into this repository. Install Sculta outside the repo and point `AIE_SCULTA_PREFIX` at that prefix.

Stand-in previews also start two programs that are not vendored:

| Tool | Upstream | License | How AI-E uses it |
| --- | --- | --- | --- |
| Blender | blender.org | GPL-2.0-or-later | External process only. `blender -b --factory-startup -P scene.py`. AI-E does not bundle Blender. |
| Ollama | ollama.com | model licenses vary | Local HTTP API on the owner's machine. AI-E does not download or redistribute weights. |

Tencent CodeV is not a dependency. The stand-in generator does not include CodeV source.

Setup for each tool is in [local-tools.md](local-tools.md).
