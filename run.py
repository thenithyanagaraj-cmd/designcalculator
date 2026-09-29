#!/usr/bin/env python3
"""
run.py - Master Launcher for TI TIDA-010081 Power Supply Calculator

Usage:
  python3 run.py            # Launches Light-Theme Web UI in browser (Recommended)
  python3 run.py --wizard   # Launches Interactive Terminal Wizard (Asks inputs step-by-step)
  python3 run.py --gui      # Launches Native Desktop GUI (Tkinter Light Theme)
  python3 run.py --cli      # Runs CLI with arguments
"""

import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def main():
    if "--wizard" in sys.argv or "--interactive" in sys.argv:
        from interactive_wizard import run_interactive_wizard
        run_interactive_wizard()
    elif "--gui" in sys.argv:
        from gui_desktop import launch_gui
        print("Launching native desktop Tkinter interface (Light Theme)...")
        launch_gui()
    elif "--cli" in sys.argv:
        from cli import main as cli_main
        sys.argv.remove("--cli")
        cli_main()
    else:
        # Default: Web UI in Light Theme
        from web_app import start_server, PORT
        port = PORT
        for arg in sys.argv[1:]:
            if arg.isdigit():
                port = int(arg)
        start_server(port=port, open_browser=True)


if __name__ == "__main__":
    main()
