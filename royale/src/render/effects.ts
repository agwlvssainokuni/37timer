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
    BoxGeometry, CircleGeometry, Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh,
    Matrix4, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, type Texture, Vector3,
} from "three"
import {random, type Vec} from "../sim/math.ts"
import type {Surface} from "../sim/space.ts"
import type {Bullet} from "../sim/world.ts"

type Particle = {
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    age: number, life: number, size: number, grow: number, r: number, g: number, b: number, alpha: number,
    // 1: 光る(加算) / 0: 煙(通常の重ね)
    glow: number,
    spin: number,
    gravity: number,
}

const MAX = 1400
const FIRE = [0xfff2c0, 0xffc860, 0xff8a2a, 0xe2541c]
const DUST: Record<Surface, number> = {wall: 0xcfc6b4, wood: 0xa98a60, rock: 0xb5b0a5, ground: 0x9a8560, water: 0xe8f4f8}

// 煙・火花・土ぼこりを、まとめて1回で描く。
export class Particles {
    readonly mesh: Mesh
    private list: Particle[] = []
    private readonly place = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage)
    private readonly tint = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage)
    private readonly look = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(DynamicDrawUsage)
    private readonly geometry = new InstancedBufferGeometry()
    private readonly color = new Color()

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
                    near = smoothstep(0.2, 1.4, -v.z);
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
                    gl_FragColor = vec4(color.rgb * mix(0.72 + t.r * 0.55, 1.0, glow), 1.0);
                    #include <colorspace_fragment>
                    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - glow));
                }`,
        }))
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 5
    }

    clear() {
        this.list = []
    }

    private add({x, y, z}: Vec, v: Vec, life: number, size: number, grow: number, color: number, alpha: number, glow = 0, gravity = 0) {
        if (this.list.length >= MAX) {
            this.list.splice(0, 40)
        }
        const c = this.color.set(color)
        this.list.push({
            x, y, z, vx: v.x, vy: v.y, vz: v.z, age: 0, life, size, grow, r: c.r, g: c.g, b: c.b, alpha, glow, spin: random(0, 6.28), gravity,
        })
    }

    private spread(speed: number, n: Vec = {x: 0, y: 0, z: 0}, push = 0): Vec {
        const a = random(0, Math.PI * 2)
        const y = random(-1, 1)
        const r = Math.sqrt(1 - y * y)
        const s = speed * random(0.3, 1)
        return {x: Math.cos(a) * r * s + n.x * push, y: y * s + n.y * push, z: Math.sin(a) * r * s + n.z * push}
    }

    smoke(pos: Vec, size: number, color: number, life: number, alpha: number, rise = 0) {
        const v = this.spread(0.4)
        v.y += rise
        this.add(pos, v, life * random(0.8, 1.2), size, size * 2, color, alpha)
    }

    // 弾が当たったところの土ぼこり
    impact(pos: Vec, n: Vec, surface: Surface) {
        const color = DUST[surface]
        for (let i = 0; i < 4; i++) {
            this.add(pos, this.spread(0.9, n, random(0.5, 2)), random(0.3, 0.7), 0.16, 0.6, color, 0.6)
        }
        for (let i = 0; i < 4; i++) {
            this.add(pos, this.spread(1.8, n, random(1, 4)), random(0.25, 0.5), 0.045, 0, color, 0.9, 0, 9)
        }
        if (surface === "wall" || surface === "rock") {
            this.add(pos, {x: 0, y: 0, z: 0}, 0.07, 0.3, 0.1, 0xffe2a0, 0.9, 1)
        }
    }

    // 人に当たったところ。血ではなく、白い粉が舞う。
    hit(pos: Vec, head: boolean) {
        for (let i = 0; i < (head ? 9 : 5); i++) {
            this.add(pos, this.spread(1.6), random(0.25, 0.55), 0.13, 0.45, head ? 0xfff0b0 : 0xf6f1e6, 0.75)
        }
    }

    // 倒れたところに、緑の葉が散る。
    leaves(pos: Vec) {
        for (let i = 0; i < 26; i++) {
            const v = this.spread(2.6)
            v.y = Math.abs(v.y) + 1.4
            this.add(pos, v, random(0.8, 1.7), random(0.08, 0.17), 0, i % 3 ? 0x6fce7c : 0xbdf0a8, 1, 0, 4)
        }
    }

    clang(pos: Vec) {
        this.add(pos, {x: 0, y: 0, z: 0}, 0.1, 0.5, 0.3, 0xffe2a0, 1, 1)
        for (let i = 0; i < 12; i++) {
            this.add(pos, this.spread(5), random(0.15, 0.4), 0.05, 0, 0xffd070, 1, 1, 9)
        }
    }

    flash(pos: Vec, size: number) {
        this.add(pos, {x: 0, y: 0, z: 0}, 0.05, size, size * 0.5, 0xffd890, 1, 1)
        this.add(pos, this.spread(0.3), 0.5, size * 0.4, size, 0xd8d8d8, 0.2)
    }

    explosion(pos: Vec) {
        const p = {x: pos.x, y: pos.y + 0.5, z: pos.z}
        this.add(p, {x: 0, y: 0, z: 0}, 0.16, 11, 9, 0xfff0c8, 1, 1)
        for (let i = 0; i < 18; i++) {
            this.add(p, this.spread(8), random(0.3, 0.7), random(1.2, 2.4), 2.4, FIRE[i % FIRE.length], 0.9, 0.75)
        }
        for (let i = 0; i < 20; i++) {
            const v = this.spread(5)
            v.y = Math.abs(v.y) + 1
            this.add(p, v, random(1.4, 3.2), random(1.2, 2.4), 3.6, i % 3 ? 0x4a443e : 0x8a7a62, 0.6)
        }
        for (let i = 0; i < 26; i++) {
            const v = this.spread(17)
            v.y = Math.abs(v.y)
            this.add(p, v, random(0.4, 1), 0.12, 0, 0xffc060, 1, 1, 11)
        }
    }

    update(dt: number) {
        let n = 0
        for (const p of this.list) {
            p.age += dt
            if (p.age < p.life) {
                this.list[n++] = p
            }
        }
        this.list.length = n
        const drag = Math.exp(-2.2 * dt)
        this.list.forEach((p, i) => {
            p.vy -= p.gravity * dt
            const k = p.gravity > 0 ? 1 : drag
            p.vx *= k
            p.vy *= k
            p.vz *= k
            p.x += p.vx * dt
            p.y += p.vy * dt
            p.z += p.vz * dt
            const t = p.age / p.life
            this.place.setXYZW(i, p.x, p.y, p.z, Math.max(0.01, p.size + p.grow * Math.sqrt(t)))
            this.tint.setXYZW(i, p.r, p.g, p.b, p.alpha * (1 - t) ** (p.glow ? 1 : 1.3) * Math.min(1, t * 12 + 0.4))
            this.look.setXY(i, p.glow, p.spin + t * 0.5)
        })
        this.geometry.instanceCount = n
        for (const a of [this.place, this.tint, this.look]) {
            a.clearUpdateRanges()
            a.addUpdateRange(0, n * a.itemSize)
            a.needsUpdate = true
        }
    }
}

const FORWARD = new Vector3(0, 0, -1)
const TRACERS = 160
const MARKS = 90

// 弾の軌跡。目の位置から飛ぶ弾を、銃口から出たように見せる。
export class Tracers {
    readonly mesh = new InstancedMesh(
        new BoxGeometry(0.022, 0.022, 1),
        new MeshBasicMaterial({color: 0xffe9b0, transparent: true, opacity: 0.85, depthWrite: false}),
        TRACERS,
    )
    private readonly starts = new WeakMap<Bullet, { from: Vector3, offset: Vector3 }>()

    constructor() {
        this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 4
    }

    update(bullets: Bullet[], muzzleOf: (b: Bullet) => Vector3) {
        const m = new Matrix4()
        const dir = new Vector3()
        const head = new Vector3()
        const tail = new Vector3()
        const turn = new Quaternion()
        const size = new Vector3(1, 1, 1)
        let n = 0
        for (const b of bullets) {
            if (n >= TRACERS) {
                break
            }
            let start = this.starts.get(b)
            if (!start) {
                const from = new Vector3(b.by.pos.x, b.by.pos.y + b.by.tall - 0.12, b.by.pos.z)
                start = {from, offset: muzzleOf(b).sub(from)}
                this.starts.set(b, start)
            }
            head.set(b.pos.x, b.pos.y, b.pos.z)
            const flown = head.distanceTo(start.from)
            const length = Math.min(9, flown)
            dir.set(b.vel.x, b.vel.y, b.vel.z).normalize()
            tail.copy(head).addScaledVector(dir, -length)
            // 飛ぶにつれて、本当の弾道へ寄せる。
            head.addScaledVector(start.offset, Math.max(0, 1 - flown / 35))
            tail.addScaledVector(start.offset, Math.max(0, 1 - (flown - length) / 35))
            dir.copy(head).sub(tail)
            size.z = dir.length() || 0.01
            turn.setFromUnitVectors(FORWARD, dir.normalize())
            this.mesh.setMatrixAt(n++, m.compose(head.add(tail).multiplyScalar(0.5), turn, size))
        }
        this.mesh.count = n
        this.mesh.instanceMatrix.needsUpdate = true
    }
}

// 壁に残る弾のあと。古いものから消える。
export class Marks {
    readonly mesh = new InstancedMesh(
        new CircleGeometry(0.035, 7),
        new MeshBasicMaterial({color: 0x1c1a18, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2}),
        MARKS,
    )
    private next = 0

    constructor() {
        this.mesh.count = 0
        this.mesh.frustumCulled = false
    }

    clear() {
        this.mesh.count = 0
        this.next = 0
    }

    add(pos: Vec, n: Vec) {
        const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(n.x, n.y, n.z).normalize())
        const s = random(0.8, 1.5)
        this.mesh.setMatrixAt(this.next, new Matrix4().compose(
            new Vector3(pos.x + n.x * 0.006, pos.y + n.y * 0.006, pos.z + n.z * 0.006), turn, new Vector3(s, s, s),
        ))
        this.next = (this.next + 1) % MARKS
        this.mesh.count = Math.min(MARKS, this.mesh.count + 1)
        this.mesh.instanceMatrix.needsUpdate = true
    }
}
