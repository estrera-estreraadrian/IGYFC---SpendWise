
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { connectDB, getDB, closeDB } from "../config/database.js";

import {
    createRecurringExpenses,
    listRecurringExpenses,
    updateRecurringExpense,
    deleteRecurringExpense,
    processDueRecurringExpenses
} from "../mainMethods/recurringExpenses.js";

import { createCategory } from "../mainMethods/category.js";

let db;
let userId;
let otherUserId;
let expenseCategory;
let incomeCategory;

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("users").insertOne({
        name: "RecurringTestUser",
        email: `recurring-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    const otherUser = await db.collection("users").insertOne({
        name: "RecurringTestOtherUser",
        email: `recurring-test-other-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    userId = user.insertedId.toString();
    otherUserId = otherUser.insertedId.toString();

    expenseCategory = await createCategory(userId, {
        name: "Recurring Test Expense",
        type: "EXPENSE"
    });

    incomeCategory = await createCategory(userId, {
        name: "Recurring Test Income",
        type: "INCOME"
    });
});

after(async () => {
    if (db && userId) {
        const id = new ObjectId(userId);

        await db.collection("transactions").deleteMany({
            userId: id
        });

        await db.collection("recurringExpenses").deleteMany({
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

        await db.collection("recurringExpenses").deleteMany({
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

test("createRecurringExpenses creates a valid recurring expense", async () => {
    const result = await createRecurringExpenses(userId, {
        name: "Monthly Internet Bill",
        description: "Home internet payment",
        amount: 1500,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15",
        endDate: "2027-12-15"
    });

    assert.equal(result.name, "Monthly Internet Bill");
    assert.equal(result.description, "Home internet payment");
    assert.equal(result.amount, 1500);
    assert.equal(result.categoryId, expenseCategory.id);
    assert.equal(result.financialContext, "PERSONAL");
    assert.equal(result.frequency, "MONTHLY");
    assert.equal(result.isActive, true);
    assert.ok(result.id);
});

test("createRecurringExpenses rejects an income category", async () => {
    await assert.rejects(
        createRecurringExpenses(userId, {
            name: "Invalid Recurring Expense",
            amount: 500,
            categoryId: incomeCategory.id,
            financialContext: "PERSONAL",
            frequency: "MONTHLY",
            nextDueDate: "2026-12-15"
        }),
        { statusCode: 400 }
    );
});

test("createRecurringExpenses rejects an invalid frequency", async () => {
    await assert.rejects(
        createRecurringExpenses(userId, {
            name: "Invalid Frequency",
            amount: 500,
            categoryId: expenseCategory.id,
            financialContext: "PERSONAL",
            frequency: "HOURLY",
            nextDueDate: "2026-12-15"
        }),
        { statusCode: 400 }
    );
});

test("createRecurringExpenses rejects an end date before the next due date", async () => {
    await assert.rejects(
        createRecurringExpenses(userId, {
            name: "Invalid Date Range",
            amount: 500,
            categoryId: expenseCategory.id,
            financialContext: "PERSONAL",
            frequency: "MONTHLY",
            nextDueDate: "2026-12-15",
            endDate: "2026-12-01"
        }),
        { statusCode: 400 }
    );
});

test("listRecurringExpenses returns only the requested user's schedules", async () => {
    await createRecurringExpenses(userId, {
        name: "My Recurring Expense",
        amount: 1000,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15"
    });

    const otherCategory = await createCategory(otherUserId, {
        name: "Other Expense",
        type: "EXPENSE"
    });

    await createRecurringExpenses(otherUserId, {
        name: "Other User Expense",
        amount: 2000,
        categoryId: otherCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15"
    });

    const expenses = await listRecurringExpenses(userId);

    assert.ok(expenses.length >= 1);

    assert.equal(
        expenses.some(item => item.name === "Other User Expense"),
        false
    );
});

test("updateRecurringExpense updates an owned schedule", async () => {
    const expense = await createRecurringExpenses(userId, {
        name: "Old Internet Bill",
        amount: 1000,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15"
    });

    const updated = await updateRecurringExpense(userId, expense.id, {
        name: "Updated Internet Bill",
        amount: 1500,
        frequency: "YEARLY"
    });

    assert.equal(updated.name, "Updated Internet Bill");
    assert.equal(updated.amount, 1500);
    assert.equal(updated.frequency, "YEARLY");
});

test("updateRecurringExpense rejects another user's schedule", async () => {
    const otherCategory = await createCategory(otherUserId, {
        name: "Other User Expense Category",
        type: "EXPENSE"
    });

    const expense = await createRecurringExpenses(otherUserId, {
        name: "Private Recurring Expense",
        amount: 1000,
        categoryId: otherCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15"
    });

    await assert.rejects(
        updateRecurringExpense(userId, expense.id, {
            name: "Changed Expense"
        }),
        { statusCode: 404 }
    );
});

test("deleteRecurringExpense removes an owned schedule", async () => {
    const expense = await createRecurringExpenses(userId, {
        name: "Expense To Delete",
        amount: 500,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15"
    });

    await deleteRecurringExpense(userId, expense.id);

    const expenses = await listRecurringExpenses(userId);

    assert.equal(
        expenses.some(item => item.id === expense.id),
        false
    );
});

test("deleteRecurringExpense rejects another user's schedule", async () => {
    const otherCategory = await createCategory(otherUserId, {
        name: "Private Expense Category",
        type: "EXPENSE"
    });

    const expense = await createRecurringExpenses(otherUserId, {
        name: "Other User Private Expense",
        amount: 500,
        categoryId: otherCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-12-15"
    });

    await assert.rejects(
        deleteRecurringExpense(userId, expense.id),
        { statusCode: 404 }
    );
});

test("processDueRecurringExpenses generates transactions for due schedules", async () => {
    const expense = await createRecurringExpenses(userId, {
        name: "Monthly Electricity Bill",
        description: "Electricity payment",
        amount: 2000,
        categoryId: expenseCategory.id,
        financialContext: "PERSONAL",
        frequency: "MONTHLY",
        nextDueDate: "2026-01-01",
        endDate: "2026-02-28"
    });

    const generated = await processDueRecurringExpenses(
        userId,
        new Date("2026-02-15T12:00:00.000Z")
    );

    const matchingTransactions = generated.filter(
        item => item.recurringExpenseId === expense.id
    );

    assert.equal(matchingTransactions.length, 2);
    assert.equal(matchingTransactions[0].amount, 2000);
    assert.equal(matchingTransactions[1].amount, 2000);
    assert.equal(matchingTransactions[0].type, "EXPENSE");

    const updated = await db.collection("recurringExpenses").findOne({
        _id: new ObjectId(expense.id)
    });

    assert.equal(updated.nextDueDate, "2026-03-01T00:00:00.000Z");
    assert.equal(updated.isActive, false);
});
