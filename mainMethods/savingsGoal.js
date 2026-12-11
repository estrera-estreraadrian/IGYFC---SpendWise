import { store, createId } from '../data/memoryStore.js';
import { apiError } from '../utility/apiError.js';
import { optionalDate, requireAmount, requireContext, requireText } from '../utils/validation.js';

function findOwnedGoal(userId, goalId) {
  const goal = store.findById('savingsGoals', goalId);
  if (!goal || goal.userId !== userId) throw new ApiError(404, 'Savings goal not found.');
  return goal;
};
function goalProgress(goal) {
  const allocations = store.getAll('savingsAllocations')
    .filter((allocation) => allocation.goalId === goal.id && allocation.userId === goal.userId);
  const currentAmount = round(allocations.reduce((total, allocation) => total + allocation.amount, 0));
  return {
    ...goal,
    currentAmount,
    remainingAmount: round(Math.max(goal.targetAmount - currentAmount, 0)),
    percentComplete: round((currentAmount / goal.targetAmount) * 100),
    status: currentAmount >= goal.targetAmount ? 'COMPLETED' : 'IN_PROGRESS'
  };
};
function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function listSavingsGoals(userId) {
  return store.getAll('savingsGoals')
    .filter((goal) => goal.userId === userId)
    .map(goalProgress);
}
export function createSavingsGoal(userId, input) {
  const goal = store.insert('savingsGoals', {
    id: createId(), userId,
    name: requireText(input.name, 'Goal name', 100),
    description: input.description ? requireText(input.description, 'Description', 250) : '',
    targetAmount: requireAmount(input.targetAmount, 'Target amount'),
    targetDate: optionalDate(input.targetDate, 'Target date'),
    financialContext: requireContext(input.financialContext),
    createdAt: new Date().toISOString()
  });
  return goalProgress(goal);
};
export function updateSavingsGoal(userId, goalId, input) {
  findOwnedGoal(userId, goalId);
  const changes = {};
  if (input.name !== undefined) changes.name = requireText(input.name, 'Goal name', 100);
  if (input.description !== undefined) {
    changes.description = input.description === '' ? '' : requireText(input.description, 'Description', 250);
  }
  if (input.targetAmount !== undefined) changes.targetAmount = requireAmount(input.targetAmount, 'Target amount');
  if (input.targetDate !== undefined) changes.targetDate = optionalDate(input.targetDate, 'Target date');
  if (input.financialContext !== undefined) changes.financialContext = requireContext(input.financialContext);
  return goalProgress(store.update('savingsGoals', goalId, changes));
};
export function deleteSavingsGoal(userId, goalId) {
  findOwnedGoal(userId, goalId);
  for (const allocation of store.getAll('savingsAllocations')) {
    if (allocation.goalId === goalId) store.remove('savingsAllocations', allocation.id);
  }
  store.remove('savingsGoals', goalId);
};
export function listGoalAllocations(userId, goalId) {
  findOwnedGoal(userId, goalId);
  return store.getAll('savingsAllocations')
    .filter((allocation) => allocation.userId === userId && allocation.goalId === goalId);
};
export function allocateIncome(userId, goalId, input) {
  const goal = findOwnedGoal(userId, goalId);
  const transaction = store.findById('transactions', input.transactionId);
  if (!transaction || transaction.userId !== userId || transaction.type !== 'INCOME') {
    throw new ApiError(400, 'Select one of your existing income transactions.');
  }
  if (transaction.financialContext !== goal.financialContext) {
    throw new ApiError(400, 'Income and savings goal must use the same financial context.');
  }

  const amount = requireAmount(input.amount, 'Allocation amount');
  const alreadyAllocated = store.getAll('savingsAllocations')
    .filter((allocation) => allocation.transactionId === transaction.id)
    .reduce((total, allocation) => total + allocation.amount, 0);
  const available = round(transaction.amount - alreadyAllocated);
  if (amount > available) {
    throw new ApiError(400, `Allocation exceeds the available income amount (${available.toFixed(2)}).`);
  }

  return store.insert('savingsAllocations', {
    id: createId(), userId, goalId,
    transactionId: transaction.id,
    amount,
    allocatedAt: new Date().toISOString()
  });
};
export function deleteAllocation(userId, allocationId) {
  const allocation = store.findById('savingsAllocations', allocationId);
  if (!allocation || allocation.userId !== userId) throw new ApiError(404, 'Savings allocation not found.');
  store.remove('savingsAllocations', allocationId);
};