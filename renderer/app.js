'use strict';

const $ = (id) => document.getElementById(id);
const state = {
  meta: null,
  distro: null,
  results: {},   // id -> resultado do scan
  status: {},    // id -> { state, ok, message, freed }
  selected: new Set(),
  tab: 'windows',
  running: false,
  firstScan: true,
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmt(bytes) {
  if (!bytes || bytes < 1) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), u.length - 1);
  const v = bytes / 1024 ** i;
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}

const canAct = (id) => {
  const r = state.results[id];
  return !!r && r.available && !state.running;
};

// ---------- carregamento ----------

const load = { status: new Map(), done: 0, total: 0 };
const whereOf = (item) => (item.group === 'wsl' && state.distro ? `WSL ${state.distro}: ${item.where}` : item.where || '');

function renderLoading(finished) {
  const total = load.total || 1;
  const pct = Math.round((load.done / total) * 100);
  $('lPct').textContent = `${pct}%`;
  $('lBar').style.width = `${pct}%`;
  $('lProgress').setAttribute('aria-valuenow', String(pct));
  $('lCount').textContent = load.total ? `${load.done} de ${load.total} verificações` : '';
  if (!state.meta) return;

  const items = state.meta.items;
  const current = items.find((i) => load.status.get(i.id) === 'run');
  $('lNow').innerHTML = finished
    ? '<b>Concluído</b>'
    : current
      ? `<b>Medindo: ${esc(current.title)}</b><span title="${esc(whereOf(current))}">${esc(whereOf(current))}</span>`
      : '<b>Preparando…</b>';
  $('lSteps').innerHTML = items
    .map((i) => {
      const s = load.status.get(i.id) || 'wait';
      return `<li class="step ${s}"><span class="dot"></span><span class="st-title">${esc(i.title)}</span><span class="st-where" title="${esc(whereOf(i))}">${esc(whereOf(i))}</span></li>`;
    })
    .join('');
  $('lSteps').querySelector('.run')?.scrollIntoView({ block: 'nearest' });
}

function showLoading() {
  load.status = new Map(state.meta.items.map((i) => [i.id, 'wait']));
  load.done = 0;
  load.total = state.meta.items.length;
  const el = $('loading');
  el.classList.remove('out');
  el.hidden = false;
  renderLoading(false);
}

function hideLoading() {
  renderLoading(true);
  setTimeout(() => {
    const el = $('loading');
    el.classList.add('out');
    setTimeout(() => (el.hidden = true), 300);
  }, 350);
}

// ---------- render ----------

function breakdownHtml(allRows) {
  // Muitas pastas ausentes viram uma linha só, para não poluir.
  const missing = allRows.filter((b) => b.state === 'missing');
  const collapse = missing.length > 2;
  const rows = collapse ? allRows.filter((b) => b.state !== 'missing') : allRows;
  const summary = collapse
    ? `<li class="missing"><code title="${esc(missing.map((b) => b.path).join('\n'))}">${missing.length} outras pastas</code><span>não encontradas</span></li>`
    : '';
  const lines = rows
    .map((b) => {
      let label;
      let cls = '';
      if (b.state === 'missing') {
        label = 'não encontrada';
        cls = 'missing';
      } else if (b.size < 1024 && b.total < 1024) {
        label = 'vazia';
        cls = 'missing';
      } else if (b.total > b.size) {
        label = `${fmt(b.size)} apagáveis de ${fmt(b.total)}`;
      } else {
        label = fmt(b.size);
      }
      return `<li class="${cls}"><code title="${esc(b.path)}">${esc(b.path)}</code><span>${esc(label)}</span></li>`;
    })
    .join('');
  return `<ul class="breakdown" aria-label="Pastas verificadas">${lines}${summary}</ul>`;
}

function renderRow(item) {
  const r = state.results[item.id];
  const st = state.status[item.id] || {};
  const running = st.state === 'running';
  const off = r && !r.available && !running;

  let sizeHtml;
  if (!r) sizeHtml = '<span class="skeleton"></span>';
  else if (!r.available) sizeHtml = `<span class="size muted">${r.size >= 1024 ? fmt(r.size) : '—'}</span>`;
  else sizeHtml = fmt(r.size);

  let msg = '';
  if (st.state === 'done' && st.ok) {
    const text = [st.freed > 0 ? `Liberado ${fmt(st.freed)}` : 'Concluído', firstLine(st.message)].filter(Boolean).join(' · ');
    msg = `<div class="msg ${st.level === 'warn' ? 'note' : 'ok'}">${esc(text)}</div>`;
  } else if (st.state === 'done') {
    msg = `<div class="msg ${st.level === 'warn' ? 'note' : 'err'}">${esc(firstLine(st.message) || 'Falhou')}</div>`;
  } else if (r && !r.available && r.note) {
    msg = `<div class="msg ${r.note === 'Vazio' ? 'muted' : 'note'}">${esc(r.note)}</div>`;
  }

  const tags = [
    item.risk === 'warn' ? '<span class="tag warn">Atenção</span>' : '',
    item.risk === 'danger' ? '<span class="tag danger">Perigoso</span>' : '',
    item.admin ? '<span class="tag admin">Admin</span>' : '',
    item.reboot ? '<span class="tag admin">Reinicia</span>' : '',
  ].join('');

  const checked = state.selected.has(item.id) ? 'checked' : '';
  const disabled = canAct(item.id) ? '' : 'disabled';
  const cls = ['row', off ? 'off' : '', checked && !off ? 'selected' : '', running ? 'running' : '', st.state === 'done' ? (st.ok ? 'done-ok' : 'done-err') : '']
    .filter(Boolean).join(' ');

  return `
  <div class="${cls}" data-id="${item.id}">
    <label class="check"><input type="checkbox" data-sel="${item.id}" ${checked} ${disabled} aria-label="Selecionar ${esc(item.title)}" /><span></span></label>
    <div class="info">
      <div class="title">${esc(item.title)}${tags}</div>
      <div class="desc">${esc(item.description)}</div>
      ${r?.breakdown ? breakdownHtml(r.breakdown) : r?.detail ? `<div class="detail" title="${esc(r.detail)}">${esc(r.detail)}</div>` : ''}
      ${msg}
    </div>
    <div class="size">${sizeHtml}</div>
    <button class="btn act ${item.risk === 'safe' ? '' : item.risk}" data-act="${item.id}" ${disabled}>
      ${running ? '<span class="spinner"></span>' : esc(item.action)}
    </button>
  </div>`;
}

function groupTotal(groupId) {
  return state.meta.items
    .filter((i) => i.group === groupId && state.results[i.id]?.available)
    .reduce((a, i) => a + state.results[i.id].size, 0);
}

function renderTabs() {
  $('tabs').innerHTML = state.meta.groups
    .map((g) => {
      const items = state.meta.items.filter((i) => i.group === g.id);
      const selected = items.filter((i) => state.selected.has(i.id)).length;
      const total = groupTotal(g.id);
      const active = g.id === state.tab;
      return `<button class="tab" role="tab" id="tab-${g.id}" data-tab="${g.id}" aria-selected="${active}" aria-controls="groups" tabindex="${active ? 0 : -1}">
        <span>${esc(g.title)}</span>
        ${total ? `<span class="tab-size">${fmt(total)}</span>` : ''}
        ${selected ? `<span class="pill" title="Selecionados nesta aba">${selected}</span>` : ''}
      </button>`;
    })
    .join('');
}

function render() {
  if (!state.meta) return;
  const scroll = $('list').scrollTop;
  renderTabs();
  const g = state.meta.groups.find((x) => x.id === state.tab);
  const items = state.meta.items.filter((i) => i.group === g.id);
  const total = groupTotal(g.id);
  const picker =
    g.id === 'wsl' && state.meta.distros.length
      ? `<select id="distro" ${state.running ? 'disabled' : ''} aria-label="Distribuição WSL">${state.meta.distros
          .map((d) => `<option ${d === state.distro ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>`
      : '';
  $('groups').setAttribute('aria-labelledby', `tab-${g.id}`);
  $('groups').innerHTML = `
    <div class="group-head"><h2>${esc(g.title)}</h2>${picker}<span class="total">${total ? fmt(total) + ' recuperáveis' : ''}</span></div>
    ${items.map(renderRow).join('')}`;
  $('list').scrollTop = scroll;
  updateFooter();
}

function updateFooter() {
  const ids = [...state.selected].filter((id) => canAct(id) || state.status[id]?.state === 'running');
  const total = ids.reduce((a, id) => a + (state.results[id]?.size || 0), 0);
  const running = Object.entries(state.status).find(([, s]) => s.state === 'running');
  if (state.running) {
    const item = running && state.meta.items.find((i) => i.id === running[0]);
    $('summary').innerHTML = `<span class="spinner"></span> Excluindo${item ? `: <b>${esc(item.title)}</b>` : '…'}`;
  } else {
    $('summary').innerHTML = ids.length
      ? `<b>${ids.length}</b> selecionado${ids.length > 1 ? 's' : ''} em todas as abas · até <b>${fmt(total)}</b>`
      : 'Nada selecionado';
  }
  $('runSel').disabled = state.running || ids.length === 0;
  $('refresh').disabled = state.running;
  $('selAll').disabled = state.running;
  const safe = state.meta?.items.filter((i) => i.group === state.tab && i.risk === 'safe' && canAct(i.id)) || [];
  $('selAll').checked = safe.length > 0 && safe.every((i) => state.selected.has(i.id));
  $('selAll').disabled = state.running || safe.length === 0;
  renderKpis(ids, total);
}

function renderKpis(selIds, selTotal) {
  const items = state.meta.items;
  const loaded = items.every((i) => state.results[i.id]);
  const safe = items.filter((i) => i.risk === 'safe' && state.results[i.id]?.available);
  const safeTotal = safe.reduce((a, i) => a + state.results[i.id].size, 0);
  $('kSafe').textContent = loaded || safeTotal ? fmt(safeTotal) : '—';
  $('kSafeSub').textContent = loaded
    ? `${safe.length} ite${safe.length === 1 ? 'm' : 'ns'} seguro${safe.length === 1 ? '' : 's'} · compacte os discos para devolver ao ${state.disk?.drive || 'C:'}`
    : 'Calculando…';
  $('kSel').textContent = fmt(selTotal);
  $('kSelSub').textContent = selIds.length
    ? `${selIds.length} ite${selIds.length === 1 ? 'm' : 'ns'} pronto${selIds.length === 1 ? '' : 's'} para limpar`
    : 'Nenhum item';
}

function renderDisk(d) {
  if (!d) return;
  state.disk = d;
  const usedPct = ((d.total - d.free) / d.total) * 100;
  $('kDiskLabel').textContent = `Espaço livre em ${d.drive}`;
  $('kDisk').textContent = fmt(d.free);
  $('kDiskPct').textContent = `${usedPct.toFixed(0)}% usado`;
  $('kDiskBar').style.width = `${usedPct.toFixed(1)}%`;
  $('kDiskSub').textContent = `de ${fmt(d.total)} no total`;
}

const TOASTS = {
  success: { icon: '✓', ms: 5000 },
  info: { icon: 'i', ms: 6000 },
  warn: { icon: '!', ms: 10000 },
  error: { icon: '✕', ms: 14000 },
};
const MAX_TOASTS = 4;

// Fecha sozinho quando a barra de tempo termina; passar o mouse por cima pausa a contagem.
function toast(type, title, text) {
  const kind = TOASTS[type] ? type : 'info';
  const box = $('toasts');
  while (box.children.length >= MAX_TOASTS) box.firstElementChild.remove();

  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.setAttribute('role', kind === 'error' || kind === 'warn' ? 'alert' : 'status');

  const icon = document.createElement('span');
  icon.className = 't-icon';
  icon.textContent = TOASTS[kind].icon;
  icon.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  const t = document.createElement('div');
  t.className = 't-title';
  t.textContent = title;
  body.append(t);
  if (text) {
    const p = document.createElement('div');
    p.className = 't-text';
    p.textContent = text;
    body.append(p);
  }

  const close = document.createElement('button');
  close.className = 't-close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Fechar aviso');
  close.textContent = '×';

  const timer = document.createElement('span');
  timer.className = 't-timer';
  timer.style.setProperty('animation-duration', `${TOASTS[kind].ms}ms`);

  const dismiss = () => {
    if (el.classList.contains('leaving')) return;
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 180);
  };
  close.addEventListener('click', dismiss);
  timer.addEventListener('animationend', dismiss);

  el.append(icon, body, close, timer);
  box.append(el);
}

const firstLine = (s, max = 140) => {
  const line = String(s || '').split('\n')[0];
  return line.length > max ? line.slice(0, max - 1) + '…' : line;
};

// ---------- ações ----------

async function runScan() {
  showLoading();
  try {
    await window.api.scan(state.distro);
  } catch (e) {
    toast('error', 'A verificação falhou', e.message);
  } finally {
    hideLoading();
  }
  setTimeout(announceScan, 450);
}

function announceScan() {
  const items = state.meta.items;
  const safeTotal = items
    .filter((i) => i.risk === 'safe' && state.results[i.id]?.available)
    .reduce((a, i) => a + state.results[i.id].size, 0);
  toast(
    'info',
    'Verificação concluída',
    safeTotal ? `${fmt(safeTotal)} podem ser liberados com segurança.` : 'Nada para limpar com segurança agora.'
  );
  if (/não está em execução/.test(state.results['docker-cache']?.note || '')) {
    toast('warn', 'Docker desligado', 'Abra o Docker Desktop e clique em Verificar para medir os itens do Docker.');
  }
  if (/WSL não instalado/.test(state.results['wsl-uv']?.note || '')) {
    toast('info', 'WSL não encontrado', 'Esta máquina não tem WSL com distribuição instalada. A aba WSL fica indisponível.');
  }
}

async function refresh() {
  state.results = {};
  state.status = {};
  render();
  await runScan();
}

function confirmDialog({ title, body, items, danger, okLabel }) {
  return new Promise((resolve) => {
    $('cTitle').textContent = title;
    $('cBody').textContent = body || '';
    $('cList').innerHTML = (items || [])
      .map((i) => `<li class="${i.risk !== 'safe' ? i.risk : ''}"><span>${esc(i.text)}</span><span>${esc(i.size)}</span></li>`)
      .join('');
    const ok = $('cOk');
    ok.textContent = okLabel || 'Confirmar';
    ok.className = `btn ${danger ? 'danger-fill' : 'primary'}`;
    const dlg = $('confirm');
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
  });
}

async function start(ids, bulk = false) {
  const items = state.meta.items.filter((i) => ids.includes(i.id)).sort(
    (a, b) => state.meta.items.indexOf(a) - state.meta.items.indexOf(b)
  );
  const risky = items.filter((i) => i.risk !== 'safe' || i.admin);
  const total = items.reduce((a, i) => a + (state.results[i.id]?.size || 0), 0);

  if (bulk || risky.length || items.length > 1) {
    const hasDanger = items.some((i) => i.risk === 'danger');
    const single = items.length === 1 && !bulk;
    const ok = await confirmDialog({
      title: single ? `${items[0].action}: ${items[0].title}?` : 'Tem certeza da exclusão?',
      body: hasDanger
        ? 'Atenção: há itens perigosos na lista e a exclusão não pode ser desfeita.'
        : `Atenção: ${items.length} ite${items.length === 1 ? 'm será excluído' : 'ns serão excluídos'} (até ${fmt(total)}). Esta ação não pode ser desfeita.`,
      items: items.map((i) => ({ text: i.title, size: fmt(state.results[i.id]?.size || 0), risk: i.risk })),
      danger: bulk || hasDanger,
      okLabel: single ? items[0].action : 'Sim, excluir',
    });
    if (!ok) return;
  }

  state.running = true;
  ids.forEach((id) => delete state.status[id]);
  render();
  try {
    const started = await window.api.run(ids, state.distro);
    if (started === false) toast('warn', 'Operação em andamento', 'Aguarde a exclusão atual terminar.');
  } catch (e) {
    toast('error', 'Erro inesperado', e.message);
  } finally {
    if (state.running && !Object.values(state.status).some((s) => s.state === 'running')) {
      state.running = false;
      render();
    }
  }
}

// ---------- eventos ----------

$('list').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act && !act.disabled) start([act.dataset.act]);
});

$('list').addEventListener('change', (e) => {
  if (e.target.id === 'distro') {
    state.distro = e.target.value;
    state.selected = new Set([...state.selected].filter((id) => !id.startsWith('wsl-')));
    refresh();
    return;
  }
  const id = e.target.dataset.sel;
  if (!id) return;
  e.target.checked ? state.selected.add(id) : state.selected.delete(id);
  updateFooter();
});

$('selAll').addEventListener('change', (e) => {
  state.meta.items.filter((i) => i.group === state.tab && i.risk === 'safe').forEach((i) => {
    if (e.target.checked && canAct(i.id)) state.selected.add(i.id);
    else state.selected.delete(i.id);
  });
  render();
});

function selectTab(id, focus) {
  state.tab = id;
  render();
  if (focus) $(`tab-${id}`)?.focus();
}

$('tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) selectTab(tab.dataset.tab);
});

$('tabs').addEventListener('keydown', (e) => {
  const ids = state.meta.groups.map((g) => g.id);
  const i = ids.indexOf(state.tab);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ids.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  selectTab(ids[(next + ids.length) % ids.length], true);
});

$('runSel').addEventListener('click', () => start([...state.selected].filter(canAct), true));
$('refresh').addEventListener('click', refresh);
$('toggleLog').addEventListener('click', () => {
  $('logPanel').hidden = !$('logPanel').hidden;
});

const logLine = (text) => {
  const pre = $('logText');
  pre.textContent += text + '\n';
  pre.scrollTop = pre.scrollHeight;
};

window.api.onItem(({ id, result }) => {
  state.results[id] = result;
  const item = state.meta.items.find((i) => i.id === id);
  if (state.firstScan && item.risk === 'safe' && result.available) state.selected.add(id);
  if (!result.available) state.selected.delete(id);
  render();
});

window.api.onScanProgress(({ phase, id, total, done }) => {
  load.total = total;
  load.done = done;
  if (phase === 'start') load.status.set(id, 'run');
  if (phase === 'done') load.status.set(id, 'done');
  renderLoading(false);
});

window.api.onItemState(({ id, state: s }) => {
  state.status[id] = { state: s };
  render();
});

window.api.onItemDone(({ id, ok, level, message, freed, result }) => {
  state.results[id] = result;
  state.status[id] = { state: 'done', ok, level, message, freed };
  state.selected.delete(id);
  render();

  const item = state.meta.items.find((i) => i.id === id);
  if (ok) {
    const text = [freed > 0 ? `Liberado ${fmt(freed)}` : 'Concluído', message].filter(Boolean).join(' · ');
    toast(level, item.title, text);
  } else {
    toast(level === 'warn' ? 'warn' : 'error', level === 'warn' ? `${item.title}: não foi possível agora` : `${item.title}: falhou`, message || 'Erro desconhecido.');
  }
});

window.api.onLog(({ title, line }) => logLine(`[${title}] ${line}`));
window.api.onDisk(renderDisk);

window.api.onRunFinished(({ totalFreed, count, failed, diskBefore, diskAfter }) => {
  state.running = false;
  render();
  const drive = diskAfter?.drive || state.disk?.drive || 'disco';
  const delta = diskBefore && diskAfter ? diskAfter.free - diskBefore.free : 0;

  if (count > 1) {
    toast(
      failed ? 'warn' : 'success',
      'Exclusão finalizada',
      `${count - failed} de ${count} itens concluídos · ${fmt(totalFreed)} removidos.`
    );
  }
  if (delta > 0) {
    toast('info', `Espaço em ${drive} atualizado`, `${fmt(delta)} a mais livres.`);
  } else if (totalFreed > 0) {
    toast(
      'info',
      `O espaço ainda não voltou ao ${drive}`,
      'O que foi removido do WSL e do Docker só retorna ao disco depois de compactar os discos virtuais (aba Sistema e discos).'
    );
  }
});

(async function init() {
  state.meta = await window.api.meta();
  state.distro = state.meta.distro;
  renderDisk(state.meta.disk);
  render();
  await runScan();
  state.firstScan = false;
  render();
})();
