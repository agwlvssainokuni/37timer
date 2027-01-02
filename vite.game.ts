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

import {defineConfig, type Plugin} from "vite"

// JSとCSSをHTMLに埋め込み、HTML1つだけで動くようにする。
const singleFile = (): Plugin => ({
    name: "single-file",
    enforce: "post",
    generateBundle: (_, bundle) => {
        const html = Object.values(bundle).find((f) => f.fileName.endsWith(".html"))
        if (html?.type !== "asset") {
            return
        }
        let source = String(html.source)
        for (const file of Object.values(bundle)) {
            const name = file.fileName.replaceAll(".", "\\.")
            if (file.type === "chunk") {
                const code = file.code.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--")
                source = source.replace(
                    new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`),
                    () => `<script type="module">${code}</script>`,
                )
            } else if (file.fileName.endsWith(".css")) {
                source = source.replace(
                    new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`),
                    () => `<style>${String(file.source)}</style>`,
                )
            } else {
                continue
            }
            delete bundle[file.fileName]
        }
        html.source = source
    },
})

// 隠しゲームのビルド設定。フォルダrootのinputを、dist直下に1ファイルで出力する。
export const gameConfig = (root: string, input: string) => defineConfig({
    root,
    publicDir: false,
    plugins: [singleFile()],
    build: {
        outDir: "../dist",
        // 先にビルドしたタイマー本体を消さない。
        emptyOutDir: false,
        modulePreload: false,
        chunkSizeWarningLimit: 1000,
        rolldownOptions: {input: `${root}/${input}`},
    },
})
