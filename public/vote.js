/* People's Choice banner: shown until voting closes (Wed 23 Dec 2026, 23:59 UTC), dismissible. */
(function () {
  var END = Date.parse('2026-12-24T00:00:00Z');
  if (Date.now() >= END) return;
  try { if (localStorage.getItem('hl_vote_hide') === '1') return; } catch (e) {}
  var url = 'https://app.merryshipmas.com/try/histalog-dc8491';
  var bar = document.createElement('div');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'People’s Choice vote');
  bar.style.cssText = 'position:relative;z-index:50;display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;padding:10px 44px 10px 16px;background:linear-gradient(90deg,#6C5CE7,#9b6cf6);color:#fff;font:600 14px/1.35 system-ui,-apple-system,"Plus Jakarta Sans",sans-serif;text-align:center';
  bar.innerHTML = '<span>🏆 HistaLog is up for the Merry Shipmas People’s Choice award. If it helps you, a vote means a lot.</span>' +
    '<a href="' + url + '" target="_blank" rel="noopener" style="background:#fff;color:#5a48e0;border-radius:999px;padding:6px 14px;text-decoration:none;font-weight:800">Vote for HistaLog</a>' +
    '<button type="button" aria-label="Hide" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;color:#fff;font-size:20px;line-height:1;cursor:pointer;padding:6px">×</button>';
  bar.querySelector('button').onclick = function () {
    bar.remove();
    try { localStorage.setItem('hl_vote_hide', '1'); } catch (e) {}
  };
  var add = function () { document.body.insertBefore(bar, document.body.firstChild); };
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
