# Roteiro da demonstração — RODOVAR CONECTA

## Como abrir

```powershell
npm.cmd run demo
```

- Endereço: http://localhost:3005 (pasta separada `data-demo`, não mexe nos dados reais).
- `npm.cmd run demo -- --reset` apaga e recria tudo do zero.
- As contas e a senha de demonstração aparecem no terminal quando o ambiente sobe (usuários `*.demo@rodovar.com.br`).

Cada página já vem com **3 modelos prontos**: fretes em todas as etapas, motoristas bloqueados, frota,
autorizações de coleta, agenda, documentos, solicitações, pagamentos avulsos (chapa, munk, pedágio),
notas e lembretes do Escritório, 3 fichas completas no RH com foto e contracheques, e chapa, munk,
lembrete e prioridade no MONITORA 2XR, 3 rotas na Roteirização, 3 conversas em Mensagens e 3 atendimentos
no Atendimento RH.

**Senhas:** colaboradores de exemplo `Demo@Rodovar2027` · administrador da demonstração `Admin@Demo2027`.
Essas senhas só valem na demonstração (porta 3005), nunca no sistema de verdade.

## Exemplos no sistema real (dados da empresa)

Para apresentar no próprio sistema da empresa, com os exemplos misturados aos dados de verdade.
Com o servidor **ligado** (porta 3001), rode:

```powershell
npm.cmd run exemplos-reais
```

1. Pede a senha do administrador (fica escondida) e a palavra `EXEMPLOS` para confirmar.
2. Faz um **backup completo e verificado** antes de qualquer cadastro. O nome do backup aparece na tela e fica anotado em `data/exemplos-demo/backups-antes-dos-exemplos.txt`.
3. Cria as contas `*.demo@rodovar.com.br` com uma **senha sorteada**, mostrada uma única vez no fim. Anote essa senha.
4. Cadastra os mesmos exemplos da demonstração, todos marcados "(Demo)". Comunicados de exemplo não pedem confirmação de leitura, e só as 3 pessoas de exemplo ganham ficha no RH.

Cuidados:
- A equipe vê os exemplos e pode receber avisos no sino sobre os fretes "(Demo)".
- Os números dos fretes (RDV-…) continuam a numeração da empresa. Use a lista que aparece no fim do comando, em vez dos números das etapas abaixo.
- **Para tirar tudo:** Administração → Backups → restaure o backup do passo 2. Atenção: a restauração volta os dados ao momento do backup. O que a equipe fez de verdade depois disso também é desfeito.
- Rodar de novo não duplica nada: só troca a senha das contas de exemplo e completa o que faltou.

## Passo a passo (é a ordem do vídeo)

| # | Entrar como | Página | O que mostrar |
|---|---|---|---|
| 1 | comercial.demo | Comercial | Cadastrar o frete e enviar para a Expedição |
| 2 | expedicao.demo | Expedição | Assumir, conferir motorista e veículo, liberar para o Monitoramento |
| 3 | monitoramento.demo | Fretes Ativos | Acompanhar da coleta à entrega |
| 4–6 | monitoramento.demo | MONITORA 2XR | Fila ao vivo, detalhe do frete, agenda de chapa, munk e lembretes |
| 7 | emissao.demo | Emissão de Documentos | CT-e, MDF-e e CIOT; o Monitoramento é avisado |
| 8 | financeiro.demo | Financeiro | Adiantamento, saldo e canhoto |
| 9 | tv.demo | Painel TV | Galpão em tempo real, com chapa e munk |
| 10 | galpao.sp.demo | Centro Logístico | Entradas, saídas e transferências |
| 11 | diretoria.demo | Escritório do Gerente | Indicadores e ocorrências |
| 12–14 | administrador | Motoristas Bloqueados, Frota, Autorizações de Coleta | Cadastros de apoio |
| 15–16 | rh.demo | RH · Gestão de Pessoas | Equipe com foto, ficha e contracheques digitais |
| 17 | rh.demo | Atendimento RH | Atendimentos externos em fases diferentes |
| 18 | administrador | Roteirização | Rotas em rascunho, otimizada e publicada |
| 19 | qualquer conta | Mensagens, Mural, Agenda, Sala de Reunião | Comunicação interna |

## Caso completo: do Comercial à Expedição (treinamento da equipe)

Um cliente só, a **Distribuidora Sertão Forte (Demo)**, do primeiro contato até a carga sair do galpão.
Tudo já vem cadastrado; na frente da equipe você faz os passos marcados com **▶ ao vivo**.
Os números da proposta (PF-…) e do frete (RDV-…) aparecem no terminal quando a demonstração sobe.

**A história:** o cliente pediu preço para levar 24 t de alimentos de Feira de Santana para Petrolina.
O Comercial mandou a proposta, o cliente aprovou e o frete foi contratado. No mesmo dia, o Carro da Casa
buscou 6 volumes avulsos do cliente em Salvador, que entraram no galpão e vão juntos na rota para Petrolina.

| # | Entrar como | Página | O que já está pronto | ▶ ao vivo |
|---|---|---|---|---|
| 1 | comercial.demo | Propostas de Frete | 4 propostas: **aprovada** (RODOVAR, Sertão Forte), **enviada** (VL, Supermercados Litoral, 2 rotas), **recusada** (RCK, Química Camaçari, com o motivo) e **rascunho** (RODOVAR, Construtora Horizonte) | Baixar o PDF da aprovada; aprovar a da VL |
| 2 | comercial.demo | Fretes Comercial | Frete da Sertão Forte contratado e enviado à Expedição, com o número da proposta nas instruções | Mostrar o frete e o aviso no sino da Expedição |
| 3 | expedicao.demo | Fretes Expedição | O frete da Sertão Forte na fila, esperando alguém assumir | Assumir frete, preencher motorista e pagamento, liberar |
| 4 | administrador | Frota Rodovar e Autorizações de Coleta | Carro da Casa RDV7B22 com a coleta dos 6 volumes em Salvador para amanhã às 09:00 | Autorizar e reservar o veículo |
| 5 | expedicao.demo | Centro Logístico | Entrada no galpão de Salvador dos 6 volumes, destino Petrolina/PE, com fotos | Mostrar onde ficaram e a saída para a rota |
| 6 | administrador | Roteirização | **Rota Sertão** em rascunho: galpão → coleta em Feira → Juazeiro → Petrolina | Otimizar e publicar para o motorista |
| 7 | monitoramento, emissao, financeiro | Fretes Ativos, Emissão, Financeiro | O caminho que vem depois tem um frete de exemplo em cada etapa (RDV-004 a RDV-013) | Seguir pelas etapas 3 a 6 abaixo |

### Passo a passo detalhado

**1. Proposta (Comercial — `comercial.demo`)**
1. Abra **Propostas de Frete**. No topo: em aberto, aguardando cliente, aprovadas e o valor aprovado.
2. Abra a proposta **aprovada** da Sertão Forte e toque em **PDF**: logo da RODOVAR, filial, rota Feira de Santana → Petrolina, R$ 7.800,00 de frete, mercadoria declarada de R$ 185.000,00, condições e campo de aceite.
3. Mostre a **recusada** (RCK): o motivo fica guardado ("fechou com outra transportadora por preço").
4. ▶ Na proposta **enviada** da VL (Supermercados Litoral), marque **Aprovada**. O valor aprovado do topo sobe na hora.
5. ▶ Abra o **rascunho** da Construtora Horizonte, mude o valor e mostre a prévia ao lado mudando junto.

**2. Frete contratado (Comercial — `comercial.demo`)**
1. Abra **Fretes Comercial** e o frete da **Distribuidora Sertão Forte**: cliente com CNPJ, coleta em Feira de Santana, entrega em Petrolina, 24 t, 26 volumes, R$ 7.800,00 cobrados.
2. Nas instruções está o número da proposta aprovada e o valor da mercadoria: quem pegar o frete sabe de onde ele veio.
3. ▶ Volte em **Propostas de Frete**, abra a proposta da VL que você aprovou no passo 1.4 e toque em **Gerar frete**: cliente, rotas, valores e mercadoria já vêm preenchidos. Informe o endereço da coleta e toque em **Gerar e enviar à Expedição** (sai um frete por veículo).
4. **Alerta de divergência:** se a Expedição ou a Emissão (no CT-e) informar um valor de mercadoria diferente do valor da proposta, o frete ganha uma faixa vermelha e o vendedor e a Expedição recebem aviso no sino.

**3. Expedição (`expedicao.demo`)**
1. Abra **Fretes Expedição** e, no seletor de fila, escolha **Disponíveis na fila**: o frete da Sertão Forte está em **Recebidos**, e o sino mostra o aviso do Comercial.
2. ▶ Abra o frete e clique em **Assumir frete**. O Comercial recebe o aviso de que alguém pegou o frete.
3. ▶ Preencha motorista (CPF e telefone), placa, transportador, valor contratado e pagamento (70% adiantamento / 30% saldo). Marque o checklist.
4. ▶ Anexe a CNH e a comprovação da videochamada, emita a ordem e **libere para o Monitoramento**.
5. Para mostrar o que acontece depois sem esperar, use os fretes prontos: RDV-004 (chegou ao Monitoramento), RDV-006 (na Emissão), RDV-012 (no Financeiro).

**4. Carro da Casa (administrador)**
1. Abra **Frota Rodovar**: o RDV7B22 (Mercedes Atego) é o Carro da Casa, com motorista responsável e capacidade.
2. Abra **Autorizações de Coleta**: a coleta da Sertão Forte (6 volumes, 140 kg) na Av. Tancredo Neves, em Salvador, para o galpão de Simões Filho, amanhã às 09:00.
3. ▶ Clique em **Autorizar e Reservar Veículo** e mostre o histórico de quem autorizou e quando.

**5. Centro Logístico (`expedicao.demo`)**
1. Abra **Centro Logístico**, unidade Salvador: os 6 volumes da Sertão Forte entraram pela coleta do RDV7B22, com fotos, CT-e 8150 e NF-e 55120.
2. No **Mapa Vivo**, o volume já está na **Rua B · rota Nordeste**, endereço B-01, pelo destino (Petrolina/PE). Na aba **Estoque** ele aparece com a foto e o tempo parado.
3. ▶ Clique em **Registrar saída** e mande os volumes para a rota de Petrolina (motorista, placa, doca e foto).

**6. Roteirização (administrador)**
1. Abra a **Rota Sertão** (rascunho): saída do galpão às 05:00 com os 6 volumes, coleta das 24 t em Feira de Santana, entrega parcial em Juazeiro e entrega final em Petrolina, cada uma com horário de recebimento.
2. ▶ Clique em **Otimizar Rota**: ordem, distância e tempo previstos.
3. ▶ Clique em **Publicar Rota**. É ela que o motorista recebe.

**Depois da Expedição:** siga as seções 3 (Fretes Ativos), 5 (Emissão de Documentos) e 6 (Financeiro) abaixo,
com os fretes que já estão em cada etapa.

## Etapas por página

Cada bloco diz **quem entra**, **o que já está cadastrado** e **o que fazer na frente de quem assiste**.
Os nomes terminados em "(Demo)" são os cadastros de exemplo.

### 1. Fretes Comercial — `comercial.demo`
Já cadastrado: RDV-001 em rascunho (Atacadão Recôncavo) e os fretes que a Carla vendeu, em todas as etapas.
1. Abra **Fretes Comercial** e mostre a lista: cada frete tem a etapa em que está.
2. Abra o **RDV-001** (rascunho): cliente, origem, destino, carga e valor cobrado.
3. Crie um frete novo: cliente com CNPJ, cidades de origem e destino, carga, peso e valor.
4. Envie para a Expedição. O sino da Expedição recebe o aviso.
5. Abra **Clientes**: o cliente novo aparece junto com o histórico de fretes dele.

### 2. Fretes Expedição — `expedicao.demo`
Já cadastrado: RDV-002 na fila, RDV-003 assumido e preenchido, RDV-019 e RDV-020 soltos (mesmo destino) e a viagem VG-002 em montagem.
1. Mostre o frete que acabou de chegar do Comercial e o **RDV-002** na fila.
2. Clique em **Assumir** no RDV-002. O Comercial é avisado.
3. Preencha motorista, placa e forma de pagamento (adiantamento e saldo).
4. Abra o **RDV-003** (já preenchido) e libere para o Monitoramento.
5. Selecione **RDV-019 + RDV-020** e use **Consolidar em viagem**: dois fretes num caminhão só.
6. Abra a **VG-002**, escolha o operador e clique em **Liberar viagem para o Monitoramento**.

### 3. Fretes Ativos — `monitoramento.demo`
Já cadastrado: um frete em cada etapa da viagem (RDV-004 a RDV-011) e a viagem VG-001 em andamento.
1. Mostre as colunas: novo para carregar → indo para a coleta → aguardando emissão → em transporte → no local → entregue.
2. Abra o **RDV-004** e avance para "indo para a coleta".
3. No **RDV-008** (documentos prontos), libere **Em transporte**.
4. No **RDV-011** (entregue), anexe o comprovante de entrega (canhoto) e finalize.
5. Mostre a **VG-001**: três fretes de vendedores diferentes no mesmo MDF-e.

### 4. MONITORA 2XR — `monitoramento.demo`
Já cadastrado: chapa, munk, lembretes e prioridade (URGENTE, ALTA e NORMAL) em RDV-004, RDV-015 e RDV-016.
1. Mostre a fila ao vivo ordenada por prioridade.
2. Abra o frete URGENTE: lembrete vencido em destaque.
3. Mostre a agenda de **chapa** (fornecedor, horário, quantidade e valor) e de **munk**.
4. Crie um lembrete novo e mude a prioridade de um frete.

### 5. Emissão de Documentos — `emissao.demo`
Já cadastrado: RDV-006 na fila (terceiro, precisa de CIOT), RDV-007 com CT-e emitido e faltando o MDF-e, e RDV-011/012 com baixa pendente.
1. Clique em **Assumir** no **RDV-006** e mostre que, por ser terceiro, o CIOT é obrigatório.
2. No **RDV-007**, registre o MDF-e. Por ser frota própria, o CIOT é dispensado.
3. Com os documentos prontos, o Monitoramento recebe o aviso.
4. No **RDV-012**, registre a baixa do CT-e. Monitoramento, Comercial e Financeiro são avisados.

### 6. Financeiro — `financeiro.demo`
Já cadastrado: RDV-012 e RDV-013 com adiantamento e saldo, e pagamentos avulsos (chapa em Recife, munk em Maceió, pedágios da VG-001).
1. Mostre os fretes com pagamento a fazer: adiantamento e saldo.
2. Abra o **RDV-012**, registre o pagamento do saldo e anexe o comprovante.
3. Mostre os **pagamentos avulsos** (chapa, munk e pedágio) ligados aos fretes.

### 7. Painel TV — `tv.demo`
Nada a cadastrar: o painel mostra os fretes do dia, chapa e munk em tempo real.
1. Entre com a conta da TV e deixe em tela cheia.
2. Em outra aba, mude a etapa de um frete e mostre o painel atualizando sozinho.

### 8. Centro Logístico — `galpao.sp.demo` (e administrador para Salvador)
Já cadastrado: entradas de coleta e de balcão, uma avaria com foto, uma saída para entrega e as transferências TRF-001 (concluída) e TRF-002 (a caminho).
1. Mostre o estoque por unidade e endereço.
2. Abra a avaria (Tintas Nordeste) com a foto.
3. Abra a **TRF-002** e confira o recebimento.
4. Registre uma entrada nova de mercadoria.

### 9. Escritório do Gerente — `diretoria.demo`
Já cadastrado: 3 notas e lembretes (canhotos pendentes, escala de dezembro, tabela de chapas).
1. Mostre os indicadores da operação e as ocorrências.
2. Abra as notas e marque um lembrete como feito.
3. Abra **Estatísticas** e **Início** para a visão geral da empresa.

### 10. Motoristas Bloqueados — administrador
Já cadastrado: Carlos Eduardo Pinto (BLOQUEADO), Rogério Matos Lima (EM ANÁLISE) e Wellington Souza Reis (LIBERADO).
1. Mostre as três situações e o motivo de cada uma.
2. Pesquise pela placa **QWE1R23**: o sistema avisa que o motorista está bloqueado.
3. Cadastre um motorista novo em análise.

### 11. Frota Rodovar — administrador
Já cadastrado: RDV7A11 Volvo FH 540, RDV7B22 Mercedes Atego e RDV7C33 Fiorino (em manutenção).
1. Mostre os veículos com capacidade, eixos e motorista responsável.
2. Mude a situação de um veículo (disponível, reservado ou manutenção).

### 12. Autorizações de Coleta — administrador
Já cadastrado: coletas para Farma Salvador, Ótica Visão e Pet Shop Litoral.
1. Mostre as autorizações pendentes.
2. Aprove uma autorização e mostre o histórico.

### 13. Roteirização — administrador
Já cadastrado: **Rota Recôncavo** (rascunho, 3 entregas), **Rota Litoral Norte até Aracaju** (otimizada) e **Rota urbana Salvador** (publicada).
1. Abra a rota em rascunho: paradas, horários de entrega e peso de cada uma.
2. Clique em otimizar e mostre a ordem nova, a distância e o tempo.
3. Abra a rota de Aracaju: alertas de capacidade e de horário, se houver.
4. Mostre a rota publicada, que é a que vai para o motorista.

### 14. RH · Gestão de Pessoas — `rh.demo`
Já cadastrado: fichas de toda a equipe; Carla, Eduardo e Mônica com foto, dados completos e 3 contracheques.
1. Mostre a equipe com foto.
2. Abra a ficha da Carla: dados pessoais, contrato e banco.
3. Mostre os contracheques. Entre como `comercial.demo` e mostre que a Carla vê só os dela.

### 15. Atendimento RH — `rh.demo`
Já cadastrado: **Transportes Litoral** (folha de pagamento, em análise), **Mariana Oliveira Santos** (rescisão, com observação) e **Logística Recôncavo** (admissões, recém-cadastrado).
1. Mostre os três atendimentos e a fase de cada um.
2. Abra o da Mariana e mostre a observação registrada.
3. Encaminhe o da Logística Recôncavo para análise.
4. Cadastre um atendimento novo: cliente com CPF ou CNPJ, serviço, referência, valor e vencimento.

### 16. Comunicação — qualquer conta
Já cadastrado: comunicados e enquete no Mural, eventos na Agenda, documentos, 3 conversas em Mensagens e uma sala de reunião.
1. **Mural de Comunicados:** mostre um comunicado e vote na enquete.
2. **Mensagens:** entre como `comercial.demo` e abra a conversa com o Eduardo (Expedição). Responda, e mostre a mensagem chegando na outra conta.
3. **Mensagens · fretes:** cada frete tem o próprio chat, para tratar do assunto sem misturar.
4. **Agenda:** reunião de resultados, treinamento da Emissão e confraternização.
5. **Sala de Reunião:** entre na sala com duas contas para mostrar a chamada de vídeo.
6. **Minhas Solicitações:** abra um pedido (reembolso de pedágio) e mostre o prazo de 48h.

### 17. Administração — administrador
1. Mostre os pedidos de acesso e as contas dos colaboradores.
2. Mostre que cada pessoa só vê as páginas do setor dela (entre com duas contas diferentes).

### 18. Propostas de Frete — `comercial.demo`
Já cadastrado: uma proposta em cada situação (aprovada, enviada, recusada e rascunho) nas três empresas, mais o rascunho da Atacado Olinda.
1. Abra "Propostas de Frete" e toque em "Nova proposta".
2. Escolha a empresa pela logo (RODOVAR, VL ou RCK) e a filial.
3. Busque "Atacado Olinda" na carteira: dados e última rota são preenchidos sozinhos.
4. Informe o valor do frete e o valor da mercadoria (soma das notas) e mostre a prévia ao lado.
5. Toque em "Salvar e baixar PDF" e abra o PDF: logo, número PF-…, rotas, total e campo de aceite.
6. Marque como "Enviada" e depois "Aprovada" para mostrar os números do topo.

O vídeo é gerado com `python scripts/video-demonstracao.py demonstracao/capturas demonstracao/RODOVAR-demonstracao-passo-a-passo.mp4`
(o arquivo `.mp4` e as capturas ficam só no computador, fora do Git).

## Auditoria dos avisos (Comercial → Expedição → Emissão → Financeiro)

Teste automático: `scripts/notification-flow-audit.test.ts` (roda no `npm test`) percorre as 13 etapas do frete e confere quem recebe aviso.

| Etapa | Quem é avisado |
|---|---|
| Comercial envia o frete | Expedição (todos do setor) |
| Expedição assume | Comercial |
| Expedição libera | Monitoramento e Comercial |
| Pede emissão | Emissão e Comercial |
| Documentos emitidos | Monitoramento |
| Coleta / em trânsito / carregado / no local de entrega | Comercial |
| Entrega comprovada | Comercial e Emissão (saldo: Monitoramento e Financeiro) |
| Baixa do CT-e | Monitoramento, Comercial e Financeiro |

Falhas encontradas e corrigidas nesta rodada:
1. O Comercial não era avisado em "carregado" e "no local de entrega".
2. A baixa do CT-e não avisava ninguém — agora avisa Monitoramento, Comercial e Financeiro.
3. A conta do Painel TV aparecia como colaborador no RH — agora fica de fora.
