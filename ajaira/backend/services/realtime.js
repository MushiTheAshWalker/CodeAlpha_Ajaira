let io = null;
module.exports = {
  attach: server => { io = server; },
  emitTo: (userId, event, data) => io?.to('user:' + userId).emit(event, data),
  emitPost: (postId, event, data) => io?.to('post:' + postId).emit(event, data),
  isOnline: userId => Boolean(io?.sockets.adapter.rooms.get('user:' + userId)?.size),
  kick: userId => io?.in('user:' + userId).disconnectSockets(true)
};
