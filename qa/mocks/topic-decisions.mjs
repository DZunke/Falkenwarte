import { readJson, sendJson } from './http.mjs';

let answers = [];
let journal = [];

export function resetTopicDecisions() {
  answers = [];
  journal = [];
}

export async function topicDecisions(path, request, response) {
  if (path === '/__qa/topic-reviews' && request.method === 'POST') {
    answers = (await readJson(request)).answers ?? [];
    return sendJson(response, 200, { configured: true });
  }
  if (path === '/__qa/topic-reviews') return sendJson(response, 200, { journal });
  if (request.method !== 'POST' || request.headers.authorization !== 'Bearer isolated-decisions-qa-key')
    return sendJson(response, 401, {});
  const payload = await readJson(request);
  const input = payload.input?.[0]?.content?.[0];
  const questions = payload.questions ?? [];
  if (
    payload.model !== 'gpt-6-luna' ||
    input?.type !== 'input_json' ||
    !input.data?.request?.title ||
    questions.length < 3 ||
    questions.some((q) => q.type !== 'predicate' || !q.instructions)
  )
    return sendJson(response, 400, {});
  journal.push({ input: input.data, questions: questions.map((q) => q.name) });
  const disposition = answers.shift() ?? 'satisfied';
  if (disposition === 'unavailable') return sendJson(response, 503, {});
  if (disposition === 'malformed') return sendJson(response, 200, { answers: [] });
  return sendJson(response, 200, {
    model: payload.model,
    answers: questions.map((q, i) =>
      disposition === 'refusal' && i === 0
        ? { name: q.name, type: 'refusal', reason: 'refused' }
        : { name: q.name, type: 'predicate', probability: disposition === q.name ? 0.1 : 0.99 },
    ),
  });
}
