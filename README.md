# RODOVAR CONECTA

Portal corporativo da **Transportadora RODOVAR**: comunicação interna, ciclo completo do frete
(Comercial → Expedição → Monitoramento → Financeiro), frota própria, clientes, motoristas e gestão.
Funciona no computador e no celular (PWA instalável em Android e iPhone).

> Software de uso interno da RODOVAR. Código proprietário — não redistribuir.

## Principais módulos

| Módulo | O que faz |
|---|---|
| Início | Atalhos conforme as permissões, comunicado em destaque, notícias da estrada |
| Mural | Comunicados, enquetes e notícias automáticas (robô de notícias sem API paga) |
| Fretes Comercial / Expedição / Ativos | Frete único passando pelos setores, Ordem de Coleta em PDF, documentos, ocorrências |
| Clientes | Carteira, rastreio ao vivo, canhotos e histórico |
| Rastreio público | Link sem senha para o cliente acompanhar o frete (`/rastreio/<token>`) |
| Motoristas Bloqueados | Cadastro e barreira automática de CPF/placa no frete |
| Escritório do Gerente | Ocorrências, lembretes, checklist do galpão e anotações |
| Frota Rodovar / Autorizações de Coleta | Veículos próprios e liberação do "carro da casa" (Diretoria e Gerência) |
| Roteirização | Rotas com paradas e clima da viagem (Open-Meteo) |
| Financeiro / Solicitações | Adiantamentos, saldos, comprovantes e requisições de pagamento |
| Painel TV | Quadro de fretes para a TV do galpão (liberação manual) |
| Administração | Usuários, permissões por página, unidades (filiais), backups |

## Tecnologia

- **Frontend:** React 19 + Vite + TypeScript + Tailwind CSS
- **Servidor:** Node.js (Express) em `server.ts`, rotas em `src/server/`
- **Banco:** PostgreSQL (Neon ou servidor próprio). Sem `DATABASE_URL`, usa arquivos locais em `data/` (modo desenvolvimento)
- **Testes:** `node:test` em `scripts/*.test.ts`

## Estrutura

```
server.ts            servidor Express (API + arquivos do build)
neon.ts              acesso ao PostgreSQL
src/
  components/        telas e componentes React
  lib/               regras compartilhadas (permissões, API, PDF, unidades…)
  server/            rotas e motores do servidor (fretes, mural, frota, rastreio…)
  types/             tipos TypeScript
public/              imagens, ícones, manifest e service worker
scripts/             testes automatizados e utilitários
docs/                guias de implantação
api/                 entrada para Vercel (opcional)
```

## Como rodar

Requisitos: **Node.js 22+** (veja `.nvmrc`).

```bash
npm install
cp .env.example .env        # ajuste as variáveis (DATABASE_URL é opcional em desenvolvimento)
npm run dev                 # desenvolvimento: http://localhost:3000
```

Produção (rede local ou servidor):

```bash
npm ci
npm run build
npm start                   # ouve em 0.0.0.0:3000 por padrão (HOST/PORT no .env)
```

Em produção são **obrigatórios** `SESSION_SECRET` (32+ caracteres) e, recomendado, `DATABASE_URL`.
Guia completo: [docs/DEPLOY-SERVIDOR.md](docs/DEPLOY-SERVIDOR.md).

## Scripts

| Comando | Uso |
|---|---|
| `npm run dev` | Servidor de desenvolvimento com recarga do frontend |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm start` | Sobe o build em modo produção |
| `npm run lint` | Checagem de tipos (TypeScript) |
| `npm test` | Testes automatizados |

## Variáveis de ambiente

Todas estão documentadas em [.env.example](.env.example). As principais:

- `DATABASE_URL` — PostgreSQL
- `SESSION_SECRET` — segredo das sessões (obrigatório em produção)
- `RODOVAR_RH_ENCRYPTION_KEY` — criptografia dos dados de RH (guarde junto com o backup)
- `PORT` / `HOST` — porta e interface do servidor

## Segurança e dados

- **Nunca** versione `.env`, a pasta `data/`, `backups/` ou arquivos enviados pelos usuários (`public/uploads/`). O `.gitignore` já cuida disso.
- Permissões por página ficam em `src/lib/permissions.ts` e `src/lib/accessPolicy.ts`.
- Gerência oficial: definida em `OFFICIAL_MANAGER_FIRST_NAMES` (`src/lib/permissions.ts`).
