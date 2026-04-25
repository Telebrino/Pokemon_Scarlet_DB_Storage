const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
// Pode ser apontado para um disco persistente (ex.: /var/data/data.json no Render)
// via variável de ambiente DATA_FILE. Default = arquivo local na pasta do app.
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');

const DEFAULT_SETTINGS = {
  monthlyBudget: 0,
  savedAmount: 0,
  maxMonths: 24,
  cdiAnnual: 0.1065 // 100% do CDI — ~10,65% ao ano (ajustável)
};

const DAYS_PER_MONTH = 30.4375; // média 365.25/12

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- persistência ----------

function loadData() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return { settings: { ...DEFAULT_SETTINGS }, products: [] };
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    if (!raw.trim()) return { settings: { ...DEFAULT_SETTINGS }, products: [] };
    const parsed = JSON.parse(raw);

    // migração do formato antigo (array -> objeto)
    if (Array.isArray(parsed)) {
      return { settings: { ...DEFAULT_SETTINGS }, products: parsed.map(normalizeProduct) };
    }
    return {
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      products: Array.isArray(parsed.products) ? parsed.products.map(normalizeProduct) : []
    };
  } catch (err) {
    console.error('Erro lendo data.json:', err.message);
    return { settings: { ...DEFAULT_SETTINGS }, products: [] };
  }
}

function normalizeProduct(p) {
  return {
    id: p.id || crypto.randomUUID(),
    nome: p.nome ?? '(sem nome)',
    preco: typeof p.preco === 'number' ? p.preco : null,
    url: p.url,
    criadoEm: p.criadoEm || new Date().toISOString(),
    atualizadoEm: p.atualizadoEm || p.criadoEm || new Date().toISOString(),
    prioridade: Number.isFinite(p.prioridade) ? p.prioridade : 3,
    nomeInicial: p.nomeInicial ?? p.nome ?? null,
    precoInicial: typeof p.precoInicial === 'number'
      ? p.precoInicial
      : (typeof p.preco === 'number' ? p.preco : null),
    history: Array.isArray(p.history) ? p.history : []
  };
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// ---------- parsing ----------

function parsePrice(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return raw;
  let s = String(raw).trim();
  if (!s) return null;

  s = s.replace(/[^\d.,-]/g, '');
  if (!s) return null;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts[parts.length - 1].length === 2) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  }

  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

function firstJsonLdProduct($) {
  const scripts = $('script[type="application/ld+json"]').toArray();
  for (const el of scripts) {
    const txt = $(el).contents().text();
    if (!txt) continue;
    let data;
    try { data = JSON.parse(txt); } catch { continue; }
    const stack = Array.isArray(data) ? [...data] : [data];
    while (stack.length) {
      const item = stack.shift();
      if (!item || typeof item !== 'object') continue;
      if (item['@graph']) stack.push(...item['@graph']);
      const type = item['@type'];
      const types = Array.isArray(type) ? type : [type];
      if (types.some(t => typeof t === 'string' && t.toLowerCase() === 'product')) {
        return item;
      }
    }
  }
  return null;
}

function extractFromJsonLd(product) {
  if (!product) return {};
  const name = typeof product.name === 'string' ? product.name.trim() : null;
  let price = null;
  const offers = product.offers;
  if (offers) {
    const offerList = Array.isArray(offers) ? offers : [offers];
    for (const o of offerList) {
      if (!o) continue;
      const p = o.price ?? o.lowPrice ?? o.highPrice ??
        (o.priceSpecification && o.priceSpecification.price);
      const parsed = parsePrice(p);
      if (parsed !== null) { price = parsed; break; }
    }
  }
  return { name, price };
}

function extractFromMeta($) {
  const pick = (sel, attr = 'content') => {
    const v = $(sel).attr(attr);
    return v ? v.trim() : null;
  };

  const name =
    pick('meta[property="og:title"]') ||
    pick('meta[name="twitter:title"]') ||
    pick('meta[itemprop="name"]') ||
    null;

  const priceRaw =
    pick('meta[property="product:price:amount"]') ||
    pick('meta[property="og:price:amount"]') ||
    pick('meta[itemprop="price"]') ||
    pick('meta[name="twitter:data1"]') ||
    null;

  return { name, price: parsePrice(priceRaw) };
}

function extractFromDom($) {
  const nameSel = [
    '[itemprop="name"]',
    'h1[class*="product" i]',
    'h1[class*="title" i]',
    'h1'
  ];
  let name = null;
  for (const sel of nameSel) {
    const t = $(sel).first().text().trim();
    if (t) { name = t; break; }
  }

  const priceSel = [
    '[itemprop="price"]',
    '[class*="price" i] [class*="value" i]',
    '[class*="price-tag" i]',
    '[class*="price" i]',
    '[data-price]'
  ];
  let price = null;
  for (const sel of priceSel) {
    const el = $(sel).first();
    if (!el || el.length === 0) continue;
    const raw = el.attr('content') || el.attr('data-price') || el.text();
    const parsed = parsePrice(raw);
    if (parsed !== null) { price = parsed; break; }
  }

  return { name, price };
}

async function scrapeProduct(url) {
  const { data: html } = await axios.get(url, {
    timeout: 15000,
    maxRedirects: 5,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    },
    responseType: 'text',
    transformResponse: [d => d]
  });

  const $ = cheerio.load(html);

  const fromLd = extractFromJsonLd(firstJsonLdProduct($));
  const fromMeta = extractFromMeta($);
  const fromDom = extractFromDom($);

  const name =
    fromLd.name ||
    fromMeta.name ||
    fromDom.name ||
    $('title').first().text().trim() ||
    null;

  const price =
    fromLd.price ??
    fromMeta.price ??
    fromDom.price ??
    null;

  return { name, price };
}

// ---------- plano de compras ----------

function simulateSchedule(items, saved, dailyRate, dailyDeposit, hardCap) {
  const queue = items.map(p => ({ ...p }));
  const schedule = [];
  let balance = saved;
  const now = new Date();

  while (queue.length > 0 && balance >= queue[0].preco) {
    const item = queue.shift();
    balance -= item.preco;
    schedule.push({
      id: item.id,
      nome: item.nome,
      preco: item.preco,
      prioridade: item.prioridade,
      dia: 0,
      mes: 0,
      dataEstimada: now.toISOString().slice(0, 10)
    });
  }

  let day = 0;
  while (queue.length > 0 && day < hardCap) {
    day++;
    balance = balance * (1 + dailyRate) + dailyDeposit;
    while (queue.length > 0 && balance >= queue[0].preco) {
      const item = queue.shift();
      balance -= item.preco;
      const d = new Date(now);
      d.setDate(d.getDate() + day);
      schedule.push({
        id: item.id,
        nome: item.nome,
        preco: item.preco,
        prioridade: item.prioridade,
        dia: day,
        mes: Math.round(day / DAYS_PER_MONTH),
        dataEstimada: d.toISOString().slice(0, 10)
      });
    }
  }

  const remaining = queue.map(q => ({ id: q.id, nome: q.nome, preco: q.preco }));
  const lastDay = schedule.length > 0 ? schedule[schedule.length - 1].dia : 0;
  return { schedule, remaining, lastDay };
}

// Busca binária pelo menor aporte diário tal que a simulação termine em <= maxDays.
// Essa é a resposta honesta — considera que a reserva é consumida nas primeiras
// compras e portanto rende menos ao longo do plano.
function requiredDailyForDeadline(items, saved, dailyRate, maxDays) {
  if (items.length === 0) return 0;

  const hardCap = Math.max(maxDays * 4, 365 * 50);

  const zero = simulateSchedule(items, saved, dailyRate, 0, hardCap);
  if (zero.remaining.length === 0 && zero.lastDay <= maxDays) return 0;

  const total = items.reduce((s, p) => s + p.preco, 0);
  let lo = 0;
  let hi = Math.max(total, 1);

  for (let i = 0; i < 25; i++) {
    const sim = simulateSchedule(items, saved, dailyRate, hi, hardCap);
    if (sim.remaining.length === 0 && sim.lastDay <= maxDays) break;
    hi *= 2;
  }

  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const sim = simulateSchedule(items, saved, dailyRate, mid, hardCap);
    if (sim.remaining.length === 0 && sim.lastDay <= maxDays) hi = mid;
    else lo = mid;
  }
  return hi;
}

function computePlan(products, settings) {
  const items = products
    .filter(p => typeof p.preco === 'number' && p.preco > 0)
    .slice()
    .sort((a, b) => {
      if (b.prioridade !== a.prioridade) return b.prioridade - a.prioridade;
      return a.preco - b.preco;
    });

  const total = items.reduce((s, p) => s + p.preco, 0);
  const saved = Math.max(0, Number(settings.savedAmount) || 0);
  const budget = Math.max(0, Number(settings.monthlyBudget) || 0);
  const maxMonths = Math.max(1, Number(settings.maxMonths) || 24);
  const cdiAnnual = Math.max(0, Number(settings.cdiAnnual) || 0);

  const dailyRate = cdiAnnual > 0 ? Math.pow(1 + cdiAnnual, 1 / 365) - 1 : 0;
  const maxDays = Math.round(maxMonths * DAYS_PER_MONTH);
  const hardCap = Math.max(maxDays * 4, 365 * 50);

  // FV da reserva intocada no fim do prazo (para exibir o "quanto sua reserva rende").
  const fvSavedMax = saved * Math.pow(1 + dailyRate, maxDays);

  // Mínimo diário real considerando compounding E consumo parcial da reserva:
  const requiredDaily = requiredDailyForDeadline(items, saved, dailyRate, maxDays);
  const requiredWeekly = requiredDaily * 7;
  const requiredMonthly = requiredDaily * DAYS_PER_MONTH;

  const feasibleBudget = budget <= 0 || budget >= requiredMonthly;

  // Aporte efetivo na simulação: se o usuário informou um orçamento mensal,
  // usamos esse valor (pode acelerar o plano); senão, usamos o mínimo necessário.
  const dailyDeposit = budget > 0 ? budget / DAYS_PER_MONTH : requiredDaily;

  const { schedule, remaining, lastDay } =
    simulateSchedule(items, saved, dailyRate, dailyDeposit, hardCap);
  const monthsToFinish = Math.round(lastDay / DAYS_PER_MONTH);

  let totalDeposited = 0;
  let totalInterest = 0;
  if (lastDay > 0) {
    totalDeposited = dailyDeposit * lastDay;
    // FV acumulado ao fim do plano se nada tivesse sido comprado (só rendimento):
    const fvSavedAtEnd = saved * Math.pow(1 + dailyRate, lastDay);
    const fvDepositsAtEnd = dailyRate > 0
      ? dailyDeposit * (Math.pow(1 + dailyRate, lastDay) - 1) / dailyRate
      : dailyDeposit * lastDay;
    // Juros "poupados" graças ao CDI = (FV se nada fosse gasto) - (total bruto aportado+reserva)
    totalInterest = Math.max(
      0,
      (fvSavedAtEnd - saved) + (fvDepositsAtEnd - totalDeposited)
    );
  }

  return {
    total,
    saved,
    faltaJuntar: Math.max(0, total - saved),
    maxMeses: maxMonths,
    cdiAnualPct: cdiAnnual * 100,
    rendimentoReservaNoPrazo: Math.max(0, fvSavedMax - saved),
    fvReservaNoPrazo: fvSavedMax,
    minimoNecessario: {
      mensal: requiredMonthly,
      semanal: requiredWeekly,
      diario: requiredDaily
    },
    orcamentoMensal: budget,
    orcamentoSuficiente: feasibleBudget,
    aporteDiarioSimulado: dailyDeposit,
    mesesParaFinalizar: monthsToFinish,
    totalAportado: totalDeposited,
    jurosEstimados: totalInterest,
    agenda: schedule,
    naoAlcancaveis: remaining
  };
}

// ---------- endpoints ----------

app.get('/api/settings', (_req, res) => {
  const data = loadData();
  res.json(data.settings);
});

app.put('/api/settings', (req, res) => {
  const data = loadData();
  const body = req.body || {};
  const next = { ...data.settings };
  for (const key of ['monthlyBudget', 'savedAmount', 'maxMonths', 'cdiAnnual']) {
    if (body[key] !== undefined) {
      const n = Number(body[key]);
      if (!Number.isFinite(n) || n < 0) {
        return res.status(400).json({ error: `Valor inválido para ${key}.` });
      }
      next[key] = n;
    }
  }
  if (next.maxMonths < 1) next.maxMonths = 1;
  if (next.cdiAnnual > 1) next.cdiAnnual = next.cdiAnnual / 100; // aceitar 10.65 como %
  data.settings = next;
  saveData(data);
  res.json(next);
});

app.get('/api/products', (_req, res) => {
  const data = loadData();
  res.json(data.products);
});

app.post('/api/products', async (req, res) => {
  const { url, prioridade } = req.body || {};
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Campo "url" é obrigatório.' });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
    if (!/^https?:$/.test(parsedUrl.protocol)) throw new Error('protocolo inválido');
  } catch {
    return res.status(400).json({ error: 'URL inválida.' });
  }

  try {
    const { name, price } = await scrapeProduct(parsedUrl.toString());
    if (!name && price === null) {
      return res.status(422).json({
        error: 'Não foi possível extrair nome e preço dessa página.'
      });
    }

    const now = new Date().toISOString();
    const prio = Number.isFinite(Number(prioridade))
      ? Math.min(5, Math.max(1, Math.round(Number(prioridade))))
      : 3;

    const product = {
      id: crypto.randomUUID(),
      nome: name || '(sem nome)',
      preco: price,
      url: parsedUrl.toString(),
      criadoEm: now,
      atualizadoEm: now,
      prioridade: prio,
      nomeInicial: name || '(sem nome)',
      precoInicial: price,
      history: []
    };

    const data = loadData();
    data.products.unshift(product);
    saveData(data);

    res.status(201).json(product);
  } catch (err) {
    console.error('Erro scraping:', err.message);
    res.status(502).json({ error: 'Falha ao acessar a página: ' + err.message });
  }
});

app.patch('/api/products/:id', (req, res) => {
  const { id } = req.params;
  const { prioridade } = req.body || {};
  const data = loadData();
  const prod = data.products.find(p => p.id === id);
  if (!prod) return res.status(404).json({ error: 'Produto não encontrado.' });

  if (prioridade !== undefined) {
    const n = Number(prioridade);
    if (!Number.isFinite(n)) return res.status(400).json({ error: 'Prioridade inválida.' });
    prod.prioridade = Math.min(5, Math.max(1, Math.round(n)));
  }
  saveData(data);
  res.json(prod);
});

app.delete('/api/products/:id', (req, res) => {
  const { id } = req.params;
  const data = loadData();
  const idx = data.products.findIndex(p => p.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Produto não encontrado.' });
  const [removed] = data.products.splice(idx, 1);
  saveData(data);
  res.json(removed);
});

app.post('/api/products/refresh', async (_req, res) => {
  const data = loadData();
  const now = new Date().toISOString();
  const changes = [];

  const results = await Promise.allSettled(
    data.products.map(p => scrapeProduct(p.url).then(r => ({ id: p.id, ...r })))
  );

  for (let i = 0; i < data.products.length; i++) {
    const prod = data.products[i];
    const result = results[i];
    if (result.status !== 'fulfilled') {
      changes.push({
        id: prod.id,
        url: prod.url,
        nome: prod.nome,
        erro: result.reason && result.reason.message ? result.reason.message : 'erro'
      });
      continue;
    }
    const { name, price } = result.value;
    const newName = name || prod.nome;
    const newPrice = (typeof price === 'number') ? price : prod.preco;

    const nameChanged = newName && newName !== prod.nome;
    const priceChanged = typeof newPrice === 'number'
      && typeof prod.preco === 'number'
      && Math.abs(newPrice - prod.preco) > 0.005;
    const priceAppeared = (prod.preco === null || prod.preco === undefined)
      && typeof newPrice === 'number';

    if (nameChanged || priceChanged || priceAppeared) {
      prod.history.push({
        ts: now,
        nome: prod.nome,
        preco: prod.preco
      });
      const change = {
        id: prod.id,
        url: prod.url,
        nomeAntigo: prod.nome,
        nomeNovo: newName,
        precoAntigo: prod.preco,
        precoNovo: newPrice,
        nomeAlterado: nameChanged,
        precoAlterado: priceChanged || priceAppeared
      };
      prod.nome = newName;
      prod.preco = newPrice;
      prod.atualizadoEm = now;
      changes.push(change);
    }
  }

  saveData(data);
  res.json({ atualizadoEm: now, alteracoes: changes, produtos: data.products });
});

app.get('/api/plan', (_req, res) => {
  const data = loadData();
  res.json(computePlan(data.products, data.settings));
});

app.listen(PORT, () => {
  console.log(`Compra Sorter rodando em http://localhost:${PORT}`);
});
