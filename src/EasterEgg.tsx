/*
 * Copyright 2026 agwlvssainokuni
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

import {type CSSProperties, type MouseEvent, type ReactNode, useEffect, useRef, useState} from "react"
import {Box, keyframes, Portal} from "@mui/material"

// タイトルを7回連続でタップすると、クローバー30個と餃子7皿(計37個)が降る。
const TAP_COUNT = 7
const TAP_INTERVAL = 1000
const ITEMS = [
    ...Array<string>(30).fill("/flower_clover.png"),
    ...Array<string>(7).fill("/food_gyouza_enban.png"),
]
const MAX_DELAY = 2000
const MIN_DURATION = 3000
const MAX_DURATION = 5000

const fall = keyframes`
    from { transform: translateY(-150px) rotate(0deg); }
    to { transform: translateY(105vh) rotate(var(--spin)); }
`

type Piece = {
    src: string,
    left: number,
    size: number,
    delay: number,
    duration: number,
    spin: number,
}

const random = (min: number, max: number) => min + Math.random() * (max - min)

const createPieces = (): Piece[] => ITEMS.map((src) => ({
    src,
    left: random(0, 95),
    size: src.includes("gyouza") ? random(80, 120) : random(24, 56),
    delay: random(0, MAX_DELAY),
    duration: random(MIN_DURATION, MAX_DURATION),
    spin: random(-540, 540),
}))

const EasterEgg = ({children}: { children: ReactNode }) => {
    const [pieces, setPieces] = useState<Piece[]>([])
    const taps = useRef({count: 0, last: 0})

    // 降り終わったら片付ける。
    useEffect(() => {
        if (pieces.length === 0) {
            return
        }
        const timer = setTimeout(() => setPieces([]), MAX_DELAY + MAX_DURATION)
        return () => clearTimeout(timer)
    }, [pieces])

    const handleClick = (e: MouseEvent) => {
        const {count, last} = taps.current
        const next = e.timeStamp - last <= TAP_INTERVAL ? count + 1 : 1
        taps.current = {count: next, last: e.timeStamp}
        if (next < TAP_COUNT || pieces.length > 0) {
            return
        }
        taps.current = {count: 0, last: 0}
        // 「視差効果を減らす」設定の場合は動かさない。
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return
        }
        setPieces(createPieces())
    }

    return (
        <>
            <Box component={"span"} onClick={handleClick}
                 sx={{userSelect: "none", touchAction: "manipulation"}}>
                {children}
            </Box>
            {pieces.length > 0 &&
                <Portal>
                    <Box aria-hidden sx={{
                        position: "fixed",
                        inset: 0,
                        overflow: "hidden",
                        pointerEvents: "none",
                        zIndex: "tooltip",
                        "& img": {
                            position: "absolute",
                            top: 0,
                            animation: `${fall} linear both`,
                        },
                    }}>
                        {pieces.map((p, i) =>
                            <img key={i} src={p.src} alt={""} style={{
                                left: `${p.left}%`,
                                width: p.size,
                                animationDelay: `${p.delay}ms`,
                                animationDuration: `${p.duration}ms`,
                                "--spin": `${p.spin}deg`,
                            } as CSSProperties}/>
                        )}
                    </Box>
                </Portal>
            }
        </>
    )
}

export default EasterEgg
