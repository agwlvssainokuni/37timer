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

import {DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat} from "three"
import {smoothstep} from "../sim/terrain.ts"

// 継ぎ目なく並べられるノイズ。
const tileNoise = (size: number, cells: number, octaves: number, random: () => number) => {
    const out = new Float32Array(size * size)
    let amp = 0.5
    for (let o = 0; o < octaves; o++) {
        const n = cells * 2 ** o
        const grid = Float32Array.from({length: n * n}, random)
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const gx = x / size * n
                const gy = y / size * n
                const ix = Math.floor(gx)
                const iy = Math.floor(gy)
                const fx = smoothstep(0, 1, gx - ix)
                const fy = smoothstep(0, 1, gy - iy)
                const v = (i: number, j: number) => grid[(iy + j) % n * n + (ix + i) % n]
                out[y * size + x] += amp * (
                    (v(0, 0) * (1 - fx) + v(1, 0) * fx) * (1 - fy) + (v(0, 1) * (1 - fx) + v(1, 1) * fx) * fy
                )
            }
        }
        amp *= 0.5
    }
    return out
}

const toTexture = (data: Uint8Array, size: number, repeat: boolean) => {
    const texture = new DataTexture(data, size, size, RGBAFormat)
    if (repeat) {
        texture.wrapS = RepeatWrapping
        texture.wrapT = RepeatWrapping
    }
    texture.magFilter = LinearFilter
    texture.minFilter = LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.anisotropy = 4
    texture.needsUpdate = true
    return texture
}

// RG: 波の傾き / B: 高さ / A: 大きなむら
export const waveTexture = () => {
    const S = 256
    const h = tileNoise(S, 8, 5, Math.random)
    const big = tileNoise(S, 4, 4, Math.random)
    const data = new Uint8Array(S * S * 4)
    for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
            const i = y * S + x
            const dx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S]
            const dy = h[(y + 1) % S * S + x] - h[(y + S - 1) % S * S + x]
            data[i * 4] = Math.min(255, Math.max(0, 128 + dx * 900))
            data[i * 4 + 1] = Math.min(255, Math.max(0, 128 + dy * 900))
            data[i * 4 + 2] = h[i] * 255
            data[i * 4 + 3] = big[i] * 255
        }
    }
    return toTexture(data, S, true)
}

// 地面のざらつき。地形の色に掛けて使う。
export const groundTexture = () => {
    const S = 256
    const n = tileNoise(S, 8, 5, Math.random)
    const data = new Uint8Array(S * S * 4)
    for (let i = 0; i < S * S; i++) {
        const v = Math.min(255, 130 + n[i] * 150)
        data.set([v, v, v, 255], i * 4)
    }
    return toTexture(data, S, true)
}

// 雲や煙の一かたまり。Rは明るさのむら、Aは濃さ。
export const puffTexture = () => {
    const S = 128
    const n = tileNoise(S, 4, 5, Math.random)
    const data = new Uint8Array(S * S * 4)
    for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
            const i = y * S + x
            const r = Math.hypot(x / S - 0.5, y / S - 0.5) * 2
            const a = smoothstep(1, 0.15, r + (n[i] - 0.48) * 1.1) * smoothstep(1, 0.8, r)
            data.set([n[i] * 255, n[i] * 255, n[i] * 255, a * 255], i * 4)
        }
    }
    return toTexture(data, S, false)
}
