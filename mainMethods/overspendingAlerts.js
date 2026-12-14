import { listBudgets } from "./budget.js";
import { requireContext } from "../utility/validation.js";

const APPROACHING_LIMIT_PERCENT = 80;
const OVERSPENDING_PERCENT = 100;

function round(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getAlertLevel(progressPercentage) {
    if (progressPercentage >= OVERSPENDING_PERCENT) {
        return {
            alertLevel: "overspending",
            thresholdPercentage: OVERSPENDING_PERCENT
        };
    }

    if (progressPercentage >= APPROACHING_LIMIT_PERCENT) {
        return {
            alertLevel: "approaching_limit",
            thresholdPercentage: APPROACHING_LIMIT_PERCENT
        };
    }

    return null;
}

function buildMessage(budget, alertLevel, progressPercentage) {
    if (alertLevel === "overspending") {
        return `You have overspent "${budget.name}" (${progressPercentage}% of the budget used).`;
    }

    return `You are approaching the limit of "${budget.name}" (${progressPercentage}% of the budget used).`;
}

export async function getOverspendingAlerts(userId, query = {}, now = new Date()) {
    const context = query.context
        ? requireContext(query.context)
        : null;

    const currentTime = new Date(now);

    const budgets = await listBudgets(userId);

    const alerts = [];

    for (const budget of budgets) {
        if (context && budget.financialContext !== context) continue;

        if (
            currentTime < new Date(budget.startDate) ||
            currentTime > new Date(budget.endDate)
        ) {
            continue;
        }

        const rawProgress = (budget.spent / budget.amount) * 100;
        const progressPercentage = round(rawProgress);

        const level = getAlertLevel(rawProgress);

        if (!level) continue;

        alerts.push({
            alertId: `${budget.id}-${level.alertLevel}`,
            budgetId: budget.id,
            budgetPlan: budget.name,
            totalExpenses: budget.spent,
            budgetTotal: budget.amount,
            progressPercentage,
            thresholdPercentage: level.thresholdPercentage,
            alertLevel: level.alertLevel,
            message: buildMessage(
                budget,
                level.alertLevel,
                progressPercentage
            )
        });
    }

    return alerts.sort((a, b) => {
        if (a.alertLevel !== b.alertLevel) {
            return a.alertLevel === "overspending" ? -1 : 1;
        }

        return b.progressPercentage - a.progressPercentage;
    });
}