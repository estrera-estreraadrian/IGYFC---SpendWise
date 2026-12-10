
import { connectDB, getDB, closeDB } from "../config/database.js";
import { ObjectId } from "mongodb";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import {
    createTransaction,
    updateTransaction,
    deleteTransaction,
    listTransactions
} from "../mainMethods/transaction.js";

import { createCategory } from "../mainMethods/category.js";

import {
    createSavingsGoal,
    getSavingsGoal
} from "../mainMethods/savingsgoal.js";

let db;
let userId;
let otherUserId;
let incomeCategory;
let expenseCategory;
let savingsGoal;
let otherSavingsGoal;
let transactionId;
let contributionId;

const DATE = "2024-01-01T00:00:00.000Z";

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("accounts").insertOne({
        name: "TransactionTestUser",
        email: `transaction-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    const otherUser = await db.collection("accounts").insertOne({
        name: "TransactionTestOtherUser",
        email: `transaction-test-other-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    userId = user.insertedId.toString();
    otherUserId = otherUser.insertedId.toString();

    incomeCategory = await createCategory(userId, {
        name: "Test Income",
        type: "INCOME"
    });

    expenseCategory = await createCategory(userId, {
        name: "Test Expense",
        type: "EXPENSE"
    });

    savingsGoal = await createSavingsGoal(userId, {
        name: "Test Savings Goal",
        targetAmount: 10000,
        targetDate: "2027-12-31"
    });

    otherSavingsGoal = await createSavingsGoal(otherUserId, {
        name: "Other User Savings Goal",
        targetAmount: 5000,
        targetDate: "2027-12-31"
    });
});

after(async () => {
    if (db && userId) {
        const userObjectId = new ObjectId(userId);

        await db.collection("transactions").deleteMany({
            userId: userObjectId
        });

        await db.collection("categories").deleteMany({
            userId: userObjectId
        });

        await db.collection("savingsGoals").deleteMany({
            userId: userObjectId
        });

        await db.collection("accounts").deleteOne({
            _id: userObjectId
        });
    }

    if (db && otherUserId) {
        const otherObjectId = new ObjectId(otherUserId);

        await db.collection("transactions").deleteMany({
            userId: otherObjectId
        });

        await db.collection("savingsGoals").deleteMany({
            userId: otherObjectId
        });

        await db.collection("accounts").deleteOne({
            _id: otherObjectId
        });
    }

    await closeDB();
});

test("createTransaction creates a valid income transaction", async () => {
    const transaction = await createTransaction(userId, {
        type: "INCOME",
        amount: 1000,
        description: "Test salary",
        categoryId: incomeCategory.id,
        financialContext: "PERSONAL",
        date: DATE
    });

    assert.equal(transaction.type, "INCOME");
    assert.equal(transaction.amount, 1000);
    assert.equal(transaction.categoryId, incomeCategory.id);

    transactionId = transaction.id;
});

test("createTransaction rejects a category with the wrong type", async () => {
    await assert.rejects(
        createTransaction(userId, {
            type: "INCOME",
            amount: 1000,
            description: "Invalid category test",
            categoryId: expenseCategory.id,
            financialContext: "PERSONAL"
        }),
        { statusCode: 400 }
    );
});

test("createTransaction creates a savings contribution linked to a goal", async () => {
    const transaction = await createTransaction(userId, {
        type: "SAVINGS_CONTRIBUTION",
        amount: 500,
        description: "Savings contribution",
        savingsGoalId: savingsGoal.id,
        financialContext: "PERSONAL",
        date: DATE
    });

    assert.equal(transaction.type, "SAVINGS_CONTRIBUTION");
    assert.equal(transaction.amount, 500);
    assert.equal(transaction.savingsGoalId, savingsGoal.id);
    assert.equal(transaction.categoryId, null);

    contributionId = transaction.id;

    const updatedGoal = await getSavingsGoal(userId, savingsGoal.id);

    assert.equal(updatedGoal.totalContributions, 500);
    assert.equal(updatedGoal.remainingAmount, 9500);
    assert.equal(updatedGoal.progressPercentage, 5);
});

test("createTransaction rejects another user's savings goal", async () => {
    await assert.rejects(
        createTransaction(userId, {
            type: "SAVINGS_CONTRIBUTION",
            amount: 500,
            description: "Invalid contribution",
            savingsGoalId: otherSavingsGoal.id,
            financialContext: "PERSONAL"
        }),
        { statusCode: 400 }
    );
});

test("listTransactions filters by user, type, context, and category", async () => {
    const transactions = await listTransactions(userId, {
        type: "INCOME",
        context: "PERSONAL",
        categoryId: incomeCategory.id
    });

    assert.ok(transactions.length >= 1);
    assert.ok(transactions.every(transaction => transaction.userId === userId));
    assert.ok(transactions.every(transaction => transaction.type === "INCOME"));
});

test("listTransactions filters by savings goal", async () => {
    const transactions = await listTransactions(userId, {
        type: "SAVINGS_CONTRIBUTION",
        savingsGoalId: savingsGoal.id
    });

    assert.ok(transactions.length >= 1);
    assert.ok(transactions.every(
        transaction => transaction.savingsGoalId === savingsGoal.id
    ));
});

test("updateTransaction updates an owned transaction", async () => {
    const updated = await updateTransaction(userId, transactionId, {
        amount: 1500,
        description: "Updated salary"
    });

    assert.equal(updated.amount, 1500);
    assert.equal(updated.description, "Updated salary");
});

test("updateTransaction updates a savings contribution", async () => {
    const updated = await updateTransaction(userId, contributionId, {
        amount: 750
    });

    assert.equal(updated.amount, 750);
    assert.equal(updated.savingsGoalId, savingsGoal.id);

    const updatedGoal = await getSavingsGoal(userId, savingsGoal.id);

    assert.equal(updatedGoal.totalContributions, 750);
    assert.equal(updatedGoal.remainingAmount, 9250);
    assert.equal(updatedGoal.progressPercentage, 7.5);
});

test("updateTransaction rejects another user's transaction", async () => {
    await assert.rejects(
        updateTransaction(otherUserId, transactionId, {
            amount: 2000
        }),
        { statusCode: 404 }
    );
});

test("deleteTransaction deletes an unallocated transaction", async () => {
    await deleteTransaction(userId, transactionId);

    const deleted = await db.collection("transactions").findOne({
        _id: new ObjectId(transactionId)
    });

    assert.equal(deleted, null);
});
