// The single source of truth for who may see what. Every read path goes through these fragments.
// Viewer id is bound as :me (0 = signed-out visitor).
const notBlocked = col => `NOT EXISTS (SELECT 1 FROM blocks bk WHERE (bk.user_id=:me AND bk.target_id=${col}) OR (bk.user_id=${col} AND bk.target_id=:me))`;
const follows = col => `EXISTS (SELECT 1 FROM follows fw WHERE fw.follower_id=:me AND fw.followee_id=${col})`;
// Requires: posts p JOIN users u ON u.id=p.user_id JOIN user_profiles pr ON pr.user_id=p.user_id
const postVisible = `p.removed_at IS NULL AND p.publish_at <= UTC_TIMESTAMP() AND u.status='active' AND ${notBlocked('p.user_id')}
  AND (p.user_id=:me OR (p.visibility='public' AND pr.is_private=0) OR (p.visibility<>'only_me' AND ${follows('p.user_id')}))`;
const postFrom = 'FROM posts p JOIN users u ON u.id=p.user_id JOIN user_profiles pr ON pr.user_id=p.user_id';
module.exports = { notBlocked, follows, postVisible, postFrom };
