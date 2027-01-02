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

import {Color, DoubleSide, Group, Mesh, MeshLambertMaterial, type Texture} from "three"
import type {Ornament, Solid} from "../sim/buildings.ts"
import type {GameMap} from "../sim/map.ts"
import {at, Builder} from "./build.ts"

// 建物・橋・石垣。区画ごとに1つの形にまとめて、描画の回数を減らす。

const REGION = 96

const tint = (color: number, k: number) => new Color(color).multiplyScalar(k)

const addSolid = (b: Builder, s: Solid) => {
    const {x0, y0, z0, x1, y1, z1, color, inner} = s
    // 箱ごとのわずかな色むら
    const vary = 0.96 + (Math.sin(x0 * 3.1 + z0 * 5.7 + y0 * 2.3) + 1) * 0.035
    const face = (nx: number, nz: number) => inner && inner.x === nx && inner.z === nz ? inner.color : color
    // 壁の下のほうを少し暗くして、床との境目をはっきりさせる。
    const low = y1 - y0 > 1.2 ? 0.8 : 0.93
    const side = (nx: number, nz: number, corners: number[][]) => {
        const c = face(nx, nz)
        const dark = tint(c, vary * low)
        const light = tint(c, vary)
        b.quad(corners, [nx, 0, nz], [dark, dark, light, light], ([x, y, z]) => [(nx ? z : x) * 0.33, y * 0.33])
    }
    side(0, 1, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]])
    side(0, -1, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]])
    side(1, 0, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]])
    side(-1, 0, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]])
    const top = tint(color, vary * 1.04)
    b.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [top, top, top, top], ([x, , z]) => [x * 0.33, z * 0.33])
    const under = tint(color, vary * 0.9)
    b.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [under, under, under, under], ([x, , z]) => [x * 0.33, z * 0.33])
}

const addGable = (b: Builder, {x0, z0, x1, z1, y, h, alongX, color}: Extract<Ornament, { kind: "gable" }>) => {
    const light = tint(color, 1)
    const eave = tint(color, 0.8)
    const gableColor = tint(0xd8cdb8, 0.9)
    const quad = (corners: number[][], n: [number, number, number]) => {
        const length = Math.hypot(...n)
        b.quad(corners, [n[0] / length, n[1] / length, n[2] / length], [eave, eave, light, light], ([x, py, z]) => [(alongX ? x : z) * 0.5, py * 0.9])
    }
    const end = (a: number[], c: number[], d: number[], n: [number, number, number]) =>
        b.quad([a, c, d, d], n, [gableColor, gableColor, gableColor, gableColor], ([x, py, z]) => [(x + z) * 0.33, py * 0.33])
    const top = y + h
    if (alongX) {
        const m = (z0 + z1) / 2
        const run = (z1 - z0) / 2
        quad([[x0, y, z1], [x1, y, z1], [x1, top, m], [x0, top, m]], [0, run, h])
        quad([[x1, y, z0], [x0, y, z0], [x0, top, m], [x1, top, m]], [0, run, -h])
        end([x1, y, z1], [x1, y, z0], [x1, top, m], [1, 0, 0])
        end([x0, y, z0], [x0, y, z1], [x0, top, m], [-1, 0, 0])
    } else {
        const m = (x0 + x1) / 2
        const run = (x1 - x0) / 2
        quad([[x1, y, z1], [x1, y, z0], [m, top, z0], [m, top, z1]], [h, run, 0])
        quad([[x0, y, z0], [x0, y, z1], [m, top, z1], [m, top, z0]], [-h, run, 0])
        end([x0, y, z1], [x1, y, z1], [m, top, z1], [0, 0, 1])
        end([x1, y, z0], [x0, y, z0], [m, top, z0], [0, 0, -1])
    }
    const soffit = tint(0xb8ab94, 0.8)
    b.quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, -1, 0], [soffit, soffit, soffit, soffit], ([x, , z]) => [x * 0.33, z * 0.33])
}

// 焼き目のついた餃子。(nx, nz)の向きに立てかけて看板にするか、寝かせて並べる。
export const addGyoza = (b: Builder, x: number, y: number, z: number, size: number, nx: number, nz: number) => {
    const wall = nx !== 0 || nz !== 0
    const turn = Math.atan2(nx, nz)
    for (let i = -4; i <= 4; i++) {
        const t = i / 4
        // 三日月形に曲げて、ひだを付ける。
        const along = Math.sin(t * 1.15) * size
        const bend = (1 - Math.cos(t * 1.15)) * size * 0.75
        const r = size * (0.44 - t * t * 0.25)
        const right = wall ? Math.cos(turn) * along : along
        const back = wall ? -Math.sin(turn) * along : bend
        const up = wall ? -bend : 0
        b.sphere(r, (p) => p.y < y + up - r * 0.35 ? 0xb4702f : 0xf0dfb6,
            at(x + right + nx * 0.12, y + up, z + back + nz * 0.12), 8)
    }
}

const addOrnament = (b: Builder, o: Ornament) => {
    switch (o.kind) {
        case "gable":
            addGable(b, o)
            break
        case "cylinder":
            b.cylinder(o.top, o.r, o.h, o.color, at(o.x, o.y + o.h / 2, o.z), 20)
            break
        case "gyoza":
            addGyoza(b, o.x, o.y, o.z, o.size, o.nx, o.nz)
            break
    }
}

export const createTown = (map: GameMap, grain: Texture) => {
    const builders = new Map<string, Builder>()
    const builderAt = (x: number, z: number) => {
        const key = `${Math.floor(x / REGION)},${Math.floor(z / REGION)}`
        const b = builders.get(key) ?? new Builder()
        builders.set(key, b)
        return b
    }
    for (const s of map.solids) {
        if (!s.hidden) {
            addSolid(builderAt(s.x0, s.z0), s)
        }
    }
    for (const o of map.ornaments) {
        addOrnament(builderAt("x" in o ? o.x : o.x0, "z" in o ? o.z : o.z0), o)
    }
    const group = new Group()
    const material = new MeshLambertMaterial({vertexColors: true, map: grain, side: DoubleSide, shadowSide: DoubleSide})
    for (const b of builders.values()) {
        const mesh = new Mesh(b.build(), material)
        mesh.castShadow = true
        mesh.receiveShadow = true
        group.add(mesh)
    }
    return group
}
