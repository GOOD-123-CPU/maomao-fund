// ============================================================
// Catlas · 语音输入前端工具（浏览器侧录音 → 统一转码 16kHz 单声道 WAV）
// - MediaRecorder 采集（webm/opus 或 mp4/aac，随浏览器而定）
// - AudioContext 解码 → OfflineAudioContext 重采样/混单声道 → 16-bit PCM WAV → base64
//   （统一转 WAV：ASR 通道格式全兼容，规避 webm/m4a 浏览器差异）
// - 仅浏览器使用（依赖 MediaRecorder / AudioContext），不得 import 服务端模块
// ============================================================

/** 语音错误码（组件层据此映射 i18n 提示） */
export type VoiceErrorCode =
  | 'denied' // 麦克风权限被拒
  | 'not_found' // 无可用麦克风
  | 'unsupported' // 浏览器不支持
  | 'empty' // 无有效语音 / 转写结果为空
  | 'login' // 需要登录
  | 'failed' // 其他失败

export class VoiceError extends Error {
  constructor(
    public code: VoiceErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'VoiceError'
  }
}

/** 当前浏览器是否支持语音输入（SSR 安全） */
export function isVoiceInputSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  if (!navigator.mediaDevices?.getUserMedia) return false
  if (typeof window.MediaRecorder !== 'function') return false
  const w = window as unknown as {
    AudioContext?: unknown
    webkitAudioContext?: unknown
    OfflineAudioContext?: unknown
  }
  const hasAudioCtx = typeof w.AudioContext === 'function' || typeof w.webkitAudioContext === 'function'
  if (!hasAudioCtx || typeof w.OfflineAudioContext !== 'function') return false
  return true
}

/** 录音句柄：stop 正常结束并取回音频；abort 丢弃录音 */
export interface VoiceRecording {
  stop: () => Promise<Blob>
  abort: () => void
}

function pickMimeType(): string | undefined {
  try {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c)) return c
    }
  } catch {
    /* isTypeSupported 异常时交由浏览器默认编码 */
  }
  return undefined
}

/** 请求麦克风并开始录音（权限被拒/无设备抛 VoiceError） */
export async function startVoiceRecording(): Promise<VoiceRecording> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
  } catch (e) {
    const name = e instanceof DOMException ? e.name : ''
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      throw new VoiceError('denied')
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      throw new VoiceError('not_found')
    }
    throw new VoiceError('failed', name || undefined)
  }

  const chunks: Blob[] = []
  const recorder = new MediaRecorder(stream, { mimeType: pickMimeType() } as MediaRecorderOptions)
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data)
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })
  // 250ms 分片：停止时最后一片由 stop() 自动冲刷
  recorder.start(250)

  const release = () => {
    for (const track of stream.getTracks()) track.stop()
  }

  return {
    stop: async () => {
      if (recorder.state !== 'inactive') {
        recorder.stop()
        await stopped
      }
      release()
      return new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
    },
    abort: () => {
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } catch {
        /* abort 期异常忽略 */
      }
      release()
    },
  }
}

/** 目标采样率：ASR 推荐 16kHz */
const TARGET_RATE = 16_000
/** 无效音频的最短时长（秒）：轻点误触过滤 */
const MIN_DURATION_SEC = 0.3

/** 浏览器录音 blob → 16kHz 单声道 16-bit PCM WAV（Uint8Array） */
export async function recordingToWav(blob: Blob): Promise<Uint8Array> {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  const Ctor = w.AudioContext ?? w.webkitAudioContext
  if (!Ctor) throw new VoiceError('unsupported')
  const decodeCtx = new Ctor()
  let decoded: AudioBuffer
  try {
    decoded = await decodeCtx.decodeAudioData(await blob.arrayBuffer())
  } catch {
    throw new VoiceError('failed', 'DECODE_FAILED')
  } finally {
    void decodeCtx.close().catch(() => {})
  }
  if (decoded.length === 0 || decoded.duration < MIN_DURATION_SEC) throw new VoiceError('empty')

  // 离线重采样：混缩为单声道 16kHz
  const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE))
  const offline = new OfflineAudioContext(1, frames, TARGET_RATE)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  return encodeWavPcm16(rendered.getChannelData(0), TARGET_RATE)
}

function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)
  const writeTag = (offset: number, tag: string) => {
    for (let i = 0; i < tag.length; i += 1) view.setUint8(offset + i, tag.charCodeAt(i))
  }
  writeTag(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeTag(8, 'WAVE')
  writeTag(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // 单声道
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeTag(36, 'data')
  view.setUint32(40, dataBytes, true)
  let offset = 44
  for (let i = 0; i < samples.length; i += 1, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Uint8Array(buffer)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000 // 分片编码，避免 String.fromCharCode 参数超限
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary)
}

/** 录音转写主链路：WAV 转码 → POST /api/asr → 文本 */
export async function transcribeRecording(blob: Blob): Promise<string> {
  const wav = await recordingToWav(blob)
  if (wav.byteLength <= 44) throw new VoiceError('empty')
  let res: Response
  try {
    res = await fetch('/api/asr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: bytesToBase64(wav) }),
    })
  } catch {
    throw new VoiceError('failed', 'NETWORK')
  }
  if (res.status === 401) throw new VoiceError('login')
  const data = (await res.json().catch(() => null)) as { text?: string; error?: string } | null
  if (!res.ok || data === null) throw new VoiceError('failed', data?.error)
  return (data.text ?? '').trim()
}
