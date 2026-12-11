// Background blur for our camera. A person segmentation model (MediaPipe's selfie segmenter, run
// locally in WebAssembly) finds us in every camera frame, and the frame goes out with everything
// else blurred. Frames flow through MediaStreamTrackProcessor/Generator, which keep going while the
// window is hidden, unlike requestAnimationFrame.

import { ImageSegmenter } from '@mediapipe/tasks-vision'
import wasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import modelUrl from '../assets/selfie_segmenter_landscape.tflite?url'

// Chromium's insertable streams for raw video frames, not in TypeScript's DOM types yet
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack; maxBufferSize?: number })
  readonly readable: ReadableStream<VideoFrame>
}
declare class MediaStreamTrackGenerator extends MediaStreamTrack {
  constructor(init: { kind: 'video' })
  readonly writable: WritableStream<VideoFrame>
}

/** How far the background is scaled down before blurring: cheaper, and blurrier when scaled back up */
const BACKGROUND_SCALE = 4
const BACKGROUND_BLUR = 6
/** Share of the previous mask kept in the new one, against flicker at the edges */
const MASK_SMOOTHING = 0.35

/** Frames in a row the model may fail on before it's loaded again */
const FAILURES_TO_RELOAD = 10

let segmenter: Promise<ImageSegmenter> | null = null
/** After the graphics process failed (a lost WebGL context), the model runs on the processor */
let onProcessor = false

async function createSegmenter(delegate: 'GPU' | 'CPU'): Promise<ImageSegmenter> {
  return ImageSegmenter.createFromOptions(
    { wasmLoaderPath: wasmLoaderUrl, wasmBinaryPath: wasmBinaryUrl },
    {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true
    }
  )
}

/** One segmenter for the app's lifetime: loading it takes a moment, running it doesn't. */
function loadSegmenter(): Promise<ImageSegmenter> {
  segmenter ??= (
    onProcessor ? createSegmenter('CPU') : createSegmenter('GPU').catch(() => createSegmenter('CPU'))
  ).catch((err) => {
    segmenter = null
    throw err
  })
  return segmenter
}

/**
 * Drops a model that stopped working (the graphics process restarted under it, taking its WebGL
 * context along), so the next one is loaded anew, on the processor
 */
function dropSegmenter(model: ImageSegmenter): void {
  onProcessor = true
  // Every blur shares the one model, so it's gone for all of them
  segmenter = null
  try {
    model.close()
  } catch {
    // Already unusable
  }
}

/** Whether a canvas lost what it draws on (the graphics process restarted): it then draws black */
const lost = (ctx: OffscreenCanvasRenderingContext2D): boolean =>
  !!(ctx as { isContextLost?: () => boolean }).isContextLost?.()

export function blurSupported(): boolean {
  return 'MediaStreamTrackProcessor' in window && 'MediaStreamTrackGenerator' in window
}

let lastTimestamp = 0

export class BackgroundBlur {
  /** The blurred camera, to send and to show as our own video */
  readonly track: MediaStreamTrack
  private readonly abort = new AbortController()
  private mask: OffscreenCanvas | null = null
  private alpha: Uint8ClampedArray | null = null
  private background = new OffscreenCanvas(1, 1)
  private person = new OffscreenCanvas(1, 1)
  private output = new OffscreenCanvas(1, 1)
  /** The model, or null while another is loaded */
  private model: ImageSegmenter | null
  private failures = 0

  private constructor(camera: MediaStreamTrack, model: ImageSegmenter) {
    this.model = model
    const processor = new MediaStreamTrackProcessor({ track: camera, maxBufferSize: 1 })
    const generator = new MediaStreamTrackGenerator({ kind: 'video' })
    this.track = generator
    const transform = new TransformStream<VideoFrame, VideoFrame>({
      transform: (frame, controller) => {
        try {
          controller.enqueue(this.process(frame))
          this.failures = 0
        } catch {
          this.failed()
          // All of it blurred rather than freezing the video, or showing the background
          controller.enqueue(this.blurredWhole(frame))
        } finally {
          frame.close()
        }
      }
    })
    void processor.readable
      .pipeThrough(transform, { signal: this.abort.signal })
      .pipeTo(generator.writable, { signal: this.abort.signal })
      .catch(() => undefined)
  }

  /** Blurs the background of a camera track, once the model has loaded. */
  static async create(camera: MediaStreamTrack): Promise<BackgroundBlur> {
    if (!blurSupported()) throw new Error('Background blur is not supported here')
    return new BackgroundBlur(camera, await loadSegmenter())
  }

  stop(): void {
    this.abort.abort()
    this.track.stop()
  }

  /**
   * A frame couldn't be blurred. Canvases that lost their drawing (the graphics process restarted)
   * are made anew; a model that keeps failing is loaded again.
   */
  private failed(): void {
    for (const name of ['background', 'person', 'output'] as const) {
      if (lost(this[name].getContext('2d')!)) this[name] = new OffscreenCanvas(1, 1)
    }
    if (this.mask && lost(this.mask.getContext('2d')!)) this.mask = null
    const model = this.model
    if (!model || ++this.failures < FAILURES_TO_RELOAD) return
    this.model = null
    this.failures = 0
    dropSegmenter(model)
    loadSegmenter().then(
      (next) => {
        if (!this.abort.signal.aborted) this.model = next
      },
      () => undefined
    )
  }

  /** The whole frame blurred: while there's no model to find the person with */
  private blurredWhole(frame: VideoFrame): VideoFrame {
    const width = frame.displayWidth
    const height = frame.displayHeight
    if (this.output.width !== width || this.output.height !== height)
      Object.assign(this.output, { width, height })
    let out = this.output.getContext('2d')!
    if (lost(out)) {
      this.output = new OffscreenCanvas(width, height)
      out = this.output.getContext('2d')!
    }
    out.filter = `blur(${BACKGROUND_BLUR * 2}px)`
    out.drawImage(frame, 0, 0, width, height)
    out.filter = 'none'
    return new VideoFrame(this.output, { timestamp: frame.timestamp })
  }

  private process(frame: VideoFrame): VideoFrame {
    if (!this.model) throw new Error('The model is being loaded again')
    const width = frame.displayWidth
    const height = frame.displayHeight
    // Strictly increasing, also across blurs sharing the segmenter
    const timestamp = (lastTimestamp = Math.max(performance.now(), lastTimestamp + 1))
    const result = this.model.segmentForVideo(frame, timestamp)
    const confidence = result.confidenceMasks?.[0]
    if (!confidence) {
      result.close()
      return this.blurredWhole(frame)
    }
    const mask = this.updateMask(confidence.getAsFloat32Array(), confidence.width, confidence.height)
    result.close()

    for (const c of [this.person, this.output]) {
      if (c.width !== width || c.height !== height) Object.assign(c, { width, height })
    }
    const bw = Math.max(1, Math.round(width / BACKGROUND_SCALE))
    const bh = Math.max(1, Math.round(height / BACKGROUND_SCALE))
    if (this.background.width !== bw || this.background.height !== bh) {
      Object.assign(this.background, { width: bw, height: bh })
    }

    // The background: small, blurred, and scaled back up
    const bg = this.background.getContext('2d')!
    bg.filter = `blur(${BACKGROUND_BLUR}px)`
    bg.drawImage(frame, 0, 0, bw, bh)
    // The person: the mask scaled up (which softens its edges), filled with the frame
    const person = this.person.getContext('2d')!
    person.globalCompositeOperation = 'copy'
    person.filter = 'blur(2px)'
    person.drawImage(mask, 0, 0, width, height)
    person.filter = 'none'
    person.globalCompositeOperation = 'source-in'
    person.drawImage(frame, 0, 0, width, height)

    const out = this.output.getContext('2d')!
    // A canvas that lost its drawing gives black frames without failing
    if (lost(bg) || lost(person) || lost(out)) throw new Error('A canvas lost its drawing')
    out.imageSmoothingQuality = 'high'
    out.drawImage(this.background, 0, 0, width, height)
    out.drawImage(this.person, 0, 0)
    return new VideoFrame(this.output, { timestamp: frame.timestamp })
  }

  /** The person's confidence as the alpha of a small canvas, smoothed over time. */
  private updateMask(confidence: Float32Array, width: number, height: number): OffscreenCanvas {
    if (!this.mask || this.mask.width !== width || this.mask.height !== height) {
      this.mask = new OffscreenCanvas(width, height)
      this.alpha = null
    }
    const pixels = width * height
    const previous = this.alpha
    const alpha = new Uint8ClampedArray(pixels * 4)
    for (let i = 0; i < pixels; i++) {
      const now = confidence[i] * 255
      alpha[i * 4 + 3] = previous ? previous[i * 4 + 3] * MASK_SMOOTHING + now * (1 - MASK_SMOOTHING) : now
    }
    this.alpha = alpha
    this.mask.getContext('2d')!.putImageData(new ImageData(alpha, width, height), 0, 0)
    return this.mask
  }
}
