/** The socket.io server, so that services can push events (e.g. a chat message they saved) to members who are online. */
let io = null;

const setIO = (server) => {
  io = server;
};

/** Sends an event to every open connection of a member (each socket joins a room named after its user id). */
const emitToUser = (userId, event, payload) => {
  if (io && userId) io.to(String(userId)).emit(event, payload);
};

module.exports = { setIO, emitToUser };
