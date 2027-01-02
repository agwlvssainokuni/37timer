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

import {record, settings, type Settings} from "./save.ts"
import {PLAYERS, type World} from "./sim/world.ts"

type Panel = "loading" | "title" | "paused" | "result" | "unsupported"

const $ = (id: string) => document.getElementById(id) as HTMLElement

export class Menu {
    onSetting = () => {}

    constructor() {
        for (const group of document.querySelectorAll<HTMLElement>("[data-setting]")) {
            const name = group.dataset.setting as keyof Settings
            for (const button of group.querySelectorAll("button")) {
                button.addEventListener("click", () => {
                    const value = button.dataset.value as string
                    Object.assign(settings, {[name]: name === "difficulty" ? value : value === "true"})
                    this.refresh()
                    this.onSetting()
                })
            }
        }
        const slider = $("sensitivity") as HTMLInputElement
        slider.addEventListener("input", () => {
            settings.sensitivity = Number(slider.value)
            this.onSetting()
        })
        this.refresh()
    }

    private refresh() {
        for (const group of document.querySelectorAll<HTMLElement>("[data-setting]")) {
            const value = String(settings[group.dataset.setting as keyof Settings])
            for (const button of group.querySelectorAll("button")) {
                button.setAttribute("aria-pressed", String(button.dataset.value === value))
            }
        }
        ($("sensitivity") as HTMLInputElement).value = String(settings.sensitivity)
        const {games, wins, rank, kills} = record
        $("record").textContent = games > 0 ? `最高 #${rank} ・ 優勝 ${wins}回 ・ 対戦 ${games}回 ・ 撃破 ${kills}` : ""
    }

    show(panel: Panel | null, touch = false) {
        this.refresh()
        $("menu").hidden = panel === null
        for (const section of document.querySelectorAll<HTMLElement>(".panel")) {
            section.hidden = section.id !== panel
        }
        if (panel === "title" || panel === "paused") {
            $(panel === "title" ? "settings-home" : "settings-pause").append($("settings"))
        }
        // 自動射撃はタッチ操作のときだけ、キーの説明はそれ以外のときだけ見せる。
        $("auto-fire").hidden = !touch
        $("keys").hidden = touch
        $("menu").scrollTop = 0
        if (panel) {
            $(panel).querySelector<HTMLElement>(".primary")?.focus({preventScroll: true})
        }
    }

    // 結果を表示し、記録を更新する。
    result(world: World, how: string) {
        const {player} = world
        const won = world.state === "won"
        const {rank} = player
        const best = rank < record.rank
        record.games++
        record.wins += Number(won)
        record.kills += player.kills
        record.rank = Math.min(record.rank, rank)

        const small = document.createElement("small")
        small.textContent = ` / ${PLAYERS}`
        $("result-rank").replaceChildren(`#${rank}`, small)
        $("result-rank").classList.toggle("won", won)
        $("result-title").textContent = won ? "勝った！勝った！今夜は円盤餃子だ！！" :
            rank <= 3 ? "あと少しで餃子だった" : rank <= 10 ? "いいところまで残った" : "次は勝って餃子だ"
        $("result-text").textContent = (won ? "37人の最後の1人になった。" : how) + (best && !won ? " 最高順位を更新。" : "")
        const survived = Math.round(won ? world.time : world.time - player.fallen)
        const rows: [string, string][] = [
            ["撃破", String(player.kills)],
            ["頭に命中", String(player.headshots)],
            ["ダメージ", String(Math.round(player.dealt))],
            ["生存時間", `${Math.floor(survived / 60)}:${String(survived % 60).padStart(2, "0")}`],
        ]
        $("result-score").replaceChildren(...rows.map(([name, value]) => {
            const div = document.createElement("div")
            const dt = document.createElement("dt")
            const dd = document.createElement("dd")
            dt.textContent = name
            dd.textContent = value
            div.append(dt, dd)
            return div
        }))
        this.show("result")
    }
}
