'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function SubjectFeedbackForm({ subjectId, loggedIn }: { subjectId: string; loggedIn: boolean }) {
  const router = useRouter();
  const [pros, setPros] = useState('');
  const [cons, setCons] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  if (!loggedIn) {
    return (
      <div className="feedback-login">
        <span>登录后填写优点与缺点</span>
        <a className="btn btn-primary" href={`/login?next=${encodeURIComponent(`/subject/${subjectId}`)}`}>去登录</a>
      </div>
    );
  }

  async function submit() {
    setMsg('');
    setErr('');
    if (!pros.trim() && !cons.trim()) {
      setErr('请至少填写优点或缺点');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/feedbacks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject_id: subjectId, pros: pros.trim(), cons: cons.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || '提交失败');
        return;
      }
      setPros('');
      setCons('');
      setMsg('评价已提交');
      router.refresh();
    } catch {
      setErr('网络异常，请稍后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="feedback-form">
      {msg && <div className="notice notice-success">{msg}</div>}
      {err && <div className="notice notice-error">{err}</div>}
      <div className="feedback-fields">
        <div className="field">
          <label>优点</label>
          <textarea value={pros} onChange={(e) => setPros(e.target.value)} maxLength={1000} placeholder="这个产品做得好的地方" />
        </div>
        <div className="field">
          <label>缺点</label>
          <textarea value={cons} onChange={(e) => setCons(e.target.value)} maxLength={1000} placeholder="这个产品做得不足的地方" />
        </div>
      </div>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
        {busy ? '提交中…' : '提交评价'}
      </button>
    </div>
  );
}
