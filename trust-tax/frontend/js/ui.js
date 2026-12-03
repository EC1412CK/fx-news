/* Trust Tax — UI helpers, router, table & form builders */
(function (g) {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function money(n, o) {
    o = o || {};
    if (n == null || n === '' || isNaN(n)) return o.blank != null ? o.blank : '—';
    const v = Number(n);
    const s = Math.abs(v).toLocaleString('en-AU', { minimumFractionDigits: o.dp != null ? o.dp : 2, maximumFractionDigits: o.dp != null ? o.dp : 2 });
    if (v < 0) return `<span class="neg">(${s})</span>`;
    return o.color && v > 0 ? `<span class="pos">${s}</span>` : s;
  }
  function units(n) {
    if (n == null || n === '' || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
  }
  function date(iso) {
    if (!iso) return '—';
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
  }
  function pct(n, dp) { return n == null ? '—' : (Number(n) * 100).toFixed(dp == null ? 2 : dp) + '%'; }
  function today() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function badge(text, color) { return `<span class="badge ${color || ''}">${esc(text)}</span>`; }

  function pageHead(o) {
    const crumbs = (o.crumbs || []).map((c) => c[1] ? `<a href="${c[1]}">${esc(c[0])}</a>` : esc(c[0])).join(' / ');
    return `<div class="crumbs">${crumbs}</div>
      <div class="page-head"><div><h1>${esc(o.title)}</h1>${o.sub ? `<div class="sub">${o.sub}</div>` : ''}</div>
      <div class="actions">${o.actions || ''}</div></div>`;
  }

  /* Sortable, searchable data table rendered into a container element. */
  function table(el, spec) {
    let sortKey = spec.sort || null, sortDir = spec.sortDir || 1, q = '';
    const cols = spec.columns;
    function val(c, r) { return c.sort ? c.sort(r) : (c.key ? r[c.key] : ''); }
    function draw() {
      let rows = spec.rows.slice();
      if (q) {
        const qq = q.toLowerCase();
        rows = rows.filter((r) => cols.some((c) => String(c.text ? c.text(r) : val(c, r) == null ? '' : val(c, r)).toLowerCase().includes(qq)));
      }
      if (sortKey != null) {
        const c = cols[sortKey];
        rows.sort((a, b) => { const x = val(c, a), y = val(c, b); return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
      }
      const head = cols.map((c, i) => `<th class="${c.r ? 'r ' : ''}${c.nosort ? '' : 'sortable'}" data-i="${i}">${esc(c.label)}${sortKey === i ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('');
      const body = rows.map((r, ri) => {
        const href = spec.href ? spec.href(r) : null;
        const cls = [href ? 'click' : '', spec.rowClass ? spec.rowClass(r) : ''].join(' ');
        return `<tr class="${cls}" ${href ? `data-href="${esc(href)}"` : ''} data-ri="${ri}">${cols.map((c) => `<td class="${c.r ? 'r' : ''} ${c.cls || ''}">${c.fmt ? c.fmt(r) : esc(val(c, r))}</td>`).join('')}</tr>`;
      }).join('');
      const foot = spec.foot ? `<tfoot><tr>${spec.foot(rows).map((f, i) => `<td class="${cols[i] && cols[i].r ? 'r' : ''}">${f == null ? '' : f}</td>`).join('')}</tr></tfoot>` : '';
      const search = spec.search === false ? '' : `<div class="toolbar"><label class="grow">Search<input type="search" placeholder="Filter rows…" value="${esc(q)}"></label>${spec.toolbarRight || ''}<span class="muted" style="align-self:center">${rows.length} row${rows.length === 1 ? '' : 's'}</span></div>`;
      el.innerHTML = `${search}<div class="tbl-wrap">${rows.length ? `<table class="dt"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>` : `<div class="empty">${spec.empty || 'No records.'}</div>`}</div>`;
      el.querySelectorAll('th.sortable').forEach((th) => th.onclick = () => { const i = Number(th.dataset.i); if (sortKey === i) sortDir = -sortDir; else { sortKey = i; sortDir = 1; } draw(); });
      el.querySelectorAll('tr[data-href]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('a,button,input')) return; location.hash = tr.dataset.href; });
      const s = el.querySelector('input[type=search]');
      if (s) s.oninput = () => { q = s.value; const pos = s.selectionStart; draw(); const n = el.querySelector('input[type=search]'); n.focus(); n.setSelectionRange(pos, pos); };
      if (spec.after) spec.after(el, rows);
    }
    draw();
    return { redraw: draw };
  }

  /* Form field builder. f: {name,label,type,value,options:[[v,l]],required,readonly,help,span,step,placeholder} */
  function field(f) {
    const v = f.value == null ? '' : f.value;
    const req = f.required ? ' required' : '';
    const ro = f.readonly ? ' readonly' : '';
    let input;
    if (f.type === 'select') {
      input = `<select name="${f.name}"${req}${f.readonly ? ' disabled' : ''}>${f.blank !== false ? `<option value="">${esc(f.blank || '— Select —')}</option>` : ''}${(f.options || []).map((o) => {
        if (o.group) return `<optgroup label="${esc(o.group)}">${o.options.map((x) => `<option value="${esc(x[0])}" ${String(x[0]) === String(v) ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</optgroup>`;
        return `<option value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`;
      }).join('')}</select>`;
    } else if (f.type === 'textarea') {
      input = `<textarea name="${f.name}" rows="${f.rows || 2}"${ro}>${esc(v)}</textarea>`;
    } else if (f.type === 'checkbox') {
      return `<label class="f chk ${f.span ? f.span : ''}"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}${f.readonly ? ' disabled' : ''}> ${esc(f.label)}${f.help ? ` <small>${f.help}</small>` : ''}</label>`;
    } else {
      const num = f.type === 'number';
      input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}"${req}${ro}${num ? ` step="${f.step || 'any'}" class="num"` : ''}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}${f.min != null ? ` min="${f.min}"` : ''}>`;
    }
    return `<label class="f ${f.span || ''}" ${f.attr || ''}><span>${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</span>${input}${f.help ? `<small>${f.help}</small>` : ''}</label>`;
  }
  function readForm(form) {
    const o = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') o[el.name] = el.checked;
      else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
      else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
      else o[el.name] = el.value.trim();
    }
    return o;
  }

  function toast(msg, err) {
    const box = document.getElementById('toast');
    const d = document.createElement('div');
    if (err) d.className = 'err';
    d.textContent = msg;
    box.appendChild(d);
    setTimeout(() => d.remove(), err ? 6000 : 3200);
  }

  function modal(title, html) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal"><div class="hd">${esc(title)}<span class="x">✕</span></div><div class="bd">${html}</div></div>`;
    document.body.appendChild(bg);
    const close = () => bg.remove();
    bg.querySelector('.x').onclick = close;
    bg.onclick = (e) => { if (e.target === bg) close(); };
    return { el: bg.querySelector('.modal'), close };
  }

  /* Promise-based confirm dialog (native confirm() is blocked in sandboxed iframes).
     o: { ok: 'Confirm', danger: bool, reason: 'label' (asks for a text reason, required) } */
  function ask(title, html, o) {
    o = o || {};
    return new Promise((resolve) => {
      const m = modal(title, `<div>${html}</div>${o.reason ? `<label class="f" style="margin-top:12px;display:flex;flex-direction:column;gap:4px"><span class="muted">${esc(o.reason)} <span class="neg">*</span></span><textarea id="askReason" rows="2"></textarea></label>` : ''}
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px"><button class="btn" id="askNo">Cancel</button><button class="btn ${o.danger ? 'danger' : 'primary'}" id="askYes">${esc(o.ok || 'Confirm')}</button></div>`);
      let done = false;
      const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
      m.el.querySelector('#askNo').onclick = () => finish(null);
      m.el.parentElement.addEventListener('click', (e) => { if (e.target === m.el.parentElement) finish(null); });
      m.el.querySelector('.x').addEventListener('click', () => finish(null));
      m.el.querySelector('#askYes').onclick = () => {
        const r = o.reason ? m.el.querySelector('#askReason').value.trim() : '';
        if (o.reason && !r) { toast('Please enter a reason', true); return; }
        finish({ reason: r });
      };
    });
  }

  function download(text, filename, type) {
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/csv' })); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { toast('Download not available in this view', true); }
  }

  function parseHash() {
    const h = location.hash.replace(/^#/, '') || '/funds';
    const [path, qs] = h.split('?');
    const query = Object.fromEntries(new URLSearchParams(qs || ''));
    return { path, query };
  }
  function qs(o) {
    const p = new URLSearchParams();
    for (const k in o) if (o[k] != null && o[k] !== '') p.set(k, o[k]);
    const s = p.toString();
    return s ? '?' + s : '';
  }

  g.UI = { download, ask, esc, money, units, date, pct, today, badge, pageHead, table, field, readForm, toast, modal, parseHash, qs };
})(window);
