-- 数据库迁移脚本：添加 subject.status、audit_log 表，删除 subject_feedback.status
-- 评论默认可见，不需要审核流程

-- 1. subject 表加 status 列
ALTER TABLE subject
  ADD COLUMN IF NOT EXISTS status ENUM('published','draft','offline') NOT NULL DEFAULT 'published';

-- 2. subject_feedback 表删除 status 列（评论默认可见，不再需要审核）
ALTER TABLE subject_feedback
  DROP COLUMN IF EXISTS status;

-- 3. 删除 subject_feedback.status 索引（如果存在）
ALTER TABLE subject_feedback
  DROP INDEX IF EXISTS idx_feedback_status;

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
