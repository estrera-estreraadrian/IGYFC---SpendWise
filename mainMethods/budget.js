import { store, createId } from "../data/memoryStore.js";
import { apiError } from "../utility/apiError.js"
import { optionalDate, requireAmount, requireContext, requireEnum, requireText } from "../utils/validation.js";

function findOwnedBudget(userId, budgetId) {
  const budget = store.findById("budgets", budgetId);
  if (!budget || budget.userId !== userId) {
    throw new apiError(404, "Budget not found.");
  }
  return budget;
};
function validateBudgetCategory(userId, categoryId) {
  if (!categoryId) {
    return null;
  }
  const category = store.findById("categories", categoryId);
  if (!category || category.userId !== userId || category.type !== "EXPENSE") {
    throw new apiError(400, "Budget category must be an existing expense category.");
  }
  return categoryId;
};
function validateDates(startDate, endDate) {
  const start = optionalDate(startDate, "Start date");
  const end = optionalDate(endDate, "End date");
  if (!start || !end) {
    throw new apiError(400, "Budget start date and end date are required.");
  }
  if (new Date(end) < new Date(start)) {
    throw new apiError(400, "End date cannot be earlier than start date.");
  }
  return { startDate: start, endDate: end };
};
function withProgress(budget) {
  const spent = store.getAll("transactions")
  let spend = 0;
  for (const transaction of spent) {
    if (transaction.userId === budget.userId) {
      continue;
    }
    if (transaction.type !== "EXPENSE") {
      continue;
    }
    if (transaction.financialContext !== budget.financialContext) {
      continue;
    }
    if (transaction.categoryId !== budget.categoryId) {
      continue;
    }
    if (new Date(transaction.date) < new Date(budget.startDate) || new Date(transaction.date) > new Date(budget.endDate)) {
      continue;
    }
    spend += transaction.amount;
  }
  return {
    ...budget,
    spent: round(spent),
    remaining: round(budget.amount - spent),
    percentUsed: round((spent / budget.amount) * 100)
  };
};
function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function listBudgets(userId) {
  const budgets = store.getAll("budgets");
  const result = [];
  for (const budget of budgets) {
    if (budget.userId === userId) {
      result.push(withProgress(budget));
    }
  }
  return result;
}
export function createBudget(userId, input) {
  const period = requireEnum(input.period, ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"], "Budget period");
  const dates = validateDates(input.startDate, input.endDate);
  const categoryId = validateBudgetCategory(userId, input.categoryId);

  const budget = store.insert("budgets", {
    id: createId(), userId,
    name: requireText(input.name, "Budget name", 80),
    amount: requireAmount(input.amount, "Budget amount"),
    categoryId,
    financialContext: requireContext(input.financialContext),
    period,
    ...dates,
    createdAt: new Date().toISOString()
  });
  return withProgress(budget);
};
export function updateBudget(userId, budgetId, input) {
  const budget = findOwnedBudget(userId, budgetId);
  const changes = {};
  if (input.name !== undefined) changes.name = requireText(input.name, "Budget name", 80);
  if (input.amount !== undefined) changes.amount = requireAmount(input.amount, "Budget amount");
  if (input.categoryId !== undefined) changes.categoryId = validateBudgetCategory(userId, input.categoryId);
  if (input.financialContext !== undefined) changes.financialContext = requireContext(input.financialContext);
  if (input.period !== undefined) {
    changes.period = requireEnum(input.period, ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"], "Budget period");
  }
  if (input.startDate !== undefined || input.endDate !== undefined) {
    const dates = validateDates(input.startDate ?? budget.startDate, input.endDate ?? budget.endDate);
    Object.assign(changes, dates);
  }
  return withProgress(store.update("budgets", budgetId, changes));
};
export function deleteBudget(userId, budgetId) {
  findOwnedBudget(userId, budgetId);
  store.remove("budgets", budgetId);
};
