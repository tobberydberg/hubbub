import { beforeEach, describe, expect, it, vi } from 'vitest'

// Background blur after the graphics process restarted under it: the model and the canvases stop
// working; the frames go out wholly blurred meanwhile (never as they are), and the model is loaded again.

const h = vi.hoisted(() => ({
  delegates: [] as string[],
  broken: true,
  lostCanvas: false,
  drawn: [] as string[]
}))

vi.mock('@mediapipe/tasks-vision', () => ({
  ImageSegmenter: {
    createFromOptions: async (_files: unknown, options: { baseOptions: { delegate: string } }) => {
      h.delegates.push(options.baseOptions.delegate)
      return {
        close: () => undefined,
        segmentForVideo: () => {
          if (h.broken) throw new Error('WebGL context lost')
          return {
            confidenceMasks: [{ width: 2, height: 2, getAsFloat32Array: () => new Float32Array(4).fill(1) }],
            close: () => undefined
          }
        }
      }
    }
  }
}))
vi.mock('@mediapipe/tasks-vision/vision_wasm_internal.js?url', () => ({ default: 'loader.js' }))
vi.mock('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url', () => ({ default: 'vision.wasm' }))
vi.mock('../assets/selfie_segmenter_landscape.tflite?url', () => ({ default: 'model.tflite' }))

class FakeContext {
  filter = 'none'
  globalCompositeOperation = ''
  imageSmoothingQuality = ''
  isContextLost = (): boolean => h.lostCanvas
  drawImage(): void {
    h.drawn.push(this.filter)
  }
  putImageData(): void {}
}
class FakeCanvas {
  private ctx = new FakeContext()
  constructor(
    public width: number,
    public height: number
  ) {}
  getContext(): FakeContext {
    return this.ctx
  }
}
class FakeFrame {
  displayWidth = 4
  displayHeight = 4
  constructor(
    readonly source: unknown,
    readonly init: { timestamp: number } = { timestamp: 0 }
  ) {}
  get timestamp(): number {
    return this.init.timestamp
  }
  clone(): FakeFrame {
    return new FakeFrame('clone', this.init)
  }
  close(): void {}
}
let push: (frame: FakeFrame) => void = () => undefined
const sent: FakeFrame[] = []
class FakeProcessor {
  readable = new ReadableStream<FakeFrame>({ start: (c) => void (push = (f) => c.enqueue(f)) })
}
class FakeGenerator {
  writable = new WritableStream<FakeFrame>({ write: (f) => void sent.push(f) })
  stop(): void {}
}
vi.stubGlobal('MediaStreamTrackProcessor', FakeProcessor)
vi.stubGlobal('MediaStreamTrackGenerator', FakeGenerator)
vi.stubGlobal('OffscreenCanvas', FakeCanvas)
vi.stubGlobal('VideoFrame', FakeFrame)
vi.stubGlobal('ImageData', class {})
vi.stubGlobal('window', {
  MediaStreamTrackProcessor: FakeProcessor,
  MediaStreamTrackGenerator: FakeGenerator
})

const { BackgroundBlur } = await import('./blur')

const frames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) push(new FakeFrame('camera', { timestamp: i }))
  await vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(n))
}

beforeEach(() => {
  sent.length = 0
  h.drawn.length = 0
})

describe('background blur when the graphics process restarted', () => {
  it('blurs whole frames while the model fails, then loads it again on the processor', async () => {
    const blur = await BackgroundBlur.create({} as MediaStreamTrack)
    await frames(10)
    expect(sent.every((f) => f.source !== 'clone' && f.source !== 'camera')).toBe(true)
    expect(h.drawn.every((f) => f.startsWith('blur('))).toBe(true)
    h.broken = false
    await vi.waitFor(() => expect(h.delegates).toEqual(['GPU', 'CPU']))
    sent.length = 0
    h.drawn.length = 0
    await frames(2)
    // The person drawn sharp again over the blurred background
    expect(h.drawn).toContain('none')
    blur.stop()
  })

  it('never sends a frame from a canvas that lost its drawing as it is', async () => {
    const blur = await BackgroundBlur.create({} as MediaStreamTrack)
    h.lostCanvas = true
    await frames(3)
    expect(sent.every((f) => f.source instanceof FakeCanvas)).toBe(true)
    h.lostCanvas = false
    blur.stop()
  })
})
