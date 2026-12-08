import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GEMINI_GATED_TOOLS, prepareGeminiHome, withApprovalHook } from './gemini-home'

describe('gemini approval home', () => {
  it('adds the app hook and keeps the user hooks and auth settings', () => {
    const user = {
      security: { auth: { selectedType: 'gemini-api-key' } },
      hooks: { BeforeTool: [{ matcher: 'mine', hooks: [] }], AfterAgent: [{ hooks: [] }] },
    }
    const out = withApprovalHook(user, 'run-hook') as { security: unknown; hooks: Record<string, unknown[]> }
    expect(out.security).toEqual(user.security)
    expect(out.hooks.AfterAgent).toHaveLength(1)
    expect(out.hooks.BeforeTool).toHaveLength(2)
    expect(out.hooks.BeforeTool[1]).toMatchObject({ matcher: GEMINI_GATED_TOOLS, hooks: [{ type: 'command', command: 'run-hook' }] })
  })

  it('copies the user settings and login files into the app home without touching the originals', () => {
    const userHome = mkdtempSync(join(tmpdir(), 'gemini-user-'))
    const appHome = mkdtempSync(join(tmpdir(), 'gemini-app-'))
    mkdirSync(join(userHome, '.gemini'))
    const original = JSON.stringify({ security: { auth: { selectedType: 'oauth-personal' } } })
    writeFileSync(join(userHome, '.gemini', 'settings.json'), original)
    writeFileSync(join(userHome, '.gemini', 'oauth_creds.json'), '{"token":"t"}')

    prepareGeminiHome(appHome, userHome, 'run-hook')

    const settings = JSON.parse(readFileSync(join(appHome, '.gemini', 'settings.json'), 'utf8'))
    expect(settings.security.auth.selectedType).toBe('oauth-personal')
    expect(settings.hooks.BeforeTool[0].hooks[0].command).toBe('run-hook')
    expect(readFileSync(join(appHome, '.gemini', 'oauth_creds.json'), 'utf8')).toBe('{"token":"t"}')
    expect(readFileSync(join(userHome, '.gemini', 'settings.json'), 'utf8')).toBe(original)
  })

  it('still writes a hook-only settings file when the user has none', () => {
    const appHome = mkdtempSync(join(tmpdir(), 'gemini-app-'))
    prepareGeminiHome(appHome, join(appHome, 'missing'), 'run-hook')
    const settings = JSON.parse(readFileSync(join(appHome, '.gemini', 'settings.json'), 'utf8'))
    expect(settings.hooks.BeforeTool).toHaveLength(1)
  })
})
