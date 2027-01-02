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

import type {Column, Solid} from "./buildings.ts"
import {clamp, mix, type Vec} from "./math.ts"
import {MAP_HALF, type Terrain} from "./terrain.ts"

// 建物や木との当たり判定。8mごとのマスに分けて、近くの物だけを調べる。

export type Pillar = Column & { kind: "tree" | "rock" | "hay" | "tower" }
export type Bush = { x: number, y: number, z: number, r: number }
export type Surface = "wall" | "wood" | "rock" | "ground" | "water"
export type Hit = { t: number, nx: number, ny: number, nz: number, surface: Surface }

const SIZE = 8
const N = MAP_HALF * 2 / SIZE
// 足の引っかかりを防ぐ、床の判定の余裕
const FOOT = 0.2

type Cell = { boxes: number[], pillars: number[], bushes: number[] }

export class Space {
    readonly terrain: Terrain
    readonly boxes: Solid[]
    readonly pillars: Pillar[]
    readonly bushes: Bush[]
    private readonly cells: Cell[] = Array.from({length: N * N}, () => ({boxes: [], pillars: [], bushes: []}))
    private readonly stamps: Uint32Array
    private stamp = 0

    constructor(terrain: Terrain, boxes: Solid[], pillars: Pillar[], bushes: Bush[]) {
        this.terrain = terrain
        this.boxes = boxes
        this.pillars = pillars
        this.bushes = bushes
        this.stamps = new Uint32Array(boxes.length)
        boxes.forEach((b, i) => this.cover(b.x0, b.z0, b.x1, b.z1, (c) => c.boxes.push(i)))
        pillars.forEach(({x, z, r}, i) => this.cover(x - r, z - r, x + r, z + r, (c) => c.pillars.push(i)))
        bushes.forEach(({x, z, r}, i) => this.cover(x - r, z - r, x + r, z + r, (c) => c.bushes.push(i)))
    }

    private cover(x0: number, z0: number, x1: number, z1: number, add: (cell: Cell) => void) {
        const index = (v: number) => clamp(Math.floor((v + MAP_HALF) / SIZE), 0, N - 1)
        for (let j = index(z0 - 0.5); j <= index(z1 + 0.5); j++) {
            for (let i = index(x0 - 0.5); i <= index(x1 + 0.5); i++) {
                add(this.cells[j * N + i])
            }
        }
    }

    private cellAt(x: number, z: number): Cell | undefined {
        const i = Math.floor((x + MAP_HALF) / SIZE)
        const j = Math.floor((z + MAP_HALF) / SIZE)
        return i >= 0 && j >= 0 && i < N && j < N ? this.cells[j * N + i] : undefined
    }

    // 高さlimit以下で、いちばん高い足場。
    floorAt(x: number, z: number, limit: number) {
        let best = this.terrain.heightAt(x, z)
        const cell = this.cellAt(x, z)
        if (!cell) {
            return best
        }
        for (const i of cell.boxes) {
            const b = this.boxes[i]
            if (b.y1 <= limit && b.y1 > best && x > b.x0 - FOOT && x < b.x1 + FOOT && z > b.z0 - FOOT && z < b.z1 + FOOT) {
                best = b.y1
            }
        }
        for (const i of cell.pillars) {
            const p = this.pillars[i]
            if (p.y1 <= limit && p.y1 > best && Math.hypot(x - p.x, z - p.z) < p.r + FOOT) {
                best = p.y1
            }
        }
        return best
    }

    // 高さyより上で、いちばん低い天井。
    ceilingAt(x: number, z: number, y: number) {
        let best = Infinity
        for (const i of this.cellAt(x, z)?.boxes ?? []) {
            const b = this.boxes[i]
            if (b.y0 >= y && b.y0 < best && x > b.x0 - FOOT && x < b.x1 + FOOT && z > b.z0 - FOOT && z < b.z1 + FOOT) {
                best = b.y0
            }
        }
        return best
    }

    // 高さlow〜highの円柱を、壁の外へ押し出す。ぶつかっていたらtrue。
    push(p: { x: number, z: number }, r: number, low: number, high: number) {
        const cell = this.cellAt(p.x, p.z)
        let touched = false
        if (!cell) {
            return touched
        }
        for (const i of cell.boxes) {
            const b = this.boxes[i]
            if (b.y1 <= low || b.y0 >= high) {
                continue
            }
            const dx = p.x - clamp(p.x, b.x0, b.x1)
            const dz = p.z - clamp(p.z, b.z0, b.z1)
            const d = Math.hypot(dx, dz)
            if (d >= r) {
                continue
            }
            touched = true
            if (d > 1e-6) {
                p.x += dx / d * (r - d)
                p.z += dz / d * (r - d)
                continue
            }
            // 中に入り込んだときは、いちばん近い面から出す。
            const sides = [p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z]
            const nearest = sides.indexOf(Math.min(...sides))
            if (nearest === 0) {
                p.x = b.x0 - r
            } else if (nearest === 1) {
                p.x = b.x1 + r
            } else if (nearest === 2) {
                p.z = b.z0 - r
            } else {
                p.z = b.z1 + r
            }
        }
        for (const i of cell.pillars) {
            const c = this.pillars[i]
            if (c.y1 <= low || c.y0 >= high) {
                continue
            }
            const dx = p.x - c.x
            const dz = p.z - c.z
            const d = Math.hypot(dx, dz) || 1e-6
            if (d < c.r + r) {
                touched = true
                p.x = c.x + dx / d * (c.r + r)
                p.z = c.z + dz / d * (c.r + r)
            }
        }
        return touched
    }

    // 線分a-bが最初に当たる場所。sightなら、視線をさえぎる茂みも調べる。
    cast(a: Vec, b: Vec, sight = false): Hit | null {
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dz = b.z - a.z
        let best = this.castTerrain(a, dx, dy, dz)
        let limit = best?.t ?? 1
        const stamp = ++this.stamp

        // 線分が通るマスを、手前から順にたどる。
        let i = Math.floor((a.x + MAP_HALF) / SIZE)
        let j = Math.floor((a.z + MAP_HALF) / SIZE)
        const si = Math.sign(dx)
        const sj = Math.sign(dz)
        const edge = (v: number, k: number, s: number, d: number) =>
            d === 0 ? Infinity : ((k + (s > 0 ? 1 : 0)) * SIZE - MAP_HALF - v) / d
        let ti = edge(a.x, i, si, dx)
        let tj = edge(a.z, j, sj, dz)
        const stepI = dx === 0 ? Infinity : SIZE / Math.abs(dx)
        const stepJ = dz === 0 ? Infinity : SIZE / Math.abs(dz)
        for (let enter = 0; enter <= limit;) {
            const cell = i >= 0 && j >= 0 && i < N && j < N ? this.cells[j * N + i] : null
            if (cell) {
                for (const k of cell.boxes) {
                    if (this.stamps[k] === stamp) {
                        continue
                    }
                    this.stamps[k] = stamp
                    const hit = castBox(this.boxes[k], a, dx, dy, dz, limit)
                    if (hit) {
                        best = hit
                        limit = hit.t
                    }
                }
                for (const k of cell.pillars) {
                    const hit = castPillar(this.pillars[k], a, dx, dy, dz, limit)
                    if (hit) {
                        best = hit
                        limit = hit.t
                    }
                }
                if (sight) {
                    for (const k of cell.bushes) {
                        const {x, y, z, r} = this.bushes[k]
                        const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
                        // 茂みの中にいる人からは、外が見える。
                        if (Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < r * 0.85 && a.y + dy * t < y + r * 1.25 && Math.hypot(a.x - x, a.z - z) > r) {
                            return {t, nx: 0, ny: 1, nz: 0, surface: "wood"}
                        }
                    }
                }
            }
            if (ti < tj) {
                enter = ti
                ti += stepI
                i += si
            } else {
                enter = tj
                tj += stepJ
                j += sj
            }
        }
        return best
    }

    private castTerrain(a: Vec, dx: number, dy: number, dz: number): Hit | null {
        const {terrain} = this
        // 島の上空を飛ぶだけなら調べない。
        if (Math.min(a.y, a.y + dy) > 60) {
            return null
        }
        const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2.2))
        const height = (t: number) => Math.max(0, terrain.heightAt(a.x + dx * t, a.z + dz * t))
        let before = 0
        for (let k = 1; k <= n; k++) {
            const t = k / n
            if (a.y + dy * t < height(t)) {
                let low = before
                let high = t
                for (let m = 0; m < 6; m++) {
                    const mid = (low + high) / 2
                    if (a.y + dy * mid < height(mid)) {
                        high = mid
                    } else {
                        low = mid
                    }
                }
                const x = a.x + dx * high
                const z = a.z + dz * high
                return {t: high, nx: 0, ny: 1, nz: 0, surface: terrain.heightAt(x, z) < 0 ? "water" : "ground"}
            }
            before = t
        }
        return null
    }

    visible(a: Vec, b: Vec) {
        return !this.cast(a, b, true)
    }
}

const castBox = (b: Solid, a: Vec, dx: number, dy: number, dz: number, limit: number): Hit | null => {
    let near = 0
    let far = limit
    let axis = -1
    const from = [a.x, a.y, a.z]
    const dir = [dx, dy, dz]
    const low = [b.x0, b.y0, b.z0]
    const high = [b.x1, b.y1, b.z1]
    for (let k = 0; k < 3; k++) {
        if (Math.abs(dir[k]) < 1e-9) {
            if (from[k] < low[k] || from[k] > high[k]) {
                return null
            }
            continue
        }
        const t0 = (low[k] - from[k]) / dir[k]
        const t1 = (high[k] - from[k]) / dir[k]
        const enter = Math.min(t0, t1)
        if (enter > near) {
            near = enter
            axis = k
        }
        far = Math.min(far, Math.max(t0, t1))
        if (near > far) {
            return null
        }
    }
    if (axis < 0) {
        return null
    }
    const n = [0, 0, 0]
    n[axis] = -Math.sign(dir[axis])
    return {t: near, nx: n[0], ny: n[1], nz: n[2], surface: "wall"}
}

const castPillar = (c: Pillar, a: Vec, dx: number, dy: number, dz: number, limit: number): Hit | null => {
    const ox = a.x - c.x
    const oz = a.z - c.z
    const A = dx * dx + dz * dz
    const B = ox * dx + oz * dz
    const C = ox * ox + oz * oz - c.r * c.r
    const surface = c.kind === "rock" || c.kind === "tower" ? "rock" : "wood"
    if (A > 1e-9) {
        const disc = B * B - A * C
        if (disc < 0) {
            return null
        }
        const t = (-B - Math.sqrt(disc)) / A
        const y = a.y + dy * t
        if (t > 0 && t < limit && y > c.y0 && y < c.y1) {
            return {t, nx: (ox + dx * t) / c.r, ny: 0, nz: (oz + dz * t) / c.r, surface}
        }
    }
    // 上の面
    const top = (c.y1 - a.y) / (dy || -1e-9)
    if (dy < 0 && top > 0 && top < limit && Math.hypot(mix(a.x, a.x + dx, top) - c.x, mix(a.z, a.z + dz, top) - c.z) < c.r) {
        return {t: top, nx: 0, ny: 1, nz: 0, surface}
    }
    return null
}
