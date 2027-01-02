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

import {pick, type Vec} from "./math.ts"

export type GunId = "pistol" | "smg" | "shotgun" | "rifle" | "sniper" | "special"
export type AmmoId = "9mm" | "12g" | "5.56" | "7.62" | ".300"

export type GunSpec = {
    name: string,
    ammo: AmmoId,
    mag: number,
    // 発射の間隔(秒)
    rate: number,
    auto: boolean,
    damage: number,
    pellets: number,
    speed: number,
    // 腰だめ撃ちと、狙い撃ちの散らばり(度)
    spread: number,
    aimed: number,
    // 1発ごとの跳ね上がり(度)
    recoil: number,
    reload: number,
    // 狙ったときの倍率。scopeなら照準器の中だけが見える。
    zoom: number,
    scope: boolean,
    // 敵が好んで撃ち合う距離(m)
    range: number,
    // 拾い替えるときの優先度
    rank: number,
}

export const GUNS: Record<GunId, GunSpec> = {
    pistol: {
        name: "P-37ピストル", ammo: "9mm", mag: 12, rate: 0.16, auto: false, damage: 27, pellets: 1, speed: 320,
        spread: 2.2, aimed: 0.45, recoil: 1, reload: 1.5, zoom: 1.25, scope: false, range: 18, rank: 1,
    },
    smg: {
        name: "ハチ短機関銃", ammo: "9mm", mag: 30, rate: 0.075, auto: true, damage: 22, pellets: 1, speed: 360,
        spread: 2, aimed: 0.6, recoil: 0.36, reload: 2, zoom: 1.3, scope: false, range: 20, rank: 2,
    },
    shotgun: {
        name: "ドカン散弾銃", ammo: "12g", mag: 5, rate: 0.75, auto: false, damage: 17, pellets: 9, speed: 300,
        spread: 3.2, aimed: 2.6, recoil: 3.4, reload: 2.8, zoom: 1.2, scope: false, range: 8, rank: 2,
    },
    rifle: {
        name: "AR-37自動小銃", ammo: "5.56", mag: 30, rate: 0.1, auto: true, damage: 37, pellets: 1, speed: 620,
        spread: 2.6, aimed: 0.22, recoil: 0.52, reload: 2.3, zoom: 1.5, scope: false, range: 55, rank: 4,
    },
    sniper: {
        name: "シズカ狙撃銃", ammo: "7.62", mag: 5, rate: 1.5, auto: false, damage: 82, pellets: 1, speed: 680,
        spread: 5, aimed: 0.03, recoil: 3, reload: 3.2, zoom: 5, scope: true, range: 130, rank: 3,
    },
    special: {
        name: "カミナリ37", ammo: ".300", mag: 5, rate: 1.3, auto: false, damage: 137, pellets: 1, speed: 800,
        spread: 5, aimed: 0.02, recoil: 3.4, reload: 3.4, zoom: 7, scope: true, range: 150, rank: 5,
    },
}

export const AMMO: Record<AmmoId, { name: string, box: number, max: number }> = {
    "9mm": {name: "9mm弾", box: 30, max: 180},
    "12g": {name: "散弾", box: 10, max: 40},
    "5.56": {name: "5.56mm弾", box: 30, max: 180},
    "7.62": {name: "7.62mm弾", box: 10, max: 40},
    ".300": {name: ".300弾", box: 10, max: 20},
}

// 被弾を減らす割合。Lv1〜3
export const GUARD = [0, 0.3, 0.4, 0.55]
export const DURABILITY = [0, 80, 150, 230]

export type HealId = "bandage" | "medkit" | "bento"
export const HEALS: Record<HealId, { name: string, time: number, max: number }> = {
    bandage: {name: "包帯", time: 2.6, max: 10},
    medkit: {name: "救急箱", time: 5, max: 3},
    bento: {name: "餃子弁当", time: 3, max: 3},
}
export const MAX_GRENADES = 4

export type Goods =
    { type: "gun", gun: GunId, rounds: number, sight: boolean } |
    { type: "ammo", ammo: AmmoId, count: number } |
    { type: "heal", heal: HealId, count: number } |
    { type: "helmet" | "vest", level: number, left: number } |
    { type: "sight" } |
    { type: "grenade", count: number }

export type Item = { id: number, pos: Vec, goods: Goods, turn: number }

export const nameOf = (g: Goods) => {
    switch (g.type) {
        case "gun":
            return GUNS[g.gun].name
        case "ammo":
            return AMMO[g.ammo].name
        case "heal":
            return HEALS[g.heal].name
        case "helmet":
            return `ヘルメット Lv${g.level}`
        case "vest":
            return `ベスト Lv${g.level}`
        case "sight":
            return "ドットサイト"
        case "grenade":
            return "手りゅう弾"
    }
}

const gun = (id: GunId): Goods => ({type: "gun", gun: id, rounds: GUNS[id].mag, sight: false})
export const ammoFor = (id: GunId, boxes = 1): Goods => ({type: "ammo", ammo: GUNS[id].ammo, count: AMMO[GUNS[id].ammo].box * boxes})
export const armor = (type: "helmet" | "vest", level: number): Goods => ({type, level, left: DURABILITY[level]})

const GUN_TABLE: GunId[] = ["pistol", "pistol", "pistol", "smg", "smg", "smg", "shotgun", "shotgun", "rifle", "rifle", "rifle", "sniper"]
const HEAL_TABLE: HealId[] = ["bandage", "bandage", "bandage", "medkit", "bento"]
const LEVELS = [1, 1, 1, 2, 2, 3]

// 1か所に落ちている品物
export const rollLoot = (): Goods[] => {
    const r = Math.random()
    if (r < 0.5) {
        const id = pick(GUN_TABLE)
        return [gun(id), ammoFor(id), ...(Math.random() < 0.5 ? [ammoFor(id)] : [])]
    }
    if (r < 0.72) {
        return [armor(Math.random() < 0.5 ? "helmet" : "vest", pick(LEVELS)), ...(Math.random() < 0.4 ? [ammoFor("rifle")] : [])]
    }
    if (r < 0.9) {
        const heal = pick(HEAL_TABLE)
        return [{type: "heal", heal, count: heal === "bandage" ? 3 : 1}]
    }
    return [Math.random() < 0.5 ? {type: "sight"} : {type: "grenade", count: 2}]
}

export const dropLoot = (): Goods[] => [
    gun("special"), ammoFor("special", 1), armor("helmet", 3), armor("vest", 3),
    {type: "heal", heal: "medkit", count: 1}, {type: "heal", heal: "bento", count: 2},
]
