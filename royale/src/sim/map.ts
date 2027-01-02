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

import {type BuildingKind, BLUEPRINTS, type Ornament, type Plan, type Solid} from "./buildings.ts"
import {clamp, distance, mix, type Point, seeded, type Vec} from "./math.ts"
import {CELLS, Nav} from "./nav.ts"
import {type Bush, type Pillar, Space} from "./space.ts"
import {type Flat, inland, type Leaf, leafPoint, MAP_HALF, noise, STEM_END, stemX, Terrain} from "./terrain.ts"

// 島の配置。毎回同じ島になる。

export type Place = Point & { name: string, r: number }
export type Site = { kind: BuildingKind, x0: number, z0: number, x1: number, z1: number, h: number }
export type Tree = { x: number, y: number, z: number, size: number, pine: boolean, turn: number }
export type Rock = { x: number, y: number, z: number, r: number, h: number, turn: number }

type Town = Place & { builds: [BuildingKind, number][] }

const town = (name: string, leaf: Leaf, u: number, v: number, r: number, ...builds: [BuildingKind, number][]): Town =>
    ({name, ...leafPoint(leaf, u, v), r, builds})

const TOWNS: Town[] = [
    town("みなと町", "ne", 248, 62, 82, ["yard", 1], ["warehouse", 2], ["house2", 2], ["house", 2], ["hut", 1]),
    town("餃子工場", "se", 244, -52, 80, ["factory", 1], ["warehouse", 1], ["house2", 2], ["house", 2], ["hut", 1]),
    town("四つ葉小学校", "sw", 244, 58, 80, ["school", 1], ["house2", 3], ["house", 3]),
    town("三つ葉村", "nw", 244, -56, 82, ["house", 4], ["house2", 2], ["warehouse", 1], ["hut", 2]),
    town("北の集落", "ne", 262, -92, 52, ["house2", 1], ["house", 2], ["hut", 1]),
    town("南の集落", "se", 262, 92, 52, ["house2", 1], ["house", 2], ["hut", 1]),
    town("船着き場", "sw", 262, -92, 50, ["yard", 1], ["house", 1], ["hut", 1]),
    town("焼き場", "nw", 262, 92, 52, ["warehouse", 1], ["house", 2], ["hut", 1]),
    {name: "見晴らしの丘", x: 0, z: 0, r: 30, builds: [["tower", 1], ["hut", 1]]},
    {name: "灯台岬", x: stemX(STEM_END - 14), z: STEM_END - 14, r: 12, builds: [["lighthouse", 1]]},
]

// 橋。葉と葉の間の海を渡る。経路探索の粗いマスに収まる位置に置く。
const BRIDGE = {half: 36, at: 252, width: 4, top: 1.7}

const rotate = ({w, d}: Plan, turn: number, x: number, z: number): [number, number] =>
    turn === 1 ? [d - z, x] : turn === 2 ? [w - x, d - z] : turn === 3 ? [z, w - x] : [x, z]
const rotateDirection = (turn: number, x: number, z: number): [number, number] =>
    turn === 1 ? [-z, x] : turn === 2 ? [-x, -z] : turn === 3 ? [z, -x] : [x, z]

export class GameMap {
    readonly terrain = new Terrain()
    readonly places: Place[] = TOWNS
    readonly sites: Site[] = []
    readonly solids: Solid[] = []
    readonly ornaments: Ornament[] = []
    readonly trees: Tree[] = []
    readonly rocks: Rock[] = []
    readonly bushes: Bush[] = []
    readonly hays: Pillar[] = []
    readonly roads: Point[][] = []
    // 1mごとの、道や庭の濃さ(0〜255)
    readonly paint = new Uint8Array(CELLS * CELLS)
    readonly loot: Vec[] = []
    readonly space: Space
    readonly nav: Nav
    private readonly random = seeded(3737)

    constructor() {
        const plans = this.placeBuildings()
        const ends = [-1, 1].flatMap((s): Flat[] => {
            const a = BRIDGE.half - 3
            const b = BRIDGE.half + 5
            const [x0, x1] = s < 0 ? [-b, -a] : [a, b]
            const h = BRIDGE.top - 0.05
            const [c0, c1] = [BRIDGE.at - 3, BRIDGE.at + 3]
            return [{x0, x1, z0: -c1, z1: -c0, h}, {x0: c0, x1: c1, z0: x0, z1: x1, h}, {x0: -c1, x1: -c0, z0: x0, z1: x1, h}]
        })
        this.terrain.flatten([...this.sites, ...ends])
        plans.forEach(({plan, turn}, i) => this.build(plan, turn, this.sites[i]))
        this.buildBridges()
        this.drawRoads()
        const pillars = this.plant()
        this.space = new Space(this.terrain, this.solids.filter((s) => !s.ghost), pillars, this.bushes)
        this.nav = new Nav(this.space)
        this.snapLoot()
    }

    private between(a: number, b: number) {
        return a + this.random() * (b - a)
    }

    private placeBuildings() {
        const plans: { plan: Plan, turn: number }[] = []
        let serial = 0
        for (const t of TOWNS) {
            for (const [kind, count] of t.builds) {
                for (let n = 0; n < count; n++) {
                    const plan = BLUEPRINTS[kind](serial++)
                    for (let tries = 0; tries < 400; tries++) {
                        const turn = Math.floor(this.random() * 4)
                        const [w, d] = turn % 2 ? [plan.d, plan.w] : [plan.w, plan.d]
                        const a = this.random() * Math.PI * 2
                        // 大きな建物は町の中央に、それ以外は周りに広げる。
                        const r = t.r * Math.sqrt(this.random()) * (plan.w > 15 ? 0.45 : 0.55 + tries / 800)
                        const x0 = Math.round(t.x + Math.cos(a) * r - w / 2)
                        const z0 = Math.round(t.z + Math.sin(a) * r - d / 2)
                        const site: Site = {kind, x0, z0, x1: x0 + w, z1: z0 + d, h: 0}
                        if (this.fits(site)) {
                            const c = {x: x0 + w / 2, z: z0 + d / 2}
                            site.h = Math.max(1.3, this.terrain.heightAt(c.x, c.z))
                            this.sites.push(site)
                            plans.push({plan, turn})
                            break
                        }
                    }
                }
            }
        }
        return plans
    }

    private fits({x0, z0, x1, z1, kind}: Site) {
        const shore = kind === "lighthouse" ? 3 : 13
        if ([[x0, z0], [x1, z0], [x0, z1], [x1, z1]].some(([x, z]) => inland(x, z) < shore)) {
            return false
        }
        return this.sites.every((s) => Math.max(s.x0 - x1, x0 - s.x1, s.z0 - z1, z0 - s.z1) >= 12)
    }

    private build(plan: Plan, turn: number, {x0, z0, h}: Site) {
        const base = h + 0.14
        const at = (x: number, z: number): [number, number] => {
            const [rx, rz] = rotate(plan, turn, x, z)
            return [x0 + rx, z0 + rz]
        }
        for (const s of plan.solids) {
            const [ax, az] = at(s.x0, s.z0)
            const [bx, bz] = at(s.x1, s.z1)
            const [ix, iz] = s.inner ? rotateDirection(turn, s.inner.x, s.inner.z) : [0, 0]
            this.solids.push({
                ...s,
                x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: s.y0 + base, y1: s.y1 + base, z0: Math.min(az, bz), z1: Math.max(az, bz),
                inner: s.inner && {color: s.inner.color, x: ix, z: iz},
            })
        }
        for (const o of plan.ornaments) {
            if (o.kind === "gable") {
                const [ax, az] = at(o.x0, o.z0)
                const [bx, bz] = at(o.x1, o.z1)
                this.ornaments.push({
                    ...o, x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz),
                    y: o.y + base, alongX: turn % 2 ? !o.alongX : o.alongX,
                })
                continue
            }
            const [x, z] = at(o.x, o.z)
            if (o.kind === "gyoza") {
                const [nx, nz] = rotateDirection(turn, o.nx, o.nz)
                this.ornaments.push({...o, x, z, y: o.y + base, nx, nz})
            } else {
                this.ornaments.push({...o, x, z, y: o.y + base})
            }
        }
        for (const c of plan.columns) {
            const [x, z] = at(c.x, c.z)
            this.towers.push({...c, x, z, y0: c.y0 + base, y1: c.y1 + base, kind: "tower"})
        }
        for (const p of plan.loot) {
            const [x, z] = at(p.x, p.z)
            this.loot.push({x, y: p.y + base, z})
        }
    }

    private readonly towers: Pillar[] = []

    private buildBridges() {
        const {half, at, width, top} = BRIDGE
        const wood = 0x8d6a45
        for (const [alongX, c] of [[true, -at], [false, at], [false, -at]] as const) {
            const put = (a0: number, a1: number, b0: number, b1: number, y0: number, y1: number, extra: Partial<Solid> = {}) => {
                const color = extra.deck ? 0xa07c52 : wood
                this.solids.push(alongX ?
                    {x0: a0, x1: a1, z0: c + b0, z1: c + b1, y0, y1, color, ...extra} :
                    {z0: a0, z1: a1, x0: c + b0, x1: c + b1, y0, y1, color, ...extra})
            }
            put(-half, half, -width / 2, width / 2, top - 0.25, top, {deck: true})
            for (const side of [-1, 1]) {
                const b = side * (width / 2 - 0.06)
                put(-half + 2, half - 2, b - 0.06, b + 0.06, top + 0.8, top + 0.92)
                put(-half + 2, half - 2, b - 0.04, b + 0.04, top + 0.35, top + 0.45, {ghost: true})
                for (let a = -half + 2; a <= half - 2; a += 4) {
                    put(a - 0.12, a + 0.12, b - 0.12, b + 0.12, top - 6, top + 1)
                }
            }
        }
    }

    private drawRoads() {
        const jitter = (p: Point): Point => ({x: p.x + this.between(-9, 9), z: p.z + this.between(-9, 9)})
        for (const leaf of ["ne", "se", "sw", "nw"] as const) {
            const fork = jitter(leafPoint(leaf, 150, 0))
            this.roads.push([{x: 0, z: 0}, jitter(leafPoint(leaf, 70, 0)), fork])
            const [main, sub] = TOWNS.filter((t) => t.builds.length > 2 || t.r > 40)
                .filter((t) => distance(t, leafPoint(leaf, 250, 0)) < 130)
            for (const t of [main, sub]) {
                this.roads.push([fork, jitter({x: mix(fork.x, t.x, 0.55), z: mix(fork.z, t.z, 0.55)}), t])
            }
        }
        // 橋のたもとと、両側の町をつなぐ。
        const {half, at} = BRIDGE
        for (const s of [-1, 1]) {
            for (const end of [{x: s * half, z: -at}, {x: at, z: s * half}, {x: -at, z: s * half}]) {
                const near = [...TOWNS].sort((a, b) => distance(a, end) - distance(b, end))[0]
                this.roads.push([end, near])
            }
        }
        const stem: Point[] = []
        for (let z = 0; z <= STEM_END - 16; z += 14) {
            stem.push({x: stemX(z), z})
        }
        this.roads.push(stem)

        const dab = (x0: number, z0: number, x1: number, z1: number, strength: (x: number, z: number) => number) => {
            for (let j = Math.max(0, Math.floor(z0 + MAP_HALF)); j < Math.min(CELLS, z1 + MAP_HALF); j++) {
                for (let i = Math.max(0, Math.floor(x0 + MAP_HALF)); i < Math.min(CELLS, x1 + MAP_HALF); i++) {
                    const at = j * CELLS + i
                    this.paint[at] = Math.max(this.paint[at], clamp(strength(i - MAP_HALF + 0.5, j - MAP_HALF + 0.5), 0, 1) * 255)
                }
            }
        }
        for (const road of this.roads) {
            for (let k = 1; k < road.length; k++) {
                const a = road[k - 1]
                const b = road[k]
                const len = distance(a, b) || 1
                dab(Math.min(a.x, b.x) - 5, Math.min(a.z, b.z) - 5, Math.max(a.x, b.x) + 5, Math.max(a.z, b.z) + 5, (x, z) => {
                    const t = clamp(((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len ** 2, 0, 1)
                    return 2.6 - Math.hypot(x - mix(a.x, b.x, t), z - mix(a.z, b.z, t)) + (noise(x / 3, z / 3, 5) - 0.5) * 1.4
                })
            }
        }
        for (const {x0, z0, x1, z1} of this.sites) {
            dab(x0 - 5, z0 - 5, x1 + 5, z1 + 5, (x, z) =>
                (3 - Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))) / 2.4 + (noise(x / 4, z / 4, 6) - 0.5))
        }
    }

    paintAt(x: number, z: number) {
        const i = Math.floor(x + MAP_HALF)
        const j = Math.floor(z + MAP_HALF)
        return i >= 0 && j >= 0 && i < CELLS && j < CELLS ? this.paint[j * CELLS + i] : 0
    }

    private clearOfSites(x: number, z: number, margin: number) {
        return this.sites.every((s) => Math.max(s.x0 - x, x - s.x1, s.z0 - z, z - s.z1) > margin)
    }

    private somewhere(shore: number, margin: number): Point | null {
        const p = {x: this.between(-370, 370), z: this.between(-370, STEM_END)}
        return inland(p.x, p.z) > shore && this.paintAt(p.x, p.z) === 0 && this.clearOfSites(p.x, p.z, margin) ? p : null
    }

    private plant() {
        const pillars: Pillar[] = [...this.towers]
        const ground = (x: number, z: number) => this.terrain.heightAt(x, z)
        const spaced = (p: Point, gap: number) => this.trees.every((t) => distance(t, p) > gap)
        for (let tries = 0; tries < 9000 && this.trees.length < 720; tries++) {
            const p = this.somewhere(9, 4)
            // 林と草原にむらを作る。
            if (!p || noise(p.x / 52, p.z / 52, 21) < 0.42 + this.random() * 0.3 || !spaced(p, 3)) {
                continue
            }
            const size = this.between(0.8, 1.35)
            const y = ground(p.x, p.z)
            this.trees.push({...p, y, size, pine: noise(p.x / 90, p.z / 90, 22) > 0.5, turn: this.random() * Math.PI * 2})
            pillars.push({...p, r: 0.24 * size, y0: y - 1, y1: y + 6 * size, kind: "tree"})
        }
        for (let tries = 0; tries < 2000 && this.rocks.length < 130; tries++) {
            const p = this.somewhere(4, 4)
            if (!p || !spaced(p, 2.5)) {
                continue
            }
            const r = this.between(0.6, 1.9)
            const h = r * this.between(0.75, 1.15)
            const y = ground(p.x, p.z)
            this.rocks.push({...p, y, r, h, turn: this.random() * Math.PI * 2})
            pillars.push({...p, r: r * 0.86, y0: y - 1, y1: y + h * 0.9, kind: "rock"})
        }
        for (let tries = 0; tries < 2000 && this.bushes.length < 260; tries++) {
            const p = this.somewhere(8, 1.5)
            if (p) {
                this.bushes.push({...p, y: ground(p.x, p.z), r: this.between(0.8, 1.5)})
            }
        }
        // 村の干し草と、草原の低い石垣
        for (const t of TOWNS) {
            for (let n = 0, tries = 0; n < (t.name === "三つ葉村" ? 14 : 4) && t.r > 40 && tries < 200; tries++) {
                const x = t.x + this.between(-t.r, t.r)
                const z = t.z + this.between(-t.r, t.r)
                if (inland(x, z) > 10 && this.clearOfSites(x, z, 3.5) && this.paintAt(x, z) < 60 && spaced({x, z}, 2)) {
                    const y = ground(x, z)
                    const hay: Pillar = {x, z, r: 0.85, y0: y - 0.5, y1: y + 1.35, kind: "hay"}
                    this.hays.push(hay)
                    pillars.push(hay)
                    n++
                }
            }
        }
        for (let n = 0, tries = 0; n < 46 && tries < 2000; tries++) {
            const p = this.somewhere(14, 5)
            if (!p || !spaced(p, 5)) {
                continue
            }
            const x = Math.round(p.x)
            const z = Math.round(p.z)
            const long = Math.round(this.between(3, 7))
            const along = this.random() < 0.5
            for (let k = 0; k < long; k++) {
                const cx = along ? x + k : x
                const cz = along ? z : z + k
                const y = ground(cx + 0.5, cz + 0.5)
                this.solids.push(along ?
                    {x0: cx, x1: cx + 1, z0: z - 0.2, z1: z + 0.2, y0: y - 1, y1: y + 1.05, color: 0x8b8a82} :
                    {x0: x - 0.2, x1: x + 0.2, z0: cz, z1: cz + 1, y0: y - 1, y1: y + 1.05, color: 0x8b8a82})
            }
            n++
        }
        return pillars
    }

    // 家具に埋もれないよう、1階の品物は歩ける場所に寄せる。
    private snapLoot() {
        for (const p of this.loot) {
            if (p.y - this.terrain.heightAt(p.x, p.z) < 1) {
                const free = this.nav.nearest(p, 2)
                if (free) {
                    p.x = free.x
                    p.z = free.z
                }
            }
        }
        for (let tries = 0, n = 0; n < 40 && tries < 2000; tries++) {
            const p = this.somewhere(10, 3)
            const free = p && this.nav.nearest(p, 1)
            if (free) {
                this.loot.push({...free, y: this.terrain.heightAt(free.x, free.z)})
                n++
            }
        }
    }
}
