/*
 * Copyright 2025,2026 agwlvssainokuni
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

import {type CSSProperties, useState} from "react"
import {Navigate, useParams} from "react-router-dom"
import {
    addMonths,
    addYears,
    differenceInDays,
    differenceInMonths,
    differenceInYears,
    isPast,
    isToday,
    isValid,
    lightFormat,
    parseISO,
    startOfToday
} from "date-fns"
import CalendarHoles from "./CalendarHoles.tsx"
import EasterEgg from "./EasterEgg.tsx"
import useShower from "./useShower.tsx"
import "./App.css"

// 誕生日当日に降らせる紙吹雪の枚数。
const BIRTHDAY_CONFETTI = 74

const App = () => {
    const [birthday, setBirthday] = useState("")
    const [birthday37th, setBirthday37th] = useState<Date>()
    const [duration37th, setDuration37th] = useState<{
        past: boolean,
        onTheDay: boolean,
        years: number,
        months: number,
        days: number,
        fullDays: number,
    }>()
    const {shower, startShower, stopShower} = useShower()
    const {yearsOld: yearsOldParam = "37"} = useParams<{ yearsOld: string }>()
    const yearsOld = Number(yearsOldParam)

    const handleBirthday = (v: string) => {
        setBirthday(v)
        stopShower()

        const bd = parseISO(v)
        if (!isValid(bd)) {
            setBirthday37th(undefined)
            setDuration37th(undefined)
            return
        }

        // 37歳の誕生日を算出。
        const bd37th = addYears(bd, yearsOld)
        setBirthday37th(bd37th)

        // 37歳の誕生日までの期間を算出。
        const past = isPast(bd37th)
        const today = startOfToday()
        const years = differenceInYears(bd37th, today)
        const months = differenceInMonths(bd37th, addYears(today, years))
        const days = differenceInDays(bd37th, addMonths(addYears(today, years), months))
        const fullDays = differenceInDays(bd37th, today)
        const onTheDay = isToday(bd37th)
        setDuration37th({past, onTheDay, years, months, days, fullDays})

        // 誕生日当日はお祝いする。
        if (onTheDay) {
            startShower(BIRTHDAY_CONFETTI)
        }
    }

    // 年齢は数字1〜3桁だけを受け付ける。それ以外は日付を計算できないため、トップへ移動する。
    if (!/^\d{1,3}$/.test(yearsOldParam)) {
        return <Navigate to={"/"} replace/>
    }

    const past = duration37th?.past ?? false
    const onTheDay = duration37th?.onTheDay ?? false
    const fullDays = duration37th ? Math.abs(duration37th.fullDays).toLocaleString("ja-JP") : "?"
    // 当日は「0日」の代わりに年齢を大きく表示する。
    const number = onTheDay ? String(yearsOld) : fullDays

    return (
        <div className={"page"}>
            <h1 className={"title"}>
                <EasterEgg>🍀{yearsOld}🍀 タイマー</EasterEgg>
            </h1>
            <label className={"birthday"}>
                生年月日
                <input
                    type={"date"}
                    value={birthday}
                    onChange={(e) => handleBirthday(e.target.value)}
                />
            </label>
            <main className={onTheDay ? "calendar birthday-today" : past ? "calendar past" : "calendar"} aria-live={"polite"}>
                <p className={"calendar-head"}>
                    {onTheDay ? "祝 誕生日" : `${yearsOld}歳${past ? "と" : "まで"}`}
                    <CalendarHoles/>
                </p>
                <p className={"calendar-days"}>
                    <span className={"calendar-number"} style={{"--chars": Math.max(number.length, 5)} as CSSProperties}>
                        {number}
                    </span>
                    <span className={"calendar-unit"}>{onTheDay ? "歳" : "日"}</span>
                </p>
                <div className={"calendar-detail"}>
                    {birthday37th && duration37th ?
                        <>
                            <p className={"calendar-ymd"}>
                                {onTheDay ? "お誕生日おめでとう！" : <>
                                    {Math.abs(duration37th.years)}年{" "}
                                    {Math.abs(duration37th.months)}か月{" "}
                                    {Math.abs(duration37th.days)}日
                                </>}
                            </p>
                            <p className={"calendar-date"}>
                                {onTheDay ? `今日は${yearsOld}歳の誕生日です。` : <>
                                    {yearsOld}歳の誕生日は{" "}
                                    <span>{lightFormat(birthday37th, "yyyy年MM月dd日")} です。</span>
                                </>}
                            </p>
                        </> :
                        <p className={"calendar-date"}>生年月日を入力してください。</p>
                    }
                </div>
            </main>
            {onTheDay &&
                <img className={"birthday-cake"} src={"/birthday_cake.png"} alt={""} width={582} height={600}/>
            }
            {shower}
            <footer className={"copyright"}>
                Copyright &copy;, 2025,2026, {import.meta.env.VITE_COPYRIGHT_HOLDER ?? "agwlvssainokuni"}
            </footer>
        </div>
    )
}

export default App
