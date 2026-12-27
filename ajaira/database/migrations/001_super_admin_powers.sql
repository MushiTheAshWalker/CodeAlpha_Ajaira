-- Extra powers: content moderation for moderators, account deletion for the super admin only.
INSERT IGNORE INTO admin_permissions VALUES ('super_admin','content'),('super_admin','users.delete'),('moderator','content');
