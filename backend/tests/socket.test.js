const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { io } = require("socket.io-client");

const URL = "http://127.0.0.1:5000";

const COOKIE_FILE =
    "/tmp/uprevix-test-cookies.txt";

// ========================================
// READ LOCAL DEMO AUTHENTICATION COOKIE
// ========================================

const getDemoCookie = () => {

    const content = fs.readFileSync(
        COOKIE_FILE,
        "utf8"
    );

    for (const line of content.split("\n")) {

        const fields = line.split("\t");

        if (
            fields.length >= 7 &&
            fields[5] === "uprevix_token"
        ) {
            return `uprevix_token=${fields[6]}`;
        }
    }

    throw new Error(
        "Demo authentication cookie not found"
    );
};

// ========================================
// SOCKET CONNECTION HELPER
// ========================================

const connectSocket = (headers = {}) => {

    return new Promise((resolve, reject) => {

        const socket = io(URL, {
            autoConnect: false,
            forceNew: true,
            reconnection: false,
            timeout: 5000,
            transports: ["websocket"],
            extraHeaders: headers
        });

        const timer = setTimeout(() => {

            socket.disconnect();

            reject(new Error("Connection timed out"));

        }, 8000);

        socket.once("connect", () => {

            clearTimeout(timer);

            resolve(socket);
        });

        socket.once("connect_error", error => {

            clearTimeout(timer);

            socket.disconnect();

            reject(error);
        });

        socket.connect();
    });
};

// ========================================
// TEST 36 — VALID AUTHENTICATION
// ========================================

test("36 - Valid demo authentication", async () => {

    const socket = await connectSocket({
        Cookie: getDemoCookie(),
        Origin: "http://127.0.0.1:5500"
    });

    try {

        assert.equal(socket.connected, true);

    } finally {

        socket.disconnect();
    }
});

// ========================================
// TEST 37 — MISSING AUTHENTICATION
// ========================================

test("37 - Missing authentication rejected", async () => {

    await assert.rejects(
        connectSocket({
            Origin: "http://127.0.0.1:5500"
        }),
        /Authentication required/
    );
});

// ========================================
// TEST 38 — INVALID JWT
// ========================================

test("38 - Invalid JWT rejected", async () => {

    await assert.rejects(
        connectSocket({
            Cookie: "uprevix_token=invalid-demo-token",
            Origin: "http://127.0.0.1:5500"
        }),
        /Invalid or expired authentication/
    );
});

// ========================================
// TEST 39 — UNAUTHORIZED ORIGIN
// ========================================

test("39 - Unauthorized origin rejected", async () => {

    await assert.rejects(
        connectSocket({
            Cookie: getDemoCookie(),
            Origin: "https://unauthorized.example.com"
        }),
        /websocket error|Connection not allowed/i
    );
});

// ========================================
// TEST 40 — AUTHENTICATED DEMO EVENT
// ========================================

test("40 - Authenticated demo status event", async () => {

    const socket = await connectSocket({
        Cookie: getDemoCookie(),
        Origin: "http://127.0.0.1:5500"
    });

    try {

        const response = await new Promise(
            (resolve, reject) => {

                socket.timeout(5000).emit(
                    "demo:status",
                    (error, result) => {

                        if (error) {
                            return reject(error);
                        }

                        resolve(result);
                    }
                );
            }
        );

        assert.equal(response.success, true);

        assert.equal(
            response.data.connected,
            true
        );

        assert.equal(
            response.data.mode,
            "local-demo"
        );

        assert.ok(
            Number.isFinite(
                Date.parse(response.data.serverTime)
            )
        );

    } finally {

        socket.disconnect();
    }
});