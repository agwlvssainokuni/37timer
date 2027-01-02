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

import type {Rank} from "./sim/missions.ts"

export type Settings = {
    // かんたん操作か、本格操作か。
    easy: boolean,
    // 操縦桿と同じく、下に引くと上昇するか。
    pullUp: boolean,
    sound: boolean,
    music: boolean,
}

export type Best = { score: number, rank: Rank }

const KEY = "flight.v1"

type Stored = { settings: Settings, best: Record<string, Best> }

const initial: Stored = {
    settings: {easy: true, pullUp: true, sound: true, music: true},
    best: {},
}

const load = (): Stored => {
    try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Stored>
        return {settings: {...initial.settings, ...stored.settings}, best: {...stored.best}}
    } catch {
        // 保存領域が使えない環境では、毎回初期値から始める。
        return structuredClone(initial)
    }
}

const stored = load()

export const {settings, best} = stored

export const save = () => {
    try {
        localStorage.setItem(KEY, JSON.stringify(stored))
    } catch {
        // 保存できなくても遊べるので、何もしない。
    }
}
