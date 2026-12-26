"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");

const {
    createProductionApp
} = require("../productionApp");

let server;
let base;
let databaseFailure = false;

const mockPool = {

    async query() {
        if (databaseFailure) throw new Error("PRIVATE_TEST_ERROR");
        return [[{ ok: 1 }]];
    },

    async execute() {

        if (databaseFailure) throw new Error("PRIVATE_TEST_ERROR");

        return [[{
            id: 1,
            name: "Test Skill",
            category: "technology",
            description: "Fictional test record",
            privateField: "PRIVATE_TEST_MARKER"
        }]];

    }
};

before(async () => {

    await new Promise(resolve => {

        server = createProductionApp(mockPool)
            .listen(0, "127.0.0.1", resolve);

    });

    base = "http://127.0.0.1:" + server.address().port;

});

after(async () => {

    server.closeAllConnections();

    await new Promise(resolve => server.close(resolve));

});

test("Public health API", async () => {
    const response = await fetch(base + "/api/health");
    assert.equal(response.status, 200);
});

test("Database health API", async () => {
    const response = await fetch(base + "/api/health/database");
    assert.equal(response.status, 200);
});

test("Public skills response contains only approved fields", async () => {
    const response = await fetch(base + "/api/skills");
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.total, 1);
    assert.deepEqual(
        Object.keys(result.data[0]).sort(),
        ["category", "description", "id", "name"]
    );
});

test("Homepage available", async () => {
    assert.equal((await fetch(base + "/")).status, 200);
});

test("Explore page available", async () => {
    assert.equal((await fetch(base + "/explore.html")).status, 200);
});

test("Static CSS available", async () => {
    assert.equal((await fetch(base + "/css/style.css")).status, 200);
});

test("Login and registration pages restricted", async () => {
    for (const route of ["/login.html", "/register.html"]) {
        assert.equal((await fetch(base + route)).status, 403);
    }
});

test("Private APIs restricted", async () => {
    for (const route of [
        "/api/auth/me",
        "/api/admin/users",
        "/api/profile",
        "/api/messages",
        "/api/matches",
        "/api/sessions",
        "/api/settings"
    ]) {
        assert.equal((await fetch(base + route)).status, 401);
    }
});

test("Write methods rejected", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const response = await fetch(base + "/api/auth/register", {
            method
        });
        assert.equal(response.status, 405);
    }
});

test("Private files not served", async () => {
    for (const route of [
        "/.env",
        "/backend/server.js",
        "/deployment/schema.sql",
        "/.git/config"
    ]) {
        assert.equal((await fetch(base + route)).status, 404);
    }
});

test("Socket.IO unavailable in public preview", async () => {
    const response = await fetch(
        base + "/socket.io/?EIO=4&transport=polling"
    );
    assert.equal(response.status, 404);
});

test("Security headers and no permissive CORS", async () => {
    const response = await fetch(base + "/api/health", {
        headers: { Origin: "https://example.com" }
    });
    assert.ok(response.headers.get("content-security-policy"));
    assert.equal(response.headers.get("x-powered-by"), null);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("Database failures do not expose internal errors", async () => {

    databaseFailure = true;

    try {
        const response = await fetch(base + "/api/skills");
        assert.equal(response.status, 503);
        assert.ok(!(await response.text()).includes("PRIVATE_TEST_ERROR"));
    } finally {
        databaseFailure = false;
    }

});
