# Estoque compartilhado de carimbos

O painel usa a mesma planilha privada e as mesmas credenciais do Histórico de orçamentos. Saldo, entradas, saídas, edição e exclusão passam pela base compartilhada. A tela atualiza ao abrir a aba Carimbo, voltar à página ou a cada 15 segundos enquanto a aba Carimbo estiver aberta na guia visível. O botão **Atualizar saldo** também consulta a base.

## Ativação

1. No projeto do Apps Script da loja, substitua o conteúdo de `Code.gs` pelo script atualizado. A aba **Histórico** oferece o botão para copiar o código. Se o Histórico já funciona, abra **Implantar → Gerenciar implantações**, edite o app da Web existente, selecione **Nova versão** e implante. A URL, a chave e a planilha existentes são reaproveitadas. Para uma primeira implantação, siga [Histórico compartilhado](README.md).
2. Em cada computador, abra **Carimbo → Estoque de carimbos → Conectar estoque compartilhado**. Informe a mesma URL e a mesma chave privada no Histórico e clique **Conectar**.
3. No computador que contém os saldos locais corretos, selecione o atendente e clique **Iniciar com o estoque deste computador**. Essa ação só funciona enquanto a base compartilhada estiver vazia. Os demais computadores passam a consultar esse saldo. Os saldos locais de computadores diferentes não são somados.
4. Confira uma entrada de teste em um computador e o mesmo saldo no outro. Depois, dê baixa na entrada de teste.

Em sessão sem conexão com a base configurada, o site bloqueia novos lançamentos compartilhados e indica que o saldo está indisponível ou pode estar desatualizado. A chave é mantida na sessão do navegador. O histórico local anterior fica no computador de origem; a inicialização importa as cores e os saldos, e os novos movimentos ficam registrados na planilha compartilhada.

Teste automatizado: `npm install` e `npm test` com Node 24 ou superior.
