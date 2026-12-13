# Auditoria visual e de código — RODOVAR CONECTA

Data: 08/12/2026. Feita no ambiente de demonstração (porta 3005) como Administrador, em celular (375 × 812) e computador (1280 × 800).

## Resultado da varredura das páginas

Todas as páginas foram abertas no celular. Em todas: **nenhuma tela quebrou**, **nada passou da largura da tela** e **nenhum erro no navegador**.

Início, Estatísticas, Clientes, Painel TV, Motoristas Bloqueados, Escritório do Gerente, RH, MONITORA 2XR, Mural,
Comercial, Propostas, Expedição, Fretes Ativos, Roteirização, Frota, Autorizações de Coleta, Emissão, Centro Logístico,
Solicitações, Financeiro, Agenda, Documentos, Equipe, Mensagens, Sala de Reunião, Perfil, Administração e Ajuda.

(Atendimento RH abre o Perfil para o Administrador porque essa página é só do RH. Isso já era assim.)

## O que foi encontrado e o que foi feito

| # | Problema | Onde | Correção |
|---|---|---|---|
| 1 | No celular, o cabeçalho com foto, descrição e nome do usuário ocupava a **primeira tela inteira**: o trabalho só aparecia depois de rolar | Expedição, Fretes Ativos, Comercial, Centro Logístico, Propostas | Cabeçalho compacto no celular (só título e botões). O nome do usuário já aparece no topo |
| 2 | O painel "Viagens consolidadas" ocupava a **segunda tela** antes da fila | Expedição, Fretes Ativos | Começa fechado no celular, um toque abre |
| 3 | Sete filtros empilhados no celular empurravam a fila para baixo | Expedição | Busca, período e etapa à vista; o resto em "Mais filtros" |
| 4 | Botões do galpão pequenos e com textos longos, ruins de tocar com luva | Centro Logístico | 3 botões grandes lado a lado: **Entrada, Saída, Transferir**. "Atualizar" some no celular (a tela já se atualiza sozinha a cada 20 s) |
| 5 | Botões de ação dos cartões com cerca de 28 px de altura | Propostas | 44 px no celular |
| 6 | Botões, cores e etiquetas diferentes em cada tela | Todas | Kit visual único (`docs/KIT-VISUAL.md`) |

No computador as telas continuam como antes, com os textos completos.

## Próximas melhorias recomendadas (por prioridade)

1. **Fretes Ativos (Monitoramento):** no celular, 5 cartões de números vêm antes da lista. Trocar por uma linha de "o que fazer agora" (ex.: "3 para carregar · 10 pendentes"), com toque para filtrar.
2. **Expedição, detalhe do frete:** a janela tem muitas abas e campos; no celular, mostrar primeiro só o que falta preencher (a lista de pendências já existe no servidor).
3. **Financeiro:** a página é a mais longa (cerca de 9 mil caracteres na primeira carga). Agrupar por "pagar hoje / esta semana / depois".
4. **Painel TV e Escritório do Gerente:** muitos números ao mesmo tempo. Destacar 3 indicadores e esconder o resto atrás de "ver mais".
5. Migrar aos poucos os botões antigos para o `Botao` do kit, sempre que a tela for mexida (sem reescrever tudo de uma vez).

## Código: divisão dos arquivos gigantes

| Arquivo | Antes | Depois | O que saiu |
|---|---|---|---|
| `server.ts` | 3.053 linhas | 2.299 | Imagens da marca (avatar, logo, ícones do app) → `src/server/brandImages.ts`; validação de imagens enviadas → `src/server/imageValidation.ts` |
| `src/App.tsx` | 4.390 linhas | 4.131 | 23 páginas sob demanda → `src/app/lazyPages.ts`; endereços das páginas → `src/app/appRoutes.ts`; ajuste de datas antigas → `src/lib/normalize2027.ts` |

As rotas do servidor já estavam divididas por módulo (Comercial, Expedição, Emissão, Financeiro etc. em `src/server/routes/`).
O que sobra no `App.tsx` é a tela principal (menu, cabeçalho e janelas), que depende de muitos dados ao mesmo tempo.
Dividir isso com segurança exige ir por partes, com teste depois de cada uma. Sugestão de ordem: janelas (modais) → menu lateral → cabeçalho.

Conferido depois da divisão: TypeScript sem erros, ESLint sem erros, **175 testes (173 passando, 0 falhando, 2 pulados)**, build de produção e todas as páginas abrindo.

## Testes e alertas novos

- **Fluxo completo começando na proposta** (`scripts/fluxo-proposta-ate-financeiro.test.ts`): proposta → aprovada → gerar frete → Expedição → Monitoramento → Emissão com valor da carga divergente → entrega com canhoto → baixa → Financeiro. Usa as mesmas chamadas que as telas fazem.
- **Regra da divergência** (`scripts/merchandise-divergence.test.ts`).
- **Verificação no GitHub** (`.github/workflows/verificacao.yml`): a cada envio roda TypeScript, ESLint, todos os testes e o build. Para rodar no computador: `npm run verificar`.
- **Alerta de erro:** uma tela que quebra na mão de alguém, ou uma falha do servidor, avisa o Administrador no sino **já na primeira vez** (antes eram 3 vezes em 10 minutos). Se o servidor cair e o supervisor religar, o Administrador também recebe o aviso, com a hora da queda.
