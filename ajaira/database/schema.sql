-- AJAIRA baseline schema (MySQL 8, utf8mb4). All times are UTC.
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(24) NOT NULL UNIQUE,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  status ENUM('active','deactivated','suspended','banned') NOT NULL DEFAULT 'active',
  email_verified_at DATETIME NULL,
  suspended_until DATETIME NULL,
  last_seen_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX(created_at), INDEX(status)
);
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  display_name VARCHAR(60) NOT NULL,
  bio VARCHAR(280) NOT NULL DEFAULT '',
  website VARCHAR(190) NOT NULL DEFAULT '',
  location VARCHAR(80) NOT NULL DEFAULT '',
  avatar_url VARCHAR(500) NULL, avatar_id VARCHAR(200) NULL,
  cover_url VARCHAR(500) NULL, cover_id VARCHAR(200) NULL,
  interests VARCHAR(400) NOT NULL DEFAULT '',
  is_private BOOLEAN NOT NULL DEFAULT 0,
  is_verified BOOLEAN NOT NULL DEFAULT 0,
  message_permission ENUM('everyone','following','nobody') NOT NULL DEFAULT 'everyone',
  comment_permission ENUM('everyone','followers','nobody') NOT NULL DEFAULT 'everyone',
  mention_permission ENUM('everyone','following','nobody') NOT NULL DEFAULT 'everyone',
  show_online BOOLEAN NOT NULL DEFAULT 1,
  onboarded BOOLEAN NOT NULL DEFAULT 0,
  pinned_post_id BIGINT UNSIGNED NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_sessions (
  id CHAR(36) PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
  user_agent VARCHAR(255) NOT NULL DEFAULT '', ip VARCHAR(64) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL, revoked_at DATETIME NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS email_verification_tokens (
  token_hash CHAR(64) PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL, expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash CHAR(64) PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL, expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id BIGINT UNSIGNED NOT NULL, followee_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (follower_id, followee_id), INDEX(followee_id),
  FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (followee_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS follow_requests (
  follower_id BIGINT UNSIGNED NOT NULL, followee_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (follower_id, followee_id), INDEX(followee_id),
  FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (followee_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS blocks (
  user_id BIGINT UNSIGNED NOT NULL, target_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (user_id,target_id), INDEX(target_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mutes (
  user_id BIGINT UNSIGNED NOT NULL, target_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (user_id,target_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS restrictions (
  user_id BIGINT UNSIGNED NOT NULL, target_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (user_id,target_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS posts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
  body VARCHAR(2000) NOT NULL DEFAULT '',
  visibility ENUM('public','followers','only_me') NOT NULL DEFAULT 'public',
  repost_of_id BIGINT UNSIGNED NULL,
  publish_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, edited_at DATETIME NULL,
  removed_at DATETIME NULL,
  INDEX(user_id, id), INDEX(publish_at), INDEX(repost_of_id), FULLTEXT(body),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (repost_of_id) REFERENCES posts(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS post_media (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, post_id BIGINT UNSIGNED NOT NULL,
  url VARCHAR(500) NOT NULL, public_id VARCHAR(200) NULL, type ENUM('image','video') NOT NULL,
  alt VARCHAR(300) NOT NULL DEFAULT '', width INT NULL, height INT NULL, position TINYINT NOT NULL DEFAULT 0,
  INDEX(post_id, position), FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS post_reactions (
  user_id BIGINT UNSIGNED NOT NULL, post_id BIGINT UNSIGNED NOT NULL,
  type ENUM('like','love','care','haha','wow','sad','fire') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, post_id), INDEX(post_id, type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS comments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, post_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
  parent_id BIGINT UNSIGNED NULL, body VARCHAR(1000) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, edited_at DATETIME NULL, removed_at DATETIME NULL,
  INDEX(post_id, id), INDEX(parent_id),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS comment_reactions (
  user_id BIGINT UNSIGNED NOT NULL, comment_id BIGINT UNSIGNED NOT NULL,
  type ENUM('like','love','care','haha','wow','sad','fire') NOT NULL,
  PRIMARY KEY (user_id, comment_id), INDEX(comment_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS reposts (
  user_id BIGINT UNSIGNED NOT NULL, post_id BIGINT UNSIGNED NOT NULL, wrapper_post_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, post_id), INDEX(post_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (wrapper_post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mentions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL, post_id BIGINT UNSIGNED NOT NULL, comment_id BIGINT UNSIGNED NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS hashtags (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, tag VARCHAR(50) NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS post_hashtags (
  post_id BIGINT UNSIGNED NOT NULL, hashtag_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (post_id, hashtag_id), INDEX(hashtag_id),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE, FOREIGN KEY (hashtag_id) REFERENCES hashtags(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS hidden_posts (
  user_id BIGINT UNSIGNED NOT NULL, post_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (user_id, post_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS interest_signals (
  user_id BIGINT UNSIGNED NOT NULL, hashtag_id BIGINT UNSIGNED NOT NULL, weight INT NOT NULL DEFAULT 0, PRIMARY KEY (user_id, hashtag_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (hashtag_id) REFERENCES hashtags(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS search_history (
  user_id BIGINT UNSIGNED NOT NULL, term VARCHAR(80) NOT NULL, searched_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, term), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id BIGINT UNSIGNED NOT NULL, post_id BIGINT UNSIGNED NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, post_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS bookmark_collections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL, name VARCHAR(60) NOT NULL,
  UNIQUE(user_id, name), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS collection_posts (
  collection_id BIGINT UNSIGNED NOT NULL, post_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (collection_id, post_id),
  FOREIGN KEY (collection_id) REFERENCES bookmark_collections(id) ON DELETE CASCADE, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS conversations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, dm_key VARCHAR(48) NOT NULL UNIQUE,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX(updated_at)
);
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
  last_read_id BIGINT UNSIGNED NOT NULL DEFAULT 0, last_delivered_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
  muted BOOLEAN NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id), INDEX(user_id),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, conversation_id BIGINT UNSIGNED NOT NULL, sender_id BIGINT UNSIGNED NOT NULL,
  body VARCHAR(2000) NOT NULL DEFAULT '', client_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at DATETIME NULL,
  UNIQUE(sender_id, client_id), INDEX(conversation_id, id),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE, FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS message_attachments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, message_id BIGINT UNSIGNED NOT NULL, url VARCHAR(500) NOT NULL, public_id VARCHAR(200) NULL,
  INDEX(message_id), FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS message_reactions (
  message_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, emoji VARCHAR(16) NOT NULL,
  PRIMARY KEY (message_id, user_id),
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL, actor_id BIGINT UNSIGNED NULL,
  type VARCHAR(24) NOT NULL, post_id BIGINT UNSIGNED NULL, comment_id BIGINT UNSIGNED NULL, text VARCHAR(280) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at DATETIME NULL,
  INDEX(user_id, id), INDEX(user_id, read_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE, FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id BIGINT UNSIGNED NOT NULL, type VARCHAR(24) NOT NULL, enabled BOOLEAN NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, type), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, reporter_id BIGINT UNSIGNED NULL,
  target_type ENUM('user','post','comment','message') NOT NULL, target_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(40) NOT NULL, details VARCHAR(500) NOT NULL DEFAULT '',
  status ENUM('open','resolved','dismissed') NOT NULL DEFAULT 'open',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, resolved_at DATETIME NULL,
  UNIQUE(reporter_id, target_type, target_id), INDEX(status, id),
  FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS report_evidence (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, report_id BIGINT UNSIGNED NOT NULL, snapshot TEXT NOT NULL,
  FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS admin_roles (
  user_id BIGINT UNSIGNED PRIMARY KEY, role ENUM('super_admin','moderator','support') NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS admin_permissions (role VARCHAR(20) NOT NULL, permission VARCHAR(30) NOT NULL, PRIMARY KEY (role, permission));
INSERT IGNORE INTO admin_permissions VALUES
 ('super_admin','dashboard'),('super_admin','users.view'),('super_admin','users.sanction'),('super_admin','users.verify'),
 ('super_admin','reports'),('super_admin','audit'),('super_admin','settings'),('super_admin','admins'),
 ('moderator','dashboard'),('moderator','users.view'),('moderator','users.sanction'),('moderator','reports'),
 ('support','dashboard'),('support','users.view'),('support','users.verify');
CREATE TABLE IF NOT EXISTS moderation_actions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, admin_id BIGINT UNSIGNED NULL, action VARCHAR(30) NOT NULL,
  target_type VARCHAR(20) NOT NULL, target_id BIGINT UNSIGNED NOT NULL, reason VARCHAR(500) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, admin_id BIGINT UNSIGNED NULL, action VARCHAR(40) NOT NULL,
  detail VARCHAR(500) NOT NULL, ip VARCHAR(64) NOT NULL DEFAULT '', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS platform_settings (name VARCHAR(40) PRIMARY KEY, value TEXT NOT NULL);
INSERT IGNORE INTO platform_settings VALUES
 ('registration_open','1'),('announcement',''),
 ('guidelines','Be kind. No harassment, hate, threats, spam, impersonation or sexual content involving minors. Respect other people''s privacy and work.');

CREATE TABLE IF NOT EXISTS stories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
  url VARCHAR(500) NOT NULL, public_id VARCHAR(200) NULL, type ENUM('image','video') NOT NULL,
  audience ENUM('public','followers') NOT NULL DEFAULT 'followers',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL,
  INDEX(user_id, expires_at), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS story_views (
  story_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, PRIMARY KEY (story_id, user_id),
  FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS polls (
  post_id BIGINT UNSIGNED PRIMARY KEY, expires_at DATETIME NOT NULL, FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS poll_options (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, post_id BIGINT UNSIGNED NOT NULL, label VARCHAR(80) NOT NULL,
  FOREIGN KEY (post_id) REFERENCES polls(post_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS poll_votes (
  post_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, option_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (post_id, user_id),
  FOREIGN KEY (post_id) REFERENCES polls(post_id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE
);
