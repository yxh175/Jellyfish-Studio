export type ImageDrag = { expires: number }
export type ImageDropTarget = { nodeId?: string; position: number[] }

/** Keep the browser drag in the parent document; the iframe only resolves a
 * viewport coordinate. No cross-origin DataTransfer or native drop plugin is needed. */
export function createImageDropZone(frame: HTMLIFrameElement, active: () => boolean,
  resolve: (point: { x: number; y: number }) => Promise<ImageDropTarget>, error: (cause: unknown) => void) {
  const zone = document.createElement('div'), hint = document.createElement('span')
  zone.className = 'comfy-image-drop-zone'; zone.setAttribute('aria-label', '工作流图片拖放区域')
  hint.textContent = '松开图片：空白处新增，LoadImage 上替换'
  zone.append(hint); document.body.append(zone)
  let dragging = false, timer: number | undefined
  let releasePointer: (() => void) | undefined
  const align = () => {
    for (const property of ['left', 'top', 'width', 'height', 'clipPath'] as const) zone.style[property] = frame.style[property]
    zone.style.visibility = dragging && active() ? frame.style.visibility : 'hidden'
  }
  const cancel = () => { releasePointer?.(); releasePointer = undefined; dragging = false; clearTimeout(timer); align() }
  const applyAt = (x: number, y: number, apply: (target: ImageDropTarget) => void) => {
    const bounds = frame.getBoundingClientRect()
    void resolve({ x: x - bounds.left, y: y - bounds.top }).then(target => {
      if (active()) apply(target)
    }).catch(cause => { if (active()) error(cause) })
  }
  const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel() }
  window.addEventListener('keydown', escape, true); window.addEventListener('blur', cancel)
  align()
  return {
    align, cancel,
    // Pointer capture also works in desktop webviews that intercept HTML5 drags.
    // A short click retains the button's normal image-selection behavior.
    beginPointer(event: PointerEvent, element: HTMLElement, value: ImageDrag, apply: (target: ImageDropTarget) => void) {
      if (!active() || event.button !== 0 || event.pointerType === 'touch') return
      cancel()
      const { clientX, clientY, pointerId } = event
      let moved = false
      element.setPointerCapture(pointerId)
      const move = (next: PointerEvent) => {
        if (next.pointerId !== pointerId) return
        if (!active() || Date.now() >= value.expires) { cancel(); return }
        if (!moved && Math.hypot(next.clientX - clientX, next.clientY - clientY) < 6) return
        moved = true; dragging = true; element.setAttribute('data-image-dragging', 'true'); align()
        next.preventDefault()
      }
      const finish = (next: PointerEvent) => {
        if (next.pointerId !== pointerId) return
        const accepted = moved && active() && Date.now() < value.expires && zone.contains(document.elementFromPoint(next.clientX, next.clientY))
        if (moved) {
          const suppressClick = (click: Event) => { click.preventDefault(); click.stopImmediatePropagation() }
          element.addEventListener('click', suppressClick, { capture: true, once: true })
          window.setTimeout(() => element.removeEventListener('click', suppressClick, true), 0)
          next.preventDefault()
        }
        cancel()
        if (accepted) applyAt(next.clientX, next.clientY, apply)
      }
      const abort = (next: PointerEvent) => { if (next.pointerId === pointerId) cancel() }
      window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', finish, true); window.addEventListener('pointercancel', abort, true)
      releasePointer = () => {
        window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', finish, true); window.removeEventListener('pointercancel', abort, true)
        if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId)
        element.removeAttribute('data-image-dragging')
      }
      timer = window.setTimeout(cancel, Math.max(0, value.expires - Date.now()))
    },
    close() {
      cancel(); zone.remove()
      window.removeEventListener('keydown', escape, true); window.removeEventListener('blur', cancel)
    },
  }
}
