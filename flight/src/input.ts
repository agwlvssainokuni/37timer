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
import {type Controls, NEUTRAL} from "./sim/player.ts"
import {settings} from "./save.ts"

type Action =
    "up" | "down" | "left" | "right" | "yawLeft" | "yawRight" | "faster" | "slower" |
    "gun" | "missile" | "special" | "target" | "view" | "pause"

const KEYS: Record<string, Action> = {
    ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
    ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    KeyZ: "yawLeft", KeyC: "yawRight",
    KeyE: "faster", ShiftLeft: "faster", ShiftRight: "faster", KeyQ: "slower",
    KeyF: "gun", KeyJ: "gun", Space: "missile", KeyK: "missile",
    KeyG: "special", KeyL: "special", KeyT: "target", KeyI: "target",
    KeyV: "view", KeyP: "pause", Escape: "pause",
}

// この時間より長く押すと、目標の切り替えではなく注視になる。
const HOLD = 0.25
const STICK_RADIUS = 58

const $ = (id: string) => document.getElementById(id) as HTMLElement

export class Input {
    touch = window.matchMedia("(pointer: coarse)").matches
    enabled = false
    onPause = () => {}
    onView = () => {}
    private readonly held = new Map<Action, Set<string>>()
    private readonly pressed = new Set<Action>()
    private readonly stick = {x: 0, y: 0}
    private readonly keyStick = {x: 0, y: 0}
    private lever = 0.5
    private targetHeld = 0
    private targetDown = false

    constructor() {
        window.addEventListener("keydown", (e) => {
            const action = KEYS[e.code]
            if (!action || e.ctrlKey || e.metaKey || e.altKey) {
                return
            }
            if (action === "pause" && !e.repeat) {
                this.onPause()
                return
            }
            if (!this.enabled) {
                return
            }
            e.preventDefault()
            if (!e.repeat) {
                this.press(action, e.code)
            }
        })
        window.addEventListener("keyup", (e) => {
            const action = KEYS[e.code]
            if (action) {
                this.release(action, e.code)
            }
        })
        window.addEventListener("blur", () => this.reset())
        window.addEventListener("pointerdown", (e) => {
            if (e.pointerType === "touch" && !this.touch) {
                this.touch = true
                this.show(this.enabled)
            }
        }, {capture: true})
        this.bindStick()
        this.bindLever()
        for (const [id, action] of [["t-gun", "gun"], ["t-missile", "missile"], ["t-special", "special"], ["t-target", "target"], ["t-view", "view"]] as const) {
            this.bindButton($(id), action)
        }
    }

    show(enabled: boolean) {
        this.enabled = enabled
        $("touch").hidden = !enabled || !this.touch
        if (!enabled) {
            this.reset()
        }
    }

    // ミッションの開始時に、スロットルも巡航に戻す。
    ready() {
        this.reset()
        this.setLever(0.5)
    }

    private reset() {
        this.held.clear()
        this.pressed.clear()
        this.targetDown = false
        this.stick.x = this.stick.y = 0
        this.keyStick.x = this.keyStick.y = 0
        $("stick").hidden = true
    }

    private press(action: Action, source: string) {
        if (action === "view") {
            this.onView()
            return
        }
        if (action === "target") {
            this.targetDown = true
            this.targetHeld = 0
        }
        this.pressed.add(action)
        this.held.set(action, (this.held.get(action) ?? new Set()).add(source))
    }

    private release(action: Action, source: string) {
        this.held.get(action)?.delete(source)
        if (action === "target" && !this.isHeld("target")) {
            this.targetDown = false
        }
    }

    private isHeld(action: Action) {
        return (this.held.get(action)?.size ?? 0) > 0
    }

    // 目標の注視中か。
    get watching() {
        return this.targetDown && this.targetHeld > HOLD
    }

    private bindButton(button: HTMLElement, action: Action) {
        button.addEventListener("pointerdown", (e) => {
            e.preventDefault()
            button.setPointerCapture(e.pointerId)
            button.classList.add("on")
            this.press(action, button.id)
        })
        const up = () => {
            button.classList.remove("on")
            this.release(action, button.id)
        }
        button.addEventListener("pointerup", up)
        button.addEventListener("pointercancel", up)
    }

    // 触れた場所が中心になるスティック。
    private bindStick() {
        const zone = $("stick-zone")
        const stick = $("stick")
        const knob = $("knob")
        let pointer = -1
        let cx = 0
        let cy = 0
        zone.addEventListener("pointerdown", (e) => {
            e.preventDefault()
            if (pointer >= 0 && !stick.hidden) {
                return
            }
            pointer = e.pointerId
            zone.setPointerCapture(pointer)
            cx = e.clientX
            cy = e.clientY
            stick.style.left = `${cx}px`
            stick.style.top = `${cy}px`
            knob.style.transform = ""
            stick.hidden = false
            zone.classList.add("used")
        })
        zone.addEventListener("pointermove", (e) => {
            if (e.pointerId !== pointer || stick.hidden) {
                return
            }
            let dx = (e.clientX - cx) / STICK_RADIUS
            let dy = (e.clientY - cy) / STICK_RADIUS
            const length = Math.hypot(dx, dy)
            if (length > 1) {
                dx /= length
                dy /= length
            }
            knob.style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`
            this.stick.x = curve(dx)
            this.stick.y = curve(dy)
        })
        const up = (e: PointerEvent) => {
            if (e.pointerId === pointer) {
                pointer = -1
                stick.hidden = true
                this.stick.x = this.stick.y = 0
            }
        }
        zone.addEventListener("pointerup", up)
        zone.addEventListener("pointercancel", up)
    }

    // 手を離しても位置が残るスロットル。
    private bindLever() {
        const lever = $("lever")
        const move = (e: PointerEvent) => {
            const {top, height} = lever.getBoundingClientRect()
            const v = clamp(1 - (e.clientY - top - 14) / (height - 28), 0, 1)
            // 中央の巡航位置に合わせやすくする。
            this.setLever(Math.abs(v - 0.5) < 0.08 ? 0.5 : v)
        }
        lever.addEventListener("pointerdown", (e) => {
            e.preventDefault()
            lever.setPointerCapture(e.pointerId)
            move(e)
        })
        lever.addEventListener("pointermove", (e) => {
            if (lever.hasPointerCapture(e.pointerId)) {
                move(e)
            }
        })
    }

    private setLever(v: number) {
        this.lever = v
        $("lever").style.setProperty("--v", String(v))
    }

    read(dt: number): Controls {
        if (!this.enabled) {
            return NEUTRAL
        }
        if (this.targetDown) {
            this.targetHeld += dt
        }
        const axis = (plus: Action, minus: Action) => Number(this.isHeld(plus)) - Number(this.isHeld(minus))
        const approach = (now: number, goal: number) => now + clamp(goal - now, -dt * 6, dt * 6)
        this.keyStick.x = approach(this.keyStick.x, axis("right", "left"))
        this.keyStick.y = approach(this.keyStick.y, axis("down", "up"))
        const pull = clamp(this.keyStick.y + this.stick.y, -1, 1)
        const c: Controls = {
            pitch: settings.pullUp ? pull : -pull,
            roll: clamp(this.keyStick.x + this.stick.x, -1, 1),
            yaw: axis("yawRight", "yawLeft"),
            throttle: this.isHeld("faster") ? 1 : this.isHeld("slower") ? 0 : this.lever,
            gun: this.isHeld("gun"),
            missile: this.pressed.has("missile"),
            special: this.pressed.has("special"),
            nextTarget: this.pressed.has("target"),
        }
        this.pressed.clear()
        return c
    }
}

// 中心付近は細かく、端では大きく動かす。
const curve = (v: number) => {
    const a = Math.max(0, Math.abs(v) - 0.08) / 0.92
    return Math.sign(v) * (a * 0.55 + a * a * 0.45)
}
