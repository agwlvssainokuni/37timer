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

import "./style.css"
import {Assist} from "./assist.ts"
import {Hud} from "./hud.ts"
import {Input} from "./input.ts"
import {Menu} from "./menu.ts"
import type {Weather} from "./render/scenery.ts"
import {View} from "./render/view.ts"
import {save, settings} from "./save.ts"
import {IDLE} from "./sim/actor.ts"
import {GUNS} from "./sim/items.ts"
import {GameMap} from "./sim/map.ts"
import {clamp, pick} from "./sim/math.ts"
import {type GameEvent, PLANE_HEIGHT, RULES, World} from "./sim/world.ts"
import {Sound} from "./sound.ts"
import {Status} from "./status.ts"

const $ = (id: string) => document.getElementById(id) as HTMLElement

// 一度に進める時間の上限。これより長い場合は分けて計算する。
const STEP = 1 / 60
// 決着がついてから結果を出すまでの時間
const ENDING = {won: 6, lost: 4.2}

const start = (menu: Menu) => {
    const map = new GameMap()
    const input = new Input()
    const view = new View($("gl") as HTMLCanvasElement, map, input.touch)
    const hud = new Hud($("hud") as HTMLCanvasElement, map, view.land)
    const status = new Status()
    const sound = new Sound()
    const assist = new Assist()

    let scene: "title" | "playing" | "paused" | "result" = "title"
    let world: World | null = null
    let ending = 0
    // 倒されたときの説明
    let fate = ""
    let landed = false

    const openMap = (open: boolean) => {
        hud.mapping = open
        $("play").classList.toggle("mapping", open)
        $("map-close").hidden = !open
    }

    const showTitle = () => {
        scene = "title"
        world = null
        view.setWeather("day")
        view.load(null)
        hud.clear()
        status.clear()
        input.show(false)
        sound.setRunning(true)
        sound.play("title")
        menu.show("title", input.touch)
    }

    const play = () => {
        scene = "playing"
        ending = 0
        fate = ""
        landed = false
        world = new World(map, settings.difficulty)
        view.setWeather(pick<Weather>(["day", "day", "sunset", "mist"]))
        view.load(world)
        hud.clear()
        openMap(false)
        status.clear()
        menu.show(null)
        input.ready(Math.atan2(-world.plane.dx, -world.plane.dz), -0.5)
        input.show(true)
        sound.setRunning(true)
        sound.play(null)
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur()
        }
    }

    const pause = () => {
        if (scene === "playing") {
            scene = "paused"
            input.show(false)
            sound.setRunning(false)
            menu.show("paused", input.touch)
        }
    }

    const resume = () => {
        scene = "playing"
        menu.show(null)
        input.show(true)
        sound.setRunning(true)
    }

    const finish = (world: World) => {
        scene = "result"
        input.show(false)
        hud.clear()
        status.clear()
        sound.play(world.state === "won" ? "win" : "title")
        menu.result(world, fate)
        save()
    }

    const handle = (event: GameEvent, world: World) => {
        const {player} = world
        view.handle(event)
        if (scene !== "playing") {
            return
        }
        hud.handle(event, world)
        status.handle(event, world, input.touch)
        // 自分が出した音は、位置を考えずに鳴らす。
        const from = "by" in event && event.by && event.by !== player ? event.by.pos : null
        const mine = "by" in event && event.by === player
        switch (event.type) {
            case "shot":
                sound.shot(event.gun, from)
                break
            case "swing":
                sound.swing(from)
                break
            case "impact":
                sound.impact(event.pos, event.surface)
                break
            case "hit":
                if (event.target === player) {
                    sound.hurt()
                } else if (mine) {
                    sound.mark(event.part === "head")
                }
                break
            case "clang":
                sound.clang(event.pos)
                break
            case "whiz":
                sound.whiz(event.pos)
                break
            case "kill":
                if (mine) {
                    sound.killed()
                }
                if (event.target === player) {
                    fate = event.by ? `${event.by.name} の${event.how}で倒された。` :
                        event.how === "安全地帯の外" ? "安全地帯の外で力尽きた。" : `${event.how}で倒れた。`
                }
                break
            case "boom":
                sound.boom(event.pos)
                break
            case "bounce":
                sound.bounce(event.pos)
                break
            case "action":
                sound.action(event.kind, from, event.by.gun ? GUNS[event.by.gun.id].reload : 2)
                break
            case "step":
                sound.footstep(from, event.surface)
                break
            case "land":
                if (mine) {
                    // 降りる場所を見下ろしていた視線を、前へ戻す。
                    if (!landed) {
                        landed = true
                        input.pitch = clamp(input.pitch, -0.08, 0.3)
                    }
                    sound.land(event.hard)
                }
                break
            case "chute":
                sound.chute(from)
                break
            case "pickup":
                if (mine) {
                    sound.pickup()
                }
                break
            case "empty":
                if (mine) {
                    sound.empty()
                }
                break
            case "zone":
                if (event.kind === "shrink") {
                    sound.alarm()
                } else {
                    sound.chime()
                }
                break
            case "drop":
                sound.chime()
                break
            case "end":
                sound.fanfare(event.won)
                break
        }
    }

    const advance = (world: World, dt: number) => {
        const {player} = world
        let controls = {...IDLE, yaw: player.yaw, pitch: player.pitch}
        if (scene === "playing") {
            input.zoom = view.zoom
            const auto = assist.update(world, input, dt)
            controls = input.read(dt, {slot: player.slot, filled: [player.guns[0] !== null, player.guns[1] !== null, true]})
            controls.fire ||= auto
        }
        const n = Math.max(1, Math.ceil(dt / STEP - 0.01))
        for (let i = 0; i < n; i++) {
            // 1回だけの操作は、分けた計算の最初だけに渡す。
            world.step(dt / n, i === 0 ? controls :
                {...controls, jump: false, reload: false, slot: null, use: false, heal: false, grenade: false})
        }
        for (const event of world.drain()) {
            handle(event, world)
        }
        if (scene === "playing" && world.state !== "playing") {
            openMap(false)
            ending += dt
            if (ending > ENDING[world.state]) {
                finish(world)
            }
        }
    }

    const listen = (world: World | null) => {
        const {position, rotation} = view.camera
        let wind = 0.05
        let engine = 0
        if (world) {
            const {mode, vel} = world.player
            const speed = Math.hypot(vel.x, vel.y, vel.z)
            wind = mode === "fall" ? 0.4 + speed / 90 : mode === "chute" ? 0.35 : mode === "plane" ? 0.25 : 0.05
            const {plane} = world
            engine = plane.gone ? 0 : clamp(1 - Math.hypot(plane.x - position.x, PLANE_HEIGHT - position.y, plane.z - position.z) / 420, 0, 1)
        }
        sound.update({pos: position, yaw: rotation.y}, scene === "playing" ? wind : 0, scene === "playing" ? engine : 0)
    }

    let last = performance.now()
    const frame = (now: number) => {
        requestAnimationFrame(frame)
        const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000))
        last = now
        if (scene === "paused") {
            return
        }
        if (world) {
            advance(world, dt)
        }
        view.render(dt)
        if (scene === "playing" && world) {
            hud.draw(world, view, input.touch, dt)
            status.update(world, input.touch, dt)
        }
        listen(world)
    }

    input.onPause = () => {
        if (scene === "playing") {
            pause()
        } else if (scene === "paused") {
            resume()
        }
    }
    input.onMap = () => openMap(!hud.mapping)
    menu.onSetting = () => {
        save()
        sound.apply()
        if (world) {
            world.rules = RULES[settings.difficulty]
        }
    }
    $("start").addEventListener("click", play)
    $("resume").addEventListener("click", resume)
    $("pause").addEventListener("click", pause)
    for (const button of document.querySelectorAll<HTMLElement>("[data-go]")) {
        button.addEventListener("click", button.dataset.go === "title" ? showTitle : play)
    }
    for (const button of document.querySelectorAll("#menu button")) {
        button.addEventListener("click", () => sound.click())
    }
    for (const type of ["pointerup", "keydown"]) {
        document.addEventListener(type, () => sound.unlock())
    }
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            pause()
            sound.setRunning(false)
        } else if (scene !== "paused") {
            sound.setRunning(true)
        }
    })
    window.addEventListener("resize", () => {
        view.resize()
        hud.resize()
        if (scene === "paused") {
            view.render(0)
        }
    })

    showTitle()
    requestAnimationFrame(frame)

    if (import.meta.env.DEV) {
        // 動作確認用
        Object.assign(window, {game: {get world() { return world }, get scene() { return scene }, view, input, hud}})
    }
}

const menu = new Menu()
if (document.createElement("canvas").getContext("webgl2")) {
    menu.show("loading")
    // 準備中の表示を先に出してから、島を作る。
    requestAnimationFrame(() => window.setTimeout(() => start(menu)))
} else {
    menu.show("unsupported")
}
