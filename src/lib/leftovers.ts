/**
 * Clears what removed features left on the device. Version 0.10.0 and older had "Haluskan",
 * whose model took up to 54 MB.
 */
export function removeLeftovers() {
  if ('caches' in window) void caches.delete('de-raff-smooth').catch(console.error)
  try {
    localStorage.removeItem('de-raff-smooth-ms')
  } catch {
    // Without storage there is nothing to clear.
  }
}
