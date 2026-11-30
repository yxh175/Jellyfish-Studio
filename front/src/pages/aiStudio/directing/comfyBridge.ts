// Jellyfish-Studio: authenticated-by-origin, per-iframe RPC with bounded requests.
export const comfyProtocol = 'jellyfish-comfy-v1'
export type NativeSnapshot = { workflow: Record<string, unknown>; prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }>; fingerprint?: string }

export function nativeBridge(frame: HTMLIFrameElement, origin: string, session: string, onEvent: (type: string, payload: Record<string, unknown>) => void) {
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (reason: Error) => void; timer: number }>()
  const listener = (event: MessageEvent) => {
    const message = event.data
    if (event.origin !== origin || event.source !== frame.contentWindow || message?.protocol !== comfyProtocol || message.session !== session) return
    if (message.type === 'response') {
      const entry = pending.get(message.requestId)
      if (!entry) return
      clearTimeout(entry.timer); pending.delete(message.requestId)
      if (message.payload?.error) entry.reject(new Error(String(message.payload.error)))
      else entry.resolve(message.payload?.result ?? {})
    } else onEvent(String(message.type), message.payload ?? {})
  }
  window.addEventListener('message', listener)
  const notify = (type: string) => frame.contentWindow?.postMessage({ protocol: comfyProtocol, session, type }, origin)
  return {
    notify,
    request<T>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
      return new Promise((resolve, reject) => {
        const requestId = crypto.randomUUID()
        const timer = window.setTimeout(() => { pending.delete(requestId); reject(new Error('原生编辑器响应超时，请检查 ComfyUI 与桥接扩展')) }, 20000)
        pending.set(requestId, { resolve: value => resolve(value as T), reject, timer })
        frame.contentWindow?.postMessage({ protocol: comfyProtocol, session, type, requestId, payload }, origin)
      })
    },
    close() {
      window.removeEventListener('message', listener)
      for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new Error('编辑会话已切换')) }
      pending.clear()
    },
  }
}

export function editorAddress(value: string, session: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请输入有效的 ComfyUI 地址')
  url.searchParams.set('jellyfish_origin', location.origin)
  url.searchParams.set('jellyfish_session', session)
  return { url: url.toString(), origin: url.origin }
}
