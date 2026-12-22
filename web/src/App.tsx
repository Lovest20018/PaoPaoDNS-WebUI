import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  CircleDot,
  ExternalLink,
  FileCode2,
  FolderOpen,
  KeyRound,
  LoaderCircle,
  Moon,
  RefreshCw,
  Save,
  Sun,
} from 'lucide-react';
import {
  ConfigError,
  type FileContent,
  getConfigs,
  getStatus,
  getStoredToken,
  readConfig,
  setToken,
  writeConfig,
  type ConfigInfo,
  type SystemStatus,
} from './api';

const GROUPS = [
  {
    label: '基础参数',
    files: ['custom_env.ini'],
  },
  {
    label: '域名分流',
    files: [
      'force_recurse_list.txt',
      'force_dnscrypt_list.txt',
      'force_forward_list.txt',
      'custom_cn_mark.txt',
    ],
  },
  {
    label: '规则',
    files: ['force_ttl_rules.txt', 'trackerslist.txt'],
  },
  {
    label: '专家配置',
    files: ['custom_mod.yaml', 'unbound_custom.conf'],
  },
] as const;

const FILE_LABELS: Record<string, string> = {
  'custom_env.ini': '运行参数覆盖',
  'force_recurse_list.txt': '强制递归',
  'force_dnscrypt_list.txt': '强制加密解析',
  'force_forward_list.txt': '强制自定义转发',
  'custom_cn_mark.txt': '中国大陆域名标记',
  'force_ttl_rules.txt': '缓存时间（TTL）规则',
  'trackerslist.txt': 'Tracker 地址列表',
  'custom_mod.yaml': 'MosDNS 自定义模块',
  'unbound_custom.conf': 'Unbound 自定义配置',
};

function effectLabel(info?: ConfigInfo): string {
  if (!info) return '读取生效方式中';
  if (info.requires_restart) return '保存后需重启容器';
  if (info.requires_reload) return '保存后需执行 reload.sh';
  if (info.auto_reload) return info.condition || '保存后由 PaoPaoDNS 自动加载';
  return '请按上游说明应用配置';
}

function App() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [configs, setConfigs] = useState<ConfigInfo[]>([]);
  const [selected, setSelected] = useState('custom_env.ini');
  const [content, setContent] = useState('');
  const [baseline, setBaseline] = useState<FileContent | null>(null);
  const [conflict, setConflict] = useState(false);
  const [disk, setDisk] = useState<FileContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tokenInput, setTokenInput] = useState(getStoredToken());
  const [needsAuth, setNeedsAuth] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const stored = localStorage.getItem('paopaodns-theme');
    return stored === 'light' ? 'light' : 'dark';
  });

  const dirty = !!baseline && content !== baseline.content;
  const busy = loading || saving;
  const canSave = dirty && !busy && !conflict && !!status?.data_writable;
  const currentInfo = useMemo(
    () => configs.find((item) => item.filename === selected),
    [configs, selected],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('paopaodns-theme', theme);
  }, [theme]);

  const handleFailure = (err: unknown) => {
    setError(err instanceof Error ? err.message : '操作失败，请重试。');
    if (err instanceof ConfigError && err.status === 401) {
      if (!getStoredToken()) setError('');
      setNeedsAuth(true);
    }
  };

  const showFile = (file: FileContent) => {
    setSelected(file.filename);
    setBaseline(file);
    setContent(file.content);
    setConfigs(items => items.map(item => item.filename === file.filename ? { ...item, exists: file.exists } : item));
    setNotice('');
    setConflict(false);
    setDisk(null);
  };

  const loadWorkspace = async () => {
    setLoading(true);
    setError('');
    try {
      const [nextStatus, nextConfigs] = await Promise.all([getStatus(), getConfigs()]);
      setStatus(nextStatus);
      setConfigs(nextConfigs);
      setNeedsAuth(false);
      // Reauthentication must not discard an unsaved draft or its original revision.
      if (!baseline) showFile(await readConfig(selected));
    } catch (err) {
      handleFailure(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void loadWorkspace(), 0);
    return () => window.clearTimeout(timer);
    // The selected file is loaded explicitly when switching to avoid reloading status twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty || conflict) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, conflict]);

  const openFile = async (filename: string, compare = false) => {
    if (busy) return;
    if (!compare && (dirty || conflict) && !window.confirm('读取成功后将放弃当前未保存的修改，确定继续吗？')) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const file = await readConfig(filename);
      if (compare) setDisk(file);
      else showFile(file);
    } catch (err) {
      handleFailure(err);
    } finally {
      setLoading(false);
    }
  };

  const save = async () => {
    if (!canSave || !baseline) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await writeConfig(selected, content, baseline.revision);
      showFile({ ...result, content });
      setNotice(`${FILE_LABELS[selected]}已保存。${effectLabel(result)}`);
    } catch (err) {
      if (err instanceof ConfigError && err.status === 409) setConflict(true);
      handleFailure(err);
    } finally {
      setSaving(false);
    }
  };

  const connect = () => {
    if (busy || !tokenInput.trim()) return;
    setToken(tokenInput.trim());
    void loadWorkspace();
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><FileCode2 size={21} /></div>
          <div>
            <strong>PaoPaoDNS Config</strong>
            <span>轻量配置编辑器 · v0.2.1</span>
          </div>
        </div>
        <div className="topbar-actions">
          {status && (
            <span className={`connection ${status.data_writable ? 'ok' : 'bad'}`}>
              <CircleDot size={14} />
              {status.data_writable ? '/data 可写' : '/data 只读'}
            </span>
          )}
          <a className="icon-button" href="https://github.com/kkkgo/PaoPaoDNS" target="_blank" rel="noreferrer" title="PaoPaoDNS 上游">
            <ExternalLink size={18} />
          </a>
          <button className="icon-button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="切换主题">
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      {loading && !status && !needsAuth ? (
        <main className="auth-wrap">
          <div className="loading"><LoaderCircle className="spin" size={23} />正在连接配置目录</div>
        </main>
      ) : needsAuth ? (
        <main className="auth-wrap">
          <section className="auth-card">
            <div className="auth-icon"><KeyRound size={24} /></div>
            <h1>连接配置目录</h1>
            <p>输入部署 WebUI 时设置的 WEB_UI_TOKEN。访问令牌保存在当前浏览器。</p>
            <input
              aria-label="访问令牌"
              type="password"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') connect(); }}
              placeholder="WEB_UI_TOKEN"
              autoFocus
            />
            <button className="primary-button" onClick={connect} disabled={busy || !tokenInput.trim()}>连接</button>
            {error && <div role="alert" className="message error"><AlertCircle size={16} />{error}</div>}
          </section>
        </main>
      ) : !status ? (
        <main className="auth-wrap">
          <section className="auth-card"><h1>连接配置目录失败</h1>
            <p role="alert">{error}</p>
            <button className="primary-button" onClick={() => void loadWorkspace()}>重新连接</button>
          </section>
        </main>
      ) : (
        <main className="workspace">
          <aside className="file-sidebar">
            <div className="sidebar-title"><FolderOpen size={17} />配置文件</div>
            {GROUPS.map((group) => (
              <section className="file-group" key={group.label}>
                <h2>{group.label}</h2>
                {group.files.map((filename) => {
                  const info = configs.find((item) => item.filename === filename);
                  return (
                    <button
                      key={filename}
                      className={`file-item ${selected === filename ? 'active' : ''}`}
                      aria-current={selected === filename ? 'page' : undefined}
                      disabled={busy}
                      onClick={() => { if (filename !== selected || !baseline) void openFile(filename); }}
                    >
                      <span className={`file-dot ${info?.exists ? 'exists' : ''}`} />
                      <span>
                        <strong>{FILE_LABELS[filename]}</strong>
                        <small>{filename}</small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  );
                })}
              </section>
            ))}
          </aside>

          <section className="editor-panel">
            <div className="editor-header">
              <div>
                <div className="eyebrow">{selected}</div>
                <h1>{FILE_LABELS[selected]}</h1>
                <p>{effectLabel(currentInfo)}</p>
              </div>
              <div className="editor-actions">
                <button className="secondary-button" onClick={() => void openFile(selected)} disabled={busy}>
                  <RefreshCw size={16} />重新读取
                </button>
                <button className="primary-button" onClick={() => void save()} title="保存（Ctrl / ⌘ + S）" disabled={!canSave}>
                  {saving ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}
                  {saving ? '保存中' : '保存'}
                </button>
              </div>
            </div>

            <div className={`effect-note ${currentInfo?.requires_restart ? 'warn' : ''}`}>
              <Check size={16} />
              <span>{!status.data_writable ? '配置目录只读，可查看和复制内容。'
                : !baseline ? '读取成功后即可编辑。'
                : currentInfo?.exists ? <>保存前校验格式，旧内容备份至 <code>{selected}.bak</code>。</>
                  : '文件尚未创建，首次保存时创建。'}</span>
            </div>

            {error && <div role="alert" className="message error"><AlertCircle size={16} />{error}</div>}
            {notice && <div role="status" className="message success"><Check size={16} />{notice}</div>}

            {conflict && <section className="conflict" aria-label="版本冲突">
              <strong>版本冲突 · 草稿已保留</strong>
              <button className="secondary-button" disabled={busy} onClick={() => void openFile(selected, true)}>
                {disk ? '刷新磁盘版本' : '查看磁盘版本'}
              </button>
              {disk && <>
                <p>{disk.exists ? '当前磁盘内容（只读）' : '磁盘文件已删除'}。请在下方草稿中合并需要保留的内容。</p>
                <pre>{disk.content || '（空）'}</pre>
                <button className="secondary-button" disabled={busy} onClick={() => {
                  setBaseline(disk);
                  setConfigs(items => items.map(item => item.filename === disk.filename ? { ...item, exists: disk.exists } : item));
                  setConflict(false);
                  setDisk(null);
                  setError('');
                  setNotice(content === disk.content ? '内容与磁盘版本一致。' : '已更新比较基准，草稿未写入。请核对后保存。');
                }}>已核对，以此版本为基准保留草稿</button>
              </>}
            </section>}

            <div className="editor-wrap">
              {loading && !baseline ? (
                <div className="loading"><LoaderCircle className="spin" size={23} />正在读取配置</div>
              ) : !baseline ? <p className="loading">未读取到配置，请重新读取或选择其他文件。</p> : (
                <textarea
                  aria-label={`${selected} 内容`}
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  spellCheck={false}
                  readOnly={busy || !status.data_writable}
                  onKeyDown={event => {
                    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                      event.preventDefault();
                      if (!event.repeat) void save();
                    }
                  }}
                />
              )}
            </div>
            <footer className="editor-footer">
              <span>{content.split('\n').length} 行 · {new Blob([content]).size} 字节</span>
              <span className={dirty ? 'dirty' : ''}>{loading ? '正在读取…' : !baseline ? '读取失败' : conflict ? '版本冲突' : dirty ? '有未保存修改' : '无未保存修改'}</span>
            </footer>
          </section>
        </main>
      )}
    </div>
  );
}

export default App;
