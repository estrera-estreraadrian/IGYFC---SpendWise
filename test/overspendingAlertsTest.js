import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { connectDB, getDB, closeDB } from "../config/database.js";

import { getOverspendingAlerts } from "../mainMethods/overspendingAlerts.js";
import { createBudget } from "../mainMethods/budget.js";
import { createCategory } from "../mainMethods/category.js";

let db;
let userId;
let otherUserId;

const START_DATE = "2026-01-01T00:00:00.000Z";
const END_DATE = "2026-12-31T23:59:59.999Z";
const NOW = new Date("2026-06-15T12:00:00.000Z");

async function createTestBudget(name, amount, overrides = {}) {
    const category = await createCategory(userId, {
        name: `Alert Test ${name}`,
        type: "EXPENSE"
    });

    const budget = await createBudget(userId, {
        name,
        amount,
        categoryId: category.id,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE,
        ...overrides
    });

    return { budget, category };
}

async function addExpense(categoryId, amount, overrides = {}) {
    await db.collection("transactions").insertOne({
        userId: new ObjectId(userId),
        type: "EXPENSE",
        amount,
        description: "Alert test expense",
        categoryId: new ObjectId(categoryId),
        financialContext: "PERSONAL",
        date: "2026-06-10T12:00:00.000Z",
        createdAt: new Date().toISOString(),
        ...overrides
    });
}

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("users").insertOne({
        name: "OverspendingAlertsTestUser",
        email: `overspending-alerts-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    const otherUser = await db.collection("users").insertOne({
        name: "OverspendingAlertsTestOtherUser",
        email: `overspending-alerts-test-other-${Date.now()}@spendwise.local`,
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

        await db.collection("budgets").deleteMany({
            userId: id
        });

        await db.collection("categories").deleteMany({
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

        await db.collection("budgets").deleteMany({
            userId: id
        });

        await db.collection("categories").deleteMany({
            userId: id
        });

        await db.collection("users").deleteOne({
            _id: id
        });
    }

    await closeDB();
});

test("getOverspendingAlerts returns no alert below 80%", async () => {
    const { budget, category } = await createTestBudget("Below Threshold", 1000);

    await addExpense(category.id, 790);

    const alerts = await getOverspendingAlerts(userId, {}, NOW);

    assert.equal(
        alerts.some(alert => alert.budgetId === budget.id),
        false
    );
});

test("getOverspendingAlerts returns approaching_limit at exactly 80%", async () => {
    const { budget, category } = await createTestBudget("Exactly Eighty", 1000);

    await addExpense(category.id, 800);

    const alerts = await getOverspendingAlerts(userId, {}, NOW);
    const alert = alerts.find(item => item.budgetId === budget.id);

    assert.ok(alert);
    assert.equal(alert.alertLevel, "approaching_limit");
    assert.equal(alert.thresholdPercentage, 80);
    assert.equal(alert.progressPercentage, 80);
    assert.equal(alert.totalExpenses, 800);
    assert.equal(alert.budgetTotal, 1000);
    assert.equal(alert.budgetPlan, "Exactly Eighty");
    assert.ok(alert.alertId);
    assert.ok(alert.message);
});

test("getOverspendingAlerts returns overspending at exactly 100%", async () => {
    const { budget, category } = await createTestBudget("Exactly Hundred", 1000);

    await addExpense(category.id, 1000);

    const alerts = await getOverspendingAlerts(userId, {}, NOW);
    const alert = alerts.find(item => item.budgetId === budget.id);

    assert.ok(alert);
    assert.equal(alert.alertLevel, "overspending");
    assert.equal(alert.thresholdPercentage, 100);
    assert.equal(alert.progressPercentage, 100);
});

test("getOverspendingAlerts returns overspending above 100%", async () => {
    const { budget, category } = await createTestBudget("Over Budget", 1000);

    await addExpense(category.id, 600);
    await addExpense(category.id, 650);

    const alerts = await getOverspendingAlerts(userId, {}, NOW);
    const alert = alerts.find(item => item.budgetId === budget.id);

    assert.ok(alert);
    assert.equal(alert.alertLevel, "overspending");
    assert.equal(alert.totalExpenses, 1250);
    assert.equal(alert.progressPercentage, 125);
});

test("getOverspendingAlerts excludes savings contributions", async () => {
    const { budget, category } = await createTestBudget("Savings Excluded", 1000);

    await db.collection("transactions").insertOne({
        userId: new ObjectId(userId),
        type: "SAVINGS_CONTRIBUTION",
        amount: 5000,
        description: "Alert test savings",
        categoryId: new ObjectId(category.id),
        savingsGoalId: new ObjectId(),
        financialContext: "PERSONAL",
        date: "2026-06-10T12:00:00.000Z",
        createdAt: new Date().toISOString()
    });

    const alerts = await getOverspendingAlerts(userId, {}, NOW);

    assert.equal(
        alerts.some(alert => alert.budgetId === budget.id),
        false
    );
});

test("getOverspendingAlerts excludes income transactions", async () => {
    const { budget, category } = await createTestBudget("Income Excluded", 1000);

    await addExpense(category.id, 5000, { type: "INCOME" });

    const alerts = await getOverspendingAlerts(userId, {}, NOW);

    assert.equal(
        alerts.some(alert => alert.budgetId === budget.id),
        false
    );
});

test("getOverspendingAlerts ignores budgets that are not active", async () => {
    const { budget, category } = await createTestBudget("Expired Budget", 1000, {
        startDate: "2025-01-01T00:00:00.000Z",
        endDate: "2025-12-31T23:59:59.999Z"
    });

    await addExpense(category.id, 2000, {
        date: "2025-06-10T12:00:00.000Z"
    });

    const alerts = await getOverspendingAlerts(userId, {}, NOW);

    assert.equal(
        alerts.some(alert => alert.budgetId === budget.id),
        false
    );
});

test("getOverspendingAlerts only returns the requested user's alerts", async () => {
    const category = await createCategory(otherUserId, {
        name: "Alert Test Other User",
        type: "EXPENSE"
    });

    const otherBudget = await createBudget(otherUserId, {
        name: "Other User Alert Budget",
        amount: 1000,
        categoryId: category.id,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    await db.collection("transactions").insertOne({
        userId: new ObjectId(otherUserId),
        type: "EXPENSE",
        amount: 1500,
        description: "Other user expense",
        categoryId: new ObjectId(category.id),
        financialContext: "PERSONAL",
        date: "2026-06-10T12:00:00.000Z",
        createdAt: new Date().toISOString()
    });

    const alerts = await getOverspendingAlerts(userId, {}, NOW);

    assert.equal(
        alerts.some(alert => alert.budgetId === otherBudget.id),
        false
    );
});

test("getOverspendingAlerts filters by financial context", async () => {
    const { budget, category } = await createTestBudget("Business Alert", 1000, {
        financialContext: "BUSINESS"
    });

    await addExpense(category.id, 900, {
        financialContext: "BUSINESS"
    });

    const businessAlerts = await getOverspendingAlerts(
        userId,
        { context: "BUSINESS" },
        NOW
    );

    const personalAlerts = await getOverspendingAlerts(
        userId,
        { context: "PERSONAL" },
        NOW
    );

    assert.equal(
        businessAlerts.some(alert => alert.budgetId === budget.id),
        true
    );

    assert.equal(
        personalAlerts.some(alert => alert.budgetId === budget.id),
        false
    );
});

test("getOverspendingAlerts lists overspending before approaching_limit", async () => {
    const approaching = await createTestBudget("Sort Approaching", 1000);
    const overspending = await createTestBudget("Sort Overspending", 1000);

    await addExpense(approaching.category.id, 900);
    await addExpense(overspending.category.id, 1100);

    const alerts = await getOverspendingAlerts(userId, {}, NOW);

    const approachingIndex = alerts.findIndex(
        alert => alert.budgetId === approaching.budget.id
    );

    const overspendingIndex = alerts.findIndex(
        alert => alert.budgetId === overspending.budget.id
    );

    assert.ok(approachingIndex >= 0);
    assert.ok(overspendingIndex >= 0);
    assert.ok(overspendingIndex < approachingIndex);
});

test("getOverspendingAlerts rejects an invalid financial context", async () => {
    await assert.rejects(
        getOverspendingAlerts(userId, { context: "INVALID" }, NOW),
        { statusCode: 400 }
    );
});

test("getOverspendingAlerts rejects an invalid user ID", async () => {
    await assert.rejects(
        getOverspendingAlerts("not-a-valid-id", {}, NOW),
        { statusCode: 400 }
    );
});