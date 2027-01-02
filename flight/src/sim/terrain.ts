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

// 地形。見た目のメッシュと当たり判定で同じ高さデータを使う。

export type Island = { x: number, z: number, r: number, h: number }
export type TerrainDef = {
    seed: number,
    islands: Island[],
    // 基地などを置くための平らな土地。
    flats: Island[],
}

export const MAP_HALF = 12000
export const GRID = 192
export const CELL = MAP_HALF * 2 / GRID
const SEA_BED = -80

const hash = (ix: number, iz: number, seed: number) => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

export const smoothstep = (from: number, to: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

const noise = (x: number, z: number, seed: number) => {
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

const fbm = (x: number, z: number, seed: number, octaves: number) => {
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

const ridge = (x: number, z: number, seed: number) => {
    let sum = 0
    let amp = 0.55
    for (let i = 0; i < 4; i++) {
        sum += amp * (1 - Math.abs(noise(x, z, seed + i * 7) * 2 - 1)) ** 2
        x *= 2.1
        z *= 2.1
        amp *= 0.45
    }
    return sum
}

export class Terrain {
    readonly heights = new Float32Array((GRID + 1) * (GRID + 1))

    constructor(def: TerrainDef) {
        for (let j = 0; j <= GRID; j++) {
            for (let i = 0; i <= GRID; i++) {
                this.heights[j * (GRID + 1) + i] = this.generate(def, i * CELL - MAP_HALF, j * CELL - MAP_HALF)
            }
        }
    }

    private generate({seed, islands, flats}: TerrainDef, x: number, z: number) {
        let height = SEA_BED
        const warp = (fbm(x / 1500, z / 1500, seed, 3) - 0.44) * 0.9
        const peaks = ridge(x / 2600, z / 2600, seed + 50)
        for (const {x: cx, z: cz, r, h} of islands) {
            const f = 1 - smoothstep(0.1, 1, Math.hypot(x - cx, z - cz) / r + warp)
            height += f * (130 + h * peaks * f)
        }
        for (const {x: cx, z: cz, r, h} of flats) {
            height = mix(h, height, smoothstep(r, r * 1.7, Math.hypot(x - cx, z - cz)))
        }
        return height
    }

    heightAt(x: number, z: number) {
        const gx = (x + MAP_HALF) / CELL
        const gz = (z + MAP_HALF) / CELL
        if (gx < 0 || gz < 0 || gx >= GRID || gz >= GRID) {
            return SEA_BED
        }
        const i = Math.floor(gx)
        const j = Math.floor(gz)
        const at = j * (GRID + 1) + i
        return mix(
            mix(this.heights[at], this.heights[at + 1], gx - i),
            mix(this.heights[at + GRID + 1], this.heights[at + GRID + 2], gx - i),
            gz - j,
        )
    }

    // 地面または海面の高さ。
    groundAt(x: number, z: number) {
        return Math.max(0, this.heightAt(x, z))
    }
}
