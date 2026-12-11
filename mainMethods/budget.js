
import { ObjectId } from "mongodb";
import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";
import {
    optionalDate,
    requireAmount,
    requireContext,
    requireEnum,
    requireText
} from "../utility/validation.js";

function toObjectId(id, fieldName = "ID") {
    if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
        throw new apiError(400, `Invalid ${fieldName}`);
    }
    return new ObjectId(id);
}

function round(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function findOwnedBudget(userId, budgetId) {
    const db = getDB();

    const budget = await db.collection("budgets").findOne({
        _id: toObjectId(budgetId, "Budget ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!budget) {
        throw new apiError(404, "Budget not found.");
    }

    return budget;
}

async function validateBudgetCategory(userId, categoryId) {
    if (!categoryId) return null;

    const db = getDB();

    const category = await db.collection("categories").findOne({
        _id: toObjectId(categoryId, "Category ID"),
        userId: toObjectId(userId, "User ID"),
        type: "EXPENSE"
    });

    if (!category) {
        throw new apiError(
            400,
            "Budget category must be an existing expense category."
        );
    }

    return category._id;
}

function validateDates(startDate, endDate) {
    const start = optionalDate(startDate, "Start date");
    const end = optionalDate(endDate, "End date");

    if (!start || !end) {
        throw new apiError(
            400,
            "Budget start date and end date are required."
        );
    }

    if (new Date(end) < new Date(start)) {
        throw new apiError(
            400,
            "End date cannot be earlier than start date."
        );
    }

    return {
        startDate: start,
        endDate: end
    };
}

async function withProgress(budget) {
    const db = getDB();

    const query = {
        userId: budget.userId,
        type: "EXPENSE",
        financialContext: budget.financialContext,
        date: {
            $gte: budget.startDate,
            $lte: budget.endDate
        }
    };

    if (budget.categoryId) {
        query.categoryId = budget.categoryId;
    }

    const result = await db.collection("transactions").aggregate([
        { $match: query },
        {
            $group: {
                _id: null,
                total: { $sum: "$amount" }
            }
        }
    ]).toArray();

    const spent = round(result[0]?.total ?? 0);

    return {
        id: budget._id.toString(),
        userId: budget.userId.toString(),
        name: budget.name,
        amount: budget.amount,
        categoryId: budget.categoryId?.toString() ?? null,
        financialContext: budget.financialContext,
        period: budget.period,
        startDate: budget.startDate,
        endDate: budget.endDate,
        createdAt: budget.createdAt,
        spent,
        remaining: round(budget.amount - spent),
        percentUsed: budget.amount === 0
            ? 0
            : round((spent / budget.amount) * 100)
    };
}

export async function listBudgets(userId) {
    const db = getDB();

    const budgets = await db.collection("budgets")
        .find({
            userId: toObjectId(userId, "User ID")
        })
        .sort({ startDate: -1 })
        .toArray();

    const result = [];

    for (const budget of budgets) {
        result.push(await withProgress(budget));
    }

    return result;
}

export async function createBudget(userId, input) {
    const db = getDB();

    const dates = validateDates(input.startDate, input.endDate);

    const newBudget = {
        userId: toObjectId(userId, "User ID"),
        name: requireText(input.name, "Budget name", 80),
        amount: requireAmount(input.amount, "Budget amount"),
        categoryId: await validateBudgetCategory(
            userId,
            input.categoryId
        ),
        financialContext: requireContext(input.financialContext),
        period: requireEnum(
            input.period,
            ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"],
            "Budget period"
        ),
        ...dates,
        createdAt: new Date().toISOString()
    };

    const result = await db.collection("budgets").insertOne(newBudget);

    return withProgress({
        ...newBudget,
        _id: result.insertedId
    });
}

export async function updateBudget(userId, budgetId, input) {
    const db = getDB();

    const budget = await findOwnedBudget(userId, budgetId);
    const changes = {};

    if (input.name !== undefined) {
        changes.name = requireText(input.name, "Budget name", 80);
    }

    if (input.amount !== undefined) {
        changes.amount = requireAmount(input.amount, "Budget amount");
    }

    if (input.categoryId !== undefined) {
        changes.categoryId = await validateBudgetCategory(
            userId,
            input.categoryId
        );
    }

    if (input.financialContext !== undefined) {
        changes.financialContext = requireContext(input.financialContext);
    }

    if (input.period !== undefined) {
        changes.period = requireEnum(
            input.period,
            ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"],
            "Budget period"
        );
    }

    if (
        input.startDate !== undefined ||
        input.endDate !== undefined
    ) {
        Object.assign(
            changes,
            validateDates(
                input.startDate ?? budget.startDate,
                input.endDate ?? budget.endDate
            )
        );
    }

    if (Object.keys(changes).length > 0) {
        await db.collection("budgets").updateOne(
            {
                _id: budget._id,
                userId: toObjectId(userId, "User ID")
            },
            {
                $set: changes
            }
        );
    }

    return withProgress({
        ...budget,
        ...changes
    });
}

export async function deleteBudget(userId, budgetId) {
    const db = getDB();

    const budget = await findOwnedBudget(userId, budgetId);

    await db.collection("budgets").deleteOne({
        _id: budget._id,
        userId: toObjectId(userId, "User ID")
    });

    return true;
}
