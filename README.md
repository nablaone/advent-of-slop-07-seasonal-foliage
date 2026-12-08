# Seasonal foliage

Day 7 of [Advent of AI Slop](https://advent-of-slop.quesma.com): a tree that follows your mood.

**Live:** https://nablaone.github.io/advent-of-slop-07-seasonal-foliage/

Turn on the camera and smile: the tree buds, blossoms and grows a full summer crown. Look sad: the leaves turn
yellow, orange and red, fall to the ground, and snow comes. No camera? Hold ↑ to smile and ↓ to frown.

Face detection runs entirely in the browser. No video or image leaves your device.

Start in a given season with the link: `#spring`, `#summer`, `#autumn`, `#winter`.

## Sources

- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) (Apache 2.0):
  face blendshapes (smile, frown, brows) give the mood. The model is loaded from Google's storage, the WebAssembly
  runtime from [jsDelivr](https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/).
- The tree, leaves, blossoms and snow are drawn procedurally on a canvas. No pictures or sounds.

## How it was made

Built with Claude Code (agent) running Claude Opus 5.5 (model), from a short prompt, in one session. Tokens used:
not measured.

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build
```
