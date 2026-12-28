# Instruções para o Claude (repositório Clausclan)

Lido no começo de cada sessão. Vale para qualquer conta do Claude ligada a este GitHub.

## Com quem você fala

- O dono é o Anderson (Rio Branco / Boca do Acre). Responda **sempre em português do Brasil**, simples e direto.
  Ele usa pelo celular e manda prints; explique o que mudou em termos de uso, não de código.
- **Nunca peça senha, token ou chave no chat.** Segredos ficam nos *secrets* do GitHub Actions
  (Settings → Secrets and variables → Actions) ou nas configurações do ambiente do Claude.

## Como trabalhar (todas as mudanças)

1. Comece do `main` atualizado, num branch de trabalho (o da sessão).
2. Faça a mudança e **teste no navegador** (Playwright) antes de enviar. Mostre prints quando for visual.
3. Commit em português, explicando o porquê. Push e **abra um PR**.
4. **Só faça o merge quando o Anderson mandar** ("Faça o merge", "Faz o merge"), e só com o CI verde.
5. Depois do merge, espere o workflow do `main` terminar e mande o link do APK (abaixo) com a versão nova.

## App Caixa (o principal): `caixa/` + `caixa-android/`

PWA estático (sem build) em `caixa/`, empacotado como APK Android com Capacitor 8 em `caixa-android/`.

- **APK:** https://github.com/andersonrocharsrr-code/Clausclan/releases/download/caixa/caixa.apk
- **CI:** `.github/workflows/caixa-apk.yml` roda em push que mexe em `caixa/**` ou `caixa-android/**`
  (no `main` e nos branches `ccr-**` / `claude/**`). No `main` publica na Release `caixa`:
  `caixa.apk`, `caixa-web.zip` e `versao.json` (`versao`, `apkMin`, `nativo`, `checksum`).

### A cada mudança em `caixa/` (obrigatório, senão o celular fica com a versão velha)

- Em `caixa/index.html`, aumente o `?v=` do arquivo que mudou (`app.js?v=N`, `style.css?v=N`…).
- Em `caixa/sw.js`, aumente `CACHE = 'caixa-vN'` e atualize a lista `FILES` com os mesmos `?v=`.
- Confira a sintaxe com `node --input-type=module --check < caixa/app.js`
  (o `node --check app.js` sozinho não pega todos os erros).

### Atualização dos celulares

- O app consulta o `versao.json` ao abrir e mostra "Versão nova" **no máximo uma vez por dia**
  (combinado com o Anderson). Quem quiser antes instala pelo link do APK.
- Mudança só em `caixa/` → atualização pelas telas (zip), sem APK novo.
- Plugin novo, permissão no `AndroidManifest.xml` ou qualquer coisa nativa em `caixa-android/` →
  o `apkMin` sobe e **precisa instalar o APK novo**. Avise o Anderson quando for o caso.

### Licença (servidor na Cloudflare)

- `cloudflare/caixa-licenca/` (Worker): cada celular tem um código fixo (ex.: `RHKX-5G45`);
  a validade vem assinada (Ed25519). Painel do dono em `/painel` (+7/+15/+30 dias, nome, bloquear).
- URL: https://caixa-licenca.andersonrocharsrr.workers.dev — a chave pública fica em `caixa/licenca-config.js`.
- Deploy: `.github/workflows/caixa-licenca.yml`, com os secrets `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`, `CAIXA_ADMIN_SENHA` e `CAIXA_LICENCA_SEED` (nunca mude a SEED: invalida tudo).
- Celular novo no app Android ganha 7 dias de teste; sem licença os totais aparecem como "—".

### Microfone (notas por voz)

- 🎤 ao lado de "Notas 25%". No APK usa o plugin `@capgo/capacitor-speech-recognition`
  (`continuousPTT`, para só após 4 s de silêncio, sem mexer no volume: `muteRecognizerBeep: false`).
- A frase é lida por `lerFalaNota()` em `caixa/app.js`:
  - "pagou/recebido/devolveu" **ou** a faixa falada (25%, 40%, 50%, comissão) → nota paga;
  - só nome e valor → nota feita (Rp se a cliente já pagou nota na semana ou se falar "reposição"; senão Ab).
- Cliente recebe **só nome e sobrenome** (lista `NAO_NOME` corta verbos e palavras como "pegou", "mercadoria").
- Na conferência: "✓ Correto, falar mais" (verde) guarda e escuta a próxima; "✓ Pronto, lançar" (azul) lança tudo.
- Ao mudar o leitor, teste as frases antigas também (ex.: "Raimunda, 500, 25%" = R$ 500 nos 25%).

### Regras de negócio que já foram combinadas (não desfazer)

- Ordem da aba Recebimento: Ler folha, Cabeçalho, Notas quitadas, Notas 25%, Notas 40% e 50%,
  Notas feitas, Pepino parcial, Pepino extra, Notas antecipadas, Recebimento.
- Notas 25% e 40/50% têm a bolinha "Antecipado" (valor pago antes e já no sistema).
- Pepino parcial tem "↕ Mover" para 25% ou 40%: o que ela paga agora entra no recebido do dia do Mover;
  o que já tinha pago fica no dia do parcial.
- Depósito e gasto do Pila exigem foto (comprovante/recibo), guardada no aparelho (IndexedDB `caixa-fotos`).
- Puxar a tela para baixo atualiza sem recarregar a página.

### Testar no navegador

- Sirva a pasta: `cd caixa && python3 -m http.server 8765` e abra `http://127.0.0.1:8765/`.
- No Playwright: `serviceWorkers: 'block'`, `sessionStorage.setItem('caixa.semIntro','1')` (pula a abertura)
  e troque `licenca-config.js` por `window.CAIXA_LICENCA = null;` (desliga a trava da licença no teste).
- Estado de teste: `localStorage['caixa.atual']` com `{ nome, cidade, data, foiCobrar, qtNotas, notas25: [...] }`.

## Outros apps neste repositório

Cada um tem sua pasta e, quando tem APK, seu workflow em `.github/workflows/`
(ex.: `relatorios/` + `relatorios-android/`, `confirma/` + `confirma-android/`, `baixar/` + `baixar-android/`, `treino/`, `livros/`, `aviao/`).
- **Salva Vídeo** (`baixar/`): vídeo HD sem marca e MP3. APK: https://github.com/andersonrocharsrr-code/Clausclan/releases/download/baixar/baixar.apk
  Se parar de baixar, o TikTok mudou a página: ajuste `baixar/tiktok.js` (`lerPagina`).
  Instagram (mesma caixa, o app detecta o link): `baixar/instagram.js` lê a página pública de incorporar
  (`/p/CODIGO/embed/captioned/`) num navegador escondido; se o dono desativou a incorporação, abre a página do
  post e pega o vídeo que ela carrega (`capturarVideo`, sem som). Sem login — só perfis públicos. O servidor do Claude recebe tela de login do
  Instagram, então o Instagram só dá para testar de verdade no celular.
- **Editor de Vídeo** (`editor/` + `editor-android/`): linha do tempo, colagem, textos, filtros, música, extrair áudio,
  salvar em até 4K. APK: https://github.com/andersonrocharsrr-code/Clausclan/releases/download/editor/editor.apk
  Tudo roda no celular (WebCodecs via `editor/vendor/mediabunny.min.mjs`); `editor/motor.js` desenha e grava, `app.js` é a tela.
  Para testar: `cd editor && python3 -m http.server 8766`; o Chromium do Playwright grava H.264 (som sai em Opus, no Android sai AAC).
  Legenda automática: `editor/legenda-worker.js` (Whisper base via transformers.js, modelo baixado do huggingface.co).
  No Playwright, para baixar o modelo, lance o Chromium com `proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' }`.
  O app abre na tela inicial (vários projetos, em `localStorage` `editor.projetos` + `editor.p.<id>`); no teste toque em `#novoProjeto` antes de `#comecar`.
  Embaixo: abas Editar/Áudio/Texto/Efeitos/Formato. Ímã: arrastar música e alças gruda nos começos/fins e na linha branca, com vibração (`@capacitor/haptics`).
- **Figurinha com Som** (`figurinha/` + `figurinha-android/`): cria a figurinha animada (WebP 512×512 até 500 KB,
  `criarFigurinha` em `motor.js` + `webp.js`) com corte, texto de meme (fonte Anton), forma/borda/fundo transparente, e
  **adiciona direto ao WhatsApp** pelo pacote oficial (`StickerProvider.java`, pacotes `figsom_N` de até 30; com menos de 3
  o app repete as figurinhas, nomes `id~N.webp`). Editar gera arquivo novo (o WhatsApp guarda pelo nome).
  Som: o WhatsApp ainda não deixa outros apps porem som no pacote (WhatsApp/stickers#1163); "Mandar com som" gera o MP4
  512×512 com som (`criarVideo`) em Filmes › Figurinha com Som para o editor de figurinhas do WhatsApp. Quando a API sair, ligar aqui.
  APK: https://github.com/andersonrocharsrr-code/Clausclan/releases/download/figurinha/figurinha.apk
  Para testar: `cd figurinha && python3 -m http.server 8767` (no Chromium o som sai em Opus; no Android, AAC).
  Foto/GIF começam "Sem som"; no teste de voz toque em `#modosSom [data-modo="voz"]` antes de `#gravar`.
- **Clipper** (`fotonota/` + `fotonota-android/`): conversas com foto/print fixado no topo e anotações com data embaixo.
  Tudo no IndexedDB `fotonota` v2 (conversas, mensagens, fotos, registros); cópia de segurança em `.json` pelo menu ⋮.
  Nova conversa: nome, telefone, "Adicionar localização" (GPS, `@capacitor/geolocation`; conversa guarda `telefone` e `local`,
  e cada ponto salvo vira mensagem `tipo: 'local'`), imagem e informações. Topo da conversa: ligar, WhatsApp, Ver no mapa.
  No Playwright: `geolocation` + `permissions: ['geolocation']` no contexto.
  Abas na tela inicial: Conversas, Pagas adiantadas, Pepinos pagos, Brindes (`SECOES` em `app.js`; registro = nome, data, valor, obs, foto).
  "Compartilhar → Clipper" de outro app chega pelo `RecebidoPlugin.java` (`pegar()` + evento `recebido`).
  APK: https://github.com/andersonrocharsrr-code/Clausclan/releases/download/clipper/clipper.apk
  Atualiza sem instalar de novo (igual ao Caixa): a Release `clipper` tem `clipper-web.zip` + `versao.json`; o app pergunta
  ao abrir (no máximo 1×/dia) ou pelo menu ⋮ "Procurar atualização" (`@capgo/capacitor-updater`). Mudança só em `fotonota/` →
  atualiza pelas telas; mudança nativa em `fotonota-android/` → `apkMin` sobe e precisa instalar o APK novo (avise o Anderson).
  Para testar: `cd fotonota && python3 -m http.server 8768`; ao mudar, suba o `?v=` e o `CACHE` do `sw.js`.
- **Ofertas** (`ofertas/` + `ofertas-android/`): busca um produto em até 25 lojas ao mesmo tempo (Buscapé, Amazon, KaBuM!, Havan,
  Bemol, Americanas, Colombo, C&A, Dafiti, Studio Z e 15 especializadas) e mostra do menor para o maior preço. `ofertas/lojas.js` tem a lista `LOJAS` (endereço + leitor de cada uma)
  e compara (`comparar`: tira acessórios e usados, avisa preço suspeito). Loja VTEX nova: é só usar `lerVtex`.
  Especializadas (`so(...)`: Brastemp, Consul, Electrolux, Midea, Motorola, Waz, Kalunga, Mobly, Telhanorte, Loja do Mecânico, Dutra, Decathlon, Hering, Cobasi, Época):
  só são consultadas quando a busca é do ramo delas (a lista de palavras fica junto da loja) e, nas de marca, quando não pediram outra marca. Faltou um produto: acrescente a palavra ali.
  Antes de pôr loja nova, confira o `robots.txt`: Philco, Britânia e Polishop proíbem `/api`; Pichau, Terabyte, Petz, Petlove e Droga Raia recusam aplicativo. Ficam só em `ATALHOS` (as do ramo vêm primeiro: `atalhosDe`).
  Dutra é ISO-8859-1 (`latin`). VTEX que responde só `redirect` cai na busca antiga (`outra` + `soSeDesviar`). A Loja do Mecânico às vezes pede verificação: aí o app só oferece abrir o site.
  Se uma loja parar de trazer resultado, ela mudou a página: ajuste o leitor dela. As que recusam leitura por aplicativo
  (Mercado Livre, Magalu, Gazin, Casas Bahia, Shopee, Renner...) ficam em `ATALHOS`: o app só abre a busca pronta. Não burlar o bloqueio delas;
  o site abre numa janela dentro do app (`@capacitor/browser`). Magalu, Fast Shop etc. entram pelo Buscapé (`lerOfertasBuscape`).
  Preço: tem que ser o mesmo do site. Bemol e Studio Z mandam o preço sem o desconto do Pix (`PIX` lê a porcentagem no site, 1×/dia);
  KaBuM! em promoção vale o `offer`; Americanas traz o Pix em `Installments`. Ao mexer num leitor, compare com a página do produto.
  Opções em cima ("lavadora" → de roupas ou de alta pressão) e sugestões ao digitar: lista `OPCOES` (mais as sugestões da Bemol).
  Produto com mais de um nome (televisão = Smart TV, geladeira = refrigerador) fica em `NOMES`; medidas em `arrumar`.
  Modelo de celular ("galaxy s23 ultra", "iphone 15") é reconhecido por `celularDe`: vai para a loja com "smartphone" na frente, tira película/bateria/capa
  e manda outra versão (S23 × S23 FE) para "Relacionados". Celular de marca nova: acrescente em `MODELO`.
  O que a pessoa escreve passa por `ofertas/entender.js` antes da busca: tira a conversa ("quero comprar... barata"), conserta letra errada, separa palavra
  colada e troca jeitos de falar (`TROCAS`). As palavras certas ficam em `ofertas/palavras.js` (faltou produto ou marca: acrescente em `FRASES` ou `COMUNS`).
  Quando conserta, procura também como a pessoa escreveu (`escrito`), porque pode ser marca. Ao mexer, confira se nome certo não é estragado (crocs, realme, wiwu).
  Só o que foi pedido: palavra vale inteira ("automática" não acha semiautomática, "colar" não acha escolar), "sofá com puff" não é puff (`eComplemento`), "com fio" não é "sem fio" (`contrario`),
  e tanquinho/semiautomática não é máquina de lavar (`nao` em `NOMES`). "Relacionados" só aparece com menos de 10 ofertas.
  O que o anúncio vende é o primeiro produto do título (`outroProduto`): "PC Gamer SSD 1TB" não é ssd, "Cafeteira 15 xícaras" não é xícara. Nomes que servem um pelo outro ficam na mesma
  linha de `FAMILIAS`; palavra que só importa quando é pedida (varal, algodão, cola) vai em `SOZINHOS`. Marca não entra nessas listas. Se só vier produto de outro tipo, o app avisa "Não achei exatamente".
  Fim de palavra: só vale plural ("remo" não acha remoto, "roupa" não acha roupão). "Porta/suporte/dispenser X" não é X. Se o conserto da escrita mexer em marca, o app procura também como foi escrito (`consertou`).
  Escritas diferentes da mesma coisa (espresso/expresso, gaming/gamer, tricot/tricô, d'água/água, 1,80 m/180 cm) ficam em `arrumar` e `temParte`. Nome certo que o app "conserta" errado (formão → forma): acrescente em `FRASES`.
  Jeito falado ("negócio de cortar grama", "console xbox", "placa solar", "cooler com rodinhas") vira o nome do produto em `TROCAS`. Preço na frase ("celular até 1000 reais") vira limite (`limite` em `entender.js`);
  também por extenso e em faixa ("entre 1000 e 1500", "mil reais": `precoPedido`). Se nada couber, mostra os outros com o aviso. Só "ps5" ou "xbox series s" é o videogame, não o jogo nem o fone (`SO_CONSOLE`). "Charge 5" não traz a Charge 6 (`outroNumero`), e "capa de moto" não traz capa do Moto G.
  Voltagem (220v) e tamanho de roupa ou calçado (42, G) saem da busca, porque quase nenhum anúncio escreve: `opcaoDaLoja` tira só o anúncio que diz outro, e a tela pede para conferir na loja.
  Medidas: "tapete 180 cm" vale o de 150x180cm; "6 portas" não é "4 portas 6 gavetas" (`outroNumero`). Medida que ninguém tem ("geladeira 450l") mostra as mais próximas, até 15% (`medidaPerto`).
  Jeito curto ("fogão 4b", "guarda roupa 6p") fica em `CURTO`; número grudado ("lampada5w") em `soltar`; erro que forma outra palavra ("terna 5m" é trena) em `CONFIRMA`, só quando o resto da busca confirma.
  Número falado ("quatrocentos litros", "um tera", "iphone quinze") vira algarismo em `numeros`; conversa ("vc tem...", "para presente", "em 12x", "na cor preto", "da marca Wap") sai em `PAPO`; tudo junto ("cadeiragamer120kg") em `separar`.
  Palavra ou marca certa que o conserto troca por outra (saleiro → solteiro, elíptico → elástico): acrescente em `DEIXAR`, no `palavras.js`. Essas nunca são mexidas.
  TV num tamanho que ninguém vende (80 polegadas): `buscasPerto` procura também os vizinhos (75 e 85) e o app diz isso na tela. Tamanhos comuns em `TVS`.
  O Buscapé responde 404 para algumas buscas; `outra` repete com "preço" no fim. Não usar o `/search?q=` dele (proibido no robots.txt).
  Studio Z é `www.stz.com.br` (studioz.com.br é outra empresa) e é lida pela página do tipo de calçado (`TIPOS_STZ`).
  Aparência: modelo "Vitrine", aprovado pelo Anderson em dez/2026 (fonte Figtree, topo verde arredondado, dois produtos por linha, menu embaixo, "Filtrar" numa folha).
  Seções (aba "Seções", em tela cheia: "Destaques" em cima, `DESTAQUES`, em blocos do mesmo tamanho só com a foto do produto sem fundo, `ofertas/fotos/` (o Anderson não quis círculo atrás nem blocos de tamanhos diferentes), e todas as seções embaixo; ele pediu para tirar os 3 pontos do topo e a janela que abria do lado): `ofertas/secoes.js` (cada item é uma busca; confira se traz resultado antes de colocar). Ícones Lucide no mesmo arquivo.
  Lista de compras (aba "Lista", pedida pelo Anderson): vários produtos, total pelo menor preço e "Onde comprar" (cada um na melhor loja × tudo numa loja só). Contas em `ofertas/lista.js`, tela em `app.js`,
  guardada em `localStorage` `ofertas.listas`. Procura de novo uma vez por dia, dois itens por vez. Cada item vale o mais barato ou o modelo escolhido (o mesmo código em outra loja conta como o mesmo produto). O frete não entra na conta e a tela avisa.
  Arrastar o produto para a esquerda mostra a lixeira vermelha (até depois da metade já exclui, com "Desfazer"); "Tirar da lista" continua dentro do produto. As janelas (`.tampa`) entram e saem deslizando: abra com `abrirJanela` e feche com `fechar`, nunca mexendo só no `hidden`.
  Promoções (tela inicial → Promoções → seção; pedido do Anderson): os leitores de `lojas.js` trazem `de` (preço de antes que a loja informa) e `promocoes` em `lista.js` decide.
  Não é promoção: só o desconto do Pix, menos de 5%, mais de 80% ("de" errado) ou o mesmo modelo mais barato em outra loja. Procura 3 tipos de produto da seção por vez (descendo a tela vêm os próximos, até o último) e guarda por 3 horas, só no mesmo dia (`ofertas.promos`); ao voltar para o app com a lista vencida, procura de novo.
  Buscapé, Dutra, Kalunga e Decathlon não trazem `de`.
  Puxar a tela para baixo atualiza a tela aberta (`atualizarTela`). Em Promoções a lista fica na tela até as lojas responderem: sai o que acabou, entra o que é novo (selo "nova"); loja que não respondeu mantém o que tinha.
  Cupons (aprovado pelo Anderson em dez/2026): `ofertas/cupons.js`. O app lê os códigos na página inicial da própria loja (1×/dia) e pergunta ao carrinho dela
  (`/api/checkout/pub/orderForms/simulation`, com o Pix) se o desconto vale naquele produto; só mostra o que a loja confirmou. Loja anuncia cupom vencido (a Brastemp faz isso), então nunca mostrar sem testar.
  Só lojas VTEX, em `LOJAS` do `cupons.js` (`canal` errado = "item não encontrado"; Consul é 3); a Bemol proíbe `/api`. Cupom geral entra no preço e na ordem; o de primeira compra só aparece embaixo; o que só vale no app da loja fica fora.
  Cupom da Amazon não tem código: vem na própria busca (`s-coupon-component`, lido em `lerAmazon`) e a pessoa marca "Aplicar cupom" na página do produto.
  Não copiar cupom de site de cupons. Se um dia houver comissão de afiliado, avisar na tela. No Playwright, além de `OFERTAS_PEGAR`, defina `OFERTAS_POSTAR = async (url, dados) => json`.
  Salvos ficam no aparelho (`localStorage` `ofertas.salvos`): `hist` (um ponto por dia), `alvo` (quanto quer pagar), `novo` (baixou e ele ainda não viu).
  Ao abrir (no máximo a cada 3 h) `conferirSalvos` procura cada salvo na loja dele; se não achar, mantém o preço antigo e diz a data. Aviso com o app fechado precisaria de APK novo.
  APK: https://github.com/andersonrocharsrr-code/Clausclan/releases/download/ofertas/ofertas.apk (atualiza pelas telas, igual ao Clipper).
  O Anderson pediu: atualização só por dentro do app, sem baixar APK. Evite mudança nativa em `ofertas-android/`; se for inevitável, avise antes.
  A janela aparece 1×/dia por versão e a faixa "Versão nova" fica até atualizar.
  Isso é provisório, enquanto o app está sendo ajustado: quando o Anderson mandar (só então), tirar da tela o aviso, a faixa e o botão "Procurar atualização".
  Para testar: `cd ofertas && python3 -m http.server 8769`; no navegador comum as lojas bloqueiam, então defina
  `window.OFERTAS_PEGAR = async (url) => html` no Playwright com páginas baixadas por `curl`. Ao mudar, suba o `?v=` no `index.html`.
A mesma regra vale: testar, PR, merge só quando o Anderson mandar.

## Vídeos documentários (ex.: Pearl Harbor)

Animação 2D flat no modelo **Recorte Dourado** (abaixo), narração em pt-BR (ElevenLabs, voz Rodrigo Custódio), capítulos com cartão "CAPÍTULO N".
Braços para baixo ou segurando algo; rosto e mãos detalhados; sem chiado no som; usar as fotos reais que o Anderson mandar.

### Recorte Dourado (modelo padrão, aprovado pelo Anderson em nov/2026) — usar no vídeo todo

É o padrão das próximas produções. Quando ele disser "Recorte Dourado" ou "no padrão da Starship", é este.
Guia completo em `videos/recorte-dourado/README.md`; exemplo pronto em `videos/starship-15/` (`videos/starship-15.mp4`).
- **Desenho plano, tipo recorte de papel:** planos de luz e sombra com borda reta, sem esfumaçado.
- **Paleta quente:** ocre, creme e dourado, com azul-ardósia; grão de papel por cima.
- **Cena escura com o objeto surgindo** da sombra, em bronze, com brilho quente.
- **Legenda no rodapé, palavra por palavra,** com uma palavra em dourado por frase (`legenda()` + `legendas.py`).
- **Textos:** Fira Sans Extra Condensed em maiúsculas; placa no canto com traço dourado; cartão "CAPÍTULO N".
- Para vídeo novo: copiar `videos/starship-15/`, trocar falas e cenas, manter as funções do estilo em `motor.js`.

### Estilo rápido (aprovado pelo Anderson em nov/2026) — usar em **algumas cenas**, não no vídeo todo

Bom para aberturas, viradas de assunto e comparações "hoje × naquele dia". Exemplo pronto em `videos/estilo-rapido/`.
- **Cortes curtos:** planos de 3 a 6 s.
- **Zoom de entrada:** a câmera avança rápido para dentro de um prédio/navio e a cena se dissolve no interior.
- **Texto em máquina de escrever:** letra por letra, com cursor e traço vermelho que cresce embaixo (`typeText()`).
- **Volta ao passado em sépia:** mesmo enquadramento, primeiro "hoje" em cores e depois o passado em sépia
  (filtro `feColorMatrix`, sépia parcial para o fogo continuar com um pouco de cor).
- **Som:** batida de tímpano em cada corte e cordas em staccato por baixo.

## Figma (MCP)

- `.mcp.json` liga o servidor Framelink (`figma-developer-mcp`, telemetria desligada): o Claude lê telas do Figma
  pelo link (`get_figma_data`) e baixa as imagens (`download_figma_images`) para transformar em código.
- A chave do Figma **não fica no repositório**: é um segredo de rede do ambiente do Claude para `api.figma.com`
  no cabeçalho `X-Figma-Token` (o proxy troca o valor de mentira do `.mcp.json` pela chave verdadeira).
- O arquivo do Figma precisa estar acessível para a conta dona da chave.
