/* 智慧树学习助手 —— popup 控制端
 * pageStatus / pageFill 会被注入到页面主世界(MAIN)执行，必须自包含、不引用外部变量。
 */

/* ============ 注入函数 1：读取当前状态 ============ */
function pageStatus() {
  const seen = new Set();
  const find = (vm, d) => {
    if (!vm || d > 15 || seen.has(vm)) return null;
    seen.add(vm);
    if (vm.totalStudyTime !== undefined && typeof vm.svcpEveryOnceInAWhile === 'function') return vm;
    for (const c of vm.$children || []) { const r = find(c, d + 1); if (r) return r; }
    return null;
  };
  let comp = null;
  for (const el of document.querySelectorAll('*')) {
    if (el.__vue__ && el.__vue__.$root) { comp = find(el.__vue__.$root, 0); if (comp) break; }
  }
  if (!comp) return { ok: false, error: '未找到学习组件' };
  const videoSec = Number(comp.videoTime) || 0;
  const cur = Number(comp.totalStudyTime) || 0;
  return {
    ok: true,
    videoSec,
    cur,
    target: Math.floor(videoSec * 0.995),
    videoId: comp.lastViewVideoId,
    pct: videoSec ? +(cur / videoSec * 100).toFixed(1) : 0,
  };
}

/* ============ 注入函数 2：一键补满 ============ */
function pageFill(opts) {
  return (async () => {
    const KEY = 'zzpttjd';
    const RATIO = 0.995;
    const AUTO_RELOAD = !opts || opts.autoReload !== false;

    const dec = h => {
      let o = '';
      for (let i = 0; i + 2 <= h.length; i += 2)
        o += String.fromCharCode(parseInt(h.substr(i, 2), 16) ^ KEY.charCodeAt((i / 2) % KEY.length));
      return o;
    };

    // ---------- 页面浮层 ----------
    let hud = document.getElementById('__zhs_hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = '__zhs_hud';
      hud.style.cssText = 'position:fixed;top:8px;right:8px;max-width:56vw;max-height:86vh;overflow:auto;'
        + 'z-index:2147483647;background:#111;color:#4f4;font:12px/1.5 Consolas,monospace;padding:8px 10px;'
        + 'border:1px solid #666;border-radius:6px;white-space:pre-wrap';
      document.documentElement.appendChild(hud);
    }
    hud.textContent = '';
    const log = (...a) => {
      hud.textContent += a.map(x => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ') + '\n';
      hud.scrollTop = hud.scrollHeight;
    };
    window.__zhsLog = log;

    // ---------- 定位组件 ----------
    const seen = new Set();
    const find = (vm, d) => {
      if (!vm || d > 15 || seen.has(vm)) return null;
      seen.add(vm);
      if (vm.totalStudyTime !== undefined && typeof vm.svcpEveryOnceInAWhile === 'function') return vm;
      for (const c of vm.$children || []) { const r = find(c, d + 1); if (r) return r; }
      return null;
    };
    let comp = null;
    for (const el of document.querySelectorAll('*')) {
      if (el.__vue__ && el.__vue__.$root) { comp = find(el.__vue__.$root, 0); if (comp) break; }
    }
    if (!comp) { return { ok: false, error: '未找到学习组件，请确认已进入视频学习页' }; }
    window.__zhsComp = comp;

    // ---------- 只 hook send（页面每 60s 校验 prototype.open 是否原生）----------
    if (!window.__zhsSendHooked) {
      window.__zhsSendHooked = true;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (body) {
        const self = this;
        let dbg = '';
        if (typeof body === 'string' && body.indexOf('sdsew') >= 0) {
          try { dbg = 'fields=' + dec(JSON.parse(body).sdsew).split(';').join('|'); } catch (e) { dbg = 'parse_fail'; }
        }
        self.addEventListener('loadend', () => {
          const url = self.responseURL || '';
          if (/IntervalTimeV2/.test(url)) {
            let o = {};
            try { o = JSON.parse(self.responseText); } catch (e) { o = {}; }
            window.__zhsLastCode = o.code;
            if (window.__zhsLog)
              window.__zhsLog('[上报] ' + (url.indexOf('Database') >= 0 ? 'DB   ' : 'CACHE')
                + ' code=' + o.code + ' msg=' + (o.message || '') + (dbg ? ' ' + dbg : ''));
          }
        });
        return origSend.call(this, body);
      };
      XMLHttpRequest.prototype.send.toString = function () { return 'function send() { [native code] }'; };
    }

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitIdle = async (lim) => {
      const t0 = Date.now();
      while (comp.isSaving && Date.now() - t0 < (lim || 10000)) await sleep(150);
      return !comp.isSaving;
    };

    // ---------- 目标 = 视频总时长 ----------
    const videoSec = Number(comp.videoTime) || 0;
    const cur = Number(comp.totalStudyTime) || 0;
    const target = Math.floor(videoSec * RATIO);
    log('[信息] videoSec=' + videoSec + ' 当前=' + cur + 's 目标=' + target + 's'
        + ' (' + (videoSec ? (target / videoSec * 100).toFixed(1) : '?') + '%) videoId=' + comp.lastViewVideoId);

    if (!videoSec) return { ok: false, error: 'videoSec=0，视频可能还在转码' };
    if (cur >= target) {
      log('[跳过] 本地已达标，直接刷新');
      if (AUTO_RELOAD) setTimeout(() => location.reload(), 800);
      return { ok: true, skipped: true, target, videoSec };
    }

    const pts = [];
    for (let t = 0; t < target; t += 2) pts.push(Math.floor(t / 5) + 2);
    const arm = () => {
      comp.totalStudyTime = target;
      comp.totalTimeFinish = Math.max(cur, target);
      comp.playTimes = target;
      comp.watchPointPost = '0,1,' + pts.join(',');
    };

    const vid = document.querySelector('#container video');
    if (vid) vid.currentTime = Math.max(0, target - 1);

    window.__zhsLastCode = null;
    if (await waitIdle()) { arm(); comp.svcpEveryOnceInAWhile(); log('[1/2] cache 已发送'); }
    await sleep(1200); await waitIdle();

    arm(); comp.saveDdsjkTimeInWhileFn(null, null, null, null, true);
    log('[2/2] database 已发送');
    await sleep(2200); await waitIdle();

    const code = window.__zhsLastCode;
    if (code === 0) {
      log('[成功] 已提交 ' + target + 's，' + (AUTO_RELOAD ? '即将刷新页面' : '未开启自动刷新'));
      if (AUTO_RELOAD) setTimeout(() => location.reload(), 1200);
      return { ok: true, code, target, videoSec };
    }
    log('[失败] code=' + code + (code === -8 ? '（服务端记录更大，本视频多半已学完）' : ''));
    return { ok: false, code, target, videoSec, error: code === -8 ? '服务端记录更大' : 'code=' + code };
  })();
}

/* ============ popup 交互 ============ */
const el = id => document.getElementById(id);

function render(status) {
  el('videoSec').textContent = status.ok ? status.videoSec + ' s' : '—';
  el('cur').textContent = status.ok ? status.cur + ' s（' + status.pct + '%）' : '—';
  el('target').textContent = status.ok ? status.target + ' s' : '—';
  el('vid').textContent = status.ok ? (status.videoId || '—') : '—';
}

function say(msg, isErr) {
  const box = el('log');
  box.textContent = msg;
  box.className = isErr ? 'err' : '';
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function inject(func, args) {
  const tab = await activeTab();
  if (!tab || !tab.id) throw new Error('没有可用的标签页');
  if (!/^https:\/\/studyvideoh5\.zhihuishu\.com\//.test(tab.url || ''))
    throw new Error('请在智慧树学习页使用（studyvideoh5.zhihuishu.com）');
  const [r] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func,
    args: args || [],
  });
  return r ? r.result : null;
}

el('fill').addEventListener('click', async () => {
  const btn = el('fill');
  btn.disabled = true;
  say('提交中，请稍候…');
  try {
    const res = await inject(pageFill, [{ autoReload: true }]);
    if (!res) { say('页面无响应，请刷新后重试', true); return; }
    if (res.ok) say(res.skipped ? '已达标，正在刷新页面' : '已提交 ' + res.target + ' s，页面即将刷新');
    else say('失败：' + (res.error || ('code=' + res.code)), true);
  } catch (e) {
    say(e.message || String(e), true);
  } finally {
    btn.disabled = false;
  }
});

(async () => {
  try {
    const st = await inject(pageStatus, []);
    if (!st) { say('页面无响应', true); return; }
    if (!st.ok) { say(st.error, true); return; }
    render(st);
    const btn = el('fill');
    btn.disabled = false;
    btn.textContent = st.cur >= st.target ? '已达标，点击刷新' : '一键补满并刷新';
  } catch (e) {
    say(e.message || String(e), true);
  }
})();
