'use client'

import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { VolumeX } from 'lucide-react'
import { soundEngine, type SoundMixerState } from '@/lib/workspace/sound-engine'

interface SoundMixerPanelProps {
  mixer: SoundMixerState
  soundEnabled: boolean
  onChangeMixer: (next: SoundMixerState) => void
  onResetMute: () => void
}

const CHANNELS: Array<{ key: keyof SoundMixerState; label: string; code: string }> = [
  { key: 'brownNoise', label: 'Brown', code: 'CH-1' },
  { key: 'softRain', label: 'Rain', code: 'CH-2' },
  { key: 'deepHum', label: 'Hum', code: 'CH-3' },
]

export function SoundMixerPanel({ mixer, soundEnabled, onChangeMixer, onResetMute }: SoundMixerPanelProps) {
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: 16 }, () => 0.1))
  const anyChannelActive =
    soundEnabled && (mixer.brownNoise > 0.01 || mixer.softRain > 0.01 || mixer.deepHum > 0.01)

  useEffect(() => {
    if (!anyChannelActive) {
      setBars(Array.from({ length: 16 }, () => 0.08))
      return
    }
    let rafId = 0
    const tick = () => {
      setBars(soundEngine.getSpectrumBars(16))
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [anyChannelActive])

  function setChannel(key: keyof SoundMixerState, value: number) {
    onChangeMixer({ ...mixer, [key]: Math.max(0, Math.min(1, value)) })
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
      role="region"
      aria-label="Focus Soundscapes Synthesizer"
      className="w-[272px] rounded-[14px] border border-line-strong bg-dock p-3.5 shadow-modal"
    >
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-dim">TE-SYNTH / 03</div>
          <div className="text-[13px] font-semibold tracking-tight text-ink">Soundscapes</div>
        </div>
        <button
          type="button"
          onClick={onResetMute}
          aria-label="Mute all channels"
          className="lab-press inline-flex h-7 items-center gap-1 rounded-[7px] border border-line bg-recessed px-2 font-mono text-[11px] text-muted hover:text-ink"
        >
          <VolumeX className="size-3" aria-hidden="true" />
          Zero
        </button>
      </div>

      {/* Live 16-bar micro-spectrum hairline */}
      <div
        className="mb-4 flex h-[28px] items-end justify-between gap-[3px] rounded-[8px] border border-line bg-recessed px-2 py-1.5"
        aria-hidden="true"
      >
        {bars.map((level, idx) => (
          <span
            key={idx}
            className="w-full rounded-[1px] transition-all duration-75"
            style={{
              height: `${Math.round(level * 100)}%`,
              backgroundColor: anyChannelActive ? 'var(--accent)' : 'var(--border-strong)',
              opacity: anyChannelActive ? 0.55 + level * 0.45 : 0.45,
            }}
          />
        ))}
      </div>

      {/* 3 tactile vertical faders */}
      <div className="grid grid-cols-3 gap-2.5">
        {CHANNELS.map((ch) => {
          const val = mixer[ch.key]
          const pct = Math.round(val * 100)
          return (
            <div
              key={ch.key}
              className="flex flex-col items-center rounded-[10px] border border-line bg-recessed/70 px-2 py-2.5"
            >
              <span className="font-mono text-[10px] tracking-wider text-dim">{ch.code}</span>

              <div className="relative my-2.5 flex h-[112px] w-full items-center justify-center">
                <div className="relative h-full w-[6px] overflow-hidden rounded-full bg-line">
                  <div
                    className="absolute inset-x-0 bottom-0 rounded-full transition-all duration-75"
                    style={{
                      height: `${pct}%`,
                      backgroundColor: pct > 0 && soundEnabled ? 'var(--accent)' : 'var(--text-dim)',
                    }}
                  />
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  value={pct}
                  aria-label={`${ch.label} level`}
                  onChange={(event) => setChannel(ch.key, Number(event.target.value) / 100)}
                  style={{
                    writingMode: 'vertical-lr',
                    direction: 'rtl',
                  }}
                  className="absolute inset-0 h-full w-full cursor-ns-resize opacity-0"
                />

                <div
                  className="card-specular pointer-events-none absolute left-1/2 flex h-[14px] w-[28px] -translate-x-1/2 items-center justify-center rounded-[4px] border border-line-strong bg-surface"
                  style={{ bottom: `calc(${pct}% - 7px)` }}
                >
                  <span
                    className="h-[2px] w-3 rounded-full"
                    style={{
                      backgroundColor: pct > 0 && soundEnabled ? 'var(--accent)' : 'var(--text-dim)',
                    }}
                  />
                </div>
              </div>

              <span className="text-[12px] font-medium text-ink">{ch.label}</span>
              <span className="font-mono text-[10px] tabular-nums text-muted">{pct}%</span>
            </div>
          )
        })}
      </div>

      {!soundEnabled ? (
        <p className="mt-2.5 text-center font-mono text-[11px] text-dim">
          Moving a fader enables live audio.
        </p>
      ) : null}
    </motion.div>
  )
}
