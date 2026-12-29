export interface SearchHit {
  title: string;
  snippet: string;
  url: string;
  source: 'web' | 'github';
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function decodeHtml(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** 必应网页检索（免密钥） */
export async function searchWeb(query: string, limit = 4): Promise<SearchHit[]> {
  if (!query.trim()) return [];
  try {
    const resp = await fetch(`https://cn.bing.com/search?q=${encodeURIComponent(query)}`, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' },
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const blocks = html.match(/<li class="b_algo"[\s\S]*?<\/li>/g) || [];
    const hits: SearchHit[] = [];
    for (const block of blocks) {
      const link = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!link) continue;
      const desc = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      hits.push({
        title: decodeHtml(link[2]),
        snippet: decodeHtml(desc?.[1] || ''),
        url: link[1],
        source: 'web',
      });
      if (hits.length >= limit) break;
    }
    return hits;
  } catch {
    return [];
  }
}

/** GitHub 仓库检索（公开接口，免密钥） */
export async function searchGithub(query: string, limit = 3): Promise<SearchHit[]> {
  if (!query.trim()) return [];
  try {
    const resp = await fetch(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&per_page=${limit}&sort=stars`,
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AI-Eval-Hub' },
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      items?: Array<{
        full_name?: string;
        description?: string | null;
        html_url?: string;
        stargazers_count?: number;
        language?: string | null;
      }>;
    };
    return (data.items || []).map((item) => {
      const meta = [`Stars ${item.stargazers_count ?? 0}`, item.language || ''].filter(Boolean).join(' · ');
      return {
        title: item.full_name || '',
        snippet: [item.description || '', meta].filter(Boolean).join(' — '),
        url: item.html_url || '',
        source: 'github' as const,
      };
    });
  } catch {
    return [];
  }
}

/** 并发执行模型提出的检索词，去重返回 */
export async function runSearchQueries(
  queries: Array<{ source: 'web' | 'github'; query: string }>
): Promise<SearchHit[]> {
  const jobs = queries
    .filter((q) => q.query.trim())
    .slice(0, 5)
    .map((q) => (q.source === 'github' ? searchGithub(q.query) : searchWeb(q.query)));
  const results = await Promise.allSettled(jobs);
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const hit of r.value) {
      if (!hit.title || seen.has(hit.url)) continue;
      seen.add(hit.url);
      hits.push(hit);
    }
  }
  return hits.slice(0, 12);
}

export function formatSearchHits(hits: SearchHit[]): string {
  return hits
    .map((h, i) => `[${i + 1}] ${h.title}（${h.source === 'github' ? 'GitHub' : '网页'}，${h.url}）\n${h.snippet}`)
    .join('\n\n');
}
