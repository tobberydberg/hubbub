// A folder as Hubbub draws one wherever folders are listed (Files, the file pickers, attachments,
// search): Finder's light blue folder with its darker back tab, and a small white badge on a folder you
// share with people (or that's shared with you) or that has a public link.

export function FolderIcon({
  size = 20,
  badge,
  className
}: {
  size?: number
  badge?: 'link' | 'shared'
  className?: string
}) {
  return (
    <svg
      className={`folder-icon${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <path className="folder-icon-back" d="M6 14a4 4 0 0 1 4-4h14l5 5h25a4 4 0 0 1 4 4v4H6z" />
      <path
        className="folder-icon-body"
        d="M6 21a3 3 0 0 1 3-3h46a3 3 0 0 1 3 3v29a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z"
      />
      <path className="folder-icon-line" d="M6 24h52" />
      {badge && <circle className="folder-icon-badge" cx="48" cy="44" r="11" />}
      {badge === 'shared' && (
        <>
          <circle className="folder-icon-glyph" cx="48" cy="41" r="3.2" />
          <path className="folder-icon-glyph" d="M42 50a6 6 0 0 1 12 0z" />
        </>
      )}
      {badge === 'link' && (
        <path
          className="folder-icon-link"
          d="M45 47l6-6M44 44l-1.5 1.5a2.5 2.5 0 0 0 3.5 3.5L47.5 47.5M52 44l1.5-1.5a2.5 2.5 0 0 0-3.5-3.5L48.5 40.5"
        />
      )}
    </svg>
  )
}
