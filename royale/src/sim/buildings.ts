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

import type {Vec} from "./math.ts"

// 建物の設計図。壁や床はすべて直方体で、当たり判定と見た目の両方に使う。
// 経路探索が1mのマス目で済むよう、壁は整数の線に、出入口はマスの中央(.5)に置く。

export type Solid = {
    x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    color: number,
    // 部屋の内側を向く面だけ、別の色にする。
    inner?: { color: number, x: number, z: number },
    // 見た目だけで、ぶつからない。
    ghost?: boolean,
    // 当たり判定だけで、描かない。
    hidden?: boolean,
    // 橋の上のように、水の上でも歩ける床。
    deck?: boolean,
}

// 直方体では表せない飾り。
export type Ornament =
    { kind: "gable", x0: number, z0: number, x1: number, z1: number, y: number, h: number, alongX: boolean, color: number } |
    { kind: "cylinder", x: number, y: number, z: number, r: number, top: number, h: number, color: number } |
    { kind: "gyoza", x: number, y: number, z: number, nx: number, nz: number, size: number }

export type Column = { x: number, z: number, r: number, y0: number, y1: number }

type Opening = [at: number, kind: "door" | "window" | "wide" | "gate"]

const OPENINGS = {
    door: {half: 0.7, from: 0, to: 2.1},
    window: {half: 0.6, from: 1, to: 2.2},
    wide: {half: 1.2, from: 1, to: 2.2},
    gate: {half: 1.5, from: 0, to: 2.6},
}
const T = 0.12
const WALL = 2.8
export const STORY = 3
const STEPS = 12
const RUN = 1 / 3

const INNER = 0xcfc4ae
const WOOD = 0x8d6a45
const DARK = 0x4a3c30
const CONCRETE = 0x9a9a94

export class Plan {
    readonly solids: Solid[] = []
    readonly ornaments: Ornament[] = []
    readonly columns: Column[] = []
    readonly loot: Vec[] = []
    readonly w: number
    readonly d: number

    constructor(w: number, d: number) {
        this.w = w
        this.d = d
    }

    box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, extra: Partial<Solid> = {}) {
        this.solids.push({x0, y0, z0, x1, y1, z1, color, ...extra})
    }

    spot(...places: [x: number, z: number, y?: number][]) {
        for (const [x, z, y = 0] of places) {
            this.loot.push({x, y, z})
        }
    }

    foundation(color = CONCRETE) {
        this.box(-T, -1.8, -T, this.w + T, 0, this.d + T, color)
    }

    // 座標lineの線に沿った壁。alongXなら東西、そうでなければ南北に伸びる。insideは室内の向き(0なら間仕切り)。
    wall(alongX: boolean, line: number, from: number, to: number, y: number, openings: Opening[], color: number, inside: number, height = WALL, inner = INNER) {
        const a0 = alongX ? from - T : from + T
        const a1 = alongX ? to + T : to - T
        const extra = inside ? {inner: {color: inner, x: alongX ? 0 : inside, z: alongX ? inside : 0}} : {}
        const put = (p0: number, p1: number, y0: number, y1: number, c = color, half = T, more: Partial<Solid> = extra) => {
            if (p1 - p0 < 0.01 || y1 - y0 < 0.01) {
                return
            }
            if (alongX) {
                this.box(p0, y + y0, line - half, p1, y + y1, line + half, c, more)
            } else {
                this.box(line - half, y + y0, p0, line + half, y + y1, p1, c, more)
            }
        }
        let cursor = a0
        for (const [at, kind] of [...openings].sort((a, b) => a[0] - b[0])) {
            const {half, from: low, to: high} = OPENINGS[kind]
            put(cursor, at - half, 0, height)
            put(at - half, at + half, 0, low)
            put(at - half, at + half, high, height)
            if (low > 0) {
                put(at - half - 0.08, at + half + 0.08, low - 0.07, low, 0xe8e2d4, T + 0.06, {ghost: true})
            }
            cursor = at + half
        }
        put(cursor, a1, 0, height)
    }

    // 四方の壁。[北, 南, 西, 東]の順に開口部を渡す。
    shell(y: number, [north, south, west, east]: [Opening[], Opening[], Opening[], Opening[]], color: number, height = WALL, inner = INNER) {
        this.wall(true, 0, 0, this.w, y, north, color, 1, height, inner)
        this.wall(true, this.d, 0, this.w, y, south, color, -1, height, inner)
        this.wall(false, 0, 0, this.d, y, west, color, 1, height, inner)
        this.wall(false, this.w, 0, this.d, y, east, color, -1, height, inner)
    }

    // 上の階の床。holeは階段の吹き抜け。yは床の上面。
    slab(y: number, color: number, hole?: [x0: number, z0: number, x1: number, z1: number], rect: [number, number, number, number] = [-T, -T, this.w + T, this.d + T]) {
        const [x0, z0, x1, z1] = rect
        const low = y - 0.2
        if (!hole) {
            this.box(x0, low, z0, x1, y, z1, color)
            return
        }
        const [hx0, hz0, hx1, hz1] = hole
        const parts: [number, number, number, number][] = [[x0, z0, x1, hz0], [x0, hz1, x1, z1], [x0, hz0, hx0, hz1], [hx1, hz0, x1, hz1]]
        for (const [a, b, c, e] of parts) {
            if (c - a > 0.01 && e - b > 0.01) {
                this.box(a, low, b, c, y, e, color)
            }
        }
    }

    // (x, z)から向き(dx, dz)へ上る階段。幅は進行方向に直交する軸で side0〜side1。
    stairs(dx: number, dz: number, start: number, side0: number, side1: number, y: number, color = WOOD) {
        for (let i = 0; i < STEPS; i++) {
            const a = start + (dx + dz) * i * RUN
            const b = a + (dx + dz) * RUN
            const top = y + (i + 1) * STORY / STEPS
            const low = Math.max(y, top - 0.55)
            if (dx) {
                this.box(Math.min(a, b), low, side0, Math.max(a, b), top, side1, color)
            } else {
                this.box(side0, low, Math.min(a, b), side1, top, Math.max(a, b), color)
            }
        }
    }

    parapet(y: number, color: number, height = 0.7) {
        this.shell(y, [[], [], [], []], color, height, color)
    }

    // 切妻屋根。当たり判定は、段になった見えない直方体で代用する。
    gable(y: number, color: number, pitch = 0.5) {
        const alongX = this.w >= this.d
        const half = (alongX ? this.d : this.w) / 2 + 0.45
        const h = half * pitch
        const x0 = alongX ? -0.45 : this.w / 2 - half
        const x1 = alongX ? this.w + 0.45 : this.w / 2 + half
        const z0 = alongX ? this.d / 2 - half : -0.45
        const z1 = alongX ? this.d / 2 + half : this.d + 0.45
        this.ornaments.push({kind: "gable", x0, z0, x1, z1, y, h, alongX, color})
        const n = Math.ceil(h / 0.4)
        for (let i = 0; i < n; i++) {
            const inset = half * (i + 0.5) / n
            const low = y + i * h / n
            if (alongX) {
                this.box(x0, low, z0 + inset, x1, low + h / n, z1 - inset, color, {hidden: true})
            } else {
                this.box(x0 + inset, low, z0, x1 - inset, low + h / n, z1, color, {hidden: true})
            }
        }
    }

    table(x: number, z: number, w = 1.4, d = 0.8, y = 0) {
        this.box(x, y + 0.66, z, x + w, y + 0.74, z + d, WOOD)
        this.box(x + 0.12, y, z + 0.12, x + w - 0.12, y + 0.66, z + d - 0.12, DARK)
    }

    shelf(x: number, z: number, w: number, d: number, y = 0, h = 1.8) {
        this.box(x, y, z, x + w, y + h, z + d, 0x7a5c3e)
    }

    bed(x: number, z: number, y = 0, color = 0x6f8fb0) {
        this.box(x, y, z, x + 1.1, y + 0.32, z + 2, DARK)
        this.box(x + 0.04, y + 0.32, z + 0.04, x + 1.06, y + 0.5, z + 1.96, color)
        this.box(x + 0.2, y + 0.5, z + 0.1, x + 0.9, y + 0.6, z + 0.5, 0xf0ece2, {ghost: true})
    }

    crate(x: number, z: number, size = 1.1, y = 0, color = 0xa9834f) {
        this.box(x, y, z, x + size, y + size, z + size, color)
        this.box(x - 0.03, y + size * 0.42, z - 0.03, x + size + 0.03, y + size * 0.58, z + size + 0.03, DARK, {ghost: true})
    }
}

const WALLS = [0xe3d9c3, 0xd8c3a0, 0xc9d3d6, 0xe6c9b4, 0xbfcbb2]
const ROOFS = [0xa4523f, 0x5c6b7a, 0x7c5a44, 0x4f6b58]

const hut = (v: number) => {
    const p = new Plan(5, 5)
    p.foundation()
    p.shell(0, [[[2.5, "window"]], [[2.5, "door"]], [], [[2.5, "window"]]], [0x9c7b55, 0x8a7360][v % 2])
    p.slab(STORY, INNER)
    p.gable(STORY, ROOFS[v % 4], 0.6)
    p.shelf(0.2, 0.2, 1.3, 0.5)
    p.crate(3.7, 3.6, 0.9)
    p.spot([2.5, 2.5], [1.5, 3.5])
    return p
}

const house = (v: number) => {
    const p = new Plan(9, 7)
    p.foundation()
    p.shell(0, [
        [[2.5, "wide"], [7.5, "window"]], [[2.5, "door"], [5, "window"]],
        [[3.5, "window"]], [[2.5, "window"], [5.5, v % 2 ? "door" : "window"]],
    ], WALLS[v % 5])
    p.wall(false, 6, 0, 7, 0, [[4.5, "door"]], INNER, 0)
    p.slab(STORY, INNER)
    p.gable(STORY, ROOFS[v % 4])
    p.table(0.5, 1.2)
    p.shelf(4.2, 0.2, 1.6, 0.5)
    p.bed(7.7, 0.3)
    p.shelf(6.2, 6.3, 1.5, 0.5, 0, 1)
    p.spot([3.5, 2.5], [1.5, 4.5], [7.5, 3.5])
    return p
}

const house2 = (v: number) => {
    const p = new Plan(10, 8)
    const wall = WALLS[(v + 2) % 5]
    p.foundation()
    p.shell(0, [
        [[3.5, "door"], [8, "wide"]], [[5.5, "door"], [8.5, "window"]],
        [[1.5, "window"]], [[2.5, "window"], [5.5, "window"]],
    ], wall)
    p.wall(false, 6, 0, 8, 0, [[2.5, "door"]], INNER, 0)
    p.stairs(0, -1, 6.6, 0.14, 1.5, 0)
    p.slab(STORY, 0xa98d68, [-0.12, 2.6, 1.6, 7.88])
    // 2階
    p.shell(STORY, [
        [[2.5, "window"], [7.5, "wide"]], [[4, "wide"], [8.5, "window"]],
        [[4.5, "window"]], [[2, "window"], [6, "wide"]],
    ], wall)
    p.box(1.6, STORY, 3.6, 1.72, STORY + 0.95, 7.88, WOOD)
    p.wall(true, 4, 5, 10, STORY, [[6.5, "door"]], INNER, 0)
    p.wall(false, 5, 0, 4, STORY, [], INNER, 0)
    p.slab(STORY * 2, CONCRETE)
    p.parapet(STORY * 2, wall)
    p.table(7.2, 5.6, 1.6, 1)
    p.shelf(2.2, 7.3, 1.8, 0.5)
    p.shelf(9.3, 0.3, 0.5, 1.6)
    p.bed(8.7, 0.3, STORY, 0xb0736f)
    p.bed(8.7, 5.7, STORY)
    p.shelf(3, 0.2, 1.6, 0.5, STORY, 1)
    p.spot([3.5, 3.5], [8.5, 3.5], [7.5, 1.5], [7.5, 2.5, STORY], [5.5, 6.5, STORY], [3.5, 2.5, STORY])
    return p
}

const school = () => {
    const p = new Plan(32, 12)
    const wall = 0xdcd6c6
    const rooms = [[0, 8], [8, 14], [18, 24], [24, 32]]
    p.foundation()
    for (let f = 0; f < 2; f++) {
        const y = f * STORY
        const front: Opening[] = rooms.flatMap(([a, b]): Opening[] => [[a + 2, "wide"], [b - 2, "wide"]])
        front.push([16, f ? "wide" : "gate"])
        p.shell(y, [
            [[8.5, "window"], [12.5, f ? "window" : "door"], [16.5, "window"], [19.5, "window"], [25.5, f ? "window" : "door"]],
            front, [[2.2, "window"], [7.5, "wide"]], [[2.2, "window"], [7.5, "wide"]],
        ], wall)
        p.wall(true, 3, 0, 14, y, [[6.5, "door"], [11.5, "door"]], INNER, 0)
        p.wall(true, 3, 18, 32, y, [[20.5, "door"], [26.5, "door"]], INNER, 0)
        for (const x of [8, 14, 18, 24]) {
            p.wall(false, x, 3, 12, y, [], INNER, 0)
        }
        for (const [a, b] of rooms) {
            p.box(a + 0.4, y + 0.9, 3.12, a + 3.4, y + 2, 3.2, 0x2f5545, {ghost: true})
            for (let x = a + 1.6; x < b - 1.4; x += 2.3) {
                for (const z of [6, 8.2]) {
                    p.box(x, y, z, x + 0.9, y + 0.72, z + 0.6, 0xb08a5c)
                }
            }
        }
        p.spot([1.5, 4.5, y], [4.5, 10.5, y], [10.5, 10.5, y], [22.5, 4.5, y], [20.5, 10.5, y], [30.5, 10.5, y], [28.5, 4.5, y], [16.5, 7.5, y])
    }
    // 1階から2階へ2か所、2階から屋上へ1か所。
    p.stairs(1, 0, 1, 0.14, 1.45, 0, CONCRETE)
    p.stairs(-1, 0, 31, 0.14, 1.45, 0, CONCRETE)
    p.stairs(1, 0, 20, 0.14, 1.45, STORY, CONCRETE)
    p.slab(STORY, CONCRETE, [0.9, -0.12, 5, 1.5], [-T, -T, 16, 12 + T])
    p.slab(STORY, CONCRETE, [27, -0.12, 31.1, 1.5], [16, -T, 32 + T, 12 + T])
    p.slab(STORY * 2, CONCRETE, [19.9, -0.12, 24, 1.5])
    for (const [a, b, y] of [[1, 4.6, STORY], [27.4, 31, STORY], [20, 23.6, STORY * 2]]) {
        p.box(a, y, 1.5, b, y + 0.95, 1.58, 0x6f7a80)
    }
    p.parapet(STORY * 2, wall, 0.95)
    p.box(14, STORY * 2, 5, 18, STORY * 2 + 2.4, 9, wall)
    p.spot([8.5, 6.5, STORY * 2], [26.5, 6.5, STORY * 2])
    return p
}

const warehouse = (v: number) => {
    const p = new Plan(18, 12)
    const wall = [0x8fa3ad, 0x9c5a48, 0xa8a48c][v % 3]
    p.foundation()
    p.shell(0, [[[5, "wide"], [13, "wide"]], [[9.5, "door"], [14, "wide"]], [[6, "gate"]], [[6, "gate"]]], wall, 4.6, 0xb5b1a5)
    p.slab(4.8, 0x8b8d8a)
    p.gable(4.8, 0x6b7780, 0.28)
    for (const [x, z, y] of [[1, 0.6, 0], [2.3, 0.7, 0], [1.6, 0.7, 1.1], [8, 1, 0], [8, 2.2, 0], [13.6, 9.6, 0], [14.9, 9.4, 0], [14.2, 9.6, 1.1], [5, 9.4, 0], [11.4, 4.3, 0]]) {
        p.crate(x, z, 1.1, y)
    }
    p.shelf(4, 0.3, 3.2, 0.8, 0, 2.2)
    p.shelf(11, 0.3, 4, 0.8, 0, 2.2)
    p.spot([4.5, 3.5], [10.5, 2.5], [15.5, 3.5], [3.5, 9.5], [11.5, 9.5])
    return p
}

const factory = () => {
    const p = new Plan(28, 18)
    const wall = 0xd9cdb4
    p.foundation()
    p.shell(0, [
        [[4, "wide"], [24, "wide"]], [[7, "gate"], [14, "wide"], [21, "gate"]],
        [[9, "gate"]], [[12.5, "door"], [5, "wide"]],
    ], wall, 6.2, 0xc9c6bb)
    p.slab(6.4, 0x8b8d8a)
    p.parapet(6.4, 0xb5483a, 1.1)
    // 中2階
    p.stairs(1, 0, 2, 5.1, 6.5, 0, 0x6f7a80)
    p.slab(STORY, 0x7f868a, undefined, [0.12, 0.12, 27.88, 5])
    p.box(0.12, STORY, 4.92, 5.9, STORY + 1, 5, 0xd9a441)
    p.box(7.4, STORY, 4.92, 27.88, STORY + 1, 5, 0xd9a441)
    p.slab(STORY, 0x7f868a, undefined, [6, 5, 7.4, 6.5])
    for (const x of [9, 15, 21]) {
        p.box(x, 0, 4.6, x + 0.3, STORY - 0.2, 4.9, 0x6f7a80)
    }
    // 餃子を運ぶコンベヤーと、焼き釜
    p.box(9, 0, 9, 24, 0.85, 10.2, 0x5b6468)
    for (let x = 9.6; x < 24; x += 1.5) {
        p.ornaments.push({kind: "gyoza", x, y: 1.02, z: 9.6, nx: 0, nz: 0, size: 0.34})
    }
    for (const x of [10, 15, 20]) {
        p.box(x, 0, 13, x + 2.4, 2.1, 15, 0x8a3b30)
        p.ornaments.push({kind: "cylinder", x: x + 1.2, y: 2.1, z: 14, r: 0.5, top: 0.3, h: 1.4, color: 0x5b6468})
    }
    p.crate(1, 15.8)
    p.crate(2.3, 15.9)
    p.crate(25.6, 1.4, 1.1, STORY)
    p.ornaments.push({kind: "gyoza", x: 14, y: 5.1, z: 18.4, nx: 0, nz: 1, size: 2.6})
    p.columns.push({x: 30.5, z: 4, r: 1.1, y0: -1.8, y1: 17})
    p.ornaments.push({kind: "cylinder", x: 30.5, y: -1.8, z: 4, r: 1.1, top: 0.85, h: 18.8, color: 0xb5483a})
    p.spot([4.5, 12.5], [6.5, 7.5], [12.5, 11.5], [18.5, 7.5], [25.5, 15.5], [26.5, 7.5], [13.5, 16.5],
        [3.5, 2.5, STORY], [12.5, 2.5, STORY], [20.5, 2.5, STORY], [16.5, 9.5, 6.4])
    return p
}

const container = (p: Plan, x: number, z: number, color: number, open: boolean, y = 0) => {
    const h = 2.6
    p.box(x, y, z, x + 6, y + 0.1, z + 0.1 + 2.5, 0x3f4448)
    p.box(x, y + 0.1, z, x + 6, y + h, z + 0.1, color)
    p.box(x, y + 0.1, z + 2.5, x + 6, y + h, z + 2.6, color)
    p.box(x, y + h - 0.1, z + 0.1, x + 6, y + h, z + 2.5, color)
    p.box(x, y + 0.1, z + 0.1, x + 0.1, y + h - 0.1, z + 2.5, color)
    if (!open) {
        p.box(x + 5.9, y + 0.1, z + 0.1, x + 6, y + h - 0.1, z + 2.5, color)
    }
    for (let i = 0.6; i < 6; i += 0.9) {
        p.box(x + i, y + 0.1, z - 0.04, x + i + 0.25, y + h, z + 2.64, color, {ghost: true})
    }
}

const yard = () => {
    const p = new Plan(26, 20)
    const colors = [0xb5483a, 0x2f6c8f, 0x4f8a5b, 0xd08a35, 0x7a7f86]
    container(p, 1, 2, colors[0], true)
    container(p, 1, 9, colors[1], false)
    container(p, 1, 14, colors[2], true)
    container(p, 10, 2, colors[3], false)
    container(p, 10, 2, colors[4], true, 2.6)
    container(p, 10, 8, colors[2], true)
    container(p, 11, 15, colors[0], false)
    container(p, 19, 4, colors[1], true)
    container(p, 19, 11, colors[3], false)
    p.crate(8, 5)
    p.crate(17.5, 9.4)
    p.crate(8.6, 2.5, 1.1)
    p.crate(8.3, 15, 1.1)
    p.spot([4.5, 3.5], [4.5, 15.5], [13.5, 9.5], [22.5, 5.5], [8.5, 11.5], [17.5, 17.5])
    return p
}

const tower = () => {
    const p = new Plan(6, 6)
    p.foundation()
    for (const [x, z] of [[0, 0], [5.7, 0], [0, 5.7], [5.7, 5.7]]) {
        p.box(x, 0, z, x + 0.3, STORY * 3, z + 0.3, 0x5d4a37)
    }
    p.stairs(1, 0, 1, 0.3, 1.6, 0)
    p.slab(STORY, WOOD, [0.9, 0.2, 5, 1.7], [0, 0, 6, 6])
    p.stairs(-1, 0, 5, 4.4, 5.7, STORY)
    p.slab(STORY * 2, WOOD, [1, 4.3, 5.1, 5.8], [0, 0, 6, 6])
    for (const y of [STORY, STORY * 2]) {
        p.box(0, y, -0.06, 6, y + 0.95, 0.06, WOOD)
        p.box(0, y, 5.94, 6, y + 0.95, 6.06, WOOD)
        p.box(-0.06, y, 0.06, 0.06, y + 0.95, 5.94, WOOD)
        p.box(5.94, y, 0.06, 6.06, y + 0.95, 5.94, WOOD)
    }
    p.slab(STORY * 3 + 0.2, ROOFS[0], undefined, [-0.6, -0.6, 6.6, 6.6])
    p.spot([2.5, 3.5, STORY], [3.5, 2.5, STORY * 2])
    return p
}

const lighthouse = () => {
    const p = new Plan(7, 7)
    p.foundation()
    p.columns.push({x: 3.5, z: 3.5, r: 2.2, y0: 0, y1: 19})
    const bands = [0xf1ece0, 0xb5483a, 0xf1ece0, 0xb5483a]
    bands.forEach((color, i) => p.ornaments.push({
        kind: "cylinder", x: 3.5, y: i * 4, z: 3.5, r: 2.2 - i * 0.18, top: 2.02 - i * 0.18, h: 4, color,
    }))
    p.ornaments.push(
        {kind: "cylinder", x: 3.5, y: 16, z: 3.5, r: 2, top: 2, h: 0.3, color: 0x4d565c},
        {kind: "cylinder", x: 3.5, y: 16.3, z: 3.5, r: 1, top: 1, h: 1.7, color: 0xffe9a8},
        {kind: "cylinder", x: 3.5, y: 18, z: 3.5, r: 1.4, top: 0.1, h: 1.1, color: 0xb5483a},
    )
    p.spot([0.5, 0.5], [6.5, 6.5])
    return p
}

export const BLUEPRINTS = {hut, house, house2, school, warehouse, factory, yard, tower, lighthouse}
export type BuildingKind = keyof typeof BLUEPRINTS
