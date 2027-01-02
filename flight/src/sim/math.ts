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

import {Quaternion, Vector3} from "three"

export const DEG = Math.PI / 180
export const UP = new Vector3(0, 1, 0)

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const random = (min: number, max: number) => min + Math.random() * (max - min)
// フレームレートに左右されない、目標値への追従の割合。
export const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

// 機体は -Z を向き、+X が右翼、+Y が上。
export const forwardOf = (q: Quaternion) => new Vector3(0, 0, -1).applyQuaternion(q)
export const rightOf = (q: Quaternion) => new Vector3(1, 0, 0).applyQuaternion(q)
export const upOf = (q: Quaternion) => new Vector3(0, 1, 0).applyQuaternion(q)

// 方位(北=-Zが0、時計回りが正)から水平な向きを作る。
export const headingQuat = (heading: number) => new Quaternion().setFromAxisAngle(UP, -heading)

// 線分 a-b と点 p の最短距離。
export const segmentDistance = (a: Vector3, b: Vector3, p: Vector3) => {
    const ab = b.clone().sub(a)
    const t = clamp(p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1), 0, 1)
    return ab.multiplyScalar(t).add(a).distanceTo(p)
}

// dirをtargetへ最大angleだけ回す。
export const turnToward = (dir: Vector3, target: Vector3, angle: number) => {
    const diff = dir.angleTo(target)
    if (diff < 1e-5) {
        return
    }
    const axis = new Vector3().crossVectors(dir, target)
    if (axis.lengthSq() < 1e-10) {
        axis.set(-dir.z, 0.01, dir.x)
    }
    dir.applyAxisAngle(axis.normalize(), Math.min(diff, angle)).normalize()
}

// 機首をdirへ向けながら、旋回方向へ機体を傾ける。
export const steer = (quat: Quaternion, dir: Vector3, turn: number, dt: number) => {
    const before = forwardOf(quat)
    const after = before.clone()
    turnToward(after, dir, turn * dt)
    quat.premultiply(new Quaternion().setFromUnitVectors(before, after))

    const lateral = dir.clone().addScaledVector(after, -dir.dot(after))
    const bank = Math.min(1, before.angleTo(dir) * 2.5)
    const wanted = lateral.lengthSq() > 1e-8 ? lateral.normalize().multiplyScalar(bank) : lateral.set(0, 0, 0)
    wanted.y += 0.35
    wanted.addScaledVector(after, -wanted.dot(after))
    if (wanted.lengthSq() > 1e-6) {
        const up = upOf(quat)
        const roll = Math.atan2(new Vector3().crossVectors(up, wanted).dot(after), up.dot(wanted))
        quat.premultiply(new Quaternion().setFromAxisAngle(after, clamp(roll, -2.6 * dt, 2.6 * dt)))
    }
    quat.normalize()
}
