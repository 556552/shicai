import { describe, expect, it } from 'vitest'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'

const validate = (url: string) => validateCommandPayload('open_library_file_download', { url })
describe('原生文件下载地址边界', () => {
  it('接受远程 HTTPS 与本地 HTTP 的原件、精确资源和目录附件地址', () => {
    for (const url of [
      'https://files.example/api/library-files/1/original?ticket=1.expiry.signature&download=1',
      'http://127.0.0.1:43127/api/library-files/2/resources/3?download=1&ticket=2.expiry.signature',
      'https://files.example/api/library-files/2/package/资料/图片.png?ticket=2.expiry.signature&download=1',
    ]) expect(validate(url)).toEqual({ url: new URL(url).href })
  })
  it.each([
    'file:///api/library-files/1/original?ticket=signed&download=1',
    'javascript:alert(1)',
    'data:text/html,hello',
    'https://user:secret@files.example/api/library-files/1/original?ticket=signed&download=1',
    'https://@files.example/api/library-files/1/original?ticket=signed&download=1',
    'https://files.example/other?ticket=signed&download=1',
    'https://files.example/api/library-files/../settings?ticket=signed&download=1',
    'https://files.example/api/library-files/1/original?download=1',
    'https://files.example/api/library-files/1/original?ticket=&download=1',
    'https://files.example/api/library-files/1/original?ticket=%20&download=1',
    'https://files.example/api/library-files/1/original?ticket=signed',
    'https://files.example/api/library-files/1/original?ticket=signed&download=0',
    'https://files.example/api/library-files/1/original?ticket=a&ticket=b&download=1',
    'https://files.example/api/library-files/1/original?ticket=a&download=1&download=0',
    'https://files.example/api/library-files/1/original?ticket=sign\ned&download=1',
    'https://files.example/api/library-files/1/original?ticket=sign\\ed&download=1',
  ])('拒绝非法或非签名下载地址 %s', (url) => { expect(() => validate(url)).toThrow() })
})