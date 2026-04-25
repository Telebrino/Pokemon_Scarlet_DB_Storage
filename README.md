# Compra Sorter

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Telebrino/Pokemon_Scarlet_DB_Storage)

API + site que:
1. Lê links de produtos, extrai **nome** e **preço** automaticamente.
2. Mantém uma **lista persistente** com opção de apagar itens.
3. Pergunta seu **orçamento mensal**, quanto já está **guardado** e a **prioridade** (1 a 5) de cada item.
4. Monta um **plano de compras** até 24 meses: quanto investir por dia/semana/mês e em que mês cada produto é comprado, respeitando a prioridade.
5. A cada visita **reescaneia os links** — preço e nome que mudaram são registrados no histórico e exibidos como alteração.

## Como rodar

```bash
npm install
npm start
```

Abra http://localhost:3000

## Deploy online (Render.com — grátis)

1. Clique no botão **Deploy to Render** acima (ou acesse https://render.com/deploy?repo=https://github.com/Telebrino/Pokemon_Scarlet_DB_Storage).
2. Logue com GitHub e autorize o Render a ler o repo.
3. O Render lê `render.yaml`, faz `npm install`, sobe o serviço e dá um URL fixo no formato `https://compra-sorter-XXXX.onrender.com`.
4. Esse URL é permanente — pode compartilhar.

**Caveats do free tier:**

- **Cold start**: depois de ~15 min ocioso, o serviço hiberna. A primeira requisição leva ~30s para acordar; as seguintes são rápidas.
- **Persistência**: o filesystem é **efêmero** — `data.json` é resetado a cada redeploy/restart. Para manter a lista entre reinícios:
    - Assine um disco persistente no Render (~ US$ 1/mês para 1 GB), descomente o bloco `disk:` em `render.yaml` e descomente `DATA_FILE: /var/data/data.json` em `envVars`.
    - Ou troque o storage para um banco hospedado (Supabase Postgres ou Upstash Redis no plano free) — exige uma pequena refatoração.

A variável de ambiente `DATA_FILE` permite apontar o `data.json` para qualquer caminho (ex.: um volume montado).

## API

### Produtos
- `GET  /api/products` — lista
- `POST /api/products` — body `{ "url", "prioridade" }` — scraping + salva
- `PATCH /api/products/:id` — body `{ "prioridade" }` — altera prioridade
- `DELETE /api/products/:id` — remove
- `POST /api/products/refresh` — rescaneia todos, registra mudanças e retorna `{ alteracoes, produtos }`

### Orçamento
- `GET  /api/settings`
- `PUT  /api/settings` — body `{ "monthlyBudget", "savedAmount", "maxMonths", "cdiAnnual" }`
  - `cdiAnnual` é o CDI anual em fração (ex.: `0.1065`); valores > 1 são interpretados como % (ex.: `10.65` → `0.1065`).

### Plano
- `GET  /api/plan` — retorna `{ total, saved, faltaJuntar, minimoNecessario: {diario, semanal, mensal}, orcamentoMensal, orcamentoSuficiente, mesesParaFinalizar, agenda, naoAlcancaveis }`

## Algoritmo do plano (com 100% do CDI)

- Produtos são ordenados por **prioridade desc** e depois por **preço asc**.
- **Compounding diário**: taxa diária = `(1 + cdiAnual)^(1/365) − 1`. A cada dia o saldo e os aportes rendem essa taxa.
- Simulação dia a dia: o saldo começa em `guardado`; a cada dia recebe `aporteDiário = orçamentoMensal / 30.4375` (ou o mínimo calculado, se nenhum orçamento foi informado) e rende a taxa diária; sempre que cobre o próximo item da fila, compra.
- **Mínimo diário necessário**: calculado por busca binária — o menor valor de aporte diário tal que a simulação (com reserva sendo consumida nas primeiras compras) termina dentro do `maxMonths`. Isso é mais preciso do que a fórmula fechada de anuidade, porque a reserva gasta não rende mais.
- **Mínimo semanal** = diário × 7. **Mínimo mensal** = diário × 30.4375.
- `rendimentoReservaNoPrazo` mostra quanto o valor guardado *renderia sozinho* se ficasse parado durante `maxMonths`, para o usuário ver o "trabalho" do dinheiro.
- `jurosEstimados` é o rendimento total que o plano gera (reserva + aportes) ao longo do período.
- Se o orçamento mensal informado for menor que o mínimo mensal necessário, o painel mostra o aviso em amarelo.

## Histórico e alterações

Cada produto guarda `nomeInicial`, `precoInicial` e um array `history` com snapshots anteriores sempre que o nome ou preço muda.

Ao abrir o site, o frontend chama `POST /api/products/refresh` e exibe um resumo das mudanças desde a última visita (variação em R$ e em %).

## Armazenamento

Tudo em `data.json` no formato:

```json
{
  "settings": { "monthlyBudget": 0, "savedAmount": 0, "maxMonths": 24 },
  "products": [
    {
      "id": "...",
      "nome": "...", "nomeInicial": "...",
      "preco": 0, "precoInicial": 0,
      "url": "...", "prioridade": 3,
      "criadoEm": "...", "atualizadoEm": "...",
      "history": [{ "ts": "...", "nome": "...", "preco": 0 }]
    }
  ]
}
```

Apague o arquivo para zerar tudo.
