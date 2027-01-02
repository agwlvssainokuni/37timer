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
import {type Controls, IDLE} from "./sim/actor.ts"
import {clamp, wrap} from "./sim/math.ts"

type Action =
    "up" | "down" | "left" | "right" | "lookUp" | "lookDown" | "lookLeft" | "lookRight" |
    "sprint" | "jump" | "crouch" | "reload" | "use" | "heal" | "grenade" | "map" | "pause" | "gun1" | "gun2" | "pan" | "fire" | "aim"

const KEYS: Record<string, Action> = {
    KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right",
    ArrowUp: "lookUp", ArrowDown: "lookDown", ArrowLeft: "lookLeft", ArrowRight: "lookRight",
    ShiftLeft: "sprint", ShiftRight: "sprint", Space: "jump", KeyC: "crouch", KeyR: "reload", KeyF: "use", KeyE: "use",
    KeyH: "heal", KeyG: "grenade", KeyM: "map", KeyP: "pause", Escape: "pause",
    Digit1: "gun1", Digit2: "gun2", Digit3: "pan", Enter: "fire", ControlRight: "aim",
}

const STICK_RADIUS = 52
const MOUSE = 0.00042
const FINGER = 0.00105
const KEY_LOOK = 1.9

const $ = (id: string) => document.getElementById(id) as HTMLElement

export class Input {
    touch = window.matchMedia("(pointer: coarse)").matches
    enabled = false
    yaw = 0
    pitch = 0
    // 狙っているときは、拡大率に合わせて視点をゆっくり動かす。
    zoom = 1
    // 狙いの補助による減速(1なら補助なし)
    drag = 1
    onPause = () => {}
    onMap = () => {}
    private readonly held = new Map<Action, Set<string>>()
    private readonly pressed = new Set<Action>()
    private readonly stick = {x: 0, y: 0, run: false}
    private crouching = false
    private aiming = false
    private slot: number | null = null
    private looked = 0

    constructor() {
        document.body.classList.toggle("touch", this.touch)
        window.addEventListener("keydown", (e) => this.keyDown(e))
        window.addEventListener("keyup", (e) => {
            const action = KEYS[e.code]
            if (action) {
                this.release(action, e.code)
            }
        })
        window.addEventListener("blur", () => this.reset())
        window.addEventListener("pointerdown", (e) => {
            const touch = e.pointerType === "touch"
            if (touch !== this.touch && e.pointerType !== "pen") {
                this.touch = touch
                document.body.classList.toggle("touch", touch)
            }
        }, {capture: true})
        this.bindMouse()
        this.bindStick()
        this.bindLook()
        for (const [id, action] of [
            ["t-fire", "fire"], ["t-jump", "jump"], ["t-reload", "reload"], ["t-heal", "heal"], ["t-grenade", "grenade"], ["use", "use"],
        ] as const) {
            this.bindButton($(id), action)
        }
        for (const [id, toggle] of [["t-aim", () => this.setAim(!this.aiming)], ["t-crouch", () => this.setCrouch(!this.crouching)]] as const) {
            $(id).addEventListener("pointerdown", (e) => {
                e.preventDefault()
                toggle()
            })
        }
        for (const button of document.querySelectorAll<HTMLElement>("[data-slot]")) {
            button.addEventListener("pointerdown", (e) => {
                e.preventDefault()
                this.slot = Number(button.dataset.slot)
            })
        }
        for (const id of ["map-button", "map-close"]) {
            $(id).addEventListener("pointerdown", (e) => {
                e.preventDefault()
                this.onMap()
            })
        }
    }

    // 対戦の開始。視点の向きも合わせる。
    ready(yaw: number, pitch: number) {
        this.reset()
        this.yaw = yaw
        this.pitch = pitch
        this.setCrouch(false)
        $("stick-zone").classList.remove("used")
    }

    show(enabled: boolean) {
        this.enabled = enabled
        $("play").hidden = !enabled
        if (enabled) {
            this.lock()
        } else {
            this.reset()
            if (document.pointerLockElement) {
                document.exitPointerLock()
            }
        }
    }

    // マウスカーソルを隠して、視点の操作に使う。使えない環境では、そのまま動かして操作する。
    private lock() {
        if (this.touch || document.pointerLockElement || !document.body.requestPointerLock) {
            return
        }
        try {
            const result = document.body.requestPointerLock() as Promise<void> | undefined
            result?.catch(() => {})
        } catch {
            // 直前に解除したばかりのときなどは失敗する。次のクリックでまた試す。
        }
    }

    private reset() {
        this.held.clear()
        this.pressed.clear()
        this.stick.x = this.stick.y = 0
        this.stick.run = false
        this.slot = null
        this.setAim(false)
        $("stick").hidden = true
        for (const b of document.querySelectorAll("#touch button.on:not(#t-crouch)")) {
            b.classList.remove("on")
        }
    }

    private setAim(on: boolean) {
        this.aiming = on
        $("t-aim").classList.toggle("on", on)
    }

    private setCrouch(on: boolean) {
        this.crouching = on
        $("t-crouch").classList.toggle("on", on)
    }

    private keyDown(e: KeyboardEvent) {
        const action = KEYS[e.code]
        if (!action || ((e.ctrlKey || e.metaKey || e.altKey) && action !== "aim")) {
            return
        }
        if (action === "pause") {
            if (!e.repeat) {
                this.onPause()
            }
            return
        }
        if (!this.enabled) {
            return
        }
        e.preventDefault()
        if (!e.repeat) {
            this.press(action, e.code)
        }
    }

    private press(action: Action, source: string) {
        switch (action) {
            case "map":
                this.onMap()
                return
            case "crouch":
                this.setCrouch(!this.crouching)
                return
            case "gun1":
            case "gun2":
            case "pan":
                this.slot = {gun1: 0, gun2: 1, pan: 2}[action]
                return
        }
        if (action === "sprint" || action === "jump") {
            this.setCrouch(false)
        }
        this.pressed.add(action)
        this.held.set(action, (this.held.get(action) ?? new Set()).add(source))
    }

    private release(action: Action, source: string) {
        this.held.get(action)?.delete(source)
    }

    private isHeld(action: Action) {
        return (this.held.get(action)?.size ?? 0) > 0
    }

    private look(dx: number, dy: number, rate: number) {
        const k = rate * (settings.sensitivity + 1.5) * this.drag / this.zoom
        this.yaw = wrap(this.yaw - dx * k)
        this.pitch = clamp(this.pitch - dy * k, -1.48, 1.48)
        this.looked = 0.25
    }

    // 視点を動かしている最中か。狙いの補助に使う。
    get steering() {
        return this.looked > 0 || this.stick.x !== 0 || this.stick.y !== 0
    }

    private bindMouse() {
        window.addEventListener("mousemove", (e) => {
            if (this.enabled && !this.touch) {
                this.look(e.movementX, e.movementY, MOUSE)
            }
        })
        document.addEventListener("pointerlockchange", () => {
            // Escキーで解除されたら、一時停止する。
            if (!document.pointerLockElement && this.enabled && !this.touch) {
                this.onPause()
            }
        })
        window.addEventListener("mousedown", (e) => {
            if (!this.enabled || this.touch || (e.target instanceof Element && e.target.closest("button"))) {
                return
            }
            this.lock()
            if (e.button === 2) {
                this.setAim(true)
            } else if (e.button === 0) {
                this.press("fire", "mouse")
            }
        })
        window.addEventListener("mouseup", (e) => {
            if (e.button === 2) {
                this.setAim(false)
            } else if (e.button === 0) {
                this.release("fire", "mouse")
            }
        })
        window.addEventListener("contextmenu", (e) => {
            if (this.enabled) {
                e.preventDefault()
            }
        })
        window.addEventListener("wheel", (e) => {
            if (this.enabled && Math.abs(e.deltaY) > 3) {
                this.wheel = Math.sign(e.deltaY)
            }
        }, {passive: true})
    }

    // ホイールでの持ち替え。今の枠が分からないと決められないので、向きだけ覚えておく。
    private wheel = 0

    private bindButton(button: HTMLElement, action: Action) {
        let x = 0
        let y = 0
        button.addEventListener("pointerdown", (e) => {
            e.preventDefault()
            button.setPointerCapture(e.pointerId)
            button.classList.add("on")
            x = e.clientX
            y = e.clientY
            this.press(action, button.id)
        })
        // 撃つボタンは、押したまま動かして狙いも直せる。
        button.addEventListener("pointermove", (e) => {
            if (action === "fire" && button.hasPointerCapture(e.pointerId)) {
                this.look(e.clientX - x, e.clientY - y, FINGER)
                x = e.clientX
                y = e.clientY
            }
        })
        const up = () => {
            button.classList.remove("on")
            this.release(action, button.id)
        }
        button.addEventListener("pointerup", up)
        button.addEventListener("pointercancel", up)
    }

    // 触れた場所が中心になるスティック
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
            // 前へいっぱいに倒すと走る。
            this.stick.run = length > 1 && dy / length < -0.72
            stick.classList.toggle("run", this.stick.run)
            if (this.stick.run) {
                this.setCrouch(false)
            }
            if (length > 1) {
                dx /= length
                dy /= length
            }
            knob.style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`
            const dead = length < 0.14
            this.stick.x = dead ? 0 : dx
            this.stick.y = dead ? 0 : dy
        })
        const up = (e: PointerEvent) => {
            if (e.pointerId === pointer) {
                pointer = -1
                stick.hidden = true
                this.stick.x = this.stick.y = 0
                this.stick.run = false
            }
        }
        zone.addEventListener("pointerup", up)
        zone.addEventListener("pointercancel", up)
    }

    // 画面の右側をなぞって、視点を動かす。
    private bindLook() {
        const zone = $("look-zone")
        const points = new Map<number, [number, number]>()
        zone.addEventListener("pointerdown", (e) => {
            e.preventDefault()
            zone.setPointerCapture(e.pointerId)
            points.set(e.pointerId, [e.clientX, e.clientY])
        })
        zone.addEventListener("pointermove", (e) => {
            const last = points.get(e.pointerId)
            if (last) {
                this.look(e.clientX - last[0], e.clientY - last[1], FINGER)
                points.set(e.pointerId, [e.clientX, e.clientY])
            }
        })
        const up = (e: PointerEvent) => points.delete(e.pointerId)
        zone.addEventListener("pointerup", up)
        zone.addEventListener("pointercancel", up)
    }

    read(dt: number, current: { slot: number, filled: boolean[] }): Controls {
        if (!this.enabled) {
            return {...IDLE, yaw: this.yaw, pitch: this.pitch}
        }
        this.looked -= dt
        const axis = (plus: Action, minus: Action) => Number(this.isHeld(plus)) - Number(this.isHeld(minus))
        const turnX = axis("lookRight", "lookLeft")
        const turnY = axis("lookDown", "lookUp")
        if (turnX || turnY) {
            this.look(turnX * KEY_LOOK * dt, turnY * KEY_LOOK * 0.7 * dt, 1 / (settings.sensitivity + 1.5))
        }
        if (this.wheel) {
            for (let i = 1; i <= 2 && this.slot === null; i++) {
                const next = (current.slot + this.wheel * i + 3) % 3
                if (current.filled[next]) {
                    this.slot = next
                }
            }
            this.wheel = 0
        }
        const c: Controls = {
            forward: clamp(axis("up", "down") - this.stick.y, -1, 1),
            right: clamp(axis("right", "left") + this.stick.x, -1, 1),
            yaw: this.yaw,
            pitch: this.pitch,
            sprint: this.isHeld("sprint") || this.stick.run,
            jump: this.pressed.has("jump"),
            crouch: this.crouching,
            aim: this.aiming || this.isHeld("aim"),
            // 短く押しただけでも、必ず1発は撃つ。
            fire: this.isHeld("fire") || this.pressed.has("fire"),
            reload: this.pressed.has("reload"),
            slot: this.slot,
            use: this.pressed.has("use"),
            heal: this.pressed.has("heal"),
            grenade: this.pressed.has("grenade"),
        }
        this.pressed.clear()
        this.slot = null
        return c
    }
}
