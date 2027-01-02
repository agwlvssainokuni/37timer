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
    Color, DirectionalLight, DynamicDrawUsage, FogExp2, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type Object3D,
    PCFShadowMap, PerspectiveCamera, Quaternion, RingGeometry, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three"
import {type Goods, GUNS, type Item} from "../sim/items.ts"
import type {GameMap} from "../sim/map.ts"
import {aimOf, clamp, DEG, follow, mix} from "../sim/math.ts"
import {type Bullet, type GameEvent, PLANE_HEIGHT, type World} from "../sim/world.ts"
import {Marks, Particles, Tracers} from "./effects.ts"
import {fovFor, Hands} from "./hands.ts"
import {createGrass, createLand, createPlants, paintLand} from "./land.ts"
import {chuteModel, crateModel, goodsColor, goodsKey, goodsModel, grenadeModel, modelMaterial, planeModel} from "./models.ts"
import {People} from "./people.ts"
import {createClouds, createSea, createSky, createWall, PALETTES, type Palette, type Weather} from "./scenery.ts"
import {createTown} from "./town.ts"
import {grainTexture, heightTexture, puffTexture, waveTexture} from "./textures.ts"

const STILL = window.matchMedia("(prefers-reduced-motion: reduce)")
const ITEM_RANGE = 85
const SWIM_LINE = 0.35

export class View {
    readonly camera = new PerspectiveCamera(70, 1, 0.08, 2600)
    // いまの拡大率。視点の動かしやすさを合わせるのに使う。
    zoom = 1
    readonly land: { data: Uint8Array, size: number }
    private readonly renderer: WebGLRenderer
    private readonly scene = new Scene()
    private readonly touch: boolean
    private readonly map: GameMap
    private readonly wave = waveTexture()
    private readonly puff = puffTexture()
    private readonly material = modelMaterial()
    private readonly sun = new DirectionalLight()
    private readonly ambient = new HemisphereLight()
    private readonly hands = new Hands()
    private readonly people = new People(this.scene, this.material)
    private readonly particles = new Particles(this.puff)
    private readonly tracers = new Tracers()
    private readonly marks = new Marks()
    private readonly wall = createWall()
    private readonly grass: ReturnType<typeof createGrass>
    private readonly heights
    private readonly plane = new Mesh(planeModel(), this.material)
    private readonly crates: Group[] = []
    private readonly grenades: Mesh[] = []
    private readonly goods = new Map<string, InstancedMesh>()
    private readonly rings = new InstancedMesh(
        new RingGeometry(0.24, 0.3, 20).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({transparent: true, opacity: 0.65, depthWrite: false}), 400,
    )
    private itemsVersion = -1
    private itemsWait = 0

    private world: World | null = null
    private palette: Palette = PALETTES.day
    private sky: Object3D = new Group()
    private clouds: Object3D = new Group()
    private sea: ReturnType<typeof createSea> | null = null
    private eyeY = 0
    private bob = 0
    private shake = 0
    private lit = true
    private litWait = 0
    private smokeWait = 0
    private readonly deathLook = new Quaternion()
    private time = 0
    private pixelRatio = Math.min(window.devicePixelRatio, 2)
    private frames = 0
    private slowFrames = 0
    private shadowTurn = 0

    constructor(canvas: HTMLCanvasElement, map: GameMap, touch: boolean) {
        this.touch = touch
        this.map = map
        this.renderer = new WebGLRenderer({canvas, antialias: !touch || window.devicePixelRatio < 2, powerPreference: "high-performance"})
        this.renderer.outputColorSpace = SRGBColorSpace
        this.renderer.autoClear = false
        this.renderer.shadowMap.enabled = true
        this.renderer.shadowMap.type = PCFShadowMap
        this.renderer.shadowMap.autoUpdate = false
        const size = touch ? 1024 : 2048
        this.sun.castShadow = true
        this.sun.shadow.mapSize.set(size, size)
        this.sun.shadow.bias = -0.0006
        this.sun.shadow.normalBias = 0.05
        this.sun.shadow.camera.near = 1
        this.sun.shadow.camera.far = 900

        const grain = grainTexture()
        const {texture, data, size: landSize} = paintLand(map)
        this.land = {data, size: landSize}
        this.heights = heightTexture(map.terrain)
        this.grass = createGrass(texture, this.heights, touch)
        this.scene.add(
            this.sun, this.sun.target, this.ambient,
            createLand(map.terrain, texture, grain), createPlants(map, grain), createTown(map, grain), this.grass.mesh,
            this.particles.mesh, this.tracers.mesh, this.marks.mesh, this.wall.mesh, this.plane, this.rings,
        )
        this.plane.castShadow = true
        this.rings.instanceMatrix.setUsage(DynamicDrawUsage)
        this.rings.frustumCulled = false
        this.rings.renderOrder = 2
        this.setWeather("day")
        this.resize()
    }

    resize() {
        this.renderer.setPixelRatio(this.pixelRatio)
        this.renderer.setSize(window.innerWidth, window.innerHeight, false)
        this.camera.aspect = window.innerWidth / window.innerHeight
    }

    // 動きが重いときは、解像度を下げて滑らかさを優先する。
    private adapt(dt: number) {
        this.frames++
        this.slowFrames += Number(dt > 1 / 42)
        if (this.frames >= 90) {
            if (this.slowFrames > 45 && this.pixelRatio > 0.7) {
                this.pixelRatio = Math.max(0.7, this.pixelRatio * 0.82)
                this.resize()
            }
            this.frames = 0
            this.slowFrames = 0
        }
    }

    setWeather(weather: Weather) {
        const p = PALETTES[weather]
        this.palette = p
        for (const old of [this.sky, this.clouds, this.sea?.mesh]) {
            old?.removeFromParent()
            if (old instanceof Mesh) {
                old.geometry.dispose()
                old.material.dispose()
            }
        }
        this.scene.fog = new FogExp2(p.fog, p.fogDensity)
        this.sun.color.set(p.sunColor)
        this.sun.intensity = p.sunPower
        this.ambient.color.set(p.ambient)
        this.ambient.groundColor.set(p.ground)
        this.ambient.intensity = p.ambientPower
        this.sky = createSky(p, this.wave)
        this.clouds = createClouds(p, this.puff)
        this.sea = createSea(p, this.wave)
        this.sea.uniforms.depths.value = this.heights
        this.scene.add(this.sky, this.clouds, this.sea.mesh)
        this.hands.light(p)
    }

    // worldがnullなら、島だけを映す(タイトル画面)。
    load(world: World | null) {
        this.world = world
        this.people.clear()
        this.particles.clear()
        this.marks.clear()
        for (const mesh of this.goods.values()) {
            mesh.count = 0
        }
        this.rings.count = 0
        for (const o of [...this.crates, ...this.grenades]) {
            o.removeFromParent()
        }
        this.crates.length = 0
        this.grenades.length = 0
        this.itemsVersion = -1
        this.tracers.mesh.count = 0
        this.wall.mesh.visible = world !== null
        this.plane.visible = world !== null
        this.shake = 0
        this.zoom = 1
    }

    handle(event: GameEvent) {
        const {world, particles} = this
        if (!world) {
            return
        }
        switch (event.type) {
            case "shot":
                if (event.by !== world.player && this.near(event.by.pos, 260)) {
                    particles.flash(this.people.muzzle(event.by), 0.7)
                }
                break
            case "impact":
                if (this.near(event.pos, 140)) {
                    particles.impact(event.pos, event.normal, event.surface)
                    if (event.surface !== "ground" && event.surface !== "water") {
                        this.marks.add(event.pos, event.normal)
                    }
                }
                break
            case "hit":
                if (event.target !== world.player) {
                    particles.hit(event.pos, event.part === "head")
                } else {
                    this.shake = Math.min(1, this.shake + event.amount / 40)
                }
                break
            case "clang":
                particles.clang(event.pos)
                break
            case "kill":
                particles.leaves({x: event.target.pos.x, y: event.target.pos.y + 0.9, z: event.target.pos.z})
                break
            case "boom":
                particles.explosion(event.pos)
                this.shake = Math.min(1.5, this.shake + 14 / (this.camera.position.distanceTo(event.pos as Vector3) + 4))
                break
            case "land":
                if (event.by === world.player && event.hard) {
                    this.shake = Math.max(this.shake, 0.3)
                }
                break
        }
    }

    private near(pos: { x: number, z: number }, range: number) {
        return Math.hypot(pos.x - this.camera.position.x, pos.z - this.camera.position.z) < range
    }

    render(dt: number) {
        this.time += dt
        const {world, camera} = this
        if (world) {
            this.moveCamera(world, dt)
            const {mode} = world.player
            this.people.update(world, camera.position, mode !== "ground", dt)
            this.hands.update(world.player, this.lit, camera.aspect, dt)
            this.hands.face(camera)
            this.syncWorld(world, dt)
        } else {
            this.tourCamera()
        }
        this.particles.update(dt)
        this.syncScenery(dt)
        this.syncLight()

        this.renderer.clear()
        this.renderer.render(this.scene, camera)
        if (world?.player.mode === "ground") {
            this.renderer.clearDepth()
            this.renderer.render(this.hands.scene, this.hands.camera)
        }
        this.adapt(dt)
    }

    // ---- カメラ ----

    private tourCamera() {
        const {camera} = this
        const a = (STILL.matches ? 0 : this.time * 0.025) + 0.9
        camera.position.set(Math.cos(a) * 400, 150, Math.sin(a) * 400)
        camera.lookAt(0, 0, 0)
        // メニューのない側に島を寄せる。
        const shift = camera.aspect > 1.2 ? -0.17 : 0
        const w = window.innerWidth
        const h = window.innerHeight
        camera.setViewOffset(w, h, w * shift, camera.aspect < 1 ? h * 0.2 : 0, w, h)
        this.setFov(1)
    }

    private setFov(zoom: number) {
        const {camera} = this
        // 縦長の画面では、左右が狭くなりすぎないように広げる。
        const base = camera.aspect < 1 ? 82 : 68
        camera.fov = fovFor(base, zoom)
        camera.updateProjectionMatrix()
    }

    private moveCamera(world: World, dt: number) {
        const {camera} = this
        const {player} = world
        if (camera.view?.enabled) {
            camera.clearViewOffset()
        }
        this.shake *= 1 - follow(6, dt)
        const jolt = STILL.matches ? 0 : this.shake
        const yaw = player.yaw + player.kickYaw
        const pitch = player.pitch + player.kickPitch
        camera.rotation.order = "YXZ"

        if (player.mode === "dead") {
            // 倒れた場所から少し浮き上がり、倒した相手のほうを見る。
            const t = clamp(player.fallen / 1.6, 0, 1)
            const killer = player.killer
            const look = killer?.alive ? killer.chest : player.pos
            const back = aimOf(Math.atan2(player.pos.x - look.x, player.pos.z - look.z), 0)
            const goal = new Vector3(player.pos.x, player.pos.y, player.pos.z)
            const offset = killer?.alive ? new Vector3(-back.x * 2.6, 1.9, -back.z * 2.6) : new Vector3(0.1, 4.5, 2.4)
            const ceiling = this.map.space.ceilingAt(goal.x, goal.z, goal.y + 0.5) - goal.y - 0.3
            offset.y = Math.min(offset.y, Math.max(0.6, ceiling))
            camera.position.copy(goal.clone().setY(goal.y + 1.3)).lerp(goal.add(offset), t)
            const wanted = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(camera.position, new Vector3(look.x, look.y, look.z), camera.up))
            this.deathLook.slerp(wanted, follow(3, dt))
            camera.quaternion.copy(this.deathLook)
            this.zoom = mix(this.zoom, 1, follow(4, dt))
            this.setFov(this.zoom)
            return
        }
        if (player.mode !== "ground") {
            const back = aimOf(player.yaw, player.pitch * 0.8)
            const far = player.mode === "plane" ? 42 : player.mode === "fall" ? 4.6 : 8.5
            const up = player.mode === "plane" ? 4 : player.mode === "fall" ? 1.3 : 2.6
            const goal = new Vector3(player.pos.x - back.x * far, player.pos.y + up - back.y * far, player.pos.z - back.z * far)
            goal.y = Math.max(goal.y, Math.max(0, this.map.terrain.heightAt(goal.x, goal.z)) + 1)
            camera.position.copy(goal)
            camera.rotation.set(player.pitch * 0.8 - 0.06, player.yaw, 0)
            this.eyeY = player.eye.y
            this.deathLook.copy(camera.quaternion)
            this.setFov(1)
            return
        }
        const eye = player.eye
        // 階段や段差では、目の高さをなめらかに動かす。
        this.eyeY = Math.abs(eye.y - this.eyeY) > 1.2 || !player.grounded ? eye.y : mix(this.eyeY, eye.y, follow(18, dt))
        const steady = 1 - player.aiming * 0.85
        this.bob = STILL.matches ? 0 : clamp(player.speed / 6, 0, 1) * (player.grounded ? 1 : 0) * steady
        const phase = player.stride * 2.9
        camera.position.set(eye.x, Math.max(SWIM_LINE, this.eyeY - Math.abs(Math.cos(phase)) * 0.045 * this.bob), eye.z)
        camera.rotation.set(
            pitch + (Math.random() - 0.5) * jolt * 0.05,
            yaw + (Math.random() - 0.5) * jolt * 0.05,
            Math.sin(phase) * 0.004 * this.bob + (Math.random() - 0.5) * jolt * 0.03,
        )
        this.deathLook.copy(camera.quaternion)
        const spec = player.gun && GUNS[player.gun.id]
        const full = spec ? player.gun?.sight ? 2 : spec.zoom : 1
        this.zoom = mix(1, full, player.aiming ** 2)
        this.setFov(this.zoom * (player.sprinting ? 0.965 : 1))
    }

    // ---- 世界のようす ----

    private syncWorld(world: World, dt: number) {
        const {plane} = world
        this.plane.visible = !plane.gone
        this.plane.position.set(plane.x, PLANE_HEIGHT, plane.z)
        this.plane.rotation.y = Math.atan2(-plane.dx, -plane.dz)

        const {now} = world.zone
        this.wall.mesh.position.set(now.x, -4, now.z)
        this.wall.mesh.scale.set(Math.max(0.01, now.r), 125, Math.max(0.01, now.r))
        this.wall.mesh.visible = now.r < 540
        this.wall.uniforms.radius.value = now.r
        this.wall.uniforms.time.value = this.time

        this.tracers.update(world.bullets, (b: Bullet) => b.by === world.player ?
            this.hands.muzzle(b.by).multiplyScalar(0.9).add(this.camera.position) : this.people.muzzle(b.by))

        world.grenades.forEach((g, i) => {
            if (!this.grenades[i]) {
                this.grenades[i] = new Mesh(grenadeModel(), this.material)
                this.grenades[i].castShadow = true
                this.scene.add(this.grenades[i])
            }
            const mesh = this.grenades[i]
            mesh.visible = true
            mesh.position.set(g.pos.x, g.pos.y + 0.05, g.pos.z)
            mesh.rotation.set(g.left * 9, g.left * 5, 0)
        })
        for (let i = world.grenades.length; i < this.grenades.length; i++) {
            this.grenades[i].visible = false
        }

        this.smokeWait -= dt
        world.crates.forEach((c, i) => {
            if (!this.crates[i]) {
                const group = new Group()
                const box = new Mesh(crateModel(), this.material)
                box.castShadow = true
                const chute = new Mesh(chuteModel(), this.material)
                chute.position.y = 1.2
                group.add(box, chute)
                this.crates[i] = group
                this.scene.add(group)
            }
            const group = this.crates[i]
            group.position.set(c.x, c.y, c.z)
            group.children[1].visible = !c.landed
            if (this.smokeWait <= 0 && c.age < 75) {
                // 遠くからでも見つけられる、赤い煙。
                this.particles.smoke({x: c.x, y: c.y + 1.5, z: c.z}, 1.6, 0xd8453a, 5, 0.6, 3.4)
            }
        })
        if (this.smokeWait <= 0) {
            this.smokeWait = 0.13
        }

        this.litWait -= dt
        if (this.litWait <= 0) {
            this.litWait = 0.15
            const {x, y, z} = this.camera.position
            const {sun} = this.palette
            this.lit = !this.map.space.cast({x, y, z}, {x: x + sun.x * 45, y: y + sun.y * 45, z: z + sun.z * 45})
        }
        this.itemsWait -= dt
        if (this.itemsWait <= 0 && (world.itemsVersion !== this.itemsVersion || this.itemsWait < -0.5)) {
            this.itemsWait = 0.12
            this.itemsVersion = world.itemsVersion
            this.syncItems(world.items)
        }
    }

    // 近くに落ちている品物を並べ直す。
    private syncItems(items: Item[]) {
        const counts = new Map<string, number>()
        const m = new Matrix4()
        const turn = new Quaternion()
        const up = new Vector3(0, 1, 0)
        const one = new Vector3(1, 1, 1)
        const p = new Vector3()
        const color = new Color()
        let rings = 0
        for (const {pos, goods, turn: angle} of items) {
            if (!this.near(pos, ITEM_RANGE)) {
                continue
            }
            const key = goodsKey(goods)
            const n = counts.get(key) ?? 0
            const mesh = this.goodsMesh(key, goods)
            if (n < mesh.instanceMatrix.count) {
                mesh.setMatrixAt(n, m.compose(p.set(pos.x, pos.y + 0.01, pos.z), turn.setFromAxisAngle(up, angle), one))
                counts.set(key, n + 1)
            }
            if (rings < 400) {
                this.rings.setMatrixAt(rings, m.makeTranslation(pos.x, pos.y + 0.03, pos.z))
                this.rings.setColorAt(rings++, color.set(goodsColor(goods)))
            }
        }
        for (const [key, mesh] of this.goods) {
            mesh.count = counts.get(key) ?? 0
            mesh.instanceMatrix.needsUpdate = true
        }
        this.rings.count = rings
        this.rings.instanceMatrix.needsUpdate = true
        if (this.rings.instanceColor) {
            this.rings.instanceColor.needsUpdate = true
        }
    }

    private goodsMesh(key: string, goods: Goods) {
        let mesh = this.goods.get(key)
        if (!mesh) {
            mesh = new InstancedMesh(goodsModel(goods), this.material, 90)
            mesh.instanceMatrix.setUsage(DynamicDrawUsage)
            mesh.frustumCulled = false
            mesh.receiveShadow = true
            mesh.castShadow = !this.touch
            this.goods.set(key, mesh)
            this.scene.add(mesh)
        }
        return mesh
    }

    private syncScenery(dt: number) {
        const {position} = this.camera
        this.sky.position.copy(position)
        this.clouds.position.set(position.x, 0, position.z)
        if (this.sea) {
            this.sea.mesh.position.set(position.x, 0, position.z)
            this.sea.uniforms.time.value = this.time
        }
        this.grass.uniforms.eye.value.copy(position)
        this.grass.uniforms.time.value += STILL.matches ? 0 : dt
        this.grass.mesh.visible = position.y - Math.max(0, this.map.terrain.heightAt(position.x, position.z)) < 45
    }

    // 影は、視点の周りの範囲だけに付ける。
    private syncLight() {
        const {position} = this.camera
        const {sun, palette} = this
        const ground = Math.max(0, this.map.terrain.heightAt(position.x, position.z))
        const high = Math.max(0, position.y - ground - 4)
        const half = clamp((this.touch ? 42 : 62) + high * 2, 0, 420)
        const ahead = aimOf(this.camera.rotation.y, 0)
        const reach = high > 30 ? 0 : half * 0.55
        const center = new Vector3(position.x + ahead.x * reach, ground, position.z + ahead.z * reach)
        if (!this.world) {
            center.set(0, 0, 0)
        }
        // 影の縁がちらつかないよう、影の画素の大きさに合わせて動かす。
        const texel = half * 2 / sun.shadow.mapSize.x
        const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(palette.sun, new Vector3(), new Vector3(0, 1, 0)))
        center.applyQuaternion(rotation.clone().invert())
        center.set(Math.round(center.x / texel) * texel, Math.round(center.y / texel) * texel, center.z).applyQuaternion(rotation)
        sun.target.position.copy(center)
        sun.position.copy(center).addScaledVector(palette.sun, 420)
        const camera = sun.shadow.camera
        if (Math.abs(camera.right - half) > 0.5) {
            camera.left = camera.bottom = -half
            camera.right = camera.top = half
            camera.updateProjectionMatrix()
        }
        // スマートフォンでは、影の描き直しを1コマおきにする。
        this.shadowTurn++
        this.renderer.shadowMap.needsUpdate = !this.touch || this.shadowTurn % 2 === 0
    }

    // 画面のどこに映るか。見えない向きならnull。
    project(p: { x: number, y: number, z: number }) {
        const v = new Vector3(p.x, p.y, p.z).project(this.camera)
        return v.z < 1 ? {x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight} : null
    }

    get pitchPerPixel() {
        return this.camera.fov * DEG / window.innerHeight
    }
}
