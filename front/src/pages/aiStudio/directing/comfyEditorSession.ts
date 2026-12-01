import { editorAddress, nativeBridge } from './comfyBridge'
import { createImageDropZone, type ImageDrag, type ImageDropTarget } from './comfyImageDrag'

type EventHandler = (type: string, payload: Record<string, unknown>) => void
type Owner = { id: string; anchor: HTMLElement; event: EventHandler; disabled: boolean }
type Session = { frame: HTMLIFrameElement; bridge: ReturnType<typeof nativeBridge>; endpoint: string; restart: string; owner?: Owner; ready: boolean }
let session: Session | undefined
if (import.meta.hot) import.meta.hot.dispose(() => { session?.bridge.close(); session?.frame.remove(); session = undefined })

// The iframe stays in the document across route changes. Moving it between React
// roots would destroy its browsing context and reload every ComfyUI extension.
export function acquireComfyEditor(anchor: HTMLElement, endpoint: string, restart: string, event: EventHandler) {
  const normalized = new URL(endpoint).toString()
  if (!session || session.endpoint !== normalized || !!restart && session.restart !== restart) {
    session?.bridge.close(); session?.frame.remove()
    const id = crypto.randomUUID(), address = editorAddress(endpoint, id)
    const frame = document.createElement('iframe')
    frame.title = 'ComfyUI 镜头工作流'; frame.className = 'comfy-persistent-frame'
    frame.style.visibility = 'hidden'; frame.src = address.url
    const value: Session = { frame, endpoint: normalized, restart, ready: false, bridge: undefined! }
    value.bridge = nativeBridge(frame, address.origin, id, (type, payload) => {
      if (type === 'ready') {
        if (payload.version !== 3) { value.owner?.event('bridge-error', { error: '请更新 Jellyfish 桥接扩展后重新连接' }); return }
        value.ready = true; value.owner?.event(type, payload)
      } else if (payload.leaseId === value.owner?.id) value.owner?.event(type, payload)
    })
    session = value; document.body.append(frame)
  }
  const current = session
  const owner: Owner = { id: crypto.randomUUID(), anchor, event, disabled: false }
  current.owner = owner
  const active = () => session === current && current.owner === owner
  const place = () => {
    if (!active()) return
    const rect = anchor.getBoundingClientRect()
    let left = Math.max(0, rect.left), top = Math.max(0, rect.top)
    let right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom)
    for (let parent = anchor.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent), bounds = parent.getBoundingClientRect()
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { left = Math.max(left, bounds.left); right = Math.min(right, bounds.right) }
      if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom) }
    }
    Object.assign(current.frame.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      visibility: right > left && bottom > top ? 'visible' : 'hidden',
      clipPath: `inset(${Math.max(0, top - rect.top)}px ${Math.max(0, rect.right - right)}px ${Math.max(0, rect.bottom - bottom)}px ${Math.max(0, left - rect.left)}px)`,
      pointerEvents: owner.disabled ? 'none' : 'auto',
    })
    current.frame.tabIndex = owner.disabled ? -1 : 0
    dropZone?.align()
  }
  const observer = new ResizeObserver(place)
  for (let element: HTMLElement | null = anchor; element; element = element.parentElement) observer.observe(element)
  window.addEventListener('scroll', place, true); window.addEventListener('resize', place)
  const hello = window.setInterval(() => { if (active() && !current.ready) current.bridge.notify('hello') }, 2000)
  if (current.ready) queueMicrotask(() => { if (active()) event('ready', { version: 3 }) })
  else current.bridge.notify('hello')
  const client = {
    notify: current.bridge.notify,
    request<T>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
      if (!active()) return Promise.reject(new Error('镜头编辑会话已切换'))
      return current.bridge.request<T>(type, { ...payload, leaseId: owner.id }).then(result => {
        if (!active()) throw new Error('镜头编辑会话已切换')
        return result
      })
    },
    beginImagePointerDrag(event: PointerEvent, element: HTMLElement, value: ImageDrag, apply: (target: ImageDropTarget) => void) { dropZone.beginPointer(event, element, value, apply) },
    setDisabled(value: boolean) { owner.disabled = value; if (value) dropZone?.cancel(); place() },
    close() {
      dropZone?.close()
      clearInterval(hello); observer.disconnect()
      window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place)
      if (!active()) return
      current.owner = undefined; current.frame.style.visibility = 'hidden'; current.frame.tabIndex = -1
      void current.bridge.request('detach', { leaseId: owner.id }).catch(() => undefined)
    },
  }
  const dropZone: ReturnType<typeof createImageDropZone> = createImageDropZone(current.frame, () => active() && !owner.disabled,
    point => client.request<ImageDropTarget>('image-drop-target', point), cause => owner.event('bridge-error', { error: cause instanceof Error ? cause.message : String(cause) }))
  place()
  return client
}
