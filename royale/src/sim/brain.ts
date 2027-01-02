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

import {type Actor, type Controls, IDLE, PAN} from "./actor.ts"
import {GUNS, type Item} from "./items.ts"
import {clamp, DEG, distance, follow, GRAVITY, mix, type Point, random, smoothstep, type Vec, wrap, yawTo} from "./math.ts"
import type {World} from "./world.ts"

// 敵の考え方。見る・聞く・決める・動く・狙う、の順に1コマずつ進める。

// 敵どうしの撃ち合いでの狙いの甘さ
const RIVALRY = 2.3

type Move = "strafe" | "push" | "hold" | "cover"

export class Brain {
    readonly me: Actor
    // 腕前(0〜1)と、攻めっ気(0〜1)
    readonly skill = Math.random() ** 1.3
    readonly courage = Math.random()
    private readonly c: Controls = {...IDLE}

    enemy: Actor | null = null
    private visible = false
    private seenFor = 0
    private lostFor = 0
    private readonly last: Point & { y: number } = {x: 0, y: 0, z: 0}
    private scanWait = random(0, 0.4)
    private alert: { at: Point, left: number } | null = null

    private dest: Point | null = null
    private path: Point[] = []
    private pathWait = 0
    private stuck = 0
    private readonly stuckAt: Point = {x: 0, z: 0}
    private dodge = 0
    private dodgeYaw = 0

    private item: Item | null = null
    private planWait = 0
    private goal: Point | null = null
    private camping = 0
    private shelter: { phase: number, at: Point } | null = null
    private readonly hurry = random(4, 26)
    private lookYaw = random(-Math.PI, Math.PI)
    private lookWait = 0

    private move: Move = "hold"
    private moveLeft = 0
    private side = 1
    private coverAt: Point | null = null
    private errorYaw = 0
    private errorPitch = 0
    private errorLeft = 0
    private burst = 0
    private pause = 0

    constructor(me: Actor) {
        this.me = me
    }

    // 近くの銃声や足音が聞こえた。物陰で休んでいるときほど耳ざとい。
    hear(at: Point, chance: number) {
        if (!this.enemy && Math.random() < chance * (this.camping > 0 ? 1 : 0.4)) {
            this.alert = {at: {x: at.x + random(-6, 6), z: at.z + random(-6, 6)}, left: random(2, 5)}
        }
    }

    // 撃たれたら、撃った相手に気づく。
    hurt(by: Actor | null) {
        if (by && by !== this.enemy && (!this.visible || Math.random() < 0.3)) {
            this.face(by)
            this.moveLeft = 0
        }
    }

    private face(target: Actor) {
        this.enemy = target
        this.visible = false
        this.seenFor = 0
        this.lostFor = 0
        Object.assign(this.last, target.chest)
    }

    think(world: World, dt: number): Controls {
        const {c, me} = this
        Object.assign(c, IDLE, {yaw: me.yaw, pitch: me.pitch})
        this.scanWait -= dt
        if (this.scanWait <= 0) {
            this.scanWait = random(0.22, 0.38)
            this.scan(world)
        }
        if (this.enemy && !this.enemy.alive) {
            this.enemy = null
            this.camping = 0
        }
        if (this.visible) {
            this.seenFor += dt
            this.lostFor = 0
        } else {
            this.seenFor = Math.max(0, this.seenFor - dt * 0.7)
            this.lostFor += dt
        }
        if (this.alert && (this.alert.left -= dt) < 0) {
            this.alert = null
        }
        const danger = world.zone.outside(me.pos)
        if (this.enemy && (me.armed || this.brawl(this.enemy))) {
            this.fight(world, this.enemy, danger, dt)
        } else {
            this.wander(world, danger, dt)
        }
        return c
    }

    // 銃がないときに殴りかかるのは、目の前の相手か、同じく丸腰の相手だけ。
    private brawl(enemy: Actor) {
        const d = distance(enemy.pos, this.me.pos)
        return d < (enemy.armed ? 4 : 1.6) || (this.courage > 0.85 && d < 6 && !enemy.armed)
    }

    // ---- 見る ----

    private scan(world: World) {
        const {me} = this
        const eye = me.eye
        const sees = (other: Actor) => world.map.space.visible(eye, other.chest) || world.map.space.visible(eye, other.eye)
        if (this.enemy?.alive) {
            this.visible = distance(this.enemy.pos, me.pos) < 260 && sees(this.enemy)
            if (this.visible) {
                Object.assign(this.last, this.enemy.chest)
            }
        }
        // いまの相手が見えている間は、ときどきしか周りを見ない。
        if (this.visible && Math.random() < 0.8) {
            return
        }
        // 序盤は物を拾うのに夢中で、遠くの相手には気づきにくい。
        const range = mix(60, 125, this.skill) * (me.gun && GUNS[me.gun.id].scope ? 1.35 : 1) * mix(0.12, 1, smoothstep(30, 210, world.time))
        let best: Actor | null = null
        let nearest = this.visible && this.enemy ? distance(this.enemy.pos, me.pos) * 0.7 : Infinity
        for (const other of world.actors) {
            if (other === me || !other.alive || other.mode === "plane" || other.mode === "fall") {
                continue
            }
            const d = distance(other.pos, me.pos)
            // 序盤は物資を集めるのを優先し、慎重な者ほど相手を見逃す。
            if (world.time < 150 && d > mix(4, 26, this.courage) && this.enemy !== other) {
                continue
            }
            const reach = range * (other === world.player ? world.rules.sight : 1)
            if (d > reach || d >= nearest) {
                continue
            }
            const off = Math.abs(wrap(yawTo(me.pos, other.pos) - me.yaw))
            const loud = world.time - other.lastShot < 1 ? 1.8 : other.sprinting && d < 22 ? 1.4 : 1
            const inView = off < 62 * DEG || (d < 9 && !other.crouched) || loud > 1.5
            const hidden = (other.crouched ? 0.5 : 1) * (other.mode === "chute" ? 0.35 : 1)
            if (!inView || Math.random() > clamp(0.95 - d / reach, 0.04, 1) * hidden * loud || !sees(other)) {
                continue
            }
            best = other
            nearest = d
        }
        if (best && best !== this.enemy) {
            this.face(best)
            this.visible = true
        }
    }

    // ---- 動く ----

    // 目的地へ向かう向き。着いていればnull。
    private toward(world: World, to: Point, dt: number): Point | null {
        const {me} = this
        if (distance(me.pos, to) < 0.55) {
            return null
        }
        if (!this.dest || distance(this.dest, to) > 1.5) {
            this.dest = {...to}
            this.path = []
            this.pathWait = 0
        }
        this.pathWait -= dt
        while (this.path.length > 0 && distance(me.pos, this.path[0]) < 0.45) {
            this.path.shift()
        }
        if (this.path.length === 0 && this.pathWait <= 0) {
            this.path = world.map.nav.path(me.pos, to)
            this.pathWait = random(0.3, 0.6)
        }
        // 進めていないときは、跳んで横へずれてから道を探し直す。
        this.stuck += dt
        if (distance(me.pos, this.stuckAt) > 0.8) {
            this.stuck = 0
            Object.assign(this.stuckAt, {x: me.pos.x, z: me.pos.z})
        } else if (this.stuck > 1.2) {
            this.stuck = 0
            this.dodge = 0.5
            this.dodgeYaw = random(0, Math.PI * 2)
            this.path = []
            this.c.jump = true
        }
        if (this.dodge > 0) {
            this.dodge -= dt
            return {x: Math.sin(this.dodgeYaw), z: Math.cos(this.dodgeYaw)}
        }
        const next = this.path[0]
        if (!next) {
            return null
        }
        const d = distance(me.pos, next) || 1
        return {x: (next.x - me.pos.x) / d, z: (next.z - me.pos.z) / d}
    }

    // 世界の向きを、体の向きから見た前後左右に直す。
    private walk(dir: Point | null, sprint: boolean) {
        const {c, me} = this
        if (!dir) {
            return
        }
        c.forward = -dir.x * Math.sin(me.yaw) - dir.z * Math.cos(me.yaw)
        c.right = dir.x * Math.cos(me.yaw) - dir.z * Math.sin(me.yaw)
        c.sprint = sprint
    }

    private turn(yaw: number, pitch: number, rate: number, dt: number) {
        const {c, me} = this
        const max = rate * DEG * dt
        const k = follow(11, dt)
        c.yaw = me.yaw + clamp(wrap(yaw - me.yaw) * k, -max, max)
        c.pitch = me.pitch + clamp((pitch - me.pitch) * k, -max, max)
    }

    // ---- 敵がいないとき ----

    private wander(world: World, danger: boolean, dt: number) {
        const {me, c} = this
        const {zone} = world
        if (me.action?.kind !== "reload" && me.gun && me.gun.rounds < GUNS[me.gun.id].mag * 0.7) {
            c.reload = true
        }
        this.choose(null)
        const late = danger || (zone.toNext(me.pos) > -3 && (zone.shrinking || zone.left < zone.toNext(me.pos) / 5.2 + this.hurry))
        if (!late && !danger && (me.hp < 70 || (me.hp < 92 && me.heals.bandage > 2))) {
            c.heal = true
        }

        this.planWait -= dt
        let to: Point | null = null
        if (late) {
            if (this.shelter?.phase !== zone.phase) {
                this.shelter = {phase: zone.phase, at: this.pickShelter(world)}
            }
            to = this.shelter.at
            this.item = null
        } else {
            if (this.planWait <= 0 || (this.item && !world.items.includes(this.item))) {
                this.planWait = random(1, 2)
                this.item = this.pickItem(world)
            }
            to = this.item?.pos ?? null
        }
        if (!to) {
            // 拾う物がなければ、物陰で待ち伏せるか、次の場所へ移る。
            if (this.alert && me.armed && this.courage > 0.75 && me.hp > 60) {
                to = this.alert.at
            } else if (this.camping > 0) {
                this.camping -= dt
            } else {
                if (!this.goal || distance(me.pos, this.goal) < 1.5 || zone.toNext(this.goal) > 0) {
                    if (this.goal && zone.toNext(this.goal) <= 0) {
                        this.camping = random(6, 26) * (1.3 - this.courage) * (world.time < 200 ? 1.5 : 1)
                    }
                    this.goal = this.pickSpot(world)
                }
                to = this.camping > 0 ? null : this.goal
            }
        }
        const dir = to && this.toward(world, to, dt)
        const far = to ? distance(me.pos, to) : 0
        this.walk(dir, far > 9 || late)
        if (!dir && this.item && to === this.item.pos && far < 0.9) {
            // 着いても拾えない品物はあきらめる。
            this.ignored.add(this.item.id)
            this.item = null
        }
        c.crouch = !dir && this.camping > 0 && this.skill > 0.3

        if (this.alert) {
            this.turn(yawTo(me.pos, this.alert.at), 0, 260, dt)
        } else if (dir) {
            this.turn(Math.atan2(-dir.x, -dir.z), 0, 320, dt)
        } else {
            this.lookWait -= dt
            if (this.lookWait <= 0) {
                this.lookWait = random(1.2, 3.5)
                this.lookYaw = me.yaw + random(-1.9, 1.9)
            }
            this.turn(this.lookYaw, 0, 120, dt)
        }
    }

    private readonly ignored = new Set<number>()

    private pickItem(world: World): Item | null {
        const {me} = this
        const reach = me.armed ? 32 : 170
        let best: Item | null = null
        let top = 0
        for (const item of world.items) {
            const d = distance(item.pos, me.pos)
            if (d > reach || this.ignored.has(item.id) || world.zone.outside(item.pos)) {
                continue
            }
            const want = me.want(item.goods)
            // 2階の品物は、階段を使えないのであきらめる。
            if (want < 4 || item.pos.y - world.map.terrain.heightAt(item.pos.x, item.pos.z) > 1.2) {
                continue
            }
            const score = want / (d + 7)
            if (score > top && (score > 0.16 || !me.armed)) {
                top = score
                best = item
            }
        }
        return best
    }

    private pickShelter(world: World): Point {
        const {next} = world.zone
        const {me} = this
        for (let n = 0; n < 12; n++) {
            // 来た側の縁に近い場所ほど選ばれやすい。
            const a = Math.atan2(me.pos.z - next.z, me.pos.x - next.x) + random(-1.1, 1.1)
            const r = next.r * random(0.25, 0.85)
            const p = world.map.nav.nearest({x: next.x + Math.cos(a) * r, z: next.z + Math.sin(a) * r}, 6)
            if (p) {
                return p
            }
        }
        return {x: next.x, z: next.z}
    }

    private pickSpot(world: World): Point {
        const {next} = world.zone
        const {me} = this
        for (let n = 0; n < 14; n++) {
            const a = random(0, Math.PI * 2)
            const r = random(12, 70)
            const p = world.map.nav.nearest({x: me.pos.x + Math.cos(a) * r, z: me.pos.z + Math.sin(a) * r}, 4)
            if (p && distance(p, next) < next.r * 0.92) {
                return p
            }
        }
        return this.pickShelter(world)
    }

    // ---- 戦う ----

    // 距離に合う銃へ持ち替える。
    private choose(d: number | null) {
        const {me, c} = this
        const score = (i: number) => {
            const g = me.guns[i]
            if (!me.loaded(g)) {
                return -99
            }
            const spec = GUNS[g.id]
            return spec.rank * 7 + (g.rounds > 0 ? 6 : 0) - (d === null ? 0 : Math.abs(Math.log(d / spec.range)) * 9)
        }
        const best = score(0) >= score(1) ? 0 : 1
        const now = me.slot === PAN ? -99 : score(me.slot)
        if (score(best) > -99 && score(best) > now + 7) {
            c.slot = best
        } else if (score(best) === -99 && me.slot !== PAN) {
            c.slot = PAN
        }
    }

    private fight(world: World, enemy: Actor, danger: boolean, dt: number) {
        const {me, c, last} = this
        const d = Math.max(1, Math.hypot(last.x - me.pos.x, last.z - me.pos.z))
        this.moveLeft -= dt
        if (!me.armed) {
            // 銃がなければ、フライパンで殴りかかる。
            c.slot = me.slot === PAN ? null : PAN
            this.walk(this.toward(world, last, dt), true)
            this.turn(yawTo(me.pos, last), 0, 420, dt)
            c.fire = this.visible && d < 2.1 && me.swing < 0
            if (this.lostFor > 3) {
                this.enemy = null
            }
            return
        }
        if (!this.visible || me.gun === null || me.gun.rounds === 0) {
            this.choose(d)
        }
        const {gun} = me
        const spec = gun && GUNS[gun.id]
        if (gun && spec && !me.action && (gun.rounds === 0 || (!this.visible && this.lostFor > 0.8 && gun.rounds < spec.mag * 0.6))) {
            c.reload = true
        }
        const weak = me.hp < 45 || me.action?.kind === "reload"
        if (!this.visible && this.lostFor > 1 && me.hp < 62 && me.bestHeal() && d > 10) {
            c.heal = true
        }
        if (this.moveLeft <= 0) {
            this.decide(world, enemy, d, weak)
        }

        let dir: Point | null = null
        if (danger || (world.zone.shrinking && world.zone.toNext(me.pos) > 0 && !this.visible)) {
            dir = this.toward(world, this.shelter?.phase === world.zone.phase ? this.shelter.at : world.zone.next, dt)
        } else if (me.action?.kind === "heal") {
            dir = null
        } else if (this.move === "cover" && this.coverAt) {
            dir = this.toward(world, this.coverAt, dt)
            c.crouch = !dir
        } else if (this.move === "push" || (!this.visible && this.lostFor > 2.2 && this.courage > 0.35 && !weak)) {
            dir = this.toward(world, last, dt)
        } else if (this.move === "strafe") {
            const yaw = yawTo(me.pos, last)
            dir = {x: Math.cos(yaw) * this.side, z: -Math.sin(yaw) * this.side}
            const ahead = {x: me.pos.x + dir.x * 1.2, z: me.pos.z + dir.z * 1.2}
            if (!world.map.nav.straight(me.pos, ahead)) {
                this.side *= -1
                dir = null
            }
        } else {
            c.crouch = d > 22 && this.skill > 0.25
        }
        const shooting = this.visible && !!gun && gun.rounds > 0
        this.walk(dir, !shooting)
        this.aimAt(world, enemy, d, dt)
        if (shooting && spec) {
            this.shoot(world, enemy, d, spec.auto, spec.rate, dt)
        }
        if (!this.visible && me.grenades > 0 && this.lostFor > 0.8 && this.lostFor < 0.8 + dt * 1.5 && d > 11 && d < 32 && Math.random() < 0.35) {
            c.pitch = 0.5
            c.grenade = true
        }
        if (!this.visible && this.lostFor > (this.courage > 0.35 ? 10 : 5)) {
            this.enemy = null
        }
    }

    private decide(world: World, enemy: Actor, d: number, weak: boolean) {
        const {me} = this
        const spec = me.gun && GUNS[me.gun.id]
        this.moveLeft = random(0.7, 1.8)
        this.side = Math.random() < 0.5 ? -1 : 1
        if ((weak || (d > 30 && Math.random() < 0.3)) && d > 5) {
            this.coverAt = this.findCover(world, enemy)
            if (this.coverAt) {
                this.move = "cover"
                this.moveLeft = random(2, 3.5)
                return
            }
        }
        if (spec && d > spec.range * 1.7 && !spec.scope) {
            this.move = this.courage > 0.45 ? "push" : "hold"
        } else {
            this.move = d < 30 || Math.random() < 0.45 ? "strafe" : "hold"
        }
    }

    // 相手から見えない、近くの場所。
    private findCover(world: World, enemy: Actor): Point | null {
        const {me} = this
        const eye = enemy.eye
        for (let n = 0; n < 16; n++) {
            const a = random(0, Math.PI * 2)
            const r = 1.5 + n * 0.55
            const x = me.pos.x + Math.cos(a) * r
            const z = me.pos.z + Math.sin(a) * r
            if (!world.map.nav.free(x, z) || !world.map.nav.straight(me.pos, {x, z})) {
                continue
            }
            const y = world.map.space.floorAt(x, z, me.pos.y + 1)
            if (!world.map.space.visible(eye, {x, y: y + 0.9, z})) {
                return {x, z}
            }
        }
        return null
    }

    private aimAt(world: World, enemy: Actor, d: number, dt: number) {
        const {me, last, c} = this
        const spec = me.gun && GUNS[me.gun.id]
        const target: Vec = {...last}
        if (this.visible && spec) {
            // 弾が届くまでの相手の動きと、弾の落下を見込む。
            Object.assign(target, enemy.chest)
            const flight = d / spec.speed
            target.x += enemy.vel.x * flight
            target.z += enemy.vel.z * flight
            target.y += GRAVITY * 0.5 * flight * flight
            if (this.skill > 0.75) {
                target.y += enemy.tall * 0.2
            }
        }
        const eye = me.eye
        this.errorLeft -= dt
        if (this.errorLeft <= 0) {
            this.errorLeft = random(0.22, 0.5)
            const settle = 0.34 + 1.1 * Math.exp(-this.seenFor / mix(1.9, 0.9, this.skill))
            const rush = 1 + enemy.speed * 0.07 + me.speed * 0.05
            const mercy = enemy === world.player ? world.rules.error : me.bot ? RIVALRY : 1
            const size = mix(3, 1.05, this.skill) * settle * rush * mercy * DEG
            this.errorYaw = random(-1, 1) * size
            this.errorPitch = random(-0.6, 0.6) * size
        }
        const yaw = yawTo(eye, target) + this.errorYaw
        const pitch = Math.atan2(target.y - eye.y, Math.hypot(target.x - eye.x, target.z - eye.z)) + this.errorPitch
        this.turn(yaw, pitch, mix(190, 400, this.skill), dt)
        c.aim = this.visible && d > 11 && this.move !== "push"
    }

    private shoot(world: World, enemy: Actor, d: number, auto: boolean, rate: number, dt: number) {
        const {me, c} = this
        this.pause -= dt
        const reaction = mix(0.8, 0.26, this.skill) + (enemy === world.player ? world.rules.reaction : 0)
        const off = Math.abs(wrap(yawTo(me.pos, enemy.pos) - me.yaw))
        if (this.seenFor < reaction || off > Math.atan(0.7 / d) + 3.5 * DEG) {
            return
        }
        if (!auto) {
            if (this.pause <= 0) {
                c.fire = true
                this.pause = rate + random(0.05, rate > 1 ? 1.1 : 0.3)
            }
            return
        }
        if (this.burst > 0) {
            this.burst -= dt
            c.fire = true
            if (this.burst <= 0) {
                this.pause = random(0.15, 0.45) * (d > 40 ? 1.8 : 1)
            }
        } else if (this.pause <= 0) {
            this.burst = d < 14 ? 0.9 : d < 40 ? 0.42 : 0.24
        }
    }
}
