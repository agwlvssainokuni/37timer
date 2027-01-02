import {defineConfig, type Plugin} from 'vite'
import react from '@vitejs/plugin-react'

// 開発サーバーでは、公開時と同じ /flight.html を開発中のフライトゲームへ転送する。
const flight = (): Plugin => ({
    name: 'flight',
    configureServer: (server) => {
        server.middlewares.use('/flight.html', (_, res) => {
            res.writeHead(302, {Location: '/flight/flight.html'}).end()
        })
    },
})

// https://vite.dev/config/
export default defineConfig({
    plugins: [react(), flight()],
    build: {
        sourcemap: true,
        emptyOutDir: true
    },
})
