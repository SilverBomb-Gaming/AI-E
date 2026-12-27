---
name: recipe-autodiscovery
description: Discover or save a local recipe workflow from the Phase 2 SQLite recipe store.
context: inline
metadata:
  layer: knowledge
---

# Recipe auto-discovery

Use the existing Phase 2 recipe store. Do not invent a second recipe database.

1. Call `recipe_search` with the current project namespace and the request text.
2. If a recipe matches the trigger, follow its stored steps.
3. If the operator asks to remember a repeated workflow, call `recipe_save` with title, trigger, and steps.
4. If nothing matches, say so and continue.

Recipes live in `aie.knowledge.recipes`. Skills only point at that store.
