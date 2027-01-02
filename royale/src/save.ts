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

import type {Difficulty} from "./sim/world.ts"

export type Settings = {
    difficulty: Difficulty,
    // 視点の動く速さ(1〜10)
    sensitivity: number,
    // 照準が敵に重なったら自動で撃つ(タッチ操作のみ)。
    autoFire: boolean,
    sound: boolean,
    music: boolean,
}

export type Record37 = { games: number, wins: number, rank: number, kills: number }

const KEY = "royale.v1"

type Stored = { settings: Settings, record: Record37 }

const initial: Stored = {
    settings: {difficulty: "easy", sensitivity: 5, autoFire: true, sound: true, music: true},
    record: {games: 0, wins: 0, rank: 37, kills: 0},
}

const load = (): Stored => {
    try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Stored>
        return {settings: {...initial.settings, ...stored.settings}, record: {...initial.record, ...stored.record}}
    } catch {
        // 保存領域が使えない環境では、毎回初期値から始める。
        return structuredClone(initial)
    }
}

const stored = load()

export const {settings, record} = stored

export const save = () => {
    try {
        localStorage.setItem(KEY, JSON.stringify(stored))
    } catch {
        // 保存できなくても遊べるので、何もしない。
    }
}
