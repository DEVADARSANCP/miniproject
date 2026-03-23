const mineflayer = require('mineflayer')
const pvp = require('mineflayer-pvp').plugin
const { pathfinder } = require('mineflayer-pathfinder')
const armorManager = require('mineflayer-armor-manager')

const options = {
    host: process.env.MC_HOST ?? 'localhost',
    port: Number(process.env.MC_PORT ?? 22122),
    username: process.env.MC_USERNAME ?? 'MiniProj_BOT',
}

const bot = mineflayer.createBot(options)

// Load all plugins once
bot.loadPlugin(pvp)
bot.loadPlugin(armorManager)
bot.loadPlugin(pathfinder)

// Viewer setup
bot.once('spawn', () => {
    // Disable viewer by default when running as MCP server (stdout must be JSON-RPC only)
    // Set ENABLE_VIEWER=true to override
    if (process.env.ENABLE_VIEWER !== 'true') {
        console.error('[viewer] disabled (set ENABLE_VIEWER=true to enable)')
        return
    }

    const viewerPort = Number(process.env.VIEWER_PORT ?? 3000)
    try {
        // Stateless stdout filter: MCP messages either start with
        // "Content-Length:" (header) or contain '"jsonrpc"' (body).
        // Everything else (viewer/HTTP/socket.io logs) goes to stderr.
        const originalStdoutWrite = process.stdout.write.bind(process.stdout)
        process.stdout.write = (chunk, encoding, callback) => {
            const str = typeof chunk === 'string' ? chunk : chunk.toString()
            if (str.startsWith('Content-Length:') ||
                (str.trimStart().startsWith('{') && str.includes('"jsonrpc"'))) {
                return originalStdoutWrite(chunk, encoding, callback)
            }
            return process.stderr.write(chunk, encoding, callback)
        }

        const { mineflayer: mineflayerViewer } = require('prismarine-viewer')
        mineflayerViewer(bot, { port: viewerPort, firstPerson: true })
        console.error(`[viewer] running at http://localhost:${viewerPort}`)
    } catch (err) {
        console.error(`[viewer] not available: ${err.message}`)
    }
})

bot.on('kicked', (reason) => console.error('Kicked for', reason))
bot.on('error', (err) => console.error('Error:', err))

// ─── In-game chat → web_server bridge ─────────────────────────────────────────
//
//  When a player types  .bot <prompt>  or  /bot <prompt>  in Minecraft chat,
//  the text is forwarded to web_server.py's /api/ingame-command endpoint.
//  web_server.py sends it through Groq LLM → MCP tool exactly like the
//  dashboard would.  The player's username is sent along so the LLM can
//  intelligently resolve pronouns like "me" / "myself".
//
//  Examples:
//    .bot follow me          → LLM sees "[Player DD25]: follow me"
//    .bot mine 10 oak logs then give them to me
//    .bot stop guarding
//    /bot what is your health?

const http = require('http')

const BRIDGE_HOST = process.env.BRIDGE_HOST ?? 'localhost'
const BRIDGE_PORT = Number(process.env.BRIDGE_PORT ?? 8080)

function postToBridge(prompt, username) {
    return new Promise((resolve, reject) => {
        const body = JSON.stringify({ prompt, username })
        const req = http.request(
            {
                hostname: BRIDGE_HOST,
                port: BRIDGE_PORT,
                path: '/api/ingame-command',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(body),
                },
            },
            (res) => {
                let data = ''
                res.on('data', chunk => { data += chunk })
                res.on('end', () => {
                    try { resolve(JSON.parse(data)) }
                    catch { resolve({ status: 'unknown', raw: data }) }
                })
            }
        )
        req.on('error', reject)
        req.write(body)
        req.end()
    })
}

bot.on('chat', async (username, rawMessage) => {
    if (username === bot.username) return

    const message = rawMessage.trim()

    // Accept .bot or /bot prefix
    const isCmd = message.startsWith('.bot ') || message.startsWith('/bot ')
    if (!isCmd) return

    const prompt = message.slice(5).trim()   // strip ".bot " (5 chars)
    if (!prompt) return

    console.error(`[CHAT→BRIDGE] ${username}: ${prompt}`)

    try {
        const result = await postToBridge(prompt, username)
        console.error('[BRIDGE RESULT]', JSON.stringify(result))

        // Echo a short status back to game chat so the player knows it worked
        if (result.status === 'success') {
            // Extract readable text from MCP result if available
            const text = result.result?.[0]?.text ?? `Tool: ${result.tool}`
            // Minecraft chat limit is 256 chars; trim if needed
            bot.chat(`✅ ${text.slice(0, 220)}`)
        } else if (result.status === 'no_action') {
            bot.chat("🤔 I didn't know what to do with that.")
        } else {
            bot.chat(`⚠ ${result.error ?? 'Something went wrong.'}`)
        }
    } catch (err) {
        console.error('[BRIDGE ERROR]', err.message)
        if (err.code === 'ECONNREFUSED') {
            bot.chat('❌ web_server.py is not running. Start it first!')
        } else {
            bot.chat(`❌ Bridge error: ${err.message}`)
        }
    }
})

module.exports = bot
