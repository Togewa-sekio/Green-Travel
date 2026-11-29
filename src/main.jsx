import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import { monthDays, shiftMonth } from './calendar.js';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Leaf,
  LayoutDashboard,
  Route,
  Trophy,
  ShoppingBag,
  Users,
  Wallet,
  Settings,
  LogOut,
  Plus,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Download,
  Search,
  Check,
  X,
  CalendarDays,
  Flame,
  Heart,
  Trash2,
  ShieldCheck,
  Package,
  CheckCircle2,
  Info,
  LoaderCircle,
  Pencil,
  BookOpen,
  ArrowRight,
  Medal,
  Sprout,
  Footprints,
  Bike,
  BusFront,
  Zap,
  Menu,
  Copy,
  RefreshCw,
} from 'lucide-react';
import './style.css';
import { GrowthPage, ReportModal, ModerationPanel } from './progress.jsx';

const navs = [
  ['dashboard', '我的概览', LayoutDashboard],
  ['trips', '绿色出行', Route],
  ['leaderboard', '减排排行榜', Trophy],
  ['shop', '积分商城', ShoppingBag],
  ['community', '绿行社区', Users],
  ['wallet', '我的积分', Wallet],
  ['growth', '绿色成长', Sprout],
];
const modeIcons = {
  running: Footprints,
  bicycle: Bike,
  bus: BusFront,
  shared_bike: Bike,
  ebike: Zap,
};
const kg = (n) =>
  (n / 1000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const number = (n) => Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const dateLabel = (s) =>
  new Date(s).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const DialogNoticeContext = React.createContext(null);
const imageUrl = (id) => `/images/${id}.jpg`;
function addDay(s, n) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function Avatar({ name = '', size = '', index = 0 }) {
  return <span className={`avatar ${size} color-${index % 5}`}>{name.slice(0, 1)}</span>;
}
function IconButton({ title, children, ...props }) {
  return (
    <button className="icon-btn" title={title} aria-label={title} {...props}>
      {children}
    </button>
  );
}
function Empty({ icon: Icon = Sprout, title = '这里还没有记录', detail = '', children }) {
  return (
    <div className="empty">
      <Icon size={34} />
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  );
}
function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const notice = React.useContext(DialogNoticeContext);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-label={title}
    >
      <header className="modal-head">
        <h2>{title}</h2>
        <IconButton title="关闭" onClick={onClose}>
          <X size={20} />
        </IconButton>
      </header>
      {notice?.type === 'error' && (
        <div className="dialog-error" role="alert">
          <Info size={17} />
          {notice.message}
        </div>
      )}
      {children}
    </dialog>
  );
}
function Busy({ children, busy = false, disabled = false, ...props }) {
  return (
    <button disabled={busy || disabled} aria-busy={busy} {...props}>
      {busy ? <LoaderCircle size={17} className="spin" /> : null}
      {children}
    </button>
  );
}
function Mode({ id, modes }) {
  const Icon = modeIcons[id] || Route;
  return (
    <span className={`mode-icon ${id}`}>
      <Icon size={19} />
      <span>{modes.find((x) => x.id === id)?.name || id}</span>
    </span>
  );
}
function App() {
  const [state, setState] = useState(null),
    [loading, setLoading] = useState(true),
    [startupError, setStartupError] = useState('');
  const [page, setPageState] = useState(location.hash.slice(1) || 'dashboard');
  const [toast, setToast] = useState(null),
    [busy, setBusy] = useState(false),
    [modal, setModal] = useState(null),
    [mobile, setMobile] = useState(false);
  const toastTimer = useRef();
  function notify(message, type = 'success') {
    setToast({ message, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }
  async function refresh() {
    const data = await api('/api/state');
    setState(data);
    return data;
  }
  async function boot() {
    setLoading(true);
    setStartupError('');
    try {
      await refresh();
    } catch (e) {
      if (e.status !== 401) setStartupError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    boot();
    const handler = () => {
      setPageState(location.hash.slice(1) || 'dashboard');
      setMobile(false);
    };
    window.addEventListener('hashchange', handler);
    return () => {
      window.removeEventListener('hashchange', handler);
      clearTimeout(toastTimer.current);
    };
  }, []);
  useEffect(() => {
    const expire = () => {
      setState(null);
      setModal(null);
    };
    window.addEventListener('auth-expired', expire);
    return () => window.removeEventListener('auth-expired', expire);
  }, []);
  useEffect(() => {
    if (modal) setToast(null);
  }, [modal]);
  const go = (p) => {
    location.hash = p;
    setPageState(p);
    setMobile(false);
  };
  async function mutate(url, body, message, close = true) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api(url, body);
      if (url !== '/api/password') {
        try {
          await refresh();
        } catch {
          setModal(null);
          notify('操作已保存，但页面更新失败，请刷新后查看结果', 'error');
          return result;
        }
      }
      if (message) notify(typeof message === 'function' ? message(result) : message);
      if (close) setModal(null);
      return result;
    } catch (e) {
      notify(e.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <div className="boot">
        <Leaf size={40} />
        <LoaderCircle className="spin" />
        <p>正在打开绿行…</p>
      </div>
    );
  if (startupError)
    return (
      <div className="boot">
        <Info />
        <p>{startupError}</p>
        <button className="btn primary" onClick={boot}>
          重新连接
        </button>
      </div>
    );
  if (!state)
    return (
      <>
        <Login
          onLogin={async () => {
            await refresh();
            go('dashboard');
          }}
        />
        {toast && (
          <div role="status" className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        )}
      </>
    );
  const { user } = state;
  const validPages = [
    ...navs.map((n) => n[0]),
    'settings',
    'guide',
    ...(user.role === 'admin' ? ['admin'] : []),
  ];
  const current = validPages.includes(page) ? page : 'dashboard';
  const title = [
    ...navs,
    ['settings', '账户设置'],
    ['guide', '使用指南'],
    ['admin', '运营工作台'],
  ].find((n) => n[0] === current)?.[1];
  const ctx = { state, busy, mutate, setModal, notify, go, api };
  async function logout() {
    try {
      await api('/api/auth/logout', {});
      setState(null);
      setModal(null);
    } catch (e) {
      notify(e.message, 'error');
    }
  }
  return (
    <DialogNoticeContext.Provider value={toast}>
      <div className="app-shell">
        {mobile && <div className="sidebar-mask" onClick={() => setMobile(false)} />}
        <aside className={`sidebar ${mobile ? 'open' : ''}`}>
          <a className="brand" href="#dashboard">
            <span className="brand-symbol">
              <Leaf size={24} />
            </span>
            <span>
              绿行<span className="brand-en">GREEN STEPS</span>
            </span>
          </a>
          <div className="workspace">
            <span className="workspace-icon">
              <Sprout size={17} />
            </span>
            <div>
              我的绿色生活<small>每一程，都是小小的改变</small>
            </div>
            <ChevronRight size={15} />
          </div>
          <span className="nav-label">个人空间</span>
          <nav>
            {navs.map(([id, name, Icon]) => (
              <button
                key={id}
                className={`nav-item ${current === id ? 'active' : ''}`}
                onClick={() => go(id)}
              >
                <Icon size={19} />
                <span>{name}</span>
                {id === 'shop' && <span className="nav-dot" />}
              </button>
            ))}
            {user.role === 'admin' && (
              <button
                className={`nav-item ${current === 'admin' ? 'active' : ''}`}
                onClick={() => go('admin')}
              >
                <ShieldCheck size={19} />
                运营工作台
              </button>
            )}
          </nav>
          <div className="sidebar-bottom">
            <div className="side-impact">
              <Leaf size={20} />
              <span>每一份努力，都有回响</span>
              <strong>
                {kg(user.grams)} <small>kg CO₂e</small>
              </strong>
              <small>你已累计减少的模拟碳排放</small>
            </div>
            <button
              className={`nav-item ${current === 'guide' ? 'active' : ''}`}
              onClick={() => go('guide')}
            >
              <BookOpen size={18} />
              使用指南
            </button>
            <button
              className={`nav-item ${current === 'settings' ? 'active' : ''}`}
              onClick={() => go('settings')}
            >
              <Settings size={18} />
              账户设置
            </button>
            <div className="sidebar-user">
              <Avatar name={user.name} />
              <div>
                <strong>{user.name}</strong>
                <small>{user.role === 'admin' ? '运营管理员' : '绿色出行者'}</small>
              </div>
              <IconButton title="退出登录" onClick={logout}>
                <LogOut size={17} />
              </IconButton>
            </div>
          </div>
        </aside>
        <div className="main-shell">
          <header className="topbar">
            <div className="breadcrumb">
              <IconButton
                title="展开导航"
                onClick={() => setMobile(!mobile)}
                className="icon-btn mobile-menu"
              >
                <Menu size={20} />
              </IconButton>
              <span>个人空间</span>
              <ChevronRight size={14} />
              <strong>{title}</strong>
            </div>
            <div className="topbar-right">
              <span className="local-status">
                <i /> 本地模式
              </span>
              <IconButton
                title="刷新数据"
                disabled={busy}
                onClick={async () => {
                  try {
                    await refresh();
                    notify('数据已刷新');
                  } catch (e) {
                    notify(e.message, 'error');
                  }
                }}
              >
                <RefreshCw size={16} />
              </IconButton>
              <span className="top-points">
                <Leaf size={15} />
                {number(user.points)} 积分
              </span>
              <button className="avatar-button" title="账户设置" onClick={() => go('settings')}>
                <Avatar name={user.name} />
              </button>
            </div>
          </header>
          <main key={current}>
            {current === 'dashboard' && <Dashboard {...ctx} />}
            {current === 'trips' && <Trips {...ctx} />}
            {current === 'leaderboard' && <Leaderboard {...ctx} />}
            {current === 'shop' && <Shop {...ctx} />}
            {current === 'community' && <Community {...ctx} />}
            {current === 'wallet' && <WalletPage {...ctx} />}
            {current === 'growth' && <GrowthPage {...ctx} />}
            {current === 'settings' && <SettingsPage {...ctx} onLogout={() => setState(null)} />}
            {current === 'guide' && <Guide />}
            {current === 'admin' && <Admin {...ctx} />}
            <footer className="page-footer">
              <span>
                <Leaf size={13} /> 绿行 GREEN STEPS
              </span>
              <span>模拟减排数据 · 不作为碳核证或碳交易依据</span>
            </footer>
          </main>
        </div>
        {modal?.type === 'trip' && <TripModal {...ctx} onClose={() => setModal(null)} />}
        {modal?.type === 'redeem' && (
          <RedeemModal {...ctx} product={modal.product} onClose={() => setModal(null)} />
        )}
        {modal?.type === 'product' && (
          <ProductModal {...ctx} product={modal.product} onClose={() => setModal(null)} />
        )}
        {modal?.type === 'report' && (
          <ReportModal {...ctx} notice={toast} post={modal.post} onClose={() => setModal(null)} />
        )}
        {modal?.type === 'confirm' && (
          <Modal title={modal.title} onClose={() => setModal(null)}>
            <div className="modal-body">
              <p>{modal.text}</p>
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => setModal(null)}>
                保留
              </button>
              <Busy busy={busy} className="btn danger" onClick={modal.action}>
                确认{modal.verb || '删除'}
              </Busy>
            </div>
          </Modal>
        )}
        {toast && !modal && (
          <div role="status" className={`toast ${toast.type}`}>
            {toast.type === 'error' ? <Info size={18} /> : <CheckCircle2 size={18} />}
            <span>{toast.message}</span>
            <IconButton title="关闭通知" onClick={() => setToast(null)}>
              <X size={16} />
            </IconButton>
          </div>
        )}
      </div>
    </DialogNoticeContext.Provider>
  );
}
function Login({ onLogin, notify }) {
  const [captcha, setCaptcha] = useState(null),
    [captchaAnswer, setCaptchaAnswer] = useState(''),
    [captchaError, setCaptchaError] = useState(''),
    [captchaLoading, setCaptchaLoading] = useState(false);
  async function loadCaptcha() {
    setCaptchaLoading(true);
    setCaptcha(null);
    setCaptchaAnswer('');
    setCaptchaError('');
    try {
      setCaptcha(await api('/api/auth/captcha'));
    } catch (e) {
      setCaptchaError(e.message);
    } finally {
      setCaptchaLoading(false);
    }
  }
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [demoEnabled, setDemoEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    api('/api/health')
      .then((config) => {
        if (active) setDemoEnabled(config.demoEnabled === true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!register) loadCaptcha();
  }, [register]);
  async function submit(e, demo = false) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = demo
        ? { username: 'demo', password: 'Green2026!' }
        : Object.fromEntries(new FormData(e.currentTarget));
      if (!register || demo) {
        if (!captchaAnswer.trim()) throw new Error('请输入图片验证码');
        body.captcha = captchaAnswer;
      }
      await api(`/api/auth/${register && !demo ? 'register' : 'login'}`, body);
      await onLogin();
    } catch (err) {
      setError(err.message);
      if (!register || demo) await loadCaptcha();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-screen">
      <section className="login-visual">
        <img
          src={imageUrl('photo-1541625602330-2277b4c46182', 1600)}
          alt="骑行者沿着绿色道路前行"
        />
        <div className="login-visual-overlay" />
        <a className="brand light" href="#">
          <span className="brand-symbol">
            <Leaf size={26} />
          </span>
          <span>
            绿行<span className="brand-en">GREEN STEPS</span>
          </span>
        </a>
        <div className="login-quote">
          <span className="eyebrow">A LITTLE GREENER, EVERY DAY</span>
          <h1>
            每一次出发，
            <br />
            都让世界绿一点。
          </h1>
          <p>记录你的绿色足迹，让小小的坚持成为可见的改变。</p>
          <div className="login-tag">
            <Leaf size={18} /> 绿色出行 · 积分好礼 · 同行社区
          </div>
        </div>
        <span className="photo-credit">Photo · Unsplash</span>
      </section>
      <section className="login-form-wrap">
        <div className="login-form">
          <span className="eyebrow green">WELCOME TO GREEN STEPS</span>
          <h2>{register ? '开启你的绿色旅程' : '欢迎回来'}</h2>
          <p className="muted">
            {register ? '从今天开始，记录每一份低碳行动。' : '今天，也一起走一段绿色的路。'}
          </p>
          <form onSubmit={submit}>
            {register && (
              <label>
                昵称
                <input
                  name="name"
                  required
                  maxLength={20}
                  placeholder="你的名字"
                  autoComplete="nickname"
                />
              </label>
            )}
            <label>
              账号
              <input
                name="username"
                required
                pattern="[a-zA-Z0-9_]{3,24}"
                title="3 至 24 位字母、数字或下划线"
                placeholder="输入账号"
                autoComplete="username"
              />
            </label>
            <label>
              密码
              <input
                name="password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                pattern={register ? '.*[a-zA-Z].*' : undefined}
                title={register ? '8 至 128 位，必须包含至少一个英文字母' : undefined}
                placeholder={register ? '至少 8 位，须包含英文字母' : '输入密码'}
                autoComplete={register ? 'new-password' : 'current-password'}
              />
            </label>
            {register ? (
              <p className="subtle-note">
                密码为 8 至 128 位，须包含至少一个英文字母。已有账号仍可使用原密码登录。
              </p>
            ) : (
              <div className="captcha-field">
                <label>
                  图片验证码
                  <input
                    name="captcha"
                    aria-label="图片验证码"
                    autoComplete="off"
                    maxLength={5}
                    required
                    value={captchaAnswer}
                    onChange={(e) => setCaptchaAnswer(e.target.value)}
                    placeholder="输入图中 5 位字符，不区分大小写"
                  />
                </label>
                <div className="captcha-row">
                  {captcha ? (
                    <img src={captcha.image} alt="登录图片验证码" width="180" height="56" />
                  ) : (
                    <span className="muted">
                      {captchaLoading ? '正在获取验证码…' : '验证码未加载'}
                    </span>
                  )}
                  <button
                    type="button"
                    className="text-button"
                    onClick={loadCaptcha}
                    disabled={busy || captchaLoading}
                  >
                    换一张
                  </button>
                </div>
                {captchaError && (
                  <p role="alert" className="form-error">
                    {captchaError}
                  </p>
                )}
              </div>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <Busy busy={busy} className="btn primary full">
              {register ? '创建账户' : '登录'}
              <ArrowRight size={17} />
            </Busy>
          </form>
          <button
            className="text-button auth-switch"
            onClick={() => {
              setRegister(!register);
              setError('');
            }}
          >
            {register ? '已有账号？返回登录' : '还没有账号？注册账户'}
          </button>
          {demoEnabled && (
            <>
              <div className="divider">
                <span>或先体验一下</span>
              </div>
              <Busy
                busy={busy}
                className="btn full"
                onClick={(e) =>
                  register
                    ? (setRegister(false), setError('请填写图片验证码后进入演示账户'))
                    : submit(e, true)
                }
              >
                <Sprout size={17} />
                进入演示账户
              </Busy>
              <p className="login-note">
                演示账号 demo / Green2026!
                <br />
                管理员 admin / Green2026! · 仅限本机实验
              </p>
            </>
          )}
        </div>
        <small className="login-foot">绿行 · 让低碳生活触手可及</small>
      </section>
    </div>
  );
}
function PageHead({ eyebrow, title, description, children }) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <span className="eyebrow green">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      <div className="heading-actions">{children}</div>
    </div>
  );
}
function Stats({ items }) {
  return (
    <div className="stats-grid">
      {items.map(({ label, value, unit, note, icon: Icon, tone = 'green' }) => (
        <div className="stat" key={label}>
          <div className="stat-top">
            <span>{label}</span>
            <span className={`stat-icon ${tone}`}>
              <Icon size={19} />
            </span>
          </div>
          <div className="stat-number">
            {value}
            <small>{unit}</small>
          </div>
          <div className="stat-note">{note}</div>
        </div>
      ))}
    </div>
  );
}
function TripTable({ trips, modes, limit }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>出行方式</th>
            <th>出行时间</th>
            <th>里程</th>
            <th>碳减排量</th>
            <th className="align-right">获得积分</th>
          </tr>
        </thead>
        <tbody>
          {trips.slice(0, limit ?? trips.length).map((t) => (
            <tr key={t.id}>
              <td>
                <Mode id={t.mode} modes={modes} />
              </td>
              <td className="muted">
                <div>{t.date}</div>
                <small className="trip-period">
                  {t.started_at && t.ended_at
                    ? `${t.started_at.slice(11)} - ${t.ended_at.slice(0, 10) !== t.date ? `${t.ended_at.slice(5, 10)} ` : ''}${t.ended_at.slice(11)}`
                    : '时间未记录'}
                </small>
              </td>
              <td>
                {number(t.km)} <span className="muted">km</span>
              </td>
              <td>
                <strong className="green-text">{kg(t.grams)}</strong>{' '}
                <span className="muted">kg</span>
              </td>
              <td className="align-right">
                <span className="points-positive">+{t.points}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!trips.length && (
        <Empty icon={Route} title="还没有出行记录" detail="下一段绿色旅程，从今天开始。" />
      )}
    </div>
  );
}
function Dashboard({ state, busy, mutate, setModal, go }) {
  const { user, trips, today, checkins, modes } = state;
  const [range, setRange] = useState(7);
  const totalKm = trips.reduce((s, t) => s + t.km, 0);
  const todayGrams = trips.filter((t) => t.date === today).reduce((s, t) => s + t.grams, 0);
  const chart = Array.from({ length: range }, (_, i) => {
    const date = addDay(today, i - range + 1);
    return {
      date: date.slice(5).replace('-', '/'),
      减排量:
        Math.round(trips.filter((t) => t.date === date).reduce((s, t) => s + t.grams, 0)) / 1000,
    };
  });
  const checked = checkins.includes(today);
  const activeDays = new Set(trips.map((t) => t.date));
  let streak = 0;
  let cursor = activeDays.has(today) ? today : addDay(today, -1);
  while (activeDays.has(cursor)) {
    streak++;
    cursor = addDay(cursor, -1);
  }
  return (
    <>
      <PageHead
        eyebrow="YOUR GREEN JOURNEY"
        title={`${user.name}，今天也要绿意满满`}
        description={`${today.replaceAll('-', ' / ')} · 每一次绿色出行，都值得被记录。`}
      >
        <button className="btn primary" onClick={() => setModal({ type: 'trip' })}>
          <Plus size={18} />
          记录出行
        </button>
      </PageHead>
      <section className="journey-banner">
        <img src={imageUrl('photo-1541625602330-2277b4c46182', 1600)} alt="户外绿色骑行" />
        <div className="banner-shade" />
        <div className="banner-copy">
          <span className="banner-label">
            <span /> SMALL STEPS, REAL CHANGE
          </span>
          <h2>
            把日常的路，
            <br />
            走成更好的未来。
          </h2>
          <p>低碳不必远行，美好就在下一程。</p>
          <button className="banner-link" onClick={() => go('leaderboard')}>
            看看大家的绿色足迹 <ArrowUpRight size={17} />
          </button>
        </div>
        <div className="banner-impact">
          <Leaf size={20} />
          <strong>
            {kg(todayGrams)}
            <small>kg CO₂e</small>
          </strong>
          <span>今日已减少碳排放</span>
        </div>
      </section>
      <Stats
        items={[
          {
            label: '累计碳减排',
            value: kg(user.grams),
            unit: 'kg CO₂e',
            note: `已记录 ${trips.length} 次绿色出行`,
            icon: Leaf,
          },
          {
            label: '累计绿色里程',
            value: number(totalKm),
            unit: 'km',
            note: '每一公里，都是一点改变',
            icon: Route,
            tone: 'blue',
          },
          {
            label: '可用积分',
            value: number(user.points),
            unit: '积分',
            note: (
              <button className="inline-link" onClick={() => go('shop')}>
                兑换一份绿色好礼 <ChevronRight size={12} />
              </button>
            ),
            icon: Wallet,
            tone: 'amber',
          },
          {
            label: '连续出行',
            value: streak,
            unit: '天',
            note: '每日有效出行，点亮绿色日历',
            icon: Flame,
            tone: 'coral',
          },
        ]}
      />
      <div className="dashboard-middle">
        <section className="section-panel">
          <div className="section-title">
            <div>
              <h2>减排趋势</h2>
              <p>每一步坚持，都在这里留下痕迹</p>
            </div>
            <div className="segmented">
              {[7, 30].map((n) => (
                <button
                  className={range === n ? 'selected' : ''}
                  key={n}
                  onClick={() => setRange(n)}
                >
                  {n === 7 ? '近 7 天' : '近 30 天'}
                </button>
              ))}
            </div>
          </div>
          <div className="chart-summary">
            <strong>{kg(chart.reduce((s, t) => s + t.减排量 * 1000, 0))}</strong>
            <span>kg CO₂e / 近 {range} 天</span>
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart} margin={{ top: 10, right: 14, left: -22, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#edf1ee" strokeDasharray="3 4" />
                <XAxis
                  dataKey="date"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#8a9690', fontSize: 11 }}
                  minTickGap={28}
                  dy={8}
                />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#8a9690', fontSize: 11 }} />
                <Tooltip
                  formatter={(v) => [`${Number(v).toFixed(3)} kg`, '模拟减排']}
                  contentStyle={{ border: '1px solid #e6ece8', borderRadius: 6, fontSize: 12 }}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="减排量"
                  stroke="#2b8967"
                  strokeWidth={2.5}
                  fill="#e5f3e9"
                  activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <CheckinCalendar
          today={today}
          checkins={checkins}
          checked={checked}
          busy={busy}
          mutate={mutate}
        />
      </div>
      <section className="section-panel recent-panel">
        <div className="section-title">
          <div>
            <h2>最近出行</h2>
            <p>让每一段绿色旅程有迹可循</p>
          </div>
          <button className="text-button" onClick={() => go('trips')}>
            查看全部 <ArrowRight size={15} />
          </button>
        </div>
        <TripTable trips={trips} modes={modes} limit={4} />
      </section>
      <div className="achievement-band">
        <span className="achievement-leaf">
          <Medal size={29} />
        </span>
        <div>
          <h3>{trips.length >= 10 ? '绿色行动派' : '绿色新旅人'}</h3>
          <p>
            {trips.length >= 10
              ? '已完成 10 次绿色出行，继续收集路上的美好。'
              : `距离「绿色行动派」还有 ${Math.max(0, 10 - trips.length)} 次出行。`}
          </p>
        </div>
        <span className="achievement-progress">
          <i style={{ width: `${Math.min(100, trips.length * 10)}%` }} />
        </span>
        <span>{Math.min(10, trips.length)} / 10</span>
      </div>
    </>
  );
}
function CheckinCalendar({ today, checkins, checked, busy, mutate }) {
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  useEffect(() => setMonth(currentMonth), [currentMonth]);
  const count = checkins.filter((date) => date.startsWith(month)).length;
  return (
    <section className="checkin-panel" aria-label="月度签到">
      <div className="checkin-head">
        <span className="stat-icon amber">
          <CalendarDays size={21} />
        </span>
        <span className="tiny-badge">每日小确幸</span>
      </div>
      <h2>{checked ? '今日已签到' : '今天，来打个卡吧'}</h2>
      <p>{checked ? '一点点坚持，也是一种力量。' : '签到领 2 积分，给坚持一点奖励。'}</p>
      <div className="calendar-month">
        <IconButton title="上个月" onClick={() => setMonth(shiftMonth(month, -1))}>
          <ChevronLeft size={16} />
        </IconButton>
        <h3 aria-live="polite">
          {month.slice(0, 4)} 年 {Number(month.slice(5))} 月
        </h3>
        <IconButton
          title="下个月"
          disabled={month >= currentMonth}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronRight size={16} />
        </IconButton>
      </div>
      <div className="month-calendar" aria-label={`${month} 签到日历`}>
        {['一', '二', '三', '四', '五', '六', '日'].map((d) => (
          <span key={d} className="calendar-weekday">
            {d}
          </span>
        ))}
        {monthDays(month).map((date, i) =>
          date ? (
            <span
              key={date}
              className={`calendar-day ${checkins.includes(date) ? 'hit' : ''} ${date === today ? 'today' : ''} ${date > today ? 'future' : ''}`}
              aria-label={`${date}${checkins.includes(date) ? ' 已签到' : date > today ? ' 未到日期' : ' 未签到'}`}
              aria-current={date === today ? 'date' : undefined}
              title={`${date}${checkins.includes(date) ? ' 已签到' : ' 未签到'}`}
            >
              {Number(date.slice(-2))}
              {checkins.includes(date) && <Check size={9} aria-hidden="true" />}
            </span>
          ) : (
            <span key={`empty-${i}`} className="calendar-blank" aria-hidden="true" />
          ),
        )}
      </div>
      <div className="calendar-summary">
        <span>
          本月已签到 <strong>{count}</strong> 天
        </span>
        {month !== currentMonth && (
          <button className="text-button" onClick={() => setMonth(currentMonth)}>
            回到本月
          </button>
        )}
      </div>
      <Busy
        busy={busy}
        disabled={checked}
        className="btn primary full"
        onClick={() => mutate('/api/checkin', {}, '签到成功，获得 2 积分')}
      >
        {!busy && (checked ? <CheckCircle2 size={17} /> : <Plus size={17} />)}
        {checked ? '已领取今日积分' : '签到领积分'}
      </Busy>
      <span className="checkin-foot">仅当天可签到 · 签到与出行全勤分别计算</span>
    </section>
  );
}
function Trips({ state, setModal }) {
  const [filter, setFilter] = useState('all'),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(1);
  const filtered = state.trips.filter(
    (t) =>
      (filter === 'all' || t.mode === filter) &&
      `${t.date} ${state.modes.find((m) => m.id === t.mode)?.name}`.includes(query),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  return (
    <>
      <PageHead
        eyebrow="LOW-CARBON TRAVEL"
        title="每一程，都有绿色回响"
        description="记录真实出行，让减排和积分看得见。"
      >
        <a className="btn" href="/api/export">
          <Download size={17} />
          导出记录
        </a>
        <button className="btn primary" onClick={() => setModal({ type: 'trip' })}>
          <Plus size={17} />
          记录出行
        </button>
      </PageHead>
      <Stats
        items={[
          {
            label: '出行次数',
            value: state.trips.length,
            unit: '次',
            note: '累计有效提交',
            icon: Route,
          },
          {
            label: '累计里程',
            value: number(state.trips.reduce((s, t) => s + t.km, 0)),
            unit: 'km',
            note: '选择绿色的每一公里',
            icon: Bike,
            tone: 'blue',
          },
          {
            label: '累计减排',
            value: kg(state.user.grams),
            unit: 'kg CO₂e',
            note: '相对燃油小汽车的模拟值',
            icon: Leaf,
          },
          {
            label: '出行获得积分',
            value: number(state.trips.reduce((s, t) => s + t.points, 0)),
            unit: '积分',
            note: '不含签到与全勤奖励',
            icon: Wallet,
            tone: 'amber',
          },
        ]}
      />
      <section className="section-panel">
        <div className="filter-bar">
          <div className="input-icon">
            <Search size={17} />
            <input
              aria-label="搜索出行记录"
              placeholder="搜索日期或出行方式"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="筛选出行方式"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">全部出行方式</option>
            {state.modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <TripTable trips={filtered.slice((page - 1) * 10, page * 10)} modes={state.modes} />
        <div className="pagination">
          <span>共 {filtered.length} 条记录</span>
          <div>
            <button className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <span>
              {page} / {pages}
            </span>
            <button
              className="btn small"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </button>
          </div>
        </div>
      </section>
      <p className="subtle-note">
        <Info size={15} />
        支持补录过去 7
        天的出行；不同时段的往返可分别记录，重复或重叠时段不可提交。出行积分按出发日期计算，每日上限
        1,000。
      </p>
    </>
  );
}
function TripModal({ state, busy, mutate, onClose }) {
  const [mode, setMode] = useState('ebike'),
    [km, setKm] = useState(''),
    [startedAt, setStartedAt] = useState(''),
    [endedAt, setEndedAt] = useState('');
  const grams = Math.round(Number(km) * (180 - state.modes.find((m) => m.id === mode).factor));
  async function submit(e) {
    e.preventDefault();
    await mutate(
      '/api/trips',
      { mode, km: Number(km), startedAt, endedAt },
      (r) =>
        `出行已记录：减排 ${kg(r.grams)} kg，获得 ${r.points} 积分${r.capped ? '（已触及当日积分上限）' : ''}`,
    );
  }
  return (
    <Modal title="记录绿色出行" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          <label>出行方式</label>
          <div className="mode-options">
            {state.modes.map((m) => {
              const Icon = modeIcons[m.id];
              return (
                <button
                  key={m.id}
                  type="button"
                  className={mode === m.id ? 'chosen' : ''}
                  onClick={() => setMode(m.id)}
                >
                  <Icon size={22} />
                  {m.name}
                </button>
              );
            })}
          </div>
          <label>
            出行里程（km）
            <input
              type="number"
              name="km"
              min="0.01"
              max="200"
              step="0.01"
              required
              value={km}
              onChange={(e) => setKm(e.target.value)}
              placeholder="例如 5.00"
              autoFocus
            />
          </label>
          <div className="form-grid trip-time-fields">
            <label>
              出发时间（北京时间）
              <input
                type="datetime-local"
                required
                step="60"
                min={`${addDay(state.today, -7)}T00:00`}
                max={`${state.today}T23:59`}
                value={startedAt}
                onChange={(e) => setStartedAt(e.target.value)}
              />
            </label>
            <label>
              结束时间（北京时间）
              <input
                type="datetime-local"
                required
                step="60"
                min={startedAt || `${addDay(state.today, -7)}T00:00`}
                max={`${state.today}T23:59`}
                value={endedAt}
                onChange={(e) => setEndedAt(e.target.value)}
              />
            </label>
          </div>
          <div className="estimate">
            <span>
              <Leaf size={19} />
              本次预计减排
              <strong>
                {kg(Math.max(0, grams))} <small>kg CO₂e</small>
              </strong>
            </span>
            <span>
              预计获得
              <strong>
                +{Math.max(0, Math.floor(grams / 10))} <small>积分</small>
              </strong>
            </span>
          </div>
          <p className="subtle-note">
            支持跨午夜出行，积分与全勤按出发日期归属。以上为客户端估算，最终由服务器复算；请如实填写，不含实际行程核验。
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <Busy busy={busy} className="btn primary">
            <Check size={17} />
            确认提交
          </Busy>
        </div>
      </form>
    </Modal>
  );
}
function Leaderboard({ state, notify, mutate, busy }) {
  const [period, setPeriod] = useState('week'),
    [data, setData] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    api(`/api/leaderboard?period=${period}`)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [period, state.user.grams, state.user.rankingEnabled]);
  const my = data?.mine;
  return (
    <>
      <PageHead
        eyebrow="GREENER TOGETHER"
        title="和同行者，一起向绿而行"
        description="不比速度，比一比为地球留下的改变。"
      >
        {state.user.role === 'user' && (
          <div className="ranking-choice">
            <Busy
              busy={busy}
              className={`btn ${state.user.rankingEnabled ? '' : 'primary'}`}
              aria-pressed={state.user.rankingEnabled}
              onClick={() =>
                mutate(
                  '/api/ranking-preference',
                  { enabled: !state.user.rankingEnabled },
                  state.user.rankingEnabled
                    ? '已退出公开排名，出行与积分继续保留'
                    : '已参与公开排名',
                  false,
                )
              }
            >
              {state.user.rankingEnabled ? '退出排行榜' : '参与排行榜'}
            </Busy>
            <small className="muted">
              {state.user.rankingEnabled ? '当前参与公开排名' : '当前不参与公开排名'}
            </small>
          </div>
        )}
      </PageHead>
      <div className="leaderboard-toolbar">
        <div className="segmented">
          {[
            ['week', '本周'],
            ['month', '本月'],
            ['all', '总榜'],
          ].map(([id, label]) => (
            <button
              key={id}
              className={period === id ? 'selected' : ''}
              onClick={() => setPeriod(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="muted">北京时间 · 按模拟碳减排量排序</span>
      </div>
      {error ? (
        <Empty title={error} />
      ) : !data ? (
        <div className="loading-panel">
          <LoaderCircle className="spin" />
        </div>
      ) : (
        <>
          <div className="rank-summary">
            <div>
              <span className="stat-icon amber">
                <Trophy size={23} />
              </span>
              <div>
                <h2>我的绿色排名</h2>
                <p>
                  {my
                    ? `本期减排 ${kg(my.grams)} kg CO₂e`
                    : state.user.role === 'admin'
                      ? '管理员不参与用户排名'
                      : '你已退出公开排名，出行和积分不受影响'}
                </p>
              </div>
            </div>
            <strong>{my ? `# ${my.rank}` : '—'}</strong>
            <span className="rank-summary-note">
              {my?.grams > 0 ? '每一份坚持，都在发光' : '记录出行，开启你的绿色足迹'}
            </span>
          </div>
          <section className="section-panel">
            <div className="section-title">
              <h2>{period === 'week' ? '本周' : period === 'month' ? '本月' : '累计'}减排榜</h2>
              <span className="muted">前 100 名 · 减排量相同则并列</span>
            </div>
            <div className="table-wrap">
              <table className="rank-table">
                <thead>
                  <tr>
                    <th>排名</th>
                    <th>绿色同行者</th>
                    <th className="align-right">碳减排量</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => (
                    <tr key={i} className={r.isMe ? 'my-row' : ''}>
                      <td>
                        <span className={`rank-number rank-${r.rank}`}>
                          {r.rank <= 3 ? <Medal size={23} /> : r.rank}
                          {r.rank <= 3 && <small>{r.rank}</small>}
                        </span>
                      </td>
                      <td>
                        <div className="person-cell">
                          <Avatar name={r.name} index={i} />
                          <strong>{r.name}</strong>
                          {r.isMe && <span className="tiny-badge">我</span>}
                        </div>
                      </td>
                      <td className="align-right">
                        <strong className="green-text">{kg(r.grams)}</strong>{' '}
                        <span className="muted">kg CO₂e</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <p className="subtle-note">
            <ShieldCheck size={15} />
            排名基于手动填报的模拟数据，仅用于实验和日常激励，不代表经核证的实际减排成绩。
          </p>
        </>
      )}
    </>
  );
}
function Shop({ state, setModal, busy, mutate, notify }) {
  const [tab, setTab] = useState('products'),
    [category, setCategory] = useState('全部'),
    [search, setSearch] = useState('');
  const products = state.products.filter(
    (p) => p.active && (category === '全部' || p.category === category) && p.name.includes(search),
  );
  return (
    <>
      <PageHead
        eyebrow="GOOD THINGS, GREENER CHOICES"
        title="把绿色行动，兑换成小美好"
        description="用每一程积累的积分，奖励认真生活的自己。"
      >
        <div className="balance-chip">
          <Wallet size={20} />
          <div>
            <span>当前可用积分</span>
            <strong>{number(state.user.points)}</strong>
          </div>
        </div>
      </PageHead>
      <div className="tabs">
        <button className={tab === 'products' ? 'active' : ''} onClick={() => setTab('products')}>
          绿色好物
        </button>
        <button className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}>
          我的兑换 <span>{state.orders.length}</span>
        </button>
      </div>
      {tab === 'products' ? (
        <>
          <div className="shop-toolbar">
            <div className="chips">
              {['全部', '生活好物', '学习办公', '出行装备'].map((c) => (
                <button
                  key={c}
                  className={c === category ? 'selected' : ''}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="input-icon">
              <Search size={16} />
              <input
                aria-label="搜索商品"
                placeholder="搜索绿色好物"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="product-grid">
            {products.map((p) => (
              <article className="product" key={p.id}>
                <div className="product-photo">
                  <img src={imageUrl(p.image, 700)} alt={p.name} loading="lazy" />
                  <span className="product-category">{p.category}</span>
                  {!p.stock && <span className="sold-out">暂时售罄</span>}
                </div>
                <div className="product-body">
                  <h3>{p.name}</h3>
                  <p>{p.description}</p>
                  <div className="product-meta">
                    <strong>
                      {number(p.price)}
                      <small>积分</small>
                    </strong>
                    <span>库存 {p.stock}</span>
                  </div>
                  <button
                    className="btn full"
                    disabled={!p.stock || state.user.points < p.price}
                    onClick={() => setModal({ type: 'redeem', product: p })}
                  >
                    {!p.stock ? '已售罄' : state.user.points < p.price ? '积分不足' : '立即兑换'}
                    {p.stock > 0 && state.user.points >= p.price && <ArrowUpRight size={16} />}
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!products.length && <Empty icon={ShoppingBag} title="没有找到相应商品" />}
        </>
      ) : (
        <section className="section-panel">
          <div className="section-title">
            <h2>兑换记录</h2>
            <span className="muted">实物领取由本机运营人员核销</span>
          </div>
          {!state.orders.length ? (
            <Empty icon={Package} title="还没有兑换记录" detail="第一份绿色好礼，正在等你。" />
          ) : (
            <div className="order-list">
              {state.orders.map((o) => (
                <div className="order-row" key={o.id}>
                  <span className="order-icon">
                    <Package size={23} />
                  </span>
                  <div className="order-main">
                    <strong>
                      {o.name} <span className="muted">× {o.quantity}</span>
                    </strong>
                    <small>
                      订单 #{o.id} · {dateLabel(o.created)}
                    </small>
                    {o.status === 'completed' && (
                      <small>
                        {o.verified_at
                          ? `核销时间：${dateLabel(o.verified_at)} · 操作人 #${o.verified_by}`
                          : '旧订单未记录核销人及时间'}
                      </small>
                    )}
                    {o.status === 'pending' && (
                      <span className="order-code">
                        核销码 {o.code}
                        <IconButton
                          title="复制核销码"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(o.code);
                              notify('核销码已复制');
                            } catch {
                              notify('复制失败，请手动选择核销码', 'error');
                            }
                          }}
                        >
                          <Copy size={13} />
                        </IconButton>
                      </span>
                    )}
                  </div>
                  <strong>{number(o.price * o.quantity)} 积分</strong>
                  <span className={`status ${o.status}`}>
                    {{ pending: '待核销', completed: '已核销', cancelled: '已取消' }[o.status]}
                  </span>
                  {o.status === 'pending' && (
                    <button
                      className="text-button danger-text"
                      disabled={busy}
                      onClick={() =>
                        setModal({
                          type: 'confirm',
                          title: '取消兑换订单',
                          text: '取消后将退回全部积分，并恢复商品库存。',
                          verb: '取消',
                          action: () =>
                            mutate(`/api/orders/${o.id}/cancel`, {}, '订单已取消，积分已退回'),
                        })
                      }
                    >
                      取消订单
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
function RedeemModal({ state, product: p, busy, mutate, onClose }) {
  const [quantity, setQuantity] = useState(1);
  const cost = p.price * quantity;
  const max = Math.min(p.stock, 20, Math.floor(state.user.points / p.price));
  return (
    <Modal title="确认兑换" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutate(
            '/api/orders',
            { productId: p.id, quantity, version: p.version },
            '兑换成功，可在「我的兑换」查看核销码',
          );
        }}
      >
        <div className="modal-body">
          <div className="redeem-product">
            <img src={imageUrl(p.image, 300)} alt={p.name} />
            <div>
              <h3>{p.name}</h3>
              <p>{p.price} 积分 / 件</p>
              <small>库存 {p.stock} 件</small>
            </div>
          </div>
          <label>
            兑换数量
            <input
              aria-label="兑换数量"
              type="number"
              min={1}
              max={max}
              step={1}
              required
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
          </label>
          <div className="redeem-summary">
            <span>
              本次扣除<strong>{number(cost)} 积分</strong>
            </span>
            <span>
              兑换后余额<strong>{number(state.user.points - cost)} 积分</strong>
            </span>
          </div>
          <p className="subtle-note">
            待核销订单可取消，积分将原路退回。商品以运营人员实际发放为准。
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            再想想
          </button>
          <Busy busy={busy} disabled={max < 1 || cost > state.user.points} className="btn primary">
            确认兑换
          </Busy>
        </div>
      </form>
    </Modal>
  );
}
function Community({ state, busy, mutate, setModal }) {
  const [content, setContent] = useState(''),
    [filter, setFilter] = useState('all');
  async function publish(e) {
    e.preventDefault();
    const r = await mutate('/api/posts', { content }, '动态已发布', false);
    if (r) setContent('');
  }
  const posts = state.posts.filter((p) => filter === 'all' || p.user_id === state.user.id);
  return (
    <>
      <PageHead
        eyebrow="LIFE IS BETTER TOGETHER"
        title="分享日常，遇见绿色同频"
        description="一段骑行、一处风景、一点坚持，都是值得分享的生活。"
      />
      <div className="community-layout">
        <div>
          <section className="section-panel compose">
            <form onSubmit={publish}>
              <div className="compose-top">
                <Avatar name={state.user.name} />
                <textarea
                  aria-label="动态内容"
                  placeholder="今天的绿色生活，有什么想分享？"
                  required
                  maxLength={500}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>
              <div className="compose-bottom">
                <span>{content.length} / 500</span>
                <Busy busy={busy} disabled={!content.trim()} className="btn primary small">
                  <Plus size={16} />
                  发布动态
                </Busy>
              </div>
            </form>
          </section>
          <div className="tabs">
            <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
              最新动态
            </button>
            <button className={filter === 'mine' ? 'active' : ''} onClick={() => setFilter('mine')}>
              我的分享
            </button>
          </div>
          <div className="post-list">
            {posts.map((p, i) => (
              <article className="post" key={p.id}>
                <div className="post-header">
                  <Avatar name={p.name} index={i} />
                  <div>
                    <strong>{p.name}</strong>
                    <small>{dateLabel(p.created)}</small>
                  </div>
                  {(p.user_id === state.user.id || state.user.role === 'admin') && (
                    <IconButton
                      title="删除动态"
                      disabled={busy}
                      onClick={() =>
                        setModal({
                          type: 'confirm',
                          title: '删除这条动态？',
                          text: '删除后无法恢复，相关点赞也会被移除。',
                          action: () => mutate(`/api/posts/${p.id}/delete`, {}, '动态已删除'),
                        })
                      }
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  )}
                </div>
                <p className="post-content">{p.content}</p>
                <div className="post-actions">
                  <button
                    disabled={busy}
                    className={`like-button ${p.liked ? 'liked' : ''}`}
                    onClick={() =>
                      mutate(`/api/posts/${p.id}/like`, { liked: !p.liked }, null, false)
                    }
                  >
                    <Heart size={17} fill={p.liked ? 'currentColor' : 'none'} />
                    {p.likes || '赞'}
                  </button>
                  {p.user_id !== state.user.id && (
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => setModal({ type: 'report', post: p })}
                    >
                      举报
                    </button>
                  )}
                  <span>
                    <Leaf size={13} />
                    低碳生活，从分享开始
                  </span>
                </div>
              </article>
            ))}
            {!posts.length && (
              <Empty icon={Users} title="这里还很安静" detail="写下你的第一条绿色日常吧。" />
            )}
          </div>
        </div>
        <aside className="community-aside">
          <div className="community-photo">
            <img src={imageUrl('photo-1441974231531-c6227db76b6e', 700)} alt="阳光照进绿色森林" />
            <span>
              小小行动，
              <br />
              也能汇成一片绿。
            </span>
          </div>
          <h3>
            <Sprout size={18} />
            社区公约
          </h3>
          <p>真实分享，友善交流。保护个人隐私，不发布广告、恶意或违法内容。</p>
          <p>分享和点赞不产生积分。管理员可移除不当动态。</p>
          <section className="my-reports">
            <h3>我的举报</h3>
            {!state.reports?.length && <p>暂无举报记录。</p>}
            {state.reports?.map((r) => (
              <div key={r.id}>
                <strong>
                  动态 #{r.post_id} ·{' '}
                  {
                    {
                      pending: '待审核',
                      dismissed: '未发现违规',
                      removed: '已移除',
                      unavailable: '动态已不存在',
                    }[r.status]
                  }
                </strong>
                {r.review_note && <p>{r.review_note}</p>}
              </div>
            ))}
          </section>
        </aside>
      </div>
    </>
  );
}
function WalletPage({ state, busy, mutate }) {
  const [filter, setFilter] = useState('all');
  const earned = state.ledger.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0);
  const spent = -state.ledger.filter((l) => l.kind === 'redeem').reduce((s, l) => s + l.amount, 0);
  const rows = state.ledger.filter(
    (l) => filter === 'all' || (filter === 'in' ? l.amount >= 0 : l.amount < 0),
  );
  return (
    <>
      <PageHead
        eyebrow="SMALL ACTIONS, WORTHWHILE REWARDS"
        title="你的每一份努力，都有积分"
        description="积分来源清清楚楚，绿色奖励明明白白。"
      />
      <Stats
        items={[
          {
            label: '当前可用积分',
            value: number(state.user.points),
            unit: '积分',
            note: '可用于兑换商城好物',
            icon: Wallet,
          },
          {
            label: '累计到账',
            value: number(earned),
            unit: '积分',
            note: '含退款返还',
            icon: Plus,
            tone: 'blue',
          },
          {
            label: '累计兑换支出',
            value: number(spent),
            unit: '积分',
            note: '含已取消订单原始支出',
            icon: ShoppingBag,
            tone: 'amber',
          },
          {
            label: '累计签到',
            value: state.checkins.length,
            unit: '天',
            note: '每日签到奖励 2 积分',
            icon: CalendarDays,
            tone: 'coral',
          },
        ]}
      />
      <div className="reward-grid">
        {state.attendance.map((p) => (
          <section className="attendance-reward" key={p.kind}>
            <span className="stat-icon amber">
              <Medal size={22} />
            </span>
            <div>
              <h3>
                {p.kind === 'weekly' ? '周出行全勤' : '月出行全勤'} · +{p.reward} 积分
              </h3>
              <p>
                {p.start} 至 {p.end}
              </p>
              <small>
                有效出行 {p.count} / {p.days} 天 · 补录窗口已关闭
              </small>
            </div>
            <Busy
              busy={busy}
              disabled={!p.eligible || p.claimed}
              className="btn small"
              onClick={() => mutate('/api/rewards', { kind: p.kind }, '全勤奖励已到账')}
            >
              {p.claimed ? '已领取' : p.eligible ? '领取奖励' : '未达成'}
            </Busy>
          </section>
        ))}
      </div>
      <section className="section-panel">
        <div className="section-title">
          <h2>积分流水</h2>
          <div className="segmented">
            {[
              ['all', '全部'],
              ['in', '收入'],
              ['out', '支出'],
            ].map(([id, label]) => (
              <button
                key={id}
                className={filter === id ? 'selected' : ''}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>积分事项</th>
                <th>发生时间</th>
                <th>变动积分</th>
                <th className="align-right">变动后余额</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id}>
                  <td>{l.label}</td>
                  <td className="muted">{dateLabel(l.created)}</td>
                  <td>
                    <strong className={l.amount >= 0 ? 'green-text' : 'danger-text'}>
                      {l.amount >= 0 ? '+' : ''}
                      {l.amount}
                    </strong>
                  </td>
                  <td className="align-right">{number(l.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <Empty icon={Wallet} title="暂无积分流水" />}
        </div>
      </section>
    </>
  );
}
function SettingsPage({ state, busy, mutate, onLogout }) {
  const [name, setName] = useState(state.user.name),
    [gender, setGender] = useState(state.user.gender);
  return (
    <>
      <PageHead
        eyebrow="YOUR ACCOUNT"
        title="账户设置"
        description="照顾好个人资料，也照顾好账户安全。"
      />
      <div className="settings-layout">
        <section className="section-panel">
          <div className="section-title">
            <h2>个人资料</h2>
            <Avatar name={name} />
          </div>
          <form
            className="settings-form"
            onSubmit={(e) => {
              e.preventDefault();
              mutate('/api/profile', { name, gender }, '个人资料已更新');
            }}
          >
            <label>
              账号
              <input value={state.user.username} disabled />
            </label>
            <label>
              昵称
              <input
                required
                maxLength={20}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              性别
              <select value={gender} onChange={(e) => setGender(e.target.value)}>
                {['未设置', '男', '女', '其他'].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
            <Busy busy={busy} className="btn primary">
              保存资料
            </Busy>
          </form>
        </section>
        <section className="section-panel">
          <div className="section-title">
            <h2>修改密码</h2>
            <ShieldCheck size={20} />
          </div>
          <form
            className="settings-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const b = Object.fromEntries(new FormData(form));
              if (b.password !== b.confirm) {
                form.elements.confirm.setCustomValidity('两次输入的密码不一致');
                form.reportValidity();
                return;
              }
              const r = await mutate(
                '/api/password',
                { current: b.current, password: b.password },
                '密码已修改，请重新登录',
              );
              if (r) onLogout();
            }}
          >
            <label>
              当前密码
              <input
                name="current"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="current-password"
              />
            </label>
            <label>
              新密码
              <input
                name="password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                pattern=".*[a-zA-Z].*"
                title="新密码须包含至少一个英文字母"
                autoComplete="new-password"
              />
            </label>
            <label>
              确认新密码
              <input
                name="confirm"
                type="password"
                required
                minLength={8}
                maxLength={128}
                onChange={(e) => e.target.setCustomValidity('')}
                autoComplete="new-password"
              />
            </label>
            <Busy busy={busy} className="btn">
              更新密码并重新登录
            </Busy>
          </form>
        </section>
      </div>
    </>
  );
}
function Guide() {
  return (
    <>
      <PageHead
        eyebrow="START YOUR GREEN JOURNEY"
        title="从第一程开始，慢慢变绿"
        description="绿行使用指南与实验计分口径"
      />
      <div className="guide-content">
        <section>
          <h2>01 / 记录绿色出行</h2>
          <p>
            点击「记录出行」，选择方式、填写实际里程、出发时间和结束时间（北京时间）。支持跑步 /
            步行、自行车、公交车、共享单车和共享电动自行车；可补录过去 7 天。单次里程 0.01–200
            km，最多两位小数。
          </p>
        </section>
        <section>
          <h2>02 / 减排与积分怎么算</h2>
          <p>
            以燃油小汽车 0.180 kg CO₂e / km 为对照，公交车系数为 0.080、共享电动自行车为
            0.015，其余方式暂按 0。减排量 = 里程 ×（对照系数 − 出行系数），四舍五入到 0.001 kg。每
            0.01 kg 获得 1 积分，向下取整；出行积分每日最多 1,000 分。
          </p>
          <div className="guide-example">共享电动自行车 5 km → 0.825 kg CO₂e → 82 积分</div>
          <p>
            参数为课程实验模拟值，并非经核证的减排系数；手动填报暂不接入 GPS
            或运营商行程验证。同一账号下，相同起止时段视为重复；与已记录时段重叠的出行不可提交，即使修改方式或里程也不例外。相邻时段可以衔接。历史记录的时间未采集，不参与时段校验；请勿重复补报。跨午夜出行全部归属出发日期，不拆分积分或全勤天数。
          </p>
        </section>
        <section>
          <h2>03 / 签到与全勤</h2>
          <p>
            每日签到获得 2
            积分。出行全勤要求对应周期每天至少有一次有效出行，签到不代替出行。周一至周日全勤奖励 20
            积分，整月全勤奖励 100 积分。周期结束并经过 7
            天补录窗口后，在「我的积分」领取最近一期可结算奖励。
          </p>
        </section>
        <section>
          <h2>04 / 兑换与领取</h2>
          <p>
            在商城选择商品，确认数量后兑换。库存与积分会同时扣减，订单核销码在「我的兑换」查看；管理员输入核销码确认领取。待核销时可取消订单，退还积分并恢复库存；已核销订单不可取消。
          </p>
        </section>
        <section>
          <h2>05 / 排行榜与社区</h2>
          <p>
            排行榜按北京时间划分本周、本月和累计排行，减排量相同则并列。社区支持公开文字动态、点赞和删除本人动态，不提供私信。演示账户中的历史记录均为示例数据，注册新账户后从零开始。
          </p>
        </section>
        <section>
          <h2>06 / 本地数据与账户安全</h2>
          <p>
            所有业务数据保存在服务器的 data/green-travel.sqlite 文件，密码使用加盐哈希保存。CSV
            导出只包含你的出行记录，不是完整备份；完整备份请先停止服务器，再复制 data
            文件夹。本软件仅用于本机课程实验，公开部署前需补充 HTTPS、运营审核和反作弊机制。
          </p>
        </section>
      </div>
    </>
  );
}
function Admin({ state, busy, mutate, setModal, notify }) {
  const [overview, setOverview] = useState(null),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [exporting, setExporting] = useState(false);
  async function exportUsers() {
    if (exporting) return;
    setExporting(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/admin/users/export', {
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || '导出失败，请重试');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `green-travel-users-${state.today}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      notify('用户数据表已生成，请妥善保管，不要上传公开仓库');
    } catch (error) {
      notify(
        controller.signal.aborted
          ? '导出超时，请稍后重试'
          : error.message || '无法连接服务器，请稍后重试',
        'error',
      );
    } finally {
      clearTimeout(timeout);
      setExporting(false);
    }
  }
  useEffect(() => {
    let active = true;
    api('/api/admin/overview')
      .then((d) => {
        if (active) setOverview(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [state]);
  return (
    <>
      <PageHead eyebrow="OPERATIONS" title="运营工作台" description="维护商品库存，核销兑换订单。">
        <Busy className="btn" busy={exporting} onClick={exportUsers}>
          <Download size={17} />
          导出用户数据
        </Busy>
        <button className="btn primary" onClick={() => setModal({ type: 'product' })}>
          <Plus size={17} />
          添加商品
        </button>
      </PageHead>
      {error && <p className="form-error">{error}</p>}
      <ModerationPanel api={api} state={state} busy={busy} mutate={mutate} />
      {overview && (
        <Stats
          items={[
            {
              label: '注册用户',
              value: overview.stats.users,
              unit: '人',
              note: '不含管理员',
              icon: Users,
            },
            {
              label: '绿色出行',
              value: overview.stats.trips,
              unit: '次',
              note: '全平台累计有效提交',
              icon: Route,
              tone: 'blue',
            },
            {
              label: '平台累计减排',
              value: kg(overview.stats.grams),
              unit: 'kg CO₂e',
              note: '模拟计算值',
              icon: Leaf,
            },
            {
              label: '待核销订单',
              value: overview.stats.pending,
              unit: '笔',
              note: '等待线下领取',
              icon: Package,
              tone: 'amber',
            },
          ]}
        />
      )}
      <section className="section-panel verify-panel">
        <div>
          <h2>兑换核销</h2>
          <p className="muted">核对领取人后，输入订单核销码</p>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await mutate('/api/admin/verify', { code }, (r) => `已核销：${r.name}`);
            if (r) setCode('');
          }}
        >
          <input
            aria-label="订单核销码"
            placeholder="输入 16 位核销码"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={32}
            required
          />
          <Busy busy={busy} className="btn primary">
            <CheckCircle2 size={16} />
            确认核销
          </Busy>
        </form>
      </section>
      <section className="section-panel">
        <div className="section-title">
          <h2>商品与库存</h2>
          <span className="muted">价格调整不影响历史订单</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>商品名称</th>
                <th>兑换积分</th>
                <th>可用库存</th>
                <th>状态</th>
                <th className="align-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {state.products.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.price}</td>
                  <td>{p.stock}</td>
                  <td>
                    <span className={`status ${p.active ? 'completed' : 'cancelled'}`}>
                      {p.active ? '已上架' : '已下架'}
                    </span>
                  </td>
                  <td className="align-right">
                    <button
                      className="text-button"
                      onClick={() => setModal({ type: 'product', product: p })}
                    >
                      <Pencil size={15} />
                      编辑
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {overview && (
        <section className="section-panel recent-panel">
          <div className="section-title">
            <h2>最近兑换订单</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>订单</th>
                  <th>领取人</th>
                  <th>商品</th>
                  <th>核销码</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {overview.orders.map((o) => (
                  <tr key={o.id}>
                    <td>#{o.id}</td>
                    <td>{o.customer}</td>
                    <td>
                      {o.name} × {o.quantity}
                    </td>
                    <td className="mono">{o.code}</td>
                    <td>
                      {{ pending: '待核销', completed: '已核销', cancelled: '已取消' }[o.status]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!overview.orders.length && <Empty icon={Package} title="暂无兑换订单" />}
          </div>
        </section>
      )}
    </>
  );
}
function ProductModal({ product: p, busy, mutate, onClose }) {
  const [form, setForm] = useState(
    p
      ? {
          name: p.name,
          description: p.description,
          price: p.price,
          stock: p.stock,
          category: p.category,
          image: p.image,
          active: !!p.active,
          version: p.version,
        }
      : {
          name: '',
          description: '',
          price: 60,
          stock: 10,
          category: '生活好物',
          image: 'photo-1602143407151-7111542de6e8',
          active: true,
        },
  );
  const set = (k, v) => setForm({ ...form, [k]: v });
  return (
    <Modal title={p ? '编辑商品' : '添加商品'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutate(p ? `/api/admin/products/${p.id}` : '/api/admin/products', form, '商品已保存');
        }}
      >
        <div className="modal-body">
          <label>
            商品名称
            <input
              required
              maxLength={40}
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
            />
          </label>
          <label>
            商品描述
            <input
              maxLength={120}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </label>
          <div className="form-grid">
            <label>
              所需积分
              <input
                type="number"
                min={1}
                max={100000}
                step={1}
                required
                value={form.price}
                onChange={(e) => set('price', Number(e.target.value))}
              />
            </label>
            <label>
              库存数量
              <input
                type="number"
                min={0}
                max={100000}
                step={1}
                required
                value={form.stock}
                onChange={(e) => set('stock', Number(e.target.value))}
              />
            </label>
          </div>
          <div className="form-grid">
            <label>
              商品分类
              <select value={form.category} onChange={(e) => set('category', e.target.value)}>
                {['生活好物', '学习办公', '出行装备'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              商品图片
              <select value={form.image} onChange={(e) => set('image', e.target.value)}>
                <option value="photo-1602143407151-7111542de6e8">水杯</option>
                <option value="photo-1531346878377-a5be20888e57">笔记本</option>
                <option value="photo-1590874103328-eac38a683ce7">随行包</option>
                <option value="photo-1576435728678-68d0fbf94e91">骑行</option>
              </select>
            </label>
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => set('active', e.target.checked)}
            />
            上架销售
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <Busy busy={busy} className="btn primary">
            保存商品
          </Busy>
        </div>
      </form>
    </Modal>
  );
}
class ErrorBoundary extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(error) {
    console.error(error);
  }
  render() {
    return this.state.error ? (
      <div className="boot">
        <Info />
        <h2>页面出现问题</h2>
        <p>业务数据仍保存在本地，请刷新页面重试。</p>
        <button className="btn primary" onClick={() => location.reload()}>
          刷新页面
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
