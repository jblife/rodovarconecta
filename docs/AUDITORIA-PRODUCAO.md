# Auditoria para produção — RODOVAR CONECTA

Data: 07/12/2026. Os testes de carga e de páginas rodaram no **ambiente de demonstração** (porta 3005, dados de teste), nunca nos dados da empresa.

## Resumo

| Item | Resultado |
|---|---|
| Erros de código (TypeScript) | Nenhum |
| Testes automáticos | 170 passando, 0 falhando (2 pulados: precisam do portal na porta 3000) |
| Verificador de código (ESLint) | Sem erros (1 ajuste de configuração) |
| 27 páginas abertas como Administrador | Todas carregaram com conteúdo, **0 erros** no navegador e no servidor |
| 50 pessoas ao mesmo tempo, 90 s | 9.590 pedidos (106/s), **0 erros de servidor**, 95% em até 0,42 s |
| Memória com 50 pessoas + vídeos de 40 MB | 96 MB → pico de 308 MB |

## Corrigido nesta auditoria

1. **Vídeos do Mural guardados inteiros na memória (risco de queda).** Cada envio (até 300 MB) ficava todo na memória antes de ir para o disco. Vários envios ao mesmo tempo podiam derrubar o servidor. Agora o vídeo é gravado no disco **em partes, enquanto chega**. Testado com envios de 40 MB durante a carga. (`src/server/muralVideos.ts`)
2. **Abertura do portal baixava o pacote de PDF sem necessidade.** Uma peça do carregamento sob demanda caiu dentro do pacote do jsPDF, e toda abertura baixava 400 KB (130 KB compactados) a mais. Agora o PDF só é baixado quando alguém gera um PDF. (`vite.config.ts`)
3. **Plano B dos backups.** O backup diário é verificado, mas ficava só no mesmo disco do servidor. Agora cada backup conferido pode ser **copiado automaticamente para uma segunda pasta** (OneDrive/Google Drive sincronizado, HD externo ou pasta de rede). A tela Administração → Backups mostra se a cópia está em dia ou se falhou. Para ligar, coloque no `.env`:
   `RODOVAR_BACKUP_COPY_DIR=C:\Users\<usuário>\OneDrive\Backups-RODOVAR`
   (`src/server/adminBackups.ts`, `src/components/AdminBackupsPanel.tsx`)
4. **Tabela da Proposta de Frete:** respiro de 4 mm nas laterais. O "Total" e os valores não encostam mais na borda.
5. ESLint: `AbortController` reconhecido (era só configuração).

## O que já estava pronto (conferido)

- **Páginas sob demanda:** cada página só é baixada quando é aberta (25 páginas carregadas assim). A abertura traz só login, início e menu.
- **Servidor que se recupera sozinho:** o supervisor (`npm start`) religa o servidor se ele cair (espera de 2 s a 30 s) e se travar (3 verificações de saúde sem resposta, a cada 20 s). Registro em `data/logs/supervisor.log`.
- **Backup automático diário** no horário configurado, conferido arquivo por arquivo (SHA-256), guardando os últimos N. Também faz backup na hora se passar 26 h sem um.
- **Gravação de dados agrupada** (vários salvamentos viram uma gravação) e fretes divididos em vários arquivos.
- **Limites de proteção:** anti-spam de mensagens (por pessoa), anexos de até 10 MB nas mensagens, 25 MB por envio comum, 64 KB nas rotas públicas do GPS.
- **Permissões por setor:** conferidas na carga (pedidos fora do setor recebem bloqueio, como esperado).

## Pendências que dependem de decisão ou de equipamento (não são código)

Para um sistema durar 10 anos, estes pontos importam mais que o código:

1. **Ligar a cópia de segurança fora do disco** (item 3 acima). Sem isso, se o disco queimar, perdem-se os dados **e** os backups.
2. **Endereço externo fixo.** O link `trycloudflare.com` é gratuito e temporário: caiu duas vezes hoje e muda a cada vez. Para produção, use um túnel nomeado da Cloudflare (conta gratuita + domínio da empresa) ou hospede o servidor.
3. **Segundo servidor ou banco na nuvem.** Hoje tudo roda em um computador. O sistema já sabe replicar no banco Neon (Postgres), mas `DATABASE_URL` não está configurado. Com ele, um segundo computador sobe com os mesmos dados se o principal parar.
4. **Equipamento:** nobreak no computador servidor, Windows sem suspensão/reinício automático nas horas de trabalho, e o servidor ligado por `npm start` (supervisor), não por `npm run dev`.
5. **Manutenção anual:** atualizar Node.js e as bibliotecas uma vez por ano, rodando `npm test` e `npm run build` antes de colocar no ar.
6. **Teste de restauração** a cada 3 meses: restaurar um backup no ambiente de demonstração para provar que ele funciona.

## Como repetir esta auditoria

```
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

O teste de carga usou 50 contas `cargaNN.teste@rodovar.com.br`, que existem **só** no ambiente de demonstração.
