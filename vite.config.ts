import {defineConfig, type Plugin} from 'vite'
import react from '@vitejs/plugin-react'

// 開発サーバーでは、公開時と同じ /flight.html などを、開発中のゲームへ転送する。
const games = (...names: string[]): Plugin => ({
    name: 'games',
    configureServer: (server) => {
        for (const name of names) {
            server.middlewares.use(`/${name}.html`, (_, res) => {
                res.writeHead(302, {Location: `/${name}/${name}.html`}).end()
            })
        }
    },
})

// https://vite.dev/config/
export default defineConfig({
    plugins: [react(), games('flight', 'royale')],
    build: {
        sourcemap: true,
        emptyOutDir: true
    },
})
