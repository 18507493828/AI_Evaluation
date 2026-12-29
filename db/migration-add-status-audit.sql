-- 数据库迁移脚本：添加 subject.status、subject_feedback.status、audit_log 表
-- 对已有数据，status 默认设为 published / pending

-- 1. subject 表加 status 列
ALTER TABLE subject
  ADD COLUMN IF NOT EXISTS status ENUM('published','draft','offline') NOT NULL DEFAULT 'published';

-- 2. subject_feedback 表加 status 列
ALTER TABLE subject_feedback
  ADD COLUMN IF NOT EXISTS status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending';

-- 3. 给 subject_feedback.status 加索引
ALTER TABLE subject_feedback
  ADD INDEX IF NOT EXISTS idx_feedback_status (status);

-- 4. 创建 audit_log 表
CREATE TABLE IF NOT EXISTS audit_log (
  id VARCHAR(64) PRIMARY KEY,
  actor VARCHAR(120) NOT NULL,
  action VARCHAR(120) NOT NULL,
  target VARCHAR(255) NOT NULL DEFAULT '',
  detail TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
