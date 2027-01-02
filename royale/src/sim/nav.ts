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

import type {Point} from "./math.ts"
import type {Space} from "./space.ts"
import {MAP_HALF} from "./terrain.ts"

// 敵の移動経路。遠い道のりは8mの粗いマスで、近くは1mのマスで探す。

export const CELLS = MAP_HALF * 2
const BLOCKED = 1
const EDGE_X = 2
const EDGE_Z = 4
const RADIUS = 0.34
// この高さ(m)までの段差は、歩いて越えられる。
export const STEP = 0.55
const COARSE = 8
const WIDE = CELLS / COARSE
const LIMIT = 2600

const cellOf = (v: number) => Math.floor(v + MAP_HALF)
const centerOf = (i: number) => i - MAP_HALF + 0.5

// 小さい順に取り出せる待ち行列
class Heap {
    private readonly keys: number[] = []
    private readonly values: number[] = []

    get size() {
        return this.keys.length
    }

    push(key: number, value: number) {
        const {keys, values} = this
        let i = keys.length
        while (i > 0) {
            const up = (i - 1) >> 1
            if (keys[up] <= key) {
                break
            }
            keys[i] = keys[up]
            values[i] = values[up]
            i = up
        }
        keys[i] = key
        values[i] = value
    }

    pop() {
        const {keys, values} = this
        const top = values[0]
        const key = keys.pop() as number
        const value = values.pop() as number
        const n = keys.length
        if (n > 0) {
            let i = 0
            for (;;) {
                let c = i * 2 + 1
                if (c >= n) {
                    break
                }
                if (c + 1 < n && keys[c + 1] < keys[c]) {
                    c++
                }
                if (keys[c] >= key) {
                    break
                }
                keys[i] = keys[c]
                values[i] = values[c]
                i = c
            }
            keys[i] = key
            values[i] = value
        }
        return top
    }
}

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

export class Nav {
    private readonly flags = new Uint8Array(CELLS * CELLS)
    private readonly open = new Float32Array(WIDE * WIDE)
    private readonly cost = new Float32Array(CELLS * CELLS)
    private readonly parent = new Int32Array(CELLS * CELLS)
    private readonly visited = new Uint32Array(CELLS * CELLS)
    private search = 0

    constructor({terrain, boxes, pillars}: Space) {
        const {flags} = this
        const ground = new Float32Array(CELLS * CELLS)
        for (let j = 0; j < CELLS; j++) {
            for (let i = 0; i < CELLS; i++) {
                const h = terrain.heightAt(centerOf(i), centerOf(j))
                ground[j * CELLS + i] = h
                flags[j * CELLS + i] = h < -0.8 ? BLOCKED : 0
            }
        }
        const each = (x0: number, z0: number, x1: number, z1: number, f: (at: number, x: number, z: number) => void) => {
            for (let j = Math.max(0, cellOf(z0) - 1); j <= Math.min(CELLS - 1, cellOf(z1) + 1); j++) {
                for (let i = Math.max(0, cellOf(x0) - 1); i <= Math.min(CELLS - 1, cellOf(x1) + 1); i++) {
                    f(j * CELLS + i, centerOf(i), centerOf(j))
                }
            }
        }
        for (const b of boxes) {
            if (b.deck) {
                each(b.x0, b.z0, b.x1, b.z1, (at, x, z) => {
                    if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) {
                        flags[at] = 0
                        ground[at] = b.y1
                    }
                })
            }
        }
        for (const b of boxes) {
            const x0 = b.x0 - RADIUS
            const x1 = b.x1 + RADIUS
            const z0 = b.z0 - RADIUS
            const z1 = b.z1 + RADIUS
            each(x0, z0, x1, z1, (at, x, z) => {
                if (b.y1 <= ground[at] + STEP + 0.1 || b.y0 >= ground[at] + 1.7) {
                    return
                }
                const inX = x > x0 && x < x1
                const inZ = z > z0 && z < z1
                if (inX && inZ) {
                    flags[at] |= BLOCKED
                }
                if (inZ && x < x1 && x + 1 > x0) {
                    flags[at] |= EDGE_X
                }
                if (inX && z < z1 && z + 1 > z0) {
                    flags[at] |= EDGE_Z
                }
            })
        }
        for (const {x, z, r, y0, y1} of pillars) {
            each(x - r, z - r, x + r, z + r, (at, cx, cz) => {
                if (y1 > ground[at] + STEP && y0 < ground[at] + 1.7 && Math.hypot(cx - x, cz - z) < r + RADIUS) {
                    flags[at] |= BLOCKED
                }
            })
        }
        for (let at = 0; at < flags.length; at++) {
            if (!(flags[at] & BLOCKED)) {
                this.open[Math.floor(Math.floor(at / CELLS) / COARSE) * WIDE + Math.floor(at % CELLS / COARSE)] += 1 / COARSE ** 2
            }
        }
    }

    free(x: number, z: number) {
        const i = cellOf(x)
        const j = cellOf(z)
        return i >= 0 && j >= 0 && i < CELLS && j < CELLS && !(this.flags[j * CELLS + i] & BLOCKED)
    }

    // いちばん近い、歩けるマスの中央。
    nearest({x, z}: Point, reach = 8): Point | null {
        const i = cellOf(x)
        const j = cellOf(z)
        let best: Point | null = null
        let shortest = Infinity
        for (let r = 0; r <= reach; r++) {
            for (let dj = -r; dj <= r; dj++) {
                for (let di = -r; di <= r; di += Math.abs(dj) === r ? 1 : Math.max(1, r * 2)) {
                    const p = {x: centerOf(i + di), z: centerOf(j + dj)}
                    const d = Math.hypot(p.x - x, p.z - z)
                    if (d < shortest && this.free(p.x, p.z)) {
                        best = p
                        shortest = d
                    }
                }
            }
            if (best && shortest <= r) {
                break
            }
        }
        return best
    }

    // 隣のマスへ移れるか。
    private passable(i: number, j: number, di: number, dj: number): boolean {
        const ni = i + di
        const nj = j + dj
        if (ni < 0 || nj < 0 || ni >= CELLS || nj >= CELLS || this.flags[nj * CELLS + ni] & BLOCKED) {
            return false
        }
        if (di && dj) {
            // 角をすり抜けないよう、両側とも通れるときだけ斜めに進む。
            return this.passable(i, j, di, 0) && this.passable(i, j, 0, dj) && this.passable(i + di, j, 0, dj) && this.passable(i, j + dj, di, 0)
        }
        return di ?
            !(this.flags[j * CELLS + Math.min(i, ni)] & EDGE_X) :
            !(this.flags[Math.min(j, nj) * CELLS + i] & EDGE_Z)
    }

    // aからbへ、まっすぐ歩けるか。
    straight(a: Point, b: Point) {
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.3)
        let i = cellOf(a.x)
        let j = cellOf(a.z)
        for (let k = 1; k <= n; k++) {
            const ni = cellOf(a.x + (b.x - a.x) * k / n)
            const nj = cellOf(a.z + (b.z - a.z) * k / n)
            if ((ni !== i || nj !== j) && !this.passable(i, j, ni - i, nj - j)) {
                return false
            }
            i = ni
            j = nj
        }
        return true
    }

    // 目的地までの曲がり角の列。届かないときは、近づけるところまで。
    path(from: Point, to: Point): Point[] {
        const far = Math.hypot(to.x - from.x, to.z - from.z)
        if (far < 90 && this.straight(from, to)) {
            return [to]
        }
        const goal = far > 44 ? this.waypoint(from, to) : to
        return this.fine(from, goal)
    }

    private fine(from: Point, to: Point): Point[] {
        const start = this.nearest(from, 3)
        const end = this.nearest(to, 6)
        if (!start || !end) {
            return []
        }
        const id = ++this.search
        const {cost, parent, visited} = this
        const ei = cellOf(end.x)
        const ej = cellOf(end.z)
        const guess = (i: number, j: number) => {
            const a = Math.abs(i - ei)
            const b = Math.abs(j - ej)
            return Math.max(a, b) + Math.min(a, b) * 0.414
        }
        const first = cellOf(start.z) * CELLS + cellOf(start.x)
        const last = ej * CELLS + ei
        const queue = new Heap()
        queue.push(0, first)
        cost[first] = 0
        parent[first] = -1
        visited[first] = id
        let closest = first
        let remaining = guess(cellOf(start.x), cellOf(start.z))
        for (let n = 0; queue.size > 0 && n < LIMIT; n++) {
            const at = queue.pop()
            const i = at % CELLS
            const j = (at - i) / CELLS
            const left = guess(i, j)
            if (left < remaining) {
                remaining = left
                closest = at
            }
            if (at === last) {
                break
            }
            for (const [di, dj] of AROUND) {
                if (!this.passable(i, j, di, dj)) {
                    continue
                }
                const next = (j + dj) * CELLS + i + di
                const c = cost[at] + (di && dj ? 1.414 : 1)
                if (visited[next] !== id || c < cost[next] - 1e-4) {
                    visited[next] = id
                    cost[next] = c
                    parent[next] = at
                    queue.push(c + guess(i + di, j + dj) * 1.3, next)
                }
            }
        }
        const cells: Point[] = []
        for (let at = closest; at >= 0; at = parent[at]) {
            cells.push({x: centerOf(at % CELLS), z: centerOf(Math.floor(at / CELLS))})
        }
        cells.reverse()
        return this.smooth(cells)
    }

    // まっすぐ歩ける区間をまとめる。
    private smooth(cells: Point[]) {
        const out: Point[] = []
        let k = 0
        while (k < cells.length - 1) {
            let n = Math.min(cells.length - 1, k + 24)
            while (n > k + 1 && !this.straight(cells[k], cells[n])) {
                n--
            }
            out.push(cells[n])
            k = n
        }
        return out.length > 0 ? out : cells
    }

    // 粗いマスで道筋を決め、30mほど先の通過点を返す。
    private waypoint(from: Point, to: Point): Point {
        const at = (p: Point) => Math.min(WIDE - 1, Math.max(0, Math.floor((p.z + MAP_HALF) / COARSE))) * WIDE
            + Math.min(WIDE - 1, Math.max(0, Math.floor((p.x + MAP_HALF) / COARSE)))
        const first = at(from)
        const last = at(to)
        const cost = new Float32Array(WIDE * WIDE).fill(Infinity)
        const parent = new Int32Array(WIDE * WIDE).fill(-1)
        const queue = new Heap()
        const guess = (k: number) => Math.hypot(k % WIDE - last % WIDE, Math.floor(k / WIDE) - Math.floor(last / WIDE))
        cost[first] = 0
        queue.push(0, first)
        let closest = first
        while (queue.size > 0) {
            const k = queue.pop()
            if (guess(k) < guess(closest)) {
                closest = k
            }
            if (k === last) {
                break
            }
            const i = k % WIDE
            const j = (k - i) / WIDE
            for (const [di, dj] of AROUND) {
                const ni = i + di
                const nj = j + dj
                const next = nj * WIDE + ni
                if (ni < 0 || nj < 0 || ni >= WIDE || nj >= WIDE || this.open[next] < 0.34) {
                    continue
                }
                if (di && dj && (this.open[j * WIDE + ni] < 0.34 || this.open[nj * WIDE + i] < 0.34)) {
                    continue
                }
                const c = cost[k] + (di && dj ? 1.414 : 1) * (1 + (1 - this.open[next]) * 2)
                if (c < cost[next] - 1e-4) {
                    cost[next] = c
                    parent[next] = k
                    queue.push(c + guess(next), next)
                }
            }
        }
        const chain: number[] = []
        for (let k = closest; k >= 0; k = parent[k]) {
            chain.push(k)
        }
        chain.reverse()
        const k = chain[Math.min(4, chain.length - 1)]
        if (k === last) {
            return to
        }
        const center = {x: (k % WIDE + 0.5) * COARSE - MAP_HALF, z: (Math.floor(k / WIDE) + 0.5) * COARSE - MAP_HALF}
        return this.nearest(center, 5) ?? center
    }
}
