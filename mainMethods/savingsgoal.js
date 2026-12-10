
import { ObjectId } from "mongodb";

import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";
import {
    requireText,
    requireAmount,
    optionalDate
} from "../utility/validation.js";

function toObjectId(id, fieldName = "ID") {
    if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
        throw new apiError(400, `Invalid ${fieldName}`);
    }

    return new ObjectId(id);
}

function formatSavingsGoal(goal, totalContributions = 0) {
    const remainingAmount = Math.max(
        0,
        goal.targetAmount - totalContributions
    );

    return {
        id: goal._id.toString(),
        userId: goal.userId.toString(),
        name: goal.name,
        targetAmount: goal.targetAmount,
        targetDate: goal.targetDate,
        totalContributions,
        remainingAmount,
        progressPercentage: Math.min(
            100,
            (totalContributions / goal.targetAmount) * 100
        ),
        createdAt: goal.createdAt
    };
}

async function findOwnedSavingsGoal(userId, goalId) {
    const db = getDB();

    const goal = await db.collection("savingsGoals").findOne({
        _id: toObjectId(goalId, "Savings Goal ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!goal) {
        throw new apiError(404, "Savings Goal Missing");
    }

    return goal;
}

async function calculateContributions(userId, goalId) {
    const db = getDB();

    const result = await db.collection("transactions").aggregate([
        {
            $match: {
                userId: toObjectId(userId, "User ID"),
                savingsGoalId: toObjectId(goalId, "Savings Goal ID"),
                type: "SAVINGS_CONTRIBUTION"
            }
        },
        {
            $group: {
                _id: null,
                total: { $sum: "$amount" }
            }
        }
    ]).toArray();

    return result[0]?.total ?? 0;
}

export async function listSavingsGoals(userId) {
    const db = getDB();
    const ownerId = toObjectId(userId, "User ID");

    const goals = await db.collection("savingsGoals")
        .find({ userId: ownerId })
        .sort({ targetDate: 1 })
        .toArray();

    const result = [];

    for (const goal of goals) {
        const totalContributions = await calculateContributions(
            userId,
            goal._id.toString()
        );

        result.push(formatSavingsGoal(goal, totalContributions));
    }

    return result;
}

export async function createSavingsGoal(userId, input) {
    const db = getDB();

    const targetDate = optionalDate(input.targetDate, "Target Date");

    if (!targetDate) {
        throw new apiError(400, "Target Date is required");
    }

    const newGoal = {
        userId: toObjectId(userId, "User ID"),
        name: requireText(input.name, "Savings Goal Name", 60),
        targetAmount: requireAmount(input.targetAmount, "Target Amount"),
        targetDate,
        createdAt: new Date().toISOString()
    };

    const result = await db.collection("savingsGoals").insertOne(newGoal);

    return formatSavingsGoal({
        ...newGoal,
        _id: result.insertedId
    });
}

export async function getSavingsGoal(userId, goalId) {
    const goal = await findOwnedSavingsGoal(userId, goalId);

    const totalContributions = await calculateContributions(
        userId,
        goalId
    );

    return formatSavingsGoal(goal, totalContributions);
}

export async function updateSavingsGoal(userId, goalId, input) {
    const db = getDB();

    const goal = await findOwnedSavingsGoal(userId, goalId);
    const changes = {};

    if (input.name !== undefined) {
        changes.name = requireText(
            input.name,
            "Savings Goal Name",
            60
        );
    }

    if (input.targetAmount !== undefined) {
        changes.targetAmount = requireAmount(
            input.targetAmount,
            "Target Amount"
        );
    }

    if (input.targetDate !== undefined) {
        const targetDate = optionalDate(
            input.targetDate,
            "Target Date"
        );

        if (!targetDate) {
            throw new apiError(400, "Target Date is required");
        }

        changes.targetDate = targetDate;
    }

    if (Object.keys(changes).length > 0) {
        await db.collection("savingsGoals").updateOne(
            {
                _id: goal._id,
                userId: toObjectId(userId, "User ID")
            },
            { $set: changes }
        );
    }

    const updatedGoal = { ...goal, ...changes };

    const totalContributions = await calculateContributions(
        userId,
        goalId
    );

    return formatSavingsGoal(updatedGoal, totalContributions);
}

export async function deleteSavingsGoal(userId, goalId) {
    const db = getDB();

    const goal = await findOwnedSavingsGoal(userId, goalId);

    const contributions = await db.collection("transactions").findOne({
        userId: toObjectId(userId, "User ID"),
        savingsGoalId: goal._id,
        type: "SAVINGS_CONTRIBUTION"
    });

    if (contributions) {
        throw new apiError(
            409,
            "Cannot delete a savings goal with existing contributions"
        );
    }

    await db.collection("savingsGoals").deleteOne({
        _id: goal._id,
        userId: toObjectId(userId, "User ID")
    });

    return true;
}
