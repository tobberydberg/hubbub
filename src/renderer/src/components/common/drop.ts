import { useEffect, useRef, useState, type DragEvent } from 'react'
import { draggedKinds, droppedItem, type DragItem, type DragKind } from '@renderer/lib/drag'

// Drop targets for things dragged between Hubbub's parts, highlighted while something they take is over
// them, and buttons that open their part when something is held over them (spring-loaded).

export function useDropTarget(
  kinds: readonly DragKind[],
  onDrop: (item: DragItem, e: DragEvent) => void,
  enabled = true
): {
  over: boolean
  props: {
    onDragEnter: (e: DragEvent) => void
    onDragOver: (e: DragEvent) => void
    onDragLeave: (e: DragEvent) => void
    onDrop: (e: DragEvent) => void
  }
} {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const takes = (e: DragEvent): boolean =>
    enabled && draggedKinds(e.dataTransfer.types).some((k) => kinds.includes(k))
  return {
    over,
    props: {
      onDragEnter: (e) => {
        if (!takes(e)) return
        depth.current++
        setOver(true)
      },
      onDragOver: (e) => {
        if (!takes(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      },
      onDragLeave: (e) => {
        if (!takes(e)) return
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setOver(false)
      },
      onDrop: (e) => {
        const item = takes(e) ? droppedItem(e, kinds) : null
        depth.current = 0
        setOver(false)
        if (!item) return
        e.preventDefault()
        e.stopPropagation()
        onDrop(item, e)
      }
    }
  }
}

/** Opens a part when something of Hubbub's is held over its button for a moment */
export function useSpringLoad(open: () => void, delay = 650) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [armed, setArmed] = useState(false)
  const stop = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setArmed(false)
  }
  useEffect(() => stop, [])
  return {
    armed,
    props: {
      onDragEnter: (e: DragEvent) => {
        if (!draggedKinds(e.dataTransfer.types).length || timer.current) return
        setArmed(true)
        timer.current = setTimeout(() => {
          timer.current = null
          setArmed(false)
          open()
        }, delay)
      },
      onDragLeave: () => stop(),
      onDrop: () => stop()
    }
  }
}
