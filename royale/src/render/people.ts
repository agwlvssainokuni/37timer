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

import {type BufferGeometry, Group, type Material, Mesh, type Scene, Vector3} from "three"
import {type Actor, CROUCH, PAN, STAND} from "../sim/actor.ts"
import type {GunId} from "../sim/items.ts"
import {clamp, follow, mix, wrap} from "../sim/math.ts"
import type {World} from "../sim/world.ts"
import {backPanModel, bodyParts, chuteModel, gunModel, helmetModel, panModel, vestModel} from "./models.ts"

// 島にいる人の姿と動き

const SHIRTS = [0x7a6f52, 0x566b78, 0x8a4f43, 0x5d7350, 0x9a8a5c, 0x4f5560, 0x8f6f8a, 0xb07a3f]
const PANTS = [0x4a4a42, 0x5c5240, 0x39424c, 0x6b6250]
const VISIBLE = 480

type Body = {
    root: Group,
    legs: Group,
    spine: Group,
    neck: Group,
    arms: Group,
    thighs: Group[],
    shins: Group[],
    weapon: Mesh,
    helmet: Mesh,
    vest: Mesh,
    pan: Mesh,
    chute: Mesh,
    look: string,
}

export class People {
    private readonly scene: Scene
    private readonly material: Material
    private readonly bodies = new Map<Actor, Body>()
    private readonly shapes = new Map<string, BufferGeometry>()

    constructor(scene: Scene, material: Material) {
        this.scene = scene
        this.material = material
    }

    private shape(key: string, create: () => BufferGeometry) {
        const g = this.shapes.get(key) ?? create()
        this.shapes.set(key, g)
        return g
    }

    clear() {
        for (const {root} of this.bodies.values()) {
            root.removeFromParent()
        }
        this.bodies.clear()
    }

    private create(actor: Actor): Body {
        const shirt = actor.bot ? SHIRTS[actor.id % SHIRTS.length] : 0x4f8a5b
        const pants = PANTS[actor.id % PANTS.length]
        const part = (name: "torso" | "head" | "arms" | "thigh" | "shin") =>
            this.shape(`${name}:${shirt}:${pants}`, () => bodyParts(shirt, pants)[name])
        const mesh = (g: BufferGeometry) => {
            const m = new Mesh(g, this.material)
            m.castShadow = true
            m.receiveShadow = true
            return m
        }
        const root = new Group()
        root.rotation.order = "YXZ"
        const legs = new Group()
        const spine = new Group()
        const neck = new Group()
        neck.position.y = 0.56
        neck.add(mesh(part("head")))
        const arms = new Group()
        arms.position.y = 0.44
        arms.add(mesh(part("arms")))
        const weapon = mesh(this.shape("pan", panModel))
        weapon.position.set(0.085, -0.09, -0.3)
        arms.add(weapon)
        const vest = mesh(this.shape("vest:1", () => vestModel(1)))
        const pan = mesh(this.shape("back", backPanModel))
        pan.position.y = 0.05
        const helmet = mesh(this.shape("helmet:1", () => helmetModel(1)))
        neck.add(helmet)
        spine.add(mesh(part("torso")), neck, arms, vest, pan)
        const thighs: Group[] = []
        const shins: Group[] = []
        for (const side of [-1, 1]) {
            const thigh = new Group()
            thigh.position.x = side * 0.095
            thigh.add(mesh(part("thigh")))
            const shin = new Group()
            shin.position.y = -0.43
            shin.add(mesh(part("shin")))
            thigh.add(shin)
            legs.add(thigh)
            thighs.push(thigh)
            shins.push(shin)
        }
        const chute = mesh(this.shape("chute", chuteModel))
        chute.position.y = 1.3
        root.add(legs, spine, chute)
        this.scene.add(root)
        return {root, legs, spine, neck, arms, thighs, shins, weapon, helmet, vest, pan, chute, look: ""}
    }

    // 銃口の位置。弾の光の出どころにする。
    muzzle(actor: Actor): Vector3 {
        const body = this.bodies.get(actor)
        const gun = actor.gun
        if (!body || !gun || !body.root.visible) {
            return new Vector3(actor.pos.x, actor.pos.y + actor.tall * 0.8, actor.pos.z)
        }
        return body.weapon.localToWorld(new Vector3(...gunModel(gun.id).muzzle))
    }

    update(world: World, eye: Vector3, thirdPerson: boolean, dt: number) {
        for (const actor of world.actors) {
            const near = Math.hypot(actor.pos.x - eye.x, actor.pos.z - eye.z) < VISIBLE
            const shown = near && actor.mode !== "plane" && (actor.alive || actor.fallen < 6) && (actor !== world.player || thirdPerson)
            let body = this.bodies.get(actor)
            if (!shown) {
                if (body) {
                    body.root.visible = false
                }
                continue
            }
            if (!body) {
                body = this.create(actor)
                this.bodies.set(actor, body)
            }
            body.root.visible = true
            this.dress(actor, body)
            this.pose(actor, body, dt)
        }
    }

    // 持ち物が変わったら、見た目も変える。
    private dress(actor: Actor, body: Body) {
        const gun: GunId | undefined = actor.gun?.id
        const look = `${gun}|${actor.slot}|${actor.helmet.level}|${actor.vest.level}`
        if (look === body.look) {
            return
        }
        body.look = look
        body.weapon.geometry = gun ? gunModel(gun).geometry : this.shape("pan", panModel)
        body.pan.visible = actor.slot !== PAN
        const helmet = actor.helmet.level
        body.helmet.visible = helmet > 0
        if (helmet > 0) {
            body.helmet.geometry = this.shape(`helmet:${helmet}`, () => helmetModel(helmet))
        }
        const vest = actor.vest.level
        body.vest.visible = vest > 0
        if (vest > 0) {
            body.vest.geometry = this.shape(`vest:${vest}`, () => vestModel(vest))
        }
    }

    private pose(actor: Actor, {root, legs, spine, neck, arms, thighs, shins, chute}: Body, dt: number) {
        const {pos, mode} = actor
        root.position.set(pos.x, pos.y, pos.z)
        root.rotation.y = actor.yaw
        chute.visible = mode === "chute"

        if (mode === "fall") {
            // うつ伏せで手足を広げる。
            root.rotation.x = mix(root.rotation.x, -1.25, follow(5, dt))
            spine.position.y = legs.position.y = 0.9
            spine.rotation.x = 0.15
            arms.rotation.x = 1.4
            neck.rotation.x = 0.9
            thighs.forEach((t, i) => t.rotation.set(-0.3, 0, i ? 0.4 : -0.4))
            shins.forEach((s) => s.rotation.x = -0.7)
            return
        }
        if (mode === "dead") {
            const t = clamp(actor.fallen / 0.45, 0, 1)
            root.rotation.x = Math.PI / 2 * t * t
            root.position.y += 0.14 * t - Math.max(0, actor.fallen - 4.5) * 0.3
            arms.rotation.x = 0.9 * t
            return
        }
        root.rotation.x = mode === "chute" ? mix(root.rotation.x, 0, follow(4, dt)) : 0

        const stand = clamp((actor.tall - CROUCH) / (STAND - CROUCH), 0, 1)
        const hip = mix(0.43, 0.9, stand)
        spine.position.y = legs.position.y = hip
        const lean = mix(0.34, actor.sprinting ? 0.24 : 0.04, stand)
        spine.rotation.x = -lean
        const pitch = clamp(actor.pitch + actor.kickPitch, -1.2, 1.2)
        arms.rotation.x = lean + (actor.sprinting || actor.action?.kind === "reload" ? -0.6 : pitch)
        if (actor.swing >= 0) {
            arms.rotation.x += Math.sin(Math.min(1, actor.swing / 0.3) * Math.PI) * 1.3
        }
        neck.rotation.x = lean + pitch * 0.6

        // 進む向きに足を向ける。後ろ向きに歩くときは、足の動きを逆にする。
        const moving = clamp(actor.speed / 6.6, 0, 1)
        let off = actor.speed > 0.4 ? wrap(Math.atan2(-actor.vel.x, -actor.vel.z) - actor.yaw) : 0
        let way = 1
        if (Math.abs(off) > 1.75) {
            off = wrap(off + Math.PI)
            way = -1
        }
        legs.rotation.y = mix(legs.rotation.y, off * 0.75, follow(10, dt))
        const phase = actor.stride * mix(3, 2.5, moving) * way
        const swing = (actor.grounded ? 0.95 : 0.2) * moving ** 0.7
        thighs.forEach((thigh, i) => {
            const a = phase + i * Math.PI
            const bent = mix(i ? 1.35 : 0.25, 0, stand)
            thigh.rotation.set(bent + Math.sin(a) * swing * mix(0.5, 1, stand) + (mode === "chute" ? 0.35 : 0), 0, 0)
            shins[i].rotation.x = -mix(i ? 1.5 : 1.75, 0, stand) - Math.max(0, Math.cos(a)) * swing * 1.25 - (mode === "chute" ? 0.5 : 0)
        })
    }
}
