
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { connectDB, getDB, closeDB } from "../config/database.js";

import {
    createBudget,
    listBudgets,
    updateBudget,
    deleteBudget
} from "../mainMethods/budget.js";

import { createCategory } from "../mainMethods/category.js";

let db;
let userId;
let otherUserId;
let expenseCategory;
let incomeCategory;

const START_DATE = "2026-01-01T00:00:00.000Z";
const END_DATE = "2026-12-31T23:59:59.999Z";

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("users").insertOne({
        name: "BudgetTestUser",
        email: `budget-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    const otherUser = await db.collection("users").insertOne({
        name: "BudgetTestOtherUser",
        email: `budget-test-other-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    userId = user.insertedId.toString();
    otherUserId = otherUser.insertedId.toString();

    expenseCategory = await createCategory(userId, {
        name: "Budget Test Expense",
        type: "EXPENSE"
    });

    incomeCategory = await createCategory(userId, {
        name: "Budget Test Income",
        type: "INCOME"
    });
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

        await db.collection("budgets").deleteMany({
            userId: id
        });

        await db.collection("users").deleteOne({
            _id: id
        });
    }

    await closeDB();
});

test("createBudget creates a valid budget", async () => {
    const result = await createBudget(userId, {
        name: "Monthly Food Budget",
        amount: 5000,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    assert.equal(result.name, "Monthly Food Budget");
    assert.equal(result.amount, 5000);
    assert.equal(result.categoryId, expenseCategory.id);
    assert.equal(result.financialContext, "PERSONAL");
    assert.equal(result.period, "MONTHLY");
    assert.equal(result.spent, 0);
    assert.equal(result.remaining, 5000);
    assert.equal(result.percentUsed, 0);
    assert.ok(result.id);
});

test("createBudget rejects an income category", async () => {
    await assert.rejects(
        createBudget(userId, {
            name: "Invalid Budget",
            amount: 1000,
            categoryId: incomeCategory.id,
            financialContext: "PERSONAL",
            period: "MONTHLY",
            startDate: START_DATE,
            endDate: END_DATE
        }),
        { statusCode: 400 }
    );
});

test("createBudget rejects an invalid date range", async () => {
    await assert.rejects(
        createBudget(userId, {
            name: "Invalid Date Budget",
            amount: 1000,
            financialContext: "PERSONAL",
            period: "MONTHLY",
            startDate: END_DATE,
            endDate: START_DATE
        }),
        { statusCode: 400 }
    );
});

test("listBudgets returns only the requested user's budgets", async () => {
    await createBudget(userId, {
        name: "My Budget",
        amount: 2000,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    await createBudget(otherUserId, {
        name: "Other User Budget",
        amount: 3000,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    const budgets = await listBudgets(userId);

    assert.ok(budgets.length >= 1);
    assert.equal(
        budgets.some(budget => budget.name === "Other User Budget"),
        false
    );
});

test("budget progress includes matching expense transactions", async () => {
    const budget = await createBudget(userId, {
        name: "Progress Test Budget",
        amount: 1000,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    await db.collection("transactions").insertOne({
        userId: new ObjectId(userId),
        type: "EXPENSE",
        amount: 250,
        description: "Test expense",
        categoryId: new ObjectId(expenseCategory.id),
        financialContext: "PERSONAL",
        date: "2026-06-15T12:00:00.000Z",
        createdAt: new Date().toISOString()
    });

    const budgets = await listBudgets(userId);
    const updatedBudget = budgets.find(item => item.id === budget.id);

    assert.equal(updatedBudget.spent, 250);
    assert.equal(updatedBudget.remaining, 750);
    assert.equal(updatedBudget.percentUsed, 25);
});

test("updateBudget updates an owned budget", async () => {
    const budget = await createBudget(userId, {
        name: "Old Budget Name",
        amount: 1000,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    const updated = await updateBudget(userId, budget.id, {
        name: "Updated Budget Name",
        amount: 2000
    });

    assert.equal(updated.name, "Updated Budget Name");
    assert.equal(updated.amount, 2000);
});

test("updateBudget rejects another user's budget", async () => {
    const budget = await createBudget(otherUserId, {
        name: "Private Budget",
        amount: 1000,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    await assert.rejects(
        updateBudget(userId, budget.id, {
            name: "Changed Budget"
        }),
        { statusCode: 404 }
    );
});

test("deleteBudget removes an owned budget", async () => {
    const budget = await createBudget(userId, {
        name: "Budget To Delete",
        amount: 1000,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    await deleteBudget(userId, budget.id);

    const budgets = await listBudgets(userId);

    assert.equal(
        budgets.some(item => item.id === budget.id),
        false
    );
});

test("deleteBudget rejects another user's budget", async () => {
    const budget = await createBudget(otherUserId, {
        name: "Other User Private Budget",
        amount: 1000,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: START_DATE,
        endDate: END_DATE
    });

    await assert.rejects(
        deleteBudget(userId, budget.id),
        { statusCode: 404 }
    );
});
