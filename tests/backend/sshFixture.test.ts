/**
 * Smoke tests for the in-process SSH server fixture, so failures in the
 * integration tests that use it point at the code under test, not the fixture.
 */
import { describe, it, expect, afterAll, vi } from 'vitest'
import { Client, utils, type ConnectConfig } from 'ssh2'
import { startTestSshServer, type TestSshServer } from './helpers/sshServer'
import { generateUsableEd25519 } from './helpers/sshKeys'

const servers: TestSshServer[] = []

afterAll(async () => {
  await Promise.all(servers.map((server) => server.close()))
})

function connect(config: ConnectConfig): Promise<Client> {
  return new Promise((resolve, reject) => {
    const client = new Client()
    client.on('ready', () => resolve(client))
    client.on('error', reject)
    client.connect({ readyTimeout: 5000, ...config })
  })
}

describe('test SSH server', () => {
  it('accepts password auth and echoes shell input', async () => {
    const server = await startTestSshServer()
    servers.push(server)
    const client = await connect({
      host: server.host,
      port: server.port,
      username: server.username,
      password: server.password
    })

    const echoed = await new Promise<string>((resolve, reject) => {
      client.shell({ term: 'xterm-256color' }, (err, stream) => {
        if (err) return reject(err)
        stream.once('data', (data: Buffer) => resolve(data.toString('utf8')))
        stream.write('ping')
      })
    })
    client.end()

    expect(echoed).toBe('ping')
  })

  it('accepts an authorized public key and rejects a wrong password', async () => {
    const keyPair = generateUsableEd25519()
    const server = await startTestSshServer({ authorizedKeys: [keyPair.public] })
    servers.push(server)

    const client = await connect({
      host: server.host,
      port: server.port,
      username: server.username,
      privateKey: keyPair.private
    })
    client.end()

    await expect(
      connect({
        host: server.host,
        port: server.port,
        username: server.username,
        password: 'wrong-password'
      })
    ).rejects.toThrow(/authentication/i)
  })

  it('[BL-45] serves an SFTP directory listing of N entries when asked to', async () => {
    const server = await startTestSshServer({ sftpEntries: 1000 })
    servers.push(server)
    const client = await connect({
      host: server.host,
      port: server.port,
      username: server.username,
      password: server.password
    })

    const list = await new Promise<{ filename: string; longname: string }[]>((resolve, reject) => {
      client.sftp((err, sftp) => {
        if (err) return reject(err)
        sftp.readdir('/data', (e, entries) => (e ? reject(e) : resolve(entries)))
      })
    })
    client.end()

    expect(list).toHaveLength(1000)
    expect(new Set(list.map((entry) => entry.filename)).size).toBe(1000)
    expect(list.some((entry) => entry.longname.startsWith('d'))).toBe(true)
    expect(list.some((entry) => entry.longname.startsWith('-'))).toBe(true)
  })
})

describe('[BL-12] test key pairs', () => {
  it('skips a pair that ssh2 generated but cannot read', () => {
    const good = generateUsableEd25519()
    const spy = vi
      .spyOn(utils, 'generateKeyPairSync')
      .mockReturnValueOnce({ private: 'garbage', public: 'ssh-ed25519 AAAA' })
      .mockReturnValueOnce(good)
    try {
      expect(generateUsableEd25519()).toBe(good)
      expect(spy).toHaveBeenCalledTimes(2)
    } finally {
      spy.mockRestore()
    }
  })
})
