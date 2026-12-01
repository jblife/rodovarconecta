# Auditoria de escala e segurança — RODOVAR CONECTA para 100 mil colaboradores

Data: 01/12/2026 · Ambiente de teste: cópia isolada do sistema, banco **PostgreSQL 16**, **100.020 contas**
(100 mil sintéticas + as reais), neste PC (desktop, um único processo Node). Nenhum dado oficial foi alterado.

## 1. Resultado geral

| Item | Antes | Depois |
|---|---|---|
| Login | 4,7 a 17 s | **0,25 s** |
| Lista de colaboradores baixada por cada pessoa ao abrir o app | **87 MB** | **1,3 MB** (≈150 KB comprimida) |
| Sino de notificações | **134 a 162 s** | **0,25 a 1,6 s** |
| Solicitações (lista de atendentes do RH) | 1,1 MB | < 1 KB |
| Agenda, 50 pessoas ao mesmo tempo | 4,6 s cada | 0,24 s |
| Estatísticas do diretório, 50 ao mesmo tempo | 3,6 s cada | 0,15 s |
| Busca de colaboradores, 50 ao mesmo tempo | 4,8 s cada | ~1 s (busca em 100 mil nomes) |
| Publicar comunicado para **todos** (100 mil) | — | **0,5 s** |
| 1.000 requisições simultâneas (mistura das telas) | 35 s, com erros | **6,6 s, zero erros** (~150 req/s) |
| Gravações de avisos no banco | 220 mil consultas soltas, falhando | em lotes de 400, 1 conexão, sem falhas |
| Migração das 100 mil contas para o PostgreSQL | — | ~2 min (≈1.000 contas/s), recuperação pelo banco testada |

## 2. Problemas encontrados e corrigidos

1. **Sino travava minutos** — cada aviso de prazo financeiro era gravado um a um (3 consultas por aviso) para toda
   a equipe de Financeiro/Monitoramento. Com milhares de pessoas, isso lotava as conexões do banco e todas as outras
   consultas esperavam. *Correção:* gravação em lotes de 400 numa única conexão + "aviso por público": para públicos
   grandes (> 300 pessoas) fica um modelo único e cada pessoa recebe o seu aviso só quando abre o sino.
2. **`ALTER TABLE` a cada abertura do sino** — comando de estrutura (bloqueio exclusivo da tabela) rodava em toda leitura.
   *Correção:* roda no máximo uma vez por inicialização.
3. **Cada gravação reenviava todos os usuários ao banco** (~150 MB por alteração com 100 mil contas).
   *Correção:* cada usuário já é gravado em sua linha (`rodovar_users`); o backup geral guarda só a contagem.
   Verificado que todas as alterações de usuário (aprovação, senha, permissões, perfil, exclusão, migração) gravam a linha.
4. **Lista de colaboradores com 87 MB para todo mundo** — *Correção:* até 3.000 pessoas continua igual; acima disso o app
   recebe um subconjunto prioritário (a pessoa, a liderança, o mesmo setor/unidade), e Diretório, Mensagens e
   Administração buscam no servidor com paginação ("Mostrar mais"/"Carregar mais"). Números do diretório calculados
   sobre todas as contas.
5. **Verificação de sessão percorria as 100 mil contas em toda requisição** (montava a lista de autorizados e procurava
   o usuário um a um — ~30% do processador). *Correção:* índices (conjunto e mapa) refeitos só quando a lista muda.
6. **Agenda recalculava o público de cada evento a cada abertura** e os lembretes cresciam ao quadrado em eventos para
   "Todos". *Correção:* contagem em cache, aviso por público, rodada de lembretes no máximo a cada 5 min.
7. **Avisos da Agenda e das Solicitações nunca eram limpos** (cresciam para sempre no arquivo e no backup do banco).
   *Correção:* até 100 por pessoa; lidos com mais de 90 dias saem.
8. **Sem compressão nas respostas da API** — *Correção:* gzip para respostas grandes (sem travar o servidor) e no nginx.
9. **Atualização automática agressiva** (cada app aberto consultava o servidor a cada 15–30 s) — *Correção:* em empresas
   grandes, as atualizações gerais ficam 4x mais espaçadas e a lista de colaboradores a cada 5 min.
10. **Migração inicial não levava o histórico de auditoria** para o PostgreSQL — corrigido (223/223 registros).
11. **Pacote de dados levava senhas iniciais em texto puro** (`senhas-iniciais-*.json`) e cópias `.bak` — removidos do
    pacote; o instalador apaga esses arquivos se aparecerem.

## 3. Segurança verificada

- **201 rotas da API** testadas sem login: nenhuma rota privada respondeu. As 11 que respondem são públicas de propósito
  (login, saúde do sistema, configuração visual da tela de entrada, webhook do RH que exige assinatura).
- **Colaborador comum** contra todas as rotas de administração: todas recusaram.
- **Arquivos do servidor** (`.env`, banco em `data/`, chave do RH, código, `.git`, backups): nenhum é baixável pela URL;
  anexos e fotos exigem login.
- **Configuração pública**: sem senhas, chaves, e-mails ou documentos.
- **Bloqueio de login por excesso de tentativas**: funcionando (disparou durante o próprio teste de carga).
- Testes automáticos: **92/92** passando.

## 4. Capacidade e limites (honesto)

- Um servidor com o sistema atual atende **~150 requisições por segundo** neste PC, com 100 mil contas carregadas
  (~1 GB de memória). Com as atualizações automáticas espaçadas, isso cobre **alguns milhares de pessoas usando ao mesmo
  tempo**. Um servidor com processador mais forte (4–8 núcleos rápidos, 4–8 GB de RAM) rende proporcionalmente mais.
- **Limite estrutural:** o sistema roda em **um único processo** (o estado fica em memória). Para dezenas de milhares de
  pessoas *simultâneas* (não cadastradas — simultâneas), o próximo passo é dividir em vários processos com o estado no
  PostgreSQL/Redis. Isso é um projeto de arquitetura à parte, não um ajuste.
- Outros avisos enviados para equipes inteiras (ocorrência sem responsável → todo o Monitoramento; frete novo → todo o
  Financeiro; solicitação → todo o RH) já gravam em lote, mas ainda criam um aviso por pessoa; se essas equipes chegarem
  a milhares de pessoas, convém aplicar a eles o mesmo "aviso por público".
- Não testado: aparelhos físicos (feito em navegador simulando celular) e rede externa real de 100 mil acessos.

## 5. Recomendações para produção

1. Servidor dedicado Linux + PostgreSQL (instalador em `deploy/instalar-ubuntu.sh`), com HTTPS (certbot).
2. Backup diário do banco (`pg_dump`) e da pasta `data/`, guardado fora do servidor; chave do RH num cofre de senhas.
3. Monitorar memória e tempo de resposta nas primeiras semanas; aumentar CPU antes de aumentar o número de pessoas simultâneas.
4. Ajustes opcionais por variável de ambiente: `RODOVAR_EMPLOYEE_LIST_LIMIT` (padrão 3000) e `RODOVAR_LAZY_AUDIENCE` (padrão 300).
