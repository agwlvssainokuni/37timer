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

import {type CSSProperties, useEffect, useState} from "react"
import {createPortal} from "react-dom"
import "./useShower.css"

// クローバー30個と餃子7皿(計37個)を降らせる。
const ITEMS = [
    ...Array<string>(30).fill("/flower_clover.png"),
    ...Array<string>(7).fill("/food_gyouza_enban.png"),
]
const CONFETTI_COLORS = ["#e5484d", "#f5b82e", "#4fae45", "#3d8fd9", "#ec7fb0"]
const MAX_DELAY = 2000
const MIN_DURATION = 3000
const MAX_DURATION = 5000

type Piece = {
    // 画像のパス。紙吹雪の場合はなし。
    src?: string,
    color?: string,
    left: number,
    size: number,
    delay: number,
    duration: number,
    spin: number,
}

const random = (min: number, max: number) => min + Math.random() * (max - min)

const createPiece = (size: number): Piece => ({
    left: random(0, 95),
    size,
    delay: random(0, MAX_DELAY),
    duration: random(MIN_DURATION, MAX_DURATION),
    spin: random(-540, 540),
})

const createPieces = (confetti: number): Piece[] => [
    ...Array.from({length: confetti}, (_, i) => ({
        ...createPiece(random(8, 14)),
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    })),
    ...ITEMS.map((src) => ({
        ...createPiece(src.includes("gyouza") ? random(80, 120) : random(24, 56)),
        src,
    })),
]

const useShower = () => {
    const [pieces, setPieces] = useState<Piece[]>([])

    // 降り終わったら片付ける。
    useEffect(() => {
        if (pieces.length === 0) {
            return
        }
        const timer = setTimeout(() => setPieces([]), MAX_DELAY + MAX_DURATION)
        return () => clearTimeout(timer)
    }, [pieces])

    // confetti: 一緒に降らせる紙吹雪の枚数。
    const startShower = (confetti = 0) => {
        // 「視差効果を減らす」設定の場合は動かさない。
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return
        }
        setPieces(createPieces(confetti))
    }

    const stopShower = () => setPieces([])

    const shower = pieces.length > 0 && createPortal(
        <div className={"shower"} aria-hidden>
            {pieces.map((p, i) => {
                const style = {
                    left: `${p.left}%`,
                    width: p.size,
                    backgroundColor: p.color,
                    animationDelay: `${p.delay}ms`,
                    animationDuration: `${p.duration}ms`,
                    "--spin": `${p.spin}deg`,
                } as CSSProperties
                return p.src ?
                    <img key={i} src={p.src} alt={""} style={style}/> :
                    <span key={i} className={"confetti"} style={style}/>
            })}
        </div>,
        document.body
    )

    return {shower, startShower, stopShower}
}

export default useShower
