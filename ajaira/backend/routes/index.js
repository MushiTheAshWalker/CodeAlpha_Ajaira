const { Router } = require('express');
const v = require('../validators');
const { body, check, id, text } = v;
const { requireAuth: auth, requireVerified: verified, requirePermission: can } = require('../middleware/auth');
const { limit } = require('../middleware/security');
const { upload } = require('../services/media');
const A = require('../controllers/auth'), U = require('../controllers/users'), P = require('../controllers/posts'), C = require('../controllers/comments'),
  F = require('../controllers/feeds'), S = require('../controllers/search'), M = require('../controllers/messages'), X = require('../controllers/misc'), AD = require('../controllers/admin');

const api = Router();
const mount = (path, build) => { const r = Router(); build(r); api.use(path, r); };
const reaction = body('type').isIn(['like', 'love', 'care', 'haha', 'wow', 'sad', 'fire']).withMessage('Unknown reaction.');
const visibility = body('visibility').optional().isIn(['public', 'followers', 'only_me']).withMessage('Unknown visibility.');
const writes = limit(60, 1);

api.get('/ping', (req, res) => res.json({ ok: true, time: new Date() }));
api.get('/guidelines', async (req, res) => res.json({ text: (await require('../config/db').one("SELECT value FROM platform_settings WHERE name='guidelines'")).value }));

mount('/auth', r => {
  const sensitive = limit(10, 15, 'Too many attempts. Please wait 15 minutes.');
  r.get('/me', A.me);
  r.get('/available', limit(60, 1), A.available);
  r.post('/register', limit(8, 60), check([v.username, v.password('password'),
    body('name').isString().trim().isLength({ min: 1, max: 60 }).withMessage('Enter your name (up to 60 characters).'),
    body('email').isString().trim().isEmail().isLength({ max: 190 }).withMessage('Enter a valid email address.'),
    body('confirm').custom((c, { req }) => c === req.body.password).withMessage('Passwords do not match.'),
    body('terms').equals('true').withMessage('Accept the terms and confirm you are 13 or older.')]), A.register);
  r.post('/login', sensitive, check([body('identifier').isString().trim().notEmpty().withMessage('Enter your username or email.'), body('password').isString().notEmpty().withMessage('Enter your password.')]), A.login);
  r.post('/logout', A.logout);
  r.get('/socket-token', auth, A.socketToken);
  r.post('/verify', sensitive, check([body('token').isString()]), A.verifyEmail);
  r.post('/resend', auth, limit(3, 15), A.resend);
  r.post('/forgot', limit(5, 15), check([body('email').isString().isEmail().withMessage('Enter a valid email address.')]), A.forgot);
  r.post('/reset', sensitive, check([body('token').isString(), v.password('password')]), A.reset);
  r.post('/password', auth, sensitive, check([body('current').isString(), v.password('password')]), A.changePassword);
});
mount('/users', r => {
  r.get('/suggestions', auth, U.suggestions);
  r.get('/:username', U.profile);
  r.get('/:username/posts', U.userPosts);
  r.get('/:username/:kind', (req, res, next) => ['followers', 'following'].includes(req.params.kind) ? U.network(req, res) : next());
  r.post('/:username/:kind', auth, writes, U.setRelation(true));
  r.delete('/:username/:kind', auth, U.setRelation(false));
});
mount('/profiles', r => {
  r.patch('/me', auth, check([text('name', 60), text('bio', 280), text('location', 80), body('name').optional().trim().notEmpty().withMessage('Name cannot be empty.'),
    body('website').optional({ values: 'falsy' }).isURL({ protocols: ['http', 'https'], require_protocol: true }).isLength({ max: 190 }).withMessage('Website must start with http:// or https://'),
    body(['private', 'showOnline', 'onboarded']).optional().isBoolean({ strict: true }), body('interests').optional().isArray({ max: 12 }),
    body(['messagePermission', 'mentionPermission']).optional().isIn(['everyone', 'following', 'nobody']), body('commentPermission').optional().isIn(['everyone', 'followers', 'nobody'])]), U.updateProfile);
  r.post('/me/:kind', auth, writes, upload.single('file'), U.photo);
});
mount('/follows', r => {
  r.use(auth);
  r.get('/requests', U.requests);
  r.post('/requests/:id', check([id(), body('accept').isBoolean({ strict: true })]), U.answerRequest);
  r.get('/list/:kind', U.relations);
  r.delete('/followers/:username', U.removeFollower);
  r.post('/:username', writes, verified, U.follow);
  r.delete('/:username', U.unfollow);
});
mount('/posts', r => {
  r.get('/scheduled', auth, P.scheduled);
  r.get('/:id', check([id()]), P.get);
  r.get('/:id/reactions', auth, check([id()]), P.reactors);
  r.get('/:id/comments', check([id()]), C.list);
  r.use(auth);
  r.post('/', limit(20, 5), verified, upload.array('files', 4), check([text('body', 2000, 'Post'), visibility]), P.create);
  r.patch('/:id', check([id(), text('body', 2000, 'Post'), visibility]), P.update);
  r.delete('/:id', check([id()]), P.remove);
  r.post('/:id/pin', check([id()]), P.pin);
  r.post('/:id/vote', check([id(), body('optionId').isInt().toInt()]), P.vote);
  r.post('/:id/hide', check([id()]), P.hide);
  r.delete('/:id/hide', check([id()]), P.unhide);
  r.post('/:id/more', check([id()]), P.moreLikeThis);
  r.post('/:id/comments', writes, verified, check([id(), body('body').isString().trim().isLength({ min: 1, max: 1000 }).withMessage('Comments are 1–1000 characters.'), body('parentId').optional({ values: 'null' }).isInt().toInt()]), C.create);
});
mount('/comments', r => {
  r.use(auth);
  r.patch('/:id', check([id(), body('body').isString().trim().isLength({ min: 1, max: 1000 }).withMessage('Comments are 1–1000 characters.')]), C.update);
  r.delete('/:id', check([id()]), C.remove);
  r.put('/:id/reaction', writes, check([id(), reaction]), C.react);
  r.delete('/:id/reaction', check([id()]), C.react);
});
mount('/reactions', r => {
  r.use(auth);
  r.put('/:id', limit(120, 1), check([id(), reaction]), P.react);
  r.delete('/:id', check([id()]), P.unreact);
});
mount('/reposts', r => {
  r.use(auth);
  r.post('/:id', writes, verified, check([id(), text('quote', 2000, 'Quote')]), P.repost);
  r.delete('/:id', check([id()]), P.unrepost);
});
mount('/bookmarks', r => {
  r.use(auth);
  const name = body('name').isString().trim().isLength({ min: 1, max: 60 }).withMessage('Name your collection (up to 60 characters).');
  r.get('/', F.bookmarks);
  r.get('/collections', X.collections);
  r.post('/collections', check([name]), X.saveCollection);
  r.patch('/collections/:id', check([id(), name]), X.saveCollection);
  r.delete('/collections/:id', check([id()]), X.deleteCollection);
  r.put('/collections/:id/:postId', check([id(), id('postId')]), X.collectionPost);
  r.delete('/collections/:id/:postId', check([id(), id('postId')]), X.collectionPost);
  r.put('/:id', check([id()]), P.bookmark);
  r.delete('/:id', check([id()]), P.unbookmark);
});
mount('/feeds', r => { r.use(auth); r.get('/following', F.following); r.get('/discover', F.discover); r.get('/trending', F.trending); });
mount('/hashtags', r => r.get('/:tag', S.hashtag));
mount('/search', r => {
  r.use(limit(120, 1));
  r.get('/', S.search); r.get('/suggest', S.suggest); r.get('/explore', S.explore);
  r.get('/history', auth, S.history); r.delete('/history', auth, S.clearHistory);
});
mount('/conversations', r => {
  r.use(auth);
  r.get('/', M.list);
  r.post('/', writes, verified, check([body('username').isString()]), M.open);
  r.get('/:id/messages', check([id()]), M.history);
  r.post('/:id/messages', writes, verified, upload.single('file'), check([id(), text('body', 2000, 'Message'), body('clientId').isUUID()]), M.send);
  r.post('/:id/read', check([id()]), M.read);
  r.post('/:id/mute', check([id(), body('muted').isBoolean({ strict: true })]), M.mute);
});
mount('/messages', r => {
  r.use(auth);
  r.delete('/:id', check([id()]), M.remove);
  r.put('/:id/reaction', check([id(), body('emoji').optional({ values: 'null' }).isIn(['👍', '❤️', '😂', '😮', '😢', '🔥', '🙏'])]), M.react);
});
mount('/notifications', r => {
  r.use(auth);
  r.get('/', X.notifications); r.get('/preferences', X.preferences); r.put('/preferences', X.setPreference);
  r.post('/read', X.readNotifications); r.post('/:id/read', check([id()]), X.readNotifications); r.delete('/:id', check([id()]), X.deleteNotification);
});
mount('/settings', r => {
  r.use(auth);
  r.get('/sessions', X.sessions); r.delete('/sessions/:id', X.revokeSession);
  r.get('/export', limit(3, 60), X.exportData); r.get('/insights', X.insights);
  r.post('/deactivate', limit(5, 15), X.deactivate); r.post('/delete', limit(5, 15), X.deleteAccount);
});
mount('/reports', r => r.post('/', auth, limit(20, 60), check([body('targetType').isIn(['user', 'post', 'comment', 'message']), body('targetId').isInt({ min: 1 }).toInt(),
  body('reason').isIn(['spam', 'harassment', 'hate', 'violence', 'nudity', 'impersonation', 'self_harm', 'child_safety', 'other']).withMessage('Choose a reason.'), text('details', 500, 'Details')]), X.report));
mount('/stories', r => {
  r.use(auth);
  r.get('/', X.stories); r.post('/', limit(20, 60), verified, upload.single('file'), X.addStory);
  r.post('/:id/view', check([id()]), X.viewStory); r.get('/:id/viewers', check([id()]), X.storyViewers); r.delete('/:id', check([id()]), X.deleteStory);
});
mount('/polls', r => r.post('/:id/vote', auth, check([id(), body('optionId').isInt().toInt()]), P.vote));
mount('/admin', r => {
  const why = body('reason').isString().trim().isLength({ min: 3, max: 500 }).withMessage('Give a reason (3–500 characters).');
  r.use(auth);
  r.get('/me', can('dashboard'), AD.me);
  r.get('/dashboard', can('dashboard'), AD.dashboard);
  r.get('/users', can('users.view'), AD.users);
  r.post('/users/:id/sanction', can('users.sanction'), check([id(), body('action').isIn(['suspend', 'ban', 'restore']), why, body('days').optional().isInt({ min: 1, max: 365 })]), AD.sanction);
  r.post('/users/:id/verify', can('users.verify'), check([id(), body('verified').isBoolean({ strict: true })]), AD.verify);
  r.get('/reports', can('reports'), AD.reports);
  r.post('/reports/:id', can('reports'), check([id(), body('decision').isIn(['remove', 'resolve', 'dismiss']), why]), AD.resolve);
  r.get('/audit', can('audit'), AD.audit);
  r.get('/settings', can('settings'), AD.settings);
  r.put('/settings', can('settings'), AD.saveSettings);
  r.get('/posts', can('content'), AD.posts);
  r.post('/posts/:id', can('content'), check([id(), body('action').isIn(['remove', 'restore']), why]), AD.moderatePost);
  r.post('/users/:id/delete', can('users.delete'), check([id(), why]), AD.deleteUser);
  r.get('/admins', can('admins'), AD.admins);
  r.put('/admins', can('admins'), check([body('username').isString(), body('role').isIn(['super_admin', 'moderator', 'support', 'none'])]), AD.setAdmin);
});
module.exports = api;
