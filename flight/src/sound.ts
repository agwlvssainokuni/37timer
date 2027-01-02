/*
 * Copyright 2027 agwlvssainokuni
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {clamp} from "./sim/math.ts"
import {settings} from "./save.ts"

export type Track = "title" | "m1" | "m2" | "m3"

// 和音は [根音, 3度, 5度] のMIDI番号。1小節に1つ。
type Song = {
    bpm: number,
    chords: [number, number, number][],
    // 主旋律: [小節, 16分音符の位置, MIDI番号, 長さ(16分音符)]
    lead: [number, number, number, number][],
    drums: boolean,
}

const SONGS: Record<Track, Song> = {
    title: {
        bpm: 92,
        chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]],
        lead: [[0, 0, 69, 8], [0, 8, 74, 8], [1, 0, 77, 12], [1, 12, 76, 4], [2, 0, 72, 8], [2, 8, 77, 8], [3, 0, 76, 14]],
        drums: false,
    },
    m1: {
        bpm: 148,
        chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55], [50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52]],
        lead: [
            [0, 0, 74, 6], [0, 6, 77, 6], [0, 12, 76, 4], [1, 0, 74, 10], [1, 12, 70, 4],
            [2, 0, 72, 6], [2, 6, 77, 6], [2, 12, 81, 4], [3, 0, 79, 12],
            [4, 0, 81, 6], [4, 6, 79, 6], [4, 12, 77, 4], [5, 0, 74, 10], [5, 12, 77, 4],
            [6, 0, 79, 6], [6, 6, 77, 6], [6, 12, 74, 4], [7, 0, 76, 14],
        ],
        drums: true,
    },
    m2: {
        bpm: 126,
        chords: [[52, 55, 59], [52, 55, 59], [48, 52, 55], [50, 54, 57], [45, 48, 52], [52, 55, 59], [48, 52, 55], [47, 51, 54]],
        lead: [
            [0, 0, 71, 12], [1, 0, 74, 6], [1, 6, 71, 10], [2, 0, 72, 12], [3, 0, 69, 6], [3, 6, 74, 10],
            [4, 0, 76, 12], [5, 0, 71, 6], [5, 6, 79, 10], [6, 0, 76, 12], [7, 0, 75, 14],
        ],
        drums: true,
    },
    m3: {
        bpm: 156,
        chords: [[48, 51, 55], [44, 48, 51], [41, 44, 48], [43, 47, 50], [48, 51, 55], [44, 48, 51], [46, 50, 53], [43, 47, 50]],
        lead: [
            [0, 0, 72, 4], [0, 4, 75, 4], [0, 8, 79, 8], [1, 0, 80, 8], [1, 8, 79, 4], [1, 12, 75, 4],
            [2, 0, 77, 8], [2, 8, 75, 4], [2, 12, 72, 4], [3, 0, 74, 14],
            [4, 0, 79, 4], [4, 4, 84, 4], [4, 8, 82, 8], [5, 0, 80, 8], [5, 8, 84, 8],
            [6, 0, 82, 8], [6, 8, 77, 8], [7, 0, 79, 8], [7, 8, 83, 6],
        ],
        drums: true,
    },
}

const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0]
const ARP = [0, 1, 2, 3, 2, 1, 0, 2]
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

// 効果音もBGMも、すべてその場で合成する。
export class Sound {
    private ctx: AudioContext | null = null
    private noise: AudioBuffer | null = null
    private effects: GainNode | null = null
    private music: GainNode | null = null
    private engine: { gain: GainNode, filter: BiquadFilterNode, hum: OscillatorNode, humGain: GainNode } | null = null
    private track: Track | null = null
    private step = 0
    private nextStep = 0
    private nextBeep = 0
    private running = true

    // 音の再生は、ユーザーが操作したあとでないと許可されない。
    unlock() {
        if (!this.ctx) {
            if (!window.AudioContext) {
                return
            }
            this.build(new AudioContext())
        }
        if (this.running && this.ctx?.state === "suspended") {
            this.ctx.resume().catch(() => {})
        }
    }

    private build(ctx: AudioContext) {
        this.ctx = ctx
        const out = ctx.createDynamicsCompressor()
        out.threshold.value = -14
        out.ratio.value = 6
        out.connect(ctx.destination)
        this.effects = ctx.createGain()
        this.effects.connect(out)
        this.music = ctx.createGain()
        this.music.connect(out)

        this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
        const data = this.noise.getChannelData(0)
        for (let i = 0; i < data.length; i++) {
            data[i] = Math.random() * 2 - 1
        }
        const source = ctx.createBufferSource()
        source.buffer = this.noise
        source.loop = true
        const filter = ctx.createBiquadFilter()
        filter.type = "lowpass"
        const gain = ctx.createGain()
        gain.gain.value = 0
        source.connect(filter).connect(gain).connect(this.effects)
        const hum = ctx.createOscillator()
        hum.type = "sawtooth"
        const humGain = ctx.createGain()
        humGain.gain.value = 0
        hum.connect(filter)
        hum.connect(humGain)
        source.start()
        hum.start()
        this.engine = {gain, filter, hum, humGain}
        this.apply()
    }

    // 設定の変更を反映する。
    apply() {
        if (this.ctx && this.effects && this.music) {
            this.effects.gain.setTargetAtTime(settings.sound ? 0.9 : 0, this.ctx.currentTime, 0.02)
            this.music.gain.setTargetAtTime(settings.music ? 0.34 : 0, this.ctx.currentTime, 0.02)
        }
    }

    setRunning(running: boolean) {
        this.running = running
        if (running) {
            this.unlock()
        } else {
            this.ctx?.suspend().catch(() => {})
        }
    }

    play(track: Track | null) {
        if (track !== this.track) {
            this.track = track
            this.step = 0
            this.nextStep = 0
        }
    }

    // 毎フレーム呼ぶ。
    update(flight: { throttle: number, speed: number, lock: number, alert: boolean } | null) {
        const {ctx, engine} = this
        if (!ctx || !engine || ctx.state !== "running") {
            return
        }
        const now = ctx.currentTime
        const power = flight ? 0.1 + flight.throttle * 0.13 : 0
        engine.gain.gain.setTargetAtTime(power, now, 0.15)
        engine.filter.frequency.setTargetAtTime(flight ? 260 + flight.throttle * 900 + flight.speed * 0.9 : 200, now, 0.2)
        engine.hum.frequency.setTargetAtTime(flight ? 48 + flight.speed * 0.11 : 40, now, 0.2)

        if (flight && now >= this.nextBeep) {
            if (flight.alert) {
                this.tone("square", 1480, 0.07, 0.07)
                this.nextBeep = now + 0.14
            } else if (flight.lock >= 1) {
                this.tone("sine", 1760, 0.045, 0.1)
                this.nextBeep = now + 0.1
            } else if (flight.lock > 0) {
                this.tone("sine", 990, 0.04, 0.05)
                this.nextBeep = now + 0.13
            }
        }
        this.schedule(now)
    }

    private tone(type: OscillatorType, frequency: number, volume: number, length: number, delay = 0, slide = frequency) {
        this.voice(this.effects, type, frequency, volume, length, (this.ctx?.currentTime ?? 0) + delay, slide)
    }

    private voice(out: AudioNode | null, type: OscillatorType, frequency: number, volume: number, length: number, from: number, slide = frequency, cutoff = 0) {
        const {ctx} = this
        if (!ctx || !out) {
            return
        }
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = type
        osc.frequency.setValueAtTime(frequency, from)
        if (slide !== frequency) {
            osc.frequency.exponentialRampToValueAtTime(slide, from + length)
        }
        gain.gain.setValueAtTime(0, from)
        gain.gain.linearRampToValueAtTime(volume, from + 0.008)
        gain.gain.setValueAtTime(volume, from + length * 0.6)
        gain.gain.linearRampToValueAtTime(0, from + length)
        if (cutoff > 0) {
            const filter = ctx.createBiquadFilter()
            filter.type = "lowpass"
            filter.frequency.value = cutoff
            osc.connect(filter).connect(gain)
        } else {
            osc.connect(gain)
        }
        gain.connect(out)
        osc.start(from)
        osc.stop(from + length + 0.02)
    }

    private burst(out: AudioNode | null, volume: number, length: number, from: number, type: BiquadFilterType, high: number, low = high) {
        const {ctx, noise} = this
        if (!ctx || !noise || !out) {
            return
        }
        const source = ctx.createBufferSource()
        source.buffer = noise
        const filter = ctx.createBiquadFilter()
        filter.type = type
        filter.frequency.setValueAtTime(high, from)
        filter.frequency.exponentialRampToValueAtTime(low, from + length)
        const gain = ctx.createGain()
        gain.gain.setValueAtTime(volume, from)
        gain.gain.exponentialRampToValueAtTime(0.001, from + length)
        source.connect(filter).connect(gain).connect(out)
        source.start(from, Math.random())
        source.stop(from + length)
    }

    private get now() {
        return this.ctx?.currentTime ?? 0
    }

    gun() {
        this.burst(this.effects, 0.22, 0.06, this.now, "bandpass", 1500, 500)
    }

    launch() {
        this.burst(this.effects, 0.5, 1.1, this.now, "bandpass", 2600, 350)
    }

    explosion(size: number, distance: number) {
        const volume = clamp(size * 26 / (distance + 200), 0.03, 0.9)
        this.burst(this.effects, volume, clamp(size / 22, 0.6, 2.6), this.now, "lowpass", 1100, 60)
        this.tone("sine", 95, volume * 0.6, 0.5, 0, 30)
    }

    hurt() {
        this.burst(this.effects, 0.7, 0.35, this.now, "lowpass", 900, 90)
    }

    destroyed() {
        this.tone("triangle", 880, 0.1, 0.08)
        this.tone("triangle", 1320, 0.1, 0.16, 0.08)
    }

    radio() {
        this.burst(this.effects, 0.1, 0.07, this.now, "bandpass", 2400)
        this.tone("square", 1200, 0.015, 0.04, 0.05)
    }

    click() {
        this.tone("square", 740, 0.04, 0.05)
    }

    fanfare(won: boolean) {
        const notes = won ? [74, 77, 81, 86] : [62, 60, 57, 50]
        notes.forEach((n, i) => this.tone("triangle", hz(n), 0.14, i === 3 ? 0.9 : 0.16, i * 0.16))
    }

    // 少し先の音までまとめて予約する。
    private schedule(now: number) {
        const song = this.track && SONGS[this.track]
        if (!song) {
            return
        }
        const length = 60 / song.bpm / 4
        if (this.nextStep < now) {
            this.nextStep = now + 0.05
        }
        while (this.nextStep < now + 0.25) {
            this.sequence(song, this.step, this.nextStep, length)
            this.step++
            this.nextStep += length
        }
    }

    private sequence(song: Song, step: number, t: number, length: number) {
        const out = this.music
        const bar = Math.floor(step / 16) % song.chords.length
        const beat = step % 16
        const chord = song.chords[bar]
        // 主旋律は、伴奏だけの1周目のあとから入る。
        const loop = Math.floor(step / 16 / song.chords.length)
        if (beat === 0) {
            for (const note of chord) {
                this.voice(out, "sawtooth", hz(note + 12) * 1.003, 0.05, length * 15.5, t, undefined, 900)
                this.voice(out, "sawtooth", hz(note + 12) * 0.997, 0.05, length * 15.5, t, undefined, 900)
            }
        }
        if (beat % 2 === 0) {
            const i = ARP[beat / 2]
            this.voice(out, "triangle", hz((chord[i % 3] ?? chord[0]) + (i >= 3 ? 24 : 12) + 12), 0.07, length * 1.7, t)
        }
        for (const [b, s, note, n] of song.lead) {
            if (b === bar && s === beat && loop % 3 !== 0) {
                this.voice(out, "sawtooth", hz(note), 0.12, length * n * 0.95, t, undefined, 2600)
                this.voice(out, "square", hz(note - 12), 0.04, length * n * 0.95, t, undefined, 1500)
            }
        }
        if (!song.drums) {
            return
        }
        if (BASS[beat]) {
            this.voice(out, "sawtooth", hz(chord[0] - 12), 0.24, length * 0.95, t, undefined, 420)
        }
        if (beat % 4 === 0 || beat === 14) {
            this.voice(out, "sine", 130, 0.5, 0.13, t, 42)
        }
        if (beat === 4 || beat === 12) {
            this.burst(out, 0.34, 0.15, t, "highpass", 1400)
        }
        if (beat % 2 === 0) {
            this.burst(out, 0.1, 0.04, t, "highpass", 7000)
        }
    }
}
