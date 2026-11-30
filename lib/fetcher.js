// 统一的请求封装：把浏览器底层的英文错误翻译成人话，并处理会话过期。
// 只在客户端组件里使用。

export async function requestJSON(url, { method = 'GET', body, timeout = 90000, redirectOn401 = true } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });

    // 登录接口的 401 是"密码不对"，不能跳转
    if (res.status === 401 && redirectOn401) {
      window.location.href = '/login';
      throw new Error('登录已过期，正在跳转…');
    }

    let data = null;
    try {
      data = await res.json();
    } catch {
      // 服务端没返回 JSON（比如崩溃了）
    }

    if (!res.ok) {
      throw new Error(data?.error || `服务出错了（${res.status}），请稍后再试`);
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('等太久了，可能是网络太慢。点重试再来一次。');
    }
    // fetch 在网络层失败时抛 TypeError，原始信息是 "Failed to fetch"
    if (err instanceof TypeError) {
      throw new Error('网络好像断开了，检查一下连接再重试。');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function postJSON(url, body, options = {}) {
  return requestJSON(url, { ...options, method: 'POST', body });
}

export function deleteJSON(url, body, options = {}) {
  return requestJSON(url, { ...options, method: 'DELETE', body });
}
