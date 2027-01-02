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

import {distance, mix, type Point, random} from "./math.ts"
import {inland} from "./terrain.ts"

// 安全地帯。白い円が次の安全地帯で、青い壁がそこへ向かって縮んでいく。

type Phase = { wait: number, shrink: number, r: number, damage: number }

const PHASES: Phase[] = [
    {wait: 100, shrink: 45, r: 235, damage: 0.7},
    {wait: 40, shrink: 38, r: 140, damage: 1.4},
    {wait: 32, shrink: 32, r: 78, damage: 2.6},
    {wait: 26, shrink: 28, r: 38, damage: 5},
    {wait: 20, shrink: 24, r: 15, damage: 8},
    {wait: 14, shrink: 26, r: 0, damage: 12},
]

export type Circle = Point & { r: number }

export class Zone {
    // いまの壁
    now: Circle = {x: 0, z: 0, r: 560}
    // 次の安全地帯
    next: Circle = {x: 0, z: 0, r: 560}
    phase = 0
    shrinking = false
    left = PHASES[0].wait
    private from: Circle = {...this.now}

    constructor() {
        this.choose()
    }

    get last() {
        return this.phase >= PHASES.length
    }

    get damage() {
        return PHASES[Math.min(this.phase, PHASES.length - 1)].damage
    }

    private choose() {
        const {r} = PHASES[this.phase]
        const room = Math.max(0, Math.min(this.now.r, 380) - r)
        for (let n = 0; n < 60; n++) {
            const a = random(0, Math.PI * 2)
            const d = room * Math.sqrt(Math.random())
            const c = {x: this.now.x + Math.cos(a) * d, z: this.now.z + Math.sin(a) * d, r}
            this.next = c
            // 海の真ん中では終わらせない。
            if (inland(c.x, c.z) > (r < 100 ? 16 : 0)) {
                return
            }
        }
    }

    // 段階が変わったら、その合図を返す。
    step(dt: number): "shrink" | "wait" | null {
        if (this.last) {
            return null
        }
        this.left -= dt
        const p = PHASES[this.phase]
        if (this.shrinking) {
            const t = Math.min(1, 1 - this.left / p.shrink)
            this.now = {
                x: mix(this.from.x, this.next.x, t), z: mix(this.from.z, this.next.z, t), r: mix(this.from.r, this.next.r, t),
            }
        }
        if (this.left > 0) {
            return null
        }
        if (!this.shrinking) {
            this.shrinking = true
            this.left = p.shrink
            this.from = {...this.now}
            return "shrink"
        }
        this.shrinking = false
        this.phase++
        if (this.last) {
            return null
        }
        this.left = PHASES[this.phase].wait
        this.choose()
        return "wait"
    }

    outside(p: Point) {
        return distance(p, this.now) > this.now.r
    }

    // 次の安全地帯の縁までの距離。中にいれば負。
    toNext(p: Point) {
        return distance(p, this.next) - this.next.r
    }
}
