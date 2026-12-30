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

// 綴じ穴を左足(L)と右足(R)に見立て、左右交互に3歩ずつタップすると、隠しゲーム「LR」へ移動する。
const STEPS = "LRLRLR"
const TAP_INTERVAL = 1000

const CalendarHoles = () => {
    const taps = useRef({steps: "", last: 0})

    const handleClick = (foot: "L" | "R") => (e: MouseEvent) => {
        const {steps, last} = taps.current
        const next = (e.timeStamp - last <= TAP_INTERVAL ? steps : "") + foot
        if (next.endsWith(STEPS)) {
            taps.current = {steps: "", last: 0}
            window.location.assign("/lr.html")
            return
        }
        taps.current = {steps: next.slice(-STEPS.length), last: e.timeStamp}
    }

    return (
        <>
            <span className={"calendar-hole left"} aria-hidden onClick={handleClick("L")}/>
            <span className={"calendar-hole right"} aria-hidden onClick={handleClick("R")}/>
        </>
    )
}

export default CalendarHoles
