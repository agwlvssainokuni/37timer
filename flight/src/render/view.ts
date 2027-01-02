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
    AdditiveBlending,
    type BufferGeometry,
    Color,
    DirectionalLight,
    DoubleSide,
    Euler,
    FogExp2,
    Group,
    HemisphereLight,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshLambertMaterial,
    type Object3D,
    PerspectiveCamera,
    Quaternion,
    Scene,
    SphereGeometry,
    SRGBColorSpace,
    Vector3,
    WebGLRenderer,
    BoxGeometry,
    DynamicDrawUsage,
} from "three"
import {clamp, DEG, follow, forwardOf, random, rightOf, upOf} from "../sim/math.ts"
import {CRUISE_SPEED, MAX_SPEED} from "../sim/player.ts"
import {GYOZA_COUNT, GYOZA_RING} from "../sim/fortress.ts"
import type {UnitKind} from "../sim/unit.ts"
import type {GameEvent, World} from "../sim/world.ts"
import {Particles, Vapor} from "./effects.ts"
import {
    aaGun, baseBuildings, bomber, cloverEmblem, enemyJet, flameModel, gyozaModel, JET_SCALE, lidModel,
    missileModel, oilTank, plateModel, playerJet, radarSite, samSite, warship,
} from "./models.ts"
import {createClouds, createLand, createSea, createSky, modelMaterial, PALETTES} from "./scenery.ts"
import {groundTexture, puffTexture, waveTexture} from "./textures.ts"

export type ViewMode = "chase" | "cockpit" | "title"

const MAX_BULLETS = 160
const STILL = window.matchMedia("(prefers-reduced-motion: reduce)")

export class View {
    readonly camera = new PerspectiveCamera(60, 1, 2, 60000)
    mode: ViewMode = "chase"
    // 目で追う場所。nullなら機首の方向を見る。
    focus: Vector3 | null = null
    private readonly renderer: WebGLRenderer
    private readonly wave = waveTexture()
    private readonly puff = puffTexture()
    private readonly ground = groundTexture()
    private readonly material = modelMaterial()
    private readonly burnt = new MeshLambertMaterial({color: 0x1c1714})
    private readonly flameMaterial = new MeshBasicMaterial({
        vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    })
    private readonly tint = new Color()
    private readonly coreMaterial = new MeshBasicMaterial({color: 0xff4a20})
    private readonly geometries = new Map<string, BufferGeometry>()

    private world: World | null = null
    private scene = new Scene()
    private particles = new Particles(this.puff)
    private vapors = [new Vapor(), new Vapor()]
    private sky: Object3D = new Group()
    private sea: ReturnType<typeof createSea> | null = null
    private clouds: ReturnType<typeof createClouds> | null = null
    private player = new Group()
    private flames: Mesh[] = []
    private plate: Group | null = null
    private lid: Mesh | null = null
    private tracers = this.createTracers()
    private readonly unitMeshes = new Map<number, Object3D>()
    private readonly missileMeshes = new Map<number, Mesh>()
    private readonly trails = new Map<number, Vector3>()
    private readonly cameraQuat = new Quaternion()
    private look = 0
    private readonly looked = new Vector3()
    private shake = 0
    private sortWait = 0
    private time = 0
    private pixelRatio = Math.min(window.devicePixelRatio, 2)
    private slowFrames = 0
    private frames = 0
    private readonly light: boolean

    constructor(canvas: HTMLCanvasElement, touch: boolean) {
        // スマートフォンでは雲と木を減らす。
        this.light = touch
        this.renderer = new WebGLRenderer({canvas, antialias: !touch || window.devicePixelRatio < 2, powerPreference: "high-performance"})
        this.renderer.outputColorSpace = SRGBColorSpace
        this.resize()
    }

    resize() {
        const w = window.innerWidth
        const h = window.innerHeight
        this.renderer.setPixelRatio(this.pixelRatio)
        this.renderer.setSize(w, h, false)
        this.camera.aspect = w / h
    }

    // 動きが重いときは、解像度を下げて滑らかさを優先する。
    private adapt(dt: number) {
        this.frames++
        if (dt > 1 / 42) {
            this.slowFrames++
        }
        if (this.frames >= 90) {
            if (this.slowFrames > 45 && this.pixelRatio > 0.75) {
                this.pixelRatio = Math.max(0.75, this.pixelRatio * 0.8)
                this.resize()
            }
            this.frames = 0
            this.slowFrames = 0
        }
    }

    private shared(name: string, create: () => BufferGeometry) {
        let g = this.geometries.get(name)
        if (!g) {
            g = create()
            this.geometries.set(name, g)
        }
        return g
    }

    private createTracers() {
        const mesh = new InstancedMesh(
            new BoxGeometry(0.5, 0.5, 26),
            new MeshBasicMaterial({color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false}),
            MAX_BULLETS,
        )
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        mesh.frustumCulled = false
        mesh.renderOrder = 3
        return mesh
    }

    load(world: World) {
        this.dispose()
        this.world = world
        const p = PALETTES[world.mission.sky]
        const scene = new Scene()
        this.scene = scene
        scene.fog = new FogExp2(p.fog, p.fogDensity)
        const sun = new DirectionalLight(p.sunColor, p.sunPower)
        sun.position.copy(p.sun)
        scene.add(sun, new HemisphereLight(p.ambient, p.ground, p.ambientPower))

        this.sky = createSky(p, this.wave)
        this.sea = createSea(p, this.wave)
        this.clouds = createClouds(p, this.puff, this.light ? 26 : 44)
        scene.add(this.sky, this.sea.mesh, this.clouds.mesh)
        scene.add(createLand(world.terrain, p, this.ground, this.light ? 1200 : 3200))
        const [base] = world.mission.terrain.flats
        if (base) {
            const buildings = new Mesh(baseBuildings(), this.material)
            buildings.position.set(base.x, base.h, base.z)
            scene.add(buildings)
        }

        this.particles = new Particles(this.puff)
        this.vapors = [new Vapor(), new Vapor()]
        this.tracers = this.createTracers()
        scene.add(this.particles.mesh, this.tracers, ...this.vapors.map((v) => v.mesh))
        this.player = this.createPlayer()
        scene.add(this.player)
        this.cameraQuat.copy(world.player.quat)
        this.look = 0
        this.shake = 0
        this.sortWait = 0
    }

    private dispose() {
        const shared = new Set(this.geometries.values())
        this.scene.traverse((o) => {
            if (o instanceof Mesh && !shared.has(o.geometry)) {
                o.geometry.dispose()
            }
            if (o instanceof InstancedMesh) {
                o.dispose()
            }
        })
        this.unitMeshes.clear()
        this.missileMeshes.clear()
        this.trails.clear()
        this.plate = null
        this.lid = null
    }

    private createPlayer() {
        const group = new Group()
        group.add(new Mesh(this.shared("player", playerJet), this.material))
        const emblem = this.shared("emblem", cloverEmblem)
        for (const side of [-1, 1]) {
            // 垂直尾翼の外側
            const mark = new Mesh(emblem, this.material)
            const cant = 26 * DEG
            mark.position.set(side * (1.75 + 1.35 * Math.sin(cant) + 0.2), 0.5 + 1.5 * Math.cos(cant), 6.7).multiplyScalar(JET_SCALE)
            mark.rotation.set(0, side * Math.PI / 2, 0)
            mark.rotateX(cant)
            mark.scale.setScalar(0.85)
            group.add(mark)
        }
        this.flames = [-1, 1].map((side) => {
            const flame = new Mesh(this.shared("flame", () => flameModel(0.95, 13)), this.flameMaterial)
            flame.position.set(side * 0.8 * JET_SCALE, 0, 9.3 * JET_SCALE)
            group.add(flame)
            return flame
        })
        return group
    }

    private createUnit(kind: UnitKind) {
        const models: Record<UnitKind, () => BufferGeometry> = {
            fighter: () => enemyJet(false),
            ace: () => enemyJet(true),
            bomber,
            sam: samSite,
            aagun: aaGun,
            radar: radarSite,
            tank: oilTank,
            ship: warship,
            gyoza: gyozaModel,
            core: () => new SphereGeometry(34, 24, 16),
        }
        return new Mesh(this.shared(kind, models[kind]), kind === "core" ? this.coreMaterial : this.material)
    }

    private createPlate() {
        const plate = new Group()
        plate.add(new Mesh(this.shared("plate", plateModel), this.material))
        this.lid = new Mesh(this.shared("lid", lidModel), this.material)
        this.lid.position.y = 14
        plate.add(this.lid)
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2
            const jet = new Mesh(this.shared("jet", () => flameModel(20, 110).rotateX(Math.PI / 2)), this.flameMaterial)
            jet.position.set(Math.cos(a) * 150, -14, Math.sin(a) * 150)
            plate.add(jet)
        }
        return plate
    }

    handle(event: GameEvent) {
        switch (event.type) {
            case "explosion":
                this.particles.explosion(event.pos, event.size)
                this.shake = Math.max(this.shake, clamp(event.size * 12 / (event.pos.distanceTo(this.camera.position) + 1), 0, 1))
                break
            case "spark":
                this.particles.spark(event.pos)
                break
            case "flare":
                this.particles.flare(event.pos, event.vel)
                break
            case "damage":
                this.shake = Math.max(this.shake, event.amount > 5 ? 1 : 0.3)
                break
        }
    }

    render(dt: number) {
        const {world} = this
        if (!world) {
            return
        }
        this.time += dt
        this.syncPlayer(dt, world)
        this.syncUnits(dt, world)
        this.syncFortress(world)
        this.syncMissiles(world)
        this.syncTracers(world)
        this.particles.update(dt)
        this.moveCamera(dt, world)

        this.sky.position.copy(this.camera.position)
        if (this.sea) {
            this.sea.mesh.position.set(this.camera.position.x, 0, this.camera.position.z)
            this.sea.time.value = this.time
        }
        this.sortWait -= dt
        if (this.sortWait <= 0) {
            this.sortWait = 0.6
            this.clouds?.sort(this.camera.position)
        }
        this.renderer.render(this.scene, this.camera)
        this.adapt(dt)
    }

    private syncPlayer(dt: number, {player}: World) {
        this.player.visible = player.alive && this.mode !== "cockpit"
        this.player.position.copy(player.pos)
        this.player.quaternion.copy(player.quat)
        const power = clamp((player.throttle - 0.3) / 0.7, 0.05, 1)
        for (const flame of this.flames) {
            flame.scale.set(1, 1, power * random(0.8, 1.15))
        }
        const side = rightOf(player.quat)
        const strength = player.alive && this.mode !== "cockpit" ? clamp((player.load - 0.55) * 2.4, 0, 1) : 0
        const back = forwardOf(player.quat).multiplyScalar(-4 * JET_SCALE)
        this.vapors.forEach((v, i) => v.update(dt, player.wing((i ? 1 : -1) * 6.9 * JET_SCALE).add(back), side, strength))
        if (player.alive && player.hp < 40 && this.mode !== "cockpit") {
            this.particles.smoke(player.pos.clone().addScaledVector(back, 2), 5, 0x3b3836, 1.2, 0.45)
        }
    }

    private syncUnits(dt: number, world: World) {
        const seen = new Set<number>()
        for (const unit of world.units) {
            seen.add(unit.id)
            let mesh = this.unitMeshes.get(unit.id)
            if (!mesh) {
                mesh = this.createUnit(unit.kind)
                this.unitMeshes.set(unit.id, mesh)
                if (unit.fortress) {
                    this.plate ??= this.createPlate()
                    this.plate.add(mesh)
                    const i = unit.fortress.parts.indexOf(unit)
                    const a = i / GYOZA_COUNT * Math.PI * 2
                    if (unit.kind === "core") {
                        mesh.position.set(0, 38, 0)
                    } else {
                        mesh.position.set(Math.cos(a) * GYOZA_RING, 9, Math.sin(a) * GYOZA_RING)
                        // 渦を描くように少し斜めに並べる。
                        mesh.rotation.y = -a + 0.5
                        mesh.scale.setScalar(1.05)
                    }
                    this.scene.add(this.plate)
                } else {
                    this.scene.add(mesh)
                }
            }
            if (unit.fortress) {
                if (!unit.alive && mesh instanceof Mesh && mesh.material !== this.burnt) {
                    mesh.material = this.burnt
                    mesh.scale.multiply(new Vector3(0.95, 0.6, 0.95))
                }
                if (!unit.alive && Math.random() < dt * 9) {
                    this.particles.smoke(unit.pos.clone(), 55, 0x2c2826, 3, 0.5)
                }
                continue
            }
            mesh.position.copy(unit.pos)
            mesh.quaternion.copy(unit.quat)
            if (unit.falling > 0) {
                this.particles.smoke(unit.pos, unit.radius * 0.5, 0x2c2826, 2.2, 0.6)
                this.particles.flame(unit.pos, unit.radius * 0.8)
            }
        }
        for (const [id, mesh] of this.unitMeshes) {
            if (!seen.has(id)) {
                mesh.removeFromParent()
                this.unitMeshes.delete(id)
            }
        }
    }

    private syncFortress({fortress}: World) {
        if (!fortress || !this.plate) {
            return
        }
        this.plate.position.copy(fortress.pos)
        this.plate.quaternion.copy(fortress.quat)
        if (!fortress.alive) {
            // 傾きながら落ちていく。
            this.plate.rotateZ(Math.min(0.5, fortress.sinking * 0.045))
            if (fortress.sinking < 14 && Math.random() < 0.16) {
                const a = random(0, Math.PI * 2)
                const r = random(0, 240)
                this.handle({type: "explosion", pos: new Vector3(Math.cos(a) * r, 20, Math.sin(a) * r).add(fortress.pos), size: random(25, 60)})
            }
        }
        if (this.lid && fortress.open && this.lid.visible) {
            // ふたが持ち上がって消える。
            this.lid.position.y += 1.6
            this.lid.visible = this.lid.position.y < 260
        }
        this.coreMaterial.color.setRGB(1, 0.18 + 0.14 * Math.sin(this.time * 7), 0.06)
    }

    private syncMissiles(world: World) {
        const seen = new Set<number>()
        for (const m of world.missiles) {
            seen.add(m.id)
            let mesh = this.missileMeshes.get(m.id)
            if (!mesh) {
                mesh = new Mesh(this.shared("missile", missileModel), this.material)
                this.missileMeshes.set(m.id, mesh)
                this.trails.set(m.id, m.pos.clone())
                this.scene.add(mesh)
            }
            mesh.position.copy(m.pos)
            mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, -1), m.dir)
            this.particles.flame(m.pos.clone().addScaledVector(m.dir, -6), 7, 0.07)
            // 一定の間隔で煙を残す。
            const last = this.trails.get(m.id)
            if (last) {
                const gap = m.pos.distanceTo(last)
                const n = Math.min(6, Math.floor(gap / 9))
                for (let i = 1; i <= n; i++) {
                    this.particles.smoke(last.clone().lerp(m.pos, i / n), 4.2, m.hostile ? 0xd9c9bd : 0xf2f5f8, 1.5, 0.55)
                }
                if (n > 0) {
                    last.copy(m.pos)
                }
            }
        }
        for (const [id, mesh] of this.missileMeshes) {
            if (!seen.has(id)) {
                mesh.removeFromParent()
                this.missileMeshes.delete(id)
                this.trails.delete(id)
            }
        }
    }

    private syncTracers(world: World) {
        const m = new Matrix4()
        const q = new Quaternion()
        const front = new Vector3(0, 0, -1)
        const one = new Vector3(1, 1, 1)
        const count = Math.min(MAX_BULLETS, world.bullets.length)
        for (let i = 0; i < count; i++) {
            const b = world.bullets[world.bullets.length - 1 - i]
            q.setFromUnitVectors(front, b.vel.clone().normalize())
            this.tracers.setMatrixAt(i, m.compose(b.pos, q, one))
            this.tracers.setColorAt(i, this.tint.set(b.hostile ? 0xff6a3a : 0xfff1c0))
        }
        this.tracers.count = count
        this.tracers.instanceMatrix.needsUpdate = true
        if (this.tracers.instanceColor) {
            this.tracers.instanceColor.needsUpdate = true
        }
    }

    private moveCamera(dt: number, world: World) {
        const {player, easy} = world
        const {camera} = this
        const wide = camera.aspect >= 1
        // 縦長の画面では、横の視野が狭くなりすぎないようにする。
        const boost = clamp((player.speed - CRUISE_SPEED) / (MAX_SPEED - CRUISE_SPEED), 0, 1) * 9
        const fov = wide ? 56 + boost : Math.min(92, 2 * Math.atan(Math.tan(25 * DEG) / camera.aspect) / DEG + boost)
        camera.fov += (fov - camera.fov) * follow(4, dt)
        camera.updateProjectionMatrix()

        if (this.mode === "title") {
            // メニューに隠れないよう、機体を右(縦長の画面では上)に寄せる。
            const w = window.innerWidth
            const h = window.innerHeight
            camera.setViewOffset(w, h, wide ? -w * 0.22 : 0, wide ? 0 : h * 0.3, w, h)
            const a = this.time * 0.12 + 2.4
            const offset = new Vector3(Math.sin(a) * 46, 9 + Math.sin(this.time * 0.17) * 7, Math.cos(a) * 46)
            camera.position.copy(player.pos).add(offset)
            camera.lookAt(player.pos)
            return
        }
        if (camera.view) {
            camera.clearViewOffset()
        }

        // かんたん操作では機体が自動で傾くため、画面は少しだけ傾ける。
        const wanted = player.quat.clone()
        if (easy) {
            const e = new Euler().setFromQuaternion(wanted, "YXZ")
            e.z *= this.mode === "cockpit" ? 0.6 : 0.3
            wanted.setFromEuler(e)
        }
        this.cameraQuat.slerp(wanted, this.mode === "cockpit" ? 1 : follow(7, dt))

        const view = this.cameraQuat.clone()
        if (this.focus) {
            this.looked.copy(this.focus)
        }
        this.look += ((this.focus ? 1 : 0) - this.look) * follow(8, dt)
        if (this.look > 0.01) {
            const m = new Matrix4().lookAt(player.pos, this.looked, upOf(this.cameraQuat))
            view.slerp(new Quaternion().setFromRotationMatrix(m), this.look)
        }
        camera.quaternion.copy(view)
        camera.position.copy(player.pos)
        if (this.mode === "chase") {
            const back = (wide ? 62 : 70) + boost * 0.7
            camera.position.add(new Vector3(0, wide ? 19 : 21, back).applyQuaternion(view))
        } else {
            camera.position.addScaledVector(forwardOf(player.quat), 12)
        }
        this.shake = Math.max(0, this.shake - dt * 1.9)
        if (!STILL.matches) {
            const s = this.shake ** 2 * 2.6 + clamp(player.load - 0.85, 0, 1) * 0.25 + boost * 0.012
            camera.position.add(new Vector3(random(-s, s), random(-s, s), random(-s, s)))
        }
        // 地面や海に潜らない。
        camera.position.y = Math.max(camera.position.y, world.terrain.groundAt(camera.position.x, camera.position.z) + 4)
    }
}
