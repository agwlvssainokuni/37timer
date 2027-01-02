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

import type {View} from "./render/view.ts"
import {HEALS, GUNS, nameOf} from "./sim/items.ts"
import type {GameMap} from "./sim/map.ts"
import {clamp, DEG, mix, type Point, wrap, yawTo} from "./sim/math.ts"
import {MAP_HALF} from "./sim/terrain.ts"
import type {GameEvent, World} from "./sim/world.ts"

const PAPER = "#f4f0e3"
const AMBER = "#f0a92e"
const RED = "#ff6f5b"
const ZONE = "#6fb8ff"
const SHADE = "rgb(21 24 15 / 0.58)"
const FONT = `system-ui, "Hiragino Sans", "BIZ UDPGothic", "Noto Sans JP", sans-serif`
const DIRECTIONS = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"]

// 照準・地図・方位など、3D画面の上に重ねて描くもの
export class Hud {
    // 島全体の地図を開いているか
    mapping = false
    private readonly canvas: HTMLCanvasElement
    private readonly ctx: CanvasRenderingContext2D
    private readonly map: GameMap
    private readonly picture: HTMLCanvasElement
    private w = 0
    private h = 0
    private s = 1
    private readonly inset = {top: 0, right: 0, bottom: 0, left: 0}
    private time = 0
    private hurt = 0
    private marker = {until: 0, color: PAPER, size: 1}
    private hits: { yaw: number, until: number }[] = []
    private shots: { x: number, z: number, until: number }[] = []
    private pickups: { text: string, until: number }[] = []

    constructor(canvas: HTMLCanvasElement, map: GameMap, land: View["land"]) {
        this.canvas = canvas
        this.map = map
        this.ctx = canvas.getContext("2d") as CanvasRenderingContext2D
        this.picture = drawPicture(map, land)
        this.resize()
    }

    resize() {
        const ratio = Math.min(window.devicePixelRatio, 2)
        this.w = window.innerWidth
        this.h = window.innerHeight
        this.canvas.width = this.w * ratio
        this.canvas.height = this.h * ratio
        this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        this.s = clamp(Math.min(this.w / 900, this.h / 640), 0.78, 1.25)
        const style = getComputedStyle(document.documentElement)
        for (const side of ["top", "right", "bottom", "left"] as const) {
            this.inset[side] = Number.parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0
        }
    }

    clear() {
        this.ctx.clearRect(0, 0, this.w, this.h)
        this.mapping = false
        this.hurt = 0
        this.marker.until = 0
        this.hits = []
        this.shots = []
        this.pickups = []
    }

    handle(event: GameEvent, {player}: World) {
        switch (event.type) {
            case "hit":
                if (event.target === player) {
                    this.hurt = Math.min(1, this.hurt + event.amount / 45)
                    if (event.by) {
                        this.hits.push({yaw: yawTo(player.pos, event.by.pos), until: this.time + 1.4})
                    }
                } else if (event.by === player) {
                    this.marker = {until: this.time + 0.22, color: event.part === "head" ? AMBER : PAPER, size: 1}
                }
                break
            case "kill":
                if (event.by === player) {
                    this.marker = {until: this.time + 0.45, color: RED, size: 1.5}
                }
                break
            case "shot":
                if (event.by !== player && Math.hypot(event.by.pos.x - player.pos.x, event.by.pos.z - player.pos.z) < 130) {
                    this.shots = [...this.shots.slice(-11), {x: event.by.pos.x, z: event.by.pos.z, until: this.time + 1.6}]
                }
                break
            case "pickup":
                if (event.by === player) {
                    this.pickups = [...this.pickups.slice(-3), {text: nameOf(event.goods), until: this.time + 2.6}]
                }
                break
        }
    }

    draw(world: World, view: View, touch: boolean, dt: number) {
        const {ctx, w, h} = this
        const {player} = world
        this.time += dt
        ctx.clearRect(0, 0, w, h)
        this.hurt = Math.max(0, this.hurt - dt * 1.3)
        const ground = player.mode === "ground"
        const spec = player.gun && GUNS[player.gun.id]
        if (ground && spec?.scope && player.aiming > 0.82) {
            this.drawScope()
        }
        if (player.alive) {
            const low = ground ? clamp((32 - player.hp) / 32, 0, 1) * (0.3 + Math.sin(this.time * 5) * 0.08) : 0
            this.edge("255 50 25", Math.max(this.hurt * 0.55, low))
            if (ground && world.zone.outside(player.pos)) {
                this.edge("60 130 255", 0.42)
            }
        }
        if (this.mapping) {
            this.drawMap(world)
            return
        }
        if (ground) {
            this.drawAim(world, view)
            this.drawHits(player.yaw)
            this.drawGrenades(world)
            this.drawAction(world)
        } else if (player.mode === "fall" || player.mode === "chute") {
            this.drawAltitude(world)
        }
        const portrait = w < h && w < 640
        this.drawCompass(world, portrait)
        this.drawCount(world)
        this.drawRadar(world, touch)
        this.drawPickups(touch)
    }

    // ---- 部品 ----

    private text(text: string, x: number, y: number, size: number, align: CanvasTextAlign = "left", color = PAPER, weight = 600) {
        const {ctx} = this
        ctx.font = `${weight} ${Math.max(10, size * this.s)}px ${FONT}`
        ctx.textAlign = align
        ctx.textBaseline = "middle"
        ctx.lineWidth = 3
        ctx.strokeStyle = "rgb(21 24 15 / 0.6)"
        ctx.lineJoin = "round"
        ctx.strokeText(text, x, y)
        ctx.fillStyle = color
        ctx.fillText(text, x, y)
    }

    private line(points: [number, number][], color: string, width: number) {
        const {ctx} = this
        ctx.beginPath()
        points.forEach(([x, y], i) => i % 2 ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.stroke()
    }

    private edge(rgb: string, alpha: number) {
        if (alpha <= 0.01) {
            return
        }
        const {ctx, w, h} = this
        const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.hypot(w, h) * 0.55)
        g.addColorStop(0, `rgb(${rgb} / 0)`)
        g.addColorStop(1, `rgb(${rgb} / ${alpha})`)
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
    }

    // ---- 照準 ----

    private drawScope() {
        const {ctx, w, h} = this
        const x = w / 2
        const y = h / 2
        const r = Math.min(w, h) * 0.44
        ctx.beginPath()
        ctx.rect(0, 0, w, h)
        ctx.arc(x, y, r, 0, Math.PI * 2, true)
        ctx.fillStyle = "#07080a"
        ctx.fill()
        const g = ctx.createRadialGradient(x, y, r * 0.86, x, y, r)
        g.addColorStop(0, "rgb(7 8 10 / 0)")
        g.addColorStop(1, "rgb(7 8 10 / 0.9)")
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
        const ink = "rgb(10 12 10 / 0.9)"
        this.line([[x - r, y], [x - r * 0.3, y], [x + r * 0.3, y], [x + r, y], [x, y + r * 0.3], [x, y + r]], ink, 3)
        this.line([[x - r * 0.3, y], [x + r * 0.3, y], [x, y - r], [x, y + r * 0.3]], ink, 1)
        // 弾の落下に合わせる目盛り
        for (let i = 1; i <= 4; i++) {
            const half = r * (0.045 - i * 0.006)
            this.line([[x - half, y + r * 0.07 * i], [x + half, y + r * 0.07 * i]], ink, 1)
        }
        ctx.fillStyle = RED
        ctx.beginPath()
        ctx.arc(x, y, 1.6, 0, Math.PI * 2)
        ctx.fill()
    }

    private drawAim({player}: World, view: View) {
        const {ctx, w, h} = this
        const x = w / 2
        const y = h / 2
        const gun = player.gun
        if (gun && !(GUNS[gun.id].scope && player.aiming > 0.5)) {
            const fade = clamp(1 - player.aiming * 1.6, 0, 1)
            if (fade > 0 && !player.sprinting) {
                const gap = 3 + Math.tan(player.spread * 0.8 * DEG) / Math.tan(view.camera.fov * DEG / 2) * h / 2
                const long = 8
                const lines: [number, number][] = [
                    [x - gap - long, y], [x - gap, y], [x + gap, y], [x + gap + long, y], [x, y + gap], [x, y + gap + long], [x, y - gap - long], [x, y - gap],
                ]
                ctx.globalAlpha = fade
                this.line(lines, "rgb(21 24 15 / 0.55)", 4)
                this.line(lines, PAPER, 2)
                ctx.globalAlpha = 1
            }
            if (gun.sight && player.aiming > 0.7) {
                ctx.fillStyle = "#ff3b26"
                ctx.beginPath()
                ctx.arc(x, y, 2.6, 0, Math.PI * 2)
                ctx.fill()
            }
        }
        if (!gun) {
            ctx.fillStyle = PAPER
            ctx.beginPath()
            ctx.arc(x, y, 2, 0, Math.PI * 2)
            ctx.fill()
        }
        const left = this.marker.until - this.time
        if (left > 0) {
            const a = 7 * this.marker.size
            const b = 15 * this.marker.size
            const cross: [number, number][] = []
            for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
                cross.push([x + i * a, y + j * a], [x + i * b, y + j * b])
            }
            this.line(cross, "rgb(21 24 15 / 0.6)", 5)
            this.line(cross, this.marker.color, 2.5)
        }
    }

    // 撃たれた方向
    private drawHits(yaw: number) {
        const {ctx, w, h} = this
        this.hits = this.hits.filter((m) => m.until > this.time)
        for (const hit of this.hits) {
            const a = -wrap(hit.yaw - yaw) - Math.PI / 2
            ctx.globalAlpha = clamp((hit.until - this.time) * 1.5, 0, 1)
            ctx.beginPath()
            ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.2, a - 0.24, a + 0.24)
            ctx.strokeStyle = RED
            ctx.lineWidth = 7
            ctx.stroke()
        }
        ctx.globalAlpha = 1
    }

    private drawGrenades({grenades, player}: World) {
        const {ctx, w, h} = this
        for (const g of grenades) {
            const d = Math.hypot(g.pos.x - player.pos.x, g.pos.z - player.pos.z)
            if (d > 13) {
                continue
            }
            const a = -wrap(yawTo(player.pos, g.pos) - player.yaw)
            const r = Math.min(w, h) * 0.27
            const x = w / 2 + Math.sin(a) * r
            const y = h / 2 - Math.cos(a) * r
            ctx.beginPath()
            ctx.arc(x, y, 17, 0, Math.PI * 2)
            ctx.fillStyle = Math.floor(this.time * 6) % 2 ? RED : "#b03a2a"
            ctx.fill()
            this.text("!", x, y + 1, 22, "center", PAPER, 800)
            this.text(`手りゅう弾 ${d.toFixed(0)}m`, x, y + 29, 12, "center")
        }
    }

    private drawAction({player}: World) {
        const {action} = player
        if (!action || action.kind === "swap" || action.kind === "throw") {
            return
        }
        const {ctx, w, h} = this
        const x = w / 2
        const y = h / 2 + Math.min(h * 0.17, 110)
        const t = 1 - action.left / action.total
        ctx.beginPath()
        ctx.arc(x, y, 17, 0, Math.PI * 2)
        ctx.strokeStyle = "rgb(21 24 15 / 0.6)"
        ctx.lineWidth = 6
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(x, y, 17, -Math.PI / 2, -Math.PI / 2 + t * Math.PI * 2)
        ctx.strokeStyle = AMBER
        ctx.lineWidth = 4
        ctx.stroke()
        this.text(Math.max(0, action.left).toFixed(1), x, y + 1, 12, "center")
        this.text(action.kind === "reload" ? "装填中" : `${HEALS[action.heal ?? "bandage"].name}を使用中`, x, y + 32, 12.5, "center")
    }

    private drawAltitude({player}: World) {
        const ground = Math.max(0, this.map.terrain.heightAt(player.pos.x, player.pos.z))
        const {w, h, s} = this
        const x = w / 2 + Math.min(w * 0.3, 210 * s)
        this.text("高さ", x, h * 0.45, 12)
        this.text(`${Math.max(0, player.pos.y - ground).toFixed(0)}m`, x, h * 0.45 + 24 * s, 24, "left", PAPER, 700)
        this.text("速さ", x, h * 0.45 + 52 * s, 12)
        this.text(`${Math.round(Math.hypot(player.vel.x, player.vel.y, player.vel.z) * 3.6)}km/h`, x, h * 0.45 + 72 * s, 16)
    }

    // ---- 方位・人数 ----

    private drawCompass({player, crates, zone}: World, portrait: boolean) {
        const {ctx, w, s, inset} = this
        const width = portrait ? w - 150 - inset.left - inset.right : Math.min(380 * s, w * 0.4)
        const cx = portrait ? w - inset.right - 14 - width / 2 : w / 2
        const y = inset.top + (portrait ? 74 : 20)
        const span = 130
        const heading = -player.yaw / DEG
        const place = (deg: number) => {
            const d = wrap((deg - heading) * DEG) / DEG
            return Math.abs(d) < span / 2 ? cx + d / span * width : null
        }
        ctx.fillStyle = SHADE
        ctx.fillRect(cx - width / 2, y - 12, width, 32)
        for (let deg = 0; deg < 360; deg += 15) {
            const x = place(deg)
            if (x === null) {
                continue
            }
            if (deg % 45 === 0) {
                this.text(DIRECTIONS[deg / 45], x, y + 1, deg % 90 ? 11 : 14, "center", deg === 0 ? AMBER : PAPER, 700)
            } else {
                this.line([[x, y - 3], [x, y + 4]], "rgb(244 240 227 / 0.6)", 1)
            }
        }
        const point = (p: Point, color: string) => {
            const x = place(-yawTo(player.pos, p) / DEG)
            if (x !== null) {
                ctx.fillStyle = color
                ctx.beginPath()
                ctx.moveTo(x, y + 11)
                ctx.lineTo(x - 5, y + 19)
                ctx.lineTo(x + 5, y + 19)
                ctx.fill()
            }
        }
        for (const c of crates) {
            if (c.age < 75) {
                point(c, RED)
            }
        }
        if (zone.toNext(player.pos) > 0) {
            point(zone.next, "#ffffff")
        }
        this.line([[cx, y - 12], [cx, y - 6]], AMBER, 2)
    }

    private drawCount(world: World) {
        const {ctx, w, inset} = this
        const right = w - inset.right - 68
        const y = inset.top + 31
        const cells: [string, string, string][] = [["撃破", String(world.player.kills), PAPER], ["残り", String(world.alive), AMBER]]
        cells.forEach(([label, value, color], i) => {
            const x = right - (1 - i) * 62 - 58
            ctx.fillStyle = SHADE
            ctx.fillRect(x, y - 19, 58, 38)
            ctx.font = `600 10px ${FONT}`
            ctx.textAlign = "left"
            ctx.textBaseline = "middle"
            ctx.fillStyle = "#cfcab8"
            ctx.fillText(label, x + 6, y + 1)
            ctx.font = `800 20px ${FONT}`
            ctx.textAlign = "right"
            ctx.fillStyle = color
            ctx.fillText(value, x + 53, y + 1)
        })
    }

    private drawPickups(touch: boolean) {
        const {h, inset} = this
        this.pickups = this.pickups.filter((p) => p.until > this.time)
        const x = inset.left + 18
        this.pickups.forEach((p, i) => {
            this.ctx.globalAlpha = clamp((p.until - this.time) * 2, 0, 1)
            const y = touch ? inset.top + 172 + i * 17 : h - inset.bottom - 28 - (this.pickups.length - 1 - i) * 20
            this.text(`＋ ${p.text}`, x, y, touch ? 12 : 13.5)
        })
        this.ctx.globalAlpha = 1
    }

    // ---- 地図 ----

    private drawRadar(world: World, touch: boolean) {
        const {ctx, w, h, inset} = this
        const size = touch ? 112 : 168 * this.s
        const x = touch ? inset.left + 10 : w - inset.right - size - 14
        const y = touch ? inset.top + 10 : h - inset.bottom - size - 14
        const range = world.player.mode === "ground" ? 105 : 250
        const {pos} = world.player
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y, size, size)
        ctx.clip()
        this.drawLand(world, x, y, size, pos.x - range, pos.z - range, range * 2)
        ctx.restore()
        ctx.strokeStyle = "rgb(244 240 227 / 0.7)"
        ctx.lineWidth = 1.5
        ctx.strokeRect(x, y, size, size)

        const {zone} = world
        const left = Math.max(0, Math.ceil(zone.left))
        const timer = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
        const label = zone.last ? "安全地帯なし" : zone.shrinking ? `縮小中 ${timer}` : `縮小まで ${timer}`
        const far = zone.toNext(pos)
        const ty = touch ? y + size + 12 : y - 13
        const tx = touch ? x : x + size
        const align = touch ? "left" : "right"
        this.text(label, tx, ty, 12.5, align, zone.shrinking ? AMBER : PAPER)
        if (far > 0 && world.player.mode === "ground") {
            this.text(`白い円まで ${Math.round(far)}m`, tx, touch ? ty + 16 : ty - 18, 12.5, align)
        }
    }

    private drawMap(world: World) {
        const {ctx, w, h, inset} = this
        ctx.fillStyle = "rgb(21 24 15 / 0.72)"
        ctx.fillRect(0, 0, w, h)
        const size = Math.min(w - 16, h - inset.top - inset.bottom - 16)
        const x = (w - size) / 2
        const y = (h - size) / 2
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y, size, size)
        ctx.clip()
        this.drawLand(world, x, y, size, -MAP_HALF, -MAP_HALF, MAP_HALF * 2)
        ctx.restore()
        for (const p of this.map.places) {
            this.text(p.name, x + (p.x + MAP_HALF) / (MAP_HALF * 2) * size, y + (p.z + MAP_HALF) / (MAP_HALF * 2) * size, 13, "center", PAPER, 700)
        }
    }

    // 世界の(wx, wz)からspan四方を、画面の(x, y)に描く。
    private drawLand(world: World, x: number, y: number, size: number, wx: number, wz: number, span: number) {
        const {ctx, picture} = this
        const {zone, player} = world
        const k = size / span
        const sx = (v: number) => x + (v - wx) * k
        const sy = (v: number) => y + (v - wz) * k
        const scale = picture.width / (MAP_HALF * 2)
        ctx.fillStyle = "#2c5a70"
        ctx.fillRect(x, y, size, size)
        ctx.drawImage(picture, (wx + MAP_HALF) * scale, (wz + MAP_HALF) * scale, span * scale, span * scale, x, y, size, size)

        ctx.beginPath()
        ctx.rect(x, y, size, size)
        ctx.arc(sx(zone.now.x), sy(zone.now.z), Math.max(0.1, zone.now.r * k), 0, Math.PI * 2, true)
        ctx.fillStyle = "rgb(40 90 220 / 0.34)"
        ctx.fill()
        const ring = (c: { x: number, z: number, r: number }, color: string, width: number) => {
            if (c.r > 0) {
                ctx.beginPath()
                ctx.arc(sx(c.x), sy(c.z), c.r * k, 0, Math.PI * 2)
                ctx.strokeStyle = color
                ctx.lineWidth = width
                ctx.stroke()
            }
        }
        ring(zone.now, ZONE, 2.5)
        ring(zone.next, "#ffffff", 2)

        if (!world.plane.gone && world.time < 24) {
            const [a, b] = world.planePath
            ctx.setLineDash([7, 5])
            this.line([[sx(a.x), sy(a.z)], [sx(b.x), sy(b.z)]], PAPER, 1.5)
            ctx.setLineDash([])
        }
        for (const c of world.crates) {
            ctx.fillStyle = RED
            ctx.strokeStyle = PAPER
            ctx.lineWidth = 1.5
            ctx.beginPath()
            ctx.rect(clamp(sx(c.x), x + 6, x + size - 6) - 4, clamp(sy(c.z), y + 6, y + size - 6) - 4, 8, 8)
            ctx.fill()
            ctx.stroke()
        }
        this.shots = this.shots.filter((m) => m.until > this.time)
        for (const shot of this.shots) {
            ctx.globalAlpha = clamp(shot.until - this.time, 0, 1)
            ctx.fillStyle = RED
            ctx.beginPath()
            ctx.arc(clamp(sx(shot.x), x + 4, x + size - 4), clamp(sy(shot.z), y + 4, y + size - 4), 3.5, 0, Math.PI * 2)
            ctx.fill()
        }
        ctx.globalAlpha = 1

        ctx.save()
        ctx.translate(sx(player.pos.x), sy(player.pos.z))
        ctx.rotate(-player.yaw)
        ctx.beginPath()
        ctx.moveTo(0, -8)
        ctx.lineTo(5.5, 6)
        ctx.lineTo(0, 3)
        ctx.lineTo(-5.5, 6)
        ctx.closePath()
        ctx.fillStyle = AMBER
        ctx.strokeStyle = "#15180f"
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fill()
        ctx.restore()
    }
}

// 地図の絵。地面の色に、海の深さ・起伏の陰影・建物を重ねる。
const drawPicture = ({terrain, sites}: GameMap, land: View["land"]) => {
    const {size} = land
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = size
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
    const image = ctx.createImageData(size, size)
    const step = MAP_HALF * 2 / size
    const SEA = [44, 90, 112]
    const SHALLOW = [96, 158, 166]
    for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
            const k = (j * size + i) * 4
            const x = (i + 0.5) * step - MAP_HALF
            const z = (j + 0.5) * step - MAP_HALF
            const h = terrain.heightAt(x, z)
            const shade = h > 0 ? clamp(1.04 + (h - terrain.heightAt(x - 3, z - 3)) * 0.13, 0.7, 1.35) : 1
            const depth = clamp(-h / 3.5, 0, 1)
            for (let c = 0; c < 3; c++) {
                image.data[k + c] = h < 0 ? mix(SHALLOW[c], SEA[c], depth) : land.data[k + c] * shade
            }
            image.data[k + 3] = 255
        }
    }
    ctx.putImageData(image, 0, 0)
    ctx.fillStyle = "#e9e3d3"
    ctx.strokeStyle = "#3b382f"
    for (const s of sites) {
        const box = [(s.x0 + MAP_HALF) / step, (s.z0 + MAP_HALF) / step, (s.x1 - s.x0) / step, (s.z1 - s.z0) / step] as const
        ctx.fillRect(...box)
        ctx.strokeRect(...box)
    }
    return canvas
}
