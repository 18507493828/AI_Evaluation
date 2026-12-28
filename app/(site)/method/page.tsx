import { loadDatabase } from '@/lib/repo';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, TYPE_LABELS } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function MethodPage() {
  const db = await loadDatabase();
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>测评方法</h2><p>评分维度、权重与题库口径统一，结果可对照</p></div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">大模型：综合智能指数</h3>
          <p className="card-desc">0–100 分，覆盖知识工作、编程、科学与通用能力</p>
          <div className="notice notice-info" style={{ margin: 0 }}>
            综合智能指数由九项评测构成，知识工作、编程、科学与通用能力各占 25%，以 0–100 分呈现。榜单同时展示编程指数与输出价格，便于在能力与成本之间对照。
          </div>
        </div>
        <div className="card">
          <h3 className="card-title">Agent 与开源工具：维度评分</h3>
          <p className="card-desc">按赛道专属维度与权重汇总，AI 测评与开发者测评结果可分别查看</p>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="notice notice-success" style={{ margin: 0 }}>
              <b>AI 测评</b>：用同一套题目运行各款产品，记录答题质量、响应耗时与单次成本，评分标准统一，便于大批量横向对照。
            </div>
            <div className="notice notice-info" style={{ margin: 0 }}>
              <b>开发者测评</b>：隐去产品名称后由评测员盲测比较，按维度打分或选出更好的一份，避免品牌印象影响判断。
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">怎样保证可比性</h3>
        <ul style={{ paddingLeft: 18, margin: 0, color: 'var(--muted)', lineHeight: 2 }}>
          <li>不同赛道的分数不混算，按赛道分别展示</li>
          <li>综合分按各赛道专属维度权重加权汇总，权重固定</li>
          <li>AI 测评与开发者测评结果可分别查看，也可切换综合结果</li>
          <li>题目或评分标准调整后会标明版本，方便对照不同时期的结果</li>
          <li>各赛道题库与维度定义统一，避免口径差异影响横向比较</li>
        </ul>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">各赛道评分维度</h3>
        <p className="card-desc">Agent 与开源工具赛道各自采用专属维度与权重；大模型赛道展示综合智能指数</p>
        <div className="grid-3">
          {(['llm', 'agent', 'tool'] as const).map((type) => (
            <div key={type}>
              <h4 style={{ margin: '0 0 8px', color: 'var(--accent)' }}>{TYPE_LABELS[type]}</h4>
              {type === 'llm' ? (
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.8 }}>
                  综合智能指数（0–100）：知识工作 25% · 编程 25% · 科学 25% · 通用能力 25%，由九项评测组成。
                </div>
              ) : DIMENSIONS_BY_TYPE[type].map((d) => (
                <div key={d.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--line-soft)', fontSize: 12 }}>
                  <span>{DIMENSION_LABELS[d.key] || d.key}</span>
                  <b>{Math.round(d.weight * 100)}%</b>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">当前题库</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>题库</th><th>赛道</th><th>版本</th><th>题量</th><th>说明</th></tr></thead>
            <tbody>
              {db.datasets.map((d) => (
                <tr key={d.id}>
                  <td><b>{d.name}</b></td>
                  <td>{TYPE_LABELS[d.subject_type]}</td>
                  <td>{d.version}</td>
                  <td>{db.dataset_items.filter((i) => i.dataset_id === d.id).length}</td>
                  <td style={{ color: 'var(--muted)' }}>{d.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
