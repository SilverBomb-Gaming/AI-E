---
name: recipe-autodiscovery
description: Discover or save a local recipe workflow from the Phase 2 SQLite recipe store.
context: inline
metadata:
  layer: knowledge
---

# Recipe auto-discovery

Use the existing Phase 2 recipe store. Do not invent a second recipe database.

1. Call `recipe_search` with the current project namespace.
2. Follow stored steps when the trigger matches.
3. Call `recipe_save` only when the operator asks to remember a workflow.
