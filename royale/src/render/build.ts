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

import {
    BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Matrix4, SphereGeometry, Vector3,
} from "three"

// 色つきの部品を、1つの形にまとめる。

export type Paint = number | ((p: Vector3) => number)

export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    new Matrix4().makeRotationY(ry)
        .multiply(new Matrix4().makeRotationX(rx))
        .multiply(new Matrix4().makeRotationZ(rz))
        .setPosition(x, y, z)

export class Builder {
    private readonly positions: number[] = []
    private readonly normals: number[] = []
    private readonly colors: number[] = []
    private readonly uvs: number[] = []

    get empty() {
        return this.positions.length === 0
    }

    // 四角い面。cornersは外から見て反時計回り。
    quad(corners: number[][], normal: [number, number, number], colors: Color[], uv: (p: number[]) => [number, number]) {
        for (const k of [0, 1, 2, 0, 2, 3]) {
            const p = corners[k]
            const c = colors[k]
            this.positions.push(p[0], p[1], p[2])
            this.normals.push(...normal)
            this.colors.push(c.r, c.g, c.b)
            this.uvs.push(...uv(p))
        }
    }

    add(source: BufferGeometry, paint: Paint, matrix?: Matrix4, smooth = true) {
        const g = source.index ? source.toNonIndexed() : source.clone()
        if (matrix) {
            g.applyMatrix4(matrix)
        }
        if (!smooth) {
            g.computeVertexNormals()
        }
        const p = g.getAttribute("position")
        const n = g.getAttribute("normal")
        const color = new Color()
        const center = new Vector3()
        for (let i = 0; i < p.count; i += 3) {
            center.set(0, 0, 0)
            for (let k = 0; k < 3; k++) {
                center.x += p.getX(i + k) / 3
                center.y += p.getY(i + k) / 3
                center.z += p.getZ(i + k) / 3
            }
            color.set(typeof paint === "number" ? paint : paint(center))
            for (let k = 0; k < 3; k++) {
                this.positions.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k))
                this.normals.push(n.getX(i + k), n.getY(i + k), n.getZ(i + k))
                this.colors.push(color.r, color.g, color.b)
                this.uvs.push((p.getX(i + k) + p.getZ(i + k)) * 0.4, p.getY(i + k) * 0.4)
            }
        }
        g.dispose()
        source.dispose()
        return this
    }

    box(w: number, h: number, d: number, paint: Paint, matrix?: Matrix4) {
        return this.add(new BoxGeometry(w, h, d), paint, matrix)
    }

    cylinder(top: number, bottom: number, h: number, paint: Paint, matrix?: Matrix4, sides = 10) {
        return this.add(new CylinderGeometry(top, bottom, h, sides), paint, matrix)
    }

    // 前後(Z軸)に伸びる円柱
    tube(front: number, back: number, length: number, paint: Paint, x: number, y: number, z: number, sides = 10) {
        return this.cylinder(front, back, length, paint, at(x, y, z, -Math.PI / 2), sides)
    }

    cone(r: number, h: number, paint: Paint, matrix?: Matrix4, sides = 8) {
        return this.add(new ConeGeometry(r, h, sides), paint, matrix)
    }

    sphere(r: number, paint: Paint, matrix?: Matrix4, sides = 12) {
        return this.add(new SphereGeometry(r, sides, Math.ceil(sides * 0.7)), paint, matrix)
    }

    // でこぼこした塊。岩や葉の茂みに使う。
    lump(r: number, detail: number, rough: number, paint: Paint, matrix?: Matrix4, smooth = false) {
        const g = new IcosahedronGeometry(r, detail)
        const p = g.getAttribute("position")
        const v = new Vector3()
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i)
            const k = Math.sin(v.x * 9.1 / r + v.y * 5.3 / r) * Math.cos(v.z * 7.7 / r - v.y * 3.1 / r)
            v.multiplyScalar(1 + k * rough)
            p.setXYZ(i, v.x, v.y, v.z)
        }
        return this.add(g, paint, matrix, smooth)
    }

    build() {
        const g = new BufferGeometry()
        g.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3))
        g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3))
        g.setAttribute("color", new BufferAttribute(new Float32Array(this.colors), 3))
        g.setAttribute("uv", new BufferAttribute(new Float32Array(this.uvs), 2))
        return g
    }
}
