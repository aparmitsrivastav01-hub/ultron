import json
import os


def add_expense(path, title, amount):
    """Add a new expense to the JSON file."""
    if not os.path.exists(path):
        expenses = []
    else:
        with open(path, 'r') as f:
            expenses = json.load(f)
    
    expense = {
        "title": title,
        "amount": float(amount)
    }
    expenses.append(expense)
    
    with open(path, 'w') as f:
        json.dump(expenses, f, indent=2)


def load_expenses(path):
    """Load all expenses from the JSON file."""
    if not os.path.exists(path):
        return []
    
    with open(path, 'r') as f:
        return json.load(f)


def total_expenses(path):
    """Calculate the total of all expenses."""
    expenses = load_expenses(path)
    return sum(expense["amount"] for expense in expenses)


if __name__ == "__main__":
    # Simple runnable CLI that prints a summary without requiring interactive input
    expense_file = "expenses.json"
    
    print("Expense Summary")
    print("=" * 40)
    
    expenses = load_expenses(expense_file)
    
    if not expenses:
        print("No expenses recorded.")
    else:
        print(f"Total number of expenses: {len(expenses)}")
        print("\nExpenses:")
        for i, expense in enumerate(expenses, 1):
            print(f"  {i}. {expense['title']}: ${expense['amount']:.2f}")
        
        print("\n" + "=" * 40)
        print(f"Total Expenses: ${total_expenses(expense_file):.2f}")
