const bcrypt = require("bcrypt");

const { pool } = require("../config/db");

const {

    generateToken,
    setAuthCookie,
    clearAuthCookie

} = require("../utils/token");

const dummyHash = bcrypt.hashSync(
    require("node:crypto").randomBytes(32).toString("hex"),
    12
);
// ========================================
// REGISTER USER
// ========================================

async function registerUser(req, res) {

    const { name, email, password } = req.body;

    let connection;
    let transactionStarted = false;

    try {

        // Check existing account

        const [existingUsers] = await pool.execute(

            "SELECT id FROM users WHERE email = ? LIMIT 1",

            [email]

        );

        if (existingUsers.length > 0) {

            return res.status(409).json({

                success: false,
                message: "Unable to create account with these details"

            });

        }

        // Hash password

        const passwordHash = await bcrypt.hash(
            password,
            12
        );

        // Get database connection

        connection = await pool.getConnection();

        // Start transaction

        await connection.beginTransaction();

        transactionStarted = true;

        // Create user account

        const [result] = await connection.execute(

            `INSERT INTO users
            (name, email, password_hash)
            VALUES (?, ?, ?)`,

            [name, email, passwordHash]

        );

        const userId = result.insertId;

        // Create default profile

        await connection.execute(

            `INSERT INTO profiles
            (user_id, interests)
            VALUES (?, JSON_ARRAY())`,

            [userId]

        );

        // Create default settings

        await connection.execute(

            `INSERT INTO user_settings
            (user_id)
            VALUES (?)`,

            [userId]

        );

        // Save welcome notification

        await connection.execute(

            `INSERT INTO notifications
            (user_id, category, title, message)
            VALUES (?, ?, ?, ?)`,

            [
                userId,
                "system",
                "Welcome to Uprevix!",
                "Your account has been created successfully."
            ]

        );

        // Commit transaction

        await connection.commit();

        transactionStarted = false;

        // Send success response

        return res.status(201).json({

            success: true,

            message: "Account created successfully",

            user: {

                id: userId,
                name: name,
                email: email

            }

        });

    } catch (error) {

        // Rollback if registration fails

        if (connection && transactionStarted) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Rollback failed:",
                    rollbackError.code
                );

            }

        }

        // Handle duplicate email

        if (error.code === "ER_DUP_ENTRY") {

            return res.status(409).json({

                success: false,

                message: "Unable to create account with these details"

            });

        }

        console.error(
            "Registration error:",
            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message: "Unable to create account. Please try again."

        });

    } finally {

        if (connection) {

            connection.release();

        }

    }

}

// ========================================
// LOGIN USER
// ========================================

async function loginUser(req, res) {

    const { email, password } = req.body;

    try {

        const [users] = await pool.execute(

            `SELECT
                id,
                name,
                email,
                password_hash,
                role,
                status,
                session_version
             FROM users
             WHERE email = ?
             LIMIT 1`,

            [email]

        );

        const user = users[0];

        const passwordMatches = await bcrypt.compare(

            password,

            user ? user.password_hash : dummyHash

        );

        if (
            !user ||
            !passwordMatches ||
            user.status !== "active"
        ) {

            return res.status(401).json({

                success: false,
                message: "Invalid email or password"

            });

        }

        const token = generateToken(user.id, user.session_version);

        setAuthCookie(res, token);

        res.set("Cache-Control", "no-store");

        return res.status(200).json({

            success: true,

            message: "Login successful",

            user: {

                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role

            }

        });

    } catch (error) {

        console.error(

            "Login error:",
            error.code || error.name

        );

        return res.status(500).json({

            success: false,
            message: "Unable to login. Please try again."

        });

    }

}

// ========================================
// LOGOUT USER
// ========================================

function logoutUser(req, res) {

    clearAuthCookie(res);

    res.set("Cache-Control", "no-store");

    return res.status(200).json({

        success: true,
        message: "Logout successful"

    });

}

// ========================================
// GET CURRENT USER
// ========================================

function getCurrentUser(req, res) {

    res.set("Cache-Control", "no-store");

    return res.status(200).json({

        success: true,

        user: {

            id: req.user.id,
            name: req.user.name,
            email: req.user.email,
            role: req.user.role

        }

    });

}

module.exports = {

    registerUser,
    loginUser,
    logoutUser,
    getCurrentUser

};