-- AI 测评平台 MySQL 8.0 建表脚本
-- 字符集 utf8mb4，判分来源统一写入 judgment，维度分拆表便于按维度聚合

CREATE TABLE IF NOT EXISTS subject (
  id VARCHAR(64) PRIMARY KEY,
  type ENUM('llm','agent','tool') NOT NULL,
  name VARCHAR(120) NOT NULL,
  vendor VARCHAR(120) NOT NULL,
  version VARCHAR(64) NOT NULL DEFAULT '',
  tagline VARCHAR(255) NOT NULL DEFAULT '',
  description TEXT,
  logo_text VARCHAR(16) NOT NULL DEFAULT '',
  accent VARCHAR(32) NOT NULL DEFAULT '#2563eb',
  tags JSON,
  website VARCHAR(255) NOT NULL DEFAULT '',
  status ENUM('published','draft','offline') NOT NULL DEFAULT 'published',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_subject_type (type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS dataset (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  subject_type ENUM('llm','agent','tool') NOT NULL,
  version VARCHAR(32) NOT NULL,
  description TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_dataset_version (id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS dataset_item (
  id VARCHAR(64) PRIMARY KEY,
  dataset_id VARCHAR(64) NOT NULL,
  dataset_version VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  prompt TEXT NOT NULL,
  reference_answer TEXT,
  rubric_notes TEXT,
  dimensions JSON,
  difficulty ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_item_dataset (dataset_id, dataset_version),
  INDEX idx_item_difficulty (difficulty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS rubric (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  subject_type ENUM('llm','agent','tool') NOT NULL,
  version VARCHAR(32) NOT NULL,
  dimensions JSON NOT NULL,
  description TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS eval_run (
  id VARCHAR(64) PRIMARY KEY,
  subject_id VARCHAR(64) NOT NULL,
  dataset_id VARCHAR(64) NOT NULL,
  dataset_version VARCHAR(32) NOT NULL,
  rubric_version VARCHAR(32) NOT NULL DEFAULT 'v1',
  source_type ENUM('ai_auto','human','hybrid','public') NOT NULL,
  status ENUM('pending','running','completed','failed') NOT NULL DEFAULT 'completed',
  config_snapshot JSON,
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_run_subject (subject_id, created_at),
  INDEX idx_run_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS run_item (
  id VARCHAR(64) PRIMARY KEY,
  run_id VARCHAR(64) NOT NULL,
  dataset_item_id VARCHAR(64) NOT NULL,
  output_text MEDIUMTEXT,
  trace_url VARCHAR(512) NOT NULL DEFAULT '',
  latency_ms INT NOT NULL DEFAULT 0,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  cost_cny DECIMAL(10,4) NOT NULL DEFAULT 0.0000,
  error_message TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_run_item_run (run_id),
  INDEX idx_run_item_dataset (dataset_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS judgment (
  id VARCHAR(64) PRIMARY KEY,
  run_item_id VARCHAR(64) NOT NULL,
  subject_id VARCHAR(64) NOT NULL,
  dataset_item_id VARCHAR(64) NOT NULL,
  source_type ENUM('ai_auto','human','hybrid','public') NOT NULL,
  judge_id VARCHAR(64) NOT NULL,
  judge_name VARCHAR(120) NOT NULL,
  total_score DECIMAL(5,2) NOT NULL,
  rationale TEXT,
  evidence_url VARCHAR(512) NOT NULL DEFAULT '',
  confidence DECIMAL(4,3) DEFAULT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_judgment_subject_source (subject_id, source_type),
  INDEX idx_judgment_item (dataset_item_id),
  INDEX idx_judgment_run_item (run_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 维度分独立成表：MySQL 无法直接索引 JSON 内部字段，按维度排名/雷达图走普通索引
CREATE TABLE IF NOT EXISTS judgment_score (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  judgment_id VARCHAR(64) NOT NULL,
  dimension VARCHAR(48) NOT NULL,
  score DECIMAL(5,2) NOT NULL,
  weight DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  UNIQUE KEY uk_judgment_dimension (judgment_id, dimension),
  INDEX idx_dimension_score (dimension, score),
  CONSTRAINT fk_score_judgment FOREIGN KEY (judgment_id) REFERENCES judgment(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS review_task (
  id VARCHAR(64) PRIMARY KEY,
  dataset_item_id VARCHAR(64) NOT NULL,
  left_run_item_id VARCHAR(64) NOT NULL,
  right_run_item_id VARCHAR(64) NOT NULL,
  status ENUM('pending','completed','skipped') NOT NULL DEFAULT 'pending',
  reviewer VARCHAR(64) NOT NULL DEFAULT '',
  winner ENUM('left','right','tie') DEFAULT NULL,
  note TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_review_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS leaderboard_snapshot (
  id VARCHAR(64) PRIMARY KEY,
  subject_type ENUM('llm','agent','tool') NOT NULL,
  source_type ENUM('ai_auto','human','hybrid','public','all') NOT NULL,
  dataset_version VARCHAR(32) NOT NULL,
  rows_json JSON NOT NULL,
  sample_count INT NOT NULL DEFAULT 0,
  published_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_snapshot_lookup (subject_type, source_type, dataset_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS app_user (
  id VARCHAR(64) PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,
  nickname VARCHAR(40) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','reviewer') NOT NULL DEFAULT 'reviewer',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_user_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS app_session (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_session_user (user_id),
  CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS app_setting (
  k VARCHAR(64) PRIMARY KEY,
  v JSON,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS subject_feedback (
  id VARCHAR(64) PRIMARY KEY,
  subject_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(64) NOT NULL,
  nickname VARCHAR(40) NOT NULL,
  pros TEXT,
  cons TEXT,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_feedback_subject (subject_id, created_at),
  INDEX idx_feedback_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id VARCHAR(64) PRIMARY KEY,
  actor VARCHAR(120) NOT NULL,
  action VARCHAR(120) NOT NULL,
  target VARCHAR(255) NOT NULL DEFAULT '',
  detail TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
