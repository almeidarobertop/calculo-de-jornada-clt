# Jornada

Calculadora de jornada de trabalho desenvolvida por Roberto Almeida. Configure a meta diária e a duração do almoço e informe as marcações do dia para estimar a hora de saída e acompanhar o saldo no banco de horas.

![Calculadora Jornada com marcações preenchidas, previsão e saldo de horas.](docs/preview.png)

## O que a calculadora faz

- Estima a saída considerando a meta, o almoço e as pausas adicionais. Deixe a duração do almoço em branco para usar a regra geral da CLT, ou informe uma duração em **Configurações**.
- Exibe o saldo em tempo real ou usa a saída final informada.
- Aceita jornadas que passam da meia-noite e valida conflitos entre pausas.
- Mantém as configurações ao limpar horários e sincroniza os dados entre abas da mesma origem.

Por exemplo, com entrada às **08:00**, meta de **08:00** e almoço configurado para **00:45**, a previsão é **16:45**. Ao informar saída para almoço às **12:00**, a calculadora sugere retorno às **12:45**. Se você ajustar o retorno para **13:00**, a previsão passa a **17:00**.

Quando a duração fica em branco, a calculadora preenche **00:00** para metas de até 4 horas, **00:15** para metas acima de 4 e até 6 horas, e **01:00** para metas acima de 6 horas. Para jornadas acima de 6 horas, acordo ou convenção coletiva pode prever um intervalo de pelo menos 30 minutos. Nesses casos, informe manualmente a duração aplicável. [CLT, arts. 71 e 611-A, III](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm)

## Como executar

Abra [calculo-de-jornada.html](calculo-de-jornada.html) em um navegador. Para testar a persistência e a sincronização entre abas em uma origem HTTP, sirva a raiz do projeto:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Acesse `http://127.0.0.1:8000/`. A aplicação usa HTML, CSS e JavaScript nativos, sem instalação de pacotes ou etapa de build.

## Arquitetura

| Arquivo | Responsabilidade |
| --- | --- |
| `index.html` | Entrada do GitHub Pages e encaminhamento para a URL original. |
| `calculo-de-jornada.html` | Estrutura semântica da calculadora, conteúdo de ajuda e metadados. |
| `assets/css/tokens.css` | Cores, tipografia, espaçamento e elevação. |
| `assets/css/journey.css` | Layout responsivo, componentes e estados de interação. |
| `assets/js/time.js` | Conversões entre horários, minutos e datas locais. |
| `assets/js/journey.js` | Validação, previsão, saldo, pausas e expiração da jornada. |
| `assets/js/storage.js` | Leitura e escrita do registro local. |
| `assets/js/view.js` | Renderização, edição de pausas e navegação por teclado. |
| `assets/js/app.js` | Coordenação dos eventos e do estado da sessão. |

Os scripts carregam em ordem com `defer`, o que permite abrir a página também pelo sistema de arquivos. As regras de negócio recebem dados e datas como argumentos para poderem ser executadas sem o DOM.

### Persistência

A aplicação salva as configurações e as marcações no navegador sob a chave `calculadora-jornada`. Abas da mesma origem compartilham esse armazenamento. A origem inclui protocolo, domínio e porta. [Documentação de localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)

## Publicação no GitHub Pages

1. Envie os arquivos para a branch `main` do repositório no GitHub.
2. Em **Settings → Pages**, escolha **Deploy from a branch**.
3. Selecione **main** e **/(root)** e salve.
4. Abra a URL exibida em **Settings → Pages** quando o deploy terminar. [Documentação do GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

A raiz já contém `index.html` e `.nojekyll`. Os caminhos para os arquivos são relativos para funcionar no subdiretório do repositório.
