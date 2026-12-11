import { setApp, useApp } from '@renderer/store/app'

// The short message at the bottom ("Link copied"), in the main window and in a call's own window

export function Toast() {
  const toast = useApp((s) => s.toast)
  if (!toast) return null
  return (
    <div className={`toast ${toast.kind}`}>
      {toast.text}
      {toast.action && (
        <button
          className="toast-action"
          onClick={() => {
            toast.action!.run()
            setApp({ toast: null })
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  )
}
