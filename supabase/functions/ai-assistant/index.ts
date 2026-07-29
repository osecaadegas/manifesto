/**
 * Mediation Assistant — Supabase Edge Function.
 *
 * Strictly non-binding. The assistant explains, summarises and helps prepare;
 * it never decides. Three properties are enforced here rather than trusted:
 *
 *   1. Only advisory purposes are accepted. A request that asks the assistant
 *      to decide is refused outright.
 *   2. Every interaction is logged against the caller and the entity.
 *   3. With no provider configured the function still answers usefully, from
 *      the database, so the platform works without an AI key.
 *
 * Deno runtime. Run with: supabase functions serve ai-assistant
 */

// @ts-expect-error - Deno remote import, resolved at deploy time.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const Deno: { env: { get(key: string): string | undefined } };

const ALLOWED_PURPOSES = [
  'explain_task',
  'explain_tier',
  'summarise_evidence',
  'identify_missing_documentation',
  'prepare_dispute',
  'suggest_questions',
  'suggest_development',
  'build_timeline',
  'detect_contradictions',
] as const;

type Purpose = (typeof ALLOWED_PURPOSES)[number];

const DISCLAIMER_PT =
  'Esta resposta é informativa e não vinculativa. Não substitui uma decisão humana, ' +
  'um auditor ou aconselhamento jurídico.';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface AssistantRequest {
  purpose: Purpose;
  organisationId: string;
  entityType?: 'task' | 'validation' | 'tier' | 'dispute';
  entityId?: string;
  question?: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Authentication required' }, 401);

  // The user's own token: RLS applies to everything this function reads, so
  // the assistant can never surface data the caller could not already see.
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Invalid session' }, 401);

  let body: AssistantRequest;
  try {
    body = (await request.json()) as AssistantRequest;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  if (!ALLOWED_PURPOSES.includes(body.purpose)) {
    return json(
      {
        error: 'unsupported_purpose',
        message:
          'O assistente é não vinculativo: apenas explica, resume e ajuda a preparar. ' +
          'Não aprova, rejeita, altera Tier nem toma decisões disciplinares.',
        allowed: ALLOWED_PURPOSES,
      },
      422,
    );
  }

  const startedAt = Date.now();
  const provider = Deno.env.get('AI_PROVIDER_API_KEY') ? (Deno.env.get('AI_PROVIDER') ?? 'openai') : 'none';

  // Gather grounding facts from the database, always under the caller's RLS.
  const context = await buildContext(supabase, body);

  let answer: string;
  if (provider === 'none') {
    // No provider configured: still useful, just deterministic.
    answer = describeWithoutProvider(body.purpose, context);
  } else {
    try {
      answer = await askProvider(provider, body, context);
    } catch (error) {
      // A provider failure must never look like a decision, nor be silent.
      return json(
        {
          error: 'provider_unavailable',
          message: 'O assistente está indisponível. A aplicação continua a funcionar normalmente.',
          detail: (error as Error).message,
        },
        503,
      );
    }
  }

  // Log the interaction. Required whenever AI touches a decision context.
  await supabase.rpc('log_ai_interaction', {
    p_organisation_id: body.organisationId,
    p_purpose: body.purpose,
    p_provider: provider,
    p_model: Deno.env.get('AI_PROVIDER_MODEL') ?? null,
    p_prompt_summary: (body.question ?? body.purpose).slice(0, 500),
    p_response_summary: answer.slice(0, 500),
    p_related_entity_type: body.entityType ?? null,
    p_related_entity_id: body.entityId ?? null,
    p_tokens: null,
    p_latency_ms: Date.now() - startedAt,
  });

  return json({
    answer,
    disclaimer: DISCLAIMER_PT,
    is_binding: false,
    provider,
    context_used: Object.keys(context),
  });
});

/** Reads only what the caller is already allowed to see. */
async function buildContext(
  supabase: ReturnType<typeof createClient>,
  body: AssistantRequest,
): Promise<Record<string, unknown>> {
  const context: Record<string, unknown> = {};

  if (body.entityType === 'task' && body.entityId) {
    const { data: task } = await supabase.from('tasks').select('*').eq('id', body.entityId).maybeSingle();
    context.task = task;

    const { data: evidence } = await supabase
      .from('evidence_items')
      .select('kind, label, source_kind, integrity_status')
      .eq('task_id', body.entityId);
    context.evidence = evidence;

    const { data: validations } = await supabase
      .from('validations')
      .select('decision, explanation, confidence, created_at')
      .eq('task_id', body.entityId);
    context.validations = validations;
  }

  if (body.entityType === 'tier') {
    const { data: history } = await supabase
      .from('tier_history')
      .select('new_sublevel, movement, reason, factors_considered, factors_not_considered, rule_version_label')
      .order('created_at', { ascending: false })
      .limit(5);
    context.tier_history = history;
  }

  if (body.entityType === 'dispute' && body.entityId) {
    const { data: dispute } = await supabase.from('disputes').select('*').eq('id', body.entityId).maybeSingle();
    context.dispute = dispute;
  }

  return context;
}

/** Deterministic, grounded answers when no AI provider is configured. */
function describeWithoutProvider(purpose: Purpose, context: Record<string, unknown>): string {
  switch (purpose) {
    case 'identify_missing_documentation': {
      const task = context.task as { evidence_requirements?: Array<{ kind: string; label: string; mandatory: boolean }> } | undefined;
      const provided = new Set(((context.evidence as Array<{ kind: string }>) ?? []).map((item) => item.kind));
      const missing = (task?.evidence_requirements ?? [])
        .filter((requirement) => requirement.mandatory && !provided.has(requirement.kind))
        .map((requirement) => requirement.label);
      return missing.length === 0
        ? 'Toda a evidência obrigatória definida para esta tarefa foi submetida.'
        : `Falta submeter: ${missing.join(', ')}.`;
    }

    case 'summarise_evidence': {
      const evidence = (context.evidence as Array<{ label: string; source_kind: string }>) ?? [];
      return evidence.length === 0
        ? 'Ainda não existe evidência submetida para esta tarefa.'
        : `Foram submetidas ${evidence.length} peça(s) de evidência: ` +
            evidence.map((item) => `${item.label} (${item.source_kind})`).join('; ') + '.';
    }

    case 'explain_tier': {
      const history = (context.tier_history as Array<{ new_sublevel: string; reason: string; rule_version_label: string }>) ?? [];
      const latest = history[0];
      return latest
        ? `O Tier atual é ${latest.new_sublevel}, calculado com a versão de regras ${latest.rule_version_label}. ` +
            `Motivo registado: ${latest.reason}`
        : 'Ainda não existe uma avaliação de Tier registada.';
    }

    case 'build_timeline': {
      const validations = (context.validations as Array<{ decision: string; created_at: string }>) ?? [];
      return validations.length === 0
        ? 'Ainda não existem decisões registadas para construir uma cronologia.'
        : validations
            .map((entry) => `${new Date(entry.created_at).toLocaleDateString('pt-PT')}: ${entry.decision}`)
            .join('\n');
    }

    default:
      return (
        'O assistente de IA não está configurado nesta instalação. ' +
        'Toda a informação necessária continua disponível nos ecrãs de tarefa, evidência e explicação de Tier.'
      );
  }
}

/** Provider abstraction: swap the implementation without touching callers. */
async function askProvider(
  provider: string,
  body: AssistantRequest,
  context: Record<string, unknown>,
): Promise<string> {
  const apiKey = Deno.env.get('AI_PROVIDER_API_KEY');
  const model = Deno.env.get('AI_PROVIDER_MODEL') ?? 'gpt-4o-mini';

  const systemPrompt =
    'És um assistente de mediação numa plataforma de identidade profissional baseada em evidência. ' +
    'Explicas, resumes e ajudas a preparar argumentos. NUNCA tomas decisões disciplinares, ' +
    'NUNCA aprovas ou rejeitas evidência, NUNCA alteras um Tier e NUNCA te apresentas como advogado. ' +
    'Responde em português de Portugal, de forma clara e curta. ' +
    'Baseia-te apenas nos factos fornecidos; se faltarem dados, di-lo explicitamente.';

  const userPrompt =
    `Objetivo: ${body.purpose}\n` +
    (body.question ? `Pergunta: ${body.question}\n` : '') +
    `Factos disponíveis (JSON):\n${JSON.stringify(context, null, 2)}`;

  if (provider === 'anthropic') {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey ?? '',
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 800,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!response.ok) throw new Error(`Anthropic responded ${response.status}`);
    const data = await response.json();
    return data.content?.[0]?.text ?? '';
  }

  // Default: OpenAI-compatible endpoint (also covers Azure OpenAI proxies).
  const endpoint = Deno.env.get('AI_PROVIDER_ENDPOINT') ?? 'https://api.openai.com/v1/chat/completions';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 800,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Provider responded ${response.status}`);
  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? '';
}
