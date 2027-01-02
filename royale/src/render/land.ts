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
    BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion,
    DoubleSide, ShaderChunk, type DataTexture, type Texture, Vector3,
} from "three"
import type {GameMap} from "../sim/map.ts"
import {clamp, mix, random, smoothstep} from "../sim/math.ts"
import {CELL, GRID, MAP_HALF, type Terrain} from "../sim/terrain.ts"
import {at, Builder} from "./build.ts"
import {tuftGeometry} from "./scenery.ts"
import {tileNoise, toTexture} from "./textures.ts"

// 島の地面と、そこに生える草木や岩

const SIZE = 1024
const CHUNKS = 8

// 島全体の色。RGBは地面の色、Aは草の生えやすさ。地図の絵にも使う。
export const paintLand = (map: GameMap) => {
    const {terrain} = map
    const data = new Uint8Array(SIZE * SIZE * 4)
    const N = 256
    const fine = tileNoise(N, 16, 3)
    const wide = tileNoise(N, 6, 4)
    const SAND = [217, 200, 150]
    const WET = [150, 136, 104]
    const GRASS = [104, 134, 62]
    const DRY = [150, 148, 78]
    const DEEP = [70, 104, 50]
    const DIRT = [158, 132, 94]
    const ROCK = [132, 126, 114]
    const step = MAP_HALF * 2 / SIZE
    for (let j = 0; j < SIZE; j++) {
        for (let i = 0; i < SIZE; i++) {
            const x = (i + 0.5) * step - MAP_HALF
            const z = (j + 0.5) * step - MAP_HALF
            const k = (j * SIZE + i) * 4
            const h = terrain.heightAt(x, z)
            if (h < -3) {
                data.set([96, 98, 84, 0], k)
                continue
            }
            const f = fine[(j * 2 % N) * N + i * 2 % N] / 0.44 - 1
            const g = wide[(j % N) * N + i % N] / 0.47 - 1
            const slope = terrain.slopeAt(x, z)
            const dirt = clamp(map.paintAt(x, z) / 255 * 1.25 + f * 0.25, 0, 1)
            const grass = smoothstep(1.15, 2.1, h + f * 0.5)
            const dry = smoothstep(-0.15, 0.4, g)
            const deep = smoothstep(0.1, 0.5, -g)
            const rock = smoothstep(0.42, 0.62, slope + f * 0.12)
            const wet = smoothstep(0.25, -0.5, h)
            for (let c = 0; c < 3; c++) {
                let v = mix(SAND[c], WET[c], wet)
                v = mix(v, mix(mix(GRASS[c], DRY[c], dry * 0.7), DEEP[c], deep * 0.7), grass)
                v = mix(v, ROCK[c], rock * grass)
                v = mix(v, DIRT[c], dirt)
                data[k + c] = clamp(v * (1 + f * 0.1), 0, 255)
            }
            data[k + 3] = clamp(grass * (1 - rock) * (1 - smoothstep(0.05, 0.4, dirt)) * (0.75 + deep * 0.5 - dry * 0.2), 0, 1) * 255
        }
    }
    const texture = toTexture(data, SIZE, false)
    texture.colorSpace = "srgb"
    return {texture, data, size: SIZE}
}

export const createLand = (terrain: Terrain, color: Texture, grain: Texture) => {
    const group = new Group()
    const material = new MeshLambertMaterial({map: color})
    // 近くで見たときの、細かなざらつき。
    material.onBeforeCompile = (shader) => {
        shader.uniforms.grain = {value: grain}
        shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform sampler2D grain;")
            .replace("#include <map_fragment>", `#include <map_fragment>
                diffuseColor.rgb *= texture2D(grain, vMapUv * 330.0).rgb * texture2D(grain, vMapUv * 41.0).rgb * 1.36;`)
    }
    const W = GRID + 1
    const {heights} = terrain
    const height = (i: number, j: number) => heights[clamp(j, 0, GRID) * W + clamp(i, 0, GRID)]
    const size = GRID / CHUNKS
    const n = new Vector3()
    for (let cz = 0; cz < CHUNKS; cz++) {
        for (let cx = 0; cx < CHUNKS; cx++) {
            const count = (size + 1) ** 2
            const position = new Float32Array(count * 3)
            const normal = new Float32Array(count * 3)
            const uv = new Float32Array(count * 2)
            let highest = -Infinity
            for (let j = 0; j <= size; j++) {
                for (let i = 0; i <= size; i++) {
                    const gi = cx * size + i
                    const gj = cz * size + j
                    const k = j * (size + 1) + i
                    const h = height(gi, gj)
                    highest = Math.max(highest, h)
                    position.set([gi * CELL - MAP_HALF, h, gj * CELL - MAP_HALF], k * 3)
                    n.set(height(gi - 1, gj) - height(gi + 1, gj), CELL * 2, height(gi, gj - 1) - height(gi, gj + 1)).normalize()
                    normal.set([n.x, n.y, n.z], k * 3)
                    uv.set([gi / GRID, gj / GRID], k * 2)
                }
            }
            if (highest < -5) {
                continue
            }
            const index: number[] = []
            for (let j = 0; j < size; j++) {
                for (let i = 0; i < size; i++) {
                    const a = j * (size + 1) + i
                    index.push(a, a + size + 1, a + 1, a + 1, a + size + 1, a + size + 2)
                }
            }
            const g = new BufferGeometry()
            g.setAttribute("position", new BufferAttribute(position, 3))
            g.setAttribute("normal", new BufferAttribute(normal, 3))
            g.setAttribute("uv", new BufferAttribute(uv, 2))
            g.setIndex(index)
            const mesh = new Mesh(g, material)
            mesh.receiveShadow = true
            group.add(mesh)
        }
    }
    return group
}

// 視点の周りだけに生える草。位置は描画側で計算するので、動いても負荷がかからない。
export const createGrass = (color: Texture, heights: DataTexture, touch: boolean) => {
    const count = touch ? 5200 : 15000
    const range = touch ? 44 : 64
    const g = tuftGeometry()
    const place = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
        place.set([random(0, range), random(0, range), random(0.6, 1.15), random(0, Math.PI * 2)], i * 4)
    }
    g.setAttribute("place", new InstancedBufferAttribute(place, 4))
    g.instanceCount = count
    const uniforms = {land: {value: color}, heights: {value: heights}, time: {value: 0}, eye: {value: new Vector3()}}
    const material = new MeshLambertMaterial({side: DoubleSide})
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace("#include <common>", `#include <common>
                attribute vec4 place;
                uniform sampler2D land, heights;
                uniform float time;
                uniform vec3 eye;
                varying vec3 blade;
                float heightAt(vec2 p) {
                    vec2 g = (p + ${MAP_HALF.toFixed(1)}) / ${CELL.toFixed(1)};
                    ivec2 i = ivec2(floor(g));
                    vec2 f = fract(g);
                    float a = texelFetch(heights, i, 0).r, b = texelFetch(heights, i + ivec2(1, 0), 0).r;
                    float c = texelFetch(heights, i + ivec2(0, 1), 0).r, d = texelFetch(heights, i + ivec2(1, 1), 0).r;
                    return f.x + f.y < 1.0 ? a + (b - a) * f.x + (c - a) * f.y : d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
                }`)
            .replace("#include <begin_vertex>", `
                const float R = ${range.toFixed(1)};
                vec2 root = place.xy + floor((eye.xz - place.xy) / R + 0.5) * R;
                vec4 ground = textureLod(land, (root + ${MAP_HALF.toFixed(1)}) / ${(MAP_HALF * 2).toFixed(1)}, 0.0);
                float away = distance(root, eye.xz);
                float size = place.z * step(fract(place.w * 7.31) * 0.95 + 0.04, ground.a) * smoothstep(R * 0.5, R * 0.36, away);
                float s = sin(place.w), c = cos(place.w);
                vec3 transformed = vec3(mat2(c, -s, s, c) * position.xz, 0.0).xzy * size;
                transformed.y = position.y * size * 0.72;
                float sway = sin(time * 1.9 + root.x * 0.31 + root.y * 0.23) * 0.5 + sin(time * 3.7 + root.x * 1.1) * 0.2;
                transformed.xz += vec2(0.13, 0.07) * sway * position.y * position.y * size;
                transformed += vec3(root.x, heightAt(root) - 0.04, root.y);
                blade = ground.rgb * mix(0.72, 1.42, position.y) * mix(0.88, 1.12, fract(place.w * 3.7));`)
        shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", "#include <common>\nvarying vec3 blade;")
            .replace("#include <color_fragment>", "diffuseColor.rgb = blade;")
            // 葉の裏も、表と同じ明るさにする。
            .replace("#include <normal_fragment_begin>", ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"))
    }
    const mesh = new Mesh(g, material)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    return {mesh, uniforms}
}

const shade = (base: number, k: number) => new Color(base).multiplyScalar(k).getHex()

const pineGeometry = () => {
    const b = new Builder()
    b.cylinder(0.11, 0.22, 2.4, 0x5f4a36, at(0, 1, 0), 6)
    for (let i = 0; i < 5; i++) {
        const r = 1.75 - i * 0.3
        const y = 1.7 + i * 0.95
        b.cone(r, 1.7, (p) => shade(0x3f6a3c, 0.62 + (p.y - y + 0.85) * 0.3 + i * 0.06 + Math.sin(p.x * 9 + p.z * 7) * 0.06), at(Math.sin(i * 2) * 0.08, y, Math.cos(i * 3) * 0.08, 0, i * 0.7), 9)
    }
    return b.build()
}

const broadGeometry = () => {
    const b = new Builder()
    b.cylinder(0.14, 0.24, 3, 0x6b5440, at(0, 1.3, 0), 6)
    b.cylinder(0.06, 0.1, 1.5, 0x6b5440, at(0.4, 2.9, 0.1, 0, 0, -0.7), 5)
    b.cylinder(0.06, 0.1, 1.5, 0x6b5440, at(-0.35, 2.8, -0.2, 0.3, 0, 0.7), 5)
    for (const [x, y, z, r] of [[0, 4.5, 0, 1.45], [1, 3.8, 0.35, 1.1], [-0.95, 3.7, -0.3, 1.15], [0.15, 3.7, -1, 1], [-0.25, 3.9, 1, 1.05], [0.35, 5.3, 0.15, 0.95]]) {
        b.lump(r, 1, 0.13, (p) => shade(0x5d8a3e, 0.58 + (p.y - 2.6) * 0.19 + Math.sin(p.x * 11 + p.z * 13) * 0.07), at(x, y, z, x, y, z), true)
    }
    return b.build()
}

const bushGeometry = () => {
    const b = new Builder()
    for (const [x, y, z, r] of [[0, 0.45, 0, 0.72], [0.5, 0.3, 0.2, 0.52], [-0.45, 0.32, 0.25, 0.55], [0.05, 0.3, -0.5, 0.55]]) {
        b.lump(r, 1, 0.16, (p) => shade(0x547d3a, 0.55 + p.y * 0.55 + Math.sin(p.x * 14 + p.z * 17) * 0.08), at(x, y, z, x, y, z), true)
    }
    return b.build()
}

const rockGeometry = () => new Builder()
    .lump(1, 1, 0.15, (p) => shade(0x8d877b, 0.8 + p.y * 0.25 + Math.sin(p.x * 7 + p.z * 9) * 0.06)).build()

const hayGeometry = () => new Builder()
    .cylinder(0.85, 0.85, 1.35, (p) => shade(0xcfae58, 0.9 + Math.sin(Math.atan2(p.x, p.z) * 9) * 0.1), at(0, 0.67, 0), 16).build()

type Placed = { x: number, y: number, z: number, sx: number, sy: number, turn: number }

// 同じ形をたくさん置く。画面外を省けるよう、区画ごとに分ける。
const plant = (group: Group, geometry: BufferGeometry, material: MeshLambertMaterial, list: Placed[], shadow: boolean) => {
    const REGION = 160
    const regions = new Map<string, Placed[]>()
    for (const p of list) {
        const key = `${Math.floor(p.x / REGION)},${Math.floor(p.z / REGION)}`
        regions.set(key, [...regions.get(key) ?? [], p])
    }
    const up = new Vector3(0, 1, 0)
    const m = new Matrix4()
    const c = new Color()
    for (const places of regions.values()) {
        const mesh = new InstancedMesh(geometry, material, places.length)
        places.forEach(({x, y, z, sx, sy, turn}, i) => {
            mesh.setMatrixAt(i, m.compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(up, turn), new Vector3(sx, sy, sx)))
            // 1本ずつ、少しだけ色を変える。
            const k = 0.88 + (Math.sin(x * 12.9 + z * 78.2) + 1) * 0.13
            mesh.setColorAt(i, c.setRGB(k, k, k * 0.95))
        })
        mesh.castShadow = shadow
        mesh.receiveShadow = true
        mesh.computeBoundingSphere()
        group.add(mesh)
    }
}

export const createPlants = (map: GameMap, grain: Texture) => {
    const group = new Group()
    const leaves = new MeshLambertMaterial({vertexColors: true})
    const rough = new MeshLambertMaterial({vertexColors: true, map: grain})
    const tree = ({x, y, z, size, turn}: GameMap["trees"][number]): Placed => ({x, y: y - 0.1, z, sx: size, sy: size, turn})
    plant(group, pineGeometry(), leaves, map.trees.filter((t) => t.pine).map(tree), true)
    plant(group, broadGeometry(), leaves, map.trees.filter((t) => !t.pine).map(tree), true)
    plant(group, bushGeometry(), leaves, map.bushes.map(({x, y, z, r}) => ({x, y: y - 0.1, z, sx: r * 1.05, sy: r * 1.1, turn: x * 7})), true)
    plant(group, rockGeometry(), rough, map.rocks.map(({x, y, z, r, h, turn}) => ({x, y: y + h * 0.1, z, sx: r, sy: h * 0.82, turn})), true)
    plant(group, hayGeometry(), rough, map.hays.map(({x, y0, z}) => ({x, y: y0 + 0.5, z, sx: 1, sy: 1, turn: x})), true)
    return group
}
