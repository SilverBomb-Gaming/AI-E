---
name: isolated-code-review
description: Review local source for defects, missing tests, and portability issues.
context: fork
metadata:
  context: fork
---

# Isolated code review

Run this review in a forked subagent so the parent transcript stays small.

1. Read the files named in the request.
2. Report defects, missing tests, and hardcoded machine paths.
3. Return findings only. Do not write files.
