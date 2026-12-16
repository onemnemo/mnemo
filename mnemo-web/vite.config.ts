import fs from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

import { parseChangelog } from './src/whats-new/changelog.ts'

// The host respects MNEMO_DEV_API_PORT so a second host can run beside the first.
const DEFAULT_API_PORT = 47210
const DEV_API_CONFIG_PATH = path.resolve(import.meta.dirname, '.dev/api.json')

interface DevApiConfig {
  port: number
  token: string
}

function isDevApiConfig(value: unknown): value is DevApiConfig {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Record<string, unknown>
  return typeof record.port === 'number' && typeof record.token === 'string'
}

function readDevApiConfig(): DevApiConfig | undefined {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(DEV_API_CONFIG_PATH, 'utf-8'))
    return isDevApiConfig(parsed) ? parsed : undefined
  } catch {
    // A missing or half-written file is expected and must not crash the dev server.
    return undefined
  }
}

// Refresh only when the mtime changes because a restarted host writes a new token.
let cachedMtimeMs: number | undefined
let cachedToken: string | undefined

function readDevToken(): string | undefined {
  let stat: fs.Stats
  try {
    stat = fs.statSync(DEV_API_CONFIG_PATH)
  } catch {
    cachedMtimeMs = undefined
    cachedToken = undefined
    return undefined
  }

  if (stat.mtimeMs === cachedMtimeMs) {
    return cachedToken
  }

  cachedToken = readDevApiConfig()?.token
  cachedMtimeMs = stat.mtimeMs

  return cachedToken
}

// The port is read once because Vite fixes the proxy target at startup.
const API_PROXY_TARGET = `http://127.0.0.1:${readDevApiConfig()?.port ?? DEFAULT_API_PORT}`

const CHANGELOG_PATH = path.resolve(import.meta.dirname, '../CHANGELOG.md')
const CHANGELOG_SECTIONS = 6
const CHANGELOG_ID = 'virtual:changelog'
const CHANGELOG_RESOLVED = `\0${CHANGELOG_ID}`

// Parsed at build time so the app needs no network to show its release notes.
function changelog(): Plugin {
  return {
    name: 'mnemo-changelog',
    resolveId: (id) => (id === CHANGELOG_ID ? CHANGELOG_RESOLVED : undefined),
    load(id) {
      if (id !== CHANGELOG_RESOLVED) return undefined
      this.addWatchFile(CHANGELOG_PATH)
      const releases = parseChangelog(fs.readFileSync(CHANGELOG_PATH, 'utf-8')).slice(0, CHANGELOG_SECTIONS)
      return `export default ${JSON.stringify(releases)}`
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), changelog()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: API_PROXY_TARGET,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            const token = readDevToken()
            if (token) {
              proxyReq.setHeader('authorization', `Bearer ${token}`)
            }
          })
        },
      },
    },
  },
  test: {
    setupFiles: ['./src/test/setup.ts'],
    // The first test of a file also pays for its imports, which can pass the default 5 s on a busy machine.
    testTimeout: 15_000,
  },
})
