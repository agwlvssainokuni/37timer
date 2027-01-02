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

import type {Actor} from "./sim/actor.ts"
import {PAN} from "./sim/actor.ts"
import {GUNS, HEALS, type HealId, nameOf} from "./sim/items.ts"
import {CHUTE_LIMIT, type GameEvent, type World} from "./sim/world.ts"

// 画面の部品(HTML)で見せる情報: 体力、武器、撃破の記録、お知らせ

const $ = (id: string) => document.getElementById(id) as HTMLElement
const FEED = 5

export class Status {
    private readonly texts = new Map<Element, string>()
    private readonly slots = [...document.querySelectorAll<HTMLElement>("#slots button")]
    private noticeLeft = 0

    clear() {
        $("feed").replaceChildren()
        $("notice").hidden = true
        this.noticeLeft = 0
    }

    // 変わったときだけ書き換える。
    private write(element: Element, text: string) {
        if (this.texts.get(element) !== text) {
            this.texts.set(element, text)
            element.textContent = text
        }
    }

    notice(text: string, seconds = 3, warn = false) {
        const notice = $("notice")
        this.write(notice, text)
        notice.classList.toggle("warn", warn)
        notice.hidden = false
        this.noticeLeft = seconds
    }

    handle(event: GameEvent, world: World, touch: boolean) {
        const {player} = world
        switch (event.type) {
            case "kill":
                this.addFeed(event.target, event.by, event.how, player)
                if (event.by === player) {
                    const d = Math.round(Math.hypot(event.target.pos.x - player.pos.x, event.target.pos.z - player.pos.z))
                    this.notice(`${event.target.name} を倒した${event.head ? "（ヘッドショット）" : ""} ${d}m`, 2.6)
                }
                break
            case "land":
                if (event.by === player && !player.armed && world.time < 90) {
                    this.notice("建物に入って武器を集めよう", 4)
                }
                break
            case "empty":
                if (event.by === player) {
                    this.notice("弾がない", 1.4)
                }
                break
            case "zone":
                this.notice(event.kind === "shrink" ? "青い壁が縮み始めた" : "次の安全地帯が決まった", 3.5, event.kind === "shrink")
                break
            case "drop":
                this.notice("補給物資が投下された。赤い煙が目印", 4.5)
                break
            case "end":
                this.notice(event.won ? "勝った！勝った！今夜は円盤餃子だ！！" : `#${player.rank} で脱落`, 9)
                break
        }
        if (event.type === "land" && event.by === player && touch && !player.armed) {
            $("stick-zone").classList.remove("used")
        }
    }

    private addFeed(target: Actor, by: Actor | null, how: string, player: Actor) {
        const li = document.createElement("li")
        li.textContent = by ? `${by.name} ［${how}］ ${target.name}` : `${target.name} ［${how}］`
        li.classList.toggle("mine", by === player || target === player)
        const feed = $("feed")
        feed.append(li)
        while (feed.children.length > FEED) {
            feed.firstElementChild?.remove()
        }
        window.setTimeout(() => li.remove(), 7000)
    }

    update(world: World, touch: boolean, dt: number) {
        const {player} = world
        this.noticeLeft -= dt
        const notice = $("notice")
        if (this.noticeLeft <= 0 && !notice.hidden) {
            notice.hidden = true
        }
        if (notice.hidden && player.mode === "ground" && world.state === "playing" && world.zone.outside(player.pos)) {
            this.notice("安全地帯の外にいる。地図の白い円へ急げ", 1.5, true)
        }
        const play = $("play")
        play.classList.toggle("sky", player.mode !== "ground")
        play.classList.toggle("over", world.state !== "playing")
        this.updateUse(world, touch)
        if (player.mode !== "ground") {
            return
        }
        $("hp").style.transform = `scaleX(${player.hp / 100})`
        $("hp").classList.toggle("low", player.hp < 30)
        $("energy").style.transform = `scaleX(${player.energy / 40})`

        this.slots.forEach((button, i) => {
            const gun = i === PAN ? null : player.guns[i]
            button.classList.toggle("on", player.slot === i)
            button.classList.toggle("none", i !== PAN && !gun)
            if (i !== PAN) {
                this.write(button.children[0], gun ? GUNS[gun.id].name : "なし")
                this.write(button.children[1], gun ? `${gun.rounds} / ${player.ammo[GUNS[gun.id].ammo]}` : "")
            }
        })
        const heals = (Object.keys(HEALS) as HealId[]).filter((id) => player.heals[id] > 0).map((id) => `${HEALS[id].name} ${player.heals[id]}`)
        const gear = [
            player.helmet.level ? `頭 Lv${player.helmet.level}` : "",
            player.vest.level ? `胴 Lv${player.vest.level}` : "",
            player.grenades ? `手りゅう弾 ${player.grenades}` : "",
        ]
        this.write($("goods"), [...gear, ...heals].filter(Boolean).join("　"))
        if (touch) {
            const count = player.heals.bandage + player.heals.medkit + player.heals.bento
            this.write($("t-heal-count"), String(count))
            this.write($("t-grenade-count"), String(player.grenades))
            $("t-heal").style.opacity = count ? "" : "0.45"
            $("t-grenade").style.opacity = player.grenades ? "" : "0.45"
        }
    }

    private updateUse(world: World, touch: boolean) {
        const {player, offer, map} = world
        const key = (name: string) => touch ? "" : `［${name}］ `
        let text = ""
        if (player.mode === "plane") {
            text = world.time > 1.5 ? `${key("Space")}飛び降りる` : ""
        } else if (player.mode === "fall") {
            const height = player.pos.y - Math.max(0, map.terrain.heightAt(player.pos.x, player.pos.z))
            text = height < CHUTE_LIMIT - 5 ? `${key("Space")}パラシュートを開く` : ""
        } else if (player.mode === "ground" && offer) {
            text = `${key("F")}${nameOf(offer.goods)} に替える`
        }
        $("use").hidden = text === ""
        this.write($("use"), text)
    }
}
