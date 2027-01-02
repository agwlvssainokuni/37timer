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

import type {Input} from "./input.ts"
import {settings} from "./save.ts"
import type {Actor} from "./sim/actor.ts"
import {GUNS} from "./sim/items.ts"
import {clamp, follow, wrap, yawTo} from "./sim/math.ts"
import {hitActor, type World} from "./sim/world.ts"

// タッチ操作のための、狙いの補助。照準の近くにいる、見えている敵だけを助ける。

const REACH = 220
// 補助が働く範囲(体の幅の何倍か)
const NEAR = 4.5

export class Assist {
    private target: Actor | null = null
    private wait = 0
    private pulse = false

    // 自動で撃つべきならtrueを返す。
    update(world: World, input: Input, dt: number): boolean {
        const {player} = world
        input.drag = 1
        if (!input.touch || player.mode !== "ground" || !player.gun) {
            this.target = null
            return false
        }
        this.wait -= dt
        if (this.wait <= 0) {
            this.wait = 0.08
            this.target = this.search(world)
        }
        const {target} = this
        if (!target?.alive) {
            return false
        }
        const eye = player.eye
        const d = Math.hypot(target.pos.x - eye.x, target.pos.z - eye.z) || 1
        const dyaw = wrap(yawTo(eye, target.pos) - player.yaw - player.kickYaw)
        const dpitch = Math.atan2(target.chest.y - eye.y, d) - player.pitch - player.kickPitch
        const width = Math.atan2(0.3, d)
        const off = Math.hypot(dyaw, dpitch * 0.6) / width
        if (off > NEAR * 1.4) {
            return false
        }
        // 敵に重なるほど、指の動きを細かくする。
        input.drag = clamp(0.45 + off / NEAR * 0.5, 0.45, 1)
        if (input.steering) {
            // 動かしている間だけ、少し引き寄せる。
            const pull = follow(player.aiming > 0.5 ? 3.4 : 2, dt) * clamp(1.2 - off / NEAR, 0, 1)
            input.yaw = wrap(input.yaw + dyaw * pull)
            input.pitch += dpitch * pull * 0.7
        }
        if (!settings.autoFire) {
            return false
        }
        const spec = GUNS[player.gun.id]
        // 腰だめでは遠くの敵に当たらないので、近いときだけ撃つ。
        const range = player.aiming > 0.9 ? REACH : spec.scope ? 6 : 30
        const aim = player.aim
        const end = {x: eye.x + aim.x * REACH, y: eye.y + aim.y * REACH, z: eye.z + aim.z * REACH}
        const on = d < range && hitActor(target, eye, end, 1, 1.25) !== null
        // 単発の銃は、引き金を引き直す。
        this.pulse = on && (spec.auto || !this.pulse)
        return this.pulse
    }

    private search(world: World) {
        const {player, map} = world
        const eye = player.eye
        let best: Actor | null = null
        let least = NEAR
        for (const a of world.actors) {
            if (a === player || !a.alive || (a.mode !== "ground" && a.mode !== "chute")) {
                continue
            }
            const d = Math.hypot(a.pos.x - eye.x, a.pos.z - eye.z)
            if (d > REACH) {
                continue
            }
            const dyaw = wrap(yawTo(eye, a.pos) - player.yaw)
            const dpitch = Math.atan2(a.chest.y - eye.y, d) - player.pitch
            const off = Math.hypot(dyaw, dpitch * 0.6) / Math.atan2(0.3, d)
            if (off < least && (map.space.visible(eye, a.chest) || map.space.visible(eye, a.eye))) {
                least = off
                best = a
            }
        }
        return best
    }
}
