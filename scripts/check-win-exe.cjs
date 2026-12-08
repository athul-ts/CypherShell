/**
 * scripts/check-win-exe.cjs (BL-48, NFR-07)
 *
 * Windows takes the icon of the shortcuts, of pinned taskbar buttons and of the file in Explorer
 * from the executable, and Task Manager shows its FileDescription. electron-builder writes them
 * (with resedit) unless `win.signAndEditExecutable` is false, in which case the app ships with
 * Electron's icon and name, as 1.2.0 did. Fails unless the packaged executable carries the
 * product name and version, and the images of build/icon.ico in its main icon group.
 * Usage: node scripts/check-win-exe.cjs <path to the packaged .exe>
 */
const fs = require('fs')
const path = require('path')

/** The icon group electron-builder replaces and Windows shows for the file. */
const MAIN_ICON_GROUP = 1

/** The bytes of one icon image, as stored in an .ico file and in an RT_ICON resource. */
function imageBytes(item) {
  return Buffer.from(item.isRaw() ? item.bin : item.generate())
}

/** Sorted digests, so the comparison does not depend on the order of the images. */
function digests(images) {
  const crypto = require('crypto')
  return images.map((b) => crypto.createHash('sha256').update(b).digest('hex')).sort()
}

/**
 * Problems found in `exe` (the executable's bytes); empty when it carries
 * `expected.productName`, `expected.version` and the images of `expected.icon` (an .ico file's bytes).
 */
function checkWinExe(exe, expected) {
  const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit')
  const problems = []
  const resources = NtExecutableResource.from(NtExecutable.from(exe, { ignoreCert: true }))

  const [info] = Resource.VersionInfo.fromEntries(resources.entries)
  const [lang] = info ? info.getAllLanguagesForStringValues() : []
  if (!lang) {
    problems.push('no version information')
  } else {
    const strings = info.getStringValues(lang)
    const want = {
      ProductName: expected.productName,
      FileDescription: expected.productName,
      FileVersion: expected.version
    }
    for (const [key, value] of Object.entries(want)) {
      if (strings[key] !== value) {
        problems.push(
          `${key} is ${JSON.stringify(strings[key])}, expected ${JSON.stringify(value)}`
        )
      }
    }
  }

  const group = Resource.IconGroupEntry.fromEntries(resources.entries).find(
    (g) => g.id === MAIN_ICON_GROUP
  )
  if (!group) {
    problems.push('no main icon group')
  } else {
    const have = digests(group.getIconItemsFromEntries(resources.entries).map(imageBytes))
    const want = digests(Data.IconFile.from(expected.icon).icons.map((i) => imageBytes(i.data)))
    if (have.join() !== want.join()) {
      problems.push(
        `the main icon has ${have.length} image(s) that are not the ${want.length} of ${expected.iconName}`
      )
    }
  }
  return problems
}

/** What the packaged executable must carry, from electron-builder.yml and package.json. */
function expectedFromProject(root) {
  const yaml = require('js-yaml')
  const config = yaml.load(fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8'))
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const iconName = config.win.icon
  return {
    productName: config.productName,
    version: pkg.version,
    icon: fs.readFileSync(path.join(root, iconName)),
    iconName
  }
}

function main() {
  const exe = process.argv[2]
  if (!exe) {
    console.error('usage: check-win-exe.cjs <packaged .exe>')
    process.exit(2)
  }
  const expected = expectedFromProject(path.resolve(__dirname, '..'))
  const problems = checkWinExe(fs.readFileSync(exe), expected)
  if (problems.length > 0) {
    for (const p of problems) console.error(`[win-exe] ${p}`)
    process.exit(1)
  }
  console.log(`[win-exe] ${expected.productName} ${expected.version} with ${expected.iconName}`)
}

if (require.main === module) main()

module.exports = { checkWinExe, expectedFromProject }
