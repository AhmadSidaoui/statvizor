import { useState } from 'react';
import { FinancialDashboard } from './FinancialDashboard';
import { InventoryDashboard } from './InventoryDashboard';
import './DashboardPage.css';

type DashboardMode = 'financial' | 'inventory';

// Two genuinely different dashboards sharing one nav slot — a mode switch
// here instead of a second sidebar entry, since they're both still just
// "Dashboard" from a navigation standpoint.
export function DashboardPage() {
  const [mode, setMode] = useState<DashboardMode>('financial');

  return (
    <div>
      <div className="dashboard-mode-switcher">
        <button
          type="button"
          className={`dashboard-mode-btn${mode === 'financial' ? ' active' : ''}`}
          onClick={() => setMode('financial')}
        >
          <span className="dashboard-mode-icon">📊</span> Financial
        </button>
        <button
          type="button"
          className={`dashboard-mode-btn${mode === 'inventory' ? ' active' : ''}`}
          onClick={() => setMode('inventory')}
        >
          <span className="dashboard-mode-icon">📦</span> Inventory
        </button>
      </div>

      {mode === 'financial' ? <FinancialDashboard /> : <InventoryDashboard />}
    </div>
  );
}
