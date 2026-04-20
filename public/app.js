const addForm = document.getElementById('add-form');
const urlInput = document.getElementById('url-input');
const priorityInput = document.getElementById('priority-input');
const addBtn = document.getElementById('add-btn');
const statusEl = document.getElementById('status');
const listEl = document.getElementById('product-list');
const emptyEl = document.getElementById('empty');
const totalEl = document.getElementById('total');

const settingsForm = document.getElementById('settings-form');
const monthlyBudgetEl = document.getElementById('monthly-budget');
const savedAmountEl = document.getElementById('saved-amount');
const maxMonthsEl = document.getElementById('max-months');
const cdiAnnualEl = document.getElementById('cdi-annual');

const refreshPanel = document.getElementById('refresh-panel');
const refreshSummary = document.getElementById('refresh-summary');
const refreshBtn = document.getElementById('refresh-btn');

const planSummary = document.getElementById('plan-summary');
const planSchedule = document.getElementById('plan-schedule');
const planUnreachable = document.getElementById('plan-unreachable');

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function setStatus(msg, kind) {
  statusEl.textContent = msg || '';
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}

function formatPrice(p) {
  if (p === null || p === undefined || Number.isNaN(Number(p))) return '—';
  return brl.format(Number(p));
}

function pct(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return ((a - b) / b) * 100;
}

function priorityLabel(p) {
  return {
    5: '5 — essencial',
    4: '4 — alta',
    3: '3 — média',
    2: '2 — baixa',
    1: '1 — só se sobrar'
  }[p] || String(p);
}

function priorityStars(p) {
  const n = Math.max(1, Math.min(5, Number(p) || 3));
  return '\u2605'.repeat(n) + '\u2606'.repeat(5 - n);
}

// ---------- renderização ----------

function renderProducts(products) {
  listEl.innerHTML = '';
  totalEl.textContent = `${products.length} ${products.length === 1 ? 'item' : 'itens'}`;
  emptyEl.classList.toggle('hidden', products.length > 0);

  for (const p of products) {
    const li = document.createElement('li');
    li.className = 'product-item';
    li.dataset.id = p.id;

    const info = document.createElement('div');
    info.className = 'product-info';

    const name = document.createElement('span');
    name.className = 'product-name';
    name.textContent = p.nome;
    name.title = p.nome;

    const meta = document.createElement('div');
    meta.className = 'product-meta';

    const link = document.createElement('a');
    link.className = 'product-link';
    link.href = p.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = p.url;
    meta.appendChild(link);

    if (typeof p.precoInicial === 'number' && typeof p.preco === 'number') {
      const delta = p.preco - p.precoInicial;
      const pctChange = pct(p.preco, p.precoInicial);
      const span = document.createElement('span');
      if (Math.abs(delta) < 0.005) {
        span.className = 'product-delta same';
        span.textContent = `= ${formatPrice(p.precoInicial)} desde adicionado`;
      } else {
        const up = delta > 0;
        span.className = 'product-delta ' + (up ? 'up' : 'down');
        span.textContent = `${up ? '▲' : '▼'} ${up ? '+' : ''}${formatPrice(delta)} (${pctChange.toFixed(1)}%) vs ${formatPrice(p.precoInicial)}`;
      }
      meta.appendChild(span);
    }

    if (p.nomeInicial && p.nome !== p.nomeInicial) {
      const nChange = document.createElement('span');
      nChange.className = 'product-delta up';
      nChange.textContent = `nome alterado (era: ${p.nomeInicial})`;
      meta.appendChild(nChange);
    }

    info.append(name, meta);

    const price = document.createElement('span');
    price.className = 'product-price';
    price.textContent = formatPrice(p.preco);

    const prio = document.createElement('select');
    prio.className = 'priority-select';
    for (let i = 5; i >= 1; i--) {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = 'P' + i;
      if ((p.prioridade || 3) === i) opt.selected = true;
      prio.appendChild(opt);
    }
    prio.title = 'Prioridade: ' + priorityLabel(p.prioridade || 3);
    prio.addEventListener('change', () => updatePriority(p.id, Number(prio.value)));

    const del = document.createElement('button');
    del.className = 'delete-btn';
    del.type = 'button';
    del.textContent = 'Apagar';
    del.addEventListener('click', () => deleteProduct(p.id));

    li.append(info, price, prio, del);
    listEl.appendChild(li);
  }
}

function renderChanges(payload) {
  const { alteracoes } = payload;
  refreshSummary.innerHTML = '';
  const real = (alteracoes || []).filter(c => c.precoAlterado || c.nomeAlterado || c.erro);
  if (real.length === 0) {
    refreshPanel.hidden = true;
    return;
  }
  refreshPanel.hidden = false;

  for (const c of real) {
    const box = document.createElement('div');
    box.className = 'change' + (c.erro ? ' error' : '');

    const title = document.createElement('div');
    title.className = 'change-title';
    title.textContent = c.nomeNovo || c.nome || c.url;
    box.appendChild(title);

    if (c.erro) {
      const err = document.createElement('div');
      err.className = 'change-line';
      err.textContent = 'Não foi possível verificar: ' + c.erro;
      box.appendChild(err);
    } else {
      if (c.precoAlterado) {
        const line = document.createElement('div');
        line.className = 'change-line';
        const oldSpan = document.createElement('span');
        oldSpan.className = 'old';
        oldSpan.textContent = formatPrice(c.precoAntigo);
        const newSpan = document.createElement('span');
        newSpan.className = 'new';
        newSpan.textContent = ' → ' + formatPrice(c.precoNovo);
        line.append('Preço: ', oldSpan, newSpan);

        if (typeof c.precoAntigo === 'number' && typeof c.precoNovo === 'number') {
          const diff = c.precoNovo - c.precoAntigo;
          const pctV = pct(c.precoNovo, c.precoAntigo);
          const delta = document.createElement('span');
          const up = diff > 0;
          delta.className = 'delta ' + (up ? 'up' : 'down');
          delta.textContent = `  ${up ? '▲' : '▼'} ${up ? '+' : ''}${formatPrice(diff)} (${pctV.toFixed(1)}%)`;
          line.appendChild(delta);
        }
        box.appendChild(line);
      }
      if (c.nomeAlterado) {
        const line = document.createElement('div');
        line.className = 'change-line';
        line.innerHTML = `Nome: <span class="old">${escapeHtml(c.nomeAntigo || '')}</span> → <span class="new">${escapeHtml(c.nomeNovo || '')}</span>`;
        box.appendChild(line);
      }
    }
    refreshSummary.appendChild(box);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function renderPlan(plan) {
  planSummary.innerHTML = '';
  planSchedule.innerHTML = '';
  planUnreachable.innerHTML = '';

  const stat = (label, value, cls) => {
    const d = document.createElement('div');
    d.className = 'plan-stat' + (cls ? ' ' + cls : '');
    d.innerHTML = `<span class="label">${label}</span><span class="value">${value}</span>`;
    return d;
  };

  planSummary.appendChild(stat('Total dos produtos', formatPrice(plan.total)));
  planSummary.appendChild(stat('Já guardado', formatPrice(plan.saved)));

  if (plan.rendimentoReservaNoPrazo > 0) {
    planSummary.appendChild(stat(
      `Reserva rende em ${plan.maxMeses}m (100% CDI ${plan.cdiAnualPct.toFixed(2)}%)`,
      `+${formatPrice(plan.rendimentoReservaNoPrazo)}`,
      'ok'
    ));
  }

  planSummary.appendChild(stat('Falta juntar (hoje)', formatPrice(plan.faltaJuntar)));

  const budgetCls =
    plan.orcamentoMensal <= 0 ? '' :
    plan.orcamentoSuficiente ? 'ok' : 'warn';
  planSummary.appendChild(stat(
    'Seu orçamento mensal',
    plan.orcamentoMensal > 0 ? formatPrice(plan.orcamentoMensal) : '(não definido)',
    budgetCls
  ));

  planSummary.appendChild(stat(
    `Mínimo p/ ${plan.maxMeses} meses (dia)`,
    formatPrice(plan.minimoNecessario.diario)
  ));
  planSummary.appendChild(stat(
    'Mínimo (semana)',
    formatPrice(plan.minimoNecessario.semanal)
  ));
  planSummary.appendChild(stat(
    'Mínimo (mês)',
    formatPrice(plan.minimoNecessario.mensal),
    plan.orcamentoMensal > 0 && !plan.orcamentoSuficiente ? 'warn' : ''
  ));
  planSummary.appendChild(stat(
    'Tempo estimado',
    plan.mesesParaFinalizar > 0 ? `${plan.mesesParaFinalizar} meses` : '—',
    plan.mesesParaFinalizar > plan.maxMeses ? 'warn' : 'ok'
  ));

  if (plan.jurosEstimados > 0) {
    planSummary.appendChild(stat(
      'Juros estimados no período',
      `+${formatPrice(plan.jurosEstimados)}`,
      'ok'
    ));
    planSummary.appendChild(stat(
      'Total aportado (fora rendimento)',
      formatPrice(plan.totalAportado)
    ));
  }

  for (const item of plan.agenda) {
    const li = document.createElement('li');
    const when = document.createElement('span');
    when.className = 'plan-when';
    when.textContent = item.mes === 0 ? 'agora' : `mês +${item.mes}`;

    const name = document.createElement('span');
    name.className = 'plan-name';
    name.textContent = item.nome;
    name.title = `Comprar por volta de ${item.dataEstimada} · prioridade ${priorityLabel(item.prioridade)}`;

    const prio = document.createElement('span');
    prio.className = 'plan-prio';
    prio.textContent = `${priorityStars(item.prioridade)} · ${item.dataEstimada}`;

    const price = document.createElement('span');
    price.className = 'plan-price';
    price.textContent = formatPrice(item.preco);

    li.append(when, name, prio, price);
    planSchedule.appendChild(li);
  }

  if (plan.naoAlcancaveis && plan.naoAlcancaveis.length) {
    const title = document.createElement('strong');
    title.textContent = 'Produtos fora do alcance do plano atual:';
    const ul = document.createElement('ul');
    for (const n of plan.naoAlcancaveis) {
      const li = document.createElement('li');
      li.textContent = `${n.nome} — ${formatPrice(n.preco)}`;
      ul.appendChild(li);
    }
    planUnreachable.append(title, ul);
  }

  if (plan.agenda.length === 0 && plan.naoAlcancaveis.length === 0) {
    planSchedule.innerHTML = '<li style="color:#64748b">Adicione produtos e defina seu orçamento para ver o plano.</li>';
  }
}

// ---------- fetch helpers ----------

async function loadProducts() {
  const r = await fetch('/api/products');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function loadSettings() {
  const r = await fetch('/api/settings');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function loadPlan() {
  const r = await fetch('/api/plan');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function refreshAll() {
  try {
    setStatus('Verificando preços e nomes atualizados...', 'loading');
    const r = await fetch('/api/products/refresh', { method: 'POST' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    renderChanges(data);
    renderProducts(data.produtos);
    const realChanges = (data.alteracoes || []).filter(c => c.precoAlterado || c.nomeAlterado);
    setStatus(
      realChanges.length > 0
        ? `${realChanges.length} produto(s) com alterações desde a última visita.`
        : 'Tudo atualizado — nenhum preço ou nome mudou.',
      realChanges.length > 0 ? 'success' : ''
    );
    await refreshPlan();
  } catch (err) {
    setStatus('Falha ao atualizar: ' + err.message, 'error');
  }
}

async function refreshPlan() {
  try {
    const plan = await loadPlan();
    renderPlan(plan);
  } catch (err) {
    console.error(err);
  }
}

async function addProduct(url, prioridade) {
  setStatus('Lendo página e extraindo produto...', 'loading');
  addBtn.disabled = true;
  try {
    const r = await fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, prioridade })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Erro ' + r.status);
    setStatus(`Adicionado: ${data.nome}`, 'success');
    urlInput.value = '';
    const products = await loadProducts();
    renderProducts(products);
    await refreshPlan();
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    addBtn.disabled = false;
  }
}

async function deleteProduct(id) {
  try {
    const r = await fetch('/api/products/' + encodeURIComponent(id), { method: 'DELETE' });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data.error || 'Erro ' + r.status);
    }
    setStatus('Produto removido.', 'success');
    const products = await loadProducts();
    renderProducts(products);
    await refreshPlan();
  } catch (err) {
    setStatus('Erro ao remover: ' + err.message, 'error');
  }
}

async function updatePriority(id, prioridade) {
  try {
    const r = await fetch('/api/products/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prioridade })
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data.error || 'Erro ' + r.status);
    }
    await refreshPlan();
  } catch (err) {
    setStatus('Erro ao salvar prioridade: ' + err.message, 'error');
  }
}

async function saveSettings(ev) {
  ev.preventDefault();
  const cdiPct = Number(cdiAnnualEl.value);
  const payload = {
    monthlyBudget: Number(monthlyBudgetEl.value) || 0,
    savedAmount: Number(savedAmountEl.value) || 0,
    maxMonths: Math.min(24, Math.max(1, Number(maxMonthsEl.value) || 24)),
    cdiAnnual: Number.isFinite(cdiPct) && cdiPct >= 0 ? cdiPct / 100 : 0
  };
  try {
    const r = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data.error || 'Erro ' + r.status);
    }
    setStatus('Orçamento salvo.', 'success');
    await refreshPlan();
  } catch (err) {
    setStatus('Erro ao salvar orçamento: ' + err.message, 'error');
  }
}

function applySettingsToForm(s) {
  if (s.monthlyBudget) monthlyBudgetEl.value = s.monthlyBudget;
  if (s.savedAmount) savedAmountEl.value = s.savedAmount;
  if (s.maxMonths) maxMonthsEl.value = s.maxMonths;
  if (s.cdiAnnual !== undefined) cdiAnnualEl.value = (s.cdiAnnual * 100).toFixed(2);
}

// ---------- bootstrap ----------

addForm.addEventListener('submit', e => {
  e.preventDefault();
  const url = urlInput.value.trim();
  const prioridade = Number(priorityInput.value) || 3;
  if (url) addProduct(url, prioridade);
});

settingsForm.addEventListener('submit', saveSettings);
refreshBtn.addEventListener('click', refreshAll);

(async function init() {
  try {
    const [settings, products] = await Promise.all([loadSettings(), loadProducts()]);
    applySettingsToForm(settings);
    renderProducts(products);
    await refreshPlan();
    if (products.length > 0) {
      refreshAll();
    }
  } catch (err) {
    setStatus('Erro ao carregar: ' + err.message, 'error');
  }
})();
