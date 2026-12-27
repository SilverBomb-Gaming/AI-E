---
name: local-recipe-lookup
description: Find a saved local recipe workflow for ingest, retrieval, or a repeated operator procedure.
context: inline
metadata:
  layer: knowledge
---

# Local recipe lookup

Use the existing Phase 2 recipe store. Do not invent a second recipe database.

1. Call `recipe_search` with the current project namespace.
2. Follow the stored steps only when the trigger matches the request.
3. If no recipe matches, say so and continue with the constitution.

Recipes live in `aie.knowledge.recipes`. Skills only point at that store.
