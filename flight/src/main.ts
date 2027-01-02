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
import {Hud} from "./hud.ts"
import {Input} from "./input.ts"
import {Menu, Radio} from "./menu.ts"
import {View} from "./render/view.ts"
import {save, settings} from "./save.ts"
import {DEMO, evaluate, MISSIONS} from "./sim/missions.ts"
import {NEUTRAL} from "./sim/player.ts"
import {type GameEvent, World} from "./sim/world.ts"
import {Sound, type Track} from "./sound.ts"

const $ = (id: string) => document.getElementById(id) as HTMLElement

// 一度に進める時間の上限。これより長い場合は分けて計算する。
const STEP = 1 / 60

const start = () => {
    const input = new Input()
    const view = new View($("gl") as HTMLCanvasElement, input.touch)
    const hud = new Hud($("hud") as HTMLCanvasElement)
    const sound = new Sound()
    const radio = new Radio()
    const menu = new Menu()

    let scene: "title" | "briefing" | "flying" | "paused" | "result" = "title"
    let index = 0
    let world = new World(DEMO, true)
    // 決着がついてから結果を出すまでの時間
    let ending = 0
    let failure = ""

    const showTitle = () => {
        scene = "title"
        world = new World(DEMO, true)
        view.load(world)
        view.mode = "title"
        view.focus = null
        hud.clear()
        radio.clear()
        input.show(false)
        $("pause").hidden = true
        sound.setRunning(true)
        sound.play("title")
        menu.show("title")
    }

    const showBriefing = (i: number) => {
        index = i
        scene = "briefing"
        menu.brief(MISSIONS[i], i, input.touch)
    }

    const sortie = () => {
        scene = "flying"
        ending = 0
        failure = ""
        world = new World(MISSIONS[index], settings.easy)
        view.load(world)
        view.mode = "chase"
        view.focus = null
        hud.clear()
        radio.clear()
        menu.show(null)
        input.ready()
        input.show(true)
        $("pause").hidden = false
        sound.setRunning(true)
        sound.play(MISSIONS[index].id as Track)
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur()
        }
    }

    const pause = () => {
        if (scene !== "flying") {
            return
        }
        scene = "paused"
        input.show(false)
        $("pause").hidden = true
        sound.setRunning(false)
        menu.show("paused")
    }

    const resume = () => {
        scene = "flying"
        menu.show(null)
        input.show(true)
        $("pause").hidden = false
        sound.setRunning(true)
    }

    const finish = () => {
        scene = "result"
        input.show(false)
        $("pause").hidden = true
        hud.clear()
        radio.clear()
        sound.play("title")
        const mission = MISSIONS[index]
        const won = world.state === "clear"
        const {bonus, score, rank} = evaluate(world)
        const last = index === MISSIONS.length - 1
        const text = !won ? `${failure}。` :
            last ? "円盤は海に沈み、諸島に朝が来た。3つの作戦で撃破した敵は、合わせて37。" : ""
        if (menu.result(mission, index, {
            rank: won ? rank : null,
            text,
            kills: world.kills,
            bonus,
            score: won ? score : world.score,
            next: !won ? "再出撃" : last ? "タイトルへ" : "次の作戦へ",
        })) {
            save()
        }
    }

    const handle = (event: GameEvent) => {
        view.handle(event)
        hud.handle(event)
        switch (event.type) {
            case "gun":
                sound.gun()
                break
            case "launch":
                sound.launch()
                break
            case "explosion":
                sound.explosion(event.size, event.pos.distanceTo(world.player.pos))
                break
            case "damage":
                sound.hurt()
                break
            case "destroyed":
                sound.destroyed()
                break
            case "radio":
                radio.add(event.who, event.text)
                break
            case "failed":
                failure = event.reason
                sound.fanfare(false)
                break
            case "clear":
                radio.hurry()
                sound.fanfare(true)
                break
        }
    }

    const fly = (dt: number) => {
        const controls = input.read(dt)
        const n = Math.max(1, Math.ceil(dt / STEP - 0.01))
        for (let i = 0; i < n; i++) {
            world.step(dt / n, i === 0 ? controls : {...controls, missile: false, special: false, nextTarget: false})
        }
        world.drainEvents().forEach(handle)
        radio.update(dt)
        // 円盤が落ちるところは、最後まで見届ける。
        const falling = world.fortress && !world.fortress.alive
        view.focus = falling ? world.fortress?.pos ?? null : input.watching ? world.target?.pos ?? null : null
        if (world.state !== "flying") {
            ending += dt
            if (ending > (world.state === "failed" ? 3 : falling ? 10 : 5)) {
                finish()
            }
        }
    }

    let last = performance.now()
    const frame = (now: number) => {
        requestAnimationFrame(frame)
        const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000))
        last = now
        if (scene === "paused") {
            return
        }
        if (scene === "flying") {
            fly(dt)
        } else if (world.mission === DEMO) {
            world.step(Math.min(dt, STEP * 2), {...NEUTRAL, roll: 0.12})
            world.drainEvents()
        }
        view.render(scene === "result" ? dt * 0.2 : dt)
        if (scene === "flying") {
            hud.draw(world, view.camera, view.mode, input.touch, dt)
        }
        const {player} = world
        sound.update(scene === "flying" && player.alive ? {
            throttle: player.throttle,
            speed: player.speed,
            lock: world.target && world.state === "flying" ? world.lock : 0,
            alert: world.missiles.some((m) => m.hostile && m.target),
        } : null)
    }

    input.onPause = () => {
        if (scene === "flying") {
            pause()
        } else if (scene === "paused") {
            resume()
        }
    }
    input.onView = () => {
        view.mode = view.mode === "chase" ? "cockpit" : "chase"
    }
    radio.onSpeak = () => sound.radio()
    menu.onSelect = showBriefing
    menu.onSetting = () => {
        save()
        sound.apply()
        world.easy = settings.easy
    }
    $("sortie").addEventListener("click", sortie)
    $("resume").addEventListener("click", resume)
    $("pause").addEventListener("click", pause)
    $("next").addEventListener("click", () => {
        if (world.state !== "clear") {
            sortie()
        } else if (index < MISSIONS.length - 1) {
            showBriefing(index + 1)
        } else {
            showTitle()
        }
    })
    for (const button of document.querySelectorAll<HTMLElement>("[data-go]")) {
        button.addEventListener("click", button.dataset.go === "title" ? showTitle : sortie)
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
    })

    showTitle()
    requestAnimationFrame(frame)

    if (import.meta.env.DEV) {
        // 動作確認用
        Object.assign(window, {game: {get world() { return world }, view, input}})
    }
}

if (document.createElement("canvas").getContext("webgl2")) {
    start()
} else {
    new Menu().show("unsupported")
}
