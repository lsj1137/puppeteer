import { describe, expect, it } from 'vitest'
import { pathForPrompt, pathsForPrompt } from './dropped-path'

describe('dropped file paths', () => {
  it('keeps Windows paths for Windows sessions and quotes paths with spaces', () => {
    expect(pathForPrompt('C:\\work\\a.sql')).toBe('C:\\work\\a.sql')
    expect(pathForPrompt('C:\\My Docs\\a.xlsx')).toBe('"C:\\My Docs\\a.xlsx"')
  })

  it('turns Windows paths into /mnt paths for WSL sessions', () => {
    expect(pathForPrompt('D:\\KERP\\src\\Foo.java', 'wsl')).toBe('/mnt/d/KERP/src/Foo.java')
    expect(pathForPrompt('C:\\My Docs\\a.xlsx', 'wsl')).toBe('"/mnt/c/My Docs/a.xlsx"')
  })

  it('puts several files on their own lines', () => {
    expect(pathsForPrompt(['C:\\a.txt', 'C:\\b.txt'])).toBe('C:\\a.txt\nC:\\b.txt')
  })
})
