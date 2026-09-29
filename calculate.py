#!/usr/bin/env python3
"""
calculate.py - Interactive Power Supply Design Calculator
Asks for user inputs step-by-step and calculates all power supply parameters.
"""

import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from interactive_wizard import run_interactive_wizard

if __name__ == "__main__":
    run_interactive_wizard()
