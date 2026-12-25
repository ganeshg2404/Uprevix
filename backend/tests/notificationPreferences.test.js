require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    isNotificationEnabled
} = require("../utils/notificationHelpers");

const { pool } = require("../config/db");

// Default notification preferences

const defaultSettings = {
    exchange_notifications: 1,
    session_notifications: 1,
    session_reminders: 1,
    message_notifications: 1,
    system_notifications: 1
};

// Mock database

function mockDatabase(overrides = {}, missing = false) {

    return {
        async execute(sql, params) {

            assert.ok(sql.includes("user_settings"));

            assert.deepEqual(params, [1]);

            if (missing) {
                return [[]];
            }

            return [[{
                ...defaultSettings,
                ...overrides
            }]];
        }
    };
}

// Test 1

test("Exchange notifications enabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "exchange"
    );

    assert.equal(result, true);
});

// Test 2

test("Exchange notifications disabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            exchange_notifications: 0
        }),
        1,
        "exchange"
    );

    assert.equal(result, false);
});

// Test 3

test("Session notifications enabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "session"
    );

    assert.equal(result, true);
});

// Test 4

test("Session notifications disabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            session_notifications: 0
        }),
        1,
        "session"
    );

    assert.equal(result, false);
});

// Test 5

test("Session reminders enabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "session",
        true
    );

    assert.equal(result, true);
});

// Test 6

test("Session reminders disabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            session_reminders: 0
        }),
        1,
        "session",
        true
    );

    assert.equal(result, false);
});

// Test 7

test("Reminder blocked when session notifications are disabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            session_notifications: 0,
            session_reminders: 1
        }),
        1,
        "session",
        true
    );

    assert.equal(result, false);
});

// Test 8

test("Message notifications enabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "message"
    );

    assert.equal(result, true);
});

// Test 9

test("Message notifications disabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            message_notifications: 0
        }),
        1,
        "message"
    );

    assert.equal(result, false);
});

// Test 10

test("System notifications enabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "system"
    );

    assert.equal(result, true);
});

// Test 11

test("System notifications disabled", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            system_notifications: 0
        }),
        1,
        "system"
    );

    assert.equal(result, false);
});

// Test 12

test("Missing settings prevent notifications", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({}, true),
        1,
        "message"
    );

    assert.equal(result, false);
});

// Test 13

test("Invalid notification category rejected", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "invalid"
    );

    assert.equal(result, false);
});

// Test 14

test("Invalid user ID rejected", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        -1,
        "message"
    );

    assert.equal(result, false);
});

// Test 15

test("Non-session reminder rejected", async () => {

    const result = await isNotificationEnabled(
        mockDatabase(),
        1,
        "message",
        true
    );

    assert.equal(result, false);
});

// Test 16

test("Disabled reminders do not disable normal session alerts", async () => {

    const result = await isNotificationEnabled(
        mockDatabase({
            session_reminders: 0
        }),
        1,
        "session",
        false
    );

    assert.equal(result, true);
});

// Cleanup

test.after(async () => {
    await pool.end();
});