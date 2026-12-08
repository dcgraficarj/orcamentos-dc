# Estoque compartilhado de carimbos

No site: abra **CARIMBO → Estoque de carimbos**.

O controle separa cada modelo e cor, registra a contagem inicial, entradas, saídas, atendente e referência do pedido. O limite mínimo é definido para cada item. Orçar ou adicionar ao carrinho não altera o estoque.

Os saldos são calculados a partir dos eventos da planilha Google, sob um bloqueio que impede duas gravações simultâneas. Cada operação tem um identificador único: reenviar uma operação pendente não a duplica. A saída é recusada se não houver saldo. Correções de entradas ou saídas geram um estorno e preservam o original; para corrigir a contagem inicial, registre uma entrada ou saída com o motivo.

## Ativar no serviço Google existente

1. Abra o projeto Apps Script que já atende o histórico da loja.
2. Substitua **Code.gs** pelo conteúdo completo de [Code.gs](Code.gs). O mesmo código pode ser copiado dentro da tela de estoque, em **Conexão → Ativar ou atualizar a base Google**.
3. Salve. Em **Implantar → Gerenciar implantações → Editar**, escolha **Nova versão** e implante, mantendo a URL existente.
4. No site, clique em **Usar conexão do histórico**. Se a conexão ainda não estiver preenchida neste computador, informe a mesma URL e chave da equipe.
5. Cadastre cada modelo e cor com a contagem física. Nenhum saldo inicial é inventado.

O serviço preserva a propriedade `PLANILHA_ID`, a chave e o histórico existente. A primeira consulta de estoque cria apenas a aba **EstoqueCarimbosEventos**. Não crie outro projeto nem execute a instalação novamente se o histórico já está configurado.

Se ainda não existe serviço Google, siga a instalação do histórico em [README.md](README.md). Depois conecte a mesma base em cada computador.

## Operação

- **Entrada / Saída:** selecione quantidade e atendente; informe o pedido/recibo quando disponível.
- **Editar cadastro:** corrige modelo, cor e mínimo sem substituir o saldo. Uma alteração simultânea em outro computador exige atualizar antes de tentar novamente.
- **Estornar:** informe o motivo. O estorno de uma entrada é recusado se ele deixar o saldo negativo.
- **Confirmação pendente:** após queda de conexão, use o botão de reenvio. O identificador permanece na sessão até a confirmação.
- **Atualizar saldo:** consulta a base compartilhada. Com a tela aberta e visível, a consulta também ocorre a cada 30 segundos.
- **CSV:** exporta os saldos consultados; não contém chave de acesso.

Sem conexão confirmada, as gravações ficam desabilitadas. Não há um estoque local alternativo que possa divergir entre computadores. A seleção do atendente identifica o responsável informado; não equivale a uma autenticação individual de cada funcionário.

## Validação

Com Node 24 ou superior, execute `npm install` e `npm test` na raiz do repositório. Também é possível informar uma instalação existente com `JSDOM_PATH=/caminho/para/node_modules/jsdom node --test tests/estoque.cjs`.

Os testes usam uma base simulada e cobrem autenticação, saldo compartilhado entre duas telas, saídas concorrentes, estorno, conflitos de edição, reenvio após perda de resposta, proteção de fórmulas e preservação das rotas do histórico.
