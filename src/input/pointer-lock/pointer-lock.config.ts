// Where the macOS pointer-lock helper is built and how its output is read.

export const POINTER_LOCK = {
  /** Only macOS has the helper; elsewhere mouse look falls back to pointer cells. */
  platform: 'darwin',
  source: 'pointer-lock.swift',
  compiler: 'swiftc',
  compilerArgs: ['-O'],
  /** Built once per source version, named by a hash of the source. */
  cacheDir: ['.cache', 'cs-movement-tui'],
  binaryPrefix: 'pointer-lock-',
  hashLength: 12,
  commands: { lock: 'lock\n', unlock: 'unlock\n' },
} as const;
