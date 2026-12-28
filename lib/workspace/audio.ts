/**
 * Tiny Web Audio synth for focus mode: a soft tactile click for transport
 * presses and a clean two-note chime at the end of an interval. Everything is
 * generated on the fly — no assets, no network. Muted by default: callers only
 * invoke these after the member turns audio on.
 */

let context: AudioContext | null = null

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    try {
      context = new Ctor()
    } catch {
      return null
    }
  }
  if (context.state === 'suspended') void context.resume().catch(() => undefined)
  return context
}

export function playTactileClick(): void {
  const ctx = getContext()
  if (!ctx) return
  const start = ctx.currentTime
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = 'triangle'
  oscillator.frequency.setValueAtTime(1650, start)
  oscillator.frequency.exponentialRampToValueAtTime(880, start + 0.03)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.035, start + 0.004)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.045)
  oscillator.connect(gain)
  gain.connect(ctx.destination)
  oscillator.start(start)
  oscillator.stop(start + 0.06)
}

export function playIntervalChime(): void {
  const ctx = getContext()
  if (!ctx) return
  const start = ctx.currentTime
  const notes = [
    { frequency: 659.25, offset: 0, duration: 0.5, peak: 0.06 },
    { frequency: 880, offset: 0.16, duration: 0.7, peak: 0.055 },
  ]
  for (const note of notes) {
    const at = start + note.offset
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(note.frequency, at)
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(note.peak, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + note.duration)
    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.start(at)
    oscillator.stop(at + note.duration + 0.05)
  }
}
