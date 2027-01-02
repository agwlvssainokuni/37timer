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
    AMMO, type AmmoId, type Goods, GUNS, type GunId, type HealId, HEALS, MAX_GRENADES,
} from "./items.ts"
import {aimOf, mix, type Vec} from "./math.ts"

// 島に降りる37人。プレイヤーも敵も、同じControlsで動く。

export type Controls = {
    forward: number,
    right: number,
    yaw: number,
    pitch: number,
    sprint: boolean,
    jump: boolean,
    crouch: boolean,
    aim: boolean,
    fire: boolean,
    reload: boolean,
    // 持ち替え先。0と1が銃、2がフライパン。
    slot: number | null,
    use: boolean,
    heal: boolean,
    grenade: boolean,
}

export const IDLE: Controls = {
    forward: 0, right: 0, yaw: 0, pitch: 0, sprint: false, jump: false, crouch: false, aim: false,
    fire: false, reload: false, slot: null, use: false, heal: false, grenade: false,
}

export type Gun = { id: GunId, rounds: number, sight: boolean }
export type Mode = "plane" | "fall" | "chute" | "ground" | "dead"
export type Action = { kind: "reload" | "heal" | "swap" | "throw", left: number, total: number, heal?: HealId }

export const STAND = 1.72
export const CROUCH = 1.1
export const RADIUS = 0.33
export const PAN = 2

export class Actor {
    readonly id: number
    readonly name: string
    readonly bot: boolean
    readonly pos: Vec = {x: 0, y: 0, z: 0}
    readonly vel: Vec = {x: 0, y: 0, z: 0}
    yaw = 0
    pitch = 0
    // 反動によるずれ
    kickPitch = 0
    kickYaw = 0
    mode: Mode = "plane"
    tall = STAND
    duck = 0
    aiming = 0
    crouched = false
    sprinting = false
    grounded = false
    swimming = false

    hp = 100
    // 餃子弁当の効果の残り(秒)
    energy = 0
    helmet = {level: 0, left: 0}
    vest = {level: 0, left: 0}
    guns: [Gun | null, Gun | null] = [null, null]
    slot = PAN
    readonly ammo: Record<AmmoId, number> = {"9mm": 0, "12g": 0, "5.56": 0, "7.62": 0, ".300": 0}
    readonly heals: Record<HealId, number> = {bandage: 0, medkit: 0, bento: 0}
    grenades = 0

    action: Action | null = null
    cooldown = 0
    bloom = 0
    trigger = false
    // フライパンを振り始めてからの時間。振っていなければ負。
    swing = -1
    // 歩いた距離。足音と足の動きに使う。
    stride = 0
    lastShot = -99
    lastHurt = -99

    kills = 0
    dealt = 0
    headshots = 0
    rank = 0
    // 次に足元を調べるまでの時間
    pickWait = 0
    // 倒れてからの時間
    fallen = 0
    killer: Actor | null = null

    constructor(id: number, name: string, bot: boolean) {
        this.id = id
        this.name = name
        this.bot = bot
    }

    get alive() {
        return this.mode !== "dead"
    }

    get gun(): Gun | null {
        return this.slot === PAN ? null : this.guns[this.slot]
    }

    get eye(): Vec {
        return {x: this.pos.x, y: this.pos.y + this.tall - 0.12, z: this.pos.z}
    }

    get chest(): Vec {
        return {x: this.pos.x, y: this.pos.y + this.tall * 0.66, z: this.pos.z}
    }

    get aim(): Vec {
        return aimOf(this.yaw + this.kickYaw, this.pitch + this.kickPitch)
    }

    get speed() {
        return Math.hypot(this.vel.x, this.vel.z)
    }

    // 次に撃つ弾の散らばり(度)
    get spread() {
        const spec = this.gun && GUNS[this.gun.id]
        if (!spec) {
            return 0
        }
        const hip = spec.spread * (1 + this.speed * 0.13 + this.bloom * 0.7)
        const aimed = spec.aimed * (1 + this.speed * 0.25 + this.bloom * 0.5)
        return mix(hip, aimed, this.aiming) * (this.crouched ? 0.8 : 1) * (this.grounded ? 1 : 2.5)
    }

    // 弾が残っている銃か。
    loaded(gun: Gun | null): gun is Gun {
        return gun !== null && (gun.rounds > 0 || this.ammo[GUNS[gun.id].ammo] > 0)
    }

    get armed() {
        return this.guns.some((g) => this.loaded(g))
    }

    // いちばん必要な回復アイテム。
    bestHeal(): HealId | null {
        const {heals, hp} = this
        const order: HealId[] = hp > 75 ? ["bento", "bandage", "medkit"] : hp > 45 ? ["bandage", "medkit", "bento"] : ["medkit", "bandage", "bento"]
        return order.find((id) => heals[id] > 0 && (id === "bento" ? this.energy < 10 : hp < 100)) ?? null
    }

    // 拾って得をするか。敵の品物選びにも使うので、点数で返す。
    want(goods: Goods): number {
        switch (goods.type) {
            case "gun": {
                if (this.guns.some((g) => g?.id === goods.gun)) {
                    return 0
                }
                const {rank} = GUNS[goods.gun]
                if (this.guns.includes(null)) {
                    return this.armed ? 12 + rank * 5 : 90 + rank * 8
                }
                const lowest = Math.min(...this.guns.map((g) => g && this.loaded(g) ? GUNS[g.id].rank : 0))
                return this.bot ? Math.max(0, rank - lowest) * 14 : 0
            }
            case "ammo": {
                const space = AMMO[goods.ammo].max - this.ammo[goods.ammo]
                if (space <= 0) {
                    return 0
                }
                const uses = this.guns.some((g) => g && GUNS[g.id].ammo === goods.ammo)
                return uses ? (this.ammo[goods.ammo] < AMMO[goods.ammo].box * 2 ? 34 : 8) : 2
            }
            case "heal":
                return this.heals[goods.heal] < HEALS[goods.heal].max ? 12 : 0
            case "helmet":
            case "vest": {
                const mine = this[goods.type]
                return goods.level > mine.level ? (goods.level - mine.level) * 18 : goods.level === mine.level && goods.left > mine.left + 20 ? 8 : 0
            }
            case "sight":
                return this.sightSlot() ? 9 : 0
            case "grenade":
                return this.grenades < MAX_GRENADES ? 5 : 0
        }
    }

    // ドットサイトを付けられる銃。
    sightSlot() {
        return this.guns.filter((g): g is Gun => g !== null && !g.sight && !GUNS[g.id].scope && g.id !== "shotgun")
            .sort((a, b) => GUNS[b.id].rank - GUNS[a.id].rank)[0]
    }
}
