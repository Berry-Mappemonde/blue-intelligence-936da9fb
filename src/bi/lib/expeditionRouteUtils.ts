/**
 * Pure utility functions for expedition route - no React or I/O dependencies.
 */

/** Generate a stable stop ID from a stop name. */
export function expeditionStopId(name: string): string {
  return String(name)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
}