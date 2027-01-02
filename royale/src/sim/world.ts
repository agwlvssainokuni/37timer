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

import {type Action, Actor, type Controls, CROUCH, PAN, RADIUS, STAND} from "./actor.ts"
import {Brain} from "./brain.ts"
import {
    AMMO, type AmmoId, DURABILITY, dropLoot, type Goods, GUARD, GUNS, type GunId, type HealId, HEALS, type Item, MAX_GRENADES, rollLoot,
} from "./items.ts"
import type {GameMap} from "./map.ts"
import {clamp, DEG, distance, follow, GRAVITY, mix, pick, type Point, random, type Vec} from "./math.ts"
import {STEP} from "./nav.ts"
import type {Surface} from "./space.ts"
import {Zone} from "./zone.ts"

export const PLAYERS = 37
const SEA_LINE = -1.25
const PLANE_SPEED = 46
const PLANE_REACH = 430
export const PLANE_HEIGHT = 260
const CHUTE_HEIGHT = 75
// これより低くなると、自分でパラシュートを開ける。
export const CHUTE_LIMIT = 170
const FALL_SPEED = 34
const CHUTE_SPEED = 8
const FUSE = 3
// 敵どうしで与えるダメージの割合。終盤まで人数が残るように弱めている。
const RIVALRY = 0.5
const BLAST = 9

const NAMES = [
    "焼き餃子", "水餃子", "蒸し餃子", "揚げ餃子", "羽根つき", "ラー油", "酢醤油", "にんにく", "白菜", "ニラ職人",
    "三つ葉", "シロツメクサ", "豚ひき肉", "皮から手作り", "大葉", "えび餃子", "チーズ入り", "酢こしょう", "ゆず胡椒", "小籠包",
    "春巻き", "シュウマイ", "ワンタン", "麻婆豆腐", "炒飯大盛り", "回鍋肉", "青椒肉絲", "杏仁豆腐", "ごま団子", "担々麺",
    "天津飯", "エビチリ", "もやし", "生ビール", "ライス小", "替え玉", "おかわり", "鉄鍋", "強火の人", "弱火でじっくり",
    "焦げ目", "ひだ職人", "円盤", "焼き場の主", "中華鍋", "れんげ", "割りばし", "紙エプロン",
]

export type Difficulty = "easy" | "normal" | "hard"
// プレイヤーに対する敵の手加減。
type Rules = { error: number, reaction: number, damage: number, sight: number }
export const RULES: Record<Difficulty, Rules> = {
    easy: {error: 2.6, reaction: 0.7, damage: 0.4, sight: 0.6},
    normal: {error: 1.3, reaction: 0.25, damage: 0.8, sight: 0.85},
    hard: {error: 0.9, reaction: 0, damage: 1, sight: 1},
}

export type Bullet = { pos: Vec, vel: Vec, by: Actor, gun: GunId, left: number, first: boolean, whizzed: boolean }
export type Grenade = { pos: Vec, vel: Vec, by: Actor, left: number }
export type Crate = { x: number, y: number, z: number, landed: boolean, age: number }
export type Part = "head" | "body" | "legs"

export type GameEvent =
    { type: "shot", by: Actor, gun: GunId } |
    { type: "swing", by: Actor } |
    { type: "impact", pos: Vec, normal: Vec, surface: Surface } |
    { type: "hit", target: Actor, by: Actor | null, pos: Vec, part: Part, amount: number } |
    { type: "clang", pos: Vec } |
    { type: "whiz", pos: Vec } |
    { type: "kill", target: Actor, by: Actor | null, how: string, head: boolean } |
    { type: "boom", pos: Vec } |
    { type: "bounce", pos: Vec } |
    { type: "action", by: Actor, kind: Action["kind"] } |
    { type: "step", by: Actor, surface: "grass" | "floor" | "water" } |
    { type: "land", by: Actor, hard: boolean } |
    { type: "chute", by: Actor } |
    { type: "pickup", by: Actor, goods: Goods } |
    { type: "empty", by: Actor } |
    { type: "zone", kind: "shrink" | "wait" } |
    { type: "drop" } |
    { type: "end", won: boolean }

export class World {
    readonly map: GameMap
    rules: Rules
    readonly player: Actor
    readonly actors: Actor[] = []
    readonly zone = new Zone()
    readonly bullets: Bullet[] = []
    readonly grenades: Grenade[] = []
    readonly crates: Crate[] = []
    items: Item[] = []
    // 品物が増減するたびに増える番号。描画の更新に使う。
    itemsVersion = 0
    time = 0
    state: "playing" | "won" | "lost" = "playing"
    // 輸送機の位置と向き
    readonly plane = {x: 0, z: 0, dx: 0, dz: 0, gone: false}
    // 足元の、拾い替えられる銃
    offer: Item | null = null
    private readonly brains = new Map<Actor, Brain>()
    private readonly landings = new Map<Actor, { at: Point, jump: number }>()
    private readonly start: Point
    private events: GameEvent[] = []
    private serial = 0

    constructor(map: GameMap, difficulty: Difficulty, playerName = "あなた") {
        this.map = map
        this.rules = RULES[difficulty]
        this.player = new Actor(0, playerName, false)
        this.actors.push(this.player)
        const names = [...NAMES].sort(() => Math.random() - 0.5)
        for (let i = 1; i < PLAYERS; i++) {
            this.addBot(new Actor(i, names[i], true))
        }
        // 島の中央付近を横切る。
        const a = random(0, Math.PI * 2)
        const offset = random(-90, 90)
        this.plane.dx = Math.cos(a)
        this.plane.dz = Math.sin(a)
        this.start = {
            x: -this.plane.dx * PLANE_REACH - this.plane.dz * offset,
            z: -this.plane.dz * PLANE_REACH + this.plane.dx * offset,
        }
        this.movePlane()
        for (const bot of this.brains.keys()) {
            this.planLanding(bot)
        }
        for (const spot of map.loot) {
            if (Math.random() < 0.88) {
                this.scatter(spot, rollLoot(), 0.7)
            }
        }
    }

    // プレイヤーの操作も任せるときに使う(難易度の検証用)。
    addBot(actor: Actor) {
        this.brains.set(actor, new Brain(actor))
        if (!this.actors.includes(actor)) {
            this.actors.push(actor)
        }
        return actor
    }

    get alive() {
        return this.actors.reduce((n, a) => n + Number(a.alive), 0)
    }

    get planePath(): [Point, Point] {
        const {start, plane} = this
        return [start, {x: start.x + plane.dx * PLANE_REACH * 2, z: start.z + plane.dz * PLANE_REACH * 2}]
    }

    drain() {
        const {events} = this
        this.events = []
        return events
    }

    private emit(event: GameEvent) {
        this.events.push(event)
    }

    step(dt: number, controls: Controls) {
        this.time += dt
        this.movePlane()
        for (const actor of this.actors) {
            if (!actor.alive) {
                actor.fallen += dt
                continue
            }
            const brain = this.brains.get(actor)
            if (actor.mode !== "ground") {
                this.fly(actor, controls, dt)
                continue
            }
            this.act(actor, brain ? brain.think(this, dt) : controls, dt)
        }
        this.moveBullets(dt)
        this.moveGrenades(dt)
        this.moveCrates(dt)
        this.moveZone(dt)
        this.updateOffer()
        if (this.state === "playing") {
            if (!this.player.alive) {
                this.state = "lost"
                this.emit({type: "end", won: false})
            } else if (this.alive === 1) {
                this.state = "won"
                this.player.rank = 1
                this.emit({type: "end", won: true})
            }
        }
    }

    // ---- 降下 ----

    private movePlane() {
        const {plane, start, time} = this
        const t = time * PLANE_SPEED
        plane.x = start.x + plane.dx * t
        plane.z = start.z + plane.dz * t
        plane.gone = t > PLANE_REACH * 2 + 500
    }

    private planLanding(actor: Actor) {
        const {nav, space, sites} = this.map
        const {plane, start} = this
        const bold = Math.random() < 0.25
        for (let n = 0; n < 60; n++) {
            const s = pick(sites)
            const p = nav.nearest({x: random(s.x0 - 7, s.x1 + 7), z: random(s.z0 - 7, s.z1 + 7)}, 3)
            if (!p || space.ceilingAt(p.x, p.z, this.map.terrain.heightAt(p.x, p.z) + 1) < Infinity) {
                continue
            }
            // 航路の上で、着地点にいちばん近い場所から飛び降りる。
            const along = (p.x - start.x) * plane.dx + (p.z - start.z) * plane.dz
            const jump = clamp(along / PLANE_SPEED + random(-2.4, 1), 2, PLANE_REACH * 2 / PLANE_SPEED - 0.5)
            const from = {x: start.x + plane.dx * jump * PLANE_SPEED, z: start.z + plane.dz * jump * PLANE_SPEED}
            // 着いてすぐの撃ち合いが増えすぎないよう、ほどよく散らばる。
            const gap = bold ? 9 : 27
            const crowded = [...this.landings.values()].some(({at}) => distance(at, p) < gap)
            if ((distance(from, p) < 250 && !crowded) || n > 50) {
                this.landings.set(actor, {at: p, jump})
                return
            }
        }
    }

    private fly(actor: Actor, controls: Controls, dt: number) {
        const {pos, vel} = actor
        const landing = this.landings.get(actor)
        if (actor.mode === "plane") {
            Object.assign(pos, {x: this.plane.x, y: PLANE_HEIGHT - 4, z: this.plane.z})
            actor.yaw = landing ? 0 : controls.yaw
            actor.pitch = landing ? 0 : controls.pitch
            const over = this.time * PLANE_SPEED
            if (landing ? this.time >= landing.jump : ((controls.jump || controls.use) && over > 60) || over >= PLANE_REACH * 2) {
                actor.mode = "fall"
                Object.assign(vel, {x: this.plane.dx * 20, y: 0, z: this.plane.dz * 20})
            }
            return
        }
        const ground = Math.max(SEA_LINE, this.map.space.floorAt(pos.x, pos.z, pos.y + 0.5))
        const height = pos.y - ground
        const falling = actor.mode === "fall"
        let down = falling ? FALL_SPEED : CHUTE_SPEED
        if (landing) {
            // 着地点の真上に早めに着き、最後はまっすぐ降りる。
            const left = (falling ? Math.max(0, height - CHUTE_HEIGHT) / FALL_SPEED + CHUTE_HEIGHT / CHUTE_SPEED : height / CHUTE_SPEED) - 2.4
            const dx = landing.at.x - pos.x
            const dz = landing.at.z - pos.z
            const k = Math.min(1 / Math.max(left, 0.25), 30 / (Math.hypot(dx, dz) || 1))
            vel.x = mix(vel.x, dx * k, follow(3, dt))
            vel.z = mix(vel.z, dz * k, follow(3, dt))
            actor.yaw = Math.atan2(-vel.x, -vel.z)
        } else {
            actor.yaw = controls.yaw
            actor.pitch = controls.pitch
            // 下を向くほど速く落ち、前を向くほど遠くへ飛ぶ。
            const dive = clamp(-actor.pitch / 1.2, 0, 1)
            const reach = falling ? mix(26, 9, dive) : 12
            down = falling ? mix(29, 52, dive) : mix(6.5, 10.5, clamp(controls.forward, 0, 1) * dive)
            const sin = Math.sin(actor.yaw)
            const cos = Math.cos(actor.yaw)
            const k = follow(falling ? 1.6 : 2.2, dt)
            vel.x = mix(vel.x, (-sin * controls.forward + cos * controls.right) * reach, k)
            vel.z = mix(vel.z, (-cos * controls.forward - sin * controls.right) * reach, k)
            if (falling && (controls.jump || controls.use) && height < CHUTE_LIMIT) {
                this.openChute(actor)
            }
        }
        vel.y = mix(vel.y, -down, follow(falling ? 1.4 : 2.6, dt))
        pos.x += vel.x * dt
        pos.y += vel.y * dt
        pos.z += vel.z * dt
        if (!landing) {
            this.map.space.push(pos, RADIUS, pos.y + 0.4, pos.y + STAND)
        }
        if (falling && height < CHUTE_HEIGHT) {
            this.openChute(actor)
        }
        if (pos.y <= ground) {
            pos.y = ground
            vel.y = 0
            actor.mode = "ground"
            actor.grounded = true
            this.emit({type: "land", by: actor, hard: false})
        }
    }

    private openChute(actor: Actor) {
        actor.mode = "chute"
        this.emit({type: "chute", by: actor})
    }

    // ---- 地上での動き ----

    private act(a: Actor, c: Controls, dt: number) {
        a.yaw = c.yaw
        a.pitch = clamp(c.pitch, -1.5, 1.5)
        a.energy = Math.max(0, a.energy - dt)
        if (a.energy > 0 && a.hp < 100) {
            a.hp = Math.min(100, a.hp + dt * 1.1)
        }
        this.walk(a, c, dt)
        this.handle(a, c, dt)
        this.collect(a, c, dt)
    }

    private walk(a: Actor, c: Controls, dt: number) {
        const {space, terrain} = this.map
        const {pos, vel} = a
        const length = Math.max(1, Math.hypot(c.forward, c.right))
        const forward = c.forward / length
        const right = c.right / length

        a.duck = Math.max(0, a.duck - dt)
        a.crouched = (c.crouch || a.duck > 0) && !a.swimming
        // 天井が低いところでは、自動でしゃがむ。
        const room = space.ceilingAt(pos.x, pos.z, pos.y + 0.8) - pos.y - 0.04
        const tall = clamp(a.crouched ? CROUCH : STAND, 0.9, Math.max(0.9, room))
        a.tall += clamp(tall - a.tall, -8 * dt, 6 * dt)

        a.sprinting = c.sprint && forward > 0.5 && !a.crouched && !a.swimming && !c.fire && !c.aim && a.action?.kind !== "heal"
        const fast = a.swimming ? 2.8 : a.crouched ? 2.2 : a.aiming > 0.5 ? 2.5 : a.sprinting ? 6.6 : 4.5
        const speed = fast * (a.action?.kind === "heal" ? 0.5 : 1) * (a.energy > 0 ? 1.08 : 1)
        const sin = Math.sin(a.yaw)
        const cos = Math.cos(a.yaw)
        const k = follow(a.grounded || a.swimming ? 12 : 2, dt)
        vel.x += ((-sin * forward + cos * right) * speed - vel.x) * k
        vel.z += ((-cos * forward - sin * right) * speed - vel.z) * k
        if (c.jump && a.grounded && !a.swimming) {
            vel.y = 5.7
            a.grounded = false
        }

        const step = a.grounded ? STEP : 0.35
        pos.x += vel.x * dt
        pos.z += vel.z * dt
        if (!a.grounded && a.tall > CROUCH + 0.02) {
            // 窓枠を飛び越えるときは、身をかがめて通り抜ける。
            const probe = {x: pos.x, z: pos.z}
            if (space.push(probe, RADIUS, pos.y + step, pos.y + a.tall)) {
                Object.assign(probe, {x: pos.x, z: pos.z})
                if (!space.push(probe, RADIUS, pos.y + step, pos.y + CROUCH)) {
                    a.tall = CROUCH
                    a.duck = 0.4
                }
            }
        }
        space.push(pos, RADIUS, pos.y + step, pos.y + a.tall)
        space.push(pos, RADIUS, pos.y + step, pos.y + a.tall)

        vel.y -= GRAVITY * dt
        let y = pos.y + vel.y * dt
        const solid = space.floorAt(pos.x, pos.z, pos.y + step)
        const floor = Math.max(SEA_LINE, solid)
        if (a.grounded && vel.y <= 0 && floor > pos.y - 0.45) {
            y = floor
            vel.y = 0
        } else if (y <= floor) {
            const impact = -vel.y
            y = floor
            vel.y = 0
            if (!a.grounded) {
                a.grounded = true
                this.emit({type: "land", by: a, hard: impact > 9})
                if (impact > 12.5 && solid >= SEA_LINE) {
                    this.hurt(a, (impact - 12.5) * 9, null, "落下", "legs")
                }
            }
        } else {
            a.grounded = false
            const ceiling = space.ceilingAt(pos.x, pos.z, pos.y + a.tall - 0.15)
            if (vel.y > 0 && y + a.tall > ceiling) {
                y = ceiling - a.tall
                vel.y = 0
            }
        }
        pos.y = y
        a.swimming = solid < SEA_LINE && y <= SEA_LINE + 0.02

        const before = a.stride
        a.stride += a.grounded ? a.speed * dt : 0
        const pace = a.sprinting ? 2.5 : 1.9
        if (a.grounded && !a.crouched && Math.floor(before / pace) !== Math.floor(a.stride / pace)) {
            const wet = solid < -0.1
            this.emit({type: "step", by: a, surface: wet ? "water" : solid > terrain.heightAt(pos.x, pos.z) + 0.05 ? "floor" : "grass"})
            this.noise(a, a.sprinting ? 15 : 8, 0.25)
        }
    }

    private noise(by: Actor, reach: number, chance: number) {
        for (const [actor, brain] of this.brains) {
            if (actor !== by && actor.alive && actor.mode === "ground" && distance(actor.pos, by.pos) < reach) {
                brain.hear(by.pos, chance)
            }
        }
    }

    // ---- 武器と道具 ----

    private begin(a: Actor, kind: Action["kind"], total: number, heal?: HealId) {
        a.action = {kind, left: total, total, heal}
        this.emit({type: "action", by: a, kind})
    }

    private handle(a: Actor, c: Controls, dt: number) {
        const spec = a.gun && GUNS[a.gun.id]
        a.cooldown -= dt
        a.bloom = Math.max(0, a.bloom - dt * 3)
        a.kickPitch *= 1 - follow(5.5, dt)
        a.kickYaw *= 1 - follow(5.5, dt)
        const pressed = c.fire && !a.trigger
        a.trigger = c.fire
        const busy = a.action?.kind
        const aiming = c.aim && spec !== null && !a.sprinting && !a.swimming && busy !== "heal" && busy !== "swap" && a.grounded
        a.aiming = clamp(a.aiming + (aiming ? 1 : -1) * dt / (spec?.scope ? 0.32 : 0.2), 0, 1)

        if (c.slot !== null && c.slot !== a.slot && (c.slot === PAN || a.guns[c.slot])) {
            a.slot = c.slot
            a.swing = -1
            this.begin(a, "swap", 0.45)
        }
        if (a.action) {
            a.action.left -= dt
            // 撃つか走ると、回復は中断する。
            if (a.action.kind === "heal" && (pressed || c.sprint)) {
                a.action = null
            } else if (a.action.left <= 0) {
                this.complete(a, a.action)
                a.action = null
            }
        }
        if (a.swing >= 0) {
            const before = a.swing
            a.swing += dt
            if (before < 0.16 && a.swing >= 0.16) {
                this.strike(a)
            }
            if (a.swing > 0.55) {
                a.swing = -1
            }
        }
        if (a.swimming) {
            a.action = null
            return
        }
        if (a.action && a.action.kind !== "reload") {
            return
        }
        if (c.heal && a.bestHeal() && !a.action) {
            const heal = a.bestHeal() as HealId
            this.begin(a, "heal", HEALS[heal].time, heal)
            return
        }
        if (c.grenade && a.grenades > 0) {
            this.throwGrenade(a)
            return
        }
        if (!spec || !a.gun) {
            if (pressed && a.swing < 0) {
                a.swing = 0
                this.emit({type: "swing", by: a})
            }
            return
        }
        if (a.action) {
            return
        }
        const spare = a.ammo[spec.ammo]
        if (c.reload && a.gun.rounds < spec.mag && spare > 0) {
            this.begin(a, "reload", spec.reload)
            return
        }
        if (!c.fire || a.cooldown > 0 || (!spec.auto && !pressed)) {
            return
        }
        if (a.gun.rounds > 0) {
            this.shoot(a, a.gun.id)
        } else if (spare > 0) {
            this.begin(a, "reload", spec.reload)
        } else if (pressed) {
            this.emit({type: "empty", by: a})
        }
    }

    private complete(a: Actor, {kind, heal}: Action) {
        if (kind === "reload" && a.gun) {
            const spec = GUNS[a.gun.id]
            const n = Math.min(spec.mag - a.gun.rounds, a.ammo[spec.ammo])
            a.gun.rounds += n
            a.ammo[spec.ammo] -= n
        } else if (kind === "heal" && heal && a.heals[heal] > 0) {
            a.heals[heal]--
            if (heal === "bento") {
                a.energy = 40
                a.hp = Math.min(100, a.hp + 10)
            } else {
                a.hp = heal === "medkit" ? 100 : Math.min(100, a.hp + 18)
            }
        }
    }

    private shoot(a: Actor, id: GunId) {
        const spec = GUNS[id]
        const gun = a.gun as NonNullable<Actor["gun"]>
        gun.rounds--
        a.cooldown = spec.rate
        a.lastShot = this.time
        const spread = a.spread * DEG
        a.bloom = Math.min(1.5, a.bloom + 0.22)
        const from = a.eye
        for (let i = 0; i < spec.pellets; i++) {
            const turn = random(0, Math.PI * 2)
            const r = spread * Math.sqrt(Math.random()) * 0.8
            const yaw = a.yaw + a.kickYaw + Math.cos(turn) * r
            const pitch = a.pitch + a.kickPitch + Math.sin(turn) * r
            this.bullets.push({
                pos: {...from},
                vel: {
                    x: -Math.sin(yaw) * Math.cos(pitch) * spec.speed,
                    y: Math.sin(pitch) * spec.speed,
                    z: -Math.cos(yaw) * Math.cos(pitch) * spec.speed,
                },
                by: a, gun: id, left: 1.4, first: i === 0, whizzed: false,
            })
        }
        const kick = spec.recoil * (a.crouched ? 0.75 : 1) * (a.bot ? 0.35 : 1) * DEG
        a.kickPitch += kick
        a.kickYaw += kick * random(-0.4, 0.4)
        this.emit({type: "shot", by: a, gun: id})
        this.noise(a, 150, 0.3)
    }

    // フライパン
    private strike(a: Actor) {
        const from = a.eye
        const dir = a.aim
        for (const other of this.actors) {
            if (other === a || !other.alive || other.mode !== "ground") {
                continue
            }
            const to = {x: other.pos.x - from.x, y: other.chest.y - from.y, z: other.pos.z - from.z}
            const d = Math.hypot(to.x, to.y, to.z)
            if (d < 2.3 && (to.x * dir.x + to.z * dir.z) / (Math.hypot(to.x, to.z) * Math.hypot(dir.x, dir.z) || 1) > 0.6 && this.map.space.visible(from, other.chest)) {
                this.emit({type: "clang", pos: other.chest})
                this.emit({type: "hit", target: other, by: a, pos: other.chest, part: "body", amount: 60})
                this.hurt(other, 60, a, "フライパン", "body")
                return
            }
        }
    }

    private throwGrenade(a: Actor) {
        a.grenades--
        const dir = a.aim
        const from = a.eye
        this.grenades.push({
            pos: {x: from.x + dir.x * 0.4, y: from.y, z: from.z + dir.z * 0.4},
            vel: {x: dir.x * 17 + a.vel.x * 0.5, y: dir.y * 17 + 4, z: dir.z * 17 + a.vel.z * 0.5},
            by: a, left: FUSE,
        })
        this.begin(a, "throw", 0.55)
    }

    private moveGrenades(dt: number) {
        for (const g of this.grenades) {
            g.left -= dt
            g.vel.y -= GRAVITY * dt
            const next = {x: g.pos.x + g.vel.x * dt, y: g.pos.y + g.vel.y * dt, z: g.pos.z + g.vel.z * dt}
            const hit = this.map.space.cast(g.pos, next)
            if (!hit) {
                Object.assign(g.pos, next)
            } else {
                const speed = Math.hypot(g.vel.x, g.vel.y, g.vel.z)
                const dot = g.vel.x * hit.nx + g.vel.y * hit.ny + g.vel.z * hit.nz
                g.vel.x = (g.vel.x - 1.5 * dot * hit.nx) * 0.62
                g.vel.y = (g.vel.y - 1.5 * dot * hit.ny) * 0.62
                g.vel.z = (g.vel.z - 1.5 * dot * hit.nz) * 0.62
                g.pos.x += hit.nx * 0.03
                g.pos.y += hit.ny * 0.03
                g.pos.z += hit.nz * 0.03
                if (speed > 3) {
                    this.emit({type: "bounce", pos: {...g.pos}})
                }
            }
            if (g.left <= 0) {
                this.explode(g)
            }
        }
        this.keep(this.grenades, (g) => g.left > 0)
    }

    private explode({pos, by}: Grenade) {
        this.emit({type: "boom", pos: {...pos}})
        const from = {x: pos.x, y: pos.y + 0.3, z: pos.z}
        for (const a of this.actors) {
            const d = Math.hypot(a.pos.x - pos.x, a.chest.y - pos.y, a.pos.z - pos.z)
            if (a.alive && a.mode === "ground" && d < BLAST && !this.map.space.cast(from, a.chest)) {
                this.hurt(a, 125 * (1 - d / BLAST) ** 0.8, by, "手りゅう弾", "body")
            }
        }
        this.noise(by, 160, 0.4)
    }

    // ---- 弾 ----

    private moveBullets(dt: number) {
        for (const b of this.bullets) {
            const from = b.pos
            b.vel.y -= GRAVITY * 0.7 * dt
            const to = {x: from.x + b.vel.x * dt, y: from.y + b.vel.y * dt, z: from.z + b.vel.z * dt}
            b.left -= dt
            const wall = this.map.space.cast(from, to)
            let t = wall?.t ?? 1
            let victim: Actor | null = null
            let part: Part = "body"
            for (const a of this.actors) {
                if (a === b.by || !a.alive || a.mode === "plane" || a.mode === "fall") {
                    continue
                }
                const found = hitActor(a, from, to, t)
                if (found) {
                    t = found.t
                    part = found.part
                    victim = a
                }
            }
            const at = {x: mix(from.x, to.x, t), y: mix(from.y, to.y, t), z: mix(from.z, to.z, t)}
            if (victim) {
                this.bulletHit(b, victim, part, at)
                b.left = 0
            } else if (wall) {
                this.emit({type: "impact", pos: at, normal: {x: wall.nx, y: wall.ny, z: wall.nz}, surface: wall.surface})
                b.left = 0
            }
            if (!b.whizzed && b.by !== this.player && this.player.mode === "ground" && victim !== this.player && nearSegment(this.player.eye, from, at) < 2.6) {
                b.whizzed = true
                this.emit({type: "whiz", pos: at})
            }
            b.pos = at
        }
        this.keep(this.bullets, (b) => b.left > 0)
    }

    private bulletHit(b: Bullet, target: Actor, part: Part, pos: Vec) {
        const spec = GUNS[b.gun]
        const speed = Math.hypot(b.vel.x, b.vel.z) || 1
        // 背中のフライパンは、後ろからの弾をはじくことがある。構えていれば前を守る。
        const facing = (-Math.sin(target.yaw) * b.vel.x - Math.cos(target.yaw) * b.vel.z) / speed
        const guarded = target.slot === PAN ? facing < -0.6 : facing > 0.6
        if (guarded && part !== "head" && spec.pellets === 1 && Math.random() < 0.25) {
            this.emit({type: "clang", pos})
            this.brains.get(target)?.hurt(b.by)
            return
        }
        const scale = part === "head" ? 2.3 : part === "legs" ? 0.65 : 1
        // 散弾は遠いほど弱まる。
        const far = spec.pellets > 1 ? clamp(1.25 - distance(b.by.pos, target.pos) / 40, 0.25, 1) : 1
        const amount = this.guard(target, spec.damage * scale * far, part)
        this.emit({type: "hit", target, by: b.by, pos, part, amount})
        this.hurt(target, amount, b.by, spec.name, part)
    }

    // 防具で受けた分を差し引く。
    private guard(target: Actor, amount: number, part: Part) {
        const gear = part === "head" ? target.helmet : part === "body" ? target.vest : null
        if (!gear || gear.level === 0) {
            return amount
        }
        const saved = amount * GUARD[gear.level]
        gear.left -= saved
        if (gear.left <= 0) {
            gear.level = 0
            gear.left = 0
        }
        return amount - saved
    }

    // 敵の攻撃だけを弱める。プレイヤーの攻撃はそのまま通る。
    private mercy(target: Actor, by: Actor | null) {
        return !by?.bot || by === target ? 1 : target === this.player ? this.rules.damage : RIVALRY
    }

    private hurt(target: Actor, amount: number, by: Actor | null, how: string, part: Part) {
        if (!target.alive || this.state === "won") {
            return
        }
        const real = Math.min(target.hp, amount * this.mercy(target, by))
        target.hp -= real
        target.lastHurt = this.time
        if (by && by !== target) {
            by.dealt += real
        }
        if (part !== "legs" || by) {
            this.brains.get(target)?.hurt(by)
        }
        if (target.hp <= 0.01) {
            this.kill(target, by, how, part === "head")
        }
    }

    private kill(target: Actor, by: Actor | null, how: string, head: boolean) {
        target.rank = this.alive
        target.mode = "dead"
        target.hp = 0
        target.action = null
        target.killer = by === target ? null : by
        if (by && by !== target) {
            by.kills++
            by.headshots += Number(head)
        }
        this.emit({type: "kill", target, by: by === target ? null : by, how, head})
        const goods: Goods[] = []
        for (const g of target.guns) {
            if (g) {
                goods.push({type: "gun", gun: g.id, rounds: g.rounds, sight: g.sight})
            }
        }
        for (const id of Object.keys(target.ammo) as AmmoId[]) {
            if (target.ammo[id] >= AMMO[id].box / 2) {
                goods.push({type: "ammo", ammo: id, count: target.ammo[id]})
            }
        }
        for (const id of Object.keys(target.heals) as HealId[]) {
            if (target.heals[id] > 0) {
                goods.push({type: "heal", heal: id, count: target.heals[id]})
            }
        }
        for (const type of ["helmet", "vest"] as const) {
            if (target[type].left > 25) {
                goods.push({type, ...target[type]})
            }
        }
        if (target.grenades > 0) {
            goods.push({type: "grenade", count: target.grenades})
        }
        this.scatter(target.pos, goods, 1)
    }

    // ---- 品物 ----

    // 壁の中や段差の下に落ちないよう、床の上に散らす。
    private scatter(center: Vec, goods: Goods[], spread: number) {
        const {space} = this.map
        goods.forEach((g, i) => {
            const a = i / goods.length * Math.PI * 2 + random(0, 1)
            const p = {x: center.x, y: center.y, z: center.z}
            if (i > 0 || goods.length > 2) {
                p.x += Math.cos(a) * spread * random(0.6, 1)
                p.z += Math.sin(a) * spread * random(0.6, 1)
                space.push(p, 0.25, center.y + 0.3, center.y + 1)
            }
            const floor = space.floorAt(p.x, p.z, center.y + 0.5)
            p.y = floor < center.y - 1 || space.cast({...center, y: center.y + 0.6}, {...p, y: center.y + 0.6}) ? center.y : floor
            if (p.y === center.y) {
                p.x = mix(p.x, center.x, 0.8)
                p.z = mix(p.z, center.z, 0.8)
            }
            this.items.push({id: this.serial++, pos: p, goods: g, turn: random(0, Math.PI * 2)})
        })
        this.itemsVersion++
    }

    private collect(a: Actor, c: Controls, dt: number) {
        if (!a.bot && c.use && this.offer) {
            this.exchange(a, this.offer)
            return
        }
        // 品物が多いので、0.1秒おきに調べる。
        a.pickWait -= dt
        if (a.pickWait > 0) {
            return
        }
        a.pickWait = 0.1
        for (const item of this.items) {
            if (Math.abs(item.pos.x - a.pos.x) < 1.25 && Math.abs(item.pos.z - a.pos.z) < 1.25 && Math.abs(item.pos.y - a.pos.y) < 1.1 && a.want(item.goods) > 0) {
                if (this.take(a, item)) {
                    return
                }
            }
        }
    }

    // 空きがあれば拾う。なければ、敵だけがその場で持ち替える。
    private take(a: Actor, item: Item) {
        const {goods} = item
        let left = 0
        switch (goods.type) {
            case "gun": {
                let slot = a.guns.indexOf(null)
                if (slot < 0) {
                    const rank = (i: number) => {
                        const g = a.guns[i]
                        return a.loaded(g) ? GUNS[g.id].rank : 0
                    }
                    slot = rank(0) <= rank(1) ? 0 : 1
                    this.putDown(a, slot)
                }
                a.guns[slot] = {id: goods.gun, rounds: goods.rounds, sight: goods.sight}
                if (a.slot === PAN || a.slot === slot) {
                    a.slot = slot
                    this.begin(a, "swap", 0.5)
                }
                break
            }
            case "ammo": {
                const n = Math.min(goods.count, AMMO[goods.ammo].max - a.ammo[goods.ammo])
                a.ammo[goods.ammo] += n
                left = goods.count - n
                goods.count = left
                break
            }
            case "heal": {
                const n = Math.min(goods.count, HEALS[goods.heal].max - a.heals[goods.heal])
                a.heals[goods.heal] += n
                left = goods.count - n
                goods.count = left
                break
            }
            case "helmet":
            case "vest":
                a[goods.type] = {level: goods.level, left: Math.min(goods.left, DURABILITY[goods.level])}
                break
            case "sight": {
                const gun = a.sightSlot()
                if (!gun) {
                    return false
                }
                gun.sight = true
                break
            }
            case "grenade":
                a.grenades = Math.min(MAX_GRENADES, a.grenades + goods.count)
                break
        }
        if (left <= 0) {
            this.items.splice(this.items.indexOf(item), 1)
        }
        this.itemsVersion++
        this.emit({type: "pickup", by: a, goods})
        return true
    }

    private putDown(a: Actor, slot: number) {
        const gun = a.guns[slot]
        if (gun) {
            a.guns[slot] = null
            this.scatter(a.pos, [{type: "gun", gun: gun.id, rounds: gun.rounds, sight: gun.sight}], 0)
        }
    }

    // いま持っている銃と、足元の銃を入れ替える。
    private exchange(a: Actor, item: Item) {
        const slot = a.slot === PAN ? 0 : a.slot
        this.putDown(a, slot)
        this.take(a, item)
        if (a.slot !== slot) {
            a.slot = slot
            this.begin(a, "swap", 0.5)
        }
    }

    private updateOffer() {
        const {player} = this
        this.offer = null
        if (player.mode !== "ground" || player.guns.includes(null)) {
            return
        }
        let nearest = 2
        for (const item of this.items) {
            const d = Math.hypot(item.pos.x - player.pos.x, item.pos.y - player.pos.y, item.pos.z - player.pos.z)
            const {goods} = item
            if (d < nearest && goods.type === "gun" && !player.guns.some((g) => g?.id === goods.gun)) {
                nearest = d
                this.offer = item
            }
        }
    }

    // ---- 安全地帯と補給 ----

    private moveZone(dt: number) {
        const change = this.zone.step(dt)
        if (change) {
            this.emit({type: "zone", kind: change})
            if (change === "wait" && (this.zone.phase === 1 || this.zone.phase === 2)) {
                this.callDrop()
            }
        }
        for (const a of this.actors) {
            if (a.alive && a.mode === "ground" && this.zone.outside(a.pos)) {
                this.hurt(a, this.zone.damage * dt, null, "安全地帯の外", "legs")
            }
        }
    }

    private callDrop() {
        const {next} = this.zone
        for (let n = 0; n < 30; n++) {
            const a = random(0, Math.PI * 2)
            const r = next.r * 0.7 * Math.sqrt(Math.random())
            const p = this.map.nav.nearest({x: next.x + Math.cos(a) * r, z: next.z + Math.sin(a) * r}, 4)
            if (p && this.map.space.ceilingAt(p.x, p.z, this.map.terrain.heightAt(p.x, p.z) + 1) === Infinity) {
                this.crates.push({...p, y: 130, landed: false, age: 0})
                this.emit({type: "drop"})
                return
            }
        }
    }

    private moveCrates(dt: number) {
        for (const c of this.crates) {
            c.age += dt
            if (c.landed) {
                continue
            }
            c.y -= 9 * dt
            const ground = this.map.terrain.heightAt(c.x, c.z)
            if (c.y <= ground) {
                c.y = ground
                c.landed = true
                this.scatter(c, dropLoot(), 1.2)
            }
        }
    }

    private keep<T>(list: T[], test: (v: T) => boolean) {
        let n = 0
        for (const v of list) {
            if (test(v)) {
                list[n++] = v
            }
        }
        list.length = n
    }
}

// 点pと線分a-bの距離
const nearSegment = (p: Vec, a: Vec, b: Vec) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dz = b.z - a.z
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1)
    return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y, a.z + dz * t - p.z)
}

// 頭は球、体は縦の円柱として、線分a-bとの当たりを調べる。grow倍に太らせて、狙いの補助にも使う。
export const hitActor = (actor: Actor, a: Vec, b: Vec, limit: number, grow = 1): { t: number, part: Part } | null => {
    const {pos, tall} = actor
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dz = b.z - a.z
    const ox = a.x - pos.x
    const oz = a.z - pos.z
    const A = dx * dx + dz * dz
    const B = ox * dx + oz * dz
    const reach = 0.32 * grow
    if (A < 1e-9 || ox * ox + oz * oz - B * B / A > reach * reach) {
        return null
    }
    const headY = pos.y + tall - 0.13
    const head = 0.155 * grow
    const length = A + dy * dy
    const H = B + (a.y - headY) * dy
    const discHead = H * H - length * (ox * ox + (a.y - headY) ** 2 + oz * oz - head * head)
    if (discHead > 0) {
        const t = (-H - Math.sqrt(discHead)) / length
        if (t >= 0 && t < limit) {
            return {t, part: "head"}
        }
    }
    const r = 0.26 * grow
    const disc = B * B - A * (ox * ox + oz * oz - r * r)
    if (disc < 0) {
        return null
    }
    const t = (-B - Math.sqrt(disc)) / A
    const y = a.y + dy * t
    if (t < 0 || t >= limit || y < pos.y || y > pos.y + tall - 0.27) {
        return null
    }
    return {t, part: y < pos.y + tall * 0.45 ? "legs" : "body"}
}
