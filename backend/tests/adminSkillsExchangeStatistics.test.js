"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    getAdminSkillsStatistics,
    getAdminExchangeStatistics
} = require("../services/adminStatisticsService");

// ========================================
// MOCK DATABASE CONNECTION
// ========================================

function makeConnection(rows) {

    const calls = [];

    return {

        calls,

        async execute(sql) {

            calls.push(sql);

            return [rows, []];

        }

    };

}

// ========================================
// FICTIONAL TEST FIXTURES
// ========================================

function makeSkills() {

    return {

        totalSkills: 10,

        learningEntries: 15,

        teachingEntries: 12

    };

}

function makeExchanges() {

    return {

        totalExchanges: 10,

        pendingExchanges: 2,

        acceptedExchanges: 3,

        rejectedExchanges: 1,

        cancelledExchanges: 1,

        completedExchanges: 3

    };

}

// ========================================
// SERVICE EXPORTS
// ========================================

test("Skills statistics service exported", () => {

    assert.equal(
        typeof getAdminSkillsStatistics,
        "function"
    );

});

test("Exchange statistics service exported", () => {

    assert.equal(
        typeof getAdminExchangeStatistics,
        "function"
    );

});

// ========================================
// SKILLS STATISTICS TESTS
// ========================================

test("Valid skills statistics returned", async () => {

    const fixture = makeSkills();

    assert.deepEqual(
        await getAdminSkillsStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

test("Skills query executes once", async () => {

    const connection = makeConnection([
        makeSkills()
    ]);

    await getAdminSkillsStatistics(connection);

    assert.equal(connection.calls.length, 1);

});

test("Skills query uses correct tables", async () => {

    const connection = makeConnection([
        makeSkills()
    ]);

    await getAdminSkillsStatistics(connection);

    assert.match(
        connection.calls[0],
        /FROM\s+skills\b/i
    );

    assert.match(
        connection.calls[0],
        /FROM\s+user_skills\b/i
    );

});

test("Skills query includes both skill types", async () => {

    const connection = makeConnection([
        makeSkills()
    ]);

    await getAdminSkillsStatistics(connection);

    assert.match(
        connection.calls[0],
        /skill_type\s*=\s*'learning'/i
    );

    assert.match(
        connection.calls[0],
        /skill_type\s*=\s*'teaching'/i
    );

});

test("Skills numeric strings normalized", async () => {

    const connection = makeConnection([{

        totalSkills: "10",

        learningEntries: "15",

        teachingEntries: "12"

    }]);

    assert.deepEqual(
        await getAdminSkillsStatistics(connection),
        makeSkills()
    );

});

test("Empty skills catalogue supported", async () => {

    const fixture = {

        totalSkills: 0,

        learningEntries: 0,

        teachingEntries: 0

    };

    assert.deepEqual(
        await getAdminSkillsStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

test("Skill assignments may exceed catalogue count", async () => {

    const fixture = makeSkills();

    const result = await getAdminSkillsStatistics(
        makeConnection([fixture])
    );

    assert.ok(
        result.learningEntries > result.totalSkills
    );

    assert.ok(
        result.teachingEntries > result.totalSkills
    );

});

test("Missing skills field rejected", async () => {

    const fixture = makeSkills();

    delete fixture.teachingEntries;

    await assert.rejects(
        () => getAdminSkillsStatistics(
            makeConnection([fixture])
        )
    );

});

test("Negative skills count rejected", async () => {

    const fixture = makeSkills();

    fixture.totalSkills = -1;

    await assert.rejects(
        () => getAdminSkillsStatistics(
            makeConnection([fixture])
        )
    );

});

test("Unexpected skills field rejected", async () => {

    const fixture = makeSkills();

    fixture.privateData = "test-only";

    await assert.rejects(
        () => getAdminSkillsStatistics(
            makeConnection([fixture])
        )
    );

});

// ========================================
// EXCHANGE STATISTICS TESTS
// ========================================

test("Valid exchange statistics returned", async () => {

    const fixture = makeExchanges();

    assert.deepEqual(
        await getAdminExchangeStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

test("Exchange query executes once", async () => {

    const connection = makeConnection([
        makeExchanges()
    ]);

    await getAdminExchangeStatistics(connection);

    assert.equal(connection.calls.length, 1);

});

test("Exchange query uses correct table", async () => {

    const connection = makeConnection([
        makeExchanges()
    ]);

    await getAdminExchangeStatistics(connection);

    assert.match(
        connection.calls[0],
        /FROM\s+exchange_requests\b/i
    );

});

for (const status of [

    "pending",

    "accepted",

    "rejected",

    "cancelled",

    "completed"

]) {

    test(
        "Exchange SQL includes status: " + status,
        async () => {

            const connection = makeConnection([
                makeExchanges()
            ]);

            await getAdminExchangeStatistics(
                connection
            );

            const pattern = new RegExp(
                "status\\s*=\\s*'" + status + "'",
                "i"
            );

            assert.match(
                connection.calls[0],
                pattern
            );

        }
    );

}

test("Exchange numeric strings normalized", async () => {

    const fixture = makeExchanges();

    const strings = Object.fromEntries(
        Object.entries(fixture).map(
            ([key, value]) => [
                key,
                String(value)
            ]
        )
    );

    assert.deepEqual(
        await getAdminExchangeStatistics(
            makeConnection([strings])
        ),
        fixture
    );

});

test("Empty exchange inventory supported", async () => {

    const fixture = makeExchanges();

    for (const key of Object.keys(fixture)) {

        fixture[key] = 0;

    }

    assert.deepEqual(
        await getAdminExchangeStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

test("Inconsistent exchange totals rejected", async () => {

    const fixture = makeExchanges();

    fixture.totalExchanges = 100;

    await assert.rejects(
        () => getAdminExchangeStatistics(
            makeConnection([fixture])
        )
    );

});

test("Missing exchange field rejected", async () => {

    const fixture = makeExchanges();

    delete fixture.pendingExchanges;

    await assert.rejects(
        () => getAdminExchangeStatistics(
            makeConnection([fixture])
        )
    );

});

test("Unexpected exchange field rejected", async () => {

    const fixture = makeExchanges();

    fixture.message = "test-only";

    await assert.rejects(
        () => getAdminExchangeStatistics(
            makeConnection([fixture])
        )
    );

});

// ========================================
// SHARED SECURITY AND ERROR TESTS
// ========================================

const services = [

    [
        "Skills",
        getAdminSkillsStatistics,
        makeSkills
    ],

    [
        "Exchanges",
        getAdminExchangeStatistics,
        makeExchanges
    ]

];

for (const [label, service, fixture] of services) {

    test(label + ": SQL is read-only", async () => {

        const connection = makeConnection([
            fixture()
        ]);

        await service(connection);

        assert.match(
            connection.calls[0].trim(),
            /^SELECT\b/i
        );

        assert.doesNotMatch(
            connection.calls[0],
            /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i
        );

    });

    test(label + ": private fields excluded", async () => {

        const connection = makeConnection([
            fixture()
        ]);

        await service(connection);

        assert.doesNotMatch(
            connection.calls[0],
            /\b(email|password_hash|message|sender_id|receiver_id|user_id)\b/i
        );

    });

    test(label + ": invalid connection rejected", async () => {

        await assert.rejects(
            () => service(null)
        );

    });

    test(label + ": empty result rejected", async () => {

        await assert.rejects(
            () => service(makeConnection([]))
        );

    });

    test(label + ": multiple rows rejected", async () => {

        await assert.rejects(
            () => service(
                makeConnection([
                    fixture(),
                    fixture()
                ])
            )
        );

    });

    test(label + ": null result rejected", async () => {

        await assert.rejects(
            () => service(makeConnection(null))
        );

    });

    test(label + ": null count rejected", async () => {

        const values = fixture();

        values[Object.keys(values)[0]] = null;

        await assert.rejects(
            () => service(
                makeConnection([values])
            )
        );

    });

    test(label + ": unsafe count rejected", async () => {

        const values = fixture();

        values[Object.keys(values)[0]] =
            Number.MAX_SAFE_INTEGER + 1;

        await assert.rejects(
            () => service(
                makeConnection([values])
            )
        );

    });

    test(label + ": database error propagated", async () => {

        const connection = {

            async execute() {

                throw new Error(
                    "Database unavailable"
                );

            }

        };

        await assert.rejects(
            () => service(connection),
            /Database unavailable/
        );

    });

    test(label + ": input remains unchanged", async () => {

        const values = fixture();

        const before = JSON.stringify(values);

        await service(
            makeConnection([values])
        );

        assert.equal(
            JSON.stringify(values),
            before
        );

    });

    test(label + ": production rejected", async () => {

        const previous = process.env.NODE_ENV;

        const connection = makeConnection([
            fixture()
        ]);

        try {

            process.env.NODE_ENV = "production";

            await assert.rejects(
                () => service(connection)
            );

            assert.equal(
                connection.calls.length,
                0
            );

        } finally {

            if (previous === undefined) {

                delete process.env.NODE_ENV;

            } else {

                process.env.NODE_ENV = previous;

            }

        }

    });

    test(label + ": remote database rejected", async () => {

        const previous = process.env.DB_HOST;

        const connection = makeConnection([
            fixture()
        ]);

        try {

            process.env.DB_HOST = "remote.example";

            await assert.rejects(
                () => service(connection)
            );

            assert.equal(
                connection.calls.length,
                0
            );

        } finally {

            if (previous === undefined) {

                delete process.env.DB_HOST;

            } else {

                process.env.DB_HOST = previous;

            }

        }

    });

}