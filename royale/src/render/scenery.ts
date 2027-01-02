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
    BackSide, BufferAttribute, Color, CylinderGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry,
    ShaderMaterial, SphereGeometry, SRGBColorSpace, type Texture, Vector3,
} from "three"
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
}

export const PALETTES: Record<"day" | "sunset" | "mist", Palette> = {
    day: {
        zenith: 0x2465bb, horizon: 0xb4d8ee, fog: 0xadcfe2, fogDensity: 0.0013,
        sun: new Vector3(0.5, 0.68, -0.42).normalize(), sunColor: 0xfff0d2, sunPower: 3.1,
        ambient: 0xbcd8f5, ground: 0x77745a, ambientPower: 1.45,
        sea: 0x0d5579, cloudLit: 0xffffff, cloudDark: 0xa9bfd4,
    },
    sunset: {
        zenith: 0x35457f, horizon: 0xffb573, fog: 0xe0a683, fogDensity: 0.0015,
        sun: new Vector3(-0.72, 0.34, -0.5).normalize(), sunColor: 0xffb474, sunPower: 3.3,
        ambient: 0xbfa9c9, ground: 0x6d4f42, ambientPower: 1.5,
        sea: 0x2f3c60, cloudLit: 0xffd2a0, cloudDark: 0x8b6a8e,
    },
    mist: {
        zenith: 0x7d98ab, horizon: 0xcfdadd, fog: 0xc3cfd2, fogDensity: 0.0026,
        sun: new Vector3(0.38, 0.62, 0.6).normalize(), sunColor: 0xf3ecd8, sunPower: 2,
        ambient: 0xcfdbe0, ground: 0x7d7f70, ambientPower: 2,
        sea: 0x35596a, cloudLit: 0xeef2f3, cloudDark: 0xa3b0b6,
    },
}
export type Weather = keyof typeof PALETTES

// three.js標準の霧と同じく、画面の色に直したあとで混ぜる。
export const FOG = /* glsl */`
uniform vec3 fogTint;
uniform float fogDensity;
float fogAt(float d) { float f = fogDensity * d; return 1.0 - exp(-f * f); }
`
export const fogUniforms = (p: Palette) => {
    const c = new Color(p.fog).getRGB({r: 0, g: 0, b: 0}, SRGBColorSpace)
    return {fogTint: {value: new Vector3(c.r, c.g, c.b)}, fogDensity: {value: p.fogDensity}}
}

export const createSky = (p: Palette, wave: Texture) => {
    const mesh = new Mesh(new SphereGeometry(1800, 48, 24), new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: {
            zenith: {value: new Color(p.zenith)},
            horizon: {value: new Color(p.horizon)},
            fogColor: {value: new Color(p.fog)},
            sunColor: {value: new Color(p.sunColor)},
            sun: {value: p.sun},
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
            uniform sampler2D wave;
            varying vec3 dir;
            void main() {
                vec3 d = normalize(dir);
                float h = max(d.y, 0.0);
                vec3 c = mix(fogColor, horizon, smoothstep(0.02, 0.14, d.y));
                c = mix(c, zenith, pow(smoothstep(0.04, 0.9, h), 0.66));
                float s = max(dot(d, sun), 0.0);
                c += sunColor * (pow(s, 7.0) * 0.14 + pow(s, 70.0) * 0.28 + smoothstep(0.9994, 0.9998, s) * 2.6);
                if (d.y > 0.02) {
                    vec2 uv = d.xz / (d.y + 0.16);
                    float n = texture2D(wave, uv * vec2(0.13, 0.05)).a * 0.65 + texture2D(wave, uv * vec2(0.5, 0.17)).b * 0.35;
                    c = mix(c, mix(horizon, sunColor, 0.55), smoothstep(0.47, 0.72, n) * smoothstep(0.03, 0.25, d.y) * 0.42);
                }
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
    }))
    mesh.renderOrder = -10
    mesh.frustumCulled = false
    return mesh
}

export const createSea = (p: Palette, wave: Texture) => {
    const material = new ShaderMaterial({
        transparent: true,
        uniforms: {
            ...fogUniforms(p),
            wave: {value: wave},
            time: {value: 0},
            sun: {value: p.sun},
            sunColor: {value: new Color(p.sunColor)},
            sea: {value: new Color(p.sea)},
            zenith: {value: new Color(p.zenith)},
            horizon: {value: new Color(p.horizon)},
            depths: {value: null as Texture | null},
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
            uniform sampler2D wave, depths;
            uniform float time;
            uniform vec3 sun, sunColor, sea, zenith, horizon;
            varying vec3 world;
            void main() {
                vec3 v = cameraPosition - world;
                float d = length(v);
                v /= d;
                vec4 a = texture2D(wave, world.xz / 31.0 + vec2(time * 0.018, time * 0.009));
                vec4 b = texture2D(wave, world.zx / 11.0 - vec2(time * 0.03, time * 0.014));
                vec4 c = texture2D(wave, world.xz / 260.0 + time * 0.002);
                vec2 slope = ((a.xy - 0.502) * 0.9 + (b.xy - 0.502) * 0.7 + (c.xy - 0.502)) * 0.5 / (1.0 + d * 0.004);
                vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
                float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
                vec3 r = reflect(-v, n);
                r.y = abs(r.y);
                // 水深(m)。浅いところは底が透け、波打ち際は泡立つ。
                float deep = max(0.0, -texture2D(depths, (world.xz + 480.0) / 960.0).r);
                if (abs(world.x) > 476.0 || abs(world.z) > 476.0) deep = 12.0;
                vec3 body = mix(sea * 2.1 + vec3(0.0, 0.07, 0.06), sea * (0.75 + 0.5 * c.a), smoothstep(0.2, 5.0, deep));
                vec3 color = mix(body, mix(horizon, zenith, pow(r.y, 0.55)), fresnel * 0.85);
                float s = max(dot(r, sun), 0.0);
                color += sunColor * (pow(s, 300.0) * 1.8 + pow(s, 40.0) * 0.16);
                float foam = smoothstep(0.55, 0.05, deep + (a.b - 0.5) * 0.9 + sin(time * 0.9 + c.b * 20.0) * 0.12);
                color = mix(color, vec3(0.92), foam * 0.75);
                float alpha = mix(0.5, 1.0, max(smoothstep(0.0, 2.6, deep), max(foam, fresnel)));
                gl_FragColor = vec4(color, alpha);
                #include <colorspace_fragment>
                float f = fogAt(d);
                gl_FragColor = vec4(mix(gl_FragColor.rgb, fogTint, f), mix(alpha, 1.0, f));
            }`,
    })
    const mesh = new Mesh(new PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), material)
    mesh.frustumCulled = false
    mesh.renderOrder = 1
    return {mesh, uniforms: material.uniforms}
}

export const createClouds = (p: Palette, puff: Texture) => {
    const puffs: { pos: Vector3, size: number, shade: number, spin: number }[] = []
    for (let i = 0; i < 26; i++) {
        // 空の奥に、島を囲むように並べる。
        const a = i / 26 * Math.PI * 2 + random(-0.1, 0.1)
        const far = random(900, 1500)
        const center = new Vector3(Math.cos(a) * far, random(190, 420), Math.sin(a) * far)
        const wide = random(70, 190)
        for (let k = 0; k < 8; k++) {
            const up = Math.random() ** 2
            puffs.push({
                pos: new Vector3(random(-1, 1) * wide * (1 - up * 0.6), up * wide * 0.45, random(-1, 1) * wide * (1 - up * 0.6)).add(center),
                size: random(0.55, 1) * wide * 0.95,
                shade: 0.35 + up * 0.65,
                spin: random(0, Math.PI * 2),
            })
        }
    }
    puffs.sort((a, b) => b.pos.lengthSq() - a.pos.lengthSq())
    const g = new InstancedBufferGeometry()
    const quad = new PlaneGeometry(1, 1)
    g.index = quad.index
    g.setAttribute("position", quad.getAttribute("position"))
    g.setAttribute("place", new InstancedBufferAttribute(new Float32Array(puffs.flatMap(({pos, size}) => [pos.x, pos.y, pos.z, size])), 4))
    g.setAttribute("look", new InstancedBufferAttribute(new Float32Array(puffs.flatMap(({shade, spin}) => [shade, spin])), 2))
    g.instanceCount = puffs.length
    const mesh = new Mesh(g, new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {puff: {value: puff}, lit: {value: new Color(p.cloudLit)}, dark: {value: new Color(p.cloudDark)}, haze: {value: new Color(p.fog)}},
        vertexShader: /* glsl */`
            attribute vec4 place;
            attribute vec2 look;
            varying vec2 tex;
            varying float shade, high;
            void main() {
                vec4 v = viewMatrix * vec4(place.xyz, 1.0);
                float s = sin(look.y), c = cos(look.y);
                v.xy += vec2(position.x * 1.35, position.y * 0.85) * place.w;
                tex = mat2(c, -s, s, c) * position.xy + 0.5;
                shade = look.x;
                high = position.y;
                gl_Position = projectionMatrix * v;
            }`,
        fragmentShader: /* glsl */`
            uniform sampler2D puff;
            uniform vec3 lit, dark, haze;
            varying vec2 tex;
            varying float shade, high;
            void main() {
                vec4 t = texture2D(puff, tex);
                float a = t.a * 0.75;
                if (a < 0.01) discard;
                vec3 c = mix(dark, lit, clamp(shade * 0.7 + high * 0.75 + (t.r - 0.45) * 0.8, 0.0, 1.0));
                gl_FragColor = vec4(mix(c, haze, 0.4), a);
                #include <colorspace_fragment>
            }`,
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = -5
    return mesh
}

// 安全地帯の壁
export const createWall = () => {
    const g = new CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0)
    const material = new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: {time: {value: 0}, radius: {value: 1}},
        vertexShader: /* glsl */`
            uniform float radius;
            varying vec3 world;
            varying float angle;
            void main() {
                vec4 w = modelMatrix * vec4(position, 1.0);
                world = w.xyz;
                angle = atan(position.z, position.x) * radius;
                gl_Position = projectionMatrix * viewMatrix * w;
            }`,
        fragmentShader: /* glsl */`
            uniform float time;
            varying vec3 world;
            varying float angle;
            void main() {
                float d = distance(cameraPosition, world);
                float up = clamp(world.y / 110.0, 0.0, 1.0);
                float lines = smoothstep(0.94, 1.0, sin(world.y * 1.1 - time * 1.7)) * 0.5
                    + smoothstep(0.96, 1.0, sin(angle * 0.5)) * 0.35;
                float a = (0.2 + lines * smoothstep(120.0, 10.0, d)) * (1.0 - up) * smoothstep(0.5, 6.0, d);
                gl_FragColor = vec4(vec3(0.22, 0.55, 1.0) * (1.0 + lines * 0.6), a);
            }`,
    })
    const mesh = new Mesh(g, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 4
    return {mesh, uniforms: material.uniforms}
}

// 草の株。数枚の葉を束ねる。
export const tuftGeometry = () => {
    const positions: number[] = []
    for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2 + 0.4
        const x = Math.cos(a) * 0.11
        const z = Math.sin(a) * 0.11
        const w = 0.028
        const lean = 0.17
        const h = 0.72 + (i * 7 % 5) * 0.07
        positions.push(
            x - Math.sin(a) * w, 0, z + Math.cos(a) * w,
            x + Math.sin(a) * w, 0, z - Math.cos(a) * w,
            x + Math.cos(a) * lean, h, z + Math.sin(a) * lean,
        )
    }
    const g = new InstancedBufferGeometry()
    g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
    g.setAttribute("normal", new BufferAttribute(new Float32Array(positions.map((_, i) => i % 3 === 1 ? 1 : 0)), 3))
    return g
}
