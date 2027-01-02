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
    BackSide,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    DynamicDrawUsage,
    Group,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshLambertMaterial,
    PlaneGeometry,
    Quaternion,
    ShaderMaterial,
    SphereGeometry,
    type Texture,
    Vector3,
    ConeGeometry,
} from "three"
import {CELL, GRID, MAP_HALF, smoothstep, type Terrain} from "../sim/terrain.ts"
import type {SkyName} from "../sim/missions.ts"
import {random} from "../sim/math.ts"

export type Palette = {
    zenith: number,
    horizon: number,
    fog: number,
    fogDensity: number,
    sun: Vector3,
    sunColor: number,
    sunPower: number,
    ambient: number,
    ground: number,
    ambientPower: number,
    sea: number,
    cloudLit: number,
    cloudDark: number,
    stars: number,
    grass: number,
}

export const PALETTES: Record<SkyName, Palette> = {
    day: {
        zenith: 0x1f5fb8, horizon: 0xb9dcf2, fog: 0xa9cce4, fogDensity: 0.000075,
        sun: new Vector3(0.45, 0.62, -0.6).normalize(), sunColor: 0xfff1d6, sunPower: 2.9,
        ambient: 0xbfdcff, ground: 0x6b7a5a, ambientPower: 1.5,
        sea: 0x0b4a78, cloudLit: 0xffffff, cloudDark: 0xa9bfd4, stars: 0, grass: 0x5d8a3c,
    },
    sunset: {
        zenith: 0x2f3f7d, horizon: 0xffb26b, fog: 0xe5a07a, fogDensity: 0.000085,
        sun: new Vector3(0.28, 0.13, -0.95).normalize(), sunColor: 0xffb878, sunPower: 3,
        ambient: 0xc9a9c9, ground: 0x6d4a3c, ambientPower: 1.5,
        sea: 0x2b3358, cloudLit: 0xffd2a0, cloudDark: 0x8b6a8e, stars: 0, grass: 0x6f7d3a,
    },
    dawn: {
        zenith: 0x0d1538, horizon: 0xe08a9c, fog: 0x8a6f9f, fogDensity: 0.00008,
        sun: new Vector3(-0.55, 0.2, -0.8).normalize(), sunColor: 0xffc2b0, sunPower: 2.5,
        ambient: 0x8f9fe0, ground: 0x4a3a5c, ambientPower: 1.7,
        sea: 0x1b2450, cloudLit: 0xf2b6c4, cloudDark: 0x4d4a7e, stars: 1, grass: 0x4c6a4a,
    },
}

const FOG = /* glsl */`
uniform vec3 fogColor;
uniform float fogDensity;
vec3 applyFog(vec3 c, float d) { float f = fogDensity * d; return mix(fogColor, c, exp(-f * f)); }
`

const fogUniforms = (p: Palette) => ({fogColor: {value: new Color(p.fog)}, fogDensity: {value: p.fogDensity}})

// ---- 空 ----

export const createSky = (p: Palette, wave: Texture) => {
    const mesh = new Mesh(new SphereGeometry(40000, 48, 24), new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: {
            zenith: {value: new Color(p.zenith)},
            horizon: {value: new Color(p.horizon)},
            fogColor: {value: new Color(p.fog)},
            sunColor: {value: new Color(p.sunColor)},
            sun: {value: p.sun},
            stars: {value: p.stars},
            wave: {value: wave},
        },
        vertexShader: /* glsl */`
            varying vec3 dir;
            void main() {
                dir = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: /* glsl */`
            uniform vec3 zenith, horizon, fogColor, sunColor, sun;
            uniform float stars;
            uniform sampler2D wave;
            varying vec3 dir;
            float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
            void main() {
                vec3 d = normalize(dir);
                float h = max(d.y, 0.0);
                vec3 c = mix(fogColor, horizon, smoothstep(0.0, 0.09, d.y));
                c = mix(c, zenith, pow(smoothstep(0.02, 0.85, h), 0.62));
                float s = max(dot(d, sun), 0.0);
                c += sunColor * (pow(s, 6.0) * 0.16 + pow(s, 60.0) * 0.3 + smoothstep(0.9997, 0.99988, s) * 3.0);
                // 高い空の薄い雲
                if (d.y > 0.02) {
                    vec2 uv = d.xz / (d.y + 0.14);
                    float n = texture2D(wave, uv * vec2(0.13, 0.05)).a * 0.65 + texture2D(wave, uv * vec2(0.5, 0.17)).b * 0.35;
                    float a = smoothstep(0.47, 0.72, n) * smoothstep(0.02, 0.22, d.y) * 0.42;
                    c = mix(c, mix(horizon, sunColor, 0.55), a);
                }
                if (stars > 0.0) {
                    vec3 g = floor(d * 230.0);
                    float tw = step(0.9982, hash(g)) * smoothstep(0.25, 0.65, d.y);
                    c += vec3(tw * hash(g + 3.0) * smoothstep(0.5, 0.1, length(fract(d * 230.0) - 0.5)));
                }
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
    }))
    mesh.renderOrder = -10
    mesh.frustumCulled = false
    return mesh
}

// ---- 海 ----

export const createSea = (p: Palette, wave: Texture) => {
    const material = new ShaderMaterial({
        uniforms: {
            ...fogUniforms(p),
            wave: {value: wave},
            time: {value: 0},
            sun: {value: p.sun},
            sunColor: {value: new Color(p.sunColor)},
            sea: {value: new Color(p.sea)},
            zenith: {value: new Color(p.zenith)},
            horizon: {value: new Color(p.horizon)},
        },
        vertexShader: /* glsl */`
            varying vec3 world;
            void main() {
                vec4 w = modelMatrix * vec4(position, 1.0);
                world = w.xyz;
                gl_Position = projectionMatrix * viewMatrix * w;
            }`,
        fragmentShader: /* glsl */`
            ${FOG}
            uniform sampler2D wave;
            uniform float time;
            uniform vec3 sun, sunColor, sea, zenith, horizon;
            varying vec3 world;
            void main() {
                vec3 v = cameraPosition - world;
                float d = length(v);
                v /= d;
                vec4 a = texture2D(wave, world.xz / 210.0 + vec2(time * 0.013, time * 0.006));
                vec4 b = texture2D(wave, world.zx / 83.0 - vec2(time * 0.021, time * 0.01));
                vec4 c = texture2D(wave, world.xz / 2300.0 + time * 0.0012);
                vec2 slope = (a.xy - 0.502) * 0.9 + (b.xy - 0.502) * 0.8 + (c.xy - 0.502) * 1.1;
                slope *= 0.55 / (1.0 + d * 0.00035);
                vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
                float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
                vec3 r = reflect(-v, n);
                r.y = abs(r.y);
                vec3 sky = mix(horizon, zenith, pow(r.y, 0.55));
                vec3 color = mix(sea * (0.7 + 0.6 * c.a), sky, fresnel * 0.85);
                float s = max(dot(r, sun), 0.0);
                color += sunColor * (pow(s, 420.0) * 2.4 + pow(s, 40.0) * 0.22);
                // 白波
                color += vec3(0.5) * smoothstep(0.66, 0.86, a.b * 0.55 + b.b * 0.5) * smoothstep(4000.0, 200.0, d) * 0.28;
                // 空と同じ太陽の光をかすみに足して、水平線の境目をなくす。
                float toward = max(dot(-v, sun), 0.0);
                float haze = 1.0 - exp(-pow(fogDensity * d, 2.0));
                color = applyFog(color, d) + sunColor * (pow(toward, 6.0) * 0.16 + pow(toward, 60.0) * 0.3) * haze;
                gl_FragColor = vec4(color, 1.0);
                #include <colorspace_fragment>
            }`,
    })
    const mesh = new Mesh(new PlaneGeometry(90000, 90000).rotateX(-Math.PI / 2), material)
    mesh.frustumCulled = false
    return {mesh, time: material.uniforms.time as { value: number }}
}

// ---- 陸地 ----

const CHUNKS = 8

export const createLand = (terrain: Terrain, p: Palette, ground: Texture, treeCount: number) => {
    const group = new Group()
    const W = GRID + 1
    const {heights} = terrain
    const material = new MeshLambertMaterial({vertexColors: true, map: ground})
    const sand = new Color(0xd9c794)
    const grass = new Color(p.grass)
    const forest = new Color(p.grass).multiplyScalar(0.55)
    const rock = new Color(0x857a6c)
    const snow = new Color(0xf4f6fa)
    const height = (i: number, j: number) => heights[Math.min(GRID, Math.max(0, j)) * W + Math.min(GRID, Math.max(0, i))]

    const size = GRID / CHUNKS
    for (let cz = 0; cz < CHUNKS; cz++) {
        for (let cx = 0; cx < CHUNKS; cx++) {
            const position = new Float32Array((size + 1) ** 2 * 3)
            const normal = new Float32Array((size + 1) ** 2 * 3)
            const colors = new Float32Array((size + 1) ** 2 * 3)
            const uv = new Float32Array((size + 1) ** 2 * 2)
            let highest = -Infinity
            const n = new Vector3()
            const c = new Color()
            for (let j = 0; j <= size; j++) {
                for (let i = 0; i <= size; i++) {
                    const gi = cx * size + i
                    const gj = cz * size + j
                    const at = j * (size + 1) + i
                    const h = height(gi, gj)
                    highest = Math.max(highest, h)
                    position.set([gi * CELL - MAP_HALF, h, gj * CELL - MAP_HALF], at * 3)
                    n.set(height(gi - 1, gj) - height(gi + 1, gj), CELL * 2, height(gi, gj - 1) - height(gi, gj + 1)).normalize()
                    normal.set([n.x, n.y, n.z], at * 3)
                    uv.set([gi * 1.7, gj * 1.7], at * 2)
                    const patch = Math.sin(gi * 0.9) * Math.cos(gj * 0.7) + Math.sin(gi * 0.31 + gj * 0.43)
                    c.copy(sand)
                        .lerp(grass, smoothstep(10, 34, h))
                        .lerp(forest, smoothstep(40, 90, h) * smoothstep(-0.4, 0.9, patch))
                        .lerp(rock, Math.max(smoothstep(0.9, 0.76, n.y), smoothstep(420, 620, h)))
                        .lerp(snow, smoothstep(640, 800, h + patch * 40) * smoothstep(0.62, 0.8, n.y))
                    colors.set([c.r, c.g, c.b], at * 3)
                }
            }
            if (highest < -4) {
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
            g.setAttribute("color", new BufferAttribute(colors, 3))
            g.setAttribute("uv", new BufferAttribute(uv, 2))
            g.setIndex(index)
            group.add(new Mesh(g, material))
        }
    }
    group.add(createTrees(terrain, treeCount, forest))
    return group
}

const createTrees = (terrain: Terrain, count: number, color: Color) => {
    const trees = new InstancedMesh(
        new ConeGeometry(9, 26, 5).translate(0, 11, 0),
        new MeshLambertMaterial({color: color.clone().multiplyScalar(0.9)}),
        count,
    )
    const m = new Matrix4()
    const rotation = new Quaternion()
    let n = 0
    for (let tries = 0; n < count && tries < count * 30; tries++) {
        // 林になるよう、かたまりで植える。
        const cx = random(-MAP_HALF, MAP_HALF)
        const cz = random(-MAP_HALF, MAP_HALF)
        if (terrain.heightAt(cx, cz) < 30) {
            continue
        }
        for (let k = 0; k < 14 && n < count; k++) {
            const x = cx + random(-170, 170)
            const z = cz + random(-170, 170)
            const h = terrain.heightAt(x, z)
            const slope = Math.abs(terrain.heightAt(x + 30, z) - h) + Math.abs(terrain.heightAt(x, z + 30) - h)
            if (h > 28 && h < 420 && slope < 26) {
                const s = random(0.7, 1.5)
                trees.setMatrixAt(n++, m.compose(new Vector3(x, h, z), rotation, new Vector3(s, s, s)))
            }
        }
    }
    trees.count = n
    trees.frustumCulled = false
    return trees
}

// ---- 雲 ----

export const createClouds = (p: Palette, puff: Texture, clusters: number) => {
    const puffs: { pos: Vector3, size: number, shade: number, spin: number }[] = []
    for (let i = 0; i < clusters; i++) {
        const center = new Vector3(random(-14000, 14000), random(1100, 2600), random(-14000, 14000))
        const wide = random(350, 1000)
        for (let k = 0; k < 9; k++) {
            const up = Math.random() ** 2
            puffs.push({
                pos: new Vector3(random(-1, 1) * wide * (1 - up * 0.6), up * wide * 0.45, random(-1, 1) * wide * (1 - up * 0.6)).add(center),
                size: random(0.55, 1) * wide * 0.95,
                shade: 0.35 + up * 0.65,
                spin: random(0, Math.PI * 2),
            })
        }
    }
    const count = puffs.length
    const g = new InstancedBufferGeometry()
    const quad = new PlaneGeometry(1, 1)
    g.index = quad.index
    g.setAttribute("position", quad.getAttribute("position"))
    const place = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage)
    const look = new InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(DynamicDrawUsage)
    g.setAttribute("place", place)
    g.setAttribute("look", look)
    g.instanceCount = count
    const mesh = new Mesh(g, new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
            ...fogUniforms(p),
            puff: {value: puff},
            lit: {value: new Color(p.cloudLit)},
            dark: {value: new Color(p.cloudDark)},
        },
        vertexShader: /* glsl */`
            attribute vec4 place;
            attribute vec2 look;
            varying vec2 tex;
            varying float shade, dist, high;
            void main() {
                vec4 v = viewMatrix * vec4(place.xyz, 1.0);
                float s = sin(look.y), c = cos(look.y);
                v.xy += vec2(position.x * 1.35, position.y * 0.85) * place.w;
                tex = mat2(c, -s, s, c) * position.xy + 0.5;
                shade = look.x;
                high = position.y;
                dist = -v.z;
                gl_Position = projectionMatrix * v;
            }`,
        fragmentShader: /* glsl */`
            ${FOG}
            uniform sampler2D puff;
            uniform vec3 lit, dark;
            varying vec2 tex;
            varying float shade, dist, high;
            void main() {
                vec4 t = texture2D(puff, tex);
                // 近づいた雲は薄くして、画面全体を覆わないようにする。
                float a = t.a * 0.8 * smoothstep(60.0, 900.0, dist) * smoothstep(19000.0, 11000.0, dist);
                if (a < 0.01) discard;
                vec3 c = mix(dark, lit, clamp(shade * 0.7 + high * 0.75 + (t.r - 0.45) * 0.8, 0.0, 1.0));
                gl_FragColor = vec4(applyFog(c, dist * 0.8), a);
                #include <colorspace_fragment>
            }`,
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = 2

    // 奥から順に描く。
    const sort = (camera: Vector3) => {
        puffs.sort((a, b) => b.pos.distanceToSquared(camera) - a.pos.distanceToSquared(camera))
        puffs.forEach(({pos, size, shade, spin}, i) => {
            place.setXYZW(i, pos.x, pos.y, pos.z, size)
            look.setXY(i, shade, spin)
        })
        place.needsUpdate = true
        look.needsUpdate = true
    }
    sort(new Vector3())
    return {mesh, sort}
}

export const modelMaterial = () => new MeshLambertMaterial({vertexColors: true, side: DoubleSide})
