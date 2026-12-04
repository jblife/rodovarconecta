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
lembrete e prioridade no MONITORA 2XR.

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
