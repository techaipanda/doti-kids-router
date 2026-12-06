'use strict';

(function () {
  var SURF_OPTS = [0, 15, 30, 45, 60, 75, 90, 120, 240, 1440];
  var LIMIT_OPTS = [15, 30, 45, 60, 75, 90, 120, 240, 1440];
  var DAILY_OPTS = [0, 30, 60, 90, 120, 180, 240, 480, 720, 960];
  var OPEN_DURATIONS = [15, 30, 45, 60, 90, 120, 240, 360];
  var TPLS = {
    preschool: { name: '学龄前', surfMin: 30, limitMin: 75, dailyMaxMin: 60, sleep: [['20:00', '07:00'], ['21:00', '08:00']] },
    lower:     { name: '小学低年级', surfMin: 30, limitMin: 60, dailyMaxMin: 90, sleep: [['21:00', '07:00'], ['22:00', '08:00']] },
    upper:     { name: '小学高年级', surfMin: 30, limitMin: 45, dailyMaxMin: 120, sleep: [['21:30', '07:00'], ['22:30', '08:00']] },
    teen:      { name: '初中及以上', surfMin: 45, limitMin: 30, dailyMaxMin: 180, sleep: [['22:30', '06:30'], ['23:30', '07:30']] },
    onDemand:  { name: '随用随开', surfMin: 0, limitMin: 1440, dailyMaxMin: 0, sleep: null }
  };
  var CATS = [
    { id: 'game', label: '屏蔽游戏网站与平台' },
    { id: 'short-video-live', label: '屏蔽短视频与直播（含 B站/抖音/快手）' },
    { id: 'movie-tv-vod', label: '屏蔽影视与点播站' }
  ];
  var DOM_BUNDLES = [
    { id: 'bili', label: '+ B站全套域名', domains: ['bilibili.com', 'bilivideo.com', 'bilivideo.cn', 'hdslb.com', 'biliapi.net', 'biliapi.com', 'b23.tv', 'acg.tv'] },
    { id: 'dy', label: '+ 抖音全套域名', domains: ['douyin.com', 'iesdouyin.com', 'amemv.com', 'douyinvod.com', 'douyincdn.com', 'douyinpic.com', 'douyinstatic.com'] },
    { id: 'xhs', label: '+ 小红书域名', domains: ['xiaohongshu.com', 'xhscdn.com', 'xhslink.com'] }
  ];
  var PERIOD_MAP = {
    smartOpen: ['智能开放中', 'b-ok'],
    smartLimit: ['智能限速中', 'b-warn'],
    fixedOpen: ['固定开放时段', 'b-ok'],
    fixedLimit: ['固定限速时段', 'b-warn'],
    tempOpen: ['临时开放中', 'b-brand'],
    allOpen: ['今日全天开放', 'b-ok'],
    allLimit: ['今日一直限速', 'b-danger'],
    quotaDone: ['今日额度已用完', 'b-danger'],
    wifiOff: ['孩子 WiFi 已关闭', 'b-gray']
  };
  var DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
  var DEV_ICON = { tv: '📺', phone: '📱', pc: '💻', other: '🔌' };

  var S = {
    hello: null,
    snap: null,
    block: null,
    nets: [],
    snapClientMs: 0,
    speed: null,
    usage: null,
    usageDate: '',
    history: [],
    diag: null,
    tab: 'overview',
    ruleKey: 'k1',
    usageKey: 'k1',
    draft: null,
    draftRouterName: '',
    draftCustom: [],
    draftDirty: false,
    authErr: '',
    timeSynced: false,
    setupRestore: null,
    wifiPending: {},
    pollTimer: null,
    tickTimer: null
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function toast(msg, isErr) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 2800);
  }
  function fmtDurMin(m) {
    m = +m || 0;
    if (m === 0) return '不开放（始终限速）';
    if (m === 1440) return '不限轮换（全天开放）';
    if (m < 60) return m + ' 分钟';
    var h = Math.floor(m / 60), r = m % 60;
    return h + ' 小时' + (r ? ' ' + r + ' 分' : '');
  }
  function fmtDailyMin(m) {
    m = +m || 0;
    if (m === 0) return '不设每日上限';
    return fmtDurMin(m);
  }
  function fmtSecClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s);
  }
  function fmtBytes(b) {
    b = +b || 0;
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
    return (b / 1073741824).toFixed(2) + ' GB';
  }
  function fmtRate(bps) {
    bps = Math.max(0, +bps || 0);
    if (bps < 1024) return bps + ' B/s';
    if (bps < 1048576) return (bps / 1024).toFixed(1) + ' KB/s';
    return (bps / 1048576).toFixed(2) + ' MB/s';
  }
  function fmtHm(ts) {
    if (!ts) return '—';
    var d = new Date(ts * 1000), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function todayStr() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function kidIp(key) {
    for (var i = 0; i < S.nets.length; i++) if (S.nets[i].key === key) return S.nets[i].ip;
    return '';
  }
  function kidStatusLink(ip, text, cls) {
    if (!ip) return '';
    var u = 'http://' + ip + ':8899/';
    return '<a class="ext-link' + (cls ? ' ' + cls : '') + '" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' +
      esc(text || ('http://' + ip + ':8899')) + ' <span aria-hidden="true">↗</span></a>';
  }

  function api(ep, opts) {
    opts = opts || {};
    var url = '/doti/' + ep;
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: {}
    };
    if (opts.body !== undefined) {
      init.method = opts.method || 'POST';
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(url, init).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: 'BAD_JSON', msg: '路由器响应异常' }; }).then(function (j) {
        if (r.status === 401 && ep !== 'login') {
          S.authErr = j.msg || '登录已失效，请重新输入管理密码';
          if (S.hello) S.hello.loggedIn = false;
          stopLoops();
          render();
        }
        return j;
      });
    });
  }

  function syncClock() {
    if (S.timeSynced) return;
    S.timeSynced = true;
    api('time', { body: { now: Math.floor(Date.now() / 1000) } }).catch(function () {});
  }

  function mergeSnap(diff) {
    if (!diff) return;
    if (!S.snap) S.snap = { tags: {}, networks: [], settings: { networks: [], block: { custom: [] } }, wifi: { kids: [] }, parents: [] };
    ['router', 'networks', 'settings', 'wifi', 'parents'].forEach(function (k) {
      if (diff[k] !== undefined) S.snap[k] = diff[k];
    });
    if (diff.tags) S.snap.tags = diff.tags;
    S.snap.at = diff.at || Math.floor(Date.now() / 1000);
    S.snapClientMs = Date.now();
    if (!S.draftDirty) initDraftFromSnap();
  }

  function initDraftFromSnap() {
    var st = S.snap && S.snap.settings;
    if (!st || !st.networks || !st.networks.length) return;
    var found = null;
    for (var i = 0; i < st.networks.length; i++) if (st.networks[i].key === S.ruleKey) found = st.networks[i];
    if (!found) { found = st.networks[0]; S.ruleKey = found.key; }
    S.draft = JSON.parse(JSON.stringify(found));
    S.draftRouterName = st.routerName || '';
    S.draftCustom = JSON.parse(JSON.stringify((st.block && st.block.custom) || []));
    S.draftDirty = false;
  }

  function fetchSnapshot(full) {
    var q = !full && S.snap && S.snap.tags ? '?have=' + encodeURIComponent(JSON.stringify(S.snap.tags)) : '';
    return api('snapshot' + q).then(function (r) {
      if (!r || !r.ok) return;
      if (r.block) S.block = r.block;
      if (Array.isArray(r.nets)) S.nets = r.nets;
      mergeSnap(r.snapshot);
    });
  }

  function fetchUsage(date) {
    var q = date ? '?date=' + encodeURIComponent(date) : '';
    return api('usage' + q).then(function (r) {
      if (r && r.ok) {
        S.usage = r;
        S.usageDate = r.date || date || todayStr();
      }
    });
  }

  function fetchHistory() {
    return api('history').then(function (r) {
      if (r && r.ok && Array.isArray(r.days)) S.history = r.days;
    });
  }

  function fetchSpeed() {
    return api('speed').then(function (r) {
      if (r && r.ok) S.speed = r;
    });
  }

  function fetchDiag() {
    return api('diag').then(function (r) {
      if (r && r.ok) S.diag = r;
    });
  }

  function startLoops() {
    stopLoops();
    S.pollTimer = setInterval(function () {
      if (!S.hello || !S.hello.loggedIn) return;
      fetchSnapshot(false).then(function () {
        if (S.tab === 'overview') renderMainBody();
        else if (S.tab === 'rules' && !S.draftDirty) renderMainBody();
      });
      if (S.tab === 'usage') {
        Promise.all([fetchSpeed(), S.usageDate === todayStr() || !S.usageDate ? fetchUsage('') : Promise.resolve()]).then(function () {
          renderMainBody();
        });
      }
    }, 5000);
    S.tickTimer = setInterval(function () {
      if (!S.hello || !S.hello.loggedIn || S.tab !== 'overview') return;
      updateLiveCountdowns();
    }, 1000);
  }

  function stopLoops() {
    if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
    if (S.tickTimer) { clearInterval(S.tickTimer); S.tickTimer = null; }
    S.wifiPending = {};
  }

  function liveRemain(n) {
    var elapsed = S.snapClientMs ? Math.max(0, Math.floor((Date.now() - S.snapClientMs) / 1000)) : 0;
    if (n.period === 'smartOpen' && !n.want) return n.remainSec || 0;
    if (n.next && S.snap && S.snap.at) return Math.max(0, n.next - (S.snap.at + elapsed));
    return Math.max(0, (n.remainSec || 0) - elapsed);
  }

  function updateLiveCountdowns() {
    var nets = (S.snap && S.snap.networks) || [];
    nets.forEach(function (n) {
      var el = $('#cd-' + n.key);
      if (!el) return;
      if (n.period === 'wifiOff' || n.period === 'allLimit' || n.period === 'quotaDone' || n.period === 'allOpen' || n.surfMin === 0) return;
      if (n.period === 'smartOpen' && n.surfMin === 1440) return;
      el.textContent = fmtSecClock(liveRemain(n));
    });
  }

  function boot() {
    api('hello').then(function (r) {
      if (!r || !r.ok) {
        $('#app').innerHTML = '<div class="auth-wrap"><div class="card auth-card"><div class="alert alert-danger">' + esc((r && r.msg) || '无法连接路由器接口，请确认手机与路由器在同一局域网。') + '</div><button class="btn btn-primary btn-block" data-act="retry-boot">重试连接</button></div></div>';
        return;
      }
      S.hello = r;
      if (r.loggedIn) enterLoggedIn();
      else render();
    }).catch(function () {
      $('#app').innerHTML = '<div class="auth-wrap"><div class="card auth-card"><div class="alert alert-danger">连接失败，请确认访问地址处于家庭局域网内。</div><button class="btn btn-primary btn-block" data-act="retry-boot">重试</button></div></div>';
    });
  }

  function enterLoggedIn() {
    syncClock();
    Promise.all([fetchSnapshot(true), fetchSpeed(), fetchUsage(''), fetchHistory()]).then(function () {
      startLoops();
      render();
    });
  }

  function closeModal() {
    var mr = $('#modal-root');
    if (mr) mr.innerHTML = '';
  }
  function openModal(title, bodyHtml) {
    var mr = $('#modal-root');
    if (!mr) return;
    mr.innerHTML = '<div class="modal-mask" data-act="modal-mask"><div class="modal-box">' +
      '<div class="card-h"><div class="card-title">' + esc(title) + '</div>' +
      '<button class="btn btn-sm btn-ghost" data-act="close-modal">关闭</button></div>' +
      bodyHtml + '</div></div>';
  }

  // ---------- 渲染登录 / 引导 / 密码重置 ----------
  function renderAuthScreen() {
    var h = S.hello;
    if (!h.claimed) {
      var defNames = { k1: '大宝的网络', k2: '二宝的网络', k3: '三娃的网络' };
      var rows = (h.kidNets || ['k1', 'k2', 'k3']).map(function (k, idx) {
        var checked = idx === 0 ? ' checked' : '';
        return '<div class="setup-net">' +
          '<label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer">' +
          '<input type="checkbox" class="su-on" data-k="' + esc(k) + '"' + checked + '> 启用孩子网络 ' + (idx + 1) + '（Kids-' + esc(h.code) + '-0' + (idx + 1) + '）</label>' +
          '<div class="grid-2" style="margin-top:8px">' +
          '<div><label class="small muted">孩子/网络昵称</label><input class="input su-name" data-k="' + esc(k) + '" maxlength="10" value="' + esc(defNames[k] || k) + '"></div>' +
          '<div><label class="small muted">年龄模式</label><select class="select su-tpl" data-k="' + esc(k) + '">' +
          Object.keys(TPLS).map(function (tk) { return '<option value="' + tk + '"' + (tk === 'lower' ? ' selected' : '') + '>' + esc(TPLS[tk].name) + '</option>'; }).join('') +
          '</select></div></div>' +
          '<div class="grid-2" style="margin-top:8px">' +
          '<div><label class="small muted">孩子 WiFi 名称（可改）</label><input class="input su-ssid" data-k="' + esc(k) + '" maxlength="32" value="Kids-' + esc(h.code) + '-0' + (idx + 1) + '"></div>' +
          '<div><label class="small muted">WiFi 密码（留空则自动生成）</label><input class="input su-kpw" data-k="' + esc(k) + '" placeholder="8 位以上或留空自动生成"></div>' +
          '</div></div>';
      }).join('');
      return '<div class="auth-wrap"><div class="card auth-card" style="max-width:540px">' +
        '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px"><img src="/icon.svg" class="brand-logo" alt="">' +
        '<div><div style="font-size:19px;font-weight:800">家庭上网守护 · 初次启用</div><div class="small muted">路由器编号 <span class="mono">' + esc(h.code) + '</span> · 纯本地运行</div></div></div>' +
        '<div class="alert alert-ok">手机直连家庭 WiFi 即可本地配置，不经过任何外部服务器。</div>' +
        '<div class="field"><label>设置本控制台登录密码（6 位以上，仅用于家长访问本页）</label><input id="su-pw1" type="password" class="input" placeholder="建议与路由器 root 密码区分开"></div>' +
        '<div class="field"><label>再次确认管理密码</label><input id="su-pw2" type="password" class="input" placeholder="再输入一次"></div>' +
        '<div class="field"><label>选择要启用的孩子网络（孩子手机/平板连这里，后续可随时在总览开启或关闭）</label>' + rows + '</div>' +
        (S.setupRestore ? '<div class="alert alert-ok">已载入本地备份文件（将在初始化后还原您的历史规则与配置） <button class="btn btn-sm" data-act="clear-su-restore">取消</button></div>' : '') +
        '<div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">' +
        '<button class="btn btn-primary btn-block" data-act="do-claim">完成配置并启用守护</button>' +
        '<label class="btn btn-block" style="cursor:pointer">从本地备份文件 (.json) 恢复初始化<input type="file" id="su-restore-file" accept=".json,application/json" style="display:none"></label>' +
        '</div></div></div>';
    }
    if (!h.authSet) {
      return '<div class="auth-wrap"><div class="card auth-card">' +
        '<div class="card-title" style="margin-bottom:10px"><img src="/icon.svg" class="brand-logo" alt=""> 重设控制台密码</div>' +
        '<div class="alert alert-warn">检测到已通过命令行清除管理密码，原有的孩子规则与 WiFi 配置均已保留。请设定新的登录密码：</div>' +
        '<div class="field"><label>新管理密码（6 位以上）</label><input id="rp-pw1" type="password" class="input"></div>' +
        '<div class="field"><label>确认新密码</label><input id="rp-pw2" type="password" class="input"></div>' +
        '<button class="btn btn-primary btn-block" data-act="do-resetpw">保存并进入控制台</button>' +
        '</div></div>';
    }
    return '<div class="auth-wrap"><div class="card auth-card">' +
      '<div style="display:flex;align-items:center;gap:12px;margin-bottom:16px"><img src="/icon.svg" class="brand-logo" alt="">' +
      '<div><div style="font-size:19px;font-weight:800">' + esc(h.name || '家庭上网守护') + '</div><div class="small muted">本地管理控制台 v' + esc(h.version || '') + '</div></div></div>' +
      (S.authErr ? '<div class="alert alert-danger">' + esc(S.authErr) + '</div>' : '') +
      '<form id="login-form">' +
      '<div class="field"><label>家长控制台登录密码</label><input id="lg-pw" type="password" class="input" autocomplete="current-password" placeholder="输入初始化时设置的管理密码"></div>' +
      '<button type="submit" class="btn btn-primary btn-block">登录控制台</button>' +
      '</form>' +
      '<div class="small muted" style="margin-top:12px;text-align:center">如忘记密码，可通过 SSH 连路由器执行 <span class="mono">doti reset-pw</span> 后刷新本页重设。</div>' +
      '</div></div>';
  }

  // ---------- 主应用框架 ----------
  function render() {
    var root = $('#app');
    if (!root) return;
    if (!S.hello || !S.hello.loggedIn) {
      root.innerHTML = renderAuthScreen();
      return;
    }
    var routerName = (S.snap && S.snap.router && S.snap.router.name) || (S.hello && S.hello.name) || '家庭上网守护';
    var ver = (S.snap && S.snap.router && S.snap.router.version) || S.hello.version || '';
    var tabs = [
      { id: 'overview', label: '总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>' },
      { id: 'rules', label: '规则', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>' },
      { id: 'usage', label: '记录', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><rect x="7" y="10" width="3" height="7" rx="1"/><rect x="12" y="6" width="3" height="11" rx="1"/><rect x="17" y="13" width="3" height="4" rx="1"/></svg>' },
      { id: 'system', label: '系统', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.03 1.4 1.1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>' }
    ];
    root.innerHTML =
      '<div class="shell">' +
      '<header class="topbar">' +
        '<div class="topbar-left"><img src="/icon.svg" class="brand-logo" alt="">' +
        '<div><div class="topbar-title">' + esc(routerName) + '</div>' +
        '<div class="topbar-sub">本地版 v' + esc(ver) + ' · ' + ((S.snap && S.snap.router && S.snap.router.clockSynced) ? '时间已校对' : '等待校时') + '</div></div></div>' +
        '<div class="topbar-actions">' +
          '<button class="btn btn-sm" data-act="refresh-now">刷新</button>' +
          '<button class="btn btn-sm" data-act="logout">退出</button>' +
        '</div>' +
      '</header>' +
      '<nav class="desk-nav">' + tabs.map(function (t) {
        return '<button class="' + (S.tab === t.id ? 'active' : '') + '" data-act="tab" data-tab="' + t.id + '">' + t.icon + esc(t.label) + '</button>';
      }).join('') + '</nav>' +
      '<main id="main-body" class="page"></main>' +
      '</div>' +
      '<nav class="tabbar">' + tabs.map(function (t) {
        return '<button class="' + (S.tab === t.id ? 'active' : '') + '" data-act="tab" data-tab="' + t.id + '">' + t.icon + '<span>' + esc(t.label) + '</span></button>';
      }).join('') + '</nav>';
    renderMainBody();
  }

  function renderMainBody() {
    var box = $('#main-body');
    if (!box) return;
    if (S.tab === 'overview') box.innerHTML = viewOverview();
    else if (S.tab === 'rules') box.innerHTML = viewRules();
    else if (S.tab === 'usage') box.innerHTML = viewUsage();
    else if (S.tab === 'system') box.innerHTML = viewSystem();
  }

  // ---------- 1. 总览 ----------
  function viewOverview() {
    var nets = (S.snap && S.snap.networks) || [];
    var wifis = (S.snap && S.snap.wifi && S.snap.wifi.kids) || [];
    var wifiByKey = {};
    wifis.forEach(function (w) { wifiByKey[w.key] = w; });

    var activeHtml = '', nowMs = Date.now();
    nets.forEach(function (n) {
      var w = wifiByKey[n.key] || {};
      var liveOn = n.wifiOn !== false && w.on !== false;
      var pend = S.wifiPending[n.key];
      if (pend && (liveOn === pend.on || nowMs >= pend.until)) {
        delete S.wifiPending[n.key];
        pend = null;
      }
      var isOn = pend ? pend.on : liveOn;
      var wifiChanging = !!(pend && liveOn !== pend.on);

      var pinfo = PERIOD_MAP[n.period] || [n.period || '状态未知', 'b-gray'];
      if (wifiChanging) pinfo = pend.on ? ['正在开启 WiFi…', 'b-warn'] : ['正在关闭 WiFi…', 'b-gray'];
      var label = pinfo[0] + (!wifiChanging && n.periodName ? ' · ' + n.periodName : '');
      var mainText = '', subText = '';
      if (wifiChanging) {
        mainText = pend.on ? '正在开启' : '正在关闭';
        subText = '无线配置正在生效（约 5–10 秒）';
      } else if (n.period === 'wifiOff') {
        mainText = 'WiFi 已关闭';
        subText = '需要时可拨动右上角开关开启该孩子热点';
      } else if (n.period === 'smartOpen' && n.surfMin === 1440) {
        mainText = '全天正常网速';
        subText = '未启用轮换限时 · 今天累计在用 ' + (n.usedMinToday || 0) + ' 分钟';
      } else if (n.period === 'smartLimit' && n.surfMin === 0) {
        mainText = '始终限速 (' + (n.limitKbps || 0) + ' kbps)';
        subText = '当前为“随用随开”模式 · 需要使用请点下方“临时开放”';
      } else if (n.period === 'allLimit' || n.period === 'quotaDone') {
        mainText = n.period === 'quotaDone' ? '今天限速到明日 0 点' : '今日全天限速中';
        subText = '限速带宽 ' + (n.limitKbps || 0) + ' kbps · 消息可收发';
      } else if (n.period === 'allOpen') {
        mainText = '今日不限速';
        subText = '直到今晚 24:00 恢复日常自动规则';
      } else {
        mainText = '<span id="cd-' + esc(n.key) + '" class="num">' + fmtSecClock(liveRemain(n)) + '</span>';
        if (n.period === 'smartOpen') subText = n.want ? '孩子正在上网，计时进行中' : '无人使用或仅后台待机，暂不扣时间';
        else if (n.period === 'smartLimit') subText = '休息倒计时结束自动恢复网速（限速 ' + (n.limitKbps || 0) + ' kbps）';
        else if (n.period === 'tempOpen') subText = '家长临时加时剩余时间';
        else subText = '当前固定作息时段剩余';
      }

      var dailyMax = n.dailyMaxMin || 0;
      var used = n.usedMinToday || 0;
      var pct = dailyMax > 0 ? Math.min(100, Math.round(used * 100 / dailyMax)) : 0;
      var spdDown = n.speed ? fmtRate(n.speed.down) : '0 B/s';
      var spdUp = n.speed ? fmtRate(n.speed.up) : '0 B/s';
      var hasPlan = n.plan && n.plan.action;

      activeHtml += '<div class="card">' +
        '<div class="card-h">' +
          '<div><div class="card-title">' + esc(n.name) + ' <span class="badge ' + pinfo[1] + '">' + esc(label) + '</span></div>' +
          '<div class="small muted">WiFi：<span class="mono">' + esc(w.ssid || ('Kids-' + (S.hello && S.hello.code || '') + '-0' + n.key.slice(1))) + '</span></div></div>' +
          '<label class="switch" title="开关该孩子 WiFi"><input type="checkbox" data-act="wifi-toggle" data-k="' + esc(n.key) + '"' + (isOn ? ' checked' : '') + '><span class="slider"></span></label>' +
        '</div>' +
        '<div class="hero-stat">' +
          '<div><div class="hero-time">' + mainText + '</div><div class="hero-sub">' + esc(subText) + '</div></div>' +
          '<div class="speed-box num"><div>↓ ' + esc(spdDown) + '</div><div class="muted">↑ ' + esc(spdUp) + '</div></div>' +
        '</div>' +
        (dailyMax > 0
          ? '<div><div class="small" style="display:flex;justify-content:space-between"><span>今日可用额度</span><span class="num"><b>' + used + '</b> / ' + dailyMax + ' 分钟</span></div>' +
            '<div class="progress-track"><div class="progress-fill' + (pct >= 100 ? ' full' : '') + '" style="width:' + pct + '%"></div></div></div>'
          : '<div class="small muted">今日累计全速用网：<b>' + used + '</b> 分钟（未限制每日总量）</div>') +
        '<div style="margin-top:12px">' +
          '<div class="small muted" style="margin-bottom:6px">临时快速调节（立即生效）</div>' +
          '<div class="chips">' +
            [15, 30, 60, 120].map(function (m) {
              var onBtn = hasPlan && n.plan.action === 'open' && n.plan.minutes === m;
              return '<button class="chip' + (onBtn ? ' active' : '') + '" data-act="today" data-k="' + esc(n.key) + '" data-op="open" data-min="' + m + '">+' + m + ' 分</button>';
            }).join('') +
            '<button class="chip' + (hasPlan && n.plan.action === 'openAll' ? ' ok-active' : '') + '" data-act="today" data-k="' + esc(n.key) + '" data-op="openAll">今天全开</button>' +
            '<button class="chip' + (hasPlan && n.plan.action === 'limitAll' ? ' warn-active' : '') + '" data-act="today" data-k="' + esc(n.key) + '" data-op="limitAll">今天限速</button>' +
            (hasPlan ? '<button class="chip" data-act="today" data-k="' + esc(n.key) + '" data-op="auto">恢复自动规则</button>' : '') +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;padding-top:10px;border-top:1px dashed var(--line);flex-wrap:wrap">' +
          '<button class="btn btn-sm" data-act="open-wifi-modal" data-k="' + esc(n.key) + '">WiFi 密码与改名</button>' +
          '<button class="btn btn-sm" data-act="goto-rules" data-k="' + esc(n.key) + '">修改规则</button>' +
          (kidIp(n.key) ? '<span class="small muted" style="align-self:center;margin-left:auto">孩子状态页：' + kidStatusLink(kidIp(n.key), null, 'mono') + '</span>' : '') +
        '</div>' +
      '</div>';
    });

    if (!activeHtml) {
      activeHtml = '<div class="card"><div class="muted">暂未读取到孩子网络信息，请稍等路由器守护进程完成周期刷新。</div></div>';
    }
    return activeHtml +
      '<div class="card small muted" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
        '<span>💡 建议把本页面加入手机桌面书签或「添加到主屏幕」，以后点一下直接管理孩子网络。</span>' +
        '<span>当前网站屏蔽规则：内置高危拦截 + ' + ((S.block && S.block.n && S.block.n.custom) || 0) + ' 条自定义域名</span>' +
      '</div>';
  }

  // ---------- 2. 规则设置 ----------
  function viewRules() {
    var st = (S.snap && S.snap.settings) || {};
    var nets = st.networks || [];
    if (!S.draft && nets.length) initDraftFromSnap();
    var d = S.draft;
    if (!d) return '<div class="card"><div class="muted">正在加载规则配置…</div></div>';

    var customList = S.draftCustom || [];
    var offList = (d.block && d.block.off) || [];
    var catsOn = (d.block && d.block.categories) || [];
    var wins = d.windows || [];

    var html = '<div class="chips">' + nets.map(function (n) {
      return '<button class="chip' + (n.key === d.key ? ' active' : '') + '" data-act="pick-rule-net" data-k="' + esc(n.key) + '">' + esc(n.name) + '</button>';
    }).join('') + '</div>';

    html += '<div class="card">' +
      '<div class="card-h"><div class="card-title">基础与年龄段模板</div></div>' +
      '<div class="field"><label>网络名称（最多 10 字）</label><input id="r-name" class="input" maxlength="10" value="' + esc(d.name) + '"></div>' +
      '<div class="small muted" style="margin-bottom:6px">一键套用模板（会自动填入轮换和睡眠时段）：</div>' +
      '<div class="chips">' + Object.keys(TPLS).map(function (tk) {
        return '<button class="chip' + (d.template === tk ? ' active' : '') + '" data-act="apply-tpl" data-tpl="' + tk + '">' + esc(TPLS[tk].name) + '</button>';
      }).join('') + '</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-h"><div class="card-title">用一会儿、慢一会儿（自动轮换）</div></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>每次连续可用</label><select id="r-surf" class="select">' +
        SURF_OPTS.map(function (v) { return '<option value="' + v + '"' + (d.surfMin === v ? ' selected' : '') + '>' + esc(fmtDurMin(v)) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>到点自动限速多久</label><select id="r-limit" class="select">' +
        LIMIT_OPTS.map(function (v) { return '<option value="' + v + '"' + (d.limitMin === v ? ' selected' : '') + '>' + esc(fmtDurMin(v)) + '</option>'; }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label>每天全速可用总时长上限</label><select id="r-daily" class="select">' +
      DAILY_OPTS.map(function (v) { return '<option value="' + v + '"' + (d.dailyMaxMin === v ? ' selected' : '') + '>' + esc(fmtDailyMin(v)) + '</option>'; }).join('') +
      '</select><div class="small muted">挂机待机不算时长；只在实际观看视频/游戏/刷网时才计时。</div></div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-h"><div class="card-title">固定作息时段（共 ' + wins.length + ' 条）</div>' +
      '<button class="btn btn-sm btn-primary" data-act="add-win">+ 添加时段</button></div>' +
      '<div class="small muted" style="margin-bottom:10px">如睡觉时间持续限速、网课期间持续不限速；跨夜请直接填如 21:30 到 07:00。</div>' +
      (wins.length ? wins.map(function (w, idx) {
        var dayBtns = DAY_NAMES.map(function (dn, di) {
          var dnum = di + 1;
          var active = (w.days || []).indexOf(dnum) >= 0;
          return '<button class="day-btn' + (active ? ' on' : '') + '" data-act="toggle-win-day" data-idx="' + idx + '" data-day="' + dnum + '">' + dn + '</button>';
        }).join('');
        return '<div class="win-item">' +
          '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
            '<select class="select win-kind" data-idx="' + idx + '" style="width:auto;min-width:120px">' +
              '<option value="limit"' + (w.kind === 'limit' ? ' selected' : '') + '>固定限速</option>' +
              '<option value="open"' + (w.kind === 'open' ? ' selected' : '') + '>固定开放</option>' +
            '</select>' +
            '<input class="input win-name" data-idx="' + idx + '" maxlength="10" placeholder="时段名，如 睡觉" value="' + esc(w.name) + '" style="flex:1;min-width:110px">' +
            '<button class="btn btn-sm btn-danger" data-act="del-win" data-idx="' + idx + '">删除</button>' +
          '</div>' +
          '<div class="grid-2" style="margin-bottom:8px">' +
            '<div><label class="small muted">开始时间</label><input type="time" class="input win-start" data-idx="' + idx + '" value="' + esc(w.start) + '"></div>' +
            '<div><label class="small muted">结束时间</label><input type="time" class="input win-end" data-idx="' + idx + '" value="' + esc(w.end) + '"></div>' +
          '</div>' +
          '<div style="display:flex;gap:5px;flex-wrap:wrap">' + dayBtns + '</div>' +
        '</div>';
      }).join('') : '<div class="small muted">还没有固定作息时段。</div>') +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-h"><div class="card-title">不良网站与娱乐屏蔽</div></div>' +
      '<div class="meta-row"><span>成人 / 赌博 / 诈骗网站屏蔽（始终开启）</span><span class="badge b-ok">已生效</span></div>' +
      '<div class="meta-row"><div><div><b>拦截加密 DNS（DoT / DoH / App HTTPDNS）</b></div><div class="small muted">防止手机私有 DNS、浏览器安全 DNS 及 B站等 App 绕过域名屏蔽（强烈建议开启）</div></div>' +
        '<label class="switch"><input type="checkbox" id="r-nodoh"' + (d.allowDoh !== true ? ' checked' : '') + '><span class="slider"></span></label></div>' +
      CATS.map(function (c) {
        var checked = catsOn.indexOf(c.id) >= 0;
        return '<div class="meta-row"><span>' + esc(c.label) + '</span>' +
          '<label class="switch"><input type="checkbox" class="r-cat" data-cat="' + c.id + '"' + (checked ? ' checked' : '') + '><span class="slider"></span></label></div>';
      }).join('') +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--line)">' +
        '<div class="small" style="font-weight:600;margin-bottom:6px">自定义屏蔽域名（所有孩子网络共用，可在当前孩子页点击域名切换放行）</div>' +
        '<div style="display:flex;gap:8px">' +
          '<input id="r-new-dom" class="input" placeholder="输入主域名，例如 bilibili.com">' +
          '<button class="btn btn-primary" data-act="add-dom" style="flex-shrink:0">添加</button>' +
        '</div>' +
        '<div class="chips" style="margin-top:8px">' + DOM_BUNDLES.map(function (b) {
          return '<button class="chip" data-act="add-bundle" data-bundle="' + b.id + '">' + esc(b.label) + '</button>';
        }).join('') + '</div>' +
        '<div class="small muted" style="margin-top:6px">提示：仅屏蔽主域名 bilibili.com 时，B站 App 仍可能读取图片/视频 CDN（如 hdslb.com / biliapi.net）；可点上方「+ B站全套域名」一并屏蔽。</div>' +
        '<div class="tag-list">' + (customList.length ? customList.map(function (dom) {
          var isOff = offList.indexOf(dom) >= 0;
          return '<span class="dom-tag' + (isOff ? ' off' : '') + '">' +
            '<span data-act="toggle-dom-off" data-dom="' + esc(dom) + '" style="cursor:pointer" title="点击切换该网络是否放行">' + esc(dom) + (isOff ? ' (本娃放行)' : '') + '</span>' +
            '<button class="btn btn-sm btn-ghost" data-act="del-dom" data-dom="' + esc(dom) + '" style="min-height:20px;padding:0 4px">✕</button></span>';
        }).join('') : '<span class="small muted">暂无自定义屏蔽域名</span>') + '</div>' +
      '</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-h"><div class="card-title">限速强度与高级设置</div></div>' +
      '<div class="field"><label>到点限速后的网速</label><select id="r-kbps" class="select">' +
        '<option value="0"' + (d.limitKbps === 0 ? ' selected' : '') + '>0 kbps（彻底断外网）</option>' +
        '<option value="100"' + (d.limitKbps === 100 ? ' selected' : '') + '>100 kbps（极慢 · 可发文字消息，默认推荐）</option>' +
        '<option value="500"' + (d.limitKbps === 500 ? ' selected' : '') + '>500 kbps（较慢 · 可收图/查文字资料）</option>' +
      '</select></div>' +
      '<div class="meta-row"><div><div>家里内网流量也计入时间与限速</div><div class="small muted">默认关闭（打印机/NAS 不受限）；家里有旁路由或代理时可打开</div></div>' +
        '<label class="switch"><input type="checkbox" id="r-lanlimit"' + (d.lanFree === false ? ' checked' : '') + '><span class="slider"></span></label></div>' +
      '<div class="field" style="margin-top:10px;margin-bottom:0"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><label style="margin:0">孩子访问 :8899 状态页显示的内容</label>' +
        kidStatusLink(kidIp(d.key), '在新标签页预览', 'small') +
      '</div><select id="r-kidview" class="select">' +
        '<option value="detail"' + (d.kidView !== 'simple' ? ' selected' : '') + '>详细信息（剩余分钟 + 今日已用 + 规则作息）</option>' +
        '<option value="simple"' + (d.kidView === 'simple' ? ' selected' : '') + '>极简模式（仅显示当前是否开放）</option>' +
      '</select></div>' +
    '</div>';

    if (S.draftDirty) {
      html += '<div class="save-bar">' +
        '<span>规则已调整，别忘记保存</span>' +
        '<div style="display:flex;gap:8px">' +
          '<button class="btn btn-sm" style="background:rgba(255,255,255,.2);color:#fff;border:0" data-act="discard-rules">撤销</button>' +
          '<button class="btn btn-sm" style="background:#fff;color:var(--brand);border:0" data-act="save-rules">保存规则</button>' +
        '</div></div>';
    }
    return html;
  }

  // ---------- 3. 记录与统计 ----------
  function viewUsage() {
    var nets = (S.snap && S.snap.settings && S.snap.settings.networks) || [];
    var curKey = S.usageKey || (nets[0] && nets[0].key) || 'k1';
    var days = S.history || [];
    var curDate = S.usageDate || todayStr();

    var dayObj = (S.usage && S.usage.days && S.usage.days[0]) || { networks: [], events: {} };
    var devicesMeta = (S.usage && S.usage.devices) || {};
    var netUsage = null;
    for (var i = 0; i < (dayObj.networks || []).length; i++) {
      if (dayObj.networks[i].key === curKey) netUsage = dayObj.networks[i];
    }
    var hoursMap = {};
    var sumOpen = 0, sumLimit = 0, sumBytes = 0, devAgg = {};
    ((netUsage && netUsage.hours) || []).forEach(function (h) {
      hoursMap[h.h] = h;
      sumOpen += h.openMin || 0;
      sumLimit += h.limitMin || 0;
      sumBytes += h.bytes || 0;
      (h.devs || []).forEach(function (dv) {
        if (!devAgg[dv.mac]) devAgg[dv.mac] = { mac: dv.mac, openMin: 0, limitMin: 0, down: 0, up: 0 };
        devAgg[dv.mac].openMin += dv.openMin || 0;
        devAgg[dv.mac].limitMin += dv.limitMin || 0;
        devAgg[dv.mac].down += dv.down || 0;
        devAgg[dv.mac].up += dv.up || 0;
      });
    });

    var maxH = 10;
    for (var hh = 0; hh < 24; hh++) {
      var hr = hoursMap[hh];
      if (hr) maxH = Math.max(maxH, (hr.openMin || 0) + (hr.limitMin || 0));
    }
    var barCols = '', barLbls = '';
    for (var hrIdx = 0; hrIdx < 24; hrIdx++) {
      var it = hoursMap[hrIdx] || { openMin: 0, limitMin: 0, bytes: 0 };
      var oh = Math.round((it.openMin || 0) * 100 / maxH);
      var lh = Math.round((it.limitMin || 0) * 100 / maxH);
      barCols += '<div class="bar-col" title="' + hrIdx + '点：开放 ' + (it.openMin || 0) + '分 / 限速 ' + (it.limitMin || 0) + '分 / ' + fmtBytes(it.bytes || 0) + '">' +
        '<div class="bar-lim" style="height:' + lh + '%"></div>' +
        '<div class="bar-open" style="height:' + oh + '%"></div></div>';
      barLbls += '<span>' + (hrIdx % 3 === 0 ? hrIdx : '') + '</span>';
    }

    // 最近 10 分钟网速 SVG 折线
    var speedSvg = '';
    if (curDate === todayStr() && S.speed && Array.isArray(S.speed.networks)) {
      var spNet = null;
      for (var si = 0; si < S.speed.networks.length; si++) if (S.speed.networks[si].key === curKey) spNet = S.speed.networks[si];
      var pts = (spNet && spNet.points) || [];
      if (pts.length > 1) {
        var maxV = 1024;
        pts.forEach(function (p) { if (p[0] > maxV) maxV = p[0]; });
        var w = 360, ht = 84;
        var poly = pts.map(function (p, pi) {
          var x = (pi * w / Math.max(1, pts.length - 1)).toFixed(1);
          var y = (ht - 6 - (p[0] / maxV) * (ht - 14)).toFixed(1);
          return x + ',' + y;
        }).join(' ');
        speedSvg = '<div class="card"><div class="card-h"><div class="card-title">近 10 分钟实时下行趋势</div><span class="small muted num">峰值 ' + esc(fmtRate(maxV)) + '</span></div>' +
          '<svg viewBox="0 0 ' + w + ' ' + ht + '" style="width:100%;height:84px;display:block">' +
          '<polyline fill="none" stroke="var(--brand)" stroke-width="2.2" stroke-linejoin="round" points="' + poly + '"/></svg></div>';
      }
    }

    var devRows = Object.keys(devAgg).map(function (mac) { return devAgg[mac]; }).sort(function (a, b) {
      return (b.openMin + b.limitMin) - (a.openMin + a.limitMin);
    });
    var evList = ((dayObj.events && dayObj.events[curKey]) || []).slice().reverse();

    var dateSel = '<select id="u-date" class="select" style="width:auto">' +
      (days.length ? days : [{ date: curDate, openMin: sumOpen, limitMin: sumLimit }]).map(function (dy) {
        var lbl = dy.date + (dy.date === todayStr() ? '（今天）' : '') + ' · 开放 ' + (dy.openMin || 0) + '分';
        return '<option value="' + esc(dy.date) + '"' + (dy.date === curDate ? ' selected' : '') + '>' + esc(lbl) + '</option>';
      }).join('') + '</select>';

    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
      '<div class="chips">' + nets.map(function (n) {
        return '<button class="chip' + (n.key === curKey ? ' active' : '') + '" data-act="pick-usage-net" data-k="' + esc(n.key) + '">' + esc(n.name) + '</button>';
      }).join('') + '</div>' + dateSel + '</div>' +
      '<div class="card">' +
        '<div class="grid-2">' +
          '<div><div class="small muted">全速使用</div><div class="hero-time num" style="color:var(--ok)">' + sumOpen + ' <span class="small">分钟</span></div></div>' +
          '<div><div class="small muted">限速活跃 / 总流量</div><div class="hero-time num">' + sumLimit + ' <span class="small muted">分 · ' + esc(fmtBytes(sumBytes)) + '</span></div></div>' +
        '</div>' +
        '<div class="chart-box" style="margin-top:14px">' +
          '<div class="small muted" style="display:flex;gap:12px;margin-bottom:4px"><span>🟢 开放用网</span><span>🟡 限速期间</span></div>' +
          '<div class="bars">' + barCols + '</div>' +
          '<div class="bar-lbls">' + barLbls + '</div>' +
        '</div>' +
      '</div>' +
      speedSvg +
      '<div class="card">' +
        '<div class="card-h"><div class="card-title">孩子设备使用统计</div></div>' +
        (devRows.length ? devRows.map(function (dv) {
          var meta = devicesMeta[dv.mac] || {};
          var title = meta.name || meta.host || dv.mac;
          var icon = DEV_ICON[meta.type] || '🔌';
          return '<div class="dev-row">' +
            '<div style="min-width:0">' +
              '<div style="font-weight:700;overflow:hidden;text-overflow:ellipsis">' + icon + ' ' + esc(title) + '</div>' +
              '<div class="small muted mono">' + esc(dv.mac) + (meta.host && meta.name ? ' · ' + esc(meta.host) : '') + '</div>' +
              '<div class="small muted num">全速 ' + dv.openMin + ' 分 · 限速 ' + dv.limitMin + ' 分 · ↓' + esc(fmtBytes(dv.down)) + ' ↑' + esc(fmtBytes(dv.up)) + '</div>' +
            '</div>' +
            '<button class="btn btn-sm" data-act="rename-dev" data-mac="' + esc(dv.mac) + '" data-cur="' + esc(meta.name || '') + '">改名</button>' +
          '</div>';
        }).join('') : '<div class="small muted">这一天该网络还没有用网设备记录。</div>') +
      '</div>' +
      '<div class="card">' +
        '<div class="card-h"><div class="card-title">状态与操作流水（最近 ' + Math.min(evList.length, 40) + ' 条）</div></div>' +
        (evList.length ? evList.slice(0, 40).map(function (e) {
          return '<div class="meta-row"><span class="mono muted">' + esc(fmtHm(e.t)) + '</span><span style="text-align:right">' + esc(describeEvent(e)) + '</span></div>';
        }).join('') : '<div class="small muted">暂无状态变化流水。</div>') +
      '</div>';
  }

  function describeEvent(e) {
    if (e.e === 'b') return e.k ? '守护服务重新启动' : '路由器开机启动';
    if (e.e === 'u') return '孩子开始用网，开始本轮计时' + (e.r ? '（剩余 ' + Math.round(e.r / 60) + ' 分）' : '');
    if (e.e === 'r') return '家长修改了规则设置';
    if (e.e === 'w') return e.o ? '开启了孩子 WiFi' : '关闭了孩子 WiFi';
    if (e.e === 's') {
      if (e.a === 'open') return '临时开放 +' + (e.m || 0) + ' 分钟';
      if (e.a === 'openAll') return '设置今天全天开放';
      if (e.a === 'limitAll') return '设置今天一直限速';
      return '临时调整';
    }
    if (e.e === 'c') return '取消临时调整，恢复自动规则';
    if (e.e === 'x') return '临时开放时间已到';
    if (e.e === 'p') {
      var pm = PERIOD_MAP[e.p];
      return '进入「' + ((pm && pm[0]) || e.p) + (e.n ? ' · ' + e.n : '') + '」';
    }
    return e.e || '状态变化';
  }

  // ---------- 4. 系统与维护 ----------
  function viewSystem() {
    var r = (S.snap && S.snap.router) || {};
    var d = S.diag;
    var hc = (d && d.health) || {};
    var bad = hc.bad || [];
    var checks = [
      ['web', '本地 Web 服务（:8899 / :8900）'],
      ['nft', 'nftables 限速与计数表'],
      ['wdrv', '无线开源驱动（' + (hc.wdrv || 'mac80211') + '）'],
      ['kids', '已启用孩子 WiFi 状态'],
      ['dns', '孩子 DNS 屏蔽进程']
    ];
    return '<div class="card">' +
      '<div class="card-h"><div class="card-title">路由器信息</div></div>' +
      '<div class="field"><label>路由器显示名称</label><div style="display:flex;gap:8px">' +
        '<input id="sys-rname" class="input" maxlength="12" value="' + esc(r.name || '') + '">' +
        '<button class="btn btn-primary" data-act="save-rname" style="flex-shrink:0">保存</button>' +
      '</div></div>' +
      '<div class="meta-row"><span>设备编号</span><span class="mono">' + esc(r.code || '') + '</span></div>' +
      '<div class="meta-row"><span>本地控制台版本</span><span class="mono">v' + esc(r.version || '') + '</span></div>' +
      '<div class="meta-row" style="align-items:flex-start"><span style="flex-shrink:0">孩子查看状态页地址</span><span class="small" style="display:flex;flex-wrap:wrap;gap:6px 12px;justify-content:flex-end">' + (S.nets || []).map(function (n) { return kidStatusLink(n.ip, n.key + ': http://' + n.ip + ':8899', 'mono'); }).join('') + '</span></div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="card-h"><div class="card-title">修改登录密码</div></div>' +
      '<div class="field"><label>当前密码</label><input id="pw-old" type="password" class="input"></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>新密码（6 位以上）</label><input id="pw-n1" type="password" class="input"></div>' +
        '<div class="field"><label>确认新密码</label><input id="pw-n2" type="password" class="input"></div>' +
      '</div>' +
      '<button class="btn btn-primary" data-act="change-pw">更新控制台密码</button>' +
    '</div>' +
    '<div class="card">' +
      '<div class="card-h"><div class="card-title">本地配置备份与恢复</div></div>' +
      '<div class="small muted" style="margin-bottom:10px">所有规则、时段、自定义屏蔽名单、孩子 WiFi 密码与设备别名可导出为一个 JSON 文件保存在本地。</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn" data-act="export-cfg">下载配置备份 (.json)</button>' +
        '<label class="btn" style="cursor:pointer">从备份文件恢复<input type="file" id="sys-restore-file" accept=".json,application/json" style="display:none"></label>' +
      '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="card-h"><div class="card-title">运行健康检查与日志</div><button class="btn btn-sm" data-act="load-diag">读取最新日志</button></div>' +
      (d ? checks.map(function (c) {
        var isBad = bad.indexOf(c[0]) >= 0;
        return '<div class="meta-row"><span>' + esc(c[1]) + '</span><span class="badge ' + (isBad ? 'b-danger' : 'b-ok') + '">' + (isBad ? '异常' : '正常') + '</span></div>';
      }).join('') +
      '<div style="margin-top:10px"><pre class="log-pre">' + esc((d.lines && d.lines.length) ? d.lines.join('\n') : '暂无最近日志记录') + '</pre></div>'
      : '<div class="small muted">点击右上角“读取最新日志”查看路由器守护自检状态与系统输出。</div>') +
    '</div>' +
    '<div class="card">' +
      '<div class="card-h"><div class="card-title" style="color:var(--danger)">重置 / 解除本地初始化</div></div>' +
      '<div class="small muted" style="margin-bottom:10px">将清除当前所有规则、本地历史记录与密码，并关闭孩子 WiFi（不影响您的路由器 OpenWrt 主系统与主 WiFi）。</div>' +
      '<button class="btn btn-danger" data-act="confirm-unbind">重置家庭守护配置</button>' +
    '</div>';
  }

  // ---------- 规则读取表单状态 ----------
  function syncDraftFromDom() {
    if (!S.draft) return;
    var nm = $('#r-name'), sf = $('#r-surf'), lm = $('#r-limit'), dl = $('#r-daily'), kb = $('#r-kbps'), kv = $('#r-kidview'), ll = $('#r-lanlimit'), nd = $('#r-nodoh');
    if (nm) S.draft.name = nm.value;
    if (sf) S.draft.surfMin = +sf.value;
    if (lm) S.draft.limitMin = +lm.value;
    if (dl) S.draft.dailyMaxMin = +dl.value;
    if (kb) S.draft.limitKbps = +kb.value;
    if (kv) S.draft.kidView = kv.value;
    if (ll) S.draft.lanFree = !ll.checked;
    if (nd) S.draft.allowDoh = !nd.checked;
    var cats = [];
    document.querySelectorAll('.r-cat').forEach(function (el) { if (el.checked) cats.push(el.getAttribute('data-cat')); });
    S.draft.block = S.draft.block || { categories: [], off: [] };
    S.draft.block.categories = cats;
    document.querySelectorAll('.win-kind').forEach(function (el) {
      var i = +el.getAttribute('data-idx');
      if (S.draft.windows[i]) S.draft.windows[i].kind = el.value;
    });
    document.querySelectorAll('.win-name').forEach(function (el) {
      var i = +el.getAttribute('data-idx');
      if (S.draft.windows[i]) S.draft.windows[i].name = el.value;
    });
    document.querySelectorAll('.win-start').forEach(function (el) {
      var i = +el.getAttribute('data-idx');
      if (S.draft.windows[i]) S.draft.windows[i].start = el.value;
    });
    document.querySelectorAll('.win-end').forEach(function (el) {
      var i = +el.getAttribute('data-idx');
      if (S.draft.windows[i]) S.draft.windows[i].end = el.value;
    });
  }

  function markDraftDirty() {
    syncDraftFromDom();
    S.draftDirty = true;
    if (!$('.save-bar')) renderMainBody();
  }

  function cleanDomainClient(s) {
    s = String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
    if (s.slice(0, 2) === '*.') s = s.slice(2);
    s = s.replace(/\.+$/, '');
    if (s.length < 3 || s.length > 253 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return null;
    return s;
  }

  function doClaim() {
    var pw1 = ($('#su-pw1') && $('#su-pw1').value) || '';
    var pw2 = ($('#su-pw2') && $('#su-pw2').value) || '';
    if (pw1.length < 6) { toast('登录密码至少需要 6 位字符', true); return; }
    if (pw1 !== pw2) { toast('两次输入的管理密码不一致', true); return; }
    var keys = [], labels = {}, tpls = {}, ssids = {}, kidPass = {};
    document.querySelectorAll('.su-on').forEach(function (el) {
      var k = el.getAttribute('data-k');
      if (el.checked) keys.push(k);
    });
    document.querySelectorAll('.su-name').forEach(function (el) { labels[el.getAttribute('data-k')] = el.value.trim(); });
    document.querySelectorAll('.su-tpl').forEach(function (el) { tpls[el.getAttribute('data-k')] = el.value; });
    document.querySelectorAll('.su-ssid').forEach(function (el) { ssids[el.getAttribute('data-k')] = el.value.trim(); });
    document.querySelectorAll('.su-kpw').forEach(function (el) {
      var v = el.value.trim();
      if (v) kidPass[el.getAttribute('data-k')] = v;
    });
    var body = S.setupRestore
      ? { password: pw1, restore: S.setupRestore, clientTime: Math.floor(Date.now() / 1000) }
      : { password: pw1, keys: keys, labels: labels, templates: tpls, ssids: ssids, kidPass: kidPass, clientTime: Math.floor(Date.now() / 1000) };

    api('claim', { body: body }).then(function (r) {
      if (!r || !r.ok) { toast((r && r.msg) || '初始化失败', true); return; }
      toast(r.on && r.on.length ? '初始化成功！孩子 WiFi 已生效' : '初始化成功！可在总览随时开启孩子 WiFi');
      S.hello.claimed = true; S.hello.authSet = true; S.hello.loggedIn = true;
      S.setupRestore = null;
      enterLoggedIn();
      if (r.on && r.on.length && r.ssids && r.wifiKeys) {
        var lines = r.on.map(function (k) {
          return '<div class="meta-row"><span><b>' + esc(r.ssids[k] || k) + '</b></span><span class="mono">' + esc(r.wifiKeys[k] || '已配置') + '</span></div>';
        }).join('');
        openModal('已启用以下孩子 WiFi', '<div class="small muted" style="margin-bottom:8px">孩子设备请连接以下无线网络（主家用 WiFi 不受影响）：</div>' + lines + '<div style="margin-top:12px"><button class="btn btn-primary btn-block" data-act="close-modal">开始使用</button></div>');
      }
    });
  }

  function doSaveRules() {
    syncDraftFromDom();
    var inpPending = $('#r-new-dom');
    if (inpPending && inpPending.value.trim()) {
      var pendDm = cleanDomainClient(inpPending.value);
      if (pendDm && S.draftCustom.length < 200 && S.draftCustom.indexOf(pendDm) < 0) S.draftCustom.push(pendDm);
    }
    var st = S.snap && S.snap.settings;
    if (!st || !S.draft) return;
    for (var i = 0; i < (S.draft.windows || []).length; i++) {
      var w = S.draft.windows[i];
      if (!w.days || !w.days.length) { toast('每个固定时段至少勾选一天', true); return; }
      if (!w.start || !w.end || w.start === w.end) { toast('时段开始和结束时间不能相同', true); return; }
    }
    var payload = {
      type: 'settings',
      base: { global: st.globalVer, },
      args: { block: { custom: S.draftCustom }, networks: [S.draft] }
    };
    payload.base[S.draft.key] = S.draft.ver;
    api('cmd', { body: payload }).then(function (r) {
      if (!r || !r.ok) {
        toast((r && r.msg) || '保存失败', true);
        if (r && r.snapshot) mergeSnap(r.snapshot);
        return;
      }
      S.draftDirty = false;
      mergeSnap(r.snapshot);
      renderMainBody();
      toast('规则已保存并生效');
    });
  }

  // ---------- 全局事件绑定 ----------
  document.addEventListener('submit', function (ev) {
    if (ev.target && ev.target.id === 'login-form') {
      ev.preventDefault();
      var pw = ($('#lg-pw') && $('#lg-pw').value) || '';
      api('login', { body: { password: pw, clientTime: Math.floor(Date.now() / 1000) } }).then(function (r) {
        if (!r || !r.ok) { S.authErr = (r && r.msg) || '密码错误'; render(); return; }
        S.authErr = '';
        S.hello.loggedIn = true;
        enterLoggedIn();
      });
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!t) return;
    if (t.id === 'u-date') {
      fetchUsage(t.value).then(renderMainBody);
      return;
    }
    if (t.id === 'su-restore-file' || t.id === 'sys-restore-file') {
      var file = t.files && t.files[0];
      if (!file) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var parsed = JSON.parse(String(rd.result || ''));
          var bk = parsed.backup || parsed;
          if (!bk || !bk.settings) throw new Error('无效备份格式');
          if (t.id === 'su-restore-file') {
            S.setupRestore = bk;
            render();
            toast('备份已加载，请设置登录密码后点击启用');
          } else {
            api('restore', { body: { backup: bk } }).then(function (r) {
              if (!r || !r.ok) { toast((r && r.msg) || '恢复失败', true); return; }
              toast('配置已从备份文件恢复');
              S.draftDirty = false;
              fetchSnapshot(true).then(renderMainBody);
            });
          }
        } catch (e) { toast('无法解析备份 JSON 文件', true); }
      };
      rd.readAsText(file);
      return;
    }
    if (t.getAttribute('data-act') === 'wifi-toggle') {
      var k = t.getAttribute('data-k'), on = !!t.checked;
      S.wifiPending[k] = { on: on, until: Date.now() + 15000 };
      renderMainBody();
      api('wifi', { body: { op: 'toggle', key: k, on: on } }).then(function (r) {
        if (!r || !r.ok) {
          delete S.wifiPending[k];
          renderMainBody();
          toast((r && r.msg) || '切换失败', true);
          return;
        }
        toast(on ? '孩子 WiFi 开启中（约 5–10 秒生效）' : '孩子 WiFi 正在关闭（约 5–10 秒生效）');
        setTimeout(function () { fetchSnapshot(true).then(renderMainBody); }, 3500);
        setTimeout(function () { fetchSnapshot(true).then(renderMainBody); }, 8500);
      });
      return;
    }
    if (t.closest('#main-body') && S.tab === 'rules') {
      markDraftDirty();
    }
  });

  document.addEventListener('input', function (ev) {
    if (ev.target && ev.target.closest('#main-body') && S.tab === 'rules' && ev.target.id !== 'r-new-dom') {
      markDraftDirty();
    }
  });

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');

    if (act === 'retry-boot') { boot(); return; }
    if (act === 'close-modal') { closeModal(); return; }
    if (act === 'modal-mask') { if (ev.target === el) closeModal(); return; }
    if (act === 'clear-su-restore') { S.setupRestore = null; render(); return; }
    if (act === 'do-claim') { doClaim(); return; }
    if (act === 'do-resetpw') {
      var p1 = ($('#rp-pw1') && $('#rp-pw1').value) || '', p2 = ($('#rp-pw2') && $('#rp-pw2').value) || '';
      if (p1.length < 6) { toast('密码至少需要 6 位', true); return; }
      if (p1 !== p2) { toast('两次输入密码不一致', true); return; }
      api('resetpw', { body: { password: p1, clientTime: Math.floor(Date.now() / 1000) } }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '重设失败', true); return; }
        S.hello.authSet = true; S.hello.loggedIn = true;
        enterLoggedIn();
      });
      return;
    }
    if (act === 'logout') {
      stopLoops();
      api('logout', { body: {} }).then(function () { S.hello.loggedIn = false; render(); });
      return;
    }
    if (act === 'refresh-now') {
      Promise.all([fetchSnapshot(true), fetchSpeed(), S.tab === 'usage' ? fetchUsage(S.usageDate) : Promise.resolve()]).then(function () {
        render(); toast('已刷新最新状态');
      });
      return;
    }
    if (act === 'tab') {
      var nextTab = el.getAttribute('data-tab');
      if (S.tab === 'rules' && S.draftDirty && nextTab !== 'rules') {
        if (!confirm('当前规则有未保存的修改，确定放弃修改吗？')) return;
        S.draftDirty = false; initDraftFromSnap();
      }
      S.tab = nextTab;
      if (nextTab === 'system' && !S.diag) fetchDiag().then(render);
      else if (nextTab === 'usage') Promise.all([fetchUsage(S.usageDate || ''), fetchHistory(), fetchSpeed()]).then(render);
      else render();
      return;
    }
    if (act === 'today') {
      var k = el.getAttribute('data-k'), op = el.getAttribute('data-op'), min = +el.getAttribute('data-min');
      var b = { key: k, action: op };
      if (op === 'open') b.minutes = min;
      api('today', { body: b }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '操作失败', true); return; }
        toast(op === 'auto' ? '已恢复自动轮换规则' : '已生效');
        fetchSnapshot(true).then(renderMainBody);
      });
      return;
    }
    if (act === 'goto-rules') {
      S.ruleKey = el.getAttribute('data-k');
      S.draftDirty = false;
      initDraftFromSnap();
      S.tab = 'rules';
      render();
      return;
    }
    if (act === 'open-wifi-modal') {
      var wk = el.getAttribute('data-k');
      api('wifi?show=' + encodeURIComponent(wk)).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '读取失败', true); return; }
        openModal('WiFi 设置 · ' + wk.toUpperCase(),
          '<div class="field"><label>WiFi 名称（SSID）</label><div style="display:flex;gap:8px">' +
            '<input id="mw-ssid" class="input" maxlength="32" value="' + esc(r.ssid) + '">' +
            '<button class="btn btn-primary" data-act="save-kid-ssid" data-k="' + esc(wk) + '" style="flex-shrink:0">改名</button>' +
          '</div></div>' +
          '<div class="field"><label>当前 WiFi 密码（8–63 位）</label><div style="display:flex;gap:8px">' +
            '<input id="mw-pw" class="input mono" value="' + esc(r.password) + '">' +
            '<button class="btn btn-primary" data-act="save-kid-pw" data-k="' + esc(wk) + '" style="flex-shrink:0">保存密码</button>' +
          '</div></div>' +
          '<button class="btn btn-block" data-act="regen-kid-pw" data-k="' + esc(wk) + '">随机生成新 8 位密码</button>');
      });
      return;
    }
    if (act === 'save-kid-ssid') {
      var sk = el.getAttribute('data-k'), nv = ($('#mw-ssid') && $('#mw-ssid').value || '').trim();
      api('wifi', { body: { op: 'setSsid', key: sk, ssid: nv } }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '改名失败', true); return; }
        toast('WiFi 名称已更新');
        closeModal();
        setTimeout(function () { fetchSnapshot(true).then(renderMainBody); }, 1500);
      });
      return;
    }
    if (act === 'save-kid-pw' || act === 'regen-kid-pw') {
      var pk = el.getAttribute('data-k');
      var body = act === 'regen-kid-pw' ? { op: 'regen', key: pk } : { op: 'regen', key: pk, password: ($('#mw-pw') && $('#mw-pw').value) || '' };
      api('wifi', { body: body }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '修改密码失败', true); return; }
        if ($('#mw-pw')) $('#mw-pw').value = r.password;
        toast('新密码已生效：' + r.password);
      });
      return;
    }
    if (act === 'pick-rule-net') {
      if (S.draftDirty && !confirm('切换到另一个孩子前，确定放弃当前未保存的修改吗？')) return;
      S.ruleKey = el.getAttribute('data-k');
      S.draftDirty = false;
      initDraftFromSnap();
      renderMainBody();
      return;
    }
    if (act === 'apply-tpl') {
      var tpl = TPLS[el.getAttribute('data-tpl')];
      if (!tpl || !S.draft) return;
      syncDraftFromDom();
      S.draft.template = el.getAttribute('data-tpl');
      S.draft.surfMin = tpl.surfMin;
      S.draft.limitMin = tpl.limitMin;
      S.draft.dailyMaxMin = tpl.dailyMaxMin;
      S.draft.windows = tpl.sleep ? [
        { id: 'w1', kind: 'limit', name: '睡觉', days: [7, 1, 2, 3, 4], start: tpl.sleep[0][0], end: tpl.sleep[0][1] },
        { id: 'w2', kind: 'limit', name: '睡觉(周末)', days: [5, 6], start: tpl.sleep[1][0], end: tpl.sleep[1][1] }
      ] : [];
      S.draftDirty = true;
      renderMainBody();
      toast('已套用「' + tpl.name + '」模板，记得点击保存');
      return;
    }
    if (act === 'add-win') {
      syncDraftFromDom();
      if ((S.draft.windows || []).length >= 16) { toast('固定时段数量已达上限', true); return; }
      var wid = 'w' + Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 6);
      S.draft.windows.push({ id: wid, kind: 'limit', name: '休息时段', days: [1, 2, 3, 4, 5], start: '21:00', end: '07:00' });
      S.draftDirty = true;
      renderMainBody();
      return;
    }
    if (act === 'del-win') {
      syncDraftFromDom();
      S.draft.windows.splice(+el.getAttribute('data-idx'), 1);
      S.draftDirty = true;
      renderMainBody();
      return;
    }
    if (act === 'toggle-win-day') {
      syncDraftFromDom();
      var wObj = S.draft.windows[+el.getAttribute('data-idx')];
      var dnum = +el.getAttribute('data-day');
      if (wObj) {
        var pos = wObj.days.indexOf(dnum);
        if (pos >= 0) wObj.days.splice(pos, 1);
        else { wObj.days.push(dnum); wObj.days.sort(function (a, b) { return a - b; }); }
        S.draftDirty = true;
        renderMainBody();
      }
      return;
    }
    if (act === 'add-dom') {
      syncDraftFromDom();
      var inp = $('#r-new-dom'), dm = cleanDomainClient(inp && inp.value);
      if (!dm) { toast('请输入合法域名，例如 bilibili.com', true); return; }
      if (S.draftCustom.length >= 200) { toast('自定义域名已达 200 条上限', true); return; }
      if (S.draftCustom.indexOf(dm) < 0) S.draftCustom.push(dm);
      if (inp) inp.value = '';
      S.draftDirty = true;
      renderMainBody();
      return;
    }
    if (act === 'add-bundle') {
      syncDraftFromDom();
      var bid = el.getAttribute('data-bundle'), bobj = null;
      for (var bi = 0; bi < DOM_BUNDLES.length; bi++) if (DOM_BUNDLES[bi].id === bid) bobj = DOM_BUNDLES[bi];
      if (bobj) {
        var added = 0;
        bobj.domains.forEach(function (dm) {
          if (S.draftCustom.length < 200 && S.draftCustom.indexOf(dm) < 0) { S.draftCustom.push(dm); added++; }
        });
        S.draftDirty = true;
        renderMainBody();
        toast(added ? '已添加 ' + added + ' 个关联域名，请点下方保存' : '这些关联域名已在屏蔽列表中');
      }
      return;
    }
    if (act === 'del-dom') {
      syncDraftFromDom();
      var dm2 = el.getAttribute('data-dom');
      S.draftCustom = S.draftCustom.filter(function (x) { return x !== dm2; });
      if (S.draft.block && Array.isArray(S.draft.block.off)) {
        S.draft.block.off = S.draft.block.off.filter(function (x) { return x !== dm2; });
      }
      S.draftDirty = true;
      renderMainBody();
      return;
    }
    if (act === 'toggle-dom-off') {
      syncDraftFromDom();
      var dm3 = el.getAttribute('data-dom');
      S.draft.block.off = S.draft.block.off || [];
      var idx3 = S.draft.block.off.indexOf(dm3);
      if (idx3 >= 0) S.draft.block.off.splice(idx3, 1);
      else S.draft.block.off.push(dm3);
      S.draftDirty = true;
      renderMainBody();
      return;
    }
    if (act === 'discard-rules') {
      S.draftDirty = false;
      initDraftFromSnap();
      renderMainBody();
      return;
    }
    if (act === 'save-rules') { doSaveRules(); return; }
    if (act === 'pick-usage-net') {
      S.usageKey = el.getAttribute('data-k');
      renderMainBody();
      return;
    }
    if (act === 'rename-dev') {
      var mac = el.getAttribute('data-mac'), curNm = el.getAttribute('data-cur') || '';
      var nextNm = prompt('给设备起个易记的名字（留空则恢复主机名）：', curNm);
      if (nextNm === null) return;
      api('device', { body: { mac: mac, name: nextNm } }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '修改失败', true); return; }
        fetchUsage(S.usageDate).then(renderMainBody);
        toast('设备名称已保存');
      });
      return;
    }
    if (act === 'save-rname') {
      var rn = ($('#sys-rname') && $('#sys-rname').value || '').trim();
      var st2 = S.snap && S.snap.settings;
      if (!st2) return;
      api('cmd', { body: { type: 'settings', base: { global: st2.globalVer }, args: { routerName: rn } } }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '保存失败', true); return; }
        mergeSnap(r.snapshot);
        render();
        toast('路由器名称已更新');
      });
      return;
    }
    if (act === 'change-pw') {
      var po = ($('#pw-old') && $('#pw-old').value) || '', pn1 = ($('#pw-n1') && $('#pw-n1').value) || '', pn2 = ($('#pw-n2') && $('#pw-n2').value) || '';
      if (pn1.length < 6) { toast('新密码至少需要 6 位', true); return; }
      if (pn1 !== pn2) { toast('两次新密码不一致', true); return; }
      api('password', { body: { oldPassword: po, newPassword: pn1 } }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '修改失败', true); return; }
        if ($('#pw-old')) $('#pw-old').value = '';
        if ($('#pw-n1')) $('#pw-n1').value = '';
        if ($('#pw-n2')) $('#pw-n2').value = '';
        toast('登录密码已修改');
      });
      return;
    }
    if (act === 'export-cfg') {
      api('export').then(function (r) {
        if (!r || !r.ok) { toast('导出失败', true); return; }
        var blob = new Blob([JSON.stringify(r.backup, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'family-guard-backup-' + todayStr() + '.json';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        toast('备份文件已开始下载');
      });
      return;
    }
    if (act === 'load-diag') {
      fetchDiag().then(function () { renderMainBody(); toast('已读取运行自检与系统日志'); });
      return;
    }
    if (act === 'confirm-unbind') {
      var ans = prompt('确认要清空所有家庭守护配置吗？请输入 UNBIND 确认：', '');
      if (ans !== 'UNBIND') { if (ans !== null) toast('未输入 UNBIND，已取消', true); return; }
      api('unbind', { body: { confirm: 'UNBIND' } }).then(function (r) {
        if (!r || !r.ok) { toast((r && r.msg) || '重置失败', true); return; }
        stopLoops();
        toast('正在重置配置，3 秒后刷新…');
        setTimeout(function () { location.reload(); }, 3000);
      });
    }
  });

  boot();
})();
