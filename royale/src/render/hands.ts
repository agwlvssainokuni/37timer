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
    AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh,
    MeshBasicMaterial, PerspectiveCamera, Scene, Vector3,
} from "three"
import {type Actor, PAN} from "../sim/actor.ts"
import {type GunId, GUNS} from "../sim/items.ts"
import {clamp, DEG, follow, mix, smoothstep, wrap} from "../sim/math.ts"
import {grenadeModel, gunModel, handsModel, modelMaterial, panModel, sightModel} from "./models.ts"
import type {Palette} from "./scenery.ts"

// 一人称で見える、自分の手と武器。壁にめり込まないよう、景色のあとに重ねて描く。

const star = () => {
    const positions: number[] = []
    for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2
        const r = i % 2 ? 0.07 : 0.13
        positions.push(
            Math.cos(a - 0.28) * 0.022, Math.sin(a - 0.28) * 0.022, 0,
            Math.cos(a + 0.28) * 0.022, Math.sin(a + 0.28) * 0.022, 0,
            Math.cos(a) * r, Math.sin(a) * r, -0.05,
        )
    }
    const g = new BufferGeometry()
    g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
    return g
}

export class Hands {
    readonly scene = new Scene()
    readonly camera = new PerspectiveCamera(50, 1, 0.01, 10)
    private readonly root = new Group()
    private readonly rig = new Group()
    private readonly material = modelMaterial()
    private readonly models = new Map<string, Group>()
    private readonly sight = new Mesh(sightModel(), this.material)
    private readonly flash = new Mesh(star(), new MeshBasicMaterial({
        color: 0xffdf9a, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    }))
    private readonly sun = new DirectionalLight()
    private readonly sky = new HemisphereLight()
    private readonly fill = new AmbientLight(0xffffff, 0.25)
    private sunPower = 1
    private shown = ""
    private swayX = 0
    private swayY = 0
    private lastYaw = 0
    private lastPitch = 0
    private bob = 0
    private kick = 0
    private lastShot = -99
    private bright = 1

    constructor() {
        this.root.add(this.rig)
        this.scene.add(this.root, this.sun, this.sky, this.fill)
        this.flash.visible = false
    }

    light(p: Palette) {
        this.sun.color.set(p.sunColor)
        this.sun.position.copy(p.sun)
        this.sunPower = p.sunPower
        this.sky.color.set(p.ambient)
        this.sky.groundColor.set(p.ground)
        this.sky.intensity = p.ambientPower
    }

    private model(key: string): Group {
        let group = this.models.get(key)
        if (!group) {
            group = new Group()
            if (key === "pan") {
                group.add(new Mesh(panModel(), this.material), new Mesh(handsModel(null), this.material))
            } else if (key === "grenade") {
                const g = new Mesh(grenadeModel(), this.material)
                g.position.set(0, 0.02, -0.02)
                group.add(g, new Mesh(handsModel(null), this.material))
            } else {
                const {geometry, hold} = gunModel(key as GunId)
                group.add(new Mesh(geometry, this.material), new Mesh(handsModel(hold), this.material))
            }
            this.models.set(key, group)
        }
        return group
    }

    // 銃口の位置(カメラの座標系)
    muzzle(actor: Actor): Vector3 {
        const gun = actor.gun
        return gun ? this.rig.localToWorld(new Vector3(...gunModel(gun.id).muzzle)) : new Vector3()
    }

    update(actor: Actor, lit: boolean, aspect: number, dt: number) {
        const throwing = actor.action?.kind === "throw"
        const key = throwing ? "grenade" : actor.slot === PAN || !actor.gun ? "pan" : actor.gun.id
        if (key !== this.shown) {
            this.rig.clear()
            this.rig.add(this.model(key))
            this.shown = key
        }
        const gun = key === "pan" || key === "grenade" ? null : actor.gun
        const model = gun && gunModel(gun.id)
        if (gun?.sight && model) {
            this.sight.position.set(0, model.sight + 0.012, -0.03)
            this.rig.add(this.sight)
        } else {
            this.sight.removeFromParent()
        }
        this.bright = mix(this.bright, lit ? 1 : 0.18, follow(6, dt))
        this.sun.intensity = this.sunPower * this.bright

        // 視点を振ると、少し遅れてついてくる。
        const turn = wrap(actor.yaw - this.lastYaw)
        const tilt = actor.pitch - this.lastPitch
        this.lastYaw = actor.yaw
        this.lastPitch = actor.pitch
        this.swayX = mix(this.swayX + clamp(turn, -0.3, 0.3) * 0.12, 0, follow(9, dt))
        this.swayY = mix(this.swayY - clamp(tilt, -0.3, 0.3) * 0.12, 0, follow(9, dt))

        const ads = smoothstep(0, 1, actor.aiming)
        const steady = 1 - ads * 0.88
        this.bob = actor.stride * 2.9
        const pace = clamp(actor.speed / 5, 0, 1.3) * (actor.grounded ? 1 : 0.2)
        const bobX = Math.sin(this.bob) * 0.011 * pace * steady
        const bobY = -Math.abs(Math.cos(this.bob)) * 0.012 * pace * steady

        if (actor.lastShot !== this.lastShot) {
            this.lastShot = actor.lastShot
            if (gun && actor.lastShot > 0) {
                this.kick = Math.min(1.4, this.kick + clamp(GUNS[gun.id].recoil * 0.55, 0.35, 1.2))
                this.flash.visible = true
                this.flash.rotation.z = Math.random() * 6
                this.flash.scale.setScalar(0.8 + Math.random() * 0.5)
                this.flash.userData.left = 0.045
            }
        }
        this.kick *= 1 - follow(13, dt)
        this.flash.userData.left = (this.flash.userData.left ?? 0) - dt
        this.flash.visible &&= this.flash.userData.left > 0
        if (model) {
            this.flash.position.set(...model.muzzle)
            this.rig.add(this.flash)
        } else {
            this.flash.removeFromParent()
        }

        const narrow = clamp(aspect * 0.85, 0.42, 1)
        const line = model ? model.sight + (gun?.sight ? 0.012 : 0) : 0
        const pos = this.rig.position
        const rot = this.rig.rotation
        pos.set(
            mix(0.15 * narrow, 0, ads) + this.swayX * steady + bobX,
            mix(-0.19, -line, ads) + this.swayY * steady + bobY,
            mix(-0.47, -0.3, ads) + this.kick * 0.045,
        )
        rot.set(this.kick * mix(0.07, 0.012, ads) + this.swayY * 0.6, mix(0.05, 0, ads) - this.swayX * 0.8, this.swayX * 1.4)

        // 走るときは銃を斜めに下げ、しまう・取り出す・装填するときは手元へ引く。
        const run = this.follow("run", actor.sprinting ? 1 : 0, 9, dt)
        pos.x -= run * 0.05 * narrow
        pos.y -= run * 0.045
        rot.y += run * 0.75
        rot.x -= run * 0.28
        const {action} = actor
        const t = action ? 1 - action.left / action.total : 0
        if (action?.kind === "swap") {
            pos.y -= (1 - smoothstep(0.1, 1, t)) * 0.3
            rot.x -= (1 - smoothstep(0.1, 1, t)) * 0.7
        } else if (action?.kind === "reload") {
            const down = smoothstep(0, 0.2, t) * smoothstep(1, 0.82, t)
            pos.y -= down * 0.075
            rot.z += down * 0.5
            rot.x += down * 0.28 + Math.sin(t * Math.PI * 4) * 0.05 * down
        } else if (throwing) {
            const swing = smoothstep(0, 0.45, t)
            pos.y += Math.sin(swing * Math.PI) * 0.16
            pos.z -= swing * 0.2
            pos.y -= smoothstep(0.5, 1, t) * 0.4
        }
        const away = this.follow("heal", action?.kind === "heal" || actor.swimming ? 1 : 0, 8, dt)
        pos.y -= away * 0.35
        if (actor.swing >= 0) {
            const s = actor.swing
            const back = smoothstep(0, 0.1, s) * smoothstep(0.24, 0.12, s)
            const hit = smoothstep(0.1, 0.22, s) * smoothstep(0.55, 0.3, s)
            pos.x += back * 0.1 - hit * 0.16
            pos.z -= hit * 0.12
            rot.y += -back * 0.5 + hit * 0.85
            rot.x += back * 0.6 - hit * 0.5
            rot.z += back * 0.4 - hit * 0.7
        }
        if (key === "pan") {
            pos.x += 0.07 * narrow
            pos.y -= 0.06
            rot.x += 0.3
            rot.y -= 0.35
        }
        this.rig.visible = !(gun && GUNS[gun.id].scope && actor.aiming > 0.82)
        this.camera.fov = mix(50, 40, ads) * (aspect < 1 ? 1.6 : 1)
        if (this.camera.aspect !== aspect || Math.abs(this.camera.fov - this.lastFov) > 0.01) {
            this.camera.aspect = aspect
            this.lastFov = this.camera.fov
            this.camera.updateProjectionMatrix()
        }
    }

    private lastFov = 0
    private readonly blends: Record<string, number> = {}

    private follow(name: string, goal: number, rate: number, dt: number) {
        const v = mix(this.blends[name] ?? 0, goal, follow(rate, dt))
        this.blends[name] = v
        return v
    }

    // 太陽の向きが合うよう、景色のカメラと同じ向きにそろえる。
    face(camera: PerspectiveCamera) {
        this.camera.quaternion.copy(camera.quaternion)
        this.root.quaternion.copy(camera.quaternion)
        this.scene.updateMatrixWorld()
    }
}

export const fovFor = (base: number, zoom: number) => Math.atan(Math.tan(base * DEG / 2) / zoom) * 2 / DEG
