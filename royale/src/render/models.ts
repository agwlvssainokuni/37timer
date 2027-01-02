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

import {type BufferGeometry, Color, DoubleSide, MeshLambertMaterial, type Texture, Vector3} from "three"
import type {Goods, GunId} from "../sim/items.ts"
import {at, Builder} from "./build.ts"
import {addGyoza} from "./town.ts"

// 銃・品物・人の形。単位はm。銃は-Zを向き、握りが原点。

const STEEL = 0x3b4046
const BLACK = 0x23272b
const WOOD = 0x8a5a34
const LEAF = 0x4f8a5b
const BRASS = 0xc9a24a

type GunModel = {
    geometry: BufferGeometry,
    // 銃口の位置と、照準線の高さ
    muzzle: [number, number, number],
    sight: number,
    // 左手を添える位置(前後)
    hold: number,
}

const rails = (b: Builder, y: number, z0: number, z1: number) => {
    for (let z = z0; z > z1; z -= 0.025) {
        b.box(0.022, 0.008, 0.013, BLACK, at(0, y, z))
    }
}

const GUN_BUILDERS: Record<GunId, () => GunModel> = {
    pistol: () => {
        const b = new Builder()
        b.box(0.03, 0.036, 0.19, STEEL, at(0, 0.058, -0.06))
        b.box(0.027, 0.03, 0.15, BLACK, at(0, 0.028, -0.05))
        b.box(0.028, 0.11, 0.046, WOOD, at(0, -0.035, 0.018, -0.22))
        b.box(0.006, 0.02, 0.05, BLACK, at(0, -0.002, -0.035))
        b.tube(0.008, 0.008, 0.02, BLACK, 0, 0.056, -0.162)
        b.box(0.004, 0.012, 0.006, 0xffffff, at(0, 0.081, -0.148))
        for (const s of [-1, 1]) {
            b.box(0.007, 0.012, 0.008, BLACK, at(s * 0.009, 0.081, 0.028))
        }
        return {geometry: b.build(), muzzle: [0, 0.056, -0.19], sight: 0.088, hold: 0.01}
    },
    smg: () => {
        const b = new Builder()
        b.box(0.042, 0.07, 0.27, STEEL, at(0, 0.045, -0.07))
        b.box(0.036, 0.045, 0.13, 0xd9a441, at(0, 0.045, -0.265))
        b.tube(0.011, 0.011, 0.14, BLACK, 0, 0.055, -0.38)
        b.tube(0.018, 0.018, 0.06, BLACK, 0, 0.055, -0.44)
        b.box(0.03, 0.11, 0.045, BLACK, at(0, -0.045, 0.02, -0.25))
        b.box(0.026, 0.17, 0.036, BLACK, at(0, -0.07, -0.13, 0.08))
        b.box(0.02, 0.018, 0.2, BLACK, at(0, 0.055, 0.16))
        b.box(0.028, 0.1, 0.022, BLACK, at(0, 0.03, 0.265))
        b.box(0.02, 0.01, 0.2, 0xd9a441, at(0, 0.086, -0.07))
        rails(b, 0.094, 0, -0.17)
        b.box(0.005, 0.03, 0.008, BLACK, at(0, 0.1, -0.31))
        for (const s of [-1, 1]) {
            b.box(0.005, 0.03, 0.01, BLACK, at(s * 0.012, 0.105, 0.03))
        }
        return {geometry: b.build(), muzzle: [0, 0.055, -0.49], sight: 0.117, hold: -0.25}
    },
    shotgun: () => {
        const b = new Builder()
        b.box(0.044, 0.07, 0.24, STEEL, at(0, 0.04, -0.06))
        b.tube(0.014, 0.014, 0.56, STEEL, 0, 0.062, -0.43)
        b.tube(0.013, 0.013, 0.46, BLACK, 0, 0.03, -0.38)
        b.box(0.048, 0.045, 0.19, WOOD, at(0, 0.03, -0.37))
        for (let i = 0; i < 5; i++) {
            b.box(0.05, 0.047, 0.006, 0x5f3d22, at(0, 0.03, -0.3 - i * 0.034))
        }
        b.box(0.034, 0.07, 0.12, WOOD, at(0, 0, 0.07, -0.45))
        b.box(0.038, 0.1, 0.25, WOOD, at(0, -0.025, 0.23, -0.1))
        b.box(0.04, 0.11, 0.02, BLACK, at(0, -0.038, 0.36, -0.1))
        b.box(0.006, 0.02, 0.06, BLACK, at(0, -0.005, -0.02))
        b.sphere(0.006, BRASS, at(0, 0.081, -0.7))
        return {geometry: b.build(), muzzle: [0, 0.062, -0.73], sight: 0.092, hold: -0.37}
    },
    rifle: () => {
        const b = new Builder()
        b.box(0.044, 0.078, 0.25, STEEL, at(0, 0.045, -0.06))
        b.box(0.05, 0.058, 0.24, LEAF, at(0, 0.052, -0.31))
        for (let i = 0; i < 6; i++) {
            b.box(0.053, 0.014, 0.022, 0x3b6b46, at(0, 0.052, -0.22 - i * 0.036))
        }
        b.tube(0.011, 0.011, 0.2, BLACK, 0, 0.058, -0.52)
        b.tube(0.017, 0.017, 0.055, BLACK, 0, 0.058, -0.62)
        b.box(0.03, 0.11, 0.045, BLACK, at(0, -0.045, 0.025, -0.3))
        b.box(0.028, 0.1, 0.056, BLACK, at(0, -0.035, -0.115, 0.1))
        b.box(0.028, 0.09, 0.054, BLACK, at(0, -0.12, -0.137, 0.32))
        b.tube(0.016, 0.016, 0.14, BLACK, 0, 0.045, 0.13)
        b.box(0.036, 0.1, 0.16, LEAF, at(0, 0.018, 0.24, -0.06))
        b.box(0.038, 0.12, 0.018, BLACK, at(0, 0.008, 0.325))
        b.box(0.026, 0.012, 0.25, BLACK, at(0, 0.088, -0.06))
        rails(b, 0.097, 0.05, -0.17)
        b.box(0.03, 0.008, 0.01, BLACK, at(0, 0.082, -0.44))
        b.box(0.005, 0.042, 0.007, BLACK, at(0, 0.104, -0.44))
        for (const s of [-1, 1]) {
            b.box(0.005, 0.034, 0.012, BLACK, at(s * 0.014, 0.11, 0.035))
            b.box(0.003, 0.022, 0.007, BLACK, at(s * 0.016, 0.115, -0.44))
        }
        return {geometry: b.build(), muzzle: [0, 0.058, -0.67], sight: 0.126, hold: -0.31}
    },
    sniper: () => {
        const b = new Builder()
        b.box(0.044, 0.06, 0.3, WOOD, at(0, 0.02, -0.08))
        b.box(0.042, 0.05, 0.3, WOOD, at(0, 0.022, -0.36))
        b.tube(0.02, 0.02, 0.28, STEEL, 0, 0.062, -0.06)
        b.tube(0.011, 0.014, 0.66, STEEL, 0, 0.062, -0.5)
        b.box(0.034, 0.08, 0.1, WOOD, at(0, -0.01, 0.09, -0.55))
        b.box(0.038, 0.1, 0.26, WOOD, at(0, -0.02, 0.25, -0.05))
        b.box(0.04, 0.115, 0.02, BLACK, at(0, -0.027, 0.385))
        b.tube(0.02, 0.02, 0.24, BLACK, 0, 0.125, -0.06, 14)
        b.tube(0.031, 0.022, 0.07, BLACK, 0, 0.125, -0.21, 14)
        b.tube(0.022, 0.028, 0.06, BLACK, 0, 0.125, 0.09, 14)
        b.box(0.014, 0.03, 0.025, BLACK, at(0, 0.095, -0.12))
        b.box(0.014, 0.03, 0.025, BLACK, at(0, 0.095, 0.01))
        b.cylinder(0.006, 0.006, 0.07, STEEL, at(0.045, 0.05, 0.03, 0, 0, 1.2))
        b.sphere(0.012, STEEL, at(0.08, 0.037, 0.03))
        return {geometry: b.build(), muzzle: [0, 0.062, -0.85], sight: 0.125, hold: -0.34}
    },
    special: () => {
        const b = new Builder()
        const body = 0x6b8f3a
        b.box(0.05, 0.085, 0.36, body, at(0, 0.02, -0.08))
        b.box(0.046, 0.05, 0.24, body, at(0, 0.03, -0.38))
        b.tube(0.014, 0.017, 0.7, STEEL, 0, 0.064, -0.62)
        b.box(0.05, 0.036, 0.09, BLACK, at(0, 0.064, -1.0))
        b.box(0.032, 0.11, 0.05, BLACK, at(0, -0.055, 0.05, -0.25))
        b.box(0.04, 0.07, 0.1, BLACK, at(0, -0.045, -0.12))
        b.box(0.044, 0.12, 0.24, body, at(0, -0.01, 0.24))
        b.box(0.03, 0.05, 0.12, BLACK, at(0, 0.02, 0.19))
        b.box(0.046, 0.14, 0.022, BLACK, at(0, -0.02, 0.37))
        b.tube(0.024, 0.024, 0.26, BLACK, 0, 0.135, -0.06, 14)
        b.tube(0.038, 0.026, 0.09, BLACK, 0, 0.135, -0.23, 14)
        b.tube(0.026, 0.032, 0.07, BLACK, 0, 0.135, 0.1, 14)
        b.box(0.016, 0.04, 0.03, BLACK, at(0, 0.1, -0.12))
        b.box(0.016, 0.04, 0.03, BLACK, at(0, 0.1, 0.01))
        for (const s of [-1, 1]) {
            b.cylinder(0.007, 0.007, 0.24, BLACK, at(s * 0.05, -0.05, -0.48, 0.5, 0, s * 0.35))
        }
        return {geometry: b.build(), muzzle: [0, 0.064, -1.06], sight: 0.135, hold: -0.34}
    },
}

const guns = new Map<GunId, GunModel>()
export const gunModel = (id: GunId): GunModel => {
    const model = guns.get(id) ?? GUN_BUILDERS[id]()
    guns.set(id, model)
    return model
}

// 銃の上に付けるドットサイト。枠の中央が照準線になる。
export const sightModel = () => {
    const b = new Builder()
    b.box(0.034, 0.012, 0.06, BLACK, at(0, -0.026, 0))
    b.box(0.046, 0.005, 0.02, BLACK, at(0, 0.024, 0))
    for (const s of [-1, 1]) {
        b.box(0.005, 0.05, 0.02, BLACK, at(s * 0.022, 0, 0))
    }
    return b.build()
}

export const panModel = () => {
    const b = new Builder()
    b.cylinder(0.15, 0.125, 0.035, (p) => p.y < -0.01 ? 0x2b2a2a : 0x3d3b3a, at(0, 0, -0.34, Math.PI / 2), 20)
    b.cylinder(0.118, 0.118, 0.006, 0x4f4b48, at(0, 0, -0.318, Math.PI / 2), 20)
    b.box(0.026, 0.02, 0.24, 0x2b2a2a, at(0, -0.02, -0.08, 0.2))
    b.box(0.032, 0.026, 0.13, WOOD, at(0, -0.008, 0.02, 0.2))
    return b.build()
}

export const grenadeModel = () => new Builder()
    .lump(0.05, 1, 0.05, 0x55704a)
    .cylinder(0.016, 0.02, 0.03, STEEL, at(0, 0.055, 0))
    .box(0.012, 0.06, 0.02, STEEL, at(0.03, 0.045, 0, 0, 0, 0.3))
    .build()

const SLEEVE = 0x5b6b4a
const GLOVE = 0x3a3f38

// 一人称で見える両腕。奥の手はz=holdの位置を支える。
export const handsModel = (hold: number | null) => {
    const b = new Builder()
    const arm = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
        const dx = hx - x
        const dy = hy - y
        const dz = hz - z
        const length = Math.hypot(dx, dy, dz)
        const yaw = Math.atan2(-dx, -dz)
        const pitch = Math.asin(dy / length)
        const middle = at((x + hx) / 2, (y + hy) / 2, (z + hz) / 2, pitch, yaw)
        b.add(new Builder().tube(0.036, 0.052, length, SLEEVE, 0, 0, 0, 9).build(), SLEEVE, middle)
        b.add(new Builder().tube(0.041, 0.043, 0.035, GLOVE, 0, 0, -length / 2 + 0.03, 9).build(), GLOVE, middle)
    }
    // 右手
    arm(0.15, -0.24, 0.4, 0.012, -0.055, 0.075)
    b.box(0.058, 0.08, 0.075, GLOVE, at(0.004, -0.05, 0.035, -0.25))
    b.box(0.02, 0.022, 0.06, GLOVE, at(0.022, -0.012, -0.01))
    if (hold !== null) {
        arm(-0.24, -0.3, hold + 0.42, -0.02, -0.025, hold + 0.05)
        b.box(0.075, 0.042, 0.085, GLOVE, at(0, -0.006, hold))
        for (const s of [-1, 1]) {
            b.box(0.016, 0.05, 0.075, GLOVE, at(s * 0.034, 0.022, hold))
        }
    }
    return b.build()
}

// ---- 落ちている品物 ----

const AMMO_COLORS = {"9mm": 0xd9a441, "12g": 0xb5483a, "5.56": 0x4f8a5b, "7.62": 0x6a7fa0, ".300": 0x8a5ab0}
const ARMOR_COLORS = [0, 0x8a8f7a, 0x55704a, 0x33363a]

export const goodsKey = (g: Goods) => {
    switch (g.type) {
        case "gun":
            return `gun:${g.gun}`
        case "ammo":
            return `ammo:${g.ammo}`
        case "heal":
            return `heal:${g.heal}`
        case "helmet":
        case "vest":
            return `${g.type}:${g.level}`
        default:
            return g.type
    }
}

const helmet = (b: Builder, level: number, y: number, r = 0.15) => {
    const c = ARMOR_COLORS[level]
    b.sphere(r, c, at(0, y, 0).scale(new Vector3(1, 0.9, 1.12)), 12)
    b.cylinder(r * 1.13, r * 1.16, 0.022, new Color(c).multiplyScalar(0.8).getHex(), at(0, y - r * 0.25, 0), 14)
    if (level === 3) {
        b.box(r * 1.3, r * 0.75, 0.03, 0x15181a, at(0, y - r * 0.35, -r))
    }
}

export const goodsModel = (g: Goods): BufferGeometry => {
    const b = new Builder()
    switch (g.type) {
        case "gun":
            // 横に寝かせる。
            return gunModel(g.gun).geometry.clone().rotateZ(Math.PI / 2).translate(0, 0.05, 0.1).scale(1.3, 1.3, 1.3)
        case "ammo": {
            const c = AMMO_COLORS[g.ammo]
            b.box(0.24, 0.14, 0.16, c, at(0, 0.07, 0))
            b.box(0.25, 0.03, 0.17, new Color(c).multiplyScalar(0.55).getHex(), at(0, 0.145, 0))
            for (let i = -1; i <= 1; i++) {
                b.cylinder(0.012, 0.016, 0.07, BRASS, at(i * 0.05, 0.19, 0))
            }
            break
        }
        case "heal":
            if (g.heal === "bento") {
                b.box(0.36, 0.07, 0.26, 0x8c2f2a, at(0, 0.035, 0))
                b.box(0.33, 0.01, 0.23, 0x2b2320, at(0, 0.072, 0))
                for (const z of [-0.06, 0.05]) {
                    addGyoza(b, -0.07, 0.1, z, 0.07, 0, 0)
                }
                b.box(0.11, 0.05, 0.2, 0xf6f2e8, at(0.1, 0.09, 0))
                b.sphere(0.018, 0xb5283a, at(0.1, 0.12, 0))
            } else if (g.heal === "medkit") {
                b.box(0.34, 0.2, 0.22, 0xf0ece4, at(0, 0.1, 0))
                b.box(0.05, 0.13, 0.232, 0xc8352f, at(0, 0.1, 0))
                b.box(0.13, 0.05, 0.232, 0xc8352f, at(0, 0.1, 0))
                b.box(0.05, 0.012, 0.13, 0xc8352f, at(0, 0.2, 0))
                b.box(0.13, 0.012, 0.05, 0xc8352f, at(0, 0.2, 0))
            } else {
                b.cylinder(0.065, 0.065, 0.09, 0xf0ece4, at(0, 0.045, 0), 14)
                b.cylinder(0.022, 0.022, 0.094, 0xc9bfae, at(0, 0.046, 0))
                b.cylinder(0.06, 0.06, 0.085, 0xe6dfd2, at(0.12, 0.043, 0.05), 14)
            }
            break
        case "helmet":
            helmet(b, g.level, 0.11, 0.17)
            break
        case "vest": {
            const c = ARMOR_COLORS[g.level]
            b.box(0.42, 0.12, 0.46, c, at(0, 0.07, 0))
            for (const s of [-1, 1]) {
                b.box(0.09, 0.1, 0.16, c, at(s * 0.14, 0.07, -0.28))
                b.box(0.13, 0.05, 0.13, new Color(c).multiplyScalar(0.75).getHex(), at(s * 0.1, 0.15, 0.1))
            }
            break
        }
        case "sight":
            return sightModel().scale(3.4, 3.4, 3.4).translate(0, 0.11, 0)
        case "grenade":
            return grenadeModel().scale(1.6, 1.6, 1.6).translate(0, 0.08, 0)
    }
    return b.build()
}

// 品物の種類を示す、足元の輪の色
export const goodsColor = (g: Goods) => {
    switch (g.type) {
        case "gun":
            return g.gun === "special" ? 0xffc53d : 0xffffff
        case "ammo":
            return 0xd9b45a
        case "heal":
            return 0xff8a80
        case "helmet":
        case "vest":
            return [0, 0x9fd0ff, 0x5aa9ff, 0xc07bff][g.level]
        default:
            return 0x86ffa9
    }
}

// ---- 人 ----

const SKIN = 0xe0b48e
const BOOT = 0x35302b

export const bodyParts = (shirt: number, pants: number) => {
    const torso = new Builder()
    torso.cylinder(0.19, 0.165, 0.34, shirt, at(0, 0.36, 0).scale(new Vector3(1.08, 1, 0.66)), 10)
    torso.cylinder(0.165, 0.17, 0.22, shirt, at(0, 0.11, 0).scale(new Vector3(1.05, 1, 0.72)), 10)
    torso.box(0.36, 0.045, 0.25, 0x6a5a48, at(0, 0.03, 0))
    torso.sphere(0.085, shirt, at(-0.19, 0.46, 0))
    torso.sphere(0.085, shirt, at(0.19, 0.46, 0))

    const head = new Builder()
    head.cylinder(0.05, 0.06, 0.1, SKIN, at(0, 0, 0.01))
    head.sphere(0.112, (p) => p.y > 0.17 || (p.z > 0.02 && p.y > 0.09) ? 0x2c2420 : SKIN, at(0, 0.13, 0).scale(new Vector3(0.92, 1.15, 1.02)), 14)
    for (const s of [-1, 1]) {
        head.box(0.026, 0.02, 0.01, 0x1c1a18, at(s * 0.04, 0.135, -0.108))
    }

    // 銃を構えた両腕。肩が原点。
    const arms = new Builder()
    const limb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, color: number) => {
        const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0)
        arms.add(new Builder().tube(r * 0.85, r, length, color, 0, 0, 0, 8).build(), color,
            at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.asin((y1 - y0) / length), Math.atan2(-(x1 - x0), -(z1 - z0))))
    }
    limb(0.21, 0, 0, 0.25, -0.22, -0.08, 0.055, shirt)
    limb(0.25, -0.22, -0.08, 0.11, -0.13, -0.27, 0.046, shirt)
    limb(-0.21, 0, 0, -0.18, -0.2, -0.18, 0.055, shirt)
    limb(-0.18, -0.2, -0.18, 0.05, -0.1, -0.5, 0.046, shirt)
    arms.sphere(0.045, SKIN, at(0.1, -0.12, -0.29), 8)
    arms.sphere(0.045, SKIN, at(0.06, -0.095, -0.53), 8)

    const thigh = new Builder().cylinder(0.088, 0.066, 0.46, pants, at(0, -0.21, 0), 9)
    const shin = new Builder()
        .cylinder(0.064, 0.05, 0.38, pants, at(0, -0.18, 0), 9)
        .box(0.1, 0.09, 0.25, BOOT, at(0, -0.385, -0.035))
    return {torso: torso.build(), head: head.build(), arms: arms.build(), thigh: thigh.build(), shin: shin.build()}
}

export const helmetModel = (level: number) => {
    const b = new Builder()
    helmet(b, level, 0.16, 0.128)
    return b.build()
}

export const vestModel = (level: number) => {
    const b = new Builder()
    const c = ARMOR_COLORS[level]
    b.cylinder(0.215, 0.2, 0.36, c, at(0, 0.33, 0).scale(new Vector3(1, 1, 0.72)), 10)
    for (const x of [-0.1, 0, 0.1]) {
        b.box(0.08, 0.1, 0.045, new Color(c).multiplyScalar(0.72).getHex(), at(x, 0.24, -0.165))
    }
    return b.build()
}

// 背負ったフライパン
export const backPanModel = () => panModel().rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 0.17)

export const chuteModel = () => {
    const b = new Builder()
    const CELLS = 11
    for (let i = 0; i < CELLS; i++) {
        const t = (i + 0.5) / CELLS * 2 - 1
        const a = t * 0.95
        // 四つ葉の緑と白の縞
        b.box(0.72, 0.34, 2.5, i % 2 ? 0xf1f4ea : 0x5fae63, at(Math.sin(a) * 3.4, 2.9 + Math.cos(a) * 2.9, 0.1, -0.1, 0, -a))
    }
    for (const x of [-2.6, -1.3, 1.3, 2.6]) {
        for (const z of [-0.9, 1]) {
            const length = Math.hypot(x, 4.4, z)
            b.cylinder(0.012, 0.012, length, 0xd8d8d0, at(x / 2, 3.55, z / 2, Math.asin(z / length), 0, -Math.asin(x / length)), 3)
        }
    }
    return b.build()
}

export const planeModel = () => {
    const b = new Builder()
    const body = 0x8b9a86
    b.tube(0.9, 2.2, 5, body, 0, 0, -11.5, 16)
    b.tube(2.2, 2.2, 14, body, 0, 0, -2, 16)
    b.tube(2.2, 0.7, 10, body, 0, 0.5, 10, 16)
    b.sphere(0.95, body, at(0, 0, -14), 14)
    b.box(2.4, 0.9, 1.4, 0x26323a, at(0, 1.2, -11.4, 0.35))
    b.box(34, 0.45, 3.6, body, at(0, 2, -2))
    b.box(13, 0.3, 2.3, body, at(0, 1.4, 13.6))
    b.box(0.35, 5, 3, body, at(0, 3.6, 13.6, -0.2))
    for (const x of [-10.5, -5.5, 5.5, 10.5]) {
        b.tube(0.55, 0.75, 4, 0x6f7d6c, x, 1.7, -3.6, 12)
        b.cylinder(1.9, 1.9, 0.04, 0x3d443e, at(x, 1.7, -5.7, Math.PI / 2), 18)
    }
    return b.build()
}

export const crateModel = () => {
    const b = new Builder()
    b.box(1.5, 1.1, 1.5, 0xb5483a, at(0, 0.55, 0))
    b.box(1.56, 0.14, 1.56, 0xe8e2d4, at(0, 1.05, 0))
    b.box(1.54, 0.14, 1.54, 0x8c3228, at(0, 0.12, 0))
    for (const s of [-1, 1]) {
        addGyoza(b, 0, 0.66, s * 0.75, 0.28, 0, s)
    }
    return b.build()
}

export const modelMaterial = (grain: Texture | null = null) => new MeshLambertMaterial({vertexColors: true, map: grain, side: DoubleSide})
