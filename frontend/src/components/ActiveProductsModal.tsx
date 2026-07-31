import { useMemo, useState } from 'react';
import { FinancialActiveProduct } from '../api/client';
import { formatValue } from '../utils/format';
import './ConnectionFormModal.css';
import './ActiveProductsModal.css';

interface Props {
  products: FinancialActiveProduct[];
  currency: string | null;
  onClose: () => void;
}

export function ActiveProductsModal({ products, currency, onClose }: Props) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.entityName.toLowerCase().includes(q));
  }, [products, search]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card active-products-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Active Products</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <input
          autoFocus
          className="active-products-search"
          type="text"
          placeholder="Search products…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="active-products-count">
          {filtered.length === products.length
            ? `${products.length} product${products.length === 1 ? '' : 's'} with sales in this window`
            : `${filtered.length} of ${products.length} products`}
        </div>

        <div className="active-products-list">
          {filtered.length === 0 ? (
            <div className="empty-state">No products match "{search}".</div>
          ) : (
            filtered.map((p) => (
              <div key={p.entityId} className="active-products-row">
                <span className="active-products-name">{p.entityName}</span>
                <span className="active-products-figures">
                  {p.units !== null && <span className="active-products-units">{p.units.toLocaleString()} units</span>}
                  <span className="active-products-revenue">
                    {formatValue(p.revenue)}
                    {currency ? ` ${currency}` : ''}
                  </span>
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
