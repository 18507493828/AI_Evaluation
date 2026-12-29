#!/usr/bin/env bash
# 把本地 MySQL 全量同步到远端服务器
# 用法: bash scripts/sync-to-remote.sh
set -euo pipefail

REMOTE="${REMOTE:-ubuntu@159.75.116.187}"
REMOTE_DIR="${REMOTE_DIR:-/www/wwwroot/AI_Evaluation}"
LOCAL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DUMP_LOCAL="$(mktemp -t ai_eval_hub).sql"
DUMP_REMOTE="/tmp/ai_eval_hub_sync.sql"
trap 'rm -f "$DUMP_LOCAL"' EXIT

cd "$LOCAL_DIR"

# 1) 读取本地数据库配置并导出
set -a
# shellcheck disable=SC1091
source .env.local
set +a

echo "==> 导出本地数据库 ${DB_NAME}@${DB_HOST}:${DB_PORT}"
mysqldump -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" \
  --single-transaction --skip-lock-tables --no-tablespaces \
  --set-gtid-purged=OFF --default-character-set=utf8mb4 \
  "$DB_NAME" > "$DUMP_LOCAL"
echo "    导出完成: $(du -h "$DUMP_LOCAL" | cut -f1)"

# 2) 确认 SSH 连接方式（免密直连，否则询问一次密码走 sshpass）
SSH_OPTS="-o StrictHostKeyChecking=accept-new -o ConnectTimeout=10"
SSH=(ssh $SSH_OPTS "$REMOTE")
SCP=(scp $SSH_OPTS)

if ! ssh $SSH_OPTS -o BatchMode=yes "$REMOTE" true 2>/dev/null; then
  if ! command -v sshpass >/dev/null 2>&1; then
    echo "需要免密登录或安装 sshpass（brew install sshpass）" >&2
    exit 1
  fi
  read -r -s -p "请输入 ${REMOTE} 的 SSH 密码: " SSHPASS
  echo
  export SSHPASS
  SSH=(sshpass -e ssh $SSH_OPTS "$REMOTE")
  SCP=(sshpass -e scp $SSH_OPTS)
fi

# 3) 上传 dump
echo "==> 上传到远端 ${REMOTE}:${DUMP_REMOTE}"
"${SCP[@]}" "$DUMP_LOCAL" "${REMOTE}:${DUMP_REMOTE}"

# 4) 远端转码 collation 并导入
echo "==> 远端导入数据库"
"${SSH[@]}" "REMOTE_DIR='${REMOTE_DIR}' DUMP='${DUMP_REMOTE}' bash -s" <<'REMOTE_EOF'
set -euo pipefail
cd "$REMOTE_DIR"

# 远端 MySQL 版本不认 utf8mb4_0900_* 排序规则，统一替换为 unicode_ci
sed -i \
  -e 's/utf8mb4_0900_ai_ci/utf8mb4_unicode_ci/g' \
  -e 's/utf8mb4_0900_as_cs/utf8mb4_unicode_ci/g' \
  "$DUMP"

set -a
source .env.local
set +a

MYSQL=(mysql -h "${DB_HOST:-127.0.0.1}" -P "${DB_PORT:-3306}" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME")
"${MYSQL[@]}" < "$DUMP"
rm -f "$DUMP"

"${MYSQL[@]}" -e "
SELECT 'subject' AS tbl, type AS k, COUNT(*) c FROM subject GROUP BY type
UNION ALL SELECT 'judgment', source_type, COUNT(*) FROM judgment GROUP BY source_type;
"

# 页面为动态渲染，无需重新构建；重载进程确保连接池拿到新数据
pm2 restart ai-eval --update-env >/dev/null 2>&1 || true
REMOTE_EOF

echo "==> 同步完成"
