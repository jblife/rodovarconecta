# Kit visual RODOVAR CONECTA

Padrão único para telas novas e para as telas antigas quando forem mexidas.
Componentes em `src/components/ui/kit.tsx`. Regras de celular em `src/index.css` (bloco "Kit visual").

## Cores

| Uso | Cor | Onde |
|---|---|---|
| Marca (fundo escuro) | `#080B0D` | cabeçalhos, botão principal |
| Marca (destaque) | `#FFD400` | texto do botão principal, chamadas |
| Ouro | `#B8860B` | números de protocolo |
| Fundo de campos | `#F3F5F7` | filtros e campos |
| Concluir / dar certo | verde `emerald-600` | aprovar, gerar, confirmar |
| Risco | vermelho `red-600` | só para erro, divergência e exclusão |

Vermelho nunca é decoração: se aparece, é porque alguém precisa agir.

## Componentes

```tsx
import { Botao, Cartao, Etiqueta, CabecalhoPagina, Vazio } from './ui/kit';

<Botao variante="sucesso" icone={<Truck />} carregando={salvando}>Gerar frete</Botao>
<Etiqueta tom="atencao">Aguardando cliente</Etiqueta>
<CabecalhoPagina setor="Comercial" titulo="Propostas de Frete" descricao="..." acoes={<Botao>Nova</Botao>} />
```

- **Botao**: variantes `primario` (preto/amarelo), `marca` (amarelo), `sucesso`, `perigo`, `secundario`, `fantasma`. Tamanhos `sm`, `md`, `lg`. Mostra "carregando" sozinho e bloqueia clique duplo.
- **Cartao**: caixa branca padrão, com `destaque="alerta"` ou `"sucesso"`.
- **Etiqueta**: situação (`neutro`, `info`, `sucesso`, `atencao`, `perigo`, `marca`).
- **CabecalhoPagina**: título da página. No celular mostra só título e ações.
- **Vazio**: lista sem itens, com texto e ação.
- **DivergenciaMercadoriaAlert** (`ui/DivergenciaMercadoriaAlert.tsx`): faixa vermelha de divergência da mercadoria.

## Celular primeiro (regras)

1. **Toque de 44 px no mínimo.** Botões do kit já vêm assim no celular e ficam compactos no computador.
2. **A ação principal aparece na primeira tela.** Cabeçalhos com a classe `rv-hero` escondem a descrição (`rv-hero-desc`) e o crachá do usuário (`rv-hero-user`) no celular.
3. **Filtros secundários atrás de "Mais filtros".** No celular ficam à vista só a busca, o período e a etapa.
4. **Painéis de apoio começam fechados no celular** (ex.: Viagens consolidadas). Um toque abre.
5. **Rótulo curto no celular, completo no computador:** `<span className="sm:hidden">Entrada</span><span className="hidden sm:inline">Registrar entrada</span>`.
6. **Nada passa da largura da tela** (regra global já existente no `index.css`).

## Onde já está aplicado

| Tela | O que mudou |
|---|---|
| Propostas de Frete | Botões do kit, toque de 44 px, cabeçalho compacto, janela "Gerar frete" |
| Fretes Expedição | Cabeçalho compacto, "Mais filtros", viagens fechadas no celular |
| Fretes Ativos | Cabeçalho compacto, viagens fechadas no celular |
| Fretes Comercial | Cabeçalho compacto |
| Centro Logístico | Cabeçalho compacto, 3 botões grandes (Entrada, Saída, Transferir) no celular |
| Emissão de Documentos | Campo "Valor da carga" no CT-e e faixa de divergência |
