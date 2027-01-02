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

import {type MouseEvent, useRef} from "react"

// 左右の綴じ穴を決まった順にタップすると、隠しゲームへ移動する。
const GAMES = [
    // 左足(L)と右足(R)に見立て、交互に3歩ずつ歩く。
    {steps: "LRLRLR", url: "/lr.html"},
    // 左右の翼に見立て、左へ3回、右へ3回傾ける。
    {steps: "LLLRRR", url: "/flight.html"},
    // 右を3回、左を3回見て、周りを警戒する。
    {steps: "RRRLLL", url: "/royale.html"},
]
const MAX_STEPS = Math.max(...GAMES.map(({steps}) => steps.length))
const TAP_INTERVAL = 1000

const CalendarHoles = () => {
    const taps = useRef({steps: "", last: 0})

    const handleClick = (foot: "L" | "R") => (e: MouseEvent) => {
        const {steps, last} = taps.current
        const next = (e.timeStamp - last <= TAP_INTERVAL ? steps : "") + foot
        const game = GAMES.find(({steps}) => next.endsWith(steps))
        if (game) {
            taps.current = {steps: "", last: 0}
            window.location.assign(game.url)
            return
        }
        taps.current = {steps: next.slice(-MAX_STEPS), last: e.timeStamp}
    }

    return (
        <>
            <span className={"calendar-hole left"} aria-hidden onClick={handleClick("L")}/>
            <span className={"calendar-hole right"} aria-hidden onClick={handleClick("R")}/>
        </>
    )
}

export default CalendarHoles
