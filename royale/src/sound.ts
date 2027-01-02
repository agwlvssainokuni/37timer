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

import {settings} from "./save.ts"
import type {GunId} from "./sim/items.ts"
import {clamp, type Vec, wrap, yawTo} from "./sim/math.ts"
import type {Surface} from "./sim/space.ts"

export type Track = "title" | "win"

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
        bpm: 84,
        chords: [[45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48], [38, 41, 45], [40, 44, 47]],
        lead: [
            [0, 0, 69, 6], [0, 6, 72, 6], [0, 12, 71, 4], [1, 0, 69, 12], [2, 0, 67, 6], [2, 6, 72, 6], [2, 12, 76, 4], [3, 0, 74, 14],
            [4, 0, 76, 6], [4, 6, 74, 6], [4, 12, 72, 4], [5, 0, 69, 12], [6, 0, 65, 6], [6, 6, 69, 6], [6, 12, 72, 4], [7, 0, 71, 14],
        ],
        drums: false,
    },
    win: {
        bpm: 128,
        chords: [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50], [41, 45, 48], [43, 47, 50]],
        lead: [
            [0, 0, 79, 4], [0, 4, 76, 2], [0, 6, 79, 4], [0, 10, 84, 6], [1, 0, 83, 6], [1, 6, 79, 8],
            [2, 0, 81, 4], [2, 4, 84, 4], [2, 8, 88, 8], [3, 0, 86, 4], [3, 4, 84, 4], [3, 8, 81, 8],
            [4, 0, 79, 4], [4, 4, 84, 4], [4, 8, 88, 8], [5, 0, 91, 6], [5, 6, 86, 8],
            [6, 0, 84, 4], [6, 4, 86, 4], [6, 8, 88, 4], [6, 12, 84, 4], [7, 0, 86, 14],
        ],
        drums: true,
    },
}

const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0]
const ARP = [0, 1, 2, 3, 2, 1, 0, 2]
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

// 銃声: 破裂音の高さ・低音の高さ・長さ・大きさ
const SHOTS: Record<GunId, [number, number, number, number]> = {
    pistol: [2600, 190, 0.16, 0.5],
    smg: [3000, 210, 0.1, 0.42],
    shotgun: [1300, 110, 0.38, 0.85],
    rifle: [2100, 150, 0.2, 0.62],
    sniper: [1500, 95, 0.6, 0.9],
    special: [1100, 70, 0.95, 1],
}

const THUD: Record<Surface, [BiquadFilterType, number]> = {
    wall: ["bandpass", 1900], wood: ["bandpass", 700], rock: ["bandpass", 2600], ground: ["lowpass", 700], water: ["highpass", 2200],
}

type Place = { out: AudioNode, volume: number, far: number, delay: number }

// 効果音もBGMも、すべてその場で合成する。
export class Sound {
    private ctx: AudioContext | null = null
    private noise: AudioBuffer | null = null
    private effects: GainNode | null = null
    private music: GainNode | null = null
    private loops: { wind: GainNode, windTone: BiquadFilterNode, engine: GainNode } | null = null
    private track: Track | null = null
    private step = 0
    private nextStep = 0
    private running = true
    // 聞く人の位置と向き
    private ear = {x: 0, y: 0, z: 0, yaw: 0}
    // 遠くの銃声が重なりすぎないようにする。
    private recent: number[] = []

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
        const loop = (type: BiquadFilterType, frequency: number) => {
            const source = ctx.createBufferSource()
            source.buffer = this.noise
            source.loop = true
            const filter = ctx.createBiquadFilter()
            filter.type = type
            filter.frequency.value = frequency
            const gain = ctx.createGain()
            gain.gain.value = 0
            source.connect(filter).connect(gain).connect(this.effects as GainNode)
            source.start()
            return {gain, filter}
        }
        const wind = loop("bandpass", 500)
        const engine = loop("lowpass", 240)
        for (const f of [62, 63.4, 124]) {
            const hum = ctx.createOscillator()
            hum.type = "sawtooth"
            hum.frequency.value = f
            hum.connect(engine.filter)
            hum.start()
        }
        this.loops = {wind: wind.gain, windTone: wind.filter, engine: engine.gain}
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

    // 毎フレーム呼ぶ。windは風の強さ、engineは輸送機の近さ(0〜1)。
    update(ear: { pos: Vec, yaw: number }, wind: number, engine: number) {
        this.ear = {...ear.pos, yaw: ear.yaw}
        const {ctx, loops} = this
        if (!ctx || !loops || ctx.state !== "running") {
            return
        }
        const now = ctx.currentTime
        loops.wind.gain.setTargetAtTime(wind * 0.34, now, 0.15)
        loops.windTone.frequency.setTargetAtTime(300 + wind * 700, now, 0.2)
        loops.engine.gain.setTargetAtTime(engine * 0.2, now, 0.2)
        this.schedule(now)
    }

    // 音の出る場所に合わせて、大きさ・左右・こもり具合を決める。
    private place(pos: Vec | null, reach: number): Place | null {
        const {ctx, effects, ear} = this
        if (!ctx || !effects || ctx.state !== "running") {
            return null
        }
        if (!pos) {
            return {out: effects, volume: 1, far: 0, delay: 0}
        }
        const d = Math.hypot(pos.x - ear.x, pos.y - ear.y, pos.z - ear.z)
        const volume = reach / (reach + d * d / reach)
        if (volume < 0.012) {
            return null
        }
        const pan = ctx.createStereoPanner()
        pan.pan.value = -Math.sin(wrap(yawTo(ear, pos) - ear.yaw)) * clamp(d / 6, 0, 1) * 0.85
        pan.connect(effects)
        return {out: pan, volume, far: clamp(d / 220, 0, 1), delay: Math.min(0.9, d / 340)}
    }

    private tone(type: OscillatorType, frequency: number, volume: number, length: number, delay = 0, slide = frequency, out: AudioNode | null = this.effects) {
        this.voice(out, type, frequency, volume, length, this.now + delay, slide)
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
        gain.gain.linearRampToValueAtTime(volume, from + 0.006)
        gain.gain.setValueAtTime(volume, from + length * 0.5)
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
        gain.gain.setValueAtTime(Math.max(0.001, volume), from)
        gain.gain.exponentialRampToValueAtTime(0.0008, from + length)
        source.connect(filter).connect(gain).connect(out)
        source.start(from, Math.random())
        source.stop(from + length)
    }

    private get now() {
        return this.ctx?.currentTime ?? 0
    }

    // posがnullなら、自分が撃った音
    shot(gun: GunId, pos: Vec | null) {
        const now = this.now
        if (pos) {
            this.recent = this.recent.filter((t) => t > now - 0.1)
            if (this.recent.length >= 5) {
                return
            }
            this.recent.push(now)
        }
        const p = this.place(pos, 42)
        if (!p) {
            return
        }
        const [crack, body, length, power] = SHOTS[gun]
        const t = now + p.delay
        const v = power * p.volume
        // 近いほど鋭く、遠いほど低くこもって長く響く。
        this.burst(p.out, v * (1 - p.far) ** 2, length * 0.45, t, "highpass", crack * 0.7, crack * 0.3)
        this.burst(p.out, v * 1.1, length * (1 + p.far * 1.6), t, "lowpass", crack * (1.3 - p.far), 130)
        this.voice(p.out, "sine", body, v * 0.8, length * 0.7, t, body * 0.35)
    }

    impact(pos: Vec, surface: Surface) {
        const p = this.place(pos, 7)
        if (p) {
            const [type, f] = THUD[surface]
            this.burst(p.out, 0.35 * p.volume, 0.08, this.now, type, f, f * 0.5)
        }
    }

    whiz(pos: Vec) {
        const p = this.place(pos, 6)
        if (p) {
            this.burst(p.out, 0.5, 0.13, this.now, "bandpass", 5200, 1500)
        }
    }

    boom(pos: Vec) {
        const p = this.place(pos, 60)
        if (p) {
            const t = this.now + p.delay
            this.burst(p.out, 1.1 * p.volume, 1.5, t, "lowpass", 1600 * (1.1 - p.far), 50)
            this.voice(p.out, "sine", 100, p.volume * 0.8, 0.6, t, 28)
        }
    }

    bounce(pos: Vec) {
        const p = this.place(pos, 9)
        if (p) {
            this.tone("triangle", 900, 0.22 * p.volume, 0.05, 0, 600, p.out)
        }
    }

    clang(pos: Vec) {
        const p = this.place(pos, 22)
        if (p) {
            for (const [f, v] of [[1180, 0.3], [1870, 0.18], [2960, 0.1]]) {
                this.tone("triangle", f, v * p.volume, 0.5, 0, f * 0.985, p.out)
            }
            this.burst(p.out, 0.3 * p.volume, 0.05, this.now, "highpass", 3000)
        }
    }

    swing(pos: Vec | null) {
        const p = this.place(pos, 7)
        if (p) {
            this.burst(p.out, 0.25 * p.volume, 0.2, this.now + 0.05, "bandpass", 500, 1500)
        }
    }

    footstep(pos: Vec | null, surface: "grass" | "floor" | "water") {
        const p = this.place(pos, 8)
        if (!p) {
            return
        }
        // 敵の足音は、自分のものよりはっきり聞こえるようにする。
        const v = (pos ? 0.85 : 0.13) * p.volume
        if (surface === "floor") {
            this.burst(p.out, v, 0.07, this.now, "lowpass", 900, 200)
            this.tone("sine", 130, v * 0.5, 0.06, 0, 70, p.out)
        } else if (surface === "water") {
            this.burst(p.out, v, 0.2, this.now, "bandpass", 1300, 600)
        } else {
            this.burst(p.out, v * 0.8, 0.11, this.now, "bandpass", 1700, 700)
        }
    }

    land(hard: boolean) {
        this.burst(this.effects, hard ? 0.6 : 0.25, 0.16, this.now, "lowpass", 600, 90)
    }

    chute(pos: Vec | null) {
        const p = this.place(pos, 20)
        if (p) {
            this.burst(p.out, 0.55 * p.volume, 0.45, this.now, "bandpass", 300, 1100)
        }
    }

    // 銃の装填・持ち替え。部品が触れ合う音を並べる。
    action(kind: "reload" | "heal" | "swap" | "throw", pos: Vec | null, total = 2) {
        const p = this.place(pos, 6)
        if (!p) {
            return
        }
        const v = 0.3 * p.volume
        const click = (delay: number, f: number) => {
            this.burst(p.out, v, 0.045, this.now + delay, "bandpass", f)
            this.tone("square", f * 0.4, v * 0.12, 0.02, delay, f * 0.3, p.out)
        }
        switch (kind) {
            case "reload":
                click(0.15, 1800)
                click(total * 0.55, 1300)
                click(total * 0.84, 2400)
                click(total * 0.9, 1900)
                break
            case "swap":
                click(0.05, 1500)
                click(0.28, 2100)
                break
            case "heal":
                this.burst(p.out, v * 0.8, 0.5, this.now, "bandpass", 2600, 3600)
                this.burst(p.out, v * 0.8, 0.5, this.now + 0.9, "bandpass", 2400, 3400)
                break
            case "throw":
                click(0, 3200)
                this.burst(p.out, v * 0.7, 0.2, this.now + 0.12, "bandpass", 500, 1300)
                break
        }
    }

    pickup() {
        this.burst(this.effects, 0.16, 0.07, this.now, "bandpass", 1500, 2600)
        this.tone("triangle", 620, 0.06, 0.06, 0.03, 840)
    }

    empty() {
        this.burst(this.effects, 0.3, 0.03, this.now, "bandpass", 2600)
    }

    // 弾が当たった手応え
    mark(head: boolean) {
        this.tone("square", head ? 1900 : 1150, 0.055, 0.045)
        if (head) {
            this.tone("triangle", 2850, 0.1, 0.14, 0.02)
        }
    }

    killed() {
        this.tone("triangle", 660, 0.13, 0.09, 0.05)
        this.tone("triangle", 990, 0.13, 0.2, 0.13)
    }

    hurt() {
        this.burst(this.effects, 0.6, 0.18, this.now, "lowpass", 800, 120)
        this.tone("sine", 170, 0.3, 0.14, 0, 80)
    }

    alarm() {
        for (const i of [0, 1, 2]) {
            this.tone("square", 587, 0.045, 0.16, i * 0.28, 440)
        }
    }

    chime() {
        this.tone("triangle", 784, 0.09, 0.14)
        this.tone("triangle", 1047, 0.09, 0.3, 0.13)
    }

    click() {
        this.tone("square", 620, 0.04, 0.05)
    }

    fanfare(won: boolean) {
        const notes = won ? [72, 76, 79, 84] : [57, 55, 52, 45]
        notes.forEach((n, i) => this.tone("triangle", hz(n), 0.15, i === 3 ? 0.9 : 0.16, i * 0.16))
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
        const loop = Math.floor(step / 16 / song.chords.length)
        if (beat === 0) {
            for (const note of chord) {
                this.voice(out, "sawtooth", hz(note + 12) * 1.003, 0.055, length * 15.5, t, undefined, 800)
                this.voice(out, "sawtooth", hz(note + 12) * 0.997, 0.055, length * 15.5, t, undefined, 800)
            }
            this.voice(out, "triangle", hz(chord[0] - 12), 0.2, length * 14, t)
        }
        if (beat % 2 === 0) {
            const i = ARP[beat / 2]
            this.voice(out, "triangle", hz((chord[i % 3] ?? chord[0]) + (i >= 3 ? 24 : 12) + 12), 0.07, length * 1.7, t)
        }
        // 静かな曲では、主旋律を1周おきに入れる。
        for (const [b, s, note, n] of song.lead) {
            if (b === bar && s === beat && (song.drums || loop % 2 === 1)) {
                this.voice(out, "sawtooth", hz(note), 0.11, length * n * 0.95, t, undefined, 2400)
                this.voice(out, "square", hz(note - 12), 0.04, length * n * 0.95, t, undefined, 1400)
            }
        }
        if (!song.drums) {
            if (beat === 0 || beat === 10) {
                this.voice(out, "sine", 92, 0.4, 0.2, t, 40)
            }
            return
        }
        if (BASS[beat]) {
            this.voice(out, "sawtooth", hz(chord[0] - 12), 0.22, length * 0.95, t, undefined, 420)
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
