import { loadDatabase } from '@/lib/repo';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, TYPE_LABELS } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function MethodPage() {
  const db = await loadDatabase();
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>测评方法</h2></div>
      </div>

      <div className="card">
        <h3 className="card-title">各赛道评分维度</h3>
        <div className="grid-3">
          {(['llm', 'agent', 'tool'] as const).map((type) => (
            <div key={type}>
              <h4 style={{ margin: '0 0 8px', color: 'var(--accent)' }}>{TYPE_LABELS[type]}</h4>
              {DIMENSIONS_BY_TYPE[type].map((d) => (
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
