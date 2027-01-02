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

import {Vector3} from "three"
import {clamp, DEG, follow, forwardOf, headingQuat, random, segmentDistance, turnToward} from "./math.ts"
import {type Controls, NEUTRAL, Player} from "./player.ts"
import {Terrain} from "./terrain.ts"
import {Unit, type UnitKind} from "./unit.ts"
import {Fortress} from "./fortress.ts"
import type {Mission} from "./missions.ts"

export const LOCK_RANGE = 3200
export const SPECIAL_RANGE = 4200
export const SPECIAL_LOCKS = 4
export const GUN_RANGE = 1400
export const BULLET_SPEED = 1150
export const AREA_LIMIT = 11000
const MISSILE_RELOAD = 2.2
const SPECIAL_RELOAD = 14

export type GameEvent =
    { type: "explosion", pos: Vector3, size: number } |
    { type: "spark", pos: Vector3 } |
    { type: "flare", pos: Vector3, vel: Vector3 } |
    { type: "launch", special: boolean } |
    { type: "enemyLaunch" } |
    { type: "gun" } |
    { type: "damage", amount: number } |
    { type: "hit" | "destroyed" | "missed" | "blocked" | "nolock" | "locked" } |
    { type: "radio", who: string, text: string } |
    { type: "clear" } |
    { type: "failed", reason: string }

// ミサイルが追いかける相手。
type Body = { pos: Vector3, vel: Vector3, radius: number, alive: boolean }

export type Missile = {
    id: number,
    hostile: boolean,
    pos: Vector3,
    dir: Vector3,
    speed: number,
    maxSpeed: number,
    turn: number,
    life: number,
    age: number,
    target: Body | null,
    // 敵がフレアを使うかどうかを判定したか。
    decoyed: boolean,
}

export type Bullet = { hostile: boolean, pos: Vector3, vel: Vector3, life: number }

export class World {
    readonly mission: Mission
    easy: boolean
    readonly terrain: Terrain
    readonly player = new Player()
    units: Unit[] = []
    missiles: Missile[] = []
    bullets: Bullet[] = []
    fortress: Fortress | null = null
    time = 0
    timeLeft: number
    score = 0
    kills = 0
    state: "flying" | "clear" | "failed" = "flying"
    // 作戦空域の外に出ているか。
    outside = false

    target: Unit | null = null
    // ロックオンの進み具合(1で完了)
    lock = 0
    specialTargets: Unit[] = []
    missileAmmo = 60
    specialAmmo = 12
    // 左右のミサイルの再装填の残り時間
    readonly reload = [0, 0]
    specialReload = 0

    private events: GameEvent[] = []
    private readonly done = new Set<string>()
    private specialDwell = 0
    private gunTimer = 0
    private attackWait = 6
    private returning = false
    private cycled: { at: number, seen: Set<number> } = {at: -10, seen: new Set()}
    private nextId = 1

    constructor(mission: Mission, easy: boolean) {
        this.mission = mission
        this.easy = easy
        this.terrain = new Terrain(mission.terrain)
        this.timeLeft = mission.timeLimit
        const {x, y, z, heading} = mission.start
        this.player.place(x, y, z, headingQuat(heading * DEG))
    }

    emit(event: GameEvent) {
        this.events.push(event)
    }

    drainEvents() {
        const events = this.events
        this.events = []
        return events
    }

    // ---- ミッションの台本から使う ----

    // 条件を初めて満たしたときだけtrueを返す。
    once(name: string, condition = true) {
        if (!condition || this.done.has(name)) {
            return false
        }
        this.done.add(name)
        return true
    }

    radio(who: string, text: string) {
        this.emit({type: "radio", who, text})
    }

    spawn(kind: UnitKind, x: number, y: number, z: number) {
        const unit = new Unit(this.nextId++, kind)
        unit.pos.set(x, unit.spec.air ? y : this.terrain.groundAt(x, z), z)
        this.units.push(unit)
        return unit
    }

    spawnFighter(x: number, y: number, z: number, skill: number, kind: "fighter" | "ace" = "fighter") {
        const unit = this.spawn(kind, x, y, z)
        const to = this.player.pos.clone().sub(unit.pos)
        unit.course(Math.atan2(to.x, -to.z), 185 + skill * 25)
        unit.turn = (26 + skill * 9) * DEG
        unit.interval = 11 - skill * 2.5
        unit.flare = 0.5 + skill * 0.12
        return unit
    }

    spawnFortress(x: number, y: number, z: number, count: number) {
        const fortress = new Fortress(new Vector3(x, y, z))
        for (let i = 0; i < count; i++) {
            const part = this.spawn("gyoza", x, y, z)
            part.label = `GYOZA ${i + 1}`
            fortress.parts.push(part)
        }
        const core = this.spawn("core", x, y, z)
        core.exposed = false
        fortress.parts.push(core)
        for (const part of fortress.parts) {
            part.fortress = fortress
        }
        this.fortress = fortress
        return fortress
    }

    // ---- 敵の攻撃 ----

    // 一度にたくさんのミサイルに狙われないようにする。
    mayAttack(limit = 2) {
        return this.state === "flying" && this.player.alive && this.attackWait <= 0 &&
            this.missiles.filter((m) => m.hostile).length < limit
    }

    isHunted(unit: Unit) {
        return this.missiles.some((m) => m.target === unit)
    }

    fireEnemyMissile(pos: Vector3, dir: Vector3, turn: number) {
        this.attackWait = this.easy ? 5 : 3.5
        this.missiles.push({
            id: this.nextId++, hostile: true, pos, dir, speed: 200, maxSpeed: 540,
            // 旋回はプレイヤーより鈍い。引きつけて急旋回すれば避けられる。
            turn: turn * (this.easy ? 0.85 : 1), life: 9, age: 0, target: this.player, decoyed: true,
        })
        this.emit({type: "enemyLaunch"})
    }

    fireEnemyGun(pos: Vector3, range: number) {
        const {player} = this
        const dist = pos.distanceTo(player.pos)
        if (dist > range || !player.alive || this.state !== "flying") {
            return
        }
        const speed = 750
        const spread = dist * (this.easy ? 0.05 : 0.035)
        const aim = player.pos.clone().addScaledVector(player.vel, dist / speed)
            .add(new Vector3(random(-spread, spread), random(-spread, spread), random(-spread, spread)))
        this.bullets.push({hostile: true, pos, vel: aim.sub(pos).normalize().multiplyScalar(speed), life: range / speed * 1.3})
    }

    // ---- 1ステップ進める ----

    step(dt: number, controls: Controls) {
        this.time += dt
        this.attackWait -= dt
        const c = this.state === "failed" ? NEUTRAL : controls
        if (this.player.alive) {
            this.fly(dt, c)
        }
        this.fortress?.update(dt, this)
        for (const unit of this.units) {
            unit.update(dt, this)
        }
        if (this.state === "flying") {
            this.aim(dt, c)
            this.fire(dt, c)
        }
        this.moveMissiles(dt)
        this.moveBullets(dt)
        this.units = this.units.filter((u) => u.alive || u.falling > 0 || u.fortress)

        if (this.state !== "flying") {
            return
        }
        this.checkCrash()
        this.mission.script(this)
        this.timeLeft = Math.max(0, this.timeLeft - dt)
        if (this.kills >= this.mission.total) {
            this.state = "clear"
            this.missiles = this.missiles.filter((m) => !m.hostile)
            this.target = null
            this.emit({type: "clear"})
        } else if (this.timeLeft <= 0) {
            this.fail("作戦時間を超過した")
        }
    }

    private fail(reason: string) {
        if (this.state === "flying") {
            this.state = "failed"
            this.emit({type: "failed", reason})
        }
    }

    private fly(dt: number, c: Controls) {
        const {player} = this
        const dist = Math.hypot(player.pos.x, player.pos.z)
        this.outside = dist > AREA_LIMIT
        const home = new Vector3(-player.pos.x, 0, -player.pos.z).normalize()
        if (dist > AREA_LIMIT + 800) {
            this.returning = true
        } else if (this.returning && (forwardOf(player.quat).dot(home) > 0.9 || !this.outside)) {
            this.returning = false
        }
        if (this.returning) {
            player.autopilot(dt, home)
        } else {
            player.update(dt, c, this.easy, (x, z) => this.terrain.groundAt(x, z))
        }
    }

    // ---- 照準 ----

    private angleTo(pos: Vector3) {
        return forwardOf(this.player.quat).angleTo(pos.clone().sub(this.player.pos))
    }

    get hostiles() {
        return this.units.filter((u) => u.alive && u.exposed)
    }

    // 正面に近く、距離も近い敵ほど先に選ぶ。
    private preference(unit: Unit) {
        return this.angleTo(unit.pos) + unit.pos.distanceTo(this.player.pos) / 9000
    }

    private selectTarget(unit: Unit | null) {
        if (unit !== this.target) {
            this.target = unit
            this.lock = 0
        }
    }

    private aim(dt: number, c: Controls) {
        if (this.target && !(this.target.alive && this.target.exposed)) {
            this.selectTarget(null)
        }
        const ordered = this.hostiles.sort((a, b) => this.preference(a) - this.preference(b))
        if (c.nextTarget) {
            // 続けて押すと、次の候補へ順に切り替わる。
            const seen = this.time - this.cycled.at < 3 ? this.cycled.seen : new Set<number>()
            if (this.target) {
                seen.add(this.target.id)
            }
            let next = ordered.find((u) => !seen.has(u.id))
            if (!next) {
                seen.clear()
                next = ordered.find((u) => u !== this.target) ?? ordered[0]
            }
            this.cycled = {at: this.time, seen}
            this.selectTarget(next ?? null)
        } else if (!this.target) {
            this.selectTarget(ordered[0] ?? null)
        }

        const cone = (this.easy ? 27 : 21) * DEG
        const {target, player} = this
        if (target && target.pos.distanceTo(player.pos) < LOCK_RANGE && this.angleTo(target.pos) < cone) {
            const before = this.lock
            this.lock = Math.min(1, this.lock + dt / 0.65)
            if (before < 1 && this.lock >= 1) {
                this.emit({type: "locked"})
            }
        } else {
            this.lock = Math.max(0, this.lock - dt * 3)
        }

        // 特殊兵装は、前方の敵を最大4つまで順にロックする。
        this.specialReload = Math.max(0, this.specialReload - dt)
        const inView = this.specialAmmo > 0 && this.specialReload <= 0 ?
            ordered.filter((u) => u.pos.distanceTo(player.pos) < SPECIAL_RANGE && this.angleTo(u.pos) < 30 * DEG) : []
        this.specialDwell = inView.length > 0 ? this.specialDwell + dt : 0
        this.specialTargets = inView.slice(0, Math.min(SPECIAL_LOCKS, this.specialAmmo, Math.floor(this.specialDwell / 0.6)))
    }

    private fire(dt: number, c: Controls) {
        const {player, reload} = this
        reload[0] = Math.max(0, reload[0] - dt)
        reload[1] = Math.max(0, reload[1] - dt)
        if (c.missile && this.missileAmmo > 0) {
            const side = reload[0] <= 0 ? 0 : reload[1] <= 0 ? 1 : -1
            if (side >= 0) {
                reload[side] = MISSILE_RELOAD
                this.missileAmmo--
                this.launch(this.lock >= 1 ? this.target : null, side === 0 ? -1 : 1, false)
            }
        }
        if (c.special && this.specialAmmo > 0 && this.specialReload <= 0) {
            if (this.specialTargets.length === 0) {
                this.emit({type: "nolock"})
            } else {
                this.specialTargets.forEach((u, i) => this.launch(u, i % 2 === 0 ? -1.4 : 1.4, true))
                this.specialAmmo -= this.specialTargets.length
                this.specialReload = SPECIAL_RELOAD
                this.specialTargets = []
                this.specialDwell = 0
            }
        }
        this.gunTimer -= dt
        if (c.gun && this.gunTimer <= 0 && player.alive) {
            this.gunTimer = 0.055
            const dir = forwardOf(player.quat)
            const lead = this.gunLead()
            if (lead) {
                const to = lead.clone().sub(player.pos).normalize()
                // 照準のわずかなずれは補正する。
                if (to.angleTo(dir) < (this.easy ? 5 : 2.5) * DEG) {
                    dir.copy(to)
                }
            }
            dir.add(new Vector3(random(-1, 1), random(-1, 1), random(-1, 1)).multiplyScalar(0.005)).normalize()
            this.bullets.push({
                hostile: false,
                pos: player.wing(2).addScaledVector(dir, 16),
                vel: dir.multiplyScalar(BULLET_SPEED),
                life: GUN_RANGE / BULLET_SPEED,
            })
            this.emit({type: "gun"})
        }
    }

    // 機銃の弾が届くころの、目標の位置。
    gunLead() {
        const {target, player} = this
        const dist = target ? target.pos.distanceTo(player.pos) : Infinity
        return target && dist < GUN_RANGE ? target.pos.clone().addScaledVector(target.vel, dist / BULLET_SPEED) : null
    }

    private launch(target: Unit | null, side: number, special: boolean) {
        const {player} = this
        const dir = forwardOf(player.quat)
        this.missiles.push({
            id: this.nextId++, hostile: false,
            pos: player.wing(side * 7).addScaledVector(dir, 4),
            dir, speed: player.speed + 90, maxSpeed: 860,
            turn: (special ? 36 : 31) * DEG, life: special ? 9 : 6, age: 0, target, decoyed: false,
        })
        this.emit({type: "launch", special})
    }

    // ---- 弾とミサイル ----

    private moveMissiles(dt: number) {
        this.missiles = this.missiles.filter((m) => {
            m.age += dt
            m.life -= dt
            m.speed += (m.maxSpeed - m.speed) * follow(1.6, dt)
            const {target} = m
            if (target?.alive) {
                const dist = target.pos.distanceTo(m.pos)
                const to = target.pos.clone().addScaledVector(target.vel, dist / m.speed * 0.85).sub(m.pos).normalize()
                if (!m.decoyed && dist < 600) {
                    m.decoyed = true
                    this.useFlare(m, target)
                }
                if (m.target && m.age > 1.2 && m.dir.angleTo(to) > 75 * DEG) {
                    // 目標に振り切られた。
                    m.target = null
                    m.life = Math.min(m.life, 1.5)
                    if (!m.hostile) {
                        this.emit({type: "missed"})
                    }
                } else if (m.target && m.age > 0.15) {
                    turnToward(m.dir, to, m.turn * dt)
                }
            }
            const from = m.pos.clone()
            m.pos.addScaledVector(m.dir, m.speed * dt)
            if (this.missileHits(m, from)) {
                return false
            }
            if (m.pos.y < this.terrain.groundAt(m.pos.x, m.pos.z)) {
                this.emit({type: "explosion", pos: m.pos, size: 12})
                return false
            }
            return m.life > 0
        })
    }

    // 敵機はフレアでミサイルをかわす。背後から撃てばかわされにくい。
    private useFlare(m: Missile, target: Body) {
        if (!(target instanceof Unit) || target.flare <= 0) {
            return
        }
        const behind = m.dir.dot(forwardOf(target.quat)) > 0.6
        if (Math.random() < target.flare * (behind ? 0.2 : 1)) {
            m.target = null
            m.life = Math.min(m.life, 1.2)
            m.dir.applyAxisAngle(new Vector3(0, 1, 0), random(0.12, 0.25) * (Math.random() < 0.5 ? 1 : -1))
            this.emit({type: "flare", pos: target.pos.clone(), vel: target.vel.clone()})
            this.emit({type: "missed"})
        }
    }

    private missileHits(m: Missile, from: Vector3) {
        if (m.hostile) {
            const {player} = this
            if (player.alive && m.target && segmentDistance(from, m.pos, player.pos) < player.radius + 6) {
                this.emit({type: "explosion", pos: m.pos, size: 14})
                this.damagePlayer(this.easy ? 16 : 20, "撃墜された")
                return true
            }
            return false
        }
        if (this.fortress?.blocks(from, m.pos)) {
            this.emit({type: "explosion", pos: from, size: 16})
            this.emit({type: "blocked"})
            return true
        }
        for (const unit of this.units) {
            if (unit.alive && segmentDistance(from, m.pos, unit.pos) < unit.radius + 5) {
                this.emit({type: "explosion", pos: m.pos, size: 16})
                this.damageUnit(unit, 100)
                return true
            }
        }
        return false
    }

    private moveBullets(dt: number) {
        this.bullets = this.bullets.filter((b) => {
            b.life -= dt
            const from = b.pos.clone()
            b.pos.addScaledVector(b.vel, dt)
            if (b.hostile) {
                const {player} = this
                if (player.alive && segmentDistance(from, b.pos, player.pos) < player.radius) {
                    this.damagePlayer(this.easy ? 1 : 2, "撃墜された")
                    return false
                }
            } else {
                if (this.fortress?.blocks(from, b.pos)) {
                    this.emit({type: "spark", pos: from})
                    return false
                }
                const unit = this.units.find((u) => u.alive && segmentDistance(from, b.pos, u.pos) < u.radius * 0.85)
                if (unit) {
                    this.emit({type: "spark", pos: b.pos})
                    this.damageUnit(unit, 7)
                    return false
                }
            }
            return b.life > 0 && b.pos.y > this.terrain.groundAt(b.pos.x, b.pos.z)
        })
    }

    private damageUnit(unit: Unit, amount: number) {
        // ふたが閉じている間のコアは無傷。
        if (!unit.exposed || this.state !== "flying") {
            return
        }
        unit.hp -= amount
        if (unit.hp > 0) {
            if (amount >= 50) {
                this.emit({type: "hit"})
            }
            return
        }
        unit.alive = false
        this.kills++
        this.score += unit.spec.score
        this.emit({type: "destroyed"})
        this.emit({type: "explosion", pos: unit.pos.clone(), size: unit.radius * 1.5})
        if (unit.kind === "core" && this.fortress) {
            this.fortress.alive = false
        } else if (unit.spec.air && !unit.fortress) {
            unit.falling = random(1.6, 3)
        }
    }

    private damagePlayer(amount: number, reason: string) {
        const {player} = this
        if (this.state !== "flying" || !player.alive) {
            return
        }
        player.hp = clamp(player.hp - amount, 0, 100)
        this.emit({type: "damage", amount})
        if (player.hp <= 0) {
            player.alive = false
            this.emit({type: "explosion", pos: player.pos.clone(), size: 30})
            this.fail(reason)
        }
    }

    private checkCrash() {
        const {player} = this
        if (!player.alive) {
            return
        }
        if (player.pos.y < this.terrain.groundAt(player.pos.x, player.pos.z) + 5) {
            this.damagePlayer(100, "機体が墜落した")
            return
        }
        const touched = this.units.find((u) => u.alive && u.pos.distanceTo(player.pos) < u.radius * (u.fortress ? 0.8 : 0.5) + 6)
        if (this.fortress?.hits(player.pos) || touched?.fortress) {
            this.damagePlayer(100, "円盤に衝突した")
        } else if (touched) {
            // 敵機との接触は、相手を壊す代わりに大きく損傷する。
            this.damagePlayer(45, "敵に衝突した")
            this.damageUnit(touched, 1000)
        }
    }
}
