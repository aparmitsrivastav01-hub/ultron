Mini Expense Tracker

A simple Python expense tracker that stores expenses in a JSON file.

Features
--------
- Add expenses with title and amount
- Load all expenses from the JSON file
- Calculate total expenses
- Simple CLI interface for viewing summaries

Files
-----
- main.py: Main module with add_expense, load_expenses, and total_expenses functions
- expenses.json: JSON file storing all expenses (initialized as empty array)
- test_main.py: Unit tests for the expense tracking functionality
- README.md: This documentation file

How to Run
----------
To run the main expense tracker and view a summary of all expenses:

python main.py

This will load expenses from expenses.json and print a summary including:
- Total number of expenses
- List of each expense with title and amount
- Total sum of all expenses

To run the unit tests:

python test_main.py

The tests will verify that adding two expenses results in the correct total.

Usage
-----
You can use the functions programmatically by importing them from main.py:

from main import add_expense, load_expenses, total_expenses

# Add an expense
add_expense("expenses.json", "Lunch", 15.50)

# Load all expenses
expenses = load_expenses("expenses.json")

# Get total
total = total_expenses("expenses.json")

Notes
-----
- The expense file path is relative to where you run the script
- Amounts are stored as floats
- If the expense file does not exist, it will be created automatically
