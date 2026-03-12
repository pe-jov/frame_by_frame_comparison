# Frame Buffer Optimization Ideas

## 1. ImageBitmap instead of OffscreenCanvas per frame (easy win)

Currently each frame gets a full `OffscreenCanvas` with its own 2D context — expensive (context creation + backing store per frame).
decord's equivalent: pre-allocated contiguous tensor batch.

```javascript
// Instead of:
const offscreenCanvas = new OffscreenCanvas(w, h);
const ctx = offscreenCanvas.getContext('2d');
ctx.drawImage(frame, 0, 0);

// Use:
const bitmap = await createImageBitmap(frame); // hardware-backed, lightweight
this.frameBuffer.push(bitmap);
frame.close();
```

`ImageBitmap` is GPU-resident, transferable, has no context overhead, and `ctx.drawImage(bitmap, 0, 0)` works the same.
Lower memory per frame.

---

## 2. Move decode to a Web Worker (biggest impact)

NVVL uses separate CPU threads for decode + a GPU upload thread. decord has a prefetch thread pool.
Current decoder runs on the main thread, blocking UI during buffering.

Move MP4Box + VideoDecoder into a `Worker`, transfer `ImageBitmap` frames back via `postMessage` (transferable = zero-copy):

```javascript
// worker.js
self.onmessage = async ({ data: { arrayBuffer } }) => {
    // MP4Box + VideoDecoder here
    // on frame decoded:
    const bitmap = await createImageBitmap(frame);
    frame.close();
    self.postMessage({ type: 'frame', bitmap }, [bitmap]); // transfer, zero-copy
};
```

Frees the main thread entirely during buffering — progress bar stays smooth, UI stays responsive.

---

## 3. Object pool for OffscreenCanvas (if keeping current approach)

Avoid per-frame allocation by pre-allocating a pool at init time:

```javascript
// At init time, allocate once:
this.canvasPool = Array.from({ length: this.bufferSize },
    () => new OffscreenCanvas(width, height));

// On frame decoded, reuse from pool:
const canvas = this.canvasPool[this.frameBuffer.length];
canvas.getContext('2d').drawImage(frame, 0, 0);
this.frameBuffer.push(canvas);
```

decord does this with its preallocated numpy array — one malloc, N frame slots.

---

## 4. Keyframe-indexed random access (decord's core trick)

> **NOTE:** This is more nuanced in the browser than it sounds — see caveats below.

decord's random seek: find nearest keyframe index → decode forward to target.
Builds a keyframe index at load time, then only decodes the needed GOP (Group of Pictures).

Browser reality with WebCodecs:
- `VideoDecoder` REQUIRES a keyframe (IDR frame) after `configure()` or `flush()`
- To seek to frame N: find nearest preceding keyframe → flush decoder → feed keyframe + deltas up to N
- MP4Box `mp4boxfile.seek(time, true)` seeks to nearest RAP (Random Access Point)
- The `<video>` element's `currentTime` already does exactly this internally — that's why it's imprecise but non-zero latency

This approach trades instant-everywhere access for bounded memory.
Right tradeoff for long videos, but complex to implement correctly in WebCodecs.

---

## 5. Direction-aware prefetch (sliding window)

Track which direction the user is stepping and prefetch ahead:

```javascript
nextFrame() {
    this.lastDirection = 1;
    this.prefetchAhead(); // decode N more frames forward
}
previousFrame() {
    this.lastDirection = -1;
    // prefetch backward
}
```

Combined with #4, gives decord's "sequential read is fast, random is slower" behavior.
Fine for frame-stepping use case.

---

## Priority order

| Trick                          | Effort | Impact                             |
|-------------------------------|--------|------------------------------------|
| ImageBitmap over OffscreenCanvas | Low  | Medium (memory, GPU efficiency)    |
| Web Worker for decode          | Medium | High (UI responsiveness)           |
| Canvas object pool             | Low    | Low-Medium (GC pressure)           |
| Keyframe index + on-demand decode | High | High (enables long videos)      |
| Direction prefetch             | Medium | Medium (for large buffers)         |

---

## WebCodecs Seek — Key Caveats

- WebCodecs has NO built-in seek API. The decoder is a pure push pipeline.
- After `flush()`, the next chunk MUST be a keyframe or decode throws.
- Single-stepping with flush+seek per frame = decoding up to a full GOP per step = slow.
- The current approach (bulk upfront decode → OffscreenCanvas array) sidesteps ALL of this entirely. That's the main reason it works well for frame stepping.
- The `<video>` currentTime seek does keyframe-finding internally, but it's imprecise and slow because it must also handle audio sync, buffering, and display pipeline.

Sources:
- https://github.com/w3c/webcodecs/issues/87
- https://github.com/w3c/webcodecs/issues/396
- https://github.com/w3c/webcodecs/issues/867
