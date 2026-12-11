
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { connectDB, getDB, closeDB } from "../config/database.js";

import {
    createSavingsGoal,
    listSavingsGoals,
    getSavingsGoal,
    updateSavingsGoal,
    deleteSavingsGoal
} from "../mainMethods/savingsgoal.js";

let db;
let userId;
let otherUserId;

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("users").insertOne({
        name: "SavingsGoalTestUser",
        email: `savings-goal-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    const otherUser = await db.collection("users").insertOne({
        name: "SavingsGoalTestOtherUser",
        email: `savings-goal-other-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    userId = user.insertedId.toString();
    otherUserId = otherUser.insertedId.toString();
});

after(async () => {
    if (db && userId) {
        const id = new ObjectId(userId);

        await db.collection("transactions").deleteMany({
            userId: id
        });

        await db.collection("savingsGoals").deleteMany({
            userId: id
        });

        await db.collection("users").deleteOne({
            _id: id
        });
    }

    if (db && otherUserId) {
        const id = new ObjectId(otherUserId);

        await db.collection("transactions").deleteMany({
            userId: id
        });

        await db.collection("savingsGoals").deleteMany({
            userId: id
        });

        await db.collection("users").deleteOne({
            _id: id
        });
    }

    await closeDB();
});

test("createSavingsGoal creates a valid savings goal", async () => {
    const result = await createSavingsGoal(userId, {
        name: "New Laptop",
        targetAmount: 50000,
        targetDate: "2027-12-31"
    });

    assert.equal(result.name, "New Laptop");
    assert.equal(result.targetAmount, 50000);
    assert.equal(result.totalContributions, 0);
    assert.equal(result.remainingAmount, 50000);
    assert.equal(result.progressPercentage, 0);
    assert.ok(result.id);
});

test("createSavingsGoal rejects an invalid target amount", async () => {
    await assert.rejects(
        createSavingsGoal(userId, {
            name: "Invalid Goal",
            targetAmount: -1000,
            targetDate: "2027-12-31"
        }),
        { statusCode: 400 }
    );
});

test("createSavingsGoal rejects a missing target date", async () => {
    await assert.rejects(
        createSavingsGoal(userId, {
            name: "Missing Date Goal",
            targetAmount: 10000
        }),
        { statusCode: 400 }
    );
});

test("listSavingsGoals returns only the requested user's goals", async () => {
    await createSavingsGoal(userId, {
        name: "My Savings Goal",
        targetAmount: 10000,
        targetDate: "2027-12-31"
    });

    await createSavingsGoal(otherUserId, {
        name: "Other User Goal",
        targetAmount: 20000,
        targetDate: "2027-12-31"
    });

    const goals = await listSavingsGoals(userId);

    assert.ok(goals.length >= 1);

    assert.equal(
        goals.some(goal => goal.name === "Other User Goal"),
        false
    );
});

test("getSavingsGoal returns the goal and its contribution progress", async () => {
    const goal = await createSavingsGoal(userId, {
        name: "Travel Fund",
        targetAmount: 20000,
        targetDate: "2027-12-31"
    });

    await db.collection("transactions").insertOne({
        userId: new ObjectId(userId),
        type: "SAVINGS_CONTRIBUTION",
        amount: 5000,
        description: "Travel savings",
        categoryId: null,
        savingsGoalId: new ObjectId(goal.id),
        financialContext: "PERSONAL",
        date: "2026-12-10T00:00:00.000Z",
        createdAt: new Date().toISOString()
    });

    const result = await getSavingsGoal(userId, goal.id);

    assert.equal(result.name, "Travel Fund");
    assert.equal(result.totalContributions, 5000);
    assert.equal(result.remainingAmount, 15000);
    assert.equal(result.progressPercentage, 25);
});

test("updateSavingsGoal updates an owned goal", async () => {
    const goal = await createSavingsGoal(userId, {
        name: "Old Goal Name",
        targetAmount: 10000,
        targetDate: "2027-12-31"
    });

    const updated = await updateSavingsGoal(userId, goal.id, {
        name: "Updated Goal Name",
        targetAmount: 20000,
        targetDate: "2028-12-31"
    });

    assert.equal(updated.name, "Updated Goal Name");
    assert.equal(updated.targetAmount, 20000);
    assert.equal(
        new Date(updated.targetDate).getTime(),
        new Date("2028-12-31").getTime()
    );
});

test("updateSavingsGoal rejects another user's goal", async () => {
    const goal = await createSavingsGoal(otherUserId, {
        name: "Private Goal",
        targetAmount: 10000,
        targetDate: "2027-12-31"
    });

    await assert.rejects(
        updateSavingsGoal(userId, goal.id, {
            name: "Changed Goal"
        }),
        { statusCode: 404 }
    );
});

test("deleteSavingsGoal rejects a goal with existing contributions", async () => {
    const goal = await createSavingsGoal(userId, {
        name: "Goal With Contributions",
        targetAmount: 10000,
        targetDate: "2027-12-31"
    });

    await db.collection("transactions").insertOne({
        userId: new ObjectId(userId),
        type: "SAVINGS_CONTRIBUTION",
        amount: 1000,
        description: "Test contribution",
        categoryId: null,
        savingsGoalId: new ObjectId(goal.id),
        financialContext: "PERSONAL",
        date: "2026-12-10T00:00:00.000Z",
        createdAt: new Date().toISOString()
    });

    await assert.rejects(
        deleteSavingsGoal(userId, goal.id),
        { statusCode: 409 }
    );
});

test("deleteSavingsGoal removes a goal without contributions", async () => {
    const goal = await createSavingsGoal(userId, {
        name: "Goal To Delete",
        targetAmount: 5000,
        targetDate: "2027-12-31"
    });

    await deleteSavingsGoal(userId, goal.id);

    const goals = await listSavingsGoals(userId);

    assert.equal(
        goals.some(item => item.id === goal.id),
        false
    );
});

test("deleteSavingsGoal rejects another user's goal", async () => {
    const goal = await createSavingsGoal(otherUserId, {
        name: "Other User Private Goal",
        targetAmount: 5000,
        targetDate: "2027-12-31"
    });

    await assert.rejects(
        deleteSavingsGoal(userId, goal.id),
        { statusCode: 404 }
    );
});
