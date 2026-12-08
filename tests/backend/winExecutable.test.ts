/**
 * [NFR-07][BL-48] The packaged Windows executable carries the CypherShell icon and version
 * information. 1.2.0 shipped with Electron's because `signAndEditExecutable: false` skipped
 * resource editing; scripts/check-win-exe.cjs checks the packaged executable in build.yml.
 */
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import { createRequire } from 'module'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'

const config = yaml.load(fs.readFileSync(path.resolve('electron-builder.yml'), 'utf8')) as {
  productName: string
  win: { executableName: string; icon: string; signAndEditExecutable?: boolean }
}

const buildWorkflow = yaml.load(
  fs.readFileSync(path.resolve('.github/workflows/build.yml'), 'utf8')
) as { jobs: { build: { steps: { name?: string; if?: string; run?: string }[] } } }

type Expected = { productName: string; version: string; icon: Buffer; iconName: string }

const { checkWinExe, expectedFromProject } = createRequire(import.meta.url)(
  '../../scripts/check-win-exe.cjs'
) as {
  checkWinExe: (exe: Buffer, expected: Expected) => string[]
  expectedFromProject: (root: string) => Expected
}

const expected = expectedFromProject(path.resolve('.'))
const appIcon = Data.IconFile.from(expected.icon).icons.map((i) => i.data)
/** Any icon that is not the app's: one 1×1 PNG image. */
const otherIcon = [
  Data.RawIconItem.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    ),
    1,
    1,
    32
  )
]

type Icon = (typeof appIcon)[number]

/** A minimal executable with the version strings and main icon group electron-builder writes. */
function makeExe(strings: Record<string, string> | null, icons: Icon[] | null): Buffer {
  const exe = NtExecutable.createEmpty(false, false)
  const res = NtExecutableResource.from(exe)
  if (strings) {
    const info = Resource.VersionInfo.createEmpty()
    info.setStringValues({ lang: 1033, codepage: 1200 }, strings)
    info.outputToResourceEntries(res.entries)
  }
  if (icons) Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, icons)
  res.outputResource(exe)
  return Buffer.from(exe.generate())
}

const appStrings = {
  ProductName: expected.productName,
  FileDescription: expected.productName,
  FileVersion: expected.version
}

describe('[BL-48] electron-builder edits the Windows executable', () => {
  it('keeps resource editing on and skips only code signing', () => {
    expect(config.win.signAndEditExecutable).not.toBe(false)
    expect(config.win.icon).toBe('build/icon.ico')
    expect(expected.productName).toBe('CypherShell')
  })

  it('checks the packaged executable on Windows in build.yml', () => {
    const step = buildWorkflow.jobs.build.steps.find((s) => s.name === 'Check Windows executable')
    expect(step?.if).toBe("matrix.platform == 'win'")
    expect(step?.run?.trim()).toBe(
      `node scripts/check-win-exe.cjs dist/win-unpacked/${config.win.executableName}.exe`
    )
  })
})

describe('[BL-48] check-win-exe.cjs', () => {
  it('accepts an executable with the CypherShell name, version and icon', () => {
    expect(checkWinExe(makeExe(appStrings, appIcon), expected)).toEqual([])
  })

  it('accepts the icon images in any order', () => {
    expect(checkWinExe(makeExe(appStrings, [...appIcon].reverse()), expected)).toEqual([])
  })

  it("rejects Electron's name, version and icon, as shipped in 1.2.0", () => {
    const electron = makeExe(
      { ProductName: 'Electron', FileDescription: 'Electron', FileVersion: '45.4.1' },
      otherIcon
    )
    const problems = checkWinExe(electron, expected)
    expect(problems).toHaveLength(4)
    expect(problems.join('\n')).toMatch(/ProductName is "Electron"/)
    expect(problems.join('\n')).toMatch(/FileDescription is "Electron"/)
    expect(problems.join('\n')).toMatch(/FileVersion is "45.4.1"/)
    expect(problems.join('\n')).toMatch(/main icon/)
  })

  it('rejects a wrong version', () => {
    const exe = makeExe({ ...appStrings, FileVersion: '0.0.1' }, appIcon)
    expect(checkWinExe(exe, expected)).toEqual([
      `FileVersion is "0.0.1", expected "${expected.version}"`
    ])
  })

  it('rejects an icon that is missing some of the images', () => {
    const exe = makeExe(appStrings, appIcon.slice(0, 2))
    expect(checkWinExe(exe, expected)).toEqual([
      `the main icon has 2 image(s) that are not the ${appIcon.length} of build/icon.ico`
    ])
  })

  it('rejects an executable with no version information or icon', () => {
    expect(checkWinExe(makeExe(null, null), expected)).toEqual([
      'no version information',
      'no main icon group'
    ])
  })
})
