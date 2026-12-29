const paths = {
  resume: 'M4 10a8 8 0 1 1 1.5 7M4 4v6h6',
  compare: 'M15 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M22 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0',
  expand: 'M6 15l6-6 6 6',
  camera: 'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  log: 'M3 4v6h6 M3 10a9 9 0 1 1 1 7 M12 7v5l3 2',
  settings: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  timer: 'M10 2h4 M12 2v3 M18 7l2-2 M12 9v5l3 2 M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M9 15h6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
}

export function ControlIcon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" stroke="currentColor"
      fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}
