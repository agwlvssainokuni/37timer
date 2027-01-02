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

export type Vec = { x: number, y: number, z: number }
export type Point = { x: number, z: number }

export const DEG = Math.PI / 180
export const GRAVITY = 14

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const random = (min: number, max: number) => min + Math.random() * (max - min)
export const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
// フレームレートに左右されない、目標値への追従の割合。
export const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

export const smoothstep = (from: number, to: number, v: number) => {
    const t = clamp((v - from) / (to - from), 0, 1)
    return t * t * (3 - 2 * t)
}

// 角度を -π〜π に収める。
export const wrap = (a: number) => {
    const t = (a + Math.PI) % (Math.PI * 2)
    return (t < 0 ? t + Math.PI * 2 : t) - Math.PI
}

// 北(-Z)を向くとyaw=0。左へ回すと増える。
export const yawTo = (from: Point, to: Point) => Math.atan2(from.x - to.x, from.z - to.z)
export const aimOf = (yaw: number, pitch: number): Vec => ({
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
})

// 毎回同じ島になるよう、種から決まる乱数。
export const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
