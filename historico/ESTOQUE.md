# Estoque compartilhado de carimbos

O painel usa a mesma planilha privada e as mesmas credenciais do Histórico de orçamentos. Saldo, entradas, saídas, edição e exclusão passam pela base compartilhada. A tela atualiza ao abrir a aba Carimbo, voltar à página ou a cada 15 segundos enquanto a aba Carimbo estiver aberta na guia visível. O botão **Atualizar saldo** também consulta a base.

## Ativação

1. No projeto do Apps Script da loja, substitua o conteúdo de `Code.gs` pelo script atualizado. A aba **Histórico** oferece o botão para copiar o código. Se o Histórico já funciona, abra **Implantar → Gerenciar implantações**, edite o app da Web existente, selecione **Nova versão** e implante. A URL, a chave e a planilha existentes são reaproveitadas. Para uma primeira implantação, siga [Histórico compartilhado](README.md).
2. Em cada computador, abra **Carimbo → Estoque de carimbos → Conectar estoque compartilhado**. Informe a mesma URL e a mesma chave privada no Histórico e clique **Conectar**.
3. Em **Configurações do projeto → Propriedades do script**, adicione `ESTOQUE_SENHA` com uma senha exclusiva de 12 a 256 caracteres. Entregue a senha de edição somente a Pâmela e Samantha. Ela é separada da chave que a equipe usa para conectar o Histórico.
4. No computador que contém os saldos locais corretos, digite a senha, clique **Liberar edição** e depois **Iniciar com o estoque deste computador**. Essa ação só funciona enquanto a base compartilhada estiver vazia. Os demais computadores passam a consultar esse saldo. Os saldos locais de computadores diferentes não são somados.
5. Confira uma entrada de teste em um computador e o mesmo saldo no outro. Depois, dê baixa na entrada de teste.

A senha libera a edição na aba atual até recarregar, fechar a aba ou clicar em **Bloquear edição**. A consulta exige apenas a conexão normal. O histórico registra que a alteração foi feita por senha, sem identificar quem digitou.

Em sessão sem conexão com a base configurada, o site bloqueia novos lançamentos compartilhados e indica que o saldo está indisponível ou pode estar desatualizado. A chave é mantida na sessão do navegador. O histórico local anterior fica no computador de origem; a inicialização importa as cores e os saldos, e os novos movimentos ficam registrados na planilha compartilhada.

Teste automatizado: `npm install` e `npm test` com Node 24 ou superior.
