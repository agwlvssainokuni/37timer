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

import {type Camera, Matrix4, Vector3} from "three"
import {clamp, DEG, forwardOf} from "./sim/math.ts"
import {LOCK_RANGE, type GameEvent, type World} from "./sim/world.ts"
import type {Unit} from "./sim/unit.ts"
import type {ViewMode} from "./render/view.ts"

const GREEN = "#86ffa9"
const RED = "#ff6450"
const AMBER = "#ffd166"
const FONT = `"SF Mono", ui-monospace, "Roboto Mono", Menlo, Consolas, monospace`

type Message = { text: string, color: string, until: number }

const MESSAGES: Partial<Record<GameEvent["type"], [string, string]>> = {
    hit: ["HIT", AMBER],
    destroyed: ["DESTROYED", GREEN],
    missed: ["MISSED", "#cfd8d2"],
    blocked: ["BLOCKED", RED],
    nolock: ["NO LOCK", AMBER],
}

// 計器や照準を、3D画面の上に重ねて描く。
export class Hud {
    private readonly canvas: HTMLCanvasElement
    private readonly ctx: CanvasRenderingContext2D
    private w = 0
    private h = 0
    private s = 1
    private readonly inset = {top: 0, right: 0, bottom: 0, left: 0}
    private message: Message | null = null
    private time = 0
    private color = GREEN
    private damage = 0

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas
        this.ctx = canvas.getContext("2d") as CanvasRenderingContext2D
        this.resize()
    }

    resize() {
        const ratio = Math.min(window.devicePixelRatio, 2)
        this.w = window.innerWidth
        this.h = window.innerHeight
        this.canvas.width = this.w * ratio
        this.canvas.height = this.h * ratio
        this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        this.s = clamp(Math.min(this.w / 820, this.h / 600), 0.72, 1.2)
        const style = getComputedStyle(document.documentElement)
        for (const side of ["top", "right", "bottom", "left"] as const) {
            this.inset[side] = Number.parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0
        }
    }

    handle(event: GameEvent) {
        const message = MESSAGES[event.type]
        if (message) {
            // 撃破の表示は、続けて起きた命中などで上書きしない。
            if (this.message?.text !== "DESTROYED" || this.time > this.message.until - 0.7 || event.type === "destroyed") {
                this.message = {text: message[0], color: message[1], until: this.time + 1.3}
            }
        } else if (event.type === "damage") {
            this.damage = event.amount > 5 ? 1 : Math.max(this.damage, 0.45)
        }
    }

    clear() {
        this.ctx.clearRect(0, 0, this.w, this.h)
        this.message = null
        this.damage = 0
    }

    draw(world: World, camera: Camera, mode: ViewMode, touch: boolean, dt: number) {
        const {ctx, w, h} = this
        this.time += dt
        ctx.clearRect(0, 0, w, h)
        this.damage = Math.max(0, this.damage - dt * 1.6)
        if (this.damage > 0) {
            const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.65)
            g.addColorStop(0, "rgb(255 40 20 / 0)")
            g.addColorStop(1, `rgb(255 40 20 / ${this.damage * 0.55})`)
            ctx.fillStyle = g
            ctx.fillRect(0, 0, w, h)
        }
        if (!world.player.alive) {
            return
        }
        const incoming = world.missiles.filter((m) => m.hostile && m.target)
        this.color = incoming.length > 0 && Math.floor(this.time * 6) % 2 === 0 ? RED : GREEN

        const center = this.project(world.player.pos.clone().addScaledVector(forwardOf(world.player.quat), 1500), camera)
        const cx = center?.x ?? w / 2
        const cy = center?.y ?? h / 2
        if (mode === "cockpit") {
            this.drawLadder(world, camera)
        }
        this.drawReticle(world, camera, cx, cy)
        for (const unit of world.hostiles) {
            this.drawUnit(world, unit, camera)
        }
        if (world.target) {
            this.drawArrow(world.target.pos, camera, 118 * this.s, GREEN)
        }
        for (const m of incoming) {
            this.drawArrow(m.pos, camera, 150 * this.s, RED, true)
        }
        this.drawGauges(world, touch)
        this.drawStatus(world, touch)
        this.drawRadar(world, touch)
        this.drawMessages(world, incoming.length > 0)
    }

    private project(pos: Vector3, camera: Camera) {
        const v = pos.clone().applyMatrix4(camera.matrixWorldInverse)
        if (v.z > -1) {
            return null
        }
        v.applyMatrix4(camera.projectionMatrix)
        return {x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h}
    }

    private text(text: string, x: number, y: number, size: number, align: CanvasTextAlign = "left", color = this.color) {
        const {ctx} = this
        ctx.font = `600 ${Math.max(10, size * this.s)}px ${FONT}`
        ctx.textAlign = align
        ctx.textBaseline = "middle"
        ctx.lineWidth = 3
        ctx.lineJoin = "round"
        ctx.strokeStyle = "rgb(0 18 10 / 0.5)"
        ctx.strokeText(text, x, y)
        ctx.fillStyle = color
        ctx.fillText(text, x, y)
    }

    private stroke(color: string, width: number, draw: (ctx: CanvasRenderingContext2D) => void) {
        const {ctx} = this
        ctx.beginPath()
        draw(ctx)
        ctx.lineWidth = width + 2
        ctx.strokeStyle = "rgb(0 18 10 / 0.35)"
        ctx.stroke()
        ctx.lineWidth = width
        ctx.strokeStyle = color
        ctx.stroke()
    }

    private drawReticle(world: World, camera: Camera, x: number, y: number) {
        const r = 13 * this.s
        this.stroke(this.color, 1.6, (c) => {
            c.arc(x, y, r, 0, Math.PI * 2)
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1]]) {
                c.moveTo(x + dx * r, y + dy * r)
                c.lineTo(x + dx * r * 2, y + dy * r * 2)
            }
        })
        // 機銃の見越し位置。照準を重ねて撃つと当たる。
        const lead = world.gunLead()
        const p = lead && this.project(lead, camera)
        if (p) {
            this.stroke(AMBER, 1.8, (c) => {
                c.arc(p.x, p.y, 9 * this.s, 0, Math.PI * 2)
                c.moveTo(p.x + 1.5, p.y)
                c.arc(p.x, p.y, 1.5, 0, Math.PI * 2)
            })
        }
    }

    private drawUnit(world: World, unit: Unit, camera: Camera) {
        const p = this.project(unit.pos, camera)
        if (!p || p.x < -40 || p.y < -40 || p.x > this.w + 40 || p.y > this.h + 40) {
            return
        }
        const selected = unit === world.target
        const dist = unit.pos.distanceTo(world.player.pos)
        if (!selected && dist > 9000) {
            return
        }
        const r = clamp(unit.radius * 900 / dist, 11, 46) * this.s
        const locked = selected && world.lock >= 1
        const color = locked ? RED : GREEN
        this.ctx.globalAlpha = selected ? 1 : 0.75
        this.stroke(color, selected ? 2.2 : 1.3, (c) => c.rect(p.x - r, p.y - r, r * 2, r * 2))
        if (selected) {
            const line = Math.max(r - 5, 8 * this.s)
            this.text(unit.label, p.x + r + 6, p.y - line, 13, "left", color)
            this.text(`${Math.round(dist)}`, p.x + r + 6, p.y + line, 13, "left", color)
            if (unit.hp < unit.spec.hp) {
                this.ctx.fillStyle = color
                this.ctx.fillRect(p.x - r, p.y + r + 4, r * 2 * unit.hp / unit.spec.hp, 3)
            }
            // 照準が目標に重なっていくロックオン表示
            if (world.lock > 0) {
                const k = 1 - world.lock
                const d = r * 1.5
                const x = p.x + (this.w / 2 - p.x) * k
                const y = p.y + (this.h / 2 - p.y) * k
                this.stroke(locked ? RED : AMBER, 2, (c) => {
                    c.moveTo(x, y - d)
                    c.lineTo(x + d, y)
                    c.lineTo(x, y + d)
                    c.lineTo(x - d, y)
                    c.closePath()
                })
            }
        } else if (dist < LOCK_RANGE) {
            this.text(`${Math.round(dist)}`, p.x, p.y + r + 9, 10, "center", color)
        }
        this.ctx.globalAlpha = 1
        if (world.specialTargets.includes(unit)) {
            this.stroke(AMBER, 1.8, (c) => c.arc(p.x, p.y, r * 1.25, 0, Math.PI * 2))
        }
    }

    // 画面の外にいる相手の方向を示す矢印。
    private drawArrow(pos: Vector3, camera: Camera, radius: number, color: string, always = false) {
        const p = this.project(pos, camera)
        if (!always && p && p.x > 20 && p.y > 20 && p.x < this.w - 20 && p.y < this.h - 20) {
            return
        }
        const v = pos.clone().applyMatrix4(camera.matrixWorldInverse)
        const a = Math.atan2(-v.y, v.x)
        const {ctx} = this
        ctx.save()
        ctx.translate(this.w / 2, this.h / 2)
        ctx.rotate(a)
        ctx.translate(radius, 0)
        ctx.beginPath()
        ctx.moveTo(16 * this.s, 0)
        ctx.lineTo(-4 * this.s, -9 * this.s)
        ctx.lineTo(0, 0)
        ctx.lineTo(-4 * this.s, 9 * this.s)
        ctx.closePath()
        ctx.fillStyle = color
        ctx.strokeStyle = "rgb(0 18 10 / 0.5)"
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fill()
        ctx.restore()
    }

    private drawLadder({player}: World, camera: Camera) {
        const f = forwardOf(player.quat)
        const heading = Math.atan2(f.x, -f.z)
        const point = (yaw: number, pitch: number) => this.project(new Vector3(
            Math.sin(heading + yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(heading + yaw) * Math.cos(pitch),
        ).multiplyScalar(2000).add(player.pos), camera)
        this.ctx.globalAlpha = 0.7
        for (let deg = -60; deg <= 60; deg += 10) {
            for (const side of [-1, 1]) {
                const a = point(side * 5 * DEG, deg * DEG)
                const b = point(side * (deg === 0 ? 22 : 11) * DEG, deg * DEG)
                if (a && b) {
                    this.stroke(this.color, 1.2, (c) => {
                        c.moveTo(a.x, a.y)
                        c.lineTo(b.x, b.y)
                    })
                    if (deg !== 0 && side === 1) {
                        this.text(String(deg), b.x + 16 * this.s, b.y, 10, "center")
                    }
                }
            }
        }
        this.ctx.globalAlpha = 1
    }

    private drawGauges({player, terrain}: World, touch: boolean) {
        const {s, w, h} = this
        const dx = Math.min(232 * s, w * 0.36)
        const y = h / 2 + (touch && w < h ? -20 : 0)
        const bw = 78 * s
        const bh = 25 * s
        for (const [x, label, value] of [
            [w / 2 - dx, "SPEED", Math.round(player.speed * 3.6)],
            [w / 2 + dx, "ALT", Math.round(player.pos.y)],
        ] as [number, string, number][]) {
            this.stroke(this.color, 1.4, (c) => c.rect(x - bw / 2, y - bh / 2, bw, bh))
            this.text(String(value), x + bw / 2 - 8 * s, y + 1, 17, "right")
            this.text(label, x - bw / 2, y - bh / 2 - 9 * s, 11)
        }
        // スロットル
        const gx = w / 2 - dx - bw / 2 - 9 * s
        this.stroke(this.color, 1.2, (c) => c.rect(gx, y - 40 * s, 4 * s, 80 * s))
        this.ctx.fillStyle = player.throttle > 0.55 ? AMBER : this.color
        this.ctx.fillRect(gx, y + 40 * s - 80 * s * player.throttle, 4 * s, 80 * s * player.throttle)

        const ground = player.pos.y - terrain.groundAt(player.pos.x, player.pos.z)
        if (ground < 120 && player.vel.y < -12 && Math.floor(this.time * 7) % 2 === 0) {
            this.text("PULL UP", w / 2, h / 2 + 64 * s, 22, "center", RED)
        } else if (player.stalling && Math.floor(this.time * 7) % 2 === 0) {
            this.text("STALL", w / 2, h / 2 + 64 * s, 22, "center", RED)
        }
    }

    private drawStatus(world: World, touch: boolean) {
        const {s, w, h, inset} = this
        const x = inset.left + 16
        let y = inset.top + 20
        const left = Math.max(0, Math.ceil(world.timeLeft))
        this.text(`TIME ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, x, y, 17, "left", left < 60 ? RED : this.color)
        y += 21 * s
        this.text(`SCORE ${String(world.score).padStart(5, "0")}`, x, y, 13)
        y += 18 * s
        this.text(`TARGET ${world.kills}/${world.mission.total}`, x, y, 13)

        // 武器と機体の状態。タッチ操作では右上、それ以外は右下。
        const rx = w - inset.right - 16
        let ry = touch ? inset.top + 66 : h - inset.bottom - 88 * s
        const rows: [string, number, boolean][] = [
            [`MSL ${String(world.missileAmmo).padStart(2, " ")}`, 1 - Math.min(...world.reload) / 2.2, world.missileAmmo > 0],
            [`SP ${String(world.specialAmmo).padStart(2, " ")}`, 1 - world.specialReload / 14, world.specialAmmo > 0],
        ]
        for (const [label, ready, left] of rows) {
            this.text(label, rx, ry, 16, "right", left ? this.color : RED)
            const bar = 74 * s
            this.ctx.fillStyle = "rgb(0 18 10 / 0.45)"
            this.ctx.fillRect(rx - bar, ry + 11 * s, bar, 3 * s)
            this.ctx.fillStyle = ready >= 1 ? this.color : AMBER
            this.ctx.fillRect(rx - bar, ry + 11 * s, bar * clamp(ready, 0, 1), 3 * s)
            ry += 29 * s
        }
        const {hp} = world.player
        this.text(`DAMAGE ${Math.round(100 - hp)}%`, rx, ry, 15, "right", hp > 60 ? this.color : hp > 30 ? AMBER : RED)
    }

    private drawRadar(world: World, touch: boolean) {
        const {ctx, s, h, inset} = this
        const r = touch ? clamp(Math.min(this.w, h) * 0.13, 42, 62) : 78 * s
        const x = inset.left + 16 + r
        const y = touch ? inset.top + 30 + 50 * s + r : h - inset.bottom - 16 - r
        const range = 7000
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fillStyle = "rgb(0 24 12 / 0.45)"
        ctx.fill()
        this.stroke(this.color, 1.3, (c) => {
            c.arc(x, y, r, 0, Math.PI * 2)
            c.moveTo(x + r / 2, y)
            c.arc(x, y, r / 2, 0, Math.PI * 2)
            c.moveTo(x, y)
            c.lineTo(x - r * 0.62, y - r * 0.78)
            c.moveTo(x, y)
            c.lineTo(x + r * 0.62, y - r * 0.78)
        })
        const {player} = world
        const f = forwardOf(player.quat)
        const turn = new Matrix4().makeRotationY(Math.atan2(f.x, -f.z))
        const plot = (pos: Vector3, draw: (x: number, y: number, inside: boolean) => void) => {
            const v = pos.clone().sub(player.pos).setY(0).applyMatrix4(turn)
            const d = Math.hypot(v.x, v.z)
            const k = r / Math.max(d, range)
            draw(x + v.x * k, y + v.z * k, d <= range)
        }
        for (const unit of world.hostiles) {
            plot(unit.pos, (px, py, inside) => {
                const selected = unit === world.target
                ctx.fillStyle = selected && Math.floor(this.time * 5) % 2 ? "#ffffff" : RED
                const size = (selected ? 3.4 : 2.5) * (inside ? 1 : 0.7)
                if (unit.spec.air) {
                    ctx.beginPath()
                    ctx.arc(px, py, size, 0, Math.PI * 2)
                    ctx.fill()
                } else {
                    ctx.fillRect(px - size, py - size, size * 2, size * 2)
                }
            })
        }
        ctx.fillStyle = "#ffffff"
        for (const m of world.missiles) {
            plot(m.pos, (px, py, inside) => inside && ctx.fillRect(px - 1, py - 1, 2, 2))
        }
        ctx.fillStyle = this.color
        ctx.beginPath()
        ctx.moveTo(x, y - 6)
        ctx.lineTo(x + 4, y + 4)
        ctx.lineTo(x - 4, y + 4)
        ctx.fill()
    }

    private drawMessages(world: World, alert: boolean) {
        const {w, h, s} = this
        if (alert) {
            this.text("MISSILE ALERT", w / 2, h / 2 + 92 * s, 21, "center", RED)
        }
        if (world.outside) {
            this.text("作戦空域から離れています", w / 2, h / 2 - 118 * s, 17, "center", AMBER)
        }
        if (this.message && this.time < this.message.until) {
            this.text(this.message.text, w / 2, h / 2 - 84 * s, 23, "center", this.message.color)
        }
    }
}
