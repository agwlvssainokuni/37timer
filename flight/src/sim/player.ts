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

import {Euler, Quaternion, Vector3} from "three"
import {clamp, DEG, follow, forwardOf, rightOf, steer} from "./math.ts"

export type Controls = {
    // 正: 機首上げ / 右ロール / 右ヨー (-1〜1)
    pitch: number,
    roll: number,
    yaw: number,
    // 0: 減速 / 0.5: 巡航 / 1: 加速
    throttle: number,
    gun: boolean,
    // 押した瞬間だけtrue
    missile: boolean,
    special: boolean,
    nextTarget: boolean,
}

export const NEUTRAL: Controls = {
    pitch: 0, roll: 0, yaw: 0, throttle: 0.5, gun: false, missile: false, special: false, nextTarget: false,
}

export const MIN_SPEED = 115
export const CRUISE_SPEED = 230
export const MAX_SPEED = 460
const STALL_SPEED = 95
const MAX_ALTITUDE = 8000

export class Player {
    readonly pos = new Vector3()
    readonly quat = new Quaternion()
    readonly vel = new Vector3()
    readonly radius = 10
    speed = CRUISE_SPEED
    hp = 100
    alive = true
    throttle = 0.5
    stalling = false
    // 旋回の強さ(0〜1)。翼端の雲や画面の揺れに使う。
    load = 0
    private readonly rates = new Vector3()

    place(x: number, y: number, z: number, quat: Quaternion) {
        this.pos.set(x, y, z)
        this.quat.copy(quat)
        this.vel.copy(forwardOf(quat)).multiplyScalar(this.speed)
    }

    // 遅いほど小さく回れる。
    get agility() {
        return clamp(1.25 - (this.speed - 180) / 440, 0.6, 1.25)
    }

    update(dt: number, c: Controls, easy: boolean, groundAt: (x: number, z: number) => number) {
        this.throttle = c.throttle
        this.updateSpeed(dt, c.throttle, easy)
        if (easy) {
            this.flyEasy(dt, c, groundAt)
        } else {
            this.flyExpert(dt, c)
        }
        this.move(dt)
    }

    // 作戦空域の外では、自動で中心へ戻す。
    autopilot(dt: number, dir: Vector3) {
        this.throttle = 0.5
        this.rates.set(0, 0, 0)
        this.updateSpeed(dt, 0.5, true)
        steer(this.quat, dir, 50 * DEG, dt)
        this.move(dt)
    }

    private updateSpeed(dt: number, throttle: number, easy: boolean) {
        const target = throttle < 0.5 ?
            MIN_SPEED + (CRUISE_SPEED - MIN_SPEED) * throttle * 2 :
            CRUISE_SPEED + (MAX_SPEED - CRUISE_SPEED) * (throttle * 2 - 1)
        this.speed += clamp(target - this.speed, -95 * dt, 75 * dt)
        // 上昇で減速し、降下で加速する。
        this.speed -= forwardOf(this.quat).y * (easy ? 12 : 26) * dt
        this.speed = clamp(this.speed, easy ? MIN_SPEED : 60, MAX_SPEED * 1.15)
        this.stalling = !easy && this.speed < STALL_SPEED
    }

    // かんたん操作: 左右で旋回(機体は自動で傾く)、上下で機首の上げ下げ。
    private flyEasy(dt: number, c: Controls, groundAt: (x: number, z: number) => number) {
        const e = new Euler().setFromQuaternion(this.quat, "YXZ")
        let pitch = c.pitch
        // 地面が近いときは自動で機首を上げる。
        const level = Math.hypot(this.vel.x, this.vel.z)
        let climb = -Math.PI / 2
        for (const t of [0.4, 0.8, 1.4, 2.2, 3.2, 4.4]) {
            const ground = groundAt(this.pos.x + this.vel.x * t, this.pos.z + this.vel.z * t)
            climb = Math.max(climb, Math.atan2(ground + 75 - this.pos.y, level * t))
        }
        if (e.x < climb + 0.12) {
            pitch = Math.max(pitch, clamp((climb + 0.12 - e.x) * 7, 0, 1.6))
        } else if (this.pos.y > MAX_ALTITUDE) {
            pitch = Math.min(pitch, -0.4)
        }
        const k = follow(6, dt)
        this.rates.x += (pitch * 46 * DEG * this.agility - this.rates.x) * k
        this.rates.y += (clamp(c.roll + c.yaw * 0.3, -1, 1) * 46 * DEG * this.agility - this.rates.y) * k
        e.x = clamp(e.x + this.rates.x * dt, -78 * DEG, 78 * DEG)
        e.y -= this.rates.y * dt
        e.z += (-c.roll * 68 * DEG - e.z) * follow(4.5, dt)
        this.quat.setFromEuler(e)
        this.load = clamp(Math.hypot(this.rates.x, this.rates.y) / (50 * DEG), 0, 1)
    }

    // 本格操作: 機体の軸まわりに直接ロール・ピッチ・ヨーする。
    private flyExpert(dt: number, c: Controls) {
        const grip = this.stalling ? 0.35 : 1
        let pitch = c.pitch * (c.pitch < 0 ? 0.6 : 1)
        if (this.pos.y > MAX_ALTITUDE && forwardOf(this.quat).y > 0) {
            pitch = Math.min(pitch, 0) - 0.2
        }
        const k = follow(6, dt)
        this.rates.x += (pitch * 62 * DEG * this.agility * grip - this.rates.x) * k
        this.rates.y += (c.yaw * 16 * DEG * grip - this.rates.y) * k
        this.rates.z += (c.roll * 175 * DEG * grip - this.rates.z) * k
        this.quat.multiply(new Quaternion().setFromEuler(
            new Euler(this.rates.x * dt, -this.rates.y * dt, -this.rates.z * dt, "YXZ"),
        )).normalize()
        if (this.stalling) {
            const nose = forwardOf(this.quat)
            const axis = new Vector3().crossVectors(nose, new Vector3(0, -1, 0))
            if (axis.lengthSq() > 1e-4) {
                this.quat.premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), 32 * DEG * dt))
            }
        }
        this.load = clamp(Math.abs(this.rates.x) / (55 * DEG), 0, 1)
    }

    private move(dt: number) {
        // 進行方向は機首に少し遅れてついてくる。
        const dir = this.vel.clone().normalize().lerp(forwardOf(this.quat), follow(this.stalling ? 1.2 : 5, dt)).normalize()
        this.vel.copy(dir).multiplyScalar(this.speed)
        this.pos.addScaledVector(this.vel, dt)
    }

    wing(side: number) {
        return rightOf(this.quat).multiplyScalar(side).add(this.pos)
    }
}
