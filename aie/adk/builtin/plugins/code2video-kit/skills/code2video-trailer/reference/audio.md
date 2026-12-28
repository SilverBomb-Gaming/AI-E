<!--
Adapted from NVlabs/nanolize nano-code2video references/audio.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: same safety floor, job-local wav path.
-->

# Procedural audio

Write `build/audio.wav` with numpy/scipy. `SR=44100`. `N_SAMPLES=round(DUR*SR)`.

```python
import numpy as np
from scipy.io import wavfile
DUR, SR = 8, 44100
N_SAMPLES = int(round(DUR * SR))
mix = np.zeros((2, N_SAMPLES), dtype=np.float64)
def put(x, t0, g=1, pan=0.5):
    i = max(0, int(round(t0 * SR))); n = max(0, min(len(x), N_SAMPLES - i))
    if n:
        mix[0, i:i+n] += x[:n] * g * (1 - pan)
        mix[1, i:i+n] += x[:n] * g * pan
peak = float(np.max(np.abs(mix)))
assert np.isfinite(peak) and peak > 1e-3 and mix.shape == (2, N_SAMPLES)
wavfile.write('build/audio.wav', SR, (mix.T / max(peak, 1.0) * 0.88 * 32767).astype(np.int16))
```

Keep writes inside `[0, N_SAMPLES)`. Fail on NaN, silence, or length drift. Match audio duration to the video. QA checks peak/RMS with ffmpeg `volumedetect`.
