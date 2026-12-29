import { loadDatabase } from '@/lib/repo';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, TYPE_LABELS, PERIODS } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function MethodPage() {
  const db = await loadDatabase();
  const totalJudgments = db.judgments.length;
  const aiCount = db.judgments.filter((j) => j.source_type === 'ai_auto').length;
  const humanCount = db.judgments.filter((j) => j.source_type === 'human').length;
  const publicCount = db.judgments.filter((j) => j.source_type === 'public').length;

  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>测评方法</h2></div>
      </div>

      {/* 一、评分维度 */}
      <div className="card">
        <h3 className="card-title">一、各赛道评分维度</h3>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
          每个维度按 0–100 打分。三大赛道各有独立维度体系，覆盖该赛道核心能力面。
        </p>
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
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>
          权重可在管理后台实时调整，调整后全站榜单立即重算。
        </p>
      </div>

      {/* 二、两条打分链路 */}
      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">二、两条打分链路</h3>
        <div style={{ display: 'grid', gap: 16, marginTop: 14 }}>
          <div style={{ borderLeft: '3px solid var(--blue)', paddingLeft: 14 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <span className="pill pill-blue">AI 测评</span>
              <span style={{ fontSize: 13, fontWeight: 600 }}>裁判模型逐题评分</span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.8 }}>
              由 AI 裁判模型对每个对象逐题作答后评分。评分基准来自权威公开排行榜（含时间衰减），确保分数具有横向可比性。
              每条判分记录维度明细、总分、理由与模型输出原文，可在详情页逐题复核。
            </p>
          </div>
          <div style={{ borderLeft: '3px solid var(--teal)', paddingLeft: 14 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <span className="pill pill-teal">开发者测评</span>
              <span style={{ fontSize: 13, fontWeight: 600 }}>社区人工星级评分</span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.8 }}>
              开发者在对象详情页对各维度打 1–5 星评分（对应 20–100 分），直接进入开发者测评榜单。
              票数不足时开发者分数会向 AI 测评分收缩，防止小样本刷榜。
            </p>
          </div>
        </div>
      </div>

      {/* 三、融合与防刷 */}
      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">三、维度加权与防刷规则</h3>

        <div style={{
          background: 'var(--bg-soft)',
          borderRadius: 10,
          padding: 16,
          fontFamily: 'var(--mono, monospace)',
          fontSize: 12.5,
          lineHeight: 2,
          color: 'var(--muted)',
          marginBottom: 16,
          overflowX: 'auto',
        }}>
          <div>// 1. 各维度去极值均值（样本 ≥20 时剔除上下各 5%）</div>
          <div>dim_avg = trimmedMean(所有该维度的评分)</div>
          <div style={{ marginTop: 8 }}>// 2. 维度加权总分</div>
          <div>total = Σ dim_avg[d] × weight[d] / Σ weight[d]</div>
          <div style={{ marginTop: 8 }}>// 3. 开发者测评小样本收缩（向 AI 分靠拢）</div>
          <div>confidence = min(1, 样本数 / 12)</div>
          <div>effective[d] = confidence × human[d] + (1 − confidence) × ai[d]</div>
          <div style={{ marginTop: 8 }}>// 4. 周期榜名次升降（与上一等长窗口对比）</div>
          <div>rank_delta = prev_rank − current_rank</div>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <h4 style={{ fontSize: 13, marginBottom: 6 }}>去极值均值</h4>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              某维度样本量达到 20 条及以上时，排序后剔除最高与最低各 5% 的极端评分再取均值。
              样本不足 20 条时取全量均值。这样可以削弱少量异常高分或低分对排名的拉动。
            </p>
          </div>
          <div>
            <h4 style={{ fontSize: 13, marginBottom: 6 }}>开发者测评小样本收缩</h4>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              开发者测评来源下，如果某对象的评分数不足 12 条，其维度分会按比例向 AI 测评分收缩：
              票数越少越接近 AI 分，票数达到 12 条后开发者意见完整生效。这避免了"3 条高分冲榜"的问题。
            </p>
          </div>
          <div>
            <h4 style={{ fontSize: 13, marginBottom: 6 }}>周期榜与名次升降</h4>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              支持总榜、周榜（7 天）、月榜（30 天）、季榜（90 天）四种周期。周期榜只统计窗口内的判分记录，
              并与上一个等长窗口对比计算名次升降。总榜不计算升降。
            </p>
          </div>
        </div>

        <div style={{ marginTop: 16 }}>
          <h4 style={{ fontSize: 13, marginBottom: 8 }}>关键参数</h4>
          <div className="table-wrap">
            <table>
              <tbody>
                <tr><td style={{ width: 200, color: 'var(--muted)' }}>去极值生效阈值</td><td><b>20 条样本</b>（每维去掉上下各 5%）</td></tr>
                <tr><td style={{ color: 'var(--muted)' }}>开发者测评收缩门槛</td><td><b>12 条</b>（不足时向 AI 分收缩）</td></tr>
                <tr><td style={{ color: 'var(--muted)' }}>置信度分级</td><td><b>≥12 高 / ≥6 中 / &lt;6 低</b></td></tr>
                <tr><td style={{ color: 'var(--muted)' }}>周期窗口</td><td><b>7d / 30d / 90d / all</b></td></tr>
                <tr><td style={{ color: 'var(--muted)' }}>同分排序规则</td><td><b>样本数多者优先</b>，再按名称</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 四、数据来源构成 */}
      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">四、当前数据来源构成</h3>
        <div className="stat-grid">
          <div className="stat"><b>{aiCount}</b><span>AI 测评判分</span></div>
          <div className="stat"><b>{humanCount}</b><span>开发者测评判分</span></div>
          <div className="stat"><b>{publicCount}</b><span>公开榜单数据</span></div>
          <div className="stat"><b>{totalJudgments}</b><span>判分总数</span></div>
        </div>
      </div>

      {/* 五、已知局限 */}
      <div className="card" style={{ marginTop: 16, borderColor: '#ffe3b8', background: '#fffdf8' }}>
        <h3 className="card-title">五、已知局限</h3>
        <ul style={{ margin: '12px 0 0 20px', padding: 0, lineHeight: 2, color: 'var(--muted)', fontSize: 13 }}>
          <li>AI 测评依赖公开信息与权威榜单，对未公开披露的能力（如企业内部实测数据）无法覆盖。</li>
          <li>开发者测评存在自选择偏差：愿意评分的人往往体验强烈（很好或很差），中性用户参与度低。</li>
          <li>大模型赛道的能力指标随版本快速变化，榜单仅代表评测周期内的截面，不宜作为长期结论。</li>
          <li>榜单不构成采购建议。同赛道内不同对象的适用边界差异很大，建议按真实任务做小范围试用。</li>
        </ul>
      </div>

      {/* 六、更新节奏 */}
      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">六、更新节奏</h3>
        <ul style={{ margin: '12px 0 0 20px', padding: 0, lineHeight: 2, color: 'var(--muted)', fontSize: 13 }}>
          <li>AI 测评：管理后台可随时对选定对象重跑，逐题调用裁判模型评分。</li>
          <li>开发者测评：实时累计，用户提交评分后即时进入榜单。</li>
          <li>公开榜单：定期同步权威排行榜数据，作为 AI 测评的基准参考。</li>
          <li>权重调整：管理后台可随时调整各赛道维度权重，调整后全站榜单即时重算。</li>
        </ul>
      </div>

      {/* 七、题库 */}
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
