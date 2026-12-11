
import { ObjectId } from "mongodb";

import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";
import { setFrequency } from "../utility/date.js";

import {
    requireText,
    optionalDate,
    requireContext,
    requireEnum,
    requireAmount,
    requireBoolean
} from "../utility/validation.js";

function toObjectId(id, fieldName = "ID") {
    if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
        throw new apiError(400, `Invalid ${fieldName}`);
    }

    return new ObjectId(id);
}

function formatRecurringExpense(expense) {
    return {
        id: expense._id.toString(),
        userId: expense.userId.toString(),
        name: expense.name,
        description: expense.description,
        amount: expense.amount,
        categoryId: expense.categoryId.toString(),
        financialContext: expense.financialContext,
        frequency: expense.frequency,
        nextDueDate: expense.nextDueDate,
        endDate: expense.endDate,
        isActive: expense.isActive,
        createdAt: expense.createdAt
    };
}

function formatTransaction(transaction) {
    return {
        id: transaction._id.toString(),
        userId: transaction.userId.toString(),
        type: transaction.type,
        amount: transaction.amount,
        description: transaction.description,
        categoryId: transaction.categoryId.toString(),
        financialContext: transaction.financialContext,
        date: transaction.date,
        recurringExpenseId: transaction.recurringExpenseId.toString(),
        createdAt: transaction.createdAt
    };
}

async function validateExpenseCategory(userId, categoryId) {
    const db = getDB();

    const category = await db.collection("categories").findOne({
        _id: toObjectId(categoryId, "Category ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!category || category.type !== "EXPENSE") {
        throw new apiError(400, "Invalid expense category");
    }

    return category._id;
}

async function findOwnedRecurringExpense(userId, recurringExpenseId) {
    const db = getDB();

    const expense = await db.collection("recurringExpenses").findOne({
        _id: toObjectId(recurringExpenseId, "Recurring Expense ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!expense) {
        throw new apiError(404, "Recurring Expense not found");
    }

    return expense;
}

export async function createRecurringExpenses(userId, input) {
    const db = getDB();

    const nextDueDate = optionalDate(input.nextDueDate, "Next Due Date");

    if (!nextDueDate) {
        throw new apiError(400, "Next Due Date is required");
    }

    const endDate = optionalDate(input.endDate, "End Date");

    if (endDate && new Date(endDate) < new Date(nextDueDate)) {
        throw new apiError(400, "End Date cannot be before Next Due Date");
    }

    const newExpense = {
        userId: toObjectId(userId, "User ID"),
        name: requireText(input.name, "Recurring Expense Title", 100),
        description: input.description
            ? requireText(input.description, "Description", 250)
            : "",
        amount: requireAmount(input.amount),
        categoryId: await validateExpenseCategory(userId, input.categoryId),
        financialContext: requireContext(input.financialContext),
        frequency: requireEnum(
            input.frequency,
            ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"],
            "Frequency"
        ),
        nextDueDate,
        endDate,
        isActive: input.isActive === undefined
            ? true
            : requireBoolean(input.isActive, "Active Status"),
        createdAt: new Date().toISOString()
    };

    const result = await db.collection("recurringExpenses").insertOne(newExpense);

    return formatRecurringExpense({
        ...newExpense,
        _id: result.insertedId
    });
}

export async function listRecurringExpenses(userId) {
    const db = getDB();

    const expenses = await db.collection("recurringExpenses")
        .find({
            userId: toObjectId(userId, "User ID")
        })
        .sort({ nextDueDate: 1 })
        .toArray();

    return expenses.map(formatRecurringExpense);
}

export async function updateRecurringExpense(userId, recurringExpenseId, input) {
    const db = getDB();

    const expense = await findOwnedRecurringExpense(userId, recurringExpenseId);

    const changes = {};

    if (input.name !== undefined) {
        changes.name = requireText(input.name, "Recurring Expense Title", 100);
    }

    if (input.description !== undefined) {
        changes.description = input.description === ""
            ? ""
            : requireText(input.description, "Description", 250);
    }

    if (input.amount !== undefined) {
        changes.amount = requireAmount(input.amount);
    }

    if (input.categoryId !== undefined) {
        changes.categoryId = await validateExpenseCategory(
            userId,
            input.categoryId
        );
    }

    if (input.financialContext !== undefined) {
        changes.financialContext = requireContext(input.financialContext);
    }

    if (input.frequency !== undefined) {
        changes.frequency = requireEnum(
            input.frequency,
            ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"],
            "Frequency"
        );
    }

    if (input.nextDueDate !== undefined) {
        const date = optionalDate(input.nextDueDate, "Next Due Date");

        if (!date) {
            throw new apiError(400, "Next Due Date is required");
        }

        changes.nextDueDate = date;
    }

    if (input.endDate !== undefined) {
        changes.endDate = optionalDate(input.endDate, "End Date");
    }

    if (input.isActive !== undefined) {
        changes.isActive = requireBoolean(input.isActive, "Active Status");
    }

    const finalNextDueDate = changes.nextDueDate ?? expense.nextDueDate;
    const finalEndDate = changes.endDate !== undefined
        ? changes.endDate
        : expense.endDate;

    if (
        finalEndDate &&
        new Date(finalEndDate) < new Date(finalNextDueDate)
    ) {
        throw new apiError(400, "End Date cannot be before Next Due Date");
    }

    if (Object.keys(changes).length === 0) {
        return formatRecurringExpense(expense);
    }

    await db.collection("recurringExpenses").updateOne(
        {
            _id: expense._id,
            userId: toObjectId(userId, "User ID")
        },
        {
            $set: changes
        }
    );

    return formatRecurringExpense({
        ...expense,
        ...changes
    });
}

export async function deleteRecurringExpense(userId, recurringExpenseId) {
    const db = getDB();

    const expense = await findOwnedRecurringExpense(userId, recurringExpenseId);

    await db.collection("recurringExpenses").deleteOne({
        _id: expense._id,
        userId: toObjectId(userId, "User ID")
    });

    return true;
}

export async function processDueRecurringExpenses(userId = null, now = new Date()) {
    const db = getDB();

    const currentTime = new Date(now);

    if (Number.isNaN(currentTime.getTime())) {
        throw new apiError(400, "Invalid processing date");
    }

    const query = { isActive: true };

    if (userId !== null) {
        query.userId = toObjectId(userId, "User ID");
    }

    const expenses = await db.collection("recurringExpenses")
        .find(query)
        .sort({ nextDueDate: 1 })
        .toArray();

    const generatedTransactions = [];

    for (const expense of expenses) {
        let nextDue = new Date(expense.nextDueDate);

        if (Number.isNaN(nextDue.getTime())) {
            throw new apiError(400, "Invalid recurring expense due date");
        }

        const endDate = expense.endDate
            ? new Date(expense.endDate)
            : null;

        while (
            nextDue <= currentTime &&
            (!endDate || nextDue <= endDate)
        ) {
            const transaction = {
                userId: expense.userId,
                type: "EXPENSE",
                amount: expense.amount,
                description: expense.description || expense.name,
                categoryId: expense.categoryId,
                financialContext: expense.financialContext,
                date: nextDue.toISOString(),
                recurringExpenseId: expense._id,
                createdAt: currentTime.toISOString()
            };

            const result = await db.collection("transactions").insertOne(
                transaction
            );

            generatedTransactions.push(
                formatTransaction({
                    ...transaction,
                    _id: result.insertedId
                })
            );

            // Normalize the result because setFrequency returns
            // either a Date object or an ISO string.
            nextDue = new Date(
                setFrequency(nextDue, expense.frequency)
            );
        }

        const hasEnded = endDate && nextDue > endDate;

        await db.collection("recurringExpenses").updateOne(
            { _id: expense._id },
            {
                $set: {
                    nextDueDate: nextDue.toISOString(),
                    isActive: hasEnded ? false : expense.isActive
                }
            }
        );
    }

    return generatedTransactions;
}
