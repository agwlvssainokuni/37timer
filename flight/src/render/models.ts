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

import {
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    CircleGeometry,
    Color,
    ConeGeometry,
    CylinderGeometry,
    LatheGeometry,
    Matrix4,
    SphereGeometry,
    Vector2,
    Vector3,
} from "three"
import {DEG} from "../sim/math.ts"
import {GYOZA_COUNT, PLATE_RADIUS} from "../sim/fortress.ts"

// 画像やモデルデータを使わず、すべての形をコードで組み立てる。

type Paint = number | ((p: Vector3) => number)
// [前後位置, 半幅, 半高, 中心の高さ]
type Section = [number, number, number, number]
type Outline = [number, number][]

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    new Matrix4().makeRotationY(ry)
        .multiply(new Matrix4().makeRotationX(rx))
        .multiply(new Matrix4().makeRotationZ(rz))
        .setPosition(x, y, z)

class Builder {
    private readonly positions: number[] = []
    private readonly normals: number[] = []
    private readonly colors: number[] = []

    add(source: BufferGeometry, paint: Paint, matrix?: Matrix4) {
        const g = source.index ? source.toNonIndexed() : source.clone()
        if (matrix) {
            g.applyMatrix4(matrix)
        }
        const p = g.getAttribute("position")
        const n = g.getAttribute("normal")
        const color = new Color()
        const center = new Vector3()
        for (let i = 0; i < p.count; i += 3) {
            center.set(0, 0, 0)
            for (let k = 0; k < 3; k++) {
                center.add(new Vector3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)))
            }
            color.set(typeof paint === "number" ? paint : paint(center.divideScalar(3)))
            for (let k = 0; k < 3; k++) {
                this.positions.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k))
                this.normals.push(n.getX(i + k), n.getY(i + k), n.getZ(i + k))
                this.colors.push(color.r, color.g, color.b)
            }
        }
        g.dispose()
        source.dispose()
        return this
    }

    box(w: number, h: number, d: number, paint: Paint, matrix?: Matrix4) {
        return this.add(new BoxGeometry(w, h, d), paint, matrix)
    }

    cylinder(top: number, bottom: number, h: number, paint: Paint, matrix?: Matrix4, segments = 12) {
        return this.add(new CylinderGeometry(top, bottom, h, segments), paint, matrix)
    }

    // 断面をつないだ胴体。
    loft(sections: Section[], paint: Paint, squareness = 2.4) {
        const SIDES = 16
        const positions: number[] = []
        const index: number[] = []
        for (const [z, w, h, y] of sections) {
            for (let i = 0; i < SIDES; i++) {
                const a = i / SIDES * Math.PI * 2
                const c = Math.cos(a)
                const s = Math.sin(a)
                positions.push(
                    Math.sign(c) * Math.abs(c) ** (2 / squareness) * w,
                    Math.sign(s) * Math.abs(s) ** (2 / squareness) * h + y,
                    z,
                )
            }
        }
        for (let j = 0; j < sections.length - 1; j++) {
            for (let i = 0; i < SIDES; i++) {
                const a = j * SIDES + i
                const b = j * SIDES + (i + 1) % SIDES
                index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES)
            }
        }
        // 後端のふた
        const last = (sections.length - 1) * SIDES
        for (let i = 1; i < SIDES - 1; i++) {
            index.push(last, last + i + 1, last + i)
        }
        const g = new BufferGeometry()
        g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
        g.setIndex(index)
        // 左右対称の形なので、面の向きは法線の向きで確かめてそろえる。
        g.computeVertexNormals()
        return this.add(g, paint)
    }

    // 翼などの薄い板。輪郭は [横, 前後] で、根元(横が最小)ほど厚い。
    slab(outline: Outline, thickness: number, paint: Paint, matrix?: Matrix4, mirror = true) {
        const span = Math.max(...outline.map(([x]) => x))
        const root = Math.min(...outline.map(([x]) => x))
        const half = (x: number) => thickness / 2 * (1 - 0.8 * (x - root) / (span - root || 1))
        for (const side of mirror ? [1, -1] : [1]) {
            const positions: number[] = []
            const tri = (...points: [number, number, number][]) => {
                // 裏返した側は頂点の順序も逆にする。
                for (const [x, y, z] of side === 1 ? points : points.toReversed()) {
                    positions.push(x * side, y, z)
                }
            }
            const top = outline.map(([x, z]): [number, number, number] => [x, half(x), z])
            const bottom = outline.map(([x, z]): [number, number, number] => [x, -half(x), z])
            for (let i = 1; i < outline.length - 1; i++) {
                tri(top[0], top[i + 1], top[i])
                tri(bottom[0], bottom[i], bottom[i + 1])
            }
            for (let i = 0; i < outline.length; i++) {
                const j = (i + 1) % outline.length
                tri(top[i], top[j], bottom[i])
                tri(bottom[i], top[j], bottom[j])
            }
            const g = new BufferGeometry()
            g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
            g.computeVertexNormals()
            const m = matrix?.clone()
            if (m && side === -1) {
                const flip = new Matrix4().makeScale(-1, 1, 1)
                m.premultiply(flip).multiply(flip)
            }
            this.add(g, paint, m)
        }
        return this
    }

    build(scale = 1) {
        const g = new BufferGeometry()
        g.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3))
        g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3))
        g.setAttribute("color", new BufferAttribute(new Float32Array(this.colors), 3))
        g.scale(scale, scale, scale)
        return g
    }
}

// 垂直尾翼など、[高さ, 前後] の輪郭を立てる行列。
const upright = (x: number, y: number, cant: number) => at(x, y, 0, 0, 0, Math.PI / 2 - cant)

export const JET_SCALE = 1.7

export const playerJet = () => {
    const body = 0x8b98a5
    const dark = 0x6b7783
    const b = new Builder()
    b.loft([
        [-9.9, 0.04, 0.04, -0.12], [-9, 0.34, 0.28, -0.08], [-7.4, 0.68, 0.56, 0], [-5.4, 0.9, 0.8, 0.08],
        [-3.2, 1.3, 0.8, 0.05], [0, 1.8, 0.72, 0], [4, 1.95, 0.62, 0], [7, 1.75, 0.5, 0], [8.7, 1.55, 0.36, 0],
    ], (p) => p.z < -9 ? 0x4a535d : p.y < -0.3 ? 0xa4afba : Math.abs(p.x) > 1.25 ? dark : body)
    // 背中の盛り上がり
    b.loft([[-3.6, 0.3, 0.3, 0.7], [-1.5, 0.55, 0.42, 0.68], [3, 0.5, 0.36, 0.55], [8, 0.12, 0.1, 0.4]], body, 2)
    // 風防
    b.add(new SphereGeometry(1, 16, 10), (p) => p.z > -3.6 ? dark : 0xb98a3a, new Matrix4().makeScale(0.54, 0.58, 2.2).setPosition(0, 0.66, -4.9))
    // 空気取り入れ口
    for (const side of [-1, 1]) {
        b.box(0.9, 0.95, 4.6, (p) => p.z < -4 ? 0x20262c : body, at(side * 1.4, -0.16, -1.9, 0, side * 0.09))
        b.cylinder(0.56, 0.68, 1.6, (p) => p.z > 9.4 ? 0x1b1e22 : 0x3a4047, at(side * 0.8, 0, 8.9, Math.PI / 2))
    }
    const wing = (p: Vector3) => Math.abs(p.x) > 6.2 ? 0x3f8f46 : p.y > 0 ? body : 0xa4afba
    b.slab([[1.6, -2.6], [6.4, 2.8], [6.9, 3.4], [6.9, 4.6], [5.8, 5.2], [1.8, 5.8]], 0.36, wing)
    b.slab([[5.4, 1.7], [6.9, 3.4], [6.9, 4.6], [5.4, 4.3]], 0.3, 0x3f8f46)
    b.slab([[1.6, 6.3], [4.7, 8.6], [4.6, 9.8], [1.9, 9.6]], 0.22, dark)
    b.slab([[0, 4.3], [2.9, 7], [2.9, 8.7], [0, 8.3]], 0.26, (p) => p.y > 2.6 ? 0x3f8f46 : dark, upright(1.75, 0.5, 26 * DEG))
    return b.build(JET_SCALE)
}

export const enemyJet = (ace: boolean) => {
    const body = ace ? 0x7c1f24 : 0x4d5661
    const dark = ace ? 0x2a1416 : 0x333a42
    // 餃子の焼き目の色
    const mark = ace ? 0xf0c36a : 0xc8863c
    const b = new Builder()
    b.loft([
        [-10.6, 0.04, 0.04, -0.3], [-9.4, 0.4, 0.38, -0.25], [-7.4, 0.72, 0.72, -0.05], [-5, 0.85, 0.95, 0.15],
        [-2.4, 1.1, 0.95, 0.2], [1, 1.5, 0.7, 0.15], [5, 1.5, 0.55, 0.1], [8.4, 0.5, 0.35, 0.1],
    ], (p) => p.z < -9.2 ? 0x1f2327 : body)
    b.add(new SphereGeometry(1, 14, 8), 0x1d2a33, new Matrix4().makeScale(0.58, 0.68, 1.9).setPosition(0, 0.86, -5.3))
    for (const side of [-1, 1]) {
        b.box(1.15, 1.2, 7.6, (p) => p.z < -2.2 ? 0x14171a : dark, at(side * 1.55, -0.55, 1.6))
        b.cylinder(0.6, 0.72, 2.2, (p) => p.z > 7.6 ? 0x17191c : 0x3c4046, at(side * 1.55, -0.45, 6.6, Math.PI / 2))
    }
    const wing = (p: Vector3) => Math.abs(p.x) > 5.9 ? mark : p.y > 0 ? body : dark
    if (ace) {
        // 前進翼
        b.slab([[1.2, 0.6], [7.4, -2.6], [7.5, -1.2], [1.4, 5.2]], 0.34, wing)
        b.slab([[5.9, -1.85], [7.4, -2.6], [7.5, -1.2], [5.9, 0.4]], 0.3, mark)
        b.slab([[0.9, -5.2], [3.4, -3.6], [3.4, -2.8], [1, -3]], 0.18, mark)
    } else {
        b.slab([[0.8, -4.6], [1.9, -1.6], [7.2, 3], [7.2, 4.4], [1.9, 4.8], [1, 4.8]], 0.32, wing)
        b.slab([[5.9, 1.9], [7.2, 3], [7.2, 4.4], [5.9, 4.5]], 0.28, mark)
    }
    b.slab([[1.9, 6], [5.2, 8.4], [5.1, 9.6], [2, 8.6]], 0.2, dark)
    b.slab([[0, 3.8], [3.1, 6.6], [3.1, 8], [0, 7.6]], 0.24, (p) => p.y > 2.6 ? mark : dark, upright(2, 0.1, 5 * DEG))
    return b.build(JET_SCALE)
}

export const bomber = () => {
    const skin = 0xd9d3c4
    const b = new Builder()
    b.loft([
        [-15, 0.3, 0.3, 0], [-13.6, 1.3, 1.2, 0], [-10, 2, 2, 0.1], [2, 2.1, 2.1, 0.1], [10, 1.4, 1.4, 0.5], [15.5, 0.3, 0.4, 1],
    ], (p) => p.y < -0.9 ? 0xb9b2a2 : skin, 2.1)
    b.box(2.4, 0.7, 0.9, 0x1d2a33, at(0, 1.1, -12.5))
    b.slab([[1.6, -5], [19, 5.4], [19, 7.4], [1.7, 2.6]], 0.9, (p) => Math.abs(p.x) > 16 ? 0xc8863c : skin)
    b.slab([[0.6, 11], [6.4, 14.6], [6.4, 16], [0.6, 14.6]], 0.4, skin, at(0, 1, 0))
    b.slab([[0, 9.4], [5.4, 14], [5.4, 16], [0, 14.8]], 0.5, (p) => p.y > 5 ? 0xc8863c : skin, upright(0, 1.4, 0), false)
    for (const x of [-11.5, -6.5, 6.5, 11.5]) {
        b.cylinder(0.85, 0.75, 4.4, (p) => p.z < -1.2 + Math.abs(x) * 0.5 - 2 ? 0x22262a : 0x8d877a, at(x, -1, Math.abs(x) * 0.5 - 2.6, -Math.PI / 2))
    }
    return b.build(1.5)
}

const GREEN = 0x5b6748
const STEEL = 0x77818a

export const samSite = () => {
    const b = new Builder()
    b.box(11, 2.4, 20, GREEN, at(0, 2.4, 0))
    b.box(10, 4, 5, 0x49533a, at(0, 5, -7.5))
    for (const x of [-4.4, 4.4]) {
        for (const z of [-6.5, 0, 6.5]) {
            b.cylinder(1.7, 1.7, 1.6, 0x22241f, at(x * 1.25, 1.7, z, 0, 0, Math.PI / 2))
        }
    }
    for (const x of [-3, 3]) {
        for (const y of [0, 3.4]) {
            b.box(2.8, 2.8, 15, (p) => p.y > 15 - y ? 0xc8863c : 0x6c7856, at(x, 9 + y, 1.5, 38 * DEG))
        }
    }
    return b.build(1.3)
}

export const aaGun = () => {
    const b = new Builder()
    b.cylinder(7, 8, 3, 0x8a8472, at(0, 1.5, 0), 8)
    b.box(6, 4.5, 6, GREEN, at(0, 5, 0))
    for (const x of [-2.2, 2.2]) {
        b.cylinder(0.45, 0.6, 13, 0x2b2e2a, at(x, 9.5, -4, -48 * DEG), 8)
    }
    return b.build(1.2)
}

export const radarSite = () => {
    const b = new Builder()
    b.box(20, 9, 20, 0xa09a88, at(0, 4.5, 0))
    b.box(13, 7, 13, 0x8a8472, at(0, 12, 0))
    b.cylinder(1.5, 2, 9, STEEL, at(0, 19, 0))
    const profile = Array.from({length: 7}, (_, i) => new Vector2(i * 2, (i * i) * 0.16))
    b.add(new LatheGeometry(profile, 18), 0xd8d4c8, at(0, 25, -2, -70 * DEG))
    b.add(new LatheGeometry(profile, 18).scale(1, 1, -1), 0x9a978e, at(0, 25, -2, -70 * DEG))
    return b.build(1.2)
}

export const oilTank = () => {
    const b = new Builder()
    b.cylinder(13, 13, 15, (p) => p.y > 11 && p.y < 15 ? 0xb5482f : 0xd6d0c2, at(0, 7.5, 0), 20)
    b.add(new SphereGeometry(13, 20, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0xc4beb0, new Matrix4().makeScale(1, 0.22, 1).setPosition(0, 15, 0))
    return b.build()
}

export const warship = () => {
    const hull = 0x6f7a84
    const b = new Builder()
    b.loft([
        [-62, 0.4, 5, 5], [-50, 4, 5.4, 4.2], [-30, 7.6, 5.6, 3.6], [20, 8.6, 5.6, 3.4], [54, 7.6, 5.4, 3.4],
    ], (p) => p.y < 0.4 ? 0x7a2e2a : p.y > 8 ? 0x5a636b : hull, 4)
    b.box(12, 9, 26, 0x8b959e, at(0, 12.5, -10))
    b.box(10, 6, 12, 0x9aa4ac, at(0, 19, -14))
    b.box(9, 1.6, 1, 0x1d2a33, at(0, 20, -20.2))
    b.box(8, 9, 12, 0x7d8790, at(0, 12.5, 18))
    b.cylinder(2.6, 3.2, 8, 0x3c4248, at(0, 19, 16))
    b.cylinder(0.5, 1, 18, STEEL, at(0, 30, -12), 6)
    b.box(9, 1, 1, STEEL, at(0, 33, -12))
    for (const z of [-36, 36]) {
        b.cylinder(3.6, 4, 4, 0x8b959e, at(0, 10.6, z), 10)
        b.cylinder(0.5, 0.6, 12, 0x3c4248, at(0, 12, z + (z < 0 ? -7 : 7), 80 * DEG * Math.sign(z)), 8)
    }
    return b.build(1.25)
}

export const missileModel = () => {
    const b = new Builder()
    b.cylinder(0.34, 0.34, 6, 0xf2f2ee, at(0, 0, 0, Math.PI / 2), 8)
    b.add(new ConeGeometry(0.34, 1.2, 8), 0xb5482f, at(0, 0, -3.6, -Math.PI / 2))
    b.slab([[0.2, 1.8], [1.1, 2.6], [1.1, 3.1], [0.2, 3.1]], 0.08, 0x9aa4ac)
    b.slab([[0.2, 1.8], [1.1, 2.6], [1.1, 3.1], [0.2, 3.1]], 0.08, 0x9aa4ac, at(0, 0, 0, 0, 0, Math.PI / 2))
    return b.build(1.3)
}

// ノズルの炎。先へ行くほど暗くして、加算で重ねたときに消えて見えるようにする。
export const flameModel = (radius: number, length: number) => {
    const g = new ConeGeometry(radius, length, 16, 6, true).rotateX(Math.PI / 2).translate(0, 0, length / 2)
    const p = g.getAttribute("position")
    const colors = new Float32Array(p.count * 3)
    const color = new Color()
    for (let i = 0; i < p.count; i++) {
        const t = p.getZ(i) / length
        color.set(0xffd9a0).lerp(new Color(0xff5a1e), Math.min(1, t * 2.2)).multiplyScalar((1 - t) ** 1.6)
        color.toArray(colors, i * 3)
    }
    g.setAttribute("color", new BufferAttribute(colors, 3))
    return g
}

// 尾翼に描く四つ葉。
export const cloverEmblem = () => {
    const b = new Builder()
    for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4
        b.add(new CircleGeometry(0.42, 14), 0xeaffea, at(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0))
    }
    b.box(0.13, 0.8, 0.01, 0xeaffea, at(0.18, -0.85, 0, 0, 0, 0.25))
    return b.build(JET_SCALE)
}

// ---- 空中要塞「円盤」 ----

// 餃子。底が平らで、三日月形に曲がり、上の面に焼き目がある。
export const gyozaModel = () => {
    const LENGTH = 26
    const ROUND = 12
    const positions: number[] = []
    const colors: number[] = []
    const index: number[] = []
    const color = new Color()
    for (let j = 0; j <= LENGTH; j++) {
        const t = j / LENGTH * 2 - 1
        const body = Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.6))
        const bend = t * 0.95
        for (let i = 0; i <= ROUND; i++) {
            const a = i / ROUND * Math.PI
            // 外側のひだ
            const pleat = 1 + (i < ROUND * 0.45 ? 0.07 * Math.sin(j * Math.PI / 1.5) : 0)
            const r = 26 * body * pleat + 0.5
            const out = 62 + Math.cos(a) * r
            const h = Math.sin(a) ** 0.8 * 40 * body
            positions.push(Math.cos(bend) * out - 62, h, Math.sin(bend) * out)
            const baked = Math.max(0, Math.sin(a) * 2.1 - 1.15) * Math.min(1, body * 1.25)
            color.set(0xf2dcae).lerp(new Color(0x9a4f1c), Math.min(1, baked * (0.85 + 0.15 * Math.sin(i * 7 + j * 3))))
            colors.push(color.r, color.g, color.b)
        }
    }
    for (let j = 0; j < LENGTH; j++) {
        for (let i = 0; i < ROUND; i++) {
            const a = j * (ROUND + 1) + i
            index.push(a, a + 1, a + ROUND + 1, a + 1, a + ROUND + 2, a + ROUND + 1)
        }
    }
    const g = new BufferGeometry()
    g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
    g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3))
    g.setIndex(index)
    g.computeVertexNormals()
    return g
}

export const plateModel = () => {
    const b = new Builder()
    const R = PLATE_RADIUS
    // 皿の表。ふちに青い線が入っている。
    const top = [[0, 0], [90, 0], [R * 0.72, 2], [R * 0.86, 8], [R * 0.97, 15], [R, 15]].map(([r, y]) => new Vector2(r, y))
    b.add(new LatheGeometry(top.toReversed(), 72), (p) => {
        const r = Math.hypot(p.x, p.z)
        return r > R * 0.97 ? 0x3f6f9e : r > R * 0.84 ? 0xf7f5ee : r > R * 0.7 ? 0xdfe6ea : 0xf4f1e6
    })
    // 皿の裏。高台と推進装置。
    const under = [[R, 15], [R * 0.98, 6], [R * 0.7, -10], [R * 0.45, -15], [R * 0.42, -30], [R * 0.36, -30], [R * 0.34, -18], [0, -18]]
        .map(([r, y]) => new Vector2(r, y))
    b.add(new LatheGeometry(under.toReversed(), 72), (p) => {
        const r = Math.hypot(p.x, p.z)
        return Math.floor(Math.atan2(p.z, p.x) / (Math.PI / 12)) % 2 === 0 && r > R * 0.5 ? 0x707a86 : 0x5c6570
    })
    for (let i = 0; i < GYOZA_COUNT * 2; i++) {
        const a = i / (GYOZA_COUNT * 2) * Math.PI * 2
        b.cylinder(4, 6, 12, 0x46505a, at(Math.cos(a) * R * 0.95, 20, Math.sin(a) * R * 0.95), 8)
    }
    // 中央のたれ皿
    const dish = [[0, 6], [44, 6], [58, 26], [62, 26], [52, 0]].map(([r, y]) => new Vector2(r, y))
    b.add(new LatheGeometry(dish.toReversed(), 40), (p) => Math.hypot(p.x, p.z) < 46 ? 0x3a1710 : 0x8b2f24)
    b.add(new LatheGeometry(dish, 40), 0x6d231b)
    return b.build()
}

export const lidModel = () => {
    const b = new Builder()
    b.add(new SphereGeometry(56, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), (p) => Math.floor(p.y / 9) % 2 === 0 ? 0x8f9aa5 : 0x7a8590)
    b.cylinder(7, 9, 10, 0x46505a, at(0, 58, 0))
    return b.build()
}

// 基地の建物と滑走路(当たり判定なし)。
export const baseBuildings = () => {
    const b = new Builder()
    b.box(46, 1, 900, (p) => Math.abs(p.x) < 1 ? 0xe8e4d6 : 0x4d4f52, at(330, 0.8, 0))
    for (let z = -400; z <= 400; z += 50) {
        b.box(2, 1.2, 22, 0xe8e4d6, at(330, 0.9, z))
    }
    for (const [x, z, w, d, h] of [
        [170, -60, 70, 46, 18], [170, 20, 70, 46, 18], [170, 100, 70, 46, 18],
        [-420, 120, 40, 90, 12], [-360, 120, 40, 90, 12], [-420, -260, 60, 40, 24], [80, -330, 50, 30, 14], [150, -330, 50, 30, 14],
    ]) {
        b.box(w, h, d, (p) => p.y > h * 0.49 ? 0x8d8878 : 0xa39d8b, at(x, h / 2, z))
    }
    b.cylinder(5, 7, 34, 0xb0aa98, at(230, 17, -180))
    b.cylinder(10, 7, 8, 0x1d2a33, at(230, 38, -180), 8)
    return b.build()
}
