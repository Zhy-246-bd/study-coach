'use client';

import { useState } from 'react';

/**
 * 我的搭子码 + 一键复制（客户端组件）。
 * 搭子页是 server component，复制需要浏览器能力，抽成小组件。
 */
export default function BuddyCodeCopy({ code }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 剪贴板不可用时静默失败，用户可手动选中 */
    }
  }

  return (
    <button type="button" className="buddy-code-copy" onClick={copy} title="复制搭子码">
      {copied ? '已复制' : '复制'}
    </button>
  );
}
