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
    BufferAttribute,
    BufferGeometry,
    Color,
    CustomBlending,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    Mesh,
    OneFactor,
    OneMinusSrcAlphaFactor,
    PlaneGeometry,
    ShaderMaterial,
    type Texture,
    Vector3,
} from "three"
import {random} from "../sim/math.ts"

type Particle = {
    pos: Vector3,
    vel: Vector3,
    age: number,
    life: number,
    size: number,
    grow: number,
    color: Color,
    alpha: number,
    // 1: 光る(加算) / 0: 煙(通常の重ね)
    glow: number,
    spin: number,
    gravity: number,
}

const MAX = 2600

const FIRE = [0xfff2c0, 0xffc860, 0xff8a2a, 0xe2541c]

// 煙・炎・火花をまとめて1回で描く。
export class Particles {
    readonly mesh: Mesh
    private list: Particle[] = []
    private readonly place = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage)
    private readonly tint = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage)
    private readonly look = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(DynamicDrawUsage)
    private readonly geometry = new InstancedBufferGeometry()

    constructor(puff: Texture) {
        const quad = new PlaneGeometry(1, 1)
        this.geometry.index = quad.index
        this.geometry.setAttribute("position", quad.getAttribute("position"))
        this.geometry.setAttribute("place", this.place)
        this.geometry.setAttribute("tint", this.tint)
        this.geometry.setAttribute("look", this.look)
        this.mesh = new Mesh(this.geometry, new ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: CustomBlending,
            blendSrc: OneFactor,
            blendDst: OneMinusSrcAlphaFactor,
            uniforms: {puff: {value: puff}},
            vertexShader: /* glsl */`
                attribute vec4 place;
                attribute vec4 tint;
                attribute vec2 look;
                varying vec2 tex;
                varying vec4 color;
                varying float glow, near;
                void main() {
                    vec4 v = viewMatrix * vec4(place.xyz, 1.0);
                    float s = sin(look.y), c = cos(look.y);
                    v.xy += mat2(c, -s, s, c) * position.xy * place.w;
                    tex = position.xy + 0.5;
                    color = tint;
                    glow = look.x;
                    near = smoothstep(3.0, 26.0, -v.z);
                    gl_Position = projectionMatrix * v;
                }`,
            fragmentShader: /* glsl */`
                uniform sampler2D puff;
                varying vec2 tex;
                varying vec4 color;
                varying float glow, near;
                void main() {
                    vec4 t = texture2D(puff, tex);
                    float core = smoothstep(0.5, 0.0, length(tex - 0.5));
                    float a = mix(t.a, core * core, glow) * color.a * near;
                    if (a < 0.004) discard;
                    vec3 c = color.rgb * mix(0.72 + t.r * 0.55, 1.0, glow);
                    gl_FragColor = vec4(c, 1.0);
                    #include <colorspace_fragment>
                    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - glow));
                }`,
        }))
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 3
    }

    private add(pos: Vector3, vel: Vector3, life: number, size: number, grow: number, color: number, alpha: number, glow = 0, gravity = 0) {
        if (this.list.length >= MAX) {
            this.list.splice(0, 40)
        }
        this.list.push({
            pos: pos.clone(), vel, age: 0, life, size, grow, color: new Color(color), alpha, glow, spin: random(0, 6.28), gravity,
        })
    }

    private scatter(speed: number) {
        return new Vector3(random(-1, 1), random(-1, 1), random(-1, 1)).normalize().multiplyScalar(speed * random(0.3, 1))
    }

    smoke(pos: Vector3, size: number, color = 0xe8ecf0, life = 1.7, alpha = 0.5) {
        this.add(pos, this.scatter(2), life * random(0.8, 1.2), size, size * 1.6, color, alpha)
    }

    flame(pos: Vector3, size: number, life = 0.25) {
        this.add(pos, this.scatter(3), life, size, -size, 0xffb050, 0.9, 1)
    }

    spark(pos: Vector3) {
        this.add(pos, this.scatter(10), 0.16, 12, 10, 0xffe2a0, 1, 1)
        for (let i = 0; i < 4; i++) {
            this.add(pos, this.scatter(90), 0.35, 2.6, 0, 0xffd070, 1, 1, 60)
        }
    }

    flare(pos: Vector3, vel: Vector3) {
        for (let i = 0; i < 7; i++) {
            const v = this.scatter(55).add(vel.clone().multiplyScalar(0.4))
            this.add(pos, v, random(1, 1.9), 15, -4, 0xffe9b0, 1, 1, 70)
            this.add(pos, v.clone(), 1.6, 7, 12, 0xd8d8d8, 0.35, 0, 60)
        }
    }

    explosion(pos: Vector3, size: number) {
        this.add(pos, new Vector3(), 0.22, size * 7, size * 10, 0xfff0c8, 1, 1)
        const n = Math.min(26, 8 + Math.floor(size / 4))
        for (let i = 0; i < n; i++) {
            this.add(pos, this.scatter(size * 1.7), random(0.45, 1), size * random(1.2, 2.1), size * 1.5, FIRE[i % FIRE.length], 0.85, 0.75)
        }
        for (let i = 0; i < n * 0.8; i++) {
            this.add(pos, this.scatter(size * 1.1).add(new Vector3(0, size * 0.3, 0)), random(1.6, 3.4), size * random(1, 1.9), size * 1.6, i % 3 ? 0x3a3532 : 0x6e625a, 0.62)
        }
        for (let i = 0; i < n * 0.7; i++) {
            this.add(pos, this.scatter(size * 7), random(0.6, 1.4), size * 0.22, 0, 0xffc060, 1, 1, 50)
        }
    }

    update(dt: number) {
        this.list = this.list.filter((p) => {
            p.age += dt
            return p.age < p.life
        })
        this.list.forEach((p, i) => {
            p.vel.y -= p.gravity * dt
            p.vel.multiplyScalar(Math.exp(-(p.gravity > 0 ? 0.5 : 1.8) * dt))
            p.pos.addScaledVector(p.vel, dt)
            const t = p.age / p.life
            this.place.setXYZW(i, p.pos.x, p.pos.y, p.pos.z, Math.max(0.1, p.size + p.grow * Math.sqrt(t)))
            this.tint.setXYZW(i, p.color.r, p.color.g, p.color.b, p.alpha * (1 - t) ** (p.glow ? 0.8 : 1.3))
            this.look.setXY(i, p.glow, p.spin)
        })
        this.geometry.instanceCount = this.list.length
        this.place.needsUpdate = true
        this.tint.needsUpdate = true
        this.look.needsUpdate = true
    }
}

const POINTS = 48

// 急旋回したときに翼の先から伸びる、細い雲。
export class Vapor {
    readonly mesh: Mesh
    private readonly history: { pos: Vector3, side: Vector3, alpha: number }[] = []
    private readonly position = new BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(DynamicDrawUsage)
    private readonly alpha = new BufferAttribute(new Float32Array(POINTS * 2), 1).setUsage(DynamicDrawUsage)
    private wait = 0

    constructor() {
        const g = new BufferGeometry()
        g.setAttribute("position", this.position)
        g.setAttribute("alpha", this.alpha)
        const index: number[] = []
        for (let i = 0; i < POINTS - 1; i++) {
            index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
        }
        g.setIndex(index)
        this.mesh = new Mesh(g, new ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            vertexShader: /* glsl */`
                attribute float alpha;
                varying float a;
                void main() { a = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
            fragmentShader: /* glsl */`
                varying float a;
                void main() { gl_FragColor = vec4(1.0, 1.0, 1.0, a); }`,
        }))
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 3
    }

    update(dt: number, tip: Vector3, side: Vector3, strength: number) {
        this.wait -= dt
        if (this.wait <= 0 || this.history.length === 0) {
            this.wait = 0.025
            this.history.unshift({pos: tip.clone(), side: side.clone(), alpha: strength})
            this.history.length = Math.min(this.history.length, POINTS)
        } else {
            this.history[0].pos.copy(tip)
        }
        for (let i = 0; i < POINTS; i++) {
            const h = this.history[Math.min(i, this.history.length - 1)]
            const width = 0.1 + i * 0.009
            const p = h.pos
            const s = h.side
            this.position.setXYZ(i * 2, p.x - s.x * width, p.y - s.y * width, p.z - s.z * width)
            this.position.setXYZ(i * 2 + 1, p.x + s.x * width, p.y + s.y * width, p.z + s.z * width)
            const a = i >= this.history.length ? 0 : h.alpha * (1 - i / POINTS) * 0.5
            this.alpha.setX(i * 2, a)
            this.alpha.setX(i * 2 + 1, a)
        }
        this.position.needsUpdate = true
        this.alpha.needsUpdate = true
    }
}
