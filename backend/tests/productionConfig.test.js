"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    loadProductionConfig
} = require("../config/production");

function validEnv(overrides = {}) {
    return {
        NODE_ENV: "production",
        PORT: "8080",
        APP_ORIGIN: "https://uprevix.example.com",
        DB_HOST: "mysql.example.com",
        DB_PORT: "3306",
        DB_USER: "fictional_test_user",
        DB_PASSWORD: "FICTIONAL_TEST_PASSWORD",
        DB_NAME: "uprevix_production",
        JWT_SECRET: crypto.randomBytes(48).toString("hex"),
        JWT_EXPIRES_IN: "1h",
        ...overrides
    };
}

test("Valid production configuration", () => {
    const config = loadProductionConfig(validEnv());
    assert.equal(config.port, 8080);
    assert.equal(config.database.tlsRequired, true);
});

const invalidCases = [
    ["Reject development environment", { NODE_ENV: "development" }],
    ["Reject HTTP origin", { APP_ORIGIN: "http://uprevix.example.com" }],
    ["Reject local origin", { APP_ORIGIN: "https://localhost" }],
    ["Reject origin path", { APP_ORIGIN: "https://uprevix.example.com/login" }],
    ["Reject local database", { DB_HOST: "localhost" }],
    ["Reject root database user", { DB_USER: "root" }],
    ["Protect original database name", { DB_NAME: "uprevix" }],
    ["Reject missing password", { DB_PASSWORD: "" }],
    ["Reject missing database name", { DB_NAME: "" }],
    ["Reject short JWT secret", { JWT_SECRET: "short" }],
    ["Reject invalid server port", { PORT: "70000" }],
    ["Reject invalid database port", { DB_PORT: "invalid" }],
    ["Reject incompatible JWT expiration", { JWT_EXPIRES_IN: "7d" }]
];

for (const [name, overrides] of invalidCases) {

    test(name, () => {
        assert.throws(() => {
            loadProductionConfig(validEnv(overrides));
        });
    });
}
