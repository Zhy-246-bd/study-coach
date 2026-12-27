// 一次 LLM 调用的完整闭环：调用 → 抽 JSON → 校验 → 不合格就把错误回灌重试。
// 供应商用 OpenAI 兼容协议，换模型只需要改三个环境变量。

function config() {
  const base = (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const key = process.env.LLM_API_KEY || '';
  const model = process.env.LLM_MODEL || 'deepseek-chat';
  // mock 判定：LLM_MOCK=1 强制模板；LLM_MOCK=0 强制真调用（本地 Ollama 用）；
  // 都没设时，没有 key 就走模板。
  const mockFlag = process.env.LLM_MOCK;
  const mock = mockFlag === '1' ? true : mockFlag === '0' ? false : !key;
  return { base, key, model, mock };
}

// 累计 token 用量，方便估算成本
const usage = { calls: 0, prompt_tokens: 0, completion_tokens: 0 };

export function getUsage() {
  return { ...usage };
}

export function providerInfo() {
  const c = config();
  return { base: c.base, model: c.model, mock: c.mock };
}

/**
 * 当前是否处于 mock 模式（没有 key，或 LLM_MOCK=1）。
 *
 * 调用方用它判断"这次内容到底是 AI 出的还是规则模板出的"。
 * 以前 plan 里 ai_used 一律写 true，而 meta.mock 又是 true，
 * 界面上显示"AI 生成"，实际是模板——这是虚假来源标注。
 */
export function isMockMode() {
  return config().mock;
}

// 从模型输出里抠出 JSON：容忍 ```json 包裹、前后废话、以及被截断的尾巴。
export function extractJSON(text) {
  if (!text || typeof text !== 'string') throw new Error('空输出');

  let s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();

  const start = s.search(/[[{]/);
  if (start < 0) throw new Error('找不到 JSON 起始符');
  s = s.slice(start);

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return JSON.parse(s.slice(0, i + 1));
    }
  }
  throw new Error('JSON 不完整（大概率是输出被截断了）');
}

async function call(messages, timeoutMs) {
  const c = config();
  const controller = new AbortController();
  const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : Number(process.env.LLM_TIMEOUT_MS || 90000);
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(`${c.base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // 本地模型通常不需要 key，此时不要发空的 Authorization
        ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}),
      },
      body: JSON.stringify({
        model: c.model,
        messages,
        temperature: 0.3,
        ...(process.env.LLM_JSON_MODE === '0' ? {} : { response_format: { type: 'json_object' } }),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`HTTP ${res.status}：${body.slice(0, 200)}`);
    }

    const data = await res.json();
    usage.calls += 1;
    if (data?.usage) {
      usage.prompt_tokens += data.usage.prompt_tokens ?? 0;
      usage.completion_tokens += data.usage.completion_tokens ?? 0;
    }
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error('响应里没有 content 字段');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {object} opts
 * @param {string} opts.label   出错时用来定位是哪一步
 * @param {string} opts.system  系统提示
 * @param {string} opts.user    用户提示
 * @param {(raw:any)=>{ok:boolean, value?:any, errors?:string[]}} opts.validate
 * @param {()=>any} opts.mock   降级/无 key 时使用的规则模板
 * @param {(value:any)=>boolean} [opts.accept]
 *   结构合法之后再加一道业务判断。返回 false 会把原因回灌给模型重试；
 *   重试用尽仍不满足就抛错，由调用方决定降级。
 */
export async function chatJSON({ label, system, user, validate, mock, maxRepair = 2, accept = null, timeoutMs = 0 }) {
  const c = config();

  if (c.mock) {
    const obj = mock();
    const r = validate(obj);
    if (!r.ok) throw new Error(`${label}：内置模板未通过校验（${(r.errors || []).join('；')}）`);
    const value = r.value ?? obj;
    if (accept && !accept(value)) {
      throw new Error(`${label}：内置模板不满足业务要求`);
    }
    return value;
  }

  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];

  let lastError = '';

  for (let attempt = 0; attempt <= maxRepair; attempt++) {
    let text;
    try {
      text = await call(messages, timeoutMs);
    } catch (err) {
      throw new Error(`${label}：接口调用失败 —— ${err.message}`);
    }

    let obj = null;
    try {
      obj = extractJSON(text);
    } catch (err) {
      lastError = `输出不是合法 JSON（${err.message}）`;
    }

    if (obj !== null) {
      const r = validate(obj);
      if (r.ok) {
        const value = r.value ?? obj;
        if (!accept || accept(value)) return value;
        lastError = '任务类型缺少「学」：每个学习日至少要有一个 learn（看讲义/学新知识点）的任务，不能整天都是练习或复盘。';
      } else {
        lastError = (r.errors || []).join('；');
      }
    }

    // 把上一轮的错误回灌，让模型自己修
    messages.push({ role: 'assistant', content: text.slice(0, 4000) });
    messages.push({
      role: 'user',
      content: `上一次输出不合格：${lastError}\n请只输出满足全部约束的 JSON，不要任何解释。`,
    });
  }

  throw new Error(`${label}：重试 ${maxRepair} 次后仍不合格 —— ${lastError}`);
}
/**
 * 只要一段短文本（不要 JSON）时用。无 key 时返回 null，由调用方降级。
 * 注意：不能复用 call()，因为那里强制了 response_format=json_object。
 */
export async function chatText({ system, user, maxTokens = 80, temperature = 0.85 }) {
  const c = config();
  if (c.mock) return null;

  const res = await fetch(`${c.base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${c.key}`,
    },
    body: JSON.stringify({
      model: c.model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} — ${detail.slice(0, 120)}`);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? null;
}

