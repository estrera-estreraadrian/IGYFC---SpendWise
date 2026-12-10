
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { connectDB, getDB, closeDB } from "../config/database.js";

import {
    createCategory,
    listCategories,
    updateCategory,
    deleteCategory
} from "../mainMethods/category.js";

import { createTransaction } from "../mainMethods/transaction.js";

let db;
let userId;
let otherUserId;

before(async () => {
    await connectDB();
    db = getDB();

    const user = await db.collection("accounts").insertOne({
        name: "CategoryTestUser",
        email: `category-test-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    const otherUser = await db.collection("accounts").insertOne({
        name: "CategoryTestOtherUser",
        email: `category-test-other-${Date.now()}@spendwise.local`,
        passwordHash: "test"
    });

    userId = user.insertedId.toString();
    otherUserId = otherUser.insertedId.toString();
});

after(async () => {
    if (db && userId) {
        const id = new ObjectId(userId);

        await db.collection("transactions").deleteMany({ userId: id });
        await db.collection("categories").deleteMany({ userId: id });
        await db.collection("accounts").deleteOne({ _id: id });
    }

    if (db && otherUserId) {
        const id = new ObjectId(otherUserId);

        await db.collection("categories").deleteMany({ userId: id });
        await db.collection("accounts").deleteOne({ _id: id });
    }

    await closeDB();
});

test("listCategories returns only the requested user's categories", async () => {
    await createCategory(userId, {
        name: "Food",
        type: "EXPENSE"
    });

    await createCategory(otherUserId, {
        name: "Salary",
        type: "INCOME"
    });

    const categories = await listCategories(userId);

    assert.equal(categories.length, 1);
    assert.equal(categories[0].name, "Food");
});

test("createCategory creates a valid category", async () => {
    const result = await createCategory(userId, {
        name: "Salary",
        type: "INCOME"
    });

    assert.equal(result.name, "Salary");
    assert.equal(result.type, "INCOME");
    assert.ok(result.id);
});

test("updateCategory updates an owned category", async () => {
    const item = await createCategory(userId, {
        name: "Food",
        type: "EXPENSE"
    });

    const updated = await updateCategory(userId, item.id, {
        name: "Groceries"
    });

    assert.equal(updated.name, "Groceries");
});

test("updateCategory rejects another user's category", async () => {
    const item = await createCategory(otherUserId, {
        name: "Private Category",
        type: "EXPENSE"
    });

    await assert.rejects(
        updateCategory(userId, item.id, {
            name: "Mine"
        }),
        { statusCode: 404 }
    );
});

test("deleteCategory removes an unused category", async () => {
    const item = await createCategory(userId, {
        name: "Temporary",
        type: "EXPENSE"
    });

    await deleteCategory(userId, item.id);

    const categories = await listCategories(userId);

    assert.equal(
        categories.some(category => category.id === item.id),
        false
    );
});

test("deleteCategory rejects a category that is being used", async () => {
    const item = await createCategory(userId, {
        name: "Used Category",
        type: "EXPENSE"
    });

    await createTransaction(userId, {
        type: "EXPENSE",
        amount: 10,
        description: "Test transaction",
        categoryId: item.id,
        financialContext: "PERSONAL"
    });

    await assert.rejects(
        deleteCategory(userId, item.id),
        { statusCode: 409 }
    );
});
