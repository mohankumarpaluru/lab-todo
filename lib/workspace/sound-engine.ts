'use client'

/**
 * Pure Web Audio API tactile cue + 3-channel Focus Synthesizer.
 * Zero external audio files, lazy AudioContext creation, muted by default.
 */

export interface SoundMixerState {
  brownNoise: number // 0..1
  softRain: number // 0..1
  deepHum: number // 0..1
}

export const ZERO_SOUND_MIXER: SoundMixerState = {
  brownNoise: 0,
  softRain: 0,
  deepHum: 0,
}

class SoundEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private brownGain: GainNode | null = null
  private rainGain: GainNode | null = null
  private humGain: GainNode | null = null
  private mixerStarted = false
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined)
      }
      return this.ctx
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    try {
      this.ctx = new AudioCtx()
      return this.ctx
    } catch {
      return null
    }
  }

  private ensureMixerGraph(): AudioContext | null {
    const ctx = this.getContext()
    if (!ctx) return null
    if (this.mixerStarted && this.masterGain && this.analyser) return ctx

    const masterGain = ctx.createGain()
    masterGain.gain.value = 0.85

    const analyser = ctx.createAnalyser()
    analyser.fftSize = 64
    analyser.smoothingTimeConstant = 0.78
    this.freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))

    masterGain.connect(analyser)
    analyser.connect(ctx.destination)

    // 1. Brown Noise (deep warm waterfall rumble via integrated random walk buffer)
    const bufferSize = ctx.sampleRate * 3
    const brownBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const brownData = brownBuffer.getChannelData(0)
    let lastOut = 0
    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1
      lastOut = (lastOut + 0.02 * white) / 1.02
      brownData[i] = lastOut * 2.8
    }
    const brownSrc = ctx.createBufferSource()
    brownSrc.buffer = brownBuffer
    brownSrc.loop = true

    const brownFilter = ctx.createBiquadFilter()
    brownFilter.type = 'lowpass'
    brownFilter.frequency.value = 320
    brownFilter.Q.value = 0.6

    const brownGain = ctx.createGain()
    brownGain.gain.value = 0
    brownSrc.connect(brownFilter)
    brownFilter.connect(brownGain)
    brownGain.connect(masterGain)
    brownSrc.start()

    // 2. Soft Rain (filtered pink-ish noise + gentle bandpass hiss modulated by slow LFO)
    const rainBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const rainData = rainBuffer.getChannelData(0)
    let b0 = 0
    let b1 = 0
    let b2 = 0
    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1
      b0 = 0.997 * b0 + white * 0.029
      b1 = 0.985 * b1 + white * 0.032
      b2 = 0.95 * b2 + white * 0.048
      rainData[i] = (b0 + b1 + b2 + white * 0.14) * 1.4
    }
    const rainSrc = ctx.createBufferSource()
    rainSrc.buffer = rainBuffer
    rainSrc.loop = true

    const rainBand = ctx.createBiquadFilter()
    rainBand.type = 'bandpass'
    rainBand.frequency.value = 1450
    rainBand.Q.value = 0.45

    const rainLfo = ctx.createOscillator()
    rainLfo.type = 'sine'
    rainLfo.frequency.value = 0.13
    const rainLfoGain = ctx.createGain()
    rainLfoGain.gain.value = 320
    rainLfo.connect(rainLfoGain)
    rainLfoGain.connect(rainBand.frequency)
    rainLfo.start()

    const rainGain = ctx.createGain()
    rainGain.gain.value = 0
    rainSrc.connect(rainBand)
    rainBand.connect(rainGain)
    rainGain.connect(masterGain)
    rainSrc.start()

    // 3. Deep Focus Hum (warm detuned low fifth drone through resonant lowpass)
    const humOsc1 = ctx.createOscillator()
    humOsc1.type = 'sine'
    humOsc1.frequency.value = 108

    const humOsc2 = ctx.createOscillator()
    humOsc2.type = 'triangle'
    humOsc2.frequency.value = 162

    const humSub = ctx.createOscillator()
    humSub.type = 'sine'
    humSub.frequency.value = 54

    const humFilter = ctx.createBiquadFilter()
    humFilter.type = 'lowpass'
    humFilter.frequency.value = 240

    const humOscGain2 = ctx.createGain()
    humOscGain2.gain.value = 0.22
    const humSubGain = ctx.createGain()
    humSubGain.gain.value = 0.45

    const humGain = ctx.createGain()
    humGain.gain.value = 0

    humOsc1.connect(humFilter)
    humOsc2.connect(humOscGain2)
    humOscGain2.connect(humFilter)
    humSub.connect(humSubGain)
    humSubGain.connect(humFilter)
    humFilter.connect(humGain)
    humGain.connect(masterGain)

    humOsc1.start()
    humOsc2.start()
    humSub.start()

    this.masterGain = masterGain
    this.analyser = analyser
    this.brownGain = brownGain
    this.rainGain = rainGain
    this.humGain = humGain
    this.mixerStarted = true
    return ctx
  }

  applyMixer(state: SoundMixerState, active: boolean): void {
    const anyOn = state.brownNoise > 0.005 || state.softRain > 0.005 || state.deepHum > 0.005
    if (!active && !this.mixerStarted) return
    if (active && anyOn && !this.mixerStarted) {
      this.ensureMixerGraph()
    }
    if (!this.ctx || !this.brownGain || !this.rainGain || !this.humGain) return

    const now = this.ctx.currentTime
    const targetBrown = active ? Math.max(0, Math.min(1, state.brownNoise)) * 0.42 : 0
    const targetRain = active ? Math.max(0, Math.min(1, state.softRain)) * 0.22 : 0
    const targetHum = active ? Math.max(0, Math.min(1, state.deepHum)) * 0.16 : 0

    this.brownGain.gain.cancelScheduledValues(now)
    this.rainGain.gain.cancelScheduledValues(now)
    this.humGain.gain.cancelScheduledValues(now)

    this.brownGain.gain.setTargetAtTime(targetBrown, now, 0.08)
    this.rainGain.gain.setTargetAtTime(targetRain, now, 0.08)
    this.humGain.gain.setTargetAtTime(targetHum, now, 0.1)
  }

  getSpectrumBars(count = 16): number[] {
    if (!this.analyser || !this.freqBuffer) {
      return Array.from({ length: count }, () => 0.08)
    }
    this.analyser.getByteFrequencyData(this.freqBuffer)
    const out: number[] = []
    const usableBins = Math.min(this.freqBuffer.length, 24)
    for (let i = 0; i < count; i += 1) {
      const binIdx = Math.min(usableBins - 1, Math.floor((i / count) * usableBins))
      const raw = this.freqBuffer[binIdx] / 255
      out.push(Math.max(0.08, Math.min(1, raw * 1.15)))
    }
    return out
  }

  /** Crisp 18ms Braun-style mechanical detent click for timer start/pause. */
  playDetent(enabled: boolean): void {
    if (!enabled) return
    const ctx = this.getContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(520, now)
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.018)
    gain.gain.setValueAtTime(0.08, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.024)
  }

  /** Subtle warm 2-note tactile tick on task completion. */
  playCompleteTick(enabled: boolean): void {
    if (!enabled) return
    const ctx = this.getContext()
    if (!ctx) return
    const now = ctx.currentTime
    ;[523.25, 659.25].forEach((freq, idx) => {
      const t = now + idx * 0.055
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.001, t)
      gain.gain.linearRampToValueAtTime(0.055, t + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.14)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.15)
    })
  }

  /** Clean warm harmonic chime when a Pomodoro interval ends. */
  playChime(enabled: boolean): void {
    if (!enabled) return
    const ctx = this.getContext()
    if (!ctx) return
    const now = ctx.currentTime
    ;[440, 880, 659.25].forEach((freq, idx) => {
      const t = now + idx * 0.09
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.0008, t)
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.08 : 0.04, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0006, t + 0.72)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.75)
    })
  }

  /** Subtle mechanical flick detent for Rapid-Fire Triage deck. */
  playCardFlick(enabled: boolean): void {
    if (!enabled) return
    const ctx = this.getContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(340, now)
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.045)
    gain.gain.setValueAtTime(0.045, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.055)
  }
}

export const soundEngine = new SoundEngine()
