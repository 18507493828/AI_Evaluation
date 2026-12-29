'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SubjectType } from '@/lib/types';

export interface PickerSubject {
  id: string;
  name: string;
  vendor: string;
  type: SubjectType;
  overall: number;
}

interface Props {
  subjects: PickerSubject[];
  value: string;
  typeLabel: string;
  onChange: (id: string) => void;
}

const PAGE_SIZE = 8;

export function SubjectPicker({ subjects, value, typeLabel, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => setMounted(true), []);

  const current = subjects.find((s) => s.id === value);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return subjects;
    return subjects.filter(
      (s) => s.name.toLowerCase().includes(kw) || s.vendor.toLowerCase().includes(kw)
    );
  }, [subjects, keyword]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function openModal() {
    setKeyword('');
    const idx = subjects.findIndex((s) => s.id === value);
    setPage(idx >= 0 ? Math.floor(idx / PAGE_SIZE) + 1 : 1);
    setOpen(true);
  }

  function close() {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function pick(id: string) {
    onChange(id);
    setOpen(false);
  }

  const pages: number[] = [];
  const span = 2;
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - safePage) <= span) pages.push(p);
  }

  return (
    <>
      <button type="button" className="picker-trigger" onClick={openModal}>
        {current ? (
          <span className="picker-trigger-main">
            <span className="picker-trigger-name">{current.name}</span>
            <span className="picker-trigger-vendor">{current.vendor}</span>
          </span>
        ) : (
          <span className="picker-trigger-vendor">选择{typeLabel}</span>
        )}
        <span className="picker-trigger-right">
          {current && <span className="picker-trigger-score">{current.overall.toFixed(1)}</span>}
          <span className="picker-trigger-change">更换</span>
        </span>
      </button>

      {open && mounted && createPortal(
        <div className="modal-mask" onClick={close}>
          <div
            className="modal picker-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`选择${typeLabel}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h3 className="card-title" style={{ marginBottom: 2 }}>选择{typeLabel}</h3>
                <p className="card-desc" style={{ margin: 0 }}>{typeLabel} · 共 {subjects.length} 个</p>
              </div>
              <button type="button" className="modal-close" aria-label="关闭弹窗" onClick={close}>×</button>
            </div>

            <div className="picker-search">
              <input
                autoFocus
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
                placeholder="搜索名称或厂商"
              />
              {keyword && (
                <button type="button" className="picker-search-clear" onClick={() => { setKeyword(''); setPage(1); }}>
                  清空
                </button>
              )}
            </div>

            <div className="picker-list">
              {pageItems.length === 0 ? (
                <p className="picker-empty">没有匹配的对象</p>
              ) : (
                pageItems.map((s) => {
                  const active = s.id === value;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`picker-item ${active ? 'active' : ''}`}
                      onClick={() => pick(s.id)}
                    >
                      <span className="picker-item-main">
                        <span className="picker-item-name">{s.name}</span>
                        <span className="picker-item-vendor">{s.vendor}</span>
                      </span>
                      <span className="picker-item-score">{s.overall.toFixed(1)}</span>
                      {active && <span className="picker-item-check" aria-hidden="true">✓</span>}
                    </button>
                  );
                })
              )}
            </div>

            <div className="picker-foot">
              <span className="picker-count">
                共 {filtered.length} 个 · 第 {safePage} / {totalPages} 页
              </span>
              <div className="picker-pager">
                <button
                  type="button"
                  className="pager-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage(safePage - 1)}
                >
                  上一页
                </button>
                {pages.map((p, i) => {
                  const prev = pages[i - 1];
                  const gap = prev && p - prev > 1;
                  return (
                    <span key={p} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {gap && <span className="pager-gap">…</span>}
                      <button
                        type="button"
                        className={`pager-num ${p === safePage ? 'active' : ''}`}
                        onClick={() => setPage(p)}
                      >
                        {p}
                      </button>
                    </span>
                  );
                })}
                <button
                  type="button"
                  className="pager-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                >
                  下一页
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
