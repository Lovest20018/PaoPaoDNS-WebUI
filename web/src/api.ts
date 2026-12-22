export class ConfigError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const messages = new Map([
  ['File not allowed', '不支持编辑此文件。'],
  ['Failed to read file', '读取失败，请检查配置目录和文件权限。'],
  ['File is not valid UTF-8', '文件不是有效的 UTF-8，请先检查文件编码。'],
  ['Failed to write file', '备份或写入失败，请检查磁盘空间、权限和文件内容。'],
  ['Request too large (max 2MB)', '请求超过 2 MB，请缩减配置内容。'],
  ['File changed on disk', '文件已在其他位置修改。草稿已保留，请先核对磁盘版本。'],
]);

function errorMessage(message: string) {
  return messages.get(message) ?? message
    .replace(/^Content validation failed: /, '格式校验失败：')
    .replace(/^Content exceeds size limit /, '文件超过大小限制 ');
}

function getToken(): string {
  try {
    return localStorage.getItem('paopaodns-token') || '';
  } catch {
    return '';
  }
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  headers.set('Content-Type', 'application/json');
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(path, { ...options, headers, cache: 'no-store', signal: AbortSignal.timeout(30000) });
  } catch {
    throw new Error(options?.method === 'PUT'
      ? '未能确认写入结果。请保留草稿并核对磁盘内容。' : '连接配置服务失败，请检查网络后重试。');
  }
  if (response.status === 401) throw new ConfigError(401, '访问令牌无效，请检查 WEB_UI_TOKEN。');
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText }));
    throw new ConfigError(response.status, errorMessage(typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`));
  }
  try {
    return await response.json();
  } catch {
    throw new Error(options?.method === 'PUT' ? '未能确认写入结果，请核对磁盘内容。' : '配置服务返回的内容无法读取。');
  }
}

export interface SystemStatus {
  data_dir: string;
  data_readable: boolean;
  data_writable: boolean;
  auth_enabled: boolean;
}

export interface ConfigInfo {
  filename: string;
  exists: boolean;
  auto_reload: boolean;
  requires_reload: boolean;
  requires_restart: boolean;
  condition: string;
}

export interface FileContent extends ConfigInfo {
  revision: string;
  content: string;
}

export interface SaveResult extends ConfigInfo {
  revision: string;
  message: string;
}

export const getStatus = () => apiFetch<SystemStatus>('/api/status');
export const getConfigs = () => apiFetch<ConfigInfo[]>('/api/configs');
export const readConfig = (filename: string) => apiFetch<FileContent>(`/api/configs/${filename}`);
export const writeConfig = (filename: string, content: string, revision: string) => apiFetch<SaveResult>(`/api/configs/${filename}`, {
  method: 'PUT',
  body: JSON.stringify({ content, revision }),
});

export function setToken(token: string): void {
  try {
    if (token) localStorage.setItem('paopaodns-token', token);
    else localStorage.removeItem('paopaodns-token');
  } catch {
    // A restricted browser can still retry without persisted credentials.
  }
}

export const getStoredToken = getToken;
