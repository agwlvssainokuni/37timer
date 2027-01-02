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

import {clamp, DEG, mix, type Point, smoothstep} from "./math.ts"

// 四つ葉のクローバーの形をした島。見た目のメッシュと当たり判定で、同じ高さデータを使う。

export const MAP_HALF = 480
export const CELL = 4
export const GRID = MAP_HALF * 2 / CELL
const W = GRID + 1

// 建物などを置くために、平らにする範囲。
export type Flat = { x0: number, z0: number, x1: number, z1: number, h: number }

const hash = (ix: number, iz: number, seed: number) => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export const noise = (x: number, z: number, seed: number) => {
    const ix = Math.floor(x)
    const iz = Math.floor(z)
    const fx = smoothstep(0, 1, x - ix)
    const fz = smoothstep(0, 1, z - iz)
    return mix(
        mix(hash(ix, iz, seed), hash(ix + 1, iz, seed), fx),
        mix(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), fx),
        fz,
    )
}

export const fbm = (x: number, z: number, seed: number, octaves: number) => {
    let sum = 0
    let amp = 0.5
    for (let i = 0; i < octaves; i++) {
        sum += amp * noise(x, z, seed + i)
        x *= 2.03
        z *= 2.03
        amp *= 0.5
    }
    return sum
}

// 葉の向き。uは島の中心から外へ、vはそれに直交する方向。
const AXES = {ne: 45, se: 135, sw: 225, nw: 315}
export type Leaf = keyof typeof AXES

export const leafPoint = (leaf: Leaf, u: number, v: number): Point => {
    const a = AXES[leaf] * DEG
    return {x: Math.sin(a) * u + Math.cos(a) * v, z: -Math.cos(a) * u + Math.sin(a) * v}
}

// 茎にあたる、南へ伸びる岬の中心線。
export const stemX = (z: number) => 34 * smoothstep(60, 400, z) - 12 * Math.sin(clamp(z, 0, 400) / 400 * Math.PI)
export const STEM_END = 392

const LEAF_DIRECTIONS = Object.values(AXES).map((a) => ({x: Math.sin(a * DEG), z: -Math.cos(a * DEG)}))

// 海岸線からの距離の目安(m)。陸が正。
export const inland = (x: number, z: number) => {
    let s = -Infinity
    for (const {x: ox, z: oz} of LEAF_DIRECTIONS) {
        const u = x * ox + z * oz
        if (u < -60) {
            continue
        }
        const v = Math.abs(z * ox - x * oz)
        s = Math.max(s, 100 - Math.hypot(u - 258, v - 92), Math.min((26 + u * 0.52 - v) * 0.89, 262 - u))
    }
    if (z > 0) {
        s = Math.max(s, Math.min(13 - Math.abs(x - stemX(z)), STEM_END - z), 21 - Math.hypot(x - stemX(STEM_END), z - STEM_END + 12))
    }
    return s + (fbm(x / 46, z / 46, 11, 3) - 0.44) * 26
}

export class Terrain {
    readonly heights = new Float32Array(W * W)

    constructor() {
        for (let j = 0; j <= GRID; j++) {
            for (let i = 0; i <= GRID; i++) {
                const x = i * CELL - MAP_HALF
                const z = j * CELL - MAP_HALF
                const s = inland(x, z)
                if (s <= 0) {
                    this.heights[j * W + i] = Math.max(-12, -0.3 + s * 0.11)
                    continue
                }
                const hill = clamp((fbm(x / 120, z / 120, 37, 4) - 0.33) / 0.42, 0, 1) ** 1.3
                const top = 17 * Math.exp(-(x * x + z * z) / 1900)
                this.heights[j * W + i] = -0.3 + 2.1 * smoothstep(0, 16, s)
                    + smoothstep(10, 75, s) * (1.5 + 25 * hill) + top * smoothstep(0, 30, s)
            }
        }
    }

    flatten(flats: Flat[]) {
        for (let j = 0; j <= GRID; j++) {
            for (let i = 0; i <= GRID; i++) {
                const x = i * CELL - MAP_HALF
                const z = j * CELL - MAP_HALF
                let sum = 0
                let total = 0
                let strongest = 0
                for (const {x0, z0, x1, z1, h} of flats) {
                    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))
                    if (d >= 18) {
                        continue
                    }
                    const w = 1 - smoothstep(5.8, 18, d)
                    // すぐ近くの平地ほど強く効かせ、床が傾かないようにする。
                    const power = w >= 1 ? 1e6 : w
                    sum += power * h
                    total += power
                    strongest = Math.max(strongest, w)
                }
                if (total > 0) {
                    this.heights[j * W + i] = mix(this.heights[j * W + i], sum / total, strongest)
                }
            }
        }
    }

    // 描画する三角形と同じ分け方で補間する。
    heightAt(x: number, z: number) {
        const gx = (x + MAP_HALF) / CELL
        const gz = (z + MAP_HALF) / CELL
        if (!(gx >= 0 && gz >= 0 && gx < GRID && gz < GRID)) {
            return -12
        }
        const i = Math.floor(gx)
        const j = Math.floor(gz)
        const fx = gx - i
        const fz = gz - j
        const at = j * W + i
        const h = this.heights
        const b = h[at + 1]
        const c = h[at + W]
        return fx + fz < 1 ?
            h[at] + (b - h[at]) * fx + (c - h[at]) * fz :
            h[at + W + 1] + (c - h[at + W + 1]) * (1 - fx) + (b - h[at + W + 1]) * (1 - fz)
    }

    slopeAt(x: number, z: number) {
        return Math.hypot(this.heightAt(x + 2, z) - this.heightAt(x - 2, z), this.heightAt(x, z + 2) - this.heightAt(x, z - 2)) / 4
    }
}
