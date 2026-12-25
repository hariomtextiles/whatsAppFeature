let io;
const onlineUsers = new Map();

const removeSocketRegistration = (socket, shouldEmit = true, preserveOnline = false) => {
    const userId = socket.userId;
    const deviceId = socket.deviceId;
    const tabId = socket.tabId;

    if (!userId || !deviceId) return;

    const user = onlineUsers.get(userId);

    if (user) {
        const device = user.devices.get(deviceId);

        if (device) {
            device.socketIds.delete(socket.id);

            if (tabId && device.tabSockets.get(tabId) === socket.id) {
                device.tabSockets.delete(tabId);
            }

            if (device.socketIds.size === 0) {
                user.devices.delete(deviceId);
            }
        }

        if (user.devices.size === 0 && !preserveOnline) {
            user.lastSeen = new Date();
            user.status = "offline";
        }

        onlineUsers.set(userId, user);
    }

    socket.userId = null;
    socket.deviceId = null;
    socket.tabId = null;

    console.log("User disconnected:", userId, "Device:", deviceId, "Tab:", tabId);

    if (shouldEmit) emitOnlineUsers();
};

const initSocket = (server) => {
    const { Server } = require("socket.io");

    io = new Server(server, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"]
        }
    });

    io.on("connection", (socket) => {

        socket.on("user-login", ({ userId, deviceId, tabId }) => {
            if (!userId || !deviceId || !tabId) return;

            userId = String(userId);
            deviceId = String(deviceId);
            tabId = String(tabId);

            let user = onlineUsers.get(userId);

            if (!user) {
                user = {
                    userId,
                    loginTime: new Date(),
                    lastSeen: null,
                    status: "online",
                    devices: new Map()
                };
            }

            let device = user.devices.get(deviceId);

            if (!device) {
                device = {
                    deviceId,
                    socketIds: new Set(),
                    tabSockets: new Map()
                };
            }

            if (!device.tabSockets) {
                device.tabSockets = new Map();
            }

            const oldSocketId = device.tabSockets.get(tabId);

            // Replace only the previous socket belonging to this exact tab.
            if (oldSocketId && oldSocketId !== socket.id) {
                const oldSocket = io.sockets.sockets.get(oldSocketId);

                if (oldSocket) {
                    removeSocketRegistration(oldSocket, false, true);
                    oldSocket.disconnect(true);
                } else {
                    device.socketIds.delete(oldSocketId);
                    device.tabSockets.delete(tabId);
                }
            }

            if (user.status === "offline") {
                user.loginTime = new Date();
            }

            device.socketIds.add(socket.id);
            device.tabSockets.set(tabId, socket.id);

            user.devices.set(deviceId, device);
            user.status = "online";
            user.lastSeen = null;

            onlineUsers.set(userId, user);

            socket.userId = userId;
            socket.deviceId = deviceId;
            socket.tabId = tabId;

            console.log("User online:", userId, "Device:", deviceId, "Tab:", tabId);

            emitOnlineUsers();
        });

        socket.on("user-logout", () => {
            const userId = socket.userId;
            const deviceId = socket.deviceId;

            if (!userId || !deviceId) return;

            const user = onlineUsers.get(userId);

            if (!user) return;

            const device = user.devices.get(deviceId);

            if (device) {
                const socketIds = Array.from(device.socketIds);

                socketIds.forEach(socketId => {
                    const activeSocket = io.sockets.sockets.get(socketId);

                    if (activeSocket) {
                        removeSocketRegistration(activeSocket, false);
                        activeSocket.disconnect(true);
                    }
                });
            }

            if (user.devices.size === 0) {
                user.lastSeen = new Date();
                user.status = "offline";
            }

            onlineUsers.set(userId, user);

            emitOnlineUsers();

            console.log("Device logged out:", userId, deviceId);
        });

        socket.on("disconnect", () => {
            removeSocketRegistration(socket);
        });
    });

    return io;
};

const getIO = () => io;

const getOnlineUsers = () => Array.from(onlineUsers.values()).map(user => ({
    userId: user.userId,
    loginTime: user.loginTime,
    lastSeen: user.lastSeen,
    status: user.status,
    activeTabs: Array.from(user.devices.values()).reduce((total, device) => total + device.socketIds.size, 0),
    devices: Array.from(user.devices.values()).map(device => ({
        deviceId: device.deviceId,
        activeTabs: device.socketIds.size
    }))
}));

const emitOnlineUsers = () => {
    setTimeout(() => {
        if (io) {
            io.emit("online-users", getOnlineUsers());
        }
    }, 500);
};

module.exports = { initSocket, getIO, getOnlineUsers };