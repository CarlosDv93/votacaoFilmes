# Cinema com o Chat

Site para a streamer e o chat da live escolherem juntos o filme da noite.

A streamer cria uma votação, adiciona os filmes (com busca na TMDB, que traz o pôster) e abre as rodadas. O chat vota pelo link público, e o resultado aparece ao vivo no site e num overlay para o OBS.

> O plano completo, com todas as regras e decisões, está em [`PLANO.md`](PLANO.md).

## Como funciona

1. **Criar a votação** na página inicial: nome, senha do painel e nome do link do chat.
   O site gera dois links:
   - **Painel da streamer** (`/admin/<código aleatório>`): link secreto, protegido por senha. No painel, os links ficam ocultos e só aparecem ao clicar no olho 👁, para não vazarem na tela da live.
   - **Link do chat** (`/v/<nome>-<4 caracteres>`): é este que vai para o chat.
2. **Adicionar os filmes**, por busca na TMDB ou por texto livre. Cada filme ganha um número fixo (1, 2, 3…). Remover um filme antes de abrir a votação renumera os outros, sem deixar buracos.
3. **Abrir a votação.** As rodadas seguem sozinhas:
   - Rodada inicial: **4 min**.
   - Empate: **desempate de 3 min**, só com os filmes empatados (no máximo 2 desempates).
   - Ninguém votou: a rodada repete por **2 min** (só uma vez na votação inteira; num desempate, a repetição conta como um dos 2 desempates).
   - Se o empate continuar, a streamer **escolhe na mão** entre os empatados.
   - Entre as rodadas: 10 s de resultado + 5 s de contagem regressiva.
   - No painel, dá para encerrar a rodada antes da hora ou somar +1 min ou +30 s.
4. **Overlay para o OBS** (`/overlay/<link do chat>`): é só adicionar como "Fonte de navegador". O fundo é transparente, e o overlay mostra os filmes com pôster, o tempo, o total de votos e o resultado.

### Regras de voto

- 1 voto por navegador em cada rodada (por cookie). Depois de votar, não dá para trocar o voto.
- No máximo 5 votos por conexão (IP) em cada rodada, para permitir uma casa com várias pessoas e dificultar fraudes. O IP nunca é guardado puro: só um hash com segredo (HMAC).
- O placar fica escondido durante a rodada. Aparece só o total de votos, que as telas atualizam a cada 3 s.

## Tecnologias

| Parte | Tecnologia |
| --- | --- |
| Telas | React 18 + TypeScript + Vite |
| Servidor | Netlify Functions (v2) |
| Banco e tempo real | Supabase (Postgres, RLS, Realtime Broadcast, pg_cron) |
| Filmes e pôsteres | API da TMDB |
| Testes | Vitest + scripts de ponta a ponta |

## Estrutura

```
src/
  paginas/          Inicio, Admin (painel), Votar (página do chat), Overlay (OBS)
  componentes/      partes das telas (lista de filmes, resultado, cronômetro…)
  dominio/          regras puras e testadas (rodadas e desempates, filmes, links)
  estadoAoVivo.ts   atualização ao vivo (Broadcast + polling)
  relogio.ts        acerto do relógio com o servidor
  config.ts         tempos, limites e nome do app (tudo num lugar só)
netlify/functions/  API (criar votação, painel, votar, estado, fechar rodada)
  _lib/             utilitários do servidor (sessão, hash do IP, TMDB, rodadas)
supabase/migrations/ SQL do banco, na ordem 0001 → 0006
scripts/            verificação do banco e testes de ponta a ponta
public/             arquivos estáticos (logo da TMDB)
```

## Segurança

- **RLS ligado em todas as tabelas**, sem acesso público. Todas as leituras e gravações passam pelas Functions, que usam a chave secreta do Supabase. A chave pública serve só para receber o aviso "mudou" do Realtime, que não leva nenhum dado.
- A senha do painel é guardada com bcrypt. Depois de 5 erros, o painel fica bloqueado por 10 min.
- A sessão do painel é um cookie HttpOnly, assinado (HMAC) e ligado àquela votação.
- O voto é gravado numa função SQL atômica, que confere o limite de votos por IP dentro da transação.
- No máximo 5 votações criadas por IP por hora.
- Cabeçalhos de segurança: CSP no build, bloqueio de iframe no site (menos no overlay) e `no-referrer` no painel.
- Dados com mais de 30 dias são apagados todo dia (pg_cron).

## Rodar no computador

Precisa de **Node.js 20+** e de contas grátis no [Supabase](https://supabase.com) e na [TMDB](https://www.themoviedb.org/settings/api).

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie `.env.example` para `.env` e preencha. Cada variável está explicada no próprio arquivo. **O `.env` nunca vai para o git.**
3. No Supabase, em **SQL Editor**, rode as migrações de `supabase/migrations/`, em ordem (0001 → 0006).
4. Confira se o banco ficou certo:
   ```bash
   npm run verificar:banco
   ```
5. Suba o site com as Functions:
   ```bash
   npx netlify dev
   ```

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm test` | Testes unitários (regras de rodada, desempate, links, relógio, segurança) |
| `npm run build` | Confere os tipos e gera o site em `dist/` |
| `npm run verificar:banco` | Confere as permissões e funções do banco (o que a chave pública consegue ou não consegue fazer) |
| `npm run e2e:rodadas` | Teste de ponta a ponta das rodadas e desempates |
| `npm run e2e:voto` | Teste de ponta a ponta do voto e do aviso em tempo real |
| `npm run e2e:tmdb` | Teste de ponta a ponta da busca na TMDB |
| `npm run e2e:carga` | Teste de carga: muitos votos e várias telas fechando a rodada ao mesmo tempo |

Os testes `e2e:*` precisam do `netlify dev` rodando e usam o banco de verdade do `.env`.

## Publicar no Netlify

1. Importe o repositório no Netlify (**Add new site → Import from Git**). O build já está configurado no `netlify.toml`.
2. Em **Site configuration → Environment variables**, cadastre as mesmas variáveis do `.env`.
3. Depois da primeira publicação, rode no SQL Editor do Supabase, com o endereço do seu site:
   ```sql
   update public.configuracao_servidor set site_url = 'https://SEU-SITE.netlify.app';
   ```
   Isso liga a reserva que fecha as rodadas, a cada 30 s, mesmo se ninguém estiver com o site aberto.

## Próximas fases

- **Fase 1.5:** placar ao vivo durante a rodada (opcional).
- **Fase 2:** bot da Twitch, com voto pelo chat usando `!voto N`.

## Créditos

Este site usa a TMDB e as APIs da TMDB, mas não é endossado, certificado nem aprovado de outra forma pela TMDB.

<img src="public/tmdb-logo.svg" alt="TMDB" height="14">
