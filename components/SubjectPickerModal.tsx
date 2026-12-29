'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { TYPE_LABELS, type SubjectType } from '@/lib/types';

export interface PickerSubject {
  id: string;
  name: string;
  vendor: string;
  type: SubjectType;
  overall: number;
}

/** 统一选择器条目：主标题 name、副标题 vendor、右侧数值 score 均可按需传入 */
export interface PickerOption {
  id: string;
  name: string;
  vendor?: string;
  score?: number;
  category?: string;
}

type OptionProps = {
  options: PickerOption[];
  label: string;
  placeholder?: string;
};

type OptionPickerProps = OptionProps & (
  | { multiple?: false; value: string; onChange: (id: string) => void }
  | { multiple: true; value: string[]; onChange: (ids: string[]) => void }
);

const PAGE_SIZE = 8;
const TRACK_ORDER = ['大模型', 'Agent', '开源工具'];

/** 全站统一弹窗选择器：搜索、分页、单选/多选/全选 */
export function OptionPicker(props: OptionPickerProps) {
  const { options, label, placeholder } = props;
  const multiple = props.multiple === true;
  const values = multiple ? (props.value as string[]) : (props.value ? [props.value as string] : []);
  const setValues = (next: string[]) => {
    if (props.multiple === true) (props.onChange as (ids: string[]) => void)(next);
    else (props.onChange as (id: string) => void)(next[0] || '');
  };

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of options) {
      if (s.category) counts.set(s.category, (counts.get(s.category) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        const ia = TRACK_ORDER.indexOf(a.name);
        const ib = TRACK_ORDER.indexOf(b.name);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
  }, [options]);

  useEffect(() => setMounted(true), []);

  const current = options.find((s) => s.id === values[0]);
  const selectedNames = values
    .map((id) => options.find((s) => s.id === id)?.name)
    .filter((x): x is string => Boolean(x));

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return options.filter((s) => {
      if (category && s.category !== category) return false;
      if (!kw) return true;
      return s.name.toLowerCase().includes(kw) || (s.vendor || '').toLowerCase().includes(kw);
    });
  }, [options, keyword, category]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function openModal() {
    setKeyword('');
    const idx = options.findIndex((s) => s.id === values[0]);
    const selectedCategory = options[idx]?.category || '';
    const nextCategory = selectedCategory && categories.length > 1 ? selectedCategory : '';
    setCategory(nextCategory);
    const scoped = nextCategory ? options.filter((s) => s.category === nextCategory) : options;
    const scopedIdx = scoped.findIndex((s) => s.id === values[0]);
    setPage(scopedIdx >= 0 ? Math.floor(scopedIdx / PAGE_SIZE) + 1 : 1);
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
    if (!multiple) {
      setValues([id]);
      setOpen(false);
      return;
    }
    setValues(values.includes(id) ? values.filter((x) => x !== id) : [...values, id]);
  }

  const pages: number[] = [];
  const span = 2;
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - safePage) <= span) pages.push(p);
  }

  return (
    <>
      <button type="button" className="picker-trigger" onClick={openModal}>
        {multiple ? (
          <span className="picker-trigger-main">
            <span className="picker-trigger-name">
              {selectedNames.length ? `已选 ${selectedNames.length} 个${label}` : `选择${label}（可多选）`}
            </span>
            <span className="picker-trigger-vendor">
              {selectedNames.slice(0, 3).join('、') || '支持批量选择与全选'}
              {selectedNames.length > 3 ? ` 等 ${selectedNames.length} 个` : ''}
            </span>
          </span>
        ) : current ? (
          <span className="picker-trigger-main">
            <span className="picker-trigger-name">{current.name}</span>
            {current.vendor && <span className="picker-trigger-vendor">{current.vendor}</span>}
          </span>
        ) : (
          <span className="picker-trigger-vendor">{placeholder || `选择${label}`}</span>
        )}
        <span className="picker-trigger-right">
          {!multiple && current?.score !== undefined && (
            <span className="picker-trigger-score">{current.score.toFixed(1)}</span>
          )}
          <span className="picker-trigger-change">{multiple ? '选择' : '更换'}</span>
        </span>
      </button>

      {open && mounted && createPortal(
        <div className="modal-mask" onClick={close}>
          <div
            className="modal picker-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`选择${label}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h3 className="card-title" style={{ marginBottom: 2 }}>选择{label}</h3>
                <p className="card-desc" style={{ margin: 0 }}>
                  {label} · 共 {options.length} 个{multiple ? ' · 可多选、全选' : ''}
                </p>
              </div>
              <button type="button" className="modal-close" aria-label="关闭弹窗" onClick={close}>×</button>
            </div>

            <div className="picker-search">
              <input
                autoFocus
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
                placeholder="搜索名称或说明"
              />
              {keyword && (
                <button type="button" className="picker-search-clear" onClick={() => { setKeyword(''); setPage(1); }}>
                  清空
                </button>
              )}
            </div>

            {categories.length > 1 && (
              <div className="picker-cats" role="group" aria-label="分类筛选">
                <button
                  type="button"
                  className={`picker-cat ${!category ? 'active' : ''}`}
                  onClick={() => { setCategory(''); setPage(1); }}
                >
                  全部 <span>{options.length}</span>
                </button>
                {categories.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    className={`picker-cat ${category === c.name ? 'active' : ''}`}
                    onClick={() => { setCategory(c.name); setPage(1); }}
                  >
                    {c.name} <span>{c.count}</span>
                  </button>
                ))}
              </div>
            )}

            {multiple && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => setValues([...new Set([...values, ...filtered.map((s) => s.id)])])}
                  disabled={!filtered.length}
                >
                  全选当前结果（{filtered.length}）
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => setValues([...new Set([...values, ...pageItems.map((s) => s.id)])])}
                  disabled={!pageItems.length}
                >
                  全选本页（{pageItems.length}）
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => setValues([])}
                  disabled={!values.length}
                >
                  清空已选
                </button>
              </div>
            )}

            <div className="picker-list">
              {pageItems.length === 0 ? (
                <p className="picker-empty">没有匹配的对象</p>
              ) : (
                pageItems.map((s) => {
                  const active = values.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`picker-item ${active ? 'active' : ''}`}
                      onClick={() => pick(s.id)}
                    >
                      <span className="picker-item-main">
                        <span className="picker-item-name">{s.name}</span>
                        {s.vendor && <span className="picker-item-vendor">{s.vendor}</span>}
                      </span>
                      {s.score !== undefined && <span className="picker-item-score">{s.score.toFixed(1)}</span>}
                      {active && <span className="picker-item-check" aria-hidden="true">✓</span>}
                    </button>
                  );
                })
              )}
            </div>

            <div className="picker-foot">
              <span className="picker-count">
                {multiple && <>已选 {values.length} 个 · </>}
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
                {multiple && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ marginLeft: 8, padding: '6px 14px', fontSize: 12 }}
                    onClick={close}
                  >
                    确定（{values.length}）
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

type SubjectPickerProps = {
  subjects: PickerSubject[];
  typeLabel: string;
};

export function SubjectPicker(
  props: SubjectPickerProps & (
    | { multiple?: false; value: string; onChange: (id: string) => void }
    | { multiple: true; value: string[]; onChange: (ids: string[]) => void }
  )
) {
  const options = useMemo<PickerOption[]>(
    () => props.subjects.map((s) => ({ id: s.id, name: s.name, vendor: s.vendor, score: s.overall, category: TYPE_LABELS[s.type] })),
    [props.subjects]
  );
  const common = { options, label: props.typeLabel };
  if (props.multiple === true) {
    return <OptionPicker {...common} multiple value={props.value} onChange={props.onChange} />;
  }
  return <OptionPicker {...common} value={props.value} onChange={props.onChange} />;
}
