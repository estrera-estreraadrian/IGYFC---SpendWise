import { store } from '../data/memory.js';
import { apiError } from '../utility apiError.js';
import { addMonths, getPeriodRange, startOfUtcMonth } from '../utility/date.js';
import { requireContext, requireEnum } from '../utility/validation.js';

function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
function userTransactions(userId, context) {
  return store.getAll('transactions')
    .filter((transaction) => transaction.userId === userId)
    .filter((transaction) => !context || transaction.financialContext === context);
}
function sumType(transactions, type) {
  return round(transactions
    .filter((transaction) => transaction.type === type)
    .reduce((total, transaction) => total + transaction.amount, 0));
}
function getChange(current, previous) {
  return {
    amount: round(current - previous),
    percent: previous === 0 ? (current === 0 ? 0 : 100) : round(((current - previous) / previous) * 100),
    direction: current > previous ? 'INCREASED' : current < previous ? 'DECREASED' : 'UNCHANGED'
  };
}
export function getAnalyticsSummary(userId, query = {}, now = new Date()) {
  const period = requireEnum(query.period || 'MONTH', ['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'], 'Period');
  const context = query.context ? requireContext(query.context) : null;
  const range = getPeriodRange(period, now);
  const transactions = userTransactions(userId, context);
  const current = transactions.filter((item) => new Date(item.date) >= range.currentStart && new Date(item.date) <= range.currentEnd);
  const previous = transactions.filter((item) => new Date(item.date) >= range.previousStart && new Date(item.date) <= range.previousEnd);

  const currentIncome = sumType(current, 'INCOME');
  const currentExpenses = sumType(current, 'EXPENSE');
  const previousIncome = sumType(previous, 'INCOME');
  const previousExpenses = sumType(previous, 'EXPENSE');

  return {
    period,
    financialContext: context || 'ALL',
    current: {
      income: currentIncome,
      expenses: currentExpenses,
      balance: round(currentIncome - currentExpenses)
    },
    previous: {
      income: previousIncome,
      expenses: previousExpenses,
      balance: round(previousIncome - previousExpenses)
    },
    changes: {
      income: getChange(currentIncome, previousIncome),
      expenses: getChange(currentExpenses, previousExpenses),
      balance: getChange(round(currentIncome - currentExpenses), round(previousIncome - previousExpenses))
    }
  };
};
export function getCategoryBreakdown(userId, query = {}, now = new Date()) {
  const type = requireEnum(query.type || 'EXPENSE', ['INCOME', 'EXPENSE'], 'Transaction type');
  const context = query.context ? requireContext(query.context) : null;
  const period = query.period ? requireEnum(query.period, ['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'], 'Period') : null;
  const range = period ? getPeriodRange(period, now) : null;

  const transactions = userTransactions(userId, context)
    .filter((transaction) => transaction.type === type)
    .filter((transaction) => !range || (new Date(transaction.date) >= range.currentStart && new Date(transaction.date) <= range.currentEnd));

  const totals = new Map();
  for (const transaction of transactions) {
    const category = transaction.categoryId ? store.findById('categories', transaction.categoryId) : null;
    const key = category?.id || 'uncategorized';
    const current = totals.get(key) || { categoryId: category?.id || null, categoryName: category?.name || 'Uncategorized', amount: 0 };
    current.amount += transaction.amount;
    totals.set(key, current);
  }

  const totalAmount = round([...totals.values()].reduce((total, item) => total + item.amount, 0));
  return {
    type,
    financialContext: context || 'ALL',
    period: period || 'ALL_TIME',
    totalAmount,
    categories: [...totals.values()]
      .map((item) => ({ ...item, amount: round(item.amount), percentage: totalAmount === 0 ? 0 : round((item.amount / totalAmount) * 100) }))
      .sort((a, b) => b.amount - a.amount)
  };
};
export function getBasicForecast(userId, query = {}, now = new Date()) {
  const historyMonths = Number(query.historyMonths ?? 3);
  if (!Number.isInteger(historyMonths) || historyMonths < 1 || historyMonths > 12) {
    throw new apiError(400, 'historyMonths must be a whole number from 1 to 12.');
  }
  const context = query.context ? requireContext(query.context) : null;
  const currentMonth = startOfUtcMonth(now);
  const historyStart = addMonths(currentMonth, -historyMonths);
  const transactions = userTransactions(userId, context)
    .filter((transaction) => new Date(transaction.date) >= historyStart && new Date(transaction.date) < currentMonth);

  const monthlyTotals = [];
  for (let index = historyMonths; index >= 1; index -= 1) {
    const monthStart = addMonths(currentMonth, -index);
    const nextMonth = addMonths(monthStart, 1);
    const monthTransactions = transactions.filter((transaction) =>
      new Date(transaction.date) >= monthStart && new Date(transaction.date) < nextMonth
    );
    monthlyTotals.push({
      month: monthStart.toISOString().slice(0, 7),
      income: sumType(monthTransactions, 'INCOME'),
      expenses: sumType(monthTransactions, 'EXPENSE')
    });
  }

  const average = (field) => round(monthlyTotals.reduce((total, item) => total + item[field], 0) / historyMonths);
  const forecastIncome = average('income');
  const forecastExpenses = average('expenses');

  return {
    method: `Average of the previous ${historyMonths} calendar month(s)`,
    financialContext: context || 'ALL',
    basedOn: monthlyTotals,
    forecastMonth: addMonths(currentMonth, 1).toISOString().slice(0, 7),
    forecast: {
      income: forecastIncome,
      expenses: forecastExpenses,
      balance: round(forecastIncome - forecastExpenses)
    },
    note: 'This is a simple estimate based on historical averages, not a guarantee of future results.'
  };
};
export function getDashboardSummary(userId, query = {}, now = new Date()) {
  const context = query.context ? requireContext(query.context) : null;
  let startDate;
  let endDate;
  let selectedPeriod = query.period ? requireEnum(query.period, ['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'], 'Period') : 'MONTH';

  if (query.startDate || query.endDate) {
    if (!query.startDate || !query.endDate) throw new apiError(400, 'Provide both startDate and endDate.');
    startDate = new Date(query.startDate);
    endDate = new Date(query.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
      throw new apiError(400, 'Provide a valid date range.');
    }
    selectedPeriod = 'CUSTOM';
  } else {
    startDate = getPeriodRange(selectedPeriod, now).currentStart;
    endDate = now;
  }

  const transactions = userTransactions(userId, context).filter((transaction) =>
    new Date(transaction.date) >= startDate && new Date(transaction.date) <= endDate
  );
  const income = sumType(transactions, 'INCOME');
  const expenses = sumType(transactions, 'EXPENSE');
  const goals = store.getAll('savingsGoals').filter((goal) =>
    goal.userId === userId && (!context || goal.financialContext === context)
  );
  const goalProgress = goals.map((goal) => {
    const allocated = store.getAll('savingsAllocations')
      .filter((allocation) => allocation.goalId === goal.id)
      .reduce((total, allocation) => total + allocation.amount, 0);
    return { goalId: goal.id, name: goal.name, targetAmount: goal.targetAmount, currentAmount: round(allocated) };
  });

  const budgets = store.getAll('budgets')
    .filter((budget) => budget.userId === userId && (!context || budget.financialContext === context))
    .filter((budget) => new Date(budget.startDate) <= endDate && new Date(budget.endDate) >= startDate)
    .map((budget) => {
      const spent = store.getAll('transactions')
        .filter((transaction) => transaction.userId === userId && transaction.type === 'EXPENSE')
        .filter((transaction) => transaction.financialContext === budget.financialContext)
        .filter((transaction) => !budget.categoryId || transaction.categoryId === budget.categoryId)
        .filter((transaction) => new Date(transaction.date) >= new Date(budget.startDate)
          && new Date(transaction.date) <= new Date(budget.endDate))
        .reduce((total, transaction) => total + transaction.amount, 0);
      return {
        budgetId: budget.id,
        name: budget.name,
        amount: budget.amount,
        spent: round(spent),
        remaining: round(budget.amount - spent),
        percentUsed: round((spent / budget.amount) * 100)
      };
    });

  return {
    period: selectedPeriod,
    dateRange: { startDate: startDate.toISOString(), endDate: endDate.toISOString() },
    financialContext: context || 'ALL',
    income,
    expenses,
    balance: round(income - expenses),
    budgets,
    savingsGoals: goalProgress
  };
};