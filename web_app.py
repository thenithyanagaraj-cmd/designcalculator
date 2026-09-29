"""
web_app.py - Power Supply Design Calculator Suite
Pure physical calculations for any custom project (12V, 24V, 48V, etc., 100W - 3000W+).
Zero presets, zero prefilled defaults. Standard user inputs strictly matching
design specifications.
"""

import os
import http.server
import socketserver
import json
import urllib.parse
import sys
import webbrowser
import dataclasses
from typing import Dict, Any

from tida_engine import DesignInputs, calculate_design, generate_llc_gain_curve

PORT = int(os.environ.get("PORT", 8080))

HTML_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Power Supply Design Calculator Suite</title>
  <style>
    :root {
      --bg: #f8fafc;
      --card-bg: #ffffff;
      --card-border: #e2e8f0;
      --primary: #cc0000;          /* Texas Instruments Red */
      --primary-hover: #b30000;
      --primary-light: #fef2f2;
      --primary-border: #fecaca;
      --accent-blue: #2563eb;
      --accent-green: #059669;
      --accent-amber: #d97706;
      --text-main: #0f172a;
      --text-muted: #64748b;
      --input-bg: #ffffff;
      --input-border: #cbd5e1;
      --input-focus: #2563eb;
      --table-header: #f1f5f9;
      --table-row-hover: #f8fafc;
      --tag-bg: #f1f5f9;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    body { background: var(--bg); color: var(--text-main); padding: 18px; line-height: 1.5; }
    .container { max-width: 1480px; margin: 0 auto; }
    
    /* Header */
    header { 
      background: var(--card-bg); 
      border: 1px solid var(--card-border); 
      border-radius: 12px; 
      padding: 14px 20px; 
      margin-bottom: 18px; 
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
      display: flex; 
      justify-content: space-between; 
      align-items: center; 
      flex-wrap: wrap; 
      gap: 12px; 
    }
    .logo-area h1 { 
      font-size: 1.3rem; 
      color: var(--text-main); 
      font-weight: 700; 
      display: flex; 
      align-items: center; 
      gap: 8px; 
    }
    .ti-badge { 
      background: var(--primary); 
      color: white; 
      padding: 2px 7px; 
      border-radius: 5px; 
      font-size: 0.72rem; 
      font-weight: 700; 
      letter-spacing: 0.5px;
    }
    .ref-badge {
      background: var(--primary-light);
      color: var(--primary);
      border: 1px solid var(--primary-border);
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 600;
    }
    .logo-area p { font-size: 0.82rem; color: var(--text-muted); margin-top: 2px; }
    
    .btn { 
      background: #ffffff; 
      color: var(--text-main); 
      border: 1px solid var(--card-border); 
      padding: 7px 14px; 
      border-radius: 6px; 
      cursor: pointer; 
      font-size: 0.82rem; 
      font-weight: 600; 
      transition: all 0.15s ease-in-out; 
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn:hover { background: #f8fafc; border-color: #94a3b8; }
    .btn-primary { 
      background: var(--primary); 
      color: #ffffff; 
      border: none; 
      font-weight: 600; 
    }
    .btn-primary:hover { background: var(--primary-hover); color: #ffffff; }
    .btn-outline {
      background: transparent;
      border: 1px solid #cbd5e1;
      color: #475569;
    }
    .btn-outline:hover {
      background: #f1f5f9;
      color: #0f172a;
    }
    
    /* Layout */
    .layout-grid { display: grid; grid-template-columns: 460px 1fr; gap: 18px; }
    @media (max-width: 1200px) { .layout-grid { grid-template-columns: 1fr; } }
    
    .panel { 
      background: var(--card-bg); 
      border: 1px solid var(--card-border); 
      border-radius: 12px; 
      padding: 15px; 
      margin-bottom: 14px; 
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .panel-title { 
      font-size: 0.88rem; 
      font-weight: 700; 
      margin-bottom: 12px; 
      color: var(--text-main); 
      display: flex; 
      align-items: center; 
      justify-content: space-between; 
      padding-bottom: 6px;
      border-bottom: 1px solid var(--card-border);
    }
    .panel-title span.badge {
      font-size: 0.70rem;
      font-weight: 600;
      color: var(--accent-blue);
      background: #eff6ff;
      padding: 2px 7px;
      border-radius: 999px;
    }
    .panel-title span.badge.pfc {
      color: var(--primary);
      background: var(--primary-light);
    }
    .panel-title span.badge.llc {
      color: var(--accent-green);
      background: #f0fdf4;
    }

    /* Inputs */
    .form-group { margin-bottom: 10px; }
    .form-label { 
      display: flex; 
      justify-content: space-between; 
      font-size: 0.77rem; 
      font-weight: 600;
      margin-bottom: 3px; 
      color: #334155; 
    }
    .form-label span.unit { color: var(--accent-blue); font-weight: 700; font-size: 0.72rem; }
    .input-control { 
      width: 100%; 
      background: var(--input-bg); 
      border: 1px solid var(--input-border); 
      color: var(--text-main); 
      padding: 7px 9px; 
      border-radius: 6px; 
      font-size: 0.85rem; 
      font-weight: 500;
      transition: all 0.15s; 
    }
    .input-control::placeholder {
      color: #94a3b8;
      font-weight: 400;
    }
    .input-control:focus { 
      outline: none; 
      border-color: var(--input-focus); 
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15); 
    }
    select.input-control { cursor: pointer; }
    .input-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .input-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }

    /* Live Badge under Output Power */
    .calc-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 9px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 6px;
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--accent-blue);
      margin-top: 4px;
    }

    /* Collapsible Accordion for Advanced Parameters */
    details.advanced-box {
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 8px 10px;
      margin-top: 10px;
      background: #f8fafc;
    }
    details.advanced-box summary {
      cursor: pointer;
      font-size: 0.78rem;
      font-weight: 700;
      color: #475569;
      user-select: none;
      outline: none;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    details.advanced-box[open] summary { margin-bottom: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }

    /* Empty State View */
    .empty-state {
      background: var(--card-bg);
      border: 2px dashed #cbd5e1;
      border-radius: 12px;
      padding: 45px 30px;
      text-align: center;
      color: var(--text-muted);
      margin-top: 10px;
    }
    .empty-state-icon {
      font-size: 2.8rem;
      margin-bottom: 12px;
      display: inline-block;
    }
    .empty-state h3 {
      font-size: 1.15rem;
      font-weight: 700;
      color: var(--text-main);
      margin-bottom: 8px;
    }
    .empty-state p {
      font-size: 0.86rem;
      max-width: 580px;
      margin: 0 auto;
      line-height: 1.6;
    }

    /* Validation Advisory Box */
    .validation-card {
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 0.82rem;
      margin-bottom: 14px;
      display: flex;
      gap: 10px;
      align-items: flex-start;
    }
    .validation-card.warning {
      background: #fffbeb;
      border: 1px solid #fde68a;
      color: #92400e;
    }
    .validation-card.danger {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
    }
    .validation-card.ok {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      color: #166534;
    }

    /* Metric Cards */
    .metric-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .metric-card { 
      background: var(--card-bg); 
      border: 1px solid var(--card-border); 
      border-radius: 10px; 
      padding: 12px 14px; 
      position: relative; 
      overflow: hidden; 
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .metric-card::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--accent-blue); }
    .metric-card.red::before { background: var(--primary); }
    .metric-card.green::before { background: var(--accent-green); }
    .metric-card.amber::before { background: var(--accent-amber); }
    
    .metric-title { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); margin-bottom: 2px; }
    .metric-value { font-size: 1.35rem; font-weight: 700; color: var(--text-main); display: flex; align-items: baseline; gap: 4px; }
    .metric-value span.sub { font-size: 0.80rem; font-weight: 500; color: var(--text-muted); }
    .metric-formula { font-size: 0.72rem; color: var(--text-muted); margin-top: 3px; }
    .metric-formula strong { color: var(--text-main); }

    /* Tabs */
    .tabs-header { 
      display: flex; 
      gap: 6px; 
      border-bottom: 1px solid var(--card-border); 
      margin-bottom: 14px; 
      overflow-x: auto;
      white-space: nowrap;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .tabs-header::-webkit-scrollbar {
      display: none;
    }
    .tab-btn { 
      background: none; 
      border: none; 
      color: var(--text-muted); 
      padding: 8px 12px; 
      cursor: pointer; 
      font-size: 0.82rem; 
      font-weight: 600; 
      border-bottom: 2px solid transparent; 
      transition: all 0.15s; 
      flex-shrink: 0;
      white-space: nowrap;
    }
    .tab-btn.active { color: var(--primary); border-bottom-color: var(--primary); }
    .tab-btn:hover { color: var(--text-main); }
    .tab-content { display: none; }
    .tab-content.active { display: block; }

    /* Data Table */
    .table-responsive { 
      width: 100%; 
      overflow-x: auto; 
      -webkit-overflow-scrolling: touch;
      border: 1px solid var(--card-border);
      border-radius: 8px;
      margin-bottom: 12px;
    }
    .data-table { 
      width: 100%; 
      min-width: 520px;
      border-collapse: collapse; 
      font-size: 0.82rem; 
    }
    .data-table th, .data-table td { padding: 8px 10px; text-align: left; border-bottom: 1px solid var(--card-border); }
    .data-table th { background: var(--table-header); color: var(--text-main); font-weight: 600; font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .data-table tr:hover { background: var(--table-row-hover); }
    .code-tag { background: var(--tag-bg); color: var(--accent-blue); padding: 2px 7px; border-radius: 4px; font-family: monospace; font-weight: 600; border: 1px solid #e2e8f0; }
    .stage-badge { background: #eff6ff; color: var(--accent-blue); padding: 2px 7px; border-radius: 4px; font-size: 0.72rem; font-weight: 600; }
    .stage-badge.llc { background: #f0fdf4; color: var(--accent-green); }
    .stage-badge.meter { background: #fef3c7; color: var(--accent-amber); }

    /* Chart */
    .chart-container { background: #ffffff; border-radius: 8px; padding: 10px; border: 1px solid var(--card-border); margin-bottom: 12px; }
    svg text { font-size: 11px; font-weight: 500; }

    .action-bar { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }

    /* Hub View Styles */
    .hub-header {
      background: linear-gradient(135deg, #ffffff 0%, #f8fafc 100%);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 26px 30px;
      margin-bottom: 22px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.03);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 16px;
    }
    .hub-hero-title {
      font-size: 1.55rem;
      font-weight: 800;
      color: var(--text-main);
      display: flex;
      align-items: center;
      gap: 10px;
      letter-spacing: -0.02em;
    }
    .suite-badge {
      background: linear-gradient(135deg, #cc0000 0%, #990000 100%);
      color: white;
      padding: 3px 10px;
      border-radius: 6px;
      font-size: 0.76rem;
      font-weight: 700;
      letter-spacing: 0.5px;
    }
    .hub-hero-subtitle {
      font-size: 0.88rem;
      color: var(--text-muted);
      margin-top: 5px;
      max-width: 720px;
      line-height: 1.5;
    }
    .hub-stats {
      display: flex;
      gap: 10px;
      align-items: center;
      flex-wrap: wrap;
    }
    .hub-stat-pill {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 600;
      color: #475569;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .hub-stat-pill.active-pill {
      background: #f0fdf4;
      border-color: #bbf7d0;
      color: #166534;
    }

    /* Hub Toolbar */
    .hub-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 20px;
    }
    .hub-filters {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .filter-pill {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 0.80rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .filter-pill:hover {
      background: #f1f5f9;
      border-color: #94a3b8;
      color: var(--text-main);
    }
    .filter-pill.active {
      background: var(--text-main);
      border-color: var(--text-main);
      color: #ffffff;
    }
    .hub-search-box {
      position: relative;
      min-width: 290px;
      flex: 1;
      max-width: 400px;
    }
    .hub-search-input {
      width: 100%;
      padding: 8px 14px 8px 36px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      font-size: 0.82rem;
      background: #ffffff;
      transition: all 0.15s;
    }
    .hub-search-input:focus {
      outline: none;
      border-color: var(--accent-blue);
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
    }
    .hub-search-icon {
      position: absolute;
      left: 13px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 0.85rem;
      color: #94a3b8;
    }

    /* Hub Cards Grid */
    .hub-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(380px, 740px));
      gap: 24px;
      margin-bottom: 30px;
    }
    @media (max-width: 768px) {
      .hub-grid { grid-template-columns: 1fr; }
      .hub-header { padding: 18px 20px; }
      .hub-hero-title { font-size: 1.3rem; }
    }
    .hub-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 24px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.03);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      position: relative;
    }
    .hub-card:hover {
      transform: translateY(-4px);
      box-shadow: 0 16px 32px -6px rgba(0,0,0,0.08);
      border-color: #cbd5e1;
    }
    .hub-card.active-card {
      border: 2px solid #cc0000;
      box-shadow: 0 4px 18px rgba(204, 0, 0, 0.08);
      cursor: pointer;
    }
    .hub-card.active-card:hover {
      box-shadow: 0 18px 36px -6px rgba(204, 0, 0, 0.18);
    }
    .card-top-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 14px;
    }
    .card-number {
      font-size: 0.74rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #64748b;
      background: #f1f5f9;
      padding: 3px 9px;
      border-radius: 6px;
    }
    .hub-card.active-card .card-number {
      color: #cc0000;
      background: #fef2f2;
    }
    .card-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
    }
    .card-status.active {
      background: #f0fdf4;
      color: #15803d;
      border: 1px solid #bbf7d0;
    }
    .pulse-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #16a34a;
      box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.7);
      animation: pulse 1.8s infinite;
    }
    @keyframes pulse {
      0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.7); }
      70% { transform: scale(1); box-shadow: 0 0 0 6px rgba(22, 163, 74, 0); }
      100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(22, 163, 74, 0); }
    }
    .card-status.upcoming {
      background: #f8fafc;
      color: #64748b;
      border: 1px solid #e2e8f0;
    }
    .card-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: var(--text-main);
      margin-bottom: 6px;
      line-height: 1.35;
    }
    .card-subtitle {
      font-size: 0.82rem;
      color: var(--text-muted);
      margin-bottom: 14px;
      line-height: 1.45;
    }
    .card-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 16px;
    }
    .card-tag {
      background: #f1f5f9;
      color: #334155;
      font-size: 0.72rem;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 5px;
      border: 1px solid #e2e8f0;
    }
    .card-specs-grid {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 18px;
      font-size: 0.76rem;
    }
    .card-spec-item {
      display: flex;
      flex-direction: column;
    }
    .card-spec-label {
      color: #64748b;
      font-weight: 500;
      font-size: 0.70rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .card-spec-val {
      color: var(--text-main);
      font-weight: 700;
      margin-top: 1px;
    }
    .btn-back {
      background: #fef2f2;
      color: #cc0000;
      border: 1px solid #fecaca;
      font-weight: 700;
      padding: 8px 14px;
      border-radius: 8px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s ease;
    }
    .btn-back:hover {
      background: #fee2e2;
      border-color: #fca5a5;
      color: #990000;
    }
    .breadcrumb {
      font-size: 0.74rem;
      color: #64748b;
      font-weight: 600;
      margin-bottom: 3px;
    }

    /* ========================================================================= */
    /* HISTORY & SAVED DESIGNS MODAL & TOAST                                    */
    /* ========================================================================= */
    .modal-overlay {
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(4px);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 16px;
      animation: fadeIn 0.2s ease-out;
    }
    .modal-overlay.active {
      display: flex;
    }
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .modal-card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      width: 100%;
      max-width: 680px;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 20px 40px -10px rgba(0,0,0,0.2);
      overflow: hidden;
      animation: slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes slideUp {
      from { transform: translateY(20px) scale(0.97); opacity: 0; }
      to { transform: translateY(0) scale(1); opacity: 1; }
    }
    .modal-header {
      padding: 16px 20px;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f8fafc;
    }
    .modal-title {
      font-size: 1.12rem;
      font-weight: 700;
      color: #0f172a;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .modal-close {
      background: none;
      border: none;
      font-size: 1.3rem;
      color: #64748b;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 6px;
      transition: all 0.15s;
    }
    .modal-close:hover {
      background: #e2e8f0;
      color: #0f172a;
    }
    .modal-body {
      padding: 18px 20px;
      overflow-y: auto;
      flex: 1;
    }
    .modal-footer {
      padding: 12px 20px;
      border-top: 1px solid #e2e8f0;
      background: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .history-item {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 12px;
      transition: all 0.2s ease;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .history-item:hover {
      border-color: #cbd5e1;
      box-shadow: 0 4px 12px rgba(0,0,0,0.05);
    }
    .history-item-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
    }
    .history-item-title {
      font-size: 0.98rem;
      font-weight: 700;
      color: #1e293b;
    }
    .history-item-date {
      font-size: 0.74rem;
      color: #64748b;
      white-space: nowrap;
    }
    .history-item-notes {
      font-size: 0.80rem;
      color: #475569;
      font-style: italic;
      margin-top: 2px;
    }
    .history-item-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .history-chip {
      background: #f1f5f9;
      color: #334155;
      font-size: 0.72rem;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 5px;
      border: 1px solid #e2e8f0;
    }
    .history-chip.accent {
      background: #eff6ff;
      color: #1d4ed8;
      border-color: #bfdbfe;
    }
    .history-chip.calc {
      background: #f0fdf4;
      color: #15803d;
      border-color: #bbf7d0;
    }
    .history-item-actions {
      display: flex;
      gap: 8px;
      margin-top: 4px;
      justify-content: flex-end;
      flex-wrap: wrap;
    }
    .btn-sm {
      padding: 5px 12px;
      font-size: 0.76rem;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: 1px solid transparent;
      transition: all 0.15s ease;
    }
    .btn-sm.btn-load {
      background: #cc0000;
      color: #ffffff;
    }
    .btn-sm.btn-load:hover {
      background: #b30000;
    }
    .btn-sm.btn-outline-sm {
      background: #ffffff;
      border-color: #cbd5e1;
      color: #475569;
    }
    .btn-sm.btn-outline-sm:hover {
      background: #f8fafc;
      color: #1e293b;
    }
    .btn-sm.btn-danger-sm {
      background: #fff1f2;
      border-color: #fecdd3;
      color: #e11d48;
    }
    .btn-sm.btn-danger-sm:hover {
      background: #ffe4e6;
    }
    .history-empty-state {
      text-align: center;
      padding: 32px 16px;
      color: #64748b;
    }
    .history-empty-icon {
      font-size: 2.2rem;
      margin-bottom: 8px;
      opacity: 0.8;
    }

    /* Floating Toast */
    .toast-popup {
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: #0f172a;
      color: #ffffff;
      padding: 12px 18px;
      border-radius: 10px;
      font-size: 0.85rem;
      font-weight: 600;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.3);
      display: flex;
      align-items: center;
      gap: 10px;
      z-index: 2000;
      opacity: 0;
      transform: translateY(12px);
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      pointer-events: none;
    }
    .toast-popup.show {
      opacity: 1;
      transform: translateY(0);
    }
    .toast-popup.success {
      background: #15803d;
    }
    .toast-popup.info {
      background: #0284c7;
    }
    .toast-popup.warning {
      background: #b45309;
    }

    /* ========================================================================= */
    /* RESPONSIVE DESIGN FOR SMARTPHONES & TABLETS (< 768px and < 440px)         */
    /* ========================================================================= */
    @media (max-width: 768px) {
      body {
        padding: 10px 8px;
      }
      .container {
        padding: 0;
        width: 100%;
      }

      /* Hub View Mobile */
      .hub-header {
        padding: 16px;
        border-radius: 12px;
        margin-bottom: 16px;
        flex-direction: column;
        align-items: flex-start;
        gap: 12px;
      }
      .hub-hero-title {
        font-size: 1.25rem;
        flex-wrap: wrap;
        gap: 6px;
      }
      .hub-hero-subtitle {
        font-size: 0.80rem;
      }
      .hub-toolbar {
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
        margin-bottom: 14px;
      }
      .hub-search-box {
        min-width: 100%;
        max-width: 100%;
        width: 100%;
      }
      .hub-grid {
        grid-template-columns: 1fr;
        gap: 16px;
      }
      .hub-card {
        padding: 16px 14px;
        border-radius: 12px;
      }
      .card-title {
        font-size: 1.05rem;
        line-height: 1.35;
      }
      .card-subtitle {
        font-size: 0.80rem;
        line-height: 1.45;
        margin-bottom: 12px;
      }
      .card-tags {
        gap: 5px;
        margin-bottom: 12px;
      }
      .card-tag {
        font-size: 0.68rem;
        padding: 2px 6px;
      }
      .card-specs-grid {
        grid-template-columns: 1fr;
        gap: 8px;
        padding: 10px 12px;
      }

      /* Calculator View Mobile Header */
      header {
        padding: 12px;
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
        border-radius: 10px;
      }
      .header-left {
        flex-direction: column;
        align-items: flex-start !important;
        gap: 8px !important;
      }
      .logo-area h1 {
        font-size: 1.08rem;
        line-height: 1.3;
        flex-wrap: wrap;
      }
      .logo-area p {
        font-size: 0.76rem;
      }
      .header-actions {
        display: flex;
        gap: 6px;
        width: 100%;
      }
      .header-actions .btn {
        flex: 1;
        justify-content: center;
        padding: 8px 10px;
        font-size: 0.76rem;
      }
      .btn-back {
        width: fit-content;
      }

      /* Form & Input Layout */
      .layout-grid {
        grid-template-columns: 1fr;
        gap: 14px;
      }
      .panel {
        padding: 12px;
        border-radius: 10px;
        margin-bottom: 10px;
      }
      .panel-title {
        font-size: 0.84rem;
      }
      /* Prevent iOS zoom on inputs by ensuring >= 16px font-size */
      input.input-control, select.input-control {
        font-size: 16px;
        min-height: 42px;
        padding: 8px 10px;
      }
      .input-grid-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }
      .input-grid-3 {
        grid-template-columns: 1fr;
        gap: 8px;
      }

      /* Metrics Grid on Mobile */
      .metric-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 12px;
      }
      .metric-card {
        padding: 10px;
      }
      .metric-title {
        font-size: 0.65rem;
      }
      .metric-value {
        font-size: 1.15rem;
      }
      .metric-formula {
        font-size: 0.68rem;
      }

      /* Mobile Horizontal Swipable Tabs */
      .tabs-header {
        overflow-x: auto;
        white-space: nowrap;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
        gap: 4px;
        margin-bottom: 10px;
        padding-bottom: 2px;
      }
      .tabs-header::-webkit-scrollbar {
        display: none;
      }
      .tab-btn {
        flex-shrink: 0;
        padding: 8px 12px;
        font-size: 0.78rem;
      }

      /* Tables on Mobile */
      .table-responsive {
        border-radius: 8px;
        border: 1px solid var(--card-border);
      }
      .data-table {
        min-width: 520px;
      }
      .data-table th, .data-table td {
        padding: 7px 8px;
        font-size: 0.76rem;
      }

      /* Chart Container */
      .chart-container {
        padding: 6px 4px;
        overflow: hidden;
      }
      #chartLegend {
        font-size: 0.72rem;
        gap: 8px 12px;
      }

      /* Bottom Action Bar */
      .action-bar {
        flex-direction: column;
        gap: 8px;
        width: 100%;
      }
      .action-bar .btn {
        width: 100%;
        justify-content: center;
        padding: 10px;
        font-size: 0.86rem;
      }
    }

    @media (max-width: 440px) {
      .metric-grid {
        grid-template-columns: 1fr;
      }
      .input-grid-2 {
        grid-template-columns: 1fr;
      }
      .header-actions {
        flex-direction: column;
      }
      .header-actions .btn {
        width: 100%;
      }
    }
  </style>
</head>
<body>
<div class="container">

  <!-- ===================================================================== -->
  <!-- 1. CALCULATOR HUB / CATALOG VIEW                                      -->
  <!-- ===================================================================== -->
  <div id="hub-view">
    <!-- Hub Header -->
    <div class="hub-header">
      <div>
        <div class="hub-hero-title">
          <span class="suite-badge">POWER SUITE</span>
          Power Supply Design Calculators
        </div>
        <p class="hub-hero-subtitle">
          Select an industrial power converter calculator below to compute component stress, resonant tanks, magnetics sizing, and full Bills of Materials.
        </p>
      </div>
      <div class="hub-stats">
        <div class="hub-stat-pill" style="cursor: pointer;" onclick="openHistoryModal()" title="View and load saved design calculations">
          📜 <strong>Saved Designs:</strong> <span id="hubHistoryBadge" style="margin-left: 4px; font-weight: 700; color: #cc0000;">0</span>
        </div>
        <div class="hub-stat-pill active-pill">
          <span class="pulse-dot"></span> <strong>1 Active Calculator</strong>
        </div>
      </div>
    </div>

    <!-- Hub Toolbar -->
    <div class="hub-toolbar">
      <div style="display: flex; align-items: center; gap: 8px;">
        <span style="font-weight: 700; font-size: 0.92rem; color: #1e293b;">Active Calculators</span>
        <span class="badge pfc" style="font-size: 0.72rem; padding: 2px 8px;">1 Ready</span>
      </div>
      <div class="hub-search-box">
        <span class="hub-search-icon">🔍</span>
        <input type="text" id="hubSearchInput" class="hub-search-input" placeholder="Search converter, topology, specs..." oninput="onHubSearch()">
      </div>
    </div>

    <!-- Hub Grid (Single Active Calculator Card) -->
    <div class="hub-grid">

      <!-- CARD 1: ACTIVE CALCULATOR -->
      <div class="hub-card active-card" data-category="all" onclick="openCalculator('pfc-llc')" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' ') openCalculator('pfc-llc')">
        <div>
          <div class="card-top-bar">
            <span class="card-number">CALCULATOR 01</span>
            <span class="card-status active"><span class="pulse-dot"></span> Available & Ready</span>
          </div>
          <div class="card-title">1. CCM Boost PFC + Half-Bridge LLC Resonant Converter</div>
          <div class="card-subtitle">
            Universal AC mains Continuous Conduction Mode Boost PFC coupled with an isolated Half-Bridge LLC series resonant DC/DC converter and AC line power metering.
          </div>
          <div class="card-tags">
            <span class="card-tag">CCM Boost PFC</span>
            <span class="card-tag">Half-Bridge LLC</span>
            <span class="card-tag">Synchronous Rectification</span>
            <span class="card-tag">FHA Resonant Gain Mg(fn)</span>
            <span class="card-tag">AC Power Metering</span>
            <span class="card-tag">Full Dynamic BOM</span>
          </div>
          <div class="card-specs-grid">
            <div class="card-spec-item">
              <span class="card-spec-label">Input AC Range</span>
              <span class="card-spec-val">85V - 265V+ VAC (Universal)</span>
            </div>
            <div class="card-spec-item">
              <span class="card-spec-label">Output Target</span>
              <span class="card-spec-val">12V, 24V, 48V, 54V+ (100W - 3kW+)</span>
            </div>
            <div class="card-spec-item">
              <span class="card-spec-label">Efficiency</span>
              <span class="card-spec-val">&gt;95% Combined (&gt;98% PFC / &gt;97% LLC)</span>
            </div>
            <div class="card-spec-item">
              <span class="card-spec-label">Soft-Switching</span>
              <span class="card-spec-val">Zero-Voltage Switching (ZVS)</span>
            </div>
          </div>
        </div>
        <div style="margin-top: 18px;">
          <button type="button" class="btn btn-primary" style="width: 100%; justify-content: center; padding: 13px 18px; font-size: 0.95rem; font-weight: 700; border-radius: 8px;" onclick="event.stopPropagation(); openCalculator('pfc-llc');">
            Open Calculator ⚡
          </button>
        </div>
      </div>

    </div>
  </div>

  <!-- ===================================================================== -->
  <!-- 2. CALCULATOR DETAIL VIEW (PFC + LLC)                                  -->
  <!-- ===================================================================== -->
  <div id="calculator-view" style="display: none;">
    <!-- HEADER WITH RETURN BUTTON -->
    <header>
      <div class="header-left" style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
        <button type="button" class="btn btn-back" onclick="showHub()" title="Return to calculator suite catalog">
          ← All Calculators
        </button>
        <div class="logo-area">
          <div class="breadcrumb">Power Electronics Suite &gt; Calculator #1</div>
          <h1>
            <span class="ti-badge">1</span> 
            CCM Boost PFC + Half-Bridge LLC Resonant Calculator
          </h1>
          <p>Continuous Conduction Mode Boost PFC + Resonant Half-Bridge LLC + AC Power Metering</p>
        </div>
      </div>
      <div class="header-actions" style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
        <button type="button" class="btn btn-outline" style="border-color: #fca5a5; color: #990000; background: #fff5f5; font-weight: 700;" onclick="openSaveModal()" title="Save current calculation to history">
          💾 Save Design
        </button>
        <button type="button" class="btn btn-outline" onclick="openHistoryModal()" title="View and load past calculations">
          📜 History <span id="historyBadge" class="badge pfc" style="margin-left: 4px; font-size: 0.70rem; padding: 1px 6px;">0</span>
        </button>
        <button type="button" class="btn btn-outline" onclick="loadExampleData()" title="Loads sample values from 1-kW reference design">
          📋 Fill Reference Example
        </button>
        <button type="button" class="btn btn-outline" onclick="clearAllInputs()" title="Clear all input fields">
          ✕ Clear Inputs
        </button>
      </div>
    </header>

  <div class="layout-grid">
    <!-- LEFT COLUMN: USER INPUTS -->
    <div class="sidebar">
      <form id="calcForm" onsubmit="event.preventDefault(); recalculate();">

        <!-- DRAFT RESTORE BANNER -->
        <div id="draftBanner" style="display: none; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 9px 12px; margin-bottom: 12px; font-size: 0.80rem; color: #166534; justify-content: space-between; align-items: center; gap: 8px;">
          <div>
            <strong>🔄 Restored Previous Session:</strong> <span id="draftSummary">54V / 1000W</span>
          </div>
          <div style="display: flex; gap: 5px;">
            <button type="button" class="btn-sm btn-load" onclick="openSaveModal()">Save</button>
            <button type="button" class="btn-sm btn-outline-sm" onclick="dismissDraft()" title="Dismiss notification">✕</button>
          </div>
        </div>

        <!-- 1. PFC ELECTRICAL PERFORMANCE SPECIFICATIONS -->
        <div class="panel">
          <div class="panel-title">
            <span>1. PFC Stage Specifications</span>
            <span class="badge pfc">CCM Boost</span>
          </div>

          <div class="form-group">
            <label class="form-label">Input AC Voltage Range <span class="unit">VAC (Min / Max)</span></label>
            <div class="input-grid-2">
              <input type="number" step="any" class="input-control" id="vac_min" placeholder="Min (e.g. 195)" oninput="onUserInput()">
              <input type="number" step="any" class="input-control" id="vac_max" placeholder="Max (e.g. 265)" oninput="onUserInput()">
            </div>
          </div>

          <div class="input-grid-2">
            <div class="form-group">
              <label class="form-label" for="f_line">Line Frequency (fLINE) <span class="unit">Hz</span></label>
              <input type="number" step="any" class="input-control" id="f_line" placeholder="e.g. 50" oninput="onUserInput()">
            </div>
            <div class="form-group">
              <label class="form-label" for="v_blk_nom">Regulated DC Bus (Vblk) <span class="unit">VDC</span></label>
              <input type="number" step="any" class="input-control" id="v_blk_nom" placeholder="e.g. 390" oninput="onUserInput()">
            </div>
          </div>

          <div class="input-grid-2">
            <div class="form-group">
              <label class="form-label" for="p_out">Full-Load Power (Pout) <span class="unit">Watts</span></label>
              <input type="number" step="any" class="input-control" id="p_out" placeholder="e.g. 1000" oninput="onUserInput()">
            </div>
            <div class="form-group">
              <label class="form-label" for="p_out_low">Low-Line Power (Plow) <span class="unit">Watts</span></label>
              <input type="number" step="any" class="input-control" id="p_out_low" placeholder="e.g. 650 (optional)" oninput="onUserInput()">
            </div>
          </div>

          <div class="input-grid-3">
            <div class="form-group">
              <label class="form-label" for="t_holdup_ms">Hold-Up <span class="unit">ms</span></label>
              <input type="number" step="any" class="input-control" id="t_holdup_ms" placeholder="e.g. 10" oninput="onUserInput()">
            </div>
            <div class="form-group">
              <label class="form-label" for="f_sw_pfc_khz">PFC fSW <span class="unit">kHz</span></label>
              <input type="number" step="any" class="input-control" id="f_sw_pfc_khz" placeholder="e.g. 120" oninput="onUserInput()">
            </div>
            <div class="form-group">
              <label class="form-label" for="eff_pfc_pct">Eff ηPFC <span class="unit">%</span></label>
              <input type="number" step="any" class="input-control" id="eff_pfc_pct" placeholder="e.g. 97.5" oninput="onUserInput()">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="pf">Target Power Factor (PF)</label>
            <input type="number" step="any" class="input-control" id="pf" placeholder="e.g. 0.95" oninput="onUserInput()">
          </div>

          <div class="calc-pill" id="loadCurrentPreview">
            ⚡ Rated Full-Load Current: <strong>Enter Vout & Pout</strong>
          </div>
        </div>

        <!-- 2. LLC DESIGN PERFORMANCE SPECIFICATIONS -->
        <div class="panel">
          <div class="panel-title">
            <span>2. LLC Resonant Specifications</span>
            <span class="badge llc">Resonant Half-Bridge</span>
          </div>

          <div class="input-grid-2">
            <div class="form-group">
              <label class="form-label" for="v_out">Output Voltage (Vout) <span class="unit">VDC</span></label>
              <input type="number" step="any" class="input-control" id="v_out" placeholder="e.g. 54" oninput="onUserInput()">
            </div>
            <div class="form-group">
              <label class="form-label" for="f_0_target_khz">Resonant Freq (f0) <span class="unit">kHz</span></label>
              <input type="number" step="any" class="input-control" id="f_0_target_khz" placeholder="e.g. 100" oninput="onUserInput()">
            </div>
          </div>

          <div class="input-grid-2">
            <div class="form-group">
              <label class="form-label" for="delta_vout_mv">Max Ripple (ΔVout) <span class="unit">mV</span></label>
              <input type="number" step="any" class="input-control" id="delta_vout_mv" placeholder="e.g. 200" oninput="onUserInput()">
            </div>
            <div class="form-group">
              <label class="form-label" for="eff_llc_pct">Eff ηLLC <span class="unit">%</span></label>
              <input type="number" step="any" class="input-control" id="eff_llc_pct" placeholder="e.g. 96.5" oninput="onUserInput()">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="rectifier_type">Secondary Rectifier Topology</label>
            <select class="input-control" id="rectifier_type" onchange="onUserInput()">
              <option value="center_tapped_sr" selected>Center-Tapped with Synchronous Rectification</option>
              <option value="full_bridge_sr">Full-Bridge with Synchronous Rectification</option>
            </select>
          </div>

          <!-- COLLAPSIBLE ADVANCED PARAMETERS -->
          <details class="advanced-box">
            <summary>
              <span>⚙️ Advanced Design Constants</span>
              <span style="font-size:0.72rem; color:var(--text-muted); font-weight:normal;">Ln, Qe, Overload, Metering</span>
            </summary>
            
            <div class="input-grid-2" style="margin-top: 8px;">
              <div class="form-group">
                <label class="form-label" for="l_n">Ln (Lm / Lr ratio)</label>
                <input type="number" step="any" class="input-control" id="l_n" placeholder="e.g. 9.0" oninput="onUserInput()">
              </div>
              <div class="form-group">
                <label class="form-label" for="q_e">Qe (Quality Factor)</label>
                <input type="number" step="any" class="input-control" id="q_e" placeholder="e.g. 0.31" oninput="onUserInput()">
              </div>
            </div>

            <div class="input-grid-2">
              <div class="form-group">
                <label class="form-label" for="k_ripple">PFC Ripple Ratio (Kripple)</label>
                <input type="number" step="any" class="input-control" id="k_ripple" placeholder="e.g. 0.30" oninput="onUserInput()">
              </div>
              <div class="form-group">
                <label class="form-label" for="v_blk_min_holdup">Min Holdup Vbus <span class="unit">VDC</span></label>
                <input type="number" step="any" class="input-control" id="v_blk_min_holdup" placeholder="e.g. 300" oninput="onUserInput()">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="overload_pct">Overload Margin <span class="unit">%</span></label>
              <input type="number" step="any" class="input-control" id="overload_pct" placeholder="e.g. 10 (110% power)" oninput="onUserInput()">
            </div>

            <div class="form-group" style="margin-top: 8px; display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: #ffffff; border-radius: 6px; border: 1px solid #e2e8f0;">
              <label for="enable_metering" style="font-size: 0.78rem; font-weight: 600; color: #334155; cursor: pointer;">
                Include AC Power Metering
              </label>
              <input type="checkbox" id="enable_metering" checked onchange="onUserInput()" style="width: 16px; height: 16px; cursor: pointer;">
            </div>
          </details>
        </div>

        <div style="display: flex; gap: 8px; margin-top: 6px;">
          <button type="button" class="btn btn-primary" style="flex: 1; padding: 10px 14px; font-size: 0.90rem; justify-content: center;" onclick="recalculate()">
            ⚡ Calculate Power Supply
          </button>
        </div>

      </form>
    </div>

    <!-- RIGHT COLUMN: RESULTS, GAIN CURVE & BOM -->
    <div class="main-content">
      <!-- Empty State when no calculation run -->
      <div id="empty-state-view" class="empty-state">
        <div class="empty-state-icon">⚡</div>
        <h3>Ready for Project Specifications</h3>
        <p>
          Enter your power supply requirements in the form on the left, then click <strong>Calculate Power Supply</strong>.
        </p>
      </div>

      <!-- Active Results Container -->
      <div id="results-view" style="display: none;">
        <!-- Live Validation Flags -->
        <div id="validation-container"></div>

        <!-- Quick Metric Cards -->
        <div class="metric-grid">
          <div class="metric-card">
            <div class="metric-title">PFC Boost Inductor</div>
            <div class="metric-value"><span id="m_l_bst">--</span> <span class="sub">uH</span></div>
            <div class="metric-formula">Min required: <strong><span id="m_l_bst_min">--</span> uH</strong> | Ipk: <span id="m_i_l_pk">--</span> A</div>
          </div>
          <div class="metric-card red">
            <div class="metric-title">PFC Bulk Capacitor</div>
            <div class="metric-value"><span id="m_c_out_pfc">--</span> <span class="sub">uF</span></div>
            <div class="metric-formula">Min required: <strong><span id="m_c_out_pfc_min">--</span> uF</strong> for holdup</div>
          </div>
          <div class="metric-card green">
            <div class="metric-title">Actual Resonant F0</div>
            <div class="metric-value"><span id="m_f0_actual">--</span> <span class="sub">kHz</span></div>
            <div class="metric-formula">Lr: <span id="m_lr">--</span>uH | Cr: <span id="m_cr">--</span>uF | Lm: <span id="m_lm">--</span>uH</div>
          </div>
          <div class="metric-card amber">
            <div class="metric-title">Transformer Turns</div>
            <div class="metric-value">n = <span id="m_n">--</span> <span class="sub">: 1</span></div>
            <div class="metric-formula">Gain range: <strong><span id="m_mg_range">--</span></strong></div>
          </div>
        </div>

        <!-- LLC Resonant Gain Plot -->
        <div class="panel">
          <div class="panel-title">
            <span>LLC Resonant Tank Gain Curve Mg(fn)</span>
            <span class="panel-title badge" id="gain-summary-badge">FHA Analysis</span>
          </div>
          <div class="chart-container">
            <svg id="gainChart" width="100%" height="auto" viewBox="0 0 740 230" style="display: block; max-width: 100%; height: auto;"></svg>
          </div>
          <div id="chartLegend" style="display: flex; font-size: 0.78rem; color: var(--text-muted); gap: 18px; flex-wrap: wrap;">
            <span style="display: flex; align-items: center; gap: 6px;"><span style="width: 14px; height: 3px; background: #2563eb; display: inline-block; border-radius: 2px;"></span> Gain Curve Mg(fn)</span>
            <span style="display: flex; align-items: center; gap: 6px;"><span style="width: 14px; height: 2px; background: #dc2626; border-top: 2px dashed #dc2626; display: inline-block;"></span> Required Mg_max (Holdup Dropout)</span>
            <span style="display: flex; align-items: center; gap: 6px;"><span style="width: 14px; height: 2px; background: #059669; border-top: 2px dashed #059669; display: inline-block;"></span> Required Mg_min (High-line Vbus)</span>
          </div>
        </div>

        <!-- Detailed Calculation Tables -->
        <div class="panel">
          <div class="tabs-header">
            <button class="tab-btn active" onclick="switchTab(event, 'tab-pfc')">⚡ PFC Stage</button>
            <button class="tab-btn" onclick="switchTab(event, 'tab-llc')">🔄 LLC Resonant Stage</button>
            <button class="tab-btn" onclick="switchTab(event, 'tab-meter')">📊 AC Power Metering</button>
            <button class="tab-btn" onclick="switchTab(event, 'tab-bom')">📋 Bill of Materials & Stress</button>
          </div>

          <!-- TAB: PFC -->
          <div id="tab-pfc" class="tab-content active">
            <div class="table-responsive">
              <table class="data-table">
                <thead><tr><th>Parameter</th><th>Calculated Value</th><th>Design Formula / Engineering Notes</th></tr></thead>
                <tbody id="pfc-tbody"></tbody>
              </table>
            </div>
          </div>

          <!-- TAB: LLC -->
          <div id="tab-llc" class="tab-content">
            <div class="table-responsive">
              <table class="data-table">
                <thead><tr><th>Parameter</th><th>Calculated Value</th><th>Design Formula / Engineering Notes</th></tr></thead>
                <tbody id="llc-tbody"></tbody>
              </table>
            </div>
          </div>

          <!-- TAB: METERING -->
          <div id="tab-meter" class="tab-content">
            <div class="table-responsive">
              <table class="data-table">
                <thead><tr><th>Parameter</th><th>Calculated Value</th><th>Design Description</th></tr></thead>
                <tbody id="meter-tbody"></tbody>
              </table>
            </div>
          </div>

          <!-- TAB: BOM -->
          <div id="tab-bom" class="tab-content">
            <div class="table-responsive">
              <table class="data-table">
                <thead><tr><th>Stage</th><th>Component</th><th>Calculated Stress</th><th>Recommended Part</th><th>Application Notes</th></tr></thead>
                <tbody id="bom-tbody"></tbody>
              </table>
            </div>
          </div>

          <div class="action-bar" style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button class="btn btn-primary" onclick="openSaveModal()" title="Save current calculation to history">💾 Save Design</button>
            <button class="btn btn-outline" onclick="exportFullReportCSV()" title="Export complete calculation report to CSV for Excel / Google Sheets">📊 Export Report (CSV)</button>
            <button class="btn btn-outline" onclick="exportWordDoc()" title="Export formatted Microsoft Word report document">📄 Export Word (.docx)</button>
            <button class="btn btn-outline" id="btnExportCSV" onclick="exportCSV()" title="Export Bill of Materials to CSV">📋 BOM (CSV)</button>
            <button class="btn btn-outline" id="btnExportReport" onclick="exportReport()" title="Download Markdown Report">📝 Markdown</button>
          </div>
        </div>
      </div>
    </div>
  </div>
  </div> <!-- Close calculator-view -->
</div> <!-- Close container -->

<!-- MODAL 1: SAVE DESIGN MODAL -->
<div id="saveModalOverlay" class="modal-overlay" onclick="if(event.target===this) closeSaveModal()">
  <div class="modal-card" style="max-width: 520px;">
    <div class="modal-header">
      <div class="modal-title">💾 Save Design to History</div>
      <button type="button" class="modal-close" onclick="closeSaveModal()">✕</button>
    </div>
    <div class="modal-body">
      <div class="form-group" style="margin-bottom: 14px;">
        <label class="form-label" for="saveDesignName" style="font-weight: 700;">Design / Project Name</label>
        <input type="text" id="saveDesignName" class="input-control" placeholder="e.g. 54V 1kW Telecom Rectifier" style="font-size: 0.95rem;">
      </div>
      <div class="form-group" style="margin-bottom: 8px;">
        <label class="form-label" for="saveDesignNotes">Project Notes / Customer / Tag <span class="unit">(Optional)</span></label>
        <textarea id="saveDesignNotes" class="input-control" rows="2" placeholder="e.g. 230VAC nominal, 10ms holdup, center-tapped SR" style="resize: vertical; font-family: inherit; font-size: 0.84rem;"></textarea>
      </div>
      <p style="font-size: 0.78rem; color: #64748b; margin-top: 10px;">
        💡 <em>This design will be saved locally in your browser history so you can recall it anytime tomorrow or next month with 0 charges.</em>
      </p>
    </div>
    <div class="modal-footer" style="justify-content: flex-end;">
      <button type="button" class="btn btn-outline" onclick="closeSaveModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="confirmSaveDesign()">💾 Save Design</button>
    </div>
  </div>
</div>

<!-- MODAL 2: HISTORY & SAVED DESIGNS MODAL -->
<div id="historyModalOverlay" class="modal-overlay" onclick="if(event.target===this) closeHistoryModal()">
  <div class="modal-card">
    <div class="modal-header">
      <div class="modal-title">
        📜 Saved Calculations & Project History
        <span id="historyModalCountBadge" class="badge pfc" style="font-size: 0.72rem; padding: 2px 7px;">0 Saved</span>
      </div>
      <button type="button" class="modal-close" onclick="closeHistoryModal()">✕</button>
    </div>
    
    <div style="padding: 12px 20px 6px 20px; background: #ffffff; border-bottom: 1px solid #f1f5f9;">
      <div style="position: relative;">
        <span style="position: absolute; left: 12px; top: 50%; transform: translateY(-50%); font-size: 0.85rem; color: #94a3b8;">🔍</span>
        <input type="text" id="historySearchInput" class="input-control" style="padding-left: 34px; font-size: 0.84rem;" placeholder="Search saved designs by name, voltage, or power..." oninput="renderHistoryList(this.value)">
      </div>
    </div>

    <div class="modal-body" id="historyListContainer" style="max-height: 52vh;">
      <!-- Populated dynamically by renderHistoryList() -->
    </div>

    <div class="modal-footer">
      <div style="display: flex; gap: 8px; flex-wrap: wrap;">
        <button type="button" class="btn-sm btn-outline-sm" onclick="exportAllHistoryCSV()" title="Download spreadsheet of all saved designs">
          📊 Export All to CSV
        </button>
        <button type="button" class="btn-sm btn-outline-sm" onclick="exportAllHistory()" title="Download backup of all saved designs as JSON">
          📥 Backup (.json)
        </button>
        <button type="button" class="btn-sm btn-outline-sm" onclick="triggerImportHistory()" title="Import saved designs from backup">
          📤 Import (.json)
        </button>
        <input type="file" id="historyFileInput" accept=".json" style="display: none;" onchange="handleImportFile(event)">
      </div>
      <div style="display: flex; gap: 8px;">
        <button type="button" class="btn-sm btn-danger-sm" onclick="clearAllHistory()" title="Delete all history">
          Clear All
        </button>
        <button type="button" class="btn btn-outline" style="padding: 6px 14px; font-size: 0.82rem;" onclick="closeHistoryModal()">
          Close
        </button>
      </div>
    </div>
  </div>
</div>

<!-- FLOATING TOAST POPUP -->
<div id="toastPopup" class="toast-popup">
  Saved to History
</div>

<script>
let currentData = null;

function updateLoadPreview() {
  const v = parseFloat(document.getElementById('v_out').value);
  const p = parseFloat(document.getElementById('p_out').value);
  const badge = document.getElementById('loadCurrentPreview');
  if (v > 0 && p > 0) {
    badge.innerHTML = `⚡ Rated Full-Load Current: <strong>${(p / v).toFixed(2)} A</strong> (Rload = ${( (v*v)/p ).toFixed(2)} Ω)`;
  } else {
    badge.innerHTML = `⚡ Rated Full-Load Current: <strong>Enter Vout & Pout</strong>`;
  }
}

function switchTab(evt, tabId) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  evt.target.classList.add('active');
  document.getElementById(tabId).classList.add('active');
}

function clearAllInputs() {
  document.getElementById('calcForm').reset();
  currentData = null;
  document.getElementById('empty-state-view').style.display = 'block';
  document.getElementById('results-view').style.display = 'none';
  updateLoadPreview();
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch (e) {}
  const banner = document.getElementById('draftBanner');
  if (banner) banner.style.display = 'none';
  showToast('Inputs cleared', 'info');
}

function loadExampleData() {
  // Populates reference design values as an optional example
  document.getElementById('vac_min').value = 195;
  document.getElementById('vac_max').value = 265;
  document.getElementById('f_line').value = 50;
  document.getElementById('v_blk_nom').value = 390;
  document.getElementById('p_out').value = 1000;
  document.getElementById('p_out_low').value = 650;
  document.getElementById('t_holdup_ms').value = 10;
  document.getElementById('f_sw_pfc_khz').value = 120;
  document.getElementById('eff_pfc_pct').value = 97.5;
  document.getElementById('pf').value = 0.95;

  document.getElementById('v_out').value = 54;
  document.getElementById('f_0_target_khz').value = 100;
  document.getElementById('delta_vout_mv').value = 200;
  document.getElementById('eff_llc_pct').value = 96.5;
  document.getElementById('rectifier_type').value = 'center_tapped_sr';

  document.getElementById('l_n').value = 9.0;
  document.getElementById('q_e').value = 0.31;
  document.getElementById('k_ripple').value = 0.30;
  document.getElementById('v_blk_min_holdup').value = 300;
  document.getElementById('overload_pct').value = 10;
  document.getElementById('enable_metering').checked = true;

  updateLoadPreview();
  autoSaveDraft();
  recalculate();
}

function onUserInput() {
  updateLoadPreview();
  autoSaveDraft();
  // Auto-calculate if main inputs are entered
  const v_out = parseFloat(document.getElementById('v_out').value);
  const p_out = parseFloat(document.getElementById('p_out').value);
  const vac_min = parseFloat(document.getElementById('vac_min').value);
  const vac_max = parseFloat(document.getElementById('vac_max').value);
  if (v_out > 0 && p_out > 0 && vac_min > 0 && vac_max > 0) {
    recalculate();
  }
}

function getFormInputs() {
  const v_out = parseFloat(document.getElementById('v_out').value);
  const p_out = parseFloat(document.getElementById('p_out').value);
  const vac_min = parseFloat(document.getElementById('vac_min').value);
  const vac_max = parseFloat(document.getElementById('vac_max').value);

  if (!v_out || !p_out || !vac_min || !vac_max) {
    return null;
  }

  const p_out_low_val = parseFloat(document.getElementById('p_out_low').value);
  const p_out_low = (!isNaN(p_out_low_val) && p_out_low_val > 0) ? p_out_low_val : 0.0;

  const f_line = parseFloat(document.getElementById('f_line').value) || 50.0;
  const v_blk_nom = parseFloat(document.getElementById('v_blk_nom').value) || 390.0;
  const t_holdup_ms = parseFloat(document.getElementById('t_holdup_ms').value) || 10.0;
  const f_sw_pfc_khz = parseFloat(document.getElementById('f_sw_pfc_khz').value) || 120.0;
  const eff_pfc_pct = parseFloat(document.getElementById('eff_pfc_pct').value) || 97.5;
  const pf = parseFloat(document.getElementById('pf').value) || 0.95;

  const f_0_target_khz = parseFloat(document.getElementById('f_0_target_khz').value) || 100.0;
  const delta_vout_mv = parseFloat(document.getElementById('delta_vout_mv').value) || 200.0;
  const eff_llc_pct = parseFloat(document.getElementById('eff_llc_pct').value) || 96.5;
  const rectifier_type = document.getElementById('rectifier_type').value || "center_tapped_sr";

  const l_n = parseFloat(document.getElementById('l_n').value) || 9.0;
  const q_e = parseFloat(document.getElementById('q_e').value) || 0.31;
  const k_ripple = parseFloat(document.getElementById('k_ripple').value) || 0.30;
  const v_blk_min_holdup = parseFloat(document.getElementById('v_blk_min_holdup').value) || 300.0;
  const overload_pct = parseFloat(document.getElementById('overload_pct').value) || 10.0;
  const enable_metering = document.getElementById('enable_metering').checked;

  return {
    v_out: v_out,
    p_out: p_out,
    p_out_low: p_out_low,
    vac_min: vac_min,
    vac_nom: (vac_min + vac_max) / 2.0,
    vac_max: vac_max,
    f_line: f_line,
    f_line_min: Math.max(45.0, f_line * 0.94),
    f_line_max: Math.min(65.0, f_line * 1.06),
    t_holdup: t_holdup_ms / 1000.0,
    overload_margin: 1.0 + (overload_pct / 100.0),

    // PFC stage
    v_blk_nom: v_blk_nom,
    f_sw_pfc: f_sw_pfc_khz * 1000.0,
    eff_pfc: eff_pfc_pct / 100.0,
    pf: pf,
    v_blk_min_holdup: v_blk_min_holdup,
    k_ripple_pfc: k_ripple,
    v_soc_min: 0.259,

    // LLC stage
    v_indc_min: v_blk_nom * 0.95,
    v_indc_nom: v_blk_nom,
    v_indc_max: v_blk_nom * 1.05,
    v_indc_holdup: v_blk_min_holdup,
    f_0_target: f_0_target_khz * 1000.0,
    rectifier_type: rectifier_type,
    l_n: l_n,
    q_e: q_e,
    eff_llc: eff_llc_pct / 100.0,
    delta_vout_pkpk: delta_vout_mv / 1000.0,

    // Metering
    enable_metering: enable_metering,
    i_meter_max: 0.0,
    v_adc_fs: 0.900,
    pga_gain: 16.0,
    r_div_upper_kohm: 1200.0,
    r_div_lower_kohm: 1.0
  };
}

function findStandardCap_uF(val_uF) {
  const standards = [
    10, 22, 33, 47, 68, 100, 120, 150, 180, 220, 270, 330, 390, 470, 560,
    680, 820, 1000, 1200, 1500, 1800, 2200, 2700, 3300, 4700, 6800, 10000
  ];
  for (const s of standards) {
    if (s >= val_uF) return s;
  }
  return Math.round(val_uF * 1.15);
}

function findStandardInductor_uH(val_uH) {
  const e12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
  const decade = Math.pow(10, Math.floor(Math.log10(Math.max(1.0, val_uH))));
  const unit = val_uH / decade;
  for (const val of e12) {
    if (val / 10.0 >= unit) {
      return Number(((val / 10.0) * decade).toFixed(1));
    }
  }
  return Number((val_uH * 1.1).toFixed(1));
}

function findStandardResistor_mohm(val_mohm) {
  const std = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 21, 22, 25, 30, 33, 40, 50, 75, 100];
  let best = std[0];
  for (const s of std) {
    if (s <= val_mohm) {
      best = s;
    } else {
      break;
    }
  }
  return best;
}

function findStandardVoltageRating(val_v, margin = 1.35) {
  const standards = [10, 16, 20, 25, 35, 50, 63, 80, 100, 120, 150, 200, 250, 400, 450, 500, 600, 650, 800, 1000];
  const required = val_v * margin;
  for (const s of standards) {
    if (s >= required) return s;
  }
  return Math.ceil(required / 50.0) * 50;
}

function generateLLCGainCurveClient(l_n = 9.0, q_e = 0.31, fn_min = 0.3, fn_max = 2.0, steps = 150) {
  const curve = [];
  const step_size = (fn_max - fn_min) / steps;
  for (let i = 0; i <= steps; i++) {
    const fn = fn_min + i * step_size;
    if (fn <= 0) continue;
    const term1 = 1.0 + (1.0 / l_n) * (1.0 - (1.0 / (fn * fn)));
    const term2 = q_e * (fn - (1.0 / fn));
    const denom_sq = term1 * term1 + term2 * term2;
    const gain = 1.0 / Math.sqrt(denom_sq);
    curve.push({
      fn: Number(fn.toFixed(3)),
      gain: Number(gain.toFixed(4))
    });
  }
  return curve;
}

function calculateDesignClient(inp) {
  const validation_flags = [];

  let p_out_rated = 1000.0;
  if (inp.p_out > 0) p_out_rated = inp.p_out;
  else if (inp.p_out_llc > 0) p_out_rated = inp.p_out_llc;
  else if (inp.p_out_high > 0) p_out_rated = inp.p_out_high;

  const overload = (inp.overload_margin > 0) ? inp.overload_margin : (inp.pfc_overload || 1.10);
  const p_pfc_peak = p_out_rated * overload;

  const vac_min = (inp.v_ac_min > 0) ? inp.v_ac_min : ((inp.vac_min > 0) ? inp.vac_min : ((inp.vac_low_min > 0) ? inp.vac_low_min : 85.0));
  const vac_max = (inp.v_ac_max > 0) ? inp.v_ac_max : ((inp.vac_max > 0) ? inp.vac_max : ((inp.vac_high_max > 0) ? inp.vac_high_max : 265.0));
  let vac_high_min = 180.0;
  if (vac_max <= 150.0 || vac_min >= 150.0) {
    vac_high_min = vac_min;
  } else {
    vac_high_min = Math.min(vac_max, Math.max(inp.vac_high_min || 180.0, 180.0));
  }

  const f_line_val = inp.f_line > 0 ? inp.f_line : 50.0;
  const f_line_min_val = inp.f_line_min > 0 ? inp.f_line_min : 47.0;

  const p_low = (inp.p_out_low > 0) ? inp.p_out_low : p_out_rated;
  const p_low_peak = p_low * overload;

  const i_out_pfc_max = p_pfc_peak / inp.v_blk_nom;
  const i_in_rms_high = p_pfc_peak / (vac_high_min * inp.eff_pfc * inp.pf);
  const i_in_rms_low = p_low_peak / (vac_min * inp.eff_pfc * inp.pf);
  const i_in_rms_max = Math.max(i_in_rms_high, i_in_rms_low);

  const i_in_pk_max = Math.SQRT2 * i_in_rms_max;
  const i_in_avg_max = (2.0 / Math.PI) * i_in_pk_max;
  const delta_i_ripple_max = inp.k_ripple_pfc * i_in_pk_max;

  const v_in_pk_low = Math.SQRT2 * vac_min;
  const d_max = (inp.v_blk_nom - v_in_pk_low) / inp.v_blk_nom;
  const d_ripple_factor = d_max >= 0.5 ? 0.25 : (d_max * (1.0 - d_max));
  const l_bst_min = (inp.v_blk_nom * d_ripple_factor) / (inp.f_sw_pfc * delta_i_ripple_max);
  const l_bst_rec = findStandardInductor_uH(l_bst_min * 1e6);

  const i_l_pk_max = i_in_pk_max + (delta_i_ripple_max / 2.0);

  const factor_high = Math.max(0.0, 2.0 - (16.0 * Math.SQRT2 * vac_high_min) / (3.0 * Math.PI * inp.v_blk_nom));
  const i_ds_rms_high = (p_pfc_peak / (Math.SQRT2 * vac_high_min)) * Math.sqrt(factor_high);
  let i_ds_rms = i_ds_rms_high;
  let i_ds_rms_low = 0.0;
  if (vac_min < vac_high_min) {
    const factor_low = Math.max(0.0, 2.0 - (16.0 * Math.SQRT2 * vac_min) / (3.0 * Math.PI * inp.v_blk_nom));
    i_ds_rms_low = (p_low_peak / (Math.SQRT2 * vac_min)) * Math.sqrt(factor_low);
    i_ds_rms = Math.max(i_ds_rms_high, i_ds_rms_low);
  }

  const v_holdup_min = Math.min(inp.v_blk_min_holdup, inp.v_blk_nom * 0.90);
  const c_out_holdup = (2.0 * p_out_rated * inp.t_holdup) / (inp.v_blk_nom * inp.v_blk_nom - v_holdup_min * v_holdup_min);
  const delta_v_2f_pk = inp.v_blk_nom * 0.02;
  const c_out_ripple = (p_out_rated / inp.v_blk_nom) / (2.0 * Math.PI * (2.0 * f_line_val) * delta_v_2f_pk);
  const c_out_dynamic = (i_out_pfc_max * 0.5) / (2.0 * Math.PI * 15.0 * (inp.v_blk_nom * 0.077));

  const c_out_pfc_min = Math.max(c_out_holdup, c_out_ripple, c_out_dynamic);
  const c_out_pfc_rec = findStandardCap_uF(c_out_pfc_min * 1e6);
  const chosen_cap_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_pfc_rec;
  const t_holdup_actual_s = (chosen_cap_uF * 1e-6 * (inp.v_blk_nom * inp.v_blk_nom - v_holdup_min * v_holdup_min)) / (2.0 * p_out_rated);
  const holdup_pass = chosen_cap_uF >= (c_out_pfc_min * 1e6);

  if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < (c_out_pfc_min * 1e6)) {
    validation_flags.push({
      type: "warning",
      title: "Bulk Capacitor Under-Sized",
      message: `Chosen bulk capacitance (${inp.c_out_chosen_uF.toFixed(0)} µF) is less than required minimum (${(c_out_pfc_min*1e6).toFixed(1)} µF) for ${(inp.t_holdup*1000).toFixed(0)} ms holdup.`
    });
  }

  const v_ripple_2f = p_out_rated / (2.0 * Math.PI * (2.0 * f_line_val) * inp.v_blk_nom * (chosen_cap_uF * 1e-6));
  const v_ripple_2f_worst = p_out_rated / (2.0 * Math.PI * (2.0 * f_line_min_val) * inp.v_blk_nom * (chosen_cap_uF * 1e-6));

  const v_blk_max_reg = inp.v_blk_nom * (1.0 + (inp.pfc_line_reg_pct / 100.0));
  const v_blk_min_reg = inp.v_blk_nom * (1.0 - (inp.pfc_line_reg_pct / 100.0));

  const r_sense_max = inp.v_soc_min / (1.10 * i_l_pk_max);
  const r_sense_rec = findStandardResistor_mohm(r_sense_max * 1000.0);

  const v_bridge_min = Math.max(600.0, vac_max * Math.SQRT2 * 1.5);
  const i_bridge_min = i_in_avg_max;
  const v_diode_min = inp.v_blk_nom * 1.20;
  const i_diode_avg_min = i_out_pfc_max;
  const mosfet_vds_min = Math.max(600.0, inp.v_blk_nom * inp.margin_v_pri);

  const i_diode_rms_high = i_in_rms_high * Math.sqrt(Math.max(0.0, (8.0 * Math.SQRT2 * vac_high_min) / (3.0 * Math.PI * inp.v_blk_nom)));
  let i_diode_rms = i_diode_rms_high;
  if (vac_min < vac_high_min) {
    const i_diode_rms_low = i_in_rms_low * Math.sqrt(Math.max(0.0, (8.0 * Math.SQRT2 * vac_min) / (3.0 * Math.PI * inp.v_blk_nom)));
    i_diode_rms = Math.max(i_diode_rms_high, i_diode_rms_low);
  }
  const i_cbulk_rms = Math.sqrt(Math.max(0.0, i_diode_rms * i_diode_rms - i_out_pfc_max * i_out_pfc_max));

  const pfc_results = {
    p_in_max: p_pfc_peak / inp.eff_pfc,
    p_pfc_peak: p_pfc_peak,
    i_out_pfc_max: i_out_pfc_max,
    i_in_rms_max: i_in_rms_max,
    i_in_rms_low: i_in_rms_low,
    i_in_pk_max: i_in_pk_max,
    i_in_avg_max: i_in_avg_max,
    delta_i_ripple_max: delta_i_ripple_max,
    d_max: d_max,
    l_bst_min_uH: l_bst_min * 1e6,
    l_bst_recommended_uH: l_bst_rec,
    i_l_pk_max: i_l_pk_max,
    i_ds_rms: i_ds_rms,
    i_ds_rms_high: i_ds_rms_high,
    i_ds_rms_low: i_ds_rms_low,
    i_cbulk_rms: i_cbulk_rms,
    c_out_holdup_uF: c_out_holdup * 1e6,
    c_out_ripple_uF: c_out_ripple * 1e6,
    c_out_dynamic_uF: c_out_dynamic * 1e6,
    c_out_pfc_min_uF: c_out_pfc_min * 1e6,
    c_out_pfc_recommended_uF: c_out_pfc_rec,
    c_out_chosen_uF: chosen_cap_uF,
    t_holdup_actual_ms: t_holdup_actual_s * 1000.0,
    holdup_pass: holdup_pass,
    v_ripple_2f_pkpk: v_ripple_2f * 2.0,
    v_ripple_2f_worst_pkpk: v_ripple_2f_worst * 2.0,
    v_blk_max_reg: v_blk_max_reg,
    v_blk_min_reg: v_blk_min_reg,
    r_sense_max_mohm: r_sense_max * 1000.0,
    r_sense_recommended_mohm: r_sense_rec,
    v_bridge_min: v_bridge_min,
    i_bridge_min: i_bridge_min,
    v_diode_min: v_diode_min,
    i_diode_avg_min: i_diode_avg_min,
    mosfet_vds_min: mosfet_vds_min
  };

  // 3. LLC Stage
  const v_f = (inp.rectifier_type && inp.rectifier_type.includes("diode")) ? 0.5 : 0.0;
  const v_out_eff = inp.v_out + v_f;

  const n_calc = (inp.v_blk_nom / 2.0) / v_out_eff;
  const n = (inp.n_override > 0) ? inp.n_override : Number(n_calc.toFixed(1));

  const v_indc_nom = inp.v_indc_nom > 0 ? inp.v_indc_nom : inp.v_blk_nom;
  const v_indc_min = inp.v_indc_min > 0 ? inp.v_indc_min : (v_indc_nom * (310.0 / 390.0));
  const v_indc_max = inp.v_indc_max > 0 ? inp.v_indc_max : (v_indc_nom * (410.0 / 390.0));
  const v_holdup_dc = inp.v_indc_holdup > 0 ? inp.v_indc_holdup : (inp.v_blk_min_holdup > 0 ? inp.v_blk_min_holdup : (v_indc_nom * (300.0 / 390.0)));

  const v_out_eff_min = (inp.v_out_min > 0 ? inp.v_out_min : (inp.v_out * (1.0 - (inp.llc_line_reg_pct / 100.0)))) + v_f;
  const v_out_eff_max = (inp.v_out_max > 0 ? inp.v_out_max : (inp.v_out * (1.0 + (inp.llc_line_reg_pct / 100.0)))) + v_f;

  const mg_min = inp.v_out_min > 0 ? n * (v_out_eff_min / (v_indc_max / 2.0)) : n * (v_out_eff / (v_indc_max / 2.0));
  const mg_max = inp.v_out_max > 0 ? n * (v_out_eff_max / (v_holdup_dc / 2.0)) : n * (v_out_eff / (v_holdup_dc / 2.0));
  const mg_normal_min = n * (v_out_eff / (v_indc_min / 2.0));

  const i_out_llc = p_out_rated / inp.v_out;
  const r_load = inp.v_out / i_out_llc;
  const r_e = (8.0 * (n * n) / (Math.PI * Math.PI)) * r_load;

  const c_r_calc = 1.0 / (2.0 * Math.PI * inp.q_e * inp.f_0_target * r_e);
  const c_r = (inp.c_r_selected > 0) ? inp.c_r_selected : c_r_calc;

  const l_r_calc = 1.0 / (Math.pow(2.0 * Math.PI * inp.f_0_target, 2) * c_r);
  const l_r = (inp.l_r_selected > 0) ? inp.l_r_selected : l_r_calc;

  const l_m_calc = inp.l_n * l_r;
  const l_m = (inp.l_m_selected > 0) ? inp.l_m_selected : l_m_calc;

  const f_0_actual = 1.0 / (2.0 * Math.PI * Math.sqrt(l_r * c_r));
  const l_n_actual = l_m / l_r;
  const z_0 = Math.sqrt(l_r / c_r);
  const q_e_actual = z_0 / r_e;

  const test_curve = generateLLCGainCurveClient(l_n_actual, q_e_actual);
  let peak_attainable_gain = 0;
  for (const pt of test_curve) {
    if (pt.gain > peak_attainable_gain) peak_attainable_gain = pt.gain;
  }

  if (peak_attainable_gain < (mg_max - 0.01)) {
    validation_flags.push({
      type: "danger",
      title: "Peak Resonant Gain Insufficient",
      message: `Attainable peak gain is ${peak_attainable_gain.toFixed(3)}, which is below required Mg_max (${mg_max.toFixed(3)}). The LLC converter cannot maintain output regulation at holdup dropout (${v_holdup_dc.toFixed(0)} V). Increase Ln or reduce Qe.`
    });
  }

  let f_min_calc = 35000.0;
  if (inp.f_sw_min > 0) {
    f_min_calc = inp.f_sw_min;
  } else {
    const sub_res_pts = test_curve.filter(pt => pt.fn < 1.0);
    let peak_pt = { fn: 0.45, gain: 1.3 };
    if (sub_res_pts.length > 0) {
      peak_pt = sub_res_pts.reduce((prev, curr) => curr.gain > prev.gain ? curr : prev);
    }
    const valid_pts = sub_res_pts.filter(pt => pt.gain >= mg_max && pt.fn >= peak_pt.fn);
    let fn_found = peak_pt.fn;
    if (valid_pts.length > 0) {
      fn_found = Math.max(...valid_pts.map(p => p.fn));
    }
    f_min_calc = Math.max(35000.0, fn_found * f_0_actual);
  }

  if (f_min_calc < 35000.0) {
    validation_flags.push({
      type: "warning",
      title: "fsw(min) Below Minimum Operating Limit",
      message: `Operating fsw(min) (${(f_min_calc/1000).toFixed(1)} kHz) is below the recommended minimum frequency clamp (35 kHz).`
    });
  }

  const i_pri_rms = (Math.PI / (2.0 * Math.SQRT2)) * ((i_out_llc * overload) / n);
  const i_m_rms = (Math.SQRT2 * n * v_out_eff) / (Math.PI * Math.PI * f_min_calc * l_m);
  const i_r_rms = Math.sqrt(i_pri_rms * i_pri_rms + i_m_rms * i_m_rms);

  const i_sec_rms = n * i_pri_rms;
  let i_ws_rms, i_savg, v_ds_sec_min;
  if (inp.rectifier_type && inp.rectifier_type.includes("full_bridge")) {
    i_ws_rms = i_sec_rms;
    i_savg = (Math.SQRT2 * i_sec_rms) / Math.PI;
    v_ds_sec_min = inp.margin_v_sec * v_out_eff;
  } else {
    i_ws_rms = i_sec_rms / Math.SQRT2;
    i_savg = (Math.SQRT2 * i_sec_rms) / Math.PI;
    v_ds_sec_min = inp.margin_v_sec * (2.0 * v_out_eff);
  }

  const v_lr_ac = 2.0 * Math.PI * f_min_calc * l_r * i_r_rms;
  const v_cr_ac = i_r_rms / (2.0 * Math.PI * f_min_calc * c_r);
  const v_cr_pk = (v_indc_max / 2.0) + Math.SQRT2 * v_cr_ac;
  const v_cr_valley = (v_indc_max / 2.0) - Math.SQRT2 * v_cr_ac;
  const v_cr_rms = Math.sqrt(Math.pow(v_indc_max / 2.0, 2) + Math.pow(v_cr_ac, 2));

  const v_ds_pri_min = Math.max(600.0, inp.margin_v_pri * v_indc_max);
  const i_d_pri_min = inp.margin_i * i_r_rms;
  const i_d_sec_min = i_savg;

  const i_rect_pk = (Math.PI / 2.0) * i_out_llc;
  const i_rect_rms = (Math.PI / (2.0 * Math.SQRT2)) * i_out_llc;
  const i_cout_rms = Math.sqrt(Math.max(0.0, i_rect_rms * i_rect_rms - i_out_llc * i_out_llc));
  const delta_vout_pkpk = inp.delta_vout_pkpk > 0 ? inp.delta_vout_pkpk : Number((inp.v_out * 0.005).toFixed(3));
  const esr_max = delta_vout_pkpk / i_rect_pk;

  const v_start_actual = inp.v_blk_start > 0 ? inp.v_blk_start : (inp.v_blk_nom * (360.0 / 390.0));
  const k_blk = v_start_actual / inp.v_blk_th;
  const r_blk_total = Math.pow(inp.v_blk_nom, 2) / inp.p_blk_sns;
  const r_blk_lower = r_blk_total / k_blk;
  const r_blk_upper = r_blk_total - r_blk_lower;

  const eff_llc_val = inp.eff_llc > 0 ? inp.eff_llc : inp.eff_isns;
  const v_isns_fl = inp.v_ocp1 / 1.416667;
  const k_isns = v_isns_fl / (p_out_rated / (eff_llc_val * inp.v_blk_nom));
  const r_isns = (k_isns * c_r) / inp.c_isns;

  const llc_results = {
    rectifier_type: inp.rectifier_type,
    n_calc: n_calc,
    n: n,
    mg_min: mg_min,
    mg_normal_min: mg_normal_min,
    mg_max: mg_max,
    peak_attainable_gain: peak_attainable_gain,
    f_sw_min_kHz: f_min_calc / 1000.0,
    f_sw_min_pass: f_min_calc >= 35000.0,
    v_out_min_reg: inp.v_out * (1.0 - (inp.llc_line_reg_pct / 100.0)),
    v_out_max_reg: inp.v_out * (1.0 + (inp.llc_line_reg_pct / 100.0)),
    i_out_llc: i_out_llc,
    r_load: r_load,
    r_e: r_e,
    c_r_calc_uF: c_r_calc * 1e6,
    c_r_selected_uF: c_r * 1e6,
    l_r_calc_uH: l_r_calc * 1e6,
    l_r_selected_uH: l_r * 1e6,
    l_m_calc_uH: l_m_calc * 1e6,
    l_m_selected_uH: l_m * 1e6,
    f_0_actual_kHz: f_0_actual / 1000.0,
    q_e_actual: q_e_actual,
    l_n_actual: l_n_actual,
    z_0: z_0,
    i_pri_rms: i_pri_rms,
    i_m_rms: i_m_rms,
    i_r_rms: i_r_rms,
    i_sec_rms: i_sec_rms,
    i_ws_rms: i_ws_rms,
    i_savg: i_savg,
    v_lr_ac: v_lr_ac,
    v_cr_ac: v_cr_ac,
    v_cr_pk: v_cr_pk,
    v_cr_valley: v_cr_valley,
    v_cr_rms: v_cr_rms,
    v_ds_pri_min: v_ds_pri_min,
    i_d_pri_min: i_d_pri_min,
    v_ds_sec_min: v_ds_sec_min,
    i_d_sec_min: i_d_sec_min,
    i_rect_pk: i_rect_pk,
    i_cout_rms: i_cout_rms,
    esr_max_mohm: esr_max * 1000.0,
    cout_derating_v: inp.cout_derating_v > 0 ? inp.cout_derating_v : findStandardVoltageRating(inp.v_out, 1.35),
    c_sec_voltage_rating: inp.cout_derating_v > 0 ? inp.cout_derating_v : findStandardVoltageRating(inp.v_out, 1.35),
    k_blk: k_blk,
    v_start_actual_V: v_start_actual,
    r_blk_total_Mohm: r_blk_total / 1e6,
    r_blk_lower_kohm: r_blk_lower / 1e3,
    r_blk_upper_Mohm: r_blk_upper / 1e6,
    v_isns_fl: v_isns_fl,
    k_isns: k_isns,
    r_isns: r_isns,
    r_isns_ohm: r_isns
  };

  // 4. Metering
  let meter_results = { enabled: false };
  if (inp.enable_metering) {
    const i_meter = inp.i_meter_max > 0 ? inp.i_meter_max : Math.max(1.0, Number((i_in_rms_max * 1.05).toFixed(1)));
    const v_shunt_pk_max = inp.v_adc_fs / inp.pga_gain;
    const i_meter_pk = Math.SQRT2 * i_meter;
    const r_shunt = v_shunt_pk_max / i_meter_pk;
    const r_shunt_rec = findStandardResistor_mohm(r_shunt * 1000.0);
    const p_shunt = (i_meter * i_meter) * (r_shunt_rec / 1000.0);

    const r_up = inp.r_div_upper_kohm;
    const r_low = inp.r_div_lower_kohm;
    const div_ratio = r_low / (r_up + r_low);
    const v_meter_max = inp.v_meter_max > 0 ? inp.v_meter_max : vac_max;
    const v_adc_pk_meas = Math.SQRT2 * v_meter_max * div_ratio;

    meter_results = {
      enabled: true,
      i_meter_max: i_meter,
      r_shunt_calc_mohm: r_shunt * 1000.0,
      r_shunt_recommended_mohm: r_shunt_rec,
      p_shunt_W: p_shunt,
      v_adc_fs_mV: inp.v_adc_fs * 1000.0,
      pga_gain: inp.pga_gain,
      v_adc_pk_meas_mV: v_adc_pk_meas * 1000.0,
      v_adc_max_in_mV: v_adc_pk_meas * 1000.0,
      div_ratio: div_ratio,
      voltage_divider_ratio: (r_up + r_low) / r_low,
      r_shunt_footprint: "2512 package, low TCR metal alloy"
    };
  }

  // 5. BOM Generation
  const rec_bridge_v = Math.max(600.0, Math.ceil(v_bridge_min / 100.0) * 100);
  const rec_bridge_i = Math.ceil(i_in_avg_max * 2.0);
  const rec_pfc_mos_v = Math.max(600.0, Math.ceil(mosfet_vds_min / 50.0) * 50);
  const rec_bst_diode_v = Math.ceil(v_diode_min / 50.0) * 50;
  const rec_bst_diode_i = Math.ceil(i_out_pfc_max * 2.0);
  const rec_cout_v = Math.ceil((inp.v_blk_nom * 1.15) / 50.0) * 50;
  const rec_cr_v = Math.max(600.0, Math.ceil((v_cr_pk * 1.3) / 50.0) * 50);
  const rec_pri_mos_v = Math.max(600.0, Math.ceil(v_ds_pri_min / 50.0) * 50);
  const rec_sec_mos_v = findStandardVoltageRating(v_ds_sec_min, 1.15);
  const rec_sec_cout_v = inp.cout_derating_v > 0 ? inp.cout_derating_v : findStandardVoltageRating(inp.v_out, 1.35);

  const bom = [
    {
      stage: "PFC",
      component: "Bridge Rectifier (BR1)",
      calculated_stress: `V_rrm >= ${v_bridge_min.toFixed(0)}V, I_avg = ${i_in_avg_max.toFixed(2)}A`,
      recommended_part: `Bridge Rectifier (V_rrm >= ${rec_bridge_v.toFixed(0)}V, I_f >= ${rec_bridge_i}A)`,
      notes: "Handles peak inrush and rectified AC line current with safety margin"
    },
    {
      stage: "PFC",
      component: "Boost Inductor (L_bst)",
      calculated_stress: `L >= ${(l_bst_min*1e6).toFixed(1)} uH, I_pk = ${i_l_pk_max.toFixed(2)}A`,
      recommended_part: `Sendust / High-Flux Toroid ${l_bst_rec.toFixed(0)} uH (Sat >= ${Math.ceil(i_l_pk_max*1.2)}A)`,
      notes: `Low core loss at ${(inp.f_sw_pfc/1000).toFixed(0)} kHz CCM with high saturation margin`
    },
    {
      stage: "PFC",
      component: "PFC MOSFET (Q_pfc)",
      calculated_stress: `V_ds >= ${mosfet_vds_min.toFixed(0)}V, I_rms = ${i_ds_rms.toFixed(2)}A`,
      recommended_part: `Power MOSFET (Vds >= ${rec_pfc_mos_v.toFixed(0)}V, low Rdson)`,
      notes: "Low Rdson and low Coss for high-efficiency hard-switched boost PFC"
    },
    {
      stage: "PFC",
      component: "Boost Diode (D_bst)",
      calculated_stress: `V_r >= ${v_diode_min.toFixed(0)}V, I_avg = ${i_out_pfc_max.toFixed(2)}A`,
      recommended_part: `SiC Schottky (V_r >= ${rec_bst_diode_v.toFixed(0)}V, I_f >= ${rec_bst_diode_i}A)`,
      notes: "Zero reverse recovery SiC Schottky eliminates MOSFET turn-on switching losses"
    },
    {
      stage: "PFC",
      component: "Bulk Output Capacitor (C_out)",
      calculated_stress: `C >= ${(c_out_pfc_min*1e6).toFixed(1)} uF, V_dc >= ${rec_cout_v.toFixed(0)}V, I_ripple_rms = ${i_cbulk_rms.toFixed(2)}A`,
      recommended_part: `${c_out_pfc_rec.toFixed(0)} uF / ${rec_cout_v.toFixed(0)}V Aluminum Electrolytic` + (inp.c_out_chosen_uF > 0 ? ` (Chosen: ${chosen_cap_uF.toFixed(0)} uF)` : ""),
      notes: `Sized to maintain ${(inp.t_holdup*1000).toFixed(0)} ms holdup down to ${v_holdup_min.toFixed(0)} Vdc and absorb 2x line ripple`
    },
    {
      stage: "PFC",
      component: "Current Sense Resistor (R_sense)",
      calculated_stress: `R <= ${(r_sense_max*1000).toFixed(1)} mOhm, P = ${((i_ds_rms*i_ds_rms)*(r_sense_rec/1000)).toFixed(2)}W`,
      recommended_part: `${r_sense_rec.toFixed(0)} mOhm, 2W-3W non-inductive resistor`,
      notes: "Non-inductive precision shunt sized for controller soft overcurrent threshold"
    },
    {
      stage: "LLC",
      component: "Resonant Inductor (L_r)",
      calculated_stress: `L_r = ${(l_r*1e6).toFixed(1)} uH, I_rms = ${i_r_rms.toFixed(2)}A, V_ac = ${v_lr_ac.toFixed(1)}V`,
      recommended_part: `${(l_r*1e6).toFixed(1)} uH ferrite core (Litz wire rated >= ${Math.ceil(i_r_rms*1.2)}A)`,
      notes: "Low-loss gapped ferrite core with Litz wire for high resonant AC current"
    },
    {
      stage: "LLC",
      component: "Resonant Capacitor (C_r)",
      calculated_stress: `C_r = ${(c_r*1e6).toFixed(3)} uF, I_rms = ${i_r_rms.toFixed(2)}A, V_pk = ${v_cr_pk.toFixed(1)}V (V_ac = ${v_cr_ac.toFixed(1)}V)`,
      recommended_part: `${(c_r*1e6).toFixed(3)} uF / ${rec_cr_v.toFixed(0)}V Polypropylene (MKP/FKP) low-loss film`,
      notes: "High dv/dt polypropylene film capacitor with ultra-low dissipation factor"
    },
    {
      stage: "LLC",
      component: "Transformer (T1)",
      calculated_stress: `Turns ratio n = ${n.toFixed(1)}:1, L_m = ${(l_m*1e6).toFixed(0)} uH, P = ${p_out_rated.toFixed(0)}W`,
      recommended_part: `Ferrite Core (e.g. PQ35/35, ETD44, or planar sized for ${p_out_rated.toFixed(0)}W)`,
      notes: `Reinforced isolation, secondary configured as ${(inp.rectifier_type||'').replace(/_/g, ' ')}`
    },
    {
      stage: "LLC",
      component: "Primary MOSFETs (Half-Bridge)",
      calculated_stress: `V_ds >= ${v_ds_pri_min.toFixed(0)}V, I_d >= ${i_d_pri_min.toFixed(2)}A`,
      recommended_part: `Half-Bridge MOSFETs (Vds >= ${rec_pri_mos_v.toFixed(0)}V, fast body diode)`,
      notes: "Fast intrinsic body diode and low Coss for zero-voltage switching (ZVS)"
    },
    {
      stage: "LLC",
      component: "Secondary SR MOSFETs",
      calculated_stress: `V_ds >= ${v_ds_sec_min.toFixed(1)}V, I_d >= ${i_d_sec_min.toFixed(2)}A`,
      recommended_part: `Synchronous Rectifiers (Vds >= ${rec_sec_mos_v.toFixed(0)}V, low Rdson)`,
      notes: "Ultra-low Rdson synchronous rectifiers for minimum conduction loss"
    },
    {
      stage: "LLC",
      component: "LLC Output Capacitors",
      calculated_stress: `I_ripple_rms = ${i_cout_rms.toFixed(2)}A, ESR <= ${(esr_max*1000).toFixed(2)} mOhm`,
      recommended_part: `Low-ESR Solid Polymer or Electrolytic bank (V_dc >= ${rec_sec_cout_v.toFixed(0)}V)`,
      notes: `Low-ESR capacitor bank sized for ${i_cout_rms.toFixed(2)}A RMS high-frequency resonant ripple`
    },
    {
      stage: "LLC",
      component: "BLK Pin Resistor Network",
      calculated_stress: `Upper = ${(r_blk_upper/1e6).toFixed(2)} MOhm, Lower = ${(r_blk_lower/1e3).toFixed(1)} kOhm`,
      recommended_part: `Upper: ${(r_blk_upper/1e6).toFixed(2)} MOhm, Lower: ${(r_blk_lower/1e3).toFixed(1)} kOhm`,
      notes: `High-impedance divider setting ${v_start_actual.toFixed(0)}V brown-in startup with low quiescent loss`
    },
    {
      stage: "LLC",
      component: "ISNS Sense Resistor (R_isns)",
      calculated_stress: `R = ${r_isns.toFixed(1)} Ohm with C_isns = ${(inp.c_isns*1e12).toFixed(0)} pF`,
      recommended_part: `${Math.round(r_isns)} Ohm, 1% precision resistor`,
      notes: "Precision capacitive-divider shunt setting average overcurrent and power boost limits"
    },
    {
      stage: "LLC",
      component: "Auxiliary Bias Supply",
      calculated_stress: "Vin = 100V - 450V DC, P_bias ~= 15W - 20W",
      recommended_part: "Isolated Flyback Auxiliary Converter (Multi-output: 12V/15V bias)",
      notes: "Powers PFC, LLC, and SR controllers before and during main power stage operation"
    }
  ];

  if (inp.enable_metering) {
    bom.push({
      stage: "Meter",
      component: "AC Current Shunt (R_shunt)",
      calculated_stress: `R = ${meter_results.r_shunt_calc_mohm.toFixed(2)} mOhm, P = ${meter_results.p_shunt_W.toFixed(2)}W`,
      recommended_part: `${meter_results.r_shunt_recommended_mohm.toFixed(0)} mOhm, 2W-3W, 2512 package`,
      notes: "Ultra-low TCR metal alloy shunt directly interfacing differential ADC inputs"
    });
  }

  const gain_curve = generateLLCGainCurveClient(l_n_actual, q_e_actual);

  return {
    inputs: inp,
    validation_flags: validation_flags,
    PFC: pfc_results,
    LLC: llc_results,
    Meter: meter_results,
    BOM: bom,
    gain_curve: gain_curve
  };
}

async function recalculate() {
  const payload = getFormInputs();
  if (!payload) {
    document.getElementById('empty-state-view').style.display = 'block';
    document.getElementById('results-view').style.display = 'none';
    return;
  }

  let data = null;
  try {
    const res = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      data = await res.json();
    }
  } catch (err) {
    // Backend API not reachable (running statically on GitHub Pages / Netlify / file://)
  }

  if (!data) {
    data = calculateDesignClient(payload);
  }

  currentData = data;
  document.getElementById('empty-state-view').style.display = 'none';
  document.getElementById('results-view').style.display = 'block';
  renderResults(data);
  renderGainChart(data.gain_curve, data.LLC.mg_min, data.LLC.mg_max);
  if (window.innerWidth <= 1024) {
    const resultsEl = document.getElementById('results-view');
    if (resultsEl) {
      resultsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

function renderResults(data) {
  const pfc = data.PFC;
  const llc = data.LLC;
  const meter = data.Meter;
  const bom = data.BOM;
  const flags = data.validation_flags || [];

  // Validation Advisories
  const flagContainer = document.getElementById('validation-container');
  if (flags.length === 0) {
    flagContainer.innerHTML = `
      <div class="validation-card ok">
        <span>✅</span>
        <div><strong>Design Optimized:</strong> Resonant tank peak gain (${llc.peak_attainable_gain.toFixed(3)}) exceeds required Mg_max (${llc.mg_max.toFixed(3)}). Holdup and ZVS operating margins satisfied.</div>
      </div>
    `;
  } else {
    flagContainer.innerHTML = flags.map(f => `
      <div class="validation-card ${f.type}">
        <span>${f.type === 'danger' ? '⚠️' : '⚡'}</span>
        <div><strong>${f.title}:</strong> ${f.message}</div>
      </div>
    `).join('');
  }

  // Header metric cards
  document.getElementById('m_l_bst').textContent = pfc.l_bst_recommended_uH.toFixed(0);
  document.getElementById('m_l_bst_min').textContent = pfc.l_bst_min_uH.toFixed(1);
  document.getElementById('m_i_l_pk').textContent = pfc.i_l_pk_max.toFixed(2);
  document.getElementById('m_c_out_pfc').textContent = pfc.c_out_chosen_uF.toFixed(0);
  document.getElementById('m_c_out_pfc_min').textContent = pfc.c_out_pfc_min_uF.toFixed(1);
  document.getElementById('m_f0_actual').textContent = llc.f_0_actual_kHz.toFixed(1);
  document.getElementById('m_lr').textContent = llc.l_r_selected_uH.toFixed(1);
  document.getElementById('m_cr').textContent = llc.c_r_selected_uF.toFixed(3);
  document.getElementById('m_lm').textContent = llc.l_m_selected_uH.toFixed(0);
  document.getElementById('m_n').textContent = llc.n.toFixed(2);
  document.getElementById('m_mg_range').textContent = `${llc.mg_min.toFixed(2)} - ${llc.mg_max.toFixed(2)}`;

  // PFC Table
  document.getElementById('pfc-tbody').innerHTML = `
    <tr><td>Max Output Current Iout(max)</td><td><span class="code-tag">${pfc.i_out_pfc_max.toFixed(2)} A</span></td><td>Rated peak output current on ${data.inputs.v_blk_nom}V DC bus (P_out / V_bus)</td></tr>
    <tr><td>Max Input RMS Current (Iin_rms)</td><td><span class="code-tag">${pfc.i_in_rms_max.toFixed(2)} A</span></td><td>Worst-case RMS line current evaluated across input voltage range (eff=${(data.inputs.eff_pfc*100).toFixed(1)}%, PF=${data.inputs.pf})</td></tr>
    <tr><td>Low-Line Derated RMS Current</td><td><span class="code-tag">${pfc.i_in_rms_low.toFixed(2)} A</span></td><td>At low line ${data.inputs.vac_min} VAC with ${data.inputs.p_out_low > 0 ? data.inputs.p_out_low + 'W derated' : 'full ' + data.inputs.p_out + 'W'} power</td></tr>
    <tr><td>Input Peak Current (Iin_pk)</td><td><span class="code-tag">${pfc.i_in_pk_max.toFixed(2)} A</span></td><td>Sinusoidal peak AC line current (sqrt(2) * Iin_rms)</td></tr>
    <tr><td>Input Average Current (Iin_avg)</td><td><span class="code-tag">${pfc.i_in_avg_max.toFixed(2)} A</span></td><td>Rectified sine average current for Bridge Rectifier sizing (2/pi * Iin_pk)</td></tr>
    <tr><td>Inductor Ripple Current (ΔIL)</td><td><span class="code-tag">${pfc.delta_i_ripple_max.toFixed(2)} A</span></td><td>High-frequency ripple current (${(data.inputs.k_ripple_pfc*100).toFixed(0)}% of peak AC current)</td></tr>
    <tr><td>Maximum Duty Cycle (Dmax)</td><td><span class="code-tag">${pfc.d_max.toFixed(3)}</span></td><td>Maximum boost duty cycle at lowest peak AC input (Vin_pk = sqrt(2) * ${data.inputs.vac_min} VAC)</td></tr>
    <tr><td>Minimum Boost Inductance (L_bst)</td><td><span class="code-tag">${pfc.l_bst_min_uH.toFixed(1)} uH</span></td><td>Sized for CCM operation at ${data.inputs.f_sw_pfc/1000} kHz (Recommended standard: <strong>${pfc.l_bst_recommended_uH} uH</strong>)</td></tr>
    <tr><td>Peak Inductor Current (IL_pk)</td><td><span class="code-tag">${pfc.i_l_pk_max.toFixed(2)} A</span></td><td>Core saturation threshold (I_pk + ΔIL / 2)</td></tr>
    <tr><td>MOSFET Conduction RMS Current</td><td><span class="code-tag">${pfc.i_ds_rms.toFixed(2)} A</span></td><td>Boost switch conduction heating stress across AC cycle</td></tr>
    <tr><td>Minimum Bulk Capacitance (Cout_min)</td><td><span class="code-tag">${pfc.c_out_pfc_min_uF.toFixed(1)} uF</span></td><td>Sized to guarantee ${data.inputs.t_holdup * 1000} ms holdup down to ${data.inputs.v_blk_min_holdup} V (Chosen: <strong>${pfc.c_out_chosen_uF} uF</strong>)</td></tr>
    <tr><td>Bulk Capacitor RMS Ripple Current</td><td><span class="code-tag">${pfc.i_cbulk_rms.toFixed(2)} A RMS</span></td><td>Capacitor internal ripple heating stress (sqrt(Idiode_rms² - Iout²))</td></tr>
    <tr><td>2f Bus Voltage Ripple</td><td><span class="code-tag">${pfc.v_ripple_2f_worst_pkpk.toFixed(2)} V pk-pk</span></td><td>Worst-case ripple at min grid frequency ${data.inputs.f_line_min} Hz</td></tr>
    <tr><td>Current Sense Resistor (Rsense)</td><td><span class="code-tag">${pfc.r_sense_max_mohm.toFixed(1)} mΩ max</span></td><td>Sized for controller soft overcurrent limit (Selected standard: <strong>${pfc.r_sense_recommended_mohm} mΩ</strong>)</td></tr>
  `;

  // LLC Table
  document.getElementById('llc-tbody').innerHTML = `
    <tr><td>Transformer Turns Ratio (n)</td><td><span class="code-tag">${llc.n.toFixed(2)} : 1</span></td><td>Half-bridge primary to secondary ratio (Vin_nom / 2) / Vout (Calculated ideal: ${llc.n_calc.toFixed(2)})</td></tr>
    <tr><td>Gain Range: Mg_min and Mg_max</td><td><span class="code-tag">Mg_min = ${llc.mg_min.toFixed(3)}, Mg_max = ${llc.mg_max.toFixed(3)}</span></td><td>Operating gain range at high-line ${data.inputs.v_indc_max.toFixed(0)}V and holdup dropout ${data.inputs.v_indc_holdup.toFixed(0)}V</td></tr>
    <tr><td>Normal Steady-State Gain</td><td><span class="code-tag">${llc.mg_normal_min.toFixed(3)}</span></td><td>At nominal bus input ${data.inputs.v_indc_nom.toFixed(0)} VDC</td></tr>
    <tr><td>Reflected AC Resistance (RE)</td><td><span class="code-tag">${llc.r_e.toFixed(2)} Ω</span></td><td>First Harmonic Approximation equivalent load resistance (8*n^2/pi^2 * RL)</td></tr>
    <tr><td>Resonant Capacitor (CR)</td><td><span class="code-tag">${llc.c_r_selected_uF.toFixed(3)} uF</span></td><td>Selected film capacitor (Calculated ideal: ${llc.c_r_calc_uF.toFixed(3)} uF)</td></tr>
    <tr><td>Resonant Inductor (LR)</td><td><span class="code-tag">${llc.l_r_selected_uH.toFixed(1)} uH</span></td><td>Selected resonant inductor (Calculated ideal: ${llc.l_r_calc_uH.toFixed(1)} uH)</td></tr>
    <tr><td>Magnetizing Inductance (LM)</td><td><span class="code-tag">${llc.l_m_selected_uH.toFixed(0)} uH</span></td><td>Transformer primary magnetizing inductance (Ln = ${(llc.l_n_actual).toFixed(1)} ratio)</td></tr>
    <tr><td>Recalculated Actual Resonance (f0)</td><td><span class="code-tag">${llc.f_0_actual_kHz.toFixed(1)} kHz</span></td><td>Actual series natural resonance with real component values (Target: ${data.inputs.f_0_target/1000} kHz)</td></tr>
    <tr><td>Minimum Operating Frequency fsw(min)</td><td><span class="code-tag">${llc.f_sw_min_kHz.toFixed(1)} kHz</span></td><td>Operating frequency required to attain Mg_max during holdup (Limit ≥ 35 kHz)</td></tr>
    <tr><td>Primary Resonant Current (Ir_rms)</td><td><span class="code-tag">${llc.i_r_rms.toFixed(2)} A RMS</span></td><td>Total primary current: reflected load current + magnetizing current at fsw(min)</td></tr>
    <tr><td>Secondary Winding Current (Iws_rms)</td><td><span class="code-tag">${llc.i_ws_rms.toFixed(2)} A RMS</span></td><td>Per-winding secondary conduction current (${data.inputs.rectifier_type.replace(/_/g, ' ')})</td></tr>
    <tr><td>Secondary Rectifier Avg Current (Isavg)</td><td><span class="code-tag">${llc.i_savg.toFixed(2)} A</span></td><td>Rectifier diode / synchronous rectifier half-wave conduction stress</td></tr>
    <tr><td>Resonant Cap Peak Voltage (V_Cr_pk)</td><td><span class="code-tag">${llc.v_cr_pk.toFixed(1)} V pk</span></td><td>Peak voltage stress across Cr (Rating ≥ 630V film)</td></tr>
    <tr><td>Primary MOSFET Ratings</td><td><span class="code-tag">Vds ≥ ${llc.v_ds_pri_min.toFixed(0)} V, Id ≥ ${llc.i_d_pri_min.toFixed(2)} A</span></td><td>Voltage rating with 1.5x margin over Vin_max (${data.inputs.v_indc_max.toFixed(0)}V)</td></tr>
    <tr><td>Secondary SR MOSFET Ratings</td><td><span class="code-tag">Vds ≥ ${llc.v_ds_sec_min.toFixed(1)} V, Id ≥ ${llc.i_d_sec_min.toFixed(2)} A</span></td><td>Voltage rating with 1.2x margin over secondary peak voltage</td></tr>
    <tr><td>Output Capacitor Ripple RMS (Icout_rms)</td><td><span class="code-tag">${llc.i_cout_rms.toFixed(2)} A</span></td><td>High-frequency resonant ripple current in output filter bank</td></tr>
    <tr><td>Output Capacitor Max ESR</td><td><span class="code-tag">${llc.esr_max_mohm.toFixed(2)} mΩ</span></td><td>Sized for ≤ ${(data.inputs.delta_vout_pkpk*1000).toFixed(0)} mV output ripple</td></tr>
    <tr><td>BLK Pin Resistors (Brown-in)</td><td><span class="code-tag">Upper: ${llc.r_blk_upper_Mohm.toFixed(2)} MΩ, Lower: ${llc.r_blk_lower_kohm.toFixed(1)} kΩ</span></td><td>Sets ${data.inputs.v_blk_start.toFixed(0)}V startup threshold (10 mW budget)</td></tr>
    <tr><td>ISNS Sense Resistor (R_isns)</td><td><span class="code-tag">${llc.r_isns.toFixed(1)} Ω</span></td><td>Capacitive-divider sense resistor for Cisns = 330 pF and OCP3 = 0.425V</td></tr>
  `;

  // Metering Table
  if (meter.enabled) {
    document.getElementById('meter-tbody').innerHTML = `
      <tr><td>Max Measurable Current Limit</td><td><span class="code-tag">${meter.i_meter_max.toFixed(2)} A RMS</span></td><td>Continuous input line current range</td></tr>
      <tr><td>AC Current Shunt Resistor (R_shunt)</td><td><span class="code-tag">${meter.r_shunt_calc_mohm.toFixed(2)} mΩ</span></td><td>Selected standard: <strong>${meter.r_shunt_recommended_mohm} mΩ</strong> (2512 package, low TCR)</td></tr>
      <tr><td>Shunt Power Dissipation</td><td><span class="code-tag">${meter.p_shunt_W.toFixed(3)} W</span></td><td>Thermal stress at maximum rated current ${meter.i_meter_max.toFixed(2)} A</td></tr>
      <tr><td>ADC Full Scale & PGA Gain</td><td><span class="code-tag">${meter.v_adc_fs_mV.toFixed(0)} mV FS (PGA = ${meter.pga_gain}x)</span></td><td>24-bit sigma-delta ADC input channel</td></tr>
      <tr><td>Voltage Divider Ladder Ratio</td><td><span class="code-tag">${(meter.div_ratio*1000).toFixed(3)} mV / V</span></td><td>Upper: ${data.inputs.r_div_upper_kohm} kΩ, Lower: ${data.inputs.r_div_lower_kohm} kΩ (Peak ADC input: ${meter.v_adc_pk_meas_mV.toFixed(1)} mV)</td></tr>
    `;
  } else {
    document.getElementById('meter-tbody').innerHTML = `
      <tr><td colspan="3" style="text-align:center; color:var(--text-muted); padding:24px;">Power Metering Block is disabled. Check "Include AC Power Metering" in Advanced Settings to activate.</td></tr>
    `;
  }

  // BOM Table
  document.getElementById('bom-tbody').innerHTML = bom.map(item => `
    <tr>
      <td><span class="stage-badge ${item.stage.toLowerCase()}">${item.stage}</span></td>
      <td><strong>${item.component}</strong></td>
      <td><span class="code-tag">${item.calculated_stress}</span></td>
      <td><strong>${item.recommended_part}</strong></td>
      <td style="color: var(--text-muted); font-size: 0.8rem;">${item.notes}</td>
    </tr>
  `).join('');
}

function renderGainChart(curve, mgMin, mgMax) {
  const svg = document.getElementById('gainChart');
  if (!curve || curve.length === 0) return;

  const w = 740, h = 230;
  const padL = 50, padR = 85, padT = 20, padB = 35;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const fnMin = curve[0].fn;
  const fnMax = curve[curve.length - 1].fn;
  let maxGain = Math.max(...curve.map(p => p.gain), mgMax * 1.15);
  let minGain = 0.5;

  const scaleX = fn => padL + ((fn - fnMin) / (fnMax - fnMin)) * plotW;
  const scaleY = g => padT + (1.0 - (g - minGain) / (maxGain - minGain)) * plotH;

  let pathD = "";
  curve.forEach((pt, idx) => {
    const x = scaleX(pt.fn);
    const y = scaleY(pt.gain);
    pathD += (idx === 0 ? "M" : "L") + `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const yMgMax = scaleY(mgMax);
  const yMgMin = scaleY(mgMin);
  const yOne = scaleY(1.0);
  const xRes = scaleX(1.0);

  svg.innerHTML = `
    <!-- Grid & Background -->
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>
    
    <!-- Resonance line fn = 1.0 -->
    <line x1="${xRes}" y1="${padT}" x2="${xRes}" y2="${padT + plotH}" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="3,3"/>
    <text x="${xRes}" y="${padT + plotH + 16}" text-anchor="middle" fill="#64748b" font-weight="600">fn = 1.0 (F0)</text>
    
    <!-- Gain = 1.0 Line -->
    <line x1="${padL}" y1="${yOne}" x2="${padL + plotW}" y2="${yOne}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="2,2"/>
    <text x="${padL - 8}" y="${yOne + 4}" text-anchor="end" fill="#64748b">1.0</text>

    <!-- Mg Max Line (Holdup) -->
    <line x1="${padL}" y1="${yMgMax}" x2="${padL + plotW}" y2="${yMgMax}" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="4,4"/>
    <text x="${padL + plotW + 5}" y="${yMgMax + 4}" text-anchor="start" fill="#dc2626" font-weight="600">Mg_max (${mgMax.toFixed(2)})</text>

    <!-- Mg Min Line (High line) -->
    <line x1="${padL}" y1="${yMgMin}" x2="${padL + plotW}" y2="${yMgMin}" stroke="#059669" stroke-width="1.5" stroke-dasharray="4,4"/>
    <text x="${padL + plotW + 5}" y="${yMgMin + 4}" text-anchor="start" fill="#059669" font-weight="600">Mg_min (${mgMin.toFixed(2)})</text>

    <!-- Gain Curve -->
    <path d="${pathD}" fill="none" stroke="#2563eb" stroke-width="2.5"/>

    <!-- Labels -->
    <text x="${padL + plotW / 2}" y="${h - 4}" text-anchor="middle" fill="#475569" font-weight="600">Normalized Frequency fn = f / f0</text>
    <text x="15" y="${padT + plotH / 2}" text-anchor="middle" fill="#475569" font-weight="600" transform="rotate(-90 15 ${padT + plotH / 2})">LLC Gain Mg</text>
  `;
}

function downloadCSV(csvContent, filename = "Power_Supply_Report.csv") {
  const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.endsWith('.csv') ? filename : filename + '.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

function createZipUint8Array(files) {
  const enc = new TextEncoder();
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
    table[i] = c >>> 0;
  }
  function crc32(bytes) {
    let crc = 0 ^ (-1);
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xFF];
    }
    return (crc ^ (-1)) >>> 0;
  }

  const entries = files.map(f => {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const nameBytes = enc.encode(f.name);
    return { name: f.name, nameBytes, data, crc: crc32(data), size: data.length };
  });

  let totalSize = 0;
  entries.forEach(e => {
    totalSize += 30 + e.nameBytes.length + e.size;
    totalSize += 46 + e.nameBytes.length;
  });
  totalSize += 22;

  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);
  let offset = 0;

  entries.forEach(e => {
    e.offset = offset;
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0x0800, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint32(offset + 14, e.crc, true);
    view.setUint32(offset + 18, e.size, true);
    view.setUint32(offset + 22, e.size, true);
    view.setUint16(offset + 26, e.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    offset += 30;
    buf.set(e.nameBytes, offset);
    offset += e.nameBytes.length;
    buf.set(e.data, offset);
    offset += e.data.length;
  });

  const cdOffset = offset;
  entries.forEach(e => {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint16(offset + 14, 0, true);
    view.setUint32(offset + 16, e.crc, true);
    view.setUint32(offset + 20, e.size, true);
    view.setUint32(offset + 24, e.size, true);
    view.setUint16(offset + 28, e.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, e.offset, true);
    offset += 46;
    buf.set(e.nameBytes, offset);
    offset += e.nameBytes.length;
  });
  const cdSize = offset - cdOffset;

  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, cdSize, true);
  view.setUint32(offset + 16, cdOffset, true);
  view.setUint16(offset + 20, 0, true);

  return buf;
}

function escapeXml(str) {
  return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function generateWordDocxBlob(d, title = '', notes = '') {
  const pfc = d.PFC;
  const llc = d.LLC;
  const meter = d.Meter;
  const bom = d.BOM;
  const inp = d.inputs;
  const docTitle = title || ('Power Supply Design Calculation Report: ' + inp.v_out + 'V @ ' + inp.p_out + 'W');
  const dateStr = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

  function p(text, opts = {}) {
    const rPr = [];
    if (opts.bold) rPr.push('<w:b/>');
    if (opts.italic) rPr.push('<w:i/>');
    if (opts.size) rPr.push('<w:sz w:val="' + opts.size + '"/>');
    if (opts.color) rPr.push('<w:color w:val="' + opts.color + '"/>');
    const pPr = [];
    if (opts.spaceAfter) pPr.push('<w:spacing w:after="' + opts.spaceAfter + '"/>');
    if (opts.align) pPr.push('<w:jc w:val="' + opts.align + '"/>');

    return '<w:p>' + (pPr.length ? '<w:pPr>' + pPr.join('') + '</w:pPr>' : '') +
      '<w:r>' + (rPr.length ? '<w:rPr>' + rPr.join('') + '</w:rPr>' : '') +
      '<w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r></w:p>';
  }

  function table(headers, rows) {
    let t = '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' +
      '<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' +
      '<w:insideV w:val="none"/>' +
      '</w:tblBorders></w:tblPr>';

    t += '<w:tr>';
    headers.forEach(h => {
      t += '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:tcPr>' +
        '<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="19"/><w:color w:val="0F172A"/></w:rPr>' +
        '<w:t>' + escapeXml(h) + '</w:t></w:r></w:p></w:tc>';
    });
    t += '</w:tr>';

    rows.forEach((r, idx) => {
      const bg = idx % 2 === 1 ? ' fill="F8FAFC"' : '';
      t += '<w:tr>';
      r.forEach((cell, cIdx) => {
        const isBold = cIdx === 1 || cIdx === 0;
        t += '<w:tc>' + (bg ? '<w:tcPr><w:shd w:val="clear" w:color="auto"' + bg + '/></w:tcPr>' : '') +
          '<w:p><w:pPr><w:spacing w:after="60"/></w:pPr><w:r><w:rPr>' +
          (isBold ? '<w:b/>' : '') + '<w:sz w:val="19"/></w:rPr>' +
          '<w:t xml:space="preserve">' + escapeXml(cell) + '</w:t></w:r></w:p></w:tc>';
      });
      t += '</w:tr>';
    });
    t += '</w:tbl>';
    return t;
  }

  let body = '';
  body += p(docTitle, { bold: true, size: 36, color: 'CC0000', spaceAfter: 100 });
  body += p('Continuous Conduction Mode Boost PFC + Resonant Half-Bridge LLC (TI TIDA-010062 / TIDUET4A Standard)', { italic: true, size: 20, color: '64748B', spaceAfter: 200 });
  body += p('Generated: ' + dateStr + ' | Target Output: ' + inp.v_out + ' VDC @ ' + inp.p_out + ' W (' + (inp.p_out/inp.v_out).toFixed(2) + ' A) | Input: ' + inp.vac_min + '-' + inp.vac_max + ' VAC (' + inp.f_line + ' Hz)', { size: 18, color: '334155', spaceAfter: notes ? 80 : 200 });
  if (notes) {
    body += p('Project Notes: ' + notes, { italic: true, size: 18, color: '475569', spaceAfter: 200 });
  }

  body += p('1. System Specifications & Targets', { bold: true, size: 24, color: '0F172A', spaceAfter: 100 });
  body += table(['Parameter', 'Target Value', 'Unit', 'Engineering Description'], [
    ['Output Voltage (Vout)', String(inp.v_out), 'VDC', 'Regulated telecom DC bus'],
    ['Rated Output Power (Pout)', String(inp.p_out), 'Watts', 'Continuous full-load power'],
    ['Low-Line Output Power (Plow)', String(inp.p_out_low > 0 ? inp.p_out_low : inp.p_out), 'Watts', 'Power at brownout AC line'],
    ['AC Input Operating Range', inp.vac_min + ' - ' + inp.vac_max, 'VAC', 'Mains input operating window'],
    ['AC Grid Frequency (fLINE)', String(inp.f_line), 'Hz', 'Nominal line frequency'],
    ['PFC Regulated Bus (Vblk)', String(inp.v_blk_nom), 'VDC', 'Intermediate boost bus voltage'],
    ['Hold-up Time Requirement', String(inp.t_holdup * 1000), 'ms', 'Required holdup time down to ' + inp.v_blk_min_holdup + 'V']
  ]);

  body += p('2. CCM Boost PFC Stage Results', { bold: true, size: 24, color: '0F172A', spaceAfter: 100 });
  body += table(['Parameter', 'Calculated Value', 'Engineering Description & Sizing Formulas'], [
    ['Max Output Current (Iout_max)', pfc.i_out_pfc_max.toFixed(2) + ' A', 'Rated peak output current on ' + inp.v_blk_nom + 'V DC bus'],
    ['Max Input RMS Current (Iin_rms)', pfc.i_in_rms_max.toFixed(2) + ' A', 'Worst-case RMS line current evaluated across operating envelope'],
    ['Sinusoidal Peak Current (Iin_pk)', pfc.i_in_pk_max.toFixed(2) + ' A', 'Peak AC line current (sqrt(2) * Iin_rms)'],
    ['Inductor Ripple Current (ΔIL)', pfc.delta_i_ripple_max.toFixed(2) + ' A', 'High-frequency ripple current (' + (inp.k_ripple_pfc*100).toFixed(0) + '% of peak)'],
    ['Maximum Duty Cycle (Dmax)', pfc.d_max.toFixed(3), 'Maximum boost duty cycle at peak of low AC line'],
    ['Minimum Boost Inductance (L_bst)', pfc.l_bst_min_uH.toFixed(1) + ' µH', 'CCM sizing threshold (Selected: ' + pfc.l_bst_recommended_uH + ' µH)'],
    ['Peak Inductor Current (IL_pk)', pfc.i_l_pk_max.toFixed(2) + ' A', 'Core saturation threshold (I_pk + ΔIL / 2)'],
    ['MOSFET Conduction RMS Current', pfc.i_ds_rms.toFixed(2) + ' A', 'Boost switch conduction heating stress across AC cycle'],
    ['Minimum Bulk Capacitance (Cout_min)', pfc.c_out_pfc_min_uF.toFixed(1) + ' µF', 'Sized for ' + (inp.t_holdup*1000) + 'ms holdup (Chosen: ' + pfc.c_out_chosen_uF + ' µF)'],
    ['Bulk Capacitor Ripple Current', pfc.i_cbulk_rms.toFixed(2) + ' A RMS', 'Capacitor internal ripple heating stress'],
    ['Current Sense Resistor (Rsense)', pfc.r_sense_max_mohm.toFixed(1) + ' mΩ max', 'Sized for overcurrent limit (Selected: ' + pfc.r_sense_recommended_mohm + ' mΩ)']
  ]);

  body += p('3. Half-Bridge LLC Resonant Stage Results', { bold: true, size: 24, color: '0F172A', spaceAfter: 100 });
  body += table(['Parameter', 'Calculated Value', 'Engineering Description & Formulas'], [
    ['Transformer Turns Ratio (n)', llc.n.toFixed(2) + ' : 1', 'Half-bridge primary to secondary turns ratio'],
    ['Required Gain Range', 'Mg_min = ' + llc.mg_min.toFixed(3) + ', Mg_max = ' + llc.mg_max.toFixed(3), 'Operating gain between high-line input and holdup dropout'],
    ['Attainable Peak Gain', llc.peak_attainable_gain.toFixed(3), 'Resonant tank peak gain capability'],
    ['Resonant Inductor (Lr)', llc.l_r_selected_uH.toFixed(1) + ' µH', 'Selected series resonant inductor'],
    ['Resonant Capacitor (Cr)', llc.c_r_selected_uF.toFixed(3) + ' µF', 'Selected series film capacitor'],
    ['Magnetizing Inductance (Lm)', llc.l_m_selected_uH.toFixed(0) + ' µH', 'Transformer primary magnetizing inductance (Ln = ' + llc.l_n_actual.toFixed(1) + ')'],
    ['Actual Natural Resonance (f0)', llc.f_0_actual_kHz.toFixed(1) + ' kHz', 'Natural series resonant frequency'],
    ['Minimum Switching Frequency', llc.f_sw_min_kHz.toFixed(1) + ' kHz', 'Switching frequency required to attain Mg_max during holdup'],
    ['Primary Resonant Current (Ir_rms)', llc.i_r_rms.toFixed(2) + ' A RMS', 'Total primary resonant RMS current'],
    ['Secondary Winding Current', llc.i_ws_rms.toFixed(2) + ' A RMS', 'Secondary winding RMS conduction current'],
    ['Resonant Capacitor Peak Voltage', llc.v_cr_pk.toFixed(1) + ' V pk', 'Peak voltage stress across Cr (Rating >= 630V film)'],
    ['Primary MOSFET Ratings', 'Vds >= ' + llc.v_ds_pri_min.toFixed(0) + ' V, Id >= ' + llc.i_d_pri_min.toFixed(2) + ' A', 'Half-bridge switch ratings with margin'],
    ['Secondary SR MOSFET Ratings', 'Vds >= ' + llc.v_ds_sec_min.toFixed(1) + ' V, Id >= ' + llc.i_d_sec_min.toFixed(2) + ' A', 'Synchronous rectifier switch ratings'],
    ['Output Capacitor Max ESR', llc.esr_max_mohm.toFixed(2) + ' mΩ', 'Maximum ESR to keep ripple within spec']
  ]);

  if (meter && meter.enabled) {
    body += p('4. AC Power Metering Stage Results', { bold: true, size: 24, color: '0F172A', spaceAfter: 100 });
    body += table(['Parameter', 'Calculated Value', 'Engineering Description'], [
      ['Max Measured Current', meter.i_meter_max.toFixed(2) + ' A RMS', 'Current measurement limit'],
      ['Shunt Resistor (R_shunt)', meter.r_shunt_recommended_mohm + ' mΩ', '2512 precision low-TCR alloy shunt'],
      ['Shunt Power Dissipation', meter.p_shunt_W.toFixed(3) + ' W', 'Continuous thermal dissipation'],
      ['ADC Full Scale', meter.v_adc_fs_mV.toFixed(0) + ' mV', 'PGA gain = ' + meter.pga_gain + 'x']
    ]);
  }

  body += p('5. Bill of Materials & Component Sizing Summary', { bold: true, size: 24, color: '0F172A', spaceAfter: 100 });
  const bomRows = bom.map(b => [b.stage, b.component, b.calculated_stress, b.recommended_part, b.notes]);
  body += table(['Stage', 'Component', 'Calculated Stress', 'Recommended Part', 'Application Notes'], bomRows);

  const docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body +
    '</w:body></w:document>';

  const u8 = createZipUint8Array([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', data: docXml }
  ]);

  return new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

function downloadDocxBlob(blob, filename = "Power_Supply_Report.docx") {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.endsWith('.docx') ? filename : filename + '.docx';
  a.click();
  URL.revokeObjectURL(a.href);
}

function generateFullReportCSV(d) {
  const pfc = d.PFC;
  const llc = d.LLC;
  const meter = d.Meter;
  const bom = d.BOM;
  const inp = d.inputs;

  let rows = [
    ["Section", "Parameter", "Calculated Value", "Unit", "Engineering Description & Formulas"],
    ["1. System Specs", "Output Voltage (Vout)", inp.v_out, "VDC", "Nominal regulated DC output"],
    ["1. System Specs", "Full-Load Output Power (Pout)", inp.p_out, "Watts", "Continuous rated power"],
    ["1. System Specs", "Low-Line Power (Plow)", inp.p_out_low > 0 ? inp.p_out_low : inp.p_out, "Watts", "Power at minimum AC line"],
    ["1. System Specs", "Minimum AC Line (Vac_min)", inp.vac_min, "VAC", "Brown-out / minimum line voltage"],
    ["1. System Specs", "Maximum AC Line (Vac_max)", inp.vac_max, "VAC", "High-line surge / maximum line voltage"],
    ["1. System Specs", "Line Frequency (fLINE)", inp.f_line, "Hz", "Nominal grid frequency"],
    ["1. System Specs", "PFC DC Bus (Vblk)", inp.v_blk_nom, "VDC", "Intermediate regulated DC voltage"],
    ["1. System Specs", "Hold-up Time", inp.t_holdup * 1000, "ms", `Required holdup time down to ${inp.v_blk_min_holdup}V`],
    
    ["2. PFC Stage", "Max Output Current (Iout_max)", pfc.i_out_pfc_max.toFixed(2), "A", "DC bus output current (P_peak / V_bus)"],
    ["2. PFC Stage", "Max Input RMS Current (Iin_rms)", pfc.i_in_rms_max.toFixed(2), "A RMS", "Worst-case AC line current across operating range"],
    ["2. PFC Stage", "Input Peak Current (Iin_pk)", pfc.i_in_pk_max.toFixed(2), "A pk", "Peak line current (sqrt(2) * Iin_rms)"],
    ["2. PFC Stage", "Inductor Ripple Current (ΔIL)", pfc.delta_i_ripple_max.toFixed(2), "A pk-pk", "High-frequency switching ripple"],
    ["2. PFC Stage", "Maximum Duty Cycle (Dmax)", pfc.d_max.toFixed(3), "-", "Boost duty cycle at peak of low AC line"],
    ["2. PFC Stage", "Minimum Boost Inductance (L_bst)", pfc.l_bst_min_uH.toFixed(1), "µH", "Minimum inductance for CCM operation"],
    ["2. PFC Stage", "Recommended Boost Inductance", pfc.l_bst_recommended_uH, "µH", "Standard core value with saturation margin"],
    ["2. PFC Stage", "Peak Inductor Current (IL_pk)", pfc.i_l_pk_max.toFixed(2), "A pk", "Inductor core saturation sizing threshold"],
    ["2. PFC Stage", "MOSFET RMS Conduction Current", pfc.i_ds_rms.toFixed(2), "A RMS", "Boost switch conduction heating stress"],
    ["2. PFC Stage", "Minimum Bulk Capacitance (Cout_min)", pfc.c_out_pfc_min_uF.toFixed(1), "µF", `Sized for ${inp.t_holdup*1000}ms holdup and 2f ripple`],
    ["2. PFC Stage", "Chosen Bulk Capacitance", pfc.c_out_chosen_uF, "µF", "Standard electrolytic capacitance"],
    ["2. PFC Stage", "Bulk Capacitor Ripple Current", pfc.i_cbulk_rms.toFixed(2), "A RMS", "Capacitor internal ripple heating stress"],
    ["2. PFC Stage", "Current Sense Resistor (Rsense)", pfc.r_sense_recommended_mohm, "mΩ", `Selected standard (Max limit: ${pfc.r_sense_max_mohm.toFixed(1)} mΩ)`],

    ["3. LLC Stage", "Transformer Turns Ratio (n)", llc.n.toFixed(2), ": 1", "Half-bridge primary to secondary ratio"],
    ["3. LLC Stage", "Required Minimum Gain (Mg_min)", llc.mg_min.toFixed(3), "-", "At high-line input DC voltage"],
    ["3. LLC Stage", "Required Maximum Gain (Mg_max)", llc.mg_max.toFixed(3), "-", "At holdup dropout voltage"],
    ["3. LLC Stage", "Attainable Peak Gain", llc.peak_attainable_gain.toFixed(3), "-", "Resonant tank peak gain margin"],
    ["3. LLC Stage", "Resonant Inductor (Lr)", llc.l_r_selected_uH.toFixed(1), "µH", "Selected series resonant inductor"],
    ["3. LLC Stage", "Resonant Capacitor (Cr)", llc.c_r_selected_uF.toFixed(3), "µF", "Selected series film capacitor"],
    ["3. LLC Stage", "Magnetizing Inductance (Lm)", llc.l_m_selected_uH.toFixed(0), "µH", `Transformer primary magnetizing inductance (Ln = ${llc.l_n_actual.toFixed(1)})`],
    ["3. LLC Stage", "Actual Natural Resonance (f0)", llc.f_0_actual_kHz.toFixed(1), "kHz", "Recalculated natural resonant frequency"],
    ["3. LLC Stage", "Minimum Operating Frequency", llc.f_sw_min_kHz.toFixed(1), "kHz", "Switching frequency required to attain Mg_max during holdup"],
    ["3. LLC Stage", "Primary Resonant Current (Ir_rms)", llc.i_r_rms.toFixed(2), "A RMS", "Primary total resonant RMS current"],
    ["3. LLC Stage", "Secondary Winding Current", llc.i_ws_rms.toFixed(2), "A RMS", "Secondary conduction current"],
    ["3. LLC Stage", "Resonant Cap Peak Voltage (Vcr_pk)", llc.v_cr_pk.toFixed(1), "V pk", "Peak voltage stress on Cr (Rating >= 630V)"],
    ["3. LLC Stage", "Primary MOSFET Rating (Vds / Id)", `Vds >= ${llc.v_ds_pri_min.toFixed(0)}V, Id >= ${llc.i_d_pri_min.toFixed(2)}A`, "-", "Half-bridge switches with margin"],
    ["3. LLC Stage", "Secondary SR MOSFET Rating", `Vds >= ${llc.v_ds_sec_min.toFixed(1)}V, Id >= ${llc.i_d_sec_min.toFixed(2)}A`, "-", "Synchronous rectifier switches"],
    ["3. LLC Stage", "Output Capacitor Max ESR", llc.esr_max_mohm.toFixed(2), "mΩ", `ESR limit for target ${inp.delta_vout_pkpk*1000}mV ripple`]
  ];

  if (meter && meter.enabled) {
    rows.push(
      ["4. Metering Stage", "Max Measured Current", meter.i_meter_max.toFixed(2), "A RMS", "Current measurement limit"],
      ["4. Metering Stage", "Shunt Resistor (R_shunt)", meter.r_shunt_recommended_mohm, "mΩ", "2512 precision low-TCR alloy shunt"],
      ["4. Metering Stage", "Shunt Power Dissipation", meter.p_shunt_W.toFixed(3), "W", "Continuous thermal dissipation"],
      ["4. Metering Stage", "ADC Full Scale", meter.v_adc_fs_mV.toFixed(0), "mV", `PGA gain = ${meter.pga_gain}x`]
    );
  }

  bom.forEach(b => {
    rows.push([`5. BOM - ${b.stage}`, b.component, b.calculated_stress, b.recommended_part, b.notes]);
  });

  const nl = String.fromCharCode(10);
  return rows.map(r => r.map(cell => `"${String(cell == null ? '' : cell).replace(/"/g, '""')}"`).join(",")).join(nl);
}

function exportFullReportCSV() {
  if (!currentData) {
    showToast('⚠️ No calculation data available to export', 'warning');
    return;
  }
  const csv = generateFullReportCSV(currentData);
  const fname = `Power_Supply_Report_${currentData.inputs.v_out}V_${currentData.inputs.p_out}W_${new Date().toISOString().slice(0,10)}.csv`;
  downloadCSV(csv, fname);
  showToast('📊 Full calculation report exported to CSV!', 'success');
}

function exportWordDoc() {
  if (!currentData) {
    showToast('⚠️ No calculation data available to export', 'warning');
    return;
  }
  const blob = generateWordDocxBlob(currentData);
  const fname = `Power_Supply_Report_${currentData.inputs.v_out}V_${currentData.inputs.p_out}W_${new Date().toISOString().slice(0,10)}.docx`;
  downloadDocxBlob(blob, fname);
  showToast('📄 Formatted report exported to Word (.docx)!', 'success');
}

function exportCSV() {
  if (!currentData) return;
  let csv = "Stage,Component,Calculated Stress,Recommended Part,Notes\\n";
  currentData.BOM.forEach(b => {
    csv += `"${b.stage}","${b.component}","${b.calculated_stress}","${b.recommended_part}","${b.notes}"\\n`;
  });
  downloadCSV(csv, `Power_Supply_BOM_${new Date().toISOString().slice(0,10)}.csv`);
  showToast('📋 BOM exported to CSV!', 'success');
}

function exportReport() {
  if (!currentData) return;
  const d = currentData;
  let md = `# CCM Boost PFC + Half-Bridge LLC Resonant Converter Design Report\\n\\n`;
  md += `**Date**: ${new Date().toLocaleDateString()}\\n`;
  md += `**Target Specification**: ${d.inputs.v_out}V DC @ ${d.inputs.p_out}W (${(d.inputs.p_out/d.inputs.v_out).toFixed(2)}A)\\n\\n`;
  md += `## 1. PFC Stage Design\\n`;
  md += `- **Boost Inductor L_bst**: ${d.PFC.l_bst_recommended_uH} uH (Min: ${d.PFC.l_bst_min_uH.toFixed(1)} uH, Peak I: ${d.PFC.i_l_pk_max.toFixed(2)} A)\\n`;
  md += `- **Bulk Capacitor C_out**: Chosen ${d.PFC.c_out_chosen_uF} uF (Min: ${d.PFC.c_out_pfc_min_uF.toFixed(1)} uF for ${d.inputs.t_holdup*1000} ms holdup)\\n`;
  md += `- **Current Sense Resistor R_sense**: ${d.PFC.r_sense_recommended_mohm} mΩ (Max: ${d.PFC.r_sense_max_mohm.toFixed(1)} mΩ)\\n`;
  md += `- **MOSFET Stress**: Vds >= ${d.PFC.mosfet_vds_min.toFixed(0)}V, Irms = ${d.PFC.i_ds_rms.toFixed(2)} A\\n\\n`;
  md += `## 2. LLC Resonant Stage Design\\n`;
  md += `- **Transformer Turns Ratio n**: ${d.LLC.n}:1\\n`;
  md += `- **Resonant Tank**: Lr = ${d.LLC.l_r_selected_uH} uH, Cr = ${d.LLC.c_r_selected_uF} uF, Lm = ${d.LLC.l_m_selected_uH} uH (Recalculated F0 = ${d.LLC.f_0_actual_kHz.toFixed(1)} kHz)\\n`;
  md += `- **Gain Range**: Mg_min = ${d.LLC.mg_min.toFixed(3)}, Mg_max = ${d.LLC.mg_max.toFixed(3)}\\n`;
  md += `- **Resonant Capacitor Stress**: Vpk = ${d.LLC.v_cr_pk.toFixed(1)} V, Irms = ${d.LLC.i_r_rms.toFixed(2)} A (Rating >= 630V)\\n`;
  md += `- **Primary Switch**: Vds >= ${d.LLC.v_ds_pri_min.toFixed(0)}V, Id >= ${d.LLC.i_d_pri_min.toFixed(2)} A\\n`;
  md += `- **Secondary SR Switch**: Vds >= ${d.LLC.v_ds_sec_min.toFixed(1)}V, Id >= ${d.LLC.i_d_sec_min.toFixed(2)} A\\n`;
  md += `- **Output Capacitor ESR**: <= ${d.LLC.esr_max_mohm.toFixed(2)} mΩ\\n\\n`;
  md += `## 3. Bill of Materials\\n\\n`;
  md += `| Component | Calculated Stress | Recommended Part | Notes |\\n`;
  md += `| :--- | :--- | :--- | :--- |\\n`;
  d.BOM.forEach(b => {
    md += `| ${b.component} | ${b.calculated_stress} | ${b.recommended_part} | ${b.notes} |\\n`;
  });

  const blob = new Blob([md], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Power_Supply_Report_${new Date().toISOString().slice(0,10)}.md`;
  a.click();
}

/* ========================================================================= */
/* Hub Navigation & Routing Logic                                            */
/* ========================================================================= */
function showHub() {
  document.getElementById('hub-view').style.display = 'block';
  document.getElementById('calculator-view').style.display = 'none';
  if (window.location.hash !== '' && window.location.hash !== '#/' && window.location.hash !== '#hub') {
    window.location.hash = '#/';
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openCalculator(calcId) {
  if (calcId === 'pfc-llc') {
    document.getElementById('hub-view').style.display = 'none';
    document.getElementById('calculator-view').style.display = 'block';
    window.location.hash = '#/calculator/pfc-llc';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    updateLoadPreview();
  }
}

function onHubSearch() {
  const query = (document.getElementById('hubSearchInput')?.value || '').toLowerCase().trim();
  const cards = document.querySelectorAll('.hub-card');
  cards.forEach(card => {
    const text = card.textContent.toLowerCase();
    const matchesQuery = (!query || text.includes(query));
    card.style.display = matchesQuery ? 'flex' : 'none';
  });
}

function filterHub(category) {
  onHubSearch();
}

// =============================================================================
// HISTORY & SAVED DESIGNS LOCALSTORAGE ENGINE (100% Client-Side, Free Forever)
// =============================================================================
const HISTORY_STORAGE_KEY = 'power_calc_projects_history_v1';
const DRAFT_STORAGE_KEY = 'power_calc_active_draft_v1';

function getRawFormState() {
  const ids = [
    'vac_min', 'vac_max', 'f_line', 'v_blk_nom', 'p_out', 'p_out_low',
    't_holdup_ms', 'f_sw_pfc_khz', 'eff_pfc_pct', 'pf', 'v_out',
    'f_0_target_khz', 'delta_vout_mv', 'eff_llc_pct', 'rectifier_type',
    'l_n', 'q_e', 'k_ripple', 'v_blk_min_holdup', 'overload_pct'
  ];
  const state = {};
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) state[id] = el.value;
  });
  state.enable_metering = document.getElementById('enable_metering')?.checked ?? true;
  return state;
}

function setRawFormState(state) {
  if (!state) return;
  Object.keys(state).forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      if (el.type === 'checkbox') {
        el.checked = Boolean(state[id]);
      } else {
        el.value = state[id];
      }
    }
  });
  updateLoadPreview();
}

function getHistoryList() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveHistoryList(list) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
    updateHistoryBadges();
  } catch (e) {
    console.error('Failed to save to localStorage', e);
  }
}

function updateHistoryBadges() {
  const list = getHistoryList();
  const count = list.length;
  const badge = document.getElementById('historyBadge');
  const hubBadge = document.getElementById('hubHistoryBadge');
  const modalBadge = document.getElementById('historyModalCountBadge');
  if (badge) badge.textContent = count;
  if (hubBadge) hubBadge.textContent = count;
  if (modalBadge) modalBadge.textContent = `${count} Saved`;
}

function openSaveModal() {
  const v_out = document.getElementById('v_out')?.value;
  const p_out = document.getElementById('p_out')?.value;
  if (!v_out || !p_out) {
    showToast('⚠️ Please enter at least Vout and Pout before saving', 'warning');
    return;
  }
  const dateStr = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const defaultName = `Design: ${v_out}V, ${p_out}W (${dateStr})`;
  document.getElementById('saveDesignName').value = defaultName;
  document.getElementById('saveDesignNotes').value = '';
  document.getElementById('saveModalOverlay').classList.add('active');
  document.getElementById('saveDesignName').focus();
}

function closeSaveModal() {
  document.getElementById('saveModalOverlay').classList.remove('active');
}

function confirmSaveDesign() {
  const name = document.getElementById('saveDesignName').value.trim() || 'Untitled Power Design';
  const notes = document.getElementById('saveDesignNotes').value.trim();
  const state = getRawFormState();
  
  const v_out = state.v_out || '--';
  const p_out = state.p_out || '--';
  const vac_min = state.vac_min || '--';
  const vac_max = state.vac_max || '--';

  let summary = {
    v_out, p_out, vac_min, vac_max
  };
  if (currentData) {
    summary.l_bst = currentData.PFC?.l_bst_recommended_uH ? `${currentData.PFC.l_bst_recommended_uH} µH` : null;
    summary.n = currentData.LLC?.n ? `${currentData.LLC.n.toFixed(2)}:1` : null;
    summary.l_r = currentData.LLC?.l_r_selected_uH ? `${currentData.LLC.l_r_selected_uH.toFixed(1)} µH` : null;
    summary.c_r = currentData.LLC?.c_r_selected_uF ? `${currentData.LLC.c_r_selected_uF.toFixed(3)} µF` : null;
    summary.f_0 = currentData.LLC?.f_0_actual_kHz ? `${currentData.LLC.f_0_actual_kHz.toFixed(1)} kHz` : null;
  }

  const newEntry = {
    id: 'proj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    name: name,
    notes: notes,
    timestamp: Date.now(),
    dateStr: new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    state: state,
    summary: summary
  };

  const list = getHistoryList();
  list.unshift(newEntry);
  saveHistoryList(list);
  closeSaveModal();
  showToast(`💾 Saved "${name}" to History!`, 'success');
}

function openHistoryModal() {
  renderHistoryList();
  document.getElementById('historyModalOverlay').classList.add('active');
}

function closeHistoryModal() {
  document.getElementById('historyModalOverlay').classList.remove('active');
}

function renderHistoryList(filterQuery = '') {
  const container = document.getElementById('historyListContainer');
  let list = getHistoryList();
  const q = filterQuery.toLowerCase().trim();
  if (q) {
    list = list.filter(item => {
      const matchName = (item.name || '').toLowerCase().includes(q);
      const matchNotes = (item.notes || '').toLowerCase().includes(q);
      const matchSpecs = `${item.summary?.v_out}V ${item.summary?.p_out}W`.toLowerCase().includes(q);
      return matchName || matchNotes || matchSpecs;
    });
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="history-empty-state">
        <div class="history-empty-icon">📂</div>
        <h4 style="color:#1e293b; margin-bottom:4px;">No Saved Calculations Found</h4>
        <p style="font-size:0.84rem; max-width:380px; margin:0 auto 14px;">
          ${q ? 'No saved designs matched your search.' : 'Whenever you calculate a power design, click <strong>"💾 Save Design"</strong> to store it here for future recall.'}
        </p>
        ${!q ? `<button type="button" class="btn btn-outline" style="margin:0 auto;" onclick="closeHistoryModal(); openCalculator('pfc-llc');">Go to Calculator</button>` : ''}
      </div>
    `;
    return;
  }

  container.innerHTML = list.map(item => `
    <div class="history-item" id="item_${item.id}">
      <div class="history-item-top">
        <div>
          <div class="history-item-title">${escapeHtml(item.name)}</div>
          ${item.notes ? `<div class="history-item-notes">${escapeHtml(item.notes)}</div>` : ''}
        </div>
        <span class="history-item-date">🕒 ${item.dateStr}</span>
      </div>
      <div class="history-item-chips">
        <span class="history-chip accent">Vout: ${item.summary?.v_out} V</span>
        <span class="history-chip accent">Pout: ${item.summary?.p_out} W</span>
        <span class="history-chip">Vac: ${item.summary?.vac_min}-${item.summary?.vac_max} VAC</span>
        ${item.summary?.l_bst ? `<span class="history-chip calc">Lbst: ${item.summary.l_bst}</span>` : ''}
        ${item.summary?.n ? `<span class="history-chip calc">n: ${item.summary.n}</span>` : ''}
        ${item.summary?.l_r ? `<span class="history-chip calc">Lr: ${item.summary.l_r}</span>` : ''}
        ${item.summary?.c_r ? `<span class="history-chip calc">Cr: ${item.summary.c_r}</span>` : ''}
      </div>
      <div class="history-item-actions">
        <button type="button" class="btn-sm btn-load" onclick="loadSavedDesign('${item.id}')">
          📂 Load
        </button>
        <button type="button" class="btn-sm btn-outline-sm" onclick="exportSingleDesignCSV('${item.id}')" title="Download calculation spreadsheet (CSV)">
          📊 CSV
        </button>
        <button type="button" class="btn-sm btn-outline-sm" onclick="exportSingleDesignWord('${item.id}')" title="Download Word document (.docx)">
          📄 Word (.docx)
        </button>
        <button type="button" class="btn-sm btn-outline-sm" onclick="exportSingleDesign('${item.id}')" title="Download JSON project file">
          💾 JSON
        </button>
        <button type="button" class="btn-sm btn-danger-sm" onclick="deleteSavedDesign('${item.id}')" title="Delete from history">
          🗑️
        </button>
      </div>
    </div>
  `).join('');
}

function loadSavedDesign(id) {
  const list = getHistoryList();
  const item = list.find(x => x.id === id);
  if (!item) return;
  openCalculator('pfc-llc');
  setRawFormState(item.state);
  closeHistoryModal();
  recalculate();
  showToast(`📂 Loaded "${item.name}"!`, 'info');
}

function deleteSavedDesign(id) {
  if (!confirm('Are you sure you want to delete this saved calculation?')) return;
  let list = getHistoryList();
  list = list.filter(x => x.id !== id);
  saveHistoryList(list);
  renderHistoryList(document.getElementById('historySearchInput')?.value || '');
  showToast('🗑️ Design removed from history', 'info');
}

function clearAllHistory() {
  const list = getHistoryList();
  if (list.length === 0) return;
  if (!confirm(`Are you sure you want to delete all ${list.length} saved calculations? This cannot be undone.`)) return;
  saveHistoryList([]);
  renderHistoryList();
  showToast('All history cleared', 'info');
}

function getCalculationForState(state) {
  const fakeInp = {
    v_out: parseFloat(state.v_out) || 54,
    p_out: parseFloat(state.p_out) || 1000,
    p_out_low: parseFloat(state.p_out_low) || 0,
    vac_min: parseFloat(state.vac_min) || 195,
    vac_nom: (parseFloat(state.vac_min || 195) + parseFloat(state.vac_max || 265)) / 2.0,
    vac_max: parseFloat(state.vac_max) || 265,
    f_line: parseFloat(state.f_line) || 50,
    f_line_min: Math.max(45.0, (parseFloat(state.f_line) || 50) * 0.94),
    f_line_max: Math.min(65.0, (parseFloat(state.f_line) || 50) * 1.06),
    t_holdup: (parseFloat(state.t_holdup_ms) || 10) / 1000.0,
    overload_margin: 1.0 + ((parseFloat(state.overload_pct) || 10) / 100.0),
    v_blk_nom: parseFloat(state.v_blk_nom) || 390,
    f_sw_pfc: (parseFloat(state.f_sw_pfc_khz) || 120) * 1000.0,
    eff_pfc: (parseFloat(state.eff_pfc_pct) || 97.5) / 100.0,
    pf: parseFloat(state.pf) || 0.95,
    v_blk_min_holdup: parseFloat(state.v_blk_min_holdup) || 300,
    k_ripple_pfc: parseFloat(state.k_ripple) || 0.30,
    v_soc_min: 0.259,
    v_indc_min: (parseFloat(state.v_blk_nom) || 390) * 0.95,
    v_indc_nom: parseFloat(state.v_blk_nom) || 390,
    v_indc_max: (parseFloat(state.v_blk_nom) || 390) * 1.05,
    v_indc_holdup: parseFloat(state.v_blk_min_holdup) || 300,
    f_0_target: (parseFloat(state.f_0_target_khz) || 100) * 1000.0,
    rectifier_type: state.rectifier_type || "center_tapped_sr",
    l_n: parseFloat(state.l_n) || 9.0,
    q_e: parseFloat(state.q_e) || 0.31,
    eff_llc: (parseFloat(state.eff_llc_pct) || 96.5) / 100.0,
    delta_vout_pkpk: (parseFloat(state.delta_vout_mv) || 200) / 1000.0,
    enable_metering: state.enable_metering !== false
  };
  return calculateDesignClient(fakeInp);
}

function exportSingleDesignCSV(id) {
  const list = getHistoryList();
  const item = list.find(x => x.id === id);
  if (!item) return;
  const calcData = getCalculationForState(item.state);
  const csv = generateFullReportCSV(calcData);
  const safeName = (item.name || 'Power_Supply_Report').replace(/[^a-zA-Z0-9_\-]/g, '_');
  downloadCSV(csv, `${safeName}.csv`);
  showToast(`📊 Exported "${item.name}" to CSV!`, 'success');
}

function exportSingleDesignWord(id) {
  const list = getHistoryList();
  const item = list.find(x => x.id === id);
  if (!item) return;
  const calcData = getCalculationForState(item.state);
  const blob = generateWordDocxBlob(calcData, item.name, item.notes);
  const safeName = (item.name || 'Power_Supply_Report').replace(/[^a-zA-Z0-9_\-]/g, '_');
  downloadDocxBlob(blob, `${safeName}.docx`);
  showToast(`📄 Exported "${item.name}" to Word (.docx)!`, 'success');
}

function exportAllHistoryCSV() {
  const list = getHistoryList();
  if (list.length === 0) {
    showToast('⚠️ No saved designs to export', 'warning');
    return;
  }
  let rows = [
    ["Project Name", "Date Saved", "Notes", "Vout (V)", "Pout (W)", "Vac Min (V)", "Vac Max (V)", "fLINE (Hz)", "Vbus (V)", "L_bst (µH)", "Turns Ratio (n)", "Lr (µH)", "Cr (µF)", "Lm (µH)", "f0 (kHz)", "Mg_min", "Mg_max"]
  ];
  list.forEach(item => {
    const s = item.state || {};
    const d = getCalculationForState(s);
    rows.push([
      item.name || "Untitled",
      item.dateStr || "",
      item.notes || "",
      s.v_out || "",
      s.p_out || "",
      s.vac_min || "",
      s.vac_max || "",
      s.f_line || "",
      s.v_blk_nom || "",
      d.PFC?.l_bst_recommended_uH || "",
      d.LLC?.n?.toFixed(2) || "",
      d.LLC?.l_r_selected_uH?.toFixed(1) || "",
      d.LLC?.c_r_selected_uF?.toFixed(3) || "",
      d.LLC?.l_m_selected_uH?.toFixed(0) || "",
      d.LLC?.f_0_actual_kHz?.toFixed(1) || "",
      d.LLC?.mg_min?.toFixed(3) || "",
      d.LLC?.mg_max?.toFixed(3) || ""
    ]);
  });
  const nl = String.fromCharCode(10);
  const csv = rows.map(r => r.map(cell => `"${String(cell == null ? '' : cell).replace(/"/g, '""')}"`).join(",")).join(nl);
  downloadCSV(csv, `Power_Supply_All_Saved_Designs_${new Date().toISOString().slice(0,10)}.csv`);
  showToast('📊 Exported all saved designs to CSV!', 'success');
}

function exportAllHistory() {
  const list = getHistoryList();
  if (list.length === 0) {
    showToast('⚠️ No saved designs to export', 'warning');
    return;
  }
  const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `power_calculator_designs_backup_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('📥 Exported designs backup file!', 'success');
}

function exportSingleDesign(id) {
  const list = getHistoryList();
  const item = list.find(x => x.id === id);
  if (!item) return;
  const blob = new Blob([JSON.stringify(item, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = item.name.replace(/[^a-zA-Z0-9_\-]/g, '_');
  a.download = `${safeName}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function triggerImportHistory() {
  document.getElementById('historyFileInput').click();
}

function handleImportFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = JSON.parse(e.target.result);
      let list = getHistoryList();
      let importedCount = 0;
      if (Array.isArray(data)) {
        data.forEach(item => {
          if (item && item.state) {
            item.id = 'proj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
            list.unshift(item);
            importedCount++;
          }
        });
      } else if (data && data.state) {
        data.id = 'proj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        list.unshift(data);
        importedCount = 1;
      }
      saveHistoryList(list);
      renderHistoryList();
      showToast(`📤 Successfully imported ${importedCount} design(s)!`, 'success');
    } catch (err) {
      showToast('❌ Invalid JSON design backup file', 'warning');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

let draftTimer = null;
function autoSaveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try {
      const state = getRawFormState();
      if (state.v_out || state.p_out || state.vac_min) {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(state));
      }
    } catch (e) {}
  }, 400);
}

function checkAndRestoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return;
    const state = JSON.parse(raw);
    if (state && (state.v_out || state.p_out)) {
      const currentVout = document.getElementById('v_out')?.value;
      if (!currentVout) {
        setRawFormState(state);
        const banner = document.getElementById('draftBanner');
        const summary = document.getElementById('draftSummary');
        if (banner && summary) {
          summary.textContent = `${state.v_out || '--'}V / ${state.p_out || '--'}W (${state.vac_min || '--'}-${state.vac_max || '--'} VAC)`;
          banner.style.display = 'flex';
        }
        recalculate();
      }
    }
  } catch (e) {}
}

function dismissDraft() {
  document.getElementById('draftBanner').style.display = 'none';
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch (e) {}
}

let toastTimer = null;
function showToast(message, type = 'info') {
  const toast = document.getElementById('toastPopup');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `toast-popup ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3200);
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function handleRoute() {
  const hash = window.location.hash;
  if (hash.includes('calculator/pfc-llc') || hash.includes('pfc-llc')) {
    openCalculator('pfc-llc');
  } else {
    showHub();
  }
}

window.addEventListener('hashchange', handleRoute);
window.addEventListener('DOMContentLoaded', () => {
  handleRoute();
  updateHistoryBadges();
  checkAndRestoreDraft();
});
</script>
</body>
</html>
"""


class PowerSupplyHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/" or self.path == "/index.html":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(HTML_PAGE.encode("utf-8"))
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == "/api/calculate":
            content_length = int(self.headers.get("Content-Length", 0))
            post_data = self.rfile.read(content_length)
            try:
                data = json.loads(post_data.decode("utf-8")) if post_data else {}
                valid_fields = {f.name for f in dataclasses.fields(DesignInputs)}
                filtered = {k: v for k, v in data.items() if k in valid_fields and v is not None and v != ""}
                inp = DesignInputs(**filtered)
            except Exception as e:
                inp = DesignInputs()

            results = calculate_design(inp)
            curve = generate_llc_gain_curve(l_n=results["LLC"]["l_n_actual"], q_e=results["LLC"]["q_e_actual"])
            results["gain_curve"] = curve

            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(results).encode("utf-8"))
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format, *args):
        pass


def start_server(port: int = PORT, open_browser: bool = True):
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    is_cloud = "PORT" in os.environ or "RENDER" in os.environ or "DYNO" in os.environ
    if is_cloud:
        open_browser = False
    with socketserver.ThreadingTCPServer(("", port), PowerSupplyHandler) as httpd:
        url = f"http://localhost:{port}"
        print(f"\n=======================================================")
        print(f"🚀 Power Supply Design Calculator Suite Web Dashboard")
        print(f"👉 Running on: {url}")
        print(f"=======================================================\n")
        if open_browser:
            try:
                webbrowser.open(url)
            except Exception:
                pass
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server.")


if __name__ == "__main__":
    p = PORT
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        p = int(sys.argv[1])
    start_server(port=p, open_browser=True)
