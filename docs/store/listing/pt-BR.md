# Auto Flow: listing in Português (Brasil) (`pt-BR`)

Dashboard language: Portuguese (Brazil). Translation of the English listing in [../listing.md](../listing.md),
with the terms of `src/i18n/pt-BR.json`.

**Name** (from the package, `_locales/pt_BR/messages.json`; 66 of 75 characters):

> Auto Flow – Auto Clicker e Preenchimento Automático de Formulários

**Short description / summary** (from the package, `_locales/pt_BR/messages.json`; 131 of 132 characters):

> Auto clicker e preenchimento automático: grave cliques e digitação uma vez e repita com um clique ou ao abrir a página. 100% local.

**Detailed description:**

> O Auto Flow é um auto clicker e gravador de macros para o Chrome que também serve para preencher
> formulários automaticamente. Ligue a gravação, clique e digite como de costume, e o Auto Flow salva cada
> passo em um fluxo. Clique em Executar para repetir com um clique, ou ligue a Execução automática em um
> site para o fluxo rodar sozinho quando a página carrega, inclusive nas mudanças de página de apps de
> página única. Use para automatizar tarefas repetitivas, como preencher o mesmo formulário todo dia,
> repetir passos de teste de QA ou clicar por uma tela de rotina. É automação do navegador por gravação e
> reprodução, sem escrever código. Os valores que você digita são criptografados no seu dispositivo, e
> nada é enviado a lugar nenhum.
>
> O Auto Flow clica nos próprios elementos da página, não em pontos da tela: cada passo encontra seu
> elemento por um seletor CSS, então o fluxo continua funcionando quando a janela muda de tamanho ou a
> página rola.
>
> Ele salva os passos repetitivos que você faz nas páginas que visita com frequência e os repete
> por você: fechar um aviso de cookies, abrir o mesmo menu, preencher os mesmos campos com os mesmos valores.
>
> FLUXOS
> Um fluxo é uma lista de passos salva para uma página. Cada passo clica em um elemento ou preenche um
> campo com um valor, e encontra o elemento por um seletor CSS. Uma página pode ter vários fluxos,
> executados de cima para baixo; arraste para mudar a ordem. Um endereço com * cobre várias páginas,
> por exemplo um site inteiro.
>
> GRAVAR, ALVO, EDITAR
> • Gravar: faça os passos você mesmo; cada clique vira um passo de clique e cada campo editado um passo
>   de preenchimento.
> • Alvo: escolha o elemento de um passo clicando nele na página.
> • Edite à mão o seletor, o valor e o atraso de qualquer passo. Mensagens curtas confirmam o que foi
>   salvo ou explicam um erro.
>
> EXECUTAR OU EXECUÇÃO AUTOMÁTICA
> • Executar roda um fluxo na hora, com uma barra na página que mostra cada passo, Pausar e Parar. Se um
>   elemento nunca aparece, a execução pausa nesse passo e oferece abrir o fluxo para corrigir.
> • Os passos de clique são cliques reais do mouse, enviados pelo depurador do Chrome na aba em que o fluxo
>   roda; por isso o Chrome mostra um aviso enquanto isso. Se você cancelar, o fluxo segue com cliques simulados.
> • A Execução automática começa desligada. Ligue-a em um fluxo e, a partir daí,
>   ele roda sozinho quando a página carrega, e também quando um
>   app de página única muda para aquele endereço sem recarregar. Ele roda um número limitado de vezes
>   seguidas, então nunca entra em loop.
> • "Pausar todas as execuções automáticas" para todas de uma vez.
>
> SEUS DADOS FICAM COM VOCÊ
> • Os fluxos ficam no seu perfil do Chrome (e são sincronizados pelo Chrome com seus outros
>   dispositivos se a sincronização estiver ligada). Nada é enviado ao desenvolvedor nem a ninguém; não
>   há análise de uso.
> • Os valores de preenchimento são criptografados com uma chave que o Auto Flow cria ao ser instalado,
>   ou com uma frase secreta sua (pelo menos 8 caracteres) definida em Configurações, onde você pode
>   mostrá-la e copiá-la. A chave fica neste perfil do Chrome; outro perfil ou dispositivo pede por ela
>   uma vez.
> • Fluxos criptografados com uma chave que este perfil não tem aparecem com um cadeado, Todos os
>   registros mostra quantos fluxos de uma página estão bloqueados, e o ícone na barra de ferramentas
>   mostra "!" até você digitar a chave.
> • O Auto Flow tem acesso a todos os sites, porque você pode salvar um fluxo para qualquer página. Ele só
>   age onde você executa, grava ou escolhe um elemento, e nas páginas dos fluxos com a Execução
>   automática ligada. O Chrome permite limitar esse acesso nos detalhes da extensão.
> • Exportar salva todos os seus fluxos em um arquivo criptografado com uma frase secreta; Importar
>   adiciona os fluxos de um arquivo assim sem mudar os que você já tem.
>
> DOZE IDIOMAS
> English, 简体中文, हिन्दी, Español, Français, العربية, Português (Brasil), Русский, Deutsch, Italiano,
> 日本語 e 한국어.
> O Auto Flow começa no idioma do seu navegador quando é um destes; mude em Configurações → Idioma.
>
> APP LOCAL OPCIONAL
> Um pequeno app local (veja o README do projeto) permite que os perfis do Chrome de um computador
> compartilhem os mesmos fluxos. Enquanto o Auto Flow está aberto em outro perfil, ele fica sabendo de
> uma mudança na hora e pede a chave quando os fluxos compartilhados precisam dela.
>
> Código-fonte disponível (MIT + Commons Clause): https://github.com/novatag-cc/auto-flow
