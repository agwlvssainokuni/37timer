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
import {clamp, DEG, forwardOf, random, steer} from "./math.ts"
import type {Fortress} from "./fortress.ts"
import type {World} from "./world.ts"

export type UnitKind =
    "fighter" | "ace" | "bomber" |
    "sam" | "aagun" | "radar" | "tank" | "ship" |
    "gyoza" | "core"

type Spec = { label: string, hp: number, radius: number, score: number, air: boolean }

export const SPECS: Record<UnitKind, Spec> = {
    fighter: {label: "HANE", hp: 100, radius: 15, score: 400, air: true},
    ace: {label: "TAISHO", hp: 400, radius: 15, score: 2000, air: true},
    bomber: {label: "SUI", hp: 200, radius: 30, score: 800, air: true},
    sam: {label: "SAM", hp: 80, radius: 18, score: 300, air: false},
    aagun: {label: "AA GUN", hp: 60, radius: 16, score: 200, air: false},
    radar: {label: "RADAR", hp: 150, radius: 24, score: 600, air: false},
    tank: {label: "OIL TANK", hp: 60, radius: 20, score: 200, air: false},
    ship: {label: "CRUISER", hp: 300, radius: 48, score: 900, air: false},
    gyoza: {label: "GYOZA", hp: 200, radius: 46, score: 1000, air: true},
    core: {label: "CORE", hp: 600, radius: 40, score: 5000, air: true},
}

const LOW_ALTITUDE = 170

type Mode = "patrol" | "attack" | "evade" | "extend"

export class Unit {
    readonly id: number
    readonly kind: UnitKind
    label: string
    readonly pos = new Vector3()
    readonly quat = new Quaternion()
    readonly vel = new Vector3()
    readonly radius: number
    hp: number
    alive = true
    // 撃墜後に煙を引いて落ちている残り時間。
    falling = 0
    // ロックオンできるか。
    exposed = true
    fortress: Fortress | null = null

    // 空中の敵の動き
    speed = 0
    turn = 0
    interval = 10
    // フレアでミサイルをかわす確率
    flare = 0
    private mode: Mode = "patrol"
    private timer = 0
    private threat = 0
    private cooldown = random(2, 8)
    private burst = 0
    private readonly dir = new Vector3(0, 0, 1)

    constructor(id: number, kind: UnitKind) {
        this.id = id
        this.kind = kind
        const {label, hp, radius} = SPECS[kind]
        this.label = label
        this.hp = hp
        this.radius = radius
    }

    get spec() {
        return SPECS[this.kind]
    }

    update(dt: number, w: World) {
        if (this.falling > 0) {
            this.fall(dt, w)
            return
        }
        if (!this.alive) {
            return
        }
        switch (this.kind) {
            case "fighter":
            case "ace":
                this.dogfight(dt, w)
                break
            case "bomber":
                steer(this.quat, this.dir, 10 * DEG, dt)
                this.advance(dt)
                this.shootGun(dt, w, 1100, 3)
                break
            case "ship":
                this.advance(dt)
                this.launch(dt, w, 3600, 14 * DEG)
                this.shootGun(dt, w, 1300, 2)
                break
            case "sam":
                this.launch(dt, w, 4000, 15 * DEG)
                break
            case "aagun":
                this.shootGun(dt, w, 1700, 2)
                break
        }
    }

    // 巡回の向きを決める(爆撃機と艦船)。
    course(heading: number, speed: number) {
        this.quat.setFromAxisAngle(new Vector3(0, 1, 0), -heading)
        this.dir.copy(forwardOf(this.quat))
        this.speed = speed
        this.vel.copy(this.dir).multiplyScalar(speed)
        return this
    }

    private advance(dt: number) {
        this.vel.copy(forwardOf(this.quat)).multiplyScalar(this.speed)
        this.pos.addScaledVector(this.vel, dt)
    }

    private fall(dt: number, w: World) {
        this.falling -= dt
        this.vel.y -= 40 * dt
        this.pos.addScaledVector(this.vel, dt)
        this.quat.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 3.2 * dt))
        if (this.falling <= 0 || this.pos.y < w.terrain.groundAt(this.pos.x, this.pos.z)) {
            this.falling = 0
            w.emit({type: "explosion", pos: this.pos.clone(), size: this.radius * 1.6})
        }
    }

    private dogfight(dt: number, w: World) {
        const {player} = w
        const toPlayer = player.pos.clone().sub(this.pos)
        const dist = toPlayer.length()
        toPlayer.divideScalar(dist || 1)
        const aim = forwardOf(this.quat).angleTo(toPlayer)
        const exposure = forwardOf(player.quat).angleTo(toPlayer.clone().negate())
        const hunted = w.isHunted(this)
        const chased = player.alive && ((exposure < 0.3 && dist < 1700 && aim > 1.2) || hunted)
        this.threat = clamp(this.threat + (chased ? dt : -dt), 0, 2)
        this.timer -= dt

        if (this.mode === "patrol") {
            if (dist < 5200 || hunted) {
                this.mode = "attack"
            }
        } else if (this.mode === "attack") {
            this.dir.copy(toPlayer).addScaledVector(player.vel, dist / 200000)
            if (dist < 320) {
                this.startManeuver("extend", toPlayer)
            } else if (this.threat > (hunted ? 0.5 : 1.3)) {
                this.startManeuver("evade", toPlayer)
            }
        } else if (this.timer <= 0) {
            if (this.threat > 0.6) {
                this.startManeuver("evade", toPlayer)
            } else {
                this.mode = "attack"
            }
        }

        const wanted = this.dir.clone().normalize()
        // 山や海面、高すぎる空、作戦空域の外を避ける。
        const ahead = this.pos.clone().addScaledVector(this.vel, 3)
        const ground = Math.max(w.terrain.groundAt(ahead.x, ahead.z), w.terrain.groundAt(this.pos.x, this.pos.z))
        if (Math.min(ahead.y, this.pos.y) < ground + 260) {
            wanted.y = Math.max(wanted.y, 0.75)
        } else if (this.pos.y > 5200) {
            wanted.y = Math.min(wanted.y, -0.3)
        }
        if (Math.hypot(this.pos.x, this.pos.z) > 9800) {
            wanted.set(-this.pos.x, 0, -this.pos.z).normalize()
        }
        w.fortress?.avoid(this.pos, wanted)
        const hard = this.mode === "evade" ? 1.5 : 1
        steer(this.quat, wanted.normalize(), this.turn * hard, dt)
        const speed = this.speed * (this.mode === "attack" && dist > 2400 ? 1.45 : 1)
        this.vel.copy(forwardOf(this.quat)).multiplyScalar(this.vel.length() + clamp(speed - this.vel.length(), -40 * dt, 40 * dt))
        this.pos.addScaledVector(this.vel, dt)

        this.cooldown -= dt
        if (this.mode === "attack" && this.cooldown <= 0 && aim < 0.3 && dist > 600 && dist < 3400 && w.mayAttack()) {
            this.cooldown = this.interval * random(0.8, 1.3)
            w.fireEnemyMissile(this.pos.clone().addScaledVector(forwardOf(this.quat), 20), forwardOf(this.quat), 17 * DEG)
        }
        if (this.mode === "attack" && aim < 0.12) {
            this.shootGun(dt, w, 800, 3)
        }
    }

    private startManeuver(mode: Mode, toPlayer: Vector3) {
        this.mode = mode
        this.timer = mode === "evade" ? random(1.6, 2.8) : random(2.5, 4)
        // プレイヤーから見て横へ急旋回する。
        const side = new Vector3(-toPlayer.z, 0, toPlayer.x).multiplyScalar(Math.random() < 0.5 ? 1 : -1)
        this.dir.copy(side).addScaledVector(toPlayer, mode === "evade" ? 0.25 : -0.5)
        this.dir.y += random(-0.5, 0.6)
        this.dir.normalize()
    }

    private launch(dt: number, w: World, range: number, turn: number) {
        this.cooldown -= dt
        if (this.cooldown > 0 || !w.mayAttack()) {
            return
        }
        const {pos} = w.player
        const to = pos.clone().sub(this.pos)
        const dist = to.length()
        // 低く飛ぶ相手は、レーダーで捉えられない。
        if (dist > range || dist < 500 || pos.y - w.terrain.groundAt(pos.x, pos.z) < LOW_ALTITUDE) {
            return
        }
        this.cooldown = this.interval * random(0.8, 1.4)
        w.fireEnemyMissile(this.pos.clone().setY(this.pos.y + 25), to.divideScalar(dist).add(new Vector3(0, 0.6, 0)).normalize(), turn)
    }

    // 撃っては休むを繰り返す。
    private shootGun(dt: number, w: World, range: number, rest: number) {
        const before = this.burst
        this.burst += dt
        if (this.burst > 1.2 + rest) {
            this.burst = 0
        }
        if (this.burst > 1.2 || Math.floor(before / 0.13) === Math.floor(this.burst / 0.13)) {
            return
        }
        w.fireEnemyGun(this.pos.clone().setY(this.pos.y + (this.spec.air ? 0 : 14)), range)
    }
}
