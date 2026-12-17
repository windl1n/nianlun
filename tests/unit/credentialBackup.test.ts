import { describe, it, expect } from 'vitest'
import {
  exportCredentials,
  importCredentials,
  MAX_CREDENTIAL_BYTES,
} from '../../src/storage/credentialBackup'
import { openDocument } from '../../src/domain/backup'
import type { Login } from '../../src/storage/credentials'

const passphrase = '独立保管 / test passphrase 🔒'
const accounts: Login[] = [
  {
    provider: 'webdav',
    target: { endpoint: 'https://files.example.test/dav/', folder: '我的年轮' },
    credentials: { username: '用户名', password: ' a:测试+secret ' },
  },
  {
    provider: 's3',
    target: {
      endpoint: 'https://store.example.test',
      bucket: 'test-bucket',
      prefix: '月轮',
      region: 'us-east-1',
      pathStyle: true,
    },
    credentials: {
      accessKeyId: 'demo-id',
      secretAccessKey: 'example-secret',
      sessionToken: 'session-token',
    },
  },
]

describe('独立凭据备份', () => {
  for (const account of accounts) {
    it(account.provider + ' 包含全部连接参数，仅使用备份口令即可恢复，不可当作手记导入', async () => {
      const file = await exportCredentials(account, passphrase)
      const next = await exportCredentials(account, passphrase)
      expect(JSON.parse(next).salt).not.toBe(JSON.parse(file).salt)
      expect(JSON.parse(next).iv).not.toBe(JSON.parse(file).iv)
      for (const secret of [passphrase, account.target.endpoint, ...Object.values(account.credentials)])
        expect(file).not.toContain(secret)
      expect(Object.keys(JSON.parse(file)).sort()).toEqual([
        'application',
        'ciphertext',
        'format',
        'iv',
        'salt',
      ])
      await expect(openDocument(file)).rejects.toThrow()
      await expect(importCredentials(file, passphrase)).resolves.toEqual(account)
    })
  }
  it('口令错误、头部篡改、载荷损坏、非法编码及超大文件均失败', async () => {
    const file = await exportCredentials(accounts[0], passphrase)
    const obj = JSON.parse(file)
    await expect(exportCredentials(accounts[0], 'too short')).rejects.toThrow()
    await expect(importCredentials(file, 'invalid password')).rejects.toThrow()
    for (const part of ['iv', 'salt', 'ciphertext']) {
      const changed = (obj[part][0] === 'A' ? 'B' : 'A') + obj[part].slice(1)
      await expect(
        importCredentials(JSON.stringify({ ...obj, [part]: changed }), passphrase),
      ).rejects.toThrow()
    }
    for (const header of [{ format: 2 }, { iterations: 1 }, { iv: 'x' }, { application: 'nianlun' }])
      await expect(
        importCredentials(JSON.stringify({ ...obj, ...header }), passphrase),
      ).rejects.toThrow()
    await expect(
      importCredentials(file + ' '.repeat(MAX_CREDENTIAL_BYTES), passphrase),
    ).rejects.toThrow()
  })
})
