/** Exact birth is opaque and is never compared across formats or environments. */
export interface ProcessObservation {
  state: 'alive' | 'dead' | 'unknown' | 'closed';
  birth: string | null;
}
export interface ProcessWitness {
  snapshot(): ProcessObservation;
  close(): void;
}
export interface LifetimeLease {
  /** Volume/file identity is diagnostic; possession of this string grants no authority. */
  readonly identity: string;
  close(): void;
}
/** Failed access is unknown. The witness never adopts a later process reusing the PID. */
export function openProcess(pid: number): ProcessWitness;
/** Nonblocking, fixed daemon.lock filename inside an existing private directory. */
export function acquireLease(directory: string): LifetimeLease;
