import { createHash } from "node:crypto";
let io;
export const sessionKey = (id) => createHash("sha256").update(id).digest("hex");
export function sockets(server, session, engine) {
  io = server;
  io.engine.use(session);
  io.use((socket, next) =>
    socket.request.session?.uid ? next() : next(Error("Select a profile")),
  );
  io.on("connection", (socket) => {
    const key = sessionKey(socket.request.sessionID);
    socket.join(key);
    socket.emit("engine:status", engine.status());
    const listener = (status) => socket.emit("engine:status", status);
    engine.on("status", listener);
    socket.on("disconnect", () => engine.off("status", listener));
  });
}
export const send = (room, event, data) => io?.to(room).emit(event, data);
export const disconnect = (room) => io?.in(room).disconnectSockets(true);
