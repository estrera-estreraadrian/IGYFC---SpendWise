
import { ObjectId } from "mongodb";
import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";
import { addMonth, getRange, monthStart } from "../utility/date.js";
import { requireContext, requireEnum } from "../utility/validation.js";

const PERIODS = ["DAY", "WEEK", "MONTH", "QUARTER", "YEAR"];

function round(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toObjectId(id, fieldName = "ID") {
    if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
        throw new apiError(400, `Invalid ${fieldName}`);
    }

    return new ObjectId(id);
}

async function userTransactions(userId, context) {
    const db = getDB();

    const query = {
        userId: toObjectId(userId, "User ID")
    };

    if (context) {
        query.financialContext = context;
    }

    return db.collection("transactions").find(query).toArray();
}

function sumType(transactions, type) {
    return round(
        transactions
            .filter((transaction) => transaction.type === type)
            .reduce((total, transaction) => total + transaction.amount, 0)
    );
}

function getChange(current, previous) {
    return {
        amount: round(current - previous),
        percent: previous === 0
            ? (current === 0 ? 0 : 100)
            : round(((current - previous) / previous) * 100),
        direction: current > previous
            ? "INCREASED"
            : current < previous
                ? "DECREASED"
                : "UNCHANGED"
    };
}

// ANALYTICS SUMMARY
export async function getAnalyticsSummary(userId, query = {}, now = new Date()) {
    const period = requireEnum(
        query.period || "MONTH",
        PERIODS,
        "Period"
    );

    const context = query.context
        ? requireContext(query.context)
        : null;

    const range = getRange(period, now);

    const transactions = await userTransactions(userId, context);

    const current = transactions.filter((item) =>
        new Date(item.date) >= range.currentStart &&
        new Date(item.date) <= range.currentEnd
    );

    const previous = transactions.filter((item) =>
        new Date(item.date) >= range.previousStart &&
        new Date(item.date) <= range.previousEnd
    );

    const currentIncome = sumType(current, "INCOME");
    const currentExpenses = sumType(current, "EXPENSE");

    const previousIncome = sumType(previous, "INCOME");
    const previousExpenses = sumType(previous, "EXPENSE");

    const currentBalance = round(currentIncome - currentExpenses);
    const previousBalance = round(previousIncome - previousExpenses);

    return {
        period,
        financialContext: context || "ALL",

        current: {
            income: currentIncome,
            expenses: currentExpenses,
            balance: currentBalance
        },

        previous: {
            income: previousIncome,
            expenses: previousExpenses,
            balance: previousBalance
        },

        changes: {
            income: getChange(currentIncome, previousIncome),
            expenses: getChange(currentExpenses, previousExpenses),
            balance: getChange(currentBalance, previousBalance)
        }
    };
}

// CATEGORY BREAKDOWN
export async function getCategoryBreakdown(userId, query = {}, now = new Date()) {
    const db = getDB();

    const ownerId = toObjectId(userId, "User ID");

    const type = requireEnum(
        query.type || "EXPENSE",
        ["INCOME", "EXPENSE"],
        "Transaction type"
    );

    const context = query.context
        ? requireContext(query.context)
        : null;

    const period = query.period
        ? requireEnum(query.period, PERIODS, "Period")
        : null;

    const range = period ? getRange(period, now) : null;

    const filter = {
        userId: ownerId,
        type
    };

    if (context) {
        filter.financialContext = context;
    }

    const transactions = await db.collection("transactions")
        .find(filter)
        .toArray();

    const filteredTransactions = transactions.filter((transaction) => {
        if (!range) return true;

        const date = new Date(transaction.date);

        return date >= range.currentStart && date <= range.currentEnd;
    });

    const categoryIds = [
        ...new Set(
            filteredTransactions
                .filter((transaction) => transaction.categoryId)
                .map((transaction) => transaction.categoryId.toString())
        )
    ].map((id) => new ObjectId(id));

    const categories = categoryIds.length > 0
        ? await db.collection("categories").find({
            _id: { $in: categoryIds },
            userId: ownerId
        }).toArray()
        : [];

    const categoryMap = new Map(
        categories.map((category) => [
            category._id.toString(),
            category
        ])
    );

    const totals = new Map();

    for (const transaction of filteredTransactions) {
        const category = transaction.categoryId
            ? categoryMap.get(transaction.categoryId.toString())
            : null;

        const key = category?._id.toString() || "uncategorized";

        const current = totals.get(key) || {
            categoryId: category?._id.toString() || null,
            categoryName: category?.name || "Uncategorized",
            amount: 0
        };

        current.amount += transaction.amount;

        totals.set(key, current);
    }

    const totalAmount = round(
        [...totals.values()].reduce(
            (total, item) => total + item.amount,
            0
        )
    );

    return {
        type,
        financialContext: context || "ALL",
        period: period || "ALL_TIME",
        totalAmount,

        categories: [...totals.values()]
            .map((item) => ({
                ...item,
                amount: round(item.amount),
                percentage: totalAmount === 0
                    ? 0
                    : round((item.amount / totalAmount) * 100)
            }))
            .sort((a, b) => b.amount - a.amount)
    };
}

// BASIC FORECAST
export async function getBasicForecast(userId, query = {}, now = new Date()) {
    const historyMonths = Number(query.historyMonths ?? 3);

    if (
        !Number.isInteger(historyMonths) ||
        historyMonths < 1 ||
        historyMonths > 12
    ) {
        throw new apiError(
            400,
            "historyMonths must be a whole number from 1 to 12."
        );
    }

    const context = query.context
        ? requireContext(query.context)
        : null;

    const currentMonth = monthStart(now);
    const historyStart = addMonth(currentMonth, -historyMonths);

    const transactions = (await userTransactions(userId, context))
        .filter((transaction) =>
            new Date(transaction.date) >= historyStart &&
            new Date(transaction.date) < currentMonth
        );

    const monthlyTotals = [];

    for (let index = historyMonths; index >= 1; index -= 1) {
        const monthStartDate = addMonth(currentMonth, -index);
        const nextMonth = addMonth(monthStartDate, 1);

        const monthTransactions = transactions.filter((transaction) =>
            new Date(transaction.date) >= monthStartDate &&
            new Date(transaction.date) < nextMonth
        );

        monthlyTotals.push({
            month: monthStartDate.toISOString().slice(0, 7),
            income: sumType(monthTransactions, "INCOME"),
            expenses: sumType(monthTransactions, "EXPENSE")
        });
    }

    const average = (field) => round(
        monthlyTotals.reduce(
            (total, item) => total + item[field],
            0
        ) / historyMonths
    );

    const forecastIncome = average("income");
    const forecastExpenses = average("expenses");

    return {
        method: `Average of the previous ${historyMonths} calendar month(s)`,
        financialContext: context || "ALL",
        basedOn: monthlyTotals,

        forecastMonth: addMonth(currentMonth, 1)
            .toISOString()
            .slice(0, 7),

        forecast: {
            income: forecastIncome,
            expenses: forecastExpenses,
            balance: round(forecastIncome - forecastExpenses)
        },

        note: "This is a simple estimate based on historical averages, not a guarantee of future results."
    };
}

// DASHBOARD SUMMARY
export async function getDashboardSummary(userId, query = {}, now = new Date()) {
    const db = getDB();

    const ownerId = toObjectId(userId, "User ID");

    const context = query.context
        ? requireContext(query.context)
        : null;

    let startDate;
    let endDate;

    let selectedPeriod = query.period
        ? requireEnum(query.period, PERIODS, "Period")
        : "MONTH";

    if (query.startDate || query.endDate) {
        if (!query.startDate || !query.endDate) {
            throw new apiError(400, "Provide both startDate and endDate.");
        }

        startDate = new Date(query.startDate);
        endDate = new Date(query.endDate);

        if (
            Number.isNaN(startDate.getTime()) ||
            Number.isNaN(endDate.getTime()) ||
            endDate < startDate
        ) {
            throw new apiError(400, "Provide a valid date range.");
        }

        selectedPeriod = "CUSTOM";
    } else {
        startDate = getRange(selectedPeriod, now).currentStart;
        endDate = new Date(now);
    }

    const transactions = await userTransactions(userId, context);

    const filteredTransactions = transactions.filter((transaction) => {
        const date = new Date(transaction.date);

        return date >= startDate && date <= endDate;
    });

    const income = sumType(filteredTransactions, "INCOME");
    const expenses = sumType(filteredTransactions, "EXPENSE");

    // SAVINGS GOALS
    const goals = await db.collection("savingsGoals")
        .find({ userId: ownerId })
        .toArray();

    const savingsGoals = [];

    for (const goal of goals) {
        const contributionResult = await db.collection("transactions")
            .aggregate([
                {
                    $match: {
                        userId: ownerId,
                        savingsGoalId: goal._id,
                        type: "SAVINGS_CONTRIBUTION"
                    }
                },
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$amount" }
                    }
                }
            ])
            .toArray();

        savingsGoals.push({
            goalId: goal._id.toString(),
            name: goal.name,
            targetAmount: goal.targetAmount,
            currentAmount: round(contributionResult[0]?.total ?? 0)
        });
    }

    // BUDGETS
    const budgetDocuments = await db.collection("budgets")
        .find({
            userId: ownerId,
            startDate: { $lte: endDate.toISOString() },
            endDate: { $gte: startDate.toISOString() },
            ...(context ? { financialContext: context } : {})
        })
        .toArray();

    const budgets = [];

    for (const budget of budgetDocuments) {
        const spentQuery = {
            userId: ownerId,
            type: "EXPENSE",
            financialContext: budget.financialContext,
            date: {
                $gte: budget.startDate,
                $lte: budget.endDate
            }
        };

        if (budget.categoryId) {
            spentQuery.categoryId = budget.categoryId;
        }

        const spentResult = await db.collection("transactions")
            .aggregate([
                { $match: spentQuery },
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$amount" }
                    }
                }
            ])
            .toArray();

        const spent = round(spentResult[0]?.total ?? 0);

        budgets.push({
            budgetId: budget._id.toString(),
            name: budget.name,
            amount: budget.amount,
            spent,
            remaining: round(budget.amount - spent),
            percentUsed: budget.amount === 0
                ? 0
                : round((spent / budget.amount) * 100)
        });
    }

    return {
        period: selectedPeriod,

        dateRange: {
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString()
        },

        financialContext: context || "ALL",
        income,
        expenses,
        balance: round(income - expenses),
        budgets,
        savingsGoals
    };
}
