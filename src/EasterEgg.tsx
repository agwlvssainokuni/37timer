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

import {type MouseEvent, type ReactNode, useRef} from "react"
import useShower from "./useShower.tsx"
import "./EasterEgg.css"

// タイトルを7回連続でタップすると、クローバー30個と餃子7皿(計37個)が降る。
const TAP_COUNT = 7
const TAP_INTERVAL = 1000

const EasterEgg = ({children}: { children: ReactNode }) => {
    const {shower, startShower} = useShower()
    const taps = useRef({count: 0, last: 0})

    const handleClick = (e: MouseEvent) => {
        const {count, last} = taps.current
        const next = e.timeStamp - last <= TAP_INTERVAL ? count + 1 : 1
        taps.current = {count: next, last: e.timeStamp}
        if (next < TAP_COUNT || shower) {
            return
        }
        taps.current = {count: 0, last: 0}
        startShower()
    }

    return (
        <>
            <span className={"easter-egg"} onClick={handleClick}>{children}</span>
            {shower}
        </>
    )
}

export default EasterEgg
