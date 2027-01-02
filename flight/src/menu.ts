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

import {best, type Best, settings, type Settings} from "./save.ts"
import {type Mission, MISSIONS, type Rank} from "./sim/missions.ts"

type Panel = "title" | "briefing" | "paused" | "result" | "unsupported"

const $ = (id: string) => document.getElementById(id) as HTMLElement

// 一文字あたりの表示時間(秒)
const READING = 0.085

// 通信文を、1件ずつ読み終わる長さだけ表示する。
export class Radio {
    onSpeak = () => {}
    private queue: { who: string, text: string }[] = []
    private left = 0

    add(who: string, text: string) {
        // 溜まりすぎて場面とずれないよう、古い通信は省く。
        if (this.queue.length >= 2) {
            this.queue.shift()
        }
        this.queue.push({who, text})
    }

    // 決着がついたら、最後の通信だけをすぐに流す。
    hurry() {
        this.queue = this.queue.slice(-1)
        this.left = this.queue.length > 0 ? 0 : this.left
    }

    clear() {
        this.queue = []
        this.left = 0
        $("radio").hidden = true
    }

    update(dt: number) {
        this.left -= dt
        if (this.left > 0) {
            return
        }
        const next = this.queue.shift()
        $("radio").hidden = !next
        if (next) {
            $("radio-who").textContent = next.who
            $("radio-text").textContent = next.text
            this.left = 1.6 + next.text.length * READING
            this.onSpeak()
        } else {
            this.left = 0
        }
    }
}

export class Menu {
    onSelect: (index: number) => void = () => {}
    onSetting = () => {}

    constructor() {
        const list = $("missions")
        MISSIONS.forEach((mission, i) => {
            const button = document.createElement("button")
            button.type = "button"
            const number = document.createElement("b")
            number.textContent = String(i + 1)
            const title = document.createElement("strong")
            title.textContent = mission.title
            button.append(number, title, document.createElement("small"))
            button.addEventListener("click", () => this.onSelect(i))
            list.append(button)
        })
        for (const group of document.querySelectorAll<HTMLElement>("[data-setting]")) {
            const name = group.dataset.setting as keyof Settings
            for (const button of group.querySelectorAll("button")) {
                button.addEventListener("click", () => {
                    settings[name] = button.dataset.value === "true"
                    this.refresh()
                    this.onSetting()
                })
            }
        }
        this.refresh()
    }

    private refresh() {
        for (const group of document.querySelectorAll<HTMLElement>("[data-setting]")) {
            const value = String(settings[group.dataset.setting as keyof Settings])
            for (const button of group.querySelectorAll("button")) {
                button.setAttribute("aria-pressed", String(button.dataset.value === value))
            }
        }
        document.querySelectorAll("#missions small").forEach((small, i) => {
            const record = best[MISSIONS[i].id]
            small.textContent = record ? `${record.rank} ・ ${record.score.toLocaleString("ja-JP")}` : ""
        })
    }

    show(panel: Panel | null) {
        this.refresh()
        $("menu").hidden = panel === null
        for (const section of document.querySelectorAll<HTMLElement>(".panel")) {
            section.hidden = section.id !== panel
        }
        if (panel === "title" || panel === "paused") {
            $(panel === "title" ? "settings-home" : "settings-pause").append($("settings"))
        }
        $("menu").scrollTop = 0
        if (panel) {
            $(panel).querySelector<HTMLElement>(".primary")?.focus({preventScroll: true})
        }
    }

    brief(mission: Mission, index: number, touch: boolean) {
        $("briefing-code").textContent = `MISSION ${index + 1} ${mission.code}`
        $("briefing-title").textContent = mission.title
        $("briefing-text").textContent = mission.briefing
        const climb = settings.pullUp ? "下" : "上"
        $("briefing-note").textContent = touch ?
            `画面の左側でスティック操作。${climb}に倒すと上昇します。右端のレバーで速度を変えます。` :
            `矢印キーかWASDで操縦。${climb}で上昇します。Spaceでミサイル、Fで機銃、E / Qで加速と減速。`
        this.show("briefing")
    }

    // 結果を表示し、最高得点を更新していればtrueを返す。
    result(mission: Mission, index: number, outcome: {
        rank: Rank | null, text: string, kills: number, bonus: number, score: number, next: string,
    }) {
        const {rank, text, kills, bonus, score, next} = outcome
        $("result-code").textContent = `MISSION ${index + 1} ${mission.code}`
        $("result-title").textContent = rank ? "作戦成功" : "作戦失敗"
        $("result-rank").textContent = rank ?? ""
        $("result-rank").hidden = !rank
        $("result-text").textContent = text
        $("next").textContent = next
        $("again").hidden = !rank
        $("leave").hidden = next === $("leave").textContent

        const before: Best | undefined = best[mission.id]
        const updated = rank !== null && score > (before?.score ?? -1)
        if (rank && updated) {
            best[mission.id] = {rank, score}
        }
        const rows: [string, string][] = [["撃破", `${kills} / ${mission.total}`]]
        if (rank) {
            rows.push(["残り時間・機体ボーナス", bonus.toLocaleString("ja-JP")])
        }
        rows.push([updated ? "得点（最高記録）" : "得点", score.toLocaleString("ja-JP")])
        $("result-score").replaceChildren(...rows.flatMap(([name, value]) => {
            const dt = document.createElement("dt")
            const dd = document.createElement("dd")
            dt.textContent = name
            dd.textContent = value
            return [dt, dd]
        }))
        this.show("result")
        return updated
    }
}
