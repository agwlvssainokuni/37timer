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

import {Quaternion, Vector3} from "three"
import {DEG, random, UP} from "./math.ts"
import type {Unit} from "./unit.ts"
import type {World} from "./world.ts"

// 最後の敵、空中要塞「円盤」。皿の上に餃子が7つ並び、真ん中にコアがある。
export const PLATE_RADIUS = 260
export const GYOZA_RING = 165
export const GYOZA_COUNT = 7
const PLATE_HALF_THICKNESS = 16

export class Fortress {
    readonly pos = new Vector3()
    readonly vel = new Vector3()
    yaw = 0
    alive = true
    // 餃子をすべて壊すと、コアのふたが開く。
    open = false
    // コアを壊したあとの経過時間。
    sinking = 0
    readonly parts: Unit[] = []
    private readonly center: Vector3
    private phase = 0
    private cooldown = 7
    private gun = 0

    constructor(center: Vector3) {
        this.center = center
        this.pos.copy(center)
    }

    get quat() {
        return new Quaternion().setFromAxisAngle(UP, this.yaw)
    }

    toLocal(p: Vector3) {
        return p.clone().sub(this.pos).applyAxisAngle(UP, -this.yaw)
    }

    update(dt: number, w: World) {
        if (!this.alive) {
            this.sinking += dt
            this.vel.set(0, -8 - this.sinking * 14, 0)
            this.pos.addScaledVector(this.vel, dt)
            this.yaw += 0.02 * dt
            return
        }
        this.phase += dt * 0.022
        const next = new Vector3(Math.sin(this.phase) * 1500, Math.sin(this.phase * 2.3) * 120, Math.cos(this.phase) * 1500).add(this.center)
        this.vel.copy(next).sub(this.pos).divideScalar(dt)
        this.pos.copy(next)
        this.yaw += 3 * DEG * dt

        const gyozas = this.parts.filter((p) => p.kind === "gyoza")
        gyozas.forEach((p, i) => {
            const a = i / GYOZA_COUNT * Math.PI * 2
            this.attach(p, new Vector3(Math.cos(a) * GYOZA_RING, 34, Math.sin(a) * GYOZA_RING))
        })
        this.parts.filter((p) => p.kind === "core").forEach((p) => this.attach(p, new Vector3(0, 46, 0)))
        this.open = gyozas.every((p) => !p.alive)
        for (const p of this.parts) {
            if (p.kind === "core") {
                p.exposed = this.open
            }
        }
        this.attack(dt, w, gyozas.filter((p) => p.alive))
    }

    private attach(part: Unit, local: Vector3) {
        part.pos.copy(local).applyAxisAngle(UP, this.yaw).add(this.pos)
        part.vel.copy(this.vel)
    }

    private attack(dt: number, w: World, gyozas: Unit[]) {
        const dist = w.player.pos.distanceTo(this.pos)
        this.cooldown -= dt
        if (this.cooldown <= 0 && dist < 4200 && dist > 500 && w.mayAttack(3)) {
            this.cooldown = this.open ? 3.2 : 5
            const from = gyozas.length > 0 ? gyozas[Math.floor(Math.random() * gyozas.length)].pos : this.pos
            const dir = w.player.pos.clone().sub(from).normalize().multiplyScalar(0.5)
            dir.y += 0.9
            w.fireEnemyMissile(from.clone().setY(from.y + 40), dir.normalize(), 18.5 * DEG)
        }
        // 皿のふちの対空砲
        const before = Math.floor(this.gun / 0.14)
        this.gun = (this.gun + dt) % 3.6
        if (this.gun < 1.5 && Math.floor(this.gun / 0.14) !== before) {
            const a = random(0, Math.PI * 2)
            w.fireEnemyGun(new Vector3(Math.cos(a) * PLATE_RADIUS, 0, Math.sin(a) * PLATE_RADIUS).add(this.pos), 1500)
        }
    }

    // 皿を突き抜ける弾は、皿に当たって止まる。
    blocks(from: Vector3, to: Vector3) {
        if (!this.alive) {
            return false
        }
        const a = from.y - this.pos.y
        const b = to.y - this.pos.y
        if (a * b > 0 || a === b) {
            return false
        }
        const t = a / (a - b)
        return Math.hypot(from.x + (to.x - from.x) * t - this.pos.x, from.z + (to.z - from.z) * t - this.pos.z) < PLATE_RADIUS
    }

    hits(p: Vector3) {
        return Math.abs(p.y - this.pos.y) < PLATE_HALF_THICKNESS + 8 &&
            Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < PLATE_RADIUS
    }

    // 敵機が要塞にぶつからないよう、向きを外へずらす。
    avoid(pos: Vector3, dir: Vector3) {
        const away = pos.clone().sub(this.pos)
        const dist = away.length()
        if (this.alive && dist < 750) {
            dir.addScaledVector(away.divideScalar(dist), 1.4 * (1 - dist / 750) + 0.3)
        }
    }
}
