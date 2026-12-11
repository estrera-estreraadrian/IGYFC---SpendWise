
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { connectDB, getDB, closeDB } from "../config/database.js";

import {
    getAnalyticsSummary,
    getCategoryBreakdown,
    getBasicForecast,
    getDashboardSummary
} from "../mainMethods/analytics.js";

let db;
let userId;
let categoryId;
let goalId;

const NOW = new Date("2026-12-15T12:00:00.000Z");

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("users").insertOne({
        name: "AnalyticsTestUser",
        email: `analytics-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    userId = user.insertedId.toString();

    const category = await db.collection("categories").insertOne({
        userId: new ObjectId(userId),
        name: "Test Food",
        type: "EXPENSE",
        createdAt: new Date().toISOString()
    });

    categoryId = category.insertedId;

    const goal = await db.collection("savingsGoals").insertOne({
        userId: new ObjectId(userId),
        name: "Test Savings Goal",
        targetAmount: 10000,
        targetDate: "2027-12-31",
        createdAt: new Date().toISOString()
    });

    goalId = goal.insertedId;

    await db.collection("transactions").insertMany([
        {
            userId: new ObjectId(userId),
            type: "INCOME",
            amount: 5000,
            description: "December income",
            categoryId: null,
            financialContext: "PERSONAL",
            date: "2026-12-05T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "EXPENSE",
            amount: 1000,
            description: "December food",
            categoryId,
            financialContext: "PERSONAL",
            date: "2026-12-06T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "INCOME",
            amount: 4000,
            description: "November income",
            categoryId: null,
            financialContext: "PERSONAL",
            date: "2026-11-05T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "EXPENSE",
            amount: 500,
            description: "November food",
            categoryId,
            financialContext: "PERSONAL",
            date: "2026-11-06T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "INCOME",
            amount: 3000,
            description: "October income",
            categoryId: null,
            financialContext: "PERSONAL",
            date: "2026-10-05T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "EXPENSE",
            amount: 300,
            description: "October food",
            categoryId,
            financialContext: "PERSONAL",
            date: "2026-10-06T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "INCOME",
            amount: 5000,
            description: "September income",
            categoryId: null,
            financialContext: "PERSONAL",
            date: "2026-09-05T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "EXPENSE",
            amount: 700,
            description: "September food",
            categoryId,
            financialContext: "PERSONAL",
            date: "2026-09-06T10:00:00.000Z",
            createdAt: new Date().toISOString()
        },
        {
            userId: new ObjectId(userId),
            type: "SAVINGS_CONTRIBUTION",
            amount: 500,
            description: "Savings contribution",
            categoryId: null,
            savingsGoalId: goalId,
            financialContext: "PERSONAL",
            date: "2026-12-07T10:00:00.000Z",
            createdAt: new Date().toISOString()
        }
    ]);

    await db.collection("budgets").insertOne({
        userId: new ObjectId(userId),
        name: "December Food Budget",
        amount: 2000,
        categoryId,
        financialContext: "PERSONAL",
        period: "MONTHLY",
        startDate: "2026-12-01T00:00:00.000Z",
        endDate: "2026-12-31T23:59:59.999Z",
        createdAt: new Date().toISOString()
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

        await db.collection("savingsGoals").deleteMany({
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

test("getAnalyticsSummary calculates current and previous totals", async () => {
    const result = await getAnalyticsSummary(
        userId,
        {
            period: "MONTH",
            context: "PERSONAL"
        },
        NOW
    );

    assert.equal(result.period, "MONTH");
    assert.equal(result.financialContext, "PERSONAL");

    assert.equal(result.current.income, 5000);
    assert.equal(result.current.expenses, 1000);
    assert.equal(result.current.balance, 4000);

    assert.equal(result.previous.income, 4000);
    assert.equal(result.previous.expenses, 500);
    assert.equal(result.previous.balance, 3500);
});

test("getCategoryBreakdown groups expenses by category", async () => {
    const result = await getCategoryBreakdown(
        userId,
        {
            type: "EXPENSE",
            context: "PERSONAL",
            period: "MONTH"
        },
        NOW
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.totalAmount, 1000);
    assert.equal(result.categories.length, 1);
    assert.equal(result.categories[0].categoryName, "Test Food");
    assert.equal(result.categories[0].amount, 1000);
    assert.equal(result.categories[0].percentage, 100);
});

test("getBasicForecast calculates averages from previous months", async () => {
    const result = await getBasicForecast(
        userId,
        {
            historyMonths: 3,
            context: "PERSONAL"
        },
        NOW
    );

    assert.equal(result.basedOn.length, 3);

    assert.equal(result.forecast.income, 4000);
    assert.equal(result.forecast.expenses, 500);
    assert.equal(result.forecast.balance, 3500);
    assert.equal(result.forecastMonth, "2026-12");
});

test("getBasicForecast rejects invalid historyMonths", async () => {
    await assert.rejects(
        getBasicForecast(
            userId,
            { historyMonths: 13 },
            NOW
        ),
        { statusCode: 400 }
    );
});

test("getDashboardSummary includes budgets and savings goals", async () => {
    const result = await getDashboardSummary(
        userId,
        {
            period: "MONTH",
            context: "PERSONAL"
        },
        NOW
    );

    assert.equal(result.period, "MONTH");
    assert.equal(result.income, 5000);
    assert.equal(result.expenses, 1000);
    assert.equal(result.balance, 4000);

    assert.equal(result.budgets.length, 1);
    assert.equal(result.budgets[0].name, "December Food Budget");
    assert.equal(result.budgets[0].spent, 1000);
    assert.equal(result.budgets[0].remaining, 1000);
    assert.equal(result.budgets[0].percentUsed, 50);

    assert.equal(result.savingsGoals.length, 1);
    assert.equal(result.savingsGoals[0].goalId, goalId.toString());
    assert.equal(result.savingsGoals[0].currentAmount, 500);
});

test("getDashboardSummary accepts a custom date range", async () => {
    const result = await getDashboardSummary(
        userId,
        {
            startDate: "2026-12-01T00:00:00.000Z",
            endDate: "2026-12-31T23:59:59.999Z",
            context: "PERSONAL"
        },
        NOW
    );

    assert.equal(result.period, "CUSTOM");
    assert.equal(result.income, 5000);
    assert.equal(result.expenses, 1000);
});

test("getDashboardSummary rejects an incomplete custom date range", async () => {
    await assert.rejects(
        getDashboardSummary(
            userId,
            {
                startDate: "2026-12-01T00:00:00.000Z"
            },
            NOW
        ),
        { statusCode: 400 }
    );
});
