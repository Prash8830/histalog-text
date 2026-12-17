/* HistaLog feedback: a floating button on every page, and a one-time gentle pop-up. Posts to /api/review. */
(function () {
  if (window.__hlFeedback) return; window.__hlFeedback = 1;
  var API = 'https://histalog-text.vercel.app/api/review';
  var KEY = 'hl_feedback';
  var st = {}; try { st = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  var save = function () { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  var css = '' +
    '.hlf-btn{position:fixed;right:16px;bottom:16px;z-index:9998;border:0;border-radius:999px;padding:12px 18px;font:600 15px system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#7B6CF6,#E58AC9);box-shadow:0 8px 24px rgba(91,70,200,.35);cursor:pointer}' +
    '.hlf-bg{position:fixed;inset:0;z-index:9999;background:rgba(20,16,40,.45);display:flex;align-items:flex-end;justify-content:center}' +
    '@media(min-width:600px){.hlf-bg{align-items:center}}' +
    '.hlf{background:#fff;color:#1d1b2e;width:100%;max-width:440px;border-radius:22px 22px 0 0;padding:20px;font:15px/1.45 system-ui,sans-serif;box-shadow:0 -8px 40px rgba(0,0,0,.2)}' +
    '@media(min-width:600px){.hlf{border-radius:22px}}' +
    '.hlf h3{margin:0 0 4px;font-size:20px}.hlf p{margin:0 0 12px;color:#666}' +
    '.hlf .s{display:flex;gap:4px;margin:4px 0 12px}.hlf .s button{font-size:30px;line-height:1;background:none;border:0;cursor:pointer;color:#ccc;padding:0 2px}.hlf .s button.on{color:#F5A524}' +
    '.hlf .k{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}.hlf .k button{border:1px solid #ddd;background:#fff;color:#1d1b2e;border-radius:999px;padding:7px 12px;font:14px system-ui;cursor:pointer}.hlf .k button.on{background:#7B6CF6;color:#fff;border-color:#7B6CF6}' +
    '.hlf textarea{background:#fff;color:#1d1b2e;width:100%;box-sizing:border-box;min-height:96px;border:1px solid #ddd;border-radius:14px;padding:10px;font:15px system-ui}' +
    '.hlf label{display:flex;gap:8px;align-items:center;margin:10px 0;color:#555;font-size:14px}' +
    '.hlf .row{display:flex;gap:10px;justify-content:flex-end;align-items:center}.hlf .go{border:0;border-radius:999px;padding:11px 20px;font:600 15px system-ui;color:#fff;background:#7B6CF6;cursor:pointer}.hlf .go[disabled]{opacity:.5}' +
    '.hlf .x{background:none;border:0;color:#666;font:14px system-ui;cursor:pointer}.hlf .msg{margin-top:10px;font-weight:600}' +
    '.hlf small{display:block;margin-top:10px;color:#888}';
  var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);

  function open(auto) {
    if (document.querySelector('.hlf-bg')) return;
    st.shown = Date.now(); save();
    var stars = 0, kind = null;
    var bg = document.createElement('div'); bg.className = 'hlf-bg';
    bg.innerHTML = '<div class="hlf" role="dialog" aria-modal="true" aria-label="Give feedback">' +
      '<h3>' + (auto ? 'Got 30 seconds? 💜' : 'Tell us what you think') + '</h3>' +
      '<p>We’re building HistaLog with the people who use it. What works, and what should we change?</p>' +
      '<div class="s" role="radiogroup" aria-label="Rating">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-n="' + n + '" aria-label="' + n + ' stars">★</button>'; }).join('') + '</div>' +
      '<div class="k"><button type="button" data-k="fix">🛠 Something to fix</button><button type="button" data-k="idea">💡 An idea</button><button type="button" data-k="love">💚 I like it</button></div>' +
      '<textarea maxlength="1000" placeholder="e.g. Logging by text is quick, but I wish…"></textarea>' +
      '<label><input type="checkbox"> OK to quote my words on the site (no name)</label>' +
      '<div class="row"><button type="button" class="x">Not now</button><button type="button" class="go" disabled>Send</button></div>' +
      '<div class="msg" aria-live="polite"></div>' +
      '<small>Or text REVIEW to +1 310 270 1048 on iMessage or WhatsApp.</small></div>';
    document.body.appendChild(bg);
    var ta = bg.querySelector('textarea'), go = bg.querySelector('.go'), msg = bg.querySelector('.msg');
    var close = function () { bg.remove(); };
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    bg.querySelector('.x').onclick = close;
    bg.querySelectorAll('.s button').forEach(function (b) { b.onclick = function () { stars = +b.dataset.n; bg.querySelectorAll('.s button').forEach(function (x) { x.classList.toggle('on', +x.dataset.n <= stars); }); }; });
    bg.querySelectorAll('.k button').forEach(function (b) { b.onclick = function () { kind = kind === b.dataset.k ? null : b.dataset.k; bg.querySelectorAll('.k button').forEach(function (x) { x.classList.toggle('on', x.dataset.k === kind); }); }; });
    ta.oninput = function () { go.disabled = ta.value.trim().length < 3; };
    setTimeout(function () { ta.focus(); }, 50);
    go.onclick = function () {
      go.disabled = true; go.textContent = 'Sending…';
      fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body: ta.value.trim(), rating: stars || null, kind: kind, show: bg.querySelector('input').checked, source: 'site' }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (r) {
          msg.textContent = r.j.reply || r.j.error || '';
          if (r.ok) { st.done = Date.now(); save(); go.textContent = 'Sent ✓'; setTimeout(close, 2200); if (window.loadReviews) window.loadReviews(); }
          else { go.disabled = false; go.textContent = 'Send'; }
        })
        .catch(function () { msg.textContent = 'Couldn’t send just now. Please try again.'; go.disabled = false; go.textContent = 'Send'; });
    };
  }
  window.openFeedback = open;

  var btn = document.createElement('button'); btn.className = 'hlf-btn'; btn.type = 'button'; btn.textContent = '💬 Feedback';
  btn.onclick = function () { open(false); };
  document.body.appendChild(btn);

  // One gentle pop-up: after 40 s on the site, unless they've sent one or we asked in the last 3 days.
  var since = Date.now() - (st.shown || 0);
  if (!st.done && since > 3 * 864e5) setTimeout(function () { if (!document.hidden) open(true); }, 40000);
})();
