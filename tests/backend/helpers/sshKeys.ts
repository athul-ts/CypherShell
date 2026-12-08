/**
 * [FR-05.1][BL-12] Test key pairs that ssh2 can read.
 *
 * ssh2 1.17's own generator writes about 1 in 250 ed25519 key pairs that its parser then
 * rejects ("Malformed OpenSSH private key" / "... public key"); the private and the public
 * half fail together. KeyService retries for the app; tests that generate keys directly use
 * this, so a run never starts from a broken key.
 */
import { utils } from 'ssh2'

type Ed25519Options = { passphrase: string; cipher: string; rounds: number }

const ATTEMPTS = 10

export function generateUsableEd25519(options?: Ed25519Options): {
  private: string
  public: string
} {
  for (let i = 0; i < ATTEMPTS; i++) {
    const pair = options
      ? utils.generateKeyPairSync('ed25519', options)
      : utils.generateKeyPairSync('ed25519')
    const privateOk = !(utils.parseKey(pair.private, options?.passphrase) instanceof Error)
    const publicOk = !(utils.parseKey(pair.public) instanceof Error)
    if (privateOk && publicOk) return pair
  }
  throw new Error(`ssh2 generated ${ATTEMPTS} unreadable ed25519 keys in a row`)
}
