# Cinema com o Chat — Plano do projeto

> Documento de planejamento para ser lido pela IA no início da sessão de código.
> Nome do app: **Cinema com o Chat** (antes: "Votação do Filme"). Deve existir em UM único lugar do código (ex.: `APP_NAME` em `src/config.ts`), para ser trocado depois sem esforço.
> Idioma da interface e do código de domínio: português do Brasil.

## 1. O que é

Site para uma streamer escolher filmes com o chat. Ela indica os filmes, abre uma votação com link público, o chat vota, e o app aplica as regras de rodadas e desempate. Não há cadastro para o público. A streamer administra cada votação com uma senha própria daquela votação.

Visual: estilo cinema, escuro, cortinas vermelhas nas laterais e uma tela grande no centro onde ficam os filmes e a votação. Personalização pelo usuário fica para depois.

**Escala esperada (decidido):** o chat do teste tem até 75 pessoas, com média de 40 a 50 votando. A primeira versão é dimensionada para isso, usando os planos gratuitos (ver 3.12).

## 2. Stack

- Front-end: React + Vite + TypeScript
- Back-end: funções serverless do Netlify (TypeScript)
- Banco: Supabase (Postgres; Realtime para as telas, o placar ao vivo e o overlay)
- Hospedagem: Netlify
- API de filmes: TMDB (busca por nome, pôster, ano, coleção, id do IMDB)
  - A TMDB exige **crédito visível** (aviso de que o app usa a API da TMDB e não é endossado por ela, com o logo) no site. Colocar no rodapé e conferir os termos atuais.
- Segredos ficam só no servidor (nunca no navegador): chave da TMDB, service role do Supabase, sal do hash de IP, segredo da sessão de admin

Variáveis de ambiente previstas:

- `TMDB_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`, chave pública, pode ir ao navegador para o Realtime; só é segura se o RLS estiver correto). Substitui a antiga "anon key".
- `SUPABASE_SECRET_KEY` (`sb_secret_...`, nunca vai ao navegador). Substitui a antiga "service_role key".
- As chaves antigas do Supabase ("legacy API keys") deixam de funcionar em janeiro de 2027. Usar só as novas.
- `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` (cópias públicas que o Vite entrega ao navegador)
- `IP_HASH_SALT`
- `ADMIN_SESSION_SECRET`

## 3. Regras de negócio (decididas)

### 3.1 Votação e acesso

- Cada votação tem um **link público** (slug) para o chat votar e uma **senha de administração** só da streamer.
- Senha guardada com hash (bcrypt ou argon2), nunca em texto puro.
- Ninguém precisa de conta ou login. A senha dá acesso ao painel daquela votação.

**Fluxo de criação e acesso (decidido):**

1. A streamer abre a página inicial e clica em **Nova votação**.
2. Ela **escolhe a senha** na hora (ex.: algo com a data do dia). O app gera **dois links independentes** (decidido):
   - **Link do chat** (`/v/:slug`): nome escolhido por ela (vem preenchido a partir do nome da votação) + 4 caracteres sorteados, ex.: `/v/filme-de-sexta-k7m2`. Não precisa ser secreto, porque vai para o chat de qualquer jeito. O código final evita conflito quando o mesmo nome é usado de novo.
   - **Link do painel** (`/admin/:adminSlug`): 16 caracteres aleatórios, **secreto**, sem relação com o link do chat. Assim, quem recebe o link do chat não descobre o endereço do painel.
   - No painel, todos os links aparecem **ocultos** (`https://site/***************`), com um botão de olho para mostrar e o botão Copiar funcionando mesmo com o link oculto, para não vazar na live.
3. Ela manda o link público para o chat e usa a senha para administrar.
4. Para voltar ao painel, abre `/admin/:adminSlug` (o link secreto do painel) e digita a mesma senha. O servidor devolve uma **sessão temporária** (cookie `HttpOnly`, `Secure`, `SameSite`, assinado com `ADMIN_SESSION_SECRET`, duração de algumas horas), para ela não digitar a senha a cada clique.
5. **Cada votação tem a sua própria senha e o seu próprio link.** A senha da votação 1 abre só o painel da votação 1 (filmes, rodadas e vencedor).
6. Antes de abrir a votação a lista de filmes pode ser editada. Depois que abre, **trava**. Quando a votação termina, ela vira **somente consulta**, sem mudar nada. Para outra sessão, cria-se uma votação nova, com outra senha e outro link.

**Esqueci a senha:** não há recuperação, porque não existe conta nem e-mail. O app mostra um aviso claro na criação ("guarde esta senha, não dá para recuperar").

**Limite de tentativas de senha (decidido):**

- Depois de **5 senhas erradas**, o acesso ao painel daquela votação fica **bloqueado por alguns minutos** (sugestão: 10 minutos, tornar configurável).
- Contar as tentativas por **votação + IP em hash**, e não só por votação. Assim, quem só conhece o link não consegue trancar a streamer para fora.
- Isso permite senhas simples (como a data do dia) sem deixar o painel fácil de invadir.
- Mensagem de erro igual para senha errada e para votação inexistente, para não revelar quais links existem.

**Proteção contra abuso na criação de votações (implementada):** no máximo **5 votações novas por IP (em hash) por hora** (configurável em `src/config.ts`), conferido de forma atômica no banco. Não vale no servidor local de testes. Se o app for divulgado para muita gente, pode-se somar uma chave de acesso (ver 7.2).

### 3.2 Filmes

- Só a streamer adiciona filmes. Um filme por indicação.
- Ela digita o nome, o app sugere resultados da TMDB (pôster, ano) e ela escolhe um.
- Se o filme não aparecer na TMDB, aceita **texto livre**.
- **Número fixo (decidido):** cada filme recebe um número (1, 2, 3…) na ordem em que foi adicionado, mostrado na tela. O número não muda nos desempates. Prepara o `!voto N` da fase 2. Se um filme for removido antes de abrir, os números são refeitos em sequência; depois que a votação abre, eles ficam fixos.
- Por enquanto o filme aparece só com número, título, pôster e ano. **Não** mostra quem indicou (pode entrar no futuro).
- **Filme repetido** na mesma votação é bloqueado, com aviso.
  - Com TMDB: mesmo `tmdb_id`.
  - Em texto livre (decidido na implementação): mesmo título, ignorando maiúsculas, acentos e símbolos, **e** mesmo ano. Se um deles não tiver ano, também conta como repetido. Exemplo: "Duna (1984)" e "Duna (2021)" podem entrar juntos.
- Limite técnico de segurança: 50 filmes por votação (configurável em `src/config.ts`).
- **Mesma franquia** na mesma votação é bloqueada, usando a coleção da TMDB (`belongs_to_collection`). Exemplo: "Como Treinar o Seu Dragão 1" e "2" não podem estar juntos.
  - Limite conhecido: nem toda franquia está certa na coleção da TMDB, e texto livre não tem como checar. Nesses casos a streamer decide na mão.
- **A lista trava quando a votação abre.** Depois disso não dá para adicionar nem remover filmes.
- Se houver **apenas um filme**, ele vence direto, sem votação.

### 3.3 Voto

- **Um voto por pessoa, por canal, em cada rodada.** Site e Twitch são canais separados (ver abaixo), então uma mesma pessoa pode ter no máximo um voto de cada canal.
- Voto pelo site: controle por **IP + cookie** no navegador. É frágil contra VPN, mas basta para um chat de live.
- O IP é guardado só como **hash com sal** (privacidade). Nunca guardar o IP puro.
- **Limite por IP (decidido):** o **cookie é a trava principal** (um voto por cookie, por rodada, no site). O IP em hash só limita abuso: cada IP pode votar até **5 vezes por rodada** no site (valor configurável), porque muitos celulares no Brasil e muitas casas dividem o mesmo IP. A contagem por IP deve ser checada de forma atômica (transação), para votos simultâneos não furarem o limite. A trava mais firme virá com o login da Twitch na fase 2.
- Se o navegador bloquear cookies, mostrar um aviso pedindo para habilitar, em vez de aceitar o voto sem cookie.
- Cada voto guarda a **origem**: `site` ou `twitch`. O banco já nasce preparado para a fase 2.
- Voto pela Twitch (fase 2): um voto por conta da Twitch.
- **Os canais são independentes (decidido):** quem votou pelo site pode votar de novo pela Twitch na mesma rodada, e vice-versa. Cada canal permite um voto por pessoa, e a contagem final **soma os dois canais**. Por isso o controle de duplicidade é feito por canal (site: IP em hash + cookie; Twitch: conta da Twitch), nunca cruzando um com o outro.
- O servidor valida tudo. O navegador nunca decide se um voto vale.

### 3.4 Rodadas e desempate

| Situação | Duração | Quem participa |
|---|---|---|
| Rodada inicial | 4 minutos | Todos os filmes |
| 1º desempate | 3 minutos | Só os filmes empatados |
| 2º desempate | 3 minutos | Só os filmes que continuam empatados |
| Empate persiste depois do 2º desempate | — | A streamer escolhe o vencedor na mão |
| Rodada com zero votos | repete 1 vez **por votação inteira** com 2 minutos | Mesmos filmes da rodada |
| Zero votos de novo | — | A streamer escolhe na mão |

- **Zero votos num desempate (decidido):** a repetição por zero votos **conta** como um dos 2 desempates. Exemplo: o 1º desempate termina com zero votos e se repete; essa repetição vale como o 2º desempate, e se o empate continuar depois dela a streamer escolhe na mão. A repetição por zero votos continua limitada a **uma vez por votação inteira**.
- Em cada rodada **os votos zeram** e todo mundo pode votar de novo, inclusive quem votou em filme que ficou de fora.
- O cronômetro é **automático** e **contado no servidor** (guardar `inicia_em` e `termina_em`; o navegador só mostra a contagem a partir desses valores).
- A streamer tem botões para **encerrar antes** e **estender o tempo** (botões de **+1 minuto** e **+30 segundos**, podendo apertar mais de uma vez).
- **Transição entre rodadas (decidido):** quando uma rodada fecha e vai haver outra (desempate ou repetição por zero votos), a tela e o overlay mostram o **resultado por cerca de 10 segundos**, depois uma contagem **"Próxima rodada em 5, 4, 3, 2, 1"**, e a nova rodada abre **sozinha**, só com os filmes empatados (ou os mesmos filmes, no caso de zero votos). A streamer pode continuar encerrando antes ou estendendo.
  - Implementação sugerida: o servidor cria a próxima rodada já com `inicia_em` no futuro (fim da anterior + cerca de 15 segundos), com status `agendada`. Todas as telas fazem a contagem a partir desse valor, e o servidor rejeita votos antes de `inicia_em`. Os tempos de 10 e 5 segundos devem ser configuráveis em um lugar só.
  - Quando há vencedor definido, não abre rodada nova: mostra o vencedor.
- **Empate** = dois ou mais filmes com o maior número de votos na rodada. Os filmes com menos votos saem da disputa.
- **Escolha manual (decidido):** a streamer escolhe **só entre os filmes empatados** em primeiro na última rodada. Quando a escolha manual vem depois de zero votos, todos os filmes da rodada estão empatados em zero, então todos entram.
- **Quem fecha a rodada quando o tempo acaba:** as funções do Netlify não ficam ligadas e o Realtime só avisa quando o banco muda, então algo precisa mudar o banco no fim do tempo. Desenho proposto:
  1. Quando o cronômetro de qualquer tela chega a zero, ela chama um endpoint `fechar-rodada`.
  2. Esse endpoint é **idempotente**: confere no servidor se `termina_em` já passou e, só então, fecha a rodada e abre a próxima (ou define o vencedor) uma única vez, mesmo que milhares de telas chamem ao mesmo tempo (usar transação ou `UPDATE ... WHERE status = 'aberta'` para garantir).
  3. Reserva (implementada na migração 0006): a cada 30 segundos um job do Supabase (`pg_cron` + `pg_net`) procura rodadas vencidas e chama o mesmo endpoint `fechar-rodada` do site, para o caso de ninguém estar com a página aberta. Precisa cadastrar o endereço do site em `configuracao_servidor` depois de publicar.
- **O servidor rejeita voto depois de `termina_em`**, mesmo que a rodada ainda não tenha sido marcada como encerrada. O tempo do servidor é a única verdade.

### 3.5 Placar

- Padrão: **voto secreto**. Ninguém vê o placar durante a rodada. O resultado aparece para todos só quando a rodada fecha.
- Durante a rodada, o público e a streamer veem só o **total de votos registrados** ("N votos"), sem divisão por filme.
- **Como o total chega às telas (decidido):** por **polling leve**. Durante a rodada aberta, cada tela consulta um endpoint leve a cada 3 segundos (configurável). O Realtime não é usado para o total, só para mudanças de estado. Motivo: as funções do Netlify não ficam ligadas, então não há como agrupar mensagens no servidor.
- Quando a rodada fecha, o **resultado da rodada** (votos por filme) aparece para todos e no overlay. Se houve empate, mostra o empate antes da próxima rodada.
- O servidor guarda tudo normalmente. Isso permite ligar o ao vivo depois sem refazer nada.
- Evolução (pode entrar logo depois): opção que a streamer liga para mostrar **barras ao vivo** (usar Supabase Realtime ou polling curto). Campo `placar_ao_vivo` já existe no modelo.
- Segurança: enquanto o placar estiver secreto, o público não pode conseguir ler a contagem de votos nem pela API do Supabase. Usar RLS restritivo e passar leituras por funções do servidor.

### 3.6 Overlay para OBS (entra na primeira versão)

- Página pública extra, com **fundo transparente**, mostrando cronômetro e resultado.
- A streamer cola o link no OBS como fonte de navegador.
- Apenas lê o que já existe no banco. Respeita o modo de placar (secreto ou ao vivo).

### 3.7 O que o público vê em cada estado da votação (decidido)

A página pública `/v/:slug` muda sozinha conforme o estado, sem recarregar.

- **Antes de abrir** (a streamer ainda está indicando): tela de "aguarde, a votação ainda não abriu", com o nome da votação. Os **filmes aparecem na tela de cinema à medida que a streamer os adiciona**, ao vivo, **sem botão de votar**.
- **Votação aberta (rodada em andamento):** os botões de votar surgem na mesma hora, junto com o cronômetro. Nas rodadas de desempate, só os filmes empatados aparecem.
- **Rodada encerrada:** resultado da rodada (votos por filme) por cerca de 10 segundos. Se houve empate, aparece quais filmes foram para o desempate, seguido da contagem "Próxima rodada em 5, 4, 3, 2, 1" até a nova rodada abrir (ver 3.4).
- **Entre rodadas / aguardando escolha manual:** mensagem de "desempate em andamento" ou "a streamer vai escolher".
- **Depois de encerrada:** filme **vencedor em destaque**, com a lista dos outros filmes que participaram embaixo. Somente consulta, sem botão de votar.
- **Voto já dado:** depois de votar, o botão some e aparece uma confirmação ("voto registrado"). Sem mostrar placar enquanto estiver secreto.
- **Link inexistente:** mensagem simples de "votação não encontrada".

### 3.8 Tempo real e cronômetro (decidido)

- Usar **Supabase Realtime** já na primeira versão para as telas mudarem sozinhas: filme adicionado, votação aberta, rodada nova, rodada encerrada, vencedor definido.
- O servidor **não manda o tempo correndo**. Ele guarda só `termina_em` (data e hora do fim da rodada). Cada tela calcula o que falta localmente, a partir desse valor. Assim ninguém fica adiantado ou atrasado.
- Cuidado com relógio errado no aparelho do usuário: a tela deve corrigir a diferença usando a hora do servidor (o servidor devolve a hora atual junto com o estado e a tela calcula o desvio).
- Ao estender o tempo, `termina_em` muda e todas as telas se ajustam sozinhas.
- Se a conexão em tempo real cair, a tela deve recarregar o estado (e fazer polling leve como reserva).
- **Segredo do voto:** o Realtime só pode publicar mudanças de estado (votação, rodada, filmes). A tabela `votos` **nunca** pode ser assinada pelo público. Com placar secreto, nenhuma contagem sai do servidor até a rodada fechar.

### 3.9 Responsivo (decidido)

- O site deve ser **responsivo para qualquer dispositivo**, com o **celular como prioridade** (muita gente do chat vai votar pelo telefone).
- Celular: a tela de cinema vira uma **lista vertical** de filmes, cada um com pôster e um **botão grande de votar** embaixo.
- Computador e tablet: tela larga de cinema, com as cortinas nas laterais.
- O overlay do OBS tem layout próprio, pensado para 1920x1080 com fundo transparente.
- Testar em telas pequenas desde o começo, não só no final.

### 3.10 Fuso horário (decidido)

- Considerar sempre o horário do Brasil, **GMT-3** (`America/Sao_Paulo`).
- No banco, guardar datas e horas como `timestamptz` (o Postgres guarda em UTC por baixo, o que é o correto).
- **Toda exibição** de data e hora na interface usa `America/Sao_Paulo`, nunca o fuso do aparelho. Usar `Intl.DateTimeFormat` com `timeZone: 'America/Sao_Paulo'`.
- Os cronômetros trabalham com duração (minutos e segundos até `termina_em`), então não dependem do fuso.
- Datas escritas no código, nos logs e nas mensagens devem indicar GMT-3 quando aparecerem para a streamer.

### 3.11 IP do visitante no Netlify (decidido, detalhe técnico)

- O IP real do visitante deve ser lido do que o Netlify entrega para a função: `context.ip` nas Netlify Functions v2, ou o cabeçalho `x-nf-client-connection-ip`. Conferir a documentação atual do Netlify na hora de implementar.
- **Não** confiar em `x-forwarded-for` bruto nem pegar o IP da conexão direta, senão todo mundo parece ter o mesmo IP (o do servidor do Netlify) ou o IP pode ser forjado.
- Esse IP alimenta o hash do voto no site e o limite de tentativas de senha.
- Escrever um teste que garante que dois visitantes diferentes geram hashes diferentes.

### 3.12 Segurança e robustez (proposta, a IA deve implementar)

- **Hash do IP:** usar HMAC-SHA256 com `IP_HASH_SALT` como chave secreta (e não um hash simples com sal), porque o espaço de IPs é pequeno e um hash simples pode ser revertido por força bruta se o sal vazar.
- **Retenção:** apagar ou anular `ip_hash` e `cookie_id` dos votos e das tentativas de senha depois de um prazo (sugestão: 30 dias), por privacidade (LGPD). O resultado das votações continua guardado. **Implementado** (migração 0006): job diário às 4h (Brasília) com prazo de 30 dias.
- **Banco e Realtime (decidido na implementação):** **nenhuma** tabela pode ser lida pelo público pela chave anon (RLS ligado e sem políticas públicas). Motivo: se `votacoes` fosse legível, qualquer um listaria todos os links. Todas as leituras passam pelas funções do Netlify. O tempo real usa **Broadcast** enviado pelo servidor num canal com o slug da votação. A mensagem só avisa que o estado mudou, e a tela busca o estado de novo.
- (Texto original) Nenhuma tabela com dado secreto pode ser lida pelo público. A senha fica numa tabela privada separada (ver seção 5). Para o Realtime, usar canais de Broadcast publicados pelo servidor, ou `postgres_changes` apenas em tabelas sem dado sensível (`filmes`, `rodadas`, `votacoes` sem senha). A tabela `votos` nunca é exposta.
- **Links:** o link do **painel** é gerado com aleatoriedade criptográfica, com 16 caracteres, para não ser adivinhável. O link do **chat** é o nome escolhido + 4 caracteres aleatórios (é público por natureza). Os endpoints públicos nunca devolvem o link do painel.
- **Endpoints do painel:** todo endpoint de administração confere a sessão e confere que a sessão pertence à votação da URL, nunca só à existência de um cookie.
- **Limite de requisições:** limitar o endpoint de voto e o de login do painel por IP em hash, para frear robôs.
- **Limites dos serviços gratuitos (conferidos em dezembro de 2026; confirmar de novo se passar muito tempo):**
  - **Supabase, plano grátis:** 200 conexões de Realtime simultâneas (cada pessoa com a página aberta usa uma), 2 milhões de mensagens de Realtime por mês, 100 mensagens por segundo, 500 MB de banco, 5 GB de tráfego, e projetos pausam depois de 7 dias sem uso.
  - **Netlify, plano grátis (modelo de créditos):** 300 créditos por mês, **limite rígido**: ao acabar, o projeto **pausa** até o próximo ciclo. Cada **deploy de produção custa 15 créditos** (então são poucos deploys por mês), a função serverless custa 10 créditos por GB-hora, 2 créditos por 10 mil requisições e 20 créditos por GB de banda. Deploys de pré-visualização são grátis. Contas criadas antes de 4 de setembro de 2025 podem estar no modelo antigo, com limites diferentes; conferir no painel da conta.
  - **Escala esperada:** chat de teste com média de 40 a 50 pessoas e no máximo 75 (ver seção 1). Isso cabe com folga no plano grátis, usando **Realtime para todo mundo** na primeira versão. Somando painel e overlay, são cerca de 80 conexões, contra o limite de 200.
  - **Contador de votos sem estourar o limite de mensagens:** não enviar uma mensagem de Realtime a cada voto (75 votos para 75 telas seriam milhares de mensagens em poucos segundos). **Decidido:** o total é lido por polling leve a cada 3 segundos (ver 3.5). Com 75 pessoas, isso dá cerca de 6 mil requisições por rodada de 4 minutos, bem dentro do plano grátis.
  - **Economizar créditos do Netlify:** desenvolver localmente (`netlify dev`), usar deploys de pré-visualização para testar e fazer **poucos deploys de produção**.
  - **Plano B se o chat crescer** (mais de uns 150 espectadores simultâneos): trocar o Realtime do público por **consulta ao servidor a cada 2 ou 3 segundos** (polling) em um endpoint leve e com cache, mantendo o Realtime só para o painel e o overlay. Outras saídas: Supabase Pro (500 conexões) ou mudar a hospedagem para Cloudflare Pages ou Vercel. Deixar a camada de "estado ao vivo" isolada no código, para trocar Realtime por polling sem mexer nas telas.
- **Supabase pausa projetos grátis inativos.** Antes de cada live, abrir o painel para garantir que o projeto está ativo.
- **Falha da TMDB:** se a TMDB estiver fora do ar, a streamer ainda consegue adicionar filme como texto livre.

## 4. Telas e rotas (proposta)

- `/` — criar votação (nome + senha)
- `/v/:slug` — tela pública de voto (visual de cinema)
- `/admin/:adminSlug` — painel da streamer (link secreto, diferente do link do chat) (pede a senha): adicionar filmes, abrir votação, encerrar rodada, estender tempo, escolher vencedor em caso de empate, ligar placar ao vivo. Deve ter botões para **copiar o link do chat** e o **link do overlay**.
- `/overlay/:slug` — overlay para OBS (fundo transparente)
- Qualquer outra rota — página de "não encontrado"

## 5. Modelo de dados (proposta inicial, refinar na sessão de código)

- `votacoes`: id, slug (link do chat), admin_slug (link secreto do painel), nome, status, placar_ao_vivo (bool), filme_vencedor_id, criado_em (**sem** a senha aqui, para ela nunca vazar pelo Realtime ou pela API pública)
- `votacoes_admin` (privada, sem nenhuma leitura pública): votacao_id, senha_hash
- `filmes`: id, votacao_id, numero (único por votação), titulo, ano, poster_url, tmdb_id, imdb_id, colecao_tmdb_id, texto_livre (bool)
- `rodadas`: id, votacao_id, numero, tipo (`inicial` | `desempate` | `sem_votos`), duracao_segundos, inicia_em, termina_em, status (`agendada` | `aberta` | `encerrada`)
- `rodada_filmes`: rodada_id, filme_id (quais filmes disputam aquela rodada)
- `votos`: id, rodada_id, filme_id, origem (`site` | `twitch`), ip_hash, cookie_id, twitch_user_id, criado_em
- `tentativas_senha`: votacao_id, ip_hash, erros, bloqueado_ate (limite de tentativas erradas por votação + IP em hash)

Restrições de unicidade sugeridas, por rodada: `(rodada_id, cookie_id)` e `(rodada_id, twitch_user_id)` (cada uma só quando o campo existir). O `ip_hash` **não** é único: o limite de 5 votos por IP por rodada é conferido pela função de voto, contando em `votos`, dentro de uma transação. As restrições valem dentro de cada canal: um voto `site` nunca bloqueia um voto `twitch`.
Status da votação (proposta): `rascunho` → `em_andamento` → `aguardando_escolha_manual` → `finalizada`. Com um único filme, vai direto de `rascunho` para `finalizada`. Não deixar abrir com zero filmes.

Fase 2 acrescenta em `votacoes` o campo `canal_twitch` (opcional), para o bot saber de qual chat ler.

## 6. Fases

### Fase 1 — primeira versão

1. Esqueleto do projeto (Vite + React + TS, Netlify Functions, `APP_NAME` em um lugar só).
2. Banco no Supabase: tabelas, restrições, RLS.
3. Criar votação com senha e acesso ao painel.
4. Busca de filmes na TMDB (função no servidor), com bloqueio de repetido e de mesma coleção, e texto livre.
5. Abrir votação: travar a lista, caso de filme único.
6. Rodadas com cronômetro no servidor, encerrar antes, estender, desempate, rodada vazia e escolha manual.
7. Voto no site (IP em hash + cookie), voto secreto.
8. Tela pública no visual de cinema, responsiva (celular primeiro), com os estados da seção 3.7 e atualização em tempo real da seção 3.8.
9. Overlay para OBS.
10. Testes das regras de rodada e desempate (são a parte mais fácil de errar).
11. Crédito da TMDB no rodapé, página de "não encontrado" e botões de copiar link no painel.
12. Teste ponta a ponta com várias abas e aparelhos (celular e computador) simulando o chat, incluindo o fim do tempo com muita gente votando ao mesmo tempo.
13. Deploy no Netlify (poucos deploys de produção, para não gastar os créditos do plano grátis; testar com deploys de pré-visualização).

### Fase 1.5 — logo depois

- Placar ao vivo com barras (opção da streamer).

### Fase 2 — Twitch (fazer o mais rápido possível depois da fase 1)

- Bot lê o chat da Twitch e conta `!voto N` como voto na rodada aberta.
- Precisa registrar um aplicativo na Twitch (credenciais do bot) e definir de qual canal ler (`canal_twitch` na votação).
- Roda como processo sempre ligado, num servidor pequeno **fora do Netlify** (Railway ou Fly), porque funções serverless não ficam conectadas.
- Grava no mesmo Supabase com `origem = 'twitch'` e `twitch_user_id`.
- Um voto por conta da Twitch (sem problema de IP).
- Canais independentes (decidido): o voto da Twitch não é barrado por um voto anterior no site, e a contagem soma os dois.

### Depois

- Itens da seção 7.2 (mostrar quem indicou, personalização do visual, histórico, nome definitivo, proteção na criação).
- Ideias de nome: CineChat, Sessão da Live, Pipoca Vota.

## 7. Pendências em aberto

### 7.1 Confirmar com a pessoa antes de codar

Pontos que surgiram na revisão do plano. Cada um tem uma **proposta**; a IA deve perguntar e confirmar antes de implementar a parte correspondente.

- [x] **A próxima rodada começa sozinha?** Decidido pela pessoa: sim, resultado por cerca de 10 segundos, contagem "Próxima rodada em 5, 4, 3, 2, 1" e abre sozinha (ver 3.4).
- [x] **Um voto por IP é rígido demais?** Decidido pela pessoa: cookie como trava principal e até 5 votos por IP por rodada (ver 3.3).
- [x] **Rodada sem votos repete uma vez por votação inteira, ou por rodada?** Proposta adotada (a pessoa pode mudar): uma vez por votação inteira (ver 3.4).
- [x] **Quanto o botão "estender" soma?** Proposta adotada (a pessoa pode mudar): +1 minuto e +30 segundos (ver 3.4).
- [x] **No voto secreto, mostrar o total de votos?** Proposta adotada (a pessoa pode mudar): só o total, sem divisão por filme (ver 3.5).
- [x] **Repetição por zero votos num desempate conta como desempate?** Decidido pela pessoa: conta (ver 3.4).
- [x] **Número fixo nos filmes?** Decidido pela pessoa: sim (ver 3.2).
- [x] **Remover filme antes de abrir refaz os números?** Decidido pela pessoa: sim, sem buracos (ver 3.2).
- [x] **Quem entra na escolha manual?** Decidido pela pessoa: só os empatados (ver 3.4).
- [x] **Como o total de votos chega às telas?** Decidido pela pessoa: polling leve a cada 3 s (ver 3.5).
- [x] **Limites do plano grátis (Supabase Realtime e Netlify)** contra o tamanho do chat. Conferido: o chat de teste (até 75 pessoas) cabe no plano grátis com Realtime. Polling fica como plano B (ver 3.12).
- [x] **Como as telas sabem que algo mudou?** Implementado: o servidor manda um aviso "mudou" (sem dados) pelo Broadcast do Supabase, no canal `votacao:<link do chat>`, e cada tela busca o estado de novo no servidor. O estado público fica 1 s em cache no Netlify. Se o Realtime cair, o polling continua (ver 3.8 e 3.12).
- [x] **Navegador que bloqueia cookies pode votar?** Implementado como o plano pede: não. A tela pede para liberar os cookies (ver 3.3).
- [x] **Teste com muita gente votando no fim do tempo** (passo 12). Feito com `npm run e2e:carga`: 75 votos ao redor do fim e 20 telas pedindo para fechar ao mesmo tempo. Nenhum voto perdido nem aceito depois do fim, a rodada fecha uma vez só e o placar bate. Na ferramenta local do Netlify, parte dos votos vai direto na função do banco, porque ela não aguenta dezenas de conexões simultâneas.
- [x] **Cabeçalhos de segurança** (3.12): painel e votação não abrem dentro de quadros de outros sites, o endereço do painel não é enviado a outros sites e, no site publicado, a página só carrega scripts próprios, pôsteres da TMDB e a conexão com o Supabase.
- [x] **Crédito da TMDB conferido nos termos** (API Terms of Use, out/2023): logo oficial menos destacado que o app e o aviso de "não endossado". Feito no rodapé.

### 7.2 Decididas como "fica para depois"

Não perder de vista, e revisar antes de abrir o app para outros streamers ou para uso público.

- [x] **Proteção contra abuso na criação de votações.** Implementado o limite de 5 votações por hora por IP em hash (ver 3.1). Se o app for aberto para muitos streamers, avaliar somar a chave de acesso. Opções consideradas:
  - Chave de acesso só da streamer para poder criar (mais seguro).
  - Limite de votações criadas por hora por IP em hash (mais aberto, bom se outros streamers forem usar).
  - Obrigatório resolver **antes** de divulgar o endereço do site para além da streamer de teste.
- [ ] Mostrar quem indicou cada filme (hoje aparece só o filme).
- [x] Nome definitivo do app: "Cinema com o Chat".
- [ ] Personalização do visual pela streamer.
- [ ] Histórico de filmes já escolhidos, para não repetir.

## 8. Como a IA deve trabalhar neste projeto

- Ler este arquivo inteiro antes de qualquer código, inclusive a seção 7 (pendências em aberto).
- Antes de começar, fazer à pessoa as perguntas da seção 7.1, uma por vez, com a proposta de cada uma.
- Quando uma pendência da seção 7 for resolvida, marcar como feita e mover a regra para a seção correspondente.
- Começar pelo esqueleto do projeto e pelo banco.
- Não inventar regra nova. Se algo não estiver aqui, perguntar.
- Manter as regras de rodada e desempate em código isolado e testável, separado da interface.
- Nunca expor segredos no front-end nem guardar IP puro.
- Explicar em português, de forma simples, o que foi feito a cada etapa.
