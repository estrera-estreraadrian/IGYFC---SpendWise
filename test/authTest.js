
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";

import { register, login, getCurrentUser } from "../mainMethods/authentication.js";
import { settings } from "../config/settings.js";
import { connectDB, getDB, closeDB } from "../config/database.js";

let db;
const emailPrefix = `auth-test-${Date.now()}-`;

before(async () => {
    await connectDB();
    db = getDB();
});

after(async () => {
    if (db) {
        await db.collection("accounts").deleteMany({
            email: { $regex: `^${emailPrefix}` }
        });
    }

    await closeDB();
});

test("register creates a user and returns a signed token without a password hash", async () => {
    const email = `${emailPrefix}register@example.com`;

    const result = await register({
        username: "AuthTester",
        email,
        password: "password123"
    });

    assert.equal(result.user.email, email);
    assert.equal("passwordHash" in result.user, false);
    assert.equal(
        jwt.verify(result.token, settings.jwtSecret).userId,
        result.user.id
    );
});

test("register rejects a duplicate email", async () => {
    const email = `${emailPrefix}duplicate@example.com`;

    await register({
        username: "DuplicateTester",
        email,
        password: "password123"
    });

    await assert.rejects(
        register({
            username: "AnotherTester",
            email: email.toUpperCase(),
            password: "password123"
        }),
        { statusCode: 409 }
    );
});

test("register rejects a password shorter than eight characters", async () => {
    await assert.rejects(
        register({
            username: "ShortPasswordTester",
            email: `${emailPrefix}short@example.com`,
            password: "short"
        }),
        { statusCode: 400 }
    );
});

test("login accepts valid credentials and returns a token", async () => {
    const email = `${emailPrefix}login@example.com`;

    await register({
        username: "LoginTester",
        email,
        password: "password123"
    });

    const result = await login({
        email: email.toUpperCase(),
        password: "password123"
    });

    assert.ok(result.token);
    assert.equal(result.user.email, email);
});

test("login rejects an incorrect password", async () => {
    const email = `${emailPrefix}wrongpass@example.com`;

    await register({
        username: "WrongPasswordTester",
        email,
        password: "password123"
    });

    await assert.rejects(
        login({ email, password: "wrongpass" }),
        { statusCode: 401 }
    );
});

test("getCurrentUser returns the public user record", async () => {
    const result = await register({
        username: "CurrentUserTester",
        email: `${emailPrefix}current@example.com`,
        password: "password123"
    });

    const user = await getCurrentUser(result.user.id);

    assert.equal(user.username, "CurrentUserTester");
    assert.equal("passwordHash" in user, false);
});

test("getCurrentUser rejects a missing user", async () => {
    const missingUserId = new ObjectId().toString();

    await assert.rejects(
        getCurrentUser(missingUserId),
        { statusCode: 401 }
    );
});
