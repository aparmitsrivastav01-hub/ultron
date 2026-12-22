import unittest
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from main import add_expense, load_expenses, total_expenses


class TestExpenseTracker(unittest.TestCase):
    
    def setUp(self):
        """Set up test fixtures."""
        self.test_file = "test_expenses.json"
        # Ensure clean state
        if os.path.exists(self.test_file):
            os.remove(self.test_file)
    
    def tearDown(self):
        """Clean up after tests."""
        if os.path.exists(self.test_file):
            os.remove(self.test_file)
    
    def test_add_two_expenses_and_check_total(self):
        """Test adding two expenses and checking their exact total."""
        # Add first expense
        add_expense(self.test_file, "Groceries", 50.00)
        
        # Add second expense
        add_expense(self.test_file, "Gas", 35.50)
        
        # Check total
        total = total_expenses(self.test_file)
        expected_total = 85.50
        
        self.assertEqual(total, expected_total, f"Expected total {expected_total}, got {total}")
        
        # Verify expenses were loaded correctly
        expenses = load_expenses(self.test_file)
        self.assertEqual(len(expenses), 2)
        self.assertEqual(expenses[0]["title"], "Groceries")
        self.assertEqual(expenses[0]["amount"], 50.00)
        self.assertEqual(expenses[1]["title"], "Gas")
        self.assertEqual(expenses[1]["amount"], 35.50)


if __name__ == "__main__":
    unittest.main()
