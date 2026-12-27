---
name: preflight-qa
description: Run a local pre-flight QA check before mutating files or calling tools.
context: inline
metadata:
  layer: hooks
---

# Pre-flight QA

Before writing, deleting, or running a command:

1. Confirm the ADK home is writable.
2. Confirm live model backends, if selected, use a loopback URL.
3. Confirm `AIE_PROTECTED_PATHS` and `AIE_BLOCKED_ROOTS` are honored.
4. Stop if the pre-flight hook reports a block.

Stay local-first. Do not call a paid API.
