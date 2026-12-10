
import { ObjectId } from "mongodb";
import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";

import {
    requireEnum,
    requireText,
    requireAmount,
    optionalDate,
    requireContext
} from "../utility/validation.js";

const TRANSACTION_TYPES = [
    "INCOME",
    "EXPENSE",
    "SAVINGS_CONTRIBUTION"
];

function toObjectId(id, fieldName = "ID") {
    if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
        throw new apiError(400, `Invalid ${fieldName}`);
    }

    return new ObjectId(id);
}

function formatTransaction(transaction) {
    return {
        id: transaction._id.toString(),
        userId: transaction.userId.toString(),
        type: transaction.type,
        amount: transaction.amount,
        description: transaction.description,
        categoryId: transaction.categoryId?.toString() ?? null,
        savingsGoalId: transaction.savingsGoalId?.toString() ?? null,
        financialContext: transaction.financialContext,
        date: transaction.date,
        recurringExpenseId: transaction.recurringExpenseId?.toString() ?? null,
        createdAt: transaction.createdAt
    };
}

async function validateCategory(userId, categoryId, type) {
    if (!categoryId) {
        return null;
    }

    const db = getDB();

    const category = await db.collection("categories").findOne({
        _id: toObjectId(categoryId, "Category ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!category) {
        throw new apiError(400, "Category does not exist");
    }

    if (category.type !== type) {
        throw new apiError(400, "Category Type does not match Transaction Type");
    }

    return category._id;
}

async function validateSavingsGoal(userId, goalId) {
    if (!goalId) {
        throw new apiError(
            400,
            "Savings Goal ID is required for a savings contribution"
        );
    }

    const db = getDB();

    const goal = await db.collection("savingsGoals").findOne({
        _id: toObjectId(goalId, "Savings Goal ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!goal) {
        throw new apiError(400, "Savings Goal does not exist");
    }

    return goal._id;
}

async function findOwnedTransaction(userId, transactionId) {
    const db = getDB();

    const transaction = await db.collection("transactions").findOne({
        _id: toObjectId(transactionId, "Transaction ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!transaction) {
        throw new apiError(404, "Transaction Missing");
    }

    return transaction;
}

// CREATE
export async function createTransaction(userId, input) {
    const db = getDB();

    const type = requireEnum(
        input.type,
        TRANSACTION_TYPES,
        "Transaction Type"
    );

    let categoryId = null;
    let savingsGoalId = null;

    if (type === "SAVINGS_CONTRIBUTION") {
        savingsGoalId = await validateSavingsGoal(
            userId,
            input.savingsGoalId
        );
    } else {
        categoryId = await validateCategory(
            userId,
            input.categoryId,
            type
        );
    }

    const date = optionalDate(input.date, "Transaction Date")
        || new Date().toISOString();

    const newTransaction = {
        userId: toObjectId(userId, "User ID"),
        type,
        amount: requireAmount(input.amount),
        description: requireText(
            input.description ?? "",
            "Description",
            250
        ),
        categoryId,
        savingsGoalId,
        financialContext: requireContext(input.financialContext),
        date,
        recurringExpenseId: null,
        createdAt: new Date().toISOString()
    };

    const result = await db.collection("transactions").insertOne(
        newTransaction
    );

    return formatTransaction({
        ...newTransaction,
        _id: result.insertedId
    });
}

// READ
export async function listTransactions(userId, filters = {}) {
    const db = getDB();

    const query = {
        userId: toObjectId(userId, "User ID")
    };

    if (filters.type) {
        query.type = requireEnum(
            filters.type,
            TRANSACTION_TYPES,
            "Transaction Type"
        );
    }

    if (filters.context) {
        query.financialContext = requireContext(filters.context);
    }

    if (filters.categoryId) {
        query.categoryId = toObjectId(
            filters.categoryId,
            "Category ID"
        );
    }

    if (filters.savingsGoalId) {
        query.savingsGoalId = toObjectId(
            filters.savingsGoalId,
            "Savings Goal ID"
        );
    }

    if (filters.startDate || filters.endDate) {
        query.date = {};

        if (filters.startDate) {
            query.date.$gte = optionalDate(
                filters.startDate,
                "Start Date"
            );
        }

        if (filters.endDate) {
            query.date.$lte = optionalDate(
                filters.endDate,
                "End Date"
            );
        }
    }

    const transactions = await db.collection("transactions")
        .find(query)
        .sort({ date: -1 })
        .toArray();

    return transactions.map(formatTransaction);
}

// UPDATE
export async function updateTransaction(userId, transactionId, input) {
    const db = getDB();

    const transaction = await findOwnedTransaction(userId, transactionId);

    const changes = {};

    const finalType = input.type !== undefined
        ? requireEnum(input.type, TRANSACTION_TYPES, "Transaction Type")
        : transaction.type;

    if (input.type !== undefined) {
        changes.type = finalType;
    }

    if (input.amount !== undefined) {
        changes.amount = requireAmount(input.amount);
    }

    if (input.description !== undefined) {
        changes.description = requireText(
            input.description,
            "Description",
            250
        );
    }

    if (finalType === "SAVINGS_CONTRIBUTION") {
        changes.categoryId = null;

        const goalId = input.savingsGoalId !== undefined
            ? input.savingsGoalId
            : transaction.savingsGoalId?.toString();

        changes.savingsGoalId = await validateSavingsGoal(
            userId,
            goalId
        );
    } else {
        changes.savingsGoalId = null;

        if (input.categoryId !== undefined) {
            changes.categoryId = await validateCategory(
                userId,
                input.categoryId,
                finalType
            );
        } else if (
            transaction.type === "SAVINGS_CONTRIBUTION" ||
            (input.type !== undefined && transaction.categoryId)
        ) {
            changes.categoryId = null;
        } else if (transaction.categoryId) {
            changes.categoryId = await validateCategory(
                userId,
                transaction.categoryId.toString(),
                finalType
            );
        }
    }

    if (input.financialContext !== undefined) {
        changes.financialContext = requireContext(
            input.financialContext
        );
    }

    if (input.date !== undefined) {
        changes.date = optionalDate(
            input.date,
            "Transaction Date"
        ) || new Date().toISOString();
    }

    if (Object.keys(changes).length === 0) {
        return formatTransaction(transaction);
    }

    await db.collection("transactions").updateOne(
        {
            _id: transaction._id,
            userId: toObjectId(userId, "User ID")
        },
        {
            $set: changes
        }
    );

    return formatTransaction({
        ...transaction,
        ...changes
    });
}

// DELETE
export async function deleteTransaction(userId, transactionId) {
    const db = getDB();

    const transaction = await findOwnedTransaction(userId, transactionId);

    await db.collection("transactions").deleteOne({
        _id: transaction._id,
        userId: toObjectId(userId, "User ID")
    });

    return true;
}
