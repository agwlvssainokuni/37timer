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

import {GYOZA_COUNT} from "./fortress.ts"
import type {TerrainDef} from "./terrain.ts"
import type {World} from "./world.ts"

export type SkyName = "day" | "sunset" | "dawn"

export type Mission = {
    id: string,
    title: string,
    code: string,
    briefing: string,
    sky: SkyName,
    timeLimit: number,
    // 撃破するとクリアになる敵の数。全ミッションの合計が37になる。
    total: number,
    terrain: TerrainDef,
    start: { x: number, y: number, z: number, heading: number },
    script: (w: World) => void,
}

const EYE = "管制機 クローバーアイ"
const WING = "クローバー2"
const ENEMY = "敵パイロット"

const defense: Mission = {
    id: "m1",
    title: "青空の防衛線",
    code: "CLEAR SKY",
    briefing: "所属不明の航空部隊「円盤」が、三七諸島の空に侵入した。戦闘機と爆撃機、合わせて12機。すべて撃墜し、諸島の制空権を守れ。",
    sky: "day",
    timeLimit: 420,
    total: 12,
    terrain: {
        seed: 37,
        islands: [
            {x: -3600, z: -2400, r: 4300, h: 1150},
            {x: 4300, z: -5200, r: 3600, h: 850},
            {x: 3000, z: 3200, r: 2500, h: 420},
            {x: -6400, z: 5200, r: 3000, h: 640},
            {x: 400, z: -8600, r: 1900, h: 300},
        ],
        flats: [],
    },
    start: {x: 0, y: 1500, z: 7500, heading: 0},
    script: (w) => {
        if (w.once("start")) {
            w.spawnFighter(-900, 1700, 600, 0)
            w.spawnFighter(-300, 1900, 300, 0)
            w.spawnFighter(500, 1800, 400, 0)
            w.spawnFighter(1100, 1600, 700, 0)
            w.radio(EYE, "クローバー1、正面に敵戦闘機4機。交戦を許可する。")
            w.radio(WING, "了解。37飛行隊、四つ葉の幸運を。")
        }
        if (w.once("first", w.kills >= 1)) {
            w.radio(WING, "一機撃墜！ いい腕だ、クローバー1。")
        }
        if (w.once("bombers", w.kills >= 3)) {
            for (const x of [-700, 0, 700]) {
                w.spawn("bomber", x + 2500, 2300 + Math.abs(x) / 4, -6500).course(Math.PI * 1.08, 140)
            }
            w.spawnFighter(1800, 2600, -6000, 0.5)
            w.spawnFighter(3200, 2600, -6000, 0.5)
            w.radio(EYE, "北から新手だ。爆撃機3、護衛2。島に近づけるな。")
        }
        if (w.once("last", w.kills >= 8)) {
            w.spawnFighter(-5200, 2400, -1500, 1)
            w.spawnFighter(-5600, 2700, -900, 1)
            w.spawnFighter(-5600, 2500, -2100, 1)
            w.radio(EYE, "西に敵の増援、3機。これまでの相手とは動きが違うぞ。")
            w.radio(ENEMY, "あの四つ葉の機体……37歳とは思えん動きだ。")
        }
        if (w.once("one", w.kills === 11)) {
            w.radio(EYE, "残り1機だ。逃がすな。")
        }
    },
}

const landing: Mission = {
    id: "m2",
    title: "夕凪の補給基地",
    code: "EVENING CALM",
    briefing: "敵の補給基地を発見した。沖の巡洋艦、対空ミサイル、燃料タンク、レーダーをすべて破壊せよ。低く飛べば狙われにくいが、山と海面に注意。",
    sky: "sunset",
    timeLimit: 480,
    total: 16,
    terrain: {
        seed: 7,
        islands: [
            {x: -1400, z: -4200, r: 4600, h: 1000},
            {x: 4600, z: -1800, r: 2600, h: 620},
            {x: -7000, z: 1800, r: 2800, h: 700},
            {x: 6200, z: 6000, r: 2400, h: 480},
        ],
        flats: [
            {x: -1400, z: -2700, r: 900, h: 22},
            {x: 3900, z: -1500, r: 260, h: 190},
        ],
    },
    start: {x: 0, y: 900, z: 8800, heading: -4},
    script: (w) => {
        if (w.once("start")) {
            w.spawn("ship", 900, 0, 2600).course(1.2, 9).interval = 12
            w.spawn("ship", -1900, 0, 2100).course(1.7, 9).interval = 14
            w.spawn("ship", 2900, 0, 3900).course(1, 9).interval = 14
            w.spawn("radar", -1400, 0, -3250)
            w.spawn("sam", -2050, 0, -2350).interval = 11
            w.spawn("sam", -750, 0, -2350).interval = 13
            w.spawn("sam", 3900, 0, -1500).interval = 15
            w.spawn("aagun", -1750, 0, -2850)
            w.spawn("aagun", -1050, 0, -2850)
            for (const x of [-1560, -1400, -1240]) {
                w.spawn("tank", x, 0, -2500)
            }
            w.radio(EYE, "目標は敵の補給基地。まず沖の巡洋艦3隻、その奥に基地がある。")
            w.radio(WING, "夕日がきれいだ。……こんな日に餃子の匂いがするのは、なぜだ？")
        }
        if (w.once("scramble", w.kills >= 5)) {
            w.spawnFighter(-5200, 1600, -5200, 0.6)
            w.spawnFighter(-4700, 1800, -5600, 0.6)
            w.spawnFighter(2600, 1700, -6400, 1)
            w.spawnFighter(3200, 1900, -6000, 1)
            w.radio(EYE, "敵機が上がってきた。戦闘機4機、北から接近。")
        }
        if (w.once("half", w.kills >= 9)) {
            w.radio(WING, "補給物資を確認した。小麦粉、豚ひき肉、ニラ、キャベツ……。一体なにを作っているんだ。")
        }
        if (w.once("one", w.kills === 15)) {
            w.radio(EYE, "残る目標はひとつ。仕上げだ。")
        }
    },
}

const fortress: Mission = {
    id: "m3",
    title: "円盤、浮上",
    code: "ROUND PLATE",
    briefing: "補給基地で作られていたのは、直径520mの空中要塞「円盤」だった。皿の裏からの攻撃は通らない。上に回り、7つの餃子型機関を壊してコアを撃て。",
    sky: "dawn",
    timeLimit: 540,
    total: GYOZA_COUNT + 2,
    terrain: {
        seed: 730,
        islands: [
            {x: -5200, z: -5200, r: 3600, h: 1300},
            {x: 5600, z: -3600, r: 3200, h: 1000},
            {x: 4400, z: 5600, r: 2600, h: 640},
            {x: -6200, z: 4200, r: 2600, h: 760},
        ],
        flats: [],
    },
    start: {x: 0, y: 2900, z: 8200, heading: 0},
    script: (w) => {
        if (w.once("start")) {
            w.spawnFortress(0, 2000, -1200, GYOZA_COUNT)
            w.radio(EYE, "レーダーに巨大な影……なんだ、あれは。")
            w.radio(WING, "円盤……いや、円盤餃子だ！ 焼きたてだぞ！")
            w.radio(EYE, "皿の裏は硬い。上から餃子を狙え、クローバー1。")
        }
        if (w.once("first", w.kills >= 1)) {
            w.radio(WING, "一皿目……いや、一個目を撃破！ 残り6つ！")
        }
        if (w.once("ace", w.kills >= 3)) {
            w.spawnFighter(-3800, 3200, -5200, 1.7, "ace")
            w.radio("敵エース タイショウ", "うちの店の味を、残すやつは許さん。")
            w.radio(EYE, "敵のエースだ。背後に気をつけろ。")
        }
        if (w.once("open", w.fortress?.open)) {
            w.radio(EYE, "中央のふたが開いた。コアが見える。撃て！")
            w.radio(WING, "ラー油タンクだ！ 派手に燃えるぞ！")
        }
        if (w.once("fall", w.fortress?.alive === false)) {
            w.radio(WING, "円盤が落ちる……！ ごちそうさまだ、クローバー1！")
        }
    },
}

export const MISSIONS = [defense, landing, fortress]

// タイトル画面の背景で飛ぶだけの空。
export const DEMO: Mission = {
    ...defense,
    id: "demo",
    timeLimit: Infinity,
    total: Infinity,
    start: {x: -7200, y: 620, z: 2400, heading: 62},
    script: () => {},
}

export type Rank = "S" | "A" | "B" | "C"

// 残り時間と機体の損傷で評価する。
export const evaluate = (w: World): { bonus: number, score: number, rank: Rank } => {
    const time = Math.ceil(w.timeLeft) * 10
    const body = Math.round(w.player.hp) * 20
    const points = w.timeLeft / w.mission.timeLimit * 60 + w.player.hp * 0.4
    return {
        bonus: time + body,
        score: w.score + time + body,
        rank: points >= 70 ? "S" : points >= 55 ? "A" : points >= 35 ? "B" : "C",
    }
}
