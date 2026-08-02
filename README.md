# Motor de Evidência Operacional

MVP mobile-first para ordens de trabalho, tarefas, provas fotográficas privadas, validação e histórico operacional. O backend Supabase pode ser reutilizado por uma futura aplicação React Native ou Expo.

## Stack

- Next.js 16 App Router, React 19 e TypeScript estrito
- Tailwind CSS 4, React Hook Form e Zod
- Supabase Auth, PostgreSQL, Row Level Security e Storage privado
- PWA instalável com shell básico e aviso de falta de ligação
- Vitest para testes focados

## Configuração local

Requer Node.js 22 ou superior e um projeto Supabase.

```bash
npm install
cp .env.example .env.local
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
npm run dev
```

No Windows PowerShell com execução de scripts bloqueada, use `npm.cmd` e `npx.cmd`.

Variáveis obrigatórias:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<chave-publicável-ou-anon>
SUPABASE_SERVICE_ROLE_KEY=<service-role-apenas-no-servidor>
```

Nunca exponha `SUPABASE_SERVICE_ROLE_KEY` no browser nem use o prefixo `NEXT_PUBLIC_` nessa variável.

## Supabase

A migration em `supabase/migrations` cria empresas, perfis, membros, ordens, tarefas, atribuições, bloqueios, provas, validações, histórico imutável, índices, triggers, RLS e o bucket privado `evidencias`.

Na página de entrada, uma empresa escolhe **Sou uma empresa** e preenche o registo do gestor e da organização. Depois de confirmar o email, a aplicação cria a empresa e associa o primeiro utilizador como gestor. Um trabalhador escolhe **Sou trabalhador**, mas só pode ativar uma conta previamente convidada por um gestor em `/users`; o convite permite definir a palavra-passe sem a guardar no código.

### Dados de demonstração

Crie primeiro um gestor, dois funcionários e um prestador. Depois execute `supabase/seed.sql`. O seed cria duas ordens e tarefas em execução, bloqueada, a aguardar validação e rejeitada. As provas do seed são apenas metadados; carregue fotografias reais pela aplicação para visualizar imagens.

## Fluxos

- Gestor: dashboard, ordens, tarefas, atribuição, utilizadores, validação, histórico e CSV em `/api/exports/tasks`.
- Funcionário/prestador: apenas tarefas atribuídas, início, bloqueio, retoma, fotografia, localização opcional, conclusão e correção após rejeição.
- As imagens usam URLs assinadas com validade de cinco minutos.
- A localização é pedida uma vez no envio; a recusa não impede o upload.

## Verificação

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Os testes cobrem validações críticas e as guardas RLS/transições da migration. Para testes comportamentais completos de RLS, aplique a migration numa stack Supabase local com Docker ou num branch remoto e teste utilizadores de empresas e perfis diferentes.

## Deploy na Vercel

1. Crie o projeto Supabase e aplique a migration.
2. Configure em Supabase Auth o URL do site e `https://<dominio>/reset-password` como redirecionamento.
3. Importe o repositório na Vercel.
4. Configure as três variáveis de ambiente em Production e Preview.
5. Faça deploy e confirme `/api/health`, login, upload, validação e instalação PWA.

## Limites da Fase 1

- Sem aplicação nativa, sincronização offline avançada, push, mapas, seguimento contínuo, chat, faturação ou IA.
- O service worker mantém apenas o shell; operações exigem ligação.
- Convites dependem do SMTP do Supabase. Em produção deve ser configurado SMTP próprio.
- A publicação efetiva na Vercel e a migration remota exigem contas e credenciais do cliente.
