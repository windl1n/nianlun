import type { Problem, Provider } from '../../sync/service'
import { native } from '../store'

const messages: Record<Problem, string> = {
  insecure: '请通过 HTTPS 或本机 localhost 地址打开年轮后再连接。',
  's3-signature': 'S3 签名验证失败。请核对密钥、区域和服务地址。',
  's3-clock': '设备时间与 S3 服务相差过大，请校准系统时间后重试。',
  's3-bucket': '找不到此存储桶，请检查名称、服务地址和区域。',
  vault: '本机无法解密已保存的凭据。请重新输入并确认存储位置。本机手记未受影响。',
  'wrong-account': '此手记已绑定另一处 S3 存储。请核对原服务地址、存储桶和目录。',
  unlinked: '当前手记尚未开启同步。',
  expired: 'S3 凭据已过期，请重新连接。尚未同步的内容仍保存在本机。',
  denied: 'S3 拒绝访问。请检查凭据和此目录的列出、读取与写入权限。',
  network:
    '无法连接 S3。请检查网络、服务地址及存储桶是否已允许来自 ' +
    location.origin +
    ' 的 GET、PUT 及签名请求头。请核对跨域设置中的「允许 Headers」。',
  invalid: '无法校验同步文件或服务响应。请保留本地备份并确认两端版本一致。',
  quota: 'S3 存储空间不足，请检查配额。',
  busy: '文件锁定或另一处正在同步，请稍后重试。',
  cancelled: '操作已取消，本机仍可继续记录。',
  configuration: '请检查 S3 地址、区域、存储桶、目录和凭据。仅本机可使用 HTTP。',
  'webdav-auth': 'WebDAV 身份验证失败。请检查用户名和应用密码，确认已开启 WebDAV。',
  'webdav-folder': '找不到 WebDAV 目录或文件。请核对服务地址、上级目录和文件是否仍在。',
  'webdav-method': '服务未允许此 WebDAV 操作。请核对接口地址和目录权限，或先手动创建专用目录。',
  'webdav-redirect': 'WebDAV 返回重定向。请直接填写最终的 HTTPS 服务地址。',
  'webdav-conflict': '云端文件已变化，未覆盖。请再次同步以核对最新内容。',
}
const webdavMessages: Partial<Record<Problem, string>> = {
  'wrong-account': '此手记已绑定另一处 WebDAV 存储。请核对原服务地址、目录和用户名。',
  network: native
    ? '无法连接 WebDAV。请检查网络、HTTPS 地址和证书。连接 NAS 时请检查局域网权限。'
    : '无法连接 WebDAV。请检查网络、HTTPS 地址和证书。服务需允许来自 ' +
      location.origin +
      ' 的跨域访问，且不能重定向。也可用 Android 应用直连。',
  denied: 'WebDAV 拒绝访问。请检查此目录的列出、创建、读取与写入权限。',
  quota: 'WebDAV 空间不足或文件过大，请检查配额和上传限制。',
  configuration: '请检查 WebDAV 地址、专用目录、用户名和应用密码。',
}

export function syncErrorMessage(code: Problem, provider: Provider, authorized: boolean) {
  if (code === 'network' && !navigator.onLine)
    return authorized ? '当前离线，修改已保存在本机。' : '当前离线，请联网后重试。'
  return (provider === 'webdav' && webdavMessages[code]) || messages[code]
}
